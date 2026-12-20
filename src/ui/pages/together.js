/** 相聚日历：每一段行程，都是一段在一起的日子。 */

import {
  formatDateCN,
  formatDateRangeCN,
  formatMonthCN,
  isDateKey,
  isMonthKey,
  monthCalendar,
  todayKey,
} from '../../core/dates.js';
import {
  getCityColor,
  getTripColor,
  getTripColorIdForDate,
  getTripItinerary,
  getTripItinerarySummary,
  TRIP_COLORS,
} from '../../core/model.js';
import { getTogetherMilestone } from '../../core/story.js';
import {
  getAllTripsRange,
  getMonthRange,
  getTogetherStats,
  getTripsInMonth,
  getTripsOnDate,
  getYearRange,
  validateTogetherRange,
} from '../../core/together.js';
import { buildHash } from '../router.js';
import { esc } from '../dom.js';
import { icon } from '../icons.js';
import { monthSwitcher, subpageBar } from '../components.js';

const WEEKDAYS = ['一', '二', '三', '四', '五', '六', '日'];

function colorOf(trip) {
  return getTripColor(trip.colorId) || TRIP_COLORS[0];
}

function dayColor(state, trip, date) {
  return getTripColor(getTripColorIdForDate(state, trip, date)) || colorOf(trip);
}

function explicitCityId(trip, date) {
  return getTripItinerary(trip).find((day) => day.date === date)?.cityId || '';
}

function cityNamesOf(state, trip) {
  const ids = getTripItinerarySummary(trip).cityIds;
  return ids.map((id) => state.cities.find((city) => city.id === id)?.name).filter(Boolean);
}

function leadColor(state, trip) {
  const first = getTripItinerary(trip)[0];
  return first ? dayColor(state, trip, first.date) : colorOf(trip);
}

function sameRange(a, b) {
  return Boolean(a && b && a.from === b.from && a.to === b.to);
}

function readView(params, today) {
  const currentMonth = today.slice(0, 7);
  const month = isMonthKey(params.month) ? params.month : currentMonth;
  const monthRange = getMonthRange(month);
  const rangeError = validateTogetherRange(params.from, params.to);
  const custom = rangeError === '' ? { from: params.from, to: params.to } : null;
  const range = custom || monthRange;
  const day = isDateKey(params.day) && params.day.slice(0, 7) === month ? params.day : null;
  return { currentMonth, month, monthRange, custom, range, day };
}

function hrefFor({ month, range, day }) {
  const params = { month };
  if (range) {
    params.from = range.from;
    params.to = range.to;
  }
  if (day) params.day = day;
  return buildHash('/together', params);
}

function ringStyle(colors) {
  const slice = 360 / colors.length;
  const stops = colors.map((color, index) => {
    const start = Math.round(index * slice);
    const end = Math.round((index + 1) * slice);
    return `${color.value} ${start}deg ${end}deg`;
  });
  return `conic-gradient(from -90deg, ${stops.join(', ')})`;
}

function dayAriaLabel(state, date, trips, today) {
  const label = formatDateCN(date, { weekday: true });
  const future = date > today;
  if (!trips.length) {
    return future ? `${label}，还没安排，这天没有行程` : `${label}，异地，这天没有行程`;
  }
  const names = trips.map((trip) => {
    const color = dayColor(state, trip, date);
    const cityId = explicitCityId(trip, date);
    const cityName = cityId ? state.cities.find((city) => city.id === cityId)?.name : '';
    return `${trip.name}（${cityName ? `${cityName}，` : ''}${color.name}）`;
  }).join('、');
  return `${label}，${future ? '计划在一起' : '在一起'}：${names}`;
}

function calendarHtml(state, view, today) {
  const weeks = monthCalendar(view.month);
  const weekdays = WEEKDAYS.map(
    (name, index) => `<span class="together-weekday"${index > 4 ? ' data-weekend="true"' : ''} aria-hidden="true">${name}</span>`,
  ).join('');
  const cells = weeks
    .map(
      (week) =>
        `<div class="together-week" role="row">${week
          .map((cell) => {
            if (!cell.inMonth) {
              return `<span class="together-day is-outside" role="gridcell" aria-hidden="true"><span class="together-day-disc">${cell.day}</span></span>`;
            }
            const trips = getTripsOnDate(state, cell.date);
            const dayColors = [];
            for (const trip of trips) {
              const itemColor = dayColor(state, trip, cell.date);
              if (!dayColors.some((color) => color.id === itemColor.id)) dayColors.push(itemColor);
            }
            const color = dayColors[0] || null;
            const classes = ['together-day'];
            const styles = [];
            if (color) {
              classes.push('has-trip', `trip-tone-${color.id}`);
              styles.push(`--tone:${color.value}`, `--tone-ink:${color.foreground}`, `--tone-soft:${color.soft}`);
              if (dayColors.length > 1) {
                classes.push('has-multi');
                styles.push(`--ring:${ringStyle(dayColors)}`);
              }
            }
            if (cell.date === today) classes.push('is-today');
            if (cell.date === view.day) classes.push('is-selected');
            const label = dayAriaLabel(state, cell.date, trips, today);
            return [
              `<button type="button" class="${classes.join(' ')}" role="gridcell" data-action="select-together-day" data-together-date="${cell.date}"`,
              ` aria-pressed="${cell.date === view.day ? 'true' : 'false'}" aria-label="${esc(label)}"`,
              styles.length ? ` style="${styles.join(';')}"` : '',
              `><span class="together-day-disc" aria-hidden="true">${cell.day}</span>`,
              dayColors.length > 1 ? '<span class="together-day-multi" aria-hidden="true"></span>' : '',
              '</button>',
            ].join('');
          })
          .join('')}</div>`,
    )
    .join('');
  return [
    '<section class="card together-calendar-card" data-together-calendar aria-label="相聚日历">',
    `<div class="together-calendar-caption"><span>${esc(formatMonthCN(view.month))}</span><span class="together-calendar-cities"><i></i>有行程的日子 · 按城市上色</span></div>`,
    `<div class="together-weekdays" aria-hidden="true">${weekdays}</div>`,
    `<div class="together-calendar-body" role="grid" aria-label="${esc(formatMonthCN(view.month))}，周一开头">${cells}</div>`,
    '<p class="together-calendar-note">圈起来的日期是在一起的日子，颜色来自当天所在的城市；同一天有不同城市时，圆圈会分成对应的颜色。</p>',
    '</section>',
  ].join('');
}

function legendHtml(state, view) {
  const trips = getTripsInMonth(state, view.month);
  const items = trips
    .map((trip) => {
      const color = leadColor(state, trip);
      const cityNames = cityNamesOf(state, trip);
      const dates = formatDateRangeCN(trip.startDate, trip.endDate);
      return [
        `<a class="together-legend-item trip-tone-${color.id}" href="${esc(buildHash(`/trips/${trip.id}`))}" data-trip-id="${esc(trip.id)}" aria-label="${esc(`${trip.name}，${dates}，查看行程详情`)}">`,
        '<span class="together-legend-dot" aria-hidden="true"></span>',
        `<span class="together-legend-copy"><strong>${esc(trip.name)}</strong><small>${esc(dates)}</small></span>`,
        `<span class="together-legend-days">${esc(cityNames.length ? cityNames.slice(0, 2).join('·') + (cityNames.length > 2 ? '…' : '') : color.name)}</span>`,
        icon('chevron-right', 'icon together-legend-arrow', 17),
        '</a>',
      ].join('');
    })
    .join('');
  const content = trips.length
    ? `<div class="together-legend-list">${items}</div>`
    : [
        '<div class="together-legend-empty">',
        `<span class="together-legend-empty-icon">${icon('suitcase', 'icon', 20)}</span>`,
        '<p>这个月还没有行程。</p>',
        `<a class="text-link" href="#/trips/new">新建行程${icon('chevron-right', 'icon text-link-icon', 15)}</a>`,
        '</div>',
      ].join('');
  return [
    '<section class="card together-legend" data-together-legend aria-labelledby="together-legend-title">',
    '<div class="together-section-head"><div><p class="together-kicker">这个月的行程</p><h2 id="together-legend-title">我们的足迹</h2></div>',
    `<span class="together-count">${trips.length} 段</span></div>`,
    content,
    '</section>',
  ].join('');
}

function dayInfoHtml(state, view, today) {
  if (!view.day) {
    return [
      '<section class="card together-day-card is-idle" data-together-day-info aria-live="polite">',
      `<span class="together-day-idle-icon">${icon('calendar', 'icon', 20)}</span>`,
      '<p>点一个日期，看看那天我们在哪里。</p>',
      '</section>',
    ].join('');
  }
  const trips = getTripsOnDate(state, view.day);
  const future = view.day > today;
  const kind = trips.length ? (future ? 'planned' : 'together') : future ? 'unplanned' : 'apart';
  const dateLabel = formatDateCN(view.day, { year: true, weekday: true });
  const title = trips.length
    ? future
      ? '计划在一起'
      : '在一起'
    : future
      ? '还没安排 · 这天没有行程'
      : '异地 · 这天没有行程';
  const detail = trips.length
    ? [
        `<p class="together-day-caption">当天有 ${trips.length} 段行程，点开可以看行程详情。</p>`,
        '<div class="together-day-trips">',
        trips
          .map((trip) => {
            const color = dayColor(state, trip, view.day);
            const cityId = explicitCityId(trip, view.day);
            const cityName = cityId ? state.cities.find((city) => city.id === cityId)?.name : '';
            return [
              `<a class="together-day-trip trip-tone-${color.id}" href="${esc(buildHash(`/trips/${trip.id}`))}" data-trip-id="${esc(trip.id)}">`,
              '<span class="together-day-trip-dot" aria-hidden="true"></span>',
              `<span class="together-day-trip-copy"><strong>${esc(trip.name)}</strong><small>${esc(formatDateRangeCN(trip.startDate, trip.endDate))}</small></span>`,
              `<span class="together-day-trip-color">${esc(cityName ? `${cityName} · ${color.name}` : color.name)}</span>`,
              icon('chevron-right', 'icon together-day-trip-arrow', 17),
              '</a>',
            ].join('');
          })
          .join(''),
        '</div>',
      ].join('')
    : `<p class="together-day-empty">${future ? '这一天还没有安排行程。没有行程的日子，按异地计算。' : '异地 · 这天没有行程'}</p>`;
  return [
    `<section class="card together-day-card is-${kind}" data-together-day-info data-together-day-kind="${kind}" aria-live="polite" aria-atomic="true">`,
    '<div class="together-day-card-head">',
    `<div><p class="together-day-date">${esc(dateLabel)}</p><h2 class="together-day-title">${esc(title)}</h2></div>`,
    `<span class="together-day-emblem" aria-hidden="true">${icon(trips.length ? 'heart' : future ? 'calendar' : 'clock', 'icon', 21)}</span>`,
    '</div>',
    detail,
    '</section>',
  ].join('');
}

function meterHtml(timeline, variant, label) {
  const segments = timeline
    .map((segment) => `<span class="together-meter-seg is-${segment.kind}" style="flex-grow:${segment.days}"></span>`)
    .join('');
  return `<div class="together-meter" data-together-meter="${variant}" role="img" aria-label="${esc(label)}">${segments}</div>`;
}

function occurredHtml(occurred) {
  const percent = occurred.togetherPercent.toFixed(1);
  const label = `已发生区间：在一起 ${occurred.togetherDays} 天，异地 ${occurred.apartDays} 天`;
  return [
    '<section class="together-result together-result-occurred" data-together-result="occurred" aria-labelledby="together-occurred-title">',
    '<div class="together-result-head"><span class="together-result-tag">已发生</span><span class="together-result-window">截至今天</span></div>',
    `<h3 class="together-result-title" id="together-occurred-title"><span>在一起</span> <strong class="together-result-number">${occurred.togetherDays}</strong> <span>天</span></h3>`,
    `<p class="together-result-sub">异地 <strong>${occurred.apartDays}</strong> 天 <span class="together-dot-sep" aria-hidden="true">·</span> 已发生共 ${occurred.totalDays} 天</p>`,
    meterHtml(occurred.timeline, 'occurred', label),
    '<div class="together-result-metrics">',
    `<div class="together-metric"><span class="together-metric-label">在一起占比</span><strong class="together-metric-value">${percent}%</strong></div>`,
    `<div class="together-metric"><span class="together-metric-label">最长连续在一起</span><strong class="together-metric-value">${occurred.longestTogetherDays} 天</strong></div>`,
    '</div>',
    '<p class="together-zero-note">没有行程的日子按异地计算。</p>',
    '</section>',
  ].join('');
}

function plannedHtml(planned) {
  const label = `计划区间：计划在一起 ${planned.plannedTogetherDays} 天，尚未安排 ${planned.unplannedDays} 天`;
  return [
    '<section class="together-result together-result-planned" data-together-result="planned" aria-labelledby="together-planned-title">',
    '<div class="together-result-head"><span class="together-result-tag is-planned">计划中</span><span class="together-result-window">明天及以后</span></div>',
    `<h3 class="together-result-title" id="together-planned-title"><span>计划在一起</span> <strong class="together-result-number">${planned.plannedTogetherDays}</strong> <span>天</span></h3>`,
    `<p class="together-result-sub">尚未安排 <strong>${planned.unplannedDays}</strong> 天 <span class="together-dot-sep" aria-hidden="true">·</span> 计划区间共 ${planned.totalDays} 天</p>`,
    meterHtml(planned.timeline, 'planned', label),
    `<p class="together-planned-note">${icon('info', 'icon', 15)}<span>这段日子还在未来，仅代表计划，不计入已发生统计。</span></p>`,
    '</section>',
  ].join('');
}

function statsCardHtml(state, view, today, stats) {
  const yearRange = getYearRange(today.slice(0, 4));
  const allRange = getAllTripsRange(state);
  const currentMonthRange = getMonthRange(view.currentMonth);
  const activePreset = view.custom
    ? sameRange(view.custom, currentMonthRange)
      ? 'month'
      : sameRange(view.custom, yearRange)
        ? 'year'
        : sameRange(view.custom, allRange)
          ? 'all'
          : ''
    : 'follow';

  const preset = (key, label, href, disabled = false) => {
    if (disabled) return `<span class="together-preset is-disabled" aria-disabled="true">${esc(label)}</span>`;
    const active = key === activePreset;
    return `<a class="together-preset${active ? ' is-active' : ''}" href="${esc(href)}"${active ? ' aria-current="true"' : ''}>${esc(label)}</a>`;
  };
  const selectedDay = view.day;
  const dayForCurrentMonth = selectedDay && selectedDay.slice(0, 7) === view.currentMonth ? selectedDay : null;
  const presets = [
    preset('follow', '跟随月历', hrefFor({ month: view.month, day: selectedDay })),
    preset('month', '本月', hrefFor({ month: view.currentMonth, range: currentMonthRange, day: dayForCurrentMonth })),
    preset('year', '今年', hrefFor({ month: view.currentMonth, range: yearRange, day: dayForCurrentMonth })),
    preset('all', '全部行程', allRange ? hrefFor({ month: view.month, range: allRange, day: selectedDay }) : '#', !allRange),
  ].join('');

  const fromValue = (view.custom || view.range).from;
  const toValue = (view.custom || view.range).to;
  const results = [
    stats.occurred ? occurredHtml(stats.occurred) : '',
    stats.planned ? plannedHtml(stats.planned) : '',
  ].join('');

  return [
    '<section class="card together-stat-card" data-together-stats aria-labelledby="together-stat-title">',
    '<div class="together-stat-head"><div><p class="together-kicker">区间统计</p><h2 id="together-stat-title">我们的日子</h2></div>',
    `<span class="together-stat-icon">${icon('heart', 'icon', 22)}</span></div>`,
    `<p class="together-range-label">当前统计 <strong>${esc(formatDateRangeCN(stats.from, stats.to))}</strong></p>`,
    `<div class="together-presets" role="group" aria-label="快捷统计区间">${presets}</div>`,
    '<form class="together-range-form" data-form="together-range" novalidate autocomplete="off" aria-label="自定义统计区间">',
    '<div class="together-range-fields">',
    `<label class="together-range-field"><span>开始日期</span><input type="date" name="from" value="${esc(fromValue)}" aria-label="自定义开始日期"></label>`,
    '<span class="together-range-dash" aria-hidden="true">至</span>',
    `<label class="together-range-field"><span>结束日期</span><input type="date" name="to" value="${esc(toValue)}" aria-label="自定义结束日期"></label>`,
    '</div>',
    '<button class="btn btn-primary btn-small together-range-submit" type="submit">统计</button>',
    '<p class="field-error together-range-error" data-error-for="range" hidden></p>',
    '</form>',
    `<div class="together-results">${results}</div>`,
    '<p class="together-stat-footnote">按自然日计算，行程首尾两天都算；同一天被多段行程覆盖，只算 1 个在一起日。</p>',
    '</section>',
  ].join('');
}

export function renderTogether(state, params = {}) {
  const today = todayKey();
  const view = readView(params, today);
  const stats = getTogetherStats(state, { from: view.range.from, to: view.range.to, today });
  const monthParams = view.custom ? { from: view.custom.from, to: view.custom.to } : {};
  const story = state.story || {};
  const milestone = getTogetherMilestone(story.togetherSince, today);
  const anniversaryCount = Array.isArray(story.anniversaries) ? story.anniversaries.length : 0;
  const storySummary = milestone && !milestone.isFuture
    ? `在一起第 ${milestone.days} 天${anniversaryCount > 0 ? ` · ${anniversaryCount} 个纪念日` : ''}`
    : (anniversaryCount > 0 ? `有 ${anniversaryCount} 个纪念日等你查看` : '写下开始日，收藏属于我们的纪念日');
  return [
    '<div class="page page-together" data-together-page>',
    subpageBar('相聚日历', { backHref: '#/home' }),
    '<p class="page-lead">每一段行程，都是一段在一起的日子。把行程放进日历，看看我们有多少天在一起。</p>',
    `<a class="together-story-link" href="${esc(buildHash('/timeline', { from: 'together' }))}" data-together-story-link>`,
    `<span class="together-story-icon" aria-hidden="true">${icon('heart', 'icon', 20)}</span>`,
    '<span class="together-story-copy">',
    '<span class="together-story-kicker">我们的故事</span>',
    '<strong>相处时间线</strong>',
    `<span class="together-story-summary">${esc(storySummary)}</span>`,
    '</span>',
    `<span class="together-story-chevron" aria-hidden="true">${icon('chevron-right', 'icon', 18)}</span>`,
    '</a>',
    monthSwitcher(view.month, { path: '/together', params: monthParams, currentMonth: view.currentMonth }),
    legendHtml(state, view),
    calendarHtml(state, view, today),
    dayInfoHtml(state, view, today),
    statsCardHtml(state, view, today, stats),
    '<p class="page-footnote">日历按北京时间的日期显示；没有行程的日子保持原样，不涂颜色。</p>',
    '</div>',
  ].join('');
}
