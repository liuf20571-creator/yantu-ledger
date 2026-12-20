import {
  getCityColor,
  getDefaultNewCityColorId,
  isOptionUsed,
  OPTION_META,
  TRIP_COLORS,
} from '../../core/model.js';
import { buildHash } from '../router.js';
import { esc } from '../dom.js';
import { icon } from '../icons.js';
import { subpageBar } from '../components.js';
import { payerAvatarHtml, payerAvatarPickerHtml } from '../payer-avatar.js';

const TYPES = [
  {
    key: 'category',
    label: '用途',
    plural: '用途',
    icon: 'tag',
    placeholder: '新的用途名称，如：宠物',
    hint: '用途会出现在「记一笔」的网格里。图标建议用一个 emoji，例如 🍜。',
  },
  {
    key: 'city',
    label: '城市',
    plural: '城市',
    icon: 'pin',
    placeholder: '新的城市名称，如：苏州',
    hint: '记账时可以搜索或临时新增城市；这里可以重命名城市、选择城市颜色，或删除暂时不用的城市。',
  },
  {
    key: 'payer',
    label: '付款人',
    plural: '付款人',
    icon: 'user',
    placeholder: '新的付款人，如：朋友',
    hint: '付款人至少保留一个。记账时默认选中上次使用的付款人，也可以给付款人换一张头像。',
  },
];

function usageText(state, kind, item) {
  const usage = isOptionUsed(state, kind, item.id);
  if (kind === 'category') {
    if (usage.entryCount === 0 && !usage.inBudget) return '暂未使用';
    const parts = [];
    if (usage.entryCount > 0) parts.push(`${usage.entryCount} 笔流水`);
    if (usage.inBudget) parts.push('已设预算');
    return parts.join(' · ');
  }
  if (kind === 'city') {
    const parts = [];
    if (usage.entryCount > 0) parts.push(`${usage.entryCount} 笔流水`);
    if (usage.tripCount > 0) parts.push(`${usage.tripCount} 段行程`);
    return parts.length ? parts.join(' · ') : '暂未使用';
  }
  return usage.entryCount > 0 ? `${usage.entryCount} 笔流水` : '暂未使用';
}

function cityColorField(state, selectedId, legend = '城市颜色') {
  const fallback = getDefaultNewCityColorId(state);
  const chosen = TRIP_COLORS.some((color) => color.id === selectedId) ? selectedId : fallback;
  const options = TRIP_COLORS.map((color) => [
    `<label class="trip-color-option trip-tone-${color.id}">`,
    `<input class="trip-color-input" type="radio" name="colorId" value="${color.id}"${color.id === chosen ? ' checked' : ''}>`,
    '<span class="trip-color-swatch" aria-hidden="true"></span>',
    `<span class="trip-color-name">${esc(color.name)}</span>`,
    '</label>',
  ].join('')).join('');
  return [
    '<fieldset class="trip-color-field option-city-color">',
    `<legend class="field-label">${esc(legend)}</legend>`,
    `<div class="trip-color-options">${options}</div>`,
    '<p class="field-hint">城市颜色会用于日历、城市统计、行程和流水里的城市标记。</p>',
    '</fieldset>',
  ].join('');
}

function editForm(state, kind, item) {
  const meta = OPTION_META[kind];
  const cleanHref = buildHash('/options', { type: kind });
  const cityColor = kind === 'city' ? getCityColor(state, item.id) : null;
  return [
    `<form class="option-edit-form" data-form="option-edit" data-kind="${esc(kind)}" data-option-id="${esc(item.id)}" novalidate autocomplete="off" data-dirty-form>`,
    '<input type="hidden" name="id" value="' + esc(item.id) + '">',
    '<div class="option-edit-fields">',
    meta.hasEmoji
      ? [
          '<label class="field emoji-field"><span class="field-label">图标</span>',
          `<input class="input option-emoji-input" type="text" name="emoji" maxlength="16" value="${esc(item.emoji)}" placeholder="🏷️" aria-label="用途图标（emoji）" autocomplete="off">`,
          '</label>',
        ].join('')
      : '',
    '<label class="field option-name-field"><span class="field-label">名称</span>',
    `<input class="input" type="text" name="name" maxlength="20" value="${esc(item.name)}" required autocomplete="off">`,
    '</label>',
    '</div>',
    cityColor ? cityColorField(state, cityColor.id) : '',
    kind === 'payer' ? payerAvatarPickerHtml(item) : '',
    '<span class="field-error" data-error-for="name" hidden></span>',
    '<span class="field-error" data-error-for="emoji" hidden></span>',
    '<div class="option-edit-actions">',
    `<a class="btn btn-ghost btn-small" href="${esc(cleanHref)}">取消</a>`,
    `<button class="btn btn-primary btn-small" type="submit">${icon('check', 'icon', 17)}保存修改</button>`,
    '</div>',
    '</form>',
  ].join('');
}

export function renderOptions({ state, params }) {
  const typeParam = TYPES.some((item) => item.key === params.type) ? params.type : 'category';
  const type = TYPES.find((item) => item.key === typeParam);
  const meta = OPTION_META[typeParam];
  const items = state[meta.collection];
  const editingId = items.some((item) => item.id === params.edit) ? params.edit : null;
  const editing = editingId ? items.find((item) => item.id === editingId) : null;

  const tabs = TYPES.map((item) => {
    const count = state[OPTION_META[item.key].collection].length;
    const active = item.key === typeParam;
    return [
      `<a class="option-tab${active ? ' is-active' : ''}" href="${esc(buildHash('/options', { type: item.key }))}"${active ? ' aria-current="page"' : ''}>`,
      icon(item.icon, 'icon', 18),
      `<span>${esc(item.label)}</span>`,
      `<span class="option-tab-count">${count}</span>`,
      '</a>',
    ].join('');
  }).join('');

  const rows = items.length === 0
    ? `<div class="option-list-empty"><p>还没有${esc(type.label)}，在上方添加第一项吧。</p></div>`
    : items.map((item) => {
        if (item.id === editingId) return editForm(state, typeParam, item);
        const editHref = buildHash('/options', { type: typeParam, edit: item.id });
        const cityColor = typeParam === 'city' ? getCityColor(state, item.id) : null;
        const editControl = typeParam === 'payer'
          ? `<a class="option-edit-link" href="${esc(editHref)}">${icon('edit', 'icon', 16)}<span>编辑 / 换头像</span></a>`
          : `<a class="icon-btn icon-btn-small" href="${esc(editHref)}" aria-label="编辑${esc(type.label)}「${esc(item.name)}」">${icon('edit', 'icon', 18)}</a>`;
        return [
          `<div class="option-row" data-option-id="${esc(item.id)}">`,
          meta.hasEmoji
            ? `<span class="option-emoji" aria-hidden="true">${esc(item.emoji)}</span>`
            : typeParam === 'payer'
              ? payerAvatarHtml(item, { size: 'md', className: 'option-avatar' })
              : `<span class="option-icon${cityColor ? ' option-city-icon' : ''}" aria-hidden="true"${cityColor ? ` style="background:${cityColor.soft};color:${cityColor.value}"` : ''}>${icon(type.icon, 'icon', 20)}</span>`,
          '<span class="option-copy">',
          `<span class="option-name">${esc(item.name)}</span>`,
          `<span class="option-meta">${esc(usageText(state, typeParam, item))}</span>`,
          '</span>',
          editing
            ? ''
            : editControl
              + `<button type="button" class="icon-btn icon-btn-small icon-btn-danger" data-action="delete-option" data-kind="${esc(typeParam)}" data-id="${esc(item.id)}" aria-label="删除${esc(type.label)}「${esc(item.name)}」">${icon('trash', 'icon', 18)}</button>`,
          '</div>',
        ].join('');
      }).join('');

  const addForm = editing ? '' : [
    '<form class="card option-add-form" data-form="option-add" data-kind="' + esc(typeParam) + '" novalidate autocomplete="off" data-dirty-form>',
    '<div class="card-heading">',
    `<div><p class="card-kicker">添加${esc(type.label)}</p><h2 id="option-add-title">新的${esc(type.label)}</h2></div>`,
    `<span class="card-heading-icon" aria-hidden="true">${icon(type.icon, 'icon', 21)}</span>`,
    '</div>',
    '<div class="option-add-row">',
    meta.hasEmoji
      ? [
          '<label class="field emoji-field"><span class="field-label">图标 <span class="optional">可选</span></span>',
          '<input class="input option-emoji-input" type="text" name="emoji" maxlength="16" placeholder="🏷️" aria-label="用途图标（emoji）" autocomplete="off">',
          '</label>',
        ].join('')
      : '',
    `<label class="field option-name-field"><span class="field-label">名称 <span class="required" aria-hidden="true">*</span></span>`,
    `<input class="input" type="text" name="name" maxlength="20" placeholder="${esc(type.placeholder)}" aria-label="新的${esc(type.label)}名称" required autocomplete="off">`,
    '</label>',
    `<button class="btn btn-primary option-add-btn" type="submit">${icon('plus', 'icon', 19)}添加</button>`,
    '</div>',
    typeParam === 'payer' ? payerAvatarPickerHtml() : '',
    '<span class="field-error" data-error-for="name" hidden></span>',
    typeParam === 'city' ? cityColorField(state, getDefaultNewCityColorId(state), '新城市的颜色') : '',
    '<span class="field-error" data-error-for="emoji" hidden></span>',
    `<p class="field-hint">${esc(type.hint)}</p>`,
    '</form>',
  ].join('');

  return [
    '<div class="page page-options">',
    subpageBar('分类与选项', { backHref: '#/me' }),
    '<p class="page-lead">把常用的用途、城市和付款人整理成顺手的选项。记账时可以直接点选。</p>',
    `<nav class="option-tabs" aria-label="选项类型">${tabs}</nav>`,
    addForm,
    '<section class="options-section" aria-labelledby="option-list-title">',
    `<div class="section-head"><h2 class="section-title" id="option-list-title">全部${esc(type.label)} <span class="count-pill">${items.length}</span></h2></div>`,
    `<div class="card option-list">${rows}</div>`,
    editing
      ? `<p class="page-footnote">正在编辑「${esc(editing.name)}」。保存后会立即更新到所有记账和统计里。</p>`
      : '',
    '</section>',
    '</div>',
  ].join('');
}
