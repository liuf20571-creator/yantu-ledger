import { formatYuan } from '../../core/money.js';
import { sumCents } from '../../core/model.js';
import { buildHash } from '../router.js';
import { esc } from '../dom.js';
import { icon } from '../icons.js';
import { bottomNav } from '../components.js';

function menuLink({ href, iconName, title, subtitle, badge = '', action = '' }) {
  const attrs = action
    ? `type="button" data-action="${esc(action)}"`
    : `href="${esc(href)}"`;
  const tag = action ? 'button' : 'a';
  return [
    `<${tag} class="menu-row" ${attrs}>`,
    `<span class="menu-icon" aria-hidden="true">${icon(iconName, 'icon', 21)}</span>`,
    '<span class="menu-copy">',
    `<span class="menu-title">${esc(title)}</span>`,
    `<span class="menu-sub">${esc(subtitle)}</span>`,
    '</span>',
    badge !== '' ? `<span class="menu-badge">${esc(badge)}</span>` : '',
    `<span class="menu-end" aria-hidden="true">${icon(action ? 'download' : 'chevron-right', 'icon', 18)}</span>`,
    `</${tag}>`,
  ].join('');
}

function menuAction({ action, iconName, title, subtitle, endIcon = 'chevron-right' }) {
  return [
    `<button type="button" class="menu-row" data-action="${esc(action)}">`,
    `<span class="menu-icon" aria-hidden="true">${icon(iconName, 'icon', 21)}</span>`,
    '<span class="menu-copy">',
    `<span class="menu-title">${esc(title)}</span>`,
    `<span class="menu-sub">${esc(subtitle)}</span>`,
    '</span>',
    `<span class="menu-end" aria-hidden="true">${icon(endIcon, 'icon', 18)}</span>`,
    '</button>',
  ].join('');
}

export function renderMe({ state, syncStatus }) {
  const totalCents = sumCents(state.entries);
  const tripCount = state.trips.length;
  const syncConnected = Boolean(syncStatus?.connected);
  const syncPending = Boolean(syncStatus?.pending);
  const syncPaused = syncStatus?.autoSync === false;
  const syncSubtitle = syncConnected
    ? (syncPaused
      ? '已连接共享账本 · 自动同步已暂停'
      : syncPending ? '已连接共享账本 · 有修改等待同步' : '已连接共享账本 · 修改会自动同步')
    : '用邀请口令，和另一半共用同一本账';
  return [
    '<div class="page page-me">',
    '<header class="tab-head">',
    '<div>',
    '<p class="eyebrow">我的账本</p>',
    '<h1>我的</h1>',
    '<p class="tab-subtitle">把账本，调成顺手的样子。</p>',
    '</div>',
    '</header>',
    '<section class="card me-summary" aria-label="账本概况">',
    '<div class="me-summary-top">',
    '<div class="brand-seal me-seal" aria-hidden="true">途</div>',
    `<div class="me-summary-copy"><p class="me-name">沿途记账</p><p class="me-sub">${syncConnected ? '两个人共用一本账 · 已开启端到端加密同步' : '只保存在这台设备里的生活账本'}</p></div>`,
    '</div>',
    '<div class="me-stats">',
    `<a class="me-stat-link" href="${esc(buildHash('/ledger', { month: 'all' }))}" aria-label="查看全部 ${state.entries.length} 笔流水"><strong>${state.entries.length}</strong><span>笔流水</span></a>`,
    `<a class="me-stat-link" href="#/trips" aria-label="查看全部 ${tripCount} 段行程"><strong>${tripCount}</strong><span>段行程</span></a>`,
    `<a class="me-stat-link" href="${esc(buildHash('/options', { type: 'city' }))}" aria-label="查看全部 ${state.cities.length} 个城市"><strong>${state.cities.length}</strong><span>个城市</span></a>`,
    '</div>',
    `<p class="me-total">累计支出 <strong>${formatYuan(totalCents)}</strong></p>`,
    '</section>',
    '<section class="menu-section" aria-labelledby="me-sync-title">',
    '<h2 class="menu-section-title" id="me-sync-title">两台设备</h2>',
    '<div class="card menu-card me-sync-menu">',
    menuLink({
      href: '#/sync',
      iconName: 'cloud',
      title: '云同步',
      subtitle: syncSubtitle,
      badge: syncConnected ? (syncPaused ? '已暂停' : syncPending ? '待同步' : '已连接') : '',
    }),
    '</div>',
    '</section>',
    '<section class="menu-section" aria-labelledby="me-travel-title">',
    '<h2 class="menu-section-title" id="me-travel-title">旅行与预算</h2>',
    '<div class="card menu-card">',
    menuLink({
      href: '#/trips',
      iconName: 'suitcase',
      title: '行程账本',
      subtitle: '进行中、即将出发与已结束的行程',
      badge: tripCount > 0 ? String(tripCount) : '',
    }),
    menuLink({
      href: '#/timeline',
      iconName: 'heart',
      title: '相处时间线',
      subtitle: '在一起的日子、走过的城市与纪念日',
    }),
    menuLink({
      href: '#/budget',
      iconName: 'wallet',
      title: '预算设置',
      subtitle: '月度总预算、用途预算与提醒',
    }),
    '</div>',
    '</section>',
    '<section class="menu-section" aria-labelledby="me-options-title">',
    '<h2 class="menu-section-title" id="me-options-title">分类与选项</h2>',
    '<div class="card menu-card">',
    menuLink({
      href: buildHash('/options', { type: 'category' }),
      iconName: 'tag',
      title: '用途管理',
      subtitle: '用途名称与图标（emoji）',
      badge: String(state.categories.length),
    }),
    menuLink({
      href: buildHash('/options', { type: 'city' }),
      iconName: 'pin',
      title: '城市管理',
      subtitle: '城市列表，记账时可以搜索或新增',
      badge: String(state.cities.length),
    }),
    menuLink({
      href: buildHash('/options', { type: 'payer' }),
      iconName: 'user',
      title: '付款人管理',
      subtitle: '谁付了这笔钱：我、同行人、公司…',
      badge: String(state.payers.length),
    }),
    '</div>',
    '</section>',
    '<section class="menu-section" aria-labelledby="me-data-title">',
    '<h2 class="menu-section-title" id="me-data-title">数据安全</h2>',
    '<div class="card data-card">',
    `<div class="data-note">${icon('shield', 'icon', 20)}<p>${syncConnected ? '已开启云同步：数据只在本机加密后上传，云端保存的是密文。清除浏览器网站数据前，请先确认已经同步或导出备份。' : '数据只保存在当前浏览器，不会上传到云端。清除浏览器网站数据或换设备会丢失，记得定期备份，也可以打开云同步。'}</p></div>`,
    '<div class="menu-card menu-card-inset">',
    menuAction({
      action: 'export-csv',
      iconName: 'file',
      title: '导出流水（CSV）',
      subtitle: '用于 Excel / 表格查看，带 UTF-8 BOM',
    }),
    menuAction({
      action: 'export-backup',
      iconName: 'download',
      title: '备份账本（JSON）',
      subtitle: '包含流水、行程、预算、相处时间线与自定义选项，可恢复',
    }),
    menuAction({
      action: 'pick-restore',
      iconName: 'upload',
      title: '从备份恢复',
      subtitle: '选择之前导出的 JSON 备份文件',
      endIcon: 'chevron-right',
    }),
    '</div>',
    '<input type="file" accept=".json,application/json" data-restore-input hidden aria-label="选择账本备份文件">',
    `<div class="me-danger"><button type="button" class="btn btn-danger-soft btn-full" data-action="clear-data">${icon('trash', 'icon', 18)}清空全部数据</button><p class="field-hint">清空后无法恢复，除非你手里有一份 JSON 备份。</p></div>`,
    '</div>',
    '</section>',
    '<section class="menu-section" aria-labelledby="me-about-title">',
    `<h2 class="menu-section-title" id="me-about-title">关于沿途记账</h2>`,
    '<div class="card about-card">',
      `<div class="about-head"><span class="about-mark" aria-hidden="true">${icon('compass', 'icon', 22)}</span><div><p class="about-name">沿途记账 <span class="about-version">v1.5.0</span></p><p class="about-tagline">把每一笔，记成旅途的标点。</p></div></div>`,
    '<details class="about-details">',
    '<summary>这些记账工具给了我们灵感</summary>',
    '<ul class="about-list">',
    '<li><strong>随手记 / 鲨鱼记账：</strong>打开就能看懂的月度总览、快捷记一笔和清晰分类。</li>',
    '<li><strong>钱迹：</strong>简洁的统计图、多账本思路，以及克制而实用的预算提醒。</li>',
    '<li><strong>Monefy / Spendee：</strong>轻量的分类录入，以及把消费放进旅行语境的视角。</li>',
    '<li><strong>沿途记账的取舍：</strong>只围绕「城市 + 用途 + 金额 + 付款人」，加上旅行小账本和相聚日历；不接银行卡、不卖广告、不做复杂资产账户。</li>',
    '</ul>',
    '</details>',
    '<p class="about-footnote">可安装到主屏幕的 Web 应用，带离线缓存。可以完全离线地当作本地账本使用，也可以开启端到端加密云同步，和另一半共用同一本账。</p>',
    '</div>',
    '</section>',
    bottomNav('me'),
    '</div>',
  ].join('');
}
