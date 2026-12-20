/** 页面共用的 HTML 片段（都返回字符串，由调用方转义用户文本）。 */

import { formatYuan, formatPercent } from '../core/money.js';
import {
  formatDateCN,
  formatMonthCN,
  getTripStatus,
  shiftMonth,
} from '../core/dates.js';
import {
  getCityColor,
  getTripItinerarySummary,
  getTripSummary,
} from '../core/model.js';
import { buildHash } from './router.js';
import { esc } from './dom.js';
import { icon } from './icons.js';
import { payerAvatarHtml } from './payer-avatar.js';

export const TRIP_STATUS_LABEL = {
  ongoing: '进行中',
  upcoming: '即将开始',
  ended: '已结束',
};

export function monthSwitcher(month, { path, params = {}, currentMonth }) {
  const base = { ...params };
  delete base.date;
  const prev = buildHash(path, { ...base, month: shiftMonth(month, -1) });
  const next = buildHash(path, { ...base, month: shiftMonth(month, 1) });
  const back = buildHash(path, { ...base, month: currentMonth });
  return [
    '<nav class="month-switcher" aria-label="切换月份">',
    `<a class="month-arrow" href="${esc(prev)}" aria-label="上个月">${icon('chevron-left')}</a>`,
    '<div class="month-current">',
    `<strong>${esc(formatMonthCN(month))}</strong>`,
    month !== currentMonth ? `<a class="month-reset" href="${esc(back)}">回到本月</a>` : '',
    '</div>',
    `<a class="month-arrow" href="${esc(next)}" aria-label="下个月">${icon('chevron-right')}</a>`,
    '</nav>',
  ].join('');
}

export function budgetCaption(status) {
  if (status.state === 'reached') {
    return status.overCents > 0
      ? `已超出预算 ${formatYuan(status.overCents)}`
      : '预算刚好用完';
  }
  if (status.state === 'near') {
    return `已用 ${formatPercent(status.percent)}，还剩 ${formatYuan(status.remainingCents)}`;
  }
  return `已用 ${formatPercent(status.percent)}，还剩 ${formatYuan(status.remainingCents)}`;
}

export function budgetProgress(status, { label = '预算', showCaption = true } = {}) {
  const width = Math.min(100, Math.max(0, status.clampedPercent));
  const now = Math.min(100, Math.max(0, Math.round(status.percent)));
  return [
    `<div class="budget-progress is-${esc(status.state)}">`,
    `<div class="budget-track" role="progressbar" aria-label="${esc(label)}使用进度" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${now}" aria-valuetext="${esc(budgetCaption(status))}">`,
    `<span class="budget-fill" style="width:${width.toFixed(2)}%"></span>`,
    '</div>',
    showCaption
      ? `<div class="budget-caption"><span>${esc(budgetCaption(status))}</span></div>`
      : '',
    '</div>',
  ].join('');
}

export function statusBadge(status) {
  return `<span class="status-badge status-${esc(status)}"><span class="status-dot"></span>${esc(TRIP_STATUS_LABEL[status] || status)}</span>`;
}

export function tripCard(state, trip, { today = '' } = {}) {
  const status = getTripStatus(trip, today || undefined);
  const summary = getTripSummary(state, trip);
  const href = buildHash(`/trips/${encodeURIComponent(trip.id)}`);
  const cityIds = getTripItinerarySummary(trip).cityIds;
  const shownCities = cityIds.slice(0, 3);
  const cityChips = shownCities.map((cityId) => {
    const city = state.cities.find((item) => item.id === cityId);
    const color = getCityColor(state, cityId);
    return `<span class="trip-city-chip"><i style="background:${color.value}" aria-hidden="true"></i>${esc(city?.name || '未知城市')}</span>`;
  }).join('');
  const moreCities = cityIds.length > shownCities.length
    ? `<span class="trip-city-chip is-more">+${cityIds.length - shownCities.length}</span>`
    : '';
  const cityLine = cityIds.length > 0
    ? `<div class="trip-card-cities" aria-label="行程城市">${cityChips}${moreCities}</div>`
    : '';
  return [
    `<a class="trip-card trip-${esc(status)}" href="${esc(href)}">`,
    '<div class="trip-card-top">',
    statusBadge(status),
    `<span class="trip-days">${esc(formatDateCN(trip.startDate, { year: false }))} – ${esc(formatDateCN(trip.endDate, { year: false }))} · ${summary.days} 天</span>`,
    '</div>',
    `<h3 class="trip-name">${esc(trip.name)}</h3>`,
    cityLine,
    '<div class="trip-numbers">',
    `<div class="trip-total-block"><span class="trip-total-label">已花费</span><strong class="trip-total">${formatYuan(summary.totalCents)}</strong></div>`,
    `<span class="trip-count">${summary.count} 笔</span>`,
    '</div>',
    summary.budgetStatus
      ? `<div class="trip-budget">${budgetProgress(summary.budgetStatus, { label: `${trip.name}预算` })}</div>`
      : `<div class="trip-no-budget"><span>未设预算</span><span>日均 ${formatYuan(summary.dailyAverageCents)}</span></div>`,
    '</a>',
  ].join('');
}

/**
 * 流水行。所有上下文（首页最近流水、明细、行程按天）共用。
 * opts: showDate, showTrip, outside
 */
export function entryRow(state, entry, opts = {}) {
  const { showDate = false, showTrip = true, outside = false } = opts;
  const category = state.categories.find((item) => item.id === entry.categoryId);
  const categoryName = category?.name || '未知用途';
  const city = entry.cityId
    ? state.cities.find((item) => item.id === entry.cityId)?.name || '未知城市'
    : '未填城市';
  const payerRecord = state.payers.find((item) => item.id === entry.payerId);
  const payer = payerRecord?.name || '未知付款人';
  const trip = entry.tripId
    ? state.trips.find((item) => item.id === entry.tripId)?.name || '未知行程'
    : null;
  const cityColor = entry.cityId ? getCityColor(state, entry.cityId) : null;
  const meta = [];
  if (showDate) meta.push(`<span>${esc(formatDateCN(entry.date, { weekday: true }))}</span>`);
  meta.push(`<span class="entry-city">${cityColor ? `<i class="entry-city-dot" style="background:${cityColor.value}" aria-hidden="true"></i>` : ''}${esc(city)}</span>`);
  meta.push(`<span class="entry-payer">${payerAvatarHtml(payerRecord, { size: 'xs' })}<span>${esc(payer)}</span></span>`);
  if (showTrip && trip) meta.push(`<span>${esc(trip)}</span>`);
  const href = buildHash(`/edit/${encodeURIComponent(entry.id)}`);
  const label = `${categoryName} ${formatYuan(entry.amountCents)}，${formatDateCN(entry.date)}，${city}，${payer}${entry.note ? `，${entry.note}` : ''}`;
  return [
    `<a class="entry-row" href="${esc(href)}" data-entry-id="${esc(entry.id)}" aria-label="${esc(label)}">`,
    `<span class="entry-emoji" aria-hidden="true">${esc(category?.emoji || '🏷️')}</span>`,
    '<span class="entry-main">',
    '<span class="entry-title-row">',
    `<span class="entry-title">${esc(categoryName)}</span>`,
    entry.note ? `<span class="entry-note">${esc(entry.note)}</span>` : '',
    '</span>',
    '<span class="entry-meta">',
    meta.join('<span class="meta-dot" aria-hidden="true">·</span>'),
    outside ? '<span class="entry-flag">行程日期外</span>' : '',
    '</span>',
    '</span>',
    `<span class="entry-amount">${formatYuan(entry.amountCents)}</span>`,
    '</a>',
  ].join('');
}

export function sectionHead(title, actionHtml = '') {
  return [
    '<div class="section-head">',
    `<h2 class="section-title">${esc(title)}</h2>`,
    actionHtml ? `<div class="section-action">${actionHtml}</div>` : '',
    '</div>',
  ].join('');
}

export function textLink(href, label) {
  return `<a class="text-link" href="${esc(href)}">${esc(label)}${icon('chevron-right', 'icon text-link-icon', 16)}</a>`;
}

export function emptyState({ iconName = 'sparkle', title, text = '', actionHtml = '', compact = false }) {
  return [
    `<div class="empty-state${compact ? ' is-compact' : ''}">`,
    `<div class="empty-icon">${icon(iconName, 'icon', compact ? 22 : 28)}</div>`,
    `<p class="empty-title">${esc(title)}</p>`,
    text ? `<p class="empty-text">${esc(text)}</p>` : '',
    actionHtml ? `<div class="empty-action">${actionHtml}</div>` : '',
    '</div>',
  ].join('');
}

export function subpageBar(title, { backHref, rightHtml = '' } = {}) {
  return [
    '<header class="subpage-bar">',
    `<a class="icon-btn" href="${esc(backHref || '#/home')}" aria-label="返回">${icon('arrow-left')}</a>`,
    `<h1>${esc(title)}</h1>`,
    `<div class="subpage-right">${rightHtml}</div>`,
    '</header>',
  ].join('');
}

export function bottomNav(active) {
  const tabs = [
    { key: 'home', label: '首页', icon: 'home', href: buildHash('/home') },
    { key: 'ledger', label: '明细', icon: 'receipt', href: buildHash('/ledger') },
    { key: 'add', label: '记一笔', icon: 'plus', href: buildHash('/add'), center: true },
    { key: 'stats', label: '统计', icon: 'chart', href: buildHash('/stats') },
    { key: 'me', label: '我的', icon: 'user', href: buildHash('/me') },
  ];
  const items = tabs.map((tab) => {
    if (tab.center) {
      return [
        `<a class="nav-item nav-add" href="${esc(tab.href)}" aria-label="${esc(tab.label)}">`,
        `<span class="nav-add-circle">${icon(tab.icon, 'icon', 26)}</span>`,
        `<span class="nav-label">${esc(tab.label)}</span>`,
        '</a>',
      ].join('');
    }
    const current = active === tab.key ? ' aria-current="page"' : '';
    return [
      `<a class="nav-item${active === tab.key ? ' is-active' : ''}" href="${esc(tab.href)}"${current}>`,
      `<span class="nav-icon">${icon(tab.icon, 'icon', 23)}</span>`,
      `<span class="nav-label">${esc(tab.label)}</span>`,
      '</a>',
    ].join('');
  });
  return `<nav class="bottom-nav" aria-label="主导航"><div class="bottom-nav-inner">${items.join('')}</div></nav>`;
}
