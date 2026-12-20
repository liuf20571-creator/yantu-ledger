/**
 * 付款人头像的界面辅助：默认图标、图片选择控件，以及本地裁切压缩。
 * 选中的照片不会离开当前设备；结果只作为账本里的 JPEG data URL。
 */

import {
  PAYER_AVATAR_MAX_LENGTH,
  PAYER_AVATAR_PREFIX,
  isValidPayerAvatar,
} from '../core/avatar.js';
import { icon } from './icons.js';

export const PAYER_AVATAR_FILE_MAX_BYTES = 15 * 1024 * 1024;
export const PAYER_AVATAR_SIZE = 192;
export const PAYER_AVATAR_QUALITIES = [0.82, 0.72];
export const PAYER_AVATAR_BACKGROUND = '#F3EFE6';

function esc(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

const AVATAR_SIZES = { xs: 18, sm: 22, md: 32, lg: 58 };

/** 一张付款人头像：有合法照片就用照片，否则沿用原来的默认用户图标。 */
export function payerAvatarHtml(payer, options = {}) {
  const size = AVATAR_SIZES[options.size] ? options.size : 'sm';
  const extraClass = options.className ? ` ${esc(options.className)}` : '';
  const avatar = isValidPayerAvatar(payer?.avatar) ? payer.avatar : '';
  return `<span class="payer-avatar payer-avatar-${size}${extraClass}" aria-hidden="true">${avatar
    ? `<img src="${esc(avatar)}" alt="" draggable="false">`
    : icon('user', 'icon', AVATAR_SIZES[size])}</span>`;
}

/** 付款人管理表单里的头像选择器（新增/编辑共用）。 */
export function payerAvatarPickerHtml(payer = null) {
  const inputId = `payer-avatar-${payer?.id ? esc(payer.id) : 'new'}`;
  const avatar = isValidPayerAvatar(payer?.avatar) ? payer.avatar : '';
  return [
    '<div class="payer-avatar-editor" data-payer-avatar-editor>',
    '<div class="payer-avatar-preview" data-payer-avatar-preview>',
    payerAvatarHtml({ avatar }, { size: 'lg' }),
    '</div>',
    '<div class="payer-avatar-copy">',
    '<span class="field-label">头像 <span class="optional">可选</span></span>',
    `<input id="${inputId}" class="sr-only payer-avatar-file" type="file" accept="image/*" data-payer-avatar-file>`,
    '<div class="payer-avatar-actions">',
    `<label class="btn btn-secondary btn-small payer-avatar-pick" for="${inputId}"><span data-payer-avatar-pick-text>${avatar ? '更换图片' : '选择图片'}</span></label>`,
    `<button type="button" class="btn btn-ghost btn-small payer-avatar-remove" data-action="payer-avatar-remove"${avatar ? '' : ' hidden'}>移除</button>`,
    '</div>',
    '<p class="field-hint payer-avatar-hint">在本机居中裁成方形并压缩。随账本保存；开启云同步时，头像也会随账本端到端加密同步。</p>',
    '<p class="payer-avatar-status" data-payer-avatar-status role="status" aria-live="polite"></p>',
    '<p class="field-error" data-error-for="avatar"></p>',
    '</div>',
    `<input type="hidden" name="avatar" value="${esc(avatar)}" data-payer-avatar-value>`,
    '</div>',
  ].join('');
}

/** 先做便宜的文件级检查，避免把明显不支持的文件交给浏览器解码。 */
export function validatePayerAvatarFile(file) {
  if (!file || typeof file !== 'object') return '还没有选择图片';
  if (file.size === 0) return '图片文件是空的，请换一张';
  if (file.size > PAYER_AVATAR_FILE_MAX_BYTES) return '图片超过 15MB，请换一张小一点的';
  const type = typeof file.type === 'string' ? file.type.toLowerCase() : '';
  const name = typeof file.name === 'string' ? file.name : '';
  if (type === 'image/svg+xml' || /\.svgz?$/i.test(name)) return '不支持 SVG 图片，请换一张照片';
  if (type && !type.startsWith('image/')) return '只支持图片文件，请选择 JPG、PNG 等照片';
  if (type === 'image/heic' || type === 'image/heif' || /\.heic$|\.heif$/i.test(name)) {
    return '这张 HEIC 照片无法在浏览器里读取，请换一张 JPG 或 PNG';
  }
  return '';
}

/** 居中方形裁切源图需要的区域。 */
export function getCenteredSquareCrop(width, height) {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return null;
  }
  const size = Math.min(width, height);
  return { sx: (width - size) / 2, sy: (height - size) / 2, size };
}

async function loadDecodedImage(file) {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        cleanup: () => bitmap.close?.(),
      };
    } catch {
      // 某些浏览器不支持这个选项，或解码器不认这个格式；再用 <img> 试一次。
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.decoding = 'async';
    await new Promise((resolve, reject) => {
      image.onload = resolve;
      image.onerror = () => reject(new Error('decode failed'));
      image.src = url;
    });
    if (!image.naturalWidth || !image.naturalHeight) throw new Error('empty image');
    return {
      source: image,
      width: image.naturalWidth,
      height: image.naturalHeight,
      cleanup: () => URL.revokeObjectURL(url),
    };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}

function encodeAvatarCanvas(canvas) {
  for (const quality of PAYER_AVATAR_QUALITIES) {
    const dataUrl = canvas.toDataURL('image/jpeg', quality);
    if (typeof dataUrl === 'string'
      && dataUrl.startsWith(PAYER_AVATAR_PREFIX)
      && dataUrl.length <= PAYER_AVATAR_MAX_LENGTH
      && isValidPayerAvatar(dataUrl)) {
      return dataUrl;
    }
  }
  return null;
}

/**
 * 读取本地图片，按 EXIF 方向显示后居中裁成方形，再压成 192×192 JPEG。
 * 永不抛出：返回 { ok: true, dataUrl } 或 { ok: false, error }，方便表单保留旧头像。
 */
export async function processPayerAvatarFile(file, dependencies = {}) {
  const invalid = validatePayerAvatarFile(file);
  if (invalid) return { ok: false, error: invalid };
  let decoded;
  try {
    decoded = await loadDecodedImage(file);
  } catch {
    return { ok: false, error: '无法读取这张图片，请换一张 JPG 或 PNG 照片' };
  }
  try {
    const crop = getCenteredSquareCrop(decoded.width, decoded.height);
    if (!crop) return { ok: false, error: '无法读取这张图片，请换一张照片' };
    const canvas = dependencies.createCanvas
      ? dependencies.createCanvas(PAYER_AVATAR_SIZE, PAYER_AVATAR_SIZE)
      : document.createElement('canvas');
    if (dependencies.createCanvas === undefined) {
      canvas.width = PAYER_AVATAR_SIZE;
      canvas.height = PAYER_AVATAR_SIZE;
    }
    const context = canvas.getContext('2d');
    if (!context) return { ok: false, error: '浏览器无法处理这张图片，请换一张照片' };
    context.fillStyle = PAYER_AVATAR_BACKGROUND;
    context.fillRect(0, 0, PAYER_AVATAR_SIZE, PAYER_AVATAR_SIZE);
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';
    context.drawImage(
      decoded.source,
      crop.sx, crop.sy, crop.size, crop.size,
      0, 0, PAYER_AVATAR_SIZE, PAYER_AVATAR_SIZE,
    );
    const dataUrl = encodeAvatarCanvas(canvas);
    if (!dataUrl) {
      return { ok: false, error: '图片内容太复杂，裁切压缩后仍超出大小限制，请换一张更简单的照片' };
    }
    return { ok: true, dataUrl };
  } catch {
    return { ok: false, error: '浏览器无法处理这张图片，请换一张照片' };
  } finally {
    decoded.cleanup?.();
  }
}
