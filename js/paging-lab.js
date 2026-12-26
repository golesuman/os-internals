// Page Replacement Lab — UI for js/paging.js.

import {
  ALGORITHMS, ALGORITHM_INFO, REFERENCE_PRESETS, DEFAULT_REFERENCES, DEFAULT_FRAMES, FRAME_OPTIONS,
  parseReferences, formatReferences, simulatePaging, faultMatrix, findAnomaly,
} from './paging.js';

const PLAY_MS = 820;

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

const sameRefs = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const fmtPct = (value) => `${Math.round(value * 100)}%`;

export function mountPagingLab(root, ctx = {}) {
  const reduceMotion = () => (typeof ctx.reducedMotion === 'function' ? ctx.reducedMotion() : window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const announce = (message) => { if (typeof ctx.announce === 'function') ctx.announce(message); };

  const state = {
    refText: formatReferences(DEFAULT_REFERENCES),
    presetId: 'belady',
    references: [...DEFAULT_REFERENCES],
    frames: DEFAULT_FRAMES,
    algorithm: 'FIFO',
    valid: true,
    error: '',
    result: null,
    matrix: null,
    cursor: 0,
    running: false,
    timer: null,
  };

  // ── Skeleton ──────────────────────────────────────────────────────────────
  const refInput = el('input', {
    class: 'input ref-input', id: 'ref-string', type: 'text', value: state.refText, autocomplete: 'off', spellcheck: 'false',
    placeholder: '1, 2, 3, 4, 1, 2, 5, 1, 2, 3, 4, 5',
    'aria-label': 'Page reference string, numbers separated by commas or spaces',
  });
  const presetRow = el('div', { class: 'preset-row', role: 'group', 'aria-label': 'Reference string presets' });
  const presetButtons = REFERENCE_PRESETS.map((preset) => {
    const btn = el('button', {
      class: 'preset-btn', type: 'button', title: preset.note, dataset: { preset: preset.id }, 'aria-pressed': 'false',
    }, preset.label);
    btn.addEventListener('click', () => loadPreset(preset.id));
    return btn;
  });
  presetButtons.forEach((btn) => presetRow.appendChild(btn));

  const framesGroup = el('div', { class: 'segmented frames-tabs', role: 'radiogroup', 'aria-label': 'Number of frames' });
  const frameInputs = FRAME_OPTIONS.map((count) => {
    const input = el('input', { type: 'radio', name: 'paging-frames', value: String(count), checked: count === state.frames });
    input.addEventListener('change', () => {
      if (!input.checked) return;
      state.frames = count;
      resetPlayback();
      reloadResult();
      refreshAll(true);
      announce(`${count} frames. Faults will update.`);
    });
    framesGroup.appendChild(el('label', { class: 'seg-option' }, input, el('span', null, `${count} frames`)));
    return input;
  });

  const algoGroup = el('div', { class: 'segmented algo-tabs', role: 'radiogroup', 'aria-label': 'Replacement algorithm' });
  const algoInputs = ALGORITHMS.map((algorithm) => {
    const input = el('input', { type: 'radio', name: 'paging-algo', value: algorithm, checked: algorithm === state.algorithm });
    input.addEventListener('change', () => {
      if (!input.checked) return;
      state.algorithm = algorithm;
      resetPlayback();
      reloadResult();
      refreshAll(true);
      announce(`${ALGORITHM_INFO[algorithm].name} selected.`);
    });
    algoGroup.appendChild(el('label', { class: 'seg-option' }, input, el('span', null, ALGORITHM_INFO[algorithm].label)));
    return input;
  });
  const algoDesc = el('p', { class: 'lab-hint policy-desc', id: 'algo-desc' });
  const errorBox = el('div', { class: 'form-error', id: 'paging-error', role: 'alert', hidden: true });

  const stepBtn = el('button', { class: 'btn', id: 'paging-step', type: 'button' }, 'Step');
  const playBtn = el('button', { class: 'btn btn-primary', id: 'paging-play', type: 'button' }, 'Play');
  const resetBtn = el('button', { class: 'btn btn-ghost', id: 'paging-reset', type: 'button' }, 'Reset');
  const controlsRow = el('div', { class: 'run-controls paging-controls' },
    el('div', { class: 'run-buttons' }, playBtn, stepBtn, resetBtn),
    el('span', { class: 'lab-hint' }, 'Play steps automatically. Reset returns to the start of the reference string.'),
  );

  const controlsCard = el('section', { class: 'lab-card paging-controls-card', 'aria-label': 'Reference string and algorithm' },
    el('div', { class: 'field-block' },
      el('label', { class: 'eyebrow field-label', for: 'ref-string' }, 'Reference string'),
      refInput,
      el('div', { class: 'preset-wrap' }, presetRow),
      el('span', { class: 'lab-hint' }, 'Editable: page numbers 0–99, separated by commas or spaces, up to 40 accesses.'),
    ),
    el('div', { class: 'paging-options' },
      el('div', { class: 'option-block' },
        el('span', { class: 'eyebrow field-label' }, 'Frames'),
        framesGroup,
      ),
      el('div', { class: 'option-block' },
        el('span', { class: 'eyebrow field-label' }, 'Algorithm'),
        algoGroup,
      ),
    ),
    algoDesc,
    errorBox,
    controlsRow,
  );

  const refStrip = el('div', { class: 'ref-strip', id: 'ref-strip', 'aria-label': 'Reference string with access history' });
  const accessBanner = el('div', { class: 'access-banner', id: 'access-banner' });
  const framesWrap = el('div', { class: 'paging-frames', id: 'paging-frames' });
  const counters = el('div', { class: 'frame-counters paging-counters', id: 'paging-counters' });
  const stage = el('div', { class: 'paging-stage', id: 'paging-stage', role: 'img', 'aria-label': 'Page replacement frames, empty' }, framesWrap);
  const playState = el('span', { class: 'status-pill is-idle', id: 'paging-state' }, 'idle');
  const stageHint = el('p', { class: 'lab-hint stage-hint', id: 'paging-hint' });
  const playbackCard = el('section', { class: 'lab-card playback-card', 'aria-label': 'Playback' },
    el('div', { class: 'lab-card-head' },
      el('span', { class: 'eyebrow' }, 'Playback'),
      playState,
    ),
    refStrip,
    stage,
    el('div', { class: 'paging-readout' }, accessBanner, counters),
    stageHint,
  );

  const matrixBody = el('div', { class: 'table-wrap', id: 'matrix-wrap' });
  const matrixCard = el('section', { class: 'lab-card matrix-card', 'aria-labelledby': 'matrix-title' },
    el('div', { class: 'lab-card-head' }, el('span', { class: 'eyebrow' }, 'Compare all')),
    el('h2', { class: 'lab-card-title', id: 'matrix-title' }, 'Faults by algorithm & frames'),
    matrixBody,
    el('p', { class: 'lab-hint' }, 'Fault count for the current reference string at 3, 4 and 5 frames. Fewer faults is better; the current algorithm and frame count are marked.'),
  );

  const beladyCallout = el('section', { class: 'lab-card belady-card', id: 'belady-callout', 'aria-label': 'Belady anomaly' });
  const legendCard = el('section', { class: 'lab-card legend-card', 'aria-label': 'How to read this lab' },
    el('div', { class: 'lab-card-head' }, el('span', { class: 'eyebrow' }, 'How to read it')),
    el('ul', { class: 'lab-notes' },
      el('li', null, 'A hit keeps the resident set unchanged. A miss loads the page and, when all frames are full, evicts one victim.'),
      el('li', null, 'FIFO evicts the oldest load. LRU evicts the least recently used page. Clock clears reference bits as its hand sweeps. OPT looks into the future.'),
      el('li', null, 'Clock slots show their reference bit R and the hand position. A 1 gets a second chance; the first 0 is replaced.'),
      el('li', null, 'Fault rate = faults ÷ accesses. OPT is an offline lower bound, not a policy you can deploy.'),
    ),
  );

  const layout = el('div', { class: 'lab-layout paging-layout' },
    el('div', { class: 'lab-main' }, controlsCard, playbackCard),
    el('aside', { class: 'lab-side', 'aria-label': 'Comparison and legend' }, matrixCard, beladyCallout, legendCard),
  );

  const page = el('section', { class: 'lab-page', 'aria-labelledby': 'paging-title' },
    el('header', { class: 'page-head' },
      el('span', { class: 'eyebrow' }, 'Playground · Virtual memory'),
      el('h1', { id: 'paging-title' }, 'Page Replacement Lab'),
      el('p', { class: 'page-sub' }, 'Step through a reference string with FIFO, LRU, Clock or OPT. Watch frames fill, hits and misses land, and Belady’s anomaly appear when you add a frame.'),
    ),
    layout,
  );

  root.replaceChildren(page);

  // ── Validation and loading ────────────────────────────────────────────────

  function setError(message) {
    state.error = message || '';
    errorBox.textContent = state.error;
    errorBox.hidden = !state.error;
  }

  function validateReferences() {
    try {
      const refs = parseReferences(state.refText);
      state.references = refs;
      const match = REFERENCE_PRESETS.find((preset) => sameRefs(preset.references, refs));
      state.presetId = match ? match.id : null;
      state.valid = true;
      setError('');
      return true;
    } catch (err) {
      state.valid = false;
      state.references = [];
      state.result = null;
      state.matrix = null;
      state.presetId = null;
      setError(err.message || 'Check the reference string.');
      return false;
    }
  }

  function reloadResult() {
    state.result = null;
    state.matrix = null;
    if (!state.valid || !state.references.length) return;
    try {
      state.result = simulatePaging(state.references, state.frames, state.algorithm);
      state.matrix = faultMatrix(state.references, FRAME_OPTIONS);
    } catch (err) {
      state.valid = false;
      state.result = null;
      state.matrix = null;
      setError(err.message || 'Could not simulate this reference string.');
    }
  }

  function referencesChanged() {
    stopTimer();
    state.running = false;
    state.cursor = 0;
    validateReferences();
    reloadResult();
    refreshAll(true);
  }

  refInput.addEventListener('input', () => {
    state.refText = refInput.value;
    referencesChanged();
  });

  function updatePresetButtons() {
    presetButtons.forEach((btn) => {
      const active = btn.dataset.preset === state.presetId;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  }

  function loadPreset(id) {
    const preset = REFERENCE_PRESETS.find((entry) => entry.id === id);
    if (!preset) return;
    stopTimer();
    state.running = false;
    state.refText = formatReferences(preset.references);
    refInput.value = state.refText;
    state.presetId = preset.id;
    state.cursor = 0;
    validateReferences();
    reloadResult();
    refreshAll(true);
    announce(`Preset loaded: ${preset.label}. ${preset.note}`);
    if (ctx.toast) ctx.toast(`${preset.label} loaded`);
  }

  // ── Playback ──────────────────────────────────────────────────────────────

  function stopTimer() {
    if (state.timer) clearTimeout(state.timer);
    state.timer = null;
  }

  function resetPlayback() {
    stopTimer();
    state.running = false;
    state.cursor = 0;
  }

  function currentStep() {
    if (!state.result || state.cursor <= 0) return null;
    return state.result.steps[state.cursor - 1] || null;
  }

  function stepSummary(step) {
    const index = step.index;
    const total = state.result.references.length;
    let text = `Access ${index + 1} of ${total}: page ${step.page} ${step.hit ? 'hit' : 'miss'}.`;
    if (!step.hit) text += ` Faults ${step.faultCount}.`;
    if (step.evicted != null) text += ` Evicted page ${step.evicted}.`;
    return text;
  }

  function finishSummary() {
    const r = state.result;
    return `${ALGORITHM_INFO[r.algorithm].label} with ${r.frames} frames: ${r.faults} faults and ${r.hits} hits on ${r.accesses} accesses (${fmtPct(r.faultRate)} fault rate).`;
  }

  function finishPlayback() {
    stopTimer();
    state.running = false;
    refreshPlayback();
    announce(finishSummary());
  }

  function timerDelay() {
    return PLAY_MS;
  }

  function scheduleTimer() {
    stopTimer();
    if (!state.running) return;
    state.timer = setTimeout(() => {
      if (!state.running || !state.result) return;
      if (state.cursor >= state.result.accesses) { finishPlayback(); return; }
      state.cursor += 1;
      if (state.cursor >= state.result.accesses) {
        finishPlayback();
      } else {
        refreshPlayback();
        scheduleTimer();
      }
    }, timerDelay());
  }

  function startPlayback() {
    if (!state.valid || !state.result) return;
    if (reduceMotion()) {
      state.cursor = state.result.accesses;
      finishPlayback();
      return;
    }
    state.running = true;
    refreshPlayback();
    scheduleTimer();
  }

  function doPlay() {
    if (!state.valid || !state.result) return;
    if (state.running) {
      stopTimer();
      state.running = false;
      refreshPlayback();
      return;
    }
    if (state.cursor >= state.result.accesses) state.cursor = 0;
    startPlayback();
  }

  function doStep() {
    if (!state.valid || !state.result) return;
    if (state.running) {
      stopTimer();
      state.running = false;
    }
    if (state.cursor >= state.result.accesses) {
      refreshPlayback();
      return;
    }
    state.cursor += 1;
    if (state.cursor >= state.result.accesses) {
      finishPlayback();
      return;
    }
    refreshPlayback();
    const step = currentStep();
    if (step) announce(stepSummary(step));
  }

  playBtn.addEventListener('click', doPlay);
  stepBtn.addEventListener('click', doStep);
  resetBtn.addEventListener('click', () => {
    resetPlayback();
    refreshPlayback();
    announce('Playback reset to the start of the reference string.');
  });

  // ── Rendering ─────────────────────────────────────────────────────────────

  function updateControls() {
    const hasResult = Boolean(state.result);
    const len = hasResult ? state.result.accesses : 0;
    const atEnd = hasResult && state.cursor >= len;
    playBtn.textContent = state.running ? 'Pause' : atEnd ? 'Replay' : 'Play';
    playBtn.disabled = !state.valid || !hasResult;
    stepBtn.disabled = !state.valid || !hasResult || atEnd;
    resetBtn.disabled = !hasResult || (state.cursor === 0 && !state.running);
    algoDesc.textContent = ALGORITHM_INFO[state.algorithm].blurb;
  }

  function renderRefStrip() {
    refStrip.replaceChildren();
    if (!state.valid || !state.result) {
      refStrip.appendChild(el('span', { class: 'lab-hint' }, 'The reference string will appear here.'));
      return;
    }
    const steps = state.result.steps;
    state.result.references.forEach((page, index) => {
      const executed = index < state.cursor;
      const step = steps[index];
      let cls = 'ref-chip';
      if (index === state.cursor - 1) cls += ' is-current';
      if (executed) cls += step.hit ? ' is-hit' : ' is-miss';
      if (!executed) cls += ' is-upcoming';
      refStrip.appendChild(el('span', {
        class: cls,
        title: `Access ${index + 1}: page ${page}${executed ? (step.hit ? ' · hit' : ' · miss') : ''}`,
      },
        el('span', { class: 'ref-no' }, String(index + 1)),
        el('span', { class: 'ref-page' }, String(page)),
      ));
    });
  }

  function slotBadges(step, index, bits, hand) {
    const badges = [];
    if (step && index === step.frameIndex) {
      if (step.hit) badges.push(el('span', { class: 'slot-badge is-good' }, 'hit'));
      else if (step.evicted != null) badges.push(el('span', { class: 'slot-badge is-bad' }, `replaced ${step.evicted}`));
      else badges.push(el('span', { class: 'slot-badge is-accent' }, 'loaded'));
    }
    if (state.algorithm === 'Clock' && bits) {
      badges.push(el('span', { class: 'slot-badge slot-bit' }, `R=${bits[index]}`));
      if (index === hand) badges.push(el('span', { class: 'slot-badge slot-hand' }, 'hand'));
    }
    return badges;
  }

  function renderStage() {
    const step = currentStep();
    const r = state.result;
    const frames = r && step ? step.frames : Array(r ? r.frames : state.frames).fill(null);
    const bits = state.algorithm === 'Clock' ? (step && step.bits ? step.bits : Array(frames.length).fill(0)) : null;
    const hand = state.algorithm === 'Clock' ? (step && step.hand != null ? step.hand : 0) : null;

    // Frames
    framesWrap.replaceChildren();
    frames.forEach((page, index) => {
      let cls = 'frame-slot';
      if (page == null) cls += ' is-empty';
      if (step && index === step.frameIndex) cls += step.hit ? ' is-hit' : ' is-new';
      const slot = el('div', { class: cls },
        el('span', { class: 'slot-index' }, `frame ${index}`),
        el('span', { class: 'slot-page' }, page == null ? '—' : String(page)),
        el('span', { class: 'slot-badges' }, slotBadges(step, index, bits, hand)),
      );
      framesWrap.appendChild(slot);
    });

    // Access banner
    accessBanner.replaceChildren();
    accessBanner.className = 'access-banner';
    if (!r) {
      accessBanner.appendChild(el('span', { class: 'eyebrow' }, 'Waiting'));
      accessBanner.appendChild(el('span', { class: 'lab-hint' }, 'Fix the reference string to step through accesses.'));
    } else if (!step) {
      accessBanner.appendChild(el('span', { class: 'eyebrow' }, 'Ready'));
      accessBanner.appendChild(el('span', { class: 'access-page' }, `first access: page ${r.references[0]}`));
      accessBanner.appendChild(el('span', { class: 'lab-hint' }, `Press Step or Play. ${r.frames} frames, ${ALGORITHM_INFO[r.algorithm].label}.`));
    } else {
      accessBanner.classList.add(step.hit ? 'is-hit' : 'is-miss');
      accessBanner.appendChild(el('span', { class: 'eyebrow' }, `access ${step.index + 1} of ${r.accesses}`));
      accessBanner.appendChild(el('span', { class: 'access-page' }, `page ${step.page}`));
      accessBanner.appendChild(el('span', { class: 'access-verdict' }, step.hit ? 'HIT' : 'MISS'));
      if (step.evicted != null) accessBanner.appendChild(el('span', { class: 'access-evicted' }, `evicted page ${step.evicted}`));
      else if (!step.hit) accessBanner.appendChild(el('span', { class: 'lab-hint' }, `loaded into frame ${step.frameIndex}`));
    }

    // Counters
    counters.replaceChildren();
    const faults = step ? step.faultCount : 0;
    const hits = step ? step.hitCount : 0;
    const done = state.cursor;
    const rate = done > 0 ? faults / done : 0;
    counters.appendChild(el('span', { class: 'counter-chip is-bad' }, `faults ${faults}`));
    counters.appendChild(el('span', { class: 'counter-chip is-good' }, `hits ${hits}`));
    counters.appendChild(el('span', { class: 'counter-chip' }, `fault rate ${done > 0 ? fmtPct(rate) : '—'}`));

    // Hints and status
    stageHint.textContent = ALGORITHM_INFO[state.algorithm].label === 'OPT'
      ? 'OPT is offline: it chooses the victim whose next use is furthest away, so it is a lower bound rather than a deployable policy.'
      : `${ALGORITHM_INFO[state.algorithm].name}. ${ALGORITHM_INFO[state.algorithm].blurb}`;

    let statusText = 'idle';
    let statusClass = 'is-idle';
    if (r) {
      if (state.running) { statusText = 'playing'; statusClass = 'is-running'; }
      else if (state.cursor >= r.accesses) { statusText = 'finished'; statusClass = 'is-finished'; }
      else if (step) { statusText = step.hit ? 'hit' : 'miss'; statusClass = step.hit ? 'is-hit' : 'is-miss'; }
    }
    playState.textContent = statusText;
    playState.className = `status-pill ${statusClass}`;

    // Accessible summary
    if (!r) {
      stage.setAttribute('aria-label', 'Page replacement frames, waiting for a valid reference string.');
    } else {
      const frameText = frames.map((page, index) => `frame ${index}: ${page == null ? 'empty' : `page ${page}${bits ? `, reference bit ${bits[index]}${index === hand ? ', hand here' : ''}` : ''}`}`).join('; ');
      stage.setAttribute('aria-label', step
        ? `Access ${step.index + 1}: page ${step.page} ${step.hit ? 'hit' : 'miss'}${step.evicted != null ? `, evicted page ${step.evicted}` : ''}. ${frameText}. Faults ${faults}, hits ${hits}.`
        : `${ALGORITHM_INFO[r.algorithm].label} with ${r.frames} frames, before the first access. ${frameText}.`);
    }
  }

  function refreshPlayback() {
    renderRefStrip();
    renderStage();
    updateControls();
  }

  function renderMatrix() {
    matrixBody.replaceChildren();
    if (!state.valid || !state.matrix) {
      matrixBody.appendChild(el('p', { class: 'lab-hint table-placeholder' }, 'Fix the reference string to compare algorithms.'));
      return;
    }
    const matrix = state.matrix;
    const bestByFrame = {};
    for (const count of matrix.frames) {
      bestByFrame[count] = Math.min(...matrix.rows.map((row) => row.faultsByFrame[count]));
    }
    const table = el('table', { class: 'data-table matrix-table' },
      el('caption', { class: 'sr-only' }, 'Fault counts for every algorithm at 3, 4 and 5 frames'),
      el('thead', null, el('tr', null,
        el('th', { scope: 'col' }, 'Algorithm'),
        matrix.frames.map((count) => el('th', {
          scope: 'col',
          class: count === state.frames ? 'is-current-col' : '',
        }, `${count} frames`)),
      )),
      el('tbody', null, matrix.rows.map((row) => el('tr', { class: row.algorithm === state.algorithm ? 'is-current' : '' },
        el('th', { scope: 'row' }, row.label),
        matrix.frames.map((count) => {
          const value = row.faultsByFrame[count];
          const isBest = value === bestByFrame[count];
          const classes = [];
          if (isBest) classes.push('is-best');
          if (count === state.frames) classes.push('is-current-col');
          return el('td', {
            class: classes.join(' '),
            title: isBest ? 'Fewest faults at this frame count' : undefined,
          }, String(value), isBest ? el('span', { class: 'best-mark', 'aria-label': 'lowest' }, '★') : null);
        }),
      ))),
    );
    matrixBody.appendChild(table);
    matrixBody.appendChild(el('p', { class: 'lab-hint compare-foot' }, 'Current algorithm has a left bar; the current frame column is tinted. ★ marks the lowest faults in each column.'));
  }

  function renderBelady() {
    beladyCallout.replaceChildren();
    if (!state.valid || !state.matrix) {
      beladyCallout.className = 'lab-card belady-card';
      beladyCallout.appendChild(el('div', { class: 'lab-card-head' }, el('span', { class: 'eyebrow' }, 'Belady anomaly')));
      beladyCallout.appendChild(el('p', { class: 'lab-hint' }, 'Fix the reference string to check for Belady’s anomaly.'));
      return;
    }
    const matrix = state.matrix;
    const anomaly = findAnomaly(state.references, 'FIFO', FRAME_OPTIONS);
    if (anomaly) {
      const lru = matrix.rows.find((row) => row.algorithm === 'LRU');
      const lruFrom = lru.faultsByFrame[anomaly.from];
      const lruTo = lru.faultsByFrame[anomaly.to];
      beladyCallout.className = 'lab-card belady-card is-live';
      beladyCallout.appendChild(el('div', { class: 'lab-card-head' },
        el('span', { class: 'eyebrow' }, 'Belady anomaly · live'),
        el('span', { class: 'status-pill is-warn' }, 'FIFO'),
      ));
      beladyCallout.appendChild(el('h2', { class: 'lab-card-title' }, 'More frames, more faults'));
      beladyCallout.appendChild(el('p', { class: 'belady-text' },
        `FIFO goes ${anomaly.fromFaults} faults at ${anomaly.from} frames → ${anomaly.toFaults} faults at ${anomaly.to} frames, while LRU goes ${lruFrom} → ${lruTo}. Extra memory changed FIFO’s eviction order and evicted pages it would soon reuse.`,
      ));
      beladyCallout.appendChild(el('p', { class: 'lab-hint' }, 'Switch frames between 3 and 4 to watch the fault count move the wrong way. LRU never does this: its resident set with N frames is a subset of its set with N+1.'));
    } else {
      beladyCallout.className = 'lab-card belady-card';
      beladyCallout.appendChild(el('div', { class: 'lab-card-head' }, el('span', { class: 'eyebrow' }, 'Belady anomaly')));
      beladyCallout.appendChild(el('h2', { class: 'lab-card-title' }, 'FIFO can get worse with more memory'));
      beladyCallout.appendChild(el('p', { class: 'belady-text' },
        'Load the Belady preset and switch from 3 to 4 frames: FIFO climbs from 9 faults to 10, while LRU falls from 10 to 8. FIFO’s resident set with 3 frames is not a subset of its set with 4, so a larger cache can evict a page it would have kept.',
      ));
      const tryBtn = el('button', { class: 'btn btn-sm', type: 'button' }, 'Load Belady preset');
      tryBtn.addEventListener('click', () => loadPreset('belady'));
      beladyCallout.appendChild(el('div', { class: 'belady-action' }, tryBtn));
    }
  }

  function refreshAll(withMatrix = true) {
    updatePresetButtons();
    refreshPlayback();
    if (withMatrix) {
      renderMatrix();
      renderBelady();
    }
  }

  // Initial paint
  validateReferences();
  reloadResult();
  refreshAll(true);
  announce('Page Replacement Lab ready.');

  return function destroy() {
    stopTimer();
  };
}
