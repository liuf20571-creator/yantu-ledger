/**
 * 云同步的纯数据层：把本地账本变成带时间戳的同步文档，并合并两台设备的修改。
 *
 * 同步文档只描述「谁在什么时候把哪条记录改成了什么」。服务器拿到的是经过
 * AES-GCM 加密后的完整文档，看不到这里的内容。合并规则：
 * - 每条流水 / 行程 / 选项 / 纪念日各自按时间戳进行后写胜出（LWW），删除记入墓碑；
 * - 预算、偏好、在一起开始日按字段各自后写胜出；
 * - 同一时间戳（极少见）按内容稳定排序决胜，保证两台设备最终一致；
 * - 合并后修复引用关系，例如付款人被另一端删除时把付款人落回首选项。
 */

import { addDaysKey, isDateKey } from './dates.js';
import {
  createInitialState, DEFAULT_PAYER_ID, isTripColorId, normalizeCityRecord,
} from './model.js';
import { BACKUP_VERSION, validateStateData } from './backup.js';
import { isValidPayerAvatar } from './avatar.js';

export const SYNC_DOC_VERSION = 2;
export const LEGACY_SYNC_DOC_VERSION = 1;
export const RECORD_COLLECTIONS = ['entries', 'trips', 'categories', 'cities', 'payers', 'anniversaries'];
export const BUDGET_CATEGORY_PREFIX = 'budget.category.';

const CLOCK_PATTERN = /^\d{15}-\d{5}-[0-9a-f]{8}$/;
const CLIENT_ID_PATTERN = /^[0-9a-f]{8}$/;
const MIN_CLOCK = '000000000000000-00000-00000000';
const MAX_CLIENT_COUNTER = 99999;

function isPlainObject(value) {
  if (value === null || typeof value !== 'object') return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function hasOwn(target, key) {
  return Object.prototype.hasOwnProperty.call(target, key);
}

export function cloneJson(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

function sortedStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(sortedStringify).join(',')}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${sortedStringify(value[key])}`).join(',')}}`;
}

export function deepEqualSync(a, b) {
  return sortedStringify(a) === sortedStringify(b);
}

export function createSyncClientId() {
  const bytes = new Uint8Array(4);
  globalThis.crypto.getRandomValues(bytes);
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function isSyncClock(value) {
  return typeof value === 'string' && CLOCK_PATTERN.test(value);
}

function compareClock(a, b) {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

/**
 * 生成严格大于前一个时间戳的新时间戳。同一毫秒内连续修改会递增计数器；
 * 即使设备时钟略微落后，也不会生成比已知时间戳更小的值。
 */
export function nextSyncClock(previous, nowMs = Date.now(), clientId) {
  if (typeof clientId !== 'string' || !CLIENT_ID_PATTERN.test(clientId)) {
    throw new Error('同步客户端标识格式不正确');
  }
  let previousMs = 0;
  let counter = -1;
  if (isSyncClock(previous)) {
    previousMs = Number(previous.slice(0, 15));
    counter = Number(previous.slice(16, 21));
  }
  const wall = Number.isFinite(nowMs) ? Math.max(0, Math.trunc(nowMs)) : Date.now();
  let ms = previousMs;
  if (wall > previousMs || !isSyncClock(previous)) {
    ms = wall;
    counter = 0;
  } else {
    counter += 1;
  }
  if (ms > 999999999999999 || counter > MAX_CLIENT_COUNTER) throw new Error('同步时间戳超出范围');
  return `${String(ms).padStart(15, '0')}-${String(counter).padStart(5, '0')}-${clientId}`;
}

function emptyCollection() {
  return { records: [], tombstones: {} };
}

export function createEmptySyncDoc() {
  return {
    v: SYNC_DOC_VERSION,
    hlc: MIN_CLOCK,
    collections: Object.fromEntries(RECORD_COLLECTIONS.map((name) => [name, emptyCollection()])),
    scalars: {},
  };
}

function upgradeRecordValue(name, value) {
  if (name === 'cities') return normalizeCityRecord(value);
  if (name !== 'trips') return cloneJson(value);
  const next = cloneJson(value);
  if (!Array.isArray(next.itinerary)) next.itinerary = [];
  if (isDateKey(next.startDate) && isDateKey(next.endDate) &&
      next.startDate <= next.endDate && next.cityId && !Array.isArray(value.itinerary)) {
    let date = next.startDate;
    while (date <= next.endDate) {
      next.itinerary.push({ date, cityId: next.cityId });
      date = addDaysKey(date, 1);
    }
  }
  if (!isTripColorId(next.colorId)) next.colorId = 'terracotta';
  delete next.cityId;
  return next;
}

/**
 * 把 v1 同步文档无损升级到 v2：只升级记录内容，保留所有时钟、墓碑与标量。
 * 两台设备升级后比对的是同一份 v4 账本形状，因此不会凭空产生修改。
 */
export function upgradeSyncDoc(input) {
  if (!input || typeof input !== 'object') return input;
  if (input.v !== LEGACY_SYNC_DOC_VERSION) return cloneJson(input);
  const doc = cloneJson(input);
  doc.v = SYNC_DOC_VERSION;
  for (const name of RECORD_COLLECTIONS) {
    for (const record of doc.collections[name].records) {
      record.v = upgradeRecordValue(name, record.v);
    }
  }
  return doc;
}

function collectionFromState(state, name) {
  if (name === 'anniversaries') return Array.isArray(state.story?.anniversaries) ? state.story.anniversaries : [];
  return Array.isArray(state[name]) ? state[name] : [];
}

function scalarMapFromState(state) {
  const map = new Map();
  const budgets = state.budgets || {};
  map.set('budget.monthlyCents', Number.isInteger(budgets.monthlyCents) ? budgets.monthlyCents : null);
  for (const [categoryId, cents] of Object.entries(budgets.byCategoryCents || {})) {
    map.set(`${BUDGET_CATEGORY_PREFIX}${categoryId}`, cents);
  }
  map.set('prefs.lastCityId', state.prefs?.lastCityId ?? null);
  map.set('prefs.lastPayerId', state.prefs?.lastPayerId ?? DEFAULT_PAYER_ID);
  map.set('story.togetherSince', state.story?.togetherSince ?? null);
  return map;
}

/** 用当前账本生成一份全新的同步文档；仅用于第一次创建共享账本。 */
export function createSyncDoc(state, { nowMs = Date.now(), clientId } = {}) {
  const doc = createEmptySyncDoc();
  let cursor = doc.hlc;
  const tick = () => {
    cursor = nextSyncClock(cursor, nowMs, clientId);
    return cursor;
  };
  for (const name of RECORD_COLLECTIONS) {
    for (const record of collectionFromState(state, name)) {
      doc.collections[name].records.push({ id: record.id, c: tick(), v: cloneJson(record) });
    }
  }
  for (const [key, value] of scalarMapFromState(state)) {
    doc.scalars[key] = { c: tick(), v: cloneJson(value) };
  }
  doc.hlc = cursor;
  return doc;
}

/**
 * 把同步文档还原成应用账本。这里只负责结构还原，不改写任何值；
 * 需要修复引用时请接着调用 normalizeStateForSync。
 */
export function projectSyncState(doc) {
  const upgraded = upgradeSyncDoc(doc);
  assertValidSyncDoc(upgraded);
  doc = upgraded;
  const list = (name) => doc.collections[name].records.map((record) => cloneJson(record.v));
  const state = {
    entries: list('entries'),
    trips: list('trips'),
    categories: list('categories'),
    cities: list('cities'),
    payers: list('payers'),
    budgets: { monthlyCents: null, byCategoryCents: {} },
    prefs: { lastCityId: null, lastPayerId: DEFAULT_PAYER_ID },
    story: { togetherSince: null, anniversaries: list('anniversaries') },
  };
  const monthly = doc.scalars['budget.monthlyCents']?.v;
  if (Number.isInteger(monthly) && monthly > 0) state.budgets.monthlyCents = monthly;
  for (const [key, entry] of Object.entries(doc.scalars)) {
    if (key.startsWith(BUDGET_CATEGORY_PREFIX) && Number.isInteger(entry.v) && entry.v > 0) {
      state.budgets.byCategoryCents[key.slice(BUDGET_CATEGORY_PREFIX.length)] = entry.v;
    }
  }
  if (hasOwn(doc.scalars, 'prefs.lastCityId')) state.prefs.lastCityId = doc.scalars['prefs.lastCityId'].v ?? null;
  if (hasOwn(doc.scalars, 'prefs.lastPayerId')) state.prefs.lastPayerId = doc.scalars['prefs.lastPayerId'].v ?? DEFAULT_PAYER_ID;
  if (hasOwn(doc.scalars, 'story.togetherSince')) state.story.togetherSince = doc.scalars['story.togetherSince'].v ?? null;
  return state;
}

/**
 * 修复并发删除可能造成的悬空引用，并用 backup.js 的同一套账本校验收尾。
 * 正常合并不会触发修复；修复后的差异会由调用方作为新的本地修改写回同步文档。
 */
export function normalizeStateForSync(rawState) {
  const base = createInitialState();
  const raw = isPlainObject(rawState) ? rawState : {};
  const records = (value) => (Array.isArray(value) ? cloneJson(value) : []);
  const state = {
    entries: records(raw.entries),
    trips: records(raw.trips),
    categories: records(raw.categories),
    cities: records(raw.cities),
    payers: records(raw.payers),
    budgets: { monthlyCents: null, byCategoryCents: {} },
    prefs: { lastCityId: null, lastPayerId: DEFAULT_PAYER_ID },
    story: { togetherSince: raw.story?.togetherSince ?? null, anniversaries: records(raw.story?.anniversaries) },
  };
  state.cities = state.cities.map((city) =>
    isPlainObject(city) && typeof city.id === 'string' ? normalizeCityRecord(city) : city,
  );
  if (state.categories.length === 0) state.categories = cloneJson(base.categories);
  if (state.payers.length === 0) state.payers = cloneJson(base.payers);
  state.payers = state.payers.map((payer) => {
    if (isPlainObject(payer) && Object.prototype.hasOwnProperty.call(payer, 'avatar')
      && !isValidPayerAvatar(payer.avatar)) {
      delete payer.avatar;
    }
    return payer;
  });

  const categoryIds = new Set(state.categories.filter((item) => item && typeof item.id === 'string').map((item) => item.id));
  const cityIds = new Set(state.cities.filter((item) => item && typeof item.id === 'string').map((item) => item.id));
  const payerIds = new Set(state.payers.filter((item) => item && typeof item.id === 'string').map((item) => item.id));
  const tripIds = new Set(state.trips.filter((item) => item && typeof item.id === 'string').map((item) => item.id));
  const firstCategory = state.categories.find((item) => item && typeof item.id === 'string')?.id || null;
  const firstPayer = payerIds.has(DEFAULT_PAYER_ID)
    ? DEFAULT_PAYER_ID
    : state.payers.find((item) => item && typeof item.id === 'string')?.id || null;

  for (const entry of state.entries) {
    if (!isPlainObject(entry)) continue;
    if (!categoryIds.has(entry.categoryId)) entry.categoryId = firstCategory;
    if (!payerIds.has(entry.payerId)) entry.payerId = firstPayer;
    if (entry.cityId !== null && !cityIds.has(entry.cityId)) entry.cityId = null;
    if (entry.tripId !== null && !tripIds.has(entry.tripId)) entry.tripId = null;
  }
  for (const trip of state.trips) {
    if (!isPlainObject(trip)) continue;
    const source = Array.isArray(trip.itinerary)
      ? trip.itinerary
      : trip.cityId && isDateKey(trip.startDate) && isDateKey(trip.endDate) && trip.cityId
        ? (() => {
            const list = [];
            let date = trip.startDate;
            while (date <= trip.endDate) {
              list.push({ date, cityId: trip.cityId });
              date = addDaysKey(date, 1);
            }
            return list;
          })()
        : [];
    const byDate = new Map();
    for (const day of source) {
      if (!day || !isDateKey(day.date) || !cityIds.has(day.cityId)) continue;
      if (isDateKey(trip.startDate) && isDateKey(trip.endDate) &&
          (day.date < trip.startDate || day.date > trip.endDate)) continue;
      byDate.set(day.date, { date: day.date, cityId: day.cityId });
    }
    trip.itinerary = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
    delete trip.cityId;
    if (!isTripColorId(trip.colorId)) trip.colorId = 'terracotta';
  }

  const rawBudget = isPlainObject(raw.budgets) ? raw.budgets : {};
  if (Number.isInteger(rawBudget.monthlyCents) && rawBudget.monthlyCents > 0) {
    state.budgets.monthlyCents = rawBudget.monthlyCents;
  }
  if (isPlainObject(rawBudget.byCategoryCents)) {
    for (const [categoryId, cents] of Object.entries(rawBudget.byCategoryCents)) {
      if (categoryIds.has(categoryId) && Number.isInteger(cents) && cents > 0) {
        state.budgets.byCategoryCents[categoryId] = cents;
      }
    }
  }

  const rawPrefs = isPlainObject(raw.prefs) ? raw.prefs : {};
  state.prefs.lastCityId = rawPrefs.lastCityId !== null && cityIds.has(rawPrefs.lastCityId) ? rawPrefs.lastCityId : null;
  state.prefs.lastPayerId = rawPrefs.lastPayerId !== null && payerIds.has(rawPrefs.lastPayerId) ? rawPrefs.lastPayerId : firstPayer;

  const result = validateStateData(state, { version: BACKUP_VERSION });
  if (result.errors.length > 0) {
    throw new Error(`同步账本校验失败：${result.errors.join('；')}`);
  }
  return result.state;
}

/**
 * 计算本地账本相对上一个同步基线的增量，并把本地修改写进文档的新时间戳。
 * 不会修改传入的 baseDoc。
 */
export function diffStateToSyncDoc(baseDoc, nextState, { nowMs = Date.now(), clientId } = {}) {
  if (!isSyncClock(baseDoc?.hlc)) throw new Error('同步基线文档格式不正确');
  const doc = upgradeSyncDoc(assertValidSyncDoc(baseDoc));
  let cursor = doc.hlc;
  let changed = false;
  const tick = () => {
    cursor = nextSyncClock(cursor, nowMs, clientId);
    return cursor;
  };

  for (const name of RECORD_COLLECTIONS) {
    const collection = doc.collections[name];
    const baseRecords = new Map(collection.records.map((record) => [record.id, record]));
    const nextRecords = new Map(collectionFromState(nextState, name).map((record) => [record.id, record]));

    for (const [id, record] of nextRecords) {
      const previous = baseRecords.get(id);
      if (!previous || !deepEqualSync(previous.v, record)) {
        const clock = tick();
        if (previous) {
          previous.v = cloneJson(record);
          previous.c = clock;
        } else {
          collection.records.push({ id, c: clock, v: cloneJson(record) });
        }
        if (hasOwn(collection.tombstones, id)) delete collection.tombstones[id];
        changed = true;
      }
    }
    for (const previous of [...collection.records]) {
      if (nextRecords.has(previous.id)) continue;
      const clock = tick();
      collection.records = collection.records.filter((record) => record.id !== previous.id);
      collection.tombstones[previous.id] = clock;
      changed = true;
    }
  }

  const nextScalars = scalarMapFromState(nextState);
  for (const [key, value] of nextScalars) {
    const previous = doc.scalars[key];
    if (!previous || !deepEqualSync(previous.v, value)) {
      doc.scalars[key] = { c: tick(), v: cloneJson(value) };
      changed = true;
    }
  }
  const nextCategoryBudgets = nextState.budgets?.byCategoryCents || {};
  for (const [key, entry] of Object.entries(doc.scalars)) {
    if (!key.startsWith(BUDGET_CATEGORY_PREFIX)) continue;
    const categoryId = key.slice(BUDGET_CATEGORY_PREFIX.length);
    if (!hasOwn(nextCategoryBudgets, categoryId) && entry.v !== null) {
      entry.c = tick();
      entry.v = null;
      changed = true;
    }
  }
  if (changed) doc.hlc = cursor;
  return { doc, changed };
}

function eventMapForCollection(collection) {
  const events = new Map();
  for (const record of collection.records) {
    events.set(record.id, { kind: 'record', clock: record.c, value: record.v });
  }
  for (const [id, clock] of Object.entries(collection.tombstones || {})) {
    const previous = events.get(id);
    if (!previous || compareClock(clock, previous.clock) > 0) {
      events.set(id, { kind: 'tombstone', clock, value: null });
    }
  }
  return events;
}

function eventTieValue(event) {
  return event.kind === 'tombstone' ? 'tombstone' : `record:${sortedStringify(event.value)}`;
}

function pickEvent(a, b) {
  if (!a) return b;
  if (!b) return a;
  const byClock = compareClock(a.clock, b.clock);
  if (byClock !== 0) return byClock > 0 ? a : b;
  return eventTieValue(a) >= eventTieValue(b) ? a : b;
}

function maxClockInDoc(doc) {
  let max = doc.hlc;
  for (const name of RECORD_COLLECTIONS) {
    const collection = doc.collections[name];
    for (const record of collection.records) if (compareClock(record.c, max) > 0) max = record.c;
    for (const clock of Object.values(collection.tombstones)) if (compareClock(clock, max) > 0) max = clock;
  }
  for (const entry of Object.values(doc.scalars)) if (compareClock(entry.c, max) > 0) max = entry.c;
  return max;
}

/**
 * 合并两份同步文档。第一份文档的现有记录顺序优先保留，仅存在于第二份的新记录追加在后；
 * 记录值、删除状态和字段值都按 LWW 规则决定，因此两份文档交换顺序时数据结果一致。
 */
export function mergeSyncDocs(first, second) {
  first = upgradeSyncDoc(assertValidSyncDoc(first));
  second = upgradeSyncDoc(assertValidSyncDoc(second));
  const result = createEmptySyncDoc();
  for (const name of RECORD_COLLECTIONS) {
    const a = first.collections[name];
    const b = second.collections[name];
    const aEvents = eventMapForCollection(a);
    const bEvents = eventMapForCollection(b);
    const winners = new Map();
    for (const id of new Set([...aEvents.keys(), ...bEvents.keys()])) {
      winners.set(id, pickEvent(aEvents.get(id), bEvents.get(id)));
    }
    const order = [];
    const seen = new Set();
    for (const record of [...a.records, ...b.records]) {
      if (seen.has(record.id)) continue;
      seen.add(record.id);
      order.push(record.id);
    }
    for (const id of order) {
      const event = winners.get(id);
      if (event?.kind === 'record') {
        result.collections[name].records.push({ id, c: event.clock, v: cloneJson(event.value) });
      }
    }
    const tombstones = [];
    for (const [id, event] of winners) {
      if (event.kind === 'tombstone') tombstones.push([id, event.clock]);
    }
    result.collections[name].tombstones = Object.fromEntries(tombstones);
  }
  for (const key of new Set([...Object.keys(first.scalars), ...Object.keys(second.scalars)])) {
    const asEvent = (entry) => entry && { kind: 'scalar', clock: entry.c, value: entry.v };
    const winner = pickEvent(asEvent(first.scalars[key]), asEvent(second.scalars[key]));
    result.scalars[key] = { c: winner.clock, v: cloneJson(winner.value) };
  }
  result.hlc = maxClockInDoc(result);
  for (const doc of [first, second]) if (compareClock(doc.hlc, result.hlc) > 0) result.hlc = doc.hlc;
  return result;
}

/**
 * 加入已有共享账本时，把本机原有数据作为增量并入。只取本机账本里「不属于默认值」的
 * 记录和字段，避免默认分类、默认偏好覆盖云端已经被对方改过的内容。
 */
export function createLocalMergePatch(state, { nowMs = Date.now(), clientId, afterClock = null } = {}) {
  const defaults = createInitialState();
  const doc = createEmptySyncDoc();
  if (isSyncClock(afterClock)) doc.hlc = afterClock;
  let cursor = doc.hlc;
  const tick = () => {
    cursor = nextSyncClock(cursor, nowMs, clientId);
    return cursor;
  };
  const defaultRecordMaps = new Map();
  for (const name of ['categories', 'cities', 'payers']) {
    defaultRecordMaps.set(name, new Map(defaults[name].map((record) => [record.id, record])));
  }
  for (const name of RECORD_COLLECTIONS) {
    const defaultsForCollection = defaultRecordMaps.get(name);
    for (const record of collectionFromState(state, name)) {
      const defaultRecord = defaultsForCollection?.get(record.id);
      if (defaultRecord && deepEqualSync(defaultRecord, record)) continue;
      doc.collections[name].records.push({ id: record.id, c: tick(), v: cloneJson(record) });
    }
  }
  const defaultScalars = scalarMapFromState(defaults);
  for (const [key, value] of scalarMapFromState(state)) {
    const isCategoryBudget = key.startsWith(BUDGET_CATEGORY_PREFIX);
    if (!isCategoryBudget && defaultScalars.has(key) && deepEqualSync(defaultScalars.get(key), value)) continue;
    doc.scalars[key] = { c: tick(), v: cloneJson(value) };
  }
  doc.hlc = cursor;
  return doc;
}

export function assertValidSyncDoc(doc) {
  const fail = (message) => {
    throw new Error(`同步文档格式不正确：${message}`);
  };
  if (!isPlainObject(doc)) fail('根节点应为对象');
  if (doc.v !== SYNC_DOC_VERSION && doc.v !== LEGACY_SYNC_DOC_VERSION) {
    fail(`不支持的同步文档版本 ${String(doc.v)}`);
  }
  if (!isSyncClock(doc.hlc)) fail('缺少有效的时间指针');
  if (!isPlainObject(doc.collections)) fail('collections 应为对象');
  for (const name of RECORD_COLLECTIONS) {
    const collection = doc.collections[name];
    if (!isPlainObject(collection) || !Array.isArray(collection.records) || !isPlainObject(collection.tombstones)) {
      fail(`collections.${name} 结构不完整`);
    }
    const ids = new Set();
    for (const record of collection.records) {
      if (!isPlainObject(record) || typeof record.id !== 'string' || !record.id || !isSyncClock(record.c) || !isPlainObject(record.v)) {
        fail(`collections.${name} 含有无效记录`);
      }
      if (record.v.id !== record.id) fail(`collections.${name} 的记录 id 不一致`);
      if (ids.has(record.id)) fail(`collections.${name} 含有重复记录`);
      ids.add(record.id);
    }
    for (const [id, clock] of Object.entries(collection.tombstones)) {
      if (!id || !isSyncClock(clock)) fail(`collections.${name} 的删除记录无效`);
      if (ids.has(id)) fail(`collections.${name} 同时存在记录和删除记录`);
    }
  }
  if (!isPlainObject(doc.scalars)) fail('scalars 应为对象');
  for (const [key, entry] of Object.entries(doc.scalars)) {
    if (!key || !isPlainObject(entry) || !isSyncClock(entry.c) || !hasOwn(entry, 'v')) {
      fail(`scalar ${key} 结构不完整`);
    }
  }
  return doc;
}
