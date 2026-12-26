# OS Internals

**How operating systems actually work** — a local, static, interactive course for studying the operating system from first principles to the parts that show up in real systems.

Sixteen lessons across five modules take you from the kernel's job and process scheduling through virtual memory, page tables and the TLB, page faults and replacement, the heap, threads and locks, condition variables, semaphores and deadlock, device I/O, crash-consistent filesystems, IPC, and containers. Each lesson is a step-through player with a purpose-built visualization, a trade-off callout, key takeaways, a check-yourself question, and progress that persists on this device.

Three standalone playgrounds sit beside the course:

- **Scheduler Lab** — build a process list and compare FCFS, SJF, STCF, Round Robin and MLFQ tick by tick.
- **Page Replacement Lab** — step through FIFO, LRU, Clock and OPT on an editable reference string and watch Belady's anomaly appear.
- **OS Intuition Drill** — eight scenario questions with best/acceptable/weak feedback, model answers and a saved best score.

No build step, no frameworks, no runtime dependencies, no network requests. Plain HTML, CSS and vanilla ES modules. Everything runs from `python3 -m http.server`.

---

## Quick start

```bash
cd os-internals

# Option A — helper script (binds 127.0.0.1; override with PORT=…)
./serve.sh                         # → http://127.0.0.1:8080

# Option B — plain Python static server
python3 -m http.server 8080        # → http://127.0.0.1:8080

# Option C — package.json script
npm start                          # runs python3 -m http.server 8080
```

Open `http://127.0.0.1:8080`. Modern Chromium, Firefox and Safari are supported. The app uses only relative URLs and hash routing, so it can also be served from any static sub-path.

- Theme: follows a saved choice, then `prefers-color-scheme`, then light.
- Motion: transitions, autoplay-driven visual changes and lab animations respect `prefers-reduced-motion`; in the labs, Run/Play jump straight to the final state.
- Storage: `osi:progress:v1` holds completed lesson ids, the last visited lesson/step and the drill best percentage. `osi:theme` holds `light` or `dark`. Both are read/written in `try/catch`.

---

## Shortcuts

| Key | Where | Action |
| --- | --- | --- |
| `←` / `→` | Lesson player (not while typing, not while a dialog is open) | Previous / next step |
| `Ctrl+K` or `⌘K` | Anywhere, including inside lab inputs | Open search |
| `/` | Anywhere not typing | Open search |
| `↑` / `↓` | Search input | Move through results |
| `Enter` | Search input | Open the selected result |
| `Esc` | Search / reset confirmation / mobile drawer / faux fullscreen | Close it |
| `Tab` / `Shift+Tab` | Search and confirmation dialogs, drawer | Move focus; focus is trapped in dialogs |

The top-bar search button and `/` both open the same modal. Search covers lesson titles, step titles, step bodies, callouts, learn items, takeaways, quiz questions and the three tools. Query text is always rendered with `textContent`, never as HTML. Focus returns to the opener when the modal closes.

Other controls are ordinary buttons, links, native `<details>` elements and native form controls, so keyboard and screen-reader behaviour comes from the browser. The lesson stage is a labelled `role="img"`, and a polite live region announces each step as “Step X of N: title”.

---

## Structure

```text
os-internals/
  index.html               shell: top bar, sidebar, search dialog, confirm dialog, live region
  styles.css               tokens (light/dark), shell, lesson player, 18 view styles, labs, drill
  favicon.svg              geometric page-table mark
  package.json             private + "type": "module" (validator/tests import ES modules); npm start
  serve.sh                 convenience server on 127.0.0.1:$PORT (default 8080)
  README.md
  js/
    app.js                 boot, router, theme, drawer, search, persistence, lesson player, autoplay
    lessons.js             MODULES, 16 LESSONS, SEARCH_TOOLS, getLesson, getLessonPosition, buildSearchIndex
    icons.js               original 50-icon stroke set (24×24, currentColor); ICON_NAMES, hasIcon, icon()
    views.js               declarative view specs → diagram DOM, wired SVG graphs, keyed morph diff
    scheduler.js           pure node-safe scheduling model: simulate, comparePolicies, bestByMetric, presets
    paging.js              pure node-safe paging model: simulatePaging, faultMatrix, findAnomaly, presets
    playground.js          Scheduler Lab UI (imports scheduler.js)
    paging-lab.js          Page Replacement Lab UI (imports paging.js)
    drill.js               8-scenario drill UI + scoring
  tests/
    validate-data.mjs      content schema + search index + scheduler model + paging model tests
    contrast.mjs           token audit + WCAG contrast matrix for both themes
    smoke.py               CDP end-to-end tests in headless Chromium; --shots captures screenshots
```

`tests/` and `js/scheduler.js` / `js/paging.js` are runnable in Node. `app.js`, `views.js` and the lab UIs touch the DOM only inside functions, so they are not imported by the Node tests. The validator imports `VIEW_KINDS` from `views.js` and `ICON_NAMES` / `hasIcon` from `icons.js`.

### Routes

| Hash | Screen |
| --- | --- |
| `#/` | Redirects to the last visited lesson/step, or lesson 1 step 1 |
| `#/lesson/<id>/<step>` | Lesson player; step is 1-based and clamped to the lesson's range |
| `#/playground/scheduler` | Scheduler Lab |
| `#/playground/paging` | Page Replacement Lab |
| `#/drill/intuition` | OS Intuition Drill |
| anything else | In-shell not-found screen with a link back to the course |

Step changes inside a lesson use `history.replaceState`, so the browser Back button moves between lessons/tools rather than replaying every step. A malformed or out-of-range step in a deep link is clamped and the URL is rewritten to the canonical form.

---

## Adding a lesson

Lessons live in `js/lessons.js` inside the exported `LESSONS` array. Modules are declared in `MODULES`; the order in `LESSONS` is the course order and drives sidebar numbering, progress, search and prev/next links. The validator expects 16 lessons with the five modules and the specific ids in the brief; for new material, update the schema expectations alongside the data or add a new course-level check.

A lesson has this shape:

```js
{
  id: 'page-faults',              // unique slug, kebab-case; used in the hash route
  module: 2,                      // number of an entry in MODULES (1–5)
  title: 'Demand Paging & Page Faults',
  subtitle: 'One sentence framing the lesson.',   // 8–40 words
  minutes: 9,                     // chip shown in the header, 5–20
  steps: [                        // 5–7 steps
    {
      short: 'Minor vs major',    // brief label shown as a chip and in step-square titles
      title: 'Minor faults and major faults',
      body: '35–80 words of concrete, original explanation.',  // validated word count
      callout: {
        type: 'remember',         // 'tradeoff' or 'remember'; label is derived
        label: 'Remember',        // must match type
        text: 'A sentence worth keeping.',
      },
      view: { kind: 'kv', rows: [/* … */], caption: 'Required caption.' },
    },
    // …
  ],
  learn: ['Three', 'short', 'outcomes'],          // exactly 3
  takeaways: ['Three', 'sentences', 'to keep'],   // exactly 3; name a trade-off
  quiz: {
    q: 'Question shown as the <details> summary',
    options: ['A', 'B', 'C', 'D'],                // exactly 4, unique
    answer: 1,                                     // 0-based index
    explain: 'Why the answer is right, and why the tempting alternative is not.',
  },
}
```

Steps are rendered by `js/app.js`; the sidebar, search index and prev/next links pick up a new lesson automatically once it is in `LESSONS`. `TOTAL_STEPS` is derived. Every step must carry exactly one `view` and one callout. Views must include a `caption` (used in the stage's accessible label).

Conventions:

- **Original prose only.** Write facts in your own words. Concrete numbers and rules are encouraged; label illustrative figures as illustrative.
- **One trade-off per step.** Each callout should leave the reader with a cost, a constraint or a rule of thumb.
- **The view should show what the body says.** Prefer specific numbers in both places so a reader can check the text against the picture.
- **Keep it legible at 390 px.** No fixed-width tables or long unbroken strings in view specs; the smoke test checks every step at 390×844 for horizontal overflow and a minimum view width.
- **Hedge sample timings.** “~1–5 µs (illustrative)” is better than a false precision.

### Visual layer and icons

The lesson stage is diagram-first. `js/views.js` turns each declarative `view` spec into drawn UI: icon cards, hardware illustrations, bit-field bars, physical-memory racks, heap strips, wait-for graphs and Gantt charts. Nothing in the stage is a plain bulleted text list; longer explanation stays in the step panel, and details inside the stage are kept to short labels, chips and clamped micro-copy.

- **Icons** live in `js/icons.js`: 50 original 24×24 stroke shapes (`cpu`, `ram`, `disk`, `ssd`, `nic`, `network`, `kernel`, `program`, `browser`, `editor`, `compiler`, `process`, `thread`, `file`, `folder`, `socket`, `pipe`, `page`, `frame`, `tlb`, `lock`, `semaphore`, `clock`, `signal`, `container`, `queue`, `cursor`, `db`, `heap`, `stack`, `code`, `shield`, `bolt`, `alert`, `check`, `arrow`, `split`, `merge`, `gear`, `server`, `layers`, `user`, `sleep`, `spin`, `key`, `journal`, `box`, `window`, `chip`, `flow`). Every shape uses `currentColor`, `stroke-width` 1.6 and no external files. `ICON_NAMES`, `hasIcon(name)` and `icon(name, {size, className, title})` are exported; the module is Node-safe at import time.
- **Adding an icon**: add the name to `ICON_NAMES` and its shape array to `S` in `js/icons.js` (shapes are `[tag, attrs]` pairs drawn in a 24×24 viewBox, default `fill="none"`), then run the validator. It checks that names are unique and that every required icon exists; it also rejects any `icon` field in lesson specs that names an unknown icon.
- **Using an icon in a spec**: set the optional `icon` field on supported items (`kv` rows, `layers` parts/items, `steps` items, `path` nodes, `states` nodes, `cost` items, `addr` chips, split-panel items/sides, frame groups, fsblocks groups/flow steps, and so on). When `icon` is omitted, the renderer infers one from the label and detail via keyword rules (`inferIcon`) and small maps for path labels (`NODE_ICONS`) and address chips; most steps rely on this inference.
- **Graphs**: `states`, `waitgraph` and `path` render HTML nodes and then wire their own SVG connectors in real pixel coordinates (`wireGraphs` / `drawGraph`), so arrows and labels stay crisp and reflow on resize. `states` and `waitgraph` show a true graph above 640 px and a compact vertical flow (with edge labels and a closing-cycle badge) below it. `path` uses a wrapping grid that becomes a single vertical column on narrow screens.
- **Diagram motion**: active nodes carry an accent border/tint; a small accent token travels along the active edge (or pulses down a layer bus). All pulses and spinners are disabled under `prefers-reduced-motion`; the token then rests mid-edge.
- **Contrast**: diagrams use the same tone variables (`--accent`, `--success`, `--warn`, `--bad`, and their tints/inks) as the rest of the app, so both themes stay within the 4.5:1 text contract tested by `tests/contrast.mjs`.

### View kinds

Views are plain object specs rendered by `js/views.js` and diffed into the stage with a keyed morph. Unknown kinds log a `console.error` and render nothing; the validator rejects any kind not in `VIEW_KINDS`. Required fields are listed below; `caption` is required for all kinds and `kind` selects the builder. `icon` is optional wherever listed and must be one of `ICON_NAMES` when present.

| Kind | What it draws | Key fields |
| --- | --- | --- |
| `steps` | Connected flow of numbered cards with icon tiles and arrow connectors (horizontal desktop, vertical mobile) | `items[{title, text, state?, tag?, icon?}]` |
| `kv` | Two-column grid of icon comparison cards with tone left bars (single column on mobile, last odd card spans the row) | `rows[{k, v, note?, tone?, icon?}]` |
| `layers` | **Stack** (`mode:'stack'` or `layers` present): program cards with icons → kernel band with component tiles → hardware band with drawn CPU/RAM/disk/NIC art, joined by labelled bus connectors and optional pulse. **Split** (`split`): two architecture panels with icon rows, optional vertical flow connectors and a foot line. | `layers[{role:'programs'\|'kernel'\|'hardware', label, detail, tone?, active?, icon?, items[{label, icon?, tone?}], parts[{label, icon?, meta?, art?}]}]`, `links[{label, active?}]`, `pulse?`; or `split{left, right}` with `{title, kicker?, tone?, icon?, flow?, foot?, footIcon?, items[{label, detail, tone?, icon?}]}` |
| `path` | Flowchart of component cards with icons; sequential arrow connectors are wired by SVG; the active node is highlighted and a token travels on the active edge | `nodes[{label, detail, state?, badge?, icon?}]`, `callouts[{label, text, tone?}]*` |
| `states` | Desktop state-machine graph: rounded nodes on a canvas with arrowed edges and edge labels, current state highlighted, token moving along the first active transition. Mobile: vertical node flow plus transition chips. `transitions.from/to` may use node ids or node labels. | `nodes[{id, label, detail, state?, icon?}]`, `transitions[{from, to, label, state?}]` |
| `pagetable` | TLB card with lookup badge and entries; level walk chain (CR3 → … → frame) with arrows; PTE tiles (VPN → PFN + flags); result banner | `tlb{entries[{vpn, pfn, state?}], lookup[{vpn, result, pfn?}]}*`, `levels[{label, value, note?, state?}]*`, `rows[{vpn, pfn, flags[], state?}]*`, `result{tone, text}*` (at least one section) |
| `addr` | Bit-field bar with endpoint bit numbers and bracket hints, example node chain with icons/arrows, formula strip | `bits`, `fields[{label, bits, tone?}]` (bits must sum to `bits`), `example{chips[{label, value, tone?, icon?}], formula}` |
| `frames` | Physical-memory racks: frame tiles with big page numbers, frame index and state badges, access strip, counters, order chips; or side-by-side rack cards for comparison (e.g. FIFO 3 vs 4 frames) | `frames[{page, badge?, state?}]` + `access{page, result:'hit'\|'miss', evicted?}` + `counters{faults, hits, accesses}` + `queue[]*`, or `groups[{label, frames[], meta?, tone?, icon?}]` |
| `memmap` | Vertical address-space map: address labels on the left, tinted region blocks with icons, permission tags and growth markers | `regions[{label, detail, addr?, tag?, tone?, grows?:'up'\|'down', icon?, size?}]` |
| `freelist` | Contiguous heap strip: block headers (address/size), coloured state headers for new/split/coalesced blocks, payload labels, flag line and free-list link chips | `blocks[{addr?, size, state?, header?, label}]`, `links[{from, to, label?}]*` |
| `interleave` | Two thread lanes with op-chip flows (`load › add › store`), a numbered trace of interleaved steps joined by arrows, and a memory + outcome result row | `threads[{id, label, tone?, code[{op, detail}]}]`, `order[{thread, op, effect, state?}]`, `memory{label, value, state?}`, `outcome{tone, label, text}*` |
| `lock` | Lock device card (large lock glyph, name, state/mode tags) beside an owner badge and a wait queue of thread chips; an action strip below | `name`, `mode:'spin'\|'sleep'`, `state`, `owner{thread, detail}*`, `queue[{thread, state, detail?}]`, `action{thread, text, tone?}*` |
| `buffer` | Bounded-buffer slot grid with head/tail pointer row, counts, three condition tiles with icons/waiters, and actor rows | `capacity`, `slots[{item, state?}]` (length = capacity), `head?`, `tail?`, `counts{count, in?, out?}`, `conditions[{name, state, detail, waiters?}]`, `actors[{thread, action, state?}]*` |
| `waitgraph` | Desktop wait-for graph: resource and thread nodes positioned as a cycle (2×2) or chain, SVG arrow edges with labels, red cycle edges/nodes, token on the first edge of a cycle. Mobile: vertical chain with edge labels and a cycle-closing badge. Verdict card below. | `nodes[{id, label, type:'thread'\|'resource', detail?, state?}]`, `edges[{from, to, label?, state?}]`, `verdict{tone, title, text}*` |
| `fsblocks` | Disk-layout bands (superblock, bitmaps, inode table, data blocks, journal, overlay layers) with icon headers and state-coloured cells; optional numbered flow strip (write → commit → checkpoint) above the bands | `groups[{label, note?, blocks[{label, detail?, state?}], icon?, tone?}]`, `flow[{label, icon?}]*` |
| `timeline` | Gantt chart: tick axis, vertical gridlines, labelled lanes with solid bars, marker lines and marker notes | `ticks[]` (ascending), `lanes[{label, segments[{start, end, label?, tone?}]}]`, `markers[{at, label}]*` |
| `annotation` | Code window with title bar, line numbers, active/good/bad line tints and inline notes; annotation cards with icons below | `lines[{text, state?, note?}]`, `annotations[{label, text}]`, `title?` (blank `text` allowed) |
| `cost` | Icon-led bar-chart rows: label + value line, track with quarter tick marks and tone bar, note caption | `items[{label, value, pct, note?, tone?, icon?}]` (`pct` 0–100) |

---

## Scheduler Lab

Route: `#/playground/scheduler`. Model: `js/scheduler.js` (pure, Node-safe). UI: `js/playground.js`.

### Model contract

A process is `{ name, arrival, burst }`, with an integer arrival ≥ 0 and integer burst ≥ 1. Names must be unique. The UI additionally caps arrival at 500, burst at 500, 8 processes, and a Round Robin quantum at 1–20; those caps live in the UI, not the model.

`simulate(processes, policy, { quantum })` runs one unit-time tick at a time and returns:

```js
{
  policy, quantum,
  processes: [{ name, arrival, burst, firstRun, completion, turnaround, response, wait, segments: [{start, end}] }],
  metrics: { avgTurnaround, avgResponse, avgWait, totalTurnaround, totalResponse, totalWait },
  events:   [{ t, type: 'arrive'|'run'|'preempt'|'quantum'|'finish'|'demote'|'boost', … }],
  ticks:    [{ t, running, ready: [names], arrivals: [names], completed: [names], queues? }],
  totalTime, totalIdle, totalBurst, utilization,
}
```

`ticks` has one snapshot per unit interval plus a final snapshot at `totalTime`. `ready` never includes the running job. In MLFQ, `ticks[t].queues` is `[Q1, Q2, Q3]` and `ready` is the flattened queue. `comparePolicies(processes, quantum)` returns all five policies; `bestByMetric(comparison)` returns the lowest value and policies tying for each of the three averages.

### Metric formulas

| Metric | Formula | Notes |
| --- | --- | --- |
| Turnaround | `completion − arrival` | Time from showing up to finishing |
| Response | `firstRun − arrival` | Time to first CPU slice |
| Wait | `turnaround − burst` | Also equal to `completion − arrival − burst` |
| Average | mean over all processes | Raw floats in the model; the UI formats to two decimals |

Worked example, FCFS on A(0,24), B(1,3), C(2,3): A runs 0–24, B 24–27, C 27–30. Turnarounds are 24, 26, 28 (average **26.00**); responses are 0, 23, 25 (average **16.00**); waits equal turnaround − burst, so also average 16.00. (The brief's illustration said “C 29” and “(0+25+27)/3”; those don't follow from the formulas. The app, tests and docs use the computed values above.)

### Policies and tie-breaking

- **FCFS** — non-preemptive; run to completion in arrival order. Input order breaks ties among simultaneous arrivals.
- **SJF** — non-preemptive; when the CPU frees up, pick the smallest **burst**; ties: earlier arrival, then input order.
- **STCF** — preemptive shortest remaining time. At every tick boundary, if the ready set's best remaining time is **strictly** smaller than the running job's, preempt. Ties keep the running job; selection ties use earlier arrival, then input order.
- **RR** — FIFO ready queue with a quantum. At a boundary, arrivals join the ready queue first; a job whose quantum just expired goes to the tail behind those arrivals. If nobody else is ready, the job simply keeps the CPU with a fresh quantum (segments merge).
- **MLFQ** — three queues: Q1 quantum 8, Q2 quantum 16, Q3 plain FIFO (∞). New jobs enter Q1. A job that uses its entire slice is demoted to the tail of the next queue; a job that blocks does not exist in this CPU-only model. A higher-priority arrival preempts a lower-queue job (the preempted job keeps its remaining slice at the **front** of its queue). Every 50 ticks (`MLFQ_BOOST_EVERY = 50`), all unfinished jobs are pulled into Q1 and get fresh slices; the currently running job stays first and keeps the CPU. In Q3 a job runs FIFO to completion.
- **Context-switch cost is not simulated.** Events mark dispatches, preemptions, quantum expiries, demotions and boosts, but no ticks are added for switching. The lesson discusses that cost separately; the lab is deliberately an idealised tick model.

### Using the lab

1. Pick a preset or edit the process rows (add/remove up to 8). Presets: **Convoy**, **Interactive mix**, **MLFQ mix**, **Classic trio**.
2. Choose a policy. The quantum field is enabled only for RR. Choose speed (0.5× / 1× / 2×).
3. **Run** animates tick by tick: the CPU lane and per-process lanes fill left to right, a time cursor moves, and the status line shows the CPU, ready queue (or MLFQ queues) for the last executed tick. **Pause/Resume** toggles mid-run; **Run again** restarts a finished run.
4. **Step** advances one tick (pausing an active run first). **Reset** clears the timeline and metrics but keeps the workload and policy. Editing the workload, policy or quantum also resets the run.
5. Metrics (three average tiles + a per-process table: first run, completion, turnaround, response, wait) appear only when the run reaches the end. The side card always shows a comparison table for all five policies on the current worklist, with the lowest value in each column marked ★ and the current policy marked with a left bar. If one policy takes all three columns, the heading says so; otherwise it says **No single winner**.
6. Invalid input (non-integer, negative arrival, burst < 1, duplicate names, invalid quantum) shows an inline error and disables Run/Step and the comparison table until fixed.

With `prefers-reduced-motion: reduce`, **Run** computes the result and jumps straight to the finished state; **Step** still moves one tick at a time.

---

## Page Replacement Lab

Route: `#/playground/paging`. Model: `js/paging.js` (pure, Node-safe). UI: `js/paging-lab.js`.

### Model contract

`parseReferences(input)` accepts a comma/space separated string or an array of page numbers; it accepts 0–99, 1–40 accesses, and throws friendly errors otherwise. `simulatePaging(references, frames, algorithm)` returns:

```js
{
  algorithm, frames, references,
  steps: [{ index, page, hit, evicted, frameIndex, frames, bits, hand, faultCount, hitCount }],
  faults, hits, accesses, faultRate,
}
```

`frames` is the slot array after the access (`null` for an empty slot). For Clock, `bits` is the reference-bit array and `hand` is the next slot the hand will inspect. `faultMatrix(references, [3,4,5])` returns every algorithm × frame-count fault count. `findAnomaly(references, algorithm, frameCounts)` returns the first adjacent frame-count pair where faults rise, or `null`.

### Algorithms

- **FIFO** — evict whichever resident page was loaded earliest. One queue/pointer. Ignores reuse; can exhibit Belady's anomaly.
- **LRU** — evict the resident page whose last access is furthest in the past. Uses a `page → last index` map. Has the stack property.
- **Clock (second chance)** — circular hand starts at slot 0. A hit sets that slot's reference bit to 1. On a miss with no free slot: if the hand's bit is 0, evict that slot, load the new page there with bit 1, and advance the hand; if the bit is 1, clear it to 0 and advance, repeating. Free slots are filled in slot order and get bit 1; the hand does not move until the frames are full.
- **OPT** — evict the resident page whose next use is furthest in the future (∞ if never used again). Ties among never-used pages are broken by the lowest slot index. This is an offline benchmark, not a deployable policy.

### Exact reference counts and the anomaly

On `1,2,3,4,1,2,5,1,2,3,4,5` (the Belady preset):

| Algorithm | 3 frames | 4 frames | 5 frames | Behaviour |
| --- | ---: | ---: | ---: | --- |
| FIFO | 9 | **10** | 5 | Belady anomaly on 3 → 4 |
| LRU | 10 | 8 | 5 | Improves monotonically; stack property |
| Clock | 9 | **10** | 5 | Same anomaly here; approximation is not stack-safe |
| OPT | 7 | 6 | 5 | Offline lower bound |

FIFO's 3-frame and 4-frame resident sets are not nested, which is why an extra frame can hurt. LRU never does this: at every access, the pages kept with N frames are a subset of those kept with N+1. OPT is ≤ every other algorithm in the tests.

### Using the lab

1. Edit the reference string (numbers 0–99, commas or spaces, up to 40 accesses) or choose a preset: **Belady's anomaly**, **Locality**, **Looping scan**, **All hits**. Invalid input shows an inline error, empties the stage and disables playback.
2. Pick 3, 4 or 5 frames, and FIFO, LRU, Clock or OPT. Any change resets playback to access 0.
3. **Step** executes one access: the current reference chip gets an outline and hit/miss colour; the banner names the page, verdict and victim; frame slots flash hit/new and show badges (loaded, replaced N, R=bit, hand). Counters show faults, hits and fault rate for the accesses executed so far. **Play** animates through the string (Pause/Replay toggle); **Reset** returns to access 0 without changing the inputs.
4. The side card's matrix shows faults for every algorithm at 3, 4 and 5 frames for the current string. The current algorithm has a left bar, the current frame count is tinted, and ★ marks the lowest value in each column.
5. The **Belady anomaly** card watches the string for a real FIFO anomaly. On the Belady preset it shows the live comparison (FIFO 9 → 10, LRU 10 → 8) and tells you to switch frames; on strings without an anomaly it gives the general explanation plus a **Load Belady preset** button.
6. Clock slots show `R=0/1` and the hand marker (the next slot to inspect). OPT's hint notes it is offline.

With reduced motion, **Play** jumps straight to the final access.

---

## OS Intuition Drill

Route: `#/drill/intuition`. UI: `js/drill.js`.

Eight scenarios, one at a time: scheduling response time, the convoy effect, TLB miss + minor fault, the `while` loop around `cond_wait`, deadlock prevention, namespaces + cgroups + OOM kill (exit 137), copy-on-write `fork`, and Belady's anomaly. Each has three options, one each of **best**, **acceptable** and **weak**, shuffled on every attempt. The option buttons carry a `data-quality` attribute for tests; quality labels and feedback are only shown after answering.

- Scoring: best = 10 pts, acceptable = 5 pts, weak = 0. Maximum 80. Percentage = `round(score / 80 × 100)`.
- After answering, options lock, the chosen option and the best option are marked, feedback for the chosen quality appears, and a **Model answer** is revealed. Next/See results receives focus.
- Results show score, percentage, best score, a new-best indicator and an eight-row breakdown. The best percentage is persisted in `osi:progress:v1.drillBest`; a lower run never lowers it. **Try again** reshuffles the options and starts at question 1; the best stays.
- The same eight scenarios are always used; only option order changes.

---

## Validation and tests

Run all commands from `os-internals/`.

```bash
# 1. Icon set, content schema, search index, scheduler model and paging model (58 checks, exit 0 on success)
node tests/validate-data.mjs

# 2. Design tokens + WCAG contrast matrix for both themes (196 text/bg pairs)
node tests/contrast.mjs

# 3. Headless Chrome end-to-end smoke test (CDP, free ports, zero console errors, zero external requests)
python3 tests/smoke.py

# 4. Same smoke test plus screenshots in .qa/shots/
python3 tests/smoke.py --shots
```

- **Icon and schema checks** verify 50 unique icon names, every requested icon, and that every optional `icon` field in a view spec names a known icon. The content checks also require 16 lessons, 5–7 steps each, 35–80 word bodies, 3 learn items, 3 takeaways, a 4-option quiz, every view kind used, and well-formed view shapes (including `layers` stacks/splits, `fsblocks` flows, `memmap` addresses and `states` transitions).
- **Scheduler tests** cover hand-computed FCFS/SJF/STCF/RR/MLFQ cases, preemption events, MLFQ demotion/boost, idle gaps, simultaneous arrivals, tie-breaking, single jobs, the wait identity on every preset × policy × quantum, deterministic output, compare/best helpers and invalid input. The classic FCFS example asserts 24/26/28 turnarounds (avg 26.00) and 0/23/25 responses (avg 16.00).
- **Paging tests** assert exact fault counts for all four algorithms at 3, 4 and 5 frames on the Belady string, the FIFO (and Clock) anomalies, LRU's stack property at every access, OPT ≤ the others, one-hot-page and single-frame cases, the repeated-page string (FIFO/LRU/Clock 4, OPT 3), FIFO/LRU/OPT/Clock victim mechanics, matrix/anomaly helpers, presets and parser validation.
- **Contrast** parses the light and dark token blocks from `styles.css`, checks the required design-system token values, composites every alpha tint over `bg`, `surface` and `surface-2`, and verifies 98 text/background pairs per theme (ink, ink-2, accent-ink, success-ink, warn-ink, bad-ink over all surfaces/tints, solid tone fills, on-accent, on-bad, inverted toast). Decorative tokens (`ink-3`, `line`, `line-strong`) are exempt from text contrast and guarded against use as a `color:` declaration.
- **Smoke** (`tests/smoke.py`) needs Python `websockets` and a Chromium/Chrome binary. It defaults to `/home/suman/.cache/ms-playwright/chromium_headless_shell-1260/chrome-headless-shell-linux64/chrome-headless-shell`; override with `CHROME_BIN=/path/to/chrome python3 tests/smoke.py`. It picks free ports, avoids 8080–8082 and 8137–8139, uses a temporary profile, and stops browser + server and removes the profile in `finally`. Coverage:
  - shell/landmarks/tokens at 1440×900; theme toggle + dark persistence + return to light;
  - deep links (`…/99` → 6, `…/0` → 1, junk → 1), canonical hash rewrites, in-shell not-found, `#/` → last visited;
  - search via Ctrl+K, `/`, click, arrow keys and Enter; focus trap/return; raw-HTML query safety; TLB/deadlock/journal results;
  - all 16 lessons × all 99 steps using Next and arrow keys, DOM checks for every view, callout, learn/takeaways, quiz, live region and stage label; Finish marks complete; 16/16 persists across reload; Mark complete toggles; `#/` returns to last visited;
  - Scheduler Lab: presets, RR q=2 animated run to metrics, exact compare values, policy reset, Step/Reset, validation, Ctrl+K focus return, MLFQ run;
  - Page Replacement Lab: FIFO Belady run to 9 faults/3 hits/75%, frame content `[5,3,4]`, LRU switch, 4-frame matrix, live Belady callout, short-string generic hint + restore button, all algorithm tabs, invalid input and recovery, playback reset;
  - Drill: all 8 best answers → 80/80 (100%), feedback/model answer, focus movement, best persists after reload, weak-answer feedback and best unchanged;
  - Reset progress: confirm modal role/focus trap, Esc/Cancel preserve, Reset clears completed + drill best + last and persists; theme untouched; `#/` → lesson 1;
  - Mobile 390×844: topbar fit, drawer open with focus on close, Esc/backdrop/link close, inert background, focus return, and **every one of the 99 steps** checked for page/view/stage horizontal overflow plus minimum view width; labs and drill fit with internal table scroll and a reduced-motion mobile run;
  - Reduced motion on desktop: scheduler Run and paging Play finish immediately with final frames/metrics;
  - No console errors, no uncaught exceptions, no external HTTP(S) requests.
- **Screenshots** (`--shots`) go to `.qa/shots/`: `01-processes.png` … `18-mobile.png` plus `lesson-what-is-an-os.png`, `lesson-io-and-disks.png`, `lesson-ipc.png` for the lessons not covered by the numbered names. Lab/drill shots use taller viewports so tables are visible. Toasts are transient and are hidden before each capture; transient toasts are not part of the course design.

The `.qa/` directory is generated QA output and is not needed to run the app.

---

## Judgment calls and notes

- **Diagram-first visual layer.** After the first build, feedback was that lesson steps read as text rather than visuals. The visual layer was reworked without changing the lesson bodies: `layers` became an architecture stack (program cards, kernel component band, drawn CPU/RAM/disk/NIC art, bus connectors and pulse) or a split panel comparison; `states` and `waitgraph` became wired graphs; `path` became a flowchart; `steps` and `kv` became icon-card flows/grids; and `addr`, `pagetable`, `frames`, `memmap`, `freelist`, `interleave`, `lock`, `buffer`, `fsblocks`, `timeline`, `annotation` and `cost` were redrawn. State transition labels and a few stage details were shortened so diagrams stay legible; the step bodies and callouts still carry the full explanation. The only new runtime module is `js/icons.js` (50 original stroke icons); validation now checks icon names as well as view shapes (58 checks). The 21 required screenshots were regenerated.
- **FCFS classic example arithmetic.** The brief's illustrative calculation (“C 29”, `(0+25+27)/3`) does not match the stated formulas. A(0,24), B(1,3), C(2,3) gives C completion 30 → turnaround 28; B and C first run at 24 and 27 → responses 23 and 25. The lesson, lab, validator and tests use 24/26/28 (average 26.00) and 0/23/25 (average 16.00). See the comment in `tests/validate-data.mjs`.
- **MLFQ details.** The brief fixes three queues with slices 8/16/FIFO and a boost every 50 ticks but leaves edge cases open. This implementation documents exact tie-breaking, arrival-before-expired ordering in RR, current-job-first boosts, and front-of-queue preservation for preempted MLFQ jobs in the README and code. It is CPU-only: there is no block/yield action.
- **Round Robin tie cases.** With equal bursts and simultaneous arrivals, RR q=2 behaves like FCFS because each job finishes inside its first quantum; tests use the classic A(0,5), B(0,5), C(0,5) case to show rotation (avg turnaround 14.0, avg response 2.0).
- **Clock can show the anomaly too.** On the Belady string Clock records 9 → 10 faults for 3 → 4 frames. The UI's live callout highlights FIFO (the canonical answer) and compares it with LRU; the drill's model answer notes that Clock, as an LRU approximation, can also show this effect, while marking Clock “acceptable” rather than “best”.
- **Contrast-safe derived tokens.** The design-system colours include `success #0d9488`, which is only 3.74:1 against white as small text. The theme keeps the requested `--success` for fills/indicators and adds `--success-ink: #0c6e66` (light) for text on tinted/neutral backgrounds; similar `*-ink` variants exist for accent, warn and bad. All 98 pairs per theme pass 4.5:1. The exact required base tokens are asserted by `tests/contrast.mjs`.
- **Search shortcut on Linux.** The top bar shows `Ctrl K` on non-Apple platforms and `⌘K` on Apple platforms; both shortcuts work via `event.metaKey || event.ctrlKey`.
- **Focus return.** Search returns focus to the opener: the top-bar trigger when opened by click, the active element when opened by shortcut. The reset confirmation always returns to “Reset progress”. Both dialogs trap Tab and exclude elements with `tabindex="-1"`.
- **Mobile search trigger.** At ≤760 px the search button becomes a 34 px icon-only button (label hidden visually, accessible name retained); at 390 px it still sits beside the theme toggle, so no control is removed on small screens.
- **Drill question count vs topic list.** The brief lists ten possible topics but specifies exactly eight MCQs and smoke “answer all 8”. The drill keeps eight by folding TLB miss cost + minor/major page fault into one two-part scenario, and namespaces + cgroups + OOM into one scenario. All ten concepts appear in the question/model text.
- **Hidden `data-quality` attributes.** Drill option buttons expose `data-quality` in the DOM before answering so tests can deterministically pick a quality tier. The visible UI and feedback labels appear only after answering; a user could still inspect the attribute, which is acceptable for a self-study drill.
- **Not simulated.** Context-switch time, TLB shootdowns, page-fault latency, disk seeks and write-back are explained qualitatively or as illustrative figures, not modelled in the playgrounds. The scheduler model assumes a single CPU and no I/O blocking.

---

## Originality

The course prose, lesson structure, examples, diagrams, view system, lab UIs, code and visual identity are original work for this project. Technical facts are common knowledge; explanations and numbers are written from scratch and are not copied from OSTEP, any textbook, course or website. Visualizations are built from the app's own design tokens with CSS, HTML and a small amount of inline geometric SVG. There are no third-party runtime libraries, fonts fetched over the network, images, analytics or external requests. Lato is used when installed; otherwise the system sans stack is used.
