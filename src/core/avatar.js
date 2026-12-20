/**
 * 付款人头像的数据约定。
 *
 * 头像只接受应用在本地从真实照片裁切、压缩后的 JPEG data URL；SVG、外链、
 * 任意长文本都不会进入账本，也不会被同步或备份。
 */

export const PAYER_AVATAR_PREFIX = 'data:image/jpeg;base64,';
export const PAYER_AVATAR_MAX_LENGTH = 80000;

const PAYER_AVATAR_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/;

export function isValidPayerAvatar(value) {
  if (typeof value !== 'string' || value.length > PAYER_AVATAR_MAX_LENGTH) return false;
  if (!value.startsWith(PAYER_AVATAR_PREFIX)) return false;
  const body = value.slice(PAYER_AVATAR_PREFIX.length);
  return body.length >= 8
    && body.length % 4 === 0
    && body.startsWith('/9j/')
    && PAYER_AVATAR_PATTERN.test(body);
}
