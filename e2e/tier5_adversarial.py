"""Tier 5: White-Box Adversarial Hardening & Regression Suite (`T5_01`-`T5_51`).

Verifies every v1 (Cycles 1-5) and v2 (M6 Phase 2: BUG-A1..A6, GAP-M6B-01..07,
plus syntax highlighter ReDoS, SVG lightbox, code-tabs, scrollspy, mobile 375px
expanded overflow, 51 chapter SVGs, Calc 1-9 hostile proxy/subnormal fuzzing,
AutoPlay/listener leaks, and #a4 dual-lab isolation) white-box finding.
Lives strictly under `e2e/` so CI (`tests/`) remains 100% stdlib-only.
"""

from __future__ import annotations

import json
import math
import re
import subprocess
from typing import Any

from e2e.common import (
    CANONICAL_ROUTES,
    DEFAULT_HUB_LAB_ID,
    REQUIRED_LAB_IDS,
    REQUIRED_LLM_JS_FILES,
    PageTelemetry,
    TestCase,
    TestSession,
    assert_clean_page,
    assert_rel_close,
    check_elements_no_purple,
    check_no_horizontal_overflow,
    composite_bg_layers,
    composite_over,
    contrast_ratio,
    get_active_nav_chapters,
    goto_llm,
    is_forbidden_purple_indigo,
    make_test,
    parse_css_color,
    relative_luminance,
    set_theme_mode,
    wait_for_mobile_drawer_open,
    wait_for_route_settled,
)


def _node_eval_json(root_dir: Any, script: str) -> Any:
    proc = subprocess.run(
        ["node", "-e", script, str(root_dir)],
        capture_output=True,
        text=True,
        check=False,
        timeout=20,
    )
    assert proc.returncode == 0, f"Node probe failed (rc={proc.returncode}): {proc.stderr or proc.stdout}"
    return json.loads(proc.stdout)


# ---------------------------------------------------------------------------
# GAP-A1: Skip-link #main-content must preserve active chapter & focus #main-content
# ---------------------------------------------------------------------------

def t5_01_skip_link_preserves_chapter_and_focus(session: TestSession) -> None:
    with session.isolated_page() as (page, tel):
        for route in ("a2", "b4", "labs"):
            goto_llm(page, session.base_url, route)
            before = page.evaluate(
                """() => ({
                    hash: window.location.hash,
                    h1: (document.querySelector('h1')?.textContent || '').trim(),
                })"""
            )
            page.locator("a.skip-link").focus()
            page.keyboard.press("Enter")
            page.wait_for_timeout(120)

            after = page.evaluate(
                """() => ({
                    hash: window.location.hash,
                    h1: (document.querySelector('h1')?.textContent || '').trim(),
                    notices: document.querySelectorAll('.route-notice').length,
                    activeId: document.activeElement ? document.activeElement.id : '',
                })"""
            )
            assert get_active_nav_chapters(page) == [route], (
                f"Skip-link on #{route} wiped active chapter: nav={get_active_nav_chapters(page)}"
            )
            assert after["h1"] == before["h1"], (
                f"Skip-link on #{route} changed <h1> from {before['h1']!r} to {after['h1']!r}"
            )
            assert after["hash"] == before["hash"], (
                f"Skip-link on #{route} mutated hash from {before['hash']!r} to {after['hash']!r}"
            )
            assert after["notices"] == 0, f"Skip-link on #{route} showed .route-notice"
            assert after["activeId"] == "main-content", (
                f"Skip-link on #{route} failed to focus #main-content (got {after['activeId']!r})"
            )

        # Defense-in-depth: programmatic #main-content hash change from #b4 preserves chapter
        goto_llm(page, session.base_url, "b4")
        h1_b4 = page.locator("h1").first.inner_text().strip()
        page.evaluate("() => { window.location.hash = '#main-content'; }")
        page.wait_for_timeout(150)
        assert get_active_nav_chapters(page) == ["b4"], (
            f"Hash #main-content from #b4 wiped chapter: {get_active_nav_chapters(page)}"
        )
        assert page.locator("h1").first.inner_text().strip() == h1_b4
        assert page.locator(".route-notice").count() == 0, "Hash #main-content showed .route-notice"
        assert page.evaluate("() => document.activeElement?.id || ''") == "main-content"
        assert_clean_page(tel, "T5_01:skip-link-chapters")

    # Direct cold load /llm/#main-content lands cleanly on #overview with 0 notices
    with session.isolated_page() as (page, tel):
        goto_llm(page, session.base_url, "#main-content", expected_chapter="overview")
        assert page.locator(".route-notice").count() == 0, (
            "Direct load /llm/#main-content must NOT show .route-notice"
        )
        assert page.evaluate("() => document.activeElement?.id || ''") == "main-content", (
            "Direct load /llm/#main-content must focus #main-content"
        )
        assert_clean_page(tel, "T5_01:direct-main-content")

    # GAP-C2-A3: Scrolled skip-link must NOT occlude .chapter-meta-bar behind sticky #llm-header
    for label, vp in (("desktop", {"width": 1280, "height": 800}), ("mobile", {"width": 375, "height": 812})):
        with session.isolated_page(viewport=vp, reduced_motion="reduce") as (page, tel):
            goto_llm(page, session.base_url, "a1")
            page.evaluate("() => window.scrollTo(0, 1500)")
            page.wait_for_timeout(80)
            page.locator("a.skip-link").focus()
            page.keyboard.press("Enter")
            page.wait_for_timeout(120)
            geom = page.evaluate(
                """() => {
                    const hdr = document.getElementById('llm-header');
                    const meta = document.querySelector('.chapter-meta-bar');
                    return {
                        scrollY: window.scrollY,
                        activeId: document.activeElement?.id || '',
                        hdrBottom: hdr ? hdr.getBoundingClientRect().bottom : 0,
                        metaTop: meta ? meta.getBoundingClientRect().top : -1,
                    };
                }"""
            )
            assert geom["activeId"] == "main-content", f"Scrolled skip-link ({label}) lost focus: {geom}"
            assert geom["metaTop"] >= geom["hdrBottom"] - 1, (
                f"Scrolled skip-link ({label}) occluded .chapter-meta-bar behind #llm-header: {geom}"
            )
            assert_clean_page(tel, f"T5_01:scrolled-skip-link-{label}")


# ---------------------------------------------------------------------------
# GAP-A2: #search-modal keyboard focus trap, body scroll lock & / focus restore
# ---------------------------------------------------------------------------

def t5_02_search_modal_focus_trap_and_scroll_lock(session: TestSession) -> None:
    with session.isolated_page() as (page, tel):
        goto_llm(page, session.base_url, "a1")
        page.evaluate("() => window.scrollTo(0, 1000)")
        page.wait_for_timeout(80)
        page.locator("#search-trigger").focus()
        page.keyboard.press("Enter")
        page.wait_for_selector('#search-modal[aria-hidden="false"]', timeout=3000)

        lock_state = page.evaluate(
            """() => {
                const hdr = document.getElementById('llm-header');
                return {
                    hasHtmlClass: document.documentElement.classList.contains('search-open'),
                    hasBodyClass: document.body.classList.contains('search-open'),
                    htmlOverflowY: getComputedStyle(document.documentElement).overflowY,
                    bodyOverflowY: getComputedStyle(document.body).overflowY,
                    hdrTop: hdr ? hdr.getBoundingClientRect().top : -999,
                    scrollY: window.scrollY,
                    activeId: document.activeElement?.id || '',
                };
            }"""
        )
        assert lock_state["hasHtmlClass"] and lock_state["hasBodyClass"], (
            f"Open search modal must toggle search-open on html & body: {lock_state}"
        )
        assert lock_state["htmlOverflowY"] == "hidden" and lock_state["bodyOverflowY"] != "hidden", (
            f"Search modal must lock html overflowY='hidden' without breaking body sticky: {lock_state}"
        )
        assert abs(lock_state["hdrTop"]) <= 1.5, (
            f"Open search modal broke sticky #llm-header positioning: {lock_state}"
        )
        assert lock_state["activeId"] == "search-input"

        # GAP-C2-A2: Real mouse wheel over backdrop must NOT leak scroll
        page.mouse.move(40, 400)
        page.mouse.wheel(0, 600)
        page.wait_for_timeout(120)
        scroll_after_wheel = page.evaluate("() => window.scrollY")
        assert abs(scroll_after_wheel - lock_state["scrollY"]) <= 1, (
            f"Search modal wheel-lock leaked scroll: before={lock_state['scrollY']}, after={scroll_after_wheel}"
        )

        # Shift+Tab from #search-input must wrap inside .search-dialog (last result link)
        page.keyboard.press("Shift+Tab")
        shift_info = page.evaluate(
            """() => {
                const dlg = document.querySelector('#search-modal .search-dialog');
                const a = document.activeElement;
                return {
                    inDialog: !!(dlg && a && dlg.contains(a)),
                    cls: a ? a.className : '',
                    tag: a ? a.tagName : '',
                };
            }"""
        )
        assert shift_info["inDialog"] and "search-result-link" in shift_info["cls"], (
            f"Shift+Tab from #search-input escaped or failed to wrap to last result: {shift_info}"
        )

        # Repeated forward Tab (populated state) stays strictly inside .search-dialog
        visited_ids: set[str] = set()
        visited_chips: set[str] = set()
        for step in range(34):
            page.keyboard.press("Tab")
            info = page.evaluate(
                """() => {
                    const dlg = document.querySelector('#search-modal .search-dialog');
                    const a = document.activeElement;
                    return {
                        inDialog: !!(dlg && a && dlg.contains(a)),
                        id: a ? a.id : '',
                        tag: a ? a.tagName : '',
                        track: a && a.classList && a.classList.contains('search-filter-chip')
                            ? (a.getAttribute('data-track') || '')
                            : '',
                    };
                }"""
            )
            assert info["inDialog"], f"Forward Tab step {step} escaped .search-dialog: {info}"
            if info["id"]:
                visited_ids.add(info["id"])
            if info["track"]:
                visited_chips.add(info["track"])
        assert {"search-input", "search-close"}.issubset(visited_ids), (
            f"Tab cycle did not wrap cleanly across input & close: visited={visited_ids}"
        )
        assert len(visited_chips) >= 9, (
            f"Populated Tab cycle skipped track filter chips: visited_chips={visited_chips}"
        )

        # 0-result empty state focus trap (v3: last focusable in .search-dialog is glossary chip)
        page.locator("#search-input").fill("zzzznonexistent_t5_query_999")
        page.wait_for_selector("#search-results .search-empty", timeout=3000)
        page.locator("#search-input").focus()
        page.keyboard.press("Shift+Tab")
        zero_shift = page.evaluate(
            """() => {
                const dlg = document.querySelector('#search-modal .search-dialog');
                const a = document.activeElement;
                return {
                    inDialog: !!(dlg && a && dlg.contains(a)),
                    isChip: !!(a && a.classList && a.classList.contains('search-filter-chip')),
                    track: a ? (a.getAttribute('data-track') || '') : '',
                    id: a ? a.id : '',
                };
            }"""
        )
        assert zero_shift["inDialog"] and zero_shift["isChip"] and zero_shift["track"] == "glossary", (
            f"In 0-result state, Shift+Tab from #search-input must wrap to .search-filter-chip[data-track='glossary']: {zero_shift}"
        )
        zero_visited_ids: set[str] = set()
        zero_visited_chips: set[str] = set()
        for step in range(14):
            page.keyboard.press("Tab")
            z_info = page.evaluate(
                """() => {
                    const dlg = document.querySelector('#search-modal .search-dialog');
                    const a = document.activeElement;
                    return {
                        inDialog: !!(dlg && a && dlg.contains(a)),
                        id: a ? a.id : '',
                        track: a && a.classList && a.classList.contains('search-filter-chip')
                            ? (a.getAttribute('data-track') || '')
                            : '',
                    };
                }"""
            )
            assert z_info["inDialog"], f"0-result Tab step {step} escaped .search-dialog: {z_info}"
            if z_info["id"]:
                zero_visited_ids.add(z_info["id"])
            if z_info["track"]:
                zero_visited_chips.add(z_info["track"])
        assert {"search-input", "search-close"}.issubset(zero_visited_ids), (
            f"0-result Tab cycle did not wrap cleanly across input & close: {zero_visited_ids}"
        )
        assert len(zero_visited_chips) >= 9, (
            f"0-result Tab cycle missed track filter chips: {zero_visited_chips}"
        )

        # Pull back if focus somehow leaves dialog
        page.evaluate("() => { document.getElementById('main-content')?.focus(); }")
        page.keyboard.press("Tab")
        assert page.evaluate("() => document.activeElement?.id || ''") == "search-input", (
            "Tab when activeElement is outside .search-dialog must pull focus back to #search-input"
        )

        # Escape closes modal, unlocks scroll, restores focus
        page.keyboard.press("Escape")
        page.wait_for_selector('#search-modal[aria-hidden="true"]', state="attached", timeout=3000)
        closed = page.evaluate(
            """() => ({
                hasHtmlClass: document.documentElement.classList.contains('search-open'),
                hasBodyClass: document.body.classList.contains('search-open'),
                htmlOverflowY: getComputedStyle(document.documentElement).overflowY,
                activeId: document.activeElement?.id || '',
                scrollY: window.scrollY,
            })"""
        )
        assert not closed["hasHtmlClass"] and not closed["hasBodyClass"] and closed["htmlOverflowY"] != "hidden", (
            f"Closing search modal left viewport scroll locked: {closed}"
        )
        assert closed["activeId"] == "search-trigger", (
            f"Expected focus restored to #search-trigger, got {closed['activeId']!r}"
        )
        # Verify wheel scrolling resumes after closing modal
        page.mouse.move(640, 400)
        page.mouse.wheel(0, 400)
        page.wait_for_function("(y) => window.scrollY > y + 50", arg=closed["scrollY"], timeout=3000)
        scroll_resumed = page.evaluate("() => window.scrollY")
        assert scroll_resumed > closed["scrollY"] + 50, (
            f"Wheel scrolling remained stuck after closing search modal: before={closed['scrollY']}, after={scroll_resumed}"
        )
        assert_clean_page(tel, "T5_02:search-modal-focus-trap")


def t5_03_search_modal_slash_preserves_focus_restore(session: TestSession) -> None:
    with session.isolated_page() as (page, tel):
        goto_llm(page, session.base_url, "a1")
        page.locator("#search-trigger").focus()
        page.keyboard.press("Enter")
        page.wait_for_selector('#search-modal[aria-hidden="false"]', timeout=3000)

        # Focus #search-close (non-editable inside modal) and press '/'
        page.locator("#search-close").focus()
        page.keyboard.press("/")
        assert page.evaluate("() => document.activeElement?.id || ''") == "search-input", (
            "Pressing '/' on #search-close should refocus #search-input"
        )

        # Focus first result link and press '/' again
        page.locator("#search-results .search-result-link").first.focus()
        page.keyboard.press("/")
        assert page.evaluate("() => document.activeElement?.id || ''") == "search-input"

        # Pressing Escape must STILL restore focus to #search-trigger (not BODY)
        page.keyboard.press("Escape")
        page.wait_for_selector('#search-modal[aria-hidden="true"]', state="attached", timeout=3000)
        active_id = page.evaluate("() => document.activeElement?.id || ''")
        assert active_id == "search-trigger", (
            f"'/' inside open modal clobbered focus restoration: got {active_id!r}"
        )
        assert_clean_page(tel, "T5_03:search-slash-focus-restore")


# ---------------------------------------------------------------------------
# GAP-A3: Mobile drawer focus management, trap, scroll lock & restore
# ---------------------------------------------------------------------------

def t5_04_mobile_drawer_focus_trap_scroll_lock_and_restore(session: TestSession) -> None:
    with session.isolated_page(viewport={"width": 375, "height": 812}) as (page, tel):
        goto_llm(page, session.base_url, "a1")
        page.evaluate("() => window.scrollTo(0, 1000)")
        page.wait_for_timeout(80)
        page.locator("#mobile-nav-toggle").click()
        wait_for_mobile_drawer_open(page)

        open_info = page.evaluate(
            """() => {
                const sb = document.getElementById('left-sidebar');
                const hdr = document.getElementById('llm-header');
                const a = document.activeElement;
                return {
                    inSidebar: !!(sb && a && sb.contains(a)),
                    activeId: a ? a.id : '',
                    htmlOverflowY: getComputedStyle(document.documentElement).overflowY,
                    bodyOverflowY: getComputedStyle(document.body).overflowY,
                    hasHtmlNavOpen: document.documentElement.classList.contains('nav-open'),
                    hasNavOpen: document.body.classList.contains('nav-open'),
                    hdrTop: hdr ? hdr.getBoundingClientRect().top : -999,
                    scrollY: window.scrollY,
                };
            }"""
        )
        assert open_info["inSidebar"], f"Opening mobile drawer must move focus inside #left-sidebar: {open_info}"
        assert open_info["hasHtmlNavOpen"] and open_info["hasNavOpen"], (
            f"Mobile drawer must toggle nav-open on html & body: {open_info}"
        )
        assert open_info["htmlOverflowY"] == "hidden" and open_info["bodyOverflowY"] != "hidden", (
            f"Mobile drawer must lock html overflowY='hidden' without breaking body sticky: {open_info}"
        )
        assert abs(open_info["hdrTop"]) <= 1.5, (
            f"Open mobile drawer broke sticky #llm-header positioning: {open_info}"
        )

        # GAP-C2-A2: Real wheel event over mobile drawer backdrop must leak 0px
        page.mouse.move(355, 400)
        page.mouse.wheel(0, 600)
        page.wait_for_timeout(120)
        drawer_scroll_after = page.evaluate("() => window.scrollY")
        assert abs(drawer_scroll_after - open_info["scrollY"]) <= 1, (
            f"Mobile drawer wheel-lock leaked scroll: before={open_info['scrollY']}, after={drawer_scroll_after}"
        )

        # Shift+Tab and forward Tab must stay strictly inside #left-sidebar
        page.keyboard.press("Shift+Tab")
        assert page.evaluate(
            """() => {
                const sb = document.getElementById('left-sidebar');
                return !!(sb && document.activeElement && sb.contains(document.activeElement));
            }"""
        ), "Shift+Tab escaped open mobile drawer"

        for step in range(25):
            page.keyboard.press("Tab")
            inside = page.evaluate(
                """() => {
                    const sb = document.getElementById('left-sidebar');
                    return !!(sb && document.activeElement && sb.contains(document.activeElement));
                }"""
            )
            assert inside, f"Forward Tab step {step} escaped mobile drawer"

        # Clicking #sidebar-backdrop closes drawer, restores scroll & returns focus to #mobile-nav-toggle
        page.mouse.click(355, 400)
        page.wait_for_function("() => !document.body.classList.contains('nav-open')", timeout=3000)
        after_bd = page.evaluate(
            """() => ({
                hasHtmlNavOpen: document.documentElement.classList.contains('nav-open'),
                htmlOverflowY: getComputedStyle(document.documentElement).overflowY,
                activeId: document.activeElement?.id || '',
                scrollY: window.scrollY,
            })"""
        )
        assert not after_bd["hasHtmlNavOpen"] and after_bd["htmlOverflowY"] != "hidden", (
            f"Backdrop close left viewport scroll locked: {after_bd}"
        )
        assert after_bd["activeId"] == "mobile-nav-toggle", (
            f"Backdrop close must restore focus to #mobile-nav-toggle, got {after_bd['activeId']!r}"
        )

        # GAP-C2-A2: Mobile search modal also locks viewport wheel & keeps header sticky
        page.locator("#search-trigger").click()
        page.wait_for_selector('#search-modal[aria-hidden="false"]', timeout=3000)
        mob_search_before = page.evaluate(
            """() => ({
                scrollY: window.scrollY,
                hdrTop: document.getElementById('llm-header')?.getBoundingClientRect().top ?? -999,
                htmlOverflowY: getComputedStyle(document.documentElement).overflowY,
            })"""
        )
        assert mob_search_before["htmlOverflowY"] == "hidden" and abs(mob_search_before["hdrTop"]) <= 1.5, mob_search_before
        page.mouse.move(10, 760)
        page.mouse.wheel(0, 600)
        page.wait_for_timeout(120)
        assert abs(page.evaluate("() => window.scrollY") - mob_search_before["scrollY"]) <= 1, (
            "Mobile search modal leaked wheel scroll"
        )
        page.keyboard.press("Escape")
        page.wait_for_selector('#search-modal[aria-hidden="true"]', state="attached", timeout=3000)

        # Verify wheel scrolling resumes on mobile once overlays are closed
        y_unlocked = page.evaluate("() => window.scrollY")
        page.mouse.move(180, 400)
        page.mouse.wheel(0, 400)
        page.wait_for_function("(y) => window.scrollY > y + 50", arg=y_unlocked, timeout=3000)
        assert page.evaluate("() => window.scrollY") > y_unlocked + 50, (
            "Mobile wheel scroll stayed stuck after closing overlays"
        )

        # Escape closes drawer & restores focus
        page.locator("#mobile-nav-toggle").click()
        wait_for_mobile_drawer_open(page)
        page.keyboard.press("Escape")
        page.wait_for_function("() => !document.body.classList.contains('nav-open')", timeout=3000)
        assert page.evaluate("() => document.activeElement?.id || ''") == "mobile-nav-toggle"

        # Close button closes drawer & restores focus
        page.locator("#mobile-nav-toggle").click()
        wait_for_mobile_drawer_open(page)
        page.locator("#mobile-nav-close").click()
        page.wait_for_function("() => !document.body.classList.contains('nav-open')", timeout=3000)
        assert page.evaluate("() => document.activeElement?.id || ''") == "mobile-nav-toggle"

        # Reopen drawer, resize to desktop 1280x800 -> cleans up drawer & scroll lock
        page.locator("#mobile-nav-toggle").click()
        wait_for_mobile_drawer_open(page)
        page.set_viewport_size({"width": 1280, "height": 800})
        page.wait_for_function("() => !document.body.classList.contains('nav-open')", timeout=3000)
        assert page.evaluate("() => !document.documentElement.classList.contains('nav-open') && getComputedStyle(document.documentElement).overflowY !== 'hidden'")
        check_no_horizontal_overflow(page, "T5_04:desktop-after-resize")
        assert_clean_page(tel, "T5_04:mobile-drawer-a11y")


# ---------------------------------------------------------------------------
# GAP-A4: Copy-code synchronous throw fallback + honest failure state & contrast
# ---------------------------------------------------------------------------

def t5_05_copy_code_sync_throw_fallback(session: TestSession) -> None:
    with session.isolated_page() as (page, tel):
        goto_llm(page, session.base_url, "a1")
        btn = page.locator(".copy-code-btn").first
        assert btn.count() == 1

        page.evaluate(
            """() => {
                window.__t5ExecCalls = 0;
                Object.defineProperty(navigator, 'clipboard', {
                    configurable: true,
                    value: {
                        writeText() {
                            throw new TypeError('Sync clipboard error');
                        }
                    }
                });
                document.execCommand = (cmd) => {
                    if (cmd === 'copy') {
                        window.__t5ExecCalls += 1;
                        return true;
                    }
                    return false;
                };
            }"""
        )

        btn.focus()
        page.keyboard.press("Enter")
        page.wait_for_timeout(120)
        res = page.evaluate(
            """() => {
                const b = document.querySelector('.copy-code-btn');
                return {
                    execCalls: window.__t5ExecCalls,
                    text: b ? b.textContent : '',
                    isCopied: b ? b.classList.contains('is-copied') : false,
                    isFailed: b ? b.classList.contains('is-copy-failed') : false,
                    orphanTextareas: document.querySelectorAll('body > textarea').length,
                    focusKeptOnBtn: document.activeElement === b,
                };
            }"""
        )
        assert res["execCalls"] == 1, f"Expected execCommand fallback after sync throw: {res}"
        assert res["isCopied"] and not res["isFailed"] and res["text"] == "已复制 ✓", (
            f"Fallback copy UI incorrect: {res}"
        )
        assert res["orphanTextareas"] == 0, f"Leaked textarea in body: {res}"
        assert res["focusKeptOnBtn"], f"copyTextFallback dropped focus from .copy-code-btn: {res}"
        assert_clean_page(tel, "T5_05:copy-sync-throw-fallback")


def t5_06_copy_code_total_failure_honest_ui_and_contrast(session: TestSession) -> None:
    with session.isolated_page() as (page, tel):
        goto_llm(page, session.base_url, "a1")
        page.evaluate(
            """() => {
                window.__t5Unhandled = [];
                window.addEventListener('unhandledrejection', (e) => {
                    window.__t5Unhandled.push(String(e.reason));
                });
            }"""
        )

        # Case 1: writeText rejects + execCommand returns false
        page.evaluate(
            """() => {
                Object.defineProperty(navigator, 'clipboard', {
                    configurable: true,
                    value: {
                        writeText() { return Promise.reject(new Error('Permission denied')); }
                    }
                });
                document.execCommand = () => false;
            }"""
        )
        btn = page.locator(".copy-code-btn").first
        btn.click()
        page.wait_for_timeout(150)

        state1 = page.evaluate(
            """() => {
                const b = document.querySelector('.copy-code-btn');
                return {
                    text: b ? b.textContent : '',
                    isCopied: b ? b.classList.contains('is-copied') : false,
                    isFailed: b ? b.classList.contains('is-copy-failed') : false,
                    unhandled: window.__t5Unhandled,
                    orphanTextareas: document.querySelectorAll('body > textarea').length,
                };
            }"""
        )
        assert not state1["isCopied"] and state1["isFailed"], (
            f"Failed copy must NOT get .is-copied and MUST get .is-copy-failed: {state1}"
        )
        assert state1["text"] == "复制失败", f"Expected honest failure label '复制失败', got {state1}"
        assert state1["unhandled"] == [], f"Unhandled promise rejections: {state1['unhandled']}"
        assert state1["orphanTextareas"] == 0

        # Check WCAG AA contrast (>= 4.5) and anti-purple on .copy-code-btn.is-copy-failed in Light & Dark
        for theme in ("light", "dark"):
            set_theme_mode(page, theme)
            # Re-trigger failure state so it is active during inspection
            btn.click()
            page.wait_for_timeout(80)
            style_info = page.evaluate(
                """() => {
                    const b = document.querySelector('.copy-code-btn.is-copy-failed');
                    if (!b) return null;
                    const cs = getComputedStyle(b);
                    const layers = [];
                    let cur = b;
                    while (cur) {
                        const bg = getComputedStyle(cur).backgroundColor;
                        if (bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent') layers.push(bg);
                        cur = cur.parentElement;
                    }
                    return { color: cs.color, borderColor: cs.borderColor, layers };
                }"""
            )
            assert style_info is not None, f"Missing .is-copy-failed button in {theme} mode"
            fg = parse_css_color(style_info["color"])
            assert fg is not None
            canvas = (12, 14, 19) if theme == "dark" else (255, 255, 255)
            bg_rgb = composite_bg_layers(style_info["layers"], canvas)
            ratio = contrast_ratio((fg[0], fg[1], fg[2]), bg_rgb)
            assert ratio >= 4.5, (
                f".copy-code-btn.is-copy-failed contrast {ratio:.2f} < 4.5 in {theme} mode "
                f"(fg={fg}, bg={bg_rgb})"
            )
            if theme == "dark":
                assert not is_forbidden_purple_indigo(fg[0], fg[1], fg[2], fg[3]), (
                    f".copy-code-btn.is-copy-failed text color violated anti-purple: {fg}"
                )
                assert not is_forbidden_purple_indigo(bg_rgb[0], bg_rgb[1], bg_rgb[2], 1.0), (
                    f".copy-code-btn.is-copy-failed bg violated anti-purple: {bg_rgb}"
                )

        # Case 2: navigator.clipboard = undefined + execCommand throws
        page.evaluate(
            """() => {
                Object.defineProperty(navigator, 'clipboard', {
                    configurable: true,
                    value: undefined
                });
                document.execCommand = () => { throw new Error('execCommand blocked'); };
            }"""
        )
        btn.click()
        page.wait_for_timeout(120)
        state2 = page.evaluate(
            """() => {
                const b = document.querySelector('.copy-code-btn');
                return {
                    text: b ? b.textContent : '',
                    isCopied: b ? b.classList.contains('is-copied') : false,
                    isFailed: b ? b.classList.contains('is-copy-failed') : false,
                    orphanTextareas: document.querySelectorAll('body > textarea').length,
                };
            }"""
        )
        assert not state2["isCopied"] and state2["isFailed"] and state2["text"] == "复制失败", state2
        assert state2["orphanTextareas"] == 0, f"execCommand throw leaked textarea: {state2}"
        assert_clean_page(tel, "T5_06:copy-total-failure")


# ---------------------------------------------------------------------------
# GAP-A5: Root sw.js offline coexistence with /llm/ & subresource isolation
# ---------------------------------------------------------------------------

def t5_07_sw_offline_coexistence_and_subresource_isolation(session: TestSession) -> None:
    assert session.browser is not None
    # Root app.js registers ./sw.js only on https: or hostname === 'localhost'
    sw_base = session.base_url.replace("://127.0.0.1", "://localhost")
    context = session.browser.new_context(
        viewport={"width": 1280, "height": 800},
        service_workers="allow",
    )
    try:
        page = context.new_page()
        pageerrors: list[str] = []
        page.on("pageerror", lambda err: pageerrors.append(str(err)))

        # 1. Visit root / on localhost to register and activate sw.js
        page.goto(f"{sw_base}/", wait_until="load")
        sw_info = page.evaluate(
            """async () => {
                if (!('serviceWorker' in navigator)) return { supported: false };
                const reg = await Promise.race([
                    navigator.serviceWorker.ready,
                    new Promise((_, reject) => setTimeout(() => reject(new Error('SW ready timeout')), 8000)),
                ]);
                const sw = reg.active;
                if (sw && sw.state !== 'activated') {
                    await Promise.race([
                        new Promise((resolve) => {
                            sw.addEventListener('statechange', () => {
                                if (sw.state === 'activated') resolve();
                            });
                            if (sw.state === 'activated') resolve();
                        }),
                        new Promise((_, reject) => setTimeout(() => reject(new Error('SW activate timeout')), 8000)),
                    ]);
                }
                return {
                    supported: true,
                    scope: reg.scope,
                    state: reg.active ? reg.active.state : '',
                    hasController: !!navigator.serviceWorker.controller,
                };
            }"""
        )
        assert sw_info.get("supported") and sw_info.get("state") == "activated", (
            f"Service worker failed to activate on {sw_base}: {sw_info}"
        )
        if not sw_info.get("hasController"):
            page.reload(wait_until="load")
            assert page.evaluate("() => !!navigator.serviceWorker.controller"), (
                "Service worker did not take control after reload"
            )

        # 2. Go offline BEFORE visiting /llm/
        context.set_offline(True)

        # 2a. Root / offline reload must still work cleanly via precache
        page.reload(wait_until="domcontentloaded")
        assert page.locator("#nav-llm-guide").count() == 1, "Offline reload of / failed"

        # 2b. Uncached JS subresource fetch under /llm/ must reject (NEVER return root HTML!)
        js_probe = page.evaluate(
            """async () => {
                try {
                    const resp = await fetch('/llm/js/nonexistent-t5-probe.js');
                    const txt = await resp.text();
                    return { ok: resp.ok, status: resp.status, snippet: txt.slice(0, 80) };
                } catch (e) {
                    return { rejected: true, err: String(e) };
                }
            }"""
        )
        assert js_probe.get("rejected") is True, (
            f"Uncached offline JS subresource returned response instead of network error: {js_probe}"
        )

        # 2c. Uncached /llm/ navigation must NOT serve root index.html or throw Unexpected token '<'
        uncached_page = context.new_page()
        uncached_errors: list[str] = []
        uncached_page.on("pageerror", lambda err: uncached_errors.append(str(err)))
        nav_failed = False
        try:
            uncached_page.goto(f"{sw_base}/llm/", wait_until="domcontentloaded", timeout=5000)
        except Exception:
            nav_failed = True
        if not nav_failed:
            title = uncached_page.title()
            has_root_feed = uncached_page.locator("#nav-llm-guide").count() > 0
            assert not has_root_feed and "资讯看板" not in title, (
                f"Offline uncached /llm/ served root index.html! title={title!r}"
            )
        assert not any("Unexpected token '<'" in e for e in uncached_errors), (
            f"Uncached /llm/ triggered HTML-as-JS SyntaxError: {uncached_errors}"
        )
        uncached_page.close()

        # 3. Go back online, visit /llm/#a1 so SW caches /llm/ shell & assets
        context.set_offline(False)
        goto_llm(page, sw_base, "a1")
        page.wait_for_load_state("load")

        # 4. Go offline again: cached /llm/#a1 must reload cleanly with 0 pageerrors
        context.set_offline(True)
        page.reload(wait_until="domcontentloaded")
        wait_for_route_settled(page, expected_chapter="a1")
        assert page.locator("#llm-header").count() == 1
        assert get_active_nav_chapters(page) == ["a1"]

        # Uncached JS subresource from /llm/ page still rejects cleanly
        sub_probe = page.evaluate(
            """async () => {
                try {
                    const resp = await fetch('./js/nonexistent-t5-probe.js');
                    return { ok: resp.ok, status: resp.status, text: (await resp.text()).slice(0, 60) };
                } catch (e) {
                    return { rejected: true };
                }
            }"""
        )
        assert sub_probe.get("rejected") is True, f"Offline uncached JS under /llm/ leaked response: {sub_probe}"
        assert pageerrors == [], f"SW offline coexistence produced pageerrors: {pageerrors}"
    finally:
        context.close()


# ---------------------------------------------------------------------------
# GAP-B1: calcParallelism5D MoE+EP conservation & EP mesh validation
# ---------------------------------------------------------------------------

def t5_08_calc2_moe_ep_conservation_and_zero_sharding(session: TestSession) -> None:
    script = r"""
const path = require('path');
const CE = require(path.join(process.argv[1], 'llm', 'js', 'calc-engine.js'));

const d1 = CE.calcParallelism5D({
  model: 'deepseek_v3', gpu: 'h200_sxm', worldSize: 512,
  tp: 1, pp: 8, cp: 1, ep: 64, microbatches: 32,
  zeroStage: 1, optimizer: 'adamw', ppSchedule: 'dualpipe'
});
const d3 = CE.calcParallelism5D({
  model: 'deepseek_v3', gpu: 'h200_sxm', worldSize: 512,
  tp: 1, pp: 8, cp: 1, ep: 64, microbatches: 32,
  zeroStage: 3, optimizer: 'adamw', ppSchedule: 'dualpipe'
});
const kimi3 = CE.calcParallelism5D({
  model: 'kimi_k2', gpu: 'h200_sxm', worldSize: 256,
  tp: 4, pp: 4, cp: 1, ep: 16, microbatches: 32,
  zeroStage: 3, optimizer: 'adamw', ppSchedule: '1f1b'
});
const comm1 = CE.calcParallelism5D({
  model: 'deepseek_v3', worldSize: 256, tp: 4, pp: 4, cp: 4, ep: 4, zeroStage: 1
});
const comm3 = CE.calcParallelism5D({
  model: 'deepseek_v3', worldSize: 256, tp: 4, pp: 4, cp: 4, ep: 4, zeroStage: 3
});

process.stdout.write(JSON.stringify({
  d1Inputs: d1.inputs,
  d1Mem: d1.memory,
  d1Warns: d1.warnings.map(w => w.code),
  d3Mem: d3.memory,
  kimi3Inputs: kimi3.inputs,
  kimi3Mem: kimi3.memory,
  commRatio: comm3.comm.dpBytesPerStep / comm1.comm.dpBytesPerStep,
}));
"""
    res = _node_eval_json(session.root_dir, script)
    assert res["d1Inputs"]["dp"] == 64
    assert res["d1Inputs"]["expertDp"] == 1
    assert res["d1Inputs"]["epTopologyValid"] is True
    assert res["d1Warns"] == [], f"Valid dsv3_dual preset emitted unexpected warnings: {res['d1Warns']}"
    assert_rel_close(res["d1Mem"]["optimizerGB"], 31.453, rel_tol=0.005, label="dsv3_dual ZeRO-1 optimizerGB")
    assert_rel_close(res["d1Mem"]["totalStaticGB"], 58.227, rel_tol=0.005, label="dsv3_dual ZeRO-1 totalStaticGB")
    assert res["d1Mem"]["oom"] is False

    # ZeRO-3 cluster-wide parameter & optimizer conservation (DualPipe 2x weights on 671B)
    assert_rel_close(res["d3Mem"]["paramsGB"] * 512, 2.0 * 2.0 * 671.0, rel_tol=0.005, label="dsv3_dual Z3 params conservation")
    assert_rel_close(res["d3Mem"]["optimizerGB"] * 512, 2.0 * 12.0 * 671.0, rel_tol=0.005, label="dsv3_dual Z3 optimizer conservation")

    # Kimi K2 1.04T with expertDp=4 under ZeRO-3 (1x weights)
    assert res["kimi3Inputs"]["expertDp"] == 4
    assert_rel_close(res["kimi3Mem"]["paramsGB"] * 256, 2.0 * 1040.0, rel_tol=0.005, label="kimi_k2 Z3 params conservation")

    # ZeRO-3 / ZeRO-1 DP comm ratio stays exact 1.5x
    assert_rel_close(res["commRatio"], 1.5, rel_tol=0.005, label="MoE ZeRO-3/ZeRO-1 DP comm ratio")


def t5_09_calc2_invalid_ep_topology_node_and_browser(session: TestSession) -> None:
    script = r"""
const path = require('path');
const CE = require(path.join(process.argv[1], 'llm', 'js', 'calc-engine.js'));

const over = CE.calcParallelism5D({
  model: 'deepseek_v3', gpu: 'h200_sxm', worldSize: 64,
  tp: 8, pp: 8, cp: 1, ep: 64, zeroStage: 3, ppSchedule: '1f1b'
});
const nondiv = CE.calcParallelism5D({
  model: 'deepseek_v3', gpu: 'h200_sxm', worldSize: 48,
  tp: 4, pp: 2, cp: 1, ep: 16, zeroStage: 1, ppSchedule: '1f1b'
});

process.stdout.write(JSON.stringify({
  overInputs: over.inputs,
  overMem: over.memory,
  overWarns: over.warnings.map(w => w.code),
  nondivInputs: nondiv.inputs,
  nondivWarns: nondiv.warnings.map(w => w.code),
}));
"""
    res = _node_eval_json(session.root_dir, script)
    assert "invalid_ep_topology" in res["overWarns"], f"Missing invalid_ep_topology for EP=64 > DP*TP=8: {res}"
    assert res["overInputs"]["shardedEp"] == 8, f"Expected shardedEp clamped to 8, got {res['overInputs']}"
    assert_rel_close(res["overMem"]["paramsGB"] * 64, 2.0 * 671.0, rel_tol=0.005, label="Clamped EP conservation")
    assert "invalid_ep_topology" in res["nondivWarns"], f"Missing invalid_ep_topology for 24 % 16 != 0: {res}"

    # Verify live browser Calc 2 UI on #b2
    with session.isolated_page() as (page, tel):
        goto_llm(page, session.base_url, "b2")
        card = page.locator('[data-lab-widget="calc-2"]')
        card.locator('[data-preset="dsv3_dual"]').click()
        mem_text = card.locator('[data-metric="memory"]').inner_text()
        assert "58.2" in mem_text, f"dsv3_dual preset in browser did not show ~58.2 GB static memory: {mem_text!r}"
        assert card.locator('[data-warning-code="invalid_ep_topology"]').count() == 0

        # Configure impossible EP=64 on W=64, TP=8, PP=8, CP=1
        card.locator('[data-control="worldSize"]').select_option("64")
        card.locator('[data-control="tp"]').select_option("8")
        card.locator('[data-control="pp"]').select_option("8")
        card.locator('[data-control="cp"]').select_option("1")
        card.locator('[data-control="ep"]').select_option("64")
        assert card.locator('[data-warning-code="invalid_ep_topology"]').count() == 1, (
            "Browser Calc 2 must show invalid_ep_topology warning for W=64, TP=8, PP=8, EP=64"
        )
        assert_clean_page(tel, "T5_09:calc2-invalid-ep-ui")


# ---------------------------------------------------------------------------
# GAP-B2: Calc 6 <input type="number"> keyboard typing without value clobber
# ---------------------------------------------------------------------------

def t5_10_calc6_number_input_keyboard_typing_fidelity(session: TestSession) -> None:
    with session.isolated_page() as (page, tel):
        goto_llm(page, session.base_url, "c2")
        card = page.locator('[data-lab-widget="calc-6"]')
        pin = card.locator('[data-control="priceIn"]')
        pcache = card.locator('[data-control="priceCache"]')

        # 1. Select all + Backspace clears priceIn cleanly (must NOT snap back to "3")
        pin.click()
        page.keyboard.press("Control+a")
        page.keyboard.press("Backspace")
        assert pin.input_value() == "", f"Backspace failed to clear priceIn: got {pin.input_value()!r}"

        # 2. Typing "0.5" produces exact "0.5" (NOT "530") and updates cost metric live
        page.keyboard.type("0.5")
        assert pin.input_value() == "0.5", f"Typing '0.5' into priceIn corrupted value: {pin.input_value()!r}"
        cost_05 = card.locator('[data-metric="input-cost"] .lab-metric-val').inner_text().strip()
        # 38500 * 0.5/1e6 + 446500 * 0.3/1e6 = 0.01925 + 0.13395 = $0.1532
        assert cost_05 == "$0.1532", f"Expected live cost $0.1532 for priceIn=0.5, got {cost_05!r}"

        # 3. Select all + type "1.5" produces exact "1.5" (NOT "51")
        page.keyboard.press("Control+a")
        page.keyboard.type("1.5")
        assert pin.input_value() == "1.5", f"Typing '1.5' into priceIn corrupted value: {pin.input_value()!r}"

        # 4. Select all + Backspace + type "0.05" in priceCache produces exact "0.05" (NOT "0.35")
        pcache.click()
        page.keyboard.press("Control+a")
        page.keyboard.press("Backspace")
        assert pcache.input_value() == "", f"Backspace failed to clear priceCache: got {pcache.input_value()!r}"
        page.keyboard.type("0.05")
        assert pcache.input_value() == "0.05", f"Typing '0.05' into priceCache corrupted value: {pcache.input_value()!r}"
        cost_15_005 = card.locator('[data-metric="input-cost"] .lab-metric-val').inner_text().strip()
        # 38500 * 1.5/1e6 + 446500 * 0.05/1e6 = 0.05775 + 0.022325 = $0.0801
        assert cost_15_005 == "$0.0801", f"Expected live cost $0.0801, got {cost_15_005!r}"

        # 5. Reset button forces inputs back to 3 and 0.3 cleanly
        card.locator('[data-action="reset20"]').click()
        assert pin.input_value() == "3" and pcache.input_value() == "0.3", (
            f"reset20 did not restore inputs: priceIn={pin.input_value()!r}, priceCache={pcache.input_value()!r}"
        )
        assert_clean_page(tel, "T5_10:calc6-typing-fidelity")


# ---------------------------------------------------------------------------
# GAP-B3: Calc 3 dsv3_xdr preset & DeepSeek-V3 dropdown FP8 (zero replica_oom)
# ---------------------------------------------------------------------------

def t5_11_calc3_dsv3_xdr_and_dropdown_no_unfixable_oom(session: TestSession) -> None:
    with session.isolated_page() as (page, tel):
        goto_llm(page, session.base_url, "a4")
        card = page.locator('[data-lab-widget="calc-3"]')

        # 1. Built-in dsv3_xdr preset on 8xH200 must fit cleanly in FP8 + FlashMLA FP8 KV
        card.locator('[data-preset="dsv3_xdr"]').click()
        assert card.locator('[data-warning-code="replica_oom"]').count() == 0, (
            "Built-in dsv3_xdr preset must NOT trigger replica_oom on 8×H200!"
        )
        tkv_text = card.locator('[data-metric="tkv"]').inner_text()
        assert "0.33 GB" in tkv_text, f"Expected FlashMLA FP8 KV transfer (~0.33 GB @ 8192 tok), got {tkv_text!r}"

        # 2. Selecting deepseek_v3 via dropdown on H200 must also use FP8 without replica_oom
        card.locator('[data-control="model"]').select_option("llama3_70b")
        card.locator('[data-control="gpu"]').select_option("h200_sxm")
        card.locator('[data-control="model"]').select_option("deepseek_v3")
        assert card.locator('[data-warning-code="replica_oom"]').count() == 0, (
            "Dropdown DeepSeek-V3 on H200 must NOT trigger replica_oom!"
        )

        # 3. Selecting qwen3_next_80b on H100 fits cleanly without unfixable replica_oom
        card.locator('[data-control="gpu"]').select_option("h100_sxm")
        card.locator('[data-control="model"]').select_option("qwen3_next_80b")
        assert card.locator('[data-warning-code="replica_oom"]').count() == 0, (
            "Dropdown Qwen3-Next 80B on H100 must NOT trigger replica_oom!"
        )

        # 4. Legitimate A1 Q1 teaching OOM: DeepSeek-V3 FP8 (671 GB) on 8xH100 (640 GB) DOES warn
        card.locator('[data-control="model"]').select_option("deepseek_v3")
        assert card.locator('[data-warning-code="replica_oom"]').count() == 1, (
            "DeepSeek-V3 FP8 (671 GB) on 8×H100 (640 GB) should legitimately emit replica_oom"
        )
        assert_clean_page(tel, "T5_11:calc3-dsv3-fp8")


# ---------------------------------------------------------------------------
# GAP-B4: toFinite(null | "") default preservation & Calc 5 rollout length clamp
# ---------------------------------------------------------------------------

def t5_12_tofinite_null_empty_preserves_defaults(session: TestSession) -> None:
    script = r"""
const path = require('path');
const CE = require(path.join(process.argv[1], 'llm', 'js', 'calc-engine.js'));

const c1 = CE.calcRooflineAndMemory({
  batchSize: null, promptLen: '', seqLen: '   ', numGpus: false, computeUtil: [], hbmBwOverrideTBps: '   '
});
const c2 = CE.calcParallelism5D({ worldSize: null, tp: '', pp: false, microbatches: '   ', zeroStage: 0 });
const c2Bool = CE.calcParallelism5D({ worldSize: 64, tp: 8, pp: 8, globalBatch: 1024, microBatch: 1, microbatches: false });
const c2Arr = CE.calcParallelism5D({ worldSize: 64, tp: 8, pp: 8, globalBatch: 1024, microBatch: 1, microbatches: [] });
const c5 = CE.calcReasoningRL({ maxGenLen: null, epsHighDapo: '' });
const c6 = CE.calcAgentContextEconomics({
  systemTokens: null, toolSchemaTokens: '', turns: '  ', stepTokens: false,
  priceIn: null, priceCache: 0, outPerTurn: '0'
});
const c6Zero = CE.calcAgentContextEconomics({ systemTokens: 0, priceCache: '0' });

process.stdout.write(JSON.stringify({
  c1: {
    batchSize: c1.inputs.batchSize,
    promptLen: c1.inputs.promptLen,
    seqLen: c1.inputs.seqLen,
    numGpus: c1.inputs.numGpus,
    hbmBwTBps: c1.hardware.hbmBwTBps,
  },
  c2: {
    worldSize: c2.inputs.worldSize,
    tp: c2.inputs.tp,
    pp: c2.inputs.pp,
    zeroStage: c2.inputs.zeroStage,
    microbatches: c2.inputs.microbatches,
  },
  c2BoolM: c2Bool.inputs.microbatches,
  c2ArrM: c2Arr.inputs.microbatches,
  c5: { maxGenLen: c5.inputs.maxGenLen, epsHighDapo: c5.inputs.epsHighDapo },
  c6: {
    systemTokens: c6.inputs.systemTokens,
    toolSchemaTokens: c6.inputs.toolSchemaTokens,
    turns: c6.inputs.turns,
    stepTokens: c6.inputs.stepTokens,
    priceIn: c6.inputs.priceIn,
    priceCache: c6.inputs.priceCache,
    outPerTurn: c6.inputs.outPerTurn,
  },
  c6Zero: { systemTokens: c6Zero.inputs.systemTokens, priceCache: c6Zero.inputs.priceCache },
}));
"""
    res = _node_eval_json(session.root_dir, script)
    assert res["c1"] == {
        "batchSize": 32,
        "promptLen": 4096,
        "seqLen": 4096,
        "numGpus": 1,
        "hbmBwTBps": 3.35,
    }, res["c1"]
    assert res["c2"] == {
        "worldSize": 64,
        "tp": 8,
        "pp": 8,
        "zeroStage": 0,
        "microbatches": 1024,
    }, res["c2"]
    assert res["c2BoolM"] == 1024 and res["c2ArrM"] == 1024, (
        f"GAP-C2-3: microbatches boolean/array fell back to wrong constant: {res['c2BoolM']}, {res['c2ArrM']}"
    )
    assert res["c5"]["maxGenLen"] == 1000 and abs(res["c5"]["epsHighDapo"] - 0.28) < 1e-9, res["c5"]
    assert res["c6"] == {
        "systemTokens": 4000,
        "toolSchemaTokens": 6000,
        "turns": 20,
        "stepTokens": 1500,
        "priceIn": 3.0,
        "priceCache": 0.0,
        "outPerTurn": 0,
    }, res["c6"]
    assert res["c6Zero"] == {"systemTokens": 0, "priceCache": 0.0}, res["c6Zero"]


def t5_13_calc5_rollout_length_clamp_and_dom_sync(session: TestSession) -> None:
    with session.isolated_page() as (page, tel):
        goto_llm(page, session.base_url, "b4")
        card = page.locator('[data-lab-widget="calc-5"]')
        inp = card.locator('[data-rollout-len="0"]')

        # Extreme upper value clamps to 10000 across input, table, and SVG
        inp.fill("999999999")
        inp.blur()
        assert inp.input_value() == "10000", f"Unclamped input value: {inp.input_value()!r}"
        table_txt = card.locator('[data-slot="table"]').inner_text()
        svg_txt = card.locator('[data-slot="viz"] svg').text_content() or ""
        assert "|o|=10000" in table_txt and "(10000)" in svg_txt, (
            f"State/DOM desync after 999999999: table={table_txt[:120]!r}"
        )

        # Scientific notation 1e50 clamps cleanly without NaN/Infinity
        inp.fill("1e50")
        inp.blur()
        assert inp.input_value() == "10000", f"1e50 not clamped to 10000: {inp.input_value()!r}"
        assert not re.search(r"\b(?:NaN|Infinity)\b", card.inner_text())

        # Lower bound clamps to 10 and survives editor re-render on reward toggle
        inp.fill("2")
        inp.blur()
        assert inp.input_value() == "10", f"Lower bound not clamped to 10: {inp.input_value()!r}"
        card.locator('[data-toggle-reward="0"]').click()
        assert card.locator('[data-rollout-len="0"]').input_value() == "10"
        assert "|o|=10)" in card.locator('[data-slot="table"]').inner_text()
        assert_clean_page(tel, "T5_13:calc5-rollout-clamp")


# ---------------------------------------------------------------------------
# Additional White-Box Hardening Checks (Storage, Prototype Routes, Anchors, Resize)
# ---------------------------------------------------------------------------

def t5_14_localstorage_security_error_resilience(session: TestSession) -> None:
    init_js = """
        Object.defineProperty(window, 'localStorage', {
            configurable: true,
            get() { throw new DOMException('Storage blocked', 'SecurityError'); }
        });
    """
    with session.isolated_page(init_script=init_js) as (page, tel):
        goto_llm(page, session.base_url, "a1")
        page.locator("#theme-toggle").click()
        page.locator("#font-size-toggle").click()
        page.locator("#focus-mode-toggle").click()
        page.keyboard.press("/")
        page.wait_for_selector('#search-modal[aria-hidden="false"]', timeout=3000)
        page.keyboard.press("Escape")
        assert get_active_nav_chapters(page) == ["a1"]
        assert_clean_page(tel, "T5_14:localStorage-SecurityError")


def t5_15_localstorage_quota_and_hostile_json_resilience(session: TestSession) -> None:
    # (a) Hostile completedChapters (proto keys, invalid IDs, numbers, null, duplicates) + QuotaExceededError
    init_js = """
        try {
            localStorage.setItem('llm-guide:prefs', JSON.stringify({
                theme: ['dark'],
                fontSize: 123,
                focusMode: 'yes',
                collapsedTracks: 'infra',
                lastChapter: '__proto__',
                completedChapters: ['__proto__', 'constructor', 'toString', 'bogus', 123, null, 'a1', 'a1', 'a5'],
            }));
            localStorage.setItem('ai-coding-prefs', '{broken-json');
        } catch (_) {}
        Storage.prototype.setItem = function () {
            throw new DOMException('Quota exceeded', 'QuotaExceededError');
        };
    """
    with session.isolated_page(init_script=init_js) as (page, tel):
        goto_llm(page, session.base_url, "a2")
        assert page.locator("#resume-banner").is_hidden()
        initial_mastery = page.evaluate(
            """() => ({
                completedIds: Array.from(document.querySelectorAll('.nav-chapter[data-completed="true"]')).map(e => e.getAttribute('data-chapter')),
                infraBadge: document.querySelector('.nav-track-count[data-track-count="infra"]')?.textContent?.trim() || '',
                polluted: ({}.polluted !== undefined || Object.prototype.hasOwnProperty.call(Object.prototype, 'a1')),
            })"""
        )
        assert initial_mastery["completedIds"] == ["a1", "a5"], (
            f"Hostile completedChapters not sanitized/deduplicated cleanly: {initial_mastery}"
        )
        assert initial_mastery["infraBadge"] == "2/8", f"Unexpected infra badge: {initial_mastery}"
        assert not initial_mastery["polluted"], f"Prototype polluted by hostile completedChapters: {initial_mastery}"

        # Click .chapter-mastery-btn under QuotaExceededError -> toggles cleanly in memory & sidebar
        mastery_btn = page.locator('.chapter-mastery-btn[data-mastery-chapter="a2"]')
        assert mastery_btn.get_attribute("aria-pressed") == "false"
        mastery_btn.click()
        assert mastery_btn.get_attribute("aria-pressed") == "true"
        assert page.locator('.nav-track-count[data-track-count="infra"]').inner_text().strip() == "3/8"

        page.locator("#theme-toggle").click()
        page.locator(".nav-group-toggle").first.click()
        assert get_active_nav_chapters(page) == ["a2"]
        assert_clean_page(tel, "T5_15:localStorage-QuotaExceeded-hostile")

    # (b) completedChapters: null + (c) 50,000-item spam array under QuotaExceededError
    for label, payload_js, expected_ids in (
        ("null-completed", "({ completedChapters: null })", []),
        (
            "50k-spam",
            "({ completedChapters: ['__proto__', 'constructor'].concat(Array(50000).fill('a1')) })",
            ["a1"],
        ),
    ):
        sub_init = f"""
            try {{
                localStorage.setItem('llm-guide:prefs', JSON.stringify({payload_js}));
            }} catch (_) {{}}
            Storage.prototype.setItem = function () {{
                throw new DOMException('Quota exceeded', 'QuotaExceededError');
            }};
        """
        with session.isolated_page(init_script=sub_init) as (page, tel):
            goto_llm(page, session.base_url, "a1")
            done_ids = page.evaluate(
                "() => Array.from(document.querySelectorAll('.nav-chapter[data-completed=\"true\"]')).map(e => e.getAttribute('data-chapter'))"
            )
            assert done_ids == expected_ids, f"T5_15 ({label}) unexpected completedChapters: {done_ids}"
            btn = page.locator('.chapter-mastery-btn[data-mastery-chapter="a1"]')
            prev_pressed = btn.get_attribute("aria-pressed")
            btn.click()
            assert btn.get_attribute("aria-pressed") != prev_pressed, (
                f"T5_15 ({label}) mastery button failed to toggle under QuotaExceededError"
            )
            assert_clean_page(tel, f"T5_15:{label}")


def t5_16_prototype_key_hash_routes_safe(session: TestSession) -> None:
    proto_routes = [
        "#__proto__",
        "#constructor",
        "#toString",
        "#valueOf",
        "#hasOwnProperty",
        "#a1/__proto__",
        "#labs/__proto__",
        "#labs/constructor",
        "#labs/toString",
    ]
    with session.isolated_page() as (page, tel):
        goto_llm(page, session.base_url, "overview")
        for r in proto_routes:
            page.evaluate("(h) => { window.location.hash = h; }", r)
            page.wait_for_timeout(120)
            polluted = page.evaluate("() => ({}.polluted !== undefined || Object.prototype.hasOwnProperty.call(Object.prototype, 'polluted'))")
            assert not polluted, f"Object.prototype polluted on route {r}"
            assert page.locator("h1").count() == 1, f"Missing single <h1> on route {r}"
        # After #labs/toString, #labs hub must still mount a real lab widget safely
        assert page.locator("#labs-hub-root .lab-card").count() >= 1, (
            "Prototype lab slug in #labs/toString broke #labs hub rendering"
        )
        assert_clean_page(tel, "T5_16:prototype-key-routes")


def t5_17_all_internal_chapter_and_deeplink_anchors_resolve(session: TestSession) -> None:
    script = r"""
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const jsDir = path.join(process.argv[1], 'llm', 'js');
const ctx = { window: {}, globalThis: null, console };
ctx.globalThis = ctx.window;
for (const fname of [
  'data-registry.js',
  'content-overview.js',
  'content-foundations.js',
  'content-infra.js',
  'content-infra-2.js',
  'content-infra-3.js',
  'content-training.js',
  'content-training-2.js',
  'content-training-3.js',
  'content-agent.js',
  'content-agent-2.js',
  'content-agent-3.js',
]) {
  vm.runInNewContext(fs.readFileSync(path.join(jsDir, fname), 'utf8'), ctx, { filename: fname });
}
const G = ctx.window.LLMGuide;
const validIds = new Set(G.manifest.map(m => m.id));
const validLabIds = new Set(G.labCatalog.map(l => l.id));
const idMap = {};
for (const cid of Object.keys(G.chapters)) {
  const html = String(G.chapters[cid].html || '');
  const ids = new Set();
  const re = /\bid\s*=\s*["']([^"']+)["']/gi;
  let m;
  while ((m = re.exec(html)) !== null) ids.add(m[1]);
  idMap[cid] = ids;
}

const broken = [];
const deepLinks = [];
let totalLinks = 0;
for (const cid of Object.keys(G.chapters)) {
  const html = String(G.chapters[cid].html || '');
  const re = /\bhref\s*=\s*["']#([^"']+)["']/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    totalLinks += 1;
    const raw = m[1];
    const slash = raw.indexOf('/');
    const head = (slash >= 0 ? raw.slice(0, slash) : raw).toLowerCase();
    const slug = slash >= 0 ? decodeURIComponent(raw.slice(slash + 1)) : '';
    if (validIds.has(head)) {
      if (slug) {
        if (head === 'labs') {
          if (!validLabIds.has(slug)) broken.push({ from: cid, href: '#' + raw, reason: 'unknown lab' });
        } else if (!idMap[head] || !idMap[head].has(slug)) {
          broken.push({ from: cid, href: '#' + raw, reason: 'missing target slug' });
        } else {
          deepLinks.push('#' + head + '/' + slug);
        }
      }
    } else if (!idMap[cid] || !idMap[cid].has(raw)) {
      broken.push({ from: cid, href: '#' + raw, reason: 'unknown chapter/anchor' });
    }
  }
}
process.stdout.write(JSON.stringify({
  chapterCount: Object.keys(G.chapters).length,
  totalLinks,
  broken,
  uniqueDeepLinks: Array.from(new Set(deepLinks)),
}));
"""
    res = _node_eval_json(session.root_dir, script)
    assert res["chapterCount"] == 29, f"Expected all 29 content chapters loaded, got {res['chapterCount']}"
    assert res["totalLinks"] >= 900, f"Unexpectedly few internal links across 29 chapters: {res['totalLinks']}"
    assert res["broken"] == [], f"Broken internal chapter/deep-link anchors: {res['broken']}"

    # Verify ALL unique deep links plus the 4 real non-heading deep links in live browser with header clearance
    non_heading_links = [
        "#a1/a1-decode-walkthrough",
        "#a4/a4-deep-layer-pipe",
        "#a5/a5-deep-rocev2-pfc",
        "#a6/a6-deep-sdc-replay",
    ]
    all_live_links = list(dict.fromkeys(res["uniqueDeepLinks"] + non_heading_links))
    assert len(all_live_links) >= 10, f"Expected rich set of live deep links, got {len(all_live_links)}"
    with session.isolated_page(reduced_motion="reduce") as (page, tel):
        for href in all_live_links:
            chap, slug = href.lstrip("#").split("/", 1)
            goto_llm(page, session.base_url, href, expected_chapter=chap)
            page.wait_for_timeout(80)
            assert page.locator(".route-notice").count() == 0, f"Deep link {href} triggered .route-notice"
            geom = page.evaluate(
                """(id) => {
                    const el = document.getElementById(id);
                    const hdr = document.getElementById('llm-header');
                    if (!el) return null;
                    const r = el.getBoundingClientRect();
                    return {
                        top: r.top,
                        height: r.height,
                        inClosedDetails: !!el.closest('details:not([open])'),
                        hdrBottom: hdr ? hdr.getBoundingClientRect().bottom : 0,
                    };
                }""",
                slug,
            )
            assert geom is not None and geom["height"] > 0 and not geom["inClosedDetails"], (
                f"Deep link target #{slug} missing/hidden on #{chap}: {geom}"
            )
            assert geom["top"] >= geom["hdrBottom"] - 1.0, (
                f"Deep link {href} occluded by sticky #llm-header: {geom}"
            )
        assert_clean_page(tel, "T5_17:internal-anchors-live")


def t5_18_mobile_focus_mode_drawer_and_search_resize_resilience(session: TestSession) -> None:
    init_js = """
        localStorage.setItem('llm-guide:prefs', JSON.stringify({ focusMode: true, theme: 'dark', fontSize: 'm' }));
    """
    with session.isolated_page(viewport={"width": 375, "height": 812}, init_script=init_js) as (page, tel):
        goto_llm(page, session.base_url, "b2")
        assert page.locator("#mobile-nav-toggle").is_visible(), (
            "Mobile drawer toggle must stay visible even when focusMode=true"
        )
        page.locator("#mobile-nav-toggle").click()
        wait_for_mobile_drawer_open(page)
        assert page.evaluate(
            "() => !!document.getElementById('left-sidebar')?.contains(document.activeElement)"
        )
        page.keyboard.press("Escape")
        page.wait_for_function("() => !document.body.classList.contains('nav-open')", timeout=3000)

        # Open search modal at 375px, resize to 1280px and back to 375px -> zero overflow & focus still trapped
        page.locator("#search-trigger").click()
        page.wait_for_selector('#search-modal[aria-hidden="false"]', timeout=3000)
        check_no_horizontal_overflow(page, "T5_18:search-375")
        page.set_viewport_size({"width": 1280, "height": 800})
        page.wait_for_timeout(80)
        check_no_horizontal_overflow(page, "T5_18:search-1280")
        page.set_viewport_size({"width": 375, "height": 812})
        page.wait_for_timeout(80)
        check_no_horizontal_overflow(page, "T5_18:search-375-return")
        page.keyboard.press("Shift+Tab")
        assert page.evaluate(
            "() => !!document.querySelector('#search-modal .search-dialog')?.contains(document.activeElement)"
        )
        page.keyboard.press("Escape")
        page.wait_for_selector('#search-modal[aria-hidden="true"]', state="attached", timeout=3000)
        assert not page.evaluate("() => document.body.classList.contains('search-open')")
        assert_clean_page(tel, "T5_18:mobile-focus-search-resize")


# ---------------------------------------------------------------------------
# Cycle 2 Adversarial Hardening Regressions (`GAP-C2-A1`..`A7`, `GAP-C2-1`..`3`)
# ---------------------------------------------------------------------------

def t5_19_sw_offline_canonical_redirects_and_ignore_search(session: TestSession) -> None:
    assert session.browser is not None
    sw_base = session.base_url.replace("://127.0.0.1", "://localhost")
    context = session.browser.new_context(
        viewport={"width": 1280, "height": 800},
        service_workers="allow",
    )
    try:
        page = context.new_page()
        pageerrors: list[str] = []
        failed_assets: list[str] = []
        page.on("pageerror", lambda err: pageerrors.append(str(err)))
        page.on(
            "requestfailed",
            lambda req: (
                None
                if (req.url.endswith("/trending/data/all.json") or req.url.endswith("/trending/data/index.json"))
                else failed_assets.append(f"{req.url} ({req.failure})")
            ),
        )

        # 1. Activate SW on root /
        page.goto(f"{sw_base}/", wait_until="load")
        sw_ready = page.evaluate(
            """async () => {
                const reg = await Promise.race([
                    navigator.serviceWorker.ready,
                    new Promise((_, reject) => setTimeout(() => reject(new Error('SW timeout')), 8000)),
                ]);
                const sw = reg.active;
                if (sw && sw.state !== 'activated') {
                    await Promise.race([
                        new Promise((resolve) => {
                            sw.addEventListener('statechange', () => {
                                if (sw.state === 'activated') resolve();
                            });
                            if (sw.state === 'activated') resolve();
                        }),
                        new Promise((_, reject) => setTimeout(() => reject(new Error('SW activate timeout')), 8000)),
                    ]);
                }
                return { state: reg.active ? reg.active.state : '', hasCtrl: !!navigator.serviceWorker.controller };
            }"""
        )
        assert sw_ready["state"] == "activated", f"SW failed to activate: {sw_ready}"
        if not sw_ready["hasCtrl"]:
            page.reload(wait_until="load")

        # 2. Cache ONLY query-parameterized /llm/?utm=1#a1 and /trending/?utm=1 online
        page.goto(f"{sw_base}/llm/?utm=1#a1", wait_until="load")
        wait_for_route_settled(page, expected_chapter="a1")
        page.goto(f"{sw_base}/trending/?utm=1", wait_until="load")
        expected_cache_urls = (
            ["/llm/?utm=1", "/llm/styles.css"]
            + [f"/llm/js/{fname}" for fname in REQUIRED_LLM_JS_FILES]
            + ["/trending/?utm=1", "/trending/trending.css", "/trending/trending.js"]
        )
        page.wait_for_function(
            """async (urls) => {
                for (const u of urls) {
                    const hit = await caches.match(u);
                    if (!hit) return false;
                }
                return true;
            }""",
            arg=expected_cache_urls,
            timeout=5000,
        )

        # 3. Go offline and test all canonical redirect + ignoreSearch paths
        expected_nav_count = len(CANONICAL_ROUTES)
        failed_assets.clear()
        context.set_offline(True)

        # 3a. /llm#b2 (no trailing slash) -> redirects cleanly to /llm/#b2 with 0 failed CSS/JS
        page.goto(f"{sw_base}/llm#b2", wait_until="load")
        wait_for_route_settled(page, expected_chapter="b2")
        no_slash_llm = page.evaluate(
            """() => ({
                pathname: window.location.pathname,
                hash: window.location.hash,
                h1Count: document.querySelectorAll('h1').length,
                navChapters: document.querySelectorAll('a.nav-chapter').length,
                hasLLMGuide: !!window.LLMGuide,
            })"""
        )
        assert no_slash_llm["pathname"] == "/llm/", f"/llm#b2 did not canonical-redirect: {no_slash_llm}"
        assert no_slash_llm["hash"] == "#b2", f"/llm#b2 lost hash after redirect: {no_slash_llm}"
        assert no_slash_llm["h1Count"] == 1 and no_slash_llm["navChapters"] == expected_nav_count and no_slash_llm["hasLLMGuide"], (
            f"Offline /llm#b2 failed to render full v2 shell: {no_slash_llm}"
        )
        assert failed_assets == [], f"Offline /llm#b2 failed asset requests: {failed_assets}"

        # 3b. Bare /llm/ hits cached /llm/?utm=1 via { ignoreSearch: true }
        page.goto(f"{sw_base}/llm/#c1", wait_until="load")
        wait_for_route_settled(page, expected_chapter="c1")
        assert page.locator("h1").count() == 1 and page.locator("a.nav-chapter").count() == expected_nav_count
        assert failed_assets == [], f"Offline /llm/#c1 (ignoreSearch) failed asset requests: {failed_assets}"

        # 3b2. Split v2/v3 chapters + labs-v2.js/labs-v3.js work completely offline
        for v2_chap, v2_lab in (("f1", "lab-sampling"), ("a5", "calc-8"), ("c6", "calc-9"), ("c7", "lab-rag")):
            page.goto(f"{sw_base}/llm#{v2_chap}", wait_until="load")
            wait_for_route_settled(page, expected_chapter=v2_chap)
            v2_info = page.evaluate(
                """(labId) => ({
                    pathname: window.location.pathname,
                    hash: window.location.hash,
                    h1Count: document.querySelectorAll('h1').length,
                    navChapters: document.querySelectorAll('a.nav-chapter').length,
                    hasLab: !!document.querySelector(`[data-lab-widget="${labId}"]`),
                })""",
                v2_lab,
            )
            assert v2_info == {
                "pathname": "/llm/",
                "hash": f"#{v2_chap}",
                "h1Count": 1,
                "navChapters": expected_nav_count,
                "hasLab": True,
            }, f"Offline v2 split chapter /llm#{v2_chap} failed: {v2_info}"
            assert failed_assets == [], f"Offline /llm#{v2_chap} failed asset requests: {failed_assets}"

        # 3c. Nested subpath /llm/foo/bar?q=1 redirects to /llm/?q=1
        page.goto(f"{sw_base}/llm/foo/bar?q=1#a3", wait_until="load")
        wait_for_route_settled(page, expected_chapter="a3")
        nested_info = page.evaluate(
            """() => ({
                pathname: window.location.pathname,
                search: window.location.search,
                hash: window.location.hash,
                h1Count: document.querySelectorAll('h1').length,
            })"""
        )
        assert nested_info == {"pathname": "/llm/", "search": "?q=1", "hash": "#a3", "h1Count": 1}, nested_info
        assert failed_assets == [], f"Offline /llm/foo/bar failed asset requests: {failed_assets}"

        # 3d. /trending (no trailing slash) redirects to /trending/ with 0 CSS/JS failures
        page.goto(f"{sw_base}/trending", wait_until="load")
        assert page.evaluate("() => window.location.pathname") == "/trending/", (
            f"Offline /trending did not redirect to /trending/: {page.url}"
        )
        assert failed_assets == [], f"Offline /trending failed CSS/JS requests: {failed_assets}"

        assert pageerrors == [], f"SW offline redirects produced pageerrors: {pageerrors}"
    finally:
        context.close()


def t5_20_hashchange_overlay_dismissal_and_hidden_trigger_focus_restore(session: TestSession) -> None:
    # (a) Browser Back closes open #search-modal and unlocks scroll
    with session.isolated_page() as (page, tel):
        goto_llm(page, session.base_url, "a1")
        goto_llm(page, session.base_url, "b2")
        page.locator("#search-trigger").click()
        page.wait_for_selector('#search-modal[aria-hidden="false"]', timeout=3000)
        assert page.evaluate("() => document.documentElement.classList.contains('search-open')")

        page.go_back()
        wait_for_route_settled(page, expected_chapter="a1")
        after_back = page.evaluate(
            """() => ({
                ariaHidden: document.getElementById('search-modal')?.getAttribute('aria-hidden'),
                htmlOpen: document.documentElement.classList.contains('search-open'),
                bodyOpen: document.body.classList.contains('search-open'),
                overflowY: getComputedStyle(document.documentElement).overflowY,
            })"""
        )
        assert after_back["ariaHidden"] == "true" and not after_back["htmlOpen"] and not after_back["bodyOpen"], (
            f"Browser Back left #search-modal stuck open: {after_back}"
        )
        assert after_back["overflowY"] != "hidden", f"Browser Back left scroll locked: {after_back}"

        # (d) Opening search from #focus-mode-toggle (desktop-only), resizing to 375px, pressing Esc -> #search-trigger
        page.locator("#focus-mode-toggle").focus()
        page.keyboard.press("/")
        page.wait_for_selector('#search-modal[aria-hidden="false"]', timeout=3000)
        page.set_viewport_size({"width": 375, "height": 812})
        page.wait_for_timeout(80)
        page.keyboard.press("Escape")
        page.wait_for_selector('#search-modal[aria-hidden="true"]', state="attached", timeout=3000)
        assert page.evaluate("() => document.activeElement?.id || ''") == "search-trigger", (
            "Escape after hiding desktop-only trigger must fall back to #search-trigger (not BODY)"
        )
        assert_clean_page(tel, "T5_20:back-search-and-desktop-hide")

    # (b) & (c) Mobile drawer Back dismissal + drawer-trigger hidden after 375->1280 resize
    with session.isolated_page(viewport={"width": 375, "height": 812}) as (page, tel):
        goto_llm(page, session.base_url, "a1")
        goto_llm(page, session.base_url, "b2")
        page.locator("#mobile-nav-toggle").click()
        wait_for_mobile_drawer_open(page)

        page.go_back()
        wait_for_route_settled(page, expected_chapter="a1")
        drawer_back = page.evaluate(
            """() => ({
                htmlNav: document.documentElement.classList.contains('nav-open'),
                bodyNav: document.body.classList.contains('nav-open'),
                overflowY: getComputedStyle(document.documentElement).overflowY,
            })"""
        )
        assert not drawer_back["htmlNav"] and not drawer_back["bodyNav"] and drawer_back["overflowY"] != "hidden", (
            f"Browser Back left mobile drawer stuck open: {drawer_back}"
        )

        # Open drawer -> press '/' -> resize 375 -> 1280 -> press Escape -> #search-trigger (not BODY)
        page.locator("#mobile-nav-toggle").click()
        wait_for_mobile_drawer_open(page)
        page.keyboard.press("/")
        page.wait_for_selector('#search-modal[aria-hidden="false"]', timeout=3000)
        page.set_viewport_size({"width": 1280, "height": 800})
        page.wait_for_timeout(100)
        page.keyboard.press("Escape")
        page.wait_for_selector('#search-modal[aria-hidden="true"]', state="attached", timeout=3000)
        restored = page.evaluate(
            """() => ({
                id: document.activeElement?.id || '',
                tag: document.activeElement?.tagName || '',
            })"""
        )
        assert restored["id"] == "search-trigger" and restored["tag"] != "BODY", (
            f"Closing search after mobile->desktop resize dropped focus to {restored}"
        )
        assert_clean_page(tel, "T5_20:back-drawer-and-resize-restore")

    # (e) v2 #diagram-lightbox dismissal on Browser Back & detached .diagram-zoom-btn Esc fallback
    with session.isolated_page() as (page, tel):
        goto_llm(page, session.base_url, "a1")
        goto_llm(page, session.base_url, "a2")
        page.locator(".diagram-zoom-btn").first.click()
        page.wait_for_selector('#diagram-lightbox[aria-hidden="false"]', timeout=3000)
        assert page.evaluate("() => document.documentElement.classList.contains('lightbox-open')")
        assert page.locator("#lightbox-stage svg").count() == 1

        page.go_back()
        wait_for_route_settled(page, expected_chapter="a1")
        lb_back = page.evaluate(
            """() => ({
                ariaHidden: document.getElementById('diagram-lightbox')?.getAttribute('aria-hidden'),
                htmlLb: document.documentElement.classList.contains('lightbox-open'),
                stageChildren: document.getElementById('lightbox-stage')?.children.length ?? -1,
                overflowY: getComputedStyle(document.documentElement).overflowY,
            })"""
        )
        assert lb_back == {
            "ariaHidden": "true",
            "htmlLb": False,
            "stageChildren": 0,
            "overflowY": lb_back["overflowY"],
        } and lb_back["overflowY"] != "hidden", (
            f"Browser Back left #diagram-lightbox stuck or stage dirty: {lb_back}"
        )

        # Detached .diagram-zoom-btn trigger -> Esc falls back cleanly to #main-content (not BODY)
        page.locator(".diagram-zoom-btn").first.click()
        page.wait_for_selector('#diagram-lightbox[aria-hidden="false"]', timeout=3000)
        page.evaluate("() => document.querySelector('.diagram-zoom-btn')?.remove()")
        page.keyboard.press("Escape")
        page.wait_for_selector('#diagram-lightbox[aria-hidden="true"]', state="attached", timeout=3000)
        lb_esc = page.evaluate(
            "() => ({ id: document.activeElement?.id || '', tag: document.activeElement?.tagName || '' })"
        )
        assert lb_esc["id"] == "main-content" and lb_esc["tag"] != "BODY", (
            f"Esc with detached lightbox trigger dropped focus to {lb_esc}"
        )
        assert_clean_page(tel, "T5_20:lightbox-back-and-detached-trigger")


def t5_21_labs_same_hash_search_jump_scrolls_to_workspace(session: TestSession) -> None:
    with session.isolated_page(reduced_motion="reduce") as (page, tel):
        goto_llm(page, session.base_url, "labs")
        page.locator("#hub-tab-calc-5").click()
        page.wait_for_function("() => window.location.hash === '#labs/calc-5'", timeout=3000)

        # Scroll down to bottom directory well past #labs-workspace
        page.evaluate("() => window.scrollTo(0, document.documentElement.scrollHeight)")
        page.wait_for_timeout(80)
        scroll_before = page.evaluate("() => window.scrollY")
        assert scroll_before > 800, f"Expected scrolled position on #labs, got scrollY={scroll_before}"

        # Open search, query calc-5, jump to same-hash #labs/calc-5
        page.keyboard.press("/")
        page.wait_for_selector('#search-modal[aria-hidden="false"]', timeout=3000)
        page.locator("#search-input").fill("calc-5")
        page.wait_for_selector('#search-results a.search-result-link[href="#labs/calc-5"]', timeout=3000)
        page.keyboard.press("Enter")
        page.wait_for_selector('#search-modal[aria-hidden="true"]', state="attached", timeout=3000)
        page.wait_for_timeout(150)

        after = page.evaluate(
            """() => {
                const ws = document.getElementById('labs-workspace');
                const tab = document.getElementById('hub-tab-calc-5');
                return {
                    scrollY: window.scrollY,
                    wsTop: ws ? ws.getBoundingClientRect().top : -999,
                    selected: tab ? tab.getAttribute('aria-selected') : '',
                    hash: window.location.hash,
                };
            }"""
        )
        assert after["selected"] == "true" and after["hash"] == "#labs/calc-5", after
        assert after["scrollY"] < 400 and 0 <= after["wsTop"] <= 200, (
            f"Same-hash #labs/calc-5 search jump failed to scroll to #labs-workspace: before={scroll_before}, after={after}"
        )
        assert_clean_page(tel, "T5_21:labs-same-hash-search-jump")


def t5_22_copy_code_async_race_and_fallback_focus_preserve(session: TestSession) -> None:
    # (a) Async double-click out-of-order race: slow failing Click 1 must NOT overwrite fast succeeding Click 2
    #     and must NOT even invoke copyTextFallback / document.execCommand transiently.
    with session.isolated_page() as (page, tel):
        goto_llm(page, session.base_url, "a1")
        page.evaluate(
            """() => {
                window.__t5CopyCalls = 0;
                window.__t5ExecCalls = 0;
                window.__t5Reject1 = null;
                window.__t5Resolve2 = null;
                Object.defineProperty(navigator, 'clipboard', {
                    configurable: true,
                    value: {
                        writeText() {
                            window.__t5CopyCalls += 1;
                            const n = window.__t5CopyCalls;
                            return new Promise((resolve, reject) => {
                                if (n === 1) {
                                    window.__t5Reject1 = reject;
                                } else if (n === 2) {
                                    window.__t5Resolve2 = resolve;
                                } else {
                                    resolve();
                                }
                            });
                        }
                    }
                });
                document.execCommand = () => {
                    window.__t5ExecCalls += 1;
                    return false;
                };
            }"""
        )
        btn = page.locator(".copy-code-btn").first
        btn.click()
        page.wait_for_function("() => typeof window.__t5Reject1 === 'function'", timeout=3000)
        btn.click()
        page.wait_for_function("() => typeof window.__t5Resolve2 === 'function'", timeout=3000)

        # Resolve Click 2 first -> button transitions cleanly to copied state
        page.evaluate("() => window.__t5Resolve2()")
        page.wait_for_function(
            """() => {
                const b = document.querySelector('.copy-code-btn');
                return !!b && b.textContent === '已复制 ✓' && b.classList.contains('is-copied');
            }""",
            timeout=3000,
        )
        mid = page.evaluate(
            """() => {
                const b = document.querySelector('.copy-code-btn');
                return { text: b.textContent, copied: b.classList.contains('is-copied'), failed: b.classList.contains('is-copy-failed') };
            }"""
        )
        assert mid == {"text": "已复制 ✓", "copied": True, "failed": False}, f"Click 2 did not succeed: {mid}"

        # Now reject stale Click 1 -> must NOT overwrite Click 2 AND must NOT invoke execCommand fallback
        page.evaluate(
            """() => {
                window.__t5Reject1(new Error('slow fail'));
                return Promise.resolve()
                    .then(() => Promise.resolve())
                    .then(() => new Promise((r) => requestAnimationFrame(() => r())));
            }"""
        )
        fin = page.evaluate(
            """() => {
                const b = document.querySelector('.copy-code-btn');
                return {
                    text: b.textContent,
                    copied: b.classList.contains('is-copied'),
                    failed: b.classList.contains('is-copy-failed'),
                    execCalls: window.__t5ExecCalls,
                };
            }"""
        )
        assert fin == {"text": "已复制 ✓", "copied": True, "failed": False, "execCalls": 0}, (
            f"Stale Click 1 overwrote Click 2 or invoked fallback execCommand: {fin}"
        )
        assert_clean_page(tel, "T5_22:copy-async-race")

    # (b) Keyboard copyTextFallback preserves focus on .copy-code-btn without scroll jump (desktop & mobile)
    for label, vp in (("desktop", {"width": 1280, "height": 800}), ("mobile", {"width": 375, "height": 812})):
        with session.isolated_page(viewport=vp) as (page, tel):
            goto_llm(page, session.base_url, "a1")
            page.evaluate(
                """() => {
                    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
                    document.execCommand = (cmd) => cmd === 'copy';
                }"""
            )
            btn = page.locator(".copy-code-btn").first
            btn.scroll_into_view_if_needed()
            btn.focus()
            y_before = page.evaluate("() => window.scrollY")
            page.keyboard.press("Enter")
            page.wait_for_function(
                "() => document.querySelector('.copy-code-btn')?.textContent === '已复制 ✓'",
                timeout=3000,
            )
            res = page.evaluate(
                """() => {
                    const b = document.querySelector('.copy-code-btn');
                    return {
                        activeIsBtn: document.activeElement === b,
                        activeTag: document.activeElement?.tagName || '',
                        scrollY: window.scrollY,
                        text: b ? b.textContent : '',
                    };
                }"""
            )
            assert res["text"] == "已复制 ✓", res
            assert res["activeIsBtn"] and res["activeTag"] != "BODY", (
                f"copyTextFallback ({label}) lost keyboard focus: {res}"
            )
            assert abs(res["scrollY"] - y_before) <= 2, (
                f"copyTextFallback ({label}) jumped scroll: before={y_before}, after={res['scrollY']}"
            )
            assert_clean_page(tel, f"T5_22:fallback-focus-{label}")


def t5_23_live_os_color_scheme_change_syncs_theme_aria(session: TestSession) -> None:
    with session.isolated_page(color_scheme="light") as (page, tel):
        goto_llm(page, session.base_url, "overview")

        def read_theme_state() -> dict[str, Any]:
            return page.evaluate(
                """() => {
                    const btn = document.getElementById('theme-toggle');
                    return {
                        dataTheme: document.documentElement.dataset.theme || '',
                        pressed: btn ? btn.getAttribute('aria-pressed') : '',
                        label: btn ? btn.getAttribute('aria-label') : '',
                        bg: getComputedStyle(document.body).backgroundColor,
                    };
                }"""
            )

        s0 = read_theme_state()
        assert s0["dataTheme"] == "" and s0["pressed"] == "false" and "浅色" in s0["label"], s0

        # Switch OS color scheme to dark live -> ARIA & canvas both update deterministically
        page.emulate_media(color_scheme="dark")
        page.wait_for_function(
            "() => document.getElementById('theme-toggle')?.getAttribute('aria-pressed') === 'true'",
            timeout=3000,
        )
        s1 = read_theme_state()
        assert s1["dataTheme"] == "" and s1["pressed"] == "true" and "深色" in s1["label"], (
            f"Live OS switch to dark desynced #theme-toggle ARIA: {s1}"
        )
        assert s1["bg"] == "rgb(12, 14, 19)", f"Dark canvas did not activate on OS switch: {s1}"

        # Switch OS back to light live -> ARIA & canvas return to light deterministically
        page.emulate_media(color_scheme="light")
        page.wait_for_function(
            "() => document.getElementById('theme-toggle')?.getAttribute('aria-pressed') === 'false'",
            timeout=3000,
        )
        s2 = read_theme_state()
        assert s2["pressed"] == "false" and "浅色" in s2["label"], f"Live OS switch back to light failed: {s2}"

        # Manual override to explicit 'light' ignores subsequent OS switches (non-vacuous MQL event wait)
        page.locator("#theme-toggle").click()  # explicit dark
        page.locator("#theme-toggle").click()  # explicit light
        page.wait_for_function("() => document.documentElement.dataset.theme === 'light'", timeout=3000)
        page.evaluate(
            """() => {
                window.__t5MqChanged = false;
                window.__t5Mq = window.matchMedia('(prefers-color-scheme: dark)');
                window.__t5Mq.addEventListener('change', () => {
                    window.__t5MqChanged = true;
                }, { once: true });
            }"""
        )
        page.emulate_media(color_scheme="dark")
        page.wait_for_function("() => window.__t5MqChanged === true", timeout=3000)
        page.evaluate("() => new Promise((r) => requestAnimationFrame(() => r()))")
        s3 = read_theme_state()
        assert s3["dataTheme"] == "light" and s3["pressed"] == "false" and s3["bg"] != "rgb(12, 14, 19)", (
            f"Manual light override was broken by OS color-scheme change: {s3}"
        )
        assert_clean_page(tel, "T5_23:live-os-color-scheme")


def t5_24_calc1_hybrid_gdn_override_node_and_ui(session: TestSession) -> None:
    script = r"""
const path = require('path');
const CE = require(path.join(process.argv[1], 'llm', 'js', 'calc-engine.js'));

const ll = CE.calcRooflineAndMemory({ model: 'llama3_70b', attentionOverride: 'hybrid_gdn', seqLen: 131072, batchSize: 16 });
const ds = CE.calcRooflineAndMemory({ model: 'deepseek_v3', attentionOverride: 'hybrid_gdn', seqLen: 131072, batchSize: 16 });
const qw = CE.calcRooflineAndMemory({ model: 'qwen3_next_80b', seqLen: 131072, batchSize: 16 });

const expectedLlAttnFlops = 4 * 16 * 0.25 * 80 * 64 * 128 * 131072
  + 6 * 16 * 0.75 * 80 * 32 * 128 * 128;
const expectedLlDecodeFlops = 2 * 16 * CE.MODEL_PRESETS.llama3_70b.activeParams + expectedLlAttnFlops;

process.stdout.write(JSON.stringify({
  llStateBytes: ll.kv.stateBytesPerSeq,
  llStateMiB: ll.kv.stateMiBPerSeq,
  llDecodeFlops: ll.decode.flops,
  expectedLlDecodeFlops,
  dsStateBytes: ds.kv.stateBytesPerSeq,
  dsStateMiB: ds.kv.stateMiBPerSeq,
  qwStateBytes: qw.kv.stateBytesPerSeq,
  qwStateMiB: qw.kv.stateMiBPerSeq,
}));
"""
    res = _node_eval_json(session.root_dir, script)
    assert res["llStateBytes"] == 62914560, f"llama3_70b hybrid_gdn state wrong: {res}"
    assert_rel_close(res["llStateMiB"], 60.0, rel_tol=1e-6, label="llama3_70b hybrid_gdn MiB")
    assert_rel_close(res["llDecodeFlops"], res["expectedLlDecodeFlops"], rel_tol=1e-6, label="llama3_70b hybrid_gdn decode FLOPs")
    assert res["dsStateBytes"] == 47972352, f"deepseek_v3 hybrid_gdn state wrong: {res}"
    assert_rel_close(res["dsStateMiB"], 45.75, rel_tol=1e-6, label="deepseek_v3 hybrid_gdn MiB")
    assert res["qwStateBytes"] == 37748736 and abs(res["qwStateMiB"] - 36.0) < 1e-6, res

    # Live Chromium verification on #a3
    with session.isolated_page() as (page, tel):
        goto_llm(page, session.base_url, "a3")
        card = page.locator('[data-lab-widget="calc-1"]')
        card.locator('[data-control="model"]').select_option("llama3_70b")
        card.locator('[data-control="attentionOverride"]').select_option("hybrid_gdn")
        card_text = card.inner_text()
        assert "60.0 MiB" in card_text and "= 60.00 MiB/序列" in card_text, (
            f"Calc 1 #a3 llama3_70b hybrid_gdn missing 60.00 MiB: {card_text[:400]!r}"
        )
        assert not re.search(r"(?<!\d)0\.00 MiB/序列", card_text), "Calc 1 #a3 rendered understated 0.00 MiB/序列!"

        card.locator('[data-control="model"]').select_option("deepseek_v3")
        ds_text = card.inner_text()
        assert "= 45.75 MiB/序列" in ds_text and not re.search(r"(?<!\d)0\.00 MiB/序列", ds_text), (
            f"Calc 1 #a3 deepseek_v3 hybrid_gdn missing 45.75 MiB/序列: {ds_text[:400]!r}"
        )
        assert_clean_page(tel, "T5_24:calc1-hybrid-gdn-ui")


def t5_25_calc4_flashmla_fp8_scale_bytes_scaling_node_and_ui(session: TestSession) -> None:
    script = r"""
const path = require('path');
const CE = require(path.join(process.argv[1], 'llm', 'js', 'calc-engine.js'));

const c4_1024 = CE.calcAttentionRoPEMoE({ model: 'deepseek_v3', d_c: 1024, seqLen: 131072 }).attention.byId.flashmla_fp8;
const c4_256 = CE.calcAttentionRoPEMoE({ model: 'deepseek_v3', d_c: 256, seqLen: 131072 }).attention.byId.flashmla_fp8;
const c4_512 = CE.calcAttentionRoPEMoE({ model: 'deepseek_v3', d_c: 512, seqLen: 131072 }).attention.byId.flashmla_fp8;
const c1_1024 = CE.calcRooflineAndMemory({ model: { id: 'deepseek_v3', d_c: 1024 }, kvPrecision: 'fp8', seqLen: 131072 }).kv;

process.stdout.write(JSON.stringify({
  c4_1024,
  c4_256,
  c4_512,
  c1_1024: {
    bytesPerLayer: c1_1024.bytesPerLayer,
    bytesPerToken: c1_1024.bytesPerToken,
    at128KGB: c1_1024.at128KGB,
  },
}));
"""
    res = _node_eval_json(session.root_dir, script)
    assert res["c4_1024"]["kvBytesPerLayerPerTok"] == 1184, res["c4_1024"]
    assert res["c4_1024"]["kvBytesPerToken"] == 72224, res["c4_1024"]
    assert_rel_close(res["c4_1024"]["hbmReadGBTotal"], 9.4665, rel_tol=0.002, label="Calc4 d_c=1024 128K GB")
    assert_rel_close(res["c4_1024"]["arithmeticIntensity"], 456.65, rel_tol=0.002, label="Calc4 d_c=1024 AI")

    assert res["c4_256"]["kvBytesPerLayerPerTok"] == 392, res["c4_256"]
    assert res["c4_512"]["kvBytesPerLayerPerTok"] == 656 and res["c4_512"]["kvBytesPerToken"] == 40016, res["c4_512"]
    assert_rel_close(res["c4_512"]["hbmReadGBTotal"], 5.245, rel_tol=0.002, label="Calc4 d_c=512 128K GB")

    assert res["c1_1024"]["bytesPerLayer"] == 1184 and res["c1_1024"]["bytesPerToken"] == 72224, res["c1_1024"]
    assert_rel_close(res["c1_1024"]["at128KGB"], 9.4665, rel_tol=0.002, label="Calc1 custom d_c=1024 128K GB")

    # Live Chromium verification on #b1
    with session.isolated_page() as (page, tel):
        goto_llm(page, session.base_url, "b1")
        card = page.locator('[data-lab-widget="calc-4"]')
        card.locator('[data-control="seqLen"]').select_option("131072")

        def set_dc(val: int) -> str:
            card.locator('[data-control="d_c"]').evaluate(
                "(el, v) => { el.value = String(v); el.dispatchEvent(new Event('input', { bubbles: true })); }",
                val,
            )
            return card.locator('[data-slot="table"]').inner_text()

        txt_1024 = set_dc(1024)
        svg_1024 = card.locator('[data-slot="viz"] svg').text_content() or ""
        assert "1,184" in txt_1024 and "9.467" in txt_1024 and "456.65" in txt_1024 and "9.47 GB" in svg_1024, (
            f"Calc 4 #b1 d_c=1024 did not match Chapter B1 Q1 (1,184 B/layer, 9.467/9.47 GB, AI=456.65): {txt_1024!r}"
        )
        txt_256 = set_dc(256)
        assert "392" in txt_256, f"Calc 4 #b1 d_c=256 did not show 392 B/layer: {txt_256!r}"
        txt_512 = set_dc(512)
        svg_512 = card.locator('[data-slot="viz"] svg').text_content() or ""
        assert "656" in txt_512 and "5.245" in txt_512 and "5.24 GB" in svg_512, (
            f"Calc 4 #b1 d_c=512 baseline broken: {txt_512!r}"
        )
        assert_clean_page(tel, "T5_25:calc4-flashmla-scale-ui")


# ---------------------------------------------------------------------------
# Cycle 3 Scope B Adversarial Hardening Regressions (`GAP-C3-B1`..`B6`)
# ---------------------------------------------------------------------------

def t5_26_calc1_qwen_h200_fp8_preset_fits_without_oom(session: TestSession) -> None:
    script = r"""
const path = require('path');
const CE = require(path.join(process.argv[1], 'llm', 'js', 'calc-engine.js'));
const res = CE.calcRooflineAndMemory({
  gpu: 'h200_sxm',
  model: 'qwen3_next_80b',
  weightPrecision: 'fp8',
  kvPrecision: 'bf16',
  attentionOverride: 'model',
  numGpus: 1,
  promptLen: 4096,
  seqLen: 131072,
  batchSize: 8,
});
process.stdout.write(JSON.stringify({
  weightsGB: res.memory.weightsGB,
  fitsInMemory: res.memory.fitsInMemory,
  weightsExceedHbm: res.memory.weightsExceedHbm,
  maxBatchSize: res.memory.maxBatchSize,
  warnings: res.warnings.map((w) => w.code),
}));
"""
    node_res = _node_eval_json(session.root_dir, script)
    assert_rel_close(node_res["weightsGB"], 80.0, rel_tol=1e-6, label="qwen_h200 FP8 weightsGB")
    assert node_res["fitsInMemory"] is True and node_res["weightsExceedHbm"] is False, node_res
    assert node_res["maxBatchSize"] >= 14, f"Expected B_max >= 14 for Qwen3-Next 80B FP8 on 1xH200, got {node_res}"
    assert node_res["warnings"] == [], f"Expected 0 warnings for qwen_h200 FP8 preset, got {node_res}"

    with session.isolated_page() as (page, tel):
        goto_llm(page, session.base_url, "a1")
        card = page.locator('[data-lab-widget="calc-1"]')
        preset_btn = card.locator('[data-preset="qwen_h200"]')
        assert "FP8" in (preset_btn.inner_text() or ""), (
            f"qwen_h200 preset button label must indicate FP8: {preset_btn.inner_text()!r}"
        )
        preset_btn.click()
        page.wait_for_function(
            """() => {
                const c = document.querySelector('[data-lab-widget="calc-1"]');
                if (!c) return false;
                return c.querySelector('[data-control="model"]')?.value === 'qwen3_next_80b'
                    && c.querySelector('[data-control="weightPrecision"]')?.value === 'fp8';
            }""",
            timeout=3000,
        )
        assert card.locator('[data-warning-code="oom_weights"]').count() == 0, (
            "qwen_h200 preset emitted oom_weights warning in live Calc 1!"
        )
        assert card.locator('[data-slot="warnings"] [data-warning-code]').count() == 0, (
            f"qwen_h200 preset emitted unexpected warnings: {card.locator('[data-slot=\"warnings\"]').inner_text()!r}"
        )
        # Switch to KV & HBM submode to verify live B_max and 80.0 GB FP8 weights bar
        card.locator('[data-submode="kv"]').click()
        page.wait_for_selector('[data-lab-widget="calc-1"] [data-metric="bmax"]', timeout=3000)
        bmax_txt = card.locator('[data-metric="bmax"]').inner_text()
        assert "OOM" not in bmax_txt, f"qwen_h200 [data-metric='bmax'] showed OOM: {bmax_txt!r}"
        m = re.search(r"(\d+)\s*req", bmax_txt)
        assert m and int(m.group(1)) >= 14, f"Expected B_max >= 14 req in UI, got {bmax_txt!r}"
        assert "80.0 GB" in (card.locator('[data-slot="viz"] svg').text_content() or ""), (
            "Expected 80.0 GB FP8 weights in live Calc 1 KV/HBM SVG"
        )
        assert_clean_page(tel, "T5_26:calc1-qwen-h200-fp8")


def t5_27_react_scenarios_exact_accounting_and_live_context_rot(session: TestSession) -> None:
    script = r"""
const path = require('path');
const CE = require(path.join(process.argv[1], 'llm', 'js', 'calc-engine.js'));

const report = [];
for (const sc of CE.REACT_SCENARIOS) {
  const rec = { id: sc.id, modes: {} };
  for (const modeKey of ['withGuardrail', 'naive']) {
    const m = sc.modes[modeKey];
    const steps = m.steps;
    const sumTok = steps.reduce((a, s) => a + s.metrics.contextTokens, 0);
    const weightedHit = Math.round(
      (steps.reduce((a, s) => a + s.metrics.contextTokens * (s.metrics.kvCacheHitPct / 100), 0) / sumTok) * 1000
    ) / 10;

    let cumExact = 0;
    let cumFromPct = 0;
    const stepChecks = [];
    for (let i = 0; i < steps.length; i++) {
      const ctx = steps[i].metrics.contextTokens;
      const hit = steps[i].metrics.kvCacheHitPct;
      const declaredCum = steps[i].metrics.cumulativeCostUsd;
      let expectedHit = null;
      let exactCached = ctx * (hit / 100);
      if (modeKey === 'withGuardrail') {
        expectedHit = i === 0 ? 0.0 : Math.round((steps[i - 1].metrics.contextTokens / ctx) * 1000) / 10;
        exactCached = i === 0 ? 0 : steps[i - 1].metrics.contextTokens;
      }
      cumExact += ((ctx - exactCached) * 3.0 + exactCached * 0.3) / 1e6;
      const pctCached = ctx * (hit / 100);
      cumFromPct += ((ctx - pctCached) * 3.0 + pctCached * 0.3) / 1e6;
      stepChecks.push({
        step: i + 1,
        ctx,
        hit,
        expectedHit,
        declaredCum,
        exactCum: Math.round(cumExact * 10000) / 10000,
        pctCum: Math.round(cumFromPct * 10000) / 10000,
      });
    }
    rec.modes[modeKey] = {
      outcome: m.outcome,
      summary: m.summary,
      metricsSummary: m.metricsSummary,
      stepsLen: steps.length,
      sumTok,
      weightedHit,
      lastStepCum: steps[steps.length - 1].metrics.cumulativeCostUsd,
      stepChecks,
    };
  }
  report.push(rec);
}
process.stdout.write(JSON.stringify(report));
"""
    scenarios = _node_eval_json(session.root_dir, script)
    assert len(scenarios) == 5, f"Expected all 5 v3 REACT_SCENARIOS, got {len(scenarios)}"
    expected_scenario_ids = {
        "basic-tool-call-101",
        "oom-kv-regression",
        "pr-prompt-injection",
        "mcp-rugpull-saga",
        "interleaved-cliff-compaction",
    }
    assert {sc["id"] for sc in scenarios} == expected_scenario_ids, (
        f"Unexpected REACT_SCENARIOS IDs: {[sc['id'] for sc in scenarios]}"
    )
    for sc in scenarios:
        for mode_key in ("withGuardrail", "naive"):
            m = sc["modes"][mode_key]
            ms = m["metricsSummary"]
            assert ms["turns"] == m["stepsLen"], f"{sc['id']}.{mode_key}: turns != steps.length ({ms})"
            assert ms["totalInputTokens"] == m["sumTok"], (
                f"{sc['id']}.{mode_key}: totalInputTokens {ms['totalInputTokens']} != sum {m['sumTok']}"
            )
            assert ms["kvHitRatePct"] == m["weightedHit"], (
                f"{sc['id']}.{mode_key}: kvHitRatePct {ms['kvHitRatePct']} != weighted {m['weightedHit']}"
            )
            assert ms["estimatedCostUsd"] == m["lastStepCum"], (
                f"{sc['id']}.{mode_key}: estimatedCostUsd {ms['estimatedCostUsd']} != lastStep {m['lastStepCum']}"
            )
            prev_cum = 0.0
            for chk in m["stepChecks"]:
                if mode_key == "withGuardrail":
                    assert chk["hit"] == chk["expectedHit"], f"{sc['id']} WG step {chk['step']} hit mismatch: {chk}"
                assert chk["declaredCum"] == chk["exactCum"], f"{sc['id']}.{mode_key} step {chk['step']} exact cost mismatch: {chk}"
                assert chk["declaredCum"] == chk["pctCum"], f"{sc['id']}.{mode_key} step {chk['step']} pct cost mismatch: {chk}"
                assert chk["declaredCum"] > prev_cum, f"{sc['id']}.{mode_key} step {chk['step']} cost not strictly increasing: {chk}"
                prev_cum = chk["declaredCum"]

        wg = sc["modes"]["withGuardrail"]
        nv = sc["modes"]["naive"]
        assert wg["outcome"] == "success" and nv["outcome"] == "failure", sc["id"]
        assert wg["metricsSummary"]["estimatedCostUsd"] < nv["metricsSummary"]["estimatedCostUsd"], sc["id"]
        assert wg["metricsSummary"]["kvHitRatePct"] > nv["metricsSummary"]["kvHitRatePct"], sc["id"]
        assert wg["metricsSummary"]["totalInputTokens"] < nv["metricsSummary"]["totalInputTokens"], sc["id"]

        if sc["id"] == "oom-kv-regression":
            assert "5 步" in wg["summary"] and "4 步" not in wg["summary"], (
                f"Scenario 1 WG summary contradicts 5-step trajectory: {wg['summary']!r}"
            )
            for idx in (0, 1, 2, 3):
                ctx = nv["stepChecks"][idx]["ctx"]
                assert ctx > 40000, f"Scenario 1 naive Step {idx + 1} dropped below Context Rot threshold: {ctx}"

    # Live Chromium verification on #c1: Scenario 0 default renders 3 steps, then Scenario 1 naive Steps 1..4 render red is-danger Context Rot
    with session.isolated_page() as (page, tel):
        goto_llm(page, session.base_url, "c1")
        card = page.locator('[data-lab-widget="react-stepper"]')
        page.wait_for_function(
            """() => {
                const el = document.querySelector('[data-lab-widget="react-stepper"] [data-metric="react-step"]');
                return !!el && el.textContent.includes('Step 1 / 3');
            }""",
            timeout=3000,
        )
        card.locator('[data-scenario="1"]').click()
        card.locator('[data-ablation="naive"]').click()
        page.wait_for_function(
            """() => document.querySelector('[data-lab-widget="react-stepper"] [data-ablation="naive"]')?.getAttribute('aria-pressed') === 'true'""",
            timeout=3000,
        )
        seen_costs: list[float] = []
        for step_num in range(1, 5):
            if step_num > 1:
                card.locator('[data-nav="next"]').click()
            page.wait_for_function(
                """(n) => {
                    const el = document.querySelector('[data-lab-widget="react-stepper"] [data-metric="react-step"]');
                    return !!el && el.textContent.includes('Step ' + n + ' / 4');
                }""",
                arg=step_num,
                timeout=3000,
            )
            info = card.evaluate(
                """(c) => {
                    const ctx = c.querySelector('[data-metric="react-ctx"]');
                    const cost = c.querySelector('[data-metric="react-cost"] .lab-metric-val');
                    return {
                        ctxCls: ctx ? ctx.className : '',
                        ctxText: ctx ? ctx.textContent : '',
                        costText: cost ? cost.textContent.trim() : '',
                    };
                }"""
            )
            assert "is-danger" in info["ctxCls"] and "is-ok" not in info["ctxCls"], (
                f"Scenario 1 naive Step {step_num} rendered wrong context card tone: {info}"
            )
            assert "Context Rot" in info["ctxText"] and "精简健康上下文" not in info["ctxText"], (
                f"Scenario 1 naive Step {step_num} contradicted Context Rot prose: {info}"
            )
            m_cost = re.search(r"\$([0-9.]+)", info["costText"])
            assert m_cost is not None, f"Missing cost on Step {step_num}: {info}"
            val = float(m_cost.group(1))
            if seen_costs:
                assert val > seen_costs[-1], f"Cumulative cost did not increase on Step {step_num}: {seen_costs} -> {val}"
            seen_costs.append(val)
        assert_clean_page(tel, "T5_27:react-accounting-context-rot")


def t5_28_calc6_periodic_mutation_compaction_and_table_sync(session: TestSession) -> None:
    script = r"""
const path = require('path');
const CE = require(path.join(process.argv[1], 'llm', 'js', 'calc-engine.js'));

const nonMutComp = CE.calcAgentContextEconomics({
  turns: 60, cacheStable: false, mutateEvery: 3, compactionEnabled: true
});
const onMutComp = CE.calcAgentContextEconomics({
  turns: 60, cacheStable: false, mutateEvery: 7, compactionEnabled: true
});
const periodic4 = CE.calcAgentContextEconomics({
  turns: 20, cacheStable: false, mutateEvery: 4, compactionEnabled: false
});

process.stdout.write(JSON.stringify({
  nonMutTurn50: nonMutComp.active.turns[49],
  onMutTurn50: onMutComp.active.turns[49],
  periodic4Active: periodic4.active,
  periodic4Mutated: periodic4.mutated,
}));
"""
    node_res = _node_eval_json(session.root_dir, script)
    t50_keep = node_res["nonMutTurn50"]
    assert t50_keep["compacted"] is True and t50_keep["cacheBroken"] is False, t50_keep
    assert t50_keep["cachedTokens"] == 10000, (
        f"Non-mutation compaction turn dropped intact static prefix (expected 10000): {t50_keep}"
    )
    assert t50_keep["uncachedTokens"] == t50_keep["contextTokens"] - 10000, t50_keep

    t50_break = node_res["onMutTurn50"]
    assert t50_break["compacted"] is True and t50_break["cacheBroken"] is True and t50_break["cachedTokens"] == 0, t50_break

    # Live Chromium verification on #c2
    with session.isolated_page() as (page, tel):
        goto_llm(page, session.base_url, "c2")
        card = page.locator('[data-lab-widget="calc-6"]')

        # 1. Pre-select mutateEvery=3 in stable mode, then click breakPrefix -> must preserve mutateEvery=3!
        card.locator('[data-control="mutateEvery"]').evaluate(
            "(el) => { el.value = '3'; el.dispatchEvent(new Event('input', { bubbles: true })); }"
        )
        page.wait_for_function(
            """() => document.querySelector('[data-lab-widget="calc-6"] [data-out="mutateEvery"]')?.textContent.includes('每 3 轮')""",
            timeout=3000,
        )
        card.locator('[data-action="breakPrefix"]').click()
        page.wait_for_function(
            """() => document.querySelector('[data-lab-widget="calc-6"] [data-action="breakPrefix"]')?.getAttribute('aria-pressed') === 'true'""",
            timeout=3000,
        )
        preserved = card.evaluate(
            """(c) => ({
                sliderVal: c.querySelector('[data-control="mutateEvery"]')?.value || '',
                outText: c.querySelector('[data-out="mutateEvery"]')?.textContent || '',
                activeRowCount: c.querySelectorAll('tbody tr[data-active-row="true"]').length,
                activeRowKind: c.querySelector('tbody tr[data-active-row="true"]')?.getAttribute('data-row-kind') || '',
            })"""
        )
        assert preserved["sliderVal"] == "3" and "每 3 轮" in preserved["outText"], (
            f"breakPrefix clobbered user-chosen mutateEvery=3: {preserved}"
        )
        assert preserved["activeRowCount"] == 1 and preserved["activeRowKind"] == "periodic", preserved

        # 2. Drag mutateEvery to 4 -> highlighted table row strictly matches Active KPI cards & Worst-Case sits below
        card.locator('[data-control="mutateEvery"]').evaluate(
            "(el) => { el.value = '4'; el.dispatchEvent(new Event('input', { bubbles: true })); }"
        )
        page.wait_for_function(
            """() => document.querySelector('[data-lab-widget="calc-6"] tr[data-active-row="true"]')?.textContent.includes('每 4 轮破坏前缀')""",
            timeout=3000,
        )
        dom_sync = card.evaluate(
            """(c) => {
                const kpiTotal = c.querySelector('[data-metric="total-input"] .lab-metric-val')?.textContent.trim() || '';
                const kpiHit = c.querySelector('[data-metric="hit-rate"] .lab-metric-val')?.textContent.trim() || '';
                const kpiHitFull = c.querySelector('[data-metric="hit-rate"]')?.textContent.trim() || '';
                const kpiCost = c.querySelector('[data-metric="input-cost"] .lab-metric-val')?.textContent.trim() || '';
                const activeRows = c.querySelectorAll('tbody tr[data-active-row="true"]');
                const cells = activeRows.length === 1 ? Array.from(activeRows[0].querySelectorAll('td')).map(td => td.textContent.trim()) : [];
                const worstRow = c.querySelector('tbody tr[data-row-kind="mutated"]');
                return {
                    kpiTotal, kpiHit, kpiHitFull, kpiCost,
                    activeRowCount: activeRows.length,
                    cells,
                    worstActive: worstRow ? worstRow.hasAttribute('data-active-row') : null,
                    worstText: worstRow ? worstRow.textContent.trim() : '',
                };
            }"""
        )
        assert dom_sync["activeRowCount"] == 1 and len(dom_sync["cells"]) == 6, dom_sync
        assert "每 4 轮破坏前缀 (Active)" in dom_sync["cells"][0], dom_sync
        assert dom_sync["cells"][1] == dom_sync["kpiTotal"], f"Table totalInput != KPI: {dom_sync}"
        assert dom_sync["cells"][2] in dom_sync["kpiHitFull"], f"Table uncachedTokens not in KPI card: {dom_sync}"
        assert dom_sync["cells"][3] == dom_sync["kpiHit"], f"Table hitRate != KPI: {dom_sync}"
        assert dom_sync["cells"][4] == dom_sync["kpiCost"], f"Table inputCost != KPI: {dom_sync}"
        assert dom_sync["worstActive"] is False and "$1.4550" in dom_sync["worstText"], dom_sync
        assert_clean_page(tel, "T5_28:calc6-periodic-mutation-ui")


def t5_29_calc3_decode_pool_full_horizon_and_svg_geometry(session: TestSession) -> None:
    script = r"""
const path = require('path');
const CE = require(path.join(process.argv[1], 'llm', 'js', 'calc-engine.js'));

const presets = {
  ll70_ndr: { gpu: 'h100_sxm', model: 'llama3_70b', gpusPerReplica: 2, weightPrecision: 'bf16', kvPrecision: 'bf16', promptLen: 4096, outputLen: 512, chunkSize: 512, decodeBatch: 16, arrivalRate: 1.5, totalReplicas: 8, prefillReplicas: 3, linkBwGBps: 50, ttftSloMs: 800, tpotSloMs: 50 },
  dsv3_xdr: { gpu: 'h200_sxm', model: 'deepseek_v3', gpusPerReplica: 8, weightPrecision: 'fp8', kvPrecision: 'fp8', promptLen: 8192, outputLen: 512, chunkSize: 512, decodeBatch: 32, arrivalRate: 3.0, totalReplicas: 8, prefillReplicas: 3, linkBwGBps: 100, ttftSloMs: 600, tpotSloMs: 45 },
  slow_eth: { gpu: 'gb200_gpu', model: 'llama3_70b', gpusPerReplica: 4, weightPrecision: 'fp8', kvPrecision: 'bf16', promptLen: 16384, outputLen: 256, chunkSize: 512, decodeBatch: 16, arrivalRate: 1.5, totalReplicas: 8, prefillReplicas: 4, linkBwGBps: 25, ttftSloMs: 1200, tpotSloMs: 50 },
};

const out = {};
for (const [k, p] of Object.entries(presets)) {
  const r = CE.calcPDDisaggregation(p);
  const dec = r.timelines.disaggregated.filter((e) => e.lane === 'Decode 池');
  let maxGap = 0;
  for (let i = 1; i < dec.length; i++) {
    maxGap = Math.max(maxGap, Math.abs(dec[i].startMs - dec[i - 1].endMs));
  }
  const req12Dur = dec.filter((e) => e.reqId === 'Req #1+#2').reduce((a, e) => a + e.durationMs, 0);
  out[k] = {
    horizonMs: r.timelines.horizonMs,
    bars: dec.length,
    firstStart: dec.length ? dec[0].startMs : -1,
    lastEnd: dec.length ? dec[dec.length - 1].endMs : -1,
    coverage: dec.reduce((a, e) => a + e.durationMs, 0) / r.timelines.horizonMs,
    maxGap,
    hasReq1: dec.some((e) => e.reqId === 'Req #1'),
    hasReq12: dec.some((e) => e.reqId === 'Req #1+#2'),
    req12Frac: req12Dur / r.timelines.horizonMs,
  };
}
process.stdout.write(JSON.stringify(out));
"""
    node_res = _node_eval_json(session.root_dir, script)
    for preset_id, d in node_res.items():
        assert abs(d["firstStart"]) < 1e-6 and abs(d["lastEnd"] - d["horizonMs"]) < 1e-4, (preset_id, d)
        assert d["coverage"] >= 0.999 and d["maxGap"] < 1e-6, (preset_id, d)
        assert d["hasReq1"] and d["hasReq12"] and d["req12Frac"] >= 0.18, (preset_id, d)

    # Live Chromium SVG geometry & overlap audit across all 3 presets on #a4
    with session.isolated_page() as (page, tel):
        goto_llm(page, session.base_url, "a4")
        card = page.locator('[data-lab-widget="calc-3"]')
        for preset_id, expected_bw in (("ll70_ndr", "50"), ("dsv3_xdr", "100"), ("slow_eth", "25")):
            card.locator(f'[data-preset="{preset_id}"]').click()
            page.wait_for_function(
                """(bw) => document.querySelector('[data-lab-widget="calc-3"] [data-control="linkBwGBps"]')?.value === bw""",
                arg=expected_bw,
                timeout=3000,
            )
            geom = card.evaluate(
                """(c) => {
                    const svg = c.querySelector('svg.tech-diagram:not([data-chart="goodput-curve"])');
                    if (!svg) return null;
                    const vb = svg.viewBox.baseVal;
                    const svgRect = svg.getBoundingClientRect();
                    const decRects = Array.from(svg.querySelectorAll('rect[data-lane="decode-pool"]'));
                    let minX = Infinity, maxRight = -Infinity, sumW = 0;
                    for (const r of decRects) {
                        const x = parseFloat(r.getAttribute('x'));
                        const w = parseFloat(r.getAttribute('width'));
                        if (x < minX) minX = x;
                        if (x + w > maxRight) maxRight = x + w;
                        sumW += w;
                    }
                    const labels = Array.from(svg.querySelectorAll('text[data-lane-label="decode-pool"]')).map((t) => t.textContent.trim());
                    const texts = Array.from(svg.querySelectorAll('text')).map((t) => {
                        const b = t.getBoundingClientRect();
                        return { text: t.textContent.trim(), l: b.left, r: b.right, t: b.top, b: b.bottom };
                    });
                    const overlaps = [];
                    for (let i = 0; i < texts.length; i++) {
                        for (let j = i + 1; j < texts.length; j++) {
                            const a = texts[i], b = texts[j];
                            if (a.l < b.r - 1 && a.r > b.l + 1 && a.t < b.b - 1 && a.b > b.t + 1) {
                                overlaps.push([a.text, b.text]);
                            }
                        }
                    }
                    const clipped = texts.filter((t) =>
                        t.l < svgRect.left - 1.5 || t.r > svgRect.right + 1.5
                        || t.t < svgRect.top - 1.5 || t.b > svgRect.bottom + 1.5
                    ).map((t) => t.text);
                    const trackW = 528;
                    return {
                        barCount: decRects.length,
                        spanCoverage: decRects.length ? (maxRight - minX) / trackW : 0,
                        sumCoverage: sumW / trackW,
                        labels,
                        overlaps,
                        clipped,
                        vbW: vb.width,
                    };
                }"""
            )
            assert geom is not None, f"Missing Gantt SVG for preset {preset_id}"
            assert geom["spanCoverage"] >= 0.95 and geom["sumCoverage"] >= 0.92, (
                f"Calc 3 {preset_id} Decode pool coverage too low: {geom}"
            )
            assert "Req #1+#2" in geom["labels"], (
                f"Calc 3 {preset_id} Decode pool missing 'Req #1+#2' label: {geom}"
            )
            assert geom["overlaps"] == [], f"Calc 3 {preset_id} Gantt SVG text overlaps: {geom['overlaps']}"
            assert geom["clipped"] == [], f"Calc 3 {preset_id} Gantt SVG clipped texts: {geom['clipped']}"
        assert_clean_page(tel, "T5_29:calc3-decode-pool-svg")


def t5_30_labs_hub_browser_back_to_bare_labs_restores_calc1(session: TestSession) -> None:
    default_lab = DEFAULT_HUB_LAB_ID
    with session.isolated_page(reduced_motion="reduce") as (page, tel):
        goto_llm(page, session.base_url, "labs")
        page.wait_for_selector(f'#hub-tab-{default_lab}[aria-selected="true"]', timeout=3000)
        assert page.locator(f'[data-lab-widget="{default_lab}"]').count() == 1

        # Open Search, navigate to #labs/calc-5 (pushes a new history entry from #labs -> #labs/calc-5)
        page.keyboard.press("/")
        page.wait_for_selector('#search-modal[aria-hidden="false"]', timeout=3000)
        page.locator("#search-input").fill("calc-5")
        page.wait_for_selector('#search-results a.search-result-link[href="#labs/calc-5"]', timeout=3000)
        page.keyboard.press("Enter")
        page.wait_for_function(
            """() => window.location.hash === '#labs/calc-5'
                && document.getElementById('hub-tab-calc-5')?.getAttribute('aria-selected') === 'true'
                && !!document.querySelector('[data-lab-widget="calc-5"]')""",
            timeout=3000,
        )

        # Browser Back -> #labs MUST restore #hub-tab-<default_lab> and mount <default_lab> (no stale calc-5!)
        page.go_back()
        page.wait_for_function(
            """(defId) => window.location.hash === '#labs'
                && document.getElementById('hub-tab-' + defId)?.getAttribute('aria-selected') === 'true'
                && !!document.querySelector('[data-lab-widget="' + defId + '"]')""",
            arg=default_lab,
            timeout=3000,
        )
        back_state = page.evaluate(
            """(defId) => ({
                hash: window.location.hash,
                defSel: document.getElementById('hub-tab-' + defId)?.getAttribute('aria-selected'),
                c5Sel: document.getElementById('hub-tab-calc-5')?.getAttribute('aria-selected'),
                mounted: Array.from(document.querySelectorAll('#hub-panel-stage [data-lab-widget]')).map(e => e.getAttribute('data-lab-widget')),
            })""",
            default_lab,
        )
        assert back_state == {
            "hash": "#labs",
            "defSel": "true",
            "c5Sel": "false",
            "mounted": [default_lab],
        }, f"Browser Back from #labs/calc-5 to #labs left stale lab state: {back_state}"

        # Browser Forward -> #labs/calc-5 restores calc-5 cleanly
        page.go_forward()
        page.wait_for_function(
            """() => window.location.hash === '#labs/calc-5'
                && document.getElementById('hub-tab-calc-5')?.getAttribute('aria-selected') === 'true'
                && !!document.querySelector('[data-lab-widget="calc-5"]')""",
            timeout=3000,
        )
        assert_clean_page(tel, "T5_30:labs-hub-back-to-bare-labs")


def t5_31_calc5_token_max_ratio_and_o4_outliers_ui_sync(session: TestSession) -> None:
    script = r"""
const path = require('path');
const CE = require(path.join(process.argv[1], 'llm', 'js', 'calc-engine.js'));

const allOut = CE.calcReasoningRL({
  rollouts: [
    { id: 'o1', reward: 1, length: 200, baseRatio: 1.02, outlierCount: 0, outlierRatio: 1.80 },
    { id: 'o2', reward: 0, length: 100, baseRatio: 1.02, outlierCount: 0, outlierRatio: 1.80 },
    { id: 'o3', reward: 0, length: 500, baseRatio: 1.02, outlierCount: 0, outlierRatio: 1.80 },
    { id: 'o4', reward: 0, length: 10, baseRatio: 1.02, outlierCount: 50, outlierRatio: 0.50 },
  ]
}).rollouts[3];

const partialOut = CE.calcReasoningRL({
  rollouts: [
    { id: 'o1', reward: 1, length: 200, baseRatio: 1.02, outlierCount: 0, outlierRatio: 1.80 },
    { id: 'o2', reward: 0, length: 100, baseRatio: 1.02, outlierCount: 0, outlierRatio: 1.80 },
    { id: 'o3', reward: 0, length: 500, baseRatio: 1.02, outlierCount: 0, outlierRatio: 1.80 },
    { id: 'o4', reward: 0, length: 10, baseRatio: 1.02, outlierCount: 5, outlierRatio: 0.50 },
  ]
}).rollouts[3];

const zeroOut = CE.calcReasoningRL({
  rollouts: [
    { id: 'o1', reward: 1, length: 200, baseRatio: 1.02, outlierCount: 0, outlierRatio: 1.80 },
    { id: 'o2', reward: 0, length: 100, baseRatio: 1.02, outlierCount: 0, outlierRatio: 1.80 },
    { id: 'o3', reward: 0, length: 500, baseRatio: 1.02, outlierCount: 0, outlierRatio: 1.80 },
    { id: 'o4', reward: 0, length: 10, baseRatio: 1.02, outlierCount: 0, outlierRatio: 0.50 },
  ]
}).rollouts[3];

process.stdout.write(JSON.stringify({
  allOut: { outlierCount: allOut.outlierCount, seqRatio: allOut.gspo.seqRatio, gspoMax: allOut.gspo.tokenMaxRatio, grpoMax: allOut.grpo.tokenMaxRatio },
  partialOut: { outlierCount: partialOut.outlierCount, gspoMax: partialOut.gspo.tokenMaxRatio },
  zeroOut: { outlierCount: zeroOut.outlierCount, gspoMax: zeroOut.gspo.tokenMaxRatio },
}));
"""
    node_res = _node_eval_json(session.root_dir, script)
    assert node_res["allOut"]["outlierCount"] == 10, node_res["allOut"]
    assert_rel_close(node_res["allOut"]["seqRatio"], 0.50, rel_tol=1e-6, label="allOut seqRatio")
    assert_rel_close(node_res["allOut"]["gspoMax"], 0.50, rel_tol=1e-6, label="allOut gspo.tokenMaxRatio")
    assert_rel_close(node_res["allOut"]["grpoMax"], 0.50, rel_tol=1e-6, label="allOut grpo.tokenMaxRatio")
    assert_rel_close(node_res["partialOut"]["gspoMax"], 1.02, rel_tol=1e-6, label="partialOut tokenMaxRatio")
    assert_rel_close(node_res["zeroOut"]["gspoMax"], 1.02, rel_tol=1e-6, label="zeroOut tokenMaxRatio")

    # Live Chromium verification on #b4: o4Outliers slider, readout & metric card stay strictly synchronized
    with session.isolated_page() as (page, tel):
        goto_llm(page, session.base_url, "b4")
        card = page.locator('[data-lab-widget="calc-5"]')
        slider = card.locator('[data-control="o4Outliers"]')
        slider.evaluate("(el) => { el.value = '50'; el.dispatchEvent(new Event('input', { bubbles: true })); }")
        page.wait_for_function(
            """() => document.querySelector('[data-lab-widget="calc-5"] [data-out="o4Outliers"]')?.textContent.trim() === '50'""",
            timeout=3000,
        )

        o4_len = card.locator('[data-rollout-len="3"]')
        o4_len.fill("10")
        o4_len.blur()
        page.wait_for_function(
            """() => document.querySelector('[data-lab-widget="calc-5"] [data-out="o4Outliers"]')?.textContent.trim() === '10'""",
            timeout=3000,
        )
        synced = card.evaluate(
            """(c) => {
                const s = c.querySelector('[data-control="o4Outliers"]');
                return {
                    sliderMax: s ? s.max : '',
                    sliderVal: s ? s.value : '',
                    outText: c.querySelector('[data-out="o4Outliers"]')?.textContent.trim() || '',
                    gspoText: c.querySelector('[data-metric="gspo-seq"]')?.textContent.trim() || '',
                };
            }"""
        )
        assert synced["sliderMax"] == "10" and synced["sliderVal"] == "10" and synced["outText"] == "10", (
            f"o4Outliers slider/readout desynced from o4.length=10: {synced}"
        )
        assert "(10/10 tok)" in synced["gspoText"], f"gspo-seq card did not show (10/10 tok): {synced}"

        # Switching to moe_spike restores slider max=50 & o4Outliers=20 without getting stuck at stale max=10
        card.locator('[data-preset="moe_spike"]').click()
        page.wait_for_function(
            """() => document.querySelector('[data-lab-widget="calc-5"] [data-out="o4Outliers"]')?.textContent.trim() === '20'""",
            timeout=3000,
        )
        restored = card.evaluate(
            """(c) => {
                const s = c.querySelector('[data-control="o4Outliers"]');
                return {
                    sliderMax: s ? s.max : '',
                    sliderVal: s ? s.value : '',
                    gspoText: c.querySelector('[data-metric="gspo-seq"]')?.textContent.trim() || '',
                };
            }"""
        )
        assert restored["sliderMax"] == "50" and restored["sliderVal"] == "20" and "(20/1000 tok)" in restored["gspoText"], (
            f"Preset moe_spike failed to restore o4Outliers slider max/value: {restored}"
        )
        assert_clean_page(tel, "T5_31:calc5-o4outliers-sync")


# ---------------------------------------------------------------------------
# Cycle 4 White-Box Adversarial Hardening Regressions (`GAP-C4-A1`, `GAP-C4-B1`..`B4`)
# ---------------------------------------------------------------------------

def t5_32_calc5_reward_toggle_keyboard_focus_retention(session: TestSession) -> None:
    """GAP-C4-A1: Space x2 & Enter x2 on Calc 5 [data-toggle-reward] keep exact focus & scrollY."""
    for route, expected_chapter in (("b4", "b4"), ("labs/calc-5", "labs")):
        with session.isolated_page() as (page, tel):
            goto_llm(page, session.base_url, route, expected_chapter=expected_chapter)
            page.wait_for_selector('[data-lab-widget="calc-5"] [data-toggle-reward="0"]', timeout=3000)

            def read_btn_state(idx_str: str) -> dict[str, Any]:
                return page.evaluate(
                    """(idx) => {
                        const btn = document.querySelector('[data-lab-widget="calc-5"] [data-toggle-reward="' + idx + '"]');
                        return {
                            activeIsBtn: !!btn && document.activeElement === btn,
                            activeTag: document.activeElement ? document.activeElement.tagName : '',
                            activeRewardAttr: document.activeElement ? document.activeElement.getAttribute('data-toggle-reward') : null,
                            text: btn ? btn.textContent.trim() : '',
                            pressed: btn ? btn.getAttribute('aria-pressed') : '',
                            scrollY: window.scrollY,
                            tableText: document.querySelector('[data-lab-widget="calc-5"] [data-slot="table"]')?.textContent || '',
                        };
                    }""",
                    idx_str,
                )

            # 1. Space x2 on [data-toggle-reward="0"]: r=1 -> r=0 -> r=1 with exact focus & <=2px scroll
            btn0 = page.locator('[data-lab-widget="calc-5"] [data-toggle-reward="0"]')
            btn0.scroll_into_view_if_needed()
            btn0.focus()
            page.wait_for_function(
                """() => document.activeElement === document.querySelector('[data-lab-widget="calc-5"] [data-toggle-reward="0"]')""",
                timeout=3000,
            )
            s0 = read_btn_state("0")
            assert s0["activeIsBtn"] and s0["text"] == "r=1" and s0["pressed"] == "true", (route, s0)
            y0 = s0["scrollY"]

            page.keyboard.press("Space")
            page.wait_for_function(
                """() => {
                    const b = document.querySelector('[data-lab-widget="calc-5"] [data-toggle-reward="0"]');
                    return !!b && b.textContent.trim() === 'r=0' && b.getAttribute('aria-pressed') === 'false';
                }""",
                timeout=3000,
            )
            s1 = read_btn_state("0")
            assert s1["activeIsBtn"] and s1["activeRewardAttr"] == "0", (
                f"[{route}] 1st Space dropped focus from [data-toggle-reward='0']: {s1}"
            )
            assert abs(s1["scrollY"] - y0) <= 2, f"[{route}] 1st Space jumped scroll: {y0} -> {s1['scrollY']}"
            assert "o1 (r=0," in s1["tableText"], f"[{route}] Calc 5 table did not update o1 reward to r=0"

            page.keyboard.press("Space")
            page.wait_for_function(
                """() => {
                    const b = document.querySelector('[data-lab-widget="calc-5"] [data-toggle-reward="0"]');
                    return !!b && b.textContent.trim() === 'r=1' && b.getAttribute('aria-pressed') === 'true';
                }""",
                timeout=3000,
            )
            s2 = read_btn_state("0")
            assert s2["activeIsBtn"] and s2["activeRewardAttr"] == "0", (
                f"[{route}] 2nd Space dropped focus from [data-toggle-reward='0']: {s2}"
            )
            assert abs(s2["scrollY"] - y0) <= 2, f"[{route}] 2nd Space scrolled viewport: {y0} -> {s2['scrollY']}"

            # 2. Enter x2 on [data-toggle-reward="1"]: r=0 -> r=1 -> r=0 with exact focus & <=2px scroll
            btn1 = page.locator('[data-lab-widget="calc-5"] [data-toggle-reward="1"]')
            btn1.focus()
            page.wait_for_function(
                """() => document.activeElement === document.querySelector('[data-lab-widget="calc-5"] [data-toggle-reward="1"]')""",
                timeout=3000,
            )
            e0 = read_btn_state("1")
            assert e0["activeIsBtn"] and e0["text"] == "r=0" and e0["pressed"] == "false", (route, e0)
            y1 = e0["scrollY"]

            page.keyboard.press("Enter")
            page.wait_for_function(
                """() => {
                    const b = document.querySelector('[data-lab-widget="calc-5"] [data-toggle-reward="1"]');
                    return !!b && b.textContent.trim() === 'r=1' && b.getAttribute('aria-pressed') === 'true';
                }""",
                timeout=3000,
            )
            e1 = read_btn_state("1")
            assert e1["activeIsBtn"] and e1["activeRewardAttr"] == "1", (
                f"[{route}] 1st Enter dropped focus from [data-toggle-reward='1']: {e1}"
            )
            assert abs(e1["scrollY"] - y1) <= 2, f"[{route}] 1st Enter jumped scroll: {y1} -> {e1['scrollY']}"

            page.keyboard.press("Enter")
            page.wait_for_function(
                """() => {
                    const b = document.querySelector('[data-lab-widget="calc-5"] [data-toggle-reward="1"]');
                    return !!b && b.textContent.trim() === 'r=0' && b.getAttribute('aria-pressed') === 'false';
                }""",
                timeout=3000,
            )
            e2 = read_btn_state("1")
            assert e2["activeIsBtn"] and e2["activeRewardAttr"] == "1", (
                f"[{route}] 2nd Enter dropped focus from [data-toggle-reward='1']: {e2}"
            )
            assert abs(e2["scrollY"] - y1) <= 2, f"[{route}] 2nd Enter jumped scroll: {y1} -> {e2['scrollY']}"
            assert_clean_page(tel, f"T5_32:calc5-reward-keyboard-{route}")


def t5_33_calc3_gantt_left_lane_clearance_and_zero_collision(session: TestSession) -> None:
    """GAP-C4-B1: Calc 3 Gantt SVG left lane labels have >=4px clearance & 0 overlaps/clips."""
    with session.isolated_page() as (page, tel):
        goto_llm(page, session.base_url, "a4")
        card = page.locator('[data-lab-widget="calc-3"]')

        def audit_gantt(label: str, expected_chunk: int) -> None:
            page.wait_for_function(
                """(chunkStr) => {
                    const svg = document.querySelector('[data-lab-widget="calc-3"] svg.tech-diagram:not([data-chart="goodput-curve"])');
                    return !!svg && svg.textContent.includes('2. Chunked (C=' + chunkStr + ')');
                }""",
                arg=str(expected_chunk),
                timeout=3000,
            )
            geom = card.evaluate(
                """(c) => {
                    const svg = c.querySelector('svg.tech-diagram:not([data-chart="goodput-curve"])');
                    if (!svg) return null;
                    const svgRect = svg.getBoundingClientRect();
                    const vb = svg.viewBox.baseVal;
                    const trackRects = Array.from(svg.querySelectorAll('rect')).filter(
                        (r) => Math.abs(parseFloat(r.getAttribute('width') || '0') - 528) < 0.5
                    );
                    const trackLeftPx = trackRects.length
                        ? Math.min(...trackRects.map((r) => r.getBoundingClientRect().left))
                        : -1;
                    const laneTexts = Array.from(svg.querySelectorAll('text')).filter((t) => {
                        const x = parseFloat(t.getAttribute('x') || '-1');
                        const y = parseFloat(t.getAttribute('y') || '-1');
                        return Math.abs(x - 16) < 0.5 && y > 35 && y < 230;
                    });
                    const laneClearance = laneTexts.map((t) => {
                        const b = t.getBoundingClientRect();
                        return {
                            text: t.textContent.trim(),
                            rightPx: +b.right.toFixed(2),
                            trackLeftPx: +trackLeftPx.toFixed(2),
                            clearancePx: +(trackLeftPx - b.right).toFixed(2),
                        };
                    });
                    const allTexts = Array.from(svg.querySelectorAll('text')).map((t) => {
                        const b = t.getBoundingClientRect();
                        return { text: t.textContent.trim(), l: b.left, r: b.right, t: b.top, b: b.bottom };
                    });
                    const overlaps = [];
                    for (let i = 0; i < allTexts.length; i++) {
                        for (let j = i + 1; j < allTexts.length; j++) {
                            const a = allTexts[i], b = allTexts[j];
                            if (a.l < b.r - 1 && a.r > b.l + 1 && a.t < b.b - 1 && a.b > b.t + 1) {
                                overlaps.push([a.text, b.text]);
                            }
                        }
                    }
                    const clipped = allTexts.filter((t) =>
                        t.l < svgRect.left - 1.5 || t.r > svgRect.right + 1.5
                        || t.t < svgRect.top - 1.5 || t.b > svgRect.bottom + 1.5
                    ).map((t) => t.text);
                    return {
                        vbW: vb.width,
                        trackCount: trackRects.length,
                        laneClearance,
                        overlaps,
                        clipped,
                    };
                }"""
            )
            assert geom is not None and geom["vbW"] == 700 and geom["trackCount"] == 5, (label, geom)
            assert len(geom["laneClearance"]) == 5, (label, geom)
            for lc in geom["laneClearance"]:
                assert lc["clearancePx"] >= 4.0, (
                    f"[{label}] Left lane label intrudes or has <4px clearance before track: {lc}"
                )
            assert geom["overlaps"] == [], f"[{label}] Calc 3 Gantt SVG text overlaps: {geom['overlaps']}"
            assert geom["clipped"] == [], f"[{label}] Calc 3 Gantt SVG clipped texts: {geom['clipped']}"

        # 1. Default C=512
        audit_gantt("default_C512", 512)

        # 2. C=4096
        card.locator('[data-control="chunkSize"]').evaluate(
            "(el) => { el.value = '4096'; el.dispatchEvent(new Event('input', { bubbles: true })); }"
        )
        audit_gantt("C4096", 4096)

        # 3. Extreme collision combo: qwen3_next_80b / gb200_gpu / L_p=1024 / C=4096 / 25 GB/s / lambda=8.0
        card.locator('[data-control="model"]').select_option("qwen3_next_80b")
        card.locator('[data-control="gpu"]').select_option("gb200_gpu")
        card.locator('[data-control="promptLen"]').evaluate(
            "(el) => { el.value = '1024'; el.dispatchEvent(new Event('input', { bubbles: true })); }"
        )
        card.locator('[data-control="chunkSize"]').evaluate(
            "(el) => { el.value = '4096'; el.dispatchEvent(new Event('input', { bubbles: true })); }"
        )
        card.locator('[data-control="linkBwGBps"]').select_option("25")
        card.locator('[data-control="arrivalRate"]').evaluate(
            "(el) => { el.value = '8.0'; el.dispatchEvent(new Event('input', { bubbles: true })); }"
        )
        page.wait_for_function(
            """() => {
                const c = document.querySelector('[data-lab-widget="calc-3"]');
                return !!c
                    && c.querySelector('[data-control="model"]')?.value === 'qwen3_next_80b'
                    && c.querySelector('[data-control="gpu"]')?.value === 'gb200_gpu'
                    && c.querySelector('[data-control="linkBwGBps"]')?.value === '25'
                    && c.querySelector('[data-out="promptLen"]')?.textContent.trim() === '1,024';
            }""",
            timeout=3000,
        )
        audit_gantt("qwen_gb200_1024_4096_25GBs", 4096)
        assert_clean_page(tel, "T5_33:calc3-gantt-clearance-desktop")

    # Mobile 375px check: widened min-width:700px Gantt SVG stays strictly inside .diagram-scroll (0px body overflow)
    with session.isolated_page(viewport={"width": 375, "height": 812}) as (page, tel):
        goto_llm(page, session.base_url, "a4")
        check_no_horizontal_overflow(page, "T5_33:a4-calc3-375px")
        assert_clean_page(tel, "T5_33:calc3-gantt-mobile-375")


def t5_34_calc5_o4_length_keyboard_typing_preserves_o4outliers(session: TestSession) -> None:
    """GAP-C4-B2: Keyboard typing '500' into o4 length after moe_spike preserves o4Outliers=20 non-destructively."""
    with session.isolated_page() as (page, tel):
        goto_llm(page, session.base_url, "b4")
        card = page.locator('[data-lab-widget="calc-5"]')

        def read_o4_state() -> dict[str, str]:
            return card.evaluate(
                """(c) => {
                    const s = c.querySelector('[data-control="o4Outliers"]');
                    return {
                        o4Len: c.querySelector('[data-rollout-len="3"]')?.value || '',
                        sliderMax: s ? s.max : '',
                        sliderVal: s ? s.value : '',
                        outText: c.querySelector('[data-out="o4Outliers"]')?.textContent.trim() || '',
                        gspoText: c.querySelector('[data-metric="gspo-seq"]')?.textContent.trim() || '',
                    };
                }"""
            )

        # 1. Click moe_spike preset (o4Outliers=20, o4SpikeRatio=2.50, o4.length=1000)
        card.locator('[data-preset="moe_spike"]').click()
        page.wait_for_function(
            """() => document.querySelector('[data-lab-widget="calc-5"] [data-out="o4Outliers"]')?.textContent.trim() === '20'
                && document.querySelector('[data-lab-widget="calc-5"] [data-rollout-len="3"]')?.value === '1000'""",
            timeout=3000,
        )

        # 2. Type "500" character-by-character via real keyboard (keystroke '5' must NOT clobber state.o4Outliers=20!)
        o4_len = card.locator('[data-rollout-len="3"]')
        o4_len.focus()
        page.keyboard.press("Control+a")
        page.keyboard.type("500")
        o4_len.blur()
        page.wait_for_function(
            """() => document.querySelector('[data-lab-widget="calc-5"] [data-metric="gspo-seq"]')?.textContent.includes('(20/500 tok)')""",
            timeout=3000,
        )
        s_500 = read_o4_state()
        assert s_500["o4Len"] == "500" and s_500["sliderMax"] == "50" and s_500["sliderVal"] == "20" and s_500["outText"] == "20", (
            f"Keyboard typing '500' corrupted o4Outliers: {s_500}"
        )
        expected_s4 = f"{math.exp((480 * math.log(1.02) + 20 * math.log(2.50)) / 500):.5f}"
        assert expected_s4 == "1.05724", expected_s4
        assert "(20/500 tok)" in s_500["gspoText"] and expected_s4 in s_500["gspoText"], (
            f"Expected (20/500 tok) and s_4(θ)={expected_s4} after typing '500', got: {s_500}"
        )

        # 3. Shrink o4 length to "10" -> synced clamp to max="10", value="10", (10/10 tok)
        o4_len.fill("10")
        o4_len.blur()
        page.wait_for_function(
            """() => document.querySelector('[data-lab-widget="calc-5"] [data-out="o4Outliers"]')?.textContent.trim() === '10'""",
            timeout=3000,
        )
        s_10 = read_o4_state()
        assert s_10["sliderMax"] == "10" and s_10["sliderVal"] == "10" and s_10["outText"] == "10", s_10
        assert "(10/10 tok)" in s_10["gspoText"], s_10

        # 4. Restore o4 length to "1000" -> non-destructively recovers desired o4Outliers=20 & max="50"
        o4_len.fill("1000")
        o4_len.blur()
        page.wait_for_function(
            """() => document.querySelector('[data-lab-widget="calc-5"] [data-out="o4Outliers"]')?.textContent.trim() === '20'""",
            timeout=3000,
        )
        s_1000 = read_o4_state()
        assert s_1000["sliderMax"] == "50" and s_1000["sliderVal"] == "20" and s_1000["outText"] == "20", (
            f"Restoring o4.length='1000' failed to recover desired o4Outliers=20: {s_1000}"
        )
        assert "(20/1000 tok)" in s_1000["gspoText"], s_1000
        assert_clean_page(tel, "T5_34:calc5-o4-typing-non-destructive")


def t5_35_calc6_turns_le_mutate_every_engine_and_ui_sync(session: TestSession) -> None:
    """GAP-C4-B3: Calc 6 engine preserves mutateEvery, tracks brokenTurns & avoids 1.00x false alarm; UI syncs turns 20->5->20."""
    script = r"""
const path = require('path');
const CE = require(path.join(process.argv[1], 'llm', 'js', 'calc-engine.js'));

const m10 = CE.calcAgentContextEconomics({ turns: 5, cacheStable: false, mutateEvery: 10 });
const m5 = CE.calcAgentContextEconomics({ turns: 5, cacheStable: false, mutateEvery: 5 });
const m4 = CE.calcAgentContextEconomics({ turns: 5, cacheStable: false, mutateEvery: 4 });

process.stdout.write(JSON.stringify({
  m10: {
    mutateEvery: m10.inputs.mutateEvery,
    brokenActive: m10.active.brokenTurns,
    brokenStable: m10.stable.brokenTurns,
    brokenMutated: m10.mutated.brokenTurns,
    activeCost: m10.active.inputCost,
    stableCost: m10.stable.inputCost,
    activeHit: m10.active.hitRatePct,
    stableHit: m10.stable.hitRatePct,
    warnings: m10.warnings,
  },
  m5: {
    mutateEvery: m5.inputs.mutateEvery,
    brokenActive: m5.active.brokenTurns,
    warnings: m5.warnings,
  },
  m4: {
    mutateEvery: m4.inputs.mutateEvery,
    brokenActive: m4.active.brokenTurns,
    activeHit: m4.active.hitRatePct,
    stableHit: m4.stable.hitRatePct,
    activeCostVsStable: m4.multipliers.activeCostVsStable,
    warnings: m4.warnings,
  },
}));
"""
    node_res = _node_eval_json(session.root_dir, script)
    m10 = node_res["m10"]
    assert m10["mutateEvery"] == 10, f"Engine mutated inputs.mutateEvery from 10: {m10}"
    assert m10["brokenActive"] == 0 and m10["brokenStable"] == 0 and m10["brokenMutated"] == 4, m10
    assert abs(m10["activeCost"] - m10["stableCost"]) < 1e-12 and abs(m10["activeHit"] - m10["stableHit"]) < 1e-12, m10
    m10_codes = {w["code"]: w for w in m10["warnings"]}
    assert "prefix_mutation_untriggered" in m10_codes and m10_codes["prefix_mutation_untriggered"]["severity"] == "info", m10
    assert "prefix_mutation" not in m10_codes, f"False prefix_mutation alarm emitted at brokenTurns=0: {m10}"
    assert "暴涨至" not in m10_codes["prefix_mutation_untriggered"]["message"], m10

    m5 = node_res["m5"]
    assert m5["mutateEvery"] == 5 and m5["brokenActive"] == 0, m5
    m5_codes = {w["code"]: w for w in m5["warnings"]}
    assert "prefix_mutation_untriggered" in m5_codes and m5_codes["prefix_mutation_untriggered"]["severity"] == "info", m5
    assert "prefix_mutation" not in m5_codes, m5

    m4 = node_res["m4"]
    assert m4["mutateEvery"] == 4 and m4["brokenActive"] == 1, m4
    assert m4["activeHit"] < m4["stableHit"] and m4["activeCostVsStable"] > 1.0, m4
    m4_codes = {w["code"]: w for w in m4["warnings"]}
    assert "prefix_mutation" in m4_codes and m4_codes["prefix_mutation"]["severity"] == "error", m4
    assert "prefix_mutation_untriggered" not in m4_codes, m4

    # Live Chromium verification on #c2: turns 20 -> 5 -> 20 non-destructive slider/table/warning sync
    with session.isolated_page() as (page, tel):
        goto_llm(page, session.base_url, "c2")
        card = page.locator('[data-lab-widget="calc-6"]')

        card.locator('[data-action="breakPrefix"]').click()
        page.wait_for_function(
            """() => document.querySelector('[data-lab-widget="calc-6"] [data-action="breakPrefix"]')?.getAttribute('aria-pressed') === 'true'""",
            timeout=3000,
        )
        card.locator('[data-control="mutateEvery"]').evaluate(
            "(el) => { el.value = '8'; el.dispatchEvent(new Event('input', { bubbles: true })); }"
        )
        page.wait_for_function(
            """() => document.querySelector('[data-lab-widget="calc-6"] [data-out="mutateEvery"]')?.textContent.includes('每 8 轮')""",
            timeout=3000,
        )

        # Drag turns down from 20 -> 5: slider max clamps to 4, value=4, table & warning all agree on 每 4 轮 with >1.00x
        card.locator('[data-control="turns"]').evaluate(
            "(el) => { el.value = '5'; el.dispatchEvent(new Event('input', { bubbles: true })); }"
        )
        page.wait_for_function(
            """() => document.querySelector('[data-lab-widget="calc-6"] [data-out="turns"]')?.textContent.trim() === '5'""",
            timeout=3000,
        )

        def read_calc6_sync() -> dict[str, Any]:
            return card.evaluate(
                """(c) => {
                    const ms = c.querySelector('[data-control="mutateEvery"]');
                    const activeRow = c.querySelector('tbody tr[data-active-row="true"]');
                    const stableRow = c.querySelector('tbody tr[data-row-kind="stable"]');
                    const errWarn = c.querySelector('[data-warning-code="prefix_mutation"]');
                    const infoWarn = c.querySelector('[data-warning-code="prefix_mutation_untriggered"]');
                    return {
                        turns: c.querySelector('[data-out="turns"]')?.textContent.trim() || '',
                        mutMax: ms ? ms.max : '',
                        mutVal: ms ? ms.value : '',
                        mutOut: c.querySelector('[data-out="mutateEvery"]')?.textContent.trim() || '',
                        activeRowKind: activeRow ? activeRow.getAttribute('data-row-kind') : '',
                        activeCells: activeRow ? Array.from(activeRow.querySelectorAll('td')).map(td => td.textContent.trim()) : [],
                        stableCells: stableRow ? Array.from(stableRow.querySelectorAll('td')).map(td => td.textContent.trim()) : [],
                        errWarnText: errWarn ? errWarn.textContent.trim() : '',
                        hasInfoWarn: !!infoWarn,
                    };
                }"""
            )

        at_5 = read_calc6_sync()
        assert at_5["turns"] == "5" and at_5["mutMax"] == "4" and at_5["mutVal"] == "4", at_5
        assert "每 4 轮 · 生效中" in at_5["mutOut"], at_5
        assert at_5["activeRowKind"] == "periodic" and "每 4 轮破坏前缀 (Active)" in at_5["activeCells"][0], at_5
        assert "每 4 轮" in at_5["errWarnText"] and not at_5["hasInfoWarn"], at_5
        m_mult = re.search(r"稳定前缀的\s*([0-9.]+)×", at_5["errWarnText"])
        assert m_mult and float(m_mult.group(1)) > 1.0, f"Expected active multiplier > 1.00x at turns=5, mutateEvery=4: {at_5}"
        act_cost = float(at_5["activeCells"][4].replace("$", "").replace(",", ""))
        stb_cost = float(at_5["stableCells"][4].replace("$", "").replace(",", ""))
        assert act_cost > stb_cost, f"Active cost must exceed stable cost at turns=5, mutateEvery=4: {at_5}"

        # Drag turns back up to 20 -> non-destructively restores slider max="10" & user's mutateEvery="8"
        card.locator('[data-control="turns"]').evaluate(
            "(el) => { el.value = '20'; el.dispatchEvent(new Event('input', { bubbles: true })); }"
        )
        page.wait_for_function(
            """() => document.querySelector('[data-lab-widget="calc-6"] [data-out="turns"]')?.textContent.trim() === '20'""",
            timeout=3000,
        )
        at_20 = read_calc6_sync()
        assert at_20["mutMax"] == "10" and at_20["mutVal"] == "8", (
            f"Restoring turns=20 failed to recover user's mutateEvery=8: {at_20}"
        )
        assert "每 8 轮 · 生效中" in at_20["mutOut"], at_20
        assert "每 8 轮破坏前缀 (Active)" in at_20["activeCells"][0] and "每 8 轮" in at_20["errWarnText"], at_20
        assert_clean_page(tel, "T5_35:calc6-turns-mutate-sync")


def t5_36_calc2_dense_vs_moe_ep_select_sync(session: TestSession) -> None:
    """GAP-C4-B4: Calc 2 disables [data-control='ep'] at '1' on Dense models & preserves user EP across MoE switches."""
    with session.isolated_page() as (page, tel):
        goto_llm(page, session.base_url, "b2")
        card = page.locator('[data-lab-widget="calc-2"]')

        def read_ep_state() -> dict[str, Any]:
            return card.evaluate(
                """(c) => {
                    const ep = c.querySelector('[data-control="ep"]');
                    return {
                        model: c.querySelector('[data-control="model"]')?.value || '',
                        epDisabled: ep ? ep.disabled : null,
                        epValue: ep ? ep.value : '',
                        epTitle: ep ? ep.title : '',
                        topoText: c.querySelector('[data-metric="topology"]')?.textContent.trim() || '',
                    };
                }"""
            )

        # 1. Default llama3_70b (Dense): ep is disabled with value="1" matching EP=1
        s0 = read_ep_state()
        assert s0["model"] == "llama3_70b" and s0["epDisabled"] is True and s0["epValue"] == "1", (
            f"Default Dense llama3_70b did not disable/sync ep select: {s0}"
        )
        assert "EP=1" in s0["topoText"] and "EP=1" in s0["epTitle"], s0

        # 2. Click dsv3_dual preset (MoE): ep enables with value="64" matching EP=64
        card.locator('[data-preset="dsv3_dual"]').click()
        page.wait_for_function(
            """() => {
                const c = document.querySelector('[data-lab-widget="calc-2"]');
                const ep = c?.querySelector('[data-control="ep"]');
                return c?.querySelector('[data-control="model"]')?.value === 'deepseek_v3' && !!ep && !ep.disabled;
            }""",
            timeout=3000,
        )
        s1 = read_ep_state()
        assert s1["epDisabled"] is False and s1["epValue"] == "64" and "EP=64" in s1["topoText"], s1

        # 3. Switch model dropdown back to llama3_70b (Dense): ep disables with value="1" matching EP=1
        card.locator('[data-control="model"]').select_option("llama3_70b")
        page.wait_for_function(
            """() => !!document.querySelector('[data-lab-widget="calc-2"] [data-control="ep"]')?.disabled""",
            timeout=3000,
        )
        s2 = read_ep_state()
        assert s2["model"] == "llama3_70b" and s2["epDisabled"] is True and s2["epValue"] == "1", (
            f"Switching back to Dense llama3_70b left ep desynced: {s2}"
        )
        assert "EP=1" in s2["topoText"], s2

        # 4. Switch model dropdown to kimi_k2 (MoE): ep re-enables cleanly with preserved value="64"
        card.locator('[data-control="model"]').select_option("kimi_k2")
        page.wait_for_function(
            """() => {
                const ep = document.querySelector('[data-lab-widget="calc-2"] [data-control="ep"]');
                return !!ep && !ep.disabled;
            }""",
            timeout=3000,
        )
        s3 = read_ep_state()
        assert s3["model"] == "kimi_k2" and s3["epDisabled"] is False and s3["epValue"] == "64" and "EP=64" in s3["topoText"], (
            f"Switching to MoE kimi_k2 failed to re-enable & preserve EP=64: {s3}"
        )

        # 5. Disabled ep select contrast in Light & Dark modes meets WCAG AA (>=4.5) and has 0 purple on dark
        card.locator('[data-control="model"]').select_option("llama3_70b")
        page.wait_for_function(
            """() => !!document.querySelector('[data-lab-widget="calc-2"] [data-control="ep"]')?.disabled""",
            timeout=3000,
        )
        for theme_mode in ("light", "dark"):
            set_theme_mode(page, theme_mode)
            colors = card.evaluate(
                """(c) => {
                    const ep = c.querySelector('[data-control="ep"]');
                    const cs = getComputedStyle(ep);
                    const bgs = [];
                    let el = ep;
                    while (el && el.nodeType === 1) {
                        const s = getComputedStyle(el);
                        bgs.push({ bg: s.backgroundColor, op: parseFloat(s.opacity || '1') });
                        el = el.parentElement;
                    }
                    return { fg: cs.color, op: parseFloat(cs.opacity || '1'), bgs };
                }"""
            )
            eff_bg = (255, 255, 255) if theme_mode == "light" else (12, 14, 19)
            for item in reversed(colors["bgs"]):
                c_rgba = parse_css_color(item["bg"])
                if c_rgba is not None:
                    eff_bg = composite_over(
                        (c_rgba[0], c_rgba[1], c_rgba[2], c_rgba[3] * item["op"]),
                        eff_bg,
                    )
            fg_raw = parse_css_color(colors["fg"])
            assert fg_raw is not None, colors
            op = colors["op"]
            eff_fg = composite_over(
                (fg_raw[0], fg_raw[1], fg_raw[2], fg_raw[3] * op),
                eff_bg,
            )
            cr = contrast_ratio(eff_fg, eff_bg)
            assert cr >= 4.5, f"Calc 2 disabled ep select contrast too low in {theme_mode}: {cr:.2f}"
            if theme_mode == "dark":
                assert not is_forbidden_purple_indigo(*eff_fg, 1.0), f"Dark disabled ep fg is purple: {eff_fg}"
        assert_clean_page(tel, "T5_36:calc2-dense-moe-ep-sync")


# ---------------------------------------------------------------------------
# Cycle 5 White-Box Adversarial Hardening Regression (`GAP-C5-A1`)
# ---------------------------------------------------------------------------

def t5_37_select_click_escape_preserves_calc3_preset_and_avoids_spurious_rebuilds(session: TestSession) -> None:
    """GAP-C5-A1: Bare <select> click + Escape preserves Calc 3 slow_eth preset & causes 0 viz rebuilds in Calcs 1-4."""
    def attach_viz_observer(page: Any, widget: str) -> None:
        attached = page.evaluate(
            """(w) => {
                if (window.__t5_37_obs) {
                    try { window.__t5_37_obs.disconnect(); } catch (_) {}
                }
                const viz = document.querySelector('[data-lab-widget="' + w + '"] [data-slot="viz"]');
                if (!viz) return false;
                window.__t5_37_vizMutations = 0;
                const obs = new MutationObserver((records) => {
                    window.__t5_37_vizMutations += records.length;
                });
                obs.observe(viz, { childList: true, subtree: true, attributes: true, characterData: true });
                window.__t5_37_obs = obs;
                return true;
            }""",
            widget,
        )
        assert attached is True, f"Failed to attach MutationObserver on {widget} [data-slot='viz']"

    def flush_frames_and_read_mutations(page: Any) -> int:
        return int(
            page.evaluate(
                """() => new Promise((resolve) => {
                    requestAnimationFrame(() => {
                        requestAnimationFrame(() => resolve(window.__t5_37_vizMutations || 0));
                    });
                })"""
            )
        )

    def disconnect_viz_observer(page: Any) -> None:
        page.evaluate(
            """() => {
                if (window.__t5_37_obs) {
                    try { window.__t5_37_obs.disconnect(); } catch (_) {}
                    window.__t5_37_obs = null;
                }
            }"""
        )

    # 1. Calc 3 on BOTH #a4 and #labs/calc-3: slow_eth preset must survive <select data-control="model"> click + Escape
    for route, expected_chapter in (("a4", "a4"), ("labs/calc-3", "labs")):
        with session.isolated_page() as (page, tel):
            goto_llm(page, session.base_url, route, expected_chapter=expected_chapter)
            page.wait_for_selector('[data-lab-widget="calc-3"] [data-preset="slow_eth"]', timeout=3000)
            card = page.locator('[data-lab-widget="calc-3"]')

            card.locator('[data-preset="slow_eth"]').click()
            page.wait_for_function(
                """() => {
                    const c = document.querySelector('[data-lab-widget="calc-3"]');
                    return !!c
                        && c.querySelector('[data-control="linkBwGBps"]')?.value === '25'
                        && c.querySelector('[data-control="gpu"]')?.value === 'gb200_gpu'
                        && c.querySelector('[data-control="model"]')?.value === 'llama3_70b';
                }""",
                timeout=3000,
            )

            def read_calc3_snapshot() -> dict[str, Any]:
                return card.evaluate(
                    """(c) => {
                        const rows = Array.from(c.querySelectorAll('[data-slot="table"] tbody tr')).map((tr) => {
                            const tds = Array.from(tr.querySelectorAll('td')).map((td) => td.textContent.trim());
                            return { label: tds[0] || '', status: tds[tds.length - 1] || '', cells: tds };
                        });
                        const kvWarns = Array.from(c.querySelectorAll('[data-warning-code="kvTransferBottleneck"]'));
                        return {
                            model: c.querySelector('[data-control="model"]')?.value || '',
                            baseLat: c.querySelector('[data-out="base-lat"]')?.textContent.trim() || '',
                            ttft: c.querySelector('[data-metric="ttft"]')?.textContent.trim() || '',
                            split: c.querySelector('[data-metric="split"]')?.textContent.trim() || '',
                            kvWarnCount: kvWarns.length,
                            kvWarnText: kvWarns.map((w) => w.textContent.trim()).join(' | '),
                            sloRows: rows,
                        };
                    }"""
                )

            before = read_calc3_snapshot()
            assert before["model"] == "llama3_70b", (route, before)
            assert "PASS" in before["ttft"] and "BREACH" not in before["ttft"], (route, before)
            assert before["kvWarnCount"] == 1 and before["kvWarnText"], (route, before)
            chunked_rows = [r for r in before["sloRows"] if "Chunked" in r["label"]]
            pd_rows = [r for r in before["sloRows"] if "PD" in r["label"]]
            assert len(chunked_rows) == 1 and chunked_rows[0]["status"] == "SLO PASS", (route, before)
            assert len(pd_rows) == 1 and pd_rows[0]["status"] == "SLO PASS", (route, before)

            # Attach MutationObserver on [data-slot="viz"], bare-click <select data-control="model"> + press Escape
            attach_viz_observer(page, "calc-3")
            model_sel = card.locator('[data-control="model"]')
            model_sel.click()
            page.keyboard.press("Escape")
            muts_after_click = flush_frames_and_read_mutations(page)
            after_click = read_calc3_snapshot()
            assert muts_after_click == 0, (
                f"[{route}] Bare <select data-control='model'> click + Escape caused {muts_after_click} viz mutations!"
            )
            assert after_click == before, (
                f"[{route}] Bare <select data-control='model'> click + Escape corrupted Calc 3 slow_eth state!\n"
                f"before={before}\nafter={after_click}"
            )

            # Synthetic no-op change event with unchanged value must also keep state & viz untouched
            model_sel.evaluate("(el) => el.dispatchEvent(new Event('change', { bubbles: true }))")
            muts_after_noop = flush_frames_and_read_mutations(page)
            after_noop = read_calc3_snapshot()
            assert muts_after_noop == 0 and after_noop == before, (
                f"[{route}] No-op model change event corrupted Calc 3 state: muts={muts_after_noop}, after={after_noop}"
            )

            # Real model switch to deepseek_v3 via select_option must activate cleanly on GB200 with 0 replica_oom
            model_sel.select_option("deepseek_v3")
            page.wait_for_function(
                """(prevLat) => {
                    const c = document.querySelector('[data-lab-widget="calc-3"]');
                    return !!c
                        && c.querySelector('[data-control="model"]')?.value === 'deepseek_v3'
                        && (c.querySelector('[data-out="base-lat"]')?.textContent.trim() || '') !== prevLat;
                }""",
                arg=before["baseLat"],
                timeout=3000,
            )
            muts_after_switch = flush_frames_and_read_mutations(page)
            assert muts_after_switch > 0, f"[{route}] Observer non-vacuity check failed on real model switch"
            assert card.locator('[data-warning-code="replica_oom"]').count() == 0, (
                f"[{route}] Switching slow_eth GB200 to deepseek_v3 unexpectedly emitted replica_oom!"
            )

            # Verify arch button click still works in Calc 3
            card.locator('[data-arch="colocated_chunked"]').click()
            page.wait_for_function(
                """() => document.querySelector('[data-lab-widget="calc-3"] [data-arch="colocated_chunked"]')?.getAttribute('aria-pressed') === 'true'""",
                timeout=3000,
            )
            disconnect_viz_observer(page)
            assert_clean_page(tel, f"T5_37:calc3-select-click-{route}")

    # 2. Calcs 1, 2, 4 (#a1, #b2, #b1): bare <select> click + Escape -> 0 viz mutations; presets/subtabs still work
    with session.isolated_page() as (page, tel):
        # Calc 1 (#a1)
        goto_llm(page, session.base_url, "a1")
        c1 = page.locator('[data-lab-widget="calc-1"]')
        attach_viz_observer(page, "calc-1")
        for ctrl in ("gpu", "model"):
            c1.locator(f'[data-control="{ctrl}"]').click()
            page.keyboard.press("Escape")
        c1_click_muts = flush_frames_and_read_mutations(page)
        assert c1_click_muts == 0, f"Calc 1 bare <select> click + Escape triggered {c1_click_muts} viz mutations!"
        c1.locator('[data-preset="dsv3_h200"]').click()
        page.wait_for_function(
            """() => document.querySelector('[data-lab-widget="calc-1"] [data-control="model"]')?.value === 'deepseek_v3'""",
            timeout=3000,
        )
        assert flush_frames_and_read_mutations(page) > 0, "Calc 1 preset click did not rebuild viz"
        c1.locator('[data-submode="kv"]').click()
        page.wait_for_selector('[data-lab-widget="calc-1"] [data-metric="bmax"]', timeout=3000)
        disconnect_viz_observer(page)

        # Calc 2 (#b2)
        goto_llm(page, session.base_url, "b2")
        c2 = page.locator('[data-lab-widget="calc-2"]')
        attach_viz_observer(page, "calc-2")
        for ctrl in ("model", "ppSchedule"):
            c2.locator(f'[data-control="{ctrl}"]').click()
            page.keyboard.press("Escape")
        c2_click_muts = flush_frames_and_read_mutations(page)
        assert c2_click_muts == 0, f"Calc 2 bare <select> click + Escape triggered {c2_click_muts} viz mutations!"
        c2.locator('[data-preset="dsv3_dual"]').click()
        page.wait_for_function(
            """() => document.querySelector('[data-lab-widget="calc-2"] [data-control="model"]')?.value === 'deepseek_v3'""",
            timeout=3000,
        )
        assert flush_frames_and_read_mutations(page) > 0, "Calc 2 preset click did not rebuild viz"
        disconnect_viz_observer(page)

        # Calc 4 (#b1)
        goto_llm(page, session.base_url, "b1")
        c4 = page.locator('[data-lab-widget="calc-4"]')
        attach_viz_observer(page, "calc-4")
        for ctrl in ("model", "seqLen"):
            c4.locator(f'[data-control="{ctrl}"]').click()
            page.keyboard.press("Escape")
        c4_click_muts = flush_frames_and_read_mutations(page)
        assert c4_click_muts == 0, f"Calc 4 (4A) bare <select> click + Escape triggered {c4_click_muts} viz mutations!"
        c4.locator('[data-subtab="rope"]').click()
        page.wait_for_selector('[data-lab-widget="calc-4"] [data-control="ropeBase"]', timeout=3000)
        assert flush_frames_and_read_mutations(page) > 0, "Calc 4 subtab click did not rebuild viz"
        page.evaluate("() => { window.__t5_37_vizMutations = 0; }")
        c4.locator('[data-control="ropeBase"]').click()
        page.keyboard.press("Escape")
        c4_rope_muts = flush_frames_and_read_mutations(page)
        assert c4_rope_muts == 0, f"Calc 4 (4B) bare <select> click + Escape triggered {c4_rope_muts} viz mutations!"
        c4.locator('[data-subtab="moe"]').click()
        page.wait_for_selector('[data-lab-widget="calc-4"] [data-metric="moe-free"]', timeout=3000)
        disconnect_viz_observer(page)
        assert_clean_page(tel, "T5_37:calcs-1-2-4-select-click")


# ---------------------------------------------------------------------------
# M6 Phase 2 White-Box Adversarial Hardening (`T5_38`–`T5_50`)
# ---------------------------------------------------------------------------

def t5_38_non_heading_and_nested_details_deeplink_header_clearance(session: TestSession) -> None:
    targets = [
        ("#a1/a1-decode-walkthrough", "a1", "a1-decode-walkthrough", False),
        ("#a4/a4-deep-layer-pipe", "a4", "a4-deep-layer-pipe", True),
        ("#a5/a5-deep-rocev2-pfc", "a5", "a5-deep-rocev2-pfc", True),
        ("#a6/a6-deep-sdc-replay", "a6", "a6-deep-sdc-replay", True),
    ]
    for href, chap, slug, expects_details in targets:
        with session.isolated_page(viewport={"width": 1280, "height": 800}, reduced_motion="reduce") as (page, tel):
            goto_llm(page, session.base_url, href, expected_chapter=chap)
            page.wait_for_timeout(140)
            assert page.locator(".route-notice").count() == 0, f"{href} showed unexpected .route-notice"
            info = page.evaluate(
                """(id) => {
                    const el = document.getElementById(id);
                    const hdr = document.getElementById('llm-header');
                    if (!el) return null;
                    const r = el.getBoundingClientRect();
                    const det = el.closest('details');
                    return {
                        top: r.top,
                        height: r.height,
                        hdrBottom: hdr ? hdr.getBoundingClientRect().bottom : 0,
                        scrollMarginTop: parseFloat(getComputedStyle(el).scrollMarginTop) || 0,
                        detailsOpen: det ? det.open : null,
                    };
                }""",
                slug,
            )
            assert info is not None and info["height"] > 0, f"Target {href} missing or collapsed: {info}"
            assert info["scrollMarginTop"] >= 60, f"Target {href} missing scroll-margin-top: {info}"
            assert info["top"] >= info["hdrBottom"] - 1.0, (
                f"BUG-A1 regression: non-heading deep link {href} occluded by #llm-header: {info}"
            )
            if expects_details:
                assert info["detailsOpen"] is True, f"Ancestor <details> not auto-opened for {href}: {info}"
            assert_clean_page(tel, f"T5_38:cold-{slug}")

    # Doubly-nested closed <details><details><div id="t5-nested-target"> same-chapter deep link
    with session.isolated_page(viewport={"width": 1280, "height": 800}, reduced_motion="reduce") as (page, tel):
        goto_llm(page, session.base_url, "a1")
        page.evaluate(
            """() => {
                const h2s = document.querySelectorAll('.chapter-body h2');
                const anchor = h2s[1] || h2s[0];
                const outer = document.createElement('details');
                outer.id = 't5-outer-det';
                outer.className = 'optional-deep';
                outer.innerHTML = '<summary>Outer Nested</summary><details id="t5-inner-det"><summary>Inner Nested</summary><div id="t5-nested-target" style="padding:12px;">Doubly Nested Target</div></details>';
                anchor.parentNode.insertBefore(outer, anchor.nextSibling);
            }"""
        )
        page.evaluate("() => { window.location.hash = '#a1/t5-nested-target'; }")
        page.wait_for_timeout(150)
        nested = page.evaluate(
            """() => {
                const el = document.getElementById('t5-nested-target');
                const hdr = document.getElementById('llm-header');
                const outer = document.getElementById('t5-outer-det');
                const inner = document.getElementById('t5-inner-det');
                const allDeep = Array.from(document.querySelectorAll('#chapter-content details.optional-deep'));
                const allOpen = allDeep.length > 0 && allDeep.every((d) => d.open);
                const btn = document.getElementById('toggle-deep-dives');
                return {
                    outerOpen: !!(outer && outer.open),
                    innerOpen: !!(inner && inner.open),
                    height: el ? el.getBoundingClientRect().height : 0,
                    top: el ? el.getBoundingClientRect().top : -999,
                    hdrBottom: hdr ? hdr.getBoundingClientRect().bottom : 0,
                    allOpen,
                    btnPressed: btn ? btn.getAttribute('aria-pressed') : null,
                };
            }"""
        )
        assert nested["outerOpen"] and nested["innerOpen"], f"Doubly-nested <details> did not both open: {nested}"
        assert nested["height"] > 0 and nested["top"] >= nested["hdrBottom"] - 1.0, (
            f"Doubly-nested deep link occluded by sticky header: {nested}"
        )
        assert nested["btnPressed"] == ("true" if nested["allOpen"] else "false"), (
            f"#toggle-deep-dives out of sync after nested deep link: {nested}"
        )
        assert_clean_page(tel, "T5_38:doubly-nested-details")

    # BUG-C2-A2: Same-chapter hash change to non-heading deep link already in view preserves 1 active TOC entry
    for chap, slug in (("a1", "a1-decode-walkthrough"), ("a4", "a4-deep-layer-pipe")):
        with session.isolated_page(viewport={"width": 1280, "height": 800}, reduced_motion="reduce") as (page, tel):
            goto_llm(page, session.base_url, chap)
            page.wait_for_timeout(120)
            before = page.evaluate(
                """(id) => {
                    const el = document.getElementById(id);
                    const det = el && el.closest('details');
                    if (det) det.open = true;
                    if (el) el.scrollIntoView({ behavior: 'auto', block: 'start' });
                    return {
                        exists: !!el,
                        tocCount: document.querySelectorAll('#toc-list a.active').length,
                        mobCount: document.querySelectorAll('#mobile-toc a.active').length,
                    };
                }""",
                slug,
            )
            page.wait_for_timeout(120)
            assert before["exists"], f"Target {chap}/{slug} missing"
            page.evaluate("(h) => { window.location.hash = h; }", f"#{chap}/{slug}")
            page.wait_for_timeout(160)
            after = page.evaluate(
                """(id) => {
                    const el = document.getElementById(id);
                    const hdr = document.getElementById('llm-header');
                    return {
                        tocCount: document.querySelectorAll('#toc-list a.active').length,
                        mobCount: document.querySelectorAll('#mobile-toc a.active').length,
                        top: el ? el.getBoundingClientRect().top : -999,
                        hdrBottom: hdr ? hdr.getBoundingClientRect().bottom : 0,
                    };
                }""",
                slug,
            )
            assert after["tocCount"] == 1 and after["mobCount"] == 1, (
                f"BUG-C2-A2 regression: same-chapter deep link #{chap}/{slug} wiped TOC active highlight: {after}"
            )
            assert after["top"] >= after["hdrBottom"] - 1.0, (
                f"Same-chapter deep link #{chap}/{slug} occluded by header: {after}"
            )
            assert_clean_page(tel, f"T5_38:same-chap-toc-{slug}")


def t5_39_syntax_highlighter_12lang_escaping_and_linear_redos_guard(session: TestSession) -> None:
    script = r"""
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { performance } = require('perf_hooks');

const jsDir = path.join(process.argv[1], 'llm', 'js');
const ctx = { window: {}, globalThis: null, console };
ctx.globalThis = ctx.window;
vm.runInNewContext(fs.readFileSync(path.join(jsDir, 'data-registry.js'), 'utf8'), ctx, { filename: 'data-registry.js' });

const appSrc = fs.readFileSync(path.join(jsDir, 'app.js'), 'utf8');
const startIdx = appSrc.indexOf('var LANG_SPEC = {');
const endIdx = appSrc.indexOf('function copyTextFallback(');
if (startIdx < 0 || endIdx <= startIdx) {
  throw new Error('Failed to locate LANG_SPEC / highlightRawCode block in app.js');
}
const snippet = 'var guide = window.LLMGuide;\n' + appSrc.slice(startIdx, endIdx)
  + '\nwindow.__HL = { LANG_SPEC, resolveLangKey, highlightRawCode };';
vm.runInNewContext(snippet, ctx, { filename: 'app-highlighter-slice.js' });

const { LANG_SPEC, resolveLangKey, highlightRawCode } = ctx.window.__HL;
const langs = Object.keys(LANG_SPEC);

const aliasChecks = [
  ['py', 'python'], ['triton', 'python'], ['c++', 'cuda'], ['cu', 'cuda'],
  ['asm', 'ptx'], ['sass', 'ptx'], ['jsonc', 'json'], ['sh', 'bash'],
  ['yml', 'yaml'], ['ini', 'toml'], ['patch', 'diff'], ['tsx', 'typescript'],
  ['javascript', 'typescript'], ['wire', 'http'], ['pgsql', 'sql'],
  ['bib', 'bibtex'], ['unknown-lang', 'text'],
];
const aliasMismatches = [];
for (const [raw, exp] of aliasChecks) {
  const got = resolveLangKey(raw);
  if (got !== exp) aliasMismatches.push({ raw, exp, got });
}

function decodeEntities(s) {
  return s
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&gt;/g, '>')
    .replace(/&lt;/g, '<')
    .replace(/&amp;/g, '&');
}

const xssPayloads = [
  '<script>alert(1)</script>',
  'std::vector<int> v; // <img onerror=alert(1)>',
  '+ <tag attr="x & y">\n- <script>evil()</script>',
  'a < b && c > d & "q" \'s\'',
];
const escapeFailures = [];
for (const lang of [...langs, 'text']) {
  for (const payload of xssPayloads) {
    const html = highlightRawCode(payload, lang);
    const stripped = html.replace(/<span class="tok-[a-z]+">|<\/span>/g, '');
    if (stripped.includes('<') || stripped.includes('>')) {
      escapeFailures.push({ lang, payload, reason: 'unescaped angle bracket', stripped });
    }
    const roundTrip = decodeEntities(stripped);
    if (roundTrip !== payload) {
      escapeFailures.push({ lang, payload, reason: 'text round-trip mismatch', roundTrip });
    }
  }
}

const redosInputs = [
  ['hyphen30k', 'a-'.repeat(15000) + 'b'],
  ['dot30k', 'a.'.repeat(15000) + 'b'],
  ['lbracket30k', '['.repeat(30000) + 'a'],
  ['dollar30k', 'a$'.repeat(15000) + 'b'],
  ['unclosedQuote', '"unclosed ' + 'a\\'.repeat(5000)],
  ['escDQuote30k', '\\"'.repeat(15000)],
  ['escDQuoteTrailBs30k', '\\"'.repeat(15000) + '\\'],
  ['escDQuoteCrlfTrailBs30k', '\\"'.repeat(15000) + '\\\r\n'],
  ['escSQuote30k', "\\'".repeat(15000)],
  ['escSQuoteCrlfTrailBs30k', "\\'".repeat(15000) + '\\\r\n'],
  ['escBTick30k', '\\`'.repeat(15000)],
  ['blockCmtSpace30k', '/* '.repeat(10000)],
  ['spaces20k', ' '.repeat(20000) + 'x'],
  ['newlines15k', '\n'.repeat(15000) + 'x'],
];
const slowCases = [];
let maxMs = 0;
for (const lang of langs) {
  for (const [name, input] of redosInputs) {
    const t0 = performance.now();
    const out = highlightRawCode(input, lang);
    const dt = performance.now() - t0;
    if (dt > maxMs) maxMs = dt;
    if (dt >= 150 || typeof out !== 'string' || out.length === 0) {
      slowCases.push({ lang, name, ms: Math.round(dt * 100) / 100 });
    }
  }
}

const yamlSample = 'endpoint: https://example.com:8080/api\n  model: deepseek-v3\n- name: worker-1\n';
const yamlHtml = highlightRawCode(yamlSample, 'yaml');

process.stdout.write(JSON.stringify({
  langs,
  aliasMismatches,
  escapeFailures,
  slowCases,
  maxMs: Math.round(maxMs * 100) / 100,
  yamlHtml,
}));
"""
    res = _node_eval_json(session.root_dir, script)
    expected_langs = {
        "python", "cuda", "ptx", "json", "bash", "yaml",
        "toml", "diff", "typescript", "http", "sql", "bibtex",
    }
    assert set(res["langs"]) == expected_langs, f"Expected all 12 LANG_SPEC languages, got {res['langs']}"
    assert res["aliasMismatches"] == [], f"resolveLangKey mismatches: {res['aliasMismatches']}"
    assert res["escapeFailures"] == [], f"XSS / round-trip escaping failures: {res['escapeFailures']}"
    assert res["slowCases"] == [], f"BUG-A2 ReDoS regression (>=150ms): {res['slowCases']} (maxMs={res['maxMs']})"
    yaml_html = res["yamlHtml"]
    assert '<span class="tok-key">endpoint</span>' in yaml_html, yaml_html
    assert '<span class="tok-key">  model</span>' in yaml_html, yaml_html
    assert '<span class="tok-key">- name</span>' in yaml_html, yaml_html
    assert '<span class="tok-key">https</span>' not in yaml_html, (
        f"YAML URL scheme falsely highlighted as tok-key: {yaml_html}"
    )


def t5_40_svg_lightbox_id_rewriting_mobile_zoom_and_modal_cross_transitions(session: TestSession) -> None:
    # (a) Desktop: SVG ID rewriting (incl. style & quoted url('#...')), live dark mode, lightbox -> search races
    with session.isolated_page(viewport={"width": 1280, "height": 800}) as (page, tel):
        goto_llm(page, session.base_url, "a1")
        page.evaluate(
            """() => {
                const svg = document.querySelector('.diagram-figure svg.tech-diagram');
                const ns = 'http://www.w3.org/2000/svg';
                const xlink = 'http://www.w3.org/1999/xlink';
                const defs = document.createElementNS(ns, 'defs');
                const marker = document.createElementNS(ns, 'marker');
                marker.setAttribute('id', 't5-wb-mark');
                const grad = document.createElementNS(ns, 'linearGradient');
                grad.setAttribute('id', 't5-wb-grad');
                const sym = document.createElementNS(ns, 'g');
                sym.setAttribute('id', 't5-wb-sym');
                defs.append(marker, grad, sym);
                const title = document.createElementNS(ns, 'title');
                title.setAttribute('id', 't5-wb-title');
                title.textContent = 'T5 Lightbox Test';
                svg.setAttribute('aria-labelledby', 't5-wb-title');
                const rect = document.createElementNS(ns, 'rect');
                rect.setAttribute('data-t5-rect', '1');
                rect.setAttribute('style', 'fill: url(#t5-wb-grad); marker-end: url(#t5-wb-mark)');
                const path = document.createElementNS(ns, 'path');
                path.setAttribute('data-t5-path', '1');
                path.setAttribute('marker-end', "url('#t5-wb-mark')");
                const use1 = document.createElementNS(ns, 'use');
                use1.setAttribute('data-t5-use-href', '1');
                use1.setAttribute('href', '#t5-wb-sym');
                const use2 = document.createElementNS(ns, 'use');
                use2.setAttribute('data-t5-use-xlink', '1');
                use2.setAttributeNS(xlink, 'xlink:href', '#t5-wb-sym');
                svg.append(defs, title, rect, path, use1, use2);
            }"""
        )
        page.locator(".diagram-zoom-btn").first.click()
        page.wait_for_selector('#diagram-lightbox[aria-hidden="false"]', timeout=3000)

        id_audit = page.evaluate(
            """() => {
                const allIds = Array.from(document.querySelectorAll('[id]')).map((n) => n.id);
                const seen = new Set();
                const dups = [];
                for (const id of allIds) {
                    if (seen.has(id)) dups.push(id);
                    seen.add(id);
                }
                const lbSvg = document.querySelector('#lightbox-stage svg');
                return {
                    dups,
                    hasHtmlLb: document.documentElement.classList.contains('lightbox-open'),
                    hasBodyLb: document.body.classList.contains('lightbox-open'),
                    ariaLabelledby: lbSvg?.getAttribute('aria-labelledby') || '',
                    styleAttr: lbSvg?.querySelector('[data-t5-rect]')?.getAttribute('style') || '',
                    quotedMarker: lbSvg?.querySelector('[data-t5-path]')?.getAttribute('marker-end') || '',
                    useHref: lbSvg?.querySelector('[data-t5-use-href]')?.getAttribute('href') || '',
                    useXlink: lbSvg?.querySelector('[data-t5-use-xlink]')?.getAttribute('xlink:href') || '',
                };
            }"""
        )
        assert id_audit["dups"] == [], f"Lightbox created duplicate DOM IDs: {id_audit['dups']}"
        assert id_audit["hasHtmlLb"] and not id_audit["hasBodyLb"], f"Wrong lightbox scroll lock class: {id_audit}"
        assert id_audit["ariaLabelledby"] == "t5-wb-title-lb", id_audit
        assert "url(#t5-wb-grad-lb)" in id_audit["styleAttr"] and "url(#t5-wb-mark-lb)" in id_audit["styleAttr"], (
            f"BUG-A4 regression: inline style url(#...) not rewritten: {id_audit}"
        )
        assert id_audit["quotedMarker"] == "url('#t5-wb-mark-lb')", (
            f"BUG-A4 regression: quoted url('#...') not rewritten: {id_audit}"
        )
        assert id_audit["useHref"] == "#t5-wb-sym-lb" and id_audit["useXlink"] == "#t5-wb-sym-lb", id_audit

        # Live OS dark-mode switch while lightbox is open -> dark stage + 0 purple violations
        page.emulate_media(color_scheme="dark")
        page.wait_for_timeout(120)
        stage_bg = page.evaluate("() => getComputedStyle(document.getElementById('lightbox-stage')).backgroundColor")
        parsed_bg = parse_css_color(stage_bg)
        assert parsed_bg is not None and relative_luminance(*parsed_bg[:3]) < 0.15, (
            f"Lightbox stage did not switch to dark background live: {stage_bg}"
        )
        purple = check_elements_no_purple(
            page,
            ["#diagram-lightbox", ".lightbox-dialog", ".lightbox-toolbar", "#lightbox-stage"],
            "T5_40:lightbox-dark",
        )
        assert purple == [], f"Purple violation in dark lightbox: {purple}"
        page.emulate_media(color_scheme="light")

        # Cross-modal transition: Lightbox -> '/' and Lightbox -> 'Control+k'
        for shortcut in ("/", "Control+k"):
            if page.locator('#diagram-lightbox[aria-hidden="false"]').count() == 0:
                page.locator(".diagram-zoom-btn").first.click()
                page.wait_for_selector('#diagram-lightbox[aria-hidden="false"]', timeout=3000)
            page.keyboard.press(shortcut)
            page.wait_for_selector('#search-modal[aria-hidden="false"]', timeout=3000)
            mid = page.evaluate(
                """() => ({
                    lbHidden: document.getElementById('diagram-lightbox')?.getAttribute('aria-hidden'),
                    htmlLb: document.documentElement.classList.contains('lightbox-open'),
                    stageLen: document.getElementById('lightbox-stage')?.children.length ?? -1,
                    htmlSearch: document.documentElement.classList.contains('search-open'),
                    activeId: document.activeElement?.id || '',
                })"""
            )
            assert mid == {
                "lbHidden": "true",
                "htmlLb": False,
                "stageLen": 0,
                "htmlSearch": True,
                "activeId": "search-input",
            }, f"Lightbox -> {shortcut} cross-modal transition failed: {mid}"
            page.keyboard.press("Escape")
            page.wait_for_selector('#search-modal[aria-hidden="true"]', state="attached", timeout=3000)
            after_esc = page.evaluate(
                """() => ({
                    htmlLb: document.documentElement.classList.contains('lightbox-open'),
                    htmlSearch: document.documentElement.classList.contains('search-open'),
                    overflowY: getComputedStyle(document.documentElement).overflowY,
                    activeTag: document.activeElement?.tagName || '',
                })"""
            )
            assert not after_esc["htmlLb"] and not after_esc["htmlSearch"] and after_esc["overflowY"] != "hidden", (
                f"After Esc from {shortcut} cross-modal, locks remained: {after_esc}"
            )
            assert after_esc["activeTag"] != "BODY", f"Focus dropped to BODY after Esc: {after_esc}"
        assert_clean_page(tel, "T5_40:desktop-lightbox-and-races")

    # (b) Mobile 375px & 380px: genuine zoom (>=720px > inline), zero flex clip, 0px body overflow + Drawer->Search->Esc x2
    with session.isolated_page(viewport={"width": 375, "height": 812}) as (page, tel):
        goto_llm(page, session.base_url, "a1")
        inline_w = page.evaluate(
            "() => document.querySelector('.diagram-figure svg.tech-diagram')?.getBoundingClientRect().width || 0"
        )
        assert inline_w >= 620.0 - 1.0, f"Inline mobile SVG too narrow: {inline_w}"

        page.locator(".diagram-zoom-btn").first.click()
        page.wait_for_selector('#diagram-lightbox[aria-hidden="false"]', timeout=3000)
        for vp_w in (375, 380):
            if vp_w != 375:
                page.set_viewport_size({"width": vp_w, "height": 800})
                page.wait_for_timeout(80)
            check_no_horizontal_overflow(page, f"T5_40:lightbox-{vp_w}px")
            mob_geom = page.evaluate(
                """() => {
                    const stage = document.getElementById('lightbox-stage');
                    const svg = stage?.querySelector('svg.tech-diagram');
                    const stR = stage.getBoundingClientRect();
                    const svR = svg.getBoundingClientRect();
                    return {
                        svgW: svR.width,
                        stageClientW: stage.clientWidth,
                        stageScrollW: stage.scrollWidth,
                        scrollLeft: stage.scrollLeft,
                        svgLeft: svR.left,
                        stageLeft: stR.left,
                    };
                }"""
            )
            assert mob_geom["svgW"] >= 720.0 - 1.0 and mob_geom["svgW"] >= inline_w, (
                f"BUG-A3 regression at {vp_w}px: lightbox shrank SVG instead of zooming (inline={inline_w}): {mob_geom}"
            )
            assert mob_geom["stageScrollW"] > mob_geom["stageClientW"], (
                f"Mobile lightbox stage not horizontally scrollable at {vp_w}px: {mob_geom}"
            )
            assert mob_geom["scrollLeft"] == 0 and mob_geom["svgLeft"] >= mob_geom["stageLeft"] - 1.0, (
                f"Mobile lightbox clipped SVG left edge at {vp_w}px: {mob_geom}"
            )

        page.set_viewport_size({"width": 375, "height": 812})
        page.wait_for_timeout(80)

        # BUG-C2-A1 (375x812): stale scrollLeft must NOT bleed from Diagram 1 into Diagram 2 + keyboard Tab/ArrowRight pan
        panned_x = page.evaluate(
            """() => {
                const st = document.getElementById('lightbox-stage');
                st.scrollLeft = 280;
                return st.scrollLeft;
            }"""
        )
        assert panned_x >= 200, f"Expected mobile lightbox stage to pan horizontally, got scrollLeft={panned_x}"
        page.keyboard.press("Escape")
        page.wait_for_selector('#diagram-lightbox[aria-hidden="true"]', state="attached", timeout=3000)

        page.locator(".diagram-zoom-btn").nth(1).click()
        page.wait_for_selector('#diagram-lightbox[aria-hidden="false"]', timeout=3000)
        diag2_x = page.evaluate(
            """() => {
                const stage = document.getElementById('lightbox-stage');
                const svg = stage?.querySelector('svg.tech-diagram');
                const stR = stage.getBoundingClientRect();
                const svR = svg.getBoundingClientRect();
                return {
                    scrollLeft: stage.scrollLeft,
                    svgLeft: svR.left,
                    stageLeft: stR.left,
                    tabindex: stage.getAttribute('tabindex'),
                    role: stage.getAttribute('role'),
                };
            }"""
        )
        assert diag2_x["scrollLeft"] == 0 and diag2_x["svgLeft"] >= diag2_x["stageLeft"] - 1.0, (
            f"BUG-C2-A1 regression: stale scrollLeft bled from Diagram 1 into Diagram 2: {diag2_x}"
        )
        assert diag2_x["tabindex"] == "0" and diag2_x["role"] == "region", (
            f"BUG-C2-A1 regression: #lightbox-stage missing tabindex='0' / role='region': {diag2_x}"
        )

        # Keyboard Tab cycles cleanly between #lightbox-close and #lightbox-stage inside .lightbox-dialog, ArrowRight pans
        assert page.evaluate("() => document.activeElement?.id || ''") == "lightbox-close"
        page.keyboard.press("Tab")
        assert page.evaluate(
            "() => ({ id: document.activeElement?.id || '', inDlg: !!document.activeElement?.closest('.lightbox-dialog') })"
        ) == {"id": "lightbox-stage", "inDlg": True}, "Tab did not reach #lightbox-stage inside .lightbox-dialog"
        for _ in range(3):
            page.keyboard.press("ArrowRight")
        page.wait_for_timeout(120)
        kb_scroll_x = page.evaluate("() => document.getElementById('lightbox-stage')?.scrollLeft || 0")
        assert kb_scroll_x > 0, f"BUG-C2-A1 regression: ArrowRight on focused #lightbox-stage failed to pan: {kb_scroll_x}"
        page.keyboard.press("Tab")
        assert page.evaluate(
            "() => ({ id: document.activeElement?.id || '', inDlg: !!document.activeElement?.closest('.lightbox-dialog') })"
        ) == {"id": "lightbox-close", "inDlg": True}, "Tab escaped .lightbox-dialog instead of wrapping to #lightbox-close"

        page.keyboard.press("Escape")
        page.wait_for_selector('#diagram-lightbox[aria-hidden="true"]', state="attached", timeout=3000)

        # Mobile Drawer -> '/' Search -> Esc #1 closes ONLY search -> Esc #2 closes drawer
        page.locator("#mobile-nav-toggle").click()
        wait_for_mobile_drawer_open(page)
        page.keyboard.press("/")
        page.wait_for_selector('#search-modal[aria-hidden="false"]', timeout=3000)
        assert page.evaluate(
            "() => document.body.classList.contains('nav-open') && document.documentElement.classList.contains('search-open')"
        )
        page.keyboard.press("Escape")
        page.wait_for_selector('#search-modal[aria-hidden="true"]', state="attached", timeout=3000)
        after_esc1 = page.evaluate(
            """() => ({
                navOpen: document.body.classList.contains('nav-open'),
                overflowY: getComputedStyle(document.documentElement).overflowY,
                activeId: document.activeElement?.id || '',
            })"""
        )
        assert after_esc1["navOpen"] and after_esc1["overflowY"] == "hidden", (
            f"Esc #1 must keep drawer open and scroll locked: {after_esc1}"
        )
        assert after_esc1["activeId"] == "mobile-nav-close", (
            f"Esc #1 must restore focus to #mobile-nav-close: {after_esc1}"
        )
        page.keyboard.press("Escape")
        page.wait_for_function("() => !document.body.classList.contains('nav-open')", timeout=3000)
        after_esc2 = page.evaluate(
            """() => ({
                overflowY: getComputedStyle(document.documentElement).overflowY,
                activeId: document.activeElement?.id || '',
            })"""
        )
        assert after_esc2["overflowY"] != "hidden" and after_esc2["activeId"] == "mobile-nav-toggle", (
            f"Esc #2 failed to unlock scroll or restore #mobile-nav-toggle focus: {after_esc2}"
        )
        assert_clean_page(tel, "T5_40:mobile-lightbox-and-drawer-search")

    # (c) BUG-C2-A1 short desktop 1280x420: stale scrollTop must NOT bleed from Diagram 1 into Diagram 2
    with session.isolated_page(viewport={"width": 1280, "height": 420}) as (page, tel):
        goto_llm(page, session.base_url, "a1")
        page.locator(".diagram-zoom-btn").first.click()
        page.wait_for_selector('#diagram-lightbox[aria-hidden="false"]', timeout=3000)
        panned_y = page.evaluate(
            """() => {
                const st = document.getElementById('lightbox-stage');
                st.scrollTop = 180;
                return st.scrollTop;
            }"""
        )
        assert panned_y >= 100, f"Expected short-viewport lightbox stage to scroll vertically, got scrollTop={panned_y}"
        page.keyboard.press("Escape")
        page.wait_for_selector('#diagram-lightbox[aria-hidden="true"]', state="attached", timeout=3000)

        page.locator(".diagram-zoom-btn").nth(1).click()
        page.wait_for_selector('#diagram-lightbox[aria-hidden="false"]', timeout=3000)
        diag2_y = page.evaluate("() => document.getElementById('lightbox-stage')?.scrollTop ?? -1")
        assert diag2_y == 0, f"BUG-C2-A1 regression: stale scrollTop={diag2_y} bled from Diagram 1 into Diagram 2"
        page.keyboard.press("Escape")
        page.wait_for_selector('#diagram-lightbox[aria-hidden="true"]', state="attached", timeout=3000)
        assert_clean_page(tel, "T5_40:short-desktop-scrolltop-reset")


def t5_41_search_burst_debounce_race_filter_chip_keys_and_editable_guards(session: TestSession) -> None:
    with session.isolated_page(reduced_motion="reduce") as (page, tel):
        goto_llm(page, session.base_url, "a1")

        # 1. Burst typing 'CaMeL' (triggers 85ms debounce) + immediate Enter flushes synchronously to #c6
        page.keyboard.press("Control+k")
        page.wait_for_selector('#search-modal[aria-hidden="false"]', timeout=3000)
        page.keyboard.type("CaMeL", delay=15)
        page.keyboard.press("Enter")
        wait_for_route_settled(page, expected_chapter="c6")
        assert page.locator(".route-notice").count() == 0
        assert page.locator('#search-modal[aria-hidden="true"]').count() == 1

        # 2. Pointer-clicking .search-filter-chip restores focus to #search-input so ArrowDown + Enter work (BUG-A5)
        page.keyboard.press("/")
        page.wait_for_selector('#search-modal[aria-hidden="false"]', timeout=3000)
        page.locator("#search-input").fill("GRPO")
        page.wait_for_selector("#search-results .search-result-link", timeout=3000)
        page.locator('.search-filter-chip[data-track="training"]').click()
        after_chip = page.evaluate(
            """() => {
                const items = Array.from(document.querySelectorAll('#search-results .search-item'));
                const links = items.map((li) => li.querySelector('.search-result-link'));
                return {
                    activeId: document.activeElement?.id || '',
                    hrefs: links.map((a) => a?.getAttribute('href') || ''),
                    selIdx: items.findIndex((li) => li.classList.contains('selected') && li.getAttribute('aria-selected') === 'true'),
                };
            }"""
        )
        assert after_chip["activeId"] == "search-input", (
            f"BUG-A5 regression: pointer chip click left focus on {after_chip['activeId']!r}"
        )
        assert len(after_chip["hrefs"]) >= 2 and all(h.startswith("#b") for h in after_chip["hrefs"]), (
            f"Track training filter leaked non-Track-B results: {after_chip['hrefs']}"
        )
        assert after_chip["selIdx"] == 0, after_chip

        page.keyboard.press("ArrowDown")
        sel_after_down = page.evaluate(
            """() => {
                const items = Array.from(document.querySelectorAll('#search-results .search-item'));
                const idx = items.findIndex((li) => li.classList.contains('selected') && li.getAttribute('aria-selected') === 'true');
                return { idx, href: idx >= 0 ? (items[idx].querySelector('.search-result-link')?.getAttribute('href') || '') : '' };
            }"""
        )
        assert sel_after_down["idx"] == 1, f"BUG-A5 regression: ArrowDown did not advance selection: {sel_after_down}"
        target_chap = sel_after_down["href"].lstrip("#").split("/", 1)[0]
        page.keyboard.press("Enter")
        wait_for_route_settled(page, expected_chapter=target_chap)

        # 3. Keyboard Space on chip keeps focus on chip; ArrowDown on chip moves selection & focuses #search-input
        page.keyboard.press("/")
        page.wait_for_selector('#search-modal[aria-hidden="false"]', timeout=3000)
        page.locator("#search-input").fill("GRPO")
        page.wait_for_selector("#search-results .search-result-link", timeout=3000)
        chip = page.locator('.search-filter-chip[data-track="training"]')
        chip.focus()
        page.keyboard.press("Space")
        assert page.evaluate("() => document.activeElement?.getAttribute('data-track') || ''") == "training", (
            "Keyboard Space on chip should keep focus on the chip"
        )
        page.keyboard.press("ArrowDown")
        kb_down = page.evaluate(
            """() => {
                const items = Array.from(document.querySelectorAll('#search-results .search-item'));
                return {
                    activeId: document.activeElement?.id || '',
                    selIdx: items.findIndex((li) => li.classList.contains('selected') && li.getAttribute('aria-selected') === 'true'),
                };
            }"""
        )
        assert kb_down == {"activeId": "search-input", "selIdx": 1}, (
            f"ArrowDown from focused chip failed to advance selection & focus #search-input: {kb_down}"
        )
        page.keyboard.press("Escape")
        page.wait_for_selector('#search-modal[aria-hidden="true"]', state="attached", timeout=3000)

        # 4. Both '/' and 'Control+k' blocked inside input, textarea, select, and [contenteditable] (incl. child)
        page.evaluate(
            """() => {
                const host = document.createElement('div');
                host.id = 't5-editable-sandbox';
                host.innerHTML =
                    '<input id="t5-ed-in" type="text">'
                    + '<textarea id="t5-ed-ta"></textarea>'
                    + '<select id="t5-ed-sel"><option>A</option><option>B</option></select>'
                    + '<div id="t5-ed-ce" contenteditable="true"><span id="t5-ed-ce-child">editable</span></div>';
                document.getElementById('chapter-content').prepend(host);
            }"""
        )
        for sel in ("#t5-ed-in", "#t5-ed-ta", "#t5-ed-sel", "#t5-ed-ce"):
            if sel == "#t5-ed-ce":
                page.evaluate(
                    """() => {
                        const child = document.getElementById('t5-ed-ce-child');
                        const range = document.createRange();
                        range.selectNodeContents(child);
                        const s = window.getSelection();
                        s.removeAllRanges();
                        s.addRange(range);
                        document.getElementById('t5-ed-ce').focus();
                    }"""
                )
            else:
                page.locator(sel).focus()
            for key in ("/", "Control+k"):
                page.keyboard.press(key)
                assert page.locator('#search-modal[aria-hidden="true"]').count() == 1, (
                    f"Shortcut {key!r} wrongly opened search modal while focused in {sel}"
                )

        # Ctrl+K inside #search-input and on .search-filter-chip closes open search modal cleanly
        page.locator("#search-trigger").click()
        page.wait_for_selector('#search-modal[aria-hidden="false"]', timeout=3000)
        page.keyboard.press("Control+k")
        page.wait_for_selector('#search-modal[aria-hidden="true"]', state="attached", timeout=3000)

        page.locator("#search-trigger").click()
        page.wait_for_selector('#search-modal[aria-hidden="false"]', timeout=3000)
        page.locator('.search-filter-chip[data-track="infra"]').focus()
        page.keyboard.press("Control+k")
        page.wait_for_selector('#search-modal[aria-hidden="true"]', state="attached", timeout=3000)
        assert_clean_page(tel, "T5_41:search-debounce-chips-editable")


def t5_42_code_tabs_active_panel_copy_and_all_21_groups_aria_integrity(session: TestSession) -> None:
    clip_spy = """
        window.__t5_copied = [];
        Object.defineProperty(navigator, 'clipboard', {
            configurable: true,
            value: {
                writeText(txt) {
                    window.__t5_copied.push(String(txt));
                    return Promise.resolve();
                }
            }
        });
    """
    with session.isolated_page(init_script=clip_spy) as (page, tel):
        total_groups = 0
        tested_interaction = False
        for route in CANONICAL_ROUTES:
            goto_llm(page, session.base_url, route)
            audit = page.evaluate(
                """() => {
                    const groups = Array.from(document.querySelectorAll('#chapter-content .code-tabs'));
                    const issues = [];
                    groups.forEach((g, idx) => {
                        const tabs = Array.from(g.querySelectorAll('[role="tab"]'));
                        const panels = Array.from(g.querySelectorAll('[role="tabpanel"]'));
                        if (tabs.length < 2 || tabs.length !== panels.length) {
                            issues.push(`group ${idx}: tabs=${tabs.length} panels=${panels.length}`);
                            return;
                        }
                        tabs.forEach((tab, ti) => {
                            const panel = panels[ti];
                            const expSel = ti === 0 ? 'true' : 'false';
                            const expTi = ti === 0 ? '0' : '-1';
                            if (tab.getAttribute('aria-selected') !== expSel) issues.push(`g${idx}t${ti} aria-selected`);
                            if (tab.getAttribute('tabindex') !== expTi) issues.push(`g${idx}t${ti} tabindex`);
                            if (tab.getAttribute('aria-controls') !== panel.id) issues.push(`g${idx}t${ti} aria-controls`);
                            if (panel.getAttribute('aria-labelledby') !== tab.id) issues.push(`g${idx}p${ti} aria-labelledby`);
                            if (panel.hidden !== (ti !== 0)) issues.push(`g${idx}p${ti} hidden`);
                            if (!panel.querySelector('.copy-code-btn')) issues.push(`g${idx}p${ti} missing .copy-code-btn`);
                        });
                    });
                    return { count: groups.length, issues };
                }"""
            )
            assert audit["issues"] == [], f"ARIA/structure issues in .code-tabs on #{route}: {audit['issues']}"
            total_groups += audit["count"]

            if not tested_interaction and audit["count"] > 0:
                group = page.locator("#chapter-content .code-tabs").first
                tabs = group.locator('[role="tab"]')
                tab_count = tabs.count()
                raw_codes = group.evaluate(
                    """(g) => Array.from(g.querySelectorAll('[role="tabpanel"]')).map(
                        (p) => p.querySelector('pre code')?.textContent || ''
                    )"""
                )
                assert raw_codes[0] != raw_codes[1] and len(raw_codes[1].strip()) > 0, (
                    f"Expected distinct non-empty tab 0 vs tab 1 code on #{route}"
                )
                tabs.nth(0).focus()
                # ArrowLeft wraps 0 -> last
                page.keyboard.press("ArrowLeft")
                assert tabs.nth(tab_count - 1).get_attribute("aria-selected") == "true"
                assert tabs.nth(tab_count - 1).get_attribute("tabindex") == "0"
                # ArrowRight wraps last -> 0
                page.keyboard.press("ArrowRight")
                assert tabs.nth(0).get_attribute("aria-selected") == "true"
                # End -> last, Home -> 0, ArrowRight -> 1
                page.keyboard.press("End")
                assert tabs.nth(tab_count - 1).get_attribute("aria-selected") == "true"
                page.keyboard.press("Home")
                assert tabs.nth(0).get_attribute("aria-selected") == "true"
                page.keyboard.press("ArrowRight")
                assert tabs.nth(1).get_attribute("aria-selected") == "true"

                # Click visible .copy-code-btn in active panel 1 -> copies exact panel 1 raw code
                page.evaluate("() => { window.__t5_copied = []; }")
                group.locator('[role="tabpanel"]').nth(1).locator(".copy-code-btn").click()
                page.wait_for_function("() => window.__t5_copied.length === 1", timeout=3000)
                copied = page.evaluate("() => window.__t5_copied[0]")
                assert copied == raw_codes[1] and copied != raw_codes[0], (
                    f"Copied text did not match active panel 1 on #{route}"
                )
                tested_interaction = True

        assert total_groups == 30, f"Expected all 30 .code-tabs groups across 30 routes, found {total_groups}"
        assert tested_interaction
        assert_clean_page(tel, "T5_42:code-tabs-30-groups")


def t5_43_scrollspy_hidden_heading_guard_deep_dive_sync_and_short_page_progress(session: TestSession) -> None:
    # (a) #toggle-deep-dives <-> #toc-toggle-deep-dives sync + hidden-first-heading scrollspy guard (BUG-A6a)
    with session.isolated_page(viewport={"width": 1280, "height": 800}, reduced_motion="reduce") as (page, tel):
        goto_llm(page, session.base_url, "a1")
        page.locator("#toggle-deep-dives").click()
        assert page.locator("#toggle-deep-dives").get_attribute("aria-pressed") == "true"
        assert page.locator("#toc-toggle-deep-dives").get_attribute("aria-pressed") == "true"
        assert page.evaluate(
            "() => Array.from(document.querySelectorAll('#chapter-content details.optional-deep')).every(d => d.open)"
        )

        # Manually close ONE details.optional-deep -> BOTH toggle buttons flip to false
        # (HTML5 dispatches <details> `toggle` asynchronously in a queued task after <summary> click)
        first_deep = page.locator("#chapter-content details.optional-deep").first
        first_summary = first_deep.locator("> summary")
        first_summary.click()
        page.wait_for_function(
            "() => document.getElementById('toggle-deep-dives')?.getAttribute('aria-pressed') === 'false'"
            " && document.getElementById('toc-toggle-deep-dives')?.getAttribute('aria-pressed') === 'false'",
            timeout=2000,
        )
        assert not first_deep.evaluate("el => el.open")
        assert page.locator("#toggle-deep-dives").get_attribute("aria-pressed") == "false"
        assert page.locator("#toc-toggle-deep-dives").get_attribute("aria-pressed") == "false"
        # Re-open that single details -> BOTH flip back to true
        first_summary.click()
        page.wait_for_function(
            "() => document.getElementById('toggle-deep-dives')?.getAttribute('aria-pressed') === 'true'"
            " && document.getElementById('toc-toggle-deep-dives')?.getAttribute('aria-pressed') === 'true'",
            timeout=2000,
        )
        assert page.evaluate(
            "() => Array.from(document.querySelectorAll('#chapter-content details.optional-deep')).every(d => d.open)"
        )
        assert page.locator("#toggle-deep-dives").get_attribute("aria-pressed") == "true"
        assert page.locator("#toc-toggle-deep-dives").get_attribute("aria-pressed") == "true"

        # Inject a closed <details><h2 id="t5-first-hidden"> BEFORE first visible <h2> in chapter a1 HTML, then navigate
        goto_llm(page, session.base_url, "a2")
        page.evaluate(
            """() => {
                window.LLMGuide.chapters.a1.html =
                    '<details id="t5-hid-det" class="optional-deep"><summary>Hidden First Section</summary>'
                    + '<h2 id="t5-first-hidden">Hidden First Heading</h2><p>Hidden body</p></details>'
                    + window.LLMGuide.chapters.a1.html;
            }"""
        )
        goto_llm(page, session.base_url, "a1")
        page.wait_for_timeout(120)

        top_spy = page.evaluate(
            """() => {
                const links = Array.from(document.querySelectorAll('#toc-list a[data-target]'));
                const active = document.querySelector('#toc-list a.active');
                const visH2 = Array.from(document.querySelectorAll('.chapter-body h2')).find((h) => {
                    if (h.closest('details:not([open]), [hidden]')) return false;
                    const r = h.getBoundingClientRect();
                    return r.width > 0 || r.height > 0;
                });
                return {
                    firstTocId: links[0]?.getAttribute('data-target') || '',
                    activeId: active?.getAttribute('data-target') || '',
                    firstVisibleH2: visH2 ? visH2.id : '',
                };
            }"""
        )
        assert top_spy["firstTocId"] == "t5-first-hidden", f"Injected hidden heading missing from TOC: {top_spy}"
        assert top_spy["activeId"] == top_spy["firstVisibleH2"] and top_spy["activeId"] != "t5-first-hidden", (
            f"BUG-A6a regression: scrollspy highlighted hidden first heading: {top_spy}"
        )

        # Scrolling mid-page never selects t5-first-hidden while closed
        page.evaluate("() => window.scrollTo(0, 600)")
        page.wait_for_timeout(120)
        assert page.evaluate("() => document.querySelector('#toc-list a.active')?.getAttribute('data-target') || ''") != "t5-first-hidden"

        # Clicking hidden heading in desktop #toc-list auto-opens <details> & clears header
        page.locator('#toc-list a[data-target="t5-first-hidden"]').click()
        page.wait_for_timeout(140)
        desk_click = page.evaluate(
            """() => {
                const det = document.getElementById('t5-hid-det');
                const h = document.getElementById('t5-first-hidden');
                const hdr = document.getElementById('llm-header');
                return {
                    detOpen: !!(det && det.open),
                    top: h ? h.getBoundingClientRect().top : -999,
                    hdrBottom: hdr ? hdr.getBoundingClientRect().bottom : 0,
                };
            }"""
        )
        assert desk_click["detOpen"] and desk_click["top"] >= desk_click["hdrBottom"] - 1.0, (
            f"Desktop #toc-list click failed to open/clear header: {desk_click}"
        )

        # Close details, switch to mobile 375px, click in #mobile-toc -> opens details, closes #mobile-toc, clears header
        page.evaluate("() => { document.getElementById('t5-hid-det').open = false; window.scrollTo(0, 1000); }")
        page.set_viewport_size({"width": 375, "height": 812})
        page.wait_for_timeout(80)
        page.locator("#mobile-toc > summary").click()
        page.locator('#mobile-toc a[data-target="t5-first-hidden"]').click()
        page.wait_for_timeout(140)
        mob_click = page.evaluate(
            """() => {
                const det = document.getElementById('t5-hid-det');
                const mtoc = document.getElementById('mobile-toc');
                const h = document.getElementById('t5-first-hidden');
                const hdr = document.getElementById('llm-header');
                return {
                    detOpen: !!(det && det.open),
                    mtocOpen: !!(mtoc && mtoc.open),
                    top: h ? h.getBoundingClientRect().top : -999,
                    hdrBottom: hdr ? hdr.getBoundingClientRect().bottom : 0,
                };
            }"""
        )
        assert mob_click["detOpen"] and not mob_click["mtocOpen"] and mob_click["top"] >= mob_click["hdrBottom"] - 1.0, (
            f"Mobile #mobile-toc click failed: {mob_click}"
        )
        assert_clean_page(tel, "T5_43:scrollspy-deep-dives")

    # (b) Short-page maxScroll === 0 reports 100% progress (BUG-A6b)
    with session.isolated_page(viewport={"width": 1440, "height": 6000}, reduced_motion="reduce") as (page, tel):
        goto_llm(page, session.base_url, "labs")
        page.wait_for_timeout(120)
        short_info = page.evaluate(
            """() => {
                const docEl = document.documentElement;
                const bar = document.getElementById('reading-progress-bar');
                const txt = document.getElementById('toc-progress');
                return {
                    maxScroll: Math.max(0, docEl.scrollHeight - window.innerHeight),
                    barWidth: bar ? bar.style.width : '',
                    ariaNow: bar ? bar.getAttribute('aria-valuenow') : '',
                    tocText: txt ? txt.textContent.trim() : '',
                };
            }"""
        )
        assert short_info["maxScroll"] == 0, f"Expected maxScroll===0 at 1440x6000 on #labs: {short_info}"
        assert short_info["barWidth"] == "100%" and short_info["ariaNow"] == "100", (
            f"BUG-A6b regression: reading progress bar stuck at {short_info}"
        )
        assert short_info["tocText"] == "已读 100% · 已读完本章", (
            f"BUG-A6b regression: #toc-progress stuck at {short_info}"
        )
        assert_clean_page(tel, "T5_43:short-page-100pct")


def t5_44_expanded_375px_mobile_overflow_and_all_51_chapter_svgs_geometry(session: TestSession) -> None:
    # (a) All 21 routes expanded (<details> open + last .code-tabs active) at 375px & 380px -> 0px overflow
    with session.isolated_page(viewport={"width": 375, "height": 812}, reduced_motion="reduce") as (page, tel):
        for route in CANONICAL_ROUTES:
            page.set_viewport_size({"width": 375, "height": 812})
            goto_llm(page, session.base_url, route)
            page.evaluate(
                """() => {
                    document.querySelectorAll('#chapter-content details').forEach((d) => { d.open = true; });
                    document.querySelectorAll('#chapter-content .code-tabs').forEach((g) => {
                        const tabs = g.querySelectorAll('[role="tab"]');
                        if (tabs.length > 1) tabs[tabs.length - 1].click();
                    });
                }"""
            )
            check_no_horizontal_overflow(page, f"T5_44:expanded-375px-{route}")
            page.set_viewport_size({"width": 380, "height": 800})
            check_no_horizontal_overflow(page, f"T5_44:expanded-380px-{route}")
        assert_clean_page(tel, "T5_44:mobile-expanded-overflow")

    # (b) All 51 authored chapter SVGs across 20 content chapters at 1280x800 -> 0 overlaps & 0 clipped texts
    with session.isolated_page(viewport={"width": 1280, "height": 800}, reduced_motion="reduce") as (page, tel):
        total_svgs = 0
        svg_issues: list[dict[str, Any]] = []
        for route in [r for r in CANONICAL_ROUTES if r != "labs"]:
            goto_llm(page, session.base_url, route)
            res = page.evaluate(
                """() => {
                    document.querySelectorAll('#chapter-content details').forEach((d) => { d.open = true; });
                    const svgs = Array.from(document.querySelectorAll('#chapter-content .diagram-figure svg.tech-diagram'));
                    const issues = [];
                    svgs.forEach((svg, idx) => {
                        const sr = svg.getBoundingClientRect();
                        const texts = Array.from(svg.querySelectorAll('text')).map((t) => {
                            const b = t.getBoundingClientRect();
                            return { text: (t.textContent || '').trim(), l: b.left, r: b.right, t: b.top, b: b.bottom };
                        }).filter((t) => t.text.length > 0 && (t.r - t.l) > 0 && (t.b - t.t) > 0);
                        for (let i = 0; i < texts.length; i++) {
                            const a = texts[i];
                            if (a.l < sr.left - 2 || a.r > sr.right + 2 || a.t < sr.top - 2 || a.b > sr.bottom + 2) {
                                issues.push({ idx, type: 'clip', text: a.text });
                            }
                            for (let j = i + 1; j < texts.length; j++) {
                                const b = texts[j];
                                const ox = Math.min(a.r, b.r) - Math.max(a.l, b.l);
                                const oy = Math.min(a.b, b.b) - Math.max(a.t, b.t);
                                if (ox > 2 && oy > 2) {
                                    issues.push({ idx, type: 'overlap', a: a.text, b: b.text });
                                }
                            }
                        }
                    });
                    return { count: svgs.length, issues };
                }"""
            )
            total_svgs += res["count"]
            for iss in res["issues"]:
                svg_issues.append({"route": route, **iss})
        assert total_svgs == 69, f"Expected all 69 authored chapter SVGs across 29 chapters, found {total_svgs}"
        assert svg_issues == [], f"Chapter SVG geometry issues found: {svg_issues[:10]}"
        assert_clean_page(tel, "T5_44:69-chapter-svgs")


def t5_45_calc8_preset_immutability_a2a_physics_rocev2_and_step_validity(session: TestSession) -> None:
    script = r"""
const path = require('path');
const CE = require(path.join(process.argv[1], 'llm', 'js', 'calc-engine.js'));

// GAP-M6B-01: interconnect return value must be cloned, never live singleton
const r1 = CE.calcCollectiveComm({ interconnect: 'ib_ndr_400g', ranks: 64, messageMB: 64 });
const sameRef = r1.interconnect === CE.INTERCONNECT_PRESETS.ib_ndr_400g;
const ringBefore = r1.algorithms.ring.latencyUs;
r1.interconnect.bwUnidirGBps = 9999;
r1.interconnect.supportsSharp = false;
const r2 = CE.calcCollectiveComm({ interconnect: 'ib_ndr_400g', ranks: 64, messageMB: 64 });

// GAP-M6B-04a: N<=8 intra-node All-to-All has 0 inter-node bytes -> algBwGBs=0, busBwGBs=0; N>8 Vector 8E intact
const intra = CE.calcCollectiveComm({
  collective: 'alltoall', ranks: 8, messageMB: 4096, interconnect: 'nvlink4_8gpu', commBackend: 'deepep_ibgda'
});
const v8e = CE.calcCollectiveComm({
  collective: 'alltoall', ranks: 64, messageMB: 3.84, interconnect: 'ib_ndr_400g', commBackend: 'deepep_ibgda'
});

// GAP-M6B-04b: RoCEv2 ECMP routes alltoall+nccl_sm_tax to rocev2Ecmp (not identical to IB NDR!)
const ibA2a = CE.calcCollectiveComm({
  collective: 'alltoall', ranks: 64, messageMB: 64, interconnect: 'ib_ndr_400g', commBackend: 'nccl_sm_tax'
});
const roceA2a = CE.calcCollectiveComm({
  collective: 'alltoall', ranks: 64, messageMB: 64, interconnect: 'rocev2_400g_ecmp', commBackend: 'nccl_sm_tax'
});

// GAP-C2B-01: N > 8 A2A busBwGBs must strictly respect physical link ceiling (<= bwUnidirGBps * eta < bwUnidirGBps)
const a2aEtas = { deepepIbgda: 0.80, ucclEp: 0.78, ncclA2a: 0.65, rocev2Ecmp: 0.45 };
const a2aCeilingViolations = [];
const icIds = Object.keys(CE.INTERCONNECT_PRESETS);
for (const icId of icIds) {
  const ic = CE.INTERCONNECT_PRESETS[icId];
  for (const N of [9, 16, 32, 64, 72, 1024]) {
    const res = CE.calcCollectiveComm({
      collective: 'alltoall', ranks: N, messageMB: 64, interconnect: icId, commBackend: 'deepep_ibgda'
    });
    for (const [k, eta] of Object.entries(a2aEtas)) {
      const entry = res.alltoall[k];
      const cap = ic.bwUnidirGBps * eta;
      if (!(entry.busBwGBs > 0 && entry.busBwGBs <= ic.bwUnidirGBps && entry.busBwGBs <= cap + 1e-6)) {
        a2aCeilingViolations.push({ icId, N, k, busBwGBs: entry.busBwGBs, cap, linkBw: ic.bwUnidirGBps });
      }
    }
  }
}
const n16Ib = CE.calcCollectiveComm({
  collective: 'alltoall', ranks: 16, messageMB: 64, interconnect: 'ib_ndr_400g', commBackend: 'deepep_ibgda'
});

process.stdout.write(JSON.stringify({
  sameRef,
  ringBefore,
  ringAfter: r2.algorithms.ring.latencyUs,
  bwAfter: r2.interconnect.bwUnidirGBps,
  sharpAfter: r2.interconnect.supportsSharp,
  intraFInter: intra.alltoall.interNodeFraction,
  intraBws: [
    intra.alltoall.deepepIbgda, intra.alltoall.ucclEp,
    intra.alltoall.ncclA2a, intra.alltoall.rocev2Ecmp
  ].map((e) => ({ id: e.id, algBwGBs: e.algBwGBs, busBwGBs: e.busBwGBs })),
  v8eLatUs: {
    deepep: v8e.alltoall.deepepIbgda.latencyUs,
    uccl: v8e.alltoall.ucclEp.latencyUs,
    nccl: v8e.alltoall.ncclA2a.latencyUs,
    roce: v8e.alltoall.rocev2Ecmp.latencyUs,
  },
  ibCommMs: ibA2a.overlap.commMs,
  roceCommMs: roceA2a.overlap.commMs,
  roceExpectedMs: roceA2a.alltoall.rocev2Ecmp.latencyMs,
  icCount: icIds.length,
  a2aCeilingViolations,
  n16IbDeepEpBusBw: n16Ib.alltoall.deepepIbgda.busBwGBs,
}));
"""
    d = _node_eval_json(session.root_dir, script)
    assert not d["sameRef"], "GAP-M6B-01 regression: calcCollectiveComm leaked live INTERCONNECT_PRESETS singleton!"
    assert d["bwAfter"] == 50 and d["sharpAfter"] is True and d["ringAfter"] == d["ringBefore"], (
        f"GAP-M6B-01 regression: mutating res.interconnect corrupted future calls: {d}"
    )
    assert d["intraFInter"] == 0
    for entry in d["intraBws"]:
        assert entry["algBwGBs"] == 0 and entry["busBwGBs"] == 0, (
            f"GAP-M6B-04a regression: N<=8 intra-node A2A returned unphysical BW: {entry}"
        )
    assert d["icCount"] == 7, f"Expected all 7 interconnect presets, got {d['icCount']}"
    assert d["a2aCeilingViolations"] == [], (
        f"GAP-C2B-01 regression: A2A busBwGBs exceeded physical link ceiling: {d['a2aCeilingViolations'][:5]}"
    )
    assert_rel_close(d["n16IbDeepEpBusBw"], 39.83, rel_tol=0.002, label="N=16 IB NDR DeepEP BusBW")
    assert_rel_close(d["v8eLatUs"]["deepep"], 87.5, rel_tol=0.005, label="Vector 8E DeepEP")
    assert_rel_close(d["v8eLatUs"]["uccl"], 92.2, rel_tol=0.005, label="Vector 8E UCCL-EP")
    assert_rel_close(d["v8eLatUs"]["nccl"], 125.4, rel_tol=0.005, label="Vector 8E NCCL")
    assert_rel_close(d["v8eLatUs"]["roce"], 174.3, rel_tol=0.005, label="Vector 8E RoCEv2")
    assert d["roceCommMs"] > d["ibCommMs"] * 1.4, (
        f"GAP-M6B-04b regression: RoCEv2 ECMP A2A commMs ({d['roceCommMs']}) not penalized vs IB ({d['ibCommMs']})"
    )
    assert_rel_close(d["roceCommMs"], d["roceExpectedMs"], rel_tol=1e-6, label="RoCEv2 A2A overlap.commMs")

    # Live Chromium verification on #a5 (GAP-M6B-05 step="any" + GAP-M6B-04b UI RoCEv2 routing + GAP-C2B-01 N=16 BusBW)
    with session.isolated_page() as (page, tel):
        goto_llm(page, session.base_url, "a5")
        c8 = page.locator('[data-lab-widget="calc-8"]')
        c8.locator('[data-preset="moe_a2a"]').click()
        validity = c8.evaluate(
            """(card) => {
                const inp = card.querySelector('[data-control="messageMB"]');
                return {
                    val: inp.value,
                    step: inp.getAttribute('step'),
                    valid: inp.checkValidity(),
                    stepMismatch: inp.validity.stepMismatch,
                };
            }"""
        )
        assert validity == {"val": "3.84", "step": "any", "valid": True, "stepMismatch": False}, (
            f"GAP-M6B-05 regression: moe_a2a preset failed HTML5 validation: {validity}"
        )

        # GAP-C2B-01 live UI check: N=16, alltoall, ib_ndr_400g (50 GB/s), M=64 -> DeepEP BusBW 39.83 GB/s (never 74.67)
        c8.locator('[data-control="collective"]').select_option("alltoall")
        c8.locator('[data-control="ranks"]').select_option("16")
        c8.locator('[data-control="interconnect"]').select_option("ib_ndr_400g")
        c8.locator('[data-control="messageMB"]').fill("64")
        c8.locator('[data-control="commBackend"]').select_option("deepep_ibgda")
        n16_kpi = c8.locator('[data-metric="comm-ring"]').inner_text()
        n16_table = c8.locator('[data-slot="table"]').inner_text()
        assert "39.83 GB/s" in n16_kpi and "74.67" not in n16_kpi, (
            f"GAP-C2B-01 UI regression: N=16 IB NDR KPI showed unphysical BusBW: {n16_kpi!r}"
        )
        assert "39.83 GB/s" in n16_table and "74.67" not in n16_table, (
            f"GAP-C2B-01 UI regression: N=16 IB NDR table showed unphysical BusBW: {n16_table!r}"
        )

        # Toggle IB NDR vs RoCEv2 ECMP under alltoall + nccl_sm_tax -> KPI card must reflect RoCEv2 ECMP!
        c8.locator('[data-control="ranks"]').select_option("64")
        c8.locator('[data-control="commBackend"]').select_option("nccl_sm_tax")
        c8.locator('[data-control="interconnect"]').select_option("ib_ndr_400g")
        ib_kpi = c8.locator('[data-metric="comm-ring"]').inner_text()
        c8.locator('[data-control="interconnect"]').select_option("rocev2_400g_ecmp")
        roce_kpi = c8.locator('[data-metric="comm-ring"]').inner_text()
        assert "NCCL All-to-All" in ib_kpi and "1.75 ms" in ib_kpi, f"Unexpected IB A2A KPI: {ib_kpi!r}"
        assert "RoCEv2 ECMP" in roce_kpi and "2.51 ms" in roce_kpi and roce_kpi != ib_kpi, (
            f"GAP-M6B-04b UI regression: RoCEv2 ECMP KPI did not diverge from IB NDR: ib={ib_kpi!r}, roce={roce_kpi!r}"
        )
        assert_clean_page(tel, "T5_45:calc8-immutability-a2a-step")


def t5_46_calc9_preset_keyboard_focus_and_xgrammar_logspace_lift(session: TestSession) -> None:
    script = r"""
const path = require('path');
const CE = require(path.join(process.argv[1], 'llm', 'js', 'calc-engine.js'));

const v9a = CE.calcAgentReliabilityAndEval({
  stepSemanticAcc: 0.98, stepSyntaxErr: 0.008, constrainedDecoding: false, stepsPerTask: 15, trialsK: 5
});
const sweep = [];
for (let n = 36; n <= 42; n++) {
  const r = CE.calcAgentReliabilityAndEval({
    stepSemanticAcc: 0.98, stepSyntaxErr: 0.05, constrainedDecoding: false, stepsPerTask: n, trialsK: 10
  });
  sweep.push({ n, lift: r.reliability.xgrammarPassPowLift, uncon: r.reliability.unconstrained.passPowK });
}
const extreme = CE.calcAgentReliabilityAndEval({
  stepSemanticAcc: 0.98, stepSyntaxErr: 0.05, constrainedDecoding: false, stepsPerTask: 50, trialsK: 20
});
const zeroSyn = CE.calcAgentReliabilityAndEval({
  stepSemanticAcc: 0.98, stepSyntaxErr: 0.0, constrainedDecoding: false, stepsPerTask: 20, trialsK: 10
});
process.stdout.write(JSON.stringify({
  v9aLift: v9a.reliability.xgrammarPassPowLift,
  sweep,
  extremeLift: extreme.reliability.xgrammarPassPowLift,
  zeroSynLift: zeroSyn.reliability.xgrammarPassPowLift,
}));
"""
    d = _node_eval_json(session.root_dir, script)
    assert_rel_close(d["v9aLift"], 1.82652, rel_tol=1e-3, label="Vector 9A XGrammar lift")
    for idx in range(1, len(d["sweep"])):
        prev_pt = d["sweep"][idx - 1]
        cur_pt = d["sweep"][idx]
        assert cur_pt["lift"] > prev_pt["lift"], (
            f"GAP-M6B-03 regression: non-monotonic lift cliff at N={cur_pt['n']}: {prev_pt} -> {cur_pt}"
        )
    pt38 = next(x for x in d["sweep"] if x["n"] == 38)
    pt39 = next(x for x in d["sweep"] if x["n"] == 39)
    assert_rel_close(pt38["lift"], 2.9176e8, rel_tol=0.005, label="N=38 log-space lift")
    assert_rel_close(pt39["lift"], 4.8730e8, rel_tol=0.005, label="N=39 log-space lift")
    assert d["extremeLift"] == 1e12 and math.isfinite(d["extremeLift"]), f"Extreme lift cap broken: {d['extremeLift']}"
    assert d["zeroSynLift"] == 1.0, f"Zero syntax error lift must be 1.0: {d['zeroSynLift']}"

    # Live Chromium verification on #c6: all 5 presets retain keyboard focus + compact lift formatting + warning isolation
    with session.isolated_page(viewport={"width": 1280, "height": 800}) as (page, tel):
        goto_llm(page, session.base_url, "c6")
        c9 = page.locator('[data-lab-widget="calc-9"]')

        # Sub-Tab 9A presets retain focus on Enter & Space (GAP-M6B-02) + dynamic caption (GAP-C2B-03)
        for pid, key in (("rel_tau", "Enter"), ("rel_xgrammar", "Space")):
            btn = c9.locator(f'[data-preset="{pid}"]')
            btn.focus()
            page.keyboard.press(key)
            active = page.evaluate(
                "() => ({ tag: document.activeElement?.tagName || '', preset: document.activeElement?.getAttribute('data-preset') || '' })"
            )
            assert active == {"tag": "BUTTON", "preset": pid}, (
                f"GAP-M6B-02 regression: Calc 9 preset {pid!r} dropped focus on {key}: {active}"
            )
            if pid == "rel_tau":
                tau_caption = c9.locator(".diagram-caption").inner_text()
                assert "0.00%" in tau_caption and "1 步×5 试" in tau_caption and "1.00×" in tau_caption, (
                    f"GAP-C2B-03 regression: rel_tau caption omitted live 0.00% / 1 步×5 试: {tau_caption!r}"
                )
                assert "0.8%" not in tau_caption and "15 步×5 试" not in tau_caption, (
                    f"GAP-C2B-03 regression: rel_tau caption kept hardcoded 0.8% / 15 步×5 试: {tau_caption!r}"
                )

        # XGrammar checkbox Space keeps focus & disables stepSyntaxErr
        chk = c9.locator('[data-control="constrainedDecoding"]')
        chk.focus()
        page.keyboard.press("Space")
        chk_state = c9.evaluate(
            """(card) => ({
                activeCtrl: document.activeElement?.getAttribute('data-control') || '',
                checked: card.querySelector('[data-control="constrainedDecoding"]').checked,
                synDisabled: card.querySelector('[data-control="stepSyntaxErr"]').disabled,
            })"""
        )
        assert chk_state == {"activeCtrl": "constrainedDecoding", "checked": True, "synDisabled": True}, chk_state

        # Extreme lift UI formatting (>10¹²×, never 1.00×) + live caption + 375px zero overflow
        c9.evaluate(
            """(card) => {
                const setVal = (ctrl, val) => {
                    const el = card.querySelector(`[data-control="${ctrl}"]`);
                    el.disabled = false;
                    el.value = String(val);
                    el.dispatchEvent(new Event('input', { bubbles: true }));
                };
                setVal('stepsPerTask', 50);
                setVal('trialsK', 20);
                setVal('stepSyntaxErr', 0.05);
            }"""
        )
        passpow_txt = c9.locator('[data-metric="rel-passpow"]').inner_text()
        assert ">10¹²×" in passpow_txt and "1.00×" not in passpow_txt, (
            f"GAP-M6B-03 UI regression: extreme lift rendered improperly: {passpow_txt!r}"
        )
        ext_caption = c9.locator(".diagram-caption").inner_text()
        assert "5.00%" in ext_caption and "50 步×20 试" in ext_caption and ">10¹²×" in ext_caption, (
            f"GAP-C2B-03 regression: extreme caption did not reflect live 5.00% / 50 步×20 试: {ext_caption!r}"
        )
        assert "0.8%" not in ext_caption and "15 步×5 试" not in ext_caption, (
            f"GAP-C2B-03 regression: extreme caption kept hardcoded 0.8% / 15 步×5 试: {ext_caption!r}"
        )
        page.set_viewport_size({"width": 375, "height": 812})
        check_no_horizontal_overflow(page, "T5_46:calc9-extreme-375px")
        page.set_viewport_size({"width": 1280, "height": 800})

        # Sub-Tab 9B presets retain focus on Enter/Space + warning isolation 9B -> 9A -> 9B
        c9.locator('[data-subtab="judge"]').click()
        for pid, key in (("judge_singularity", "Enter"), ("judge_imbalanced", "Space"), ("judge_normal", "Enter")):
            btn = c9.locator(f'[data-preset="{pid}"]')
            btn.focus()
            page.keyboard.press(key)
            active = page.evaluate(
                "() => ({ tag: document.activeElement?.tagName || '', preset: document.activeElement?.getAttribute('data-preset') || '' })"
            )
            assert active == {"tag": "BUTTON", "preset": pid}, (
                f"GAP-M6B-02 regression: Calc 9 judge preset {pid!r} dropped focus on {key}: {active}"
            )

        c9.locator('[data-preset="judge_singularity"]').click()
        warn_9b = c9.locator('[data-slot="warnings"]').inner_text()
        assert "奇点" in warn_9b and "pass^" not in warn_9b, f"9B warning leak: {warn_9b!r}"
        c9.locator('[data-subtab="reliability"]').click()
        warn_9a = c9.locator('[data-slot="warnings"]').inner_text()
        assert "奇点" not in warn_9a, f"9B warning leaked into 9A: {warn_9a!r}"
        c9.locator('[data-subtab="judge"]').click()
        assert "奇点" in c9.locator('[data-slot="warnings"]').inner_text()
        assert_clean_page(tel, "T5_46:calc9-focus-lift-isolation")


def t5_47_calc3_swa_hybrid_prefix_reload_and_calc7_hopper_fp4_warning(session: TestSession) -> None:
    script = r"""
const path = require('path');
const CE = require(path.join(process.argv[1], 'llm', 'js', 'calc-engine.js'));

// GAP-M6B-06: Calc 3 prefixReloadMs includes SWA local KV & hybrid recurrent state
function checkPrefix(model) {
  const pd = CE.calcPDDisaggregation({
    model, gpu: 'h100_sxm', promptLen: 4096, prefixOffloadTier: 'host_dram_pcie5', prefixHitRate: 0.80
  });
  const cachedTok = Math.round(4096 * 0.80);
  const fullAtCached = CE.calcRooflineAndMemory({
    model, gpu: 'h100_sxm', seqLen: cachedTok, batchSize: 1, weightPrecision: 'bf16', kvPrecision: 'bf16'
  });
  const tokenOnlyMs = (cachedTok * fullAtCached.kv.bytesPerToken / (50 * 1e9)) * 1000;
  const exactExpectedMs = (fullAtCached.kv.perSeqBytes / (50 * 1e9)) * 1000;
  return {
    model,
    reportedMs: pd.baseLatencies.prefixReloadMs,
    tokenOnlyMs,
    exactExpectedMs,
    stateBytes: fullAtCached.kv.stateBytesPerSeq,
  };
}

// GAP-M6B-07: Calc 7 Hopper FP4 warning
const c7H100Fp4 = CE.calcSpeculativeDecoding({ gpu: 'h100_sxm', weightPrecision: 'nvfp4' });
const c7H200Fp4 = CE.calcSpeculativeDecoding({ gpu: 'h200_sxm', weightPrecision: 'nvfp4' });
const c7Gb200Fp4 = CE.calcSpeculativeDecoding({ gpu: 'gb200_gpu', weightPrecision: 'nvfp4' });

// Calc 7 MoE W-curve breakEvenBatch invariance across batchSize
const moeBe = [1, 2, 8, 32, 128, 512, 2048].map((b) =>
  CE.calcSpeculativeDecoding({
    gpu: 'h100_sxm', model: 'deepseek_v3', weightPrecision: 'fp8', kvPrecision: 'fp8',
    numGpus: 8, batchSize: b, seqLen: 512, gamma: 4, alpha: 0.75, draftCostRatio: 0.04,
  }).breakEvenBatch
);

process.stdout.write(JSON.stringify({
  gemma3: checkPrefix('gemma3_27b'),
  kimi: checkPrefix('kimi_linear_48b'),
  qwen3: checkPrefix('qwen3_next_80b'),
  llama3: checkPrefix('llama3_70b'),
  dsv3: checkPrefix('deepseek_v3'),
  h100: { prec: c7H100Fp4.inputs.effectiveComputePrec, warns: c7H100Fp4.warnings },
  h200: { prec: c7H200Fp4.inputs.effectiveComputePrec, warns: c7H200Fp4.warnings },
  gb200: { prec: c7Gb200Fp4.inputs.effectiveComputePrec, warns: c7Gb200Fp4.warnings },
  moeBe,
}));
"""
    d = _node_eval_json(session.root_dir, script)
    for key in ("gemma3", "kimi", "qwen3"):
        item = d[key]
        assert item["reportedMs"] > item["tokenOnlyMs"] * 1.25, (
            f"GAP-M6B-06 regression ({key}): prefixReloadMs omitted SWA/state bytes: {item}"
        )
        assert_rel_close(item["reportedMs"], item["exactExpectedMs"], rel_tol=1e-4, label=f"Calc 3 {key} prefixReloadMs")
    for key in ("llama3", "dsv3"):
        item = d[key]
        assert_rel_close(item["reportedMs"], item["tokenOnlyMs"], rel_tol=1e-6, label=f"Calc 3 {key} baseline unchanged")

    for gpu_key in ("h100", "h200"):
        assert d[gpu_key]["prec"] == "bf16", d[gpu_key]
        fp4_warns = [w for w in d[gpu_key]["warns"] if w.get("code") == "fp4_unsupported" and w.get("severity") == "warn"]
        assert len(fp4_warns) == 1, f"GAP-M6B-07 regression ({gpu_key}): missing fp4_unsupported warn: {d[gpu_key]}"
    assert d["gb200"]["prec"] == "fp4" and not any(w.get("code") == "fp4_unsupported" for w in d["gb200"]["warns"]), d["gb200"]
    assert len(set(d["moeBe"])) == 1, f"Calc 7 MoE breakEvenBatch depends on batchSize: {d['moeBe']}"

    # Live Chromium verification on #a4
    with session.isolated_page() as (page, tel):
        goto_llm(page, session.base_url, "a4")
        c7 = page.locator('[data-lab-widget="calc-7"]')
        c7.locator('[data-control="weightPrecision"]').select_option("nvfp4")
        tag_h100 = c7.locator('[data-out="regime-tag"]').inner_text()
        warn_h100 = c7.locator('[data-slot="warnings"]').inner_text()
        assert "BF16" in tag_h100, f"GAP-M6B-07 UI regression: regime-tag omitted BF16 fallback: {tag_h100!r}"
        assert "FP4" in warn_h100 and "BF16" in warn_h100, (
            f"GAP-M6B-07 UI regression: Hopper NVFP4 showed empty/wrong warnings: {warn_h100!r}"
        )

        c7.locator('[data-control="gpu"]').select_option("gb200_gpu")
        tag_gb200 = c7.locator('[data-out="regime-tag"]').inner_text()
        warn_gb200 = c7.locator('[data-slot="warnings"]').inner_text()
        assert "FP4" in tag_gb200 and "BF16" not in tag_gb200, f"Unexpected GB200 FP4 regime-tag: {tag_gb200!r}"
        assert "不支持原生 FP4" not in warn_gb200, f"GB200 FP4 must not show Hopper fallback warning: {warn_gb200!r}"
        assert_clean_page(tel, "T5_47:calc3-prefix-calc7-fp4")


def t5_48_calc_engine_all9_hostile_proxy_and_subnormal_fuzzing(session: TestSession) -> None:
    script = r"""
const path = require('path');
const CE = require(path.join(process.argv[1], 'llm', 'js', 'calc-engine.js'));

const snapBefore = JSON.stringify({
  GPU_PRESETS: CE.GPU_PRESETS,
  MODEL_PRESETS: CE.MODEL_PRESETS,
  INTERCONNECT_PRESETS: CE.INTERCONNECT_PRESETS,
});

const calcs = [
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

const nullProtoObj = Object.create(null);
nullProtoObj.gpu = '__proto__';
nullProtoObj.model = 'constructor';
nullProtoObj.interconnect = 'toString';
nullProtoObj.batchSize = Number.MIN_VALUE;
nullProtoObj.ranks = Number.MAX_VALUE;
nullProtoObj.stepsPerTask = -0;

const throwingProxy = new Proxy({}, {
  get() { throw new Error('hostile proxy get'); },
  has() { throw new Error('hostile proxy has'); },
  ownKeys() { throw new Error('hostile proxy keys'); },
});

const throwingGetters = {};
for (const k of ['gpu', 'model', 'interconnect', 'rollouts', 'batchSize', 'ranks', 'tp', 'stepSyntaxErr', 'messageMB']) {
  Object.defineProperty(throwingGetters, k, {
    enumerable: true,
    get() { throw new Error('hostile getter ' + k); },
  });
}

const extremeCustomObj = {
  gpu: { id: 'x', name: 'x', hbmGB: Number.MIN_VALUE, hbmBwTBps: -Infinity, bf16DenseTflops: NaN, fp8DenseTflops: Number.MAX_VALUE, supportsFp4: true, fp4DenseTflops: -0 },
  model: { id: 'm', name: 'm', totalParams: NaN, activeParams: Infinity, layers: -0, hiddenDim: Number.MIN_VALUE, attentionType: '__proto__' },
  interconnect: { id: 'ic', name: 'ic', bwUnidirGBps: Number.MIN_VALUE, alphaUs: NaN, sharpAlphaUs: Infinity, maxDomain: -0, supportsSharp: 'yes', ecmpPenalty: -Infinity },
  numGpus: Number.MIN_VALUE,
  batchSize: Number.MAX_VALUE,
  seqLen: Infinity,
  promptLen: -Infinity,
  ranks: Number.MIN_VALUE,
  messageMB: Number.MAX_VALUE,
  computeWindowMs: -0,
  stepSemanticAcc: NaN,
  stepSyntaxErr: Infinity,
  stepsPerTask: Number.MAX_VALUE,
  trialsK: Number.MIN_VALUE,
  tp: -Infinity,
  fp: NaN,
  fn: Number.MAX_VALUE,
  tn: -0,
  turns: Number.MAX_VALUE,
  mutateEvery: -0,
  gamma: Number.MAX_VALUE,
  alpha: NaN,
  draftCostRatio: Number.MIN_VALUE,
  rollouts: [throwingProxy, null, { reward: NaN, length: -0, baseRatio: Infinity, outlierCount: Number.MAX_VALUE, outlierRatio: Number.MIN_VALUE }],
};

const hostileInputs = [
  undefined, null, {}, 0, -0, '', 'x'.repeat(20000), true, false, [],
  NaN, Infinity, -Infinity, Number.MIN_VALUE, Number.MAX_VALUE,
  { gpu: '__proto__', model: 'constructor', interconnect: 'valueOf', weightPrecision: 'toString', kvPrecision: null },
  { numGpus: NaN, batchSize: -Infinity, seqLen: Infinity, ranks: -0, messageMB: NaN, tp: -5, fp: 'abc', fn: null, tn: Infinity },
  { numGpus: Number.MIN_VALUE, batchSize: Number.MIN_VALUE, seqLen: Number.MIN_VALUE, ranks: Number.MIN_VALUE, messageMB: Number.MIN_VALUE, stepSemanticAcc: Number.MIN_VALUE, stepSyntaxErr: Number.MIN_VALUE, draftCostRatio: Number.MIN_VALUE },
  { numGpus: Number.MAX_VALUE, batchSize: Number.MAX_VALUE, seqLen: Number.MAX_VALUE, ranks: Number.MAX_VALUE, messageMB: Number.MAX_VALUE, turns: Number.MAX_VALUE, stepsPerTask: Number.MAX_VALUE, trialsK: Number.MAX_VALUE },
  nullProtoObj,
  throwingProxy,
  throwingGetters,
  extremeCustomObj,
];

function findBadNumber(val, pathStr, seen) {
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return `${pathStr}=${String(val)}`;
    return null;
  }
  if (!val || typeof val !== 'object') return null;
  if (seen.has(val)) return null;
  seen.add(val);
  for (const k of Object.keys(val)) {
    const hit = findBadNumber(val[k], `${pathStr}.${k}`, seen);
    if (hit) return hit;
  }
  return null;
}

const failures = [];
let totalCalls = 0;
for (const fnName of calcs) {
  const fn = CE[fnName];
  if (typeof fn !== 'function') {
    failures.push({ fnName, error: 'missing export' });
    continue;
  }
  for (let i = 0; i < hostileInputs.length; i++) {
    totalCalls += 1;
    try {
      const out = fn(hostileInputs[i]);
      const bad = findBadNumber(out, fnName, new Set());
      if (bad) failures.push({ fnName, inputIdx: i, bad });
    } catch (err) {
      failures.push({ fnName, inputIdx: i, error: String(err && err.message || err) });
    }
  }
}

const snapAfter = JSON.stringify({
  GPU_PRESETS: CE.GPU_PRESETS,
  MODEL_PRESETS: CE.MODEL_PRESETS,
  INTERCONNECT_PRESETS: CE.INTERCONNECT_PRESETS,
});

const protoPolluted = ({}.polluted !== undefined)
  || Object.keys(Object.prototype).length > 0;

process.stdout.write(JSON.stringify({
  totalCalls,
  failures,
  presetsMutated: snapBefore !== snapAfter,
  protoPolluted,
}));
"""
    d = _node_eval_json(session.root_dir, script)
    assert d["totalCalls"] >= 13 * 20, f"Unexpectedly few fuzz calls: {d['totalCalls']}"
    assert d["failures"] == [], f"CalcEngine hostile fuzz failures: {d['failures'][:8]}"
    assert not d["presetsMutated"], "Hostile fuzzing mutated CalcEngine preset singletons!"
    assert not d["protoPolluted"], "Hostile fuzzing polluted Object.prototype!"


def t5_49_v2_labs_autoplay_timer_cleanup_listener_leak_and_a4_dual_lab_isolation(session: TestSession) -> None:
    instrument_js = """
        window.__t5_liveIntervals = new Set();
        window.__t5_postUnmountTicks = 0;
        window.__t5_trackPostTicks = false;
        const origSetInt = window.setInterval.bind(window);
        const origClrInt = window.clearInterval.bind(window);
        window.setInterval = function (fn, ms, ...args) {
            const id = origSetInt(function (...cbArgs) {
                if (window.__t5_trackPostTicks) window.__t5_postUnmountTicks += 1;
                return typeof fn === 'function' ? fn.apply(this, cbArgs) : undefined;
            }, ms, ...args);
            window.__t5_liveIntervals.add(id);
            return id;
        };
        window.clearInterval = function (id) {
            window.__t5_liveIntervals.delete(id);
            return origClrInt(id);
        };

        window.__t5_netListeners = 0;
        for (const target of [window, document]) {
            const origAdd = target.addEventListener.bind(target);
            const origRem = target.removeEventListener.bind(target);
            target.addEventListener = function (type, listener, opts) {
                if (listener) window.__t5_netListeners += 1;
                return origAdd(type, listener, opts);
            };
            target.removeEventListener = function (type, listener, opts) {
                if (listener) window.__t5_netListeners -= 1;
                return origRem(type, listener, opts);
            };
        }
    """
    with session.isolated_page(init_script=instrument_js, reduced_motion="reduce") as (page, tel):
        # 1. ReAct AutoPlay setInterval teardown on #c1 -> #a1
        goto_llm(page, session.base_url, "c1")
        page.locator('[data-lab-widget="react-stepper"] [data-nav="play"]').click()
        assert page.evaluate("() => window.__t5_liveIntervals.size") >= 1, "AutoPlay did not start interval on #c1"
        goto_llm(page, session.base_url, "a1")
        assert page.evaluate("() => window.__t5_liveIntervals.size") == 0, (
            "ReAct AutoPlay leaked active setInterval after leaving #c1 -> #a1!"
        )
        page.evaluate("() => { window.__t5_postUnmountTicks = 0; window.__t5_trackPostTicks = true; }")
        page.wait_for_timeout(300)
        assert page.evaluate("() => window.__t5_postUnmountTicks") == 0, "Post-unmount timer ticks after #c1 -> #a1!"
        page.evaluate("() => { window.__t5_trackPostTicks = false; }")

        # 2. ReAct AutoPlay setInterval teardown on #labs/react-stepper -> #labs/calc-7
        goto_llm(page, session.base_url, "labs/react-stepper", expected_chapter="labs")
        page.locator('[data-lab-widget="react-stepper"] [data-nav="play"]').click()
        assert page.evaluate("() => window.__t5_liveIntervals.size") >= 1
        page.locator("#hub-tab-calc-7").click()
        page.wait_for_selector('[data-lab-widget="calc-7"]', timeout=3000)
        assert page.evaluate("() => window.__t5_liveIntervals.size") == 0, (
            "ReAct AutoPlay leaked setInterval after #labs/react-stepper -> #labs/calc-7!"
        )
        page.evaluate("() => { window.__t5_postUnmountTicks = 0; window.__t5_trackPostTicks = true; }")
        page.wait_for_timeout(300)
        assert page.evaluate("() => window.__t5_postUnmountTicks") == 0
        page.evaluate("() => { window.__t5_trackPostTicks = false; }")

        # 3. 10-tab rapid remount x2 cycles -> zero net window/document listener leaks
        page.locator("#hub-tab-calc-1").click()
        page.wait_for_selector('[data-lab-widget="calc-1"]', timeout=3000)
        base_listeners = page.evaluate("() => window.__t5_netListeners")
        for _cycle in range(2):
            for lab_id in REQUIRED_LAB_IDS:
                page.locator(f"#hub-tab-{lab_id}").click()
                page.wait_for_selector(f'[data-lab-widget="{lab_id}"]', timeout=3000)
        page.locator("#hub-tab-calc-1").click()
        page.wait_for_selector('[data-lab-widget="calc-1"]', timeout=3000)
        end_listeners = page.evaluate("() => window.__t5_netListeners")
        assert end_listeners == base_listeners, (
            f"10-tab rapid remount leaked window/document listeners: before={base_listeners}, after={end_listeners}"
        )
        assert page.evaluate("() => window.__t5_liveIntervals.size") == 0

        # 4. #a4 dual-lab (calc-3 + calc-7) zero duplicate IDs & zero cross-lab DOM mutations
        goto_llm(page, session.base_url, "a4")
        assert page.locator('[data-lab-widget="calc-3"]').count() == 1
        assert page.locator('[data-lab-widget="calc-7"]').count() == 1
        dups = page.evaluate(
            """() => {
                const seen = new Set();
                const d = [];
                for (const el of document.querySelectorAll('[id]')) {
                    if (seen.has(el.id)) d.push(el.id);
                    seen.add(el.id);
                }
                return d;
            }"""
        )
        assert dups == [], f"#a4 dual-lab page has duplicate DOM IDs: {dups}"

        page.evaluate(
            """() => {
                window.__t5_m3 = 0;
                window.__t5_m7 = 0;
                const c3 = document.querySelector('[data-lab-widget="calc-3"]');
                const c7 = document.querySelector('[data-lab-widget="calc-7"]');
                window.__t5_o3 = new MutationObserver((rs) => { window.__t5_m3 += rs.length; });
                window.__t5_o7 = new MutationObserver((rs) => { window.__t5_m7 += rs.length; });
                window.__t5_o3.observe(c3, { childList: true, subtree: true, characterData: true, attributes: true });
                window.__t5_o7.observe(c7, { childList: true, subtree: true, characterData: true, attributes: true });
            }"""
        )
        page.locator('[data-lab-widget="calc-3"] [data-preset="dsv3_xdr"]').click()
        m_after_c3 = page.evaluate("() => ({ m3: window.__t5_m3, m7: window.__t5_m7 })")
        assert m_after_c3["m3"] > 0 and m_after_c3["m7"] == 0, (
            f"Calc 3 mutation bled into Calc 7 on #a4: {m_after_c3}"
        )

        page.evaluate("() => { window.__t5_m3 = 0; window.__t5_m7 = 0; }")
        page.locator('[data-lab-widget="calc-7"] [data-preset="magicdec"]').click()
        m_after_c7 = page.evaluate("() => ({ m3: window.__t5_m3, m7: window.__t5_m7 })")
        assert m_after_c7["m7"] > 0 and m_after_c7["m3"] == 0, (
            f"Calc 7 mutation bled into Calc 3 on #a4: {m_after_c7}"
        )
        page.evaluate("() => { window.__t5_o3?.disconnect(); window.__t5_o7?.disconnect(); }")
        assert_clean_page(tel, "T5_49:autoplay-leaks-a4-dual-lab")


def t5_50_all_10_labs_html5_input_validity_presets_and_calc1_flashmla_badge(session: TestSession) -> None:
    check_inputs_js = """(card) => {
        const bad = [];
        const inputs = card.querySelectorAll('input[type="number"], input[type="range"]');
        for (const inp of inputs) {
            const ok = inp.checkValidity();
            if (!ok || inp.validity.stepMismatch || inp.validity.rangeOverflow || inp.validity.rangeUnderflow) {
                bad.push({
                    id: inp.id || '',
                    ctrl: inp.getAttribute('data-control') || inp.getAttribute('data-rollout-len') || '',
                    type: inp.type,
                    value: inp.value,
                    min: inp.min,
                    max: inp.max,
                    step: inp.step,
                    valid: ok,
                    stepMismatch: inp.validity.stepMismatch,
                    rangeOverflow: inp.validity.rangeOverflow,
                    rangeUnderflow: inp.validity.rangeUnderflow,
                    msg: inp.validationMessage,
                });
            }
        }
        return { count: inputs.length, bad };
    }"""

    with session.isolated_page(viewport={"width": 1280, "height": 800}, reduced_motion="reduce") as (page, tel):
        goto_llm(page, session.base_url, "labs")
        total_sweeps = 0
        total_inputs_checked = 0

        for lab_id in REQUIRED_LAB_IDS:
            page.locator(f"#hub-tab-{lab_id}").click()
            card = page.locator(f'[data-lab-widget="{lab_id}"]')
            card.wait_for(state="visible", timeout=3000)

            def sweep_current_view(tag: str) -> None:
                nonlocal total_sweeps, total_inputs_checked
                res = card.evaluate(check_inputs_js)
                total_sweeps += 1
                total_inputs_checked += res["count"]
                assert res["bad"] == [], f"GAP-C2B-02 HTML5 validity failure in {lab_id} ({tag}): {res['bad']}"
                presets = card.locator("[data-preset]")
                p_count = presets.count()
                for pi in range(p_count):
                    btn = presets.nth(pi)
                    pid = btn.get_attribute("data-preset") or f"idx-{pi}"
                    btn.click()
                    pres = card.evaluate(check_inputs_js)
                    total_sweeps += 1
                    total_inputs_checked += pres["count"]
                    assert pres["bad"] == [], (
                        f"GAP-C2B-02 HTML5 validity failure in {lab_id} ({tag}/preset={pid}): {pres['bad']}"
                    )

            subtabs = card.locator("[data-subtab], [data-submode]")
            if subtabs.count() > 0:
                for si in range(subtabs.count()):
                    st_btn = subtabs.nth(si)
                    st_name = st_btn.get_attribute("data-subtab") or st_btn.get_attribute("data-submode") or f"sub-{si}"
                    st_btn.click()
                    sweep_current_view(f"sub={st_name}")
            else:
                sweep_current_view("initial")

        assert total_sweeps >= 40 and total_inputs_checked >= 150, (
            f"Unexpectedly small lab validity sweep: sweeps={total_sweeps}, inputs={total_inputs_checked}"
        )

        # Calc 5 rollout len ArrowUp increments 200 -> 201 cleanly (step="1", valid)
        page.locator("#hub-tab-calc-5").click()
        c5 = page.locator('[data-lab-widget="calc-5"]')
        c5.wait_for(state="visible", timeout=3000)
        c5.locator('[data-preset="mixed"]').click()
        len0 = c5.locator('[data-rollout-len="0"]')
        assert len0.input_value() == "200"
        len0.focus()
        page.keyboard.press("ArrowUp")
        c5_check = c5.evaluate(
            """(card) => {
                const inp = card.querySelector('[data-rollout-len="0"]');
                return {
                    val: inp.value,
                    step: inp.getAttribute('step'),
                    valid: inp.checkValidity(),
                    stepMismatch: inp.validity.stepMismatch,
                };
            }"""
        )
        assert c5_check == {"val": "201", "step": "1", "valid": True, "stepMismatch": False}, (
            f"GAP-C2B-02 regression: Calc 5 rollout len ArrowUp failed: {c5_check}"
        )

        # Calc 6 accepts two-decimal API prices priceIn="1.25", priceCache="0.07" and high priceIn="60" validly
        page.locator("#hub-tab-calc-6").click()
        c6 = page.locator('[data-lab-widget="calc-6"]')
        c6.wait_for(state="visible", timeout=3000)
        c6.locator('[data-control="priceIn"]').fill("1.25")
        c6.locator('[data-control="priceCache"]').fill("0.07")
        c6_check = c6.evaluate(
            """(card) => {
                const pin = card.querySelector('[data-control="priceIn"]');
                const pc = card.querySelector('[data-control="priceCache"]');
                return {
                    pinValid: pin.checkValidity(),
                    pinStepMismatch: pin.validity.stepMismatch,
                    pcValid: pc.checkValidity(),
                    pcStepMismatch: pc.validity.stepMismatch,
                };
            }"""
        )
        assert c6_check == {
            "pinValid": True, "pinStepMismatch": False,
            "pcValid": True, "pcStepMismatch": False,
        }, f"GAP-C2B-02 regression: Calc 6 two-decimal prices failed validation: {c6_check}"
        c6.locator('[data-control="priceIn"]').fill("60")
        assert c6.evaluate(
            """(card) => {
                const pin = card.querySelector('[data-control="priceIn"]');
                return pin.checkValidity() && !pin.validity.rangeOverflow;
            }"""
        ), "GAP-C2B-02 regression: Calc 6 priceIn=60 triggered rangeOverflow"

        # Companion Polish B: Calc 1 KV mode with attentionOverride="flashmla_fp8" prints FP8 (not BF16)
        page.locator("#hub-tab-calc-1").click()
        c1 = page.locator('[data-lab-widget="calc-1"]')
        c1.wait_for(state="visible", timeout=3000)
        c1.locator('[data-submode="kv"]').click()
        c1.locator('[data-control="model"]').select_option("deepseek_v3")
        c1.locator('[data-control="kvPrecision"]').select_option("bf16")
        c1.locator('[data-control="attentionOverride"]').select_option("flashmla_fp8")
        kv_kpi = c1.locator('[data-metric="kv-per-tok"]').inner_text()
        assert "FP8" in kv_kpi and "BF16" not in kv_kpi, (
            f"Calc 1 FlashMLA FP8 KPI badge lied about precision: {kv_kpi!r}"
        )
        assert_clean_page(tel, "T5_50:all-10-labs-validity-and-calc1-badge")


def t5_51_calc1_svg_clearance_calc8_crossover_and_lab_code_search(session: TestSession) -> None:
    """Cycle 3 G2 fixes: GAP-G2-01 Calc 1 KV SVG bbox clearance, GAP-G2-02 Calc 8 crossover regimes, GAP-G2-03 LAB 1-10 search."""
    # 1. GAP-G2-01: Calc 1 KV Cache SVG left label < bar - 2px AND bar < right label - 2px across 4 worst-case combos
    with session.isolated_page(viewport={"width": 1280, "height": 800}, reduced_motion="reduce") as (page, tel):
        goto_llm(page, session.base_url, "labs/calc-1", expected_chapter="labs")
        c1 = page.locator('[data-lab-widget="calc-1"]')
        c1.wait_for(state="visible", timeout=3000)
        c1.locator('[data-submode="kv"]').click()
        c1.locator('[data-metric="bmax"]').wait_for(state="visible", timeout=3000)

        combos = [
            ("kimi_linear_48b", "int4_g64", "model", "Kimi 3:1 KDA+MLA (INT4-g64)"),
            ("kimi_linear_48b", "nvfp4", "model", "Kimi 3:1 KDA+MLA (NVFP4)"),
            ("gemma3_27b", "int4_g64", "model", "Gemma 5:1 SWA (INT4-g64)"),
            ("llama3_70b", "int4_g64", "hybrid_kda_mla", "Kimi 3:1 KDA+MLA (INT4-g64)"),
        ]
        for model_id, kv_prec, attn_ov, expected_label in combos:
            c1.locator('[data-control="model"]').select_option(model_id)
            c1.locator('[data-control="kvPrecision"]').select_option(kv_prec)
            c1.locator('[data-control="attentionOverride"]').select_option(attn_ov)
            page.wait_for_function(
                """(lbl) => {
                    const svg = document.querySelector('[data-lab-widget="calc-1"] [data-slot="viz"] svg.tech-diagram');
                    return !!svg && svg.textContent.includes(lbl);
                }""",
                arg=expected_label,
                timeout=3000,
            )
            audit = c1.evaluate(
                """(card) => {
                    const svg = card.querySelector('[data-slot="viz"] svg.tech-diagram');
                    if (!svg) return null;
                    const rects = Array.from(svg.querySelectorAll('rect')).filter((r) => {
                        const h = parseFloat(r.getAttribute('height') || '0');
                        const y = parseFloat(r.getAttribute('y') || '0');
                        return Math.abs(h - 16) < 0.5 && y >= 130;
                    });
                    const texts = Array.from(svg.querySelectorAll('text'));
                    const rows = rects.map((bar) => {
                        const ry = parseFloat(bar.getAttribute('y') || '0');
                        const leftT = texts.find((t) =>
                            Math.abs(parseFloat(t.getAttribute('x') || '-1') - 16) < 0.5
                            && Math.abs(parseFloat(t.getAttribute('y') || '-1') - (ry + 13)) < 0.5
                        );
                        const rightT = texts.find((t) =>
                            Math.abs(parseFloat(t.getAttribute('x') || '-1') - 664) < 0.5
                            && Math.abs(parseFloat(t.getAttribute('y') || '-1') - (ry + 13)) < 0.5
                        );
                        const bRect = bar.getBoundingClientRect();
                        const lRect = leftT ? leftT.getBoundingClientRect() : null;
                        const rRect = rightT ? rightT.getBoundingClientRect() : null;
                        return {
                            leftText: leftT ? leftT.textContent.trim() : '',
                            rightText: rightT ? rightT.textContent.trim() : '',
                            leftGapPx: lRect ? +(bRect.left - lRect.right).toFixed(2) : null,
                            rightGapPx: rRect ? +(rRect.left - bRect.right).toFixed(2) : null,
                        };
                    });
                    return { rowCount: rows.length, rows };
                }"""
            )
            assert audit is not None and audit["rowCount"] >= 6, (
                f"GAP-G2-01 unexpected Calc 1 KV bar row count for {(model_id, kv_prec, attn_ov)}: {audit}"
            )
            for row in audit["rows"]:
                assert row["leftGapPx"] is not None and row["leftGapPx"] > 2.0, (
                    f"GAP-G2-01 left label collided with bar on {(model_id, kv_prec, attn_ov)}: {row}"
                )
                assert row["rightGapPx"] is not None and row["rightGapPx"] > 2.0, (
                    f"GAP-G2-01 bar collided with right label on {(model_id, kv_prec, attn_ov)}: {row}"
                )
        assert_clean_page(tel, "T5_51:calc1-kv-svg-clearance")

    # 2. GAP-G2-02: Calc 8 Ring-Tree crossover KPI card regimes (N=1, N=2 M=0, N=2 M=64, alltoall, reduction small vs large)
    with session.isolated_page(viewport={"width": 1280, "height": 800}, reduced_motion="reduce") as (page, tel):
        goto_llm(page, session.base_url, "labs/calc-8", expected_chapter="labs")
        c8 = page.locator('[data-lab-widget="calc-8"]')
        c8.wait_for(state="visible", timeout=3000)

        def read_crossover_card() -> str:
            return c8.locator('[data-metric="comm-crossover"]').inner_text()

        # 2a. N=1: single GPU -> '—', contains '单卡', never 'Ring 更优' or 'Tree 更快'
        c8.locator('[data-control="collective"]').select_option("allreduce")
        c8.locator('[data-control="ranks"]').select_option("1")
        page.wait_for_function(
            """() => document.querySelector('[data-lab-widget="calc-8"] [data-metric="comm-crossover"]')?.textContent.includes('单卡')""",
            timeout=3000,
        )
        txt_n1 = read_crossover_card()
        assert "—" in txt_n1 and "单卡" in txt_n1 and "Ring 更优" not in txt_n1 and "Tree 更快" not in txt_n1, (
            f"GAP-G2-02 N=1 crossover card invalid: {txt_n1!r}"
        )

        # 2b. N=2, M=0: '—', contains 'Ring = Tree', never 'Ring 更优'
        c8.locator('[data-control="ranks"]').select_option("2")
        msg_inp = c8.locator('[data-control="messageMB"]')
        msg_inp.fill("0")
        msg_inp.blur()
        page.wait_for_function(
            """() => document.querySelector('[data-lab-widget="calc-8"] [data-metric="comm-crossover"]')?.textContent.includes('Ring = Tree')""",
            timeout=3000,
        )
        txt_n2_m0 = read_crossover_card()
        assert "—" in txt_n2_m0 and "Ring = Tree" in txt_n2_m0 and "Ring 更优" not in txt_n2_m0, (
            f"GAP-G2-02 N=2 M=0 crossover card invalid: {txt_n2_m0!r}"
        )

        # 2c. N=2, M=64: '—', contains 'N=2' and 'Ring'
        msg_inp.fill("64")
        msg_inp.blur()
        page.wait_for_function(
            """() => document.querySelector('[data-lab-widget="calc-8"] [data-metric="comm-crossover"]')?.textContent.includes('N=2')""",
            timeout=3000,
        )
        txt_n2_m64 = read_crossover_card()
        assert "—" in txt_n2_m64 and "N=2" in txt_n2_m64 and "Ring" in txt_n2_m64, (
            f"GAP-G2-02 N=2 M=64 crossover card invalid: {txt_n2_m64!r}"
        )

        # 2d. collective='alltoall', ranks=64, messageMB=64: notes '规约对照' & 'All-to-All', never 'Tree 更快' or 'Ring 更优'
        c8.locator('[data-control="collective"]').select_option("alltoall")
        c8.locator('[data-control="ranks"]').select_option("64")
        msg_inp.fill("64")
        msg_inp.blur()
        page.wait_for_function(
            """() => document.querySelector('[data-lab-widget="calc-8"] [data-metric="comm-crossover"]')?.textContent.includes('All-to-All')""",
            timeout=3000,
        )
        txt_a2a = read_crossover_card()
        assert "规约对照" in txt_a2a and "All-to-All" in txt_a2a and "Tree 更快" not in txt_a2a and "Ring 更优" not in txt_a2a, (
            f"GAP-G2-02 alltoall crossover card invalid: {txt_a2a!r}"
        )

        # 2e. collective='allreduce', ib_ndr_400g, ranks=64, M=1 vs M=256: 'Tree 更快' vs 'Ring 更优'
        c8.locator('[data-control="collective"]').select_option("allreduce")
        c8.locator('[data-control="interconnect"]').select_option("ib_ndr_400g")
        c8.locator('[data-control="ranks"]').select_option("64")
        msg_inp.fill("1")
        msg_inp.blur()
        page.wait_for_function(
            """() => document.querySelector('[data-lab-widget="calc-8"] [data-metric="comm-crossover"]')?.textContent.includes('Tree 更快')""",
            timeout=3000,
        )
        txt_small = read_crossover_card()
        assert "MB" in txt_small and "Tree 更快" in txt_small and "Ring 更优" not in txt_small, (
            f"GAP-G2-02 small-message regime invalid: {txt_small!r}"
        )

        msg_inp.fill("256")
        msg_inp.blur()
        page.wait_for_function(
            """() => document.querySelector('[data-lab-widget="calc-8"] [data-metric="comm-crossover"]')?.textContent.includes('Ring 更优')""",
            timeout=3000,
        )
        txt_large = read_crossover_card()
        assert "MB" in txt_large and "Ring 更优" in txt_large and "Tree 更快" not in txt_large, (
            f"GAP-G2-02 large-message regime invalid: {txt_large!r}"
        )
        assert_clean_page(tel, "T5_51:calc8-crossover-regimes")

    # 3. GAP-G2-03: Search matches displayed lab badge codes ("LAB 1", "LAB 8", "LAB 10") #1 under 'all' and 'labs' + click nav
    with session.isolated_page(viewport={"width": 1280, "height": 800}, reduced_motion="reduce") as (page, tel):
        goto_llm(page, session.base_url, "a1", expected_chapter="a1")
        page.keyboard.press("/")
        page.wait_for_selector('#search-modal[aria-hidden="false"]', timeout=3000)
        search_input = page.locator("#search-input")

        def query_top_href(query: str, track: str) -> list[str]:
            page.locator(f'.search-filter-chip[data-track="{track}"]').click()
            search_input.fill(query)
            page.wait_for_function(
                """([q, tr]) => {
                    const ul = document.getElementById('search-results');
                    return !!ul && ul.getAttribute('data-query') === q && ul.getAttribute('data-track') === tr;
                }""",
                arg=[query.strip(), track],
                timeout=3000,
            )
            return page.evaluate(
                """() => Array.from(document.querySelectorAll('#search-results .search-result-link'))
                    .map((a) => a.getAttribute('href') || '')"""
            )

        for track in ("all", "labs"):
            for query, expected_href in (
                ("LAB 0A", "#labs/lab-sampling"),
                ("LAB 0B", "#labs/lab-kv-trace"),
                ("LAB 1", "#labs/calc-1"),
                ("LAB 2", "#labs/calc-2"),
                ("LAB 3", "#labs/calc-3"),
                ("LAB 4", "#labs/calc-4"),
                ("LAB 5", "#labs/calc-5"),
                ("LAB 6", "#labs/calc-6"),
                ("LAB 7", "#labs/calc-7"),
                ("LAB 8", "#labs/calc-8"),
                ("LAB 9", "#labs/calc-9"),
                ("LAB 10", "#labs/react-stepper"),
                ("LAB 11", "#labs/lab-rag"),
            ):
                hrefs = query_top_href(query, track)
                assert hrefs and hrefs[0] == expected_href, (
                    f"GAP-G2-03 search({query!r}, track={track!r}) ranked {hrefs[:5]} instead of #1={expected_href!r}"
                )

        # Ensure existing chapter/keyword/calc queries retain exact top ranking
        for query, expected_prefix in (("a2", "#a2"), ("C3", "#c3"), ("F1", "#f1"), ("Calc 7", "#labs/calc-7")):
            hrefs = query_top_href(query, "all")
            assert hrefs and (hrefs[0] == expected_prefix or hrefs[0].startswith(expected_prefix + "/")), (
                f"GAP-G2-03 regression on {query!r}: got {hrefs[:5]}"
            )
        hrefs_mla = query_top_href("MLA", "all")
        assert hrefs_mla and any(h.startswith("#b1") or h.startswith("#a3") for h in hrefs_mla[:3]), (
            f"GAP-G2-03 regression on 'MLA': got {hrefs_mla[:5]}"
        )

        # Click "LAB 8" top result and verify navigation to #labs/calc-8 with calc-8 mounted & active
        hrefs_lab8 = query_top_href("LAB 8", "all")
        assert hrefs_lab8[0] == "#labs/calc-8", hrefs_lab8[:5]
        page.locator('#search-results .search-result-link').first.click()
        wait_for_route_settled(page, expected_chapter="labs")
        page.wait_for_selector('[data-lab-widget="calc-8"]', state="visible", timeout=3000)
        nav_state = page.evaluate(
            """() => ({
                hash: window.location.hash,
                tabSelected: document.getElementById('hub-tab-calc-8')?.getAttribute('aria-selected') || '',
                hasWidget: !!document.querySelector('[data-lab-widget="calc-8"]'),
            })"""
        )
        assert nav_state == {"hash": "#labs/calc-8", "tabSelected": "true", "hasWidget": True}, (
            f"GAP-G2-03 clicking 'LAB 8' failed to activate #labs/calc-8: {nav_state}"
        )
        assert_clean_page(tel, "T5_51:search-lab-badge-codes")


def get_tier5_tests() -> list[TestCase]:
    return [
        make_test(5, "T5_01_skip_link_preserves_chapter_and_focus", "GAP-A1/C2-A3: Skip-link preserves chapter, focuses #main-content & keeps 0px meta-bar occlusion when scrolled", t5_01_skip_link_preserves_chapter_and_focus),
        make_test(5, "T5_02_search_modal_focus_trap_and_scroll_lock", "GAP-A2/C2-A2: #search-modal traps Tab/Shift+Tab across input/close/9 filter chips, locks html wheel scroll & keeps sticky header", t5_02_search_modal_focus_trap_and_scroll_lock),
        make_test(5, "T5_03_search_modal_slash_preserves_focus_restore", "GAP-A2: Pressing '/' inside open #search-modal preserves #search-trigger focus restoration on Esc", t5_03_search_modal_slash_preserves_focus_restore),
        make_test(5, "T5_04_mobile_drawer_focus_trap_scroll_lock_and_restore", "GAP-A3/C2-A2: Mobile drawer & search lock html wheel scroll (0px leak), keep sticky header, trap Tab & restore focus", t5_04_mobile_drawer_focus_trap_scroll_lock_and_restore),
        make_test(5, "T5_05_copy_code_sync_throw_fallback", "GAP-A4/C2-A6: Sync writeText throw falls back to execCommand, preserves button focus & 0 pageerrors", t5_05_copy_code_sync_throw_fallback),
        make_test(5, "T5_06_copy_code_total_failure_honest_ui_and_contrast", "GAP-A4: Total clipboard failure renders honest '复制失败' (.is-copy-failed) with WCAG AA & zero purple", t5_06_copy_code_total_failure_honest_ui_and_contrast),
        make_test(5, "T5_07_sw_offline_coexistence_and_subresource_isolation", "GAP-A5: Root sw.js offline coexistence isolates /llm/ shells & never serves HTML for JS subresources", t5_07_sw_offline_coexistence_and_subresource_isolation),
        make_test(5, "T5_08_calc2_moe_ep_conservation_and_zero_sharding", "GAP-B1: Calc 2 MoE+EP conservation on dsv3_dual (ZeRO-1 31.45/58.23 GB & ZeRO-3 2684 GB) + kimi_k2", t5_08_calc2_moe_ep_conservation_and_zero_sharding, needs_browser=False),
        make_test(5, "T5_09_calc2_invalid_ep_topology_node_and_browser", "GAP-B1: Calc 2 emits invalid_ep_topology warning & clamps shardedEp without phantom GPUs (Node + UI)", t5_09_calc2_invalid_ep_topology_node_and_browser),
        make_test(5, "T5_10_calc6_number_input_keyboard_typing_fidelity", "GAP-B2: Calc 6 priceIn/priceCache keyboard Backspace & decimal typing ('0.5'/'1.5'/'0.05') without clobber", t5_10_calc6_number_input_keyboard_typing_fidelity),
        make_test(5, "T5_11_calc3_dsv3_xdr_and_dropdown_no_unfixable_oom", "GAP-B3: Calc 3 dsv3_xdr preset & DeepSeek-V3 dropdown use FP8+FlashMLA with zero replica_oom on H200", t5_11_calc3_dsv3_xdr_and_dropdown_no_unfixable_oom),
        make_test(5, "T5_12_tofinite_null_empty_preserves_defaults", "GAP-B4/C2-3: toFinite & hasExplicitM treat null/''/'   '/false/[] as omitted while keeping 0/'0'", t5_12_tofinite_null_empty_preserves_defaults, needs_browser=False),
        make_test(5, "T5_13_calc5_rollout_length_clamp_and_dom_sync", "GAP-B4: Calc 5 rollout length clamps extreme values (999999999/1e50/2) & syncs input/table/SVG", t5_13_calc5_rollout_length_clamp_and_dom_sync),
        make_test(5, "T5_14_localstorage_security_error_resilience", "Hardening: Pre-boot localStorage SecurityError yields zero errors & working UI", t5_14_localstorage_security_error_resilience),
        make_test(5, "T5_15_localstorage_quota_and_hostile_json_resilience", "Hardening: localStorage QuotaExceededError + hostile JSON/completedChapters (proto/null/50K spam) & mastery toggle degrade cleanly", t5_15_localstorage_quota_and_hostile_json_resilience),
        make_test(5, "T5_16_prototype_key_hash_routes_safe", "Hardening: Prototype-key hash routes (#__proto__, #constructor, #labs/toString) stay safe", t5_16_prototype_key_hash_routes_safe),
        make_test(5, "T5_17_all_internal_chapter_and_deeplink_anchors_resolve", "Hardening: All internal #chapter/slug anchors across all 29 content chapters (30 routes) resolve statically & live with header clearance", t5_17_all_internal_chapter_and_deeplink_anchors_resolve),
        make_test(5, "T5_18_mobile_focus_mode_drawer_and_search_resize_resilience", "Hardening: Mobile 375px focusMode drawer + search modal 375<->1280 resize resilience", t5_18_mobile_focus_mode_drawer_and_search_resize_resilience),
        make_test(5, "T5_19_sw_offline_canonical_redirects_and_ignore_search", "GAP-C2-A1: SW offline 17-script cache, 30-route shell, /llm#f1, /llm#b2, /llm#a5, /llm#c6, /llm#c7, /llm/foo/bar & /trending redirects", t5_19_sw_offline_canonical_redirects_and_ignore_search),
        make_test(5, "T5_20_hashchange_overlay_dismissal_and_hidden_trigger_focus_restore", "GAP-C2-A4: Browser Back closes search modal, mobile drawer & #diagram-lightbox; hidden/detached triggers restore focus safely", t5_20_hashchange_overlay_dismissal_and_hidden_trigger_focus_restore),
        make_test(5, "T5_21_labs_same_hash_search_jump_scrolls_to_workspace", "GAP-C2-A5: Same-hash #labs/calc-5 search jump when scrolled down scrolls back to #labs-workspace", t5_21_labs_same_hash_search_jump_scrolls_to_workspace),
        make_test(5, "T5_22_copy_code_async_race_and_fallback_focus_preserve", "GAP-C2-A6: Copy-code async double-click race ignores stale fail; keyboard fallback preserves button focus", t5_22_copy_code_async_race_and_fallback_focus_preserve),
        make_test(5, "T5_23_live_os_color_scheme_change_syncs_theme_aria", "GAP-C2-A7: Live OS prefers-color-scheme switch updates #theme-toggle ARIA; manual override stays fixed", t5_23_live_os_color_scheme_change_syncs_theme_aria),
        make_test(5, "T5_24_calc1_hybrid_gdn_override_node_and_ui", "GAP-C2-1: Calc 1 hybrid_gdn override computes 60.00 / 45.75 MiB/seq & decode FLOPs accurately (Node + #a3 UI)", t5_24_calc1_hybrid_gdn_override_node_and_ui),
        make_test(5, "T5_25_calc4_flashmla_fp8_scale_bytes_scaling_node_and_ui", "GAP-C2-2: Calc 4 FlashMLA FP8 scale bytes scale dynamically with d_c (1184/392/656 B/layer, Node + #b1 UI)", t5_25_calc4_flashmla_fp8_scale_bytes_scaling_node_and_ui),
        make_test(5, "T5_26_calc1_qwen_h200_fp8_preset_fits_without_oom", "GAP-C3-B1: Calc 1 qwen_h200 preset uses FP8 (80 GB) & fits 1xH200 with 0 OOM warnings & B_max >= 14", t5_26_calc1_qwen_h200_fp8_preset_fits_without_oom),
        make_test(5, "T5_27_react_scenarios_exact_accounting_and_live_context_rot", "GAP-C3-B2: Lab 10 REACT_SCENARIOS (5 scenarios) exact accounting in Node + live #c1 Scenario 0 & Scenario 1 naive Context Rot", t5_27_react_scenarios_exact_accounting_and_live_context_rot),
        make_test(5, "T5_28_calc6_periodic_mutation_compaction_and_table_sync", "GAP-C3-B3: Calc 6 periodic compaction preserves prefix in Node + live #c2 table row matches KPIs & preserves mutateEvery", t5_28_calc6_periodic_mutation_compaction_and_table_sync),
        make_test(5, "T5_29_calc3_decode_pool_full_horizon_and_svg_geometry", "GAP-C3-B4: Calc 3 Decode pool spans >=95% horizon, renders Req #1+#2 across all 3 presets with 0 SVG overlaps/clips", t5_29_calc3_decode_pool_full_horizon_and_svg_geometry),
        make_test(5, "T5_30_labs_hub_browser_back_to_bare_labs_restores_calc1", "GAP-C3-B5: #labs hub Browser Back from #labs/calc-5 to bare #labs restores default #hub-tab-lab-sampling & mounts lab-sampling", t5_30_labs_hub_browser_back_to_bare_labs_restores_calc1),
        make_test(5, "T5_31_calc5_token_max_ratio_and_o4_outliers_ui_sync", "GAP-C3-B6: Calc 5 tokenMaxRatio equals outlierRatio when outlierCount>=length in Node + live #b4 o4Outliers UI sync", t5_31_calc5_token_max_ratio_and_o4_outliers_ui_sync),
        make_test(5, "T5_32_calc5_reward_toggle_keyboard_focus_retention", "GAP-C4-A1: Calc 5 [data-toggle-reward] keyboard Space x2 & Enter x2 on #b4 & #labs/calc-5 preserve focus & scrollY", t5_32_calc5_reward_toggle_keyboard_focus_retention),
        make_test(5, "T5_33_calc3_gantt_left_lane_clearance_and_zero_collision", "GAP-C4-B1: Calc 3 Gantt SVG left lane labels keep >=4px clearance & 0 overlaps/clips across C=512, C=4096 & extreme", t5_33_calc3_gantt_left_lane_clearance_and_zero_collision),
        make_test(5, "T5_34_calc5_o4_length_keyboard_typing_preserves_o4outliers", "GAP-C4-B2: Calc 5 keyboard typing '500' after moe_spike preserves o4Outliers=20 & '10'->'1000' restores non-destructively", t5_34_calc5_o4_length_keyboard_typing_preserves_o4outliers),
        make_test(5, "T5_35_calc6_turns_le_mutate_every_engine_and_ui_sync", "GAP-C4-B3: Calc 6 engine tracks brokenTurns/info warning at turns<=mutateEvery & #c2 UI syncs turns 20->5->20", t5_35_calc6_turns_le_mutate_every_engine_and_ui_sync),
        make_test(5, "T5_36_calc2_dense_vs_moe_ep_select_sync", "GAP-C4-B4: Calc 2 disables [data-control='ep']='1' on Dense llama3_70b & preserves EP=64 across MoE switches", t5_36_calc2_dense_vs_moe_ep_select_sync),
        make_test(5, "T5_37_select_click_escape_preserves_calc3_preset_and_avoids_spurious_rebuilds", "GAP-C5-A1: Bare <select> click + Escape preserves Calc 3 slow_eth preset & causes 0 viz rebuilds across Calcs 1-4", t5_37_select_click_escape_preserves_calc3_preset_and_avoids_spurious_rebuilds),
        make_test(5, "T5_38_non_heading_and_nested_details_deeplink_header_clearance", "BUG-A1/C2-A2: All 4 non-h2/h3 deep links & doubly-nested <details> clear sticky #llm-header & preserve active TOC on same-chapter jumps", t5_38_non_heading_and_nested_details_deeplink_header_clearance),
        make_test(5, "T5_39_syntax_highlighter_12lang_escaping_and_linear_redos_guard", "BUG-A2/C2-A3: All 12 LANG_SPEC highlighters escape XSS, round-trip 100%, reject YAML URL keys & stay <150ms on 30KB ReDoS incl. escaped quotes & block comments", t5_39_syntax_highlighter_12lang_escaping_and_linear_redos_guard, needs_browser=False),
        make_test(5, "T5_40_svg_lightbox_id_rewriting_mobile_zoom_and_modal_cross_transitions", "BUG-A3/A4/C2-A1: Lightbox ID rewriting, mobile >=720px zoom, scrollLeft/scrollTop reset across diagrams, keyboard Tab+ArrowRight pan & modal cross-transitions", t5_40_svg_lightbox_id_rewriting_mobile_zoom_and_modal_cross_transitions),
        make_test(5, "T5_41_search_burst_debounce_race_filter_chip_keys_and_editable_guards", "BUG-A5: Search burst debounce Enter flush, filter chip click/ArrowDown keyboard nav & editable '/' + Ctrl+K guards", t5_41_search_burst_debounce_race_filter_chip_keys_and_editable_guards),
        make_test(5, "T5_42_code_tabs_active_panel_copy_and_all_21_groups_aria_integrity", "v3 CodeTabs: All 30 .code-tabs groups pass ARIA/tabindex integrity & active-panel copy matches exact tab raw code", t5_42_code_tabs_active_panel_copy_and_all_21_groups_aria_integrity),
        make_test(5, "T5_43_scrollspy_hidden_heading_guard_deep_dive_sync_and_short_page_progress", "BUG-A6a/b: Scrollspy skips hidden first heading, #toggle-deep-dives syncs both buttons & maxScroll===0 reports 100%", t5_43_scrollspy_hidden_heading_guard_deep_dive_sync_and_short_page_progress),
        make_test(5, "T5_44_expanded_375px_mobile_overflow_and_all_51_chapter_svgs_geometry", "v3 Mobile & SVGs: All 30 routes expanded + last code-tab have 0px overflow at 375px/380px & all 69 chapter SVGs have 0 overlaps/clips", t5_44_expanded_375px_mobile_overflow_and_all_51_chapter_svgs_geometry),
        make_test(5, "T5_45_calc8_preset_immutability_a2a_physics_rocev2_and_step_validity", "GAP-M6B-01/04/05 & GAP-C2B-01: Calc 8 interconnect clone, N<=8 zero BW, N>8 A2A BusBW <= link ceiling (39.83 GB/s @ N=16), RoCEv2 ECMP & step=any", t5_45_calc8_preset_immutability_a2a_physics_rocev2_and_step_validity),
        make_test(5, "T5_46_calc9_preset_keyboard_focus_and_xgrammar_logspace_lift", "GAP-M6B-02/03 & GAP-C2B-03: Calc 9 all 5 presets keep keyboard focus, log-space XGrammar lift monotonic, live caption interpolation & warning isolation", t5_46_calc9_preset_keyboard_focus_and_xgrammar_logspace_lift),
        make_test(5, "T5_47_calc3_swa_hybrid_prefix_reload_and_calc7_hopper_fp4_warning", "GAP-M6B-06/07: Calc 3 SWA/hybrid prefixReloadBytes accounting, Calc 7 Hopper FP4 warning + regime-tag & MoE break-even batch invariance", t5_47_calc3_swa_hybrid_prefix_reload_and_calc7_hopper_fp4_warning),
        make_test(5, "T5_48_calc_engine_all9_hostile_proxy_and_subnormal_fuzzing", "Hardening: All 13 CalcEngine calculators survive hostile Proxy/getters/NaN/±Inf/subnormal/null-proto fuzzing with 0 NaN & 0 preset mutation", t5_48_calc_engine_all9_hostile_proxy_and_subnormal_fuzzing, needs_browser=False),
        make_test(5, "T5_49_v2_labs_autoplay_timer_cleanup_listener_leak_and_a4_dual_lab_isolation", "v3 Lifecycle: ReAct AutoPlay setInterval cleanup, 13-tab rapid remount 0 listener leaks & #a4 calc-3+calc-7 dual-lab isolation", t5_49_v2_labs_autoplay_timer_cleanup_listener_leak_and_a4_dual_lab_isolation),
        make_test(5, "T5_50_all_10_labs_html5_input_validity_presets_and_calc1_flashmla_badge", "GAP-C2B-02 & Polish B: All 13 labs pass HTML5 checkValidity across initial + all presets, Calc 5 ArrowUp & Calc 6 decimals valid, Calc 1 FlashMLA FP8 badge truthful", t5_50_all_10_labs_html5_input_validity_presets_and_calc1_flashmla_badge),
        make_test(5, "T5_51_calc1_svg_clearance_calc8_crossover_and_lab_code_search", "Cycle 3 G2: Calc 1 KV SVG bbox clearance (>2px both sides), Calc 8 N=1/N=2/alltoall crossover regimes & LAB 0A..11 search ranking + nav", t5_51_calc1_svg_clearance_calc8_crossover_and_lab_code_search),
    ]
