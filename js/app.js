// OS Internals — course shell, router, lesson player, search, theme, persistence.

import {
  LESSONS, MODULES, TOTAL_STEPS, getLesson, getLessonPosition, buildSearchIndex, SEARCH_TOOLS,
} from './lessons.js';
import { renderView, viewAria } from './views.js';
import { mountSchedulerLab } from './playground.js';
import { mountPagingLab } from './paging-lab.js';
import { mountDrill } from './drill.js';

const PROGRESS_KEY = 'osi:progress:v1';
const THEME_KEY = 'osi:theme';
const AUTOPLAY_MS = 4200;

// ── DOM helpers ─────────────────────────────────────────────────────────────

function append(node, children) {
  for (const child of children) {
    if (child == null || child === false || child === true) continue;
    if (Array.isArray(child)) append(node, child);
    else if (child instanceof Node) node.appendChild(child);
    else node.appendChild(document.createTextNode(String(child)));
  }
}

function h(tag, attrs, ...children) {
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

const ICONS = {
  play: '<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M4.2 2.6 12.6 8l-8.4 5.4Z" fill="currentColor"/></svg>',
  pause: '<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><rect x="3.4" y="2.6" width="3.2" height="10.8" rx=".7" fill="currentColor"/><rect x="9.4" y="2.6" width="3.2" height="10.8" rx=".7" fill="currentColor"/></svg>',
  expand: '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="M9.8 2.4h3.8v3.8M6.2 13.6H2.4V9.8M13.6 2.4 9.2 6.8M2.4 13.6l4.4-4.4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  shrink: '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="M13 6.4H9.6V3M3 9.6h3.4V13M9.6 6.4 13.4 2.6M6.4 9.6 2.6 13.4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  check: '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="m2.8 8.4 3.2 3.2 7.2-7.4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
};

function icon(name) {
  const span = document.createElement('span');
  span.className = 'ui-icon';
  span.setAttribute('aria-hidden', 'true');
  span.style.display = 'inline-flex';
  span.innerHTML = ICONS[name]; // static, trusted icon markup only
  return span;
}

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

const dom = {};
const refs = {};

function cacheDom() {
  for (const id of [
    'menu-btn', 'sidebar', 'sidebar-close', 'backdrop', 'course-nav', 'main', 'view',
    'progress-count', 'progress-pct', 'progress-bar', 'progress-fill', 'reset-progress',
    'search-trigger', 'search-kbd', 'theme-btn', 'search-modal', 'search-input',
    'search-results', 'search-close', 'confirm-modal', 'confirm-cancel', 'confirm-ok',
    'toast', 'live',
  ]) {
    refs[id] = document.getElementById(id);
  }
}

// ── Persistence ─────────────────────────────────────────────────────────────

function defaultProgress() {
  return { completed: [], last: null, drillBest: 0 };
}

function normalizeProgress(raw) {
  const clean = defaultProgress();
  if (!raw || typeof raw !== 'object') return clean;
  const validIds = new Set(LESSONS.map((lesson) => lesson.id));
  if (Array.isArray(raw.completed)) {
    clean.completed = [...new Set(raw.completed.filter((id) => typeof id === 'string' && validIds.has(id)))];
  }
  if (raw.last && typeof raw.last === 'object' && validIds.has(raw.last.lesson)) {
    const lesson = getLesson(raw.last.lesson);
    clean.last = { lesson: raw.last.lesson, step: clampStep(raw.last.step, lesson.steps.length) };
  }
  if (typeof raw.drillBest === 'number' && Number.isFinite(raw.drillBest)) {
    clean.drillBest = Math.max(0, Math.min(100, Math.round(raw.drillBest)));
  }
  return clean;
}

function loadProgress() {
  try {
    const raw = localStorage.getItem(PROGRESS_KEY);
    if (!raw) return defaultProgress();
    return normalizeProgress(JSON.parse(raw));
  } catch (err) {
    return defaultProgress();
  }
}

function saveProgress() {
  try { localStorage.setItem(PROGRESS_KEY, JSON.stringify(progress)); } catch (err) { /* storage may be unavailable */ }
}

let progress = defaultProgress();

function updateProgress(patch) {
  if (!patch || typeof patch !== 'object') return;
  progress = normalizeProgress({ ...progress, ...patch });
  saveProgress();
}

// ── Small utilities ─────────────────────────────────────────────────────────

function clampStep(raw, count) {
  let n = 1;
  if (typeof raw === 'number' && Number.isFinite(raw)) n = Math.trunc(raw);
  else if (typeof raw === 'string' && /^\d+$/.test(raw.trim())) n = parseInt(raw.trim(), 10);
  if (!Number.isFinite(n) || n < 1) n = 1;
  return Math.min(count, n);
}

function reducedMotion() {
  return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function isTypingTarget(target) {
  if (!target || !(target instanceof Element)) return false;
  if (target.isContentEditable) return true;
  return ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
}

let toastTimer = null;
function showToast(message) {
  if (!refs.toast) return;
  refs.toast.textContent = message;
  refs.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { refs.toast.hidden = true; }, 2600);
}

function announce(message) {
  if (!refs.live) return;
  refs.live.textContent = message;
}

// ── Theme ───────────────────────────────────────────────────────────────────

let themeTimer = null;

function currentTheme() {
  return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
}

function applyThemeMeta(theme) {
  const btn = refs['theme-btn'];
  if (!btn) return;
  const next = theme === 'dark' ? 'light' : 'dark';
  const label = `Switch to ${next} theme`;
  btn.setAttribute('aria-label', label);
  btn.setAttribute('title', label);
  btn.setAttribute('aria-pressed', theme === 'dark' ? 'true' : 'false');
}

function initTheme() {
  applyThemeMeta(currentTheme());
  refs['theme-btn'].addEventListener('click', () => {
    const root = document.documentElement;
    const next = currentTheme() === 'dark' ? 'light' : 'dark';
    if (!reducedMotion()) {
      root.classList.add('theme-switching');
      clearTimeout(themeTimer);
      themeTimer = setTimeout(() => root.classList.remove('theme-switching'), 240);
    }
    root.setAttribute('data-theme', next);
    try { localStorage.setItem(THEME_KEY, next); } catch (err) { /* ignore */ }
    applyThemeMeta(next);
    announce(`${next === 'dark' ? 'Dark' : 'Light'} theme enabled.`);
  });
}

// ── Body scroll lock coordination ───────────────────────────────────────────

const scrollLocks = { drawer: false, search: false, confirm: false, fullscreen: false };
function syncScrollLock() {
  document.body.classList.toggle('no-scroll', Object.values(scrollLocks).some(Boolean));
}

// ── Drawer (mobile navigation) ──────────────────────────────────────────────

const mobileMq = window.matchMedia('(max-width: 1023px)');
let drawerOpen = false;

function syncSidebarInert() {
  refs.sidebar.inert = mobileMq.matches && !drawerOpen;
}

function openDrawer() {
  if (drawerOpen || !mobileMq.matches) return;
  drawerOpen = true;
  refs.sidebar.classList.add('is-open');
  refs.backdrop.hidden = false;
  refs['menu-btn'].setAttribute('aria-expanded', 'true');
  refs['menu-btn'].setAttribute('aria-label', 'Close course navigation');
  scrollLocks.drawer = true;
  syncScrollLock();
  syncSidebarInert();
  refs['sidebar-close'].focus();
}

function closeDrawer({ restoreFocus = true } = {}) {
  if (!drawerOpen) { syncSidebarInert(); return; }
  drawerOpen = false;
  refs.sidebar.classList.remove('is-open');
  refs.backdrop.hidden = true;
  refs['menu-btn'].setAttribute('aria-expanded', 'false');
  refs['menu-btn'].setAttribute('aria-label', 'Open course navigation');
  scrollLocks.drawer = false;
  syncScrollLock();
  syncSidebarInert();
  if (restoreFocus && mobileMq.matches) refs['menu-btn'].focus();
}

function initDrawer() {
  refs['menu-btn'].addEventListener('click', () => {
    if (drawerOpen) closeDrawer();
    else openDrawer();
  });
  refs['sidebar-close'].addEventListener('click', () => closeDrawer());
  refs.backdrop.addEventListener('click', () => closeDrawer());
  refs.sidebar.addEventListener('click', (event) => {
    const link = event.target instanceof Element ? event.target.closest('a') : null;
    if (link && drawerOpen) closeDrawer({ restoreFocus: false });
  });
  const onMqChange = () => {
    if (!mobileMq.matches) closeDrawer({ restoreFocus: false });
    syncSidebarInert();
  };
  if (mobileMq.addEventListener) mobileMq.addEventListener('change', onMqChange);
  else if (mobileMq.addListener) mobileMq.addListener(onMqChange);
  syncSidebarInert();
}

// ── Sidebar ─────────────────────────────────────────────────────────────────

function refreshSidebarProgress() {
  const done = new Set(progress.completed);
  const count = done.size;
  const total = LESSONS.length;
  const pct = Math.round((count / total) * 100);
  refs['progress-count'].textContent = `${count} of ${total} complete`;
  refs['progress-pct'].textContent = `${pct}%`;
  refs['progress-fill'].style.width = `${pct}%`;
  refs['progress-bar'].setAttribute('aria-valuenow', String(count));
  refs['progress-bar'].setAttribute('aria-valuemax', String(total));
}

function routeFor(route) {
  if (!route) return '';
  if (route.name === 'home') return '#/';
  if (route.name === 'lesson') return `#/lesson/${route.id}/${route.step}`;
  if (route.name === 'scheduler') return '#/playground/scheduler';
  if (route.name === 'paging') return '#/playground/paging';
  if (route.name === 'drill') return '#/drill/intuition';
  return '';
}

function refreshSidebar() {
  const nav = refs['course-nav'];
  const activeHash = routeFor(currentRoute);
  const completed = new Set(progress.completed);
  nav.replaceChildren();
  for (const mod of MODULES) {
    const lessons = LESSONS.filter((lesson) => lesson.module === Number(mod.number));
    const section = h('section', { class: 'nav-module', 'aria-label': `Module ${mod.number}: ${mod.title}` },
      h('h2', { class: 'nav-module-head' },
        h('span', { class: 'nav-module-no' }, mod.number),
        h('span', null, mod.title),
      ),
      lessons.map((lesson) => {
        const idx = LESSONS.indexOf(lesson) + 1;
        const href = `#/lesson/${lesson.id}/1`;
        const active = currentRoute && currentRoute.name === 'lesson' && currentRoute.id === lesson.id;
        const isDone = completed.has(lesson.id);
        return h('a', {
          class: `lesson-link${active ? ' is-active' : ''}`,
          href,
          dataset: { lesson: lesson.id, href },
          'aria-current': active ? 'page' : null,
          'aria-label': `Lesson ${idx}: ${lesson.title}${isDone ? ' (completed)' : ''}`,
        },
          h('span', { class: 'lesson-index' }, String(idx).padStart(2, '0')),
          h('span', { class: 'lesson-title' }, lesson.title),
          h('span', { class: 'lesson-check', 'aria-hidden': 'true' }, isDone ? '✓' : ''),
        );
      }),
    );
    nav.appendChild(section);
  }
  refreshSidebarProgress();
  updateToolLinks();
}

function updateToolLinks() {
  const tool = currentRoute && ['scheduler', 'paging', 'drill'].includes(currentRoute.name) ? currentRoute.name : '';
  for (const link of $$('.tool-link')) {
    const isActive = link.dataset.tool === tool;
    link.classList.toggle('is-active', isActive);
    if (isActive) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
}

// ── Router state ────────────────────────────────────────────────────────────

let currentRoute = null;
let current = { type: null, id: null, step: null, cleanup: null, lessonEls: null };
let autoplayOn = false;
let autoplayTimer = null;

function parseRoute(hash = window.location.hash) {
  let raw = hash || '';
  if (raw.startsWith('#')) raw = raw.slice(1);
  if (raw === '' || raw === '/') return { name: 'home' };
  const rawParts = raw.split('/').filter((part) => part.length > 0);
  const parts = rawParts.map((part) => {
    try { return decodeURIComponent(part); } catch (err) { return part; }
  });
  if (parts[0] === 'lesson' && (parts.length === 2 || parts.length === 3)) {
    return { name: 'lesson', id: parts[1], rawStep: parts[2] };
  }
  if (parts.length === 2 && parts[0] === 'playground' && parts[1] === 'scheduler') return { name: 'scheduler' };
  if (parts.length === 2 && parts[0] === 'playground' && parts[1] === 'paging') return { name: 'paging' };
  if (parts.length === 2 && parts[0] === 'drill' && parts[1] === 'intuition') return { name: 'drill' };
  return { name: 'notfound', path: raw.replace(/^\/+/, '') };
}

function focusMain() {
  if (!refs.main) return;
  try { refs.main.focus({ preventScroll: true }); } catch (err) { refs.main.focus(); }
}

function destroyCurrent() {
  if (current.cleanup) {
    try { current.cleanup(); } catch (err) { console.error('[app] view cleanup failed', err); }
  }
  current = { type: null, id: null, step: null, cleanup: null, lessonEls: null };
}

function handleRoute({ initial = false, focus = !initial } = {}) {
  const route = parseRoute();
  currentRoute = route;

  if (route.name === 'home') {
    const lastLesson = progress.last ? getLesson(progress.last.lesson) : null;
    const lesson = lastLesson || LESSONS[0];
    const step = lastLesson && progress.last ? clampStep(progress.last.step, lesson.steps.length) : 1;
    const target = `#/lesson/${lesson.id}/${step}`;
    history.replaceState(null, '', target);
    handleRoute({ initial: false, focus: false });
    return;
  }

  if (route.name === 'lesson') {
    const lesson = getLesson(route.id);
    if (!lesson) {
      renderNotFound(route, { focus });
      return;
    }
    const step = clampStep(route.rawStep, lesson.steps.length);
    const canonical = `#/lesson/${lesson.id}/${step}`;
    if (window.location.hash !== canonical) history.replaceState(null, '', canonical);
    const sameLesson = current.type === 'lesson' && current.id === lesson.id && current.lessonEls;
    if (!sameLesson) {
      destroyCurrent();
      closeSearch({ restoreFocus: false, silent: true });
      stopAutoplay(false);
      current = { type: 'lesson', id: lesson.id, step: null, cleanup: null, lessonEls: null };
      const built = renderLessonPage(lesson);
      current.cleanup = built.cleanup;
      current.lessonEls = built.els;
      updateLessonStep(step, { scrollTop: true, initial });
      refreshSidebar();
      if (!initial) window.scrollTo(0, 0);
    } else if (current.step !== step) {
      updateLessonStep(step, { scrollTop: false });
    } else {
      progress.last = { lesson: lesson.id, step };
      saveProgress();
    }
    updateToolLinks();
    if (focus) focusMain();
    return;
  }

  if (route.name === 'scheduler' || route.name === 'paging' || route.name === 'drill') {
    destroyCurrent();
    closeSearch({ restoreFocus: false, silent: true });
    stopAutoplay(false);
    refreshSidebar();
    const ctx = {
      getProgress: () => progress,
      updateProgress,
      announce,
      toast: showToast,
      reducedMotion,
    };
    let cleanup = null;
    if (route.name === 'scheduler') cleanup = mountSchedulerLab(refs.view, ctx);
    else if (route.name === 'paging') cleanup = mountPagingLab(refs.view, ctx);
    else cleanup = mountDrill(refs.view, ctx);
    current = { type: route.name, id: null, step: null, cleanup: typeof cleanup === 'function' ? cleanup : null, lessonEls: null };
    updateToolLinks();
    window.scrollTo(0, 0);
    if (focus) focusMain();
    return;
  }

  renderNotFound(route, { focus });
}

function renderNotFound(route, { focus = true } = {}) {
  destroyCurrent();
  closeSearch({ restoreFocus: false, silent: true });
  stopAutoplay(false);
  const path = route.path || '';
  refs.view.replaceChildren(
    h('section', { class: 'notfound' },
      h('span', { class: 'eyebrow' }, '404 · Route not found'),
      h('h1', null, 'That page is not in this kernel.'),
      h('p', null, path
        ? 'No lesson, lab or drill matches '
        : 'That address does not match any lesson, lab or drill.'),
      path ? h('p', { class: 'notfound-path' }, `#/${path}`) : null,
      h('a', { class: 'btn btn-primary', href: '#/' }, 'Back to the course'),
    ),
  );
  refreshSidebar();
  updateToolLinks();
  window.scrollTo(0, 0);
  if (focus) focusMain();
}

// ── Search ──────────────────────────────────────────────────────────────────

const searchIndex = buildSearchIndex(LESSONS, SEARCH_TOOLS);
const searchState = { open: false, results: [], selected: 0, lastFocus: null };

function kindLabel(entry) {
  if (entry.type === 'lesson') return 'Lesson';
  if (entry.type === 'step') return `Step ${entry.step}`;
  return entry.context || 'Lab';
}

function searchEntries(query) {
  const q = query.trim().toLowerCase();
  if (!q) {
    const tools = searchIndex.filter((entry) => entry.type === 'tool');
    const lessons = searchIndex.filter((entry) => entry.type === 'lesson');
    return [...tools, ...lessons];
  }
  const tokens = q.split(/\s+/).filter(Boolean);
  const scored = [];
  for (const entry of searchIndex) {
    const title = entry.title.toLowerCase();
    const context = entry.context.toLowerCase();
    const inTitle = tokens.filter((token) => title.includes(token)).length;
    const inContext = tokens.filter((token) => context.includes(token)).length;
    const all = tokens.every((token) => entry.haystack.includes(token) || title.includes(token));
    if (!all) continue;
    let score = (inTitle ? 12 + inTitle * 7 : 0) + (inContext ? 4 + inContext * 2 : 0) + (title.includes(q) ? 20 : 0);
    if (entry.type === 'lesson') score += 5;
    if (entry.type === 'tool') score += 4;
    scored.push({ entry, score });
  }
  scored.sort((a, b) => b.score - a.score || a.entry.title.localeCompare(b.entry.title));
  return scored.slice(0, 28).map((item) => item.entry);
}

function renderSearchResults() {
  const list = refs['search-results'];
  const query = refs['search-input'].value;
  const results = searchEntries(query);
  searchState.results = results;
  searchState.selected = Math.min(searchState.selected, Math.max(0, results.length - 1));
  list.replaceChildren();

  if (results.length === 0) {
    list.appendChild(h('div', { class: 'search-empty' },
      h('div', null, 'No matches.'),
      h('div', null, `Nothing in the course mentions “${query.trim()}”. Try “TLB”, “deadlock” or “journal”.`),
    ));
    return;
  }

  let lastGroup = '';
  results.forEach((entry, index) => {
    const group = entry.type === 'tool' ? 'tools' : 'lessons';
    if (!query.trim() && group !== lastGroup) {
      list.appendChild(h('div', { class: 'search-group-label' }, group === 'tools' ? 'Jump to' : 'Lessons'));
      lastGroup = group;
    }
    const href = entry.type === 'tool' ? entry.href : `#/lesson/${entry.lessonId}/${entry.step}`;
    const anchor = h('a', {
      class: `search-result${index === searchState.selected ? ' is-selected' : ''}`,
      href,
      role: 'option',
      id: `search-result-${index}`,
      'aria-selected': index === searchState.selected ? 'true' : 'false',
      dataset: { index: String(index), href },
    },
      h('span', { class: 'search-result-kind' }, kindLabel(entry)),
      h('span', { class: 'search-result-main' },
        h('span', { class: 'search-result-title' }, entry.title),
        h('span', { class: 'search-result-context' }, entry.type === 'step' ? entry.context : entry.context),
        h('span', { class: 'search-result-snippet' }, entry.snippet),
      ),
    );
    anchor.addEventListener('click', (event) => {
      event.preventDefault();
      activateSearchResult(index);
    });
    anchor.addEventListener('mousemove', () => setSearchSelection(index, false));
    list.appendChild(anchor);
  });
}

function setSearchSelection(index, scroll = true) {
  if (!searchState.results.length) return;
  const next = Math.max(0, Math.min(searchState.results.length - 1, index));
  searchState.selected = next;
  for (const node of $$('.search-result', refs['search-results'])) {
    const isSelected = Number(node.dataset.index) === next;
    node.classList.toggle('is-selected', isSelected);
    node.setAttribute('aria-selected', isSelected ? 'true' : 'false');
  }
  refs['search-input'].setAttribute('aria-activedescendant', `search-result-${next}`);
  if (scroll) {
    const node = document.getElementById(`search-result-${next}`);
    if (node && node.scrollIntoView) node.scrollIntoView({ block: 'nearest' });
  }
}

function activateSearchResult(index) {
  const entry = searchState.results[index];
  if (!entry) return;
  const href = entry.type === 'tool' ? entry.href : `#/lesson/${entry.lessonId}/${entry.step}`;
  closeSearch({ restoreFocus: false });
  if (window.location.hash === href) handleRoute({ focus: true });
  else window.location.hash = href;
}

function openSearch(opener = null) {
  if (searchState.open || confirmState.open) return;
  const active = opener || document.activeElement;
  searchState.lastFocus = active instanceof HTMLElement && active !== document.body && active !== document.documentElement
    ? active
    : refs['search-trigger'];
  searchState.open = true;
  searchState.selected = 0;
  scrollLocks.search = true;
  syncScrollLock();
  refs['search-modal'].hidden = false;
  refs['search-trigger'].setAttribute('aria-expanded', 'true');
  refs['search-input'].value = '';
  refs['search-input'].removeAttribute('aria-activedescendant');
  renderSearchResults();
  if (searchState.results.length) setSearchSelection(0, false);
  refs['search-input'].focus();
}

function closeSearch({ restoreFocus = true, silent = false } = {}) {
  if (!searchState.open) return;
  searchState.open = false;
  refs['search-modal'].hidden = true;
  refs['search-trigger'].setAttribute('aria-expanded', 'false');
  scrollLocks.search = false;
  syncScrollLock();
  if (restoreFocus) {
    const target = searchState.lastFocus && document.contains(searchState.lastFocus) ? searchState.lastFocus : refs['search-trigger'];
    if (target && typeof target.focus === 'function') target.focus();
  }
}

function initSearch() {
  const isMac = /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent || '');
  refs['search-kbd'].textContent = isMac ? '⌘K' : 'Ctrl K';
  refs['search-trigger'].setAttribute('aria-label', `Search the course (${isMac ? 'Command K' : 'Control K'})`);
  refs['search-trigger'].setAttribute('aria-expanded', 'false');
  refs['search-trigger'].addEventListener('click', () => openSearch(refs['search-trigger']));
  refs['search-close'].addEventListener('click', () => closeSearch());
  refs['search-modal'].addEventListener('mousedown', (event) => {
    if (event.target === refs['search-modal']) closeSearch();
  });
  refs['search-input'].addEventListener('input', () => {
    searchState.selected = 0;
    renderSearchResults();
    if (searchState.results.length) setSearchSelection(0, false);
    else refs['search-input'].removeAttribute('aria-activedescendant');
  });
  refs['search-input'].addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setSearchSelection(searchState.selected + 1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setSearchSelection(searchState.selected - 1);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      activateSearchResult(searchState.selected);
    }
  });
}

// ── Confirm modal (reset progress) ──────────────────────────────────────────

const confirmState = { open: false, lastFocus: null };

function openConfirm(opener = null) {
  if (confirmState.open) return;
  confirmState.lastFocus = opener || (document.activeElement instanceof HTMLElement ? document.activeElement : refs['reset-progress']);
  confirmState.open = true;
  scrollLocks.confirm = true;
  syncScrollLock();
  refs['confirm-modal'].hidden = false;
  refs['confirm-cancel'].focus();
}

function closeConfirm({ restoreFocus = true } = {}) {
  if (!confirmState.open) return;
  confirmState.open = false;
  refs['confirm-modal'].hidden = true;
  scrollLocks.confirm = false;
  syncScrollLock();
  if (restoreFocus) {
    const target = confirmState.lastFocus && document.contains(confirmState.lastFocus) ? confirmState.lastFocus : refs['reset-progress'];
    if (target && typeof target.focus === 'function') target.focus();
  }
}

function doResetProgress() {
  progress = defaultProgress();
  saveProgress();
  closeConfirm({ restoreFocus: false });
  refreshSidebar();
  if (current.type === 'lesson' && current.lessonEls) {
    syncCompletionUI();
    announce('Progress reset. All lessons are marked incomplete.');
  } else {
    handleRoute({ focus: false });
  }
  showToast('Progress reset');
}

function initConfirm() {
  refs['reset-progress'].addEventListener('click', () => {
    if (drawerOpen) closeDrawer({ restoreFocus: false });
    openConfirm(refs['reset-progress']);
  });
  refs['confirm-cancel'].addEventListener('click', () => closeConfirm());
  refs['confirm-ok'].addEventListener('click', doResetProgress);
  refs['confirm-modal'].addEventListener('mousedown', (event) => {
    if (event.target === refs['confirm-modal']) closeConfirm();
  });
}

function trapFocus(container, event) {
  if (event.key !== 'Tab') return;
  const focusable = $$(
    'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])',
    container,
  ).filter((node) => !node.hasAttribute('hidden') && node.getClientRects().length > 0);
  if (focusable.length === 0) {
    event.preventDefault();
    return;
  }
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  const active = document.activeElement;
  if (event.shiftKey) {
    if (active === first || !container.contains(active)) {
      event.preventDefault();
      last.focus();
    }
  } else if (active === last || !container.contains(active)) {
    event.preventDefault();
    first.focus();
  }
}

// ── Lesson page and player ──────────────────────────────────────────────────

function buildQuestionDetails(lesson) {
  const quiz = lesson.quiz;
  const answerLine = `Answer ${String.fromCharCode(65 + quiz.answer)} — ${quiz.options[quiz.answer]}`;
  return h('section', { class: 'panel-card check-card', 'aria-label': 'Check yourself' },
    h('span', { class: 'eyebrow' }, 'Check yourself'),
    h('details', { class: 'check-details' },
      h('summary', null, quiz.q),
      h('div', { class: 'quiz-body' },
        h('ol', { class: 'quiz-options' },
          quiz.options.map((option, index) => h('li', { dataset: { letter: String.fromCharCode(65 + index) } }, option)),
        ),
        h('details', { class: 'answer-details' },
          h('summary', null, 'Show model answer'),
          h('div', { class: 'answer-box' },
            h('span', { class: 'eyebrow' }, 'Model answer'),
            h('p', { class: 'answer-line' }, answerLine),
            h('p', null, quiz.explain),
          ),
        ),
      ),
    ),
  );
}

function renderLessonPage(lesson) {
  const pos = getLessonPosition(lesson.id);
  const count = lesson.steps.length;
  const done = progress.completed.includes(lesson.id);

  refs.view.replaceChildren();
  const page = h('article', { class: 'lesson-page', 'aria-labelledby': 'lesson-title' });

  const doneChip = h('span', { class: 'meta-chip is-done', hidden: !done }, 'Completed');
  const header = h('header', { class: 'page-head' },
    h('span', { class: 'eyebrow' }, `Module ${pos.module.number} · ${pos.module.title} — Lesson ${pos.numberInModule} of ${pos.moduleCount}`),
    h('h1', { id: 'lesson-title' }, lesson.title),
    h('p', { class: 'page-sub' }, lesson.subtitle),
    h('div', { class: 'meta-chips' },
      h('span', { class: 'meta-chip' }, `${count} steps`),
      h('span', { class: 'meta-chip' }, `${lesson.minutes} min`),
      h('span', { class: 'meta-chip' }, `Module ${pos.module.number}`),
      h('span', { class: 'meta-chip' }, 'Quiz included'),
      doneChip,
    ),
  );

  const stage = h('div', { class: 'stage', id: 'stage', role: 'img', 'aria-label': 'Visualization' });
  const playBtn = h('button', { class: 'tool-btn', id: 'stage-play', type: 'button', 'aria-label': 'Play step autoplay', title: 'Play step autoplay' });
  const fsBtn = h('button', { class: 'tool-btn', id: 'stage-fullscreen', type: 'button', 'aria-label': 'Enter fullscreen', title: 'Enter fullscreen' });
  const toolbar = h('div', { class: 'stage-toolbar' },
    h('div', { class: 'stage-toolbar-left' },
      h('span', { class: 'eyebrow' }, 'Visualization'),
    ),
    h('div', { class: 'stage-tools' }, playBtn, fsBtn),
  );

  const stripButtons = lesson.steps.map((st, index) => {
    const btn = h('button', {
      class: 'step-square',
      type: 'button',
      'aria-label': `Step ${index + 1}: ${st.short}`,
      title: `${index + 1}. ${st.short}`,
      dataset: { step: String(index + 1) },
    }, String(index + 1));
    btn.addEventListener('click', () => setStep(index + 1));
    return btn;
  });
  const strip = h('div', { class: 'step-strip', role: 'group', 'aria-label': 'Lesson steps' },
    h('span', { class: 'step-strip-label' }, 'Steps'),
    stripButtons,
  );

  const stageCard = h('section', { class: 'stage-card', 'aria-label': 'Step visualization' }, toolbar, stage, strip);
  const panel = h('aside', { class: 'step-panel', id: 'step-panel', 'aria-label': 'Step details' });
  const player = h('div', { class: 'player' }, stageCard, panel);

  const takeaways = h('section', { class: 'panel-card takeaway-card', 'aria-labelledby': 'takeaways-title' },
    h('span', { class: 'eyebrow' }, 'Key takeaways'),
    h('h2', { id: 'takeaways-title' }, 'What to keep'),
    h('div', { class: 'takeaway-grid' },
      lesson.takeaways.map((text, index) => h('div', { class: 'takeaway' },
        h('span', { class: 'takeaway-no' }, String(index + 1).padStart(2, '0')),
        h('p', null, text),
      )),
    ),
  );

  const check = buildQuestionDetails(lesson);

  const markBtn = h('button', { class: 'btn btn-primary complete-btn', id: 'mark-complete', type: 'button' }, 'Mark complete');
  const prevLink = pos.prev ? h('a', { class: 'btn lesson-prev', href: `#/lesson/${pos.prev.id}/1` }, `← ${pos.prev.title}`) : null;
  const nextLink = pos.next ? h('a', { class: 'btn lesson-next', href: `#/lesson/${pos.next.id}/1` }, `${pos.next.title} →`) : null;
  const footer = h('footer', { class: 'lesson-footer' },
    h('div', { class: 'complete-wrap' }, markBtn),
    h('nav', { class: 'lesson-nav-links', 'aria-label': 'Previous and next lesson' },
      prevLink,
      nextLink || h('span', { class: 'complete-note' }, 'Last lesson in the course'),
    ),
  );

  const lower = h('div', { class: 'lesson-lower' }, takeaways, check, footer);
  page.append(header, player, lower);
  refs.view.appendChild(page);

  const els = { lesson, stage, panel, strip, stripButtons, stageCard, playBtn, fsBtn, markBtn, doneChip, player, lower, takeaways };

  const updatePlayButton = () => {
    playBtn.replaceChildren(icon(autoplayOn ? 'pause' : 'play'), h('span', null, autoplayOn ? 'Pause' : 'Play'));
    playBtn.classList.toggle('is-active', autoplayOn);
    playBtn.setAttribute('aria-label', autoplayOn ? 'Pause step autoplay' : 'Play step autoplay');
    playBtn.setAttribute('title', autoplayOn ? 'Pause step autoplay' : 'Play step autoplay');
    playBtn.setAttribute('aria-pressed', autoplayOn ? 'true' : 'false');
  };
  els.updatePlayButton = updatePlayButton;
  updatePlayButton();

  const updateFsButton = () => {
    const active = document.fullscreenElement === stageCard || stageCard.classList.contains('is-faux-fullscreen');
    fsBtn.replaceChildren(icon(active ? 'shrink' : 'expand'), h('span', null, active ? 'Exit' : 'Fullscreen'));
    fsBtn.classList.toggle('is-active', active);
    const label = active ? 'Exit fullscreen' : 'Enter fullscreen';
    fsBtn.setAttribute('aria-label', label);
    fsBtn.setAttribute('title', label);
    fsBtn.setAttribute('aria-pressed', active ? 'true' : 'false');
  };
  els.updateFsButton = updateFsButton;
  updateFsButton();

  playBtn.addEventListener('click', toggleAutoplay);

  const onFsChange = () => updateFsButton();
  document.addEventListener('fullscreenchange', onFsChange);

  const toggleFullscreen = async () => {
    const faux = stageCard.classList.contains('is-faux-fullscreen');
    if (document.fullscreenElement === stageCard) {
      try { await document.exitFullscreen(); } catch (err) { /* ignore */ }
      return;
    }
    if (faux) {
      stageCard.classList.remove('is-faux-fullscreen');
      scrollLocks.fullscreen = false;
      syncScrollLock();
      updateFsButton();
      fsBtn.focus();
      return;
    }
    if (typeof stageCard.requestFullscreen === 'function') {
      try {
        await stageCard.requestFullscreen();
        return;
      } catch (err) { /* fall through to faux fullscreen */ }
    }
    stageCard.classList.add('is-faux-fullscreen');
    scrollLocks.fullscreen = true;
    syncScrollLock();
    updateFsButton();
    fsBtn.focus();
  };
  fsBtn.addEventListener('click', toggleFullscreen);

  const cleanup = () => {
    clearTimeout(autoplayTimer);
    autoplayTimer = null;
    autoplayOn = false;
    document.removeEventListener('fullscreenchange', onFsChange);
    if (document.fullscreenElement === stageCard) {
      try { document.exitFullscreen(); } catch (err) { /* ignore */ }
    }
    stageCard.classList.remove('is-faux-fullscreen');
    scrollLocks.fullscreen = false;
    syncScrollLock();
  };

  markBtn.addEventListener('click', () => toggleComplete(lesson.id));

  syncCompletionUI();
  return { els, cleanup };
}

function updateStepStrip(els) {
  const count = els.lesson.steps.length;
  els.stripButtons.forEach((btn, index) => {
    const isCurrent = index === current.step - 1;
    const isDone = index < current.step - 1;
    btn.classList.toggle('is-current', isCurrent);
    btn.classList.toggle('is-done', isDone && !isCurrent);
    if (isCurrent) btn.setAttribute('aria-current', 'step');
    else btn.removeAttribute('aria-current');
  });
  els.stripButtons.forEach((btn) => { btn.disabled = false; });
  els.strip.ariaLabel = `Lesson steps, ${current.step} of ${count}`;
}

function updateLessonStep(stepNumber, { scrollTop = false, initial = false } = {}) {
  if (current.type !== 'lesson' || !current.lessonEls) return;
  const els = current.lessonEls;
  const lesson = els.lesson;
  const idx = clampStep(stepNumber, lesson.steps.length) - 1;
  const step = lesson.steps[idx];
  const n = idx + 1;
  const total = lesson.steps.length;
  const done = progress.completed.includes(lesson.id);

  const activeId = document.activeElement && els.panel.contains(document.activeElement)
    ? document.activeElement.id : null;

  renderView(els.stage, step.view);
  els.stage.setAttribute('aria-label', `Step ${n} of ${total}: ${step.title}. ${viewAria(step.view)}`);

  const calloutType = step.callout.type === 'remember' ? 'remember' : 'tradeoff';
  const calloutLabel = calloutType === 'remember' ? 'Remember' : 'Trade-off';
  const isFirst = n === 1;
  const isLast = n === total;
  const primaryLabel = isLast ? (done ? 'Finished ✓' : 'Finish') : 'Next →';

  const backBtn = h('button', { class: 'btn', id: 'step-back', type: 'button' }, '← Back');
  if (isFirst) backBtn.disabled = true;
  backBtn.addEventListener('click', () => setStep(n - 1));

  const nextBtn = h('button', { class: 'btn btn-primary', id: 'step-next', type: 'button' }, primaryLabel);
  nextBtn.addEventListener('click', () => {
    if (isLast) finishLesson();
    else setStep(n + 1);
  });

  els.panel.replaceChildren(
    h('div', { class: 'step-panel-top' },
      h('span', { class: 'eyebrow' }, `Step ${n} of ${total}`),
      h('span', { class: 'mono-chip' }, step.short),
    ),
    h('h2', null, step.title),
    h('p', { class: 'step-body' }, step.body),
    h('div', { class: `callout is-${calloutType}` },
      h('span', { class: 'eyebrow' }, calloutLabel),
      h('p', null, step.callout.text),
    ),
    h('div', { class: 'step-nav' }, backBtn, nextBtn),
    h('div', { class: 'kbd-hints', 'aria-label': 'Keyboard hints' },
      h('span', { class: 'hint' }, h('kbd', null, '←'), h('kbd', null, '→'), 'steps'),
      h('span', { class: 'hint' }, h('kbd', null, 'Ctrl'), h('kbd', null, 'K'), 'search'),
    ),
    h('div', { class: 'learn-box' },
      h('span', { class: 'eyebrow' }, "You'll learn"),
      h('ul', null, lesson.learn.map((item) => h('li', null, item))),
    ),
  );

  current.step = n;
  progress.last = { lesson: lesson.id, step: n };
  saveProgress();
  updateStepStrip(els);
  syncCompletionUI();

  if (activeId) {
    const target = document.getElementById(activeId);
    if (target && els.panel.contains(target) && !target.disabled) target.focus({ preventScroll: true });
  }

  announce(`Step ${n} of ${total}: ${step.title}`);

  if (scrollTop) window.scrollTo(0, 0);

  if (autoplayOn) {
    if (n >= total) stopAutoplay();
    else scheduleAutoplay();
  }
}

function setStep(stepNumber, opts = {}) {
  if (current.type !== 'lesson' || !current.lessonEls) return;
  const lesson = current.lessonEls.lesson;
  const n = clampStep(stepNumber, lesson.steps.length);
  if (n === current.step) return;
  const target = `#/lesson/${lesson.id}/${n}`;
  if (window.location.hash !== target) history.replaceState(null, '', target);
  updateLessonStep(n, opts);
}

function syncCompletionUI() {
  if (current.type !== 'lesson' || !current.lessonEls) return;
  const els = current.lessonEls;
  const done = progress.completed.includes(els.lesson.id);
  els.markBtn.textContent = done ? 'Completed ✓' : 'Mark complete';
  els.markBtn.classList.toggle('is-complete', done);
  els.markBtn.setAttribute('aria-pressed', done ? 'true' : 'false');
  els.doneChip.hidden = !done;
  const nextBtn = els.panel.querySelector('#step-next');
  if (nextBtn && current.step === els.lesson.steps.length) {
    nextBtn.textContent = done ? 'Finished ✓' : 'Finish';
  }
}

function toggleComplete(lessonId) {
  const set = new Set(progress.completed);
  const wasDone = set.has(lessonId);
  if (wasDone) set.delete(lessonId);
  else set.add(lessonId);
  progress.completed = [...set];
  progress.last = current.type === 'lesson' && current.lessonEls
    ? { lesson: current.lessonEls.lesson.id, step: current.step || 1 }
    : progress.last;
  saveProgress();
  refreshSidebar();
  syncCompletionUI();
  const title = (getLesson(lessonId) || {}).title || 'Lesson';
  if (wasDone) {
    showToast('Lesson marked as not complete');
    announce(`${title} marked as not complete.`);
  } else {
    showToast('Lesson marked complete');
    announce(`${title} marked complete.`);
  }
}

function finishLesson() {
  if (current.type !== 'lesson' || !current.lessonEls) return;
  const els = current.lessonEls;
  const lesson = els.lesson;
  const wasDone = progress.completed.includes(lesson.id);
  if (!wasDone) {
    progress.completed = [...new Set([...progress.completed, lesson.id])];
    progress.last = { lesson: lesson.id, step: current.step };
    saveProgress();
    refreshSidebar();
    syncCompletionUI();
    showToast('Lesson complete');
  } else {
    showToast('Lesson already complete');
  }
  const behavior = reducedMotion() ? 'auto' : 'smooth';
  try { els.lower.scrollIntoView({ behavior, block: 'start' }); } catch (err) { els.lower.scrollIntoView(); }
  announce(`${lesson.title} complete. Key takeaways are below.`);
}

// ── Autoplay ────────────────────────────────────────────────────────────────

function scheduleAutoplay() {
  clearTimeout(autoplayTimer);
  if (!autoplayOn) return;
  autoplayTimer = setTimeout(() => {
    if (current.type !== 'lesson' || !current.lessonEls) { stopAutoplay(false); return; }
    const total = current.lessonEls.lesson.steps.length;
    if (current.step >= total) { stopAutoplay(); return; }
    setStep(current.step + 1);
    if (current.step >= total) stopAutoplay();
  }, AUTOPLAY_MS);
}

function stopAutoplay(updateButton = true) {
  autoplayOn = false;
  clearTimeout(autoplayTimer);
  autoplayTimer = null;
  if (updateButton && current.type === 'lesson' && current.lessonEls && current.lessonEls.updatePlayButton) {
    current.lessonEls.updatePlayButton();
  }
}

function toggleAutoplay() {
  if (current.type !== 'lesson' || !current.lessonEls) return;
  const els = current.lessonEls;
  if (autoplayOn) {
    stopAutoplay();
    return;
  }
  autoplayOn = true;
  if (current.step >= els.lesson.steps.length) setStep(1);
  els.updatePlayButton();
  scheduleAutoplay();
  announce('Autoplay on.');
}

// ── Global keyboard handling ────────────────────────────────────────────────

function onGlobalKeydown(event) {
  const key = event.key;

  if (searchState.open) {
    if (key === 'Escape') {
      event.preventDefault();
      closeSearch();
      return;
    }
    trapFocus(refs['search-modal'].querySelector('.search-modal'), event);
    return;
  }

  if (confirmState.open) {
    if (key === 'Escape') {
      event.preventDefault();
      closeConfirm();
      return;
    }
    trapFocus(refs['confirm-modal'].querySelector('.confirm-modal'), event);
    return;
  }

  if ((event.metaKey || event.ctrlKey) && !event.altKey && key.toLowerCase() === 'k') {
    event.preventDefault();
    openSearch();
    return;
  }

  if (key === 'Escape') {
    if (drawerOpen) {
      event.preventDefault();
      closeDrawer();
      return;
    }
    if (current.type === 'lesson' && current.lessonEls && current.lessonEls.stageCard.classList.contains('is-faux-fullscreen')) {
      event.preventDefault();
      current.lessonEls.stageCard.classList.remove('is-faux-fullscreen');
      scrollLocks.fullscreen = false;
      syncScrollLock();
      current.lessonEls.updateFsButton();
      current.lessonEls.fsBtn.focus();
    }
    return;
  }

  if (isTypingTarget(event.target)) return;

  if (key === '/' && !event.metaKey && !event.ctrlKey && !event.altKey) {
    event.preventDefault();
    openSearch();
    return;
  }

  if (current.type === 'lesson' && current.lessonEls) {
    if (event.altKey || event.metaKey || event.ctrlKey) return;
    const total = current.lessonEls.lesson.steps.length;
    if (key === 'ArrowLeft') {
      if (current.step > 1) {
        event.preventDefault();
        setStep(current.step - 1);
      }
    } else if (key === 'ArrowRight') {
      if (current.step < total) {
        event.preventDefault();
        setStep(current.step + 1);
      }
    }
  }
}

// ── Boot ────────────────────────────────────────────────────────────────────

function boot() {
  cacheDom();
  progress = loadProgress();
  initTheme();
  initDrawer();
  initSearch();
  initConfirm();
  refreshSidebar();
  document.addEventListener('keydown', onGlobalKeydown);
  window.addEventListener('hashchange', () => handleRoute({ focus: true }));
  handleRoute({ initial: true });
}

boot();
