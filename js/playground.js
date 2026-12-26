// Scheduler Lab — UI for js/scheduler.js.

import {
  POLICIES, POLICY_INFO, PRESETS, simulate, comparePolicies, bestByMetric, normalizeProcesses,
} from './scheduler.js';

const TONE_CLASSES = ['a', 'b', 'c', 'd'];
const MAX_PROCESSES = 8;
const MAX_ARRIVAL = 500;
const MAX_BURST = 500;
const MAX_QUANTUM = 20;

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
      else if (key === 'style' && typeof value === 'object') Object.assign(node.style, value);
      else if (key === 'dataset') Object.assign(node.dataset, value);
      else node.setAttribute(key, value === true ? '' : String(value));
    }
  }
  append(node, children);
  return node;
}

const fmt = (value) => Number(value).toFixed(2);
const pct = (value, max) => `${(value / Math.max(1, max)) * 100}%`;

function niceStep(max) {
  if (max <= 10) return 1;
  if (max <= 20) return 2;
  if (max <= 50) return 5;
  if (max <= 100) return 10;
  if (max <= 250) return 25;
  if (max <= 500) return 50;
  return 100;
}

function timeTicks(max) {
  const step = niceStep(max);
  const ticks = [];
  for (let t = 0; t <= max; t += step) ticks.push(t);
  if (ticks[ticks.length - 1] !== max) {
    if (ticks.length > 1 && max - ticks[ticks.length - 1] < step * 0.45) ticks.pop();
    ticks.push(max);
  }
  return ticks;
}

function cloneRows(processes) {
  return processes.map((p) => ({ name: p.name, arrival: String(p.arrival), burst: String(p.burst) }));
}

export function mountSchedulerLab(root, ctx = {}) {
  const reduceMotion = () => (typeof ctx.reducedMotion === 'function' ? ctx.reducedMotion() : window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const announce = (message) => { if (typeof ctx.announce === 'function') ctx.announce(message); };

  const state = {
    rows: cloneRows(PRESETS[1].processes),
    presetId: PRESETS[1].id,
    policy: 'FCFS',
    quantum: 2,
    speed: 1,
    processes: null,
    valid: false,
    error: '',
    result: null,
    cursor: 0,
    running: false,
    timer: null,
    compare: [],
    best: null,
  };

  // ── Static page skeleton ──────────────────────────────────────────────────
  const procRows = el('div', { class: 'proc-rows', id: 'proc-rows' });
  const addBtn = el('button', { class: 'btn btn-ghost btn-sm', id: 'add-proc', type: 'button' }, '+ Add process');
  const errorBox = el('div', { class: 'form-error', id: 'proc-error', role: 'alert', hidden: true });
  const presetRow = el('div', { class: 'preset-row', role: 'group', 'aria-label': 'Workload presets' });
  const presetButtons = PRESETS.map((preset) => {
    const btn = el('button', {
      class: 'preset-btn',
      type: 'button',
      title: preset.note,
      dataset: { preset: preset.id },
      'aria-pressed': 'false',
    }, preset.label);
    btn.addEventListener('click', () => loadPreset(preset.id));
    return btn;
  });
  presetButtons.forEach((btn) => presetRow.appendChild(btn));

  const policyTabs = el('div', { class: 'segmented policy-tabs', role: 'radiogroup', 'aria-label': 'Scheduling policy' });
  const policyInputs = POLICIES.map((policy) => {
    const input = el('input', { type: 'radio', name: 'sched-policy', value: policy, checked: policy === state.policy });
    input.addEventListener('change', () => {
      if (!input.checked) return;
      state.policy = policy;
      validateAll();
      resetRun();
      refreshAll();
    });
    policyTabs.appendChild(el('label', { class: 'seg-option' }, input, el('span', null, POLICY_INFO[policy].label)));
    return input;
  });
  const policyDesc = el('p', { class: 'lab-hint policy-desc', id: 'policy-desc' });
  const quantumInput = el('input', {
    class: 'input input-sm quantum-input', id: 'quantum', type: 'number', min: '1', max: String(MAX_QUANTUM), step: '1', value: String(state.quantum), inputmode: 'numeric',
  });
  quantumInput.addEventListener('input', () => {
    validateAll();
    resetRun();
    refreshAll();
  });
  const quantumRow = el('div', { class: 'quantum-row' },
    el('label', { for: 'quantum' }, 'Quantum (RR)'),
    quantumInput,
    el('span', { class: 'lab-hint' }, 'ticks per turn'),
  );

  const runBtn = el('button', { class: 'btn btn-primary', id: 'run-btn', type: 'button' }, 'Run');
  const stepBtn = el('button', { class: 'btn', id: 'step-btn', type: 'button' }, 'Step');
  const resetBtn = el('button', { class: 'btn btn-ghost', id: 'reset-btn', type: 'button' }, 'Reset');
  const speedGroup = el('div', { class: 'segmented speed-tabs', role: 'radiogroup', 'aria-label': 'Animation speed' });
  const speedInputs = [0.5, 1, 2].map((speed) => {
    const input = el('input', { type: 'radio', name: 'sched-speed', value: String(speed), checked: speed === state.speed });
    input.addEventListener('change', () => {
      if (!input.checked) return;
      state.speed = speed;
      if (state.running) {
        clearTimeout(state.timer);
        scheduleTimer();
      }
    });
    speedGroup.appendChild(el('label', { class: 'seg-option seg-sm' }, input, el('span', null, `${speed}×`)));
    return input;
  });

  const controlsCard = el('section', { class: 'lab-card controls-card', 'aria-label': 'Workload and policy' },
    el('div', { class: 'lab-card-head' },
      el('span', { class: 'eyebrow' }, 'Workload'),
      presetRow,
    ),
    el('div', { class: 'proc-editor' },
      el('div', { class: 'proc-head', 'aria-hidden': 'true' },
        el('span', null, 'Name'), el('span', null, 'Arrival'), el('span', null, 'Burst'), el('span', null, ''),
      ),
      procRows,
      el('div', { class: 'proc-foot' }, addBtn, el('span', { class: 'lab-hint' }, 'Arrival 0–500, burst 1–500, up to 8 jobs.')),
    ),
    el('div', { class: 'policy-block' },
      el('span', { class: 'eyebrow' }, 'Policy'),
      policyTabs,
      policyDesc,
      quantumRow,
    ),
    errorBox,
    el('div', { class: 'run-controls' },
      el('div', { class: 'run-buttons' }, runBtn, stepBtn, resetBtn),
      el('div', { class: 'speed-wrap' }, el('span', { class: 'lab-hint' }, 'Speed'), speedGroup),
    ),
  );

  const gantt = el('div', { class: 'gantt', id: 'gantt', role: 'img', 'aria-label': 'Scheduling timeline, empty' });
  const statusPill = el('span', { class: 'status-pill', id: 'run-state' }, 'idle');
  const tickStatus = el('div', { class: 'tick-status', id: 'tick-status', 'aria-live': 'off' });
  const ganttCard = el('section', { class: 'lab-card gantt-card', 'aria-label': 'Scheduling timeline' },
    el('div', { class: 'lab-card-head' },
      el('span', { class: 'eyebrow' }, 'Timeline'),
      statusPill,
    ),
    gantt,
    tickStatus,
  );

  const metricTiles = el('div', { class: 'metric-tiles', id: 'metric-tiles' });
  const metricsBody = el('div', { class: 'table-wrap', id: 'run-metrics-body' });
  const runMetricsCard = el('section', { class: 'lab-card run-metrics-card', 'aria-labelledby': 'run-metrics-title' },
    el('div', { class: 'lab-card-head' }, el('span', { class: 'eyebrow' }, 'Run metrics')),
    el('h2', { class: 'lab-card-title', id: 'run-metrics-title' }, 'Averages & per-process numbers'),
    metricTiles,
    metricsBody,
  );

  const compareTitle = el('h2', { class: 'lab-card-title', id: 'compare-title' }, 'No single winner');
  const compareBody = el('div', { class: 'table-wrap', id: 'compare-wrap' });
  const compareCard = el('section', { class: 'lab-card compare-card', 'aria-labelledby': 'compare-title' },
    el('div', { class: 'lab-card-head' }, el('span', { class: 'eyebrow' }, 'Compare all policies')),
    compareTitle,
    compareBody,
    el('p', { class: 'lab-hint' }, 'Lowest value in each column is highlighted. RR uses the quantum above; MLFQ uses fixed 8 / 16 / FIFO slices and a boost every 50 ticks.'),
  );

  const legendCard = el('section', { class: 'lab-card legend-card', 'aria-label': 'How to read this lab' },
    el('div', { class: 'lab-card-head' }, el('span', { class: 'eyebrow' }, 'How to read it')),
    el('ul', { class: 'lab-notes' },
      el('li', null, 'Each row is one process. Solid blocks show when it was running; gaps are time spent ready or waiting.'),
      el('li', null, 'Turnaround = completion − arrival. Response = first run − arrival. Wait = turnaround − burst.'),
      el('li', null, 'Idle time, simultaneous arrivals and preemption are all handled tick by tick.'),
      el('li', null, 'Run a preset under two policies, then check the comparison table for the trade-off.'),
    ),
  );

  const layout = el('div', { class: 'lab-layout' },
    el('div', { class: 'lab-main' }, controlsCard, ganttCard, runMetricsCard),
    el('aside', { class: 'lab-side', 'aria-label': 'Comparison and legend' }, compareCard, legendCard),
  );

  const page = el('section', { class: 'lab-page', 'aria-labelledby': 'sched-title' },
    el('header', { class: 'page-head' },
      el('span', { class: 'eyebrow' }, 'Playground · CPU scheduling'),
      el('h1', { id: 'sched-title' }, 'Scheduler Lab'),
      el('p', { class: 'page-sub' }, 'Build a small workload, pick a policy, and watch the CPU tick by tick. Same jobs, five policies: see which metric each one wins — and what it loses.'),
    ),
    layout,
  );

  root.replaceChildren(page);

  // ── Validation and workload rows ──────────────────────────────────────────

  function nextName() {
    const used = new Set(state.rows.map((row) => row.name.trim().toUpperCase()).filter(Boolean));
    for (let i = 1; i <= 99; i += 1) {
      const candidate = `P${i}`;
      if (!used.has(candidate.toUpperCase())) return candidate;
    }
    return 'P';
  }

  function validateAll() {
    let message = '';
    const list = [];
    state.rows.forEach((row, index) => {
      const name = String(row.name ?? '').trim() || `P${index + 1}`;
      const arrivalRaw = String(row.arrival ?? '').trim();
      const burstRaw = String(row.burst ?? '').trim();
      if (!/^\d+$/.test(arrivalRaw)) {
        if (!message) message = `Row ${index + 1} (${name}): arrival must be a whole number from 0 to ${MAX_ARRIVAL}.`;
        return;
      }
      if (!/^\d+$/.test(burstRaw)) {
        if (!message) message = `Row ${index + 1} (${name}): burst must be a whole number from 1 to ${MAX_BURST}.`;
        return;
      }
      const arrival = Number(arrivalRaw);
      const burst = Number(burstRaw);
      if (state.rows.length > MAX_PROCESSES && !message) message = `Keep the workload to ${MAX_PROCESSES} processes or fewer.`;
      if (arrival > MAX_ARRIVAL && !message) message = `${name}: arrival must be ${MAX_ARRIVAL} or less.`;
      if (burst < 1) { if (!message) message = `${name}: burst must be at least 1.`; return; }
      if (burst > MAX_BURST && !message) message = `${name}: burst must be ${MAX_BURST} or less.`;
      list.push({ name, arrival, burst });
    });

    let processes = null;
    if (!message) {
      try {
        processes = normalizeProcesses(list);
      } catch (err) {
        message = err.message || 'Check the process list.';
      }
    }

    if (state.policy === 'RR') {
      const raw = String(quantumInput.value).trim();
      const q = Number(raw);
      if (!/^\d+$/.test(raw) || q < 1 || q > MAX_QUANTUM) {
        if (!message) message = `Quantum must be a whole number from 1 to ${MAX_QUANTUM}.`;
      } else {
        state.quantum = q;
      }
    } else {
      const raw = String(quantumInput.value).trim();
      const q = Number(raw);
      if (/^\d+$/.test(raw) && q >= 1 && q <= MAX_QUANTUM) state.quantum = q;
    }

    state.error = message;
    state.processes = message ? null : processes;
    state.valid = !message;
    errorBox.textContent = message;
    errorBox.hidden = !message;
    return state.valid;
  }

  function renderRows(focus = null) {
    procRows.replaceChildren();
    state.rows.forEach((row, index) => {
      const nameInput = el('input', {
        class: 'input proc-input proc-name', type: 'text', value: row.name, maxlength: '6', autocomplete: 'off', spellcheck: 'false',
        'aria-label': `Name for process ${index + 1}`,
      });
      const arrivalInput = el('input', {
        class: 'input proc-input proc-num', type: 'number', value: row.arrival, min: '0', max: String(MAX_ARRIVAL), step: '1', inputmode: 'numeric',
        'aria-label': `Arrival time for process ${index + 1}`,
      });
      const burstInput = el('input', {
        class: 'input proc-input proc-num', type: 'number', value: row.burst, min: '1', max: String(MAX_BURST), step: '1', inputmode: 'numeric',
        'aria-label': `Burst time for process ${index + 1}`,
      });
      const removeBtn = el('button', {
        class: 'row-remove', type: 'button', 'aria-label': `Remove process ${index + 1}${row.name ? ` (${row.name})` : ''}`, title: 'Remove row',
      }, '×');
      removeBtn.disabled = state.rows.length <= 1;

      nameInput.addEventListener('input', () => {
        state.rows[index].name = nameInput.value;
        state.presetId = null;
        workloadChanged();
      });
      arrivalInput.addEventListener('input', () => {
        state.rows[index].arrival = arrivalInput.value;
        state.presetId = null;
        workloadChanged();
      });
      burstInput.addEventListener('input', () => {
        state.rows[index].burst = burstInput.value;
        state.presetId = null;
        workloadChanged();
      });
      removeBtn.addEventListener('click', () => {
        if (state.rows.length <= 1) return;
        state.rows.splice(index, 1);
        state.presetId = null;
        renderRows({ type: 'remove', index });
        workloadChanged();
      });

      procRows.appendChild(el('div', { class: 'proc-row', dataset: { row: String(index) } }, nameInput, arrivalInput, burstInput, removeBtn));
    });
    updatePresetButtons();
    if (focus) {
      if (focus.type === 'add') {
        const inputs = procRows.querySelectorAll('.proc-name');
        const last = inputs[inputs.length - 1];
        if (last) { last.focus(); last.select(); }
      } else if (focus.type === 'remove') {
        const names = procRows.querySelectorAll('.proc-name');
        const target = names[Math.min(focus.index, names.length - 1)];
        if (target) target.focus();
      }
    }
  }

  function updatePresetButtons() {
    presetButtons.forEach((btn) => {
      const active = btn.dataset.preset === state.presetId;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  }

  function loadPreset(id) {
    const preset = PRESETS.find((entry) => entry.id === id);
    if (!preset) return;
    stopTimer();
    state.rows = cloneRows(preset.processes);
    state.presetId = preset.id;
    validateAll();
    resetRun();
    renderRows();
    refreshAll();
    if (ctx.toast) ctx.toast(`${preset.label} preset loaded — ${preset.note}`);
    announce(`Preset loaded: ${preset.label}.`);
  }

  function workloadChanged() {
    validateAll();
    resetRun();
    refreshAll();
  }

  addBtn.addEventListener('click', () => {
    if (state.rows.length >= MAX_PROCESSES) return;
    state.rows.push({ name: nextName(), arrival: '0', burst: '4' });
    state.presetId = null;
    renderRows({ type: 'add' });
    workloadChanged();
  });

  // ── Run control ───────────────────────────────────────────────────────────

  function stopTimer() {
    if (state.timer) clearTimeout(state.timer);
    state.timer = null;
  }

  function resetRun() {
    stopTimer();
    state.running = false;
    state.result = null;
    state.cursor = 0;
  }

  function ensureResult() {
    if (!state.valid || !state.processes) return false;
    if (!state.result) {
      try {
        state.result = simulate(state.processes, state.policy, { quantum: state.quantum });
      } catch (err) {
        state.error = err.message || 'Could not simulate this workload.';
        state.valid = false;
        state.processes = null;
        errorBox.textContent = state.error;
        errorBox.hidden = false;
        return false;
      }
    }
    return true;
  }

  function timerInterval() {
    const total = Math.max(1, state.result ? state.result.totalTime : 1);
    const base = Math.max(28, Math.min(150, 4200 / total));
    return base / state.speed;
  }

  function scheduleTimer() {
    stopTimer();
    if (!state.running) return;
    state.timer = setTimeout(() => {
      if (!state.running || !state.result) return;
      if (state.cursor >= state.result.totalTime) { finishRun(); return; }
      state.cursor += 1;
      if (state.cursor >= state.result.totalTime) {
        finishRun();
      } else {
        refreshGantt();
        updateRunButtons();
        scheduleTimer();
      }
    }, timerInterval());
  }

  function finishMessage() {
    const m = state.result.metrics;
    return `${POLICY_INFO[state.result.policy].label} finished at t=${state.result.totalTime}: avg turnaround ${fmt(m.avgTurnaround)}, avg response ${fmt(m.avgResponse)}, avg wait ${fmt(m.avgWait)}.`;
  }

  function finishRun() {
    stopTimer();
    state.running = false;
    refreshGantt();
    refreshMetrics();
    renderCompare();
    updateRunButtons();
    announce(finishMessage());
  }

  function doRun() {
    if (!state.valid) return;
    if (state.running) {
      stopTimer();
      state.running = false;
      refreshGantt();
      updateRunButtons();
      return;
    }
    if (!ensureResult()) { refreshAll(); return; }
    if (state.cursor >= state.result.totalTime) {
      state.result = null;
      state.cursor = 0;
      if (!ensureResult()) { refreshAll(); return; }
    }
    if (reduceMotion()) {
      state.cursor = state.result.totalTime;
      finishRun();
      return;
    }
    state.running = true;
    refreshGantt();
    updateRunButtons();
    scheduleTimer();
  }

  function doStep() {
    if (!state.valid) return;
    if (state.running) {
      stopTimer();
      state.running = false;
    }
    if (!ensureResult()) { refreshAll(); return; }
    if (state.cursor >= state.result.totalTime) {
      updateRunButtons();
      return;
    }
    state.cursor += 1;
    if (state.cursor >= state.result.totalTime) {
      finishRun();
      return;
    }
    refreshGantt();
    refreshMetrics();
    updateRunButtons();
    announce(tickAnnouncement());
  }

  runBtn.addEventListener('click', doRun);
  stepBtn.addEventListener('click', doStep);
  resetBtn.addEventListener('click', () => {
    resetRun();
    refreshAll();
    announce('Run reset.');
  });

  // ── Rendering ─────────────────────────────────────────────────────────────

  function updatePolicyUI() {
    policyDesc.textContent = POLICY_INFO[state.policy].blurb;
    quantumInput.disabled = state.policy !== 'RR';
    quantumRow.classList.toggle('is-disabled', state.policy !== 'RR');
  }

  function updateRunButtons() {
    const hasResult = Boolean(state.result);
    const finished = hasResult && state.cursor >= state.result.totalTime;
    let runLabel = 'Run';
    if (state.running) runLabel = 'Pause';
    else if (hasResult && finished) runLabel = 'Run again';
    else if (hasResult && state.cursor > 0) runLabel = 'Resume';
    runBtn.textContent = runLabel;
    runBtn.disabled = !state.valid;
    stepBtn.disabled = !state.valid || finished;
    resetBtn.disabled = !hasResult && state.cursor === 0;
  }

  function updateStatusPill() {
    let label = 'idle';
    if (state.running) label = 'running';
    else if (state.result && state.cursor >= state.result.totalTime) label = 'finished';
    else if (state.result) label = 'paused';
    statusPill.textContent = label;
    statusPill.className = `status-pill is-${label}`;
  }

  function lastTickSnapshot() {
    const { result, cursor } = state;
    if (!result || cursor <= 0) return null;
    return result.ticks[Math.min(cursor - 1, result.ticks.length - 1)];
  }

  function tickAnnouncement() {
    const { result, cursor } = state;
    if (!result) return '';
    if (cursor >= result.totalTime) return finishMessage();
    const tick = lastTickSnapshot();
    if (!tick) return 'Ready to run.';
    const ready = tick.ready.length ? tick.ready.join(', ') : 'none';
    return `Tick ${tick.t} to ${tick.t + 1}: CPU ${tick.running || 'idle'}; ready ${ready}.`;
  }

  function renderGantt() {
    const { result, cursor } = state;
    if (!result || !result.processes) {
      gantt.replaceChildren(el('div', { class: 'gantt-empty' },
        el('span', { class: 'eyebrow' }, 'Timeline'),
        el('p', null, state.valid ? 'Press Run or Step to build the schedule.' : 'Fix the workload above to build a timeline.'),
      ));
      gantt.setAttribute('aria-label', 'Scheduling timeline, empty');
      return;
    }

    const max = Math.max(1, result.totalTime);
    const ticks = timeTicks(max);
    const width = Math.max(460, Math.min(880, max * 10 + 58));
    const procOrder = new Map(result.processes.map((p, index) => [p.name, index]));
    const toneOf = (name) => TONE_CLASSES[(procOrder.get(name) ?? 0) % TONE_CLASSES.length];

    const axisTrack = el('div', { class: 'gantt-track gantt-axis-track' },
      ticks.map((tick, index) => el('span', {
        class: `gantt-tick${index === 0 ? ' is-first' : ''}${index === ticks.length - 1 ? ' is-last' : ''}`,
        style: { left: pct(tick, max) },
      }, String(tick))),
    );

    const cpuTrack = el('div', { class: 'gantt-track gantt-cpu-track' });
    const allSegments = [];
    for (const proc of result.processes) {
      for (const seg of proc.segments) allSegments.push({ ...seg, name: proc.name });
    }
    allSegments.sort((a, b) => a.start - b.start);
    for (const seg of allSegments) {
      if (seg.start >= cursor) continue;
      const end = Math.min(seg.end, cursor);
      if (end <= seg.start) continue;
      const widthRatio = (end - seg.start) / max;
      const label = widthRatio >= 0.045 ? seg.name : '';
      cpuTrack.appendChild(el('span', {
        class: `gantt-seg tone-${toneOf(seg.name)}`,
        style: { left: pct(seg.start, max), width: pct(end - seg.start, max) },
        title: `${seg.name}: ${seg.start}–${seg.end}`,
      }, label));
    }
    if (cursor > 0) cpuTrack.appendChild(el('span', { class: 'gantt-cursor', style: { left: pct(cursor, max) }, 'aria-hidden': 'true' }));

    const rows = [
      el('div', { class: 'gantt-row gantt-axis-row' }, el('span', { class: 'gantt-label', 'aria-hidden': 'true' }, ''), axisTrack),
      el('div', { class: 'gantt-row' }, el('span', { class: 'gantt-label is-cpu' }, 'CPU'), cpuTrack),
    ];

    result.processes.forEach((proc, index) => {
      const track = el('div', { class: 'gantt-track gantt-proc-track' });
      for (const seg of proc.segments) {
        if (seg.start >= cursor) continue;
        const end = Math.min(seg.end, cursor);
        if (end <= seg.start) continue;
        track.appendChild(el('span', {
          class: `gantt-seg tone-${TONE_CLASSES[index % TONE_CLASSES.length]}`,
          style: { left: pct(seg.start, max), width: pct(end - seg.start, max) },
          title: `${proc.name}: ${seg.start}–${seg.end}`,
        }));
      }
      if (cursor > 0) track.appendChild(el('span', { class: 'gantt-cursor', style: { left: pct(cursor, max) }, 'aria-hidden': 'true' }));
      rows.push(el('div', { class: 'gantt-row' },
        el('span', { class: 'gantt-label' }, proc.name),
        track,
      ));
    });

    gantt.replaceChildren(el('div', { class: 'gantt-scroll' },
      el('div', { class: 'gantt-inner', style: { minWidth: `${width}px` } }, rows),
    ));
    const cpuNow = cursor > 0 && cursor < max ? lastTickSnapshot() : null;
    gantt.setAttribute('aria-label', `Scheduling timeline for ${POLICY_INFO[result.policy].label}, time 0 to ${result.totalTime}, progress at ${cursor}.${cpuNow ? ` CPU ${cpuNow.running || 'idle'}; ready ${cpuNow.ready.length ? cpuNow.ready.join(', ') : 'none'}.` : ''}`);
  }

  function renderTickStatus() {
    const { result, cursor } = state;
    tickStatus.replaceChildren();
    if (!result) {
      tickStatus.appendChild(el('span', { class: 'lab-hint' }, state.valid
        ? 'Ready. Run animates the schedule; Step advances one tick.'
        : 'Waiting for a valid workload.'));
      return;
    }
    if (cursor >= result.totalTime) {
      tickStatus.appendChild(el('span', { class: 'status-strong' }, 'Finished'));
      tickStatus.appendChild(el('span', { class: 'tick-chip' }, `t = ${result.totalTime}`));
      tickStatus.appendChild(el('span', { class: 'lab-hint' }, 'Metrics and per-process numbers are below.'));
      return;
    }
    if (cursor === 0) {
      tickStatus.appendChild(el('span', { class: 'status-strong' }, 'Not started'));
      tickStatus.appendChild(el('span', { class: 'tick-chip' }, 't = 0'));
      tickStatus.appendChild(el('span', { class: 'lab-hint' }, 'Run or Step to execute tick 0 → 1.'));
      return;
    }
    const tick = lastTickSnapshot();
    if (!tick) return;
    tickStatus.appendChild(el('span', { class: 'tick-chip' }, `t = ${tick.t} → ${tick.t + 1}`));
    tickStatus.appendChild(el('span', { class: `tick-chip ${tick.running ? 'is-cpu' : 'is-idle'}` }, `CPU: ${tick.running || 'idle'}`));
    if (tick.queues) {
      const qLabels = ['Q1', 'Q2', 'Q3'];
      tick.queues.forEach((queue, index) => {
        tickStatus.appendChild(el('span', { class: 'tick-chip' }, `${qLabels[index]}: ${queue.length ? queue.join(', ') : '—'}`));
      });
    } else {
      tickStatus.appendChild(el('span', { class: 'tick-chip' }, `Ready: ${tick.ready.length ? tick.ready.join(', ') : '—'}`));
    }
    if (tick.arrivals.length) tickStatus.appendChild(el('span', { class: 'tick-chip is-arrive' }, `Arrived: ${tick.arrivals.join(', ')}`));
    if (tick.completed.length) tickStatus.appendChild(el('span', { class: 'tick-chip is-arrive' }, `Completed: ${tick.completed.join(', ')}`));
  }

  function refreshGantt() {
    renderGantt();
    renderTickStatus();
    updateStatusPill();
  }

  function refreshMetrics() {
    const { result, cursor } = state;
    const finished = result && cursor >= result.totalTime;
    metricTiles.replaceChildren();
    metricsBody.replaceChildren();
    const tiles = [
      { key: 'avgTurnaround', label: 'Avg turnaround', note: 'completion − arrival' },
      { key: 'avgResponse', label: 'Avg response', note: 'first run − arrival' },
      { key: 'avgWait', label: 'Avg wait', note: 'turnaround − burst' },
    ];
    for (const tile of tiles) {
      metricTiles.appendChild(el('div', { class: 'metric-tile' },
        el('span', { class: 'eyebrow' }, tile.label),
        el('strong', null, finished ? fmt(result.metrics[tile.key]) : '—'),
        el('span', { class: 'metric-note' }, finished ? tile.note : (result ? 'finish the run' : 'no run yet')),
      ));
    }
    if (!finished) {
      metricsBody.appendChild(el('p', { class: 'lab-hint table-placeholder' }, result
        ? 'Finish the run (or press Step through the last tick) to see per-process numbers.'
        : 'Press Run or Step to collect turnaround, response and waiting time for each process.'));
      return;
    }
    const table = el('table', { class: 'data-table run-table' },
      el('caption', { class: 'sr-only' }, `Per-process metrics for ${POLICY_INFO[result.policy].label}`),
      el('thead', null, el('tr', null,
        ['Process', 'Arrive', 'Burst', 'First run', 'Done', 'Turnaround', 'Response', 'Wait'].map((label) => el('th', { scope: 'col' }, label)),
      )),
      el('tbody', null, result.processes.map((proc) => el('tr', null,
        el('th', { scope: 'row' }, proc.name),
        el('td', null, proc.arrival),
        el('td', null, proc.burst),
        el('td', null, proc.firstRun),
        el('td', null, proc.completion),
        el('td', null, proc.turnaround),
        el('td', null, proc.response),
        el('td', null, proc.wait),
      ))),
      el('tfoot', null, el('tr', null,
        el('th', { scope: 'row' }, 'Average'),
        el('td', null, ''),
        el('td', null, ''),
        el('td', null, ''),
        el('td', null, ''),
        el('td', null, fmt(result.metrics.avgTurnaround)),
        el('td', null, fmt(result.metrics.avgResponse)),
        el('td', null, fmt(result.metrics.avgWait)),
      )),
    );
    metricsBody.appendChild(table);
  }

  function renderCompare() {
    compareBody.replaceChildren();
    if (!state.valid || !state.processes) {
      state.compare = [];
      state.best = null;
      compareTitle.textContent = 'No valid workload';
      compareBody.appendChild(el('p', { class: 'lab-hint table-placeholder' }, 'Fix the workload to compare all five policies.'));
      return;
    }
    let rows;
    try {
      rows = comparePolicies(state.processes, state.policy === 'RR' ? state.quantum : state.quantum || 2);
    } catch (err) {
      compareTitle.textContent = 'Comparison unavailable';
      compareBody.appendChild(el('p', { class: 'lab-hint table-placeholder' }, err.message || 'Could not compare policies.'));
      return;
    }
    state.compare = rows;
    state.best = bestByMetric(rows);
    const winners = new Set([...state.best.avgTurnaround.policies, ...state.best.avgResponse.policies, ...state.best.avgWait.policies]);
    compareTitle.textContent = winners.size === 1 ? `${POLICY_INFO[[...winners][0]].label} wins all three here` : 'No single winner';
    const metrics = [
      { key: 'avgTurnaround', label: 'Avg turnaround', short: 'Turn' },
      { key: 'avgResponse', label: 'Avg response', short: 'Resp' },
      { key: 'avgWait', label: 'Avg wait', short: 'Wait' },
    ];
    const table = el('table', { class: 'data-table compare-table' },
      el('caption', { class: 'sr-only' }, 'Average turnaround, response and waiting time for every policy on the current workload'),
      el('thead', null, el('tr', null,
        el('th', { scope: 'col' }, 'Policy'),
        metrics.map((m) => el('th', { scope: 'col', title: m.label }, el('span', { class: 'th-long' }, m.label), el('span', { class: 'th-short' }, m.short))),
      )),
      el('tbody', null, rows.map((row) => el('tr', { class: row.policy === state.policy ? 'is-current' : '' },
        el('th', { scope: 'row' }, el('span', { class: 'policy-name' }, row.label)),
        metrics.map((m) => {
          const isBest = state.best[m.key].policies.includes(row.policy);
          return el('td', {
            class: isBest ? 'is-best' : '',
            title: isBest ? `Lowest ${m.label.toLowerCase()}` : undefined,
          }, fmt(row.metrics[m.key]), isBest ? el('span', { class: 'best-mark', 'aria-label': 'lowest' }, '★') : null);
        }),
      ))),
    );
    compareBody.appendChild(table);
    compareBody.appendChild(el('p', { class: 'lab-hint compare-foot' },
      'Current policy is marked with a left bar. ★ marks the lowest value in a column (ties all get one).'));
  }

  function refreshAll() {
    updatePolicyUI();
    renderRowsStateOnly();
    refreshGantt();
    refreshMetrics();
    renderCompare();
    updateRunButtons();
  }

  // Policy/workload changes should not rebuild text inputs (they would lose focus),
  // only their remove-button disabled state and aria labels.
  function renderRowsStateOnly() {
    const rows = procRows.querySelectorAll('.proc-row');
    rows.forEach((rowEl, index) => {
      const remove = rowEl.querySelector('.row-remove');
      if (remove) {
        remove.disabled = state.rows.length <= 1;
        const name = (state.rows[index] && state.rows[index].name) || '';
        remove.setAttribute('aria-label', `Remove process ${index + 1}${name ? ` (${name})` : ''}`);
      }
    });
    updatePresetButtons();
  }

  // Initial paint
  renderRows();
  validateAll();
  refreshAll();
  announce('Scheduler Lab ready.');

  return function destroy() {
    stopTimer();
  };
}
