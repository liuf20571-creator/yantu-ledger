/**
 * 备份文件与账本数据的校验。
 *
 * 校验失败时返回全部可读的错误信息，绝不修改当前数据。
 */

import { MAX_CENTS } from './money.js';
import { addDaysKey, isDateKey } from './dates.js';
import { MAX_ANNIVERSARIES, MAX_ANNIVERSARY_TITLE_LENGTH } from './story.js';
import { isValidPayerAvatar } from './avatar.js';
import {
  DEFAULT_PAYER_ID,
  MAX_NAME_LENGTH,
  MAX_NOTE_LENGTH,
  MAX_TRIP_NAME_LENGTH,
  OPTION_META,
  assignLegacyTripColors,
  isTripColorId,
  normalizeCityRecord,
} from './model.js';

export const BACKUP_FORMAT = 'yantu-ledger-backup';
export const BACKUP_VERSION = 5;
export const SUPPORTED_BACKUP_VERSIONS = [1, 2, 3, 4, 5];

const DATA_KEYS = ['entries', 'trips', 'categories', 'cities', 'payers', 'budgets', 'prefs'];
const DATA_KEYS_V3 = [...DATA_KEYS, 'story'];
const STORY_KEYS = ['togetherSince', 'anniversaries'];
const ANNIVERSARY_KEYS = ['id', 'title', 'date', 'yearly', 'createdAt', 'updatedAt'];
const ENTRY_KEYS = [
  'id',
  'amountCents',
  'date',
  'categoryId',
  'cityId',
  'payerId',
  'tripId',
  'note',
  'createdAt',
  'updatedAt',
];
const TRIP_KEYS = ['id', 'name', 'startDate', 'endDate', 'budgetCents', 'createdAt', 'updatedAt'];
const TRIP_KEYS_V2 = [...TRIP_KEYS, 'colorId'];
const TRIP_KEYS_V3 = [...TRIP_KEYS_V2, 'cityId'];
const TRIP_KEYS_V4 = [...TRIP_KEYS_V2, 'itinerary'];
const ITINERARY_KEYS = ['date', 'cityId'];

function isPlainObject(value) {
  return Object.prototype.toString.call(value) === '[object Object]';
}

function isCents(value) {
  return Number.isInteger(value) && value > 0 && value <= MAX_CENTS;
}

function isTimestamp(value) {
  return typeof value === 'string' && value.length <= 40 && !Number.isNaN(Date.parse(value));
}

function isUsableId(value) {
  return typeof value === 'string' && value.length > 0 && value.length <= 100 && value === value.trim();
}

function checkObject(value, allowedKeys, label, errors, optionalKeys = []) {
  if (!isPlainObject(value)) {
    errors.push(`${label} 应该是一个对象`);
    return false;
  }
  for (const key of allowedKeys) {
    if (!Object.prototype.hasOwnProperty.call(value, key) && !optionalKeys.includes(key)) {
      errors.push(`${label} 缺少字段「${key}」`);
    }
  }
  for (const key of Object.keys(value)) {
    if (!allowedKeys.includes(key)) {
      errors.push(`${label} 含有无法识别的字段「${key}」`);
    }
  }
  return true;
}

function validateOptionList(value, kind, label, errors, version = BACKUP_VERSION) {
  if (!Array.isArray(value)) {
    errors.push(`${label} 应该是一个列表`);
    return [];
  }
  const meta = OPTION_META[kind];
  const isCityColor = kind === 'city' && version >= 4;
  const hasPayerAvatar = kind === 'payer' && version >= 5;
  const allowedKeys = meta.hasEmoji
    ? ['id', 'name', 'emoji']
    : isCityColor
      ? ['id', 'name', 'colorId']
      : hasPayerAvatar
        ? ['id', 'name', 'avatar']
        : ['id', 'name'];
  let list = [];
  const ids = new Set();
  const names = new Set();
  value.forEach((item, index) => {
    const where = `${label}第 ${index + 1} 项`;
    if (!checkObject(item, allowedKeys, where, errors, hasPayerAvatar ? ['avatar'] : [])) return;
    let ok = true;
    if (!isUsableId(item.id)) {
      errors.push(`${where} 的 id 不合法`);
      ok = false;
    } else if (ids.has(item.id)) {
      errors.push(`${where} 的 id「${item.id}」重复`);
      ok = false;
    } else {
      ids.add(item.id);
    }
    if (typeof item.name !== 'string' || !item.name || item.name !== item.name.trim()) {
      errors.push(`${where} 的名称不能为空，且首尾不能有空格`);
      ok = false;
    } else if (item.name.length > meta.maxLength) {
      errors.push(`${where} 的名称超过 ${meta.maxLength} 字`);
      ok = false;
    } else if (names.has(item.name.toLowerCase())) {
      errors.push(`${where} 的名称「${item.name}」重复`);
      ok = false;
    } else {
      names.add(item.name.toLowerCase());
    }
    if (meta.hasEmoji) {
      if (typeof item.emoji !== 'string' || !item.emoji || item.emoji.length > 16) {
        errors.push(`${where} 的图标不合法`);
        ok = false;
      } else if (item.emoji !== item.emoji.trim()) {
        errors.push(`${where} 的图标首尾不能有空格`);
        ok = false;
      }
    }
    if (isCityColor && !isTripColorId(item.colorId)) {
      errors.push(`${where} 的颜色不合法`);
      ok = false;
    }
    if (hasPayerAvatar && Object.prototype.hasOwnProperty.call(item, 'avatar')
      && !isValidPayerAvatar(item.avatar)) {
      errors.push(`${where} 的头像不合法`);
      ok = false;
    }
    if (ok) list.push(meta.hasEmoji
      ? { id: item.id, name: item.name, emoji: item.emoji }
      : isCityColor
        ? { id: item.id, name: item.name, colorId: item.colorId }
        : hasPayerAvatar && isValidPayerAvatar(item.avatar)
          ? { id: item.id, name: item.name, avatar: item.avatar }
          : { id: item.id, name: item.name });
  });
  if (kind === 'city') list = list.map(normalizeCityRecord);
  return list;
}

/**
 * 校验账本数据本体（用于备份 data 与 localStorage 中的 state）。
 * 返回 { state, errors, warnings }。
 */
export function validateStateData(data, options = {}) {
  const version = options.version ?? BACKUP_VERSION;
  const errors = [];
  const warnings = [];
  const hasStory = version >= 3;
  if (!checkObject(data, hasStory ? DATA_KEYS_V3 : DATA_KEYS, 'data', errors)) {
    return { state: null, errors, warnings };
  }

  const categories = validateOptionList(data.categories, 'category', 'data.categories', errors, version);
  const cities = validateOptionList(data.cities, 'city', 'data.cities', errors, version);
  const payers = validateOptionList(data.payers, 'payer', 'data.payers', errors, version);
  if (categories.length === 0) errors.push('data.categories 至少需要一个用途');
  if (payers.length === 0) errors.push('data.payers 至少需要一个付款人');
  const categoryIds = new Set(categories.map((item) => item.id));
  const cityIds = new Set(cities.map((item) => item.id));
  const payerIds = new Set(payers.map((item) => item.id));

  let trips = [];
  const tripMap = new Map();
  if (!Array.isArray(data.trips)) {
    errors.push('data.trips 应该是一个列表');
  } else {
    const tripIds = new Set();
    const tripNames = new Set();
    data.trips.forEach((item, index) => {
      const where = `data.trips 第 ${index + 1} 项`;
      const expectedKeys =
        version === 1 ? TRIP_KEYS : version === 2 ? TRIP_KEYS_V2 : version === 3 ? TRIP_KEYS_V3 : TRIP_KEYS_V4;
      if (!checkObject(item, expectedKeys, where, errors)) return;
      let ok = true;
      if (!isUsableId(item.id)) {
        errors.push(`${where} 的 id 不合法`);
        ok = false;
      } else if (tripIds.has(item.id)) {
        errors.push(`${where} 的 id「${item.id}」重复`);
        ok = false;
      } else {
        tripIds.add(item.id);
      }
      if (typeof item.name !== 'string' || !item.name || item.name !== item.name.trim()) {
        errors.push(`${where} 的名称不能为空，且首尾不能有空格`);
        ok = false;
      } else if (item.name.length > MAX_TRIP_NAME_LENGTH) {
        errors.push(`${where} 的名称超过 ${MAX_TRIP_NAME_LENGTH} 字`);
        ok = false;
      } else if (tripNames.has(item.name.toLowerCase())) {
        errors.push(`${where} 的名称「${item.name}」重复`);
        ok = false;
      } else {
        tripNames.add(item.name.toLowerCase());
      }
      if (!isDateKey(item.startDate)) {
        errors.push(`${where} 的开始日期不合法`);
        ok = false;
      }
      if (!isDateKey(item.endDate)) {
        errors.push(`${where} 的结束日期不合法`);
        ok = false;
      } else if (isDateKey(item.startDate) && item.endDate < item.startDate) {
        errors.push(`${where} 的结束日期早于开始日期`);
        ok = false;
      }
      if (item.budgetCents !== null && !isCents(item.budgetCents)) {
        errors.push(`${where} 的预算金额不合法`);
        ok = false;
      }
      if (version !== 1 && !isTripColorId(item.colorId)) {
        errors.push(`${where} 的日历颜色不合法`);
        ok = false;
      }
      if (version === 3 && item.cityId !== null && !cityIds.has(item.cityId)) {
        errors.push(`${where} 的相聚城市引用不合法`);
        ok = false;
      }
      let itinerary = [];
      if (version >= 4) {
        const seenDates = new Set();
        if (!Array.isArray(item.itinerary)) {
          errors.push(`${where} 的城市安排不合法`);
          ok = false;
        } else {
          for (const day of item.itinerary) {
            if (!isPlainObject(day) || Object.keys(day).length !== ITINERARY_KEYS.length ||
                !Object.prototype.hasOwnProperty.call(day, 'date') ||
                !Object.prototype.hasOwnProperty.call(day, 'cityId')) {
              errors.push(`${where} 的城市安排含有无效项`);
              ok = false;
              continue;
            }
            if (!isDateKey(day.date) || day.date < item.startDate || day.date > item.endDate ||
                !cityIds.has(day.cityId) || seenDates.has(day.date)) {
              errors.push(`${where} 的城市安排日期或城市不合法`);
              ok = false;
              continue;
            }
            seenDates.add(day.date);
            itinerary.push({ date: day.date, cityId: day.cityId });
          }
          itinerary.sort((a, b) => a.date.localeCompare(b.date));
        }
      } else if (version === 3 && item.cityId !== null && isDateKey(item.startDate) && isDateKey(item.endDate) && item.endDate >= item.startDate) {
        let date = item.startDate;
        while (date <= item.endDate) {
          itinerary.push({ date, cityId: item.cityId });
          date = addDaysKey(date, 1);
        }
      }
      if (!isTimestamp(item.createdAt) || !isTimestamp(item.updatedAt)) {
        errors.push(`${where} 的时间记录不合法`);
        ok = false;
      }
      if (ok) {
        const trip = {
          id: item.id,
          name: item.name,
          startDate: item.startDate,
          endDate: item.endDate,
          budgetCents: item.budgetCents,
          createdAt: item.createdAt,
          updatedAt: item.updatedAt,
          ...(version === 1 ? {} : { colorId: item.colorId }),
          itinerary,
        };
        trips.push(trip);
        tripMap.set(trip.id, trip);
      }
    });
    // 旧备份只认识原来的七个字段。校验通过后按开始日期补上颜色，顺序保持原样。
    if (version === 1) {
      const colored = assignLegacyTripColors(trips);
      trips = colored;
      tripMap.clear();
      for (const trip of trips) tripMap.set(trip.id, trip);
    }
    for (const trip of trips) {
      if (!Array.isArray(trip.itinerary)) trip.itinerary = [];
      if (!isTripColorId(trip.colorId)) trip.colorId = 'terracotta';
    }
  }

  let entries = [];
  let outsideTripCount = 0;
  if (!Array.isArray(data.entries)) {
    errors.push('data.entries 应该是一个列表');
  } else {
    const entryIds = new Set();
    data.entries.forEach((item, index) => {
      const where = `data.entries 第 ${index + 1} 项`;
      if (!checkObject(item, ENTRY_KEYS, where, errors)) return;
      let ok = true;
      if (!isUsableId(item.id)) {
        errors.push(`${where} 的 id 不合法`);
        ok = false;
      } else if (entryIds.has(item.id)) {
        errors.push(`${where} 的 id「${item.id}」重复`);
        ok = false;
      } else {
        entryIds.add(item.id);
      }
      if (!isCents(item.amountCents)) {
        errors.push(`${where} 的金额不合法`);
        ok = false;
      }
      if (!isDateKey(item.date)) {
        errors.push(`${where} 的日期不合法`);
        ok = false;
      }
      if (typeof item.categoryId !== 'string' || !categoryIds.has(item.categoryId)) {
        errors.push(`${where} 引用了不存在的用途`);
        ok = false;
      }
      if (typeof item.payerId !== 'string' || !payerIds.has(item.payerId)) {
        errors.push(`${where} 引用了不存在的付款人`);
        ok = false;
      }
      if (item.cityId !== null && (typeof item.cityId !== 'string' || !cityIds.has(item.cityId))) {
        errors.push(`${where} 引用了不存在的城市`);
        ok = false;
      }
      if (item.tripId !== null && (typeof item.tripId !== 'string' || !tripMap.has(item.tripId))) {
        errors.push(`${where} 引用了不存在的行程`);
        ok = false;
      }
      if (typeof item.note !== 'string' || item.note.length > MAX_NOTE_LENGTH) {
        errors.push(`${where} 的备注不合法或超过 ${MAX_NOTE_LENGTH} 字`);
        ok = false;
      }
      if (!isTimestamp(item.createdAt) || !isTimestamp(item.updatedAt)) {
        errors.push(`${where} 的时间记录不合法`);
        ok = false;
      }
      if (ok) {
        entries.push({
          id: item.id,
          amountCents: item.amountCents,
          date: item.date,
          categoryId: item.categoryId,
          cityId: item.cityId,
          payerId: item.payerId,
          tripId: item.tripId,
          note: item.note,
          createdAt: item.createdAt,
          updatedAt: item.updatedAt,
        });
        const trip = item.tripId ? tripMap.get(item.tripId) : null;
        if (trip && (item.date < trip.startDate || item.date > trip.endDate)) outsideTripCount += 1;
      }
    });
    if (outsideTripCount > 0) {
      warnings.push(`有 ${outsideTripCount} 笔关联流水的日期在对应行程之外，仍会按关联关系计入行程`);
    }
  }

  let budgets = { monthlyCents: null, byCategoryCents: {} };
  if (checkObject(data.budgets, ['monthlyCents', 'byCategoryCents'], 'data.budgets', errors)) {
    if (data.budgets.monthlyCents !== null && !isCents(data.budgets.monthlyCents)) {
      errors.push('data.budgets.monthlyCents 不合法');
    }
    if (!isPlainObject(data.budgets.byCategoryCents)) {
      errors.push('data.budgets.byCategoryCents 应该是一个对象');
    } else {
      const byCategoryCents = {};
      for (const [categoryId, cents] of Object.entries(data.budgets.byCategoryCents)) {
        if (!categoryIds.has(categoryId)) {
          errors.push('data.budgets 引用了不存在的用途');
        } else if (!isCents(cents)) {
          errors.push('data.budgets.byCategoryCents 中的预算金额不合法');
        } else {
          byCategoryCents[categoryId] = cents;
        }
      }
      budgets = {
        monthlyCents: isCents(data.budgets.monthlyCents) ? data.budgets.monthlyCents : null,
        byCategoryCents,
      };
    }
  }

  const prefs = { lastCityId: null, lastPayerId: DEFAULT_PAYER_ID };
  if (checkObject(data.prefs, ['lastCityId', 'lastPayerId'], 'data.prefs', errors)) {
    if (data.prefs.lastCityId !== null && !cityIds.has(data.prefs.lastCityId)) {
      errors.push('data.prefs.lastCityId 引用了不存在的城市');
    } else {
      prefs.lastCityId = data.prefs.lastCityId;
    }
    if (data.prefs.lastPayerId !== null && !payerIds.has(data.prefs.lastPayerId)) {
      errors.push('data.prefs.lastPayerId 引用了不存在的付款人');
    } else {
      prefs.lastPayerId = data.prefs.lastPayerId;
    }
    if (prefs.lastPayerId === null && payerIds.has(DEFAULT_PAYER_ID)) {
      prefs.lastPayerId = DEFAULT_PAYER_ID;
    }
  }

  let story = { togetherSince: null, anniversaries: [] };
  if (hasStory) {
    if (checkObject(data.story, STORY_KEYS, 'data.story', errors)) {
      const rawStory = data.story;
      if (rawStory.togetherSince !== null && !isDateKey(rawStory.togetherSince)) {
        errors.push('data.story.togetherSince 的日期不合法');
      } else {
        story.togetherSince = rawStory.togetherSince;
      }
      if (!Array.isArray(rawStory.anniversaries)) {
        errors.push('data.story.anniversaries 应该是一个列表');
      } else {
        if (rawStory.anniversaries.length > MAX_ANNIVERSARIES) {
          errors.push(`data.story.anniversaries 最多只能有 ${MAX_ANNIVERSARIES} 个纪念日`);
        }
        const anniversaryIds = new Set();
        rawStory.anniversaries.forEach((item, index) => {
          const where = `data.story.anniversaries 第 ${index + 1} 项`;
          if (!checkObject(item, ANNIVERSARY_KEYS, where, errors)) return;
          let ok = true;
          if (!isUsableId(item.id)) {
            errors.push(`${where} 的 id 不合法`);
            ok = false;
          } else if (anniversaryIds.has(item.id)) {
            errors.push(`${where} 的 id「${item.id}」重复`);
            ok = false;
          } else {
            anniversaryIds.add(item.id);
          }
          if (typeof item.title !== 'string' || !item.title || item.title !== item.title.trim()) {
            errors.push(`${where} 的名称不能为空，且首尾不能有空格`);
            ok = false;
          } else if (item.title.length > MAX_ANNIVERSARY_TITLE_LENGTH) {
            errors.push(`${where} 的名称超过 ${MAX_ANNIVERSARY_TITLE_LENGTH} 字`);
            ok = false;
          }
          if (!isDateKey(item.date)) {
            errors.push(`${where} 的日期不合法`);
            ok = false;
          }
          if (typeof item.yearly !== 'boolean') {
            errors.push(`${where} 的重复设置不合法`);
            ok = false;
          }
          if (!isTimestamp(item.createdAt) || !isTimestamp(item.updatedAt)) {
            errors.push(`${where} 的时间记录不合法`);
            ok = false;
          }
          if (ok) {
            story.anniversaries.push({
              id: item.id,
              title: item.title,
              date: item.date,
              yearly: item.yearly,
              createdAt: item.createdAt,
              updatedAt: item.updatedAt,
            });
          }
        });
      }
    }
  }

  if (errors.length > 0) return { state: null, errors, warnings };
  return {
    state: { entries, trips, categories, cities, payers, budgets, prefs, story },
    errors: [],
    warnings,
  };
}

function failure(errors, warnings = []) {
  return { ok: false, errors, warnings, state: null };
}

/** 校验一个已经 JSON.parse 的备份对象。 */
export function validateBackup(payload) {
  const errors = [];
  const warnings = [];
  if (!isPlainObject(payload)) return failure(['备份文件的顶层应该是一个 JSON 对象']);
  checkObject(payload, ['format', 'version', 'exportedAt', 'data'], '备份文件', errors);
  if (payload.format !== BACKUP_FORMAT) {
    errors.push('这不是「沿途记账」的备份文件（format 不匹配）');
  }
  const supported = SUPPORTED_BACKUP_VERSIONS.includes(payload.version);
  if (!supported) {
    errors.push(`不支持的备份版本：${String(payload.version)}（当前支持版本 ${SUPPORTED_BACKUP_VERSIONS.join('、')}）`);
  }
  if (!isTimestamp(payload.exportedAt)) errors.push('备份文件的导出时间不合法');
  const dataResult = validateStateData(payload.data, {
    version: supported ? payload.version : BACKUP_VERSION,
  });
  errors.push(...dataResult.errors);
  warnings.push(...dataResult.warnings);
  if (errors.length > 0) return failure(errors, warnings);
  return {
    ok: true,
    state: dataResult.state,
    errors: [],
    warnings,
    summary: {
      entries: dataResult.state.entries.length,
      trips: dataResult.state.trips.length,
      categories: dataResult.state.categories.length,
      cities: dataResult.state.cities.length,
      payers: dataResult.state.payers.length,
      anniversaries: dataResult.state.story.anniversaries.length,
    },
  };
}

/** 解析并校验备份文本。 */
export function parseBackup(text) {
  if (typeof text !== 'string' || text.trim() === '') {
    return failure(['备份文件是空的']);
  }
  let payload;
  try {
    payload = JSON.parse(text);
  } catch {
    return failure(['备份文件不是有效的 JSON，可能已损坏']);
  }
  return validateBackup(payload);
}

function cloneStateData(state) {
  return {
    entries: state.entries.map((entry) => ({ ...entry })),
    trips: state.trips.map((trip) => ({
      ...trip,
      itinerary: (trip.itinerary || []).map((day) => ({ ...day })),
    })),
    categories: state.categories.map((item) => ({ ...item })),
    cities: state.cities.map((item) => ({ ...item })),
    payers: state.payers.map((item) => ({ ...item })),
    budgets: {
      monthlyCents: state.budgets.monthlyCents,
      byCategoryCents: { ...state.budgets.byCategoryCents },
    },
    prefs: { ...state.prefs },
    story: {
      togetherSince: state.story?.togetherSince ?? null,
      anniversaries: (state.story?.anniversaries || []).map((item) => ({ ...item })),
    },
  };
}

/** 生成可下载的备份对象。 */
export function buildBackup(state, exportedAt = new Date().toISOString()) {
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt,
    data: cloneStateData(state),
  };
}

/** 生成缩进后的备份文本。 */
export function serializeBackup(state, exportedAt) {
  return JSON.stringify(buildBackup(state, exportedAt), null, 2);
}
