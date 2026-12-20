import test from 'node:test';
import assert from 'node:assert/strict';

import {
  addEntry,
  addTrip,
  createInitialState,
  deleteEntry,
  setCategoryBudget,
  setMonthlyBudget,
  updateEntry,
  updateOption,
  updateTrip,
  ValidationError,
} from '../src/core/model.js';
import { addAnniversary, setTogetherSince } from '../src/core/story.js';
import { validateStateData } from '../src/core/backup.js';
import {
  BUDGET_CATEGORY_PREFIX,
  SYNC_DOC_VERSION,
  createEmptySyncDoc,
  createLocalMergePatch,
  createSyncClientId,
  createSyncDoc,
  deepEqualSync,
  diffStateToSyncDoc,
  isSyncClock,
  mergeSyncDocs,
  nextSyncClock,
  normalizeStateForSync,
  projectSyncState,
  upgradeSyncDoc,
} from '../src/core/sync.js';
import {
  INVITE_PREFIX,
  SyncCryptoError,
  createSyncIdentity,
  decryptSyncDoc,
  deriveSyncIdentity,
  encryptSyncDoc,
  normalizeInviteCode,
} from '../src/core/sync-crypto.js';
import { SYNC_API_OVERRIDE_KEY, SyncApiError, createSyncApi, resolveSyncApiBase } from '../src/core/sync-api.js';

const CID_A = 'aaaaaaaa';
const CID_B = 'bbbbbbbb';

function baseState() {
  let state = createInitialState();
  state = {
    ...state,
    cities: [...state.cities, { id: 'city_test', name: '测试城', colorId: 'plum' }],
    payers: [...state.payers, { id: 'payer_ta', name: 'TA' }],
  };
  state = addTrip(state, {
    name: '初雪旅行', startDate: '2026-12-01', endDate: '2026-12-03',
    budgetCents: 60000, colorId: 'pine', cityId: 'city_test',
  }, { id: 'trip_a', now: '2026-11-30T00:00:00.000Z' }).state;
  state = addEntry(state, {
    amountCents: 1280, date: '2026-12-02', categoryId: 'cat_food', cityId: 'city_test',
    payerId: 'payer_me', tripId: 'trip_a', note: '烤鸭',
  }, { id: 'entry_a', now: '2026-12-02T10:00:00.000Z' }).state;
  state = addEntry(state, {
    amountCents: 3500, date: '2026-12-02', categoryId: 'cat_shopping', cityId: null,
    payerId: 'payer_ta', tripId: null, note: '礼物',
  }, { id: 'entry_b', now: '2026-12-02T11:00:00.000Z' }).state;
  state = setMonthlyBudget(state, 100000);
  state = setCategoryBudget(state, 'cat_food', 30000);
  state = setTogetherSince(state, '2024-05-20', { today: '2026-12-19' });
  state = addAnniversary(state, {
    title: '第一次见面', date: '2024-05-20', yearly: true,
  }, { id: 'anniv_a', now: '2024-05-20T00:00:00.000Z' }).state;
  return state;
}

function docFor(state, nowMs = 1000, clientId = CID_A) {
  return createSyncDoc(state, { nowMs, clientId });
}

test('同步时钟：严格递增、定宽可比较、输入校验', () => {
  const first = nextSyncClock(null, 1000, CID_A);
  assert.equal(first, '000000000001000-00000-aaaaaaaa');
  const sameMs = nextSyncClock(first, 1000, CID_A);
  assert.equal(sameMs, '000000000001000-00001-aaaaaaaa');
  assert.ok(sameMs > first);
  const olderWall = nextSyncClock(sameMs, 500, CID_A);
  assert.equal(olderWall, '000000000001000-00002-aaaaaaaa');
  const later = nextSyncClock(olderWall, 2000, CID_B);
  assert.equal(later, '000000000002000-00000-bbbbbbbb');
  assert.ok(isSyncClock(later));
  assert.equal(isSyncClock('abc'), false);
  assert.throws(() => nextSyncClock(null, 1000, 'xyz'), /同步客户端标识/);
  assert.equal(createSyncClientId().length, 8);
});

test('同步文档：初始账本、读取与往返一致', () => {
  const state = baseState();
  const doc = docFor(state);
  assert.equal(doc.v, SYNC_DOC_VERSION);
  assert.equal(doc.collections.entries.records.length, 2);
  assert.equal(doc.collections.trips.records.length, 1);
  assert.equal(doc.collections.anniversaries.records.length, 1);
  assert.deepEqual(Object.keys(doc.scalars).sort(), [
    'budget.category.cat_food',
    'budget.monthlyCents',
    'prefs.lastCityId',
    'prefs.lastPayerId',
    'story.togetherSince',
  ]);
  assert.deepEqual(projectSyncState(doc), state);
  assert.deepEqual(normalizeStateForSync(projectSyncState(doc)), state);
});

test('同步文档：新增、修改、删除都会带新时钟，未变时 changed=false', () => {
  const original = baseState();
  const initial = docFor(original, 1000);
  const noChange = diffStateToSyncDoc(initial, original, { nowMs: 2000, clientId: CID_A });
  assert.equal(noChange.changed, false);
  assert.deepEqual(noChange.doc, initial);

  let next = addEntry(original, {
    amountCents: 5200, date: '2026-12-03', categoryId: 'cat_transport', cityId: 'city_test',
    payerId: 'payer_me', tripId: 'trip_a', note: '机场大巴',
  }, { id: 'entry_c', now: '2026-12-03T08:00:00.000Z' }).state;
  next = updateEntry(next, 'entry_a', { ...next.entries[0], amountCents: 1580 }, { now: '2026-12-03T09:00:00.000Z' }).state;
  next = deleteEntry(next, 'entry_b');
  next = updateTrip(next, 'trip_a', { ...next.trips[0], name: '初雪周末', colorId: 'amber' }, { now: '2026-12-03T10:00:00.000Z' }).state;
  next = setMonthlyBudget(next, 120000);
  next = setCategoryBudget(next, 'cat_food', null);

  const { doc, changed } = diffStateToSyncDoc(initial, next, { nowMs: 5000, clientId: CID_A });
  assert.equal(changed, true);
  assert.ok(doc.hlc > initial.hlc);
  assert.equal(doc.collections.entries.tombstones.entry_b.length > 0, true);
  assert.equal(doc.collections.entries.records.some((item) => item.id === 'entry_b'), false);
  assert.equal(doc.collections.entries.records.find((item) => item.id === 'entry_a').v.amountCents, 1580);
  assert.equal(doc.collections.trips.records[0].v.colorId, 'amber');
  assert.equal(doc.scalars['budget.monthlyCents'].v, 120000);
  assert.equal(doc.scalars['budget.category.cat_food'].v, null);
  assert.deepEqual(projectSyncState(doc), next);
});

test('同步文档 v2：旧 v1 逐日城市无损升级，改城市色与改行程分开合并，同行程冲突整条取新', () => {
  const base = baseState();
  const baseDoc = docFor(base, 1000);
  assert.equal(baseDoc.v, 2);
  const baseTrip = baseDoc.collections.trips.records.find((item) => item.id === 'trip_a').v;
  assert.deepEqual(baseTrip.itinerary.map((day) => day.cityId), ['city_test', 'city_test', 'city_test']);
  const cityRecord = baseDoc.collections.cities.records.find((item) => item.id === 'city_test');
  assert.equal(cityRecord.v.colorId, 'plum');

  // 上一版客户端上传的 v1：城市没有颜色、行程只有单个 cityId。
  const legacy = structuredClone(baseDoc);
  legacy.v = 1;
  for (const record of legacy.collections.cities.records) delete record.v.colorId;
  for (const record of legacy.collections.trips.records) {
    record.v.cityId = 'city_test';
    delete record.v.itinerary;
  }
  const upgraded = upgradeSyncDoc(legacy);
  assert.equal(upgraded.v, 2);
  assert.deepEqual(
    upgraded.collections.trips.records.find((item) => item.id === 'trip_a').v.itinerary,
    [
      { date: '2026-12-01', cityId: 'city_test' },
      { date: '2026-12-02', cityId: 'city_test' },
      { date: '2026-12-03', cityId: 'city_test' },
    ],
  );
  assert.equal(isSyncClock(upgraded.collections.trips.records.find((item) => item.id === 'trip_a').c), true);
  assert.ok(upgraded.collections.cities.records.every((item) => typeof item.v.colorId === 'string'));
  // 升级旧文档不改原输入，也不留下单城市字段。
  assert.equal(legacy.v, 1);
  assert.equal(Object.prototype.hasOwnProperty.call(
    upgraded.collections.trips.records.find((item) => item.id === 'trip_a').v, 'cityId'), false);

  // A、B 同时改同一段行程的不同天：行程是整条记录，后写的 B 整条胜出，
  // 不把两次编辑拼成一份谁都没写过的行程（字段级合并会绕过整条行程校验）。
  const day2 = base.trips[0].itinerary.map((day) => day.date === '2026-12-02' ? { ...day, cityId: 'city_beijing' } : day);
  const day3 = base.trips[0].itinerary.map((day) => day.date === '2026-12-03' ? { ...day, cityId: 'city_shanghai' } : day);
  const a = updateTrip(base, 'trip_a', { ...base.trips[0], itinerary: day2 }, { now: '2026-12-04T00:00:00.000Z' }).state;
  const b = updateTrip(base, 'trip_a', { ...base.trips[0], itinerary: day3 }, { now: '2026-12-04T00:01:00.000Z' }).state;
  const aDoc = diffStateToSyncDoc(baseDoc, a, { nowMs: 5000, clientId: CID_A }).doc;
  const bDoc = diffStateToSyncDoc(baseDoc, b, { nowMs: 6000, clientId: CID_B }).doc;
  const merged = mergeSyncDocs(aDoc, bDoc);
  const mergedTrip = merged.collections.trips.records.find((item) => item.id === 'trip_a').v;
  assert.deepEqual(mergedTrip.itinerary, day3);

  // 城市颜色是另一条记录，与同一段行程的编辑并发时互不覆盖。
  const recolored = updateOption(base, 'city', 'city_test', { name: '测试城', colorId: 'berry' }).state;
  const colorDoc = diffStateToSyncDoc(baseDoc, recolored, { nowMs: 7000, clientId: CID_A }).doc;
  assert.equal(colorDoc.collections.cities.records.find((item) => item.id === 'city_test').v.colorId, 'berry');
  const allMerged = mergeSyncDocs(merged, colorDoc);
  assert.equal(allMerged.collections.cities.records.find((item) => item.id === 'city_test').v.colorId, 'berry');
  assert.deepEqual(projectSyncState(allMerged).trips[0].itinerary, mergedTrip.itinerary);
});

test('同步合并：两端各自修改不同记录和不同预算字段都保留', () => {
  const base = baseState();
  const ancestor = docFor(base, 1000);

  const a = { ...base, entries: base.entries.map((item) => item.id === 'entry_a' ? { ...item, note: '北京烤鸭' } : item) };
  const b = { ...base, entries: base.entries.map((item) => item.id === 'entry_b' ? { ...item, note: '给 TA 的礼物' } : item) };
  const docA = diffStateToSyncDoc(ancestor, a, { nowMs: 2000, clientId: CID_A }).doc;
  const docB = diffStateToSyncDoc(ancestor, b, { nowMs: 2500, clientId: CID_B }).doc;
  const merged = mergeSyncDocs(docA, docB);
  const projected = projectSyncState(merged);
  assert.equal(projected.entries.find((item) => item.id === 'entry_a').note, '北京烤鸭');
  assert.equal(projected.entries.find((item) => item.id === 'entry_b').note, '给 TA 的礼物');

  const aBudget = setCategoryBudget(a, 'cat_food', 40000);
  const bBudget = setMonthlyBudget(b, 88800);
  const docA2 = diffStateToSyncDoc(ancestor, aBudget, { nowMs: 3000, clientId: CID_A }).doc;
  const docB2 = diffStateToSyncDoc(ancestor, bBudget, { nowMs: 4000, clientId: CID_B }).doc;
  const merged2 = mergeSyncDocs(docB2, docA2);
  assert.deepEqual(merged2.scalars['budget.category.cat_food'], docA2.scalars['budget.category.cat_food']);
  assert.deepEqual(merged2.scalars['budget.monthlyCents'], docB2.scalars['budget.monthlyCents']);
  assert.equal(projectSyncState(merged2).budgets.monthlyCents, 88800);
  assert.equal(projectSyncState(merged2).budgets.byCategoryCents.cat_food, 40000);
});

test('同步合并：同一记录后写胜出；删除墓碑与后写复活规则', () => {
  const base = baseState();
  const ancestor = docFor(base, 1000);
  const changedNote = { ...base, entries: base.entries.map((item) => item.id === 'entry_a' ? { ...item, note: '旧修改' } : item) };
  const changedAmount = { ...base, entries: base.entries.map((item) => item.id === 'entry_a' ? { ...item, amountCents: 9999 } : item) };
  const earlyEdit = diffStateToSyncDoc(ancestor, changedNote, { nowMs: 2000, clientId: CID_A }).doc;
  const laterEdit = diffStateToSyncDoc(ancestor, changedAmount, { nowMs: 3000, clientId: CID_B }).doc;
  const winner = mergeSyncDocs(earlyEdit, laterEdit);
  const entryA = projectSyncState(winner).entries.find((item) => item.id === 'entry_a');
  assert.equal(entryA.amountCents, 9999);
  assert.equal(entryA.note, '烤鸭');
  assert.deepEqual(mergeSyncDocs(laterEdit, earlyEdit), mergeSyncDocs(earlyEdit, laterEdit));

  const removed = deleteEntry(base, 'entry_a');
  const deleteDoc = diffStateToSyncDoc(ancestor, removed, { nowMs: 5000, clientId: CID_A }).doc;
  const afterDelete = mergeSyncDocs(laterEdit, deleteDoc);
  assert.equal(projectSyncState(afterDelete).entries.some((item) => item.id === 'entry_a'), false);
  assert.ok(afterDelete.collections.entries.tombstones.entry_a);

  const resurrect = diffStateToSyncDoc(ancestor, changedNote, { nowMs: 6000, clientId: CID_B }).doc;
  const revived = mergeSyncDocs(deleteDoc, resurrect);
  const revivedEntry = projectSyncState(revived).entries.find((item) => item.id === 'entry_a');
  assert.equal(revivedEntry.note, '旧修改');
  assert.equal(revived.collections.entries.tombstones.entry_a, undefined);
});

test('本地加入合并包：只带非默认内容，不覆盖云端默认选项与偏好', () => {
  const empty = createInitialState();
  const patchEmpty = createLocalMergePatch(empty, { nowMs: 1000, clientId: CID_B });
  assert.equal(Object.values(patchEmpty.collections).every((collection) => collection.records.length === 0), true);
  assert.deepEqual(patchEmpty.scalars, {});

  const local = baseState();
  const patch = createLocalMergePatch(local, { nowMs: 2000, clientId: CID_B });
  assert.deepEqual(patch.collections.entries.records.map((item) => item.id).sort(), ['entry_a', 'entry_b']);
  assert.deepEqual(patch.collections.trips.records.map((item) => item.id), ['trip_a']);
  assert.deepEqual(patch.collections.cities.records.map((item) => item.id), ['city_test']);
  assert.deepEqual(patch.collections.payers.records.map((item) => item.id), ['payer_ta']);
  assert.equal(patch.collections.categories.records.length, 0);
  assert.equal(patch.collections.anniversaries.records.length, 1);
  assert.ok(patch.scalars[BUDGET_CATEGORY_PREFIX + 'cat_food']);
  assert.equal(patch.scalars['budget.monthlyCents'].v, 100000);
  assert.equal(patch.scalars['prefs.lastPayerId'].v, 'payer_ta');
  assert.equal(patch.scalars['prefs.lastCityId'].v, 'city_test');
  assert.equal(patch.scalars['story.togetherSince'].v, '2024-05-20');

  // 云端已把“我给谁付款”改成 payer_ta / 默认城市也变了，本地未改动的默认值不应盖回去。
  const remoteState = { ...empty, prefs: { lastCityId: 'city_shanghai', lastPayerId: 'payer_companion' } };
  const remoteDoc = createSyncDoc(remoteState, { nowMs: 9000, clientId: CID_A });
  const localDefaults = { ...empty, cities: [...empty.cities, { id: 'city_test', name: '测试城' }] };
  const defaultsPatch = createLocalMergePatch(localDefaults, { nowMs: 2500, clientId: CID_B });
  assert.equal(defaultsPatch.scalars['prefs.lastPayerId'], undefined);
  assert.equal(defaultsPatch.scalars['prefs.lastCityId'], undefined);
  const joined = mergeSyncDocs(remoteDoc, defaultsPatch);
  const projected = projectSyncState(joined);
  assert.equal(projected.prefs.lastPayerId, 'payer_companion');
  assert.equal(projected.prefs.lastCityId, 'city_shanghai');
  assert.ok(projected.cities.some((item) => item.id === 'city_test'));
});

test('合并后引用修复：被另一端删除或缺失的用途、付款人、城市、行程不再悬空', () => {
  const state = baseState();
  const broken = {
    ...state,
    entries: state.entries.map((item) => item.id === 'entry_b'
      ? { ...item, payerId: 'payer_missing', cityId: 'city_missing', tripId: 'trip_missing' }
      : item),
    trips: state.trips.map((item) => ({
      ...item,
      itinerary: (item.itinerary || []).map((day) => ({ ...day, cityId: 'city_missing' })),
    })),
  };
  const fixed = normalizeStateForSync(broken);
  const entryB = fixed.entries.find((item) => item.id === 'entry_b');
  assert.equal(entryB.payerId, 'payer_me');
  assert.equal(entryB.cityId, null);
  assert.equal(entryB.tripId, null);
  assert.deepEqual(fixed.trips[0].itinerary, []);
  assert.equal(Object.prototype.hasOwnProperty.call(fixed.trips[0], 'cityId'), false);

  const noCollections = normalizeStateForSync({ ...broken, categories: [], payers: [] });
  assert.ok(noCollections.categories.length > 0);
  assert.ok(noCollections.payers.some((item) => item.id === 'payer_me'));

  const invalid = { ...state, entries: [{ ...state.entries[0], amountCents: -1 }] };
  assert.throws(() => normalizeStateForSync(invalid), /同步账本校验失败/);
});

test('同步文档校验：拒绝坏版本、重复 id、时钟格式错误与记录/墓碑并存', () => {
  const state = baseState();
  const doc = docFor(state);
  assert.equal(validateStateData(state, { version: 4 }).errors.length, 0);
  const badVersion = { ...doc, v: 3 };
  assert.throws(() => mergeSyncDocs(badVersion, doc), /同步文档格式不正确/);
  const duplicate = structuredClone(doc);
  duplicate.collections.entries.records.push(structuredClone(duplicate.collections.entries.records[0]));
  assert.throws(() => mergeSyncDocs(duplicate, doc), /重复记录/);
  const badClock = structuredClone(doc);
  badClock.collections.entries.records[0].c = 'now';
  assert.throws(() => mergeSyncDocs(badClock, doc), /无效记录/);
  const both = structuredClone(doc);
  both.collections.entries.tombstones.entry_a = badClock.hlc;
  assert.throws(() => mergeSyncDocs(both, doc), /同时存在记录和删除记录/);
});

test('云同步加密：邀请口令可重建同一身份，密文可往返且能识别错误口令与篡改', async () => {
  const state = baseState();
  const doc = docFor(state);
  const identity = await createSyncIdentity();
  assert.ok(identity.inviteCode.startsWith(INVITE_PREFIX));
  assert.equal(identity.ledgerId.length, 22);
  assert.equal(typeof identity.authToken, 'string');
  const derived = await deriveSyncIdentity(identity.inviteCode);
  assert.equal(derived.ledgerId, identity.ledgerId);
  assert.equal(derived.authToken, identity.authToken);

  const encrypted = await encryptSyncDoc(doc, identity);
  assert.equal(encrypted.includes('初雪旅行'), false);
  const envelope = JSON.parse(encrypted);
  assert.equal(envelope.v, 1);
  assert.equal(envelope.alg, 'A256GCM');
  const decrypted = await decryptSyncDoc(encrypted, derived);
  assert.deepEqual(decrypted, doc);

  const other = await createSyncIdentity();
  await assert.rejects(() => decryptSyncDoc(encrypted, other), SyncCryptoError);
  await assert.rejects(() => decryptSyncDoc(encrypted, { ...identity, ledgerId: other.ledgerId }), SyncCryptoError);
  const tampered = JSON.parse(encrypted);
  tampered.ciphertext = (tampered.ciphertext[0] === 'A' ? 'B' : 'A') + tampered.ciphertext.slice(1);
  await assert.rejects(() => decryptSyncDoc(JSON.stringify(tampered), identity), SyncCryptoError);
  await assert.rejects(() => deriveSyncIdentity('YT1.not-valid'), SyncCryptoError);
  await assert.rejects(() => deriveSyncIdentity('hello'), SyncCryptoError);
});

test('邀请口令容忍聊天软件加的空白与换行，并兼容小写前缀', async () => {
  const identity = await createSyncIdentity();
  const spaced = `  ${identity.inviteCode.slice(0, 15)}\n${identity.inviteCode.slice(15)}  `;
  assert.equal(normalizeInviteCode(spaced), identity.inviteCode);
  const normalized = await deriveSyncIdentity(spaced.replace('YT1.', 'yt1.'));
  assert.equal(normalized.ledgerId, identity.ledgerId);
});

test('同步 API 客户端：创建、拉取、推送与 409 冲突错误分类', async () => {
  const calls = [];
  const responses = [
    { status: 201, body: { revision: 1, updatedAt: '2026-12-19T00:00:00.000Z' } },
    { status: 200, body: { revision: 1, ciphertext: '{"v":1}', updatedAt: '2026-12-19T00:00:00.000Z' } },
    { status: 200, body: { revision: 2, updatedAt: '2026-12-19T00:01:00.000Z' } },
    { status: 409, body: { error: 'conflict' } },
  ];
  const fakeFetch = async (url, options) => {
    calls.push({ url, options });
    const next = responses.shift();
    return { ok: next.status >= 200 && next.status < 300, status: next.status, async json() { return next.body; } };
  };
  const api = createSyncApi({ baseUrl: 'https://sync.example.test/', fetchImpl: fakeFetch });
  const identity = { ledgerId: 'ledger123', authToken: 'secret-token' };
  const created = await api.createLedger(identity, 'CIPHERTEXT');
  assert.equal(created.revision, 1);
  assert.equal(calls[0].url, 'https://sync.example.test/v1/ledgers');
  assert.equal(calls[0].options.method, 'POST');
  assert.equal(calls[0].options.headers.Authorization, undefined);
  assert.deepEqual(JSON.parse(calls[0].options.body), { ledgerId: 'ledger123', authToken: 'secret-token', ciphertext: 'CIPHERTEXT' });

  const pulled = await api.pullLedger(identity);
  assert.equal(pulled.ciphertext, '{"v":1}');
  assert.equal(calls[1].options.headers.Authorization, 'Bearer secret-token');
  assert.equal(calls[1].url, 'https://sync.example.test/v1/ledgers/ledger123');

  const pushed = await api.pushLedger(identity, 1, 'UPDATED');
  assert.equal(pushed.revision, 2);
  assert.equal(calls[2].options.method, 'PUT');
  assert.deepEqual(JSON.parse(calls[2].options.body), { revision: 1, ciphertext: 'UPDATED' });

  await assert.rejects(() => api.pushLedger(identity, 2, 'STALE'), (error) => {
    assert.ok(error instanceof SyncApiError);
    assert.equal(error.code, 'conflict');
    assert.equal(error.status, 409);
    return true;
  });
});

test('同步 API 客户端：没有网络时抛出可读错误；开发覆盖地址可配置', async () => {
  const offlineApi = createSyncApi({
    baseUrl: 'https://sync.example.test',
    fetchImpl: async () => { throw new TypeError('fetch failed'); },
  });
  await assert.rejects(() => offlineApi.pullLedger({ ledgerId: 'a', authToken: 'b' }), (error) => {
    assert.ok(error instanceof SyncApiError);
    assert.equal(error.code, 'network');
    assert.match(error.message, /暂时连不上同步服务/);
    return true;
  });
  const storage = { getItem(key) { return key === SYNC_API_OVERRIDE_KEY ? 'http://127.0.0.1:8787///' : null; } };
  assert.equal(resolveSyncApiBase(storage), 'http://127.0.0.1:8787');
  assert.equal(resolveSyncApiBase({ getItem: () => null }), 'https://yantu-sync-api-7c8d.pages.dev');
});
