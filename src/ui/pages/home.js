import { formatPercent, formatYuan } from '../../core/money.js';
import { formatDateCN, isMonthKey } from '../../core/dates.js';
import {
  getCityColor,
  getCategoryBudgetStatuses,
  getEntriesForMonth,
  getMonthlyBudgetStatus,
  groupEntries,
  sortEntriesDesc,
  sortTrips,
  sumCents,
} from '../../core/model.js';
import { getMonthRange, getTogetherStats } from '../../core/together.js';
import { buildHash } from '../router.js';
import { esc } from '../dom.js';
import { icon } from '../icons.js';
import {
  bottomNav,
  budgetCaption,
  budgetProgress,
  entryRow,
  emptyState,
  monthSwitcher,
  sectionHead,
  textLink,
  tripCard,
} from '../components.js';

function budgetStateLabel(status) {
  if (status.state === 'reached') return status.overCents > 0 ? '已超支' : '已达预算';
  if (status.state === 'near') return '接近预算';
  return '节奏不错';
}

function cityFootprints(state, monthEntries, month) {
  const groups = groupEntries(state, monthEntries, 'city').slice(0, 3);
  const statsHref = buildHash('/stats', { month, dim: 'city' });
  const rows = groups
    .map((group) => {
      const cityColor = getCityColor(state, group.key);
      return [
      `<a class="city-row" href="${esc(statsHref)}">`,
      `<span class="city-medallion" aria-hidden="true"${cityColor ? ` style="background:${cityColor.soft};color:${cityColor.value}"` : ''}>${icon('pin', 'icon', 19)}</span>`,
      '<span class="city-info">',
      `<span class="city-name">${esc(group.label)}</span>`,
      `<span class="city-sub">${group.count} 笔 · 占比 ${esc(formatPercent(group.percent))}</span>`,
      '</span>',
      `<span class="city-amount">${formatYuan(group.totalCents)}</span>`,
      icon('chevron-right', 'icon row-chevron', 18),
      '</a>',
    ].join('');
    })
    .join('');
  return [
    '<section class="home-section" aria-labelledby="home-cities-title">',
    '<div class="section-head"><h2 class="section-title" id="home-cities-title">城市足迹</h2>',
    `<div class="section-action">${textLink(statsHref, '城市统计')}</div></div>`,
    groups.length > 0
      ? `<div class="card city-list">${rows}</div>`
      : '<div class="card soft-empty"><span class="soft-empty-icon">' + icon('pin', 'icon', 20) + '</span><span>这个月还没留下城市足迹，记一笔就有了。</span></div>',
    '</section>',
  ].join('');
}

export function renderHome({ state, params, today }) {
  const currentMonth = today.slice(0, 7);
  const month = isMonthKey(params.month) ? params.month : currentMonth;
  const monthEntries = getEntriesForMonth(state.entries, month);
  const totalCents = sumCents(monthEntries);
  const count = monthEntries.length;
  const cityCount = new Set(monthEntries.map((entry) => entry.cityId).filter(Boolean)).size;
  const addHref = buildHash('/add', { date: month === currentMonth ? today : `${month}-01` });
  const recent = sortEntriesDesc(state.entries).slice(0, 5);
  const monthlyBudget = getMonthlyBudgetStatus(state, month);
  const severity = { reached: 0, near: 1 };
  const alerts = getCategoryBudgetStatuses(state, month)
    .filter((item) => item.status.state !== 'normal')
    .sort((a, b) => severity[a.status.state] - severity[b.status.state]);
  const trips = sortTrips(state, today).slice(0, 2);
  const togetherMonth = getMonthRange(month);
  const togetherStats = getTogetherStats(state, {
    from: togetherMonth.from,
    to: togetherMonth.to,
    today,
  });
  const togetherParts = [];
  if (togetherStats.occurred && togetherStats.occurred.togetherDays > 0) {
    togetherParts.push(`在一起 ${togetherStats.occurred.togetherDays} 天`);
  }
  if (togetherStats.planned && togetherStats.planned.plannedTogetherDays > 0) {
    togetherParts.push(`计划在一起 ${togetherStats.planned.plannedTogetherDays} 天`);
  }
  const togetherSummary = togetherParts.length
    ? togetherParts.join(' · ')
    : '这个月还没有行程，点进去看看';

  const alertHtml = alerts.length > 0
    ? [
        '<div class="budget-alerts">',
        `<p class="budget-alerts-title">${icon('alert', 'icon', 17)}用途预算提醒</p>`,
        ...alerts.map(({ category, status }) => [
          `<a class="budget-alert is-${status.state}" href="${esc(buildHash('/ledger', { month, categoryId: category.id }))}">`,
          `<span class="budget-alert-name"><span aria-hidden="true">${esc(category.emoji)}</span>${esc(category.name)}</span>`,
          `<span class="budget-alert-copy">${esc(budgetCaption(status))}</span>`,
          icon('chevron-right', 'icon row-chevron', 17),
          '</a>',
        ].join('')),
        '</div>',
      ].join('')
    : '';

  const budgetHtml = monthlyBudget
    ? [
        '<section class="card budget-card" aria-label="本月预算">',
        '<div class="budget-card-head">',
        '<div>',
        '<p class="card-eyebrow">本月预算</p>',
        `<p class="budget-numbers"><strong>${formatYuan(monthlyBudget.usedCents)}</strong><span>/ ${formatYuan(monthlyBudget.budgetCents)}</span></p>`,
        '</div>',
        `<span class="budget-state-pill is-${monthlyBudget.state}">${esc(budgetStateLabel(monthlyBudget))}</span>`,
        '</div>',
        budgetProgress(monthlyBudget, { label: '月度总预算' }),
        alertHtml,
        '</section>',
      ].join('')
    : [
        '<section class="card budget-card budget-card-unset" aria-label="本月预算">',
        '<div class="budget-unset">',
        `<span class="budget-unset-icon" aria-hidden="true">${icon('wallet', 'icon', 22)}</span>`,
        '<div class="budget-unset-copy"><h2>给这个月设个预算</h2><p>不用很精确，先给花钱一个温柔的边界。</p></div>',
        '<a class="btn btn-secondary btn-small" href="#/budget">去设置</a>',
        '</div>',
        alertHtml,
        '</section>',
      ].join('');

  const tripsHtml = trips.length > 0
    ? `<div class="trip-scroll">${trips.map((trip) => tripCard(state, trip, { today })).join('')}</div>`
    : '<div class="card soft-empty"><span class="soft-empty-icon">' + icon('suitcase', 'icon', 20) + '</span><span>还没有行程账本，为下一次出发建一本吧。</span><a class="text-link" href="#/trips/new">新建行程</a></div>';

  const togetherHtml = [
    `<a class="home-together" href="${esc(buildHash('/together', { month }))}" data-home-together>`,
    `<span class="home-together-icon" aria-hidden="true">${icon('heart', 'icon', 23)}</span>`,
    '<span class="home-together-copy">',
    '<span class="home-together-eyebrow">我们的日历</span>',
    '<strong class="home-together-title">在一起的日子</strong>',
    `<span class="home-together-summary">${esc(togetherSummary)}</span>`,
    '</span>',
    `<span class="home-together-arrow" aria-hidden="true">${icon('chevron-right', 'icon', 20)}</span>`,
    '</a>',
  ].join('');

  const recentHtml = recent.length > 0
    ? `<div class="card entries-card">${recent.map((entry) => entryRow(state, entry, { showDate: true })).join('')}</div>`
    : emptyState({
        iconName: 'receipt',
        title: '还没有流水',
        text: '从今天的第一笔开始，把日子记成一本小账。',
        actionHtml: `<a class="btn btn-primary btn-small" href="${esc(addHref)}">${icon('plus', 'icon', 18)}记下第一笔</a>`,
      });

  return [
    '<div class="page page-home">',
    '<header class="home-header">',
    '<div class="brand-lockup">',
    '<div class="brand-seal" aria-hidden="true">途</div>',
    '<div class="brand-copy">',
    `<p class="eyebrow">${esc(formatDateCN(today, { weekday: true }))}</p>`,
    '<h1 class="home-title">沿途记账</h1>',
    '</div>',
    '</div>',
    `<a class="icon-btn home-me" href="#/me" aria-label="打开我的">${icon('user', 'icon', 22)}</a>`,
    '</header>',
    `<p class="home-tagline">把每一笔，记成旅途的标点。</p>`,
    monthSwitcher(month, { path: '/home', currentMonth }),
    '<section class="hero-card" aria-labelledby="home-month-total-label">',
    '<span class="hero-orbit hero-orbit-a" aria-hidden="true"></span>',
    '<span class="hero-orbit hero-orbit-b" aria-hidden="true"></span>',
    '<div class="hero-top">',
    '<span class="hero-label" id="home-month-total-label">本月总支出</span>',
    `<span class="hero-count">${count} 笔</span>`,
    '</div>',
    `<p class="hero-amount">${formatYuan(totalCents)}</p>`,
    '<div class="hero-bottom">',
    `<p class="hero-hint">${count > 0
      ? (cityCount > 0 ? `这个月，在 ${cityCount} 座城市留下了足迹。` : '这个月已记下这些日常。')
      : '这个月还空着，先记下第一笔吧。'}</p>`,
    `<a class="hero-add" href="${esc(addHref)}">${icon('plus', 'icon', 19)}记一笔</a>`,
    '</div>',
    '</section>',
    budgetHtml,
    togetherHtml,
    cityFootprints(state, monthEntries, month),
    '<section class="home-section" aria-labelledby="home-trips-title">',
    '<div class="section-head"><h2 class="section-title" id="home-trips-title">行程小账本</h2>',
    `<div class="section-action">${textLink('#/trips', '全部行程')}</div></div>`,
    tripsHtml,
    '</section>',
    '<section class="home-section" aria-labelledby="home-recent-title">',
    '<div class="section-head"><h2 class="section-title" id="home-recent-title">最近流水</h2>',
    `<div class="section-action">${textLink(buildHash('/ledger', { month: 'all' }), '全部明细')}</div></div>`,
    recentHtml,
    '</section>',
    '<p class="privacy-note">' + icon('shield', 'icon', 15) + '账本默认只保存在这台设备；开启云同步时，只上传端到端加密后的账本。</p>',
    bottomNav('home'),
    '</div>',
  ].join('');
}
