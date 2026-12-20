/**
 * 相处故事：纪念日、下一次见面、一起走过的城市与时间线。
 *
 * 这里的所有时间比较都基于 YYYY-MM-DD 本地日期键；「在一起」按自然日计算，
 * 没有行程的日子就是异地的日子。函数均为纯函数，不修改传入的 state。
 */

import { addDaysKey, diffDaysInclusive, isDateKey, todayKey } from './dates.js';
import { ValidationError } from './errors.js';

export const MAX_ANNIVERSARY_TITLE_LENGTH = 24;
export const MAX_ANNIVERSARIES = 50;

export function createDefaultStory() {
  return { togetherSince: null, anniversaries: [] };
}

function getStory(state) {
  return state?.story || createDefaultStory();
}

function makeId(prefix) {
  let randomPart;
  try {
    randomPart = globalThis.crypto?.randomUUID?.();
  } catch {
    randomPart = undefined;
  }
  if (!randomPart) {
    randomPart = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  }
  return `${prefix}_${randomPart}`;
}

function normalizedTitle(value) {
  return String(value ?? '').trim();
}

// ---------------------------------------------------------------------------
// 在一起开始日
// ---------------------------------------------------------------------------

/**
 * 校验开始日。空字符串 / null 表示清除。
 * 传 options.today 可阻止把开始日设到未来。
 */
export function validateTogetherSince(value, options = {}) {
  const today = options.today ?? todayKey();
  const togetherSince = value === '' || value === null || value === undefined ? null : value;
  if (togetherSince !== null && !isDateKey(togetherSince)) {
    return { errors: { togetherSince: '请选择有效的开始日期' }, value: null };
  }
  if (togetherSince !== null && togetherSince > today) {
    return { errors: { togetherSince: '开始日期不能晚于今天' }, value: null };
  }
  return { errors: {}, value: { togetherSince } };
}

export function setTogetherSince(state, value, options = {}) {
  const { errors, value: next } = validateTogetherSince(value, options);
  if (Object.keys(errors).length > 0) throw new ValidationError(errors);
  return {
    ...state,
    story: { ...getStory(state), togetherSince: next.togetherSince },
  };
}

// ---------------------------------------------------------------------------
// 自定义纪念日
// ---------------------------------------------------------------------------

export function getAnniversaryById(state, id) {
  return getStory(state).anniversaries.find((item) => item.id === id) || null;
}

export function validateAnniversary(input, options = {}) {
  const errors = {};
  const title = normalizedTitle(input?.title);
  if (!title) errors.title = '请填写纪念日名称';
  else if (title.length > MAX_ANNIVERSARY_TITLE_LENGTH) {
    errors.title = `纪念日名称请控制在 ${MAX_ANNIVERSARY_TITLE_LENGTH} 字以内`;
  }
  const date = typeof input?.date === 'string' ? input.date : '';
  if (!isDateKey(date)) errors.date = '请选择纪念日日期';
  const yearly = input?.yearly === undefined ? false : input.yearly;
  if (typeof yearly !== 'boolean') errors.yearly = '请选择是否每年重复';
  if (Object.keys(errors).length > 0) return { errors, value: null };
  return { errors: {}, value: { title, date, yearly } };
}

export function addAnniversary(state, input, options = {}) {
  const story = getStory(state);
  if (story.anniversaries.length >= MAX_ANNIVERSARIES) {
    throw new ValidationError({ title: `最多记录 ${MAX_ANNIVERSARIES} 个纪念日` });
  }
  const { errors, value } = validateAnniversary(input);
  if (Object.keys(errors).length > 0) throw new ValidationError(errors);
  const now = options.now || new Date().toISOString();
  const anniversary = {
    id: options.id || makeId('anniversary'),
    ...value,
    createdAt: now,
    updatedAt: now,
  };
  return {
    anniversary,
    state: {
      ...state,
      story: { ...story, anniversaries: [...story.anniversaries, anniversary] },
    },
  };
}

export function updateAnniversary(state, id, input, options = {}) {
  const story = getStory(state);
  const existing = story.anniversaries.find((item) => item.id === id);
  if (!existing) throw new ValidationError({ id: '这个纪念日已不存在' });
  const { errors, value } = validateAnniversary({ ...existing, ...input });
  if (Object.keys(errors).length > 0) throw new ValidationError(errors);
  const anniversary = {
    ...existing,
    ...value,
    updatedAt: options.now || new Date().toISOString(),
  };
  return {
    anniversary,
    state: {
      ...state,
      story: {
        ...story,
        anniversaries: story.anniversaries.map((item) =>
          item.id === id ? anniversary : item,
        ),
      },
    },
  };
}

export function deleteAnniversary(state, id) {
  const story = getStory(state);
  if (!story.anniversaries.some((item) => item.id === id)) {
    throw new ValidationError({ id: '这个纪念日已不存在' });
  }
  return {
    ...state,
    story: {
      ...story,
      anniversaries: story.anniversaries.filter((item) => item.id !== id),
    },
  };
}

/**
 * 某个纪念日在某年的发生日。2 月 29 日在平年按 2 月 28 日过。
 */
export function getAnniversaryOccurrence(dateKey, year) {
  if (!isDateKey(dateKey) || !Number.isInteger(year)) return null;
  const candidate = `${String(year).padStart(4, '0')}-${dateKey.slice(5)}`;
  if (isDateKey(candidate)) return candidate;
  if (dateKey.slice(5) === '02-29') return `${String(year).padStart(4, '0')}-02-28`;
  return null;
}

/** 计算一个纪念日的下一次（或唯一次）日期与倒计时。 */
export function getAnniversaryInfo(anniversary, today = todayKey()) {
  const date = anniversary.date;
  if (!isDateKey(date) || !isDateKey(today)) {
    return { anniversary, nextDate: null, daysUntil: null, years: null, isToday: false, isPast: true };
  }
  const startYear = Number(date.slice(0, 4));
  let nextDate = null;
  let years = null;
  if (anniversary.yearly) {
    let year = Math.max(Number(today.slice(0, 4)), startYear);
    nextDate = getAnniversaryOccurrence(date, year);
    while (nextDate && nextDate < today) {
      year += 1;
      nextDate = getAnniversaryOccurrence(date, year);
    }
    years = nextDate ? year - startYear : null;
  } else if (date >= today) {
    nextDate = date;
    years = 0;
  }
  if (!nextDate) {
    return { anniversary, nextDate: null, daysUntil: null, years: null, isToday: false, isPast: true };
  }
  const daysUntil = Math.max(0, diffDaysInclusive(today, nextDate) - 1);
  return {
    anniversary,
    nextDate,
    daysUntil,
    years,
    isToday: daysUntil === 0,
    isPast: false,
  };
}

/**
 * 即将到来的纪念日按最近优先排序；已经过去且不再重复的放在 past 中。
 */
export function getAnniversaryOverview(state, options = {}) {
  const today = options.today ?? todayKey();
  const infos = getStory(state).anniversaries.map((anniversary) =>
    getAnniversaryInfo(anniversary, today),
  );
  const upcoming = infos
    .filter((info) => !info.isPast)
    .sort(
      (a, b) =>
        a.nextDate.localeCompare(b.nextDate) ||
        a.anniversary.createdAt.localeCompare(b.anniversary.createdAt),
    );
  const past = infos
    .filter((info) => info.isPast)
    .sort((a, b) => b.anniversary.date.localeCompare(a.anniversary.date));
  return { upcoming, past };
}

/**
 * 「在一起」天数与周年信息。
 * days 按自然日含首尾；todayYears 在当天正好是周年时给出周年数。
 */
export function getTogetherMilestone(togetherSince, today = todayKey()) {
  if (!isDateKey(togetherSince) || !isDateKey(today)) return null;
  if (togetherSince > today) {
    return {
      days: 0,
      nextDate: null,
      daysUntil: null,
      years: null,
      todayYears: null,
      isFuture: true,
    };
  }
  const days = diffDaysInclusive(togetherSince, today);
  const startYear = Number(togetherSince.slice(0, 4));
  const todayYear = Number(today.slice(0, 4));
  const thisYearDate = getAnniversaryOccurrence(togetherSince, todayYear);
  const todayYears =
    todayYear > startYear && thisYearDate === today ? todayYear - startYear : null;
  let year = Math.max(todayYear, startYear + 1);
  let nextDate = getAnniversaryOccurrence(togetherSince, year);
  while (nextDate && nextDate <= today) {
    year += 1;
    nextDate = getAnniversaryOccurrence(togetherSince, year);
  }
  return {
    days,
    nextDate,
    daysUntil: nextDate ? Math.max(0, diffDaysInclusive(today, nextDate) - 1) : null,
    years: nextDate ? year - startYear : null,
    todayYears,
    isFuture: false,
  };
}

// ---------------------------------------------------------------------------
// 下一次见面
// ---------------------------------------------------------------------------

/**
 * 返回此刻/下一次见面的信息。
 * kind: ongoing（今天落在某段行程中）| upcoming（未来最近一段）| none。
 * daysLeft 是今天之后还剩的天数；daysUntil 是不含今天、距离下一次开始的天数。
 */
export function getNextMeeting(state, options = {}) {
  const today = options.today ?? todayKey();
  const trips = state.trips || [];
  const ongoing = trips
    .filter((trip) => trip.startDate <= today && trip.endDate >= today)
    .sort(
      (a, b) =>
        b.endDate.localeCompare(a.endDate) || a.startDate.localeCompare(b.startDate),
    )[0];
  if (ongoing) {
    return {
      kind: 'ongoing',
      trip: ongoing,
      dayNumber: diffDaysInclusive(ongoing.startDate, today),
      daysLeft: diffDaysInclusive(today, ongoing.endDate) - 1,
    };
  }
  const upcoming = trips
    .filter((trip) => trip.startDate > today)
    .sort((a, b) => a.startDate.localeCompare(b.startDate))[0];
  if (upcoming) {
    return {
      kind: 'upcoming',
      trip: upcoming,
      daysUntil: diffDaysInclusive(today, upcoming.startDate) - 1,
    };
  }
  return { kind: 'none', trip: null };
}

// ---------------------------------------------------------------------------
// 在一起的城市与时间线
// ---------------------------------------------------------------------------

function mergeIntervals(intervals) {
  const sorted = [...intervals].sort(
    (a, b) => a.startDate.localeCompare(b.startDate) || a.endDate.localeCompare(b.endDate),
  );
  const merged = [];
  for (const interval of sorted) {
    const previous = merged[merged.length - 1];
    if (previous && interval.startDate <= addDaysKey(previous.endDate, 1)) {
      if (interval.endDate > previous.endDate) previous.endDate = interval.endDate;
    } else {
      merged.push({ ...interval });
    }
  }
  return merged;
}

function countMergedDays(intervals) {
  return mergeIntervals(intervals).reduce(
    (total, interval) => total + diffDaysInclusive(interval.startDate, interval.endDate),
    0,
  );
}

/**
 * 按行程上手动标记的相聚城市，统计截至今天已经发生的在一起天数。
 * 同一城市内重叠的行程只算一次；不同城市的日期如果重叠，各自城市都会计入。
 */
export function getCityTogetherStats(state, options = {}) {
  const today = options.today ?? todayKey();
  const cityMap = new Map(state.cities.map((city) => [city.id, city.name]));
  const buckets = new Map();
  const allIntervals = [];
  let unassignedTripCount = 0;

  for (const trip of state.trips || []) {
    if (trip.startDate > today) continue;
    const endDate = trip.endDate < today ? trip.endDate : today;
    if (endDate < trip.startDate) continue;
    const explicit = new Map((trip.itinerary || []).map((day) => [day.date, day.cityId]));
    let date = trip.startDate;
    let hasUnassigned = false;
    while (date <= endDate) {
      const assigned = explicit.get(date);
      const cityId = assigned && cityMap.has(assigned) ? assigned : null;
      if (cityId === null) hasUnassigned = true;
      const key = cityId || '__unassigned__';
      if (!buckets.has(key)) {
        buckets.set(key, {
          cityId,
          name: cityId ? cityMap.get(cityId) || '未知城市' : '未标记城市',
          isUnassigned: cityId === null,
          tripIds: new Set(),
          intervals: [],
        });
      }
      const bucket = buckets.get(key);
      bucket.tripIds.add(trip.id);
      bucket.intervals.push({ startDate: date, endDate: date });
      allIntervals.push({ startDate: date, endDate: date });
      date = addDaysKey(date, 1);
    }
    if (hasUnassigned) unassignedTripCount += 1;
  }

  const totalDays = countMergedDays(allIntervals);
  const groups = [...buckets.values()]
    .map((bucket) => {
      const days = countMergedDays(bucket.intervals);
      return {
        cityId: bucket.cityId,
        name: bucket.name,
        isUnassigned: bucket.isUnassigned,
        tripCount: bucket.tripIds.size,
        days,
        percent: totalDays > 0 ? (days / totalDays) * 100 : 0,
      };
    })
    .sort((a, b) => {
      if (a.isUnassigned !== b.isUnassigned) return a.isUnassigned ? 1 : -1;
      return b.days - a.days || a.name.localeCompare(b.name, 'zh-CN');
    });

  const unassigned = groups.find((group) => group.isUnassigned) || null;
  return {
    today,
    totalDays,
    groups,
    cityCount: groups.filter((group) => !group.isUnassigned).length,
    unassignedDays: unassigned?.days || 0,
    unassignedTripCount,
  };
}

/** 按行程开始日期所属年份分组，年份倒序、组内开始日期倒序。 */
export function getTimelineYearGroups(state) {
  const groups = new Map();
  for (const trip of state.trips || []) {
    const year = trip.startDate.slice(0, 4);
    if (!groups.has(year)) groups.set(year, []);
    groups.get(year).push(trip);
  }
  return [...groups.entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([year, trips]) => ({
      year,
      trips: [...trips].sort(
        (a, b) =>
          b.startDate.localeCompare(a.startDate) ||
          b.endDate.localeCompare(a.endDate) ||
          a.name.localeCompare(b.name, 'zh-CN'),
      ),
    }));
}

/** 行程完整自然日数（含首尾），供时间线/城市图展示。 */
export function getTripDayCount(trip) {
  return diffDaysInclusive(trip.startDate, trip.endDate);
}
