import { formatPercent, formatYuan, toYuanInput } from '../../core/money.js';
import {
  formatDateCN,
  formatDateRangeCN,
  getTripStatus,
} from '../../core/dates.js';
import {
  getDefaultTripColorId,
  getTripColor,
  getTripSummary,
  groupEntriesByDate,
  sortTrips,
  TRIP_COLORS,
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
  const colorId = trip && getTripColor(trip.colorId) ? trip.colorId : getDefaultTripColorId(state);
  const cityId = trip && state.cities.some((city) => city.id === trip.cityId) ? trip.cityId : '';
  const cityOptions = state.cities.map((city) =>
    `<option value="${esc(city.id)}"${city.id === cityId ? ' selected' : ''}>${esc(city.name)}</option>`,
  ).join('');
  const colorOptions = TRIP_COLORS.map((color) =>
    [
      `<label class="trip-color-option trip-tone-${color.id}">`,
      `<input class="trip-color-input" type="radio" name="colorId" value="${color.id}"${color.id === colorId ? ' checked' : ''}>`,
      `<span class="trip-color-swatch" aria-hidden="true">${icon('check', 'icon', 15)}</span>`,
      `<span class="trip-color-name">${esc(color.name)}</span>`,
      '</label>',
    ].join(''),
  ).join('');

  return [
    '<div class="page page-trip-form">',
    subpageBar(title, { backHref }),
    '<p class="page-lead">' + (isEdit
      ? '修改行程信息后，已关联的流水仍会留在这本行程账里。'
      : '先定下时间、相聚城市和颜色，旅途中记的每一笔都可以归到这里。') + '</p>',
    `<form class="trip-form" data-form="trip" data-mode="${isEdit ? 'edit' : 'new'}"${isEdit ? ` data-trip-id="${esc(trip.id)}"` : ''} novalidate autocomplete="off" data-dirty-form>`,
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
    '<label class="field" for="trip-city">',
    '<span class="field-label">相聚城市 <span class="optional">可选 · 用于时间线统计</span></span>',
    `<span class="select-wrap"><select id="trip-city" class="select" name="cityId"><option value="">不标记城市</option>${cityOptions}</select></span>`,
    '<span class="field-error" data-error-for="cityId" hidden></span>',
    '<span class="field-hint">选上后，这段行程会计入「相处时间线」的城市统计；不选则归入「未标记城市」。记账流水里的城市仍单独记录。</span>',
    '</label>',
    '<fieldset class="trip-color-field">',
    '<legend class="field-label">日历颜色 <span class="optional">用于相聚日历</span></legend>',
    `<div class="trip-color-options" role="radiogroup" aria-label="选择日历颜色">${colorOptions}</div>`,
    '<span class="field-error" data-error-for="colorId" hidden></span>',
    '<p class="field-hint">有行程的日子会在「相聚日历」里用这个颜色圈出来；同一天有两段行程时，两种颜色都会出现。</p>',
    '</fieldset>',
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

function compositionCard(trip, groups, { title, kicker, iconName, filterKey }) {
  const rows = groups.map((group, index) => {
    const percent = Math.min(100, Math.max(0, Number(group.percent) || 0));
    const href = buildHash('/ledger', { month: 'all', tripId: trip.id, [filterKey]: group.key });
    const emoji = filterKey === 'categoryId' && group.emoji
      ? `<span aria-hidden="true">${esc(group.emoji)}</span>`
      : '';
    return [
      `<a class="trip-bar-row tone-${index % 6}" href="${esc(href)}">`,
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
  const color = getTripColor(trip.colorId) || TRIP_COLORS[0];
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
  const tripCity = state.cities.find((city) => city.id === trip.cityId) || null;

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
      compositionCard(trip, summary.cityGroups, {
        title: '城市分布',
        kicker: '走了哪些地方',
        iconName: 'pin',
        filterKey: 'cityId',
      }),
      compositionCard(trip, summary.categoryGroups, {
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
    '<section class="trip-hero">',
    '<span class="trip-hero-stamp" aria-hidden="true">途</span>',
    '<div class="trip-hero-top">',
    statusBadge(status),
    `<span class="trip-color-chip trip-tone-${color.id}"><span class="trip-color-chip-dot" aria-hidden="true"></span>${esc(color.name)}色</span>`,
    `<span class="trip-hero-span">${summary.days} 天的行程</span>`,
    '</div>',
    `<h2 class="trip-hero-name">${esc(trip.name)}</h2>`,
    `<p class="trip-hero-dates">${icon('calendar', 'icon', 18)}${esc(formatDateRangeCN(trip.startDate, trip.endDate))}</p>`,
    `<p class="trip-hero-city">${icon('pin', 'icon', 18)}<span>${tripCity ? `相聚在${esc(tripCity.name)}` : '还没标记相聚城市'}</span>${tripCity ? '' : `<a href="${esc(editHref)}">去补上</a>`}</p>`,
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
    content,
    '<div class="trip-danger-zone">',
    `<button type="button" class="btn btn-danger-soft btn-full" data-action="delete-trip" data-id="${esc(trip.id)}">${icon('trash', 'icon', 18)}删除这次行程</button>`,
    `<p class="field-hint">删除行程后，${summary.count > 0 ? `关联的 ${summary.count} 笔流水会保留并回到普通账本` : '流水不会受影响'}。</p>`,
    '</div>',
    '</div>',
  ].join('');
}
