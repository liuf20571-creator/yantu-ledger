/**
 * 云同步的密码学小工具。主密钥只存在于邀请口令和本机 localStorage 中：
 * - 用 HKDF-SHA256 从主密钥派生 ledgerId、服务端鉴权令牌与 AES-GCM 加密密钥；
 * - 服务端只看到 ledgerId 与鉴权令牌的哈希，以及 AES-GCM 密文；
 * - 云文档用随机 IV 加密，并把 ledgerId 作为附加认证数据，防止密文被搬到其他账本。
 */

export const INVITE_PREFIX = 'YT1.';
export const INVITE_VERSION = 1;

export class SyncCryptoError extends Error {
  constructor(message) {
    super(message);
    this.name = 'SyncCryptoError';
  }
}

function getCrypto() {
  if (!globalThis.crypto?.subtle) throw new SyncCryptoError('当前环境不支持端到端加密');
  return globalThis.crypto;
}

function bytesToBase64Url(bytes) {
  let binary = '';
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(text) {
  if (typeof text !== 'string' || !/^[A-Za-z0-9_-]*$/.test(text)) {
    throw new SyncCryptoError('邀请口令或密文编码不正确');
  }
  const padded = text.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((text.length + 3) % 4);
  try {
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
    return bytes;
  } catch {
    throw new SyncCryptoError('邀请口令或密文编码不正确');
  }
}

function utf8(text) {
  return new TextEncoder().encode(text);
}

/**
 * 清理用户从聊天工具里复制来的空白与换行；不改变大小写（base64url 区分大小写）。
 */
export function normalizeInviteCode(input) {
  const compact = String(input ?? '').replace(/\s+/g, '');
  if (!compact) return '';
  if (compact.slice(0, 4).toLowerCase() === 'yt1.') return `${INVITE_PREFIX}${compact.slice(4)}`;
  return compact;
}

async function deriveSyncIdentityFromBytes(masterKey, inviteCode) {
  const crypto = getCrypto();
  const hkdfKey = await crypto.subtle.importKey('raw', masterKey, 'HKDF', false, ['deriveBits', 'deriveKey']);
  const base = { name: 'HKDF', hash: 'SHA-256', salt: utf8('yantu-ledger:sync:kdf:v1') };
  const bits = async (info, bytes) => new Uint8Array(await crypto.subtle.deriveBits({ ...base, info: utf8(info) }, hkdfKey, bytes * 8));
  const ledgerId = bytesToBase64Url((await bits('ledger-id', 16)).subarray(0, 16));
  const authToken = bytesToBase64Url(await bits('auth-token', 32));
  const encKey = await crypto.subtle.deriveKey(
    { ...base, info: utf8('doc-encryption-key') },
    hkdfKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
  return { inviteCode, ledgerId, authToken, encKey };
}

/**
 * 创建一个全新的共享账本身份。邀请口令 = 前缀 + 32 字节随机主密钥。
 * 得到口令的人可以读写这云端副本；服务端永远拿不到主密钥。
 */
export async function createSyncIdentity() {
  const crypto = getCrypto();
  const masterKey = new Uint8Array(32);
  crypto.getRandomValues(masterKey);
  const inviteCode = `${INVITE_PREFIX}${bytesToBase64Url(masterKey)}`;
  return deriveSyncIdentityFromBytes(masterKey, inviteCode);
}

export async function deriveSyncIdentity(input) {
  const inviteCode = normalizeInviteCode(input);
  if (!inviteCode.startsWith(INVITE_PREFIX) || inviteCode.length < INVITE_PREFIX.length + 20) {
    throw new SyncCryptoError('邀请口令格式不正确，请向 TA 再要一次完整的口令');
  }
  const masterKey = base64UrlToBytes(inviteCode.slice(INVITE_PREFIX.length));
  if (masterKey.length !== 32) {
    throw new SyncCryptoError('邀请口令长度不正确，可能复制时漏掉了字符');
  }
  return deriveSyncIdentityFromBytes(masterKey, inviteCode);
}

function additionalData(ledgerId) {
  return utf8(`yantu-ledger:sync-doc:v1:${ledgerId}`);
}

/** 把同步文档加密为可交给服务端的 JSON 字符串。 */
export async function encryptSyncDoc(doc, identity) {
  const crypto = getCrypto();
  const iv = new Uint8Array(12);
  crypto.getRandomValues(iv);
  const plaintext = utf8(JSON.stringify(doc));
  const encrypted = new Uint8Array(await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: additionalData(identity.ledgerId) },
    identity.encKey,
    plaintext,
  ));
  return JSON.stringify({
    v: 1,
    alg: 'A256GCM',
    iv: bytesToBase64Url(iv),
    ciphertext: bytesToBase64Url(encrypted),
  });
}

/** 解密并返回同步文档对象。密文损坏、口令不对或劫持到其他账本都会在这里被拒绝。 */
export async function decryptSyncDoc(payload, identity) {
  let envelope;
  try {
    envelope = typeof payload === 'string' ? JSON.parse(payload) : payload;
  } catch {
    throw new SyncCryptoError('云端保存的数据不是有效的加密文件');
  }
  if (!envelope || envelope.v !== 1 || envelope.alg !== 'A256GCM' || typeof envelope.iv !== 'string' || typeof envelope.ciphertext !== 'string') {
    throw new SyncCryptoError('云端保存的数据格式不正确');
  }
  const iv = base64UrlToBytes(envelope.iv);
  const ciphertext = base64UrlToBytes(envelope.ciphertext);
  if (iv.length !== 12 || ciphertext.length < 16) throw new SyncCryptoError('云端保存的数据格式不正确');
  try {
    const plaintext = await getCrypto().subtle.decrypt(
      { name: 'AES-GCM', iv, additionalData: additionalData(identity.ledgerId) },
      identity.encKey,
      ciphertext,
    );
    return JSON.parse(new TextDecoder().decode(plaintext));
  } catch {
    throw new SyncCryptoError('无法解密云端账本：邀请口令可能不正确，或者数据已损坏');
  }
}
