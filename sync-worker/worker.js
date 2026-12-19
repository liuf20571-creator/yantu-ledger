/**
 * 沿途记账的零知识同步后端：Cloudflare Worker + D1。
 *
 * 它只保存账本 id、长期令牌的 SHA-256、版本号与 AES-GCM 密文。
 * 明文、主密钥、用户身份都不会上传。创建账本用一次性 POST，之后只允许带令牌的 GET/PUT；
 * PUT 必须携带当前版本号，由 D1 的条件 UPDATE 原子地抢占下一版本，冲突返回 409 让客户端重新合并。
 */

const LEDGER_ID_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{32,128}$/;
const MAX_CIPHERTEXT_LENGTH = 2_000_000;
const MAX_REQUEST_CHARS = 2_100_000;

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,PUT,POST,OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type,Authorization',
  'Access-Control-Max-Age': '86400',
};

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...CORS_HEADERS,
    },
  });
}

function errorResponse(status, code) {
  return jsonResponse({ error: code }, status);
}

async function sha256Hex(value) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)));
  return [...digest].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

function timingSafeEqualText(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const left = new TextEncoder().encode(a);
  const right = new TextEncoder().encode(b);
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let index = 0; index < left.length; index += 1) diff |= left[index] ^ right[index];
  return diff === 0;
}

function bearerToken(request) {
  const header = request.headers.get('Authorization');
  if (!header) return '';
  const match = /^Bearer ([A-Za-z0-9_-]+)$/.exec(header.trim());
  return match ? match[1] : '';
}

async function readJson(request) {
  let text;
  try {
    text = await request.text();
  } catch {
    return null;
  }
  if (text.length === 0 || text.length > MAX_REQUEST_CHARS) return null;
  try {
    const value = JSON.parse(text);
    return value !== null && typeof value === 'object' && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}

function validCiphertextShape(ciphertext) {
  return typeof ciphertext === 'string' && ciphertext.length >= 16 && ciphertext.length <= MAX_CIPHERTEXT_LENGTH;
}

async function hashAuth(authToken) {
  return sha256Hex(authToken);
}

async function handleCreate(request, env) {
  let body;
  try {
    body = await readJson(request);
  } catch {
    return errorResponse(400, 'invalid_request');
  }
  if (!body) return errorResponse(400, 'invalid_request');
  const { ledgerId, authToken, ciphertext } = body;
  if (typeof ledgerId !== 'string' || !LEDGER_ID_PATTERN.test(ledgerId)) return errorResponse(400, 'invalid_request');
  if (typeof authToken !== 'string' || !TOKEN_PATTERN.test(authToken)) return errorResponse(400, 'invalid_request');
  if (typeof ciphertext !== 'string') return errorResponse(400, 'invalid_request');
  if (ciphertext.length > MAX_CIPHERTEXT_LENGTH) return errorResponse(413, 'too_large');
  if (!validCiphertextShape(ciphertext)) return errorResponse(400, 'invalid_request');
  const now = new Date().toISOString();
  try {
    await env.DB.prepare(
      'INSERT INTO ledgers (id, auth_hash, revision, ciphertext, created_at, updated_at) VALUES (?, ?, 1, ?, ?, ?)',
    ).bind(ledgerId, await hashAuth(authToken), ciphertext, now, now).run();
  } catch (error) {
    const message = String(error?.message || error);
    if (/unique|constraint/i.test(message)) return errorResponse(409, 'conflict');
    throw error;
  }
  return jsonResponse({ revision: 1, updatedAt: now }, 201);
}

function ledgerIdFromPath(pathname) {
  const match = /^\/v1\/ledgers\/([^/]+)$/.exec(pathname);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return null;
  }
}

async function handleGet(ledgerId, request, env) {
  if (!LEDGER_ID_PATTERN.test(ledgerId)) return errorResponse(404, 'not_found');
  const row = await env.DB.prepare(
    'SELECT auth_hash, revision, ciphertext, updated_at FROM ledgers WHERE id = ?',
  ).bind(ledgerId).first();
  if (!row) return errorResponse(404, 'not_found');
  const token = bearerToken(request);
  if (!TOKEN_PATTERN.test(token) || !timingSafeEqualText(await hashAuth(token), row.auth_hash)) {
    return errorResponse(401, 'invalid_token');
  }
  return jsonResponse({ revision: row.revision, ciphertext: row.ciphertext, updatedAt: row.updated_at });
}

async function handlePut(ledgerId, request, env) {
  if (!LEDGER_ID_PATTERN.test(ledgerId)) return errorResponse(404, 'not_found');
  const token = bearerToken(request);
  const body = await readJson(request);
  if (!body) return errorResponse(400, 'invalid_request');
  const { revision, ciphertext } = body;
  if (!Number.isInteger(revision) || revision < 1) return errorResponse(400, 'invalid_request');
  if (typeof ciphertext !== 'string') return errorResponse(400, 'invalid_request');
  if (ciphertext.length > MAX_CIPHERTEXT_LENGTH) return errorResponse(413, 'too_large');
  if (!validCiphertextShape(ciphertext)) return errorResponse(400, 'invalid_request');
  if (!TOKEN_PATTERN.test(token)) return errorResponse(401, 'invalid_token');
  const authHash = await hashAuth(token);
  const now = new Date().toISOString();
  let changes = 0;
  try {
    const result = await env.DB.prepare(
      'UPDATE ledgers SET ciphertext = ?, revision = revision + 1, updated_at = ? WHERE id = ? AND auth_hash = ? AND revision = ?',
    ).bind(ciphertext, now, ledgerId, authHash, revision).run();
    changes = Number(result?.meta?.changes ?? 0);
  } catch (error) {
    throw error;
  }
  if (changes === 1) return jsonResponse({ revision: revision + 1, updatedAt: now });
  const row = await env.DB.prepare('SELECT auth_hash, revision FROM ledgers WHERE id = ?').bind(ledgerId).first();
  if (!row) return errorResponse(404, 'not_found');
  if (!timingSafeEqualText(authHash, row.auth_hash)) return errorResponse(401, 'invalid_token');
  return errorResponse(409, 'conflict');
}

export async function handleRequest(request, env) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS_HEADERS });
  const url = new URL(request.url);
  if (request.method === 'GET' && url.pathname === '/health') {
    try {
      await env.DB.prepare('SELECT 1 AS ok').first();
      return jsonResponse({ ok: true, service: 'yantu-sync', version: 1 });
    } catch {
      return errorResponse(503, 'server_error');
    }
  }
  if (url.pathname === '/v1/ledgers') {
    if (request.method !== 'POST') return errorResponse(405, 'method_not_allowed');
    return handleCreate(request, env);
  }
  const ledgerId = ledgerIdFromPath(url.pathname);
  if (ledgerId !== null) {
    if (request.method === 'GET') return handleGet(ledgerId, request, env);
    if (request.method === 'PUT') return handlePut(ledgerId, request, env);
    return errorResponse(405, 'method_not_allowed');
  }
  return errorResponse(404, 'not_found');
}

export default {
  async fetch(request, env) {
    try {
      return await handleRequest(request, env);
    } catch (error) {
      // 不把堆栈或请求内容写入日志/响应，避免任何敏感信息外泄。
      console.error('yantu-sync internal error', error?.name || 'Error');
      return errorResponse(500, 'server_error');
    }
  },
};
