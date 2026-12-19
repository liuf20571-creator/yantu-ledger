/**
 * 流水 CSV 导出（可被 Excel / WPS 打开，不作为恢复用备份）。
 */

import { toYuanFixed } from './money.js';
import { sortEntriesAsc } from './model.js';

export const CSV_BOM = '\uFEFF';
export const CSV_EOL = '\r\n';
export const CSV_HEADERS = ['日期', '用途', '城市', '付款人', '行程', '金额（元）', '备注'];

/**
 * 防公式注入：以 = + - @（或制表符 / 回车）开头、可能被表格软件当作公式的文本，
 * 前面加一个英文单引号，让 Excel 按纯文本处理。
 */
function guardFormula(text) {
  if (/^[\s]*[=+\-@\t\r]/.test(text)) return `'${text}`;
  return text;
}

/** 单个 CSV 字段：防公式注入 + 按 RFC 4180 加引号并转义双引号。 */
export function escapeCsvField(value, options = {}) {
  const { guard = true } = options;
  let text = value === null || value === undefined ? '' : String(value);
  if (guard) text = guardFormula(text);
  if (/[",\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

function nameOf(list, id) {
  if (!id) return '';
  return list.find((item) => item.id === id)?.name || '';
}

/**
 * 生成全部流水（按日期升序）的 CSV 文本。
 * 包含 UTF-8 BOM、CRLF 换行，金额为不带千分位的两位小数。
 */
export function buildCsv(state) {
  const rows = [CSV_HEADERS.map((header) => escapeCsvField(header, { guard: false })).join(',')];
  for (const entry of sortEntriesAsc(state.entries)) {
    const fields = [
      entry.date,
      nameOf(state.categories, entry.categoryId),
      nameOf(state.cities, entry.cityId),
      nameOf(state.payers, entry.payerId),
      nameOf(state.trips, entry.tripId),
      toYuanFixed(entry.amountCents),
      entry.note || '',
    ];
    rows.push(fields.map((field, index) => escapeCsvField(field, { guard: index >= 1 && index <= 4 || index === 6 })).join(','));
  }
  return `${CSV_BOM}${rows.join(CSV_EOL)}${CSV_EOL}`;
}
