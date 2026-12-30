"""Shared infrastructure for the /llm/ opaque-box E2E test suite.

Provides:
- Embedded QuietThreadingHTTPServer bound to 127.0.0.1:0 with Cache-Control: no-store
- Shared Chromium TestSession with isolated contexts, service_workers="block",
  clipboard permissions, and strict PageTelemetry (console/page/HTTP/CDN)
- Narrow /trending/ local-data 404 allowlist (scoped strictly to /trending/data/*.json)
- Exact RGB->HSL anti-purple guard (232° <= H <= 305°, S > 25%, alpha > 0.08)
  and WCAG 2.1 contrast calculation
- Non-vacuous Node calc-engine.js UMD bridge obeying the Golden Non-Vacuity Invariant
  (extractSemanticField NEVER receives expected values)
- Contract-scoped live browser LabInteractor for Calcs 1-9 + 4-Scenario ReAct Stepper
- Shared v2 readability & UX helpers (visible CJK counter, code-tabs, SVG lightbox,
  mobile-toc, deep-dives, chapter mastery, debounced section search + Track filter chips)
"""

from __future__ import annotations

import ast
import contextlib
import dataclasses
import functools
import http.server
import json
import math
import os
import re
import socketserver
import subprocess
import sys
import threading
import time
from pathlib import Path
from typing import Any, Callable, Iterator
from urllib.parse import urljoin, urlparse


REPO_ROOT = Path(__file__).resolve().parent.parent

CANONICAL_ROUTES: list[str] = [
    "overview",
    "f1", "f2", "f3",
    "a1", "a2", "a3", "a4", "a5", "a6", "a7", "a8",
    "b1", "b2", "b3", "b4", "b5", "b6", "b7", "b8",
    "c1", "c2", "c3", "c4", "c5", "c6", "c7", "c8",
    "labs",
    "references",
]  # 30 canonical routes (v3 L0->L3 curriculum)

FOUNDATION_CHAPTERS: tuple[str, ...] = ("f1", "f2", "f3")

CORE_CHAPTERS: list[str] = [
    "f1", "f2", "f3",
    "a1", "a2", "a3", "a4", "a5", "a6", "a7", "a8",
    "b1", "b2", "b3", "b4", "b5", "b6", "b7", "b8",
    "c1", "c2", "c3", "c4", "c5", "c6", "c7", "c8",
]  # 27 core chapters (3 + 8 + 8 + 8)

NEW_V2_CHAPTERS: tuple[str, ...] = ("a5", "a6", "b5", "b6", "c5", "c6")
NEW_V3_CHAPTERS: tuple[str, ...] = ("f1", "f2", "f3", "a7", "a8", "b7", "b8", "c7", "c8")

QUANT_MATH_CHAPTERS: set[str] = set(CORE_CHAPTERS)  # All 27 core chapters include .formula-card / .math-block

REQUIRED_LLM_JS_FILES: list[str] = [
    "data-registry.js",
    "content-overview.js",
    "content-foundations.js",
    "content-infra.js",
    "content-infra-2.js",
    "content-infra-3.js",
    "content-training.js",
    "content-training-2.js",
    "content-training-3.js",
    "content-agent.js",
    "content-agent-2.js",
    "content-agent-3.js",
    "calc-engine.js",
    "labs.js",
    "labs-v2.js",
    "labs-v3.js",
    "app.js",
]  # All 17 scripts in exact v3 <script defer> load order

REQUIRED_LAB_IDS: list[str] = [
    "lab-sampling",
    "lab-kv-trace",
    "calc-1",
    "calc-2",
    "calc-3",
    "calc-4",
    "calc-5",
    "calc-6",
    "calc-7",
    "calc-8",
    "calc-9",
    "react-stepper",
    "lab-rag",
]  # All 13 interactive labs (v3 L0->L3)

DEFAULT_HUB_LAB_ID: str = "lab-sampling"

# All 16 embedded chapter lab slots: (route, lab_id, optional data-mode)
CHAPTER_LAB_MOUNTS: list[tuple[str, str, str | None]] = [
    ("f1", "lab-sampling", None),
    ("f2", "lab-kv-trace", None),
    ("f3", "calc-1", "starter"),
    ("a1", "calc-1", "roofline"),
    ("a3", "calc-1", "kv"),
    ("a4", "calc-3", None),
    ("a4", "calc-7", None),
    ("a5", "calc-8", None),
    ("b1", "calc-4", None),
    ("b2", "calc-2", None),
    ("b4", "calc-5", None),
    ("b7", "calc-2", "peft"),
    ("c1", "react-stepper", None),
    ("c2", "calc-6", None),
    ("c6", "calc-9", None),
    ("c7", "lab-rag", None),
]


def lab_mount_selector(lab_id: str, mode: str | None = None) -> str:
    if mode:
        return f'.lab-mount[data-lab="{lab_id}"][data-mode="{mode}"], .lab-mount[data-lab="{lab_id}"]'
    return f'.lab-mount[data-lab="{lab_id}"]'


REQUIRED_GPU_PRESETS: list[str] = [
    "h100_sxm",
    "h200_sxm",
    "hgx_b200",
    "gb200_gpu",
    "gb300_gpu",
    "vera_rubin_gpu",
    "amd_mi455x",
    "tpu_v7_ironwood",
    "rtx_4090",
    "rtx_5090",
    "l40s",
    "a100_80g",
    "m4_max",
]

REQUIRED_MODEL_PRESETS: list[str] = [
    "llama3_70b",
    "deepseek_v3",
    "qwen3_next_80b",
    "kimi_k2",
    "kimi_linear_48b",
    "gemma3_27b",
    "qwen4_35b_a3b",
    "llama3_8b",
    "qwen25_7b",
    "qwen3_14b",
    "ling33_flash",
    "hy41_flash",
]

REQUIRED_CALC_FUNCTIONS: list[str] = [
    "calcRooflineAndMemory",
    "calcParallelism5D",
    "calcPDDisaggregation",
    "calcAttentionRoPEMoE",
    "calcReasoningRL",
    "calcMultiRewardGDPO",
    "calcAgentContextEconomics",
    "calcSpeculativeDecoding",
    "calcCollectiveComm",
    "calcAgentReliabilityAndEval",
    "calcSamplingDistribution",
    "calcPrefillDecodeTrace",
    "calcRagVsLongContext",
]

REQUIRED_REACT_SCENARIO_IDS: list[str] = [
    "basic-tool-call-101",
    "oom-kv-regression",
    "pr-prompt-injection",
    "mcp-rugpull-saga",
    "interleaved-cliff-compaction",
]

# Existing 22 shell IDs (preserved verbatim per PROJECT.md §5.2)
CONTRACTED_SHELL_IDS: list[str] = [
    "llm-header",
    "back-to-home",
    "mobile-nav-toggle",
    "search-trigger",
    "font-size-toggle",
    "focus-mode-toggle",
    "theme-toggle",
    "reading-progress-bar",
    "resume-banner",
    "left-sidebar",
    "chapter-nav",
    "main-content",
    "chapter-content",
    "chapter-pager",
    "prev-chapter-btn",
    "next-chapter-btn",
    "right-toc",
    "toc-list",
    "search-modal",
    "search-input",
    "search-results",
    "search-close",
]

# New v2 shell DOM IDs (present in llm/index.html or mounted at boot in /llm/)
CONTRACTED_V2_SHELL_IDS: list[str] = [
    "diagram-lightbox",
    "lightbox-stage",
    "lightbox-caption",
    "lightbox-close",
    "search-track-filters",
]

# New v2 dynamic chapter/TOC IDs rendered per chapter
CONTRACTED_V2_CHAPTER_DYNAMIC_IDS: list[str] = [
    "mobile-toc",
    "toggle-deep-dives",
    "back-to-top-btn",
]

CONTRACTED_SEARCH_TRACK_FILTERS: list[str] = [
    "all",
    "overview",
    "foundations",
    "infra",
    "training",
    "agent",
    "labs",
    "references",
    "glossary",
]

CONTRACTED_V2_COMPONENT_CLASSES: list[str] = [
    "chapter-tldr",
    "formula-card",
    "formula-header",
    "formula-tag",
    "formula-expr",
    "formula-legend",
    "formula-intuition",
    "compare-grid",
    "compare-col",
    "step-timeline",
    "step-item",
    "code-tabs",
    "code-tablist",
    "code-tab-panel",
    "runbook-box",
    "runbook-table",
    "optional-deep",
    "deep-derivation",
    "deep-runbook",
    "deep-spec",
    "cross-link",
    "mobile-toc",
    "toc-progress",
    "chapter-mastery-btn",
    "search-filter-chip",
]

CONTRACTED_V3_COMPONENT_CLASSES: list[str] = [
    "optional-primer",
    "primer-badge",
    "optional-primer-body",
    "tldr-prereq-link",
    "sidebar-route-panel",
    "sidebar-route-select",
    "sidebar-global-progress",
    "route-banner",
    "route-card-actions",
    "route-activate-btn",
    "glossary-result-item",
    "glossary-level-badge",
    "lab-tier-filters",
    "lab-tier-chip",
    "lab-guide-box",
    "lab-diff-badge",
]

V2_ANTI_PURPLE_SELECTORS: list[str] = [
    ".chapter-tldr",
    "#toggle-deep-dives",
    ".formula-card",
    ".formula-tag",
    ".compare-col",
    ".step-timeline",
    ".step-num",
    ".step-badge",
    ".code-tabs",
    ".code-tablist button",
    ".runbook-box",
    ".optional-deep",
    ".optional-primer",
    ".tldr-prereq-link",
    ".sidebar-route-panel",
    ".route-banner",
    ".route-activate-btn",
    ".glossary-level-badge",
    ".lab-tier-chip",
    ".lab-guide-box",
    ".lab-diff-badge",
    ".cross-link",
    ".mobile-toc",
    ".toc-progress",
    "#back-to-top-btn",
    ".chapter-mastery-btn",
    "#search-track-filters .search-filter-chip",
    "#diagram-lightbox",
    "#lightbox-close",
]

MIN_FOUNDATION_CHAPTER_CJK: int = 5000  # Track 0 concise L0->L1 onboarding chapters (16-18 min)
MIN_CORE_CHAPTER_CJK: int = 9000  # Track A/B/C hard floor
SUBNORMAL_MIN: float = 5e-324  # IEEE-754 float64 Number.MIN_VALUE

LOCAL_HOSTS: set[str | None] = {"127.0.0.1", "localhost", "::1", None}
ALLOWED_SCHEMES: set[str] = {"data", "blob", "about"}
ALLOWED_TRENDING_DATA_PATHS: tuple[str, ...] = (
    "/trending/data/all.json",
    "/trending/data/index.json",
)

INVALID_VALUE_RE = re.compile(
    r"\b(?:NaN|undefined|Infinity)(?:\b|(?=(?:[xmsKMBGT]|ms|px|GB|GiB|KiB|MiB|FLOPs)))|\[object Object\]"
)


# ---------------------------------------------------------------------------
# Data models & test registration
# ---------------------------------------------------------------------------

@dataclasses.dataclass(frozen=True)
class TestConfig:
    root_dir: Path
    base_url: str


@dataclasses.dataclass(frozen=True)
class TestCase:
    tier: int
    test_id: str
    description: str
    fn: Callable[["TestSession"], None]
    needs_browser: bool = True


@dataclasses.dataclass
class TestResult:
    tier: int
    test_id: str
    status: str  # "PASS" | "FAIL"
    duration_ms: float
    error: str | None = None


def make_test(
    tier: int,
    test_id: str,
    description: str,
    fn: Callable[["TestSession"], None],
    *,
    needs_browser: bool = True,
) -> TestCase:
    return TestCase(
        tier=tier,
        test_id=test_id,
        description=description,
        fn=fn,
        needs_browser=needs_browser,
    )


# ---------------------------------------------------------------------------
# Embedded HTTP Server (127.0.0.1:0, no-store, quiet broken-pipe handling)
# ---------------------------------------------------------------------------

class NoCacheStaticHandler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        ".js": "text/javascript; charset=utf-8",
        ".mjs": "text/javascript; charset=utf-8",
        ".css": "text/css; charset=utf-8",
        ".svg": "image/svg+xml",
        ".json": "application/json; charset=utf-8",
        ".webmanifest": "application/manifest+json",
    }

    def end_headers(self) -> None:
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
        return


class QuietThreadingHTTPServer(http.server.ThreadingHTTPServer):
    allow_reuse_address = True
    daemon_threads = True

    def handle_error(self, request: Any, client_address: Any) -> None:
        import sys

        exc_type, _, _ = sys.exc_info()
        if exc_type is not None and issubclass(
            exc_type, (BrokenPipeError, ConnectionResetError, TimeoutError)
        ):
            return
        super().handle_error(request, client_address)


@contextlib.contextmanager
def serve_directory(root_dir: Path) -> Iterator[str]:
    handler_cls = functools.partial(NoCacheStaticHandler, directory=str(root_dir))
    server = QuietThreadingHTTPServer(("127.0.0.1", 0), handler_cls)
    host, port = server.server_address[:2]
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        yield f"http://{host}:{port}"
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=3.0)


# ---------------------------------------------------------------------------
# URL & Page Telemetry (Strict zero-error / zero-CDN + narrow /trending/ allowlist)
# ---------------------------------------------------------------------------

def is_external_url(url: str) -> bool:
    if not url:
        return False
    parsed = urlparse(url)
    scheme = (parsed.scheme or "").lower()
    if scheme in ALLOWED_SCHEMES:
        return False
    if scheme not in {"http", "https", "ws", "wss"}:
        return False
    return parsed.hostname not in LOCAL_HOSTS


def is_allowed_trending_data_url(url: str) -> bool:
    if not url:
        return False
    parsed = urlparse(url)
    if parsed.hostname not in LOCAL_HOSTS:
        return False
    return parsed.path.endswith(ALLOWED_TRENDING_DATA_PATHS)


class PageTelemetry:
    def __init__(self, *, allow_missing_trending_data: bool = False) -> None:
        self.allow_missing_trending_data = allow_missing_trending_data
        self.console_errors: list[dict[str, Any]] = []
        self.page_errors: list[str] = []
        self.http_errors: list[dict[str, Any]] = []
        self.external_requests: list[str] = []
        self.request_failures: list[dict[str, Any]] = []
        self.requests: list[str] = []
        self.responses: list[dict[str, Any]] = []
        self._seen_external: set[str] = set()

    def reset(self) -> None:
        self.console_errors.clear()
        self.page_errors.clear()
        self.http_errors.clear()
        self.external_requests.clear()
        self.request_failures.clear()
        self.requests.clear()
        self.responses.clear()
        self._seen_external.clear()

    def record_external(self, url: str) -> None:
        if url not in self._seen_external:
            self._seen_external.add(url)
            self.external_requests.append(url)

    def attach(self, page: Any, context: Any = None) -> None:
        def on_console(msg: Any) -> None:
            if msg.type != "error":
                return
            loc = msg.location or {}
            loc_url = loc.get("url", "") if isinstance(loc, dict) else ""
            if self.allow_missing_trending_data and is_allowed_trending_data_url(loc_url):
                return
            self.console_errors.append(
                {
                    "text": msg.text,
                    "url": loc_url,
                }
            )

        def on_pageerror(err: Any) -> None:
            self.page_errors.append(str(err))

        def on_request(req: Any) -> None:
            url = req.url
            self.requests.append(url)
            if is_external_url(url):
                self.record_external(url)

        def on_response(resp: Any) -> None:
            url = resp.url
            status = resp.status
            self.responses.append({"url": url, "status": status})
            if status >= 400:
                if (
                    self.allow_missing_trending_data
                    and status == 404
                    and is_allowed_trending_data_url(url)
                ):
                    return
                self.http_errors.append({"url": url, "status": status})

        def on_requestfailed(req: Any) -> None:
            url = req.url
            failure = req.failure
            if is_external_url(url):
                self.record_external(url)
            self.request_failures.append({"url": url, "failure": str(failure)})

        page.on("console", on_console)
        page.on("pageerror", on_pageerror)
        page.on("request", on_request)
        page.on("response", on_response)
        page.on("requestfailed", on_requestfailed)

        if context is not None:
            def intercept_external(route: Any) -> None:
                req_url = route.request.url
                if is_external_url(req_url):
                    self.record_external(req_url)
                    route.abort("blockedbyclient")
                else:
                    route.continue_()

            context.route(is_external_url, intercept_external)

    def assert_clean(self, label: str = "") -> None:
        issues: list[str] = []
        if self.external_requests:
            issues.append(f"external_requests={self.external_requests}")
        if self.http_errors:
            issues.append(f"http_errors={self.http_errors}")
        if self.page_errors:
            issues.append(f"page_errors={self.page_errors}")
        if self.console_errors:
            issues.append(f"console_errors={self.console_errors}")
        if issues:
            prefix = f"[{label}] " if label else ""
            raise AssertionError(prefix + "Page telemetry not clean: " + "; ".join(issues))


def assert_clean_page(telemetry: PageTelemetry, label: str = "") -> None:
    telemetry.assert_clean(label=label)


CLIPBOARD_SPY_INIT_SCRIPT = r"""
(() => {
  window.__e2eClipboardWrites = [];
  try {
    const origClip = navigator.clipboard;
    const origWrite = origClip && typeof origClip.writeText === 'function'
      ? origClip.writeText.bind(origClip)
      : null;
    const wrapped = {
      writeText(text) {
        window.__e2eClipboardWrites.push(String(text));
        if (origWrite) {
          return origWrite(text).catch(() => undefined);
        }
        return Promise.resolve();
      },
      readText() {
        const last = window.__e2eClipboardWrites.length
          ? window.__e2eClipboardWrites[window.__e2eClipboardWrites.length - 1]
          : '';
        return Promise.resolve(last);
      }
    };
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      get() { return wrapped; }
    });
  } catch (e) {}
  try {
    const origExec = document.execCommand ? document.execCommand.bind(document) : null;
    if (origExec) {
      document.execCommand = function(cmd, showUI, val) {
        if (String(cmd).toLowerCase() === 'copy') {
          const sel = window.getSelection ? String(window.getSelection()) : '';
          if (sel) window.__e2eClipboardWrites.push(sel);
        }
        return origExec(cmd, showUI, val);
      };
    }
  } catch (e) {}
})();
"""


class TestSession:
    """Shared browser session for a single tier run."""

    def __init__(self, config: TestConfig, browser: Any = None) -> None:
        self.config = config
        self.browser = browser
        self._readonly_context: Any = None
        self._readonly_page: Any = None
        self._readonly_telemetry: PageTelemetry | None = None
        self._node_cache: dict[str, Any] = {}

    @property
    def base_url(self) -> str:
        return self.config.base_url

    @property
    def root_dir(self) -> Path:
        return self.config.root_dir

    def get_readonly_page(self) -> tuple[Any, PageTelemetry]:
        if self.browser is None:
            raise RuntimeError("Browser not initialized in TestSession")
        if self._readonly_page is None or self._readonly_page.is_closed():
            self._readonly_context = self.browser.new_context(
                viewport={"width": 1280, "height": 800},
                service_workers="block",
                permissions=["clipboard-read", "clipboard-write"],
            )
            self._readonly_page = self._readonly_context.new_page()
            self._readonly_telemetry = PageTelemetry()
            self._readonly_telemetry.attach(self._readonly_page, self._readonly_context)
        assert self._readonly_telemetry is not None
        self._readonly_telemetry.allow_missing_trending_data = False
        self._readonly_telemetry.reset()
        return self._readonly_page, self._readonly_telemetry

    @contextlib.contextmanager
    def isolated_page(
        self,
        *,
        viewport: dict[str, int] | None = None,
        color_scheme: str | None = None,
        reduced_motion: str | None = None,
        allow_missing_trending_data: bool = False,
        clipboard_spy: bool = False,
        init_script: str | None = None,
    ) -> Iterator[tuple[Any, PageTelemetry]]:
        if self.browser is None:
            raise RuntimeError("Browser not initialized in TestSession")
        ctx_kwargs: dict[str, Any] = {
            "viewport": viewport or {"width": 1280, "height": 800},
            "service_workers": "block",
            "permissions": ["clipboard-read", "clipboard-write"],
        }
        if color_scheme is not None:
            ctx_kwargs["color_scheme"] = color_scheme
        if reduced_motion is not None:
            ctx_kwargs["reduced_motion"] = reduced_motion
        context = self.browser.new_context(**ctx_kwargs)
        try:
            if clipboard_spy:
                context.add_init_script(CLIPBOARD_SPY_INIT_SCRIPT)
            if init_script:
                context.add_init_script(init_script)
            page = context.new_page()
            telemetry = PageTelemetry(
                allow_missing_trending_data=allow_missing_trending_data
            )
            telemetry.attach(page, context)
            yield page, telemetry
        finally:
            context.close()

    def close(self) -> None:
        if self._readonly_context is not None:
            try:
                self._readonly_context.close()
            except Exception:
                pass
            self._readonly_context = None
            self._readonly_page = None
            self._readonly_telemetry = None


# ---------------------------------------------------------------------------
# Navigation, DOM & Layout Helpers
# ---------------------------------------------------------------------------

def wait_for_route_settled(
    page: Any,
    expected_chapter: str | None = None,
    timeout: int = 6000,
) -> None:
    page.wait_for_function(
        """(expected) => {
            const article = document.querySelector('#chapter-content');
            if (!article || article.textContent.trim().length === 0) return false;
            const h1s = document.querySelectorAll('h1');
            if (h1s.length < 1) return false;
            if (expected) {
                const nav = document.querySelector(`a.nav-chapter[data-chapter="${expected}"]`);
                if (!nav) return false;
                const active = nav.classList.contains('active')
                    || nav.getAttribute('aria-current') === 'page'
                    || nav.getAttribute('aria-current') === 'true'
                    || nav.dataset.active === 'true';
                if (!active) return false;
            }
            return true;
        }""",
        arg=expected_chapter,
        timeout=timeout,
    )


def goto_llm(
    page: Any,
    base_url: str,
    route: str | None = "overview",
    *,
    expected_chapter: str | None = None,
    wait_settled: bool = True,
) -> None:
    if route is None:
        target = f"{base_url}/llm/"
    elif route == "#":
        target = f"{base_url}/llm/#"
    elif route.startswith("#"):
        target = f"{base_url}/llm/{route}"
    else:
        target = f"{base_url}/llm/#{route}"

    page.goto(target, wait_until="domcontentloaded")

    if wait_settled:
        exp = expected_chapter
        if exp is None and route in CANONICAL_ROUTES:
            exp = route
        wait_for_route_settled(page, expected_chapter=exp)


def get_active_nav_chapters(page: Any) -> list[str]:
    return page.evaluate(
        """() => Array.from(document.querySelectorAll('#chapter-nav a.nav-chapter'))
            .filter(el => el.classList.contains('active')
                || el.getAttribute('aria-current') === 'page'
                || el.getAttribute('aria-current') === 'true'
                || el.dataset.active === 'true')
            .map(el => el.dataset.chapter || '')
            .filter(Boolean)"""
    )


def assert_single_h1(page: Any, label: str = "") -> str:
    info = page.evaluate(
        """() => {
            const h1s = Array.from(document.querySelectorAll('h1'));
            return h1s.map(el => {
                const st = getComputedStyle(el);
                const r = el.getBoundingClientRect();
                return {
                    text: el.textContent.trim(),
                    visible: st.display !== 'none' && st.visibility !== 'hidden' && r.width > 0 && r.height > 0,
                };
            });
        }"""
    )
    prefix = f"[{label}] " if label else ""
    if len(info) != 1:
        raise AssertionError(f"{prefix}Expected exactly 1 <h1>, found {len(info)}: {info}")
    if not info[0]["visible"] or not info[0]["text"]:
        raise AssertionError(f"{prefix}Single <h1> must be visible and non-empty: {info[0]}")
    return str(info[0]["text"])


def check_no_horizontal_overflow(page: Any, label: str = "") -> tuple[int, int]:
    metrics = page.evaluate(
        """() => {
            const doc = document.documentElement;
            const body = document.body;
            const main = document.getElementById('main-content');
            const art = document.getElementById('chapter-content');
            const measure = (el) => {
                if (!el) return null;
                const st = getComputedStyle(el);
                if (st.display === 'none' || st.visibility === 'hidden') return null;
                return { scrollWidth: el.scrollWidth, clientWidth: el.clientWidth };
            };
            return {
                doc: { scrollWidth: doc.scrollWidth, clientWidth: doc.clientWidth },
                body: body ? { scrollWidth: body.scrollWidth, clientWidth: body.clientWidth } : null,
                main: measure(main),
                art: measure(art),
                innerWidth: window.innerWidth,
            };
        }"""
    )
    doc_sw = int(metrics["doc"]["scrollWidth"])
    doc_cw = int(metrics["doc"]["clientWidth"])
    overflows: list[str] = []
    if doc_sw > doc_cw + 1:
        overflows.append(f"doc(scrollWidth={doc_sw} > clientWidth={doc_cw})")
    body = metrics.get("body")
    if body is not None:
        b_sw = int(body["scrollWidth"])
        if b_sw > doc_cw + 1:
            overflows.append(f"body(scrollWidth={b_sw} > clientWidth={doc_cw})")
    for name, key in (("#main-content", "main"), ("#chapter-content", "art")):
        m = metrics.get(key)
        if m is not None and int(m["clientWidth"]) > 0:
            m_sw = int(m["scrollWidth"])
            m_cw = int(m["clientWidth"])
            if m_sw > m_cw + 1:
                overflows.append(f"{name}(scrollWidth={m_sw} > clientWidth={m_cw})")
    if overflows:
        prefix = f"[{label}] " if label else ""
        raise AssertionError(
            f"{prefix}Horizontal overflow detected: {', '.join(overflows)} "
            f"(innerWidth={metrics['innerWidth']})"
        )
    return doc_sw, doc_cw


def check_root_mobile_header_fit(page: Any, viewport_width: int, label: str = "") -> dict[str, Any]:
    """Explorer 3 empirical refinement: on root `/` at 375/380px, assert header/nav fit
    without false-failing on pre-existing blog.json `.nowrap` item outside the header."""
    info = page.evaluate(
        """(vw) => {
            const header = document.querySelector('.site-header') || document.querySelector('header');
            const inner = document.querySelector('.header-inner') || header;
            const brand = document.querySelector('.brand');
            const actions = document.querySelector('.header-actions');
            const navLlm = document.querySelector('#nav-llm-guide');
            const rectOf = (el) => {
                if (!el) return null;
                const r = el.getBoundingClientRect();
                const st = getComputedStyle(el);
                return {
                    left: r.left, right: r.right, top: r.top, bottom: r.bottom,
                    width: r.width, height: r.height,
                    scrollWidth: el.scrollWidth, clientWidth: el.clientWidth,
                    display: st.display, visibility: st.visibility,
                };
            };
            const span = navLlm ? navLlm.querySelector('span') : null;
            return {
                header: rectOf(header),
                inner: rectOf(inner),
                brand: rectOf(brand),
                actions: rectOf(actions),
                navLlm: rectOf(navLlm),
                navLlmSpanDisplay: span ? getComputedStyle(span).display : null,
            };
        }""",
        viewport_width,
    )
    prefix = f"[{label}] " if label else ""
    assert info["header"] is not None, f"{prefix}Missing root header element"
    assert info["navLlm"] is not None, f"{prefix}Missing #nav-llm-guide on root /"
    hdr = info["header"]
    inner = info["inner"]
    nav = info["navLlm"]
    assert hdr["scrollWidth"] <= hdr["clientWidth"] + 1, (
        f"{prefix}.site-header overflow: {hdr['scrollWidth']} > {hdr['clientWidth']}"
    )
    assert inner["scrollWidth"] <= inner["clientWidth"] + 1, (
        f"{prefix}.header-inner overflow: {inner['scrollWidth']} > {inner['clientWidth']}"
    )
    assert nav["width"] > 0 and nav["height"] > 0 and nav["display"] != "none", (
        f"{prefix}#nav-llm-guide not visible: {nav}"
    )
    assert nav["left"] >= -1 and nav["right"] <= viewport_width + 1, (
        f"{prefix}#nav-llm-guide clipped outside [0, {viewport_width}]: {nav}"
    )
    if info["brand"] and info["actions"]:
        b = info["brand"]
        a = info["actions"]
        assert a["left"] >= b["right"] - 1, (
            f"{prefix}.header-actions overlaps .brand: brand.right={b['right']}, actions.left={a['left']}"
        )
        assert a["right"] <= viewport_width + 1, (
            f"{prefix}.header-actions exceeds viewport {viewport_width}: right={a['right']}"
        )
    if viewport_width <= 640:
        assert nav["width"] <= 44, (
            f"{prefix}#nav-llm-guide expected compact icon collapse at <=640px, got width={nav['width']}"
        )
        if info["navLlmSpanDisplay"] is not None:
            assert info["navLlmSpanDisplay"] == "none", (
                f"{prefix}#nav-llm-guide span should collapse to display:none at <=640px, "
                f"got {info['navLlmSpanDisplay']}"
            )
    return info


# ---------------------------------------------------------------------------
# Color parsing, RGB -> HSL anti-purple guard (232°-305°), WCAG 2.1 contrast
# ---------------------------------------------------------------------------

def parse_css_color(color_str: str | None) -> tuple[int, int, int, float] | None:
    if not color_str:
        return None
    s = color_str.strip().lower()
    if s in {"transparent", "none", "inherit", "initial", "unset"}:
        return (0, 0, 0, 0.0)

    # Hex
    if s.startswith("#"):
        h = s[1:]
        if len(h) == 3:
            r, g, b = (int(c * 2, 16) for c in h)
            return (r, g, b, 1.0)
        if len(h) == 4:
            r, g, b, a = (int(c * 2, 16) for c in h)
            return (r, g, b, a / 255.0)
        if len(h) == 6:
            return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), 1.0)
        if len(h) == 8:
            return (
                int(h[0:2], 16),
                int(h[2:4], 16),
                int(h[4:6], 16),
                int(h[6:8], 16) / 255.0,
            )
        return None

    # color(srgb r g b [/ a])
    m = re.match(
        r"^color\(\s*srgb\s+([0-9.eE+-]+)\s+([0-9.eE+-]+)\s+([0-9.eE+-]+)(?:\s*/\s*([0-9.eE+-]+%?))?\s*\)$",
        s,
    )
    if m:
        r = max(0, min(255, round(float(m.group(1)) * 255)))
        g = max(0, min(255, round(float(m.group(2)) * 255)))
        b = max(0, min(255, round(float(m.group(3)) * 255)))
        a_raw = m.group(4)
        a = 1.0
        if a_raw is not None:
            a = float(a_raw[:-1]) / 100.0 if a_raw.endswith("%") else float(a_raw)
        return (r, g, b, max(0.0, min(1.0, a)))

    # rgb(...) / rgba(...) comma or space syntax
    m = re.match(r"^rgba?\((.+)\)$", s)
    if m:
        inner = m.group(1).strip()
        if "/" in inner:
            rgb_part, a_part = inner.split("/", 1)
            parts = [p for p in re.split(r"[\s,]+", rgb_part.strip()) if p]
            a_str = a_part.strip()
            a = float(a_str[:-1]) / 100.0 if a_str.endswith("%") else float(a_str)
        else:
            parts = [p for p in re.split(r"[\s,]+", inner) if p]
            a = 1.0
            if len(parts) == 4:
                a_str = parts[3]
                a = float(a_str[:-1]) / 100.0 if a_str.endswith("%") else float(a_str)
        if len(parts) >= 3:
            def _ch(tok: str) -> int:
                if tok.endswith("%"):
                    return max(0, min(255, round(float(tok[:-1]) * 2.55)))
                return max(0, min(255, round(float(tok))))
            return (_ch(parts[0]), _ch(parts[1]), _ch(parts[2]), max(0.0, min(1.0, a)))

    return None


def rgb_to_hsl(r: int, g: int, b: int) -> tuple[float, float, float]:
    rf, gf, bf = r / 255.0, g / 255.0, b / 255.0
    cmax = max(rf, gf, bf)
    cmin = min(rf, gf, bf)
    delta = cmax - cmin
    l_val = (cmax + cmin) / 2.0
    if delta == 0.0:
        h_val = 0.0
        s_val = 0.0
    else:
        s_val = delta / (1.0 - abs(2.0 * l_val - 1.0))
        if cmax == rf:
            h_val = 60.0 * (((gf - bf) / delta) % 6.0)
        elif cmax == gf:
            h_val = 60.0 * (((bf - rf) / delta) + 2.0)
        else:
            h_val = 60.0 * (((rf - gf) / delta) + 4.0)
        h_val = (h_val + 360.0) % 360.0
    return (h_val, s_val * 100.0, l_val * 100.0)


def is_forbidden_purple_indigo(r: int, g: int, b: int, a: float = 1.0) -> bool:
    """Flag purple/violet/indigo cliché on dark canvas: 232° <= H <= 305°, S > 25%, alpha > 0.08."""
    if a <= 0.08:
        return False
    h, s, _l = rgb_to_hsl(r, g, b)
    return (232.0 <= h <= 305.0) and (s > 25.0)


def composite_over(
    fg_rgba: tuple[int, int, int, float],
    bg_rgb: tuple[int, int, int],
) -> tuple[int, int, int]:
    fr, fg, fb, fa = fg_rgba
    br, bg, bb = bg_rgb
    r = round(fr * fa + br * (1.0 - fa))
    g = round(fg * fa + bg * (1.0 - fa))
    b = round(fb * fa + bb * (1.0 - fa))
    return (max(0, min(255, r)), max(0, min(255, g)), max(0, min(255, b)))


def composite_bg_layers(
    layers_inner_to_outer: list[str],
    canvas_rgb: tuple[int, int, int] = (255, 255, 255),
) -> tuple[int, int, int]:
    """Composite ordered inner-to-outer CSS backgroundColor layers bottom-up over canvas_rgb."""
    rgb = canvas_rgb
    for raw in reversed(layers_inner_to_outer):
        parsed = parse_css_color(raw)
        if parsed is not None:
            rgb = composite_over(parsed, rgb)
    return rgb


def relative_luminance(r: int, g: int, b: int) -> float:
    def _lin(c: int) -> float:
        x = c / 255.0
        return x / 12.92 if x <= 0.03928 else ((x + 0.055) / 1.055) ** 2.4
    return 0.2126 * _lin(r) + 0.7152 * _lin(g) + 0.0722 * _lin(b)


def contrast_ratio(rgb1: tuple[int, int, int], rgb2: tuple[int, int, int]) -> float:
    y1 = relative_luminance(*rgb1)
    y2 = relative_luminance(*rgb2)
    hi, lo = max(y1, y2), min(y1, y2)
    return (hi + 0.05) / (lo + 0.05)


def get_body_luminance(page: Any) -> float:
    layers = page.evaluate(
        """() => {
            const out = [];
            for (const el of [document.body, document.documentElement]) {
                if (!el) continue;
                const bg = getComputedStyle(el).backgroundColor;
                if (bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent') out.push(bg);
            }
            return out;
        }"""
    )
    if not layers:
        return relative_luminance(255, 255, 255)
    rgb = composite_bg_layers(layers, (255, 255, 255))
    return relative_luminance(*rgb)


def wait_for_trending_settled(page: Any, timeout: int = 5000) -> None:
    """Wait deterministically for /trending/ to finish its data fetch (404 notice or rendered items)
    without relying on Chromium's flaky `networkidle` wait on 404 fetches."""
    page.wait_for_load_state("load", timeout=timeout)
    page.wait_for_function(
        """() => {
            const n = document.querySelector('#notice');
            if (n && !n.hidden && (n.textContent || '').trim().length > 0) return true;
            return document.querySelectorAll('.item, .card, tbody tr, li').length > 0;
        }""",
        timeout=timeout,
    )


def set_theme_mode(page: Any, target: str) -> None:
    """Switch /llm/ theme via real #theme-toggle click until computed body luminance settles."""
    assert target in {"dark", "light"}
    lum = get_body_luminance(page)
    is_dark = lum < 0.25
    if (target == "dark" and not is_dark) or (target == "light" and is_dark):
        page.locator("#theme-toggle").click()
        page.wait_for_function(
            """(wantDark) => {
                const bg = getComputedStyle(document.body).backgroundColor || '';
                const m = bg.match(/rgba?\\(\\s*(\\d+(?:\\.\\d+)?)[,\\s]+(\\d+(?:\\.\\d+)?)[,\\s]+(\\d+(?:\\.\\d+)?)/i);
                if (!m) return false;
                const lin = (c) => {
                    const x = parseFloat(c) / 255;
                    return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
                };
                const y = 0.2126 * lin(m[1]) + 0.7152 * lin(m[2]) + 0.0722 * lin(m[3]);
                return wantDark ? y < 0.20 : y > 0.65;
            }""",
            arg=(target == "dark"),
            timeout=3000,
        )
    new_lum = get_body_luminance(page)
    if target == "dark":
        assert new_lum < 0.20, f"Expected dark body luminance < 0.20 after toggle, got {new_lum:.3f}"
    else:
        assert new_lum > 0.65, f"Expected light body luminance > 0.65 after toggle, got {new_lum:.3f}"


def check_elements_no_purple(page: Any, selectors: list[str], label: str = "") -> list[str]:
    """Audit computed color/backgroundColor/all 4 border colors of matched visible elements for forbidden purple/indigo."""
    samples = page.evaluate(
        """(sels) => {
            const out = [];
            for (const sel of sels) {
                const els = Array.from(document.querySelectorAll(sel));
                let seen = 0;
                for (const el of els) {
                    if (seen >= 200) break;
                    const r = el.getBoundingClientRect();
                    const st = getComputedStyle(el);
                    if (st.display === 'none' || st.visibility === 'hidden') continue;
                    if (r.width === 0 && r.height === 0 && sel !== '#reading-progress-bar') continue;
                    seen += 1;
                    out.push({
                        sel,
                        tag: el.tagName.toLowerCase(),
                        id: el.id || '',
                        cls: (el.className && typeof el.className === 'string') ? el.className : '',
                        color: st.color,
                        backgroundColor: st.backgroundColor,
                        borderTopColor: st.borderTopColor,
                        borderRightColor: st.borderRightColor,
                        borderBottomColor: st.borderBottomColor,
                        borderLeftColor: st.borderLeftColor,
                    });
                }
            }
            return out;
        }""",
        selectors,
    )
    violations: list[str] = []
    for item in samples:
        for prop in (
            "color",
            "backgroundColor",
            "borderTopColor",
            "borderRightColor",
            "borderBottomColor",
            "borderLeftColor",
        ):
            raw = item.get(prop)
            parsed = parse_css_color(raw)
            if parsed is None:
                continue
            r, g, b, a = parsed
            if is_forbidden_purple_indigo(r, g, b, a):
                h, s, l_val = rgb_to_hsl(r, g, b)
                violations.append(
                    f"{item['sel']} ({item['tag']}#{item['id']}.{item['cls']}) {prop}={raw} "
                    f"HSL=({h:.1f}°, {s:.1f}%, {l_val:.1f}%)"
                )
    if violations:
        prefix = f"[{label}] " if label else ""
        raise AssertionError(prefix + "Forbidden purple/indigo detected in dark mode: " + "; ".join(violations[:8]))
    return violations


# ---------------------------------------------------------------------------
# Math Tolerance & Non-Vacuous Node calc-engine.js Bridge
# ---------------------------------------------------------------------------

def assert_rel_close(
    actual: float,
    expected: float,
    *,
    rel_tol: float = 0.005,
    abs_tol: float = 1e-6,
    label: str = "",
) -> None:
    if not isinstance(actual, (int, float)) or not math.isfinite(actual):
        raise AssertionError(f"[{label}] Non-finite numeric value: {actual!r}")
    bound = max(abs(expected) * rel_tol, abs_tol)
    if abs(actual - expected) > bound:
        pct = (abs(actual - expected) / abs(expected) * 100.0) if expected != 0 else float("inf")
        raise AssertionError(
            f"[{label}] Value {actual} outside ±{rel_tol*100:.2f}% of expected {expected} "
            f"(diff={abs(actual - expected):.6g}, {pct:.3f}%)"
        )


def normalize_percent(val: float, expected_pct: float) -> float:
    """Explicit percent-vs-fraction normalization ONLY for percentage fields."""
    if not isinstance(val, (int, float)) or not math.isfinite(val):
        raise AssertionError(f"Non-finite percentage value: {val!r}")
    if expected_pct > 1.0 and 0.0 <= val <= 1.0:
        return val * 100.0
    return float(val)


def normalize_bytes_from_path(path: str, val: float) -> float:
    """Normalize byte-scaled metrics strictly by unit tokens in the matched leaf key."""
    if not isinstance(val, (int, float)) or not math.isfinite(val):
        raise AssertionError(f"Non-finite byte value at {path}: {val!r}")
    leaf = path.split(".")[-1] if path else ""
    leaf_toks = set(_tokenize_path(leaf))
    if "gib" in leaf_toks:
        return float(val) * (1024 ** 3)
    if "gb" in leaf_toks:
        return float(val) * 1e9
    if "mib" in leaf_toks:
        return float(val) * (1024 ** 2)
    if "mb" in leaf_toks:
        return float(val) * 1e6
    if "kib" in leaf_toks:
        return float(val) * 1024
    if "kb" in leaf_toks:
        return float(val) * 1e3
    return float(val)


def normalize_us_from_path(path: str, val: float) -> float:
    """Normalize latency metrics to microseconds strictly by leaf key unit tokens."""
    if not isinstance(val, (int, float)) or not math.isfinite(val):
        raise AssertionError(f"Non-finite latency value at {path}: {val!r}")
    leaf = path.split(".")[-1] if path else ""
    leaf_toks = set(_tokenize_path(leaf))
    if "ms" in leaf_toks or "millis" in leaf_toks or "milliseconds" in leaf_toks:
        return float(val) * 1000.0
    if "ns" in leaf_toks or "nanos" in leaf_toks or "nanoseconds" in leaf_toks:
        return float(val) * 1e-3
    if "us" in leaf_toks or "micros" in leaf_toks or "microseconds" in leaf_toks:
        return float(val)
    if "s" in leaf_toks or "sec" in leaf_toks or "secs" in leaf_toks or "seconds" in leaf_toks:
        return float(val) * 1e6
    return float(val)


def normalize_ms_from_path(path: str, val: float) -> float:
    """Normalize latency metrics to milliseconds strictly by leaf key unit tokens (unitless defaults to ms)."""
    if not isinstance(val, (int, float)) or not math.isfinite(val):
        raise AssertionError(f"Non-finite latency value at {path}: {val!r}")
    leaf = path.split(".")[-1] if path else ""
    leaf_toks = set(_tokenize_path(leaf))
    if "us" in leaf_toks or "micros" in leaf_toks or "microseconds" in leaf_toks:
        return float(val) / 1000.0
    if "ns" in leaf_toks or "nanos" in leaf_toks or "nanoseconds" in leaf_toks:
        return float(val) / 1e6
    if "s" in leaf_toks or "sec" in leaf_toks or "secs" in leaf_toks or "seconds" in leaf_toks:
        return float(val) * 1000.0
    return float(val)


def normalize_mb_from_path(path: str, val: float) -> float:
    """Normalize message/crossover size metrics to decimal MB strictly by leaf key unit tokens."""
    if not isinstance(val, (int, float)) or not math.isfinite(val):
        raise AssertionError(f"Non-finite size value at {path}: {val!r}")
    leaf = path.split(".")[-1] if path else ""
    leaf_toks = set(_tokenize_path(leaf))
    if "gib" in leaf_toks:
        return float(val) * (1024 ** 3) / 1e6
    if "gb" in leaf_toks:
        return float(val) * 1000.0
    if "mib" in leaf_toks:
        return float(val) * (1024 ** 2) / 1e6
    if "mb" in leaf_toks:
        return float(val)
    if "kib" in leaf_toks:
        return float(val) * 1024.0 / 1e6
    if "kb" in leaf_toks:
        return float(val) / 1000.0
    if "bytes" in leaf_toks or "byte" in leaf_toks:
        return float(val) / 1e6
    return float(val)


def normalize_pct_from_path(path: str, val: float) -> float:
    """Normalize percentage/probability metrics to [0, 100] scale strictly via key path tokens
    (`pct`/`percent`) or `[0, 1]` fraction convention, NEVER receiving `expected`."""
    if not isinstance(val, (int, float)) or not math.isfinite(val):
        raise AssertionError(f"Non-finite percentage value at {path}: {val!r}")
    leaf = path.split(".")[-1] if path else ""
    leaf_toks = set(_tokenize_path(leaf))
    if "pct" in leaf_toks or "percent" in leaf_toks or "percentage" in leaf_toks:
        return float(val)
    if 0.0 <= float(val) <= 1.0:
        return float(val) * 100.0
    return float(val)


def _tokenize_path(path: str) -> list[str]:
    parts = re.split(r"[.\-_\[\]/]+", path)
    tokens: list[str] = []
    for p in parts:
        if not p:
            continue
        # Keep binary byte units (KiB/MiB/GiB/TiB) as single tokens before camelCase splitting
        sub = re.sub(r"(KiB|MiB|GiB|TiB)(?=$|[A-Z0-9])", lambda m: f" {m.group(1).lower()} ", p)
        # Split camelCase: kvBytesPerTok -> kv, Bytes, Per, Tok
        sub = re.sub(r"([a-z0-9])([A-Z])", r"\1 \2", sub)
        sub = re.sub(r"([A-Z]+)([A-Z][a-z])", r"\1 \2", sub)
        for tok in sub.split():
            tokens.append(tok.lower())
    return tokens


_NODE_HARNESS_JS = r"""
const fs = require('fs');
const path = require('path');

const enginePath = process.env.CALC_ENGINE_PATH;
if (!enginePath || !fs.existsSync(enginePath)) {
  console.log(JSON.stringify({ ok: false, error: `calc-engine.js not found at ${enginePath}` }));
  process.exit(0);
}

let CalcEngine;
try {
  CalcEngine = require(path.resolve(enginePath));
} catch (err) {
  console.log(JSON.stringify({ ok: false, error: `require() failed: ${err && err.stack ? err.stack : String(err)}` }));
  process.exit(0);
}

const payload = JSON.parse(fs.readFileSync(0, 'utf8') || '{}');

function tokenizePath(p) {
  return String(p)
    .split(/[.\-_\[\]\/]+/)
    .filter(Boolean)
    .flatMap(seg => seg
      .replace(/(KiB|MiB|GiB|TiB)(?=$|[A-Z0-9])/g, (_, u) => ` ${u.toLowerCase()} `)
      .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
      .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
      .split(/\s+/)
      .filter(Boolean)
      .map(t => t.toLowerCase()));
}

function byteScaleFromPath(p) {
  const leaf = String(p).split('.').pop() || '';
  const leafToks = new Set(tokenizePath(leaf));
  if (leafToks.has('gib')) return 1024 ** 3;
  if (leafToks.has('gb')) return 1e9;
  if (leafToks.has('mib')) return 1024 ** 2;
  if (leafToks.has('mb')) return 1e6;
  if (leafToks.has('kib')) return 1024;
  if (leafToks.has('kb')) return 1e3;
  if (leafToks.has('bytes') || leafToks.has('byte')) return 1;
  return null;
}

function timeScaleUsFromPath(p) {
  const leaf = String(p).split('.').pop() || '';
  const leafToks = new Set(tokenizePath(leaf));
  if (leafToks.has('us') || leafToks.has('micros') || leafToks.has('microseconds')) return 1;
  if (leafToks.has('ms') || leafToks.has('millis') || leafToks.has('milliseconds')) return 1000;
  if (leafToks.has('ns') || leafToks.has('nanos') || leafToks.has('nanoseconds')) return 1e-3;
  if (leafToks.has('s') || leafToks.has('sec') || leafToks.has('secs') || leafToks.has('seconds')) return 1e6;
  return null;
}

function isPctLeafPath(p) {
  const leaf = String(p).split('.').pop() || '';
  const leafToks = new Set(tokenizePath(leaf));
  return leafToks.has('pct') || leafToks.has('percent') || leafToks.has('percentage');
}

function matchesType(v, expectedType) {
  if (expectedType === 'number') return typeof v === 'number' && Number.isFinite(v);
  if (expectedType === 'number|null') {
    return v === null || (typeof v === 'number' && Number.isFinite(v));
  }
  if (expectedType === 'number[]') {
    return Array.isArray(v) && v.length > 0 && v.every(x => typeof x === 'number' && Number.isFinite(x));
  }
  if (expectedType === 'boolean') return typeof v === 'boolean';
  if (expectedType === 'string') return typeof v === 'string';
  if (expectedType === 'array') return Array.isArray(v);
  if (expectedType === 'object') return v !== null && typeof v === 'object' && !Array.isArray(v);
  return v !== undefined && v !== null;
}

function resolveDotPath(obj, dotPath) {
  if (!obj || typeof obj !== 'object') return { found: false };
  const norm = s => String(s).replace(/_/g, '').toLowerCase();
  const segs = dotPath.split('.');
  let cur = obj;
  const resolvedSegs = [];
  for (const seg of segs) {
    if (cur === null || typeof cur !== 'object') return { found: false };
    if (Object.prototype.hasOwnProperty.call(cur, seg)) {
      cur = cur[seg];
      resolvedSegs.push(seg);
    } else {
      const target = norm(seg);
      const matchKey = Object.keys(cur).find(k => norm(k) === target);
      if (matchKey !== undefined) {
        cur = cur[matchKey];
        resolvedSegs.push(matchKey);
      } else {
        return { found: false };
      }
    }
  }
  return { found: true, value: cur, path: resolvedSegs.join('.') };
}

function collectLeaves(obj, maxDepth, expectedType, prefix = '', depth = 0, out = []) {
  if (depth > maxDepth || obj === null || obj === undefined) return out;
  if (Array.isArray(obj)) {
    if (expectedType === 'array' || expectedType === 'number[]') {
      out.push({ path: prefix, value: obj });
    }
    if (obj.length <= 32 && expectedType !== 'number[]' && expectedType !== 'array') {
      for (let i = 0; i < obj.length; i++) {
        collectLeaves(obj[i], maxDepth, expectedType, prefix ? `${prefix}[${i}]` : `[${i}]`, depth + 1, out);
      }
    }
    return out;
  }
  if (typeof obj === 'object') {
    if (expectedType === 'object' && prefix) {
      out.push({ path: prefix, value: obj });
    }
    for (const [k, v] of Object.entries(obj)) {
      const next = prefix ? `${prefix}.${k}` : k;
      if (v !== null && typeof v === 'object' && !Array.isArray(v)) {
        collectLeaves(v, maxDepth, expectedType, next, depth + 1, out);
      } else if (Array.isArray(v)) {
        collectLeaves(v, maxDepth, expectedType, next, depth + 1, out);
      } else {
        out.push({ path: next, value: v });
      }
    }
    return out;
  }
  if (prefix) out.push({ path: prefix, value: obj });
  return out;
}

// GOLDEN NON-VACUITY INVARIANT:
// extractSemanticField NEVER accepts `expected` as an argument!
function extractSemanticField(rootObj, descriptor) {
  if ('expected' in descriptor) {
    throw new Error('Integrity violation: extractSemanticField MUST NOT receive expected');
  }
  const expectedType = descriptor.expectedType || 'number';
  const maxDepth = descriptor.maxDepth || 4;
  const exactPaths = descriptor.exactPaths || [];

  // Tier 1: Ordered exact path lookup
  for (const p of exactPaths) {
    const res = resolveDotPath(rootObj, p);
    if (res.found && matchesType(res.value, expectedType)) {
      return { path: res.path || p, value: res.value };
    }
  }

  // Optional array-of-objects mapping for structured rollout/spectrum arrays (strictly by key name & structural index)
  if ((expectedType === 'number[]' || expectedType === 'number') && descriptor.arrayObjectPaths) {
    for (const spec of descriptor.arrayObjectPaths) {
      const arrRes = resolveDotPath(rootObj, spec.arrayPath);
      if (arrRes.found && Array.isArray(arrRes.value) && arrRes.value.length > 0) {
        for (const fieldKey of spec.itemFields) {
          const vals = arrRes.value.map(item => {
            if (!item || typeof item !== 'object') return undefined;
            const r = resolveDotPath(item, fieldKey);
            return r.found ? r.value : undefined;
          });
          if (vals.every(v => typeof v === 'number' && Number.isFinite(v))) {
            if (expectedType === 'number[]') {
              return { path: `${spec.arrayPath}[*].${fieldKey}`, value: vals };
            }
            if (expectedType === 'number' && typeof spec.selectIndex === 'number') {
              const idx = spec.selectIndex < 0 ? vals.length + spec.selectIndex : spec.selectIndex;
              if (idx >= 0 && idx < vals.length) {
                return { path: `${spec.arrayPath}[${idx}].${fieldKey}`, value: vals[idx] };
              }
            }
          }
        }
      }
    }
  }

  // Tier 2: Scoped semantic token match
  const groups = descriptor.requiredTokenGroups || [];
  const forbidden = new Set((descriptor.forbiddenTokens || []).map(t => t.toLowerCase()));
  const leaves = collectLeaves(rootObj, maxDepth, expectedType);

  const matches = [];
  for (const leaf of leaves) {
    if (!matchesType(leaf.value, expectedType)) continue;
    const toks = tokenizePath(leaf.path);
    const tokSet = new Set(toks);
    let hasForbidden = false;
    for (const f of forbidden) {
      if (tokSet.has(f)) { hasForbidden = true; break; }
    }
    if (hasForbidden) continue;
    const matchedGroup = groups.some(grp => grp.every(t => tokSet.has(t.toLowerCase())));
    if (matchedGroup) {
      matches.push(leaf);
    }
  }

  if (matches.length === 0) {
    const avail = leaves.slice(0, 40).map(l => `${l.path}=${typeof l.value}`).join(', ');
    const err = new Error(`MissingFieldError(${descriptor.name}): no match. Available: ${avail}`);
    err.code = 'MissingFieldError';
    throw err;
  }
  if (matches.length === 1) {
    return matches[0];
  }

  // Multiple matches: allow ONLY if all null (for number|null) OR all numeric agreeing within 0.1%
  // (or agreeing within 0.1% after byte-unit or time_us normalization)
  if (expectedType === 'number|null' && matches.every(m => m.value === null)) {
    matches.sort((a, b) => a.path.length - b.path.length);
    return matches[0];
  }
  if (
    expectedType === 'number'
    || (expectedType === 'number|null' && matches.every(m => typeof m.value === 'number'))
  ) {
    const ref = matches[0].value;
    const allAgree = matches.every(m => Math.abs(m.value - ref) <= Math.max(Math.abs(ref) * 0.001, 1e-9));
    if (allAgree) {
      matches.sort((a, b) => a.path.length - b.path.length);
      return matches[0];
    }
    const isByteGroup = descriptor.unitGroup === 'bytes' || matches.every(m => byteScaleFromPath(m.path) !== null);
    if (isByteGroup) {
      const scaled = matches.map(m => {
        const scale = byteScaleFromPath(m.path) || 1;
        return { m, scale, bytes: m.value * scale };
      });
      const refBytes = scaled[0].bytes;
      const allAgreeBytes = scaled.every(
        x => Math.abs(x.bytes - refBytes) <= Math.max(Math.abs(refBytes) * 0.001, 1e-9)
      );
      if (allAgreeBytes) {
        scaled.sort((a, b) => {
          const aRaw = a.scale === 1 ? 0 : 1;
          const bRaw = b.scale === 1 ? 0 : 1;
          if (aRaw !== bRaw) return aRaw - bRaw;
          return a.m.path.length - b.m.path.length;
        });
        return scaled[0].m;
      }
    }
    const isTimeGroup = descriptor.unitGroup === 'time_us' || matches.every(m => timeScaleUsFromPath(m.path) !== null);
    if (isTimeGroup) {
      const scaled = matches.map(m => {
        const scale = timeScaleUsFromPath(m.path) || 1;
        return { m, scale, us: m.value * scale };
      });
      const refUs = scaled[0].us;
      const allAgreeUs = scaled.every(
        x => Math.abs(x.us - refUs) <= Math.max(Math.abs(refUs) * 0.001, 1e-9)
      );
      if (allAgreeUs) {
        scaled.sort((a, b) => {
          const aRaw = a.scale === 1 ? 0 : 1;
          const bRaw = b.scale === 1 ? 0 : 1;
          if (aRaw !== bRaw) return aRaw - bRaw;
          return a.m.path.length - b.m.path.length;
        });
        return scaled[0].m;
      }
    }
    const isPctGroup = descriptor.unitGroup === 'pct';
    if (isPctGroup) {
      const hasExplicitPct = matches.some(m => isPctLeafPath(m.path));
      const hasNonPct = matches.some(m => !isPctLeafPath(m.path));
      if (hasExplicitPct && hasNonPct) {
        const scaled = matches.map(m => {
          const explicitPct = isPctLeafPath(m.path);
          const pctVal = explicitPct
            ? m.value
            : (m.value >= 0 && m.value <= 1.000001 ? m.value * 100 : m.value);
          return { m, explicitPct, pctVal };
        });
        const refPct = scaled[0].pctVal;
        const allAgreePct = scaled.every(
          x => Math.abs(x.pctVal - refPct) <= Math.max(Math.abs(refPct) * 0.001, 1e-6)
        );
        if (allAgreePct) {
          scaled.sort((a, b) => {
            const aPref = a.explicitPct ? 0 : 1;
            const bPref = b.explicitPct ? 0 : 1;
            if (aPref !== bPref) return aPref - bPref;
            return a.m.path.length - b.m.path.length;
          });
          return scaled[0].m;
        }
      }
    }
  }
  const candStr = matches.map(m => `${m.path}=${JSON.stringify(m.value)}`).join(', ');
  const err = new Error(`AmbiguousFieldError(${descriptor.name}): ${candStr}`);
  err.code = 'AmbiguousFieldError';
  throw err;
}

function hasAnyNaNOrInfinity(obj, seen = new Set(), pathStr = '') {
  if (typeof obj === 'number' && !Number.isFinite(obj)) {
    return `${pathStr || 'root'}=${String(obj)}`;
  }
  if (!obj || typeof obj !== 'object') return null;
  if (seen.has(obj)) return null;
  seen.add(obj);
  if (Array.isArray(obj)) {
    for (let i = 0; i < obj.length; i++) {
      const bad = hasAnyNaNOrInfinity(obj[i], seen, `${pathStr}[${i}]`);
      if (bad) return bad;
    }
    return null;
  }
  for (const [k, v] of Object.entries(obj)) {
    const bad = hasAnyNaNOrInfinity(v, seen, pathStr ? `${pathStr}.${k}` : k);
    if (bad) return bad;
  }
  return null;
}

function collectWarnings(obj) {
  const out = [];
  if (!obj || typeof obj !== 'object') return out;
  const keys = ['warnings', 'warning', 'alerts', 'constraints', 'issues', 'notes', 'errors'];
  for (const k of keys) {
    const v = obj[k];
    if (typeof v === 'string' && v.trim()) out.push(v);
    else if (Array.isArray(v)) {
      for (const item of v) {
        if (typeof item === 'string') out.push(item);
        else if (item && typeof item === 'object') {
          out.push(String(item.message || item.text || item.code || JSON.stringify(item)));
        }
      }
    }
  }
  // Check one level deep too (e.g., obj.pipeline.warnings, obj.memory.warnings)
  for (const [k, v] of Object.entries(obj)) {
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      for (const wk of ['warnings', 'warning', 'alerts', 'constraints']) {
        const wv = v[wk];
        if (typeof wv === 'string' && wv.trim()) out.push(wv);
        else if (Array.isArray(wv)) {
          for (const item of wv) {
            out.push(typeof item === 'string' ? item : String(item.message || item.text || JSON.stringify(item)));
          }
        }
      }
    }
  }
  return out;
}

try {
  const op = payload.op;
  if (op === 'inspect_exports') {
    const fnNames = [
      'calcRooflineAndMemory',
      'calcParallelism5D',
      'calcPDDisaggregation',
      'calcAttentionRoPEMoE',
      'calcReasoningRL',
      'calcMultiRewardGDPO',
      'calcAgentContextEconomics',
      'calcSpeculativeDecoding',
      'calcCollectiveComm',
      'calcAgentReliabilityAndEval',
      'calcSamplingDistribution',
      'calcPrefillDecodeTrace',
      'calcRagVsLongContext',
    ];
    const fnTypes = {};
    for (const f of fnNames) fnTypes[f] = typeof CalcEngine[f];
    const gpuPresets = CalcEngine.GPU_PRESETS && typeof CalcEngine.GPU_PRESETS === 'object'
      ? CalcEngine.GPU_PRESETS : null;
    const modelPresets = CalcEngine.MODEL_PRESETS && typeof CalcEngine.MODEL_PRESETS === 'object'
      ? CalcEngine.MODEL_PRESETS : null;
    const interconnectPresets = CalcEngine.INTERCONNECT_PRESETS && typeof CalcEngine.INTERCONNECT_PRESETS === 'object'
      ? CalcEngine.INTERCONNECT_PRESETS : null;
    const reactScenarios = CalcEngine.REACT_SCENARIOS;
    console.log(JSON.stringify({
      ok: true,
      data: {
        fnTypes,
        gpuKeys: gpuPresets ? Object.keys(gpuPresets) : [],
        gpuPresets,
        modelKeys: modelPresets ? Object.keys(modelPresets) : [],
        modelPresets,
        interconnectKeys: interconnectPresets ? Object.keys(interconnectPresets) : [],
        interconnectPresets,
        reactScenarios,
        reactIsArray: Array.isArray(reactScenarios),
      }
    }));
  } else if (op === 'call') {
    const fnName = payload.fn;
    const fn = CalcEngine[fnName];
    if (typeof fn !== 'function') {
      throw new Error(`CalcEngine.${fnName} is not a function (got ${typeof fn})`);
    }
    const result = fn(payload.params || {});
    const badNum = hasAnyNaNOrInfinity(result);
    const extracted = {};
    const extractErrors = {};
    for (const desc of (payload.extract || [])) {
      try {
        extracted[desc.name] = extractSemanticField(result, desc);
      } catch (e) {
        extractErrors[desc.name] = String(e.message || e);
      }
    }
    console.log(JSON.stringify({
      ok: true,
      data: {
        result,
        extracted,
        extractErrors,
        warnings: collectWarnings(result),
        badNum,
      }
    }));
  } else {
    throw new Error(`Unknown op: ${op}`);
  }
} catch (err) {
  console.log(JSON.stringify({
    ok: false,
    error: err && err.stack ? err.stack : String(err),
  }));
}
"""


def run_calc_node(
    root_dir: Path,
    op: str,
    payload: dict[str, Any] | None = None,
    *,
    timeout: int = 15,
) -> dict[str, Any]:
    engine_path = root_dir / "llm" / "js" / "calc-engine.js"
    env = os.environ.copy()
    env["CALC_ENGINE_PATH"] = str(engine_path)
    req = {"op": op, **(payload or {})}
    proc = subprocess.run(
        ["node", "-e", _NODE_HARNESS_JS],
        input=json.dumps(req),
        text=True,
        capture_output=True,
        env=env,
        timeout=timeout,
    )
    if proc.returncode != 0:
        raise AssertionError(
            f"Node calc harness crashed (rc={proc.returncode}): stderr={proc.stderr.strip()}"
        )
    stdout = proc.stdout.strip()
    if not stdout:
        raise AssertionError(f"Node calc harness returned empty stdout (stderr={proc.stderr.strip()})")
    parsed = json.loads(stdout)
    if not parsed.get("ok"):
        raise AssertionError(f"Node calc-engine error: {parsed.get('error')}")
    return parsed["data"]


def calc_call(
    root_dir: Path,
    fn_name: str,
    params: dict[str, Any],
    extract: list[dict[str, Any]] | None = None,
    *,
    allow_nan: bool = False,
) -> dict[str, Any]:
    data = run_calc_node(
        root_dir,
        "call",
        {"fn": fn_name, "params": params, "extract": extract or []},
    )
    if not allow_nan and data.get("badNum") is not None:
        raise AssertionError(f"CalcEngine.{fn_name} produced non-finite value: {data['badNum']}")
    return data


def require_extracted(data: dict[str, Any], name: str) -> tuple[str, Any]:
    extracted = data.get("extracted", {})
    if name in extracted:
        item = extracted[name]
        return str(item["path"]), item["value"]
    err = data.get("extractErrors", {}).get(name, f"Field {name!r} not extracted")
    raise AssertionError(f"Semantic extraction failed for {name!r}: {err}")


# Canonical parameter envelope builders (per Spec Miner 2 §2.3)

def calc1_params(
    gpu: str = "h100_sxm",
    model: str = "llama3_70b",
    precision: str = "bf16",
    kv_precision: str | None = None,
    *,
    num_gpus: int = 1,
    batch_size: int = 1,
    seq_len: int = 4096,
    prompt_len: int | None = None,
    attention_mode: str | None = None,
    flash_mla_fp8: bool = False,
    include_kv_bytes: bool = True,
    extra: dict[str, Any] | None = None,
) -> dict[str, Any]:
    prec_bytes = {
        "bf16": 2,
        "fp16": 2,
        "fp8": 1,
        "fp4": 0.5,
        "nvfp4": 0.5625,
        "mxfp4": 0.53125,
        "int4": 0.5,
        "int4_g64": 0.5625,
    }
    p_low = precision.lower()
    kp_low = (kv_precision or precision).lower()
    bw = prec_bytes.get(p_low, 2)
    bkv = prec_bytes.get(kp_low, bw)
    out: dict[str, Any] = {
        "gpu": gpu,
        "gpuId": gpu,
        "gpuKey": gpu,
        "numGpus": num_gpus,
        "gpuCount": num_gpus,
        "Ng": num_gpus,
        "model": model,
        "modelId": model,
        "modelKey": model,
        "precision": p_low,
        "weightPrecision": p_low,
        "dtype": p_low,
        "weightBytes": bw,
        "b_w": bw,
        "kvPrecision": kp_low,
        "kvDtype": kp_low,
        "flashMlaFp8": flash_mla_fp8,
        "batchSize": batch_size,
        "batch": batch_size,
        "B": batch_size,
        "seqLen": seq_len,
        "contextLen": seq_len,
        "S": seq_len,
        "promptLen": prompt_len if prompt_len is not None else seq_len,
        "Lp": prompt_len if prompt_len is not None else seq_len,
        "computeEff": 0.60,
        "etaC": 0.60,
        "memEff": 0.75,
        "etaM": 0.75,
    }
    if include_kv_bytes:
        out["kvBytes"] = bkv
        out["b_kv"] = bkv
    if attention_mode is not None:
        out.update(
            {
                "attentionMode": attention_mode,
                "attnMode": attention_mode,
                "attentionType": attention_mode,
                "kvMode": attention_mode,
            }
        )
        if not flash_mla_fp8:
            out["attentionOverride"] = attention_mode
    if extra:
        out.update(extra)
    return out


def calc2_params(
    *,
    model: str = "llama3_70b",
    world_size: int = 64,
    gpus_per_node: int = 8,
    tp: int = 8,
    pp: int = 8,
    cp: int = 1,
    ep: int = 1,
    dp: int | None = None,
    microbatches: int = 32,
    micro_batch: int = 1,
    seq_len: int = 4096,
    zero_stage: int = 1,
    optimizer: str = "adamw",
    pp_schedule: str = "1F1B",
    interleaved_v: int = 1,
    cp_mode: str = "ring",
    activation_checkpointing: str | None = None,
    use_sp: bool | None = None,
    gpu: str | None = None,
    extra: dict[str, Any] | None = None,
) -> dict[str, Any]:
    if dp is None:
        denom = max(1, tp * pp * cp)
        dp = max(1, world_size // denom)
    out: dict[str, Any] = {
        "model": model,
        "modelId": model,
        "worldSize": world_size,
        "numGpus": world_size,
        "totalGpus": world_size,
        "W": world_size,
        "gpusPerNode": gpus_per_node,
        "nvlinkDomain": gpus_per_node,
        "tp": tp,
        "N_tp": tp,
        "pp": pp,
        "N_pp": pp,
        "cp": cp,
        "N_cp": cp,
        "ep": ep,
        "N_ep": ep,
        "dp": dp,
        "N_dp": dp,
        "microbatches": microbatches,
        "numMicrobatches": microbatches,
        "M": microbatches,
        "globalBatch": microbatches * dp,
        "microBatch": micro_batch,
        "b": micro_batch,
        "seqLen": seq_len,
        "F": 1,
        "B": 2,
        "W_bwd": 1,
        "W_time": 1,
        "FB": 3,
        "zeroStage": zero_stage,
        "zero": zero_stage,
        "optimizer": optimizer,
        "ppSchedule": pp_schedule,
        "schedule": pp_schedule,
        "interleavedV": interleaved_v,
        "virtualStages": interleaved_v,
        "v": interleaved_v,
        "cpMode": cp_mode,
    }
    if activation_checkpointing is not None:
        out["activationCheckpointing"] = activation_checkpointing
        out["recomputeMode"] = activation_checkpointing
        out["checkpointing"] = activation_checkpointing
    if use_sp is not None:
        out["useSP"] = use_sp
        out["sequenceParallel"] = use_sp
        out["sp"] = use_sp
    if gpu is not None:
        out["gpu"] = gpu
        out["gpuId"] = gpu
    if extra:
        out.update(extra)
    return out


def calc3_params(
    *,
    gpu: str = "h100_sxm",
    model: str = "llama3_70b",
    prompt_len: int = 8192,
    output_len: int = 512,
    arrival_rate: float = 4.0,
    num_gpus: int = 16,
    prefill_gpus: int = 8,
    decode_gpus: int = 8,
    chunk_size: int = 512,
    link_bw_gbs: float = 50.0,
    net_eff: float = 0.85,
    mode: str = "disaggregated",
    kv_transfer_mode: str | None = None,
    prefix_offload_tier: str | None = None,
    prefix_hit_rate: float | None = None,
    extra: dict[str, Any] | None = None,
) -> dict[str, Any]:
    out: dict[str, Any] = {
        "gpu": gpu,
        "gpuId": gpu,
        "model": model,
        "modelId": model,
        "promptLen": prompt_len,
        "Lp": prompt_len,
        "outputLen": output_len,
        "Lo": output_len,
        "arrivalRate": arrival_rate,
        "lambda": arrival_rate,
        "numGpus": num_gpus,
        "totalGpus": num_gpus,
        "prefillGpus": prefill_gpus,
        "gpusPerReplica": prefill_gpus,
        "Np": prefill_gpus,
        "decodeGpus": decode_gpus,
        "Nd": decode_gpus,
        "chunkSize": chunk_size,
        "chunkTokens": chunk_size,
        "linkBwGBs": link_bw_gbs,
        "linkBwGBps": link_bw_gbs,
        "rdmaBwGBs": link_bw_gbs,
        "rdmaBwGBps": link_bw_gbs,
        "kvBwGBs": link_bw_gbs,
        "bwLink": link_bw_gbs,
        "netEff": net_eff,
        "netEfficiency": net_eff,
        "rdmaEff": net_eff,
        "rdmaEfficiency": net_eff,
        "linkEff": net_eff,
        "linkEfficiency": net_eff,
        "etaNet": net_eff,
        "ttftSloMs": 1000,
        "tpotSloMs": 50,
        "mode": mode,
    }
    if kv_transfer_mode is not None:
        out["kvTransferMode"] = kv_transfer_mode
        out["transferMode"] = kv_transfer_mode
    if prefix_offload_tier is not None:
        out["prefixOffloadTier"] = prefix_offload_tier
        out["offloadTier"] = prefix_offload_tier
    if prefix_hit_rate is not None:
        out["prefixHitRate"] = prefix_hit_rate
        out["cacheHitRate"] = prefix_hit_rate
    if extra:
        out.update(extra)
    return out


def calc4_params(
    *,
    model: str = "deepseek_v3",
    seq_len: int = 32768,
    rope_base: float = 10000.0,
    yarn_scale: float = 8.0,
    head_dim: int = 128,
    num_experts: int = 16,
    top_k: int = 2,
    num_tokens: int = 256,
    steps: int = 40,
    bias_rate: float | None = 0.05,
    routing_mode: str = "aux_loss_free",
    seed: int = 42,
    capacity_factor: float | None = None,
    zipf_skew: float | None = None,
    extra: dict[str, Any] | None = None,
) -> dict[str, Any]:
    out: dict[str, Any] = {
        "model": model,
        "modelId": model,
        "seqLen": seq_len,
        "S": seq_len,
        "batchSize": 1,
        "kvPrecision": "bf16",
        "ropeBase": rope_base,
        "base": rope_base,
        "theta": rope_base,
        "scale": yarn_scale,
        "yarnScale": yarn_scale,
        "extensionScale": yarn_scale,
        "s": yarn_scale,
        "headDim": head_dim,
        "d_h": head_dim,
        "origMaxLen": 4096,
        "posDelta": 2048,
        "numExperts": num_experts,
        "E": num_experts,
        "topK": top_k,
        "k": top_k,
        "numTokens": num_tokens,
        "tokensPerStep": num_tokens,
        "T": num_tokens,
        "steps": steps,
        "numSteps": steps,
        "routingMode": routing_mode,
        "balanceMode": routing_mode,
        "seed": seed,
    }
    if bias_rate is not None:
        out["biasRate"] = bias_rate
        out["gamma"] = bias_rate
    if capacity_factor is not None:
        out["capacityFactor"] = capacity_factor
        out["cf"] = capacity_factor
    if zipf_skew is not None:
        out["zipfSkew"] = zipf_skew
        out["skewAlpha"] = zipf_skew
    if extra:
        out.update(extra)
    return out


def calc5_params(
    rewards: list[float] | None = None,
    lengths: list[int] | None = None,
    *,
    const_len: int = 1000,
    gspo_base_tokens: int = 995,
    gspo_base_ratio: float = 1.02,
    gspo_outlier_tokens: int = 5,
    gspo_outlier_ratio: float = 1.80,
    eps_low: float = 0.2,
    eps_high: float = 0.2,
    dapo_eps_high: float = 0.28,
    cispo_ratio: float | None = None,
    log_pi_ref_over_pi_theta: float | None = None,
    rollout_logp_drift: float | None = None,
    tis_cap: float | None = None,
    outlier_rollout_index: int | None = None,
    extra: dict[str, Any] | None = None,
) -> dict[str, Any]:
    rews = rewards if rewards is not None else [1, 0, 0, 0]
    lens = lengths if lengths is not None else [200, 100, 500, 1000]
    target_outlier_idx = (len(rews) - 1) if outlier_rollout_index is None else outlier_rollout_index
    rollouts = []
    for idx, (r, ln) in enumerate(zip(rews, lens)):
        is_outlier_target = idx == target_outlier_idx
        rollouts.append(
            {
                "id": idx + 1,
                "reward": r,
                "r": r,
                "length": ln,
                "len": ln,
                "meanRatio": gspo_base_ratio,
                "baseRatio": gspo_base_ratio,
                "outlierCount": gspo_outlier_tokens if is_outlier_target else 0,
                "outlierRatio": gspo_outlier_ratio if is_outlier_target else gspo_base_ratio,
            }
        )
    out: dict[str, Any] = {
        "rollouts": rollouts,
        "rewards": rews,
        "lengths": lens,
        "C": const_len,
        "maxGenLen": const_len,
        "constLength": const_len,
        "epsLow": eps_low,
        "epsHigh": eps_high,
        "dapoEpsHigh": dapo_eps_high,
        "epsHighDapo": dapo_eps_high,
        "gspoEps": 0.0004,
        "gspoBaseTokens": gspo_base_tokens,
        "gspoBaseRatio": gspo_base_ratio,
        "gspoOutlierTokens": gspo_outlier_tokens,
        "gspoOutlierRatio": gspo_outlier_ratio,
        "tokenCount": gspo_base_tokens + gspo_outlier_tokens,
        "baseRatio": gspo_base_ratio,
        "outlierCount": gspo_outlier_tokens,
        "outlierRatio": gspo_outlier_ratio,
    }
    if cispo_ratio is not None:
        out["cispoRatio"] = cispo_ratio
        out["probeRatio"] = cispo_ratio
        out["tokenRatio"] = cispo_ratio
        out["rho"] = cispo_ratio
    if log_pi_ref_over_pi_theta is not None:
        out["logPiRefOverPiTheta"] = log_pi_ref_over_pi_theta
        out["klLogRatio"] = log_pi_ref_over_pi_theta
        out["logRatio"] = log_pi_ref_over_pi_theta
    if rollout_logp_drift is not None:
        out["rolloutLogpDrift"] = rollout_logp_drift
        out["logpDrift"] = rollout_logp_drift
        out["tisDrift"] = rollout_logp_drift
    if tis_cap is not None:
        out["tisCap"] = tis_cap
        out["C_tis"] = tis_cap
    if extra:
        out.update(extra)
    return out


def calc6_params(
    *,
    system_tokens: int = 4000,
    tool_tokens: int = 6000,
    turns: int = 20,
    step_tokens: int = 1500,
    price_in: float = 3.0,
    price_cache: float = 0.3,
    price_out: float = 0.0,
    output_tokens_per_turn: int = 0,
    prefix_stable: bool = True,
    mutate_every: int = 0,
    progressive_disclosure: bool = False,
    compaction_enabled: bool = False,
    context_window: int = 128000,
    subagents: int = 0,
    cache_model: str | None = None,
    compaction_mode: str | None = None,
    compact_threshold: int | None = None,
    extra: dict[str, Any] | None = None,
) -> dict[str, Any]:
    out: dict[str, Any] = {
        "systemTokens": system_tokens,
        "sysTokens": system_tokens,
        "S": system_tokens,
        "toolTokens": tool_tokens,
        "toolsTokens": tool_tokens,
        "T": tool_tokens,
        "turns": turns,
        "numTurns": turns,
        "K": turns,
        "tokensPerTurn": step_tokens,
        "stepTokens": step_tokens,
        "deltaTokens": step_tokens,
        "step": step_tokens,
        "priceInput": price_in,
        "priceIn": price_in,
        "uncachedPrice": price_in,
        "inputPrice": price_in,
        "priceCached": price_cache,
        "priceCache": price_cache,
        "cachedPrice": price_cache,
        "cachePrice": price_cache,
        "priceOutput": price_out,
        "priceOut": price_out,
        "outputPrice": price_out,
        "outputTokensPerTurn": output_tokens_per_turn,
        "outPerTurn": output_tokens_per_turn,
        "prefixStable": prefix_stable,
        "stablePrefix": prefix_stable,
        "cacheStable": prefix_stable,
        "mutated": not prefix_stable,
        "mutateEvery": mutate_every,
        "cacheBustEvery": mutate_every,
        "m": mutate_every,
        "progressiveDisclosure": progressive_disclosure,
        "compactionEnabled": compaction_enabled,
        "enableCompaction": compaction_enabled,
        "contextWindow": context_window,
        "windowMax": context_window,
        "maxContext": context_window,
        "subagents": subagents,
        "subAgents": subagents,
        "numSubagents": subagents,
        "M": subagents,
    }
    if cache_model is not None:
        out["cacheModel"] = cache_model
        out["providerCacheModel"] = cache_model
        out["billingModel"] = cache_model
    if compaction_mode is not None:
        out["compactionMode"] = compaction_mode
        out["compactionStrategy"] = compaction_mode
    if compact_threshold is not None:
        out["compactThreshold"] = compact_threshold
        out["compactionThreshold"] = compact_threshold
    if extra:
        out.update(extra)
    return out


def calc7_params(
    *,
    gpu: str = "h100_sxm",
    model: str = "llama3_70b",
    weight_precision: str = "fp8",
    kv_precision: str = "fp8",
    num_gpus: int = 2,
    batch_size: int = 1,
    seq_len: int = 512,
    gamma: int = 4,
    alpha: float = 0.75,
    draft_cost_ratio: float = 0.04,
    tree_nodes: int | None = None,
    compute_util: float = 0.60,
    mem_bw_util: float = 0.75,
    extra: dict[str, Any] | None = None,
) -> dict[str, Any]:
    out: dict[str, Any] = {
        "gpu": gpu,
        "gpuId": gpu,
        "model": model,
        "modelId": model,
        "weightPrecision": weight_precision,
        "precision": weight_precision,
        "kvPrecision": kv_precision,
        "numGpus": num_gpus,
        "gpuCount": num_gpus,
        "Ng": num_gpus,
        "batchSize": batch_size,
        "batch": batch_size,
        "B": batch_size,
        "seqLen": seq_len,
        "contextLen": seq_len,
        "S": seq_len,
        "gamma": gamma,
        "draftSteps": gamma,
        "alpha": alpha,
        "acceptRate": alpha,
        "acceptanceRate": alpha,
        "draftCostRatio": draft_cost_ratio,
        "c": draft_cost_ratio,
        "draftRatio": draft_cost_ratio,
        "computeUtil": compute_util,
        "computeEff": compute_util,
        "etaC": compute_util,
        "memBwUtil": mem_bw_util,
        "memEff": mem_bw_util,
        "etaM": mem_bw_util,
    }
    if tree_nodes is not None:
        out["treeNodes"] = tree_nodes
        out["V"] = tree_nodes
    if extra:
        out.update(extra)
    return out


def calc8_params(
    *,
    collective: str = "allreduce",
    ranks: int = 8,
    message_mb: float = 64.0,
    interconnect: str = "nvlink4_8gpu",
    compute_window_ms: float = 0.50,
    comm_backend: str = "nccl_sm_tax",
    extra: dict[str, Any] | None = None,
) -> dict[str, Any]:
    out: dict[str, Any] = {
        "collective": collective,
        "op": collective,
        "collectiveOp": collective,
        "ranks": ranks,
        "worldSize": ranks,
        "numRanks": ranks,
        "N": ranks,
        "messageMB": message_mb,
        "messageSizeMB": message_mb,
        "M": message_mb,
        "interconnect": interconnect,
        "interconnectId": interconnect,
        "fabric": interconnect,
        "computeWindowMs": compute_window_ms,
        "computeMs": compute_window_ms,
        "commBackend": comm_backend,
        "backend": comm_backend,
    }
    if extra:
        out.update(extra)
    return out


def calc9_params(
    *,
    step_semantic_acc: float = 0.98,
    step_syntax_err: float = 0.008,
    constrained_decoding: bool = False,
    steps_per_task: int = 15,
    trials_k: int = 5,
    cost_per_run: float = 0.25,
    target_sla: float = 0.90,
    tp: int = 72,
    fp: int = 18,
    fn: int = 8,
    tn: int = 102,
    unlabeled_judge_pass_rate: float = 0.55,
    extra: dict[str, Any] | None = None,
) -> dict[str, Any]:
    out: dict[str, Any] = {
        "stepSemanticAcc": step_semantic_acc,
        "pSem": step_semantic_acc,
        "semanticAcc": step_semantic_acc,
        "stepSyntaxErr": step_syntax_err,
        "pSyn": step_syntax_err,
        "syntaxErr": step_syntax_err,
        "constrainedDecoding": constrained_decoding,
        "xgrammarEnabled": constrained_decoding,
        "stepsPerTask": steps_per_task,
        "steps": steps_per_task,
        "N": steps_per_task,
        "trialsK": trials_k,
        "k": trials_k,
        "trials": trials_k,
        "costPerRun": cost_per_run,
        "runCost": cost_per_run,
        "targetSla": target_sla,
        "targetReliability": target_sla,
        "tp": tp,
        "TP": tp,
        "fp": fp,
        "FP": fp,
        "fn": fn,
        "FN": fn,
        "tn": tn,
        "TN": tn,
        "unlabeledJudgePassRate": unlabeled_judge_pass_rate,
        "judgePassRate": unlabeled_judge_pass_rate,
        "rawPassRate": unlabeled_judge_pass_rate,
        "pJudge": unlabeled_judge_pass_rate,
    }
    if extra:
        out.update(extra)
    return out


# Reusable Semantic Descriptors (NEVER contain `expected`!)
DESC_RIDGE_POINT = {
    "name": "ridgePoint",
    "exactPaths": [
        "ridgePoint", "ridge", "ridge_point",
        "roofline.ridgePoint", "roofline.ridge", "hardware.ridgePoint",
    ],
    "requiredTokenGroups": [["ridge"]],
    "forbiddenTokens": ["sparse", "prefill", "decode", "target"],
    "expectedType": "number",
}

DESC_KV_BYTES_PER_TOK = {
    "name": "kvBytesPerToken",
    "exactPaths": [
        "kvBytesPerToken", "kvBytesPerTok", "kvPerTokenBytes", "kv_bytes_per_token",
        "kv.bytesPerToken", "kv.bytesPerTok", "memory.kvBytesPerToken",
    ],
    "requiredTokenGroups": [
        ["kv", "bytes", "tok"],
        ["kv", "bytes", "token"],
        ["kv", "per", "tok"],
        ["kv", "per", "token"],
    ],
    "forbiddenTokens": ["total", "128k", "mha", "gqa", "mla", "flash", "ratio", "reduction", "layer"],
    "unitGroup": "bytes",
    "expectedType": "number",
}

DESC_KV_TOTAL = {
    "name": "kvTotalBytes",
    "exactPaths": [
        "kvTotalBytes", "totalKvBytes", "kvCacheBytes", "kv.totalBytes",
        "memory.activeKvBytes", "memory.kvBytes", "kv.perSeqBytes", "kv.at128KBytes",
        "kvTotalGB", "kvCacheGB", "kv.totalGB", "memory.activeKvGB", "kv.perSeqGB", "kv.at128KGB",
        "kvTotalGiB", "kvCacheGiB", "kv.totalGiB", "memory.activeKvGiB", "kv.perSeqGiB", "kv.at128KGiB",
    ],
    "requiredTokenGroups": [
        ["kv", "total"],
        ["kv", "cache", "bytes"],
        ["kv", "cache", "gb"],
        ["kv", "cache", "gib"],
    ],
    "forbiddenTokens": ["per", "tok", "token", "layer", "ratio", "reduction"],
    "unitGroup": "bytes",
    "expectedType": "number",
}

DESC_MAX_BATCH = {
    "name": "maxBatch",
    "exactPaths": ["maxBatch", "maxConcurrentBatch", "bMax", "B_max", "memory.maxBatch"],
    "requiredTokenGroups": [["max", "batch"], ["b", "max"]],
    "forbiddenTokens": ["prefill"],
    "expectedType": "number",
}

DESC_DECODE_AI = {
    "name": "decodeAI",
    "exactPaths": [
        "decodeAI", "decodeArithmeticIntensity", "decodeIntensity",
        "decode.arithmeticIntensity", "roofline.decodeAI", "roofline.decodeIntensity",
    ],
    "requiredTokenGroups": [["decode", "intensity"], ["decode", "ai"]],
    "forbiddenTokens": ["prefill", "ridge"],
    "expectedType": "number",
}

DESC_BUBBLE_TIME = {
    "name": "bubbleTime",
    "exactPaths": [
        "bubbleTime", "ppBubbleTime", "bubbleUnits",
        "pipeline.bubbleTime", "pp.bubbleTime", "bubble.time",
    ],
    "requiredTokenGroups": [["bubble", "time"], ["bubble", "units"], ["t", "bub"]],
    "forbiddenTokens": ["pct", "percent", "frac", "ratio"],
    "expectedType": "number",
}

DESC_BUBBLE_PCT = {
    "name": "bubblePct",
    "exactPaths": [
        "bubblePct", "bubblePercent", "bubbleFraction", "ppBubblePct",
        "pipeline.bubblePct", "pipeline.bubbleFraction", "pp.bubblePct", "bubble.pct",
    ],
    "requiredTokenGroups": [
        ["bubble", "pct"],
        ["bubble", "percent"],
        ["bubble", "frac"],
        ["bubble", "fraction"],
        ["bubble", "ratio"],
    ],
    "forbiddenTokens": ["time", "units"],
    "expectedType": "number",
}

DESC_STATIC_MEM = {
    "name": "staticMemPerGpu",
    "exactPaths": [
        "staticMemoryGB", "staticMemGB", "staticMemBytes", "memoryPerGpuGB",
        "staticMemoryGiB", "staticMemGiB", "memoryPerGpuGiB",
        "memory.staticGB", "memory.staticGiB", "memory.staticBytes",
        "memory.totalStaticGB", "memory.totalStaticGiB",
        "memory.totalPerGpuGB", "memory.totalPerGpuGiB",
    ],
    "requiredTokenGroups": [
        ["static", "mem"],
        ["static", "memory"],
        ["static", "gb"],
        ["static", "gib"],
        ["static", "bytes"],
    ],
    "forbiddenTokens": ["activation", "kv", "comm"],
    "unitGroup": "bytes",
    "expectedType": "number",
}

DESC_YARN_ATTN_SCALE = {
    "name": "attnScale",
    "exactPaths": [
        "ropeYarn.tempScale", "ropeYarn.attentionScale", "ropeYarn.attnScale",
        "ropeYarn.temperatureScale", "ropeYarn.mscale",
        "rope.attentionScale", "rope.attnScale", "rope.temperatureScale", "rope.mscale",
        "yarn.attentionScale", "yarn.attnScale", "yarn.temperatureScale", "yarn.mscale",
        "yarn.sqrtMscale", "attentionScale", "attnScale", "temperatureScale", "tempScale", "mscale",
    ],
    "requiredTokenGroups": [
        ["attention", "scale"],
        ["attn", "scale"],
        ["temperature", "scale"],
        ["temp", "scale"],
        ["mscale"],
    ],
    "forbiddenTokens": ["extension", "factor"],
    "expectedType": "number",
}

DESC_GRPO_ADV = {
    "name": "grpoAdvantages",
    "exactPaths": ["grpo.advantages", "grpoAdvantages", "grpo.adv"],
    "arrayObjectPaths": [
        {"arrayPath": "grpo.rollouts", "itemFields": ["advantage", "adv", "A"]},
        {"arrayPath": "rollouts", "itemFields": ["grpo.advantage", "grpo.adv", "grpo.A", "grpoAdvantage", "grpoAdv"]},
    ],
    "requiredTokenGroups": [["grpo", "advantages"], ["grpo", "adv"]],
    "forbiddenTokens": ["dr", "drgrpo", "weight", "token"],
    "expectedType": "number[]",
}

DESC_GRPO_WEIGHTS = {
    "name": "grpoPerTokenWeights",
    "exactPaths": [
        "grpo.perTokenWeights", "grpo.tokenWeights", "grpo.perTokenAdvantages",
        "grpo.weights", "grpoPerTokenWeights",
    ],
    "arrayObjectPaths": [
        {"arrayPath": "grpo.rollouts", "itemFields": ["perTokenWeight", "tokenWeight", "weight"]},
        {
            "arrayPath": "rollouts",
            "itemFields": ["grpo.perTokenWeight", "grpo.tokenWeight", "grpo.weight", "grpoPerTokenWeight", "grpoWeight"],
        },
    ],
    "requiredTokenGroups": [["grpo", "token", "weights"], ["grpo", "weights"]],
    "forbiddenTokens": ["dr", "drgrpo", "dapo"],
    "expectedType": "number[]",
}

DESC_DRGRPO_ADV = {
    "name": "drGrpoAdvantages",
    "exactPaths": [
        "drGrpo.advantages", "dr_grpo.advantages", "drgrpo.advantages",
        "drGrpoAdvantages", "drGrpo.adv",
    ],
    "arrayObjectPaths": [
        {"arrayPath": "drGrpo.rollouts", "itemFields": ["advantage", "adv", "A"]},
        {"arrayPath": "dr_grpo.rollouts", "itemFields": ["advantage", "adv", "A"]},
        {
            "arrayPath": "rollouts",
            "itemFields": ["drGrpo.advantage", "drGrpo.adv", "drGrpo.A", "dr_grpo.advantage", "drGrpoAdvantage"],
        },
    ],
    "requiredTokenGroups": [["dr", "grpo", "advantages"], ["drgrpo", "advantages"]],
    "forbiddenTokens": ["weight", "token"],
    "expectedType": "number[]",
}

DESC_DRGRPO_WEIGHTS = {
    "name": "drGrpoPerTokenWeights",
    "exactPaths": [
        "drGrpo.perTokenWeights", "dr_grpo.perTokenWeights", "drgrpo.perTokenWeights",
        "drGrpo.tokenWeights", "dr_grpo.tokenWeights", "drGrpo.weights",
        "drGrpoPerTokenWeights",
    ],
    "arrayObjectPaths": [
        {"arrayPath": "drGrpo.rollouts", "itemFields": ["perTokenWeight", "tokenWeight", "weight"]},
        {"arrayPath": "dr_grpo.rollouts", "itemFields": ["perTokenWeight", "tokenWeight", "weight"]},
        {
            "arrayPath": "rollouts",
            "itemFields": [
                "drGrpo.perTokenWeight", "drGrpo.tokenWeight", "drGrpo.weight",
                "dr_grpo.perTokenWeight", "drGrpoPerTokenWeight",
            ],
        },
    ],
    "requiredTokenGroups": [
        ["dr", "grpo", "token", "weights"],
        ["drgrpo", "token", "weights"],
        ["dr", "grpo", "weights"],
        ["drgrpo", "weights"],
    ],
    "forbiddenTokens": ["dapo"],
    "expectedType": "number[]",
}

DESC_DAPO_SKIP = {
    "name": "dapoSkip",
    "exactPaths": [
        "dapo.skip", "dapo.skipped", "dapo.dynamicSamplingSkip", "dapo.filtered",
        "summary.dapoDynamicSamplingSkip", "summary.dapoSkip", "summary.dynamicSamplingSkip", "summary.skip",
        "dapoSkip", "dynamicSamplingSkip", "skip",
    ],
    "requiredTokenGroups": [["dapo", "skip"], ["dapo", "skipped"], ["dynamic", "skip"]],
    "forbiddenTokens": [],
    "expectedType": "boolean",
}

DESC_GSPO_RATIO = {
    "name": "gspoSeqRatio",
    "exactPaths": [
        "gspo.sequenceRatio", "gspo.seqRatio", "gspo.s_i", "gspo.si",
        "summary.gspoSeqRatio", "gspoSeqRatio", "sequenceRatio", "seqRatio",
    ],
    "arrayObjectPaths": [
        {
            "arrayPath": "rollouts",
            "itemFields": ["gspo.seqRatio", "gspo.sequenceRatio", "gspo.s_i", "gspo.si", "gspoSeqRatio"],
            "selectIndex": -1,
        },
    ],
    "requiredTokenGroups": [["gspo", "ratio"], ["gspo", "seq"], ["sequence", "ratio"]],
    "forbiddenTokens": ["arith", "arithmetic", "clip", "clipped", "eps", "outlier", "base"],
    "expectedType": "number",
}

DESC_CALC6_TOTAL_IN = {
    "name": "totalInputTokens",
    "exactPaths": [
        "active.totalInputTokens", "active.inputTokens",
        "totalInputTokens", "totalInTokens", "inputTokens",
        "stable.totalInputTokens", "tokens.totalInput",
    ],
    "requiredTokenGroups": [["total", "input"], ["total", "in", "tokens"]],
    "forbiddenTokens": ["cached", "uncached", "cost", "output", "mutated", "compacted", "multi"],
    "expectedType": "number",
}

DESC_CALC6_CACHED = {
    "name": "cachedTokens",
    "exactPaths": [
        "cachedTokens", "stableCachedTokens", "stable.cachedTokens",
        "tokens.cached", "hitTokens",
    ],
    "requiredTokenGroups": [["cached", "tokens"], ["hit", "tokens"]],
    "forbiddenTokens": ["uncached", "cost", "rate", "pct", "mutated", "price"],
    "expectedType": "number",
}

DESC_CALC6_ACTIVE_CACHED = {
    "name": "activeCachedTokens",
    "exactPaths": [
        "active.cachedTokens", "activeCachedTokens", "cachedTokens",
        "mutated.cachedTokens", "mutatedCachedTokens", "tokens.cached", "hitTokens",
    ],
    "requiredTokenGroups": [
        ["active", "cached", "tokens"],
        ["mutated", "cached", "tokens"],
        ["cached", "tokens"],
        ["hit", "tokens"],
    ],
    "forbiddenTokens": ["stable", "uncached", "cost", "rate", "pct", "price"],
    "expectedType": "number",
}

DESC_CALC6_UNCACHED = {
    "name": "uncachedTokens",
    "exactPaths": [
        "uncachedTokens", "stableUncachedTokens", "stable.uncachedTokens",
        "tokens.uncached", "missTokens",
    ],
    "requiredTokenGroups": [["uncached", "tokens"], ["miss", "tokens"]],
    "forbiddenTokens": ["cost", "mutated", "price"],
    "expectedType": "number",
}

DESC_CALC6_HIT_RATE = {
    "name": "hitRate",
    "exactPaths": [
        "hitRate", "hitRatePct", "cacheHitRate", "cacheHitRatePct", "kvHitRate",
        "stable.hitRate", "stable.hitRatePct", "stable.cacheHitRate", "stable.cacheHitRatePct",
    ],
    "requiredTokenGroups": [["hit", "rate"], ["hit", "pct"]],
    "forbiddenTokens": ["mutated"],
    "unitGroup": "pct",
    "expectedType": "number",
}

DESC_CALC6_ACTIVE_HIT_RATE = {
    "name": "activeHitRate",
    "exactPaths": [
        "active.hitRatePct", "active.hitRate", "active.cacheHitRatePct", "active.cacheHitRate",
        "hitRate", "hitRatePct", "cacheHitRate", "cacheHitRatePct", "kvHitRate",
        "mutated.hitRate", "mutated.hitRatePct", "mutated.cacheHitRate", "mutated.cacheHitRatePct",
    ],
    "requiredTokenGroups": [
        ["active", "hit", "rate"],
        ["mutated", "hit", "rate"],
        ["hit", "rate"],
        ["hit", "pct"],
    ],
    "forbiddenTokens": ["stable"],
    "unitGroup": "pct",
    "expectedType": "number",
}

DESC_CALC6_STABLE_COST = {
    "name": "stableCost",
    "exactPaths": [
        "stableCost", "stableInputCost", "stable.inputCost",
        "stable.totalCost", "stable.cost", "inputCost", "totalCost", "cost",
    ],
    "requiredTokenGroups": [["stable", "cost"], ["input", "cost"], ["total", "cost"]],
    "forbiddenTokens": ["mutated", "multiplier", "ratio", "saving", "output", "multi", "cached", "uncached"],
    "expectedType": "number",
}

DESC_CALC6_ACTIVE_COST = {
    "name": "activeCost",
    "exactPaths": [
        "active.inputCost", "active.totalCost", "active.cost", "activeCost",
        "inputCost", "totalCost", "cost",
        "stableCost", "stableInputCost", "stable.inputCost", "stable.totalCost", "stable.cost",
    ],
    "requiredTokenGroups": [["active", "cost"], ["input", "cost"], ["total", "cost"], ["stable", "cost"]],
    "forbiddenTokens": ["mutated", "multiplier", "ratio", "saving", "output", "multi", "cached", "uncached"],
    "expectedType": "number",
}

DESC_CALC6_ACTIVE_MUTATED_COST = {
    "name": "activeMutatedCost",
    "exactPaths": [
        "active.inputCost", "active.totalCost", "active.cost", "activeCost",
        "inputCost", "totalCost", "cost",
        "mutatedCost", "mutatedInputCost", "mutated.inputCost", "mutated.totalCost", "mutated.cost",
        "bustedCost", "busted.inputCost", "busted.totalCost", "busted.cost",
        "noCacheCost", "noCache.inputCost", "noCache.totalCost", "noCache.cost",
    ],
    "requiredTokenGroups": [
        ["active", "cost"],
        ["mutated", "cost"],
        ["busted", "cost"],
        ["input", "cost"],
        ["total", "cost"],
    ],
    "forbiddenTokens": ["stable", "multiplier", "ratio", "saving", "output", "multi", "cached", "uncached"],
    "expectedType": "number",
}

DESC_CALC6_MUTATED_COST = {
    "name": "mutatedCost",
    "exactPaths": [
        "mutatedCost", "mutatedInputCost", "mutated.inputCost",
        "mutated.totalCost", "mutated.cost",
        "bustedCost", "busted.inputCost", "busted.totalCost", "busted.cost",
        "noCacheCost", "noCache.inputCost", "noCache.totalCost", "noCache.cost",
    ],
    "requiredTokenGroups": [
        ["mutated", "cost"],
        ["busted", "cost"],
        ["no", "cache", "cost"],
    ],
    "forbiddenTokens": ["multiplier", "ratio", "saving", "output", "uncached"],
    "expectedType": "number",
}

DESC_CALC6_COST_MULT = {
    "name": "costMultiplier",
    "exactPaths": [
        "costMultiplier", "costRatio", "mutationMultiplier",
        "comparison.costMultiplier",
    ],
    "requiredTokenGroups": [["cost", "multiplier"], ["cost", "ratio"], ["mutation", "multiplier"]],
    "forbiddenTokens": ["prefill", "compute", "multi"],
    "expectedType": "number",
}

# --- v2 Non-Vacuous Semantic Descriptors (ZERO 'expected' key!) ---

DESC_CALC2_ACT_STAGE_PEAK = {
    "name": "actStagePeak",
    "exactPaths": [
        "activation.stagePeakBytes", "activation.stagePeakGB", "activation.stagePeakGiB",
        "memory.stageActivationPeakBytes", "memory.stageActivationPeakGB", "memory.stageActivationPeakGiB",
        "memory.activationPeakBytes", "memory.activationPeakGB", "memory.activationPeakGiB",
        "memory.activationBytes", "memory.activationGB", "memory.activationGiB",
        "activationPeakBytes", "activationPeakGB", "activationPeakGiB",
        "stageActivationGB", "stageActivationBytes", "activationMemoryGB", "activationMemGB",
        "activationBytes", "activationGB", "activationGiB",
    ],
    "requiredTokenGroups": [
        ["activation", "bytes"], ["activation", "gb"], ["activation", "gib"],
        ["activation", "mem"], ["act", "peak", "gb"],
    ],
    "forbiddenTokens": ["per", "layer", "share", "pct", "ratio", "static", "total", "inflight", "multiplier", "mult", "kv"],
    "unitGroup": "bytes",
    "expectedType": "number",
}

DESC_CALC2_ACT_ATTN_SHARE = {
    "name": "actAttnShare",
    "exactPaths": [
        "activation.attnSharePct", "activation.attentionSharePct", "activation.attnShare",
        "memory.attnActivationSharePct", "memory.attnSharePct",
        "attnActivationSharePct", "attnSharePct",
    ],
    "requiredTokenGroups": [["attn", "share"], ["attention", "share"]],
    "forbiddenTokens": ["bytes", "gb"],
    "expectedType": "number",
}

DESC_CALC2_RECOMPUTE_OVERHEAD_PCT = {
    "name": "recomputeOverheadPct",
    "exactPaths": [
        "activation.recomputeFlopOverheadPct", "activation.recomputeOverheadPct",
        "memory.recomputeFlopOverheadPct", "memory.recomputeOverheadPct",
        "mfuBreakdown.recomputeFlopOverheadPct", "mfuBreakdown.recomputeOverheadPct",
        "recomputeFlopOverheadPct", "recomputeOverheadPct",
    ],
    "requiredTokenGroups": [
        ["recompute", "overhead", "pct"], ["recompute", "flop", "pct"],
        ["recompute", "pct"], ["recompute", "overhead"],
    ],
    "forbiddenTokens": ["bytes", "gb", "flops"],
    "expectedType": "number",
}

DESC_CALC2_MFU_BREAKDOWN = {
    "name": "mfuBreakdown",
    "exactPaths": ["mfuBreakdown", "mfu", "stepBreakdown"],
    "requiredTokenGroups": [["mfu", "breakdown"]],
    "forbiddenTokens": [],
    "expectedType": "object",
}

DESC_CALC2_USEFUL_FLOPS = {
    "name": "usefulTrainFlops",
    "exactPaths": ["mfuBreakdown.usefulTrainFlops", "mfuBreakdown.usefulFlops", "usefulTrainFlops"],
    "requiredTokenGroups": [["useful", "flops"]],
    "forbiddenTokens": ["recompute", "pct"],
    "expectedType": "number",
}

DESC_CALC2_RECOMPUTE_FLOPS = {
    "name": "recomputeFlops",
    "exactPaths": ["mfuBreakdown.recomputeFlops", "recomputeFlops"],
    "requiredTokenGroups": [["recompute", "flops"]],
    "forbiddenTokens": ["useful", "pct", "overhead"],
    "expectedType": "number",
}

DESC_CALC2_PP_ACT_MULT = {
    "name": "ppActMult",
    "exactPaths": [
        "pipeline.inFlightMicrobatches", "pipeline.activationPeak",
        "pipeline.inFlightPeak", "pipeline.activationPeakStages",
        "memory.inFlightPeak", "pp.inFlightMicrobatches", "pp.activationPeak",
        "inFlightMicrobatches", "activationPeak", "inFlightPeak", "activationStages",
        "pipeline.activationMultiplier", "pipeline.actMultiplier",
        "pp.activationMultiplier",
        "activationMultiplier", "actMemMultiplier", "activationPeakMultiplier",
    ],
    "requiredTokenGroups": [
        ["in", "flight"], ["activation", "peak"],
        ["activation", "multiplier"], ["activation", "mult"], ["act", "mult"],
    ],
    "forbiddenTokens": ["gb", "gib", "bytes", "mb", "flops"],
    "expectedType": "number",
}

DESC_CALC2_MFU_PCT = {
    "name": "mfuPct",
    "exactPaths": [
        "mfuBreakdown.estimatedMfuPct", "mfuBreakdown.mfuPct", "mfuBreakdown.mfu",
        "estimatedMfuPct", "mfuPct",
    ],
    "requiredTokenGroups": [["mfu", "pct"], ["estimated", "mfu"]],
    "forbiddenTokens": ["bytes", "flops", "time"],
    "expectedType": "number",
}

DESC_CALC3_EXPOSED_KV_MS = {
    "name": "exposedKvMs",
    "exactPaths": [
        "baseLatencies.exposedKvTransferMs", "baseLatencies.kvTransferExposedMs",
        "baseLatencies.effectiveKvTransferMs", "kvTransfer.exposedMs",
        "modes.disaggregated.exposedKvTransferMs", "modes.disaggregated.exposedKvMs",
        "modes.disaggregated.kvTransferMs", "disaggregated.exposedKvMs",
        "exposedKvTransferMs", "exposedKvMs", "kvExposedMs", "tKvExposedMs",
        "baseLatencies.kvTransferMs",
    ],
    "requiredTokenGroups": [
        ["exposed", "kv"], ["effective", "kv", "transfer"], ["kv", "transfer", "ms"],
    ],
    "forbiddenTokens": ["bw", "bytes", "gb"],
    "expectedType": "number",
}

DESC_CALC3_TTFT_MS = {
    "name": "disaggTtftMs",
    "exactPaths": [
        "modes.disaggregated.ttftMs", "modes.disagg.ttftMs",
        "disaggregated.ttftMs", "active.ttftMs", "summary.ttftMs", "ttftMs",
    ],
    "requiredTokenGroups": [["disaggregated", "ttft"], ["disagg", "ttft"]],
    "forbiddenTokens": ["slo", "colocated", "static", "chunk", "chunked"],
    "expectedType": "number",
}

DESC_CALC4_MLA_PREFILL_DECOMPRESSED = {
    "name": "mlaPrefillDecompressed",
    "exactPaths": [
        "attention.mlaPrefillDecompressedFlops", "attention.prefillDecompressedFlops",
        "attention.mlaPrefill.decompressedFlops", "mla.prefillDecompressedFlops",
        "mlaPrefill.decompressedFlops", "mlaPrefillDecompressedFlops",
    ],
    "requiredTokenGroups": [
        ["mla", "prefill", "decompressed"], ["prefill", "decompressed", "flops"],
        ["mla", "prefill", "decomp"],
    ],
    "forbiddenTokens": ["absorbed", "ratio", "bytes"],
    "expectedType": "number",
}

DESC_CALC4_MLA_PREFILL_ABSORBED = {
    "name": "mlaPrefillAbsorbed",
    "exactPaths": [
        "attention.mlaPrefillAbsorbedFlops", "attention.prefillAbsorbedFlops",
        "attention.mlaPrefill.absorbedFlops", "mla.prefillAbsorbedFlops",
        "mlaPrefill.absorbedFlops", "mlaPrefillAbsorbedFlops",
    ],
    "requiredTokenGroups": [
        ["mla", "prefill", "absorbed"], ["prefill", "absorbed", "flops"],
        ["mla", "prefill", "absorb"],
    ],
    "forbiddenTokens": ["decompressed", "ratio", "bytes"],
    "expectedType": "number",
}

DESC_CALC4_MLA_PREFILL_RATIO = {
    "name": "mlaPrefillRatio",
    "exactPaths": [
        "attention.mlaPrefillFlopRatio", "attention.mlaPrefill.flopRatio",
        "mla.prefillFlopRatio", "mla.absorbedToDecompressedRatio", "mlaPrefillFlopRatio",
    ],
    "requiredTokenGroups": [["mla", "prefill", "ratio"], ["absorbed", "decompressed", "ratio"]],
    "forbiddenTokens": ["bytes"],
    "expectedType": "number",
}

DESC_CALC4_MOE_DROPPED_PCT = {
    "name": "moeDroppedPct",
    "exactPaths": [
        "moeRouting.capacity.droppedTokenPct", "moeRouting.tokenChoice.droppedTokenPct",
        "moeRouting.capacityMetrics.droppedTokenPct", "moeRouting.droppedTokenPct",
        "moe.droppedTokenPct", "moe.droppedPct", "droppedTokenPct",
    ],
    "requiredTokenGroups": [
        ["dropped", "token", "pct"], ["drop", "pct"], ["dropped", "pct"], ["dropped", "rate"],
    ],
    "forbiddenTokens": ["dropless", "megablocks"],
    "expectedType": "number",
}

DESC_RLOO_ADV = {
    "name": "rlooAdvantages",
    "exactPaths": ["rloo.advantages", "rlooAdvantages", "rloo.adv"],
    "arrayObjectPaths": [
        {"arrayPath": "rloo.rollouts", "itemFields": ["advantage", "adv", "A"]},
        {"arrayPath": "rollouts", "itemFields": ["rloo.advantage", "rloo.adv", "rloo.A", "rlooAdvantage", "rlooAdv"]},
    ],
    "requiredTokenGroups": [["rloo", "advantages"], ["rloo", "adv"]],
    "forbiddenTokens": ["grpo", "drgrpo", "weight", "token", "cispo"],
    "expectedType": "number[]",
}

DESC_CISPO_GRAD_MULT = {
    "name": "cispoGradMult",
    "exactPaths": [
        "cispo.effectiveGradMult", "cispo.gradMult", "cispo.gradientMult",
        "cispo.gradientMultiplier", "summary.cispoGradMult",
        "cispoEffectiveGradMult", "cispoGradMult",
    ],
    "arrayObjectPaths": [
        {"arrayPath": "rollouts", "itemFields": ["cispo.effectiveGradMult", "cispo.gradMult"], "selectIndex": 0},
    ],
    "requiredTokenGroups": [["cispo", "grad"], ["cispo", "mult"]],
    "forbiddenTokens": ["grpo", "dapo", "weight", "clip", "baseline"],
    "expectedType": "number",
}

DESC_GRPO_CLIPPED_GRAD_MULT = {
    "name": "grpoClippedGradMult",
    "exactPaths": [
        "cispo.grpoGradMult", "cispo.dapoGradMult", "cispo.baselineGradMult",
        "cispo.clippedGrpoGradMult", "cispo.grpoEffectiveGradMult", "grpoClippedGradMult",
    ],
    "requiredTokenGroups": [["cispo", "grpo", "grad"], ["cispo", "dapo", "grad"], ["grpo", "clipped", "grad"]],
    "forbiddenTokens": [],
    "expectedType": "number",
}

DESC_KL_K1 = {
    "name": "klK1",
    "exactPaths": ["klEstimators.k1", "kl.k1", "schulmanKl.k1", "k1"],
    "requiredTokenGroups": [["kl", "k1"], ["schulman", "k1"]],
    "forbiddenTokens": ["k2", "k3"],
    "expectedType": "number",
}

DESC_KL_K2 = {
    "name": "klK2",
    "exactPaths": ["klEstimators.k2", "kl.k2", "schulmanKl.k2", "k2"],
    "requiredTokenGroups": [["kl", "k2"], ["schulman", "k2"]],
    "forbiddenTokens": ["k1", "k3"],
    "expectedType": "number",
}

DESC_KL_K3 = {
    "name": "klK3",
    "exactPaths": ["klEstimators.k3", "kl.k3", "schulmanKl.k3", "k3"],
    "requiredTokenGroups": [["kl", "k3"], ["schulman", "k3"]],
    "forbiddenTokens": ["k1", "k2"],
    "expectedType": "number",
}

DESC_TIS_WEIGHT = {
    "name": "tisWeight",
    "exactPaths": [
        "tis.wTis", "tis.w_tis", "tis.weight", "tis.factor", "tis.truncatedWeight",
        "wTis", "w_tis", "tisWeight", "tisFactor",
    ],
    "requiredTokenGroups": [["tis", "weight"], ["tis", "factor"], ["w", "tis"]],
    "forbiddenTokens": ["cap", "raw", "drift", "unclipped"],
    "expectedType": "number",
}

DESC_CALC6_BREAKEVEN_READS = {
    "name": "breakEvenReads",
    "exactPaths": [
        "cacheEconomics.breakEvenReads", "cacheModel.breakEvenReads",
        "cachePolicy.breakEvenReads", "pricing.breakEvenReads", "provider.breakEvenReads",
        "active.breakEvenReads", "stable.breakEvenReads",
        "writeBreakEvenReads", "breakEvenReads", "breakEvenReadCount",
    ],
    "requiredTokenGroups": [["break", "even", "reads"], ["breakeven", "reads"], ["break", "even"]],
    "forbiddenTokens": ["batch", "tokens"],
    "expectedType": "number",
}

DESC_SPEC_EXPECTED_TOKENS = {
    "name": "specExpectedTokens",
    "exactPaths": [
        "expectedAcceptedTokens", "expectedTokens", "eTau", "E_tau",
        "expectedTau", "meanAcceptedTokens", "acceptance.expectedTokens",
        "speculative.expectedAcceptedTokens", "speculative.eTau",
        "speculation.expectedAcceptedTokens", "metrics.expectedAcceptedTokens",
        "metrics.eTau", "summary.expectedAcceptedTokens",
    ],
    "requiredTokenGroups": [
        ["expected", "accepted"], ["expected", "tau"], ["e", "tau"], ["expected", "tokens"],
    ],
    "forbiddenTokens": ["tree", "rate", "alpha", "curve", "ratio", "cost", "draft"],
    "expectedType": "number",
}

DESC_SPEC_SPEEDUP = {
    "name": "specSpeedup",
    "exactPaths": [
        "speedup", "netSpeedup", "effectiveSpeedup", "speculativeSpeedup", "currentSpeedup",
        "current.speedup", "active.speedup", "summary.speedup", "atBatch.speedup",
        "metrics.speedup", "speculative.speedup",
    ],
    "requiredTokenGroups": [["net", "speedup"], ["spec", "speedup"], ["effective", "speedup"], ["speedup"]],
    "forbiddenTokens": ["peak", "max", "asymptotic", "curve", "base", "min", "theoretical", "limit", "array"],
    "expectedType": "number",
}

DESC_SPEC_BREAK_EVEN_BATCH = {
    "name": "specBreakEvenBatch",
    "exactPaths": [
        "breakEvenBatch", "breakEvenBatchSize", "bBreakEven", "B_break_even",
        "bBe", "B_be", "breakevenBatch", "breakEven.batch",
        "summary.breakEvenBatch", "metrics.breakEvenBatch",
    ],
    "requiredTokenGroups": [
        ["break", "even", "batch"], ["breakeven", "batch"], ["b", "be"], ["break", "even"],
    ],
    "forbiddenTokens": ["curve", "pct", "warning", "reads"],
    "expectedType": "number|null",
}

DESC_SPEC_BASE_TPOT_MS = {
    "name": "specBaseTpotMs",
    "exactPaths": ["baseTpotMs", "baselineTpotMs", "tBaseMs", "current.baseTpotMs"],
    "requiredTokenGroups": [["base", "tpot"], ["baseline", "tpot"]],
    "forbiddenTokens": ["spec", "eff", "effective", "curve"],
    "expectedType": "number",
}

DESC_SPEC_EFF_TPOT_MS = {
    "name": "specEffTpotMs",
    "exactPaths": ["specEffectiveTpotMs", "effectiveTpotMs", "specTpotMs", "current.specTpotMs"],
    "requiredTokenGroups": [["effective", "tpot"], ["spec", "tpot"]],
    "forbiddenTokens": ["base", "baseline", "curve"],
    "expectedType": "number",
}

DESC_COMM_RING_US = {
    "name": "commRingUs",
    "exactPaths": [
        "algorithms.ring.latencyUs", "ring.latencyUs", "ring.timeUs",
        "ringLatencyUs", "ringUs", "algorithms.ring.latencyMs", "ring.latencyMs",
    ],
    "requiredTokenGroups": [["ring", "latency"], ["ring", "us"]],
    "forbiddenTokens": ["bw", "bus", "alg", "crossover", "tree", "sharp", "nvls"],
    "unitGroup": "time_us",
    "expectedType": "number",
}

DESC_COMM_RING_BUSBW = {
    "name": "commRingBusBw",
    "exactPaths": [
        "algorithms.ring.busBwGBs", "algorithms.ring.busBwGBps", "algorithms.ring.busBw",
        "ring.busBwGBs", "ring.busBwGBps", "ring.busBw",
        "ringBusBwGBs", "ringBusBwGBps", "ringBusBw",
    ],
    "requiredTokenGroups": [["ring", "bus", "bw"]],
    "forbiddenTokens": ["alg", "tree", "sharp", "nvls", "latency", "us"],
    "expectedType": "number",
}

DESC_COMM_TREE_US = {
    "name": "commTreeUs",
    "exactPaths": [
        "algorithms.tree.latencyUs", "tree.latencyUs", "tree.timeUs",
        "treeLatencyUs", "treeUs", "algorithms.tree.latencyMs", "tree.latencyMs",
    ],
    "requiredTokenGroups": [["tree", "latency"], ["tree", "us"]],
    "forbiddenTokens": ["bw", "bus", "alg", "crossover", "ring", "sharp", "nvls"],
    "unitGroup": "time_us",
    "expectedType": "number",
}

DESC_COMM_SHARP_US = {
    "name": "commSharpUs",
    "exactPaths": [
        "algorithms.sharp.latencyUs", "algorithms.nvls.latencyUs", "algorithms.nvlsSharp.latencyUs",
        "sharp.latencyUs", "nvls.latencyUs", "nvlsSharp.latencyUs",
        "sharpLatencyUs", "sharpUs", "nvlsLatencyUs", "nvlsUs",
        "algorithms.sharp.latencyMs", "sharp.latencyMs",
    ],
    "requiredTokenGroups": [["sharp", "latency"], ["sharp", "us"], ["nvls", "latency"], ["nvls", "us"]],
    "forbiddenTokens": ["bw", "bus", "alg", "crossover", "ring", "tree"],
    "unitGroup": "time_us",
    "expectedType": "number",
}

DESC_COMM_SHARP_BUSBW = {
    "name": "commSharpBusBw",
    "exactPaths": [
        "algorithms.sharp.busBwGBs", "algorithms.sharp.busBwGBps", "algorithms.nvls.busBwGBs",
        "algorithms.nvls.busBwGBps", "sharp.busBwGBs", "sharp.busBwGBps", "sharp.busBw",
        "nvls.busBwGBs", "nvls.busBwGBps", "sharpBusBwGBs", "sharpBusBwGBps", "sharpBusBw",
    ],
    "requiredTokenGroups": [["sharp", "bus", "bw"], ["nvls", "bus", "bw"]],
    "forbiddenTokens": ["alg", "ring", "tree", "latency", "us"],
    "expectedType": "number",
}

DESC_COMM_CROSSOVER_MB = {
    "name": "commCrossoverMB",
    "exactPaths": [
        "crossoverMB", "ringTreeCrossoverMB", "mStarMB", "crossover.sizeMB",
        "crossover.messageMB", "crossoverSizeMB", "crossoverBytes", "mStarBytes",
    ],
    "requiredTokenGroups": [["crossover", "mb"], ["m", "star"], ["crossover", "size"]],
    "forbiddenTokens": ["us", "ms", "bw"],
    "unitGroup": "bytes",
    "expectedType": "number",
}

DESC_COMM_EFF_COMPUTE_MS = {
    "name": "commEffComputeMs",
    "exactPaths": [
        "overlap.effectiveComputeMs", "effectiveComputeMs", "computeEffMs",
        "overlap.computeEffMs", "effectiveComputeTimeMs", "overlap.tCompEffMs",
        "overlap.effectiveComputeUs", "effectiveComputeUs",
    ],
    "requiredTokenGroups": [["effective", "compute"], ["compute", "eff"]],
    "forbiddenTokens": ["comm", "exposed", "step", "tax", "pct", "ratio"],
    "unitGroup": "time_us",
    "expectedType": "number",
}

DESC_COMM_A2A_DEEPEP_US = {
    "name": "commA2aDeepepUs",
    "exactPaths": [
        "alltoall.deepepIbgda.latencyUs", "alltoall.deepep_ibgda.latencyUs", "alltoall.deepep.latencyUs",
        "transports.deepep_ibgda.latencyUs", "transports.deepepIbgda.latencyUs",
        "backends.deepep_ibgda.latencyUs", "deepepIbgdaUs", "deepepUs", "deepepLatencyUs",
    ],
    "requiredTokenGroups": [["deepep", "latency"], ["deepep", "us"]],
    "forbiddenTokens": ["bw", "bus", "uccl", "nccl", "roce"],
    "unitGroup": "time_us",
    "expectedType": "number",
}

DESC_COMM_A2A_UCCL_US = {
    "name": "commA2aUcclUs",
    "exactPaths": [
        "alltoall.ucclEp.latencyUs", "alltoall.uccl_ep.latencyUs", "alltoall.uccl.latencyUs",
        "transports.uccl_ep.latencyUs", "transports.ucclEp.latencyUs",
        "backends.uccl_ep.latencyUs", "ucclEpUs", "ucclUs", "ucclLatencyUs",
    ],
    "requiredTokenGroups": [["uccl", "latency"], ["uccl", "us"]],
    "forbiddenTokens": ["bw", "bus", "deepep", "nccl", "roce"],
    "unitGroup": "time_us",
    "expectedType": "number",
}

DESC_COMM_A2A_NCCL_US = {
    "name": "commA2aNcclUs",
    "exactPaths": [
        "alltoall.ncclA2a.latencyUs", "alltoall.nccl_a2a.latencyUs", "alltoall.nccl.latencyUs",
        "transports.nccl_a2a.latencyUs", "transports.ncclA2a.latencyUs",
        "backends.nccl_a2a.latencyUs", "ncclA2aUs", "ncclLatencyUs",
    ],
    "requiredTokenGroups": [["nccl", "a2a", "latency"], ["nccl", "a2a", "us"], ["nccl", "latency"]],
    "forbiddenTokens": ["bw", "bus", "deepep", "uccl", "roce", "ring", "tree", "sharp"],
    "unitGroup": "time_us",
    "expectedType": "number",
}

DESC_COMM_A2A_ROCE_US = {
    "name": "commA2aRoceUs",
    "exactPaths": [
        "alltoall.rocev2Ecmp.latencyUs", "alltoall.rocev2_ecmp.latencyUs", "alltoall.roce.latencyUs",
        "transports.rocev2_ecmp.latencyUs", "transports.rocev2Ecmp.latencyUs",
        "backends.rocev2_ecmp.latencyUs", "roceEcmpUs", "rocev2EcmpUs", "roceLatencyUs",
    ],
    "requiredTokenGroups": [["rocev2", "latency"], ["roce", "latency"], ["roce", "us"], ["ecmp", "latency"]],
    "forbiddenTokens": ["bw", "bus", "deepep", "uccl", "nccl"],
    "unitGroup": "time_us",
    "expectedType": "number",
}

DESC_AGENT_P_TASK = {
    "name": "agentPTask",
    "exactPaths": [
        "reliability.active.pTask", "reliability.pTask", "reliability.taskSuccessProb",
        "reliability.taskSuccessRate", "passK.pTask", "active.pTask",
        "pTask", "p_task", "taskSuccessProb", "taskPassRate",
    ],
    "requiredTokenGroups": [["p", "task"], ["task", "pass"], ["task", "success"]],
    "forbiddenTokens": ["unconstrained", "constrained", "req", "target", "step", "curve", "judge", "delta", "lift"],
    "unitGroup": "pct",
    "expectedType": "number",
}

DESC_AGENT_PASS_AT_K = {
    "name": "agentPassAtK",
    "exactPaths": [
        "reliability.active.passAtKPct", "reliability.active.passAtK",
        "reliability.passAtKPct", "reliability.passAtK",
        "passK.passAtKPct", "passK.passAtK", "active.passAtKPct", "active.passAtK",
        "passAtKPct", "passAtK", "pass_at_k",
    ],
    "requiredTokenGroups": [["pass", "at", "k"]],
    "forbiddenTokens": ["pow", "power", "hat", "caret", "curve", "unconstrained", "constrained", "lift", "delta"],
    "unitGroup": "pct",
    "expectedType": "number",
}

DESC_AGENT_PASS_POW_K = {
    "name": "agentPassPowK",
    "exactPaths": [
        "reliability.active.passPowKPct", "reliability.active.passPowK",
        "reliability.passPowKPct", "reliability.passPowK", "reliability.passCaretK",
        "reliability.passHatK", "reliability.passPowerK",
        "passK.passPowKPct", "passK.passPowK", "active.passPowKPct", "active.passPowK",
        "passPowKPct", "passPowK", "pass_pow_k", "passHatK", "passCaretK",
    ],
    "requiredTokenGroups": [["pass", "pow"], ["pass", "hat"], ["pass", "caret"], ["pass", "power"]],
    "forbiddenTokens": ["at", "curve", "lift", "ratio", "delta", "unconstrained", "constrained"],
    "unitGroup": "pct",
    "expectedType": "number",
}

DESC_AGENT_P_STEP_REQ = {
    "name": "agentPStepReq",
    "exactPaths": [
        "reliability.pStepReqPct", "reliability.pStepReq",
        "reliability.requiredStepAcc", "reliability.requiredStepReliability",
        "passK.pStepReqPct", "passK.pStepReq",
        "pStepReqPct", "pStepReq", "requiredStepAcc", "requiredStepReliability",
    ],
    "requiredTokenGroups": [["step", "req"], ["required", "step"]],
    "forbiddenTokens": ["curve", "cost"],
    "unitGroup": "pct",
    "expectedType": "number",
}

DESC_JUDGE_PO = {
    "name": "judgePo",
    "exactPaths": [
        "judge.poPct", "judge.po", "judge.pO", "judge.p_o", "judge.observedAgreement",
        "calibration.poPct", "calibration.po", "calibration.pO", "calibration.p_o", "calibration.observedAgreement",
        "judgeCalibration.poPct", "judgeCalibration.po", "judgeCalibration.pO", "judgeCalibration.p_o", "judgeCalibration.observedAgreement",
        "poPct", "po", "pO", "p_o", "observedAgreement",
    ],
    "requiredTokenGroups": [
        ["observed", "agreement"],
        ["judge", "po"], ["calibration", "po"],
        ["judge", "p", "o"], ["calibration", "p", "o"],
    ],
    "forbiddenTokens": ["expected", "chance", "kappa"],
    "unitGroup": "pct",
    "expectedType": "number",
}

DESC_JUDGE_PE = {
    "name": "judgePe",
    "exactPaths": [
        "judge.pePct", "judge.pe", "judge.pE", "judge.p_e", "judge.chanceAgreement", "judge.expectedAgreement",
        "calibration.pePct", "calibration.pe", "calibration.pE", "calibration.p_e", "calibration.chanceAgreement",
        "judgeCalibration.pePct", "judgeCalibration.pe", "judgeCalibration.pE", "judgeCalibration.p_e", "judgeCalibration.chanceAgreement", "judgeCalibration.expectedAgreement",
        "pePct", "pe", "pE", "p_e", "chanceAgreement", "expectedAgreement",
    ],
    "requiredTokenGroups": [
        ["chance", "agreement"], ["expected", "agreement"],
        ["judge", "pe"], ["calibration", "pe"],
        ["judge", "p", "e"], ["calibration", "p", "e"],
    ],
    "forbiddenTokens": ["observed", "kappa"],
    "unitGroup": "pct",
    "expectedType": "number",
}

DESC_JUDGE_KAPPA = {
    "name": "judgeKappa",
    "exactPaths": [
        "judge.kappa", "judge.cohensKappa", "judge.cohenKappa",
        "calibration.kappa", "calibration.cohensKappa", "calibration.cohenKappa",
        "judgeCalibration.kappa", "judgeCalibration.cohensKappa", "judgeCalibration.cohenKappa",
        "cohensKappa", "cohenKappa", "kappa",
    ],
    "requiredTokenGroups": [["kappa"]],
    "forbiddenTokens": ["tier", "label", "band", "text", "warning"],
    "expectedType": "number",
}

DESC_JUDGE_SENS = {
    "name": "judgeSens",
    "exactPaths": [
        "judge.sensitivityPct", "judge.sensitivity", "judge.sens",
        "calibration.sensitivityPct", "calibration.sensitivity", "calibration.sens",
        "judgeCalibration.sensitivityPct", "judgeCalibration.sensitivity", "judgeCalibration.sens",
        "sensitivityPct", "sensitivity", "sens",
    ],
    "requiredTokenGroups": [["sensitivity"], ["judge", "sens"], ["calibration", "sens"]],
    "forbiddenTokens": ["specificity", "spec"],
    "unitGroup": "pct",
    "expectedType": "number",
}

DESC_JUDGE_SPEC = {
    "name": "judgeSpec",
    "exactPaths": [
        "judge.specificityPct", "judge.specificity", "judge.spec",
        "calibration.specificityPct", "calibration.specificity", "calibration.spec",
        "judgeCalibration.specificityPct", "judgeCalibration.specificity", "judgeCalibration.spec",
        "specificityPct", "specificity", "spec",
    ],
    "requiredTokenGroups": [["specificity"], ["judge", "spec"], ["calibration", "spec"]],
    "forbiddenTokens": ["sensitivity", "sens"],
    "unitGroup": "pct",
    "expectedType": "number",
}

DESC_JUDGE_THETA_CORR = {
    "name": "judgeThetaCorr",
    "exactPaths": [
        "judge.thetaCorrPct", "judge.thetaCorr", "judge.thetaHatPct", "judge.thetaHat", "judge.theta_hat",
        "judge.roganGladen", "judge.correctedPassRate",
        "calibration.thetaCorrPct", "calibration.thetaCorr", "calibration.thetaHatPct", "calibration.thetaHat", "calibration.theta_hat",
        "calibration.roganGladen", "calibration.correctedPassRate",
        "judgeCalibration.thetaCorrPct", "judgeCalibration.thetaCorr", "judgeCalibration.thetaHatPct", "judgeCalibration.thetaHat", "judgeCalibration.theta_hat",
        "judgeCalibration.roganGladen", "judgeCalibration.correctedPassRate",
        "thetaCorrPct", "thetaCorr", "thetaHatPct", "thetaHat", "theta_hat",
        "roganGladen", "roganGladenRate", "correctedPassRate",
    ],
    "requiredTokenGroups": [
        ["theta", "corr"], ["theta", "hat"], ["rogan", "gladen"],
        ["corrected", "pass"], ["corrected", "rate"], ["corrected", "prevalence"],
    ],
    "forbiddenTokens": ["raw", "unlabeled", "warning", "error"],
    "unitGroup": "pct",
    "expectedType": "number",
}


def calc1_ridge_value(root_dir: Path, gpu: str, precision: str) -> float:
    """Call calcRooflineAndMemory for a GPU & precision, retrying once with uppercase enum if ignored."""
    data = calc_call(
        root_dir,
        "calcRooflineAndMemory",
        calc1_params(gpu=gpu, model="llama3_70b", precision=precision.lower()),
        extract=[DESC_RIDGE_POINT],
    )
    _, val = require_extracted(data, "ridgePoint")
    if precision.lower() != "bf16":
        bf16_data = calc_call(
            root_dir,
            "calcRooflineAndMemory",
            calc1_params(gpu=gpu, model="llama3_70b", precision="bf16"),
            extract=[DESC_RIDGE_POINT],
        )
        _, bf16_val = require_extracted(bf16_data, "ridgePoint")
        if abs(val - bf16_val) <= max(abs(bf16_val) * 0.001, 1e-9):
            upper_params = calc1_params(gpu=gpu, model="llama3_70b", precision=precision.lower())
            upper_params.update(
                {
                    "precision": precision.upper(),
                    "weightPrecision": precision.upper(),
                    "dtype": precision.upper(),
                    "kvPrecision": precision.upper(),
                    "kvDtype": precision.upper(),
                }
            )
            data2 = calc_call(
                root_dir,
                "calcRooflineAndMemory",
                upper_params,
                extract=[DESC_RIDGE_POINT],
            )
            _, val = require_extracted(data2, "ridgePoint")
    return float(val)


def determine_rl_group_scale(grpo_o2_weight: float, group_size: int = 4) -> float:
    """Enforce consistent 1/G scaling rule (Survey 3 §8.1 A_i/|o_i| vs §3 A_i/(G*|o_i|))."""
    expected_unscaled = -0.00577350269
    if abs(grpo_o2_weight - expected_unscaled) <= abs(expected_unscaled) * 0.005:
        return 1.0
    if abs(grpo_o2_weight * group_size - expected_unscaled) <= abs(expected_unscaled) * 0.005:
        return float(group_size)
    raise AssertionError(
        f"GRPO o2 per-token weight {grpo_o2_weight} matches neither A_i/|o_i| ({expected_unscaled:.6f}) "
        f"nor A_i/(G*|o_i|) ({expected_unscaled / group_size:.6f}) within ±0.5%"
    )


# ---------------------------------------------------------------------------
# Live Browser LabInteractor (Contract-scoped, non-vacuous)
# ---------------------------------------------------------------------------

HUB_LAB_MOUNT_SELECTOR = (
    '#chapter-content .lab-mount, '
    '#chapter-content [role="tabpanel"]:has(.lab-card), '
    '#chapter-content .lab-card'
)


def _visible_selector(selector: str) -> str:
    parts = [p.strip() for p in selector.split(",") if p.strip()]
    out: list[str] = []
    for p in parts:
        if ":visible" in p:
            out.append(p)
        elif ":has(" in p:
            idx = p.index(":has(")
            out.append(f"{p[:idx]}:visible{p[idx:]}")
        else:
            out.append(f"{p}:visible")
    return ", ".join(out)


def _resolve_visible_mount(page: Any, mount_selector: str, *, timeout: int = 5000) -> Any:
    """Wait until at least one selector branch matches a visible element, then pick in strict priority order."""
    combined = _visible_selector(mount_selector)
    page.locator(combined).first.wait_for(state="visible", timeout=timeout)
    parts = [p.strip() for p in mount_selector.split(",") if p.strip()]
    for part in parts:
        loc = page.locator(_visible_selector(part))
        if loc.count() > 0:
            return loc.first
    return page.locator(combined).first


def get_visible_lab_mount(
    page: Any,
    mount_selector: str = HUB_LAB_MOUNT_SELECTOR,
    *,
    timeout: int = 5000,
) -> tuple[Any, str]:
    """Locate the currently visible lab mount (supporting .lab-mount, [role=tabpanel], or .lab-card hubs)."""
    mount = _resolve_visible_mount(page, mount_selector, timeout=timeout)
    detected = mount.evaluate(
        """(el) => {
            const direct = (el.getAttribute('data-lab') || '').trim();
            if (direct) return direct;
            const child = el.querySelector('.lab-card[data-lab], [data-lab]');
            if (child) {
                const v = (child.getAttribute('data-lab') || '').trim();
                if (v) return v;
            }
            const anc = el.closest('[role="tabpanel"][data-lab], .lab-mount[data-lab]');
            return anc ? (anc.getAttribute('data-lab') || '').trim() : '';
        }"""
    )
    return mount, str(detected)


def detect_active_hub_lab_id(page: Any, clicked_tab: Any, mount: Any) -> str:
    """Dynamically determine which canonical lab ID is active on #labs without assuming tab order."""
    candidates: list[str] = []
    for loc in (mount, clicked_tab):
        if loc is None:
            continue
        attrs = loc.evaluate(
            """(el) => {
                const cardLab = el.querySelector('.lab-card[data-lab]');
                const childLab = cardLab || el.querySelector('[data-lab]');
                const ancPanel = el.closest('[role="tabpanel"][data-lab]');
                const ancMount = el.closest('.lab-mount[data-lab]');
                const dataLabCandidates = [
                    el.getAttribute('data-lab') || '',
                    el.getAttribute('data-lab-id') || '',
                    el.getAttribute('data-lab-tab') || '',
                    el.getAttribute('data-lab-widget') || '',
                    cardLab ? (cardLab.getAttribute('data-lab') || cardLab.getAttribute('data-lab-widget') || '') : '',
                    childLab ? (childLab.getAttribute('data-lab') || childLab.getAttribute('data-lab-widget') || '') : '',
                    ancPanel ? (ancPanel.getAttribute('data-lab') || '') : '',
                    ancMount ? (ancMount.getAttribute('data-lab') || '') : '',
                ];
                const dataTargetCandidates = [
                    el.getAttribute('data-target') || '',
                    el.getAttribute('data-tab') || '',
                    el.getAttribute('aria-controls') || '',
                    ancPanel ? (ancPanel.id || '') : '',
                ];
                return {
                    dataLabCandidates,
                    dataTargetCandidates,
                    id: el.id || '',
                    text: (el.innerText || el.textContent || '').trim().slice(0, 200),
                };
            }"""
        )
        for raw in (*attrs["dataLabCandidates"], *attrs["dataTargetCandidates"], attrs["id"]):
            s = (raw or "").strip().lower()
            if not s:
                continue
            for lid in REQUIRED_LAB_IDS:
                if s == lid or lid in s:
                    return lid
        candidates.append(attrs["text"])

    joined = " ".join(candidates)
    patterns: list[tuple[str, str]] = [
        (r"lab-?sampling|lab\s*0a|采样分布|temperature.*min-?p|香农熵", "lab-sampling"),
        (r"lab-?kv-?trace|lab\s*0b|kv\s*cache\s*步进|张量形状.*kv|prefill.*decode.*步进", "lab-kv-trace"),
        (r"lab-?rag|lab\s*11|rag.*长上下文|hnsw.*长上下文|分块检索", "lab-rag"),
        (r"react|stepper|轨迹|推演|harness.*step", "react-stepper"),
        (r"calc[- ]?7|speculat|投机解码|推测解码|eagle|magicdec|break[- ]?even", "calc-7"),
        (r"calc[- ]?8|collect|集合通信|allreduce|alltoall|nvls|deepep|uccl|alpha[- ]?beta|α-β", "calc-8"),
        (r"calc[- ]?9|reliab|pass\^|pass@|cohen|kappa|rogan|gladen|judge.*校准|可靠性.*评测", "calc-9"),
        (r"calc[- ]?1|roofline|屋顶线|显存.*估", "calc-1"),
        (r"calc[- ]?2|5d|3d/5d|并行|parallel", "calc-2"),
        (r"calc[- ]?3|pd\s*分离|disagg|时间线", "calc-3"),
        (r"calc[- ]?4|rope|yarn|moe|吸收", "calc-4"),
        (r"calc[- ]?5|reasoning\s*rl|grpo|gspo|dapo|强化学习", "calc-5"),
        (r"calc[- ]?6|context|上下文.*经济|缓存经济|cache.*econ", "calc-6"),
    ]
    for pat, lid in patterns:
        if re.search(pat, joined, re.I):
            return lid
    return "unknown-lab"


def assert_lab_mounted(page: Any, mount_selector: str, lab_id: str) -> Any:
    """Stage A: Assert genuine interactive mount inside a contracted visible lab slot or hub container."""
    mount = _resolve_visible_mount(page, mount_selector, timeout=5000)
    if mount_selector == HUB_LAB_MOUNT_SELECTOR:
        vis_cards = page.locator("#chapter-content .lab-card:visible").count()
        assert vis_cards == 1, (
            f"[{lab_id}] Expected exactly 1 visible .lab-card in #labs hub, got {vis_cards}"
        )
    info = mount.evaluate(
        """(el, labId) => {
            const rect = el.getBoundingClientRect();
            const cards = el.classList.contains('lab-card') ? [el] : Array.from(el.querySelectorAll('.lab-card'));
            const controlsWrap = el.querySelector('.lab-controls') || el;
            const visibleControls = Array.from(
                controlsWrap.querySelectorAll('select, input:not([type="hidden"]), button, [role="tab"]')
            ).filter(c => {
                const st = getComputedStyle(c);
                const r = c.getBoundingClientRect();
                return st.display !== 'none' && st.visibility !== 'hidden' && r.width > 0 && r.height > 0;
            });
            const metricsEl = el.querySelector('.lab-metrics');
            const metricsText = metricsEl ? metricsEl.innerText.trim() : '';
            const vizEl = el.querySelector('.lab-viz');
            const vizRect = vizEl ? vizEl.getBoundingClientRect() : null;
            let svgCount = 0;
            let svgPrimitives = 0;
            const badSvgAttrs = [];
            const numAttrs = ['d', 'x', 'y', 'width', 'height', 'cx', 'cy', 'r', 'x1', 'y1', 'x2', 'y2', 'points', 'transform'];
            for (const node of el.querySelectorAll('svg *')) {
                for (const attr of numAttrs) {
                    const val = node.getAttribute(attr);
                    if (val && /\\b(?:NaN|undefined|Infinity)(?:\\b|(?=(?:[xmsKMBGT]|ms|px|GB|GiB|KiB|MiB|FLOPs)))/.test(val)) {
                        badSvgAttrs.push(`${node.tagName}.${attr}=${val}`);
                    }
                }
            }
            if (vizEl) {
                const svgs = vizEl.querySelectorAll('svg');
                svgCount = svgs.length;
                const prims = vizEl.querySelectorAll('svg rect, svg path, svg circle, svg line, svg polygon, svg polyline');
                svgPrimitives = prims.length;
            }
            const structuredVizCount = vizEl
                ? vizEl.querySelectorAll('table tr, .step-card, .bar, [data-step], li, div').length
                : 0;
            const primaryCard = cards[0] || el;
            const nonEmptyCardChildren = Array.from(primaryCard.children).filter(ch => {
                const st = getComputedStyle(ch);
                const r = ch.getBoundingClientRect();
                return st.display !== 'none' && st.visibility !== 'hidden'
                    && r.width > 0 && r.height > 0
                    && (ch.innerText || ch.textContent || '').trim().length > 0;
            }).length;
            const nonControlNodes = Array.from(
                primaryCard.querySelectorAll('div, section, article, ul, ol, li, p, pre, blockquote, table, dl, h3, h4')
            ).filter(node => {
                if (node.closest('.lab-controls') || node.querySelector('.lab-controls')) return false;
                const st = getComputedStyle(node);
                const r = node.getBoundingClientRect();
                return st.display !== 'none' && st.visibility !== 'hidden'
                    && r.width > 0 && r.height > 0
                    && (node.innerText || node.textContent || '').trim().length > 0;
            });
            const nonControlText = nonControlNodes
                .filter(n => !nonControlNodes.some(other => other !== n && other.contains(n)))
                .map(n => (n.innerText || n.textContent || '').trim())
                .join(' ')
                .trim();
            return {
                width: rect.width,
                height: rect.height,
                cardCount: cards.length,
                controlCount: visibleControls.length,
                hasMetrics: !!metricsEl,
                metricsText,
                vizRect: vizRect ? { width: vizRect.width, height: vizRect.height } : null,
                svgCount,
                svgPrimitives,
                badSvgAttrs,
                structuredVizCount,
                nonEmptyCardChildren,
                nonControlContentNodes: nonControlNodes.length,
                nonControlText,
                fullText: el.innerText.trim(),
            };
        }""",
        lab_id,
    )
    assert info["width"] >= 240 and info["height"] >= 150, (
        f"[{lab_id}] Mount too small: {info['width']}x{info['height']}"
    )
    assert info["cardCount"] == 1, (
        f"[{lab_id}] Expected exactly 1 .lab-card inside {mount_selector}, got {info['cardCount']}"
    )
    assert info["controlCount"] >= 2, (
        f"[{lab_id}] Expected >= 2 visible interactive controls, got {info['controlCount']}"
    )
    assert not INVALID_VALUE_RE.search(info["fullText"]), (
        f"[{lab_id}] Invalid token (NaN/undefined/Infinity) in lab text: {info['fullText'][:300]}"
    )
    assert not info["badSvgAttrs"], f"[{lab_id}] Invalid SVG attributes: {info['badSvgAttrs'][:5]}"

    if lab_id != "react-stepper":
        assert info["hasMetrics"] and info["metricsText"], f"[{lab_id}] Missing visible .lab-metrics text"
        assert re.search(r"\d+(?:\.\d+)?", info["metricsText"]), (
            f"[{lab_id}] .lab-metrics contains no numeric values: {info['metricsText'][:200]}"
        )

    if info["vizRect"] is not None:
        assert info["vizRect"]["width"] >= 200 and info["vizRect"]["height"] >= 60, (
            f"[{lab_id}] .lab-viz bounding box too small: {info['vizRect']}"
        )
        if info["svgCount"] > 0:
            assert info["svgPrimitives"] >= 2, (
                f"[{lab_id}] .lab-viz SVG has too few primitives ({info['svgPrimitives']})"
            )
        else:
            assert info["structuredVizCount"] >= 1, (
                f"[{lab_id}] .lab-viz has neither SVG nor structured visual elements"
            )
    else:
        assert lab_id == "react-stepper", f"[{lab_id}] Missing .lab-viz container"
        assert len(info["fullText"].strip()) >= 80, (
            f"[{lab_id}] Missing .lab-viz and rendered text too short ({len(info['fullText'].strip())} chars < 80)"
        )
        assert info["nonEmptyCardChildren"] >= 2 or info["nonControlContentNodes"] >= 2, (
            f"[{lab_id}] Missing .lab-viz and fewer than 2 structured non-empty child elements inside .lab-card "
            f"(direct={info['nonEmptyCardChildren']}, content={info['nonControlContentNodes']})"
        )
        assert info["nonControlContentNodes"] >= 1 and len(info["nonControlText"].strip()) >= 40, (
            f"[{lab_id}] Missing .lab-viz and insufficient non-control trajectory step content "
            f"(nodes={info['nonControlContentNodes']}, chars={len(info['nonControlText'].strip())})"
        )
    return mount


def capture_lab_snapshot(mount: Any) -> dict[str, Any]:
    """Stage B: Capture deterministic metrics, numbers, and SVG geometry snapshot."""
    snap = mount.evaluate(
        """(el) => {
            const norm = s => (s || '').replace(/\\s+/g, ' ').trim();
            const metricsEl = el.querySelector('.lab-metrics');
            const metricsText = norm(metricsEl ? metricsEl.innerText : el.innerText);
            const fullText = norm(el.innerText);
            const numMatches = metricsText.match(/-?\\d+(?:,\\d{3})*(?:\\.\\d+)?/g) || [];
            const metricsNumbers = numMatches.map(n => parseFloat(n.replace(/,/g, ''))).filter(Number.isFinite);
            const vizEl = el.querySelector('.lab-viz');
            const geom = [];
            const invalidTokens = [];
            const badRe = /\\b(?:NaN|undefined|Infinity)(?:\\b|(?=(?:[xmsKMBGT]|ms|px|GB|GiB|KiB|MiB|FLOPs)))|\\[object Object\\]/;
            if (badRe.test(fullText)) invalidTokens.push('text:' + fullText.match(badRe)[0]);
            if (vizEl) {
                const attrs = ['x', 'y', 'width', 'height', 'cx', 'cy', 'r', 'd', 'points', 'x1', 'y1', 'x2', 'y2', 'transform'];
                for (const node of vizEl.querySelectorAll('svg *')) {
                    const tag = node.tagName.toLowerCase();
                    if (['rect', 'path', 'circle', 'line', 'polygon', 'polyline', 'text'].includes(tag)) {
                        const parts = [tag];
                        for (const a of attrs) {
                            const v = node.getAttribute(a);
                            if (v !== null) {
                                if (badRe.test(v)) invalidTokens.push(`${tag}.${a}=${v}`);
                                parts.push(`${a}=${v}`);
                            }
                        }
                        if (tag === 'text') parts.push(`t=${norm(node.textContent)}`);
                        geom.push(parts.join('|'));
                    }
                }
                if (geom.length === 0) {
                    geom.push('vizText:' + norm(vizEl.innerText));
                }
            }
            return {
                metrics_text: metricsText,
                metrics_numbers: metricsNumbers,
                viz_geometry: geom.join(';'),
                full_text: fullText,
                invalid_tokens: invalidTokens,
                has_svg: !!(vizEl && vizEl.querySelector('svg')),
            };
        }"""
    )
    return snap


def select_option_matching(
    mount: Any,
    option_regex: str,
    *,
    select_label_regex: str | None = None,
) -> bool:
    """Select first visible <option> matching option_regex inside mount."""
    match = mount.evaluate(
        """(el, args) => {
            const optRe = new RegExp(args.optRe, 'i');
            const lblRe = args.lblRe ? new RegExp(args.lblRe, 'i') : null;
            const selects = Array.from(el.querySelectorAll('select'));
            const diag = [];
            for (let i = 0; i < selects.length; i++) {
                const sel = selects[i];
                const st = getComputedStyle(sel);
                const r = sel.getBoundingClientRect();
                if (st.display === 'none' || st.visibility === 'hidden' || r.width === 0) continue;
                const labelEl = sel.id ? el.querySelector(`label[for="${CSS.escape(sel.id)}"]`) : sel.closest('label');
                const labelText = (labelEl ? labelEl.textContent : '') + ' ' + (sel.getAttribute('aria-label') || '') + ' ' + (sel.name || '') + ' ' + (sel.dataset.param || '');
                const opts = Array.from(sel.options).map(o => ({ value: o.value, text: o.textContent.trim(), disabled: o.disabled }));
                diag.push({ index: i, labelText: labelText.trim(), opts });
                if (lblRe && !lblRe.test(labelText)) continue;
                for (const o of opts) {
                    if (o.disabled) continue;
                    if (optRe.test(o.value) || optRe.test(o.text)) {
                        return { found: true, index: i, value: o.value, current: sel.value, diag };
                    }
                }
            }
            return { found: false, diag };
        }""",
        {"optRe": option_regex, "lblRe": select_label_regex},
    )
    if not match["found"]:
        raise AssertionError(
            f"No visible <select> option matching /{option_regex}/i (label={select_label_regex}). "
            f"Available selects: {match['diag']}"
        )
    sel_loc = mount.locator("select").nth(match["index"])
    sel_loc.select_option(value=match["value"])
    return True


def mutate_any_select(mount: Any, *, index: int = 0) -> bool:
    """Switch the `index`-th visible enabled <select> with >=2 options to a different option."""
    info = mount.evaluate(
        """(el, targetIdx) => {
            const selects = Array.from(el.querySelectorAll('select'));
            let seen = 0;
            for (let i = 0; i < selects.length; i++) {
                const sel = selects[i];
                const st = getComputedStyle(sel);
                const r = sel.getBoundingClientRect();
                if (st.display === 'none' || st.visibility === 'hidden' || r.width === 0 || sel.disabled) continue;
                const enabled = Array.from(sel.options).filter(o => !o.disabled);
                const other = enabled.find(o => o.value !== sel.value);
                if (!other) continue;
                if (seen === targetIdx) {
                    return { found: true, index: i, value: other.value };
                }
                seen += 1;
            }
            return { found: false };
        }""",
        index,
    )
    if not info["found"]:
        return False
    mount.locator("select").nth(info["index"]).select_option(value=info["value"])
    return True


def mutate_range_or_number(
    mount: Any,
    *,
    label_regex: str | None = None,
    target_value: float | None = None,
    index: int = 0,
) -> bool:
    """Mutate the `index`-th matching visible range/number input and dispatch native input+change events."""
    ok = mount.evaluate(
        """(el, args) => {
            const lblRe = args.lblRe ? new RegExp(args.lblRe, 'i') : null;
            const targetIdx = args.index || 0;
            const inputs = Array.from(el.querySelectorAll('input[type="range"], input[type="number"]'));
            let seen = 0;
            for (const inp of inputs) {
                const st = getComputedStyle(inp);
                const r = inp.getBoundingClientRect();
                if (st.display === 'none' || st.visibility === 'hidden' || r.width === 0 || inp.disabled) continue;
                const labelEl = inp.id ? el.querySelector(`label[for="${CSS.escape(inp.id)}"]`) : inp.closest('label');
                const parentText = inp.parentElement ? inp.parentElement.textContent : '';
                const meta = [
                    labelEl ? labelEl.textContent : '',
                    inp.getAttribute('aria-label') || '',
                    inp.name || '',
                    inp.dataset.param || '',
                    parentText,
                ].join(' ');
                if (lblRe && !lblRe.test(meta)) continue;
                if (seen < targetIdx) {
                    seen += 1;
                    continue;
                }
                const cur = parseFloat(inp.value);
                const min = inp.min !== '' ? parseFloat(inp.min) : (Number.isFinite(cur) ? Math.min(0, cur) : 0);
                const max = inp.max !== '' ? parseFloat(inp.max) : (Number.isFinite(cur) ? Math.max(cur * 4, cur + 10) : 100);
                const step = (inp.step && inp.step !== 'any' && parseFloat(inp.step) > 0) ? parseFloat(inp.step) : 1;
                let next;
                if (args.targetValue !== null && args.targetValue !== undefined) {
                    next = Math.max(min, Math.min(max, args.targetValue));
                } else {
                    const mid = (min + max) / 2;
                    next = (cur <= mid) ? (min + 0.85 * (max - min)) : (min + 0.15 * (max - min));
                    next = min + Math.round((next - min) / step) * step;
                    next = Math.max(min, Math.min(max, next));
                    if (Math.abs(next - cur) < 1e-9) {
                        next = (cur + step <= max) ? cur + step : Math.max(min, cur - step);
                    }
                }
                const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
                setter.call(inp, String(next));
                inp.dispatchEvent(new Event('input', { bubbles: true }));
                inp.dispatchEvent(new Event('change', { bubbles: true }));
                return true;
            }
            return false;
        }""",
        {"lblRe": label_regex, "targetValue": target_value, "index": index},
    )
    return bool(ok)


def toggle_checkbox_matching(
    mount: Any,
    label_regex: str | None = None,
    *,
    index: int = 0,
) -> bool:
    """Click the `index`-th visible enabled checkbox matching label_regex inside mount."""
    idx = mount.evaluate(
        """(el, args) => {
            const lblRe = args.lblRe ? new RegExp(args.lblRe, 'i') : null;
            const targetIdx = args.index || 0;
            const cbs = Array.from(el.querySelectorAll('input[type="checkbox"]'));
            let seen = 0;
            for (let i = 0; i < cbs.length; i++) {
                const cb = cbs[i];
                const st = getComputedStyle(cb);
                const r = cb.getBoundingClientRect();
                if (st.display === 'none' || st.visibility === 'hidden' || (r.width === 0 && r.height === 0) || cb.disabled) continue;
                const labelEl = cb.id ? el.querySelector(`label[for="${CSS.escape(cb.id)}"]`) : cb.closest('label');
                const meta = [
                    labelEl ? labelEl.textContent : '',
                    cb.getAttribute('aria-label') || '',
                    cb.name || '',
                    cb.dataset.param || '',
                    cb.parentElement ? cb.parentElement.textContent : '',
                ].join(' ');
                if (lblRe && !lblRe.test(meta)) continue;
                if (seen === targetIdx) return i;
                seen += 1;
            }
            return -1;
        }""",
        {"lblRe": label_regex, "index": index},
    )
    if idx < 0:
        return False
    mount.locator('input[type="checkbox"]').nth(idx).click()
    return True


def click_button_matching(
    mount: Any,
    text_regex: str,
    *,
    required: bool = True,
    prefer_inactive: bool = False,
) -> bool:
    """Click first matching visible enabled button/[role=tab] inside mount (optionally preferring inactive)."""
    res = mount.evaluate(
        """(el, args) => {
            const re = new RegExp(args.reStr, 'i');
            const btns = Array.from(el.querySelectorAll('button, [role="tab"]'));
            const diag = [];
            const matches = [];
            const isActive = (b) => (
                b.getAttribute('aria-pressed') === 'true'
                || b.getAttribute('aria-selected') === 'true'
                || b.getAttribute('aria-current') === 'true'
                || b.dataset.active === 'true'
                || b.classList.contains('active')
                || b.classList.contains('is-active')
            );
            for (let i = 0; i < btns.length; i++) {
                const b = btns[i];
                const st = getComputedStyle(b);
                const r = b.getBoundingClientRect();
                const txt = [
                    (b.textContent || '').trim(),
                    b.getAttribute('aria-label') || '',
                    b.dataset.tab || '',
                    b.dataset.action || '',
                    b.dataset.ablation || '',
                ].join(' ').trim();
                const active = isActive(b);
                diag.push({ i, txt, active, disabled: !!b.disabled, visible: st.display !== 'none' && r.width > 0 });
                if (st.display === 'none' || st.visibility === 'hidden' || r.width === 0 || b.disabled) continue;
                if (re.test(txt)) {
                    matches.push({ index: i, active, txt });
                }
            }
            if (matches.length === 0) return { found: false, diag };
            let chosen = matches[0];
            if (args.preferInactive) {
                const inactive = matches.find(m => !m.active);
                if (inactive) chosen = inactive;
            }
            return { found: true, index: chosen.index, diag };
        }""",
        {"reStr": text_regex, "preferInactive": prefer_inactive},
    )
    if not res["found"]:
        if required:
            raise AssertionError(
                f"No visible enabled button matching /{text_regex}/i. Buttons: {res['diag']}"
            )
        return False
    mount.locator('button, [role="tab"]').nth(res["index"]).click()
    return True


def toggle_react_ablation(mount: Any, *, required: bool = True) -> bool:
    """Toggle ReAct stepper guardrail vs naive ablation across segmented ARIA buttons,
    single toggle button, checkbox, or <select>, verifying state transition on segmented bars."""
    ablation_re = r"naive|guardrail|护栏|无护栏|消融|ablation|朴素"
    naive_pref_re = r"naive|关闭护栏|无护栏|朴素|\boff\b|disable"
    inspect_js = """(el, args) => {
        const re = new RegExp(args.abRe, 'i');
        const btns = Array.from(el.querySelectorAll('button, [role="tab"]'));
        const isActive = (b) => (
            b.getAttribute('aria-pressed') === 'true'
            || b.getAttribute('aria-selected') === 'true'
            || b.getAttribute('aria-current') === 'true'
            || b.dataset.active === 'true'
            || b.classList.contains('active')
            || b.classList.contains('is-active')
        );
        const all = [];
        for (let i = 0; i < btns.length; i++) {
            const b = btns[i];
            const st = getComputedStyle(b);
            const r = b.getBoundingClientRect();
            if (st.display === 'none' || st.visibility === 'hidden' || r.width === 0 || r.height === 0 || b.disabled) {
                continue;
            }
            const label = (b.textContent || '').replace(/\\s+/g, ' ').trim();
            const aria = (b.getAttribute('aria-label') || '').trim();
            const ablation = (b.dataset.ablation || '').trim();
            const meta = [label, aria, ablation, b.dataset.mode || '', b.dataset.action || '', b.dataset.tab || ''].join(' ').trim();
            if (re.test(meta)) {
                all.push({
                    domIndex: i,
                    label,
                    aria,
                    ablation,
                    meta,
                    hasDataAblation: ablation.length > 0,
                    active: isActive(b),
                });
            }
        }
        const withDataAttr = all.filter(c => c.hasDataAblation);
        const cands = withDataAttr.length >= 2 ? withDataAttr : all;
        return cands;
    }"""

    cands = mount.evaluate(inspect_js, {"abRe": ablation_re})
    if len(cands) >= 2:
        had_any_active = any(c["active"] for c in cands)
        inactive = [c for c in cands if not c["active"]]
        if had_any_active and not inactive:
            raise AssertionError(
                f"Segmented ablation bar has all {len(cands)} buttons active simultaneously: {cands}"
            )
        pool = inactive if inactive else cands
        chosen = next(
            (c for c in pool if re.search(naive_pref_re, c["meta"], re.I)),
            pool[0],
        )
        chosen_cand_idx = next(i for i, c in enumerate(cands) if c["domIndex"] == chosen["domIndex"])
        mount.locator('button, [role="tab"]').nth(chosen["domIndex"]).click()
        if had_any_active:
            after_cands = mount.evaluate(inspect_js, {"abRe": ablation_re})
            matched_after = None
            if chosen["ablation"]:
                matched_after = next((c for c in after_cands if c["ablation"] == chosen["ablation"]), None)
            if matched_after is None and chosen["label"]:
                matched_after = next((c for c in after_cands if c["label"] == chosen["label"]), None)
            if matched_after is None and chosen_cand_idx < len(after_cands):
                matched_after = after_cands[chosen_cand_idx]
            assert matched_after is not None and matched_after["active"], (
                f"Clicked inactive segmented ablation button {chosen['label']!r} (ablation={chosen['ablation']!r}) "
                f"did not transition to active state; after={after_cands}"
            )
            assert any(not c["active"] for c in after_cands), (
                f"Segmented ablation bar left all {len(after_cands)} buttons active simultaneously after clicking "
                f"{chosen['label']!r}: {after_cands}"
            )
        return True

    if len(cands) == 1:
        mount.locator('button, [role="tab"]').nth(cands[0]["domIndex"]).click()
        return True

    # Fallback: checkbox or <select> ablation control
    if toggle_checkbox_matching(mount, ablation_re):
        return True
    if toggle_checkbox_matching(mount):
        return True
    try:
        if select_option_matching(mount, naive_pref_re):
            return True
    except AssertionError:
        pass
    if mutate_any_select(mount):
        return True

    if required:
        raise AssertionError("Could not locate guardrail/naive ablation control in react-stepper")
    return False


def switch_react_scenario(mount: Any, scenario_regex: str) -> bool:
    """Contract-neutral ReAct scenario switcher supporting <select> OR segmented buttons/[role=tab]."""
    try:
        if select_option_matching(mount, scenario_regex):
            return True
    except AssertionError:
        pass
    if click_button_matching(mount, scenario_regex, required=False, prefer_inactive=True):
        return True
    raise AssertionError(f"Could not switch react-stepper scenario matching /{scenario_regex}/i")


def _click_preset_or_toggle_button(mount: Any, *, index: int = 0) -> bool:
    """Click the `index`-th visible enabled non-tab, non-copy preset/toggle <button> inside mount."""
    dom_idx = mount.evaluate(
        """(el, targetIdx) => {
            const skipRe = /\\b(copy|download|export|close|reset)\\b|复制|下载|导出|关闭|重置/i;
            const btns = Array.from(el.querySelectorAll('button'));
            let seen = 0;
            for (let i = 0; i < btns.length; i++) {
                const b = btns[i];
                if (b.getAttribute('role') === 'tab' || b.closest('.lab-tabs')) continue;
                const st = getComputedStyle(b);
                const r = b.getBoundingClientRect();
                if (st.display === 'none' || st.visibility === 'hidden' || r.width === 0 || r.height === 0 || b.disabled) continue;
                const meta = [
                    (b.textContent || '').trim(),
                    b.getAttribute('aria-label') || '',
                    b.dataset.action || '',
                    typeof b.className === 'string' ? b.className : '',
                ].join(' ');
                if (skipRe.test(meta)) continue;
                if (seen === targetIdx) return i;
                seen += 1;
            }
            return -1;
        }""",
        index,
    )
    if dom_idx < 0:
        return False
    mount.locator("button").nth(dom_idx).click()
    return True


def mutate_lab_and_assert_reactive(mount: Any, lab_id: str) -> tuple[dict[str, Any], dict[str, Any]]:
    """Mutate genuine visible controls inside mount and assert non-vacuous DOM/SVG reactivity."""
    before = capture_lab_snapshot(mount)
    assert not before["invalid_tokens"], f"[{lab_id}] Invalid tokens before mutation: {before['invalid_tokens']}"

    if lab_id == "react-stepper":
        mutated = click_button_matching(mount, r"next|下一|step\s*\+|→|›", required=False)
        if not mutated:
            mutated = toggle_react_ablation(mount, required=False)
        assert mutated, f"[{lab_id}] Could not find any visible mutable control inside lab"
        after = capture_lab_snapshot(mount)
        assert not after["invalid_tokens"], f"[{lab_id}] Invalid tokens after mutation: {after['invalid_tokens']}"
        assert after["full_text"] != before["full_text"], (
            f"[{lab_id}] Stepping/toggling did not change rendered DOM text"
        )
        return before, after

    needs_metrics = lab_id in {
        "lab-sampling", "lab-kv-trace", "lab-rag",
        "calc-1", "calc-2", "calc-3", "calc-5", "calc-6",
        "calc-7", "calc-8", "calc-9",
    }
    mutated = False
    after = before
    changed_metrics = False
    changed_viz = False

    def _check_after(did_mutate: bool) -> bool:
        nonlocal mutated, after, changed_metrics, changed_viz
        if not did_mutate:
            return False
        mutated = True
        after = capture_lab_snapshot(mount)
        assert not after["invalid_tokens"], f"[{lab_id}] Invalid tokens after mutation: {after['invalid_tokens']}"
        changed_metrics = (
            after["metrics_numbers"] != before["metrics_numbers"]
            or after["metrics_text"] != before["metrics_text"]
        )
        changed_viz = after["viz_geometry"] != before["viz_geometry"]
        return changed_metrics if needs_metrics else (changed_metrics or changed_viz)

    satisfied = False
    if lab_id == "calc-6":
        if _check_after(toggle_checkbox_matching(mount, r"stable|mutat|prefix|bust|cache|稳定|前缀|破坏|失效")):
            satisfied = True
        if not satisfied:
            try:
                if _check_after(select_option_matching(mount, r"mutat|bust|every|破坏|失效|变动")):
                    satisfied = True
            except AssertionError:
                pass
        if not satisfied:
            if _check_after(click_button_matching(mount, r"mutat|bust|破坏|失效|变动", required=False)):
                satisfied = True
    elif lab_id == "calc-4":
        if _check_after(click_button_matching(mount, r"rope|yarn|位置", required=False)):
            satisfied = True
    elif lab_id == "calc-9":
        if _check_after(toggle_checkbox_matching(mount, r"xgrammar|constrained|约束|语法|syntax")):
            satisfied = True

    if not satisfied:
        for idx in range(6):
            did = mutate_any_select(mount, index=idx)
            if not did:
                break
            if _check_after(True):
                satisfied = True
                break
    if not satisfied:
        for idx in range(8):
            did = mutate_range_or_number(mount, index=idx)
            if not did:
                break
            if _check_after(True):
                satisfied = True
                break
    if not satisfied:
        for idx in range(6):
            did = toggle_checkbox_matching(mount, index=idx)
            if not did:
                break
            if _check_after(True):
                satisfied = True
                break
    if not satisfied:
        for idx in range(6):
            did = _click_preset_or_toggle_button(mount, index=idx)
            if not did:
                break
            if _check_after(True):
                satisfied = True
                break

    assert mutated, f"[{lab_id}] Could not find any visible mutable control inside lab"
    assert not after["invalid_tokens"], f"[{lab_id}] Invalid tokens after mutation: {after['invalid_tokens']}"
    assert changed_metrics or changed_viz, (
        f"[{lab_id}] Mutating control produced ZERO change in .lab-metrics or .lab-viz "
        f"(before={before['metrics_text'][:120]!r})"
    )
    if needs_metrics:
        assert changed_metrics, (
            f"[{lab_id}] Primary control mutation did not change rendered metrics "
            f"(before={before['metrics_text'][:120]!r}, after={after['metrics_text'][:120]!r})"
        )
    return before, after


# ---------------------------------------------------------------------------
# Search Modal Helpers
# ---------------------------------------------------------------------------

def open_search_modal(page: Any, *, method: str = "slash") -> None:
    if method == "slash":
        page.evaluate("() => { if (document.activeElement) document.activeElement.blur(); }")
        page.keyboard.press("/")
    elif method == "ctrl_k":
        page.evaluate("() => { if (document.activeElement) document.activeElement.blur(); }")
        page.keyboard.press("Control+k")
    elif method in {"meta_k", "cmd_k"}:
        page.evaluate(
            """() => {
                if (document.activeElement) document.activeElement.blur();
                document.dispatchEvent(new KeyboardEvent('keydown', {
                    key: 'k', code: 'KeyK', metaKey: true, bubbles: true, cancelable: true,
                }));
            }"""
        )
    else:
        page.locator("#search-trigger").click()
    page.wait_for_function(
        """() => {
            const m = document.querySelector('#search-modal');
            if (!m) return false;
            const st = getComputedStyle(m);
            return m.getAttribute('aria-hidden') !== 'true' && st.display !== 'none' && st.visibility !== 'hidden';
        }""",
        timeout=4000,
    )


def close_search_modal(page: Any, *, method: str = "escape") -> None:
    if method == "escape":
        page.keyboard.press("Escape")
    else:
        page.locator("#search-close").click()
    page.wait_for_function(
        """() => {
            const m = document.querySelector('#search-modal');
            if (!m) return true;
            const st = getComputedStyle(m);
            return m.getAttribute('aria-hidden') === 'true' || st.display === 'none' || st.visibility === 'hidden' || m.hidden;
        }""",
        timeout=4000,
    )


def type_search_query(
    page: Any,
    query: str,
    *,
    wait_results: bool = True,
    timeout: int = 2500,
    debounce_wait_ms: int = 320,
) -> int:
    """Fill #search-input and wait deterministically past v2 search debounce before reading #search-results."""
    page.locator("#search-input").fill(query)
    page.wait_for_timeout(max(debounce_wait_ms, 320))
    if wait_results:
        page.wait_for_function(
            """() => document.querySelectorAll('#search-results a[href], #search-results [data-chapter]').length > 0""",
            timeout=timeout,
        )
    return int(
        page.evaluate(
            "() => document.querySelectorAll('#search-results a[href], #search-results [data-chapter]').length"
        )
    )


def select_search_track_filter(page: Any, track: str, *, debounce_wait_ms: int = 320) -> None:
    """Click a contracted Track filter chip inside #search-track-filters and assert active state."""
    chip = page.locator(f'#search-track-filters .search-filter-chip[data-track="{track}"]').first
    chip.wait_for(state="visible", timeout=3000)
    chip.click()
    active = bool(
        chip.evaluate(
            """(el) => (
                el.getAttribute('aria-pressed') === 'true'
                || el.getAttribute('aria-selected') === 'true'
                || el.classList.contains('active')
                || el.classList.contains('is-active')
            )"""
        )
    )
    assert active, f"Track filter chip [data-track={track!r}] did not become active after click"
    page.wait_for_timeout(debounce_wait_ms)


def wait_for_mobile_drawer_open(page: Any, timeout: int = 3000) -> None:
    """Wait deterministically for #left-sidebar mobile/tablet slide-over drawer to finish opening."""
    page.wait_for_function(
        """() => {
            const el = document.getElementById('left-sidebar');
            if (!el) return false;
            const r = el.getBoundingClientRect();
            const st = getComputedStyle(el);
            return st.display !== 'none' && st.visibility !== 'hidden' && r.width >= 200 && r.right > 100 && r.left >= -4;
        }""",
        timeout=timeout,
    )


def close_mobile_drawer(page: Any, timeout: int = 3000) -> None:
    """Contract-neutral mobile/tablet drawer dismissal that works for both toggle-below-header
    and full-height overlay/backdrop drawers, strictly asserting closure afterwards."""
    closed_js = """() => {
        const el = document.getElementById('left-sidebar');
        if (!el) return true;
        const r = el.getBoundingClientRect();
        const st = getComputedStyle(el);
        return st.display === 'none' || st.visibility === 'hidden' || r.right <= 1 || r.width === 0;
    }"""

    # 1. Prefer an explicit visible close button inside #left-sidebar
    close_sel = (
        '#left-sidebar #mobile-nav-close:visible, '
        '#left-sidebar button[aria-label*="关闭" i]:visible, '
        '#left-sidebar button[aria-label*="close" i]:visible, '
        '#left-sidebar .sidebar-close:visible, '
        '#left-sidebar .drawer-close:visible'
    )
    close_btn = page.locator(close_sel).first
    if close_btn.count() > 0:
        close_btn.click()
    else:
        # 2. Click #mobile-nav-toggle ONLY if elementFromPoint confirms it is unobstructed
        toggle_unobstructed = page.evaluate(
            """() => {
                const btn = document.getElementById('mobile-nav-toggle');
                if (!btn) return false;
                const st = getComputedStyle(btn);
                const r = btn.getBoundingClientRect();
                if (st.display === 'none' || st.visibility === 'hidden' || r.width <= 0 || r.height <= 0) {
                    return false;
                }
                const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
                return !!(hit && (hit === btn || btn.contains(hit)));
            }"""
        )
        if toggle_unobstructed:
            page.locator("#mobile-nav-toggle").click()
        else:
            # 3. Press Escape; if it did not close or begin sliding/fading closed, click backdrop scrim or outside
            right_before = float(
                page.evaluate(
                    "() => document.getElementById('left-sidebar')?.getBoundingClientRect().right || 0"
                )
            )
            page.keyboard.press("Escape")
            page.wait_for_timeout(260)
            escape_state = page.evaluate(
                """(prevRight) => {
                    const el = document.getElementById('left-sidebar');
                    if (!el) return { closed: true, closing: true };
                    const r = el.getBoundingClientRect();
                    const st = getComputedStyle(el);
                    const closed = st.display === 'none' || st.visibility === 'hidden' || r.right <= 1 || r.width === 0;
                    const closing = closed || (r.right < prevRight - 10) || (parseFloat(st.opacity || '1') < 0.9);
                    return { closed, closing };
                }""",
                right_before,
            )
            if not escape_state["closing"]:
                clicked_backdrop = page.evaluate(
                    """() => {
                        const bd = document.querySelector('#sidebar-backdrop, .sidebar-backdrop, .drawer-backdrop, [data-drawer-backdrop]');
                        if (bd) {
                            const st = getComputedStyle(bd);
                            const r = bd.getBoundingClientRect();
                            if (st.display !== 'none' && st.visibility !== 'hidden' && r.width > 0 && r.height > 0) {
                                bd.click();
                                return true;
                            }
                        }
                        return false;
                    }"""
                )
                if not clicked_backdrop:
                    vp = page.viewport_size or {"width": 375, "height": 812}
                    sidebar_right = page.evaluate(
                        "() => document.getElementById('left-sidebar')?.getBoundingClientRect().right || 0"
                    )
                    if sidebar_right < vp["width"] - 12:
                        page.mouse.click(vp["width"] - 6, vp["height"] / 2)

    page.wait_for_function(closed_js, timeout=timeout)


def click_resume_banner_cta(page: Any, target_chapter: str) -> None:
    """Click the resume CTA inside #resume-banner without accidentally hitting a dismiss/close button."""
    banner = page.locator("#resume-banner")
    banner.wait_for(state="visible", timeout=4000)

    p1 = banner.locator(f'a[href*="#{target_chapter}"]:visible').first
    if p1.count() > 0:
        p1.click()
        return

    p2 = banner.locator('a[href^="#"]:visible').first
    if p2.count() > 0:
        p2.click()
        return

    btn_idx = banner.evaluate(
        """(el) => {
            const btns = Array.from(el.querySelectorAll('button, a'));
            const resumeRe = /继续|resume|返回阅读|跳转/i;
            const closeRe = /close|dismiss|关闭|隐藏|忽略|[×✕✖]/i;
            let fallbackIdx = -1;
            for (let i = 0; i < btns.length; i++) {
                const b = btns[i];
                const st = getComputedStyle(b);
                const r = b.getBoundingClientRect();
                if (st.display === 'none' || st.visibility === 'hidden' || r.width === 0 || r.height === 0) continue;
                const meta = ((b.textContent || '') + ' ' + (b.getAttribute('aria-label') || '') + ' ' + (b.title || '')).trim();
                if (closeRe.test(meta)) continue;
                if (resumeRe.test(meta)) return i;
                if (fallbackIdx < 0) fallbackIdx = i;
            }
            return fallbackIdx;
        }"""
    )
    if btn_idx >= 0:
        banner.locator("button, a").nth(btn_idx).click()
        return
    banner.click()


# ---------------------------------------------------------------------------
# v2 Readability & UX Helpers
# ---------------------------------------------------------------------------

def count_visible_cjk_chars(page: Any, container_selector: str = "#chapter-content") -> dict[str, int]:
    """Count authored visible CJK chars excluding <svg>, <script>, <style>, mounted labs,
    #mobile-toc duplicates, UI buttons, and explicitly hidden stuffing, while including
    genuine progressive-disclosure <details> prose."""
    return page.evaluate(
        """(sel) => {
            const root = document.querySelector(sel);
            if (!root) return { total_cjk: 0, prose_cjk: 0, visible_inner_text_cjk: 0 };
            const skipTags = new Set(['SVG', 'SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE']);
            const skipSel = [
                '.lab-mount', '.lab-card', '#mobile-toc', '.sr-only',
                '.diagram-zoom-btn', '.code-copy-btn', 'button.copy-btn',
                '.chapter-mastery-btn', '#toggle-deep-dives',
            ].join(', ');
            const cjkRe = /[\\u4e00-\\u9fff\\u3400-\\u4dbf]/g;
            const collect = (excludeNonProse) => {
                const chunks = [];
                function walk(node) {
                    if (!node) return;
                    if (node.nodeType === Node.TEXT_NODE) {
                        chunks.push(node.nodeValue || '');
                        return;
                    }
                    if (node.nodeType !== Node.ELEMENT_NODE) return;
                    const tag = node.tagName.toUpperCase();
                    if (skipTags.has(tag)) return;
                    if (node.matches && node.matches(skipSel)) return;
                    if (excludeNonProse && (tag === 'PRE' || tag === 'TABLE' || (node.matches && node.matches('.ref-list')))) {
                        return;
                    }
                    if (node.hidden || node.getAttribute('aria-hidden') === 'true') return;
                    const st = getComputedStyle(node);
                    const op = parseFloat(st.opacity);
                    const fs = parseFloat(st.fontSize);
                    if (
                        st.display === 'none'
                        || st.visibility === 'hidden'
                        || (Number.isFinite(op) && op < 0.05)
                        || (Number.isFinite(fs) && fs < 1)
                    ) return;
                    for (const child of node.childNodes) walk(child);
                }
                walk(root);
                return (chunks.join(' ').match(cjkRe) || []).length;
            };
            const clone = root.cloneNode(true);
            clone.querySelectorAll('svg, script, style, .lab-mount, .lab-card, #mobile-toc').forEach(e => e.remove());
            const liveNonSvg = (root.innerText || '');
            const svgText = Array.from(root.querySelectorAll('svg')).map(s => s.textContent || '').join('');
            const visCjk = Math.max(0, (liveNonSvg.match(cjkRe) || []).length - (svgText.match(cjkRe) || []).length);
            return {
                total_cjk: collect(false),
                prose_cjk: collect(true),
                visible_inner_text_cjk: visCjk,
            };
        }""",
        container_selector,
    )


def switch_code_tab(scope: Any, target_index: int, *, keyboard: str | None = None) -> dict[str, Any]:
    """Activate a tab inside .code-tabs[data-code-tabs] via click or keyboard, asserting ARIA & panel sync."""
    is_page = hasattr(scope, "keyboard")
    tabs_root = scope.locator(".code-tabs[data-code-tabs]:visible").first if is_page else scope
    tabs = tabs_root.locator('.code-tablist[role="tablist"] button[role="tab"]')
    cnt = tabs.count()
    assert cnt >= 2, f"Expected >= 2 code tabs inside .code-tabs, got {cnt}"
    if keyboard:
        if not is_page:
            tabs_root.page.keyboard.press(keyboard)
        else:
            scope.keyboard.press(keyboard)
    else:
        tabs.nth(target_index).click()

    state = tabs_root.evaluate(
        """(el) => {
            const tabEls = Array.from(el.querySelectorAll('.code-tablist[role="tablist"] button[role="tab"]'));
            const panelEls = Array.from(el.querySelectorAll('.code-tab-panel[role="tabpanel"]'));
            const activeTabs = tabEls
                .map((t, i) => ({ i, sel: t.getAttribute('aria-selected') === 'true', focused: document.activeElement === t }))
                .filter(x => x.sel);
            const visPanels = panelEls
                .map((p, i) => ({
                    i,
                    visible: !p.hidden && getComputedStyle(p).display !== 'none',
                    codeLen: (p.querySelector('pre.code-block')?.textContent || '').trim().length,
                }))
                .filter(x => x.visible);
            return {
                tabCount: tabEls.length,
                panelCount: panelEls.length,
                activeTabIndices: activeTabs.map(x => x.i),
                activeTabFocused: activeTabs.length === 1 ? activeTabs[0].focused : false,
                visiblePanelIndices: visPanels.map(x => x.i),
                activeCodeLen: visPanels.length === 1 ? visPanels[0].codeLen : 0,
            };
        }"""
    )
    assert len(state["activeTabIndices"]) == 1, f"Expected 1 active code tab, got {state}"
    assert len(state["visiblePanelIndices"]) == 1, f"Expected 1 visible code tab panel, got {state}"
    assert state["activeTabIndices"][0] == target_index, (
        f"Expected active code tab index {target_index}, got {state}"
    )
    assert state["visiblePanelIndices"][0] == target_index, (
        f"Expected visible code tab panel index {target_index}, got {state}"
    )
    return state


def open_diagram_lightbox(page: Any, figure_index: int = 0) -> dict[str, Any]:
    """Open #diagram-lightbox from the figure_index-th diagram zoom trigger and assert §5.2 contract."""
    clicked = page.evaluate(
        """(idx) => {
            const figs = Array.from(document.querySelectorAll('#chapter-content .diagram-figure, #chapter-content .diagram-scroll'));
            const triggers = [];
            const seen = new Set();
            const isVis = (el) => {
                const st = getComputedStyle(el);
                const r = el.getBoundingClientRect();
                return st.display !== 'none' && st.visibility !== 'hidden' && r.width > 0 && r.height > 0;
            };
            for (const f of figs) {
                if (f.closest('details:not([open]), [hidden]')) continue;
                const btn = f.querySelector('button.diagram-zoom-btn, button[aria-label*="放大" i], button[aria-label*="zoom" i], button');
                if (btn && !seen.has(btn) && isVis(btn)) {
                    seen.add(btn);
                    triggers.push(btn);
                }
            }
            if (triggers.length === 0) {
                for (const b of document.querySelectorAll('#chapter-content button[aria-label*="放大" i], #chapter-content button[aria-label*="zoom" i]')) {
                    if (!seen.has(b) && isVis(b)) {
                        seen.add(b);
                        triggers.push(b);
                    }
                }
            }
            const chosen = triggers[idx] || triggers[0];
            if (!chosen) return { ok: false, count: triggers.length };
            window.__e2eLightboxTrigger = chosen;
            chosen.focus();
            chosen.click();
            return { ok: true, count: triggers.length };
        }""",
        figure_index,
    )
    assert clicked["ok"], f"No visible diagram zoom trigger found (count={clicked['count']})"
    page.wait_for_function(
        """() => {
            const lb = document.getElementById('diagram-lightbox');
            if (!lb) return false;
            const st = getComputedStyle(lb);
            return lb.getAttribute('aria-hidden') === 'false' && st.display !== 'none' && st.visibility !== 'hidden';
        }""",
        timeout=4000,
    )
    info = page.evaluate(
        """() => {
            const lb = document.getElementById('diagram-lightbox');
            const svg = document.querySelector('#lightbox-stage svg');
            const sr = svg ? svg.getBoundingClientRect() : null;
            const bodySt = getComputedStyle(document.body);
            return {
                role: lb.getAttribute('role') || '',
                ariaModal: lb.getAttribute('aria-modal') || '',
                htmlHasClass: document.documentElement.classList.contains('lightbox-open'),
                bodyHasClass: document.body.classList.contains('lightbox-open'),
                bodyOverflow: bodySt.overflow,
                bodyOverflowY: bodySt.overflowY,
                svgWidth: sr ? sr.width : 0,
                svgHeight: sr ? sr.height : 0,
                caption: (document.getElementById('lightbox-caption')?.textContent || '').trim(),
            };
        }"""
    )
    assert info["role"] == "dialog" and info["ariaModal"] == "true", f"Lightbox ARIA contract failed: {info}"
    assert info["svgWidth"] > 0 and info["svgHeight"] > 0, f"Lightbox stage missing rendered SVG: {info}"
    assert info["htmlHasClass"], f"html.lightbox-open not applied on open: {info}"
    assert not info["bodyHasClass"], f"Forbidden body.lightbox-open applied: {info}"
    assert info["bodyOverflow"] != "hidden" and info["bodyOverflowY"] != "hidden", (
        f"Forbidden body overflow:hidden scroll lock while lightbox open: {info}"
    )
    return info


def close_diagram_lightbox(page: Any, *, method: str = "escape") -> dict[str, Any]:
    """Close #diagram-lightbox via Escape, #lightbox-close, or backdrop click and assert html.lightbox-open removed."""
    if method == "escape":
        page.keyboard.press("Escape")
    elif method == "button":
        page.locator("#lightbox-close").click()
    elif method == "backdrop":
        page.locator("#diagram-lightbox").click(position={"x": 4, "y": 4})
    else:
        raise ValueError(f"Unsupported lightbox close method: {method!r}")
    page.wait_for_function(
        """() => {
            const lb = document.getElementById('diagram-lightbox');
            if (!lb) return true;
            const st = getComputedStyle(lb);
            return (lb.getAttribute('aria-hidden') === 'true' || st.display === 'none' || st.visibility === 'hidden')
                && !document.documentElement.classList.contains('lightbox-open');
        }""",
        timeout=4000,
    )
    return page.evaluate(
        """() => {
            const a = document.activeElement;
            return {
                activeTag: a ? a.tagName.toLowerCase() : '',
                activeId: a ? (a.id || '') : '',
                restoredToTrigger: !!(window.__e2eLightboxTrigger && a === window.__e2eLightboxTrigger),
                htmlHasClass: document.documentElement.classList.contains('lightbox-open'),
            };
        }"""
    )


def get_mobile_toc_state(page: Any) -> dict[str, Any]:
    """Inspect inline <details id='mobile-toc' class='mobile-toc'> state and links."""
    return page.evaluate(
        """() => {
            const el = document.getElementById('mobile-toc');
            if (!el) return { exists: false, visible: false, open: false, links: [] };
            const st = getComputedStyle(el);
            const r = el.getBoundingClientRect();
            const links = Array.from(el.querySelectorAll('a[href^="#"]')).map(a => ({
                href: a.getAttribute('href') || '',
                text: (a.textContent || '').trim(),
            }));
            return {
                exists: true,
                visible: st.display !== 'none' && st.visibility !== 'hidden' && r.height > 0 && r.width > 0,
                display: st.display,
                width: r.width,
                height: r.height,
                open: !!el.open,
                links,
            };
        }"""
    )


def click_mobile_toc_link(page: Any, index: int = 0) -> str:
    """Open #mobile-toc if needed, click link `index`, assert auto-close, and return href."""
    toc = page.locator("#mobile-toc")
    if not toc.evaluate("el => !!el.open"):
        toc.locator("> summary").click()
        assert toc.evaluate("el => !!el.open"), "#mobile-toc failed to open on summary click"
    links = toc.locator('a[href^="#"]')
    cnt = links.count()
    assert cnt > index, f"#mobile-toc has only {cnt} links (requested index {index})"
    href = links.nth(index).get_attribute("href") or ""
    links.nth(index).click()
    page.wait_for_function("() => !document.getElementById('mobile-toc')?.open", timeout=3000)
    return href


def toggle_all_deep_dives(page: Any) -> dict[str, Any]:
    """Click visible #toggle-deep-dives and return open/closed counts across .optional-deep."""
    btn = page.locator("#toggle-deep-dives")
    btn.wait_for(state="visible", timeout=3000)
    btn.click()
    return page.evaluate(
        """() => {
            const all = Array.from(document.querySelectorAll('#chapter-content details.optional-deep'));
            const openCount = all.filter(d => d.open).length;
            return { total: all.length, openCount, closedCount: all.length - openCount };
        }"""
    )


def get_completed_chapters_pref(page: Any) -> list[str]:
    """Read localStorage['llm-guide:prefs'].completedChapters cleanly."""
    return page.evaluate(
        """() => {
            try {
                const raw = localStorage.getItem('llm-guide:prefs');
                if (!raw) return [];
                const parsed = JSON.parse(raw);
                return Array.isArray(parsed && parsed.completedChapters) ? parsed.completedChapters : [];
            } catch (_e) {
                return [];
            }
        }"""
    )


def get_hub_lab_tabs(page: Any) -> Any:
    """Return ONLY the outer #labs hub tab buttons, strictly excluding nested .lab-tabs inside .lab-card/.lab-mount."""
    outer = page.locator(
        "#chapter-content .lab-tabs:not(.lab-card .lab-tabs):not(.lab-mount .lab-tabs)"
    ).first
    return outer.locator(
        'button:not(.lab-card button):not(.lab-mount button), '
        '[role="tab"]:not(.lab-card [role="tab"]):not(.lab-mount [role="tab"])'
    )


def find_closed_details_anchor(page: Any) -> dict[str, str] | None:
    """Find a visible-when-open HTML content anchor [id] inside a closed <details>,
    strictly excluding SVG/<defs>/<marker> and non-visual descendants."""
    return page.evaluate(
        """() => {
            const isContentAnchor = (el) => {
                if (!el || !el.id) return false;
                if (el.closest('svg, defs, script, style, template, .lab-mount, .lab-card, #mobile-toc, [hidden], [aria-hidden="true"]')) return false;
                const tag = el.tagName.toUpperCase();
                if (tag === 'INPUT' || tag === 'SCRIPT' || tag === 'STYLE' || tag === 'TEMPLATE') return false;
                if (el.hidden || el.getAttribute('aria-hidden') === 'true') return false;
                return true;
            };
            const cleanAnchorText = (el) => {
                const clone = el.cloneNode(true);
                clone.querySelectorAll('svg, script, style').forEach(n => n.remove());
                return (clone.textContent || '').trim();
            };
            const passSelectors = [
                ['h2[id]', 'h3[id]', 'h4[id]'],
                ['section[id]', 'div[id]', 'p[id]', 'figure[id]', 'table[id]'],
                ['[id]'],
            ];
            for (const group of passSelectors) {
                const sel = group.map(s => `#chapter-content details:not([open]) ${s}`).join(', ');
                for (const el of document.querySelectorAll(sel)) {
                    if (isContentAnchor(el)) {
                        return { id: el.id, text: cleanAnchorText(el) };
                    }
                }
            }
            return null;
        }"""
    )


def find_visible_code_tabs_index(page: Any) -> int:
    """Return index of first visible .code-tabs[data-code-tabs] (outside closed <details>/[hidden]) with >=2 tabs, or -1."""
    return int(
        page.evaluate(
            """() => {
                const roots = Array.from(document.querySelectorAll('#chapter-content .code-tabs[data-code-tabs]'));
                for (let i = 0; i < roots.length; i++) {
                    const root = roots[i];
                    if (root.closest('details:not([open]), [hidden]')) continue;
                    const st = getComputedStyle(root);
                    const r = root.getBoundingClientRect();
                    if (st.display === 'none' || st.visibility === 'hidden' || r.width <= 0 || r.height <= 0) continue;
                    const tabs = root.querySelectorAll('.code-tablist[role="tablist"] button[role="tab"]');
                    if (tabs.length >= 2) return i;
                }
                return -1;
            }"""
        )
    )


def get_chapter_authored_text(page: Any) -> str:
    """Read full authored #chapter-content textContent excluding <svg>, <script>, <style>, labs & #mobile-toc
    so prose inside collapsed <details class='optional-deep'> or inactive .code-tab-panel is included."""
    return str(
        page.evaluate(
            """() => {
                const root = document.querySelector('#chapter-content');
                if (!root) return '';
                const clone = root.cloneNode(true);
                clone.querySelectorAll('svg, script, style, .lab-mount, .lab-card, #mobile-toc').forEach(el => el.remove());
                return clone.textContent || '';
            }"""
        )
    )


def snapshot_nav_chapter_state(page: Any, chapter_id: str) -> dict[str, Any] | None:
    """Capture contract-neutral sidebar nav DOM & pseudo-element state for chapter_id (ignoring active route classes)."""
    return page.evaluate(
        """(ch) => {
            const a = document.querySelector(`#chapter-nav a.nav-chapter[data-chapter="${ch}"]`);
            if (!a) return null;
            const clsTokens = Array.from(a.classList)
                .filter(c => c !== 'active' && c !== 'is-active' && c !== 'current')
                .sort();
            const ds = {};
            for (const k of Object.keys(a.dataset).sort()) {
                ds[k] = a.dataset[k];
            }
            return {
                cls: clsTokens,
                html: a.innerHTML,
                dataset: ds,
                afterContent: getComputedStyle(a, '::after').content || '',
                beforeContent: getComputedStyle(a, '::before').content || '',
            };
        }""",
        chapter_id,
    )


def toggle_chapter_mastery(page: Any, chapter_id: str) -> dict[str, Any]:
    """Click .chapter-mastery-btn, verify aria-pressed flips, and inspect prefs + contract-neutral sidebar state."""
    btn = page.locator(".chapter-mastery-btn").first
    btn.wait_for(state="visible", timeout=3000)
    before_pressed = btn.get_attribute("aria-pressed")
    nav_before = snapshot_nav_chapter_state(page, chapter_id)
    btn.click()
    after_pressed = btn.get_attribute("aria-pressed")
    assert after_pressed != before_pressed, (
        f".chapter-mastery-btn aria-pressed did not flip on click ({before_pressed!r} -> {after_pressed!r})"
    )
    nav_after = snapshot_nav_chapter_state(page, chapter_id)
    completed = get_completed_chapters_pref(page)
    return {
        "beforePressed": before_pressed,
        "ariaPressed": after_pressed,
        "completedChapters": completed,
        "navBefore": nav_before,
        "navAfter": nav_after,
    }


def assert_deep_link_opens_details(page: Any, base_url: str, chapter_id: str, slug: str) -> None:
    """Navigate fresh to /llm/#<chapter_id>/<slug> and assert all ancestor <details> auto-opened."""
    goto_llm(page, base_url, f"{chapter_id}/{slug}", expected_chapter=chapter_id)
    page.wait_for_timeout(250)
    audit = page.evaluate(
        """(s) => {
            const el = document.getElementById(s);
            if (!el) return { found: false };
            const ancestors = [];
            let cur = el.parentElement;
            while (cur && cur !== document.body) {
                if (cur.tagName.toUpperCase() === 'DETAILS') {
                    ancestors.push(!!cur.open);
                }
                cur = cur.parentElement;
            }
            const rect = el.getBoundingClientRect();
            return {
                found: true,
                ancestorDetailsCount: ancestors.length,
                allAncestorsOpen: ancestors.length > 0 && ancestors.every(Boolean),
                height: rect.height,
                top: rect.top,
                scrollY: window.scrollY,
                innerHeight: window.innerHeight,
            };
        }""",
        slug,
    )
    assert audit["found"], f"Deep-link target #{slug} not found on #{chapter_id}"
    assert audit["ancestorDetailsCount"] >= 1, f"#{slug} is not nested inside any <details> on #{chapter_id}"
    assert audit["allAncestorsOpen"], f"Ancestor <details> did not auto-open for #{chapter_id}/{slug}: {audit}"
    assert audit["height"] > 0, f"Target #{slug} still collapsed (height=0) after deep-link: {audit}"


def check_python_file_stdlib_only(py_path: Path) -> list[str]:
    """Return any non-stdlib top-level module imports in py_path (allowing __future__ and relative imports)."""
    src = py_path.read_text(encoding="utf-8")
    tree = ast.parse(src, filename=str(py_path))
    allowed = set(sys.stdlib_module_names) | {"__future__"}
    non_stdlib: list[str] = []
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                top = alias.name.split(".")[0]
                if top not in allowed:
                    non_stdlib.append(alias.name)
        elif isinstance(node, ast.ImportFrom):
            if node.level and node.level > 0:
                continue
            if node.module:
                top = node.module.split(".")[0]
                if top not in allowed:
                    non_stdlib.append(node.module)
    return non_stdlib


def strip_hash_comments(text: str) -> str:
    """Strip YAML/shell `#` comments (full-line or whitespace-preceded outside quotes)."""
    cleaned_lines: list[str] = []
    for line in text.splitlines():
        in_sq = False
        in_dq = False
        out_chars: list[str] = []
        i = 0
        while i < len(line):
            ch = line[i]
            if ch == "\\" and in_dq and i + 1 < len(line):
                out_chars.append(ch)
                out_chars.append(line[i + 1])
                i += 2
                continue
            if ch == "'" and not in_dq:
                in_sq = not in_sq
            elif ch == '"' and not in_sq:
                in_dq = not in_dq
            elif ch == "#" and not in_sq and not in_dq:
                if i == 0 or line[i - 1].isspace():
                    break
            out_chars.append(ch)
            i += 1
        cleaned_lines.append("".join(out_chars))
    return "\n".join(cleaned_lines)


_strip_hash_comments = strip_hash_comments


def _norm_ci_js_path(token: str) -> str:
    tok = token.strip().strip("\"'")
    while tok.startswith("./"):
        tok = tok[2:]
    return tok


def assert_ci_gates_all_js(ci_text: str, required_llm_js: list[str] | tuple[str, ...]) -> None:
    """Assert .github/workflows/ci.yml genuinely runs `node --check` on ALL 15 JS files
    (app.js, sw.js, trending/trending.js, and all 12 llm/js/*.js):
    - Strips `#` comments first so commented-out lines cannot pass.
    - Anchors root JS paths strictly so `llm/js/app.js` NEVER satisfies root `app.js`.
    - Rejects bare `node --check llm/js/*.js` (which only checks the 1st expanded arg in Node!).
    - Accepts explicit single-file `node --check` commands AND genuine per-file loops
      (`for ... in ...; do ... node --check`, `find -exec ... \\;`, `xargs -n1/-L1/-I node --check`)."""
    clean = strip_hash_comments(ci_text)
    # Join shell backslash line continuations so multi-line `for` lists parse cleanly
    joined = re.sub(r"\\\n", " ", clean)
    assert re.search(r"\bnode\s+(?:--check|-c)\b", joined), "ci.yml missing active (non-comment) node --check step"

    checked_files: set[str] = set()
    llm_js_glob_looped = False
    bare_glob_hits: list[str] = []

    # 1. Genuine shell `for <var> in <items>; do ... node --check "$<var>" ... done`
    for_loop_re = re.compile(
        r"\bfor\s+([A-Za-z_][A-Za-z0-9_]*)\s+in\s+(.*?)(?:;|\n)\s*do\b(.*?)\bdone\b",
        re.S,
    )
    for m in for_loop_re.finditer(joined):
        var_name, items_raw, body = m.group(1), m.group(2), m.group(3)
        body_checks_var = bool(
            re.search(
                rf"\bnode\s+(?:--check|-c)\s+[\"']?\$(?:\{{{re.escape(var_name)}\}}|{re.escape(var_name)}\b)[\"']?",
                body,
            )
        )
        if not body_checks_var:
            continue
        for raw_tok in items_raw.split():
            tok = _norm_ci_js_path(raw_tok)
            if not tok:
                continue
            if tok == "llm/js/*.js":
                llm_js_glob_looped = True
            elif not any(ch in tok for ch in "*?["):
                checked_files.add(tok)

    # 2. Genuine `find llm/js ... -name '*.js' -exec node --check {} \;` (rejecting `+` which passes multi-args,
    # and requiring any -name/-iname filter on that find command to match wildcard *.js!)
    for m_find in re.finditer(
        r"\bfind\s+(?:\./)?llm/js\b([^\n;|&]*?)-exec\s+node\s+(?:--check|-c)\s+[\"']?\{\}[\"']?\s+(?:\\;|';'|\";\")",
        joined,
    ):
        find_predicates = m_find.group(1)
        name_filters = re.findall(r"(?:^|\s)-i?name\s+(\S+)", find_predicates)
        has_negation = bool(re.search(r"(?:^|\s)(?:-not|!)(?:\s|$)", find_predicates))
        if not has_negation and (
            not name_filters
            or all(re.fullmatch(r"[\"']?\\?\*\.js[\"']?", pat) for pat in name_filters)
        ):
            llm_js_glob_looped = True

    # 3. Genuine per-file `xargs -n1` / `xargs -n 1` / `xargs -L1` / `xargs -I... node --check`
    # (strictly rejects bare `xargs node --check` which passes multiple files to Node at once!)
    for pipe_stmt in re.split(r"(?:\n|;|&&|\|\|)", joined):
        if "|" not in pipe_stmt:
            continue
        parts = pipe_stmt.split("|")
        for idx in range(1, len(parts)):
            rhs = parts[idx].strip()
            if not re.search(
                r"\bxargs\b(?=[^\n]*?(?:-(?:n|L)\s*1\b|-I\s*\S+))[^\n]*\bnode\s+(?:--check|-c)\b",
                rhs,
            ):
                continue
            lhs = parts[idx - 1].strip()
            m_find_xargs = re.search(r"\bfind\s+(?:\./)?llm/js\b([^\n]*)", lhs)
            if m_find_xargs:
                find_predicates = m_find_xargs.group(1)
                name_filters = re.findall(r"(?:^|\s)-i?name\s+(\S+)", find_predicates)
                has_negation = bool(re.search(r"(?:^|\s)(?:-not|!)(?:\s|$)", find_predicates))
                if (
                    not has_negation
                    and bool(name_filters)
                    and all(re.fullmatch(r"[\"']?\\?\*\.js[\"']?", pat) for pat in name_filters)
                ):
                    llm_js_glob_looped = True
            if not re.search(r"\bfind\b", lhs):
                for raw_tok in lhs.split():
                    for sub_tok in re.split(r"\\[n0]", raw_tok.strip().strip("\"'")):
                        tok = _norm_ci_js_path(sub_tok)
                        if not tok:
                            continue
                        if tok == "llm/js/*.js":
                            llm_js_glob_looped = True
                        elif tok.endswith(".js") and not any(ch in tok for ch in "*?["):
                            checked_files.add(tok)

    # 4. Explicit per-command `node --check <first_file_arg>` (only 1st non-flag arg is checked by Node!)
    for seg in re.split(r"(?:\n|;|&&|\|\||\|)", joined):
        m = re.search(r"\bnode\s+(?:--check|-c)\s+(.+)$", seg.strip())
        if not m:
            continue
        args_str = m.group(1).strip()
        raw_args = args_str.split()
        first_file: str | None = None
        for a in raw_args:
            if a.startswith("-"):
                continue
            first_file = _norm_ci_js_path(a)
            break
        if not first_file or first_file.startswith("$"):
            continue
        if any(ch in first_file for ch in "*?["):
            bare_glob_hits.append(first_file)
            continue
        checked_files.add(first_file)

    required_roots = ("app.js", "sw.js", "trending/trending.js")
    missing_roots = [r for r in required_roots if r not in checked_files]
    assert not missing_roots, (
        f"ci.yml missing active node --check for root JS file(s): {missing_roots} "
        f"(detected checked files: {sorted(checked_files)})"
    )

    if not llm_js_glob_looped:
        missing_llm = [f"llm/js/{f}" for f in required_llm_js if f"llm/js/{f}" not in checked_files]
        if missing_llm:
            glob_note = (
                f" (Note: bare glob `node --check {bare_glob_hits[0]}` is INVALID because Node only checks the 1st arg!)"
                if bare_glob_hits
                else ""
            )
            raise AssertionError(
                f"ci.yml does not gate all {len(required_llm_js)} llm/js/*.js files with active node --check; "
                f"missing: {missing_llm}{glob_note}"
            )


# ---------------------------------------------------------------------------
# Subprocess Helpers
# ---------------------------------------------------------------------------

def run_cmd(
    args: list[str],
    *,
    cwd: Path,
    timeout: int = 30,
) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        args,
        cwd=str(cwd),
        capture_output=True,
        text=True,
        timeout=timeout,
    )


def run_node_check(js_path: Path) -> tuple[int, str, str]:
    proc = subprocess.run(
        ["node", "--check", str(js_path)],
        capture_output=True,
        text=True,
        timeout=15,
    )
    return proc.returncode, proc.stdout.strip(), proc.stderr.strip()
