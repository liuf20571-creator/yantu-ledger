/** 少量内联 SVG 图标，全部使用 currentColor 描边，不依赖任何字体或网络资源。 */

const PATHS = {
  home: '<path d="M3.5 10.5 12 3.5l8.5 7"/><path d="M5.5 9.5V20h13V9.5"/><path d="M9.5 20v-5.5h5V20"/>',
  receipt: '<path d="M6 3.5h12v17l-3-1.8-3 1.8-3-1.8-3 1.8Z"/><path d="M9 8h6M9 11.5h6M9 15h3.5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  chart: '<path d="M4.5 20V10M10 20V4.5M15.5 20v-7M21 20H3"/><path d="M4.5 7.5 9 5l3 2 5-3.5"/>',
  user: '<circle cx="12" cy="8" r="3.8"/><path d="M4.5 20.5c1.2-4 4-6 7.5-6s6.3 2 7.5 6"/>',
  'arrow-left': '<path d="M19 12H5"/><path d="m11 6-6 6 6 6"/>',
  'chevron-left': '<path d="m15 5-7 7 7 7"/>',
  'chevron-right': '<path d="m9 5 7 7-7 7"/>',
  'chevron-down': '<path d="m5 9 7 7 7-7"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="3"/><path d="M3.5 9.5h17M8 3v4M16 3v4"/>',
  pin: '<path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.6"/>',
  wallet: '<path d="M3.5 7.5A2.5 2.5 0 0 1 6 5h12.5v4"/><path d="M3.5 7.5v10A2.5 2.5 0 0 0 6 20h14.5V9H6a2.5 2.5 0 0 1-2.5-1.5Z"/><circle cx="16.5" cy="14.5" r="1.1" fill="currentColor" stroke="none"/>',
  suitcase: '<rect x="3.5" y="7" width="17" height="13" rx="2.5"/><path d="M8.5 7V4.5h7V7M3.5 12.5h17M10 12.5v3h4v-3"/>',
  tag: '<path d="M20 13 13 20 4 11V4h7Z"/><circle cx="8.2" cy="8.2" r="1.4"/>',
  trash: '<path d="M3.5 6.5h17M9 6.5v-3h6v3M6 6.5l1 13.5h10l1-13.5M10 10.5v6M14 10.5v6"/>',
  edit: '<path d="M4 20h4.2L20 8.2 15.8 4 4 15.8Z"/><path d="m13.4 6.4 4.2 4.2"/>',
  download: '<path d="M12 3.5v12M7.5 11 12 15.5 16.5 11M4 20.5h16"/>',
  upload: '<path d="M12 16V4M7.5 8.5 12 4l4.5 4.5M4 20.5h16"/>',
  shield: '<path d="M12 3.5 19.5 6v6c0 4.8-3.6 7.8-7.5 8.8-3.9-1-7.5-4-7.5-8.8V6Z"/><path d="m9 12 2.2 2.2L15 10"/>',
  sliders: '<path d="M4 7h9M17.5 7H20M4 17h2.5M11 17h9"/><circle cx="15.2" cy="7" r="2.2"/><circle cx="8.7" cy="17" r="2.2"/>',
  x: '<path d="m6 6 12 12M18 6 6 18"/>',
  check: '<path d="m5 12 4.5 4.5L19 7"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>',
  info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5M12 7.6h.01"/>',
  alert: '<path d="M12 3.5 2.8 19.5h18.4Z"/><path d="M12 9.5v4.5M12 17h.01"/>',
  sparkle: '<path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8Z"/><path d="m18.5 15 .7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7Z"/>',
  compass: '<circle cx="12" cy="12" r="8.5"/><path d="m15.2 8.8-1.7 4.7-4.7 1.7 1.7-4.7Z"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3.2 2"/>',
  file: '<path d="M6 3.5h8l4 4v13H6Z"/><path d="M14 3.5v4h4M9 12h6M9 15.5h6"/>',
  refresh: '<path d="M20 11a8 8 0 0 0-14.6-3.5L4 9"/><path d="M4 4v5h5M4 13a8 8 0 0 0 14.6 3.5L20 15"/><path d="M20 20v-5h-5"/>',
  heart: '<path d="M12 20.2S4 15.4 4 9.3A4.3 4.3 0 0 1 12 7a4.3 4.3 0 0 1 8 2.3c0 6.1-8 10.9-8 10.9Z"/>',
  cloud: '<path d="M7 18.5a4.5 4.5 0 0 1-.6-8.96A6 6 0 0 1 18 9.5a4.5 4.5 0 0 1 .2 9Z"/>',
  copy: '<rect x="8" y="8" width="11" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h2"/>',
  link: '<path d="M10 13.5a4.2 4.2 0 0 0 6 0l3-3a4.2 4.2 0 0 0-6-6l-1.5 1.5"/><path d="M14 10.5a4.2 4.2 0 0 0-6 0l-3 3a4.2 4.2 0 0 0 6 6l1.5-1.5"/>',
};

export function icon(name, className = 'icon', size = 22) {
  const body = PATHS[name] || PATHS.info;
  return `<svg class="${className}" width="${Number(size)}" height="${Number(size)}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${body}</svg>`;
}
