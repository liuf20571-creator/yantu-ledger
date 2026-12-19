import test from 'node:test';
import assert from 'node:assert/strict';

import { createInitialState, addEntry, deleteEntry, addTrip } from '../src/core/model.js';
import { addAnniversary } from '../src/core/story.js';
import { SyncApiError } from '../src/core/sync-api.js';
import { decryptSyncDoc, deriveSyncIdentity } from '../src/core/sync-crypto.js';
import { SyncManager, SYNC_CONFIG_KEY, SYNC_DEBOUNCE_MS } from '../src/core/sync-manager.js';
import { projectSyncState } from '../src/core/sync.js';

function memoryStorage() {
  const map = new Map();
  return {
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      map.set(key, String(value));
    },
    removeItem(key) {
      map.delete(key);
    },
    dump() {
      return Object.fromEntries(map);
    },
  };
}

function memoryStore(initial = createInitialState()) {
  return {
    state: initial,
    getState() {
      return this.state;
    },
    commit(next) {
      this.state = next;
    },
  };
}

async function sha256Hex(text) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

class MemorySyncApi {
  constructor() {
    this.rows = new Map();
    this.pulls = 0;
    this.pushes = 0;
    this.creates = 0;
  }

  async createLedger(identity, ciphertext) {
    this.creates += 1;
    if (this.rows.has(identity.ledgerId)) throw new SyncApiError('conflict', '账本编号已存在', 409);
    this.rows.set(identity.ledgerId, {
      authHash: await sha256Hex(identity.authToken),
      revision: 1,
      ciphertext,
    });
    return { revision: 1, updatedAt: null };
  }

  async _authorized(identity) {
    const row = this.rows.get(identity.ledgerId);
    if (!row) throw new SyncApiError('not_found', '没有找到这个共享账本', 404);
    if ((await sha256Hex(identity.authToken)) !== row.authHash) {
      throw new SyncApiError('invalid_token', '邀请口令不正确', 401);
    }
    return row;
  }

  async pullLedger(identity) {
    this.pulls += 1;
    const row = await this._authorized(identity);
    return { revision: row.revision, ciphertext: row.ciphertext, updatedAt: null };
  }

  async pushLedger(identity, revision, ciphertext) {
    this.pushes += 1;
    const row = await this._authorized(identity);
    if (revision !== row.revision) throw new SyncApiError('conflict', '云端版本已经变化', 409);
    row.revision += 1;
    row.ciphertext = ciphertext;
    return { revision: row.revision, updatedAt: null };
  }
}

function makeTick(start = 1_700_000_000_000) {
  let value = start;
  return () => {
    value += 1000;
    return value;
  };
}

function addExpense(store, note, amountCents = 2800, date = '2026-12-19') {
  const state = store.getState();
  const next = addEntry(
    state,
    {
      amountCents,
      date,
      categoryId: state.categories[0].id,
      cityId: state.cities[0].id,
      payerId: state.payers[0].id,
      tripId: null,
      note,
    },
    { now: '2026-12-19T10:00:00.000Z' },
  ).state;
  store.commit(next);
  return next.entries.at(-1);
}

async function waitFor(predicate, timeoutMs = 2000) {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) throw new Error('等待条件超时');
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

async function remoteDoc(server, identity) {
  const row = server.rows.get(identity.ledgerId);
  return decryptSyncDoc(row.ciphertext, identity);
}

async function remoteState(server, identity) {
  return projectSyncState(await remoteDoc(server, identity));
}

function wrapApi(api, overrides = {}) {
  return {
    createLedger: (...args) => api.createLedger(...args),
    pullLedger: (...args) => api.pullLedger(...args),
    pushLedger: (...args) => api.pushLedger(...args),
    ...overrides,
  };
}

test('同步管理器：创建共享账本、保存配置、远端只保存密文', async () => {
  const server = new MemorySyncApi();
  const storage = memoryStorage();
  const store = memoryStore();
  const manager = new SyncManager({ store, storage, api: server, now: makeTick() });

  let status = await manager.init();
  assert.equal(status.connected, false);
  assert.equal(status.phase, 'disconnected');
  assert.equal(server.creates, 0);

  addExpense(store, '只有我能看到的备注', 8888);
  const created = await manager.createSharedLedger();
  assert.match(created.inviteCode, /^YT1\./);
  assert.equal(created.revision, 1);
  assert.equal(server.creates, 1);
  assert.equal(server.rows.size, 1);
  assert.equal(manager.getInviteCode(), created.inviteCode);

  status = manager.getStatus();
  assert.equal(status.connected, true);
  assert.equal(status.phase, 'idle');
  assert.equal(status.revision, 1);
  assert.equal(status.pending, false);
  assert.equal(status.error, null);

  const identity = await deriveSyncIdentity(created.inviteCode);
  const row = server.rows.get(identity.ledgerId);
  assert.equal(row.revision, 1);
  assert.ok(!row.ciphertext.includes('只有我能看到的备注'), '密文里不应出现备注明文');
  assert.ok(!Object.values(row).includes(identity.authToken), '服务端不应存令牌明文');
  const remote = await remoteDoc(server, identity);
  assert.equal(remote.v, 1);
  assert.equal(remote.collections.entries.records.length, 1);
  assert.equal(remote.collections.entries.records[0].v.note, '只有我能看到的备注');
  assert.equal(projectSyncState(remote).entries.length, 1);

  const stored = JSON.parse(storage.getItem(SYNC_CONFIG_KEY));
  assert.equal(stored.inviteCode, created.inviteCode);
  assert.equal(stored.clientId.length, 8);
  assert.equal(projectSyncState(stored.baseDoc).entries[0].note, '只有我能看到的备注');
});

test('同步管理器：两台设备加入后互相同步，B 的设备本地数据也会合并进去', async () => {
  const server = new MemorySyncApi();
  const inviteStore = memoryStorage();
  const a = memoryStore();
  const b = memoryStore();
  addExpense(a, 'A 的晚餐', 8800);
  const bLocal = addExpense(b, 'B 加入前就有的早餐', 1500);
  const bAnniv = addAnniversary(b.getState(), { title: '我们的开始', date: '2025-12-19', yearly: true }, { now: '2026-12-19T10:00:00.000Z' });
  b.commit(bAnniv.state);
  const bTrip = addTrip(b.getState(), {
    name: 'B 的旧行程',
    startDate: '2026-11-01',
    endDate: '2026-11-03',
    budgetCents: null,
    colorId: 'lake',
    cityId: b.getState().cities[0].id,
  }, { today: '2026-12-19' });
  b.commit(bTrip.state);

  const tick = makeTick();
  const ma = new SyncManager({ store: a, storage: inviteStore, api: server, now: tick });
  const { inviteCode } = await ma.createSharedLedger();
  const mb = new SyncManager({ store: b, storage: memoryStorage(), api: server, now: tick });
  const joined = await mb.joinSharedLedger(inviteCode);

  assert.equal(joined.applied, true);
  assert.equal(joined.revision, 2);
  const id = await deriveSyncIdentity(inviteCode);
  assert.equal(server.rows.get(id.ledgerId).revision, 2);
  const remote = await remoteState(server, id);
  assert.ok(remote.entries.some((e) => e.id === bLocal.id));
  assert.ok(remote.entries.some((e) => e.note === 'A 的晚餐'));
  assert.ok(remote.trips.some((t) => t.name === 'B 的旧行程'));
  assert.ok(remote.story.anniversaries.some((anniv) => anniv.title === '我们的开始'));
  assert.equal(b.getState().entries.length, 2);
  assert.equal(mb.getStatus().pending, false);

  const pulled = await ma.syncNow('manual');
  assert.equal(pulled.applied, true);
  assert.equal(pulled.revision, 2);
  assert.ok(a.getState().entries.some((e) => e.id === bLocal.id));
  assert.ok(a.getState().trips.some((t) => t.name === 'B 的旧行程'));
  assert.equal(ma.getStatus().pending, false);
});

test('同步管理器：同时添加不同记录不会丢；409 冲突后重新拉取合并并成功', async () => {
  const server = new MemorySyncApi();
  const tick = makeTick();
  const a = memoryStore();
  const b = memoryStore();
  const ma = new SyncManager({ store: a, storage: memoryStorage(), api: server, now: tick });
  const { inviteCode } = await ma.createSharedLedger();
  const mb = new SyncManager({ store: b, storage: memoryStorage(), api: server, now: tick });
  await mb.joinSharedLedger(inviteCode);

  addExpense(a, 'A 同时在台北吃面', 3200);
  addExpense(b, 'B 同时在北京买书', 6600);

  const realPush = ma.api.pushLedger.bind(ma.api);
  let bPushedDuringA = false;
  ma.api = wrapApi(server, {
    async pushLedger(...args) {
      if (!bPushedDuringA) {
        bPushedDuringA = true;
        await mb.syncNow('manual');
      }
      return realPush(...args);
    },
  });

  const result = await ma.syncNow('manual');
  assert.equal(bPushedDuringA, true);
  assert.equal(result.skipped, false);
  assert.ok(result.revision >= 3);

  // A 的第一次推送撞上 B 刚写入的 revision，自动重拉并合并了两边记录。
  assert.deepEqual(
    a.getState().entries.map((e) => e.note).sort(),
    ['A 同时在台北吃面', 'B 同时在北京买书'].sort(),
  );
  await mb.syncNow('manual');
  assert.deepEqual(
    b.getState().entries.map((e) => e.note).sort(),
    ['A 同时在台北吃面', 'B 同时在北京买书'].sort(),
  );
  const id = await deriveSyncIdentity(inviteCode);
  const remote = await remoteState(server, id);
  assert.equal(remote.entries.length, 2);
  assert.equal(server.rows.get(id.ledgerId).revision, 3);
});

test('同步管理器：同步途中本机继续记账，新记录不会被旧快照覆盖，随后自动再推一轮', async () => {
  const server = new MemorySyncApi();
  const tick = makeTick();
  const a = memoryStore();
  const ma = new SyncManager({ store: a, storage: memoryStorage(), api: server, now: tick });
  const { inviteCode } = await ma.createSharedLedger();

  addExpense(a, '同步开始前记的 A1', 1000);
  const realPush = ma.api.pushLedger.bind(ma.api);
  let releasePush;
  let reachedPush;
  const pushGate = new Promise((resolve) => {
    releasePush = resolve;
  });
  const pushReached = new Promise((resolve) => {
    reachedPush = resolve;
  });
  let firstPush = true;
  ma.api = wrapApi(server, {
    async pushLedger(...args) {
      if (firstPush) {
        firstPush = false;
        reachedPush();
        await pushGate;
      }
      return realPush(...args);
    },
  });

  const syncing = ma.syncNow('manual');
  await pushReached;
  addExpense(a, '同步途中新记的 A2', 2000);
  releasePush();
  const result = await syncing;

  assert.equal(result.skipped, false);
  assert.ok(result.rounds >= 2);
  assert.deepEqual(a.getState().entries.map((e) => e.note).sort(), ['同步开始前记的 A1', '同步途中新记的 A2'].sort());
  assert.equal(ma.getStatus().pending, false);
  assert.equal(ma.getStatus().phase, 'idle');
  const id = await deriveSyncIdentity(inviteCode);
  const remote = await remoteState(server, id);
  assert.deepEqual(remote.entries.map((e) => e.note).sort(), ['同步开始前记的 A1', '同步途中新记的 A2'].sort());
});

test('同步管理器：后台拉取会应用远端变化、触发 onStateApplied，并传播删除', async () => {
  const server = new MemorySyncApi();
  const tick = makeTick();
  const a = memoryStore();
  const b = memoryStore();
  const ma = new SyncManager({ store: a, storage: memoryStorage(), api: server, now: tick });
  const { inviteCode } = await ma.createSharedLedger();
  const mb = new SyncManager({ store: b, storage: memoryStorage(), api: server, now: tick });
  await mb.joinSharedLedger(inviteCode);
  const target = addExpense(b, 'B 添加，等待 A 拉取', 5500);
  await mb.syncNow('manual');

  let appliedEvents = 0;
  ma.onStateApplied = ({ applied }) => {
    if (applied) appliedEvents += 1;
  };
  const result = await ma.syncNow('manual');
  assert.equal(result.applied, true);
  assert.equal(appliedEvents, 1);
  assert.equal(a.getState().entries.length, 1);
  assert.equal(a.getState().entries[0].id, target.id);

  a.commit(deleteEntry(a.getState(), target.id));
  await ma.syncNow('manual');
  await mb.syncNow('manual');
  assert.equal(b.getState().entries.length, 0);
  const id = await deriveSyncIdentity(inviteCode);
  assert.equal((await remoteState(server, id)).entries.length, 0);
});

test('同步管理器：自动同步可暂停/恢复，保留待同步标记并在恢复后立刻安排', async () => {
  const server = new MemorySyncApi();
  const tick = makeTick();
  const a = memoryStore();
  const timers = new Map();
  let nextTimer = 0;
  const ma = new SyncManager({
    store: a,
    storage: memoryStorage(),
    api: server,
    now: tick,
    setTimeoutImpl(fn, ms) {
      nextTimer += 1;
      timers.set(nextTimer, { fn, ms });
      return nextTimer;
    },
    clearTimeoutImpl(id) {
      timers.delete(id);
    },
  });
  await ma.createSharedLedger();
  ma.setAutoSync(false);
  addExpense(a, '暂停自动同步时记的一笔', 1200);
  ma.notifyLocalChange();
  assert.equal(ma.getStatus().pending, true);
  assert.equal(timers.size, 0);

  ma.setAutoSync(true);
  assert.equal(timers.size, 1);
  const first = [...timers.values()][0];
  timers.clear();
  first.fn();
  await waitFor(() => ma.getStatus().pending === false && ma.getStatus().revision === 2);
  assert.equal(ma.getStatus().phase, 'idle');
  assert.equal(timers.size, 0);

  // 自动同步开启时，再次编辑应合并约 1.2 秒内的连续修改。
  addExpense(a, '连续修改 1', 1000);
  ma.notifyLocalChange();
  addExpense(a, '连续修改 2', 2000);
  ma.notifyLocalChange();
  assert.equal(timers.size, 1);
  const pendingTimer = [...timers.values()][0];
  assert.equal(pendingTimer.ms, SYNC_DEBOUNCE_MS);
  timers.clear();
  pendingTimer.fn();
  await waitFor(() => ma.getStatus().revision === 3 && ma.getStatus().pending === false);
  assert.equal(ma.getStatus().phase, 'idle');
});

test('同步管理器：网络失败保留本机数据与待同步状态，恢复后可手动同步', async () => {
  const server = new MemorySyncApi();
  const tick = makeTick();
  const a = memoryStore();
  const ma = new SyncManager({ store: a, storage: memoryStorage(), api: server, now: tick });
  const { inviteCode } = await ma.createSharedLedger();
  addExpense(a, '断网时记的账', 3000);
  ma.notifyLocalChange();
  ma.setAutoSync(false);
  const realPull = ma.api.pullLedger.bind(ma.api);
  ma.api = wrapApi(server, {
    async pullLedger() {
      throw new SyncApiError('network', '网络好像断开了，连不上同步服务', 0);
    },
  });
  await assert.rejects(ma.syncNow('manual'), /网络好像断开了/);
  let status = ma.getStatus();
  assert.equal(status.phase, 'offline');
  assert.equal(status.pending, true);
  assert.match(status.error, /网络好像断开了/);
  assert.equal(a.getState().entries.length, 1);

  ma.api = wrapApi(server, { pullLedger: realPull });
  const result = await ma.syncNow('manual');
  assert.equal(result.revision, 2);
  status = ma.getStatus();
  assert.equal(status.phase, 'idle');
  assert.equal(status.error, null);
  assert.equal(status.pending, false);
  const id = await deriveSyncIdentity(inviteCode);
  assert.equal((await remoteState(server, id)).entries.length, 1);
});

test('同步管理器：init 不联网，重新载入可恢复身份并继续拉取；配置损坏能被清理', async () => {
  const server = new MemorySyncApi();
  const storage = memoryStorage();
  const a = memoryStore();
  const tick = makeTick();
  const first = new SyncManager({ store: a, storage, api: server, now: tick });
  const { inviteCode } = await first.createSharedLedger();
  const id = await deriveSyncIdentity(inviteCode);
  const b = memoryStore();
  const mb = new SyncManager({ store: b, storage: memoryStorage(), api: server, now: tick });
  await mb.joinSharedLedger(inviteCode);
  addExpense(b, '远端新记录', 4200);
  await mb.syncNow('manual');

  const pullsBefore = server.pulls;
  const second = new SyncManager({ store: a, storage, api: server, now: tick });
  const status = await second.init();
  assert.equal(status.connected, true);
  assert.equal(status.phase, 'idle');
  assert.equal(status.revision, 1);
  assert.equal(server.pulls, pullsBefore, 'init 只解码本地配置，不应自己发网络请求');
  const result = await second.syncNow('manual');
  assert.equal(result.applied, true);
  assert.equal(result.revision, 2);
  assert.equal(a.getState().entries[0].note, '远端新记录');
  assert.equal(second.getInviteCode(), inviteCode);

  const badStorage = memoryStorage();
  badStorage.setItem(SYNC_CONFIG_KEY, JSON.stringify({ version: 1 }));
  const broken = new SyncManager({ store: memoryStore(), storage: badStorage, api: server, now: tick });
  const brokenStatus = await broken.init();
  assert.equal(brokenStatus.connected, false);
  assert.equal(brokenStatus.phase, 'error');
  assert.match(brokenStatus.error, /同步设置/);
  broken.disconnect();
  assert.equal(badStorage.getItem(SYNC_CONFIG_KEY), null);
  assert.equal(broken.getStatus().phase, 'disconnected');
  assert.equal((await remoteState(server, id)).entries[0].note, '远端新记录', '断开连接不会删除云端数据');
});
