/**
 * 本地日期工具。
 *
 * 账本只保存 YYYY-MM-DD / YYYY-MM 这样的本地日期字符串，
 * 日期运算统一使用 UTC 零点来避免夏令时和时区偏移影响「哪一天」。
 */

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH_RE = /^(\d{4})-(\d{2})$/;
const DAY_MS = 86_400_000;
const WEEKDAYS_CN = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

export function pad2(value) {
  return String(value).padStart(2, '0');
}

/** 用 Date 对象所在的本地时区生成日期键。 */
export function toDateKey(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function todayKey(now = new Date()) {
  return toDateKey(now);
}

export function isDateKey(value) {
  if (typeof value !== 'string') return false;
  const match = DATE_RE.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1000 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

export function isMonthKey(value) {
  if (typeof value !== 'string') return false;
  const match = MONTH_RE.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  return year >= 1000 && month >= 1 && month <= 12;
}

function utcMs(dateKey) {
  return Date.parse(`${dateKey}T00:00:00.000Z`);
}

export function addDaysKey(dateKey, days) {
  return new Date(utcMs(dateKey) + days * DAY_MS).toISOString().slice(0, 10);
}

/** 包含首尾两天的天数：同一天为 1。 */
export function diffDaysInclusive(startDate, endDate) {
  return Math.round((utcMs(endDate) - utcMs(startDate)) / DAY_MS) + 1;
}

export function monthKeyOf(dateKey) {
  return String(dateKey).slice(0, 7);
}

export function currentMonthKey(now = new Date()) {
  return monthKeyOf(todayKey(now));
}

export function shiftMonth(monthKey, delta) {
  const [year, month] = monthKey.split('-').map(Number);
  const total = year * 12 + (month - 1) + delta;
  const nextYear = Math.floor(total / 12);
  const nextMonth = ((total % 12) + 12) % 12 + 1;
  return `${String(nextYear).padStart(4, '0')}-${pad2(nextMonth)}`;
}

export function lastNMonths(monthKey, count) {
  return Array.from({ length: count }, (_, index) => shiftMonth(monthKey, index - (count - 1)));
}

export function daysInMonth(monthKey) {
  const [year, month] = monthKey.split('-').map(Number);
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function weekdayIndex(dateKey) {
  return new Date(`${dateKey}T00:00:00.000Z`).getUTCDay();
}

export function weekdayCN(dateKey) {
  return WEEKDAYS_CN[weekdayIndex(dateKey)];
}

/**
 * 月历网格，周一开头。返回周数组，每个格子：{date, day, inMonth}。
 * 前后月补位日期也会返回，便于画出完整星期行。
 */
export function monthCalendar(monthKey) {
  const firstKey = `${monthKey}-01`;
  const offset = (weekdayIndex(firstKey) + 6) % 7; // 周一 = 0
  const start = addDaysKey(firstKey, -offset);
  const total = daysInMonth(monthKey);
  const cellCount = Math.ceil((offset + total) / 7) * 7;
  const cells = [];
  for (let index = 0; index < cellCount; index += 1) {
    const date = addDaysKey(start, index);
    cells.push({
      date,
      day: Number(date.slice(-2)),
      inMonth: date.slice(0, 7) === monthKey,
    });
  }
  const weeks = [];
  for (let index = 0; index < cells.length; index += 7) {
    weeks.push(cells.slice(index, index + 7));
  }
  return weeks;
}

export function formatMonthCN(monthKey) {
  const [year, month] = monthKey.split('-').map(Number);
  return `${year}年${month}月`;
}

export function formatMonthShort(monthKey) {
  return `${Number(monthKey.slice(5, 7))}月`;
}

export function formatDateCN(dateKey, options = {}) {
  const { year = false, weekday = false } = options;
  const [, month, day] = dateKey.split('-').map(Number);
  const parts = [];
  if (year) parts.push(`${dateKey.slice(0, 4)}年`);
  parts.push(`${month}月${day}日`);
  let text = parts.join('');
  if (weekday) text += ` ${weekdayCN(dateKey)}`;
  return text;
}

export function formatDateRangeCN(startDate, endDate) {
  if (startDate === endDate) return formatDateCN(startDate, { year: true });
  const sameYear = startDate.slice(0, 4) === endDate.slice(0, 4);
  return `${formatDateCN(startDate, { year: true })} – ${formatDateCN(endDate, { year: !sameYear })}`;
}

/** ongoing / upcoming / ended */
export function getTripStatus(trip, today = todayKey()) {
  if (today < trip.startDate) return 'upcoming';
  if (today > trip.endDate) return 'ended';
  return 'ongoing';
}

export function isDateWithin(dateKey, startDate, endDate) {
  return dateKey >= startDate && dateKey <= endDate;
}
