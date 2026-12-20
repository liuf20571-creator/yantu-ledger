import { formatPercent, formatYuan, toYuanInput } from '../../core/money.js';
import {
  addDaysKey,
  formatDateCN,
  formatDateRangeCN,
  getTripStatus,
  isDateKey,
} from '../../core/dates.js';
import {
  getCityColor,
  getDefaultTripColorId,
  getTripItinerarySummary,
  getTripSummary,
  groupEntriesByDate,
  sortTrips,
} from '../../core/model.js';
import { buildHash } from '../router.js';
import { esc } from '../dom.js';
import { icon } from '../icons.js';
import {
  budgetProgress,
  emptyState,
  entryRow,
  sectionHead,
  statusBadge,
  subpageBar,
  textLink,
  tripCard,
} from '../components.js';

/** 行程编辑页的逐日城市安排。日期改变时由 App 用同一函数重绘。 */
export function itineraryEditorHtml(state, { startDate, endDate, itinerary = [] }) {
  if (!isDateKey(startDate) || !isDateKey(endDate) || endDate < startDate) {
    return '<div class="itinerary-empty" data-itinerary-editor><p class="field-hint">先选择合法的开始和结束日期，再安排每天所在的城市。</p></div>';
  }
  const picked = new Map((itinerary || []).map((day) => [day.date, day.cityId]));
  const rows = [];
  let date = startDate;
  while (date <= endDate) {
    const selected = picked.get(date) || '';
    const city = state.cities.find((item) => item.id === selected) || null;
    const color = city ? getCityColor(state, city.id) : null;
    const options = state.cities.map((item) => {
      const itemColor = getCityColor(state, item.id);
      return `<option value="${esc(item.id)}"${item.id === selected ? ' selected' : ''}>${esc(item.name)} · ${esc(itemColor?.name || '')}色</option>`;
    }).join('');
    rows.push([
      `<div class="itinerary-row${city ? ' has-city' : ''}" data-itinerary-row data-date="${esc(date)}">`,
      `<label class="itinerary-date" for="itinerary-${esc(date)}"><span>${esc(formatDateCN(date, { weekday: true }))}</span></label>`,
      '<span class="itinerary-select-wrap">',
      `<span class="itinerary-color-dot" data-itinerary-dot style="background:${color ? color.value : '#d8cfc0'}" aria-hidden="true"></span>`,
      `<select id="itinerary-${esc(date)}" class="select itinerary-select" data-itinerary-date="${esc(date)}" aria-label="${esc(formatDateCN(date, { weekday: true }))}所在城市">`,
      `<option value="">暂不安排</option>${options}`,
      '</select>',
      '</span>',
      '</div>',
    ].join(''));
    date = addDaysKey(date, 1);
  }
  return `<div class="itinerary-editor" data-itinerary-editor>${rows.join('')}</div>`;
}

export function renderTrips({ state, today }) {
  const trips = sortTrips(state, today);
  const bar = subpageBar('行程账本', {
    backHref: '#/home',
    rightHtml: `<a class="icon-btn icon-btn-accent" href="#/trips/new" aria-label="新建行程">${icon('plus', 'icon', 22)}</a>`,
  });
  const togetherLink = [
    '<a class="trip-together-link" href="#/together">',
    `<span class="trip-together-icon" aria-hidden="true">${icon('heart', 'icon', 22)}</span>`,
    '<span class="trip-together-copy"><strong>在相聚日历里查看</strong><small>圈出有行程的日子，数一数在一起的时间</small></span>',
    icon('chevron-right', 'icon trip-together-arrow', 18),
    '</a>',
  ].join('');
  if (trips.length === 0) {
    return [
      '<div class="page page-trips">',
      bar,
      togetherLink,
      emptyState({
        iconName: 'suitcase',
        title: '还没有行程账本',
        text: '把一次出发到回来之间的花费收进同一本小账。下一次旅行、出差或周末短途，都可以从这里开始。',
        actionHtml: `<a class="btn btn-primary" href="#/trips/new">${icon('plus', 'icon', 19)}新建第一段行程</a>`,
      }),
      '</div>',
    ].join('');
  }
  return [
    '<div class="page page-trips">',
    bar,
    '<p class="page-lead">出行的花费，按行程单独成册。关联的流水会自动汇总到这里。</p>',
    togetherLink,
    `<div class="trips-list">${trips.map((trip) => tripCard(state, trip, { today })).join('')}</div>`,
    '<p class="page-footnote">删除行程只会解除流水的关联，不会删除账本里的任何一笔支出。</p>',
    '</div>',
  ].join('');
}

export function renderTripForm({ state, route, today }) {
  const isEdit = route.name === 'tripEdit';
  const trip = isEdit ? state.trips.find((item) => item.id === route.id) : null;
  const backHref = isEdit ? (trip ? buildHash(`/trips/${encodeURIComponent(trip.id)}`) : '#/trips') : '#/trips';
  const title = isEdit ? '编辑行程' : '新建行程';
  if (isEdit && !trip) {
    return [
      '<div class="page page-trip-form">',
      subpageBar(title, { backHref }),
      emptyState({
        iconName: 'suitcase',
        title: '这次行程没有找到',
        text: '它可能已经被删除，或者链接里的编号不正确。',
        actionHtml: `<a class="btn btn-primary btn-small" href="#/trips">回到行程</a>`,
      }),
      '</div>',
    ].join('');
  }
  const name = trip?.name || '';
  const startDate = trip?.startDate || today;
  const endDate = trip?.endDate || today;
  const budgetRaw = trip?.budgetCents ? toYuanInput(trip.budgetCents) : '';
  const itinerary = trip?.itinerary || [];
  const fallbackColor = trip?.colorId || getDefaultTripColorId(state);
  const allCities = state.cities.map((item) => `<option value="${esc(item.id)}">${esc(item.name)}</option>`).join('');

  return [
    '<div class="page page-trip-form">',
    subpageBar(title, { backHref }),
    '<p class="page-lead">' + (isEdit
      ? '修改行程信息后，已关联的流水仍会留在这本行程账里。'
      : '先定下时间，再按天安排所在城市。日历会用城市的颜色圈出这些日子。') + '</p>',
    `<form class="trip-form" data-form="trip" data-mode="${isEdit ? 'edit' : 'new'}"${isEdit ? ` data-trip-id="${esc(trip.id)}"` : ''} data-itinerary-start="${esc(startDate)}" data-itinerary-end="${esc(endDate)}" novalidate autocomplete="off" data-dirty-form>`,
    `<input type="hidden" name="colorId" value="${esc(fallbackColor)}">`,
    '<section class="card trip-form-card">',
    '<label class="field" for="trip-name">',
    '<span class="field-label">行程名称 <span class="required" aria-hidden="true">*</span></span>',
    `<input id="trip-name" class="input" type="text" name="name" maxlength="30" value="${esc(name)}" placeholder="例如：川西小环线 / 东京五日" autocomplete="off">`,
    '<span class="field-error" data-error-for="name" hidden></span>',
    '</label>',
    '<div class="form-grid-two">',
    '<label class="field" for="trip-start-date">',
    '<span class="field-label">出发日期 <span class="required" aria-hidden="true">*</span></span>',
    `<input id="trip-start-date" class="input" type="date" name="startDate" value="${esc(startDate)}" data-trip-start>`,
    '<span class="field-error" data-error-for="startDate" hidden></span>',
    '</label>',
    '<label class="field" for="trip-end-date">',
    '<span class="field-label">返程日期 <span class="required" aria-hidden="true">*</span></span>',
    `<input id="trip-end-date" class="input" type="date" name="endDate" value="${esc(endDate)}" min="${esc(startDate)}">`,
    '<span class="field-error" data-error-for="endDate" hidden></span>',
    '</label>',
    '</div>',
    '<p class="field-hint">日期包含首尾两天。开始日期之后的返程日期才可选，离开时记得把最后一天也记上。</p>',
    '<section class="trip-itinerary-field" aria-labelledby="trip-itinerary-title">',
    '<div class="trip-itinerary-head">',
    '<div><h2 id="trip-itinerary-title">每天在哪个城市 <span class="optional">可选</span></h2><p class="field-hint">可以只安排其中几天，也可以随时单日修改。日历用城市色，记账会自动带出当天的城市。</p></div>',
    '<div class="itinerary-quick-actions">',
    `<label class="itinerary-set-all"><span class="sr-only">把每一天都设为同一个城市</span><select class="chip chip-dashed itinerary-all-select" data-itinerary-all><option value="">全部设为…</option>${allCities}</select></label>`,
    '<button type="button" class="chip chip-dashed" data-action="itinerary-clear">全部清空</button>',
    '</div>',
    '</div>',
    itineraryEditorHtml(state, { startDate, endDate, itinerary }),
    '<span class="field-error" data-error-for="itinerary" hidden></span>',
    '<p class="field-hint">日期延长时，新增加的日子会沿用相邻最近一天的城市；城市颜色由「我的 → 城市管理」决定。</p>',
    '</section>',
    '<label class="field" for="trip-budget">',
    '<span class="field-label">行程预算 <span class="optional">可选</span></span>',
    '<span class="money-input-wrap"><span class="money-prefix" aria-hidden="true">¥</span>',
    `<input id="trip-budget" class="input" type="text" name="budget" inputmode="decimal" value="${esc(budgetRaw)}" placeholder="不设预算也可以" autocomplete="off"></span>`,
    '<span class="field-error" data-error-for="budgetCents" hidden></span>',
    '</label>',
    '<p class="field-hint">留空表示不为这次行程设预算。预算只用于提醒，不会阻止记账。</p>',
    '</section>',
    '<div class="form-actions">',
    `<a class="btn btn-ghost" href="${esc(backHref)}">取消</a>`,
    `<button type="submit" class="btn btn-primary">${icon('check', 'icon', 19)}${isEdit ? '保存修改' : '保存行程'}</button>`,
    '</div>',
    '</form>',
    '</div>',
  ].join('');
}

function compositionCard(state, trip, groups, { title, kicker, iconName, filterKey }) {
  const rows = groups.map((group, index) => {
    const percent = Math.min(100, Math.max(0, Number(group.percent) || 0));
    const href = buildHash('/ledger', { month: 'all', tripId: trip.id, [filterKey]: group.key });
    const emoji = filterKey === 'categoryId' && group.emoji
      ? `<span aria-hidden="true">${esc(group.emoji)}</span>`
      : '';
    const cityColor = filterKey === 'cityId' ? getCityColor(state, group.key) : null;
    return [
      `<a class="trip-bar-row ${cityColor ? `trip-tone-${cityColor.id}` : `tone-${index % 6}`}" href="${esc(href)}">`,
      '<span class="trip-bar-head">',
      `<span class="trip-bar-label">${emoji}${esc(group.label)}</span>`,
      `<span class="trip-bar-value">${formatYuan(group.totalCents)}<small>${esc(formatPercent(group.percent))}</small></span>`,
      '</span>',
      `<span class="trip-bar-track" aria-hidden="true"><span class="trip-bar-fill" style="width:${percent.toFixed(2)}%"></span></span>`,
      '</a>',
    ].join('');
  }).join('');
  return [
    '<section class="card trip-breakdown-card">',
    '<div class="card-heading">',
    `<div><p class="card-kicker">${esc(kicker)}</p><h2>${esc(title)}</h2></div>`,
    `<span class="card-heading-icon" aria-hidden="true">${icon(iconName, 'icon', 20)}</span>`,
    '</div>',
    `<div class="trip-bar-list">${rows}</div>`,
    '</section>',
  ].join('');
}

export function renderTripDetail({ state, route, today }) {
  const trip = state.trips.find((item) => item.id === route.id);
  const bar = subpageBar('行程详情', {
    backHref: '#/trips',
    rightHtml: trip
      ? `<a class="icon-btn" href="${esc(buildHash(`/trips/${encodeURIComponent(trip.id)}/edit`))}" aria-label="编辑行程">${icon('edit', 'icon', 21)}</a>`
      : '',
  });
  if (!trip) {
    return [
      '<div class="page page-trip-detail">',
      bar,
      emptyState({
        iconName: 'suitcase',
        title: '没有找到这次行程',
        text: '它可能已经被删除，或者链接里的编号不正确。',
        actionHtml: `<a class="btn btn-primary btn-small" href="#/trips">回到行程账本</a>`,
      }),
      '</div>',
    ].join('');
  }
  const status = getTripStatus(trip, today);
  const summary = getTripSummary(state, trip);
  const isInside = today >= trip.startDate && today <= trip.endDate;
  const defaultDate = isInside ? today : (today < trip.startDate ? trip.startDate : trip.endDate);
  const addHref = buildHash('/add', {
    date: defaultDate,
    tripId: trip.id,
    returnTo: `/trips/${trip.id}`,
  });
  const ledgerHref = buildHash('/ledger', { month: 'all', tripId: trip.id });
  const editHref = buildHash(`/trips/${encodeURIComponent(trip.id)}/edit`);
  const itinerary = getTripItinerarySummary(trip);
  const unassignedDays = Math.max(0, summary.days - itinerary.days.length);
  const itineraryRows = itinerary.segments.map((segment) => {
    const city = state.cities.find((item) => item.id === segment.cityId) || null;
    const color = city ? getCityColor(state, city.id) : null;
    const startLabel = segment.startDate.slice(5).replace('-', '/');
    const endLabel = segment.endDate.slice(5).replace('-', '/');
    const dateLabel = segment.startDate === segment.endDate ? startLabel : `${startLabel}–${endLabel}`;
    return [
      '<li class="trip-day-city-row is-segment">',
      `<span class="trip-day-city-date">${esc(dateLabel)}</span>`,
      '<span class="trip-day-city-value">',
      `<span class="itinerary-color-dot" style="background:${color ? color.value : '#d8cfc0'}" aria-hidden="true"></span>`,
      `<span>${esc(city?.name || '未知城市')}</span><small>${segment.days} 天</small>`,
      '</span>',
      '</li>',
    ].join('');
  }).join('');
  const cityCount = itinerary.cityIds.length;
  const heroCityText = cityCount === 0
    ? '还没安排行程城市'
    : cityCount === 1
      ? `相聚在${state.cities.find((city) => city.id === itinerary.cityIds[0])?.name || '未知城市'}`
      : `走过 ${cityCount} 座城市`;
  const heroColor = cityCount ? getCityColor(state, itinerary.cityIds[0]) : null;

  let content = '';
  if (summary.count === 0) {
    content = [
      '<section class="trip-empty card">',
      emptyState({
        iconName: 'receipt',
        title: '这次行程还没有支出',
        text: '可以在旅途中随手记一笔，或者把账本里已有的流水归到这次行程。',
        actionHtml: `<a class="btn btn-primary btn-small" href="${esc(addHref)}">${icon('plus', 'icon', 18)}记下第一笔</a>`,
      }),
      '</section>',
    ].join('');
  } else {
    const dayGroups = groupEntriesByDate(summary.entries, 'asc');
    const daysHtml = dayGroups.map((group) => [
      '<section class="day-group">',
      '<header class="day-head">',
      `<div class="day-date"><strong>${esc(formatDateCN(group.date, { weekday: true }))}</strong><span>${group.count} 笔</span></div>`,
      `<span class="day-total">${formatYuan(group.totalCents)}</span>`,
      '</header>',
      `<div class="card entries-card">${group.entries.map((entry) => entryRow(state, entry, {
        showTrip: false,
        outside: entry.date < trip.startDate || entry.date > trip.endDate,
      })).join('')}</div>`,
      '</section>',
    ].join('')).join('');
    content = [
      '<div class="trip-composition-grid">',
      compositionCard(state, trip, summary.cityGroups, {
        title: '城市分布',
        kicker: '走了哪些地方',
        iconName: 'pin',
        filterKey: 'cityId',
      }),
      compositionCard(state, trip, summary.categoryGroups, {
        title: '用途构成',
        kicker: '钱花在哪里',
        iconName: 'tag',
        filterKey: 'categoryId',
      }),
      '</div>',
      '<section class="trip-journal" aria-labelledby="trip-journal-title">',
      `<div class="section-head"><h2 class="section-title" id="trip-journal-title">按天流水</h2><div class="section-action">${textLink(ledgerHref, '在明细中查看')}</div></div>`,
      `<div class="trip-day-groups">${daysHtml}</div>`,
      '</section>',
    ].join('');
  }

  return [
    '<div class="page page-trip-detail">',
    bar,
    `<section class="trip-hero${heroColor ? ` trip-hero-city-toned trip-tone-${heroColor.id}` : ''}">`,
    '<span class="trip-hero-stamp" aria-hidden="true">途</span>',
    '<div class="trip-hero-top">',
    statusBadge(status),
    `<span class="trip-hero-span">${summary.days} 天的行程</span>`,
    '</div>',
    `<h2 class="trip-hero-name">${esc(trip.name)}</h2>`,
    `<p class="trip-hero-dates">${icon('calendar', 'icon', 18)}${esc(formatDateRangeCN(trip.startDate, trip.endDate))}</p>`,
    `<p class="trip-hero-city">${icon('pin', 'icon', 18)}<span>${esc(heroCityText)}</span>${cityCount === 0 ? `<a href="${esc(editHref)}">去安排</a>` : ''}</p>`,
    '<div class="trip-hero-total">',
    '<div><span class="trip-hero-total-label">已花费</span>',
    `<strong class="trip-hero-amount">${formatYuan(summary.totalCents)}</strong></div>`,
    '<div class="trip-hero-meta">',
    `<span>${summary.count} 笔</span>`,
    `<span>日均 ${formatYuan(summary.dailyAverageCents)}</span>`,
    summary.cityCount > 0 ? `<span>${summary.cityCount} 个城市</span>` : '',
    '</div>',
    '</div>',
    summary.budgetStatus
      ? `<div class="trip-hero-budget"><div class="trip-budget-head"><span>行程预算 ${formatYuan(trip.budgetCents)}</span><span>已用 ${esc(formatPercent(summary.budgetStatus.percent))}</span></div>${budgetProgress(summary.budgetStatus, { label: `${trip.name}预算` })}</div>`
      : '<p class="trip-hero-nobudget">还没有为这次行程设置预算。</p>',
    summary.outsideCount > 0
      ? `<p class="trip-outside-note">${icon('info', 'icon', 16)}有 ${summary.outsideCount} 笔关联流水的日期在行程之外，仍计入本次行程。</p>`
      : '',
    '<div class="trip-hero-actions">',
    `<a class="btn btn-light btn-block" href="${esc(addHref)}">${icon('plus', 'icon', 19)}记一笔到行程</a>`,
    '</div>',
    '</section>',
    '<section class="card trip-itinerary-summary" aria-labelledby="trip-itinerary-summary-title">',
    '<div class="card-heading"><div><p class="card-kicker">一路走过的城市</p><h2 id="trip-itinerary-summary-title">每天的城市安排</h2></div>',
    `<a class="itinerary-edit-link" href="${esc(editHref)}">${icon('edit', 'icon', 15)}调整安排</a></div>`,
    itinerary.segments.length > 0
      ? `<ul class="trip-day-city-list">${itineraryRows}</ul>${unassignedDays > 0 ? `<p class="trip-itinerary-unassigned">另有 ${unassignedDays} 天未安排城市，日历会沿用旧行程色兜底。</p>` : ''}`
      : '<p class="trip-itinerary-empty">还没有安排每天所在的城市，可以点「调整安排」逐日选择。</p>',
    '<p class="field-hint">颜色来自城市管理；修改城市颜色后，日历、行程与统计会一起更新。</p>',
    '</section>',
    content,
    '<div class="trip-danger-zone">',
    `<button type="button" class="btn btn-danger-soft btn-full" data-action="delete-trip" data-id="${esc(trip.id)}">${icon('trash', 'icon', 18)}删除这次行程</button>`,
    `<p class="field-hint">删除行程后，${summary.count > 0 ? `关联的 ${summary.count} 笔流水会保留并回到普通账本` : '流水不会受影响'}。</p>`,
    '</div>',
    '</div>',
  ].join('');
}
