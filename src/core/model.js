/**
 * 账本数据模型。
 *
 * 所有写操作都返回新的 state，不修改传入对象。
 * 金额字段一律以 Cents 结尾，是整数分。
 */

import { MAX_CENTS } from './money.js';
import { addDaysKey, isDateKey, diffDaysInclusive, getTripStatus } from './dates.js';
import { ValidationError } from './errors.js';
import { createDefaultStory } from './story.js';
import { isValidPayerAvatar } from './avatar.js';

export { getTripStatus };
export { ValidationError };

export const NO_VALUE = '__none__';
export const MAX_NOTE_LENGTH = 200;
export const MAX_NAME_LENGTH = 20;
export const MAX_TRIP_NAME_LENGTH = 30;
export const DEFAULT_PAYER_ID = 'payer_me';

/**
 * 行程在相聚日历里的专属颜色。深色底都配白字，保持 4.5:1 以上的可读对比度；
 * soft 只用于浅底标签，不拿来当日期圆点的文字底色。
 */
export const TRIP_COLORS = [
  { id: 'terracotta', name: '陶土', value: '#A44C34', foreground: '#FFF9EF', soft: '#F5E2D8' },
  { id: 'amber', name: '琥珀', value: '#946019', foreground: '#FFF9EF', soft: '#F2E7CD' },
  { id: 'olive', name: '橄榄', value: '#5C7434', foreground: '#FFF9EF', soft: '#E8EDD6' },
  { id: 'pine', name: '松绿', value: '#2E6B57', foreground: '#FFF9EF', soft: '#D9EAE2' },
  { id: 'lake', name: '湖蓝', value: '#2C6A89', foreground: '#FFF9EF', soft: '#D9E8F0' },
  { id: 'indigo', name: '靛青', value: '#4B5C9B', foreground: '#FFF9EF', soft: '#E1E4F1' },
  { id: 'plum', name: '梅紫', value: '#85496B', foreground: '#FFF9EF', soft: '#EEDFE6' },
  { id: 'berry', name: '莓红', value: '#A34460', foreground: '#FFF9EF', soft: '#F5DEE4' },
];

export function getTripColor(colorId) {
  return TRIP_COLORS.find((color) => color.id === colorId) || null;
}

export function isTripColorId(colorId) {
  return TRIP_COLORS.some((color) => color.id === colorId);
}

/** 新行程默认挑一个目前用得最少的颜色；同票按色板顺序，结果可复现。 */
export function getDefaultTripColorId(state) {
  const counts = new Map(TRIP_COLORS.map((color) => [color.id, 0]));
  for (const trip of state?.trips || []) {
    if (counts.has(trip.colorId)) counts.set(trip.colorId, counts.get(trip.colorId) + 1);
  }
  let picked = TRIP_COLORS[0].id;
  let fewest = Infinity;
  for (const color of TRIP_COLORS) {
    const count = counts.get(color.id);
    if (count < fewest) {
      picked = color.id;
      fewest = count;
    }
  }
  return picked;
}

/**
 * 只给旧版（没有 colorId）的行程补颜色；保持原数组对象和顺序不变。
 * 已带合法颜色的行程不会被改动。
 */
export function assignLegacyTripColors(trips) {
  const missing = trips
    .map((trip, index) => ({ trip, index }))
    .filter(({ trip }) => !isTripColorId(trip.colorId))
    .sort((a, b) => {
      const byStart = String(a.trip.startDate || '').localeCompare(String(b.trip.startDate || ''));
      if (byStart !== 0) return byStart;
      const byCreated = String(a.trip.createdAt || '').localeCompare(String(b.trip.createdAt || ''));
      return byCreated !== 0 ? byCreated : a.index - b.index;
    });
  const byId = new Map();
  missing.forEach(({ trip }, index) => {
    byId.set(trip.id, TRIP_COLORS[index % TRIP_COLORS.length].id);
  });
  return trips.map((trip) =>
    byId.has(trip.id) ? { ...trip, colorId: byId.get(trip.id) } : trip,
  );
}

/** 内置城市的固定主题色。颜色只是辅助，界面上始终同时显示城市名称。 */
export const DEFAULT_CITY_COLOR_IDS = Object.freeze({
  city_beijing: 'terracotta', city_xian: 'terracotta',
  city_chongqing: 'amber', city_wuhan: 'amber',
  city_chengdu: 'olive', city_changsha: 'olive',
  city_hangzhou: 'pine', city_dali: 'pine',
  city_shanghai: 'lake', city_xiamen: 'lake',
  city_shenzhen: 'indigo', city_qingdao: 'indigo',
  city_nanjing: 'plum', city_lijiang: 'plum',
  city_guangzhou: 'berry', city_sanya: 'berry',
});

function cityNameColorId(id, name) {
  const text = `${id || ''}|${name || ''}`;
  let hash = 0;
  for (const char of text) hash = (hash * 31 + char.codePointAt(0)) >>> 0;
  return TRIP_COLORS[hash % TRIP_COLORS.length].id;
}

export function normalizeCityRecord(city) {
  const colorId = isTripColorId(city?.colorId)
    ? city.colorId
    : DEFAULT_CITY_COLOR_IDS[city?.id] || cityNameColorId(city?.id, city?.name);
  return { id: city.id, name: city.name, colorId };
}

/** 新添加的城市：优先用输入的颜色，否则选当前使用最少的色（便于区分）。 */
export function getDefaultNewCityColorId(state) {
  const counts = new Map(TRIP_COLORS.map((color) => [color.id, 0]));
  for (const city of state?.cities || []) {
    const colorId = normalizeCityRecord(city).colorId;
    if (counts.has(colorId)) counts.set(colorId, counts.get(colorId) + 1);
  }
  let picked = TRIP_COLORS[0].id;
  let fewest = Infinity;
  for (const color of TRIP_COLORS) {
    if (counts.get(color.id) < fewest) {
      fewest = counts.get(color.id);
      picked = color.id;
    }
  }
  return picked;
}

export function getCityColor(state, cityId) {
  const city = state?.cities?.find((item) => item.id === cityId);
  if (!city) return null;
  const colorId = normalizeCityRecord(city).colorId;
  return TRIP_COLORS.find((color) => color.id === colorId) || null;
}

export const DEFAULT_CATEGORIES = [
  { id: 'cat_food', name: '美食', emoji: '🍜' },
  { id: 'cat_shopping', name: '购物', emoji: '🛍️' },
  { id: 'cat_stay', name: '住宿', emoji: '🏨' },
  { id: 'cat_transport', name: '交通', emoji: '🚇' },
  { id: 'cat_tickets', name: '景点门票', emoji: '🎫' },
  { id: 'cat_fun', name: '娱乐', emoji: '🎡' },
  { id: 'cat_coffee', name: '咖啡饮品', emoji: '☕' },
  { id: 'cat_comm', name: '通讯', emoji: '📱' },
  { id: 'cat_health', name: '医疗', emoji: '💊' },
  { id: 'cat_other', name: '其他', emoji: '🧾' },
];

export const DEFAULT_CITIES = [
  { id: 'city_beijing', name: '北京', colorId: 'terracotta' },
  { id: 'city_shanghai', name: '上海', colorId: 'lake' },
  { id: 'city_guangzhou', name: '广州', colorId: 'berry' },
  { id: 'city_shenzhen', name: '深圳', colorId: 'indigo' },
  { id: 'city_chengdu', name: '成都', colorId: 'olive' },
  { id: 'city_hangzhou', name: '杭州', colorId: 'pine' },
  { id: 'city_xian', name: '西安', colorId: 'terracotta' },
  { id: 'city_chongqing', name: '重庆', colorId: 'amber' },
  { id: 'city_nanjing', name: '南京', colorId: 'plum' },
  { id: 'city_wuhan', name: '武汉', colorId: 'amber' },
  { id: 'city_changsha', name: '长沙', colorId: 'olive' },
  { id: 'city_xiamen', name: '厦门', colorId: 'lake' },
  { id: 'city_qingdao', name: '青岛', colorId: 'indigo' },
  { id: 'city_sanya', name: '三亚', colorId: 'berry' },
  { id: 'city_dali', name: '大理', colorId: 'pine' },
  { id: 'city_lijiang', name: '丽江', colorId: 'plum' },
];

export const DEFAULT_PAYERS = [
  { id: 'payer_me', name: '我' },
  { id: 'payer_companion', name: '同行人' },
  { id: 'payer_company', name: '公司' },
];

export const OPTION_META = {
  category: { collection: 'categories', label: '用途', prefix: 'cat', hasEmoji: true, maxLength: MAX_NAME_LENGTH },
  city: { collection: 'cities', label: '城市', prefix: 'city', hasEmoji: false, maxLength: MAX_NAME_LENGTH },
  payer: { collection: 'payers', label: '付款人', prefix: 'payer', hasEmoji: false, maxLength: MAX_NAME_LENGTH },
};

function nowIso() {
  return new Date().toISOString();
}

export function uid(prefix = 'id') {
  let randomPart;
  try {
    randomPart = globalThis.crypto?.randomUUID?.();
  } catch {
    randomPart = undefined;
  }
  if (!randomPart) {
    randomPart = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  }
  return `${prefix}_${randomPart}`;
}

export function createInitialState() {
  return {
    entries: [],
    trips: [],
    categories: DEFAULT_CATEGORIES.map((item) => ({ ...item })),
    cities: DEFAULT_CITIES.map((item) => normalizeCityRecord(item)),
    payers: DEFAULT_PAYERS.map((item) => ({ ...item })),
    budgets: { monthlyCents: null, byCategoryCents: {} },
    prefs: { lastCityId: null, lastPayerId: DEFAULT_PAYER_ID },
    story: createDefaultStory(),
  };
}

function normalizedName(value) {
  return String(value ?? '').trim();
}

function sameName(a, b) {
  return normalizedName(a).toLowerCase() === normalizedName(b).toLowerCase();
}

export function getOptions(state, kind) {
  const meta = OPTION_META[kind];
  if (!meta) return [];
  return state[meta.collection] || [];
}

function getCollection(state, kind) {
  const meta = OPTION_META[kind];
  if (!meta) throw new Error(`未知的选项类型：${kind}`);
  return meta.collection;
}

// ---------------------------------------------------------------------------
// 流水
// ---------------------------------------------------------------------------

export function validateEntry(state, draft, options = {}) {
  const errors = {};
  const amountCents = draft?.amountCents;
  const date = typeof draft?.date === 'string' ? draft.date : '';
  const categoryId = draft?.categoryId ?? '';
  const payerId = draft?.payerId ?? '';
  const cityId = draft?.cityId ? draft.cityId : null;
  const tripId = draft?.tripId ? draft.tripId : null;
  const note = normalizedName(draft?.note);

  if (!Number.isInteger(amountCents) || amountCents <= 0) {
    errors.amountCents = '请输入大于 0 的金额';
  } else if (amountCents > MAX_CENTS) {
    errors.amountCents = '金额超出上限';
  }
  if (!isDateKey(date)) errors.date = '请选择有效日期';
  if (!state.categories.some((item) => item.id === categoryId)) errors.categoryId = '请选择一个用途';
  if (!state.payers.some((item) => item.id === payerId)) errors.payerId = '请选择付款人';
  if (cityId !== null && !state.cities.some((item) => item.id === cityId)) {
    errors.cityId = '选择的城市已不存在';
  }
  if (tripId !== null && !state.trips.some((item) => item.id === tripId)) {
    errors.tripId = '选择的行程已不存在';
  }
  if (note.length > MAX_NOTE_LENGTH) errors.note = `备注请控制在 ${MAX_NOTE_LENGTH} 字以内`;

  if (Object.keys(errors).length > 0) return { errors, value: null };
  return {
    errors: {},
    value: { amountCents, date, categoryId, cityId, payerId, tripId, note },
  };
}

function prefsAfterEntry(state, value) {
  return {
    ...state.prefs,
    lastPayerId: value.payerId,
    ...(value.cityId ? { lastCityId: value.cityId } : {}),
  };
}

export function addEntry(state, draft, options = {}) {
  const { errors, value } = validateEntry(state, draft, options);
  if (Object.keys(errors).length > 0) throw new ValidationError(errors);
  const now = options.now || nowIso();
  const entry = {
    id: options.id || uid('entry'),
    ...value,
    createdAt: now,
    updatedAt: now,
  };
  return {
    entry,
    state: {
      ...state,
      entries: [...state.entries, entry],
      prefs: prefsAfterEntry(state, value),
    },
  };
}

export function updateEntry(state, id, draft, options = {}) {
  const existing = state.entries.find((item) => item.id === id);
  if (!existing) throw new ValidationError({ id: '这笔流水不存在，可能已经被删除' });
  const { errors, value } = validateEntry(state, draft, options);
  if (Object.keys(errors).length > 0) throw new ValidationError(errors);
  const entry = {
    ...existing,
    ...value,
    updatedAt: options.now || nowIso(),
  };
  return {
    entry,
    state: {
      ...state,
      entries: state.entries.map((item) => (item.id === id ? entry : item)),
      prefs: prefsAfterEntry(state, value),
    },
  };
}

export function deleteEntry(state, id) {
  if (!state.entries.some((item) => item.id === id)) {
    throw new ValidationError({ id: '这笔流水不存在，可能已经被删除' });
  }
  return { ...state, entries: state.entries.filter((item) => item.id !== id) };
}

export function getEntryById(state, id) {
  return state.entries.find((item) => item.id === id) || null;
}

// ---------------------------------------------------------------------------
// 用途 / 城市 / 付款人
// ---------------------------------------------------------------------------

export function validateOption(state, kind, input, editingId = null) {
  const meta = OPTION_META[kind];
  if (!meta) throw new Error(`未知的选项类型：${kind}`);
  const errors = {};
  const name = normalizedName(input?.name);
  if (!name) {
    errors.name = `请填写${meta.label}名称`;
  } else if (name.length > meta.maxLength) {
    errors.name = `${meta.label}名称请控制在 ${meta.maxLength} 字以内`;
  } else if (
    getOptions(state, kind).some((item) => item.id !== editingId && sameName(item.name, name))
  ) {
    errors.name = `已有同名的${meta.label}`;
  }

  let emoji;
  if (meta.hasEmoji) {
    emoji = normalizedName(input?.emoji) || '🏷️';
    if (emoji.length > 16) errors.emoji = '图标内容过长';
  }
  let colorId;
  if (kind === 'city') {
    if (input?.colorId !== undefined && input.colorId !== null && input.colorId !== '') {
      colorId = input.colorId;
    } else if (editingId) {
      const existing = getOptions(state, kind).find((item) => item.id === editingId);
      colorId = existing ? normalizeCityRecord(existing).colorId : getDefaultNewCityColorId(state);
    } else {
      colorId = getDefaultNewCityColorId(state);
    }
    if (!isTripColorId(colorId)) errors.colorId = '请选择一种城市颜色';
  }
  let avatar;
  if (
    kind === 'payer'
    && input?.avatar !== undefined
    && input.avatar !== null
    && input.avatar !== ''
  ) {
    if (!isValidPayerAvatar(input.avatar)) errors.avatar = '头像格式不正确，请重新选择图片';
    else avatar = input.avatar;
  }
  if (Object.keys(errors).length > 0) return { errors, value: null };
  return {
    errors: {},
    value: meta.hasEmoji
      ? { name, emoji }
      : kind === 'city'
        ? { name, colorId }
        : avatar
          ? { name, avatar }
          : { name },
  };
}

export function addOption(state, kind, input, options = {}) {
  const meta = OPTION_META[kind];
  if (!meta) throw new Error(`未知的选项类型：${kind}`);
  const { errors, value } = validateOption(state, kind, input);
  if (Object.keys(errors).length > 0) throw new ValidationError(errors);
  const item = { id: options.id || uid(meta.prefix), ...value };
  return {
    item,
    state: { ...state, [meta.collection]: [...getOptions(state, kind), item] },
  };
}

export function updateOption(state, kind, id, input) {
  const meta = OPTION_META[kind];
  if (!meta) throw new Error(`未知的选项类型：${kind}`);
  const list = getOptions(state, kind);
  const existing = list.find((item) => item.id === id);
  if (!existing) throw new ValidationError({ id: `这个${meta.label}已不存在` });
  const { errors, value } = validateOption(state, kind, { ...existing, ...input }, id);
  if (Object.keys(errors).length > 0) throw new ValidationError(errors);
  const item = { id: existing.id, ...value };
  return {
    item,
    state: {
      ...state,
      [meta.collection]: list.map((entry) => (entry.id === id ? item : entry)),
    },
  };
}

export function isOptionUsed(state, kind, id) {
  const meta = OPTION_META[kind];
  if (!meta) return { used: false, entryCount: 0, inBudget: false, tripCount: 0 };
  const field = kind === 'category' ? 'categoryId' : kind === 'city' ? 'cityId' : 'payerId';
  const entryCount = state.entries.filter((entry) => entry[field] === id).length;
  const inBudget =
    kind === 'category' && Object.prototype.hasOwnProperty.call(state.budgets.byCategoryCents, id);
  const tripCount =
    kind === 'city'
      ? state.trips.filter((trip) => (trip.itinerary || []).some((day) => day.cityId === id)).length
      : 0;
  return { used: entryCount > 0 || inBudget || tripCount > 0, entryCount, inBudget, tripCount };
}

export function deleteOption(state, kind, id) {
  const meta = OPTION_META[kind];
  if (!meta) throw new Error(`未知的选项类型：${kind}`);
  const list = getOptions(state, kind);
  const existing = list.find((item) => item.id === id);
  if (!existing) throw new ValidationError({ id: `这个${meta.label}已不存在` });

  if ((kind === 'category' || kind === 'payer') && list.length <= 1) {
    throw new ValidationError({ id: `至少需要保留一个${meta.label}` });
  }
  const used = isOptionUsed(state, kind, id);
  if (used.entryCount > 0) {
    throw new ValidationError({
      id: `「${existing.name}」已被 ${used.entryCount} 笔流水使用，不能删除`,
    });
  }
  if (used.inBudget) {
    throw new ValidationError({ id: `「${existing.name}」还设置了预算，请先清除预算` });
  }
  if (used.tripCount > 0) {
    throw new ValidationError({
      id: `「${existing.name}」还被 ${used.tripCount} 段行程标记为相聚城市，请先修改行程`,
    });
  }

  const nextState = { ...state, [meta.collection]: list.filter((item) => item.id !== id) };
  if (state.prefs.lastCityId === id) nextState.prefs = { ...nextState.prefs, lastCityId: null };
  if (state.prefs.lastPayerId === id) nextState.prefs = { ...nextState.prefs, lastPayerId: null };
  return nextState;
}

// ---------------------------------------------------------------------------
// 行程
// ---------------------------------------------------------------------------

export function validateTrip(state, input, options = {}) {
  const editingId = options.editingId ?? null;
  const existing = editingId ? state.trips.find((trip) => trip.id === editingId) : null;
  const errors = {};
  const name = normalizedName(input?.name);
  if (!name) errors.name = '请给行程起个名字';
  else if (name.length > MAX_TRIP_NAME_LENGTH) {
    errors.name = `行程名请控制在 ${MAX_TRIP_NAME_LENGTH} 字以内`;
  } else if (
    state.trips.some((trip) => trip.id !== editingId && sameName(trip.name, name))
  ) {
    errors.name = '已有同名行程';
  }

  const startDate = input?.startDate ?? '';
  const endDate = input?.endDate ?? '';
  if (!isDateKey(startDate)) errors.startDate = '请选择开始日期';
  if (!isDateKey(endDate)) errors.endDate = '请选择结束日期';
  if (isDateKey(startDate) && isDateKey(endDate) && endDate < startDate) {
    errors.endDate = '结束日期不能早于开始日期';
  }

  let budgetCents = input?.budgetCents ?? null;
  if (budgetCents !== null && (!Number.isInteger(budgetCents) || budgetCents <= 0)) {
    errors.budgetCents = '请输入大于 0 的预算金额';
  } else if (budgetCents !== null && budgetCents > MAX_CENTS) {
    errors.budgetCents = '预算金额超出上限';
  }

  let colorId;
  if (input?.colorId !== undefined) colorId = input.colorId;
  else if (editingId) colorId = existing?.colorId ?? getDefaultTripColorId(state);
  else colorId = getDefaultTripColorId(state);
  if (!isTripColorId(colorId)) errors.colorId = '请选择一种日历颜色';

  const validCityIds = new Set(state.cities.map((city) => city.id));
  const has = (key) => input && Object.prototype.hasOwnProperty.call(input, key);
  const rangeOk = isDateKey(startDate) && isDateKey(endDate) && endDate >= startDate;
  const byDate = new Map();
  const addDay = (date, cityId) => {
    if (byDate.has(date)) {
      errors.itinerary = '同一天只能安排一个城市';
      return;
    }
    byDate.set(date, { date, cityId });
  };
  const addLegacyCity = (cityId) => {
    if (cityId !== null && cityId !== '' && !validCityIds.has(cityId)) {
      errors.cityId = '选择的相聚城市已不存在';
      return;
    }
    if (!rangeOk || !cityId) return;
    let date = startDate;
    while (date <= endDate) {
      byDate.set(date, { date, cityId });
      date = addDaysKey(date, 1);
    }
  };
  if (has('cityId')) {
    addLegacyCity(input.cityId || null);
  } else if (has('itinerary')) {
    if (!Array.isArray(input.itinerary)) {
      errors.itinerary = '行程城市安排格式不正确';
    } else {
      for (const item of input.itinerary) {
        if (!item || !isDateKey(item.date) || !validCityIds.has(item.cityId)) {
          errors.itinerary = '行程城市安排中有无效的日期或城市';
          continue;
        }
        if (rangeOk && (item.date < startDate || item.date > endDate)) {
          errors.itinerary = '城市安排的日期必须在行程开始和结束日期之间';
          continue;
        }
        addDay(item.date, item.cityId);
      }
    }
  } else if (editingId) {
    const previous = Array.isArray(existing?.itinerary)
      ? existing.itinerary
      : existing?.cityId
        ? []
        : [];
    for (const item of previous) {
      if (rangeOk && item.date >= startDate && item.date <= endDate && validCityIds.has(item.cityId)) {
        byDate.set(item.date, { date: item.date, cityId: item.cityId });
      }
    }
    if (!Array.isArray(existing?.itinerary) && existing?.cityId) addLegacyCity(existing.cityId);
  }
  const itinerary = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));

  if (Object.keys(errors).length > 0) return { errors, value: null };
  return { errors: {}, value: { name, startDate, endDate, budgetCents, colorId, itinerary } };
}

export function addTrip(state, input, options = {}) {
  const { errors, value } = validateTrip(state, input);
  if (Object.keys(errors).length > 0) throw new ValidationError(errors);
  const now = options.now || nowIso();
  const trip = {
    id: options.id || uid('trip'),
    ...value,
    createdAt: now,
    updatedAt: now,
  };
  return { trip, state: { ...state, trips: [...state.trips, trip] } };
}

export function updateTrip(state, id, input, options = {}) {
  const existing = state.trips.find((trip) => trip.id === id);
  if (!existing) throw new ValidationError({ id: '这次行程不存在，可能已经被删除' });
  const { errors, value } = validateTrip(state, input, { editingId: id });
  if (Object.keys(errors).length > 0) throw new ValidationError(errors);
  const trip = { ...existing, ...value, updatedAt: options.now || nowIso() };
  return {
    trip,
    state: { ...state, trips: state.trips.map((item) => (item.id === id ? trip : item)) },
  };
}

/** 删除行程只解除流水关联，不删除流水。 */
export function deleteTrip(state, id, options = {}) {
  if (!state.trips.some((trip) => trip.id === id)) {
    throw new ValidationError({ id: '这次行程不存在，可能已经被删除' });
  }
  const now = options.now || nowIso();
  return {
    ...state,
    trips: state.trips.filter((trip) => trip.id !== id),
    entries: state.entries.map((entry) =>
      entry.tripId === id ? { ...entry, tripId: null, updatedAt: now } : entry,
    ),
  };
}

export function getTripById(state, id) {
  return state.trips.find((trip) => trip.id === id) || null;
}

/** 所选日期恰好落在唯一一次行程里时返回该行程，否则返回 null。 */
export function findTripForDate(state, dateKey) {
  if (!isDateKey(dateKey)) return null;
  const matches = state.trips.filter(
    (trip) => dateKey >= trip.startDate && dateKey <= trip.endDate,
  );
  return matches.length === 1 ? matches[0] : null;
}

/** 行程里显式安排的城市安排（按日期升序，只保留在行程日期内的合法项）。 */
export function getTripItinerary(trip) {
  if (!trip) return [];
  if (!Array.isArray(trip.itinerary)) return [];
  return trip.itinerary
    .filter((day) => day && isDateKey(day.date) && day.cityId)
    .filter((day) => day.date >= trip.startDate && day.date <= trip.endDate)
    .slice()
    .sort((a, b) => a.date.localeCompare(b.date));
}

/** 某个日期对应的行程城市；未安排的日期回退到行程内最近一天，尽量免去再选。 */
export function getTripCityIdForDate(state, trip, dateKey) {
  if (!trip || !isDateKey(dateKey) || dateKey < trip.startDate || dateKey > trip.endDate) return null;
  const valid = new Set((state?.cities || []).map((city) => city.id));
  const days = (trip.itinerary || []).filter(
    (day) => day.cityId && valid.has(day.cityId) && day.date >= trip.startDate && day.date <= trip.endDate,
  );
  const exact = days.find((day) => day.date === dateKey);
  if (exact) return exact.cityId;
  if (days.length === 0) return null;
  const target = diffDaysInclusive(trip.startDate, dateKey);
  let best = null;
  let bestDistance = Infinity;
  for (const day of days) {
    const distance = Math.abs(diffDaysInclusive(trip.startDate, day.date) - target);
    if (distance < bestDistance || (distance === bestDistance && day.date < (best?.date || ''))) {
      best = day;
      bestDistance = distance;
    }
  }
  return best?.cityId || null;
}

/** 某天在日历上的颜色：优先用当天安排城市的固定色，未安排才沿用旧行程色。 */
export function getTripColorIdForDate(state, trip, dateKey) {
  const explicit = (trip?.itinerary || []).find((day) => day.date === dateKey && day.cityId);
  const city = explicit ? state?.cities?.find((item) => item.id === explicit.cityId) : null;
  return city ? normalizeCityRecord(city).colorId : trip?.colorId || null;
}

/** 一个行程涉及的城市（按首次出现排序）与连续停留段。 */
export function getTripItinerarySummary(trip) {
  const days = getTripItinerary(trip);
  const cityIds = [];
  for (const day of days) if (!cityIds.includes(day.cityId)) cityIds.push(day.cityId);
  const segments = [];
  for (const day of days) {
    const last = segments[segments.length - 1];
    const previousDate = last ? addDaysKey(last.endDate, 1) : null;
    if (last && last.cityId === day.cityId && previousDate === day.date) {
      last.endDate = day.date;
      last.days += 1;
    } else {
      segments.push({ cityId: day.cityId, startDate: day.date, endDate: day.date, days: 1 });
    }
  }
  return { days, cityIds, segments };
}

/** 进行中 → 即将开始 → 已结束；同组内按日期排得更有用。 */
export function sortTrips(state, today = '') {
  const rank = { ongoing: 0, upcoming: 1, ended: 2 };
  const decorated = state.trips.map((trip, index) => ({
    trip,
    index,
    status: today ? getTripStatus(trip, today) : getTripStatus(trip),
  }));
  decorated.sort((a, b) => {
    const byRank = rank[a.status] - rank[b.status];
    if (byRank !== 0) return byRank;
    if (a.status === 'ongoing') return a.trip.endDate.localeCompare(b.trip.endDate);
    if (a.status === 'upcoming') return a.trip.startDate.localeCompare(b.trip.startDate);
    const byEnd = b.trip.endDate.localeCompare(a.trip.endDate);
    return byEnd !== 0 ? byEnd : a.index - b.index;
  });
  return decorated.map((item) => item.trip);
}

// ---------------------------------------------------------------------------
// 预算
// ---------------------------------------------------------------------------

export function setMonthlyBudget(state, cents) {
  if (cents !== null) {
    if (!Number.isInteger(cents) || cents <= 0) {
      throw new ValidationError({ budget: '请输入大于 0 的预算金额' });
    }
    if (cents > MAX_CENTS) throw new ValidationError({ budget: '预算金额超出上限' });
  }
  return { ...state, budgets: { ...state.budgets, monthlyCents: cents } };
}

export function setCategoryBudget(state, categoryId, cents) {
  if (!state.categories.some((item) => item.id === categoryId)) {
    throw new ValidationError({ categoryId: '这个用途已不存在' });
  }
  if (cents !== null) {
    if (!Number.isInteger(cents) || cents <= 0) {
      throw new ValidationError({ budget: '请输入大于 0 的预算金额' });
    }
    if (cents > MAX_CENTS) throw new ValidationError({ budget: '预算金额超出上限' });
  }
  const next = { ...state.budgets.byCategoryCents };
  if (cents === null) delete next[categoryId];
  else next[categoryId] = cents;
  return { ...state, budgets: { ...state.budgets, byCategoryCents: next } };
}

export function getBudgetStatus(usedCents, budgetCents) {
  if (budgetCents === null || budgetCents === undefined) return null;
  const rawPercent = budgetCents > 0 ? (usedCents / budgetCents) * 100 : 0;
  const percent = Math.round(rawPercent * 100) / 100;
  const state = rawPercent >= 100 ? 'reached' : rawPercent >= 80 ? 'near' : 'normal';
  return {
    usedCents,
    budgetCents,
    remainingCents: budgetCents - usedCents,
    overCents: Math.max(0, usedCents - budgetCents),
    percent,
    clampedPercent: Math.min(100, Math.max(0, Math.round(rawPercent * 10000) / 10000)),
    state,
  };
}

export function getMonthlyBudgetStatus(state, monthKey) {
  const usedCents = sumCents(getEntriesForMonth(state.entries, monthKey));
  return getBudgetStatus(usedCents, state.budgets.monthlyCents);
}

export function getCategoryBudgetStatuses(state, monthKey) {
  const monthEntries = getEntriesForMonth(state.entries, monthKey);
  return state.categories
    .filter((category) =>
      Object.prototype.hasOwnProperty.call(state.budgets.byCategoryCents, category.id),
    )
    .map((category) => {
      const usedCents = sumCents(monthEntries.filter((entry) => entry.categoryId === category.id));
      return {
        category,
        status: getBudgetStatus(usedCents, state.budgets.byCategoryCents[category.id]),
      };
    });
}

// ---------------------------------------------------------------------------
// 查询与统计
// ---------------------------------------------------------------------------

export function sortEntriesDesc(entries) {
  return [...entries].sort((a, b) => {
    const byDate = b.date.localeCompare(a.date);
    if (byDate !== 0) return byDate;
    const byCreated = String(b.createdAt).localeCompare(String(a.createdAt));
    if (byCreated !== 0) return byCreated;
    return String(b.id).localeCompare(String(a.id));
  });
}

export function sortEntriesAsc(entries) {
  return [...entries].sort((a, b) => {
    const byDate = a.date.localeCompare(b.date);
    if (byDate !== 0) return byDate;
    const byCreated = String(a.createdAt).localeCompare(String(b.createdAt));
    if (byCreated !== 0) return byCreated;
    return String(a.id).localeCompare(String(b.id));
  });
}

export function sumCents(entries) {
  return entries.reduce((total, entry) => total + entry.amountCents, 0);
}

export function getEntriesForMonth(entries, monthKey) {
  if (!monthKey) return [...entries];
  return entries.filter((entry) => entry.date.slice(0, 7) === monthKey);
}

export function groupEntriesByDate(entries, order = 'desc') {
  const sorted = order === 'asc' ? sortEntriesAsc(entries) : sortEntriesDesc(entries);
  const groups = new Map();
  for (const entry of sorted) {
    if (!groups.has(entry.date)) groups.set(entry.date, []);
    groups.get(entry.date).push(entry);
  }
  return [...groups.entries()].map(([date, list]) => ({
    date,
    entries: list,
    totalCents: sumCents(list),
    count: list.length,
  }));
}

/**
 * 按条件筛选流水并倒序返回。
 * filters: { month, date, categoryId, cityId, payerId, tripId, keyword }
 * 城市 / 行程可使用 NO_VALUE 表示「未填城市 / 未归入行程」。
 */
export function filterEntries(state, filters = {}) {
  const keyword = normalizedName(filters.keyword).toLowerCase();
  const categoryMap = Object.fromEntries(state.categories.map((item) => [item.id, item.name]));
  const cityMap = Object.fromEntries(state.cities.map((item) => [item.id, item.name]));
  const payerMap = Object.fromEntries(state.payers.map((item) => [item.id, item.name]));
  const tripMap = Object.fromEntries(state.trips.map((item) => [item.id, item.name]));

  const matches = (value, wanted) => {
    if (wanted === undefined || wanted === null || wanted === '') return true;
    if (wanted === NO_VALUE) return value === null || value === undefined;
    return value === wanted;
  };

  const filtered = state.entries.filter((entry) => {
    if (filters.month && filters.month !== 'all') {
      if (entry.date.slice(0, 7) !== filters.month) return false;
    }
    if (filters.date && entry.date !== filters.date) return false;
    if (!matches(entry.categoryId, filters.categoryId)) return false;
    if (!matches(entry.cityId, filters.cityId)) return false;
    if (!matches(entry.payerId, filters.payerId)) return false;
    if (!matches(entry.tripId, filters.tripId)) return false;
    if (keyword) {
      const haystack = [
        entry.note,
        categoryMap[entry.categoryId],
        entry.cityId ? cityMap[entry.cityId] : '未填城市',
        payerMap[entry.payerId],
        entry.tripId ? tripMap[entry.tripId] : '未归入行程',
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(keyword)) return false;
    }
    return true;
  });
  return sortEntriesDesc(filtered);
}

export function groupEntries(state, entries, dimension) {
  const total = sumCents(entries);
  const groups = new Map();
  const ensure = (key) => {
    if (!groups.has(key)) groups.set(key, { key, totalCents: 0, count: 0 });
    return groups.get(key);
  };

  for (const entry of entries) {
    let key;
    let label;
    let emoji = null;
    if (dimension === 'category') {
      key = entry.categoryId;
      const category = state.categories.find((item) => item.id === key);
      label = category?.name || '未知用途';
      emoji = category?.emoji || '🏷️';
    } else if (dimension === 'city') {
      key = entry.cityId || NO_VALUE;
      label = entry.cityId
        ? state.cities.find((item) => item.id === entry.cityId)?.name || '未知城市'
        : '未填城市';
    } else if (dimension === 'payer') {
      key = entry.payerId;
      label = state.payers.find((item) => item.id === key)?.name || '未知付款人';
    } else if (dimension === 'trip') {
      key = entry.tripId || NO_VALUE;
      label = entry.tripId
        ? state.trips.find((item) => item.id === entry.tripId)?.name || '未知行程'
        : '未归入行程';
    } else {
      throw new Error(`未知的统计维度：${dimension}`);
    }
    const group = ensure(key);
    group.totalCents += entry.amountCents;
    group.count += 1;
    group.label = label;
    group.emoji = emoji;
  }

  return [...groups.values()]
    .map((group) => ({
      ...group,
      percent: total > 0 ? (group.totalCents / total) * 100 : 0,
    }))
    .sort((a, b) => {
      const byTotal = b.totalCents - a.totalCents;
      if (byTotal !== 0) return byTotal;
      return String(a.label).localeCompare(String(b.label), 'zh-CN');
    });
}

export function getTripSummary(state, trip) {
  const entries = sortEntriesAsc(state.entries.filter((entry) => entry.tripId === trip.id));
  const totalCents = sumCents(entries);
  const days = Math.max(1, diffDaysInclusive(trip.startDate, trip.endDate));
  const outsideCount = entries.filter(
    (entry) => entry.date < trip.startDate || entry.date > trip.endDate,
  ).length;
  const cityCount = new Set(entries.map((entry) => entry.cityId).filter(Boolean)).size;
  return {
    entries,
    totalCents,
    count: entries.length,
    days,
    dailyAverageCents: Math.round(totalCents / days),
    budgetStatus: getBudgetStatus(totalCents, trip.budgetCents),
    cityGroups: groupEntries(state, entries, 'city'),
    categoryGroups: groupEntries(state, entries, 'category'),
    outsideCount,
    cityCount,
  };
}
