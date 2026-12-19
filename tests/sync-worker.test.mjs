import test from 'node:test';
import assert from 'node:assert/strict';

import worker from '../sync-worker/worker.js';
import { createSyncApi, SyncApiError } from '../src/core/sync-api.js';
import { createSyncIdentity, encryptSyncDoc } from '../src/core/sync-crypto.js';
import { createInitialState } from '../src/core/model.js';
import { createSyncDoc } from '../src/core/sync.js';

/** 极简的 D1 内存替身：只实现 worker 用到的五条 SQL。 */
class FakeD1 {
  constructor() {
    this.rows = new Map();
  }

  prepare(sql) {
    const db = this;
    return {
      args: [],
      bind(...args) {
        this.args = args;
        return this;
      },
      async first() {
        if (sql.includes('SELECT 1 AS ok')) return { ok: 1 };
        if (sql.includes('SELECT auth_hash, revision, ciphertext, updated_at FROM ledgers WHERE id = ?')) {
          const row = db.rows.get(this.args[0]);
          return row ? { ...row } : null;
        }
        if (sql.includes('SELECT auth_hash, revision FROM ledgers WHERE id = ?')) {
          const row = db.rows.get(this.args[0]);
          return row ? { auth_hash: row.auth_hash, revision: row.revision } : null;
        }
        throw new Error(`unexpected SELECT: ${sql}`);
      },
      async run() {
        if (sql.startsWith('INSERT INTO ledgers')) {
          const [id, authHash, ciphertext, createdAt, updatedAt] = this.args;
          if (db.rows.has(id)) throw new Error('D1_ERROR: UNIQUE constraint failed: ledgers.id: SQLITE_CONSTRAINT');
          db.rows.set(id, { id, auth_hash: authHash, revision: 1, ciphertext, created_at: createdAt, updated_at: updatedAt });
          return { meta: { changes: 1 } };
        }
        if (sql.startsWith('UPDATE ledgers SET ciphertext = ?')) {
          const [ciphertext, updatedAt, id, authHash, revision] = this.args;
          const row = db.rows.get(id);
          if (!row || row.auth_hash !== authHash || row.revision !== revision) return { meta: { changes: 0 } };
          row.ciphertext = ciphertext;
          row.revision += 1;
          row.updated_at = updatedAt;
          return { meta: { changes: 1 } };
        }
        throw new Error(`unexpected statement: ${sql}`);
      },
    };
  }
}

function request(method, path, { token, body, origin } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (origin) headers.Origin = origin;
  return new Request(`https://sync.example.test${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });
}

test('Worker：健康检查、CORS 预检与未知路径', async () => {
  const env = { DB: new FakeD1() };
  const health = await worker.fetch(request('GET', '/health'), env);
  assert.equal(health.status, 200);
  assert.equal((await health.json()).ok, true);
  assert.equal(health.headers.get('Access-Control-Allow-Origin'), '*');
  const options = await worker.fetch(request('OPTIONS', '/v1/ledgers', { origin: 'https://liuf20571-creator.github.io' }), env);
  assert.equal(options.status, 204);
  assert.match(options.headers.get('Access-Control-Allow-Methods'), /PUT/);
  assert.match(options.headers.get('Access-Control-Allow-Headers'), /Authorization/);
  const missing = await worker.fetch(request('GET', '/v1/ledgers'), env);
  assert.equal(missing.status, 405);
  const unknown = await worker.fetch(request('GET', '/nope'), env);
  assert.equal(unknown.status, 404);
});

test('Worker：客户端端到端创建、拉取、条件推送、冲突与鉴权', async () => {
  const env = { DB: new FakeD1() };
  const api = createSyncApi({
    baseUrl: 'https://sync.example.test',
    fetchImpl: (url, init) => worker.fetch(new Request(url, init), env),
  });
  const identity = await createSyncIdentity();
  const initial = createSyncDoc(createInitialState(), { nowMs: 1000, clientId: 'aaaaaaaa' });
  const ciphertext1 = await encryptSyncDoc(initial, identity);

  const created = await api.createLedger(identity, ciphertext1);
  assert.equal(created.revision, 1);
  await assert.rejects(() => api.createLedger(identity, ciphertext1), (error) => {
    assert.equal(error.code, 'conflict');
    assert.equal(error.status, 409);
    return true;
  });

  const pulled = await api.pullLedger(identity);
  assert.equal(pulled.revision, 1);
  assert.equal(pulled.ciphertext, ciphertext1);

  // 服务端只保留令牌哈希，不保存邀请口令、主密钥、明文账本或 Authorization 令牌。
  const row = env.DB.rows.get(identity.ledgerId);
  assert.match(row.auth_hash, /^[0-9a-f]{64}$/);
  assert.notEqual(row.auth_hash, identity.authToken);
  assert.equal(JSON.stringify(row).includes(identity.authToken), false);
  assert.equal(JSON.stringify(row).includes('"categories"'), false);
  assert.equal(JSON.stringify(row).includes('cat_food'), false);

  const ciphertext2 = await encryptSyncDoc({ ...initial, hlc: '000000000002000-00000-bbbbbbbb' }, identity);
  const pushed = await api.pushLedger(identity, 1, ciphertext2);
  assert.equal(pushed.revision, 2);
  assert.equal((await api.pullLedger(identity)).revision, 2);
  assert.equal((await api.pullLedger(identity)).ciphertext, ciphertext2);

  await assert.rejects(() => api.pushLedger(identity, 1, ciphertext1), (error) => {
    assert.equal(error.code, 'conflict');
    assert.equal(error.status, 409);
    return true;
  });
  // 冲突后云端内容没有被旧版本覆盖。
  assert.equal((await api.pullLedger(identity)).ciphertext, ciphertext2);

  const stranger = await createSyncIdentity();
  // 陌生人的账本 id 在云端并不存在，因此得到 404；用错误的令牌访问已有账本则在上一个测试里得到 401。
  await assert.rejects(() => api.pullLedger(stranger), (error) => error.code === 'not_found' && error.status === 404);
  await assert.rejects(() => api.pushLedger(stranger, 1, ciphertext1), (error) => error.code === 'not_found');
});

test('Worker：输入校验、长度上限与错误格式', async () => {
  const env = { DB: new FakeD1() };
  const identity = await createSyncIdentity();
  const ciphertext = await encryptSyncDoc(createSyncDoc(createInitialState(), { nowMs: 1, clientId: 'aaaaaaaa' }), identity);

  const malformed = await worker.fetch(request('POST', '/v1/ledgers', { body: '{bad json' }), env);
  assert.equal(malformed.status, 400);
  assert.equal((await malformed.json()).error, 'invalid_request');
  const badId = await worker.fetch(request('POST', '/v1/ledgers', { body: { ledgerId: 'x', authToken: identity.authToken, ciphertext } }), env);
  assert.equal(badId.status, 400);
  const badToken = await worker.fetch(request('POST', '/v1/ledgers', { body: { ledgerId: identity.ledgerId, authToken: 'short', ciphertext } }), env);
  assert.equal(badToken.status, 400);
  const tooBig = await worker.fetch(request('POST', '/v1/ledgers', {
    body: { ledgerId: identity.ledgerId, authToken: identity.authToken, ciphertext: 'x'.repeat(2_000_001) },
  }), env);
  assert.equal(tooBig.status, 413);
  assert.equal(env.DB.rows.size, 0);

  const created = await worker.fetch(request('POST', '/v1/ledgers', { body: { ledgerId: identity.ledgerId, authToken: identity.authToken, ciphertext } }), env);
  assert.equal(created.status, 201);
  const noAuth = await worker.fetch(request('GET', `/v1/ledgers/${identity.ledgerId}`), env);
  assert.equal(noAuth.status, 401);
  const wrongAuth = await worker.fetch(request('GET', `/v1/ledgers/${identity.ledgerId}`, { token: 'z'.repeat(43) }), env);
  assert.equal(wrongAuth.status, 401);
  const missing = await worker.fetch(request('GET', `/v1/ledgers/${'m'.repeat(22)}`, { token: identity.authToken }), env);
  assert.equal(missing.status, 404);
  const badRevision = await worker.fetch(request('PUT', `/v1/ledgers/${identity.ledgerId}`, {
    token: identity.authToken, body: { revision: 0, ciphertext },
  }), env);
  assert.equal(badRevision.status, 400);
  const getNoStore = await worker.fetch(request('GET', `/v1/ledgers/${identity.ledgerId}`, { token: identity.authToken }), env);
  assert.equal(getNoStore.headers.get('Cache-Control'), 'no-store');
  const staleUnknown = await worker.fetch(request('PUT', `/v1/ledgers/${'m'.repeat(22)}`, {
    token: identity.authToken, body: { revision: 1, ciphertext },
  }), env);
  assert.equal(staleUnknown.status, 404);
});

test('Worker：API 客户端不把整本明文放进请求 URL，错误响应不泄漏密文', async () => {
  const env = { DB: new FakeD1() };
  const seen = [];
  const api = createSyncApi({
    baseUrl: 'https://sync.example.test',
    fetchImpl: (url, init) => {
      seen.push({ url, init });
      return worker.fetch(new Request(url, init), env);
    },
  });
  const identity = await createSyncIdentity();
  const doc = createSyncDoc(createInitialState(), { nowMs: 1, clientId: 'aaaaaaaa' });
  const ciphertext = await encryptSyncDoc(doc, identity);
  await api.createLedger(identity, ciphertext);
  await api.pullLedger(identity);
  await api.pushLedger(identity, 1, ciphertext);
  for (const entry of seen) {
    assert.equal(entry.url.includes('ciphertext'), false);
    assert.equal(entry.url.includes(identity.authToken), false);
    assert.equal(entry.url.includes(ciphertext), false);
  }
  assert.equal(seen[0].init.headers.Authorization, undefined);
  assert.equal(seen[1].init.headers.Authorization, `Bearer ${identity.authToken}`);
  await assert.rejects(() => api.pushLedger(identity, 1, ciphertext), (error) => {
    assert.ok(error instanceof SyncApiError);
    assert.equal(JSON.stringify(error).includes('ciphertext'), false);
    return true;
  });
});
