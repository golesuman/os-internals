// Pure, node-safe CPU scheduling model for the Scheduler Lab.
// No DOM, no browser globals. Ticks are unit-time integer slices.

export const POLICIES = ['FCFS', 'SJF', 'STCF', 'RR', 'MLFQ'];

export const POLICY_INFO = {
  FCFS: {
    label: 'FCFS',
    name: 'First-Come, First-Served',
    blurb: 'Run each job to completion in arrival order. Simple, but short jobs can sit behind a long one (the convoy effect).',
  },
  SJF: {
    label: 'SJF',
    name: 'Shortest Job First',
    blurb: 'Non-preemptive. When the CPU frees up, run the ready job with the smallest burst. Great average turnaround, but needs future knowledge.',
  },
  STCF: {
    label: 'STCF',
    name: 'Shortest Time-to-Completion First',
    blurb: 'Preemptive shortest-remaining-time. A newcomer with less work left than the running job takes the CPU immediately.',
  },
  RR: {
    label: 'RR',
    name: 'Round Robin',
    blurb: 'Rotate ready jobs through a fixed quantum. Smaller quanta improve response time at the cost of more switches.',
  },
  MLFQ: {
    label: 'MLFQ',
    name: 'Multi-Level Feedback Queue',
    blurb: 'Three queues: an 8-tick slice, a 16-tick slice, then plain FIFO. A priority boost every 50 ticks pulls long jobs back up.',
  },
};

export const MLFQ_SLICES = [8, 16, Infinity];
export const MLFQ_BOOST_EVERY = 50;

export const PRESETS = [
  {
    id: 'convoy',
    label: 'Convoy',
    note: 'Three short jobs stuck behind a 40-tick job.',
    processes: [
      { name: 'A', arrival: 0, burst: 40 },
      { name: 'B', arrival: 1, burst: 3 },
      { name: 'C', arrival: 2, burst: 3 },
      { name: 'D', arrival: 3, burst: 2 },
    ],
  },
  {
    id: 'interactive',
    label: 'Interactive mix',
    note: 'A spread of short, interactive jobs and one medium batch job.',
    processes: [
      { name: 'A', arrival: 0, burst: 18 },
      { name: 'B', arrival: 1, burst: 4 },
      { name: 'C', arrival: 2, burst: 2 },
      { name: 'D', arrival: 5, burst: 1 },
      { name: 'E', arrival: 8, burst: 3 },
    ],
  },
  {
    id: 'mlfq',
    label: 'MLFQ mix',
    note: 'A long CPU-bound job alongside short arrivals — watch queues demote and boost.',
    processes: [
      { name: 'A', arrival: 0, burst: 45 },
      { name: 'B', arrival: 1, burst: 4 },
      { name: 'C', arrival: 2, burst: 3 },
      { name: 'D', arrival: 6, burst: 1 },
      { name: 'E', arrival: 12, burst: 6 },
    ],
  },
  {
    id: 'classic',
    label: 'Classic trio',
    note: 'A(0,24), B(1,3), C(2,3) — the standard FCFS versus SJF comparison.',
    processes: [
      { name: 'A', arrival: 0, burst: 24 },
      { name: 'B', arrival: 1, burst: 3 },
      { name: 'C', arrival: 2, burst: 3 },
    ],
  },
];

function fail(message) {
  throw new Error(message);
}

/** Validate and return a clean copy of the process list. Throws on bad input. */
export function normalizeProcesses(processes) {
  if (!Array.isArray(processes) || processes.length === 0) fail('Add at least one process.');
  const seen = new Set();
  return processes.map((p, index) => {
    if (!p || typeof p !== 'object') fail(`Process ${index + 1} is missing.`);
    const name = String(p.name ?? '').trim();
    if (!name) fail(`Process ${index + 1} needs a name.`);
    if (seen.has(name)) fail(`Process names must be unique (duplicate: ${name}).`);
    seen.add(name);
    const arrival = Number(p.arrival);
    const burst = Number(p.burst);
    if (!Number.isInteger(arrival) || arrival < 0) fail(`${name}: arrival must be a whole number, 0 or more.`);
    if (!Number.isInteger(burst) || burst < 1) fail(`${name}: burst must be a whole number, at least 1.`);
    return { name, arrival, burst };
  });
}

function average(values) {
  if (!values.length) return 0;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function emptySnapshot(t, arrivals = []) {
  return { t, running: null, ready: [], arrivals, completed: [] };
}

/**
 * Simulate one scheduling policy tick by tick.
 *
 * @param {Array<{name:string, arrival:number, burst:number}>} input
 * @param {'FCFS'|'SJF'|'STCF'|'RR'|'MLFQ'} policy
 * @param {{quantum?: number}} [options]
 */
export function simulate(input, policy = 'FCFS', options = {}) {
  if (!POLICIES.includes(policy)) fail(`Unknown policy: ${policy}`);
  const clean = normalizeProcesses(input);
  const quantum = policy === 'RR' ? Number(options.quantum ?? 2) : 0;
  if (policy === 'RR' && (!Number.isInteger(quantum) || quantum < 1)) {
    fail('Round Robin needs a whole-number quantum of at least 1.');
  }

  const procs = clean.map((p, idx) => ({
    ...p,
    idx,
    remaining: p.burst,
    firstRun: null,
    completion: null,
    segments: [],
    status: 'future',
  }));

  const byArrival = new Map();
  for (const p of procs) {
    if (!byArrival.has(p.arrival)) byArrival.set(p.arrival, []);
    byArrival.get(p.arrival).push(p);
  }
  const arrivalsAt = (t) => byArrival.get(t) || [];

  const events = [];
  const ticks = [];
  let t = 0;
  let completedCount = 0;
  let finishedAt = new Map();

  const openSegment = (p, start) => {
    const last = p.segments[p.segments.length - 1];
    if (last && last.end === start) last.end = start + 1;
    else p.segments.push({ start, end: start + 1 });
  };
  const addArrival = (p) => {
    if (p.status === 'future') p.status = 'ready';
  };
  const startRun = (p) => {
    if (p.firstRun === null) p.firstRun = t;
    p.status = 'running';
    events.push({ t, type: 'run', name: p.name });
  };
  const finishRun = (p, end) => {
    p.completion = end;
    p.status = 'done';
    p.remaining = 0;
    completedCount += 1;
    finishedAt.set(end, [...(finishedAt.get(end) || []), p.name]);
    events.push({ t: end, type: 'finish', name: p.name });
  };
  const snapshot = (running, ready, queues) => {
    const tick = {
      t,
      running: running ? running.name : null,
      ready: ready ? ready.map((p) => p.name) : [],
      arrivals: arrivalsAt(t).map((p) => p.name),
      completed: finishedAt.get(t) || [],
    };
    if (queues) tick.queues = queues.map((q) => q.map((p) => p.name));
    ticks.push(tick);
  };

  const n = procs.length;
  const totalBurst = procs.reduce((sum, p) => sum + p.burst, 0);
  // Guard against accidental non-progress; valid inputs always finish well before this.
  const tickLimit = totalBurst + Math.max(0, ...procs.map((p) => p.arrival)) + 10;

  if (policy === 'FCFS' || policy === 'SJF' || policy === 'STCF') {
    const ready = [];
    let current = null;
    let idle = 0;

    const readyRank = (a, b) => {
      if (policy === 'SJF') return (a.burst - b.burst) || (a.arrival - b.arrival) || (a.idx - b.idx);
      if (policy === 'STCF') return (a.remaining - b.remaining) || (a.arrival - b.arrival) || (a.idx - b.idx);
      return a.idx - b.idx;
    };

    while (completedCount < n) {
      if (t > tickLimit) fail('Simulation did not converge.');
      const arriving = arrivalsAt(t);
      for (const p of arriving) {
        addArrival(p);
        ready.push(p);
        events.push({ t, type: 'arrive', name: p.name });
      }

      if (current && policy === 'STCF' && ready.length) {
        const best = ready.reduce((a, b) => (readyRank(b, a) < 0 ? b : a));
        if (best.remaining < current.remaining) {
          events.push({ t, type: 'preempt', name: current.name, by: best.name });
          current.status = 'ready';
          ready.push(current);
          current = null;
        }
      }

      if (!current) {
        if (ready.length) {
          let pickIdx = 0;
          if (policy === 'SJF' || policy === 'STCF') {
            for (let i = 1; i < ready.length; i += 1) {
              if (readyRank(ready[i], ready[pickIdx]) < 0) pickIdx = i;
            }
          }
          current = ready.splice(pickIdx, 1)[0];
          startRun(current);
        } else {
          idle += 1;
          snapshot(null, []);
          t += 1;
          continue;
        }
      }

      const readyForView = policy === 'FCFS' ? ready : [...ready].sort(readyRank);
      snapshot(current, readyForView);
      openSegment(current, t);
      current.remaining -= 1;
      t += 1;

      if (current.remaining === 0) {
        finishRun(current, t);
        current = null;
      }
    }
    return buildResult(procs, policy, quantum, events, ticks, t, idle, totalBurst);
  }

  if (policy === 'RR') {
    const ready = [];
    let current = null;
    let sliceLeft = 0;
    let idle = 0;

    while (completedCount < n) {
      if (t > tickLimit) fail('Simulation did not converge.');
      const arriving = arrivalsAt(t);
      for (const p of arriving) {
        addArrival(p);
        ready.push(p);
        events.push({ t, type: 'arrive', name: p.name });
      }

      if (current && sliceLeft === 0) {
        // The quantum expired at this boundary. New arrivals joined first; the
        // preempted job goes to the tail behind them.
        if (ready.length) {
          events.push({ t, type: 'quantum', name: current.name });
          current.status = 'ready';
          ready.push(current);
          current = null;
        } else {
          sliceLeft = quantum;
        }
      }

      if (!current) {
        if (ready.length) {
          current = ready.shift();
          sliceLeft = quantum;
          startRun(current);
        } else {
          idle += 1;
          snapshot(null, []);
          t += 1;
          continue;
        }
      }

      snapshot(current, ready);
      openSegment(current, t);
      current.remaining -= 1;
      sliceLeft -= 1;
      t += 1;

      if (current.remaining === 0) {
        finishRun(current, t);
        current = null;
        sliceLeft = 0;
      }
    }
    return buildResult(procs, policy, quantum, events, ticks, t, idle, totalBurst);
  }

  // MLFQ: three queues (8, 16, FIFO) and a boost every 50 ticks.
  const queues = [[], [], []];
  let current = null;
  let idle = 0;

  const flattenReady = () => [...queues[0], ...queues[1], ...queues[2]];

  while (completedCount < n) {
    if (t > tickLimit) fail('Simulation did not converge.');
    const arriving = arrivalsAt(t);
    for (const p of arriving) {
      addArrival(p);
      p.level = 0;
      p.sliceLeft = MLFQ_SLICES[0];
      queues[0].push(p);
      events.push({ t, type: 'arrive', name: p.name });
    }

    if (t > 0 && t % MLFQ_BOOST_EVERY === 0) {
      // Pull every unfinished job back to the top queue, current first.
      const ordered = [];
      const pushUnique = (p) => {
        if (p && !ordered.includes(p)) ordered.push(p);
      };
      pushUnique(current);
      for (const q of queues) for (const p of q) pushUnique(p);
      // A running job is not in a ready queue: it keeps the CPU with a fresh
      // slice and sits ahead of the boosted queue.
      queues[0] = ordered.filter((p) => p !== current);
      queues[1] = [];
      queues[2] = [];
      for (const p of ordered) {
        p.level = 0;
        p.sliceLeft = MLFQ_SLICES[0];
      }
      events.push({ t, type: 'boost', names: ordered.map((p) => p.name) });
    }

    const highest = () => (queues[0].length ? 0 : queues[1].length ? 1 : queues[2].length ? 2 : -1);
    const hi = highest();

    if (current) {
      if (hi !== -1 && hi < current.level) {
        events.push({ t, type: 'preempt', name: current.name, by: queues[hi][0].name });
        current.status = 'ready';
        queues[current.level].unshift(current);
        current = null;
      }
    }

    if (!current) {
      const level = highest();
      if (level !== -1) {
        current = queues[level].shift();
        current.status = 'running';
        current.level = level;
        startRun(current);
      } else {
        idle += 1;
        snapshot(null, [], queues);
        t += 1;
        continue;
      }
    }

    snapshot(current, flattenReady(), queues);
    openSegment(current, t);
    current.remaining -= 1;
    if (current.level < 2) current.sliceLeft -= 1;
    t += 1;

    if (current.remaining === 0) {
      finishRun(current, t);
      current = null;
    } else if (current.level < 2 && current.sliceLeft === 0) {
      const from = current.level;
      current.level = from + 1;
      current.status = 'ready';
      current.sliceLeft = MLFQ_SLICES[current.level];
      queues[current.level].push(current);
      events.push({ t, type: 'demote', name: current.name, from, to: current.level });
      current = null;
    }
  }
  return buildResult(procs, policy, quantum, events, ticks, t, idle, totalBurst);
}

function buildResult(procs, policy, quantum, events, ticks, totalTime, idle, totalBurst) {
  const processes = procs.map((p) => ({
    name: p.name,
    arrival: p.arrival,
    burst: p.burst,
    firstRun: p.firstRun,
    completion: p.completion,
    turnaround: p.completion - p.arrival,
    response: p.firstRun - p.arrival,
    wait: p.completion - p.arrival - p.burst,
    segments: p.segments.map((seg) => ({ ...seg })),
  }));

  const metrics = {
    avgTurnaround: average(processes.map((p) => p.turnaround)),
    avgResponse: average(processes.map((p) => p.response)),
    avgWait: average(processes.map((p) => p.wait)),
    totalTurnaround: processes.reduce((sum, p) => sum + p.turnaround, 0),
    totalResponse: processes.reduce((sum, p) => sum + p.response, 0),
    totalWait: processes.reduce((sum, p) => sum + p.wait, 0),
  };

  const finalTick = {
    t: totalTime,
    running: null,
    ready: [],
    arrivals: [],
    completed: [...new Set(events.filter((e) => e.type === 'finish').map((e) => e.name))],
  };
  ticks.push(finalTick);

  return {
    policy,
    quantum,
    processes,
    metrics,
    events,
    ticks,
    totalTime,
    totalIdle: idle,
    totalBurst,
    utilization: totalTime ? (totalTime - idle) / totalTime : 0,
  };
}

/** Run every policy on the same worklist. RR uses the supplied quantum. */
export function comparePolicies(processes, quantum = 2) {
  return POLICIES.map((policy) => {
    const result = simulate(processes, policy, { quantum });
    return {
      policy,
      label: POLICY_INFO[policy].label,
      name: POLICY_INFO[policy].name,
      metrics: result.metrics,
      totalTime: result.totalTime,
      result,
    };
  });
}

/** For each metric, return the best (lowest) value and the policies that tie for it. */
export function bestByMetric(comparison) {
  const keys = ['avgTurnaround', 'avgResponse', 'avgWait'];
  const best = {};
  for (const key of keys) {
    const min = Math.min(...comparison.map((row) => row.metrics[key]));
    best[key] = {
      value: min,
      policies: comparison.filter((row) => Math.abs(row.metrics[key] - min) < 1e-9).map((row) => row.policy),
    };
  }
  return best;
}
