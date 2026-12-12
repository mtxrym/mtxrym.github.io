"""Tier 3: Cross-Feature Pairwise Interactions Suite (26 Tests: T3_01 - T3_26).

Every test runs in a fresh isolated BrowserContext with strict zero-error / zero-CDN
telemetry attached, verifying state synchronization across independent features.
"""

from __future__ import annotations

import re
from typing import Any

from .common import (
    CANONICAL_ROUTES,
    HUB_LAB_MOUNT_SELECTOR,
    REQUIRED_LAB_IDS,
    TestCase,
    TestSession,
    assert_clean_page,
    assert_lab_mounted,
    assert_single_h1,
    capture_lab_snapshot,
    check_elements_no_purple,
    check_no_horizontal_overflow,
    click_button_matching,
    click_resume_banner_cta,
    close_search_modal,
    composite_over,
    detect_active_hub_lab_id,
    get_active_nav_chapters,
    get_body_luminance,
    get_visible_lab_mount,
    goto_llm,
    make_test,
    mutate_any_select,
    mutate_lab_and_assert_reactive,
    mutate_range_or_number,
    open_search_modal,
    parse_css_color,
    select_option_matching,
    set_theme_mode,
    toggle_checkbox_matching,
    toggle_react_ablation,
    wait_for_mobile_drawer_open,
    wait_for_route_settled,
    wait_for_trending_settled,
)


def _click_search_result_for(page: Any, target_chapter: str) -> None:
    sel = (
        f'#search-results a[href*="#{target_chapter}"], '
        f'#search-results [data-chapter="{target_chapter}"]'
    )
    loc = page.locator(sel).first
    loc.wait_for(state="visible", timeout=4000)
    loc.click()
    wait_for_route_settled(page, expected_chapter=target_chapter)


def _read_font_size(page: Any) -> float:
    return float(
        page.evaluate(
            """() => parseFloat(getComputedStyle(document.querySelector('#chapter-content p') || document.querySelector('#chapter-content')).fontSize)"""
        )
    )


def _sidebars_hidden(page: Any) -> bool:
    return bool(
        page.evaluate(
            """() => {
                const hidden = (id) => {
                    const el = document.getElementById(id);
                    const st = getComputedStyle(el);
                    const r = el.getBoundingClientRect();
                    return st.display === 'none' || st.visibility === 'hidden' || r.width <= 10;
                };
                return hidden('left-sidebar') && hidden('right-toc');
            }"""
        )
    )


def t3_01_prefs_theme_font_focus_resume_reload(session: TestSession) -> None:
    with session.isolated_page(color_scheme="light") as (page, tel):
        goto_llm(page, session.base_url, "overview")
        set_theme_mode(page, "dark")
        # Cycle font size to largest of the 3 sizes (L)
        sizes = [_read_font_size(page)]
        for _ in range(2):
            page.locator("#font-size-toggle").click()
            sizes.append(_read_font_size(page))
        max_fs = max(sizes)
        for _ in range(3):
            if abs(_read_font_size(page) - max_fs) <= 0.5:
                break
            page.locator("#font-size-toggle").click()
        assert abs(_read_font_size(page) - max_fs) <= 0.5

        page.locator("#focus-mode-toggle").click()
        assert _sidebars_hidden(page), "Focus mode did not hide sidebars"

        goto_llm(page, session.base_url, "b4")
        # Navigate directly to bare /llm/ (empty hash, full reload, no intermediate #overview overwrite)
        page.goto(f"{session.base_url}/llm/", wait_until="domcontentloaded")
        wait_for_route_settled(page, expected_chapter="overview")

        assert get_body_luminance(page) < 0.15, "Dark theme lost after reload"
        assert abs(_read_font_size(page) - max_fs) <= 0.5, "Font L lost after reload"
        assert _sidebars_hidden(page), "Focus mode lost after reload"

        click_resume_banner_cta(page, "b4")
        wait_for_route_settled(page, expected_chapter="b4")
        assert get_active_nav_chapters(page) == ["b4"]
        assert_clean_page(tel, "T3_01")


def t3_02_ai_coding_prefs_fallback_and_override(session: TestSession) -> None:
    with session.isolated_page(color_scheme="light") as (page, tel):
        page.goto(f"{session.base_url}/", wait_until="domcontentloaded")
        page.wait_for_load_state("load")
        if get_body_luminance(page) > 0.30:
            page.locator("#theme-toggle").click()
        assert get_body_luminance(page) < 0.20, "Root theme toggle did not switch to dark"
        page.evaluate("() => localStorage.removeItem('llm-guide:prefs')")

        goto_llm(page, session.base_url, "overview")
        assert get_body_luminance(page) < 0.15, "/llm/ did not inherit dark fallback from ai-coding-prefs"

        # Override in /llm/ to light and verify persistence across reload
        set_theme_mode(page, "light")
        page.reload(wait_until="domcontentloaded")
        wait_for_route_settled(page)
        assert get_body_luminance(page) > 0.65, "/llm/ explicit light override did not beat ai-coding-prefs across reload"
        assert_clean_page(tel, "T3_02")


def t3_03_search_slash_cjk_jump_sync(session: TestSession) -> None:
    with session.isolated_page() as (page, tel):
        goto_llm(page, session.base_url, "overview")
        open_search_modal(page, method="slash")
        assert page.evaluate("() => document.activeElement?.id === 'search-input'")
        page.locator("#search-input").fill("屋顶线")
        _click_search_result_for(page, "a1")
        modal_closed = page.evaluate(
            """() => {
                const m = document.getElementById('search-modal');
                return m.getAttribute('aria-hidden') === 'true' || getComputedStyle(m).display === 'none' || m.hidden;
            }"""
        )
        assert modal_closed, "Search modal stayed open after clicking result"
        assert "#a1" in page.url
        assert get_active_nav_chapters(page) == ["a1"]
        assert page.locator("#toc-list a").count() >= 4
        assert_single_h1(page, "T3_03")
        assert_clean_page(tel, "T3_03")


def t3_04_search_button_gspo_into_calc5(session: TestSession) -> None:
    with session.isolated_page() as (page, tel):
        goto_llm(page, session.base_url, "overview")
        open_search_modal(page, method="button")
        page.locator("#search-input").fill("GSPO")
        _click_search_result_for(page, "b4")
        mount = assert_lab_mounted(page, '.lab-mount[data-lab="calc-5"]', "calc-5")
        mutate_lab_and_assert_reactive(mount, "calc-5")
        assert_clean_page(tel, "T3_04")


def t3_05_search_esc_cancel_then_cross_track_jump(session: TestSession) -> None:
    with session.isolated_page() as (page, tel):
        goto_llm(page, session.base_url, "a1")
        open_search_modal(page, method="slash")
        page.locator("#search-input").fill("MLA")
        close_search_modal(page, method="escape")
        assert get_active_nav_chapters(page) == ["a1"], "Esc cancel unexpectedly changed route"

        open_search_modal(page, method="button")
        page.locator("#search-input").fill("CaMeL")
        _click_search_result_for(page, "c4")
        assert get_active_nav_chapters(page) == ["c4"]
        assert page.locator("#toc-list a").count() >= 4
        assert_clean_page(tel, "T3_05")


def t3_06_calc1_dual_mode_a1_to_a3_isolation(session: TestSession) -> None:
    with session.isolated_page() as (page, tel):
        goto_llm(page, session.base_url, "a1")
        m_a1 = assert_lab_mounted(page, '.lab-mount[data-lab="calc-1"]', "calc-1")
        mutate_lab_and_assert_reactive(m_a1, "calc-1")

        goto_llm(page, session.base_url, "a3")
        mode_attr = page.locator('.lab-mount[data-lab="calc-1"]').first.get_attribute("data-mode")
        assert mode_attr in {None, "", "kv"}, f"Unexpected data-mode on #a3 calc-1: {mode_attr!r}"
        m_a3 = assert_lab_mounted(page, '.lab-mount[data-lab="calc-1"]', "calc-1")
        mutate_lab_and_assert_reactive(m_a3, "calc-1")
        assert_clean_page(tel, "T3_06")


def t3_07_embedded_lab_to_labs_hub_7_tab_cycle(session: TestSession) -> None:
    with session.isolated_page() as (page, tel):
        goto_llm(page, session.base_url, "b2")
        m_b2 = assert_lab_mounted(page, '.lab-mount[data-lab="calc-2"]', "calc-2")
        mutate_lab_and_assert_reactive(m_b2, "calc-2")

        goto_llm(page, session.base_url, "labs")
        tabs = page.locator('#chapter-content .lab-tabs button, #chapter-content .lab-tabs [role="tab"]')
        assert tabs.count() >= 7
        seen_lids: set[str] = set()
        for i in range(7):
            tab = tabs.nth(i)
            tab.click()
            m_hub, _ = get_visible_lab_mount(page)
            lid = detect_active_hub_lab_id(page, tab, m_hub)
            seen_lids.add(lid)
            m_hub = assert_lab_mounted(page, HUB_LAB_MOUNT_SELECTOR, lid)
            mutate_lab_and_assert_reactive(m_hub, lid)
            assert page.locator("#chapter-content .lab-card:visible").count() == 1, (
                f"Duplicate visible .lab-card stacked on tab {i} ({lid})"
            )
        assert set(REQUIRED_LAB_IDS).issubset(seen_lids), (
            f"T3_07 #labs 7-tab cycle missing required lab(s): expected {REQUIRED_LAB_IDS}, saw {sorted(seen_lids)}"
        )

        goto_llm(page, session.base_url, "b2")
        m_b2_again = assert_lab_mounted(page, '.lab-mount[data-lab="calc-2"]', "calc-2")
        mutate_lab_and_assert_reactive(m_b2_again, "calc-2")
        assert_clean_page(tel, "T3_07")


def t3_08_calc4_subtabs_and_chapter_return(session: TestSession) -> None:
    with session.isolated_page() as (page, tel):
        goto_llm(page, session.base_url, "b1")
        mount = assert_lab_mounted(page, '.lab-mount[data-lab="calc-4"]', "calc-4")
        tab_patterns = [r"attention|mla|注意力", r"rope|yarn|位置", r"moe|rout|路由"]
        snaps: list[str] = []
        for pat in tab_patterns:
            click_button_matching(mount, pat, required=True)
            s = capture_lab_snapshot(mount)
            assert not s["invalid_tokens"]
            snaps.append(s["full_text"])
        assert len(set(snaps)) == 3, "calc-4 3 sub-tabs did not render 3 distinct panels"
        # Navigate away and return
        goto_llm(page, session.base_url, "b3")
        goto_llm(page, session.base_url, "b1")
        mount2 = assert_lab_mounted(page, '.lab-mount[data-lab="calc-4"]', "calc-4")
        click_button_matching(mount2, r"moe|rout|路由", required=True)
        assert not capture_lab_snapshot(mount2)["invalid_tokens"]
        assert_clean_page(tel, "T3_08")


def t3_09_copy_code_details_and_optional_deep(session: TestSession) -> None:
    with session.isolated_page(clipboard_spy=True) as (page, tel):
        goto_llm(page, session.base_url, "a2")
        copy_btn = page.locator("#chapter-content pre.code-block button, #chapter-content .code-wrap button, #chapter-content .code-block-wrap button").first
        if copy_btn.count() == 0:
            # Find any button inside parent of pre.code-block
            btn_found = page.evaluate(
                """() => {
                    const pre = document.querySelector('#chapter-content pre.code-block');
                    const btn = pre && (pre.querySelector('button') || pre.parentElement?.querySelector('button'));
                    if (btn) { btn.click(); return true; }
                    return false;
                }"""
            )
            assert btn_found, "No copy button found for pre.code-block on #a2"
        else:
            copy_btn.click()

        page.wait_for_function("() => (window.__e2eClipboardWrites || []).length > 0", timeout=3000)
        copied = page.evaluate("() => window.__e2eClipboardWrites")
        assert copied and len(copied[-1].strip()) >= 10, f"Clipboard copy wrote empty/tiny text: {copied}"

        # Toggle thought-questions <details>
        details = page.locator("#chapter-content .thought-questions details").first
        details.locator("summary").click()
        assert details.evaluate("el => el.open")
        details.locator("summary").click()
        assert not details.evaluate("el => el.open")

        # Toggle .optional-deep if present on a2 (else find first chapter with it)
        opt = page.locator("#chapter-content details.optional-deep")
        if opt.count() > 0:
            opt.first.locator("summary").click()
            assert opt.first.evaluate("el => el.open")
        check_no_horizontal_overflow(page, "T3_09")
        assert_clean_page(tel, "T3_09")


def t3_10_pager_and_browser_history_sync(session: TestSession) -> None:
    with session.isolated_page() as (page, tel):
        goto_llm(page, session.base_url, "overview")
        page.locator("#next-chapter-btn").click()
        wait_for_route_settled(page, expected_chapter="a1")
        page.locator("#next-chapter-btn").click()
        wait_for_route_settled(page, expected_chapter="a2")
        page.locator("#prev-chapter-btn").click()
        wait_for_route_settled(page, expected_chapter="a1")

        page.go_back()
        wait_for_route_settled(page, expected_chapter="a2")
        assert get_active_nav_chapters(page) == ["a2"]
        assert_single_h1(page, "T3_10:back1")

        page.go_back()
        wait_for_route_settled(page, expected_chapter="a1")
        assert get_active_nav_chapters(page) == ["a1"]
        assert_single_h1(page, "T3_10:back2")

        page.go_forward()
        wait_for_route_settled(page, expected_chapter="a2")
        assert get_active_nav_chapters(page) == ["a2"]
        assert_single_h1(page, "T3_10:fwd")
        assert_clean_page(tel, "T3_10")


def t3_11_scroll_progress_and_toc_scrollspy(session: TestSession) -> None:
    with session.isolated_page(viewport={"width": 1280, "height": 800}) as (page, tel):
        goto_llm(page, session.base_url, "a1")

        def _measure() -> dict[str, Any]:
            return page.evaluate(
                """() => {
                    const bar = document.getElementById('reading-progress-bar');
                    const r = bar.getBoundingClientRect();
                    const wStyle = parseFloat(bar.style.width) || 0;
                    const scaleMatch = (bar.style.transform || '').match(/scaleX\\(([0-9.]+)\\)/);
                    const pct = scaleMatch ? parseFloat(scaleMatch[1]) * 100
                        : (wStyle > 0 ? wStyle : (r.width / window.innerWidth * 100));
                    const activeToc = document.querySelector('#toc-list a.active, #toc-list .active a, #toc-list [aria-current]');
                    return {
                        pct,
                        activeHref: activeToc ? (activeToc.getAttribute('href') || activeToc.textContent.trim()) : '',
                        scrollHeight: document.documentElement.scrollHeight,
                    };
                }"""
            )

        page.evaluate("() => window.scrollTo(0, 0)")
        page.wait_for_timeout(120)
        m0 = _measure()

        page.evaluate("() => window.scrollTo(0, (document.documentElement.scrollHeight - window.innerHeight) * 0.50)")
        page.wait_for_timeout(180)
        m_mid = _measure()

        page.evaluate("() => window.scrollTo(0, document.documentElement.scrollHeight)")
        page.wait_for_timeout(180)
        m_end = _measure()

        assert (
            m_mid["pct"] > m0["pct"] + 5.0
            and m_end["pct"] > m_mid["pct"] + 5.0
            and m_end["pct"] >= 50.0
        ), (
            f"#reading-progress-bar did not advance monotonically: start={m0['pct']:.1f}%, mid={m_mid['pct']:.1f}%, end={m_end['pct']:.1f}%"
        )
        assert m_end["activeHref"] and m_end["activeHref"] != m0["activeHref"], (
            f"#toc-list active heading did not update on scroll: start={m0['activeHref']!r}, end={m_end['activeHref']!r}"
        )
        assert_clean_page(tel, "T3_11")


def t3_12_toc_anchor_click_scroll_and_context(session: TestSession) -> None:
    with session.isolated_page(viewport={"width": 1280, "height": 800}) as (page, tel):
        goto_llm(page, session.base_url, "b2")
        toc_links = page.locator("#toc-list a")
        cnt = toc_links.count()
        assert cnt >= 4
        target_idx = min(3, cnt - 1)
        toc_links.nth(target_idx).click()
        page.wait_for_function("() => window.scrollY > 100", timeout=4000)
        assert get_active_nav_chapters(page) == ["b2"]
        assert_clean_page(tel, "T3_12")


def t3_13_mobile_drawer_c1_react_stepper_dark(session: TestSession) -> None:
    with session.isolated_page(viewport={"width": 375, "height": 812}, color_scheme="light") as (page, tel):
        goto_llm(page, session.base_url, "overview")
        page.locator("#mobile-nav-toggle").click()
        wait_for_mobile_drawer_open(page, timeout=3000)
        page.locator('#chapter-nav a.nav-chapter[data-chapter="c1"]').click()
        wait_for_route_settled(page, expected_chapter="c1")
        # Drawer should auto-close on chapter selection
        page.wait_for_function(
            """() => {
                const el = document.getElementById('left-sidebar');
                const r = el.getBoundingClientRect();
                const st = getComputedStyle(el);
                return st.display === 'none' || st.visibility === 'hidden' || r.right <= 1 || r.width === 0;
            }""",
            timeout=3000,
        )
        mount = assert_lab_mounted(page, '.lab-mount[data-lab="react-stepper"]', "react-stepper")
        click_button_matching(mount, r"next|下一|→|›", required=True)
        click_button_matching(mount, r"next|下一|→|›", required=True)
        toggle_react_ablation(mount, required=False)
        set_theme_mode(page, "dark")
        check_no_horizontal_overflow(page, "T3_13")
        assert_clean_page(tel, "T3_13")


def t3_14_mobile_diagram_scroll_font_l_dark(session: TestSession) -> None:
    with session.isolated_page(viewport={"width": 375, "height": 812}, color_scheme="light") as (page, tel):
        goto_llm(page, session.base_url, "a1")
        set_theme_mode(page, "dark")
        # Switch font size to largest (L)
        sizes = [_read_font_size(page)]
        for _ in range(2):
            page.locator("#font-size-toggle").click()
            sizes.append(_read_font_size(page))
        max_fs = max(sizes)
        for _ in range(3):
            if abs(_read_font_size(page) - max_fs) <= 0.5:
                break
            page.locator("#font-size-toggle").click()
        check_no_horizontal_overflow(page, "T3_14")
        diags = page.evaluate(
            """() => Array.from(document.querySelectorAll('#chapter-content .diagram-scroll svg.tech-diagram')).map(s => ({
                w: s.getBoundingClientRect().width,
                minFont: Math.min(...Array.from(s.querySelectorAll('text'))
                    .filter(t => t.textContent.trim())
                    .map(t => parseFloat(getComputedStyle(t).fontSize) || 0)),
            }))"""
        )
        assert diags and all(d["w"] >= 560 and d["minFont"] >= 10.9 for d in diags), (
            f"Mobile diagram legibility degraded under Font L + Dark mode: {diags}"
        )
        assert_clean_page(tel, "T3_14")


def t3_15_cross_page_root_llm_trending_roundtrip(session: TestSession) -> None:
    with session.isolated_page() as (page, tel):
        # 1. Root /
        page.goto(f"{session.base_url}/", wait_until="domcontentloaded")
        page.wait_for_load_state("load")
        assert_clean_page(tel, "T3_15:root-start")

        # 2. -> /llm/ -> #a4 -> #back-to-home
        page.locator("#nav-llm-guide").click()
        wait_for_route_settled(page)
        goto_llm(page, session.base_url, "a4")
        assert_clean_page(tel, "T3_15:llm-a4")
        page.locator("#back-to-home").click()
        page.locator("#nav-llm-guide").wait_for(state="visible", timeout=5000)
        assert_clean_page(tel, "T3_15:back-root")

        # 3. -> /trending/ (enable narrow allowlist ONLY for /trending/data/*.json local 404)
        tel.allow_missing_trending_data = True
        page.goto(f"{session.base_url}/trending/", wait_until="domcontentloaded")
        wait_for_trending_settled(page)
        assert_clean_page(tel, "T3_15:trending")
        tel.allow_missing_trending_data = False

        # 4. Return to /
        page.goto(f"{session.base_url}/", wait_until="domcontentloaded")
        page.wait_for_load_state("load")
        assert page.locator("#nav-llm-guide").is_visible()
        assert_clean_page(tel, "T3_15:root-end")


def t3_16_dark_mode_all_7_labs_contrast_no_purple(session: TestSession) -> None:
    with session.isolated_page(color_scheme="dark") as (page, tel):
        goto_llm(page, session.base_url, "labs")
        set_theme_mode(page, "dark")
        # Harmonized 232°-305° anti-purple guard across links, buttons, tabs
        check_elements_no_purple(
            page,
            ["#llm-header button", ".nav-chapter.active", ".lab-tabs button", ".lab-card button", "#chapter-content a"],
            label="T3_16",
        )
        tabs = page.locator('#chapter-content .lab-tabs button, #chapter-content .lab-tabs [role="tab"]')
        assert tabs.count() >= 7
        seen_lids: set[str] = set()
        for i in range(7):
            tab = tabs.nth(i)
            tab.click()
            mount, _ = get_visible_lab_mount(page)
            lid = detect_active_hub_lab_id(page, tab, mount)
            seen_lids.add(lid)
            mount = assert_lab_mounted(page, HUB_LAB_MOUNT_SELECTOR, lid)
            assert page.locator("#chapter-content .lab-card:visible").count() == 1, (
                f"[{lid}] Duplicate visible .lab-card in #labs dark mode"
            )
            # Ensure visible SVG text fills differ from dark container background
            invisible_svg_texts = mount.evaluate(
                """(el) => {
                    const bg = getComputedStyle(document.body).backgroundColor;
                    const bad = [];
                    for (const t of el.querySelectorAll('svg text')) {
                        if (!t.textContent.trim()) continue;
                        const fill = getComputedStyle(t).fill;
                        if (fill === bg || fill === 'rgba(0, 0, 0, 0)' || fill === 'none') {
                            bad.push({ txt: t.textContent.trim(), fill, bg });
                        }
                    }
                    return bad;
                }"""
            )
            assert not invisible_svg_texts, f"[{lid}] Invisible SVG text in dark mode: {invisible_svg_texts}"
        assert set(REQUIRED_LAB_IDS).issubset(seen_lids), (
            f"T3_16 #labs dark-mode check missing required lab(s): {sorted(seen_lids)}"
        )
        assert_clean_page(tel, "T3_16")


def t3_17_light_dark_diagram_css_tokens_reactivity(session: TestSession) -> None:
    with session.isolated_page(color_scheme="light") as (page, tel):
        for ch in ("a1", "b1", "c1"):
            goto_llm(page, session.base_url, ch)
            set_theme_mode(page, "light")
            light_tok = page.evaluate(
                """() => {
                    const st = getComputedStyle(document.documentElement);
                    const t = document.querySelector('#chapter-content svg.tech-diagram text');
                    return {
                        diagBg: st.getPropertyValue('--diag-bg').trim(),
                        diagInk: st.getPropertyValue('--diag-ink').trim(),
                        textFill: t ? getComputedStyle(t).fill : '',
                    };
                }"""
            )
            set_theme_mode(page, "dark")
            dark_tok = page.evaluate(
                """() => {
                    const st = getComputedStyle(document.documentElement);
                    const t = document.querySelector('#chapter-content svg.tech-diagram text');
                    return {
                        diagBg: st.getPropertyValue('--diag-bg').trim(),
                        diagInk: st.getPropertyValue('--diag-ink').trim(),
                        textFill: t ? getComputedStyle(t).fill : '',
                    };
                }"""
            )
            assert light_tok["diagBg"] != dark_tok["diagBg"], f"[{ch}] --diag-bg did not change light->dark"
            assert light_tok["diagInk"] != dark_tok["diagInk"], f"[{ch}] --diag-ink did not change light->dark"
            assert light_tok["textFill"] != dark_tok["textFill"], f"[{ch}] SVG text fill did not react to dark toggle"
        assert_clean_page(tel, "T3_17")


def t3_18_deeplink_fresh_load_then_search_jump(session: TestSession) -> None:
    with session.isolated_page() as (page, tel):
        goto_llm(page, session.base_url, "b4")
        slugs = page.evaluate("() => Array.from(document.querySelectorAll('#chapter-content h2[id]')).map(h => h.id)")
        assert len(slugs) >= 2
        slug = slugs[1]

    with session.isolated_page() as (page, tel):
        goto_llm(page, session.base_url, f"b4/{slug}", expected_chapter="b4")
        assert get_active_nav_chapters(page) == ["b4"]
        assert page.evaluate("(s) => !!document.getElementById(s)", slug)
        open_search_modal(page, method="slash")
        page.locator("#search-input").fill("CaMeL")
        _click_search_result_for(page, "c4")
        assert get_active_nav_chapters(page) == ["c4"]
        assert_clean_page(tel, "T3_18")


def t3_19_rapid_15_route_and_lab_tab_stress(session: TestSession) -> None:
    with session.isolated_page() as (page, tel):
        for route in CANONICAL_ROUTES:
            goto_llm(page, session.base_url, route)
        goto_llm(page, session.base_url, "labs")
        tabs = page.locator('#chapter-content .lab-tabs button, #chapter-content .lab-tabs [role="tab"]')
        cnt = min(7, tabs.count())
        assert cnt == 7
        for _ in range(2):
            for i in range(cnt):
                tabs.nth(i).click()
        assert page.locator("#chapter-content .lab-card:visible").count() == 1
        vis_mount, _ = get_visible_lab_mount(page)
        last_lid = detect_active_hub_lab_id(page, tabs.nth(cnt - 1), vis_mount)
        mount = assert_lab_mounted(page, HUB_LAB_MOUNT_SELECTOR, last_lid)
        mutate_lab_and_assert_reactive(mount, last_lid)
        assert_clean_page(tel, "T3_19")


def t3_20_focus_mode_persists_across_pager_and_search(session: TestSession) -> None:
    with session.isolated_page(viewport={"width": 1280, "height": 800}) as (page, tel):
        goto_llm(page, session.base_url, "a3")
        page.locator("#focus-mode-toggle").click()
        assert _sidebars_hidden(page)

        page.locator("#next-chapter-btn").click()
        wait_for_route_settled(page, expected_chapter="a4")
        assert _sidebars_hidden(page), "Focus mode broke after #next-chapter-btn"

        open_search_modal(page, method="slash")
        page.locator("#search-input").fill("DualPipe")
        _click_search_result_for(page, "b2")
        assert _sidebars_hidden(page), "Focus mode broke after search jump to #b2"

        page.locator("#focus-mode-toggle").click()
        assert not _sidebars_hidden(page), "Focus mode OFF failed to restore sidebars"
        assert_clean_page(tel, "T3_20")


def t3_21_calc6_hygiene_compaction_multiagent_combo(session: TestSession) -> None:
    with session.isolated_page() as (page, tel):
        goto_llm(page, session.base_url, "c2")
        mount = assert_lab_mounted(page, '.lab-mount[data-lab="calc-6"]', "calc-6")
        s_stable = capture_lab_snapshot(mount)
        # Toggle prefix mutation ON -> OFF
        _, s_mut = mutate_lab_and_assert_reactive(mount, "calc-6")
        assert s_mut["metrics_numbers"] != s_stable["metrics_numbers"]
        # Toggle back to stable
        toggled_back = toggle_checkbox_matching(mount, r"stable|mutat|prefix|bust|cache|稳定|前缀|破坏|失效")
        if not toggled_back:
            try:
                select_option_matching(mount, r"stable|append|稳定")
            except AssertionError:
                click_button_matching(mount, r"stable|稳定", required=False)
        # Also mutate turns / compaction
        changed2 = toggle_checkbox_matching(mount, r"compact|压缩|progressive|渐进")
        if not changed2:
            changed2 = mutate_range_or_number(mount)
        assert changed2, "Could not mutate secondary compaction/turns control in calc-6"
        s_final = capture_lab_snapshot(mount)
        assert not s_final["invalid_tokens"]
        assert_clean_page(tel, "T3_21")


def t3_22_react_stepper_ablation_mid_trajectory(session: TestSession) -> None:
    with session.isolated_page() as (page, tel):
        goto_llm(page, session.base_url, "c1")
        mount = assert_lab_mounted(page, '.lab-mount[data-lab="react-stepper"]', "react-stepper")
        click_button_matching(mount, r"next|下一|→|›", required=True)
        click_button_matching(mount, r"next|下一|→|›", required=True)
        mid_before = capture_lab_snapshot(mount)
        toggled = toggle_react_ablation(mount, required=True)
        assert toggled, "Missing ablation control in react-stepper"
        mid_after = capture_lab_snapshot(mount)
        assert mid_after["full_text"] != mid_before["full_text"], "Mid-step ablation had no visible effect"
        # Switch scenario if select exists, then step Prev/Next cleanly
        mutate_any_select(mount)
        click_button_matching(mount, r"next|下一|→|›", required=False)
        click_button_matching(mount, r"prev|上一|←|‹", required=False)
        assert not capture_lab_snapshot(mount)["invalid_tokens"]
        assert_clean_page(tel, "T3_22")


def t3_23_resume_banner_updates_to_latest_chapter(session: TestSession) -> None:
    with session.isolated_page() as (page, tel):
        goto_llm(page, session.base_url, "a2")
        goto_llm(page, session.base_url, "c3")
        # Navigate directly to bare /llm/ (empty hash, no intermediate #overview overwrite)
        page.goto(f"{session.base_url}/llm/", wait_until="domcontentloaded")
        wait_for_route_settled(page, expected_chapter="overview")
        banner = page.locator("#resume-banner")
        banner.wait_for(state="visible", timeout=4000)
        btxt = banner.inner_text()
        assert "C3" in btxt.upper() or "c3" in btxt.lower() or "MCP" in btxt or "协议" in btxt or "沙箱" in btxt, (
            f"#resume-banner did not reflect latest chapter C3: {btxt!r}"
        )
        click_resume_banner_cta(page, "c3")
        wait_for_route_settled(page, expected_chapter="c3")
        assert get_active_nav_chapters(page) == ["c3"]
        assert_clean_page(tel, "T3_23")


def t3_24_live_viewport_resize_desktop_mobile_desktop(session: TestSession) -> None:
    with session.isolated_page(viewport={"width": 1280, "height": 800}) as (page, tel):
        goto_llm(page, session.base_url, "a4")
        assert_lab_mounted(page, '.lab-mount[data-lab="calc-3"]', "calc-3")
        check_no_horizontal_overflow(page, "T3_24:desktop1")

        page.set_viewport_size({"width": 375, "height": 812})
        page.wait_for_timeout(100)
        check_no_horizontal_overflow(page, "T3_24:mobile")
        assert page.locator("#mobile-nav-toggle").is_visible()
        m_mob = assert_lab_mounted(page, '.lab-mount[data-lab="calc-3"]', "calc-3")
        mutate_lab_and_assert_reactive(m_mob, "calc-3")

        page.set_viewport_size({"width": 1280, "height": 800})
        page.wait_for_timeout(100)
        check_no_horizontal_overflow(page, "T3_24:desktop2")
        assert not _sidebars_hidden(page), "Desktop sidebars did not recover after mobile->desktop resize"
        assert_clean_page(tel, "T3_24")


def t3_25_reduced_motion_nav_toc_theme_labs(session: TestSession) -> None:
    with session.isolated_page(reduced_motion="reduce", color_scheme="light") as (page, tel):
        goto_llm(page, session.base_url, "overview")
        goto_llm(page, session.base_url, "b1")
        page.locator("#toc-list a").nth(2).click()
        set_theme_mode(page, "dark")
        mount = assert_lab_mounted(page, '.lab-mount[data-lab="calc-4"]', "calc-4")
        click_button_matching(mount, r"rope|yarn|位置", required=True)
        click_button_matching(mount, r"moe|rout|路由", required=True)
        assert not capture_lab_snapshot(mount)["invalid_tokens"]
        assert_clean_page(tel, "T3_25")


def t3_26_malformed_hash_fallback_into_lab_and_back(session: TestSession) -> None:
    with session.isolated_page() as (page, tel):
        goto_llm(page, session.base_url, "#unknown-xyz", expected_chapter="overview")
        page.locator('#chapter-nav a.nav-chapter[data-chapter="b4"]').click()
        wait_for_route_settled(page, expected_chapter="b4")
        mount = assert_lab_mounted(page, '.lab-mount[data-lab="calc-5"]', "calc-5")
        mutate_lab_and_assert_reactive(mount, "calc-5")
        page.go_back()
        wait_for_route_settled(page)
        assert_single_h1(page, "T3_26:back")
        assert_clean_page(tel, "T3_26")


# ---------------------------------------------------------------------------
# Tier 3 Registry (Exact 26 Tests: T3_01 - T3_26)
# ---------------------------------------------------------------------------

def get_tier3_tests() -> list[TestCase]:
    tests: list[TestCase] = [
        make_test(3, "T3_01_prefs_theme_font_focus_resume_reload", "Dark + Font L + Focus + Resume banner survive reload cleanly", t3_01_prefs_theme_font_focus_resume_reload),
        make_test(3, "T3_02_ai_coding_prefs_fallback_and_override", "Root ai-coding-prefs fallback works & /llm/ manual toggle overrides it", t3_02_ai_coding_prefs_fallback_and_override),
        make_test(3, "T3_03_search_slash_cjk_jump_sync", "/ CJK search '屋顶线' -> #a1 closes modal & syncs nav/TOC", t3_03_search_slash_cjk_jump_sync),
        make_test(3, "T3_04_search_button_gspo_into_calc5", "Search trigger 'GSPO' -> #b4 mounts & mutates calc-5", t3_04_search_button_gspo_into_calc5),
        make_test(3, "T3_05_search_esc_cancel_then_cross_track_jump", "Search Esc cancel keeps #a1, then 'CaMeL' jumps to #c4", t3_05_search_esc_cancel_then_cross_track_jump),
        make_test(3, "T3_06_calc1_dual_mode_a1_to_a3_isolation", "Dual-mode calc-1 isolates roofline (#a1) and kv (#a3) slots cleanly", t3_06_calc1_dual_mode_a1_to_a3_isolation),
        make_test(3, "T3_07_embedded_lab_to_labs_hub_7_tab_cycle", "Embedded #b2 calc-2 -> #labs all 7 tabs -> return #b2 with zero leaks", t3_07_embedded_lab_to_labs_hub_7_tab_cycle),
        make_test(3, "T3_08_calc4_subtabs_and_chapter_return", "calc-4 3 sub-tabs work across navigate-away (#b3) and return (#b1)", t3_08_calc4_subtabs_and_chapter_return),
        make_test(3, "T3_09_copy_code_details_and_optional_deep", "Copy-code button, thought-questions <details> & .optional-deep work together", t3_09_copy_code_details_and_optional_deep),
        make_test(3, "T3_10_pager_and_browser_history_sync", "Next/Prev pager + browser Back/Forward keep hash, title, nav & TOC in sync", t3_10_pager_and_browser_history_sync),
        make_test(3, "T3_11_scroll_progress_and_toc_scrollspy", "Scrolling #a1 advances #reading-progress-bar & shifts #toc-list .active", t3_11_scroll_progress_and_toc_scrollspy),
        make_test(3, "T3_12_toc_anchor_click_scroll_and_context", "Clicking #toc-list heading scrolls #b2 smoothly without changing route", t3_12_toc_anchor_click_scroll_and_context),
        make_test(3, "T3_13_mobile_drawer_c1_react_stepper_dark", "Mobile 375px drawer auto-closes into #c1 react-stepper + dark mode", t3_13_mobile_drawer_c1_react_stepper_dark),
        make_test(3, "T3_14_mobile_diagram_scroll_font_l_dark", "Mobile 375px Font L + Dark keeps .diagram-scroll legible with zero overflow", t3_14_mobile_diagram_scroll_font_l_dark),
        make_test(3, "T3_15_cross_page_root_llm_trending_roundtrip", "Full cross-page / -> /llm/#a4 -> / -> /trending/ -> / round trip", t3_15_cross_page_root_llm_trending_roundtrip),
        make_test(3, "T3_16_dark_mode_all_7_labs_contrast_no_purple", "Dark mode across all 7 #labs tabs has zero purple (232°-305°) & visible SVG text", t3_16_dark_mode_all_7_labs_contrast_no_purple),
        make_test(3, "T3_17_light_dark_diagram_css_tokens_reactivity", "Light<->Dark toggle updates --diag-* tokens & SVG fills on a1, b1, c1", t3_17_light_dark_diagram_css_tokens_reactivity),
        make_test(3, "T3_18_deeplink_fresh_load_then_search_jump", "Fresh deep-link #b4/<slug> + '/' search jump to #c4", t3_18_deeplink_fresh_load_then_search_jump),
        make_test(3, "T3_19_rapid_15_route_and_lab_tab_stress", "Rapid 15-route sweep + double 7-tab lab switch leaves zero errors/duplicates", t3_19_rapid_15_route_and_lab_tab_stress),
        make_test(3, "T3_20_focus_mode_persists_across_pager_and_search", "Focus mode stays active across pager Next and search jump, then restores", t3_20_focus_mode_persists_across_pager_and_search),
        make_test(3, "T3_21_calc6_hygiene_compaction_multiagent_combo", "calc-6 prefix mutation, restoration & compaction/turns combine cleanly", t3_21_calc6_hygiene_compaction_multiagent_combo),
        make_test(3, "T3_22_react_stepper_ablation_mid_trajectory", "react-stepper mid-trajectory ablation toggle & scenario switch stay clean", t3_22_react_stepper_ablation_mid_trajectory),
        make_test(3, "T3_23_resume_banner_updates_to_latest_chapter", "#resume-banner tracks latest chapter (#c3 over #a2) and resumes it", t3_23_resume_banner_updates_to_latest_chapter),
        make_test(3, "T3_24_live_viewport_resize_desktop_mobile_desktop", "Dynamic 1280->375->1280 resize transitions layout & calc-3 cleanly", t3_24_live_viewport_resize_desktop_mobile_desktop),
        make_test(3, "T3_25_reduced_motion_nav_toc_theme_labs", "prefers-reduced-motion works across nav, TOC click, theme & calc-4 tabs", t3_25_reduced_motion_nav_toc_theme_labs),
        make_test(3, "T3_26_malformed_hash_fallback_into_lab_and_back", "Malformed hash fallback -> sidebar #b4 -> calc-5 -> Back recovers cleanly", t3_26_malformed_hash_fallback_into_lab_and_back),
    ]
    assert len(tests) == 26, f"Expected exactly 26 Tier 3 tests, got {len(tests)}"
    return tests
