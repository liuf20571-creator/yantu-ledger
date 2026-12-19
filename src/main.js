/**
 * 启动入口：读取本机账本，决定是进入应用、首次落盘，还是显示恢复界面。
 * 账本数据损坏时绝不自动重置，先把原始内容留在原处，让用户决定下一步。
 */

import { createInitialState } from './core/model.js';
import {
  createStore,
  getDefaultAdapter,
} from './core/storage.js';
import { App } from './ui/app.js';
import {
  downloadText,
  esc,
  fileStamp,
} from './ui/dom.js';
import { confirmDialog } from './ui/feedback.js';

const root = document.getElementById('app');

function startApp(store) {
  const app = new App(root, store);
  app.start();
  return app;
}

function renderFatal(error) {
  console.error(error);
  if (!root) return;
  root.innerHTML = [
    '<main class="boot-screen">',
    '<div class="boot-card">',
    '<div class="brand-seal boot-seal" aria-hidden="true">途</div>',
    '<p class="eyebrow">无法启动</p>',
    '<h1 class="boot-title">账本没能打开</h1>',
    '<p class="recovery-copy">页面在准备时遇到了意外。你的账本仍保存在这台设备的浏览器里，可以先重新加载再试。</p>',
    '<div class="recovery-actions">',
    '<button type="button" class="btn btn-primary btn-block" data-boot-reload>重新加载</button>',
    '</div>',
    '</div>',
    '</main>',
  ].join('');
  const button = root.querySelector('[data-boot-reload]');
  if (button) button.addEventListener('click', () => window.location.reload());
}

function recoveryHtml(result) {
  const reasons = Array.isArray(result.errors) && result.errors.length > 0
    ? result.errors
    : ['本机保存的数据没有通过读取检查。'];
  const items = reasons.map((reason) => `<li>${esc(reason)}</li>`).join('');
  return [
    '<main class="boot-screen">',
    '<div class="boot-card recovery-card">',
    '<div class="brand-seal boot-seal" aria-hidden="true">途</div>',
    '<p class="eyebrow">需要你看一眼</p>',
    '<h1 class="boot-title">账本暂时打不开</h1>',
    '<p class="recovery-copy">保存在这台设备里的账本没有通过读取校验。为了不覆盖原有数据，沿途记账没有自动重置，也没有改动原始内容。</p>',
    `<ul class="recovery-errors">${items}</ul>`,
    '<div class="recovery-actions">',
    '<button type="button" class="btn btn-secondary btn-block" data-recover-download>下载原始数据</button>',
    '<button type="button" class="btn btn-danger-soft btn-block" data-recover-reset>用新账本重新开始</button>',
    '</div>',
    '<p class="recovery-note">建议先下载并保存原始数据。选择重新开始后，这台设备上的旧数据会被新账本替换，无法再从应用内恢复。</p>',
    '</div>',
    '</main>',
  ].join('');
}

function showRecovery(result, adapter) {
  root.innerHTML = recoveryHtml(result);

  const downloadButton = root.querySelector('[data-recover-download]');
  const resetButton = root.querySelector('[data-recover-reset]');
  let working = false;

  downloadButton.addEventListener('click', () => {
    try {
      downloadText(
        `yantu-ledger-raw-${fileStamp()}.txt`,
        typeof result.raw === 'string' ? result.raw : String(result.raw ?? ''),
        'text/plain;charset=utf-8',
      );
    } catch (error) {
      console.error(error);
    }
  });

  resetButton.addEventListener('click', async () => {
    if (working) return;
    working = true;
    resetButton.disabled = true;
    let confirmed = false;
    try {
      confirmed = await confirmDialog({
        title: '用新账本重新开始？',
        message: '原来无法读取的数据会被新账本替换，且无法恢复。如果还需要保留，请先取消并下载原始数据。',
        confirmText: '确认重新开始',
        cancelText: '先不重置',
        tone: 'danger',
      });
    } catch (error) {
      console.error(error);
    }
    if (!confirmed) {
      working = false;
      resetButton.disabled = false;
      return;
    }
    try {
      const fresh = createInitialState();
      const store = createStore(fresh, adapter);
      // 即便写入失败也保留内存中的新账本并进入应用；顶部横幅会说明数据尚未落盘。
      store.commit(fresh);
      startApp(store);
    } catch (error) {
      renderFatal(error);
    }
  });
}

function boot() {
  if (!root) throw new Error('没有找到应用挂载节点。');
  const adapter = getDefaultAdapter();
  const result = adapter.load();

  if (result.status === 'ok') {
    if (Array.isArray(result.warnings) && result.warnings.length > 0) {
      console.warn('账本已读取，但有少量提示：', result.warnings);
    }
    startApp(createStore(result.state, adapter));
  } else if (result.status === 'unavailable') {
    const fresh = createInitialState();
    const store = createStore(fresh, adapter);
    // 触发一次写入失败，让应用顶部的持久化提示横幅得以显示，数据仅暂存在当前页面。
    store.commit(fresh);
    startApp(store);
  } else if (result.status === 'corrupt') {
    showRecovery(result, adapter);
  } else {
    // status === 'new'：首次使用，创建属于这台设备的第一本账本并立即落盘。
    const store = createStore(result.state, adapter);
    store.commit(result.state);
    startApp(store);
  }
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  if (location.protocol !== 'https:' && location.protocol !== 'http:') return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch((error) => {
      console.warn('离线缓存没有启用，不影响当前记账。', error);
    });
  });
}

try {
  boot();
  registerServiceWorker();
} catch (error) {
  renderFatal(error);
}
