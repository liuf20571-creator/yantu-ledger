import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_PAYER_ID,
  NO_VALUE,
  TRIP_COLORS,
  ValidationError,
  addEntry,
  addOption,
  addTrip,
  assignLegacyTripColors,
  createInitialState,
  deleteEntry,
  deleteOption,
  deleteTrip,
  filterEntries,
  findTripForDate,
  getBudgetStatus,
  getCategoryBudgetStatuses,
  getCityColor,
  getDefaultTripColorId,
  getEntryById,
  getMonthlyBudgetStatus,
  getOptions,
  getTripById,
  getTripCityIdForDate,
  getTripColor,
  getTripColorIdForDate,
  getTripItinerary,
  getTripItinerarySummary,
  getTripSummary,
  groupEntries,
  groupEntriesByDate,
  isOptionUsed,
  isTripColorId,
  normalizeCityRecord,
  setCategoryBudget,
  setMonthlyBudget,
  sortEntriesAsc,
  sortEntriesDesc,
  sortTrips,
  sumCents,
  updateEntry,
  updateOption,
  updateTrip,
  validateEntry,
  validateOption,
  validateTrip,
} from '../src/core/model.js';
import { daysInMonth, getTripStatus } from '../src/core/dates.js';

const NOW = '2026-12-18T10:00:00.000Z';
let seq = 0;

function entryDraft(overrides = {}) {
  return {
    amountCents: 1000,
    date: '2026-12-18',
    categoryId: 'cat_food',
    cityId: 'city_shanghai',
    payerId: 'payer_me',
    tripId: null,
    note: '',
    ...overrides,
  };
}

function append(state, overrides = {}, options = {}) {
  seq += 1;
  const { id, ...fields } = overrides;
  return addEntry(state, entryDraft(fields), {
    id: options.id || id || `e_auto_${seq}`,
    now: options.now || NOW,
  }).state;
}

function errorsOf(fn) {
  try {
    fn();
  } catch (error) {
    assert.ok(error instanceof ValidationError, `expected ValidationError, got ${error}`);
    return error.errors;
  }
  assert.fail('expected a ValidationError');
}

function makeDataset() {
  let state = createInitialState();
  state = addTrip(state, {
    name: '沪杭行',
    startDate: '2026-12-18',
    endDate: '2026-12-19',
    budgetCents: 15000,
  }, { id: 'trip_t1', now: NOW }).state;
  state = append(state, {
    id: 'e1', amountCents: 1200, date: '2026-12-18', categoryId: 'cat_food',
    cityId: 'city_shanghai', payerId: 'payer_me', tripId: 'trip_t1', note: '小笼包',
  }, { now: '2026-12-18T10:00:00.000Z' });
  state = append(state, {
    id: 'e2', amountCents: 300, date: '2026-12-18', categoryId: 'cat_coffee',
    cityId: 'city_shanghai', payerId: 'payer_me', tripId: 'trip_t1', note: '拿铁',
  }, { now: '2026-12-18T11:00:00.000Z' });
  state = append(state, {
    id: 'e3', amountCents: 8000, date: '2026-12-19', categoryId: 'cat_stay',
    cityId: 'city_hangzhou', payerId: 'payer_company', tripId: 'trip_t1', note: '酒店',
  }, { now: '2026-12-19T09:00:00.000Z' });
  state = append(state, {
    id: 'e4', amountCents: 500, date: '2026-11-30', categoryId: 'cat_food',
    cityId: null, payerId: 'payer_companion', tripId: null, note: '路边摊',
  }, { now: '2026-11-30T12:00:00.000Z' });
  state = append(state, {
    id: 'e5', amountCents: 2000, date: '2026-12-05', categoryId: 'cat_shopping',
    cityId: 'city_beijing', payerId: 'payer_me', tripId: null, note: '礼物',
  }, { now: '2026-12-05T12:00:00.000Z' });
  return state;
}

test('初始账本：内置选项、空流水、无预设预算与演示数据', () => {
  const state = createInitialState();
  assert.deepEqual(state.entries, []);
  assert.deepEqual(state.trips, []);
  assert.equal(state.categories.length, 10);
  assert.equal(state.cities.length, 16);
  assert.equal(state.payers.length, 3);
  assert.equal(DEFAULT_PAYER_ID, 'payer_me');
  assert.deepEqual(state.budgets, { monthlyCents: null, byCategoryCents: {} });
  assert.equal(state.prefs.lastPayerId, 'payer_me');
  assert.equal(state.prefs.lastCityId, null);
  assert.ok(state.categories.some((item) => item.name === '美食' && item.emoji));
  // 每次返回全新对象，改内置选项不会污染下一次初始化
  state.categories[0].name = '被改了';
  assert.equal(createInitialState().categories[0].name, '美食');
});

test('新增流水：保存整数分、生成时间、记住上次城市与付款人', () => {
  const state = createInitialState();
  const { entry, state: next } = addEntry(
    state,
    entryDraft({ amountCents: 1250, note: '  城隍庙小笼包  ', cityId: 'city_shanghai' }),
    { id: 'e_custom', now: NOW },
  );
  assert.equal(entry.id, 'e_custom');
  assert.equal(entry.amountCents, 1250);
  assert.equal(entry.note, '城隍庙小笼包');
  assert.equal(entry.createdAt, NOW);
  assert.equal(entry.updatedAt, NOW);
  assert.equal(Object.keys(entry).length, 10);
  assert.equal(state.entries.length, 0, '不修改旧状态');
  assert.equal(next.entries.length, 1);
  assert.equal(next.entries[0], entry);
  assert.equal(next.prefs.lastCityId, 'city_shanghai');
  assert.equal(next.prefs.lastPayerId, 'payer_me');
  assert.equal(next.trips.length, 0);
});

test('新增流水：空城市与空行程归一为 null', () => {
  let state = createInitialState();
  state = append(state, { cityId: '', tripId: '', note: '   ' });
  assert.equal(state.entries[0].cityId, null);
  assert.equal(state.entries[0].tripId, null);
  assert.equal(state.entries[0].note, '');
  assert.equal(state.prefs.lastCityId, null);
});

test('新增流水：金额、日期与引用校验，拒绝时带明确字段错误', () => {
  const state = createInitialState();
  const badCases = [
    [{ amountCents: 0 }, 'amountCents'],
    [{ amountCents: -100 }, 'amountCents'],
    [{ amountCents: 12.5 }, 'amountCents'],
    [{ amountCents: '1000' }, 'amountCents'],
    [{ amountCents: 1_000_000_000 }, 'amountCents'],
    [{ amountCents: NaN }, 'amountCents'],
    [{ date: '' }, 'date'],
    [{ date: '2026-02-30' }, 'date'],
    [{ date: '2026/12/18' }, 'date'],
    [{ categoryId: '' }, 'categoryId'],
    [{ categoryId: 'cat_missing' }, 'categoryId'],
    [{ payerId: '' }, 'payerId'],
    [{ payerId: 'payer_missing' }, 'payerId'],
    [{ cityId: 'city_missing' }, 'cityId'],
    [{ tripId: 'trip_missing' }, 'tripId'],
    [{ note: '字'.repeat(201) }, 'note'],
  ];
  for (const [overrides, field] of badCases) {
    const errors = errorsOf(() => addEntry(state, entryDraft(overrides), { id: 'bad', now: NOW }));
    assert.ok(errors[field], `expected error on ${field} for ${JSON.stringify(overrides)}`);
    assert.equal(state.entries.length, 0);
  }
  assert.equal(validateEntry(state, entryDraft()).value.amountCents, 1000);
  const multi = validateEntry(state, entryDraft({ amountCents: 0, date: 'x', note: 'a'.repeat(201) }));
  assert.deepEqual(Object.keys(multi.errors).sort(), ['amountCents', 'date', 'note']);
  // 备注恰好 200 字、金额恰好上限可以通过
  assert.equal(validateEntry(state, entryDraft({ note: '字'.repeat(200) })).value.note.length, 200);
  assert.equal(validateEntry(state, entryDraft({ amountCents: 999_999_999 })).errors.amountCents, undefined);
});

test('编辑流水：保留创建时间与 ID，非法编辑不改数据', () => {
  let state = createInitialState();
  state = append(state, { id: 'e1', amountCents: 1000, note: '原备注' }, { now: '2026-12-18T10:00:00.000Z' });
  const original = state.entries[0];
  const later = '2026-12-19T08:00:00.000Z';
  const result = updateEntry(state, 'e1', {
    ...entryDraft({ amountCents: 2600, note: '改了', cityId: 'city_hangzhou', date: '2026-12-17' }),
  }, { now: later });
  assert.equal(result.entry.id, 'e1');
  assert.equal(result.entry.amountCents, 2600);
  assert.equal(result.entry.note, '改了');
  assert.equal(result.entry.cityId, 'city_hangzhou');
  assert.equal(result.entry.createdAt, original.createdAt);
  assert.equal(result.entry.updatedAt, later);
  assert.equal(state.entries[0], original, '旧状态仍指向原对象');
  assert.equal(result.state.entries[0].note, '改了');
  assert.equal(getEntryById(result.state, 'e1').amountCents, 2600);
  assert.equal(getEntryById(result.state, 'missing'), null);

  assert.equal(errorsOf(() => updateEntry(state, 'missing', entryDraft())).id, '这笔流水不存在，可能已经被删除');
  const errors = errorsOf(() => updateEntry(state, 'e1', entryDraft({ amountCents: 0 })));
  assert.ok(errors.amountCents);
  assert.equal(state.entries[0].amountCents, 1000);
  assert.equal(getOptions(state, 'nope').length, 0);
});

test('删除流水：只删指定项，不存在时报错', () => {
  let state = makeDataset();
  const next = deleteEntry(state, 'e2');
  assert.deepEqual(next.entries.map((entry) => entry.id), ['e1', 'e3', 'e4', 'e5']);
  assert.equal(state.entries.length, 5);
  assert.equal(next.trips.length, 1);
  assert.equal(errorsOf(() => deleteEntry(state, 'missing')).id, '这笔流水不存在，可能已经被删除');
});

test('自定义选项：新增校验、默认图标、重名忽略大小写与首尾空格', () => {
  let state = createInitialState();
  const added = addOption(state, 'city', { name: '  泉州  ' }, { id: 'city_quanzhou' });
  assert.deepEqual(added.item, { id: 'city_quanzhou', name: '泉州', colorId: 'terracotta' });
  state = added.state;
  assert.ok(getOptions(state, 'city').some((item) => item.id === 'city_quanzhou'));
  assert.equal(state.cities.length, 17);

  const cat = addOption(state, 'category', { name: '夜宵' }, { id: 'cat_night' });
  assert.equal(cat.item.emoji, '🏷️');
  const withEmoji = addOption(state, 'category', { name: '宠物', emoji: '🐱' });
  assert.equal(withEmoji.item.emoji, '🐱');
  assert.match(withEmoji.item.id, /^cat_/);
  const payer = addOption(state, 'payer', { name: '朋友' });
  assert.deepEqual(Object.keys(payer.item), ['id', 'name']);

  assert.ok(errorsOf(() => addOption(state, 'city', { name: '' })).name);
  assert.ok(errorsOf(() => addOption(state, 'city', { name: '   ' })).name);
  assert.ok(errorsOf(() => addOption(state, 'city', { name: '泉州' })).name);
  assert.ok(errorsOf(() => addOption(state, 'city', { name: '北'.repeat(21) })).name);
  assert.ok(errorsOf(() => addOption(state, 'category', { name: '美食' })).name);
  assert.ok(errorsOf(() => addOption(state, 'category', { name: '新类', emoji: '图标'.repeat(9) })).emoji);
  // 自定义的同名（不同大小写）也拒绝
  const latin = addOption(state, 'city', { name: 'Xiamen' }).state;
  assert.ok(errorsOf(() => addOption(latin, 'city', { name: 'xiamen' })).name);
  // state 未被错误修改
  assert.equal(state.cities.length, 17);
});

test('编辑选项：按 ID 生效，重命名立刻反映在分组与筛选中', () => {
  let state = makeDataset();
  const result = updateOption(state, 'category', 'cat_food', { name: '吃饭', emoji: '🍚' });
  state = result.state;
  assert.deepEqual(result.item, { id: 'cat_food', name: '吃饭', emoji: '🍚' });
  assert.equal(getEntryById(state, 'e1').categoryId, 'cat_food');
  const foodGroup = groupEntries(state, state.entries, 'category').find((group) => group.key === 'cat_food');
  assert.equal(foodGroup.label, '吃饭');
  assert.equal(foodGroup.emoji, '🍚');
  assert.deepEqual(filterEntries(state, { categoryId: 'cat_food', keyword: '吃饭' }).map((entry) => entry.id), ['e1', 'e4']);
  // 只改名称时保留原图标
  const renamed = updateOption(state, 'category', 'cat_food', { name: '美食2' });
  assert.equal(renamed.item.emoji, '🍚');
  assert.equal(renamed.item.name, '美食2');
  // 同名（排除自己）被拒绝
  assert.ok(errorsOf(() => updateOption(state, 'category', 'cat_food', { name: '购物' })).name);
  assert.ok(errorsOf(() => updateOption(state, 'city', 'city_missing', { name: '某地' })).id);
  const city = updateOption(state, 'city', 'city_shanghai', { name: '上海市' });
  assert.equal(city.state.cities.find((item) => item.id === 'city_shanghai').name, '上海市');
  assert.equal(groupEntries(city.state, city.state.entries, 'city').find((g) => g.key === 'city_shanghai').label, '上海市');
  assert.deepEqual(validateOption(state, 'payer', { name: '我' }).errors.name, '已有同名的付款人');
});

test('删除选项：被引用或有预算时拒绝，空闲项可删，城市可清空', () => {
  let state = makeDataset();
  assert.deepEqual(isOptionUsed(state, 'category', 'cat_food'), {
    used: true, entryCount: 2, inBudget: false, tripCount: 0,
  });
  assert.equal(errorsOf(() => deleteOption(state, 'category', 'cat_food')).id.includes('2 笔流水'), true);
  assert.equal(errorsOf(() => deleteOption(state, 'city', 'city_shanghai')).id.includes('2 笔流水'), true);
  assert.equal(errorsOf(() => deleteOption(state, 'payer', 'payer_me')).id.includes('3 笔流水'), true);
  const removedCity = deleteOption(state, 'city', 'city_xian');
  assert.equal(removedCity.cities.length, 15);
  assert.equal(removedCity.cities.some((item) => item.id === 'city_xian'), false);
  // 空闲用途可删除
  state = deleteOption(state, 'category', 'cat_fun');
  assert.equal(state.categories.some((item) => item.id === 'cat_fun'), false);
});

test('删除选项：预算引用保护、至少保留一个用途和付款人、清理上次选择', () => {
  const state0 = createInitialState();
  assert.equal(errorsOf(() => deleteOption(state0, 'category', 'cat_missing')).id.includes('已不存在'), true);
  // 逐个删到只剩一个用途
  let state = state0;
  for (const category of state0.categories.slice(1)) {
    state = deleteOption(state, 'category', category.id);
  }
  assert.deepEqual(state.categories.map((item) => item.id), ['cat_food']);
  assert.equal(errorsOf(() => deleteOption(state, 'category', 'cat_food')).id, '至少需要保留一个用途');
  // 逐删付款人
  for (const payer of state0.payers.slice(1)) {
    state = deleteOption(state, 'payer', payer.id);
  }
  assert.deepEqual(state.payers.map((item) => item.id), ['payer_me']);
  assert.equal(errorsOf(() => deleteOption(state, 'payer', 'payer_me')).id, '至少需要保留一个付款人');
  // 城市可以全部删除
  for (const city of state0.cities) {
    state = deleteOption(state, 'city', city.id);
  }
  assert.deepEqual(state.cities, []);
  assert.equal(state.prefs.lastCityId, null);

  // 预算引用保护
  let withBudget = setCategoryBudget(state0, 'cat_other', 3000);
  assert.deepEqual(isOptionUsed(withBudget, 'category', 'cat_other'), {
    used: true, entryCount: 0, inBudget: true, tripCount: 0,
  });
  assert.ok(errorsOf(() => deleteOption(withBudget, 'category', 'cat_other')).id.includes('还设置了预算'));
  withBudget = setCategoryBudget(withBudget, 'cat_other', null);
  withBudget = deleteOption(withBudget, 'category', 'cat_other');
  assert.equal(withBudget.categories.some((item) => item.id === 'cat_other'), false);

  // 删除上次记住的城市与付款人后清理 prefs
  let prefixed = addOption(state0, 'city', { name: '测试城' }, { id: 'city_test' }).state;
  prefixed = addEntry(prefixed, entryDraft({ cityId: 'city_test', payerId: 'payer_me' })).state;
  assert.equal(prefixed.prefs.lastCityId, 'city_test');
  prefixed = deleteEntry(prefixed, prefixed.entries[0].id);
  prefixed = deleteOption(prefixed, 'city', 'city_test');
  assert.equal(prefixed.prefs.lastCityId, null);
  let otherPayer = addOption(prefixed, 'payer', { name: '临时付款人' }, { id: 'payer_temp' }).state;
  otherPayer = append(otherPayer, { payerId: 'payer_temp' });
  assert.equal(otherPayer.prefs.lastPayerId, 'payer_temp');
  otherPayer = deleteEntry(otherPayer, otherPayer.entries[0].id);
  otherPayer = deleteOption(otherPayer, 'payer', 'payer_temp');
  assert.equal(otherPayer.prefs.lastPayerId, null);
});

test('行程：新建校验与字段', () => {
  let state = createInitialState();
  const added = addTrip(state, {
    name: '  川西小环线  ',
    startDate: '2026-12-20',
    endDate: '2026-12-27',
    budgetCents: 500000,
  }, { id: 'trip_sc', now: NOW });
  state = added.state;
  assert.deepEqual(added.trip, {
    id: 'trip_sc', name: '川西小环线', startDate: '2026-12-20', endDate: '2026-12-27',
    budgetCents: 500000, colorId: 'terracotta', itinerary: [], createdAt: NOW, updatedAt: NOW,
  });
  assert.equal(state.trips.length, 1);
  assert.equal(getTripById(state, 'trip_sc').name, '川西小环线');
  assert.equal(getTripById(state, 'none'), null);

  const bad = [
    [{ name: '' }, 'name'],
    [{ name: '   ' }, 'name'],
    [{ name: '名'.repeat(31) }, 'name'],
    [{ name: '川西小环线' }, 'name'],
    [{ startDate: '' }, 'startDate'],
    [{ startDate: '2026-13-01' }, 'startDate'],
    [{ endDate: '2026-02-30' }, 'endDate'],
    [{ endDate: '2026-12-19' }, 'endDate'],
    [{ budgetCents: 0 }, 'budgetCents'],
    [{ budgetCents: -5 }, 'budgetCents'],
    [{ budgetCents: 1.5 }, 'budgetCents'],
    [{ budgetCents: 1_000_000_000 }, 'budgetCents'],
  ];
  for (const [overrides, field] of bad) {
    const input = {
      name: '周末游', startDate: '2026-12-20', endDate: '2026-12-21', budgetCents: null, ...overrides,
    };
    const errors = validateTrip(state, input).errors;
    assert.ok(errors[field], `expected ${field} error for ${JSON.stringify(overrides)}`);
  }
  // 未设预算、同一天开始结束都合法
  const dayTrip = validateTrip(state, { name: '一日游', startDate: '2026-12-20', endDate: '2026-12-20', budgetCents: null });
  assert.deepEqual(dayTrip.errors, {});
  assert.equal(dayTrip.value.budgetCents, null);
  // 大小写重名
  const latin = addTrip(state, { name: 'Tokyo', startDate: '2026-12-20', endDate: '2026-12-21', budgetCents: null }).state;
  assert.ok(validateTrip(latin, { name: 'tokyo', startDate: '2026-12-20', endDate: '2026-12-21', budgetCents: null }).errors.name);
});

test('行程：编辑、查找、删除只解绑流水', () => {
  let state = makeDataset();
  const later = '2026-12-20T09:00:00.000Z';
  const updated = updateTrip(state, 'trip_t1', {
    name: '沪杭行', startDate: '2026-12-18', endDate: '2026-12-21', budgetCents: 20000,
  }, { now: later });
  assert.equal(updated.trip.budgetCents, 20000);
  assert.equal(updated.trip.endDate, '2026-12-21');
  assert.equal(updated.trip.createdAt, NOW);
  assert.equal(updated.trip.updatedAt, later);
  assert.equal(state.trips[0].endDate, '2026-12-19');
  assert.equal(errorsOf(() => updateTrip(state, 'missing', { name: 'x', startDate: '2026-12-18', endDate: '2026-12-18', budgetCents: null })).id, '这次行程不存在，可能已经被删除');
  assert.ok(errorsOf(() => updateTrip(state, 'trip_t1', { name: 'x', startDate: '2026-12-20', endDate: '2026-12-19', budgetCents: null })).endDate);

  // findTripForDate：边界包含；落在多个行程则无法自动判断
  assert.equal(findTripForDate(state, '2026-12-18').id, 'trip_t1');
  assert.equal(findTripForDate(state, '2026-12-19').id, 'trip_t1');
  assert.equal(findTripForDate(state, '2026-12-20'), null);
  assert.equal(findTripForDate(state, 'bad'), null);
  let overlap = addTrip(updated.state, { name: '重叠行程', startDate: '2026-12-19', endDate: '2026-12-20', budgetCents: null }).state;
  assert.equal(findTripForDate(overlap, '2026-12-18').id, 'trip_t1');
  assert.equal(findTripForDate(overlap, '2026-12-19'), null);
  assert.equal(findTripForDate(overlap, '2026-12-20'), null);
  assert.equal(findTripForDate(overlap, '2026-12-21').id, 'trip_t1');

  // deleteTrip 解绑而不删流水
  state = updated.state;
  const before = state.entries;
  const deleted = deleteTrip(state, 'trip_t1', { now: later });
  assert.deepEqual(deleted.trips, []);
  assert.equal(deleted.entries.length, before.length);
  assert.deepEqual(deleted.entries.map((entry) => entry.id), before.map((entry) => entry.id));
  for (const id of ['e1', 'e2', 'e3']) {
    const entry = getEntryById(deleted, id);
    assert.equal(entry.tripId, null);
    assert.equal(entry.updatedAt, later);
    assert.equal(entry.amountCents, getEntryById(state, id).amountCents);
  }
  assert.equal(getEntryById(deleted, 'e4').updatedAt, getEntryById(state, 'e4').updatedAt);
  assert.equal(getEntryById(deleted, 'e5').updatedAt, getEntryById(state, 'e5').updatedAt);
  assert.equal(errorsOf(() => deleteTrip(deleted, 'trip_t1')).id, '这次行程不存在，可能已经被删除');
});

test('行程排序：进行中 → 即将开始 → 已结束，组内按日期', () => {
  let state = createInitialState();
  const today = '2026-12-18';
  const trips = [
    ['trip_ongoing', '进行中', '2026-12-17', '2026-12-20'],
    ['trip_up_far', '以后', '2026-12-25', '2026-12-28'],
    ['trip_up_near', '马上', '2026-12-21', '2026-12-22'],
    ['trip_end_old', '上月', '2026-11-01', '2026-11-05'],
    ['trip_end_recent', '最近', '2026-12-01', '2026-12-03'],
    ['trip_overlap', '同日', '2026-12-18', '2026-12-18'],
  ];
  for (const [id, name, startDate, endDate] of trips) {
    state = addTrip(state, { name, startDate, endDate, budgetCents: null }, { id }).state;
  }
  const sorted = sortTrips(state, today).map((trip) => trip.id);
  assert.deepEqual(sorted, [
    'trip_overlap', 'trip_ongoing', 'trip_up_near', 'trip_up_far', 'trip_end_recent', 'trip_end_old',
  ]);
  assert.equal(getTripStatus(getTripById(state, 'trip_ongoing'), today), 'ongoing');
  assert.equal(state.trips.map((trip) => trip.id)[0], 'trip_ongoing', '不修改原数组顺序');
});

test('预算：状态阈值 80% 与 100%', () => {
  assert.equal(getBudgetStatus(1000, null), null);
  assert.equal(getBudgetStatus(0, 10000).state, 'normal');
  assert.equal(getBudgetStatus(0, 10000).clampedPercent, 0);
  const below = getBudgetStatus(7999, 10000);
  assert.equal(below.state, 'normal');
  assert.equal(below.percent, 79.99);
  assert.equal(below.overCents, 0);
  assert.equal(below.remainingCents, 2001);
  const near = getBudgetStatus(8000, 10000);
  assert.equal(near.state, 'near');
  assert.equal(near.percent, 80);
  assert.equal(near.clampedPercent, 80);
  assert.equal(getBudgetStatus(9999, 10000).state, 'near');
  const reached = getBudgetStatus(10000, 10000);
  assert.equal(reached.state, 'reached');
  assert.equal(reached.overCents, 0);
  assert.equal(reached.remainingCents, 0);
  const over = getBudgetStatus(12500, 10000);
  assert.equal(over.state, 'reached');
  assert.equal(over.percent, 125);
  assert.equal(over.clampedPercent, 100);
  assert.equal(over.overCents, 2500);
  assert.equal(over.remainingCents, -2500);
});

test('预算：月度总额与每个用途预算按月份统计，未设预算不出现', () => {
  let state = createInitialState();
  state = setMonthlyBudget(state, 10000);
  state = setCategoryBudget(state, 'cat_food', 5000);
  state = setCategoryBudget(state, 'cat_shopping', 3000);
  state = append(state, { amountCents: 4000, date: '2026-12-01', categoryId: 'cat_food' });
  state = append(state, { amountCents: 3000, date: '2026-12-02', categoryId: 'cat_shopping' });
  state = append(state, { amountCents: 1000, date: '2026-12-31', categoryId: 'cat_other' });
  state = append(state, { amountCents: 500, date: '2026-11-30', categoryId: 'cat_food' });

  const dec = getMonthlyBudgetStatus(state, '2026-12');
  assert.equal(dec.usedCents, 8000);
  assert.equal(dec.state, 'near');
  assert.equal(dec.percent, 80);
  assert.equal(dec.remainingCents, 2000);
  const nov = getMonthlyBudgetStatus(state, '2026-11');
  assert.equal(nov.usedCents, 500);
  assert.equal(nov.state, 'normal');
  assert.equal(getMonthlyBudgetStatus(state, '2026-10').usedCents, 0);

  const statuses = getCategoryBudgetStatuses(state, '2026-12');
  assert.deepEqual(statuses.map((item) => item.category.id), ['cat_food', 'cat_shopping']);
  assert.equal(statuses[0].status.usedCents, 4000);
  assert.equal(statuses[0].status.state, 'near');
  assert.equal(statuses[0].status.usedCents, 4000);
  assert.equal(statuses[1].status.state, 'reached');
  assert.equal(statuses[1].status.overCents, 0);
  assert.equal(getCategoryBudgetStatuses(state, '2026-11')[0].status.usedCents, 500);
  assert.equal(getCategoryBudgetStatuses(state, '2026-11')[0].status.state, 'normal');

  state = setMonthlyBudget(state, 5000);
  const exceeded = getMonthlyBudgetStatus(state, '2026-12');
  assert.equal(exceeded.state, 'reached');
  assert.equal(exceeded.overCents, 3000);
  assert.equal(exceeded.clampedPercent, 100);
  state = setCategoryBudget(state, 'cat_shopping', null);
  assert.deepEqual(state.budgets.byCategoryCents, { cat_food: 5000 });
  assert.deepEqual(getCategoryBudgetStatuses(state, '2026-12').map((item) => item.category.id), ['cat_food']);
  assert.equal(errorsOf(() => setCategoryBudget(state, 'cat_missing', 100)).categoryId, '这个用途已不存在');
  assert.ok(errorsOf(() => setCategoryBudget(state, 'cat_food', -1)).budget);
});

test('预算：金额校验，取消月度预算', () => {
  let state = createInitialState();
  for (const invalid of [0, -100, 1.5, '100', 1_000_000_000]) {
    assert.ok(errorsOf(() => setMonthlyBudget(state, invalid)).budget);
    assert.ok(errorsOf(() => setCategoryBudget(state, 'cat_food', invalid)).budget);
  }
  state = setMonthlyBudget(state, 1);
  assert.equal(getMonthlyBudgetStatus(state, '2026-12').budgetCents, 1);
  state = setMonthlyBudget(state, null);
  assert.equal(getMonthlyBudgetStatus(state, '2026-12'), null);
  state = setMonthlyBudget(state, 100000);
  state = setCategoryBudget(state, 'cat_food', 50000);
  state = setCategoryBudget(state, 'cat_food', 60000);
  assert.equal(state.budgets.byCategoryCents.cat_food, 60000);
  const cleared = setCategoryBudget(state, 'cat_food', null);
  assert.deepEqual(cleared.budgets.byCategoryCents, {});
  assert.equal(state.budgets.byCategoryCents.cat_food, 60000);
  assert.equal(getBudgetStatus(0, 1).percent, 0);
});

test('筛选：月份、日期、各维度、关键词、组合与空值', () => {
  const state = makeDataset();
  const ids = (filters) => filterEntries(state, filters).map((entry) => entry.id);
  assert.deepEqual(ids({}), ['e3', 'e2', 'e1', 'e5', 'e4']);
  assert.deepEqual(ids({ month: 'all' }), ['e3', 'e2', 'e1', 'e5', 'e4']);
  assert.deepEqual(ids({ month: '2026-12' }), ['e3', 'e2', 'e1', 'e5']);
  assert.deepEqual(ids({ month: '2026-11' }), ['e4']);
  assert.deepEqual(ids({ month: '2025-01' }), []);
  assert.deepEqual(ids({ date: '2026-12-18' }), ['e2', 'e1']);
  assert.deepEqual(ids({ cityId: 'city_shanghai' }), ['e2', 'e1']);
  assert.deepEqual(ids({ cityId: NO_VALUE }), ['e4']);
  assert.deepEqual(ids({ cityId: '' }), ['e3', 'e2', 'e1', 'e5', 'e4']);
  assert.deepEqual(ids({ categoryId: 'cat_food' }), ['e1', 'e4']);
  assert.deepEqual(ids({ payerId: 'payer_company' }), ['e3']);
  assert.deepEqual(ids({ tripId: 'trip_t1' }), ['e3', 'e2', 'e1']);
  assert.deepEqual(ids({ tripId: NO_VALUE }), ['e5', 'e4']);
  assert.deepEqual(ids({ keyword: '酒店' }), ['e3']);
  assert.deepEqual(ids({ keyword: '拿铁' }), ['e2']);
  assert.deepEqual(ids({ keyword: '  拿铁  ' }), ['e2']);
  assert.deepEqual(ids({ keyword: '上海' }), ['e2', 'e1']);
  assert.deepEqual(ids({ keyword: '未填城市' }), ['e4']);
  assert.deepEqual(ids({ keyword: '美食' }), ['e1', 'e4']);
  assert.deepEqual(ids({ keyword: '沪杭行' }), ['e3', 'e2', 'e1']);
  assert.deepEqual(ids({ keyword: '不存在' }), []);
  assert.deepEqual(ids({ month: '2026-12', cityId: 'city_shanghai', categoryId: 'cat_coffee' }), ['e2']);
  assert.deepEqual(ids({ month: '2026-11', cityId: 'city_shanghai' }), []);
  assert.deepEqual(ids({ month: 'all', payerId: 'payer_me', tripId: NO_VALUE }), ['e5']);
  assert.deepEqual(ids({ date: '2026-12-18', keyword: '小笼包' }), ['e1']);
  // 返回新数组，不改变原数组顺序
  assert.deepEqual(state.entries.map((entry) => entry.id), ['e1', 'e2', 'e3', 'e4', 'e5']);
});

test('筛选与排序：同一天内按录入时间倒序，升序用于按天汇总', () => {
  const state = makeDataset();
  const sameDay = filterEntries(state, { date: '2026-12-18' });
  assert.deepEqual(sameDay.map((entry) => entry.id), ['e2', 'e1']);
  assert.deepEqual(sortEntriesDesc(state.entries).map((entry) => entry.id), ['e3', 'e2', 'e1', 'e5', 'e4']);
  assert.deepEqual(sortEntriesAsc(state.entries).map((entry) => entry.id), ['e4', 'e5', 'e1', 'e2', 'e3']);
  assert.equal(sumCents([]), 0);
  assert.equal(sumCents(state.entries), 12000);
  const groups = groupEntriesByDate(state.entries, 'desc');
  assert.deepEqual(groups.map((group) => group.date), ['2026-12-19', '2026-12-18', '2026-12-05', '2026-11-30']);
  assert.equal(groups[1].count, 2);
  assert.equal(groups[1].totalCents, 1500);
  assert.deepEqual(groups[1].entries.map((entry) => entry.id), ['e2', 'e1']);
  const asc = groupEntriesByDate(state.entries, 'asc');
  assert.equal(asc[0].date, '2026-11-30');
  assert.equal(groups[0].entries[0].id, 'e3');
});

test('分组统计：用途、城市、付款人、行程的金额、笔数、占比与排序', () => {
  const state = makeDataset();
  const december = filterEntries(state, { month: '2026-12' });
  assert.equal(sumCents(december), 11500);
  const byCategory = groupEntries(state, december, 'category');
  assert.deepEqual(byCategory.map((group) => [group.key, group.label, group.totalCents, group.count]), [
    ['cat_stay', '住宿', 8000, 1],
    ['cat_shopping', '购物', 2000, 1],
    ['cat_food', '美食', 1200, 1],
    ['cat_coffee', '咖啡饮品', 300, 1],
  ]);
  assert.equal(byCategory[0].percent.toFixed(2), '69.57');
  assert.equal(byCategory[0].emoji, '🏨');
  assert.equal(byCategory.reduce((sum, group) => sum + group.count, 0), 4);
  assert.ok(Math.abs(byCategory.reduce((sum, group) => sum + group.percent, 0) - 100) < 1e-9);

  const byCity = groupEntries(state, state.entries, 'city');
  assert.deepEqual(byCity.map((group) => [group.key, group.label, group.totalCents, group.count]), [
    ['city_hangzhou', '杭州', 8000, 1],
    ['city_beijing', '北京', 2000, 1],
    ['city_shanghai', '上海', 1500, 2],
    [NO_VALUE, '未填城市', 500, 1],
  ]);
  assert.equal(byCity.find((group) => group.key === NO_VALUE).percent.toFixed(2), '4.17');
  const byPayer = groupEntries(state, state.entries, 'payer');
  assert.deepEqual(byPayer.map((group) => [group.key, group.label, group.totalCents, group.count]), [
    ['payer_me', '我', 3500, 3],
    ['payer_company', '公司', 8000, 1],
    ['payer_companion', '同行人', 500, 1],
  ].sort((a, b) => b[2] - a[2]));
  const byTrip = groupEntries(state, state.entries, 'trip');
  assert.deepEqual(byTrip.map((group) => [group.key, group.label, group.totalCents, group.count]), [
    ['trip_t1', '沪杭行', 9500, 3],
    [NO_VALUE, '未归入行程', 2500, 2],
  ]);
  assert.deepEqual(groupEntries(state, [], 'city'), []);
  assert.throws(() => groupEntries(state, state.entries, 'unknown'), /未知的统计维度/);
});

test('分组统计：引用缺失的选项时仍显示为未知而不会崩溃', () => {
  const state = makeDataset();
  const broken = {
    ...state,
    categories: state.categories.filter((item) => item.id !== 'cat_food'),
    cities: state.cities.filter((item) => item.id !== 'city_shanghai'),
    payers: state.payers.filter((item) => item.id !== 'payer_company'),
    trips: [],
  };
  assert.equal(groupEntries(broken, [getEntryById(broken, 'e1')], 'category')[0].label, '未知用途');
  assert.equal(groupEntries(broken, [getEntryById(broken, 'e1')], 'city')[0].label, '未知城市');
  assert.equal(groupEntries(broken, [getEntryById(broken, 'e3')], 'payer')[0].label, '未知付款人');
  assert.equal(groupEntries(broken, [getEntryById(broken, 'e1')], 'trip')[0].label, '未知行程');
});

test('行程汇总：按关联计入所有流水（含日期在行程外），计算天数、日均、预算与构成', () => {
  let state = createInitialState();
  state = addTrip(state, {
    name: '三日行', startDate: '2026-12-18', endDate: '2026-12-20', budgetCents: 20000,
  }, { id: 'trip_t', now: NOW }).state;
  state = append(state, { id: 'in1', amountCents: 1200, date: '2026-12-18', categoryId: 'cat_food', cityId: 'city_shanghai', tripId: 'trip_t' });
  state = append(state, { id: 'in2', amountCents: 800, date: '2026-12-20', categoryId: 'cat_coffee', cityId: 'city_shanghai', tripId: 'trip_t' });
  state = append(state, { id: 'outside', amountCents: 3000, date: '2026-12-21', categoryId: 'cat_shopping', cityId: 'city_hangzhou', tripId: 'trip_t' });
  state = append(state, { id: 'in3', amountCents: 500, date: '2026-12-19', categoryId: 'cat_food', cityId: null, tripId: 'trip_t' });
  state = append(state, { id: 'unrelated', amountCents: 999, date: '2026-12-18', categoryId: 'cat_food', cityId: 'city_shanghai', tripId: null });
  const trip = getTripById(state, 'trip_t');
  const summary = getTripSummary(state, trip);
  assert.equal(summary.count, 4);
  assert.equal(summary.totalCents, 5500);
  assert.deepEqual(summary.entries.map((entry) => entry.id), ['in1', 'in3', 'in2', 'outside']);
  assert.equal(summary.days, 3);
  assert.equal(summary.dailyAverageCents, 1833);
  assert.equal(summary.outsideCount, 1);
  assert.equal(summary.cityCount, 2);
  assert.equal(summary.budgetStatus.budgetCents, 20000);
  assert.equal(summary.budgetStatus.usedCents, 5500);
  assert.equal(summary.budgetStatus.remainingCents, 14500);
  assert.equal(summary.budgetStatus.percent, 27.5);
  assert.equal(summary.budgetStatus.state, 'normal');
  assert.deepEqual(summary.cityGroups.map((group) => [group.key, group.totalCents]), [
    ['city_hangzhou', 3000], ['city_shanghai', 2000], [NO_VALUE, 500],
  ]);
  assert.deepEqual(summary.categoryGroups.map((group) => [group.key, group.totalCents]), [
    ['cat_shopping', 3000], ['cat_food', 1700], ['cat_coffee', 800],
  ]);

  // 没有预算与没有流水的行程
  const emptyState = addTrip(createInitialState(), {
    name: '空行程', startDate: '2026-02-01', endDate: '2026-02-28', budgetCents: 1000,
  }, { id: 'trip_empty', now: NOW }).state;
  const empty = getTripSummary(emptyState, getTripById(emptyState, 'trip_empty'));
  assert.deepEqual(empty.entries, []);
  assert.equal(empty.totalCents, 0);
  assert.equal(empty.days, 28);
  assert.equal(empty.dailyAverageCents, 0);
  assert.equal(empty.outsideCount, 0);
  assert.equal(empty.budgetStatus.state, 'normal');
  assert.deepEqual(empty.cityGroups, []);
  assert.deepEqual(empty.categoryGroups, []);

  const oneDayState = addTrip(createInitialState(), {
    name: '一日', startDate: '2026-12-18', endDate: '2026-12-18', budgetCents: null,
  }, { id: 'trip_day', now: NOW }).state;
  const oneDay = getTripSummary(oneDayState, getTripById(oneDayState, 'trip_day'));
  assert.equal(oneDay.days, 1);
  assert.equal(oneDay.budgetStatus, null);
  assert.equal(daysInMonth('2026-02'), 28, '防回归：日期工具确认');
});

test('行程颜色：固定八色、选择校验与默认分配', () => {
  assert.equal(TRIP_COLORS.length, 8);
  assert.equal(new Set(TRIP_COLORS.map((color) => color.id)).size, 8);
  assert.equal(getTripColor('terracotta').name, '陶土');
  assert.equal(getTripColor('missing'), null);
  assert.equal(isTripColorId('plum'), true);
  assert.equal(isTripColorId(''), false);
  assert.equal(isTripColorId(null), false);

  let state = createInitialState();
  assert.equal(getDefaultTripColorId(state), 'terracotta');
  const first = addTrip(state, {
    name: '北京', startDate: '2026-12-01', endDate: '2026-12-02', budgetCents: null,
    colorId: 'pine',
  }, { id: 'trip_bj', now: NOW });
  state = first.state;
  assert.equal(first.trip.colorId, 'pine');
  // 没有指定颜色时选当前用得最少的；pine 已用一次，按色板顺序选 terracotta。
  const second = addTrip(state, {
    name: '上海', startDate: '2026-12-03', endDate: '2026-12-04', budgetCents: null,
  }, { id: 'trip_sh', now: NOW });
  state = second.state;
  assert.equal(second.trip.colorId, 'terracotta');

  for (const colorId of ['', null, 'pink', 1]) {
    const errors = validateTrip(state, {
      name: '颜色不对', startDate: '2026-12-05', endDate: '2026-12-05', budgetCents: null, colorId,
    }).errors;
    assert.equal(errors.colorId, '请选择一种日历颜色');
    assert.throws(
      () => addTrip(state, {
        name: '颜色不对', startDate: '2026-12-05', endDate: '2026-12-05', budgetCents: null, colorId,
      }, { id: 'trip_bad', now: NOW }),
      (error) => error instanceof ValidationError && Boolean(error.errors.colorId),
    );
  }
  // 重复使用同一种颜色合法
  const repeated = addTrip(state, {
    name: '再回北京', startDate: '2026-12-06', endDate: '2026-12-06', budgetCents: null,
    colorId: 'pine',
  }, { id: 'trip_bj2', now: NOW });
  assert.equal(repeated.trip.colorId, 'pine');

  state = repeated.state;
  for (const color of TRIP_COLORS) {
    state = addTrip(state, {
      name: `补齐-${color.id}`, startDate: '2027-01-01', endDate: '2027-01-01', budgetCents: null,
      colorId: color.id,
    }, { id: `trip_fill_${color.id}`, now: NOW }).state;
  }
  // 当前 amber 仍是最少用的颜色；同票时永远按固定色板顺序取，不随机。
  assert.equal(getDefaultTripColorId(state), 'amber');
  const evenlyUsed = {
    ...createInitialState(),
    trips: TRIP_COLORS.map((color, index) => ({
      id: `trip_even_${index}`, name: `配色 ${index}`,
      startDate: '2027-01-01', endDate: '2027-01-01', colorId: color.id,
    })),
  };
  assert.equal(getDefaultTripColorId(evenlyUsed), 'terracotta');
});

test('行程颜色：编辑未指定时保留，明确更换才变', () => {
  let state = addTrip(createInitialState(), {
    name: '西湖边', startDate: '2026-12-18', endDate: '2026-12-19', budgetCents: 2000,
    colorId: 'lake',
  }, { id: 'trip_lake', now: NOW }).state;
  const kept = updateTrip(state, 'trip_lake', {
    name: '西湖边', startDate: '2026-12-18', endDate: '2026-12-20', budgetCents: 2500,
  }, { id: 'unused', now: '2026-12-19T08:00:00.000Z' });
  assert.equal(kept.trip.colorId, 'lake');
  const changed = updateTrip(state, 'trip_lake', {
    name: '西湖边', startDate: '2026-12-18', endDate: '2026-12-19', budgetCents: 2000,
    colorId: 'berry',
  }, { now: '2026-12-19T08:00:00.000Z' });
  assert.equal(changed.trip.colorId, 'berry');
  assert.throws(
    () => updateTrip(state, 'trip_lake', {
      name: '西湖边', startDate: '2026-12-18', endDate: '2026-12-19', budgetCents: 2000,
      colorId: 'neon',
    }),
    (error) => error instanceof ValidationError && Boolean(error.errors.colorId),
  );
});

test('旧行程补色：按开始日期、创建时间、原顺序确定分配，不改输入', () => {
  const legacy = [
    { id: 'trip_c', startDate: '2026-12-20', createdAt: '2026-01-03', colorId: undefined },
    { id: 'trip_b', startDate: '2026-12-18', createdAt: '2026-01-01' },
    { id: 'trip_a', startDate: '2026-12-18', createdAt: '2026-01-01' },
    { id: 'trip_keep', startDate: '2026-12-01', colorId: 'berry' },
  ];
  const before = legacy.map((trip) => ({ ...trip }));
  const colored = assignLegacyTripColors(legacy);
  assert.deepEqual(legacy, before, '输入数组不能被修改');
  assert.deepEqual(colored.map((trip) => trip.id), legacy.map((trip) => trip.id), '保持原数组顺序');
  // trip_a 与 trip_b 开始日期、创建时间完全相同，保留旧数组里的先后：trip_b 在前。
  assert.equal(colored.find((trip) => trip.id === 'trip_b').colorId, 'terracotta');
  assert.equal(colored.find((trip) => trip.id === 'trip_a').colorId, 'amber');
  assert.equal(colored.find((trip) => trip.id === 'trip_c').colorId, 'olive');
  assert.equal(colored.find((trip) => trip.id === 'trip_keep').colorId, 'berry');
  assert.deepEqual(assignLegacyTripColors(legacy), colored, '同一份旧数据总是得到同样颜色');
});

test('城市颜色：内置固定色、自定义颜色修改、旧城市可复现补色', () => {
  let state = createInitialState();
  assert.equal(state.cities.every((city) => isTripColorId(city.colorId)), true);
  assert.equal(getCityColor(state, 'city_beijing').id, 'terracotta');
  assert.equal(getCityColor(state, 'city_shanghai').id, 'lake');
  assert.equal(getCityColor(state, 'city_missing'), null);

  const added = addOption(state, 'city', { name: '泉州', colorId: 'berry' });
  assert.equal(added.item.colorId, 'berry');
  assert.equal(getCityColor(added.state, added.item.id).id, 'berry');
  assert.throws(
    () => addOption(state, 'city', { name: '坏颜色', colorId: 'neon' }),
    (error) => error instanceof ValidationError && Boolean(error.errors.colorId),
  );
  assert.throws(
    () => updateOption(state, 'city', 'city_beijing', { name: '北京', colorId: 'neon' }),
    (error) => error instanceof ValidationError && Boolean(error.errors.colorId),
  );
  // 只改城市颜色不丢名称，也不改其他城市或行程。
  const recolored = updateOption(state, 'city', 'city_shanghai', { name: '上海', colorId: 'berry' });
  assert.deepEqual(recolored.item, { id: 'city_shanghai', name: '上海', colorId: 'berry' });
  assert.equal(recolored.state.cities.find((city) => city.id === 'city_beijing').colorId, 'terracotta');
  // 旧城市没有 colorId 时，内置城市用固定色，自定义城市按自身信息稳定补色。
  assert.deepEqual(normalizeCityRecord({ id: 'city_beijing', name: '北京' }), { id: 'city_beijing', name: '北京', colorId: 'terracotta' });
  const legacy = normalizeCityRecord({ id: 'city_unknown', name: '某座城' });
  assert.equal(isTripColorId(legacy.colorId), true);
  assert.deepEqual(normalizeCityRecord({ id: 'city_unknown', name: '某座城' }), legacy);
});

test('逐日行程：城市按天取色、未安排日期取最近城市、连续段与多城市汇总', () => {
  let state = createInitialState();
  state = addTrip(state, {
    name: '沪杭冬日', startDate: '2026-12-20', endDate: '2026-12-23',
    colorId: 'pine',
    itinerary: [
      { date: '2026-12-20', cityId: 'city_hangzhou' },
      { date: '2026-12-22', cityId: 'city_shanghai' },
    ],
  }, { id: 'trip_hz', now: '2026-12-01T00:00:00.000Z' }).state;
  const trip = getTripById(state, 'trip_hz');
  assert.deepEqual(getTripItinerary(trip), [
    { date: '2026-12-20', cityId: 'city_hangzhou' },
    { date: '2026-12-22', cityId: 'city_shanghai' },
  ]);
  // 显式安排的城市决定当天颜色；没安排的日期仍显示旧行程色。
  assert.equal(getTripColorIdForDate(state, trip, '2026-12-20'), 'pine');
  assert.equal(getTripColorIdForDate(state, trip, '2026-12-21'), 'pine');
  assert.equal(getTripColorIdForDate(state, trip, '2026-12-22'), 'lake');
  // 自动取城市：显式优先，否则取最近一天；等距时取较早一天。
  assert.equal(getTripCityIdForDate(state, trip, '2026-12-20'), 'city_hangzhou');
  assert.equal(getTripCityIdForDate(state, trip, '2026-12-21'), 'city_hangzhou');
  assert.equal(getTripCityIdForDate(state, trip, '2026-12-22'), 'city_shanghai');
  assert.equal(getTripCityIdForDate(state, trip, '2026-12-23'), 'city_shanghai');
  assert.equal(getTripCityIdForDate(state, trip, '2026-12-19'), null);
  assert.deepEqual(getTripItinerarySummary(trip).cityIds, ['city_hangzhou', 'city_shanghai']);
  assert.deepEqual(getTripItinerarySummary(trip).segments, [
    { cityId: 'city_hangzhou', startDate: '2026-12-20', endDate: '2026-12-20', days: 1 },
    { cityId: 'city_shanghai', startDate: '2026-12-22', endDate: '2026-12-22', days: 1 },
  ]);

  const contiguous = addTrip(state, {
    name: '连着住', startDate: '2027-01-01', endDate: '2027-01-05',
    itinerary: [
      { date: '2027-01-01', cityId: 'city_beijing' },
      { date: '2027-01-02', cityId: 'city_beijing' },
      { date: '2027-01-03', cityId: 'city_shanghai' },
      { date: '2027-01-04', cityId: 'city_shanghai' },
      { date: '2027-01-05', cityId: 'city_beijing' },
    ],
  }).trip;
  assert.deepEqual(getTripItinerarySummary(contiguous).segments, [
    { cityId: 'city_beijing', startDate: '2027-01-01', endDate: '2027-01-02', days: 2 },
    { cityId: 'city_shanghai', startDate: '2027-01-03', endDate: '2027-01-04', days: 2 },
    { cityId: 'city_beijing', startDate: '2027-01-05', endDate: '2027-01-05', days: 1 },
  ]);
  // 改颜色后当天取色立即变化；被行程安排引用的城市仍不能删除。
  const recolored = updateOption(state, 'city', 'city_hangzhou', { name: '杭州', colorId: 'berry' }).state;
  assert.equal(getTripColorIdForDate(recolored, recolored.trips[0], '2026-12-20'), 'berry');
  assert.equal(isOptionUsed(recolored, 'city', 'city_shanghai').tripCount, 1);
  assert.throws(() => deleteOption(recolored, 'city', 'city_shanghai'));
});
