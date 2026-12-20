import test from 'node:test';
import assert from 'node:assert/strict';

import {
  BACKUP_FORMAT,
  BACKUP_VERSION,
  buildBackup,
  parseBackup,
  serializeBackup,
  validateBackup,
  validateStateData,
} from '../src/core/backup.js';
import {
  ENVELOPE_VERSION,
  STORAGE_KEY,
  createLocalStorageAdapter,
  createStore,
  formatStorageError,
  loadState,
  serializeState,
} from '../src/core/storage.js';
import {
  addEntry,
  addTrip,
  createInitialState,
  setCategoryBudget,
  setMonthlyBudget,
} from '../src/core/model.js';

const NOW = '2026-12-18T10:00:00.000Z';
const EXPORTED = '2026-12-18T12:30:00.000Z';

function sampleState() {
  let state = createInitialState();
  state = addTrip(state, {
    name: '沪杭行', startDate: '2026-12-18', endDate: '2026-12-20', budgetCents: 150000,
  }, { id: 'trip_1', now: NOW }).state;
  state = addEntry(state, {
    amountCents: 1250, date: '2026-12-18', categoryId: 'cat_food', cityId: 'city_shanghai',
    payerId: 'payer_me', tripId: 'trip_1', note: '小笼包',
  }, { id: 'entry_1', now: NOW }).state;
  state = addEntry(state, {
    amountCents: 300, date: '2026-12-19', categoryId: 'cat_coffee', cityId: null,
    payerId: 'payer_companion', tripId: null, note: '',
  }, { id: 'entry_2', now: '2026-12-19T10:00:00.000Z' }).state;
  state = setMonthlyBudget(state, 80000);
  state = setCategoryBudget(state, 'cat_food', 30000);
  return state;
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function changed(mutator) {
  const payload = clone(buildBackup(sampleState(), EXPORTED));
  mutator(payload);
  return parseBackup(JSON.stringify(payload));
}

function expectRejected(result, part) {
  assert.equal(result.ok, false);
  assert.equal(result.state, null);
  assert.ok(result.errors.length > 0, '应给出可读错误');
  if (part) {
    assert.ok(
      result.errors.some((message) => message.includes(part)),
      `expected an error containing "${part}", got: ${result.errors.join(' | ')}`,
    );
  }
}

test('备份：生成、序列化并完整还原', () => {
  const state = sampleState();
  const backup = buildBackup(state, EXPORTED);
  assert.deepEqual(Object.keys(backup), ['format', 'version', 'exportedAt', 'data']);
  assert.equal(backup.format, BACKUP_FORMAT);
  assert.equal(backup.version, BACKUP_VERSION);
  assert.equal(backup.exportedAt, EXPORTED);
  const text = serializeBackup(state, EXPORTED);
  assert.ok(text.includes('\n'));
  const parsed = parseBackup(text);
  assert.equal(parsed.ok, true);
  assert.deepEqual(parsed.errors, []);
  assert.deepEqual(parsed.state, state);
  assert.deepEqual(parsed.summary, {
    entries: 2, trips: 1, categories: 10, cities: 16, payers: 3, anniversaries: 0,
  });
  // 备份是独立副本，改备份不会影响当前账本
  backup.data.entries[0].amountCents = 1;
  backup.data.budgets.byCategoryCents.cat_food = 1;
  backup.data.prefs.lastPayerId = 'x';
  assert.equal(state.entries[0].amountCents, 1250);
  assert.equal(state.budgets.byCategoryCents.cat_food, 30000);
  assert.equal(state.prefs.lastPayerId, 'payer_companion');
  // 校验结果同样不与输入共享引用
  const payload = clone(buildBackup(state, EXPORTED));
  const validated = validateBackup(payload);
  payload.data.entries[0].amountCents = 999;
  assert.equal(validated.state.entries[0].amountCents, 1250);
});

test('备份：空账本合法，默认导出时间可生成', () => {
  const empty = createInitialState();
  const result = parseBackup(serializeBackup(empty));
  assert.equal(result.ok, true);
  assert.deepEqual(result.state.entries, []);
  assert.deepEqual(result.state.trips, []);
  assert.equal(Number.isNaN(Date.parse(serializeBackup(empty) && buildBackup(empty).exportedAt)), false);
});

test('备份：空文件、坏 JSON、错误格式与版本一律拒绝', () => {
  for (const text of ['', '   ', '{', 'not json', 'null', '[]', '"hello"']) {
    const result = parseBackup(text);
    assert.equal(result.ok, false);
    assert.equal(result.state, null);
    assert.ok(result.errors.length > 0);
  }
  assert.equal(parseBackup(null).ok, false);
  assert.equal(parseBackup(undefined).ok, false);
  assert.equal(validateBackup(null).ok, false);
  assert.equal(validateBackup([]).ok, false);
  expectRejected(changed((payload) => { payload.format = 'other-ledger'; }), 'format');
  expectRejected(changed((payload) => { payload.format = 'yantu-ledger'; }), 'format');
  expectRejected(changed((payload) => { payload.version = BACKUP_VERSION + 1; }), '不支持的备份版本');
  expectRejected(changed((payload) => { payload.version = '1'; }), '不支持的备份版本');
  expectRejected(changed((payload) => { delete payload.version; }), '缺少字段「version」');
  expectRejected(changed((payload) => { payload.exportedAt = 'not-a-date'; }), '导出时间');
  expectRejected(changed((payload) => { delete payload.exportedAt; }), '导出时间');
  expectRejected(changed((payload) => { payload.note = 'x'; }), '无法识别的字段');
  expectRejected(changed((payload) => { delete payload.data; }), 'data');
});

test('备份：账本集合缺失、未知字段与空选项', () => {
  for (const key of ['entries', 'trips', 'categories', 'cities', 'payers', 'budgets', 'prefs']) {
    expectRejected(changed((payload) => { delete payload.data[key]; }), key);
  }
  expectRejected(changed((payload) => { payload.data.entries = {}; }), 'entries');
  expectRejected(changed((payload) => { payload.data.trips = null; }), 'trips');
  expectRejected(changed((payload) => { payload.data.categories = 'cats'; }), 'categories');
  expectRejected(changed((payload) => { payload.data.extra = []; }), '无法识别的字段');
  expectRejected(changed((payload) => { payload.data.categories = []; }), '至少需要一个用途');
  expectRejected(changed((payload) => { payload.data.payers = []; }), '至少需要一个付款人');
});

test('备份：选项 ID 与名称的完整性', () => {
  expectRejected(changed((payload) => { payload.data.categories[1].id = payload.data.categories[0].id; }), '重复');
  expectRejected(changed((payload) => { payload.data.cities[1].id = ''; }), 'id 不合法');
  expectRejected(changed((payload) => { payload.data.payers[1].id = 7; }), 'id 不合法');
  expectRejected(changed((payload) => { payload.data.categories[1].name = '美食'; }), '重复');
  expectRejected(changed((payload) => { payload.data.cities[1].name = ' 北京 '; }), '首尾不能有空格');
  expectRejected(changed((payload) => { payload.data.payers[1].name = ''; }), '名称不能为空');
  expectRejected(changed((payload) => { payload.data.categories[1].name = '长'.repeat(21); }), '超过 20 字');
  expectRejected(changed((payload) => { payload.data.cities[1].name = '长'.repeat(21); }), '超过 20 字');
  expectRejected(changed((payload) => { delete payload.data.cities[0].name; }), '缺少字段「name」');
  expectRejected(changed((payload) => { payload.data.categories[0].emoji = ''; }), '图标不合法');
  expectRejected(changed((payload) => { payload.data.categories[0].emoji = '🎈'.repeat(9); }), '图标不合法');
  expectRejected(changed((payload) => { delete payload.data.categories[0].emoji; }), '图标不合法');
  expectRejected(changed((payload) => { payload.data.cities[0].emoji = '🏙️'; }), '无法识别的字段');
  expectRejected(changed((payload) => { payload.data.cities[0] = null; }), '对象');
});

test('备份：流水金额、日期、引用、备注、时间与重复 ID', () => {
  expectRejected(changed((payload) => { payload.data.entries[0].amountCents = 0; }), '金额不合法');
  expectRejected(changed((payload) => { payload.data.entries[0].amountCents = -1; }), '金额不合法');
  expectRejected(changed((payload) => { payload.data.entries[0].amountCents = 1.5; }), '金额不合法');
  expectRejected(changed((payload) => { payload.data.entries[0].amountCents = '1250'; }), '金额不合法');
  expectRejected(changed((payload) => { payload.data.entries[0].amountCents = 1_000_000_000; }), '金额不合法');
  expectRejected(changed((payload) => { delete payload.data.entries[0].amountCents; }), '金额不合法');
  expectRejected(changed((payload) => { payload.data.entries[0].date = '2026-02-30'; }), '日期不合法');
  expectRejected(changed((payload) => { payload.data.entries[0].date = '2026-12-18T00:00:00Z'; }), '日期不合法');
  expectRejected(changed((payload) => { payload.data.entries[0].categoryId = 'cat_missing'; }), '不存在的用途');
  expectRejected(changed((payload) => { payload.data.entries[0].payerId = 'payer_missing'; }), '不存在的付款人');
  expectRejected(changed((payload) => { payload.data.entries[0].cityId = 'city_missing'; }), '不存在的城市');
  expectRejected(changed((payload) => { delete payload.data.entries[0].cityId; }), '不存在的城市');
  expectRejected(changed((payload) => { payload.data.entries[0].tripId = 'trip_missing'; }), '不存在的行程');
  expectRejected(changed((payload) => { payload.data.entries[0].note = '字'.repeat(201); }), '备注不合法');
  expectRejected(changed((payload) => { payload.data.entries[0].note = 123; }), '备注不合法');
  expectRejected(changed((payload) => { payload.data.entries[0].createdAt = 'yesterday'; }), '时间记录不合法');
  expectRejected(changed((payload) => { delete payload.data.entries[0].updatedAt; }), '时间记录不合法');
  expectRejected(changed((payload) => { payload.data.entries[1].id = payload.data.entries[0].id; }), '重复');
  expectRejected(changed((payload) => { payload.data.entries[0].id = ''; }), 'id 不合法');
  expectRejected(changed((payload) => { payload.data.entries[0].extra = true; }), '无法识别的字段');
  expectRejected(changed((payload) => { delete payload.data.entries[0].note; }), '备注不合法');
});

test('备份：行程日期、预算、重名与 ID 完整性', () => {
  expectRejected(changed((payload) => { payload.data.trips[0].startDate = '2026-13-01'; }), '开始日期不合法');
  expectRejected(changed((payload) => { payload.data.trips[0].endDate = '2026-02-30'; }), '结束日期不合法');
  expectRejected(changed((payload) => { payload.data.trips[0].endDate = '2026-12-17'; }), '结束日期早于开始日期');
  expectRejected(changed((payload) => { payload.data.trips[0].name = ''; }), '名称不能为空');
  expectRejected(changed((payload) => { payload.data.trips[0].name = '行'.repeat(31); }), '超过 30 字');
  expectRejected(changed((payload) => { payload.data.trips[0].budgetCents = 0; }), '预算金额不合法');
  expectRejected(changed((payload) => { payload.data.trips[0].budgetCents = 1.5; }), '预算金额不合法');
  expectRejected(changed((payload) => { payload.data.trips[0].budgetCents = '100'; }), '预算金额不合法');
  expectRejected(changed((payload) => { delete payload.data.trips[0].budgetCents; }), '预算金额不合法');
  expectRejected(changed((payload) => { payload.data.trips[0].createdAt = ''; }), '时间记录不合法');
  expectRejected(changed((payload) => { payload.data.trips.push({ ...payload.data.trips[0] }); }), '重复');

  // 两个同名行程（不同 ID）
  const duplicateNames = changed((payload) => {
    payload.data.trips.push({
      ...payload.data.trips[0], id: 'trip_2', name: '沪杭行', startDate: '2027-01-01', endDate: '2027-01-02',
    });
  });
  expectRejected(duplicateNames, '名称「沪杭行」重复');
  // 流水日期在行程外是合法数据，仅提示
  const outside = changed((payload) => { payload.data.entries[0].date = '2026-12-25'; });
  assert.equal(outside.ok, true);
  assert.equal(outside.state.entries[0].date, '2026-12-25');
  assert.equal(outside.warnings.length, 1);
  assert.ok(outside.warnings[0].includes('1 笔关联流水'));
  // 未关联行程不影响
  const noWarning = changed((payload) => { payload.data.entries[1].date = '2030-01-01'; });
  assert.equal(noWarning.ok, true);
  assert.deepEqual(noWarning.warnings, []);
});

test('备份：预算金额、用途引用、偏好设置引用', () => {
  expectRejected(changed((payload) => { payload.data.budgets.monthlyCents = 0; }), 'monthlyCents 不合法');
  expectRejected(changed((payload) => { payload.data.budgets.monthlyCents = 1.5; }), 'monthlyCents 不合法');
  expectRejected(changed((payload) => { payload.data.budgets.monthlyCents = '100'; }), 'monthlyCents 不合法');
  expectRejected(changed((payload) => { delete payload.data.budgets.monthlyCents; }), 'monthlyCents 不合法');
  expectRejected(changed((payload) => { payload.data.budgets.byCategoryCents = []; }), 'byCategoryCents');
  expectRejected(changed((payload) => { payload.data.budgets.byCategoryCents.cat_food = 0; }), '预算金额不合法');
  expectRejected(changed((payload) => { payload.data.budgets.byCategoryCents.cat_food = '300'; }), '预算金额不合法');
  expectRejected(changed((payload) => { payload.data.budgets.byCategoryCents.cat_missing = 300; }), '不存在的用途');
  expectRejected(changed((payload) => { payload.data.budgets.extra = 1; }), '无法识别的字段');
  expectRejected(changed((payload) => { payload.data.prefs.lastCityId = 'city_missing'; }), 'lastCityId');
  expectRejected(changed((payload) => { payload.data.prefs.lastPayerId = 'payer_missing'; }), 'lastPayerId');
  expectRejected(changed((payload) => { payload.data.prefs.extra = 'x'; }), '无法识别的字段');
  expectRejected(changed((payload) => { delete payload.data.prefs.lastCityId; }), 'lastCityId');
  const valid = changed((payload) => {
    payload.data.prefs.lastCityId = null;
    payload.data.budgets.monthlyCents = null;
    payload.data.budgets.byCategoryCents = {};
    payload.data.trips[0].budgetCents = null;
  });
  assert.equal(valid.ok, true);
  assert.equal(valid.state.budgets.monthlyCents, null);
  assert.deepEqual(valid.state.budgets.byCategoryCents, {});
  assert.equal(valid.state.trips[0].budgetCents, null);
  assert.equal(valid.state.prefs.lastCityId, null);
});

test('本机存储解析：首次为空生成初始账本，正常数据完整往返', () => {
  const fresh = loadState(null);
  assert.equal(fresh.status, 'new');
  assert.deepEqual(fresh.state.entries, []);
  assert.deepEqual(fresh.errors, []);
  assert.equal(fresh.raw, null);
  assert.equal(loadState(undefined).status, 'new');

  const state = sampleState();
  const raw = serializeState(state);
  const envelope = JSON.parse(raw);
  assert.equal(envelope.format, 'yantu-ledger');
  assert.equal(envelope.version, ENVELOPE_VERSION);
  assert.equal(Object.keys(envelope).length, 3);
  const loaded = loadState(raw);
  assert.equal(loaded.status, 'ok');
  assert.deepEqual(loaded.state, state);
  assert.equal(loaded.raw, raw);
  assert.deepEqual(loaded.errors, []);
});

test('本机存储解析：损坏数据保留原文并说明原因，不自动重置', () => {
  const rawCases = [
    '{broken',
    '[]',
    'null',
    JSON.stringify({ format: 'other', version: 1, state: createInitialState() }),
    JSON.stringify({ format: 'yantu-ledger', version: ENVELOPE_VERSION + 1, state: createInitialState() }),
    JSON.stringify({ format: 'yantu-ledger', version: 1, state: { entries: [] } }),
  ];
  for (const raw of rawCases) {
    const result = loadState(raw);
    assert.equal(result.status, 'corrupt');
    assert.equal(result.state, null);
    assert.equal(result.raw, raw);
    assert.ok(result.errors.length > 0);
  }
  // 悬空引用在读取时即被识别
  const state = sampleState();
  const envelope = JSON.parse(serializeState(state));
  envelope.state.entries[0].categoryId = 'cat_missing';
  const raw = JSON.stringify(envelope);
  const corrupted = loadState(raw);
  assert.equal(corrupted.status, 'corrupt');
  assert.equal(corrupted.raw, raw);
  assert.ok(corrupted.errors.some((message) => message.includes('不存在的用途')));
  // 空字符串不是「首次使用」，而是损坏
  assert.equal(loadState('').status, 'corrupt');
});

test('账本数据校验函数：独立可用且不修改输入', () => {
  const state = sampleState();
  const snapshot = clone(state);
  const result = validateStateData(state);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(state, snapshot);
  assert.notEqual(result.state, state);
  assert.equal(validateStateData(null).errors.length > 0, true);
  assert.equal(validateStateData([]).errors.length > 0, true);
});

function createMemoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    map,
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      map.set(key, String(value));
    },
  };
}

test('localStorage 适配器：首次读取、保存与重新加载', () => {
  const memory = createMemoryStorage();
  const adapter = createLocalStorageAdapter(memory);
  const first = adapter.load();
  assert.equal(first.status, 'new');
  assert.equal(first.raw, null);
  const state = sampleState();
  adapter.save(state);
  assert.equal(memory.map.has(STORAGE_KEY), true);
  const reloaded = createLocalStorageAdapter(memory).load();
  assert.equal(reloaded.status, 'ok');
  assert.deepEqual(reloaded.state, state);
  // 自定义 key（便于测试或隔离）
  const other = createMemoryStorage();
  createLocalStorageAdapter(other, 'custom-key').save(state);
  assert.equal(other.map.has('custom-key'), true);
  assert.equal(other.map.has(STORAGE_KEY), false);
});

test('localStorage 适配器：不可访问、读取抛错与损坏原文', () => {
  const noStorage = createLocalStorageAdapter(null);
  const unavailable = noStorage.load();
  assert.equal(unavailable.status, 'unavailable');
  assert.equal(unavailable.state, null);
  assert.ok(unavailable.errors.length > 0);
  assert.throws(() => noStorage.save(sampleState()), /不允许访问本机存储/);

  const throwingRead = {
    getItem() { throw new Error('blocked'); },
    setItem() {},
  };
  const blocked = createLocalStorageAdapter(throwingRead).load();
  assert.equal(blocked.status, 'unavailable');
  assert.equal(blocked.state, null);

  const memory = createMemoryStorage({ [STORAGE_KEY]: '{"broken": ' });
  const corrupt = createLocalStorageAdapter(memory).load();
  assert.equal(corrupt.status, 'corrupt');
  assert.equal(corrupt.raw, '{"broken": ');
  assert.equal(memory.map.get(STORAGE_KEY), '{"broken": ', '读取不会覆盖原文');
});

test('Store：写入成功清除错误，写入失败保留内存状态并持续报警', () => {
  const memory = createMemoryStorage();
  const adapter = createLocalStorageAdapter(memory);
  const loaded = adapter.load();
  const store = createStore(loaded.state, adapter);
  const original = store.getState();
  assert.equal(store.persistError, null);

  const first = addEntry(original, {
    amountCents: 1000, date: '2026-12-18', categoryId: 'cat_food', cityId: null,
    payerId: 'payer_me', tripId: null, note: '午饭',
  }, { id: 'e1', now: NOW }).state;
  const saved = store.commit(first);
  assert.equal(saved.ok, true);
  assert.equal(saved.error, null);
  assert.equal(store.persistError, null);
  assert.equal(store.getState(), first);
  assert.equal(JSON.parse(memory.map.get(STORAGE_KEY)).state.entries.length, 1);

  // 模拟配额不足：内存保留修改，但明确报告失败
  const realSetItem = memory.setItem.bind(memory);
  memory.setItem = () => {
    const error = new Error('quota');
    error.name = 'QuotaExceededError';
    throw error;
  };
  const second = addEntry(first, {
    amountCents: 2000, date: '2026-12-19', categoryId: 'cat_food', cityId: null,
    payerId: 'payer_me', tripId: null, note: '',
  }, { id: 'e2', now: NOW }).state;
  const failed = store.commit(second);
  assert.equal(failed.ok, false);
  assert.equal(failed.error, '本机存储空间不足');
  assert.equal(store.persistError, '本机存储空间不足');
  assert.equal(store.getState(), second, '内存中仍保留本次修改');
  assert.equal(store.getState().entries.length, 2);
  assert.equal(JSON.parse(memory.map.get(STORAGE_KEY)).state.entries.length, 1, '磁盘仍是上一次成功保存的状态');

  // 恢复可写后下一次成功后清除错误
  memory.setItem = realSetItem;
  const retried = store.commit(store.getState());
  assert.equal(retried.ok, true);
  assert.equal(store.persistError, null);
  assert.equal(JSON.parse(memory.map.get(STORAGE_KEY)).state.entries.length, 2);
});

test('存储错误文案：配额、安全错误、普通异常', () => {
  assert.equal(formatStorageError({ name: 'QuotaExceededError' }), '本机存储空间不足');
  assert.equal(formatStorageError({ name: 'NS_ERROR_DOM_QUOTA_REACHED' }), '本机存储空间不足');
  assert.equal(formatStorageError({ code: 22, name: 'Whatever' }), '本机存储空间不足');
  assert.equal(formatStorageError({ name: 'SecurityError' }), '浏览器不允许访问本机存储');
  assert.equal(formatStorageError(new Error('disk full')), 'disk full');
  assert.equal(formatStorageError(null), '未知错误');
});

test('备份颜色与城市：v4 往返保留，重复颜色合法，逐日行程被保留，缺失或非法被拒绝', () => {
  const state = sampleState();
  state.trips.push({ ...state.trips[0], id: 'trip_2', name: '复查', colorId: state.trips[0].colorId });
  const backup = buildBackup(state, EXPORTED);
  assert.equal(backup.version, BACKUP_VERSION);
  assert.equal(backup.data.trips[0].colorId, 'terracotta');
  assert.deepEqual(backup.data.trips[0].itinerary, []);
  const parsed = parseBackup(serializeBackup(state, EXPORTED));
  assert.equal(parsed.ok, true);
  assert.deepEqual(parsed.state.trips.map((trip) => trip.colorId), ['terracotta', 'terracotta']);

  for (const mutate of [
    (payload) => { delete payload.data.trips[0].colorId; },
    (payload) => { payload.data.trips[0].colorId = 'neon'; },
    (payload) => { payload.data.trips[0].colorId = ''; },
    (payload) => { payload.data.trips[0].colorId = null; },
  ]) {
    const before = clone(buildBackup(sampleState(), EXPORTED));
    const payload = clone(before);
    mutate(payload);
    const snapshot = clone(payload);
    const result = validateBackup(payload);
    expectRejected(result, '日历颜色');
    assert.deepEqual(payload, snapshot, '校验失败不能改输入');
  }
});

test('备份颜色：v1 旧备份可导入，按日期补色并输出 v4', () => {
  const payload = JSON.parse(serializeBackup(sampleState(), EXPORTED));
  payload.version = 1;
  delete payload.data.story;
  for (const trip of payload.data.trips) {
    delete trip.colorId;
    delete trip.cityId;
    delete trip.itinerary;
  }
  for (const city of payload.data.cities) delete city.colorId;
  // 再造两段没有颜色的旧行程，验证按开始日期而不是数组顺序分配。
  payload.data.trips.push(
    { id: 'trip_late', name: '后来', startDate: '2026-12-25', endDate: '2026-12-26', budgetCents: null, createdAt: NOW, updatedAt: NOW },
    { id: 'trip_early', name: '更早', startDate: '2026-12-01', endDate: '2026-12-02', budgetCents: null, createdAt: NOW, updatedAt: NOW },
  );
  const parsed = validateBackup(payload);
  assert.equal(parsed.ok, true, JSON.stringify(parsed.errors));
  assert.equal(parsed.state.trips.find((trip) => trip.id === 'trip_early').colorId, 'terracotta');
  assert.equal(parsed.state.trips.find((trip) => trip.id === 'trip_1').colorId, 'amber');
  assert.equal(parsed.state.trips.find((trip) => trip.id === 'trip_late').colorId, 'olive');
  assert.equal(buildBackup(parsed.state).version, BACKUP_VERSION);
  assert.ok(buildBackup(parsed.state).data.trips.every((trip) => typeof trip.colorId === 'string'));
  assert.ok(buildBackup(parsed.state).data.trips.every((trip) => Array.isArray(trip.itinerary) && trip.itinerary.length === 0));
  assert.ok(parsed.state.cities.every((city) => typeof city.colorId === 'string'));
  assert.deepEqual(parsed.state.story, { togetherSince: null, anniversaries: [] });
  // v1 里不应出现 colorId 字段（旧格式没有这个字段）
  payload.data.trips[0].colorId = 'terracotta';
  expectRejected(validateBackup(payload), '无法识别的字段');
});

test('本机存储颜色：v1、v2 旧信封迁移，v3 转逐日行程，v4 坏色保留原文并拒绝', () => {
  const legacy = JSON.parse(serializeState(sampleState()));
  legacy.version = 1;
  delete legacy.state.trips[0].colorId;
  delete legacy.state.trips[0].cityId;
  delete legacy.state.trips[0].itinerary;
  delete legacy.state.story;
  for (const city of legacy.state.cities) delete city.colorId;
  const legacyRaw = JSON.stringify(legacy);
  const loaded = loadState(legacyRaw);
  assert.equal(loaded.status, 'ok');
  assert.equal(loaded.state.trips[0].colorId, 'terracotta');
  assert.deepEqual(loaded.state.trips[0].itinerary, []);
  assert.equal(loaded.state.trips[0].cityId, undefined);
  assert.deepEqual(loaded.state.story, { togetherSince: null, anniversaries: [] });
  assert.equal(loaded.raw, legacyRaw);
  assert.equal(JSON.parse(serializeState(loaded.state)).version, ENVELOPE_VERSION);
  assert.equal(JSON.parse(serializeState(loaded.state)).state.trips[0].colorId, 'terracotta');
  assert.ok(loaded.state.cities.every((city) => typeof city.colorId === 'string'));

  // v2 的信封没有 story/cityId，读取后自动迁移，保留原颜色。
  const v2 = JSON.parse(serializeState(sampleState()));
  v2.version = 2;
  delete v2.state.story;
  delete v2.state.trips[0].itinerary;
  for (const city of v2.state.cities) delete city.colorId;
  const loadedV2 = loadState(JSON.stringify(v2));
  assert.equal(loadedV2.status, 'ok');
  assert.equal(loadedV2.state.trips[0].colorId, 'terracotta');
  assert.equal(loadedV2.state.trips[0].cityId, undefined);
  assert.deepEqual(loadedV2.state.trips[0].itinerary, []);
  assert.deepEqual(loadedV2.state.story, { togetherSince: null, anniversaries: [] });

  // v3 的单一相聚城市会展开为逐日安排，颜色和原城市都不丢失。
  const v3 = JSON.parse(serializeState(sampleState()));
  v3.version = 3;
  delete v3.state.trips[0].itinerary;
  for (const city of v3.state.cities) delete city.colorId;
  v3.state.trips[0].cityId = 'city_shanghai';
  const loadedV3 = loadState(JSON.stringify(v3));
  assert.equal(loadedV3.status, 'ok', JSON.stringify(loadedV3.errors));
  assert.deepEqual(loadedV3.state.trips[0].itinerary, [
    { date: '2026-12-18', cityId: 'city_shanghai' },
    { date: '2026-12-19', cityId: 'city_shanghai' },
    { date: '2026-12-20', cityId: 'city_shanghai' },
  ]);
  assert.equal(loadedV3.state.trips[0].colorId, 'terracotta');

  const bad = JSON.parse(serializeState(sampleState()));
  delete bad.state.trips[0].colorId;
  const badRaw = JSON.stringify(bad);
  const rejected = loadState(badRaw);
  assert.equal(rejected.status, 'corrupt');
  assert.equal(rejected.state, null);
  assert.equal(rejected.raw, badRaw);
  assert.ok(rejected.errors.some((message) => message.includes('日历颜色')));
});
