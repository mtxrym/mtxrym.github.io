/* ==========================================================================
   LLM Engineering Guide — Reader Shell Application
   Router, 2-Sidebar TOC, Mobile Drawer, Bilingual CJK+EN Search,
   Single-Pass Syntax Highlighter, Copy-Code, Prefs & Lab Mounting
   ========================================================================== */
(function (global) {
  'use strict';

  var guide = global.LLMGuide;
  if (!guide) return;

  var PREFS_KEY = 'llm-guide:prefs';
  var ROOT_PREFS_KEY = 'ai-coding-prefs';
  var SITE_TITLE = '大模型工程教学 — AI Infra · 模型训练 · Agent 机制';
  var VALID_FONT_SIZES = ['s', 'm', 'l'];
  var FONT_LABELS = { s: '紧凑 S', m: '标准 M', l: '舒适 L' };
  var QUICK_JUMP_IDS = ['overview', 'a1', 'b1', 'c1', 'labs', 'references'];

  var VALID_IDS = Object.create(null);
  var COLLAPSIBLE_TRACKS = Object.create(null);
  (function initLookupSets() {
    for (var i = 0; i < guide.manifest.length; i++) {
      VALID_IDS[guide.manifest[i].id] = true;
    }
    for (var j = 0; j < guide.tracks.length; j++) {
      if (guide.tracks[j].collapsible) {
        COLLAPSIBLE_TRACKS[guide.tracks[j].id] = true;
      }
    }
  })();

  function $(id) {
    return document.getElementById(id);
  }

  function prefersReducedMotion() {
    try {
      return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    } catch (_) {
      return false;
    }
  }

  function safeDecode(str) {
    if (!str) return '';
    try {
      return decodeURIComponent(str);
    } catch (_) {
      return str;
    }
  }

  function readStorageJson(key) {
    try {
      var raw = localStorage.getItem(key);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
    } catch (_) {
      return null;
    }
  }

  function loadPrefs() {
    var raw = readStorageJson(PREFS_KEY) || {};
    var theme = (raw.theme === 'light' || raw.theme === 'dark') ? raw.theme : '';
    var fontSize = VALID_FONT_SIZES.indexOf(raw.fontSize) >= 0 ? raw.fontSize : 'm';
    var focusMode = raw.focusMode === true;
    var lastChapter = (typeof raw.lastChapter === 'string' && VALID_IDS[raw.lastChapter] && raw.lastChapter !== 'overview')
      ? raw.lastChapter
      : '';
    var collapsedTracks = [];
    if (Array.isArray(raw.collapsedTracks)) {
      for (var i = 0; i < raw.collapsedTracks.length; i++) {
        var tid = raw.collapsedTracks[i];
        if (typeof tid === 'string' && COLLAPSIBLE_TRACKS[tid] && collapsedTracks.indexOf(tid) === -1) {
          collapsedTracks.push(tid);
        }
      }
    }
    return {
      theme: theme,
      fontSize: fontSize,
      focusMode: focusMode,
      lastChapter: lastChapter,
      collapsedTracks: collapsedTracks
    };
  }

  function savePrefs(prefs) {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    } catch (_) {
      // Ignore storage quota or private mode restrictions
    }
  }

  function getFallbackRootTheme() {
    var rootPrefs = readStorageJson(ROOT_PREFS_KEY);
    if (rootPrefs && (rootPrefs.theme === 'light' || rootPrefs.theme === 'dark')) {
      return rootPrefs.theme;
    }
    return '';
  }

  function getEffectiveTheme() {
    var explicit = document.documentElement.dataset.theme;
    if (explicit === 'light' || explicit === 'dark') return explicit;
    try {
      if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
        return 'dark';
      }
    } catch (_) {
      // Fallback to light
    }
    return 'light';
  }

  /* ========================================================================
     DOM References & Application State
     ======================================================================== */

  var dom = {
    header: $('llm-header'),
    mobileNavToggle: $('mobile-nav-toggle'),
    mobileNavClose: $('mobile-nav-close'),
    sidebarBackdrop: $('sidebar-backdrop'),
    leftSidebar: $('left-sidebar'),
    chapterNav: $('chapter-nav'),
    mainContent: $('main-content'),
    chapterContent: $('chapter-content'),
    chapterPager: $('chapter-pager'),
    prevBtn: $('prev-chapter-btn'),
    nextBtn: $('next-chapter-btn'),
    rightToc: $('right-toc'),
    tocList: $('toc-list'),
    resumeBanner: $('resume-banner'),
    resumeText: $('resume-text'),
    resumeLink: $('resume-link'),
    resumeDismiss: $('resume-dismiss'),
    progressBar: $('reading-progress-bar'),
    searchTrigger: $('search-trigger'),
    searchModal: $('search-modal'),
    searchBackdrop: $('search-backdrop'),
    searchInput: $('search-input'),
    searchMeta: $('search-meta'),
    searchResults: $('search-results'),
    searchClose: $('search-close'),
    fontSizeToggle: $('font-size-toggle'),
    focusModeToggle: $('focus-mode-toggle'),
    themeToggle: $('theme-toggle'),
    routeAnnouncer: $('route-announcer')
  };

  var state = {
    prefs: loadPrefs(),
    activeChapterId: '',
    tocHeadings: [],
    tocLinksMap: Object.create(null),
    resumeDismissed: false,
    searchOpen: false,
    searchIndex: null,
    searchIndexVersion: -1,
    searchResultsData: [],
    searchSelectedIdx: 0,
    lastFocusedBeforeModal: null,
    scrollRafPending: false,
    colorSchemeMq: null
  };

  /* ========================================================================
     UX Preferences Application (Theme, Font Size, Focus Mode)
     ======================================================================== */

  function applyTheme(themeValue) {
    var root = document.documentElement;
    var resolved = themeValue;
    if (resolved !== 'light' && resolved !== 'dark') {
      resolved = getFallbackRootTheme();
    }
    if (resolved === 'light' || resolved === 'dark') {
      root.dataset.theme = resolved;
    } else {
      delete root.dataset.theme;
    }
    if (dom.themeToggle) {
      var eff = getEffectiveTheme();
      dom.themeToggle.setAttribute('aria-pressed', String(eff === 'dark'));
      dom.themeToggle.setAttribute('aria-label', eff === 'dark' ? '切换至浅色主题（当前：深色）' : '切换至深色主题（当前：浅色）');
    }
  }

  function applyFontSize(size) {
    var normalized = VALID_FONT_SIZES.indexOf(size) >= 0 ? size : 'm';
    document.documentElement.dataset.fontSize = normalized;
    if (dom.fontSizeToggle) {
      dom.fontSizeToggle.setAttribute('data-size', normalized);
      dom.fontSizeToggle.setAttribute('aria-label', '切换字号（当前：' + FONT_LABELS[normalized] + '）');
      var tag = dom.fontSizeToggle.querySelector('.font-size-tag');
      if (tag) tag.textContent = normalized.toUpperCase();
      var segBtns = dom.fontSizeToggle.querySelectorAll('button[data-size]');
      for (var i = 0; i < segBtns.length; i++) {
        segBtns[i].setAttribute('aria-pressed', String(segBtns[i].getAttribute('data-size') === normalized));
      }
    }
  }

  function applyFocusMode(active) {
    var enabled = active === true;
    if (enabled) {
      document.documentElement.dataset.focus = 'true';
    } else {
      delete document.documentElement.dataset.focus;
    }
    document.body.classList.toggle('focus-mode', enabled);
    if (dom.focusModeToggle) {
      dom.focusModeToggle.setAttribute('aria-pressed', String(enabled));
      dom.focusModeToggle.setAttribute('aria-label', enabled ? '退出专注阅读模式' : '切换专注阅读模式');
    }
  }

  function bindUxControls() {
    if (dom.themeToggle) {
      dom.themeToggle.addEventListener('click', function () {
        var next = getEffectiveTheme() === 'dark' ? 'light' : 'dark';
        state.prefs.theme = next;
        applyTheme(next);
        savePrefs(state.prefs);
      });
    }

    if (dom.fontSizeToggle) {
      dom.fontSizeToggle.addEventListener('click', function (ev) {
        var targetBtn = ev.target && ev.target.closest ? ev.target.closest('button[data-size]') : null;
        var next;
        if (targetBtn && targetBtn !== dom.fontSizeToggle) {
          next = targetBtn.getAttribute('data-size');
        } else {
          var order = ['m', 'l', 's'];
          var idx = order.indexOf(state.prefs.fontSize);
          next = order[(idx + 1) % order.length];
        }
        if (VALID_FONT_SIZES.indexOf(next) < 0) next = 'm';
        state.prefs.fontSize = next;
        applyFontSize(next);
        savePrefs(state.prefs);
      });
    }

    if (dom.focusModeToggle) {
      dom.focusModeToggle.addEventListener('click', function () {
        state.prefs.focusMode = !state.prefs.focusMode;
        applyFocusMode(state.prefs.focusMode);
        savePrefs(state.prefs);
      });
    }

    if (dom.resumeDismiss) {
      dom.resumeDismiss.addEventListener('click', function () {
        state.resumeDismissed = true;
        if (dom.resumeBanner) dom.resumeBanner.hidden = true;
      });
    }

    var skipLink = document.querySelector('a.skip-link');
    if (skipLink) {
      skipLink.addEventListener('click', function (ev) {
        ev.preventDefault();
        focusMainContent(false);
      });
    }

    if (window.matchMedia) {
      try {
        var colorSchemeMq = window.matchMedia('(prefers-color-scheme: dark)');
        state.colorSchemeMq = colorSchemeMq;
        var onColorSchemeChange = function () {
          if (!state.prefs.theme) {
            applyTheme(state.prefs.theme);
          }
        };
        if (typeof colorSchemeMq.addEventListener === 'function') {
          colorSchemeMq.addEventListener('change', onColorSchemeChange);
        } else if (typeof colorSchemeMq.addListener === 'function') {
          colorSchemeMq.addListener(onColorSchemeChange);
        }
      } catch (_) {
        // Ignore matchMedia listener failures in restricted contexts
      }
    }
  }

  /* ========================================================================
     Focus Management & Mobile Drawer
     ======================================================================== */

  function focusElementSafely(el, preventScroll) {
    if (!el || typeof el.focus !== 'function') return;
    if (preventScroll) {
      try {
        el.focus({ preventScroll: true });
        return;
      } catch (_) {
        // Fallback to standard focus
      }
    }
    el.focus();
  }

  function focusMainContent(instant) {
    if (!dom.mainContent) return;
    focusElementSafely(dom.mainContent, true);
    scrollToElement(dom.mainContent, !!instant);
  }

  function isFocusableElement(el) {
    if (!el || typeof el.focus !== 'function') return false;
    if (!document.contains(el)) return false;
    if (el.disabled) return false;
    if (el.hidden || el.getAttribute('aria-hidden') === 'true') return false;
    if (el.closest && el.closest('[hidden], [aria-hidden="true"]')) return false;
    var style = window.getComputedStyle ? window.getComputedStyle(el) : null;
    if (style && (style.display === 'none' || style.visibility === 'hidden')) return false;
    if (typeof el.getClientRects === 'function' && el.getClientRects().length === 0) return false;
    return true;
  }

  function getFocusableElements(container) {
    if (!container) return [];
    var selector = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
    var nodes = container.querySelectorAll(selector);
    var result = [];
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      if (!isFocusableElement(el)) continue;
      result.push(el);
    }
    return result;
  }

  function trapFocusInContainer(ev, container, fallbackEl) {
    var focusables = getFocusableElements(container);
    if (!focusables.length) {
      if (fallbackEl && typeof fallbackEl.focus === 'function') {
        ev.preventDefault();
        fallbackEl.focus();
      }
      return;
    }
    var first = focusables[0];
    var last = focusables[focusables.length - 1];
    var active = document.activeElement;
    var inside = !!(active && container.contains(active));
    var activeIdx = inside ? focusables.indexOf(active) : -1;

    if (!inside || activeIdx === -1) {
      ev.preventDefault();
      if (fallbackEl && focusables.indexOf(fallbackEl) >= 0) {
        fallbackEl.focus();
      } else {
        first.focus();
      }
      return;
    }

    if (ev.shiftKey && activeIdx === 0) {
      ev.preventDefault();
      last.focus();
    } else if (!ev.shiftKey && activeIdx === focusables.length - 1) {
      ev.preventDefault();
      first.focus();
    }
  }

  function setDrawerOpen(open, opts) {
    var isOpen = !!open;
    var options = opts || {};
    var wasOpen = document.body.classList.contains('nav-open');
    document.documentElement.classList.toggle('nav-open', isOpen);
    document.body.classList.toggle('nav-open', isOpen);
    if (dom.leftSidebar) dom.leftSidebar.classList.toggle('is-open', isOpen);
    if (dom.sidebarBackdrop) dom.sidebarBackdrop.hidden = !isOpen;
    if (dom.mobileNavToggle) {
      dom.mobileNavToggle.setAttribute('aria-expanded', String(isOpen));
      dom.mobileNavToggle.setAttribute('aria-label', isOpen ? '关闭章节目录' : '打开章节目录');
    }
    if (isOpen && !wasOpen && dom.leftSidebar) {
      // Flush style so visibility flips to visible before moving focus synchronously
      void dom.leftSidebar.offsetWidth;
      var target = (dom.mobileNavClose && typeof dom.mobileNavClose.focus === 'function')
        ? dom.mobileNavClose
        : dom.leftSidebar.querySelector('.nav-chapter.active, .nav-chapter');
      focusElementSafely(target, true);
    } else if (!isOpen && wasOpen && options.restoreFocus) {
      var restoreTarget = isFocusableElement(dom.mobileNavToggle)
        ? dom.mobileNavToggle
        : (isFocusableElement(dom.searchTrigger) ? dom.searchTrigger : dom.mainContent);
      focusElementSafely(restoreTarget, true);
    }
  }

  function bindMobileDrawer() {
    if (dom.mobileNavToggle) {
      dom.mobileNavToggle.addEventListener('click', function () {
        var currentlyOpen = document.body.classList.contains('nav-open');
        setDrawerOpen(!currentlyOpen, { restoreFocus: currentlyOpen });
      });
    }
    if (dom.mobileNavClose) {
      dom.mobileNavClose.addEventListener('click', function () {
        setDrawerOpen(false, { restoreFocus: true });
      });
    }
    if (dom.sidebarBackdrop) {
      dom.sidebarBackdrop.addEventListener('click', function () {
        setDrawerOpen(false, { restoreFocus: true });
      });
    }
    window.addEventListener('resize', function () {
      if (window.innerWidth > 900 && document.body.classList.contains('nav-open')) {
        setDrawerOpen(false);
      }
      scheduleScrollUpdate();
    }, { passive: true });
  }

  /* ========================================================================
     Left Sidebar Navigation Tree
     ======================================================================== */

  function buildLeftSidebar() {
    if (!dom.chapterNav) return;
    var esc = guide.escHtml;
    var html = [];

    for (var i = 0; i < guide.tracks.length; i++) {
      var track = guide.tracks[i];
      var items = [];
      for (var j = 0; j < guide.manifest.length; j++) {
        if (guide.manifest[j].track === track.id) {
          items.push(guide.manifest[j]);
        }
      }
      if (!items.length) continue;

      var isCollapsed = track.collapsible && state.prefs.collapsedTracks.indexOf(track.id) >= 0;
      html.push('<div class="nav-group" data-track="' + esc(track.id) + '">');
      if (track.collapsible) {
        html.push(
          '<button type="button" class="nav-group-toggle" data-track="' + esc(track.id) +
          '" aria-expanded="' + String(!isCollapsed) + '">' +
          '<span class="nav-group-label"><span class="nav-track-dot" aria-hidden="true"></span><span>' +
          esc(track.name) + '</span></span>' +
          '<span class="nav-chevron" aria-hidden="true">▾</span></button>'
        );
      }
      html.push('<ul class="nav-group-list"' + (isCollapsed ? ' hidden' : '') + '>');
      for (var k = 0; k < items.length; k++) {
        var m = items[k];
        html.push(
          '<li><a class="nav-chapter" data-chapter="' + esc(m.id) + '" href="#' + esc(m.id) + '">' +
          '<span class="nav-code">' + esc(m.code) + '</span>' +
          '<span class="nav-title">' + esc(m.title) + '</span>' +
          '</a></li>'
        );
      }
      html.push('</ul></div>');
    }

    dom.chapterNav.innerHTML = html.join('');

    dom.chapterNav.addEventListener('click', function (ev) {
      var toggleBtn = ev.target && ev.target.closest ? ev.target.closest('.nav-group-toggle') : null;
      if (toggleBtn) {
        var tid = toggleBtn.getAttribute('data-track');
        var list = toggleBtn.parentNode ? toggleBtn.parentNode.querySelector('.nav-group-list') : null;
        if (!list) return;
        var expanded = toggleBtn.getAttribute('aria-expanded') === 'true';
        var nextExpanded = !expanded;
        toggleBtn.setAttribute('aria-expanded', String(nextExpanded));
        list.hidden = !nextExpanded;
        var idx = state.prefs.collapsedTracks.indexOf(tid);
        if (!nextExpanded && idx === -1 && COLLAPSIBLE_TRACKS[tid]) {
          state.prefs.collapsedTracks.push(tid);
        } else if (nextExpanded && idx >= 0) {
          state.prefs.collapsedTracks.splice(idx, 1);
        }
        savePrefs(state.prefs);
        return;
      }

      var navLink = ev.target && ev.target.closest ? ev.target.closest('.nav-chapter') : null;
      if (navLink && window.innerWidth <= 900) {
        setDrawerOpen(false);
      }
    });
  }

  function updateSidebarActive(chapterId) {
    if (!dom.chapterNav) return;
    var links = dom.chapterNav.querySelectorAll('.nav-chapter');
    for (var i = 0; i < links.length; i++) {
      var link = links[i];
      var isActive = link.getAttribute('data-chapter') === chapterId;
      link.classList.toggle('active', isActive);
      if (isActive) {
        link.setAttribute('aria-current', 'page');
        var group = link.closest('.nav-group');
        if (group) {
          var toggleBtn = group.querySelector('.nav-group-toggle');
          var list = group.querySelector('.nav-group-list');
          if (toggleBtn && list && list.hidden) {
            toggleBtn.setAttribute('aria-expanded', 'true');
            list.hidden = false;
            var tid = toggleBtn.getAttribute('data-track');
            var idx = state.prefs.collapsedTracks.indexOf(tid);
            if (idx >= 0) {
              state.prefs.collapsedTracks.splice(idx, 1);
              savePrefs(state.prefs);
            }
          }
        }
      } else {
        link.removeAttribute('aria-current');
      }
    }
  }

  /* ========================================================================
     Single-Pass Safe Syntax Highlighter & Copy-Code Toolbar
     NEVER runs regex over HTML containing already-emitted <span> tags.
     ======================================================================== */

  var LANG_SPEC = {
    python: {
      regex: /(#[^\n]*)|("""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*')|(@[A-Za-z_]\w*)|(\b(?:def|class|return|for|while|if|elif|else|import|from|as|with|try|except|finally|raise|yield|async|await|in|not|and|or|is|None|True|False|lambda|pass|break|continue|assert)\b)|(\b(?:Tensor|BF16|FP8|FP4|INT8|int|float|str|bool|dict|list|tuple|set|Any|Optional)\b)|(\b0x[0-9a-fA-F]+\b|\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b)|(\b[A-Za-z_]\w*(?=\s*\())/g,
      classes: ['tok-cmt', 'tok-str', 'tok-key', 'tok-kw', 'tok-type', 'tok-num', 'tok-fn']
    },
    cuda: {
      regex: /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*')|(^\s*#[A-Za-z_]\w*)|(\b(?:__global__|__device__|__host__|__shared__|__constant__|__forceinline__|__syncthreads|constexpr|template|typename|struct|class|const|auto|for|if|else|return|while|static|inline|true|false|nullptr)\b)|(\b(?:void|int|float|double|half|__nv_bfloat16|uint8_t|uint16_t|uint32_t|int32_t|size_t|unsigned|dim3|bfloat16|fp8_e4m3)\b)|(\b0x[0-9a-fA-F]+\b|\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?[fFuUlL]*\b)|(\b[A-Za-z_]\w*(?=\s*\())/gm,
      classes: ['tok-cmt', 'tok-str', 'tok-key', 'tok-kw', 'tok-type', 'tok-num', 'tok-fn']
    },
    json: {
      regex: /("(?:\\.|[^"\\])*"(?=\s*:))|("(?:\\.|[^"\\])*")|(\b(?:true|false|null)\b)|(-?\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b)/g,
      classes: ['tok-key', 'tok-str', 'tok-kw', 'tok-num']
    },
    bash: {
      regex: /(#[^\n]*)|("(?:\\.|[^"\\])*"|'[^']*')|(\$\{?[A-Za-z_]\w*\}?)|(\b(?:export|if|then|else|fi|for|do|done|echo|curl|python3|python|node|torchrun|vllm|sglang|git|uv|ls|grep)\b)|(\b\d+(?:\.\d+)?\b)/g,
      classes: ['tok-cmt', 'tok-str', 'tok-key', 'tok-kw', 'tok-num']
    }
  };

  function resolveLangKey(rawLang) {
    var lang = String(rawLang || '').trim().toLowerCase();
    if (lang === 'py' || lang === 'python') return 'python';
    if (lang === 'cuda' || lang === 'c' || lang === 'cpp' || lang === 'c++' || lang === 'cu') return 'cuda';
    if (lang === 'json' || lang === 'jsonc') return 'json';
    if (lang === 'bash' || lang === 'sh' || lang === 'shell' || lang === 'zsh') return 'bash';
    return 'text';
  }

  function highlightRawCode(rawText, langKey) {
    var esc = guide.escHtml;
    var spec = Object.prototype.hasOwnProperty.call(LANG_SPEC, langKey) ? LANG_SPEC[langKey] : null;
    if (!spec) return esc(rawText);

    var re = new RegExp(spec.regex.source, spec.regex.flags);
    var out = [];
    var lastIndex = 0;
    var match;

    while ((match = re.exec(rawText)) !== null) {
      if (match.index > lastIndex) {
        out.push(esc(rawText.slice(lastIndex, match.index)));
      }
      var cls = '';
      for (var g = 0; g < spec.classes.length; g++) {
        if (match[g + 1] !== undefined) {
          cls = spec.classes[g];
          break;
        }
      }
      if (cls) {
        out.push('<span class="' + cls + '">' + esc(match[0]) + '</span>');
      } else {
        out.push(esc(match[0]));
      }
      lastIndex = re.lastIndex;
      if (match[0].length === 0) {
        re.lastIndex += 1;
      }
    }

    if (lastIndex < rawText.length) {
      out.push(esc(rawText.slice(lastIndex)));
    }
    return out.join('');
  }

  function copyTextFallback(text) {
    var prevFocus = document.activeElement;
    var ta = null;
    try {
      ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '-9999px';
      ta.style.left = '-9999px';
      document.body.appendChild(ta);
      ta.select();
      return !!document.execCommand('copy');
    } catch (_) {
      return false;
    } finally {
      if (ta && ta.parentNode) {
        ta.parentNode.removeChild(ta);
      }
      if (prevFocus && prevFocus !== ta && document.contains(prevFocus)) {
        focusElementSafely(prevFocus, true);
      }
    }
  }

  function copyTextToClipboard(text, onDone, isStale) {
    var staleCheck = typeof isStale === 'function' ? isStale : null;
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      try {
        var promise = navigator.clipboard.writeText(text);
        if (promise && typeof promise.then === 'function') {
          promise.then(function () {
            if (staleCheck && staleCheck()) return;
            onDone(true);
          }, function () {
            if (staleCheck && staleCheck()) return;
            onDone(copyTextFallback(text));
          });
          return;
        }
      } catch (_) {
        // Fall through to execCommand fallback on synchronous clipboard error
      }
    }
    if (staleCheck && staleCheck()) return;
    onDone(copyTextFallback(text));
  }

  function enhanceCodeBlocks(container) {
    if (!container) return;
    var pres = container.querySelectorAll('pre.code-block');
    for (var i = 0; i < pres.length; i++) {
      var pre = pres[i];
      if (pre.dataset.enhanced === 'true') continue;
      pre.dataset.enhanced = 'true';

      var codeEl = pre.querySelector('code') || pre;
      var rawLang = codeEl.getAttribute('data-lang') || pre.getAttribute('data-lang') || 'text';
      var langKey = resolveLangKey(rawLang);
      var rawCode = codeEl.textContent || '';

      codeEl.innerHTML = highlightRawCode(rawCode, langKey);

      var wrap = document.createElement('div');
      wrap.className = 'code-wrap';

      var header = document.createElement('div');
      header.className = 'code-header';

      var langLabel = document.createElement('span');
      langLabel.className = 'code-lang';
      langLabel.textContent = rawLang ? rawLang.toUpperCase() : 'TEXT';

      var copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'copy-code-btn';
      copyBtn.textContent = '复制';
      copyBtn.setAttribute('aria-label', '复制代码');

      (function bindCopy(btn, textToCopy) {
        var resetTimer = null;
        var copySeq = 0;
        btn.addEventListener('click', function () {
          var seq = ++copySeq;
          copyTextToClipboard(textToCopy, function (ok) {
            if (seq !== copySeq) return;
            if (ok) {
              btn.classList.remove('is-copy-failed');
              btn.classList.add('is-copied');
              btn.textContent = '已复制 ✓';
            } else {
              btn.classList.remove('is-copied');
              btn.classList.add('is-copy-failed');
              btn.textContent = '复制失败';
            }
            if (resetTimer) clearTimeout(resetTimer);
            resetTimer = setTimeout(function () {
              if (seq !== copySeq) return;
              btn.classList.remove('is-copied');
              btn.classList.remove('is-copy-failed');
              btn.textContent = '复制';
            }, 1800);
          }, function () {
            return seq !== copySeq;
          });
        });
      })(copyBtn, rawCode);

      header.appendChild(langLabel);
      header.appendChild(copyBtn);

      if (pre.parentNode) {
        pre.parentNode.insertBefore(wrap, pre);
        wrap.appendChild(header);
        wrap.appendChild(pre);
      }
    }
  }

  /* ========================================================================
     Lab Mounting & Cleanup Lifecycle
     ======================================================================== */

  function cleanupMountedLabs(container) {
    if (!container) return;
    var mounts = container.querySelectorAll('.lab-mount, #labs-hub-root');
    for (var i = 0; i < mounts.length; i++) {
      var el = mounts[i];
      if (typeof el._labCleanup === 'function') {
        try {
          el._labCleanup();
        } catch (_) {
          // Isolate cleanup errors
        }
        el._labCleanup = null;
      }
    }
  }

  function mountEmbeddedLabs(container, chapterId) {
    if (!container) return;
    var esc = guide.escHtml;
    var mounts = container.querySelectorAll('.lab-mount[data-lab]');
    for (var i = 0; i < mounts.length; i++) {
      var el = mounts[i];
      var labId = (el.getAttribute('data-lab') || '').trim().toLowerCase();
      if (!labId) continue;

      var mountFn = (guide.labs && Object.prototype.hasOwnProperty.call(guide.labs, labId) && typeof guide.labs[labId] === 'function')
        ? guide.labs[labId]
        : null;
      if (mountFn) {
        try {
          var cleanup = mountFn(el, {
            mode: el.getAttribute('data-mode') || '',
            chapterId: chapterId
          });
          if (typeof cleanup === 'function') {
            el._labCleanup = cleanup;
          }
        } catch (err) {
          el.innerHTML = '<div class="callout callout-warn"><p>交互实验室组件加载异常，请刷新重试。</p></div>';
        }
      } else {
        var labMeta = guide.getLabMeta(labId);
        var title = labMeta ? (labMeta.code + ' · ' + labMeta.title) : labId;
        var summary = labMeta ? labMeta.summary : '交互式量化工程实验组件将在后续里程碑挂载至此槽位。';
        el.innerHTML =
          '<div class="lab-placeholder">' +
          '<div class="lab-placeholder-head">' +
          '<strong>' + esc(title) + '</strong>' +
          '<span class="lab-badge">LAB READY</span>' +
          '</div>' +
          '<p>' + esc(summary) + '</p>' +
          '</div>';
      }
    }
  }

  /* ========================================================================
     Right TOC & Scrollspy + Reading Progress Bar
     ======================================================================== */

  function buildRightToc(container, chapterId) {
    state.tocHeadings = [];
    state.tocLinksMap = Object.create(null);
    if (!dom.tocList || !container) return;

    var headings = container.querySelectorAll('h2[id], h3[id]');
    dom.tocList.innerHTML = '';

    if (!headings.length) {
      var emptyLi = document.createElement('li');
      emptyLi.className = 'toc-empty';
      emptyLi.textContent = '本页无子标题';
      dom.tocList.appendChild(emptyLi);
      return;
    }

    var frag = document.createDocumentFragment();
    for (var i = 0; i < headings.length; i++) {
      var h = headings[i];
      var hid = h.id;
      if (!hid) continue;
      state.tocHeadings.push(h);

      var li = document.createElement('li');
      li.className = 'toc-item ' + (h.tagName === 'H3' ? 'toc-h3' : 'toc-h2');

      var a = document.createElement('a');
      a.className = 'toc-link';
      a.href = '#' + chapterId + '/' + encodeURIComponent(hid);
      a.setAttribute('data-target', hid);
      a.textContent = h.textContent || hid;

      li.appendChild(a);
      frag.appendChild(li);
      state.tocLinksMap[hid] = a;
    }

    dom.tocList.appendChild(frag);
    updateScrollState();
  }

  function bindTocClicks() {
    if (!dom.tocList) return;
    dom.tocList.addEventListener('click', function (ev) {
      var link = ev.target && ev.target.closest ? ev.target.closest('.toc-link[data-target]') : null;
      if (!link) return;
      ev.preventDefault();
      var targetId = link.getAttribute('data-target');
      var targetEl = targetId ? document.getElementById(targetId) : null;
      if (targetEl) {
        scrollToElement(targetEl);
        try {
          history.replaceState(null, '', '#' + state.activeChapterId + '/' + encodeURIComponent(targetId));
        } catch (_) {
          // Ignore replaceState failures in restricted contexts
        }
        setActiveTocId(targetId);
      }
    });
  }

  function setActiveTocId(activeId) {
    for (var id in state.tocLinksMap) {
      if (Object.prototype.hasOwnProperty.call(state.tocLinksMap, id)) {
        state.tocLinksMap[id].classList.toggle('active', id === activeId);
      }
    }
  }

  function updateScrollState() {
    state.scrollRafPending = false;

    // 1. Reading progress bar
    if (dom.progressBar) {
      var docEl = document.documentElement;
      var scrollTop = window.scrollY || docEl.scrollTop || 0;
      var maxScroll = Math.max(0, docEl.scrollHeight - window.innerHeight);
      var pct = maxScroll > 0 ? Math.min(100, Math.max(0, Math.round((scrollTop / maxScroll) * 100))) : 0;
      dom.progressBar.style.width = pct + '%';
      dom.progressBar.setAttribute('aria-valuenow', String(pct));
    }

    // 2. Scrollspy TOC active heading
    if (!state.tocHeadings.length) return;
    var headerH = dom.header ? dom.header.offsetHeight : 56;
    var threshold = headerH + 36;
    var activeId = state.tocHeadings[0].id;

    var atBottom = (window.innerHeight + (window.scrollY || 0)) >= (document.documentElement.scrollHeight - 24);
    if (atBottom) {
      activeId = state.tocHeadings[state.tocHeadings.length - 1].id;
    } else {
      for (var i = 0; i < state.tocHeadings.length; i++) {
        var rect = state.tocHeadings[i].getBoundingClientRect();
        if (rect.top <= threshold) {
          activeId = state.tocHeadings[i].id;
        } else {
          break;
        }
      }
    }
    setActiveTocId(activeId);
  }

  function scheduleScrollUpdate() {
    if (state.scrollRafPending) return;
    state.scrollRafPending = true;
    if (typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(updateScrollState);
    } else {
      setTimeout(updateScrollState, 16);
    }
  }

  function scrollToTopInstant() {
    try {
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    } catch (_) {
      window.scrollTo(0, 0);
    }
  }

  function scrollToElement(el, instant) {
    if (!el || typeof el.scrollIntoView !== 'function') return;
    var useInstant = !!instant || prefersReducedMotion();
    try {
      el.scrollIntoView({
        behavior: useInstant ? 'instant' : 'smooth',
        block: 'start'
      });
    } catch (_) {
      try {
        el.scrollIntoView({
          behavior: useInstant ? 'auto' : 'smooth',
          block: 'start'
        });
      } catch (__) {
        el.scrollIntoView(true);
      }
    }
  }

  /* ========================================================================
     Pager & Resume Banner
     ======================================================================== */

  function updatePager(chapterId) {
    var neighbors = guide.getNeighbors(chapterId);
    var esc = guide.escHtml;

    if (dom.prevBtn) {
      if (neighbors.prev) {
        dom.prevBtn.hidden = false;
        dom.prevBtn.setAttribute('href', '#' + neighbors.prev.id);
        dom.prevBtn.innerHTML =
          '<span class="pager-dir">← 上一章 · ' + esc(neighbors.prev.code) + '</span>' +
          '<span class="pager-label">' + esc(neighbors.prev.title) + '</span>';
      } else {
        dom.prevBtn.hidden = true;
        dom.prevBtn.innerHTML = '';
      }
    }

    if (dom.nextBtn) {
      if (neighbors.next) {
        dom.nextBtn.hidden = false;
        dom.nextBtn.setAttribute('href', '#' + neighbors.next.id);
        dom.nextBtn.innerHTML =
          '<span class="pager-dir">下一章 · ' + esc(neighbors.next.code) + ' →</span>' +
          '<span class="pager-label">' + esc(neighbors.next.title) + '</span>';
      } else {
        dom.nextBtn.hidden = true;
        dom.nextBtn.innerHTML = '';
      }
    }
  }

  function updateResumeBanner(chapterId) {
    if (!dom.resumeBanner) return;
    if (chapterId === 'overview' && !state.resumeDismissed && state.prefs.lastChapter) {
      var prevItem = guide.getManifestItem(state.prefs.lastChapter);
      if (prevItem && prevItem.id !== 'overview') {
        if (dom.resumeText) {
          dom.resumeText.textContent = prevItem.code + ' · ' + prevItem.title;
        }
        if (dom.resumeLink) {
          dom.resumeLink.setAttribute('href', '#' + prevItem.id);
        }
        dom.resumeBanner.hidden = false;
        return;
      }
    }
    dom.resumeBanner.hidden = true;
  }

  function recordLastChapter(chapterId) {
    if (chapterId && chapterId !== 'overview' && VALID_IDS[chapterId]) {
      if (state.prefs.lastChapter !== chapterId) {
        state.prefs.lastChapter = chapterId;
        savePrefs(state.prefs);
      }
    }
  }

  /* ========================================================================
     Router & Chapter View Rendering
     ======================================================================== */

  function parseHash(rawHash) {
    var clean = String(rawHash || '').replace(/^#/, '');
    if (!clean || clean === '/') {
      return { chapterId: 'overview', slug: '', unknown: false, raw: '' };
    }

    var slashIdx = clean.indexOf('/');
    var rawId = slashIdx >= 0 ? clean.slice(0, slashIdx) : clean;
    var rawSlug = slashIdx >= 0 ? clean.slice(slashIdx + 1) : '';

    var candidateId = safeDecode(rawId).trim().toLowerCase();
    var candidateSlug = safeDecode(rawSlug).trim();

    if (VALID_IDS[candidateId]) {
      return { chapterId: candidateId, slug: candidateSlug, unknown: false, raw: rawHash };
    }

    // Defense-in-depth for skip-link landmark #main-content: never destroy active chapter or show 404 notice
    if (slashIdx < 0 && candidateId === 'main-content') {
      return {
        chapterId: state.activeChapterId || 'overview',
        slug: '',
        unknown: false,
        focusMain: true,
        raw: rawHash
      };
    }

    // Intra-page anchor fallback (e.g. clicking an anchor #key-numbers within active chapter)
    if (slashIdx < 0 && state.activeChapterId && candidateId && /^[a-z0-9_-]+$/i.test(candidateId)) {
      var targetEl = document.getElementById(candidateId);
      if (targetEl && dom.chapterContent && dom.chapterContent.contains(targetEl)) {
        return { chapterId: state.activeChapterId, slug: candidateId, unknown: false, raw: rawHash };
      }
    }

    return { chapterId: 'overview', slug: '', unknown: true, raw: rawHash };
  }

  function buildChapterHeaderHtml(item, chapter) {
    var esc = guide.escHtml;
    var trackObj = guide.getTrack(item.track);
    var trackName = trackObj ? trackObj.name : item.track;
    var diffStr = guide.formatDifficulty((chapter && chapter.difficulty) || item.difficulty);
    var readMinutes = (chapter && chapter.readMinutes) || item.readMinutes || 15;
    var roles = (chapter && Array.isArray(chapter.roles) && chapter.roles.length) ? chapter.roles : (item.roles || []);

    var roleChips = [];
    for (var i = 0; i < roles.length; i++) {
      roleChips.push('<span class="role-chip">' + esc(roles[i]) + '</span>');
    }

    return [
      '<header class="chapter-header">',
      '  <div class="chapter-meta-bar">',
      '    <span class="badge-track" data-track="' + esc(item.track) + '">' + esc(item.code) + ' · ' + esc(trackName) + '</span>',
      '    <span class="badge-diff" title="技术难度">' + esc(diffStr) + '</span>',
      '    <span class="meta-item">预计阅读 ' + esc(readMinutes) + ' 分钟</span>',
      roleChips.join(''),
      '  </div>',
      '  <h1 class="chapter-title">' + esc((chapter && chapter.title) || item.title) + '</h1>',
      '  <p class="chapter-subtitle">' + esc((chapter && chapter.subtitle) || item.subtitle) + '</p>',
      '</header>'
    ].join('\n');
  }

  function buildStubChapterBodyHtml(item) {
    var esc = guide.escHtml;
    var topicsHtml = [];
    var topics = Array.isArray(item.topics) ? item.topics : [];
    for (var i = 0; i < topics.length; i++) {
      topicsHtml.push('<li>' + esc(topics[i]) + '</li>');
    }

    var labsHtml = [];
    var labs = Array.isArray(item.embeddedLabs) ? item.embeddedLabs : [];
    for (var j = 0; j < labs.length; j++) {
      var lab = labs[j];
      var modeAttr = lab.mode ? ' data-mode="' + esc(lab.mode) + '"' : '';
      labsHtml.push(
        '<div class="lab-mount" data-lab="' + esc(lab.id) + '"' + modeAttr + '></div>'
      );
    }

    return [
      '<div class="chapter-body">',
      '  <div class="callout callout-info">',
      '    <p class="callout-title">章节结构已就绪 · 深度正文即将载入</p>',
      '    <p>' + esc(item.summary) + '</p>',
      '  </div>',
      '  <h2 id="chapter-outline">本章核心大纲与涵盖机制</h2>',
      '  <ul>' + topicsHtml.join('') + '</ul>',
      labsHtml.length ? '  <h3 id="chapter-labs">本章配套交互实验槽位</h3>\n' + labsHtml.join('\n') : '',
      '  <h2 id="chapter-roadmap">延伸入口与快速跳转</h2>',
      '  <p>您可以先阅读 <a href="#overview">课程导读与统一工程栈</a> 建立全局心智模型，或前往 <a href="#labs">交互式工程实验室</a> 与 <a href="#references">参考文献与李博杰原著致谢</a> 查阅核心论文索引。</p>',
      '</div>'
    ].join('\n');
  }

  function buildLabsPreviewBodyHtml() {
    var esc = guide.escHtml;
    var parts = [
      '<div class="chapter-body">',
      '  <div class="callout callout-info">',
      '    <p class="callout-title">纯前端确定性量化计算器与轨迹回放器总览</p>',
      '    <p>以下 7 个工程实验基于第一性原理解析公式构建，覆盖 AI Infra、模型训练与 Agent 机制的核心边界条件。您也可以在对应章节阅读时直接内嵌体验。</p>',
      '  </div>'
    ];

    for (var i = 0; i < guide.labCatalog.length; i++) {
      var lab = guide.labCatalog[i];
      var modeAttr = lab.defaultMode ? ' data-mode="' + esc(lab.defaultMode) + '"' : '';
      parts.push(
        '  <h2 id="' + esc(lab.id) + '">' + esc(lab.code) + ' · ' + esc(lab.title) + '</h2>',
        '  <p>' + esc(lab.summary) + '（关联章节：<a href="#' + esc(lab.chapterId) + '">' + esc(lab.chapterId.toUpperCase()) + '</a>）</p>',
        '  <div class="lab-mount" data-lab="' + esc(lab.id) + '"' + modeAttr + '></div>'
      );
    }

    parts.push('</div>');
    return parts.join('\n');
  }

  function insertRouteNotice(rawHash) {
    if (!dom.chapterContent) return;
    var notice = document.createElement('div');
    notice.className = 'route-notice';
    notice.setAttribute('role', 'status');

    var msg = document.createElement('span');
    var displayHash = String(rawHash || '').slice(0, 64);
    msg.textContent = '未找到路由 “' + displayHash + '”，已自动回退至课程导读首页。';

    var closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'route-notice-close';
    closeBtn.textContent = '关闭';
    closeBtn.addEventListener('click', function () {
      if (notice.parentNode) notice.parentNode.removeChild(notice);
    });

    notice.appendChild(msg);
    notice.appendChild(closeBtn);
    dom.chapterContent.insertBefore(notice, dom.chapterContent.firstChild);
  }

  function renderRoute(rawHash) {
    if (!dom.chapterContent) return;
    var parsed = parseHash(rawHash);
    var chapterId = parsed.chapterId;
    var item = guide.getManifestItem(chapterId) || guide.manifest[0];
    chapterId = item.id;

    // Same-chapter deep-link navigation: preserve live DOM state (sliders, <details>)
    if (chapterId === state.activeChapterId && !parsed.unknown) {
      var staleNotices = dom.chapterContent.querySelectorAll('.route-notice');
      for (var sn = 0; sn < staleNotices.length; sn++) {
        if (staleNotices[sn].parentNode) {
          staleNotices[sn].parentNode.removeChild(staleNotices[sn]);
        }
      }
      if (parsed.focusMain) {
        focusMainContent(false);
        return;
      }
      if (parsed.slug) {
        var el = document.getElementById(parsed.slug);
        if (el && dom.chapterContent && dom.chapterContent.contains(el)) {
          scrollToElement(el, false);
          setActiveTocId(parsed.slug);
        } else if (chapterId === 'labs') {
          var labSlug = parsed.slug.toLowerCase();
          if (typeof guide.getLabMeta === 'function' && guide.getLabMeta(labSlug)) {
            var hubRootEl = document.getElementById('labs-hub-root');
            if (hubRootEl && typeof hubRootEl._syncLabFromRoute === 'function') {
              hubRootEl._syncLabFromRoute(labSlug);
            } else {
              var tabBtn = document.getElementById('hub-tab-' + labSlug);
              if (tabBtn && tabBtn.getAttribute('aria-selected') !== 'true') {
                tabBtn.click();
              }
            }
            var wsEl = document.getElementById('labs-workspace');
            if (wsEl && dom.chapterContent && dom.chapterContent.contains(wsEl)) {
              scrollToElement(wsEl, false);
              setActiveTocId('labs-workspace');
            }
          }
        }
      } else {
        if (chapterId === 'labs') {
          var bareHubRoot = document.getElementById('labs-hub-root');
          if (bareHubRoot && typeof bareHubRoot._syncLabFromRoute === 'function') {
            bareHubRoot._syncLabFromRoute('calc-1');
          }
        }
        window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
      }
      return;
    }

    cleanupMountedLabs(dom.chapterContent);
    state.activeChapterId = chapterId;

    var chapter = guide.getChapter(chapterId);
    var headerHtml = buildChapterHeaderHtml(item, chapter);
    var hubHandled = false;

    if (chapterId === 'labs' && typeof guide.renderLabsHub === 'function') {
      dom.chapterContent.innerHTML = headerHtml + '<div class="chapter-body"><div id="labs-hub-root"></div></div>';
      var hubRoot = document.getElementById('labs-hub-root');
      if (hubRoot) {
        try {
          var hubCleanup = guide.renderLabsHub(hubRoot, { activeLab: parsed.slug || 'calc-1' });
          if (typeof hubCleanup === 'function') {
            hubRoot._labCleanup = hubCleanup;
          }
          hubHandled = true;
        } catch (_) {
          dom.chapterContent.innerHTML = headerHtml + buildLabsPreviewBodyHtml();
        }
      }
    } else if (chapterId === 'labs') {
      dom.chapterContent.innerHTML = headerHtml + buildLabsPreviewBodyHtml();
    } else if (chapter && chapter.html) {
      dom.chapterContent.innerHTML = headerHtml + '<div class="chapter-body">' + chapter.html + '</div>';
    } else {
      dom.chapterContent.innerHTML = headerHtml + buildStubChapterBodyHtml(item);
    }

    if (parsed.unknown) {
      insertRouteNotice(parsed.raw);
    }

    // Post-render pipeline in strict order
    enhanceCodeBlocks(dom.chapterContent);
    if (!hubHandled) {
      mountEmbeddedLabs(dom.chapterContent, chapterId);
    }
    buildRightToc(dom.chapterContent, chapterId);
    updateSidebarActive(chapterId);
    updatePager(chapterId);
    recordLastChapter(chapterId);
    updateResumeBanner(chapterId);

    document.title = item.code + ' · ' + item.title + ' — ' + SITE_TITLE;
    if (dom.routeAnnouncer) {
      dom.routeAnnouncer.textContent = '已切换至 ' + item.code + ' ' + item.title;
    }

    if (parsed.slug) {
      var targetSlug = parsed.slug;
      var initialAnchor = document.getElementById(targetSlug);
      if (initialAnchor && dom.chapterContent && dom.chapterContent.contains(initialAnchor)) {
        var scrollFn = function () {
          var anchorEl = document.getElementById(targetSlug);
          if (anchorEl && dom.chapterContent && dom.chapterContent.contains(anchorEl)) {
            scrollToElement(anchorEl, true);
            updateScrollState();
          }
        };
        scrollFn();
        if (typeof window.requestAnimationFrame === 'function') {
          window.requestAnimationFrame(scrollFn);
        }
      } else {
        scrollToTopInstant();
        updateScrollState();
      }
    } else {
      scrollToTopInstant();
      updateScrollState();
    }

    if (parsed.focusMain && dom.mainContent) {
      focusElementSafely(dom.mainContent, true);
    }
  }

  /* ========================================================================
     Instant Bilingual CJK + English Search Modal
     ======================================================================== */

  function extractChapterTextAndHeadings(htmlString) {
    var headings = [];
    var plainText = '';
    if (!htmlString) return { headings: headings, plainText: plainText };

    try {
      var tpl = document.createElement('template');
      tpl.innerHTML = htmlString;
      var frag = tpl.content;
      var hNodes = frag.querySelectorAll('h2[id], h3[id]');
      for (var i = 0; i < hNodes.length; i++) {
        headings.push({
          id: hNodes[i].id,
          text: (hNodes[i].textContent || '').replace(/\s+/g, ' ').trim()
        });
      }
      plainText = (frag.textContent || '').replace(/\s+/g, ' ').trim();
    } catch (_) {
      plainText = htmlString.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    }
    return { headings: headings, plainText: plainText };
  }

  function ensureSearchIndex() {
    if (state.searchIndex && state.searchIndexVersion === guide._chaptersVersion) {
      return state.searchIndex;
    }

    var docs = [];
    for (var i = 0; i < guide.manifest.length; i++) {
      var m = guide.manifest[i];
      var chap = guide.getChapter(m.id);
      var extracted = chap && chap.html ? extractChapterTextAndHeadings(chap.html) : { headings: [], plainText: '' };
      docs.push({
        id: m.id,
        href: '#' + m.id,
        code: m.code,
        title: m.title,
        subtitle: m.subtitle || '',
        summary: m.summary || '',
        keywords: Array.isArray(m.keywords) ? m.keywords.join(' ') : '',
        topics: Array.isArray(m.topics) ? m.topics.join(' ') : '',
        headings: extracted.headings,
        body: extracted.plainText
      });
    }

    for (var j = 0; j < guide.labCatalog.length; j++) {
      var lab = guide.labCatalog[j];
      docs.push({
        id: 'labs',
        href: '#labs/' + lab.id,
        code: lab.code,
        title: lab.title,
        subtitle: '交互式工程实验室',
        summary: lab.summary || '',
        keywords: lab.id + ' ' + lab.track + ' ' + lab.chapterId,
        topics: '',
        headings: [],
        body: ''
      });
    }

    state.searchIndex = docs;
    state.searchIndexVersion = guide._chaptersVersion;
    return docs;
  }

  function buildExcerpt(text, terms) {
    if (!text) return '';
    var lower = text.toLowerCase();
    var hitPos = -1;
    for (var i = 0; i < terms.length; i++) {
      var pos = lower.indexOf(terms[i]);
      if (pos >= 0 && (hitPos === -1 || pos < hitPos)) {
        hitPos = pos;
      }
    }
    if (hitPos < 0) {
      return text.length > 100 ? text.slice(0, 100) + '…' : text;
    }
    var start = Math.max(0, hitPos - 36);
    var end = Math.min(text.length, hitPos + 64);
    return (start > 0 ? '…' : '') + text.slice(start, end) + (end < text.length ? '…' : '');
  }

  function runSearchQuery(rawQuery) {
    var docs = ensureSearchIndex();
    var trimmed = String(rawQuery || '').trim();
    if (!trimmed) {
      var quick = [];
      for (var q = 0; q < QUICK_JUMP_IDS.length; q++) {
        var item = guide.getManifestItem(QUICK_JUMP_IDS[q]);
        if (item) {
          quick.push({
            href: '#' + item.id,
            code: item.code,
            title: item.title,
            excerpt: item.summary,
            terms: []
          });
        }
      }
      return quick;
    }

    var terms = trimmed.toLowerCase().split(/\s+/).filter(Boolean);
    var scored = [];

    for (var i = 0; i < docs.length; i++) {
      var d = docs[i];
      var idL = d.id.toLowerCase();
      var codeL = d.code.toLowerCase();
      var titleL = d.title.toLowerCase();
      var subL = d.subtitle.toLowerCase();
      var kwL = d.keywords.toLowerCase();
      var topicsL = d.topics.toLowerCase();
      var sumL = d.summary.toLowerCase();
      var bodyL = d.body.toLowerCase();

      var allMatched = true;
      var score = 0;
      var matchedHeading = null;

      for (var t = 0; t < terms.length; t++) {
        var term = terms[t];
        var termScore = 0;

        if (idL === term || codeL === term) termScore += 350;
        if (titleL.indexOf(term) >= 0) {
          termScore += 80;
          if (titleL.indexOf(term) === 0) termScore += 30;
        }
        if (subL.indexOf(term) >= 0) termScore += 60;
        if (kwL.indexOf(term) >= 0) termScore += 50;

        for (var h = 0; h < d.headings.length; h++) {
          if (d.headings[h].text.toLowerCase().indexOf(term) >= 0) {
            termScore += 45;
            if (!matchedHeading) matchedHeading = d.headings[h];
            break;
          }
        }

        if (topicsL.indexOf(term) >= 0 || sumL.indexOf(term) >= 0) termScore += 30;
        if (bodyL.indexOf(term) >= 0) termScore += 15;

        if (termScore === 0) {
          allMatched = false;
          break;
        }
        score += termScore;
      }

      if (!allMatched) continue;

      var targetHref = matchedHeading ? ('#' + d.id + '/' + encodeURIComponent(matchedHeading.id)) : d.href;
      var excerptSource = matchedHeading
        ? (matchedHeading.text + ' — ' + d.summary)
        : (bodyL.indexOf(terms[0]) >= 0 && sumL.indexOf(terms[0]) < 0 ? d.body : d.summary);

      scored.push({
        score: score,
        href: targetHref,
        code: d.code,
        title: d.title,
        excerpt: buildExcerpt(excerptSource, terms),
        terms: terms
      });
    }

    scored.sort(function (a, b) {
      return b.score - a.score;
    });

    return scored.slice(0, 12);
  }

  function appendHighlightedText(parentEl, text, terms) {
    if (!text) return;
    if (!terms || !terms.length) {
      parentEl.appendChild(document.createTextNode(text));
      return;
    }

    var lower = text.toLowerCase();
    var cursor = 0;
    while (cursor < text.length) {
      var bestIdx = -1;
      var bestLen = 0;
      for (var i = 0; i < terms.length; i++) {
        var term = terms[i];
        if (!term) continue;
        var found = lower.indexOf(term, cursor);
        if (found >= 0 && (bestIdx === -1 || found < bestIdx || (found === bestIdx && term.length > bestLen))) {
          bestIdx = found;
          bestLen = term.length;
        }
      }
      if (bestIdx === -1) {
        parentEl.appendChild(document.createTextNode(text.slice(cursor)));
        break;
      }
      if (bestIdx > cursor) {
        parentEl.appendChild(document.createTextNode(text.slice(cursor, bestIdx)));
      }
      var mark = document.createElement('mark');
      mark.textContent = text.slice(bestIdx, bestIdx + bestLen);
      parentEl.appendChild(mark);
      cursor = bestIdx + bestLen;
    }
  }

  function renderSearchResults(results, rawQuery) {
    if (!dom.searchResults) return;
    state.searchResultsData = results;
    state.searchSelectedIdx = 0;
    dom.searchResults.innerHTML = '';

    var trimmed = String(rawQuery || '').trim();
    if (dom.searchMeta) {
      if (!trimmed) {
        dom.searchMeta.textContent = '推荐快速入口 · 输入中文或英文关键词检索全站（↑↓ 选择 · Enter 跳转 · Esc 关闭）';
      } else {
        dom.searchMeta.textContent = '找到 ' + results.length + ' 条相关结果 · ↑↓ 选择 · Enter 跳转 · Esc 关闭';
      }
    }

    if (!results.length) {
      var emptyLi = document.createElement('li');
      emptyLi.className = 'search-empty';
      emptyLi.setAttribute('role', 'presentation');
      emptyLi.textContent = '未找到与 “' + trimmed.slice(0, 48) + '” 匹配的章节或术语，请尝试更短关键词（如 Roofline / MLA / GRPO / MCP / 屋顶线）。';
      dom.searchResults.appendChild(emptyLi);
      return;
    }

    var frag = document.createDocumentFragment();
    for (var i = 0; i < results.length; i++) {
      var r = results[i];
      var li = document.createElement('li');
      li.className = 'search-item' + (i === 0 ? ' selected' : '');
      li.setAttribute('role', 'option');
      li.setAttribute('aria-selected', String(i === 0));

      var a = document.createElement('a');
      a.className = 'search-result-link';
      a.href = r.href;
      a.setAttribute('data-idx', String(i));

      var topRow = document.createElement('div');
      topRow.className = 'search-result-top';

      var codeSpan = document.createElement('span');
      codeSpan.className = 'search-result-code';
      codeSpan.textContent = r.code;

      var titleSpan = document.createElement('span');
      appendHighlightedText(titleSpan, r.title, r.terms);

      topRow.appendChild(codeSpan);
      topRow.appendChild(titleSpan);

      var excerptDiv = document.createElement('div');
      excerptDiv.className = 'search-excerpt';
      appendHighlightedText(excerptDiv, r.excerpt, r.terms);

      a.appendChild(topRow);
      a.appendChild(excerptDiv);
      li.appendChild(a);
      frag.appendChild(li);
    }

    dom.searchResults.appendChild(frag);
  }

  function updateSearchSelection(newIdx) {
    if (!dom.searchResults || !state.searchResultsData.length) return;
    var count = state.searchResultsData.length;
    state.searchSelectedIdx = ((newIdx % count) + count) % count;

    var items = dom.searchResults.querySelectorAll('.search-item');
    for (var i = 0; i < items.length; i++) {
      var selected = i === state.searchSelectedIdx;
      items[i].classList.toggle('selected', selected);
      items[i].setAttribute('aria-selected', String(selected));
      if (selected && typeof items[i].scrollIntoView === 'function') {
        items[i].scrollIntoView({ block: 'nearest' });
      }
    }
  }

  function openSearchModal() {
    if (!dom.searchModal) return;
    if (state.searchOpen) {
      if (dom.searchInput) {
        dom.searchInput.focus();
        dom.searchInput.select();
      }
      return;
    }
    state.lastFocusedBeforeModal = document.activeElement;
    state.searchOpen = true;
    document.documentElement.classList.add('search-open');
    document.body.classList.add('search-open');
    dom.searchModal.setAttribute('aria-hidden', 'false');
    if (dom.searchInput) {
      renderSearchResults(runSearchQuery(dom.searchInput.value), dom.searchInput.value);
      dom.searchInput.focus();
      dom.searchInput.select();
    }
  }

  function closeSearchModal(restoreFocus) {
    document.documentElement.classList.remove('search-open');
    document.body.classList.remove('search-open');
    if (!dom.searchModal || !state.searchOpen) return;
    state.searchOpen = false;
    dom.searchModal.setAttribute('aria-hidden', 'true');
    var prev = state.lastFocusedBeforeModal;
    state.lastFocusedBeforeModal = null;
    if (restoreFocus) {
      if (isFocusableElement(prev) && prev !== document.body && prev !== document.documentElement) {
        focusElementSafely(prev, true);
      } else if (isFocusableElement(dom.searchTrigger)) {
        focusElementSafely(dom.searchTrigger, true);
      } else if (dom.mainContent) {
        focusElementSafely(dom.mainContent, true);
      }
    }
  }

  function navigateToSearchHref(href) {
    closeSearchModal(false);
    setDrawerOpen(false);
    if (!href) return;
    if (window.location.hash === href) {
      renderRoute(href);
    } else {
      window.location.hash = href;
    }
  }

  function bindSearchModal() {
    if (dom.searchTrigger) {
      dom.searchTrigger.addEventListener('click', openSearchModal);
    }
    if (dom.searchClose) {
      dom.searchClose.addEventListener('click', function () {
        closeSearchModal(true);
      });
    }
    if (dom.searchBackdrop) {
      dom.searchBackdrop.addEventListener('click', function () {
        closeSearchModal(true);
      });
    }
    if (dom.searchInput) {
      dom.searchInput.addEventListener('input', function () {
        renderSearchResults(runSearchQuery(dom.searchInput.value), dom.searchInput.value);
      });
      dom.searchInput.addEventListener('keydown', function (ev) {
        if (ev.key === 'ArrowDown') {
          ev.preventDefault();
          updateSearchSelection(state.searchSelectedIdx + 1);
        } else if (ev.key === 'ArrowUp') {
          ev.preventDefault();
          updateSearchSelection(state.searchSelectedIdx - 1);
        } else if (ev.key === 'Enter') {
          if (state.searchResultsData.length) {
            ev.preventDefault();
            var target = state.searchResultsData[state.searchSelectedIdx] || state.searchResultsData[0];
            navigateToSearchHref(target.href);
          }
        } else if (ev.key === 'Escape') {
          ev.preventDefault();
          ev.stopPropagation();
          closeSearchModal(true);
        }
      });
    }
    if (dom.searchResults) {
      dom.searchResults.addEventListener('click', function (ev) {
        var link = ev.target && ev.target.closest ? ev.target.closest('.search-result-link') : null;
        if (!link) return;
        ev.preventDefault();
        navigateToSearchHref(link.getAttribute('href'));
      });
    }

    document.addEventListener('keydown', function (ev) {
      if (ev.key === 'Tab') {
        if (state.searchOpen && dom.searchModal) {
          var dialog = dom.searchModal.querySelector('.search-dialog') || dom.searchModal;
          trapFocusInContainer(ev, dialog, dom.searchInput);
          return;
        }
        if (document.body.classList.contains('nav-open') && !state.searchOpen && window.innerWidth <= 900 && dom.leftSidebar) {
          trapFocusInContainer(ev, dom.leftSidebar, dom.mobileNavClose);
          return;
        }
      }

      if (ev.key === 'Escape') {
        if (state.searchOpen) {
          ev.preventDefault();
          closeSearchModal(true);
        } else if (document.body.classList.contains('nav-open')) {
          ev.preventDefault();
          setDrawerOpen(false, { restoreFocus: true });
        }
        return;
      }

      var target = ev.target;
      var tag = target && target.tagName ? target.tagName.toLowerCase() : '';
      var isEditable = tag === 'input' || tag === 'textarea' || tag === 'select' || !!(target && target.isContentEditable);

      if ((ev.metaKey || ev.ctrlKey) && ev.key && ev.key.toLowerCase() === 'k') {
        ev.preventDefault();
        if (state.searchOpen) {
          closeSearchModal(true);
        } else {
          openSearchModal();
        }
        return;
      }

      if (ev.key === '/' && !isEditable && !ev.metaKey && !ev.ctrlKey && !ev.altKey) {
        ev.preventDefault();
        openSearchModal();
      }
    });
  }

  /* ========================================================================
     Initialization
     ======================================================================== */

  function init() {
    applyTheme(state.prefs.theme);
    applyFontSize(state.prefs.fontSize);
    applyFocusMode(state.prefs.focusMode);

    buildLeftSidebar();
    bindUxControls();
    bindMobileDrawer();
    bindTocClicks();
    bindSearchModal();

    window.addEventListener('scroll', scheduleScrollUpdate, { passive: true });
    window.addEventListener('hashchange', function () {
      if (state.searchOpen) {
        closeSearchModal(false);
      }
      if (document.body.classList.contains('nav-open') || document.documentElement.classList.contains('nav-open')) {
        setDrawerOpen(false);
      }
      renderRoute(window.location.hash);
    });

    // Render initial route
    renderRoute(window.location.hash);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(typeof window !== 'undefined' ? window : globalThis);
