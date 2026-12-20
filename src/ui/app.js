import {
  addEntry,
  addOption,
  addTrip,
  createInitialState,
  deleteEntry,
  deleteOption,
  deleteTrip,
  findTripForDate,
  getCityColor,
  getTripCityIdForDate,
  OPTION_META,
  setCategoryBudget,
  setMonthlyBudget,
  updateEntry,
  updateOption,
  updateTrip,
  validateEntry,
  validateTrip,
  ValidationError,
} from '../core/model.js';
import {
  formatYuan,
  parseOptionalYuan,
  parseYuan,
} from '../core/money.js';
import {
  addDaysKey,
  formatDateCN,
  isDateKey,
  isMonthKey,
  todayKey,
} from '../core/dates.js';
import { validateTogetherRange } from '../core/together.js';
import {
  addAnniversary,
  deleteAnniversary,
  getAnniversaryById,
  setTogetherSince,
  updateAnniversary,
  validateAnniversary,
  validateTogetherSince,
} from '../core/story.js';
import { buildCsv } from '../core/csv.js';
import { parseBackup, serializeBackup } from '../core/backup.js';
import { createSyncManager } from '../core/sync-manager.js';
import { buildHash, parseHash } from './router.js';
import { downloadText, esc, fileStamp } from './dom.js';
import { icon } from './icons.js';
import { alertDialog, confirmDialog, showToast } from './feedback.js';
import {
  cityQuickHtml,
  getCitySearchResult,
  payerChoicesHtml,
  renderEntryPage,
} from './pages/entry.js';
import { renderHome } from './pages/home.js';
import { renderLedger } from './pages/ledger.js';
import { renderStats } from './pages/stats.js';
import {
  itineraryEditorHtml,
  renderTripDetail,
  renderTripForm,
  renderTrips,
} from './pages/trips.js';
import { renderBudget } from './pages/budget.js';
import { renderMe } from './pages/profile.js';
import { renderOptions } from './pages/options.js';
import { renderTogether } from './pages/together.js';
import { renderAnniversaryForm, renderTimeline } from './pages/timeline.js';
import { renderSync } from './pages/sync.js';
import { payerAvatarHtml, processPayerAvatarFile } from './payer-avatar.js';

const TITLES = {
  home: '首页',
  ledger: '明细',
  add: '记一笔',
  edit: '编辑流水',
  stats: '统计',
  trips: '行程账本',
  together: '相聚日历',
  timeline: '相处时间线',
  anniversaryNew: '添加纪念日',
  anniversaryEdit: '编辑纪念日',
  tripNew: '新建行程',
  tripEdit: '编辑行程',
  tripDetail: '行程详情',
  budget: '预算设置',
  me: '我的',
  options: '分类与选项',
  sync: '云同步',
};

/** 这些页面没有未保存的输入，可以在收到云端更新后就地重绘。 */
const LIVE_RERENDER_ROUTES = new Set([
  'home', 'ledger', 'stats', 'trips', 'tripDetail', 'together', 'timeline', 'budget', 'me', 'options', 'sync',
]);

const FOCUS_BY_ERROR = {
  amountCents: '[name="amount"]',
  date: '[name="date"]',
  categoryId: '[data-category-grid] .cat-option',
  cityId: '[data-picker-search]',
  payerId: '[data-payer-choices] .chip',
  payerNew: '[data-payer-new]',
  tripId: '[name="tripId"]',
  note: '[name="note"]',
  name: '[name="name"]',
  startDate: '[name="startDate"]',
  endDate: '[name="endDate"]',
  budgetCents: '[name="budget"]',
  budget: '[name="budget"]',
  colorId: '[name="colorId"]',
  range: '[name="from"]',
  emoji: '[name="emoji"]',
  avatar: '[data-payer-avatar-file]',
  togetherSince: '[name="togetherSince"]',
};

function isSafeReturnPath(value) {
  return typeof value === 'string' && value.startsWith('/') && !value.startsWith('//') && !value.includes('#');
}

function notFoundHtml() {
  return [
    '<div class="page page-not-found">',
    '<div class="not-found-card">',
    '<div class="not-found-seal" aria-hidden="true">途</div>',
    '<p class="eyebrow">404 · 偏离了路线</p>',
    '<h1>这条路暂时没有风景</h1>',
    '<p>页面可能已经搬走了。回到首页，继续记下今天的账吧。</p>',
    `<a class="btn btn-primary" href="#/home">${icon('home', 'icon', 19)}回到首页</a>`,
    '</div>',
    '</div>',
  ].join('');
}

function errorHtml() {
  return [
    '<div class="page page-not-found">',
    '<div class="not-found-card">',
    '<div class="not-found-seal" aria-hidden="true">!</div>',
    '<p class="eyebrow">出了点小状况</p>',
    '<h1>这一页没有画出来</h1>',
    '<p>刷新一下试试。你的账本数据仍然保存在这台设备里。</p>',
    `<a class="btn btn-primary" href="#/home">${icon('home', 'icon', 19)}回到首页</a>`,
    '</div>',
    '</div>',
  ].join('');
}

export class App {
  constructor(root, store, options = {}) {
    this.root = root;
    this.store = store;
    this.view = null;
    this.banner = null;
    this.route = parseHash('#/home');
    this.currentHash = '#/home';
    this.dirty = false;
    this.focusAfterRender = null;
    this.sync = options.syncManager === undefined
      ? createSyncManager({ store })
      : options.syncManager;
    this.syncBusy = null;
    this.syncActionError = '';
    this.syncJoinDraft = '';
    this.syncUnsubscribe = null;
    this.syncPollTimer = null;
    this.syncOnlineHandler = null;
    this.syncVisibilityHandler = null;
  }

  get state() {
    return this.store.getState();
  }

  start() {
    this.root.innerHTML = '<div id="persist-banner" class="persist-banner" role="alert" hidden></div><main id="view" class="view" tabindex="-1"></main>';
    this.view = this.root.querySelector('#view');
    this.banner = this.root.querySelector('#persist-banner');
    if (!location.hash || location.hash === '#') {
      history.replaceState(null, '', '#/home');
    }
    this.currentHash = location.hash || '#/home';
    this.root.addEventListener('click', (event) => this.onClick(event));
    this.root.addEventListener('submit', (event) => this.onSubmit(event));
    this.root.addEventListener('input', (event) => this.onInput(event));
    this.root.addEventListener('change', (event) => this.onChange(event));
    window.addEventListener('hashchange', () => this.onHashChange());
    window.addEventListener('beforeunload', (event) => {
      if (!this.dirty) return;
      event.preventDefault();
      event.returnValue = '';
    });
    if (this.sync) {
      this.sync.onStateApplied = ({ applied } = {}) => this.onSyncStateApplied(Boolean(applied));
      this.syncUnsubscribe = this.sync.subscribe((status) => this.onSyncStatus(status));
    }
    this.render();
    this.updateStorageBanner();
    this.startSyncBackground();
    this.bootstrapSync();
  }

  /**
   * 自动同步既包括本机修改后的延迟推送，也包括定期拉取、网络恢复和回到前台时的检查。
   * 这样另一半的新修改不必等本机也发生一次修改才会出现。
   */
  startSyncBackground() {
    if (!this.sync || this.syncPollTimer !== null) return;
    const pull = () => {
      const status = this.sync?.getStatus();
      if (!status?.connected || !status.autoSync) return;
      this.sync.syncNow('background').catch(() => {});
    };
    this.syncPollTimer = window.setInterval(pull, 20000);
    this.syncOnlineHandler = pull;
    this.syncVisibilityHandler = () => {
      if (document.visibilityState === 'visible') pull();
    };
    window.addEventListener('online', this.syncOnlineHandler);
    document.addEventListener('visibilitychange', this.syncVisibilityHandler);
  }

  async bootstrapSync() {
    if (!this.sync) return;
    let status = null;
    try {
      status = await this.sync.init();
    } catch (error) {
      console.error('初始化云同步失败', error);
      return;
    }
    if (this.route.name === 'sync' && !this.syncBusy) this.render({ keepScroll: true });
    if (status?.connected && status.autoSync) {
      try {
        await this.sync.syncNow('startup');
      } catch {
        // 失败原因已经写入同步状态，同步页会自动显示。
      }
    }
  }

  onSyncStatus() {
    if (this.route.name !== 'sync' || this.syncBusy) return;
    this.render({ keepScroll: true });
  }

  onSyncStateApplied(applied) {
    if (!applied || !this.sync) return;
    if (this.route.name === 'sync') return;
    if (this.dirty || !LIVE_RERENDER_ROUTES.has(this.route.name)) {
      showToast('收到云端的新修改，已合并到本机；完成当前页面后就能看到');
      return;
    }
    this.render({ keepScroll: true });
    showToast('已合并云端的新修改，账本已更新');
  }

  updateStorageBanner() {
    if (!this.banner) return;
    const error = this.store.persistError;
    if (!error) {
      this.banner.hidden = true;
      this.banner.innerHTML = '';
      return;
    }
    this.banner.hidden = false;
    this.banner.innerHTML = [
      `<span class="persist-banner-icon" aria-hidden="true">${icon('alert', 'icon', 20)}</span>`,
      '<div><strong>修改暂存在当前页面，还没有写入本机</strong>',
      `<span>${esc(error)}。请先到「我的 → 数据安全」导出备份，再检查浏览器的存储空间或隐私设置。</span></div>`,
    ].join('');
  }

  persist(nextState) {
    const result = this.store.commit(nextState);
    this.updateStorageBanner();
    try {
      this.sync?.notifyLocalChange();
    } catch (error) {
      console.error('通知云同步失败', error);
    }
    return result;
  }

  render({ keepScroll = false } = {}) {
    this.currentHash = location.hash || '#/home';
    const route = parseHash(this.currentHash);
    const ctx = {
      state: this.state,
      route,
      params: route.params,
      today: todayKey(),
      syncStatus: this.sync?.getStatus() || null,
      syncBusy: this.syncBusy,
      syncError: this.syncActionError,
      syncJoinDraft: this.syncJoinDraft,
    };
    let html = '';
    let title = TITLES[route.name] || '沿途记账';
    try {
      switch (route.name) {
        case 'home': html = renderHome(ctx); break;
        case 'ledger': html = renderLedger(ctx); break;
        case 'add':
        case 'edit': html = renderEntryPage(ctx); break;
        case 'stats': html = renderStats(ctx); break;
        case 'together': html = renderTogether(this.state, route.params); break;
        case 'timeline': html = renderTimeline(ctx); break;
        case 'anniversaryNew':
        case 'anniversaryEdit': html = renderAnniversaryForm(ctx); break;
        case 'trips': html = renderTrips(ctx); break;
        case 'tripNew':
        case 'tripEdit': html = renderTripForm(ctx); break;
        case 'tripDetail': html = renderTripDetail(ctx); break;
        case 'budget': html = renderBudget(ctx); break;
        case 'me': html = renderMe(ctx); break;
        case 'options': html = renderOptions(ctx); break;
        case 'sync': html = renderSync(ctx); break;
        default: html = notFoundHtml(); title = '页面没有找到';
      }
    } catch (error) {
      console.error(error);
      html = errorHtml();
      title = '出了点小状况';
    }
    this.route = route;
    this.dirty = false;
    this.view.innerHTML = html;
    document.title = `${title} · 沿途记账`;
    if (!keepScroll) window.scrollTo(0, 0);
    const selector = this.focusAfterRender;
    this.focusAfterRender = null;
    if (selector) {
      const target = this.view.querySelector(selector);
      if (target) {
        try {
          target.focus({ preventScroll: true });
        } catch {
          target.focus();
        }
      }
    }
  }

  go(hash, { replace = false, keepScroll = false } = {}) {
    const target = hash.startsWith('#') ? hash : `#${hash}`;
    if (replace) {
      history.replaceState(null, '', target);
      this.currentHash = target;
      this.render({ keepScroll });
    } else if (location.hash === target || (!location.hash && target === '#/home')) {
      this.currentHash = target;
      this.render({ keepScroll });
    } else {
      location.hash = target;
    }
  }

  onHashChange() {
    const next = location.hash || '#/home';
    if (next === this.currentHash) return;
    if (this.dirty) {
      const leave = window.confirm('当前页面还有未保存的内容，确定离开吗？');
      if (!leave) {
        history.replaceState(null, '', this.currentHash);
        return;
      }
      this.dirty = false;
    }
    this.currentHash = next;
    this.render();
  }

  async confirmLeave(href) {
    const leave = await confirmDialog({
      title: '离开这个页面？',
      message: '还有未保存的内容，离开后这些修改会丢失。',
      confirmText: '离开',
      cancelText: '继续编辑',
    });
    if (!leave) return;
    this.dirty = false;
    this.go(href);
  }

  onClick(event) {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;
    const anchor = target.closest('a[href]');
    if (anchor) {
      const href = anchor.getAttribute('href');
      if (href && href.startsWith('#/') && this.dirty && href !== this.currentHash) {
        event.preventDefault();
        this.confirmLeave(href);
        return;
      }
    }
    const actionEl = target.closest('[data-action]');
    if (!actionEl || !this.view.contains(actionEl)) return;
    const action = actionEl.dataset.action;
    if (action) this.handleAction(action, actionEl, event);
  }

  async handleAction(action, el, event) {
    event.preventDefault();
    try {
      switch (action) {
        case 'select-category': this.selectCategory(el); break;
        case 'picker-pick-city': this.pickCity(el); break;
        case 'picker-pick-payer': this.pickPayer(el); break;
        case 'picker-add-city': await this.addCityInline(el); break;
        case 'toggle-payer-add': this.togglePayerAdd(el); break;
        case 'payer-add': await this.addPayerInline(el); break;
        case 'delete-entry': await this.deleteEntryAction(el); break;
        case 'select-calendar-day': this.selectCalendarDay(el); break;
        case 'select-together-day': this.selectTogetherDay(el); break;
        case 'delete-trip': await this.deleteTripAction(el); break;
        case 'itinerary-clear': this.itineraryClear(el); break;
        case 'clear-together-since': await this.clearTogetherSince(); break;
        case 'delete-anniversary': await this.deleteAnniversaryAction(el); break;
        case 'delete-option': await this.deleteOptionAction(el); break;
        case 'payer-avatar-remove': this.removePayerAvatar(el); break;
        case 'export-csv': this.exportCsv(); break;
        case 'export-backup': this.exportBackup(); break;
        case 'pick-restore': this.pickRestore(); break;
        case 'clear-data': await this.clearData(); break;
        case 'sync-create': await this.createSharedLedgerAction(); break;
        case 'sync-copy-invite': await this.copyInviteCode(); break;
        case 'sync-now': await this.syncNowAction(); break;
        case 'sync-toggle-auto': this.toggleAutoSync(); break;
        case 'sync-disconnect': await this.disconnectSyncAction(); break;
        case 'sync-reset-local': this.resetSyncSettings(); break;
        default: break;
      }
    } catch (error) {
      this.unexpected(error);
    }
  }

  unexpected(error) {
    if (error instanceof ValidationError) {
      showToast(error.message || '输入有误', 'error');
      return;
    }
    console.error(error);
    showToast('操作没有完成，请再试一次', 'error');
  }

  setFieldError(form, key, message) {
    const slot = [...form.querySelectorAll('[data-error-for]')].find((node) => node.dataset.errorFor === key);
    if (!slot) return;
    slot.textContent = message || '';
    slot.hidden = !message;
  }

  clearFieldError(form, key) {
    this.setFieldError(form, key, '');
  }

  showFormErrors(form, errors) {
    for (const slot of form.querySelectorAll('[data-error-for]')) {
      const message = errors[slot.dataset.errorFor] || '';
      slot.textContent = message;
      slot.hidden = !message;
    }
    for (const key of Object.keys(errors)) {
      if (!errors[key]) continue;
      const selector = FOCUS_BY_ERROR[key] || `[name="${key}"]`;
      let field = null;
      try {
        field = form.querySelector(selector);
      } catch {
        field = null;
      }
      if (field) {
        try {
          field.focus({ preventScroll: false });
        } catch {
          field.focus();
        }
        break;
      }
    }
  }

  // ---- 记一笔表单：分类、城市搜索/新增、付款人新增 --------------------------

  async changePayerAvatarFile(input) {
    const form = input.closest('form');
    if (!form || form.dataset.avatarBusy === '1') return;
    const file = input.files?.[0];
    if (!file) return;
    form.dataset.avatarBusy = '1';
    const status = form.querySelector('[data-payer-avatar-status]');
    const submitButtons = [...form.querySelectorAll('button[type="submit"]')];
    for (const button of submitButtons) button.disabled = true;
    if (status) status.textContent = '正在读取并裁切图片…';
    try {
      const result = await processPayerAvatarFile(file);
      if (!result.ok) {
        this.setFieldError(form, 'avatar', result.error);
        if (status) status.textContent = '';
        showToast(result.error, 'error');
        return;
      }
      const hidden = form.querySelector('[data-payer-avatar-value]');
      const preview = form.querySelector('[data-payer-avatar-preview]');
      if (hidden) hidden.value = result.dataUrl;
      if (preview) preview.innerHTML = payerAvatarHtml({ avatar: result.dataUrl }, { size: 'lg' });
      const remove = form.querySelector('[data-action="payer-avatar-remove"]');
      if (remove) remove.hidden = false;
      const pickText = form.querySelector('[data-payer-avatar-pick-text]');
      if (pickText) pickText.textContent = '更换图片';
      this.clearFieldError(form, 'avatar');
      if (status) status.textContent = '新头像已准备好，保存后生效。';
      this.dirty = true;
    } catch (error) {
      this.unexpected(error);
    } finally {
      delete form.dataset.avatarBusy;
      for (const button of submitButtons) button.disabled = false;
      input.value = '';
    }
  }

  removePayerAvatar(el) {
    const form = el.closest('form');
    if (!form) return;
    const hidden = form.querySelector('[data-payer-avatar-value]');
    const preview = form.querySelector('[data-payer-avatar-preview]');
    const input = form.querySelector('[data-payer-avatar-file]');
    if (hidden) hidden.value = '';
    if (preview) preview.innerHTML = payerAvatarHtml(null, { size: 'lg' });
    el.hidden = true;
    if (input) input.value = '';
    const pickText = form.querySelector('[data-payer-avatar-pick-text]');
    if (pickText) pickText.textContent = '选择图片';
    const status = form.querySelector('[data-payer-avatar-status]');
    if (status) status.textContent = '将使用默认头像，保存后生效。';
    this.clearFieldError(form, 'avatar');
    this.dirty = true;
  }

  entryForm(el) {
    return el.closest('form[data-form="entry"]');
  }

  selectCategory(el) {
    const form = this.entryForm(el);
    if (!form) return;
    const value = el.dataset.value || '';
    for (const button of form.querySelectorAll('[data-category-id]')) {
      button.setAttribute('aria-pressed', String(button.dataset.categoryId === value));
    }
    const hidden = form.querySelector('input[name="categoryId"]');
    if (hidden) hidden.value = value;
    this.dirty = true;
    this.clearFieldError(form, 'categoryId');
  }

  updateCitySearch(form, rawQuery) {
    const picker = form.querySelector('[data-city-picker]');
    if (!picker) return;
    const hidden = picker.querySelector('input[name="cityId"]');
    const selectedId = hidden ? hidden.value : '';
    const result = getCitySearchResult(this.state, rawQuery, selectedId);
    const results = picker.querySelector('[data-picker-results]');
    const addRow = picker.querySelector('[data-picker-add-row]');
    const candidate = picker.querySelector('[data-picker-candidate]');
    if (results) {
      results.innerHTML = result.html;
      results.hidden = !String(rawQuery || '').trim();
    }
    if (candidate) candidate.textContent = result.candidate;
    if (addRow) addRow.hidden = !result.showAdd;
  }

  setCitySelection(form, rawId) {
    const picker = form.querySelector('[data-city-picker]');
    if (!picker) return;
    const city = this.state.cities.find((item) => item.id === rawId) || null;
    const id = city ? city.id : '';
    const hidden = picker.querySelector('input[name="cityId"]');
    if (hidden) hidden.value = id;
    const quick = picker.querySelector('[data-city-quick]');
    if (quick) quick.innerHTML = cityQuickHtml(this.state, id || null);
    const search = picker.querySelector('[data-picker-search]');
    if (search) search.value = '';
    const results = picker.querySelector('[data-picker-results]');
    if (results) {
      results.innerHTML = '';
      results.hidden = true;
    }
    const addRow = picker.querySelector('[data-picker-add-row]');
    if (addRow) addRow.hidden = true;
    const candidate = picker.querySelector('[data-picker-candidate]');
    if (candidate) candidate.textContent = '';
    const label = picker.querySelector('[data-city-selected-label]');
    if (label) label.textContent = city ? city.name : '未指定城市';
    this.dirty = true;
  }

  pickCity(el) {
    const form = this.entryForm(el);
    if (!form) return;
    delete form.dataset.autoCityId;
    delete form.dataset.autoBaseCity;
    this.setCitySelection(form, el.dataset.value || '');
    this.updateAutoCityHint(form);
    this.clearFieldError(form, 'cityId');
  }

  pickPayer(el) {
    const form = this.entryForm(el);
    if (!form) return;
    const value = el.dataset.value || '';
    for (const button of form.querySelectorAll('[data-payer-choices] [data-action="picker-pick-payer"]')) {
      button.setAttribute('aria-pressed', String(button.dataset.value === value));
    }
    const hidden = form.querySelector('input[name="payerId"]');
    if (hidden) hidden.value = value;
    this.dirty = true;
    this.clearFieldError(form, 'payerId');
  }

  async addCityInline(el) {
    const form = this.entryForm(el);
    if (!form) return;
    const search = form.querySelector('[data-picker-search]');
    const name = search ? search.value.trim() : '';
    try {
      const { item, state } = addOption(this.state, 'city', { name });
      const persisted = this.persist(state);
      delete form.dataset.autoCityId;
      delete form.dataset.autoBaseCity;
      this.setCitySelection(form, item.id);
      this.updateAutoCityHint(form);
      this.clearFieldError(form, 'cityId');
      if (persisted.ok) showToast(`已添加城市「${item.name}」`);
      else showToast('城市已加到当前页面，但还没写入本机，请先导出备份', 'error');
    } catch (error) {
      if (error instanceof ValidationError) {
        this.setFieldError(form, 'cityId', error.errors.name || error.errors.id || error.message);
        if (search) search.focus();
      } else {
        throw error;
      }
    }
  }

  togglePayerAdd(el) {
    const form = this.entryForm(el);
    if (!form) return;
    const row = form.querySelector('[data-payer-add-row]');
    if (!row) return;
    const willOpen = row.hidden;
    row.hidden = !willOpen;
    el.setAttribute('aria-expanded', String(willOpen));
    if (willOpen) {
      const input = row.querySelector('[data-payer-new]');
      if (input) input.focus();
    } else {
      this.clearFieldError(form, 'payerNew');
    }
  }

  async addPayerInline(el) {
    const form = this.entryForm(el);
    if (!form) return;
    const input = form.querySelector('[data-payer-new]');
    if (!input) return;
    const name = input.value.trim();
    try {
      const { item, state } = addOption(this.state, 'payer', { name });
      const persisted = this.persist(state);
      const hidden = form.querySelector('input[name="payerId"]');
      if (hidden) hidden.value = item.id;
      const choices = form.querySelector('[data-payer-choices]');
      if (choices) choices.innerHTML = payerChoicesHtml(this.state, item.id);
      input.value = '';
      const row = form.querySelector('[data-payer-add-row]');
      if (row) row.hidden = true;
      const toggle = form.querySelector('.payer-add-toggle');
      if (toggle) toggle.setAttribute('aria-expanded', 'false');
      this.clearFieldError(form, 'payerNew');
      this.clearFieldError(form, 'payerId');
      this.dirty = true;
      if (persisted.ok) showToast(`已添加付款人「${item.name}」`);
      else showToast('付款人已加到当前页面，但还没写入本机，请先导出备份', 'error');
    } catch (error) {
      if (error instanceof ValidationError) {
        this.setFieldError(form, 'payerNew', error.errors.name || error.errors.id || error.message);
        input.focus();
      } else {
        throw error;
      }
    }
  }

  applyDateToTrip(form) {
    const dateInput = form.querySelector('[name="date"]');
    const select = form.querySelector('select[name="tripId"]');
    if (!dateInput || !select) return;
    const date = dateInput.value;
    if (!isDateKey(date)) return;
    const matching = findTripForDate(this.state, date);
    select.value = matching ? matching.id : '';
    const autoCity = matching ? getTripCityIdForDate(this.state, matching, date) : null;
    this.applyAutoCity(form, autoCity);
    this.clearFieldError(form, 'date');
    this.clearFieldError(form, 'tripId');
  }

  applyTripToCity(form) {
    const dateInput = form.querySelector('[name="date"]');
    const select = form.querySelector('select[name="tripId"]');
    if (!dateInput || !select) return;
    const date = dateInput.value;
    const trip = this.state.trips.find((item) => item.id === select.value);
    const cityId = trip && isDateKey(date) ? getTripCityIdForDate(this.state, trip, date) : null;
    this.applyAutoCity(form, cityId);
    this.clearFieldError(form, 'tripId');
  }

  updateAutoCityHint(form) {
    const hint = form.querySelector('[data-auto-city-hint]');
    if (!hint) return;
    const city = this.state.cities.find((item) => item.id === (form.dataset.autoCityId || ''));
    hint.hidden = !city;
    hint.textContent = city ? `已按行程匹配：${city.name}。也可以改选其他城市，改选后不会再自动覆盖。` : '';
  }

  applyAutoCity(form, cityId) {
    const previousAuto = form.dataset.autoCityId || '';
    const hidden = form.querySelector('input[name="cityId"]');
    const currentCity = hidden ? hidden.value : '';
    if (cityId) {
      if (!currentCity || currentCity === previousAuto) {
        if (!previousAuto) form.dataset.autoBaseCity = currentCity;
        this.setCitySelection(form, cityId);
        form.dataset.autoCityId = cityId;
      } else {
        delete form.dataset.autoCityId;
      }
    } else {
      if (previousAuto && currentCity === previousAuto) {
        this.setCitySelection(form, form.dataset.autoBaseCity || '');
      }
      delete form.dataset.autoCityId;
    }
    this.updateAutoCityHint(form);
  }

  readTripItinerary(form) {
    const selects = [...form.querySelectorAll('[data-itinerary-date]')];
    if (selects.length === 0) return Array.isArray(form._itineraryDraft) ? form._itineraryDraft : [];
    const days = selects.map((select) => ({ date: select.dataset.itineraryDate, cityId: select.value }))
      .filter((day) => day.cityId);
    form._itineraryDraft = days;
    return days;
  }

  refreshTripItinerary(form) {
    const rows = [...form.querySelectorAll('[data-itinerary-row]')];
    for (const row of rows) {
      const select = row.querySelector('[data-itinerary-date]');
      const city = select ? this.state.cities.find((item) => item.id === select.value) : null;
      const color = city ? getCityColor(this.state, city.id) : null;
      row.classList.toggle('has-city', Boolean(city));
      const dot = row.querySelector('[data-itinerary-dot]');
      if (dot) dot.style.background = color ? color.value : '#d8cfc0';
    }
  }

  rerenderTripItinerary(form) {
    const startInput = form.querySelector('[name="startDate"]');
    const endInput = form.querySelector('[name="endDate"]');
    const editor = form.querySelector('[data-itinerary-editor]');
    if (!startInput || !endInput || !editor) return;
    const oldDates = new Set([...form.querySelectorAll('[data-itinerary-date]')].map((select) => select.dataset.itineraryDate));
    const itinerary = this.readTripItinerary(form);
    if (endInput.min !== startInput.value) {
      endInput.min = startInput.value;
      if (isDateKey(startInput.value) && isDateKey(endInput.value) && endInput.value < startInput.value) {
        endInput.value = startInput.value;
      }
    }
    const startDate = startInput.value;
    const endDate = endInput.value;
    const kept = itinerary.filter((day) => day.date >= startDate && day.date <= endDate);
    if (isDateKey(startDate) && isDateKey(endDate) && endDate >= startDate) {
      let cursor = startDate;
      while (cursor <= endDate) {
        if (!oldDates.has(cursor)) {
          const cityId = getTripCityIdForDate(this.state, { startDate, endDate, itinerary: kept }, cursor);
          if (cityId) kept.push({ date: cursor, cityId });
        }
        cursor = addDaysKey(cursor, 1);
      }
      kept.sort((a, b) => a.date.localeCompare(b.date));
    }
    form._itineraryDraft = kept;
    const next = itineraryEditorHtml(this.state, {
      startDate,
      endDate,
      itinerary: kept,
    });
    editor.outerHTML = next;
    form.dataset.itineraryStart = startDate;
    form.dataset.itineraryEnd = endDate;
    this.refreshTripItinerary(form);
  }

  itinerarySetAll(el, cityId) {
    const form = el.closest('form[data-form="trip"]');
    if (!form || !this.state.cities.some((city) => city.id === cityId)) return;
    for (const select of form.querySelectorAll('[data-itinerary-date]')) select.value = cityId;
    this.readTripItinerary(form);
    this.refreshTripItinerary(form);
    this.clearFieldError(form, 'itinerary');
    this.dirty = true;
  }

  itineraryClear(el) {
    const form = el.closest('form[data-form="trip"]');
    if (!form) return;
    for (const select of form.querySelectorAll('[data-itinerary-date]')) select.value = '';
    form._itineraryDraft = [];
    this.refreshTripItinerary(form);
    this.clearFieldError(form, 'itinerary');
    this.dirty = true;
  }

  // ---- 输入 / 选择 / 文件 ---------------------------------------------------

  onInput(event) {
    const target = event.target instanceof HTMLElement ? event.target : null;
    if (!target) return;
    if (target.closest('form[data-dirty-form]')) this.dirty = true;
    if (target.matches('[data-picker-search]')) {
      const form = target.closest('form[data-form="entry"]');
      if (form) this.updateCitySearch(form, target.value);
    }
    if (target.matches('form[data-form="entry"] textarea[name="note"]')) {
      const form = target.closest('form');
      const counter = form ? form.querySelector('[data-note-counter]') : null;
      if (counter) counter.textContent = `${target.value.length} / 200`;
    }
  }

  onChange(event) {
    const target = event.target instanceof HTMLElement ? event.target : null;
    if (!target) return;
    if (target.matches('[data-restore-input]')) {
      this.handleRestoreFile(target);
      return;
    }
    if (target.matches('[data-payer-avatar-file]')) {
      this.changePayerAvatarFile(target);
      return;
    }
    if (target.closest('form[data-dirty-form]')) this.dirty = true;
    if (target.matches('[data-nav-select]')) {
      if (target.value) this.go(target.value);
      return;
    }
    if (target.matches('form[data-form="entry"] [name="date"]')) {
      const form = target.closest('form');
      if (form && form.dataset.mode === 'add') this.applyDateToTrip(form);
      return;
    }
    if (target.matches('form[data-form="entry"] select[name="tripId"]')) {
      const form = target.closest('form');
      if (form && form.dataset.mode === 'add') this.applyTripToCity(form);
      return;
    }
    if (target.matches('form[data-form="trip"] [name="startDate"], form[data-form="trip"] [name="endDate"]')) {
      const form = target.closest('form');
      if (form) this.rerenderTripItinerary(form);
      return;
    }
    if (target.matches('form[data-form="trip"] [data-itinerary-date]')) {
      const form = target.closest('form');
      if (form) {
        this.readTripItinerary(form);
        this.refreshTripItinerary(form);
        this.clearFieldError(form, 'itinerary');
      }
      return;
    }
    if (target.matches('form[data-form="trip"] [data-itinerary-all]')) {
      const form = target.closest('form');
      if (form) {
        this.itinerarySetAll(form, target.value);
        target.value = '';
      }
      return;
    }
  }

  // ---- 提交流程 -------------------------------------------------------------

  async onSubmit(event) {
    const form = event.target;
    if (!(form instanceof HTMLFormElement)) return;
    const kind = form.dataset.form;
    if (!kind) return;
    event.preventDefault();
    try {
      switch (kind) {
        case 'entry': await this.submitEntry(form, event.submitter); break;
        case 'trip': await this.submitTrip(form); break;
        case 'budget-monthly': await this.submitMonthlyBudget(form); break;
        case 'budget-category': await this.submitCategoryBudget(form); break;
        case 'option-add': await this.submitOptionAdd(form); break;
        case 'option-edit': await this.submitOptionEdit(form); break;
        case 'ledger-filters': this.submitLedgerFilters(form); break;
        case 'together-range': this.submitTogetherRange(form); break;
        case 'together-since': this.submitTogetherSince(form); break;
        case 'anniversary': await this.submitAnniversary(form); break;
        case 'sync-join': await this.submitSyncJoin(form); break;
        default: break;
      }
    } catch (error) {
      this.unexpected(error);
    }
  }

  async submitEntry(form, submitter) {
    const mode = form.dataset.mode;
    const intent = submitter && submitter.value === 'again' ? 'again' : 'save';
    const valueOf = (name) => {
      const field = form.elements.namedItem(name);
      return field ? String(field.value ?? '') : '';
    };
    const parsed = parseYuan(valueOf('amount'));
    const draft = {
      amountCents: parsed.ok ? parsed.cents : 0,
      date: valueOf('date'),
      categoryId: valueOf('categoryId'),
      cityId: valueOf('cityId') || null,
      payerId: valueOf('payerId'),
      tripId: valueOf('tripId') || null,
      note: valueOf('note'),
    };
    const validation = validateEntry(this.state, draft);
    const errors = { ...validation.errors };
    if (!parsed.ok) errors.amountCents = parsed.error;
    if (Object.keys(errors).length > 0) {
      this.showFormErrors(form, errors);
      return;
    }
    try {
      let savedEntry;
      let nextState;
      if (mode === 'edit') {
        ({ entry: savedEntry, state: nextState } = updateEntry(this.state, form.dataset.entryId, draft));
      } else {
        ({ entry: savedEntry, state: nextState } = addEntry(this.state, draft));
      }
      const persisted = this.persist(nextState);
      this.dirty = false;
      const returnTo = this.route.params?.returnTo;
      const safeReturn = isSafeReturnPath(returnTo) ? returnTo : null;
      if (intent === 'again' && mode === 'add') {
        const params = {
          date: draft.date,
          cityId: draft.cityId || '',
          payerId: draft.payerId,
          tripId: draft.tripId || '',
        };
        if (safeReturn) params.returnTo = safeReturn;
        this.focusAfterRender = '#entry-amount';
        showToast(
          persisted.ok ? '已记下这笔，接着记下一笔' : '已暂存在当前页面，但还没写入本机，请先导出备份',
          persisted.ok ? 'success' : 'error',
        );
        this.go(buildHash('/add', params), { replace: true });
      } else {
        let target;
        if (safeReturn) target = `#${safeReturn}`;
        else if (mode === 'edit') target = buildHash('/ledger', { month: savedEntry.date.slice(0, 7) });
        else target = buildHash('/home', { month: savedEntry.date.slice(0, 7) });
        showToast(
          persisted.ok ? (mode === 'edit' ? '修改已保存' : '已记下这笔支出') : '已暂存在当前页面，但还没写入本机，请先导出备份',
          persisted.ok ? 'success' : 'error',
        );
        this.go(target);
      }
    } catch (error) {
      if (error instanceof ValidationError) this.showFormErrors(form, error.errors);
      else throw error;
    }
  }

  async submitTrip(form) {
    const valueOf = (name) => {
      const field = form.elements.namedItem(name);
      return field ? String(field.value ?? '') : '';
    };
    const budgetParsed = parseOptionalYuan(valueOf('budget'));
    const itinerary = this.readTripItinerary(form);
    const draft = {
      name: valueOf('name'),
      startDate: valueOf('startDate'),
      endDate: valueOf('endDate'),
      budgetCents: budgetParsed.ok ? budgetParsed.cents : null,
      colorId: valueOf('colorId'),
      itinerary,
    };
    const mode = form.dataset.mode;
    const validation = validateTrip(this.state, draft, { editingId: mode === 'edit' ? form.dataset.tripId : null });
    const errors = { ...validation.errors };
    if (!budgetParsed.ok) errors.budgetCents = budgetParsed.error;
    if (Object.keys(errors).length > 0) {
      this.showFormErrors(form, errors);
      return;
    }
    try {
      let savedTrip;
      let nextState;
      if (mode === 'edit') {
        ({ trip: savedTrip, state: nextState } = updateTrip(this.state, form.dataset.tripId, draft));
      } else {
        ({ trip: savedTrip, state: nextState } = addTrip(this.state, draft));
      }
      const persisted = this.persist(nextState);
      this.dirty = false;
      showToast(
        persisted.ok ? (mode === 'edit' ? '行程已更新' : '行程已创建') : '已暂存在当前页面，但还没写入本机，请先导出备份',
        persisted.ok ? 'success' : 'error',
      );
      this.go(buildHash(`/trips/${encodeURIComponent(savedTrip.id)}`));
    } catch (error) {
      if (error instanceof ValidationError) this.showFormErrors(form, error.errors);
      else throw error;
    }
  }

  async submitTogetherSince(form) {
    const field = form.elements.namedItem('togetherSince');
    const raw = field ? String(field.value ?? '') : '';
    const validation = validateTogetherSince(raw, { today: todayKey() });
    if (Object.keys(validation.errors).length > 0) {
      this.showFormErrors(form, validation.errors);
      return;
    }
    const previous = this.state.story?.togetherSince || null;
    try {
      const nextState = setTogetherSince(this.state, raw, { today: todayKey() });
      const persisted = this.persist(nextState);
      this.dirty = false;
      const current = nextState.story?.togetherSince || null;
      let message;
      if (!current) message = previous ? '已清除在一起开始日' : '还没有填写开始日';
      else if (previous === current) message = '开始日没有变化';
      else message = previous ? '在一起开始日已更新' : '已记下在一起的第一天';
      showToast(
        persisted.ok ? message : '修改暂存在当前页面，但还没写入本机，请先导出备份',
        persisted.ok ? 'success' : 'error',
      );
      const params = this.route.params?.from === 'together' ? { from: 'together' } : {};
      this.go(buildHash('/timeline', params), { replace: true, keepScroll: true });
    } catch (error) {
      if (error instanceof ValidationError) this.showFormErrors(form, error.errors);
      else throw error;
    }
  }

  async submitAnniversary(form) {
    const mode = form.dataset.mode;
    const valueOf = (name) => {
      const field = form.elements.namedItem(name);
      return field ? String(field.value ?? '') : '';
    };
    const input = {
      title: valueOf('title'),
      date: valueOf('date'),
      yearly: Boolean(form.elements.namedItem('yearly')?.checked),
    };
    const validation = validateAnniversary(input);
    if (Object.keys(validation.errors).length > 0) {
      this.showFormErrors(form, validation.errors);
      return;
    }
    try {
      let nextState;
      if (mode === 'edit') {
        ({ state: nextState } = updateAnniversary(this.state, form.dataset.anniversaryId, input));
      } else {
        ({ state: nextState } = addAnniversary(this.state, input));
      }
      const persisted = this.persist(nextState);
      this.dirty = false;
      showToast(
        persisted.ok
          ? (mode === 'edit' ? '纪念日已更新' : '纪念日已添加')
          : '修改暂存在当前页面，但还没写入本机，请先导出备份',
        persisted.ok ? 'success' : 'error',
      );
      const fromTogether = form.dataset.returnFrom === 'together' || this.route.params?.from === 'together';
      this.go(buildHash('/timeline', fromTogether ? { from: 'together' } : {}));
    } catch (error) {
      if (error instanceof ValidationError) this.showFormErrors(form, error.errors);
      else throw error;
    }
  }

  async submitMonthlyBudget(form) {
    const field = form.elements.namedItem('budget');
    const parsed = parseOptionalYuan(field ? field.value : '');
    if (!parsed.ok) {
      this.showFormErrors(form, { budget: parsed.error });
      return;
    }
    const previous = this.state.budgets.monthlyCents;
    try {
      const nextState = setMonthlyBudget(this.state, parsed.cents);
      const persisted = this.persist(nextState);
      this.dirty = false;
      let message = '月度预算已保存';
      if (parsed.cents === null) message = previous !== null ? '已取消月度预算' : '月度预算保持为空';
      showToast(persisted.ok ? message : '已暂存在当前页面，但还没写入本机，请先导出备份', persisted.ok ? 'success' : 'error');
      this.render();
    } catch (error) {
      if (error instanceof ValidationError) this.showFormErrors(form, error.errors);
      else throw error;
    }
  }

  async submitCategoryBudget(form) {
    const categoryId = form.dataset.categoryId;
    const category = this.state.categories.find((item) => item.id === categoryId);
    if (!category) {
      showToast('这个用途已不存在', 'error');
      return;
    }
    const field = form.elements.namedItem('budget');
    const parsed = parseOptionalYuan(field ? field.value : '');
    if (!parsed.ok) {
      this.showFormErrors(form, { budget: parsed.error });
      return;
    }
    const hadBudget = Object.prototype.hasOwnProperty.call(this.state.budgets.byCategoryCents, categoryId);
    try {
      const nextState = setCategoryBudget(this.state, categoryId, parsed.cents);
      const persisted = this.persist(nextState);
      this.dirty = false;
      let message;
      if (parsed.cents === null) message = hadBudget ? `已取消「${category.name}」的用途预算` : `「${category.name}」保持未设预算`;
      else message = `「${category.name}」用途预算已保存`;
      showToast(persisted.ok ? message : '已暂存在当前页面，但还没写入本机，请先导出备份', persisted.ok ? 'success' : 'error');
      this.render({ keepScroll: true });
      const row = [...this.view.querySelectorAll('.budget-cat-row')].find((node) => node.dataset.categoryId === categoryId);
      if (row) row.scrollIntoView({ block: 'nearest' });
    } catch (error) {
      if (error instanceof ValidationError) this.showFormErrors(form, error.errors);
      else throw error;
    }
  }

  submitLedgerFilters(form) {
    const data = new FormData(form);
    const params = { month: String(data.get('month') || '') };
    for (const key of ['categoryId', 'cityId', 'payerId', 'tripId', 'date', 'keyword']) {
      const value = String(data.get(key) || '').trim();
      if (value) params[key] = value;
    }
    if (!params.month) params.month = todayKey().slice(0, 7);
    this.go(buildHash('/ledger', params));
  }

  async submitOptionAdd(form) {
    const kind = form.dataset.kind;
    const valueOf = (name) => {
      const field = form.elements.namedItem(name);
      return field ? String(field.value ?? '') : '';
    };
    const input = { name: valueOf('name') };
    if (kind === 'category') input.emoji = valueOf('emoji');
    if (kind === 'city') input.colorId = valueOf('colorId');
    if (kind === 'payer') input.avatar = valueOf('avatar');
    try {
      const { item, state } = addOption(this.state, kind, input);
      const persisted = this.persist(state);
      this.dirty = false;
      const label = OPTION_META[kind]?.label || '选项';
      showToast(
        persisted.ok ? `已添加${label}「${item.name}」` : '已加到当前页面，但还没写入本机，请先导出备份',
        persisted.ok ? 'success' : 'error',
      );
      this.go(buildHash('/options', { type: kind }), { replace: true });
    } catch (error) {
      if (error instanceof ValidationError) this.showFormErrors(form, error.errors);
      else throw error;
    }
  }

  async submitOptionEdit(form) {
    const kind = form.dataset.kind;
    const id = form.dataset.optionId;
    const valueOf = (name) => {
      const field = form.elements.namedItem(name);
      return field ? String(field.value ?? '') : '';
    };
    const input = { name: valueOf('name') };
    if (kind === 'category') input.emoji = valueOf('emoji');
    if (kind === 'city') input.colorId = valueOf('colorId');
    if (kind === 'payer') input.avatar = valueOf('avatar');
    try {
      const { item, state } = updateOption(this.state, kind, id, input);
      const persisted = this.persist(state);
      this.dirty = false;
      const label = OPTION_META[kind]?.label || '选项';
      showToast(
        persisted.ok ? `${label}「${item.name}」已更新` : '已修改在当前页面，但还没写入本机，请先导出备份',
        persisted.ok ? 'success' : 'error',
      );
      this.go(buildHash('/options', { type: kind }), { replace: true });
    } catch (error) {
      if (error instanceof ValidationError) this.showFormErrors(form, error.errors);
      else throw error;
    }
  }

  // ---- 删除、日历、数据工具 -------------------------------------------------

  async deleteEntryAction(el) {
    const id = el.dataset.id;
    const entry = this.state.entries.find((item) => item.id === id);
    if (!entry) {
      showToast('这笔流水已经不存在', 'error');
      return;
    }
    const category = this.state.categories.find((item) => item.id === entry.categoryId);
    const confirmed = await confirmDialog({
      title: '删除这笔支出？',
      message: `「${category?.name || '未知用途'}」${formatYuan(entry.amountCents)} · ${formatDateCN(entry.date)}\n删除后无法恢复。`,
      confirmText: '删除这笔',
      cancelText: '保留',
      tone: 'danger',
    });
    if (!confirmed) return;
    try {
      const nextState = deleteEntry(this.state, id);
      const persisted = this.persist(nextState);
      this.dirty = false;
      showToast(
        persisted.ok ? '已删除这笔支出' : '已从当前页面删除，但还没写入本机，请先导出备份',
        persisted.ok ? 'success' : 'error',
      );
      this.go(buildHash('/ledger', { month: entry.date.slice(0, 7) }));
    } catch (error) {
      if (error instanceof ValidationError) showToast(error.message, 'error');
      else throw error;
    }
  }

  selectCalendarDay(el) {
    const date = el.dataset.date;
    if (!isDateKey(date)) return;
    const dims = ['city', 'category', 'payer', 'trip'];
    const dim = dims.includes(this.route.params?.dim) ? this.route.params.dim : 'city';
    this.go(buildHash('/stats', { month: date.slice(0, 7), dim, date }), { replace: true, keepScroll: true });
    const detail = this.view.querySelector('[data-calendar-detail]');
    if (detail) detail.scrollIntoView({ block: 'nearest' });
  }

  selectTogetherDay(el) {
    const date = el.dataset.togetherDate;
    if (!isDateKey(date)) return;
    const current = this.route.params || {};
    const params = { month: date.slice(0, 7), day: date };
    if (validateTogetherRange(current.from, current.to) === '') {
      params.from = current.from;
      params.to = current.to;
    }
    this.go(buildHash('/together', params), { replace: true, keepScroll: true });
  }

  submitTogetherRange(form) {
    const valueOf = (name) => {
      const field = form.elements.namedItem(name);
      return field ? String(field.value ?? '') : '';
    };
    const from = valueOf('from');
    const to = valueOf('to');
    const error = validateTogetherRange(from, to);
    if (error) {
      this.showFormErrors(form, { range: error });
      return;
    }
    const current = this.route.params || {};
    const month = isMonthKey(current.month) ? current.month : todayKey().slice(0, 7);
    const params = { month, from, to };
    if (isDateKey(current.day) && current.day.slice(0, 7) === month) params.day = current.day;
    this.go(buildHash('/together', params));
  }

  returnToTimelineParams() {
    return this.route.params?.from === 'together' ? { from: 'together' } : {};
  }

  async clearTogetherSince() {
    if (!this.state.story?.togetherSince) {
      showToast('还没有填写在一起开始日', 'error');
      return;
    }
    const confirmed = await confirmDialog({
      title: '清除在一起开始日？',
      message: '清除后，在一起的天数、周年倒计时和首页的相处摘要会隐藏。\n已经记录的行程和纪念日都会保留，之后也可以重新填写。',
      confirmText: '清除开始日',
      cancelText: '保留',
      tone: 'danger',
    });
    if (!confirmed) return;
    try {
      const nextState = setTogetherSince(this.state, '', { today: todayKey() });
      const persisted = this.persist(nextState);
      this.dirty = false;
      showToast(
        persisted.ok ? '已清除在一起开始日' : '已在当前页面清除，但还没写入本机，请先导出备份',
        persisted.ok ? 'success' : 'error',
      );
      this.go(buildHash('/timeline', this.returnToTimelineParams()), { replace: true, keepScroll: true });
    } catch (error) {
      if (error instanceof ValidationError) showToast(error.message || '操作没有完成', 'error');
      else throw error;
    }
  }

  async deleteAnniversaryAction(el) {
    const id = el.dataset.id;
    const anniversary = getAnniversaryById(this.state, id);
    if (!anniversary) {
      showToast('这个纪念日已经不存在', 'error');
      return;
    }
    const confirmed = await confirmDialog({
      title: '删除这个纪念日？',
      message: `「${anniversary.title}」 · ${formatDateCN(anniversary.date, { year: true })}\n删除后无法恢复，不会影响任何流水和行程。`,
      confirmText: '删除纪念日',
      cancelText: '保留',
      tone: 'danger',
    });
    if (!confirmed) return;
    try {
      const nextState = deleteAnniversary(this.state, id);
      const persisted = this.persist(nextState);
      this.dirty = false;
      showToast(
        persisted.ok ? '纪念日已删除' : '已从当前页面删除，但还没写入本机，请先导出备份',
        persisted.ok ? 'success' : 'error',
      );
      this.go(buildHash('/timeline', this.returnToTimelineParams()));
    } catch (error) {
      if (error instanceof ValidationError) showToast(error.message || '操作没有完成', 'error');
      else throw error;
    }
  }

  async deleteTripAction(el) {
    const id = el.dataset.id;
    const trip = this.state.trips.find((item) => item.id === id);
    if (!trip) {
      showToast('这次行程已经不存在', 'error');
      return;
    }
    const count = this.state.entries.filter((entry) => entry.tripId === id).length;
    const confirmed = await confirmDialog({
      title: '删除这次行程？',
      message: `「${trip.name}」将从行程列表中移除。${count > 0 ? `\n关联的 ${count} 笔流水会保留，只解除与这次行程的关联。` : '\n这次行程还没有关联的流水。'}\n此操作无法撤销。`,
      confirmText: '删除行程',
      cancelText: '保留',
      tone: 'danger',
    });
    if (!confirmed) return;
    try {
      const nextState = deleteTrip(this.state, id);
      const persisted = this.persist(nextState);
      this.dirty = false;
      showToast(
        persisted.ok ? '行程已删除，流水已保留' : '已从当前页面删除，但还没写入本机，请先导出备份',
        persisted.ok ? 'success' : 'error',
      );
      this.go('#/trips');
    } catch (error) {
      if (error instanceof ValidationError) showToast(error.message, 'error');
      else throw error;
    }
  }

  async deleteOptionAction(el) {
    const kind = el.dataset.kind;
    const id = el.dataset.id;
    const meta = OPTION_META[kind];
    if (!meta) return;
    const item = (this.state[meta.collection] || []).find((option) => option.id === id);
    if (!item) {
      showToast(`这个${meta.label}已经不存在`, 'error');
      return;
    }
    let nextState;
    try {
      nextState = deleteOption(this.state, kind, id);
    } catch (error) {
      if (error instanceof ValidationError) {
        showToast(error.message || `这个${meta.label}现在不能删除`, 'error');
        return;
      }
      throw error;
    }
    const confirmed = await confirmDialog({
      title: `删除${meta.label}「${item.name}」？`,
      message: `删除后，这个${meta.label}会从记账选项中消失，但不会影响任何已有流水。`,
      confirmText: `删除${meta.label}`,
      cancelText: '保留',
      tone: 'danger',
    });
    if (!confirmed) return;
    try {
      const persisted = this.persist(nextState);
      this.dirty = false;
      showToast(
        persisted.ok ? `已删除${meta.label}「${item.name}」` : '已从当前页面删除，但还没写入本机，请先导出备份',
        persisted.ok ? 'success' : 'error',
      );
      this.go(buildHash('/options', { type: kind }));
    } catch (error) {
      if (error instanceof ValidationError) showToast(error.message, 'error');
      else throw error;
    }
  }

  exportCsv() {
    if (this.state.entries.length === 0) {
      showToast('还没有流水可以导出，先记一笔吧', 'error');
      return;
    }
    const csv = buildCsv(this.state);
    downloadText(`yantu-ledger-${fileStamp()}.csv`, csv, 'text/csv;charset=utf-8');
    showToast(`已导出 ${this.state.entries.length} 笔流水（CSV）`);
  }

  exportBackup() {
    const backup = serializeBackup(this.state);
    downloadText(`yantu-ledger-backup-${fileStamp()}.json`, backup, 'application/json;charset=utf-8');
    showToast('备份已下载，请妥善保存');
  }

  // ---- 云同步 ----------------------------------------------------------------

  async createSharedLedgerAction() {
    if (!this.sync || this.syncBusy) return;
    this.syncActionError = '';
    this.syncBusy = 'create';
    this.render({ keepScroll: true });
    try {
      await this.sync.createSharedLedger();
      this.syncBusy = null;
      this.syncJoinDraft = '';
      showToast('共享账本已创建，把邀请口令交给另一半吧');
      if (this.route.name === 'sync') this.render({ keepScroll: true });
    } catch (error) {
      this.syncBusy = null;
      this.syncActionError = error?.message || '创建共享账本没有成功，请稍后再试';
      if (this.route.name === 'sync') this.render({ keepScroll: true });
      showToast(this.syncActionError, 'error');
    }
  }

  async submitSyncJoin(form) {
    if (!this.sync || this.syncBusy) return;
    const field = form.elements.namedItem('inviteCode');
    const raw = field ? String(field.value ?? '') : '';
    this.syncJoinDraft = raw;
    if (!raw.trim()) {
      this.syncActionError = '请先粘贴对方发来的邀请口令。';
      this.render({ keepScroll: true });
      return;
    }
    this.syncActionError = '';
    this.syncBusy = 'join';
    this.render({ keepScroll: true });
    try {
      const result = await this.sync.joinSharedLedger(raw);
      this.syncBusy = null;
      this.syncJoinDraft = '';
      showToast(result?.applied ? '已加入共享账本，两边的记录已经合并' : '已加入共享账本');
      if (this.route.name === 'sync') this.render({ keepScroll: true });
    } catch (error) {
      this.syncBusy = null;
      this.syncJoinDraft = raw;
      this.syncActionError = error?.message || '没有加入共享账本，请检查口令后再试';
      if (this.route.name === 'sync') this.render({ keepScroll: true });
      showToast(this.syncActionError, 'error');
    }
  }

  async syncNowAction() {
    if (!this.sync || this.syncBusy || !this.sync.getStatus().connected) return;
    this.syncActionError = '';
    try {
      const result = await this.sync.syncNow('manual');
      if (result?.skipped) return;
      showToast(result?.applied ? '同步完成，已合并云端的新修改' : '已同步，两边都是最新的');
    } catch (error) {
      showToast(error?.message || '同步没有完成，请稍后再试', 'error');
    }
    if (this.route.name === 'sync') this.render({ keepScroll: true });
  }

  toggleAutoSync() {
    if (!this.sync || this.syncBusy) return;
    const status = this.sync.getStatus();
    if (!status.connected || status.phase === 'syncing') return;
    this.syncActionError = '';
    const next = this.sync.setAutoSync(!status.autoSync);
    showToast(next ? '已开启自动同步' : '已暂停自动同步，之后可以手动同步');
    if (next) {
      // 暂停期间云端可能已经有了另一半的新修改，恢复时立刻对一次账。
      this.sync.syncNow('auto-resume').catch(() => {});
    }
  }

  async disconnectSyncAction() {
    if (!this.sync || this.syncBusy) return;
    if (!this.sync.getStatus().connected) return;
    const confirmed = await confirmDialog({
      title: '断开这台设备的云同步？',
      message: '只是这台设备不再和共享账本连接，本机账本和云端的账本都会保留。以后仍可用同一个邀请口令重新加入。',
      confirmText: '断开同步',
      cancelText: '保持连接',
      tone: 'danger',
    });
    if (!confirmed) return;
    if (this.sync.getStatus().phase === 'syncing') {
      showToast('正在同步，请稍等一会儿再断开', 'info');
      return;
    }
    this.sync.disconnect();
    this.syncBusy = null;
    this.syncActionError = '';
    this.syncJoinDraft = '';
    showToast('已断开这台设备的云同步，本机和云端的账本都还在');
    if (this.route.name === 'sync') this.render({ keepScroll: true });
  }

  resetSyncSettings() {
    if (!this.sync) return;
    this.sync.disconnect();
    this.syncActionError = '';
    this.syncJoinDraft = '';
    showToast('已清除本机的同步设置，本机账本不受影响');
    if (this.route.name === 'sync') this.render({ keepScroll: true });
  }

  async copyInviteCode() {
    const code = this.sync?.getInviteCode?.();
    if (!code) return;
    let copied = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(code);
        copied = true;
      }
    } catch {
      copied = false;
    }
    if (!copied) {
      const scratch = document.createElement('textarea');
      scratch.value = code;
      scratch.setAttribute('readonly', '');
      scratch.style.position = 'fixed';
      scratch.style.opacity = '0';
      scratch.style.pointerEvents = 'none';
      document.body.appendChild(scratch);
      try {
        scratch.focus();
        scratch.select();
        copied = Boolean(document.execCommand?.('copy'));
      } catch {
        copied = false;
      }
      scratch.remove();
    }
    showToast(
      copied ? '邀请口令已复制，发给另一半吧' : '复制没有成功，请长按口令手动选择复制',
      copied ? 'success' : 'error',
    );
  }

  pickRestore() {
    const input = this.view.querySelector('[data-restore-input]');
    if (!input) return;
    input.value = '';
    input.click();
  }

  async handleRestoreFile(input) {
    const file = input.files && input.files[0];
    if (!file) return;
    let text;
    try {
      text = await file.text();
    } catch {
      input.value = '';
      showToast('读取备份文件失败，请再试一次', 'error');
      return;
    }
    input.value = '';
    let result;
    try {
      result = parseBackup(text);
    } catch (error) {
      this.unexpected(error);
      return;
    }
    if (!result.ok) {
      await alertDialog({
        title: '这个备份不能恢复',
        message: `当前账本没有做任何改动。\n\n${result.errors.join('\n')}`,
        confirmText: '知道了',
      });
      return;
    }
    const summary = result.summary;
    const currentCount = this.state.entries.length;
    const currentTrips = this.state.trips.length;
    const warnings = result.warnings.length > 0 ? `\n提醒：\n${result.warnings.join('\n')}\n` : '';
    const syncConnected = Boolean(this.sync?.getStatus().connected);
    const syncNote = syncConnected
      ? '\n\n这台设备已连接共享账本：恢复结果会同步给另一半，备份里没有的现有记录也会从共享账本中移除。'
      : '';
    const confirmed = await confirmDialog({
      title: syncConnected ? '用这份备份替换共享账本？' : '用这份备份替换当前账本？',
      message: `备份中包含 ${summary.entries} 笔流水、${summary.trips} 个行程、${summary.categories} 个用途、${summary.cities} 个城市、${summary.payers} 个付款人、${summary.anniversaries ?? 0} 个纪念日，以及相处时间线数据。\n恢复后会替换当前账本（当前有 ${currentCount} 笔流水、${currentTrips} 个行程），当前的自定义选项、预算、相处时间线与纪念日也会一并替换。${warnings}${syncNote}\n请确认是否用这份备份替换当前账本。`,
      confirmText: syncConnected ? '恢复并同步' : '确认恢复',
      cancelText: '取消',
      tone: 'danger',
    });
    if (!confirmed) return;
    try {
      const persisted = this.persist(result.state);
      this.dirty = false;
      showToast(
        persisted.ok ? '账本已从备份恢复' : '已在当前页面恢复，但还没写入本机，请先导出备份',
        persisted.ok ? 'success' : 'error',
      );
      this.go('#/me');
    } catch (error) {
      this.unexpected(error);
    }
  }

  async clearData() {
    const syncConnected = Boolean(this.sync?.getStatus().connected);
    const confirmed = await confirmDialog({
      title: syncConnected ? '清空共享账本？' : '清空全部数据？',
      message: `这会删除当前账本里的 ${this.state.entries.length} 笔流水、${this.state.trips.length} 个行程，并清空相处时间线里的开始日与 ${this.state.story?.anniversaries?.length || 0} 个纪念日；用途、城市、付款人、预算也会恢复为初始状态。\n清空后无法恢复，除非你手里有一份 JSON 备份。${syncConnected ? '\n\n这台设备已连接共享账本：清空会同步删除云端的记录，另一半的设备也会被清空。如果只想解除这台设备的连接，请先取消，再使用「云同步 → 断开这台设备的同步」。' : ''}`,
      confirmText: syncConnected ? '清空并同步删除' : '清空全部数据',
      cancelText: '保留我的账本',
      tone: 'danger',
    });
    if (!confirmed) return;
    try {
      const persisted = this.persist(createInitialState());
      this.dirty = false;
      showToast(
        persisted.ok ? '全部数据已清空，账本重新开始' : '已清空当前页面，但还没写入本机，请刷新确认',
        persisted.ok ? 'success' : 'error',
      );
      this.go('#/me');
    } catch (error) {
      this.unexpected(error);
    }
  }
}
