import {
  formatYuan,
  toYuanInput,
} from '../../core/money.js';
import {
  getBudgetStatus,
  getEntriesForMonth,
  getMonthlyBudgetStatus,
} from '../../core/model.js';
import { esc } from '../dom.js';
import { icon } from '../icons.js';
import { budgetProgress, subpageBar } from '../components.js';

function statusLabel(status) {
  if (status.state === 'reached') return status.overCents > 0 ? '已超支' : '已达预算';
  return status.state === 'near' ? '接近预算' : '预算充足';
}

export function renderBudget({ state, today }) {
  const month = today.slice(0, 7);
  const monthEntries = getEntriesForMonth(state.entries, month);
  const monthlyBudgetCents = state.budgets.monthlyCents;
  const monthlyStatus = getMonthlyBudgetStatus(state, month);
  const monthlyRaw = monthlyBudgetCents ? toYuanInput(monthlyBudgetCents) : '';

  const categoryRows = state.categories.map((category) => {
    const budgetCents = Object.prototype.hasOwnProperty.call(state.budgets.byCategoryCents, category.id)
      ? state.budgets.byCategoryCents[category.id]
      : null;
    const usedCents = monthEntries
      .filter((entry) => entry.categoryId === category.id)
      .reduce((sum, entry) => sum + entry.amountCents, 0);
    const status = budgetCents !== null ? getBudgetStatus(usedCents, budgetCents) : null;
    const inputId = `cat-budget-${category.id}`;
    return [
      `<form class="budget-cat-row${status ? ' has-budget' : ''}" data-form="budget-category" data-category-id="${esc(category.id)}" novalidate autocomplete="off" data-dirty-form>`,
      '<div class="budget-cat-head">',
      `<div class="budget-cat-title"><span class="budget-cat-emoji" aria-hidden="true">${esc(category.emoji)}</span><label for="${esc(inputId)}">${esc(category.name)}</label></div>`,
      status
        ? `<span class="budget-state-tag is-${status.state}">${esc(statusLabel(status))}</span>`
        : '<span class="budget-state-tag is-unset">未设预算</span>',
      '</div>',
      status
        ? [
            `<p class="budget-cat-summary">本月已用 <strong>${formatYuan(usedCents)}</strong> / 预算 ${formatYuan(budgetCents)}</p>`,
            budgetProgress(status, { label: `${category.name}预算`, showCaption: true }),
          ].join('')
        : '',
      '<div class="budget-cat-edit">',
      '<span class="money-input-wrap">',
      '<span class="money-prefix" aria-hidden="true">¥</span>',
      `<input id="${esc(inputId)}" class="input" type="text" name="budget" inputmode="decimal" value="${status ? esc(toYuanInput(budgetCents)) : ''}" placeholder="未设置" autocomplete="off">`,
      '</span>',
      '<button class="btn btn-secondary" type="submit">保存</button>',
      '</div>',
      '<span class="field-error" data-error-for="budget" hidden></span>',
      '<p class="field-hint">留空保存即取消这个用途的预算。</p>',
      '</form>',
    ].join('');
  }).join('');

  return [
    '<div class="page page-budget">',
    subpageBar('预算设置', { backHref: '#/me' }),
    '<p class="page-lead">预算按月循环生效：每月 1 日会自动按新的月份重新计算，不需要手动清零。达到 80% 会提醒，达到或超过 100% 会标出来。</p>',
    '<form class="card budget-monthly-form" data-form="budget-monthly" novalidate autocomplete="off" data-dirty-form>',
    '<div class="card-heading">',
    '<div><p class="card-kicker">每个月的边界</p><h2 id="monthly-budget-title">月度总预算</h2></div>',
    `<span class="card-heading-icon" aria-hidden="true">${icon('wallet', 'icon', 22)}</span>`,
    '</div>',
    '<p class="card-sub">不用很精确，先给这个月的总支出划一条温柔的线。</p>',
    monthlyStatus
      ? [
          '<div class="budget-monthly-preview">',
          '<div class="budget-preview-top">',
          `<span>本月已用 <strong>${formatYuan(monthlyStatus.usedCents)}</strong> / 预算 ${formatYuan(monthlyStatus.budgetCents)}</span>`,
          `<span class="budget-state-pill is-${monthlyStatus.state}">${esc(statusLabel(monthlyStatus))}</span>`,
          '</div>',
          budgetProgress(monthlyStatus, { label: '月度总预算' }),
          '</div>',
        ].join('')
      : '<p class="budget-monthly-hint">本月还没有月度预算。填写下面的金额并保存即可开始。</p>',
    '<div class="budget-input-row">',
    '<label class="money-input-wrap budget-monthly-input" for="monthly-budget-input">',
    '<span class="sr-only">月度总预算金额</span>',
    '<span class="money-prefix" aria-hidden="true">¥</span>',
    `<input id="monthly-budget-input" class="input" type="text" name="budget" inputmode="decimal" value="${esc(monthlyRaw)}" placeholder="例如 5000" autocomplete="off">`,
    '</label>',
    '<button class="btn btn-primary" type="submit">保存</button>',
    '</div>',
    '<span class="field-error" data-error-for="budget" hidden></span>',
    '<p class="field-hint">留空并保存即取消月度总预算。</p>',
    '</form>',
    '<section class="budget-categories" aria-labelledby="category-budget-title">',
    '<div class="section-head budget-cat-section-head">',
    '<div><p class="card-kicker">更细一点的提醒</p><h2 class="section-title" id="category-budget-title">用途预算</h2></div>',
    '</div>',
    '<p class="section-lead">给美食、购物等用途分别设一条线。留空保存即不设置或取消。</p>',
    `<div class="card budget-cat-list">${categoryRows}</div>`,
    '</section>',
    '</div>',
  ].join('');
}
