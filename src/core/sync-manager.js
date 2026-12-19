/**
 * 云同步管理器：协调本机账本、加密同步文档与云端的拉取/合并/推送。
 *
 * 设计要点：
 * - 本机账本是唯一的编辑入口，同步永远不会用较旧的远程副本直接覆盖本机；
 * - 每次同步先拉取远端，与「上次成功同步的基线 + 本机尚未同步的修改」合并；
 * - 推送用 revision 做乐观并发控制，409 时重新拉取并合并，最多重试数次；
 * - 同步过程中用户继续编辑：先记住本轮快照，发现本机状态又变了就继续下一轮，不覆盖新输入；
 * - 所有密钥派生/加解密都在本机做，网络层只见 ledgerId、鉴权令牌与密文。
 */

import { createSyncApi, resolveSyncApiBase } from './sync-api.js';
import {
  createSyncIdentity,
  decryptSyncDoc,
  deriveSyncIdentity,
  encryptSyncDoc,
} from './sync-crypto.js';
import {
  assertValidSyncDoc,
  createSyncClientId,
  createLocalMergePatch,
  createSyncDoc,
  deepEqualSync,
  diffStateToSyncDoc,
  mergeSyncDocs,
  normalizeStateForSync,
  projectSyncState,
} from './sync.js';

export const SYNC_CONFIG_KEY = 'yantu-ledger:sync:v1';
export const SYNC_CONFIG_VERSION = 1;
export const SYNC_DEBOUNCE_MS = 1200;
const MAX_CONFLICT_RETRIES = 5;
const MAX_SYNC_ROUNDS = 25;
const CLIENT_ID_PATTERN = /^[0-9a-f]{8}$/;

function copyStatus(status) {
  return { ...status };
}

export class SyncManager {
  constructor({
    store,
    storage = globalThis.localStorage,
    apiBase = resolveSyncApiBase(storage),
    api = null,
    now = () => Date.now(),
    setTimeoutImpl = globalThis.setTimeout?.bind(globalThis),
    clearTimeoutImpl = globalThis.clearTimeout?.bind(globalThis),
  } = {}) {
    if (!store || typeof store.getState !== 'function' || typeof store.commit !== 'function') {
      throw new Error('同步管理器缺少账本存储');
    }
    this.store = store;
    this.storage = storage || null;
    this.api = api || createSyncApi({ baseUrl: apiBase });
    this.now = now;
    this._setTimeout = setTimeoutImpl;
    this._clearTimeout = clearTimeoutImpl;
    this.config = null;
    this.identity = null;
    this.onStateApplied = null;
    this._listeners = new Set();
    this._initialized = false;
    this._tail = Promise.resolve();
    this._timer = null;
    this._status = {
      connected: false,
      phase: 'disconnected',
      error: null,
      lastSyncedAt: null,
      revision: 0,
      autoSync: true,
      pending: false,
    };
  }

  getStatus() {
    return {
      ...copyStatus(this._status),
      connected: Boolean(this.config && this.identity),
      inviteCode: this.config && this.identity ? this.identity.inviteCode : null,
    };
  }

  subscribe(listener) {
    if (typeof listener !== 'function') return () => {};
    this._listeners.add(listener);
    return () => this._listeners.delete(listener);
  }

  _emit() {
    const snapshot = this.getStatus();
    for (const listener of [...this._listeners]) {
      try {
        listener(snapshot);
      } catch (error) {
        console.error('同步状态监听器出错', error);
      }
    }
  }

  _setStatus(patch) {
    this._status = { ...this._status, ...patch };
    this._emit();
  }

  _notifyStateApplied(applied) {
    try {
      this.onStateApplied?.({ applied });
    } catch (error) {
      console.error('同步后刷新界面失败', error);
    }
  }

  _clearTimer() {
    if (this._timer !== null && this._clearTimeout) this._clearTimeout(this._timer);
    this._timer = null;
  }

  _hasLocalChanges(config = this.config) {
    if (!config) return false;
    try {
      return diffStateToSyncDoc(config.baseDoc, this.store.getState(), {
        nowMs: this.now(),
        clientId: config.clientId,
      }).changed;
    } catch {
      return true;
    }
  }

  _saveConfig() {
    if (!this.storage) throw new Error('浏览器不允许保存同步设置');
    this.storage.setItem(SYNC_CONFIG_KEY, JSON.stringify(this.config));
  }

  _removeStoredConfig() {
    try {
      this.storage?.removeItem(SYNC_CONFIG_KEY);
    } catch {
      // 存储被禁止时忽略；内存状态仍会被清空。
    }
  }

  _parseConfig(raw) {
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new Error('本机的同步设置不是有效的数据');
    }
    if (!parsed || typeof parsed !== 'object' || parsed.version !== SYNC_CONFIG_VERSION) {
      throw new Error('本机的同步设置版本不受支持');
    }
    if (typeof parsed.inviteCode !== 'string' || !parsed.inviteCode.startsWith('YT1.')) {
      throw new Error('本机的同步设置缺少邀请口令');
    }
    if (typeof parsed.ledgerId !== 'string' || !parsed.ledgerId) throw new Error('本机的同步设置缺少账本编号');
    if (typeof parsed.clientId !== 'string' || !CLIENT_ID_PATTERN.test(parsed.clientId)) {
      throw new Error('本机的同步客户端标识不正确');
    }
    if (!Number.isInteger(parsed.revision) || parsed.revision < 1) throw new Error('本机的同步版本号不正确');
    if (parsed.lastSyncedAt !== null && !Number.isFinite(parsed.lastSyncedAt)) {
      throw new Error('本机的同步时间记录不正确');
    }
    if (typeof parsed.autoSync !== 'boolean') throw new Error('本机的自动同步设置不正确');
    try {
      assertValidSyncDoc(parsed.baseDoc);
    } catch {
      throw new Error('本机的同步基线已损坏');
    }
    return {
      version: SYNC_CONFIG_VERSION,
      inviteCode: parsed.inviteCode,
      ledgerId: parsed.ledgerId,
      clientId: parsed.clientId,
      revision: parsed.revision,
      baseDoc: parsed.baseDoc,
      lastSyncedAt: parsed.lastSyncedAt,
      autoSync: parsed.autoSync,
    };
  }

  /**
   * 读取已保存的同步设置并派生本机身份。不会自动联网，由 App 决定何时拉取。
   */
  async init() {
    if (this._initialized) return this.getStatus();
    this._initialized = true;
    let raw = null;
    try {
      raw = this.storage?.getItem(SYNC_CONFIG_KEY) ?? null;
    } catch {
      this._setStatus({ connected: false, phase: 'error', error: '无法读取本机的同步设置' });
      return this.getStatus();
    }
    if (!raw) {
      this._setStatus({ connected: false, phase: 'disconnected', error: null, pending: false });
      return this.getStatus();
    }
    try {
      const config = this._parseConfig(raw);
      const identity = await deriveSyncIdentity(config.inviteCode);
      if (identity.ledgerId !== config.ledgerId) throw new Error('本机的同步邀请口令与账本编号不一致');
      this.config = config;
      this.identity = identity;
      this._status = {
        connected: true,
        phase: 'idle',
        error: null,
        lastSyncedAt: config.lastSyncedAt,
        revision: config.revision,
        autoSync: config.autoSync,
        pending: this._hasLocalChanges(config),
      };
      this._emit();
    } catch (error) {
      this.config = null;
      this.identity = null;
      this._setStatus({
        connected: false,
        phase: 'error',
        error: error?.message || '本机的同步设置无法读取',
        pending: false,
      });
    }
    return this.getStatus();
  }

  /**
   * 用当前本机账本创建一份全新的共享账本。返回的邀请口令要请用户自己保存并交给另一半。
   */
  async createSharedLedger() {
    await this.init();
    if (this.config || this.identity) throw new Error('当前设备已经连接了一个共享账本');
    if (!this.storage) throw new Error('当前浏览器无法保存同步设置');
    const identity = await createSyncIdentity();
    const clientId = createSyncClientId();
    const snapshot = this.store.getState();
    const doc = createSyncDoc(snapshot, { nowMs: this.now(), clientId });
    const ciphertext = await encryptSyncDoc(doc, identity);
    try {
      await this.api.createLedger(identity, ciphertext);
    } catch (error) {
      if (error?.code !== 'conflict') throw error;
      // 网络在服务端写入后断开时重试会撞上自己的账本：若远端密文与版本都对得上，就视为创建成功。
      let recovered = false;
      try {
        const remote = await this.api.pullLedger(identity);
        recovered = remote.revision === 1 && remote.ciphertext === ciphertext;
      } catch {
        recovered = false;
      }
      if (!recovered) throw error;
    }
    const config = {
      version: SYNC_CONFIG_VERSION,
      inviteCode: identity.inviteCode,
      ledgerId: identity.ledgerId,
      clientId,
      revision: 1,
      baseDoc: doc,
      lastSyncedAt: this.now(),
      autoSync: true,
    };
    this.config = config;
    this.identity = identity;
    this._saveConfig();
    this._setStatus({
      connected: true,
      phase: 'idle',
      error: null,
      lastSyncedAt: config.lastSyncedAt,
      revision: 1,
      autoSync: true,
      pending: this._hasLocalChanges(config),
    });
    return { inviteCode: identity.inviteCode, revision: 1 };
  }

  /**
   * 用邀请口令加入已存在账本：先拉取合并，再把本地已有数据和云端的差异推送上去。
   */
  async joinSharedLedger(rawInviteCode) {
    await this.init();
    if (this.config || this.identity) throw new Error('当前设备已经连接了一个共享账本');
    if (!this.storage) throw new Error('当前浏览器无法保存同步设置');
    const identity = await deriveSyncIdentity(rawInviteCode);
    const clientId = createSyncClientId();
    const snapshot = this.store.getState();
    let conflicts = 0;

    for (;;) {
      const remote = await this.api.pullLedger(identity);
      let remoteDoc;
      try {
        remoteDoc = assertValidSyncDoc(await decryptSyncDoc(remote.ciphertext, identity));
      } catch (error) {
        if (error?.name === 'SyncCryptoError') throw error;
        throw new Error('云端的共享账本格式不正确，暂时不能合并');
      }
      const patch = createLocalMergePatch(snapshot, {
        nowMs: this.now(),
        clientId,
        afterClock: remoteDoc.hlc,
      });
      const merged = mergeSyncDocs(remoteDoc, patch);
      const normalized = normalizeStateForSync(projectSyncState(merged));
      const repair = diffStateToSyncDoc(merged, normalized, { nowMs: this.now(), clientId });
      const finalDoc = repair.doc;
      let revision = remote.revision;
      if (!deepEqualSync(finalDoc, remoteDoc)) {
        try {
          const pushed = await this.api.pushLedger(identity, remote.revision, await encryptSyncDoc(finalDoc, identity));
          revision = pushed.revision;
        } catch (error) {
          if (error?.code === 'conflict') {
            conflicts += 1;
            if (conflicts >= MAX_CONFLICT_RETRIES) {
              throw new Error('云端刚被另一台设备更新，合并后仍然冲突，请再试一次');
            }
            continue;
          }
          throw error;
        }
      }
      const config = {
        version: SYNC_CONFIG_VERSION,
        inviteCode: identity.inviteCode,
        ledgerId: identity.ledgerId,
        clientId,
        revision,
        baseDoc: finalDoc,
        lastSyncedAt: this.now(),
        autoSync: true,
      };
      this.config = config;
      this.identity = identity;
      this._saveConfig();
      const changedInFlight = this.store.getState() !== snapshot;
      const applied = !deepEqualSync(normalized, snapshot);
      if (!changedInFlight) this.store.commit(normalized);
      this._status = {
        connected: true,
        phase: 'idle',
        error: null,
        lastSyncedAt: config.lastSyncedAt,
        revision,
        autoSync: true,
        pending: changedInFlight ? this._hasLocalChanges(config) : false,
      };
      this._emit();
      if (applied && !changedInFlight) this._notifyStateApplied(true);
      if (changedInFlight) this.notifyLocalChange();
      return { inviteCode: identity.inviteCode, revision, applied };
    }
  }

  /**
   * 本机账本每次落盘后调用：更新“待同步”状态并在启用自动同步时延迟推送。
   */
  notifyLocalChange() {
    if (!this.config || !this.identity) return;
    const pending = this._hasLocalChanges();
    if (pending !== this._status.pending) this._setStatus({ pending });
    if (pending && this.config.autoSync) this.scheduleSync();
  }

  scheduleSync(delay = SYNC_DEBOUNCE_MS) {
    if (!this.config || !this.identity || !this.config.autoSync) return;
    this._clearTimer();
    if (!this._setTimeout) return;
    this._timer = this._setTimeout(() => {
      this._timer = null;
      this.syncNow('auto').catch(() => {});
    }, Math.max(0, Number(delay) || 0));
  }

  /**
   * 拉取-合并-推送一次。多次调用会排队，保证不会有两个同步流程同时写同一份本机基线。
   * 失败会抛出可读错误，同时把原因写进 getStatus().error 供界面展示。
   */
  async syncNow(reason = 'manual') {
    await this.init();
    if (!this.config || !this.identity) return { skipped: true };
    const run = this._tail.then(() => this._syncOnce(reason));
    this._tail = run.catch(() => {});
    return run;
  }

  async _syncOnce(reason) {
    const config = this.config;
    const identity = this.identity;
    if (!config || !identity) return { skipped: true };
    this._clearTimer();
    this._setStatus({ phase: 'syncing', error: null });
    let conflicts = 0;
    try {
      for (let round = 0; round < MAX_SYNC_ROUNDS; round += 1) {
        const remote = await this.api.pullLedger(identity);
        if (this.config !== config) return { skipped: true };
        let remoteDoc;
        try {
          remoteDoc = assertValidSyncDoc(await decryptSyncDoc(remote.ciphertext, identity));
        } catch (error) {
          if (error?.name === 'SyncCryptoError') throw error;
          throw new Error('云端的共享账本格式不正确，为了保护本机数据，没有继续合并');
        }
        const localState = this.store.getState();
        // 让本机的新修改在时钟上排在已经拉到的云端版本之后，避免设备时钟偏慢时“后写却输掉”。
        const mergedBaseClock = mergeSyncDocs(remoteDoc, config.baseDoc).hlc;
        const localDiff = diffStateToSyncDoc(
          { ...config.baseDoc, hlc: mergedBaseClock },
          localState,
          { nowMs: this.now(), clientId: config.clientId },
        );
        const merged = mergeSyncDocs(remoteDoc, localDiff.doc);
        const normalized = normalizeStateForSync(projectSyncState(merged));
        const repair = diffStateToSyncDoc(merged, normalized, { nowMs: this.now(), clientId: config.clientId });
        const finalDoc = repair.doc;
        const needsPush = !deepEqualSync(finalDoc, remoteDoc);
        let newRevision = remote.revision;
        if (needsPush) {
          const ciphertext = await encryptSyncDoc(finalDoc, identity);
          let pushed;
          try {
            pushed = await this.api.pushLedger(identity, remote.revision, ciphertext);
          } catch (error) {
            if (error?.code === 'conflict') {
              conflicts += 1;
              if (conflicts >= MAX_CONFLICT_RETRIES) {
                throw new Error('云端刚被另一台设备更新，重试多次仍然冲突，请稍后再试');
              }
              continue;
            }
            throw error;
          }
          newRevision = pushed.revision;
        }
        if (this.config !== config) return { skipped: true };
        config.revision = newRevision;
        config.baseDoc = finalDoc;
        config.lastSyncedAt = this.now();
        this._saveConfig();

        const changedInFlight = this.store.getState() !== localState;
        const applied = !deepEqualSync(normalized, localState);
        if (!changedInFlight && applied) this.store.commit(normalized);
        if (changedInFlight) {
          this._setStatus({
            phase: 'syncing',
            error: null,
            revision: newRevision,
            lastSyncedAt: config.lastSyncedAt,
            autoSync: config.autoSync,
            pending: true,
          });
          continue;
        }
        this._status = {
          connected: true,
          phase: 'idle',
          error: null,
          lastSyncedAt: config.lastSyncedAt,
          revision: newRevision,
          autoSync: config.autoSync,
          pending: false,
        };
        this._emit();
        if (applied) this._notifyStateApplied(true);
        return { skipped: false, revision: newRevision, applied, rounds: round + 1, reason };
      }
      throw new Error('同步时本机连续有新的修改，请稍后再试');
    } catch (error) {
      if (this.config === config) {
        const phase = error?.code === 'network' ? 'offline' : 'error';
        this._status = {
          ...this._status,
          connected: true,
          phase,
          error: error?.message || '同步没有完成，请稍后再试',
          pending: this._hasLocalChanges(config),
          autoSync: config.autoSync,
          revision: config.revision,
          lastSyncedAt: config.lastSyncedAt,
        };
        this._emit();
      }
      throw error;
    }
  }

  setAutoSync(enabled) {
    if (!this.config || !this.identity) return false;
    const next = Boolean(enabled);
    this.config.autoSync = next;
    this._saveConfig();
    this._setStatus({ autoSync: next, pending: this._hasLocalChanges() });
    if (next && this._status.pending) this.scheduleSync(0);
    else if (!next) this._clearTimer();
    return next;
  }

  /**
   * 仅解除本机与共享账本的连接：不删除云端数据，也不删除本机账本。
   * 以后仍可用同一邀请口令重新加入。
   */
  disconnect() {
    this._clearTimer();
    this._removeStoredConfig();
    this.config = null;
    this.identity = null;
    this._status = {
      connected: false,
      phase: 'disconnected',
      error: null,
      lastSyncedAt: null,
      revision: 0,
      autoSync: true,
      pending: false,
    };
    this._emit();
  }

  getInviteCode() {
    return this.config && this.identity ? this.identity.inviteCode : null;
  }
}

export function createSyncManager(options) {
  return new SyncManager(options);
}
