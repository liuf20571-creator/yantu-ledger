/**
 * Hash 路由：#/path?query
 * 不依赖 history API 路径，方便直接部署为静态文件。
 */

export function parseHash(hash) {
  let raw = String(hash || '').replace(/^#/, '');
  if (!raw) raw = '/home';
  if (!raw.startsWith('/')) raw = `/${raw}`;
  const queryIndex = raw.indexOf('?');
  const pathPart = queryIndex >= 0 ? raw.slice(0, queryIndex) : raw;
  const queryPart = queryIndex >= 0 ? raw.slice(queryIndex + 1) : '';
  const segments = pathPart
    .split('/')
    .filter(Boolean)
    .map((segment) => {
      try {
        return decodeURIComponent(segment);
      } catch {
        return segment;
      }
    });
  const params = {};
  const search = new URLSearchParams(queryPart);
  for (const [key, value] of search.entries()) params[key] = value;
  const [first, second, third] = segments;

  let name = 'notFound';
  let id = null;
  if (segments.length === 0 || (segments.length === 1 && first === 'home')) {
    name = 'home';
  } else if (segments.length === 1 && ['ledger', 'stats', 'budget', 'me', 'options', 'add', 'together', 'timeline', 'sync'].includes(first)) {
    name = first;
  } else if (segments.length === 2 && first === 'edit') {
    name = 'edit';
    id = second;
  } else if (first === 'trips') {
    if (segments.length === 1) name = 'trips';
    else if (segments.length === 2 && second === 'new') name = 'tripNew';
    else if (segments.length === 2) {
      name = 'tripDetail';
      id = second;
    } else if (segments.length === 3 && third === 'edit') {
      name = 'tripEdit';
      id = second;
    }
  } else if (first === 'anniversaries') {
    if (segments.length === 2 && second === 'new') {
      name = 'anniversaryNew';
    } else if (segments.length === 3 && third === 'edit') {
      name = 'anniversaryEdit';
      id = second;
    }
  }
  return { name, segments, id, params, path: pathPart };
}

/** 生成 #/path?query，值为空字符串的键也会保留（用来显式表示“不指定”）。 */
export function buildHash(path, params = {}) {
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null) continue;
    search.append(key, String(value));
  }
  const query = search.toString();
  return `#${cleanPath}${query ? `?${query}` : ''}`;
}

/** 返回去掉某些参数后的新对象。 */
export function withoutParams(params, keys) {
  const drop = new Set(keys);
  const next = {};
  for (const [key, value] of Object.entries(params)) {
    if (!drop.has(key)) next[key] = value;
  }
  return next;
}
