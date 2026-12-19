/** 轻提示与确认弹窗。 */

import { esc, focusWithoutScroll } from './dom.js';

/** 底部轻提示；消息始终作为纯文本插入。 */
export function showToast(message, tone = 'success') {
  let region = document.getElementById('toast-region');
  if (!region) {
    region = document.createElement('div');
    region.id = 'toast-region';
    region.className = 'toast-region';
    region.setAttribute('aria-live', 'polite');
    document.body.appendChild(region);
  }
  const toast = document.createElement('div');
  toast.className = `toast toast-${tone === 'error' ? 'error' : 'success'}`;
  toast.setAttribute('role', 'status');
  toast.textContent = message;
  // 一次只保留最新一条提示，连续操作时不会叠成一摞挡住内容或底部导航。
  region.replaceChildren(toast);
  setTimeout(() => toast.remove(), 3200);
}

/**
 * 应用内确认弹窗，返回 Promise<boolean>。
 * 危险操作用 tone: 'danger'（默认聚焦「取消」）。
 */
export function confirmDialog({
  title,
  message = '',
  confirmText = '确定',
  cancelText = '取消',
  tone = 'primary',
}) {
  return new Promise((resolve) => {
    const previousFocus = document.activeElement;
    const overlay = document.createElement('div');
    overlay.className = 'modal-backdrop';
    const confirmClass = tone === 'danger' ? 'btn btn-danger' : 'btn btn-primary';
    overlay.innerHTML = [
      '<div class="modal-card" role="alertdialog" aria-modal="true" aria-labelledby="app-modal-title" aria-describedby="app-modal-message">',
      `<h2 class="modal-title" id="app-modal-title">${esc(title)}</h2>`,
      `<p class="modal-message" id="app-modal-message">${esc(message)}</p>`,
      '<div class="modal-actions">',
      `<button type="button" class="btn btn-secondary" data-modal-cancel>${esc(cancelText)}</button>`,
      `<button type="button" class="${confirmClass}" data-modal-confirm>${esc(confirmText)}</button>`,
      '</div>',
      '</div>',
    ].join('');
    let finished = false;
    const cancelButton = overlay.querySelector('[data-modal-cancel]');
    const confirmButton = overlay.querySelector('[data-modal-confirm]');

    function onKeydown(event) {
      if (event.key === 'Escape') {
        event.preventDefault();
        finish(false);
      } else if (event.key === 'Tab') {
        const first = tone === 'danger' ? cancelButton : confirmButton;
        const second = tone === 'danger' ? confirmButton : cancelButton;
        event.preventDefault();
        if (document.activeElement === first) second.focus();
        else first.focus();
      }
    }

    function finish(result) {
      if (finished) return;
      finished = true;
      document.removeEventListener('keydown', onKeydown);
      document.documentElement.classList.remove('modal-open');
      overlay.remove();
      focusWithoutScroll(previousFocus);
      resolve(result);
    }

    overlay.addEventListener('click', (event) => {
      if (event.target === overlay || event.target.closest('[data-modal-cancel]')) finish(false);
      else if (event.target.closest('[data-modal-confirm]')) finish(true);
    });
    document.addEventListener('keydown', onKeydown);
    document.documentElement.classList.add('modal-open');
    document.body.appendChild(overlay);
    focusWithoutScroll(tone === 'danger' ? cancelButton : confirmButton);
  });
}

/** 只有一个「知道了」按钮的提示弹窗，用于显示无法继续时的详细原因。 */
export function alertDialog({ title, message = '', confirmText = '知道了' }) {
  return new Promise((resolve) => {
    const previousFocus = document.activeElement;
    const overlay = document.createElement('div');
    overlay.className = 'modal-backdrop';
    overlay.innerHTML = [
      '<div class="modal-card" role="alertdialog" aria-modal="true" aria-labelledby="app-alert-title" aria-describedby="app-alert-message">',
      `<h2 class="modal-title" id="app-alert-title">${esc(title)}</h2>`,
      `<p class="modal-message" id="app-alert-message">${esc(message)}</p>`,
      '<div class="modal-actions">',
      `<button type="button" class="btn btn-primary" data-alert-confirm>${esc(confirmText)}</button>`,
      '</div>',
      '</div>',
    ].join('');
    const button = overlay.querySelector('[data-alert-confirm]');
    let finished = false;
    function finish() {
      if (finished) return;
      finished = true;
      document.removeEventListener('keydown', onKeydown);
      document.documentElement.classList.remove('modal-open');
      overlay.remove();
      focusWithoutScroll(previousFocus);
      resolve();
    }
    function onKeydown(event) {
      if (event.key === 'Escape') {
        event.preventDefault();
        finish();
      } else if (event.key === 'Tab') {
        event.preventDefault();
        button.focus();
      }
    }
    overlay.addEventListener('click', (event) => {
      if (event.target === overlay || event.target.closest('[data-alert-confirm]')) finish();
    });
    document.addEventListener('keydown', onKeydown);
    document.documentElement.classList.add('modal-open');
    document.body.appendChild(overlay);
    focusWithoutScroll(button);
  });
}
