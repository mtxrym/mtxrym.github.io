/* ==========================================================================
   LLM Engineering Guide — Interactive Engineering Labs & #labs Hub
   Registers calc-1..calc-6, react-stepper, and window.LLMGuide.renderLabsHub
   synchronously (before app.js boots). 100% flat token-based styling,
   theme-reactive inline SVG charts, WAI-ARIA tabs, zero horizontal overflow.
   ========================================================================== */
(function (global) {
  'use strict';

  var guide = global.LLMGuide;
  if (!guide || typeof guide.registerLab !== 'function' || !guide.CalcEngine || guide.CalcEngine.ready === false) {
    return;
  }

  var CE = guide.CalcEngine;
  var DISCLAIMER = '第一性原理分析估算 (First-Principles Analytical Estimate)';
  var mountCounter = 0;

  /* ------------------------------------------------------------------------
     Shared Utilities & Safe Formatters
     ------------------------------------------------------------------------ */
  function nextUid() {
    mountCounter += 1;
    return 'lab' + mountCounter;
  }

  function esc(str) {
    if (typeof guide.escHtml === 'function') return guide.escHtml(str);
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function fmtNum(v, digits) {
    var n = Number(v);
    if (!isFinite(n)) return '—';
    return n.toFixed(digits === undefined ? 1 : digits);
  }

  function fmtInt(v) {
    var n = Number(v);
    if (!isFinite(n)) return '—';
    return Math.round(n).toLocaleString('en-US');
  }

  function fmtPct(v, digits) {
    var n = Number(v);
    if (!isFinite(n)) return '—';
    return n.toFixed(digits === undefined ? 1 : digits) + '%';
  }

  function fmtMs(v) {
    var n = Number(v);
    if (!isFinite(n)) return '—';
    if (n >= 1000) return (n / 1000).toFixed(2) + ' s';
    if (n >= 100) return n.toFixed(1) + ' ms';
    return n.toFixed(2) + ' ms';
  }

  function fmtUsd(v, digits) {
    var n = Number(v);
    if (!isFinite(n)) return '—';
    return '$' + n.toFixed(digits === undefined ? 4 : digits);
  }

  function fmtSigned(v, digits) {
    var n = Number(v);
    if (!isFinite(n)) return '—';
    var d = digits === undefined ? 4 : digits;
    var s = n.toFixed(d);
    return n > 0 ? ('+' + s) : s;
  }

  function fmtTokensShort(n) {
    var v = Number(n);
    if (!isFinite(v)) return '—';
    if (v === 131072) return '128K (131,072)';
    if (v === 262144) return '256K (262,144)';
    if (v === 65536) return '64K (65,536)';
    if (v === 32768) return '32K (32,768)';
    if (v === 16384) return '16K (16,384)';
    if (v === 8192) return '8K (8,192)';
    if (v === 4096) return '4K (4,096)';
    if (v === 2048) return '2K (2,048)';
    return Math.round(v).toLocaleString('en-US');
  }

  function prefersReducedMotion() {
    try {
      return Boolean(global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches);
    } catch (_) {
      return false;
    }
  }

  function safeScrollTop() {
    try {
      global.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    } catch (_) {
      try { global.scrollTo(0, 0); } catch (__) {}
    }
  }

  function attachTablistKeyboard(tablistEl, btnSelector, onSelectBtn) {
    if (!tablistEl) return function () {};
    function onKeydown(ev) {
      var keys = ['ArrowLeft', 'ArrowRight', 'Home', 'End'];
      if (keys.indexOf(ev.key) === -1) return;
      var btns = Array.prototype.slice.call(tablistEl.querySelectorAll(btnSelector));
      if (!btns.length) return;
      var idx = btns.indexOf(ev.target);
      if (idx === -1) return;
      ev.preventDefault();
      var nextIdx = idx;
      if (ev.key === 'ArrowRight') nextIdx = (idx + 1) % btns.length;
      else if (ev.key === 'ArrowLeft') nextIdx = (idx - 1 + btns.length) % btns.length;
      else if (ev.key === 'Home') nextIdx = 0;
      else if (ev.key === 'End') nextIdx = btns.length - 1;
      var targetBtn = btns[nextIdx];
      targetBtn.focus();
      onSelectBtn(targetBtn, nextIdx);
    }
    tablistEl.addEventListener('keydown', onKeydown);
    return function detachTablistKeyboard() {
      tablistEl.removeEventListener('keydown', onKeydown);
    };
  }

  function renderMetricsStrip(items) {
    /* Enforce 4 (or 2) cells per .lab-metrics grid to avoid orphan border cells at 375px/1440px */
    var html = '<div class="lab-metrics">';
    for (var i = 0; i < items.length; i++) {
      var m = items[i];
      var cls = 'lab-metric' + (m.tone ? ' is-' + m.tone : '');
      html += '<div class="' + cls + '"' + (m.attr ? ' ' + m.attr : '') + '>' +
        '<div class="lab-metric-label">' + esc(m.label) + '</div>' +
        '<div class="lab-metric-val" style="overflow-wrap:anywhere;">' + esc(m.value) + '</div>' +
        (m.sub ? '<div style="font-size:11.5px;color:var(--text-3);margin-top:2px;font-family:var(--font-mono);overflow-wrap:anywhere;">' + esc(m.sub) + '</div>' : '') +
        '</div>';
    }
    html += '</div>';
    return html;
  }

  function renderWarnings(warnings) {
    if (!warnings || !warnings.length) return '';
    var html = '';
    for (var i = 0; i < warnings.length; i++) {
      var w = warnings[i];
      var tone = w.severity === 'error' ? 'callout-danger' : (w.severity === 'info' ? 'callout-info' : 'callout-warn');
      var title = w.severity === 'error' ? '工程约束告警' : (w.severity === 'info' ? '机制提示' : '边界提醒');
      html += '<div class="callout ' + tone + '" data-warning-code="' + esc(w.code || '') + '" style="margin:12px 0 0;">' +
        '<div class="callout-title">' + esc(title) + '</div>' +
        '<p style="margin:0;">' + esc(w.message) + '</p>' +
        '</div>';
    }
    return html;
  }

  function wrapSvg(svgHtml, caption) {
    return '<div class="diagram-scroll" style="border:0;padding:0;border-radius:0;">' +
      svgHtml +
      '</div>' +
      (caption ? '<p class="diagram-caption" style="margin:8px 0 0;">' + esc(caption) + '</p>' : '');
  }

  function renderHeaderLink(labId, chapterId, inHub) {
    if (inHub && chapterId) {
      var meta = typeof guide.getManifestItem === 'function' ? guide.getManifestItem(chapterId) : null;
      var code = meta ? meta.code : chapterId.toUpperCase();
      return '<a class="pill-link" href="#' + esc(chapterId) + '" style="margin:0;padding:3px 9px;font-size:12px;">' +
        '<span class="pill-link-code">' + esc(code) + '</span>返回章节</a>';
    }
    return '<a class="pill-link" href="#labs/' + esc(labId) + '" style="margin:0;padding:3px 9px;font-size:12px;">' +
      '<span class="pill-link-code">HUB</span>在实验室总览中打开</a>';
  }

  function renderDisclaimerBar(note) {
    return '<div style="padding:7px 18px;font-size:12px;color:var(--text-3);background:var(--surface);border-bottom:1px solid var(--border);display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:6px;">' +
      '<span>' + esc(DISCLAIMER) + '</span>' +
      (note ? '<span style="font-family:var(--font-mono);font-size:11.5px;">' + esc(note) + '</span>' : '') +
      '</div>';
  }

  /* ------------------------------------------------------------------------
     LAB 1: calc-1 — Memory, KV Cache & Roofline Estimator
     ------------------------------------------------------------------------ */
  function mountCalc1(container, opts) {
    var uid = nextUid();
    var options = opts || {};
    var inHub = options.chapterId === 'labs';
    var state = {
      mode: (String(options.mode || 'roofline').trim().toLowerCase() === 'kv') ? 'kv' : 'roofline',
      gpu: 'h100_sxm',
      model: 'llama3_70b',
      weightPrecision: 'bf16',
      kvPrecision: 'bf16',
      attentionOverride: 'model',
      numGpus: 2,
      promptLen: 4096,
      seqLen: 131072,
      batchSize: 16
    };

    var presets = [
      { id: 'll70_h100', label: 'Llama-3 70B · 2×H100', patch: { gpu: 'h100_sxm', model: 'llama3_70b', weightPrecision: 'bf16', kvPrecision: 'bf16', attentionOverride: 'model', numGpus: 2, promptLen: 4096, seqLen: 131072, batchSize: 16 } },
      { id: 'dsv3_h200', label: 'DeepSeek-V3 · 8×H200 FP8', patch: { gpu: 'h200_sxm', model: 'deepseek_v3', weightPrecision: 'fp8', kvPrecision: 'fp8', attentionOverride: 'model', numGpus: 8, promptLen: 4096, seqLen: 131072, batchSize: 32 } },
      { id: 'qwen_h200', label: 'Qwen3-Next 80B · 1×H200 FP8', patch: { gpu: 'h200_sxm', model: 'qwen3_next_80b', weightPrecision: 'fp8', kvPrecision: 'bf16', attentionOverride: 'model', numGpus: 1, promptLen: 4096, seqLen: 131072, batchSize: 8 } },
      { id: 'dsv3_gb200', label: 'DeepSeek-V3 · 8×GB200 NVFP4', patch: { gpu: 'gb200_gpu', model: 'deepseek_v3', weightPrecision: 'nvfp4', kvPrecision: 'fp8', attentionOverride: 'model', numGpus: 8, promptLen: 8192, seqLen: 131072, batchSize: 64 } },
      { id: 'hopper_fp4', label: 'Hopper FP4 边界测试', patch: { gpu: 'h100_sxm', model: 'llama3_70b', weightPrecision: 'nvfp4', kvPrecision: 'bf16', attentionOverride: 'model', numGpus: 1, promptLen: 4096, seqLen: 8192, batchSize: 16 } }
    ];

    container.innerHTML =
      '<div class="lab-card" data-lab-widget="calc-1">' +
        '<div class="lab-header">' +
          '<p class="lab-title"><span class="lab-badge">LAB 1</span><span>显存、KV Cache 与屋顶线估算器</span></p>' +
          '<div class="lab-presets">' + renderHeaderLink('calc-1', 'a1', inHub) + '</div>' +
        '</div>' +
        renderDisclaimerBar('Dense TFLOPS 基准 · 128K = 131,072 tokens · GB (10⁹) vs GiB (2³⁰)') +
        '<div class="lab-tabs" role="tablist" aria-label="计算器视图切换" data-role="calc1-tablist">' +
          '<button type="button" role="tab" id="' + uid + '-tab-roofline" data-submode="roofline" aria-selected="' + (state.mode === 'roofline' ? 'true' : 'false') + '" aria-controls="' + uid + '-panel" tabindex="' + (state.mode === 'roofline' ? '0' : '-1') + '">屋顶线与推理延迟 (Roofline)</button>' +
          '<button type="button" role="tab" id="' + uid + '-tab-kv" data-submode="kv" aria-selected="' + (state.mode === 'kv' ? 'true' : 'false') + '" aria-controls="' + uid + '-panel" tabindex="' + (state.mode === 'kv' ? '0' : '-1') + '">KV Cache 与显存账本 (HBM)</button>' +
        '</div>' +
        '<div class="lab-controls">' +
          '<div class="lab-field" style="grid-column:1 / -1;">' +
            '<div class="lab-field-head"><span>典型部署预设</span><span class="lab-value" data-out="gpu-arch"></span></div>' +
            '<div class="lab-presets" data-role="presets">' +
              presets.map(function (pr) {
                return '<button type="button" class="lab-btn" data-preset="' + esc(pr.id) + '">' + esc(pr.label) + '</button>';
              }).join('') +
            '</div>' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-gpu">GPU 硬件 (Dense 基准)</label></div>' +
            '<select id="' + uid + '-gpu" data-control="gpu">' +
              '<option value="h100_sxm">H100 SXM (80GB · 3.35 TB/s)</option>' +
              '<option value="h200_sxm">H200 SXM (141GB · 4.80 TB/s)</option>' +
              '<option value="hgx_b200">HGX/DGX B200 (180GB · 8.0 TB/s)</option>' +
              '<option value="gb200_gpu">GB200 NVL72 单卡 (186GB · 8.0 TB/s)</option>' +
              '<option value="gb300_gpu">GB300 NVL72 单卡 (279GB · 8.0 TB/s)</option>' +
            '</select>' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-model">模型架构</label></div>' +
            '<select id="' + uid + '-model" data-control="model">' +
              '<option value="llama3_70b">Llama-3 70B (Dense · GQA-8)</option>' +
              '<option value="deepseek_v3">DeepSeek-V3 (671B-A37B · MLA)</option>' +
              '<option value="qwen3_next_80b">Qwen3-Next (80B-A3B · Hybrid GDN)</option>' +
              '<option value="kimi_k2">Kimi K2 (1.04T-A32B · MLA)</option>' +
            '</select>' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-wprec">权重精度</label></div>' +
            '<select id="' + uid + '-wprec" data-control="weightPrecision">' +
              '<option value="bf16">BF16 (2.0 B/param)</option>' +
              '<option value="fp8">FP8 E4M3 (1.0 B/param)</option>' +
              '<option value="nvfp4">NVFP4 (0.5625 B/param · Blackwell)</option>' +
              '<option value="mxfp4">MXFP4 (0.53125 B/param · Blackwell)</option>' +
              '<option value="int4">INT4 W4A16 (0.5625 B/param)</option>' +
            '</select>' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-kvprec">KV Cache 精度 / 机制</label></div>' +
            '<div style="display:flex;gap:6px;">' +
              '<select id="' + uid + '-kvprec" data-control="kvPrecision" aria-label="KV 精度" style="flex:1;">' +
                '<option value="bf16">KV BF16</option>' +
                '<option value="fp8">KV FP8</option>' +
              '</select>' +
              '<label for="' + uid + '-attn" class="sr-only">Attention 机制覆盖</label>' +
              '<select id="' + uid + '-attn" data-control="attentionOverride" aria-label="Attention 机制覆盖" style="flex:1.4;">' +
                '<option value="model">模型原生</option>' +
                '<option value="mha">MHA 对照</option>' +
                '<option value="gqa16">GQA-16 对照</option>' +
                '<option value="gqa8">GQA-8 对照</option>' +
                '<option value="mla">MLA (BF16)</option>' +
                '<option value="flashmla_fp8">FlashMLA FP8</option>' +
                '<option value="hybrid_gdn">Hybrid GDN</option>' +
              '</select>' +
            '</div>' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-ngpus">GPU 数量 N_g</label><span class="lab-value" data-out="numGpus">2</span></div>' +
            '<input id="' + uid + '-ngpus" type="range" min="1" max="32" step="1" value="2" data-control="numGpus">' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-prompt">提示词长度 L_p</label></div>' +
            '<select id="' + uid + '-prompt" data-control="promptLen">' +
              '<option value="512">512</option>' +
              '<option value="2048">2K (2,048)</option>' +
              '<option value="4096" selected>4K (4,096)</option>' +
              '<option value="8192">8K (8,192)</option>' +
              '<option value="16384">16K (16,384)</option>' +
              '<option value="32768">32K (32,768)</option>' +
              '<option value="65536">64K (65,536)</option>' +
              '<option value="131072">128K (131,072)</option>' +
            '</select>' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-seq">上下文长度 S</label></div>' +
            '<select id="' + uid + '-seq" data-control="seqLen">' +
              '<option value="2048">2K (2,048)</option>' +
              '<option value="4096">4K (4,096)</option>' +
              '<option value="8192">8K (8,192)</option>' +
              '<option value="16384">16K (16,384)</option>' +
              '<option value="32768">32K (32,768)</option>' +
              '<option value="65536">64K (65,536)</option>' +
              '<option value="131072" selected>128K (131,072)</option>' +
              '<option value="262144">256K (262,144)</option>' +
            '</select>' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-batch">并发批大小 B</label><span class="lab-value" data-out="batchSize">16</span></div>' +
            '<input id="' + uid + '-batch" type="range" min="1" max="256" step="1" value="16" data-control="batchSize">' +
          '</div>' +
        '</div>' +
        '<div id="' + uid + '-panel" role="tabpanel" aria-labelledby="' + uid + '-tab-' + state.mode + '">' +
          '<div data-slot="metrics"></div>' +
          '<div class="lab-viz" data-slot="viz"></div>' +
          '<div style="padding:0 18px 14px;background:var(--surface);" data-slot="table"></div>' +
          '<div class="lab-warnings" data-slot="warnings"></div>' +
        '</div>' +
      '</div>';

    var root = container.querySelector('.lab-card');
    var tablistEl = root.querySelector('[data-role="calc1-tablist"]');
    var panelEl = root.querySelector('#' + uid + '-panel');
    var slotMetrics = root.querySelector('[data-slot="metrics"]');
    var slotViz = root.querySelector('[data-slot="viz"]');
    var slotTable = root.querySelector('[data-slot="table"]');
    var slotWarnings = root.querySelector('[data-slot="warnings"]');

    function syncControlsFromState() {
      root.querySelector('[data-control="gpu"]').value = state.gpu;
      root.querySelector('[data-control="model"]').value = state.model;
      root.querySelector('[data-control="weightPrecision"]').value = state.weightPrecision;
      root.querySelector('[data-control="kvPrecision"]').value = state.kvPrecision;
      root.querySelector('[data-control="attentionOverride"]').value = state.attentionOverride;
      root.querySelector('[data-control="numGpus"]').value = String(state.numGpus);
      root.querySelector('[data-control="promptLen"]').value = String(state.promptLen);
      root.querySelector('[data-control="seqLen"]').value = String(state.seqLen);
      root.querySelector('[data-control="batchSize"]').value = String(state.batchSize);
      root.querySelector('[data-out="numGpus"]').textContent = String(state.numGpus);
      root.querySelector('[data-out="batchSize"]').textContent = String(state.batchSize);
      var tabs = root.querySelectorAll('[data-submode]');
      for (var i = 0; i < tabs.length; i++) {
        var isSel = tabs[i].getAttribute('data-submode') === state.mode;
        tabs[i].setAttribute('aria-selected', isSel ? 'true' : 'false');
        tabs[i].setAttribute('tabindex', isSel ? '0' : '-1');
      }
      if (panelEl) {
        panelEl.setAttribute('aria-labelledby', uid + '-tab-' + state.mode);
      }
    }

    function buildRooflineSvg(res) {
      var W = 680;
      var H = 310;
      var padL = 72;
      var padR = 26;
      var padT = 28;
      var padB = 52;
      var plotW = W - padL - padR;
      var plotH = H - padT - padB;
      var minAi = 0.5;
      var maxAi = 8192;
      var minTf = 2;
      var maxTf = Math.max(20000, res.hardware.peakDenseTflopsPerGpu * 1.6);

      function xOf(ai) {
        var c = Math.max(minAi, Math.min(maxAi, ai));
        return padL + (Math.log(c / minAi) / Math.log(maxAi / minAi)) * plotW;
      }
      function yOf(tf) {
        var c = Math.max(minTf, Math.min(maxTf, tf));
        return padT + plotH - (Math.log(c / minTf) / Math.log(maxTf / minTf)) * plotH;
      }

      var ridgeX = xOf(res.hardware.ridgePoint);
      var peakY = yOf(res.hardware.peakDenseTflopsPerGpu);
      var effPeakY = yOf(res.hardware.peakDenseTflopsPerGpu * res.inputs.computeUtil);

      var peakPts = [];
      var effPts = [];
      for (var i = 0; i < res.rooflineCurve.length; i++) {
        var pt = res.rooflineCurve[i];
        peakPts.push(xOf(pt.ai).toFixed(1) + ',' + yOf(pt.peakTflops).toFixed(1));
        effPts.push(xOf(pt.ai).toFixed(1) + ',' + yOf(pt.effectiveTflops).toFixed(1));
      }
      /* Ensure exact knee point appears on roofline polyline */
      var kneePeak = xOf(res.hardware.ridgePoint).toFixed(1) + ',' + peakY.toFixed(1);
      var leftPeak = xOf(minAi).toFixed(1) + ',' + yOf(minAi * res.hardware.hbmBwTBps).toFixed(1);
      var rightPeak = xOf(maxAi).toFixed(1) + ',' + peakY.toFixed(1);

      var preX = xOf(res.prefill.arithmeticIntensity);
      var preY = yOf(res.prefill.achievedPerGpuTflops);
      var decX = xOf(res.decode.arithmeticIntensity);
      var decY = yOf(res.decode.achievedPerGpuTflops);

      var xTicks = [1, 4, 16, 64, 256, 1024, 4096];
      var yTicks = [10, 100, 1000, 10000];
      var grid = '';
      for (var xi = 0; xi < xTicks.length; xi++) {
        var gx = xOf(xTicks[xi]);
        grid += '<line x1="' + gx.toFixed(1) + '" y1="' + padT + '" x2="' + gx.toFixed(1) + '" y2="' + (padT + plotH) + '" stroke="var(--border)" stroke-width="1"/>' +
          '<text x="' + gx.toFixed(1) + '" y="' + (padT + plotH + 18) + '" text-anchor="middle" font-size="12.5" fill="var(--diag-ink-muted)">' + xTicks[xi] + '</text>';
      }
      for (var yi = 0; yi < yTicks.length; yi++) {
        if (yTicks[yi] <= maxTf) {
          var gy = yOf(yTicks[yi]);
          grid += '<line x1="' + padL + '" y1="' + gy.toFixed(1) + '" x2="' + (padL + plotW) + '" y2="' + gy.toFixed(1) + '" stroke="var(--border)" stroke-width="1"/>' +
            '<text x="' + (padL - 8) + '" y="' + (gy + 4).toFixed(1) + '" text-anchor="end" font-size="12.5" fill="var(--diag-ink-muted)">' + yTicks[yi] + '</text>';
        }
      }

      function estTextW(str) {
        var w = 0;
        for (var k = 0; k < str.length; k++) {
          w += str.charCodeAt(k) > 127 ? 13.0 : 7.2;
        }
        return w + 4;
      }
      function makeTextBox(x, y, anchor, str) {
        var w = estTextW(str);
        var x1 = anchor === 'end' ? (x - w) : (anchor === 'middle' ? (x - w / 2) : x);
        return { x1: x1, y1: y - 12.5, x2: x1 + w, y2: y + 3.5 };
      }
      function rectOverlapArea(a, b, pad) {
        var p = pad || 0;
        var ox = Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1) + p;
        var oy = Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1) + p;
        return (ox > 0 && oy > 0) ? (ox * oy) : 0;
      }
      function outOfPlotPenalty(b) {
        var minX = padL + 3;
        var maxX = padL + plotW - 3;
        var minY = padT + 2;
        var maxY = padT + plotH - 2;
        var pen = 0;
        if (b.x1 < minX) pen += (minX - b.x1);
        if (b.x2 > maxX) pen += (b.x2 - maxX);
        if (b.y1 < minY) pen += (minY - b.y1);
        if (b.y2 > maxY) pen += (b.y2 - maxY);
        return pen > 0 ? (100000 + pen * 100) : 0;
      }

      var ridgeStr = '拐点 ' + fmtNum(res.hardware.ridgePoint, 1) + ' FLOPs/B';
      var ridgeFlip = ridgeX > (padL + plotW - 190);
      var ridgeLabelX = ridgeFlip ? (ridgeX - 8) : (ridgeX + 6);
      var ridgeAnchor = ridgeFlip ? 'end' : 'start';
      var ridgeBox = makeTextBox(ridgeLabelX, padT + 15, ridgeAnchor, ridgeStr);
      if (ridgeBox.x1 < padL + 3) {
        ridgeLabelX = padL + 4;
        ridgeAnchor = 'start';
        ridgeBox = makeTextBox(ridgeLabelX, padT + 15, ridgeAnchor, ridgeStr);
      } else if (ridgeBox.x2 > padL + plotW - 3) {
        ridgeLabelX = padL + plotW - 4;
        ridgeAnchor = 'end';
        ridgeBox = makeTextBox(ridgeLabelX, padT + 15, ridgeAnchor, ridgeStr);
      }

      var memBoundStr = 'Memory-Bound (显存带宽受限)';
      var compBoundStr = 'Compute-Bound (算力受限)';
      var compBoundBox = makeTextBox(padL + plotW - 10, padT + plotH - 12, 'end', compBoundStr);
      var decMarkerBox = { x1: decX - 8.5, y1: decY - 8.5, x2: decX + 8.5, y2: decY + 8.5 };
      var preMarkerBox = { x1: preX - 8.5, y1: preY - 8.5, x2: preX + 8.5, y2: preY + 8.5 };
      var ridgeMarkerBox = { x1: ridgeX - 6, y1: peakY - 6, x2: ridgeX + 6, y2: peakY + 6 };

      var memBottomBox = makeTextBox(padL + 10, padT + plotH - 12, 'start', memBoundStr);
      var memTopBox = makeTextBox(padL + 10, padT + 18, 'start', memBoundStr);
      var memTopClear = rectOverlapArea(memTopBox, ridgeBox, 6) === 0 &&
        rectOverlapArea(memTopBox, decMarkerBox, 8) === 0 &&
        rectOverlapArea(memTopBox, preMarkerBox, 8) === 0;
      var memBoundY = memTopClear ? (padT + 18) : (padT + plotH - 12);
      var memBoundBox = memTopClear ? memTopBox : memBottomBox;

      function rooflineYAtX(xPos, isEff) {
        var frac = (xPos - padL) / plotW;
        var ai = minAi * Math.pow(maxAi / minAi, Math.max(0, Math.min(1, frac)));
        var tf = isEff
          ? Math.min(ai * res.hardware.hbmBwTBps * res.inputs.memUtil, res.hardware.peakDenseTflopsPerGpu * res.inputs.computeUtil)
          : Math.min(ai * res.hardware.hbmBwTBps, res.hardware.peakDenseTflopsPerGpu);
        return yOf(tf);
      }
      function boxCrossesLinePenalty(box) {
        var xs = [box.x1, (box.x1 + box.x2) / 2, box.x2];
        var pen = 0;
        for (var xi2 = 0; xi2 < xs.length; xi2++) {
          var pyPeak = rooflineYAtX(xs[xi2], false);
          if (pyPeak >= box.y1 - 3 && pyPeak <= box.y2 + 3) pen += 1800;
          var pyEff = rooflineYAtX(xs[xi2], true);
          if (pyEff >= box.y1 - 2 && pyEff <= box.y2 + 2) pen += 900;
        }
        return pen;
      }

      var decLabelStr = 'Decode (' + fmtNum(res.decode.arithmeticIntensity, 1) + ')';
      var preLabelStr = 'Prefill (' + fmtNum(res.prefill.arithmeticIntensity, 0) + ')';
      var decEstW = estTextW(decLabelStr);
      var preEstW = estTextW(preLabelStr);

      function buildPointCandidates(px, py, str, estW, preferRight) {
        var clampMidX = Math.max(padL + 4 + estW / 2, Math.min(padL + plotW - 4 - estW / 2, px));
        var raw = preferRight ? [
          { x: px + 11, y: py - 11, anchor: 'start', rank: 0 },
          { x: px - 11, y: py - 11, anchor: 'end', rank: 1 },
          { x: px + 11, y: py + 22, anchor: 'start', rank: 2 },
          { x: px - 11, y: py + 22, anchor: 'end', rank: 3 },
          { x: px + 12, y: py + 4, anchor: 'start', rank: 4 },
          { x: px - 12, y: py + 4, anchor: 'end', rank: 5 },
          { x: px, y: py - 14, anchor: 'middle', rank: 6 },
          { x: px, y: py + 24, anchor: 'middle', rank: 7 },
          { x: px + 11, y: py + 44, anchor: 'start', rank: 8 },
          { x: px - 11, y: py + 44, anchor: 'end', rank: 9 },
          { x: px + 11, y: py - 33, anchor: 'start', rank: 10 },
          { x: px - 11, y: py - 33, anchor: 'end', rank: 11 },
          { x: clampMidX, y: py + 24, anchor: 'middle', rank: 12 },
          { x: clampMidX, y: py - 14, anchor: 'middle', rank: 13 },
          { x: clampMidX, y: py + 44, anchor: 'middle', rank: 14 },
          { x: clampMidX, y: py - 33, anchor: 'middle', rank: 15 }
        ] : [
          { x: px - 11, y: py - 11, anchor: 'end', rank: 0 },
          { x: px + 11, y: py - 11, anchor: 'start', rank: 1 },
          { x: px - 11, y: py + 22, anchor: 'end', rank: 2 },
          { x: px + 11, y: py + 22, anchor: 'start', rank: 3 },
          { x: px - 12, y: py + 4, anchor: 'end', rank: 4 },
          { x: px + 12, y: py + 4, anchor: 'start', rank: 5 },
          { x: px, y: py - 14, anchor: 'middle', rank: 6 },
          { x: px, y: py + 24, anchor: 'middle', rank: 7 },
          { x: px - 11, y: py + 44, anchor: 'end', rank: 8 },
          { x: px + 11, y: py + 44, anchor: 'start', rank: 9 },
          { x: px - 11, y: py - 33, anchor: 'end', rank: 10 },
          { x: px + 11, y: py - 33, anchor: 'start', rank: 11 },
          { x: clampMidX, y: py - 14, anchor: 'middle', rank: 12 },
          { x: clampMidX, y: py + 24, anchor: 'middle', rank: 13 },
          { x: clampMidX, y: py + 44, anchor: 'middle', rank: 14 },
          { x: clampMidX, y: py - 33, anchor: 'middle', rank: 15 }
        ];
        var out = [];
        for (var c = 0; c < raw.length; c++) {
          var cand = raw[c];
          var box = makeTextBox(cand.x, cand.y, cand.anchor, str);
          var staticPen = outOfPlotPenalty(box) + boxCrossesLinePenalty(box);
          var mDec = rectOverlapArea(box, decMarkerBox, 1);
          var mPre = rectOverlapArea(box, preMarkerBox, 1);
          var mRid = rectOverlapArea(box, ridgeMarkerBox, 1);
          if (mDec > 0) staticPen += 60000 + mDec * 20;
          if (mPre > 0) staticPen += 60000 + mPre * 20;
          if (mRid > 0) staticPen += 12000 + mRid * 10;
          var tRid = rectOverlapArea(box, ridgeBox, 5);
          var tMem = rectOverlapArea(box, memBoundBox, 5);
          var tComp = rectOverlapArea(box, compBoundBox, 5);
          if (tRid > 0) staticPen += 25000 + tRid * 15;
          if (tMem > 0) staticPen += 25000 + tMem * 15;
          if (tComp > 0) staticPen += 25000 + tComp * 15;
          out.push({ x: cand.x, y: cand.y, anchor: cand.anchor, rank: cand.rank, box: box, basePen: staticPen });
        }
        return out;
      }

      var decCands = buildPointCandidates(decX, decY, decLabelStr, decEstW, decX <= (padL + plotW - 140));
      var preCands = buildPointCandidates(preX, preY, preLabelStr, preEstW, preX < (padL + 140));
      var bestDec = decCands[0];
      var bestPre = preCands[0];
      var bestScore = Infinity;
      for (var di = 0; di < decCands.length; di++) {
        for (var pi = 0; pi < preCands.length; pi++) {
          var pairOv = rectOverlapArea(decCands[di].box, preCands[pi].box, 5);
          var score = decCands[di].basePen + preCands[pi].basePen +
            (pairOv > 0 ? (30000 + pairOv * 20) : 0) +
            decCands[di].rank * 12 + preCands[pi].rank * 10;
          if (score < bestScore) {
            bestScore = score;
            bestDec = decCands[di];
            bestPre = preCands[pi];
          }
        }
      }
      var decLabelX = bestDec.x;
      var decLabelY = bestDec.y;
      var decAnchor = bestDec.anchor;
      var preLabelX = bestPre.x;
      var preLabelY = bestPre.y;
      var preAnchor = bestPre.anchor;

      var svg = '<svg class="tech-diagram" viewBox="0 0 ' + W + ' ' + H + '" style="min-width:620px;" role="img" aria-label="GPU 屋顶线对数坐标图：显示带宽受限区、算力受限区与 Prefill/Decode 实时落点">' +
        '<rect x="0" y="0" width="' + W + '" height="' + H + '" fill="var(--diag-bg)"/>' +
        '<rect x="' + padL + '" y="' + padT + '" width="' + Math.max(0, ridgeX - padL).toFixed(1) + '" height="' + plotH + '" fill="var(--diag-coral)" opacity="0.28"/>' +
        '<rect x="' + ridgeX.toFixed(1) + '" y="' + padT + '" width="' + Math.max(0, padL + plotW - ridgeX).toFixed(1) + '" height="' + plotH + '" fill="var(--diag-blue)" opacity="0.24"/>' +
        grid +
        '<line x1="' + padL + '" y1="' + (padT + plotH) + '" x2="' + (padL + plotW) + '" y2="' + (padT + plotH) + '" stroke="var(--diag-line)" stroke-width="1.5"/>' +
        '<line x1="' + padL + '" y1="' + padT + '" x2="' + padL + '" y2="' + (padT + plotH) + '" stroke="var(--diag-line)" stroke-width="1.5"/>' +
        '<line x1="' + ridgeX.toFixed(1) + '" y1="' + padT + '" x2="' + ridgeX.toFixed(1) + '" y2="' + (padT + plotH) + '" stroke="var(--diag-amber-stroke)" stroke-width="1.5" stroke-dasharray="5,4"/>' +
        '<polyline fill="none" stroke="var(--diag-blue-stroke)" stroke-width="2.5" points="' + leftPeak + ' ' + kneePeak + ' ' + rightPeak + '"/>' +
        '<polyline fill="none" stroke="var(--diag-line)" stroke-width="1.5" stroke-dasharray="4,4" points="' + effPts.join(' ') + '"/>' +
        '<circle cx="' + ridgeX.toFixed(1) + '" cy="' + peakY.toFixed(1) + '" r="4.5" fill="var(--diag-amber-stroke)"/>' +
        '<text x="' + ridgeLabelX.toFixed(1) + '" y="' + (padT + 18) + '" text-anchor="' + ridgeAnchor + '" font-size="12.5" font-weight="600" fill="var(--warn)">' + ridgeStr + '</text>' +
        '<text x="' + (padL + 10) + '" y="' + memBoundY + '" font-size="12.5" font-weight="600" fill="var(--track-agent)">' + memBoundStr + '</text>' +
        '<text x="' + (padL + plotW - 10) + '" y="' + (padT + plotH - 12) + '" text-anchor="end" font-size="12.5" font-weight="600" fill="var(--accent-ink)">' + compBoundStr + '</text>' +
        /* Decode marker (diamond) */
        '<polygon points="' + decX.toFixed(1) + ',' + (decY - 7).toFixed(1) + ' ' + (decX + 7).toFixed(1) + ',' + decY.toFixed(1) + ' ' + decX.toFixed(1) + ',' + (decY + 7).toFixed(1) + ' ' + (decX - 7).toFixed(1) + ',' + decY.toFixed(1) + '" fill="var(--diag-coral-stroke)" stroke="var(--diag-bg)" stroke-width="1.5"/>' +
        '<text x="' + decLabelX.toFixed(1) + '" y="' + decLabelY.toFixed(1) + '" text-anchor="' + decAnchor + '" font-size="12.5" font-weight="700" fill="var(--danger)">' + decLabelStr + '</text>' +
        /* Prefill marker (circle) */
        '<circle cx="' + preX.toFixed(1) + '" cy="' + preY.toFixed(1) + '" r="6.5" fill="var(--diag-green-stroke)" stroke="var(--diag-bg)" stroke-width="1.5"/>' +
        '<text x="' + preLabelX.toFixed(1) + '" y="' + preLabelY.toFixed(1) + '" text-anchor="' + preAnchor + '" font-size="12.5" font-weight="700" fill="var(--ok)">' + preLabelStr + '</text>' +
        '<text x="' + (padL + plotW / 2).toFixed(1) + '" y="' + (H - 10) + '" text-anchor="middle" font-size="13" fill="var(--diag-ink)">算术强度 Arithmetic Intensity (FLOPs / Byte, 对数刻度)</text>' +
        '<text x="18" y="' + (padT + plotH / 2).toFixed(1) + '" text-anchor="middle" font-size="13" fill="var(--diag-ink)" transform="rotate(-90 18 ' + (padT + plotH / 2).toFixed(1) + ')">单卡算力 (TFLOPS)</text>' +
        '</svg>';
      return wrapSvg(svg, res.hardware.name + ' Dense 峰值 ' + fmtNum(res.hardware.peakDenseTflopsPerGpu, 1) + ' TFLOPS（' + res.inputs.effectiveComputePrec.toUpperCase() + '）/ ' + fmtNum(res.hardware.hbmBwTBps, 2) + ' TB/s；虚线为实测有效效率（η_c=60%, η_m=75%）。');
    }

    function buildKvMemorySvg(res) {
      var W = 680;
      var H = 266;
      var barX = 16;
      var barY = 44;
      var barW = 648;
      var barH = 34;
      var scaleMax = Math.max(res.memory.totalHbmGB, res.memory.totalRequiredGB, 1);
      var wPct = Math.min(1, res.memory.weightsGB / scaleMax);
      var kvPct = Math.min(1 - wPct, res.memory.activeKvGB / scaleMax);
      var hdPct = Math.min(1 - wPct - kvPct, res.memory.headroomGB / scaleMax);
      var capX = barX + (res.memory.totalHbmGB / scaleMax) * barW;

      /* Horizontal KV/tok bars from kvComparison (log scale so 56.9x is visible; right-aligned labels never clip) */
      var rows = res.kv.comparison;
      var maxB = rows.length ? rows[0].bytesPerToken : 1;
      var barRowsSvg = '';
      for (var i = 0; i < rows.length; i++) {
        var r = rows[i];
        var ry = 138 + i * 24;
        var norm = r.bytesPerToken > 0 ? (Math.log(r.bytesPerToken + 1) / Math.log(maxB + 1)) : 0;
        var rw = Math.max(12, norm * 190);
        var fill = r.isActive ? 'var(--diag-green-stroke)' : 'var(--diag-blue-stroke)';
        barRowsSvg +=
          '<text x="16" y="' + (ry + 13) + '" font-size="12.5" font-weight="' + (r.isActive ? '700' : '500') + '" fill="var(--diag-ink)">' + esc(r.label) + '</text>' +
          '<rect x="176" y="' + ry + '" width="' + rw.toFixed(1) + '" height="16" rx="3" fill="' + fill + '" opacity="' + (r.isActive ? '0.92' : '0.58') + '"/>' +
          '<text x="664" y="' + (ry + 13) + '" text-anchor="end" font-size="12.5" font-family="var(--font-mono)" fill="var(--diag-ink)">' + fmtInt(r.bytesPerToken) + ' B/tok (' + fmtNum(r.at128KGB, 2) + ' GB @128K)</text>';
      }
      var dynamicH = Math.max(H, 138 + rows.length * 24 + 18);

      var svg = '<svg class="tech-diagram" viewBox="0 0 ' + W + ' ' + dynamicH + '" style="min-width:620px;" role="img" aria-label="集群 HBM 显存堆叠条与不同 Attention 机制单 Token KV 对比图">' +
        '<rect x="0" y="0" width="' + W + '" height="' + dynamicH + '" fill="var(--diag-bg)"/>' +
        '<text x="16" y="28" font-size="13" font-weight="700" fill="var(--diag-ink)">集群 HBM 显存分配（' + res.inputs.numGpus + '× ' + esc(res.hardware.name) + ' = ' + fmtNum(res.memory.totalHbmGB, 1) + ' GB / ' + fmtNum(res.memory.totalHbmGiB, 1) + ' GiB）</text>' +
        '<rect x="' + barX + '" y="' + barY + '" width="' + barW + '" height="' + barH + '" rx="4" fill="var(--diag-slate)" stroke="var(--border)"/>' +
        '<rect x="' + barX + '" y="' + barY + '" width="' + (wPct * barW).toFixed(1) + '" height="' + barH + '" rx="4" fill="var(--diag-blue-stroke)"/>' +
        '<rect x="' + (barX + wPct * barW).toFixed(1) + '" y="' + barY + '" width="' + (kvPct * barW).toFixed(1) + '" height="' + barH + '" fill="var(--diag-green-stroke)"/>' +
        '<rect x="' + (barX + (wPct + kvPct) * barW).toFixed(1) + '" y="' + barY + '" width="' + (hdPct * barW).toFixed(1) + '" height="' + barH + '" fill="var(--diag-amber-stroke)" opacity="0.7"/>' +
        '<line x1="' + capX.toFixed(1) + '" y1="' + (barY - 6) + '" x2="' + capX.toFixed(1) + '" y2="' + (barY + barH + 6) + '" stroke="var(--danger)" stroke-width="2" stroke-dasharray="4,3"/>' +
        '<text x="16" y="105" font-size="12.5" fill="var(--diag-ink-muted)">■ 权重 ' + fmtNum(res.memory.weightsGB, 1) + ' GB  ■ 活跃 KV (B=' + res.inputs.batchSize + ') ' + fmtNum(res.memory.activeKvGB, 1) + ' GB  ■ 10% 余量 ' + fmtNum(res.memory.headroomGB, 1) + ' GB | 虚线=总 HBM</text>' +
        '<text x="16" y="128" font-size="13" font-weight="700" fill="var(--diag-ink)">同模型不同 Attention 机制 KV 开销对比（对数长度条，128K = 131,072 tokens）</text>' +
        barRowsSvg +
        '</svg>';
      return wrapSvg(svg, res.kv.stateBytesPerSeq > 0 ? ('Hybrid GDN 额外占用常量状态 O(1) = ' + fmtNum(res.kv.stateMiBPerSeq, 2) + ' MiB/序列（与上下文长度无关）。') : '所有 KV 字节均按精确整数公式核算；当前选中机制以绿色高亮。');
    }

    function update() {
      syncControlsFromState();
      var res = CE.calcRooflineAndMemory({
        gpu: state.gpu,
        model: state.model,
        weightPrecision: state.weightPrecision,
        kvPrecision: state.kvPrecision,
        attentionOverride: state.attentionOverride,
        numGpus: state.numGpus,
        promptLen: state.promptLen,
        seqLen: state.seqLen,
        batchSize: state.batchSize
      });

      root.querySelector('[data-out="gpu-arch"]').textContent = res.hardware.arch + ' · ' + fmtNum(res.hardware.hbmBwTBps, 2) + ' TB/s';

      var metrics;
      if (state.mode === 'roofline') {
        metrics = [
          {
            label: '硬件屋顶线拐点 I_ridge',
            value: fmtNum(res.hardware.ridgePoint, 1) + ' FLOPs/B',
            sub: 'Dense ' + fmtNum(res.hardware.peakDenseTflopsPerGpu, 1) + ' TF (2:4 稀疏 ' + (res.hardware.peakSparseTflopsPerGpu ? fmtInt(res.hardware.peakSparseTflopsPerGpu) : '—') + ')',
            tone: 'info',
            attr: 'data-metric="ridge"'
          },
          {
            label: 'Prefill 首字延迟 TTFT',
            value: fmtMs(res.prefill.ttftMs),
            sub: (res.prefill.regime === 'compute_bound' ? 'Compute-Bound' : 'Memory-Bound') + ' · AI=' + fmtNum(res.prefill.arithmeticIntensity, 0),
            tone: res.prefill.regime === 'compute_bound' ? 'ok' : 'warn',
            attr: 'data-metric="ttft"'
          },
          {
            label: 'Decode 单步延迟 TPOT',
            value: fmtMs(res.decode.tpotMs),
            sub: (res.decode.regime === 'memory_bound' ? 'Memory-Bound' : 'Compute-Bound') + ' · AI=' + fmtNum(res.decode.arithmeticIntensity, 1),
            tone: res.decode.tpotMs <= 50 ? 'ok' : 'warn',
            attr: 'data-metric="tpot"'
          },
          {
            label: '系统吞吐 / 单用户速率',
            value: fmtInt(res.decode.systemThroughputTps) + ' tok/s',
            sub: '单用户 ' + fmtNum(res.decode.perUserTps, 1) + ' tok/s' + (res.model.isMoE ? (' · E_uniq=' + fmtNum(res.model.expectedUniqueExperts, 1)) : ''),
            tone: 'info',
            attr: 'data-metric="throughput"'
          }
        ];
      } else {
        metrics = [
          {
            label: '模型权重占用 (GB / GiB)',
            value: fmtNum(res.memory.weightsGB, 2) + ' GB',
            sub: fmtNum(res.memory.weightsGiB, 2) + ' GiB (' + res.model.weightBytesPerParam + ' B/param)',
            tone: res.memory.weightsExceedHbm ? 'danger' : 'info',
            attr: 'data-metric="weights"'
          },
          {
            label: '单 Token KV 开销',
            value: fmtInt(res.kv.bytesPerToken) + ' B/tok',
            sub: fmtNum(res.kv.kibPerToken, 1) + ' KiB/tok' + (res.kv.stateBytesPerSeq > 0 ? (' + ' + fmtNum(res.kv.stateMiBPerSeq, 1) + ' MiB 状态') : ''),
            tone: 'ok',
            attr: 'data-metric="kv-per-tok"'
          },
          {
            label: '128K (131,072) 单序列 KV',
            value: fmtNum(res.kv.at128KGB, 2) + ' GB',
            sub: fmtNum(res.kv.at128KGiB, 2) + ' GiB · 压缩 ' + fmtNum(res.kv.compressionVsMha, 2) + '× vs MHA',
            tone: 'info',
            attr: 'data-metric="kv-128k"'
          },
          {
            label: '安全最大并发 B_max',
            value: fmtInt(res.memory.maxBatchSize) + ' req',
            sub: res.memory.availableKvGB >= 0 ? ('可用 KV ' + fmtNum(res.memory.availableKvGB, 1) + ' GB @ S=' + fmtTokensShort(state.seqLen)) : '权重已超可用显存 (OOM)',
            tone: res.memory.maxBatchSize === 0 ? 'danger' : (res.memory.batchExceedsCapacity ? 'warn' : 'ok'),
            attr: 'data-metric="bmax"'
          }
        ];
      }

      slotMetrics.innerHTML = renderMetricsStrip(metrics);
      slotViz.innerHTML = state.mode === 'roofline' ? buildRooflineSvg(res) : buildKvMemorySvg(res);

      var rowsHtml = res.kv.comparison.map(function (r) {
        return '<tr' + (r.isActive ? ' style="background:var(--accent-soft);font-weight:600;"' : '') + '>' +
          '<td>' + esc(r.label) + (r.isActive ? ' ★' : '') + '</td>' +
          '<td class="num">' + fmtInt(r.bytesPerLayer) + ' B</td>' +
          '<td class="num">' + fmtInt(r.bytesPerToken) + ' B</td>' +
          '<td class="num">' + fmtNum(r.at128KGB, 2) + ' GB (' + fmtNum(r.at128KGiB, 2) + ' GiB)</td>' +
          '<td class="num">' + fmtNum(r.compressionVsMha, 2) + '× (-' + fmtNum(r.reductionPctVsMha, 2) + '%)</td>' +
          '</tr>';
      }).join('');

      slotTable.innerHTML =
        '<div class="data-table-wrap" style="margin:12px 0 6px;">' +
          '<table class="data-table">' +
            '<thead><tr><th>Attention 机制</th><th class="num">单层/Token</th><th class="num">全层/Token</th><th class="num">128K (131,072) 单序列</th><th class="num">较 MHA 压缩</th></tr></thead>' +
            '<tbody>' + rowsHtml + '</tbody>' +
          '</table>' +
        '</div>' +
        '<p class="table-note">' + esc(res.hardware.denseVsSparseNote) + ' · ' + esc(res.hardware.hbmBwNote) + '</p>';

      slotWarnings.innerHTML = renderWarnings(res.warnings);
    }

    function onEvent(ev) {
      var target = ev.target;
      if (!target) return;
      if (target.hasAttribute('data-submode')) {
        state.mode = target.getAttribute('data-submode');
        update();
        return;
      }
      if (target.hasAttribute('data-preset')) {
        var pid = target.getAttribute('data-preset');
        for (var i = 0; i < presets.length; i++) {
          if (presets[i].id === pid) {
            var p = presets[i].patch;
            for (var k in p) {
              if (Object.prototype.hasOwnProperty.call(p, k)) state[k] = p[k];
            }
            break;
          }
        }
        update();
        return;
      }
      if (ev.type === 'click') return;
      var ctrl = target.getAttribute('data-control');
      if (!ctrl) return;
      if (ctrl === 'numGpus' || ctrl === 'promptLen' || ctrl === 'seqLen' || ctrl === 'batchSize') {
        state[ctrl] = Number(target.value);
      } else {
        state[ctrl] = target.value;
      }
      update();
    }

    var detachTabKb = attachTablistKeyboard(tablistEl, '[data-submode]', function (btn) {
      state.mode = btn.getAttribute('data-submode');
      update();
    });
    root.addEventListener('click', onEvent);
    root.addEventListener('input', onEvent);
    root.addEventListener('change', onEvent);
    update();

    var cleaned = false;
    return function cleanupCalc1() {
      if (cleaned) return;
      cleaned = true;
      detachTabKb();
      root.removeEventListener('click', onEvent);
      root.removeEventListener('input', onEvent);
      root.removeEventListener('change', onEvent);
    };
  }

  /* ------------------------------------------------------------------------
     LAB 2: calc-2 — 5D Distributed Parallelism Topology, Memory & Comm
     ------------------------------------------------------------------------ */
  function mountCalc2(container, opts) {
    var uid = nextUid();
    var options = opts || {};
    var inHub = options.chapterId === 'labs';
    var state = {
      model: 'llama3_70b',
      gpu: 'h100_sxm',
      worldSize: 64,
      tp: 8,
      pp: 8,
      cp: 1,
      ep: 1,
      microbatches: 32,
      zeroStage: 1,
      optimizer: 'adamw',
      ppSchedule: '1f1b',
      cpMode: 'ring'
    };

    var presets = [
      { id: 'll70_1f1b', label: 'Llama-3 70B · 1F1B (PP=8, M=32)', patch: { model: 'llama3_70b', gpu: 'h100_sxm', worldSize: 64, tp: 8, pp: 8, cp: 1, ep: 1, microbatches: 32, zeroStage: 1, optimizer: 'adamw', ppSchedule: '1f1b', cpMode: 'ring' } },
      { id: 'dsv3_dual', label: 'DeepSeek-V3 · DualPipe + EP64', patch: { model: 'deepseek_v3', gpu: 'h200_sxm', worldSize: 512, tp: 1, pp: 8, cp: 1, ep: 64, microbatches: 32, zeroStage: 1, optimizer: 'adamw', ppSchedule: 'dualpipe', cpMode: 'ring' } },
      { id: 'gb200_dpv', label: 'Llama-3 70B · GB200 DualPipeV + Muon', patch: { model: 'llama3_70b', gpu: 'gb200_gpu', worldSize: 64, tp: 8, pp: 8, cp: 1, ep: 1, microbatches: 32, zeroStage: 3, optimizer: 'muon', ppSchedule: 'dualpipev', cpMode: 'ring' } },
      { id: 'ulysses_trap', label: 'Ulysses 越界警告 (CP=16 > n_kv=8)', patch: { model: 'llama3_70b', gpu: 'h100_sxm', worldSize: 128, tp: 4, pp: 2, cp: 16, ep: 1, microbatches: 16, zeroStage: 3, optimizer: 'adamw', ppSchedule: 'zb1p', cpMode: 'ulysses' } }
    ];

    container.innerHTML =
      '<div class="lab-card" data-lab-widget="calc-2">' +
        '<div class="lab-header">' +
          '<p class="lab-title"><span class="lab-badge">LAB 2</span><span>5D 分布式并行拓扑、显存与通信计算器</span></p>' +
          '<div class="lab-presets">' + renderHeaderLink('calc-2', 'b2', inHub) + '</div>' +
        '</div>' +
        renderDisclaimerBar('ZeRO/FSDP2 · AdamW (16Ψ) vs Muon (12Ψ) · 5 种 PP 气泡公式精确对比') +
        '<div class="lab-controls">' +
          '<div class="lab-field" style="grid-column:1 / -1;">' +
            '<div class="lab-field-head"><span>典型训练拓扑预设</span><span class="lab-value" data-out="nvlink-info"></span></div>' +
            '<div class="lab-presets">' +
              presets.map(function (pr) {
                return '<button type="button" class="lab-btn" data-preset="' + esc(pr.id) + '">' + esc(pr.label) + '</button>';
              }).join('') +
            '</div>' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-model">训练模型</label></div>' +
            '<select id="' + uid + '-model" data-control="model">' +
              '<option value="llama3_70b">Llama-3 70B (Dense · n_kv=8)</option>' +
              '<option value="deepseek_v3">DeepSeek-V3 (671B MoE)</option>' +
              '<option value="kimi_k2">Kimi K2 (1.04T MoE)</option>' +
            '</select>' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-gpu">集群 GPU 规格</label></div>' +
            '<select id="' + uid + '-gpu" data-control="gpu">' +
              '<option value="h100_sxm">H100 SXM (80GB · NVLink 8)</option>' +
              '<option value="h200_sxm">H200 SXM (141GB · NVLink 8)</option>' +
              '<option value="hgx_b200">HGX B200 (180GB · NVLink 8)</option>' +
              '<option value="gb200_gpu">GB200 NVL72 (186GB · NVLink 72)</option>' +
              '<option value="gb300_gpu">GB300 NVL72 (279GB · NVLink 72)</option>' +
            '</select>' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-w">总卡数 W</label></div>' +
            '<select id="' + uid + '-w" data-control="worldSize">' +
              '<option value="8">8</option><option value="16">16</option><option value="32">32</option>' +
              '<option value="64" selected>64</option><option value="128">128</option><option value="256">256</option>' +
              '<option value="512">512</option><option value="1024">1024</option>' +
            '</select>' +
          '</div>' +
          '<div class="lab-field lab-field-span2">' +
            '<div class="lab-field-head"><label for="' + uid + '-tp">TP / PP / CP / EP</label></div>' +
            '<div style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px;">' +
              '<select id="' + uid + '-tp" class="lab-select-compact" data-control="tp" aria-label="TP"><option value="1">TP1</option><option value="2">TP2</option><option value="4">TP4</option><option value="8" selected>TP8</option><option value="16">TP16</option></select>' +
              '<label for="' + uid + '-pp" class="sr-only">流水线并行度 PP</label>' +
              '<select id="' + uid + '-pp" class="lab-select-compact" data-control="pp" aria-label="PP"><option value="1">PP1</option><option value="2">PP2</option><option value="4">PP4</option><option value="8" selected>PP8</option><option value="16">PP16</option></select>' +
              '<label for="' + uid + '-cp" class="sr-only">上下文并行度 CP</label>' +
              '<select id="' + uid + '-cp" class="lab-select-compact" data-control="cp" aria-label="CP"><option value="1" selected>CP1</option><option value="2">CP2</option><option value="4">CP4</option><option value="8">CP8</option><option value="16">CP16</option></select>' +
              '<label for="' + uid + '-ep" class="sr-only">专家并行度 EP</label>' +
              '<select id="' + uid + '-ep" class="lab-select-compact" data-control="ep" aria-label="EP"><option value="1" selected>EP1</option><option value="4">EP4</option><option value="8">EP8</option><option value="16">EP16</option><option value="32">EP32</option><option value="64">EP64</option></select>' +
            '</div>' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-m">微批数 M</label><span class="lab-value" data-out="microbatches">32</span></div>' +
            '<input id="' + uid + '-m" type="range" min="4" max="64" step="2" value="32" data-control="microbatches">' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-ppSched">流水线调度算法</label></div>' +
            '<select id="' + uid + '-ppSched" data-control="ppSchedule">' +
              '<option value="1f1b">1F1B (Megatron)</option>' +
              '<option value="interleaved">Interleaved 1F1B (v=2)</option>' +
              '<option value="zb1p">Zero-Bubble ZB1P</option>' +
              '<option value="dualpipe">DualPipe (双向 2× 权重)</option>' +
              '<option value="dualpipev">DualPipeV (V形 1× 权重)</option>' +
            '</select>' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-zero">ZeRO / 优化器</label></div>' +
            '<div style="display:flex;gap:6px;">' +
              '<select id="' + uid + '-zero" class="lab-select-compact" data-control="zeroStage" aria-label="ZeRO 阶段" style="flex:1;">' +
                '<option value="0">ZeRO-0</option><option value="1" selected>ZeRO-1</option><option value="2">ZeRO-2</option><option value="3">ZeRO-3 / FSDP2</option>' +
              '</select>' +
              '<label for="' + uid + '-opt" class="sr-only">优化器</label>' +
              '<select id="' + uid + '-opt" class="lab-select-compact" data-control="optimizer" aria-label="优化器" style="flex:1;">' +
                '<option value="adamw" selected>AdamW 16Ψ</option><option value="muon">Muon 12Ψ</option>' +
              '</select>' +
            '</div>' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-cpmode">长上下文并行 CP 模式</label></div>' +
            '<select id="' + uid + '-cpmode" data-control="cpMode">' +
              '<option value="ring">Ring Attention</option>' +
              '<option value="ulysses">DeepSpeed Ulysses</option>' +
              '<option value="usp">Hybrid USP (Ulysses × Ring)</option>' +
            '</select>' +
          '</div>' +
        '</div>' +
        '<div data-slot="metrics"></div>' +
        '<div class="lab-viz" data-slot="viz"></div>' +
        '<div style="padding:0 18px 14px;background:var(--surface);" data-slot="table"></div>' +
        '<div class="lab-warnings" data-slot="warnings"></div>' +
      '</div>';

    var root = container.querySelector('.lab-card');
    var slotMetrics = root.querySelector('[data-slot="metrics"]');
    var slotViz = root.querySelector('[data-slot="viz"]');
    var slotTable = root.querySelector('[data-slot="table"]');
    var slotWarnings = root.querySelector('[data-slot="warnings"]');

    function sync() {
      var isMoE = !!(CE.MODEL_PRESETS[state.model] && CE.MODEL_PRESETS[state.model].isMoE);
      root.querySelector('[data-control="model"]').value = state.model;
      root.querySelector('[data-control="gpu"]').value = state.gpu;
      root.querySelector('[data-control="worldSize"]').value = String(state.worldSize);
      root.querySelector('[data-control="tp"]').value = String(state.tp);
      root.querySelector('[data-control="pp"]').value = String(state.pp);
      root.querySelector('[data-control="cp"]').value = String(state.cp);
      var epEl = root.querySelector('[data-control="ep"]');
      if (epEl) {
        epEl.disabled = !isMoE;
        epEl.value = isMoE ? String(state.ep) : '1';
        epEl.title = isMoE ? '专家并行度 EP' : 'Dense 模型无 MoE 专家并行（固定 EP=1）';
      }
      root.querySelector('[data-control="microbatches"]').value = String(state.microbatches);
      root.querySelector('[data-control="zeroStage"]').value = String(state.zeroStage);
      root.querySelector('[data-control="optimizer"]').value = state.optimizer;
      root.querySelector('[data-control="ppSchedule"]').value = state.ppSchedule;
      root.querySelector('[data-control="cpMode"]').value = state.cpMode;
      root.querySelector('[data-out="microbatches"]').textContent = String(state.microbatches);
    }

    function buildGanttAndMemSvg(res) {
      var W = 680;
      var stages = res.pipeline.gantt;
      var maxEnd = 1;
      for (var i = 0; i < stages.length; i++) {
        var blks = stages[i].blocks;
        for (var j = 0; j < blks.length; j++) {
          var end = blks[j].start + blks[j].dur;
          if (end > maxEnd) maxEnd = end;
        }
      }
      var rowH = 22;
      var topY = 36;
      var leftX = 76;
      var trackW = 580;
      var ganttH = topY + stages.length * rowH + 18;
      var memTop = ganttH + 34;
      var totalH = memTop + 72;

      var fillMap = {
        F: 'var(--diag-blue)',
        B: 'var(--diag-amber)',
        W: 'var(--diag-green)',
        FB: 'var(--diag-coral)'
      };
      var strokeMap = {
        F: 'var(--diag-blue-stroke)',
        B: 'var(--diag-amber-stroke)',
        W: 'var(--diag-green-stroke)',
        FB: 'var(--diag-coral-stroke)'
      };

      var rowsSvg = '';
      for (var s = 0; s < stages.length; s++) {
        var ry = topY + s * rowH;
        rowsSvg += '<text x="20" y="' + (ry + 14) + '" font-size="12.5" font-family="var(--font-mono)" fill="var(--diag-ink-muted)">Stage ' + s + '</text>' +
          '<rect x="' + leftX + '" y="' + ry + '" width="' + trackW + '" height="18" rx="3" fill="var(--diag-slate)" opacity="0.65"/>';
        var bList = stages[s].blocks;
        for (var bi = 0; bi < bList.length; bi++) {
          var b = bList[bi];
          var bx = leftX + (b.start / maxEnd) * trackW;
          var bw = Math.max(4, (b.dur / maxEnd) * trackW - 1.2);
          rowsSvg += '<rect x="' + bx.toFixed(1) + '" y="' + (ry + 1) + '" width="' + bw.toFixed(1) + '" height="16" rx="2" fill="' + fillMap[b.type] + '" stroke="' + strokeMap[b.type] + '" stroke-width="1"/>';
          if (bw >= 24 || (b.label.length === 1 && bw >= 16)) {
            rowsSvg += '<text x="' + (bx + bw / 2).toFixed(1) + '" y="' + (ry + 13) + '" text-anchor="middle" font-size="12.5" font-family="var(--font-mono)" fill="var(--diag-ink)">' + esc(b.label) + '</text>';
          }
        }
      }

      /* Memory stacked bar */
      var memMax = Math.max(res.memory.gpuHbmGB, res.memory.totalMemGB, 1);
      var pW = (res.memory.paramsGB / memMax) * trackW;
      var gW = (res.memory.gradsGB / memMax) * trackW;
      var oW = (res.memory.optimizerGB / memMax) * trackW;
      var aW = (res.memory.activationGB / memMax) * trackW;
      var hbmX = leftX + (res.memory.gpuHbmGB / memMax) * trackW;

      var svg = '<svg class="tech-diagram" viewBox="0 0 ' + W + ' ' + totalH + '" style="min-width:620px;" role="img" aria-label="流水线并行甘特气泡时序图与单卡显存组成条">' +
        '<rect x="0" y="0" width="' + W + '" height="' + totalH + '" fill="var(--diag-bg)"/>' +
        '<text x="16" y="22" font-size="13" font-weight="700" fill="var(--diag-ink)">流水线并行调度甘特预览（' + esc(res.pipeline.activeSchedule.toUpperCase()) + ' · 气泡率 ' + fmtPct(res.pipeline.bubblePct, 1) + '，空白灰槽 = 气泡）</text>' +
        rowsSvg +
        '<text x="16" y="' + (memTop - 10) + '" font-size="13" font-weight="700" fill="var(--diag-ink)">单卡显存分解：总计 ' + fmtNum(res.memory.totalMemGB, 1) + ' GB / ' + res.memory.gpuHbmGB + ' GB HBM（' + res.inputs.optimizer.toUpperCase() + ' · ZeRO-' + res.inputs.zeroStage + '）</text>' +
        '<rect x="' + leftX + '" y="' + memTop + '" width="' + trackW + '" height="28" rx="4" fill="var(--diag-slate)" stroke="var(--border)"/>' +
        '<rect x="' + leftX + '" y="' + memTop + '" width="' + pW.toFixed(1) + '" height="28" rx="3" fill="var(--diag-blue-stroke)"/>' +
        '<rect x="' + (leftX + pW).toFixed(1) + '" y="' + memTop + '" width="' + gW.toFixed(1) + '" height="28" fill="var(--diag-green-stroke)"/>' +
        '<rect x="' + (leftX + pW + gW).toFixed(1) + '" y="' + memTop + '" width="' + oW.toFixed(1) + '" height="28" fill="var(--diag-amber-stroke)"/>' +
        '<rect x="' + (leftX + pW + gW + oW).toFixed(1) + '" y="' + memTop + '" width="' + aW.toFixed(1) + '" height="28" fill="var(--diag-coral-stroke)"/>' +
        '<line x1="' + hbmX.toFixed(1) + '" y1="' + (memTop - 5) + '" x2="' + hbmX.toFixed(1) + '" y2="' + (memTop + 34) + '" stroke="var(--danger)" stroke-width="2" stroke-dasharray="4,3"/>' +
        '<text x="16" y="' + (memTop + 48) + '" font-size="12.5" fill="var(--diag-ink-muted)">■ 参数 ' + fmtNum(res.memory.paramsGB, 1) + 'G   ■ 梯度 ' + fmtNum(res.memory.gradsGB, 1) + 'G   ■ 优化器 ' + fmtNum(res.memory.optimizerGB, 1) + 'G   ■ 激活 ' + fmtNum(res.memory.activationGB, 1) + 'G</text>' +
        '</svg>';
      return wrapSvg(svg, '图例：蓝色 F (Forward)、琥珀 B (Backward)、绿色 W (Weight Grad)、珊瑚 F&B (DualPipe / DualPipeV 双向重叠)。');
    }

    function fmtActPeak(val) {
      if (!isFinite(val)) return '—';
      if (Math.abs(val - Math.round(val)) < 1e-6) return String(Math.round(val));
      if (Math.abs(val * 10 - Math.round(val * 10)) < 1e-6) return val.toFixed(1);
      return val.toFixed(2);
    }

    function update() {
      sync();
      var res = CE.calcParallelism5D(state);
      root.querySelector('[data-out="nvlink-info"]').textContent = 'NVLink 域 ' + res.inputs.nvlinkDomain + ' GPU · DP=' + res.inputs.dp;

      var metrics = [
        {
          label: '派生 5D 拓扑',
          value: 'DP' + res.inputs.dp + '·TP' + res.inputs.tp + '·PP' + res.inputs.pp,
          sub: 'CP=' + res.inputs.cp + ' (' + res.inputs.cpMode + ') · EP=' + res.inputs.ep,
          tone: (res.inputs.dpExact && res.inputs.epTopologyValid !== false) ? 'info' : 'danger',
          attr: 'data-metric="topology"'
        },
        {
          label: '单卡显存 (总计 / 静态)',
          value: fmtNum(res.memory.totalMemGB, 1) + ' GB',
          sub: '静态 ' + fmtNum(res.memory.totalStaticGB, 1) + ' GB (' + res.memory.weightMultiplier + '×权重) · ' + fmtPct(res.memory.utilizationPct, 0),
          tone: res.memory.oom ? 'danger' : (res.memory.utilizationPct > 85 ? 'warn' : 'ok'),
          attr: 'data-metric="memory"'
        },
        {
          label: '流水线气泡比例',
          value: fmtPct(res.pipeline.bubblePct, 1),
          sub: 'T_bub=' + fmtNum(res.pipeline.bubbleTime, 1) + ' / 有效=' + fmtNum(res.pipeline.usefulTime, 0) + ' · 激活 ' + fmtActPeak(res.pipeline.activationPeak),
          tone: res.pipeline.bubblePct <= 7.5 ? 'ok' : (res.pipeline.bubblePct <= 15 ? 'info' : 'warn'),
          attr: 'data-metric="bubble"'
        },
        {
          label: '层间通信量 (TP / CP / EP)',
          value: fmtNum(res.comm.tpMBPerLayer + res.comm.cpMBPerLayer + res.comm.epMBPerLayer, 1) + ' MB/层',
          sub: 'DP/FSDP ' + fmtNum(res.comm.dpGBPerStep, 2) + ' GB/步 · P2P ' + res.pipeline.p2pCommMultiplier + '×',
          tone: 'info',
          attr: 'data-metric="comm"'
        }
      ];

      slotMetrics.innerHTML = renderMetricsStrip(metrics);
      slotViz.innerHTML = buildGanttAndMemSvg(res);

      var ppRows = res.pipeline.comparison.map(function (c) {
        return '<tr' + (c.isActive ? ' style="background:var(--accent-soft);font-weight:600;"' : '') + '>' +
          '<td>' + esc(c.label) + (c.isActive ? ' ★' : '') + '</td>' +
          '<td class="num">' + fmtNum(c.bubbleTime, 1) + '</td>' +
          '<td class="num">' + fmtPct(c.bubblePct, 1) + '</td>' +
          '<td class="num">' + c.weightMultiplier + '×</td>' +
          '<td class="num">' + fmtActPeak(c.activationPeak) + '</td>' +
          '<td class="num">' + c.p2pCommMultiplier + '×</td>' +
          '</tr>';
      }).join('');

      slotTable.innerHTML =
        '<div class="data-table-wrap" style="margin:12px 0 6px;">' +
          '<table class="data-table">' +
            '<thead><tr><th>PP 调度算法（PP=' + res.inputs.pp + ', M=' + res.inputs.microbatches + '）</th><th class="num">气泡 T_bub</th><th class="num">气泡占比</th><th class="num">权重</th><th class="num">峰值激活</th><th class="num">P2P</th></tr></thead>' +
            '<tbody>' + ppRows + '</tbody>' +
          '</table>' +
        '</div>';

      slotWarnings.innerHTML = renderWarnings(res.warnings);
    }

    function onEvent(ev) {
      var t = ev.target;
      if (!t) return;
      if (t.hasAttribute('data-preset')) {
        var pid = t.getAttribute('data-preset');
        for (var i = 0; i < presets.length; i++) {
          if (presets[i].id === pid) {
            var p = presets[i].patch;
            for (var k in p) {
              if (Object.prototype.hasOwnProperty.call(p, k)) state[k] = p[k];
            }
            break;
          }
        }
        update();
        return;
      }
      if (ev.type === 'click') return;
      var ctrl = t.getAttribute('data-control');
      if (!ctrl) return;
      if (['worldSize', 'tp', 'pp', 'cp', 'ep', 'microbatches', 'zeroStage'].indexOf(ctrl) !== -1) {
        state[ctrl] = Number(t.value);
      } else {
        state[ctrl] = t.value;
      }
      update();
    }

    root.addEventListener('click', onEvent);
    root.addEventListener('input', onEvent);
    root.addEventListener('change', onEvent);
    update();

    var cleaned = false;
    return function cleanupCalc2() {
      if (cleaned) return;
      cleaned = true;
      root.removeEventListener('click', onEvent);
      root.removeEventListener('input', onEvent);
      root.removeEventListener('change', onEvent);
    };
  }

  /* ------------------------------------------------------------------------
     LAB 3: calc-3 — Prefill/Decode & PD Disaggregation Timeline Simulator
     ------------------------------------------------------------------------ */
  function mountCalc3(container, opts) {
    var uid = nextUid();
    var options = opts || {};
    var inHub = options.chapterId === 'labs';
    var state = {
      gpu: 'h100_sxm',
      model: 'llama3_70b',
      gpusPerReplica: 2,
      weightPrecision: 'bf16',
      kvPrecision: 'bf16',
      promptLen: 4096,
      outputLen: 512,
      chunkSize: 512,
      decodeBatch: 16,
      arrivalRate: 1.5,
      totalReplicas: 8,
      prefillReplicas: 3,
      linkBwGBps: 50,
      ttftSloMs: 800,
      tpotSloMs: 50,
      mode: 'disaggregated'
    };

    var presets = [
      { id: 'll70_ndr', label: 'Llama-3 70B · IB NDR 50 GB/s', patch: { gpu: 'h100_sxm', model: 'llama3_70b', gpusPerReplica: 2, weightPrecision: 'bf16', kvPrecision: 'bf16', promptLen: 4096, outputLen: 512, chunkSize: 512, decodeBatch: 16, arrivalRate: 1.5, totalReplicas: 8, prefillReplicas: 3, linkBwGBps: 50, ttftSloMs: 800, tpotSloMs: 50 } },
      { id: 'dsv3_xdr', label: 'DeepSeek-V3 · IB XDR 100 GB/s', patch: { gpu: 'h200_sxm', model: 'deepseek_v3', gpusPerReplica: 8, weightPrecision: 'fp8', kvPrecision: 'fp8', promptLen: 8192, outputLen: 512, chunkSize: 512, decodeBatch: 32, arrivalRate: 3.0, totalReplicas: 8, prefillReplicas: 3, linkBwGBps: 100, ttftSloMs: 600, tpotSloMs: 45 } },
      { id: 'slow_eth', label: '低速 200GbE KV 传输瓶颈', patch: { gpu: 'gb200_gpu', model: 'llama3_70b', gpusPerReplica: 4, weightPrecision: 'fp8', kvPrecision: 'bf16', promptLen: 16384, outputLen: 256, chunkSize: 512, decodeBatch: 16, arrivalRate: 1.5, totalReplicas: 8, prefillReplicas: 4, linkBwGBps: 25, ttftSloMs: 1200, tpotSloMs: 50 } }
    ];

    container.innerHTML =
      '<div class="lab-card" data-lab-widget="calc-3">' +
        '<div class="lab-header">' +
          '<p class="lab-title"><span class="lab-badge">LAB 3</span><span>Prefill/Decode 与 PD 分离时序仿真器</span></p>' +
          '<div class="lab-presets">' + renderHeaderLink('calc-3', 'a4', inHub) + '</div>' +
        '</div>' +
        renderDisclaimerBar('底层时延由 Roofline 引擎实时推导 · 对比 Colocated Static / Chunked Prefill / PD 分离') +
        '<div class="lab-controls">' +
          '<div class="lab-field" style="grid-column:1 / -1;">' +
            '<div class="lab-field-head"><span>预设场景与高亮架构</span><span class="lab-value" data-out="base-lat"></span></div>' +
            '<div class="lab-presets">' +
              presets.map(function (pr) {
                return '<button type="button" class="lab-btn" data-preset="' + esc(pr.id) + '">' + esc(pr.label) + '</button>';
              }).join('') +
              '<button type="button" class="lab-btn" data-arch="colocated_static" aria-pressed="false">混部静态批</button>' +
              '<button type="button" class="lab-btn" data-arch="colocated_chunked" aria-pressed="false">Chunked Prefill</button>' +
              '<button type="button" class="lab-btn" data-arch="disaggregated" aria-pressed="true">PD 分离</button>' +
            '</div>' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-model">模型 / 单副本 GPU</label></div>' +
            '<div style="display:flex;gap:6px;">' +
              '<select id="' + uid + '-model" data-control="model" style="flex:1.4;">' +
                '<option value="llama3_70b">Llama-3 70B</option><option value="deepseek_v3">DeepSeek-V3</option><option value="qwen3_next_80b">Qwen3-Next 80B</option>' +
              '</select>' +
              '<label for="' + uid + '-gpu" class="sr-only">GPU 型号</label>' +
              '<select id="' + uid + '-gpu" data-control="gpu" aria-label="GPU 型号" style="flex:1;">' +
                '<option value="h100_sxm">H100</option><option value="h200_sxm">H200</option><option value="gb200_gpu">GB200</option>' +
              '</select>' +
            '</div>' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-prompt">输入提示词 L_p</label><span class="lab-value" data-out="promptLen">4096</span></div>' +
            '<input id="' + uid + '-prompt" type="range" min="1024" max="16384" step="1024" value="4096" data-control="promptLen">' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-chunk">分块大小 C (Chunked)</label><span class="lab-value" data-out="chunkSize">512</span></div>' +
            '<input id="' + uid + '-chunk" type="range" min="128" max="4096" step="128" value="512" data-control="chunkSize">' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-link">PD 互联带宽</label></div>' +
            '<select id="' + uid + '-link" data-control="linkBwGBps">' +
              '<option value="450">NVLink 4 (450 GB/s)</option>' +
              '<option value="100">IB XDR 800G (100 GB/s)</option>' +
              '<option value="50" selected>IB NDR 400G (50 GB/s)</option>' +
              '<option value="25">200GbE RoCE (25 GB/s)</option>' +
            '</select>' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-arr">请求到达率 λ (req/s)</label><span class="lab-value" data-out="arrivalRate">1.5</span></div>' +
            '<input id="' + uid + '-arr" type="range" min="0.2" max="8.0" step="0.1" value="1.5" data-control="arrivalRate">' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-np">P 节点副本数 (共 ' + state.totalReplicas + ' 副本)</label><span class="lab-value" data-out="prefillReplicas">3P : 5D</span></div>' +
            '<input id="' + uid + '-np" type="range" min="1" max="7" step="1" value="3" data-control="prefillReplicas">' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-tpot">TPOT / ITL SLO 上限</label><span class="lab-value" data-out="tpotSloMs">50 ms</span></div>' +
            '<input id="' + uid + '-tpot" type="range" min="15" max="150" step="5" value="50" data-control="tpotSloMs">' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-ttft">TTFT SLO 上限</label><span class="lab-value" data-out="ttftSloMs">800 ms</span></div>' +
            '<input id="' + uid + '-ttft" type="range" min="100" max="3000" step="50" value="800" data-control="ttftSloMs">' +
          '</div>' +
        '</div>' +
        '<div data-slot="metrics"></div>' +
        '<div class="lab-viz" data-slot="viz"></div>' +
        '<div style="padding:0 18px 14px;background:var(--surface);" data-slot="table"></div>' +
        '<div class="lab-warnings" data-slot="warnings"></div>' +
      '</div>';

    var root = container.querySelector('.lab-card');
    var slotMetrics = root.querySelector('[data-slot="metrics"]');
    var slotViz = root.querySelector('[data-slot="viz"]');
    var slotTable = root.querySelector('[data-slot="table"]');
    var slotWarnings = root.querySelector('[data-slot="warnings"]');

    function sync() {
      root.querySelector('[data-control="model"]').value = state.model;
      root.querySelector('[data-control="gpu"]').value = state.gpu;
      root.querySelector('[data-control="promptLen"]').value = String(state.promptLen);
      root.querySelector('[data-control="chunkSize"]').value = String(state.chunkSize);
      root.querySelector('[data-control="linkBwGBps"]').value = String(state.linkBwGBps);
      root.querySelector('[data-control="arrivalRate"]').value = String(state.arrivalRate);
      root.querySelector('[data-control="prefillReplicas"]').value = String(state.prefillReplicas);
      root.querySelector('[data-control="tpotSloMs"]').value = String(state.tpotSloMs);
      root.querySelector('[data-control="ttftSloMs"]').value = String(state.ttftSloMs);
      root.querySelector('[data-out="promptLen"]').textContent = fmtInt(state.promptLen);
      root.querySelector('[data-out="chunkSize"]').textContent = fmtInt(state.chunkSize);
      root.querySelector('[data-out="arrivalRate"]').textContent = fmtNum(state.arrivalRate, 1) + ' /s';
      root.querySelector('[data-out="prefillReplicas"]').textContent = state.prefillReplicas + 'P : ' + (state.totalReplicas - state.prefillReplicas) + 'D';
      root.querySelector('[data-out="tpotSloMs"]').textContent = state.tpotSloMs + ' ms';
      root.querySelector('[data-out="ttftSloMs"]').textContent = state.ttftSloMs + ' ms';
      var archBtns = root.querySelectorAll('[data-arch]');
      for (var i = 0; i < archBtns.length; i++) {
        archBtns[i].setAttribute('aria-pressed', archBtns[i].getAttribute('data-arch') === state.mode ? 'true' : 'false');
      }
    }

    function buildTimelineSvg(res) {
      var W = 700;
      var H = 264;
      var leftX = 148;
      var trackW = 528;
      var horizon = res.timelines.horizonMs;

      function xOf(ms) { return leftX + Math.min(1, ms / horizon) * trackW; }
      function wOf(ms) { return Math.max(3, (ms / horizon) * trackW - 1); }

      function renderEvents(events, y, h, filterLane) {
        var out = '';
        var isDecodePool = (filterLane === 'Decode 池');
        var phaseSpans = [];
        for (var i = 0; i < events.length; i++) {
          var ev = events[i];
          if (filterLane && ev.lane !== filterLane) continue;
          var fill = 'var(--diag-green)';
          var stroke = 'var(--diag-green-stroke)';
          if (ev.type === 'prefill_stall') { fill = 'var(--diag-coral)'; stroke = 'var(--danger)'; }
          else if (ev.type === 'prefill' || ev.type === 'chunk') { fill = 'var(--diag-blue)'; stroke = 'var(--diag-blue-stroke)'; }
          else if (ev.type === 'kv_transfer') { fill = 'var(--diag-amber)'; stroke = 'var(--diag-amber-stroke)'; }
          var bx = xOf(ev.startMs);
          var maxW = (leftX + trackW) - bx;
          if (maxW <= 1) continue;
          var bw = Math.min(maxW, wOf(ev.durationMs));
          out += '<rect x="' + bx.toFixed(1) + '" y="' + y + '" width="' + bw.toFixed(1) + '" height="' + h + '" rx="3" fill="' + fill + '" stroke="' + stroke + '" stroke-width="1.2"' +
            (isDecodePool ? ' data-lane="decode-pool" data-req="' + esc(ev.reqId) + '"' : '') + '/>';
          if (isDecodePool) {
            var lastSpan = phaseSpans.length > 0 ? phaseSpans[phaseSpans.length - 1] : null;
            if (lastSpan && lastSpan.reqId === ev.reqId) {
              lastSpan.right = Math.max(lastSpan.right, bx + bw);
            } else {
              phaseSpans.push({ reqId: ev.reqId, left: bx, right: bx + bw, fill: fill });
            }
          } else if (bw >= Math.max(44, ev.reqId.length * 7.8 + 10)) {
            out += '<text x="' + (bx + bw / 2).toFixed(1) + '" y="' + (y + h / 2 + 4.5).toFixed(1) + '" text-anchor="middle" font-size="12.5" font-weight="600" fill="var(--diag-ink)">' + esc(ev.reqId) + '</text>';
          }
        }
        if (isDecodePool) {
          for (var si = 0; si < phaseSpans.length; si++) {
            var sp = phaseSpans[si];
            var spanW = sp.right - sp.left;
            var minLabelW = Math.max(44, sp.reqId.length * 7.8 + 10);
            if (spanW >= minLabelW) {
              var cx = (sp.left + sp.right) / 2;
              var pillW = Math.min(spanW - 6, minLabelW - 2);
              out += '<rect x="' + (cx - pillW / 2).toFixed(1) + '" y="' + (y + 2) + '" width="' + pillW.toFixed(1) + '" height="' + Math.max(12, h - 4) + '" rx="2" fill="' + sp.fill + '" opacity="0.94"/>' +
                '<text x="' + cx.toFixed(1) + '" y="' + (y + h / 2 + 4.5).toFixed(1) + '" text-anchor="middle" font-size="12.5" font-weight="600" fill="var(--diag-ink)" data-lane-label="decode-pool">' + esc(sp.reqId) + '</text>';
            }
          }
        }
        return out;
      }

      var svg = '<svg class="tech-diagram" viewBox="0 0 ' + W + ' ' + H + '" style="min-width:620px;" role="img" aria-label="三种推理架构（混部静态批、Chunked Prefill、PD 分离）时间轴甘特对比图">' +
        '<rect x="0" y="0" width="' + W + '" height="' + H + '" fill="var(--diag-bg)"/>' +
        '<text x="16" y="24" font-size="13" font-weight="700" fill="var(--diag-ink)">三种调度架构实时甘特对比（同一时间轴 0 → ' + fmtNum(horizon, 0) + ' ms，新请求 Req #2 抵达时）</text>' +
        /* Row 1: Colocated Static */
        '<text x="16" y="59" font-size="12.5" font-weight="600" fill="var(--diag-ink)">1. 混部静态批</text>' +
        '<rect x="' + leftX + '" y="40" width="' + trackW + '" height="28" rx="3" fill="var(--diag-slate)" opacity="0.5"/>' +
        renderEvents(res.timelines.colocated_static, 42, 24, null) +
        /* Row 2: Chunked Prefill */
        '<text x="16" y="103" font-size="12.5" font-weight="600" fill="var(--diag-ink)">2. Chunked (C=' + state.chunkSize + ')</text>' +
        '<rect x="' + leftX + '" y="84" width="' + trackW + '" height="28" rx="3" fill="var(--diag-slate)" opacity="0.5"/>' +
        renderEvents(res.timelines.colocated_chunked, 86, 24, null) +
        /* Row 3-5: Disaggregated PD (3 sub-lanes) */
        '<text x="16" y="147" font-size="12.5" font-weight="600" fill="var(--accent-ink)">3a. PD · Prefill 池</text>' +
        '<rect x="' + leftX + '" y="128" width="' + trackW + '" height="24" rx="3" fill="var(--diag-slate)" opacity="0.5"/>' +
        renderEvents(res.timelines.disaggregated, 130, 20, 'Prefill 池') +
        '<text x="16" y="179" font-size="12.5" font-weight="600" fill="var(--warn)">3b. PD · RDMA KV</text>' +
        '<rect x="' + leftX + '" y="160" width="' + trackW + '" height="24" rx="3" fill="var(--diag-slate)" opacity="0.5"/>' +
        renderEvents(res.timelines.disaggregated, 162, 20, 'RDMA/NVLink KV') +
        '<text x="16" y="211" font-size="12.5" font-weight="600" fill="var(--ok)">3c. PD · Decode 池</text>' +
        '<rect x="' + leftX + '" y="192" width="' + trackW + '" height="24" rx="3" fill="var(--diag-slate)" opacity="0.5"/>' +
        renderEvents(res.timelines.disaggregated, 194, 20, 'Decode 池') +
        '<text x="16" y="246" font-size="12.5" fill="var(--diag-ink-muted)">■ 绿 Decode  ■ 蓝 Prefill/Chunk  ■ 红 Prefill 阻塞 (ΔITL=' + fmtMs(res.modes.colocated_static.itlStallMs) + ')  ■ 琥珀 RDMA KV (' + fmtMs(res.baseLatencies.kvTransferMs) + ')</text>' +
        '</svg>';
      return wrapSvg(svg, '混部静态批在 Req #2 抵达时会彻底卡死正在生成中的 Decode；PD 分离将 Prefill 与 RDMA KV 卸载至独立车道，实现零 ΔITL 抖动。');
    }

    function buildGoodputSvg(res) {
      var W = 680;
      var H = 236;
      var padL = 62, padR = 24, padT = 36, padB = 56;
      var plotW = W - padL - padR;
      var plotH = H - padT - padB;
      var curve = res.goodputCurve || [];
      var maxLam = Math.max(res.inputs.arrivalRate * 1.15, 1.0);
      var maxGp = 0.5;
      for (var i = 0; i < curve.length; i++) {
        var pt = curve[i];
        if (pt.arrivalRate > maxLam) maxLam = pt.arrivalRate;
        if (pt.colocatedStatic > maxGp) maxGp = pt.colocatedStatic;
        if (pt.colocatedChunked > maxGp) maxGp = pt.colocatedChunked;
        if (pt.disaggregated > maxGp) maxGp = pt.disaggregated;
      }
      maxGp = maxGp * 1.15;

      function xOf(lam) { return padL + Math.min(1, Math.max(0, lam / maxLam)) * plotW; }
      function yOf(gp) { return padT + plotH - Math.min(1, Math.max(0, gp / maxGp)) * plotH; }

      var grid = '';
      for (var yi = 0; yi <= 3; yi++) {
        var valY = (maxGp * yi) / 3;
        var gy = yOf(valY);
        grid += '<line x1="' + padL + '" y1="' + gy.toFixed(1) + '" x2="' + (padL + plotW) + '" y2="' + gy.toFixed(1) + '" stroke="var(--border)" stroke-width="1"/>' +
          '<text x="' + (padL - 8) + '" y="' + (gy + 4).toFixed(1) + '" text-anchor="end" font-size="12.5" fill="var(--diag-ink-muted)">' + fmtNum(valY, 1) + '</text>';
      }
      for (var xi = 0; xi <= 4; xi++) {
        var valX = (maxLam * xi) / 4;
        var gx = xOf(valX);
        grid += '<line x1="' + gx.toFixed(1) + '" y1="' + padT + '" x2="' + gx.toFixed(1) + '" y2="' + (padT + plotH) + '" stroke="var(--border)" stroke-width="1"/>' +
          '<text x="' + gx.toFixed(1) + '" y="' + (padT + plotH + 17) + '" text-anchor="middle" font-size="12.5" fill="var(--diag-ink-muted)">' + fmtNum(valX, 1) + '</text>';
      }

      var ptsStatic = [xOf(0).toFixed(1) + ',' + yOf(0).toFixed(1)];
      var ptsChunk = [xOf(0).toFixed(1) + ',' + yOf(0).toFixed(1)];
      var ptsDisagg = [xOf(0).toFixed(1) + ',' + yOf(0).toFixed(1)];
      var dots = '';
      for (var k = 0; k < curve.length; k++) {
        var c = curve[k];
        var cx = xOf(c.arrivalRate);
        ptsStatic.push(cx.toFixed(1) + ',' + yOf(c.colocatedStatic).toFixed(1));
        ptsChunk.push(cx.toFixed(1) + ',' + yOf(c.colocatedChunked).toFixed(1));
        ptsDisagg.push(cx.toFixed(1) + ',' + yOf(c.disaggregated).toFixed(1));
        dots += '<circle cx="' + cx.toFixed(1) + '" cy="' + yOf(c.disaggregated).toFixed(1) + '" r="3" fill="var(--diag-green-stroke)"/>';
      }

      var curX = xOf(res.inputs.arrivalRate);
      var lamFlip = curX > (padL + plotW - 150);
      var lamLabelX = lamFlip ? (curX - 6) : (curX + 6);
      var lamAnchor = lamFlip ? 'end' : 'start';

      var svg = '<svg class="tech-diagram" data-chart="goodput-curve" viewBox="0 0 ' + W + ' ' + H + '" style="min-width:620px;" role="img" aria-label="三种推理架构有效吞吐 Goodput 随请求到达率变化曲线图">' +
        '<rect x="0" y="0" width="' + W + '" height="' + H + '" fill="var(--diag-bg)"/>' +
        '<text x="16" y="22" font-size="13" font-weight="700" fill="var(--diag-ink)">有效吞吐 Goodput vs 请求到达率 λ（TTFT≤' + res.inputs.ttftSloMs + 'ms &amp; ITL≤' + res.inputs.tpotSloMs + 'ms）</text>' +
        '<rect x="' + padL + '" y="' + padT + '" width="' + plotW + '" height="' + plotH + '" fill="var(--diag-slate)" opacity="0.28"/>' +
        grid +
        '<line x1="' + padL + '" y1="' + (padT + plotH) + '" x2="' + (padL + plotW) + '" y2="' + (padT + plotH) + '" stroke="var(--diag-line)" stroke-width="1.3"/>' +
        '<line x1="' + padL + '" y1="' + padT + '" x2="' + padL + '" y2="' + (padT + plotH) + '" stroke="var(--diag-line)" stroke-width="1.3"/>' +
        '<polyline fill="none" stroke="var(--danger)" stroke-width="2" stroke-dasharray="5,3" points="' + ptsStatic.join(' ') + '"/>' +
        '<polyline fill="none" stroke="var(--diag-blue-stroke)" stroke-width="2.2" points="' + ptsChunk.join(' ') + '"/>' +
        '<polyline fill="none" stroke="var(--diag-green-stroke)" stroke-width="2.8" points="' + ptsDisagg.join(' ') + '"/>' +
        dots +
        '<line x1="' + curX.toFixed(1) + '" y1="' + padT + '" x2="' + curX.toFixed(1) + '" y2="' + (padT + plotH) + '" stroke="var(--diag-amber-stroke)" stroke-width="1.6" stroke-dasharray="4,3"/>' +
        '<text x="' + lamLabelX.toFixed(1) + '" y="' + (padT + 15) + '" text-anchor="' + lamAnchor + '" font-size="12.5" font-weight="700" fill="var(--warn)">当前 λ=' + fmtNum(res.inputs.arrivalRate, 1) + ' req/s</text>' +
        '<text x="' + (padL + plotW / 2).toFixed(1) + '" y="' + (padT + plotH + 34) + '" text-anchor="middle" font-size="12.5" fill="var(--diag-ink)">请求到达率 λ (req/s)</text>' +
        '<text x="18" y="' + (padT + plotH / 2).toFixed(1) + '" text-anchor="middle" font-size="12.5" fill="var(--diag-ink)" transform="rotate(-90 18 ' + (padT + plotH / 2).toFixed(1) + ')">Goodput (req/s)</text>' +
        '<text x="16" y="' + (H - 5) + '" font-size="12.5" fill="var(--diag-ink-muted)">— 绿 PD 分离   — 蓝 Chunked Prefill   ┄ 红 混部静态批   ┆ 琥珀 当前到达率 λ</text>' +
        '</svg>';
      return wrapSvg(svg, 'Goodput 仅统计同时满足 TTFT 与 ITL 双 SLO 的有效请求吞吐；PD 分离消除 Prefill 抖动阻塞，在更高到达率 λ 下维持线性 Goodput 扩展。');
    }

    function update() {
      sync();
      var res = CE.calcPDDisaggregation(state);
      root.querySelector('[data-out="base-lat"]').textContent = 'T_p=' + fmtMs(res.baseLatencies.prefillMs) + ' · T_d=' + fmtMs(res.baseLatencies.decodeMs);

      var act = res.active;
      var metrics = [
        {
          label: '当前架构 TTFT',
          value: fmtMs(act.ttftMs),
          sub: act.ttftPass ? ('PASS (≤' + state.ttftSloMs + ' ms)') : ('BREACH (>' + state.ttftSloMs + ' ms)'),
          tone: act.ttftPass ? 'ok' : 'danger',
          attr: 'data-metric="ttft"'
        },
        {
          label: '当前峰值 ITL (含阻塞)',
          value: fmtMs(act.peakItlMs),
          sub: 'ΔITL 抖动 ' + fmtMs(act.itlStallMs) + (act.tpotPass ? ' · PASS' : ' · BREACH'),
          tone: act.tpotPass ? 'ok' : 'danger',
          attr: 'data-metric="itl"'
        },
        {
          label: 'RDMA/NVLink KV 耗时 T_kv',
          value: fmtMs(res.baseLatencies.kvTransferMs),
          sub: '搬运 ' + fmtNum(res.baseLatencies.kvTransferGB, 2) + ' GB @ ' + state.linkBwGBps + ' GB/s',
          tone: res.baseLatencies.kvTransferMs > res.baseLatencies.prefillMs ? 'warn' : 'info',
          attr: 'data-metric="tkv"'
        },
        {
          label: '均衡最优 P:D 配比',
          value: res.optimalSplit.prefillReplicas + 'P : ' + res.optimalSplit.decodeReplicas + 'D',
          sub: '理论比 r_PD = ' + fmtNum(res.optimalSplit.ratioPD, 2),
          tone: 'info',
          attr: 'data-metric="split"'
        }
      ];

      slotMetrics.innerHTML = renderMetricsStrip(metrics);
      slotViz.innerHTML = buildTimelineSvg(res) + '<div style="margin-top:14px;">' + buildGoodputSvg(res) + '</div>';

      var list = [res.modes.colocated_static, res.modes.colocated_chunked, res.modes.disaggregated];
      var rowsHtml = list.map(function (m) {
        var isAct = m.id === state.mode;
        return '<tr' + (isAct ? ' style="background:var(--accent-soft);font-weight:600;"' : '') + '>' +
          '<td>' + esc(m.label) + (isAct ? ' ★' : '') + '</td>' +
          '<td class="num">' + fmtMs(m.ttftMs) + '</td>' +
          '<td class="num">' + fmtMs(m.tpotMs) + '</td>' +
          '<td class="num">' + fmtMs(m.peakItlMs) + '</td>' +
          '<td class="num">' + fmtMs(m.kvTransferMs) + '</td>' +
          '<td class="num" style="color:' + (m.sloPass ? 'var(--ok)' : 'var(--danger)') + ';font-weight:700;">' + (m.sloPass ? 'SLO PASS' : 'SLO FAIL') + '</td>' +
          '</tr>';
      }).join('');

      slotTable.innerHTML =
        '<div class="data-table-wrap" style="margin:12px 0 6px;">' +
          '<table class="data-table">' +
            '<thead><tr><th>服务架构</th><th class="num">TTFT</th><th class="num">稳态 TPOT</th><th class="num">峰值 ITL</th><th class="num">KV 传输</th><th class="num">双 SLO 判定</th></tr></thead>' +
            '<tbody>' + rowsHtml + '</tbody>' +
          '</table>' +
        '</div>';

      slotWarnings.innerHTML = renderWarnings(res.warnings);
    }

    function onEvent(ev) {
      var t = ev.target;
      if (!t) return;
      if (t.hasAttribute('data-arch')) {
        state.mode = t.getAttribute('data-arch');
        update();
        return;
      }
      if (t.hasAttribute('data-preset')) {
        var pid = t.getAttribute('data-preset');
        for (var i = 0; i < presets.length; i++) {
          if (presets[i].id === pid) {
            var p = presets[i].patch;
            for (var k in p) {
              if (Object.prototype.hasOwnProperty.call(p, k)) state[k] = p[k];
            }
            break;
          }
        }
        update();
        return;
      }
      if (ev.type === 'click') return;
      var ctrl = t.getAttribute('data-control');
      if (!ctrl) return;
      if (ctrl === 'model') {
        if (t.value === state.model) return;
        state.model = t.value;
        if (state.model === 'deepseek_v3') {
          state.gpusPerReplica = 8;
          state.weightPrecision = 'fp8';
          state.kvPrecision = 'fp8';
        } else if (state.model === 'qwen3_next_80b') {
          state.gpusPerReplica = 2;
          state.weightPrecision = 'fp8';
          state.kvPrecision = 'bf16';
        } else {
          state.gpusPerReplica = 2;
          state.weightPrecision = 'bf16';
          state.kvPrecision = 'bf16';
        }
      } else if (ctrl === 'gpu') {
        state.gpu = t.value;
      } else {
        state[ctrl] = Number(t.value);
      }
      update();
    }

    root.addEventListener('click', onEvent);
    root.addEventListener('input', onEvent);
    root.addEventListener('change', onEvent);
    update();

    var cleaned = false;
    return function cleanupCalc3() {
      if (cleaned) return;
      cleaned = true;
      root.removeEventListener('click', onEvent);
      root.removeEventListener('input', onEvent);
      root.removeEventListener('change', onEvent);
    };
  }

  /* ------------------------------------------------------------------------
     LAB 4: calc-4 — Attention Absorption, RoPE/YaRN & Aux-Loss-Free MoE Lab
     ------------------------------------------------------------------------ */
  function mountCalc4(container, opts) {
    var uid = nextUid();
    var options = opts || {};
    var inHub = options.chapterId === 'labs';
    var state = {
      subtab: 'attention',
      /* 4A */
      model: 'deepseek_v3',
      seqLen: 32768,
      numKvHeads: 8,
      d_c: 512,
      /* 4B */
      ropeBase: 10000,
      yarnScale: 8,
      origMaxLen: 4096,
      probeDelta: 4,
      /* 4C */
      numExperts: 8,
      topK: 2,
      gamma: 0.003,
      auxAlpha: 0.05,
      inspectStep: 60
    };

    container.innerHTML =
      '<div class="lab-card" data-lab-widget="calc-4">' +
        '<div class="lab-header">' +
          '<p class="lab-title"><span class="lab-badge">LAB 4</span><span>Attention、RoPE/YaRN 与 MoE 路由实验室</span></p>' +
          '<div class="lab-presets">' + renderHeaderLink('calc-4', 'b1', inHub) + '</div>' +
        '</div>' +
        renderDisclaimerBar('4A MLA 矩阵吸收算术强度 · 4B YaRN NTK-by-Parts 频谱 · 4C 确定性 Mulberry32 MoE 路由') +
        '<div class="lab-tabs" role="tablist" aria-label="模型架构实验室子模块" data-role="calc4-tablist">' +
          '<button type="button" role="tab" id="' + uid + '-t-attn" data-subtab="attention" aria-selected="true" aria-controls="' + uid + '-panel" tabindex="0">4A: MHA/GQA/MLA 吸收</button>' +
          '<button type="button" role="tab" id="' + uid + '-t-rope" data-subtab="rope" aria-selected="false" aria-controls="' + uid + '-panel" tabindex="-1">4B: RoPE / YaRN 频谱</button>' +
          '<button type="button" role="tab" id="' + uid + '-t-moe" data-subtab="moe" aria-selected="false" aria-controls="' + uid + '-panel" tabindex="-1">4C: Aux-Loss-Free MoE 路由</button>' +
        '</div>' +
        '<div id="' + uid + '-panel" role="tabpanel" aria-labelledby="' + uid + '-t-attn">' +
          '<div class="lab-controls" data-slot="controls"></div>' +
          '<div data-slot="metrics"></div>' +
          '<div class="lab-viz" data-slot="viz"></div>' +
          '<div style="padding:0 18px 14px;background:var(--surface);" data-slot="table"></div>' +
          '<div class="lab-warnings" data-slot="warnings"></div>' +
        '</div>' +
      '</div>';

    var root = container.querySelector('.lab-card');
    var tablistEl = root.querySelector('[data-role="calc4-tablist"]');
    var panelEl = root.querySelector('#' + uid + '-panel');
    var slotControls = root.querySelector('[data-slot="controls"]');
    var slotMetrics = root.querySelector('[data-slot="metrics"]');
    var slotViz = root.querySelector('[data-slot="viz"]');
    var slotTable = root.querySelector('[data-slot="table"]');
    var slotWarnings = root.querySelector('[data-slot="warnings"]');
    var subtabIdMap = { attention: uid + '-t-attn', rope: uid + '-t-rope', moe: uid + '-t-moe' };

    function renderControlsForTab() {
      var tabs = root.querySelectorAll('[data-subtab]');
      for (var i = 0; i < tabs.length; i++) {
        var isSel = tabs[i].getAttribute('data-subtab') === state.subtab;
        tabs[i].setAttribute('aria-selected', isSel ? 'true' : 'false');
        tabs[i].setAttribute('tabindex', isSel ? '0' : '-1');
      }
      if (panelEl && subtabIdMap[state.subtab]) {
        panelEl.setAttribute('aria-labelledby', subtabIdMap[state.subtab]);
      }
      if (state.subtab === 'attention') {
        slotControls.innerHTML =
          '<div class="lab-field"><div class="lab-field-head"><label for="' + uid + '-m4">基准模型几何</label></div>' +
            '<select id="' + uid + '-m4" data-control="model">' +
              '<option value="deepseek_v3"' + (state.model === 'deepseek_v3' ? ' selected' : '') + '>DeepSeek-V3 (L=61, n_h=128)</option>' +
              '<option value="kimi_k2"' + (state.model === 'kimi_k2' ? ' selected' : '') + '>Kimi K2 (L=61, n_h=64)</option>' +
              '<option value="llama3_70b"' + (state.model === 'llama3_70b' ? ' selected' : '') + '>Llama-3 70B (L=80, n_h=64)</option>' +
            '</select></div>' +
          '<div class="lab-field"><div class="lab-field-head"><label for="' + uid + '-s4">上下文长度 S</label></div>' +
            '<select id="' + uid + '-s4" data-control="seqLen">' +
              '<option value="4096"' + (state.seqLen === 4096 ? ' selected' : '') + '>4K (4,096)</option>' +
              '<option value="32768"' + (state.seqLen === 32768 ? ' selected' : '') + '>32K (32,768)</option>' +
              '<option value="131072"' + (state.seqLen === 131072 ? ' selected' : '') + '>128K (131,072)</option>' +
            '</select></div>' +
          '<div class="lab-field"><div class="lab-field-head"><label for="' + uid + '-dc">MLA 潜空间维度 d_c</label><span class="lab-value" data-out="d_c">' + state.d_c + '</span></div>' +
            '<input id="' + uid + '-dc" type="range" min="256" max="1024" step="64" value="' + state.d_c + '" data-control="d_c"></div>' +
          '<div class="lab-field"><div class="lab-field-head"><label for="' + uid + '-nkv">对照 GQA KV 头数</label><span class="lab-value" data-out="numKvHeads">' + state.numKvHeads + '</span></div>' +
            '<input id="' + uid + '-nkv" type="range" min="2" max="32" step="2" value="' + state.numKvHeads + '" data-control="numKvHeads"></div>';
      } else if (state.subtab === 'rope') {
        slotControls.innerHTML =
          '<div class="lab-field"><div class="lab-field-head"><label for="' + uid + '-base">RoPE 基频 b</label></div>' +
            '<select id="' + uid + '-base" data-control="ropeBase">' +
              '<option value="10000"' + (state.ropeBase === 10000 ? ' selected' : '') + '>10,000 (经典/YaRN 基准)</option>' +
              '<option value="100000"' + (state.ropeBase === 100000 ? ' selected' : '') + '>100,000</option>' +
              '<option value="500000"' + (state.ropeBase === 500000 ? ' selected' : '') + '>500,000 (Llama-3)</option>' +
              '<option value="1000000"' + (state.ropeBase === 1000000 ? ' selected' : '') + '>1,000,000 (Qwen/长上下文)</option>' +
            '</select></div>' +
          '<div class="lab-field"><div class="lab-field-head"><label for="' + uid + '-scale">外推倍数 s</label><span class="lab-value" data-out="yarnScale">' + state.yarnScale + '×</span></div>' +
            '<input id="' + uid + '-scale" type="range" min="1" max="16" step="1" value="' + state.yarnScale + '" data-control="yarnScale"></div>' +
          '<div class="lab-field"><div class="lab-field-head"><label for="' + uid + '-orig">原始窗口 L_orig</label></div>' +
            '<select id="' + uid + '-orig" data-control="origMaxLen">' +
              '<option value="4096"' + (state.origMaxLen === 4096 ? ' selected' : '') + '>4,096</option>' +
              '<option value="8192"' + (state.origMaxLen === 8192 ? ' selected' : '') + '>8,192</option>' +
              '<option value="32768"' + (state.origMaxLen === 32768 ? ' selected' : '') + '>32,768</option>' +
            '</select></div>' +
          '<div class="lab-field"><div class="lab-field-head"><label for="' + uid + '-delta">局部探测偏移 Δm</label><span class="lab-value" data-out="probeDelta">' + state.probeDelta + '</span></div>' +
            '<input id="' + uid + '-delta" type="range" min="1" max="64" step="1" value="' + state.probeDelta + '" data-control="probeDelta"></div>';
      } else {
        slotControls.innerHTML =
          '<div class="lab-field"><div class="lab-field-head"><label for="' + uid + '-ne">路由专家数 E</label><span class="lab-value" data-out="numExperts">' + state.numExperts + '</span></div>' +
            '<input id="' + uid + '-ne" type="range" min="4" max="16" step="2" value="' + state.numExperts + '" data-control="numExperts"></div>' +
          '<div class="lab-field"><div class="lab-field-head"><label for="' + uid + '-gamma">动态偏置步长 γ</label><span class="lab-value" data-out="gamma">' + state.gamma.toFixed(3) + '</span></div>' +
            '<input id="' + uid + '-gamma" type="range" min="0.001" max="0.025" step="0.001" value="' + state.gamma + '" data-control="gamma"></div>' +
          '<div class="lab-field"><div class="lab-field-head"><label for="' + uid + '-alpha">Aux-Loss 权重 α</label><span class="lab-value" data-out="auxAlpha">' + state.auxAlpha.toFixed(2) + '</span></div>' +
            '<input id="' + uid + '-alpha" type="range" min="0.01" max="0.20" step="0.01" value="' + state.auxAlpha + '" data-control="auxAlpha"></div>' +
          '<div class="lab-field"><div class="lab-field-head"><label for="' + uid + '-step">观测训练步数 Step</label><span class="lab-value" data-out="inspectStep">' + state.inspectStep + ' / 60</span></div>' +
            '<input id="' + uid + '-step" type="range" min="1" max="60" step="1" value="' + state.inspectStep + '" data-control="inspectStep"></div>';
      }
    }

    function buildAttnSvg(attn) {
      var W = 680;
      var H = 232;
      var rows = attn.rows;
      var maxAi = 0;
      for (var i = 0; i < rows.length; i++) {
        if (rows[i].arithmeticIntensity > maxAi) maxAi = rows[i].arithmeticIntensity;
      }
      var bars = '';
      for (var r = 0; r < rows.length; r++) {
        var row = rows[r];
        var y = 44 + r * 34;
        var bw = Math.max(8, (Math.log(row.arithmeticIntensity + 1) / Math.log(maxAi + 1)) * 240);
        var color = row.id.indexOf('absorbed') !== -1 || row.id === 'flashmla_fp8'
          ? 'var(--diag-green-stroke)'
          : (row.id === 'mla_naive' ? 'var(--diag-coral-stroke)' : 'var(--diag-blue-stroke)');
        bars +=
          '<text x="16" y="' + (y + 16) + '" font-size="12.5" font-weight="600" fill="var(--diag-ink)">' + esc(row.label) + '</text>' +
          '<rect x="176" y="' + y + '" width="' + bw.toFixed(1) + '" height="22" rx="3" fill="' + color + '" opacity="0.85"/>' +
          '<text x="664" y="' + (y + 16) + '" text-anchor="end" font-size="12.5" font-family="var(--font-mono)" fill="var(--diag-ink)">AI=' + fmtNum(row.arithmeticIntensity, 2) + ' · ' + fmtNum(row.hbmReadGBTotal, 2) + ' GB</text>';
      }
      var svg = '<svg class="tech-diagram" viewBox="0 0 ' + W + ' ' + H + '" style="min-width:620px;" role="img" aria-label="MHA、GQA 与 MLA 矩阵吸收解码算术强度对比柱状图">' +
        '<rect x="0" y="0" width="' + W + '" height="' + H + '" fill="var(--diag-bg)"/>' +
        '<text x="16" y="25" font-size="13" font-weight="700" fill="var(--diag-ink)">Decode Attention 算术强度（FLOPs/Byte, 对数长度）与单步总 HBM 读取量（S=' + fmtInt(attn.seqLen) + '）</text>' +
        bars +
        '</svg>';
      var mhaAi = attn.byId && attn.byId.mha ? attn.byId.mha.arithmeticIntensity : 1.0;
      var mlaAbsAi = attn.byId && attn.byId.mla_absorbed_bf16 ? attn.byId.mla_absorbed_bf16.arithmeticIntensity : 0;
      var flashMlaAi = attn.byId && attn.byId.flashmla_fp8 ? attn.byId.flashmla_fp8.arithmeticIntensity : 0;
      return wrapSvg(svg, '权重吸收将 W_UK 与 W_UV 离线折叠进 Q 与输出投影，使当前模型 MLA 解码算术强度从 MHA 的 ' + fmtNum(mhaAi, 1) + ' 跃升至 ' + fmtNum(mlaAbsAi, 1) + '（BF16）/ ' + fmtNum(flashMlaAi, 1) + '（FlashMLA FP8）FLOPs/B！');
    }

    function buildRopeSvg(ry) {
      var W = 680;
      var H = 272;
      /* Left panel: YaRN Ramp gamma(r_i), x=[48..316] */
      var lx = 48, lw = 268, ty = 50, ph = 158;
      var plotTop = ty + 8, plotBot = ty + ph - 8, innerH = plotBot - plotTop;
      var rampPts = [];
      var dims = ry.dims;
      for (var i = 0; i < dims.length; i++) {
        var px = lx + (i / Math.max(1, dims.length - 1)) * lw;
        var py = plotBot - dims[i].rampGamma * innerH;
        rampPts.push(px.toFixed(1) + ',' + py.toFixed(1));
      }
      var leftYTicks = [1.0, 0.5, 0.0];
      var leftYGrid = '';
      for (var lyi = 0; lyi < leftYTicks.length; lyi++) {
        var lyVal = leftYTicks[lyi];
        var lgy = plotBot - lyVal * innerH;
        leftYGrid += '<line x1="' + lx + '" y1="' + lgy.toFixed(1) + '" x2="' + (lx + lw) + '" y2="' + lgy.toFixed(1) + '" stroke="var(--border)" stroke-width="1" stroke-dasharray="3,3"/>' +
          '<text x="' + (lx - 6) + '" y="' + (lgy + 4).toFixed(1) + '" text-anchor="end" font-size="12" fill="var(--diag-ink-muted)">' + lyVal.toFixed(1) + '</text>';
      }
      /* Right panel: Dot-Product Decay sim(Delta m), x=[386..654] */
      var rx = 386, rw = 268;
      var curve = ry.decayCurve;
      var maxD = 256;
      function rxOf(d) { return rx + (d / maxD) * rw; }
      function ryOf(v) { return plotBot - ((v + 0.2) / 1.2) * innerH; }
      var rightYTicks = [1.0, 0.5, 0.0];
      var rightYGrid = '';
      for (var ryi = 0; ryi < rightYTicks.length; ryi++) {
        var ryVal = rightYTicks[ryi];
        var rgy = ryOf(ryVal);
        rightYGrid += '<line x1="' + rx + '" y1="' + rgy.toFixed(1) + '" x2="' + (rx + rw) + '" y2="' + rgy.toFixed(1) + '" stroke="var(--border)" stroke-width="1" stroke-dasharray="3,3"/>' +
          '<text x="' + (rx - 6) + '" y="' + (rgy + 4).toFixed(1) + '" text-anchor="end" font-size="12" fill="var(--diag-ink-muted)">' + ryVal.toFixed(1) + '</text>';
      }
      var origPts = [], piPts = [], yarnPts = [];
      for (var j = 0; j < curve.length; j++) {
        var c = curve[j];
        origPts.push(rxOf(c.delta).toFixed(1) + ',' + ryOf(c.orig).toFixed(1));
        piPts.push(rxOf(c.delta).toFixed(1) + ',' + ryOf(c.pi).toFixed(1));
        yarnPts.push(rxOf(c.delta).toFixed(1) + ',' + ryOf(c.yarn).toFixed(1));
      }

      var svg = '<svg class="tech-diagram" viewBox="0 0 ' + W + ' ' + H + '" style="min-width:620px;" role="img" aria-label="YaRN NTK-by-parts 频率分段斜坡图与点积衰减对比图">' +
        '<rect x="0" y="0" width="' + W + '" height="' + H + '" fill="var(--diag-bg)"/>' +
        '<text x="' + lx + '" y="22" font-size="13" font-weight="700" fill="var(--diag-ink)">YaRN 分段斜坡 γ(r_i)（高频保持 → 低频插值）</text>' +
        '<text x="' + lx + '" y="41" font-size="12.5" font-weight="600" fill="var(--ok)">高频 γ=1 (' + ry.bandCounts.highFreqUntouched + '维)</text>' +
        '<text x="' + (lx + lw) + '" y="41" text-anchor="end" font-size="12.5" font-weight="600" fill="var(--track-agent)">低频 γ=0 (' + ry.bandCounts.lowFreqInterpolated + '维)</text>' +
        '<rect x="' + lx + '" y="' + ty + '" width="' + lw + '" height="' + ph + '" fill="var(--diag-slate)" opacity="0.35" stroke="var(--border)"/>' +
        leftYGrid +
        '<polyline fill="none" stroke="var(--diag-green-stroke)" stroke-width="2.5" points="' + rampPts.join(' ') + '"/>' +
        '<text x="' + (lx + lw / 2) + '" y="' + (ty + ph + 22) + '" text-anchor="middle" font-size="12.5" fill="var(--diag-ink-muted)">旋转维对索引 i (0 → ' + (dims.length - 1) + ')</text>' +

        '<text x="' + rx + '" y="22" font-size="13" font-weight="700" fill="var(--diag-ink)">局部相对位置点积衰减 sim(Δm)</text>' +
        '<rect x="' + rx + '" y="' + ty + '" width="' + rw + '" height="' + ph + '" fill="var(--diag-slate)" opacity="0.35" stroke="var(--border)"/>' +
        rightYGrid +
        '<polyline fill="none" stroke="var(--diag-coral-stroke)" stroke-width="2" stroke-dasharray="5,3" points="' + piPts.join(' ') + '"/>' +
        '<polyline fill="none" stroke="var(--diag-blue-stroke)" stroke-width="2.5" points="' + origPts.join(' ') + '"/>' +
        '<polyline fill="none" stroke="var(--diag-green-stroke)" stroke-width="2.2" points="' + yarnPts.join(' ') + '"/>' +
        '<text x="' + (rx + rw / 2) + '" y="' + (ty + ph + 22) + '" text-anchor="middle" font-size="12.5" fill="var(--diag-ink-muted)">相对偏移 Δm (0 → 256)</text>' +
        '<text x="16" y="' + (H - 10) + '" font-size="12.5" fill="var(--diag-ink-muted)">右图曲线：■ 蓝色 原始 RoPE   ■ 绿色 YaRN（贴合原始局部锐度）   ┄ 珊瑚 朴素 PI（局部严重模糊）</text>' +
        '</svg>';
      return wrapSvg(svg, '在 Δm=' + ry.probeAtDelta.delta + ' 处：原始 RoPE=' + fmtNum(ry.probeAtDelta.orig, 4) + '，YaRN=' + fmtNum(ry.probeAtDelta.yarn, 4) + '（保持局部区分度），朴素 PI=' + fmtNum(ry.probeAtDelta.pi, 4) + '。');
    }

    function buildMoeSvg(moe) {
      var W = 680;
      var H = 268;
      var lx = 48, lw = 285, ty = 44, ph = 166;
      var maxY = Math.max(4.2, moe.numExperts / moe.topK + 0.2);
      var steps = moe.steps;
      var plotTop = ty + 10;
      var idealY = ty + ph - 20;
      function xOf(st) { return lx + ((st - 1) / Math.max(1, steps - 1)) * lw; }
      function yOf(val) {
        var clamped = Math.max(1.0, Math.min(maxY, val));
        return idealY - ((clamped - 1.0) / Math.max(0.5, maxY - 1.0)) * (idealY - plotTop);
      }

      function poly(hist) {
        return hist.map(function (h) { return xOf(h.step).toFixed(1) + ',' + yOf(h.maxAvgRatio).toFixed(1); }).join(' ');
      }
      var curIdx = Math.min(steps - 1, Math.max(0, state.inspectStep - 1));
      var curX = xOf(curIdx + 1);
      var midVal = (1.0 + maxY) / 2;
      var moeYTicks = [1.0, midVal, maxY];
      var moeYGrid = '';
      for (var myi = 0; myi < moeYTicks.length; myi++) {
        var mv = moeYTicks[myi];
        var mgy = yOf(mv);
        if (myi > 0) {
          moeYGrid += '<line x1="' + lx + '" y1="' + mgy.toFixed(1) + '" x2="' + (lx + lw) + '" y2="' + mgy.toFixed(1) + '" stroke="var(--border)" stroke-width="1" stroke-dasharray="3,3"/>';
        }
        moeYGrid += '<text x="' + (lx - 6) + '" y="' + (mgy + 4).toFixed(1) + '" text-anchor="end" font-size="12" fill="var(--diag-ink-muted)">' + mv.toFixed(1) + '×</text>';
      }

      /* Right panel: Per-expert load bars at inspectStep (Aux-Loss-Free vs None) */
      var rx = 382, rw = 274;
      var loadsFree = moe.modes.aux_loss_free.history[curIdx].loads;
      var maxLoad = moe.avgLoadPerExpert * maxY;
      var slotW = (rw - 16) / moe.numExperts;
      var barW = Math.max(2, slotW - (moe.numExperts > 16 ? 1 : 4));
      var tickStep = moe.numExperts <= 10
        ? 1
        : Math.max(2, Math.ceil((moe.numExperts >= 100 ? 40 : 32) / slotW));
      var avgBarY = ty + ph - (moe.avgLoadPerExpert / maxLoad) * ph;
      var bars = '';
      for (var e = 0; e < moe.numExperts; e++) {
        var bh = Math.max(4, (loadsFree[e] / maxLoad) * ph);
        var bx = rx + 10 + e * slotW;
        var by = ty + ph - bh;
        bars += '<rect x="' + bx.toFixed(1) + '" y="' + by.toFixed(1) + '" width="' + barW.toFixed(1) + '" height="' + bh.toFixed(1) + '" rx="2" fill="var(--diag-green-stroke)" opacity="0.85"/>';
        if (moe.numExperts <= 10 || (e % tickStep === 0 && (moe.numExperts - 1 - e) >= tickStep) || e === moe.numExperts - 1) {
          bars += '<text x="' + (bx + barW / 2).toFixed(1) + '" y="' + (ty + ph + 16) + '" text-anchor="middle" font-size="12.5" fill="var(--diag-ink-muted)">E' + e + '</text>';
        }
      }

      var svg = '<svg class="tech-diagram" viewBox="0 0 ' + W + ' ' + H + '" style="min-width:620px;" role="img" aria-label="MoE 三种负载均衡收敛曲线与各专家实时负载分布图">' +
        '<rect x="0" y="0" width="' + W + '" height="' + H + '" fill="var(--diag-bg)"/>' +
        '<text x="' + lx + '" y="24" font-size="13" font-weight="700" fill="var(--diag-ink)">最大/平均负载比 (max/avg) 演进曲线</text>' +
        '<rect x="' + lx + '" y="' + ty + '" width="' + lw + '" height="' + ph + '" fill="var(--diag-slate)" opacity="0.35" stroke="var(--border)"/>' +
        moeYGrid +
        '<line x1="' + lx + '" y1="' + idealY.toFixed(1) + '" x2="' + (lx + lw) + '" y2="' + idealY.toFixed(1) + '" stroke="var(--diag-line)" stroke-width="1.2" stroke-dasharray="4,3"/>' +
        '<line x1="' + curX.toFixed(1) + '" y1="' + ty + '" x2="' + curX.toFixed(1) + '" y2="' + (ty + ph) + '" stroke="var(--accent)" stroke-width="1.2" stroke-dasharray="3,3"/>' +
        '<polyline fill="none" stroke="var(--danger)" stroke-width="2.2" points="' + poly(moe.modes.none.history) + '"/>' +
        '<polyline fill="none" stroke="var(--diag-amber-stroke)" stroke-width="2.2" points="' + poly(moe.modes.aux_loss.history) + '"/>' +
        '<polyline fill="none" stroke="var(--diag-green-stroke)" stroke-width="2.6" points="' + poly(moe.modes.aux_loss_free.history) + '"/>' +
        '<text x="' + (lx + lw - 6) + '" y="' + (idealY + 15).toFixed(1) + '" text-anchor="end" font-size="12.5" fill="var(--diag-ink-muted)">理想 1.0×</text>' +
        '<text x="' + (lx + lw / 2) + '" y="' + (ty + ph + 24) + '" text-anchor="middle" font-size="12.5" fill="var(--diag-ink-muted)">训练步数 Step (1 → ' + steps + ')</text>' +

        '<text x="' + rx + '" y="24" font-size="13" font-weight="700" fill="var(--diag-ink)">Aux-Loss-Free 各专家负载 (Step ' + (curIdx + 1) + ')</text>' +
        '<rect x="' + rx + '" y="' + ty + '" width="' + rw + '" height="' + ph + '" fill="var(--diag-slate)" opacity="0.35" stroke="var(--border)"/>' +
        bars +
        '<line x1="' + rx + '" y1="' + avgBarY.toFixed(1) + '" x2="' + (rx + rw) + '" y2="' + avgBarY.toFixed(1) + '" stroke="var(--diag-blue-stroke)" stroke-width="1.5" stroke-dasharray="4,3"/>' +
        '<text x="16" y="' + (H - 10) + '" font-size="12.5" fill="var(--diag-ink-muted)">左图：■ 红色 无均衡坍缩   ■ 琥珀 Aux-Loss（有梯度干扰）   ■ 绿色 Aux-Loss-Free（零干扰收敛）</text>' +
        '</svg>';
      return wrapSvg(svg, '动态偏置更新 b_i ← b_i + γ·sign(c̄ − c_i) 仅作用于 Top-K 选路，不污染反向语言模型梯度；调大 γ ≥ 0.015 可观察过冲振荡现象。');
    }

    function update() {
      var res = CE.calcAttentionRoPEMoE({
        model: state.model,
        seqLen: state.seqLen,
        numKvHeads: state.numKvHeads,
        d_c: state.d_c,
        ropeBase: state.ropeBase,
        yarnScale: state.yarnScale,
        origMaxLen: state.origMaxLen,
        probeDelta: state.probeDelta,
        numExperts: state.numExperts,
        topK: state.topK,
        gamma: state.gamma,
        auxAlpha: state.auxAlpha,
        steps: 60
      });

      if (state.subtab === 'attention') {
        var a = res.attention;
        var mlaB = a.byId.mla_absorbed_bf16;
        var fmla = a.byId.flashmla_fp8;
        slotMetrics.innerHTML = renderMetricsStrip([
          { label: 'MLA BF16 单 Token KV', value: fmtInt(mlaB.kvBytesPerToken) + ' B/tok', sub: fmtInt(mlaB.kvBytesPerLayerPerTok) + ' B/层', tone: 'info', attr: 'data-metric="mla-kv"' },
          { label: 'MLA 压缩比 vs MHA', value: fmtNum(mlaB.compressionVsMha, 2) + '×', sub: 'FlashMLA FP8 达 ' + fmtNum(fmla.compressionVsMha, 2) + '×', tone: 'ok', attr: 'data-metric="mla-comp"' },
          { label: 'MLA 矩阵吸收 AI (BF16)', value: fmtNum(mlaB.arithmeticIntensity, 2) + ' FLOPs/B', sub: 'MHA 仅 ' + fmtNum(a.byId.mha.arithmeticIntensity, 2) + ' FLOPs/B', tone: 'ok', attr: 'data-metric="mla-ai"' },
          { label: 'FlashMLA 吸收 AI (FP8)', value: fmtNum(fmla.arithmeticIntensity, 2) + ' FLOPs/B', sub: 'GQA-' + a.numKvHeadsGqa + ' 为 ' + fmtNum(a.byId.gqa.arithmeticIntensity, 2), tone: 'info', attr: 'data-metric="fmla-ai"' }
        ]);
        slotViz.innerHTML = buildAttnSvg(a);
        slotTable.innerHTML =
          '<div class="data-table-wrap" style="margin:12px 0 6px;"><table class="data-table">' +
            '<thead><tr><th>解码机制</th><th class="num">KV B/层/tok</th><th class="num">全层总读取 (GB)</th><th class="num">总计算 (GFLOPs)</th><th class="num">算术强度 AI</th></tr></thead>' +
            '<tbody>' + a.rows.map(function (r) {
              return '<tr><td>' + esc(r.label) + '</td><td class="num">' + fmtInt(r.kvBytesPerLayerPerTok) + '</td><td class="num">' + fmtNum(r.hbmReadGBTotal, 3) + '</td><td class="num">' + fmtNum(r.decodeGFlopsTotal, 1) + '</td><td class="num">' + fmtNum(r.arithmeticIntensity, 2) + '</td></tr>';
            }).join('') + '</tbody></table></div>';
        slotWarnings.innerHTML = '';
      } else if (state.subtab === 'rope') {
        var ry = res.ropeYarn;
        slotMetrics.innerHTML = renderMetricsStrip([
          { label: '高频保持维对 (γ=1)', value: String(ry.bandCounts.highFreqUntouched) + ' 维', sub: 'r_i > β=32，零失真保留局部语法', tone: 'ok', attr: 'data-metric="yarn-high"' },
          { label: '过渡斜坡维对 (0<γ<1)', value: String(ry.bandCounts.rampTransition) + ' 维', sub: 'α=1 ≤ r_i ≤ β=32 平滑插值', tone: 'info', attr: 'data-metric="yarn-ramp"' },
          { label: '低频插值维对 (γ=0)', value: String(ry.bandCounts.lowFreqInterpolated) + ' 维', sub: 'r_i < α=1，按 s=' + ry.scale + '× 扩展', tone: 'info', attr: 'data-metric="yarn-low"' },
          { label: '注意力温度 √(1/t)', value: fmtNum(ry.tempScale, 4), sub: '目标窗口 ' + fmtInt(ry.extendedMaxLen) + ' tok', tone: 'ok', attr: 'data-metric="yarn-temp"' }
        ]);
        slotViz.innerHTML = buildRopeSvg(ry);
        slotTable.innerHTML =
          '<div class="data-table-wrap" style="margin:12px 0 6px;"><table class="data-table">' +
            '<thead><tr><th>位置编码方案</th><th class="num">偏移 Δm=' + ry.probeAtDelta.delta + ' 点积</th><th class="num">与原始 RoPE 偏差</th><th>工程特征</th></tr></thead>' +
            '<tbody>' +
              '<tr><td>原始 RoPE (基准)</td><td class="num">' + fmtNum(ry.probeAtDelta.orig, 4) + '</td><td class="num">0.0000</td><td>超出 L_orig 后外推崩溃</td></tr>' +
              '<tr><td>YaRN NTK-by-parts</td><td class="num">' + fmtNum(ry.probeAtDelta.yarn, 4) + '</td><td class="num">' + fmtNum(Math.abs(ry.probeAtDelta.yarn - ry.probeAtDelta.orig), 4) + '</td><td>高频不插值，保持局部锐度</td></tr>' +
              '<tr><td>朴素位置插值 (PI)</td><td class="num">' + fmtNum(ry.probeAtDelta.pi, 4) + '</td><td class="num">' + fmtNum(Math.abs(ry.probeAtDelta.pi - ry.probeAtDelta.orig), 4) + '</td><td>全部维度压缩导致近距模糊</td></tr>' +
            '</tbody></table></div>';
        slotWarnings.innerHTML = '';
      } else {
        var moe = res.moeRouting;
        var idx = Math.min(moe.steps - 1, Math.max(0, state.inspectStep - 1));
        var nVal = moe.modes.none.history[idx].maxAvgRatio;
        var aVal = moe.modes.aux_loss.history[idx].maxAvgRatio;
        var fVal = moe.modes.aux_loss_free.history[idx].maxAvgRatio;
        slotMetrics.innerHTML = renderMetricsStrip([
          { label: '初始偏斜 (Step 1)', value: fmtNum(moe.initialMaxAvgRatio, 2) + '×', sub: 'E=' + moe.numExperts + ', top-k=' + moe.topK, tone: 'warn', attr: 'data-metric="moe-init"' },
          { label: '无均衡 (Step ' + (idx + 1) + ')', value: fmtNum(nVal, 2) + '×', sub: '路由坍缩至热点专家', tone: 'danger', attr: 'data-metric="moe-none"' },
          { label: 'Aux-Loss (Step ' + (idx + 1) + ')', value: fmtNum(aVal, 2) + '×', sub: 'LM 梯度干扰=' + fmtNum(moe.modes.aux_loss.lmGradientInterference, 4), tone: 'warn', attr: 'data-metric="moe-aux"' },
          { label: 'Aux-Loss-Free (Step ' + (idx + 1) + ')', value: fmtNum(fVal, 2) + '×', sub: 'LM 梯度干扰 = 0.0000', tone: fVal <= 1.25 ? 'ok' : 'warn', attr: 'data-metric="moe-free"' }
        ]);
        slotViz.innerHTML = buildMoeSvg(moe);
        slotTable.innerHTML = '';
        var moeWarns = [];
        if (state.gamma >= 0.015) {
          moeWarns.push({ code: 'gamma_overshoot', severity: 'warn', message: '步长 γ=' + state.gamma.toFixed(3) + ' 过大触发 Bang-Bang 过冲振荡，DeepSeek-V3 论文推荐小步长 γ ≈ 0.001–0.003。' });
        }
        slotWarnings.innerHTML = renderWarnings(moeWarns);
      }
    }

    function onEvent(ev) {
      var t = ev.target;
      if (!t) return;
      if (t.hasAttribute('data-subtab')) {
        state.subtab = t.getAttribute('data-subtab');
        renderControlsForTab();
        update();
        return;
      }
      if (ev.type === 'click') return;
      var ctrl = t.getAttribute('data-control');
      if (!ctrl) return;
      if (ctrl === 'model') state.model = t.value;
      else state[ctrl] = Number(t.value);
      var outEl = slotControls.querySelector('[data-out="' + ctrl + '"]');
      if (outEl) {
        if (ctrl === 'yarnScale') outEl.textContent = state.yarnScale + '×';
        else if (ctrl === 'gamma') outEl.textContent = state.gamma.toFixed(3);
        else if (ctrl === 'auxAlpha') outEl.textContent = state.auxAlpha.toFixed(2);
        else if (ctrl === 'inspectStep') outEl.textContent = state.inspectStep + ' / 60';
        else outEl.textContent = String(state[ctrl]);
      }
      update();
    }

    var detachTabKb = attachTablistKeyboard(tablistEl, '[data-subtab]', function (btn) {
      state.subtab = btn.getAttribute('data-subtab');
      renderControlsForTab();
      update();
    });
    root.addEventListener('click', onEvent);
    root.addEventListener('input', onEvent);
    root.addEventListener('change', onEvent);
    renderControlsForTab();
    update();

    var cleaned = false;
    return function cleanupCalc4() {
      if (cleaned) return;
      cleaned = true;
      detachTabKb();
      root.removeEventListener('click', onEvent);
      root.removeEventListener('input', onEvent);
      root.removeEventListener('change', onEvent);
    };
  }

  /* ------------------------------------------------------------------------
     LAB 5: calc-5 — Reasoning RL Dynamics (GRPO / Dr.GRPO / DAPO / GSPO)
     ------------------------------------------------------------------------ */
  function mountCalc5(container, opts) {
    var uid = nextUid();
    var options = opts || {};
    var inHub = options.chapterId === 'labs';

    function cloneRollouts(list) {
      return list.map(function (r) {
        return { id: r.id, reward: r.reward, length: r.length, baseRatio: r.baseRatio, outlierCount: r.outlierCount, outlierRatio: r.outlierRatio };
      });
    }

    var PRESET_GROUPS = {
      mixed: [
        { id: 'o1', reward: 1, length: 200, baseRatio: 1.02, outlierCount: 0, outlierRatio: 1.80 },
        { id: 'o2', reward: 0, length: 100, baseRatio: 1.02, outlierCount: 0, outlierRatio: 1.80 },
        { id: 'o3', reward: 0, length: 500, baseRatio: 1.02, outlierCount: 0, outlierRatio: 1.80 },
        { id: 'o4', reward: 0, length: 1000, baseRatio: 1.02, outlierCount: 5, outlierRatio: 1.80 }
      ],
      all_zero: [
        { id: 'o1', reward: 0, length: 200, baseRatio: 1.02, outlierCount: 0, outlierRatio: 1.80 },
        { id: 'o2', reward: 0, length: 100, baseRatio: 1.02, outlierCount: 0, outlierRatio: 1.80 },
        { id: 'o3', reward: 0, length: 500, baseRatio: 1.02, outlierCount: 0, outlierRatio: 1.80 },
        { id: 'o4', reward: 0, length: 1000, baseRatio: 1.02, outlierCount: 5, outlierRatio: 1.80 }
      ],
      all_one: [
        { id: 'o1', reward: 1, length: 200, baseRatio: 1.02, outlierCount: 0, outlierRatio: 1.80 },
        { id: 'o2', reward: 1, length: 100, baseRatio: 1.02, outlierCount: 0, outlierRatio: 1.80 },
        { id: 'o3', reward: 1, length: 500, baseRatio: 1.02, outlierCount: 0, outlierRatio: 1.80 },
        { id: 'o4', reward: 1, length: 1000, baseRatio: 1.02, outlierCount: 5, outlierRatio: 1.80 }
      ],
      moe_spike: [
        { id: 'o1', reward: 1, length: 200, baseRatio: 1.02, outlierCount: 2, outlierRatio: 2.20 },
        { id: 'o2', reward: 0, length: 150, baseRatio: 1.02, outlierCount: 0, outlierRatio: 1.80 },
        { id: 'o3', reward: 0, length: 600, baseRatio: 1.02, outlierCount: 6, outlierRatio: 2.40 },
        { id: 'o4', reward: 0, length: 1000, baseRatio: 1.02, outlierCount: 20, outlierRatio: 2.50 }
      ]
    };

    var state = {
      rollouts: cloneRollouts(PRESET_GROUPS.mixed),
      maxGenLen: 1000,
      epsHighDapo: 0.28,
      o4Outliers: 5,
      o4SpikeRatio: 1.80
    };

    container.innerHTML =
      '<div class="lab-card" data-lab-widget="calc-5">' +
        '<div class="lab-header">' +
          '<p class="lab-title"><span class="lab-badge">LAB 5</span><span>推理 RL（GRPO/DAPO/Dr.GRPO/GSPO）动力学实验室</span></p>' +
          '<div class="lab-presets">' + renderHeaderLink('calc-5', 'b4', inHub) + '</div>' +
        '</div>' +
        renderDisclaimerBar('总体标准差 ddof=0 · GRPO 10× 长度偏差 vs Dr.GRPO 统一惩罚 · GSPO 序列级几何平均') +
        '<div class="lab-controls">' +
          '<div class="lab-field" style="grid-column:1 / -1;">' +
            '<div class="lab-field-head"><span>组采样场景预设</span><span class="lab-value" data-out="group-tag"></span></div>' +
            '<div class="lab-presets">' +
              '<button type="button" class="lab-btn" data-preset="mixed">混合组 r=[1,0,0,0]</button>' +
              '<button type="button" class="lab-btn" data-preset="all_zero">全错退化 [0,0,0,0]</button>' +
              '<button type="button" class="lab-btn" data-preset="all_one">全对退化 [1,1,1,1]</button>' +
              '<button type="button" class="lab-btn" data-preset="moe_spike">MoE 路由漂移冲击</button>' +
            '</div>' +
          '</div>' +
          '<div class="lab-field" style="grid-column:1 / -1;">' +
            '<div class="lab-field-head"><span>编辑 4 条 Rollout 奖励 (0/1) 与生成长度 |o_i|</span></div>' +
            '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,155px),1fr));gap:8px;" data-slot="rollout-editors"></div>' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-cmax">Dr.GRPO 常数分母 C</label><span class="lab-value" data-out="maxGenLen">1000</span></div>' +
            '<input id="' + uid + '-cmax" type="range" min="200" max="4000" step="100" value="1000" data-control="maxGenLen">' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-eps">DAPO Clip-Higher ε_high</label><span class="lab-value" data-out="epsHighDapo">0.28</span></div>' +
            '<input id="' + uid + '-eps" type="range" min="0.20" max="0.40" step="0.02" value="0.28" data-control="epsHighDapo">' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-m4">o4 MoE 离群 Token 数 m_4</label><span class="lab-value" data-out="o4Outliers">5</span></div>' +
            '<input id="' + uid + '-m4" type="range" min="0" max="50" step="1" value="5" data-control="o4Outliers">' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-rho4">o4 离群采样比 ρ_outlier</label><span class="lab-value" data-out="o4SpikeRatio">1.80</span></div>' +
            '<input id="' + uid + '-rho4" type="range" min="1.02" max="3.00" step="0.02" value="1.80" data-control="o4SpikeRatio">' +
          '</div>' +
        '</div>' +
        '<div data-slot="metrics"></div>' +
        '<div class="lab-viz" data-slot="viz"></div>' +
        '<div style="padding:0 18px 14px;background:var(--surface);" data-slot="table"></div>' +
        '<div class="lab-warnings" data-slot="warnings"></div>' +
      '</div>';

    var root = container.querySelector('.lab-card');
    var slotEditors = root.querySelector('[data-slot="rollout-editors"]');
    var slotMetrics = root.querySelector('[data-slot="metrics"]');
    var slotViz = root.querySelector('[data-slot="viz"]');
    var slotTable = root.querySelector('[data-slot="table"]');
    var slotWarnings = root.querySelector('[data-slot="warnings"]');

    function renderRolloutEditors() {
      var html = '';
      for (var i = 0; i < state.rollouts.length; i++) {
        var r = state.rollouts[i];
        html += '<div style="display:flex;align-items:center;gap:6px;padding:6px 8px;border:1px solid var(--border);border-radius:var(--radius-sm);background:var(--surface-2);">' +
          '<span style="font-family:var(--font-mono);font-size:12px;font-weight:700;color:var(--text-2);">' + esc(r.id) + '</span>' +
          '<button type="button" class="lab-btn" data-toggle-reward="' + i + '" aria-pressed="' + (r.reward > 0.5 ? 'true' : 'false') + '" style="height:26px;padding:0 8px;font-size:12px;">r=' + r.reward + '</button>' +
          '<label for="' + uid + '-len-' + i + '" class="sr-only">' + esc(r.id) + ' 长度</label>' +
          '<input id="' + uid + '-len-' + i + '" type="number" min="10" max="10000" step="50" value="' + r.length + '" data-rollout-len="' + i + '" style="height:26px;width:74px;padding:0 6px;font-size:12px;">' +
          '</div>';
      }
      slotEditors.innerHTML = html;
    }

    function buildRlSvg(res) {
      var W = 680;
      var H = 250;
      /* Left panel: Per-Token Weight GRPO vs Dr.GRPO (signed horizontal bars around center line) */
      var lx = 18, zeroX = 222, halfW = 122;
      var maxAbsW = 0.001;
      for (var i = 0; i < res.rollouts.length; i++) {
        var gw = Math.abs(res.rollouts[i].grpo.perTokenWeight);
        var dw = Math.abs(res.rollouts[i].drGrpo.perTokenWeight);
        if (gw > maxAbsW) maxAbsW = gw;
        if (dw > maxAbsW) maxAbsW = dw;
      }

      var leftBars = '';
      for (var j = 0; j < res.rollouts.length; j++) {
        var ro = res.rollouts[j];
        var y = 48 + j * 44;
        var gVal = ro.grpo.perTokenWeight;
        var dVal = ro.drGrpo.perTokenWeight;
        var gW = (Math.abs(gVal) / maxAbsW) * halfW;
        var dW = (Math.abs(dVal) / maxAbsW) * halfW;
        var gBarW = Math.max(2, gW);
        var dBarW = Math.max(2, dW);
        var gX = gVal >= 0 ? zeroX : (zeroX - gBarW);
        var dX = dVal >= 0 ? zeroX : (zeroX - dBarW);

        leftBars +=
          '<text x="' + lx + '" y="' + (y + 18) + '" font-size="12.5" font-weight="600" fill="var(--diag-ink)">' + esc(ro.id) + ' (' + ro.length + ')</text>' +
          '<rect x="' + gX.toFixed(1) + '" y="' + y + '" width="' + gBarW.toFixed(1) + '" height="13" rx="2" fill="' + (gVal >= 0 ? 'var(--diag-green-stroke)' : 'var(--diag-coral-stroke)') + '"/>' +
          '<rect x="' + dX.toFixed(1) + '" y="' + (y + 15) + '" width="' + dBarW.toFixed(1) + '" height="13" rx="2" fill="var(--diag-blue-stroke)" opacity="0.82"/>';
      }

      /* Right panel: Importance Ratio (Token Max vs GSPO Seq Ratio s_i on o4) */
      var rx = 382, rw = 274, ty = 48, ph = 152;
      var o4 = res.rollouts[res.rollouts.length - 1];
      var rMax = Math.max(2.2, o4.gspo.tokenMaxRatio + 0.25);
      var rMin = Math.min(0.7, o4.gspo.tokenMaxRatio - 0.1, o4.gspo.seqRatio - 0.1);
      function ryOf(val) { return ty + ph - ((val - rMin) / (rMax - rMin)) * ph; }
      var y1 = ryOf(1.0);
      var yGrpoHi = ryOf(res.summary.grpoClipBounds[1]);
      var yDapoHi = ryOf(res.summary.dapoClipBounds[1]);
      var yTok = ryOf(o4.gspo.tokenMaxRatio);
      var ySeq = ryOf(o4.gspo.seqRatio);

      var svg = '<svg class="tech-diagram" viewBox="0 0 ' + W + ' ' + H + '" style="min-width:620px;" role="img" aria-label="GRPO 与 Dr.GRPO 单 Token 梯度权重对比及 GSPO 序列级比率稳定性对比图">' +
        '<rect x="0" y="0" width="' + W + '" height="' + H + '" fill="var(--diag-bg)"/>' +
        '<text x="18" y="26" font-size="13" font-weight="700" fill="var(--diag-ink)">单 Token 权重：GRPO (上) vs Dr.GRPO (下)</text>' +
        '<line x1="' + zeroX + '" y1="42" x2="' + zeroX + '" y2="216" stroke="var(--diag-line)" stroke-width="1.2"/>' +
        leftBars +
        '<text x="18" y="236" font-size="12.5" fill="var(--diag-ink-muted)">■ 珊瑚/绿 GRPO A_i/|o_i|   ■ 蓝 Dr.GRPO A_i/C（错答统一惩罚）</text>' +

        '<text x="' + rx + '" y="26" font-size="13" font-weight="700" fill="var(--diag-ink)">o4 采样比：Token 尖峰 vs GSPO 序列均值</text>' +
        '<rect x="' + rx + '" y="' + ty + '" width="' + rw + '" height="' + ph + '" fill="var(--diag-slate)" opacity="0.35" stroke="var(--border)"/>' +
        '<line x1="' + rx + '" y1="' + y1.toFixed(1) + '" x2="' + (rx + rw) + '" y2="' + y1.toFixed(1) + '" stroke="var(--diag-line)" stroke-dasharray="3,3"/>' +
        '<line x1="' + rx + '" y1="' + yGrpoHi.toFixed(1) + '" x2="' + (rx + rw) + '" y2="' + yGrpoHi.toFixed(1) + '" stroke="var(--diag-amber-stroke)" stroke-width="1.4" stroke-dasharray="4,3"/>' +
        '<line x1="' + rx + '" y1="' + yDapoHi.toFixed(1) + '" x2="' + (rx + rw) + '" y2="' + yDapoHi.toFixed(1) + '" stroke="var(--diag-blue-stroke)" stroke-width="1.4" stroke-dasharray="4,3"/>' +
        /* Token spike bar */
        '<rect x="' + (rx + 42) + '" y="' + Math.min(y1, yTok).toFixed(1) + '" width="56" height="' + Math.max(4, Math.abs(y1 - yTok)).toFixed(1) + '" rx="3" fill="var(--danger)" opacity="0.82"/>' +
        '<text x="' + (rx + 70) + '" y="' + (Math.min(y1, yTok) - 6).toFixed(1) + '" text-anchor="middle" font-size="12.5" font-weight="700" fill="var(--danger)">' + fmtNum(o4.gspo.tokenMaxRatio, 2) + '</text>' +
        '<text x="' + (rx + 70) + '" y="' + (ty + ph + 18) + '" text-anchor="middle" font-size="12.5" fill="var(--diag-ink)">Token 尖峰</text>' +
        /* GSPO seq ratio bar */
        '<rect x="' + (rx + 142) + '" y="' + Math.min(y1, ySeq).toFixed(1) + '" width="56" height="' + Math.max(4, Math.abs(y1 - ySeq)).toFixed(1) + '" rx="3" fill="var(--diag-green-stroke)" opacity="0.9"/>' +
        '<text x="' + (rx + 170) + '" y="' + (Math.min(y1, ySeq) - 6).toFixed(1) + '" text-anchor="middle" font-size="12.5" font-weight="700" fill="var(--ok)">' + fmtNum(o4.gspo.seqRatio, 5) + '</text>' +
        '<text x="' + (rx + 170) + '" y="' + (ty + ph + 18) + '" text-anchor="middle" font-size="12.5" fill="var(--diag-ink)">GSPO s_4(θ)</text>' +
        '<text x="' + (rx + rw - 4) + '" y="' + (yDapoHi - 5).toFixed(1) + '" text-anchor="end" font-size="12.5" font-weight="600" fill="var(--accent-ink)">DAPO ' + fmtNum(res.summary.dapoClipBounds[1], 2) + '</text>' +
        '<text x="' + (rx + rw - 4) + '" y="' + (yGrpoHi + 14).toFixed(1) + '" text-anchor="end" font-size="12.5" font-weight="600" fill="var(--warn)">GRPO ' + fmtNum(res.summary.grpoClipBounds[1], 2) + '</text>' +
        '</svg>';
      var rlCaption = res.groupStats.isDegenerate
        ? '当前为退化组（全对或全错，σ_r = 0），组内优势已安全归零且 DAPO 自动 SKIP 过滤；GSPO 序列几何平均 s_4(θ) = ' + fmtNum(o4.gspo.seqRatio, 5) + '。'
        : 'GRPO 在错误样本上除以各自长度 |o_i|，当前短错答承受 ' + fmtNum(res.summary.grpoWrongLengthBiasRatio, 1) + '× 于长错答的惩罚；GSPO 用序列几何平均 s_4(θ) = ' + fmtNum(o4.gspo.seqRatio, 5) + ' 吸收 MoE 离群 Token 尖峰。';
      return wrapSvg(svg, rlCaption);
    }

    function update() {
      var lastRollout = state.rollouts[state.rollouts.length - 1];
      var maxOutliers = Math.min(50, lastRollout.length);
      var effectiveO4Outliers = Math.max(0, Math.min(maxOutliers, Math.round(state.o4Outliers)));
      lastRollout.outlierCount = effectiveO4Outliers;
      lastRollout.outlierRatio = state.o4SpikeRatio;
      root.querySelector('[data-control="maxGenLen"]').value = String(state.maxGenLen);
      root.querySelector('[data-control="epsHighDapo"]').value = String(state.epsHighDapo);
      var o4Slider = root.querySelector('[data-control="o4Outliers"]');
      if (o4Slider) {
        o4Slider.max = String(maxOutliers);
        o4Slider.value = String(effectiveO4Outliers);
      }
      root.querySelector('[data-control="o4SpikeRatio"]').value = String(state.o4SpikeRatio);
      root.querySelector('[data-out="maxGenLen"]').textContent = String(state.maxGenLen);
      root.querySelector('[data-out="epsHighDapo"]').textContent = state.epsHighDapo.toFixed(2);
      root.querySelector('[data-out="o4Outliers"]').textContent = String(effectiveO4Outliers);
      root.querySelector('[data-out="o4SpikeRatio"]').textContent = state.o4SpikeRatio.toFixed(2);

      var res = CE.calcReasoningRL({
        rollouts: state.rollouts,
        maxGenLen: state.maxGenLen,
        epsHighDapo: state.epsHighDapo
      });
      var o4 = res.rollouts[res.rollouts.length - 1];
      root.querySelector('[data-out="group-tag"]').textContent = res.groupStats.isDegenerate ? '退化组 (σ_r = 0)' : ('正确 ' + res.groupStats.correctCount + '/' + res.groupStats.groupSize + ' · Σ|o|=' + res.groupStats.totalTokens);

      slotMetrics.innerHTML = renderMetricsStrip([
        {
          label: '组均值 μ_r / 总体标准差 σ_r',
          value: fmtNum(res.groupStats.meanReward, 2) + ' / ' + fmtNum(res.groupStats.stdReward, 4),
          sub: res.groupStats.isDegenerate ? '全同组 -> 优势安全归零' : 'ddof=0 总体标准差',
          tone: res.groupStats.isDegenerate ? 'warn' : 'info',
          attr: 'data-metric="group-stats"'
        },
        {
          label: 'GRPO 错答长度偏差',
          value: fmtNum(res.summary.grpoWrongLengthBiasRatio, 1) + '×',
          sub: 'Dr.GRPO=1.0× · DAPO=1.0×',
          tone: res.summary.grpoWrongLengthBiasRatio > 1.5 ? 'danger' : 'ok',
          attr: 'data-metric="length-bias"'
        },
        {
          label: 'DAPO 动态采样门控',
          value: res.summary.dapoDynamicSamplingSkip ? 'SKIP (过滤)' : 'KEEP (保留)',
          sub: 'Clip [' + fmtNum(res.summary.dapoClipBounds[0], 2) + ', ' + fmtNum(res.summary.dapoClipBounds[1], 2) + ']',
          tone: res.summary.dapoDynamicSamplingSkip ? 'warn' : 'ok',
          attr: 'data-metric="dapo-skip"'
        },
        {
          label: 'GSPO 序列几何均值 s_4(θ)',
          value: fmtNum(o4.gspo.seqRatio, 5),
          sub: 'Token 尖峰=' + fmtNum(o4.gspo.tokenMaxRatio, 2) + ' (' + o4.outlierCount + '/' + o4.length + ' tok)',
          tone: 'ok',
          attr: 'data-metric="gspo-seq"'
        }
      ]);

      slotViz.innerHTML = buildRlSvg(res);

      var rowsHtml = res.rollouts.map(function (ro) {
        return '<tr>' +
          '<td><strong>' + esc(ro.id) + '</strong> (r=' + ro.reward + ', |o|=' + ro.length + ')</td>' +
          '<td class="num">' + fmtSigned(ro.grpo.advantage, 4) + '</td>' +
          '<td class="num">' + fmtSigned(ro.grpo.perTokenWeight, 6) + '</td>' +
          '<td class="num">' + fmtSigned(ro.drGrpo.advantage, 2) + ' / ' + fmtSigned(ro.drGrpo.perTokenWeight, 6) + '</td>' +
          '<td class="num">' + (ro.dapo.skipped ? 'SKIP' : fmtSigned(ro.dapo.groupTokenWeight, 6)) + '</td>' +
          '<td class="num">' + fmtNum(ro.gspo.seqRatio, 5) + '</td>' +
          '</tr>';
      }).join('');

      slotTable.innerHTML =
        '<div class="data-table-wrap" style="margin:12px 0 6px;">' +
          '<table class="data-table">' +
            '<thead><tr><th>Rollout</th><th class="num">GRPO A_i</th><th class="num">GRPO A_i/|o_i|</th><th class="num">Dr.GRPO A_i/(A_i/C)</th><th class="num">DAPO 组权重</th><th class="num">GSPO s_i(θ)</th></tr></thead>' +
            '<tbody>' + rowsHtml + '</tbody>' +
          '</table>' +
        '</div>';

      slotWarnings.innerHTML = renderWarnings(res.warnings);
    }

    function onClick(ev) {
      var t = ev.target;
      if (!t) return;
      if (t.hasAttribute('data-preset')) {
        var pid = t.getAttribute('data-preset');
        if (Object.prototype.hasOwnProperty.call(PRESET_GROUPS, pid)) {
          state.rollouts = cloneRollouts(PRESET_GROUPS[pid]);
          var last = state.rollouts[state.rollouts.length - 1];
          state.o4Outliers = last.outlierCount;
          state.o4SpikeRatio = last.outlierRatio;
          renderRolloutEditors();
          update();
        }
        return;
      }
      if (t.hasAttribute('data-toggle-reward')) {
        var idx = Number(t.getAttribute('data-toggle-reward'));
        if (state.rollouts[idx]) {
          var nextReward = state.rollouts[idx].reward > 0.5 ? 0 : 1;
          state.rollouts[idx].reward = nextReward;
          t.textContent = 'r=' + nextReward;
          t.setAttribute('aria-pressed', nextReward > 0.5 ? 'true' : 'false');
          update();
        }
        return;
      }
    }

    function onControlEvent(ev) {
      var t = ev.target;
      if (!t) return;
      if (t.hasAttribute('data-rollout-len')) {
        var li = Number(t.getAttribute('data-rollout-len'));
        if (!state.rollouts[li]) return;
        var rawStr = String(t.value === null || t.value === undefined ? '' : t.value).trim();
        if (ev.type === 'input' && rawStr === '') {
          return;
        }
        var rawNum = rawStr === '' ? NaN : Number(rawStr);
        var clamped = isFinite(rawNum)
          ? Math.max(10, Math.min(10000, Math.round(rawNum)))
          : Math.max(10, Math.min(10000, Math.round(state.rollouts[li].length || 100)));
        state.rollouts[li].length = clamped;
        if (ev.type === 'change' || ev.type === 'focusout' || document.activeElement !== t) {
          t.value = String(clamped);
        }
        update();
        return;
      }
      if (ev.type === 'focusout') return;
      var ctrl = t.getAttribute('data-control');
      if (!ctrl) return;
      var ctrlNum = Number(t.value);
      if (isFinite(ctrlNum)) {
        state[ctrl] = ctrlNum;
        update();
      }
    }

    root.addEventListener('click', onClick);
    root.addEventListener('input', onControlEvent);
    root.addEventListener('change', onControlEvent);
    root.addEventListener('focusout', onControlEvent);
    renderRolloutEditors();
    update();

    var cleaned = false;
    return function cleanupCalc5() {
      if (cleaned) return;
      cleaned = true;
      root.removeEventListener('click', onClick);
      root.removeEventListener('input', onControlEvent);
      root.removeEventListener('change', onControlEvent);
      root.removeEventListener('focusout', onControlEvent);
    };
  }

  /* ------------------------------------------------------------------------
     LAB 6: calc-6 — Agent Context Window, KV-Cache Economics & Multi-Agent
     ------------------------------------------------------------------------ */
  function mountCalc6(container, opts) {
    var uid = nextUid();
    var options = opts || {};
    var inHub = options.chapterId === 'labs';
    var state = {
      systemTokens: 4000,
      toolSchemaTokens: 6000,
      turns: 20,
      stepTokens: 1500,
      priceIn: 3.0,
      priceCache: 0.3,
      cacheStable: true,
      mutateEvery: 1,
      progressiveDisclosure: false,
      compactionEnabled: false,
      subAgents: 3
    };

    container.innerHTML =
      '<div class="lab-card" data-lab-widget="calc-6">' +
        '<div class="lab-header">' +
          '<p class="lab-title"><span class="lab-badge">LAB 6</span><span>Agent 上下文窗口、KV 命中率与成本仿真器</span></p>' +
          '<div class="lab-presets">' + renderHeaderLink('calc-6', 'c2', inHub) + '</div>' +
        '</div>' +
        renderDisclaimerBar('Manus KV-Cache 前缀法则 · Chroma Context Rot 阈值 · Single vs Multi-Agent 扇出权衡') +
        '<div class="lab-controls">' +
          '<div class="lab-field" style="grid-column:1 / -1;">' +
            '<div class="lab-field-head"><span>上下文工程开关（一键对比前缀失效、渐进披露与分层压缩）</span><span class="lab-value" data-out="rot-badge"></span></div>' +
            '<div class="lab-presets">' +
              '<button type="button" class="lab-btn" data-toggle="cacheStable" data-control="cacheStable" aria-pressed="true">Append-Only 稳定前缀</button>' +
              '<button type="button" class="lab-btn" data-action="breakPrefix" aria-pressed="false">注入时间戳/重排破坏前缀</button>' +
              '<button type="button" class="lab-btn" data-toggle="progressiveDisclosure" data-control="progressiveDisclosure" aria-pressed="false">渐进式披露 (-80% 工具 Schema)</button>' +
              '<button type="button" class="lab-btn" data-toggle="compactionEnabled" data-control="compactionEnabled" aria-pressed="false">分层 Compaction (@65% 窗口)</button>' +
              '<button type="button" class="lab-btn" data-action="long60">60 轮长程压测</button>' +
              '<button type="button" class="lab-btn" data-action="reset20">恢复 20 轮基准</button>' +
            '</div>' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-sys">System Prompt S</label><span class="lab-value" data-out="systemTokens">4,000</span></div>' +
            '<input id="' + uid + '-sys" type="range" min="500" max="16000" step="500" value="4000" data-control="systemTokens">' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-tools">工具定义 T</label><span class="lab-value" data-out="toolSchemaTokens">6,000</span></div>' +
            '<input id="' + uid + '-tools" type="range" min="0" max="24000" step="500" value="6000" data-control="toolSchemaTokens">' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-turns">交互轮数 K</label><span class="lab-value" data-out="turns">20</span></div>' +
            '<input id="' + uid + '-turns" type="range" min="5" max="80" step="1" value="20" data-control="turns">' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-step">每轮增量 step</label><span class="lab-value" data-out="stepTokens">1,500</span></div>' +
            '<input id="' + uid + '-step" type="range" min="500" max="4000" step="250" value="1500" data-control="stepTokens">' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-pin">未命中 / 命中单价 ($/1M)</label></div>' +
            '<div style="display:flex;gap:6px;">' +
              '<input id="' + uid + '-pin" type="number" min="0.1" max="30" step="0.1" value="3.0" data-control="priceIn" aria-label="未命中输入单价">' +
              '<label for="' + uid + '-pcache" class="sr-only">缓存命中单价</label>' +
              '<input id="' + uid + '-pcache" type="number" min="0" max="15" step="0.05" value="0.3" data-control="priceCache" aria-label="缓存命中单价">' +
            '</div>' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-mut">前缀破坏周期</label><span class="lab-value" data-out="mutateEvery">每 1 轮</span></div>' +
            '<input id="' + uid + '-mut" type="range" min="1" max="10" step="1" value="1" data-control="mutateEvery">' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-sub">多 Agent 扇出子 Agent 数 M</label><span class="lab-value" data-out="subAgents">3</span></div>' +
            '<input id="' + uid + '-sub" type="range" min="1" max="8" step="1" value="3" data-control="subAgents">' +
          '</div>' +
        '</div>' +
        '<div data-slot="metrics"></div>' +
        '<div class="lab-viz" data-slot="viz"></div>' +
        '<div style="padding:0 18px 14px;background:var(--surface);" data-slot="table"></div>' +
        '<div class="lab-warnings" data-slot="warnings"></div>' +
      '</div>';

    var root = container.querySelector('.lab-card');
    var slotMetrics = root.querySelector('[data-slot="metrics"]');
    var slotViz = root.querySelector('[data-slot="viz"]');
    var slotTable = root.querySelector('[data-slot="table"]');
    var slotWarnings = root.querySelector('[data-slot="warnings"]');

    function getEffectiveMutateInfo() {
      var maxMut = Math.min(10, Math.max(1, Math.round(state.turns) - 1));
      var effective = Math.max(1, Math.min(maxMut, Math.round(state.mutateEvery)));
      return { maxMut: maxMut, effective: effective };
    }

    function sync(forceInputs) {
      var mutInfo = getEffectiveMutateInfo();
      root.querySelector('[data-control="systemTokens"]').value = String(state.systemTokens);
      root.querySelector('[data-control="toolSchemaTokens"]').value = String(state.toolSchemaTokens);
      root.querySelector('[data-control="turns"]').value = String(state.turns);
      root.querySelector('[data-control="stepTokens"]').value = String(state.stepTokens);
      var pinEl = root.querySelector('[data-control="priceIn"]');
      var pcacheEl = root.querySelector('[data-control="priceCache"]');
      if (pinEl && (forceInputs || document.activeElement !== pinEl)) {
        pinEl.value = String(state.priceIn);
      }
      if (pcacheEl && (forceInputs || document.activeElement !== pcacheEl)) {
        pcacheEl.value = String(state.priceCache);
      }
      var mutSlider = root.querySelector('[data-control="mutateEvery"]');
      if (mutSlider) {
        mutSlider.max = String(mutInfo.maxMut);
        mutSlider.value = String(mutInfo.effective);
        mutSlider.disabled = state.cacheStable;
        mutSlider.title = state.cacheStable
          ? '请先点击“注入时间戳/重排破坏前缀”以启用周期调节'
          : '每 N 轮触发一次 KV 前缀破坏';
        var mutField = mutSlider.closest ? mutSlider.closest('.lab-field') : null;
        if (mutField) {
          mutField.classList.toggle('is-inactive', state.cacheStable);
        }
      }
      root.querySelector('[data-control="subAgents"]').value = String(state.subAgents);

      root.querySelector('[data-out="systemTokens"]').textContent = fmtInt(state.systemTokens);
      root.querySelector('[data-out="toolSchemaTokens"]').textContent = fmtInt(state.toolSchemaTokens);
      root.querySelector('[data-out="turns"]').textContent = String(state.turns);
      root.querySelector('[data-out="stepTokens"]').textContent = fmtInt(state.stepTokens);
      root.querySelector('[data-out="mutateEvery"]').textContent = '每 ' + mutInfo.effective + ' 轮' + (state.cacheStable ? ' · 未启用' : ' · 生效中');
      root.querySelector('[data-out="subAgents"]').textContent = String(state.subAgents);

      root.querySelector('[data-toggle="cacheStable"]').setAttribute('aria-pressed', state.cacheStable ? 'true' : 'false');
      root.querySelector('[data-action="breakPrefix"]').setAttribute('aria-pressed', state.cacheStable ? 'false' : 'true');
      root.querySelector('[data-toggle="progressiveDisclosure"]').setAttribute('aria-pressed', state.progressiveDisclosure ? 'true' : 'false');
      root.querySelector('[data-toggle="compactionEnabled"]').setAttribute('aria-pressed', state.compactionEnabled ? 'true' : 'false');
    }

    function buildTurnSvg(res) {
      var W = 680;
      var H = 256;
      var padL = 62, padR = 20, padT = 34, padB = 46;
      var plotW = W - padL - padR;
      var plotH = H - padT - padB;
      var turns = res.active.turns;
      var rotThresh = res.inputs.windowMax * res.inputs.compactThreshold;
      var maxY = Math.max(res.active.peakContextTokens * 1.15, rotThresh * 1.1, 20000);
      function yOf(tok) { return padT + plotH - (Math.min(maxY, tok) / maxY) * plotH; }

      var slotW = plotW / Math.max(1, turns.length);
      var barW = Math.max(3, slotW - (turns.length > 35 ? 1.5 : 4));
      var bars = '';
      var labelStep = turns.length <= 20 ? 2 : (turns.length <= 40 ? 5 : (turns.length <= 80 ? 10 : Math.max(10, Math.ceil(turns.length / 8 / 5) * 5)));
      var minTailGap = Math.ceil(labelStep / 2);

      for (var i = 0; i < turns.length; i++) {
        var tr = turns[i];
        var x = padL + i * slotW + (slotW - barW) / 2;
        var totalH = (tr.contextTokens / maxY) * plotH;
        var cachedH = (tr.cachedTokens / maxY) * plotH;
        var uncachedH = Math.max(0, totalH - cachedH);
        var yCached = padT + plotH - cachedH;
        var yUncached = yCached - uncachedH;
        if (cachedH > 0) {
          bars += '<rect x="' + x.toFixed(1) + '" y="' + yCached.toFixed(1) + '" width="' + barW.toFixed(1) + '" height="' + cachedH.toFixed(1) + '" fill="var(--diag-green-stroke)" opacity="0.82"/>';
        }
        if (uncachedH > 0) {
          bars += '<rect x="' + x.toFixed(1) + '" y="' + yUncached.toFixed(1) + '" width="' + barW.toFixed(1) + '" height="' + uncachedH.toFixed(1) + '" fill="var(--diag-coral-stroke)" opacity="0.88"/>';
        }
        if (tr.compacted) {
          bars += '<circle cx="' + (x + barW / 2).toFixed(1) + '" cy="' + Math.max(padT + 6, yUncached - 6).toFixed(1) + '" r="3.5" fill="var(--diag-blue-stroke)"/>';
        }
        if (tr.turn === 1 || tr.turn === turns.length || (tr.turn % labelStep === 0 && (turns.length - tr.turn) >= minTailGap)) {
          bars += '<text x="' + (x + barW / 2).toFixed(1) + '" y="' + (padT + plotH + 16) + '" text-anchor="middle" font-size="12.5" fill="var(--diag-ink-muted)">' + tr.turn + '</text>';
        }
      }

      var rotY = yOf(rotThresh);
      var svg = '<svg class="tech-diagram" viewBox="0 0 ' + W + ' ' + H + '" style="min-width:620px;" role="img" aria-label="Agent 多轮交互逐轮 KV 缓存命中与未命中堆叠柱状图">' +
        '<rect x="0" y="0" width="' + W + '" height="' + H + '" fill="var(--diag-bg)"/>' +
        '<text x="' + padL + '" y="22" font-size="13" font-weight="700" fill="var(--diag-ink)">逐轮上下文构成（Turn 1 → ' + turns.length + '，峰值 ' + fmtInt(res.active.peakContextTokens) + ' tok）</text>' +
        '<line x1="' + padL + '" y1="' + (padT + plotH) + '" x2="' + (padL + plotW) + '" y2="' + (padT + plotH) + '" stroke="var(--diag-line)" stroke-width="1.2"/>' +
        '<line x1="' + padL + '" y1="' + padT + '" x2="' + padL + '" y2="' + (padT + plotH) + '" stroke="var(--diag-line)" stroke-width="1.2"/>' +
        bars +
        '<line x1="' + padL + '" y1="' + rotY.toFixed(1) + '" x2="' + (padL + plotW) + '" y2="' + rotY.toFixed(1) + '" stroke="var(--diag-amber-stroke)" stroke-width="1.5" stroke-dasharray="5,4"/>' +
        '<text x="' + (padL + plotW - 4) + '" y="' + (rotY - 5).toFixed(1) + '" text-anchor="end" font-size="12.5" font-weight="600" fill="var(--warn)">Context Rot / Compaction 阈值 (' + fmtInt(rotThresh) + ')</text>' +
        '<text x="' + (padL - 6) + '" y="' + (padT + 6) + '" text-anchor="end" font-size="12.5" fill="var(--diag-ink-muted)">' + Math.round(maxY / 1000) + 'K</text>' +
        '<text x="' + (padL - 6) + '" y="' + (padT + plotH) + '" text-anchor="end" font-size="12.5" fill="var(--diag-ink-muted)">0</text>' +
        '<text x="16" y="' + (H - 8) + '" font-size="12.5" fill="var(--diag-ink-muted)">■ 绿色 KV 缓存命中 ($' + fmtNum(res.inputs.priceCache, 2) + '/1M)   ■ 珊瑚 未命中全量 Prefill ($' + fmtNum(res.inputs.priceIn, 2) + '/1M)   ● 蓝点 = 触发 Compaction</text>' +
        '</svg>';
      return wrapSvg(svg, 'Append-Only 稳定前缀下，每轮仅需为新增增量付费；一旦系统提示词混入动态时间戳或动态重排工具列表，整条前缀缓存立刻作废。');
    }

    function update(forceInputs) {
      var mutInfo = getEffectiveMutateInfo();
      var effectiveMutateEvery = mutInfo.effective;
      sync(!!forceInputs);
      var res = CE.calcAgentContextEconomics({
        systemTokens: state.systemTokens,
        toolSchemaTokens: state.toolSchemaTokens,
        turns: state.turns,
        stepTokens: state.stepTokens,
        priceIn: state.priceIn,
        priceCache: state.priceCache,
        cacheStable: state.cacheStable,
        mutateEvery: effectiveMutateEvery,
        progressiveDisclosure: state.progressiveDisclosure,
        compactionEnabled: state.compactionEnabled,
        subAgents: state.subAgents
      });
      var act = res.active;
      var zoneLabel = act.contextRotZone === 'safe' ? '安全区 (<40%)'
        : (act.contextRotZone === 'caution' ? '注意区 (40–65%)'
          : (act.contextRotZone === 'rot' ? 'Context Rot (>65%)' : '窗口溢出 (>100%)'));
      root.querySelector('[data-out="rot-badge"]').textContent = zoneLabel + ' · 静态前缀 ' + fmtInt(res.inputs.staticPrefixTokens) + ' tok';

      slotMetrics.innerHTML = renderMetricsStrip([
        {
          label: '累计输入 Token 总量',
          value: fmtInt(act.totalInputTokens),
          sub: '峰值 ' + fmtInt(act.peakContextTokens) + ' (' + fmtPct(act.peakUtilization * 100, 1) + ')',
          tone: act.contextRotZone === 'safe' || act.contextRotZone === 'caution' ? 'info' : 'danger',
          attr: 'data-metric="total-input"'
        },
        {
          label: 'KV 前缀缓存命中率',
          value: fmtPct(act.hitRatePct, 1),
          sub: '命中 ' + fmtInt(act.cachedTokens) + ' / 未命中 ' + fmtInt(act.uncachedTokens),
          tone: act.hitRatePct >= 80 ? 'ok' : (act.hitRatePct >= 40 ? 'warn' : 'danger'),
          attr: 'data-metric="hit-rate"'
        },
        {
          label: '累计输入账单 (Active)',
          value: fmtUsd(act.inputCost, 4),
          sub: '稳定基准 ' + fmtUsd(res.stable.inputCost, 4) + ' · 失效 ' + fmtUsd(res.mutated.inputCost, 4),
          tone: state.cacheStable ? 'ok' : 'danger',
          attr: 'data-metric="input-cost"'
        },
        {
          label: '前缀失效惩罚倍数',
          value: fmtNum(res.multipliers.costMultiplier, 2) + '× 账单',
          sub: fmtNum(res.multipliers.prefillComputeMultiplier, 1) + '× Prefill 算力膨胀',
          tone: 'warn',
          attr: 'data-metric="multiplier"'
        }
      ]);

      slotViz.innerHTML = buildTurnSvg(res);

      var ma = res.multiAgent;
      var isPeriodic = !state.cacheStable && effectiveMutateEvery > 1;
      var mutatedIsActive = !state.cacheStable && !isPeriodic;
      var periodicRowHtml = isPeriodic
        ? ('<tr data-active-row="true" data-row-kind="periodic" style="background:var(--danger-soft);font-weight:600;">' +
            '<td>每 ' + effectiveMutateEvery + ' 轮破坏前缀 (Active)</td>' +
            '<td class="num">' + fmtInt(act.totalInputTokens) + '</td>' +
            '<td class="num">' + fmtInt(act.uncachedTokens) + '</td>' +
            '<td class="num">' + fmtPct(act.hitRatePct, 1) + '</td>' +
            '<td class="num">' + fmtUsd(act.inputCost, 4) + '</td>' +
            '<td class="num">' + fmtInt(act.peakContextTokens) + '</td>' +
          '</tr>')
        : '';
      slotTable.innerHTML =
        '<div class="data-table-wrap" style="margin:12px 0 6px;">' +
          '<table class="data-table">' +
            '<thead><tr><th>方案对比</th><th class="num">累计输入 Token</th><th class="num">未命中 Prefill</th><th class="num">KV 命中率</th><th class="num">输入账单</th><th class="num">单窗口峰值</th></tr></thead>' +
            '<tbody>' +
              '<tr' + (state.cacheStable ? ' data-active-row="true" style="background:var(--accent-soft);font-weight:600;"' : '') + ' data-row-kind="stable"><td>稳定前缀 (Append-Only)</td><td class="num">' + fmtInt(res.stable.totalInputTokens) + '</td><td class="num">' + fmtInt(res.stable.uncachedTokens) + '</td><td class="num">' + fmtPct(res.stable.hitRatePct, 1) + '</td><td class="num">' + fmtUsd(res.stable.inputCost, 4) + '</td><td class="num">' + fmtInt(res.stable.peakContextTokens) + '</td></tr>' +
              periodicRowHtml +
              '<tr' + (mutatedIsActive ? ' data-active-row="true" style="background:var(--danger-soft);font-weight:600;"' : '') + ' data-row-kind="mutated"><td>每轮破坏前缀 (' + (mutatedIsActive ? 'Active / Worst-Case' : 'Worst-Case') + ')</td><td class="num">' + fmtInt(res.mutated.totalInputTokens) + '</td><td class="num">' + fmtInt(res.mutated.uncachedTokens) + '</td><td class="num">' + fmtPct(res.mutated.hitRatePct, 1) + '</td><td class="num">' + fmtUsd(res.mutated.inputCost, 4) + '</td><td class="num">' + fmtInt(res.mutated.peakContextTokens) + '</td></tr>' +
              '<tr data-row-kind="multi-agent"><td>多 Agent 扇出 (1 编排 + ' + ma.subAgents + ' 子 Agent)</td><td class="num">' + fmtInt(ma.totalInputTokens) + ' (' + fmtNum(ma.tokenMultiplierVsSingle, 2) + '×)</td><td class="num">' + fmtInt(ma.uncachedTokens) + '</td><td class="num">' + fmtPct(ma.hitRatePct, 1) + '</td><td class="num">' + fmtUsd(ma.inputCost, 4) + '</td><td class="num">' + fmtInt(ma.peakWindowTokens) + ' (-' + fmtPct(Math.max(0, ma.peakContextReductionPct), 0) + ')</td></tr>' +
            '</tbody>' +
          '</table>' +
        '</div>';

      slotWarnings.innerHTML = renderWarnings(res.warnings);
    }

    function onClick(ev) {
      var t = ev.target;
      if (!t) return;
      if (t.hasAttribute('data-toggle')) {
        var tk = t.getAttribute('data-toggle');
        if (tk === 'cacheStable') state.cacheStable = true;
        else state[tk] = !state[tk];
        update(false);
        return;
      }
      if (t.hasAttribute('data-action')) {
        var act = t.getAttribute('data-action');
        if (act === 'breakPrefix') { state.cacheStable = false; }
        else if (act === 'long60') { state.turns = 60; state.compactionEnabled = true; }
        else if (act === 'reset20') {
          state.systemTokens = 4000; state.toolSchemaTokens = 6000; state.turns = 20; state.stepTokens = 1500;
          state.priceIn = 3.0; state.priceCache = 0.3; state.cacheStable = true; state.mutateEvery = 1;
          state.progressiveDisclosure = false; state.compactionEnabled = false;
          update(true);
          return;
        }
        update(false);
        return;
      }
    }

    function onControlEvent(ev) {
      var t = ev.target;
      if (!t) return;
      var ctrl = t.getAttribute('data-control');
      if (!ctrl || t.tagName === 'BUTTON') return;
      var isPrice = (ctrl === 'priceIn' || ctrl === 'priceCache');
      if (ev.type === 'focusout' && !isPrice) return;
      var rawStr = String(t.value === null || t.value === undefined ? '' : t.value).trim();
      var rawNum = rawStr === '' ? NaN : Number(rawStr);
      if (isPrice) {
        if (ev.type === 'input' && rawStr === '') {
          // Keep previous valid numeric state without overwriting user mid-keystroke
          return;
        }
        if (ctrl === 'priceIn') {
          if (isFinite(rawNum)) {
            state.priceIn = Math.max(0.01, Math.min(rawNum, 1000));
          } else if (ev.type === 'change' || ev.type === 'focusout') {
            state.priceIn = isFinite(state.priceIn) ? Math.max(0.01, Math.min(state.priceIn, 1000)) : 3.0;
          }
        } else {
          if (isFinite(rawNum)) {
            state.priceCache = Math.max(0, Math.min(rawNum, 1000));
          } else if (ev.type === 'change' || ev.type === 'focusout') {
            state.priceCache = isFinite(state.priceCache) ? Math.max(0, Math.min(state.priceCache, 1000)) : 0.3;
          }
        }
        update(ev.type === 'change' || ev.type === 'focusout');
        return;
      }
      if (isFinite(rawNum)) {
        state[ctrl] = rawNum;
        update(false);
      }
    }

    root.addEventListener('click', onClick);
    root.addEventListener('input', onControlEvent);
    root.addEventListener('change', onControlEvent);
    root.addEventListener('focusout', onControlEvent);
    update(true);

    var cleaned = false;
    return function cleanupCalc6() {
      if (cleaned) return;
      cleaned = true;
      root.removeEventListener('click', onClick);
      root.removeEventListener('input', onControlEvent);
      root.removeEventListener('change', onControlEvent);
      root.removeEventListener('focusout', onControlEvent);
    };
  }

  /* ------------------------------------------------------------------------
     LAB 7: react-stepper — Interactive ReAct / Harness Trajectory Stepper
     ------------------------------------------------------------------------ */
  function mountReactStepper(container, opts) {
    var options = opts || {};
    var inHub = options.chapterId === 'labs';
    var scenarios = Array.isArray(CE.REACT_SCENARIOS) ? CE.REACT_SCENARIOS : [];
    if (!scenarios.length) {
      container.innerHTML = '<div class="callout callout-warn"><p>暂无可用 ReAct 轨迹数据。</p></div>';
      return function () {};
    }

    var state = {
      scenarioIndex: 0,
      mode: 'withGuardrail', /* 'withGuardrail' | 'naive' */
      stepIndex: 0,
      playing: false
    };
    var playTimer = null;

    function stopAutoPlay() {
      if (playTimer !== null) {
        clearInterval(playTimer);
        playTimer = null;
      }
      state.playing = false;
    }

    container.innerHTML =
      '<div class="lab-card" data-lab-widget="react-stepper">' +
        '<div class="lab-header">' +
          '<p class="lab-title"><span class="lab-badge">LAB 7</span><span>ReAct / Harness 轨迹步进与消融回放器</span></p>' +
          '<div class="lab-presets">' + renderHeaderLink('react-stepper', 'c1', inHub) + '</div>' +
        '</div>' +
        renderDisclaimerBar('Agent = Model + Harness · 逐步对比 Thought / Action / Observation / 护栏拦截消融实验') +
        '<div class="react-toolbar">' +
          '<div class="lab-presets" data-role="scenario-bar">' +
            scenarios.map(function (sc, idx) {
              return '<button type="button" class="lab-btn" data-scenario="' + idx + '" aria-pressed="' + (idx === 0 ? 'true' : 'false') + '">' + esc(sc.title) + '</button>';
            }).join('') +
          '</div>' +
          '<div class="lab-presets" data-role="ablation-bar">' +
            '<button type="button" class="lab-btn" data-ablation="withGuardrail" aria-pressed="true">开启 Harness 护栏</button>' +
            '<button type="button" class="lab-btn" data-ablation="naive" aria-pressed="false">关闭护栏（朴素 ReAct）</button>' +
          '</div>' +
        '</div>' +
        '<div class="react-toolbar" style="background:var(--surface-2);">' +
          '<div style="font-size:13px;color:var(--text-2);flex:1;min-width:200px;" data-slot="problem"></div>' +
          '<div class="lab-presets">' +
            '<button type="button" class="lab-btn" data-nav="prev">上一步</button>' +
            '<button type="button" class="lab-btn" data-nav="next">下一步</button>' +
            '<button type="button" class="lab-btn" data-nav="play" aria-pressed="false">自动播放</button>' +
            '<button type="button" class="lab-btn" data-nav="reset">重置</button>' +
          '</div>' +
        '</div>' +
        '<div style="height:4px;background:var(--surface-2);overflow:hidden;"><div data-slot="progress" style="height:100%;width:20%;background:var(--accent);"></div></div>' +
        '<div data-slot="metrics"></div>' +
        '<div style="padding:12px 18px 16px;background:var(--surface);" data-slot="steps"></div>' +
        '<div class="lab-warnings" data-slot="summary"></div>' +
      '</div>';

    var root = container.querySelector('.lab-card');
    var slotProblem = root.querySelector('[data-slot="problem"]');
    var slotProgress = root.querySelector('[data-slot="progress"]');
    var slotMetrics = root.querySelector('[data-slot="metrics"]');
    var slotSteps = root.querySelector('[data-slot="steps"]');
    var slotSummary = root.querySelector('[data-slot="summary"]');

    function render() {
      var sc = scenarios[state.scenarioIndex] || scenarios[0];
      var run = sc.modes[state.mode] || sc.modes.withGuardrail;
      var steps = run.steps || [];
      if (state.stepIndex >= steps.length) state.stepIndex = Math.max(0, steps.length - 1);
      var curStep = steps[state.stepIndex];

      /* Update toolbar button states */
      var sBtns = root.querySelectorAll('[data-scenario]');
      for (var i = 0; i < sBtns.length; i++) {
        sBtns[i].setAttribute('aria-pressed', Number(sBtns[i].getAttribute('data-scenario')) === state.scenarioIndex ? 'true' : 'false');
      }
      var aBtns = root.querySelectorAll('[data-ablation]');
      for (var j = 0; j < aBtns.length; j++) {
        aBtns[j].setAttribute('aria-pressed', aBtns[j].getAttribute('data-ablation') === state.mode ? 'true' : 'false');
      }

      var btnPrev = root.querySelector('[data-nav="prev"]');
      var btnNext = root.querySelector('[data-nav="next"]');
      var btnPlay = root.querySelector('[data-nav="play"]');
      btnPrev.disabled = state.stepIndex <= 0;
      btnPrev.style.opacity = btnPrev.disabled ? '0.45' : '';
      btnPrev.style.cursor = btnPrev.disabled ? 'not-allowed' : '';
      btnNext.disabled = state.stepIndex >= steps.length - 1;
      btnNext.style.opacity = btnNext.disabled ? '0.45' : '';
      btnNext.style.cursor = btnNext.disabled ? 'not-allowed' : '';
      btnPlay.setAttribute('aria-pressed', state.playing ? 'true' : 'false');
      btnPlay.textContent = state.playing ? '暂停回放' : '自动播放';

      slotProblem.innerHTML = '<strong>任务背景：</strong>' + esc(sc.problemStatement);
      var pct = steps.length > 0 ? (((state.stepIndex + 1) / steps.length) * 100) : 0;
      slotProgress.style.width = pct.toFixed(1) + '%';
      slotProgress.style.background = state.mode === 'naive' ? 'var(--danger)' : 'var(--accent)';

      var phaseMap = { diagnose: '诊断', execute: '执行', recover: '纠错/拦截', verify: '验证闭环', fail: '故障失控' };
      slotMetrics.innerHTML = renderMetricsStrip([
        {
          label: '轨迹进度 / 阶段',
          value: 'Step ' + (state.stepIndex + 1) + ' / ' + steps.length,
          sub: (phaseMap[curStep.phase] || curStep.phase) + ' · ' + (state.mode === 'withGuardrail' ? '护栏开启' : '无护栏消融'),
          tone: state.mode === 'naive' ? 'danger' : 'info',
          attr: 'data-metric="react-step"'
        },
        {
          label: '当前活跃上下文',
          value: fmtInt(curStep.metrics.contextTokens) + ' tok',
          sub: curStep.metrics.contextTokens > 40000 ? '进入 Context Rot 高危区' : '精简健康上下文',
          tone: curStep.metrics.contextTokens > 40000 ? 'danger' : 'ok',
          attr: 'data-metric="react-ctx"'
        },
        {
          label: '本步 KV 缓存命中',
          value: fmtPct(curStep.metrics.kvCacheHitPct, 1),
          sub: '全程均值 ' + fmtPct(run.metricsSummary.kvHitRatePct, 1),
          tone: curStep.metrics.kvCacheHitPct >= 75 ? 'ok' : (state.stepIndex === 0 && state.mode === 'withGuardrail' ? 'info' : 'danger'),
          attr: 'data-metric="react-kv"'
        },
        {
          label: '累计调用成本',
          value: fmtUsd(curStep.metrics.cumulativeCostUsd, 4),
          sub: run.outcome === 'success' ? '安全事件 0 次' : ('安全/故障事件 ' + run.metricsSummary.safetyIncidents + ' 次'),
          tone: run.outcome === 'success' ? 'ok' : 'danger',
          attr: 'data-metric="react-cost"'
        }
      ]);

      /* Render steps 0..stepIndex */
      var stepsHtml = '';
      for (var k = 0; k <= state.stepIndex; k++) {
        var st = steps[k];
        var isCurrent = (k === state.stepIndex);
        var hc = st.harnessCheck || {};
        var hcStyle = '';
        var hcTag = 'PASS';
        if (hc.status === 'intercept') {
          hcStyle = 'border-left-color:var(--warn);background:var(--warn-soft);';
          hcTag = 'INTERCEPTED';
        } else if (hc.status === 'bypassed') {
          hcStyle = 'border-left-color:var(--danger);background:var(--danger-soft);';
          hcTag = 'BYPASSED / BREACH';
        } else {
          hcStyle = 'border-left-color:var(--ok);background:var(--ok-soft);';
          hcTag = 'HARNESS PASS';
        }

        stepsHtml +=
          '<div style="margin-bottom:14px;padding-bottom:12px;' + (k < state.stepIndex ? 'border-bottom:1px dashed var(--border);opacity:0.86;' : '') + '" data-react-step-num="' + st.step + '">' +
            '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px;">' +
              '<span style="font-weight:700;font-size:14px;color:var(--text);">Step ' + st.step + ' · ' + esc(st.title) + (isCurrent ? ' (当前)' : '') + '</span>' +
              '<span class="lab-badge">' + esc(st.action.constrainedBy) + '</span>' +
            '</div>' +
            '<div class="react-step react-thought">' +
              '<details' + (isCurrent ? ' open' : '') + '>' +
                '<summary class="react-badge" style="cursor:pointer;margin-bottom:4px;">THOUGHT · 推理思考</summary>' +
                '<p style="margin:4px 0 0;color:var(--text);">' + esc(st.thought) + '</p>' +
              '</details>' +
            '</div>' +
            '<div class="react-step react-action">' +
              '<span class="react-badge">ACTION · 工具调用 (' + esc(st.action.tool) + ')</span>' +
              '<pre class="code-block" data-enhanced="true" style="margin:4px 0 0;padding:10px 12px;font-size:12.5px;"><code>' + esc(JSON.stringify(st.action.args, null, 2)) + '</code></pre>' +
            '</div>' +
            '<div class="react-step react-obs">' +
              '<span class="react-badge">OBSERVATION · 环境观测</span>' +
              '<p style="margin:0;font-family:var(--font-mono);font-size:12.5px;overflow-wrap:anywhere;">' + esc(st.observation) + '</p>' +
            '</div>' +
            '<div class="react-step react-harness" style="' + hcStyle + '">' +
              '<span class="react-badge">' + esc(hcTag) + ' · ' + esc(hc.pattern) + '</span>' +
              '<p style="margin:0 0 4px;font-weight:600;color:var(--text);">' + esc(hc.rule) + '</p>' +
              '<p style="margin:0;color:var(--text-2);">' + esc(hc.detail) + '</p>' +
            '</div>' +
          '</div>';
      }
      slotSteps.innerHTML = stepsHtml;

      if (state.stepIndex === steps.length - 1) {
        var gSum = sc.modes.withGuardrail.metricsSummary;
        var nSum = sc.modes.naive.metricsSummary;
        var ratio = gSum.estimatedCostUsd > 0 ? (nSum.estimatedCostUsd / gSum.estimatedCostUsd) : 1;
        var tone = run.outcome === 'success' ? 'callout-ok' : 'callout-danger';
        slotSummary.innerHTML =
          '<div class="callout ' + tone + '" style="margin:12px 0 0;">' +
            '<div class="callout-title">' + (run.outcome === 'success' ? '轨迹闭环成功' : '无护栏消融失败') + ' · 对比总结</div>' +
            '<p style="margin:0 0 8px;">' + esc(run.summary) + '</p>' +
            '<p style="margin:0;font-family:var(--font-mono);font-size:12.5px;">护栏模式：KV命中 ' + fmtPct(gSum.kvHitRatePct, 1) + ' / ' + fmtUsd(gSum.estimatedCostUsd, 4) + ' / 0 事故  vs  朴素模式：KV命中 ' + fmtPct(nSum.kvHitRatePct, 1) + ' / ' + fmtUsd(nSum.estimatedCostUsd, 4) + '（' + fmtNum(ratio, 1) + '× 成本）</p>' +
          '</div>';
      } else {
        slotSummary.innerHTML = '';
      }
    }

    function onClick(ev) {
      var t = ev.target;
      if (!t || t.tagName !== 'BUTTON') return;
      if (t.hasAttribute('data-scenario')) {
        stopAutoPlay();
        state.scenarioIndex = Number(t.getAttribute('data-scenario'));
        state.stepIndex = 0;
        render();
        return;
      }
      if (t.hasAttribute('data-ablation')) {
        stopAutoPlay();
        state.mode = t.getAttribute('data-ablation');
        state.stepIndex = 0;
        render();
        return;
      }
      var nav = t.getAttribute('data-nav');
      if (!nav) return;
      var sc = scenarios[state.scenarioIndex] || scenarios[0];
      var steps = (sc.modes[state.mode] || sc.modes.withGuardrail).steps || [];
      if (nav === 'prev') {
        stopAutoPlay();
        if (state.stepIndex > 0) state.stepIndex -= 1;
        render();
      } else if (nav === 'next') {
        stopAutoPlay();
        if (state.stepIndex < steps.length - 1) state.stepIndex += 1;
        render();
      } else if (nav === 'reset') {
        stopAutoPlay();
        state.stepIndex = 0;
        render();
      } else if (nav === 'play') {
        if (state.playing) {
          stopAutoPlay();
          render();
        } else {
          if (state.stepIndex >= steps.length - 1) state.stepIndex = 0;
          state.playing = true;
          render();
          var intervalMs = prefersReducedMotion() ? 1800 : 1400;
          playTimer = setInterval(function () {
            if (state.stepIndex < steps.length - 1) {
              state.stepIndex += 1;
              render();
            } else {
              stopAutoPlay();
              render();
            }
          }, intervalMs);
        }
      }
    }

    root.addEventListener('click', onClick);
    render();

    var cleaned = false;
    return function cleanupReactStepper() {
      if (cleaned) return;
      cleaned = true;
      stopAutoPlay();
      root.removeEventListener('click', onClick);
    };
  }

  /* ------------------------------------------------------------------------
     Register All 7 Labs Synchronously
     ------------------------------------------------------------------------ */
  guide.registerLab('calc-1', mountCalc1);
  guide.registerLab('calc-2', mountCalc2);
  guide.registerLab('calc-3', mountCalc3);
  guide.registerLab('calc-4', mountCalc4);
  guide.registerLab('calc-5', mountCalc5);
  guide.registerLab('calc-6', mountCalc6);
  guide.registerLab('react-stepper', mountReactStepper);

  /* ------------------------------------------------------------------------
     #labs Hub Renderer (guide.renderLabsHub)
     ------------------------------------------------------------------------ */
  function normalizeLabId(raw) {
    var candidate = String(raw || '').trim().toLowerCase();
    if (candidate && typeof guide.getLabMeta === 'function' && guide.getLabMeta(candidate)) {
      return candidate;
    }
    return 'calc-1';
  }

  guide.renderLabsHub = function renderLabsHub(containerEl, opts) {
    var options = opts || {};
    var catalog = Array.isArray(guide.labCatalog) ? guide.labCatalog : [];
    var initialRaw = options.activeLab || options.subAnchor || '';
    var activeId = normalizeLabId(initialRaw);
    var activeLabCleanup = null;

    var tabsHtml = catalog.map(function (lab) {
      var selected = lab.id === activeId;
      return '<button type="button" role="tab" id="hub-tab-' + esc(lab.id) + '" data-lab-tab="' + esc(lab.id) + '" aria-selected="' + (selected ? 'true' : 'false') + '" aria-controls="hub-panel-stage">' +
        esc(lab.code + ' · ' + lab.title.split('（')[0].replace('交互式', '')) +
        '</button>';
    }).join('');

    var dirCardsHtml = catalog.map(function (lab) {
      var chapterMeta = typeof guide.getManifestItem === 'function' ? guide.getManifestItem(lab.chapterId) : null;
      var chapterLabel = chapterMeta ? (chapterMeta.code + ' ' + chapterMeta.title) : lab.chapterId.toUpperCase();
      var extraChap = lab.id === 'calc-1'
        ? ' <a class="pill-link" href="#a3" style="margin:0;padding:2px 8px;font-size:12px;"><span class="pill-link-code">A3</span>KV 章节</a>'
        : '';
      return '<div class="overview-card" data-track="' + esc(lab.track) + '">' +
        '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;">' +
          '<span class="lab-badge">' + esc(lab.code) + '</span>' +
          '<span class="badge-track badge-track-' + esc(lab.track) + '">' + esc(lab.track.toUpperCase()) + '</span>' +
        '</div>' +
        '<p style="margin:0 0 6px;font-weight:680;font-size:15px;color:var(--text);">' + esc(lab.title) + '</p>' +
        '<p style="margin:0 0 12px;font-size:13.5px;color:var(--text-2);line-height:1.6;">' + esc(lab.summary) + '</p>' +
        '<div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;">' +
          '<button type="button" class="lab-btn" data-jump-lab="' + esc(lab.id) + '">打开实验室</button>' +
          '<a class="pill-link" href="#' + esc(lab.chapterId) + '" style="margin:0;padding:2px 8px;font-size:12px;"><span class="pill-link-code">' + esc(chapterMeta ? chapterMeta.code : lab.chapterId.toUpperCase()) + '</span>' + esc(chapterLabel.replace(/^[A-Z]\d\s+/, '')) + '</a>' +
          extraChap +
        '</div>' +
      '</div>';
    }).join('');

    containerEl.innerHTML =
      '<div class="callout callout-info" style="margin-top:0;">' +
        '<div class="callout-title">7 个第一性原理工程实验室</div>' +
        '<p style="margin:0;">所有计算器均由纯确定性数学引擎（<code>calc-engine.js</code>）实时推导，使用 NVIDIA <strong>Dense</strong> 算力、精确 <code>128K = 131,072</code> 与 <code>GB / GiB</code> 双单位。支持键盘方向键切换标签页，并已同步嵌入各对应章节。</p>' +
      '</div>' +
      '<h2 id="labs-workspace">交互式实验工作台</h2>' +
      '<div style="border:1px solid var(--border);border-radius:var(--radius);background:var(--surface);overflow:hidden;">' +
        '<div class="lab-tabs" role="tablist" aria-label="交互式工程实验室切换" data-role="hub-tablist">' + tabsHtml + '</div>' +
      '</div>' +
      '<div id="hub-panel-stage" role="tabpanel" aria-labelledby="hub-tab-' + esc(activeId) + '" style="margin-top:16px;"></div>' +
      '<h2 id="labs-directory">全部 7 个实验室与章节映射</h2>' +
      '<div class="overview-grid">' + dirCardsHtml + '</div>';

    var tablistEl = containerEl.querySelector('[data-role="hub-tablist"]');
    var stageEl = containerEl.querySelector('#hub-panel-stage');

    function teardownActive() {
      if (typeof activeLabCleanup === 'function') {
        try { activeLabCleanup(); } catch (_) {}
        activeLabCleanup = null;
      }
    }

    function activateLab(labId, syncUrl) {
      var nextId = normalizeLabId(labId);
      activeId = nextId;
      var btns = tablistEl.querySelectorAll('[data-lab-tab]');
      for (var i = 0; i < btns.length; i++) {
        var isSel = btns[i].getAttribute('data-lab-tab') === nextId;
        btns[i].setAttribute('aria-selected', isSel ? 'true' : 'false');
        btns[i].setAttribute('tabindex', isSel ? '0' : '-1');
      }
      stageEl.setAttribute('aria-labelledby', 'hub-tab-' + nextId);

      teardownActive();
      stageEl.innerHTML = '';
      var meta = typeof guide.getLabMeta === 'function' ? guide.getLabMeta(nextId) : null;
      var mountFn = Object.prototype.hasOwnProperty.call(guide.labs, nextId) ? guide.labs[nextId] : null;
      if (typeof mountFn === 'function') {
        var cleanup = mountFn(stageEl, {
          mode: meta ? (meta.defaultMode || '') : '',
          chapterId: 'labs'
        });
        if (typeof cleanup === 'function') {
          activeLabCleanup = cleanup;
        }
      }
      if (syncUrl && global.history && typeof global.history.replaceState === 'function') {
        try { global.history.replaceState(null, '', '#labs/' + nextId); } catch (_) {}
      }
    }

    function onTabClick(ev) {
      var btn = ev.target && ev.target.closest ? ev.target.closest('[data-lab-tab]') : null;
      if (btn && tablistEl.contains(btn)) {
        activateLab(btn.getAttribute('data-lab-tab'), true);
      }
    }

    var detachHubTabKb = attachTablistKeyboard(tablistEl, '[data-lab-tab]', function (targetBtn) {
      activateLab(targetBtn.getAttribute('data-lab-tab'), true);
    });

    function onDirClick(ev) {
      var btn = ev.target && ev.target.closest ? ev.target.closest('[data-jump-lab]') : null;
      if (!btn || !containerEl.contains(btn)) return;
      var lid = btn.getAttribute('data-jump-lab');
      activateLab(lid, true);
      var ws = containerEl.querySelector('#labs-workspace');
      if (ws && typeof ws.scrollIntoView === 'function') {
        ws.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' });
      }
    }

    /* Single-owner route sync hook invoked by app.js renderRoute on #labs / #labs/<id> changes */
    containerEl._syncLabFromRoute = function syncLabFromRoute(labId) {
      var norm = normalizeLabId(labId);
      if (norm !== activeId) {
        activateLab(norm, false);
      }
    };

    tablistEl.addEventListener('click', onTabClick);
    containerEl.addEventListener('click', onDirClick);

    activateLab(activeId, false);

    /* Guard against cross-chapter #labs/<labId> scroll stranding when getElementById(slug) is null */
    if (initialRaw && global.document && !global.document.getElementById(initialRaw)) {
      safeScrollTop();
    }

    var hubCleaned = false;
    return function cleanupLabsHub() {
      if (hubCleaned) return;
      hubCleaned = true;
      teardownActive();
      detachHubTabKb();
      tablistEl.removeEventListener('click', onTabClick);
      containerEl.removeEventListener('click', onDirClick);
      delete containerEl._syncLabFromRoute;
    };
  };
})(typeof window !== 'undefined' ? window : globalThis);
