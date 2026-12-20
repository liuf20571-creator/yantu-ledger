import { toYuanInput } from '../../core/money.js';
import {
  getTripStatus,
  isDateKey,
} from '../../core/dates.js';
import {
  DEFAULT_PAYER_ID,
  findTripForDate,
  getTripCityIdForDate,
  sortTrips,
} from '../../core/model.js';
import { esc } from '../dom.js';
import { icon } from '../icons.js';
import { payerAvatarHtml } from '../payer-avatar.js';
import {
  emptyState,
  subpageBar,
  TRIP_STATUS_LABEL,
} from '../components.js';

function hasParam(params, key) {
  return Object.prototype.hasOwnProperty.call(params, key);
}

function isSafeReturnPath(value) {
  return typeof value === 'string' && value.startsWith('/') && !value.startsWith('//') && !value.includes('#');
}

/** 用途按钮网格；点击后由 App 更新 aria-pressed 与隐藏的 categoryId。 */
export function categoryButtonsHtml(state, selectedId) {
  return state.categories
    .map((category) => [
      `<button type="button" class="cat-option" data-action="select-category" data-value="${esc(category.id)}" data-category-id="${esc(category.id)}" aria-pressed="${category.id === selectedId}">`,
      `<span class="cat-option-emoji" aria-hidden="true">${esc(category.emoji)}</span>`,
      `<span class="cat-option-name">${esc(category.name)}</span>`,
      '</button>',
    ].join(''))
    .join('');
}

/** 城市快捷项：上次使用 → 使用次数最多 → 当前选中（若未包含）。 */
export function cityQuickHtml(state, selectedId) {
  const counts = new Map();
  for (const entry of state.entries) {
    if (entry.cityId) counts.set(entry.cityId, (counts.get(entry.cityId) || 0) + 1);
  }
  const ids = [];
  const add = (id) => {
    if (id && !ids.includes(id) && state.cities.some((city) => city.id === id)) ids.push(id);
  };
  add(state.prefs.lastCityId);
  const byFrequency = [...state.cities]
    .filter((city) => counts.get(city.id) > 0)
    .sort((a, b) => (counts.get(b.id) - counts.get(a.id)) || a.name.localeCompare(b.name, 'zh-CN'));
  for (const city of byFrequency) {
    if (ids.length >= 4) break;
    add(city.id);
  }
  add(selectedId);
  const buttons = [
    `<button type="button" class="chip" data-action="picker-pick-city" data-value="" aria-pressed="${!selectedId}">不指定城市</button>`,
  ];
  for (const id of ids) {
    const city = state.cities.find((item) => item.id === id);
    if (!city) continue;
    buttons.push(
      `<button type="button" class="chip" data-action="picker-pick-city" data-value="${esc(city.id)}" aria-pressed="${selectedId === city.id}">${esc(city.name)}</button>`,
    );
  }
  return buttons.join('');
}

/**
 * 根据搜索词返回城市结果 HTML 与是否显示「添加」行。
 * 结果按钮和快捷按钮使用同样的 data-action / data-value。
 */
export function getCitySearchResult(state, rawQuery, selectedId) {
  const keyword = String(rawQuery || '').trim();
  if (!keyword) return { html: '', showAdd: false, candidate: '' };
  const lower = keyword.toLowerCase();
  const matches = state.cities.filter((city) => city.name.toLowerCase().includes(lower)).slice(0, 12);
  const exact = state.cities.some((city) => city.name.trim().toLowerCase() === lower);
  const html = matches.length > 0
    ? matches.map((city) => [
        `<button type="button" class="result-chip${city.id === selectedId ? ' is-selected' : ''}" data-action="picker-pick-city" data-value="${esc(city.id)}" aria-pressed="${city.id === selectedId}">`,
        `<span>${esc(city.name)}</span>`,
        city.id === selectedId ? icon('check', 'icon', 15) : '',
        '</button>',
      ].join('')).join('')
    : '<p class="picker-empty">没有匹配的城市，可以直接添加到下方。</p>';
  return { html, showAdd: keyword.length > 0 && !exact, candidate: keyword };
}

export function payerChoicesHtml(state, selectedId) {
  return state.payers
    .map((payer) => `<button type="button" class="chip payer-chip" data-action="picker-pick-payer" data-value="${esc(payer.id)}" aria-pressed="${payer.id === selectedId}">${payerAvatarHtml(payer, { size: 'sm' })}<span>${esc(payer.name)}</span></button>`)
    .join('');
}

function initialDraft(state, route, today) {
  const mode = route.name === 'edit' ? 'edit' : 'add';
  if (mode === 'edit') {
    const entry = state.entries.find((item) => item.id === route.id);
    if (!entry) return null;
    return {
      mode,
      entry,
      amountRaw: toYuanInput(entry.amountCents),
      date: entry.date,
      categoryId: entry.categoryId,
      cityId: entry.cityId,
      payerId: entry.payerId,
      tripId: entry.tripId,
      note: entry.note || '',
    };
  }
  const params = route.params;
  const date = isDateKey(params.date) ? params.date : today;
  let payerId = '';
  if (hasParam(params, 'payerId') && state.payers.some((payer) => payer.id === params.payerId)) {
    payerId = params.payerId;
  } else if (state.payers.some((payer) => payer.id === state.prefs.lastPayerId)) {
    payerId = state.prefs.lastPayerId;
  } else if (state.payers.some((payer) => payer.id === DEFAULT_PAYER_ID)) {
    payerId = DEFAULT_PAYER_ID;
  } else {
    payerId = state.payers[0]?.id || '';
  }
  let tripId = null;
  if (hasParam(params, 'tripId')) {
    tripId = state.trips.some((trip) => trip.id === params.tripId) ? params.tripId : null;
  } else {
    tripId = findTripForDate(state, date)?.id || null;
  }
  let cityId = null;
  let autoCityId = null;
  let autoBaseCity = '';
  if (hasParam(params, 'cityId')) {
    cityId = state.cities.some((city) => city.id === params.cityId) ? params.cityId : null;
  } else {
    autoBaseCity = state.cities.some((city) => city.id === state.prefs.lastCityId)
      ? state.prefs.lastCityId
      : '';
    if (tripId) {
      const trip = state.trips.find((item) => item.id === tripId);
      autoCityId = trip ? getTripCityIdForDate(state, trip, date) : null;
      if (autoCityId) cityId = autoCityId;
    }
    if (!cityId) cityId = autoBaseCity;
  }
  return {
    mode,
    entry: null,
    amountRaw: '',
    date,
    categoryId: '',
    cityId,
    payerId,
    tripId,
    autoCityId,
    autoBaseCity,
    note: '',
  };
}

export function renderEntryPage({ state, route, today }) {
  const draft = initialDraft(state, route, today);
  const returnTo = isSafeReturnPath(route.params.returnTo) ? route.params.returnTo : null;
  if (!draft) {
    return [
      '<div class="page page-entry">',
      subpageBar('编辑这笔', { backHref: returnTo ? `#${returnTo}` : '#/ledger' }),
      emptyState({
        iconName: 'search',
        title: '这笔流水没有找到',
        text: '它可能已经被删除，或链接中的编号不正确。',
        actionHtml: `<a class="btn btn-primary btn-small" href="#/ledger">回到明细</a>`,
      }),
      '</div>',
    ].join('');
  }
  const isEdit = draft.mode === 'edit';
  const backHref = isEdit
    ? (returnTo ? `#${returnTo}` : '#/ledger')
    : (returnTo ? `#${returnTo}` : '#/home');
  const title = isEdit ? '编辑这笔' : '记一笔';
  const trips = sortTrips(state, today);
  const tripOptions = [
    `<option value=""${draft.tripId === null ? ' selected' : ''}>不归入行程</option>`,
    ...trips.map((trip) => {
      const status = getTripStatus(trip, today);
      return `<option value="${esc(trip.id)}"${draft.tripId === trip.id ? ' selected' : ''}>${esc(TRIP_STATUS_LABEL[status])} · ${esc(trip.name)}</option>`;
    }),
  ].join('');
  const cityLabel = draft.cityId
    ? state.cities.find((city) => city.id === draft.cityId)?.name || '未指定城市'
    : '未指定城市';

  return [
    '<div class="page page-entry">',
    subpageBar(title, {
      backHref,
    }),
    `<form class="entry-form" data-form="entry" data-mode="${draft.mode}"${isEdit ? ` data-entry-id="${esc(draft.entry.id)}"` : ''}${draft.autoCityId ? ` data-auto-city-id="${esc(draft.autoCityId)}"` : ''} data-auto-base-city="${esc(draft.autoBaseCity || '')}" novalidate autocomplete="off">`,
    '<section class="amount-panel">',
    `<label class="amount-label" for="entry-amount">${isEdit ? '支出金额' : '这次花了多少'}</label>`,
    '<div class="amount-input-wrap">',
    '<span class="amount-currency" aria-hidden="true">¥</span>',
    `<input id="entry-amount" class="amount-input" name="amount" type="text" inputmode="decimal" enterkeyhint="done" autocomplete="off" placeholder="0.00" value="${esc(draft.amountRaw)}" aria-describedby="entry-amount-error" aria-invalid="false">`,
    '</div>',
    '<p class="field-error" id="entry-amount-error" data-error-for="amountCents" hidden></p>',
    '<p class="amount-hint">最多两位小数，例如 28.50</p>',
    '</section>',
    '<section class="form-card">',
    '<div class="form-grid-two">',
    '<label class="field" for="entry-date">',
    '<span class="field-label">日期 <span class="required" aria-hidden="true">*</span></span>',
    `<input id="entry-date" class="input" type="date" name="date" value="${esc(draft.date)}">`,
    '<span class="field-error" data-error-for="date" hidden></span>',
    '</label>',
    '<label class="field" for="entry-trip">',
    '<span class="field-label">行程 <span class="optional">可选</span></span>',
    `<span class="select-wrap"><select id="entry-trip" class="select" name="tripId">${tripOptions}</select></span>`,
    '<span class="field-error" data-error-for="tripId" hidden></span>',
    '</label>',
    '</div>',
    '<p class="field-hint">所选日期落在唯一一次行程内时，会自动归入该行程，并根据行程当天的城市自动填入城市。也可以改回「不归入行程」。</p>',
    '</section>',
    '<fieldset class="form-card field-group category-field">',
    '<legend class="field-label">用途 <span class="required" aria-hidden="true">*</span></legend>',
    `<input type="hidden" name="categoryId" value="${esc(draft.categoryId)}">`,
    `<div class="category-grid" data-category-grid>${categoryButtonsHtml(state, draft.categoryId)}</div>`,
    '<span class="field-error" data-error-for="categoryId" hidden></span>',
    '</fieldset>',
    '<fieldset class="form-card field-group city-field">',
    '<legend class="field-label">城市 <span class="optional">可选</span></legend>',
    '<div class="city-picker" data-city-picker>',
    `<input type="hidden" name="cityId" value="${esc(draft.cityId || '')}">`,
    `<div class="choice-row city-quick" data-city-quick>${cityQuickHtml(state, draft.cityId)}</div>`,
    '<div class="picker-search-wrap">',
    icon('search', 'icon picker-search-icon', 18),
    '<input type="search" class="input picker-search" data-picker-search placeholder="搜索或输入新城市名" aria-label="搜索或新增城市" autocomplete="off" enterkeyhint="search">',
    '</div>',
    '<div class="picker-results" data-picker-results hidden></div>',
    '<div class="picker-add-row" data-picker-add-row hidden>',
    '<span class="picker-add-copy">没找到「<strong data-picker-candidate></strong>」？</span>',
    `<button type="button" class="btn btn-small btn-secondary" data-action="picker-add-city">${icon('plus', 'icon', 16)}添加城市</button>`,
    '</div>',
    '<p class="field-hint">当前城市：<span class="current-city-label" data-city-selected-label>' + esc(cityLabel) + '</span>。可以搜索，也可以直接添加新城市。</p>',
    `<p class="field-hint auto-city-hint" data-auto-city-hint${draft.autoCityId ? '' : ' hidden'}>${draft.autoCityId ? `已按行程匹配：${esc(cityLabel)}。也可以改选其他城市，改选后不会再自动覆盖。` : ''}</p>`,
    '<span class="field-error" data-error-for="cityId" hidden></span>',
    '</div>',
    '</fieldset>',
    '<fieldset class="form-card field-group payer-field">',
    '<legend class="field-label">付款人 <span class="required" aria-hidden="true">*</span></legend>',
    `<input type="hidden" name="payerId" value="${esc(draft.payerId)}">`,
    `<div class="choice-row" data-payer-choices>${payerChoicesHtml(state, draft.payerId)}</div>`,
    '<button type="button" class="chip chip-dashed payer-add-toggle" data-action="toggle-payer-add" aria-expanded="false" aria-controls="payer-add-row">',
    icon('plus', 'icon', 16),
    '新增付款人',
    '</button>',
    '<div class="inline-add payer-add-row" id="payer-add-row" data-payer-add-row hidden>',
    '<input class="input" type="text" data-payer-new maxlength="20" placeholder="付款人名称，如：朋友" aria-label="新付款人名称" autocomplete="off">',
    '<button type="button" class="btn btn-secondary btn-small" data-action="payer-add">添加并使用</button>',
    '</div>',
    '<span class="field-error" data-error-for="payerId" hidden></span>',
    '<span class="field-error" data-error-for="payerNew" hidden></span>',
    '</fieldset>',
    '<section class="form-card note-card">',
    '<label class="field" for="entry-note">',
    '<span class="field-label-row"><span class="field-label">备注 <span class="optional">可选</span></span><span class="note-counter" data-note-counter>0 / 200</span></span>',
    `<textarea id="entry-note" class="textarea" name="note" rows="2" maxlength="200" placeholder="记下点什么：和谁、吃了什么、当时的天气…">${esc(draft.note)}</textarea>`,
    '</label>',
    '<span class="field-error" data-error-for="note" hidden></span>',
    '</section>',
    isEdit
      ? '<div class="form-actions entry-actions entry-actions-edit">'
        + `<button type="button" class="btn btn-danger-soft" data-action="delete-entry" data-id="${esc(draft.entry.id)}">${icon('trash', 'icon', 19)}删除</button>`
        + `<button type="submit" class="btn btn-primary" name="intent" value="save">${icon('check', 'icon', 19)}保存修改</button>`
        + '</div>'
      : '<div class="form-actions entry-actions">'
        + `<button type="submit" class="btn btn-primary" name="intent" value="save">${icon('check', 'icon', 19)}保存这一笔</button>`
        + '<button type="submit" class="btn btn-secondary" name="intent" value="again">保存并再记一笔</button>'
        + '</div>',
    '</form>',
    '</div>',
  ].join('');
}
