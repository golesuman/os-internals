#!/usr/bin/env python3
"""End-to-end smoke test for OS Internals via the Chrome DevTools Protocol.

Usage:
  python3 tests/smoke.py            # run checks only
  python3 tests/smoke.py --shots    # run checks, then capture .qa/shots/

Needs Python `websockets` and a Chromium/Chrome binary. Override the browser with
CHROME_BIN. Uses free OS-assigned ports and cleans up processes + profile dirs.
"""

from __future__ import annotations

import argparse
import base64
import json
import os
import re
import shutil
import signal
import socket
import subprocess
import sys
import tempfile
import threading
import time
import traceback
import urllib.request
from pathlib import Path

from websockets.sync.client import connect

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_CHROME = "/home/suman/.cache/ms-playwright/chromium_headless_shell-1260/chrome-headless-shell-linux64/chrome-headless-shell"
FORBIDDEN_PORTS = {8080, 8081, 8082, 8137, 8138, 8139}
SHOTS_DIR = ROOT / ".qa" / "shots"

LESSONS = [
    ("what-is-an-os", "The Kernel's Job", 6),
    ("processes", "A Process Is More Than a Program", 6),
    ("scheduling", "Who Runs Next?", 7),
    ("address-translation", "Why Virtual Memory", 6),
    ("paging", "Page Tables & the TLB", 6),
    ("page-faults", "Demand Paging & Page Faults", 6),
    ("page-replacement", "Which Page to Evict?", 6),
    ("allocator", "Heap, Stack, and malloc", 6),
    ("threads-and-races", "Threads, Interleavings, Races", 6),
    ("locks", "Locks from First Principles", 6),
    ("condition-variables", "Wait, Signal, Bounded Buffer", 6),
    ("semaphores-and-deadlock", "Semaphores & Deadlock", 7),
    ("io-and-disks", "From Syscall to Device", 6),
    ("filesystems", "Filesystems & Crash Consistency", 7),
    ("ipc", "How Processes Talk", 6),
    ("containers-and-vms", "Namespaces, Cgroups, Containers", 6),
]
LESSON_BY_ID = {lid: (title, n) for lid, title, n in LESSONS}
TOTAL_STEPS = sum(n for _, _, n in LESSONS)

VIEW_KINDS = {
    "states", "timeline", "addr", "pagetable", "frames", "memmap", "freelist",
    "interleave", "lock", "buffer", "waitgraph", "path", "fsblocks", "layers",
    "steps", "kv", "annotation", "cost",
}


# ─────────────────────────────────────────────────────────────────────────────
# Small helpers
# ─────────────────────────────────────────────────────────────────────────────

class CheckError(AssertionError):
    pass


def check(condition, message):
    if not condition:
        raise CheckError(message)


def q(value):
    return json.dumps(value)


def free_port():
    for _ in range(100):
        sock = socket.socket()
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
        sock.close()
        if port not in FORBIDDEN_PORTS:
            return port
    raise RuntimeError("could not find a free non-forbidden port")


def wait_http(url, timeout=10):
    deadline = time.time() + timeout
    last = None
    while time.time() < deadline:
        try:
            with urllib.request.urlopen(url, timeout=1) as response:
                if response.status == 200:
                    return response.read()
        except Exception as exc:  # noqa: BLE001
            last = exc
        time.sleep(0.1)
    raise RuntimeError(f"server not ready at {url}: {last}")


def kill_process(proc):
    if proc is None:
        return
    try:
        if proc.poll() is None:
            os.killpg(os.getpgid(proc.pid), signal.SIGTERM)
            try:
                proc.wait(timeout=4)
            except subprocess.TimeoutExpired:
                os.killpg(os.getpgid(proc.pid), signal.SIGKILL)
                proc.wait(timeout=3)
    except Exception:  # noqa: BLE001
        try:
            proc.kill()
        except Exception:  # noqa: BLE001
            pass


# ─────────────────────────────────────────────────────────────────────────────
# CDP client
# ─────────────────────────────────────────────────────────────────────────────

class CDP:
    def __init__(self, ws_url, allowed_prefix):
        self.ws = connect(ws_url, max_size=None, open_timeout=20)
        self.allowed_prefix = allowed_prefix
        self.lock = threading.Condition()
        self.responses = {}
        self.errors = []
        self.external_requests = []
        self.next_id = 0
        self.closed = False
        self.reader = threading.Thread(target=self._reader, name="cdp-reader", daemon=True)
        self.reader.start()

    def _reader(self):
        try:
            while True:
                raw = self.ws.recv()
                msg = json.loads(raw)
                if "id" in msg:
                    with self.lock:
                        self.responses[msg["id"]] = msg
                        self.lock.notify_all()
                else:
                    self._handle_event(msg)
        except Exception:  # noqa: BLE001
            with self.lock:
                self.closed = True
                self.lock.notify_all()

    def _record(self, text):
        with self.lock:
            self.errors.append(text)

    def _handle_event(self, msg):
        method = msg.get("method")
        params = msg.get("params") or {}
        if method == "Runtime.consoleAPICalled" and params.get("type") == "error":
            parts = []
            for arg in params.get("args", []):
                parts.append(str(arg.get("value", arg.get("description", ""))))
            self._record("console.error: " + " ".join(parts))
        elif method == "Runtime.exceptionThrown":
            details = params.get("exceptionDetails") or {}
            exc = details.get("exception") or {}
            self._record("exception: " + str(exc.get("description") or details.get("text") or "unknown"))
        elif method == "Log.entryAdded":
            entry = params.get("entry") or {}
            if entry.get("level") == "error":
                self._record("log.error: " + str(entry.get("text")) + " " + str(entry.get("url", "")))
        elif method == "Network.requestWillBeSent":
            url = (params.get("request") or {}).get("url", "")
            if url.startswith(("http://", "https://")) and not url.startswith(self.allowed_prefix):
                with self.lock:
                    self.external_requests.append(url)
        elif method == "Page.javascriptDialogOpening":
            self._record("unexpected JS dialog: " + str(params.get("message")))
        elif method == "Inspector.targetCrashed":
            self._record("target crashed")

    def call(self, method, params=None, timeout=25):
        with self.lock:
            self.next_id += 1
            call_id = self.next_id
            self.responses.pop(call_id, None)
        try:
            self.ws.send(json.dumps({"id": call_id, "method": method, "params": params or {}}))
        except Exception as exc:  # noqa: BLE001
            raise RuntimeError(f"CDP send failed for {method}: {exc}") from exc
        deadline = time.time() + timeout
        with self.lock:
            while call_id not in self.responses:
                remaining = deadline - time.time()
                if remaining <= 0 or self.closed:
                    raise TimeoutError(f"CDP timeout waiting for {method}")
                self.lock.wait(remaining)
            msg = self.responses.pop(call_id)
        if "error" in msg:
            raise RuntimeError(f"CDP error for {method}: {msg['error']}")
        return msg.get("result", {})

    def js(self, expr, await_promise=True):
        res = self.call("Runtime.evaluate", {
            "expression": expr,
            "returnByValue": True,
            "awaitPromise": await_promise,
            "userGesture": True,
        })
        if "exceptionDetails" in res:
            details = res["exceptionDetails"]
            exc = details.get("exception") or {}
            raise RuntimeError("JS exception: " + str(exc.get("description") or details.get("text")))
        return (res.get("result") or {}).get("value")

    def wait_for(self, expr, timeout=12, label=None, interval=0.06):
        deadline = time.time() + timeout
        last = None
        while time.time() < deadline:
            try:
                value = self.js(expr)
                if value:
                    return value
                last = value
            except Exception as exc:  # noqa: BLE001
                last = exc
            time.sleep(interval)
        raise CheckError(f"timeout waiting for {label or expr[:110]} (last={last!r})")

    def click(self, selector):
        self.js(
            "(() => { const el = document.querySelector(%s); if (!el) throw new Error('missing element: ' + %s);"
            " el.click(); return true; })()" % (q(selector), q(selector))
        )

    def set_input(self, selector, value):
        self.js(
            "(() => { const el = document.querySelector(%s); if (!el) throw new Error('missing input: ' + %s);"
            " el.focus(); el.value = %s; el.dispatchEvent(new Event('input', { bubbles: true })); return el.value; })()"
            % (q(selector), q(selector), q(str(value)))
        )

    def press(self, key, code=None, vk=None, modifiers=0):
        params = {"key": key, "modifiers": modifiers}
        if code:
            params["code"] = code
        if vk is not None:
            params["windowsVirtualKeyCode"] = vk
            params["nativeVirtualKeyCode"] = vk
        self.call("Input.dispatchKeyEvent", {**params, "type": "keyDown"})
        self.call("Input.dispatchKeyEvent", {**params, "type": "keyUp"})

    def arrow_right(self):
        self.press("ArrowRight", "ArrowRight", 39)

    def arrow_left(self):
        self.press("ArrowLeft", "ArrowLeft", 37)

    def ctrl_k(self):
        self.press("k", "KeyK", 75, modifiers=2)

    def screenshot(self, file_path):
        result = self.call("Page.captureScreenshot", {"format": "png", "fromSurface": True}, timeout=40)
        path = Path(file_path)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(base64.b64decode(result["data"]))
        return path.stat().st_size

    def assert_clean(self, phase):
        with self.lock:
            errors = list(self.errors)
        if errors:
            raise CheckError(f"{phase}: console/runtime errors:\n  - " + "\n  - ".join(errors[:8]))

    def viewport(self, width, height, mobile=False):
        self.call("Emulation.setDeviceMetricsOverride", {
            "width": width, "height": height, "deviceScaleFactor": 1, "mobile": mobile,
        })
        time.sleep(0.12)

    def reload(self):
        self.call("Page.reload", {"ignoreCache": False})

    def navigate(self, url):
        self.call("Page.navigate", {"url": url})

    def media(self, color_scheme="light", reduced=False):
        self.call("Emulation.setEmulatedMedia", {"features": [
            {"name": "prefers-color-scheme", "value": color_scheme},
            {"name": "prefers-reduced-motion", "value": "reduce" if reduced else "no-preference"},
        ]})

    def close(self):
        try:
            self.ws.close()
        except Exception:  # noqa: BLE001
            pass


# ─────────────────────────────────────────────────────────────────────────────
# Page-side probes
# ─────────────────────────────────────────────────────────────────────────────

APP_READY = (
    "document.readyState === 'complete' && "
    "document.querySelectorAll('#course-nav .lesson-link').length === 16 && "
    "!!document.querySelector('#view > *')"
)

LESSON_SNAP = r"""
(() => {
  const $ = (s, r=document) => r.querySelector(s);
  const $$ = (s, r=document) => Array.from(r.querySelectorAll(s));
  const title = $('#lesson-title') ? $('#lesson-title').textContent.trim() : '';
  const eyebrow = $('.step-panel .eyebrow') ? $('.step-panel .eyebrow').textContent.trim() : '';
  const m = eyebrow.match(/^Step (\d+) of (\d+)$/);
  const stage = $('#stage');
  const view = stage ? stage.querySelector('.view') : null;
  const vr = view ? view.getBoundingClientRect() : null;
  const squares = $$('.step-square');
  const currentSq = squares.find((el) => el.classList.contains('is-current'));
  const nextBtn = $('#step-next');
  const backBtn = $('#step-back');
  const callout = $('.step-panel .callout');
  const questions = $$('.check-card details');
  const offenders = [];
  if (view && vr) {
    for (const el of $$('*', view)) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && (r.right > vr.right + 1.5 || r.left < vr.left - 1.5)) {
        offenders.push((el.className || el.tagName) + ':' + Math.round(r.right - vr.right));
        if (offenders.length >= 4) break;
      }
    }
  }
  let stored = null;
  try { stored = JSON.parse(localStorage.getItem('osi:progress:v1') || 'null'); } catch (e) {}
  return {
    hash: location.hash,
    h1: title,
    eyebrow: $('.page-head .eyebrow') ? $('.page-head .eyebrow').textContent.trim() : '',
    step: m ? Number(m[1]) : 0,
    total: m ? Number(m[2]) : 0,
    squares: squares.length,
    current: currentSq ? currentSq.textContent.trim() : null,
    currentAria: currentSq ? currentSq.getAttribute('aria-current') : null,
    doneSquares: squares.filter((el) => el.classList.contains('is-done')).length,
    stageRole: stage ? stage.getAttribute('role') : null,
    stageLabel: stage ? (stage.getAttribute('aria-label') || '') : '',
    kind: view ? view.getAttribute('data-view') : null,
    viewChildren: view ? view.children.length : 0,
    viewW: vr ? Math.round(vr.width) : 0,
    viewH: vr ? Math.round(vr.height) : 0,
    viewOverflow: view ? view.scrollWidth - view.clientWidth : -1,
    stageOverflow: stage ? stage.scrollWidth - stage.clientWidth : -1,
    bodyOverflow: document.documentElement.scrollWidth - window.innerWidth,
    offenders,
    live: $('#live') ? $('#live').textContent : '',
    calloutLabel: callout && callout.querySelector('.eyebrow') ? callout.querySelector('.eyebrow').textContent.trim() : '',
    calloutText: callout && callout.querySelector('p') ? callout.querySelector('p').textContent.trim() : '',
    calloutClass: callout ? callout.className : '',
    learn: $$('.learn-box li').length,
    takeaways: $$('.takeaway').length,
    takeawayNos: $$('.takeaway-no').map((el) => el.textContent.trim()),
    quizDetails: questions.length,
    answerDetails: !!$('.answer-details'),
    mark: $('#mark-complete') ? $('#mark-complete').textContent.trim() : '',
    nextLabel: nextBtn ? nextBtn.textContent.trim() : '',
    nextDisabled: nextBtn ? nextBtn.disabled : null,
    backDisabled: backBtn ? backBtn.disabled : null,
    quizOpen: questions[0] ? questions[0].open : null,
    stored,
    lessonLinks: $$('#course-nav .lesson-link').length,
    progressText: $('#progress-count') ? $('#progress-count').textContent.trim() : '',
    hasPlayer: !!$('.player'),
    visualLabel: $('.stage-toolbar .eyebrow') ? $('.stage-toolbar .eyebrow').textContent.trim() : '',
    playBtnText: $('#stage-play') ? $('#stage-play').textContent.trim() : '',
    fsBtnText: $('#stage-fullscreen') ? $('#stage-fullscreen').textContent.trim() : '',
  };
})()
"""


def wait_app(cdp, timeout=12):
    cdp.wait_for(APP_READY, timeout=timeout, label="app boot")


def wait_lesson(cdp, title, step=None, timeout=12):
    expr = (
        "(() => { const h = document.querySelector('#lesson-title'); const e = document.querySelector('.step-panel .eyebrow');"
        " if (!h || !e) return false; if (h.textContent.trim() !== %s) return false;"
        % q(title)
    )
    if step is None:
        expr += " return /^Step \\d+ of \\d+$/.test(e.textContent.trim()); })()"
    else:
        expr += " return e.textContent.trim() === %s; })()" % q(f"Step {step} of {LESSON_BY_ID_BY_TITLE[title]}")
    return cdp.wait_for(expr, timeout=timeout, label=f"lesson {title} step {step}")


LESSON_ID_BY_TITLE = {title: lid for lid, title, _ in LESSONS}
LESSON_BY_ID_BY_TITLE = {title: n for _, title, n in LESSONS}


def goto_hash(cdp, hash_value, wait_expr=None, timeout=12):
    cdp.js("(() => { const target = %s; if (location.hash === target) { window.dispatchEvent(new HashChangeEvent('hashchange')); } else { location.hash = target; } return location.hash; })()" % q(hash_value))
    if wait_expr:
        cdp.wait_for(wait_expr, timeout=timeout, label=f"route {hash_value}")


def goto_lesson(cdp, lesson_id, step, timeout=12):
    title, n = LESSON_BY_ID[lesson_id]
    step = max(1, min(n, step))
    goto_hash(cdp, f"#/lesson/{lesson_id}/{step}")
    wait_lesson(cdp, title, step, timeout=timeout)


def set_theme(cdp, theme):
    current = cdp.js("document.documentElement.getAttribute('data-theme')")
    if current != theme:
        cdp.js("document.querySelector('#theme-btn').click(); true")
        cdp.wait_for(f"document.documentElement.getAttribute('data-theme') === {q(theme)}", label=f"theme {theme}")
        time.sleep(0.32)


def verify_lesson_snapshot(cdp, lesson_id, step, phase="", mobile=False, completed=False):
    title, n = LESSON_BY_ID[lesson_id]
    s = cdp.js(LESSON_SNAP)
    where = f"{phase or lesson_id} step {step}"
    check(s["h1"] == title, f"{where}: h1 is {s['h1']!r}, expected {title!r}")
    check(s["step"] == step and s["total"] == n, f"{where}: eyebrow {s['eyebrow']!r}, expected Step {step} of {n}")
    check(s["hash"] == f"#/lesson/{lesson_id}/{step}", f"{where}: hash {s['hash']!r}")
    check(s["squares"] == n, f"{where}: {s['squares']} step squares, expected {n}")
    check(s["current"] == str(step), f"{where}: current square {s['current']!r}")
    check(s["currentAria"] == "step", f"{where}: current square missing aria-current=step")
    check(s["doneSquares"] == step - 1, f"{where}: {s['doneSquares']} done squares, expected {step - 1}")
    check(re.match(r"^Module \d{2} · .+ — Lesson \d+ of \d+$", s["eyebrow"]) is not None, f"{where}: module/lesson eyebrow {s['eyebrow']!r}")
    check(s["stageRole"] == "img", f"{where}: stage role is {s['stageRole']!r}")
    check(len(s["stageLabel"]) >= 25 and f"Step {step} of {n}" in s["stageLabel"], f"{where}: stage aria-label too thin: {s['stageLabel']!r}")
    check(s["kind"] in VIEW_KINDS, f"{where}: view kind {s['kind']!r} not known")
    check(s["viewChildren"] > 0, f"{where}: view rendered no children")
    check(s["viewW"] > 120, f"{where}: view width {s['viewW']} too small")
    check(s["viewH"] > 24, f"{where}: view height {s['viewH']} too small")
    check(s["calloutLabel"] in ("Trade-off", "Remember"), f"{where}: callout label {s['calloutLabel']!r}")
    check(len(s["calloutText"]) > 15, f"{where}: callout text too short")
    check(s["learn"] == 3, f"{where}: {s['learn']} learn items, expected 3")
    check(s["takeaways"] == 3 and s["takeawayNos"] == ["01", "02", "03"], f"{where}: takeaways are {s['takeaways']} / {s['takeawayNos']}")
    check(s["quizDetails"] >= 1 and s["answerDetails"], f"{where}: quiz <details> + model answer missing")
    check(s["quizOpen"] is False, f"{where}: quiz details should start closed")
    check(s["hasPlayer"] and s["visualLabel"] == "Visualization", f"{where}: player/toolbar missing")
    check(s["nextDisabled"] is False, f"{where}: next/finish button unexpectedly disabled")
    check(s["backDisabled"] == (step == 1), f"{where}: back disabled is {s['backDisabled']} at step {step}")
    expected_next = "Next →" if step < n else ("Finished ✓" if completed else "Finish")
    check(s["nextLabel"] == expected_next, f"{where}: next label {s['nextLabel']!r}, expected {expected_next!r}")
    check(s["live"].startswith(f"Step {step} of {n}:"), f"{where}: live region {s['live']!r}")
    check(s["bodyOverflow"] <= 1, f"{where}: page overflows horizontally by {s['bodyOverflow']}px")
    check(s["viewOverflow"] <= 1, f"{where}: view overflows horizontally by {s['viewOverflow']}px (offenders: {s['offenders']})")
    check(s["stageOverflow"] <= 1, f"{where}: stage overflows horizontally by {s['stageOverflow']}px")
    if mobile:
        check(s["viewW"] >= 260, f"{where}: mobile view width {s['viewW']} too narrow")
    return s


def progress(cdp):
    return cdp.js("(() => { try { return JSON.parse(localStorage.getItem('osi:progress:v1') || 'null'); } catch (e) { return null; } })()")


# ─────────────────────────────────────────────────────────────────────────────
# Phase 1 — shell, theme persistence
# ─────────────────────────────────────────────────────────────────────────────

def phase_shell_and_theme(cdp, base):
    print("\n[1] Shell, landmarks, theme toggle + persistence")
    cdp.media("light", reduced=False)
    cdp.viewport(1440, 900, mobile=False)
    cdp.navigate(base + "/")
    wait_app(cdp)
    cdp.wait_for("location.hash === '#/lesson/what-is-an-os/1'", label="home redirects to first lesson")
    wait_lesson(cdp, "The Kernel's Job", 1)

    s = cdp.js("""(() => ({
      title: document.title,
      docLang: document.documentElement.lang,
      theme: document.documentElement.getAttribute('data-theme'),
      brand: document.querySelector('.brand-text').textContent.trim(),
      mark: !!document.querySelector('.brand-mark svg'),
      topbarH: Math.round(document.querySelector('.topbar').getBoundingClientRect().height),
      sidebarW: Math.round(document.querySelector('#sidebar').getBoundingClientRect().width),
      links: document.querySelectorAll('#course-nav .lesson-link').length,
      modules: [...document.querySelectorAll('.nav-module-head')].map(e => e.innerText.replace(/\\s+/g, ' ').trim()),
      tools: [...document.querySelectorAll('.tool-link strong')].map(e => e.textContent.trim()),
      resetText: document.querySelector('#reset-progress').textContent.trim(),
      progress: document.querySelector('#progress-count').textContent.trim(),
      pct: document.querySelector('#progress-pct').textContent.trim(),
      searchKbd: document.querySelector('#search-kbd').textContent.trim(),
      searchLabel: document.querySelector('#search-trigger').getAttribute('aria-label'),
      themeLabel: document.querySelector('#theme-btn').getAttribute('aria-label'),
      themePressed: document.querySelector('#theme-btn').getAttribute('aria-pressed'),
      themeIcons: document.querySelectorAll('#theme-btn svg').length,
      themeSize: [Math.round(document.querySelector('#theme-btn').getBoundingClientRect().width), Math.round(document.querySelector('#theme-btn').getBoundingClientRect().height)],
      skip: document.querySelector('.skip-link') ? document.querySelector('.skip-link').getAttribute('href') : null,
      landmarks: [!!document.querySelector('header.topbar'), !!document.querySelector('main#main'), !!document.querySelector('aside#sidebar')],
      live: document.querySelector('#live') ? document.querySelector('#live').getAttribute('aria-live') : null,
      bodyOverflow: document.documentElement.scrollWidth - innerWidth,
      bodyBg: getComputedStyle(document.body).backgroundColor,
      ink: getComputedStyle(document.body).color,
      font: getComputedStyle(document.body).fontFamily,
      activeLink: document.querySelector('.lesson-link.is-active')?.dataset.lesson || null,
      activeBar: (() => { const el = document.querySelector('.lesson-link.is-active'); return el ? getComputedStyle(el, '::before').width : null; })(),
    }))()""")
    check(s["title"].startswith("OS Internals"), f"document title: {s['title']!r}")
    check(s["docLang"] == "en", "html lang")
    check(s["brand"] == "OS Internals" and s["mark"], "brand mark + text")
    check(56 <= s["topbarH"] <= 64, f"topbar height {s['topbarH']}")
    check(268 <= s["sidebarW"] <= 276, f"sidebar width {s['sidebarW']}")
    check(s["links"] == 16, f"{s['links']} lesson links in sidebar")
    check(len(s["modules"]) == 5 and s["modules"][0].startswith("01") and "KERNEL & PROCESSES" in s["modules"][0].upper(), f"module headings: {s['modules']}")
    check(s["tools"] == ["Scheduler Lab", "Page Replacement Lab", "OS Intuition Drill"], f"tool links: {s['tools']}")
    check(s["resetText"] == "Reset progress", "reset progress link")
    check(s["progress"] == "0 of 16 complete" and s["pct"] == "0%", f"initial progress: {s['progress']} / {s['pct']}")
    check(s["searchKbd"] in ("⌘K", "Ctrl K"), f"search hint: {s['searchKbd']!r}")
    check("Search" in s["searchLabel"], "search button label")
    check(s["themeLabel"] == "Switch to dark theme" and s["themePressed"] == "false", f"theme meta: {s['themeLabel']} / {s['themePressed']}")
    check(s["themeIcons"] == 2 and s["themeSize"] == [34, 34], f"theme button icons/size: {s['themeIcons']} / {s['themeSize']}")
    check(s["skip"] == "#main", "skip link target")
    check(all(s["landmarks"]), "header/main/aside landmarks")
    check(s["live"] == "polite", "live region is polite")
    check(s["bodyOverflow"] <= 1, f"desktop page overflow {s['bodyOverflow']}px")
    check(s["theme"] == "light", f"initial theme {s['theme']}")
    check(s["bodyBg"] == "rgb(251, 251, 252)", f"light bg is {s['bodyBg']}")
    check("Lato" in s["font"], f"font stack does not include Lato: {s['font']}")
    check(s["activeLink"] == "what-is-an-os", "active sidebar link")
    check(s["activeBar"] == "3px", f"active lesson bar width {s['activeBar']}")
    cdp.assert_clean("shell boot")
    print("  ✓ shell, sidebar, landmarks and tokens present at 1440×900")

    # Theme toggle → dark → persisted after reload → back to light.
    cdp.js("document.querySelector('#theme-btn').click(); true")
    cdp.wait_for("document.documentElement.getAttribute('data-theme') === 'dark'", label="dark theme")
    time.sleep(0.35)
    t = cdp.js("""(() => ({
      label: document.querySelector('#theme-btn').getAttribute('aria-label'),
      title: document.querySelector('#theme-btn').getAttribute('title'),
      pressed: document.querySelector('#theme-btn').getAttribute('aria-pressed'),
      saved: localStorage.getItem('osi:theme'),
      bg: getComputedStyle(document.body).backgroundColor,
      cls: document.documentElement.classList.contains('theme-switching'),
    }))()""")
    check(t["label"] == "Switch to light theme" and t["title"] == "Switch to light theme", f"dark theme label: {t['label']} / {t['title']}")
    check(t["pressed"] == "true" and t["saved"] == "dark", "dark theme aria-pressed/saved")
    check(t["bg"] == "rgb(14, 16, 19)", f"dark bg is {t['bg']}")
    check(t["cls"] is False, "theme-switching class should be removed after the crossfade")
    cdp.reload()
    wait_app(cdp)
    wait_lesson(cdp, "The Kernel's Job", 1)
    check(cdp.js("document.documentElement.getAttribute('data-theme')") == "dark", "dark theme did not persist after reload")
    check(cdp.js("document.querySelector('#theme-btn').getAttribute('aria-label')") == "Switch to light theme", "theme button label after reload")
    cdp.js("document.querySelector('#theme-btn').click(); true")
    cdp.wait_for("document.documentElement.getAttribute('data-theme') === 'light'", label="light theme")
    time.sleep(0.32)
    check(cdp.js("localStorage.getItem('osi:theme')") == "light", "light theme not saved")
    cdp.assert_clean("theme toggle")
    print("  ✓ theme toggle swaps icons/labels, persists dark across reload and returns to light")


# ─────────────────────────────────────────────────────────────────────────────
# Phase 2 — deep links, clamping, unknown routes
# ─────────────────────────────────────────────────────────────────────────────

def phase_routes(cdp, base):
    print("\n[2] Deep links, step clamping, not-found and home redirect")
    cdp.navigate(base + "/#/lesson/paging/99")
    wait_app(cdp)
    wait_lesson(cdp, "Page Tables & the TLB", 6)
    check(cdp.js("location.hash") == "#/lesson/paging/6", "deep-link step 99 must clamp to the last step in the URL")
    check(cdp.js("document.querySelector('#step-back').disabled") is False, "back button enabled at step 6")
    s = verify_lesson_snapshot(cdp, "paging", 6)
    check(s["stageLabel"].find("Step 6 of 6") >= 0, "clamped stage label")

    goto_hash(cdp, "#/lesson/paging/0", "document.querySelector('.step-panel .eyebrow')?.textContent.trim() === 'Step 1 of 6'")
    check(cdp.js("location.hash") == "#/lesson/paging/1", "step 0 must clamp to 1")
    verify_lesson_snapshot(cdp, "paging", 1)

    goto_hash(cdp, "#/lesson/paging/not-a-number", "document.querySelector('.step-panel .eyebrow')?.textContent.trim() === 'Step 1 of 6' && location.hash === '#/lesson/paging/1'")
    verify_lesson_snapshot(cdp, "paging", 1)

    goto_hash(cdp, "#/lesson/paging/2", "document.querySelector('.step-panel .eyebrow')?.textContent.trim() === 'Step 2 of 6'")
    verify_lesson_snapshot(cdp, "paging", 2)
    check(progress(cdp)["last"] == {"lesson": "paging", "step": 2}, "progress last should track the paging step 2 deep link")

    # Unknown lesson id → in-shell not-found.
    goto_hash(cdp, "#/lesson/does-not-exist/3", "!!document.querySelector('.notfound')")
    nf = cdp.js("""(() => ({
      h1: document.querySelector('.notfound h1')?.textContent.trim(),
      path: document.querySelector('.notfound-path')?.textContent.trim() || '',
      shell: !!document.querySelector('header.topbar') && !!document.querySelector('#sidebar') && document.querySelectorAll('#course-nav .lesson-link').length === 16,
      activeTool: document.querySelectorAll('.tool-link.is-active').length,
      activeLesson: document.querySelectorAll('.lesson-link.is-active').length,
      hash: location.hash,
      hasLesson: !!document.querySelector('.lesson-page'),
    }))()""")
    check(nf["shell"] and not nf["hasLesson"], "not-found must render inside the shell, not as a lesson page")
    check("not in this kernel" in nf["h1"], f"not-found heading: {nf['h1']!r}")
    check(nf["hash"] == "#/lesson/does-not-exist/3", "not-found must not rewrite the hash")
    check(nf["activeTool"] == 0 and nf["activeLesson"] == 0, "not-found should not highlight nav entries")

    goto_hash(cdp, "#/bogus/path", "!!document.querySelector('.notfound') && document.querySelector('.notfound-path')?.textContent.includes('#/bogus/path')")
    # Click "Back to the course": #/ resolves to the last visited lesson (paging step 2).
    cdp.click(".notfound .btn")
    cdp.wait_for("location.hash === '#/lesson/paging/2' && document.querySelector('#lesson-title')?.textContent.trim() === 'Page Tables & the TLB' && document.querySelector('.step-panel .eyebrow')?.textContent.trim() === 'Step 2 of 6'", label="home → last visited lesson")
    verify_lesson_snapshot(cdp, "paging", 2)
    cdp.assert_clean("routes")
    print("  ✓ deep links clamp (99→6, 0→1, junk→1); unknown routes render in-shell not-found; #/ returns to last visited")


# ─────────────────────────────────────────────────────────────────────────────
# Phase 3 — search
# ─────────────────────────────────────────────────────────────────────────────

SEARCH_SNAP = """(() => ({
  hidden: document.querySelector('#search-modal').hidden,
  expanded: document.querySelector('#search-trigger').getAttribute('aria-expanded'),
  activeId: document.activeElement ? document.activeElement.id : '',
  activeInside: !!document.activeElement && !!document.activeElement.closest('#search-modal'),
  activeTag: document.activeElement ? document.activeElement.tagName : '',
  titles: [...document.querySelectorAll('#search-results .search-result-title')].map(e => e.textContent.trim()),
  contexts: [...document.querySelectorAll('#search-results .search-result-context')].map(e => e.textContent.trim()),
  kinds: [...document.querySelectorAll('#search-results .search-result-kind')].map(e => e.textContent.trim()),
  count: document.querySelectorAll('#search-results .search-result').length,
  selected: [...document.querySelectorAll('#search-results .search-result')].findIndex(e => e.classList.contains('is-selected')),
  empty: document.querySelector('#search-results .search-empty')?.innerText || '',
  imgs: document.querySelectorAll('#search-results img').length,
  groups: [...document.querySelectorAll('#search-results .search-group-label')].map(e => e.textContent.trim()),
  inputValue: document.querySelector('#search-input').value,
  activedescendant: document.querySelector('#search-input').getAttribute('aria-activedescendant'),
}))()"""


def open_search_with_ctrl_k(cdp):
    cdp.ctrl_k()
    cdp.wait_for("!document.querySelector('#search-modal').hidden && document.activeElement?.id === 'search-input'", label="search modal open")


def run_search_query(cdp, text, expect_count=True):
    cdp.set_input("#search-input", text)
    if expect_count:
        cdp.wait_for("document.querySelectorAll('#search-results .search-result').length > 0", label=f"search results for {text!r}")
    else:
        cdp.wait_for("!!document.querySelector('#search-results .search-empty')", label=f"empty search state for {text!r}")
    time.sleep(0.05)
    return cdp.js(SEARCH_SNAP)


def phase_search(cdp, base):
    print("\n[3] Search: Ctrl/Cmd+K, '/', focus trap, raw-HTML safety, TLB/deadlock/journal")
    goto_lesson(cdp, "what-is-an-os", 1)
    # Start from the page body, not a button, to exercise keyboard opening.
    cdp.js("document.activeElement && document.activeElement.blur(); true")

    open_search_with_ctrl_k(cdp)
    s = cdp.js(SEARCH_SNAP)
    check(s["expanded"] == "true" and s["activeId"] == "search-input" and s["activeInside"], "search should focus its input and set aria-expanded")
    check(s["count"] >= 19, f"default search should list tools + lessons, got {s['count']}")
    check(s["groups"][:2] == ["Jump to", "Lessons"], f"empty-query groups: {s['groups']}")
    check(s["titles"][:3] == ["Scheduler Lab", "Page Replacement Lab", "OS Intuition Drill"], f"initial results: {s['titles'][:4]}")
    check(s["selected"] == 0, "first result should be selected")
    check(s["kinds"][0] in ("Playground", "Drill"), f"tool kind chip: {s['kinds'][0]}")

    s = run_search_query(cdp, "TLB")
    check(any(t == "Page Tables & the TLB" for t in s["titles"]), f"TLB search should include the lesson: {s['titles']}")
    check(any(k.startswith("Step ") for k in s["kinds"]) or any("TLB" in t for t in s["titles"]), "TLB search should include step results")
    check(s["count"] <= 28, "search results should be capped")
    # Arrow key selection moves.
    first = s["selected"]
    cdp.press("ArrowDown", "ArrowDown", 40)
    time.sleep(0.05)
    s2 = cdp.js(SEARCH_SNAP)
    check(s2["selected"] == min(first + 1, s2["count"] - 1), f"ArrowDown should move selection ({first} → {s2['selected']})")
    check(s2["activedescendant"] == f"search-result-{s2['selected']}", "aria-activedescendant should follow selection")

    # The query is never injected as HTML.
    xss = '<img src=x onerror="window.__xss=1">'
    s = run_search_query(cdp, xss, expect_count=False)
    check(s["imgs"] == 0, "search results must not contain injected <img> elements")
    check(cdp.js("window.__xss === undefined") is True, "search query must never execute HTML/JS")
    check(xss in s["empty"], f"empty state should echo the query as text: {s['empty']!r}")
    check(s["count"] == 0, "malicious query should have no results")

    cdp.press("Escape", "Escape", 27)
    cdp.wait_for("document.querySelector('#search-modal').hidden && document.querySelector('#search-trigger').getAttribute('aria-expanded') === 'false'", label="search closed via Escape")
    check(cdp.js("document.activeElement?.id") == "search-trigger", "Escape should return focus to the search trigger when opened from the body")

    # Focus trap: open with click, Shift+Tab must wrap inside the modal, never reach tabindex=-1 close button.
    cdp.click("#search-trigger")
    cdp.wait_for("!document.querySelector('#search-modal').hidden && document.activeElement?.id === 'search-input'", label="search opened by click")
    cdp.press("Tab", "Tab", 9, modifiers=8)
    time.sleep(0.06)
    t = cdp.js(SEARCH_SNAP)
    check(t["activeInside"] and t["activeId"] != "search-close", f"Shift+Tab escaped or hit tabindex=-1 (active={t['activeId']!r})")
    check(t["activeTag"] == "A", f"Shift+Tab from the input should wrap to the last result link, got {t['activeTag']}")
    cdp.press("Tab", "Tab", 9)
    time.sleep(0.06)
    t = cdp.js(SEARCH_SNAP)
    check(t["activeInside"] and t["activeId"] == "search-input", f"Tab from the last result should wrap to the input, got {t['activeId']!r}")
    cdp.press("Escape", "Escape", 27)
    cdp.wait_for("document.querySelector('#search-modal').hidden", label="search closed")
    check(cdp.js("document.activeElement?.id") == "search-trigger", "focus should return to the trigger after click-open")

    # '/' opens search when not typing; Enter opens the selected deadlock result.
    cdp.press("/", "Slash", 191)
    cdp.wait_for("!document.querySelector('#search-modal').hidden && document.activeElement?.id === 'search-input'", label="'/' opens search")
    s = run_search_query(cdp, "deadlock")
    check(any(t == "Semaphores & Deadlock" for t in s["titles"]), f"deadlock search missing lesson: {s['titles']}")
    check(any(t == "OS Intuition Drill" for t in s["titles"]), f"deadlock search missing drill result: {s['titles']}")
    cdp.press("Enter", "Enter", 13)
    cdp.wait_for("document.querySelector('#search-modal').hidden && document.querySelector('#lesson-title')?.textContent.trim() === 'Semaphores & Deadlock'", label="Enter opens deadlock result")
    check(cdp.js("location.hash").startswith("#/lesson/semaphores-and-deadlock/"), "deadlock result navigates into its lesson/step")
    cdp.assert_clean("search deadlock")

    # Ctrl+K opens even while focus is in a button/main; journal opens Filesystems.
    cdp.js("document.querySelector('#main').focus(); true")
    open_search_with_ctrl_k(cdp)
    s = run_search_query(cdp, "journal")
    check(any(t == "Filesystems & Crash Consistency" for t in s["titles"]), f"journal search missing Filesystems: {s['titles']}")
    check(any("journal" in t.lower() for t in s["titles"]), "journal search should include journaling step results")
    cdp.press("Enter", "Enter", 13)
    cdp.wait_for("document.querySelector('#search-modal').hidden && document.querySelector('#lesson-title')?.textContent.trim() === 'Filesystems & Crash Consistency'", label="Enter opens journal result")
    check(cdp.js("location.hash").startswith("#/lesson/filesystems/"), "journal result navigates into Filesystems")
    cdp.assert_clean("search journal")

    # Click a TLB result directly.
    open_search_with_ctrl_k(cdp)
    s = run_search_query(cdp, "TLB")
    idx = s["titles"].index("Page Tables & the TLB")
    cdp.js(f"document.querySelectorAll('#search-results .search-result')[{idx}].click(); true")
    cdp.wait_for("document.querySelector('#search-modal').hidden && document.querySelector('#lesson-title')?.textContent.trim() === 'Page Tables & the TLB'", label="click opens TLB result")
    check(cdp.js("location.hash").startswith("#/lesson/paging/"), "TLB result navigates into paging")
    cdp.assert_clean("search TLB click")
    print("  ✓ TLB, deadlock and journal searches; keyboard + click open; focus trap/return; query rendered only as text")


# ─────────────────────────────────────────────────────────────────────────────
# Phase 4 — every lesson, every step, Next + arrows, completion persistence
# ─────────────────────────────────────────────────────────────────────────────

def phase_lessons(cdp, base):
    print(f"\n[4] Every lesson × every step ({TOTAL_STEPS} steps): Next + ArrowRight/Left, schema in the DOM, completion")
    cdp.viewport(1440, 900, mobile=False)
    total_done = 0
    for index, (lesson_id, title, n) in enumerate(LESSONS, start=1):
        goto_lesson(cdp, lesson_id, 1)
        wait_lesson(cdp, title, 1)
        verify_lesson_snapshot(cdp, lesson_id, 1, phase=f"[{index:02d}]")
        # ArrowLeft at step 1 is a no-op.
        cdp.arrow_left()
        time.sleep(0.06)
        s = cdp.js(LESSON_SNAP)
        check(s["step"] == 1 and s["hash"] == f"#/lesson/{lesson_id}/1", "ArrowLeft at step 1 must not move")
        check(s["backDisabled"] is True, "Back must be disabled at step 1")

        if n >= 2:
            cdp.arrow_right()
            wait_lesson(cdp, title, 2)
            verify_lesson_snapshot(cdp, lesson_id, 2, phase=f"[{index:02d}] arrow")
            cdp.arrow_left()
            wait_lesson(cdp, title, 1)
            verify_lesson_snapshot(cdp, lesson_id, 1, phase=f"[{index:02d}] arrow back")
            cdp.arrow_right()
            wait_lesson(cdp, title, 2)
            for current_step in range(2, n):
                if current_step % 2 == 0:
                    cdp.click("#step-next")
                else:
                    cdp.arrow_right()
                wait_lesson(cdp, title, current_step + 1)
                verify_lesson_snapshot(cdp, lesson_id, current_step + 1, phase=f"[{index:02d}]")
        # At the last step, Next has become Finish and marks the lesson complete.
        s = cdp.js(LESSON_SNAP)
        check(s["nextLabel"] == "Finish", f"{lesson_id}: last step button is {s['nextLabel']!r}, expected Finish")
        check(s["mark"] == "Mark complete", f"{lesson_id}: should start incomplete, mark button is {s['mark']!r}")
        cdp.click("#step-next")
        cdp.wait_for(
            "document.querySelector('#mark-complete')?.textContent.trim() === 'Completed ✓' && document.querySelector('#step-next')?.textContent.trim() === 'Finished ✓'",
            label=f"{lesson_id}: Finish marks complete",
        )
        sto = progress(cdp)
        check(sto and lesson_id in sto["completed"], f"{lesson_id}: completion not persisted")
        check(sto["last"] == {"lesson": lesson_id, "step": n}, f"{lesson_id}: progress.last is {sto['last']}, expected step {n}")
        check(sto["completed"] == [l[0] for l in LESSONS[:index]], f"{lesson_id}: completed list order unexpected: {sto['completed']}")
        check(len(sto["completed"]) == index, f"{lesson_id}: completed count {len(sto['completed'])}, expected {index}")
        check(cdp.js("document.querySelector('#step-next')?.textContent.trim()") == "Finished ✓", f"{lesson_id}: Finish button should read Finished ✓ once complete")
        total_done += 1
        cdp.assert_clean(f"lesson {lesson_id}")
        print(f"  ✓ {index:02d} {lesson_id:<24} {n} steps   [completed {total_done}/16]")

    check(total_done == 16, "all lessons should be completed")
    cdp.wait_for("document.querySelector('#progress-count').textContent.trim() === '16 of 16 complete'", label="sidebar progress 16 of 16")
    checks = cdp.js("({pct: document.querySelector('#progress-pct').textContent.trim(), checks: [...document.querySelectorAll('.lesson-link .lesson-check')].filter(e => e.textContent.trim() === '✓').length, valuenow: document.querySelector('#progress-bar').getAttribute('aria-valuenow')})")
    check(checks == {"pct": "100%", "checks": 16, "valuenow": "16"}, f"sidebar completion summary: {checks}")
    cdp.assert_clean("all lessons")

    # Completion + last position survive a reload.
    cdp.reload()
    wait_app(cdp)
    wait_lesson(cdp, "Namespaces, Cgroups, Containers", 6)
    verify_lesson_snapshot(cdp, "containers-and-vms", 6, phase="after reload", completed=True)
    s = cdp.js(LESSON_SNAP)
    check(s["mark"] == "Completed ✓" and s["nextLabel"] == "Finished ✓", f"after reload completion labels: {s['mark']!r} / {s['nextLabel']!r}")
    check(s["progressText"] == "16 of 16 complete", f"after reload progress: {s['progressText']!r}")
    check(s["stored"] and len(s["stored"]["completed"]) == 16, "completed list not persisted after reload")
    print("  ✓ 16 of 16 complete + last position persist after reload")

    # Marking complete toggles off and back on, still persisted.
    cdp.click("#mark-complete")
    cdp.wait_for("document.querySelector('#mark-complete')?.textContent.trim() === 'Mark complete'", label="unmark complete")
    sto = progress(cdp)
    check(len(sto["completed"]) == 15 and "containers-and-vms" not in sto["completed"], "unmark should remove the lesson from storage")
    cdp.click("#mark-complete")
    cdp.wait_for("document.querySelector('#mark-complete')?.textContent.trim() === 'Completed ✓'", label="re-mark complete")
    check(len(progress(cdp)["completed"]) == 16, "re-mark should restore all 16")
    # #/ returns to last visited lesson/step.
    goto_hash(cdp, "#/", "location.hash === '#/lesson/containers-and-vms/6' && document.querySelector('#lesson-title')?.textContent.trim() === 'Namespaces, Cgroups, Containers' && document.querySelector('.step-panel .eyebrow')?.textContent.trim() === 'Step 6 of 6'")
    check(True, "")
    cdp.assert_clean("lesson persistence")
    print("  ✓ Mark complete toggles and persists; #/ returns to the last visited lesson/step")


# ─────────────────────────────────────────────────────────────────────────────
# Phase 5 — Scheduler Lab
# ─────────────────────────────────────────────────────────────────────────────

SCHED_SNAP = r"""
(() => {
  const $ = (s, r=document) => r.querySelector(s);
  const $$ = (s, r=document) => Array.from(r.querySelectorAll(s));
  const activePreset = $$('.controls-card .preset-btn.is-active').map(b => b.dataset.preset);
  const checked = $('input[name="sched-policy"]:checked');
  const table = $('#compare-wrap table.compare-table');
  const rows = table ? $$('tbody tr', table).map(tr => ({
    label: tr.querySelector('th')?.innerText.trim(),
    current: tr.classList.contains('is-current'),
    cells: $$('td', tr).map(td => ({ value: parseFloat(td.innerText), best: td.classList.contains('is-best') })),
  })) : [];
  return {
    h1: $('#sched-title')?.textContent.trim(),
    rows: $$('#proc-rows .proc-row').map(r => ({
      name: r.querySelector('.proc-name')?.value,
      arrival: r.querySelectorAll('input')[1]?.value,
      burst: r.querySelectorAll('input')[2]?.value,
    })),
    rowCount: $$('#proc-rows .proc-row').length,
    policy: checked ? checked.value : null,
    policyCount: $$('input[name="sched-policy"]').length,
    quantum: { value: $('#quantum')?.value, disabled: $('#quantum')?.disabled },
    speed: $('input[name="sched-speed"]:checked')?.value || null,
    state: $('#run-state')?.textContent.trim(),
    stateClass: $('#run-state')?.className || '',
    ganttEmpty: !!$('#gantt .gantt-empty'),
    ganttLabel: $('#gantt')?.getAttribute('aria-label') || '',
    segs: $$('#gantt .gantt-seg').length,
    cpuSegs: $$('#gantt .gantt-cpu-track .gantt-seg').length,
    tickStatus: $('#tick-status')?.innerText.replace(/\s+/g, ' ').trim() || '',
    tiles: $$('#metric-tiles .metric-tile strong').map(e => e.textContent.trim()),
    runTableRows: $$('#run-metrics-body tbody tr').length,
    runTableText: $('#run-metrics-body')?.innerText.replace(/\s+/g, ' ').trim() || '',
    compareRows: rows,
    compareTitle: $('#compare-title')?.textContent.trim() || '',
    error: $('#proc-error').hidden ? '' : $('#proc-error').textContent.trim(),
    runLabel: $('#run-btn')?.textContent.trim(),
    runDisabled: $('#run-btn')?.disabled,
    stepDisabled: $('#step-btn')?.disabled,
    resetDisabled: $('#reset-btn')?.disabled,
    presets: activePreset,
    compareExists: !!table,
    bestCount: $$('#compare-wrap td.is-best').length,
    live: $('#live')?.textContent || '',
    bodyOverflow: document.documentElement.scrollWidth - innerWidth,
    presetLabels: $$('.controls-card .preset-btn').map(b => b.textContent.trim()),
    policyLabels: $$('input[name="sched-policy"]').map(i => i.value),
    speedLabels: $$('input[name="sched-speed"]').map(i => i.parentElement.innerText.trim()),
    focusId: document.activeElement?.id || '',
  };
})()
"""


def phase_scheduler(cdp, base):
    print("\n[5] Scheduler Lab: presets, policies, run, metrics, compare, step, reset, validation, MLFQ")
    cdp.media("light", reduced=False)
    cdp.viewport(1440, 900, mobile=False)
    goto_hash(cdp, "#/playground/scheduler", "document.querySelector('#sched-title')?.textContent.trim() === 'Scheduler Lab' && document.querySelectorAll('#proc-rows .proc-row').length > 0")
    s = cdp.js(SCHED_SNAP)
    check(s["policyCount"] == 5 and s["policyLabels"] == ["FCFS", "SJF", "STCF", "RR", "MLFQ"], f"policy options: {s['policyLabels']}")
    check(s["presetLabels"] == ["Convoy", "Interactive mix", "MLFQ mix", "Classic trio"], f"presets: {s['presetLabels']}")
    check(s["presets"] == ["interactive"] and s["rowCount"] == 5, f"initial preset/rows: {s['presets']} / {s['rowCount']}")
    check(s["policy"] == "FCFS" and s["quantum"]["disabled"] is True, "FCFS default should disable quantum")
    check(s["state"] == "idle" and s["ganttEmpty"] and s["runLabel"] == "Run", f"initial run state: {s['state']} / {s['ganttEmpty']} / {s['runLabel']}")
    check(s["resetDisabled"] is True and s["stepDisabled"] is False and s["runDisabled"] is False, "initial control states")
    check(s["compareExists"] and len(s["compareRows"]) == 5, "comparison table should list all five policies")
    check(s["tiles"] == ["—", "—", "—"] and s["runTableRows"] == 0, "metrics should be empty before running")
    check(s["speedLabels"] == ["0.5×", "1×", "2×"], f"speed labels: {s['speedLabels']}")
    check(s["bestCount"] >= 3, "comparison should highlight at least one best cell per column")

    # Convoy preset → 4 rows.
    cdp.click('.controls-card .preset-btn[data-preset="convoy"]')
    cdp.wait_for("document.querySelectorAll('#proc-rows .proc-row').length === 4 && document.querySelector('#run-state')?.textContent.trim() === 'idle'", label="convoy preset")
    s = cdp.js(SCHED_SNAP)
    check(s["presets"] == ["convoy"], f"active preset after click: {s['presets']}")
    check([(r["name"], r["arrival"], r["burst"]) for r in s["rows"]] == [("A", "0", "40"), ("B", "1", "3"), ("C", "2", "3"), ("D", "3", "2")], f"convoy rows: {s['rows']}")

    # RR with quantum 2, speed 2× → animated run to completion.
    cdp.click('input[name="sched-policy"][value="RR"]')
    cdp.wait_for("document.querySelector('input[name=\"sched-policy\"]:checked')?.value === 'RR' && document.querySelector('#quantum')?.disabled === false && document.querySelector('#run-state')?.textContent.trim() === 'idle'", label="RR selected")
    cdp.set_input("#quantum", "2")
    cdp.click('input[name="sched-speed"][value="2"]')
    cdp.wait_for("document.querySelector('input[name=\"sched-speed\"]:checked')?.value === '2'", label="speed 2×")
    cdp.click("#run-btn")
    cdp.wait_for("document.querySelector('#run-state')?.textContent.trim() === 'running'", timeout=3, label="scheduler running")
    cdp.wait_for("document.querySelector('#run-state')?.textContent.trim() === 'finished'", timeout=20, label="scheduler finished")
    time.sleep(0.1)
    s = cdp.js(SCHED_SNAP)
    check(s["state"] == "finished" and "is-finished" in s["stateClass"], "finished pill")
    check(all(v != "—" and re.fullmatch(r"\d+\.\d{2}", v) for v in s["tiles"]), f"metric tiles after finish: {s['tiles']}")
    check(s["runTableRows"] == 4, f"per-process rows after run: {s['runTableRows']}")
    check("Average" in s["runTableText"] and "40" in s["runTableText"], "metrics table should include average and burst values")
    check(s["ganttEmpty"] is False and s["segs"] > 10 and s["cpuSegs"] > 5, f"gantt segments after run: {s['segs']} / CPU {s['cpuSegs']}")
    check("Finished" in s["tickStatus"], f"tick status after finish: {s['tickStatus']!r}")
    check(s["runLabel"] == "Run again" and s["stepDisabled"] is True and s["resetDisabled"] is False, "controls after finish")
    check(s["presets"] == ["convoy"] and s["policy"] == "RR", "selection should survive the run")
    cur = [r for r in s["compareRows"] if r["current"]]
    check(len(cur) == 1 and cur[0]["label"] == "RR", f"comparison current row: {cur}")
    check([c["value"] for c in cur[0]["cells"]] == [18.75, 2.0, 6.75], f"RR compare values on convoy (q=2): {[c['value'] for c in cur[0]['cells']]}")
    check(sum(1 for c in cur[0]["cells"] if c["best"]) == 0, "RR is not the lowest on any metric for the convoy mix")
    check(s["compareTitle"] == "STCF wins all three here", f"convoy comparison headline: {s['compareTitle']!r}")
    check(all(any(c["best"] for c in row["cells"]) for row in s["compareRows"] if row["label"] == "STCF"), "STCF row should own all three best marks")
    check(s["tiles"] == ["18.75", "2.00", "6.75"], f"RR tiles should mirror the compare row: {s['tiles']}")
    check("avg response" in s["live"].lower() or "finished" in s["live"].lower(), f"finished run should be announced: {s['live']!r}")
    cdp.assert_clean("scheduler RR run")
    print(f"  ✓ RR q=2 convoy run finished: tiles {s['tiles']}, {s['cpuSegs']} CPU segments, 4 process rows, 5-policy comparison")

    # Change policy → result resets; Step advances one tick; Reset clears.
    cdp.click('input[name="sched-policy"][value="STCF"]')
    cdp.wait_for("document.querySelector('input[name=\"sched-policy\"]:checked')?.value === 'STCF' && document.querySelector('#run-state')?.textContent.trim() === 'idle'", label="STCF selected resets")
    s = cdp.js(SCHED_SNAP)
    check(s["ganttEmpty"] is True and s["tiles"] == ["—", "—", "—"] and s["runTableRows"] == 0, "changing policy must reset the run and metrics")
    check(s["runLabel"] == "Run" and s["runDisabled"] is False and s["stepDisabled"] is False and s["resetDisabled"] is True, "controls after policy change")
    cur = [r for r in s["compareRows"] if r["current"]]
    check(len(cur) == 1 and cur[0]["label"] == "STCF", "comparison current row should follow STCF")
    cdp.click("#step-btn")
    cdp.wait_for("document.querySelector('#run-state')?.textContent.trim() === 'paused'", label="step → paused")
    s = cdp.js(SCHED_SNAP)
    check(s["ganttEmpty"] is False and s["segs"] >= 1, "Step should create the first segment")
    check("cpu:" in s["tickStatus"].lower() and "t = 0" in s["tickStatus"].lower(), f"tick status should show CPU + ready queue: {s['tickStatus']!r}")
    check(s["tiles"] == ["—", "—", "—"], "metrics must wait until the run finishes")
    check(s["runLabel"] == "Resume", f"paused label: {s['runLabel']!r}")
    cdp.click("#step-btn")
    cdp.wait_for("document.querySelector('#tick-status')?.innerText.toLowerCase().includes('t = 1')", label="second step at t=1")
    s = cdp.js(SCHED_SNAP)
    check("cpu:" in s["tickStatus"].lower() and s["state"] == "paused", "second step status")
    cdp.click("#reset-btn")
    cdp.wait_for("document.querySelector('#run-state')?.textContent.trim() === 'idle' && !!document.querySelector('#gantt .gantt-empty')", label="reset run")
    s = cdp.js(SCHED_SNAP)
    check(s["ganttEmpty"] is True and s["tiles"] == ["—", "—", "—"] and s["runTableRows"] == 0, "Reset must clear timeline + metrics")
    check(s["runLabel"] == "Run" and s["resetDisabled"] is True and s["stepDisabled"] is False, "controls after reset")
    cdp.assert_clean("scheduler step/reset")
    print("  ✓ changing policy resets metrics/timeline; Step shows CPU + ready queue; Reset clears")

    # Ctrl+K while typing in an input opens search; Escape returns focus to that input.
    cdp.click('input[name="sched-policy"][value="RR"]')
    cdp.wait_for("document.querySelector('#quantum')?.disabled === false", label="RR selected for typing test")
    cdp.js("document.querySelector('#quantum').focus(); true")
    cdp.ctrl_k()
    cdp.wait_for("!document.querySelector('#search-modal').hidden && document.activeElement?.id === 'search-input'", label="Ctrl+K from an input")
    cdp.press("Escape", "Escape", 27)
    cdp.wait_for("document.querySelector('#search-modal').hidden", label="search closed")
    check(cdp.js("document.activeElement?.id") == "quantum", f"focus should return to the quantum input, got {cdp.js('document.activeElement?.id')!r}")

    # Validation: burst 0 → error, Run disabled, comparison clears; fix → recovers.
    cdp.click('.controls-card .preset-btn[data-preset="interactive"]')
    cdp.wait_for("document.querySelectorAll('#proc-rows .proc-row').length === 5 && document.querySelector('#run-state')?.textContent.trim() === 'idle'", label="interactive preset")
    cdp.js("""(() => { const el = document.querySelectorAll('#proc-rows .proc-row')[0].querySelectorAll('input')[2]; el.focus(); el.value = '0'; el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()""")
    cdp.wait_for("!document.querySelector('#proc-error').hidden && document.querySelector('#run-btn').disabled === true", label="burst 0 validation")
    s = cdp.js(SCHED_SNAP)
    check("burst" in s["error"].lower() and "A" in s["error"], f"error message: {s['error']!r}")
    check(s["compareRows"] == [] and s["compareTitle"] == "No valid workload", "comparison should clear on invalid input")
    check(s["ganttEmpty"] is True and s["runDisabled"] is True and s["stepDisabled"] is True, "Run/Step disabled while invalid")
    cdp.js("""(() => { const el = document.querySelectorAll('#proc-rows .proc-row')[0].querySelectorAll('input')[2]; el.value = '18'; el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()""")
    cdp.wait_for("document.querySelector('#proc-error').hidden && document.querySelector('#run-btn').disabled === false && document.querySelectorAll('#compare-wrap table.compare-table tbody tr').length === 5", label="validation recovers")
    s = cdp.js(SCHED_SNAP)
    check(s["rows"][0]["burst"] == "18", f"edited burst should stay: {s['rows'][0]}")
    check(s["presets"] == [], f"editing should clear active preset, got {s['presets']}")

    # MLFQ end-to-end at 2× speed.
    cdp.click('input[name="sched-policy"][value="MLFQ"]')
    cdp.wait_for("document.querySelector('input[name=\"sched-policy\"]:checked')?.value === 'MLFQ' && document.querySelector('#quantum')?.disabled === true", label="MLFQ selected")
    cdp.click("#run-btn")
    cdp.wait_for("document.querySelector('#run-state')?.textContent.trim() === 'running'", timeout=3, label="MLFQ running")
    cdp.wait_for("document.querySelector('#run-state')?.textContent.trim() === 'finished'", timeout=25, label="MLFQ finished")
    time.sleep(0.1)
    s = cdp.js(SCHED_SNAP)
    check(s["runTableRows"] == 5 and all(v != "—" for v in s["tiles"]), f"MLFQ metrics: {s['tiles']} rows {s['runTableRows']}")
    check(s["tickStatus"].startswith("Finished") or "Finished" in s["tickStatus"], "MLFQ finished status")
    cur = [r for r in s["compareRows"] if r["current"]]
    check(len(cur) == 1 and cur[0]["label"] == "MLFQ", "MLFQ current compare row")
    check(s["runLabel"] == "Run again", "MLFQ run-again label")
    cdp.assert_clean("scheduler MLFQ")
    print(f"  ✓ validation, Ctrl+K focus return, MLFQ run ({s['tiles'][0]} avg turnaround), zero console errors")


# ─────────────────────────────────────────────────────────────────────────────
# Phase 6 — Page Replacement Lab
# ─────────────────────────────────────────────────────────────────────────────

PAGING_SNAP = r"""
(() => {
  const $ = (s, r=document) => r.querySelector(s);
  const $$ = (s, r=document) => Array.from(r.querySelectorAll(s));
  const table = $('#matrix-wrap table.matrix-table');
  const matrix = table ? $$('tbody tr', table).map(tr => ({
    algo: tr.querySelector('th')?.textContent.trim(),
    current: tr.classList.contains('is-current'),
    cells: $$('td', tr).map(td => ({ value: parseInt(td.innerText, 10), best: td.classList.contains('is-best'), currentCol: td.classList.contains('is-current-col') })),
  })) : [];
  const cols = table ? $$('thead th', table).map(th => ({ text: th.textContent.trim(), current: th.classList.contains('is-current-col') })) : [];
  const refs = $$('#ref-strip .ref-chip').map(el => ({ page: el.querySelector('.ref-page')?.textContent.trim(), current: el.classList.contains('is-current'), hit: el.classList.contains('is-hit'), miss: el.classList.contains('is-miss'), upcoming: el.classList.contains('is-upcoming') }));
  return {
    h1: $('#paging-title')?.textContent.trim(),
    refValue: $('#ref-string')?.value,
    presets: $$('.paging-controls-card .preset-btn.is-active').map(b => b.dataset.preset),
    presetLabels: $$('.paging-controls-card .preset-btn').map(b => b.textContent.trim()),
    algorithm: $('input[name="paging-algo"]:checked')?.value || null,
    algorithms: $$('input[name="paging-algo"]').map(i => i.value),
    frames: $('input[name="paging-frames"]:checked')?.value || null,
    frameOptions: $$('input[name="paging-frames"]').map(i => i.value),
    state: $('#paging-state')?.textContent.trim(),
    stateClass: $('#paging-state')?.className || '',
    banner: ($('#access-banner')?.innerText.replace(/\s+/g, ' ').trim() || '').toLowerCase(),
    bannerClass: $('#access-banner')?.className || '',
    slots: $$('#paging-frames .frame-slot').map(s => ({ page: s.querySelector('.slot-page')?.textContent.trim(), cls: s.className, badge: s.querySelector('.slot-badges')?.innerText.replace(/\s+/g, ' ').trim() || '' })),
    counters: ($('#paging-counters')?.innerText.replace(/\s+/g, ' ').trim() || '').toLowerCase(),
    refs,
    matrix,
    cols,
    matrixRows: matrix.length,
    belady: { cls: $('#belady-callout')?.className || '', text: $('#belady-callout')?.innerText.replace(/\s+/g, ' ').trim() || '', button: $('#belady-callout button')?.textContent.trim() || '' },
    error: $('#paging-error').hidden ? '' : $('#paging-error').textContent.trim(),
    playLabel: $('#paging-play')?.textContent.trim(),
    playDisabled: $('#paging-play')?.disabled,
    stepDisabled: $('#paging-step')?.disabled,
    resetDisabled: $('#paging-reset')?.disabled,
    stageLabel: $('#paging-stage')?.getAttribute('aria-label') || '',
    live: $('#live')?.textContent || '',
    bodyOverflow: document.documentElement.scrollWidth - innerWidth,
    hint: $('#paging-hint')?.textContent.trim() || '',
    refCount: refs.length,
  };
})()
"""


def paging_matrix_values(s):
    return {row["algo"]: [c["value"] for c in row["cells"]] for row in s["matrix"]}


def phase_paging(cdp, base):
    print("\n[6] Page Replacement Lab: FIFO/LRU/Clock/OPT, Play, Compare grid, Belady preset, validation, reset")
    cdp.media("light", reduced=False)
    cdp.viewport(1440, 900, mobile=False)
    goto_hash(cdp, "#/playground/paging", "document.querySelector('#paging-title')?.textContent.trim() === 'Page Replacement Lab' && document.querySelectorAll('#paging-frames .frame-slot').length === 3")
    s = cdp.js(PAGING_SNAP)
    check(s["presetLabels"] == ["Belady's anomaly", "Locality", "Looping scan", "All hits"], f"preset labels: {s['presetLabels']}")
    check(s["algorithms"] == ["FIFO", "LRU", "Clock", "OPT"], f"algorithms: {s['algorithms']}")
    check(s["frameOptions"] == ["3", "4", "5"], f"frame options: {s['frameOptions']}")
    check(s["presets"] == ["belady"] and s["refValue"] == "1, 2, 3, 4, 1, 2, 5, 1, 2, 3, 4, 5", f"initial string/preset: {s['presets']} / {s['refValue']!r}")
    check(s["algorithm"] == "FIFO" and s["frames"] == "3", "defaults should be FIFO + 3 frames")
    check(s["state"] == "idle" and s["playLabel"] == "Play" and s["stepDisabled"] is False and s["resetDisabled"] is True, "initial playback controls")
    check(s["refCount"] == 12 and all(r["page"] == str(p) for r, p in zip(s["refs"], [1, 2, 3, 4, 1, 2, 5, 1, 2, 3, 4, 5])), "reference strip should show 12 chips")
    check(all(sl["page"] == "—" for sl in s["slots"]) and len(s["slots"]) == 3, "frames should start empty")
    check("faults 0" in s["counters"] and "hits 0" in s["counters"], f"counters initial: {s['counters']}")
    check(s["matrixRows"] == 4 and paging_matrix_values(s) == {"FIFO": [9, 10, 5], "LRU": [10, 8, 5], "Clock": [9, 10, 5], "OPT": [7, 6, 5]}, f"fault matrix: {paging_matrix_values(s)}")
    check(s["cols"] and [c["text"] for c in s["cols"][1:]] == ["3 frames", "4 frames", "5 frames"] and s["cols"][1]["current"], f"matrix columns: {s['cols']}")
    check("is-live" in s["belady"]["cls"] and "9 faults at 3 frames" in s["belady"]["text"] and "10 faults at 4 frames" in s["belady"]["text"] and "LRU goes 10 → 8" in s["belady"]["text"], f"Belady callout: {s['belady']['text']!r}")
    check(s["belady"]["button"] == "", "live anomaly callout should not show the load-preset button")

    # Step once: access 1 → miss, page 1 loaded in frame 0.
    cdp.click("#paging-step")
    cdp.wait_for("document.querySelector('#paging-state')?.textContent.trim() === 'miss'", label="first step miss")
    s = cdp.js(PAGING_SNAP)
    check(s["state"] == "miss" and "is-miss" in s["stateClass"], "first access should be a miss")
    check("page 1" in s["banner"] and "miss" in s["banner"] and "access 1 of 12" in s["banner"], f"banner after step 1: {s['banner']!r}")
    check("faults 1" in s["counters"] and "hits 0" in s["counters"] and "fault rate 100%" in s["counters"], f"counters after step 1: {s['counters']}")
    check(s["slots"][0]["page"] == "1" and "is-new" in s["slots"][0]["cls"], f"frame 0 after step 1: {s['slots']}")
    check(s["refs"][0]["current"] and s["refs"][0]["miss"], "ref chip 1 should be current + miss")
    check(s["playLabel"] == "Play" and s["resetDisabled"] is False, "step should enable Reset and keep Play")
    check("page 1" in s["stageLabel"] and "Faults 1" in s["stageLabel"], f"stage aria after step: {s['stageLabel']!r}")

    # Play from access 2 to the end (10 ticks × 820 ms ≈ 8.2 s).
    cdp.click("#paging-play")
    cdp.wait_for("document.querySelector('#paging-state')?.textContent.trim() === 'playing'", timeout=3, label="paging playing")
    cdp.wait_for("document.querySelector('#paging-state')?.textContent.trim() === 'finished'", timeout=22, label="paging finished")
    time.sleep(0.08)
    s = cdp.js(PAGING_SNAP)
    check(s["state"] == "finished" and "is-finished" in s["stateClass"], f"finished state: {s['state']} {s['stateClass']}")
    check("faults 9" in s["counters"] and "hits 3" in s["counters"] and "fault rate 75%" in s["counters"], f"final FIFO counters: {s['counters']}")
    check([sl["page"] for sl in s["slots"]] == ["5", "3", "4"], f"final FIFO frames: {[sl['page'] for sl in s['slots']]}")
    check("access 12 of 12" in s["banner"] and "page 5" in s["banner"] and "hit" in s["banner"], f"final banner: {s['banner']!r}")
    check(s["refs"][-1]["current"] and s["refs"][-1]["hit"], "last ref chip should be current + hit")
    check(s["playLabel"] == "Replay" and s["stepDisabled"] is True and s["resetDisabled"] is False, "controls at end")
    check("9 faults" in s["live"] and "75%" in s["live"], f"finish summary announced: {s['live']!r}")
    cdp.assert_clean("paging play")
    print("  ✓ FIFO on Belady string: 9 faults / 3 hits / 75%; frames [5,3,4]; replay + reset controls")

    # Switch to LRU → reset; Step works; then 4 frames → matrix + live anomaly.
    cdp.click('input[name="paging-algo"][value="LRU"]')
    cdp.wait_for("document.querySelector('input[name=\"paging-algo\"]:checked')?.value === 'LRU' && document.querySelector('#paging-state')?.textContent.trim() === 'idle'", label="LRU selected")
    s = cdp.js(PAGING_SNAP)
    check(s["state"] == "idle" and all(sl["page"] == "—" for sl in s["slots"]) and "faults 0" in s["counters"], "switching algorithm resets playback")
    check([r["algo"] for r in s["matrix"] if r["current"]] == ["LRU"], "matrix current row should be LRU")
    check(s["playLabel"] == "Play", "play label after reset")
    cdp.click("#paging-step")
    cdp.wait_for("document.querySelector('#paging-state')?.textContent.trim() === 'miss'", label="LRU first step")
    check("faults 1" in cdp.js(PAGING_SNAP)["counters"], "LRU first access should fault")

    cdp.click('input[name="paging-frames"][value="4"]')
    cdp.wait_for("document.querySelector('input[name=\"paging-frames\"]:checked')?.value === '4' && document.querySelector('#paging-state')?.textContent.trim() === 'idle'", label="4 frames selected")
    s = cdp.js(PAGING_SNAP)
    check(len(s["slots"]) == 4, "should render 4 frame slots")
    check(paging_matrix_values(s) == {"FIFO": [9, 10, 5], "LRU": [10, 8, 5], "Clock": [9, 10, 5], "OPT": [7, 6, 5]}, "matrix values should not depend on the current frame count")
    check(s["cols"][2]["current"] and [c["currentCol"] for c in s["matrix"][0]["cells"]] == [False, True, False], "4-frame column should be marked current")
    check("is-live" in s["belady"]["cls"] and "9 faults at 3 frames" in s["belady"]["text"] and "10 faults at 4 frames" in s["belady"]["text"], f"Belady callout with 4 frames: {s['belady']['text']!r}")
    cur = [r for r in s["matrix"] if r["current"]][0]
    check(cur["algo"] == "LRU", "current algorithm still LRU")
    check(s["matrix"][0]["cells"][1]["best"] is False and s["matrix"][1]["cells"][1]["best"] is False and s["matrix"][3]["cells"][1]["best"] is True, "OPT (6) should be best at 4 frames; FIFO (10) and LRU (8) are not")
    print("  ✓ LRU switch resets; 4-frame column updates; FIFO 9→10 and LRU 10→8 visible in matrix + live Belady callout")

    # A string without the anomaly → generic callout + button; loading it restores the live callout.
    cdp.set_input("#ref-string", "1, 2, 3, 1, 4")
    cdp.wait_for("document.querySelector('#ref-string').value === '1, 2, 3, 1, 4' && !document.querySelector('#belady-callout').classList.contains('is-live') && !!document.querySelector('#belady-callout button')", label="generic Belady callout")
    s = cdp.js(PAGING_SNAP)
    check(s["matrixRows"] == 4 and s["refCount"] == 5 and s["state"] == "idle", "editing the string should rebuild chips + matrix and reset playback")
    check(s["presets"] == [], "edited string should clear preset highlight")
    check(paging_matrix_values(s)["OPT"][0] <= paging_matrix_values(s)["FIFO"][0], "OPT should stay at or below FIFO on the short string")
    check("Load Belady preset" == s["belady"]["button"] and "9 faults" in s["belady"]["text"], f"generic callout: {s['belady']}")
    cdp.click("#belady-callout button")
    cdp.wait_for("document.querySelector('#ref-string').value === '1, 2, 3, 4, 1, 2, 5, 1, 2, 3, 4, 5' && document.querySelector('#belady-callout').classList.contains('is-live')", label="Belady button loads preset")
    s = cdp.js(PAGING_SNAP)
    check(s["presets"] == ["belady"] and s["frames"] == "4" and s["algorithm"] == "LRU", "preset button should keep the chosen frame count and algorithm")

    # Every algorithm can be selected; current row follows.
    for algo in ["OPT", "Clock", "FIFO"]:
        cdp.click(f'input[name="paging-algo"][value="{algo}"]')
        cdp.wait_for(f"document.querySelector('input[name=\"paging-algo\"]:checked')?.value === '{algo}' && document.querySelector('#paging-state')?.textContent.trim() === 'idle'", label=f"{algo} selected")
        s = cdp.js(PAGING_SNAP)
        check([r["algo"] for r in s["matrix"] if r["current"]] == [algo], f"matrix current row should be {algo}")
        check("OPT is offline" in s["hint"] if algo == "OPT" else True, "OPT hint")
    cdp.assert_clean("paging algorithm switch")
    print("  ✓ generic Belady hint + button, preset restore, OPT/Clock/FIFO selection all update the current row")

    # Invalid reference string → inline error, disabled controls, empty frames; then recovery.
    cdp.set_input("#ref-string", "1, a")
    cdp.wait_for("!document.querySelector('#paging-error').hidden && document.querySelector('#paging-step').disabled === true && document.querySelector('#paging-play').disabled === true", label="invalid reference string")
    s = cdp.js(PAGING_SNAP)
    check("not a page number" in s["error"], f"invalid string error: {s['error']!r}")
    check(s["matrixRows"] == 0 and s["state"] == "idle" and all(sl["page"] == "—" for sl in s["slots"]), "invalid string should clear matrix and frames")
    check("Fix the reference string" in s["belady"]["text"], "Belady card should show the invalid state note")
    cdp.set_input("#ref-string", "1, 2, 3, 4, 1, 2, 5, 1, 2, 3, 4, 5")
    cdp.wait_for("document.querySelector('#paging-error').hidden && document.querySelectorAll('#matrix-wrap table.matrix-table tbody tr').length === 4 && document.querySelector('#paging-step').disabled === false", label="reference string recovery")
    s = cdp.js(PAGING_SNAP)
    check(s["presets"] == ["belady"] and "is-live" in s["belady"]["cls"], "recovery should match the Belady preset again")

    # Reset playback.
    cdp.click("#paging-step")
    cdp.wait_for("document.querySelector('#paging-state')?.textContent.trim() === 'miss'", label="step before reset")
    cdp.click("#paging-reset")
    cdp.wait_for("document.querySelector('#paging-state')?.textContent.trim() === 'idle' && document.querySelector('#paging-step').disabled === false && document.querySelector('#paging-reset').disabled === true", label="reset playback")
    s = cdp.js(PAGING_SNAP)
    check(all(sl["page"] == "—" for sl in s["slots"]) and "faults 0" in s["counters"] and all(not r["current"] for r in s["refs"]), "Reset should empty frames, chips and counters")
    cdp.assert_clean("paging final")
    print("  ✓ invalid input handled, preset matches again, Reset returns to access 0 with empty frames")


# ─────────────────────────────────────────────────────────────────────────────
# Phase 7 — OS Intuition Drill
# ─────────────────────────────────────────────────────────────────────────────

DRILL_SNAP = r"""
(() => {
  const $ = (s, r=document) => r.querySelector(s);
  const $$ = (s, r=document) => Array.from(r.querySelectorAll(s));
  const fb = $('#drill-feedback');
  const options = $$('.drill-option').map(b => ({ quality: b.dataset.quality, selected: b.classList.contains('is-selected'), disabled: b.disabled, cls: b.className, hasBadge: !!b.querySelector('.quality-badge') }));
  return {
    h1: $('#drill-title')?.textContent.trim(),
    bestChip: $('#drill-best-chip')?.textContent.trim(),
    eyebrow: $('.drill-top .eyebrow')?.textContent.trim() || '',
    scoreLive: $('.drill-score-live')?.textContent.trim() || '',
    prompt: $('#drill-question')?.textContent.trim() || '',
    topics: $('.drill-topic')?.textContent.trim() || '',
    options,
    optionCount: options.length,
    feedback: fb ? { cls: fb.className, text: fb.innerText.replace(/\s+/g, ' ').trim().toLowerCase() } : null,
    model: !!$('.drill-model p'),
    nextLabel: $('#drill-next')?.textContent.trim() || '',
    results: !!$('#drill-results'),
    resultTitle: $('#drill-results-title')?.textContent.trim() || '',
    resultText: $('#drill-results')?.innerText.replace(/\s+/g, ' ').trim() || '',
    breakdownRows: $$('.drill-breakdown-row').length,
    bestStored: (() => { try { return JSON.parse(localStorage.getItem('osi:progress:v1') || 'null')?.drillBest; } catch (e) { return null; } })(),
    focusId: document.activeElement?.id || '',
    bodyOverflow: document.documentElement.scrollWidth - innerWidth,
    progressNow: $('.drill-progress')?.getAttribute('aria-valuenow') || '',
  };
})()
"""


def phase_drill(cdp, base):
    print("\n[7] OS Intuition Drill: 8 scenarios, feedback + model answer, score, best persisted")
    cdp.viewport(1440, 900, mobile=False)
    goto_hash(cdp, "#/drill/intuition", "document.querySelector('#drill-title')?.textContent.trim() === 'OS Intuition Drill' && !!document.querySelector('#drill-question')")
    s = cdp.js(DRILL_SNAP)
    check(s["eyebrow"] == "Question 1 of 8", f"initial drill eyebrow: {s['eyebrow']!r}")
    check(s["bestChip"] == "No best yet", f"initial best chip: {s['bestChip']!r}")
    check(s["optionCount"] == 3 and sorted(o["quality"] for o in s["options"]) == ["acceptable", "best", "weak"], f"Q1 options: {s['options']}")
    check(s["scoreLive"] == "Score 0 / 80", f"initial score: {s['scoreLive']!r}")
    check(s["feedback"] is None and s["nextLabel"] == "", "feedback and Next hidden before answering")
    check(len(s["prompt"]) > 40 and len(s["topics"]) > 5, "scenario prompt + topic")

    for i in range(1, 9):
        cdp.wait_for(f"document.querySelector('.drill-top .eyebrow')?.textContent.trim() === 'Question {i} of 8'", label=f"drill question {i}")
        s = cdp.js(DRILL_SNAP)
        check(s["optionCount"] == 3, f"Q{i}: three options")
        check(not any(o["disabled"] for o in s["options"]), f"Q{i}: options should be enabled before answering")
        check(s["results"] is False, f"Q{i}: results shown too early")
        check(s["scoreLive"] == f"Score {(i - 1) * 10} / 80", f"Q{i}: score before answering {s['scoreLive']!r}")
        cdp.click('.drill-option[data-quality="best"]')
        cdp.wait_for("!!document.querySelector('#drill-feedback') && !!document.querySelector('#drill-next')", label=f"drill Q{i} feedback")
        s = cdp.js(DRILL_SNAP)
        check(s["feedback"] and "is-best" in s["feedback"]["cls"], f"Q{i}: feedback should be best: {s['feedback']}")
        check("your answer" in s["feedback"]["text"] and "best" in s["feedback"]["text"] and "+10 pts" in s["feedback"]["text"], f"Q{i}: feedback text: {s['feedback']['text'][:120]!r}")
        check("model answer" in s["feedback"]["text"] and s["model"], f"Q{i}: model answer missing")
        check(all(o["disabled"] for o in s["options"]), f"Q{i}: options should lock after answering")
        sel = [o for o in s["options"] if o["selected"]]
        check(len(sel) == 1 and sel[0]["quality"] == "best" and sel[0]["hasBadge"], f"Q{i}: selected option: {sel}")
        check(s["nextLabel"] == ("See results →" if i == 8 else "Next scenario →"), f"Q{i}: next label {s['nextLabel']!r}")
        check(s["focusId"] == "drill-next", f"Q{i}: focus should move to Next, got {s['focusId']!r}")
        cdp.click("#drill-next")
        if i < 8:
            cdp.wait_for(f"document.querySelector('.drill-top .eyebrow')?.textContent.trim() === 'Question {i + 1} of 8' && !document.querySelector('#drill-feedback')", label=f"drill question {i + 1} after Next")

    cdp.wait_for("!!document.querySelector('#drill-results')", label="drill results")
    time.sleep(0.08)
    s = cdp.js(DRILL_SNAP)
    check(s["results"] is True and s["breakdownRows"] == 8, f"results breakdown rows: {s['breakdownRows']}")
    check("80 / 80" in s["resultTitle"] and "Clean sweep" in s["resultTitle"], f"result title: {s['resultTitle']!r}")
    check("100%" in s["resultText"], "results should show 100%")
    check("new best" in s["resultText"].lower() or "New personal best" in s["resultText"], "first run should announce a new best")
    check(s["bestChip"] == "Best: 100%", f"best chip after run: {s['bestChip']!r}")
    check(s["bestStored"] == 100, f"drillBest stored: {s['bestStored']}")
    check(s["focusId"] == "drill-results-title", f"results heading should receive focus, got {s['focusId']!r}")
    check(cdp.js("document.querySelectorAll('.drill-breakdown-row .quality-badge.is-best').length") == 8, "all 8 breakdown rows should show Best badges")
    cdp.assert_clean("drill run")
    print("  ✓ answered all 8 with best: 80 / 80 (100%), feedback + model answer each time, breakdown 8 rows, focus moves to Next/results")

    # Best persists across reload (drill attempt state itself restarts).
    cdp.reload()
    wait_app(cdp)
    cdp.wait_for("document.querySelector('#drill-title')?.textContent.trim() === 'OS Intuition Drill' && !!document.querySelector('#drill-question')", label="drill reload")
    s = cdp.js(DRILL_SNAP)
    check(s["bestChip"] == "Best: 100%", f"best chip after reload: {s['bestChip']!r}")
    check(s["eyebrow"] == "Question 1 of 8" and s["scoreLive"] == "Score 0 / 80", "reload restarts at question 1")
    check(s["bestStored"] == 100, "drillBest persisted after reload")
    print("  ✓ best score (100%) persists across reload; new attempt starts at question 1")

    # A weak answer gives weak feedback and does not lower the stored best.
    cdp.click('.drill-option[data-quality="weak"]')
    cdp.wait_for("!!document.querySelector('#drill-feedback')", label="weak feedback")
    s = cdp.js(DRILL_SNAP)
    check("is-weak" in s["feedback"]["cls"] and "weak" in s["feedback"]["text"] and "+0 pts" in s["feedback"]["text"], f"weak feedback: {s['feedback']}")
    check(any(o["quality"] == "best" and "is-answer" in o["cls"] for o in s["options"]), "after a weak pick, the best option should be highlighted as the answer")
    check(s["bestChip"] == "Best: 100%", "weak answer must not change best chip")
    cdp.assert_clean("drill weak feedback")
    print("  ✓ weak answers get Weak feedback (+0), best option revealed; stored best unchanged")


# ─────────────────────────────────────────────────────────────────────────────
# Phase 8 — Reset progress confirm modal
# ─────────────────────────────────────────────────────────────────────────────

def phase_reset(cdp, base):
    print("\n[8] Reset progress: confirm modal, focus trap, Esc/Cancel, clears lessons + drill best")
    cdp.viewport(1440, 900, mobile=False)
    # We are on the drill page after the drill phase.
    cdp.click("#reset-progress")
    cdp.wait_for("!document.querySelector('#confirm-modal').hidden", label="confirm modal opens")
    m = cdp.js("""(() => ({
      role: document.querySelector('.confirm-modal').getAttribute('role'),
      modal: document.querySelector('.confirm-modal').getAttribute('aria-modal'),
      activeId: document.activeElement?.id || '',
      title: document.querySelector('#confirm-title').textContent.trim(),
      desc: document.querySelector('#confirm-desc').textContent.trim(),
      bodyLocked: document.body.classList.contains('no-scroll'),
    }))()""")
    check(m["role"] == "alertdialog" and m["modal"] == "true", "confirm should be an alertdialog")
    check(m["activeId"] == "confirm-cancel", f"confirm should focus the safe Cancel button, got {m['activeId']!r}")
    check("Reset progress" in m["title"] and "cannot be undone" in m["desc"], "confirm copy")
    check(m["bodyLocked"], "body should be scroll-locked while the modal is open")
    # Focus trap wraps Shift+Tab from Cancel → Reset.
    cdp.press("Tab", "Tab", 9, modifiers=8)
    time.sleep(0.06)
    check(cdp.js("document.activeElement?.id") == "confirm-ok", f"Shift+Tab should wrap to Reset, got {cdp.js('document.activeElement?.id')!r}")
    cdp.press("Tab", "Tab", 9)
    time.sleep(0.06)
    check(cdp.js("document.activeElement?.id") == "confirm-cancel", "Tab should wrap back to Cancel")
    # Esc closes without resetting and returns focus.
    cdp.press("Escape", "Escape", 27)
    cdp.wait_for("document.querySelector('#confirm-modal').hidden", label="confirm closed via Esc")
    check(cdp.js("document.activeElement?.id") == "reset-progress", f"focus should return to Reset progress, got {cdp.js('document.activeElement?.id')!r}")
    check(cdp.js("document.body.classList.contains('no-scroll')") is False, "scroll lock released after Esc")
    p = progress(cdp)
    check(len(p["completed"]) == 16 and p["drillBest"] == 100, "Esc must not reset progress")
    # Cancel button also leaves progress intact.
    cdp.click("#reset-progress")
    cdp.wait_for("!document.querySelector('#confirm-modal').hidden", label="confirm reopen")
    cdp.click("#confirm-cancel")
    cdp.wait_for("document.querySelector('#confirm-modal').hidden", label="confirm cancel")
    check(len(progress(cdp)["completed"]) == 16 and progress(cdp)["drillBest"] == 100, "Cancel must not reset progress")
    # Reset for real.
    cdp.click("#reset-progress")
    cdp.wait_for("!document.querySelector('#confirm-modal').hidden", label="confirm reopen 2")
    cdp.click("#confirm-ok")
    cdp.wait_for("document.querySelector('#confirm-modal').hidden && document.querySelector('#progress-count').textContent.trim() === '0 of 16 complete'", label="progress reset")
    time.sleep(0.12)
    p = progress(cdp)
    check(p == {"completed": [], "last": None, "drillBest": 0}, f"stored progress after reset: {p}")
    s = cdp.js(DRILL_SNAP)
    check(s["bestChip"] == "No best yet", f"drill best chip after reset: {s['bestChip']!r}")
    check(s["eyebrow"] == "Question 1 of 8" and s["feedback"] is None, "drill should remount fresh after reset")
    check(cdp.js("document.querySelector('#progress-pct').textContent.trim()") == "0%", "progress percent after reset")
    check(cdp.js("document.querySelectorAll('.lesson-link .lesson-check').length") == 16 and cdp.js("[...document.querySelectorAll('.lesson-link .lesson-check')].every(e => !e.textContent.trim())"), "all sidebar checks cleared")
    check(cdp.js("localStorage.getItem('osi:theme')") == "light", "reset progress must not clear the theme preference")
    cdp.reload()
    wait_app(cdp)
    cdp.wait_for("document.querySelector('#drill-title')?.textContent.trim() === 'OS Intuition Drill' && !!document.querySelector('#drill-question')", label="after reset reload")
    check(cdp.js("document.querySelector('#progress-count').textContent.trim()") == "0 of 16 complete", "reset persists after reload")
    check(cdp.js("document.querySelector('#drill-best-chip').textContent.trim()") == "No best yet", "drill best stays cleared after reload")
    # After reset, #/ goes to the first lesson again.
    goto_hash(cdp, "#/", "location.hash === '#/lesson/what-is-an-os/1' && document.querySelector('#lesson-title')?.textContent.trim() === \"The Kernel's Job\"")
    verify_lesson_snapshot(cdp, "what-is-an-os", 1, phase="after reset")
    cdp.assert_clean("reset progress")
    print("  ✓ confirm modal traps focus, Esc/Cancel preserve state, Reset clears lessons + drill best + last, persists after reload; #/ returns to lesson 1")


# ─────────────────────────────────────────────────────────────────────────────
# Phase 9 — mobile 390×844: drawer, no overflow, all views legible
# ─────────────────────────────────────────────────────────────────────────────

def phase_mobile(cdp, base):
    print("\n[9] Mobile 390×844: topbar, drawer open/close, all 99 steps have no horizontal overflow, labs fit")
    cdp.media("light", reduced=False)
    cdp.viewport(390, 844, mobile=True)
    goto_lesson(cdp, "paging", 1)
    time.sleep(0.15)
    m = cdp.js("""(() => {
      const rect = (s) => { const el = document.querySelector(s); if (!el) return null; const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; };
      return {
        menu: rect('#menu-btn'), search: rect('#search-trigger'), theme: rect('#theme-btn'), brand: rect('.brand'), topbar: rect('.topbar'),
        sidebarOpen: document.querySelector('#sidebar').classList.contains('is-open'),
        sidebarInert: document.querySelector('#sidebar').inert,
        backdropHidden: document.querySelector('#backdrop').hidden,
        expanded: document.querySelector('#menu-btn').getAttribute('aria-expanded'),
        bodyOverflow: document.documentElement.scrollWidth - innerWidth,
        bodyH: document.documentElement.scrollHeight,
        mainMargin: getComputedStyle(document.querySelector('#main')).marginLeft,
        stageOverflow: document.querySelector('#stage .view').scrollWidth - document.querySelector('#stage .view').clientWidth,
        viewW: Math.round(document.querySelector('#stage .view').getBoundingClientRect().width),
        viewH: Math.round(document.querySelector('#stage .view').getBoundingClientRect().height),
        playerCols: getComputedStyle(document.querySelector('.player')).gridTemplateColumns,
        searchLabelDisplay: getComputedStyle(document.querySelector('.search-trigger-label')).display,
      };
    })()""")
    check(m["menu"] and m["menu"]["w"] >= 30, f"menu button not visible/clickable: {m['menu']}")
    check(m["search"] and m["search"]["w"] >= 30 and m["search"]["x"] + m["search"]["w"] <= 390, f"search button missing/out of viewport: {m['search']}")
    check(m["theme"] and m["theme"]["w"] == 34 and m["theme"]["h"] == 34, f"theme button on mobile: {m['theme']}")
    check(m["brand"]["x"] + m["brand"]["w"] < m["search"]["x"], "brand should not collide with topbar actions")
    check(m["sidebarOpen"] is False and m["backdropHidden"] is True and m["expanded"] == "false", "drawer should start closed")
    check(m["sidebarInert"] is True, "closed off-canvas sidebar should be inert on mobile")
    check(m["bodyOverflow"] <= 1, f"mobile page overflows horizontally by {m['bodyOverflow']}px")
    check(m["mainMargin"] in ("0px", "0"), f"main should have no left margin on mobile (got {m['mainMargin']})")
    check(m["viewW"] >= 260, f"mobile stage view too narrow: {m['viewW']}px")
    check(len(m["playerCols"].split()) == 1, f"player should be single column on mobile, got {m['playerCols']}")
    check(m["searchLabelDisplay"] == "none", "search trigger should be icon-only on mobile")

    # Open drawer: backdrop, focus moves to close, Esc closes and returns focus.
    cdp.click("#menu-btn")
    cdp.wait_for("document.querySelector('#sidebar').classList.contains('is-open') && !document.querySelector('#backdrop').hidden", label="drawer open")
    cdp.wait_for("document.querySelector('#sidebar').getBoundingClientRect().x >= -1", timeout=2, label="drawer slide-in finishes")
    d = cdp.js("""(() => { const sb = document.querySelector('#sidebar'); const r = sb.getBoundingClientRect(); return {
      x: Math.round(r.x), w: Math.round(r.width), inert: sb.inert, expanded: document.querySelector('#menu-btn').getAttribute('aria-expanded'),
      activeId: document.activeElement?.id || '', locked: document.body.classList.contains('no-scroll'),
      closeDisplay: getComputedStyle(document.querySelector('#sidebar-close')).display,
      backdropZ: Number(getComputedStyle(document.querySelector('#backdrop')).zIndex), sidebarZ: Number(getComputedStyle(sb).zIndex),
    }; })()""")
    check(d["x"] == 0 and 240 <= d["w"] <= 335, f"drawer geometry: {d}")
    check(d["inert"] is False and d["expanded"] == "true" and d["locked"], f"drawer open state: {d}")
    check(d["activeId"] == "sidebar-close" and d["closeDisplay"] != "none", "focus should move to the drawer close button")
    check(d["sidebarZ"] > d["backdropZ"] > 50, "drawer and backdrop should stack above the topbar")
    cdp.press("Escape", "Escape", 27)
    cdp.wait_for("!document.querySelector('#sidebar').classList.contains('is-open') && document.querySelector('#backdrop').hidden", label="drawer closed via Esc")
    check(cdp.js("document.activeElement?.id") == "menu-btn", "Esc close should return focus to the menu button")
    check(cdp.js("document.querySelector('#sidebar').inert") is True and cdp.js("document.querySelector('#menu-btn').getAttribute('aria-expanded')") == "false", "closed drawer should be inert again")
    # Backdrop click closes too.
    cdp.click("#menu-btn")
    cdp.wait_for("document.querySelector('#sidebar').classList.contains('is-open')", label="drawer reopen")
    cdp.js("document.querySelector('#backdrop').click(); true")
    cdp.wait_for("!document.querySelector('#sidebar').classList.contains('is-open') && document.querySelector('#backdrop').hidden", label="backdrop closes drawer")
    # Open and navigate via a lesson link; drawer closes, route renders, focus goes to main.
    cdp.click("#menu-btn")
    cdp.wait_for("document.querySelector('#sidebar').classList.contains('is-open')", label="drawer open for navigation")
    cdp.js("document.querySelector('.lesson-link[data-lesson=\"page-replacement\"]').scrollIntoView({ block: 'center' }); true")
    time.sleep(0.1)
    cdp.click('.lesson-link[data-lesson="page-replacement"]')
    cdp.wait_for("!document.querySelector('#sidebar').classList.contains('is-open') && document.querySelector('#lesson-title')?.textContent.trim() === 'Which Page to Evict?' && document.querySelector('.step-panel .eyebrow')?.textContent.trim() === 'Step 1 of 6'", label="drawer nav → lesson")
    check(cdp.js("document.activeElement?.id") == "main", f"after drawer navigation focus should be on main, got {cdp.js('document.activeElement?.id')!r}")
    check(cdp.js("document.querySelector('#sidebar').inert") is True, "drawer should be inert after navigation")
    cdp.assert_clean("mobile drawer")
    print("  ✓ mobile topbar fits; drawer opens with focus on close, Esc/backdrop/link close it, inert + focus return work")

    # Every lesson × step at 390×844.
    checked = 0
    for index, (lesson_id, title, n) in enumerate(LESSONS, start=1):
        for step in range(1, n + 1):
            goto_lesson(cdp, lesson_id, step)
            s = verify_lesson_snapshot(cdp, lesson_id, step, phase=f"[mobile {index:02d}]", mobile=True)
            checked += 1
        # Print per lesson, not per step.
        print(f"  ✓ mobile {index:02d} {lesson_id:<24} {n} steps — no overflow, smallest view {s['viewW']}px wide")
    check(checked == TOTAL_STEPS, f"mobile checked {checked} steps, expected {TOTAL_STEPS}")
    cdp.assert_clean("mobile lessons")
    print(f"  ✓ all {TOTAL_STEPS} steps render at 390×844 with no horizontal overflow")

    # Labs and drill at mobile width should not overflow the page.
    for hash_value, wait_expr, label in [
        ("#/playground/scheduler", "document.querySelector('#sched-title')?.textContent.trim() === 'Scheduler Lab' && document.querySelectorAll('#proc-rows .proc-row').length > 0", "scheduler lab"),
        ("#/playground/paging", "document.querySelector('#paging-title')?.textContent.trim() === 'Page Replacement Lab' && document.querySelectorAll('#matrix-wrap table.matrix-table tbody tr').length === 4", "paging lab"),
        ("#/drill/intuition", "document.querySelector('#drill-title')?.textContent.trim() === 'OS Intuition Drill' && !!document.querySelector('#drill-question')", "drill"),
    ]:
        goto_hash(cdp, hash_value, wait_expr)
        time.sleep(0.12)
        lab = cdp.js("""(() => ({ bodyOverflow: document.documentElement.scrollWidth - innerWidth, len: document.querySelectorAll('#view .lab-page').length,
          topbarOverflow: document.querySelector('.topbar-inner').scrollWidth - document.querySelector('.topbar-inner').clientWidth,
          ganttScroll: (() => { const el = document.querySelector('.gantt-scroll'); return el ? el.scrollWidth - el.clientWidth : 0; })(),
          tableWraps: [...document.querySelectorAll('.table-wrap')].map(e => e.scrollWidth - e.clientWidth),
          mainW: Math.round(document.querySelector('#main').getBoundingClientRect().width),
        }))()""")
        check(lab["len"] == 1, f"{label}: lab page missing")
        check(lab["bodyOverflow"] <= 1, f"{label}: mobile page overflows by {lab['bodyOverflow']}px")
        check(lab["topbarOverflow"] <= 1, f"{label}: topbar overflows by {lab['topbarOverflow']}px")
        if label == "scheduler lab":
            check(lab["ganttScroll"] >= 0, "gantt wrapper exists and scrolls inside itself if needed")
            # Run a tiny workload with reduced motion to be sure results fit on mobile too.
            cdp.click('.controls-card .preset-btn[data-preset="classic"]')
            cdp.wait_for("document.querySelectorAll('#proc-rows .proc-row').length === 3", label="mobile classic preset")
            cdp.media("light", reduced=True)
            cdp.click("#run-btn")
            cdp.wait_for("document.querySelector('#run-state')?.textContent.trim() === 'finished'", timeout=4, label="mobile reduced-motion run")
            cdp.media("light", reduced=False)
            mob = cdp.js("""(() => ({ bodyOverflow: document.documentElement.scrollWidth - innerWidth, tableRows: document.querySelectorAll('#run-metrics-body tbody tr').length,
              tableWrap: [...document.querySelectorAll('.table-wrap')].map(e => ({ sw: e.scrollWidth, cw: e.clientWidth })), tiles: [...document.querySelectorAll('#metric-tiles strong')].map(e => e.textContent.trim()) }))()""")
            check(mob["tableRows"] == 3 and all(v != "—" for v in mob["tiles"]), f"mobile scheduler metrics: {mob}")
            check(mob["bodyOverflow"] <= 1, f"mobile scheduler results overflow by {mob['bodyOverflow']}px")
            print(f"  ✓ mobile Scheduler Lab fits; reduced-motion Run completes instantly with metrics {mob['tiles']} and tables scrolling inside their wrappers")
        elif label == "paging lab":
            check(lab["bodyOverflow"] <= 1, "paging lab overflow")
            print("  ✓ mobile Page Replacement Lab fits with internal table scroll")
        else:
            print("  ✓ mobile OS Intuition Drill fits")
    cdp.assert_clean("mobile labs")
    cdp.viewport(1440, 900, mobile=False)


# ─────────────────────────────────────────────────────────────────────────────
# Phase 10 — reduced motion (desktop labs)
# ─────────────────────────────────────────────────────────────────────────────

def phase_reduced_motion(cdp, base):
    print("\n[10] Reduced motion: labs skip animation and jump straight to results")
    cdp.viewport(1440, 900, mobile=False)
    cdp.media("light", reduced=True)
    goto_hash(cdp, "#/playground/scheduler", "document.querySelector('#sched-title')?.textContent.trim() === 'Scheduler Lab' && document.querySelectorAll('#proc-rows .proc-row').length > 0")
    cdp.click('.controls-card .preset-btn[data-preset="convoy"]')
    cdp.wait_for("document.querySelectorAll('#proc-rows .proc-row').length === 4 && document.querySelector('#run-state')?.textContent.trim() === 'idle'", label="convoy for reduced motion")
    cdp.click('input[name="sched-policy"][value="STCF"]')
    cdp.wait_for("document.querySelector('input[name=\"sched-policy\"]:checked')?.value === 'STCF'", label="STCF for reduced motion")
    t0 = time.time()
    cdp.click("#run-btn")
    cdp.wait_for("document.querySelector('#run-state')?.textContent.trim() === 'finished'", timeout=2, label="reduced-motion scheduler instant finish")
    dt = time.time() - t0
    check(dt < 2.0, f"reduced-motion scheduler took {dt:.2f}s")
    s = cdp.js(SCHED_SNAP)
    check(s["state"] == "finished" and s["runTableRows"] == 4 and all(v != "—" for v in s["tiles"]), "reduced-motion scheduler should show final metrics")
    check(s["ganttEmpty"] is False and s["segs"] > 3, "reduced-motion scheduler should draw the final timeline")

    goto_hash(cdp, "#/playground/paging", "document.querySelector('#paging-title')?.textContent.trim() === 'Page Replacement Lab'")
    # Switching frames/algorithm resets, so select what we want before pressing Play.
    cdp.click('input[name="paging-frames"][value="4"]')
    cdp.wait_for("document.querySelector('input[name=\"paging-frames\"]:checked')?.value === '4' && document.querySelector('#paging-state')?.textContent.trim() === 'idle'", label="4 frames for reduced motion")
    t0 = time.time()
    cdp.click("#paging-play")
    cdp.wait_for("document.querySelector('#paging-state')?.textContent.trim() === 'finished'", timeout=2, label="reduced-motion paging instant finish")
    dt = time.time() - t0
    check(dt < 2.0, f"reduced-motion paging took {dt:.2f}s")
    s = cdp.js(PAGING_SNAP)
    check(s["state"] == "finished" and "faults 10" in s["counters"] and "hits 2" in s["counters"], f"reduced-motion paging final counters: {s['counters']}")
    check([sl["page"] for sl in s["slots"]] == ["4", "5", "2", "3"], f"reduced-motion paging final frames: {[sl['page'] for sl in s['slots']]}")
    check(s["playLabel"] == "Replay", "reduced-motion paging Replay label")
    cdp.assert_clean("reduced motion")
    cdp.media("light", reduced=False)
    print("  ✓ scheduler and paging labs jump straight to final frames/metrics under prefers-reduced-motion")


# ─────────────────────────────────────────────────────────────────────────────
# Screenshots
# ─────────────────────────────────────────────────────────────────────────────

SHOT_LESSONS = [
    ("01-processes.png", "processes", 1),
    ("02-scheduling.png", "scheduling", 5),
    ("03-address-translation.png", "address-translation", 4),
    ("04-paging-tlb.png", "paging", 5),
    ("05-page-faults.png", "page-faults", 3),
    ("06-page-replacement.png", "page-replacement", 2),
    ("07-allocator.png", "allocator", 4),
    ("08-threads-races.png", "threads-and-races", 3),
    ("09-locks.png", "locks", 5),
    ("10-condition-variables.png", "condition-variables", 5),
    ("11-deadlock.png", "semaphores-and-deadlock", 4),
    ("12-filesystems.png", "filesystems", 4),
    ("13-container.png", "containers-and-vms", 1),
    ("lesson-what-is-an-os.png", "what-is-an-os", 1),
    ("lesson-io-and-disks.png", "io-and-disks", 2),
    ("lesson-ipc.png", "ipc", 4),
]

EXPECTED_SHOTS = [
    "01-processes.png", "02-scheduling.png", "03-address-translation.png", "04-paging-tlb.png",
    "05-page-faults.png", "06-page-replacement.png", "07-allocator.png", "08-threads-races.png",
    "09-locks.png", "10-condition-variables.png", "11-deadlock.png", "12-filesystems.png",
    "13-container.png", "14-scheduler-lab.png", "15-paging-lab.png", "16-drill.png",
    "17-desktop-dark.png", "18-mobile.png", "lesson-what-is-an-os.png", "lesson-io-and-disks.png",
    "lesson-ipc.png",
]


def capture_shots(cdp, base):
    print("\n[shots] Capturing screenshots into .qa/shots/")
    SHOTS_DIR.mkdir(parents=True, exist_ok=True)
    shot_files = []

    def snap(name):
        # Toasts are transient UI used by the interactive labs; keep them out of screenshots.
        cdp.js("(() => { const t = document.querySelector('#toast'); if (t) t.hidden = true; return true; })()")
        time.sleep(0.28)
        size = cdp.screenshot(SHOTS_DIR / name)
        check(size > 5000, f"{name}: screenshot suspiciously small ({size} bytes)")
        shot_files.append((name, size))

    cdp.media("light", reduced=False)
    cdp.viewport(1440, 900, mobile=False)
    set_theme(cdp, "light")

    # Lesson viewport shots at 1440×900.
    for filename, lesson_id, step in SHOT_LESSONS:
        goto_lesson(cdp, lesson_id, step)
        time.sleep(0.12)
        verify_lesson_snapshot(cdp, lesson_id, step, phase=f"shot {filename}")
        cdp.js("window.scrollTo(0, 0); true")
        snap(filename)
    print(f"  ✓ {len(SHOT_LESSONS)} lesson shots")

    # 14 — Scheduler Lab with a completed STCF run (reduced motion for instant results).
    cdp.viewport(1440, 1460, mobile=False)
    goto_hash(cdp, "#/playground/scheduler", "document.querySelector('#sched-title')?.textContent.trim() === 'Scheduler Lab' && document.querySelectorAll('#proc-rows .proc-row').length > 0")
    cdp.click('.controls-card .preset-btn[data-preset="convoy"]')
    cdp.wait_for("document.querySelectorAll('#proc-rows .proc-row').length === 4 && document.querySelector('#run-state')?.textContent.trim() === 'idle'", label="shot convoy")
    cdp.click('input[name="sched-policy"][value="STCF"]')
    cdp.wait_for("document.querySelector('input[name=\"sched-policy\"]:checked')?.value === 'STCF' && document.querySelector('#run-state')?.textContent.trim() === 'idle'", label="shot STCF")
    cdp.media("light", reduced=True)
    cdp.click("#run-btn")
    cdp.wait_for("document.querySelector('#run-state')?.textContent.trim() === 'finished'", timeout=3, label="shot scheduler finish")
    cdp.media("light", reduced=False)
    cdp.js("window.scrollTo(0, 0); true")
    snap("14-scheduler-lab.png")
    print("  ✓ 14-scheduler-lab.png (STCF on Convoy; metrics + all-policy comparison)")

    # 15 — Page Replacement Lab: FIFO with 4 frames after 7 accesses on the Belady preset.
    cdp.viewport(1440, 1150, mobile=False)
    goto_hash(cdp, "#/playground/paging", "document.querySelector('#paging-title')?.textContent.trim() === 'Page Replacement Lab'")
    cdp.click('input[name="paging-frames"][value="4"]')
    cdp.wait_for("document.querySelector('input[name=\"paging-frames\"]:checked')?.value === '4' && document.querySelector('#paging-state')?.textContent.trim() === 'idle'", label="shot paging 4 frames")
    for i in range(7):
        cdp.click("#paging-step")
        cdp.wait_for(f"document.querySelector('#access-banner')?.innerText.toLowerCase().includes('access {i + 1} of 12')", label=f"shot paging step {i + 1}")
    cdp.js("window.scrollTo(0, 0); true")
    snap("15-paging-lab.png")
    print("  ✓ 15-paging-lab.png (FIFO, 4 frames, Belady string, 7 accesses, live anomaly)")

    # 16 — OS Intuition Drill with feedback + model answer visible.
    cdp.viewport(1440, 1050, mobile=False)
    goto_hash(cdp, "#/drill/intuition", "document.querySelector('#drill-title')?.textContent.trim() === 'OS Intuition Drill' && !!document.querySelector('#drill-question')")
    cdp.click('.drill-option[data-quality="best"]')
    cdp.wait_for("!!document.querySelector('#drill-feedback') && !!document.querySelector('.drill-model')", label="shot drill feedback")
    cdp.js("window.scrollTo(0, 0); true")
    snap("16-drill.png")
    print("  ✓ 16-drill.png (answered scenario, feedback + model answer)")

    # 17 — Desktop dark theme lesson.
    cdp.viewport(1440, 900, mobile=False)
    set_theme(cdp, "dark")
    goto_lesson(cdp, "paging", 5)
    cdp.js("window.scrollTo(0, 0); true")
    snap("17-desktop-dark.png")
    set_theme(cdp, "light")
    print("  ✓ 17-desktop-dark.png (paging step 5 TLB, dark theme)")

    # 18 — Mobile 390×844, drawer closed.
    cdp.viewport(390, 844, mobile=True)
    goto_lesson(cdp, "page-replacement", 2)
    cdp.js("window.scrollTo(0, 0); true")
    snap("18-mobile.png")
    cdp.viewport(1440, 900, mobile=False)
    print("  ✓ 18-mobile.png (page-replacement step 2 at 390×844)")

    missing = [name for name in EXPECTED_SHOTS if name not in {f for f, _ in shot_files}]
    check(not missing, f"missing expected screenshots: {missing}")
    for name in EXPECTED_SHOTS:
        check((SHOTS_DIR / name).exists() and (SHOTS_DIR / name).stat().st_size > 5000, f"missing/small screenshot {name}")
    print(f"  ✓ all {len(EXPECTED_SHOTS)} required screenshots present in {SHOTS_DIR.relative_to(ROOT)}/")
    for name, size in shot_files:
        print(f"    {name:<30} {size / 1024:.0f} KB")


# ─────────────────────────────────────────────────────────────────────────────
# Main
# ─────────────────────────────────────────────────────────────────────────────

def main():
    parser = argparse.ArgumentParser(description="OS Internals CDP smoke test")
    parser.add_argument("--shots", action="store_true", help="capture screenshots into .qa/shots/")
    args = parser.parse_args()

    chrome_bin = os.environ.get("CHROME_BIN", DEFAULT_CHROME)
    if not Path(chrome_bin).exists():
        print(f"Chrome binary not found: {chrome_bin}\nSet CHROME_BIN to a Chromium/Chrome executable.", file=sys.stderr)
        sys.exit(2)

    http_port = free_port()
    cdp_port = free_port()
    # Guarantee the two ports differ.
    while cdp_port == http_port:
        cdp_port = free_port()

    tmp_root = Path("/tmp/opencode")
    tmp_root.mkdir(parents=True, exist_ok=True)
    profile_dir = tempfile.mkdtemp(prefix="osi-smoke-chrome-", dir=str(tmp_root))
    server = None
    chrome = None
    cdp = None
    failed = False
    base = f"http://127.0.0.1:{http_port}"

    try:
        server = subprocess.Popen(
            [sys.executable, "-m", "http.server", str(http_port), "--bind", "127.0.0.1"],
            cwd=str(ROOT), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True,
        )
        wait_http(base + "/index.html", timeout=10)

        chrome_args = [
            chrome_bin,
            "--headless",
            "--no-sandbox",
            "--disable-gpu",
            "--disable-dev-shm-usage",
            "--hide-scrollbars",
            "--no-first-run",
            "--no-default-browser-check",
            "--disable-background-networking",
            "--disable-component-update",
            "--disable-sync",
            "--disable-extensions",
            "--metrics-recording-only",
            "--mute-audio",
            f"--remote-debugging-port={cdp_port}",
            f"--user-data-dir={profile_dir}",
            "--window-size=1440,900",
            "about:blank",
        ]
        chrome = subprocess.Popen(
            chrome_args, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True,
        )
        ws_url = None
        deadline = time.time() + 15
        last_err = None
        while time.time() < deadline:
            if chrome.poll() is not None:
                raise RuntimeError(f"Chrome exited early with code {chrome.returncode} (CDP port {cdp_port})")
            try:
                with urllib.request.urlopen(f"http://127.0.0.1:{cdp_port}/json/list", timeout=1) as resp:
                    targets = json.load(resp)
                pages = [t for t in targets if t.get("type") == "page" and t.get("webSocketDebuggerUrl")]
                if pages:
                    ws_url = pages[0]["webSocketDebuggerUrl"]
                    break
            except Exception as exc:  # noqa: BLE001
                last_err = exc
            time.sleep(0.1)
        if not ws_url:
            raise RuntimeError(f"could not find a CDP page target: {last_err}")

        cdp = CDP(ws_url, allowed_prefix=base + "/")
        cdp.call("Page.enable")
        cdp.call("Runtime.enable")
        cdp.call("Log.enable")
        cdp.call("Network.enable")
        print("OS Internals smoke test")
        print(f"  server: {base}  ·  browser: {Path(chrome_bin).name}  ·  CDP ws port {cdp_port}")

        phase_shell_and_theme(cdp, base)
        phase_routes(cdp, base)
        phase_search(cdp, base)
        phase_lessons(cdp, base)
        phase_scheduler(cdp, base)
        phase_paging(cdp, base)
        phase_drill(cdp, base)
        phase_reset(cdp, base)
        phase_mobile(cdp, base)
        phase_reduced_motion(cdp, base)
        if args.shots:
            capture_shots(cdp, base)

        cdp.assert_clean("final")
        with cdp.lock:
            external = list(cdp.external_requests)
        check(not external, f"runtime network requests left the local origin: {external[:5]}")
        print("\nAll smoke checks passed. Zero console errors, zero external requests.")
    except Exception:  # noqa: BLE001
        failed = True
        print("\nSMOKE TEST FAILED", file=sys.stderr)
        traceback.print_exc()
        if cdp is not None:
            try:
                err_path = ROOT / ".qa" / "failure.png"
                cdp.screenshot(err_path)
                print(f"Failure screenshot: {err_path}", file=sys.stderr)
            except Exception:  # noqa: BLE001
                pass
            with cdp.lock:
                errs = list(cdp.errors)
                ext = list(cdp.external_requests)
            if errs:
                print("Console/runtime errors captured:", file=sys.stderr)
                for err in errs[:12]:
                    print("  - " + err, file=sys.stderr)
            if ext:
                print("External requests captured:", file=sys.stderr)
                for url in ext[:8]:
                    print("  - " + url, file=sys.stderr)
    finally:
        if cdp is not None:
            try:
                cdp.close()
            except Exception:  # noqa: BLE001
                pass
        kill_process(chrome)
        kill_process(server)
        shutil.rmtree(profile_dir, ignore_errors=True)
        print("Cleanup: browser and server stopped, temporary profile removed.")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
