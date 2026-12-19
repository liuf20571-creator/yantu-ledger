/**
 * 金额工具。账本里所有金额都以「分」为单位保存为整数。
 */

export const MAX_CENTS = 999_999_999; // ¥9,999,999.99

function parseFailure(code, error) {
  return { ok: false, code, error };
}

function groupDigits(text) {
  return String(text).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/**
 * 把用户输入的元金额解析成整数分。
 * 允许 ¥、逗号和空格，但拒绝负数、超过两位小数和超出上限的金额。
 */
export function parseYuan(raw) {
  if (raw === null || raw === undefined) return parseFailure('empty', '请输入金额');
  let text = String(raw).trim().replace(/[¥￥,\s]/g, '');
  if (!text) return parseFailure('empty', '请输入金额');
  if (text.startsWith('+')) text = text.slice(1);
  if (text.startsWith('-')) return parseFailure('format', '金额必须是正数');
  if (!/^\d+(?:\.\d{0,2})?$/.test(text)) {
    return parseFailure('format', '金额格式不正确，最多保留两位小数');
  }
  const [wholePart, fraction = ''] = text.split('.');
  if (wholePart.length > 9) return parseFailure('too_large', `金额不能超过 ${formatYuan(MAX_CENTS)}`);
  const cents = Number(wholePart) * 100 + Number(fraction.padEnd(2, '0'));
  if (!Number.isSafeInteger(cents)) return parseFailure('format', '金额格式不正确');
  if (cents === 0) return parseFailure('zero', '金额必须大于 0');
  if (cents > MAX_CENTS) return parseFailure('too_large', `金额不能超过 ${formatYuan(MAX_CENTS)}`);
  return { ok: true, cents };
}

/**
 * 可留空的金额（预算）解析。空字符串、null、undefined 都表示没有设置。
 */
export function parseOptionalYuan(raw) {
  if (raw === null || raw === undefined) return { ok: true, cents: null };
  if (typeof raw === 'string' && raw.trim() === '') return { ok: true, cents: null };
  return parseYuan(raw);
}

/** 给输入框回填金额：12.50 -> "12.5"，12.00 -> "12"。 */
export function toYuanInput(cents) {
  if (cents === null || cents === undefined) return '';
  return (Number(cents) / 100).toFixed(2).replace(/\.?0+$/, '');
}

/** 给 CSV 和输入框使用的两位小数金额（不含符号、千分位）。 */
export function toYuanFixed(cents) {
  return (Number(cents) / 100).toFixed(2);
}

/** ¥1,234.50 的展示格式。 */
export function formatYuan(cents, options = {}) {
  const { symbol = true } = options;
  const safe = Number.isFinite(Number(cents)) ? Math.round(Number(cents)) : 0;
  const sign = safe < 0 ? '-' : '';
  const abs = Math.abs(safe);
  const whole = Math.floor(abs / 100);
  const fraction = String(abs % 100).padStart(2, '0');
  return `${sign}${symbol ? '¥' : ''}${groupDigits(whole)}.${fraction}`;
}

/** 图表标签用的紧凑金额：¥1,234 / ¥1.2万。 */
export function formatCompactYuan(cents) {
  const safe = Number.isFinite(Number(cents)) ? Math.round(Number(cents)) : 0;
  const sign = safe < 0 ? '-' : '';
  const abs = Math.abs(safe);
  if (abs === 0) return '¥0';
  const yuan = abs / 100;
  if (yuan >= 10000) {
    const wan = yuan / 10000;
    const value = wan >= 100 ? Math.round(wan).toString() : wan.toFixed(1).replace(/\.0$/, '');
    return `${sign}¥${value}万`;
  }
  const rounded = Math.round(yuan);
  if (rounded === 0) return `${sign}¥${yuan.toFixed(1).replace(/\.0$/, '')}`;
  return `${sign}¥${groupDigits(rounded)}`;
}

/** 占比展示：45% / 45.2% / 100%。 */
export function formatPercent(percent) {
  if (!Number.isFinite(percent)) return '0%';
  const rounded = Math.round(percent * 10) / 10;
  return `${Number.isInteger(rounded) ? rounded : rounded.toFixed(1)}%`;
}
