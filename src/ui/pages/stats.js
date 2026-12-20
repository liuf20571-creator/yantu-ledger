import {
  formatCompactYuan,
  formatPercent,
  formatYuan,
} from '../../core/money.js';
import {
  formatDateCN,
  formatMonthCN,
  formatMonthShort,
  isDateKey,
  isMonthKey,
  lastNMonths,
  monthCalendar,
} from '../../core/dates.js';
import {
  getCityColor,
  getEntriesForMonth,
  groupEntries,
  sumCents,
} from '../../core/model.js';
import { buildHash } from '../router.js';
import { esc } from '../dom.js';
import { icon } from '../icons.js';
import { bottomNav, emptyState, monthSwitcher } from '../components.js';
import { payerAvatarHtml } from '../payer-avatar.js';

const DIMENSIONS = [
  { key: 'city', label: '城市', filterKey: 'cityId', icon: 'pin', prompt: '钱都花在哪些城市了' },
  { key: 'category', label: '用途', filterKey: 'categoryId', icon: 'tag', prompt: '钱都花在什么用途上' },
  { key: 'payer', label: '付款人', filterKey: 'payerId', icon: 'user', prompt: '谁在为这些花费买单' },
  { key: 'trip', label: '行程', filterKey: 'tripId', icon: 'suitcase', prompt: '每段旅程各花了多少' },
];

function niceCeil(value) {
  const raw = Math.max(1, value * 1.08);
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const normalized = raw / magnitude;
  const step = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10;
  return Math.max(1, Math.round(step * magnitude));
}

function renderBreakdown(state, month, dim, totalCents) {
  const config = DIMENSIONS.find((item) => item.key === dim) || DIMENSIONS[0];
  const groups = groupEntries(state, getEntriesForMonth(state.entries, month), dim);
  if (groups.length === 0) return '';
  const rows = groups.map((group, index) => {
    const percent = Math.min(100, Math.max(0, Number(group.percent) || 0));
    const href = buildHash('/ledger', { month, [config.filterKey]: group.key });
    const emoji = dim === 'category' && group.emoji ? `<span class="breakdown-emoji" aria-hidden="true">${esc(group.emoji)}</span>` : '';
    const cityColor = dim === 'city' ? getCityColor(state, group.key) : null;
    const cityDot = cityColor ? `<span class="breakdown-city-dot" style="background:${cityColor.value}" aria-hidden="true"></span>` : '';
    const payerAvatar = dim === 'payer'
      ? payerAvatarHtml(state.payers.find((item) => item.id === group.key), { size: 'sm' })
      : '';
    return [
      `<a class="breakdown-row${dim === 'payer' ? ' breakdown-row-payer' : ''} ${cityColor ? `trip-tone-${cityColor.id}` : `tone-${index % 6}`}" href="${esc(href)}">`,
      '<span class="breakdown-head">',
      `<span class="breakdown-label">${emoji}${cityDot}${payerAvatar}${esc(group.label)}</span>`,
      `<span class="breakdown-amount">${formatYuan(group.totalCents)}</span>`,
      '</span>',
      `<span class="breakdown-track" aria-hidden="true"><span class="breakdown-fill" style="width:${percent.toFixed(2)}%"></span></span>`,
      '<span class="breakdown-meta">',
      `<span>${group.count} 笔 · 占比 ${esc(formatPercent(group.percent))}</span>`,
      `<span class="breakdown-go">查看明细${icon('chevron-right', 'icon', 14)}</span>`,
      '</span>',
      '</a>',
    ].join('');
  }).join('');
  return [
    '<section class="card stats-card" aria-labelledby="stats-breakdown-title">',
    '<div class="card-heading">',
    '<div>',
    `<p class="card-kicker">按${esc(config.label)}拆解</p>`,
    `<h2 id="stats-breakdown-title">${esc(config.prompt)}</h2>`,
    '</div>',
    `<span class="card-heading-icon" aria-hidden="true">${icon(config.icon, 'icon', 21)}</span>`,
    '</div>',
    `<p class="card-sub">本月共 ${esc(formatYuan(totalCents))}，点击任意一项可以查看对应流水。</p>`,
    `<div class="breakdown-list">${rows}</div>`,
    '</section>',
  ].join('');
}

function renderTrend(state, month, dim) {
  const months = lastNMonths(month, 6);
  const totals = months.map((item) => sumCents(getEntriesForMonth(state.entries, item)));
  const maxTotal = Math.max(...totals);
  const heading = [
    '<div class="card-heading">',
    '<div>',
    '<p class="card-kicker">时间趋势</p>',
    '<h2 id="stats-trend-title">近 6 个月支出走势</h2>',
    '</div>',
    `<span class="card-heading-icon" aria-hidden="true">${icon('chart', 'icon', 21)}</span>`,
    '</div>',
  ].join('');
  if (maxTotal === 0) {
    return [
      '<section class="card stats-card" aria-labelledby="stats-trend-title">',
      heading,
      '<p class="chart-empty">这几个月还没有可画成趋势的支出。</p>',
      '</section>',
    ].join('');
  }
  const niceMax = niceCeil(maxTotal);
  const W = 360;
  const H = 200;
  const left = 44;
  const right = 8;
  const top = 28;
  const bottom = 34;
  const chartW = W - left - right;
  const chartH = H - top - bottom;
  const baseline = top + chartH;
  const colW = chartW / months.length;
  const barW = Math.min(22, colW * 0.42);

  const grid = [0, 0.5, 1].map((fraction) => {
    const y = baseline - fraction * chartH;
    const value = Math.round(niceMax * fraction);
    return [
      `<line class="trend-grid${fraction === 0 ? ' is-baseline' : ''}" x1="${left}" y1="${y.toFixed(2)}" x2="${W - right}" y2="${y.toFixed(2)}"/>`,
      `<text class="trend-axis-text" x="${left - 6}" y="${(y + 3.5).toFixed(2)}" text-anchor="end">${esc(formatCompactYuan(value))}</text>`,
    ].join('');
  }).join('');

  const bars = months.map((item, index) => {
    const value = totals[index];
    const colX = left + index * colW;
    const center = colX + colW / 2;
    const height = value > 0 ? Math.max(3, (value / niceMax) * chartH) : 0;
    const y = baseline - height;
    const isActive = item === month;
    const href = buildHash('/stats', { month: item, dim });
    const description = `${formatMonthCN(item)}支出 ${formatYuan(value)}${isActive ? '，当前月份' : ''}，点击切换到该月`;
    return [
      `<a class="trend-link${isActive ? ' is-active' : ''}" href="${esc(href)}" data-month="${esc(item)}" aria-label="${esc(description)}">`,
      `<title>${esc(description)}</title>`,
      `<rect class="trend-hit" x="${colX.toFixed(2)}" y="${top - 8}" width="${colW.toFixed(2)}" height="${chartH + 46}" fill="transparent"/>`,
      value > 0
        ? `<rect class="trend-bar${isActive ? ' is-active' : ''}" x="${(center - barW / 2).toFixed(2)}" y="${y.toFixed(2)}" width="${barW.toFixed(2)}" height="${height.toFixed(2)}" rx="${Math.min(6, barW / 2)}"/>`
        : '',
      value > 0
        ? `<text class="trend-value${isActive ? ' is-active' : ''}" x="${center.toFixed(2)}" y="${Math.max(top - 5, y - 6).toFixed(2)}" text-anchor="middle">${esc(formatCompactYuan(value))}</text>`
        : '',
      `<text class="trend-month${isActive ? ' is-active' : ''}" x="${center.toFixed(2)}" y="${H - 12}" text-anchor="middle">${esc(formatMonthShort(item))}</text>`,
      '</a>',
    ].join('');
  }).join('');

  return [
    '<section class="card stats-card" aria-labelledby="stats-trend-title">',
    heading,
    '<p class="card-sub">点一下柱子，切到那个月看看。</p>',
    `<svg class="trend-chart" viewBox="0 0 ${W} ${H}" role="group" aria-label="近 6 个月支出柱状趋势图">`,
    grid,
    bars,
    '</svg>',
    '</section>',
  ].join('');
}

function renderCalendar(state, month, selectedDate, monthEntries) {
  const dayTotals = new Map();
  const dayCounts = new Map();
  for (const entry of monthEntries) {
    dayTotals.set(entry.date, (dayTotals.get(entry.date) || 0) + entry.amountCents);
    dayCounts.set(entry.date, (dayCounts.get(entry.date) || 0) + 1);
  }
  const maxDay = Math.max(0, ...dayTotals.values());
  const weeks = monthCalendar(month);
  const weekdayLabels = ['一', '二', '三', '四', '五', '六', '日'];
  const cells = weeks.flat().map((cell) => {
    if (!cell.inMonth) {
      return `<span class="cal-cell is-outside" aria-hidden="true"><span class="cal-daynum">${cell.day}</span></span>`;
    }
    const total = dayTotals.get(cell.date) || 0;
    const hasData = total > 0;
    const level = hasData ? Math.min(4, 1 + Math.floor((total / maxDay) * 3.999)) : 0;
    const selected = selectedDate === cell.date;
    const description = `${formatDateCN(cell.date, { weekday: true })}，${hasData ? `支出 ${formatYuan(total)}` : '没有支出'}${selected ? '，已选中' : ''}`;
    return [
      `<button type="button" class="cal-cell heat-${level}${hasData ? ' has-data' : ''}${selected ? ' is-selected' : ''}" data-action="select-calendar-day" data-date="${esc(cell.date)}" aria-pressed="${selected}" aria-label="${esc(description)}" title="${esc(description)}">`,
      `<span class="cal-daynum">${cell.day}</span>`,
      hasData ? '<span class="cal-mark" aria-hidden="true"></span>' : '',
      '</button>',
    ].join('');
  }).join('');

  let detail = '';
  if (selectedDate) {
    const total = dayTotals.get(selectedDate) || 0;
    const count = dayCounts.get(selectedDate) || 0;
    const href = buildHash('/ledger', { month, date: selectedDate });
    detail = [
      '<div class="cal-detail has-selection" data-calendar-detail>',
      '<div class="cal-detail-copy">',
      `<p class="cal-detail-date">${esc(formatDateCN(selectedDate, { weekday: true }))}</p>`,
      `<p class="cal-detail-total">${total > 0 ? `支出 <strong>${formatYuan(total)}</strong> · ${count} 笔` : '这天没有支出'}</p>`,
      '</div>',
      `<a class="btn btn-secondary btn-small" href="${esc(href)}">查看当天明细${icon('chevron-right', 'icon', 15)}</a>`,
      '</div>',
    ].join('');
  } else {
    detail = [
      '<div class="cal-detail" data-calendar-detail>',
      `<p class="cal-detail-hint">${icon('info', 'icon', 17)}点选日期，看看那天花了多少。</p>`,
      '</div>',
    ].join('');
  }

  return [
    '<section class="card stats-card calendar-card" aria-labelledby="stats-calendar-title">',
    '<div class="card-heading">',
    '<div>',
    '<p class="card-kicker">每日热度</p>',
    '<h2 id="stats-calendar-title">这个月的花钱日历</h2>',
    '</div>',
    `<span class="card-heading-icon" aria-hidden="true">${icon('calendar', 'icon', 21)}</span>`,
    '</div>',
    '<div class="calendar-legend" aria-hidden="true"><span>花得少</span>',
    '<span class="legend-cell heat-1"></span><span class="legend-cell heat-2"></span><span class="legend-cell heat-3"></span><span class="legend-cell heat-4"></span>',
    '<span>花得多</span></div>',
    '<div class="calendar-weekdays" aria-hidden="true">',
    ...weekdayLabels.map((label) => `<span>${label}</span>`),
    '</div>',
    `<div class="calendar-grid">${cells}</div>`,
    detail,
    '</section>',
  ].join('');
}

export function renderStats({ state, params, today }) {
  const currentMonth = today.slice(0, 7);
  const month = isMonthKey(params.month) ? params.month : currentMonth;
  const dim = DIMENSIONS.some((item) => item.key === params.dim) ? params.dim : 'city';
  const selectedDate = isDateKey(params.date) && params.date.startsWith(month) ? params.date : null;
  const monthEntries = getEntriesForMonth(state.entries, month);
  const totalCents = sumCents(monthEntries);
  const addHref = buildHash('/add', { date: month === currentMonth ? today : `${month}-01` });

  const dimensionTabs = [
    `<nav class="dim-tabs" aria-label="统计维度">`,
    ...DIMENSIONS.map((item) => {
      const linkParams = { month, dim: item.key };
      if (selectedDate) linkParams.date = selectedDate;
      return `<a class="dim-tab${item.key === dim ? ' is-active' : ''}" href="${esc(buildHash('/stats', linkParams))}"${item.key === dim ? ' aria-current="page"' : ''}>${icon(item.icon, 'icon', 17)}${esc(item.label)}</a>`;
    }),
    '</nav>',
  ].join('');

  const totalStrip = [
    '<div class="stats-total-strip">',
    '<div><p class="stats-total-label">本月支出总计</p>',
    `<p class="stats-total-amount">${formatYuan(totalCents)}</p></div>`,
    `<span class="stats-total-count">${monthEntries.length} 笔</span>`,
    '</div>',
  ].join('');

  let body = '';
  if (monthEntries.length === 0) {
    body = [
      emptyState({
        iconName: 'chart',
        title: '这个月还没有可统计的支出',
        text: '先记下一笔，这里就会长出属于这个月的图表。',
        actionHtml: `<a class="btn btn-primary btn-small" href="${esc(addHref)}">${icon('plus', 'icon', 18)}去记一笔</a>`,
      }),
      renderTrend(state, month, dim),
    ].join('');
  } else {
    body = [
      renderBreakdown(state, month, dim, totalCents),
      renderTrend(state, month, dim),
      renderCalendar(state, month, selectedDate, monthEntries),
    ].join('');
  }

  return [
    '<div class="page page-stats">',
    '<header class="tab-head">',
    '<div>',
    '<p class="eyebrow">花费观察</p>',
    '<h1>统计</h1>',
    '<p class="tab-subtitle">换个角度，看看钱去了哪里。</p>',
    '</div>',
    '</header>',
    monthSwitcher(month, { path: '/stats', params: { dim }, currentMonth }),
    dimensionTabs,
    totalStrip,
    `<div class="stats-body">${body}</div>`,
    bottomNav('stats'),
    '</div>',
  ].join('');
}
