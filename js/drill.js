// OS Intuition Drill — eight scenario MCQs with feedback and a persisted best score.

const POINTS = { best: 10, acceptable: 5, weak: 0 };
const QUALITY_LABEL = { best: 'Best', acceptable: 'Acceptable', weak: 'Weak' };
const QUALITY_ORDER = { best: 0, acceptable: 1, weak: 2 };
const QUESTION_COUNT = 8;
const MAX_SCORE = QUESTION_COUNT * 10;

const QUESTIONS = [
  {
    id: 'response-time',
    topic: 'Scheduling · response time',
    prompt: 'A server mixes 200 ms batch jobs with many 5 ms interactive requests. Users complain about lag, while batch throughput is fine. Which policy change most directly improves average response time?',
    options: [
      { text: 'Replace Round Robin with a much larger quantum so each job finishes sooner.', quality: 'weak', feedback: 'A larger quantum makes Round Robin behave more like FCFS. Long jobs hold the CPU longer, so interactive requests start even later.' },
      { text: 'Use Round Robin with a small quantum, or MLFQ so new short arrivals get CPU quickly.', quality: 'best', feedback: 'Response time is time to first run. Rotation or a top-priority queue starts new short jobs quickly instead of parking them behind the batch job.' },
      { text: 'Switch to non-preemptive SJF; it always improves response time.', quality: 'acceptable', feedback: 'SJF starts short jobs earlier once the CPU frees up, which often helps response. But it is non-preemptive, so a long job already running still blocks newcomers.' },
    ],
    model: 'Response time measures time to first run. FCFS lets a 200 ms job delay every 5 ms request behind it (the convoy effect). Round Robin with a small quantum rotates runnable jobs, and MLFQ puts new arrivals in the top queue. Both start short requests sooner, at the cost of more switches and worse turnaround for long jobs.',
  },
  {
    id: 'convoy',
    topic: 'Scheduling · convoy effect',
    prompt: 'Four jobs arrive as A(0,40), B(1,3), C(2,3), D(3,2). Under First-Come, First-Served, B, C and D each wait roughly 37–39 ticks while the CPU stays 100% busy. What is this called?',
    options: [
      { text: 'Starvation caused by Round Robin’s quantum.', quality: 'acceptable', feedback: 'Starvation is a real scheduling problem, but Round Robin is not running here and the pattern is specific to FCFS ordering. This is the convoy effect.' },
      { text: 'Thrashing, because the scheduler is spending its time paging.', quality: 'weak', feedback: 'Thrashing is memory pressure causing constant page faults. Here the CPU is doing useful work — just the wrong order of work.' },
      { text: 'The convoy effect: short jobs pile up behind one long job.', quality: 'best', feedback: 'Exactly. FCFS runs A to completion first, so every short job behind it waits about as long as A’s whole burst.' },
    ],
    model: 'This is the convoy effect: one long CPU-bound job at the front of an FCFS queue delays every short job behind it. Throughput and CPU utilisation look fine, but turnaround and response for the short jobs are terrible. Shortest-job-first policies or preemption reduce it.',
  },
  {
    id: 'tlb-minor',
    topic: 'Virtual memory · TLB and page faults',
    prompt: 'A load misses the TLB. The page-table walk then finds a PTE with valid = 0, but the page is already sitting in RAM in the page cache. What happens next?',
    options: [
      { text: 'A major fault: the kernel reads the page from disk, updates the PTE, and retries the instruction.', quality: 'acceptable', feedback: 'The trap and retry are right, but this is not a major fault. The page is already in RAM, so no device I/O is needed.' },
      { text: 'A minor fault: the kernel installs a valid PTE without disk I/O and retries the instruction; the TLB miss itself only cost a page-table walk.', quality: 'best', feedback: 'Correct. The TLB miss means walking the page table. valid = 0 then traps; because the page is already in RAM, it is a minor fault with no disk read.' },
      { text: 'A context switch to the page daemon; the instruction resumes halfway through.', quality: 'weak', feedback: 'Page faults trap to the kernel, but there is no dedicated page daemon that resumes an instruction halfway. The faulting instruction always restarts from the beginning.' },
    ],
    model: 'A TLB miss makes the MMU walk the page table (up to four reads on x86-64). If it finds valid = 0, the access raises a page fault. Since the page is already in RAM, the kernel only needs to install a valid PTE (a minor fault; copy-on-write or a shared page can also land here), then retries the instruction. A major fault would require a disk or SSD read and take milliseconds; an invalid address would raise SIGSEGV instead.',
  },
  {
    id: 'while-cond',
    topic: 'Concurrency · condition variables',
    prompt: 'A consumer writes “if (count == 0) wait(&not_empty, &m);” instead of a while loop. Why is that a bug?',
    options: [
      { text: 'It is not a bug: wait() holds the mutex while sleeping, so count cannot change before the consumer wakes.', quality: 'weak', feedback: 'wait() releases the mutex while sleeping, precisely so producers can add items. Holding it would cause deadlock.' },
      { text: 'It only mishandles spurious wakeups; real signals from signal() are always reliable.', quality: 'acceptable', feedback: 'Spurious wakeups are one problem, but not the only one. Another consumer can consume the item before this waiter reacquires the mutex.' },
      { text: 'Any of three things can leave the predicate false after wait returns: a spurious wakeup, another consumer taking the item first, or a stale wakeup after a signal fired early. The consumer must re-check in a loop.', quality: 'best', feedback: 'Correct. wait() is only a hint that the predicate may have changed. Only re-checking the predicate under the mutex decides whether to proceed or sleep again.' },
    ],
    model: 'POSIX allows wait() to return without a signal (spurious wakeup). Even a real signal can be followed by another consumer grabbing the item before this waiter reacquires the mutex. And if a signal fired before the waiter slept and no waiter was registered, it is lost; the predicate is still false when the waiter eventually wakes. A while loop re-checks the predicate after every wakeup, so all three cases collapse into “check again”.',
  },
  {
    id: 'deadlock-fix',
    topic: 'Concurrency · deadlock prevention',
    prompt: 'Two threads each need locks A and B. T1 takes A then asks for B; T2 takes B then asks for A. A reviewer can request one change before release. Which fix actually prevents deadlock?',
    options: [
      { text: 'Use try-lock for the second lock; if it fails, release the first, back off, and retry from the start.', quality: 'acceptable', feedback: 'This works: releasing A when B is unavailable removes hold-and-wait (or “no preemption”) and breaks the cycle. It is a valid prevention pattern, though it adds retry logic and possible livelock without backoff.' },
      { text: 'Raise both threads’ priorities and add a five-second timeout on lock acquisition.', quality: 'weak', feedback: 'Neither changes the wait-for cycle. A timeout only tells you how long to wait before noticing the deadlock; it is detection, not prevention.' },
      { text: 'Give the locks a global order and require every thread to acquire A before B.', quality: 'best', feedback: 'Correct. A global lock order removes circular wait: T2 now waits for A while holding nothing, so T1 can take B, finish and release both.' },
    ],
    model: 'Deadlock needs all four Coffman conditions: mutual exclusion, hold-and-wait, no preemption and circular wait. A global lock order (A before B) removes circular wait. Try-lock with release and backoff also prevents it by breaking hold-and-wait, at the cost of retries. Timeouts and priority changes do not remove the cycle; timeouts only detect that you are stuck.',
  },
  {
    id: 'container-oom',
    topic: 'Containers · namespaces, cgroups, OOM',
    prompt: 'A container’s main process is killed with exit code 137. Inside the container it could see only its own PIDs, and it had a 256 MiB memory limit. The host had gigabytes of RAM free. Which pair explains what happened?',
    options: [
      { text: 'A PID namespace hid the other processes; the host ran out of memory, so the OOM killer picked this container by chance.', quality: 'acceptable', feedback: 'The PID-namespace half is right. But the host had plenty of free RAM, so the trigger was the container’s own cgroup memory limit, not host-wide pressure.' },
      { text: 'The container’s guest kernel ran out of memory inside its virtual machine.', quality: 'weak', feedback: 'A container does not have its own guest kernel. It shares the host kernel; isolation comes from namespaces, cgroups and similar features, not a hypervisor.' },
      { text: 'A PID namespace hid the other processes; the cgroup memory limit was reached, so the kernel OOM-killed the process (SIGKILL, 128 + 9 = 137).', quality: 'best', feedback: 'Correct. Namespaces restrict what the process can see; cgroups enforce how much it can use. Hitting memory.max triggers reclaim, then an OOM kill inside the cgroup. Exit 137 means SIGKILL.' },
    ],
    model: 'Namespaces shape visibility: a PID namespace makes the container’s first process PID 1 and hides outside processes. Cgroups shape resource usage: memory.max = 256 MiB. When the group hits its ceiling and reclaim fails, the kernel OOM-kills a process in the group, regardless of free RAM on the host. A shell reports death by SIGKILL (signal 9) as 128 + 9 = 137. To diagnose, check memory.events and memory.current for the cgroup.',
  },
  {
    id: 'fork-cow',
    topic: 'Processes · copy-on-write fork',
    prompt: 'A 4 GB parent process calls fork(), and the child immediately calls execve(). Why is the fork still fast?',
    options: [
      { text: 'fork does not copy memory immediately: child and parent share pages marked copy-on-write, and a page is copied only when one side writes it.', quality: 'acceptable', feedback: 'That is the right mechanism, and it is why fork is cheap. It becomes the best answer once you add what gets copied up front (page tables and PCB) and why execve means most data pages are never copied.' },
      { text: 'fork copies all 4 GB eagerly, but modern RAM is fast enough that nobody notices.', quality: 'weak', feedback: 'Copying 4 GB on every fork would be very noticeable and would make fork+exec shells extremely slow. The kernel avoids that copy with copy-on-write.' },
      { text: 'fork copies page tables and metadata, marks both address spaces’ pages copy-on-write, and execve then discards them — so data pages are usually never copied at all.', quality: 'best', feedback: 'Correct. The up-front cost is page-table and bookkeeping copies, not the resident data. Copy-on-write defers any data copy to the first write, and execve replaces the image before that usually happens.' },
    ],
    model: 'fork() copies the PCB, file descriptors and page tables, and maps the same physical frames into both processes as copy-on-write. No resident data pages are copied up front. A write by either process would trigger a protection fault, allocate a new frame and copy just that page. Because the child calls execve(), which tears down the address space and loads a new image, most of those pages are never copied at all.',
  },
  {
    id: 'belady',
    topic: 'Virtual memory · Belady anomaly',
    prompt: 'You add a fourth frame to a 3-frame cache for the same reference string, and one replacement algorithm records more faults than before. Which algorithm is the classic culprit, and why?',
    options: [
      { text: 'LRU, because with more frames older pages survive longer and end up being evicted later.', quality: 'weak', feedback: 'LRU has the stack property: the pages it keeps with 3 frames are a subset of those kept with 4, so adding frames can never increase its faults.' },
      { text: 'FIFO, because it evicts in load order, and its 4-frame resident set is not a superset of its 3-frame set.', quality: 'best', feedback: 'Correct. FIFO can evict a page that was loaded early but is about to be reused, and a larger frame set changes the load order in a way that can cause more faults. That is Belady’s anomaly.' },
      { text: 'Clock (second-chance), because its hand sweeps a larger circle and gives fewer second chances per page.', quality: 'acceptable', feedback: 'Clock is an LRU approximation and can occasionally show Belady-like anomalies too (the lab shows one). But the classic, textbook culprit is FIFO, and a larger circle does not inherently reduce second chances.' },
    ],
    model: 'Belady’s anomaly is the classic FIFO result: on 1,2,3,4,1,2,5,1,2,3,4,5, FIFO takes 9 faults with 3 frames and 10 with 4. FIFO replaces in load order and has no stack property, so the 4-frame resident set need not contain the 3-frame set. LRU (and OPT) have the stack property and cannot show the anomaly. Clock is an approximation, so it can occasionally exhibit a similar effect — the lab’s Belady preset shows Clock going 9 → 10 too — but FIFO is the canonical answer.',
  },
];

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

function shuffle(list) {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function percent(score) {
  return Math.round((score / MAX_SCORE) * 100);
}

export function mountDrill(root, ctx = {}) {
  const announce = (message) => { if (typeof ctx.announce === 'function') ctx.announce(message); };
  const bestFromProgress = () => {
    const p = typeof ctx.getProgress === 'function' ? ctx.getProgress() : { drillBest: 0 };
    return Number(p && p.drillBest) || 0;
  };

  const state = {
    index: 0,
    answers: Array(QUESTION_COUNT).fill(null),
    selected: null,
    finished: false,
    bestAtStart: bestFromProgress(),
    newBest: false,
    decks: QUESTIONS.map((q) => ({ ...q, options: shuffle(q.options) })),
  };

  function scoreSoFar() {
    return state.answers.reduce((sum, answer) => sum + (answer ? answer.points : 0), 0);
  }

  // ── Skeleton ──────────────────────────────────────────────────────────────
  const bestChip = el('span', { class: 'meta-chip is-done', id: 'drill-best-chip' });
  const header = el('header', { class: 'page-head' },
    el('span', { class: 'eyebrow' }, 'Drill · OS intuition'),
    el('h1', { id: 'drill-title' }, 'OS Intuition Drill'),
    el('p', { class: 'page-sub' }, 'Eight quick scenarios from across the course. Choose what the system actually does, then compare your reasoning with a model answer. Best score is saved on this device.'),
    el('div', { class: 'meta-chips' },
      el('span', { class: 'meta-chip' }, '8 scenarios'),
      el('span', { class: 'meta-chip' }, 'Best 10 pts each'),
      bestChip,
    ),
  );
  const body = el('div', { class: 'drill-body', id: 'drill-body' });
  const page = el('section', { class: 'lab-page drill-page', 'aria-labelledby': 'drill-title' }, header, body);
  root.replaceChildren(page);

  function updateBestChip() {
    const best = Math.max(bestFromProgress(), state.bestAtStart);
    bestChip.textContent = best > 0 ? `Best: ${best}%` : 'No best yet';
  }

  // ── Question view ────────────────────────────────────────────────────────
  function renderQuestion() {
    const q = state.decks[state.index];
    const current = state.answers[state.index];
    const score = scoreSoFar();
    updateBestChip();

    const fill = el('span', { class: 'drill-progress-fill', style: { width: `${((state.index + (current ? 1 : 0)) / QUESTION_COUNT) * 100}%` } });
    const top = el('div', { class: 'drill-top' },
      el('span', { class: 'eyebrow' }, `Question ${state.index + 1} of ${QUESTION_COUNT}`),
      el('span', { class: 'drill-score-live' }, `Score ${score} / ${MAX_SCORE}`),
    );
    const progress = el('div', {
      class: 'drill-progress', role: 'progressbar', 'aria-label': 'Drill progress',
      'aria-valuemin': '0', 'aria-valuemax': String(QUESTION_COUNT), 'aria-valuenow': String(state.index + (current ? 1 : 0)),
    }, fill);

    const optionButtons = [];
    const optionsWrap = el('div', { class: 'drill-options', role: 'group', 'aria-label': 'Answer options' });
    q.options.forEach((option, optionIndex) => {
      const letter = String.fromCharCode(65 + optionIndex);
      let cls = 'drill-option';
      if (current) {
        cls += ' is-locked';
        if (optionIndex === current.optionIndex) cls += ` is-selected is-${option.quality}`;
        else if (option.quality === 'best') cls += ' is-answer';
        else cls += ' is-dim';
      }
      const btn = el('button', {
        class: cls,
        type: 'button',
        dataset: { index: String(optionIndex), quality: option.quality },
        disabled: Boolean(current),
        'aria-label': `Option ${letter}: ${option.text}`,
      },
        el('span', { class: 'drill-option-letter', 'aria-hidden': 'true' }, letter),
        el('span', { class: 'drill-option-text' }, option.text),
        current && optionIndex === current.optionIndex
          ? el('span', { class: `quality-badge is-${option.quality}` }, QUALITY_LABEL[option.quality])
          : null,
      );
      btn.addEventListener('click', () => answer(optionIndex));
      optionButtons.push(btn);
      optionsWrap.appendChild(btn);
    });

    const card = el('section', { class: 'drill-card', 'aria-labelledby': 'drill-question' },
      el('span', { class: 'drill-topic' }, q.topic),
      el('h2', { class: 'drill-prompt', id: 'drill-question', tabindex: '-1' }, q.prompt),
      optionsWrap,
    );

    let feedback = null;
    if (current) {
      const chosen = q.options[current.optionIndex];
      feedback = el('div', { class: `drill-feedback is-${chosen.quality}`, id: 'drill-feedback' },
        el('div', { class: 'drill-feedback-head' },
          el('span', { class: 'eyebrow' }, 'Your answer'),
          el('span', { class: `quality-badge is-${chosen.quality}` }, QUALITY_LABEL[chosen.quality]),
          el('span', { class: 'drill-points' }, `+${current.points} pts`),
        ),
        el('p', { class: 'drill-feedback-text' }, chosen.feedback),
        el('div', { class: 'drill-model' },
          el('span', { class: 'eyebrow' }, 'Model answer'),
          el('p', null, q.model),
        ),
      );
    }

    const isLast = state.index === QUESTION_COUNT - 1;
    const nextBtn = current
      ? el('button', { class: 'btn btn-primary', id: 'drill-next', type: 'button' }, isLast ? 'See results →' : 'Next scenario →')
      : null;
    if (nextBtn) nextBtn.addEventListener('click', nextQuestion);

    const actions = el('div', { class: 'drill-actions' },
      el('span', { class: 'lab-hint' }, current ? 'Read the model answer, then continue.' : 'Pick the answer that best matches how the system works.'),
      nextBtn || el('span', { class: 'drill-awaiting', 'aria-hidden': 'true' }, 'Select an option to continue'),
    );

    body.replaceChildren(el('div', { class: 'drill-shell' },
      el('div', { class: 'drill-topwrap' }, top, progress),
      card,
      feedback,
      actions,
    ));

    if (current) {
      if (nextBtn) nextBtn.focus({ preventScroll: false });
    } else if (document.activeElement && document.body.contains(document.activeElement) && document.activeElement !== document.body) {
      // Moving from the previous question: put focus on the new question heading.
      const heading = document.getElementById('drill-question');
      if (heading) heading.focus({ preventScroll: true });
    }
  }

  function answer(optionIndex) {
    if (state.answers[state.index]) return;
    const q = state.decks[state.index];
    const option = q.options[optionIndex];
    state.answers[state.index] = { optionIndex, quality: option.quality, points: POINTS[option.quality] };
    state.selected = optionIndex;
    renderQuestion();
    announce(`${QUALITY_LABEL[option.quality]} answer. ${option.feedback}`);
  }

  function nextQuestion() {
    if (!state.answers[state.index]) return;
    if (state.index < QUESTION_COUNT - 1) {
      state.index += 1;
      state.selected = null;
      renderQuestion();
      const heading = document.getElementById('drill-question');
      if (heading) heading.focus({ preventScroll: true });
      announce(`Question ${state.index + 1} of ${QUESTION_COUNT}.`);
      return;
    }
    finish();
  }

  // ── Results view ─────────────────────────────────────────────────────────
  function finish() {
    state.finished = true;
    const score = scoreSoFar();
    const pct = percent(score);
    const previousBest = Math.max(bestFromProgress(), state.bestAtStart);
    state.newBest = pct > previousBest;
    if (pct > bestFromProgress()) {
      if (typeof ctx.updateProgress === 'function') ctx.updateProgress({ drillBest: pct });
    }
    updateBestChip();
    renderResults(score, pct);
    announce(`Drill complete. Score ${score} out of ${MAX_SCORE}, ${pct} percent. Best ${Math.max(pct, previousBest)} percent.`);
  }

  function renderResults(score, pct) {
    const best = Math.max(bestFromProgress(), state.bestAtStart, pct);
    const headline = score === MAX_SCORE ? 'Clean sweep.' : pct >= 75 ? 'Strong intuition.' : pct >= 50 ? 'A solid foundation.' : 'Worth another pass.';
    const verdict = pct >= 75 ? 'best' : pct >= 50 ? 'acceptable' : 'weak';

    const breakdown = el('ol', { class: 'drill-breakdown' },
      state.decks.map((q, index) => {
        const answer = state.answers[index];
        const option = answer ? q.options[answer.optionIndex] : null;
        return el('li', { class: 'drill-breakdown-row' },
          el('span', { class: 'breakdown-no' }, String(index + 1).padStart(2, '0')),
          el('div', { class: 'breakdown-main' },
            el('span', { class: 'breakdown-topic' }, q.topic),
            el('span', { class: 'breakdown-answer' }, option ? option.text : 'No answer'),
          ),
          el('span', { class: `quality-badge is-${answer ? answer.quality : 'weak'}` }, answer ? QUALITY_LABEL[answer.quality] : '—'),
          el('span', { class: 'breakdown-points' }, `${answer ? answer.points : 0}/${POINTS.best}`),
        );
      }),
    );

    const retryBtn = el('button', { class: 'btn btn-primary', id: 'drill-retry', type: 'button' }, 'Try again');
    retryBtn.addEventListener('click', retry);
    const backLink = el('a', { class: 'btn', href: '#/lesson/what-is-an-os/1' }, 'Back to lessons');

    body.replaceChildren(el('div', { class: 'drill-shell drill-results', id: 'drill-results' },
      el('div', { class: 'drill-result-head' },
        el('span', { class: 'eyebrow' }, 'Results'),
        el('h2', { class: 'drill-result-title', id: 'drill-results-title', tabindex: '-1' }, `${headline} ${score} / ${MAX_SCORE}`),
        el('p', { class: 'drill-result-score' },
          el('strong', null, `${pct}%`),
          ' ',
          state.newBest ? '— new best!' : `— best stays ${best}%.`,
        ),
      ),
      el('div', { class: `drill-verdict is-${verdict}` },
        el('span', { class: 'eyebrow' }, state.newBest ? 'New personal best' : 'Personal best'),
        el('p', null, state.newBest
          ? `You beat your previous best of ${state.bestAtStart}% (now ${best}%). Best scores are stored on this device.`
          : `Best score: ${best}%. ${pct === best ? 'You matched it this run.' : 'Run it again to beat it — the scenarios are the same, the options are reshuffled.'}`),
      ),
      el('div', { class: 'drill-breakdown-wrap' },
        el('span', { class: 'eyebrow' }, 'Scenario breakdown'),
        breakdown,
      ),
      el('div', { class: 'drill-actions drill-result-actions' }, retryBtn, backLink),
    ));
    const heading = document.getElementById('drill-results-title');
    if (heading) heading.focus({ preventScroll: true });
  }

  function retry() {
    state.index = 0;
    state.answers = Array(QUESTION_COUNT).fill(null);
    state.selected = null;
    state.finished = false;
    state.newBest = false;
    state.bestAtStart = bestFromProgress();
    state.decks = QUESTIONS.map((q) => ({ ...q, options: shuffle(q.options) }));
    renderQuestion();
    const heading = document.getElementById('drill-question');
    if (heading) heading.focus({ preventScroll: true });
    announce('New attempt. Question 1 of 8.');
  }

  renderQuestion();
  announce('OS Intuition Drill ready. Question 1 of 8.');
  return function destroy() {};
}
