import test from 'node:test';
import assert from 'node:assert/strict';

import {
  PAYER_AVATAR_MAX_LENGTH,
  PAYER_AVATAR_PREFIX,
  isValidPayerAvatar,
} from '../src/core/avatar.js';
import {
  ValidationError,
  addOption,
  createInitialState,
  updateOption,
} from '../src/core/model.js';
import {
  BACKUP_VERSION,
  buildBackup,
  parseBackup,
} from '../src/core/backup.js';
import {
  ENVELOPE_VERSION,
  loadState,
  serializeState,
} from '../src/core/storage.js';
import {
  createSyncDoc,
  diffStateToSyncDoc,
  normalizeStateForSync,
  projectSyncState,
} from '../src/core/sync.js';

const EXPORTED = '2026-12-20T03:00:00.000Z';
const VALID = `${PAYER_AVATAR_PREFIX}/9j/AAAA`;
const BROKEN = `${PAYER_AVATAR_PREFIX}/9j/AAAAA`;
const clone = (value) => JSON.parse(JSON.stringify(value));
const MAX_BODY_LENGTH = Math.floor((PAYER_AVATAR_MAX_LENGTH - PAYER_AVATAR_PREFIX.length) / 4) * 4;
const MAX_VALID = `${PAYER_AVATAR_PREFIX}/9j/${'A'.repeat(MAX_BODY_LENGTH - 4)}`;

function expectAvatarError(fn, part = '头像') {
  assert.throws(fn, (error) => {
    assert.ok(error instanceof ValidationError);
    assert.ok(Object.values(error.errors).some((message) => message.includes(part)));
    return true;
  });
}

test('付款人头像校验：只接受长度受限的 JPEG data URL', () => {
  assert.equal(isValidPayerAvatar(VALID), true);
  assert.equal(PAYER_AVATAR_PREFIX, 'data:image/jpeg;base64,');
  assert.equal(PAYER_AVATAR_MAX_LENGTH, 80000);
  for (const bad of [
    null, '', '照片', 'https://example.com/a.jpg', 'data:image/png;base64,/9j/AAAA',
    'data:image/jpeg;base64,AAAA', `${PAYER_AVATAR_PREFIX}/9j/AA=A`,
    `${PAYER_AVATAR_PREFIX}/9j/AAA`, `${PAYER_AVATAR_PREFIX}/9j/AAAA\n`,
    `${MAX_VALID}AAAA`,
  ]) {
    assert.equal(isValidPayerAvatar(bad), false, String(bad).slice(0, 60));
  }
  assert.equal(MAX_VALID.length, PAYER_AVATAR_PREFIX.length + MAX_BODY_LENGTH);
  assert.ok(MAX_VALID.length <= PAYER_AVATAR_MAX_LENGTH);
  assert.equal(isValidPayerAvatar(MAX_VALID), true);
});

test('付款人头像：仅付款人可保存，添加、保留、替换和清除走同一套选项校验', () => {
  let state = createInitialState();
  const added = addOption(state, 'payer', { name: '小林', avatar: VALID }, { id: 'payer_lin' });
  state = added.state;
  assert.deepEqual(added.item, { id: 'payer_lin', name: '小林', avatar: VALID });
  assert.equal(state.payers.find((payer) => payer.id === 'payer_lin').avatar, VALID);

  // 只改名不带 avatar 时保留原头像。
  const renamed = updateOption(state, 'payer', 'payer_lin', { name: '林林', avatar: VALID });
  assert.equal(renamed.item.avatar, VALID);
  assert.equal(renamed.item.name, '林林');

  // 保存空字符串可移除旧头像，不会留下空字段。
  const cleared = updateOption(renamed.state, 'payer', 'payer_lin', { name: '林林', avatar: '' });
  assert.equal('avatar' in cleared.item, false);
  assert.equal('avatar' in cleared.state.payers.find((payer) => payer.id === 'payer_lin'), false);

  expectAvatarError(() => addOption(state, 'payer', { name: '盗图', avatar: BROKEN }));
  expectAvatarError(() => addOption(state, 'payer', { name: '外链', avatar: 'https://example.com/a.jpg' }));
  expectAvatarError(() => updateOption(state, 'payer', 'payer_lin', { name: '林林', avatar: 'data:image/svg+xml;base64,PHN2Zz4=' }));
  // 非付款人不会把头像字段带入账本，备份里也不会出现未知字段。
  const category = addOption(state, 'category', { name: '带图用途', avatar: VALID });
  const city = addOption(state, 'city', { name: '带图城市', avatar: VALID });
  assert.equal('avatar' in category.item, false);
  assert.equal('avatar' in city.item, false);
  assert.equal('avatar' in category.state.categories.find((item) => item.id === category.item.id), false);
  assert.equal('avatar' in city.state.cities.find((item) => item.id === city.item.id), false);
  assert.equal(state.payers.find((payer) => payer.id === 'payer_me').avatar, undefined);
});

test('头像备份：v5 往返保留，v4 旧备份照常导入，非法头像拒绝', () => {
  let state = addOption(createInitialState(), 'payer', { name: '小林', avatar: VALID }, { id: 'payer_lin' }).state;
  state = updateOption(state, 'payer', 'payer_me', { name: '我', avatar: VALID }).state;
  const backup = buildBackup(state, EXPORTED);
  assert.equal(BACKUP_VERSION, 5);
  assert.equal(backup.version, 5);
  const parsed = parseBackup(JSON.stringify(backup));
  assert.equal(parsed.ok, true);
  assert.deepEqual(parsed.state.payers, state.payers);
  assert.equal(parsed.state.payers.find((payer) => payer.id === 'payer_lin').avatar, VALID);
  assert.equal(parsed.summary.payers, 4);

  // 旧版 v4 备份没有头像，仍可直接导入，并由新版本继续导出为 v5。
  const oldEnvelope = clone(buildBackup(createInitialState(), EXPORTED));
  oldEnvelope.version = 4;
  const old = parseBackup(JSON.stringify(oldEnvelope));
  assert.equal(old.ok, true);
  assert.equal(buildBackup(old.state, EXPORTED).version, 5);
  assert.equal('avatar' in old.state.payers[0], false);

  const forged = clone(backup);
  forged.data.payers.find((payer) => payer.id === 'payer_lin').avatar = 'data:image/svg+xml;base64,PHN2Zz4=';
  const bad = parseBackup(JSON.stringify(forged));
  assert.equal(bad.ok, false);
  assert.ok(bad.errors.some((message) => message.includes('头像')));

  const oldWithAvatar = clone(backup);
  oldWithAvatar.version = 4;
  const rejectedOld = parseBackup(JSON.stringify(oldWithAvatar));
  assert.equal(rejectedOld.ok, false);
});

test('头像本机存储：v5 完整往返，原始坏头像不会被静默清理', () => {
  let state = createInitialState();
  state = addOption(state, 'payer', { name: '小林', avatar: VALID }, { id: 'payer_lin' }).state;
  const raw = serializeState(state);
  assert.equal(ENVELOPE_VERSION, 5);
  assert.equal(JSON.parse(raw).version, 5);
  const loaded = loadState(raw);
  assert.equal(loaded.status, 'ok');
  assert.deepEqual(loaded.state, state);

  const broken = JSON.parse(raw);
  broken.state.payers.find((payer) => payer.id === 'payer_lin').avatar = BROKEN;
  const badRaw = JSON.stringify(broken);
  const rejected = loadState(badRaw);
  assert.equal(rejected.status, 'corrupt');
  assert.equal(rejected.raw, badRaw);
  assert.ok(rejected.errors.some((message) => message.includes('头像')));
});

test('头像云同步：头像随付款人 LWW 记录同步，旧文档与损坏头像安全降级', () => {
  const empty = createInitialState();
  const base = createSyncDoc(empty, { nowMs: 1000, clientId: 'aaaaaaaa' });
  const withAvatar = updateOption(empty, 'payer', 'payer_me', { name: '我', avatar: VALID }).state;
  const diff = diffStateToSyncDoc(base, withAvatar, { nowMs: 2000, clientId: 'aaaaaaaa' });
  assert.equal(diff.changed, true);
  const projected = projectSyncState(diff.doc);
  assert.equal(projected.payers.find((payer) => payer.id === 'payer_me').avatar, VALID);

  const removed = updateOption(withAvatar, 'payer', 'payer_me', { name: '我', avatar: '' }).state;
  const cleared = diffStateToSyncDoc(diff.doc, removed, { nowMs: 3000, clientId: 'aaaaaaaa' });
  const projectedCleared = projectSyncState(cleared.doc);
  assert.equal('avatar' in projectedCleared.payers.find((payer) => payer.id === 'payer_me'), false);

  const damaged = clone(withAvatar);
  damaged.payers.find((payer) => payer.id === 'payer_me').avatar = 'javascript:alert(1)';
  const normalized = normalizeStateForSync(damaged);
  assert.equal('avatar' in normalized.payers.find((payer) => payer.id === 'payer_me'), false);
  assert.equal(isValidPayerAvatar(damaged.payers.find((payer) => payer.id === 'payer_me').avatar), false);
});
