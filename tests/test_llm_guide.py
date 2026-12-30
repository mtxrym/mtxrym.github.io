"""大模型工程教学站 (/llm/) 结构、契约与 CI 安全性单元测试（纯 Python 标准库）。"""

import ast
from decimal import Decimal, ROUND_HALF_EVEN, ROUND_HALF_UP
from html.parser import HTMLParser
import json
from pathlib import Path
import re
import shutil
import subprocess
import sys
import unittest


ROOT = Path(__file__).resolve().parents[1]
LLM_DIR = ROOT / "llm"
LLM_JS_DIR = LLM_DIR / "js"

ROOT_JS_FILES = [
    "app.js",
    "sw.js",
    "trending/trending.js",
]

EXPECTED_JS_ORDER = [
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
]

CORE_CHAPTER_FILES = {
    "content-foundations.js": ("f1", "f2", "f3"),
    "content-infra.js": ("a1", "a2", "a3"),
    "content-infra-2.js": ("a4", "a5", "a6"),
    "content-infra-3.js": ("a7", "a8"),
    "content-training.js": ("b1", "b2", "b3"),
    "content-training-2.js": ("b4", "b5", "b6"),
    "content-training-3.js": ("b7", "b8"),
    "content-agent.js": ("c1", "c2", "c3"),
    "content-agent-2.js": ("c4", "c5", "c6"),
    "content-agent-3.js": ("c7", "c8"),
}

FOUNDATION_CHAPTER_IDS = frozenset({"f1", "f2", "f3"})

CORE_ANATOMY_CLASSES = [
    "reading-guide",
    "problem-opener",
    "diagram-scroll",
    "tech-diagram",
    "code-block",
    "pitfall-box",
    "cheatsheet-box",
    "cheatsheet-table",
    "chapter-summary",
    "thought-questions",
    "ref-list",
]

V2_CORE_ANATOMY_CLASSES = [
    "formula-card",
    "formula-legend",
    "runbook-box",
    "runbook-table",
    "code-tabs",
    "compare-grid",
    "step-timeline",
    "optional-deep",
    "cross-link",
]

FORBIDDEN_STUB_MARKERS = [
    "M1 占位",
    "M2 深度扩展",
    "M3 深度扩展",
    "M4 深度扩展",
    "即将补充",
]

EXPECTED_CHAPTER_LAB_SLOTS = {
    "f1": [("lab-sampling", "")],
    "f2": [("lab-kv-trace", "")],
    "f3": [("calc-1", "starter")],
    "a1": [("calc-1", "roofline")],
    "a2": [],
    "a3": [("calc-1", "kv")],
    "a4": [("calc-3", ""), ("calc-7", "")],
    "a5": [("calc-8", "")],
    "a6": [],
    "a7": [],
    "a8": [],
    "b1": [("calc-4", "")],
    "b2": [("calc-2", "")],
    "b3": [],
    "b4": [("calc-5", "")],
    "b5": [],
    "b6": [],
    "b7": [("calc-2", "peft")],
    "b8": [],
    "c1": [("react-stepper", "")],
    "c2": [("calc-6", "")],
    "c3": [],
    "c4": [],
    "c5": [],
    "c6": [("calc-9", "")],
    "c7": [("lab-rag", "")],
    "c8": [],
}

EXPECTED_CHAPTER_LABS = {
    cid: [lab_id for lab_id, _ in slots]
    for cid, slots in EXPECTED_CHAPTER_LAB_SLOTS.items()
}

EXPECTED_REACT_SCENARIO_IDS = [
    "basic-tool-call-101",
    "oom-kv-regression",
    "pr-prompt-injection",
    "mcp-rugpull-saga",
    "interleaved-cliff-compaction",
]

V1_LAB_IDS = [
    "calc-1",
    "calc-2",
    "calc-3",
    "calc-4",
    "calc-5",
    "calc-6",
    "react-stepper",
]

V2_LAB_IDS = [
    "calc-7",
    "calc-8",
    "calc-9",
]

V3_LAB_IDS = [
    "lab-sampling",
    "lab-kv-trace",
    "lab-rag",
]

EXPECTED_LAB_IDS = [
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
]

EXPECTED_CALC_FUNCTIONS = [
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

REQUIRED_SHELL_IDS = [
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

V2_REQUIRED_SHELL_IDS = [
    "diagram-lightbox",
    "lightbox-stage",
    "lightbox-caption",
    "lightbox-close",
    "search-track-filters",
]

REQUIRED_MANIFEST_IDS = [
    "overview",
    "f1",
    "f2",
    "f3",
    "a1",
    "a2",
    "a3",
    "a4",
    "a5",
    "a6",
    "a7",
    "a8",
    "b1",
    "b2",
    "b3",
    "b4",
    "b5",
    "b6",
    "b7",
    "b8",
    "c1",
    "c2",
    "c3",
    "c4",
    "c5",
    "c6",
    "c7",
    "c8",
    "labs",
    "references",
]

REQUIRED_DIAG_TOKENS = [
    "--diag-bg",
    "--diag-ink",
    "--diag-line",
    "--diag-blue",
    "--diag-green",
    "--diag-amber",
    "--diag-coral",
    "--diag-slate",
    "--diag-blue-stroke",
    "--diag-green-stroke",
    "--diag-amber-stroke",
    "--diag-coral-stroke",
]

V3_REQUIRED_TRACK_TOKENS = [
    "--track-foundations",
    "--track-foundations-ink",
    "--track-foundations-soft",
]

REQUIRED_CSS_CLASSES = [
    ".chapter-meta-bar",
    ".reading-guide",
    ".problem-opener",
    ".diagram-scroll",
    ".tech-diagram",
    ".diagram-caption",
    ".math-block",
    ".code-block",
    ".data-table-wrap",
    ".data-table",
    ".callout",
    ".callout-info",
    ".callout-warn",
    ".pitfall-box",
    ".cheatsheet-box",
    ".chapter-summary",
    ".thought-questions",
    ".optional-deep",
    ".ref-list",
    ".badge-track",
    ".badge-diff",
    ".lab-mount",
    ".lab-card",
    ".lab-controls",
    ".lab-metrics",
    ".lab-viz",
    ".lab-tabs",
]

V2_REQUIRED_CSS_CLASSES = [
    ".chapter-tldr",
    ".formula-card",
    ".formula-header",
    ".formula-tag",
    ".formula-expr",
    ".formula-legend",
    ".formula-intuition",
    ".compare-grid",
    ".compare-col",
    ".step-timeline",
    ".step-item",
    ".code-tabs",
    ".code-tablist",
    ".code-tab-panel",
    ".runbook-box",
    ".runbook-table",
    ".deep-derivation",
    ".deep-runbook",
    ".deep-spec",
    ".cross-link",
    ".mobile-toc",
    ".toc-progress",
    ".chapter-mastery-btn",
    ".search-filter-chip",
]

V3_REQUIRED_CSS_CLASSES = [
    ".optional-primer",
    ".primer-badge",
    ".optional-primer-body",
    ".tldr-prereq-link",
    ".sidebar-route-panel",
    ".sidebar-route-select",
    ".sidebar-global-progress",
    ".route-banner",
    ".route-card-actions",
    ".route-activate-btn",
    ".glossary-result-item",
    ".glossary-level-badge",
    ".lab-tier-filters",
    ".lab-tier-chip",
    ".lab-guide-box",
    ".lab-diff-badge",
]

FORBIDDEN_CDN_HOSTS = [
    "cdn.jsdelivr.net",
    "unpkg.com",
    "cdnjs.cloudflare.com",
    "fonts.googleapis.com",
    "fonts.gstatic.com",
    "polyfill.io",
]

FORBIDDEN_PURPLE_HEX = [
    "#4f46e5",
    "#8b93ff",
    "#7c3aed",
    "#a855f7",
    "#c084fc",
    "#ddcde8",
]


_VOID_HTML_TAGS = frozenset({
    "area",
    "base",
    "br",
    "col",
    "embed",
    "hr",
    "img",
    "input",
    "link",
    "meta",
    "param",
    "source",
    "track",
    "wbr",
})
_CJK_RE = re.compile(r"[\u4e00-\u9fff\u3400-\u4dbf]")
_CJK_SKIP_TAGS = frozenset({"svg", "script", "style", "noscript", "template"})
_CJK_SKIP_CLASSES = frozenset({"lab-mount", "sr-only"})
_OPTIONAL_DEEP_TYPES = frozenset({"deep-derivation", "deep-runbook", "deep-spec"})
_CSS_COMMENT_RE = re.compile(r"/\*.*?(?:\*/|$)", flags=re.DOTALL)
_CSS_IMPORTANT_RE = re.compile(r"\s*!\s*important\s*$", flags=re.IGNORECASE)
_CSS_OPACITY_RE = re.compile(
    r"^([+-]?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)(?:e[+-]?[0-9]+)?)\s*(%)?$"
)
_CSS_FONT_SIZE_RE = re.compile(
    r"^([+-]?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)(?:e[+-]?[0-9]+)?)\s*([a-z%]*)$"
)
_SVG_FONT_SIZE_RE = re.compile(
    r"^(\+?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)(?:e[+-]?[0-9]+)?)\s*(px|pt|pc|in|cm|mm|q|rem|em|%)?$"
)


def _is_hidden_inline_style(style: str) -> bool:
    """Return True if an inline style hides text from visual presentation."""
    if not style:
        return False
    cleaned_style = _CSS_COMMENT_RE.sub("", style)
    for decl in cleaned_style.split(";"):
        if ":" not in decl:
            continue
        prop, val = decl.split(":", 1)
        prop = prop.strip().lower()
        val = _CSS_IMPORTANT_RE.sub("", val).strip().lower()
        if prop == "display" and val == "none":
            return True
        if prop == "visibility" and val in ("hidden", "collapse"):
            return True
        if prop == "opacity":
            m_op = _CSS_OPACITY_RE.fullmatch(val)
            if m_op:
                op_val = float(m_op.group(1))
                if m_op.group(2) == "%":
                    op_val /= 100.0
                if op_val < 0.05:
                    return True
        if prop == "font-size":
            m_fs = _CSS_FONT_SIZE_RE.fullmatch(val)
            if m_fs:
                num = float(m_fs.group(1))
                unit = m_fs.group(2)
                if num <= 0.0:
                    return True
                if unit in ("", "px"):
                    px_val = num
                elif unit == "pt":
                    px_val = num * (96.0 / 72.0)
                elif unit in ("rem", "em", "pc"):
                    px_val = num * 16.0
                elif unit == "%":
                    px_val = num * 0.16
                elif unit == "in":
                    px_val = num * 96.0
                elif unit == "cm":
                    px_val = num * (96.0 / 2.54)
                elif unit == "mm":
                    px_val = num * (96.0 / 25.4)
                elif unit == "q":
                    px_val = num * (96.0 / 101.6)
                else:
                    px_val = None
                if px_val is not None and px_val <= 1.0:
                    return True
    return False


def _parse_svg_font_size(raw: str, base_px: float = 16.0):
    """Parse SVG/CSS font-size value into px float (relative to base_px for em/%), or None."""
    if not raw:
        return None
    cleaned = _CSS_COMMENT_RE.sub("", raw)
    cleaned = _CSS_IMPORTANT_RE.sub("", cleaned).strip().lower()
    match = _SVG_FONT_SIZE_RE.fullmatch(cleaned)
    if not match:
        return None
    num = float(match.group(1))
    unit = match.group(2) or "px"
    if unit == "pt":
        return num * (96.0 / 72.0)
    if unit in ("rem", "pc"):
        return num * 16.0
    if unit == "em":
        return num * base_px
    if unit == "%":
        return num * (base_px / 100.0)
    if unit == "in":
        return num * 96.0
    if unit == "cm":
        return num * (96.0 / 2.54)
    if unit == "mm":
        return num * (96.0 / 25.4)
    if unit == "q":
        return num * (96.0 / 101.6)
    return num


def _extract_style_font_size(style: str, base_px: float = 16.0):
    """Extract numeric font-size in px from an inline CSS style string, if present."""
    if not style:
        return None
    cleaned_style = _CSS_COMMENT_RE.sub("", style)
    parsed = None
    parsed_important = False
    for decl in cleaned_style.split(";"):
        if ":" not in decl:
            continue
        prop, val = decl.split(":", 1)
        if prop.strip().lower() == "font-size":
            is_imp = bool(_CSS_IMPORTANT_RE.search(val))
            fs = _parse_svg_font_size(val, base_px=base_px)
            if fs is not None and (is_imp or not parsed_important):
                parsed = fs
                if is_imp:
                    parsed_important = True
    return parsed


class _HtmlCollector(HTMLParser):
    """Stdlib HTMLParser collecting tags, IDs, classes, CJK prose, and full v2 editorial anatomy."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.tags = []
        self.ids = []
        self.class_set = set()
        self.thought_question_details = 0
        self.ref_list_items = 0
        self.cjk_non_svg = 0
        self.svg_in_diagram_scroll = 0
        self.svg_text_font_sizes = []
        self.formula_card_count = 0
        self.formula_legend_count = 0
        self.math_block_count = 0
        self.runbook_box_count = 0
        self.runbook_table_count = 0
        self.runbook_rows = 0
        self.pitfall_li_count = 0
        self.code_block_lines = []
        self.bad_code_inner_tags = []
        self.code_tabs_count = 0
        self.code_tab_buttons = 0
        self.code_tab_panels = 0
        self.code_tab_groups = []
        self.optional_deep_count = 0
        self.optional_deep_untyped = 0
        self.lab_mounts = []
        self.bad_lab_mounts = []
        self.blank_missing_rel = []
        self.data_table_count = 0
        self.step_timeline_count = 0
        self.compare_grid_count = 0
        self.cross_link_count = 0
        self.internal_chapter_links = set()

        self._stack = []
        self._cjk_skip_depth = 0
        self._code_buf = None
        self._code_tag_seen = False

    def _has_ancestor(self, tag=None, cls=None) -> bool:
        for st_tag, st_classes, _, _ in self._stack:
            if tag is not None and st_tag != tag:
                continue
            if cls is not None and cls not in st_classes:
                continue
            return True
        return False

    def _inherited_svg_font_size(self):
        for _, _, _, st_meta in reversed(self._stack):
            if "svg_font_size" in st_meta:
                return st_meta["svg_font_size"]
        return None

    def handle_starttag(self, tag, attrs):
        t = tag.lower()
        attr_map = {k.lower(): (v if v is not None else "") for k, v in attrs}
        self.tags.append((t, attr_map))
        if "id" in attr_map and attr_map["id"]:
            self.ids.append(attr_map["id"])

        classes = attr_map.get("class", "").split()
        cls_set = frozenset(classes)
        self.class_set.update(cls_set)

        if self._code_buf is not None:
            if t != "code" or self._has_ancestor(tag="code") or self._code_tag_seen:
                self.bad_code_inner_tags.append(t)
            else:
                self._code_tag_seen = True

        if t == "details" and self._has_ancestor(cls="thought-questions"):
            self.thought_question_details += 1

        if t == "li":
            if self._has_ancestor(tag="ol", cls="ref-list") or self._has_ancestor(tag="ul", cls="ref-list"):
                self.ref_list_items += 1
            if self._has_ancestor(cls="pitfall-box"):
                self.pitfall_li_count += 1

        if t == "svg" and "tech-diagram" in cls_set and self._has_ancestor(cls="diagram-scroll"):
            self.svg_in_diagram_scroll += 1

        svg_effective_fs = None
        if t == "svg" or (t in ("g", "text", "tspan") and self._has_ancestor(tag="svg")):
            inherited_fs = self._inherited_svg_font_size()
            base_px = inherited_fs if inherited_fs is not None else 16.0
            style_fs = _extract_style_font_size(attr_map.get("style", ""), base_px=base_px)
            attr_fs = _parse_svg_font_size(attr_map.get("font-size", ""), base_px=base_px)
            svg_effective_fs = (
                style_fs
                if style_fs is not None
                else (attr_fs if attr_fs is not None else inherited_fs)
            )
            if t in ("text", "tspan") and svg_effective_fs is not None:
                self.svg_text_font_sizes.append(svg_effective_fs)

        if "formula-card" in cls_set:
            self.formula_card_count += 1
        if "formula-legend" in cls_set:
            self.formula_legend_count += 1
        if "math-block" in cls_set:
            self.math_block_count += 1
        if "runbook-box" in cls_set:
            self.runbook_box_count += 1
        if "runbook-table" in cls_set:
            self.runbook_table_count += 1
        if t == "table" and "data-table" in cls_set:
            self.data_table_count += 1
        if "step-timeline" in cls_set:
            self.step_timeline_count += 1
        if "compare-grid" in cls_set:
            self.compare_grid_count += 1
        if "cross-link" in cls_set:
            self.cross_link_count += 1

        if "code-tabs" in cls_set:
            self.code_tabs_count += 1
        if self._has_ancestor(cls="code-tabs"):
            is_tab_btn = t == "button" and attr_map.get("role", "").strip().lower() == "tab"
            is_tab_panel = "code-tab-panel" in cls_set
            if is_tab_btn or is_tab_panel:
                if is_tab_btn:
                    self.code_tab_buttons += 1
                if is_tab_panel:
                    self.code_tab_panels += 1
                for _, _, _, st_meta in reversed(self._stack):
                    if "code_tabs" in st_meta:
                        if is_tab_btn:
                            st_meta["code_tabs"]["buttons"] += 1
                        if is_tab_panel:
                            st_meta["code_tabs"]["panels"] += 1
                        break

        if t == "details" and "optional-deep" in cls_set:
            self.optional_deep_count += 1
            if not (cls_set & _OPTIONAL_DEEP_TYPES):
                self.optional_deep_untyped += 1

        has_lab_mount_cls = "lab-mount" in cls_set
        lab_id = attr_map.get("data-lab", "").strip()
        if has_lab_mount_cls and lab_id:
            self.lab_mounts.append((lab_id, attr_map.get("data-mode", "").strip()))
        elif has_lab_mount_cls or ("data-lab" in attr_map):
            self.bad_lab_mounts.append((t, attr_map.get("class", ""), attr_map.get("data-lab", "")))

        if t == "a":
            href = attr_map.get("href", "").strip()
            if attr_map.get("target", "").strip().lower() == "_blank":
                rel_tokens = set(attr_map.get("rel", "").lower().split())
                if not ({"noopener", "noreferrer"} <= rel_tokens):
                    self.blank_missing_rel.append(href)
            if href.startswith("#") and len(href) > 1:
                route = href[1:].split("/", 1)[0].strip().lower()
                if route:
                    self.internal_chapter_links.add(route)

        if t == "tbody":
            for st_tag, _, _, meta in reversed(self._stack):
                if st_tag == "table" and "rb_tbl" in meta:
                    meta["rb_tbl"]["has_tbody"] = True
                    break
        elif t == "tr":
            in_tbody = False
            for st_tag, _, _, meta in reversed(self._stack):
                if st_tag == "tbody":
                    in_tbody = True
                if st_tag == "table" and "rb_tbl" in meta:
                    meta["rb_tbl"]["all_rows"] += 1
                    if in_tbody:
                        meta["rb_tbl"]["tbody_rows"] += 1
                    break

        if t in _VOID_HTML_TAGS:
            return

        cjk_skip = (
            t in _CJK_SKIP_TAGS
            or bool(cls_set & _CJK_SKIP_CLASSES)
            or ("hidden" in attr_map)
            or (attr_map.get("aria-hidden", "").strip().lower() == "true")
            or _is_hidden_inline_style(attr_map.get("style", ""))
        )
        meta = {}
        if svg_effective_fs is not None and t in ("svg", "g", "text", "tspan"):
            meta["svg_font_size"] = svg_effective_fs
        if (
            t == "pre"
            and "code-block" in cls_set
            and not self._has_ancestor(cls="lab-mount")
            and self._code_buf is None
        ):
            self._code_buf = []
            self._code_tag_seen = False
            meta["is_code_block"] = True
        if t == "table" and self._has_ancestor(cls="runbook-box"):
            meta["rb_tbl"] = {"has_tbody": False, "tbody_rows": 0, "all_rows": 0}
        if "code-tabs" in cls_set:
            meta["code_tabs"] = {"buttons": 0, "panels": 0}

        if cjk_skip:
            self._cjk_skip_depth += 1
        self._stack.append((t, cls_set, cjk_skip, meta))

    def _pop_node(self):
        _, _, cjk_skip, meta = self._stack.pop()
        if cjk_skip:
            self._cjk_skip_depth -= 1
        if meta.get("is_code_block") and self._code_buf is not None:
            raw_code = "".join(self._code_buf)
            non_empty = sum(1 for line in raw_code.splitlines() if line.strip())
            self.code_block_lines.append(non_empty)
            self._code_buf = None
            self._code_tag_seen = False
        if "rb_tbl" in meta:
            tbl = meta["rb_tbl"]
            self.runbook_rows += tbl["tbody_rows"] if tbl["has_tbody"] else max(0, tbl["all_rows"] - 1)
        if "code_tabs" in meta:
            ct = meta["code_tabs"]
            self.code_tab_groups.append((ct["buttons"], ct["panels"]))

    def handle_endtag(self, tag):
        t = tag.lower()
        if t in _VOID_HTML_TAGS:
            return
        for idx in range(len(self._stack) - 1, -1, -1):
            if self._stack[idx][0] == t:
                while len(self._stack) > idx:
                    self._pop_node()
                break

    def handle_data(self, data):
        if self._cjk_skip_depth == 0:
            self.cjk_non_svg += len(_CJK_RE.findall(data))
        if self._code_buf is not None:
            self._code_buf.append(data)

    def close(self):
        super().close()
        while self._stack:
            self._pop_node()


def _parse_html(path: Path) -> _HtmlCollector:
    parser = _HtmlCollector()
    parser.feed(path.read_text(encoding="utf-8"))
    parser.close()
    return parser


class LLMGuideContractTest(unittest.TestCase):
    """验证 /llm/ 静态站点结构、接口契约、零 CDN、无紫暗色与 CI 脚本检查。"""

    def test_required_files_exist(self):
        expected_paths = [
            LLM_DIR / "index.html",
            LLM_DIR / "styles.css",
            *(LLM_JS_DIR / name for name in EXPECTED_JS_ORDER),
        ]
        for path in expected_paths:
            self.assertTrue(path.is_file(), f"缺少必需文件: {path}")
            content = path.read_text(encoding="utf-8")
            self.assertTrue(content.strip(), f"文件不应为空: {path}")

    def test_root_nav_and_subpage_backlink(self):
        root_parsed = _parse_html(ROOT / "index.html")
        root_anchors = [attrs for tag, attrs in root_parsed.tags if tag == "a"]

        nav_llm = [a for a in root_anchors if a.get("id") == "nav-llm-guide"]
        self.assertEqual(len(nav_llm), 1, "根 index.html 必须包含唯一 #nav-llm-guide 入口")
        self.assertIn("app-link", nav_llm[0].get("class", "").split())
        self.assertEqual(nav_llm[0].get("href"), "llm/")
        self.assertTrue(
            any(a.get("href") == "trending/" for a in root_anchors),
            "根 index.html 应保留原有 trending/ 导航入口",
        )

        llm_parsed = _parse_html(LLM_DIR / "index.html")
        llm_anchors = [attrs for tag, attrs in llm_parsed.tags if tag == "a"]
        back_links = [a for a in llm_anchors if a.get("id") == "back-to-home"]
        self.assertEqual(len(back_links), 1, "llm/index.html 必须包含唯一 #back-to-home 返回链接")
        self.assertEqual(back_links[0].get("href"), "../")

        icon_links = [
            attrs
            for tag, attrs in llm_parsed.tags
            if tag == "link" and attrs.get("rel") == "icon"
        ]
        self.assertTrue(
            any(l.get("href") == "../assets/icon.svg" for l in icon_links),
            "llm/index.html 必须使用相对路径引用 ../assets/icon.svg",
        )
        self.assertTrue((ROOT / "assets" / "icon.svg").is_file(), "缺少共享 favicon assets/icon.svg")

    def test_llm_html_shell_contract_ids(self):
        parsed = _parse_html(LLM_DIR / "index.html")
        id_set = set(parsed.ids)
        for req_id in REQUIRED_SHELL_IDS + V2_REQUIRED_SHELL_IDS:
            self.assertIn(req_id, id_set, f"llm/index.html 缺少契约 DOM ID: #{req_id}")

        self.assertEqual(
            len(parsed.ids),
            len(id_set),
            f"llm/index.html 存在重复 ID: {[i for i in parsed.ids if parsed.ids.count(i) > 1]}",
        )

        h1_tags = [tag for tag, _ in parsed.tags if tag == "h1"]
        self.assertEqual(len(h1_tags), 0, "llm/index.html 静态壳层不应包含 <h1>（由 app.js 按视图渲染唯一 <h1>）")

    def test_script_load_order_and_relative_assets(self):
        parsed = _parse_html(LLM_DIR / "index.html")

        stylesheets = [
            attrs.get("href", "")
            for tag, attrs in parsed.tags
            if tag == "link" and attrs.get("rel") == "stylesheet"
        ]
        self.assertTrue(
            any(href in ("styles.css", "./styles.css") for href in stylesheets),
            "llm/index.html 必须通过相对路径引入 styles.css",
        )

        scripts = [
            attrs
            for tag, attrs in parsed.tags
            if tag == "script" and attrs.get("src")
        ]
        normalized_names = []
        for s in scripts:
            src = s["src"]
            self.assertFalse(
                src.startswith(("http://", "https://", "//", "/")),
                f"脚本必须使用相对路径: {src}",
            )
            self.assertIn("defer", s, f"模块脚本必须带 defer 属性: {src}")
            resolved = (LLM_DIR / src).resolve()
            self.assertTrue(resolved.is_file(), f"引用的本地脚本不存在: {src}")
            normalized_names.append(resolved.name)

        self.assertEqual(
            normalized_names,
            EXPECTED_JS_ORDER,
            f"脚本加载顺序必须严格匹配契约: {EXPECTED_JS_ORDER}",
        )

        for tag, attrs in parsed.tags:
            for key in ("href", "src"):
                val = attrs.get(key, "")
                if not val or val.startswith(("#", "http://", "https://", "mailto:")):
                    continue
                resolved = (LLM_DIR / val).resolve()
                self.assertTrue(
                    resolved.exists(),
                    f"llm/index.html 引用的本地路径不存在: <{tag} {key}={val!r}>",
                )

    def test_zero_external_cdn_and_anti_fouc_prefs(self):
        files_to_scan = [
            LLM_DIR / "index.html",
            LLM_DIR / "styles.css",
            *(LLM_JS_DIR / name for name in EXPECTED_JS_ORDER),
        ]
        for path in files_to_scan:
            text = path.read_text(encoding="utf-8").lower()
            for host in FORBIDDEN_CDN_HOSTS:
                self.assertNotIn(host, text, f"检测到禁止的外部 CDN 引用 ({host}) 于 {path}")

        css_text = (LLM_DIR / "styles.css").read_text(encoding="utf-8")
        self.assertIsNone(
            re.search(r"@import\b", css_text, flags=re.IGNORECASE),
            "llm/styles.css 禁止使用 @import 引入外部样式",
        )
        self.assertIsNone(
            re.search(r"url\(\s*['\"]?\s*(?:https?:|//)", css_text, flags=re.IGNORECASE),
            "llm/styles.css 禁止引用外部 http/https/protocol-relative url() 资源",
        )

        parsed_html = _parse_html(LLM_DIR / "index.html")
        for tag, attrs in parsed_html.tags:
            if tag == "link":
                href = attrs.get("href", "").strip().lower()
                self.assertFalse(
                    href.startswith(("http://", "https://", "//")),
                    f"llm/index.html <link> 禁止外部 URL: {href}",
                )
            elif tag == "script":
                src = attrs.get("src", "").strip().lower()
                self.assertFalse(
                    src.startswith(("http://", "https://", "//")),
                    f"llm/index.html <script> 禁止外部 URL: {src}",
                )

        html_text = (LLM_DIR / "index.html").read_text(encoding="utf-8")
        self.assertIn("llm-guide:prefs", html_text, "Anti-FOUC 脚本必须读取 llm-guide:prefs")
        self.assertIn("ai-coding-prefs", html_text, "Anti-FOUC 脚本必须支持回退读取首页 ai-coding-prefs")

    def test_css_contract_tokens_and_no_purple_on_dark(self):
        css = (LLM_DIR / "styles.css").read_text(encoding="utf-8")

        self.assertIn("@media (prefers-color-scheme: dark)", css)
        self.assertIn(":root:not([data-theme='light'])", css)
        self.assertIn(":root[data-theme='dark']", css)

        for token in REQUIRED_DIAG_TOKENS + V3_REQUIRED_TRACK_TOKENS:
            self.assertIn(token, css, f"llm/styles.css 缺少契约图示/轨道变量: {token}")

        for cls in REQUIRED_CSS_CLASSES + V2_REQUIRED_CSS_CLASSES + V3_REQUIRED_CSS_CLASSES:
            self.assertIn(cls, css, f"llm/styles.css 缺少契约组件样式类: {cls}")

        purple_scan_paths = [
            LLM_DIR / "styles.css",
            LLM_DIR / "index.html",
            *(LLM_JS_DIR / name for name in EXPECTED_JS_ORDER),
        ]
        for scan_path in purple_scan_paths:
            scan_lower = scan_path.read_text(encoding="utf-8").lower()
            rel_path = scan_path.relative_to(ROOT)
            for hex_color in FORBIDDEN_PURPLE_HEX:
                self.assertNotIn(hex_color, scan_lower, f"{rel_path} 禁止使用紫色色值: {hex_color}")

        self.assertIsNone(
            re.search(r"(?m)^\s*svg\s*\{", css),
            "llm/styles.css 禁止裸 svg { ... } 选择器（须限定为 svg.ui-icon 以防破坏技术架构图）",
        )

    def test_manifest_routes_and_bojie_li_attribution(self):
        registry_text = (LLM_JS_DIR / "data-registry.js").read_text(encoding="utf-8")
        for route_id in REQUIRED_MANIFEST_IDS:
            self.assertRegex(
                registry_text,
                rf"id\s*:\s*['\"]{re.escape(route_id)}['\"]",
                f"data-registry.js 缺少路由清单项: {route_id}",
            )

        overview_text = (LLM_JS_DIR / "content-overview.js").read_text(encoding="utf-8")
        self.assertRegex(overview_text, r"id\s*:\s*['\"]overview['\"]")
        self.assertRegex(overview_text, r"id\s*:\s*['\"]references['\"]")
        self.assertIn("https://github.com/bojieli/ai-agent-book", overview_text)
        self.assertIn("https://github.com/bojieli/ai-infra-book", overview_text)
        self.assertNotIn("<h1", overview_text.lower(), "章节 HTML 片段内不应包含 <h1>")

    def test_js_syntax_with_node_if_available(self):
        node_bin = shutil.which("node")
        if not node_bin:
            self.skipTest("node 未安装，跳过 JS 语法检查")
        all_js_paths = [
            *(ROOT / rel for rel in ROOT_JS_FILES),
            *(LLM_JS_DIR / name for name in EXPECTED_JS_ORDER),
        ]
        self.assertEqual(len(all_js_paths), 20, "仓库全量 JS 语法检查应覆盖全部 20 个脚本文件（3 根脚本 + 17 /llm/js）")
        for path in all_js_paths:
            self.assertTrue(path.is_file(), f"待检查的 JS 文件不存在: {path}")
            proc = subprocess.run(
                [node_bin, "--check", str(path)],
                capture_output=True,
                text=True,
                check=False,
            )
            self.assertEqual(
                proc.returncode,
                0,
                f"node --check 失败 ({path}): {proc.stderr or proc.stdout}",
            )

    def test_ci_workflow_checks_all_llm_scripts(self):
        ci_text = (ROOT / ".github" / "workflows" / "ci.yml").read_text(encoding="utf-8")
        self.assertIn(
            "python -m unittest discover -s tests -t .",
            ci_text,
            ".github/workflows/ci.yml 必须保留 stdlib 单元测试命令",
        )
        for rel in ROOT_JS_FILES:
            expected_cmd = f"node --check {rel}"
            self.assertIn(
                expected_cmd,
                ci_text,
                f".github/workflows/ci.yml 缺少主站脚本检查命令: {expected_cmd}",
            )
        for js_file in sorted(LLM_JS_DIR.glob("*.js")):
            expected_cmd = f"node --check llm/js/{js_file.name}"
            self.assertIn(
                expected_cmd,
                ci_text,
                f".github/workflows/ci.yml 缺少脚本检查命令: {expected_cmd}",
            )

    def test_overview_headings_order_and_unique_ids(self):
        """验证 content-overview.js 各章节片段零 <h1>、无跳级（h1→h3）且每个 <h2>/<h3> 具备唯一 id。"""
        overview_text = (LLM_JS_DIR / "content-overview.js").read_text(encoding="utf-8")
        self.assertNotIn("<code>O(N<sup>2</sup>)</code>", overview_text)

        template_blocks = re.findall(
            r"var\s+(overviewHtml|referencesHtml)\s*=\s*\[(.*?)\]\.join\(\s*['\"]\\n['\"]\s*\);",
            overview_text,
            flags=re.DOTALL,
        )
        self.assertEqual(
            [name for name, _ in template_blocks],
            ["overviewHtml", "referencesHtml"],
            "应能解析 overviewHtml 与 referencesHtml 两个章节模板",
        )

        for name, block in template_blocks:
            literals = re.findall(r"'((?:\\.|[^'\\])*)'", block)
            html_fragment = "\n".join(literals)
            collector = _HtmlCollector()
            collector.feed(html_fragment)
            collector.close()

            headings = [
                (int(tag[1]), attrs.get("id", ""))
                for tag, attrs in collector.tags
                if re.fullmatch(r"h[1-6]", tag)
            ]
            self.assertTrue(headings, f"{name} 应包含至少一个章节小节标题")

            seen_ids = set()
            prev_level = 1  # 页面唯一 <h1> 由 app.js 渲染
            saw_h2 = False
            for level, hid in headings:
                self.assertNotEqual(level, 1, f"{name} 章节模板内禁止包含 <h1>")
                if level == 2:
                    saw_h2 = True
                if level == 3:
                    self.assertTrue(saw_h2, f"{name} 禁止在首个 <h2> 之前出现 <h3>（WCAG 1.3.1 跳级）")
                self.assertLessEqual(
                    level,
                    prev_level + 1,
                    f"{name} 出现标题层级跳跃: h{prev_level} -> h{level} (id={hid!r})",
                )
                prev_level = level
                if level in (2, 3):
                    self.assertTrue(hid, f"{name} 存在缺少 id 的 <h{level}>")
                    self.assertNotIn(hid, seen_ids, f"{name} 存在重复标题 id: {hid}")
                    seen_ids.add(hid)

    def test_css_scroll_and_overflow_regressions(self):
        """防止回归双重 scroll-padding-top、全局 html smooth scroll、非法 ARIA 选择器与移动端提示溢出。"""
        css = (LLM_DIR / "styles.css").read_text(encoding="utf-8")
        self.assertNotIn(
            "scroll-padding-top",
            css,
            "llm/styles.css 不得在 html 上重复设置 scroll-padding-top（仅保留 h2/h3 的 scroll-margin-top）",
        )
        self.assertIsNone(
            re.search(r"scroll-behavior\s*:\s*smooth", css),
            "llm/styles.css 不得在 html 上设置全局 scroll-behavior: smooth（以免破坏跨章瞬时回顶）",
        )
        self.assertIn("scroll-margin-top:", css)
        self.assertNotIn(
            ".search-result-link[aria-selected",
            css,
            "llm/styles.css 应通过 .search-item[aria-selected='true'] .search-result-link 匹配选中态",
        )
        self.assertIn(".route-notice > span", css)
        self.assertRegex(css, r"\.search-empty\s*\{[^}]*overflow-wrap\s*:\s*anywhere")
        self.assertRegex(css, r"\.main-content\s*\{[^}]*scroll-margin-top\s*:\s*var\(--header-h\)")
        self.assertIn("html.search-open", css)
        self.assertIn("html.nav-open", css)
        self.assertIn("html.lightbox-open", css)
        self.assertNotIn("body.search-open", css)
        self.assertNotIn("body.lightbox-open", css)
        self.assertIsNone(
            re.search(r"body\.(?:nav|lightbox)-open\s*\{\s*overflow\s*:\s*hidden", css),
            "滚动锁必须施加在 html.* 上，不得对 body 设置 overflow: hidden 以免破坏 position: sticky",
        )

    def test_null_prototype_maps_and_aria_guards(self):
        """验证 app.js 与 data-registry.js 使用 Object.create(null) 查找表并符合 WAI-ARIA 1.2。"""
        app_text = (LLM_JS_DIR / "app.js").read_text(encoding="utf-8")
        self.assertRegex(app_text, r"var\s+VALID_IDS\s*=\s*Object\.create\(null\)")
        self.assertRegex(app_text, r"var\s+COLLAPSIBLE_TRACKS\s*=\s*Object\.create\(null\)")
        self.assertIn("Object.prototype.hasOwnProperty.call(guide.labs, labId)", app_text)
        self.assertNotIn("a.setAttribute('aria-selected'", app_text)
        self.assertNotIn("link.setAttribute('aria-selected'", app_text)
        self.assertIn("emptyLi.setAttribute('role', 'presentation')", app_text)

        registry_text = (LLM_JS_DIR / "data-registry.js").read_text(encoding="utf-8")
        self.assertIn("Object.create(null)", registry_text)
        self.assertIn("__proto__", registry_text)
        self.assertIn("constructor", registry_text)

    def _assert_chapter_headings_valid(self, label: str, html_fragment: str):
        collector = _HtmlCollector()
        collector.feed(html_fragment)
        collector.close()

        headings = [
            (int(tag[1]), attrs.get("id", ""))
            for tag, attrs in collector.tags
            if re.fullmatch(r"h[1-6]", tag)
        ]
        self.assertTrue(headings, f"{label} 应包含至少一个章节小节标题")

        seen_ids = set()
        prev_level = 1  # 页面唯一 <h1> 由 app.js 渲染
        saw_h2 = False
        for level, hid in headings:
            self.assertNotEqual(level, 1, f"{label} 章节模板内禁止包含 <h1>")
            if level == 2:
                saw_h2 = True
            if level == 3:
                self.assertTrue(saw_h2, f"{label} 禁止在首个 <h2> 之前出现 <h3>（WCAG 1.3.1 跳级）")
            self.assertLessEqual(
                level,
                prev_level + 1,
                f"{label} 出现标题层级跳跃: h{prev_level} -> h{level} (id={hid!r})",
            )
            prev_level = level
            if level in (2, 3):
                self.assertTrue(hid, f"{label} 存在缺少 id 的 <h{level}>")
                self.assertNotIn(hid, seen_ids, f"{label} 存在重复标题 id: {hid}")
                seen_ids.add(hid)
        return collector

    def test_all_eighteen_core_chapters_non_stub_static(self):
        """纯 Python 静态校验全部 27 篇核心章节（F1–F3 / A1–A8 / B1–B8 / C1–C8，分布在 10 个内容文件）为完整 v3 实现且零 M1 占位残留。"""
        for filename, chapter_ids in CORE_CHAPTER_FILES.items():
            text = (LLM_JS_DIR / filename).read_text(encoding="utf-8")
            min_file_len = 180_000 if len(chapter_ids) >= 3 else 120_000
            self.assertGreater(
                len(text),
                min_file_len,
                f"{filename} 长度过短（低于 v3 全量深度下界 {min_file_len}）: {len(text)}",
            )
            self.assertIn("registerChapters", text, f"{filename} 必须通过 registerChapters 注册章节")
            self.assertNotIn("<h1", text.lower(), f"{filename} 章节片段内不应包含 <h1>")
            for marker in FORBIDDEN_STUB_MARKERS:
                self.assertNotIn(
                    marker,
                    text,
                    f"{filename} 不得残留 M1 占位/待补标记: {marker!r}",
                )
            for cid in chapter_ids:
                self.assertRegex(
                    text,
                    rf"id\s*:\s*['\"]{re.escape(cid)}['\"]",
                    f"{filename} 缺少章节注册: {cid}",
                )
                for expected_lab, expected_mode in EXPECTED_CHAPTER_LAB_SLOTS[cid]:
                    self.assertIn(
                        f'data-lab="{expected_lab}"',
                        text,
                        f"{filename} ({cid}) 缺少嵌入式实验室挂载点 data-lab={expected_lab!r}",
                    )
                    if expected_mode:
                        self.assertIn(
                            f'data-mode="{expected_mode}"',
                            text,
                            f"{filename} ({cid}) 缺少嵌入式实验室模式 data-mode={expected_mode!r}",
                        )
            for cls in CORE_ANATOMY_CLASSES + V2_CORE_ANATOMY_CLASSES:
                self.assertIn(cls, text, f"{filename} 缺少 v2/v3 标准章节组件类: .{cls}")

        for filename in EXPECTED_JS_ORDER:
            js_text = (LLM_JS_DIR / filename).read_text(encoding="utf-8")
            for marker in FORBIDDEN_STUB_MARKERS:
                self.assertNotIn(
                    marker,
                    js_text,
                    f"llm/js/{filename} 不得残留 M1 占位/待补标记: {marker!r}",
                )

        agent_text = (LLM_JS_DIR / "content-agent.js").read_text(encoding="utf-8")
        self.assertIn(
            '<code>"},\\\\n  "</code>',
            agent_text,
            "content-agent.js C1 内联 <code> 中的 \\n 必须双重转义以展示字面量 \\n",
        )

    def test_calc_engine_and_labs_non_stub_static(self):
        """纯 Python 静态校验 calc-engine.js、labs.js、labs-v2.js 与 labs-v3.js 为完整 v3 实现并具备次正规数安全下界。"""
        calc_text = (LLM_JS_DIR / "calc-engine.js").read_text(encoding="utf-8")
        self.assertGreater(len(calc_text), 200_000, "calc-engine.js 应为完整 v3 数学引擎实现（> 200,000 字符）")
        self.assertIn("module.exports", calc_text, "calc-engine.js 必须暴露 Node UMD module.exports")
        self.assertRegex(calc_text, r"ready\s*:\s*true\b", "calc-engine.js 必须声明 ready: true")
        self.assertIsNone(
            re.search(r"ready\s*:\s*false\b", calc_text),
            "calc-engine.js 不得残留 stub 的 ready: false",
        )
        for symbol in (
            "GPU_PRESETS",
            "MODEL_PRESETS",
            "INTERCONNECT_PRESETS",
            "REACT_SCENARIOS",
            "SAMPLING_PRESETS",
            "RAG_PROVIDER_PRESETS",
            *EXPECTED_CALC_FUNCTIONS,
        ):
            self.assertIn(symbol, calc_text, f"calc-engine.js 缺少契约导出符号: {symbol}")

        resolve_gpu_match = re.search(
            r"function\s+resolveGpu\s*\(gpuInput\)\s*\{(.*?)\n  \}",
            calc_text,
            flags=re.DOTALL,
        )
        self.assertIsNotNone(resolve_gpu_match, "calc-engine.js 缺少 resolveGpu 函数")
        resolve_gpu_body = resolve_gpu_match.group(1)
        self.assertIn(
            "1e-6",
            resolve_gpu_body,
            "resolveGpu 必须对自定义正数 GPU 参数施加 1e-6 安全下界以防次正规数溢出",
        )
        self.assertGreaterEqual(
            resolve_gpu_body.count("clamp("),
            10,
            "resolveGpu 应对全部物理规格字段使用 clamp(..., 1e-6, ...)",
        )

        labs_text = (LLM_JS_DIR / "labs.js").read_text(encoding="utf-8")
        self.assertGreater(len(labs_text), 150_000, "labs.js 应为完整 v3 交互实验室实现（> 150,000 字符）")
        for lab_id in V1_LAB_IDS:
            self.assertRegex(
                labs_text,
                rf"registerLab\(\s*['\"]{re.escape(lab_id)}['\"]",
                f"labs.js 缺少实验室注册: {lab_id}",
            )
        self.assertIn("guide.renderLabsHub =", labs_text, "labs.js 必须注册 guide.renderLabsHub")
        self.assertIn("lab-tier-filters", labs_text, "labs.js renderLabsHub 必须提供难度分层筛选条 .lab-tier-filters")
        self.assertIn("lab-guide-box", labs_text, "labs.js 必须提供引导实验框 .lab-guide-box")
        self.assertNotIn("7 个第一性原理", labs_text, "labs.js 应动态读取 catalog.length，不得硬编码 '7 个第一性原理'")
        self.assertNotIn("全部 7 个实验室", labs_text, "labs.js 应动态读取 catalog.length，不得硬编码 '全部 7 个实验室'")

        labs_v2_text = (LLM_JS_DIR / "labs-v2.js").read_text(encoding="utf-8")
        self.assertGreater(len(labs_v2_text), 50_000, "labs-v2.js 应包含 Calc 7–9 生产级完整实现（> 50,000 字符）")
        for lab_id in V2_LAB_IDS:
            self.assertRegex(
                labs_v2_text,
                rf"registerLab\(\s*['\"]{re.escape(lab_id)}['\"]",
                f"labs-v2.js 缺少 v2 实验室注册: {lab_id}",
            )
        for fn_name in ("calcSpeculativeDecoding", "calcCollectiveComm", "calcAgentReliabilityAndEval"):
            self.assertIn(fn_name, labs_v2_text, f"labs-v2.js 必须直连 CalcEngine.{fn_name}")
        self.assertNotIn("M5 将对接", labs_v2_text, "labs-v2.js 不得残留 M1 占位提示")
        self.assertNotIn("min-width:680px", labs_v2_text, "labs-v2.js 不得使用 min-width:680px")
        self.assertNotIn("min-width:700px", labs_v2_text, "labs-v2.js 不得使用 min-width:700px")

        labs_v3_text = (LLM_JS_DIR / "labs-v3.js").read_text(encoding="utf-8")
        self.assertGreater(len(labs_v3_text), 40_000, "labs-v3.js 应包含 Lab 0A/0B/11 完整实现（> 40,000 字符）")
        for lab_id in V3_LAB_IDS:
            self.assertRegex(
                labs_v3_text,
                rf"registerLab\(\s*['\"]{re.escape(lab_id)}['\"]",
                f"labs-v3.js 缺少 v3 实验室注册: {lab_id}",
            )
        for fn_name in ("calcSamplingDistribution", "calcPrefillDecodeTrace", "calcRagVsLongContext"):
            self.assertIn(fn_name, labs_v3_text, f"labs-v3.js 必须直连 CalcEngine.{fn_name}")
        self.assertGreaterEqual(
            len(re.findall(r'<svg\s+class="tech-diagram"', labs_v3_text)),
            3,
            "labs-v3.js 的 Lab 0A/0B/11 须包含 >= 3 个声明 class=\"tech-diagram\" 的 SVG",
        )
        self.assertIn("lab-guide-box", labs_v3_text, "labs-v3.js 必须包含 .lab-guide-box 引导提示")
        self.assertNotIn('<h3 class="lab-title">', labs_v3_text, "labs-v3.js 应使用 <p class=\"lab-title\"> 与 labs.js 保持一致")
        self.assertNotIn("min-width:680px", labs_v3_text, "labs-v3.js 不得使用 min-width:680px")
        self.assertNotIn("min-width:700px", labs_v3_text, "labs-v3.js 不得使用 min-width:700px")

    def test_runtime_chapters_labs_and_umd_exports_with_node(self):
        """通过单次 Node 进程校验全部 29 篇注册章节（含原始注册元数据一致性与 v3 深度解剖）、13 个实验室、UMD 导出、黄金冒烟值与全量次正规数安全。"""
        node_bin = shutil.which("node")
        if not node_bin:
            self.skipTest("node 未安装，跳过 Node 运行期契约校验")

        node_script = r"""
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = process.argv[1];
const jsDir = path.join(root, 'llm', 'js');
const ctx = { window: {}, globalThis: null, console };
ctx.globalThis = ctx.window;

// Load data-registry.js first, then instrument registerChapter BEFORE loading content-*.js
// so raw pre-merge chapter metadata is captured without data-registry.js fallback masking drift.
vm.runInNewContext(
  fs.readFileSync(path.join(jsDir, 'data-registry.js'), 'utf8'),
  ctx,
  { filename: 'data-registry.js' }
);
const G = ctx.window.LLMGuide;
const rawChaptersMeta = {};
const origRegisterChapter = G.registerChapter;
G.registerChapter = function (chapterObj) {
  if (chapterObj && typeof chapterObj === 'object' && typeof chapterObj.id === 'string') {
    const cid = chapterObj.id.trim().toLowerCase();
    rawChaptersMeta[cid] = {
      id: chapterObj.id,
      code: chapterObj.code,
      track: chapterObj.track,
      title: chapterObj.title,
      subtitle: chapterObj.subtitle,
      difficulty: chapterObj.difficulty,
      readMinutes: chapterObj.readMinutes,
      roles: Array.isArray(chapterObj.roles) ? chapterObj.roles.slice() : chapterObj.roles,
      prerequisites: Array.isArray(chapterObj.prerequisites) ? chapterObj.prerequisites.slice() : chapterObj.prerequisites,
      keyTakeaways: Array.isArray(chapterObj.keyTakeaways) ? chapterObj.keyTakeaways.slice() : chapterObj.keyTakeaways,
    };
  }
  return origRegisterChapter.call(this, chapterObj);
};

for (const fname of [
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
  'calc-engine.js',
  'labs.js',
  'labs-v2.js',
  'labs-v3.js',
]) {
  const code = fs.readFileSync(path.join(jsDir, fname), 'utf8');
  vm.runInNewContext(code, ctx, { filename: fname });
}

const chaptersHtml = {};
const chaptersMeta = {};
for (const cid of Object.keys(G.chapters)) {
  const c = G.chapters[cid] || {};
  chaptersHtml[cid] = String(c.html || '');
  chaptersMeta[cid] = {
    keyTakeaways: Array.isArray(c.keyTakeaways) ? c.keyTakeaways : [],
    roles: Array.isArray(c.roles) ? c.roles : [],
    readMinutes: Number(c.readMinutes) || 0,
    prerequisites: Array.isArray(c.prerequisites) ? c.prerequisites : [],
  };
}

const manifestMeta = {};
const manifestEmbeddedLabs = {};
for (const m of (G.manifest || [])) {
  manifestMeta[m.id] = {
    id: m.id,
    code: m.code,
    track: m.track,
    title: m.title,
    subtitle: m.subtitle,
    difficulty: m.difficulty,
    readMinutes: m.readMinutes,
    roles: Array.isArray(m.roles) ? m.roles : [],
  };
  manifestEmbeddedLabs[m.id] = Array.isArray(m.embeddedLabs)
    ? m.embeddedLabs.map((item) => [String((item && item.id) || ''), String((item && item.mode) || '')])
    : [];
}

const umdRegistry = require(path.join(jsDir, 'data-registry.js'));
const CE = require(path.join(jsDir, 'calc-engine.js'));

const smokeRoof = CE.calcRooflineAndMemory({
  gpu: 'h100_sxm',
  model: 'deepseek_v3',
  weightPrecision: 'bf16',
  kvPrecision: 'bf16',
  seqLen: 131072,
});
const smokeAgent = CE.calcAgentContextEconomics({});

const subGpu = {
  id: 'subnormal_test',
  name: 'Subnormal Test GPU',
  hbmGB: Number.MIN_VALUE,
  hbmRawGB: Number.MIN_VALUE,
  hbmBwTBps: Number.MIN_VALUE,
  bf16DenseTflops: Number.MIN_VALUE,
  fp8DenseTflops: Number.MIN_VALUE,
  fp4DenseTflops: Number.MIN_VALUE,
  supportsFp4: true,
  sparseTflops: {
    bf16: Number.MIN_VALUE,
    fp8: Number.MIN_VALUE,
    fp4: Number.MIN_VALUE,
  },
  nvlinkBwGBps: Number.MIN_VALUE,
  nvlinkUnidirGBps: Number.MIN_VALUE,
  tdpW: Number.MIN_VALUE,
};

const subResults = {
  c1: CE.calcRooflineAndMemory({ gpu: subGpu, model: 'llama3_70b', weightPrecision: 'fp4', kvPrecision: 'nvfp4' }),
  c2: CE.calcParallelism5D({ gpu: subGpu, model: 'llama3_70b', activationCheckpointing: 'selective_attn', ppSchedule: 'zb2p' }),
  c2Peft: CE.calcParallelism5D({ gpu: subGpu, model: 'llama3_8b', worldSize: 1, tp: 1, pp: 1, cp: 1, trainingMode: 'qlora', loraRank: Number.MIN_VALUE }),
  c3: CE.calcPDDisaggregation({ gpu: subGpu, model: 'llama3_70b', arrivalRate: 1e12, kvTransferMode: 'layer_pipelined', prefixOffloadTier: 'rdma_mooncake', prefixHitRate: 0.8 }),
  c4: CE.calcAttentionRoPEMoE({ model: 'deepseek_v3', seqLen: Number.MIN_VALUE, d_c: Number.MIN_VALUE, numExperts: Number.MIN_VALUE, topK: Number.MIN_VALUE, capacityFactor: Number.MIN_VALUE, zipfSkew: Number.MIN_VALUE, ropeBase: Number.MIN_VALUE, scaleFactor: Number.MIN_VALUE }),
  c5: CE.calcReasoningRL({ epsLow: Number.MIN_VALUE, epsHigh: Number.MIN_VALUE, epsHighDapo: Number.MIN_VALUE, cispoRatio: Number.MIN_VALUE, klBeta: Number.MIN_VALUE, logPiRefOverPiTheta: Number.MIN_VALUE, rolloutLogpDrift: Number.MIN_VALUE, tisCap: Number.MIN_VALUE, rollouts: [{ id: 's1', reward: Number.MIN_VALUE, length: Number.MIN_VALUE, baseRatio: Number.MIN_VALUE, outlierCount: Number.MIN_VALUE, outlierRatio: Number.MIN_VALUE }, { id: 's2', reward: 1, length: Number.MIN_VALUE, baseRatio: Number.MIN_VALUE, outlierCount: 0, outlierRatio: Number.MIN_VALUE }] }),
  c6: CE.calcAgentContextEconomics({ turns: Number.MIN_VALUE, systemTokens: Number.MIN_VALUE, toolSchemaTokens: Number.MIN_VALUE, stepTokens: Number.MIN_VALUE, outPerTurn: Number.MIN_VALUE, windowMax: Number.MIN_VALUE, priceIn: Number.MIN_VALUE, priceCache: Number.MIN_VALUE, priceOut: Number.MIN_VALUE, mutateEvery: Number.MIN_VALUE, cacheModel: 'openai_gpt6', compactionEnabled: true, compactionMode: 'lazysweep' }),
  c7: CE.calcSpeculativeDecoding({ gpu: subGpu, model: 'deepseek_v3', batchSize: Number.MIN_VALUE, seqLen: Number.MIN_VALUE, gamma: Number.MIN_VALUE, alpha: Number.MIN_VALUE, draftCostRatio: Number.MIN_VALUE, numGpus: Number.MIN_VALUE, computeUtil: Number.MIN_VALUE, memBwUtil: Number.MIN_VALUE }),
  c8a: CE.calcCollectiveComm({ collective: 'allreduce', ranks: Number.MIN_VALUE, messageMB: Number.MIN_VALUE, computeWindowMs: Number.MIN_VALUE }),
  c8b: CE.calcCollectiveComm({ collective: 'alltoall', ranks: Number.MIN_VALUE, messageMB: Number.MIN_VALUE, computeWindowMs: Number.MIN_VALUE }),
  c9: CE.calcAgentReliabilityAndEval({ stepSemanticAcc: Number.MIN_VALUE, stepSyntaxErr: Number.MIN_VALUE, stepsPerTask: Number.MIN_VALUE, trialsK: Number.MIN_VALUE, costPerRun: Number.MIN_VALUE, targetSla: Number.MIN_VALUE, tp: Number.MIN_VALUE, fp: Number.MIN_VALUE, fn: Number.MIN_VALUE, tn: Number.MIN_VALUE, unlabeledJudgePassRate: Number.MIN_VALUE }),
  lab0a: CE.calcSamplingDistribution({ temperature: Number.MIN_VALUE, topK: Number.MIN_VALUE, topP: Number.MIN_VALUE, minP: Number.MIN_VALUE, repetitionPenalty: Number.MIN_VALUE }),
  lab0b: CE.calcPrefillDecodeTrace({ modelKey: 'llama3_8b', promptLen: Number.MIN_VALUE, decodeStep: Number.MIN_VALUE, batchSize: Number.MIN_VALUE }),
  lab11: CE.calcRagVsLongContext({ corpusDocs: Number.MIN_VALUE, avgDocTokens: Number.MIN_VALUE, chunkTokens: Number.MIN_VALUE, overlapRatio: Number.MIN_VALUE, topK: Number.MIN_VALUE, queriesPerDay: Number.MIN_VALUE }),
};

const badLeaves = [];
function scan(val, p) {
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) badLeaves.push(p + '=' + String(val));
  } else if (typeof val === 'string') {
    if (/\b(?:NaN|Infinity)\b/.test(val)) badLeaves.push(p + '=' + val.slice(0, 80));
  } else if (Array.isArray(val)) {
    for (let i = 0; i < val.length; i++) scan(val[i], p + '[' + i + ']');
  } else if (val && typeof val === 'object') {
    for (const k of Object.keys(val)) scan(val[k], p + '.' + k);
  }
}
scan(subResults, 'subnormal');

process.stdout.write(JSON.stringify({
  registryVersion: G.version,
  calcVersion: CE.version,
  chapterIds: Object.keys(G.chapters),
  chaptersHtml,
  chaptersMeta,
  rawChaptersMeta,
  manifestMeta,
  manifestEmbeddedLabs,
  labIds: Object.keys(G.labs).filter((k) => typeof G.labs[k] === 'function'),
  hasRenderLabsHub: typeof G.renderLabsHub === 'function',
  umdRegistryManifestLen: Array.isArray(umdRegistry.manifest) ? umdRegistry.manifest.length : -1,
  umdRegistryLabCatalogLen: Array.isArray(umdRegistry.labCatalog) ? umdRegistry.labCatalog.length : -1,
  umdCalcReady: CE.ready === true,
  gpuPresets: Object.keys(CE.GPU_PRESETS || {}),
  modelPresets: Object.keys(CE.MODEL_PRESETS || {}),
  interconnectPresets: Object.keys(CE.INTERCONNECT_PRESETS || {}),
  reactScenarioCount: Array.isArray(CE.REACT_SCENARIOS) ? CE.REACT_SCENARIOS.length : -1,
  reactScenarioIds: Array.isArray(CE.REACT_SCENARIOS) ? CE.REACT_SCENARIOS.map((s) => s.id) : [],
  calcFnTypes: Object.fromEntries([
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
  ].map((k) => [k, typeof CE[k]])),
  smoke: {
    h100Ridge: smokeRoof.hardware.ridgePoint,
    dsv3MlaKv: smokeRoof.kv.bytesPerToken,
    agentTotalInput: smokeAgent.active.totalInputTokens,
    agentHitRatePct: smokeAgent.active.hitRatePct,
    agentCostMult: smokeAgent.multipliers.costMultiplier,
  },
  subnormalBadLeaves: badLeaves,
}));
"""
        proc = subprocess.run(
            [node_bin, "-e", node_script, str(ROOT)],
            capture_output=True,
            text=True,
            check=False,
            timeout=25,
        )
        self.assertEqual(
            proc.returncode,
            0,
            f"Node 运行期契约脚本执行失败: {proc.stderr or proc.stdout}",
        )
        data = json.loads(proc.stdout)

        self.assertEqual(data["registryVersion"], "3.0.0", "data-registry.js 版本号必须为 3.0.0")
        self.assertEqual(data["calcVersion"], "3.0.0", "calc-engine.js 版本号必须为 3.0.0")

        expected_chapters = [cid for cid in REQUIRED_MANIFEST_IDS if cid != "labs"]
        core_chapter_ids = set(EXPECTED_CHAPTER_LAB_SLOTS.keys())
        self.assertEqual(
            set(data["chapterIds"]),
            set(expected_chapters),
            f"注册章节集合不匹配: {data['chapterIds']}",
        )
        self.assertEqual(
            set(data["rawChaptersMeta"].keys()),
            set(expected_chapters),
            "原始 registerChapter 捕获章节集合不完整",
        )

        valid_route_set = set(REQUIRED_MANIFEST_IDS)
        for cid in expected_chapters:
            raw_meta = data["rawChaptersMeta"][cid]
            man_meta = data["manifestMeta"][cid]
            for field in ("id", "code", "track", "title", "subtitle", "difficulty", "readMinutes", "roles"):
                self.assertEqual(
                    raw_meta.get(field),
                    man_meta.get(field),
                    f"章节 {cid} 原始注册元数据与 data-registry.js manifest 漂移 ({field}): raw={raw_meta.get(field)!r} vs manifest={man_meta.get(field)!r}",
                )

            html_fragment = data["chaptersHtml"][cid]
            if cid in FOUNDATION_CHAPTER_IDS:
                min_len = 45_000
            elif cid in EXPECTED_CHAPTER_LABS:
                min_len = 60_000
            else:
                min_len = 30_000
            self.assertGreaterEqual(
                len(html_fragment),
                min_len,
                f"章节 {cid} HTML 过短（低于 v3 下界 {min_len}）: {len(html_fragment)}",
            )
            collector = self._assert_chapter_headings_valid(f"chapter:{cid}", html_fragment)
            self.assertEqual(
                collector.blank_missing_rel,
                [],
                f"章节 {cid} 存在缺少 rel='noopener noreferrer' 的 target='_blank' 链接: {collector.blank_missing_rel}",
            )
            self.assertEqual(
                collector.bad_lab_mounts,
                [],
                f"章节 {cid} 存在不完整的 .lab-mount / data-lab 挂载声明: {collector.bad_lab_mounts}",
            )

            if cid in EXPECTED_CHAPTER_LABS:
                meta = data["chaptersMeta"][cid]
                min_cjk = 5_000 if cid in FOUNDATION_CHAPTER_IDS else 9_000
                self.assertGreaterEqual(
                    collector.cjk_non_svg,
                    min_cjk,
                    f"章节 {cid} 非 SVG 可见中文正文低于下限 {min_cjk:,} 字: {collector.cjk_non_svg}",
                )
                self.assertGreaterEqual(len(meta["keyTakeaways"]), 3, f"章节 {cid} 须提供 >= 3 条 keyTakeaways")
                for idx, takeaway in enumerate(meta["keyTakeaways"]):
                    self.assertIsInstance(takeaway, str, f"章节 {cid} keyTakeaways[{idx}] 须为字符串")
                    self.assertGreaterEqual(
                        len(takeaway.strip()),
                        10,
                        f"章节 {cid} keyTakeaways[{idx}] 过短: {takeaway!r}",
                    )
                min_prereqs = 1 if cid == "f1" else 2
                self.assertGreaterEqual(len(meta["prerequisites"]), min_prereqs, f"章节 {cid} 须提供 >= {min_prereqs} 条 prerequisites")
                for idx, prereq in enumerate(meta["prerequisites"]):
                    if isinstance(prereq, dict):
                        lbl = prereq.get("label", "")
                        href = prereq.get("href", "")
                        self.assertIsInstance(lbl, str, f"章节 {cid} prerequisites[{idx}].label 须为字符串")
                        self.assertTrue(lbl.strip(), f"章节 {cid} prerequisites[{idx}].label 不得为空")
                        self.assertIsInstance(href, str, f"章节 {cid} prerequisites[{idx}].href 须为字符串")
                        self.assertTrue(href.startswith("#"), f"章节 {cid} prerequisites[{idx}].href 须以 # 开头: {href!r}")
                        target_route = href[1:].split("/", 1)[0].strip().lower()
                        self.assertIn(target_route, valid_route_set, f"章节 {cid} prerequisites[{idx}] 指向非法路由: {href!r}")
                    else:
                        self.assertIsInstance(prereq, str, f"章节 {cid} prerequisites[{idx}] 须为字符串或 {{label, href}} 对象")
                        self.assertTrue(prereq.strip(), f"章节 {cid} prerequisites[{idx}] 不得为空")
                self.assertTrue(meta["roles"], f"章节 {cid} 须提供非空 roles")
                if cid in FOUNDATION_CHAPTER_IDS:
                    self.assertGreaterEqual(meta["readMinutes"], 15, f"章节 {cid} readMinutes 须 >= 15: {meta['readMinutes']}")
                    self.assertLessEqual(meta["readMinutes"], 20, f"章节 {cid} readMinutes 须 <= 20: {meta['readMinutes']}")
                else:
                    self.assertGreaterEqual(meta["readMinutes"], 24, f"章节 {cid} readMinutes 须 >= 24: {meta['readMinutes']}")
                    self.assertLessEqual(meta["readMinutes"], 35, f"章节 {cid} readMinutes 须 <= 35: {meta['readMinutes']}")

                for cls in CORE_ANATOMY_CLASSES + V2_CORE_ANATOMY_CLASSES:
                    self.assertIn(cls, collector.class_set, f"章节 {cid} 缺少 v2/v3 标准组件类: .{cls}")

                h2_ids = [
                    attrs.get("id", "")
                    for tag, attrs in collector.tags
                    if tag == "h2" and attrs.get("id")
                ]
                self.assertGreaterEqual(len(h2_ids), 5, f"章节 {cid} 须包含 >= 5 个带 id 的 <h2>")

                tech_svgs = [
                    attrs
                    for tag, attrs in collector.tags
                    if tag == "svg" and "tech-diagram" in attrs.get("class", "").split()
                ]
                self.assertGreaterEqual(
                    len(tech_svgs),
                    2,
                    f"章节 {cid} 必须包含 >= 2 张 svg.tech-diagram 技术架构图",
                )
                self.assertEqual(
                    collector.svg_in_diagram_scroll,
                    len(tech_svgs),
                    f"章节 {cid} 全部 svg.tech-diagram 必须嵌套在 .diagram-scroll 内 ({collector.svg_in_diagram_scroll}/{len(tech_svgs)})",
                )
                self.assertIn("var(--diag-", html_fragment, f"章节 {cid} 技术架构图必须使用主题响应变量 var(--diag-*)")
                for svg_attrs in tech_svgs:
                    self.assertTrue(svg_attrs.get("viewbox"), f"章节 {cid} SVG 缺少 viewBox")
                    self.assertEqual(svg_attrs.get("role"), "img", f"章节 {cid} SVG 缺少 role='img'")
                    self.assertGreaterEqual(len(svg_attrs.get("aria-label", "")), 6, f"章节 {cid} SVG aria-label 过短")
                self.assertTrue(
                    collector.svg_text_font_sizes,
                    f"章节 {cid} SVG 缺少显式 <text font-size> 声明",
                )
                self.assertGreaterEqual(
                    min(collector.svg_text_font_sizes),
                    11.0,
                    f"章节 {cid} SVG <text> 存在小于 11px 的字号: min={min(collector.svg_text_font_sizes)}",
                )

                self.assertGreaterEqual(collector.formula_card_count, 2, f"章节 {cid} 须包含 >= 2 张 .formula-card")
                self.assertGreaterEqual(collector.formula_legend_count, 2, f"章节 {cid} 须包含 >= 2 组 .formula-legend")
                self.assertGreaterEqual(collector.runbook_box_count, 1, f"章节 {cid} 须包含 >= 1 个 .runbook-box")
                self.assertGreaterEqual(collector.runbook_table_count, 1, f"章节 {cid} 须包含 >= 1 张 .runbook-table")
                self.assertGreaterEqual(collector.runbook_rows, 4, f"章节 {cid} .runbook-box 排障行须 >= 4: {collector.runbook_rows}")
                self.assertGreaterEqual(collector.pitfall_li_count, 4, f"章节 {cid} .pitfall-box 误区条目须 >= 4: {collector.pitfall_li_count}")

                cb_lines = collector.code_block_lines
                self.assertGreaterEqual(len(cb_lines), 2, f"章节 {cid} 须包含 >= 2 个 .code-block 代码块")
                self.assertGreaterEqual(
                    sum(1 for n in cb_lines if n >= 20),
                    2,
                    f"章节 {cid} 须至少有 2 个 >= 20 行非空代码的 .code-block: {cb_lines}",
                )
                self.assertGreaterEqual(max(cb_lines), 25, f"章节 {cid} 最长 .code-block 须 >= 25 行: {cb_lines}")
                self.assertGreaterEqual(sum(cb_lines), 50, f"章节 {cid} 全部 .code-block 总行数须 >= 50: {cb_lines}")
                self.assertEqual(
                    collector.bad_code_inner_tags,
                    [],
                    f"章节 {cid} <pre class='code-block'> 内检测到未转义原始 HTML 标签: {collector.bad_code_inner_tags}",
                )

                self.assertGreaterEqual(collector.code_tabs_count, 1, f"章节 {cid} 须包含 >= 1 组 .code-tabs")
                self.assertEqual(
                    len(collector.code_tab_groups),
                    collector.code_tabs_count,
                    f"章节 {cid} .code-tabs 容器计数异常: groups={collector.code_tab_groups} vs count={collector.code_tabs_count}",
                )
                for tab_idx, (btns, panels) in enumerate(collector.code_tab_groups):
                    self.assertEqual(
                        btns,
                        panels,
                        f"章节 {cid} 第 {tab_idx + 1} 组 .code-tabs 标签按钮数 ({btns}) 与面板数 ({panels}) 不一致: {collector.code_tab_groups}",
                    )
                    self.assertGreaterEqual(
                        btns,
                        2,
                        f"章节 {cid} 第 {tab_idx + 1} 组 .code-tabs 须包含 >= 2 个切换标签页: {collector.code_tab_groups}",
                    )
                self.assertEqual(
                    collector.code_tab_buttons,
                    collector.code_tab_panels,
                    f"章节 {cid} .code-tabs 标签按钮数 ({collector.code_tab_buttons}) 与面板数 ({collector.code_tab_panels}) 不一致",
                )
                self.assertGreaterEqual(
                    collector.code_tab_buttons,
                    2,
                    f"章节 {cid} .code-tabs 须包含 >= 2 个切换标签页: {collector.code_tab_buttons}",
                )

                self.assertGreaterEqual(collector.optional_deep_count, 3, f"章节 {cid} 须包含 >= 3 个 details.optional-deep")
                self.assertEqual(
                    collector.optional_deep_untyped,
                    0,
                    f"章节 {cid} 存在缺少分类标签 (.deep-derivation/.deep-runbook/.deep-spec) 的 details.optional-deep: {collector.optional_deep_untyped}",
                )

                self.assertGreaterEqual(
                    collector.thought_question_details,
                    3,
                    f"章节 {cid} 思考题 (.thought-questions) 须包含 >= 3 个 <details>",
                )
                self.assertGreaterEqual(
                    collector.ref_list_items,
                    8,
                    f"章节 {cid} 参考文献 (.ref-list) 须包含 >= 8 条 <li>",
                )

                expected_slots = EXPECTED_CHAPTER_LAB_SLOTS[cid]
                manifest_slots = [tuple(pair) for pair in data["manifestEmbeddedLabs"][cid]]
                self.assertEqual(
                    collector.lab_mounts,
                    expected_slots,
                    f"章节 {cid} HTML .lab-mount (data-lab, data-mode) 挂载不匹配: {collector.lab_mounts} vs {expected_slots}",
                )
                self.assertEqual(
                    manifest_slots,
                    expected_slots,
                    f"章节 {cid} data-registry.js manifest.embeddedLabs 与契约不匹配: {manifest_slots} vs {expected_slots}",
                )
            elif cid == "overview":
                self.assertGreaterEqual(collector.svg_in_diagram_scroll, 2, "Module 0 overview 须包含 >= 2 张置于 .diagram-scroll 内的 svg.tech-diagram")
                self.assertTrue(collector.svg_text_font_sizes, "overview SVG 缺少显式 <text font-size>")
                self.assertGreaterEqual(min(collector.svg_text_font_sizes), 11.0, f"overview SVG <text> 存在小于 11px 的字号: {min(collector.svg_text_font_sizes)}")
                self.assertGreaterEqual(collector.data_table_count, 4, f"overview 关键数字矩阵 .data-table 须 >= 4: {collector.data_table_count}")
                self.assertGreaterEqual(collector.step_timeline_count, 1, "overview 须包含 >= 1 组 .step-timeline 单轮解剖时间轴")
                self.assertGreaterEqual(collector.formula_card_count, 1, "overview 须包含 >= 1 张 .formula-card")
                missing_overview_links = sorted(core_chapter_ids - collector.internal_chapter_links)
                self.assertEqual(
                    missing_overview_links,
                    [],
                    f"overview 导读/学习路线缺少指向核心章节的链接: {missing_overview_links}",
                )
            elif cid == "references":
                self.assertGreaterEqual(collector.ref_list_items, 20, f"references .ref-list 条目须 >= 20: {collector.ref_list_items}")
                self.assertGreaterEqual(len(collector.code_block_lines), 1, "references 须包含 >= 1 个 BibTeX .code-block")
                self.assertEqual(collector.bad_code_inner_tags, [], f"references 代码块含未转义 HTML 标签: {collector.bad_code_inner_tags}")
                missing_ref_backlinks = sorted(core_chapter_ids - collector.internal_chapter_links)
                self.assertEqual(
                    missing_ref_backlinks,
                    [],
                    f"references 缺少覆盖全部 27 篇核心章节的引用反链: {missing_ref_backlinks}",
                )

        self.assertEqual(set(data["labIds"]), set(EXPECTED_LAB_IDS))
        self.assertTrue(data["hasRenderLabsHub"], "labs.js 必须暴露函数 guide.renderLabsHub")
        self.assertEqual(data["umdRegistryManifestLen"], len(REQUIRED_MANIFEST_IDS))
        self.assertEqual(data["umdRegistryLabCatalogLen"], len(EXPECTED_LAB_IDS))
        self.assertTrue(data["umdCalcReady"], "CalcEngine UMD 必须导出 ready === true")
        self.assertEqual(
            set(data["gpuPresets"]),
            {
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
            },
        )
        self.assertEqual(
            set(data["modelPresets"]),
            {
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
            },
        )
        self.assertEqual(
            set(data["interconnectPresets"]),
            {
                "nvlink4_8gpu",
                "nvlink5_nvl72",
                "nvlink6_nvl72",
                "ib_ndr_400g",
                "ib_xdr_800g",
                "rocev2_400g_ecmp",
                "uec_800g_spray",
            },
        )
        self.assertEqual(data["reactScenarioCount"], 5)
        self.assertEqual(
            data["reactScenarioIds"],
            EXPECTED_REACT_SCENARIO_IDS,
            f"REACT_SCENARIOS 场景 ID 列表不匹配: {data['reactScenarioIds']}",
        )
        for fn_name in EXPECTED_CALC_FUNCTIONS:
            self.assertEqual(data["calcFnTypes"].get(fn_name), "function", f"CalcEngine.{fn_name} 须为函数")

        smoke = data["smoke"]
        self.assertAlmostEqual(smoke["h100Ridge"], 295.4, delta=0.2)
        self.assertEqual(smoke["dsv3MlaKv"], 70272)
        self.assertEqual(smoke["agentTotalInput"], 485000)
        self.assertAlmostEqual(smoke["agentHitRatePct"], 92.1, delta=0.2)
        self.assertAlmostEqual(smoke["agentCostMult"], 5.83, delta=0.02)
        self.assertEqual(
            data["subnormalBadLeaves"],
            [],
            f"全部 12+ 大计算器次正规数保护失效，出现非有限值: {data['subnormalBadLeaves'][:10]}",
        )

    def test_m6_app_polish_regressions(self):
        """验证 M6 Phase 1 app.js 三项打磨修复不回退（移动端抽屉关闭、精确编码检索加权、跨章未命中锚点回顶）。"""
        app_text = (LLM_JS_DIR / "app.js").read_text(encoding="utf-8")

        nav_search_match = re.search(
            r"function\s+navigateToSearchHref\s*\(href\)\s*\{(.*?)\n  \}",
            app_text,
            flags=re.DOTALL,
        )
        self.assertIsNotNone(nav_search_match, "app.js 缺少 navigateToSearchHref 函数")
        self.assertIn(
            "setDrawerOpen(false);",
            nav_search_match.group(1),
            "navigateToSearchHref 必须调用 setDrawerOpen(false) 以关闭移动端抽屉",
        )

        boost_match = re.search(
            r"if\s*\(\s*idL\s*===\s*term\s*\|\|\s*codeL\s*===\s*term\s*\)\s*termScore\s*\+=\s*(\d+)\s*;",
            app_text,
        )
        self.assertIsNotNone(boost_match, "app.js 缺少精确 id/code 搜索加权语句")
        self.assertGreaterEqual(
            int(boost_match.group(1)),
            320,
            "精确 id/code 搜索加权必须 >= 320（高于非精确单 term 理论上限 310）以保证 a2 排在 C3(A2A) 之前",
        )

        cross_slug_match = re.search(
            r"if\s*\(parsed\.slug\)\s*\{\s*var\s+targetSlug\s*=\s*parsed\.slug;(.*?)\n    \}\s*else\s*\{\s*scrollToTopInstant\(\);\s*updateScrollState\(\);\s*\}",
            app_text,
            flags=re.DOTALL,
        )
        self.assertIsNotNone(cross_slug_match, "app.js 缺少跨章 parsed.slug 处理块")
        cross_slug_body = cross_slug_match.group(1)
        self.assertIn("document.getElementById(targetSlug)", cross_slug_body)
        self.assertNotIn("querySelector", cross_slug_body, "跨章锚点查找不得使用 querySelector（防 CSS 元字符报错）")
        self.assertIn("dom.chapterContent.contains", cross_slug_body)
        self.assertRegex(
            cross_slug_body,
            r"else\s*\{\s*scrollToTopInstant\(\);\s*updateScrollState\(\);\s*\}",
            "跨章未命中子锚点时必须同步重置回顶并刷新滚动状态",
        )

    def test_sw_navigation_scoped_offline_fallback(self):
        """验证根 sw.js 离线兜底严格限定于 navigate 请求且按子站路径隔离（禁止向 /llm/ 或 JS 返回根 index.html）。"""
        sw_text = (ROOT / "sw.js").read_text(encoding="utf-8")
        self.assertIn("const CACHE = 'ai-coding-v2';", sw_text, "sw.js 须升级缓存版本至 ai-coding-v2 以清理旧 v1 缓存")
        self.assertIn("request.mode !== 'navigate'", sw_text, "sw.js 必须对非导航子资源禁止 HTML 兜底")
        self.assertIn("Response.error()", sw_text, "sw.js 对未缓存子资源或未缓存子站导航须返回 Response.error()")
        self.assertIn("./llm/index.html", sw_text, "sw.js 须为 /llm/ 导航单独匹配 ./llm/index.html")
        self.assertIn("./trending/index.html", sw_text, "sw.js 须为 /trending/ 导航单独匹配 ./trending/index.html")
        self.assertNotIn(
            "cached || caches.match('./index.html')",
            sw_text,
            "sw.js 不得对所有未命中缓存请求无条件回退根 ./index.html",
        )

    def test_tier5_internal_anchors_moe_ep_conservation_and_tofinite_with_node(self):
        """通过单次 Node 进程校验全部 29 章（30 路由）内部 #chapter/slug 锚点完整性、Calc 2 MoE+EP 守恒与 toFinite 边界。"""
        node_bin = shutil.which("node")
        if not node_bin:
            self.skipTest("node 未安装，跳过 Tier-5 Node 回归校验")

        node_script = r"""
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = process.argv[1];
const jsDir = path.join(root, 'llm', 'js');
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
const validIds = new Set(G.manifest.map((m) => m.id));
const validLabIds = new Set(G.labCatalog.map((l) => l.id));
const idMap = {};
for (const cid of Object.keys(G.chapters)) {
  const html = String((G.chapters[cid] && G.chapters[cid].html) || '');
  const ids = new Set();
  const reId = /\bid\s*=\s*["']([^"']+)["']/gi;
  let m;
  while ((m = reId.exec(html)) !== null) ids.add(m[1]);
  idMap[cid] = ids;
}

const brokenAnchors = [];
let checkedAnchors = 0;
for (const cid of Object.keys(G.chapters)) {
  const html = String((G.chapters[cid] && G.chapters[cid].html) || '');
  const reHref = /\bhref\s*=\s*["']#([^"']+)["']/gi;
  let m;
  while ((m = reHref.exec(html)) !== null) {
    checkedAnchors += 1;
    const raw = m[1];
    const slash = raw.indexOf('/');
    const head = (slash >= 0 ? raw.slice(0, slash) : raw).toLowerCase();
    const slug = slash >= 0 ? decodeURIComponent(raw.slice(slash + 1)) : '';
    if (validIds.has(head)) {
      if (slug) {
        if (head === 'labs') {
          if (!validLabIds.has(slug)) brokenAnchors.push(cid + '->#' + raw);
        } else if (!idMap[head] || !idMap[head].has(slug)) {
          brokenAnchors.push(cid + '->#' + raw);
        }
      }
    } else if (!idMap[cid] || !idMap[cid].has(raw)) {
      brokenAnchors.push(cid + '->#' + raw);
    }
  }
}

const CE = require(path.join(jsDir, 'calc-engine.js'));
const d1 = CE.calcParallelism5D({
  model: 'deepseek_v3', gpu: 'h200_sxm', worldSize: 512,
  tp: 1, pp: 8, cp: 1, ep: 64, microbatches: 32,
  zeroStage: 1, optimizer: 'adamw', ppSchedule: 'dualpipe',
});
const d3 = CE.calcParallelism5D({
  model: 'deepseek_v3', gpu: 'h200_sxm', worldSize: 512,
  tp: 1, pp: 8, cp: 1, ep: 64, microbatches: 32,
  zeroStage: 3, optimizer: 'adamw', ppSchedule: 'dualpipe',
});
const badEp = CE.calcParallelism5D({
  model: 'deepseek_v3', gpu: 'h200_sxm', worldSize: 64,
  tp: 8, pp: 8, cp: 1, ep: 64, zeroStage: 3, ppSchedule: '1f1b',
});
const c1Null = CE.calcRooflineAndMemory({ batchSize: null, promptLen: '', seqLen: '   ' });
const c6Null = CE.calcAgentContextEconomics({
  systemTokens: null, turns: '', priceIn: null, priceCache: 0, outPerTurn: '0',
});

process.stdout.write(JSON.stringify({
  checkedAnchors,
  brokenAnchors,
  d1OptGB: d1.memory.optimizerGB,
  d1StaticGB: d1.memory.totalStaticGB,
  d1Warns: d1.warnings.map((w) => w.code),
  d3ClusterParamsGB: d3.memory.paramsGB * 512,
  badEpWarns: badEp.warnings.map((w) => w.code),
  badEpShardedEp: badEp.inputs.shardedEp,
  badEpClusterParamsGB: badEp.memory.paramsGB * 64,
  c1NullBatch: c1Null.inputs.batchSize,
  c1NullPrompt: c1Null.inputs.promptLen,
  c6NullSys: c6Null.inputs.systemTokens,
  c6NullTurns: c6Null.inputs.turns,
  c6NullPriceIn: c6Null.inputs.priceIn,
  c6ZeroPriceCache: c6Null.inputs.priceCache,
  c6ZeroOutPerTurn: c6Null.inputs.outPerTurn,
}));
"""
        proc = subprocess.run(
            [node_bin, "-e", node_script, str(ROOT)],
            capture_output=True,
            text=True,
            check=False,
            timeout=20,
        )
        self.assertEqual(proc.returncode, 0, f"Node Tier-5 回归脚本失败: {proc.stderr or proc.stdout}")
        data = json.loads(proc.stdout)

        self.assertGreaterEqual(data["checkedAnchors"], 600, "应至少扫描到 600 条全站内部锚点链接")
        self.assertEqual(data["brokenAnchors"], [], f"存在断链的内部锚点: {data['brokenAnchors']}")

        self.assertEqual(data["d1Warns"], [])
        self.assertAlmostEqual(data["d1OptGB"], 31.453, delta=0.1)
        self.assertAlmostEqual(data["d1StaticGB"], 58.227, delta=0.1)
        self.assertAlmostEqual(data["d3ClusterParamsGB"], 2684.0, delta=1.0)

        self.assertIn("invalid_ep_topology", data["badEpWarns"])
        self.assertEqual(data["badEpShardedEp"], 8)
        self.assertAlmostEqual(data["badEpClusterParamsGB"], 1342.0, delta=1.0)

        self.assertEqual(data["c1NullBatch"], 32)
        self.assertEqual(data["c1NullPrompt"], 4096)
        self.assertEqual(data["c6NullSys"], 4000)
        self.assertEqual(data["c6NullTurns"], 20)
        self.assertAlmostEqual(data["c6NullPriceIn"], 3.0, delta=1e-9)
        self.assertEqual(data["c6ZeroPriceCache"], 0.0)
        self.assertEqual(data["c6ZeroOutPerTurn"], 0)

    def test_sw_node_vm_subpath_redirects_and_ignore_search(self):
        """在纯 Node VM 中验证 sw.js 于子路径部署 (/subpath/) 下的离线 302 规范重定向与 ignoreSearch 匹配。"""
        node_bin = shutil.which("node")
        if not node_bin:
            self.skipTest("node 未安装，跳过 sw.js Node VM 校验")

        node_script = r"""
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const swCode = fs.readFileSync(path.join(process.argv[1], 'sw.js'), 'utf8');
const listeners = Object.create(null);

const store = new Map([
  ['https://example.com/subpath/index.html', { status: 200, body: 'ROOT_HTML' }],
  ['https://example.com/subpath/llm/?utm=1', { status: 200, body: 'LLM_HTML' }],
  ['https://example.com/subpath/trending/?src=nav', { status: 200, body: 'TRENDING_HTML' }],
]);

const mockResponse = {
  error() { return { type: 'error', status: 0 }; },
  redirect(url, status) { return { type: 'redirect', status: status || 302, location: url }; },
};

const deletedCaches = [];
const mockCaches = {
  async match(req, opts) {
    const rawUrl = typeof req === 'string' ? req : req.url;
    const resolved = new URL(rawUrl, 'https://example.com/subpath/sw.js').href;
    if (store.has(resolved)) return store.get(resolved);
    if (opts && opts.ignoreSearch) {
      const target = new URL(resolved);
      for (const [k, v] of store.entries()) {
        const ku = new URL(k);
        if (ku.origin === target.origin && ku.pathname === target.pathname) {
          return v;
        }
      }
    }
    return undefined;
  },
  async open() {
    return { async put() {}, async addAll() {} };
  },
  async keys() { return ['ai-coding-v1', 'ai-coding-v2']; },
  async delete(k) { deletedCaches.push(k); return true; },
};

const ctx = {
  URL,
  Response: mockResponse,
  caches: mockCaches,
  fetch: () => Promise.reject(new Error('offline')),
  self: null,
};
ctx.self = {
  location: new URL('https://example.com/subpath/sw.js'),
  registration: { scope: 'https://example.com/subpath/' },
  addEventListener(type, fn) { listeners[type] = fn; },
  skipWaiting() {},
  clients: { claim() {} },
};
vm.runInNewContext(swCode, ctx, { filename: 'sw.js' });

async function dispatch(url, mode) {
  let out = null;
  listeners.fetch({
    request: { url, method: 'GET', mode: mode || 'navigate' },
    respondWith(p) { out = p; },
  });
  return await out;
}

(async () => {
  let activatePromise = Promise.resolve();
  listeners.activate({
    waitUntil(p) { activatePromise = p; },
  });
  await activatePromise;

  const results = {
    deletedCaches,
    llmNoSlash: await dispatch('https://example.com/subpath/llm', 'navigate'),
    llmNoSlashQuery: await dispatch('https://example.com/subpath/llm?ref=1', 'navigate'),
    llmNested: await dispatch('https://example.com/subpath/llm/foo/bar', 'navigate'),
    llmSlashIgnoreSearch: await dispatch('https://example.com/subpath/llm/', 'navigate'),
    llmIndexIgnoreSearch: await dispatch('https://example.com/subpath/llm/index.html', 'navigate'),
    trendingNoSlash: await dispatch('https://example.com/subpath/trending', 'navigate'),
    trendingNested: await dispatch('https://example.com/subpath/trending/a/b', 'navigate'),
    trendingSlash: await dispatch('https://example.com/subpath/trending/', 'navigate'),
    trendingFavUncached: await dispatch('https://example.com/subpath/trending/favorites.html', 'navigate'),
    missingJsSubresource: await dispatch('https://example.com/subpath/llm/js/missing.js', 'no-cors'),
    rootOffline: await dispatch('https://example.com/subpath/?utm=root', 'navigate'),
  };
  process.stdout.write(JSON.stringify(results));
})();
"""
        proc = subprocess.run(
            [node_bin, "-e", node_script, str(ROOT)],
            capture_output=True,
            text=True,
            check=False,
            timeout=20,
        )
        self.assertEqual(proc.returncode, 0, f"sw.js Node VM 校验失败: {proc.stderr or proc.stdout}")
        res = json.loads(proc.stdout)

        self.assertEqual(res["deletedCaches"], ["ai-coding-v1"])
        self.assertEqual(res["llmNoSlash"], {"type": "redirect", "status": 302, "location": "https://example.com/subpath/llm/"})
        self.assertEqual(res["llmNoSlashQuery"], {"type": "redirect", "status": 302, "location": "https://example.com/subpath/llm/?ref=1"})
        self.assertEqual(res["llmNested"], {"type": "redirect", "status": 302, "location": "https://example.com/subpath/llm/"})
        self.assertEqual(res["llmSlashIgnoreSearch"], {"status": 200, "body": "LLM_HTML"})
        self.assertEqual(res["llmIndexIgnoreSearch"], {"status": 200, "body": "LLM_HTML"})
        self.assertEqual(res["trendingNoSlash"], {"type": "redirect", "status": 302, "location": "https://example.com/subpath/trending/"})
        self.assertEqual(res["trendingNested"], {"type": "redirect", "status": 302, "location": "https://example.com/subpath/trending/"})
        self.assertEqual(res["trendingSlash"], {"status": 200, "body": "TRENDING_HTML"})
        self.assertEqual(res["trendingFavUncached"], {"type": "error", "status": 0})
        self.assertEqual(res["missingJsSubresource"], {"type": "error", "status": 0})
        self.assertEqual(res["rootOffline"], {"status": 200, "body": "ROOT_HTML"})

    def test_tier5_cycle2_calc_engine_regressions_with_node(self):
        """验证 Cycle 2 calc-engine 三项数学回归：hybrid_gdn 覆盖、FlashMLA d_c 缩放因子、microbatches 空白/布尔回退。"""
        node_bin = shutil.which("node")
        if not node_bin:
            self.skipTest("node 未安装，跳过 Cycle 2 calc-engine Node 校验")

        node_script = r"""
const path = require('path');
const CE = require(path.join(process.argv[1], 'llm', 'js', 'calc-engine.js'));

const llHyb = CE.calcRooflineAndMemory({ model: 'llama3_70b', attentionOverride: 'hybrid_gdn', seqLen: 131072, batchSize: 16 });
const dsHyb = CE.calcRooflineAndMemory({ model: 'deepseek_v3', attentionOverride: 'hybrid_gdn', seqLen: 131072, batchSize: 16 });
const qwHyb = CE.calcRooflineAndMemory({ model: 'qwen3_next_80b', seqLen: 131072, batchSize: 16 });

const fmla1024 = CE.calcAttentionRoPEMoE({ model: 'deepseek_v3', d_c: 1024, seqLen: 131072 }).attention.byId.flashmla_fp8;
const fmla256 = CE.calcAttentionRoPEMoE({ model: 'deepseek_v3', d_c: 256, seqLen: 131072 }).attention.byId.flashmla_fp8;
const fmla512 = CE.calcAttentionRoPEMoE({ model: 'deepseek_v3', d_c: 512, seqLen: 131072 }).attention.byId.flashmla_fp8;
const c1Custom1024 = CE.calcRooflineAndMemory({ model: { id: 'deepseek_v3', d_c: 1024 }, kvPrecision: 'fp8', seqLen: 131072 }).kv;

const mWs = CE.calcParallelism5D({ worldSize: 64, tp: 8, pp: 8, globalBatch: 1024, microBatch: 1, microbatches: '   ' }).inputs.microbatches;
const mFalse = CE.calcParallelism5D({ worldSize: 64, tp: 8, pp: 8, globalBatch: 1024, microBatch: 1, microbatches: false }).inputs.microbatches;
const mArr = CE.calcParallelism5D({ worldSize: 64, tp: 8, pp: 8, globalBatch: 1024, microBatch: 1, microbatches: [] }).inputs.microbatches;

process.stdout.write(JSON.stringify({
  llStateBytes: llHyb.kv.stateBytesPerSeq,
  dsStateBytes: dsHyb.kv.stateBytesPerSeq,
  qwStateBytes: qwHyb.kv.stateBytesPerSeq,
  fmla1024Layer: fmla1024.kvBytesPerLayerPerTok,
  fmla1024Tok: fmla1024.kvBytesPerToken,
  fmla1024GB: fmla1024.hbmReadGBTotal,
  fmla256Layer: fmla256.kvBytesPerLayerPerTok,
  fmla512Layer: fmla512.kvBytesPerLayerPerTok,
  c1Custom1024Layer: c1Custom1024.bytesPerLayer,
  mWs,
  mFalse,
  mArr,
}));
"""
        proc = subprocess.run(
            [node_bin, "-e", node_script, str(ROOT)],
            capture_output=True,
            text=True,
            check=False,
            timeout=20,
        )
        self.assertEqual(proc.returncode, 0, f"Cycle 2 calc-engine Node 校验失败: {proc.stderr or proc.stdout}")
        d = json.loads(proc.stdout)

        self.assertEqual(d["llStateBytes"], 62914560)
        self.assertEqual(d["dsStateBytes"], 47972352)
        self.assertEqual(d["qwStateBytes"], 37748736)
        self.assertEqual(d["fmla1024Layer"], 1184)
        self.assertEqual(d["fmla1024Tok"], 72224)
        self.assertAlmostEqual(d["fmla1024GB"], 9.4665, delta=0.01)
        self.assertEqual(d["fmla256Layer"], 392)
        self.assertEqual(d["fmla512Layer"], 656)
        self.assertEqual(d["c1Custom1024Layer"], 1184)
        self.assertEqual(d["mWs"], 1024)
        self.assertEqual(d["mFalse"], 1024)
        self.assertEqual(d["mArr"], 1024)

    def test_tier5_cycle3_calc_engine_regressions_with_node(self):
        """验证 Cycle 3 calc-engine 四项数学与数据回归：REACT_SCENARIOS 对账、Calc 6 周期压缩缓存、Calc 3 Decode 池全时间轴与 Calc 5 tokenMaxRatio。"""
        node_bin = shutil.which("node")
        if not node_bin:
            self.skipTest("node 未安装，跳过 Cycle 3 calc-engine Node 校验")

        node_script = r"""
const path = require('path');
const CE = require(path.join(process.argv[1], 'llm', 'js', 'calc-engine.js'));

// GAP-C3-B2: REACT_SCENARIOS exact accounting across all scenarios and both modes
const reactAudit = [];
for (const sc of CE.REACT_SCENARIOS) {
  for (const modeKey of ['withGuardrail', 'naive']) {
    const m = sc.modes[modeKey];
    const steps = m.steps;
    const sumTok = steps.reduce((a, s) => a + s.metrics.contextTokens, 0);
    const weightedHit = Math.round(
      (steps.reduce((a, s) => a + s.metrics.contextTokens * (s.metrics.kvCacheHitPct / 100), 0) / sumTok) * 1000
    ) / 10;
    let cumExact = 0;
    let cumPct = 0;
    let allStepsMatch = true;
    for (let i = 0; i < steps.length; i++) {
      const ctx = steps[i].metrics.contextTokens;
      const hit = steps[i].metrics.kvCacheHitPct;
      const exactCached = modeKey === 'withGuardrail'
        ? (i === 0 ? 0 : steps[i - 1].metrics.contextTokens)
        : ctx * (hit / 100);
      if (modeKey === 'withGuardrail') {
        const expHit = i === 0 ? 0.0 : Math.round((exactCached / ctx) * 1000) / 10;
        if (expHit !== hit) allStepsMatch = false;
      }
      cumExact += ((ctx - exactCached) * 3.0 + exactCached * 0.3) / 1e6;
      const pctCached = ctx * (hit / 100);
      cumPct += ((ctx - pctCached) * 3.0 + pctCached * 0.3) / 1e6;
      const rep = steps[i].metrics.cumulativeCostUsd;
      if (Math.round(cumExact * 10000) / 10000 !== rep) allStepsMatch = false;
      if (Math.round(cumPct * 10000) / 10000 !== rep) allStepsMatch = false;
      if (cumExact.toFixed(4) !== rep.toFixed(4)) allStepsMatch = false;
      if (cumPct.toFixed(4) !== rep.toFixed(4)) allStepsMatch = false;
    }
    reactAudit.push({
      id: sc.id,
      mode: modeKey,
      turnsOk: m.metricsSummary.turns === steps.length,
      tokOk: m.metricsSummary.totalInputTokens === sumTok,
      hitOk: m.metricsSummary.kvHitRatePct === weightedHit,
      costOk: m.metricsSummary.estimatedCostUsd === steps[steps.length - 1].metrics.cumulativeCostUsd,
      allStepsMatch,
      stepCtxs: steps.map((s) => s.metrics.contextTokens),
      summary: m.summary,
    });
  }
}

// GAP-C3-B3: Calc 6 periodic prefix mutation compaction turns
const c6Keep = CE.calcAgentContextEconomics({ turns: 60, cacheStable: false, mutateEvery: 3, compactionEnabled: true }).active.turns[49];
const c6Break = CE.calcAgentContextEconomics({ turns: 60, cacheStable: false, mutateEvery: 7, compactionEnabled: true }).active.turns[49];

// GAP-C3-B4: Calc 3 Decode pool full horizon coverage across ll70_ndr, dsv3_xdr, slow_eth
const c3Presets = {
  ll70_ndr: { gpu: 'h100_sxm', model: 'llama3_70b', gpusPerReplica: 2, weightPrecision: 'bf16', kvPrecision: 'bf16', promptLen: 4096, outputLen: 512, chunkSize: 512, decodeBatch: 16, arrivalRate: 1.5, totalReplicas: 8, prefillReplicas: 3, linkBwGBps: 50, ttftSloMs: 800, tpotSloMs: 50 },
  dsv3_xdr: { gpu: 'h200_sxm', model: 'deepseek_v3', gpusPerReplica: 8, weightPrecision: 'fp8', kvPrecision: 'fp8', promptLen: 8192, outputLen: 512, chunkSize: 512, decodeBatch: 32, arrivalRate: 3.0, totalReplicas: 8, prefillReplicas: 3, linkBwGBps: 100, ttftSloMs: 600, tpotSloMs: 45 },
  slow_eth: { gpu: 'gb200_gpu', model: 'llama3_70b', gpusPerReplica: 4, weightPrecision: 'fp8', kvPrecision: 'bf16', promptLen: 16384, outputLen: 256, chunkSize: 512, decodeBatch: 16, arrivalRate: 1.5, totalReplicas: 8, prefillReplicas: 4, linkBwGBps: 25, ttftSloMs: 1200, tpotSloMs: 50 },
};
const c3Audit = {};
for (const [k, p] of Object.entries(c3Presets)) {
  const r = CE.calcPDDisaggregation(p);
  const dec = r.timelines.disaggregated.filter((e) => e.lane === 'Decode 池');
  c3Audit[k] = {
    coverage: dec.reduce((a, e) => a + e.durationMs, 0) / r.timelines.horizonMs,
    hasReq1: dec.some((e) => e.reqId === 'Req #1'),
    hasReq12: dec.some((e) => e.reqId === 'Req #1+#2'),
    req12Frac: dec.filter((e) => e.reqId === 'Req #1+#2').reduce((a, e) => a + e.durationMs, 0) / r.timelines.horizonMs,
  };
}

// GAP-C3-B6: Calc 5 tokenMaxRatio when outlierCount >= length
const c5All = CE.calcReasoningRL({
  rollouts: [
    { id: 'o1', reward: 1, length: 200, baseRatio: 1.02, outlierCount: 0, outlierRatio: 1.80 },
    { id: 'o2', reward: 0, length: 100, baseRatio: 1.02, outlierCount: 0, outlierRatio: 1.80 },
    { id: 'o3', reward: 0, length: 500, baseRatio: 1.02, outlierCount: 0, outlierRatio: 1.80 },
    { id: 'o4', reward: 0, length: 10, baseRatio: 1.02, outlierCount: 50, outlierRatio: 0.50 },
  ],
}).rollouts[3];
const c5Partial = CE.calcReasoningRL({
  rollouts: [
    { id: 'o1', reward: 1, length: 200, baseRatio: 1.02, outlierCount: 0, outlierRatio: 1.80 },
    { id: 'o2', reward: 0, length: 100, baseRatio: 1.02, outlierCount: 0, outlierRatio: 1.80 },
    { id: 'o3', reward: 0, length: 500, baseRatio: 1.02, outlierCount: 0, outlierRatio: 1.80 },
    { id: 'o4', reward: 0, length: 10, baseRatio: 1.02, outlierCount: 5, outlierRatio: 0.50 },
  ],
}).rollouts[3];

process.stdout.write(JSON.stringify({
  reactAudit,
  c6Keep: { compacted: c6Keep.compacted, cacheBroken: c6Keep.cacheBroken, cached: c6Keep.cachedTokens },
  c6Break: { compacted: c6Break.compacted, cacheBroken: c6Break.cacheBroken, cached: c6Break.cachedTokens },
  c3Audit,
  c5All: { outlierCount: c5All.outlierCount, seqRatio: c5All.gspo.seqRatio, tokenMaxRatio: c5All.gspo.tokenMaxRatio, grpoMax: c5All.grpo.tokenMaxRatio },
  c5PartialMax: c5Partial.gspo.tokenMaxRatio,
}));
"""
        proc = subprocess.run(
            [node_bin, "-e", node_script, str(ROOT)],
            capture_output=True,
            text=True,
            check=False,
            timeout=20,
        )
        self.assertEqual(proc.returncode, 0, f"Cycle 3 calc-engine Node 校验失败: {proc.stderr or proc.stdout}")
        d = json.loads(proc.stdout)

        self.assertGreaterEqual(len(d["reactAudit"]), 8)
        for rec in d["reactAudit"]:
            self.assertTrue(rec["turnsOk"], f"REACT_SCENARIOS turns 不一致: {rec}")
            self.assertTrue(rec["tokOk"], f"REACT_SCENARIOS totalInputTokens 不一致: {rec}")
            self.assertTrue(rec["hitOk"], f"REACT_SCENARIOS kvHitRatePct 不一致: {rec}")
            self.assertTrue(rec["costOk"], f"REACT_SCENARIOS estimatedCostUsd 不一致: {rec}")
            self.assertTrue(rec["allStepsMatch"], f"REACT_SCENARIOS 步级对账失败: {rec}")
            if rec["id"] == "oom-kv-regression" and rec["mode"] == "naive":
                for ctx in rec["stepCtxs"]:
                    self.assertGreater(ctx, 40000, f"场景 1 naive 每步须高于 40K Context Rot 阈值: {rec['stepCtxs']}")
            if rec["id"] == "oom-kv-regression" and rec["mode"] == "withGuardrail":
                self.assertIn("5 步", rec["summary"])
                self.assertNotIn("4 步", rec["summary"])

        self.assertEqual(d["c6Keep"], {"compacted": True, "cacheBroken": False, "cached": 10000})
        self.assertEqual(d["c6Break"], {"compacted": True, "cacheBroken": True, "cached": 0})

        for preset_id, c3 in d["c3Audit"].items():
            self.assertGreaterEqual(c3["coverage"], 0.999, f"Calc 3 {preset_id} Decode 池未覆盖全时间轴: {c3}")
            self.assertTrue(c3["hasReq1"] and c3["hasReq12"], f"Calc 3 {preset_id} 缺少 Req #1/#1+#2: {c3}")
            self.assertGreaterEqual(c3["req12Frac"], 0.18, f"Calc 3 {preset_id} Req #1+#2 跨度过窄: {c3}")

        self.assertEqual(d["c5All"]["outlierCount"], 10)
        self.assertAlmostEqual(d["c5All"]["seqRatio"], 0.50, delta=1e-6)
        self.assertAlmostEqual(d["c5All"]["tokenMaxRatio"], 0.50, delta=1e-6)
        self.assertAlmostEqual(d["c5All"]["grpoMax"], 0.50, delta=1e-6)
        self.assertAlmostEqual(d["c5PartialMax"], 1.02, delta=1e-6)

    def test_tier5_cycle4_calc6_broken_turns_and_warnings_with_node(self):
        """验证 Cycle 4 Calc 6 回归 (GAP-C4-B3)：保留 mutateEvery、统计 brokenTurns 并区分未触发 info 与真实失效 error 告警。"""
        node_bin = shutil.which("node")
        if not node_bin:
            self.skipTest("node 未安装，跳过 Cycle 4 calc-engine Node 校验")

        node_script = r"""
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
        proc = subprocess.run(
            [node_bin, "-e", node_script, str(ROOT)],
            capture_output=True,
            text=True,
            check=False,
            timeout=20,
        )
        self.assertEqual(proc.returncode, 0, f"Cycle 4 calc-engine Node 校验失败: {proc.stderr or proc.stdout}")
        d = json.loads(proc.stdout)

        m10 = d["m10"]
        self.assertEqual(m10["mutateEvery"], 10)
        self.assertEqual(m10["brokenActive"], 0)
        self.assertEqual(m10["brokenStable"], 0)
        self.assertEqual(m10["brokenMutated"], 4)
        self.assertAlmostEqual(m10["activeCost"], m10["stableCost"], delta=1e-12)
        m10_warns = {w["code"]: w for w in m10["warnings"]}
        self.assertIn("prefix_mutation_untriggered", m10_warns)
        self.assertEqual(m10_warns["prefix_mutation_untriggered"]["severity"], "info")
        self.assertNotIn("prefix_mutation", m10_warns)

        m5 = d["m5"]
        self.assertEqual(m5["mutateEvery"], 5)
        self.assertEqual(m5["brokenActive"], 0)
        m5_warns = {w["code"]: w for w in m5["warnings"]}
        self.assertIn("prefix_mutation_untriggered", m5_warns)
        self.assertEqual(m5_warns["prefix_mutation_untriggered"]["severity"], "info")
        self.assertNotIn("prefix_mutation", m5_warns)

        m4 = d["m4"]
        self.assertEqual(m4["mutateEvery"], 4)
        self.assertEqual(m4["brokenActive"], 1)
        self.assertLess(m4["activeHit"], m4["stableHit"])
        self.assertGreater(m4["activeCostVsStable"], 1.0)
        m4_warns = {w["code"]: w for w in m4["warnings"]}
        self.assertIn("prefix_mutation", m4_warns)
        self.assertEqual(m4_warns["prefix_mutation"]["severity"], "error")
        self.assertNotIn("prefix_mutation_untriggered", m4_warns)

    def test_audit_p0_p1_p2_calc_and_frontend_regressions(self):
        """验证审校修复：GB300 FP4 稀疏 20 PFLOPS、DualPipeV/Interleaved 1F1B 精确公式、Calc 3 SLO 与 Goodput 一致性及前端 UX/CSS 修复。"""
        # 1. Static CSS & JS UX contracts
        root_css = (ROOT / "index.css").read_text(encoding="utf-8")
        self.assertIn("@media (max-width: 460px)", root_css)
        self.assertIn("@media (max-width: 420px)", root_css)

        llm_css = (LLM_DIR / "styles.css").read_text(encoding="utf-8")
        self.assertIn("#search-input::-webkit-search-cancel-button", llm_css)
        self.assertIn(".lab-field-span2", llm_css)
        self.assertIn(".lab-select-compact", llm_css)
        self.assertIn(".lab-field.is-inactive", llm_css)
        self.assertIn(".lab-card .data-table", llm_css)

        labs_js = (LLM_JS_DIR / "labs.js").read_text(encoding="utf-8")
        self.assertNotIn("min-width:680px", labs_js, "内联实验 SVG min-width 应统一降为 620px")
        self.assertNotIn("min-width:700px", labs_js, "Calc 3 SVG min-width 应降为 620px")
        self.assertNotIn("addEventListener('hashchange'", labs_js, "labs.js 不应保留重复 hashchange 监听器")
        self.assertIn("_syncLabFromRoute", labs_js)
        self.assertIn("AdamW 16Ψ", labs_js)
        self.assertIn("Muon 12Ψ", labs_js)
        self.assertIn("Dr.GRPO A_i/(A_i/C)", labs_js)
        self.assertNotIn("前缀破坏周期 (失效模式下)", labs_js)
        self.assertIn("mutSlider.disabled = state.cacheStable", labs_js)

        app_js = (LLM_JS_DIR / "app.js").read_text(encoding="utf-8")
        self.assertIn("_syncLabFromRoute", app_js)

        # 2. Node math verification for GB300, DualPipeV, Interleaved 1F1B, and Calc 3 Goodput/SLO alignment
        node_bin = shutil.which("node")
        if not node_bin:
            self.skipTest("node 未安装，跳过审校 calc-engine Node 校验")

        node_script = r"""
const path = require('path');
const CE = require(path.join(process.argv[1], 'llm', 'js', 'calc-engine.js'));

const gb300 = CE.GPU_PRESETS.gb300_gpu;
const dp = CE.calcParallelism5D({ pp: 8, tp: 8, worldSize: 64, microbatches: 32, ppSchedule: 'dualpipe' });
const dpv = CE.calcParallelism5D({ pp: 8, tp: 8, worldSize: 64, microbatches: 32, ppSchedule: 'dualpipev' });
const dpOdd = CE.calcParallelism5D({ pp: 7, tp: 8, worldSize: 56, microbatches: 32, ppSchedule: 'dualpipe' });
const dpvOdd = CE.calcParallelism5D({ pp: 7, tp: 8, worldSize: 56, microbatches: 32, ppSchedule: 'dualpipev' });
const int2 = CE.calcParallelism5D({ pp: 8, tp: 8, worldSize: 64, microbatches: 32, ppSchedule: 'interleaved', virtualStages: 2 });
const int4 = CE.calcParallelism5D({ pp: 8, tp: 8, worldSize: 64, microbatches: 32, ppSchedule: 'interleaved', virtualStages: 4 });

const c3Default = CE.calcPDDisaggregation({
  gpu: 'h100_sxm', model: 'llama3_70b', gpusPerReplica: 2,
  weightPrecision: 'bf16', kvPrecision: 'bf16',
  promptLen: 4096, outputLen: 512, chunkSize: 512, decodeBatch: 16,
  arrivalRate: 1.5, totalReplicas: 8, prefillReplicas: 3, linkBwGBps: 50,
  ttftSloMs: 800, tpotSloMs: 50,
});
const c3Tight = CE.calcPDDisaggregation({
  gpu: 'h100_sxm', model: 'llama3_70b', gpusPerReplica: 2,
  weightPrecision: 'bf16', kvPrecision: 'bf16',
  promptLen: 4096, outputLen: 512, chunkSize: 512, decodeBatch: 16,
  arrivalRate: 1.5, totalReplicas: 8, prefillReplicas: 3, linkBwGBps: 50,
  ttftSloMs: 500, tpotSloMs: 50,
});

process.stdout.write(JSON.stringify({
  gb300: { denseFp4: gb300.fp4DenseTflops, sparseFp4: gb300.sparseTflops.fp4, note: gb300.denseVsSparseNote },
  dp: {
    bubbleTime: dp.pipeline.bubbleTime, bubblePct: dp.pipeline.bubblePct,
    wMult: dp.memory.weightMultiplier, actPeak: dp.memory.inFlightPeak, p2p: dp.pipeline.p2pCommMultiplier,
    denseWarn: (dp.warnings.find((w) => w.code === 'dualPipeDenseMemory') || {}).message || '',
  },
  dpv: {
    bubbleTime: dpv.pipeline.bubbleTime, bubblePct: dpv.pipeline.bubblePct,
    wMult: dpv.memory.weightMultiplier, actPeak: dpv.memory.inFlightPeak, p2p: dpv.pipeline.p2pCommMultiplier,
  },
  dpOddCodes: dpOdd.warnings.map((w) => w.code),
  dpvOddCodes: dpvOdd.warnings.map((w) => w.code),
  int2Act: int2.memory.inFlightPeak,
  int4Act: int4.memory.inFlightPeak,
  c3Default: {
    staticSlo: c3Default.modes.colocated_static.sloPass,
    chunkSlo: c3Default.modes.colocated_chunked.sloPass,
    disaggSlo: c3Default.modes.disaggregated.sloPass,
    maxDisaggGp: Math.max(...c3Default.goodputCurve.map((g) => g.disaggregated)),
  },
  c3Tight: {
    disaggSlo: c3Tight.modes.disaggregated.sloPass,
    maxDisaggGp: Math.max(...c3Tight.goodputCurve.map((g) => g.disaggregated)),
    maxStaticGp: Math.max(...c3Tight.goodputCurve.map((g) => g.colocatedStatic)),
    maxChunkGp: Math.max(...c3Tight.goodputCurve.map((g) => g.colocatedChunked)),
  },
}));
"""
        proc = subprocess.run(
            [node_bin, "-e", node_script, str(ROOT)],
            capture_output=True,
            text=True,
            check=False,
            timeout=20,
        )
        self.assertEqual(proc.returncode, 0, f"审校 calc-engine Node 校验失败: {proc.stderr or proc.stdout}")
        d = json.loads(proc.stdout)

        self.assertEqual(d["gb300"]["denseFp4"], 15000)
        self.assertEqual(d["gb300"]["sparseFp4"], 20000)
        self.assertIn("20 PFLOPS", d["gb300"]["note"])
        self.assertNotIn("30 PFLOPS", d["gb300"]["note"])

        self.assertAlmostEqual(d["dp"]["bubbleTime"], 6.0, delta=1e-9)
        self.assertAlmostEqual(d["dp"]["bubblePct"], 5.8824, delta=1e-3)
        self.assertEqual(d["dp"]["wMult"], 2)
        self.assertAlmostEqual(d["dp"]["actPeak"], 9.0, delta=1e-9)
        self.assertEqual(d["dp"]["p2p"], 1)
        self.assertIn("6.8%", d["dp"]["denseWarn"])

        self.assertAlmostEqual(d["dpv"]["bubbleTime"], 7.0, delta=1e-9)
        self.assertAlmostEqual(d["dpv"]["bubblePct"], 6.7961, delta=1e-3)
        self.assertEqual(d["dpv"]["wMult"], 1)
        self.assertAlmostEqual(d["dpv"]["actPeak"], 8.5, delta=1e-9)
        self.assertEqual(d["dpv"]["p2p"], 2)
        self.assertIn("dualPipeOddPP", d["dpOddCodes"])
        self.assertNotIn("dualPipeOddPP", d["dpvOddCodes"])

        self.assertAlmostEqual(d["int2Act"], 11.5, delta=1e-9)
        self.assertAlmostEqual(d["int4Act"], 9.75, delta=1e-9)
        self.assertLess(d["int4Act"], d["int2Act"])

        self.assertFalse(d["c3Default"]["staticSlo"])
        self.assertFalse(d["c3Default"]["chunkSlo"])
        self.assertTrue(d["c3Default"]["disaggSlo"])
        self.assertGreater(d["c3Default"]["maxDisaggGp"], 2.5)

        self.assertFalse(d["c3Tight"]["disaggSlo"])
        self.assertEqual(d["c3Tight"]["maxDisaggGp"], 0)
        self.assertEqual(d["c3Tight"]["maxStaticGp"], 0)
        self.assertEqual(d["c3Tight"]["maxChunkGp"], 0)

    def test_v2_html_css_ux_contracts(self):
        """校验 v2 阅读壳层 HTML（#diagram-lightbox、#search-track-filters）与 CSS 长文可读性契约。"""
        parsed = _parse_html(LLM_DIR / "index.html")
        by_id = {attrs["id"]: (tag, attrs) for tag, attrs in parsed.tags if attrs.get("id")}

        self.assertIn("diagram-lightbox", by_id)
        _, lb_attrs = by_id["diagram-lightbox"]
        self.assertEqual(lb_attrs.get("role"), "dialog")
        self.assertEqual(lb_attrs.get("aria-modal"), "true")
        self.assertEqual(lb_attrs.get("aria-hidden"), "true")
        for sub_id in ("lightbox-stage", "lightbox-caption", "lightbox-close"):
            self.assertIn(sub_id, by_id, f"llm/index.html 缺少灯箱元素: #{sub_id}")

        self.assertIn("search-track-filters", by_id)
        filter_tracks = {
            attrs.get("data-track", "")
            for tag, attrs in parsed.tags
            if tag == "button" and "search-filter-chip" in attrs.get("class", "").split()
        }
        self.assertEqual(
            filter_tracks,
            {"all", "overview", "foundations", "infra", "training", "agent", "labs", "references", "glossary"},
            f"搜索轨道筛选芯片集合不完整: {filter_tracks}",
        )

        css = (LLM_DIR / "styles.css").read_text(encoding="utf-8")
        for cls in V2_REQUIRED_CSS_CLASSES + V3_REQUIRED_CSS_CLASSES:
            self.assertIn(cls, css, f"llm/styles.css 缺少 v2/v3 编辑组件样式: {cls}")
        self.assertIn(".diagram-lightbox", css)
        self.assertIn("html.lightbox-open", css)
        self.assertNotIn("body.lightbox-open", css)
        self.assertNotIn("body.nav-open", css, "llm/styles.css 不得保留任何 body.nav-open 规则或注释")
        self.assertRegex(
            css,
            r"\.formula-expr\s*\{[^}]*white-space\s*:\s*pre\b",
            "llm/styles.css 的 .formula-expr 必须声明 white-space: pre 以保留多行公式换行与对齐",
        )
        self.assertRegex(
            css,
            r"@media\s*\(\s*max-width\s*:\s*1200px\s*\)\s*\{[\s\S]*?\.mobile-toc\s*\{\s*display\s*:\s*block\s*;",
            "llm/styles.css 须在 @media (max-width: 1200px) 下展示 .mobile-toc",
        )

    def test_v2_app_readability_highlighter_and_labs_v2_contracts(self):
        """校验 v2 app.js 长文阅读 UX、12 语种高亮器、祖先 <details> 自动展开及 labs-v2.js 契约。"""
        app_text = (LLM_JS_DIR / "app.js").read_text(encoding="utf-8")
        for needle in (
            "chapter-tldr",
            "toggle-deep-dives",
            "mobile-toc",
            "chapter-mastery-btn",
            "completedChapters",
            "back-to-top-btn",
            "toc-progress",
            "diagram-lightbox",
            "lightbox-open",
            "search-track-filters",
            "data-code-tabs",
            "code-tablist",
            "openAncestorDetails",
        ):
            self.assertIn(needle, app_text, f"llm/js/app.js 缺少 v2 契约标识: {needle}")

        self.assertIn("document.documentElement.classList.add('lightbox-open')", app_text)
        self.assertNotIn("document.body.classList.add('lightbox-open')", app_text)
        self.assertRegex(
            app_text,
            r"querySelectorAll\(\s*['\"]svg\b",
            "搜索索引提取器必须在提取正文前移除 <svg> 元素",
        )
        self.assertRegex(
            app_text,
            r"function\s+openAncestorDetails[\s\S]*?\.open\s*=\s*true",
            "openAncestorDetails 必须自动展开折叠中的祖先 <details>",
        )
        self.assertRegex(
            app_text,
            r"function\s+scrollToElement\s*\([^)]*\)\s*\{[\s\S]*?openAncestorDetails\(el\)[\s\S]*?scrollIntoView",
            "scrollToElement 须在 scrollIntoView 前自动展开祖先 <details>",
        )
        self.assertRegex(
            app_text,
            r"ev\.metaKey\s*\|\|\s*ev\.ctrlKey[\s\S]{0,120}?toLowerCase\(\)\s*===\s*['\"]k['\"][\s\S]{0,160}?isEditable",
            "Cmd/Ctrl+K 快捷键必须由 isEditable 守卫，避免劫持输入框与下拉控件",
        )
        self.assertRegex(
            app_text,
            r"function\s+cloneSvgWithUniqueIds[\s\S]*?clone\.hasAttribute\(\s*['\"]id['\"]\s*\)[\s\S]*?aria-labelledby",
            "cloneSvgWithUniqueIds 须同时重写根 <svg id> 与 aria-labelledby/aria-describedby",
        )

        for lang in (
            "python",
            "cuda",
            "json",
            "bash",
            "yaml",
            "toml",
            "ptx",
            "diff",
            "typescript",
            "http",
            "sql",
            "bibtex",
        ):
            self.assertRegex(
                app_text,
                rf"\b{re.escape(lang)}\s*:\s*\{{",
                f"llm/js/app.js LANG_SPEC 缺少语言高亮定义: {lang}",
            )

        labs_v2_text = (LLM_JS_DIR / "labs-v2.js").read_text(encoding="utf-8")
        for lab_id in V2_LAB_IDS:
            self.assertRegex(
                labs_v2_text,
                rf"registerLab\(\s*['\"]{re.escape(lab_id)}['\"]",
                f"llm/js/labs-v2.js 缺少实验室注册: {lab_id}",
            )
        self.assertGreaterEqual(
            len(re.findall(r'<svg\s+class="tech-diagram"', labs_v2_text)),
            3,
            "labs-v2.js 的 Calc 7–9 须包含 >= 3 个声明 class=\"tech-diagram\" 的 SVG",
        )
        self.assertNotIn('<h3 class="lab-title">', labs_v2_text, "labs-v2.js 应使用 <p class=\"lab-title\"> 与 labs.js 保持一致")
        self.assertNotIn("renderLabsHub", labs_v2_text, "labs-v2.js 生产态不得保留 M1 的 renderLabsHub 包装补丁")
        self.assertNotIn("7 个", labs_v2_text, "labs-v2.js 生产态不得残留 '7 个' 替换补丁文案")
        self.assertNotIn("M5 将对接", labs_v2_text, "labs-v2.js 生产态不得残留 M1 占位文案")
        self.assertNotIn("min-width:680px", labs_v2_text)
        self.assertNotIn("min-width:700px", labs_v2_text)
        for hex_color in FORBIDDEN_PURPLE_HEX:
            self.assertNotIn(hex_color, labs_v2_text.lower())

    def test_m5_v2_calc_engine_golden_vectors_and_guards(self):
        """校验 M5 v2 CalcEngine 全部扩展公式与新增 Calc 7–9 黄金向量及奇点防护。"""
        node_bin = shutil.which("node")
        if not node_bin:
            self.skipTest("node 未安装，跳过 M5 v2 CalcEngine 黄金向量校验")

        node_script = r"""
const path = require('path');
const CE = require(path.join(process.argv[1], 'llm', 'js', 'calc-engine.js'));

const c1VrBf16 = CE.calcRooflineAndMemory({ gpu: 'vera_rubin_gpu', model: 'llama3_70b', weightPrecision: 'bf16' });
const c1VrFp8 = CE.calcRooflineAndMemory({ gpu: 'vera_rubin_gpu', model: 'llama3_70b', weightPrecision: 'fp8' });
const c1VrFp4 = CE.calcRooflineAndMemory({ gpu: 'vera_rubin_gpu', model: 'llama3_70b', weightPrecision: 'nvfp4' });
const c1Nvfp4Kv = CE.calcRooflineAndMemory({ gpu: 'h100_sxm', model: 'llama3_70b', weightPrecision: 'fp8', kvPrecision: 'nvfp4', seqLen: 131072, batchSize: 1 });
const c1KimiLin = CE.calcRooflineAndMemory({ gpu: 'h200_sxm', model: 'kimi_linear_48b', weightPrecision: 'bf16', kvPrecision: 'bf16', seqLen: 131072 });
const c1Gemma3 = CE.calcRooflineAndMemory({ gpu: 'h200_sxm', model: 'gemma3_27b', weightPrecision: 'bf16', kvPrecision: 'bf16', seqLen: 131072 });

const c2Base = { model: 'llama3_70b', worldSize: 64, tp: 8, pp: 8, cp: 1, microbatches: 32, microBatch: 1, seqLen: 8192, ppSchedule: '1f1b', useSP: true };
const c2None = CE.calcParallelism5D({ ...c2Base, activationCheckpointing: 'none' });
const c2SelAttn = CE.calcParallelism5D({ ...c2Base, activationCheckpointing: 'selective_attn' });
const c2SelSwi = CE.calcParallelism5D({ ...c2Base, activationCheckpointing: 'selective_attn_swiglu' });
const c2Full = CE.calcParallelism5D({ ...c2Base, activationCheckpointing: 'full' });
const c2Off = CE.calcParallelism5D({ ...c2Base, activationCheckpointing: 'cpu_offload' });
const c2Zb2p = CE.calcParallelism5D({ pp: 8, tp: 8, worldSize: 64, microbatches: 32, ppSchedule: 'zb2p' });
const c2Zbv = CE.calcParallelism5D({ pp: 8, tp: 8, worldSize: 64, microbatches: 32, ppSchedule: 'zbv' });

const c3Blk = CE.calcPDDisaggregation({ model: 'llama3_70b', promptLen: 8192, outputLen: 512, linkBwGBps: 50, netEfficiency: 0.85, kvTransferMode: 'blocking', prefixOffloadTier: 'none', prefixHitRate: 0 });
const c3Pipe = CE.calcPDDisaggregation({ model: 'llama3_70b', promptLen: 8192, outputLen: 512, linkBwGBps: 50, netEfficiency: 0.85, kvTransferMode: 'layer_pipelined', prefixOffloadTier: 'none', prefixHitRate: 0 });
const c3Moon = CE.calcPDDisaggregation({ model: 'llama3_70b', promptLen: 8192, outputLen: 512, linkBwGBps: 50, netEfficiency: 0.85, kvTransferMode: 'blocking', prefixOffloadTier: 'rdma_mooncake', prefixHitRate: 0.80 });

const c4Cf1 = CE.calcAttentionRoPEMoE({ model: 'deepseek_v3', seqLen: 8192, capacityFactor: 1.0, zipfSkew: 1.2 });
const c4Cf2 = CE.calcAttentionRoPEMoE({ model: 'deepseek_v3', seqLen: 8192, capacityFactor: 2.0, zipfSkew: 1.2 });

const c5 = CE.calcReasoningRL({
  rollouts: [
    { id: 'o1', reward: 1, length: 200, baseRatio: 1.02, outlierCount: 5, outlierRatio: 1.80 },
    { id: 'o2', reward: 0, length: 100, baseRatio: 1.02, outlierCount: 0, outlierRatio: 1.80 },
    { id: 'o3', reward: 0, length: 500, baseRatio: 1.02, outlierCount: 0, outlierRatio: 1.80 },
    { id: 'o4', reward: 0, length: 1000, baseRatio: 1.02, outlierCount: 0, outlierRatio: 1.80 },
  ],
  epsHighDapo: 0.28,
  cispoRatio: 1.80,
  logPiRefOverPiTheta: 0.50,
  rolloutLogpDrift: 1000.0,
  tisCap: 2.0,
});
const c5Neg = CE.calcReasoningRL({ logPiRefOverPiTheta: -0.50, rolloutLogpDrift: 0.20, tisCap: 2.0 });

const c6_5m = CE.calcAgentContextEconomics({ cacheModel: 'anthropic_5m' });
const c6_1h = CE.calcAgentContextEconomics({ cacheModel: 'anthropic_1h' });
const c6_1h_k2 = CE.calcAgentContextEconomics({ turns: 2, cacheModel: 'anthropic_1h' });
const c6_unc_k2 = CE.calcAgentContextEconomics({ turns: 2, cacheStable: false, mutateEvery: 1, cacheModel: 'generic' });
const c6_oa_low = CE.calcAgentContextEconomics({ systemTokens: 300, toolSchemaTokens: 300, turns: 2, stepTokens: 100, cacheModel: 'openai_auto' });
const c6_oa_q = CE.calcAgentContextEconomics({ systemTokens: 1000, toolSchemaTokens: 100, turns: 2, stepTokens: 100, cacheModel: 'openai_auto' });
const c6_cliff = CE.calcAgentContextEconomics({ turns: 40, windowMax: 32000, compactionEnabled: true, compactionMode: 'cliff' });
const c6_slide = CE.calcAgentContextEconomics({ turns: 40, windowMax: 32000, compactionEnabled: true, compactionMode: 'sliding' });

const c7a1 = CE.calcSpeculativeDecoding({ gpu: 'h100_sxm', model: 'llama3_70b', weightPrecision: 'fp8', kvPrecision: 'fp8', numGpus: 2, batchSize: 1, seqLen: 512, gamma: 4, alpha: 0.75, draftCostRatio: 0.04 });
const c7a256 = CE.calcSpeculativeDecoding({ gpu: 'h100_sxm', model: 'llama3_70b', weightPrecision: 'fp8', kvPrecision: 'fp8', numGpus: 2, batchSize: 256, seqLen: 512, gamma: 4, alpha: 0.75, draftCostRatio: 0.04 });
const c7b = CE.calcSpeculativeDecoding({ gpu: 'h100_sxm', model: 'llama3_70b', weightPrecision: 'fp8', kvPrecision: 'fp8', numGpus: 2, batchSize: 256, seqLen: 32768, gamma: 4, alpha: 0.75, draftCostRatio: 0.04 });
const c7c = CE.calcSpeculativeDecoding({ gpu: 'h200_sxm', model: 'deepseek_v3', weightPrecision: 'fp8', kvPrecision: 'fp8', numGpus: 8, batchSize: 64, seqLen: 4096, gamma: 1, alpha: 0.85, draftCostRatio: 0.03 });
const c7d1 = CE.calcSpeculativeDecoding({ gpu: 'h200_sxm', model: 'deepseek_v3', weightPrecision: 'fp8', kvPrecision: 'fp8', numGpus: 8, batchSize: 1, seqLen: 4096, gamma: 4, alpha: 0.75, draftCostRatio: 0.04 });
const c7d256 = CE.calcSpeculativeDecoding({ gpu: 'h200_sxm', model: 'deepseek_v3', weightPrecision: 'fp8', kvPrecision: 'fp8', numGpus: 8, batchSize: 256, seqLen: 4096, gamma: 4, alpha: 0.75, draftCostRatio: 0.04 });
const c7Alpha1 = CE.calcSpeculativeDecoding({ alpha: 1.0, gamma: 4 });

const c8a = CE.calcCollectiveComm({ collective: 'allreduce', ranks: 8, messageMB: 64, interconnect: 'nvlink4_8gpu' });
const c8b = CE.calcCollectiveComm({ collective: 'allreduce', ranks: 64, messageMB: 1, interconnect: 'ib_ndr_400g' });
const c8c = CE.calcCollectiveComm({ collective: 'allreduce', ranks: 64, messageMB: 256, interconnect: 'ib_ndr_400g' });
const c8d = CE.calcCollectiveComm({ collective: 'allreduce', ranks: 72, messageMB: 64, interconnect: 'nvlink5_nvl72' });
const c8e = CE.calcCollectiveComm({ collective: 'alltoall', ranks: 64, messageMB: 3.84, interconnect: 'ib_ndr_400g' });
const c8roce = CE.calcCollectiveComm({ collective: 'allreduce', ranks: 64, messageMB: 64, interconnect: 'rocev2_400g_ecmp' });
const c8uec = CE.calcCollectiveComm({ collective: 'allreduce', ranks: 64, messageMB: 64, interconnect: 'uec_800g_spray' });
const c8n1 = CE.calcCollectiveComm({ collective: 'allreduce', ranks: 1, messageMB: 0, interconnect: 'nvlink4_8gpu' });

const c9u = CE.calcAgentReliabilityAndEval({ stepSemanticAcc: 0.98, stepSyntaxErr: 0.008, constrainedDecoding: false, stepsPerTask: 15, trialsK: 5, targetSla: 0.90 });
const c9c = CE.calcAgentReliabilityAndEval({ stepSemanticAcc: 0.98, stepSyntaxErr: 0.008, constrainedDecoding: true, stepsPerTask: 15, trialsK: 5, targetSla: 0.90 });
const c9b = CE.calcAgentReliabilityAndEval({ stepSemanticAcc: 0.80, stepSyntaxErr: 0.0, constrainedDecoding: true, stepsPerTask: 1, trialsK: 5 });
const c9j = CE.calcAgentReliabilityAndEval({ tp: 72, fp: 18, fn: 8, tn: 102, unlabeledJudgePassRate: 0.55 });
const c9sing = CE.calcAgentReliabilityAndEval({ tp: 50, fp: 50, fn: 50, tn: 50, unlabeledJudgePassRate: 0.55 });
const c9zero = CE.calcAgentReliabilityAndEval({ tp: 0, fp: 0, fn: 0, tn: 0, unlabeledJudgePassRate: 0.55 });

const c1DsNvfp4 = CE.calcRooflineAndMemory({ model: 'deepseek_v3', kvPrecision: 'nvfp4' });
const c1DsMxfp4 = CE.calcRooflineAndMemory({ model: 'deepseek_v3', kvPrecision: 'mxfp4' });
const c1DsInt4 = CE.calcRooflineAndMemory({ model: 'deepseek_v3', kvPrecision: 'int4_g64' });
const c1KimiNvfp4 = CE.calcRooflineAndMemory({ model: 'kimi_k2', kvPrecision: 'nvfp4' });
const c1DsMlaFp8Override = CE.calcRooflineAndMemory({ model: 'deepseek_v3', attentionOverride: 'mla', kvPrecision: 'fp8' });
const c1DsMlaNvfp4Override = CE.calcRooflineAndMemory({ model: 'deepseek_v3', attentionOverride: 'mla', kvPrecision: 'nvfp4' });
const c1LlFp8 = CE.calcRooflineAndMemory({ model: 'llama3_70b', kvPrecision: 'fp8' });

const c6_1h_mut15 = CE.calcAgentContextEconomics({ turns: 20, cacheStable: false, mutateEvery: 15, cacheModel: 'anthropic_1h' });
const c6_5m_mut15 = CE.calcAgentContextEconomics({ turns: 20, cacheStable: false, mutateEvery: 15, cacheModel: 'anthropic_5m' });
const c6_1h_untrig = CE.calcAgentContextEconomics({ turns: 5, cacheStable: false, mutateEvery: 10, cacheModel: 'anthropic_1h' });

const c7SlowMoe = CE.calcSpeculativeDecoding({
  model: 'deepseek_v3', gpu: 'h200_sxm', numGpus: 8, weightPrecision: 'fp8', kvPrecision: 'fp8',
  seqLen: 32768, batchSize: 256, gamma: 4, alpha: 0.05, draftCostRatio: 1.5,
});

const c8n1Comp = CE.calcCollectiveComm({ collective: 'allreduce', ranks: 1, messageMB: 64, computeWindowMs: 0.5, interconnect: 'nvlink4_8gpu' });

const badVals = [
  Object.create(null),
  Symbol('x'),
  BigInt(5),
  { valueOf() { throw new Error('boom'); }, toString() { throw new Error('boom'); } },
];
let badValThrows = 0;
for (const bv of badVals) {
  try {
    CE.calcRooflineAndMemory({ batchSize: bv, seqLen: bv, numGpus: bv });
    CE.calcParallelism5D({ worldSize: bv, tp: bv, pp: bv, microbatches: bv });
    CE.calcPDDisaggregation({ promptLen: bv, arrivalRate: bv, linkBwGBps: bv });
    CE.calcAttentionRoPEMoE({ seqLen: bv, d_c: bv, capacityFactor: bv });
    CE.calcReasoningRL({ epsHighDapo: bv, cispoRatio: bv, tisCap: bv, rollouts: [{ id: bv, reward: bv, length: bv }] });
    CE.calcAgentContextEconomics({ turns: bv, systemTokens: bv, priceIn: bv });
    CE.calcSpeculativeDecoding({ batchSize: bv, gamma: bv, alpha: bv });
    CE.calcCollectiveComm({ ranks: bv, messageMB: bv, computeWindowMs: bv });
    CE.calcAgentReliabilityAndEval({ stepsPerTask: bv, trialsK: bv, tp: bv, fp: bv, fn: bv, tn: bv });
  } catch (_err) {
    badValThrows += 1;
  }
}

process.stdout.write(JSON.stringify({
  c1: {
    vrBf16: c1VrBf16.hardware.ridgePoint,
    vrFp8: c1VrFp8.hardware.ridgePoint,
    vrFp4: c1VrFp4.hardware.ridgePoint,
    nvfp4KvB: c1Nvfp4Kv.kv.bytesPerToken,
    nvfp4KvGB: c1Nvfp4Kv.kv.perSeqGB,
    kimiLinB: c1KimiLin.kv.bytesPerToken,
    gemma3B: c1Gemma3.kv.bytesPerToken,
  },
  c2: {
    noneGB: c2None.activation.stagePeakGB,
    attnShare: c2None.activation.attnSharePct,
    selAttnGB: c2SelAttn.activation.stagePeakGB,
    selAttnRec: c2SelAttn.activation.recomputeFlopOverheadPct,
    selSwiGB: c2SelSwi.activation.stagePeakGB,
    fullGB: c2Full.activation.stagePeakGB,
    fullRec: c2Full.activation.recomputeFlopOverheadPct,
    offCodes: c2Off.warnings.map((w) => w.code),
    zb2pBub: c2Zb2p.pipeline.bubblePct,
    zb2pAct: c2Zb2p.pipeline.activationMultiplier,
    zbvBub: c2Zbv.pipeline.bubblePct,
    zbvAct: c2Zbv.pipeline.activationMultiplier,
    zbvP2p: c2Zbv.pipeline.p2pCommMultiplier,
    mfuPct: c2SelAttn.mfuBreakdown.estimatedMfuPct,
  },
  c3: {
    expBlk: c3Blk.baseLatencies.exposedKvTransferMs,
    expPipe: c3Pipe.baseLatencies.exposedKvTransferMs,
    ttftBlk: c3Blk.modes.disaggregated.ttftMs,
    ttftPipe: c3Pipe.modes.disaggregated.ttftMs,
    ttftMoon: c3Moon.modes.disaggregated.ttftMs,
  },
  c4: {
    ratio: c4Cf1.attention.mlaPrefillFlopRatio,
    drop1: c4Cf1.moeRouting.capacity.droppedTokenPct,
    drop2: c4Cf2.moeRouting.capacity.droppedTokenPct,
  },
  c5: {
    rloo: c5.rloo.advantages,
    cispoGrad: c5.cispo.effectiveGradMult,
    grpoGrad: c5.cispo.grpoGradMult,
    k1: c5.klEstimators.k1,
    k2: c5.klEstimators.k2,
    k3: c5.klEstimators.k3,
    k3Neg: c5Neg.klEstimators.k3,
    wTisHuge: c5.tis.wTis,
    wTisSmall: c5Neg.tis.wTis,
  },
  c6: {
    c5m: c6_5m.active.inputCost,
    be5m: c6_5m.cacheEconomics.breakEvenReads,
    c1h: c6_1h.active.inputCost,
    be1h: c6_1h.cacheEconomics.breakEvenReads,
    c1hK2: c6_1h_k2.active.inputCost,
    cUncK2: c6_unc_k2.active.inputCost,
    oaLowCached: c6_oa_low.active.cachedTokens,
    oaQCached: c6_oa_q.active.cachedTokens,
    cliffHit: c6_cliff.active.hitRatePct,
    slideHit: c6_slide.active.hitRatePct,
  },
  c7: {
    etau: c7a1.expectedAcceptedTokens,
    sp7a1: c7a1.speedup,
    be7a: c7a1.breakEvenBatch,
    sp7a256: c7a256.speedup,
    sp7b: c7b.speedup,
    be7b: c7b.breakEvenBatch,
    etau7c: c7c.expectedAcceptedTokens,
    sp7c: c7c.speedup,
    sp7d1: c7d1.speedup,
    sp7d256: c7d256.speedup,
    moeWarn: c7d1.lowBatchMoeWarning,
    alpha1Etau: c7Alpha1.expectedAcceptedTokens,
  },
  c8: {
    aRing: c8a.algorithms.ring.latencyUs,
    aRingBw: c8a.algorithms.ring.busBwGBs,
    aTree: c8a.algorithms.tree.latencyUs,
    aSharp: c8a.algorithms.sharp.latencyUs,
    aSharpBw: c8a.algorithms.sharp.busBwGBs,
    aCross: c8a.crossoverMB,
    bRing: c8b.algorithms.ring.latencyUs,
    bTree: c8b.algorithms.tree.latencyUs,
    bSharp: c8b.algorithms.sharp.latencyUs,
    bCross: c8b.crossoverMB,
    cRing: c8c.algorithms.ring.latencyUs,
    cTree: c8c.algorithms.tree.latencyUs,
    dSharp: c8d.algorithms.sharp.latencyUs,
    dSharpBw: c8d.algorithms.sharp.busBwGBs,
    eDeep: c8e.alltoall.deepepIbgda.latencyUs,
    eUccl: c8e.alltoall.ucclEp.latencyUs,
    eNccl: c8e.alltoall.ncclA2a.latencyUs,
    eRoce: c8e.alltoall.rocev2Ecmp.latencyUs,
    roceSharp: c8roce.algorithms.sharp,
    uecRing: c8uec.algorithms.ring.latencyUs,
    roceRing: c8roce.algorithms.ring.latencyUs,
    n1Ring: c8n1.algorithms.ring.latencyUs,
  },
  c9: {
    uPTask: c9u.reliability.active.pTaskPct,
    uPassPow: c9u.reliability.active.passPowKPct,
    cPTask: c9c.reliability.active.pTaskPct,
    cPassPow: c9c.reliability.active.passPowKPct,
    pReq: c9c.reliability.pStepReqPct,
    bPassAt: c9b.reliability.active.passAtKPct,
    bPassPow: c9b.reliability.active.passPowKPct,
    jPo: c9j.judge.poPct,
    jPe: c9j.judge.pePct,
    jKappa: c9j.judge.kappa,
    jSens: c9j.judge.sensitivityPct,
    jSpec: c9j.judge.specificityPct,
    jTheta: c9j.judge.thetaCorrPct,
    singWarn: c9sing.warnings.length,
    singTheta: c9sing.judge.thetaCorrPct,
    zeroWarn: c9zero.warnings.length,
  },
  iter2: {
    dsNvfp4Actual: c1DsNvfp4.kv.bytesPerToken,
    dsNvfp4Row: (c1DsNvfp4.kv.comparison.find((c) => c.id === 'mla_nvfp4') || {}).bytesPerToken || -1,
    dsNvfp4Active: c1DsNvfp4.kv.comparison.filter((c) => c.isActive).length,
    dsMxfp4Actual: c1DsMxfp4.kv.bytesPerToken,
    dsMxfp4Row: (c1DsMxfp4.kv.comparison.find((c) => c.id === 'mla_mxfp4') || {}).bytesPerToken || -1,
    dsMxfp4Active: c1DsMxfp4.kv.comparison.filter((c) => c.isActive).length,
    dsInt4Actual: c1DsInt4.kv.bytesPerToken,
    dsInt4Row: (c1DsInt4.kv.comparison.find((c) => c.id === 'mla_int4_g64') || {}).bytesPerToken || -1,
    dsInt4Active: c1DsInt4.kv.comparison.filter((c) => c.isActive).length,
    kimiNvfp4Actual: c1KimiNvfp4.kv.bytesPerToken,
    kimiNvfp4Row: (c1KimiNvfp4.kv.comparison.find((c) => c.id === 'mla_nvfp4') || {}).bytesPerToken || -1,
    kimiNvfp4Active: c1KimiNvfp4.kv.comparison.filter((c) => c.isActive).length,
    dsMlaFp8Override: c1DsMlaFp8Override.kv.bytesPerToken,
    dsMlaFp8OverrideActive: c1DsMlaFp8Override.kv.comparison.filter((c) => c.isActive).length,
    dsMlaNvfp4Override: c1DsMlaNvfp4Override.kv.bytesPerToken,
    dsMlaNvfp4OverrideActive: c1DsMlaNvfp4Override.kv.comparison.filter((c) => c.isActive).length,
    llFp8Actual: c1LlFp8.kv.bytesPerToken,
    llFp8Active: c1LlFp8.kv.comparison.filter((c) => c.isActive).length,
    c6Mut15Active: c6_1h_mut15.active.inputCost,
    c6Mut15Stable: c6_1h_mut15.stable.inputCost,
    c6Mut15Ratio: c6_1h_mut15.multipliers.activeCostVsStable,
    c6_5mMut15Active: c6_5m_mut15.active.inputCost,
    c6_5mMut15Stable: c6_5m_mut15.stable.inputCost,
    c6UntrigActive: c6_1h_untrig.active.inputCost,
    c6UntrigStable: c6_1h_untrig.stable.inputCost,
    c6UntrigRatio: c6_1h_untrig.multipliers.activeCostVsStable,
    c7SlowSpeedup: c7SlowMoe.speedup,
    c7SlowBreakEven: c7SlowMoe.breakEvenBatch,
    c7SlowWarns: c7SlowMoe.warnings.map((w) => w.code),
    c7MagicWarns: c7b.warnings.map((w) => w.code),
    c8n1Overlap: c8n1Comp.overlap.overlapEfficiencyPct,
    badValThrows,
  },
}));
"""
        proc = subprocess.run(
            [node_bin, "-e", node_script, str(ROOT)],
            capture_output=True,
            text=True,
            check=False,
            timeout=20,
        )
        self.assertEqual(proc.returncode, 0, f"M5 v2 CalcEngine 黄金校验失败: {proc.stderr or proc.stdout}")
        d = json.loads(proc.stdout)

        # Calc 1
        self.assertAlmostEqual(d["c1"]["vrBf16"], 208.3333, delta=0.05)
        self.assertAlmostEqual(d["c1"]["vrFp8"], 911.4583, delta=0.05)
        self.assertAlmostEqual(d["c1"]["vrFp4"], 1822.9167, delta=0.05)
        self.assertEqual(d["c1"]["nvfp4KvB"], 92160)
        self.assertAlmostEqual(d["c1"]["nvfp4KvGB"], 12.0796, delta=0.02)
        self.assertGreater(d["c1"]["kimiLinB"], 0)
        self.assertGreater(d["c1"]["gemma3B"], 0)

        # Calc 2
        self.assertAlmostEqual(d["c2"]["noneGB"], 237.5654, delta=0.1)
        self.assertAlmostEqual(d["c2"]["attnShare"], 90.3955, delta=0.1)
        self.assertAlmostEqual(d["c2"]["selAttnGB"], 22.8170, delta=0.05)
        self.assertAlmostEqual(d["c2"]["selAttnRec"], 4.7619, delta=0.05)
        self.assertAlmostEqual(d["c2"]["selSwiGB"], 13.4218, delta=0.05)
        self.assertAlmostEqual(d["c2"]["fullGB"], 1.3422, delta=0.02)
        self.assertAlmostEqual(d["c2"]["fullRec"], 33.3333, delta=0.05)
        self.assertIn("cpu_offload_pcie", d["c2"]["offCodes"])
        self.assertAlmostEqual(d["c2"]["zb2pBub"], 0.0, delta=1e-6)
        self.assertEqual(d["c2"]["zb2pAct"], 16)
        self.assertAlmostEqual(d["c2"]["zbvBub"], 0.0, delta=1e-6)
        self.assertEqual(d["c2"]["zbvAct"], 8)
        self.assertEqual(d["c2"]["zbvP2p"], 2)
        self.assertGreater(d["c2"]["mfuPct"], 0.0)
        self.assertLessEqual(d["c2"]["mfuPct"], 100.0)

        # Calc 3
        self.assertLess(d["c3"]["expPipe"], d["c3"]["expBlk"])
        self.assertLess(d["c3"]["ttftPipe"], d["c3"]["ttftBlk"])
        self.assertLess(d["c3"]["ttftMoon"], d["c3"]["ttftBlk"])

        # Calc 4
        self.assertAlmostEqual(d["c4"]["ratio"], 4.0, delta=1e-6)
        self.assertGreater(d["c4"]["drop1"], 0.0)
        self.assertGreater(d["c4"]["drop1"], d["c4"]["drop2"])

        # Calc 5
        self.assertAlmostEqual(d["c5"]["rloo"][0], 1.0, delta=1e-6)
        self.assertAlmostEqual(d["c5"]["rloo"][1], -1.0 / 3.0, delta=1e-6)
        self.assertAlmostEqual(d["c5"]["cispoGrad"], 2.217025, delta=0.005)
        self.assertAlmostEqual(d["c5"]["grpoGrad"], 0.0, delta=1e-9)
        self.assertAlmostEqual(d["c5"]["k1"], -0.50, delta=1e-6)
        self.assertAlmostEqual(d["c5"]["k2"], 0.125, delta=1e-6)
        self.assertAlmostEqual(d["c5"]["k3"], 0.148721, delta=1e-4)
        self.assertAlmostEqual(d["c5"]["k3Neg"], 0.106531, delta=1e-4)
        self.assertAlmostEqual(d["c5"]["wTisHuge"], 2.0, delta=1e-6)
        self.assertAlmostEqual(d["c5"]["wTisSmall"], 1.221403, delta=1e-4)

        # Calc 6
        self.assertAlmostEqual(d["c6"]["c5m"], 0.278325, delta=0.0005)
        self.assertEqual(d["c6"]["be5m"], 1)
        self.assertAlmostEqual(d["c6"]["c1h"], 0.364950, delta=0.0005)
        self.assertEqual(d["c6"]["be1h"], 2)
        self.assertGreater(d["c6"]["c1hK2"], d["c6"]["cUncK2"])
        self.assertEqual(d["c6"]["oaLowCached"], 0)
        self.assertEqual(d["c6"]["oaQCached"], 1024)
        self.assertGreater(d["c6"]["cliffHit"], d["c6"]["slideHit"])

        # Calc 7
        self.assertAlmostEqual(d["c7"]["etau"], 3.05078, delta=0.002)
        self.assertAlmostEqual(d["c7"]["sp7a1"], 2.6300, delta=0.005)
        self.assertEqual(d["c7"]["be7a"], 162)
        self.assertAlmostEqual(d["c7"]["sp7a256"], 0.7010, delta=0.005)
        self.assertAlmostEqual(d["c7"]["sp7b"], 2.6300, delta=0.005)
        self.assertIsNone(d["c7"]["be7b"])
        self.assertAlmostEqual(d["c7"]["etau7c"], 1.85, delta=1e-6)
        self.assertAlmostEqual(d["c7"]["sp7c"], 1.6015, delta=0.005)
        self.assertAlmostEqual(d["c7"]["sp7d1"], 0.9550, delta=0.005)
        self.assertAlmostEqual(d["c7"]["sp7d256"], 2.6294, delta=0.005)
        self.assertTrue(d["c7"]["moeWarn"])
        self.assertAlmostEqual(d["c7"]["alpha1Etau"], 5.0, delta=1e-6)

        # Calc 8
        self.assertAlmostEqual(d["c8"]["aRing"], 269.89, delta=0.5)
        self.assertAlmostEqual(d["c8"]["aRingBw"], 414.99, delta=0.5)
        self.assertAlmostEqual(d["c8"]["aTree"], 343.64, delta=0.5)
        self.assertAlmostEqual(d["c8"]["aSharp"], 162.02, delta=0.5)
        self.assertAlmostEqual(d["c8"]["aSharpBw"], 691.25, delta=0.8)
        self.assertAlmostEqual(d["c8"]["aCross"], 8.96, delta=0.05)
        self.assertAlmostEqual(d["c8"]["bRing"], 669.37, delta=1.0)
        self.assertAlmostEqual(d["c8"]["bTree"], 107.06, delta=0.5)
        self.assertAlmostEqual(d["c8"]["bSharp"], 26.22, delta=0.2)
        self.assertAlmostEqual(d["c8"]["bCross"], 74.18, delta=0.5)
        self.assertLess(d["c8"]["cRing"], d["c8"]["cTree"])
        self.assertAlmostEqual(d["c8"]["dSharp"], 83.0, delta=0.5)
        self.assertAlmostEqual(d["c8"]["dSharpBw"], 1520.5, delta=2.0)
        self.assertAlmostEqual(d["c8"]["eDeep"], 87.50, delta=0.5)
        self.assertAlmostEqual(d["c8"]["eUccl"], 92.15, delta=0.5)
        self.assertAlmostEqual(d["c8"]["eNccl"], 125.38, delta=0.5)
        self.assertAlmostEqual(d["c8"]["eRoce"], 174.33, delta=0.5)
        self.assertIsNone(d["c8"]["roceSharp"])
        self.assertLess(d["c8"]["uecRing"], d["c8"]["roceRing"])
        self.assertEqual(d["c8"]["n1Ring"], 0.0)

        # Calc 9
        self.assertAlmostEqual(d["c9"]["uPTask"], 65.4736, delta=0.05)
        self.assertAlmostEqual(d["c9"]["uPassPow"], 12.03, delta=0.05)
        self.assertAlmostEqual(d["c9"]["cPTask"], 73.8569, delta=0.05)
        self.assertAlmostEqual(d["c9"]["cPassPow"], 21.98, delta=0.05)
        self.assertAlmostEqual(d["c9"]["pReq"], 99.86, delta=0.02)
        self.assertAlmostEqual(d["c9"]["bPassAt"], 99.968, delta=0.01)
        self.assertAlmostEqual(d["c9"]["bPassPow"], 32.768, delta=0.01)
        self.assertAlmostEqual(d["c9"]["jPo"], 87.0, delta=0.05)
        self.assertAlmostEqual(d["c9"]["jPe"], 51.0, delta=0.05)
        self.assertAlmostEqual(d["c9"]["jKappa"], 0.7347, delta=0.002)
        self.assertAlmostEqual(d["c9"]["jSens"], 90.0, delta=0.05)
        self.assertAlmostEqual(d["c9"]["jSpec"], 85.0, delta=0.05)
        self.assertAlmostEqual(d["c9"]["jTheta"], 53.3333, delta=0.05)
        self.assertGreaterEqual(d["c9"]["singWarn"], 1)
        self.assertGreaterEqual(d["c9"]["singTheta"], 0.0)
        self.assertLessEqual(d["c9"]["singTheta"], 100.0)
        self.assertGreaterEqual(d["c9"]["zeroWarn"], 1)

        # Iter 2 surgical regression guards (BUG-1..BUG-4, OBS-1)
        i2 = d["iter2"]
        self.assertEqual(i2["dsNvfp4Actual"], 25376)
        self.assertEqual(i2["dsNvfp4Row"], 25376)
        self.assertGreaterEqual(i2["dsNvfp4Active"], 1)
        self.assertEqual(i2["dsMxfp4Actual"], 24400)
        self.assertEqual(i2["dsMxfp4Row"], 24400)
        self.assertGreaterEqual(i2["dsMxfp4Active"], 1)
        self.assertEqual(i2["dsInt4Actual"], 25376)
        self.assertEqual(i2["dsInt4Row"], 25376)
        self.assertGreaterEqual(i2["dsInt4Active"], 1)
        self.assertEqual(i2["kimiNvfp4Actual"], i2["kimiNvfp4Row"])
        self.assertEqual(i2["kimiNvfp4Actual"], 25376)
        self.assertGreaterEqual(i2["kimiNvfp4Active"], 1)
        self.assertEqual(i2["dsMlaFp8Override"], 40016)
        self.assertGreaterEqual(i2["dsMlaFp8OverrideActive"], 1)
        self.assertEqual(i2["dsMlaNvfp4Override"], 25376)
        self.assertGreaterEqual(i2["dsMlaNvfp4OverrideActive"], 1)
        self.assertEqual(i2["llFp8Actual"], 163840)
        self.assertGreaterEqual(i2["llFp8Active"], 1)

        self.assertGreater(i2["c6Mut15Active"], i2["c6Mut15Stable"])
        self.assertGreater(i2["c6Mut15Ratio"], 1.0)
        self.assertGreater(i2["c6_5mMut15Active"], i2["c6_5mMut15Stable"])
        self.assertAlmostEqual(i2["c6UntrigActive"], i2["c6UntrigStable"], delta=1e-9)
        self.assertAlmostEqual(i2["c6UntrigRatio"], 1.0, delta=1e-9)

        self.assertLess(i2["c7SlowSpeedup"], 1.0)
        self.assertEqual(i2["c7SlowBreakEven"], 1)
        self.assertNotIn("magicdec_bandwidth_regime", i2["c7SlowWarns"])
        self.assertIn("high_batch_saturation", i2["c7SlowWarns"])
        self.assertIn("magicdec_bandwidth_regime", i2["c7MagicWarns"])

        self.assertAlmostEqual(i2["c8n1Overlap"], 100.0, delta=1e-9)
        self.assertEqual(i2["badValThrows"], 0)

    def test_m5_iter2_react_exact_rounding_and_ui_contracts(self):
        """验证 M5 Iter 2 回归：4×2 ReAct 轨迹消除 .xxxx5 舍入平局，以及 Labs UI/SVG/A11y 合约。"""
        node_bin = shutil.which("node")
        if not node_bin:
            self.skipTest("node 未安装，跳过 ReAct 精确账目 Node 校验")

        node_script = r"""
const path = require('path');
const CE = require(path.join(process.argv[1], 'llm', 'js', 'calc-engine.js'));

const trajectories = [];
for (const sc of CE.REACT_SCENARIOS) {
  for (const modeName of ['withGuardrail', 'naive']) {
    const run = sc.modes[modeName];
    let totIn = 0;
    let totHitExact = 0;
    let cumExact = 0;
    let cumPct = 0;
    let prevCtx = 0;
    const steps = [];
    for (let i = 0; i < run.steps.length; i++) {
      const s = run.steps[i];
      const ctx = s.metrics.contextTokens;
      const pct = s.metrics.kvCacheHitPct;
      const cachedExact = (modeName === 'withGuardrail' && i > 0) ? prevCtx : Math.round(ctx * pct / 100);
      const uncachedExact = ctx - cachedExact;
      const hitPctExact = ctx > 0 ? (cachedExact / ctx) * 100 : 0;
      cumExact += (uncachedExact * 3.0 + cachedExact * 0.3) / 1e6;
      const cachedFromPct = ctx * (pct / 100);
      cumPct += ((ctx - cachedFromPct) * 3.0 + cachedFromPct * 0.3) / 1e6;
      totIn += ctx;
      totHitExact += cachedExact;
      prevCtx = ctx;
      steps.push({
        step: s.step,
        reportedPct: pct,
        calcPct1d: Number(hitPctExact.toFixed(1)),
        reportedCum: s.metrics.cumulativeCostUsd,
        cumExactRaw: cumExact,
        cumExactFixed4: cumExact.toFixed(4),
        cumExactRound4: (Math.round(cumExact * 10000) / 10000).toFixed(4),
        cumPctFixed4: cumPct.toFixed(4),
      });
    }
    trajectories.push({
      id: sc.id,
      mode: modeName,
      reportedTotIn: run.metricsSummary.totalInputTokens,
      calcTotIn: totIn,
      reportedHit: run.metricsSummary.kvHitRatePct,
      calcHit1d: Number((totIn > 0 ? (totHitExact / totIn) * 100 : 0).toFixed(1)),
      reportedCost: run.metricsSummary.estimatedCostUsd,
      finalExactRaw: cumExact,
      finalExactFixed4: cumExact.toFixed(4),
      finalExactRound4: (Math.round(cumExact * 10000) / 10000).toFixed(4),
      finalPctFixed4: cumPct.toFixed(4),
      steps,
    });
  }
}
process.stdout.write(JSON.stringify(trajectories));
"""
        proc = subprocess.run(
            [node_bin, "-e", node_script, str(ROOT)],
            capture_output=True,
            text=True,
            check=False,
            timeout=20,
        )
        self.assertEqual(proc.returncode, 0, f"ReAct 精确舍入校验失败: {proc.stderr or proc.stdout}")
        trajectories = json.loads(proc.stdout)
        self.assertEqual(len(trajectories), 10)

        for tr in trajectories:
            tag = f"{tr['id']}:{tr['mode']}"
            self.assertEqual(tr["reportedTotIn"], tr["calcTotIn"], tag)
            self.assertEqual(tr["reportedHit"], tr["calcHit1d"], tag)
            rep_s = f"{tr['reportedCost']:.4f}"
            py_round_s = f"{round(tr['finalExactRaw'], 4):.4f}"
            py_fmt_s = f"{tr['finalExactRaw']:.4f}"
            self.assertEqual(rep_s, tr["finalExactFixed4"], f"{tag} js toFixed(4) mismatch")
            self.assertEqual(rep_s, tr["finalExactRound4"], f"{tag} js Math.round mismatch")
            self.assertEqual(rep_s, tr["finalPctFixed4"], f"{tag} cumPct toFixed(4) mismatch")
            self.assertEqual(rep_s, py_round_s, f"{tag} python round() mismatch")
            self.assertEqual(rep_s, py_fmt_s, f"{tag} python format() mismatch")
            for st in tr["steps"]:
                s_tag = f"{tag}#step{st['step']}"
                s_rep = f"{st['reportedCum']:.4f}"
                self.assertEqual(s_rep, st["cumExactFixed4"], s_tag)
                self.assertEqual(s_rep, st["cumExactRound4"], s_tag)
                self.assertEqual(s_rep, st["cumPctFixed4"], s_tag)
                self.assertEqual(s_rep, f"{round(st['cumExactRaw'], 4):.4f}", s_tag)
                self.assertEqual(s_rep, f"{st['cumExactRaw']:.4f}", s_tag)
                if tr["mode"] == "withGuardrail":
                    self.assertEqual(st["reportedPct"], st["calcPct1d"], s_tag)

        calc_src = (LLM_JS_DIR / "calc-engine.js").read_text(encoding="utf-8")
        labs_src = (LLM_JS_DIR / "labs.js").read_text(encoding="utf-8")
        labs_v2_src = (LLM_JS_DIR / "labs-v2.js").read_text(encoding="utf-8")

        # Stale Lab 7 comments removed in calc-engine.js & labs.js
        self.assertNotRegex(calc_src, re.compile(r"Lab\s+7", re.IGNORECASE))
        self.assertNotRegex(labs_src, re.compile(r"Lab\s+7", re.IGNORECASE))

        # ReAct mobile button height:auto + min-height:30px defense
        self.assertIn('data-scenario="\' + idx + \'"', labs_src)
        react_btn_match = re.search(r'data-scenario="[^"]*"[^>]*style="([^"]+)"', labs_src)
        self.assertIsNotNone(react_btn_match, "ReAct scenario button missing inline height:auto defense")
        self.assertIn("height:auto", react_btn_match.group(1))
        self.assertIn("min-height:30px", react_btn_match.group(1))

        # Calc 9B buildJudgeSvg geometry: leftX >= 200 and track ends <= 516 (>=148 units before x=664)
        judge_geo = re.search(r"var\s+leftX\s*=\s*(\d+)\s*,\s*barW\s*=\s*(\d+)\s*;", labs_v2_src)
        self.assertIsNotNone(judge_geo, "Calc 9 buildJudgeSvg geometry constants missing")
        left_x, bar_w = int(judge_geo.group(1)), int(judge_geo.group(2))
        self.assertGreaterEqual(left_x, 200)
        self.assertLessEqual(left_x + bar_w, 516)

        # Calc 9 cross-subtab warning isolation
        self.assertIn("w.code === 'pass_pow_k_decay'", labs_v2_src)
        self.assertIn("state.subtab === 'reliability' ? isRelWarn : !isRelWarn", labs_v2_src)

        # Calc 9A XGrammar checkbox updates in place (no renderControlsForTab call inside branch)
        xg_branch = re.search(
            r"if\s*\(ctrl\s*===\s*'constrainedDecoding'\)\s*\{(.*?)return;\s*\}",
            labs_v2_src,
            re.DOTALL,
        )
        self.assertIsNotNone(xg_branch, "Calc 9 constrainedDecoding handler missing")
        self.assertNotIn("renderControlsForTab", xg_branch.group(1))
        self.assertIn("synInput.disabled = state.constrainedDecoding", xg_branch.group(1))

        # Calc 9B focusout listener registered & cleaned up, and Calc 8 intra-node BusBW label + equality guard
        self.assertGreaterEqual(labs_v2_src.count("root.addEventListener('focusout', onEvent);"), 2)
        self.assertGreaterEqual(labs_v2_src.count("root.removeEventListener('focusout', onEvent);"), 2)
        self.assertIn("机内直连 (0 跨机)", labs_v2_src)
        self.assertIn("if (v === state[ctrl]) return;", labs_v2_src)

    def test_m5_iter3_calc_engine_regressions(self):
        """校验 M5 Iter 3 全部 5 项数学/健壮性修复（I2-BUG-1..I2-BUG-5），纯 Python stdlib + Node。"""
        node_bin = shutil.which("node")
        if not node_bin:
            self.skipTest("node 未安装，跳过 M5 Iter 3 CalcEngine 回归校验")

        node_script = r"""
const path = require('path');
const CE = require(path.join(process.argv[1], 'llm', 'js', 'calc-engine.js'));

function isAllFinite(val) {
  if (typeof val === 'number') return Number.isFinite(val);
  if (Array.isArray(val)) return val.every(isAllFinite);
  if (val && typeof val === 'object') {
    for (const k of Object.keys(val)) {
      if (!isAllFinite(val[k])) return false;
    }
  }
  return true;
}

// I2-BUG-1: attentionOverride whitelist & 'auto'/'__proto__'/'unknown' fallback
const models1 = ['deepseek_v3', 'kimi_k2', 'qwen3_next_80b', 'kimi_linear_48b', 'gemma3_27b', 'llama3_70b'];
const attnChecks = [];
for (const m of models1) {
  const base = CE.calcRooflineAndMemory({ model: m, attentionOverride: 'model' });
  for (const ov of ['auto', '__proto__', 'unknown', '   ']) {
    const cur = CE.calcRooflineAndMemory({ model: m, attentionOverride: ov });
    attnChecks.push({
      model: m,
      ov,
      sameMode: cur.kv.mode === base.kv.mode,
      sameBytes: cur.kv.bytesPerToken === base.kv.bytesPerToken,
      sameState: cur.kv.stateBytesPerSeq === base.kv.stateBytesPerSeq,
      activeCount: cur.kv.comparison.filter((c) => c.isActive).length,
    });
  }
}
const t524 = CE.calcRooflineAndMemory({ model: 'deepseek_v3', attentionOverride: 'hybrid_gdn', seqLen: 131072, batchSize: 16 });
const quantMla = CE.calcRooflineAndMemory({ model: 'deepseek_v3', attentionOverride: 'mla', kvPrecision: 'nvfp4' });

// I2-BUG-2: Hostile Proxy, revoked Proxy & throwing getters across ALL 13 calculators
const trapProxy = new Proxy({}, {
  get() { throw new Error('boom_proxy_get'); },
  has() { throw new Error('boom_proxy_has'); },
  ownKeys() { throw new Error('boom_proxy_keys'); },
  getOwnPropertyDescriptor() { throw new Error('boom_proxy_gopd'); },
  getPrototypeOf() { throw new Error('boom_proxy_proto'); },
});
const { proxy: revokedProxy, revoke } = Proxy.revocable({}, {});
revoke();
const trapArrProxy = new Proxy([{}], { get() { throw new Error('boom_arr_proxy'); } });
const getterBoom = {
  get id() { throw new Error('boom_getter_id'); },
  get reward() { throw new Error('boom_getter_reward'); },
  get sparseTflops() { throw new Error('boom_getter_sparse'); },
};

const allFns = [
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
const hostileCases = [];
for (const fnName of allFns) {
  hostileCases.push([fnName + '(trapProxy)', () => CE[fnName](trapProxy)]);
  hostileCases.push([fnName + '(revokedProxy)', () => CE[fnName](revokedProxy)]);
  hostileCases.push([fnName + '(getterBoom)', () => CE[fnName](getterBoom)]);
}
hostileCases.push(['c1.gpu=trapProxy', () => CE.calcRooflineAndMemory({ gpu: trapProxy })]);
hostileCases.push(['c1.gpu.sparseTflops=trapProxy', () => CE.calcRooflineAndMemory({ gpu: { sparseTflops: trapProxy } })]);
hostileCases.push(['c1.gpu=getterBoom', () => CE.calcRooflineAndMemory({ gpu: getterBoom })]);
hostileCases.push(['c1.model=trapProxy', () => CE.calcRooflineAndMemory({ model: trapProxy })]);
hostileCases.push(['c2.model=trapProxy', () => CE.calcParallelism5D({ model: trapProxy, gpu: revokedProxy })]);
hostileCases.push(['c3.gpu=trapProxy', () => CE.calcPDDisaggregation({ gpu: trapProxy, model: getterBoom })]);
hostileCases.push(['c4.model=trapProxy', () => CE.calcAttentionRoPEMoE({ model: trapProxy })]);
hostileCases.push(['c5.rollouts=trapArrProxy', () => CE.calcReasoningRL({ rollouts: trapArrProxy })]);
hostileCases.push(['c5.rollouts=[trapProxy]', () => CE.calcReasoningRL({ rollouts: [trapProxy, getterBoom, revokedProxy] })]);
hostileCases.push(['c7.gpu=trapProxy', () => CE.calcSpeculativeDecoding({ gpu: trapProxy, model: revokedProxy })]);
hostileCases.push(['c8.interconnect=trapProxy', () => CE.calcCollectiveComm({ interconnect: trapProxy })]);
hostileCases.push(['c8.interconnect=getterBoom', () => CE.calcCollectiveComm({ interconnect: getterBoom })]);
hostileCases.push(['lab0b.model=trapProxy', () => CE.calcPrefillDecodeTrace({ modelKey: trapProxy })]);
hostileCases.push(['lab11.provider=trapProxy', () => CE.calcRagVsLongContext({ provider: trapProxy })]);

const hostileFailures = [];
for (const [label, fn] of hostileCases) {
  try {
    const out = fn();
    if (!out || typeof out !== 'object' || !isAllFinite(out)) {
      hostileFailures.push(label + ': non-finite output');
    }
  } catch (err) {
    hostileFailures.push(label + ': threw ' + err.message);
  }
}

// I2-BUG-3: Calc 7 MoE universal slowdown at B=1..256 must NOT emit moe_low_batch_slowdown
const uniSlowBatches = [1, 8, 16, 256].map((B) => {
  const r = CE.calcSpeculativeDecoding({
    model: 'deepseek_v3', gpu: 'h200_sxm', numGpus: 8, weightPrecision: 'fp8', kvPrecision: 'fp8',
    seqLen: 32768, batchSize: B, gamma: 4, alpha: 0.05, draftCostRatio: 1.5,
  });
  return {
    B,
    speedup: r.speedup,
    breakEvenBatch: r.breakEvenBatch,
    lowBatchMoeWarning: r.lowBatchMoeWarning,
    codes: r.warnings.map((w) => w.code),
    messages: r.warnings.map((w) => w.message),
  };
});
const c7d1 = CE.calcSpeculativeDecoding({
  model: 'deepseek_v3', gpu: 'h200_sxm', numGpus: 8, weightPrecision: 'fp8', kvPrecision: 'fp8',
  seqLen: 4096, batchSize: 1, gamma: 4, alpha: 0.75, draftCostRatio: 0.04,
});

// I2-BUG-5: Calc 7 breakEvenBatch search across full [1, 16384] domain
const vrDs = CE.calcSpeculativeDecoding({
  model: 'deepseek_v3', gpu: 'vera_rubin_gpu', numGpus: 8, weightPrecision: 'fp8', kvPrecision: 'fp8',
  seqLen: 16384, batchSize: 4096, gamma: 4, alpha: 0.75, draftCostRatio: 0.04,
});
const vrDsBefore = CE.calcSpeculativeDecoding({
  model: 'deepseek_v3', gpu: 'vera_rubin_gpu', numGpus: 8, weightPrecision: 'fp8', kvPrecision: 'fp8',
  seqLen: 16384, batchSize: 3723, gamma: 4, alpha: 0.75, draftCostRatio: 0.04,
});
const vrDsAt = CE.calcSpeculativeDecoding({
  model: 'deepseek_v3', gpu: 'vera_rubin_gpu', numGpus: 8, weightPrecision: 'fp8', kvPrecision: 'fp8',
  seqLen: 16384, batchSize: 3724, gamma: 4, alpha: 0.75, draftCostRatio: 0.04,
});
const vrKimi = CE.calcSpeculativeDecoding({
  model: 'kimi_k2', gpu: 'vera_rubin_gpu', numGpus: 8, weightPrecision: 'fp8', kvPrecision: 'fp8',
  seqLen: 512, batchSize: 8192, gamma: 4, alpha: 0.75, draftCostRatio: 0.04,
});
const c7a = CE.calcSpeculativeDecoding({
  model: 'llama3_70b', gpu: 'h100_sxm', numGpus: 2, weightPrecision: 'fp8', kvPrecision: 'fp8',
  seqLen: 512, batchSize: 1, gamma: 4, alpha: 0.75, draftCostRatio: 0.04,
});
const c7b = CE.calcSpeculativeDecoding({
  model: 'llama3_70b', gpu: 'h100_sxm', numGpus: 2, weightPrecision: 'fp8', kvPrecision: 'fp8',
  seqLen: 32768, batchSize: 256, gamma: 4, alpha: 0.75, draftCostRatio: 0.04,
});

// I2-BUG-4: Raw token/cost data for all 42 ReAct steps across 10 trajectories (5 scenarios)
const reactData = CE.REACT_SCENARIOS.map((sc) => ({
  id: sc.id,
  modes: ['withGuardrail', 'naive'].map((mode) => {
    const run = sc.modes[mode];
    let prev = 0;
    let cumUncached = 0;
    let cumCached = 0;
    let cumAcc = 0;
    let cumPct = 0;
    const steps = run.steps.map((st, idx) => {
      const ctx = st.metrics.contextTokens;
      const pct = st.metrics.kvCacheHitPct;
      const cached = (mode === 'withGuardrail') ? (idx === 0 ? 0 : prev) : Math.round(ctx * pct / 100);
      const uncached = ctx - cached;
      cumUncached += uncached;
      cumCached += cached;
      prev = ctx;
      cumAcc += (uncached * 3.0 + cached * 0.3) / 1e6;
      const direct = (cumUncached * 3.0 + cumCached * 0.3) / 1e6;
      const cPct = ctx * (pct / 100);
      cumPct += ((ctx - cPct) * 3.0 + cPct * 0.3) / 1e6;
      return {
        step: st.step,
        ctx,
        pct,
        cached,
        uncached,
        cumUncached,
        cumCached,
        reported: st.metrics.cumulativeCostUsd,
        jsAccFixed4: cumAcc.toFixed(4),
        jsDirectFixed4: direct.toFixed(4),
        jsRound4: (Math.round(cumAcc * 10000) / 10000).toFixed(4),
        jsPctFixed4: cumPct.toFixed(4),
      };
    });
    return { mode, summary: run.metricsSummary, steps };
  }),
}));

process.stdout.write(JSON.stringify({
  attnChecks,
  t524Mode: t524.kv.mode,
  t524Active: t524.kv.comparison.filter((c) => c.isActive).length,
  quantMlaBytes: quantMla.kv.bytesPerToken,
  quantMlaActive: quantMla.kv.comparison.filter((c) => c.isActive).length,
  hostileCaseCount: hostileCases.length,
  hostileFailures,
  uniSlowBatches,
  c7d1: {
    speedup: c7d1.speedup,
    breakEvenBatch: c7d1.breakEvenBatch,
    lowBatchMoeWarning: c7d1.lowBatchMoeWarning,
    codes: c7d1.warnings.map((w) => w.code),
  },
  vrDs: {
    speedup: vrDs.speedup,
    breakEvenBatch: vrDs.breakEvenBatch,
    warnings: vrDs.warnings.map((w) => w.message),
    beforeSp: vrDsBefore.speedup,
    atSp: vrDsAt.speedup,
  },
  vrKimiBe: vrKimi.breakEvenBatch,
  c7aBe: c7a.breakEvenBatch,
  c7bBe: c7b.breakEvenBatch,
  c7bCodes: c7b.warnings.map((w) => w.code),
  reactData,
}));
"""
        proc = subprocess.run(
            [node_bin, "-e", node_script, str(ROOT)],
            capture_output=True,
            text=True,
            check=False,
            timeout=25,
        )
        self.assertEqual(proc.returncode, 0, f"M5 Iter 3 Node 回归脚本失败: {proc.stderr or proc.stdout}")
        d = json.loads(proc.stdout)

        # I2-BUG-1 assertions
        self.assertEqual(len(d["attnChecks"]), 24)
        for chk in d["attnChecks"]:
            self.assertTrue(chk["sameMode"], f"I2-BUG-1 mode mismatch: {chk}")
            self.assertTrue(chk["sameBytes"], f"I2-BUG-1 bytes mismatch: {chk}")
            self.assertTrue(chk["sameState"], f"I2-BUG-1 state mismatch: {chk}")
            self.assertEqual(chk["activeCount"], 1, f"I2-BUG-1 active row count != 1: {chk}")
        self.assertEqual(d["t524Mode"], "hybrid_gdn")
        self.assertEqual(d["t524Active"], 1)
        self.assertEqual(d["quantMlaBytes"], 25376)
        self.assertEqual(d["quantMlaActive"], 1)

        # I2-BUG-2 assertions
        self.assertGreaterEqual(d["hostileCaseCount"], 53)
        self.assertEqual(d["hostileFailures"], [], f"I2-BUG-2 hostile Proxy/getter failures: {d['hostileFailures']}")

        # I2-BUG-3 assertions
        for row in d["uniSlowBatches"]:
            self.assertLess(row["speedup"], 1.0, row)
            self.assertEqual(row["breakEvenBatch"], 1, row)
            self.assertFalse(row["lowBatchMoeWarning"], row)
            self.assertNotIn("moe_low_batch_slowdown", row["codes"], row)
            self.assertIn("high_batch_saturation", row["codes"], row)
            for msg in row["messages"]:
                self.assertNotIn(">2×", msg, row)
        self.assertAlmostEqual(d["c7d1"]["speedup"], 0.955, delta=0.005)
        self.assertTrue(d["c7d1"]["lowBatchMoeWarning"])
        self.assertIn("moe_low_batch_slowdown", d["c7d1"]["codes"])
        self.assertGreater(d["c7d1"]["breakEvenBatch"], 1)

        # I2-BUG-5 assertions
        self.assertEqual(d["vrDs"]["breakEvenBatch"], 3724)
        self.assertLess(d["vrDs"]["speedup"], 1.0)
        self.assertGreaterEqual(d["vrDs"]["beforeSp"], 1.0)
        self.assertLess(d["vrDs"]["atSp"], 1.0)
        self.assertTrue(any("B_be=3724" in m for m in d["vrDs"]["warnings"]), d["vrDs"]["warnings"])
        self.assertEqual(d["vrKimiBe"], 7343)
        self.assertEqual(d["c7aBe"], 162)
        self.assertIsNone(d["c7bBe"])
        self.assertIn("magicdec_bandwidth_regime", d["c7bCodes"])

        # I2-BUG-4 assertions: exact Decimal ROUND_HALF_UP & ROUND_HALF_EVEN + direct sum across ALL 42 steps (5 scenarios)
        total_steps = 0
        for sc in d["reactData"]:
            for m in sc["modes"]:
                tag = f"{sc['id']}:{m['mode']}"
                tot_in = sum(st["ctx"] for st in m["steps"])
                tot_cached = sum(st["cached"] for st in m["steps"])
                weighted_hit = round((sum(st["ctx"] * (st["pct"] / 100.0) for st in m["steps"]) / tot_in) * 1000) / 10
                exact_hit = round((tot_cached / tot_in) * 100, 1)
                self.assertEqual(m["summary"]["totalInputTokens"], tot_in, tag)
                self.assertEqual(m["summary"]["kvHitRatePct"], exact_hit, tag)
                self.assertEqual(m["summary"]["kvHitRatePct"], weighted_hit, tag)
                for st in m["steps"]:
                    total_steps += 1
                    s_tag = f"{tag}#step{st['step']}"
                    exact_dec = (
                        Decimal(st["cumUncached"]) * Decimal("3.0")
                        + Decimal(st["cumCached"]) * Decimal("0.3")
                    ) / Decimal("1000000")
                    self.assertNotEqual(
                        (exact_dec * Decimal("10000")) % Decimal("1"),
                        Decimal("0.5"),
                        f"I2-BUG-4 .xxxx5 half-tie detected at {s_tag}: exact={exact_dec}",
                    )
                    dec_up = str(exact_dec.quantize(Decimal("0.0001"), rounding=ROUND_HALF_UP))
                    dec_even = str(exact_dec.quantize(Decimal("0.0001"), rounding=ROUND_HALF_EVEN))
                    self.assertEqual(dec_up, dec_even, f"{s_tag} Decimal UP != EVEN ({exact_dec})")
                    direct_py = (st["cumUncached"] * 3.0 + st["cumCached"] * 0.3) / 1e6
                    rep_s = f"{st['reported']:.4f}"
                    self.assertEqual(rep_s, dec_even, s_tag)
                    self.assertEqual(rep_s, st["jsAccFixed4"], s_tag)
                    self.assertEqual(rep_s, st["jsDirectFixed4"], s_tag)
                    self.assertEqual(rep_s, st["jsRound4"], s_tag)
                    self.assertEqual(rep_s, st["jsPctFixed4"], s_tag)
                    self.assertEqual(rep_s, f"{round(direct_py, 4):.4f}", s_tag)
                    self.assertEqual(rep_s, f"{direct_py:.4f}", s_tag)
        self.assertEqual(total_steps, 42)

    def test_m5_iter4_calc7_moe_wcurve_and_calc3_swa_regressions(self):
        """校验 M5 Iter 4 数学修复：I3-BUG-1（Calc 7 MoE W-曲线拐点与告警路由）与 I3-BUG-2（Calc 3 Gemma-3 SWA 短提示词 KV 传输）。"""
        node_bin = shutil.which("node")
        if not node_bin:
            self.skipTest("node 未安装，跳过 M5 Iter 4 CalcEngine 回归校验")

        node_script = r"""
const path = require('path');
const CE = require(path.join(process.argv[1], 'llm', 'js', 'calc-engine.js'));

// I3-BUG-1 Case A: kimi_linear_48b Lab 7 default sliders
const klBase = {
  model: 'kimi_linear_48b', gpu: 'h100_sxm', numGpus: 2,
  weightPrecision: 'fp8', kvPrecision: 'fp8', seqLen: 512,
  gamma: 4, alpha: 0.75, draftCostRatio: 0.04,
};
const kl1 = CE.calcSpeculativeDecoding({ ...klBase, batchSize: 1 });
const kl2 = CE.calcSpeculativeDecoding({ ...klBase, batchSize: 2 });
const kl256 = CE.calcSpeculativeDecoding({ ...klBase, batchSize: 256 });
const klEnd = CE.calcSpeculativeDecoding({ ...klBase, batchSize: 16384 });

// I3-BUG-1 Case B: kimi_linear_48b H200 S=32768 MagicDec
const klMagic = CE.calcSpeculativeDecoding({
  model: 'kimi_linear_48b', gpu: 'h200_sxm', numGpus: 2,
  weightPrecision: 'fp8', kvPrecision: 'fp8', seqLen: 32768,
  gamma: 4, alpha: 0.75, draftCostRatio: 0.04, batchSize: 256,
});

// I3-BUG-1 Case C: deepseek_v3 H200 8-GPU S=4096 a=0.80 (B_be=1301)
const dsBase = {
  model: 'deepseek_v3', gpu: 'h200_sxm', numGpus: 8,
  weightPrecision: 'fp8', kvPrecision: 'fp8', seqLen: 4096,
  gamma: 4, alpha: 0.80, draftCostRatio: 0.04,
};
const ds2 = CE.calcSpeculativeDecoding({ ...dsBase, batchSize: 2 });
const ds1300 = CE.calcSpeculativeDecoding({ ...dsBase, batchSize: 1300 });
const ds1301 = CE.calcSpeculativeDecoding({ ...dsBase, batchSize: 1301 });

// I3-BUG-1 Case D: kimi_k2 H100 8-GPU S=4096 MTP g=1 a=0.75 (B_be=12904)
const kkBase = {
  model: 'kimi_k2', gpu: 'h100_sxm', numGpus: 8,
  weightPrecision: 'fp8', kvPrecision: 'fp8', seqLen: 4096,
  gamma: 1, alpha: 0.75, draftCostRatio: 0.04,
};
const kk2 = CE.calcSpeculativeDecoding({ ...kkBase, batchSize: 2 });
const kk12903 = CE.calcSpeculativeDecoding({ ...kkBase, batchSize: 12903 });
const kk12904 = CE.calcSpeculativeDecoding({ ...kkBase, batchSize: 12904 });

// Edge 1: B=1 is global max (> recovery peak) while B=2 dips and recovers at B=5 (< B_be=6)
const peak1Gpu = { id: 'g_peak1', hbmBwTBps: 4.8, fp8DenseTflops: 4.8 * 12, bf16DenseTflops: 2.4 * 12, supportsFp4: false, hbmGB: 141 };
const peak1Res = CE.calcSpeculativeDecoding({
  model: 'deepseek_v3', gpu: peak1Gpu, numGpus: 8,
  weightPrecision: 'fp8', kvPrecision: 'fp8', seqLen: 4096,
  gamma: 4, alpha: 0.82, draftCostRatio: 0.04, batchSize: 2,
});

// Edge 2: B=1 >= 1.0 only, B>=2 all < 1.0 (no recovery -> B_be=2, lowBatchMoeWarning=false, high_batch_saturation)
const noRecGpu = { id: 'g_norec', hbmBwTBps: 20, fp8DenseTflops: 100, bf16DenseTflops: 50, supportsFp4: false, hbmGB: 80 };
const noRecModel = { id: 'm_norec', isMoE: true, totalParams: 80e9, activeParams: 20e9, numRoutedExperts: 128, topKExperts: 4, layers: 32, numHeads: 32, numKvHeads: 8, headDim: 128, attentionType: 'gqa' };
const noRecRes = CE.calcSpeculativeDecoding({
  model: noRecModel, gpu: noRecGpu, numGpus: 1,
  weightPrecision: 'fp8', kvPrecision: 'fp8', seqLen: 512,
  gamma: 4, alpha: 0.69, draftCostRatio: 0.04, batchSize: 2,
});

// Swept MoE invariant matrix (4 MoE models x 3 GPUs x 3 seqLens x 3 gammas x 4 alphas x 5 batches = 2,160 evals)
let sweptCount = 0;
let geBeAboveOne = 0;
let falseHighSatOnDip = 0;
let uniSlowMoeWarn = 0;
let magicBelowOne = 0;
let badRecSuggest = 0;
for (const model of ['deepseek_v3', 'qwen3_next_80b', 'kimi_k2', 'kimi_linear_48b']) {
  for (const gpu of ['h100_sxm', 'h200_sxm', 'vera_rubin_gpu']) {
    for (const seqLen of [512, 4096, 32768]) {
      for (const gamma of [1, 4, 8]) {
        for (const alpha of [0.20, 0.65, 0.75, 0.80]) {
          for (const B of [1, 2, 16, 256, 2048]) {
            sweptCount++;
            const r = CE.calcSpeculativeDecoding({
              model, gpu, numGpus: 8, weightPrecision: 'fp8', kvPrecision: 'fp8',
              seqLen, gamma, alpha, draftCostRatio: 0.04, batchSize: B,
            });
            const codes = r.warnings.map((w) => w.code);
            if (r.breakEvenBatch !== null && B >= r.breakEvenBatch && r.speedup >= 1.0) geBeAboveOne++;
            if (codes.includes('high_batch_saturation') && r.current.verifyRegime === 'memory_bound' && r.breakEvenBatch !== 1 && (r.breakEvenBatch === null || B < r.breakEvenBatch)) {
              falseHighSatOnDip++;
            }
            if (r.breakEvenBatch === 1 && codes.includes('moe_low_batch_slowdown')) uniSlowMoeWarn++;
            if (codes.includes('magicdec_bandwidth_regime') && r.speedup < 1.0) magicBelowOne++;
            const mWarn = r.warnings.find((w) => w.code === 'moe_low_batch_slowdown');
            if (mWarn) {
              const m = mWarn.message.match(/如 B=(\d+)）可恢复至最高 (\d+\.\d+)×/);
              if (!m || Number(m[1]) <= B || Number(m[2]) < 1.0) badRecSuggest++;
            }
          }
        }
      }
    }
  }
}

// I3-BUG-2: Calc 3 vs Calc 1 KV transfer byte parity for gemma3_27b (swa_5_1) + non-SWA control models
const swaParity = [];
for (const kvPrec of ['bf16', 'fp8', 'nvfp4']) {
  for (const pLen of [128, 256, 512, 1024, 4096, 32768]) {
    const c1 = CE.calcRooflineAndMemory({ model: 'gemma3_27b', kvPrecision: kvPrec, promptLen: pLen, seqLen: pLen, batchSize: 1 });
    const c3 = CE.calcPDDisaggregation({ model: 'gemma3_27b', kvPrecision: kvPrec, promptLen: pLen, outputLen: 128 });
    swaParity.push({ kvPrec, pLen, c1: c1.kv.perSeqBytes, c3: c3.baseLatencies.kvTransferBytes });
  }
}
const ctrlParity = [];
for (const model of ['llama3_70b', 'deepseek_v3', 'qwen3_next_80b', 'kimi_linear_48b']) {
  for (const pLen of [128, 4096]) {
    const c1 = CE.calcRooflineAndMemory({ model, promptLen: pLen, seqLen: pLen, batchSize: 1 });
    const c3 = CE.calcPDDisaggregation({ model, promptLen: pLen, outputLen: 128 });
    ctrlParity.push({ model, pLen, c1: c1.kv.perSeqBytes, c3: c3.baseLatencies.kvTransferBytes });
  }
}

process.stdout.write(JSON.stringify({
  kl: {
    b1Be: kl1.breakEvenBatch,
    b2Sp: kl2.speedup,
    b2Regime: kl2.current.verifyRegime,
    b2Be: kl2.breakEvenBatch,
    b2LowMoe: kl2.lowBatchMoeWarning,
    b2Codes: kl2.warnings.map((w) => w.code),
    b2Msg: kl2.warnings[0] ? kl2.warnings[0].message : '',
    b256Sp: kl256.speedup,
    b256Be: kl256.breakEvenBatch,
    b256Warns: kl256.warnings.map((w) => w.code),
    bEndSp: klEnd.speedup,
    magicBe: klMagic.breakEvenBatch,
    magicCodes: klMagic.warnings.map((w) => w.code),
  },
  ds: {
    b2Be: ds2.breakEvenBatch,
    b2LowMoe: ds2.lowBatchMoeWarning,
    b2Codes: ds2.warnings.map((w) => w.code),
    b2Msg: ds2.warnings[0] ? ds2.warnings[0].message : '',
    b1300Sp: ds1300.speedup,
    b1301Sp: ds1301.speedup,
    b1301Codes: ds1301.warnings.map((w) => w.code),
    b1301Msg: ds1301.warnings[0] ? ds1301.warnings[0].message : '',
  },
  kk: {
    b2Be: kk2.breakEvenBatch,
    b2LowMoe: kk2.lowBatchMoeWarning,
    b2Codes: kk2.warnings.map((w) => w.code),
    b2Msg: kk2.warnings[0] ? kk2.warnings[0].message : '',
    b12903Sp: kk12903.speedup,
    b12904Sp: kk12904.speedup,
  },
  peak1: {
    be: peak1Res.breakEvenBatch,
    lowMoe: peak1Res.lowBatchMoeWarning,
    codes: peak1Res.warnings.map((w) => w.code),
    msg: peak1Res.warnings[0] ? peak1Res.warnings[0].message : '',
  },
  noRec: {
    be: noRecRes.breakEvenBatch,
    lowMoe: noRecRes.lowBatchMoeWarning,
    codes: noRecRes.warnings.map((w) => w.code),
  },
  sweep: { sweptCount, geBeAboveOne, falseHighSatOnDip, uniSlowMoeWarn, magicBelowOne, badRecSuggest },
  swaParity,
  ctrlParity,
}));
"""
        proc = subprocess.run(
            [node_bin, "-e", node_script, str(ROOT)],
            capture_output=True,
            text=True,
            check=False,
            timeout=25,
        )
        self.assertEqual(proc.returncode, 0, f"M5 Iter 4 Node 回归脚本失败: {proc.stderr or proc.stdout}")
        d = json.loads(proc.stdout)

        # I3-BUG-1 assertions
        kl = d["kl"]
        self.assertIsNone(kl["b1Be"])
        self.assertIsNone(kl["b2Be"])
        self.assertIsNone(kl["b256Be"])
        self.assertTrue(kl["b2LowMoe"])
        self.assertLess(kl["b2Sp"], 1.0)
        self.assertEqual(kl["b2Regime"], "memory_bound")
        self.assertEqual(kl["b2Codes"], ["moe_low_batch_slowdown"])
        self.assertIn("2.63×", kl["b2Msg"])
        self.assertAlmostEqual(kl["b256Sp"], 2.6294, delta=0.002)
        self.assertEqual(kl["b256Warns"], [])
        self.assertGreaterEqual(kl["bEndSp"], 1.0)
        self.assertIsNone(kl["magicBe"])
        self.assertIn("magicdec_bandwidth_regime", kl["magicCodes"])

        ds = d["ds"]
        self.assertEqual(ds["b2Be"], 1301)
        self.assertTrue(ds["b2LowMoe"])
        self.assertEqual(ds["b2Codes"], ["moe_low_batch_slowdown"])
        self.assertIn("B=333", ds["b2Msg"])
        self.assertIn("2.90×", ds["b2Msg"])
        self.assertGreaterEqual(ds["b1300Sp"], 1.0)
        self.assertLess(ds["b1301Sp"], 1.0)
        self.assertEqual(ds["b1301Codes"], ["high_batch_saturation"])
        self.assertIn("B_be=1301", ds["b1301Msg"])

        kk = d["kk"]
        self.assertEqual(kk["b2Be"], 12904)
        self.assertTrue(kk["b2LowMoe"])
        self.assertEqual(kk["b2Codes"], ["moe_low_batch_slowdown"])
        self.assertIn("1.68×", kk["b2Msg"])
        self.assertGreaterEqual(kk["b12903Sp"], 1.0)
        self.assertLess(kk["b12904Sp"], 1.0)

        self.assertEqual(d["peak1"]["be"], 6)
        self.assertTrue(d["peak1"]["lowMoe"])
        self.assertEqual(d["peak1"]["codes"], ["moe_low_batch_slowdown"])
        self.assertIn("B=5", d["peak1"]["msg"])

        self.assertEqual(d["noRec"]["be"], 2)
        self.assertFalse(d["noRec"]["lowMoe"])
        self.assertEqual(d["noRec"]["codes"], ["high_batch_saturation"])

        sw = d["sweep"]
        self.assertEqual(sw["sweptCount"], 2160)
        self.assertEqual(sw["geBeAboveOne"], 0)
        self.assertEqual(sw["falseHighSatOnDip"], 0)
        self.assertEqual(sw["uniSlowMoeWarn"], 0)
        self.assertEqual(sw["magicBelowOne"], 0)
        self.assertEqual(sw["badRecSuggest"], 0)

        # I3-BUG-2 assertions
        expected_bf16 = {
            128: 65011712,
            256: 130023424,
            512: 260046848,
            1024: 520093696,
        }
        self.assertEqual(len(d["swaParity"]), 18)
        for row in d["swaParity"]:
            self.assertEqual(row["c3"], row["c1"], f"I3-BUG-2 gemma3_27b mismatch: {row}")
            if row["kvPrec"] == "bf16" and row["pLen"] in expected_bf16:
                self.assertEqual(row["c3"], expected_bf16[row["pLen"]], row)
        for row in d["ctrlParity"]:
            self.assertEqual(row["c3"], row["c1"], f"Calc 3 control parity mismatch: {row}")

    def test_html_collector_edge_cases(self):
        """验证 _HtmlCollector 准确排除隐藏/非正文中文并捕获未转义代码标签、每组代码标签页、SVG 继承字号、无类型折叠块、非法 lab-mount 与缺漏 rel。"""
        sample = """
        <p>可见中文四字<br>再加两字</p>
        <details class="optional-deep deep-derivation"><summary>折叠</summary><p>合法正文</p></details>
        <details class="optional-deep"><summary>无类</summary></details>
        <svg class="tech-diagram"><text font-size="10">图示字</text><text style="font-size: 12px">正常</text></svg>
        <span hidden>隐藏一</span>
        <span aria-hidden="true">隐藏二</span>
        <span class="sr-only">隐藏三</span>
        <div class="lab-mount" data-lab="calc-1" data-mode="kv">实验字</div>
        <div style="display: none">隐四</div>
        <div style="visibility: hidden">隐五</div>
        <div style="opacity: 0">隐六</div>
        <div style="font-size: 0px">隐七</div>
        <div style="font-size: .0px">隐八</div>
        <div style="display: none ! important">隐九</div>
        <div style="opacity: 0 ! important">隐十</div>
        <div style="font-size: 0px ! important">隐十一</div>
        <div style="opacity: .02">隐十二</div>
        <div style="opacity: 2%">隐十三</div>
        <div style="font-size: 0.5px">隐十四</div>
        <div style="font-size: 0.01rem">隐十五</div>
        <div style="font-size: 0%">隐十六</div>
        <div style="/* c */ display: none">隐十七</div>
        <div style="opacity: 0.5">显一</div>
        <div style="font-size: 10px">显二</div>
        <div style="font-size: 0.9rem">显三</div>
        <script>const x = '脚本字';</script>
        <pre class="code-block"><code data-lang="cpp">std::vector<int> v;\nline2</code></pre>
        <pre class="code-block"><code>outer <code>nested</code> tail</code></pre>
        <div class="code-tabs">
          <div class="code-tablist"><button role="tab">A</button><button role="tab">B</button><button role="tab">C</button></div>
          <div class="code-tab-panel">P1</div>
        </div>
        <div class="code-tabs">
          <div class="code-tablist"><button role="tab">D</button></div>
          <div class="code-tab-panel">P2</div><div class="code-tab-panel">P3</div><div class="code-tab-panel">P4</div>
        </div>
        <div class="code-tabs"></div>
        <div class="runbook-box"><table class="runbook-table"><tr><th>H</th></tr><tr><td>R1</td></tr><tr><td>R2</td></tr></table></div>
        <div data-lab="calc-1">缺类</div>
        <div class="lab-mount">缺属</div>
        <a href="https://example.com/bad" target="_blank" rel="noopener">bad</a>
        <a href="https://example.com/ok" target="_blank" rel="noopener noreferrer">ok</a>
        <a href="#a1/sec-1">link</a>
        """
        c = _HtmlCollector()
        c.feed(sample)
        c.close()

        # Visible CJK: "可见中文四字"(6) + "再加两字"(4) + "折叠"(2) + "合法正文"(4) + "无类"(2)
        #              + "显一"(2) + "显二"(2) + "显三"(2) + "缺类"(2) = 26
        # Note: <div class="lab-mount">缺属</div> is skipped via _CJK_SKIP_CLASSES.
        self.assertEqual(c.cjk_non_svg, 26)
        self.assertEqual(c.svg_in_diagram_scroll, 0)
        self.assertEqual(c.svg_text_font_sizes, [10.0, 12.0])
        self.assertEqual(c.optional_deep_count, 2)
        self.assertEqual(c.optional_deep_untyped, 1)
        self.assertEqual(c.bad_code_inner_tags, ["int", "code"])
        self.assertEqual(c.code_block_lines, [2, 1])
        self.assertEqual(c.code_tabs_count, 3)
        self.assertEqual(c.code_tab_buttons, 4)
        self.assertEqual(c.code_tab_panels, 4)
        self.assertEqual(c.code_tab_groups, [(3, 1), (1, 3), (0, 0)])
        self.assertEqual(c.runbook_rows, 2)
        self.assertEqual(c.lab_mounts, [("calc-1", "kv")])
        self.assertEqual(
            c.bad_lab_mounts,
            [("div", "", "calc-1"), ("div", "lab-mount", "")],
        )
        self.assertEqual(c.blank_missing_rel, ["https://example.com/bad"])
        self.assertIn("a1", c.internal_chapter_links)

        # Direct _is_hidden_inline_style unit checks (evasion + visible controls)
        for hidden_css in (
            "font-size: .0px",
            "display: none ! important",
            "visibility: collapse ! important",
            "opacity: 0 ! important",
            "font-size: 0px ! important",
            "opacity: .02",
            "opacity: 2%",
            "font-size: 0.5px",
            "font-size: 0.01rem",
            "font-size: 0%",
            "/* comment */ display: none",
            "/* a; b */ font-size: /* c */ .0px ! important",
        ):
            self.assertTrue(_is_hidden_inline_style(hidden_css), f"应判定为隐藏样式: {hidden_css!r}")
        for visible_css in (
            "opacity: 0.5",
            "opacity: 1",
            "opacity: 10%",
            "font-size: 10px",
            "font-size: 12px",
            "font-size: 0.9rem",
        ):
            self.assertFalse(_is_hidden_inline_style(visible_css), f"不应误判可见样式为隐藏: {visible_css!r}")

        # Direct _parse_svg_font_size & inherited SVG font-size / precedence checks
        self.assertAlmostEqual(_parse_svg_font_size("0.5rem"), 8.0)
        self.assertAlmostEqual(_parse_svg_font_size("9px ! important"), 9.0)
        self.assertAlmostEqual(_parse_svg_font_size(".5px"), 0.5)
        self.assertAlmostEqual(_parse_svg_font_size("/* c */ 9pt ! important"), 12.0)
        self.assertAlmostEqual(_parse_svg_font_size("0.5em", base_px=12.0), 6.0)
        self.assertAlmostEqual(_parse_svg_font_size("50%", base_px=12.0), 6.0)

        svg_sample = """
        <svg class="tech-diagram">
          <text font-size="0.5rem">tiny-rem</text>
          <g font-size="8"><text>tiny-inherited</text></g>
          <text font-size="9px ! important">imp</text>
          <text font-size=".5px">dot</text>
          <text font-size="9" style="font-size: 12px">style-wins</text>
          <text font-size="12" style="font-size: 9px">style-wins-small</text>
          <text font-size="8"><tspan>tspan-inherited</tspan></text>
          <g font-size="12"><text font-size="0.5em">em-child</text></g>
        </svg>
        """
        sc = _HtmlCollector()
        sc.feed(svg_sample)
        sc.close()
        self.assertEqual(sc.svg_text_font_sizes, [8.0, 8.0, 9.0, 0.5, 12.0, 9.0, 8.0, 8.0, 6.0])

    def test_h2_2026_expansion_content_and_calc_contracts(self):
        """校验 2026 H2 全量更新：13 个新增章节锚点、MI455X/Ironwood/Qwen4 预设及 Calc 5 GDPO 数学不变量。"""
        expected_anchors = [
            ("content-overview.js", "token-economics-four-metrics"),
            ("content-infra.js", "a1-hetero-racks-2026"),
            ("content-infra.js", "a3-late2026-serving-ops"),
            ("content-infra-2.js", "a5-ualink-open-scaleup"),
            ("content-training.js", "b1-engram-mhc-qwen4"),
            ("content-training-2.js", "b4-mopd-distilled-rl"),
            ("content-training-2.js", "b4-multi-reward-code-quality"),
            ("content-training-2.js", "b6-bitwise-sleep-infra"),
            ("content-agent.js", "c3-skills-over-mcp-aaif"),
            ("content-agent-2.js", "c4-openai-harness-gc"),
            ("content-agent-2.js", "c4-streaming-video-gui"),
            ("content-agent-2.js", "c5-anthropic-43k-graph-eng"),
            ("content-agent-2.js", "c6-code-quality-benchmarks-2026"),
        ]
        for fname, anchor in expected_anchors:
            txt = (LLM_JS_DIR / fname).read_text(encoding="utf-8")
            self.assertIn(f'id="{anchor}"', txt, f"{fname} 缺少 2026 H2 新增锚点 id=\"{anchor}\"")

        node_bin = shutil.which("node")
        if not node_bin:
            self.skipTest("node 未安装，跳过 2026 H2 calc-engine Node 校验")

        node_script = r"""
const path = require('path');
const CE = require(path.join(process.argv[1], 'llm', 'js', 'calc-engine.js'));

const mi = CE.calcRooflineAndMemory({ gpu: 'amd_mi455x', model: 'deepseek_v3', precision: 'mxfp4', batchSize: 16, seqLen: 8192 });
const miBf16 = CE.calcRooflineAndMemory({ gpu: 'amd_mi455x', model: 'deepseek_v3', precision: 'bf16', batchSize: 16, seqLen: 8192 });
const tpu = CE.calcRooflineAndMemory({ gpu: 'tpu_v7_ironwood', model: 'llama3_70b', precision: 'fp4', batchSize: 16, seqLen: 8192 });
const tpuFp8 = CE.calcRooflineAndMemory({ gpu: 'tpu_v7_ironwood', model: 'llama3_70b', precision: 'fp8', batchSize: 16, seqLen: 8192 });
const q4 = CE.calcRooflineAndMemory({ gpu: 'gb300_gpu', model: 'qwen4_35b_a3b', precision: 'fp8', batchSize: 1, seqLen: 1048576 });

const gMixed = CE.calcMultiRewardGDPO({ scenario: 'mixed_gate', w0: 1.0, w1: 0.60, w2: 0.65, marginRatio: 0.45 });
const gAllPass = CE.calcMultiRewardGDPO({ scenario: 'all_pass_quality', w0: 1.0, w1: 0.60, w2: 0.65, marginRatio: 0.45 });
const gHack = CE.calcMultiRewardGDPO({ scenario: 'hack_attempt', w0: 1.0, w1: 0.60, w2: 0.65, marginRatio: 0.45 });
const gHostile = CE.calcMultiRewardGDPO({ scenario: 'mixed_gate', w0: Number.MIN_VALUE, w1: NaN, w2: Infinity, marginRatio: -5 });

function collectNonFinite(val, pth, out) {
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) out.push(pth + '=' + String(val));
  } else if (Array.isArray(val)) {
    for (let i = 0; i < val.length; i++) collectNonFinite(val[i], pth + '[' + i + ']', out);
  } else if (val && typeof val === 'object') {
    for (const k of Object.keys(val)) collectNonFinite(val[k], pth + '.' + k, out);
  }
}
const bad = [];
collectNonFinite({ mi, miBf16, tpu, tpuFp8, q4, gMixed, gAllPass, gHack, gHostile }, 'root', bad);

process.stdout.write(JSON.stringify({
  bad,
  miRidgeFp4: mi.hardware.ridgePoint,
  miRidgeBf16: miBf16.hardware.ridgePoint,
  miBf16Dense: CE.GPU_PRESETS.amd_mi455x.bf16DenseTflops,
  miSparse: CE.GPU_PRESETS.amd_mi455x.sparseTflops,
  tpuRidgeFp8: tpuFp8.hardware.ridgePoint,
  tpuWarnings: (tpu.warnings || []).map(w => w.code),
  q4ActiveParams: CE.MODEL_PRESETS.qwen4_35b_a3b.activeParams,
  q4HostNgramParams: CE.MODEL_PRESETS.qwen4_35b_a3b.hostNgramParams,
  q4KvGiB: q4.kv.perSeqGiB,
  q4HostNote: (q4.model && q4.model.hostMemoryNote) || '',
  hasGdpoFn: typeof CE.calcMultiRewardGDPO === 'function',
  mixedNaiveInversion: gMixed.naiveGrpo.monotonicityInverted,
  mixedGdpoPreserved: gMixed.conditionalGdpo.monotonicityPreserved,
  mixedGdpoMargin: gMixed.conditionalGdpo.passFailMargin,
  allPassSignal: gAllPass.conditionalGdpo.allPassSignalActive,
  allPassRankSpread: gAllPass.rollouts[0].gdpoAdvantage - gAllPass.rollouts[gAllPass.rollouts.length - 1].gdpoAdvantage,
  hackNaiveInversion: gHack.naiveGrpo.monotonicityInverted,
  hackGdpoPreserved: gHack.conditionalGdpo.monotonicityPreserved,
}));
"""
        proc = subprocess.run(
            [node_bin, "-e", node_script, str(ROOT)],
            capture_output=True,
            text=True,
            check=False,
            timeout=20,
        )
        self.assertEqual(proc.returncode, 0, f"2026 H2 calc-engine 校验失败: {proc.stderr or proc.stdout}")
        d = json.loads(proc.stdout)
        self.assertEqual(d["bad"], [], f"检测到非有限值: {d['bad'][:10]}")
        self.assertTrue(d["hasGdpoFn"])
        self.assertEqual(d["miBf16Dense"], 5000)
        self.assertEqual(d["miSparse"], {"bf16": 10100, "fp8": None, "fp4": None})
        self.assertAlmostEqual(d["miRidgeFp4"], 40300.0 / 23.3, delta=0.5)
        self.assertAlmostEqual(d["miRidgeBf16"], 5000.0 / 23.3, delta=0.5)
        self.assertAlmostEqual(d["tpuRidgeFp8"], 4614.0 / 7.38, delta=0.5)
        self.assertIn("fp4_unsupported", d["tpuWarnings"])
        self.assertEqual(d["q4ActiveParams"], 3.8e9)
        self.assertEqual(d["q4HostNgramParams"], 20.5e9)
        self.assertGreater(d["q4KvGiB"], 5.0)
        self.assertLess(d["q4KvGiB"], 8.5)
        self.assertIn("20B", d["q4HostNote"])
        self.assertIn("20.5B", d["q4HostNote"])
        self.assertTrue(d["mixedNaiveInversion"], "mixed_gate 下 Naive GRPO 应复现单调性反转")
        self.assertTrue(d["mixedGdpoPreserved"], "mixed_gate 下 Conditional GDPO 必须保持硬门禁单调性")
        self.assertGreater(d["mixedGdpoMargin"], 0.2)
        self.assertTrue(d["allPassSignal"], "all_pass_quality 下 Conditional GDPO 应激活全过质量排序信号")
        self.assertGreater(d["allPassRankSpread"], 1.5)
        self.assertTrue(d["hackNaiveInversion"], "hack_attempt 下 Naive GRPO 应复现单调性反转")
        self.assertTrue(d["hackGdpoPreserved"], "hack_attempt 下 Conditional GDPO 必须保持硬门禁单调性")

    def test_dec25_2026_accuracy_and_citation_regressions(self):
        """校验 2026-12-25 准确性审计回归：清理误引/泄漏/拼写错误、Labs 精度标签及关键新引用。"""
        js_files = sorted(LLM_JS_DIR.glob("*.js"))
        self.assertTrue(js_files, "llm/js/ 目录下应存在 JS 文件")

        forbidden_markers = [
            "Cartesia Sonic 4",
            "PROJECT.md",
            "CAKE Kernel DSL",
            "sparsedisk/2",
        ]
        all_js_corpus = []
        for js_path in js_files:
            txt = js_path.read_text(encoding="utf-8")
            all_js_corpus.append(txt)
            lower_txt = txt.lower()
            for marker in forbidden_markers:
                self.assertFalse(
                    marker.lower() in lower_txt,
                    f"{js_path.name} 不应包含已废弃/错误标记 {marker!r}",
                )

        labs_txt = (LLM_JS_DIR / "labs.js").read_text(encoding="utf-8")
        self.assertTrue("id: 'mi455x_dsv3', label: 'DeepSeek-V3 · 4×MI455X MXFP4'" in labs_txt, "labs.js 缺少更新后的 mi455x_dsv3 MXFP4 预设标签")
        self.assertTrue("gpu: 'amd_mi455x', model: 'deepseek_v3', weightPrecision: 'mxfp4'" in labs_txt, "labs.js mi455x_dsv3 预设应使用 mxfp4")
        self.assertTrue('<option value="amd_mi455x">AMD MI455X 单卡 (432GB HBM4 · 23.3 TB/s)</option>' in labs_txt, "labs.js amd_mi455x 下拉带宽应为 23.3 TB/s")
        self.assertTrue('<option value="tpu_v7_ironwood">Google Ironwood TPU v7 (192GB HBM3e · 7.38 TB/s)</option>' in labs_txt, "labs.js tpu_v7_ironwood 下拉带宽应为 7.38 TB/s")
        nvfp4_opt = re.search(r'<option value="nvfp4">[^<]+</option>', labs_txt)
        self.assertIsNotNone(nvfp4_opt, "labs.js 缺少 nvfp4 权重精度选项")
        self.assertNotIn("MI455X", nvfp4_opt.group(0), "NVFP4 选项不应包含 MI455X")
        mxfp4_opt = re.search(r'<option value="mxfp4">[^<]+</option>', labs_txt)
        self.assertIsNotNone(mxfp4_opt, "labs.js 缺少 mxfp4 权重精度选项")
        self.assertIn("MI455X / OCP", mxfp4_opt.group(0), "MXFP4 选项应标明 MI455X / OCP")

        combined = "\n".join(all_js_corpus)
        required_citations = [
            "2607.22585",
            "2612.05657",
            "2612.39507",
            "2612.38115",
            "GLM-5.4",
            "UALoE",
            "CVE-2026-67467",
        ]
        for token in required_citations:
            self.assertTrue(token in combined, f"llm/js/ 全站语料缺少 2026-12 已核验引用/术语 {token!r}")

    def test_dec30_2026_community_update_contracts(self):
        """校验 2026-12-30 社区更新契约：SM103/SM107/gfx1250 架构标签、Ling-3.3-flash/Hy4.1-flash 计算器全有限输出、Score Centering 注解与关键章节事实修正。"""
        node_bin = shutil.which("node")
        if not node_bin:
            self.skipTest("node 未安装，跳过 2026-12-30 Node 校验")

        node_script = r"""
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = process.argv[1];
const jsDir = path.join(root, 'llm', 'js');
const CE = require(path.join(jsDir, 'calc-engine.js'));

function collectNonFinite(val, pth, out) {
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) out.push(pth + '=' + String(val));
  } else if (Array.isArray(val)) {
    for (let i = 0; i < val.length; i++) collectNonFinite(val[i], pth + '[' + i + ']', out);
  } else if (val && typeof val === 'object') {
    for (const k of Object.keys(val)) collectNonFinite(val[k], pth + '.' + k, out);
  }
}

const calcChecks = {
  lingRoofline: CE.calcRooflineAndMemory({ gpu: 'gb300_gpu', model: 'ling33_flash', weightPrecision: 'fp8', kvPrecision: 'fp8', numGpus: 4, promptLen: 8192, seqLen: 131072, batchSize: 32 }),
  hyRoofline: CE.calcRooflineAndMemory({ gpu: 'h200_sxm', model: 'hy41_flash', weightPrecision: 'fp8', kvPrecision: 'fp8', numGpus: 2, promptLen: 8192, seqLen: 1048576, batchSize: 8 }),
  lingParallel: CE.calcParallelism5D({ gpu: 'gb300_gpu', model: 'ling33_flash', worldSize: 64, tp: 4, pp: 2, cp: 1, ep: 8, microbatches: 32, seqLen: 8192, zeroStage: 1 }),
  hyParallel: CE.calcParallelism5D({ gpu: 'h200_sxm', model: 'hy41_flash', worldSize: 64, tp: 2, pp: 2, cp: 1, ep: 16, microbatches: 32, seqLen: 8192, zeroStage: 1 }),
  lingAttn: CE.calcAttentionRoPEMoE({ model: 'ling33_flash', seqLen: 131072, kvPrecision: 'fp8' }),
  hyAttn: CE.calcAttentionRoPEMoE({ model: 'hy41_flash', seqLen: 1048576, kvPrecision: 'fp8' }),
  rlRes: CE.calcReasoningRL({ preset: 'mixed' }),
};

const bad = [];
collectNonFinite(calcChecks, 'dec30', bad);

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
const chHtml = (id) => String((G.chapters[id] && G.chapters[id].html) || '');

process.stdout.write(JSON.stringify({
  bad,
  arch: {
    gb300: CE.GPU_PRESETS.gb300_gpu && CE.GPU_PRESETS.gb300_gpu.arch,
    veraRubin: CE.GPU_PRESETS.vera_rubin_gpu && CE.GPU_PRESETS.vera_rubin_gpu.arch,
    mi455x: CE.GPU_PRESETS.amd_mi455x && CE.GPU_PRESETS.amd_mi455x.arch,
  },
  presets: {
    lingAttnType: CE.MODEL_PRESETS.ling33_flash && CE.MODEL_PRESETS.ling33_flash.attentionType,
    hyAttnType: CE.MODEL_PRESETS.hy41_flash && CE.MODEL_PRESETS.hy41_flash.attentionType,
    hyHostNgramParams: CE.MODEL_PRESETS.hy41_flash && CE.MODEL_PRESETS.hy41_flash.hostNgramParams,
    lingKvPerTok: calcChecks.lingRoofline.kv.bytesPerToken,
    hyKvPerTok: calcChecks.hyRoofline.kv.bytesPerToken,
    lingTotalMemGB: calcChecks.lingParallel.memory.totalMemGB,
    hyTotalMemGB: calcChecks.hyParallel.memory.totalMemGB,
    lingAttnModelId: calcChecks.lingAttn.attention && calcChecks.lingAttn.attention.modelId,
    hyAttnModelId: calcChecks.hyAttn.attention && calcChecks.hyAttn.attention.modelId,
    lingAttnCompression: calcChecks.lingAttn.attention && calcChecks.lingAttn.attention.mlaDecodeHbmCompression,
    hyAttnCompression: calcChecks.hyAttn.attention && calcChecks.hyAttn.attention.mlaDecodeHbmCompression,
  },
  scoreCenteringNote: calcChecks.rlRes.scoreCenteringNote || '',
  tisScoreCenteringNote: (calcChecks.rlRes.tis && calcChecks.rlRes.tis.scoreCenteringNote) || '',
  glossaryCount: (G.glossary || []).length,
  glossaryTerms: (G.glossary || []).map((g) => g.term),
  chapters: {
    c6HasCacheWrite: chHtml('c6').includes('gen_ai.usage.cache_write.input_tokens'),
    c8HasMaf: chHtml('c8').includes('Microsoft Agent Framework'),
    c7HasPgvector10: chHtml('c7').includes('pgvector 1.0'),
    a3HasV036: chHtml('a3').includes('v0.36.0'),
    b7HasTorchTitan: chHtml('b7').includes('TorchTitan'),
    b1HasLing33: chHtml('b1').includes('Ling-3.3-flash'),
    overviewHasLing33: chHtml('overview').includes('Ling-3.3-flash'),
    b1HasHy41: chHtml('b1').includes('Hy4.1-flash'),
    overviewHasHy41: chHtml('overview').includes('Hy4.1-flash'),
    b4HasScoreCentering: chHtml('b4').includes('Score Centering'),
    b6HasScoreCentering: chHtml('b6').includes('Score Centering'),
    f1HasALaMTypo: chHtml('f1').includes('ALaM'),
  },
}));
"""
        proc = subprocess.run(
            [node_bin, "-e", node_script, str(ROOT)],
            capture_output=True,
            text=True,
            check=False,
            timeout=20,
        )
        self.assertEqual(proc.returncode, 0, f"2026-12-30 Node 校验失败: {proc.stderr or proc.stdout}")
        d = json.loads(proc.stdout)

        self.assertEqual(d["bad"], [], f"2026-12-30 新增预设/计算器出现非有限值: {d['bad'][:10]}")
        self.assertIn("SM103", d["arch"]["gb300"] or "")
        self.assertIn("SM107", d["arch"]["veraRubin"] or "")
        self.assertIn("gfx1250", d["arch"]["mi455x"] or "")

        p = d["presets"]
        self.assertEqual(p["lingAttnType"], "hybrid_kda_mla")
        self.assertEqual(p["hyAttnType"], "hybrid_swa_mla")
        self.assertEqual(p["hyHostNgramParams"], 63.5e9)
        self.assertGreater(p["lingKvPerTok"], 0)
        self.assertGreater(p["hyKvPerTok"], 0)
        self.assertGreater(p["lingTotalMemGB"], 0)
        self.assertGreater(p["hyTotalMemGB"], 0)
        self.assertEqual(p["lingAttnModelId"], "ling33_flash")
        self.assertEqual(p["hyAttnModelId"], "hy41_flash")
        self.assertGreater(p["lingAttnCompression"], 10.0)
        self.assertGreater(p["hyAttnCompression"], 10.0)

        self.assertIn("Score Centering", d["scoreCenteringNote"])
        self.assertIn("2609.20807", d["scoreCenteringNote"])
        self.assertEqual(d["scoreCenteringNote"], d["tisScoreCenteringNote"])

        self.assertGreaterEqual(d["glossaryCount"], 68)
        for term in (
            "Compute Capability (SM103/SM107)",
            "Block-Diffusion LLM (dLLM)",
            "Score Centering",
            "Microsoft Agent Framework",
        ):
            self.assertIn(term, d["glossaryTerms"], f"GLOSSARY 缺少 2026-12-30 新增词条: {term!r}")

        ch = d["chapters"]
        self.assertTrue(ch["c6HasCacheWrite"], "c6 缺少 OTel v0.1.0 gen_ai.usage.cache_write.input_tokens")
        self.assertTrue(ch["c8HasMaf"], "c8 缺少 Microsoft Agent Framework")
        self.assertTrue(ch["c7HasPgvector10"], "c7 缺少 pgvector 1.0")
        self.assertTrue(ch["a3HasV036"], "a3 缺少 vLLM v0.36.0")
        self.assertTrue(ch["b7HasTorchTitan"], "b7 缺少 TorchTitan")
        self.assertTrue(ch["b1HasLing33"] and ch["overviewHasLing33"], "b1/overview 缺少 Ling-3.3-flash")
        self.assertTrue(ch["b1HasHy41"] and ch["overviewHasHy41"], "b1/overview 缺少 Hy4.1-flash")
        self.assertTrue(ch["b4HasScoreCentering"] and ch["b6HasScoreCentering"], "b4/b6 缺少 Score Centering")
        self.assertFalse(ch["f1HasALaMTypo"], "f1 仍存在未修复的 ALaM 拼写错误")

    def test_v3_manifest_tracks_routes_glossary_and_primers(self):
        """校验 v3 完整课程结构：7 轨道、6 条学习路线与 getNeighbors 跳章、>=68 双语术语锚点、13 实验室分层、optional-primer 与 data-activate-route 对齐。"""
        css_text = (LLM_DIR / "styles.css").read_text(encoding="utf-8")
        for token in V3_REQUIRED_TRACK_TOKENS:
            self.assertIn(token, css_text, f"llm/styles.css 缺少 Track 0 变量: {token}")
        for cls in V3_REQUIRED_CSS_CLASSES:
            self.assertIn(cls, css_text, f"llm/styles.css 缺少 v3 组件类: {cls}")

        app_text = (LLM_JS_DIR / "app.js").read_text(encoding="utf-8")
        for needle in (
            "optional-primer",
            "tldr-prereq-link",
            "sidebar-route-panel",
            "route-banner",
            "glossary-result-item",
            "glossary-level-badge",
            "data-activate-route",
            "activeRoute",
        ):
            self.assertIn(needle, app_text, f"llm/js/app.js 缺少 v3 契约标识: {needle}")

        node_bin = shutil.which("node")
        if not node_bin:
            self.skipTest("node 未安装，跳过 v3 课程/术语表/路线 Node 校验")

        node_script = r"""
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = process.argv[1];
const jsDir = path.join(root, 'llm', 'js');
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
const validIds = new Set(G.manifest.map((m) => m.id));
const idMap = {};
const primerChapters = [];
for (const cid of Object.keys(G.chapters)) {
  const html = String((G.chapters[cid] && G.chapters[cid].html) || '');
  const ids = new Set();
  const reId = /\bid\s*=\s*["']([^"']+)["']/gi;
  let m;
  while ((m = reId.exec(html)) !== null) ids.add(m[1]);
  idMap[cid] = ids;
  if (/<details\s+class=["'][^"']*\boptional-primer\b/i.test(html)) {
    primerChapters.push(cid);
  }
}

const glossaryBad = [];
const validLevels = new Set(['L0', 'L1', 'L2', 'L3']);
const validTracks = new Set(G.tracks.map((t) => t.id));
for (const g of (G.glossary || [])) {
  if (!g || !g.term || !g.zh || !g.definition) {
    glossaryBad.push('incomplete:' + JSON.stringify(g));
    continue;
  }
  if (!validLevels.has(g.level)) glossaryBad.push('bad_level:' + g.term + '=' + g.level);
  if (!validTracks.has(g.track)) glossaryBad.push('bad_track:' + g.term + '=' + g.track);
  if (!validIds.has(g.chapterId)) {
    glossaryBad.push('bad_chapter:' + g.term + '->' + g.chapterId);
  } else if (g.anchor && (!idMap[g.chapterId] || !idMap[g.chapterId].has(g.anchor))) {
    glossaryBad.push('bad_anchor:' + g.term + '->#' + g.chapterId + '/' + g.anchor);
  }
}

const routeBad = [];
const routes = Array.isArray(G.learningRoutes) ? G.learningRoutes : [];
const routeIds = routes.map((r) => r.id);
for (const r of routes) {
  if (!r || !r.id || !r.name || !Array.isArray(r.chapters)) {
    routeBad.push('bad_route:' + JSON.stringify(r));
    continue;
  }
  if (r.id !== 'all' && r.chapters.length === 0) routeBad.push('empty_route:' + r.id);
  for (const cid of r.chapters) {
    if (!validIds.has(cid)) routeBad.push('bad_route_ch:' + r.id + '->' + cid);
  }
}

// Parse data-activate-route / data-start-chapter buttons in #overview
const ovHtml = String((G.chapters.overview && G.chapters.overview.html) || '');
const activateAttrs = [];
const btnRe = /<button\b[^>]*data-activate-route=["']([^"']+)["'][^>]*>/gi;
let bm;
while ((bm = btnRe.exec(ovHtml)) !== null) {
  const tag = bm[0];
  const rId = bm[1].trim().toLowerCase();
  const sm = tag.match(/data-start-chapter=["']([^"']+)["']/i);
  activateAttrs.push({ routeId: rId, startChapter: sm ? sm[1].trim().toLowerCase() : '' });
}

// Route-aware getNeighbors checks
const nbStarterA1 = G.getNeighbors('a1', 'starter-0-to-1');
const nbAllA1 = G.getNeighbors('a1', 'all');
const nbStarterF3 = G.getNeighbors('f3', 'starter-0-to-1');
const nbStarterOutside = G.getNeighbors('a2', 'starter-0-to-1');

// Lab catalog tier counts
const tierCounts = { 'L0-L1': 0, L2: 0, L3: 0, other: 0 };
for (const l of (G.labCatalog || [])) {
  if (Object.prototype.hasOwnProperty.call(tierCounts, l.tier)) tierCounts[l.tier] += 1;
  else tierCounts.other += 1;
}

process.stdout.write(JSON.stringify({
  trackIds: G.tracks.map((t) => t.id),
  routeIds,
  routeBad,
  activateAttrs,
  nbStarterA1Next: nbStarterA1 && nbStarterA1.next ? nbStarterA1.next.id : null,
  nbStarterA1Prev: nbStarterA1 && nbStarterA1.prev ? nbStarterA1.prev.id : null,
  nbAllA1Next: nbAllA1 && nbAllA1.next ? nbAllA1.next.id : null,
  nbStarterF3Next: nbStarterF3 && nbStarterF3.next ? nbStarterF3.next.id : null,
  nbStarterOutsideNext: nbStarterOutside && nbStarterOutside.next ? nbStarterOutside.next.id : null,
  glossaryCount: (G.glossary || []).length,
  glossaryBad,
  primerChapters: primerChapters.sort(),
  tierCounts,
}));
"""
        proc = subprocess.run(
            [node_bin, "-e", node_script, str(ROOT)],
            capture_output=True,
            text=True,
            check=False,
            timeout=20,
        )
        self.assertEqual(proc.returncode, 0, f"v3 课程/术语表/路线 Node 校验失败: {proc.stderr or proc.stdout}")
        d = json.loads(proc.stdout)

        self.assertEqual(
            d["trackIds"],
            ["overview", "foundations", "infra", "training", "agent", "labs", "references"],
            f"v3 轨道列表不匹配: {d['trackIds']}",
        )
        expected_routes = ["all", "starter-0-to-1", "small-team-prod", "infra-pro", "train-pro", "agent-pro"]
        self.assertEqual(d["routeIds"], expected_routes, f"v3 学习路线列表不匹配: {d['routeIds']}")
        self.assertEqual(d["routeBad"], [], f"v3 学习路线存在非法项: {d['routeBad']}")

        self.assertEqual(d["nbStarterA1Next"], "a3", "starter-0-to-1 路线下 A1 的下一章应跳过 A2 直达 A3")
        self.assertEqual(d["nbStarterA1Prev"], "b7", "starter-0-to-1 路线下 A1 的上一章应为 B7")
        self.assertEqual(d["nbAllA1Next"], "a2", "完整目录下 A1 的下一章应为 A2")
        self.assertEqual(d["nbStarterF3Next"], "c7", "starter-0-to-1 路线下 F3 的下一章应为 C7")
        self.assertEqual(d["nbStarterOutsideNext"], "a3", "路线外章节 A2 应优雅回退至完整目录顺序")

        btn_routes = [b["routeId"] for b in d["activateAttrs"]]
        self.assertEqual(set(btn_routes), set(expected_routes), f"#overview data-activate-route 未对齐全部 6 条路线: {btn_routes}")
        for btn in d["activateAttrs"]:
            self.assertIn(btn["startChapter"], REQUIRED_MANIFEST_IDS, f"data-start-chapter 非法: {btn}")

        self.assertGreaterEqual(d["glossaryCount"], 68, f"双语术语表条目不足 68 条: {d['glossaryCount']}")
        self.assertEqual(d["glossaryBad"], [], f"双语术语表存在断链/非法字段: {d['glossaryBad']}")

        expected_primers = {"a1", "a2", "a3", "b1", "b2", "b4", "c1", "c2", "c6"}
        self.assertTrue(
            expected_primers.issubset(set(d["primerChapters"])),
            f"关键 L2/L3 入口章节缺少 <details class='optional-primer'>: missing={sorted(expected_primers - set(d['primerChapters']))}",
        )
        self.assertEqual(d["tierCounts"], {"L0-L1": 2, "L2": 4, "L3": 7, "other": 0})

    def test_v3_calc_engine_sampling_kvtrace_rag_peft_and_calc6(self):
        """校验 v3 数学引擎新增/升级功能：Lab 0A 采样、Lab 0B Prefill/Decode KV 步进、Lab 11 RAG vs 长上下文、Calc 2 LoRA/QLoRA、Calc 6 Gemini 4/GPT-6/LazySweep 与入门硬件预设。"""
        node_bin = shutil.which("node")
        if not node_bin:
            self.skipTest("node 未安装，跳过 v3 CalcEngine Node 校验")

        node_script = r"""
const path = require('path');
const CE = require(path.join(process.argv[1], 'llm', 'js', 'calc-engine.js'));

function collectNonFinite(val, p, out) {
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) out.push(p + '=' + String(val));
  } else if (Array.isArray(val)) {
    for (let i = 0; i < val.length; i++) collectNonFinite(val[i], p + '[' + i + ']', out);
  } else if (val && typeof val === 'object') {
    for (const k of Object.keys(val)) collectNonFinite(val[k], p + '.' + k, out);
  }
}

// 1. Lab 0A: calcSamplingDistribution
const sGreedy = CE.calcSamplingDistribution({ preset: 'code_completion', temperature: 0.0, topK: 10, topP: 1.0, minP: 0.0 });
const sCreative = CE.calcSamplingDistribution({ preset: 'creative_zh', temperature: 1.1, topK: 6, topP: 0.92, minP: 0.04 });
const sFactualHot = CE.calcSamplingDistribution({ preset: 'factual_qa', temperature: 1.8, topK: 10, topP: 1.0, minP: 0.0 });
const sRepBase = CE.calcSamplingDistribution({ preset: 'code_completion', temperature: 0.8, repetitionPenalty: 1.0 });
const sRepPen = CE.calcSamplingDistribution({ preset: 'code_completion', temperature: 0.8, repetitionPenalty: 1.6 });

// 2. Lab 0B: calcPrefillDecodeTrace
const kvOn = CE.calcPrefillDecodeTrace({ modelKey: 'llama3_8b', promptLen: 1024, decodeStep: 128, batchSize: 1, kvDtype: 'bf16', useKvCache: true });
const kvOff = CE.calcPrefillDecodeTrace({ modelKey: 'llama3_8b', promptLen: 1024, decodeStep: 128, batchSize: 1, kvDtype: 'bf16', useKvCache: false });
const kvDs = CE.calcPrefillDecodeTrace({ modelKey: 'deepseek_v3', promptLen: 4096, decodeStep: 256, kvDtype: 'bf16', useKvCache: true });

// 3. Lab 11: calcRagVsLongContext
const ragSm = CE.calcRagVsLongContext({ corpusDocs: 40, avgDocTokens: 1200, queriesPerDay: 500, provider: 'gemini4' });
const ragLg = CE.calcRagVsLongContext({ corpusDocs: 25000, avgDocTokens: 1500, queriesPerDay: 5000, provider: 'openai_gpt6' });
const ragCliff = CE.calcRagVsLongContext({ corpusDocs: 300, avgDocTokens: 1200, queriesPerDay: 1500, provider: 'openai_gpt6' });

// 4. Calc 2 PEFT (full vs lora vs qlora on 1x RTX 4090 + Llama-3.1 8B)
const peftBase = { model: 'llama3_8b', gpu: 'rtx_4090', worldSize: 1, tp: 1, pp: 1, cp: 1, microbatches: 8, seqLen: 4096, zeroStage: 0, activationCheckpointing: 'full', useSP: false };
const pFull = CE.calcParallelism5D({ ...peftBase, trainingMode: 'full' });
const pLora = CE.calcParallelism5D({ ...peftBase, trainingMode: 'lora', loraRank: 16 });
const pQlora = CE.calcParallelism5D({ ...peftBase, trainingMode: 'qlora', loraRank: 16 });

// 5. Calc 6 v3 (gemini4, openai_gpt6 272K cliff, lazysweep vs cliff)
const c6An5 = CE.calcAgentContextEconomics({ cacheModel: 'anthropic_5m', turns: 20 });
const c6G4 = CE.calcAgentContextEconomics({ cacheModel: 'gemini4', turns: 20 });
const c6Oa6 = CE.calcAgentContextEconomics({ cacheModel: 'openai_gpt6', turns: 60, systemTokens: 10000, toolSchemaTokens: 10000, stepTokens: 5000, windowMax: 1000000 });
const c6Lazy = CE.calcAgentContextEconomics({ turns: 60, windowMax: 64000, compactionEnabled: true, compactionMode: 'lazysweep' });
const c6Cliff = CE.calcAgentContextEconomics({ turns: 60, windowMax: 64000, compactionEnabled: true, compactionMode: 'cliff' });

// 6. Starter GPU & Model presets in Calc 1
const c1Rtx4090 = CE.calcRooflineAndMemory({ gpu: 'rtx_4090', model: 'llama3_8b', weightPrecision: 'int4', kvPrecision: 'bf16', numGpus: 1, seqLen: 8192 });
const c1Rtx5090 = CE.calcRooflineAndMemory({ gpu: 'rtx_5090', model: 'qwen3_14b', weightPrecision: 'nvfp4', kvPrecision: 'fp8', numGpus: 1, seqLen: 8192 });
const c1M4 = CE.calcRooflineAndMemory({ gpu: 'm4_max', model: 'qwen25_7b', weightPrecision: 'bf16', kvPrecision: 'bf16', numGpus: 1, seqLen: 8192 });

const allOutputs = { sGreedy, sCreative, sFactualHot, sRepBase, sRepPen, kvOn, kvOff, kvDs, ragSm, ragLg, ragCliff, pFull, pLora, pQlora, c6An5, c6G4, c6Oa6, c6Lazy, c6Cliff, c1Rtx4090, c1Rtx5090, c1M4 };
const bad = [];
collectNonFinite(allOutputs, 'v3', bad);

const repTokenBefore = sRepBase.tokens.find((t) => t.token === 'n');
const repTokenAfter = sRepPen.tokens.find((t) => t.token === 'n');

process.stdout.write(JSON.stringify({
  bad,
  sampling: {
    greedyEntropy: sGreedy.summary.entropyBits,
    greedyPpl: sGreedy.summary.perplexity,
    greedyKept: sGreedy.summary.keptCount,
    greedyWarns: sGreedy.warnings.map((w) => w.code),
    creativeSum: sCreative.tokens.reduce((a, r) => a + r.finalProb, 0),
    creativeKept: sCreative.summary.keptCount,
    creativeEntropy: sCreative.summary.entropyBits,
    hotWarns: sFactualHot.warnings.map((w) => w.code),
    repLogitBefore: repTokenBefore ? repTokenBefore.adjustedLogit : null,
    repLogitAfter: repTokenAfter ? repTokenAfter.adjustedLogit : null,
  },
  kvTrace: {
    l8BytesPerTok: kvOn.kv.bytesPerToken,
    l8TotalKvMB: kvOn.kv.totalKvMB,
    l8StepRatio: kvOn.flops.stepFlopsSavedRatio,
    l8CumRatio: kvOn.flops.cumFlopsSavedRatio,
    l8PrefillRegime: kvOn.arithmeticIntensity.prefillRegime,
    l8DecodeRegime: kvOn.arithmeticIntensity.decodeRegime,
    offActiveKvBytes: kvOff.kv.activeKvBytes,
    offWarns: kvOff.warnings.map((w) => w.code),
    dsMlaBytesPerTok: kvDs.kv.bytesPerToken,
    dsMlaMode: kvDs.kv.mode,
  },
  rag: {
    smWinner: ragSm.recommendation.winnerId,
    smLcFeasible: ragSm.byId.long_context_cache.feasible,
    smHnswFp32MB: ragSm.indexing.hnswRamFP32MB,
    smHnswInt8MB: ragSm.indexing.hnswRamInt8MB,
    lgWinner: ragLg.recommendation.winnerId,
    lgLcFeasible: ragLg.byId.long_context_cache.feasible,
    lgWarns: ragLg.warnings.map((w) => w.code),
    cliffWinner: ragCliff.recommendation.winnerId,
    cliffWarns: ragCliff.warnings.map((w) => w.code),
    cliffWarnMsg: (ragCliff.warnings.find((w) => w.code === 'long_context_rot_warning') || {}).message || '',
  },
  peft: {
    fullStaticGB: pFull.memory.totalStaticGB,
    fullOom: pFull.memory.oom,
    loraStaticGB: pLora.memory.totalStaticGB,
    loraWarns: pLora.warnings.map((w) => w.code),
    qloraStaticGB: pQlora.memory.totalStaticGB,
    qloraTotalGB: pQlora.memory.totalMemGB,
    qloraOom: pQlora.memory.oom,
    qloraWarns: pQlora.warnings.map((w) => w.code),
  },
  calc6: {
    an5Cost: c6An5.active.inputCost,
    g4PriceCache: c6G4.inputs.priceCache,
    g4WriteMult: c6G4.cacheEconomics.writeMultiplier,
    g4Cost: c6G4.active.inputCost,
    oa6TierTurns: c6Oa6.active.longContextTierTurns,
    oa6Warns: c6Oa6.warnings.map((w) => w.code),
    lazyStale: c6Lazy.active.markedStaleTurns,
    lazyCompactions: c6Lazy.active.compactions,
    lazyHitPct: c6Lazy.active.hitRatePct,
    lazyWarns: c6Lazy.warnings.map((w) => w.code),
    cliffCompactions: c6Cliff.active.compactions,
    cliffHitPct: c6Cliff.active.hitRatePct,
  },
  starters: {
    rtx4090SupportsFp4: CE.GPU_PRESETS.rtx_4090.supportsFp4,
    rtx5090SupportsFp4: CE.GPU_PRESETS.rtx_5090.supportsFp4,
    rtx4090WeightsGB: c1Rtx4090.memory.weightsGB,
    rtx4090Bmax: c1Rtx4090.memory.maxBatchSize,
    rtx5090Bmax: c1Rtx5090.memory.maxBatchSize,
    m4Ridge: c1M4.hardware.ridgePoint,
  },
}));
"""
        proc = subprocess.run(
            [node_bin, "-e", node_script, str(ROOT)],
            capture_output=True,
            text=True,
            check=False,
            timeout=20,
        )
        self.assertEqual(proc.returncode, 0, f"v3 CalcEngine Node 校验失败: {proc.stderr or proc.stdout}")
        d = json.loads(proc.stdout)
        self.assertEqual(d["bad"], [], f"v3 CalcEngine 出现非有限值: {d['bad'][:10]}")

        # 1. Sampling
        sp = d["sampling"]
        self.assertAlmostEqual(sp["greedyEntropy"], 0.0, delta=1e-9)
        self.assertAlmostEqual(sp["greedyPpl"], 1.0, delta=1e-9)
        self.assertEqual(sp["greedyKept"], 1)
        self.assertIn("greedy_collapse", sp["greedyWarns"])
        self.assertAlmostEqual(sp["creativeSum"], 1.0, delta=1e-6)
        self.assertGreater(sp["creativeKept"], 1)
        self.assertGreater(sp["creativeEntropy"], 0.5)
        self.assertIn("high_temp_tail_leak", sp["hotWarns"])
        self.assertLess(sp["repLogitAfter"], sp["repLogitBefore"])

        # 2. Prefill/Decode KV trace
        kv = d["kvTrace"]
        self.assertEqual(kv["l8BytesPerTok"], 131072)  # 2 * 32 * 8 * 128 * 2
        self.assertGreater(kv["l8TotalKvMB"], 140.0)
        self.assertGreater(kv["l8StepRatio"], 500.0)
        self.assertGreater(kv["l8CumRatio"], 500.0)
        self.assertEqual(kv["l8PrefillRegime"], "compute_bound")
        self.assertEqual(kv["l8DecodeRegime"], "memory_bound")
        self.assertEqual(kv["offActiveKvBytes"], 0)
        self.assertIn("kv_cache_disabled_recompute", kv["offWarns"])
        self.assertEqual(kv["dsMlaBytesPerTok"], 70272)
        self.assertEqual(kv["dsMlaMode"], "mla")

        # 3. RAG vs Long Context
        rg = d["rag"]
        self.assertEqual(rg["smWinner"], "long_context_cache")
        self.assertTrue(rg["smLcFeasible"])
        self.assertLess(rg["smHnswInt8MB"], rg["smHnswFp32MB"])
        self.assertEqual(rg["lgWinner"], "contextual_hybrid_rag")
        self.assertFalse(rg["lgLcFeasible"])
        self.assertIn("corpus_exceeds_window", rg["lgWarns"])
        self.assertEqual(rg["cliffWinner"], "contextual_hybrid_rag")
        self.assertIn("long_context_rot_warning", rg["cliffWarns"])
        self.assertIn("272K", rg["cliffWarnMsg"])

        # 4. PEFT LoRA / QLoRA
        pf = d["peft"]
        self.assertGreater(pf["fullStaticGB"], 120.0)
        self.assertTrue(pf["fullOom"])
        self.assertLess(pf["loraStaticGB"], 20.0)
        self.assertIn("peft_lora_info", pf["loraWarns"])
        self.assertLess(pf["qloraStaticGB"], 6.0)
        self.assertLess(pf["qloraTotalGB"], 24.0)
        self.assertFalse(pf["qloraOom"])
        self.assertIn("peft_qlora_info", pf["qloraWarns"])

        # 5. Calc 6 v3
        c6 = d["calc6"]
        self.assertAlmostEqual(c6["g4PriceCache"], 0.15, delta=1e-6)
        self.assertAlmostEqual(c6["g4WriteMult"], 1.25, delta=1e-6)
        self.assertLess(c6["g4Cost"], c6["an5Cost"])
        self.assertGreater(c6["oa6TierTurns"], 0)
        self.assertIn("openai_272k_tier_cliff", c6["oa6Warns"])
        self.assertGreater(c6["lazyStale"], 0)
        self.assertIn("lazysweep_prefix_preserved", c6["lazyWarns"])
        self.assertLessEqual(c6["lazyCompactions"], c6["cliffCompactions"])
        self.assertGreater(c6["lazyHitPct"], c6["cliffHitPct"])

        # 6. Starter GPUs & models
        st = d["starters"]
        self.assertFalse(st["rtx4090SupportsFp4"])
        self.assertTrue(st["rtx5090SupportsFp4"])
        self.assertLess(st["rtx4090WeightsGB"], 5.0)
        self.assertGreaterEqual(st["rtx4090Bmax"], 8)
        self.assertGreaterEqual(st["rtx5090Bmax"], 16)
        self.assertAlmostEqual(st["m4Ridge"], 36.0 / 0.546, delta=0.5)

    def test_webview_host_bridge_and_mobile_css_contracts(self):
        """验证 Android WebView 宿主桥接钩子 (setThemeFromHost/closeTopOverlay/openCatalogFromHost/clipboard/overlay) 与移动端 CSS 退化/滑块触控契约。"""
        css = (LLM_DIR / "styles.css").read_text(encoding="utf-8")
        self.assertRegex(
            css,
            r"\.left-sidebar\s*\{[^}]*height\s*:\s*100vh\s*;\s*height\s*:\s*100dvh\s*;",
            "llm/styles.css 必须在 .left-sidebar 的 height: 100dvh 前紧邻声明 height: 100vh 兜底（兼容 API 26-29 WebView）",
        )
        self.assertRegex(
            css,
            r"\.lab-field\s+input\[type=['\"]range['\"]\][\s\S]*?min-height\s*:\s*36px",
            "llm/styles.css 必须为 .lab-field input[type='range'] 提供 >=36px 触控热区",
        )
        self.assertRegex(
            css,
            r"@media\s*\(\s*max-width\s*:\s*900px\s*\)\s*\{[\s\S]*?\.lab-field\s+input\[type=['\"]range['\"]\]\s*\{[^}]*min-height\s*:\s*44px",
            "llm/styles.css 必须在移动端 (@media max-width: 900px) 为 .lab-field input[type='range'] 提供 44px 触控热区",
        )

        node_bin = shutil.which("node")
        if not node_bin:
            self.skipTest("node 未安装，跳过 WebView 宿主桥接行为测试")

        node_script = r"""
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const jsDir = path.join(process.argv[1], 'llm', 'js');

function makeClassList() {
  const set = new Set();
  return {
    add(...cls) { cls.forEach((c) => c && set.add(c)); },
    remove(...cls) { cls.forEach((c) => set.delete(c)); },
    contains(c) { return set.has(c); },
    toggle(c, force) {
      if (force === undefined) {
        if (set.has(c)) { set.delete(c); return false; }
        set.add(c); return true;
      }
      if (force) { set.add(c); return true; }
      set.delete(c); return false;
    },
    toArray() { return Array.from(set); },
  };
}

function makeEl(tag, id, doc) {
  const listeners = Object.create(null);
  const attrs = Object.create(null);
  const el = {
    tagName: tag.toUpperCase(),
    nodeType: 1,
    id: id || '',
    className: '',
    classList: makeClassList(),
    dataset: {},
    style: {},
    hidden: false,
    disabled: false,
    value: '',
    textContent: '',
    scrollTop: 0,
    scrollLeft: 0,
    offsetWidth: 320,
    offsetHeight: 40,
    children: [],
    parentNode: null,
    parentElement: null,
    _doc: doc,
    setAttribute(k, v) {
      const sv = String(v);
      attrs[k] = sv;
      if (k === 'id') this.id = sv;
      if (k === 'class') {
        this.className = sv;
        sv.split(/\s+/).filter(Boolean).forEach((c) => this.classList.add(c));
      }
    },
    getAttribute(k) { return Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null; },
    hasAttribute(k) { return Object.prototype.hasOwnProperty.call(attrs, k); },
    removeAttribute(k) { delete attrs[k]; },
    addEventListener(type, fn) {
      if (!listeners[type]) listeners[type] = [];
      listeners[type].push(fn);
    },
    dispatch(type, ev) {
      const list = listeners[type] || [];
      for (const fn of list) fn(ev || { type, target: this, preventDefault() {}, stopPropagation() {} });
    },
    click() {
      this._clicked = (this._clicked || 0) + 1;
      this.dispatch('click', { type: 'click', target: this, detail: 1, preventDefault() {}, stopPropagation() {} });
    },
    focus() {
      this._focused = (this._focused || 0) + 1;
      doc.activeElement = this;
    },
    blur() {
      if (doc.activeElement === this) doc.activeElement = doc.body;
    },
    select() {},
    appendChild(child) {
      if (!child) return child;
      child.parentNode = this;
      child.parentElement = this;
      this.children.push(child);
      return child;
    },
    insertBefore(child, ref) {
      if (!child) return child;
      child.parentNode = this;
      child.parentElement = this;
      const idx = this.children.indexOf(ref);
      if (idx >= 0) this.children.splice(idx, 0, child);
      else this.children.push(child);
      return child;
    },
    removeChild(child) {
      const idx = this.children.indexOf(child);
      if (idx >= 0) this.children.splice(idx, 1);
      if (child) { child.parentNode = null; child.parentElement = null; }
      return child;
    },
    contains(node) {
      let cur = node;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode;
      }
      return false;
    },
    closest() { return null; },
    querySelector(sel) {
      if (sel === '.nav-chapter.active') return this._activeChapter || null;
      if (sel === '.nav-chapter' || sel === '.nav-chapter.active, .nav-chapter') return this._activeChapter || this._firstChapter || null;
      if (sel === '.diagram-caption') return null;
      if (sel === 'svg.tech-diagram') return this._svgEl || null;
      if (sel === '.diagram-scroll') return null;
      if (sel === '.lightbox-dialog' || sel === '.search-dialog') return this;
      return null;
    },
    querySelectorAll(sel) {
      if (sel === 'pre.code-block') return this._preBlocks || [];
      if (sel === '.diagram-figure') return this._diagramFigures || [];
      return [];
    },
    getBoundingClientRect() { return { top: 0, bottom: 40, left: 0, right: 200, width: 200, height: 40 }; },
    cloneNode() {
      const cloned = makeEl(this.tagName, this.id, doc);
      return cloned;
    },
    scrollIntoView() {},
  };
  Object.defineProperty(el, 'innerHTML', {
    get() { return this._html || ''; },
    set(v) { this._html = String(v); },
  });
  Object.defineProperty(el, 'firstChild', {
    get() { return this.children[0] || null; },
  });
  return el;
}

const storageMap = new Map();
storageMap.set('llm-guide:prefs', JSON.stringify({
  theme: 'light',
  fontSize: 'l',
  focusMode: true,
  lastChapter: 'a1',
  activeRoute: 'all',
  collapsedTracks: ['infra'],
  completedChapters: ['a1', 'f1'],
}));

const localStorageMock = {
  getItem(k) { return storageMap.has(k) ? storageMap.get(k) : null; },
  setItem(k, v) { storageMap.set(k, String(v)); },
  removeItem(k) { storageMap.delete(k); },
};

const docListeners = Object.create(null);
const winListeners = Object.create(null);
const elementsById = Object.create(null);

const documentMock = {
  readyState: 'complete',
  title: '',
  activeElement: null,
  documentElement: null,
  body: null,
  getElementById(id) { return elementsById[id] || null; },
  querySelector() { return null; },
  createElement(tag) { return makeEl(tag, '', documentMock); },
  createDocumentFragment() {
    const f = makeEl('fragment', '', documentMock);
    return f;
  },
  createTextNode(t) { return { nodeType: 3, nodeValue: String(t) }; },
  contains(node) { return !!node; },
  addEventListener(type, fn) {
    if (!docListeners[type]) docListeners[type] = [];
    docListeners[type].push(fn);
  },
  execCommand(cmd) {
    documentMock._execCommands.push(cmd);
    return documentMock._execResult;
  },
  _execCommands: [],
  _execResult: true,
};

documentMock.documentElement = makeEl('html', '', documentMock);
documentMock.body = makeEl('body', '', documentMock);
documentMock.activeElement = documentMock.body;

[
  'llm-header', 'mobile-nav-toggle', 'mobile-nav-close', 'sidebar-backdrop',
  'left-sidebar', 'chapter-nav', 'main-content', 'chapter-content',
  'chapter-pager', 'prev-chapter-btn', 'next-chapter-btn', 'right-toc',
  'toc-list', 'toc-progress', 'toc-toggle-deep-dives', 'back-to-top-btn',
  'resume-banner', 'resume-text', 'resume-link', 'resume-dismiss',
  'reading-progress-bar', 'search-trigger', 'search-modal', 'search-backdrop',
  'search-input', 'search-track-filters', 'search-meta', 'search-results',
  'search-close', 'diagram-lightbox', 'lightbox-backdrop', 'lightbox-stage',
  'lightbox-caption', 'lightbox-close', 'font-size-toggle', 'focus-mode-toggle',
  'theme-toggle', 'route-announcer',
].forEach((id) => {
  const el = makeEl('div', id, documentMock);
  elementsById[id] = el;
  documentMock.body.appendChild(el);
});
elementsById['sidebar-backdrop'].hidden = true;
elementsById['search-modal'].setAttribute('aria-hidden', 'true');
elementsById['diagram-lightbox'].setAttribute('aria-hidden', 'true');

const activeNavChapter = makeEl('a', 'nav-a7', documentMock);
activeNavChapter.classList.add('nav-chapter', 'active');
elementsById['left-sidebar'].appendChild(activeNavChapter);
elementsById['left-sidebar']._activeChapter = activeNavChapter;
elementsById['left-sidebar']._firstChapter = activeNavChapter;

const overlayEvents = [];
const copiedNative = [];
let nativeCopyBehavior = 'ok';
let webClipboardCalls = 0;

const bridgeMock = {
  onOverlayStateChanged(isOpen) {
    overlayEvents.push(Boolean(isOpen));
    if (bridgeMock._throwOnOverlay) {
      throw new Error('simulated bridge overlay failure');
    }
  },
  copyText(text) {
    copiedNative.push(text);
    if (nativeCopyBehavior === 'throw') throw new Error('native copy error');
    return nativeCopyBehavior === 'ok';
  },
  _throwOnOverlay: false,
};

const windowMock = {
  innerWidth: 375,
  innerHeight: 812,
  scrollY: 0,
  location: { hash: '#a7' },
  history: { replaceState() {} },
  localStorage: localStorageMock,
  document: documentMock,
  LlmAndroidBridge: bridgeMock,
  navigator: {
    clipboard: {
      writeText(t) {
        webClipboardCalls += 1;
        return Promise.resolve(t);
      },
    },
  },
  matchMedia() { return { matches: false, addEventListener() {} }; },
  getComputedStyle() { return { display: 'block', visibility: 'visible' }; },
  addEventListener(type, fn) {
    if (!winListeners[type]) winListeners[type] = [];
    winListeners[type].push(fn);
  },
  scrollTo() {},
  requestAnimationFrame(cb) { cb(); },
  setTimeout,
  clearTimeout,
};

const ctx = {
  window: windowMock,
  globalThis: windowMock,
  document: documentMock,
  localStorage: localStorageMock,
  navigator: windowMock.navigator,
  history: windowMock.history,
  console,
  setTimeout,
  clearTimeout,
  NodeFilter: { SHOW_ELEMENT: 1, SHOW_TEXT: 4 },
};
windowMock.window = windowMock;

vm.runInNewContext(fs.readFileSync(path.join(jsDir, 'data-registry.js'), 'utf8'), ctx, { filename: 'data-registry.js' });
vm.runInNewContext(fs.readFileSync(path.join(jsDir, 'app.js'), 'utf8'), ctx, { filename: 'app.js' });

const G = windowMock.LLMGuide;

// 1. setThemeFromHost syncs dataset.theme, ARIA, in-memory state.prefs & localStorage without clobbering
const initOverlayEvents = overlayEvents.slice();
const invalidRes = G.setThemeFromHost('purple');
const afterInvalidTheme = documentMock.documentElement.dataset.theme;
const setDarkRes = G.setThemeFromHost('dark');
const darkThemeAttr = documentMock.documentElement.dataset.theme;
const darkAriaPressed = elementsById['theme-toggle'].getAttribute('aria-pressed');
const darkPrefsBeforeNav = JSON.parse(localStorageMock.getItem('llm-guide:prefs'));

// Trigger hashchange to #b7 -> recordLastChapter writes state.prefs; theme must remain 'dark'!
windowMock.location.hash = '#b7';
(winListeners.hashchange || []).forEach((fn) => fn());
const darkPrefsAfterNav = JSON.parse(localStorageMock.getItem('llm-guide:prefs'));

const setLightRes = G.setThemeFromHost('light');
const lightThemeAttr = documentMock.documentElement.dataset.theme;
const lightAriaPressed = elementsById['theme-toggle'].getAttribute('aria-pressed');

// 2. Overlay state notifications + closeTopOverlay Escape priority order
overlayEvents.length = 0;
windowMock.innerWidth = 375;
G.openCatalogFromHost(); // opens mobile drawer -> overlay true
const drawerOpenedOnPhone = documentMock.body.classList.contains('nav-open') && !elementsById['sidebar-backdrop'].hidden;
elementsById['search-trigger'].click(); // opens search over drawer
const searchOpenedOverDrawer = elementsById['search-modal'].getAttribute('aria-hidden') === 'false';

// Priority check: closeTopOverlay #1 closes search (drawer stays open -> host stays true)
const close1 = G.closeTopOverlay();
const afterClose1 = {
  searchHidden: elementsById['search-modal'].getAttribute('aria-hidden') === 'true',
  drawerStillOpen: documentMock.body.classList.contains('nav-open'),
  lastOverlayEvent: overlayEvents[overlayEvents.length - 1],
};
// Priority check: closeTopOverlay #2 closes drawer (all closed -> host false)
const close2 = G.closeTopOverlay();
const afterClose2 = {
  drawerOpen: documentMock.body.classList.contains('nav-open'),
  lastOverlayEvent: overlayEvents[overlayEvents.length - 1],
};
// Nothing open -> returns false
const close3 = G.closeTopOverlay();

// Open search then call openCatalogFromHost on phone -> closes search first and opens drawer
elementsById['search-trigger'].click();
const catalogPhoneRes = G.openCatalogFromHost();
const afterCatalogPhone = {
  searchHidden: elementsById['search-modal'].getAttribute('aria-hidden') === 'true',
  drawerOpen: documentMock.body.classList.contains('nav-open'),
  lastOverlayEvent: overlayEvents[overlayEvents.length - 1],
};
G.closeTopOverlay();

// Verify bridge throwing inside onOverlayStateChanged never breaks closing
bridgeMock._throwOnOverlay = true;
elementsById['search-trigger'].click();
const closeWithThrowingBridge = G.closeTopOverlay();
bridgeMock._throwOnOverlay = false;

// 3. openCatalogFromHost on wide viewport (> 900px)
windowMock.innerWidth = 1024;
elementsById['mobile-nav-toggle']._clicked = 0;
elementsById['search-trigger'].click();
overlayEvents.length = 0;
const catalogWideRes = G.openCatalogFromHost();
const afterCatalogWide = {
  mobileToggleClicks: elementsById['mobile-nav-toggle']._clicked,
  backdropHidden: elementsById['sidebar-backdrop'].hidden,
  hasNavOpen: documentMock.body.classList.contains('nav-open'),
  focusModeAttr: documentMock.documentElement.dataset.focus || '',
  focusModeBodyClass: documentMock.body.classList.contains('focus-mode'),
  focusModeStored: JSON.parse(localStorageMock.getItem('llm-guide:prefs')).focusMode,
  searchHidden: elementsById['search-modal'].getAttribute('aria-hidden') === 'true',
  activeFocusedId: documentMock.activeElement ? documentMock.activeElement.id : '',
  lastOverlayEvent: overlayEvents[overlayEvents.length - 1],
};

// 4. copyTextToClipboard native Android bridge + fallback & 5. diagram lightbox priority
const pre = makeEl('pre', '', documentMock);
pre.classList.add('code-block');
pre.setAttribute('data-lang', 'bash');
const code = makeEl('code', '', documentMock);
code.textContent = 'echo "hello-webview"';
pre.querySelector = (s) => (s === 'code' ? code : null);
elementsById['chapter-content'].appendChild(pre);
elementsById['chapter-content']._preBlocks = [pre];

const fig = makeEl('figure', '', documentMock);
fig.classList.add('diagram-figure');
const svg = makeEl('svg', 'diag-1', documentMock);
svg.classList.add('tech-diagram');
fig._svgEl = svg;
fig.appendChild(svg);
elementsById['chapter-content'].appendChild(fig);
elementsById['chapter-content']._diagramFigures = [fig];

// Trigger renderRoute on a fresh chapter to enhance code blocks & diagrams
windowMock.location.hash = '#f1';
(winListeners.hashchange || []).forEach((fn) => fn());
// Find generated copy button inside wrapped pre
const wrap = elementsById['chapter-content'].children.find((c) => c.className === 'code-wrap');
const header = wrap && wrap.children.find((c) => c.className === 'code-header');
const copyBtn = header && header.children.find((c) => c.className === 'copy-code-btn');

// Find generated diagram zoom button
const diagActions = fig.children.find((c) => c.className === 'diagram-actions');
const zoomBtn = diagActions && diagActions.children.find((c) => c.className === 'diagram-zoom-btn');

// 5. Lightbox priority #1 in closeTopOverlay & closed first in openCatalogFromHost
windowMock.innerWidth = 375;
overlayEvents.length = 0;
G.openCatalogFromHost(); // drawer open
zoomBtn.click(); // lightbox open over drawer
const lbOpenedOverDrawer = (
  documentMock.documentElement.classList.contains('lightbox-open') &&
  elementsById['diagram-lightbox'].getAttribute('aria-hidden') === 'false' &&
  overlayEvents[overlayEvents.length - 1] === true
);
const lbClose1 = G.closeTopOverlay(); // must close lightbox first, leaving drawer open
const afterLbClose1 = {
  lbHidden: elementsById['diagram-lightbox'].getAttribute('aria-hidden') === 'true',
  hasLbClass: documentMock.documentElement.classList.contains('lightbox-open'),
  drawerStillOpen: documentMock.body.classList.contains('nav-open'),
  lastOverlayEvent: overlayEvents[overlayEvents.length - 1],
};
G.closeTopOverlay(); // closes drawer -> overlay false
zoomBtn.click(); // re-open lightbox alone
G.openCatalogFromHost(); // must close lightbox first and open drawer on phone
const afterCatalogClosedLb = {
  lbHidden: elementsById['diagram-lightbox'].getAttribute('aria-hidden') === 'true',
  drawerOpen: documentMock.body.classList.contains('nav-open'),
  lastOverlayEvent: overlayEvents[overlayEvents.length - 1],
};
G.closeTopOverlay();

// Case A: native bridge returns true -> does not touch navigator.clipboard
nativeCopyBehavior = 'ok';
webClipboardCalls = 0;
copyBtn.click();
const copyNativeOk = {
  btnText: copyBtn.textContent,
  isCopied: copyBtn.classList.contains('is-copied'),
  nativeCalls: copiedNative.length,
  copiedText: copiedNative[copiedNative.length - 1],
  webClipboardCalls,
};

// Case B: native bridge returns false -> falls through to navigator.clipboard
nativeCopyBehavior = 'false';
webClipboardCalls = 0;
copyBtn.click();
const copyNativeFalseWebCalls = webClipboardCalls;

// Case C: native bridge throws -> falls through cleanly to navigator.clipboard
nativeCopyBehavior = 'throw';
webClipboardCalls = 0;
copyBtn.click();
const copyNativeThrowWebCalls = webClipboardCalls;

process.stdout.write(JSON.stringify({
  hasHooks: {
    setThemeFromHost: typeof G.setThemeFromHost,
    closeTopOverlay: typeof G.closeTopOverlay,
    openCatalogFromHost: typeof G.openCatalogFromHost,
  },
  initOverlayEvents,
  theme: {
    invalidRes,
    afterInvalidTheme,
    setDarkRes,
    darkThemeAttr,
    darkAriaPressed,
    darkPrefsBeforeNav,
    darkPrefsAfterNav,
    setLightRes,
    lightThemeAttr,
    lightAriaPressed,
  },
  overlays: {
    drawerOpenedOnPhone,
    searchOpenedOverDrawer,
    close1,
    afterClose1,
    close2,
    afterClose2,
    close3,
    catalogPhoneRes,
    afterCatalogPhone,
    closeWithThrowingBridge,
    lbOpenedOverDrawer,
    lbClose1,
    afterLbClose1,
    afterCatalogClosedLb,
  },
  wide: {
    catalogWideRes,
    afterCatalogWide,
  },
  clipboard: {
    copyNativeOk,
    copyNativeFalseWebCalls,
    copyNativeThrowWebCalls,
  },
}));
"""
        proc = subprocess.run(
            [node_bin, "-e", node_script, str(ROOT)],
            capture_output=True,
            text=True,
            check=False,
            timeout=20,
        )
        self.assertEqual(proc.returncode, 0, f"WebView 宿主桥接 Node 校验失败: {proc.stderr or proc.stdout}")
        d = json.loads(proc.stdout)

        self.assertEqual(d["hasHooks"]["setThemeFromHost"], "function")
        self.assertEqual(d["hasHooks"]["closeTopOverlay"], "function")
        self.assertEqual(d["hasHooks"]["openCatalogFromHost"], "function")
        self.assertEqual(d["initOverlayEvents"], [False])

        th = d["theme"]
        self.assertFalse(th["invalidRes"])
        self.assertEqual(th["afterInvalidTheme"], "light")
        self.assertTrue(th["setDarkRes"])
        self.assertEqual(th["darkThemeAttr"], "dark")
        self.assertEqual(th["darkAriaPressed"], "true")
        self.assertEqual(th["darkPrefsBeforeNav"]["theme"], "dark")
        self.assertEqual(th["darkPrefsBeforeNav"]["completedChapters"], ["a1", "f1"])
        self.assertEqual(th["darkPrefsBeforeNav"]["fontSize"], "l")
        self.assertEqual(th["darkPrefsAfterNav"]["theme"], "dark")
        self.assertEqual(th["darkPrefsAfterNav"]["lastChapter"], "b7")
        self.assertTrue(th["setLightRes"])
        self.assertEqual(th["lightThemeAttr"], "light")
        self.assertEqual(th["lightAriaPressed"], "false")

        ov = d["overlays"]
        self.assertTrue(ov["drawerOpenedOnPhone"])
        self.assertTrue(ov["searchOpenedOverDrawer"])
        self.assertTrue(ov["close1"])
        self.assertTrue(ov["afterClose1"]["searchHidden"])
        self.assertTrue(ov["afterClose1"]["drawerStillOpen"])
        self.assertTrue(ov["afterClose1"]["lastOverlayEvent"])
        self.assertTrue(ov["close2"])
        self.assertFalse(ov["afterClose2"]["drawerOpen"])
        self.assertFalse(ov["afterClose2"]["lastOverlayEvent"])
        self.assertFalse(ov["close3"])
        self.assertTrue(ov["catalogPhoneRes"])
        self.assertTrue(ov["afterCatalogPhone"]["searchHidden"])
        self.assertTrue(ov["afterCatalogPhone"]["drawerOpen"])
        self.assertTrue(ov["afterCatalogPhone"]["lastOverlayEvent"])
        self.assertTrue(ov["closeWithThrowingBridge"])
        self.assertTrue(ov["lbOpenedOverDrawer"])
        self.assertTrue(ov["lbClose1"])
        self.assertTrue(ov["afterLbClose1"]["lbHidden"])
        self.assertFalse(ov["afterLbClose1"]["hasLbClass"])
        self.assertTrue(ov["afterLbClose1"]["drawerStillOpen"])
        self.assertTrue(ov["afterLbClose1"]["lastOverlayEvent"])
        self.assertTrue(ov["afterCatalogClosedLb"]["lbHidden"])
        self.assertTrue(ov["afterCatalogClosedLb"]["drawerOpen"])
        self.assertTrue(ov["afterCatalogClosedLb"]["lastOverlayEvent"])

        wd = d["wide"]
        self.assertTrue(wd["catalogWideRes"])
        self.assertEqual(wd["afterCatalogWide"]["mobileToggleClicks"], 0)
        self.assertTrue(wd["afterCatalogWide"]["backdropHidden"])
        self.assertFalse(wd["afterCatalogWide"]["hasNavOpen"])
        self.assertEqual(wd["afterCatalogWide"]["focusModeAttr"], "")
        self.assertFalse(wd["afterCatalogWide"]["focusModeBodyClass"])
        self.assertFalse(wd["afterCatalogWide"]["focusModeStored"])
        self.assertTrue(wd["afterCatalogWide"]["searchHidden"])
        self.assertEqual(wd["afterCatalogWide"]["activeFocusedId"], "nav-a7")
        self.assertFalse(wd["afterCatalogWide"]["lastOverlayEvent"])

        cb = d["clipboard"]
        self.assertEqual(cb["copyNativeOk"]["btnText"], "已复制 ✓")
        self.assertTrue(cb["copyNativeOk"]["isCopied"])
        self.assertEqual(cb["copyNativeOk"]["nativeCalls"], 1)
        self.assertEqual(cb["copyNativeOk"]["copiedText"], 'echo "hello-webview"')
        self.assertEqual(cb["copyNativeOk"]["webClipboardCalls"], 0)
        self.assertEqual(cb["copyNativeFalseWebCalls"], 1)
        self.assertEqual(cb["copyNativeThrowWebCalls"], 1)

    def test_stdlib_only_imports_ast(self):
        """AST 自检：tests/test_llm_guide.py 仅导入 Python 标准库，零 Playwright / 第三方依赖。"""
        src = Path(__file__).read_text(encoding="utf-8")
        tree = ast.parse(src, filename=str(Path(__file__)))
        imported = set()
        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                for alias in node.names:
                    imported.add(alias.name.split(".")[0])
            elif isinstance(node, ast.ImportFrom) and node.module:
                imported.add(node.module.split(".")[0])
        non_stdlib = sorted(m for m in imported if m not in sys.stdlib_module_names)
        self.assertEqual(non_stdlib, [], f"检测到非标准库导入: {non_stdlib}")
        self.assertNotIn("playwright", imported)


if __name__ == "__main__":
    unittest.main()
