/* ==========================================================================
   LLM Engineering Guide v3 — Foundations & Application Labs (LAB 0A, 0B, 11)
   Registers lab-sampling, lab-kv-trace, and lab-rag synchronously into
   window.LLMGuide, wired directly to window.LLMGuide.CalcEngine.
   100% flat CSS-token styling, zero purple hues, theme-reactive inline SVG.
   ========================================================================== */
(function (global) {
  'use strict';

  var guide = global.LLMGuide;
  if (!guide || typeof guide.registerLab !== 'function' || !guide.CalcEngine || guide.CalcEngine.ready === false) {
    return;
  }

  var CE = guide.CalcEngine;
  var DISCLAIMER = '第一性原理分析估算 (First-Principles Analytical Estimate)';
  var uidCounter = 0;

  function nextUid() {
    uidCounter += 1;
    return 'labv3_' + uidCounter;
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

  function fmtUsd(v, digits) {
    var n = Number(v);
    if (!isFinite(n)) return '—';
    if (n >= 1000) return '$' + Math.round(n).toLocaleString('en-US');
    return '$' + n.toFixed(digits === undefined ? 2 : digits);
  }

  function fmtMs(v) {
    var n = Number(v);
    if (!isFinite(n)) return '—';
    if (n >= 1000) return (n / 1000).toFixed(2) + ' s';
    return Math.round(n) + ' ms';
  }

  function fmtMem(mb) {
    var n = Number(mb);
    if (!isFinite(n)) return '—';
    if (n >= 1000) return (n / 1000).toFixed(2) + ' GB';
    return n.toFixed(1) + ' MB';
  }

  function fmtFlopsG(gf) {
    var n = Number(gf);
    if (!isFinite(n)) return '—';
    if (n >= 1e6) return (n / 1e6).toFixed(2) + ' PFLOPs';
    if (n >= 1000) return (n / 1000).toFixed(2) + ' TFLOPs';
    return n.toFixed(1) + ' GFLOPs';
  }

  function fmtTokens(n) {
    var v = Number(n);
    if (!isFinite(v)) return '—';
    if (v >= 1e6) return (v / 1e6).toFixed(2) + 'M';
    if (v >= 1000) return (v / 1000).toFixed(1) + 'K';
    return String(Math.round(v));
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

  /* ========================================================================
     LAB 0A: lab-sampling — Token Sampling Distribution, Top-k/p/Min-p & Entropy
     ======================================================================== */
  function mountLabSampling(container, opts) {
    var uid = nextUid();
    var options = opts || {};
    var inHub = options.chapterId === 'labs';
    var state = {
      preset: 'creative_zh',
      temperature: 0.80,
      topK: 10,
      topP: 0.90,
      minP: 0.05,
      repetitionPenalty: 1.00
    };

    var quickPresets = [
      { id: 'greedy', label: 'Greedy 确定性 (T=0)', patch: { preset: 'code_completion', temperature: 0.00, topK: 10, topP: 1.00, minP: 0.00, repetitionPenalty: 1.00 } },
      { id: 'code_low', label: '代码/Agent 推荐 (T=0.2 · p=0.9)', patch: { preset: 'code_completion', temperature: 0.20, topK: 10, topP: 0.90, minP: 0.05, repetitionPenalty: 1.00 } },
      { id: 'zh_minp', label: '创意中文 + Min-p (T=1.1 · minP=0.06)', patch: { preset: 'creative_zh', temperature: 1.10, topK: 10, topP: 0.95, minP: 0.06, repetitionPenalty: 1.00 } },
      { id: 'hot_leak', label: '高温无截断发散 (T=1.8 · 尾部泄漏)', patch: { preset: 'factual_qa', temperature: 1.80, topK: 10, topP: 1.00, minP: 0.00, repetitionPenalty: 1.00 } }
    ];

    container.innerHTML =
      '<div class="lab-card" data-lab-widget="lab-sampling">' +
        '<div class="lab-header">' +
          '<p class="lab-title"><span class="lab-badge">LAB 0A</span><span>解码采样分布与熵实验室 (Temperature / Top-k / Top-p / Min-p)</span></p>' +
          '<div class="lab-presets">' + renderHeaderLink('lab-sampling', 'f1', inHub) + '</div>' +
        '</div>' +
        renderDisclaimerBar('Logits → Repetition Penalty → Softmax(z/T) → Top-k → Top-p → Min-p → 重归一化与香农熵 H') +
        '<div class="lab-controls">' +
          '<div class="lab-field" style="grid-column:1 / -1;">' +
            '<div class="lab-field-head"><span>一键实验场景</span><span class="lab-value" data-out="sampling-mode"></span></div>' +
            '<div class="lab-presets">' +
              quickPresets.map(function (pr) {
                return '<button type="button" class="lab-btn" data-preset="' + esc(pr.id) + '" style="height:auto;min-height:30px;padding:4px 10px;line-height:1.35;text-align:left;">' + esc(pr.label) + '</button>';
              }).join('') +
            '</div>' +
          '</div>' +
          '<div class="lab-field" style="grid-column:1 / -1;">' +
            '<div class="lab-field-head"><label for="' + uid + '-preset">提示词场景（候选 Token 原始 Logit 分布）</label></div>' +
            '<select id="' + uid + '-preset" data-control="preset">' +
              '<option value="code_completion">代码补全 — def fib(n): return [___]</option>' +
              '<option value="factual_qa">事实问答 — The capital of France is [___]</option>' +
              '<option value="creative_zh" selected>创意中文续写 — 深夜机房冷却风扇发出低沉的[___]</option>' +
            '</select>' +
            '<div data-out="prompt-preview" style="margin-top:4px;padding:8px 10px;border:1px solid var(--border);border-radius:var(--radius-sm);background:var(--surface-2);font-family:var(--font-mono);font-size:12px;color:var(--text-2);white-space:pre-wrap;overflow-wrap:anywhere;"></div>' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-temp">温度 Temperature T</label><span class="lab-value" data-out="temperature">0.80</span></div>' +
            '<input id="' + uid + '-temp" type="range" min="0.00" max="2.00" step="0.05" value="0.80" data-control="temperature">' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-topk">Top-k 截断</label><span class="lab-value" data-out="topK">10</span></div>' +
            '<input id="' + uid + '-topk" type="range" min="1" max="10" step="1" value="10" data-control="topK">' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-topp">Top-p (Nucleus 核采样)</label><span class="lab-value" data-out="topP">0.90</span></div>' +
            '<input id="' + uid + '-topp" type="range" min="0.10" max="1.00" step="0.01" value="0.90" data-control="topP">' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-minp">Min-p 相对阈值 (p ≥ minP·p_max)</label><span class="lab-value" data-out="minP">0.05</span></div>' +
            '<input id="' + uid + '-minp" type="range" min="0.00" max="0.50" step="0.01" value="0.05" data-control="minP">' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-rep">重复惩罚 Repetition Penalty</label><span class="lab-value" data-out="repetitionPenalty">1.00</span></div>' +
            '<input id="' + uid + '-rep" type="range" min="1.00" max="1.80" step="0.05" value="1.00" data-control="repetitionPenalty">' +
          '</div>' +
        '</div>' +
        '<div data-slot="metrics"></div>' +
        '<div class="lab-viz" data-slot="viz"></div>' +
        '<div style="padding:0 18px 14px;background:var(--surface);" data-slot="table"></div>' +
        '<div class="lab-warnings" data-slot="warnings"></div>' +
        renderGuideBox([
          '将 Temperature 拉至 0.00（Greedy），观察香农熵 H 归零、有效词表 2^H 坍缩为 1.00，理解代码生成与评测为何偏好低温度。',
          '切换到「事实问答」并点「高温无截断发散 (T=1.8)」，观察尾部离谱词（banana）如何渗入采样池，再将 Min-p 缓慢拉到 0.05 看其如何一刀切掉所有噪声尾词。',
          '切换到「代码补全」并调高 Repetition Penalty 至 1.50，观察上下文中已出现过的 Token（n、1）如何被压低 logit 进而改变 Top-1 排序。'
        ]) +
      '</div>';

    var root = container.querySelector('.lab-card');
    var slotMetrics = root.querySelector('[data-slot="metrics"]');
    var slotViz = root.querySelector('[data-slot="viz"]');
    var slotTable = root.querySelector('[data-slot="table"]');
    var slotWarnings = root.querySelector('[data-slot="warnings"]');

    function sync() {
      root.querySelector('[data-control="preset"]').value = state.preset;
      root.querySelector('[data-control="temperature"]').value = state.temperature.toFixed(2);
      root.querySelector('[data-control="topK"]').value = String(state.topK);
      root.querySelector('[data-control="topP"]').value = state.topP.toFixed(2);
      root.querySelector('[data-control="minP"]').value = state.minP.toFixed(2);
      root.querySelector('[data-control="repetitionPenalty"]').value = state.repetitionPenalty.toFixed(2);
      root.querySelector('[data-out="temperature"]').textContent = state.temperature <= 1e-4 ? '0.00 (Greedy)' : state.temperature.toFixed(2);
      root.querySelector('[data-out="topK"]').textContent = state.topK === 10 ? '10 (全部)' : ('Top-' + state.topK);
      root.querySelector('[data-out="topP"]').textContent = state.topP.toFixed(2);
      root.querySelector('[data-out="minP"]').textContent = state.minP.toFixed(2);
      root.querySelector('[data-out="repetitionPenalty"]').textContent = state.repetitionPenalty.toFixed(2) + '×';
    }

    function buildSamplingSvg(res) {
      var W = 680;
      var rowH = 29;
      var padL = 118;
      var padT = 56;
      var barAreaW = 365;
      var rows = res.tokens || [];
      var H = padT + rows.length * rowH + 34;

      var elimLabels = {
        greedy: 'Greedy 淘汰',
        topK: 'Top-k 截断',
        topP: 'Top-p 截断',
        minP: 'Min-p 截断'
      };

      var rowsSvg = '';
      for (var i = 0; i < rows.length; i++) {
        var r = rows[i];
        var y = padT + i * rowH;
        var scaledW = Math.max(0, r.scaledProb * barAreaW);
        var finalW = Math.max(0, r.finalProb * barAreaW);
        var isKept = r.kept;
        var barFill = isKept ? (i === 0 ? 'var(--diag-green-stroke)' : 'var(--diag-blue-stroke)') : 'var(--diag-slate)';
        var txtFill = isKept ? 'var(--diag-ink)' : 'var(--diag-ink-muted)';
        var tokLabel = '#' + r.rank + ' ' + r.token;

        /* Track background */
        rowsSvg += '<rect x="' + padL + '" y="' + (y + 3) + '" width="' + barAreaW + '" height="18" rx="3" fill="var(--diag-slate)" opacity="0.45"/>';

        /* Pre-filter temperature-scaled ghost bar */
        if (scaledW > 0.5) {
          rowsSvg += '<rect x="' + padL + '" y="' + (y + 3) + '" width="' + scaledW.toFixed(1) + '" height="18" rx="3" fill="' + (isKept ? 'var(--diag-blue)' : 'var(--diag-coral)') + '" opacity="' + (isKept ? '0.60' : '0.45') + '"/>';
        }
        /* Final post-renormalization bar */
        if (isKept && finalW > 0.5) {
          rowsSvg += '<rect x="' + padL + '" y="' + (y + 5) + '" width="' + finalW.toFixed(1) + '" height="14" rx="2" fill="' + barFill + '" opacity="0.92"/>';
        }

        /* Token label on left (strikethrough when eliminated) */
        rowsSvg += '<text x="' + (padL - 10) + '" y="' + (y + 16) + '" text-anchor="end" font-size="12.5" font-family="var(--font-mono)" font-weight="' + (isKept ? '700' : '400') + '" fill="' + txtFill + '"' + (isKept ? '' : ' text-decoration="line-through"') + '>' + esc(tokLabel) + '</text>';

        /* Right-side probability & filter status */
        var rightText = isKept
          ? (fmtPct(r.finalProb * 100, 1) + '  (T后 ' + fmtPct(r.scaledProb * 100, 1) + ')')
          : ('0.0% · ' + (elimLabels[r.eliminatedBy] || '已截断'));
        rowsSvg += '<text x="' + (padL + barAreaW + 10) + '" y="' + (y + 16) + '" font-size="12" font-family="var(--font-mono)" fill="' + (isKept ? 'var(--diag-ink)' : 'var(--danger)') + '">' + esc(rightText) + '</text>';
      }

      /* Min-p threshold vertical marker (if active and < 100%) */
      var minPLine = '';
      if (!res.isGreedy && res.inputs.minP > 0 && res.minPThreshold > 0 && res.minPThreshold < 0.99) {
        var mx = padL + res.minPThreshold * barAreaW;
        var minPLabelX = Math.min(W - 115, mx + 5);
        minPLine = '<line x1="' + mx.toFixed(1) + '" y1="' + (padT - 6) + '" x2="' + mx.toFixed(1) + '" y2="' + (padT + rows.length * rowH) + '" stroke="var(--diag-amber-stroke)" stroke-width="1.6" stroke-dasharray="4,3"/>' +
          '<text x="' + minPLabelX.toFixed(1) + '" y="' + (padT - 12) + '" font-size="12" font-weight="600" fill="var(--warn)">Min-p 线 ' + fmtPct(res.minPThreshold * 100, 1) + '</text>';
      }

      var svg = '<svg class="tech-diagram" viewBox="0 0 ' + W + ' ' + H + '" style="min-width:620px;" role="img" aria-label="Token 采样概率水平条形图与 Top-k、Top-p、Min-p 截断状态">' +
        '<rect x="0" y="0" width="' + W + '" height="' + H + '" fill="var(--diag-bg)"/>' +
        '<text x="16" y="22" font-size="13" font-weight="700" fill="var(--diag-ink)">候选 Token 采样概率分布（保留 ' + res.summary.keptCount + '/' + res.summary.totalCandidates + ' · H=' + fmtNum(res.summary.entropyBits, 2) + ' bits · 2^H=' + fmtNum(res.summary.perplexity, 2) + '）</text>' +
        rowsSvg +
        minPLine +
        '<text x="16" y="' + (H - 10) + '" font-size="12" fill="var(--diag-ink-muted)">■ 绿 Top-1   ■ 蓝 保留并重归一化后概率   ■ 浅珊瑚 被截断前概率（划线=已淘汰）   ┄ 琥珀线 = Min-p 相对门槛</text>' +
        '</svg>';
      return wrapSvg(svg, res.preset.description + ' 浅色背景条为温度缩放后、过滤前的概率，实心条为截断后重归一化的最终采样概率。');
    }

    function update() {
      sync();
      var res = CE.calcSamplingDistribution(state);
      root.querySelector('[data-out="prompt-preview"]').textContent = 'Prompt: ' + res.preset.prompt + '▌';
      root.querySelector('[data-out="sampling-mode"]').textContent = res.isGreedy
        ? 'Greedy 确定性模式'
        : ('保留 ' + res.summary.keptCount + ' / ' + res.summary.totalCandidates + ' 候选 · Top-1「' + res.summary.topToken + '」');

      slotMetrics.innerHTML = renderMetricsStrip([
        {
          label: '香农熵 H (Shannon Entropy)',
          value: fmtNum(res.summary.entropyBits, 2) + ' bits',
          sub: '原始 T=1 熵 ' + fmtNum(res.summary.rawEntropyBits, 2) + ' bits',
          tone: res.summary.entropyBits <= 0.5 ? 'ok' : (res.summary.entropyBits <= 2.2 ? 'info' : 'warn'),
          attr: 'data-metric="sampling-entropy"'
        },
        {
          label: '有效词表大小 (2^H / PPL)',
          value: fmtNum(res.summary.perplexity, 2) + ' tok',
          sub: '过滤后保留 ' + res.summary.keptCount + ' / ' + res.summary.totalCandidates + ' 候选',
          tone: 'info',
          attr: 'data-metric="sampling-ppl"'
        },
        {
          label: 'Top-1 最终选中概率',
          value: fmtPct(res.summary.topTokenProb * 100, 1),
          sub: 'Token「' + res.summary.topToken + '」· 原始 ' + fmtPct(res.summary.topTokenRawProb * 100, 1),
          tone: 'ok',
          attr: 'data-metric="sampling-top1"'
        },
        {
          label: 'Min-p 实际门槛 / 过滤数',
          value: res.isGreedy ? 'Greedy' : fmtPct(res.minPThreshold * 100, 2),
          sub: 'k删' + res.summary.eliminatedByTopK + ' · p删' + res.summary.eliminatedByTopP + ' · minP删' + res.summary.eliminatedByMinP,
          tone: res.summary.keptCount <= 1 ? 'warn' : 'info',
          attr: 'data-metric="sampling-minp"'
        }
      ]);

      slotViz.innerHTML = buildSamplingSvg(res);

      var tblRows = res.tokens.map(function (r) {
        var statusHtml = r.kept
          ? '<span style="color:var(--ok);font-weight:650;">保留</span>'
          : '<span style="color:var(--danger);text-decoration:line-through;">' + esc(r.eliminatedBy) + '</span>';
        return '<tr' + (!r.kept ? ' style="opacity:0.62;"' : (r.rank === 1 ? ' style="background:var(--accent-soft);font-weight:600;"' : '')) + '>' +
          '<td class="num">#' + r.rank + '</td>' +
          '<td><code>' + esc(r.token) + '</code>' + (r.inContext ? ' <span style="font-size:11px;color:var(--text-3);">(已出现)</span>' : '') + '</td>' +
          '<td class="num">' + fmtNum(r.rawLogit, 1) + (Math.abs(r.adjustedLogit - r.rawLogit) > 1e-4 ? (' → ' + fmtNum(r.adjustedLogit, 2)) : '') + '</td>' +
          '<td class="num">' + fmtPct(r.scaledProb * 100, 2) + '</td>' +
          '<td class="num">' + fmtPct(r.cumProb * 100, 1) + '</td>' +
          '<td class="num" style="font-weight:700;">' + fmtPct(r.finalProb * 100, 2) + '</td>' +
          '<td>' + statusHtml + '</td>' +
          '</tr>';
      }).join('');

      slotTable.innerHTML =
        '<div class="data-table-wrap" style="margin:12px 0 6px;">' +
          '<table class="data-table">' +
            '<thead><tr><th class="num">序</th><th>候选 Token</th><th class="num">Logit</th><th class="num">T 缩放概率</th><th class="num">累计概率</th><th class="num">最终采样概率</th><th>过滤状态</th></tr></thead>' +
            '<tbody>' + tblRows + '</tbody>' +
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
          for (var i = 0; i < quickPresets.length; i++) {
            if (quickPresets[i].id === pid) {
              var p = quickPresets[i].patch;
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
      if (ctrl === 'preset') {
        if (t.value === state.preset) return;
        state.preset = t.value;
      } else {
        var val = Number(t.value);
        if (!isFinite(val)) return;
        state[ctrl] = val;
      }
      update();
    }

    root.addEventListener('click', onEvent);
    root.addEventListener('input', onEvent);
    root.addEventListener('change', onEvent);
    update();

    var cleaned = false;
    return function cleanupLabSampling() {
      if (cleaned) return;
      cleaned = true;
      root.removeEventListener('click', onEvent);
      root.removeEventListener('input', onEvent);
      root.removeEventListener('change', onEvent);
    };
  }

  /* ========================================================================
     LAB 0B: lab-kv-trace — Prefill vs Decode Tensor Shapes & KV Cache Stepper
     ======================================================================== */
  function mountLabKvTrace(container, opts) {
    var uid = nextUid();
    var options = opts || {};
    var inHub = options.chapterId === 'labs';
    var state = {
      modelKey: 'llama3_8b',
      promptLen: 1024,
      decodeStep: 128,
      batchSize: 1,
      kvDtype: 'bf16',
      useKvCache: true
    };

    container.innerHTML =
      '<div class="lab-card" data-lab-widget="lab-kv-trace">' +
        '<div class="lab-header">' +
          '<p class="lab-title"><span class="lab-badge">LAB 0B</span><span>Prefill / Decode 张量形状与 KV Cache 步进器</span></p>' +
          '<div class="lab-presets">' + renderHeaderLink('lab-kv-trace', 'f2', inHub) + '</div>' +
        '</div>' +
        renderDisclaimerBar('实时追踪 Q/K/V 张量维度演进、累计 KV 显存、O(S²)→O(S) 算力节省倍数与 Prefill/Decode 瓶颈切换') +
        '<div class="lab-controls">' +
          '<div class="lab-field" style="grid-column:1 / -1;">' +
            '<div class="lab-field-head"><span>步进控制与 KV Cache 消融开关</span><span class="lab-value" data-out="trace-seq"></span></div>' +
            '<div class="lab-presets">' +
              '<button type="button" class="lab-btn" data-step="1">Next Token (+1)</button>' +
              '<button type="button" class="lab-btn" data-step="32">快进 +32 Tokens</button>' +
              '<button type="button" class="lab-btn" data-step="256">快进 +256 Tokens</button>' +
              '<button type="button" class="lab-btn" data-action="reset-step">Reset (t=1)</button>' +
              '<button type="button" class="lab-btn" data-toggle="useKvCache" aria-pressed="true">KV Cache: ON (开启复用)</button>' +
            '</div>' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-model">模型架构</label></div>' +
            '<select id="' + uid + '-model" data-control="modelKey">' +
              '<option value="llama3_8b" selected>Llama-3.1 8B (32层 · GQA-8)</option>' +
              '<option value="qwen25_7b">Qwen2.5 7B (28层 · GQA-4)</option>' +
              '<option value="qwen3_14b">Qwen3 14B (40层 · GQA-8)</option>' +
              '<option value="llama3_70b">Llama-3 70B (80层 · GQA-8)</option>' +
              '<option value="deepseek_v3">DeepSeek-V3 (61层 · MLA 潜向量压缩)</option>' +
            '</select>' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-prompt">提示词长度 S (Prefill)</label></div>' +
            '<select id="' + uid + '-prompt" data-control="promptLen">' +
              '<option value="128">128 tokens</option>' +
              '<option value="512">512 tokens</option>' +
              '<option value="1024" selected>1K (1,024 tokens)</option>' +
              '<option value="4096">4K (4,096 tokens)</option>' +
              '<option value="16384">16K (16,384 tokens)</option>' +
              '<option value="32768">32K (32,768 tokens)</option>' +
            '</select>' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-step">解码步数 t (Decode Step)</label><span class="lab-value" data-out="decodeStep">128</span></div>' +
            '<input id="' + uid + '-step" type="range" min="1" max="2048" step="1" value="128" data-control="decodeStep">' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-batch">批大小 B / KV 精度</label></div>' +
            '<div style="display:flex;gap:6px;">' +
              '<select id="' + uid + '-batch" data-control="batchSize" aria-label="批大小 B" style="flex:1;">' +
                '<option value="1" selected>B=1 (单请求)</option>' +
                '<option value="4">B=4</option>' +
                '<option value="16">B=16</option>' +
                '<option value="64">B=64</option>' +
              '</select>' +
              '<label for="' + uid + '-kvd" class="sr-only">KV 精度</label>' +
              '<select id="' + uid + '-kvd" data-control="kvDtype" aria-label="KV 精度" style="flex:1;">' +
                '<option value="bf16" selected>KV BF16 (2B)</option>' +
                '<option value="fp8">KV FP8 (1B)</option>' +
                '<option value="nvfp4">KV NVFP4 (0.56B)</option>' +
              '</select>' +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div data-slot="metrics"></div>' +
        '<div class="lab-viz" data-slot="viz"></div>' +
        '<div style="padding:0 18px 14px;background:var(--surface);" data-slot="table"></div>' +
        '<div class="lab-warnings" data-slot="warnings"></div>' +
        renderGuideBox([
          '连续点击「Next Token (+1)」或拖动步数 t，观察 Decode 阶段 Q 始终保持 [B, 1, n_h, d_h]，而 K_cache/V_cache 沿序列维 S+t 线性追加。',
          '点击切换「KV Cache: OFF」，观察每步计算量瞬间从 O(S) 退化为 O((S+t)²) 暴涨数百至数千倍，直观理解为何生产推理绝不能关闭 KV 缓存。',
          '将提示词长度调至 16K 并对比「Llama-3 70B (GQA-8)」与「DeepSeek-V3 (MLA)」，观察 MLA 潜向量缓存如何把单序列 KV 显存压缩数倍。'
        ]) +
      '</div>';

    var root = container.querySelector('.lab-card');
    var slotMetrics = root.querySelector('[data-slot="metrics"]');
    var slotViz = root.querySelector('[data-slot="viz"]');
    var slotTable = root.querySelector('[data-slot="table"]');
    var slotWarnings = root.querySelector('[data-slot="warnings"]');

    function sync() {
      root.querySelector('[data-control="modelKey"]').value = state.modelKey;
      root.querySelector('[data-control="promptLen"]').value = String(state.promptLen);
      root.querySelector('[data-control="decodeStep"]').value = String(state.decodeStep);
      root.querySelector('[data-control="batchSize"]').value = String(state.batchSize);
      root.querySelector('[data-control="kvDtype"]').value = state.kvDtype;
      root.querySelector('[data-out="decodeStep"]').textContent = 't = ' + fmtInt(state.decodeStep);
      var toggleBtn = root.querySelector('[data-toggle="useKvCache"]');
      if (toggleBtn) {
        toggleBtn.setAttribute('aria-pressed', state.useKvCache ? 'true' : 'false');
        toggleBtn.textContent = state.useKvCache ? 'KV Cache: ON (开启复用)' : 'KV Cache: OFF (关闭 · 全量重算)';
      }
    }

    function buildKvTraceSvg(res) {
      var W = 680;
      var H = 312;
      var on = res.inputs.useKvCache;
      var shP = res.shapes.prefill;
      var shD = on ? res.shapes.decodeCached : res.shapes.decodeNoCache;

      /* Memory split bar (Prompt KV vs Generated KV) */
      var barX = 20;
      var barW = 640;
      var totalKv = Math.max(1e-6, res.kv.totalKvMB);
      var pRatio = res.kv.promptKvMB / totalKv;
      var gRatio = res.kv.generatedKvMB / totalKv;

      /* Log-scale FLOPs comparison bars (Cached vs NoCache) */
      var fCached = Math.max(1e-3, res.flops.stepGFlopsCached);
      var fNoCache = Math.max(1e-3, res.flops.stepGFlopsNoCache);
      var logMax = Math.max(Math.log10(fNoCache + 1), Math.log10(fCached + 1), 1);
      var wCached = Math.max(14, (Math.log10(fCached + 1) / logMax) * 320);
      var wNoCache = Math.max(14, (Math.log10(fNoCache + 1) / logMax) * 320);

      var decBoxFill = on ? 'var(--diag-green)' : 'var(--diag-coral)';
      var decBoxStroke = on ? 'var(--diag-green-stroke)' : 'var(--danger)';
      var decTitle = on ? ('Decode t=' + state.decodeStep + '（KV ON · O(S+t)）') : ('Decode t=' + state.decodeStep + '（无 KV · O((S+t)²) 灾难）');

      var svg = '<svg class="tech-diagram" viewBox="0 0 ' + W + ' ' + H + '" style="min-width:620px;" role="img" aria-label="Prefill 与 Decode 阶段张量维度图、累计 KV 显存条与 FLOPs 节省对比">' +
        '<rect x="0" y="0" width="' + W + '" height="' + H + '" fill="var(--diag-bg)"/>' +
        /* Left Box: Prefill */
        '<rect x="20" y="16" width="308" height="122" rx="6" fill="var(--diag-blue)" opacity="0.22" stroke="var(--diag-blue-stroke)" stroke-width="1.5"/>' +
        '<text x="32" y="36" font-size="13" font-weight="700" fill="var(--diag-ink)">阶段 1：Prefill 并行预填充 (S=' + fmtInt(res.inputs.promptLen) + ')</text>' +
        '<text x="32" y="57" font-size="12" font-family="var(--font-mono)" fill="var(--diag-ink)">Q: ' + esc(shP.Q) + '</text>' +
        '<text x="32" y="76" font-size="12" font-family="var(--font-mono)" fill="var(--diag-ink)">K/V: ' + esc(shP.K) + '</text>' +
        '<text x="32" y="95" font-size="12" font-family="var(--font-mono)" fill="var(--diag-ink)">Attn: ' + esc(shP.attnScores) + '</text>' +
        '<text x="32" y="120" font-size="12" font-weight="600" fill="var(--accent-ink)">AI=' + fmtNum(res.arithmeticIntensity.prefillAI, 0) + ' FLOPs/B · ' + (res.arithmeticIntensity.prefillRegime === 'compute_bound' ? 'Compute-Bound' : 'Memory-Bound') + '</text>' +

        /* Right Box: Decode */
        '<rect x="352" y="16" width="308" height="122" rx="6" fill="' + decBoxFill + '" opacity="0.22" stroke="' + decBoxStroke + '" stroke-width="1.5"/>' +
        '<text x="506" y="36" text-anchor="middle" font-size="12.5" font-weight="700" fill="var(--diag-ink)">' + esc(decTitle) + '</text>' +
        '<text x="364" y="57" font-size="12" font-family="var(--font-mono)" fill="var(--diag-ink)">Q: ' + esc(shD.Q) + '</text>' +
        '<text x="364" y="76" font-size="12" font-family="var(--font-mono)" fill="var(--diag-ink)">' + (on ? ('KV_cache: ' + esc(shD.K_cache)) : ('K/V重算: ' + esc(shD.K))) + '</text>' +
        '<text x="364" y="95" font-size="12" font-family="var(--font-mono)" fill="var(--diag-ink)">Attn: ' + esc(shD.attnScores) + '</text>' +
        '<text x="364" y="120" font-size="12" font-weight="600" fill="' + (on ? 'var(--ok)' : 'var(--danger)') + '">AI=' + fmtNum(res.arithmeticIntensity.activeDecodeAI, 2) + ' FLOPs/B · ' + (res.arithmeticIntensity.decodeRegime === 'compute_bound' ? 'Compute-Bound' : 'Memory-Bound') + '</text>' +

        /* Arrow Prefill -> Decode */
        '<line x1="328" y1="76" x2="349" y2="76" stroke="var(--diag-line)" stroke-width="2"/>' +
        '<polygon points="352,76 344,71 344,81" fill="var(--diag-line)"/>' +

        /* Middle: Cumulative KV Memory Bar */
        '<text x="20" y="162" font-size="13" font-weight="700" fill="var(--diag-ink)">累计 KV Cache 显存构成（' + (on ? (fmtMem(res.kv.totalKvMB) + ' · ' + fmtNum(res.kv.kibPerToken, 1) + ' KiB/tok') : '已关闭缓存：0 MB 常驻，但每步临时重算全部 KV！') + '）</text>' +
        '<rect x="' + barX + '" y="172" width="' + barW + '" height="22" rx="4" fill="var(--diag-slate)" stroke="var(--border)"/>' +
        (on ? (
          '<rect x="' + barX + '" y="172" width="' + (pRatio * barW).toFixed(1) + '" height="22" rx="3" fill="var(--diag-blue-stroke)"/>' +
          '<rect x="' + (barX + pRatio * barW).toFixed(1) + '" y="172" width="' + (gRatio * barW).toFixed(1) + '" height="22" fill="var(--diag-green-stroke)"/>'
        ) : '') +
        '<text x="20" y="211" font-size="12" fill="var(--diag-ink-muted)">■ 蓝 Prefill Prompt KV (' + fmtInt(res.inputs.promptLen) + ' tok = ' + fmtMem(res.kv.promptKvMB) + ')   ■ 绿 Decode 新增 KV (+' + fmtInt(res.inputs.decodeStep) + ' tok = ' + fmtMem(res.kv.generatedKvMB) + ')</text>' +

        /* Bottom: Log-Scale Step FLOPs Comparison */
        '<text x="20" y="236" font-size="13" font-weight="700" fill="var(--diag-ink)">第 t=' + state.decodeStep + ' 步单步计算量对比（对数刻度 · 节省 ' + fmtNum(res.flops.stepFlopsSavedRatio, 1) + '×）</text>' +
        '<text x="20" y="259" font-size="12" font-weight="' + (on ? '700' : '500') + '" fill="var(--diag-ink)">KV Cache ON</text>' +
        '<rect x="136" y="246" width="' + wCached.toFixed(1) + '" height="16" rx="3" fill="var(--diag-green-stroke)" opacity="' + (on ? '0.92' : '0.45') + '"/>' +
        '<text x="660" y="259" text-anchor="end" font-size="12" font-family="var(--font-mono)" fill="var(--diag-ink)">' + fmtFlopsG(res.flops.stepGFlopsCached) + '</text>' +
        '<text x="20" y="284" font-size="12" font-weight="' + (!on ? '700' : '500') + '" fill="var(--diag-ink)">KV Cache OFF</text>' +
        '<rect x="136" y="271" width="' + wNoCache.toFixed(1) + '" height="16" rx="3" fill="var(--diag-coral-stroke)" opacity="' + (!on ? '0.92' : '0.55') + '"/>' +
        '<text x="660" y="284" text-anchor="end" font-size="12" font-family="var(--font-mono)" fill="var(--danger)">' + fmtFlopsG(res.flops.stepGFlopsNoCache) + ' (' + fmtNum(res.flops.stepFlopsSavedRatio, 1) + '×)</text>' +
        '<text x="20" y="304" font-size="12" fill="var(--diag-ink-muted)">模型：' + esc(res.model.name) + '（L=' + res.model.layers + ', n_h=' + res.model.numHeads + ', n_kv=' + res.model.numKvHeads + ', d_h=' + res.model.headDim + ', 权重 BF16 ≈ ' + fmtNum(res.arithmeticIntensity.weightsGB, 1) + ' GB）</text>' +
        '</svg>';
      return wrapSvg(svg, 'Prefill 一次性并行计算全部 S 个 Token 并写入 KV Cache；Decode 每步仅用长度为 1 的新 Query 向量检索累积的 S+t 历史 KV，以线性显存换取千倍算力节省。');
    }

    function update() {
      sync();
      var res = CE.calcPrefillDecodeTrace(state);
      root.querySelector('[data-out="trace-seq"]').textContent = '当前序列总长 S+t = ' + fmtInt(res.inputs.currentSeqLen) + ' tok · ' + res.kv.mode.toUpperCase() + ' (' + res.kv.dtype.toUpperCase() + ')';

      var on = res.inputs.useKvCache;
      slotMetrics.innerHTML = renderMetricsStrip([
        {
          label: '第 t=' + state.decodeStep + ' 步单步计算量',
          value: fmtFlopsG(res.flops.activeStepGFlops),
          sub: on ? ('较无缓存省 ' + fmtNum(res.flops.stepFlopsSavedRatio, 1) + '×') : ('无缓存暴涨 ' + fmtNum(res.flops.stepFlopsSavedRatio, 1) + '×！'),
          tone: on ? 'ok' : 'danger',
          attr: 'data-metric="kvtrace-flops"'
        },
        {
          label: '累计 KV Cache 显存',
          value: on ? fmtMem(res.kv.totalKvMB) : '0 MB (未缓存)',
          sub: fmtInt(res.kv.bytesPerToken) + ' B/tok (' + fmtNum(res.kv.kibPerToken, 1) + ' KiB/tok)',
          tone: on ? 'info' : 'warn',
          attr: 'data-metric="kvtrace-mem"'
        },
        {
          label: 'Prefill → Decode 算术强度',
          value: fmtNum(res.arithmeticIntensity.prefillAI, 0) + ' → ' + fmtNum(res.arithmeticIntensity.activeDecodeAI, 2),
          sub: (res.arithmeticIntensity.prefillRegime === 'compute_bound' ? 'Compute' : 'Memory') + ' → ' + (res.arithmeticIntensity.decodeRegime === 'compute_bound' ? 'Compute' : 'Memory') + ' (FLOPs/B)',
          tone: on ? 'info' : 'warn',
          attr: 'data-metric="kvtrace-ai"'
        },
        {
          label: '累计生成 ' + state.decodeStep + ' 步节省倍数',
          value: fmtNum(res.flops.cumFlopsSavedRatio, 1) + '×',
          sub: 'ON ' + fmtFlopsG(res.flops.cumGFlopsCached) + ' vs OFF ' + fmtFlopsG(res.flops.cumGFlopsNoCache),
          tone: on ? 'ok' : 'danger',
          attr: 'data-metric="kvtrace-saved"'
        }
      ]);

      slotViz.innerHTML = buildKvTraceSvg(res);

      var shP = res.shapes.prefill;
      var shC = res.shapes.decodeCached;
      var shN = res.shapes.decodeNoCache;
      slotTable.innerHTML =
        '<div class="data-table-wrap" style="margin:12px 0 6px;">' +
          '<table class="data-table">' +
            '<thead><tr><th>执行阶段</th><th>输入激活 X</th><th>Query 张量 Q</th><th>Key / Value 访存</th><th>注意力得分矩阵</th><th class="num">本步计算量</th></tr></thead>' +
            '<tbody>' +
              '<tr><td>Prefill (S=' + fmtInt(state.promptLen) + ')</td><td><code>' + esc(shP.input) + '</code></td><td><code>' + esc(shP.Q) + '</code></td><td><code>' + esc(shP.K) + '</code></td><td><code>' + esc(shP.attnScores) + '</code></td><td class="num">' + fmtFlopsG(res.flops.prefillGFlops) + '</td></tr>' +
              '<tr' + (on ? ' style="background:var(--accent-soft);font-weight:600;"' : '') + '><td>Decode · KV Cache ON' + (on ? ' ★' : '') + '</td><td><code>' + esc(shC.input) + '</code></td><td><code>' + esc(shC.Q) + '</code></td><td><code>' + esc(shC.K_cache) + '</code></td><td><code>' + esc(shC.attnScores) + '</code></td><td class="num">' + fmtFlopsG(res.flops.stepGFlopsCached) + '</td></tr>' +
              '<tr' + (!on ? ' style="background:var(--danger-soft);font-weight:600;"' : '') + '><td>Decode · KV Cache OFF' + (!on ? ' ★' : '') + '</td><td><code>' + esc(shN.input) + '</code></td><td><code>' + esc(shN.Q) + '</code></td><td><code>' + esc(shN.K) + '</code></td><td><code>' + esc(shN.attnScores) + '</code></td><td class="num">' + fmtFlopsG(res.flops.stepGFlopsNoCache) + '</td></tr>' +
            '</tbody>' +
          '</table>' +
        '</div>';

      slotWarnings.innerHTML = renderWarnings(res.warnings);
    }

    function onEvent(ev) {
      var t = ev.target;
      if (!t) return;
      if (ev.type === 'click') {
        if (t.hasAttribute('data-step')) {
          var delta = Number(t.getAttribute('data-step')) || 1;
          state.decodeStep = Math.min(2048, state.decodeStep + delta);
          update();
          return;
        }
        if (t.getAttribute('data-action') === 'reset-step') {
          state.decodeStep = 1;
          update();
          return;
        }
        if (t.getAttribute('data-toggle') === 'useKvCache') {
          state.useKvCache = !state.useKvCache;
          update();
          return;
        }
        return;
      }
      var ctrl = t.getAttribute('data-control');
      if (!ctrl) return;
      if (ctrl === 'modelKey' || ctrl === 'kvDtype') {
        if (t.value === state[ctrl]) return;
        state[ctrl] = t.value;
      } else {
        var val = Number(t.value);
        if (!isFinite(val)) return;
        state[ctrl] = val;
      }
      update();
    }

    root.addEventListener('click', onEvent);
    root.addEventListener('input', onEvent);
    root.addEventListener('change', onEvent);
    update();

    var cleaned = false;
    return function cleanupLabKvTrace() {
      if (cleaned) return;
      cleaned = true;
      root.removeEventListener('click', onEvent);
      root.removeEventListener('input', onEvent);
      root.removeEventListener('change', onEvent);
    };
  }

  /* ========================================================================
     LAB 11: lab-rag — RAG vs Long-Context Prompt Caching Trade-Off Calculator
     ======================================================================== */
  function mountLabRag(container, opts) {
    var uid = nextUid();
    var options = opts || {};
    var inHub = options.chapterId === 'labs';
    var state = {
      corpusDocs: 1000,
      avgDocTokens: 1200,
      chunkTokens: 512,
      overlapRatio: 0.15,
      topK: 8,
      queriesPerDay: 1000,
      provider: 'claude_sonnet',
      useReranker: true,
      useContextualRetrieval: true
    };

    var presets = [
      { id: 'small_lc', label: '小型知识库 (40 篇 · 长上下文胜出)', patch: { corpusDocs: 40, avgDocTokens: 1200, chunkTokens: 512, overlapRatio: 0.15, topK: 8, queriesPerDay: 500, provider: 'gemini4', useReranker: true, useContextualRetrieval: true } },
      { id: 'mid_hybrid', label: '中型企业文档 (2,000 篇 · 混合 RAG)', patch: { corpusDocs: 2000, avgDocTokens: 1200, chunkTokens: 512, overlapRatio: 0.15, topK: 8, queriesPerDay: 2000, provider: 'claude_sonnet', useReranker: true, useContextualRetrieval: true } },
      { id: 'large_hnsw', label: '大规模库 (25,000 篇 · HNSW 内存评估)', patch: { corpusDocs: 25000, avgDocTokens: 1500, chunkTokens: 512, overlapRatio: 0.15, topK: 10, queriesPerDay: 5000, provider: 'openai_gpt6', useReranker: true, useContextualRetrieval: true } },
      { id: 'cliff_272k', label: 'OpenAI 272K 阶梯悬崖 (300 篇 × 1.2K)', patch: { corpusDocs: 300, avgDocTokens: 1200, chunkTokens: 512, overlapRatio: 0.15, topK: 8, queriesPerDay: 1500, provider: 'openai_gpt6', useReranker: true, useContextualRetrieval: true } }
    ];

    container.innerHTML =
      '<div class="lab-card" data-lab-widget="lab-rag">' +
        '<div class="lab-header">' +
          '<p class="lab-title"><span class="lab-badge">LAB 11</span><span>RAG 分块检索 vs 长上下文 Prompt Caching 权衡计算器</span></p>' +
          '<div class="lab-presets">' + renderHeaderLink('lab-rag', 'c7', inHub) + '</div>' +
        '</div>' +
        renderDisclaimerBar('4 架构横向量化（长上下文缓存 / 朴素向量 RAG / Contextual Hybrid + Rerank / Agentic 多跳）· HNSW 内存与盈亏拐点') +
        '<div class="lab-controls">' +
          '<div class="lab-field" style="grid-column:1 / -1;">' +
            '<div class="lab-field-head"><span>典型知识库规模预设</span><span class="lab-value" data-out="rag-verdict-tag"></span></div>' +
            '<div class="lab-presets">' +
              presets.map(function (pr) {
                return '<button type="button" class="lab-btn" data-preset="' + esc(pr.id) + '" style="height:auto;min-height:30px;padding:4px 10px;line-height:1.35;text-align:left;">' + esc(pr.label) + '</button>';
              }).join('') +
            '</div>' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-docs">文档总数 (10–50,000)</label><span class="lab-value" data-out="corpusDocs">1,000 篇</span></div>' +
            '<input id="' + uid + '-docs" type="number" min="10" max="50000" step="10" value="1000" data-control="corpusDocs">' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-doctok">单篇平均 Token 数</label><span class="lab-value" data-out="avgDocTokens">1,200</span></div>' +
            '<input id="' + uid + '-doctok" type="range" min="200" max="6000" step="100" value="1200" data-control="avgDocTokens">' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-chunk">分块大小 Chunk Size</label></div>' +
            '<select id="' + uid + '-chunk" data-control="chunkTokens">' +
              '<option value="256">256 tokens (细粒度)</option>' +
              '<option value="512" selected>512 tokens (生产推荐)</option>' +
              '<option value="1024">1,024 tokens (段落级)</option>' +
              '<option value="2048">2,048 tokens (大块/章节)</option>' +
            '</select>' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-ov">重叠率 Overlap</label><span class="lab-value" data-out="overlapRatio">15%</span></div>' +
            '<input id="' + uid + '-ov" type="range" min="0" max="30" step="5" value="15" data-control="overlapRatio">' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-topk">检索 Top-K 分块数</label><span class="lab-value" data-out="topK">8</span></div>' +
            '<input id="' + uid + '-topk" type="range" min="3" max="20" step="1" value="8" data-control="topK">' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-qpd">日均查询量 Queries/Day</label><span class="lab-value" data-out="queriesPerDay">1,000 /天</span></div>' +
            '<input id="' + uid + '-qpd" type="number" min="10" max="500000" step="10" value="1000" data-control="queriesPerDay">' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><label for="' + uid + '-prov">模型 API 计费定价</label></div>' +
            '<select id="' + uid + '-prov" data-control="provider">' +
              '<option value="claude_sonnet" selected>Claude Sonnet ($3/$0.30 · 1M)</option>' +
              '<option value="gemini4">Gemini 4 ($2/$0.10 0.05×读 · 2M)</option>' +
              '<option value="openai_gpt6">OpenAI GPT-6.x ($2.5 + 272K 2×阶梯)</option>' +
              '<option value="deepseek_api">DeepSeek API ($0.55/$0.055 · 128K)</option>' +
            '</select>' +
          '</div>' +
          '<div class="lab-field">' +
            '<div class="lab-field-head"><span>检索质量增强开关</span></div>' +
            '<div class="lab-presets">' +
              '<button type="button" class="lab-btn" data-toggle="useReranker" aria-pressed="true">Cross-Encoder 精排: 开</button>' +
              '<button type="button" class="lab-btn" data-toggle="useContextualRetrieval" aria-pressed="true">Contextual 前缀: 开</button>' +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div data-slot="metrics"></div>' +
        '<div style="padding:14px 18px 4px;background:var(--surface);" data-slot="cards"></div>' +
        '<div class="lab-viz" data-slot="viz"></div>' +
        '<div class="lab-warnings" data-slot="warnings"></div>' +
        renderGuideBox([
          '点击「小型知识库 (40 篇)」观察总语料约 48K tokens 时长上下文 Prompt Caching 为何完胜任何 RAG（零分块、成本更低、召回更高）。',
          '将文档数调至 25,000 篇，观察长上下文超出窗口上限被标红，同时对比 HNSW 向量索引的 FP32 与 SQ8 Int8 量化内存差异。',
          '切换到「OpenAI 272K 阶梯悬崖 (300 篇)」并比较关闭/开启 Cross-Encoder 精排与 Contextual Retrieval 前缀对月账单与预估 Recall@K 的影响。'
        ]) +
      '</div>';

    var root = container.querySelector('.lab-card');
    var slotMetrics = root.querySelector('[data-slot="metrics"]');
    var slotCards = root.querySelector('[data-slot="cards"]');
    var slotViz = root.querySelector('[data-slot="viz"]');
    var slotWarnings = root.querySelector('[data-slot="warnings"]');

    function sync(forceNum) {
      var docsEl = root.querySelector('[data-control="corpusDocs"]');
      if (docsEl && (forceNum || document.activeElement !== docsEl)) docsEl.value = String(state.corpusDocs);
      var qpdEl = root.querySelector('[data-control="queriesPerDay"]');
      if (qpdEl && (forceNum || document.activeElement !== qpdEl)) qpdEl.value = String(state.queriesPerDay);
      root.querySelector('[data-control="avgDocTokens"]').value = String(state.avgDocTokens);
      root.querySelector('[data-control="chunkTokens"]').value = String(state.chunkTokens);
      root.querySelector('[data-control="overlapRatio"]').value = String(Math.round(state.overlapRatio * 100));
      root.querySelector('[data-control="topK"]').value = String(state.topK);
      root.querySelector('[data-control="provider"]').value = state.provider;

      root.querySelector('[data-out="corpusDocs"]').textContent = fmtInt(state.corpusDocs) + ' 篇';
      root.querySelector('[data-out="avgDocTokens"]').textContent = fmtInt(state.avgDocTokens);
      root.querySelector('[data-out="overlapRatio"]').textContent = Math.round(state.overlapRatio * 100) + '%';
      root.querySelector('[data-out="topK"]').textContent = 'Top-' + state.topK;
      root.querySelector('[data-out="queriesPerDay"]').textContent = fmtInt(state.queriesPerDay) + ' /天';

      var rrBtn = root.querySelector('[data-toggle="useReranker"]');
      if (rrBtn) {
        rrBtn.setAttribute('aria-pressed', state.useReranker ? 'true' : 'false');
        rrBtn.textContent = state.useReranker ? 'Cross-Encoder 精排: 开' : 'Cross-Encoder 精排: 关';
      }
      var crBtn = root.querySelector('[data-toggle="useContextualRetrieval"]');
      if (crBtn) {
        crBtn.setAttribute('aria-pressed', state.useContextualRetrieval ? 'true' : 'false');
        crBtn.textContent = state.useContextualRetrieval ? 'Contextual 前缀: 开' : 'Contextual 前缀: 关';
      }
    }

    function buildRagCostSvg(res) {
      var W = 680;
      var H = 224;
      var padL = 160;
      var barW = 340;
      var archs = res.architectures || [];
      var maxCost = 1;
      for (var i = 0; i < archs.length; i++) {
        if (archs[i].feasible && archs[i].monthlyTotalCostUsd > maxCost) {
          maxCost = archs[i].monthlyTotalCostUsd;
        }
      }
      var rowsSvg = '';
      for (var j = 0; j < archs.length; j++) {
        var a = archs[j];
        var y = 44 + j * 38;
        var isWinner = a.id === res.recommendation.winnerId;
        var w = a.feasible ? Math.max(10, (a.monthlyTotalCostUsd / maxCost) * barW) : barW;
        var fill = !a.feasible
          ? 'var(--diag-coral)'
          : (isWinner ? 'var(--diag-green-stroke)' : 'var(--diag-blue-stroke)');

        rowsSvg += '<text x="' + (padL - 10) + '" y="' + (y + 15) + '" text-anchor="end" font-size="12.5" font-weight="' + (isWinner ? '700' : '500') + '" fill="var(--diag-ink)">' + esc(a.shortName) + (isWinner ? ' ★' : '') + '</text>' +
          '<rect x="' + padL + '" y="' + y + '" width="' + barW + '" height="22" rx="4" fill="var(--diag-slate)" opacity="0.45"/>' +
          '<rect x="' + padL + '" y="' + y + '" width="' + w.toFixed(1) + '" height="22" rx="4" fill="' + fill + '" opacity="' + (!a.feasible ? '0.42' : (isWinner ? '0.92' : '0.72')) + '"/>' +
          '<text x="' + (padL + barW + 10) + '" y="' + (y + 15) + '" font-size="12" font-family="var(--font-mono)" fill="' + (!a.feasible ? 'var(--danger)' : 'var(--diag-ink)') + '">' +
            (a.feasible ? (fmtUsd(a.monthlyTotalCostUsd, 1) + '/月 · ' + fmtMs(a.latencyMs)) : '超出窗口上限') +
          '</text>';
      }

      var svg = '<svg class="tech-diagram" viewBox="0 0 ' + W + ' ' + H + '" style="min-width:620px;" role="img" aria-label="四种 RAG 与长上下文架构月度总成本与延迟横向对比图">' +
        '<rect x="0" y="0" width="' + W + '" height="' + H + '" fill="var(--diag-bg)"/>' +
        '<text x="16" y="24" font-size="13" font-weight="700" fill="var(--diag-ink)">月度总成本对比（' + fmtInt(state.queriesPerDay * 30) + ' 次查询/月 · 含索引摊销 · ★=当前推荐）</text>' +
        rowsSvg +
        '<text x="16" y="' + (H - 10) + '" font-size="12" fill="var(--diag-ink-muted)">HNSW 索引内存（' + fmtInt(res.indexing.totalChunks) + ' 块）：FP32 ≈ ' + fmtMem(res.indexing.hnswRamFP32MB) + ' ｜ SQ8 量化 ≈ ' + fmtMem(res.indexing.hnswRamInt8MB) + ' ｜ 盈亏拐点 ≈ ' + fmtTokens(res.breakEven.corpusTokensVsContextualRag) + ' tok</text>' +
        '</svg>';
      return wrapSvg(svg, '绿色条为当前语料规模与 QPS 下的综合最优架构；当语料突破上下文窗口上限或进入 Context Rot 区时，混合检索 + 精排成为必选项。');
    }

    function update(forceNum) {
      sync(!!forceNum);
      var res = CE.calcRagVsLongContext(state);
      var idx = res.indexing;
      var rec = res.recommendation;

      root.querySelector('[data-out="rag-verdict-tag"]').textContent = '推荐：' + rec.winnerName + ' · ' + fmtUsd(rec.monthlyUsd, 1) + '/月';

      slotMetrics.innerHTML = renderMetricsStrip([
        {
          label: '语料总 Token / 索引分块',
          value: fmtTokens(idx.totalCorpusTokens) + ' tok',
          sub: fmtInt(idx.totalChunks) + ' 块 (' + idx.chunksPerDoc + ' 块/篇 · 步长 ' + idx.chunkStride + ')',
          tone: 'info',
          attr: 'data-metric="rag-corpus"'
        },
        {
          label: 'HNSW 向量索引内存',
          value: fmtMem(idx.hnswRamFP32MB),
          sub: 'SQ8 Int8 量化可压至 ' + fmtMem(idx.hnswRamInt8MB),
          tone: idx.hnswRamFP32GB > 8 ? 'warn' : 'ok',
          attr: 'data-metric="rag-hnsw"'
        },
        {
          label: '长上下文盈亏平衡语料',
          value: fmtTokens(res.breakEven.corpusTokensVsContextualRag) + ' tok',
          sub: '约 ' + fmtInt(res.breakEven.corpusDocsVsContextualRag) + ' 篇内优先长上下文缓存',
          tone: 'info',
          attr: 'data-metric="rag-breakeven"'
        },
        {
          label: '推荐架构裁决',
          value: rec.winnerId === 'long_context_cache' ? '长上下文缓存' : '混合 RAG + 精排',
          sub: fmtUsd(rec.monthlyUsd, 1) + '/月 · 预估 Recall ' + fmtPct(rec.estRecallPct, 1),
          tone: 'ok',
          attr: 'data-metric="rag-verdict"'
        }
      ]);

      /* Side-by-side 4-architecture comparison cards */
      var cardsHtml = '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:10px;margin-bottom:8px;">';
      for (var i = 0; i < res.architectures.length; i++) {
        var a = res.architectures[i];
        var isWin = a.id === rec.winnerId;
        var borderCss = !a.feasible
          ? 'border-left:3px solid var(--danger);background:var(--danger-soft);'
          : (isWin ? 'border-left:3px solid var(--ok);background:var(--ok-soft);' : 'border-left:3px solid var(--border-strong);background:var(--surface-2);');
        var badgeText = !a.feasible ? '超出窗口' : (isWin ? '推荐方案' : '可选对照');
        var badgeColor = !a.feasible ? 'var(--danger)' : (isWin ? 'var(--ok)' : 'var(--text-3)');

        cardsHtml += '<div style="padding:11px 13px;border:1px solid var(--border);border-radius:var(--radius-sm);' + borderCss + 'min-width:0;">' +
          '<div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:6px;">' +
            '<strong style="font-size:13px;color:var(--text);">' + esc(a.shortName) + '</strong>' +
            '<span style="font-family:var(--font-mono);font-size:11px;font-weight:700;color:' + badgeColor + ';">' + esc(badgeText) + '</span>' +
          '</div>' +
          '<div style="font-family:var(--font-mono);font-size:14px;font-weight:700;color:var(--text);margin-bottom:4px;">' +
            (a.feasible ? (fmtUsd(a.monthlyTotalCostUsd, 1) + ' / 月') : '不可行 (超窗口)') +
          '</div>' +
          '<div style="font-family:var(--font-mono);font-size:11.5px;color:var(--text-2);line-height:1.55;">' +
            (a.feasible
              ? ('单次 $' + a.perQueryCostUsd.toFixed(4) + ' · 延迟 ' + fmtMs(a.latencyMs) + '<br>预估 Recall: ' + fmtPct(a.estRecallPct, 1) + ' · 输入 ' + fmtTokens(a.promptTokensPerQuery))
              : esc(a.infeasibleReason)) +
          '</div>' +
          '<div style="font-size:11.5px;color:var(--text-3);margin-top:5px;line-height:1.45;">' + esc(a.highlightNote) + '</div>' +
        '</div>';
      }
      cardsHtml += '</div>' +
        '<div class="callout callout-ok" style="margin:8px 0 6px;">' +
          '<div class="callout-title">架构选型裁决：' + esc(rec.winnerName) + '</div>' +
          '<p style="margin:0;">' + esc(rec.reason) + '</p>' +
        '</div>';
      slotCards.innerHTML = cardsHtml;

      slotViz.innerHTML = buildRagCostSvg(res);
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
          return;
        }
        var tk = t.getAttribute('data-toggle');
        if (tk === 'useReranker' || tk === 'useContextualRetrieval') {
          state[tk] = !state[tk];
          update(false);
          return;
        }
        return;
      }
      var ctrl = t.getAttribute('data-control');
      if (!ctrl) return;
      if (ctrl === 'provider') {
        if (t.value === state.provider) return;
        state.provider = t.value;
        update(false);
        return;
      }
      var rawStr = String(t.value === null || t.value === undefined ? '' : t.value).trim();
      if (ev.type === 'input' && rawStr === '') return;
      var val = Number(rawStr);
      if (!isFinite(val)) return;
      if (ctrl === 'overlapRatio') {
        state.overlapRatio = Math.max(0, Math.min(0.5, val / 100));
      } else if (ctrl === 'corpusDocs') {
        state.corpusDocs = Math.max(10, Math.min(50000, Math.round(val)));
      } else if (ctrl === 'queriesPerDay') {
        state.queriesPerDay = Math.max(10, Math.min(500000, Math.round(val)));
      } else {
        state[ctrl] = val;
      }
      update(ev.type === 'change' || ev.type === 'focusout');
    }

    root.addEventListener('click', onEvent);
    root.addEventListener('input', onEvent);
    root.addEventListener('change', onEvent);
    root.addEventListener('focusout', onEvent);
    update(true);

    var cleaned = false;
    return function cleanupLabRag() {
      if (cleaned) return;
      cleaned = true;
      root.removeEventListener('click', onEvent);
      root.removeEventListener('input', onEvent);
      root.removeEventListener('change', onEvent);
      root.removeEventListener('focusout', onEvent);
    };
  }

  /* ------------------------------------------------------------------------
     Register Foundations & Application Labs Synchronously
     ------------------------------------------------------------------------ */
  guide.registerLab('lab-sampling', mountLabSampling);
  guide.registerLab('lab-kv-trace', mountLabKvTrace);
  guide.registerLab('lab-rag', mountLabRag);
})(typeof window !== 'undefined' ? window : globalThis);
