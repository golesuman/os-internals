// Pure, node-safe page replacement model for the Page Replacement Lab.
// No DOM, no browser globals.

export const ALGORITHMS = ['FIFO', 'LRU', 'Clock', 'OPT'];
export const FRAME_OPTIONS = [3, 4, 5];

export const ALGORITHM_INFO = {
  FIFO: {
    label: 'FIFO',
    name: 'First-In, First-Out',
    blurb: 'Evict whichever resident page was loaded earliest. Cheap (one pointer), but it ignores how recently a page was used — and can show Belady\u2019s anomaly.',
  },
  LRU: {
    label: 'LRU',
    name: 'Least Recently Used',
    blurb: 'Evict the page whose last access is furthest in the past. It approximates the future with the past and has the stack property, so more frames never mean more faults.',
  },
  Clock: {
    label: 'Clock',
    name: 'Clock (Second Chance)',
    blurb: 'A circular hand checks one reference bit per slot. A 1 becomes a 0 and earns a second chance; the first 0 is evicted. Approximate LRU with little bookkeeping.',
  },
  OPT: {
    label: 'OPT',
    name: 'Optimal (Belady\u2019s MIN)',
    blurb: 'Evict the page whose next use is furthest away. It is the offline lower bound on faults \u2014 useful as a yardstick, impossible to run online without knowing the future.',
  },
};

export const BELADY_STRING = [1, 2, 3, 4, 1, 2, 5, 1, 2, 3, 4, 5];

export const REFERENCE_PRESETS = [
  {
    id: 'belady',
    label: "Belady's anomaly",
    references: BELADY_STRING,
    note: 'The classic 12-access string where FIFO gets worse with an extra frame.',
  },
  {
    id: 'locality',
    label: 'Locality',
    references: [1, 2, 1, 3, 2, 1, 4, 5, 4, 5, 6, 4, 5, 6, 7, 5, 4, 5],
    note: 'Loops over a few pages — good for comparing LRU and Clock.',
  },
  {
    id: 'loop',
    label: 'Looping scan',
    references: [1, 2, 3, 4, 1, 2, 3, 5, 1, 2, 3, 4, 5, 1, 2, 3],
    note: 'A sequential sweep that wraps around, bigger than a small frame set.',
  },
  {
    id: 'hits',
    label: 'All hits',
    references: [2, 2, 2, 2, 2, 2],
    note: 'One hot page: every policy should record zero faults after the first load.',
  },
];

export const DEFAULT_REFERENCES = [...BELADY_STRING];
export const DEFAULT_FRAMES = 3;

function fail(message) {
  throw new Error(message);
}

/** Parse "1, 2, 3 4" (or an array) into page numbers 0–99. Throws a friendly Error. */
export function parseReferences(input) {
  let tokens;
  if (Array.isArray(input)) {
    tokens = input.map((value) => String(value).trim());
  } else if (typeof input === 'string') {
    tokens = input.split(/[\s,]+/).filter((token) => token.length > 0);
  } else {
    fail('Enter a reference string such as 1, 2, 3, 4.');
  }
  if (tokens.length === 0) fail('Enter at least one page reference.');
  if (tokens.length > 40) fail('Keep the reference string to 40 accesses or fewer.');
  const refs = tokens.map((token) => {
    if (!/^\d+$/.test(token)) fail(`"${token}" is not a page number. Use whole numbers separated by commas or spaces.`);
    const page = Number(token);
    if (page < 0 || page > 99) fail('Page numbers must be between 0 and 99.');
    return page;
  });
  return refs;
}

export function formatReferences(references) {
  return references.join(', ');
}

function assertFrames(frames) {
  const count = Number(frames);
  if (!Number.isInteger(count) || count < 1 || count > 16) fail('Frames must be a whole number between 1 and 16.');
  return count;
}

const snapshot = (frames, bits, hand) => ({
  frames: [...frames],
  bits: bits ? [...bits] : null,
  hand: Number.isInteger(hand) ? hand : null,
});

/**
 * Simulate one page-replacement algorithm.
 *
 * @param {number[]|string} input
 * @param {number} frames
 * @param {'FIFO'|'LRU'|'Clock'|'OPT'} algorithm
 * @returns {{algorithm:string, frames:number, references:number[], steps:object[], faults:number, hits:number, accesses:number, faultRate:number}}
 */
export function simulatePaging(input, frames = 3, algorithm = 'FIFO') {
  const references = parseReferences(input);
  const frameCount = assertFrames(frames);
  if (!ALGORITHMS.includes(algorithm)) fail(`Unknown algorithm: ${algorithm}`);

  const steps = [];
  let faults = 0;
  let hits = 0;

  if (algorithm === 'FIFO') {
    const slots = Array(frameCount).fill(null);
    const queue = [];
    for (let index = 0; index < references.length; index += 1) {
      const page = references[index];
      const resident = slots.indexOf(page);
      let hit = false;
      let evicted = null;
      let frameIndex = -1;
      if (resident !== -1) {
        hit = true;
        frameIndex = resident;
        hits += 1;
      } else {
        faults += 1;
        const free = slots.indexOf(null);
        if (free !== -1) {
          frameIndex = free;
          slots[free] = page;
          queue.push(page);
        } else {
          evicted = queue.shift();
          frameIndex = slots.indexOf(evicted);
          slots[frameIndex] = page;
          queue.push(page);
        }
      }
      steps.push({
        index, page, hit, evicted, frameIndex,
        ...snapshot(slots, null, null),
        faultCount: faults,
        hitCount: hits,
      });
    }
  } else if (algorithm === 'LRU') {
    const slots = Array(frameCount).fill(null);
    const lastUsed = new Map();
    for (let index = 0; index < references.length; index += 1) {
      const page = references[index];
      const resident = slots.indexOf(page);
      let hit = false;
      let evicted = null;
      let frameIndex = -1;
      if (resident !== -1) {
        hit = true;
        frameIndex = resident;
        hits += 1;
        lastUsed.set(page, index);
      } else {
        faults += 1;
        const free = slots.indexOf(null);
        if (free !== -1) {
          frameIndex = free;
          slots[free] = page;
        } else {
          let victimSlot = 0;
          let oldest = Infinity;
          for (let s = 0; s < frameCount; s += 1) {
            const used = lastUsed.get(slots[s]);
            if (used < oldest) {
              oldest = used;
              victimSlot = s;
            }
          }
          evicted = slots[victimSlot];
          lastUsed.delete(evicted);
          frameIndex = victimSlot;
          slots[victimSlot] = page;
        }
        lastUsed.set(page, index);
      }
      steps.push({
        index, page, hit, evicted, frameIndex,
        ...snapshot(slots, null, null),
        faultCount: faults,
        hitCount: hits,
      });
    }
  } else if (algorithm === 'Clock') {
    const slots = Array(frameCount).fill(null);
    const bits = Array(frameCount).fill(0);
    let hand = 0;
    for (let index = 0; index < references.length; index += 1) {
      const page = references[index];
      const resident = slots.indexOf(page);
      let hit = false;
      let evicted = null;
      let frameIndex = -1;
      if (resident !== -1) {
        hit = true;
        frameIndex = resident;
        hits += 1;
        bits[resident] = 1;
      } else {
        faults += 1;
        const free = slots.indexOf(null);
        if (free !== -1) {
          frameIndex = free;
          slots[free] = page;
          bits[free] = 1;
        } else {
          let guard = 0;
          while (guard <= frameCount * 2 + 1) {
            if (bits[hand] === 0) {
              frameIndex = hand;
              evicted = slots[hand];
              slots[hand] = page;
              bits[hand] = 1;
              hand = (hand + 1) % frameCount;
              break;
            }
            bits[hand] = 0;
            hand = (hand + 1) % frameCount;
            guard += 1;
          }
          if (frameIndex === -1) fail('Clock hand failed to find a victim.');
        }
      }
      steps.push({
        index, page, hit, evicted, frameIndex,
        ...snapshot(slots, bits, hand),
        faultCount: faults,
        hitCount: hits,
      });
    }
  } else {
    // OPT: evict the resident page whose next use is furthest in the future.
    const slots = Array(frameCount).fill(null);
    for (let index = 0; index < references.length; index += 1) {
      const page = references[index];
      const resident = slots.indexOf(page);
      let hit = false;
      let evicted = null;
      let frameIndex = -1;
      if (resident !== -1) {
        hit = true;
        frameIndex = resident;
        hits += 1;
      } else {
        faults += 1;
        const free = slots.indexOf(null);
        if (free !== -1) {
          frameIndex = free;
          slots[free] = page;
        } else {
          let victimSlot = 0;
          let farthest = -1;
          for (let s = 0; s < frameCount; s += 1) {
            const residentPage = slots[s];
            let nextUse = Infinity;
            for (let j = index + 1; j < references.length; j += 1) {
              if (references[j] === residentPage) {
                nextUse = j;
                break;
              }
            }
            // Strictly greater keeps the lowest slot when several pages are never used again.
            if (nextUse > farthest) {
              farthest = nextUse;
              victimSlot = s;
            }
          }
          evicted = slots[victimSlot];
          frameIndex = victimSlot;
          slots[victimSlot] = page;
        }
      }
      steps.push({
        index, page, hit, evicted, frameIndex,
        ...snapshot(slots, null, null),
        faultCount: faults,
        hitCount: hits,
      });
    }
  }

  return {
    algorithm,
    frames: frameCount,
    references,
    steps,
    faults,
    hits,
    accesses: references.length,
    faultRate: references.length ? faults / references.length : 0,
  };
}

/** Fault counts for every algorithm at one frame count. */
export function compareAlgorithms(input, frames = 3) {
  return ALGORITHMS.map((algorithm) => {
    const result = simulatePaging(input, frames, algorithm);
    return {
      algorithm,
      label: ALGORITHM_INFO[algorithm].label,
      name: ALGORITHM_INFO[algorithm].name,
      faults: result.faults,
      hits: result.hits,
      faultRate: result.faultRate,
    };
  });
}

/** Matrix of fault counts: every algorithm × every requested frame count. */
export function faultMatrix(input, frameCounts = FRAME_OPTIONS) {
  const references = parseReferences(input);
  const counts = frameCounts.map(assertFrames);
  return {
    references,
    frames: counts,
    rows: ALGORITHMS.map((algorithm) => ({
      algorithm,
      label: ALGORITHM_INFO[algorithm].label,
      faultsByFrame: Object.fromEntries(
        counts.map((count) => [count, simulatePaging(references, count, algorithm).faults]),
      ),
    })),
  };
}

/**
 * Return the first frameCount pair (low to high) where adding a frame increases
 * faults for an algorithm, or null when faults never rise.
 */
export function findAnomaly(input, algorithm = 'FIFO', frameCounts = FRAME_OPTIONS) {
  const matrix = faultMatrix(input, frameCounts);
  const row = matrix.rows.find((entry) => entry.algorithm === algorithm);
  if (!row) return null;
  for (let i = 1; i < matrix.frames.length; i += 1) {
    const from = matrix.frames[i - 1];
    const to = matrix.frames[i];
    if (row.faultsByFrame[to] > row.faultsByFrame[from]) {
      return { algorithm, from, to, fromFaults: row.faultsByFrame[from], toFaults: row.faultsByFrame[to] };
    }
  }
  return null;
}
