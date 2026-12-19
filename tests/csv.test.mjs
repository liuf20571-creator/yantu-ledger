import test from 'node:test';
import assert from 'node:assert/strict';

import {
  CSV_BOM,
  CSV_EOL,
  CSV_HEADERS,
  buildCsv,
  escapeCsvField,
} from '../src/core/csv.js';
import {
  addEntry,
  addOption,
  addTrip,
  createInitialState,
} from '../src/core/model.js';

const NOW = '2026-12-18T10:00:00.000Z';

test('CSV 字段转义：逗号、引号、换行与普通文本', () => {
  assert.equal(escapeCsvField('plain'), 'plain');
  assert.equal(escapeCsvField('美食'), '美食');
  assert.equal(escapeCsvField(''), '');
  assert.equal(escapeCsvField(null), '');
  assert.equal(escapeCsvField(undefined), '');
  assert.equal(escapeCsvField(1250), '1250');
  assert.equal(escapeCsvField('a,b'), '"a,b"');
  assert.equal(escapeCsvField('a"b'), '"a""b"');
  assert.equal(escapeCsvField('a,b"c'), '"a,b""c"');
  assert.equal(escapeCsvField('a\nb'), '"a\nb"');
  assert.equal(escapeCsvField('a\rb'), '"a\rb"');
  assert.equal(escapeCsvField('a\r\nb'), '"a\r\nb"');
  assert.equal(escapeCsvField('a,b', { guard: false }), '"a,b"');
});

test('CSV 防公式注入：危险前缀加单引号，数字字段不受影响', () => {
  assert.equal(escapeCsvField('=1+1'), "'=1+1");
  assert.equal(escapeCsvField('+86'), "'+86");
  assert.equal(escapeCsvField('-5'), "'-5");
  assert.equal(escapeCsvField('@cmd'), "'@cmd");
  assert.equal(escapeCsvField('\tfoo'), "'\tfoo");
  assert.equal(escapeCsvField('\rfoo'), "\"'\rfoo\"");
  assert.equal(escapeCsvField(' -sum'), "' -sum");
  assert.equal(escapeCsvField('=1+1', { guard: false }), '=1+1');
  assert.equal(escapeCsvField('=1+1,2'), "\"'=1+1,2\"");
  assert.equal(escapeCsvField('普通文本=1'), '普通文本=1');
  assert.equal(escapeCsvField('a=b'), 'a=b');
  assert.equal(escapeCsvField(''), '');
});

function sampleState() {
  let state = createInitialState();
  state = addOption(state, 'category', { name: '=SUM(A1)', emoji: '🧮' }, { id: 'cat_formula' }).state;
  state = addOption(state, 'city', { name: '+上海' }, { id: 'city_plus' }).state;
  state = addOption(state, 'city', { name: '-深圳' }, { id: 'city_minus' }).state;
  state = addOption(state, 'payer', { name: '@某人' }, { id: 'payer_at' }).state;
  state = addTrip(state, {
    name: '=行程', startDate: '2026-12-18', endDate: '2026-12-19', budgetCents: null,
  }, { id: 'trip_formula', now: NOW }).state;
  state = addEntry(state, {
    amountCents: 1250, date: '2026-12-18', categoryId: 'cat_formula', cityId: 'city_plus',
    payerId: 'payer_at', tripId: 'trip_formula', note: '@用户, 你好',
  }, { id: 'e_formula', now: NOW }).state;
  state = addEntry(state, {
    amountCents: 123456, date: '2026-12-17', categoryId: 'cat_food', cityId: null,
    payerId: 'payer_me', tripId: null, note: '普通备注',
  }, { id: 'e_plain', now: '2026-12-17T09:00:00.000Z' }).state;
  state = addEntry(state, {
    amountCents: 5, date: '2026-12-19', categoryId: 'cat_food', cityId: 'city_minus',
    payerId: 'payer_me', tripId: null, note: '带"引号",和逗号',
  }, { id: 'e_quotes', now: '2026-12-19T09:00:00.000Z' }).state;
  return state;
}

test('CSV 导出：BOM、表头、CRLF、日期升序、金额两位小数与空城市', () => {
  const csv = buildCsv(sampleState());
  assert.ok(csv.startsWith(CSV_BOM));
  assert.equal(CSV_HEADERS.join(','), '日期,用途,城市,付款人,行程,金额（元）,备注');
  assert.ok(csv.startsWith(`${CSV_BOM}日期,用途,城市,付款人,行程,金额（元）,备注${CSV_EOL}`));
  assert.ok(csv.endsWith(CSV_EOL));
  assert.ok(!csv.slice(1, -2).includes('\n') || csv.includes('带""引号""'), '行分隔使用 CRLF');
  assert.ok(csv.includes(`${CSV_EOL}2026-12-17,美食,,我,,1234.56,普通备注${CSV_EOL}`));
  assert.ok(csv.includes(`${CSV_EOL}2026-12-18,'=SUM(A1),'+上海,'@某人,'=行程,12.50,"'@用户, 你好"${CSV_EOL}`));
  assert.ok(csv.includes(`2026-12-19,美食,'-深圳,我,,0.05,"带""引号"",和逗号"${CSV_EOL}`));
  // 日期与金额由数字开头，不能加防公式单引号；金额无千分位
  assert.ok(!csv.includes("'2026-12-17"));
  assert.ok(!csv.includes("'1234.56"));
  assert.ok(!csv.includes('1,234.56'));
  // 日期升序：12-17 在 12-18 前，12-18 在 12-19 前
  assert.ok(csv.indexOf('2026-12-17') < csv.indexOf('2026-12-18'));
  assert.ok(csv.indexOf('2026-12-18') < csv.indexOf('2026-12-19'));
});

test('CSV 导出：没有流水时只有表头', () => {
  const csv = buildCsv(createInitialState());
  assert.equal(csv, `${CSV_BOM}日期,用途,城市,付款人,行程,金额（元）,备注${CSV_EOL}`);
});

test('CSV 导出：备注中的换行被保留在引号字段内', () => {
  let state = createInitialState();
  state = addEntry(state, {
    amountCents: 100, date: '2026-12-18', categoryId: 'cat_food', cityId: null,
    payerId: 'payer_me', tripId: null, note: '第一行\n带"引号"的第二行',
  }, { id: 'e_note', now: NOW }).state;
  const csv = buildCsv(state);
  assert.ok(csv.includes('2026-12-18,美食,,我,,1.00,"第一行\n带""引号""的第二行"'));
});

test('CSV 导出：缺失引用不崩溃，对应名称留空', () => {
  const state = sampleState();
  const broken = { ...state, categories: [], payers: [], trips: [], cities: [] };
  const csv = buildCsv(broken);
  assert.ok(csv.includes(`${CSV_EOL}2026-12-17,,,,,1234.56,普通备注${CSV_EOL}`));
  assert.ok(csv.includes('1234.56'));
  assert.ok(csv.startsWith(CSV_BOM));
});
