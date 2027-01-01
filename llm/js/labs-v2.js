/* ==========================================================================
   LLM Engineering Guide v2 — Production Interactive Labs (Calc 7, 8, 9)
   Registers calc-7, calc-8, and calc-9 synchronously into window.LLMGuide
   wired directly to window.LLMGuide.CalcEngine (zero proxy formulas).
   100% flat CSS-token styling, zero purple hues, theme-reactive inline SVG.
   ========================================================================== */
(function (global) {
  'use strict';

  var guide = global.LLMGuide;
  if (!guide || typeof guide.registerLab !== 'function' || !guide.CalcEngine || guide.CalcEngine.ready === false) {
    return;
  }

  var CE = guide.CalcEngine;
  var DISCLAIMER = '解析模型估算 (Analytical Model Estimate)';
  var uidCounter = 0;

  function nextUid() {
    uidCounter += 1;
    return 'labv2_' + uidCounter;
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

  function fmtUs(v) {
    var n = Number(v);
    if (!isFinite(n)) return '—';
    if (n >= 1000) return (n / 1000).toFixed(2) + ' ms (' + fmtNum(n, 0) + ' μs)';
    return n.toFixed(2) + ' μs';
  }

  function fmtUsd(v, digits) {
    var n = Number(v);
    if (!isFinite(n)) return '—';
    return '$' + n.toFixed(digits === undefined ? 3 : digits);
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

  /* ========================================================================
     LAB 7: calc-7 — Speculative Decoding Roofline & Batch Break-Even
     ======================================================================== */
  function mountCalc7(container, opts) {
    var uid = nextUid();
    var options = opts || {};
    var inHub = options.chapterId === 'labs';
    var state = {
      gpu: 'h100_sxm',
      model: 'llama3_70b',
      weightPrecision: 'fp8',
      kvPrecision: 'fp8',
      numGpus: 2,
      batchSize: 1,
      seqLen: 512,
      gamma: 4,
      alpha: 0.75,
      draftCostRatio: 0.04
    };

    var presets = [
      { id: 'dense_short', label: 'Llama-3 70B 短上下文 (B=1 · B_be=162)', patch: { gpu: 'h100_sxm', model: 'llama3_70b', weightPrecision: 'fp8', kvPrecision: 'fp8', numGpus: 2, batchSize: 1, seqLen: 512, gamma: 4, alpha: 0.75, draftCostRatio: 0.04 } },
      { id: 'dense_sat', label: '高并发算力饱和 (S=512, B=256)', patch: { gpu: 'h100_sxm', model: 'llama3_70b', weightPrecision: 'fp8', kvPrecision: 'fp8', numGpus: 2, batchSize: 256, seqLen: 512, gamma: 4, alpha: 0.75, draftCostRatio: 0.04 } },
      { id: 'magicdec', label: 'MagicDec 长上下文 (S=32K, B=256)', patch: { gpu: 'h100_sxm', model: 'llama3_70b', weightPrecision: 'fp8', kvPrecision: 'fp8', numGpus: 2, batchSize: 256, seqLen: 32768, gamma: 4, alpha: 0.75, draftCostRatio: 0.04 } },
      { id: 'dsv3_mtp', label: 'DeepSeek-V3 MTP (γ=1, α=0.85, B=64)', patch: { gpu: 'h200_sxm', model: 'deepseek_v3', weightPrecision: 'fp8', kvPrecision: 'fp8', numGpus: 8, batchSize: 64, seqLen: 4096, gamma: 1, alpha: 0.85, draftCostRatio: 0.03 } },
      { id: 'dsv3_eagle3', label: 'DeepSeek-V3 EAGLE-3 (MoE B=1 减速陷阱)', patch: { gpu: 'h200_sxm', model: 'deepseek_v3', weightPrecision: 'fp8', kvPrecision: 'fp8', numGpus: 8, batchSize: 1, seqLen: 4096, gamma: 4, alpha: 0.75, draftCostRatio: 0.04 } }
    ];

    container.innerHTML =
      '<div class="lab-card" data-lab-widget="calc-7">' +
        '<div class="lab-header">' +
          '<p class="lab-title"><span class="lab-badge">LAB 7</span><span>投机解码屋顶线与高并发盈亏拐点仿真器</span></p>' +
          '<div class="lab-presets">' + renderHeaderLink('calc-7', 'a4', inHub) + '</div>' +
        '</div>' +
        renderDisclaimerBar('短上下文稠密算力饱和 vs MagicDec 长上下文收益 vs MoE 专家并集非单调曲线') +
        '<div class="lab-controls">' +
          '<div class="lab-field" style="grid-column:1 / -1;">' +
            '<div class="lab-field-head"><span>典型投机解码场景预设</span><span class="lab-value" data-out="regime-tag"></span></div>' +
            '<div class="lab-presets">' +
              presets.map(function (pr) {
                return '<button type="button" class="lab-btn" data-preset="' + esc(pr.id) + '" style="height:auto;min-height:30px;padding:4px 10px;line-height:1.35;text-align:left;">' + esc(pr.label) + '</button>';
              }).join('') +
            '</div>' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-model">目标模型</label></div>' +
            '<select id="' + uid + '-model" data-control="model">' +
              '<option value="llama3_70b">Llama-3 70B (Dense · GQA-8)</option>' +
              '<option value="deepseek_v3">DeepSeek-V3 (671B-A37B · MoE MLA)</option>' +
              '<option value="qwen3_next_80b">Qwen3-Next (80B-A3B · MoE GDN)</option>' +
              '<option value="kimi_linear_48b">Kimi Linear (48B-A3B · KDA+MLA)</option>' +
            '</select>' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-gpu">GPU / 精度</label></div>' +
            '<div style="display:flex;gap:6px;">' +
              '<select id="' + uid + '-gpu" data-control="gpu" aria-label="GPU 型号" style="flex:1.2;">' +
                '<option value="h100_sxm">H100 SXM</option>' +
                '<option value="h200_sxm">H200 SXM</option>' +
                '<option value="gb200_gpu">GB200 NVL72</option>' +
                '<option value="vera_rubin_gpu">Vera Rubin</option>' +
              '</select>' +
              '<label for="' + uid + '-wprec" class="sr-only">权重精度</label>' +
              '<select id="' + uid + '-wprec" data-control="weightPrecision" aria-label="权重精度" style="flex:1;">' +
                '<option value="bf16">BF16</option>' +
                '<option value="fp8" selected>FP8</option>' +
                '<option value="nvfp4">NVFP4</option>' +
              '</select>' +
            '</div>' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-seq">上下文长度 S</label></div>' +
            '<select id="' + uid + '-seq" data-control="seqLen">' +
              '<option value="512" selected>512 (短上下文)</option>' +
              '<option value="4096">4K (4,096)</option>' +
              '<option value="16384">16K (16,384)</option>' +
              '<option value="32768">32K (MagicDec 长上下文)</option>' +
              '<option value="131072">128K (131,072)</option>' +
            '</select>' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-ng">GPU 数量 N_g</label><span class="lab-value" data-out="numGpus">2</span></div>' +
            '<input id="' + uid + '-ng" type="range" min="1" max="16" step="1" value="2" data-control="numGpus">' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-batch">并发批大小 B</label><span class="lab-value" data-out="batchSize">1</span></div>' +
            '<input id="' + uid + '-batch" type="range" min="1" max="512" step="1" value="1" data-control="batchSize">' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-gamma">起草步数 γ (MTP / EAGLE-3)</label><span class="lab-value" data-out="gamma">4</span></div>' +
            '<input id="' + uid + '-gamma" type="range" min="1" max="8" step="1" value="4" data-control="gamma">' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-alpha">单步接受率 α</label><span class="lab-value" data-out="alpha">0.75</span></div>' +
            '<input id="' + uid + '-alpha" type="range" min="0.30" max="1.00" step="0.01" value="0.75" data-control="alpha">' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-cost">草稿步相对开销 c</label><span class="lab-value" data-out="draftCostRatio">0.04</span></div>' +
            '<input id="' + uid + '-cost" type="range" min="0.01" max="0.20" step="0.01" value="0.04" data-control="draftCostRatio">' +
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
      root.querySelector('[data-control="weightPrecision"]').value = state.weightPrecision;
      root.querySelector('[data-control="seqLen"]').value = String(state.seqLen);
      root.querySelector('[data-control="numGpus"]').value = String(state.numGpus);
      root.querySelector('[data-control="batchSize"]').value = String(state.batchSize);
      root.querySelector('[data-control="gamma"]').value = String(state.gamma);
      root.querySelector('[data-control="alpha"]').value = String(state.alpha);
      root.querySelector('[data-control="draftCostRatio"]').value = String(state.draftCostRatio);
      root.querySelector('[data-out="numGpus"]').textContent = String(state.numGpus);
      root.querySelector('[data-out="batchSize"]').textContent = String(state.batchSize);
      root.querySelector('[data-out="gamma"]').textContent = String(state.gamma);
      root.querySelector('[data-out="alpha"]').textContent = state.alpha.toFixed(2);
      root.querySelector('[data-out="draftCostRatio"]').textContent = state.draftCostRatio.toFixed(2);
    }

    function buildSpeedupSvg(res) {
      var W = 680;
      var H = 276;
      var padL = 62, padR = 26, padT = 36, padB = 56;
      var plotW = W - padL - padR;
      var plotH = H - padT - padB;
      var curve = res.speedupCurve || [];
      var maxB = 512;
      var maxSp = 3.2;
      for (var i = 0; i < curve.length; i++) {
        if (curve[i].speedup + 0.35 > maxSp) maxSp = curve[i].speedup + 0.35;
      }
      if (res.speedup + 0.35 > maxSp) maxSp = res.speedup + 0.35;

      function xOf(b) {
        var c = Math.max(1, Math.min(maxB, b));
        return padL + (Math.log(c) / Math.log(maxB)) * plotW;
      }
      function yOf(sp) {
        var c = Math.max(0, Math.min(maxSp, sp));
        return padT + plotH - (c / maxSp) * plotH;
      }

      var yOne = yOf(1.0);
      var xTicks = [1, 4, 16, 64, 128, 256, 512];
      var grid = '';
      for (var xi = 0; xi < xTicks.length; xi++) {
        var gx = xOf(xTicks[xi]);
        grid += '<line x1="' + gx.toFixed(1) + '" y1="' + padT + '" x2="' + gx.toFixed(1) + '" y2="' + (padT + plotH) + '" stroke="var(--border)" stroke-width="1"/>' +
          '<text x="' + gx.toFixed(1) + '" y="' + (padT + plotH + 18) + '" text-anchor="middle" font-size="12.5" fill="var(--diag-ink-muted)">' + xTicks[xi] + '</text>';
      }
      var yTicks = [0, 1.0, 2.0, 3.0];
      if (maxSp > 4.0) yTicks.push(4.0);
      if (maxSp > 5.0) yTicks.push(5.0);
      for (var yi = 0; yi < yTicks.length; yi++) {
        if (yTicks[yi] <= maxSp) {
          var gy = yOf(yTicks[yi]);
          grid += '<line x1="' + padL + '" y1="' + gy.toFixed(1) + '" x2="' + (padL + plotW) + '" y2="' + gy.toFixed(1) + '" stroke="var(--border)" stroke-width="1"/>' +
            '<text x="' + (padL - 8) + '" y="' + (gy + 4).toFixed(1) + '" text-anchor="end" font-size="12.5" fill="var(--diag-ink-muted)">' + yTicks[yi].toFixed(1) + '×</text>';
        }
      }

      var pts = [];
      for (var k = 0; k < curve.length; k++) {
        pts.push(xOf(curve[k].batchSize).toFixed(1) + ',' + yOf(curve[k].speedup).toFixed(1));
      }

      var beSvg = '';
      if (res.breakEvenBatch !== null && res.breakEvenBatch <= maxB) {
        var beX = xOf(res.breakEvenBatch);
        var beFlip = beX > (padL + plotW - 140);
        beSvg = '<line x1="' + beX.toFixed(1) + '" y1="' + padT + '" x2="' + beX.toFixed(1) + '" y2="' + (padT + plotH) + '" stroke="var(--diag-amber-stroke)" stroke-width="1.6" stroke-dasharray="5,4"/>' +
          '<text x="' + (beFlip ? (beX - 6) : (beX + 6)).toFixed(1) + '" y="' + (padT + 16) + '" text-anchor="' + (beFlip ? 'end' : 'start') + '" font-size="12.5" font-weight="700" fill="var(--warn)">盈亏拐点 B_be=' + res.breakEvenBatch + '</text>';
      }

      var curX = xOf(state.batchSize);
      var curY = yOf(res.speedup);
      var curFlip = curX > (padL + plotW - 150);
      var curColor = res.speedup >= 1.0 ? 'var(--diag-green-stroke)' : 'var(--danger)';
      var curTextFill = res.speedup >= 1.0 ? 'var(--ok)' : 'var(--danger)';

      var svg = '<svg class="tech-diagram" viewBox="0 0 ' + W + ' ' + H + '" style="min-width:620px;" role="img" aria-label="投机解码净加速比随并发批大小 B 变化曲线图">' +
        '<rect x="0" y="0" width="' + W + '" height="' + H + '" fill="var(--diag-bg)"/>' +
        '<text x="16" y="22" font-size="13" font-weight="700" fill="var(--diag-ink)">投机解码净加速比 S(B) vs 并发批大小 B（' + esc(res.model.name) + ' · S=' + fmtInt(state.seqLen) + ' · γ=' + state.gamma + ', α=' + state.alpha.toFixed(2) + '）</text>' +
        '<rect x="' + padL + '" y="' + yOne.toFixed(1) + '" width="' + plotW + '" height="' + Math.max(0, padT + plotH - yOne).toFixed(1) + '" fill="var(--diag-coral)" opacity="0.24"/>' +
        '<rect x="' + padL + '" y="' + padT + '" width="' + plotW + '" height="' + Math.max(0, yOne - padT).toFixed(1) + '" fill="var(--diag-green)" opacity="0.18"/>' +
        grid +
        '<line x1="' + padL + '" y1="' + yOne.toFixed(1) + '" x2="' + (padL + plotW) + '" y2="' + yOne.toFixed(1) + '" stroke="var(--danger)" stroke-width="1.5" stroke-dasharray="5,3"/>' +
        '<line x1="' + padL + '" y1="' + (padT + plotH) + '" x2="' + (padL + plotW) + '" y2="' + (padT + plotH) + '" stroke="var(--diag-line)" stroke-width="1.4"/>' +
        '<line x1="' + padL + '" y1="' + padT + '" x2="' + padL + '" y2="' + (padT + plotH) + '" stroke="var(--diag-line)" stroke-width="1.4"/>' +
        beSvg +
        '<polyline fill="none" stroke="var(--diag-blue-stroke)" stroke-width="2.6" points="' + pts.join(' ') + '"/>' +
        '<circle cx="' + curX.toFixed(1) + '" cy="' + curY.toFixed(1) + '" r="6" fill="' + curColor + '" stroke="var(--diag-bg)" stroke-width="1.5"/>' +
        '<text x="' + (curFlip ? (curX - 10) : (curX + 10)).toFixed(1) + '" y="' + Math.max(padT + 30, curY - 8).toFixed(1) + '" text-anchor="' + (curFlip ? 'end' : 'start') + '" font-size="12.5" font-weight="700" fill="' + curTextFill + '">当前 B=' + state.batchSize + ' (' + fmtNum(res.speedup, 2) + '×)</text>' +
        '<text x="' + (padL + plotW / 2).toFixed(1) + '" y="' + (padT + plotH + 36) + '" text-anchor="middle" font-size="12.5" fill="var(--diag-ink)">并发批大小 Batch Size B（对数刻度）</text>' +
        '<text x="18" y="' + (padT + plotH / 2).toFixed(1) + '" text-anchor="middle" font-size="12.5" fill="var(--diag-ink)" transform="rotate(-90 18 ' + (padT + plotH / 2).toFixed(1) + ')">净加速比 Speedup (×)</text>' +
        '<text x="16" y="' + (H - 5) + '" font-size="12.5" fill="var(--diag-ink-muted)">┄ 红虚线 = 1.0× 盈亏平衡线（低于此线为投机负收益）   ● 实心圆 = 当前并发落点</text>' +
        '</svg>';
      return wrapSvg(svg, res.model.isMoE
        ? 'MoE 模型在极低并发（如 B=1）下验证步 B·V 个 Token 触发专家并集膨胀，净加速比可能先跌破 1.0× 再随并发上升回弹至峰值。'
        : '短上下文高并发下验证步率先触及 Tensor Core 算力上限，形成盈亏平衡批大小 B_be；MagicDec 长上下文由 KV 带宽主导，高并发仍保持正向加速。');
    }

    function update() {
      sync();
      var res = CE.calcSpeculativeDecoding(state);
      root.querySelector('[data-out="regime-tag"]').textContent =
        res.hardware.name + ' · ' + res.inputs.effectiveComputePrec.toUpperCase() + ' · I_ridge=' + fmtNum(res.ridgePoint, 1) + ' · 验证态 ' + (res.current.verifyRegime === 'compute_bound' ? 'Compute-Bound' : 'Memory-Bound');

      var beLabel = res.breakEvenBatch !== null ? ('B = ' + res.breakEvenBatch) : '无减速拐点 (MagicDec)';
      var beSub = res.breakEvenBatch !== null
        ? (res.breakEvenBatch === 1 ? '全并发区间投机均负收益 (<1.0×)' : ('超过 B=' + res.breakEvenBatch + ' 触及算力上限'))
        : ('S=' + fmtInt(state.seqLen) + ' 高并发全程正向加速');

      slotMetrics.innerHTML = renderMetricsStrip([
        {
          label: '投机解码净加速比 Speedup',
          value: fmtNum(res.speedup, 3) + '×',
          sub: res.speedup >= 1.0 ? ('有效加速 (验证 AI=' + fmtNum(res.verifyArithmeticIntensity, 1) + ')') : '负加速减速区 (<1.0×)',
          tone: res.speedup >= 1.5 ? 'ok' : (res.speedup >= 1.0 ? 'info' : 'danger'),
          attr: 'data-metric="spec-speedup"'
        },
        {
          label: '期望接受长度 E[τ]',
          value: fmtNum(res.expectedAcceptedTokens, 3) + ' tok/步',
          sub: 'γ=' + state.gamma + ', α=' + state.alpha.toFixed(2) + ' · 验证 V=' + res.inputs.treeNodes,
          tone: 'info',
          attr: 'data-metric="spec-etau"'
        },
        {
          label: '高并发盈亏拐点 B_break_even',
          value: beLabel,
          sub: beSub,
          tone: res.breakEvenBatch === null ? 'ok' : (state.batchSize >= res.breakEvenBatch ? 'danger' : 'warn'),
          attr: 'data-metric="spec-breakeven"'
        },
        {
          label: '等效每 Token 延迟 TPOT',
          value: fmtMs(res.specEffectiveTpotMs),
          sub: '基线 ' + fmtMs(res.baseTpotMs) + (res.model.isMoE ? (' · E_ver=' + fmtNum(res.current.uniqueExpertsVerify, 1)) : ''),
          tone: res.specEffectiveTpotMs <= res.baseTpotMs ? 'ok' : 'danger',
          attr: 'data-metric="spec-tpot"'
        }
      ]);

      slotViz.innerHTML = buildSpeedupSvg(res);

      var checkBatches = [1, 16, 64, 128, 256, 384];
      var rowsHtml = '';
      for (var bi = 0; bi < checkBatches.length; bi++) {
        var pt = null;
        for (var ci = 0; ci < res.speedupCurve.length; ci++) {
          if (res.speedupCurve[ci].batchSize === checkBatches[bi]) { pt = res.speedupCurve[ci]; break; }
        }
        if (!pt) continue;
        var isCur = pt.batchSize === state.batchSize;
        rowsHtml += '<tr' + (isCur ? ' style="background:var(--accent-soft);font-weight:600;"' : '') + '>' +
          '<td class="num">B=' + pt.batchSize + (isCur ? ' ★' : '') + '</td>' +
          '<td class="num">' + fmtMs(pt.baseTpotMs) + '</td>' +
          '<td class="num">' + fmtMs(pt.specEffectiveTpotMs) + '</td>' +
          '<td class="num" style="color:' + (pt.speedup >= 1.0 ? 'var(--ok)' : 'var(--danger)') + ';font-weight:700;">' + fmtNum(pt.speedup, 3) + '×</td>' +
          '<td>' + (pt.verifyRegime === 'compute_bound' ? 'Compute-Bound' : 'Memory-Bound') + '</td>' +
          '<td class="num">' + (res.model.isMoE ? (fmtNum(pt.uniqueExpertsBase, 1) + ' → ' + fmtNum(pt.uniqueExpertsVerify, 1)) : 'Dense (100%)') + '</td>' +
          '</tr>';
      }

      slotTable.innerHTML =
        '<div class="data-table-wrap" style="margin:12px 0 6px;">' +
          '<table class="data-table">' +
            '<thead><tr><th class="num">批大小 B</th><th class="num">基线 TPOT</th><th class="num">投机等效 TPOT</th><th class="num">净加速比</th><th>验证步瓶颈</th><th class="num">活跃专家 (基线→验证)</th></tr></thead>' +
            '<tbody>' + rowsHtml + '</tbody>' +
          '</table>' +
        '</div>';

      slotWarnings.innerHTML = renderWarnings(res.warnings);
    }

    function onEvent(ev) {
      var t = ev.target;
      if (!t) return;
      if (ev.type === 'click') {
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
        }
        return;
      }
      var ctrl = t.getAttribute('data-control');
      if (!ctrl) return;
      if (ctrl === 'model' || ctrl === 'gpu' || ctrl === 'weightPrecision') {
        if (t.value === state[ctrl]) return;
        state[ctrl] = t.value;
        if (ctrl === 'model') {
          state.numGpus = (state.model === 'deepseek_v3') ? 8 : 2;
        }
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
    return function cleanupCalc7() {
      if (cleaned) return;
      cleaned = true;
      root.removeEventListener('click', onEvent);
      root.removeEventListener('input', onEvent);
      root.removeEventListener('change', onEvent);
    };
  }

  /* ========================================================================
     LAB 8: calc-8 — Cluster Collective Comm α-β, BusBW & Overlap Estimator
     ======================================================================== */
  function mountCalc8(container, opts) {
    var uid = nextUid();
    var options = opts || {};
    var inHub = options.chapterId === 'labs';
    var state = {
      collective: 'allreduce',
      ranks: 8,
      messageMB: 64,
      interconnect: 'nvlink4_8gpu',
      computeWindowMs: 0.50,
      commBackend: 'nccl_sm_tax'
    };

    var presets = [
      { id: 'nvlink4_ar', label: 'HGX 8×NVLink 4 AllReduce (64 MB)', patch: { collective: 'allreduce', ranks: 8, messageMB: 64, interconnect: 'nvlink4_8gpu', computeWindowMs: 0.50, commBackend: 'nccl_sm_tax' } },
      { id: 'ib_ndr_1m', label: '64卡 IB NDR 1 MB (Tree 胜出)', patch: { collective: 'allreduce', ranks: 64, messageMB: 1, interconnect: 'ib_ndr_400g', computeWindowMs: 0.50, commBackend: 'nccl_sm_tax' } },
      { id: 'ib_ndr_256m', label: '64卡 IB NDR 256 MB (Ring 反超)', patch: { collective: 'allreduce', ranks: 64, messageMB: 256, interconnect: 'ib_ndr_400g', computeWindowMs: 12.0, commBackend: 'nccl_sm_tax' } },
      { id: 'nvl72_ar', label: 'GB200 NVL72 (72卡 NVLS 1520 GB/s)', patch: { collective: 'allreduce', ranks: 72, messageMB: 64, interconnect: 'nvlink5_nvl72', computeWindowMs: 0.25, commBackend: 'nccl_sm_tax' } },
      { id: 'moe_a2a', label: '64卡 MoE All-to-All (DeepEP IBGDA)', patch: { collective: 'alltoall', ranks: 64, messageMB: 3.84, interconnect: 'ib_ndr_400g', computeWindowMs: 0.30, commBackend: 'deepep_ibgda' } },
      { id: 'uec_spray', label: '64卡 UEC 800G Spray vs RoCEv2', patch: { collective: 'allreduce', ranks: 64, messageMB: 64, interconnect: 'uec_800g_spray', computeWindowMs: 2.00, commBackend: 'uccl_ep' } }
    ];

    container.innerHTML =
      '<div class="lab-card" data-lab-widget="calc-8">' +
        '<div class="lab-header">' +
          '<p class="lab-title"><span class="lab-badge">LAB 8</span><span>集合通信 α-β 延迟、BusBW 与计算重叠估算器</span></p>' +
          '<div class="lab-presets">' + renderHeaderLink('calc-8', 'a5', inHub) + '</div>' +
        '</div>' +
        renderDisclaimerBar('NVLink 4/5/6 · IB NDR/XDR · RoCEv2 ECMP vs UEC Spray · Ring/Tree/SHARP 交叉点 M* · DeepEP IBGDA (GPU 直驱 RDMA) 消除 SM 税') +
        '<div class="lab-controls">' +
          '<div class="lab-field" style="grid-column:1 / -1;">' +
            '<div class="lab-field-head"><span>典型集合通信拓扑预设</span><span class="lab-value" data-out="ic-meta"></span></div>' +
            '<div class="lab-presets">' +
              presets.map(function (pr) {
                return '<button type="button" class="lab-btn" data-preset="' + esc(pr.id) + '" style="height:auto;min-height:30px;padding:4px 10px;line-height:1.35;text-align:left;">' + esc(pr.label) + '</button>';
              }).join('') +
            '</div>' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-coll">集合通信原语</label></div>' +
            '<select id="' + uid + '-coll" data-control="collective">' +
              '<option value="allreduce" selected>AllReduce (2·(N-1)/N)</option>' +
              '<option value="reducescatter">ReduceScatter ((N-1)/N)</option>' +
              '<option value="allgather">AllGather ((N-1)/N)</option>' +
              '<option value="alltoall">MoE All-to-All (Dispatch/Combine)</option>' +
            '</select>' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-ic">互联网络拓扑</label></div>' +
            '<select id="' + uid + '-ic" data-control="interconnect">' +
              '<option value="nvlink4_8gpu" selected>NVLink 4 (HGX 8-GPU · 450 GB/s)</option>' +
              '<option value="nvlink5_nvl72">NVLink 5 (NVL72 · 900 GB/s)</option>' +
              '<option value="nvlink6_nvl72">NVLink 6 (Vera Rubin · 1500 GB/s)</option>' +
              '<option value="ib_ndr_400g">InfiniBand NDR 400G (50 GB/s)</option>' +
              '<option value="ib_xdr_800g">InfiniBand XDR 800G (100 GB/s)</option>' +
              '<option value="rocev2_400g_ecmp">RoCEv2 400G ECMP (无 SHARP)</option>' +
              '<option value="uec_800g_spray">UEC 800G Packet Spray (无 SHARP)</option>' +
            '</select>' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-ranks">参与卡数 N</label></div>' +
            '<select id="' + uid + '-ranks" data-control="ranks">' +
              '<option value="1">1</option><option value="2">2</option><option value="4">4</option>' +
              '<option value="8" selected>8</option><option value="16">16</option><option value="32">32</option>' +
              '<option value="64">64</option><option value="72">72</option><option value="128">128</option><option value="256">256</option>' +
            '</select>' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-msg">单卡消息大小 M (MB)</label></div>' +
            '<input id="' + uid + '-msg" type="number" min="0" max="4096" step="any" value="64" data-control="messageMB">' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-comp">并行计算窗口 T_comp (ms)</label><span class="lab-value" data-out="computeWindowMs">0.50 ms</span></div>' +
            '<input id="' + uid + '-comp" type="range" min="0.05" max="15.0" step="0.05" value="0.50" data-control="computeWindowMs">' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-be">通信传输后端 (SM 占用税)</label></div>' +
            '<select id="' + uid + '-be" data-control="commBackend">' +
              '<option value="nccl_sm_tax" selected>NCCL 通信核 (15% SM 占用税)</option>' +
              '<option value="uccl_ep">UCCL-EP 256-QP (2% SM 税)</option>' +
              '<option value="deepep_ibgda">DeepEP IBGDA (0% SM 税 · GPU 直驱 RDMA)</option>' +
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

    function sync(forceMsg) {
      root.querySelector('[data-control="collective"]').value = state.collective;
      root.querySelector('[data-control="interconnect"]').value = state.interconnect;
      root.querySelector('[data-control="ranks"]').value = String(state.ranks);
      var msgEl = root.querySelector('[data-control="messageMB"]');
      if (msgEl && (forceMsg || document.activeElement !== msgEl)) {
        msgEl.value = String(state.messageMB);
      }
      root.querySelector('[data-control="computeWindowMs"]').value = String(state.computeWindowMs);
      root.querySelector('[data-control="commBackend"]').value = state.commBackend;
      root.querySelector('[data-out="computeWindowMs"]').textContent = state.computeWindowMs.toFixed(2) + ' ms';
    }

    function buildCommSvg(res) {
      var W = 680;
      var H = 332;
      var padL = 68, padR = 24, padT = 34, plotH = 166;
      var plotW = W - padL - padR;
      var curve = res.latencyCurve || [];
      var minM = 0.004, maxM = 1024;
      var minUs = 1, maxUs = 2000;
      for (var i = 0; i < curve.length; i++) {
        if (curve[i].ringUs > maxUs) maxUs = curve[i].ringUs * 1.4;
        if (curve[i].treeUs > maxUs) maxUs = curve[i].treeUs * 1.4;
      }

      function xOf(mb) {
        var c = Math.max(minM, Math.min(maxM, mb));
        return padL + (Math.log(c / minM) / Math.log(maxM / minM)) * plotW;
      }
      function yOf(us) {
        var c = Math.max(minUs, Math.min(maxUs, us));
        return padT + plotH - (Math.log(c / minUs) / Math.log(maxUs / minUs)) * plotH;
      }

      var xStops = [
        { v: 0.004, lbl: '4KB' }, { v: 0.064, lbl: '64KB' }, { v: 1, lbl: '1MB' },
        { v: 16, lbl: '16MB' }, { v: 64, lbl: '64MB' }, { v: 256, lbl: '256MB' }, { v: 1024, lbl: '1GB' }
      ];
      var yStops = [1, 10, 100, 1000, 10000, 100000];
      var grid = '';
      for (var xi = 0; xi < xStops.length; xi++) {
        var gx = xOf(xStops[xi].v);
        grid += '<line x1="' + gx.toFixed(1) + '" y1="' + padT + '" x2="' + gx.toFixed(1) + '" y2="' + (padT + plotH) + '" stroke="var(--border)" stroke-width="1"/>' +
          '<text x="' + gx.toFixed(1) + '" y="' + (padT + plotH + 17) + '" text-anchor="middle" font-size="12.5" fill="var(--diag-ink-muted)">' + xStops[xi].lbl + '</text>';
      }
      for (var yi = 0; yi < yStops.length; yi++) {
        if (yStops[yi] <= maxUs) {
          var gy = yOf(yStops[yi]);
          var yLbl = yStops[yi] >= 1000 ? ((yStops[yi] / 1000) + 'ms') : (yStops[yi] + 'μs');
          grid += '<line x1="' + padL + '" y1="' + gy.toFixed(1) + '" x2="' + (padL + plotW) + '" y2="' + gy.toFixed(1) + '" stroke="var(--border)" stroke-width="1"/>' +
            '<text x="' + (padL - 8) + '" y="' + (gy + 4).toFixed(1) + '" text-anchor="end" font-size="12.5" fill="var(--diag-ink-muted)">' + yLbl + '</text>';
        }
      }

      var ringPts = [], treePts = [], sharpPts = [];
      for (var k = 0; k < curve.length; k++) {
        var pt = curve[k];
        var px = xOf(pt.messageMB).toFixed(1);
        ringPts.push(px + ',' + yOf(pt.ringUs).toFixed(1));
        treePts.push(px + ',' + yOf(pt.treeUs).toFixed(1));
        if (pt.sharpUs !== null) sharpPts.push(px + ',' + yOf(pt.sharpUs).toFixed(1));
      }

      var crossSvg = '';
      if (res.crossoverMB !== null && res.crossoverMB >= minM && res.crossoverMB <= maxM) {
        var cx = xOf(res.crossoverMB);
        var flipC = cx > (padL + plotW - 150);
        crossSvg = '<line x1="' + cx.toFixed(1) + '" y1="' + padT + '" x2="' + cx.toFixed(1) + '" y2="' + (padT + plotH) + '" stroke="var(--diag-amber-stroke)" stroke-width="1.5" stroke-dasharray="5,4"/>' +
          '<text x="' + (flipC ? (cx - 6) : (cx + 6)).toFixed(1) + '" y="' + (padT + 15) + '" text-anchor="' + (flipC ? 'end' : 'start') + '" font-size="12.5" font-weight="700" fill="var(--warn)">交叉点 M*=' + fmtNum(res.crossoverMB, 1) + ' MB</text>';
      }
      var curX = xOf(Math.max(minM, state.messageMB));
      var curLine = '<line x1="' + curX.toFixed(1) + '" y1="' + padT + '" x2="' + curX.toFixed(1) + '" y2="' + (padT + plotH) + '" stroke="var(--accent)" stroke-width="1.4" stroke-dasharray="3,2"/>';

      /* Overlap bar below log-log plot */
      var ovTop = padT + plotH + 46;
      var ov = res.overlap;
      var ovMax = Math.max(ov.stepTimeMs, ov.effectiveComputeMs, ov.commMs, 0.01);
      var baseCompW = (ov.computeWindowMs / ovMax) * plotW;
      var taxW = (Math.max(0, ov.effectiveComputeMs - ov.computeWindowMs) / ovMax) * plotW;
      var commW = (ov.commMs / ovMax) * plotW;

      var svg = '<svg class="tech-diagram" viewBox="0 0 ' + W + ' ' + H + '" style="min-width:620px;" role="img" aria-label="集合通信 Ring、Tree 与 NVLS/SHARP 对数延迟曲线及计算通信重叠甘特图">' +
        '<rect x="0" y="0" width="' + W + '" height="' + H + '" fill="var(--diag-bg)"/>' +
        '<text x="16" y="21" font-size="13" font-weight="700" fill="var(--diag-ink)">α-β 延迟曲线（' + esc(res.interconnect.name) + ' · N=' + state.ranks + ' · ' + esc(state.collective.toUpperCase()) + '）</text>' +
        grid +
        '<line x1="' + padL + '" y1="' + (padT + plotH) + '" x2="' + (padL + plotW) + '" y2="' + (padT + plotH) + '" stroke="var(--diag-line)" stroke-width="1.3"/>' +
        '<line x1="' + padL + '" y1="' + padT + '" x2="' + padL + '" y2="' + (padT + plotH) + '" stroke="var(--diag-line)" stroke-width="1.3"/>' +
        crossSvg +
        curLine +
        '<polyline fill="none" stroke="var(--diag-blue-stroke)" stroke-width="2.4" points="' + ringPts.join(' ') + '"/>' +
        '<polyline fill="none" stroke="var(--diag-amber-stroke)" stroke-width="2.2" points="' + treePts.join(' ') + '"/>' +
        (sharpPts.length ? '<polyline fill="none" stroke="var(--diag-green-stroke)" stroke-width="2.5" points="' + sharpPts.join(' ') + '"/>' : '') +
        '<text x="16" y="' + (ovTop - 10) + '" font-size="12.5" font-weight="700" fill="var(--diag-ink)">计算—通信重叠与 SM 占用税（Step ' + fmtMs(ov.stepTimeMs) + ' · 重叠率 ' + fmtPct(ov.overlapEfficiencyPct, 0) + ' · 暴露通信 ' + fmtMs(ov.exposedCommMs) + '）</text>' +
        '<text x="' + (padL - 8) + '" y="' + (ovTop + 15) + '" text-anchor="end" font-size="12.5" fill="var(--diag-ink-muted)">计算流</text>' +
        '<rect x="' + padL + '" y="' + ovTop + '" width="' + plotW + '" height="20" rx="3" fill="var(--diag-slate)" opacity="0.45"/>' +
        '<rect x="' + padL + '" y="' + ovTop + '" width="' + baseCompW.toFixed(1) + '" height="20" rx="3" fill="var(--diag-blue-stroke)"/>' +
        (taxW > 0.5 ? '<rect x="' + (padL + baseCompW).toFixed(1) + '" y="' + ovTop + '" width="' + taxW.toFixed(1) + '" height="20" rx="2" fill="var(--danger)" opacity="0.82"/>' : '') +
        '<text x="' + (padL - 8) + '" y="' + (ovTop + 42) + '" text-anchor="end" font-size="12.5" fill="var(--diag-ink-muted)">通信流</text>' +
        '<rect x="' + padL + '" y="' + (ovTop + 26) + '" width="' + plotW + '" height="20" rx="3" fill="var(--diag-slate)" opacity="0.45"/>' +
        '<rect x="' + padL + '" y="' + (ovTop + 26) + '" width="' + commW.toFixed(1) + '" height="20" rx="3" fill="var(--diag-green-stroke)" opacity="0.88"/>' +
        '<text x="16" y="' + (H - 8) + '" font-size="12.5" fill="var(--diag-ink-muted)">上图：— 蓝 Ring  — 琥珀 Tree' + (sharpPts.length ? '  — 绿 NVLS/SHARP' : '  (当前互联不支持 SHARP)') + ' ｜ 下图：■ 红段 = SM 占用税 (+' + fmtPct(ov.smTaxPct, 0) + ')</text>' +
        '</svg>';
      return wrapSvg(svg, '消息小于交叉点 M* 时延迟项 α 主导（Tree 胜出）；大于 M* 时带宽项 β 主导（Ring 反超）；交换机内聚合 NVLS/SHARP 可直接削减近半流量。');
    }

    function update(forceMsg) {
      sync(!!forceMsg);
      var res = CE.calcCollectiveComm(state);
      var ic = res.interconnect;
      var alg = res.algorithms;
      var ov = res.overlap;
      root.querySelector('[data-out="ic-meta"]').textContent =
        '单向 ' + ic.bwUnidirGBps + ' GB/s · α=' + ic.alphaUs + ' μs · maxDomain=' + ic.maxDomain + (ic.ecmpPenalty < 1 ? (' · ECMP ' + fmtPct(ic.ecmpPenalty * 100, 0)) : '');

      var a2a = res.alltoall;
      var a2aList = [a2a.deepepIbgda, a2a.ucclEp, a2a.ncclA2a, a2a.rocev2Ecmp];
      var isA2a = state.collective === 'alltoall';
      var isRocev2EcmpFabric = (ic.id === 'rocev2_400g_ecmp' || (ic.ecmpPenalty && ic.ecmpPenalty < 0.70));
      var activeA2a = state.commBackend === 'deepep_ibgda'
        ? a2a.deepepIbgda
        : (state.commBackend === 'uccl_ep'
          ? a2a.ucclEp
          : (isRocev2EcmpFabric ? a2a.rocev2Ecmp : a2a.ncclA2a));
      var sharpVal = alg.sharp ? fmtUs(alg.sharp.latencyUs) : '不支持 SHARP';
      var sharpSub = alg.sharp
        ? (isA2a
          ? ('SHARP 仅加速规约原语 · Tree ' + fmtNum(alg.tree.latencyUs, 1) + ' μs')
          : ('SHARP BusBW ' + fmtNum(alg.sharp.busBwGBs, 1) + ' GB/s · Tree ' + fmtNum(alg.tree.latencyUs, 1) + ' μs'))
        : ('Tree ' + fmtUs(alg.tree.latencyUs) + ' · BusBW ' + fmtNum(alg.tree.busBwGBs, 1) + ' GB/s');

      var crossLabel = isA2a ? 'Ring–Tree 交叉点 M* (规约对照)' : 'Ring–Tree 交叉点 M*';
      var crossVal = (state.ranks > 1 && res.crossoverMB !== null)
        ? (fmtNum(res.crossoverMB, 2) + ' MB')
        : '—';
      var crossSub;
      if (state.ranks <= 1) {
        crossSub = '单卡无集合通信';
      } else if (isA2a) {
        crossSub = res.crossoverMB === null
          ? (state.messageMB <= 0
            ? 'All-to-All 不经 Ring/Tree · 零消息负载 (Ring = Tree)'
            : 'All-to-All 不经 Ring/Tree · N=2 规约参考')
          : 'All-to-All 不经 Ring/Tree · 规约参考';
      } else if (res.crossoverMB === null) {
        crossSub = state.messageMB <= 0 ? '零消息负载 (Ring = Tree)' : 'N=2 时 Ring 全消息段更优';
      } else {
        crossSub = state.messageMB < res.crossoverMB ? '当前小消息区 (Tree 更快)' : '当前大消息区 (Ring 更优)';
      }

      slotMetrics.innerHTML = renderMetricsStrip([
        {
          label: isA2a ? ('All-to-All 活跃延迟 (' + activeA2a.label + ')') : 'Ring 延迟与有效 BusBW',
          value: isA2a ? fmtUs(activeA2a.latencyUs) : fmtUs(alg.ring.latencyUs),
          sub: isA2a
            ? ((a2a.interNodeFraction === 0 ? '机内直连 (0 跨机)' : ('BusBW ' + fmtNum(activeA2a.busBwGBs, 2) + ' GB/s')) + ' · Ring 对照 ' + fmtUs(alg.ring.latencyUs))
            : ('BusBW ' + fmtNum(alg.ring.busBwGBs, 2) + ' GB/s · AlgBW ' + fmtNum(alg.ring.algBwGBs, 1)),
          tone: 'info',
          attr: 'data-metric="comm-ring"'
        },
        {
          label: isA2a
            ? (alg.sharp ? 'NVLS / SHARP 对照 (规约原语)' : 'Tree 聚合对照 (无 SHARP)')
            : (alg.sharp ? 'NVLS / SHARP 聚合延迟' : 'Tree 聚合延迟 (无 SHARP)'),
          value: sharpVal,
          sub: sharpSub,
          tone: alg.sharp ? 'ok' : 'warn',
          attr: 'data-metric="comm-sharp"'
        },
        {
          label: crossLabel,
          value: crossVal,
          sub: crossSub,
          tone: 'info',
          attr: 'data-metric="comm-crossover"'
        },
        {
          label: '有效计算窗口 / 重叠率',
          value: fmtMs(ov.effectiveComputeMs) + ' / ' + fmtPct(ov.overlapEfficiencyPct, 0),
          sub: 'SM 税 ' + fmtPct(ov.smTaxPct, 0) + ' · 暴露通信 ' + fmtMs(ov.exposedCommMs),
          tone: ov.exposedCommMs <= 0.01 ? 'ok' : 'warn',
          attr: 'data-metric="comm-overlap"'
        }
      ]);

      slotViz.innerHTML = buildCommSvg(res);

      var collRows =
        '<tr><td>Ring</td><td class="num">' + fmtNum(alg.ring.latencyUs, 2) + ' μs</td><td class="num">' + fmtNum(alg.ring.algBwGBs, 2) + ' GB/s</td><td class="num">' + fmtNum(alg.ring.busBwGBs, 2) + ' GB/s</td><td>大消息带宽最优，步数 O(N)</td></tr>' +
        '<tr><td>Double Binary Tree</td><td class="num">' + fmtNum(alg.tree.latencyUs, 2) + ' μs</td><td class="num">' + fmtNum(alg.tree.algBwGBs, 2) + ' GB/s</td><td class="num">' + fmtNum(alg.tree.busBwGBs, 2) + ' GB/s</td><td>小消息 O(log N) 低延迟</td></tr>' +
        '<tr><td>NVLS / SHARP (网内聚合)</td><td class="num">' + (alg.sharp ? (fmtNum(alg.sharp.latencyUs, 2) + ' μs') : '不支持') + '</td><td class="num">' + (alg.sharp ? (fmtNum(alg.sharp.algBwGBs, 2) + ' GB/s') : '—') + '</td><td class="num">' + (alg.sharp ? (fmtNum(alg.sharp.busBwGBs, 2) + ' GB/s') : '—') + '</td><td>' + (alg.sharp ? '交换机内规约，流量减半' : '仅 NVSwitch / InfiniBand 支持') + '</td></tr>';

      var a2aRows = a2aList.map(function (tr) {
        var bwCell = a2a.interNodeFraction === 0 ? '机内直连 (0 跨机)' : (fmtNum(tr.busBwGBs, 2) + ' GB/s');
        return '<tr><td>' + esc(tr.label) + '</td><td class="num">' + fmtNum(tr.latencyUs, 2) + ' μs</td><td class="num">' + bwCell + '</td><td class="num">' + tr.smTaxPct + '%</td></tr>';
      }).join('');

      slotTable.innerHTML =
        '<div class="data-table-wrap" style="margin:12px 0 6px;">' +
          '<table class="data-table">' +
            '<thead><tr><th>集合算法 (' + esc(state.collective.toUpperCase()) + ')</th><th class="num">端到端延迟</th><th class="num">AlgBW</th><th class="num">BusBW</th><th>特征</th></tr></thead>' +
            '<tbody>' + collRows + '</tbody>' +
          '</table>' +
        '</div>' +
        '<div class="data-table-wrap" style="margin:10px 0 6px;">' +
          '<table class="data-table">' +
            '<thead><tr><th>MoE All-to-All 传输后端 (跨机比例 ' + fmtPct(a2a.interNodeFraction * 100, 1) + ')</th><th class="num">延迟 (μs)</th><th class="num">有效 BusBW</th><th class="num">SM 占用税</th></tr></thead>' +
            '<tbody>' + a2aRows + '</tbody>' +
          '</table>' +
        '</div>';

      slotWarnings.innerHTML = renderWarnings(res.warnings);
    }

    function onEvent(ev) {
      var t = ev.target;
      if (!t) return;
      if (ev.type === 'click') {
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
          update(true);
        }
        return;
      }
      var ctrl = t.getAttribute('data-control');
      if (!ctrl) return;
      if (ctrl === 'collective' || ctrl === 'interconnect' || ctrl === 'commBackend') {
        if (t.value === state[ctrl]) return;
        state[ctrl] = t.value;
        update(false);
        return;
      }
      if (ctrl === 'messageMB') {
        var raw = String(t.value === null || t.value === undefined ? '' : t.value).trim();
        if (ev.type === 'input' && raw === '') return;
        var num = raw === '' ? NaN : Number(raw);
        if (isFinite(num)) state.messageMB = Math.max(0, Math.min(4096, num));
        update(ev.type === 'change' || ev.type === 'focusout');
        return;
      }
      var v = Number(t.value);
      if (isFinite(v)) {
        if (v === state[ctrl]) return;
        state[ctrl] = v;
        update(false);
      }
    }

    root.addEventListener('click', onEvent);
    root.addEventListener('input', onEvent);
    root.addEventListener('change', onEvent);
    root.addEventListener('focusout', onEvent);
    update(true);

    var cleaned = false;
    return function cleanupCalc8() {
      if (cleaned) return;
      cleaned = true;
      root.removeEventListener('click', onEvent);
      root.removeEventListener('input', onEvent);
      root.removeEventListener('change', onEvent);
      root.removeEventListener('focusout', onEvent);
    };
  }

  /* ========================================================================
     LAB 9: calc-9 — Agent Reliability (pass^k), XGrammar & Judge Calibration
     ======================================================================== */
  function mountCalc9(container, opts) {
    var uid = nextUid();
    var options = opts || {};
    var inHub = options.chapterId === 'labs';
    var state = {
      subtab: 'reliability',
      stepSemanticAcc: 0.98,
      stepSyntaxErr: 0.008,
      constrainedDecoding: false,
      stepsPerTask: 15,
      trialsK: 5,
      costPerRun: 0.25,
      targetSla: 0.90,
      tp: 72,
      fp: 18,
      fn: 8,
      tn: 102,
      unlabeledJudgePassRate: 0.55
    };

    container.innerHTML =
      '<div class="lab-card" data-lab-widget="calc-9">' +
        '<div class="lab-header">' +
          '<p class="lab-title"><span class="lab-badge">LAB 9</span><span>Agent 可靠性（pass^k）、XGrammar 消融与 Judge 校准实验室</span></p>' +
          '<div class="lab-presets">' + renderHeaderLink('calc-9', 'c6', inHub) + '</div>' +
        '</div>' +
        renderDisclaimerBar('9A 多步复合衰减与 XGrammar 语法消融 · 9B Cohen’s κ 与 Rogan–Gladen 真实通过率校准') +
        '<div class="lab-subtabs" role="tablist" aria-label="Agent 评估实验室子模块" data-role="calc9-tablist" style="display:flex;flex-wrap:wrap;gap:6px;padding:10px 18px;border-bottom:1px solid var(--border);background:var(--surface-2);">' +
          '<button type="button" role="tab" class="lab-btn is-active" id="' + uid + '-t-rel" data-subtab="reliability" aria-selected="true" aria-controls="' + uid + '-panel" tabindex="0" style="height:auto;min-height:30px;padding:4px 10px;line-height:1.35;text-align:left;">9A: pass^k 与 XGrammar 约束解码</button>' +
          '<button type="button" role="tab" class="lab-btn" id="' + uid + '-t-judge" data-subtab="judge" aria-selected="false" aria-controls="' + uid + '-panel" tabindex="-1" style="height:auto;min-height:30px;padding:4px 10px;line-height:1.35;text-align:left;">9B: Judge 校准 (Cohen’s κ / Rogan–Gladen)</button>' +
        '</div>' +
        '<div id="' + uid + '-panel" role="tabpanel" aria-labelledby="' + uid + '-t-rel">' +
          '<div class="lab-controls" data-slot="controls"></div>' +
          '<div data-slot="metrics"></div>' +
          '<div class="lab-viz" data-slot="viz"></div>' +
          '<div style="padding:0 18px 14px;background:var(--surface);" data-slot="table"></div>' +
          '<div class="lab-warnings" data-slot="warnings"></div>' +
        '</div>' +
      '</div>';

    var root = container.querySelector('.lab-card');
    var tablistEl = root.querySelector('[data-role="calc9-tablist"]');
    var panelEl = root.querySelector('#' + uid + '-panel');
    var slotControls = root.querySelector('[data-slot="controls"]');
    var slotMetrics = root.querySelector('[data-slot="metrics"]');
    var slotViz = root.querySelector('[data-slot="viz"]');
    var slotTable = root.querySelector('[data-slot="table"]');
    var slotWarnings = root.querySelector('[data-slot="warnings"]');
    var subtabIdMap = { reliability: uid + '-t-rel', judge: uid + '-t-judge' };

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

      if (state.subtab === 'reliability') {
        slotControls.innerHTML =
          '<div class="lab-field" style="grid-column:1 / -1;">' +
            '<div class="lab-field-head"><span>约束解码开关与典型可靠性预设</span><span class="lab-value" data-out="rel-tag"></span></div>' +
            '<div class="lab-presets" style="align-items:center;">' +
              '<label style="display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border:1px solid var(--border);border-radius:var(--radius-sm);background:var(--surface-2);font-size:12.5px;font-weight:600;color:var(--text);cursor:pointer;">' +
                '<input id="' + uid + '-xgrammar" type="checkbox" data-control="constrainedDecoding"' + (state.constrainedDecoding ? ' checked' : '') + '>' +
                '<span>开启 XGrammar 约束解码 (Constrained Decoding · p_syn → 0)</span>' +
              '</label>' +
              '<button type="button" class="lab-btn" data-preset="rel_xgrammar" style="height:auto;min-height:30px;padding:4px 10px;line-height:1.35;text-align:left;">15步工具链消融 (98% 语义 · 0.8% 语法错)</button>' +
              '<button type="button" class="lab-btn" data-preset="rel_tau" style="height:auto;min-height:30px;padding:4px 10px;line-height:1.35;text-align:left;">τ-bench 经典对比 (p=80%, k=5)</button>' +
            '</div>' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-psem">单步语义准确率 p_sem</label><span class="lab-value" data-out="stepSemanticAcc">' + fmtPct(state.stepSemanticAcc * 100, 1) + '</span></div>' +
            '<input id="' + uid + '-psem" type="range" min="0.70" max="1.00" step="0.005" value="' + state.stepSemanticAcc + '" data-control="stepSemanticAcc">' +
          '</div>' +
          '<div class="lab-field' + (state.constrainedDecoding ? ' is-inactive' : '') + '">' +
            '<div class="lab-field-head"><label for="' + uid + '-psyn">单步语法/Schema 错误率 p_syn</label><span class="lab-value" data-out="stepSyntaxErr">' + fmtPct(state.stepSyntaxErr * 100, 2) + (state.constrainedDecoding ? ' · 已消除' : '') + '</span></div>' +
            '<input id="' + uid + '-psyn" type="range" min="0.000" max="0.050" step="0.001" value="' + state.stepSyntaxErr + '" data-control="stepSyntaxErr"' + (state.constrainedDecoding ? ' disabled' : '') + '>' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-steps">任务步骤数 N</label><span class="lab-value" data-out="stepsPerTask">' + state.stepsPerTask + '</span></div>' +
            '<input id="' + uid + '-steps" type="range" min="1" max="50" step="1" value="' + state.stepsPerTask + '" data-control="stepsPerTask">' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-k">连续试验次数 k</label><span class="lab-value" data-out="trialsK">' + state.trialsK + '</span></div>' +
            '<input id="' + uid + '-k" type="range" min="1" max="20" step="1" value="' + state.trialsK + '" data-control="trialsK">' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-cost">单次运行成本 ($/run)</label><span class="lab-value" data-out="costPerRun">' + fmtUsd(state.costPerRun, 2) + '</span></div>' +
            '<input id="' + uid + '-cost" type="range" min="0.05" max="2.00" step="0.05" value="' + state.costPerRun + '" data-control="costPerRun">' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-sla">目标可靠性 SLA</label><span class="lab-value" data-out="targetSla">' + fmtPct(state.targetSla * 100, 0) + '</span></div>' +
            '<input id="' + uid + '-sla" type="range" min="0.50" max="0.99" step="0.01" value="' + state.targetSla + '" data-control="targetSla">' +
          '</div>';
      } else {
        slotControls.innerHTML =
          '<div class="lab-field" style="grid-column:1 / -1;">' +
            '<div class="lab-field-head"><span>2×2 人工金标混淆矩阵预设</span><span class="lab-value" data-out="judge-tag"></span></div>' +
            '<div class="lab-presets">' +
              '<button type="button" class="lab-btn" data-preset="judge_normal" style="height:auto;min-height:30px;padding:4px 10px;line-height:1.35;text-align:left;">生产校准样本 (72/18/8/102 · κ=0.73)</button>' +
              '<button type="button" class="lab-btn" data-preset="judge_singularity" style="height:auto;min-height:30px;padding:4px 10px;line-height:1.35;text-align:left;">随机判别奇点 (50/50/50/50 · Sens+Spec=1)</button>' +
              '<button type="button" class="lab-btn" data-preset="judge_imbalanced" style="height:auto;min-height:30px;padding:4px 10px;line-height:1.35;text-align:left;">类别失衡陷阱 (95/5/0/0 · κ=0)</button>' +
            '</div>' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-tp">TP (True Positive · 真阳)</label></div>' +
            '<input id="' + uid + '-tp" type="number" min="0" max="10000" step="1" value="' + state.tp + '" data-control="tp">' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-fp">FP (False Positive · 误报)</label></div>' +
            '<input id="' + uid + '-fp" type="number" min="0" max="10000" step="1" value="' + state.fp + '" data-control="fp">' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-fn">FN (False Negative · 漏报)</label></div>' +
            '<input id="' + uid + '-fn" type="number" min="0" max="10000" step="1" value="' + state.fn + '" data-control="fn">' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-tn">TN (True Negative · 真阴)</label></div>' +
            '<input id="' + uid + '-tn" type="number" min="0" max="10000" step="1" value="' + state.tn + '" data-control="tn">' +
          '</div>' +
          '<div class="lab-field" style="grid-column:1 / -1;">' +
            '<div class="lab-field-head"><label for="' + uid + '-pjudge">未标注生产集 Judge 原始通过率 p_judge</label><span class="lab-value" data-out="unlabeledJudgePassRate">' + fmtPct(state.unlabeledJudgePassRate * 100, 1) + '</span></div>' +
            '<input id="' + uid + '-pjudge" type="range" min="0.00" max="1.00" step="0.01" value="' + state.unlabeledJudgePassRate + '" data-control="unlabeledJudgePassRate">' +
          '</div>';
      }
    }

    function fmtLift(v) {
      if (!isFinite(v)) return '—';
      if (v >= 1e12) return '>10¹²×';
      if (v >= 1e6) return v.toExponential(1) + '×';
      return fmtNum(v, 2) + '×';
    }

    function syncControlsForTab(presetId) {
      if (state.subtab === 'reliability') {
        var chk = slotControls.querySelector('[data-control="constrainedDecoding"]');
        if (!chk) {
          renderControlsForTab();
          if (presetId) {
            var pBtn = slotControls.querySelector('[data-preset="' + presetId + '"]');
            if (pBtn && typeof pBtn.focus === 'function') {
              try { pBtn.focus({ preventScroll: true }); } catch (_e) { pBtn.focus(); }
            }
          }
          return;
        }
        chk.checked = Boolean(state.constrainedDecoding);
        var relKeys = ['stepSemanticAcc', 'stepSyntaxErr', 'stepsPerTask', 'trialsK', 'costPerRun', 'targetSla'];
        for (var ri = 0; ri < relKeys.length; ri++) {
          var rk = relKeys[ri];
          var el = slotControls.querySelector('[data-control="' + rk + '"]');
          if (el) el.value = String(state[rk]);
        }
        var synEl = slotControls.querySelector('[data-control="stepSyntaxErr"]');
        if (synEl) {
          synEl.disabled = Boolean(state.constrainedDecoding);
          var synField = synEl.closest ? synEl.closest('.lab-field') : synEl.parentElement;
          if (synField) synField.classList.toggle('is-inactive', Boolean(state.constrainedDecoding));
        }
        var outMap = {
          stepSemanticAcc: fmtPct(state.stepSemanticAcc * 100, 1),
          stepSyntaxErr: fmtPct(state.stepSyntaxErr * 100, 2) + (state.constrainedDecoding ? ' · 已消除' : ''),
          stepsPerTask: String(state.stepsPerTask),
          trialsK: String(state.trialsK),
          costPerRun: fmtUsd(state.costPerRun, 2),
          targetSla: fmtPct(state.targetSla * 100, 0)
        };
        for (var ok in outMap) {
          if (Object.prototype.hasOwnProperty.call(outMap, ok)) {
            var oEl = slotControls.querySelector('[data-out="' + ok + '"]');
            if (oEl) oEl.textContent = outMap[ok];
          }
        }
      } else {
        var tpEl = slotControls.querySelector('[data-control="tp"]');
        if (!tpEl) {
          renderControlsForTab();
          if (presetId) {
            var jBtn = slotControls.querySelector('[data-preset="' + presetId + '"]');
            if (jBtn && typeof jBtn.focus === 'function') {
              try { jBtn.focus({ preventScroll: true }); } catch (_e2) { jBtn.focus(); }
            }
          }
          return;
        }
        var judgeKeys = ['tp', 'fp', 'fn', 'tn', 'unlabeledJudgePassRate'];
        for (var ji = 0; ji < judgeKeys.length; ji++) {
          var jk = judgeKeys[ji];
          var jEl = slotControls.querySelector('[data-control="' + jk + '"]');
          if (jEl) jEl.value = String(state[jk]);
        }
        var pjOut = slotControls.querySelector('[data-out="unlabeledJudgePassRate"]');
        if (pjOut) pjOut.textContent = fmtPct(state.unlabeledJudgePassRate * 100, 1);
      }
    }

    function buildReliabilitySvg(res) {
      var W = 680;
      var H = 264;
      var padL = 56, padR = 24, padT = 36, padB = 54;
      var plotW = W - padL - padR;
      var plotH = H - padT - padB;
      var curve = res.reliability.curve || [];

      function xOf(k) { return padL + ((k - 1) / 19) * plotW; }
      function yOf(pct) { return padT + plotH - (Math.max(0, Math.min(100, pct)) / 100) * plotH; }

      var grid = '';
      var yTicks = [0, 25, 50, 75, 100];
      for (var yi = 0; yi < yTicks.length; yi++) {
        var gy = yOf(yTicks[yi]);
        grid += '<line x1="' + padL + '" y1="' + gy.toFixed(1) + '" x2="' + (padL + plotW) + '" y2="' + gy.toFixed(1) + '" stroke="var(--border)" stroke-width="1"/>' +
          '<text x="' + (padL - 8) + '" y="' + (gy + 4).toFixed(1) + '" text-anchor="end" font-size="12.5" fill="var(--diag-ink-muted)">' + yTicks[yi] + '%</text>';
      }
      var xTicks = [1, 5, 10, 15, 20];
      for (var xi = 0; xi < xTicks.length; xi++) {
        var gx = xOf(xTicks[xi]);
        grid += '<line x1="' + gx.toFixed(1) + '" y1="' + padT + '" x2="' + gx.toFixed(1) + '" y2="' + (padT + plotH) + '" stroke="var(--border)" stroke-width="1"/>' +
          '<text x="' + gx.toFixed(1) + '" y="' + (padT + plotH + 18) + '" text-anchor="middle" font-size="12.5" fill="var(--diag-ink-muted)">k=' + xTicks[xi] + '</text>';
      }

      var atPts = [], conPts = [], unconPts = [];
      for (var i = 0; i < curve.length; i++) {
        var pt = curve[i];
        var px = xOf(pt.k).toFixed(1);
        atPts.push(px + ',' + yOf(pt.passAtKPct).toFixed(1));
        conPts.push(px + ',' + yOf(pt.conPassPowKPct).toFixed(1));
        unconPts.push(px + ',' + yOf(pt.unconPassPowKPct).toFixed(1));
      }

      var curK = Math.max(1, Math.min(20, state.trialsK));
      var curX = xOf(curK);
      var rel = res.reliability;
      var curFlip = curX > (padL + plotW - 170);

      var svg = '<svg class="tech-diagram" viewBox="0 0 ' + W + ' ' + H + '" style="min-width:620px;" role="img" aria-label="Agent 多步任务 pass@k 与 pass^k 随试验次数 k 演进曲线及 XGrammar 消融对比图">' +
        '<rect x="0" y="0" width="' + W + '" height="' + H + '" fill="var(--diag-bg)"/>' +
        '<text x="16" y="22" font-size="13" font-weight="700" fill="var(--diag-ink)">pass@k vs pass^k 可靠性衰减曲线（N=' + state.stepsPerTask + ' 步 · p_sem=' + fmtPct(state.stepSemanticAcc * 100, 1) + ' · p_syn=' + fmtPct(state.stepSyntaxErr * 100, 2) + '）</text>' +
        grid +
        '<line x1="' + padL + '" y1="' + (padT + plotH) + '" x2="' + (padL + plotW) + '" y2="' + (padT + plotH) + '" stroke="var(--diag-line)" stroke-width="1.3"/>' +
        '<line x1="' + padL + '" y1="' + padT + '" x2="' + padL + '" y2="' + (padT + plotH) + '" stroke="var(--diag-line)" stroke-width="1.3"/>' +
        '<polyline fill="none" stroke="var(--diag-blue-stroke)" stroke-width="2.4" points="' + atPts.join(' ') + '"/>' +
        '<polyline fill="none" stroke="var(--diag-green-stroke)" stroke-width="2.6" points="' + conPts.join(' ') + '"/>' +
        '<polyline fill="none" stroke="var(--diag-coral-stroke)" stroke-width="2.2" stroke-dasharray="5,3" points="' + unconPts.join(' ') + '"/>' +
        '<line x1="' + curX.toFixed(1) + '" y1="' + padT + '" x2="' + curX.toFixed(1) + '" y2="' + (padT + plotH) + '" stroke="var(--diag-amber-stroke)" stroke-width="1.5" stroke-dasharray="4,3"/>' +
        '<circle cx="' + curX.toFixed(1) + '" cy="' + yOf(rel.active.passAtKPct).toFixed(1) + '" r="4.5" fill="var(--diag-blue-stroke)"/>' +
        '<circle cx="' + curX.toFixed(1) + '" cy="' + yOf(rel.active.passPowKPct).toFixed(1) + '" r="5" fill="' + (state.constrainedDecoding ? 'var(--diag-green-stroke)' : 'var(--diag-coral-stroke)') + '"/>' +
        '<text x="' + (curFlip ? (curX - 8) : (curX + 8)).toFixed(1) + '" y="' + (padT + 16) + '" text-anchor="' + (curFlip ? 'end' : 'start') + '" font-size="12.5" font-weight="700" fill="var(--warn)">k=' + state.trialsK + ' · pass^k=' + fmtPct(rel.active.passPowKPct, 2) + '</text>' +
        '<text x="' + (padL + plotW / 2).toFixed(1) + '" y="' + (padT + plotH + 34) + '" text-anchor="middle" font-size="12.5" fill="var(--diag-ink)">独立试验次数 k</text>' +
        '<text x="16" y="' + (H - 5) + '" font-size="12.5" fill="var(--diag-ink-muted)">— 蓝 pass@k（上限）  — 绿 pass^k（XGrammar 约束）  ┄ 珊瑚 pass^k（无约束）</text>' +
        '</svg>';
      var liftNote = state.stepSyntaxErr > 0
        ? ('消除当前 ' + fmtPct(state.stepSyntaxErr * 100, 2) + ' 单步语法错可在 ' + state.stepsPerTask + ' 步×' + state.trialsK + ' 试下带来 ' + fmtLift(rel.xgrammarPassPowLift) + ' 的 pass^k 跃升。')
        : ('当前单步语法错 p_syn = 0.00%（' + state.stepsPerTask + ' 步×' + state.trialsK + ' 试），pass^k 增益为 1.00×。');
      return wrapSvg(svg, '高 pass@k 只代表“至少蒙对一次”的探索上限；生产 Agent 必须盯紧 pass^k，' + liftNote);
    }

    function buildJudgeSvg(j) {
      var W = 680;
      var H = 248;
      var leftX = 204, barW = 308;
      var items = [
        { label: '原始一致率 p_o', valPct: j.poPct, color: 'var(--diag-blue-stroke)', text: fmtPct(j.poPct, 2) },
        { label: '偶然一致率 p_e', valPct: j.pePct, color: 'var(--diag-line)', text: fmtPct(j.pePct, 2) },
        { label: 'Cohen’s κ (校正一致)', valPct: Math.max(0, j.kappa * 100), color: j.kappa >= 0.6 ? 'var(--diag-green-stroke)' : (j.kappa >= 0.4 ? 'var(--diag-amber-stroke)' : 'var(--danger)'), text: fmtNum(j.kappa, 4) },
        { label: 'Judge 原始通过率 p_judge', valPct: j.unlabeledJudgePassRatePct, color: 'var(--diag-amber-stroke)', text: fmtPct(j.unlabeledJudgePassRatePct, 2) },
        { label: 'Rogan–Gladen 真实率 θ_corr', valPct: j.thetaCorrPct, color: j.roganGladenSingularity ? 'var(--danger)' : 'var(--diag-green-stroke)', text: fmtPct(j.thetaCorrPct, 2) + (j.roganGladenSingularity ? ' (奇点回退)' : '') }
      ];

      var rows = '';
      for (var i = 0; i < items.length; i++) {
        var it = items[i];
        var y = 44 + i * 36;
        var w = Math.max(4, (Math.max(0, Math.min(100, it.valPct)) / 100) * barW);
        rows +=
          '<text x="16" y="' + (y + 16) + '" font-size="12.5" font-weight="600" fill="var(--diag-ink)">' + esc(it.label) + '</text>' +
          '<rect x="' + leftX + '" y="' + y + '" width="' + barW + '" height="22" rx="3" fill="var(--diag-slate)" opacity="0.45"/>' +
          '<rect x="' + leftX + '" y="' + y + '" width="' + w.toFixed(1) + '" height="22" rx="3" fill="' + it.color + '" opacity="0.88"/>' +
          '<text x="664" y="' + (y + 16) + '" text-anchor="end" font-size="12.5" font-family="var(--font-mono)" fill="var(--diag-ink)">' + esc(it.text) + '</text>';
      }

      var k60X = leftX + 0.6 * barW;
      var k80X = leftX + 0.8 * barW;
      var svg = '<svg class="tech-diagram" viewBox="0 0 ' + W + ' ' + H + '" style="min-width:620px;" role="img" aria-label="LLM-as-a-Judge 校准对比图：展示 p_o、p_e、Cohen kappa 与 Rogan-Gladen 真实通过率">' +
        '<rect x="0" y="0" width="' + W + '" height="' + H + '" fill="var(--diag-bg)"/>' +
        '<text x="16" y="24" font-size="13" font-weight="700" fill="var(--diag-ink)">LLM-as-a-Judge 校准剖面（N=' + j.confusionMatrix.total + ' · Sens=' + fmtPct(j.sensitivityPct, 1) + ' · Spec=' + fmtPct(j.specificityPct, 1) + '）</text>' +
        rows +
        '<line x1="' + k60X.toFixed(1) + '" y1="40" x2="' + k60X.toFixed(1) + '" y2="216" stroke="var(--diag-amber-stroke)" stroke-width="1.2" stroke-dasharray="4,3"/>' +
        '<line x1="' + k80X.toFixed(1) + '" y1="40" x2="' + k80X.toFixed(1) + '" y2="216" stroke="var(--diag-green-stroke)" stroke-width="1.2" stroke-dasharray="4,3"/>' +
        '<text x="16" y="' + (H - 8) + '" font-size="12.5" fill="var(--diag-ink-muted)">虚线阈值：κ=0.60（CI 准入门槛） · κ=0.80（高一致性） ｜ Youden J = Sens + Spec - 1 = ' + fmtNum(j.youdenJ, 3) + '</text>' +
        '</svg>';
      return wrapSvg(svg, '仅看原始一致率 p_o 在类别不均衡时会严重虚高；Rogan–Gladen 公式利用金标敏感度与特异度反演未标注生产集的真实通过率 θ_corr。');
    }

    function update() {
      var res = CE.calcAgentReliabilityAndEval(state);

      if (state.subtab === 'reliability') {
        var rel = res.reliability;
        var act = rel.active;
        var tagEl = slotControls.querySelector('[data-out="rel-tag"]');
        if (tagEl) tagEl.textContent = (state.constrainedDecoding ? 'XGrammar 开启 (p_syn=0)' : '无约束解码') + ' · N=' + state.stepsPerTask + ', k=' + state.trialsK;

        slotMetrics.innerHTML = renderMetricsStrip([
          {
            label: '单次任务成功率 p_task',
            value: fmtPct(act.pTaskPct, 2),
            sub: '无约束 ' + fmtPct(rel.unconstrained.pTaskPct, 2) + ' → 约束 ' + fmtPct(rel.constrained.pTaskPct, 2),
            tone: act.pTask >= 0.7 ? 'ok' : 'warn',
            attr: 'data-metric="rel-ptask"'
          },
          {
            label: '探索上限 pass@' + state.trialsK,
            value: fmtPct(act.passAtKPct, 2),
            sub: '至少 1 次成功概率 (Demo 指标)',
            tone: 'info',
            attr: 'data-metric="rel-passat"'
          },
          {
            label: '生产一致性 pass^' + state.trialsK,
            value: fmtPct(act.passPowKPct, 2),
            sub: 'XGrammar 增益 ' + fmtLift(rel.xgrammarPassPowLift) + ' (' + fmtPct(rel.unconstrained.passPowKPct, 2) + '→' + fmtPct(rel.constrained.passPowKPct, 2) + ')',
            tone: act.passPowK >= 0.5 ? 'ok' : 'danger',
            attr: 'data-metric="rel-passpow"'
          },
          {
            label: fmtPct(state.targetSla * 100, 0) + ' SLA 所需单步准确率',
            value: fmtPct(rel.pStepReqPct, 2),
            sub: '首次成功期望成本 ' + fmtUsd(rel.expectedCostFirstSuccess, 3),
            tone: 'info',
            attr: 'data-metric="rel-req"'
          }
        ]);

        slotViz.innerHTML = buildReliabilitySvg(res);
        slotTable.innerHTML =
          '<div class="data-table-wrap" style="margin:12px 0 6px;">' +
            '<table class="data-table">' +
              '<thead><tr><th>解码模式 (N=' + state.stepsPerTask + ' 步, k=' + state.trialsK + ')</th><th class="num">单步有效率</th><th class="num">单次 p_task</th><th class="num">pass@' + state.trialsK + '</th><th class="num">pass^' + state.trialsK + '</th></tr></thead>' +
              '<tbody>' +
                '<tr' + (!state.constrainedDecoding ? ' style="background:var(--accent-soft);font-weight:600;"' : '') + '><td>无约束自由解码 (Unconstrained)</td><td class="num">' + fmtPct(state.stepSemanticAcc * (1 - state.stepSyntaxErr) * 100, 2) + '</td><td class="num">' + fmtPct(rel.unconstrained.pTaskPct, 2) + '</td><td class="num">' + fmtPct(rel.unconstrained.passAtKPct, 2) + '</td><td class="num">' + fmtPct(rel.unconstrained.passPowKPct, 2) + '</td></tr>' +
                '<tr' + (state.constrainedDecoding ? ' style="background:var(--accent-soft);font-weight:600;"' : '') + '><td>XGrammar 约束解码 (p_syn = 0)</td><td class="num">' + fmtPct(state.stepSemanticAcc * 100, 2) + '</td><td class="num">' + fmtPct(rel.constrained.pTaskPct, 2) + '</td><td class="num">' + fmtPct(rel.constrained.passAtKPct, 2) + '</td><td class="num" style="color:var(--ok);font-weight:700;">' + fmtPct(rel.constrained.passPowKPct, 2) + ' (' + fmtLift(rel.xgrammarPassPowLift) + ')</td></tr>' +
              '</tbody>' +
            '</table>' +
          '</div>';
      } else {
        var j = res.judge;
        var tierMap = {
          invalid: '不可用 (<0.40)',
          triage: '仅辅助分流 (0.40–0.60)',
          ci_gate: 'CI 门禁可用 (0.60–0.80)',
          high_agreement: '高一致性 (≥0.80)'
        };
        var jTag = slotControls.querySelector('[data-out="judge-tag"]');
        if (jTag) jTag.textContent = 'N=' + j.confusionMatrix.total + ' · ' + (tierMap[j.kappaTier] || j.kappaTier);

        slotMetrics.innerHTML = renderMetricsStrip([
          {
            label: '观察一致率 p_o / 偶然 p_e',
            value: fmtPct(j.poPct, 2),
            sub: '偶然一致 p_e = ' + fmtPct(j.pePct, 2),
            tone: 'info',
            attr: 'data-metric="judge-po"'
          },
          {
            label: 'Cohen’s κ 校准一致性',
            value: fmtNum(j.kappa, 4),
            sub: tierMap[j.kappaTier] || j.kappaTier,
            tone: j.kappa >= 0.60 ? 'ok' : (j.kappa >= 0.40 ? 'warn' : 'danger'),
            attr: 'data-metric="judge-kappa"'
          },
          {
            label: '敏感度 Sens / 特异度 Spec',
            value: fmtPct(j.sensitivityPct, 1) + ' / ' + fmtPct(j.specificityPct, 1),
            sub: 'Youden J = ' + fmtNum(j.youdenJ, 3),
            tone: j.youdenJ > 0.4 ? 'ok' : 'danger',
            attr: 'data-metric="judge-sens-spec"'
          },
          {
            label: 'Rogan–Gladen 真实率 θ_corr',
            value: fmtPct(j.thetaCorrPct, 2),
            sub: '原始 p_judge=' + fmtPct(j.unlabeledJudgePassRatePct, 1) + (j.roganGladenSingularity ? ' · 奇点回退' : ' · 去偏校正'),
            tone: j.roganGladenSingularity ? 'danger' : 'ok',
            attr: 'data-metric="judge-rogan"'
          }
        ]);

        slotViz.innerHTML = buildJudgeSvg(j);
        slotTable.innerHTML =
          '<div class="lab-confusion-grid">' +
            '<div class="lab-confusion-cell is-ok"><strong>TP (真阳)</strong> = ' + j.confusionMatrix.tp + ' · Judge=Pass &amp; Gold=Pass</div>' +
            '<div class="lab-confusion-cell is-danger"><strong>FP (误报)</strong> = ' + j.confusionMatrix.fp + ' · Judge=Pass &amp; Gold=Fail</div>' +
            '<div class="lab-confusion-cell is-warn"><strong>FN (漏报)</strong> = ' + j.confusionMatrix.fn + ' · Judge=Fail &amp; Gold=Pass</div>' +
            '<div class="lab-confusion-cell is-ok"><strong>TN (真阴)</strong> = ' + j.confusionMatrix.tn + ' · Judge=Fail &amp; Gold=Fail</div>' +
          '</div>' +
          '<div class="lab-gauge-bar" aria-hidden="true">' +
            '<div style="background:var(--danger);opacity:0.75;"></div>' +
            '<div style="background:var(--warn);opacity:0.75;"></div>' +
            '<div style="background:var(--accent);opacity:0.75;"></div>' +
            '<div style="background:var(--ok);opacity:0.82;"></div>' +
          '</div>' +
          '<p class="table-note">κ 工程分档：&lt;0.40 不可用（红） · 0.40–0.60 人工复核（琥珀） · 0.60–0.80 CI 回归门禁（蓝） · ≥0.80 生产自动验收（绿）。</p>';
      }

      var tabWarnings = (res.warnings || []).filter(function (w) {
        var isRelWarn = w && w.code === 'pass_pow_k_decay';
        return state.subtab === 'reliability' ? isRelWarn : !isRelWarn;
      });
      slotWarnings.innerHTML = renderWarnings(tabWarnings);
    }

    function onEvent(ev) {
      var t = ev.target;
      if (!t) return;
      if (ev.type === 'click') {
        if (t.hasAttribute('data-subtab')) {
          state.subtab = t.getAttribute('data-subtab');
          renderControlsForTab();
          update();
          return;
        }
        if (t.hasAttribute('data-preset')) {
          var pid = t.getAttribute('data-preset');
          if (pid === 'rel_xgrammar') {
            state.stepSemanticAcc = 0.98; state.stepSyntaxErr = 0.008; state.constrainedDecoding = false;
            state.stepsPerTask = 15; state.trialsK = 5; state.costPerRun = 0.25; state.targetSla = 0.90;
          } else if (pid === 'rel_tau') {
            state.stepSemanticAcc = 0.80; state.stepSyntaxErr = 0.0; state.constrainedDecoding = true;
            state.stepsPerTask = 1; state.trialsK = 5; state.costPerRun = 0.25; state.targetSla = 0.90;
          } else if (pid === 'judge_normal') {
            state.tp = 72; state.fp = 18; state.fn = 8; state.tn = 102; state.unlabeledJudgePassRate = 0.55;
          } else if (pid === 'judge_singularity') {
            state.tp = 50; state.fp = 50; state.fn = 50; state.tn = 50; state.unlabeledJudgePassRate = 0.55;
          } else if (pid === 'judge_imbalanced') {
            state.tp = 95; state.fp = 5; state.fn = 0; state.tn = 0; state.unlabeledJudgePassRate = 0.95;
          }
          syncControlsForTab(pid);
          update();
          return;
        }
        return;
      }
      var ctrl = t.getAttribute('data-control');
      if (!ctrl) return;
      if (ctrl === 'constrainedDecoding') {
        if (ev.type === 'click' || ev.type === 'focusout') return;
        var nextChecked = Boolean(t.checked);
        if (nextChecked === state.constrainedDecoding) return;
        state.constrainedDecoding = nextChecked;
        var synInput = slotControls.querySelector('[data-control="stepSyntaxErr"]');
        if (synInput) {
          synInput.disabled = state.constrainedDecoding;
          var synField = synInput.closest ? synInput.closest('.lab-field') : synInput.parentElement;
          if (synField) synField.classList.toggle('is-inactive', state.constrainedDecoding);
        }
        var synOut = slotControls.querySelector('[data-out="stepSyntaxErr"]');
        if (synOut) {
          synOut.textContent = fmtPct(state.stepSyntaxErr * 100, 2) + (state.constrainedDecoding ? ' · 已消除' : '');
        }
        update();
        return;
      }
      if (ev.type === 'click') return;
      var isMatrixCtrl = (ctrl === 'tp' || ctrl === 'fp' || ctrl === 'fn' || ctrl === 'tn');
      var raw = String(t.value === null || t.value === undefined ? '' : t.value).trim();
      if (ev.type === 'focusout') {
        if (!isMatrixCtrl) return;
        var blurNum = raw === '' ? NaN : Number(raw);
        if (isFinite(blurNum)) {
          var clampedBlur = Math.max(0, Math.min(10000, Math.round(blurNum)));
          var changed = clampedBlur !== state[ctrl];
          state[ctrl] = clampedBlur;
          t.value = String(state[ctrl]);
          if (changed) update();
        } else {
          t.value = String(state[ctrl]);
        }
        return;
      }
      if (ev.type === 'input' && raw === '' && t.type === 'number') return;
      var num = raw === '' ? NaN : Number(raw);
      if (!isFinite(num)) {
        if (isMatrixCtrl && ev.type === 'change') {
          t.value = String(state[ctrl]);
        }
        return;
      }
      if (isMatrixCtrl) {
        state[ctrl] = Math.max(0, Math.min(10000, Math.round(num)));
        if (ev.type === 'change') {
          t.value = String(state[ctrl]);
        }
      } else {
        state[ctrl] = num;
      }
      var outEl = slotControls.querySelector('[data-out="' + ctrl + '"]');
      if (outEl) {
        if (ctrl === 'stepSemanticAcc') outEl.textContent = fmtPct(state.stepSemanticAcc * 100, 1);
        else if (ctrl === 'stepSyntaxErr') outEl.textContent = fmtPct(state.stepSyntaxErr * 100, 2) + (state.constrainedDecoding ? ' · 已消除' : '');
        else if (ctrl === 'costPerRun') outEl.textContent = fmtUsd(state.costPerRun, 2);
        else if (ctrl === 'targetSla') outEl.textContent = fmtPct(state.targetSla * 100, 0);
        else if (ctrl === 'unlabeledJudgePassRate') outEl.textContent = fmtPct(state.unlabeledJudgePassRate * 100, 1);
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
    root.addEventListener('focusout', onEvent);
    renderControlsForTab();
    update();

    var cleaned = false;
    return function cleanupCalc9() {
      if (cleaned) return;
      cleaned = true;
      detachTabKb();
      root.removeEventListener('click', onEvent);
      root.removeEventListener('input', onEvent);
      root.removeEventListener('change', onEvent);
      root.removeEventListener('focusout', onEvent);
    };
  }

  /* ========================================================================
     Register Calc 7, Calc 8, Calc 9 Synchronously
     ======================================================================== */
  guide.registerLab('calc-7', mountCalc7);
  guide.registerLab('calc-8', mountCalc8);
  guide.registerLab('calc-9', mountCalc9);
})(typeof window !== 'undefined' ? window : globalThis);
