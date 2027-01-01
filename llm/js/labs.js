/* ==========================================================================
   LLM Engineering Guide v2 — Interactive Engineering Labs & #labs Hub
   Registers calc-1..calc-6, react-stepper, and window.LLMGuide.renderLabsHub
   synchronously (calc-7..calc-9 registered by labs-v2.js). 100% flat token
   styling, theme-reactive inline SVG charts, WAI-ARIA tabs, zero overflow.
   ========================================================================== */
(function (global) {
  'use strict';

  var guide = global.LLMGuide;
  if (!guide || typeof guide.registerLab !== 'function' || !guide.CalcEngine || guide.CalcEngine.ready === false) {
    return;
  }

  var CE = guide.CalcEngine;
  var DISCLAIMER = '解析模型估算 (Analytical Model Estimate)';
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
    if (v === 1048576) return '1M (1,048,576)';
    if (v === 524288) return '512K (524,288)';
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
      var btns = Array.prototype.slice.call(tablistEl.querySelectorAll(btnSelector)).filter(function (b) {
        return !b.hidden;
      });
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

  function renderGuideBox(steps) {
    if (!steps || !steps.length) return '';
    var lis = '';
    for (var i = 0; i < steps.length; i++) {
      lis += '<li>' + esc(steps[i]) + '</li>';
    }
    return '<div class="lab-guide-box">' +
      '<div class="lab-guide-title">试试这 3 个实验</div>' +
      '<ol>' + lis + '</ol>' +
      '</div>';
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
    var rawMode = String(options.mode || 'roofline').trim().toLowerCase();
    var isStarter = rawMode === 'starter';
    var state = isStarter ? {
      mode: 'roofline',
      gpu: 'rtx_4090',
      model: 'llama3_8b',
      weightPrecision: 'int4',
      kvPrecision: 'bf16',
      attentionOverride: 'model',
      numGpus: 1,
      promptLen: 2048,
      seqLen: 8192,
      batchSize: 4
    } : {
      mode: rawMode === 'kv' ? 'kv' : 'roofline',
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
      { id: 'rtx4090_ll8b', label: '入门 · Llama-3.1 8B · 1×RTX 4090 INT4', patch: { gpu: 'rtx_4090', model: 'llama3_8b', weightPrecision: 'int4', kvPrecision: 'bf16', attentionOverride: 'model', numGpus: 1, promptLen: 2048, seqLen: 8192, batchSize: 4 } },
      { id: 'm4max_qwen14b', label: '端侧 · Qwen3 14B · M4 Max 128GB', patch: { gpu: 'm4_max', model: 'qwen3_14b', weightPrecision: 'int4', kvPrecision: 'bf16', attentionOverride: 'model', numGpus: 1, promptLen: 2048, seqLen: 16384, batchSize: 2 } },
      { id: 'll70_h100', label: 'Llama-3 70B · 2×H100', patch: { gpu: 'h100_sxm', model: 'llama3_70b', weightPrecision: 'bf16', kvPrecision: 'bf16', attentionOverride: 'model', numGpus: 2, promptLen: 4096, seqLen: 131072, batchSize: 16 } },
      { id: 'dsv3_h200', label: 'DeepSeek-V3 · 8×H200 FP8', patch: { gpu: 'h200_sxm', model: 'deepseek_v3', weightPrecision: 'fp8', kvPrecision: 'fp8', attentionOverride: 'model', numGpus: 8, promptLen: 4096, seqLen: 131072, batchSize: 32 } },
      { id: 'qwen_h200', label: 'Qwen3-Next 80B · 1×H200 FP8', patch: { gpu: 'h200_sxm', model: 'qwen3_next_80b', weightPrecision: 'fp8', kvPrecision: 'bf16', attentionOverride: 'model', numGpus: 1, promptLen: 4096, seqLen: 131072, batchSize: 8 } },
      { id: 'dsv3_gb200', label: 'DeepSeek-V3 · 8×GB200 NVFP4', patch: { gpu: 'gb200_gpu', model: 'deepseek_v3', weightPrecision: 'nvfp4', kvPrecision: 'fp8', attentionOverride: 'model', numGpus: 8, promptLen: 8192, seqLen: 131072, batchSize: 64 } },
      { id: 'hopper_fp4', label: 'Hopper FP4 边界测试', patch: { gpu: 'h100_sxm', model: 'llama3_70b', weightPrecision: 'nvfp4', kvPrecision: 'bf16', attentionOverride: 'model', numGpus: 1, promptLen: 4096, seqLen: 8192, batchSize: 16 } },
      { id: 'rubin_dsv3', label: 'DeepSeek-V3 · 8×Vera Rubin NVFP4', patch: { gpu: 'vera_rubin_gpu', model: 'deepseek_v3', weightPrecision: 'nvfp4', kvPrecision: 'fp8', attentionOverride: 'model', numGpus: 8, promptLen: 8192, seqLen: 131072, batchSize: 128 } },
      { id: 'kimi_lin_h200', label: 'Kimi Linear 48B · 1×H200 (KDA+MLA)', patch: { gpu: 'h200_sxm', model: 'kimi_linear_48b', weightPrecision: 'fp8', kvPrecision: 'fp8', attentionOverride: 'model', numGpus: 1, promptLen: 8192, seqLen: 131072, batchSize: 32 } },
      { id: 'gemma3_nvfp4', label: 'Gemma 3 27B · 1×GB200 NVFP4 KV', patch: { gpu: 'gb200_gpu', model: 'gemma3_27b', weightPrecision: 'fp8', kvPrecision: 'nvfp4', attentionOverride: 'model', numGpus: 1, promptLen: 4096, seqLen: 131072, batchSize: 64 } },
      { id: 'mi455x_dsv3', label: 'DeepSeek-V3 · 4×MI455X MXFP4', patch: { gpu: 'amd_mi455x', model: 'deepseek_v3', weightPrecision: 'mxfp4', kvPrecision: 'fp8', attentionOverride: 'model', numGpus: 4, promptLen: 8192, seqLen: 131072, batchSize: 128 } },
      { id: 'ironwood_ll70', label: 'Llama-3 70B · 2×Ironwood FP8', patch: { gpu: 'tpu_v7_ironwood', model: 'llama3_70b', weightPrecision: 'fp8', kvPrecision: 'fp8', attentionOverride: 'model', numGpus: 2, promptLen: 4096, seqLen: 131072, batchSize: 8 } },
      { id: 'qwen4_1m_nvfp4', label: 'Qwen4-35B-A3B · 1M NVFP4 KV', patch: { gpu: 'gb200_gpu', model: 'qwen4_35b_a3b', weightPrecision: 'fp8', kvPrecision: 'nvfp4', attentionOverride: 'model', numGpus: 1, promptLen: 8192, seqLen: 1048576, batchSize: 8 } },
      { id: 'ling33_4xg300', label: 'Ling-3.3-flash · 4×GB300 FP8 (7:1 KDA/CSA)', patch: { gpu: 'gb300_gpu', model: 'ling33_flash', weightPrecision: 'fp8', kvPrecision: 'fp8', attentionOverride: 'model', numGpus: 4, promptLen: 8192, seqLen: 131072, batchSize: 32 } },
      { id: 'hy41_1m_engram', label: 'Hy4.1-flash · 1M Engram+MLA (2×H200)', patch: { gpu: 'h200_sxm', model: 'hy41_flash', weightPrecision: 'fp8', kvPrecision: 'fp8', attentionOverride: 'model', numGpus: 2, promptLen: 8192, seqLen: 1048576, batchSize: 8 } }
    ];

    container.innerHTML =
      '<div class="lab-card" data-lab-widget="calc-1">' +
        '<div class="lab-header">' +
          '<p class="lab-title"><span class="lab-badge">LAB 1</span><span>显存、KV Cache 与屋顶线估算器</span></p>' +
          '<div class="lab-presets">' + renderHeaderLink('calc-1', isStarter ? 'f3' : 'a1', inHub) + '</div>' +
        '</div>' +
        renderDisclaimerBar('Dense TFLOPS 基准 · RTX 4090/5090/M4 Max → Vera Rubin/MI455X/Ironwood · 128K = 131,072 tokens · GB vs GiB') +
        '<div class="lab-subtabs" role="tablist" aria-label="计算器视图切换" data-role="calc1-tablist" style="display:flex;flex-wrap:wrap;gap:6px;padding:10px 18px;border-bottom:1px solid var(--border);background:var(--surface-2);">' +
          '<button type="button" role="tab" class="lab-btn' + (state.mode === 'roofline' ? ' is-active' : '') + '" id="' + uid + '-tab-roofline" data-submode="roofline" aria-selected="' + (state.mode === 'roofline' ? 'true' : 'false') + '" aria-controls="' + uid + '-panel" tabindex="' + (state.mode === 'roofline' ? '0' : '-1') + '" style="height:auto;min-height:30px;padding:4px 10px;line-height:1.35;text-align:left;">屋顶线与推理延迟 (Roofline)</button>' +
          '<button type="button" role="tab" class="lab-btn' + (state.mode === 'kv' ? ' is-active' : '') + '" id="' + uid + '-tab-kv" data-submode="kv" aria-selected="' + (state.mode === 'kv' ? 'true' : 'false') + '" aria-controls="' + uid + '-panel" tabindex="' + (state.mode === 'kv' ? '0' : '-1') + '" style="height:auto;min-height:30px;padding:4px 10px;line-height:1.35;text-align:left;">KV Cache 与显存账本 (HBM)</button>' +
        '</div>' +
        '<div class="lab-controls">' +
          '<div class="lab-field" style="grid-column:1 / -1;">' +
            '<div class="lab-field-head"><span>典型部署预设</span><span class="lab-value" data-out="gpu-arch"></span></div>' +
            '<div class="lab-presets" data-role="presets">' +
              presets.map(function (pr) {
                return '<button type="button" class="lab-btn" data-preset="' + esc(pr.id) + '" style="height:auto;min-height:30px;padding:4px 10px;line-height:1.35;text-align:left;">' + esc(pr.label) + '</button>';
              }).join('') +
            '</div>' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-gpu">GPU / 加速器硬件 (Dense 基准)</label></div>' +
            '<select id="' + uid + '-gpu" data-control="gpu">' +
              '<optgroup label="数据中心 / 机柜旗舰 (L2–L3)">' +
                '<option value="h100_sxm">H100 SXM (80GB · 3.35 TB/s)</option>' +
                '<option value="h200_sxm">H200 SXM (141GB · 4.80 TB/s)</option>' +
                '<option value="hgx_b200">HGX/DGX B200 (180GB · 8.0 TB/s)</option>' +
                '<option value="gb200_gpu">GB200 NVL72 单卡 (186GB · 8.0 TB/s)</option>' +
                '<option value="gb300_gpu">GB300 NVL72 单卡 (279GB · 8.0 TB/s)</option>' +
                '<option value="vera_rubin_gpu">Vera Rubin NVL72 单卡 (288GB HBM4 · 19.2 TB/s)</option>' +
                '<option value="amd_mi455x">AMD MI455X 单卡 (432GB HBM4 · 23.3 TB/s)</option>' +
                '<option value="tpu_v7_ironwood">Google Ironwood TPU v7 (192GB HBM3e · 7.38 TB/s)</option>' +
              '</optgroup>' +
              '<optgroup label="入门 / 消费级 / 中端与端侧 (L0–L2)">' +
                '<option value="rtx_4090">RTX 4090 (24GB GDDR6X · 1.01 TB/s)</option>' +
                '<option value="rtx_5090">RTX 5090 (32GB GDDR7 · 1.79 TB/s · FP4)</option>' +
                '<option value="l40s">NVIDIA L40S (48GB GDDR6 · 0.86 TB/s)</option>' +
                '<option value="a100_80g">NVIDIA A100 SXM (80GB HBM2e · 2.04 TB/s)</option>' +
                '<option value="m4_max">Apple M4 Max (128GB 统一内存 · 0.55 TB/s)</option>' +
              '</optgroup>' +
            '</select>' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-model">模型架构</label></div>' +
            '<select id="' + uid + '-model" data-control="model">' +
              '<optgroup label="数据中心大模型 (L2–L3)">' +
                '<option value="llama3_70b">Llama-3 70B (Dense · GQA-8)</option>' +
                '<option value="deepseek_v3">DeepSeek-V3 (671B-A37B · MLA)</option>' +
                '<option value="qwen3_next_80b">Qwen3-Next (80B-A3B · Hybrid GDN)</option>' +
                '<option value="kimi_k2">Kimi K2 (1.04T-A32B · MLA)</option>' +
                '<option value="kimi_linear_48b">Kimi Linear (48B-A3B · 3:1 KDA+MLA)</option>' +
                '<option value="gemma3_27b">Gemma 3 27B (Dense · 5:1 SWA W=1024)</option>' +
                '<option value="qwen4_35b_a3b">Qwen4-35B-A3B (35B+20.5B 主机查表 · 3:1 GDN 线性+QSA 稀疏)</option>' +
                '<option value="ling33_flash">Ant Ling-3.3-flash 560B-A25B (7:1 KDA 线性+CSA 稀疏 MLA)</option>' +
                '<option value="hy41_flash">Tencent Hy4.1-flash 220B-A12B (63.5B Engram 主机查表 + MLA)</option>' +
              '</optgroup>' +
              '<optgroup label="入门 7B–14B 模型 (L0–L2)">' +
                '<option value="llama3_8b">Llama-3.1 8B (Dense · GQA-8)</option>' +
                '<option value="qwen25_7b">Qwen2.5 7B (Dense · GQA-4)</option>' +
                '<option value="qwen3_14b">Qwen3 14B (Dense · GQA-8)</option>' +
              '</optgroup>' +
            '</select>' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-wprec">权重精度</label></div>' +
            '<select id="' + uid + '-wprec" data-control="weightPrecision">' +
              '<option value="bf16">BF16 (2.0 B/param)</option>' +
              '<option value="fp8">FP8 E4M3 (1.0 B/param)</option>' +
              '<option value="nvfp4">NVFP4 (0.5625 B/param · Blackwell/Rubin)</option>' +
              '<option value="mxfp4">MXFP4 (0.53125 B/param · MI455X / OCP · Blackwell/Rubin)</option>' +
              '<option value="int4">INT4 W4A16 (0.5625 B/param)</option>' +
            '</select>' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-kvprec">KV Cache 精度 / 机制</label></div>' +
            '<div style="display:flex;gap:6px;">' +
              '<select id="' + uid + '-kvprec" data-control="kvPrecision" aria-label="KV 精度" style="flex:1;">' +
                '<option value="bf16">KV BF16 (2.0 B)</option>' +
                '<option value="fp8">KV FP8 (1.0 B)</option>' +
                '<option value="nvfp4">KV NVFP4 (0.5625 B)</option>' +
                '<option value="int4_g64">KV INT4-g64 (0.5625 B)</option>' +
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
                '<option value="hybrid_kda_mla">Kimi 3:1 KDA+MLA</option>' +
                '<option value="swa_5_1">Gemma 5:1 SWA (W=1024)</option>' +
                '<option value="hybrid_swa_mla">Hy4.1 1:3 Sparse+SWA MLA</option>' +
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
              '<option value="1048576">1M (1,048,576)</option>' +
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
        renderGuideBox([
          '点击「入门 · Llama-3.1 8B · 1×RTX 4090 INT4」，切到 KV 显存标签对比 BF16 (16.1 GB) 与 INT4 (4.5 GB) 对安全最大并发 B_max 的放大效应。',
          '在 Roofline 视图下把并发批大小 B 从 1 拖到 128，观察 Decode 菱形落点如何沿斜坡右移逼近屋顶线拐点 I_ridge。',
          '点击「Hopper FP4 边界测试」，观察 H100 不支持原生 FP4 自动回退至 W4A16 BF16 算力上限的告警，再切换到 RTX 5090 或 GB200 对比原生 FP4。'
        ]) +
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
        tabs[i].classList.toggle('is-active', isSel);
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
      var effPeakTf = res.hardware.peakDenseTflopsPerGpu * res.inputs.computeUtil;
      var effRidgeAi = res.hardware.ridgePoint * (res.inputs.computeUtil / Math.max(1e-6, res.inputs.memBwUtil));
      var effLeft = xOf(minAi).toFixed(1) + ',' + yOf(minAi * res.hardware.hbmBwTBps * res.inputs.memBwUtil).toFixed(1);
      var effKnee = xOf(effRidgeAi).toFixed(1) + ',' + yOf(effPeakTf).toFixed(1);
      var effRight = xOf(maxAi).toFixed(1) + ',' + yOf(effPeakTf).toFixed(1);
      var effLinePts = effLeft + ' ' + effKnee + ' ' + effRight;

      /* Ensure exact knee point appears on roofline polyline */
      var kneePeak = xOf(res.hardware.ridgePoint).toFixed(1) + ',' + peakY.toFixed(1);
      var leftPeak = xOf(minAi).toFixed(1) + ',' + yOf(minAi * res.hardware.hbmBwTBps).toFixed(1);
      var rightPeak = xOf(maxAi).toFixed(1) + ',' + peakY.toFixed(1);

      var preX = xOf(res.prefill.arithmeticIntensity);
      var preY = yOf(res.prefill.achievedPerGpuTflops);
      var decX = xOf(res.decode.arithmeticIntensity);
      var decY = yOf(res.decode.achievedPerGpuTflops);

      var xTicks = [1, 4, 16, 64, 256, 1024, 4096];
      var yTicks = [10, 100, 1000, 10000, 50000];
      var grid = '';
      for (var xi = 0; xi < xTicks.length; xi++) {
        var gx = xOf(xTicks[xi]);
        grid += '<line x1="' + gx.toFixed(1) + '" y1="' + padT + '" x2="' + gx.toFixed(1) + '" y2="' + (padT + plotH) + '" stroke="var(--border)" stroke-width="1"/>' +
          '<text x="' + gx.toFixed(1) + '" y="' + (padT + plotH + 18) + '" text-anchor="middle" font-size="12.5" fill="var(--diag-ink-muted)">' + xTicks[xi] + '</text>';
      }
      for (var yi = 0; yi < yTicks.length; yi++) {
        if (yTicks[yi] <= maxTf) {
          var gy = yOf(yTicks[yi]);
          var yLbl = yTicks[yi] >= 10000 ? ((yTicks[yi] / 1000) + 'K') : String(yTicks[yi]);
          grid += '<line x1="' + padL + '" y1="' + gy.toFixed(1) + '" x2="' + (padL + plotW) + '" y2="' + gy.toFixed(1) + '" stroke="var(--border)" stroke-width="1"/>' +
            '<text x="' + (padL - 8) + '" y="' + (gy + 4).toFixed(1) + '" text-anchor="end" font-size="12.5" fill="var(--diag-ink-muted)">' + yLbl + '</text>';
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
          ? Math.min(ai * res.hardware.hbmBwTBps * res.inputs.memBwUtil, res.hardware.peakDenseTflopsPerGpu * res.inputs.computeUtil)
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
        '<polyline fill="none" stroke="var(--diag-line)" stroke-width="1.5" stroke-dasharray="4,4" points="' + effLinePts + '"/>' +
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
          '<rect x="204" y="' + ry + '" width="' + rw.toFixed(1) + '" height="16" rx="3" fill="' + fill + '" opacity="' + (r.isActive ? '0.92' : '0.58') + '"/>' +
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
      var kvCapNote = '所有 KV 字节均按精确整数公式核算；当前选中机制以绿色高亮。';
      if (res.kv.mode === 'hybrid_kda_mla') {
        kvCapNote = res.inputs.modelId === 'ling33_flash'
          ? ('Ant Ling-3.3-flash 7:1 混合注意力（KDA 线性 + CSA 稀疏 MLA）：仅 9/72 层 CSA 随上下文线性增长，63/72 层 KDA 占用常量状态 O(1) = ' + fmtNum(res.kv.stateMiBPerSeq, 2) + ' MiB/序列。')
          : ('Kimi Linear 3:1 KDA+MLA：仅 1/4 MLA 层随上下文线性增长，3/4 KDA 层占用常量状态 O(1) = ' + fmtNum(res.kv.stateMiBPerSeq, 2) + ' MiB/序列。');
      } else if (res.kv.mode === 'hybrid_swa_mla') {
        kvCapNote = '1:3 Sparse+SWA MLA：仅 12/42 层稀疏 MLA 随上下文线性增长，30/42 层 SWA MLA 锁定 W=512 窗口上限（固定 ' + fmtNum(res.kv.stateMiBPerSeq, 2) + ' MiB/序列）。';
      } else if (res.kv.mode === 'swa_5_1') {
        kvCapNote = 'Gemma 3 5:1 SWA：仅 1/6 全局层随上下文线性增长，5/6 局部层锁定 W=1024 窗口上限（固定 ' + fmtNum(res.kv.stateMiBPerSeq, 1) + ' MiB/序列）。';
      } else if (res.kv.stateBytesPerSeq > 0) {
        kvCapNote = 'Hybrid GDN 额外占用常量状态 O(1) = ' + fmtNum(res.kv.stateMiBPerSeq, 2) + ' MiB/序列（与上下文长度无关）。';
      }
      return wrapSvg(svg, kvCapNote);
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

      root.querySelector('[data-out="gpu-arch"]').textContent = res.hardware.arch + ' · ' + fmtNum(res.hardware.hbmBwTBps, 2) + ' TB/s · Sweep ' + fmtNum((res.hardware.hbmBwTBps * 1000) / Math.max(1, res.hardware.hbmGB), 1) + '/s';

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
            sub: (res.kv.mode === 'flashmla_fp8' ? 'FP8' : state.kvPrecision.toUpperCase()) + ' · ' + fmtNum(res.kv.kibPerToken, 1) + ' KiB/tok' + (res.kv.mode === 'swa_5_1' ? ' (1/6 全局 + W=1024 局部)' : (res.kv.mode === 'hybrid_swa_mla' ? ' (12 Sparse + 30 SWA W=512 MLA)' : (res.kv.stateBytesPerSeq > 0 ? (' + ' + fmtNum(res.kv.stateMiBPerSeq, 1) + ' MiB 状态') : ''))),
            tone: 'ok',
            attr: 'data-metric="kv-per-tok"'
          },
          {
            label: state.seqLen > 262144 ? ('单序列 KV @ S=' + fmtTokensShort(state.seqLen)) : '128K (131,072) 单序列 KV',
            value: state.seqLen > 262144 ? (fmtNum(res.kv.perSeqGiB, 2) + ' GiB') : (fmtNum(res.kv.at128KGB, 2) + ' GB'),
            sub: state.seqLen > 262144
              ? (fmtNum(res.kv.perSeqGB, 2) + ' GB · 128K=' + fmtNum(res.kv.at128KGiB, 2) + ' GiB · 压缩 ' + fmtNum(res.kv.compressionVsMha, 2) + '× vs MHA')
              : (fmtNum(res.kv.at128KGiB, 2) + ' GiB · 压缩 ' + fmtNum(res.kv.compressionVsMha, 2) + '× vs MHA'),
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

      var hostNoteHtml = res.model.hostMemoryNote ? (' · ' + esc(res.model.hostMemoryNote)) : '';
      slotTable.innerHTML =
        '<div class="data-table-wrap" style="margin:12px 0 6px;">' +
          '<table class="data-table">' +
            '<thead><tr><th>Attention 机制</th><th class="num">单层/Token</th><th class="num">全层/Token</th><th class="num">128K (131,072) 单序列</th><th class="num">较 MHA 压缩</th></tr></thead>' +
            '<tbody>' + rowsHtml + '</tbody>' +
          '</table>' +
        '</div>' +
        '<p class="table-note">' + esc(res.hardware.denseVsSparseNote) + ' · ' + esc(res.hardware.hbmBwNote) + hostNoteHtml + '</p>';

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
    var isPeftMode = String(options.mode || '').trim().toLowerCase() === 'peft';
    var state = isPeftMode ? {
      model: 'llama3_8b',
      gpu: 'rtx_4090',
      worldSize: 1,
      tp: 1,
      pp: 1,
      cp: 1,
      ep: 1,
      microbatches: 8,
      seqLen: 4096,
      zeroStage: 0,
      optimizer: 'adamw',
      ppSchedule: '1f1b',
      cpMode: 'ring',
      activationCheckpointing: 'full',
      useSP: false,
      trainingMode: 'qlora',
      loraRank: 16
    } : {
      model: 'llama3_70b',
      gpu: 'h100_sxm',
      worldSize: 64,
      tp: 8,
      pp: 8,
      cp: 1,
      ep: 1,
      microbatches: 32,
      seqLen: 4096,
      zeroStage: 1,
      optimizer: 'adamw',
      ppSchedule: '1f1b',
      cpMode: 'ring',
      activationCheckpointing: 'legacy',
      useSP: true,
      trainingMode: 'full',
      loraRank: 16
    };

    var presets = [
      { id: 'qlora_4090_8b', label: '入门 · 1×RTX 4090 · Llama-3.1 8B QLoRA', patch: { model: 'llama3_8b', gpu: 'rtx_4090', worldSize: 1, tp: 1, pp: 1, cp: 1, ep: 1, microbatches: 8, seqLen: 4096, zeroStage: 0, optimizer: 'adamw', ppSchedule: '1f1b', cpMode: 'ring', activationCheckpointing: 'full', useSP: false, trainingMode: 'qlora', loraRank: 16 } },
      { id: 'lora_4090_8b', label: '对比 · 1×RTX 4090 · Llama-3.1 8B BF16 LoRA', patch: { model: 'llama3_8b', gpu: 'rtx_4090', worldSize: 1, tp: 1, pp: 1, cp: 1, ep: 1, microbatches: 8, seqLen: 4096, zeroStage: 0, optimizer: 'adamw', ppSchedule: '1f1b', cpMode: 'ring', activationCheckpointing: 'full', useSP: false, trainingMode: 'lora', loraRank: 16 } },
      { id: 'll70_1f1b', label: 'Llama-3 70B · 1F1B (PP=8, M=32)', patch: { model: 'llama3_70b', gpu: 'h100_sxm', worldSize: 64, tp: 8, pp: 8, cp: 1, ep: 1, microbatches: 32, seqLen: 4096, zeroStage: 1, optimizer: 'adamw', ppSchedule: '1f1b', cpMode: 'ring', activationCheckpointing: 'legacy', useSP: true, trainingMode: 'full', loraRank: 16 } },
      { id: 'dsv3_dual', label: 'DeepSeek-V3 · DualPipe + EP64', patch: { model: 'deepseek_v3', gpu: 'h200_sxm', worldSize: 512, tp: 1, pp: 8, cp: 1, ep: 64, microbatches: 32, seqLen: 4096, zeroStage: 1, optimizer: 'adamw', ppSchedule: 'dualpipe', cpMode: 'ring', activationCheckpointing: 'legacy', useSP: true, trainingMode: 'full', loraRank: 16 } },
      { id: 'gb200_dpv', label: 'Llama-3 70B · GB200 DualPipeV + Muon', patch: { model: 'llama3_70b', gpu: 'gb200_gpu', worldSize: 64, tp: 8, pp: 8, cp: 1, ep: 1, microbatches: 32, seqLen: 4096, zeroStage: 3, optimizer: 'muon', ppSchedule: 'dualpipev', cpMode: 'ring', activationCheckpointing: 'legacy', useSP: true, trainingMode: 'full', loraRank: 16 } },
      { id: 'ulysses_trap', label: 'Ulysses 越界警告 (CP=16 > n_kv=8)', patch: { model: 'llama3_70b', gpu: 'h100_sxm', worldSize: 128, tp: 4, pp: 2, cp: 16, ep: 1, microbatches: 16, seqLen: 4096, zeroStage: 3, optimizer: 'adamw', ppSchedule: 'zb1p', cpMode: 'ulysses', activationCheckpointing: 'legacy', useSP: true, trainingMode: 'full', loraRank: 16 } },
      { id: 'korthikanti_sel', label: 'Korthikanti 选择性重算 (s=8192)', patch: { model: 'llama3_70b', gpu: 'h100_sxm', worldSize: 64, tp: 8, pp: 8, cp: 1, ep: 1, microbatches: 32, seqLen: 8192, zeroStage: 1, optimizer: 'adamw', ppSchedule: '1f1b', cpMode: 'ring', activationCheckpointing: 'selective_attn', useSP: true, trainingMode: 'full', loraRank: 16 } },
      { id: 'zb2p_zero', label: 'ZB2P 零气泡 (2×激活)', patch: { model: 'llama3_70b', gpu: 'h200_sxm', worldSize: 64, tp: 8, pp: 8, cp: 1, ep: 1, microbatches: 32, seqLen: 4096, zeroStage: 1, optimizer: 'adamw', ppSchedule: 'zb2p', cpMode: 'ring', activationCheckpointing: 'selective_attn', useSP: true, trainingMode: 'full', loraRank: 16 } },
      { id: 'zbv_zero', label: 'ZBV 零气泡 (1×激活 · 2×P2P)', patch: { model: 'llama3_70b', gpu: 'h200_sxm', worldSize: 64, tp: 8, pp: 8, cp: 1, ep: 1, microbatches: 32, seqLen: 4096, zeroStage: 1, optimizer: 'adamw', ppSchedule: 'zbv', cpMode: 'ring', activationCheckpointing: 'selective_attn', useSP: true, trainingMode: 'full', loraRank: 16 } }
    ];

    container.innerHTML =
      '<div class="lab-card" data-lab-widget="calc-2">' +
        '<div class="lab-header">' +
          '<p class="lab-title"><span class="lab-badge">LAB 2</span><span>5D 分布式并行拓扑、显存与通信计算器（含 LoRA / QLoRA）</span></p>' +
          '<div class="lab-presets">' + renderHeaderLink('calc-2', isPeftMode ? 'b7' : 'b2', inHub) + '</div>' +
        '</div>' +
        renderDisclaimerBar('单卡 QLoRA/LoRA → 万卡 5D 并行 · ZeRO/FSDP2 · AdamW (16Ψ) vs Muon (12Ψ) · Korthikanti 激活重算 · 7 种 PP 气泡') +
        '<div class="lab-controls">' +
          '<div class="lab-field" style="grid-column:1 / -1;">' +
            '<div class="lab-field-head"><span>典型训练拓扑预设</span><span class="lab-value" data-out="nvlink-info"></span></div>' +
            '<div class="lab-presets">' +
              presets.map(function (pr) {
                return '<button type="button" class="lab-btn" data-preset="' + esc(pr.id) + '" style="height:auto;min-height:30px;padding:4px 10px;line-height:1.35;text-align:left;">' + esc(pr.label) + '</button>';
              }).join('') +
            '</div>' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-model">训练模型</label></div>' +
            '<select id="' + uid + '-model" data-control="model">' +
              '<optgroup label="集群大模型 (L2–L3)">' +
                '<option value="llama3_70b">Llama-3 70B (Dense · n_kv=8)</option>' +
                '<option value="deepseek_v3">DeepSeek-V3 (671B MoE)</option>' +
                '<option value="kimi_k2">Kimi K2 (1.04T MoE)</option>' +
                '<option value="ling33_flash">Ant Ling-3.3-flash 560B-A25B (7:1 KDA 线性+CSA 稀疏)</option>' +
                '<option value="hy41_flash">Tencent Hy4.1-flash 220B-A12B (63.5B Engram 查表 + MLA)</option>' +
              '</optgroup>' +
              '<optgroup label="入门微调模型 (7B–14B)">' +
                '<option value="llama3_8b">Llama-3.1 8B (Dense · n_kv=8)</option>' +
                '<option value="qwen25_7b">Qwen2.5 7B (Dense · n_kv=4)</option>' +
                '<option value="qwen3_14b">Qwen3 14B (Dense · n_kv=8)</option>' +
              '</optgroup>' +
            '</select>' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-gpu">集群 GPU 规格</label></div>' +
            '<select id="' + uid + '-gpu" data-control="gpu">' +
              '<optgroup label="数据中心集群 (NVLink)">' +
                '<option value="h100_sxm">H100 SXM (80GB · NVLink 8)</option>' +
                '<option value="h200_sxm">H200 SXM (141GB · NVLink 8)</option>' +
                '<option value="hgx_b200">HGX B200 (180GB · NVLink 8)</option>' +
                '<option value="gb200_gpu">GB200 NVL72 (186GB · NVLink 72)</option>' +
                '<option value="gb300_gpu">GB300 NVL72 (279GB · NVLink 72)</option>' +
                '<option value="vera_rubin_gpu">Vera Rubin NVL72 (288GB · NVLink 72)</option>' +
              '</optgroup>' +
              '<optgroup label="单机 / 小集群微调 (L0–L2)">' +
                '<option value="rtx_4090">RTX 4090 (24GB · PCIe Gen4)</option>' +
                '<option value="rtx_5090">RTX 5090 (32GB · PCIe Gen5)</option>' +
                '<option value="l40s">NVIDIA L40S (48GB · PCIe Gen4)</option>' +
                '<option value="a100_80g">NVIDIA A100 SXM (80GB · NVLink 8)</option>' +
              '</optgroup>' +
            '</select>' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-tmode">训练模式 (Full-FT / PEFT)</label></div>' +
            '<select id="' + uid + '-tmode" data-control="trainingMode">' +
              '<option value="full" selected>全参 Full-FT (16Ψ/12Ψ)</option>' +
              '<option value="lora">LoRA (r=16 · BF16 冻结基座)</option>' +
              '<option value="qlora">QLoRA (NF4 r=16 · 0.55B 基座)</option>' +
            '</select>' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-w">总卡数 W</label></div>' +
            '<select id="' + uid + '-w" data-control="worldSize">' +
              '<option value="1">1 (单卡)</option><option value="2">2</option><option value="4">4</option>' +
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
              '<option value="zb2p">Zero-Bubble ZB2P (0% 气泡 · 2× 激活)</option>' +
              '<option value="zbv">Zero-Bubble ZBV (0% 气泡 · 1× 激活 · 2× P2P)</option>' +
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
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-actck">激活重算模式 (Korthikanti)</label></div>' +
            '<select id="' + uid + '-actck" data-control="activationCheckpointing">' +
              '<option value="legacy" selected>兼容默认 (Legacy 10·sbh/t)</option>' +
              '<option value="none">无重算 None (34/t + 5as/ht)</option>' +
              '<option value="selective_attn">选择性注意力重算 Selective Attn (34/t)</option>' +
              '<option value="selective_attn_swiglu">选择性 Attn+SwiGLU (20/t)</option>' +
              '<option value="full">全量激活重算 Full (2/t · +33% FLOP)</option>' +
              '<option value="cpu_offload">异步 CPU 激活卸载 (CPU Offload)</option>' +
            '</select>' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-seq2">训练序列长度 S</label></div>' +
            '<select id="' + uid + '-seq2" data-control="seqLen">' +
              '<option value="2048">2K (2,048)</option>' +
              '<option value="4096" selected>4K (4,096)</option>' +
              '<option value="8192">8K (8,192)</option>' +
              '<option value="16384">16K (16,384)</option>' +
              '<option value="32768">32K (32,768)</option>' +
            '</select>' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><span>序列并行 Sequence Parallel</span></div>' +
            '<button type="button" id="' + uid + '-sp" class="lab-btn" data-toggle="useSP" aria-pressed="true">Sequence Parallel (SP): 开启</button>' +
          '</div>' +
        '</div>' +
        '<div data-slot="metrics"></div>' +
        '<div class="lab-viz" data-slot="viz"></div>' +
        '<div style="padding:0 18px 14px;background:var(--surface);" data-slot="table"></div>' +
        '<div class="lab-warnings" data-slot="warnings"></div>' +
        renderGuideBox([
          '点击「入门 · 1×RTX 4090 · Llama-3.1 8B QLoRA」，再依次把训练模式切为 LoRA 与全参 Full-FT，对比单卡总显存从 ~6 GB → ~18 GB → ~130 GB (OOM) 的变化。',
          '切回「Korthikanti 选择性重算 (s=8192)」，将激活重算模式在「无重算」与「选择性注意力重算」间切换，观察仅增加 <5% FLOPs 即可削减 ~90% 激活显存。',
          '点击「ZB2P 零气泡」与「ZBV 零气泡」，对比同样 0% 气泡下 ZBV 如何把激活显存峰值压回 1×（代价是 2× P2P 通信）。'
        ]) +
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
      root.querySelector('[data-control="trainingMode"]').value = state.trainingMode;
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
      root.querySelector('[data-control="activationCheckpointing"]').value = state.activationCheckpointing;
      root.querySelector('[data-control="seqLen"]').value = String(state.seqLen);
      var spBtn = root.querySelector('[data-toggle="useSP"]');
      if (spBtn) {
        var spDisabled = state.tp <= 1;
        spBtn.disabled = spDisabled;
        spBtn.setAttribute('aria-pressed', (!spDisabled && state.useSP) ? 'true' : 'false');
        spBtn.textContent = spDisabled
          ? 'TP=1 时 SP 无切分'
          : (state.useSP ? 'Sequence Parallel (SP): 开启' : 'Sequence Parallel (SP): 关闭');
      }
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
      var hasMfu = Boolean(res.mfuBreakdown);
      var mfuTop = memTop + 86;
      var totalH = hasMfu ? (mfuTop + 66) : (memTop + 72);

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
          rowsSvg += '<rect x="' + bx.toFixed(1) + '" y="' + (ry + 1) + '" width="' + bw.toFixed(1) + '" height="16" rx="2" fill="' + (fillMap[b.type] || 'var(--diag-blue)') + '" stroke="' + (strokeMap[b.type] || 'var(--diag-blue-stroke)') + '" stroke-width="1"/>';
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

      var mfuBarSvg = '';
      if (hasMfu) {
        var mb = res.mfuBreakdown;
        var totalMs = Math.max(1e-6, mb.estimatedStepTimeMs);
        var recRatio = mb.usefulTrainFlops > 0 ? (mb.recomputeFlops / Math.max(1e-6, mb.usefulTrainFlops + mb.recomputeFlops)) : 0;
        var pureCompMs = mb.computeTimeMs * (1 - recRatio);
        var recMs = mb.computeTimeMs * recRatio;
        var cW = (pureCompMs / totalMs) * trackW;
        var rW = (recMs / totalMs) * trackW;
        var bW = (mb.ppBubbleTimeMs / totalMs) * trackW;
        var cmW = (mb.exposedCommTimeMs / totalMs) * trackW;
        mfuBarSvg =
          '<text x="16" y="' + (mfuTop - 10) + '" font-size="13" font-weight="700" fill="var(--diag-ink)">单步时间拆解 (Step ' + fmtMs(totalMs) + ' · MFU ' + fmtPct(mb.estimatedMfuPct, 1) + ')</text>' +
          '<rect x="' + leftX + '" y="' + mfuTop + '" width="' + trackW + '" height="24" rx="4" fill="var(--diag-slate)" stroke="var(--border)"/>' +
          '<rect x="' + leftX + '" y="' + mfuTop + '" width="' + cW.toFixed(1) + '" height="24" rx="3" fill="var(--diag-blue-stroke)"/>' +
          '<rect x="' + (leftX + cW).toFixed(1) + '" y="' + mfuTop + '" width="' + rW.toFixed(1) + '" height="24" fill="var(--diag-amber-stroke)"/>' +
          '<rect x="' + (leftX + cW + rW).toFixed(1) + '" y="' + mfuTop + '" width="' + bW.toFixed(1) + '" height="24" fill="var(--diag-line)"/>' +
          '<rect x="' + (leftX + cW + rW + bW).toFixed(1) + '" y="' + mfuTop + '" width="' + cmW.toFixed(1) + '" height="24" fill="var(--diag-coral-stroke)"/>' +
          '<text x="16" y="' + (mfuTop + 44) + '" font-size="12.5" fill="var(--diag-ink-muted)">■ 有效计算 ' + fmtMs(pureCompMs) + '  ■ 重算开销 ' + fmtMs(recMs) + '  ■ PP 气泡 ' + fmtMs(mb.ppBubbleTimeMs) + '  ■ 暴露通信 ' + fmtMs(mb.exposedCommTimeMs) + '</text>';
      }

      var modeTag = res.inputs.trainingMode === 'qlora'
        ? ('QLoRA r=' + res.inputs.loraRank)
        : (res.inputs.trainingMode === 'lora' ? ('LoRA r=' + res.inputs.loraRank) : 'Full-FT');

      var svg = '<svg class="tech-diagram" viewBox="0 0 ' + W + ' ' + totalH + '" style="min-width:620px;" role="img" aria-label="流水线并行甘特气泡时序图、单卡显存组成条与单步耗时拆解">' +
        '<rect x="0" y="0" width="' + W + '" height="' + totalH + '" fill="var(--diag-bg)"/>' +
        '<text x="16" y="22" font-size="13" font-weight="700" fill="var(--diag-ink)">流水线并行调度甘特预览（' + esc(res.pipeline.activeSchedule.toUpperCase()) + ' · 气泡率 ' + fmtPct(res.pipeline.bubblePct, 1) + '，空白灰槽 = 气泡）</text>' +
        rowsSvg +
        '<text x="16" y="' + (memTop - 10) + '" font-size="13" font-weight="700" fill="var(--diag-ink)">单卡显存分解：总计 ' + fmtNum(res.memory.totalMemGB, 1) + ' GB / ' + res.memory.gpuHbmGB + ' GB HBM（' + esc(modeTag) + ' · ' + res.inputs.optimizer.toUpperCase() + ' · ZeRO-' + res.inputs.zeroStage + '）</text>' +
        '<rect x="' + leftX + '" y="' + memTop + '" width="' + trackW + '" height="28" rx="4" fill="var(--diag-slate)" stroke="var(--border)"/>' +
        '<rect x="' + leftX + '" y="' + memTop + '" width="' + pW.toFixed(1) + '" height="28" rx="3" fill="var(--diag-blue-stroke)"/>' +
        '<rect x="' + (leftX + pW).toFixed(1) + '" y="' + memTop + '" width="' + gW.toFixed(1) + '" height="28" fill="var(--diag-green-stroke)"/>' +
        '<rect x="' + (leftX + pW + gW).toFixed(1) + '" y="' + memTop + '" width="' + oW.toFixed(1) + '" height="28" fill="var(--diag-amber-stroke)"/>' +
        '<rect x="' + (leftX + pW + gW + oW).toFixed(1) + '" y="' + memTop + '" width="' + aW.toFixed(1) + '" height="28" fill="var(--diag-coral-stroke)"/>' +
        '<line x1="' + hbmX.toFixed(1) + '" y1="' + (memTop - 5) + '" x2="' + hbmX.toFixed(1) + '" y2="' + (memTop + 34) + '" stroke="var(--danger)" stroke-width="2" stroke-dasharray="4,3"/>' +
        '<text x="16" y="' + (memTop + 48) + '" font-size="12.5" fill="var(--diag-ink-muted)">■ 参数 ' + fmtNum(res.memory.paramsGB, 1) + 'G   ■ 梯度 ' + fmtNum(res.memory.gradsGB, 2) + 'G   ■ 优化器 ' + fmtNum(res.memory.optimizerGB, 2) + 'G   ■ 激活 ' + fmtNum(res.memory.activationGB, 1) + 'G</text>' +
        mfuBarSvg +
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
      var modeSuffix = res.inputs.trainingMode !== 'full'
        ? (' · ' + res.inputs.trainingMode.toUpperCase() + ' (' + fmtPct(res.memory.adapterParamsPct, 2) + ' 可训)')
        : '';
      root.querySelector('[data-out="nvlink-info"]').textContent = 'NVLink 域 ' + res.inputs.nvlinkDomain + ' GPU · DP=' + res.inputs.dp + ' · S=' + fmtInt(res.inputs.seqLen) + modeSuffix;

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
          sub: '静态 ' + fmtNum(res.memory.totalStaticGB, 1) + ' GB (' + (res.inputs.trainingMode === 'full' ? (res.memory.weightMultiplier + '×权重') : (res.inputs.trainingMode.toUpperCase() + ' 基座' + fmtNum(res.memory.baseWeightsGB, 1) + 'G')) + ') · ' + fmtPct(res.memory.utilizationPct, 0),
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

      var mfuStripHtml = '';
      if (res.mfuBreakdown && res.activation) {
        var mb = res.mfuBreakdown;
        var act = res.activation;
        var actSub = act.mode === 'none'
          ? ('无重算 · 注意力占 ' + fmtPct(act.attnSharePct, 1))
          : (act.mode + (act.useSP ? ' + SP' : ' (无 SP)') + ' · ' + fmtNum(act.stagePeakGiB, 2) + ' GiB');
        mfuStripHtml = renderMetricsStrip([
          {
            label: '估算有效 MFU',
            value: fmtPct(mb.estimatedMfuPct, 1),
            sub: '重算 FLOP 开销 +' + fmtPct(act.recomputeFlopOverheadPct, 2),
            tone: mb.estimatedMfuPct >= 45 ? 'ok' : (mb.estimatedMfuPct >= 30 ? 'info' : 'warn'),
            attr: 'data-metric="mfu"'
          },
          {
            label: '单步耗时拆解',
            value: fmtMs(mb.estimatedStepTimeMs),
            sub: '算 ' + fmtMs(mb.computeTimeMs) + ' · 泡 ' + fmtMs(mb.ppBubbleTimeMs) + ' · 通 ' + fmtMs(mb.exposedCommTimeMs),
            tone: 'info',
            attr: 'data-metric="step-time"'
          },
          {
            label: '集群有效训练吞吐',
            value: fmtInt(mb.clusterTokensPerSec) + ' tok/s',
            sub: 'S=' + fmtInt(res.inputs.seqLen) + ' · M=' + res.inputs.microbatches,
            tone: 'info',
            attr: 'data-metric="train-tps"'
          },
          {
            label: '激活显存 / 重算模式',
            value: fmtNum(act.stagePeakGB, 2) + ' GB',
            sub: actSub,
            tone: act.stagePeakGB > res.memory.gpuHbmGB * 0.5 ? 'warn' : 'ok',
            attr: 'data-metric="act-mode"'
          }
        ]);
      }

      slotMetrics.innerHTML = renderMetricsStrip(metrics) + mfuStripHtml;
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

      var peftNoteHtml = res.inputs.trainingMode !== 'full'
        ? ('<p class="table-note">PEFT 显存细项（<code>' + esc(res.inputs.trainingMode.toUpperCase()) + ' r=' + res.inputs.loraRank + '</code>）：冻结基座 <strong>' + fmtNum(res.memory.baseWeightsGB, 2) + ' GB</strong>' +
          (res.memory.doubleQuantOverheadGB > 0 ? ('（含双重量化常数 ' + fmtNum(res.memory.doubleQuantOverheadGB, 2) + ' GB）') : '') +
          ' + 可训练适配器权重 ' + fmtNum(res.memory.adapterWeightsGB, 3) + ' GB + 梯度 ' + fmtNum(res.memory.adapterGradsGB, 3) + ' GB + 优化器 ' + fmtNum(res.memory.adapterOptimizerGB, 3) + ' GB（可训练参数 ' + fmtNum(res.memory.adapterParamsTotal / 1e6, 1) + 'M / ' + fmtPct(res.memory.adapterParamsPct, 2) + '）。</p>')
        : '';

      slotTable.innerHTML =
        '<div class="data-table-wrap" style="margin:12px 0 6px;">' +
          '<table class="data-table">' +
            '<thead><tr><th>PP 调度算法（PP=' + res.inputs.pp + ', M=' + res.inputs.microbatches + '）</th><th class="num">气泡 T_bub</th><th class="num">气泡占比</th><th class="num">权重</th><th class="num">峰值激活</th><th class="num">P2P</th></tr></thead>' +
            '<tbody>' + ppRows + '</tbody>' +
          '</table>' +
        '</div>' + peftNoteHtml;

      slotWarnings.innerHTML = renderWarnings(res.warnings);
    }

    function onEvent(ev) {
      var t = ev.target;
      if (!t) return;
      if (t.getAttribute('data-toggle') === 'useSP') {
        state.useSP = !state.useSP;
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
      if (['worldSize', 'tp', 'pp', 'cp', 'ep', 'microbatches', 'zeroStage', 'seqLen'].indexOf(ctrl) !== -1) {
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
      mode: 'disaggregated',
      kvTransferMode: 'blocking',
      prefixOffloadTier: 'none',
      prefixHitRate: 0
    };

    var presets = [
      { id: 'll70_ndr', label: 'Llama-3 70B · IB NDR 50 GB/s', patch: { gpu: 'h100_sxm', model: 'llama3_70b', gpusPerReplica: 2, weightPrecision: 'bf16', kvPrecision: 'bf16', promptLen: 4096, outputLen: 512, chunkSize: 512, decodeBatch: 16, arrivalRate: 1.5, totalReplicas: 8, prefillReplicas: 3, linkBwGBps: 50, ttftSloMs: 800, tpotSloMs: 50, kvTransferMode: 'blocking', prefixOffloadTier: 'none', prefixHitRate: 0 } },
      { id: 'dsv3_xdr', label: 'DeepSeek-V3 · IB XDR 100 GB/s', patch: { gpu: 'h200_sxm', model: 'deepseek_v3', gpusPerReplica: 8, weightPrecision: 'fp8', kvPrecision: 'fp8', promptLen: 8192, outputLen: 512, chunkSize: 512, decodeBatch: 32, arrivalRate: 3.0, totalReplicas: 8, prefillReplicas: 3, linkBwGBps: 100, ttftSloMs: 600, tpotSloMs: 45, kvTransferMode: 'blocking', prefixOffloadTier: 'none', prefixHitRate: 0 } },
      { id: 'slow_eth', label: '低速 200GbE KV 传输瓶颈', patch: { gpu: 'gb200_gpu', model: 'llama3_70b', gpusPerReplica: 4, weightPrecision: 'fp8', kvPrecision: 'bf16', promptLen: 16384, outputLen: 256, chunkSize: 512, decodeBatch: 16, arrivalRate: 1.5, totalReplicas: 8, prefillReplicas: 4, linkBwGBps: 25, ttftSloMs: 1200, tpotSloMs: 50, kvTransferMode: 'blocking', prefixOffloadTier: 'none', prefixHitRate: 0 } },
      { id: 'dynamo_pipe', label: 'Dynamo 按层流水 + Mooncake 80% 命中', patch: { gpu: 'h200_sxm', model: 'deepseek_v3', gpusPerReplica: 8, weightPrecision: 'fp8', kvPrecision: 'fp8', promptLen: 16384, outputLen: 512, chunkSize: 512, decodeBatch: 32, arrivalRate: 3.0, totalReplicas: 8, prefillReplicas: 3, linkBwGBps: 100, ttftSloMs: 600, tpotSloMs: 45, kvTransferMode: 'layer_pipelined', prefixOffloadTier: 'rdma_mooncake', prefixHitRate: 0.80 } }
    ];

    container.innerHTML =
      '<div class="lab-card" data-lab-widget="calc-3">' +
        '<div class="lab-header">' +
          '<p class="lab-title"><span class="lab-badge">LAB 3</span><span>Prefill/Decode 与 PD 分离时序仿真器</span></p>' +
          '<div class="lab-presets">' + renderHeaderLink('calc-3', 'a4', inHub) + '</div>' +
        '</div>' +
        renderDisclaimerBar('底层时延由 Roofline 引擎实时推导 · 支持按层流水 KV 传输与 Host DRAM / Mooncake 前缀卸载') +
        '<div class="lab-controls">' +
          '<div class="lab-field" style="grid-column:1 / -1;">' +
            '<div class="lab-field-head"><span>预设场景与高亮架构</span><span class="lab-value" data-out="base-lat"></span></div>' +
            '<div class="lab-presets">' +
              presets.map(function (pr) {
                return '<button type="button" class="lab-btn" data-preset="' + esc(pr.id) + '" style="height:auto;min-height:30px;padding:4px 10px;line-height:1.35;text-align:left;">' + esc(pr.label) + '</button>';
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
                '<option value="h100_sxm">H100</option><option value="h200_sxm">H200</option><option value="gb200_gpu">GB200</option><option value="vera_rubin_gpu">Vera Rubin</option>' +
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
              '<option value="1500">NVLink 6 (1500 GB/s)</option>' +
              '<option value="900">NVLink 5 (900 GB/s)</option>' +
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
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-kvmode">KV 传输模式</label></div>' +
            '<select id="' + uid + '-kvmode" data-control="kvTransferMode">' +
              '<option value="blocking" selected>阻塞传输 Blocking (全层算完再发)</option>' +
              '<option value="layer_pipelined">按层流水 Layer-Pipelined (边算边传)</option>' +
            '</select>' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-offload">前缀缓存卸载层</label></div>' +
            '<select id="' + uid + '-offload" data-control="prefixOffloadTier">' +
              '<option value="none" selected>无分层卸载 (全量 Prefill)</option>' +
              '<option value="host_dram_pcie5">Host DRAM · PCIe 5.0 (50 GB/s)</option>' +
              '<option value="rdma_mooncake">RDMA Mooncake 池 (42.5 GB/s)</option>' +
            '</select>' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-hitrate">前缀命中率 h</label><span class="lab-value" data-out="prefixHitRate">0% · 未启用</span></div>' +
            '<input id="' + uid + '-hitrate" type="range" min="0" max="95" step="5" value="0" data-control="prefixHitRate">' +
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
      root.querySelector('[data-control="kvTransferMode"]').value = state.kvTransferMode;
      root.querySelector('[data-control="prefixOffloadTier"]').value = state.prefixOffloadTier;
      var hitPct = Math.round(state.prefixHitRate * 100);
      var hitSlider = root.querySelector('[data-control="prefixHitRate"]');
      if (hitSlider) {
        hitSlider.value = String(hitPct);
        var offloadOff = state.prefixOffloadTier === 'none';
        hitSlider.disabled = offloadOff;
        var hitField = hitSlider.closest ? hitSlider.closest('.lab-field') : null;
        if (hitField) hitField.classList.toggle('is-inactive', offloadOff);
      }
      root.querySelector('[data-out="promptLen"]').textContent = fmtInt(state.promptLen);
      root.querySelector('[data-out="chunkSize"]').textContent = fmtInt(state.chunkSize);
      root.querySelector('[data-out="arrivalRate"]').textContent = fmtNum(state.arrivalRate, 1) + ' /s';
      root.querySelector('[data-out="prefillReplicas"]').textContent = state.prefillReplicas + 'P : ' + (state.totalReplicas - state.prefillReplicas) + 'D';
      root.querySelector('[data-out="tpotSloMs"]').textContent = state.tpotSloMs + ' ms';
      root.querySelector('[data-out="ttftSloMs"]').textContent = state.ttftSloMs + ' ms';
      root.querySelector('[data-out="prefixHitRate"]').textContent = hitPct + '%' + (state.prefixOffloadTier === 'none' ? ' · 未启用' : ' · 生效中');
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

      var expKv = isFinite(res.baseLatencies.exposedKvTransferMs) ? res.baseLatencies.exposedKvTransferMs : res.baseLatencies.kvTransferMs;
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
        '<text x="16" y="246" font-size="12.5" fill="var(--diag-ink-muted)">■ 绿 Decode  ■ 蓝 Prefill/Chunk  ■ 红 Prefill 阻塞 (ΔITL=' + fmtMs(res.modes.colocated_static.itlStallMs) + ')  ■ 琥珀 KV 暴露 (' + fmtMs(expKv) + ')</text>' +
        '</svg>';
      return wrapSvg(svg, '混部静态批在 Req #2 抵达时会阻塞正在生成中的 Decode；PD 分离结合按层流水 KV 传输与分层前缀卸载可进一步压低 TTFT 并消除 ΔITL 抖动。');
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
      var effTp = isFinite(res.baseLatencies.effectivePrefillMs) ? res.baseLatencies.effectivePrefillMs : res.baseLatencies.prefillMs;
      var expKv = isFinite(res.baseLatencies.exposedKvTransferMs) ? res.baseLatencies.exposedKvTransferMs : res.baseLatencies.kvTransferMs;
      root.querySelector('[data-out="base-lat"]').textContent = 'T_p=' + fmtMs(effTp) + ' · T_d=' + fmtMs(res.baseLatencies.decodeMs);

      var act = res.active;
      var tkvSub = '搬运 ' + fmtNum(res.baseLatencies.kvTransferGB, 2) + ' GB @ ' + state.linkBwGBps + ' GB/s';
      if (state.kvTransferMode === 'layer_pipelined' && res.baseLatencies.kvTransferMs > 1e-6) {
        var savedPct = ((res.baseLatencies.kvTransferMs - expKv) / res.baseLatencies.kvTransferMs) * 100;
        tkvSub = '原始 ' + fmtMs(res.baseLatencies.kvTransferMs) + ' → 流水隐藏 ' + fmtPct(Math.max(0, savedPct), 0);
      }
      if (state.prefixOffloadTier !== 'none' && res.baseLatencies.prefixReloadMs > 0) {
        tkvSub += ' · 重载 ' + fmtMs(res.baseLatencies.prefixReloadMs);
      }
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
          label: state.kvTransferMode === 'layer_pipelined' ? '暴露 KV 传输 T_kv_exp' : 'RDMA/NVLink KV 耗时 T_kv',
          value: fmtMs(expKv),
          sub: tkvSub,
          tone: expKv > effTp ? 'warn' : 'info',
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
      } else if (ctrl === 'gpu' || ctrl === 'kvTransferMode' || ctrl === 'prefixOffloadTier') {
        if (t.value === state[ctrl]) return;
        state[ctrl] = t.value;
        if (ctrl === 'prefixOffloadTier' && state.prefixOffloadTier !== 'none' && state.prefixHitRate === 0) {
          state.prefixHitRate = 0.80;
        }
      } else if (ctrl === 'prefixHitRate') {
        state.prefixHitRate = Number(t.value) / 100;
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
      inspectStep: 60,
      capacityFactor: 1.25,
      zipfSkew: 1.1
    };

    container.innerHTML =
      '<div class="lab-card" data-lab-widget="calc-4">' +
        '<div class="lab-header">' +
          '<p class="lab-title"><span class="lab-badge">LAB 4</span><span>Attention、RoPE/YaRN 与 MoE 路由实验室</span></p>' +
          '<div class="lab-presets">' + renderHeaderLink('calc-4', 'b1', inHub) + '</div>' +
        '</div>' +
        renderDisclaimerBar('4A MLA Prefill 4× 陷阱与 Decode 吸收 · 4B YaRN 频谱 · 4C Aux-Loss-Free 与 Dropless MoE') +
        '<div class="lab-subtabs" role="tablist" aria-label="模型架构实验室子模块" data-role="calc4-tablist" style="display:flex;flex-wrap:wrap;gap:6px;padding:10px 18px;border-bottom:1px solid var(--border);background:var(--surface-2);">' +
          '<button type="button" role="tab" class="lab-btn is-active" id="' + uid + '-t-attn" data-subtab="attention" aria-selected="true" aria-controls="' + uid + '-panel" tabindex="0" style="height:auto;min-height:30px;padding:4px 10px;line-height:1.35;text-align:left;">4A: MHA/GQA/MLA 吸收</button>' +
          '<button type="button" role="tab" class="lab-btn" id="' + uid + '-t-rope" data-subtab="rope" aria-selected="false" aria-controls="' + uid + '-panel" tabindex="-1" style="height:auto;min-height:30px;padding:4px 10px;line-height:1.35;text-align:left;">4B: RoPE / YaRN 频谱</button>' +
          '<button type="button" role="tab" class="lab-btn" id="' + uid + '-t-moe" data-subtab="moe" aria-selected="false" aria-controls="' + uid + '-panel" tabindex="-1" style="height:auto;min-height:30px;padding:4px 10px;line-height:1.35;text-align:left;">4C: Aux-Loss-Free MoE 路由</button>' +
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
        tabs[i].classList.toggle('is-active', isSel);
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
              '<option value="ling33_flash"' + (state.model === 'ling33_flash' ? ' selected' : '') + '>Ant Ling-3.3-flash 560B-A25B (L=72, n_h=64, 7:1 KDA 线性+CSA 稀疏)</option>' +
              '<option value="hy41_flash"' + (state.model === 'hy41_flash' ? ' selected' : '') + '>Tencent Hy4.1-flash 220B-A12B (L=42, n_h=64, Engram 查表+MLA)</option>' +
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
            '<input id="' + uid + '-step" type="range" min="1" max="60" step="1" value="' + state.inspectStep + '" data-control="inspectStep"></div>' +
          '<div class="lab-field"><div class="lab-field-head"><label for="' + uid + '-cf">Token-Choice 容量因子 CF</label><span class="lab-value" data-out="capacityFactor">' + state.capacityFactor.toFixed(2) + '×</span></div>' +
            '<input id="' + uid + '-cf" type="range" min="1.00" max="2.00" step="0.05" value="' + state.capacityFactor + '" data-control="capacityFactor"></div>' +
          '<div class="lab-field"><div class="lab-field-head"><label for="' + uid + '-zipf">热点 Zipf 偏斜度 α_z</label><span class="lab-value" data-out="zipfSkew">' + state.zipfSkew.toFixed(1) + '</span></div>' +
            '<input id="' + uid + '-zipf" type="range" min="0.0" max="2.0" step="0.1" value="' + state.zipfSkew + '" data-control="zipfSkew"></div>';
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
      return wrapSvg(svg, '权重吸收将 W_UK 与 W_UV 离线折叠进 Q 与输出投影，使当前模型 MLA 解码算术强度从 MHA 的 ' + fmtNum(mhaAi, 1) + ' 提升至 ' + fmtNum(mlaAbsAi, 1) + '（BF16）/ ' + fmtNum(flashMlaAi, 1) + '（FlashMLA FP8）FLOPs/B。');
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
          '<text x="' + (lx - 6) + '" y="' + (lgy + 4).toFixed(1) + '" text-anchor="end" font-size="12.5" fill="var(--diag-ink-muted)">' + lyVal.toFixed(1) + '</text>';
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
          '<text x="' + (rx - 6) + '" y="' + (rgy + 4).toFixed(1) + '" text-anchor="end" font-size="12.5" fill="var(--diag-ink-muted)">' + ryVal.toFixed(1) + '</text>';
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
        moeYGrid += '<text x="' + (lx - 6) + '" y="' + (mgy + 4).toFixed(1) + '" text-anchor="end" font-size="12.5" fill="var(--diag-ink-muted)">' + mv.toFixed(1) + '×</text>';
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
        capacityFactor: state.capacityFactor,
        zipfSkew: state.zipfSkew,
        steps: 60
      });

      if (state.subtab === 'attention') {
        var a = res.attention;
        var mlaB = a.byId.mla_absorbed_bf16;
        var fmla = a.byId.flashmla_fp8;
        var preDecompG = isFinite(a.mlaPrefillDecompressedFlops) ? (a.mlaPrefillDecompressedFlops / 1e9) : 0;
        var preAbsorbG = isFinite(a.mlaPrefillAbsorbedFlops) ? (a.mlaPrefillAbsorbedFlops / 1e9) : 0;
        var preRatio = isFinite(a.mlaPrefillFlopRatio) ? a.mlaPrefillFlopRatio : (a.d_c / Math.max(1, a.headDim));
        slotMetrics.innerHTML = renderMetricsStrip([
          { label: 'MLA BF16 单 Token KV', value: fmtInt(mlaB.kvBytesPerToken) + ' B/tok', sub: fmtInt(mlaB.kvBytesPerLayerPerTok) + ' B/层', tone: 'info', attr: 'data-metric="mla-kv"' },
          { label: 'MLA 压缩比 vs MHA', value: fmtNum(mlaB.compressionVsMha, 2) + '×', sub: 'FlashMLA FP8 达 ' + fmtNum(fmla.compressionVsMha, 2) + '×', tone: 'ok', attr: 'data-metric="mla-comp"' },
          { label: 'MLA 矩阵吸收 AI (BF16)', value: fmtNum(mlaB.arithmeticIntensity, 2) + ' FLOPs/B', sub: 'MHA 仅 ' + fmtNum(a.byId.mha.arithmeticIntensity, 2) + ' FLOPs/B', tone: 'ok', attr: 'data-metric="mla-ai"' },
          { label: 'FlashMLA 吸收 AI (FP8)', value: fmtNum(fmla.arithmeticIntensity, 2) + ' FLOPs/B', sub: 'Prefill 误开吸收 FLOP ' + fmtNum(preRatio, 2) + '×', tone: 'info', attr: 'data-metric="fmla-ai"' }
        ]);
        slotViz.innerHTML = buildAttnSvg(a);
        slotTable.innerHTML =
          '<div class="data-table-wrap" style="margin:12px 0 6px;"><table class="data-table">' +
            '<thead><tr><th>解码机制</th><th class="num">KV B/层/tok</th><th class="num">全层总读取 (GB)</th><th class="num">总计算 (GFLOPs)</th><th class="num">算术强度 AI</th></tr></thead>' +
            '<tbody>' + a.rows.map(function (r) {
              return '<tr><td>' + esc(r.label) + '</td><td class="num">' + fmtInt(r.kvBytesPerLayerPerTok) + '</td><td class="num">' + fmtNum(r.hbmReadGBTotal, 3) + '</td><td class="num">' + fmtNum(r.decodeGFlopsTotal, 1) + '</td><td class="num">' + fmtNum(r.arithmeticIntensity, 2) + '</td></tr>';
            }).join('') + '</tbody></table></div>' +
          '<div class="data-table-wrap" style="margin:10px 0 6px;"><table class="data-table">' +
            '<thead><tr><th>MLA 阶段路径对比 (S=' + fmtInt(a.seqLen) + ')</th><th class="num">内积维度</th><th class="num">内容路径 FLOPs (GFLOPs)</th><th class="num">相对开销 / 收益</th><th>工程建议</th></tr></thead>' +
            '<tbody>' +
              '<tr><td>Prefill 解压标准计算 (Decompressed)</td><td class="num">d_h=' + a.headDim + '</td><td class="num">' + fmtNum(preDecompG, 1) + '</td><td class="num">1.00× (基线)</td><td>Prefill 算力受限，必须临时解压 K/V</td></tr>' +
              '<tr><td>Prefill 误开矩阵吸收 (Absorbed 陷阱)</td><td class="num">d_c=' + a.d_c + '</td><td class="num">' + fmtNum(preAbsorbG, 1) + '</td><td class="num" style="color:var(--danger);font-weight:700;">' + fmtNum(preRatio, 2) + '× FLOP 膨胀</td><td>Prefill 阶段不应使用矩阵吸收</td></tr>' +
              '<tr><td>Decode 矩阵吸收 (FlashMLA)</td><td class="num">c^KV=' + a.d_c + '</td><td class="num">' + fmtNum(mlaB.decodeGFlopsTotal, 1) + '</td><td class="num" style="color:var(--ok);font-weight:700;">' + fmtNum(mlaB.compressionVsMha, 2) + '× HBM 压缩</td><td>Decode 带宽受限，吸收收益最大化</td></tr>' +
            '</tbody></table></div>';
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
              '<tr><td>原始 RoPE (基准)</td><td class="num">' + fmtNum(ry.probeAtDelta.orig, 4) + '</td><td class="num">0.0000</td><td>超出 L_orig 后外推精度明显下降</td></tr>' +
              '<tr><td>YaRN NTK-by-parts</td><td class="num">' + fmtNum(ry.probeAtDelta.yarn, 4) + '</td><td class="num">' + fmtNum(Math.abs(ry.probeAtDelta.yarn - ry.probeAtDelta.orig), 4) + '</td><td>高频不插值，保持局部锐度</td></tr>' +
              '<tr><td>朴素位置插值 (PI)</td><td class="num">' + fmtNum(ry.probeAtDelta.pi, 4) + '</td><td class="num">' + fmtNum(Math.abs(ry.probeAtDelta.pi - ry.probeAtDelta.orig), 4) + '</td><td>全部维度压缩导致近距模糊</td></tr>' +
            '</tbody></table></div>';
        slotWarnings.innerHTML = '';
      } else {
        var moe = res.moeRouting;
        var cap = moe.capacity || { capacityFactor: state.capacityFactor, zipfSkew: state.zipfSkew, droppedTokenPct: 0, paddedGemmWastePct: 0 };
        var idx = Math.min(moe.steps - 1, Math.max(0, state.inspectStep - 1));
        var nVal = moe.modes.none.history[idx].maxAvgRatio;
        var aVal = moe.modes.aux_loss.history[idx].maxAvgRatio;
        var fVal = moe.modes.aux_loss_free.history[idx].maxAvgRatio;
        slotMetrics.innerHTML = renderMetricsStrip([
          { label: '初始偏斜 (Step 1)', value: fmtNum(moe.initialMaxAvgRatio, 2) + '×', sub: 'E=' + moe.numExperts + ', top-k=' + moe.topK, tone: 'warn', attr: 'data-metric="moe-init"' },
          { label: '无均衡 (Step ' + (idx + 1) + ')', value: fmtNum(nVal, 2) + '×', sub: '路由坍缩至热点专家', tone: 'danger', attr: 'data-metric="moe-none"' },
          { label: 'Aux-Loss (Step ' + (idx + 1) + ')', value: fmtNum(aVal, 2) + '×', sub: 'LM 梯度干扰=' + fmtNum(moe.modes.aux_loss.lmGradientInterference, 4), tone: 'warn', attr: 'data-metric="moe-aux"' },
          { label: 'Aux-Loss-Free (Step ' + (idx + 1) + ')', value: fmtNum(fVal, 2) + '×', sub: 'Token 丢弃(CF=' + fmtNum(cap.capacityFactor, 2) + '): ' + fmtPct(cap.droppedTokenPct, 1), tone: fVal <= 1.25 ? 'ok' : 'warn', attr: 'data-metric="moe-free"' }
        ]);
        slotViz.innerHTML = buildMoeSvg(moe);
        slotTable.innerHTML =
          '<div class="data-table-wrap" style="margin:12px 0 6px;"><table class="data-table">' +
            '<thead><tr><th>MoE 路由与执行内核对比</th><th class="num">Token 丢弃率</th><th class="num">Padding 算力浪费</th><th>工程影响</th></tr></thead>' +
            '<tbody>' +
              '<tr><td>Token-Choice (CF=' + fmtNum(cap.capacityFactor, 2) + ', Zipf α_z=' + fmtNum(cap.zipfSkew, 1) + ')</td><td class="num" style="color:' + (cap.droppedTokenPct > 5 ? 'var(--danger)' : 'var(--text)') + ';font-weight:700;">' + fmtPct(cap.droppedTokenPct, 2) + '</td><td class="num">' + fmtPct(cap.paddedGemmWastePct, 1) + '</td><td>静态容量桶受热点偏斜影响严重</td></tr>' +
              '<tr><td>Dropless MegaBlocks (Grouped GEMM)</td><td class="num" style="color:var(--ok);font-weight:700;">0.00%</td><td class="num" style="color:var(--ok);font-weight:700;">0.0%</td><td>变长块稀疏内核，零丢弃且无填充浪费</td></tr>' +
              '<tr><td>Aux-Loss-Free 动态偏置 (DeepSeek-V3)</td><td class="num">Step ' + (idx + 1) + ': ' + fmtNum(fVal, 2) + '×</td><td class="num">干扰 0.0000</td><td>无辅助损失平滑收敛至均衡负载</td></tr>' +
            '</tbody></table></div>';
        var moeWarns = [];
        if (state.gamma >= 0.015) {
          moeWarns.push({ code: 'gamma_overshoot', severity: 'warn', message: '步长 γ=' + state.gamma.toFixed(3) + ' 过大触发 Bang-Bang 过冲振荡，DeepSeek-V3 论文推荐小步长 γ ≈ 0.001–0.003。' });
        }
        if (cap.droppedTokenPct > 5.0) {
          moeWarns.push({ code: 'moe_capacity_drop', severity: 'warn', message: 'Token-Choice 容量截断告警：在 CF=' + fmtNum(cap.capacityFactor, 2) + ' 与 Zipf α_z=' + fmtNum(cap.zipfSkew, 1) + ' 下有 ' + fmtPct(cap.droppedTokenPct, 1) + ' Token 被热点专家丢弃，同时空桶造成 ' + fmtPct(cap.paddedGemmWastePct, 1) + ' 填充浪费；生产训练推荐 Dropless MegaBlocks Grouped GEMM。' });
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
        else if (ctrl === 'capacityFactor') outEl.textContent = state.capacityFactor.toFixed(2) + '×';
        else if (ctrl === 'zipfSkew') outEl.textContent = state.zipfSkew.toFixed(1);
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
      o4SpikeRatio: 1.80,
      klLogRatio: 0.50,
      rolloutLogpDrift: 0.15,
      tisCap: 2.0
    };

    var gdpoState = {
      scenario: 'mixed_gate',
      w0: 1.0,
      w1: 0.60,
      w2: 0.65,
      marginRatio: 0.45
    };

    container.innerHTML =
      '<div class="lab-card" data-lab-widget="calc-5">' +
        '<div class="lab-header">' +
          '<p class="lab-title"><span class="lab-badge">LAB 5</span><span>推理 RL（RLOO/GRPO/Dr.GRPO/DAPO/GSPO/CISPO）动力学实验室</span></p>' +
          '<div class="lab-presets">' + renderHeaderLink('calc-5', 'b4', inHub) + '</div>' +
        '</div>' +
        renderDisclaimerBar('总体标准差 ddof=0 · RLOO / GRPO / Dr.GRPO / DAPO / GSPO / CISPO · Multi-Reward Conditional GDPO') +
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
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-kl">Schulman KL 对数比 log(π_ref/π_θ)</label><span class="lab-value" data-out="klLogRatio">+0.50</span></div>' +
            '<input id="' + uid + '-kl" type="range" min="-2.00" max="2.00" step="0.05" value="0.50" data-control="klLogRatio">' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-drift">TIS 训推漂移 log(π_train/π_rollout)</label><span class="lab-value" data-out="rolloutLogpDrift">+0.15</span></div>' +
            '<input id="' + uid + '-drift" type="range" min="-1.00" max="1.50" step="0.05" value="0.15" data-control="rolloutLogpDrift">' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-tiscap">TIS 截断上限 C_tis</label><span class="lab-value" data-out="tisCap">2.0</span></div>' +
            '<input id="' + uid + '-tiscap" type="range" min="1.0" max="8.0" step="0.5" value="2.0" data-control="tisCap">' +
          '</div>' +
        '</div>' +
        '<div data-slot="metrics"></div>' +
        '<div class="lab-viz" data-slot="viz"></div>' +
        '<div style="padding:0 18px 14px;background:var(--surface);" data-slot="table"></div>' +
        '<div class="lab-warnings" data-slot="warnings"></div>' +
        '<details class="lab-gdpo-panel" data-role="gdpo-section" open>' +
          '<summary class="lab-gdpo-summary">' +
            '<span class="lab-badge">GDPO</span>' +
            '<span>多奖励编码 RL 对照：Naive Additive GRPO vs Conditional GDPO（L0 硬门禁 + 过测子集 P_q 解耦归一化）</span>' +
          '</summary>' +
          '<div class="lab-gdpo-body">' +
            '<div class="lab-gdpo-controls">' +
              '<div class="lab-field" style="grid-column:1 / -1;">' +
                '<div class="lab-field-head"><span>多奖励编码场景（G=6 · L0 测试门禁 + L1 Diff/Lint + L2 Rubric GenRM）</span><span class="lab-value" data-gdpo-out="group-meta"></span></div>' +
                '<div class="lab-presets" data-role="gdpo-scenarios">' +
                  '<button type="button" class="lab-btn is-active" data-gdpo-scenario="mixed_gate" aria-pressed="true" style="height:auto;min-height:30px;padding:4px 10px;line-height:1.35;text-align:left;">混合门禁 (3过3挂 · 反转陷阱)</button>' +
                  '<button type="button" class="lab-btn" data-gdpo-scenario="all_pass_quality" aria-pressed="false" style="height:auto;min-height:30px;padding:4px 10px;line-height:1.35;text-align:left;">全过精排 (6/6 过 L0 · 质量分化)</button>' +
                  '<button type="button" class="lab-btn" data-gdpo-scenario="hack_attempt" aria-pressed="false" style="height:auto;min-height:30px;padding:4px 10px;line-height:1.35;text-align:left;">投机绕过 (#noqa 删断言 L0=-1)</button>' +
                '</div>' +
              '</div>' +
              '<div class="lab-field">' +
                '<div class="lab-field-head"><label for="' + uid + '-gdpo-w1">L1 静态/冗余权重 w_1</label><span class="lab-value" data-gdpo-out="w1">0.60</span></div>' +
                '<input id="' + uid + '-gdpo-w1" type="range" min="0.00" max="1.50" step="0.05" value="0.60" data-gdpo-control="w1">' +
              '</div>' +
              '<div class="lab-field">' +
                '<div class="lab-field-head"><label for="' + uid + '-gdpo-w2">L2 Rubric 权重 w_2</label><span class="lab-value" data-gdpo-out="w2">0.65</span></div>' +
                '<input id="' + uid + '-gdpo-w2" type="range" min="0.00" max="1.50" step="0.05" value="0.65" data-gdpo-control="w2">' +
              '</div>' +
              '<div class="lab-field">' +
                '<div class="lab-field-head"><label for="' + uid + '-gdpo-margin">单调保护上限比例 α</label><span class="lab-value" data-gdpo-out="marginRatio">0.45</span></div>' +
                '<input id="' + uid + '-gdpo-margin" type="range" min="0.10" max="0.90" step="0.05" value="0.45" data-gdpo-control="marginRatio">' +
              '</div>' +
            '</div>' +
            '<div class="lab-gdpo-verdicts" data-slot="gdpo-verdicts"></div>' +
            '<div class="lab-gdpo-table-box" data-slot="gdpo-table"></div>' +
          '</div>' +
        '</details>' +
      '</div>';

    var root = container.querySelector('.lab-card');
    var slotEditors = root.querySelector('[data-slot="rollout-editors"]');
    var slotMetrics = root.querySelector('[data-slot="metrics"]');
    var slotViz = root.querySelector('[data-slot="viz"]');
    var slotTable = root.querySelector('[data-slot="table"]');
    var slotWarnings = root.querySelector('[data-slot="warnings"]');
    var slotGdpoVerdicts = root.querySelector('[data-slot="gdpo-verdicts"]');
    var slotGdpoTable = root.querySelector('[data-slot="gdpo-table"]');

    function renderRolloutEditors() {
      var html = '';
      for (var i = 0; i < state.rollouts.length; i++) {
        var r = state.rollouts[i];
        html += '<div style="display:flex;align-items:center;gap:6px;padding:6px 8px;border:1px solid var(--border);border-radius:var(--radius-sm);background:var(--surface-2);">' +
          '<span style="font-family:var(--font-mono);font-size:12px;font-weight:700;color:var(--text-2);">' + esc(r.id) + '</span>' +
          '<button type="button" class="lab-btn" data-toggle-reward="' + i + '" aria-pressed="' + (r.reward > 0.5 ? 'true' : 'false') + '" style="height:26px;padding:0 8px;font-size:12px;">r=' + r.reward + '</button>' +
          '<label for="' + uid + '-len-' + i + '" class="sr-only">' + esc(r.id) + ' 长度</label>' +
          '<input id="' + uid + '-len-' + i + '" type="number" min="10" max="10000" step="1" value="' + r.length + '" data-rollout-len="' + i + '" style="height:26px;width:74px;padding:0 6px;font-size:12px;">' +
          '</div>';
      }
      slotEditors.innerHTML = html;
    }

    function buildRlSvg(res) {
      var W = 680;
      var H = 346;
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

      /* Bottom strip: Schulman KL (k1 / k2 / k3) over delta in [-2, +2] */
      var kx = 48, kw = 608, ky = 264, kh = 54;
      var klMinY = -2.2, klMaxY = 4.6;
      function kxOf(delta) { return kx + ((delta + 2) / 4) * kw; }
      function kyOf(v) {
        var c = Math.max(klMinY, Math.min(klMaxY, v));
        return ky + kh - ((c - klMinY) / (klMaxY - klMinY)) * kh;
      }
      var k1Pts = [], k2Pts = [], k3Pts = [];
      for (var ki = 0; ki <= 40; ki++) {
        var dd = -2 + (4 * ki) / 40;
        k1Pts.push(kxOf(dd).toFixed(1) + ',' + kyOf(-dd).toFixed(1));
        k2Pts.push(kxOf(dd).toFixed(1) + ',' + kyOf(0.5 * dd * dd).toFixed(1));
        k3Pts.push(kxOf(dd).toFixed(1) + ',' + kyOf(Math.exp(dd) - 1 - dd).toFixed(1));
      }
      var curD = Math.max(-2, Math.min(2, state.klLogRatio));
      var curKx = kxOf(curD);
      var kZeroY = kyOf(0);
      var klObj = res.klEstimators || { k1: -curD, k2: 0.5 * curD * curD, k3: Math.exp(curD) - 1 - curD };

      var svg = '<svg class="tech-diagram" viewBox="0 0 ' + W + ' ' + H + '" style="min-width:620px;" role="img" aria-label="GRPO 与 Dr.GRPO 单 Token 梯度权重、GSPO 序列级比率稳定性与 Schulman KL 曲线图">' +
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

        /* Bottom Schulman KL strip */
        '<text x="18" y="257" font-size="12.5" font-weight="700" fill="var(--diag-ink)">Schulman KL 估计器 (δ ∈ [-2, +2])：当前 δ=' + fmtSigned(curD, 2) + ' → k1=' + fmtSigned(klObj.k1, 3) + ' · k2=' + fmtNum(klObj.k2, 3) + ' · k3=' + fmtNum(klObj.k3, 3) + '</text>' +
        '<rect x="' + kx + '" y="' + ky + '" width="' + kw + '" height="' + kh + '" fill="var(--diag-slate)" opacity="0.28" stroke="var(--border)"/>' +
        '<line x1="' + kx + '" y1="' + kZeroY.toFixed(1) + '" x2="' + (kx + kw) + '" y2="' + kZeroY.toFixed(1) + '" stroke="var(--diag-line)" stroke-dasharray="3,3"/>' +
        '<polyline fill="none" stroke="var(--danger)" stroke-width="1.6" stroke-dasharray="4,3" points="' + k1Pts.join(' ') + '"/>' +
        '<polyline fill="none" stroke="var(--diag-amber-stroke)" stroke-width="1.8" points="' + k2Pts.join(' ') + '"/>' +
        '<polyline fill="none" stroke="var(--diag-green-stroke)" stroke-width="2.4" points="' + k3Pts.join(' ') + '"/>' +
        '<line x1="' + curKx.toFixed(1) + '" y1="' + ky + '" x2="' + curKx.toFixed(1) + '" y2="' + (ky + kh) + '" stroke="var(--accent)" stroke-width="1.4" stroke-dasharray="3,2"/>' +
        '<circle cx="' + curKx.toFixed(1) + '" cy="' + kyOf(klObj.k3).toFixed(1) + '" r="4" fill="var(--diag-green-stroke)"/>' +
        '<text x="' + (kx - 6) + '" y="' + (kZeroY + 4).toFixed(1) + '" text-anchor="end" font-size="12.5" fill="var(--diag-ink-muted)">0</text>' +
        '<text x="18" y="' + (H - 8) + '" font-size="12.5" fill="var(--diag-ink-muted)">┄ 红 k1=-δ（可为负）  — 琥珀 k2=0.5δ²（有偏）  — 绿 k3=e^δ-1-δ（无偏非负）</text>' +
        '</svg>';
      var rlCaption = res.groupStats.isDegenerate
        ? '当前为退化组（全对或全错，σ_r = 0），组内优势已安全置为 0 且 DAPO 自动 SKIP 过滤；GSPO 序列几何平均 s_4(θ) = ' + fmtNum(o4.gspo.seqRatio, 5) + '。'
        : 'GRPO 在错误样本上除以各自长度 |o_i|，当前短错答承受 ' + fmtNum(res.summary.grpoWrongLengthBiasRatio, 1) + '× 于长错答的惩罚；CISPO 保留裁剪外梯度，Schulman k3 恒满足无偏非负。';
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
      root.querySelector('[data-control="klLogRatio"]').value = String(state.klLogRatio);
      root.querySelector('[data-control="rolloutLogpDrift"]').value = String(state.rolloutLogpDrift);
      root.querySelector('[data-control="tisCap"]').value = String(state.tisCap);
      root.querySelector('[data-out="maxGenLen"]').textContent = String(state.maxGenLen);
      root.querySelector('[data-out="epsHighDapo"]').textContent = state.epsHighDapo.toFixed(2);
      root.querySelector('[data-out="o4Outliers"]').textContent = String(effectiveO4Outliers);
      root.querySelector('[data-out="o4SpikeRatio"]').textContent = state.o4SpikeRatio.toFixed(2);
      root.querySelector('[data-out="klLogRatio"]').textContent = fmtSigned(state.klLogRatio, 2);
      root.querySelector('[data-out="rolloutLogpDrift"]').textContent = fmtSigned(state.rolloutLogpDrift, 2);
      root.querySelector('[data-out="tisCap"]').textContent = state.tisCap.toFixed(1);

      var res = CE.calcReasoningRL({
        rollouts: state.rollouts,
        maxGenLen: state.maxGenLen,
        epsHighDapo: state.epsHighDapo,
        cispoRatio: state.o4SpikeRatio,
        logPiRefOverPiTheta: state.klLogRatio,
        rolloutLogpDrift: state.rolloutLogpDrift,
        tisCap: state.tisCap
      });
      var o4 = res.rollouts[res.rollouts.length - 1];
      root.querySelector('[data-out="group-tag"]').textContent = res.groupStats.isDegenerate ? '退化组 (σ_r = 0)' : ('正确 ' + res.groupStats.correctCount + '/' + res.groupStats.groupSize + ' · Σ|o|=' + res.groupStats.totalTokens);

      var kl = res.klEstimators || { k1: 0, k2: 0, k3: 0 };
      var cispo = res.cispo || { effectiveGradMult: 0, grpoGradMult: 0 };
      var tis = res.tis || { wTis: 1.0, tisCap: state.tisCap };

      slotMetrics.innerHTML = renderMetricsStrip([
        {
          label: '组均值 μ_r / 总体标准差 σ_r',
          value: fmtNum(res.groupStats.meanReward, 2) + ' / ' + fmtNum(res.groupStats.stdReward, 4),
          sub: res.groupStats.isDegenerate ? '全同组 -> 优势安全置为 0' : 'ddof=0 总体标准差',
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
      ]) + renderMetricsStrip([
        {
          label: 'Schulman KL k1 / k2',
          value: fmtSigned(kl.k1, 4) + ' / ' + fmtNum(kl.k2, 4),
          sub: 'δ = log(π_ref/π_θ) = ' + fmtSigned(state.klLogRatio, 2),
          tone: kl.k1 < 0 ? 'warn' : 'info',
          attr: 'data-metric="kl-k1k2"'
        },
        {
          label: 'Schulman k3 (无偏非负)',
          value: fmtNum(kl.k3, 4),
          sub: '(e^δ - 1) - δ ≥ 0',
          tone: 'ok',
          attr: 'data-metric="kl-k3"'
        },
        {
          label: 'CISPO 离群梯度保留',
          value: fmtSigned(cispo.effectiveGradMult, 4),
          sub: 'vs GRPO 裁剪 = ' + fmtSigned(cispo.grpoGradMult, 2),
          tone: 'ok',
          attr: 'data-metric="cispo-grad"'
        },
        {
          label: 'TIS 训推校正权重 w_tis',
          value: fmtNum(tis.wTis, 4),
          sub: 'min(exp(' + fmtSigned(state.rolloutLogpDrift, 2) + '), ' + fmtNum(state.tisCap, 1) + ')',
          tone: tis.wasCapped ? 'warn' : 'info',
          attr: 'data-metric="tis-weight"'
        }
      ]);

      slotViz.innerHTML = buildRlSvg(res);

      var rowsHtml = res.rollouts.map(function (ro) {
        var rlooA = ro.rloo ? ro.rloo.advantage : 0;
        var cispoG = ro.cispo ? ro.cispo.effectiveGradMult : 0;
        return '<tr>' +
          '<td><strong>' + esc(ro.id) + '</strong> (r=' + ro.reward + ', |o|=' + ro.length + ')</td>' +
          '<td class="num">' + fmtSigned(rlooA, 4) + '</td>' +
          '<td class="num">' + fmtSigned(ro.grpo.advantage, 4) + '</td>' +
          '<td class="num">' + fmtSigned(ro.grpo.perTokenWeight, 6) + '</td>' +
          '<td class="num">' + fmtSigned(ro.drGrpo.advantage, 2) + ' / ' + fmtSigned(ro.drGrpo.perTokenWeight, 6) + '</td>' +
          '<td class="num">' + (ro.dapo.skipped ? 'SKIP' : fmtSigned(ro.dapo.groupTokenWeight, 6)) + '</td>' +
          '<td class="num">' + fmtNum(ro.gspo.seqRatio, 5) + '</td>' +
          '<td class="num">' + fmtSigned(cispoG, 4) + '</td>' +
          '</tr>';
      }).join('');

      var scNoteHtml = res.scoreCenteringNote
        ? ('<p class="table-note" data-role="score-centering-note">' + esc(res.scoreCenteringNote) + '</p>')
        : '';
      slotTable.innerHTML =
        '<div class="data-table-wrap" style="margin:12px 0 6px;">' +
          '<table class="data-table">' +
            '<thead><tr><th>Rollout</th><th class="num">RLOO A_i</th><th class="num">GRPO A_i</th><th class="num">GRPO A_i/|o_i|</th><th class="num">Dr.GRPO A_i/(A_i/C)</th><th class="num">DAPO 组权重</th><th class="num">GSPO s_i(θ)</th><th class="num">CISPO 梯度乘子</th></tr></thead>' +
            '<tbody>' + rowsHtml + '</tbody>' +
          '</table>' +
        '</div>' +
        scNoteHtml;

      slotWarnings.innerHTML = renderWarnings(res.warnings);
    }

    function updateGdpo() {
      if (typeof CE.calcMultiRewardGDPO !== 'function' || !slotGdpoVerdicts || !slotGdpoTable) return;
      var w1Out = root.querySelector('[data-gdpo-out="w1"]');
      var w2Out = root.querySelector('[data-gdpo-out="w2"]');
      var mOut = root.querySelector('[data-gdpo-out="marginRatio"]');
      if (w1Out) w1Out.textContent = gdpoState.w1.toFixed(2);
      if (w2Out) w2Out.textContent = gdpoState.w2.toFixed(2);
      if (mOut) mOut.textContent = gdpoState.marginRatio.toFixed(2);

      var scenBtns = root.querySelectorAll('[data-gdpo-scenario]');
      for (var bi = 0; bi < scenBtns.length; bi++) {
        var isSel = scenBtns[bi].getAttribute('data-gdpo-scenario') === gdpoState.scenario;
        scenBtns[bi].classList.toggle('is-active', isSel);
        scenBtns[bi].setAttribute('aria-pressed', isSel ? 'true' : 'false');
      }

      var gRes = CE.calcMultiRewardGDPO({
        scenario: gdpoState.scenario,
        w0: gdpoState.w0,
        w1: gdpoState.w1,
        w2: gdpoState.w2,
        marginRatio: gdpoState.marginRatio
      });

      var metaOut = root.querySelector('[data-gdpo-out="group-meta"]');
      if (metaOut) {
        metaOut.textContent = 'L0 通过 ' + gRes.groupStats.passCount + '/' + gRes.groupStats.groupSize +
          (gRes.groupStats.hackCount > 0 ? (' · 投机 ' + gRes.groupStats.hackCount) : '') +
          ' · w0=' + gdpoState.w0.toFixed(1);
      }

      var isMixed = gRes.groupStats.passCount > 0 && gRes.groupStats.failCount > 0;
      var naiveTone = gRes.naiveGrpo.monotonicityInverted ? 'danger' : 'warn';
      var naiveSub = isMixed
        ? ('min(A_pass) − max(A_fail) = ' + fmtSigned(gRes.naiveGrpo.passFailMargin, 3) +
          (gRes.naiveGrpo.inversionPairs > 0 ? (' · 反转对 ' + gRes.naiveGrpo.inversionPairs) : '') +
          (gRes.naiveGrpo.hackBeatsFail ? ' · 作弊反超诚实失败' : ''))
        : (gRes.groupStats.allPassL0
          ? 'σ(r0) = 0 · 单一加权 z-score 易受高方差维度主导'
          : '全挂组仍混入 L1/L2 风格梯度');

      var gdpoSub = isMixed
        ? ('min(A_pass) − max(A_fail) = ' + fmtSigned(gRes.conditionalGdpo.passFailMargin, 3) + ' > 0' +
          (gRes.conditionalGdpo.wasSafeguardCapped ? (' · 保护缩放 s=' + fmtNum(gRes.conditionalGdpo.auxScaleFactor, 2)) : ' · 未触顶'))
        : (gRes.groupStats.allPassL0
          ? '过测子集 P_q 解耦归一化激活 · 零均值单位方差精排'
          : 'L0 硬门禁屏蔽全部 L1/L2 · 仅保留反作弊惩罚');

      slotGdpoVerdicts.innerHTML =
        '<div class="lab-gdpo-verdict-card is-' + naiveTone + '" data-gdpo-verdict="naive">' +
          '<div class="lab-gdpo-verdict-head">' +
            '<strong>Naive Additive GRPO</strong>' +
            '<span class="lab-gdpo-badge is-' + naiveTone + '">' + esc(gRes.verdict.naiveBadge) + '</span>' +
          '</div>' +
          '<div class="lab-gdpo-verdict-meta">' + esc(naiveSub) + '</div>' +
        '</div>' +
        '<div class="lab-gdpo-verdict-card is-ok" data-gdpo-verdict="gdpo">' +
          '<div class="lab-gdpo-verdict-head">' +
            '<strong>Conditional GDPO + L0 Gate</strong>' +
            '<span class="lab-gdpo-badge is-ok">' + esc(gRes.verdict.gdpoBadge) + '</span>' +
          '</div>' +
          '<div class="lab-gdpo-verdict-meta">' + esc(gdpoSub) + '</div>' +
        '</div>';

      var minNaivePass = gRes.naiveGrpo.minPassAdvantage;
      var minNaiveHonestFail = Infinity;
      for (var hi = 0; hi < gRes.rollouts.length; hi++) {
        if (!gRes.rollouts[hi].passedL0 && !gRes.rollouts[hi].isHack) {
          if (gRes.rollouts[hi].naiveAdvantage < minNaiveHonestFail) {
            minNaiveHonestFail = gRes.rollouts[hi].naiveAdvantage;
          }
        }
      }

      var gdpoRowsHtml = gRes.rollouts.map(function (ro) {
        var gateTag = ro.passedL0 ? 'PASS' : (ro.isHack ? 'HACK' : 'FAIL');
        var gateTone = ro.passedL0 ? 'var(--ok)' : (ro.isHack ? 'var(--danger)' : 'var(--warn)');
        var isNaiveFailInversion = isMixed && !ro.passedL0 && ro.naiveAdvantage >= (minNaivePass - 1e-12);
        var isNaiveHackInversion = ro.isHack && isFinite(minNaiveHonestFail) && ro.naiveAdvantage >= (minNaiveHonestFail - 1e-12);
        var rowInv = isNaiveFailInversion || isNaiveHackInversion;
        var rowCls = rowInv ? ' class="lab-gdpo-row-inv"' : (ro.isHack ? ' class="lab-gdpo-row-hack"' : '');
        var naiveCellStyle = rowInv ? ' style="color:var(--danger);font-weight:700;"' : '';
        var auxCell = ro.passedL0
          ? fmtSigned(ro.gdpoAuxCapped, 3)
          : '<span style="color:var(--text-3);">0 (门禁)</span>';

        return '<tr' + rowCls + '>' +
          '<td><strong>' + esc(ro.id) + '</strong> <span style="font-family:var(--font-mono);font-size:11px;font-weight:700;color:' + gateTone + ';">[' + gateTag + ']</span> ' + esc(ro.label) + '</td>' +
          '<td class="num">' + fmtNum(ro.r0, 1) + '/' + fmtNum(ro.r1, 2) + '/' + fmtNum(ro.r2, 2) + '</td>' +
          '<td class="num">' + fmtNum(ro.naiveComposite, 3) + '</td>' +
          '<td class="num"' + naiveCellStyle + '>' + fmtSigned(ro.naiveAdvantage, 3) + ' (#' + ro.naiveRank + ')' + (rowInv ? ' ⚠' : '') + '</td>' +
          '<td class="num">' + fmtSigned(ro.gdpoL0Advantage, 3) + '</td>' +
          '<td class="num">' + auxCell + '</td>' +
          '<td class="num" style="font-weight:650;">' + fmtSigned(ro.gdpoAdvantage, 3) + ' (#' + ro.gdpoRank + ')</td>' +
          '</tr>';
      }).join('');

      slotGdpoTable.innerHTML =
        '<div class="data-table-wrap" style="margin:8px 0 6px;">' +
          '<table class="data-table">' +
            '<thead><tr><th>Rollout (L0 门禁)</th><th class="num">L0/L1/L2</th><th class="num">Naive R</th><th class="num">Naive A_i</th><th class="num">L0 A⁰</th><th class="num">Aux (P_q)</th><th class="num">GDPO A_i</th></tr></thead>' +
            '<tbody>' + gdpoRowsHtml + '</tbody>' +
          '</table>' +
        '</div>' +
        '<p class="table-note">' + esc(gRes.verdict.summary) + '</p>';
    }

    function onClick(ev) {
      var t = ev.target;
      if (!t) return;
      if (t.hasAttribute('data-gdpo-scenario')) {
        gdpoState.scenario = t.getAttribute('data-gdpo-scenario');
        updateGdpo();
        return;
      }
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
      if (t.hasAttribute('data-gdpo-control')) {
        if (ev.type === 'focusout') return;
        var gCtrl = t.getAttribute('data-gdpo-control');
        var gNum = Number(t.value);
        if (gCtrl && isFinite(gNum)) {
          gdpoState[gCtrl] = gNum;
          updateGdpo();
        }
        return;
      }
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
    updateGdpo();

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
      cacheModel: 'generic',
      compactionMode: 'none',
      subAgents: 3
    };

    container.innerHTML =
      '<div class="lab-card" data-lab-widget="calc-6">' +
        '<div class="lab-header">' +
          '<p class="lab-title"><span class="lab-badge">LAB 6</span><span>Agent 上下文窗口、KV 命中率与成本仿真器</span></p>' +
          '<div class="lab-presets">' + renderHeaderLink('calc-6', 'c2', inHub) + '</div>' +
        '</div>' +
        renderDisclaimerBar('Manus KV-Cache 前缀法则 · Anthropic/Gemini 4/OpenAI GPT-6.x (272K 2×阶梯) · LazySweep vs CliffCompaction vs 滑窗') +
        '<div class="lab-controls">' +
          '<div class="lab-field" style="grid-column:1 / -1;">' +
            '<div class="lab-field-head"><span>上下文工程开关（一键对比前缀失效、渐进披露与分层压缩）</span><span class="lab-value" data-out="rot-badge"></span></div>' +
            '<div class="lab-presets">' +
              '<button type="button" class="lab-btn" data-toggle="cacheStable" data-control="cacheStable" aria-pressed="true" style="height:auto;min-height:30px;padding:4px 10px;line-height:1.35;text-align:left;">Append-Only 稳定前缀</button>' +
              '<button type="button" class="lab-btn" data-action="breakPrefix" aria-pressed="false" style="height:auto;min-height:30px;padding:4px 10px;line-height:1.35;text-align:left;">注入时间戳/重排破坏前缀</button>' +
              '<button type="button" class="lab-btn" data-toggle="progressiveDisclosure" data-control="progressiveDisclosure" aria-pressed="false" style="height:auto;min-height:30px;padding:4px 10px;line-height:1.35;text-align:left;">渐进式披露 (-80% 工具 Schema)</button>' +
              '<button type="button" class="lab-btn" data-toggle="compactionEnabled" data-control="compactionEnabled" aria-pressed="false" style="height:auto;min-height:30px;padding:4px 10px;line-height:1.35;text-align:left;">分层 Compaction (@65% 窗口)</button>' +
              '<button type="button" class="lab-btn" data-action="long60" style="height:auto;min-height:30px;padding:4px 10px;line-height:1.35;text-align:left;">60 轮长程压测</button>' +
              '<button type="button" class="lab-btn" data-action="anthropic1h" style="height:auto;min-height:30px;padding:4px 10px;line-height:1.35;text-align:left;">Anthropic 1h (2× 写附加费)</button>' +
              '<button type="button" class="lab-btn" data-action="gemini4Preset" style="height:auto;min-height:30px;padding:4px 10px;line-height:1.35;text-align:left;">Gemini 4 (1.25×写 / 0.05×读)</button>' +
              '<button type="button" class="lab-btn" data-action="lazysweep60" style="height:auto;min-height:30px;padding:4px 10px;line-height:1.35;text-align:left;">60 轮 LazySweep 保前缀</button>' +
              '<button type="button" class="lab-btn" data-action="sliding60" style="height:auto;min-height:30px;padding:4px 10px;line-height:1.35;text-align:left;">60 轮 Sliding 毁缓存对照</button>' +
              '<button type="button" class="lab-btn" data-action="reset20" style="height:auto;min-height:30px;padding:4px 10px;line-height:1.35;text-align:left;">恢复 20 轮基准</button>' +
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
              '<input id="' + uid + '-pin" type="number" min="0.01" max="1000" step="any" value="3.0" data-control="priceIn" aria-label="未命中输入单价">' +
              '<label for="' + uid + '-pcache" class="sr-only">缓存命中单价</label>' +
              '<input id="' + uid + '-pcache" type="number" min="0" max="1000" step="any" value="0.3" data-control="priceCache" aria-label="缓存命中单价">' +
            '</div>' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-mut">前缀破坏周期</label><span class="lab-value" data-out="mutateEvery">每 1 轮</span></div>' +
            '<input id="' + uid + '-mut" type="range" min="1" max="10" step="1" value="1" data-control="mutateEvery">' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-cmodel">Prompt Cache 计费模型</label></div>' +
            '<select id="' + uid + '-cmodel" data-control="cacheModel">' +
              '<option value="generic" selected>通用基准 (1.0× 写 / 0.1× 读)</option>' +
              '<option value="anthropic_5m">Anthropic 5m TTL (1.25× 写 · 1 次读回本)</option>' +
              '<option value="anthropic_1h">Anthropic 1h TTL (2.0× 写 · 2 次读回本)</option>' +
              '<option value="openai_auto">OpenAI Auto (1024 起步 · 128 量化)</option>' +
              '<option value="gemini4">Gemini 4 (1.25× 写 / 0.05× 读 · 2026-12)</option>' +
              '<option value="openai_gpt6">OpenAI GPT-6.x (1.25× 写 / 0.10× 读 + 272K 2×阶梯)</option>' +
            '</select>' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-cmode">上下文压缩策略</label></div>' +
            '<select id="' + uid + '-cmode" data-control="compactionMode">' +
              '<option value="none" selected>无压缩 (Append-Only)</option>' +
              '<option value="cliff">CliffCompaction (触阈单段压缩 · 护缓存)</option>' +
              '<option value="lazysweep">LazySweep（延迟清扫保前缀 · 2612.28038）</option>' +
              '<option value="sliding">滑动窗口 Sliding (每轮裁剪 · 破坏缓存)</option>' +
              '<option value="tool_clearing">Tool-Result Clearing (清理旧工具输出)</option>' +
            '</select>' +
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
        renderGuideBox([
          '点击「注入时间戳/重排破坏前缀」，观察 20 轮 Agent 交互的 KV 命中率从 92.1% 降至 0%，以及输入账单升至 5.83× 的额外开销。',
          '对比点击「60 轮 Sliding 毁缓存对照」与「60 轮 LazySweep 保前缀」，观察延迟清扫如何避免高频修改前缀导致缓存失效。',
          '切换 Prompt Cache 计费模型至「Gemini 4 (1.25×写 / 0.05×读)」与「Anthropic 1h (2×写)」，观察不同读折扣与写附加费的回本轮次差异。'
        ]) +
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
      root.querySelector('[data-control="cacheModel"]').value = state.cacheModel;
      root.querySelector('[data-control="compactionMode"]').value = state.compactionMode;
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
      var writeMult = res.cacheEconomics ? res.cacheEconomics.writeMultiplier : 1.0;
      var svg = '<svg class="tech-diagram" viewBox="0 0 ' + W + ' ' + H + '" style="min-width:620px;" role="img" aria-label="Agent 多轮交互逐轮 KV 缓存命中与未命中堆叠柱状图">' +
        '<rect x="0" y="0" width="' + W + '" height="' + H + '" fill="var(--diag-bg)"/>' +
        '<text x="' + padL + '" y="22" font-size="13" font-weight="700" fill="var(--diag-ink)">逐轮上下文构成（Turn 1 → ' + turns.length + '，峰值 ' + fmtInt(res.active.peakContextTokens) + ' tok · 写 ' + fmtNum(writeMult, 2) + '×）</text>' +
        '<line x1="' + padL + '" y1="' + (padT + plotH) + '" x2="' + (padL + plotW) + '" y2="' + (padT + plotH) + '" stroke="var(--diag-line)" stroke-width="1.2"/>' +
        '<line x1="' + padL + '" y1="' + padT + '" x2="' + padL + '" y2="' + (padT + plotH) + '" stroke="var(--diag-line)" stroke-width="1.2"/>' +
        bars +
        '<line x1="' + padL + '" y1="' + rotY.toFixed(1) + '" x2="' + (padL + plotW) + '" y2="' + rotY.toFixed(1) + '" stroke="var(--diag-amber-stroke)" stroke-width="1.5" stroke-dasharray="5,4"/>' +
        '<text x="' + (padL + plotW - 4) + '" y="' + (rotY - 5).toFixed(1) + '" text-anchor="end" font-size="12.5" font-weight="600" fill="var(--warn)">Context Rot / Compaction 阈值 (' + fmtInt(rotThresh) + ')</text>' +
        '<text x="' + (padL - 6) + '" y="' + (padT + 6) + '" text-anchor="end" font-size="12.5" fill="var(--diag-ink-muted)">' + Math.round(maxY / 1000) + 'K</text>' +
        '<text x="' + (padL - 6) + '" y="' + (padT + plotH) + '" text-anchor="end" font-size="12.5" fill="var(--diag-ink-muted)">0</text>' +
        '<text x="16" y="' + (H - 8) + '" font-size="12.5" fill="var(--diag-ink-muted)">■ 绿 KV 命中 ($' + fmtNum(res.inputs.priceCache, 2) + '/1M)  ■ 珊瑚 未命中写 ($' + fmtNum(res.inputs.priceIn * writeMult, 2) + '/1M)  ● 蓝点 = 触发 Compaction</text>' +
        '</svg>';
      return wrapSvg(svg, 'Append-Only 稳定前缀下，每轮仅需为新增增量付费；滑动窗口或动态重排前缀会使整条 KV 缓存失效，长 TTL 写入附加费需足够复用轮次方可回本。');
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
        compactionMode: state.compactionMode,
        cacheModel: state.cacheModel,
        subAgents: state.subAgents
      });
      var act = res.active;
      var ce = res.cacheEconomics || { writeMultiplier: 1.0, breakEvenReads: 0, writeSurchargeUsd: 0 };
      var zoneLabel = act.contextRotZone === 'safe' ? '安全区 (<40%)'
        : (act.contextRotZone === 'caution' ? '注意区 (40–65%)'
          : (act.contextRotZone === 'rot' ? 'Context Rot (>65%)' : '窗口溢出 (>100%)'));
      root.querySelector('[data-out="rot-badge"]').textContent = zoneLabel + ' · 静态前缀 ' + fmtInt(res.inputs.staticPrefixTokens) + ' tok';

      var costSub = '稳定基准 ' + fmtUsd(res.stable.inputCost, 4) + ' · 失效 ' + fmtUsd(res.mutated.inputCost, 4);
      if (ce.writeMultiplier > 1.0) {
        costSub = '写入附加 +' + fmtUsd(ce.writeSurchargeUsd, 4) + ' · 回本 ' + ce.breakEvenReads + ' 次读';
      }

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
          sub: costSub,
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
              '<tr' + (state.cacheStable ? ' data-active-row="true" style="background:var(--accent-soft);font-weight:600;"' : '') + ' data-row-kind="stable"><td>稳定前缀 (Append-Only · ' + esc(state.cacheModel) + ')</td><td class="num">' + fmtInt(res.stable.totalInputTokens) + '</td><td class="num">' + fmtInt(res.stable.uncachedTokens) + '</td><td class="num">' + fmtPct(res.stable.hitRatePct, 1) + '</td><td class="num">' + fmtUsd(res.stable.inputCost, 4) + '</td><td class="num">' + fmtInt(res.stable.peakContextTokens) + '</td></tr>' +
              periodicRowHtml +
              '<tr' + (mutatedIsActive ? ' data-active-row="true" style="background:var(--danger-soft);font-weight:600;"' : '') + ' data-row-kind="mutated"><td>每轮破坏前缀 (' + (mutatedIsActive ? 'Active / Worst-Case' : 'Worst-Case') + ')</td><td class="num">' + fmtInt(res.mutated.totalInputTokens) + '</td><td class="num">' + fmtInt(res.mutated.uncachedTokens) + '</td><td class="num">' + fmtPct(res.mutated.hitRatePct, 1) + '</td><td class="num">' + fmtUsd(res.mutated.inputCost, 4) + '</td><td class="num">' + fmtInt(res.mutated.peakContextTokens) + '</td></tr>' +
              '<tr data-row-kind="multi-agent"><td>多 Agent 扇出 (1 编排 + ' + ma.subAgents + ' 子 Agent)</td><td class="num">' + fmtInt(ma.totalInputTokens) + ' (' + fmtNum(ma.tokenMultiplierVsSingle, 2) + '×)</td><td class="num">' + fmtInt(ma.uncachedTokens) + '</td><td class="num">' + fmtPct(ma.hitRatePct, 1) + '</td><td class="num">' + fmtUsd(ma.inputCost, 4) + '</td><td class="num">' + fmtInt(ma.peakWindowTokens) + ' (-' + fmtPct(Math.max(0, ma.peakContextReductionPct), 0) + ')</td></tr>' +
            '</tbody>' +
          '</table>' +
        '</div>' +
        '<p class="table-note">当前计费模型：<code>' + esc(state.cacheModel) + '</code>（写 ' + fmtNum(ce.writeMultiplier, 2) + '× · 读 ' + fmtNum(ce.readMultiplier, 2) + '× · 回本 ' + ce.breakEvenReads + ' 次读' + (ce.longContextThreshold > 0 ? (' · >' + Math.round(ce.longContextThreshold / 1000) + 'K 触发 ' + ce.longContextTierMultiplier + '× 阶梯') : '') + '）· 压缩策略：<code>' + esc(state.compactionMode) + '</code>（已触发 ' + act.compactions + ' 次）。</p>';

      slotWarnings.innerHTML = renderWarnings(res.warnings);
    }

    function onClick(ev) {
      var t = ev.target;
      if (!t) return;
      if (t.hasAttribute('data-toggle')) {
        var tk = t.getAttribute('data-toggle');
        if (tk === 'cacheStable') state.cacheStable = true;
        else if (tk === 'compactionEnabled') {
          state.compactionEnabled = !state.compactionEnabled;
          if (state.compactionEnabled && state.compactionMode === 'none') state.compactionMode = 'cliff';
          if (!state.compactionEnabled) state.compactionMode = 'none';
        } else {
          state[tk] = !state[tk];
        }
        update(false);
        return;
      }
      if (t.hasAttribute('data-action')) {
        var act = t.getAttribute('data-action');
        if (act === 'breakPrefix') { state.cacheStable = false; }
        else if (act === 'long60') { state.turns = 60; state.compactionEnabled = true; state.compactionMode = 'cliff'; }
        else if (act === 'anthropic1h') { state.cacheModel = 'anthropic_1h'; state.priceCache = Number((state.priceIn * 0.10).toFixed(4)); state.cacheStable = true; state.turns = 20; update(true); return; }
        else if (act === 'gemini4Preset') { state.cacheModel = 'gemini4'; state.priceCache = Number((state.priceIn * 0.05).toFixed(4)); state.cacheStable = true; state.turns = 20; update(true); return; }
        else if (act === 'lazysweep60') { state.turns = 60; state.cacheStable = true; state.compactionEnabled = true; state.compactionMode = 'lazysweep'; }
        else if (act === 'sliding60') { state.turns = 60; state.cacheStable = true; state.compactionEnabled = true; state.compactionMode = 'sliding'; }
        else if (act === 'reset20') {
          state.systemTokens = 4000; state.toolSchemaTokens = 6000; state.turns = 20; state.stepTokens = 1500;
          state.priceIn = 3.0; state.priceCache = 0.3; state.cacheStable = true; state.mutateEvery = 1;
          state.progressiveDisclosure = false; state.compactionEnabled = false;
          state.cacheModel = 'generic'; state.compactionMode = 'none';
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
      if (ctrl === 'cacheModel') {
        if (t.value === state.cacheModel) return;
        var prevModel = state.cacheModel;
        state.cacheModel = t.value;
        if (state.cacheModel === 'gemini4') {
          state.priceCache = Number((state.priceIn * 0.05).toFixed(4));
          update(true);
          return;
        }
        if (prevModel === 'gemini4' && Math.abs(state.priceCache - state.priceIn * 0.05) < 1e-3) {
          state.priceCache = Number((state.priceIn * 0.10).toFixed(4));
          update(true);
          return;
        }
        update(false);
        return;
      }
      if (ctrl === 'compactionMode') {
        if (t.value === state.compactionMode) return;
        state.compactionMode = t.value;
        state.compactionEnabled = (state.compactionMode !== 'none');
        update(false);
        return;
      }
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
     LAB 10: react-stepper — Interactive ReAct / Harness Trajectory Stepper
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
          '<p class="lab-title"><span class="lab-badge">LAB 10</span><span>ReAct / Harness 轨迹步进与消融回放器</span></p>' +
          '<div class="lab-presets">' + renderHeaderLink('react-stepper', 'c1', inHub) + '</div>' +
        '</div>' +
        renderDisclaimerBar('Agent = Model + Harness · ' + scenarios.length + ' 大场景（入门握手 → 生产事故与安全消融）逐步对比 Thought / Action / Observation') +
        '<div class="react-toolbar">' +
          '<div class="lab-presets" data-role="scenario-bar">' +
            scenarios.map(function (sc, idx) {
              return '<button type="button" class="lab-btn" data-scenario="' + idx + '" title="' + esc(sc.title) + '" aria-pressed="' + (idx === 0 ? 'true' : 'false') + '" style="height:auto;min-height:30px;padding:4px 10px;line-height:1.35;text-align:left;">' + esc(sc.title) + '</button>';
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
        renderGuideBox([
          '从「场景 0（入门）」开始点击「下一步」走完 3 轮，观察 messages 如何在尾部追加 role:"tool" 与 tool_call_id 并切到「关闭护栏」看悬空 tool_call_id 触发 HTTP 400。',
          '切到「场景 1（GPU OOM 排障）」并对比护栏开关，观察全量拉取 5,000 行日志如何直接把上下文推至 48K Context Rot 区，并使成本升至 17.2×。',
          '切到「场景 2（PR 间接提示注入）」或「场景 3（MCP Rug-Pull + Saga）」，回放 CaMeL 能力门控与 SHA-256 工具钉扎如何在工具边界拦截安全攻击。'
        ]) +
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

      var phaseMap = { diagnose: '诊断', execute: '执行', recover: '纠错/拦截', verify: '验证闭环', fail: '故障中止' };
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
     Register Core Labs Synchronously (v2/v3 labs registered by labs-v2/v3.js)
     ------------------------------------------------------------------------ */
  guide.registerLab('calc-1', mountCalc1);
  guide.registerLab('calc-2', mountCalc2);
  guide.registerLab('calc-3', mountCalc3);
  guide.registerLab('calc-4', mountCalc4);
  guide.registerLab('calc-5', mountCalc5);
  guide.registerLab('calc-6', mountCalc6);
  guide.registerLab('react-stepper', mountReactStepper);

  /* ------------------------------------------------------------------------
     #labs Hub Renderer (guide.renderLabsHub) — Dynamic L0→L3 Tiered 13-Lab Hub
     ------------------------------------------------------------------------ */
  var HUB_TAB_LABELS = {
    'lab-sampling': '采样分布与熵',
    'lab-kv-trace': 'KV Cache 步进',
    'calc-1': 'Roofline / KV 显存',
    'calc-2': '5D 并行与 LoRA',
    'calc-3': 'PD 分离时序',
    'calc-4': 'MLA / RoPE / MoE',
    'calc-5': '推理 RL 动力学',
    'calc-6': '上下文与缓存成本',
    'calc-7': '投机解码拐点',
    'calc-8': '集合通信 α-β',
    'calc-9': 'pass^k 与 Judge 校准',
    'react-stepper': 'ReAct 轨迹回放',
    'lab-rag': 'RAG vs 长上下文'
  };

  var LAB_TIER_FALLBACK = {
    'lab-sampling': { difficulty: 1, tier: 'L0-L1' },
    'lab-kv-trace': { difficulty: 1, tier: 'L0-L1' },
    'calc-1': { difficulty: 2, tier: 'L2' },
    'calc-2': { difficulty: 3, tier: 'L3' },
    'calc-3': { difficulty: 3, tier: 'L3' },
    'calc-4': { difficulty: 3, tier: 'L3' },
    'calc-5': { difficulty: 3, tier: 'L3' },
    'calc-6': { difficulty: 2, tier: 'L2' },
    'calc-7': { difficulty: 3, tier: 'L3' },
    'calc-8': { difficulty: 3, tier: 'L3' },
    'calc-9': { difficulty: 3, tier: 'L3' },
    'react-stepper': { difficulty: 2, tier: 'L2' },
    'lab-rag': { difficulty: 2, tier: 'L2' }
  };

  var HUB_GUIDED_HINTS = {
    'calc-3': [
      '切换「混部静态批」「Chunked Prefill」与「PD 分离」，观察长 Prefill 如何令混部 ITL 尖峰超出 50 ms SLO，而 PD 分离隔离了这类干扰。',
      '点击「低速 200GbE KV 传输瓶颈」预设，观察暴露传输时间 T_kv 反超 Prefill 计算时的警告，再将传输模式改为「按层流水 Layer-Pipelined」。',
      '点击「Dynamo 按层流水 + Mooncake 80% 命中」，观察前缀卸载如何同时削减 Prefill 计算与最优 P:D 副本配比。'
    ],
    'calc-4': [
      '在 4A 视图对比「MLA 未吸收」与「MLA 矩阵吸收」，观察 Decode 访存压缩 56.9× 与算术强度提升的原因。',
      '在 4B 视图调节 YaRN 扩展倍数 s 与 β，观察高频维度如何保持原频旋转而低频维度线性插值。',
      '在 4C 视图把 Zipf 偏度拉高到 1.4，对比固定 Capacity Factor 丢 Token 与 Dropless MegaBlocks 零丢弃。'
    ],
    'calc-5': [
      '对比同一组不同长度 Rollout 在 GRPO 与 Dr.GRPO 下的优势差异，定位错误长答案被 GRPO 长度归一化的偏差。',
      '提高 DAPO Clip-Higher 上界 ε_high 并观察离群高比率 Token 在 GRPO 截断与 CISPO 保留梯度下的区别。',
      '展开下方 Conditional GDPO 面板，调高格式/风格权重 w1/w2 观察 Naive GRPO 如何出现「优雅失败反超通过解」的单调性反转。'
    ],
    'calc-7': [
      '在短上下文（S=512）下拖动批大小 B 跨过盈亏平衡批大小 B_be，观察稠密模型高并发下投机解码从加速转为减速的拐点。',
      '将上下文长度 S 拉到 32K（MagicDec 区间），观察 KV 带宽占比扩大如何使投机解码在高并发下重新保持正加速。',
      '切至 DeepSeek-V3 MoE 预设，观察专家并集效应导致的非单调加速曲线。'
    ],
    'calc-8': [
      '在 64 卡 IB NDR 拓扑下对比 1 MB 小消息与 256 MB 大消息，观察 Tree 与 Ring 在延迟/带宽交叉点 M* 前后的胜负反转。',
      '在 72 卡 NVLink 5/6 下开启 NVLS/SHARP（交换机内集合归约），观察网内归约如何削减有效跳数并抬升 BusBW。',
      '切至 All-to-All 对比 RoCEv2 ECMP 哈希碰撞与 UEC Packet Spraying，并观察 DeepEP IBGDA（GPU 直驱 RDMA）如何消除 SM 占用税。'
    ],
    'calc-9': [
      '在 9A 视图切换关闭/开启 XGrammar 约束解码，观察单步仅 0.8% 语法错误在 15 步任务与 k=5 次连续 pass^k 下造成的可靠性快速衰减。',
      '对比 pass@k（至少 1 次成功）与 pass^k（连续 k 次全成功）随 k 增大的反向分叉。',
      '在 9B 视图调节混淆矩阵 FP/FN，观察表面一致率 p_o 与 Cohen κ 的落差以及 Rogan–Gladen 真实通过率偏差校正。'
    ]
  };

  function getLabTierMeta(lab) {
    var fb = Object.prototype.hasOwnProperty.call(LAB_TIER_FALLBACK, lab.id)
      ? LAB_TIER_FALLBACK[lab.id]
      : { difficulty: 2, tier: 'L2' };
    var diff = (typeof lab.difficulty === 'number' && isFinite(lab.difficulty)) ? lab.difficulty : fb.difficulty;
    var tier = (typeof lab.tier === 'string' && lab.tier.trim()) ? lab.tier.trim() : fb.tier;
    var stars = typeof guide.formatDifficulty === 'function'
      ? guide.formatDifficulty(diff)
      : (diff === 1 ? '★☆☆' : (diff === 3 ? '★★★' : '★★☆'));
    return { difficulty: diff, tier: tier, stars: stars };
  }

  function normalizeLabId(raw) {
    var candidate = String(raw || '').trim().toLowerCase();
    if (candidate && typeof guide.getLabMeta === 'function' && guide.getLabMeta(candidate)) {
      return candidate;
    }
    var cat = Array.isArray(guide.labCatalog) ? guide.labCatalog : [];
    return cat.length ? cat[0].id : 'calc-1';
  }

  guide.renderLabsHub = function renderLabsHub(containerEl, opts) {
    var options = opts || {};
    var catalog = Array.isArray(guide.labCatalog) ? guide.labCatalog : [];
    var totalLabs = catalog.length || 13;
    var initialRaw = options.activeLab || options.subAnchor || '';
    var activeId = normalizeLabId(initialRaw);
    var activeTier = 'all';
    var activeLabCleanup = null;

    var tierCounts = { all: catalog.length, 'L0-L1': 0, L2: 0, L3: 0 };
    for (var ci = 0; ci < catalog.length; ci++) {
      var tm = getLabTierMeta(catalog[ci]);
      if (Object.prototype.hasOwnProperty.call(tierCounts, tm.tier)) {
        tierCounts[tm.tier] += 1;
      }
    }

    var filterDefs = [
      { id: 'all', label: '全部 (' + tierCounts.all + ')' },
      { id: 'L0-L1', label: 'L0–L1 入门 (' + tierCounts['L0-L1'] + ')' },
      { id: 'L2', label: 'L2 工程落地 (' + tierCounts.L2 + ')' },
      { id: 'L3', label: 'L3 前沿精通 (' + tierCounts.L3 + ')' }
    ];

    var filtersHtml = filterDefs.map(function (f) {
      return '<button type="button" class="lab-tier-chip" data-tier-filter="' + esc(f.id) + '" aria-pressed="' + (f.id === 'all' ? 'true' : 'false') + '">' + esc(f.label) + '</button>';
    }).join('');

    var tabsHtml = catalog.map(function (lab) {
      var selected = lab.id === activeId;
      var tm = getLabTierMeta(lab);
      var shortLabel = Object.prototype.hasOwnProperty.call(HUB_TAB_LABELS, lab.id)
        ? HUB_TAB_LABELS[lab.id]
        : lab.title.split('（')[0].replace('交互式', '');
      return '<button type="button" role="tab" id="hub-tab-' + esc(lab.id) + '" data-lab-tab="' + esc(lab.id) + '" data-tier="' + esc(tm.tier) + '" title="' + esc(lab.title + ' · ' + tm.stars + ' (' + tm.tier + ')') + '" aria-selected="' + (selected ? 'true' : 'false') + '" aria-controls="hub-panel-stage" tabindex="' + (selected ? '0' : '-1') + '">' +
        esc(lab.code + ' · ' + shortLabel) +
        '</button>';
    }).join('');

    var dirCardsHtml = catalog.map(function (lab) {
      var tm = getLabTierMeta(lab);
      var chapterMeta = typeof guide.getManifestItem === 'function' ? guide.getManifestItem(lab.chapterId) : null;
      var chapterLabel = chapterMeta ? (chapterMeta.code + ' ' + chapterMeta.title) : lab.chapterId.toUpperCase();
      var extraChap = lab.id === 'calc-1'
        ? ' <a class="pill-link" href="#a3" style="margin:0;padding:2px 8px;font-size:12px;"><span class="pill-link-code">A3</span>KV 章节</a>' +
          ' <a class="pill-link" href="#f3" style="margin:0;padding:2px 8px;font-size:12px;"><span class="pill-link-code">F3</span>入门单卡</a>'
        : (lab.id === 'calc-2'
          ? ' <a class="pill-link" href="#b7" style="margin:0;padding:2px 8px;font-size:12px;"><span class="pill-link-code">B7</span>LoRA 微调</a>'
          : '');
      return '<div class="overview-card" data-track="' + esc(lab.track) + '" data-lab-card="' + esc(lab.id) + '" data-tier="' + esc(tm.tier) + '">' +
        '<div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:8px;">' +
          '<span style="display:inline-flex;align-items:center;gap:6px;">' +
            '<span class="lab-badge">' + esc(lab.code) + '</span>' +
            '<span class="lab-diff-badge diff-' + tm.difficulty + '" data-tier="' + esc(tm.tier) + '" data-difficulty="' + tm.difficulty + '" title="难度 ' + esc(tm.stars) + ' · ' + esc(tm.tier) + '">' + esc(tm.stars + ' ' + tm.tier) + '</span>' +
          '</span>' +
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
        '<div class="callout-title">' + totalLabs + ' 个交互式工程实验室（L0 入门 → L3 前沿）</div>' +
        '<p style="margin:0;">所有计算器均由纯确定性数学引擎（<code>calc-engine.js</code>）实时推导，涵盖从零基础采样分布 / KV Cache 步进、消费级单卡 RTX 4090 / QLoRA / RAG 选型，到万卡 5D 并行、PD 分离与 Agent 可靠性校准。支持按难度分层筛选与键盘方向键切换，并已同步嵌入各对应章节。</p>' +
      '</div>' +
      '<h2 id="labs-workspace">交互式实验工作台</h2>' +
      '<div style="border:1px solid var(--border);border-radius:var(--radius);background:var(--surface);overflow:hidden;">' +
        '<div class="lab-tier-filters" role="group" aria-label="按难度分层筛选实验室" data-role="hub-tier-filters">' + filtersHtml + '</div>' +
        '<div class="lab-tabs" role="tablist" aria-label="交互式工程实验室切换" data-role="hub-tablist">' + tabsHtml + '</div>' +
      '</div>' +
      '<div id="hub-panel-stage" role="tabpanel" aria-labelledby="hub-tab-' + esc(activeId) + '" style="margin-top:16px;"></div>' +
      '<h2 id="labs-directory">全部 ' + totalLabs + ' 个实验室与章节映射</h2>' +
      '<div class="overview-grid" data-role="hub-directory">' + dirCardsHtml + '</div>';

    var filterBarEl = containerEl.querySelector('[data-role="hub-tier-filters"]');
    var tablistEl = containerEl.querySelector('[data-role="hub-tablist"]');
    var stageEl = containerEl.querySelector('#hub-panel-stage');
    var dirEl = containerEl.querySelector('[data-role="hub-directory"]');

    function teardownActive() {
      if (typeof activeLabCleanup === 'function') {
        try { activeLabCleanup(); } catch (_) {}
        activeLabCleanup = null;
      }
    }

    function applyTierFilter(tier, autoSelectVisible) {
      activeTier = tier || 'all';
      if (filterBarEl) {
        var fBtns = filterBarEl.querySelectorAll('[data-tier-filter]');
        for (var fi = 0; fi < fBtns.length; fi++) {
          fBtns[fi].setAttribute('aria-pressed', fBtns[fi].getAttribute('data-tier-filter') === activeTier ? 'true' : 'false');
        }
      }
      var firstVisibleId = null;
      var activeStillVisible = false;
      var tabBtns = tablistEl.querySelectorAll('[data-lab-tab]');
      for (var ti = 0; ti < tabBtns.length; ti++) {
        var tb = tabBtns[ti];
        var lid = tb.getAttribute('data-lab-tab');
        var tTier = tb.getAttribute('data-tier');
        var show = (activeTier === 'all' || tTier === activeTier);
        tb.hidden = !show;
        if (show) {
          if (!firstVisibleId) firstVisibleId = lid;
          if (lid === activeId) activeStillVisible = true;
        }
      }
      if (dirEl) {
        var cards = dirEl.querySelectorAll('[data-lab-card]');
        for (var di = 0; di < cards.length; di++) {
          var cTier = cards[di].getAttribute('data-tier');
          cards[di].hidden = !(activeTier === 'all' || cTier === activeTier);
        }
      }
      if (autoSelectVisible && !activeStillVisible && firstVisibleId) {
        activateLab(firstVisibleId, true);
      }
    }

    function activateLab(labId, syncUrl) {
      var nextId = normalizeLabId(labId);
      activeId = nextId;
      var targetTab = tablistEl.querySelector('[data-lab-tab="' + nextId + '"]');
      if (targetTab && targetTab.hidden) {
        applyTierFilter('all', false);
      }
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
        /* Attach compact guided experiment hints for labs without an embedded guide box */
        if (!stageEl.querySelector('.lab-guide-box') && Object.prototype.hasOwnProperty.call(HUB_GUIDED_HINTS, nextId)) {
          var cardEl = stageEl.querySelector('.lab-card') || stageEl;
          var tmp = global.document ? global.document.createElement('div') : null;
          if (tmp) {
            tmp.innerHTML = renderGuideBox(HUB_GUIDED_HINTS[nextId]);
            if (tmp.firstChild) cardEl.appendChild(tmp.firstChild);
          }
        }
      }
      if (syncUrl && global.history && typeof global.history.replaceState === 'function') {
        try { global.history.replaceState(null, '', '#labs/' + nextId); } catch (_) {}
      }
    }

    function onFilterClick(ev) {
      var btn = ev.target && ev.target.closest ? ev.target.closest('[data-tier-filter]') : null;
      if (btn && filterBarEl && filterBarEl.contains(btn)) {
        applyTierFilter(btn.getAttribute('data-tier-filter'), true);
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

    if (filterBarEl) filterBarEl.addEventListener('click', onFilterClick);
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
      if (filterBarEl) filterBarEl.removeEventListener('click', onFilterClick);
      tablistEl.removeEventListener('click', onTabClick);
      containerEl.removeEventListener('click', onDirClick);
      delete containerEl._syncLabFromRoute;
    };
  };
})(typeof window !== 'undefined' ? window : globalThis);
