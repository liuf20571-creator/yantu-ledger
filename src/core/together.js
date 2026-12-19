/**
 * 「相聚日历」的纯计算。
 *
 * 一段行程代表两个人在一起的日子。统计只做日期区间运算，不逐日遍历，
 * 所以即使选择十年、几十段互相重叠的行程也只是一次排序和合并。
 */

import {
  addDaysKey,
  daysInMonth,
  diffDaysInclusive,
  isDateKey,
  isMonthKey,
  todayKey,
} from './dates.js';

function compareTripOrder(a, b) {
  const byStart = String(a.startDate || '').localeCompare(String(b.startDate || ''));
  if (byStart !== 0) return byStart;
  const byName = String(a.name || '').localeCompare(String(b.name || ''), 'zh-CN');
  if (byName !== 0) return byName;
  return String(a.id || '').localeCompare(String(b.id || ''));
}

/** 某一天覆盖的所有行程；没填 / 非法日期返回空数组。 */
export function getTripsOnDate(state, dateKey) {
  if (!isDateKey(dateKey)) return [];
  return (state?.trips || [])
    .filter((trip) => trip.startDate <= dateKey && trip.endDate >= dateKey)
    .sort(compareTripOrder);
}

/** 与某个月有任何交集的行程，按开始日期、名称排序。 */
export function getTripsInMonth(state, monthKey) {
  if (!isMonthKey(monthKey)) return [];
  const bounds = getMonthRange(monthKey);
  return (state?.trips || [])
    .filter((trip) => trip.startDate <= bounds.to && trip.endDate >= bounds.from)
    .sort(compareTripOrder);
}

export function getMonthRange(monthKey) {
  if (!isMonthKey(monthKey)) return null;
  return {
    from: `${monthKey}-01`,
    to: `${monthKey}-${String(daysInMonth(monthKey)).padStart(2, '0')}`,
  };
}

export function getYearRange(year) {
  const numericYear = Number(year);
  if (!Number.isInteger(numericYear) || numericYear < 1000 || numericYear > 9999) return null;
  return { from: `${numericYear}-01-01`, to: `${numericYear}-12-31` };
}

/** 所有行程覆盖的最早到最晚日期；没有行程返回 null。 */
export function getAllTripsRange(state) {
  const trips = state?.trips || [];
  if (trips.length === 0) return null;
  let from = trips[0].startDate;
  let to = trips[0].endDate;
  for (const trip of trips.slice(1)) {
    if (trip.startDate < from) from = trip.startDate;
    if (trip.endDate > to) to = trip.endDate;
  }
  return { from, to };
}

/** 合法返回空字符串，方便直接判断；否则返回一句可显示的中文错误。 */
export function validateTogetherRange(from, to) {
  if (!isDateKey(from) || !isDateKey(to)) return '请选择完整的开始和结束日期';
  if (from > to) return '结束日期不能早于开始日期';
  return '';
}

function clippedMergedIntervals(trips, start, end) {
  const intervals = [];
  for (const trip of trips || []) {
    const clipStart = trip.startDate > start ? trip.startDate : start;
    const clipEnd = trip.endDate < end ? trip.endDate : end;
    if (clipStart <= clipEnd) intervals.push({ startDate: clipStart, endDate: clipEnd });
  }
  intervals.sort(
    (a, b) => a.startDate.localeCompare(b.startDate) || a.endDate.localeCompare(b.endDate),
  );
  const merged = [];
  for (const interval of intervals) {
    const current = merged[merged.length - 1];
    // 相邻的行程之间没有空档，对「最长连续在一起」来说也应当连成一段。
    if (current && interval.startDate <= addDaysKey(current.endDate, 1)) {
      if (interval.endDate > current.endDate) current.endDate = interval.endDate;
    } else {
      merged.push({ ...interval });
    }
  }
  return merged.map((interval) => ({
    ...interval,
    days: diffDaysInclusive(interval.startDate, interval.endDate),
  }));
}

function summarizePart(trips, start, end, labels) {
  const totalDays = diffDaysInclusive(start, end);
  const togetherSegments = clippedMergedIntervals(trips, start, end);
  const togetherDays = togetherSegments.reduce((sum, segment) => sum + segment.days, 0);
  const longestTogetherDays = togetherSegments.reduce(
    (longest, segment) => Math.max(longest, segment.days),
    0,
  );
  const timeline = [];
  const apartSegments = [];
  let cursor = start;
  for (const segment of togetherSegments) {
    if (cursor < segment.startDate) {
      const gap = {
        startDate: cursor,
        endDate: addDaysKey(segment.startDate, -1),
        days: diffDaysInclusive(cursor, addDaysKey(segment.startDate, -1)),
      };
      apartSegments.push(gap);
      timeline.push({ kind: labels.apartKind, days: gap.days });
    }
    timeline.push({ kind: labels.togetherKind, days: segment.days });
    cursor = addDaysKey(segment.endDate, 1);
  }
  if (cursor <= end) {
    const gap = { startDate: cursor, endDate: end, days: diffDaysInclusive(cursor, end) };
    apartSegments.push(gap);
    timeline.push({ kind: labels.apartKind, days: gap.days });
  }
  return {
    startDate: start,
    endDate: end,
    totalDays,
    togetherSegments,
    apartSegments,
    timeline,
    togetherDays,
    apartDays: totalDays - togetherDays,
    percent: Math.round((togetherDays / totalDays) * 1000) / 10,
    longestTogetherDays,
  };
}

/**
 * 区间统计。
 *
 * - 已发生：from 至 min(to, today)，有行程 = 在一起，其余 = 异地。
 * - 计划中：max(from, 明天) 至 to，有行程 = 计划在一起，其余 = 尚未安排。
 * - 两部分没有交集；没有对应日期的部分返回 null。
 *
 * 返回对象的 occurred 含 togetherDays / apartDays / togetherPercent；
 * planned 含 plannedTogetherDays / unplannedDays / plannedPercent。
 */
export function getTogetherStats(state, options = {}) {
  const { from, to, today = todayKey() } = options;
  const error = validateTogetherRange(from, to);
  if (error) throw new RangeError(error);
  if (!isDateKey(today)) throw new RangeError('今天日期不合法');

  const trips = state?.trips || [];
  const occurredEnd = to < today ? to : today;
  const plannedStart = from > today ? from : addDaysKey(today, 1);
  let occurred = null;
  let planned = null;

  if (from <= occurredEnd) {
    const part = summarizePart(trips, from, occurredEnd, {
      togetherKind: 'together',
      apartKind: 'apart',
    });
    occurred = {
      startDate: part.startDate,
      endDate: part.endDate,
      totalDays: part.totalDays,
      togetherDays: part.togetherDays,
      apartDays: part.apartDays,
      togetherPercent: part.percent,
      longestTogetherDays: part.longestTogetherDays,
      togetherSegments: part.togetherSegments,
      apartSegments: part.apartSegments,
      timeline: part.timeline,
    };
  }
  if (plannedStart <= to) {
    const part = summarizePart(trips, plannedStart, to, {
      togetherKind: 'planned',
      apartKind: 'unplanned',
    });
    planned = {
      startDate: part.startDate,
      endDate: part.endDate,
      totalDays: part.totalDays,
      plannedTogetherDays: part.togetherDays,
      unplannedDays: part.apartDays,
      plannedPercent: part.percent,
      plannedSegments: part.togetherSegments,
      unplannedSegments: part.apartSegments,
      timeline: part.timeline,
    };
  }
  return { from, to, today, occurred, planned };
}
