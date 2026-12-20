import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createInitialState,
  deleteOption,
  updateTrip,
  addTrip,
  validateTrip,
  validateOption,
  addOption,
} from '../src/core/model.js';
import {
  MAX_ANNIVERSARIES,
  addAnniversary,
  createDefaultStory,
  deleteAnniversary,
  getAnniversaryById,
  getAnniversaryInfo,
  getAnniversaryOccurrence,
  getAnniversaryOverview,
  getCityTogetherStats,
  getNextMeeting,
  getTimelineYearGroups,
  getTogetherMilestone,
  getTripDayCount,
  setTogetherSince,
  updateAnniversary,
  validateAnniversary,
  validateTogetherSince,
} from '../src/core/story.js';
import {
  BACKUP_VERSION,
  buildBackup,
  parseBackup,
  serializeBackup,
  validateBackup,
} from '../src/core/backup.js';
import { ENVELOPE_VERSION, loadState, serializeState } from '../src/core/storage.js';

const NOW = '2026-12-19T08:00:00.000Z';

function makeTrip(state, input, id = null) {
  const result = addTrip(state, { name: '行程', startDate: '2026-12-01', endDate: '2026-12-02', ...input }, {
    ...(id ? { id } : {}),
    now: NOW,
  });
  return result;
}

test('在一起开始日：设置、清除、校验且不修改原 state', () => {
  assert.deepEqual(createInitialState().story, createDefaultStory());
  const initial = createInitialState();
  const next = setTogetherSince(initial, '2024-05-20', { today: '2026-12-19' });
  assert.equal(initial.story.togetherSince, null);
  assert.equal(next.story.togetherSince, '2024-05-20');
  assert.deepEqual(next.story.anniversaries, []);

  const cleared = setTogetherSince(next, '', { today: '2026-12-19' });
  assert.equal(cleared.story.togetherSince, null);
  assert.equal(next.story.togetherSince, '2024-05-20');

  assert.ok(validateTogetherSince('2026-02-30').errors.togetherSince);
  assert.ok(validateTogetherSince('2026-12-20', { today: '2026-12-19' }).errors.togetherSince);
  assert.throws(
    () => setTogetherSince(initial, '2026-12-20', { today: '2026-12-19' }),
    (error) => error.name === 'ValidationError' && Boolean(error.errors.togetherSince),
  );
});

test('纪念日：新增、修改、删除、校验与不可变更新', () => {
  const initial = createInitialState();
  const added = addAnniversary(initial, { title: '  第一次见面  ', date: '2024-05-20', yearly: true }, {
    id: 'anniv_first', now: NOW,
  });
  assert.equal(initial.story.anniversaries.length, 0);
  assert.deepEqual(added.anniversary, {
    id: 'anniv_first', title: '第一次见面', date: '2024-05-20', yearly: true,
    createdAt: NOW, updatedAt: NOW,
  });
  assert.equal(getAnniversaryById(added.state, 'anniv_first').title, '第一次见面');
  assert.equal(getAnniversaryById(added.state, 'missing'), null);

  const updated = updateAnniversary(added.state, 'anniv_first', { title: '第一次见面！', date: '2024-05-21', yearly: false }, {
    now: '2026-12-20T08:00:00.000Z',
  });
  assert.equal(updated.anniversary.createdAt, NOW);
  assert.equal(updated.anniversary.updatedAt, '2026-12-20T08:00:00.000Z');
  assert.equal(updated.anniversary.title, '第一次见面！');
  assert.equal(updated.anniversary.yearly, false);
  assert.equal(added.state.story.anniversaries[0].title, '第一次见面');

  const removed = deleteAnniversary(updated.state, 'anniv_first');
  assert.deepEqual(removed.story.anniversaries, []);
  assert.equal(updated.state.story.anniversaries.length, 1);
  assert.throws(() => deleteAnniversary(initial, 'missing'), (error) => error.name === 'ValidationError');

  for (const [input, field] of [
    [{ title: '', date: '2024-05-20', yearly: true }, 'title'],
    [{ title: '字'.repeat(25), date: '2024-05-20', yearly: true }, 'title'],
    [{ title: '生日', date: '2024-02-30', yearly: true }, 'date'],
    [{ title: '生日', date: '2024-05-20', yearly: 'yes' }, 'yearly'],
  ]) {
    assert.ok(validateAnniversary(input).errors[field], `${field} 应该有错误`);
  }
  assert.equal(validateAnniversary({ title: ' 生日 ', date: '2024-05-20' }).value.yearly, false);
  // 没有 yearly 字段时按一次性纪念日处理；已有周年纪念日作局部更新时仍保持 yearly。
  const partial = updateAnniversary(added.state, 'anniv_first', { title: '第一次见面' });
  assert.equal(partial.anniversary.yearly, true);
});

test('纪念日数量上限与每年重复', { skip: MAX_ANNIVERSARIES < 1 }, () => {
  let state = createInitialState();
  for (let index = 0; index < MAX_ANNIVERSARIES; index += 1) {
    state = addAnniversary(state, { title: `纪念日 ${index + 1}`, date: '2024-01-01', yearly: true }).state;
  }
  assert.throws(
    () => addAnniversary(state, { title: '多出来的', date: '2024-01-01', yearly: true }),
    (error) => error.name === 'ValidationError' && Boolean(error.errors.title),
  );
});

test('纪念日倒计时：每年重复、仅一次、当天与 2 月 29 日', () => {
  const make = (date, yearly) => ({ id: 'a', title: '测试', date, yearly, createdAt: NOW, updatedAt: NOW });
  const today = '2026-12-19';

  const anniversary = getAnniversaryInfo(make('2024-12-19', true), today);
  assert.equal(anniversary.nextDate, '2026-12-19');
  assert.equal(anniversary.daysUntil, 0);
  assert.equal(anniversary.years, 2);
  assert.equal(anniversary.isToday, true);
  assert.equal(anniversary.isPast, false);

  const later = getAnniversaryInfo(make('2024-12-25', true), today);
  assert.equal(later.nextDate, '2026-12-25');
  assert.equal(later.daysUntil, 6);
  assert.equal(later.years, 2);

  const rolled = getAnniversaryInfo(make('2024-01-02', true), today);
  assert.equal(rolled.nextDate, '2027-01-02');
  assert.equal(rolled.years, 3);
  assert.ok(rolled.daysUntil > 0);

  const once = getAnniversaryInfo(make('2026-12-20', false), today);
  assert.equal(once.nextDate, '2026-12-20');
  assert.equal(once.daysUntil, 1);
  assert.equal(once.isToday, false);
  const onceToday = getAnniversaryInfo(make('2026-12-19', false), today);
  assert.equal(onceToday.isToday, true);
  const ended = getAnniversaryInfo(make('2025-12-19', false), today);
  assert.equal(ended.isPast, true);
  assert.equal(ended.nextDate, null);
  assert.equal(ended.daysUntil, null);

  assert.equal(getAnniversaryOccurrence('2024-02-29', 2025), '2025-02-28');
  assert.equal(getAnniversaryOccurrence('2024-02-29', 2028), '2028-02-29');
  assert.equal(getAnniversaryOccurrence('2024-02-29', 2100), '2100-02-28');
  const leapToday = getAnniversaryInfo(make('2024-02-29', true), '2025-02-28');
  assert.equal(leapToday.nextDate, '2025-02-28');
  assert.equal(leapToday.daysUntil, 0);
  const afterLeap = getAnniversaryInfo(make('2024-02-29', true), '2025-03-01');
  assert.equal(afterLeap.nextDate, '2026-02-28');
  const actuallyLeap = getAnniversaryInfo(make('2024-02-29', true), '2028-02-29');
  assert.equal(actuallyLeap.nextDate, '2028-02-29');
  assert.equal(actuallyLeap.years, 4);
});

test('纪念日总览：最近的在前，已过去的一次性纪念日在 past 中', () => {
  let state = createInitialState();
  state = addAnniversary(state, { title: '拍拖日', date: '2024-12-25', yearly: true }, { id: 'a1', now: NOW }).state;
  state = addAnniversary(state, { title: '一次旅行', date: '2025-01-01', yearly: false }, { id: 'a2', now: NOW }).state;
  state = addAnniversary(state, { title: '明天', date: '2026-12-20', yearly: false }, { id: 'a3', now: NOW }).state;
  const overview = getAnniversaryOverview(state, { today: '2026-12-19' });
  assert.deepEqual(overview.upcoming.map((item) => item.anniversary.id), ['a3', 'a1']);
  assert.deepEqual(overview.past.map((item) => item.anniversary.id), ['a2']);
});

test('在一起天数与周年：第一天、周年当天、非闰年 2 月 29 日与未来', () => {
  const firstDay = getTogetherMilestone('2026-12-19', '2026-12-19');
  assert.equal(firstDay.days, 1);
  assert.equal(firstDay.todayYears, null);
  assert.equal(firstDay.nextDate, '2027-12-19');
  assert.equal(firstDay.years, 1);

  const anniversary = getTogetherMilestone('2025-12-19', '2026-12-19');
  assert.equal(anniversary.days, 366);
  assert.equal(anniversary.todayYears, 1);
  assert.equal(anniversary.nextDate, '2027-12-19');
  assert.equal(anniversary.daysUntil, 365);
  assert.equal(anniversary.years, 2);

  const leapStart = getTogetherMilestone('2024-02-29', '2025-02-28');
  assert.equal(leapStart.todayYears, 1);
  assert.equal(leapStart.days, 366);
  const after = getTogetherMilestone('2024-02-29', '2025-03-01');
  assert.equal(after.nextDate, '2026-02-28');
  assert.equal(after.years, 2);

  assert.equal(getTogetherMilestone(null, '2026-12-19'), null);
  assert.equal(getTogetherMilestone('2026-12-20', '2026-12-19').isFuture, true);
});

function meetingState() {
  let state = createInitialState();
  state = makeTrip(state, { name: '进行中的短行程', startDate: '2026-12-18', endDate: '2026-12-20' }, 'trip_now').state;
  state = makeTrip(state, { name: '进行中的长行程', startDate: '2026-12-17', endDate: '2026-12-22' }, 'trip_now_long').state;
  state = makeTrip(state, { name: '未来最近', startDate: '2026-12-25', endDate: '2026-12-27' }, 'trip_next').state;
  state = makeTrip(state, { name: '未来较晚', startDate: '2027-01-10', endDate: '2027-01-12' }, 'trip_later').state;
  state = makeTrip(state, { name: '已结束', startDate: '2026-12-01', endDate: '2026-12-03' }, 'trip_done').state;
  return state;
}

test('下一次见面：优先进行中，其次未来最近，没有则 none', () => {
  const state = meetingState();
  const today = '2026-12-19';
  const ongoing = getNextMeeting(state, { today });
  assert.equal(ongoing.kind, 'ongoing');
  assert.equal(ongoing.trip.id, 'trip_now_long');
  assert.equal(ongoing.dayNumber, 3);
  assert.equal(ongoing.daysLeft, 3);

  const upcoming = getNextMeeting(state, { today: '2026-12-23' });
  assert.equal(upcoming.kind, 'upcoming');
  assert.equal(upcoming.trip.id, 'trip_next');
  assert.equal(upcoming.daysUntil, 2);

  const endBoundary = getNextMeeting(state, { today: '2026-12-22' });
  assert.equal(endBoundary.kind, 'ongoing');
  assert.equal(endBoundary.daysLeft, 0);
  assert.equal(getNextMeeting(state, { today: '2026-12-24' }).daysUntil, 1);

  let empty = createInitialState();
  empty = makeTrip(empty, { name: '去年', startDate: '2025-01-01', endDate: '2025-01-02' }, 'trip_old').state;
  assert.deepEqual(getNextMeeting(empty, { today }), { kind: 'none', trip: null });
});

function cityState() {
  let state = createInitialState();
  state = makeTrip(state, { name: '北京一', startDate: '2026-12-01', endDate: '2026-12-03', cityId: 'city_beijing' }, 'trip_bj1').state;
  state = makeTrip(state, { name: '北京二', startDate: '2026-12-03', endDate: '2026-12-05', cityId: 'city_beijing' }, 'trip_bj2').state;
  state = makeTrip(state, { name: '上海', startDate: '2026-12-04', endDate: '2026-12-06', cityId: 'city_shanghai' }, 'trip_sh').state;
  state = makeTrip(state, { name: '未标记', startDate: '2026-12-08', endDate: '2026-12-09' }, 'trip_none').state;
  state = makeTrip(state, { name: '未来北京', startDate: '2026-12-25', endDate: '2026-12-26', cityId: 'city_beijing' }, 'trip_future').state;
  return state;
}

test('一起走过的城市：同城重叠去重、跨城各自计入、未标记与未来行程', () => {
  const state = cityState();
  const stats = getCityTogetherStats(state, { today: '2026-12-10' });
  assert.equal(stats.totalDays, 8); // 12/01–12/06 共 6 天 + 12/08–12/09 共 2 天
  assert.equal(stats.cityCount, 2);
  assert.equal(stats.unassignedDays, 2);
  assert.equal(stats.unassignedTripCount, 1);
  assert.deepEqual(
    stats.groups.map((group) => [group.name, group.days, group.tripCount, group.isUnassigned]),
    [
      ['北京', 5, 2, false],
      ['上海', 3, 1, false],
      ['未标记城市', 2, 1, true],
    ],
  );
  assert.ok(Math.abs(stats.groups[0].percent - 62.5) < 1e-9);
  assert.equal(stats.groups.some((group) => group.name === '未来北京'), false);
});

test('一起走过的城市：进行中的行程只统计到今天，空状态友好', () => {
  const state = cityState();
  const early = getCityTogetherStats(state, { today: '2026-12-04' });
  // 截至 12/04：北京 12/01–12/04 共 4 天，上海只到 12/04 共 1 天；未标记还没开始，未来北京被忽略。
  assert.equal(early.totalDays, 4);
  assert.equal(early.unassignedDays, 0);
  assert.equal(early.unassignedTripCount, 0);
  assert.deepEqual(early.groups.map((group) => [group.name, group.days]), [['北京', 4], ['上海', 1]]);

  const none = getCityTogetherStats(createInitialState(), { today: '2026-12-10' });
  assert.equal(none.totalDays, 0);
  assert.equal(none.cityCount, 0);
  assert.deepEqual(none.groups, []);
});

test('时间线：按开始日期年份倒序分组、组内倒序，天数含首尾', () => {
  let state = cityState();
  state = makeTrip(state, { name: '去年出行', startDate: '2025-05-01', endDate: '2025-05-04' }, 'trip_2025').state;
  state = makeTrip(state, { name: '今年年末', startDate: '2026-12-30', endDate: '2027-01-02' }, 'trip_yearend').state;
  const groups = getTimelineYearGroups(state);
  assert.deepEqual(groups.map((group) => group.year), ['2026', '2025']);
  assert.equal(groups[1].trips[0].id, 'trip_2025');
  const ids2026 = groups[0].trips.map((trip) => trip.id);
  assert.deepEqual(ids2026, ['trip_yearend', 'trip_future', 'trip_none', 'trip_sh', 'trip_bj2', 'trip_bj1']);
  assert.equal(getTripDayCount(groups[0].trips[0]), 4); // 跨年也按完整行程的自然日计
  assert.equal(getTripDayCount({ startDate: '2026-12-19', endDate: '2026-12-19' }), 1);
});

test('行程的城市安排：可为空、可修改、非法引用被拒绝，旧 cityId 展开为逐日', () => {
  let state = createInitialState();
  const added = makeTrip(state, {
    name: '北京见面',
    startDate: '2026-12-20',
    endDate: '2026-12-22',
    itinerary: [
      { date: '2026-12-20', cityId: 'city_beijing' },
      { date: '2026-12-22', cityId: 'city_shanghai' },
    ],
  }, 'trip_bj');
  state = added.state;
  assert.deepEqual(added.trip.itinerary, [
    { date: '2026-12-20', cityId: 'city_beijing' },
    { date: '2026-12-22', cityId: 'city_shanghai' },
  ]);
  assert.deepEqual(validateTrip(state, { name: '新行程', startDate: '2026-12-20', endDate: '2026-12-21' }).value.itinerary, []);
  assert.ok(validateTrip(state, {
    name: '坏城市', startDate: '2026-12-20', endDate: '2026-12-21',
    itinerary: [{ date: '2026-12-20', cityId: 'city_missing' }],
  }).errors.itinerary);
  assert.ok(validateTrip(state, {
    name: '越界', startDate: '2026-12-20', endDate: '2026-12-21',
    itinerary: [{ date: '2026-12-22', cityId: 'city_beijing' }],
  }).errors.itinerary);
  assert.ok(validateTrip(state, {
    name: '重复日期', startDate: '2026-12-20', endDate: '2026-12-21',
    itinerary: [
      { date: '2026-12-20', cityId: 'city_beijing' },
      { date: '2026-12-20', cityId: 'city_shanghai' },
    ],
  }).errors.itinerary);
  // 编辑时省略 itinerary 会保留仍在日期范围内原安排，显式传空数组则清除。
  const kept = updateTrip(state, 'trip_bj', { name: '北京见面', startDate: '2026-12-20', endDate: '2026-12-23' });
  assert.deepEqual(kept.trip.itinerary, state.trips[0].itinerary);
  const shortened = updateTrip(state, 'trip_bj', { name: '北京见面', startDate: '2026-12-20', endDate: '2026-12-21' });
  assert.deepEqual(shortened.trip.itinerary, [{ date: '2026-12-20', cityId: 'city_beijing' }]);
  const cleared = updateTrip(state, 'trip_bj', { ...kept.trip, itinerary: [] });
  assert.deepEqual(cleared.trip.itinerary, []);

  // v1.3 只传一个 cityId：仍可用，并展开为覆盖行程每天的安排。
  const legacy = makeTrip(createInitialState(), {
    name: '旧调用方式', startDate: '2026-12-20', endDate: '2026-12-22', cityId: 'city_beijing',
  }, 'trip_legacy').trip;
  assert.deepEqual(legacy.itinerary, [
    { date: '2026-12-20', cityId: 'city_beijing' },
    { date: '2026-12-21', cityId: 'city_beijing' },
    { date: '2026-12-22', cityId: 'city_beijing' },
  ]);
});

test('城市选项：被行程标记为相聚城市时不可删除，解除后可删除', () => {
  let state = makeTrip(createInitialState(), { name: '北京见面', startDate: '2026-12-20', endDate: '2026-12-22', cityId: 'city_beijing' }, 'trip_bj').state;
  assert.deepEqual(validateOption(state, 'city', { name: '北京' }).errors.name, '已有同名的城市');
  assert.throws(
    () => deleteOption(state, 'city', 'city_beijing'),
    (error) => error.name === 'ValidationError' && error.errors.id.includes('1 段行程'),
  );
  const detached = updateTrip(state, 'trip_bj', { ...state.trips[0], cityId: null });
  assert.doesNotThrow(() => deleteOption(detached.state, 'city', 'city_beijing'));
  assert.equal(addOption(createInitialState(), 'city', { name: '新城市' }).item.name, '新城市');
});

test('备份 v4：故事与逐日行程往返，版本与摘要正确', () => {
  let state = cityState();
  state = setTogetherSince(state, '2024-05-20', { today: '2026-12-19' });
  state = addAnniversary(state, { title: '第一次见面', date: '2024-05-20', yearly: true }, { id: 'anniv_1', now: NOW }).state;
  const backup = buildBackup(state, '2026-12-19T09:00:00.000Z');
  assert.equal(backup.version, BACKUP_VERSION);
  assert.equal(BACKUP_VERSION, 5);
  assert.deepEqual(backup.data.story, state.story);
  assert.deepEqual(backup.data.trips[0].itinerary, state.trips[0].itinerary);
  const parsed = parseBackup(serializeBackup(state, '2026-12-19T09:00:00.000Z'));
  assert.equal(parsed.ok, true);
  assert.deepEqual(parsed.state.story, state.story);
  assert.deepEqual(parsed.state.trips, state.trips);
  assert.equal(parsed.summary.anniversaries, 1);
  // 修改备份不影响原 state，反之亦然。
  backup.data.story.anniversaries[0].title = '被改动';
  backup.data.story.togetherSince = '2000-01-01';
  assert.equal(state.story.anniversaries[0].title, '第一次见面');
  assert.equal(state.story.togetherSince, '2024-05-20');
});

test('备份 v4 校验：story 与 trip.itinerary 的坏数据都被拒绝', () => {
  let state = cityState();
  state = setTogetherSince(state, '2024-05-20', { today: '2026-12-19' });
  state = addAnniversary(state, { title: '第一次见面', date: '2024-05-20', yearly: true }, { id: 'anniv_1', now: NOW }).state;
  const base = () => JSON.parse(serializeBackup(state, '2026-12-19T09:00:00.000Z'));
  const anniversaryTemplate = base().data.story.anniversaries[0];
  const cases = [
    [(payload) => { delete payload.data.story; }, 'story'],
    [(payload) => { payload.data.story.extra = 1; }, '无法识别的字段'],
    [(payload) => { payload.data.story.togetherSince = 'not-a-date'; }, 'togetherSince'],
    [(payload) => { payload.data.story.anniversaries = {}; }, 'anniversaries'],
    [(payload) => { payload.data.story.anniversaries[0].id = ''; }, 'id 不合法'],
    [(payload) => { payload.data.story.anniversaries[0].title = '  '; }, '名称不能为空'],
    [(payload) => { payload.data.story.anniversaries[0].date = '2026-02-30'; }, '日期不合法'],
    [(payload) => { payload.data.story.anniversaries[0].yearly = 'true'; }, '重复设置不合法'],
    [(payload) => { payload.data.story.anniversaries[0].createdAt = 'bad'; }, '时间记录不合法'],
    [(payload) => { delete payload.data.story.anniversaries[0].yearly; }, '缺少字段'],
    [(payload) => { payload.data.story.anniversaries.push({ ...payload.data.story.anniversaries[0] }); }, '重复'],
    [(payload) => { payload.data.story.anniversaries = Array.from({ length: 51 }, (_, index) => ({ ...anniversaryTemplate, id: `anniv_${index}` })); }, '最多'],
    [(payload) => { delete payload.data.trips[0].itinerary; }, '缺少字段'],
    [(payload) => { payload.data.trips[0].itinerary = 'bad'; }, '城市安排'],
    [(payload) => { payload.data.trips[0].itinerary = [{ date: '2026-12-01', cityId: 'city_missing' }]; }, '城市安排'],
    [(payload) => { payload.data.trips[0].itinerary = [{ date: '2026-12-10', cityId: 'city_beijing' }]; }, '城市安排'],
    [(payload) => {
      payload.data.trips[0].itinerary = [
        { date: '2026-12-01', cityId: 'city_beijing' },
        { date: '2026-12-01', cityId: 'city_shanghai' },
      ];
    }, '城市安排'],
    [(payload) => { payload.data.trips[0].itinerary[0].extra = 1; }, '城市安排'],
  ];
  for (const [mutator, part] of cases) {
    const payload = base();
    mutator(payload);
    const result = validateBackup(payload);
    assert.equal(result.ok, false, `应该拒绝 ${part}`);
    assert.equal(result.state, null);
    assert.ok(result.errors.some((message) => message.includes(part)), `${part} in ${result.errors.join(' | ')}`);
  }
  const valid = base();
  valid.data.trips[0].itinerary = [];
  assert.equal(validateBackup(valid).ok, true);
});

test('备份：v1/v2 旧数据补默认故事与空行程，v3 单个相聚城市展开为逐日', () => {
  const state = cityState();
  const payload = JSON.parse(serializeBackup(state, '2026-12-19T09:00:00.000Z'));
  payload.version = 2;
  delete payload.data.story;
  for (const trip of payload.data.trips) delete trip.itinerary;
  for (const city of payload.data.cities) delete city.colorId;
  const parsed = validateBackup(payload);
  assert.equal(parsed.ok, true, parsed.errors.join(' | '));
  assert.deepEqual(parsed.state.story, { togetherSince: null, anniversaries: [] });
  assert.ok(parsed.state.trips.every((trip) => Array.isArray(trip.itinerary) && trip.itinerary.length === 0));
  assert.ok(parsed.state.trips.every((trip) => typeof trip.colorId === 'string'));
  assert.equal(buildBackup(parsed.state).version, BACKUP_VERSION);
  assert.equal(buildBackup(parsed.state).data.trips[0].colorId, state.trips[0].colorId);

  const v3 = JSON.parse(serializeBackup(state, '2026-12-19T09:00:00.000Z'));
  v3.version = 3;
  for (const city of v3.data.cities) delete city.colorId;
  for (const trip of v3.data.trips) {
    trip.cityId = trip.itinerary[0]?.cityId || null;
    delete trip.itinerary;
  }
  const parsedV3 = validateBackup(v3);
  assert.equal(parsedV3.ok, true, parsedV3.errors.join(' | '));
  assert.deepEqual(parsedV3.state.trips[0].itinerary, [
    { date: '2026-12-01', cityId: 'city_beijing' },
    { date: '2026-12-02', cityId: 'city_beijing' },
    { date: '2026-12-03', cityId: 'city_beijing' },
  ]);
  assert.deepEqual(parsedV3.state.trips[3].itinerary, []);
  assert.equal(buildBackup(parsedV3.state).version, BACKUP_VERSION);

  const v1 = JSON.parse(serializeBackup(state, '2026-12-19T09:00:00.000Z'));
  v1.version = 1;
  delete v1.data.story;
  for (const city of v1.data.cities) delete city.colorId;
  for (const trip of v1.data.trips) { delete trip.cityId; delete trip.colorId; delete trip.itinerary; }
  const parsedV1 = validateBackup(v1);
  assert.equal(parsedV1.ok, true, parsedV1.errors.join(' | '));
  assert.deepEqual(parsedV1.state.story, { togetherSince: null, anniversaries: [] });
  assert.ok(parsedV1.state.trips.every((trip) => typeof trip.colorId === 'string'));
  assert.ok(parsedV1.state.trips.every((trip) => Array.isArray(trip.itinerary) && trip.itinerary.length === 0));
});

test('本机存储：v2 旧信封升级，v4 完整往返与坏 story 原样保留拒绝', () => {
  let state = cityState();
  state = setTogetherSince(state, '2024-05-20', { today: '2026-12-19' });
  const legacy = JSON.parse(serializeState(state));
  legacy.version = 2;
  delete legacy.state.story;
  for (const trip of legacy.state.trips) delete trip.itinerary;
  for (const city of legacy.state.cities) delete city.colorId;
  const legacyRaw = JSON.stringify(legacy);
  const loaded = loadState(legacyRaw);
  assert.equal(loaded.status, 'ok', JSON.stringify(loaded.errors));
  assert.deepEqual(loaded.state.story, { togetherSince: null, anniversaries: [] });
  assert.ok(loaded.state.trips.every((trip) => Array.isArray(trip.itinerary) && trip.itinerary.length === 0));
  assert.equal(loaded.raw, legacyRaw);
  assert.equal(JSON.parse(serializeState(loaded.state)).version, ENVELOPE_VERSION);
  assert.deepEqual(loadState(serializeState(state)).state.story, state.story);

  const bad = JSON.parse(serializeState(state));
  bad.state.story.anniversaries = 'oops';
  const badRaw = JSON.stringify(bad);
  const rejected = loadState(badRaw);
  assert.equal(rejected.status, 'corrupt');
  assert.equal(rejected.raw, badRaw);
  assert.ok(rejected.errors.some((message) => message.includes('anniversaries')));
});
