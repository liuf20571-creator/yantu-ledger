import { formatYuan } from '../../core/money.js';
import {
  daysInMonth,
  formatDateCN,
  formatMonthCN,
  isDateKey,
  isMonthKey,
} from '../../core/dates.js';
import {
  filterEntries,
  groupEntriesByDate,
  NO_VALUE,
  sortTrips,
  sumCents,
} from '../../core/model.js';
import { buildHash } from '../router.js';
import { esc } from '../dom.js';
import { icon } from '../icons.js';
import {
  bottomNav,
  emptyState,
  entryRow,
} from '../components.js';

function normalizeFilters(state, params, today) {
  const currentMonth = today.slice(0, 7);
  let month = currentMonth;
  if (params.month === 'all') month = 'all';
  else if (isMonthKey(params.month)) month = params.month;

  const filters = {
    month,
    date: '',
    categoryId: '',
    cityId: '',
    payerId: '',
    tripId: '',
    keyword: '',
  };
  let date = isDateKey(params.date) ? params.date : '';
  if (date && month !== 'all' && !date.startsWith(month)) date = '';
  filters.date = date;
  if (state.categories.some((item) => item.id === params.categoryId)) filters.categoryId = params.categoryId;
  if (state.cities.some((item) => item.id === params.cityId)) filters.cityId = params.cityId;
  else if (params.cityId === NO_VALUE) filters.cityId = NO_VALUE;
  if (state.payers.some((item) => item.id === params.payerId)) filters.payerId = params.payerId;
  if (state.trips.some((item) => item.id === params.tripId)) filters.tripId = params.tripId;
  else if (params.tripId === NO_VALUE) filters.tripId = NO_VALUE;
  filters.keyword = String(params.keyword || '').trim();
  return filters;
}

function paramsFromFilters(filters) {
  const params = { month: filters.month };
  for (const key of ['categoryId', 'cityId', 'payerId', 'tripId', 'date', 'keyword']) {
    if (filters[key]) params[key] = filters[key];
  }
  return params;
}

function optionsHtml(items, selected, placeholder) {
  return [
    `<option value="">${esc(placeholder)}</option>`,
    ...items.map(({ value, label }) =>
      `<option value="${esc(value)}"${value === selected ? ' selected' : ''}>${esc(label)}</option>`),
  ].join('');
}

export function renderLedger({ state, params, today }) {
  const filters = normalizeFilters(state, params, today);
  const { month } = filters;
  const currentMonth = today.slice(0, 7);
  const baseParams = paramsFromFilters(filters);
  const activeAdvanced = ['categoryId', 'cityId', 'payerId', 'tripId', 'date'].filter((key) => filters[key]);
  const activeChips = [];
  if (filters.keyword) activeChips.push({ key: 'keyword', label: `关键词：${filters.keyword}` });
  if (filters.date) activeChips.push({ key: 'date', label: formatDateCN(filters.date, { year: true, weekday: true }) });
  if (filters.categoryId) {
    const category = state.categories.find((item) => item.id === filters.categoryId);
    if (category) activeChips.push({ key: 'categoryId', label: `${category.emoji} ${category.name}` });
  }
  if (filters.cityId) {
    const city = state.cities.find((item) => item.id === filters.cityId);
    activeChips.push({ key: 'cityId', label: filters.cityId === NO_VALUE ? '未填城市' : city?.name || '城市' });
  }
  if (filters.payerId) {
    const payer = state.payers.find((item) => item.id === filters.payerId);
    if (payer) activeChips.push({ key: 'payerId', label: `付款人：${payer.name}` });
  }
  if (filters.tripId) {
    const trip = state.trips.find((item) => item.id === filters.tripId);
    activeChips.push({ key: 'tripId', label: trip ? `行程：${trip.name}` : '未归入行程' });
  }
  const clearHref = buildHash('/ledger', { month });
  const addHref = buildHash('/add', { date: month === 'all' || month === currentMonth ? today : `${month}-01` });

  const header = [
    '<div class="page page-ledger">',
    '<header class="tab-head">',
    '<div>',
    '<p class="eyebrow">流水账本</p>',
    '<h1>明细</h1>',
    '<p class="tab-subtitle">每一笔，都有迹可循。</p>',
    '</div>',
    `<a class="icon-btn tab-head-action" href="${esc(addHref)}" aria-label="记一笔">${icon('plus', 'icon', 22)}</a>`,
    '</header>',
  ].join('');

  if (state.entries.length === 0) {
    return [
      header,
      emptyState({
        iconName: 'receipt',
        title: '账本还是空白的',
        text: '记下第一笔之后，就能按月份、用途、城市慢慢翻看了。',
        actionHtml: `<a class="btn btn-primary" href="${esc(addHref)}">${icon('plus', 'icon', 19)}记下第一笔</a>`,
      }),
      bottomNav('ledger'),
      '</div>',
    ].join('');
  }

  // 月份下拉：全部时间 + 所有有流水的月份 + 当前月份 + 正在查看的月份。
  const months = new Set([currentMonth]);
  for (const entry of state.entries) months.add(entry.date.slice(0, 7));
  if (month !== 'all') months.add(month);
  const sortedMonths = [...months].sort().reverse();
  const monthOptions = [
    `<option value="${esc(buildHash('/ledger', { ...baseParams, month: 'all' }))}"${month === 'all' ? ' selected' : ''}>全部时间</option>`,
    ...sortedMonths.map((item) => {
      const href = buildHash('/ledger', { ...baseParams, month: item });
      return `<option value="${esc(href)}"${month === item ? ' selected' : ''}>${esc(formatMonthCN(item))}</option>`;
    }),
  ].join('');

  const allMonths = isMonthKey(month);
  const dateMin = allMonths ? `${month}-01` : '';
  const dateMax = allMonths ? `${month}-${String(daysInMonth(month)).padStart(2, '0')}` : '';
  const categoryOptions = state.categories.map((item) => ({ value: item.id, label: `${item.emoji} ${item.name}` }));
  const cityOptions = [{ value: NO_VALUE, label: '未填城市' }, ...state.cities.map((item) => ({ value: item.id, label: item.name }))];
  const payerOptions = state.payers.map((item) => ({ value: item.id, label: item.name }));
  const tripOptions = [{ value: NO_VALUE, label: '未归入行程' }, ...sortTrips(state, today).map((item) => ({ value: item.id, label: item.name }))];

  const chipsHtml = activeChips.length > 0
    ? [
        '<div class="filter-chips" aria-label="当前筛选条件">',
        '<span class="filter-chips-label">当前筛选</span>',
        ...activeChips.map((chip) => {
          const next = { ...baseParams };
          delete next[chip.key];
          return `<a class="filter-chip" href="${esc(buildHash('/ledger', next))}" aria-label="移除筛选：${esc(chip.label)}"><span>${esc(chip.label)}</span><span class="filter-chip-x" aria-hidden="true">${icon('x', 'icon', 13)}</span></a>`;
        }),
        `<a class="filter-clear-all" href="${esc(clearHref)}">清除全部</a>`,
        '</div>',
      ].join('')
    : '';

  const filteredEntries = filterEntries(state, filters);
  const filteredCount = filteredEntries.length;
  const totalCents = sumCents(filteredEntries);
  const groups = groupEntriesByDate(filteredEntries, 'desc');

  const groupsHtml = groups.length === 0
    ? emptyState({
        iconName: 'search',
        title: '没有符合条件的流水',
        text: '换个关键词，或者把筛选条件放宽一点试试。',
        actionHtml: `<a class="btn btn-secondary btn-small" href="${esc(clearHref)}">清除筛选</a>`,
      })
    : groups.map((group) => {
        const showYear = month === 'all' || !group.date.startsWith(today.slice(0, 4));
        return [
          '<section class="day-group">',
          '<header class="day-head">',
          `<div class="day-date"><strong>${esc(formatDateCN(group.date, { year: showYear, weekday: true }))}</strong><span>${group.count} 笔</span></div>`,
          `<span class="day-total">${formatYuan(group.totalCents)}</span>`,
          '</header>',
          `<div class="card entries-card">${group.entries.map((entry) => entryRow(state, entry, { showTrip: true })).join('')}</div>`,
          '</section>',
        ].join('');
      }).join('');

  return [
    header,
    '<section class="card ledger-toolbar" aria-label="查找流水">',
    '<div class="ledger-month-row">',
    `<label class="select-wrap ledger-month-wrap"><span class="sr-only">按月份查看</span><span class="select-leading">${icon('calendar', 'icon', 19)}</span><select class="select ledger-month" data-nav-select aria-label="按月份查看">${monthOptions}</select></label>`,
    '</div>',
    '<form class="ledger-filter-form" data-form="ledger-filters" novalidate>',
    `<input type="hidden" name="month" value="${esc(month)}">`,
    '<div class="search-box">',
    icon('search', 'icon search-icon', 19),
    `<input class="input search-input" type="search" name="keyword" value="${esc(filters.keyword)}" placeholder="搜索备注、用途、城市…" aria-label="搜索流水" autocomplete="off">`,
    '<button class="btn btn-secondary search-btn" type="submit">搜索</button>',
    '</div>',
    `<details class="filter-details"${activeAdvanced.length > 0 ? ' open' : ''}>`,
    '<summary class="filter-summary">',
    `<span class="filter-summary-main">${icon('sliders', 'icon', 19)}更多筛选${activeAdvanced.length > 0 ? `<span class="filter-count">${activeAdvanced.length}</span>` : ''}</span>`,
    `<span class="filter-summary-hint">用途 · 城市 · 付款人 · 行程 · 日期</span>`,
    icon('chevron-down', 'icon filter-chevron', 18),
    '</summary>',
    '<div class="filter-grid">',
    '<label class="field"><span class="field-label">用途</span>',
    `<span class="select-wrap"><select class="select" name="categoryId">${optionsHtml(categoryOptions, filters.categoryId, '不限用途')}</select></span></label>`,
    '<label class="field"><span class="field-label">城市</span>',
    `<span class="select-wrap"><select class="select" name="cityId">${optionsHtml(cityOptions, filters.cityId, '不限城市')}</select></span></label>`,
    '<label class="field"><span class="field-label">付款人</span>',
    `<span class="select-wrap"><select class="select" name="payerId">${optionsHtml(payerOptions, filters.payerId, '不限付款人')}</select></span></label>`,
    '<label class="field"><span class="field-label">行程</span>',
    `<span class="select-wrap"><select class="select" name="tripId">${optionsHtml(tripOptions, filters.tripId, '不限行程')}</select></span></label>`,
    '<label class="field filter-date-field"><span class="field-label">日期</span>',
    `<input class="input" type="date" name="date" value="${esc(filters.date)}"${dateMin ? ` min="${esc(dateMin)}" max="${esc(dateMax)}"` : ''}></label>`,
    '</div>',
    '<div class="filter-actions">',
    `<a class="btn btn-ghost" href="${esc(clearHref)}">${icon('refresh', 'icon', 18)}重置</a>`,
    `<button class="btn btn-primary" type="submit">${icon('check', 'icon', 18)}应用筛选</button>`,
    '</div>',
    '</details>',
    '</form>',
    chipsHtml,
    '</section>',
    '<div class="ledger-summary" aria-live="polite">',
    `<p>共 <strong>${filteredCount}</strong> 笔</p>`,
    `<p>合计 <strong>${formatYuan(totalCents)}</strong></p>`,
    '</div>',
    `<div class="ledger-groups">${groupsHtml}</div>`,
    bottomNav('ledger'),
    '</div>',
  ].join('');
}
