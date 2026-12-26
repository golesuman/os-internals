// Original geometric stroke icon set for OS Internals (24×24, currentColor).
// Node-safe at import time: DOM nodes are only created inside icon().

export const ICON_NAMES = [
  'cpu', 'ram', 'disk', 'ssd', 'nic', 'network', 'kernel', 'program', 'browser', 'editor',
  'compiler', 'process', 'thread', 'file', 'folder', 'socket', 'pipe', 'page', 'frame', 'tlb',
  'lock', 'semaphore', 'clock', 'signal', 'container', 'queue', 'cursor', 'db', 'heap', 'stack',
  'code', 'shield', 'bolt', 'alert', 'check', 'arrow', 'split', 'merge', 'gear', 'server',
  'layers', 'user', 'sleep', 'spin', 'key', 'journal', 'box', 'window', 'chip', 'flow',
];

const S = {
  cpu: [
    ['rect', { x: 6, y: 6, width: 12, height: 12, rx: 2 }],
    ['rect', { x: 9.4, y: 9.4, width: 5.2, height: 5.2, rx: 0.9 }],
    ['path', { d: 'M9 6V3.2M12 6V3.2M15 6V3.2M9 18v2.8M12 18v2.8M15 18v2.8' }],
    ['path', { d: 'M6 9H3.2M6 12H3.2M6 15H3.2M18 9h2.8M18 12h2.8M18 15h2.8' }],
  ],
  ram: [
    ['rect', { x: 2.5, y: 7.5, width: 19, height: 9, rx: 1.6 }],
    ['rect', { x: 5.2, y: 10, width: 3.6, height: 3.4, rx: 0.5 }],
    ['rect', { x: 10.2, y: 10, width: 3.6, height: 3.4, rx: 0.5 }],
    ['rect', { x: 15.2, y: 10, width: 3.6, height: 3.4, rx: 0.5 }],
    ['path', { d: 'M6 16.5v2.8M9.3 16.5v2.8M12.6 16.5v2.8M15.9 16.5v2.8M19 16.5v2.8' }],
  ],
  disk: [
    ['circle', { cx: 12, cy: 12, r: 8.4 }],
    ['circle', { cx: 12, cy: 12, r: 2.2 }],
    ['path', { d: 'M12 3.6a8.4 8.4 0 0 1 7.6 4.8' }],
    ['path', { d: 'M12 12l5.6-5.6' }],
    ['circle', { cx: 17.6, cy: 6.4, r: 1.1, fill: 'currentColor', stroke: 'none' }],
  ],
  ssd: [
    ['rect', { x: 4, y: 3.4, width: 16, height: 17.2, rx: 2.2 }],
    ['rect', { x: 7.4, y: 7, width: 9.2, height: 6.4, rx: 1 }],
    ['path', { d: 'M7.4 16.6h9.2M8.6 18.9h7' }],
    ['path', { d: 'M9.4 9h5.2M9.4 11.4h3.2' }],
  ],
  nic: [
    ['rect', { x: 3, y: 7, width: 18, height: 10, rx: 2 }],
    ['rect', { x: 6.6, y: 9.8, width: 5.6, height: 4.4, rx: 0.8 }],
    ['circle', { cx: 15.6, cy: 10.7, r: 0.8, fill: 'currentColor', stroke: 'none' }],
    ['circle', { cx: 18.1, cy: 10.7, r: 0.8, fill: 'currentColor', stroke: 'none' }],
    ['path', { d: 'M15.4 14h3' }],
    ['path', { d: 'M5 17v2.8M9 17v2.8M13 17v2.8M17 17v2.8' }],
  ],
  network: [
    ['circle', { cx: 5, cy: 12, r: 2.2 }],
    ['circle', { cx: 19, cy: 5.8, r: 2.2 }],
    ['circle', { cx: 19, cy: 18.2, r: 2.2 }],
    ['path', { d: 'M7 11.2l9.8-4.4M7 12.8l9.8 4.4' }],
    ['circle', { cx: 12.2, cy: 12, r: 1.2, fill: 'currentColor', stroke: 'none' }],
  ],
  kernel: [
    ['path', { d: 'M12 3.2 19 6v5.2c0 4.1-2.7 7.5-7 9.8-4.3-2.3-7-5.7-7-9.8V6z' }],
    ['circle', { cx: 12, cy: 11.4, r: 2.5 }],
    ['path', { d: 'M12 7.2v1.4M12 14.2v1.6M8.3 11.4h1.4M14.3 11.4h1.4' }],
  ],
  program: [
    ['rect', { x: 3, y: 4.4, width: 18, height: 15.2, rx: 2 }],
    ['path', { d: 'M3 8.4h18' }],
    ['circle', { cx: 6.2, cy: 6.4, r: 0.65, fill: 'currentColor', stroke: 'none' }],
    ['circle', { cx: 8.4, cy: 6.4, r: 0.65, fill: 'currentColor', stroke: 'none' }],
    ['path', { d: 'M6.4 11.8h6.8M6.4 15h9.4' }],
  ],
  browser: [
    ['rect', { x: 3, y: 4.4, width: 18, height: 15.2, rx: 2 }],
    ['path', { d: 'M3 8.4h18' }],
    ['circle', { cx: 6.1, cy: 6.4, r: 0.65, fill: 'currentColor', stroke: 'none' }],
    ['circle', { cx: 8.3, cy: 6.4, r: 0.65, fill: 'currentColor', stroke: 'none' }],
    ['path', { d: 'M6 12h6.2M6 15h4.6' }],
    ['circle', { cx: 16.2, cy: 13.8, r: 2.8 }],
    ['path', { d: 'M13.5 13.8h5.4M16.2 11c1.2 1.6 1.2 4 0 5.6M16.2 11c-1.2 1.6-1.2 4 0 5.6' }],
  ],
  editor: [
    ['rect', { x: 3.8, y: 3.6, width: 16.4, height: 16.8, rx: 2 }],
    ['path', { d: 'M7.2 8h5M7.2 11.4h3.4M7.2 14.8h2.6' }],
    ['path', { d: 'M12.2 17.2l1.2-3.4 4.6-4.6 2 2-4.6 4.6z' }],
    ['path', { d: 'M16.8 10.4l2 2' }],
  ],
  compiler: [
    ['path', { d: 'M8.2 6.6 4.2 12l4 5.4M15.8 6.6l4 5.4-4 5.4' }],
    ['path', { d: 'M13.8 4.8 10.2 19.2' }],
    ['path', { d: 'M15.2 12h4.2' }],
  ],
  process: [
    ['rect', { x: 4, y: 4, width: 16, height: 16, rx: 3 }],
    ['path', { d: 'M10.2 8.8 15.2 12l-5 3.2z', fill: 'currentColor', stroke: 'none' }],
    ['path', { d: 'M7.4 17.4h9.2' }],
  ],
  thread: [
    ['circle', { cx: 5, cy: 12, r: 2.1 }],
    ['path', { d: 'M7 11.2 15.2 7.8M7 12.8l8.2 3.4' }],
    ['circle', { cx: 17.8, cy: 6.8, r: 2.1 }],
    ['circle', { cx: 17.8, cy: 17.2, r: 2.1 }],
    ['circle', { cx: 5, cy: 12, r: 0.7, fill: 'currentColor', stroke: 'none' }],
  ],
  file: [
    ['path', { d: 'M6.6 3.6h6.7l4.1 4.1v12.1a.7.7 0 0 1-.7.7H6.6a.7.7 0 0 1-.7-.7V4.3a.7.7 0 0 1 .7-.7z' }],
    ['path', { d: 'M13.2 3.6v4.2h4.2' }],
    ['path', { d: 'M8.6 12h6.6M8.6 15.4h4.6' }],
  ],
  folder: [
    ['path', { d: 'M3.4 7.2a1.7 1.7 0 0 1 1.7-1.7h4l2 2h7.8a1.7 1.7 0 0 1 1.7 1.7v8.6a1.7 1.7 0 0 1-1.7 1.7H5.1a1.7 1.7 0 0 1-1.7-1.7z' }],
    ['path', { d: 'M3.4 10.4h17.2' }],
  ],
  socket: [
    ['circle', { cx: 6, cy: 8.6, r: 2.3 }],
    ['circle', { cx: 18, cy: 15.4, r: 2.3 }],
    ['path', { d: 'M7.8 10.2c2.6 2.2 4.2 4.4 8.4 4.4' }],
    ['circle', { cx: 6, cy: 8.6, r: 0.75, fill: 'currentColor', stroke: 'none' }],
    ['circle', { cx: 18, cy: 15.4, r: 0.75, fill: 'currentColor', stroke: 'none' }],
  ],
  pipe: [
    ['path', { d: 'M3.2 9.8h6.2V6.4L15.6 12l-6.2 5.6v-3.4H3.2z' }],
    ['path', { d: 'M18.4 8.4v7.2' }],
  ],
  page: [
    ['path', { d: 'M6.4 3.6h7.2l4 4v12.1a.7.7 0 0 1-.7.7H6.4a.7.7 0 0 1-.7-.7V4.3a.7.7 0 0 1 .7-.7z' }],
    ['path', { d: 'M13.6 3.6v4h4' }],
    ['rect', { x: 8.7, y: 12.2, width: 6.6, height: 4.8, rx: 0.8 }],
  ],
  frame: [
    ['rect', { x: 4, y: 4, width: 16, height: 16, rx: 2 }],
    ['path', { d: 'M12 4v16M4 12h16' }],
    ['rect', { x: 12.7, y: 12.7, width: 6.5, height: 6.5, rx: 0.8, fill: 'currentColor', stroke: 'none' }],
  ],
  tlb: [
    ['rect', { x: 3.6, y: 7, width: 11.4, height: 11.4, rx: 2 }],
    ['path', { d: 'M6.4 7V4.6M9.2 7V4.6M12 7V4.6M6.4 18.4v2.2M9.2 18.4v2.2M12 18.4v2.2' }],
    ['path', { d: 'M18.4 3 14.2 9.4h3.1L16.4 15l4.4-6.6h-3.2z', fill: 'currentColor', stroke: 'none' }],
  ],
  lock: [
    ['rect', { x: 5, y: 10.4, width: 14, height: 10.2, rx: 2.2 }],
    ['path', { d: 'M8 10.4V7.6a4 4 0 0 1 8 0v2.8' }],
    ['circle', { cx: 12, cy: 15.4, r: 1.4, fill: 'currentColor', stroke: 'none' }],
    ['path', { d: 'M12 16.4v1.9' }],
  ],
  semaphore: [
    ['path', { d: 'M4.4 20V6.2M19.6 20V6.2' }],
    ['path', { d: 'M4.4 9.4h15.2' }],
    ['circle', { cx: 12, cy: 9.4, r: 1.6 }],
    ['path', { d: 'M4.4 15.6h5.2M14.4 15.6h5.2' }],
    ['path', { d: 'M12 13v5' }],
  ],
  clock: [
    ['circle', { cx: 12, cy: 12, r: 8.3 }],
    ['path', { d: 'M12 7.2V12l3.5 2.2' }],
  ],
  signal: [
    ['circle', { cx: 12, cy: 12, r: 1.7, fill: 'currentColor', stroke: 'none' }],
    ['path', { d: 'M8.3 8.3a5.2 5.2 0 0 0 0 7.4M15.7 8.3a5.2 5.2 0 0 1 0 7.4' }],
    ['path', { d: 'M5.4 5.4a9.3 9.3 0 0 0 0 13.2M18.6 5.4a9.3 9.3 0 0 1 0 13.2' }],
  ],
  container: [
    ['rect', { x: 3.4, y: 6.8, width: 17.2, height: 10.4, rx: 1.6 }],
    ['path', { d: 'M7.8 6.8v10.4M11.4 6.8v10.4M15 6.8v10.4M18.6 6.8v10.4' }],
    ['path', { d: 'M5.4 4.4h13.2M5.4 19.6h13.2' }],
  ],
  queue: [
    ['rect', { x: 3, y: 8.2, width: 4.8, height: 7.6, rx: 1.1 }],
    ['rect', { x: 9.6, y: 8.2, width: 4.8, height: 7.6, rx: 1.1 }],
    ['rect', { x: 16.2, y: 8.2, width: 4.8, height: 7.6, rx: 1.1 }],
    ['path', { d: 'M3 19.4h13.4' }],
    ['path', { d: 'M14.8 17l2.4 2.4-2.4 2.4' }],
  ],
  cursor: [
    ['path', { d: 'M5.4 3.4 18.6 10.6l-5.9 1.9-1.9 5.9z' }],
    ['path', { d: 'M12.7 12.5 18.8 18.6' }],
  ],
  db: [
    ['ellipse', { cx: 12, cy: 6, rx: 7, ry: 2.8 }],
    ['path', { d: 'M5 6v6c0 1.5 3.1 2.8 7 2.8s7-1.3 7-2.8V6' }],
    ['path', { d: 'M5 12v6c0 1.5 3.1 2.8 7 2.8s7-1.3 7-2.8v-6' }],
  ],
  heap: [
    ['rect', { x: 9.4, y: 3.8, width: 5.2, height: 5, rx: 1.1 }],
    ['rect', { x: 3.8, y: 14.2, width: 5.2, height: 5, rx: 1.1 }],
    ['rect', { x: 9.4, y: 14.2, width: 5.2, height: 5, rx: 1.1 }],
    ['rect', { x: 15, y: 14.2, width: 5.2, height: 5, rx: 1.1 }],
    ['path', { d: 'M12 8.8v5.4M12 11.2H6.4M12 11.2h5.6' }],
  ],
  stack: [
    ['rect', { x: 4.6, y: 4.6, width: 14.8, height: 4, rx: 1.2 }],
    ['rect', { x: 4.6, y: 10, width: 14.8, height: 4, rx: 1.2 }],
    ['rect', { x: 4.6, y: 15.4, width: 14.8, height: 4, rx: 1.2 }],
  ],
  code: [
    ['path', { d: 'M8 6.2 3.6 12 8 17.8M16 6.2 20.4 12 16 17.8' }],
    ['path', { d: 'M13.6 4.4 10.4 19.6' }],
  ],
  shield: [
    ['path', { d: 'M12 3.2 19 6v5.2c0 4.1-2.7 7.5-7 9.8-4.3-2.3-7-5.7-7-9.8V6z' }],
    ['path', { d: 'M8.8 12l2.2 2.2 4.2-4.4' }],
  ],
  bolt: [
    ['path', { d: 'M13.6 2.6 5.4 13.2h5.1L9.4 21.4l8.2-10.8h-5.1z' }],
  ],
  alert: [
    ['path', { d: 'M12 3.8 21 19.4H3z' }],
    ['path', { d: 'M12 9.4v4.8' }],
    ['circle', { cx: 12, cy: 16.8, r: 0.9, fill: 'currentColor', stroke: 'none' }],
  ],
  check: [
    ['circle', { cx: 12, cy: 12, r: 8.3 }],
    ['path', { d: 'M8 12.2l2.7 2.7 5.3-5.6' }],
  ],
  arrow: [
    ['path', { d: 'M4 12h15M13.2 6.2 19 12l-5.8 5.8' }],
  ],
  split: [
    ['rect', { x: 3, y: 5.2, width: 7, height: 13.6, rx: 1.5 }],
    ['rect', { x: 14, y: 5.2, width: 7, height: 13.6, rx: 1.5 }],
    ['path', { d: 'M10.6 9 12 12l-1.4 3M13.4 9 12 12l1.4 3' }],
  ],
  merge: [
    ['rect', { x: 3, y: 4, width: 6, height: 6, rx: 1.2 }],
    ['rect', { x: 3, y: 14, width: 6, height: 6, rx: 1.2 }],
    ['path', { d: 'M9 7h3.6a3 3 0 0 1 3 3v4M9 17h3.6a3 3 0 0 0 3-3v-4' }],
    ['rect', { x: 15.4, y: 9, width: 5.8, height: 6, rx: 1.2 }],
  ],
  gear: [
    ['circle', { cx: 12, cy: 12, r: 3.2 }],
    ['path', { d: 'M12 3.4v3M12 17.6v3M3.4 12h3M17.6 12h3M6 6l2.1 2.1M15.9 15.9 18 18M18 6l-2.1 2.1M8.1 15.9 6 18' }],
  ],
  server: [
    ['rect', { x: 4, y: 3.8, width: 16, height: 6.2, rx: 1.5 }],
    ['rect', { x: 4, y: 13.8, width: 16, height: 6.2, rx: 1.5 }],
    ['circle', { cx: 7.2, cy: 6.9, r: 0.8, fill: 'currentColor', stroke: 'none' }],
    ['circle', { cx: 7.2, cy: 16.9, r: 0.8, fill: 'currentColor', stroke: 'none' }],
    ['path', { d: 'M11 6.9h6M11 16.9h6' }],
  ],
  layers: [
    ['path', { d: 'M12 3.2 20.6 8 12 12.8 3.4 8z' }],
    ['path', { d: 'M3.4 12 12 16.8 20.6 12' }],
    ['path', { d: 'M3.4 16 12 20.8 20.6 16' }],
  ],
  user: [
    ['circle', { cx: 12, cy: 8.2, r: 3.5 }],
    ['path', { d: 'M5 20c.8-4 3.5-6.2 7-6.2s6.2 2.2 7 6.2' }],
  ],
  sleep: [
    ['path', { d: 'M18.2 14.8A7.2 7.2 0 0 1 9.2 5.8 7.2 7.2 0 1 0 18.2 14.8z' }],
    ['path', { d: 'M15.2 4.6h3.4l-3.4 4h3.4' }],
  ],
  spin: [
    ['path', { d: 'M19.2 12a7.2 7.2 0 1 1-2.4-5.4' }],
    ['path', { d: 'M19.4 4.2v4.6h-4.6' }],
  ],
  key: [
    ['circle', { cx: 8, cy: 15, r: 3.2 }],
    ['path', { d: 'M10.3 12.7 19 4M15.2 7.8l2.6 2.6M12.7 10.3l2.2 2.2' }],
  ],
  journal: [
    ['rect', { x: 5, y: 3.6, width: 14, height: 16.8, rx: 2 }],
    ['path', { d: 'M9 3.6v16.8' }],
    ['path', { d: 'M12 8h4.2M12 11.4h4.2M12 14.8h3' }],
  ],
  box: [
    ['rect', { x: 4, y: 6, width: 16, height: 12.4, rx: 2 }],
    ['path', { d: 'M4 10.2h16M9.4 10.2v8.2' }],
  ],
  window: [
    ['rect', { x: 3.4, y: 4.6, width: 17.2, height: 14.8, rx: 2 }],
    ['path', { d: 'M3.4 8.8h17.2M9.6 8.8v10.6' }],
  ],
  chip: [
    ['rect', { x: 6, y: 6, width: 12, height: 12, rx: 2 }],
    ['path', { d: 'M9.4 3v3M12 3v3M14.6 3v3M9.4 18v3M12 18v3M14.6 18v3M6 9.4H3M6 12H3M6 14.6H3M18 9.4h3M18 12h3M18 14.6h3' }],
    ['circle', { cx: 12, cy: 12, r: 2.1 }],
  ],
  flow: [
    ['circle', { cx: 5.4, cy: 6.4, r: 2.1 }],
    ['circle', { cx: 18.6, cy: 17.6, r: 2.1 }],
    ['path', { d: 'M7.5 7.6c5.8 1 6.4 6.4 9 8.6' }],
    ['path', { d: 'M13.4 16.8l3.2 1 0-3.2' }],
  ],
};

const SVG_NS = 'http://www.w3.org/2000/svg';
const ICON_SET = new Set(ICON_NAMES);

export function hasIcon(name) {
  return typeof name === 'string' && ICON_SET.has(name);
}

/**
 * Create an original stroke icon as an <svg> element.
 * @param {string} name one of ICON_NAMES
 * @param {{size?: number, className?: string, title?: string, strokeWidth?: number}} [options]
 */
export function icon(name, options = {}) {
  const key = hasIcon(name) ? name : 'gear';
  const size = options.size || 20;
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', String(options.strokeWidth || 1.6));
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('class', `os-icon${options.className ? ` ${options.className}` : ''}`);
  if (options.title) {
    svg.setAttribute('role', 'img');
    const title = document.createElementNS(SVG_NS, 'title');
    title.textContent = options.title;
    svg.appendChild(title);
  } else {
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
  }
  for (const [tag, attrs] of S[key]) {
    const shape = document.createElementNS(SVG_NS, tag);
    for (const [attr, value] of Object.entries(attrs)) {
      shape.setAttribute(attr, String(value));
    }
    if (!('fill' in attrs)) shape.setAttribute('fill', 'none');
    svg.appendChild(shape);
  }
  return svg;
}
