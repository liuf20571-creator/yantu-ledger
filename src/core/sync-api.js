/**
 * 云同步的 HTTP 客户端。只负责鉴权、拉取、创建、带版本号推送与错误归类；
 * 加解密和合并都在本机完成。baseUrl 可由 App 注入，便于本地联调。
 */

export class SyncApiError extends Error {
  constructor(code, message, status = 0) {
    super(message);
    this.name = 'SyncApiError';
    this.code = code;
    this.status = status;
  }
}

function normalizeBase(baseUrl) {
  const base = String(baseUrl || '').trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(base)) throw new SyncApiError('config', '同步服务地址不正确');
  return base;
}

const ERROR_MESSAGES = {
  invalid_token: '共享账本的访问口令不正确',
  not_found: '没有找到这个共享账本，请确认口令完整或让 TA 重新发一次',
  conflict: '云端账本刚被另一台设备更新，正在重新合并',
  too_large: '共享账本数据过大，暂时无法同步',
  invalid_request: '同步请求格式不正确',
};

export function createSyncApi({ baseUrl, fetchImpl = globalThis.fetch?.bind(globalThis), timeoutMs = 18000 } = {}) {
  const base = normalizeBase(baseUrl);

  async function request(method, path, { authToken, body } = {}) {
    if (typeof fetchImpl !== 'function') throw new SyncApiError('network', '当前环境无法连接网络');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let response;
    try {
      response = await fetchImpl(`${base}${path}`, {
        method,
        headers: {
          ...(body ? { 'Content-Type': 'application/json' } : {}),
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        cache: 'no-store',
        signal: controller.signal,
      });
    } catch (error) {
      throw new SyncApiError('network', '暂时连不上同步服务，请检查网络后再试');
    } finally {
      clearTimeout(timer);
    }
    let payload = null;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }
    if (!response.ok) {
      const code = typeof payload?.error === 'string' ? payload.error : `http_${response.status}`;
      const message = ERROR_MESSAGES[code] || `同步服务暂时不可用（${response.status}）`;
      throw new SyncApiError(code, message, response.status);
    }
    return payload;
  }

  return {
    async createLedger(identity, ciphertext) {
      const payload = await request('POST', '/v1/ledgers', {
        body: { ledgerId: identity.ledgerId, authToken: identity.authToken, ciphertext },
      });
      if (!payload || !Number.isInteger(payload.revision)) throw new SyncApiError('bad_response', '同步服务返回了意外的结果');
      return { revision: payload.revision, updatedAt: payload.updatedAt || null };
    },
    async pullLedger(identity) {
      const payload = await request('GET', `/v1/ledgers/${encodeURIComponent(identity.ledgerId)}`, {
        authToken: identity.authToken,
      });
      if (!payload || !Number.isInteger(payload.revision) || typeof payload.ciphertext !== 'string') {
        throw new SyncApiError('bad_response', '同步服务返回了意外的结果');
      }
      return { revision: payload.revision, ciphertext: payload.ciphertext, updatedAt: payload.updatedAt || null };
    },
    async pushLedger(identity, revision, ciphertext) {
      if (!Number.isInteger(revision) || revision < 1) throw new SyncApiError('invalid_request', '同步版本号不正确');
      const payload = await request('PUT', `/v1/ledgers/${encodeURIComponent(identity.ledgerId)}`, {
        authToken: identity.authToken,
        body: { revision, ciphertext },
      });
      if (!payload || !Number.isInteger(payload.revision)) throw new SyncApiError('bad_response', '同步服务返回了意外的结果');
      return { revision: payload.revision, updatedAt: payload.updatedAt || null };
    },
  };
}

/**
 * 同步服务默认地址是部署在 Cloudflare Pages 上的函数入口。同一个处理器也以
 * Worker 形式发布到 workers.dev，但该域名在国内常被干扰，所以正式客户端走 pages.dev。
 * 开发/本地联调可通过 localStorage 的 yantu-ledger:sync-api 临时覆盖，不影响正式用户。
 */
export const SYNC_API_OVERRIDE_KEY = 'yantu-ledger:sync-api';
export const SYNC_API_BASE = 'https://yantu-sync-api-7c8d.pages.dev';

export function resolveSyncApiBase(storage = globalThis.localStorage) {
  try {
    const override = storage?.getItem(SYNC_API_OVERRIDE_KEY);
    if (override && /^https?:\/\//i.test(override.trim())) return override.trim().replace(/\/+$/, '');
  } catch {
    // ignore storage access errors and fall back to the deployed default
  }
  return SYNC_API_BASE;
}
