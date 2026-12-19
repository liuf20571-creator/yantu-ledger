import { subpageBar } from '../components.js';
import { esc } from '../dom.js';
import { icon } from '../icons.js';

const PHASE_LABEL = {
  disconnected: '尚未连接',
  idle: '已同步',
  syncing: '正在同步',
  offline: '离线等待重连',
  error: '同步遇到问题',
};

function pad2(value) {
  return String(value).padStart(2, '0');
}

function lastSyncText(timestamp) {
  if (!timestamp) return '还没有同步记录';
  const elapsed = Math.max(0, Date.now() - timestamp);
  if (elapsed < 60 * 1000) return '刚刚';
  if (elapsed < 60 * 60 * 1000) return `${Math.floor(elapsed / 60000)} 分钟前`;
  if (elapsed < 24 * 60 * 60 * 1000) return `${Math.floor(elapsed / 3600000)} 小时前`;
  const date = new Date(timestamp);
  return `${date.getMonth() + 1}月${date.getDate()}日 ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

function errorBanner(message, { reset = false } = {}) {
  if (!message) return '';
  return [
    '<div class="sync-error" role="alert">',
    `<span class="sync-error-icon" aria-hidden="true">${icon('alert', 'icon', 20)}</span>`,
    `<div class="sync-error-copy"><strong>上一次操作没有完成</strong><p>${esc(message)}</p></div>`,
    reset
      ? '<button class="btn btn-ghost btn-small sync-error-reset" type="button" data-action="sync-reset-local">清除本机设置</button>'
      : '',
    '</div>',
  ].join('');
}

function welcomeHtml() {
  return [
    '<section class="sync-welcome" aria-labelledby="sync-welcome-title">',
    '<div class="sync-welcome-top">',
    '<span class="sync-welcome-kicker">两个人，同一本账</span>',
    `<span class="sync-welcome-seal" aria-hidden="true">${icon('shield', 'icon', 19)}</span>`,
    '</div>',
    '<div class="sync-welcome-art" aria-hidden="true">',
    '<span class="sync-avatar">我</span>',
    '<span class="sync-bridge"><i></i><span class="sync-bridge-heart">' + icon('heart', 'icon', 14) + '</span><i></i></span>',
    '<span class="sync-avatar sync-avatar-warm">TA</span>',
    '</div>',
    '<h2 id="sync-welcome-title">各自记下的每一笔，<br>都会回到同一本账里。</h2>',
    '<p>这是只属于你们的共享账本。创建或加入一次，之后每次记账都会悄悄同步；云端只看得到一把打不开的锁。</p>',
    '<div class="sync-chip-row"><span>端到端加密</span><span>离线照常记</span><span>不用注册账号</span></div>',
    '</section>',
  ].join('');
}

function inviteCardHtml(inviteCode, status, busy) {
  const syncing = status.phase === 'syncing';
  return [
    '<section class="card sync-invite-card" aria-labelledby="sync-invite-title">',
    '<div class="sync-card-head">',
    '<div><p class="eyebrow">邀请另一半</p><h2 id="sync-invite-title">把口令交给 TA</h2></div>',
    `<span class="sync-card-icon sync-card-icon-warm" aria-hidden="true">${icon('heart', 'icon', 21)}</span>`,
    '</div>',
    '<p class="sync-invite-desc">让对方打开「我的 → 云同步」，选择“加入对方的账本”，粘贴下面这串口令。</p>',
    '<div class="sync-invite-box">',
    `<code class="sync-invite-code" data-invite-code>${esc(inviteCode || '')}</code>`,
    `<button class="btn btn-secondary btn-small sync-copy-btn" type="button" data-action="sync-copy-invite">${icon('copy', 'icon', 16)}复制口令</button>`,
    '</div>',
    '<p class="sync-warning">',
    `${icon('alert', 'icon', 16)}`,
    '<span><strong>口令就是这本账的钥匙。</strong>别发到公开群里；谁拿到它，谁就能读到并修改这本共享账。换设备或重装后，用同一个口令就能重新连接。</span>',
    '</p>',
    syncing || busy ? '<p class="sync-invite-wait" aria-live="polite">正在处理，口令按钮稍后可用。</p>' : '',
    '</section>',
  ].join('');
}

function autoToggleHtml(status) {
  const on = status.autoSync !== false;
  return [
    '<button class="sync-auto-toggle" type="button" role="switch" aria-checked="' + (on ? 'true' : 'false') + '" data-action="sync-toggle-auto">',
    '<span class="sync-auto-track" aria-hidden="true"><i></i></span>',
    '<span class="sync-auto-copy"><strong>自动同步</strong><small>' + (on ? '开启' : '已暂停') + '</small></span>',
    '</button>',
  ].join('');
}

function helpHtml() {
  return [
    '<details class="card sync-help">',
    '<summary class="sync-help-summary">',
    `<span class="sync-help-icon" aria-hidden="true">${icon('info', 'icon', 19)}</span>`,
    '<span class="sync-help-copy"><strong>它是怎么工作的</strong><small>同步范围、冲突处理与更换设备</small></span>',
    `<span class="sync-help-chevron" aria-hidden="true">${icon('chevron-right', 'icon', 18)}</span>`,
    '</summary>',
    '<div class="sync-help-body">',
    '<ul>',
    '<li><strong>同步范围：</strong>这一本账里的流水、行程、预算、用途 / 城市 / 付款人，以及相处时间线和纪念日。</li>',
    '<li><strong>云端只存密文：</strong>数据先在设备上加密再上传。邀请口令不会发给云端，但请像保管家门钥匙一样保管它。</li>',
    '<li><strong>离线也能记：</strong>修改先保存在本机，联网后自动同步；若暂时没成功，也可以手动点「立即同步」。</li>',
    '<li><strong>两边同时改：</strong>不同的记录会同时保留；同一条记录被同时修改时，以较新的那次修改为准。</li>',
    '<li><strong>更换设备：</strong>在新设备上加入同一个共享账本即可找回两边的数据；换之前也可以先导出一份 JSON 备份。</li>',
    '</ul>',
    '</div>',
    '</details>',
  ].join('');
}

function connectedHtml(state, status, busy) {
  const inviteCode = status.inviteCode || '';
  const syncing = status.phase === 'syncing';
  const paused = status.autoSync === false;
  let tone = 'ok';
  let iconName = 'cloud';
  let title = '两边的账本已经对齐';
  let detail = '你的修改已同步到云端；另一半有新内容时，也会自动汇入这台设备。';
  let tag = '已同步';
  if (syncing) {
    tone = 'syncing';
    iconName = 'refresh';
    title = '正在把两边的新修改汇到一起…';
    detail = '请稍等片刻。这一小会儿不用关闭页面，当前账本不会被覆盖。';
    tag = '同步中';
  } else if (status.phase === 'offline') {
    tone = 'warn';
    iconName = 'cloud';
    title = '现在离线，连上网会自动再试';
    detail = status.pending ? '这段时间的修改已经留在本机，不会丢；网络恢复后会自动汇入共享账本。' : '本机账本完好，等网络恢复后再同步即可。';
    tag = '离线';
  } else if (status.phase === 'error') {
    tone = 'error';
    iconName = 'alert';
    title = '这次同步没有完成';
    detail = status.error || '稍后再试一次即可，本机账本不受影响。';
    tag = '待重试';
  } else if (paused) {
    tone = 'paused';
    iconName = 'clock';
    title = '自动同步已暂停';
    detail = status.pending ? '还有修改等待同步，准备好时点「立即同步」就好。' : '需要时点「立即同步」，把两边的修改汇到一起。';
    tag = '已暂停';
  } else if (status.pending) {
    tone = 'idle';
    iconName = 'refresh';
    title = '还有修改等待同步';
    detail = '点击「立即同步」，或者等自动同步把它们送上去。';
    tag = '待同步';
  }
  const lastSync = lastSyncText(status.lastSyncedAt);
  const statusDisabled = syncing || busy;
  return [
    '<section class="sync-lockup" aria-labelledby="sync-lockup-title">',
    '<div class="sync-lockup-top">',
    '<span class="sync-lockup-kicker"><i class="sync-live-dot"></i>已连接共享账本</span>',
    `<span class="sync-lockup-icon" aria-hidden="true">${icon('shield', 'icon', 22)}</span>`,
    '</div>',
    '<h2 id="sync-lockup-title">两个人，<br>同一本账。</h2>',
    '<p class="sync-lockup-desc">账本内容在这里加密后才会离开设备；云端只存一份看不懂的密文。这是独属于你们的空间。</p>',
    '<div class="sync-lockup-meta">',
    `<div><span>上次同步</span><strong>${esc(lastSync)}</strong></div>`,
    `<div><span>自动同步</span><strong>${paused ? '已暂停' : '已开启'}</strong></div>`,
    `<div><span>这本账里</span><strong>${state.entries.length} 笔 · ${state.trips.length} 段行程</strong></div>`,
    '</div>',
    '</section>',
    `<section class="card sync-status-card is-${tone}" aria-live="polite">`,
    `<span class="sync-status-icon" aria-hidden="true">${icon(iconName, 'icon', 21)}</span>`,
    `<div class="sync-status-copy"><div class="sync-status-heading"><strong>${esc(title)}</strong><span class="sync-status-tag">${esc(tag)}</span></div><p>${esc(detail)}</p></div>`,
    '</section>',
    '<div class="sync-actions">',
    `<button class="btn btn-primary sync-now-btn" type="button" data-action="sync-now"${statusDisabled ? ' disabled' : ''}>${icon('refresh', 'icon', 18)}${syncing ? '同步中…' : '立即同步'}</button>`,
    autoToggleHtml(status),
    '</div>',
    inviteCardHtml(inviteCode, status, busy),
    helpHtml(),
    '<div class="sync-danger-zone">',
    `<button class="btn btn-danger-soft btn-full sync-disconnect" type="button" data-action="sync-disconnect"${statusDisabled ? ' disabled' : ''}>${icon('x', 'icon', 17)}断开这台设备的同步</button>`,
    '<p class="field-hint">只是断开这台设备与共享账本的连接，不会删除本机或云端的账本；以后仍可用同一个邀请口令重新加入。</p>',
    '</div>',
  ].join('');
}

function disconnectedHtml(syncError, status, busy, joinDraft) {
  const broken = status.phase === 'error';
  const createBusy = busy === 'create';
  const joinBusy = busy === 'join';
  return [
    errorBanner(syncError, { reset: broken && !syncError }),
    welcomeHtml(),
    '<section class="sync-start" aria-labelledby="sync-start-title">',
    '<div class="sync-section-heading"><p class="eyebrow">第一次使用</p><h2 id="sync-start-title">选一种方式开始</h2></div>',
    '<article class="card sync-option sync-option-primary" aria-labelledby="sync-create-title">',
    '<div class="sync-option-top"><span class="sync-step">01</span><span class="sync-option-icon" aria-hidden="true">' + icon('plus', 'icon', 21) + '</span></div>',
    '<h2 id="sync-create-title">从这台设备开始</h2>',
    '<p class="sync-option-sub">把这台设备现在的账本，作为你们共同的第一版。创建后会得到一串只属于你们的邀请口令，把口令发给另一半。</p>',
    `<button class="btn btn-primary btn-full sync-create-btn" type="button" data-action="sync-create"${busy ? ' disabled' : ''}>${icon('plus', 'icon', 18)}${createBusy ? '正在生成邀请口令…' : '创建共享账本'}</button>`,
    '</article>',
    '<div class="sync-or" aria-hidden="true"><span></span><em>或</em><span></span></div>',
    '<article class="card sync-option" aria-labelledby="sync-join-title">',
    '<div class="sync-option-top"><span class="sync-step">02</span><span class="sync-option-icon sync-option-icon-warm" aria-hidden="true">' + icon('link', 'icon', 21) + '</span></div>',
    '<h2 id="sync-join-title">加入对方的账本</h2>',
    '<p class="sync-option-sub">已经收到 TA 的邀请口令？粘贴在这里。这台设备已有的记录会保留，并和共享账本合并。</p>',
    '<form class="sync-join-form" data-form="sync-join" novalidate autocomplete="off">',
    '<label class="sr-only" for="sync-invite-code">邀请口令</label>',
    `<textarea class="input sync-invite-input" id="sync-invite-code" name="inviteCode" rows="3" placeholder="在这里粘贴 YT1. 开头的邀请口令" spellcheck="false" autocapitalize="off" autocomplete="off" required${busy ? ' disabled' : ''}>${esc(joinDraft || '')}</textarea>`,
    `<button class="btn btn-secondary btn-full sync-join-btn" type="submit"${busy ? ' disabled' : ''}>${joinBusy ? '正在解开并合并…' : '加入共享账本'}</button>`,
    '</form>',
    '</article>',
    '</section>',
    '<section class="sync-points" aria-label="云同步的两个约定">',
    '<article class="card sync-point">',
    `<span class="sync-point-icon" aria-hidden="true">${icon('shield', 'icon', 20)}</span>`,
    '<div><h3>云端只存一把锁</h3><p>邀请口令在本机变成密钥，不会上传。服务端只保存加密后的密文，看不到你们的账本。</p></div>',
    '</article>',
    '<article class="card sync-point">',
    `<span class="sync-point-icon sync-point-icon-warm" aria-hidden="true">${icon('refresh', 'icon', 20)}</span>`,
    '<div><h3>离线也照常记账</h3><p>修改先留在本机，等网络回来再同步。两个人各记各的，不同的记录会自动合并。</p></div>',
    '</article>',
    '</section>',
    helpHtml(),
  ].join('');
}

export function renderSync({ state, syncStatus, syncBusy = null, syncError = '', syncJoinDraft = '' }) {
  const status = syncStatus || { connected: false, phase: 'disconnected' };
  const connected = Boolean(status.connected);
  const error = syncError || (!connected && status.phase === 'error' ? status.error : '');
  return [
    '<div class="page page-sync">',
    subpageBar('云同步', { backHref: '#/me' }),
    '<p class="sync-lead">' + (connected
      ? '各自生活，同一本账。每一次记下，都在向彼此靠近一点。'
      : '把两台设备，接成同一本账。各自记下的每一笔，都会在云端相遇。') + '</p>',
    connected ? connectedHtml(state, status, syncBusy) : disconnectedHtml(error, status, syncBusy, syncJoinDraft),
    '</div>',
  ].join('');
}
