import test from 'node:test';
import assert from 'node:assert/strict';

import { createInitialState } from '../src/core/model.js';
import { diffDaysInclusive } from '../src/core/dates.js';
import {
  getAllTripsRange,
  getMonthRange,
  getTogetherStats,
  getTripsInMonth,
  getTripsOnDate,
  getYearRange,
  validateTogetherRange,
} from '../src/core/together.js';

const NOW = '2026-12-18T10:00:00.000Z';

function trip(id, name, startDate, endDate, colorId = 'pine') {
  return { id, name, startDate, endDate, colorId, budgetCents: null, createdAt: NOW, updatedAt: NOW };
}

function stateWith(...trips) {
  return { ...createInitialState(), trips };
}

function timelineDays(part) {
  return part.timeline.reduce((sum, segment) => sum + segment.days, 0);
}

test('相聚日历：某天覆盖的行程与排序、非法日期', () => {
  const state = stateWith(
    trip('trip_late', '晚一点开始', '2026-12-18', '2026-12-20'),
    trip('trip_b', '同名 B', '2026-12-18', '2026-12-18'),
    trip('trip_early', '更早开始', '2026-12-17', '2026-12-19'),
    trip('trip_a', '同名 A', '2026-12-18', '2026-12-18'),
  );
  assert.deepEqual(
    getTripsOnDate(state, '2026-12-18').map((item) => item.id),
    ['trip_early', 'trip_a', 'trip_b', 'trip_late'],
  );
  assert.deepEqual(getTripsOnDate(state, '2026-12-17').map((item) => item.id), ['trip_early']);
  assert.deepEqual(getTripsOnDate(state, '2026-12-21'), []);
  assert.deepEqual(getTripsOnDate(state, '2026-12-18T00:00:00'), []);
  assert.deepEqual(getTripsOnDate(state, 'bad'), []);
  assert.deepEqual(getTripsOnDate(null, '2026-12-18'), []);
});

test('相聚日历：月份相交行程、月份/年份/全部行程范围', () => {
  const state = stateWith(
    trip('trip_prev', '跨月前', '2026-11-28', '2026-12-02'),
    trip('trip_in', '月内', '2026-12-10', '2026-12-11'),
    trip('trip_next', '跨月后', '2026-12-31', '2027-01-03'),
    trip('trip_far', '很远', '2027-02-01', '2027-02-02'),
  );
  assert.deepEqual(
    getTripsInMonth(state, '2026-12').map((item) => item.id),
    ['trip_prev', 'trip_in', 'trip_next'],
  );
  assert.deepEqual(getTripsInMonth(state, '2026-11').map((item) => item.id), ['trip_prev']);
  assert.deepEqual(getTripsInMonth(state, '2027-01').map((item) => item.id), ['trip_next']);
  assert.deepEqual(getTripsInMonth(state, '2026-10'), []);
  assert.deepEqual(getTripsInMonth(state, '2026-13'), []);
  assert.deepEqual(getTripsInMonth(null, '2026-12'), []);

  assert.deepEqual(getMonthRange('2026-12'), { from: '2026-12-01', to: '2026-12-31' });
  assert.deepEqual(getMonthRange('2024-02'), { from: '2024-02-01', to: '2024-02-29' });
  assert.deepEqual(getMonthRange('2026-02'), { from: '2026-02-01', to: '2026-02-28' });
  assert.equal(getMonthRange('2026-00'), null);
  assert.deepEqual(getYearRange(2026), { from: '2026-01-01', to: '2026-12-31' });
  assert.equal(getYearRange('abc'), null);
  assert.equal(getYearRange(999), null);
  assert.deepEqual(getAllTripsRange(state), { from: '2026-11-28', to: '2027-02-02' });
  assert.equal(getAllTripsRange(stateWith()), null);
  assert.equal(getAllTripsRange(null), null);
});

test('范围校验：缺失、非法或起点晚于终点都不合法', () => {
  assert.equal(validateTogetherRange('2026-12-01', '2026-12-31'), '');
  assert.equal(validateTogetherRange('2026-12-01', '2026-12-01'), '');
  assert.ok(validateTogetherRange('2026-12-01', '2026-11-30').length > 0);
  assert.ok(validateTogetherRange('2026-12-01', '').length > 0);
  assert.ok(validateTogetherRange(null, '2026-12-01').length > 0);
  assert.ok(validateTogetherRange('2026-02-30', '2026-03-01').length > 0);
  assert.throws(() => getTogetherStats(stateWith(), { from: '2026-12-02', to: '2026-12-01' }), RangeError);
  assert.throws(() => getTogetherStats(stateWith(), { from: '2026-12-01', to: '2026-12-31', today: 'bad' }), RangeError);
});

test('区间统计：今天算已发生，明天起是计划，两部分不混算', () => {
  const state = stateWith(
    trip('trip_1', '连续行程', '2026-12-17', '2026-12-19'),
    trip('trip_2', '接着的行程', '2026-12-20', '2026-12-21'),
    trip('trip_dup', '重叠', '2026-12-18', '2026-12-18'),
  );
  const stats = getTogetherStats(state, {
    from: '2026-12-15', to: '2026-12-25', today: '2026-12-18',
  });
  assert.equal(stats.from, '2026-12-15');
  assert.equal(stats.to, '2026-12-25');
  assert.equal(stats.today, '2026-12-18');

  assert.equal(stats.occurred.startDate, '2026-12-15');
  assert.equal(stats.occurred.endDate, '2026-12-18');
  assert.equal(stats.occurred.totalDays, 4);
  assert.equal(stats.occurred.togetherDays, 2, '17、18 两天，重叠只算一次');
  assert.equal(stats.occurred.apartDays, 2);
  assert.equal(stats.occurred.togetherPercent, 50);
  assert.equal(stats.occurred.longestTogetherDays, 2);
  assert.deepEqual(stats.occurred.togetherSegments, [
    { startDate: '2026-12-17', endDate: '2026-12-18', days: 2 },
  ]);
  assert.deepEqual(stats.occurred.timeline, [{ kind: 'apart', days: 2 }, { kind: 'together', days: 2 }]);
  assert.equal(timelineDays(stats.occurred), stats.occurred.totalDays);

  assert.equal(stats.planned.startDate, '2026-12-19');
  assert.equal(stats.planned.endDate, '2026-12-25');
  assert.equal(stats.planned.totalDays, 7);
  assert.equal(stats.planned.plannedTogetherDays, 3, '19、20、21 相邻行程连成一段');
  assert.equal(stats.planned.unplannedDays, 4);
  assert.equal(stats.planned.plannedPercent, 42.9);
  assert.equal(stats.planned.plannedSegments.length, 1);
  assert.deepEqual(stats.planned.timeline, [{ kind: 'planned', days: 3 }, { kind: 'unplanned', days: 4 }]);
  assert.equal(timelineDays(stats.planned), stats.planned.totalDays);
  assert.equal('longestTogetherDays' in stats.planned, false, '计划部分不能污染已发生字段');
});

test('区间统计：纯未来只显示计划，纯过去只显示已发生', () => {
  const state = stateWith(trip('trip_1', '周末', '2026-12-19', '2026-12-20'));
  const future = getTogetherStats(state, {
    from: '2026-12-19', to: '2026-12-25', today: '2026-12-18',
  });
  assert.equal(future.occurred, null);
  assert.equal(future.planned.totalDays, 7);
  assert.equal(future.planned.plannedTogetherDays, 2);
  assert.equal(future.planned.unplannedDays, 5);
  assert.equal(future.planned.plannedPercent, 28.6);
  assert.deepEqual(future.planned.timeline, [
    { kind: 'planned', days: 2 }, { kind: 'unplanned', days: 5 },
  ]);

  const past = getTogetherStats(state, {
    from: '2026-12-19', to: '2026-12-20', today: '2026-12-21',
  });
  assert.equal(past.planned, null);
  assert.equal(past.occurred.totalDays, 2);
  assert.equal(past.occurred.togetherDays, 2);
  assert.equal(past.occurred.apartDays, 0);
  assert.equal(past.occurred.togetherPercent, 100);
  assert.equal(past.occurred.longestTogetherDays, 2);
});

test('区间统计：完全没有行程时已发生全是异地，未来全是尚未安排', () => {
  const stats = getTogetherStats(stateWith(), {
    from: '2026-12-15', to: '2026-12-25', today: '2026-12-18',
  });
  assert.equal(stats.occurred.totalDays, 4);
  assert.equal(stats.occurred.togetherDays, 0);
  assert.equal(stats.occurred.apartDays, 4);
  assert.equal(stats.occurred.togetherPercent, 0);
  assert.equal(stats.occurred.longestTogetherDays, 0);
  assert.deepEqual(stats.occurred.togetherSegments, []);
  assert.deepEqual(stats.occurred.timeline, [{ kind: 'apart', days: 4 }]);
  assert.equal(stats.planned.totalDays, 7);
  assert.equal(stats.planned.plannedTogetherDays, 0);
  assert.equal(stats.planned.unplannedDays, 7);
  assert.equal(stats.planned.plannedPercent, 0);
  assert.deepEqual(stats.planned.plannedSegments, []);
  assert.deepEqual(stats.planned.timeline, [{ kind: 'unplanned', days: 7 }]);
});

test('区间统计：重叠去重、相邻合并、分开的行程分别计算最长连续', () => {
  const overlap = getTogetherStats(
    stateWith(
      trip('t1', 'A', '2026-01-02', '2026-01-06'),
      trip('t2', 'B', '2026-01-04', '2026-01-08'),
      trip('t3', 'C', '2026-01-05', '2026-01-05'),
    ),
    { from: '2026-01-01', to: '2026-01-10', today: '2026-01-10' },
  );
  assert.equal(overlap.occurred.togetherDays, 7, '1 月 2–8 日共 7 天');
  assert.equal(overlap.occurred.apartDays, 3);
  assert.equal(overlap.occurred.togetherPercent, 70);
  assert.equal(overlap.occurred.longestTogetherDays, 7);
  assert.equal(overlap.occurred.togetherSegments.length, 1);
  assert.deepEqual(overlap.occurred.timeline, [
    { kind: 'apart', days: 1 }, { kind: 'together', days: 7 }, { kind: 'apart', days: 2 },
  ]);

  const adjacent = getTogetherStats(
    stateWith(
      trip('t1', 'A', '2026-01-01', '2026-01-02'),
      trip('t2', 'B', '2026-01-03', '2026-01-04'),
      trip('t3', 'C', '2026-01-06', '2026-01-06'),
    ),
    { from: '2026-01-01', to: '2026-01-10', today: '2026-01-10' },
  );
  assert.equal(adjacent.occurred.togetherDays, 5);
  assert.equal(adjacent.occurred.longestTogetherDays, 4);
  assert.deepEqual(adjacent.occurred.togetherSegments, [
    { startDate: '2026-01-01', endDate: '2026-01-04', days: 4 },
    { startDate: '2026-01-06', endDate: '2026-01-06', days: 1 },
  ]);
  assert.deepEqual(adjacent.occurred.timeline, [
    { kind: 'together', days: 4 }, { kind: 'apart', days: 1 },
    { kind: 'together', days: 1 }, { kind: 'apart', days: 4 },
  ]);
});

test('区间统计：只截取相交部分，处理跨年、闰年和长区间', () => {
  const state = stateWith(
    trip('long_before', '从很久以前开始', '2025-12-01', '2025-12-31'),
    trip('cross_year', '跨年', '2025-12-31', '2026-01-01'),
    trip('long_after', '延伸到以后', '2026-01-03', '2026-02-20'),
  );
  const stats = getTogetherStats(state, {
    from: '2025-12-30', to: '2026-01-05', today: '2026-01-05',
  });
  assert.equal(stats.occurred.totalDays, 7);
  assert.equal(stats.occurred.togetherDays, 6, '12-30、12-31、01-01、01-03、01-04、01-05');
  assert.equal(stats.occurred.apartDays, 1, '只有 01-02 是异地');
  assert.equal(stats.occurred.togetherPercent, 85.7);
  assert.equal(stats.occurred.longestTogetherDays, 3);
  assert.deepEqual(stats.occurred.togetherSegments, [
    { startDate: '2025-12-30', endDate: '2026-01-01', days: 3 },
    { startDate: '2026-01-03', endDate: '2026-01-05', days: 3 },
  ]);

  const leap = getTogetherStats(stateWith(), {
    from: '2024-02-01', to: '2024-02-29', today: '2024-02-29',
  });
  assert.equal(leap.occurred.totalDays, 29);
  assert.equal(leap.occurred.apartDays, 29);

  const long = getTogetherStats(stateWith(), {
    from: '2000-01-01', to: '2099-12-31', today: '2099-12-31',
  });
  assert.equal(long.occurred.totalDays, diffDaysInclusive('2000-01-01', '2099-12-31'));
  assert.equal(long.occurred.togetherDays, 0);
  assert.equal(timelineDays(long.occurred), long.occurred.totalDays);
});
