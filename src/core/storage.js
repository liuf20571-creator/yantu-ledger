/**
 * 本地持久化：版本化信封 + 提交后立即写入 localStorage。
 */

import { createInitialState } from './model.js';
import { validateStateData } from './backup.js';

export const STORAGE_KEY = 'yantu-ledger:state:v1';
export const ENVELOPE_FORMAT = 'yantu-ledger';
export const ENVELOPE_VERSION = 5;
export const SUPPORTED_ENVELOPE_VERSIONS = [1, 2, 3, 4, 5];

export function serializeState(state) {
  return JSON.stringify({
    format: ENVELOPE_FORMAT,
    version: ENVELOPE_VERSION,
    state,
  });
}

/**
 * 解析 localStorage 中的原始文本。
 * 返回 { status: 'new' | 'ok' | 'corrupt', state, raw, errors, warnings }。
 * 损坏时不会自动重置，把 raw 原样带出供用户下载。
 */
export function loadState(raw) {
  if (raw === null || raw === undefined) {
    return { status: 'new', state: createInitialState(), raw: raw ?? null, errors: [], warnings: [] };
  }
  const fail = (errors) => ({ status: 'corrupt', state: null, raw, errors, warnings: [] });
  let envelope;
  try {
    envelope = JSON.parse(raw);
  } catch {
    return fail(['本机保存的数据不是有效的 JSON，可能已损坏。']);
  }
  if (Object.prototype.toString.call(envelope) !== '[object Object]') {
    return fail(['本机保存的数据格式不正确。']);
  }
  if (envelope.format !== ENVELOPE_FORMAT) {
    return fail(['本机保存的数据不是「沿途记账」的账本。']);
  }
  if (!SUPPORTED_ENVELOPE_VERSIONS.includes(envelope.version)) {
    return fail([`本机保存的数据版本不受支持（${String(envelope.version)}）。`]);
  }
  const result = validateStateData(envelope.state, { version: envelope.version });
  if (result.errors.length > 0) {
    return fail(['本机保存的数据没有通过校验：', ...result.errors]);
  }
  return { status: 'ok', state: result.state, raw, errors: [], warnings: result.warnings };
}

/**
 * 浏览器 localStorage 适配器。
 * storage 为 null 表示当前环境不允许访问本地存储。
 */
export function createLocalStorageAdapter(storage, key = STORAGE_KEY) {
  return {
    load() {
      if (!storage) {
        return {
          status: 'unavailable',
          state: null,
          raw: null,
          errors: ['浏览器不允许访问本机存储，数据无法自动保存。'],
          warnings: [],
        };
      }
      let raw;
      try {
        raw = storage.getItem(key);
      } catch {
        return {
          status: 'unavailable',
          state: null,
          raw: null,
          errors: ['读取本机存储失败，数据无法自动保存。'],
          warnings: [],
        };
      }
      const result = loadState(raw);
      return { ...result, raw };
    },
    save(state) {
      if (!storage) throw new Error('浏览器不允许访问本机存储');
      storage.setItem(key, serializeState(state));
    },
  };
}

export function formatStorageError(error) {
  const name = error && error.name ? String(error.name) : '';
  if (name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED' || error?.code === 22) {
    return '本机存储空间不足';
  }
  if (name === 'SecurityError') return '浏览器不允许访问本机存储';
  return error && error.message ? String(error.message) : '未知错误';
}

/**
 * 内存状态 + 写入失败提示。
 * commit 先更新内存，再尝试保存；保存失败时仍保留内存修改，并记录 persistError。
 */
export function createStore(initialState, adapter) {
  let state = initialState;
  let persistError = null;
  return {
    getState() {
      return state;
    },
    get persistError() {
      return persistError;
    },
    commit(nextState) {
      state = nextState;
      try {
        adapter.save(state);
        persistError = null;
        return { ok: true, error: null };
      } catch (error) {
        persistError = formatStorageError(error);
        return { ok: false, error: persistError };
      }
    },
  };
}

/** 当前浏览器可用的默认适配器；访问 localStorage 本身抛错时也不崩溃。 */
export function getDefaultAdapter() {
  let storage = null;
  try {
    storage = globalThis.localStorage || null;
  } catch {
    storage = null;
  }
  return createLocalStorageAdapter(storage);
}
