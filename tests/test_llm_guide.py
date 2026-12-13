"""大模型工程教学站 (/llm/) 结构、契约与 CI 安全性单元测试（纯 Python 标准库）。"""

from html.parser import HTMLParser
import json
from pathlib import Path
import re
import shutil
import subprocess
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
    "content-infra.js",
    "content-training.js",
    "content-agent.js",
    "calc-engine.js",
    "labs.js",
    "app.js",
]

CORE_CHAPTER_FILES = {
    "content-infra.js": ("a1", "a2", "a3", "a4"),
    "content-training.js": ("b1", "b2", "b3", "b4"),
    "content-agent.js": ("c1", "c2", "c3", "c4"),
}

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

EXPECTED_CHAPTER_LABS = {
    "a1": ["calc-1"],
    "a2": [],
    "a3": ["calc-1"],
    "a4": ["calc-3"],
    "b1": ["calc-4"],
    "b2": ["calc-2"],
    "b3": [],
    "b4": ["calc-5"],
    "c1": ["react-stepper"],
    "c2": ["calc-6"],
    "c3": [],
    "c4": [],
}

EXPECTED_LAB_IDS = [
    "calc-1",
    "calc-2",
    "calc-3",
    "calc-4",
    "calc-5",
    "calc-6",
    "react-stepper",
]

EXPECTED_CALC_FUNCTIONS = [
    "calcRooflineAndMemory",
    "calcParallelism5D",
    "calcPDDisaggregation",
    "calcAttentionRoPEMoE",
    "calcReasoningRL",
    "calcAgentContextEconomics",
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

REQUIRED_MANIFEST_IDS = [
    "overview",
    "a1",
    "a2",
    "a3",
    "a4",
    "b1",
    "b2",
    "b3",
    "b4",
    "c1",
    "c2",
    "c3",
    "c4",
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


class _HtmlCollector(HTMLParser):
    """Lightweight stdlib HTML parser capturing tags, attributes, and IDs."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.tags = []
        self.ids = []

    def handle_starttag(self, tag, attrs):
        attr_map = {k.lower(): (v if v is not None else "") for k, v in attrs}
        self.tags.append((tag.lower(), attr_map))
        if "id" in attr_map and attr_map["id"]:
            self.ids.append(attr_map["id"])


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
        for req_id in REQUIRED_SHELL_IDS:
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
        css_lower = css.lower()

        self.assertIn("@media (prefers-color-scheme: dark)", css)
        self.assertIn(":root:not([data-theme='light'])", css)
        self.assertIn(":root[data-theme='dark']", css)

        for token in REQUIRED_DIAG_TOKENS:
            self.assertIn(token, css, f"llm/styles.css 缺少契约图示变量: {token}")

        for cls in REQUIRED_CSS_CLASSES:
            self.assertIn(cls, css, f"llm/styles.css 缺少契约组件样式类: {cls}")

        for hex_color in FORBIDDEN_PURPLE_HEX:
            self.assertNotIn(hex_color, css_lower, f"llm/styles.css 禁止使用紫色色值: {hex_color}")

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
        self.assertEqual(len(all_js_paths), 11, "仓库全量 JS 语法检查应覆盖全部 11 个脚本文件")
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
        self.assertNotIn("body.search-open", css)
        self.assertIsNone(
            re.search(r"body\.nav-open\s*\{\s*overflow\s*:\s*hidden", css),
            "滚动锁必须施加在 html.nav-open 上，不得对 body 设置 overflow: hidden 以免破坏 position: sticky",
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

    def test_all_twelve_core_chapters_non_stub_static(self):
        """纯 Python 静态校验全部 12 篇核心章节（A1-C4）为完整非占位实现并含 8 段解剖结构。"""
        for filename, chapter_ids in CORE_CHAPTER_FILES.items():
            text = (LLM_JS_DIR / filename).read_text(encoding="utf-8")
            self.assertGreater(
                len(text),
                50_000,
                f"{filename} 长度过短（疑似占位 stub）: {len(text)}",
            )
            self.assertIn("registerChapters", text, f"{filename} 必须通过 registerChapters 注册章节")
            self.assertNotIn("<h1", text.lower(), f"{filename} 章节片段内不应包含 <h1>")
            for cid in chapter_ids:
                self.assertRegex(
                    text,
                    rf"id\s*:\s*['\"]{re.escape(cid)}['\"]",
                    f"{filename} 缺少章节注册: {cid}",
                )
                for expected_lab in EXPECTED_CHAPTER_LABS[cid]:
                    self.assertIn(
                        f'data-lab="{expected_lab}"',
                        text,
                        f"{filename} ({cid}) 缺少嵌入式实验室挂载点 data-lab={expected_lab!r}",
                    )
            for cls in CORE_ANATOMY_CLASSES:
                self.assertIn(cls, text, f"{filename} 缺少 8 段标准章节组件类: .{cls}")

        agent_text = (LLM_JS_DIR / "content-agent.js").read_text(encoding="utf-8")
        self.assertIn(
            '<code>"},\\\\n  "</code>',
            agent_text,
            "content-agent.js C1 内联 <code> 中的 \\n 必须双重转义以展示字面量 \\n",
        )

    def test_calc_engine_and_labs_non_stub_static(self):
        """纯 Python 静态校验 calc-engine.js 与 labs.js 为完整实现并具备次正规数安全下界。"""
        calc_text = (LLM_JS_DIR / "calc-engine.js").read_text(encoding="utf-8")
        self.assertGreater(len(calc_text), 30_000, "calc-engine.js 应为完整数学引擎实现")
        self.assertIn("module.exports", calc_text, "calc-engine.js 必须暴露 Node UMD module.exports")
        self.assertRegex(calc_text, r"ready\s*:\s*true\b", "calc-engine.js 必须声明 ready: true")
        self.assertIsNone(
            re.search(r"ready\s*:\s*false\b", calc_text),
            "calc-engine.js 不得残留 stub 的 ready: false",
        )
        for symbol in ("GPU_PRESETS", "MODEL_PRESETS", "REACT_SCENARIOS", *EXPECTED_CALC_FUNCTIONS):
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
        self.assertGreater(len(labs_text), 50_000, "labs.js 应为完整交互实验室实现")
        for lab_id in EXPECTED_LAB_IDS:
            self.assertRegex(
                labs_text,
                rf"registerLab\(\s*['\"]{re.escape(lab_id)}['\"]",
                f"labs.js 缺少实验室注册: {lab_id}",
            )
        self.assertIn("guide.renderLabsHub =", labs_text, "labs.js 必须注册 guide.renderLabsHub")

    def test_runtime_chapters_labs_and_umd_exports_with_node(self):
        """通过单次 Node 进程校验全部 14 篇注册章节、7 个实验室、UMD 导出、黄金冒烟值与次正规数安全。"""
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

for (const fname of [
  'data-registry.js',
  'content-overview.js',
  'content-infra.js',
  'content-training.js',
  'content-agent.js',
  'calc-engine.js',
  'labs.js',
]) {
  const code = fs.readFileSync(path.join(jsDir, fname), 'utf8');
  vm.runInNewContext(code, ctx, { filename: fname });
}

const G = ctx.window.LLMGuide;
const chaptersHtml = {};
for (const cid of Object.keys(G.chapters)) {
  chaptersHtml[cid] = String(G.chapters[cid] && G.chapters[cid].html || '');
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
  c1: CE.calcRooflineAndMemory({ gpu: subGpu, model: 'llama3_70b', weightPrecision: 'fp4', kvPrecision: 'bf16' }),
  c2: CE.calcParallelism5D({ gpu: subGpu, model: 'llama3_70b' }),
  c3: CE.calcPDDisaggregation({ gpu: subGpu, model: 'llama3_70b', arrivalRate: 1e12 }),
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
  chapterIds: Object.keys(G.chapters),
  chaptersHtml,
  labIds: Object.keys(G.labs).filter((k) => typeof G.labs[k] === 'function'),
  hasRenderLabsHub: typeof G.renderLabsHub === 'function',
  umdRegistryManifestLen: Array.isArray(umdRegistry.manifest) ? umdRegistry.manifest.length : -1,
  umdRegistryLabCatalogLen: Array.isArray(umdRegistry.labCatalog) ? umdRegistry.labCatalog.length : -1,
  umdCalcReady: CE.ready === true,
  gpuPresets: Object.keys(CE.GPU_PRESETS || {}),
  modelPresets: Object.keys(CE.MODEL_PRESETS || {}),
  reactScenarioCount: Array.isArray(CE.REACT_SCENARIOS) ? CE.REACT_SCENARIOS.length : -1,
  calcFnTypes: Object.fromEntries([
    'calcRooflineAndMemory',
    'calcParallelism5D',
    'calcPDDisaggregation',
    'calcAttentionRoPEMoE',
    'calcReasoningRL',
    'calcAgentContextEconomics',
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
            timeout=20,
        )
        self.assertEqual(
            proc.returncode,
            0,
            f"Node 运行期契约脚本执行失败: {proc.stderr or proc.stdout}",
        )
        data = json.loads(proc.stdout)

        expected_chapters = [cid for cid in REQUIRED_MANIFEST_IDS if cid != "labs"]
        self.assertEqual(
            set(data["chapterIds"]),
            set(expected_chapters),
            f"注册章节集合不匹配: {data['chapterIds']}",
        )

        for cid in expected_chapters:
            html_fragment = data["chaptersHtml"][cid]
            min_len = 20_000 if cid in EXPECTED_CHAPTER_LABS else 10_000
            self.assertGreaterEqual(
                len(html_fragment),
                min_len,
                f"章节 {cid} HTML 过短: {len(html_fragment)}",
            )
            collector = self._assert_chapter_headings_valid(f"chapter:{cid}", html_fragment)

            if cid in EXPECTED_CHAPTER_LABS:
                for cls in CORE_ANATOMY_CLASSES:
                    self.assertIn(cls, html_fragment, f"章节 {cid} 缺少 8 段标准组件类: .{cls}")
                tech_svgs = [
                    attrs
                    for tag, attrs in collector.tags
                    if tag == "svg" and "tech-diagram" in attrs.get("class", "").split()
                ]
                self.assertGreaterEqual(
                    len(tech_svgs),
                    1,
                    f"章节 {cid} 必须包含至少 1 张 svg.tech-diagram 技术架构图",
                )
                for svg_attrs in tech_svgs:
                    self.assertTrue(svg_attrs.get("viewbox"), f"章节 {cid} SVG 缺少 viewBox")
                    self.assertEqual(svg_attrs.get("role"), "img", f"章节 {cid} SVG 缺少 role='img'")
                    self.assertTrue(svg_attrs.get("aria-label"), f"章节 {cid} SVG 缺少 aria-label")

                mounted_labs = [
                    attrs.get("data-lab", "")
                    for _, attrs in collector.tags
                    if attrs.get("data-lab")
                ]
                self.assertEqual(
                    mounted_labs,
                    EXPECTED_CHAPTER_LABS[cid],
                    f"章节 {cid} 嵌入式 data-lab 挂载不匹配: {mounted_labs}",
                )

        self.assertEqual(set(data["labIds"]), set(EXPECTED_LAB_IDS))
        self.assertTrue(data["hasRenderLabsHub"], "labs.js 必须暴露函数 guide.renderLabsHub")
        self.assertEqual(data["umdRegistryManifestLen"], len(REQUIRED_MANIFEST_IDS))
        self.assertEqual(data["umdRegistryLabCatalogLen"], len(EXPECTED_LAB_IDS))
        self.assertTrue(data["umdCalcReady"], "CalcEngine UMD 必须导出 ready === true")
        self.assertEqual(
            set(data["gpuPresets"]),
            {"h100_sxm", "h200_sxm", "hgx_b200", "gb200_gpu", "gb300_gpu"},
        )
        self.assertEqual(
            set(data["modelPresets"]),
            {"llama3_70b", "deepseek_v3", "qwen3_next_80b", "kimi_k2"},
        )
        self.assertGreaterEqual(data["reactScenarioCount"], 2)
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
            f"resolveGpu 次正规数保护失效，出现非有限值: {data['subnormalBadLeaves'][:10]}",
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
        """通过单次 Node 进程校验全部 14 章内部 #chapter/slug 锚点完整性、Calc 2 MoE+EP 守恒与 toFinite 边界。"""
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
  'content-infra.js',
  'content-training.js',
  'content-agent.js',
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

        self.assertGreaterEqual(data["checkedAnchors"], 20, "应至少扫描到 20 条章节内部锚点链接")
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
      if (Math.round(cumExact * 10000) / 10000 !== steps[i].metrics.cumulativeCostUsd) allStepsMatch = false;
      if (Math.round(cumPct * 10000) / 10000 !== steps[i].metrics.cumulativeCostUsd) allStepsMatch = false;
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

        self.assertGreaterEqual(len(d["reactAudit"]), 4)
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


if __name__ == "__main__":
    unittest.main()
