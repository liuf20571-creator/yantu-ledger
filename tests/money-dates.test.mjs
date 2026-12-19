import test from 'node:test';
import assert from 'node:assert/strict';

import {
  MAX_CENTS,
  formatCompactYuan,
  formatPercent,
  formatYuan,
  parseOptionalYuan,
  parseYuan,
  toYuanFixed,
  toYuanInput,
} from '../src/core/money.js';
import {
  addDaysKey,
  currentMonthKey,
  daysInMonth,
  diffDaysInclusive,
  formatDateCN,
  formatDateRangeCN,
  formatMonthCN,
  formatMonthShort,
  getTripStatus,
  isDateKey,
  isDateWithin,
  isMonthKey,
  lastNMonths,
  monthCalendar,
  monthKeyOf,
  shiftMonth,
  toDateKey,
  todayKey,
  weekdayCN,
  weekdayIndex,
} from '../src/core/dates.js';

test('金额展示：整数分转成人民币格式', () => {
  assert.equal(formatYuan(0), '¥0.00');
  assert.equal(formatYuan(5), '¥0.05');
  assert.equal(formatYuan(1250), '¥12.50');
  assert.equal(formatYuan(123456789), '¥1,234,567.89');
  assert.equal(formatYuan(MAX_CENTS), '¥9,999,999.99');
  assert.equal(formatYuan(1250, { symbol: false }), '12.50');
  assert.equal(formatYuan(-1250), '-¥12.50');
  assert.equal(formatYuan('abc'), '¥0.00');
});

test('金额解析：整数、小数与边界', () => {
  assert.deepEqual(parseYuan('12'), { ok: true, cents: 1200 });
  assert.deepEqual(parseYuan('12.5'), { ok: true, cents: 1250 });
  assert.deepEqual(parseYuan('12.50'), { ok: true, cents: 1250 });
  assert.deepEqual(parseYuan('0.01'), { ok: true, cents: 1 });
  assert.deepEqual(parseYuan(' 8.80 '), { ok: true, cents: 880 });
  assert.deepEqual(parseYuan('12.'), { ok: true, cents: 1200 });
  assert.deepEqual(parseYuan('¥1,234.56'), { ok: true, cents: 123456 });
  assert.deepEqual(parseYuan('0.1'), { ok: true, cents: 10 });
  assert.deepEqual(parseYuan('9999999.99'), { ok: true, cents: MAX_CENTS });
  assert.deepEqual(parseYuan(12.5), { ok: true, cents: 1250 });
});

test('金额解析：拒绝空值、零、负数、超限和奇怪格式', () => {
  for (const raw of ['', '   ', '¥', null, undefined]) {
    const result = parseYuan(raw);
    assert.equal(result.ok, false);
    assert.equal(result.code, 'empty');
  }
  assert.equal(parseYuan('0').code, 'zero');
  assert.equal(parseYuan('0.00').code, 'zero');
  assert.equal(parseYuan('-1').ok, false);
  assert.equal(parseYuan('-0.01').ok, false);
  assert.equal(parseYuan('1e3').ok, false);
  assert.equal(parseYuan('12.345').ok, false);
  assert.equal(parseYuan('1.2.3').ok, false);
  assert.equal(parseYuan('abc').ok, false);
  assert.equal(parseYuan('.5').ok, false);
  assert.equal(parseYuan('12元').ok, false);
  assert.equal(parseYuan('10000000').code, 'too_large');
  assert.equal(parseYuan('9999999.999').ok, false);
  for (const raw of ['', null, undefined, '   ']) {
    assert.deepEqual(parseOptionalYuan(raw), { ok: true, cents: null });
  }
  assert.deepEqual(parseOptionalYuan('88.8'), { ok: true, cents: 8880 });
  assert.equal(parseOptionalYuan('-1').ok, false);
});

test('金额回填与紧凑展示', () => {
  assert.equal(toYuanInput(1250), '12.5');
  assert.equal(toYuanInput(1200), '12');
  assert.equal(toYuanInput(5), '0.05');
  assert.equal(toYuanInput(100), '1');
  assert.equal(toYuanInput(null), '');
  assert.equal(toYuanInput(undefined), '');
  assert.equal(toYuanFixed(1250), '12.50');
  assert.equal(toYuanFixed(5), '0.05');
  assert.equal(toYuanFixed(123456), '1234.56');
  assert.equal(formatCompactYuan(0), '¥0');
  assert.equal(formatCompactYuan(490), '¥5');
  assert.equal(formatCompactYuan(1250), '¥13');
  assert.equal(formatCompactYuan(123456), '¥1,235');
  assert.equal(formatCompactYuan(10_000_000), '¥10万');
  assert.equal(formatCompactYuan(123_500_000), '¥124万');
  assert.equal(formatCompactYuan(1_234_500_000), '¥1235万');
  assert.equal(formatPercent(45), '45%');
  assert.equal(formatPercent(45.25), '45.3%');
  assert.equal(formatPercent(100), '100%');
  assert.equal(formatPercent(NaN), '0%');
});

test('日期键校验：格式与真实日历', () => {
  assert.equal(isDateKey('2026-12-18'), true);
  assert.equal(isDateKey('2024-02-29'), true);
  assert.equal(isDateKey('2026-02-29'), false);
  assert.equal(isDateKey('2026-02-30'), false);
  assert.equal(isDateKey('2026-13-01'), false);
  assert.equal(isDateKey('2026-00-10'), false);
  assert.equal(isDateKey('2026-01-00'), false);
  assert.equal(isDateKey('2026-1-1'), false);
  assert.equal(isDateKey('2026-12-18T00:00:00Z'), false);
  assert.equal(isDateKey('0999-01-01'), false);
  assert.equal(isDateKey(20261218), false);
  assert.equal(isDateKey(null), false);
});

test('月份键、天数与星期', () => {
  assert.equal(isMonthKey('2026-12'), true);
  assert.equal(isMonthKey('2026-00'), false);
  assert.equal(isMonthKey('2026-13'), false);
  assert.equal(isMonthKey('2026-12-01'), false);
  assert.equal(isMonthKey(202612), false);
  assert.equal(daysInMonth('2026-02'), 28);
  assert.equal(daysInMonth('2024-02'), 29);
  assert.equal(daysInMonth('2026-04'), 30);
  assert.equal(daysInMonth('2026-12'), 31);
  assert.equal(weekdayIndex('2026-12-18'), 5);
  assert.equal(weekdayCN('2026-12-18'), '周五');
  assert.equal(weekdayCN('2026-12-20'), '周日');
  assert.equal(weekdayCN('2026-12-21'), '周一');
});

test('日期加减不跨时区、支持跨年与闰年', () => {
  assert.equal(addDaysKey('2026-12-31', 1), '2027-01-01');
  assert.equal(addDaysKey('2026-01-01', -1), '2025-12-31');
  assert.equal(addDaysKey('2024-02-28', 1), '2024-02-29');
  assert.equal(addDaysKey('2024-02-28', 2), '2024-03-01');
  assert.equal(addDaysKey('2026-03-01', -1), '2026-02-28');
  assert.equal(diffDaysInclusive('2026-12-18', '2026-12-18'), 1);
  assert.equal(diffDaysInclusive('2026-12-18', '2026-12-20'), 3);
  assert.equal(diffDaysInclusive('2024-02-28', '2024-03-01'), 3);
  assert.equal(isDateWithin('2026-12-18', '2026-12-18', '2026-12-20'), true);
  assert.equal(isDateWithin('2026-12-20', '2026-12-18', '2026-12-20'), true);
  assert.equal(isDateWithin('2026-12-21', '2026-12-18', '2026-12-20'), false);
});

test('本地日期键与当前月份', () => {
  assert.equal(toDateKey(new Date(2026, 11, 18, 23, 59)), '2026-12-18');
  assert.equal(toDateKey(new Date(2026, 0, 1, 0, 0)), '2026-01-01');
  assert.equal(todayKey(new Date(2026, 0, 1, 0, 0)), '2026-01-01');
  assert.equal(currentMonthKey(new Date(2026, 6, 15, 12)), '2026-07');
  assert.equal(monthKeyOf('2026-12-18'), '2026-12');
});

test('月份切换：跨年、向前、向后', () => {
  assert.equal(shiftMonth('2026-01', -1), '2025-12');
  assert.equal(shiftMonth('2026-12', 1), '2027-01');
  assert.equal(shiftMonth('2026-03', -13), '2025-02');
  assert.equal(shiftMonth('2026-03', 13), '2027-04');
  assert.equal(shiftMonth('2026-06', 0), '2026-06');
  assert.deepEqual(lastNMonths('2026-01', 3), ['2025-11', '2025-12', '2026-01']);
  assert.deepEqual(lastNMonths('2026-12', 6), [
    '2026-07',
    '2026-08',
    '2026-09',
    '2026-10',
    '2026-11',
    '2026-12',
  ]);
});

test('中文日期与行程状态', () => {
  assert.equal(formatMonthCN('2026-01'), '2026年1月');
  assert.equal(formatMonthShort('2026-09'), '9月');
  assert.equal(formatDateCN('2026-01-05'), '1月5日');
  assert.equal(formatDateCN('2026-01-05', { year: true, weekday: true }), '2026年1月5日 周一');
  assert.equal(formatDateRangeCN('2026-12-18', '2026-12-20'), '2026年12月18日 – 12月20日');
  assert.equal(formatDateRangeCN('2026-12-18', '2027-01-02'), '2026年12月18日 – 2027年1月2日');
  assert.equal(formatDateRangeCN('2026-12-18', '2026-12-18'), '2026年12月18日');
  const trip = { startDate: '2026-12-18', endDate: '2026-12-20' };
  assert.equal(getTripStatus(trip, '2026-12-17'), 'upcoming');
  assert.equal(getTripStatus(trip, '2026-12-18'), 'ongoing');
  assert.equal(getTripStatus(trip, '2026-12-20'), 'ongoing');
  assert.equal(getTripStatus(trip, '2026-12-21'), 'ended');
});

test('月历：周一开头、补位日期、整周网格', () => {
  const weeks = monthCalendar('2026-12');
  assert.equal(weeks.length, 5);
  for (const week of weeks) assert.equal(week.length, 7);
  assert.equal(weeks[0][0].date, '2026-11-30');
  assert.equal(weeks[0][0].inMonth, false);
  assert.equal(weeks[0][1].date, '2026-12-01');
  assert.equal(weeks[0][1].day, 1);
  assert.equal(weeks[0][1].inMonth, true);
  assert.equal(weeks.flat().filter((cell) => cell.inMonth).length, 31);
  assert.equal(weeks[4][3].date, '2026-12-31');
  assert.ok(weeks.flat()[0].date === '2026-11-30');
  assert.equal(new Date(`${weeks[0][0].date}T00:00:00Z`).getUTCDay(), 1);
});

test('月历：二月与需要六行的月份', () => {
  const feb = monthCalendar('2026-02');
  assert.equal(feb.length, 5);
  assert.equal(feb[0][0].date, '2026-01-26');
  assert.equal(feb.flat().filter((cell) => cell.inMonth).length, 28);
  const march = monthCalendar('2026-03');
  assert.equal(march.length, 6);
  assert.equal(march[0][6].date, '2026-03-01');
  assert.equal(march.flat().filter((cell) => cell.inMonth).length, 31);
  const leapFeb = monthCalendar('2024-02');
  assert.equal(leapFeb.flat().filter((cell) => cell.inMonth).length, 29);
  for (let month = 1; month <= 12; month += 1) {
    const key = `2026-${String(month).padStart(2, '0')}`;
    const grid = monthCalendar(key).flat();
    assert.equal(grid.length % 7, 0);
    assert.equal(grid.filter((cell) => cell.inMonth).length, daysInMonth(key));
    for (const cell of grid) assert.equal(isDateKey(cell.date), true);
  }
});
