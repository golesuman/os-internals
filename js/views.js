// Declarative lesson visuals, drawn as diagrams.
// Every step carries a plain-object `view` spec; this module turns it into a
// visual DOM tree and diffs the new tree into the old one. Graphs get SVG
// connectors in real pixel coordinates via wireGraphs().
// Node-safe at import time: exporting VIEW_KINDS never touches the DOM.

import { icon, hasIcon } from './icons.js';

export const VIEW_KINDS = [
  'states', 'timeline', 'addr', 'pagetable', 'frames', 'memmap', 'freelist',
  'interleave', 'lock', 'buffer', 'waitgraph', 'path', 'fsblocks', 'layers',
  'steps', 'kv', 'annotation', 'cost',
];

const SVG_NS = 'http://www.w3.org/2000/svg';

// ── Tiny DOM helpers ────────────────────────────────────────────────────────

function append(node, children) {
  for (const child of children) {
    if (child == null || child === false || child === true) continue;
    if (Array.isArray(child)) append(node, child);
    else if (child instanceof Node) node.appendChild(child);
    else node.appendChild(document.createTextNode(String(child)));
  }
}

function el(tag, attrs, ...children) {
  const node = document.createElement(tag);
  if (attrs) {
    for (const [key, value] of Object.entries(attrs)) {
      if (value == null || value === false) continue;
      if (key === 'class') node.className = value;
      else if (key === 'text') node.textContent = value;
      else if (key === 'style' && typeof value === 'object') {
        for (const [prop, val] of Object.entries(value)) {
          if (val == null) continue;
          if (prop.startsWith('--')) node.style.setProperty(prop, String(val));
          else node.style[prop] = val;
        }
      } else if (key === 'dataset') Object.assign(node.dataset, value);
      else node.setAttribute(key, value === true ? '' : String(value));
    }
  }
  append(node, children);
  return node;
}

function svg(tag, attrs, ...children) {
  const node = document.createElementNS(SVG_NS, tag);
  if (attrs) {
    for (const [key, value] of Object.entries(attrs)) {
      if (value != null) node.setAttribute(key, String(value));
    }
  }
  append(node, children);
  return node;
}

function caption(spec) {
  if (!spec.caption) return null;
  return el('p', { class: 'view-cap' }, spec.caption);
}

function iconTile(name, tone = 'neutral', extra = '') {
  return el('span', { class: `viz-icon tone-${tone}${extra ? ` ${extra}` : ''}`, 'aria-hidden': 'true' },
    icon(hasIcon(name) ? name : 'gear', { size: extra.includes('is-lg') ? 22 : extra.includes('is-sm') ? 16 : 18 }),
  );
}

function tag(text, tone = 'neutral', extra = '') {
  return el('span', { class: `viz-tag${tone ? ` tone-${tone}` : ''}${extra ? ` ${extra}` : ''}` }, text);
}

function textTag(text) {
  return el('span', { class: 'viz-tag is-plain' }, text);
}

function headline(iconName, kicker, title, tone = 'accent', extra = null) {
  return el('div', { class: 'viz-headline' },
    iconTile(iconName, tone, 'is-sm'),
    el('div', { class: 'viz-headline-text' },
      kicker ? el('span', { class: 'viz-kicker' }, kicker) : null,
      title ? el('strong', null, title) : null,
    ),
    extra,
  );
}

function smallArrow(direction = 'right') {
  if (direction === 'down') {
    return el('span', { class: 'viz-arrow is-down', 'aria-hidden': 'true' },
      svg('svg', { viewBox: '0 0 12 24', width: 12, height: 22 },
        svg('path', { d: 'M6 2v19M1.5 16.5 6 21.5l4.5-5', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.6, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }),
      ));
  }
  return el('span', { class: 'viz-arrow', 'aria-hidden': 'true' },
    svg('svg', { viewBox: '0 0 26 12', width: 24, height: 12 },
      svg('path', { d: 'M2 6h21M17.5 1.5 22.5 6l-5 4.5', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.6, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }),
    ));
}

function stateTone(state) {
  if (state === 'active') return 'accent';
  if (state === 'good' || state === 'hit') return 'good';
  if (state === 'bad' || state === 'miss' || state === 'weak') return 'bad';
  if (state === 'warn' || state === 'acceptable') return 'warn';
  return 'neutral';
}

// ── Icon inference ──────────────────────────────────────────────────────────

const ICON_RULES = [
  [/\btlb\b|translation lookaside/, 'tlb'],
  [/page table|two-level|four-level|page-table|\bpte\b|\bvpn\b|\bpfn\b/, 'page'],
  [/page fault|minor fault|major fault|demand pag|page replacement|victim|belady|\bpage\b|pages\b/, 'page'],
  [/\bframe\b|frames\b/, 'frame'],
  [/phys(ical)? memory|\bram\b|memory stick|swap|dirty|resident/, 'ram'],
  [/\bcpu\b|processor|core\b|scheduler|dispatch|quantum|preempt|timeslice|time slice/, 'cpu'],
  [/\bssd\b|flash|nvme|wear lev|trim|ftl/, 'ssd'],
  [/\bdisk\b|platter|head\b|cylinder|hdd|seek|elevator/, 'disk'],
  [/\bnic\b|network|tcp\b|udp\b|packet|ethernet|socket|port\b|ipc hop/, 'network'],
  [/\bbrowser\b/, 'browser'],
  [/\beditor\b/, 'editor'],
  [/\bcompiler\b/, 'compiler'],
  [/monolithic|microkernel|syscall|privileged|kernel mode|user mode/, 'kernel'],
  [/container|image layer|overlay|writable layer|merged view|copy-up/, 'container'],
  [/namespace|cgroup|seccomp|capabilit|sandbox|isolat|restricted|budget|limit/, 'shield'],
  [/\bthread\b|spinning|parked|interleav/, 'thread'],
  [/process control|\bpcb\b|zombie|orphan|reaped|\bprocess\b|program|fork|execve|job\b|task\b/, 'process'],
  [/inode|bitmap|filesystem|superblock|journal|fsck|hard link|symlink|directory/, 'file'],
  [/folder|path resolution|dentry|\bvfs\b|directory tree/, 'folder'],
  [/\bdb\b|database|b\+ tree|table\b|record\b|log-structured/, 'db'],
  [/lock|mutex|spinlock|critical section/, 'lock'],
  [/semaphore|permit\b|gate\b|ordered/, 'semaphore'],
  [/clock|recency|reference bit|second chance|\btime\b|latency|timer|duration/, 'clock'],
  [/signal|irq|interrupt|notify|kill\b|sigkill/, 'signal'],
  [/queue|ready queue|wait queue|buffer|ring buffer|slot\b|bounded buffer/, 'queue'],
  [/cache|\bvfs\b|layers?\b|translation lookaside|mmu\b/, 'layers'],
  [/heap|malloc|free list|allocat|split|coalesc|brk\b|mmap/, 'heap'],
  [/stack\b|call frame|locals\b/, 'stack'],
  [/\bcode\b|instruction|load\b|\badd\b|store\b|machine code|text\b/, 'code'],
  [/server|service routine|daemon|microkernel server/, 'server'],
  [/hash|offset|pointer|address|virtual page number|\bbit/, 'cursor'],
  [/dma\b|\bbolt\b|fast path|atomic/, 'bolt'],
  [/error|invalid|fault|bad\b|fail|kill|oom|deadlock|anomaly|leak|weak\b|risk/, 'alert'],
  [/valid\b|\bok\b|done\b|complete|hit\b|success|best\b|ready\b|good\b|protected/, 'check'],
  [/shield|capabilit|security|protect|permission/, 'shield'],
  [/drive|hardware|device/, 'disk'],
];

function inferIcon(text, fallback = 'gear') {
  const hay = String(text || '').toLowerCase();
  for (const [pattern, name] of ICON_RULES) {
    if (pattern.test(hay)) return name;
  }
  return fallback;
}

const NODE_ICONS = {
  'user code': 'code', 'syscall trap': 'bolt', 'kernel entry': 'kernel', 'service routine': 'gear',
  'return to user': 'arrow', 'client': 'program', 'send message': 'socket', 'microkernel': 'shield',
  'fs server': 'folder', 'reply': 'arrow', 'parent calls fork()': 'process', 'copy pcb + page tables': 'split',
  'mark pages cow': 'page', 'parent resumes': 'process', 'child resumes': 'process',
  'virtual address': 'cursor', '+ base': 'gear', 'compare limit': 'shield', 'physical memory': 'ram',
  'load instruction': 'code', 'mmu sees v=0': 'alert', 'kernel handler': 'kernel', 'find a frame': 'frame',
  'disk read': 'disk', 'update pte': 'page', 'retry instruction': 'spin', 'write(fd, buf, n)': 'code',
  'vfs': 'layers', 'filesystem': 'folder', 'block layer': 'queue', 'device driver': 'gear', 'device': 'disk',
  'cpu sets up dma': 'cpu', 'device transfers to ram': 'ram', 'irq raised': 'signal', 'handler runs': 'kernel',
  'process runnable': 'queue', 'read() / write()': 'code', 'backing store': 'disk',
  '1 · write data block': 'disk', '2 · update inode': 'file', '3 · set bitmap': 'frame',
  'writer · fd[1]': 'code', 'pipe buffer': 'pipe', 'reader · fd[0]': 'code', 'eof': 'signal',
};

const OP_ICONS = {
  load: 'cursor', add: 'bolt', store: 'box', lock: 'lock', unlock: 'key',
  'critical section': 'shield', atomic: 'bolt', compare: 'split',
};

// ── Graph engine: nodes are HTML, edges are SVG in real pixel coordinates ───

function rectBoundary(cx, cy, w, h, dx, dy, pad = 5) {
  const hw = w / 2 + pad;
  const hh = h / 2 + pad;
  const tx = Math.abs(dx) < 1e-6 ? Infinity : hw / Math.abs(dx);
  const ty = Math.abs(dy) < 1e-6 ? Infinity : hh / Math.abs(dy);
  const t = Math.min(tx, ty);
  return [cx + dx * t, cy + dy * t];
}

function readEdges(graph) {
  try {
    const parsed = JSON.parse(graph.dataset.edges || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    return [];
  }
}

function drawGraph(graph) {
  const layer = graph.querySelector(':scope > .graph-svg');
  if (!layer) return;
  const box = graph.getBoundingClientRect();
  if (box.width < 2 || box.height < 2) {
    layer.replaceChildren();
    return;
  }
  layer.setAttribute('viewBox', `0 0 ${box.width} ${box.height}`);
  layer.setAttribute('width', String(box.width));
  layer.setAttribute('height', String(box.height));

  const boxes = new Map();
  for (const nodeEl of graph.querySelectorAll(':scope > .graph-node')) {
    const r = nodeEl.getBoundingClientRect();
    if (r.width < 2) continue;
    boxes.set(nodeEl.dataset.node, {
      cx: r.left - box.left + r.width / 2,
      cy: r.top - box.top + r.height / 2,
      w: r.width,
      h: r.height,
    });
  }

  const edges = readEdges(graph);
  const route = graph.dataset.route || 'line';
  const pairCounts = new Map();
  for (const edge of edges) {
    const key = [edge.from, edge.to].sort().join('~');
    pairCounts.set(key, (pairCounts.get(key) || 0) + 1);
  }
  const pairUsed = new Map();
  const frag = document.createDocumentFragment();
  const tokenIndex = graph.dataset.tokenEdge === '' || graph.dataset.tokenEdge == null
    ? -1 : Number(graph.dataset.tokenEdge);
  let tokenPath = null;

  edges.forEach((edge, index) => {
    const a = boxes.get(edge.from);
    const b = boxes.get(edge.to);
    if (!a || !b) return;
    const dx = b.cx - a.cx;
    const dy = b.cy - a.cy;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    const px = -uy;
    const py = ux;

    const pairKey = [edge.from, edge.to].sort().join('~');
    const parallel = (pairCounts.get(pairKey) || 0) > 1;
    let off = 0;
    if (parallel) {
      const seen = pairUsed.get(pairKey) || 0;
      pairUsed.set(pairKey, seen + 1);
      const side = edge.from < edge.to ? -1 : 1;
      off = side * (seen > 0 ? 8 : 7);
    }

    const rowChange = route === 'ortho' && Math.abs(dy) > (a.h + b.h) * 0.3 && Math.abs(dx) > 26;
    let startX; let startY; let endX; let endY;
    let dirX; let dirY;
    let pathD;
    let labelX; let labelY;

    if (rowChange) {
      startX = a.cx;
      startY = a.cy + a.h / 2 + 3;
      endX = b.cx;
      endY = b.cy - b.h / 2 - 3;
      const midY = (startY + endY) / 2;
      pathD = `M ${startX.toFixed(1)} ${startY.toFixed(1)} V ${midY.toFixed(1)} H ${endX.toFixed(1)} V ${endY.toFixed(1)}`;
      dirX = 0;
      dirY = 1;
      labelX = (startX + endX) / 2;
      labelY = midY;
    } else {
      const acx = a.cx + px * off;
      const acy = a.cy + py * off;
      const bcx = b.cx + px * off;
      const bcy = b.cy + py * off;
      const ddx = bcx - acx;
      const ddy = bcy - acy;
      const dl = Math.hypot(ddx, ddy) || 1;
      const vx = ddx / dl;
      const vy = ddy / dl;
      const [x1, y1] = rectBoundary(acx, acy, a.w, a.h, vx, vy);
      const [x2, y2] = rectBoundary(bcx, bcy, b.w, b.h, -vx, -vy);
      if (Math.hypot(x2 - x1, y2 - y1) < 5) return;
      startX = x1; startY = y1; endX = x2; endY = y2;
      dirX = vx; dirY = vy;
      pathD = `M ${x1.toFixed(1)} ${y1.toFixed(1)} L ${x2.toFixed(1)} ${y2.toFixed(1)}`;
      labelX = (x1 + x2) / 2 + (-vy) * (off ? Math.sign(off) * 2 : 0);
      labelY = (y1 + y2) / 2 - Math.abs(vy) * 3 - 10;
    }

    const stateClass = edge.state === 'cycle' ? ' is-cycle' : edge.state === 'active' ? ' is-active' : edge.state === 'good' ? ' is-good' : '';
    frag.appendChild(svg('path', { d: pathD, class: `g-line${stateClass}`, fill: 'none' }));

    const npx = -dirY;
    const npy = dirX;
    const headLen = 7.5;
    const headW = 4;
    const points = [
      `${endX.toFixed(1)},${endY.toFixed(1)}`,
      `${(endX - dirX * headLen + npx * headW).toFixed(1)},${(endY - dirY * headLen + npy * headW).toFixed(1)}`,
      `${(endX - dirX * headLen - npx * headW).toFixed(1)},${(endY - dirY * headLen - npy * headW).toFixed(1)}`,
    ].join(' ');
    frag.appendChild(svg('polygon', { points, class: `g-arrow${stateClass}` }));

    if (edge.label) {
      const labelText = String(edge.label).toUpperCase();
      const w = Math.max(28, labelText.length * 5.25 + 11);
      const h = 14;
      const lx = labelX;
      const ly = rowChange ? labelY : labelY - 1;
      frag.appendChild(svg('rect', {
        x: (lx - w / 2).toFixed(1), y: (ly - h / 2).toFixed(1), width: w.toFixed(1), height: h, rx: 4,
        class: `g-label-bg${stateClass}`,
      }));
      const text = svg('text', { x: lx.toFixed(1), y: (ly + 3.1).toFixed(1), 'text-anchor': 'middle', class: `g-label${stateClass}` });
      text.textContent = labelText;
      frag.appendChild(text);
    }

    if (index === tokenIndex) tokenPath = pathD;
  });

  layer.replaceChildren(frag);

  const token = graph.querySelector(':scope > .graph-token');
  if (token) {
    if (tokenPath) {
      token.style.display = '';
      token.style.offsetPath = `path("${tokenPath}")`;
      token.style.offsetDistance = '0%';
    } else {
      token.style.display = 'none';
    }
  }
}

function detachGraphs(root) {
  for (const graph of root.querySelectorAll('.os-graph')) {
    if (typeof graph.__cleanup === 'function') {
      graph.__cleanup();
      graph.__cleanup = null;
    }
  }
}

function wireGraphs(root) {
  for (const graph of root.querySelectorAll('.os-graph')) {
    if (typeof graph.__cleanup === 'function') graph.__cleanup();
    let frame = 0;
    const redrawSoon = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => drawGraph(graph));
    };
    const onResize = () => redrawSoon();
    drawGraph(graph);
    let observer = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(redrawSoon);
      observer.observe(graph);
    }
    window.addEventListener('resize', onResize);
    graph.__cleanup = () => {
      if (observer) observer.disconnect();
      window.removeEventListener('resize', onResize);
      cancelAnimationFrame(frame);
    };
  }
}

// ── steps ───────────────────────────────────────────────────────────────────

function buildSteps(spec) {
  const flow = el('div', { class: 'vflow' });
  const items = spec.items || [];
  items.forEach((item, index) => {
    const state = item.state || 'active';
    const tone = stateTone(state);
    const ic = item.icon || inferIcon(`${item.title} ${item.text}`, 'gear');
    flow.appendChild(el('div', {
      class: `vflow-card is-${state} tone-${tone}`,
      'data-morph-key': `flow-${index}`,
    },
      el('div', { class: 'vflow-top' },
        el('span', { class: 'vflow-no' }, String(index + 1).padStart(2, '0')),
        iconTile(ic, tone, 'is-md'),
        item.tag ? tag(item.tag, tone === 'neutral' ? 'neutral' : tone) : null,
      ),
      el('strong', { class: 'vflow-title' }, item.title),
      el('p', { class: 'vflow-text' }, item.text),
    ));
    if (index < items.length - 1) flow.appendChild(smallArrow('right'));
  });
  return el('div', { class: 'steps-viz' }, flow, caption(spec));
}

// ── kv: visual comparison cards ─────────────────────────────────────────────

function buildKv(spec) {
  const grid = el('div', { class: 'kvcards' });
  (spec.rows || []).forEach((row, index) => {
    const tone = row.tone || 'neutral';
    const ic = row.icon || inferIcon(`${row.k} ${row.v} ${row.note || ''}`, 'gear');
    grid.appendChild(el('div', {
      class: `kvcard tone-${tone}`,
      'data-morph-key': `kv-${index}`,
    },
      iconTile(ic, tone, 'is-lg'),
      el('div', { class: 'kvcard-main' },
        el('span', { class: 'kvcard-key' }, row.k),
        el('strong', { class: 'kvcard-val' }, row.v),
        row.note ? el('p', { class: 'kvcard-note' }, row.note) : null,
      ),
    ));
  });
  return el('div', { class: 'kv-viz' }, grid, caption(spec));
}

// ── layers: stacked architecture or side-by-side panels ─────────────────────

function hardwareArt(kind) {
  const shapes = [];
  const add = (tagName, attrs) => shapes.push(svg(tagName, attrs));
  if (kind === 'cpu') {
    add('rect', { x: 22, y: 5, width: 28, height: 28, rx: 4 });
    add('rect', { x: 27, y: 10, width: 8, height: 8, rx: 1.3, class: 'hw-core' });
    add('rect', { x: 37, y: 10, width: 8, height: 8, rx: 1.3, class: 'hw-core' });
    add('rect', { x: 27, y: 20, width: 8, height: 8, rx: 1.3, class: 'hw-core' });
    add('rect', { x: 37, y: 20, width: 8, height: 8, rx: 1.3, class: 'hw-core' });
    add('path', { d: 'M29 5V1.5M36 5V1.5M43 5V1.5M29 33v3.5M36 33v3.5M43 33v3.5M22 12h-4M22 19h-4M22 26h-4M50 12h4M50 19h4M50 26h4' });
  } else if (kind === 'ram') {
    add('rect', { x: 5, y: 7, width: 62, height: 13, rx: 2.2 });
    add('rect', { x: 5, y: 24, width: 62, height: 13, rx: 2.2 });
    add('rect', { x: 10, y: 10, width: 9, height: 7, rx: 1, class: 'hw-core' });
    add('rect', { x: 22, y: 10, width: 9, height: 7, rx: 1, class: 'hw-core' });
    add('rect', { x: 34, y: 10, width: 9, height: 7, rx: 1, class: 'hw-core' });
    add('rect', { x: 10, y: 27, width: 9, height: 7, rx: 1, class: 'hw-core' });
    add('rect', { x: 22, y: 27, width: 9, height: 7, rx: 1, class: 'hw-core' });
    add('rect', { x: 34, y: 27, width: 9, height: 7, rx: 1, class: 'hw-core' });
    add('path', { d: 'M12 37.5v4M20 37.5v4M28 37.5v4M36 37.5v4M44 37.5v4M52 37.5v4M60 37.5v4' });
  } else if (kind === 'disk') {
    add('circle', { cx: 36, cy: 21, r: 17 });
    add('circle', { cx: 36, cy: 21, r: 5 });
    add('path', { d: 'M36 9.5A11.5 11.5 0 0 1 46 14' });
    add('path', { d: 'M36 21 47 10' });
    add('circle', { cx: 47.4, cy: 9.6, r: 2, fill: 'currentColor', stroke: 'none' });
  } else if (kind === 'nic') {
    add('rect', { x: 11, y: 8, width: 50, height: 27, rx: 4 });
    add('rect', { x: 17, y: 15, width: 17, height: 12, rx: 2 });
    add('circle', { cx: 42, cy: 17, r: 1.6, fill: 'currentColor', stroke: 'none' });
    add('circle', { cx: 47, cy: 17, r: 1.6, fill: 'currentColor', stroke: 'none' });
    add('path', { d: 'M41 25h7M16 35v5M26 35v5M36 35v5M46 35v5M56 35v5' });
  } else if (kind === 'ssd') {
    add('rect', { x: 21, y: 4, width: 30, height: 35, rx: 4 });
    add('rect', { x: 26, y: 10, width: 20, height: 13, rx: 2, class: 'hw-core' });
    add('path', { d: 'M27 29h18M29 33h6' });
    add('path', { d: 'M27 39v3M33 39v3M39 39v3M45 39v3' });
  } else {
    add('rect', { x: 16, y: 10, width: 40, height: 26, rx: 4 });
    add('path', { d: 'M16 19h40M28 19v17' });
  }
  return el('span', { class: 'hw-art', 'aria-hidden': 'true' },
    svg('svg', { viewBox: '0 0 72 44', width: 72, height: 44, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.6, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, shapes),
  );
}

function hardwareCard(part) {
  const kind = part.art || (hasIcon(part.icon) ? part.icon : inferIcon(part.label, 'cpu'));
  const artKind = ['cpu', 'ram', 'disk', 'nic', 'ssd'].includes(kind) ? kind : 'box';
  return el('div', { class: 'hw-card' },
    hardwareArt(artKind),
    el('div', { class: 'hw-text' },
      el('strong', null, part.label),
      part.meta ? el('span', null, part.meta) : null,
    ),
  );
}

function busConnector(label, active = false, delayIndex = 0) {
  return el('div', { class: `bus-link${active ? ' is-active' : ''}`, style: { '--pulse-delay': `${delayIndex * 0.55}s` } },
    el('span', { class: 'bus-line', 'aria-hidden': 'true' }),
    el('span', { class: 'bus-pulse', 'aria-hidden': 'true' }),
    label ? el('span', { class: 'bus-label' }, label) : null,
  );
}

function buildLayerStack(spec) {
  const layers = spec.layers || [];
  const stack = el('div', { class: `layer-stack-viz${spec.pulse ? ' has-pulse' : ''}` });
  layers.forEach((layer, index) => {
    const role = layer.role || (index === 0 ? 'programs' : index === layers.length - 1 ? 'hardware' : 'kernel');
    const tone = layer.tone || 'neutral';
    let band;
    if (role === 'programs') {
      const cards = layer.items || (layer.tags || []).map((label) => ({ label }));
      band = el('div', { class: `layerband layer-programs${layer.active ? ' is-active' : ''} tone-${tone}` },
        el('div', { class: 'lb-head' },
          iconTile(layer.icon || 'program', tone, 'is-sm'),
          el('div', { class: 'lb-titles' },
            el('strong', null, layer.label),
            layer.detail ? el('span', null, layer.detail) : null,
          ),
          textTag(`${cards.length} programs`),
        ),
        el('div', { class: 'program-cards' },
          cards.map((it) => el('div', { class: 'program-card' },
            el('span', { class: 'program-glyph', 'aria-hidden': 'true' }, icon(hasIcon(it.icon) ? it.icon : inferIcon(it.label, 'program'), { size: 22 })),
            el('span', { class: 'program-name' }, it.label),
          )),
        ),
      );
    } else if (role === 'kernel') {
      const parts = layer.parts || (layer.tags || []).map((label) => ({ label }));
      band = el('div', { class: `layerband layer-kernel${layer.active === false ? '' : ' is-active'} tone-${tone === 'neutral' ? 'accent' : tone}` },
        el('div', { class: 'lb-head' },
          iconTile(layer.icon || 'kernel', 'accent', 'is-sm'),
          el('div', { class: 'lb-titles' },
            el('strong', null, layer.label),
            layer.detail ? el('span', null, layer.detail) : null,
          ),
          tag('privileged mode', 'accent'),
        ),
        el('div', { class: 'kernel-parts' },
          parts.map((part) => el('div', { class: 'kernel-tile' },
            icon(hasIcon(part.icon) ? part.icon : inferIcon(part.label, 'gear'), { size: 18 }),
            el('span', null, part.label),
          )),
        ),
      );
    } else if (role === 'hardware') {
      const parts = layer.parts || (layer.tags || []).map((label) => ({ label }));
      band = el('div', { class: `layerband layer-hardware${layer.active ? ' is-active' : ''} tone-${tone === 'accent' ? 'accent' : 'neutral'}` },
        el('div', { class: 'lb-head' },
          iconTile(layer.icon || 'cpu', 'neutral', 'is-sm'),
          el('div', { class: 'lb-titles' },
            el('strong', null, layer.label),
            layer.detail ? el('span', null, layer.detail) : null,
          ),
          textTag('shared hardware'),
        ),
        el('div', { class: 'hardware-grid' }, parts.map((part) => hardwareCard(part))),
      );
    } else {
      const items = layer.items || (layer.tags || []).map((label) => ({ label }));
      band = el('div', { class: `layerband tone-${tone}` },
        el('div', { class: 'lb-head' },
          iconTile(layer.icon || inferIcon(layer.label, 'layers'), tone, 'is-sm'),
          el('div', { class: 'lb-titles' }, el('strong', null, layer.label), layer.detail ? el('span', null, layer.detail) : null),
        ),
        el('div', { class: 'program-cards' },
          items.map((it) => el('div', { class: 'program-card' }, icon(hasIcon(it.icon) ? it.icon : inferIcon(it.label, 'box'), { size: 20 }), el('span', { class: 'program-name' }, it.label))),
        ),
      );
    }
    stack.appendChild(band);
    if (index < layers.length - 1) {
      const link = (spec.links || [])[index] || {};
      stack.appendChild(busConnector(link.label || '', link.active, index));
    }
  });
  return stack;
}

function archPanel(side, key) {
  const tone = side.tone || (key === 'left' ? 'accent' : 'good');
  const items = side.items || [];
  const flow = side.flow === true;
  return el('div', { class: `arch-panel tone-${tone}`, 'data-morph-key': `panel-${key}` },
    el('div', { class: 'arch-head' },
      iconTile(side.icon || inferIcon(`${side.title} ${side.kicker || ''}`, key === 'left' ? 'server' : 'container'), tone, 'is-sm'),
      el('div', { class: 'arch-title' },
        side.kicker ? el('span', { class: 'viz-kicker' }, side.kicker) : null,
        el('strong', null, side.title),
      ),
    ),
    el('div', { class: `arch-stack${flow ? ' has-flow' : ''}` },
      items.map((item, index) => el('div', {
        class: `arch-row tone-${item.tone || 'neutral'}`,
        'data-morph-key': `${key}-${index}`,
      },
        iconTile(hasIcon(item.icon) ? item.icon : inferIcon(`${item.label} ${item.detail || ''}`, 'box'), item.tone || 'neutral', 'is-sm'),
        el('div', { class: 'arch-row-text' },
          el('strong', null, item.label),
          item.detail ? el('span', null, item.detail) : null,
        ),
      )),
    ),
    side.foot ? el('div', { class: 'arch-foot' }, icon(side.footIcon && hasIcon(side.footIcon) ? side.footIcon : side.tone === 'good' ? 'check' : 'bolt', { size: 14 }), el('span', null, side.foot)) : null,
  );
}

function buildSplit(spec) {
  const split = spec.split;
  return el('div', { class: 'split-viz' },
    el('div', { class: 'split-panels' }, archPanel(split.left, 'left'), archPanel(split.right, 'right')),
    caption(spec),
  );
}

function buildLayers(spec) {
  if (spec.layers) return el('div', { class: 'layers-viz' }, buildLayerStack(spec), caption(spec));
  if (spec.split) return buildSplit(spec);
  return el('div', { class: 'layers-viz' }, caption(spec));
}

// ── path: flowchart with icons and wired arrows ─────────────────────────────

function flowArrowSvg() {
  return svg('svg', { viewBox: '0 0 22 12', width: 20, height: 12 },
    svg('path', { d: 'M1 6h19M16 1.5 20.5 6 16 10.5', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.6, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }),
  );
}

function buildPath(spec) {
  const nodes = spec.nodes || [];
  const count = nodes.length;
  const cols = count <= 5 ? count : count <= 6 ? 3 : 4;
  const ids = nodes.map((_, i) => `pn-${i}`);
  const edges = nodes.slice(1).map((_, i) => ({ from: ids[i], to: ids[i + 1] }));
  const activeIndex = nodes.findIndex((n) => n.state === 'active');
  let tokenIndex = -1;
  if (activeIndex >= 0) tokenIndex = activeIndex < count - 1 ? activeIndex : activeIndex - 1;

  const graph = el('div', {
    class: 'os-graph flow-graph',
    dataset: {
      graph: 'flow', route: 'ortho', edges: JSON.stringify(edges), tokenEdge: tokenIndex >= 0 ? String(tokenIndex) : '',
    },
    style: { '--flow-cols': String(cols) },
  },
    svg('svg', { class: 'graph-svg', 'aria-hidden': 'true' }),
    nodes.map((node, index) => {
      const state = node.state || 'pending';
      const tone = stateTone(state);
      const ic = hasIcon(node.icon) ? node.icon : (NODE_ICONS[String(node.label).toLowerCase()] || inferIcon(`${node.label} ${node.detail || ''}`, 'gear'));
      return el('div', {
        class: `graph-node flow-node is-${state} tone-${tone}`,
        dataset: { node: ids[index] },
        'data-morph-key': `path-${index}`,
      },
        el('div', { class: 'flow-node-top' },
          el('span', { class: 'flow-index' }, String(index + 1).padStart(2, '0')),
          node.badge ? tag(node.badge, tone) : null,
        ),
        iconTile(ic, tone, 'is-md'),
        el('strong', { class: 'flow-label' }, node.label),
        node.detail ? el('span', { class: 'flow-detail' }, node.detail) : null,
      );
    }),
    el('span', { class: 'graph-token', 'aria-hidden': 'true' }),
  );

  const callouts = spec.callouts && spec.callouts.length
    ? el('div', { class: 'viz-callouts' },
        spec.callouts.map((callout) => el('div', { class: 'viz-callout' },
          iconTile(inferIcon(`${callout.label} ${callout.text}`, 'bolt'), 'neutral', 'is-xs'),
          el('div', null, el('span', { class: 'viz-kicker' }, callout.label), el('p', null, callout.text)),
        )),
      )
    : null;

  return el('div', { class: 'path-viz' }, graph, callouts, caption(spec));
}

// ── states: state-machine graph (desktop) + compact flow (mobile) ───────────

const STATE_LAYOUTS = {
  4: { width: '42%', height: '280px', pos: [['0%', '0%'], ['52%', '0%'], ['0%', '61%'], ['52%', '61%']] },
  5: { width: '26%', height: '300px', pos: [['0%', '0%'], ['37%', '0%'], ['74%', '0%'], ['37%', '63%'], ['74%', '63%']] },
};

function stateIcon(node) {
  if (node.icon && hasIcon(node.icon)) return node.icon;
  const id = String(node.id || '').toLowerCase();
  if (id.includes('ready') || id.includes('queue')) return 'queue';
  if (id.includes('run')) return 'cpu';
  if (id.includes('block') || id.includes('wait')) return 'sleep';
  if (id.includes('terminat') || id.includes('reap')) return 'check';
  if (id.includes('zombie')) return 'process';
  if (id.includes('orphan')) return 'folder';
  if (id.includes('new')) return 'process';
  return 'process';
}

function buildStates(spec) {
  const nodes = spec.nodes || [];
  const transitions = spec.transitions || [];
  const layout = STATE_LAYOUTS[nodes.length] || STATE_LAYOUTS[5];
  const labelById = new Map(nodes.map((n) => [n.id, n.label]));
  const idByLabel = new Map(nodes.map((n) => [n.label, n.id]));
  const edges = transitions.map((tr) => ({
    from: idByLabel.get(tr.from) || tr.from,
    to: idByLabel.get(tr.to) || tr.to,
    label: tr.label,
    state: tr.state || 'normal',
  }));
  let tokenEdge = transitions.findIndex((tr) => tr.state === 'active');
  if (tokenEdge < 0) tokenEdge = -1;

  const graph = el('div', {
    class: `os-graph state-graph layout-${nodes.length}`,
    dataset: { graph: 'state', edges: JSON.stringify(edges), tokenEdge: String(tokenEdge) },
    style: { '--node-w': layout.width, height: layout.height },
  },
    svg('svg', { class: 'graph-svg', 'aria-hidden': 'true' }),
    nodes.map((node, index) => {
      const state = node.state || 'idle';
      const tone = stateTone(state);
      const pos = layout.pos[index] || ['0%', '0%'];
      return el('div', {
        class: `graph-node state-node is-${state}${state === 'active' ? ' is-on' : ''} tone-${tone}`,
        dataset: { node: node.id },
        style: { left: pos[0], top: pos[1] },
        'data-morph-key': `state-${node.id}`,
      },
        iconTile(stateIcon(node), tone, 'is-md'),
        el('div', { class: 'state-node-text' },
          el('span', { class: 'state-kicker' }, node.id),
          el('strong', null, node.label),
          node.detail ? el('span', { class: 'state-detail' }, node.detail) : null,
        ),
      );
    }),
    el('span', { class: 'graph-token', 'aria-hidden': 'true' }),
  );

  // Mobile fallback: vertical state flow with arrows for each node, then transition chips.
  const mobile = el('div', { class: 'g-mobile' },
    el('div', { class: 'g-mobile-nodes' },
      nodes.map((node, index) => [
        el('div', { class: `gm-node is-${node.state || 'idle'} tone-${stateTone(node.state)}` },
          iconTile(stateIcon(node), stateTone(node.state), 'is-sm'),
          el('div', null, el('strong', null, node.label), node.detail ? el('span', null, node.detail) : null),
        ),
        index < nodes.length - 1 ? el('span', { class: 'gm-arrow', 'aria-hidden': 'true' }, '↓') : null,
      ]),
    ),
    el('div', { class: 'gm-transitions' },
      transitions.map((tr) => el('span', { class: `gm-transition${tr.state === 'active' ? ' is-active' : ''}` },
        el('strong', null, `${labelById.get(tr.from) || tr.from} → ${labelById.get(tr.to) || tr.to}`),
        el('span', null, tr.label),
      )),
    ),
  );

  return el('div', { class: 'states-viz graph-switch' }, graph, mobile, caption(spec));
}

// ── addr: bit-field bar + translation map ───────────────────────────────────

function fieldHint(field) {
  const label = field.label.toLowerCase();
  const bits = field.bits;
  if (/offset/.test(label)) return bits >= 12 ? `${(2 ** bits) / 1024} KB offset` : `${2 ** bits} B offset`;
  if (/virtual page number|\bvpn\b|page number/.test(label)) return `${bits} bits → page number`;
  if (/directory/.test(label)) return `${bits} bits → top index`;
  if (/table index|second/.test(label)) return `${bits} bits → second index`;
  if (/index/.test(label)) return `${bits} bits → index`;
  return `${bits} bits`;
}

function buildAddr(spec) {
  const fields = spec.fields || [];
  const bar = el('div', { class: 'bitbar', role: 'presentation' },
    fields.map((field, index) => el('div', {
      class: `bitfield tone-${field.tone || 'neutral'}`,
      style: { flexGrow: field.bits, flexBasis: 0 },
      'data-morph-key': `bit-${index}`,
    },
      index === 0 ? el('span', { class: 'bit-end is-hi' }, String(spec.bits - 1)) : null,
      el('span', { class: 'bitfield-label' }, field.label),
      el('span', { class: 'bitfield-bits' }, `${field.bits} bits`),
      index === fields.length - 1 ? el('span', { class: 'bit-end is-lo' }, '0') : null,
    )),
  );
  const brackets = el('div', { class: 'bitbrackets' },
    fields.map((field) => el('div', { class: 'bitbracket', style: { flexGrow: field.bits, flexBasis: 0 } },
      el('span', { class: 'bitbracket-line', 'aria-hidden': 'true' }),
      el('span', { class: 'bitbracket-label' }, fieldHint(field)),
    )),
  );

  const chips = spec.example && spec.example.chips ? spec.example.chips : [];
  const chipIcons = { 'virtual address': 'cursor', 'pointer (va)': 'cursor', 'vpn': 'page', 'offset': 'split', 'pfn': 'frame', 'physical': 'ram', 'directory index': 'db', 'table index': 'page' };
  const map = chips.length
    ? el('div', { class: 'addr-map' },
        chips.map((chip, index) => [
          el('div', { class: `addr-node tone-${chip.tone || 'neutral'}`, 'data-morph-key': `chip-${index}` },
            icon(hasIcon(chip.icon) ? chip.icon : (chipIcons[String(chip.label).toLowerCase()] || inferIcon(`${chip.label} ${chip.value}`, 'cursor')), { size: 16 }),
            el('div', { class: 'addr-node-text' },
              el('span', { class: 'addr-node-label' }, chip.label),
              el('strong', { class: 'addr-node-value' }, chip.value),
            ),
          ),
          index < chips.length - 1 ? el('span', { class: 'addr-link', 'aria-hidden': 'true' }, flowArrowSvg()) : null,
        ]),
      )
    : null;

  return el('div', { class: 'addr-viz' },
    headline('page', `${spec.bits}-bit virtual address`, 'Bit-field split', 'accent'),
    el('div', { class: 'bitbar-wrap' }, bar, brackets),
    map,
    spec.example && spec.example.formula
      ? el('div', { class: 'viz-formula' }, icon('code', { size: 14 }), el('span', null, spec.example.formula))
      : null,
    caption(spec),
  );
}

// ── pagetable: TLB card, walk chain, PTE tiles ──────────────────────────────

function levelIcon(label) {
  const s = String(label).toLowerCase();
  if (s.includes('cr3')) return 'gear';
  if (s.includes('frame') || s.includes('pfn')) return 'frame';
  if (s.includes('tlb')) return 'tlb';
  if (s.includes('table') || s.includes('pml') || s.includes('pd') || s.includes('pt')) return 'db';
  return 'page';
}

function buildPagetable(spec) {
  const wrap = el('div', { class: 'pt-viz' });
  wrap.appendChild(headline('page', 'Page table walk', 'VPN → PFN + flags', 'accent'));

  if (spec.tlb) {
    const lookup = spec.tlb.lookup;
    const hit = lookup && lookup.result === 'hit';
    const tlbCard = el('div', { class: `tlb-card${hit ? ' is-hit' : ''}${lookup ? ' tone-' + (hit ? 'good' : 'bad') : ''}` },
      el('div', { class: 'tlb-head' },
        iconTile('tlb', hit ? 'good' : lookup ? 'bad' : 'accent', 'is-md'),
        el('div', { class: 'tlb-titles' },
          el('strong', null, 'TLB'),
          el('span', null, 'translation cache · VPN → PFN'),
        ),
        lookup ? el('div', { class: `tlb-lookup is-${lookup.result}` },
          el('span', null, `lookup VPN ${lookup.vpn}`),
          el('strong', null, lookup.result === 'hit' ? 'HIT' : 'MISS'),
          lookup.pfn ? el('span', null, `PFN ${lookup.pfn}`) : null,
        ) : null,
      ),
      el('div', { class: 'tlb-entries' },
        (spec.tlb.entries || []).map((entry) => el('div', {
          class: `tlb-entry${entry.state === 'hit' ? ' is-hit' : ''}`,
          'data-morph-key': `tlb-${entry.vpn}`,
        },
          icon(entry.state === 'hit' ? 'check' : 'page', { size: 12 }),
          el('span', { class: 'tlb-vpn' }, entry.vpn),
          el('span', { class: 'tlb-arrow', 'aria-hidden': 'true' }, '→'),
          el('span', { class: 'tlb-pfn' }, entry.pfn),
        )),
      ),
    );
    wrap.appendChild(tlbCard);
  }

  if (spec.levels && spec.levels.length) {
    const chain = el('div', { class: 'pt-chain' });
    spec.levels.forEach((level, index) => {
      const tone = level.state === 'good' || level.state === 'hit' ? 'good' : level.state === 'active' ? 'accent' : 'neutral';
      chain.appendChild(el('div', {
        class: `pt-level is-${level.state || 'normal'} tone-${tone}`,
        'data-morph-key': `level-${index}`,
      },
        el('div', { class: 'pt-level-top' },
          el('span', { class: 'pt-level-no' }, String(index + 1).padStart(2, '0')),
          icon(levelIcon(level.label), { size: 15 }),
        ),
        el('span', { class: 'pt-level-label' }, level.label),
        el('strong', { class: 'pt-level-value' }, level.value),
        level.note ? el('span', { class: 'pt-level-note' }, level.note) : null,
      ));
      if (index < spec.levels.length - 1) {
        chain.appendChild(el('span', { class: 'pt-arrow', 'aria-hidden': 'true' }, flowArrowSvg()));
      }
    });
    wrap.appendChild(chain);
  }

  if (spec.rows && spec.rows.length) {
    const grid = el('div', { class: 'pte-grid' });
    const labelByIdx = (row, index) => `pte-${index}`;
    spec.rows.forEach((row, index) => {
      const empty = row.state === 'empty';
      const tone = row.state === 'hit' ? 'good' : row.state === 'active' ? 'accent' : empty ? 'neutral' : 'neutral';
      grid.appendChild(el('div', {
        class: `pte-card is-${row.state || 'normal'} tone-${tone}`,
        'data-morph-key': `pte-${index}`,
      },
        el('div', { class: 'pte-side' },
          iconTile(empty ? 'alert' : 'page', tone, 'is-sm'),
          el('div', { class: 'pte-side-text' },
            el('span', { class: 'pte-kicker' }, 'VPN'),
            el('strong', null, row.vpn),
          ),
        ),
        el('span', { class: 'pte-arrow', 'aria-hidden': 'true' }, flowArrowSvg()),
        el('div', { class: 'pte-side' },
          iconTile(empty ? 'box' : 'frame', empty ? 'neutral' : tone, 'is-sm'),
          el('div', { class: 'pte-side-text' },
            el('span', { class: 'pte-kicker' }, 'PFN'),
            el('strong', null, empty ? 'not in RAM' : row.pfn),
          ),
        ),
        el('div', { class: 'pte-flags' }, (row.flags || []).map((flag) => textTag(flag))),
      ));
    });
    wrap.appendChild(grid);
  }

  if (spec.result) {
    const tone = spec.result.tone || 'neutral';
    wrap.appendChild(el('div', { class: `viz-result tone-${tone}` },
      icon(tone === 'good' ? 'check' : tone === 'bad' ? 'alert' : 'bolt', { size: 15 }),
      el('span', null, spec.result.text),
    ));
  }
  append(wrap, [caption(spec)]);
  return wrap;
}

// ── frames: physical memory racks ───────────────────────────────────────────

function frameSlots(frames, toneDefault = 'neutral') {
  return el('div', { class: 'mem-rack' },
    (frames || []).map((raw, index) => {
      const slot = raw && typeof raw === 'object' ? raw : { page: raw == null ? null : String(raw) };
      const empty = slot.page == null || slot.page === '';
      return el('div', {
        class: `mem-tile${empty ? ' is-empty' : ''}${slot.state ? ` is-${slot.state}` : ''}`,
        'data-morph-key': `tile-${index}`,
      },
        el('span', { class: 'mt-corner' }, `frame ${index}`),
        el('span', { class: 'mt-page' }, empty ? '—' : String(slot.page)),
        slot.badge ? el('span', { class: 'mt-badge' }, slot.badge) : null,
      );
    }),
  );
}

function buildFrames(spec) {
  const wrap = el('div', { class: 'frames-viz' });
  if (spec.groups && spec.groups.length) {
    const grid = el('div', { class: 'rack-groups' });
    spec.groups.forEach((group, index) => {
      const tone = group.tone || 'neutral';
      grid.appendChild(el('div', {
        class: `rack-card tone-${tone}`,
        'data-morph-key': `group-${index}`,
      },
        el('div', { class: 'rack-head' },
          iconTile(group.icon || 'ram', tone, 'is-sm'),
          el('strong', null, group.label),
          group.meta ? el('span', { class: 'rack-faults' }, group.meta) : null,
        ),
        frameSlots(group.frames),
        group.note ? el('p', { class: 'rack-note' }, group.note) : null,
      ));
    });
    wrap.appendChild(grid);
    append(wrap, [caption(spec)]);
    return wrap;
  }

  if (spec.access) {
    const hit = spec.access.result === 'hit';
    wrap.appendChild(el('div', { class: `access-strip ${hit ? 'is-hit' : 'is-miss'}` },
      el('span', { class: 'access-strip-icon', 'aria-hidden': 'true' }, icon(hit ? 'check' : 'bolt', { size: 16 })),
      el('span', { class: 'access-strip-kicker' }, 'access'),
      el('strong', { class: 'access-strip-page' }, `page ${spec.access.page}`),
      el('span', { class: 'access-verdict' }, hit ? 'HIT' : 'MISS'),
      spec.access.evicted ? el('span', { class: 'access-evicted' }, `evict page ${spec.access.evicted}`) : null,
    ));
  }

  const frames = spec.frames || [];
  const filled = frames.filter((f) => f && f.page != null && f.page !== '').length;
  wrap.appendChild(el('div', { class: 'rack-topline' },
    icon('ram', { size: 16 }),
    el('span', { class: 'rack-title' }, 'Physical memory'),
    el('span', { class: 'rack-count' }, `${filled} / ${frames.length} frames used`),
    spec.counters ? el('div', { class: 'rack-counters' },
      spec.counters.faults != null ? tag(`faults ${spec.counters.faults}`, 'bad', 'is-solid') : null,
      spec.counters.hits != null ? tag(`hits ${spec.counters.hits}`, 'good', 'is-solid') : null,
      spec.counters.accesses != null ? tag(`accesses ${spec.counters.accesses}`, 'neutral') : null,
    ) : null,
  ));
  wrap.appendChild(frameSlots(frames));
  if (spec.queue && spec.queue.length) {
    wrap.appendChild(el('div', { class: 'rack-queue' },
      el('span', { class: 'viz-kicker' }, 'order'),
      spec.queue.map((entry) => textTag(entry)),
    ));
  }
  append(wrap, [caption(spec)]);
  return wrap;
}

// ── memmap: vertical address-space map ──────────────────────────────────────

function memIcon(region) {
  if (hasIcon(region.icon)) return region.icon;
  const tone = region.tone || 'data';
  if (tone === 'code') return 'code';
  if (tone === 'data') return 'db';
  if (tone === 'heap') return 'heap';
  if (tone === 'mmap') return 'layers';
  if (tone === 'stack') return 'stack';
  if (tone === 'kernel') return 'kernel';
  return 'box';
}

function buildMemmap(spec) {
  const map = el('div', { class: 'addrspace' });
  const regions = spec.regions || [];
  regions.forEach((region, index) => {
    const tone = region.tone || 'data';
    const ic = memIcon(region);
    const address = region.addr || (region.grows === 'up' ? '↑' : region.grows === 'down' ? '↓' : '·');
    map.appendChild(el('div', {
      class: `as-region tone-${tone}${region.grows ? ` grows-${region.grows}` : ''}`,
      'data-morph-key': `region-${index}`,
    },
      el('span', { class: 'as-addr' }, address),
      el('div', { class: 'as-block' },
        el('span', { class: 'as-bar', 'aria-hidden': 'true' }),
        el('span', { class: 'as-glyph', 'aria-hidden': 'true' }, icon(ic, { size: 17 })),
        el('div', { class: 'as-text' },
          el('div', { class: 'as-title' },
            el('strong', null, region.label),
            region.tag ? el('span', { class: 'as-tag' }, region.tag) : null,
            region.grows ? el('span', { class: 'as-grow' }, region.grows === 'up' ? '↑ grows up' : '↓ grows down') : null,
          ),
          region.detail ? el('span', { class: 'as-detail' }, region.detail) : null,
        ),
      ),
    ));
  });
  return el('div', { class: 'memmap-viz' },
    headline('ram', 'Process address space', 'Virtual memory layout', 'accent', textTag('top = high addresses')),
    map,
    caption(spec),
  );
}

// ── freelist: contiguous heap strip ─────────────────────────────────────────

function heapState(state) {
  if (state === 'free') return { tone: 'neutral', icon: 'box' };
  if (state === 'new') return { tone: 'accent', icon: 'frame' };
  if (state === 'split') return { tone: 'warn', icon: 'split' };
  if (state === 'coalesced') return { tone: 'good', icon: 'merge' };
  return { tone: 'accent', icon: 'frame' };
}

function buildFreelist(spec) {
  const strip = el('div', { class: 'heap-strip' });
  (spec.blocks || []).forEach((block, index) => {
    const state = block.state || 'used';
    const { tone, icon: ic } = heapState(state);
    strip.appendChild(el('div', {
      class: `heap-block is-${state} tone-${tone}`,
      style: { flexGrow: Math.max(1, Math.min(6, (block.size || 32) / 24)) },
      'data-morph-key': `block-${index}`,
    },
      el('div', { class: 'hb-head' },
        el('span', { class: 'hb-addr' }, block.addr || ''),
        el('span', { class: 'hb-size' }, `${block.size} B`),
      ),
      el('div', { class: 'hb-body' },
        el('span', { class: 'hb-glyph', 'aria-hidden': 'true' }, icon(ic, { size: 16 })),
        el('strong', { class: 'hb-label' }, block.label || ''),
      ),
      block.header ? el('span', { class: 'hb-flags' }, block.header) : null,
    ));
  });
  const links = spec.links && spec.links.length
    ? el('div', { class: 'heap-links' },
        spec.links.map((link) => el('div', { class: 'heap-link' },
          icon('arrow', { size: 13 }),
          el('span', { class: 'heap-link-path' }, `${link.from} → ${link.to}`),
          link.label ? el('span', { class: 'heap-link-label' }, link.label) : null,
        )),
      )
    : null;
  return el('div', { class: 'heap-viz' },
    headline('heap', 'Heap strip', 'Blocks, headers & free-list links', 'accent'),
    strip,
    links,
    caption(spec),
  );
}

// ── interleave: thread lanes, trace and result ──────────────────────────────

function buildInterleave(spec) {
  const threads = spec.threads || [];
  const threadTone = (id) => {
    const found = threads.find((t) => t.id === id);
    return found && found.tone ? found.tone : 'a';
  };

  const lanes = el('div', { class: 'il-lanes' },
    threads.map((thread, index) => {
      const tone = thread.tone || (index === 0 ? 'a' : 'b');
      const chips = [];
      (thread.code || []).forEach((line, i) => {
        chips.push(el('span', { class: `il-opchip tone-${tone}`, title: line.detail || '' },
          icon(OP_ICONS[line.op] || 'code', { size: 12 }),
          el('span', null, line.op),
        ));
        if (i < thread.code.length - 1) chips.push(el('span', { class: 'il-oparrow', 'aria-hidden': 'true' }, '›'));
      });
      return el('div', { class: `il-lane tone-${tone}`, 'data-morph-key': `lane-${index}` },
        el('div', { class: 'il-lane-head' },
          iconTile('thread', tone === 'a' ? 'accent' : 'good', 'is-sm'),
          el('strong', null, thread.label),
        ),
        el('div', { class: 'il-opflow' }, chips),
      );
    }),
  );

  const traceParts = [];
  (spec.order || []).forEach((entry, index) => {
    const tone = threadTone(entry.thread);
    const state = entry.state || 'done';
    traceParts.push(el('div', {
      class: `il-step is-${state} tone-${tone === 'a' ? 'accent' : 'good'}`,
      'data-morph-key': `step-${index}`,
    },
      el('div', { class: 'il-step-top' },
        el('span', { class: `il-thread-dot tone-${tone}` }, entry.thread),
        el('span', { class: 'il-step-no' }, String(index + 1).padStart(2, '0')),
      ),
      el('strong', { class: 'il-step-op' }, entry.op),
      el('span', { class: 'il-effect' }, entry.effect),
    ));
    if (index < spec.order.length - 1) traceParts.push(el('span', { class: 'il-trace-arrow', 'aria-hidden': 'true' }, '→'));
  });
  const trace = el('div', { class: 'il-trace-wrap' },
    el('span', { class: 'viz-kicker' }, 'Observed interleaving'),
    el('div', { class: 'il-trace' }, traceParts),
  );

  const bottom = el('div', { class: 'il-result' });
  if (spec.memory) {
    const memTone = spec.memory.state === 'bad' ? 'bad' : spec.memory.state === 'good' ? 'good' : 'neutral';
    bottom.appendChild(el('div', { class: `il-memory tone-${memTone}` },
      iconTile('ram', memTone, 'is-sm'),
      el('div', { class: 'il-memory-text' },
        el('span', { class: 'viz-kicker' }, 'Memory'),
        el('span', { class: 'il-mem-label' }, spec.memory.label),
      ),
      el('strong', { class: 'il-mem-value' }, spec.memory.value),
    ));
  }
  if (spec.outcome) {
    const tone = spec.outcome.tone || 'neutral';
    bottom.appendChild(el('div', { class: `il-outcome tone-${tone}` },
      iconTile(tone === 'bad' ? 'alert' : tone === 'good' ? 'check' : 'bolt', tone, 'is-sm'),
      el('div', { class: 'il-outcome-text' },
        el('span', { class: 'viz-kicker' }, spec.outcome.label),
        el('p', null, spec.outcome.text),
      ),
    ));
  }

  return el('div', { class: 'il-viz' }, lanes, trace, bottom, caption(spec));
}

// ── lock: device, owner badge, wait queue ───────────────────────────────────

function buildLock(spec) {
  const spin = spec.mode === 'spin';
  const lockTone = spin ? 'warn' : 'accent';
  const held = spec.state !== 'free';
  const queue = spec.queue || [];

  const device = el('div', { class: `lock-device tone-${lockTone}${held ? ' is-held' : ' is-free'}` },
    el('div', { class: 'lock-device-glyph', 'aria-hidden': 'true' }, icon('lock', { size: 38, strokeWidth: 1.5 })),
    el('span', { class: 'viz-kicker' }, spin ? 'Spinlock' : 'Sleeping mutex'),
    el('strong', { class: 'lock-device-name' }, spec.name),
    el('div', { class: 'lock-device-tags' },
      tag(held ? 'held' : 'free', held ? lockTone : 'good', 'is-solid'),
      tag(spin ? 'busy-wait' : 'wait queue', lockTone),
    ),
  );

  const side = el('div', { class: 'lock-side' });
  if (spec.owner) {
    side.appendChild(el('div', { class: 'lock-owner-card' },
      el('span', { class: 'viz-kicker' }, 'Owner'),
      el('div', { class: 'thread-token' },
        iconTile('thread', 'accent', 'is-sm'),
        el('div', { class: 'thread-token-text' },
          el('strong', null, spec.owner.thread),
          spec.owner.detail ? el('span', null, spec.owner.detail) : null,
        ),
      ),
      el('span', { class: 'lock-owner-link', 'aria-hidden': 'true' }, 'holds →'),
    ));
  } else {
    side.appendChild(el('div', { class: 'lock-owner-card is-empty' },
      el('span', { class: 'viz-kicker' }, 'Owner'),
      el('span', { class: 'lock-empty' }, 'Nobody — the lock is free.'),
    ));
  }

  side.appendChild(el('div', { class: 'lock-queue' },
    el('div', { class: 'lock-queue-head' },
      el('span', { class: 'viz-kicker' }, 'Wait queue'),
      tag(queue.length ? `${queue.length} waiting` : 'empty', queue.length ? lockTone : 'neutral'),
    ),
    queue.length
      ? queue.map((waiter, index) => {
          const state = waiter.state || 'waiting';
          const tone = state === 'spinning' ? 'warn' : state === 'parked' ? 'accent' : 'good';
          return el('div', {
            class: `lock-waiter is-${state} tone-${tone}`,
            'data-morph-key': `wait-${index}`,
          },
            iconTile(state === 'spinning' ? 'spin' : state === 'parked' ? 'sleep' : 'clock', tone, 'is-sm'),
            el('div', { class: 'lock-waiter-text' },
              el('strong', null, waiter.thread),
              waiter.detail ? el('span', null, waiter.detail) : null,
            ),
            tag(state, tone),
          );
        })
      : [el('div', { class: 'lock-empty' }, 'Nobody is waiting.')],
  ));

  const action = spec.action
    ? el('div', { class: 'lock-action-card' },
        iconTile(spec.action.tone === 'bad' ? 'alert' : 'bolt', spec.action.tone || 'accent', 'is-sm'),
        el('span', { class: 'lock-action-thread' }, spec.action.thread),
        el('span', { class: 'lock-action-text' }, spec.action.text),
      )
    : null;

  return el('div', { class: `lock-viz is-${spec.mode || 'sleep'}` },
    el('div', { class: 'lock-main' }, device, side),
    action,
    caption(spec),
  );
}

// ── buffer: ring, pointers, conditions, actors ──────────────────────────────

function conditionIcon(name) {
  const n = String(name).toLowerCase();
  if (n.includes('mutex') || n.includes('lock')) return 'lock';
  if (n.includes('not_full') || n.includes('empty') || n.includes('space')) return 'semaphore';
  if (n.includes('not_empty') || n.includes('full')) return 'queue';
  return 'signal';
}

function buildBuffer(spec) {
  const capacity = spec.capacity || (spec.slots || []).length || 1;
  const slots = spec.slots || [];
  const counts = spec.counts || {};
  const head = spec.head;
  const tail = spec.tail;

  const headEl = el('div', { class: 'buf-head' },
    iconTile('queue', 'accent', 'is-md'),
    el('div', { class: 'buf-head-text' },
      el('span', { class: 'viz-kicker' }, 'Bounded buffer'),
      el('strong', null, `${counts.count ?? '—'} / ${capacity} slots full`),
    ),
    el('div', { class: 'buf-meta' },
      counts.in != null ? tag(`in ${counts.in}`, 'neutral') : null,
      counts.out != null ? tag(`out ${counts.out}`, 'neutral') : null,
      head != null ? tag(`head ${head}`, 'accent') : null,
      tail != null ? tag(`tail ${tail}`, 'accent') : null,
    ),
  );

  const pointers = el('div', { class: 'buf-pointers', style: { '--slots': String(capacity) } },
    slots.map((_, index) => el('div', { class: 'buf-pointer' },
      index === head ? el('span', { class: 'buf-ptr is-head' }, 'head ▼') : null,
      index === tail ? el('span', { class: 'buf-ptr is-tail' }, 'tail ▼') : null,
    )),
  );

  const ring = el('div', { class: 'buf-slots', style: { '--slots': String(capacity) } },
    slots.map((slot, index) => {
      const state = slot.state || 'empty';
      const tone = state === 'full' || state === 'new' ? 'accent' : state === 'consumed' ? 'neutral' : 'neutral';
      return el('div', {
        class: `buf-slot is-${state} tone-${tone}`,
        'data-morph-key': `slot-${index}`,
      },
        el('span', { class: 'buf-slot-pos' }, String(index)),
        el('span', { class: 'buf-slot-item' }, slot.item ? slot.item : '—'),
        el('span', { class: 'buf-slot-icon', 'aria-hidden': 'true' }, icon(slot.item ? 'box' : 'frame', { size: 13 })),
      );
    }),
  );

  const conditions = el('div', { class: 'buf-conditions' },
    (spec.conditions || []).map((cond, index) => {
      const state = cond.state || 'free';
      const tone = state === 'held' ? 'accent' : state === 'signaled' ? 'good' : state === 'waiting' ? 'warn' : 'neutral';
      return el('div', {
        class: `cond-tile is-${state} tone-${tone}`,
        'data-morph-key': `cond-${index}`,
      },
        el('div', { class: 'cond-tile-head' },
          iconTile(conditionIcon(cond.name), tone, 'is-sm'),
          el('strong', null, cond.name),
          tag(state, tone),
        ),
        cond.detail ? el('p', { class: 'cond-tile-detail' }, cond.detail) : null,
        cond.waiters && cond.waiters.length
          ? el('div', { class: 'cond-waiters' }, cond.waiters.map((w) => el('span', { class: 'cond-waiter' }, icon('thread', { size: 11 }), w)))
          : null,
      );
    }),
  );

  const actors = spec.actors && spec.actors.length
    ? el('div', { class: 'buf-actors' },
        spec.actors.map((actor, index) => {
          const state = actor.state || 'idle';
          const tone = state === 'active' ? 'accent' : state === 'signaled' ? 'good' : 'neutral';
          return el('div', {
            class: `buf-actor is-${state} tone-${tone}`,
            'data-morph-key': `actor-${index}`,
          },
            el('span', { class: 'actor-thread' }, icon('thread', { size: 12 }), actor.thread),
            el('span', { class: 'actor-action' }, actor.action),
            state !== 'idle' ? tag(state, tone) : null,
          );
        }),
      )
    : null;

  return el('div', { class: 'buf-viz' }, headEl, pointers, ring, conditions, actors, caption(spec));
}

// ── waitgraph: wait-for graph (desktop) + chain (mobile) ────────────────────

function waitGraphLayout(nodes, edges) {
  let seq = null;
  if (edges.length) {
    const order = [edges[0].from];
    let cursor = edges[0].from;
    let ok = true;
    for (const edge of edges) {
      if (edge.from !== cursor) { ok = false; break; }
      order.push(edge.to);
      cursor = edge.to;
    }
    if (ok) seq = order;
  }
  const closes = Boolean(seq && seq.length > 2 && seq[0] === seq[seq.length - 1]);
  const ids = new Set(nodes.map((n) => n.id));
  const chain = seq ? seq.filter((id, i) => i === 0 || id !== seq[0] || i === seq.length - 1) : [];

  if (closes) {
    const ring = seq.slice(0, -1).filter((id) => ids.has(id));
    const quad = [['2%', '4%'], ['62%', '4%'], ['62%', '58%'], ['2%', '58%']];
    const positions = new Map();
    ring.forEach((id, i) => positions.set(id, quad[i % quad.length]));
    const rest = nodes.filter((n) => !positions.has(n.id));
    rest.forEach((n, i) => positions.set(n.id, [['2%', '4%'], ['62%', '4%'], ['62%', '58%'], ['2%', '58%']][(ring.length + i) % 4]));
    return { closes, positions, width: '34%', height: '300px', mobileOrder: seq ? seq.slice(0, -1) : nodes.map((n) => n.id) };
  }
  if (seq) {
    const unique = seq.filter((id, i) => i === 0 || id !== seq[0]);
    const step = unique.length > 1 ? (100 - 19) / (unique.length - 1) : 0;
    const positions = new Map();
    unique.forEach((id, i) => positions.set(id, [`${(i * step).toFixed(1)}%`, '12px']));
    nodes.forEach((n, i) => { if (!positions.has(n.id)) positions.set(n.id, [`${Math.min(80, i * 20)}%`, '12px']); });
    return { closes: false, positions, width: '19%', height: '150px', mobileOrder: unique };
  }
  const positions = new Map();
  nodes.forEach((n, i) => positions.set(n.id, [`${(i % 4) * 26}%`, `${Math.floor(i / 4) * 52}%`]));
  return { closes: false, positions, width: '22%', height: '260px', mobileOrder: nodes.map((n) => n.id) };
}

function buildWaitgraph(spec) {
  const nodes = spec.nodes || [];
  const edges = spec.edges || [];
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const layout = waitGraphLayout(nodes, edges);
  const wireEdges = edges.map((edge) => ({
    from: edge.from, to: edge.to, label: edge.label || '',
    state: layout.closes ? 'cycle' : edge.state || 'normal',
  }));
  const tokenEdge = layout.closes ? 0 : -1;

  const graph = el('div', {
    class: `os-graph wait-graph ${layout.closes ? 'is-cycle' : 'is-chain'}`,
    dataset: { graph: 'wait', edges: JSON.stringify(wireEdges), tokenEdge: tokenEdge >= 0 ? String(tokenEdge) : '' },
    style: { '--node-w': layout.width, height: layout.height },
  },
    svg('svg', { class: 'graph-svg', 'aria-hidden': 'true' }),
    nodes.map((node) => {
      const pos = layout.positions.get(node.id) || ['0%', '0%'];
      const isResource = node.type === 'resource';
      const state = node.state || 'normal';
      const tone = isResource ? 'warn' : state === 'waiting' ? 'bad' : state === 'active' ? 'accent' : 'accent';
      return el('div', {
        class: `graph-node wait-node type-${node.type || 'thread'} is-${state} tone-${tone}${layout.closes && node.state === 'waiting' ? ' is-waiting-cycle' : ''}`,
        dataset: { node: node.id },
        style: { left: pos[0], top: pos[1] },
        'data-morph-key': `wg-${node.id}`,
      },
        iconTile(isResource ? 'lock' : 'thread', tone, 'is-sm'),
        el('div', { class: 'wait-node-text' },
          el('span', { class: 'wait-kind' }, isResource ? 'resource' : 'thread'),
          el('strong', null, node.label),
          node.detail ? el('span', { class: 'wait-detail' }, node.detail) : null,
        ),
      );
    }),
    el('span', { class: 'graph-token', 'aria-hidden': 'true' }),
  );

  // Mobile vertical chain with edge labels.
  const mobileParts = [];
  layout.mobileOrder.forEach((id, index) => {
    const node = byId.get(id);
    if (!node) return;
    const tone = node.type === 'resource' ? 'warn' : node.state === 'waiting' ? 'bad' : 'accent';
    mobileParts.push(el('div', { class: `gm-node is-${node.state || 'normal'} tone-${tone}` },
      iconTile(node.type === 'resource' ? 'lock' : 'thread', tone, 'is-sm'),
      el('div', null, el('strong', null, node.label), node.detail ? el('span', null, node.detail) : null),
    ));
    const edge = edges.find((e) => e.from === id && e.to === layout.mobileOrder[(index + 1) % layout.mobileOrder.length]);
    if (edge) {
      mobileParts.push(el('div', { class: 'gm-edge' },
        el('span', { class: 'gm-edge-arrow', 'aria-hidden': 'true' }, '↓'),
        el('span', { class: 'gm-edge-label' }, edge.label || ''),
      ));
    }
  });
  if (layout.closes && edges.length) {
    const closing = edges[edges.length - 1];
    const first = byId.get(edges[0].from);
    mobileParts.push(el('div', { class: 'gm-cycle-close' },
      icon('alert', { size: 14 }),
      el('span', null, `${closing.label || 'waits for'} → back to ${first ? first.label : closing.to} · cycle closes`),
    ));
  }
  const mobile = el('div', { class: 'g-mobile' }, el('div', { class: 'gm-chain' }, mobileParts));

  const verdict = spec.verdict
    ? el('div', { class: `verdict-card tone-${spec.verdict.tone || 'neutral'}` },
        iconTile(spec.verdict.tone === 'bad' ? 'alert' : 'check', spec.verdict.tone || 'neutral', 'is-sm'),
        el('div', null,
          el('span', { class: 'viz-kicker' }, spec.verdict.title),
          el('p', null, spec.verdict.text),
        ),
      )
    : null;

  return el('div', { class: `wg-viz graph-switch${layout.closes ? ' has-cycle' : ''}` }, graph, mobile, verdict, caption(spec));
}

// ── fsblocks: disk layout bands + optional flow ─────────────────────────────

function fsGroupIcon(group) {
  if (hasIcon(group.icon)) return group.icon;
  const label = `${group.label} ${group.note || ''}`.toLowerCase();
  if (label.includes('journal') || label.includes('log')) return 'journal';
  if (label.includes('bitmap')) return 'frame';
  if (label.includes('inode table')) return 'db';
  if (label.includes('inode')) return 'file';
  if (label.includes('superblock')) return 'gear';
  if (label.includes('data block') || label.includes('data blocks')) return 'disk';
  if (label.includes('lowerdir') || label.includes('image layer')) return 'layers';
  if (label.includes('upperdir') || label.includes('writable')) return 'editor';
  if (label.includes('merged')) return 'folder';
  if (label.includes('home')) return 'folder';
  return 'db';
}

function buildFsblocks(spec) {
  const wrap = el('div', { class: 'fs-viz' });
  if (spec.flow && spec.flow.length) {
    const parts = [];
    spec.flow.forEach((step, index) => {
      parts.push(el('div', { class: 'fs-flow-step' },
        el('span', { class: 'fs-flow-no' }, String(index + 1).padStart(2, '0')),
        icon(hasIcon(step.icon) ? step.icon : index === 0 ? 'journal' : index === spec.flow.length - 1 ? 'check' : 'arrow', { size: 15 }),
        el('span', null, step.label || step),
      ));
      if (index < spec.flow.length - 1) parts.push(el('span', { class: 'fs-flow-arrow', 'aria-hidden': 'true' }, flowArrowSvg()));
    });
    wrap.appendChild(el('div', { class: 'fs-flow' }, parts));
  }
  (spec.groups || []).forEach((group, groupIndex) => {
    const label = `${group.label} ${group.note || ''}`.toLowerCase();
    const tone = group.tone || (label.includes('journal') ? 'warn' : label.includes('home') ? 'neutral' : label.includes('writable') ? 'warn' : label.includes('merged') ? 'good' : 'accent');
    wrap.appendChild(el('div', {
      class: `fs-band tone-${tone}`,
      'data-morph-key': `fs-group-${groupIndex}`,
    },
      el('div', { class: 'fs-band-head' },
        iconTile(fsGroupIcon(group), tone, 'is-sm'),
        el('strong', { class: 'fs-band-label' }, group.label),
        group.note ? el('span', { class: 'fs-band-note' }, group.note) : null,
      ),
      el('div', { class: 'fs-cells' },
        (group.blocks || []).map((block, blockIndex) => el('div', {
          class: `fs-cell is-${block.state || 'used'}`,
          'data-morph-key': `fs-block-${groupIndex}-${blockIndex}`,
        },
          el('span', { class: 'fs-cell-label' }, block.label),
          block.detail ? el('span', { class: 'fs-cell-detail' }, block.detail) : null,
        )),
      ),
    ));
  });
  append(wrap, [caption(spec)]);
  return wrap;
}

// ── timeline: polished Gantt chart ──────────────────────────────────────────

function buildTimeline(spec) {
  const lanes = spec.lanes || [];
  const ticks = spec.ticks || [];
  const max = Math.max(1, spec.max || ticks[ticks.length - 1] || 1);
  const pct = (value) => `${(value / max) * 100}%`;
  const markers = spec.markers || [];

  const grid = (perLane = false) => ticks.map((tick) => el('span', { class: 'tl2-gridline', style: { left: pct(tick) }, 'aria-hidden': 'true' }));
  const axis = el('div', { class: 'tl2-row tl2-axis' },
    el('span', { class: 'tl2-lane-label' }, 'time →'),
    el('div', { class: 'tl2-track' },
      grid().slice(1, -1),
      ticks.map((tick, index) => el('span', {
        class: `tl2-tick${index === 0 ? ' is-first' : ''}${index === ticks.length - 1 ? ' is-last' : ''}`,
        style: { left: pct(tick) },
      }, String(tick))),
    ),
  );

  const rows = lanes.map((lane, laneIndex) => el('div', {
    class: 'tl2-row', 'data-morph-key': `lane-${laneIndex}`,
  },
    el('span', { class: 'tl2-lane-label' }, lane.label),
    el('div', { class: 'tl2-track' },
      grid(),
      markers.map((marker) => el('span', { class: 'tl2-marker', style: { left: pct(marker.at) }, 'aria-hidden': 'true' })),
      (lane.segments || []).map((seg, segIndex) => {
        const ratio = (seg.end - seg.start) / max;
        return el('span', {
          class: `tl2-seg tone-${seg.tone || 'accent'}`,
          style: { left: pct(seg.start), width: pct(seg.end - seg.start) },
          title: `${lane.label}: ${seg.label || 'running'} (${seg.start}–${seg.end})`,
          'data-morph-key': `seg-${segIndex}`,
        }, seg.label && ratio >= 0.055 ? el('span', { class: 'tl2-seg-label' }, seg.label) : null);
      }),
    ),
  ));

  return el('div', { class: 'timeline-viz' },
    el('div', { class: 'tl2' }, axis, rows),
    markers.length
      ? el('div', { class: 'tl2-markers' },
          markers.map((marker) => el('span', { class: 'tl2-marker-note' },
            el('span', { class: 'tl2-marker-at' }, `t=${marker.at}`),
            el('span', null, marker.label),
          )),
        )
      : null,
    caption(spec),
  );
}

// ── annotation: code window + notes ─────────────────────────────────────────

function buildAnnotation(spec) {
  const win = el('div', { class: 'code-window' },
    el('div', { class: 'cw-titlebar' },
      iconTile('code', 'accent', 'is-xs'),
      el('span', { class: 'cw-title' }, spec.title || 'pseudo-code'),
      textTag('read top → bottom'),
    ),
    el('div', { class: 'cw-body' },
      (spec.lines || []).map((line, index) => el('div', {
        class: `cw-line is-${line.state || 'normal'}`,
        'data-morph-key': `line-${index}`,
      },
        el('span', { class: 'cw-no', 'aria-hidden': 'true' }, String(index + 1).padStart(2, '0')),
        el('code', null, line.text || ' '),
        line.note ? el('span', { class: 'cw-note' }, line.note) : null,
      )),
    ),
  );

  const notes = spec.annotations && spec.annotations.length
    ? el('div', { class: 'note-cards' },
        spec.annotations.map((note) => el('div', { class: 'note-card' },
          iconTile(inferIcon(`${note.label} ${note.text}`, 'bolt'), 'neutral', 'is-xs'),
          el('div', null, el('span', { class: 'viz-kicker' }, note.label), el('p', null, note.text)),
        )),
      )
    : null;

  return el('div', { class: 'annotation-viz' }, win, notes, caption(spec));
}

// ── cost: labeled bar chart rows ────────────────────────────────────────────

function buildCost(spec) {
  const rows = (spec.items || []).map((item, index) => {
    const pct = Math.max(3, Math.min(100, Number(item.pct) || 0));
    const tone = item.tone || 'accent';
    const ic = item.icon || inferIcon(`${item.label} ${item.note || ''}`, 'bolt');
    return el('div', {
      class: `cost-row tone-${tone}`,
      'data-morph-key': `cost-${index}`,
    },
      iconTile(ic, tone, 'is-sm'),
      el('div', { class: 'cost-main' },
        el('div', { class: 'cost-head' },
          el('strong', { class: 'cost-label' }, item.label),
          el('span', { class: 'cost-value' }, item.value),
        ),
        el('div', { class: 'cost-track' },
          el('span', { class: 'cost-bar', style: { width: `${pct}%` } }),
          [25, 50, 75].map((mark) => el('span', { class: 'cost-tick', style: { left: `${mark}%` }, 'aria-hidden': 'true' })),
        ),
        item.note ? el('p', { class: 'cost-note' }, item.note) : null,
      ),
    );
  });
  return el('div', { class: 'cost-viz' }, el('div', { class: 'cost-rows' }, rows), caption(spec));
}

// ── Registry, morph, public API ─────────────────────────────────────────────

const BUILDERS = {
  steps: buildSteps,
  kv: buildKv,
  layers: buildLayers,
  path: buildPath,
  annotation: buildAnnotation,
  cost: buildCost,
  states: buildStates,
  timeline: buildTimeline,
  addr: buildAddr,
  pagetable: buildPagetable,
  frames: buildFrames,
  memmap: buildMemmap,
  freelist: buildFreelist,
  interleave: buildInterleave,
  lock: buildLock,
  buffer: buildBuffer,
  waitgraph: buildWaitgraph,
  fsblocks: buildFsblocks,
};

function buildTree(spec) {
  const builder = BUILDERS[spec.kind];
  if (!builder) return null;
  const root = builder(spec);
  root.classList.add('view', `view-${spec.kind}`);
  root.setAttribute('data-view', spec.kind);
  return root;
}

function keyOf(node) {
  return node && node.nodeType === 1 ? node.getAttribute('data-morph-key') : null;
}

function syncAttrs(from, to) {
  for (const attr of Array.from(from.attributes)) {
    if (!to.hasAttribute(attr.name)) from.removeAttribute(attr.name);
  }
  for (const attr of Array.from(to.attributes)) {
    if (from.getAttribute(attr.name) !== attr.value) from.setAttribute(attr.name, attr.value);
  }
}

function morph(oldNode, newNode) {
  if (!oldNode || !newNode) return newNode;
  if (oldNode.nodeType !== newNode.nodeType || oldNode.nodeName !== newNode.nodeName) {
    oldNode.replaceWith(newNode);
    return newNode;
  }
  if (oldNode.nodeType === 3) {
    if (oldNode.nodeValue !== newNode.nodeValue) oldNode.nodeValue = newNode.nodeValue;
    return oldNode;
  }
  if (oldNode.nodeType !== 1) return oldNode;
  syncAttrs(oldNode, newNode);

  const oldKids = Array.from(oldNode.childNodes);
  const newKids = Array.from(newNode.childNodes);
  const oldByKey = new Map();
  for (const kid of oldKids) {
    const key = keyOf(kid);
    if (key) oldByKey.set(key, kid);
  }
  const used = new Set();
  const placed = [];

  newKids.forEach((want, index) => {
    const key = keyOf(want);
    let match = null;
    if (key && oldByKey.has(key) && !used.has(oldByKey.get(key))) {
      match = morph(oldByKey.get(key), want);
    } else if (!key) {
      const candidate = oldKids[index];
      if (candidate && !used.has(candidate) && !keyOf(candidate)) match = morph(candidate, want);
    }
    if (!match) match = want;
    used.add(match);
    placed.push(match);
  });

  placed.forEach((node, index) => {
    const current = oldNode.childNodes[index] || null;
    if (current !== node) oldNode.insertBefore(node, current);
  });
  for (const kid of oldKids) {
    if (!used.has(kid) && kid.parentNode === oldNode) oldNode.removeChild(kid);
  }
  return oldNode;
}

/**
 * Render a view spec into `target`, diffing against the previous render when it
 * has the same kind. Unknown kinds render nothing and log an error.
 */
export function renderView(target, spec) {
  if (!spec || !spec.kind || !BUILDERS[spec.kind]) {
    console.error(`[views] unknown view kind: ${spec && spec.kind}`);
    detachGraphs(target);
    target.replaceChildren();
    return null;
  }
  detachGraphs(target);
  const next = buildTree(spec);
  const current = target.firstElementChild;
  let root;
  if (current && current.getAttribute('data-view') === spec.kind) {
    root = morph(current, next);
  } else {
    target.replaceChildren(next);
    root = next;
  }
  wireGraphs(root);
  return root;
}

/** Short accessible summary for a view spec (used as part of the stage label). */
export function viewAria(spec) {
  if (!spec || !spec.kind) return 'No visualization for this step.';
  const label = spec.kind === 'waitgraph' && spec.verdict ? `${spec.verdict.title}. ` : '';
  const cap = spec.caption ? `${spec.caption}` : '';
  const title = spec.title ? `${spec.title}. ` : '';
  return `${title}${label}${cap}`.trim() || `${spec.kind} diagram.`;
}
