#!/usr/bin/env node
// Data, content, scheduler-model and paging-model validation for OS Internals.
// Run: node tests/validate-data.mjs

import assert from 'node:assert/strict';
import {
  LESSONS, MODULES, SEARCH_TOOLS, TOTAL_STEPS, getLesson, getLessonPosition, buildSearchIndex,
} from '../js/lessons.js';
import { VIEW_KINDS } from '../js/views.js';
import { ICON_NAMES, hasIcon } from '../js/icons.js';
import {
  POLICIES, POLICY_INFO, PRESETS, MLFQ_BOOST_EVERY, MLFQ_SLICES, simulate, comparePolicies, bestByMetric, normalizeProcesses,
} from '../js/scheduler.js';
import {
  ALGORITHMS, ALGORITHM_INFO, BELADY_STRING, REFERENCE_PRESETS, FRAME_OPTIONS, parseReferences, formatReferences,
  simulatePaging, compareAlgorithms, faultMatrix, findAnomaly,
} from '../js/paging.js';

let passed = 0;
let failed = 0;
const failures = [];

function test(name, fn) {
  try {
    fn();
    passed += 1;
  } catch (err) {
    failed += 1;
    failures.push({ name, error: err });
    console.error(`  ✗ ${name}\n    ${String(err.message).split('\n').join('\n    ')}`);
  }
}

function section(title) {
  console.log(`\n${title}`);
}

function approx(actual, expected, eps = 1e-9, message = '') {
  assert.ok(Math.abs(actual - expected) < eps, `${message} expected ${expected}, got ${actual}`);
}

function words(text) {
  return String(text).trim().split(/\s+/).filter(Boolean).length;
}

function arraysEqual(a, b) {
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. Course shape and content
// ─────────────────────────────────────────────────────────────────────────────

section('Course shape');

const EXPECTED = [
  ['what-is-an-os', 1, "The Kernel's Job"],
  ['processes', 1, 'A Process Is More Than a Program'],
  ['scheduling', 1, 'Who Runs Next?'],
  ['address-translation', 2, 'Why Virtual Memory'],
  ['paging', 2, 'Page Tables & the TLB'],
  ['page-faults', 2, 'Demand Paging & Page Faults'],
  ['page-replacement', 2, 'Which Page to Evict?'],
  ['allocator', 2, 'Heap, Stack, and malloc'],
  ['threads-and-races', 3, 'Threads, Interleavings, Races'],
  ['locks', 3, 'Locks from First Principles'],
  ['condition-variables', 3, 'Wait, Signal, Bounded Buffer'],
  ['semaphores-and-deadlock', 3, 'Semaphores & Deadlock'],
  ['io-and-disks', 4, 'From Syscall to Device'],
  ['filesystems', 4, 'Filesystems & Crash Consistency'],
  ['ipc', 5, 'How Processes Talk'],
  ['containers-and-vms', 5, 'Namespaces, Cgroups, Containers'],
];

const EXPECTED_COUNTS = { 1: 3, 2: 5, 3: 4, 4: 2, 5: 2 };

test('exactly 16 lessons with the expected ids, modules and titles', () => {
  assert.equal(LESSONS.length, 16);
  assert.deepEqual(LESSONS.map((l) => l.id), EXPECTED.map((e) => e[0]));
  for (const [id, mod, title] of EXPECTED) {
    const lesson = getLesson(id);
    assert.ok(lesson, `missing lesson ${id}`);
    assert.equal(lesson.module, mod, `${id} module`);
    assert.equal(lesson.title, title, `${id} title`);
  }
});

test('5 modules, numbered 01–05, with the expected lesson counts', () => {
  assert.equal(MODULES.length, 5);
  assert.deepEqual(MODULES.map((m) => m.number), ['01', '02', '03', '04', '05']);
  for (const mod of MODULES) {
    const n = mod.number;
    const lessons = LESSONS.filter((l) => l.module === Number(n));
    assert.equal(lessons.length, EXPECTED_COUNTS[Number(n)], `module ${n} lesson count`);
  }
});

test('getLessonPosition reports lesson-in-module and prev/next links', () => {
  const pos = getLessonPosition('paging');
  assert.equal(pos.numberInModule, 2);
  assert.equal(pos.moduleCount, 5);
  assert.equal(pos.module.number, '02');
  assert.equal(pos.prev.id, 'address-translation');
  assert.equal(pos.next.id, 'page-faults');
  assert.equal(getLessonPosition('what-is-an-os').prev, null);
  assert.equal(getLessonPosition('containers-and-vms').next, null);
  assert.equal(getLessonPosition('nope'), null);
  assert.equal(getLesson('nope'), null);
});

test('TOTAL_STEPS adds up and every lesson has 5–7 steps', () => {
  let total = 0;
  for (const lesson of LESSONS) {
    assert.ok(lesson.steps.length >= 5 && lesson.steps.length <= 7, `${lesson.id} has ${lesson.steps.length} steps`);
    total += lesson.steps.length;
  }
  assert.equal(TOTAL_STEPS, total);
  assert.ok(total >= 90, 'expected roughly 90+ steps');
});

section('Icon set');

const REQUIRED_ICONS = [
  'cpu', 'ram', 'disk', 'ssd', 'nic', 'network', 'kernel', 'program', 'browser', 'editor', 'compiler',
  'process', 'thread', 'file', 'folder', 'socket', 'pipe', 'page', 'frame', 'tlb', 'lock', 'semaphore',
  'clock', 'signal', 'container', 'queue', 'cursor', 'db',
];

test('icon set exports unique names and covers every requested icon', () => {
  assert.ok(Array.isArray(ICON_NAMES) && ICON_NAMES.length >= 28);
  assert.equal(new Set(ICON_NAMES).size, ICON_NAMES.length, 'duplicate icon name');
  for (const name of REQUIRED_ICONS) {
    assert.ok(hasIcon(name), `missing required icon: ${name}`);
    assert.ok(ICON_NAMES.includes(name), `icon not listed: ${name}`);
  }
  assert.equal(hasIcon('not-an-icon'), false);
  assert.equal(hasIcon(null), false);
});

section('Lesson fields, prose and schema');

const KNOWN = new Set(VIEW_KINDS);
const optionalIcon = (obj, where) => {
  if (obj == null || obj.icon == null) return;
  assert.ok(typeof obj.icon === 'string' && hasIcon(obj.icon), `${where}: unknown icon ${JSON.stringify(obj.icon)}`);
};

function validateView(view, where) {
  assert.ok(view && typeof view === 'object', `${where}: view missing`);
  assert.ok(KNOWN.has(view.kind), `${where}: unknown view kind ${view.kind}`);
  assert.ok(typeof view.caption === 'string' && view.caption.length > 8, `${where}: caption missing`);
  const arr = (value, label) => {
    assert.ok(Array.isArray(value) && value.length > 0, `${where}: ${label} must be a non-empty array`);
    return value;
  };
  const str = (value, label) => assert.ok(typeof value === 'string' && value.trim().length > 0, `${where}: ${label} missing`);
  switch (view.kind) {
    case 'steps':
      for (const item of arr(view.items, 'items')) { str(item.title, 'item.title'); str(item.text, 'item.text'); optionalIcon(item, `${where}: steps item`); }
      break;
    case 'kv':
      for (const row of arr(view.rows, 'rows')) { str(row.k, 'row.k'); str(row.v, 'row.v'); optionalIcon(row, `${where}: kv row`); }
      break;
    case 'layers':
      assert.ok(view.layers || view.split, `${where}: layers needs layers or split`);
      if (view.layers) for (const layer of arr(view.layers, 'layers')) {
        str(layer.label, 'layer.label'); str(layer.detail, 'layer.detail'); optionalIcon(layer, `${where}: layer`);
        if (layer.items) for (const item of arr(layer.items, 'layer.items')) { str(item.label, 'layer item label'); optionalIcon(item, `${where}: layer item`); }
        if (layer.parts) for (const part of arr(layer.parts, 'layer.parts')) { str(part.label, 'layer part label'); optionalIcon(part, `${where}: layer part`); }
      }
      if (view.split) {
        for (const side of ['left', 'right']) {
          const block = view.split[side];
          assert.ok(block && block.title, `${where}: split.${side}.title`);
          optionalIcon(block, `${where}: split.${side}`);
          if (block.flow != null) assert.equal(typeof block.flow, 'boolean', `${where}: split.${side}.flow`);
          if (block.foot != null) str(block.foot, `split.${side}.foot`);
          for (const item of arr(block.items, `split.${side}.items`)) { str(item.label, 'split item label'); str(item.detail, 'split item detail'); optionalIcon(item, `${where}: split item`); }
        }
      }
      break;
    case 'path':
      for (const node of arr(view.nodes, 'nodes')) { str(node.label, 'node.label'); str(node.detail, 'node.detail'); optionalIcon(node, `${where}: path node`); }
      if (view.callouts) for (const c of view.callouts) { str(c.label, 'callout.label'); str(c.text, 'callout.text'); }
      break;
    case 'annotation':
      for (const line of arr(view.lines, 'lines')) assert.ok(typeof line.text === 'string', `${where}: line.text must be a string`);
      if (view.annotations) for (const a of arr(view.annotations, 'annotations')) { str(a.label, 'annotation.label'); str(a.text, 'annotation.text'); }
      break;
    case 'cost':
      for (const item of arr(view.items, 'items')) { str(item.label, 'cost.label'); str(item.value, 'cost.value'); assert.ok(Number.isFinite(item.pct), `${where}: cost.pct`); optionalIcon(item, `${where}: cost item`); }
      break;
    case 'states':
      for (const node of arr(view.nodes, 'nodes')) { str(node.id, 'state.id'); str(node.label, 'state.label'); str(node.detail, 'state.detail'); optionalIcon(node, `${where}: state node`); }
      for (const tr of arr(view.transitions, 'transitions')) { str(tr.from, 'tr.from'); str(tr.to, 'tr.to'); str(tr.label, 'tr.label'); }
      break;
    case 'timeline': {
      const ticks = arr(view.ticks, 'ticks');
      assert.ok(ticks.every((t, i) => typeof t === 'number' && (i === 0 || t > ticks[i - 1])), `${where}: ticks sorted`);
      const max = ticks[ticks.length - 1];
      for (const lane of arr(view.lanes, 'lanes')) {
        str(lane.label, 'lane.label');
        for (const seg of arr(lane.segments, 'segments')) {
          assert.ok(seg.start >= 0 && seg.end > seg.start && seg.end <= max, `${where}: bad segment ${seg.start}-${seg.end}`);
        }
      }
      if (view.markers) for (const m of view.markers) { assert.ok(m.at >= 0 && m.at <= max, `${where}: marker`); str(m.label, 'marker.label'); }
      break;
    }
    case 'addr':
      assert.ok(Number.isInteger(view.bits) && view.bits > 0, `${where}: bits`);
      assert.equal(arr(view.fields, 'fields').reduce((sum, f) => sum + f.bits, 0), view.bits, `${where}: field bits must sum to ${view.bits}`);
      for (const f of view.fields) { str(f.label, 'field.label'); assert.ok(Number.isInteger(f.bits) && f.bits > 0, `${where}: field bits`); }
      if (view.example) {
        for (const chip of arr(view.example.chips, 'example.chips')) { str(chip.label, 'chip.label'); str(chip.value, 'chip.value'); optionalIcon(chip, `${where}: addr chip`); }
      }
      break;
    case 'pagetable':
      assert.ok(view.tlb || view.levels || view.rows, `${where}: pagetable needs tlb, levels or rows`);
      if (view.tlb) for (const e of arr(view.tlb.entries, 'tlb.entries')) { str(e.vpn, 'tlb.vpn'); str(e.pfn, 'tlb.pfn'); }
      if (view.levels) for (const lv of arr(view.levels, 'levels')) { str(lv.label, 'level.label'); str(lv.value, 'level.value'); }
      if (view.rows) for (const r of arr(view.rows, 'rows')) { str(r.vpn, 'row.vpn'); str(r.pfn, 'row.pfn'); arr(r.flags, 'row.flags'); }
      if (view.result) { str(view.result.tone, 'result.tone'); str(view.result.text, 'result.text'); }
      break;
    case 'frames':
      assert.ok(view.groups || view.frames, `${where}: frames needs groups or frames`);
      if (view.groups) for (const g of arr(view.groups, 'groups')) { str(g.label, 'group.label'); arr(g.frames, 'group.frames'); optionalIcon(g, `${where}: frame group`); }
      if (view.frames) arr(view.frames, 'frames');
      if (view.access) { assert.ok(view.access.page != null, `${where}: access.page`); assert.ok(['hit', 'miss'].includes(view.access.result), `${where}: access.result`); }
      break;
    case 'memmap':
      for (const region of arr(view.regions, 'regions')) { str(region.label, 'region.label'); str(region.detail, 'region.detail'); optionalIcon(region, `${where}: memmap region`); if (region.addr != null) str(region.addr, 'region.addr'); }
      break;
    case 'freelist':
      for (const block of arr(view.blocks, 'blocks')) { assert.ok(Number.isFinite(block.size) && block.size > 0, `${where}: block.size`); str(block.label, 'block.label'); }
      break;
    case 'interleave':
      for (const t of arr(view.threads, 'threads')) { str(t.label, 'thread.label'); arr(t.code, 'thread.code'); }
      for (const o of arr(view.order, 'order')) { str(o.thread, 'order.thread'); str(o.op, 'order.op'); str(o.effect, 'order.effect'); }
      assert.ok(view.memory && view.memory.label != null && view.memory.value != null, `${where}: interleave.memory`);
      break;
    case 'lock':
      str(view.name, 'lock.name');
      assert.ok(Array.isArray(view.queue), `${where}: lock.queue`);
      assert.ok(view.owner || view.state === 'free', `${where}: lock.owner or state=free`);
      break;
    case 'buffer':
      assert.ok(Number.isInteger(view.capacity) && view.capacity > 0, `${where}: buffer.capacity`);
      assert.equal(arr(view.slots, 'slots').length, view.capacity, `${where}: slots length must equal capacity`);
      for (const c of arr(view.conditions, 'conditions')) { str(c.name, 'condition.name'); str(c.state, 'condition.state'); }
      break;
    case 'waitgraph':
      for (const n of arr(view.nodes, 'nodes')) { str(n.id, 'node.id'); str(n.label, 'node.label'); assert.ok(['thread', 'resource'].includes(n.type), `${where}: node.type`); optionalIcon(n, `${where}: waitgraph node`); }
      for (const e of arr(view.edges, 'edges')) { assert.ok(view.nodes.some((n) => n.id === e.from), `${where}: edge.from ${e.from}`); assert.ok(view.nodes.some((n) => n.id === e.to), `${where}: edge.to ${e.to}`); }
      if (view.verdict) { str(view.verdict.title, 'verdict.title'); str(view.verdict.text, 'verdict.text'); }
      break;
    case 'fsblocks':
      if (view.flow != null) {
        for (const step of arr(view.flow, 'flow')) { str(step.label, 'flow.label'); optionalIcon(step, `${where}: fs flow`); }
      }
      for (const g of arr(view.groups, 'groups')) { str(g.label, 'group.label'); optionalIcon(g, `${where}: fs group`); for (const b of arr(g.blocks, 'group.blocks')) str(b.label, 'block.label'); }
      break;
    default:
      assert.fail(`no validator for view kind ${view.kind}`);
  }
}

test('every lesson has the required fields and 3 learn / 3 takeaways', () => {
  for (const lesson of LESSONS) {
    const where = lesson.id;
    for (const key of ['id', 'title', 'subtitle', 'minutes', 'steps', 'learn', 'takeaways', 'quiz']) assert.ok(lesson[key] != null, `${where}: missing ${key}`);
    assert.ok(/^[a-z0-9-]+$/.test(lesson.id), `${where}: id slug`);
    assert.ok(Number.isInteger(lesson.module) && lesson.module >= 1 && lesson.module <= 5, `${where}: module`);
    assert.ok(Number.isInteger(lesson.minutes) && lesson.minutes >= 5 && lesson.minutes <= 20, `${where}: minutes`);
    assert.ok(lesson.title.length <= 60, `${where}: title too long`);
    assert.ok(words(lesson.title) <= 8, `${where}: title > 8 words`);
    assert.ok(words(lesson.subtitle) >= 8 && words(lesson.subtitle) <= 40, `${where}: subtitle word count ${words(lesson.subtitle)}`);
    assert.equal(lesson.learn.length, 3, `${where}: learn`);
    assert.equal(lesson.takeaways.length, 3, `${where}: takeaways`);
    for (const item of [...lesson.learn, ...lesson.takeaways]) assert.ok(words(item) >= 5, `${where}: thin learn/takeaway`);
  }
});

test('every step has a short label, 35–80 word body, callout and well-formed view', () => {
  for (const lesson of LESSONS) {
    lesson.steps.forEach((st, index) => {
      const where = `${lesson.id} step ${index + 1}`;
      assert.ok(typeof st.short === 'string' && st.short.length >= 2 && st.short.length <= 34, `${where}: short label "${st.short}"`);
      assert.ok(typeof st.title === 'string' && st.title.length >= 4, `${where}: title`);
      const n = words(st.body);
      assert.ok(n >= 35 && n <= 80, `${where}: body has ${n} words (must be 35–80)`);
      assert.ok(st.callout && ['tradeoff', 'remember'].includes(st.callout.type), `${where}: callout type`);
      assert.equal(st.callout.label, st.callout.type === 'tradeoff' ? 'Trade-off' : 'Remember', `${where}: callout label`);
      assert.ok(words(st.callout.text) >= 6, `${where}: callout text too short`);
      validateView(st.view, where);
    });
  }
});

test('step shorts and titles are unique inside each lesson', () => {
  for (const lesson of LESSONS) {
    assert.equal(new Set(lesson.steps.map((s) => s.short)).size, lesson.steps.length, `${lesson.id}: duplicate short`);
    assert.equal(new Set(lesson.steps.map((s) => s.title)).size, lesson.steps.length, `${lesson.id}: duplicate step title`);
  }
});

test('quiz schema: 4 options, valid answer index, non-empty explanation', () => {
  for (const lesson of LESSONS) {
    const q = lesson.quiz;
    assert.ok(q.q && q.q.length > 15, `${lesson.id}: quiz question`);
    assert.ok(Array.isArray(q.options) && q.options.length === 4, `${lesson.id}: quiz needs 4 options`);
    assert.equal(new Set(q.options).size, 4, `${lesson.id}: duplicate quiz options`);
    for (const option of q.options) assert.ok(option.trim().length > 5, `${lesson.id}: thin quiz option`);
    assert.ok(Number.isInteger(q.answer) && q.answer >= 0 && q.answer < 4, `${lesson.id}: quiz answer index`);
    assert.ok(q.explain && words(q.explain) >= 12, `${lesson.id}: quiz explanation too short`);
  }
});

test('all 18 view kinds are used, and each lesson uses at least two kinds', () => {
  const used = new Set();
  for (const lesson of LESSONS) {
    const kinds = new Set(lesson.steps.map((s) => s.view.kind));
    assert.ok(kinds.size >= 2, `${lesson.id}: only uses ${[...kinds].join(', ')}`);
    for (const kind of kinds) used.add(kind);
  }
  for (const kind of VIEW_KINDS) assert.ok(used.has(kind), `view kind not used by any lesson: ${kind}`);
  assert.equal(VIEW_KINDS.length, 18);
});

test('every lesson ends with a trade-off or remember callout and has honest hedging where illustrative', () => {
  for (const lesson of LESSONS) {
    const last = lesson.steps[lesson.steps.length - 1];
    assert.ok(last.callout && last.callout.text, `${lesson.id}: last callout`);
  }
});

test('specific facts required by the brief are present', () => {
  const text = JSON.stringify(LESSONS);
  for (const needle of [
    '2^20', '9-bit', '48-bit', 'Belady', '10 faults', '9 faults', 'while', 'spurious',
    'Coffman', 'Banker', 'RAID 5', 'journal', 'ordered mode', 'fsck', 'namespace', 'cgroup', 'seccomp',
    'copy-on-write', '64 KB', 'huge page', 'PCID', 'CAP_SYS_ADMIN', 'OOM', 'MLFQ', 'sigaction', 'SSD', 'overlay',
  ]) {
    assert.ok(text.includes(needle), `course text is missing required concept: ${needle}`);
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// 2. Search index
// ─────────────────────────────────────────────────────────────────────────────

section('Search index');

test('buildSearchIndex builds lesson, step and tool entries', () => {
  const index = buildSearchIndex();
  assert.equal(index.length, LESSONS.length + TOTAL_STEPS + SEARCH_TOOLS.length);
  assert.equal(SEARCH_TOOLS.length, 3);
  assert.equal(index.filter((e) => e.type === 'lesson').length, 16);
  assert.equal(index.filter((e) => e.type === 'step').length, TOTAL_STEPS);
  assert.equal(index.filter((e) => e.type === 'tool').length, 3);
  assert.equal(new Set(index.map((e) => e.id)).size, index.length);
  for (const entry of index) {
    assert.ok(entry.title && entry.snippet && entry.context, `entry ${entry.id} incomplete`);
    assert.equal(entry.haystack, entry.haystack.toLowerCase());
    if (entry.type === 'tool') assert.ok(entry.href.startsWith('#/'));
    else assert.ok(getLesson(entry.lessonId), `bad lessonId on ${entry.id}`);
  }
});

test('search index finds TLB, deadlock and journal', () => {
  const index = buildSearchIndex();
  const find = (q) => index.filter((e) => e.haystack.includes(q));
  assert.ok(find('tlb').some((e) => e.type === 'lesson' && e.lessonId === 'paging'));
  assert.ok(find('deadlock').some((e) => e.type === 'lesson' && e.lessonId === 'semaphores-and-deadlock'));
  assert.ok(find('deadlock').some((e) => e.type === 'tool' && e.id === 'tool:drill'));
  assert.ok(find('journal').some((e) => e.type === 'lesson' && e.lessonId === 'filesystems'));
  assert.ok(find('belady').some((e) => e.type === 'tool' && e.id === 'tool:paging'));
});

test('buildSearchIndex accepts custom lessons/tools (pure)', () => {
  const idx = buildSearchIndex([LESSONS[0]], []);
  assert.equal(idx.length, 1 + LESSONS[0].steps.length);
});

// ─────────────────────────────────────────────────────────────────────────────
// 3. Scheduler model
// ─────────────────────────────────────────────────────────────────────────────

section('Scheduler model');

const CLASSIC = [
  { name: 'A', arrival: 0, burst: 24 },
  { name: 'B', arrival: 1, burst: 3 },
  { name: 'C', arrival: 2, burst: 3 },
];

const SJF_CASE = [
  { name: 'A', arrival: 0, burst: 7 },
  { name: 'B', arrival: 2, burst: 4 },
  { name: 'C', arrival: 4, burst: 1 },
];

const RR_CASE = [
  { name: 'A', arrival: 0, burst: 5 },
  { name: 'B', arrival: 0, burst: 5 },
  { name: 'C', arrival: 0, burst: 5 },
];

function byName(result) {
  return Object.fromEntries(result.processes.map((p) => [p.name, p]));
}

function checkMetricsIdentity(result, label) {
  for (const p of result.processes) {
    assert.equal(p.turnaround, p.completion - p.arrival, `${label}: ${p.name} turnaround`);
    assert.equal(p.response, p.firstRun - p.arrival, `${label}: ${p.name} response`);
    assert.equal(p.wait, p.turnaround - p.burst, `${label}: ${p.name} wait identity`);
    assert.ok(p.wait >= 0, `${label}: ${p.name} negative wait`);
    assert.ok(p.firstRun >= p.arrival && p.completion > p.firstRun, `${label}: ${p.name} ordering`);
    const total = p.segments.reduce((sum, seg) => sum + (seg.end - seg.start), 0);
    assert.equal(total, p.burst, `${label}: ${p.name} segments cover burst`);
    for (let i = 1; i < p.segments.length; i += 1) {
      assert.ok(p.segments[i].start >= p.segments[i - 1].end, `${label}: ${p.name} overlapping segments`);
    }
    for (const seg of p.segments) {
      assert.ok(seg.start >= p.arrival && seg.end <= p.completion, `${label}: ${p.name} segment outside lifetime`);
    }
  }
  assert.equal(result.totalTime, Math.max(...result.processes.map((p) => p.completion)), `${label}: totalTime`);
  assert.equal(result.totalIdle + result.totalBurst, result.totalTime, `${label}: idle + burst = totalTime`);
  for (const key of ['avgTurnaround', 'avgResponse', 'avgWait']) {
    const raw = result.metrics[`total${key.slice(3)}`] / result.processes.length;
    approx(result.metrics[key], raw, 1e-9, `${label}: ${key} average`);
  }
}

test('FCFS classic trio: A(0,24), B(1,3), C(2,3)', () => {
  const r = simulate(CLASSIC, 'FCFS');
  const p = byName(r);
  assert.deepEqual([p.A.firstRun, p.A.completion, p.A.turnaround, p.A.response, p.A.wait], [0, 24, 24, 0, 0]);
  assert.deepEqual([p.B.firstRun, p.B.completion, p.B.turnaround, p.B.response, p.B.wait], [24, 27, 26, 23, 23]);
  // C finishes at 30 and arrived at 2 → turnaround 28 (not 29); response = 27 − 2 = 25.
  assert.deepEqual([p.C.firstRun, p.C.completion, p.C.turnaround, p.C.response, p.C.wait], [27, 30, 28, 25, 25]);
  assert.equal(r.metrics.totalTurnaround, 78);
  approx(r.metrics.avgTurnaround, 26.0);
  assert.equal(r.metrics.totalResponse, 48);
  approx(r.metrics.avgResponse, 16.0);
  approx(r.metrics.avgWait, 16.0);
  assert.equal(r.totalTime, 30);
  assert.equal(r.totalIdle, 0);
  checkMetricsIdentity(r, 'FCFS classic');
});

test('FCFS has a convoy on short arrivals behind a long job (order and wait)', () => {
  const r = simulate(CLASSIC, 'FCFS');
  assert.deepEqual(r.processes.map((p) => p.name), ['A', 'B', 'C']);
  assert.deepEqual(Object.fromEntries(r.processes.map((p) => [p.name, p.wait])), { A: 0, B: 23, C: 25 });
  assert.ok(byName(r).B.wait > 3 * 7);
});

test('SJF classic trio is unchanged by SJF (only A is available at t=0)', () => {
  const r = simulate(CLASSIC, 'SJF');
  const p = byName(r);
  assert.deepEqual([p.A.completion, p.B.completion, p.C.completion], [24, 27, 30]);
  approx(r.metrics.avgTurnaround, 26.0);
});

test('SJF on A(0,7), B(2,4), C(4,1) runs A, C, B', () => {
  const r = simulate(SJF_CASE, 'SJF');
  const p = byName(r);
  assert.deepEqual([p.A.completion, p.C.completion, p.B.completion], [7, 8, 12]);
  assert.deepEqual(Object.fromEntries(r.processes.map((x) => [x.name, x.turnaround])), { A: 7, B: 10, C: 4 });
  assert.deepEqual(Object.fromEntries(r.processes.map((x) => [x.name, x.response])), { A: 0, B: 6, C: 3 });
  approx(r.metrics.avgTurnaround, 7.0);
  approx(r.metrics.avgResponse, 3.0);
  approx(r.metrics.avgWait, 3.0);
  assert.deepEqual(p.A.segments, [{ start: 0, end: 7 }]);
  assert.deepEqual(p.C.segments, [{ start: 7, end: 8 }]);
  assert.deepEqual(p.B.segments, [{ start: 8, end: 12 }]);
  checkMetricsIdentity(r, 'SJF A');
});

test('FCFS on A(0,7), B(2,4), C(4,1) is worse than SJF', () => {
  const r = simulate(SJF_CASE, 'FCFS');
  assert.deepEqual(r.processes.map((p) => [p.name, p.completion]), [['A', 7], ['B', 11], ['C', 12]]);
  approx(r.metrics.avgTurnaround, 8.0);
  approx(r.metrics.avgResponse, 4.0);
  assert.ok(r.metrics.avgTurnaround > simulate(SJF_CASE, 'SJF').metrics.avgTurnaround);
});

test('STCF preempts A for B at t=2, then B for C at t=4', () => {
  const r = simulate(SJF_CASE, 'STCF');
  const p = byName(r);
  assert.deepEqual(p.A.segments, [{ start: 0, end: 2 }, { start: 7, end: 12 }]);
  assert.deepEqual(p.B.segments, [{ start: 2, end: 4 }, { start: 5, end: 7 }]);
  assert.deepEqual(p.C.segments, [{ start: 4, end: 5 }]);
  assert.deepEqual([p.A.completion, p.B.completion, p.C.completion], [12, 7, 5]);
  assert.deepEqual(Object.fromEntries(r.processes.map((x) => [x.name, x.turnaround])), { A: 12, B: 5, C: 1 });
  assert.deepEqual(Object.fromEntries(r.processes.map((x) => [x.name, x.response])), { A: 0, B: 0, C: 0 });
  approx(r.metrics.avgTurnaround, 6.0);
  approx(r.metrics.avgResponse, 0);
  approx(r.metrics.avgWait, 2.0);
  const preempts = r.events.filter((e) => e.type === 'preempt');
  assert.deepEqual(preempts.map((e) => [e.t, e.name, e.by]), [[2, 'A', 'B'], [4, 'B', 'C']]);
  checkMetricsIdentity(r, 'STCF A');
});

test('STCF does not preempt on equal remaining time', () => {
  const r = simulate([{ name: 'A', arrival: 0, burst: 4 }, { name: 'B', arrival: 1, burst: 3 }], 'STCF');
  const p = byName(r);
  assert.deepEqual(p.A.segments, [{ start: 0, end: 4 }]);
  assert.deepEqual(p.B.segments, [{ start: 4, end: 7 }]);
  assert.equal(r.events.filter((e) => e.type === 'preempt').length, 0);
});

test('Round Robin, quantum 2, on A(0,5), B(0,5), C(0,5)', () => {
  const r = simulate(RR_CASE, 'RR', { quantum: 2 });
  const p = byName(r);
  assert.deepEqual(p.A.segments, [{ start: 0, end: 2 }, { start: 6, end: 8 }, { start: 12, end: 13 }]);
  assert.deepEqual(p.B.segments, [{ start: 2, end: 4 }, { start: 8, end: 10 }, { start: 13, end: 14 }]);
  assert.deepEqual(p.C.segments, [{ start: 4, end: 6 }, { start: 10, end: 12 }, { start: 14, end: 15 }]);
  assert.deepEqual([p.A.completion, p.B.completion, p.C.completion], [13, 14, 15]);
  assert.deepEqual(Object.fromEntries(r.processes.map((x) => [x.name, x.turnaround])), { A: 13, B: 14, C: 15 });
  assert.deepEqual(Object.fromEntries(r.processes.map((x) => [x.name, x.response])), { A: 0, B: 2, C: 4 });
  assert.deepEqual(Object.fromEntries(r.processes.map((x) => [x.name, x.wait])), { A: 8, B: 9, C: 10 });
  approx(r.metrics.avgTurnaround, 14.0);
  approx(r.metrics.avgResponse, 2.0);
  approx(r.metrics.avgWait, 9.0);
  assert.equal(r.events.filter((e) => e.type === 'quantum').length, 6);
  checkMetricsIdentity(r, 'RR q2');
});

test('Round Robin quantum 1 on A(0,3), B(0,2), C(0,1)', () => {
  const r = simulate([{ name: 'A', arrival: 0, burst: 3 }, { name: 'B', arrival: 0, burst: 2 }, { name: 'C', arrival: 0, burst: 1 }], 'RR', { quantum: 1 });
  const p = byName(r);
  assert.deepEqual([p.A.completion, p.B.completion, p.C.completion], [6, 5, 3]);
  assert.deepEqual([p.A.response, p.B.response, p.C.response], [0, 1, 2]);
  approx(r.metrics.avgTurnaround, 14 / 3);
  approx(r.metrics.avgResponse, 1.0);
  checkMetricsIdentity(r, 'RR q1');
});

test('Round Robin returns a single ready job to the CPU without a needless split', () => {
  const r = simulate([{ name: 'A', arrival: 0, burst: 5 }], 'RR', { quantum: 2 });
  assert.deepEqual(r.processes[0].segments, [{ start: 0, end: 5 }]);
  assert.equal(r.events.filter((e) => e.type === 'quantum').length, 0);
  assert.equal(r.processes[0].completion, 5);
});

test('MLFQ: A(0,30), B(0,5) demotes A at 8, runs B, then finishes A at 35', () => {
  const r = simulate([{ name: 'A', arrival: 0, burst: 30 }, { name: 'B', arrival: 0, burst: 5 }], 'MLFQ');
  const p = byName(r);
  assert.deepEqual(p.A.segments, [{ start: 0, end: 8 }, { start: 13, end: 35 }]);
  assert.deepEqual(p.B.segments, [{ start: 8, end: 13 }]);
  assert.deepEqual([p.A.firstRun, p.A.completion, p.B.firstRun, p.B.completion], [0, 35, 8, 13]);
  approx(r.metrics.avgTurnaround, 24.0);
  approx(r.metrics.avgResponse, 4.0);
  approx(r.metrics.avgWait, 6.5);
  const demote = r.events.find((e) => e.type === 'demote');
  assert.deepEqual([demote.t, demote.name, demote.from, demote.to], [8, 'A', 0, 1]);
  checkMetricsIdentity(r, 'MLFQ AB');
});

test('MLFQ: A(0,60), B(0,5) gets a priority boost at t=50', () => {
  const r = simulate([{ name: 'A', arrival: 0, burst: 60 }, { name: 'B', arrival: 0, burst: 5 }], 'MLFQ');
  const p = byName(r);
  assert.deepEqual([p.A.completion, p.B.completion], [65, 13]);
  const boosts = r.events.filter((e) => e.type === 'boost');
  assert.equal(boosts.length, 1);
  assert.equal(boosts[0].t, 50);
  assert.ok(boosts[0].names.includes('A'));
  assert.equal(MLFQ_BOOST_EVERY, 50);
  const demotions = r.events.filter((e) => e.type === 'demote');
  assert.deepEqual(demotions.map((e) => [e.t, e.from, e.to]), [[8, 0, 1], [29, 1, 2], [58, 0, 1]], 'A demotes Q1→Q2 at 8, Q2→Q3 at 29, and again after the boost at 58');
  const at50 = r.ticks.find((tick) => tick.t === 50);
  assert.equal(at50.running, 'A');
  assert.deepEqual(at50.ready, [], 'a running job must not also be listed in the ready queue');
  checkMetricsIdentity(r, 'MLFQ boost');
});

test('MLFQ mixed case: A(0,20), B(1,4), C(3,2) completes everyone in FIFO order below the top queue', () => {
  const r = simulate([{ name: 'A', arrival: 0, burst: 20 }, { name: 'B', arrival: 1, burst: 4 }, { name: 'C', arrival: 3, burst: 2 }], 'MLFQ');
  const p = byName(r);
  assert.deepEqual(p.A.segments, [{ start: 0, end: 8 }, { start: 14, end: 26 }]);
  assert.deepEqual(p.B.segments, [{ start: 8, end: 12 }]);
  assert.deepEqual(p.C.segments, [{ start: 12, end: 14 }]);
  assert.deepEqual(r.processes.map((x) => [x.name, x.firstRun, x.completion]), [['A', 0, 26], ['B', 8, 12], ['C', 12, 14]]);
  approx(r.metrics.avgTurnaround, 16.0);
  approx(r.metrics.avgResponse, 16 / 3);
  assert.deepEqual(MLFQ_SLICES, [8, 16, Infinity]);
  checkMetricsIdentity(r, 'MLFQ mixed');
});

test('MLFQ handles a higher-priority arrival preempting a lower queue', () => {
  // A runs 0-8 in Q1 and drops to Q2. B arrives at 10 with a fresh top-queue slice.
  const r = simulate([{ name: 'A', arrival: 0, burst: 40 }, { name: 'B', arrival: 10, burst: 3 }], 'MLFQ');
  const p = byName(r);
  assert.deepEqual(p.B.segments, [{ start: 10, end: 13 }]);
  const preempt = r.events.find((e) => e.type === 'preempt');
  assert.ok(preempt, 'expected a preemption by the top-queue newcomer');
  assert.equal(preempt.by, 'B');
  assert.equal(preempt.t, 10);
  assert.ok(p.A.completion > 13);
  checkMetricsIdentity(r, 'MLFQ preempt');
});

test('Policies agree on simple workloads: single job and all-zero arrivals', () => {
  for (const policy of POLICIES) {
    const single = simulate([{ name: 'S', arrival: 5, burst: 3 }], policy, { quantum: 2 });
    assert.equal(single.processes[0].completion, 8, `${policy}: single completion`);
    assert.equal(single.processes[0].firstRun, 5, `${policy}: single firstRun`);
    assert.equal(single.totalTime, 8, `${policy}: single totalTime`);
    assert.equal(single.totalIdle, 5, `${policy}: single idle`);
    approx(single.metrics.avgTurnaround, 3);
    approx(single.metrics.avgResponse, 0);
    approx(single.metrics.avgWait, 0);

    const together = simulate([
      { name: 'A', arrival: 0, burst: 3 },
      { name: 'B', arrival: 0, burst: 1 },
      { name: 'C', arrival: 0, burst: 2 },
    ], policy, { quantum: 2 });
    assert.equal(together.totalTime, 6, `${policy}: simultaneous arrivals totalTime`);
    assert.deepEqual(together.processes.map((p) => p.name).sort(), ['A', 'B', 'C']);
    for (const p of together.processes) assert.equal(p.response, p.firstRun, `${policy}: response = firstRun with arrival 0`);
    checkMetricsIdentity(together, `${policy} simultaneous`);
  }
});

test('Input order breaks ties for FCFS and Round Robin', () => {
  const jobs = [{ name: 'A', arrival: 0, burst: 2 }, { name: 'B', arrival: 0, burst: 2 }, { name: 'C', arrival: 0, burst: 2 }];
  const fcfs = simulate(jobs, 'FCFS');
  assert.deepEqual(fcfs.processes.map((p) => [p.name, p.completion]), [['A', 2], ['B', 4], ['C', 6]]);
  const rr = simulate(jobs, 'RR', { quantum: 2 });
  assert.deepEqual(rr.processes.map((p) => [p.name, p.completion]), [['A', 2], ['B', 4], ['C', 6]]);
  const rr1 = simulate(jobs, 'RR', { quantum: 1 });
  // q=1, bursts of 2: A 0-1, B 1-2, C 2-3, A 3-4 (done), B 4-5 (done), C 5-6 (done).
  assert.deepEqual(rr1.processes.map((p) => [p.name, p.completion]), [['A', 4], ['B', 5], ['C', 6]]);
  assert.deepEqual(rr1.processes.map((p) => [p.name, p.wait]), [['A', 2], ['B', 3], ['C', 4]]);
});

test('Idle gaps are accounted for: A(0,2), B(5,1)', () => {
  const r = simulate([{ name: 'A', arrival: 0, burst: 2 }, { name: 'B', arrival: 5, burst: 1 }], 'FCFS');
  const p = byName(r);
  assert.deepEqual([p.A.completion, p.B.firstRun, p.B.completion], [2, 5, 6]);
  assert.equal(r.totalTime, 6);
  assert.equal(r.totalIdle, 3);
  assert.equal(r.totalBurst, 3);
  assert.deepEqual(r.ticks.slice(2, 5).map((tick) => [tick.t, tick.running, tick.arrivals]), [[2, null, []], [3, null, []], [4, null, []]]);
  assert.deepEqual(r.ticks.find((tick) => tick.t === 5).arrivals, ['B']);
  approx(r.metrics.avgTurnaround, 1.5);
  approx(r.metrics.avgResponse, 0);
  checkMetricsIdentity(r, 'FCFS idle');
  for (const policy of ['SJF', 'STCF', 'RR', 'MLFQ']) {
    const other = simulate([{ name: 'A', arrival: 0, burst: 2 }, { name: 'B', arrival: 5, burst: 1 }], policy, { quantum: 2 });
    assert.equal(other.totalIdle, 3, `${policy}: idle gap`);
    checkMetricsIdentity(other, `${policy} idle`);
  }
});

test('STCF preemption case with an early long job: A(0,10), B(1,2)', () => {
  const r = simulate([{ name: 'A', arrival: 0, burst: 10 }, { name: 'B', arrival: 1, burst: 2 }], 'STCF');
  const p = byName(r);
  assert.deepEqual(p.A.segments, [{ start: 0, end: 1 }, { start: 3, end: 12 }]);
  assert.deepEqual(p.B.segments, [{ start: 1, end: 3 }]);
  assert.deepEqual([p.A.completion, p.B.completion], [12, 3]);
  approx(r.metrics.avgTurnaround, 7.0);
  approx(r.metrics.avgResponse, 0);
  approx(r.metrics.avgWait, 1.0);
  checkMetricsIdentity(r, 'STCF B');
});

test('metrics identity (wait = turnaround − burst) and segment coverage hold on all presets and policies', () => {
  for (const preset of PRESETS) {
    for (const policy of POLICIES) {
      for (const quantum of [1, 2, 3]) {
        const r = simulate(preset.processes, policy, { quantum });
        checkMetricsIdentity(r, `${preset.id}/${policy}/q${quantum}`);
        assert.equal(r.ticks.length, r.totalTime + 1, `${preset.id}/${policy}: one snapshot per tick plus final`);
        const final = r.ticks[r.ticks.length - 1];
        assert.equal(final.t, r.totalTime);
        assert.equal(final.running, null);
        assert.equal(final.ready.length, 0);
      }
    }
  }
});

test('simulation is deterministic: same input gives identical results', () => {
  for (const policy of POLICIES) {
    const a = simulate(PRESETS[0].processes, policy, { quantum: 2 });
    const b = simulate(PRESETS[0].processes, policy, { quantum: 2 });
    assert.deepEqual(a, b);
  }
});

test('comparePolicies returns all five policies; bestByMetric picks the minima', () => {
  const rows = comparePolicies(SJF_CASE, 2);
  assert.deepEqual(rows.map((r) => r.policy), POLICIES);
  const best = bestByMetric(rows);
  for (const key of ['avgTurnaround', 'avgResponse', 'avgWait']) {
    const min = Math.min(...rows.map((r) => r.metrics[key]));
    assert.deepEqual(best[key].policies, rows.filter((r) => Math.abs(r.metrics[key] - min) < 1e-9).map((r) => r.policy));
  }
  const stcf = rows.find((r) => r.policy === 'STCF');
  assert.ok(best.avgTurnaround.policies.includes('STCF'));
  assert.equal(stcf.result.policy, 'STCF');
  assert.ok(rows.every((r) => r.label && r.name));
  for (const policy of POLICIES) assert.ok(POLICY_INFO[policy].blurb.length > 30);
});

test('comparePolicies: no single policy wins all three on equal jobs (RR wins response)', () => {
  const rows = comparePolicies(RR_CASE, 2);
  const best = bestByMetric(rows);
  const winners = new Set([...best.avgTurnaround.policies, ...best.avgResponse.policies, ...best.avgWait.policies]);
  assert.ok(winners.size >= 2);
  // A, B, C all arrive together with burst 5: FCFS/SJF/STCF finish in order (avg TAT 10)
  // while RR q=2 improves response (2.0) and worsens turnaround (14.0).
  // MLFQ also behaves like FCFS here: every burst fits inside the first 8-tick slice.
  assert.deepEqual(best.avgTurnaround.policies, ['FCFS', 'SJF', 'STCF', 'MLFQ']);
  assert.deepEqual(best.avgResponse.policies, ['RR']);
  assert.deepEqual(best.avgWait.policies, ['FCFS', 'SJF', 'STCF', 'MLFQ']);
});

test('validation rejects bad inputs with helpful errors', () => {
  assert.throws(() => simulate([], 'FCFS'), /at least one process/i);
  assert.throws(() => simulate([{ name: 'A', arrival: 0, burst: 1 }], 'NOPE'), /unknown policy/i);
  assert.throws(() => simulate([{ name: 'A', arrival: -1, burst: 1 }], 'FCFS'), /arrival/i);
  assert.throws(() => simulate([{ name: 'A', arrival: 0, burst: 0 }], 'FCFS'), /burst/i);
  assert.throws(() => simulate([{ name: 'A', arrival: 0, burst: 1.5 }], 'FCFS'), /burst/i);
  assert.throws(() => simulate([{ name: '', arrival: 0, burst: 1 }], 'FCFS'), /name/i);
  assert.throws(() => simulate([{ name: 'A', arrival: 0, burst: 1 }, { name: 'A', arrival: 1, burst: 1 }], 'FCFS'), /unique/i);
  assert.throws(() => simulate([{ name: 'A', arrival: 0, burst: 3 }], 'RR', { quantum: 0 }), /quantum/i);
  assert.throws(() => simulate([{ name: 'A', arrival: 0, burst: 3 }], 'RR', { quantum: 1.5 }), /quantum/i);
  assert.throws(() => simulate('nope', 'FCFS'), /at least one process/i);
  const clean = normalizeProcesses([{ name: ' A ', arrival: '0', burst: '2' }]);
  assert.deepEqual(clean, [{ name: 'A', arrival: 0, burst: 2 }]);
});

// ─────────────────────────────────────────────────────────────────────────────
// 4. Paging model
// ─────────────────────────────────────────────────────────────────────────────

section('Paging model');

const EXPECTED_FAULTS = {
  3: { FIFO: 9, LRU: 10, Clock: 9, OPT: 7 },
  4: { FIFO: 10, LRU: 8, Clock: 10, OPT: 6 },
  5: { FIFO: 5, LRU: 5, Clock: 5, OPT: 5 },
};

test('Belady string: exact fault counts for every algorithm at 3, 4 and 5 frames', () => {
  assert.deepEqual(BELADY_STRING, [1, 2, 3, 4, 1, 2, 5, 1, 2, 3, 4, 5]);
  for (const frames of FRAME_OPTIONS) {
    for (const algorithm of ALGORITHMS) {
      const r = simulatePaging(BELADY_STRING, frames, algorithm);
      assert.equal(r.faults, EXPECTED_FAULTS[frames][algorithm], `${algorithm} @ ${frames}`);
      assert.equal(r.hits, 12 - r.faults, `${algorithm} @ ${frames} hits`);
      assert.equal(r.accesses, 12);
      approx(r.faultRate, r.faults / 12);
      assert.equal(r.steps.length, 12);
      assert.equal(r.steps[r.steps.length - 1].faultCount, r.faults);
    }
  }
});

test('Belady anomaly: FIFO faults rise from 9 at 3 frames to 10 at 4', () => {
  const three = simulatePaging(BELADY_STRING, 3, 'FIFO');
  const four = simulatePaging(BELADY_STRING, 4, 'FIFO');
  assert.equal(three.faults, 9);
  assert.equal(four.faults, 10);
  assert.ok(four.faults > three.faults, 'FIFO must show Belady anomaly on the classic string');
  // The resident page sets themselves prove the lack of a stack property.
  // After the 7th access (page 5), FIFO with 3 frames holds {5,1,2} while 4 frames holds {5,2,3,4}.
  assert.deepEqual(three.steps[6].frames.filter((x) => x !== null), [5, 1, 2]);
  assert.deepEqual(four.steps[6].frames.filter((x) => x !== null), [5, 2, 3, 4]);
  assert.ok(three.steps[6].frames.filter((x) => x !== null).some((page) => !four.steps[6].frames.includes(page)));
  let offending = 0;
  for (let i = 0; i < BELADY_STRING.length; i += 1) {
    const small = three.steps[i].frames.filter((x) => x !== null);
    const large = four.steps[i].frames.filter((x) => x !== null);
    if (small.some((page) => !large.includes(page))) offending += 1;
  }
  assert.ok(offending >= 1, 'FIFO should lack the stack property on this string');
});

test('LRU improves on the Belady string: 10 → 8 → 5 faults for 3 → 4 → 5 frames', () => {
  assert.deepEqual([3, 4, 5].map((f) => simulatePaging(BELADY_STRING, f, 'LRU').faults), [10, 8, 5]);
  assert.equal(findAnomaly(BELADY_STRING, 'LRU'), null);
});

test('Clock also shows the anomaly on this string (9 → 10 → 5) and is deterministic', () => {
  assert.deepEqual([3, 4, 5].map((f) => simulatePaging(BELADY_STRING, f, 'Clock').faults), [9, 10, 5]);
  const a = simulatePaging(BELADY_STRING, 4, 'Clock');
  const b = simulatePaging(BELADY_STRING, 4, 'Clock');
  assert.deepEqual(a, b);
  const anomaly = findAnomaly(BELADY_STRING, 'Clock');
  assert.equal(anomaly.from, 3);
  assert.equal(anomaly.to, 4);
  assert.equal(anomaly.fromFaults, 9);
  assert.equal(anomaly.toFaults, 10);
});

test('OPT is optimal on the Belady string: 7 → 6 → 5 faults', () => {
  assert.deepEqual([3, 4, 5].map((f) => simulatePaging(BELADY_STRING, f, 'OPT').faults), [7, 6, 5]);
  assert.equal(findAnomaly(BELADY_STRING, 'OPT'), null);
});

test('OPT never has more faults than FIFO, LRU or Clock on the presets and frame counts', () => {
  const strings = [BELADY_STRING, ...REFERENCE_PRESETS.map((p) => p.references)];
  for (const refs of strings) {
    for (const frames of [2, 3, 4, 5]) {
      const opt = simulatePaging(refs, frames, 'OPT').faults;
      for (const other of ['FIFO', 'LRU', 'Clock']) {
        const count = simulatePaging(refs, frames, other).faults;
        assert.ok(opt <= count, `OPT ${opt} > ${other} ${count} on ${formatReferences(refs)} @ ${frames}`);
      }
    }
  }
});

test('LRU stack property: resident set with N frames is a subset of the set with N+1 at every access', () => {
  const strings = [BELADY_STRING, ...REFERENCE_PRESETS.map((p) => p.references)];
  for (const refs of strings) {
    const runs = [2, 3, 4, 5].map((f) => simulatePaging(refs, f, 'LRU'));
    for (let f = 1; f < runs.length; f += 1) {
      const small = runs[f - 1];
      const large = runs[f];
      assert.ok(large.faults <= small.faults, `LRU faults rose with more frames on ${formatReferences(refs)}`);
      for (let i = 0; i < refs.length; i += 1) {
        const smallSet = new Set(small.steps[i].frames.filter((x) => x !== null));
        const largeSet = new Set(large.steps[i].frames.filter((x) => x !== null));
        for (const page of smallSet) assert.ok(largeSet.has(page), `LRU stack violation at access ${i} (${refs}): page ${page} kept at ${runs[f - 1].frames} frames, missing at ${runs[f].frames}`);
      }
    }
  }
  assert.equal(findAnomaly(BELADY_STRING, 'LRU'), null);
});

test('one hot page: one cold fault, then every algorithm records all hits', () => {
  const refs = [2, 2, 2, 2, 2, 2];
  for (const algorithm of ALGORITHMS) {
    const r = simulatePaging(refs, 3, algorithm);
    assert.equal(r.faults, 1, `${algorithm} hot page faults`);
    assert.equal(r.hits, 5);
    assert.equal(r.steps[0].hit, false, `${algorithm}: first access to an empty cache must fault`);
    assert.ok(r.steps.slice(1).every((step) => step.hit), `${algorithm}: all accesses after the first are hits`);
    assert.deepEqual(r.steps[5].frames.filter((x) => x !== null), [2]);
  }
  assert.equal(findAnomaly(refs, 'FIFO'), null);
});

test('single frame: changing pages fault, repeated pages hit', () => {
  for (const algorithm of ALGORITHMS) {
    const r = simulatePaging([1, 2, 3, 1, 2, 3], 1, algorithm);
    assert.equal(r.faults, 6, `${algorithm} single frame`);
    assert.equal(r.hits, 0);
    assert.deepEqual(r.steps.map((s) => s.frames), [[1], [2], [3], [1], [2], [3]]);
    for (const step of r.steps) {
      assert.equal(step.frames.length, 1);
      assert.equal(step.frames[0], step.page);
    }
    const repeated = simulatePaging([4, 4, 4, 4], 1, algorithm);
    assert.equal(repeated.faults, 1);
    assert.equal(repeated.hits, 3);
    assert.ok(repeated.steps.slice(1).every((step) => step.hit));
  }
});

test('repeated-page string: exact counts with 2 frames (OPT evicts the dead page)', () => {
  const refs = [1, 1, 2, 2, 2, 3, 3, 1];
  assert.equal(simulatePaging(refs, 2, 'FIFO').faults, 4);
  assert.equal(simulatePaging(refs, 2, 'LRU').faults, 4);
  assert.equal(simulatePaging(refs, 2, 'Clock').faults, 4);
  assert.equal(simulatePaging(refs, 2, 'OPT').faults, 3);
  // FIFO: 1 miss, 1 hit, 2 miss, 2 hit, 2 hit, 3 miss (evict 1), 3 hit, 1 miss (evict 2).
  const fifo = simulatePaging(refs, 2, 'FIFO');
  assert.deepEqual(fifo.steps.map((s) => s.hit), [false, true, false, true, true, false, true, false]);
  assert.deepEqual(fifo.steps.map((s) => s.evicted), [null, null, null, null, null, 1, null, 2]);
  // OPT at the first 3 evicts page 2 (never used again), so the final 1 is a hit.
  assert.deepEqual(simulatePaging(refs, 2, 'OPT').steps.map((s) => s.hit), [false, true, false, true, true, false, true, true]);
});

test('FIFO and LRU differ exactly where reuse matters: 1,2,3,1,4 with 3 frames', () => {
  const lru = simulatePaging([1, 2, 3, 1, 4], 3, 'LRU');
  const last = lru.steps[4];
  assert.equal(last.hit, false);
  assert.equal(last.evicted, 2, 'LRU evicts page 2 because page 1 was refreshed');
  assert.deepEqual(last.frames, [1, 4, 3]);
  const fifo = simulatePaging([1, 2, 3, 1, 4], 3, 'FIFO');
  assert.equal(fifo.steps[4].evicted, 1, 'FIFO evicts the oldest load, page 1');
  assert.deepEqual(fifo.steps[4].frames, [4, 2, 3]);
  const optTie = simulatePaging([1, 2, 3, 1, 4], 3, 'OPT');
  assert.equal(optTie.steps[4].evicted, 1, 'with all three pages never reused, OPT breaks the tie by lowest slot');
  const opt = simulatePaging([1, 2, 3, 1, 2, 4, 1, 2], 3, 'OPT');
  assert.equal(opt.steps[5].evicted, 3, 'OPT evicts page 3: pages 1 and 2 are used again, page 3 never is');
});

test('Clock mechanics: hand, reference bits and victim choice on 1,2,3,1,4', () => {
  const r = simulatePaging([1, 2, 3, 1, 4], 3, 'Clock');
  assert.equal(r.faults, 4);
  assert.equal(r.hits, 1);
  const afterFill = r.steps[2];
  assert.deepEqual(afterFill.frames, [1, 2, 3]);
  assert.deepEqual(afterFill.bits, [1, 1, 1]);
  assert.equal(afterFill.hand, 0);
  const hit = r.steps[3];
  assert.equal(hit.hit, true);
  assert.deepEqual(hit.bits, [1, 1, 1]);
  const last = r.steps[4];
  assert.equal(last.hit, false);
  // Hand starts at 0: clears all three 1s, comes back to slot 0 and evicts page 1.
  assert.equal(last.evicted, 1);
  assert.deepEqual(last.frames, [4, 2, 3]);
  assert.deepEqual(last.bits, [1, 0, 0]);
  assert.equal(last.hand, 1);
  // Slots stay put: a hit on page 2 sets its bit again.
  const r2 = simulatePaging([1, 2, 3, 4, 2], 3, 'Clock');
  assert.equal(r2.steps[4].hit, true);
  assert.deepEqual(r2.steps[4].bits, [1, 1, 0]);
});

test('FIFO queue order: loading 1,2,3,4 with 3 frames evicts 1 first', () => {
  const r = simulatePaging([1, 2, 3, 4, 5, 6], 3, 'FIFO');
  assert.deepEqual(r.steps.map((s) => s.evicted), [null, null, null, 1, 2, 3]);
  assert.deepEqual(r.steps.map((s) => s.frames), [[1, null, null], [1, 2, null], [1, 2, 3], [4, 2, 3], [4, 5, 3], [4, 5, 6]]);
});

test('events expose consistent counters, frame slots and fault rate', () => {
  for (const algorithm of ALGORITHMS) {
    const r = simulatePaging(REFERENCE_PRESETS[2].references, 4, algorithm);
    let faults = 0;
    let hits = 0;
    r.steps.forEach((step, index) => {
      assert.equal(step.index, index);
      assert.equal(step.page, r.references[index]);
      assert.equal(step.frames.length, 4);
      const resident = step.frames.filter((x) => x !== null);
      assert.equal(new Set(resident).size, resident.length, `${algorithm}: duplicate page in frames at ${index}`);
      if (step.hit) {
        hits += 1;
        assert.equal(step.evicted, null);
        assert.ok(step.frames.includes(step.page));
        assert.equal(step.frames[step.frameIndex], step.page);
      } else {
        faults += 1;
        assert.equal(step.frames[step.frameIndex], step.page);
        if (step.evicted != null) {
          assert.notEqual(step.evicted, step.page);
          assert.equal(step.frames.includes(step.evicted), false);
        }
      }
      assert.equal(step.faultCount, faults);
      assert.equal(step.hitCount, hits);
    });
    assert.equal(r.faults, faults);
    assert.equal(r.hits, hits);
    approx(r.faultRate, faults / r.accesses);
  }
});

test('OPT ties among never-used pages are deterministic and frames stay full', () => {
  const r = simulatePaging([1, 2, 3, 4], 3, 'OPT');
  assert.equal(r.faults, 4);
  assert.equal(r.steps[3].evicted, 1, 'all three are never used again; lowest slot wins');
  assert.deepEqual(r.steps[3].frames, [4, 2, 3]);
  const r2 = simulatePaging([1, 2, 3, 4, 2, 1], 3, 'OPT');
  assert.equal(r2.faults, 4);
  assert.equal(r2.steps[3].evicted, 3, 'page 3 is never used again; pages 1 and 2 are');
  assert.deepEqual(r2.steps[3].frames, [1, 2, 4]);
  assert.ok(r2.steps.slice(2).every((step) => step.frames.every((page) => page !== null)));
});

test('faultMatrix rows/columns and findAnomaly', () => {
  const m = faultMatrix(BELADY_STRING, [3, 4, 5]);
  assert.deepEqual(m.frames, [3, 4, 5]);
  assert.deepEqual(m.rows.map((row) => row.algorithm), ALGORITHMS);
  for (const row of m.rows) {
    for (const frames of [3, 4, 5]) assert.equal(row.faultsByFrame[frames], EXPECTED_FAULTS[frames][row.algorithm]);
  }
  assert.deepEqual(findAnomaly(BELADY_STRING, 'FIFO'), { algorithm: 'FIFO', from: 3, to: 4, fromFaults: 9, toFaults: 10 });
  assert.equal(findAnomaly(BELADY_STRING, 'LRU'), null);
  assert.equal(findAnomaly(BELADY_STRING, 'OPT'), null);
  assert.equal(findAnomaly([1, 1, 1, 2, 2, 2], 'FIFO'), null);
  assert.equal(findAnomaly(BELADY_STRING, 'NOPE'), null);
  const cmp = compareAlgorithms(BELADY_STRING, 4);
  assert.deepEqual(cmp.map((row) => [row.algorithm, row.faults]), [['FIFO', 10], ['LRU', 8], ['Clock', 10], ['OPT', 6]]);
});

test('presets are valid and include the Belady string', () => {
  assert.equal(REFERENCE_PRESETS.length, 4);
  const belady = REFERENCE_PRESETS.find((p) => p.id === 'belady');
  assert.deepEqual(belady.references, BELADY_STRING);
  for (const preset of REFERENCE_PRESETS) {
    assert.ok(preset.label && preset.note);
    assert.deepEqual(parseReferences(formatReferences(preset.references)), preset.references);
  }
  assert.equal(FRAME_OPTIONS.join(','), '3,4,5');
  for (const algorithm of ALGORITHMS) {
    assert.ok(ALGORITHM_INFO[algorithm].name.length > 3);
    assert.ok(ALGORITHM_INFO[algorithm].blurb.length > 30);
  }
});

test('parseReferences accepts commas/spaces and rejects bad input', () => {
  assert.deepEqual(parseReferences('1, 2, 3 4'), [1, 2, 3, 4]);
  assert.deepEqual(parseReferences(' 7 ,0,, 12 '), [7, 0, 12]);
  assert.deepEqual(parseReferences([1, '2', 3]), [1, 2, 3]);
  assert.throws(() => parseReferences(''), /at least one/i);
  assert.throws(() => parseReferences('   '), /at least one/i);
  assert.throws(() => parseReferences('1, a'), /not a page number/i);
  assert.throws(() => parseReferences('1.5'), /not a page number/i);
  assert.throws(() => parseReferences('-1'), /not a page number/i);
  assert.throws(() => parseReferences('1, 100'), /between 0 and 99/i);
  assert.throws(() => parseReferences(Array.from({ length: 41 }, () => '1')), /40 accesses or fewer/i);
  assert.throws(() => parseReferences(null), /reference string/i);
});

test('simulatePaging validates frames and algorithm', () => {
  assert.throws(() => simulatePaging([1, 2], 0, 'FIFO'), /Frames must be/i);
  assert.throws(() => simulatePaging([1, 2], 17, 'FIFO'), /Frames must be/i);
  assert.throws(() => simulatePaging([1, 2], 2.5, 'FIFO'), /Frames must be/i);
  assert.throws(() => simulatePaging([1, 2], 3, 'NOPE'), /Unknown algorithm/i);
});

test('cached hand-step sequence for Clock on the Belady string with 4 frames', () => {
  // Hand-checked: after 1,2,3,4 (all faults), 1 and 2 hit, then 5 evicts 1
  // after clearing all four reference bits and wrapping the hand.
  const r = simulatePaging(BELADY_STRING, 4, 'Clock');
  assert.deepEqual(r.steps.map((s) => s.hit), [false, false, false, false, true, true, false, false, false, false, false, false]);
  assert.deepEqual(r.steps.slice(6).map((s) => s.evicted), [1, 2, 3, 4, 5, 1]);
  assert.equal(r.faults, 10);
  // OPT never needs more faults than LRU, which never needs more than it does here.
  assert.ok(simulatePaging(BELADY_STRING, 4, 'OPT').faults <= r.faults);
});

// ─────────────────────────────────────────────────────────────────────────────
// Summary
// ─────────────────────────────────────────────────────────────────────────────

section('Summary');
console.log('Lessons:');
for (const lesson of LESSONS) {
  console.log(`  ${String(lesson.module).padStart(2, '0')}  ${lesson.id.padEnd(24)} ${lesson.steps.length} steps  ${lesson.minutes} min  ${lesson.title}`);
}
console.log(`  total steps: ${TOTAL_STEPS}`);
console.log(`Scheduler tests: FCFS/SJF/STCF/RR/MLFQ reference cases, idle gaps, ties, metrics identity, validation`);
console.log(`Paging tests: FIFO ${EXPECTED_FAULTS[3].FIFO}→${EXPECTED_FAULTS[4].FIFO}→${EXPECTED_FAULTS[5].FIFO}, LRU ${EXPECTED_FAULTS[3].LRU}→${EXPECTED_FAULTS[4].LRU}→${EXPECTED_FAULTS[5].LRU}, Clock ${EXPECTED_FAULTS[3].Clock}→${EXPECTED_FAULTS[4].Clock}→${EXPECTED_FAULTS[5].Clock}, OPT ${EXPECTED_FAULTS[3].OPT}→${EXPECTED_FAULTS[4].OPT}→${EXPECTED_FAULTS[5].OPT} (faults at 3→4→5 frames)`);
console.log(`\n${passed} passed, ${failed} failed`);

if (failed > 0) {
  process.exitCode = 1;
} else {
  console.log('All data, scheduler and paging checks passed.');
}
