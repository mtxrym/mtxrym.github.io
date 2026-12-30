/* ==========================================================================
   LLM Engineering Guide — Track C (Agent Mechanisms) Chapters C1–C3
   Registers 'c1', 'c2', 'c3' on window.LLMGuide
   ========================================================================== */
(function (global) {
  'use strict';

  var guide = global.LLMGuide;
  if (!guide || typeof guide.registerChapters !== 'function') return;

  /* ------------------------------------------------------------------------
     Chapter C1: Agent 运行时、Harness 工程、思考块协议与约束解码
     ------------------------------------------------------------------------ */
  var c1Html = [
    '<div class="reading-guide">',
    '  <p class="reading-guide-title">阅读指引 · 本章定位与阅读策略</p>',
    '  <ul>',
    '    <li><strong>适用角色与难度：</strong><span class="role-chip">Agent 系统工程师</span> <span class="role-chip">AI Infra / 系统工程师</span> · <span class="badge-diff">★★☆</span> · 预计 28 分钟</li>',
    '    <li><strong>前置知识：</strong>熟悉 HTTP JSON API 与多轮对话消息角色（<code>system / user / assistant / tool</code>）；建议结合 <a class="cross-link" href="#a3">↗ A3 推理引擎与前缀缓存</a> 阅读约束解码与树搜索前缀共享部分。</li>',
    '    <li><strong>学习目标：</strong>建立 <code>Agent = Model + Harness</code> 的生产级架构心智；彻底掌握四家主流厂商的 Interleaved Thinking 线协议差异、三代约束解码引擎（Outlines &rarr; XGrammar / LLGuidance / XGrammar-2）的微秒级内核权衡，以及 Durable Execution + SagaLLM 预注册补偿机制。</li>',
    '  </ul>',
    '</div>',

    '<details class="optional-primer">',
    '  <summary><span class="primer-badge">前置补课</span> 还没手写过 50 行原生工具调用循环或还不熟解码采样？先补这两站再进入 Harness 工程</summary>',
    '  <div class="optional-primer-body">',
    '    <p>本章直接切入多厂商思考块签名、约束解码内核与 Saga 持久执行等生产深水区。如果你尚未亲手写过不依赖框架的 Tool-Calling 循环，建议先花 20 分钟补齐以下两站：</p>',
    '    <ul>',
    '      <li><a class="cross-link" href="#f1">↗ F1 · 分词、Chat Template 与解码采样</a>：建立 <code>messages</code> 模板、停用词与 <code>temperature / top_p / min_p</code> 的直觉。</li>',
    '      <li><a class="cross-link" href="#c7">↗ C7 · LLM API 协议、55 行零框架 Agent 与 RAG 入门</a>：跑通完整 <code>system / user / assistant(tool_calls) / tool(tool_call_id)</code> 握手、SSE 分片拼接与 <a class="cross-link" href="#labs/react-stepper">↗ Lab 10 Scenario 0</a>。</li>',
    '    </ul>',
    '    <p>若你已在线上维护过裸 SDK 工具循环，可直接跳过本框，继续下方开篇生产事故解剖。</p>',
    '  </div>',
    '</details>',

    '<div class="problem-opener">',
    '  <div class="problem-opener-label">OPENING ENGINEERING PUZZLE · 一周内的三起生产事故与 40&times; 账单悬崖</div>',
    '  <p><strong>现场故障：</strong>某金融对账与云运维团队上线了一套 15 步工具调用 Agent，底层接入当时最强的旗舰推理模型，却在一周内连续撞上三类完全不同的生产事故——且同一套业务在两个不同工程团队的脚手架下跑完同样 300 条评测轨迹，Token 总成本竟然相差近 <strong><code>40&times;</code></strong>，而最终任务通过率仅差不到 <code>8</code> 个百分点：</p>',
    '  <ul>',
    '    <li><strong>静默参数量纲漂移（HTTP 200 OK 的资金事故）：</strong>模型把财务报表里的“342 万”按人类自然语言习惯填成浮点数 <code>3.42</code>（而非下游结算接口契约要求的最小整数单位 <code>3420000</code>）。经过两位小数汇率换算后，原本 <code>$0.004</code> 的四舍五入截断误差被放大 10<sup>6</sup>&times;，造成 <strong><code>$4,000</code></strong> 的静默账务偏差——接口全程返回 <code>200 OK</code>，告警系统一片安静。</li>',
    '    <li><strong>无约束 JSON 的复利崩溃：</strong>即便旗舰模型单步生成工具调用参数出现括号漏闭合、类型漂移或枚举拼写错误的概率已经压低至 <code>0.8%</code>，串联 15 步后整条轨迹中途崩溃的概率依然按复利膨胀到 1 &minus; (1 &minus; 0.008)<sup>15</sup> = <strong><code>11.35%</code></strong>——每 9 个生产任务就有 1 个半路报错，而连续 5 次全过的生产可靠性 <code>pass^5</code> 更直接腰斩。</li>',
    '    <li><strong>Interleaved Thinking 思考块线协议断裂：</strong>网关为了省日志存储与上下文长度，沿用旧版中间件习惯顺手剥离了历史助手消息里的推理字段。结果热切到 DeepSeek 思考模式时第 2 轮工具调用直接返回 <strong>HTTP 400</strong>；切到 Gemini 3 / 4 时因漏回传多步工具调用中的加密 <code>thoughtSignature</code> 当场触发 <strong>HTTP 4xx</strong> 拒收；切到 Claude 交替思考时虽未立刻报错，却因破坏带签名 <code>thinking</code> 块而击穿前缀 KV 缓存并引发多轮推理退化。</li>',
    '  </ul>',
    '  <p><strong>核心追问：</strong>换参数更大、跑分更高的基座模型，能自动消灭上述三类故障与 40&times; 的成本方差吗？为什么决定生产智能体 SLA 上限的真正瓶颈不是 Prompt 技巧，而是包裹在模型之外的 <strong>Harness（工程脚手架）</strong>、<strong>解码层确定性约束</strong>与<strong>持久执行语义</strong>？</p>',
    '</div>',

    '<h2 id="c1-model-harness">一、第一性原理：从 Agent = LLM + 上下文 + 工具 到 Model + Harness</h2>',
    '<p>在入门教材与原型演示阶段，单智能体通常被概括为一条简洁的公式：<strong><code>Agent = LLM + 上下文 + 工具</code></strong>。大语言模型根据当前上下文分布采样下一步决策，工具把文本意图映射为外部世界的观测空间（Observation Space）与动作空间（Action Space），ReAct 循环把两者编织成“思考 &rarr; 行动 &rarr; 观察 &rarr; 再思考”的反馈闭环。</p>',
    '<p>然而一旦跨越演示原型进入真实生产 SLA（要求 99%+ 语法合法、成本可控、故障可恢复、越权可拦截），这条教学公式就会暴露出致命盲区：它掩盖了模型本身是一个<strong>随机概率采样器</strong>、而外部世界是<strong>确定性且往往不可逆的状态机</strong>这一根本矛盾。因此，现代系统工程把公式改写为 <strong><code>Agent = Model + Harness</code></strong>（与 <a class="cross-link" href="#overview/agent-formula-patterns">↗ 总览 · Agent 核心公式与五大设计模式</a> 保持完全一致）。所谓 <strong>Harness（工程脚手架 / 运行时护栏）</strong>，指的是围绕模型推理接口构建的确定性控制平面，承担 5 项不可替代的核心职责：</p>',
    '<ol>',
    '  <li><strong>上下文确定性装配（Context Assembly）：</strong>以字节级稳定的只增不改（Append-Only）方式组织系统规则、静态工具定义、思考块与历史观测，既保护前缀 KV-Cache 命中率，又把注意力信噪比维持在安全阈值内（详见 <a class="cross-link" href="#c2/kv-cache">↗ C2 KV-Cache 经济学</a>）。</li>',
    '  <li><strong>工具契约与参数保真（Tool &amp; Parameter Fidelity）：</strong>消除量纲歧义、弱类型与脆弱字符串，把外部 API 改造成符合模型认知习惯的确定性接口，并在执行前用程序代码拦截非法参数与高危副作用。</li>',
    '  <li><strong>解码层结构约束（Constrained Decoding）：</strong>将 JSON Schema、正则表达式或上下文无关文法（CFG）编译为下推自动机掩码，在 Logits 采样之前把非法 Token 概率硬置零，从物理上消灭语法错误复利崩溃。</li>',
    '  <li><strong>确定性审核与权限门禁（Deterministic Verification &amp; Permission Gate）：</strong>绝不把关键正确性寄托在“让模型自己再检查一遍”。用编译器、Linter、单元测试、类型校验与分层审批规则充当硬门禁，把模型高自由度提议收束在安全边界内。</li>',
    '  <li><strong>持久执行与可回滚恢复（Durable Execution &amp; Rollback）：</strong>在进程崩溃、网络超时或模型陷入死循环时，依托事件日志重放避免重复支付 LLM Token、凭借预注册补偿逻辑撤销部分落盘的副作用，并保留真实错误栈供模型自纠而非静默吞错。</li>',
    '</ol>',

    '<p>理解 Model 与 Harness 关系时，必须把握贯穿 2024–2026 年大模型工程史的<strong>“去桎梏（Unhobbling）”协同演化律</strong>：<em>基座模型每迭代一代，都会把上一代脆弱的启发式脚手架“吸收进权重里”——例如早期手写的 Few-Shot JSON 正则解析器、固定 CoT 模板与人工重试脚本，如今已被原生工具调用、内建长思维链与强化学习后训练（<a class="cross-link" href="#b4">↗ B4 推理与 RLVR</a>）内化。</em>但这绝不意味着 Harness 正在消亡；恰恰相反，随着模型自主执行步数从 3 步拉长到 30–100 步，Harness 不断向更硬的系统边界迁移：前缀缓存经济学、多厂商思考块协议兼容、微秒级动态约束解码、内核级沙箱隔离（<a class="cross-link" href="#c3">↗ C3</a>）以及可证明信息流安全（<a class="cross-link" href="#c6">↗ C6</a>）。</p>',
    '<p>2026 年三项里程碑实证共同印证了“Harness 是生产成本与稳定性的头号杠杆”：（1）<strong><em>The Scaffold Effect</em>（<code>arXiv:2607.22585</code>，2026-06）</strong>在 300 次受控试验中（Goose / OpenHands-SDK / OpenCode 跨模型评测 50 题 Terminal-Bench Pro）发现，<strong>使用完全相同的基座模型权重</strong>，仅替换外围 Harness 实现，任务通过率仅波动 <code>0–8</code> 个百分点，单已解任务 Token 消耗却拉开了高达 <strong><code>40&times;</code></strong> 的剧烈方差（OpenCode 触发 <code>10&times;</code> 更多无动作空转步）；（2）<strong><em>Harness Engineering: A Source-Code Study of Eleven Systems</em>（<code>arXiv:2609.00006</code>，2026-07）</strong>解剖了 11 款主流编码脚手架（Claude Code、Codex CLI、Gemini CLI、OpenHands、Aider、OpenCode、OpenClaw 等约 400 万行源码），发现 <strong><code>0/11</code> 引入通用 Agent 框架、<code>0/11</code> 用向量 RAG 搜代码、<code>9/11</code> 采用 <code>SKILL.md</code></strong>（对比 <code>8/11</code> 接入 MCP）；（3）<strong>UC Berkeley + Arena Intelligence 的 <code>HarnessTax</code>（<code>arXiv:2612.05657</code>，2026-12-03）</strong>在 7,092 轮跨 Claude Code、Codex CLI 与极简 4 工具 <strong>Pi</strong> 的受控评测中再次证明，同模型准确率几乎无显著差异，成本却波动高达 <strong><code>5.1&times;</code></strong>（如 Terminal-Bench 4.0 上 Claude Code 花费为 Pi 的 <code>2.1&times;</code>，Codex 开启子代理成本飙升 <code>3.0&times;</code> 而精度持平）。决定你每个月烧 1 万美元还是 40 万美元的，往往不是换模型，而是 Harness 的每一处工程细节（详见 <a class="cross-link" href="#c4">↗ C4 编码与多模态 Harness 实战</a>）。</p>',

    '<figure class="diagram-figure">',
    '  <div class="diagram-scroll">',
    '    <svg class="tech-diagram" viewBox="0 0 840 430" role="img" aria-label="图 C1-1：生产级 Agent 等于 Model 加 Harness 的闭环架构，展示五项核心职责、交替思考协议与权限门禁">',
    '      <defs>',
    '        <marker id="c1-d1-arrow-data" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-ink)" />',
    '        </marker>',
    '        <marker id="c1-d1-arrow-ctrl" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-line)" />',
    '        </marker>',
    '      </defs>',
    '      <rect x="0" y="0" width="840" height="430" rx="6" fill="var(--diag-bg)" />',

    '      <!-- Top Band: Harness 5 Duties -->',
    '      <rect x="16" y="14" width="808" height="108" rx="8" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.5" />',
    '      <text x="32" y="38" fill="var(--diag-ink)" font-size="14.5" font-weight="700">Harness 控制平面（决定生产可靠性与成本上限的 5 项核心职责）</text>',
    '      <rect x="28" y="50" width="148" height="58" rx="5" fill="var(--diag-bg)" stroke="var(--diag-blue-stroke)" stroke-width="1.2" />',
    '      <text x="102" y="74" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="600">1. 上下文装配</text>',
    '      <text x="102" y="95" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">只增不改稳定前缀</text>',
    '      <rect x="186" y="50" width="148" height="58" rx="5" fill="var(--diag-bg)" stroke="var(--diag-blue-stroke)" stroke-width="1.2" />',
    '      <text x="260" y="74" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="600">2. 参数保真契约</text>',
    '      <text x="260" y="95" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">整数单位 / Enum</text>',
    '      <rect x="344" y="50" width="148" height="58" rx="5" fill="var(--diag-bg)" stroke="var(--diag-green-stroke)" stroke-width="1.2" />',
    '      <text x="418" y="74" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="600">3. 约束解码</text>',
    '      <text x="418" y="95" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">XGrammar-2 JIT</text>',
    '      <rect x="502" y="50" width="148" height="58" rx="5" fill="var(--diag-bg)" stroke="var(--diag-green-stroke)" stroke-width="1.2" />',
    '      <text x="576" y="74" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="600">4. 权限与审核</text>',
    '      <text x="576" y="95" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">单测 / 策略门禁</text>',
    '      <rect x="660" y="50" width="148" height="58" rx="5" fill="var(--diag-bg)" stroke="var(--diag-coral-stroke)" stroke-width="1.2" />',
    '      <text x="734" y="74" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="600">5. 持久与回滚</text>',
    '      <text x="734" y="95" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">Durable + Saga</text>',

    '      <!-- Dashed Control Corridor -->',
    '      <line x1="179" y1="122" x2="179" y2="166" stroke="var(--diag-line)" stroke-width="1.8" stroke-dasharray="6,4" marker-end="url(#c1-d1-arrow-ctrl)" />',
    '      <text x="192" y="149" fill="var(--diag-ink-muted)" font-size="12.5">前缀装配 + Logit 掩码注入</text>',
    '      <line x1="661" y1="122" x2="661" y2="166" stroke="var(--diag-line)" stroke-width="1.8" stroke-dasharray="6,4" marker-end="url(#c1-d1-arrow-ctrl)" />',
    '      <text x="648" y="149" text-anchor="end" fill="var(--diag-ink-muted)" font-size="12.5">权限门禁 + 步数/预算熔断</text>',

    '      <!-- Middle Row: Model <-> Tool Runtime -->',
    '      <rect x="16" y="170" width="326" height="110" rx="8" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.5" />',
    '      <text x="179" y="196" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="700">Model · 推理核心与交替思考</text>',
    '      <text x="179" y="220" text-anchor="middle" fill="var(--diag-ink)" font-size="12.5">Claude signature · Gemini thoughtSignature</text>',
    '      <text x="179" y="242" text-anchor="middle" fill="var(--diag-ink)" font-size="12.5">DeepSeek reasoning · OpenAI encrypted</text>',
    '      <text x="179" y="264" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">高自由度随机提议者（Proposer）</text>',

    '      <rect x="498" y="170" width="326" height="110" rx="8" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.5" />',
    '      <text x="661" y="196" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="700">工具运行时 · 权限门禁与审核</text>',
    '      <text x="661" y="220" text-anchor="middle" fill="var(--diag-ink)" font-size="12.5">只读并发执行 · 写操作串行幂等校验</text>',
    '      <text x="661" y="242" text-anchor="middle" fill="var(--diag-ink)" font-size="12.5">编译器 / 单测 / 沙箱 / 策略引擎</text>',
    '      <text x="661" y="264" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">确定性审核者与执行器（Reviewer）</text>',

    '      <line x1="342" y1="206" x2="494" y2="206" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#c1-d1-arrow-data)" />',
    '      <text x="420" y="196" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="600">结构化工具调用</text>',
    '      <line x1="498" y1="248" x2="346" y2="248" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#c1-d1-arrow-data)" />',
    '      <text x="420" y="268" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="600">观测 / 原始错栈</text>',

    '      <!-- Bottom Corridor -->',
    '      <line x1="179" y1="320" x2="179" y2="284" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#c1-d1-arrow-data)" />',
    '      <text x="192" y="306" fill="var(--diag-ink)" font-size="12.5">前缀缓存友好输入</text>',
    '      <line x1="661" y1="280" x2="661" y2="316" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#c1-d1-arrow-data)" />',
    '      <text x="648" y="306" text-anchor="end" fill="var(--diag-ink)" font-size="12.5">追加 tool_call_id 观测</text>',

    '      <!-- Bottom Band -->',
    '      <rect x="16" y="320" width="808" height="66" rx="8" fill="var(--diag-slate)" stroke="var(--diag-slate-stroke)" stroke-width="1.5" />',
    '      <text x="420" y="346" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="700">只增不改轨迹日志（Append-Only Raw Provider Blocks + 审计分离）</text>',
    '      <text x="420" y="370" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12.5">同轮原样回传思考块与签名；跨轮或跨厂商故障切换时通过 Wire Projection 受控降级</text>',

    '      <!-- Legend -->',
    '      <line x1="36" y1="410" x2="76" y2="410" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#c1-d1-arrow-data)" />',
    '      <text x="86" y="414" fill="var(--diag-ink)" font-size="12.5">实线：数据流（稳定前缀 / 工具调用 / 观测回填）</text>',
    '      <line x1="446" y1="410" x2="486" y2="410" stroke="var(--diag-line)" stroke-width="1.8" stroke-dasharray="6,4" marker-end="url(#c1-d1-arrow-ctrl)" />',
    '      <text x="496" y="414" fill="var(--diag-ink-muted)" font-size="12.5">虚线：控制流（Logit 掩码 / 权限与熔断）</text>',
    '    </svg>',
    '  </div>',
    '  <figcaption class="diagram-caption">图 C1-1：生产级智能体的 Agent = Model + Harness 闭环架构（实线为只增不改的数据流，虚线为约束解码、权限门禁与熔断控制流）。</figcaption>',
    '</figure>',

    '<h3 id="c1-five-patterns">贯穿全轨的五大工程设计模式</h3>',
    '<p>李博杰在《深入理解 AI Agent》中提炼出五种反复出现于上下文工程、工具协议、编码与语音代理、持续进化及安全防线中的底层工程不变式。这五条模式构成了整个 Track C（C1–C6）的统一骨架：当你面对任何一项新框架或新论文时，先对照这五条模式拆解它的边界，就能在十分钟内看透它的工程本质。</p>',
    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr><th scope="col">设计模式</th><th scope="col">解决的核心痛点</th><th scope="col">关键工程落点</th><th scope="col">Track C 全轨映射</th></tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>1. 提议者—审核者</strong><br>Proposer–Reviewer</td><td>LLM 擅长发散生成与跨领域推理，却无法单靠自检保证 100% 确定性与安全边界</td><td>生成与校验硬解耦：LLM 负责提出动作/补丁，确定性解码掩码、编译器、单测、权限策略或能力解释器充当不可绕过的审核门禁</td><td>本章约束解码 · <a class="cross-link" href="#c4">↗ C4</a> LSP/单测 · <a class="cross-link" href="#c6">↗ C6</a> CaMeL 能力汇点</td></tr>',
    '      <tr><td><strong>2. 渐进式披露</strong><br>Progressive Disclosure</td><td>首轮把全部工具 Schema、技能文档与代码库塞进窗口会瞬间耗尽注意力预算并诱发 Context Rot</td><td>默认只暴露轻量元数据索引（名称与一句话触发条件），命中需求后再按需加载详细说明、脚本或资源本体</td><td><a class="cross-link" href="#c2">↗ C2</a> agentskills.io · <a class="cross-link" href="#c3">↗ C3</a> MCP 按需发现</td></tr>',
    '      <tr><td><strong>3. 只增不改</strong><br>Append-Only</td><td>覆写系统提示、插删工具定义或重排历史消息会击穿 KV-Cache 前缀，令输入账单与 Prefill 延迟暴涨数倍</td><td>锁定静态前缀字节级稳定，采用键排序规范化序列化；进度状态栏与计划复述一律追加到消息尾部</td><td><a class="cross-link" href="#a3">↗ A3</a> RadixAttention · <a class="cross-link" href="#c2/kv-cache">↗ C2 KV 五铁律</a></td></tr>',
    '      <tr><td><strong>4. 边界集 + 保留集</strong><br>Boundary + Retention</td><td>长程任务既不能任由上下文无限膨胀，又不能靠粗糙摘要丢掉关键约束与未解错误栈</td><td>显式区分永驻上下文的最小锚点集合（任务目标、硬约束、未解报错）与可外置/悬崖式裁剪的瞬时大体积观测</td><td><a class="cross-link" href="#c2">↗ C2</a> CliffCompaction · 外部 <code>todo.md</code></td></tr>',
    '      <tr><td><strong>5. 最小 diff + 可回滚</strong><br>Minimal Diff + Rollback</td><td>生产写操作（删库、发邮件、改代码）具有不可逆破坏力，单次幻觉即可能酿成重大故障</td><td>每次写动作保持最小原子变更、强制携带幂等键，并配合沙箱内存快照、<code>git worktree</code> 与 Saga 预注册补偿实现秒级回滚</td><td>本章 SagaLLM · <a class="cross-link" href="#c3">↗ C3</a> Firecracker 快照 · <a class="cross-link" href="#c4">↗ C4</a> SWE-agent ACI</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',

    '<div class="compare-grid">',
    '  <div class="compare-col" data-tone="danger">',
    '    <div class="compare-col-title">反模式：脆弱的“纯提示词包装壳”</div>',
    '    <p>把一切可靠性希望押注在更长的 System Prompt 叮嘱与“模型自我反思”上，缺乏解码层与运行时硬约束。</p>',
    '    <ul>',
    '      <li>靠“请只输出合法 JSON、不要带 Markdown 反引号”祈祷语法正确，15 步复利崩溃率超过 11%。</li>',
    '      <li>中间件扁平化存储消息文本，顺手丢弃思考块与签名，切换推理模型即大面积报错或击穿缓存。</li>',
    '      <li>工具失败时直接吞掉报错或笼统返回“操作失败”，迫使模型反复调用相同错误参数消耗 10–40&times; Token。</li>',
    '    </ul>',
    '  </div>',
    '  <div class="compare-col" data-tone="ok">',
    '    <div class="compare-col-title">推荐模式：生产级确定性 Harness 运行时</div>',
    '    <p>接受模型推理本质上的概率性，把确定性、安全性与经济性下沉到解码掩码、协议保真与持久化状态机。</p>',
    '    <ul>',
    '      <li>启用 XGrammar / XGrammar-2 / LLGuidance 约束解码，在 Logits 采样前硬锁定 100% Schema 合法。</li>',
    '      <li>内部日志以厂商原生块结构持久化，按同轮/跨轮与厂商规则执行精确的线协议投影（Wire Projection）。</li>',
    '      <li>工具参数采用最小整数单位与确定性边界校验，结合 Durable Execution 与预注册补偿消灭重复副作用。</li>',
    '    </ul>',
    '  </div>',
    '</div>',

    '<h2 id="c1-tool-wire-protocol">二、工具调用契约与多厂商 Interleaved Thinking 线协议</h2>',
    '<p>许多初次接触 Agent 开发的工程师容易把 Function / Tool Calling 想象成模型内部的某种专用二进制 RPC。事实上，在线路（Wire）与词表层面，工具调用完全由 <strong>Chat Template 序列化 + 特殊控制 Token + 确定性增量解析器</strong> 三段协作完成：</p>',
    '<ul>',
    '  <li><strong>模板注入与定界符提取：</strong>推理服务端将请求体 <code>tools</code> 数组中的 JSON Schema 按模型训练时的 Chat Template 渲染进提示词前缀（注意：任何工具描述或字段顺序的微小改动都会改变前缀字节序列，详见 <a class="cross-link" href="#c2/kv-cache">↗ C2</a>）。模型在后训练中学会输出带特殊起止定界符的结构化片段（例如 <code>&lt;tool_call&gt;{"name": "settle_invoice", "arguments": {...}}&lt;/tool_call&gt;</code>），服务端解析器实时剥离定界符并封装成标准化的 <code>tool_calls</code> 结构，等待客户端回填对应的 <code>role="tool"</code> 消息。</li>',
    '  <li><strong>并行工具调用与并发安全分流：</strong>现代模型单次助手回复可并发发出多个携带独立 <code>tool_call_id</code> 的调用请求。生产 Harness 应将工具显式标注只读/可并发属性（类似于编码代理中的 <code>isConcurrencySafe()</code> 分流策略，<a class="cross-link" href="#c4">↗ C4</a>）：无状态只读工具（查文档、读文件、只读 SQL）并发执行以压缩墙钟时间，有副作用的写操作严格串行执行并施加权限门禁；无论执行顺序如何，回填给推理接口时必须<strong>按 <code>tool_call_id</code> 一一对应</strong>，漏回任意一个 ID 或顺序错配都会被主流 API 直接拒收。</li>',
    '  <li><strong>参数保真契约（Parameter-Fidelity Contract）：</strong>开篇事故中 <code>$0.004 &rarr; $4,000</code> 的 10<sup>6</sup>&times; 静默漂移揭示了一个常被低估的事实：大语言模型在自然语言“万/亿/千”与程序浮点数之间极易发生量纲错位。生产工具 Schema 必须执行三条铁律：（1）金额、时长、容量一律采用<strong>不可歧义的最小整数单位</strong>并在字段名中显式固化量纲（如 <code>amount_cents: int</code>、<code>timeout_ms: int</code>、<code>limit_bytes: int</code>，绝不用模糊的 <code>amount: float</code>）；（2）所有时间戳强制采用带显式时区偏移的 <code>ISO-8601</code> 字符串（如 <code>2026-12-13T08:00:00Z</code>）；（3）有限状态与业务代码使用严格 <code>enum</code>，并在实际调用外部系统前由确定性代码校验数值上下界与跨字段不变量，校验失败时把<strong>精确字段级报错</strong>回填给模型自纠。</li>',
    '</ul>',

    '<h3 id="c1-thinking-token-protocol">多厂商 Interleaved Thinking 思考块线协议对比</h3>',
    '<p>2025–2026 年，推理模型从“只在开头想一次”全面演进到 <strong>Interleaved Thinking（交替思考）</strong>——模型不仅在首次规划时生成推理链，还在<strong>每一次工具观测返回之后、发出下一次工具调用之前</strong>插入新的内部思考块，用于消化报错、修正假设并调整后续查询。这一能力大幅提升了长程任务成功率，却也彻底改写了多轮工具循环的消息回传契约：不同厂商对“历史思考块能不能删、要不要验签、哪一步必须回传”有着截然不同且极其严格的线协议要求。</p>',

    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr><th scope="col">厂商与模型族</th><th scope="col">思考块线协议与控制参数</th><th scope="col">同回合工具循环回传契约</th><th scope="col">跨用户回合处理与违约后果</th></tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>Anthropic Claude</strong><br>（5.5 &rarr; <strong>Opus / Sonnet 5.6</strong>, 2026-12-21）</td><td>旧代以 <code>interleaved-thinking-2025-05-14</code> 启交替思考；<strong>Opus / Sonnet 5.6 全面切换为常开 Adaptive Thinking</strong>（省略或传 <code>thinking: {"type":"adaptive"}</code>，通过 <code>output_config.effort</code> 控深度，默认 <code>medium</code>；显式关闭思考或传 5.5 的 <code>between_tools</code> 直接返 <strong>HTTP 400</strong>）</td><td>在同一用户回合工具循环中，<strong>必须字节级原样回传</strong>全部 <code>thinking</code>（含 <code>signature</code>）与 <code>redacted_thinking</code>（含 <code>data</code>）块；5.6 新增<strong>跨模型思考块继承</strong>（Opus 5.6 可读 Sonnet 5.6 / Fable 5.2 / Mythos 5.2 块，Sonnet 5.6 可读 Opus 5.5 / 5 块）</td><td><strong>静默解析陷阱：</strong>5.6 响应首块 <code>content[0]</code> 可直接为 <code>thinking</code> 块且计入 <code>max_tokens</code>，客户端须按块类型分拣文本；同轮篡改或丢弃签名块会触发验签失败或击穿 <strong>Prompt Cache</strong></td></tr>',
    '      <tr><td><strong>Google Gemini</strong><br>（2.5 vs 3 / 4）</td><td>内容分片（<code>parts</code>）内嵌加密的 <code>thoughtSignature</code> 字段</td><td><strong>Gemini 2.5</strong> 为可选回传；<strong>Gemini 3 / 4 强制校验</strong>：<strong>并行</strong>函数调用时，<code>thoughtSignature</code> 挂在<strong>第一个</strong> <code>functionCall</code> 分片上；<strong>顺序多步</strong>工具调用中，<strong>每一步</strong>都会签发新签名，客户端必须将所有必需签名原样回传（哪怕开启 <code>minimal</code> 思考级别）</td><td>非函数调用回合签名挂在末尾分片（建议保留）。在 Gemini 3 / 4 工具循环中<strong>遗漏任意一个必需 <code>thoughtSignature</code></strong>，API 直接返回 <strong>HTTP 4xx</strong> 拒收请求</td></tr>',
    '      <tr><td><strong>DeepSeek</strong><br>（R1 / V3.2 / <strong>V4.1-Flash-1214</strong>, 2026-12-14）</td><td>助手消息独立字段 <code>reasoning_content</code> 与可见回答 <code>content</code> 分离；<code>V4.1-Flash-1214</code>（1M 窗口）新增<strong>原生并行工具调用</strong>与可调推理强度</td><td>在<strong>同一个用户回合内（intra-turn）</strong>的连续多步工具调用循环中，<strong>必须原样回传</strong>此前每步助手消息里的 <code>reasoning_content</code>，保证推理链与并行工具规划连续</td><td>一旦进入<strong>新的用户回合（new user turn）</strong>，应主动剥离旧回合的 <code>reasoning_content</code> 以节省窗口；同回合工具循环中遗漏该字段会直接返回 <strong>HTTP 400</strong> 导致轨迹中断</td></tr>',
    '      <tr><td><strong>OpenAI Reasoning</strong><br>（Responses API / <strong>GPT-6.3 Astra</strong>）</td><td>无状态加密载荷 <code>encrypted_content</code>，或服务端托管 <code>previous_response_id</code>；GPT-6.3 Astra（2026-12-11）新增单请求长达 <strong><code>24</code> 小时</strong> 的 <strong>Persistent Mode</strong>（Beta）</td><td>在无状态/零数据留存（ZDR）部署中，需将推理项（reasoning item）连同不透明 <code>encrypted_content</code> 原样回传至下一次请求输入列表</td><td>遗漏加密推理项不会总是硬报错，但模型会丢失当前回合的隐式推理状态，被迫重复探索试错，显著推高输出 Token 与延迟</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',

    '<div class="callout callout-warn">',
    '  <div class="callout-title">多模型网关架构铁律：内部原生块持久化 + 出口线协议投影</div>',
    '  <p>在生产网关中，<strong>严禁</strong>用“单字段扁平字符串 <code>content</code>”作为轨迹持久化数据模型。规范做法是将轨迹存储为<strong>厂商无关的规范事件流 + 厂商原生助手块快照（<code>raw_provider_blocks</code>）</strong>：同一用户回合、同一厂商路由内直接原样透传原生块与加密签名（同时满足验签要求与 KV-Cache 字节级前缀稳定）；仅当开启新的用户回合或发生跨厂商故障切换（Failover）时，才由出口投影器（Wire Projector）执行确定性降级剥离，并把原始思考块保留在独立审计存储中。</p>',
    '</div>',

    '<details class="optional-deep deep-spec">',
    '  <summary>多厂商思考块网关投影（Wire Projection）与跨厂商 Failover 降级规范</summary>',
    '  <div class="optional-deep-body">',
    '    <p>当一个企业级 Agent 平台同时接入 Claude、Gemini 3/4、DeepSeek 与 OpenAI Responses API，且需要在上游限流（HTTP 429）或超时（HTTP 504）时平滑切换备用模型，网关必须把“回合内状态”和“跨回合历史”拆成两套清晰的投影规则：</p>',
    '    <ol>',
    '      <li><strong>同厂商同回合透传（Zero-Mutation Passthrough）：</strong>维护 <code>turn_id</code> 计数器。只要当前请求仍处于同一个 <code>turn_id</code> 且目标路由未切换厂商，投影器直接序列化该回合内所有助手消息的 <code>raw_provider_blocks</code>——Claude 完整保留 <code>thinking.signature</code> 与 <code>redacted_thinking.data</code>，Gemini 3/4 完整保留并行首分片及顺序每步的 <code>thoughtSignature</code>，DeepSeek 完整保留 <code>reasoning_content</code>，OpenAI 保留 <code>encrypted_content</code>。</li>',
    '      <li><strong>新用户回合清理策略（Cross-Turn Hygiene）：</strong>当用户发出新一轮提问（<code>turn_id</code> 递增）时，对 DeepSeek 剥离旧回合的 <code>reasoning_content</code> 以防止历史草稿占满上下文；对 Claude 需结合前缀缓存断点位置决策——若前序回合已打上 <code>cache_control</code> 断点且未接近窗口上限，保留旧块反而能维持缓存前缀不被击穿，直到触发 <a class="cross-link" href="#c2">↗ C2</a> 的悬崖压缩阈值再统一重置。</li>',
    '      <li><strong>跨厂商故障切换（Cross-Provider Failover）：</strong>如果第 4 步工具调用期间 Claude 不可用而切到 Gemini 3 或 DeepSeek，网关绝不可把 Claude 的加密 <code>signature</code> 塞进 Gemini 请求体（会触发 Schema 拒收），而是剥离源厂商加密思考字段，仅投影可见文本、<code>tool_calls</code> 与 <code>tool</code> 观测，并在尾部追加一条简短结构化状态摘要供接管模型恢复上下文。切换动作必须显式记入可观测性 Span 属性（<a class="cross-link" href="#c6">↗ C6</a>），以便事后归因成本与准确率变化。</li>',
    '    </ol>',
    '  </div>',
    '</details>',

    '<h2 id="c1-constrained-decoding">三、三代约束解码内核：从 Outlines、XGrammar 到 LLGuidance 与 XGrammar-2</h2>',
    '<p>在提示词里写一百遍“请务必只输出严格合法的 JSON”，也无法把自回归采样的单步语法错误率压到真正的 <code>0%</code>。只要模型在长上下文、复杂嵌套 Schema 或高温度采样下偶尔漏掉一个右括号、把整数写成带引号字符串，或者吐出一段解释性前缀文本，下游工具调度器就会瞬间解析失败。更致命的是，多步 Agent 面临严格的<strong>几何复利放大</strong>效应。</p>',

    '<div class="formula-card">',
    '  <div class="formula-header">',
    '    <span>约束解码 Logit 屏蔽与多步可靠性复利边界</span>',
    '    <span class="formula-tag">RELIABILITY · C1</span>',
    '  </div>',
    '  <div class="formula-expr">① Logit 硬掩码: z\'_t[v] = z_t[v] + M_t[v], M_t[v] ∈ {0, -∞} ⇒ P(非法 v) = 0\n' +
    '② 语法崩溃复利: P_crash(N) = 1 - (1 - p_syn)^N\n' +
    '③ 端到端轨迹成功: p_task = (p_sem · (1 - p_syn))^N\n' +
    '④ 生产一致性指标: pass^k = (p_task)^k   （与 C6 / Lab 9 完全对齐）</div>',
    '  <dl class="formula-legend">',
    '    <div><dt>M_t[v]</dt><dd>第 t 步由语法自动机生成的词表级二值掩码（合法 0，非法 -&infin;）</dd></div>',
    '    <div><dt>p_syn</dt><dd>单步结构/语法非法概率（无约束典型 0.8%；开启约束解码后硬锁定为 0）</dd></div>',
    '    <div><dt>p_sem</dt><dd>单步工具选择与参数语义正确率（约束解码无法消灭语义错误）</dd></div>',
    '    <div><dt>N, k</dt><dd>轨迹总步数 N（基准 15 步）与连续独立重跑次数 k（基准 5 次）</dd></div>',
    '  </dl>',
    '  <div class="formula-intuition"><strong>工程直觉与数值验证（对齐 <a class="cross-link" href="#c6">↗ C6</a> &amp; <a class="cross-link" href="#labs/calc-9">↗ Lab 9</a>）：</strong>设单步语义正确率 <code>p_sem = 0.98</code>、步数 <code>N = 15</code>。无约束时即使单步语法出错率仅 <code>p_syn = 0.008</code>，仅语法崩溃率就达 <code>1 &minus; 0.992^15 = 11.35%</code>（约每 9 次崩 1 次），耦合任务成功率 <code>p_task = (0.98 &times; 0.992)^15 = 0.654736</code>，连续 5 次全过率 <code>pass^5 = 12.03%</code>。开启 XGrammar 将 <code>p_syn</code> 压至 <code>0</code> 后，<code>p_task</code> 跃升至 <code>0.98^15 = 0.738569</code>，而生产级一致性指标 <strong><code>pass^5</code> 从 <code>12.03%</code> 暴涨至 <code>21.98%</code>（整整 <code>1.83&times;</code> 提升）</strong>！这证明消除看似微小的 <code>0.8%</code> 语法噪声，在长程 Agent 生产指标上能换来接近翻倍的稳定性收益。</div>',
    '</div>',

    '<p>约束解码的核心原理并不神秘：在模型完成当前步 Forward 算出词表 Logits 向量 <em>z<sub>t</sub></em> 后、Softmax 采样前，依据当前语法状态机生成掩码 <em>M<sub>t</sub></em> 将所有非法 Token 的 Logits 置为 <code>-&infin;</code>。但工程界在 2023–2024 年之所以一度谈“约束解码”色变，是因为<strong>朴素实现</strong>每解码一个 Token 都要在 CPU 上用 CFG 栈遍历全部 <code>128,000</code> 个词表项，单步掩码耗时动辄数毫秒，把端到端解码延迟（TPOT）拖慢 <strong><code>&gt;40%</code></strong>。</p>',
    '<p>为了彻底消灭这 <code>&gt;40%</code> 的性能税并适应 Agent 场景下“动态工具列表 + 思考块途中切语法”的严苛需求，约束解码内核在 2023–2026 年完成了三代跃迁：</p>',
    '<ol>',
    '  <li><strong>第一代 Outlines（Willard &amp; Louf，2023）——离线 FSM 预编译索引：</strong>率先把正则表达式与扁平 JSON Schema 编译为有限状态机（FSM），离线预建每个 FSM 状态到合法 Token 集合的查表索引。其局限在 <code>JSONSchemaBench</code> 复杂生产 Schema 上暴露无遗：状态空间爆炸导致冷启动编译经常耗时 <strong><code>40 s – 10+ min</code></strong> 甚至超时，且 FSM 本质上无法表达任意嵌套深度的递归上下文无关文法（CFG）。</li>',
    '  <li><strong>第二代 SGLang Compressed FSM（<code>arXiv:2312.07104</code>）——Jump-Forward 前跳解码：</strong>洞察到结构化输出中存在大段唯一确定的语法骨架（例如 <code>{"action": "query_db", "args": {"sql": "</code>）。引擎把 FSM 中连续无分叉的单路径边压缩成一条长跳边，一次性跳过多个确定性 Token 而不逐个跑 GPU 前向计算（详见 <a class="cross-link" href="#a3">↗ A3 推理引擎</a>），在强模板结构化抽取任务上甚至比无约束解码<strong>更快</strong>。</li>',
    '  <li><strong>第三代 XGrammar（<code>arXiv:2411.15100</code>，MLSys 2025）——字节级 PDA 与自适应词表分割：</strong>已成为 vLLM V1、SGLang 与 TensorRT-LLM 的主流默认约束后端。XGrammar 针对完整递归 CFG，将大词表精确划分为两类：<strong>上下文无关 Token</strong>（合法性仅由当前下推自动机栈顶规则决定，经离线语法上下文展开存入自适应掩码缓存，运行期 <code>O(1)</code> 查表）与<strong>上下文相关 Token</strong>（跨越规则边界、须回溯完整栈）。在 Llama-3.1（<code>128,000</code> 词表）的 JSON 文法上，上下文无关词表高达 <strong><code>126,866 / 128,000</code>（<code>99.11%</code>，严格 <code>&gt;99%</code>）</strong>，运行期真正需要动态校验的上下文相关词表仅有 <strong><code>1,134 / 128,000</code>（<code>0.89%</code>，严格 <code>&lt;1%</code>）</strong>！叠加零拷贝<strong>持久化栈（Persistent Stack）</strong>与 <strong>CPU–GPU 异步重叠</strong>，单步掩码耗时压进 <strong><code>&lt;40 &mu;s</code></strong>（仅为 <code>15 ms</code> GPU 解码步的 <code>0.27%</code>），掩码生成提速 <strong><code>100&times;</code></strong>，端到端 TPOT 损耗趋近于 <code>0%</code>。</li>',
    '  <li><strong>同期路线 LLGuidance（Microsoft Guidance AI，获 OpenAI 2025 年 5 月公开致谢）——Rust 惰性 Earley 与前缀树词表：</strong>针对 XGrammar v1 在动态每请求新 Schema 场景下编译偏慢的痛点，LLGuidance 采用 Rust 编写的<strong>惰性 Earley 解析器（Lazy Earley Parser）</strong>、导数词法分析器（Derivative Lexer）与 Tokenizer Trie，无需重型离线展开即可在标准 JSON 上实现 <strong><code>~50 &mu;s/tok</code></strong> 与极低的首次编译延迟。但 2026 年 CONFETTI 基准评估（引自 <code>arXiv:2601.04426</code>）同时揭示了它的边界：当遇到复杂多分支 Agent 协议文法时，每步掩码延迟会上升至 OpenAI Harmony 格式的 <strong><code>~250 &mu;s/tok</code></strong>，并在 Llama 工具调用格式下飙升至 <strong><code>&gt;1,000 &mu;s/tok</code></strong>。</li>',
    '  <li><strong>前沿演进 XGrammar-2（<code>arXiv:2601.04426</code>，2026）——<code>TagDispatch</code> 途中文法切换与 10 ms JIT 编译：</strong>直击 Agentic LLM 最核心的两个运行期痛点：第一，模型在单次输出中常需要在“自由自然语言/思考链”与“多工具严格结构化调用”之间来回穿梭，XGrammar-2 引入 <strong><code>TagDispatch</code></strong> 原语，在检测到特定起始标签时<strong>于生成中途无缝切换活动文法</strong>，无需中断采样流；第二，通过跨语法公共子结构缓存、自适应 Earley 掩码缓存与即时（JIT）编译机制，将复杂动态 Agent 工具集的文法编译时间从早期的 <strong><code>&gt;1,000 ms</code> 暴降至 <code>~10 ms</code></strong>（提速 <strong><code>&gt;100&times;</code></strong>），彻底消除动态 MCP 工具列表变化引发的首字延迟（TTFT）尖刺。</li>',
    '</ol>',

    '<figure class="diagram-figure">',
    '  <div class="diagram-scroll">',
    '    <svg class="tech-diagram" viewBox="0 0 840 440" role="img" aria-label="图 C1-2：XGrammar 字节级 PDA 词表分割、LLGuidance 惰性 Earley、XGrammar-2 TagDispatch 与解码期 CPU-GPU 异步重叠时序">',
    '      <defs>',
    '        <marker id="c1-d2-arrow-data" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-ink)" />',
    '        </marker>',
    '        <marker id="c1-d2-arrow-ctrl" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-line)" />',
    '        </marker>',
    '      </defs>',
    '      <rect x="0" y="0" width="840" height="440" rx="6" fill="var(--diag-bg)" />',

    '      <!-- Top Row: Input -> 3 Engine Bands -->',
    '      <rect x="16" y="14" width="198" height="154" rx="8" fill="var(--diag-slate)" stroke="var(--diag-slate-stroke)" stroke-width="1.5" />',
    '      <text x="115" y="50" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="700">动态 Agent 语法</text>',
    '      <text x="115" y="78" text-anchor="middle" fill="var(--diag-ink)" font-size="12.5">JSON Schema / CFG</text>',
    '      <text x="115" y="102" text-anchor="middle" fill="var(--diag-ink)" font-size="12.5">思考块 + 多工具切换</text>',
    '      <text x="115" y="130" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">编译期 / 运行期分流</text>',

    '      <line x1="214" y1="37" x2="246" y2="37" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#c1-d2-arrow-data)" />',
    '      <line x1="214" y1="91" x2="246" y2="91" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#c1-d2-arrow-data)" />',
    '      <line x1="214" y1="145" x2="246" y2="145" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#c1-d2-arrow-data)" />',

    '      <rect x="250" y="14" width="574" height="46" rx="7" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.5" />',
    '      <text x="266" y="33" fill="var(--diag-ink)" font-size="13" font-weight="700">XGrammar v1（Byte-Level PDA）：&gt;99% 离线掩码缓存（126,866 / 128k）</text>',
    '      <text x="266" y="51" fill="var(--diag-ink-muted)" font-size="12">&lt;1% 上下文相关词表（1,134 / 128k = 0.89%）走持久化栈 · 单步 &lt;40 &mu;s</text>',

    '      <rect x="250" y="68" width="574" height="46" rx="7" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.5" />',
    '      <text x="266" y="87" fill="var(--diag-ink)" font-size="13" font-weight="700">LLGuidance（Rust 惰性 Earley + Trie）：标准 JSON ~50 &mu;s/tok</text>',
    '      <text x="266" y="105" fill="var(--diag-ink-muted)" font-size="12">动态 Schema 编译快；CONFETTI 复杂分支：Harmony ~250 &mu;s / Llama 工具 &gt;1,000 &mu;s</text>',

    '      <rect x="250" y="122" width="574" height="46" rx="7" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.5" />',
    '      <text x="266" y="141" fill="var(--diag-ink)" font-size="13" font-weight="700">XGrammar-2（TagDispatch + JIT）：生成途中无缝切换思考与结构化文法</text>',
    '      <text x="266" y="159" fill="var(--diag-ink-muted)" font-size="12">跨语法子结构缓存 + 自适应 Earley · JIT 动态编译 &gt;1,000 ms &rarr; ~10 ms（&gt;100&times;）</text>',

    '      <!-- Bottom Swimlane: CPU-GPU Async Overlap -->',
    '      <rect x="16" y="186" width="808" height="210" rx="8" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.5" />',
    '      <text x="32" y="212" fill="var(--diag-ink)" font-size="14" font-weight="700">解码期 CPU–GPU 异步重叠时序（~40 &mu;s 掩码 ≪ 15 ms GPU Decode 步 &rarr; &approx;0% TPOT 税）</text>',

    '      <!-- CPU Lane -->',
    '      <text x="32" y="254" fill="var(--diag-ink)" font-size="13" font-weight="700">CPU 掩码线程</text>',
    '      <rect x="156" y="228" width="174" height="42" rx="5" fill="var(--diag-bg)" stroke="var(--diag-green-stroke)" stroke-width="1.2" />',
    '      <text x="243" y="254" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="600">生成 Mask(t) (~40 &mu;s)</text>',
    '      <rect x="492" y="228" width="174" height="42" rx="5" fill="var(--diag-bg)" stroke="var(--diag-green-stroke)" stroke-width="1.2" />',
    '      <text x="579" y="254" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="600">生成 Mask(t+1)</text>',

    '      <!-- Sync Corridor -->',
    '      <line x1="330" y1="249" x2="410" y2="249" stroke="var(--diag-line)" stroke-width="1.8" stroke-dasharray="6,4" />',
    '      <line x1="410" y1="249" x2="410" y2="320" stroke="var(--diag-line)" stroke-width="1.8" stroke-dasharray="6,4" marker-end="url(#c1-d2-arrow-ctrl)" />',
    '      <text x="243" y="300" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12.5">CPU / GPU 并行重叠，零阻塞</text>',

    '      <line x1="666" y1="249" x2="746" y2="249" stroke="var(--diag-line)" stroke-width="1.8" stroke-dasharray="6,4" />',
    '      <line x1="746" y1="249" x2="746" y2="320" stroke="var(--diag-line)" stroke-width="1.8" stroke-dasharray="6,4" marker-end="url(#c1-d2-arrow-ctrl)" />',
    '      <text x="579" y="300" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12.5">异步传入 -&infin; 非法掩码</text>',

    '      <!-- GPU Lane -->',
    '      <text x="32" y="352" fill="var(--diag-ink)" font-size="13" font-weight="700">GPU 解码流</text>',
    '      <rect x="156" y="324" width="174" height="44" rx="5" fill="var(--diag-bg)" stroke="var(--diag-blue-stroke)" stroke-width="1.2" />',
    '      <text x="243" y="351" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="600">Forward(t) 算 Logits</text>',
    '      <rect x="346" y="324" width="128" height="44" rx="5" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.2" />',
    '      <text x="410" y="351" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="600">掩码 + 采样</text>',
    '      <rect x="492" y="324" width="174" height="44" rx="5" fill="var(--diag-bg)" stroke="var(--diag-blue-stroke)" stroke-width="1.2" />',
    '      <text x="579" y="351" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="600">Forward(t+1)</text>',
    '      <rect x="682" y="324" width="126" height="44" rx="5" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.2" />',
    '      <text x="745" y="351" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="600">掩码 + 采样</text>',

    '      <line x1="330" y1="346" x2="346" y2="346" stroke="var(--diag-ink)" stroke-width="2" />',
    '      <line x1="474" y1="346" x2="488" y2="346" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#c1-d2-arrow-data)" />',
    '      <line x1="666" y1="346" x2="682" y2="346" stroke="var(--diag-ink)" stroke-width="2" />',

    '      <!-- Legend -->',
    '      <line x1="36" y1="418" x2="76" y2="418" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#c1-d2-arrow-data)" />',
    '      <text x="86" y="422" fill="var(--diag-ink)" font-size="12.5">实线：文法路由与 GPU 解码数据流</text>',
    '      <line x1="436" y1="418" x2="476" y2="418" stroke="var(--diag-line)" stroke-width="1.8" stroke-dasharray="6,4" marker-end="url(#c1-d2-arrow-ctrl)" />',
    '      <text x="486" y="422" fill="var(--diag-ink-muted)" font-size="12.5">虚线：CPU 掩码同步控制流（-&infin; 屏蔽）</text>',
    '    </svg>',
    '  </div>',
    '  <figcaption class="diagram-caption">图 C1-2：三代前沿约束解码引擎架构对比（XGrammar v1 / LLGuidance / XGrammar-2 TagDispatch）与解码期 CPU–GPU 异步重叠时序。</figcaption>',
    '</figure>',

    '<div class="formula-card">',
    '  <div class="formula-header">',
    '    <span>约束解码编译—运行期总延迟与 CPU–GPU 掩盖条件</span>',
    '    <span class="formula-tag">LATENCY · C1</span>',
    '  </div>',
    '  <div class="formula-expr">① 异步重叠单步耗时: T_step = max(T_gpu_decode, B_active · T_cpu_mask / P_cpu)\n' +
    '② 单次请求总解码耗时: T_total = T_compile + L_out · T_step\n' +
    '③ 零 TPOT 税充分条件: B_active · T_cpu_mask &lt;= P_cpu · T_gpu_decode</div>',
    '  <dl class="formula-legend">',
    '    <div><dt>T_compile</dt><dd>首次遇到新 Schema 时的冷编译时间（ms），直接计入首字延迟 TTFT</dd></div>',
    '    <div><dt>T_gpu_decode</dt><dd>单步 GPU 批解码前向耗时（典型 12–20 ms，基准取 15 ms）</dd></div>',
    '    <div><dt>T_cpu_mask</dt><dd>单请求 CPU 生成词表掩码耗时（XGrammar &lt;40 &mu;s；LLGuidance Llama 工具 &gt;1,000 &mu;s）</dd></div>',
    '    <div><dt>B_active, P_cpu</dt><dd>同批活跃约束请求数 B_active 与分配给掩码线程池的 CPU 核数 P_cpu</dd></div>',
    '  </dl>',
    '  <div class="formula-intuition"><strong>工程直觉与数值验证：</strong>设 <code>T_gpu_decode = 15 ms</code>、<code>B_active = 64</code> 并发、<code>P_cpu = 4</code> 核、输出 <code>L_out = 200</code> tokens。在 <strong>XGrammar-2</strong> 下，<code>T_compile &approx; 10 ms</code> 且 <code>64 &times; 0.04 ms / 4 = 0.64 ms ≪ 15 ms</code>，掩码完全被 GPU 耗时掩盖，总延迟几乎等于裸解码 <code>3,010 ms</code>；若换用 XGrammar v1 且每请求动态拼装全新 MCP Schema，<code>T_compile &gt; 1,000 ms</code> 会直接把 TTFT 推高整整 1 秒；而在 <strong>LLGuidance</strong> 面对 CONFETTI Llama 工具格式（<code>T_cpu_mask &gt; 1.0 ms</code>）且并发拉满时，<code>64 &times; 1.0 ms / 4 = 16 ms &gt; 15 ms</code>，CPU 掩码线程池反客为主成为瓶颈，开始把每步 TPOT 往外拖长！因此高并发多租户推理集群务必为动态语法打开跨请求子结构缓存与独立掩码线程池监控。</div>',
    '</div>',

    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr><th scope="col">约束引擎 / 方案</th><th scope="col">核心算法与文法能力</th><th scope="col" class="num">冷编译耗时</th><th scope="col" class="num">单步掩码开销</th><th scope="col">适用场景与边界短板</th></tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>无约束提示词</strong></td><td>无硬保证</td><td class="num">0 ms</td><td class="num">0 &mu;s</td><td>开放聊天；15 步工具链语法崩溃率达 ~11.35%</td></tr>',
    '      <tr><td><strong>朴素 CFG 全扫描</strong></td><td>完整递归 CFG</td><td class="num">&lt;5 ms</td><td class="num">数 ms（&gt;40% 拖慢）</td><td>仅限研究原型；每步全扫 128k 词表无法上生产</td></tr>',
    '      <tr><td><strong>Outlines FSM</strong></td><td>预编译 FSM 查表（正则 / 扁平 JSON）</td><td class="num">40 s–10+ min</td><td class="num">极低</td><td>静态小正则；JSONSchemaBench 复杂 Schema 编译超时且不支持递归 CFG</td></tr>',
    '      <tr><td><strong>SGLang Compressed FSM</strong></td><td>压缩单路径 FSM + Jump-Forward</td><td class="num">中</td><td class="num">可反向提速</td><td>固定结构化抽取模板；递归文法能力弱于 PDA/Earley</td></tr>',
    '      <tr><td><strong>XGrammar v1</strong><br>(MLSys 2025)</td><td>字节级 PDA + 自适应掩码缓存 + 持久化栈（完整 CFG）</td><td class="num">百 ms – &gt;1,000 ms</td><td class="num"><strong>&lt;40 &mu;s</strong>（&lt;1% 扫描）</td><td>静态或可复用的递归 CFG；动态每请求新 Schema 时首编译偏慢</td></tr>',
    '      <tr><td><strong>LLGuidance</strong><br>(Rust Lazy Earley)</td><td>惰性 Earley + 导数词法器 + Tokenizer Trie</td><td class="num">极低（数 ms）</td><td class="num">JSON ~50 &mu;s<br>Harmony ~250 &mu;s<br>Llama &gt;1,000 &mu;s</td><td>动态 JSON Schema 启动极快；CONFETTI 复杂多分支工具文法下高并发 CPU 压力显著</td></tr>',
    '      <tr><td><strong>XGrammar-2</strong><br>(2026)</td><td><code>TagDispatch</code> + 跨语法子结构缓存 + 自适应 Earley + JIT</td><td class="num"><strong>~10 ms</strong>（&gt;100&times;）</td><td class="num"><strong>&lt;40–50 &mu;s</strong></td><td><strong>2026 Agentic LLM 首选</strong>：原生支持思考链与多工具文法途中无缝切换</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',

    '<details class="optional-deep deep-derivation">',
    '  <summary>字节级下推自动机（Byte-Level PDA）、BPE 跨边界切分与 TagDispatch 状态转移推导</summary>',
    '  <div class="optional-deep-body">',
    '    <p>为什么不能直接拿 JSON 词法终结符（如 <code>{</code>、<code>:</code>、<code>"</code>）去匹配大模型词表？因为 BPE 分词器为了压缩高频文本子串，往往把多个跨语法角色的控制字符合并成单个 Token——例如 <code>": "</code>、<code>"},\\n  "</code> 甚至同时跨越字符串结尾引号、逗号换行与下一个键起始引号的混合字节串。如果按终结符粗粒度过滤，这些高频多字符 Token 会被误杀，导致模型分布发生严重扭曲（Tokenization Drift）并拉长输出长度。</p>',
    '    <p>XGrammar 的破局之道是将完整 CFG 下沉到<strong>字节级下推自动机（Byte-Level PDA）</strong>：离线阶段对词表中每个 Token 按 UTF-8 原始字节序列逐字节模拟状态转移，把每个规则上下文下“只需看栈顶即可判定合法/非法”的 <code>&gt;99%</code> 词表（Llama-3.1 JSON 上为 <code>126,866 / 128,000</code>）预编译为位图掩码缓存；仅对剩余 <code>&lt;1%</code> 跨越规则边界（触发弹栈回溯父规则）的 Token（<code>1,134 / 128,000 = 0.89%</code>）保留运行期动态校验。同时，遇到多分支歧义或压栈/弹栈时，XGrammar 利用基于树节点的<strong>持久化栈（Persistent Stack）</strong>共享公共祖先路径，使每次分叉与回溯仅为 <code>O(1)</code> 指针移动而零内存深拷贝。</p>',
    '    <p>到了 <strong>XGrammar-2（<code>arXiv:2601.04426</code>）</strong>，引擎进一步把 <code>TagDispatch</code> 形式化为一个顶层有限触发器与多个子文法的组合自动机：当输出流处于自由思考或普通对话态时，掩码器处于直通模式（除禁止非法控制符外几乎零开销）；一旦字节前缀精确匹配注册的起始触发标签（例如 <code>&lt;tool_call&gt;</code> 或多工具路由前缀），自动机立刻压入对应工具的子文法栈并激活 JIT 编译缓存（跨工具共享诸如 JSON 字符串、数字、数组等公共子结构），待子文法匹配闭合标签弹出后自动交还自由生成态——从而在单次前向流中无中断地服务交替思考与多工具调用。</p>',
    '  </div>',
    '</details>',

    '<h2 id="c1-durable-saga">四、持久执行（Durable Execution）vs 检查点与 SagaLLM 补偿语义</h2>',
    '<p>解决了单步工具保真与语法约束后，长程生产 Agent 很快会撞上分布式系统领域最经典的幽灵：<strong>进程半路崩溃与非幂等副作用重复执行</strong>。设想一个运行 25 步的企业采购或工单处理 Agent：第 12 步刚刚调用支付/工单接口完成真实扣款与外部发单，第 13 步尚未落盘时 Kubernetes Pod 因节点抢占或 OOM 被强杀重启。此时系统面临三种截然不同的恢复语义：</p>',
    '<ul>',
    '  <li><strong>重试（Retry）：</strong>只适合无状态或天然幂等的瞬时故障（如上游 API 503、网络抖动），必须配合指数退避与抖动；对非幂等写操作盲目重试会直接制造双扣与重复工单。</li>',
    '  <li><strong>断点续跑（Resume）：</strong>从最近一次持久化状态继续执行，避免重跑前 12 步已支付的数美元 LLM Token 与数分钟墙钟耗时。</li>',
    '  <li><strong>分布式事务补偿（Saga）：</strong>当第 16 步审批被拒或外部下游永久失败时，需要按逆序对前序已经提交成功的外部写副作用（如锁库存、预扣款、创建临时云资源）执行显式撤销动作，将外部世界恢复到业务一致状态。</li>',
    '</ul>',
    '<p>2025–2026 年的工程实践明确划清了<strong>框架级检查点（Checkpointing，如 LangGraph Super-Step Checkpointer）</strong>与<strong>持久执行引擎（Durable Execution，如 Temporal、DBOS、Restate）</strong>之间的能力鸿沟：</p>',

    '<div class="compare-grid">',
    '  <div class="compare-col" data-tone="warn">',
    '    <div class="compare-col-title">框架级 Checkpointer（如 LangGraph）</div>',
    '    <p>在状态图的每个 Super-Step 节点边界落盘序列化状态字典，开发门槛低，但对节点内部的多步外部 I/O 缺乏细粒度事件日志。</p>',
    '    <ul>',
    '      <li>若单个节点内依次调用了“LLM 推理 &rarr; 扣款 API &rarr; 写库”，在扣款后、节点结束前崩溃，重启后整个节点会重跑：不仅多付一遍 LLM 费用，还会触发重复扣款。</li>',
    '      <li>缺少内置确定性重放检验与跨天/跨周级休眠唤醒调度器，适合秒级到分钟级、以只读分析为主的编排任务。</li>',
    '    </ul>',
    '  </div>',
    '  <div class="compare-col" data-tone="ok">',
    '    <div class="compare-col-title">持久执行引擎（Temporal / DBOS / Restate）</div>',
    '    <p>基于事件溯源（Event-Sourced Journal）将每一次非确定性 LLM 调用与外部工具执行封装为独立 Activity，结果落盘后再推进确定性工作流。</p>',
    '    <ul>',
    '      <li><strong>Temporal：</strong>通过事件历史确定性重放已完成的 Activity 返回值（重启零重付 LLM Token）；须严守单次工作流 <strong><code>51,200</code> 条事件上限</strong>，长程 Agent 必须定期通过 <code>Continue-As-New</code> 滚动快照。</li>',
    '      <li><strong>DBOS / Restate：</strong>DBOS 直接把执行日志与业务数据统一落在 PostgreSQL 事务中降低运维组件数；Restate 提供轻量级 Journal + Virtual Objects（按会话 ID 保证单线程互斥），均原生支持跨小时/跨天的人工审批挂起（HITL Suspend）。</li>',
    '    </ul>',
    '  </div>',
    '</div>',

    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr><th scope="col">架构决策轴</th><th scope="col">何时可用普通重试 / Checkpointer</th><th scope="col">何时必须升级至 Durable Execution + Saga</th><th scope="col">核心量化边界</th></tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>1. LLM 重跑成本</strong></td><td>短链路（&le;5 步），单次轨迹成本 &lt;$0.02，失败整条重跑代价可接受</td><td>长程深研/多步编码（15–100 步），重跑损失数美元 Token 与分钟级延迟</td><td>Activity 级缓存避免崩溃后 <code>O(N)</code> 重复计费</td></tr>',
    '      <tr><td><strong>2. 非幂等副作用风险</strong></td><td>纯只读查询、本地临时沙箱草稿、天然幂等 PUT</td><td>资金结算、库存扣减、对外发邮件/工单、生产数据库与云资源变更</td><td>必须强制 <code>Idempotency-Key</code> + 预注册补偿</td></tr>',
    '      <tr><td><strong>3. HITL 挂起时长</strong></td><td>同步对话或 &lt;60 秒内完成确认的交互</td><td>需要人类主管审批、等待 CI 构建或跨小时/跨天异步回调（<a class="cross-link" href="#c4">↗ C4</a>）</td><td>工作流零内存占用休眠，Signal / Webhook 唤醒</td></tr>',
    '      <tr><td><strong>4. 事件历史规模上限</strong></td><td>总工具步数有限且无需跨周常驻循环</td><td>7&times;24 持续值守 Agent 或百步级自治循环</td><td>Temporal <strong><code>51,200</code></strong> 事件硬上限 &rarr; 必须配置 <strong>Continue-As-New</strong></td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',

    '<p>即便引入了持久执行引擎，如果开发者把补偿逻辑写错顺序，仍然会留下一道致命的“崩溃孤儿（Crash-Orphan）”一致性空窗。<strong><code>SagaLLM</code>（VLDB 2025）</strong>在面向智能体事务一致性的系统研究中强调了一条不容违背的<strong>预注册补偿铁律</strong>：<strong>必须先将补偿动作持久化注册进事务日志，再携带幂等键执行正向副作用，且每一条补偿动作本身也必须是幂等的。</strong>一旦把顺序颠倒为“先执行正向扣款、成功后再登记补偿”，只要进程在两者之间的毫秒窗口内崩溃，重启后系统既看不到已完成的扣款记录，也找不到任何补偿清单，资金孤儿就此诞生。完整执行时序如下：</p>',

    '<ol class="step-timeline">',
    '  <li class="step-item">',
    '    <div class="step-head">',
    '      <span class="step-num">01</span>',
    '      <span class="step-title">持久化预注册补偿动作（Persist Compensation First）</span>',
    '      <span class="step-badge">SagaLLM 铁律 #1</span>',
    '    </div>',
    '    <div class="step-body">',
    '      <p>在发起任何不可逆写工具之前，先向持久化日志写入补偿描述 <code>(step_id, undo_tool, undo_args, idempotency_key)</code> 并等待落盘确认。此时外部世界尚未发生任何变更，崩溃零风险。</p>',
    '    </div>',
    '  </li>',
    '  <li class="step-item">',
    '    <div class="step-head">',
    '      <span class="step-num">02</span>',
    '      <span class="step-title">携确定性幂等键执行正向副作用（Forward w/ Idempotency Key）</span>',
    '      <span class="step-badge">SagaLLM 铁律 #2</span>',
    '    </div>',
    '    <div class="step-body">',
    '      <p>向外部 API 提交由 <code>(workflow_id, step_id)</code> 确定性派生的 <code>Idempotency-Key</code>。即使网络超时导致 Activity 自动重试，下游服务端也能识别重复键并返回首次执行结果，根绝双扣或重复发单。</p>',
    '    </div>',
    '  </li>',
    '  <li class="step-item">',
    '    <div class="step-head">',
    '      <span class="step-num">03</span>',
    '      <span class="step-title">落盘事件日志或逆序执行幂等补偿（Replay or Reverse Compensate）</span>',
    '      <span class="step-badge">SagaLLM 铁律 #3</span>',
    '    </div>',
    '    <div class="step-body">',
    '      <p>正向成功则将结果记入 Event Journal（崩溃重放直接返回缓存值）；若后续步骤永久失败或被审批拒绝，工作流严格按 <strong>LIFO 逆序</strong>逐条触发预注册的幂等补偿动作——即便补偿函数因先导未落账而遇到“目标不存在（404）”，也按幂等成功处理。</p>',
    '    </div>',
    '  </li>',
    '  <li class="step-item">',
    '    <div class="step-head">',
    '      <span class="step-num">04</span>',
    '      <span class="step-title">监控历史长度并触发 Continue-As-New 滚动移交</span>',
    '      <span class="step-badge">&lt;51,200 事件红线</span>',
    '    </div>',
    '    <div class="step-body">',
    '      <p>在 Temporal 等事件溯源引擎中，每步循环监测已累积事件数与历史体积（建议在 <code>10,000–20,000</code> 条事件即提前触发，远低于 <code>51,200</code> 硬上限），将压缩后的规范状态与未完成补偿栈打包移交给新执行实例，保证长程 Agent 永不因历史爆仓而异常终止。</p>',
    '    </div>',
    '  </li>',
    '</ol>',

    '<figure class="diagram-figure">',
    '  <div class="diagram-scroll">',
    '    <svg class="tech-diagram" viewBox="0 0 840 432" role="img" aria-label="图 C1-3：框架级 Checkpointer 后置补偿崩溃孤儿窗口与 Durable Execution 加 SagaLLM 预注册补偿时序对比">',
    '      <defs>',
    '        <marker id="c1-d3-arrow-data" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-ink)" />',
    '        </marker>',
    '        <marker id="c1-d3-arrow-ctrl" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-line)" />',
    '        </marker>',
    '      </defs>',
    '      <rect x="0" y="0" width="840" height="432" rx="6" fill="var(--diag-bg)" />',

    '      <!-- Top Anti-Pattern Band -->',
    '      <rect x="16" y="14" width="808" height="142" rx="8" fill="var(--diag-coral)" stroke="var(--diag-coral-stroke)" stroke-width="1.5" />',
    '      <text x="32" y="38" fill="var(--diag-ink)" font-size="14" font-weight="700">反模式：框架 Checkpointer + 后置补偿（存在“崩溃孤儿”一致性空窗）</text>',
    '      <rect x="32" y="54" width="174" height="84" rx="6" fill="var(--diag-bg)" stroke="var(--diag-coral-stroke)" stroke-width="1.2" />',
    '      <text x="119" y="79" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="600">1. 图节点边界快照</text>',
    '      <text x="119" y="102" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">仅存字典状态</text>',
    '      <text x="119" y="122" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">不记录单次 API 调用</text>',

    '      <line x1="206" y1="96" x2="228" y2="96" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#c1-d3-arrow-data)" />',
    '      <rect x="232" y="54" width="174" height="84" rx="6" fill="var(--diag-bg)" stroke="var(--diag-coral-stroke)" stroke-width="1.2" />',
    '      <text x="319" y="79" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="600">2. 正向扣款 / 发单</text>',
    '      <text x="319" y="102" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">外部写副作用</text>',
    '      <text x="319" y="122" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">已在下游落账成功</text>',

    '      <line x1="406" y1="96" x2="428" y2="96" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#c1-d3-arrow-data)" />',
    '      <rect x="432" y="54" width="174" height="84" rx="6" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.5" />',
    '      <text x="519" y="79" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">3. 进程 OOM 崩溃</text>',
    '      <text x="519" y="102" text-anchor="middle" fill="var(--diag-ink)" font-size="12">补偿尚未登记!</text>',
    '      <text x="519" y="122" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">形成崩溃孤儿副作用</text>',

    '      <line x1="606" y1="96" x2="628" y2="96" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#c1-d3-arrow-data)" />',
    '      <rect x="632" y="54" width="174" height="84" rx="6" fill="var(--diag-bg)" stroke="var(--diag-coral-stroke)" stroke-width="1.2" />',
    '      <text x="719" y="79" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="600">4. 从旧快照重跑</text>',
    '      <text x="719" y="102" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">重付 LLM 费用</text>',
    '      <text x="719" y="122" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">触发双扣 / 重复发单</text>',

    '      <!-- Bottom Production Band -->',
    '      <rect x="16" y="172" width="808" height="218" rx="8" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.5" />',
    '      <text x="32" y="196" fill="var(--diag-ink)" font-size="14" font-weight="700">生产模式：Durable Execution 事件日志 + SagaLLM 预注册补偿铁律</text>',

    '      <rect x="32" y="212" width="174" height="64" rx="6" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.4" />',
    '      <text x="119" y="238" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">1. 先持久化补偿</text>',
    '      <text x="119" y="260" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">预注册补偿至日志</text>',

    '      <line x1="206" y1="244" x2="228" y2="244" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#c1-d3-arrow-data)" />',
    '      <rect x="232" y="212" width="174" height="64" rx="6" fill="var(--diag-bg)" stroke="var(--diag-green-stroke)" stroke-width="1.2" />',
    '      <text x="319" y="238" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="600">2. 幂等正向执行</text>',
    '      <text x="319" y="260" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">携 Idempotency-Key</text>',

    '      <line x1="406" y1="244" x2="428" y2="244" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#c1-d3-arrow-data)" />',
    '      <rect x="432" y="212" width="174" height="64" rx="6" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.2" />',
    '      <text x="519" y="238" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="600">3. 写 Event Journal</text>',
    '      <text x="519" y="260" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">崩溃重放免重付 Token</text>',

    '      <line x1="606" y1="244" x2="628" y2="244" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#c1-d3-arrow-data)" />',
    '      <rect x="632" y="212" width="174" height="64" rx="6" fill="var(--diag-slate)" stroke="var(--diag-slate-stroke)" stroke-width="1.2" />',
    '      <text x="719" y="238" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="600">4. 51,200 事件红线</text>',
    '      <text x="719" y="260" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">Continue-As-New 移交</text>',

    '      <!-- Rollback Lane -->',
    '      <line x1="519" y1="276" x2="519" y2="308" stroke="var(--diag-line)" stroke-width="1.8" stroke-dasharray="6,4" marker-end="url(#c1-d3-arrow-ctrl)" />',
    '      <text x="532" y="297" fill="var(--diag-ink-muted)" font-size="12">下游永久失败 / 审批驳回</text>',
    '      <rect x="96" y="312" width="648" height="62" rx="6" fill="var(--diag-bg)" stroke="var(--diag-coral-stroke)" stroke-width="1.4" stroke-dasharray="5,3" />',
    '      <text x="420" y="338" text-anchor="middle" fill="var(--diag-ink)" font-size="13.5" font-weight="700">LIFO 逆序执行预注册幂等补偿（零孤儿窗口 · 零重复扣款）</text>',
    '      <text x="420" y="360" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">任意步骤崩溃重启后，先导未执行则幂等空过，已执行则安全撤销；已落盘 LLM Activity 零重付</text>',

    '      <!-- Legend -->',
    '      <line x1="36" y1="412" x2="76" y2="412" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#c1-d3-arrow-data)" />',
    '      <text x="86" y="416" fill="var(--diag-ink)" font-size="12.5">实线：正向执行与事件落盘流</text>',
    '      <line x1="436" y1="412" x2="476" y2="412" stroke="var(--diag-line)" stroke-width="1.8" stroke-dasharray="6,4" marker-end="url(#c1-d3-arrow-ctrl)" />',
    '      <text x="486" y="416" fill="var(--diag-ink-muted)" font-size="12.5">虚线：故障触发的逆序幂等补偿流</text>',
    '    </svg>',
    '  </div>',
    '  <figcaption class="diagram-caption">图 C1-3：框架级 Checkpointer 的崩溃孤儿窗口 vs Durable Execution 事件日志 + SagaLLM 预注册补偿闭环。</figcaption>',
    '</figure>',

    '<div class="formula-card">',
    '  <div class="formula-header">',
    '    <span>长程崩溃重跑期望成本与孤儿一致性窗口模型</span>',
    '    <span class="formula-tag">DURABILITY · C1</span>',
    '  </div>',
    '  <div class="formula-expr">① 无事件日志崩溃浪费: ΔC_waste = Σ_{t=0}^{k-1} C_llm(t)   （第 k 步崩溃重跑前 k 步）\n' +
    '② Activity 日志化浪费: ΔC_durable &lt;= C_llm(k)   （仅重跑当前未落盘单步）\n' +
    '③ 孤儿副作用概率: P_orphan(后置登记) ≈ λ_crash · Δt_gap &gt; 0；P_orphan(预注册) = 0</div>',
    '  <dl class="formula-legend">',
    '    <div><dt>C_llm(t)</dt><dd>第 t 步模型推理与工具前向成本（美元）</dd></div>',
    '    <div><dt>k</dt><dd>发生进程抢占、OOM 或节点重启时所处的轨迹步号</dd></div>',
    '    <div><dt>&lambda;_crash</dt><dd>竞价实例抢占或 Pod 异常终止速率（次/秒）</dd></div>',
    '    <div><dt>&Delta;t_gap</dt><dd>正向外部写入提交后至后置补偿落盘前的脆弱时间窗口（ms–s）</dd></div>',
    '  </dl>',
    '  <div class="formula-intuition"><strong>工程直觉与数值验证：</strong>以 <a class="cross-link" href="#c2/kv-cache">↗ C2</a> 的 20 轮基准 Agent（总输入账单 <code>$0.2495</code>，若无缓存则 <code>$1.4550</code>）为例，若任务在第 14 步遭遇抢占崩溃：无 Activity 日志的系统重跑前 14 步不仅额外浪费约 <code>65%</code> 的累计成本与数十秒墙钟时间，还可能因为重放时间错开导致 5 分钟 Prompt Cache 过期（雪上加霜）；而 Durable Execution 直接从事件日志中以微秒级内存重放还原前 14 步输出，将浪费严格封顶在单步 <code>C_llm(14)</code> 以内，并凭 SagaLLM 预注册将孤儿副作用概率硬压到 <code>0</code>。</div>',
    '</div>',

    '<details class="optional-deep deep-runbook">',
    '  <summary>Temporal 51,200 事件上限与确定性重放（NondeterminismError）排障手册</summary>',
    '  <div class="optional-deep-body">',
    '    <p>把 Agent 接入 Temporal 这类事件溯源工作流引擎时，新手最容易在上线两周后踩中两个隐蔽深坑：</p>',
    '    <ol>',
    '      <li><strong>工作流主函数内的非确定性污染：</strong>Temporal 重放恢复时，会从第 1 行重新执行 Workflow 代码并把每一步发出的命令序列与历史 Event Journal 逐条比对。如果在 Workflow 主函数里直接调用了 <code>datetime.now()</code>、<code>uuid.uuid4()</code>、随机数或直接发起 <code>httpx.post()</code> 请求 LLM（而未包成 Activity），重启重放瞬间就会因为生成的参数或命令顺序不一致触发 <code>NondeterminismError</code>，把整条任务死锁在重放循环里。正确做法是：所有时间读取走引擎确定性时钟 <code>workflow.now()</code>，所有 LLM 调用、工具执行与随机数生成全部下沉到 Activity。</li>',
    '      <li><strong>长程循环撞破 <code>51,200</code> 事件硬天花板：</strong>每执行一次 LLM Activity 及其对应的工具调用、定时器、心跳信号，通常会产生 <code>6–12</code> 条事件历史（加上重试可能更多）。对于 7&times;24 持续监听工单的异步 Agent 或长达数千步的自治任务，历史很快会逼近 Temporal 服务端强制的 <strong><code>51,200</code> 条事件上限</strong>（或 <code>50 MB</code> 历史体积上限）并被直接终止。工程规范是在循环头部持续检查 <code>workflow.info().is_continue_as_new_suggested()</code> 或自定义阈值（如 <code>events &gt;= 15,000</code>），将压缩后的状态摘要与活跃 Saga 补偿列表序列化后调用 <code>continue_as_new(state)</code> 移交至全新历史分段。</li>',
    '    </ol>',
    '  </div>',
    '</details>',

    '<h2 id="c1-code-skeleton">五、生产级实现：Harness 主循环、思考块线协议与 Durable Saga</h2>',
    '<p>下方三组可切换的生产级代码片段完整展示了本章最核心的三层落地机制：（1）带思考块原生块保真、并发只读/串行写分流、参数保真校验与预算熔断的 Harness 主循环；（2）Anthropic / Gemini 3-4 / DeepSeek / OpenAI 四厂商 Interleaved Thinking 线协议报文对照；（3）遵循 SagaLLM 预注册铁律与 Temporal <code>51,200</code> 事件滚动保护的持久执行 Activity 封装。</p>',

    '<div class="code-tabs" data-code-tabs>',
    '  <div class="code-tablist" role="tablist" aria-label="C1 生产级 Harness、思考块线协议与持久执行代码实现">',
    '    <button type="button" role="tab" aria-selected="true" data-tab-idx="0">Harness 主循环 (Python)</button>',
    '    <button type="button" role="tab" aria-selected="false" data-tab-idx="1">四厂商思考块线协议 (JSON)</button>',
    '    <button type="button" role="tab" aria-selected="false" data-tab-idx="2">Durable Saga 预注册 (Python)</button>',
    '  </div>',
    '  <div class="code-tab-panel" role="tabpanel" data-tab-idx="0">',
    '    <pre class="code-block" data-title="harness_loop.py"><code data-lang="python">' +
    'from concurrent.futures import ThreadPoolExecutor\n' +
    'from dataclasses import dataclass\n' +
    'import json\n' +
    'from typing import Any, Callable\n' +
    '\n' +
    'STATIC_SYS_PROMPT = "你是金融对账 Agent。金额必须用整数分(amount_cents)，时间为 ISO-8601 UTC。"\n' +
    '@dataclass(frozen=True)\n' +
    'class ToolSpec:\n' +
    '    name: str\n' +
    '    schema: dict[str, Any]\n' +
    '    handler: Callable[[dict[str, Any]], dict[str, Any]]\n' +
    '    is_concurrency_safe: bool = False  # 仅无副作用只读工具允许并发\n' +
    '\n' +
    '@dataclass\n' +
    'class BudgetGuard:\n' +
    '    max_steps: int = 15\n' +
    '    max_cost_usd: float = 1.50\n' +
    '    spent_usd: float = 0.0\n' +
    '    consecutive_errors: int = 0\n' +
    '\n' +
    'class ProductionHarness:\n' +
    '    def __init__(self, llm_client: Any, tools: dict[str, ToolSpec], schema: dict[str, Any]):\n' +
    '        self.llm, self.tools, self.output_schema = llm_client, tools, schema\n' +
    '    def _validate_args(self, name: str, args: dict[str, Any]) -&gt; str | None:\n' +
    '        if name == "settle_invoice":\n' +
    '            cents = args.get("amount_cents")\n' +
    '            if isinstance(cents, bool) or not isinstance(cents, int) or cents &lt;= 0 or cents &gt; 5_000_000_000:\n' +
    '                return "CONTRACT_ERROR: amount_cents 必须为正整数分且 &lt;= 5e9"\n' +
    '        return None\n' +
    '    def _dispatch_calls(self, calls: list[dict[str, Any]]) -&gt; list[tuple[str, dict[str, Any]]]:\n' +
    '        reads = [c for c in calls if self.tools[c["name"]].is_concurrency_safe]\n' +
    '        writes = [c for c in calls if not self.tools[c["name"]].is_concurrency_safe]\n' +
    '        results: dict[str, dict[str, Any]] = {}\n' +
    '        with ThreadPoolExecutor(max_workers=8) as pool:\n' +
    '            futs = {c["id"]: pool.submit(self._run_one, c) for c in reads}\n' +
    '            for cid, fut in futs.items():\n' +
    '                results[cid] = fut.result(timeout=10.0)\n' +
    '        for c in writes:  # 写操作严格串行，避免竞态与越权\n' +
    '            results[c["id"]] = self._run_one(c)\n' +
    '        return [(c["id"], results[c["id"]]) for c in calls]\n' +
    '    def _run_one(self, call: dict[str, Any]) -&gt; dict[str, Any]:\n' +
    '        err = self._validate_args(call["name"], call["arguments"])\n' +
    '        if err:\n' +
    '            return {"ok": False, "error": err}\n' +
    '        try:\n' +
    '            return {"ok": True, "data": self.tools[call["name"]].handler(call["arguments"])}\n' +
    '        except Exception as exc:  # 保留真实错误栈，绝不静默吞错\n' +
    '            return {"ok": False, "error": f"{type(exc).__name__}: {exc}"}\n' +
    '    def run(self, user_query: str, verify_fn: Callable[[str], bool]) -&gt; dict[str, Any]:\n' +
    '        guard = BudgetGuard()\n' +
    '        # 只增不改消息日志：固定静态系统前缀，保障前缀 KV-Cache 命中\n' +
    '        messages: list[dict[str, Any]] = [\n' +
    '            {"role": "system", "content": STATIC_SYS_PROMPT},\n' +
    '            {"role": "user", "content": user_query},\n' +
    '        ]\n' +
    '        for step in range(guard.max_steps):\n' +
    '            if guard.spent_usd &gt;= guard.max_cost_usd:\n' +
    '                return {"status": "aborted_budget", "steps": step}\n' +
    '            reply = self.llm.generate(messages, tools=list(self.tools.values()), schema=self.output_schema)\n' +
    '            guard.spent_usd += reply.cost_usd\n' +
    '            # 关键不变式：同回合原样回传 raw_provider_blocks（含签名思考块 / reasoning_content）\n' +
    '            messages.append(reply.raw_assistant_message)\n' +
    '            if not reply.tool_calls:\n' +
    '                if verify_fn(reply.text):\n' +
    '                    return {"status": "ok", "answer": reply.text, "steps": step + 1}\n' +
    '                messages.append({"role": "user", "content": "确定性校验未通过，请按规则修正。"})\n' +
    '                continue\n' +
    '            for call_id, res in self._dispatch_calls(reply.tool_calls):\n' +
    '                guard.consecutive_errors = 0 if res["ok"] else guard.consecutive_errors + 1\n' +
    '                canonical = json.dumps(res, ensure_ascii=False, sort_keys=True)\n' +
    '                messages.append({"role": "tool", "tool_call_id": call_id, "content": canonical})\n' +
    '            if guard.consecutive_errors &gt;= 4:\n' +
    '                return {"status": "aborted_error_loop", "steps": step + 1}\n' +
    '        return {"status": "aborted_max_steps", "steps": guard.max_steps}' +
    '</code></pre>',
    '  </div>',
    '  <div class="code-tab-panel" role="tabpanel" data-tab-idx="1" hidden>',
    '    <pre class="code-block" data-title="interleaved_thinking_wire.json"><code data-lang="json">' +
    '{\n' +
    '  "anthropic_claude_interleaved": {\n' +
    '    "http_header": "anthropic-beta: interleaved-thinking-2025-05-14",\n' +
    '    "thinking_config": {\n' +
    '      "type": "adaptive",\n' +
    '      "effort": "high",\n' +
    '      "max_tokens": 16384\n' +
    '    },\n' +
    '    "assistant_message_echo_within_tool_loop": {\n' +
    '      "role": "assistant",\n' +
    '      "content": [\n' +
    '        {\n' +
    '          "type": "thinking",\n' +
    '          "thinking": "账单金额为 342 万，须转换为整数分 342000000 后调用结算接口。",\n' +
    '          "signature": "EqoBCkYIAxgCIkB9vM...opaque_crypto_signature...=="\n' +
    '        },\n' +
    '        {\n' +
    '          "type": "redacted_thinking",\n' +
    '          "data": "Cm0Kc2VjdXJlX3JlZGFjdGVkX2Jsb2Nr..."\n' +
    '        },\n' +
    '        {\n' +
    '          "type": "tool_use",\n' +
    '          "id": "toolu_01A9xK",\n' +
    '          "name": "settle_invoice",\n' +
    '          "input": { "invoice_id": "INV-9021", "amount_cents": 342000000 }\n' +
    '        }\n' +
    '      ]\n' +
    '    }\n' +
    '  },\n' +
    '  "google_gemini_3_and_4": {\n' +
    '    "rule_parallel": "thoughtSignature sits on the FIRST functionCall part",\n' +
    '    "rule_sequential": "EVERY sequential step emits a signature; omitting ANY returns HTTP 4xx",\n' +
    '    "model_turn_parts_echo": [\n' +
    '      {\n' +
    '        "functionCall": { "name": "fetch_ledger", "args": { "account": "A-102" } },\n' +
    '        "thoughtSignature": "CiYKJGRlZmF1bHRfc2lnX3BhcmFsbGVsX2ZpcnN0..."\n' +
    '      },\n' +
    '      {\n' +
    '        "functionCall": { "name": "fetch_fx_rate", "args": { "pair": "USD/CNY" } }\n' +
    '      }\n' +
    '    ]\n' +
    '  },\n' +
    '  "deepseek_reasoner": {\n' +
    '    "intra_turn_rule": "MUST echo reasoning_content on every tool loop step (else HTTP 400)",\n' +
    '    "new_user_turn_rule": "Strip prior-turn reasoning_content to save context budget",\n' +
    '    "assistant_message_echo": {\n' +
    '      "role": "assistant",\n' +
    '      "reasoning_content": "先查总账余额再核对汇率，避免跨币种误差。",\n' +
    '      "content": "",\n' +
    '      "tool_calls": [\n' +
    '        {\n' +
    '          "id": "call_ds_01",\n' +
    '          "type": "function",\n' +
    '          "function": { "name": "fetch_ledger", "arguments": "{\\"account\\":\\"A-102\\"}" }\n' +
    '        }\n' +
    '      ]\n' +
    '    }\n' +
    '  },\n' +
    '  "openai_responses_api": {\n' +
    '    "stateless_mode": "Echo opaque reasoning item encrypted_content verbatim",\n' +
    '    "reasoning_item": {\n' +
    '      "type": "reasoning",\n' +
    '      "id": "rs_67f89c1a",\n' +
    '      "encrypted_content": "gAAAAABn...opaque_encrypted_reasoning_state..."\n' +
    '    }\n' +
    '  }\n' +
    '}' +
    '</code></pre>',
    '  </div>',
    '  <div class="code-tab-panel" role="tabpanel" data-tab-idx="2" hidden>',
    '    <pre class="code-block" data-title="durable_saga_activity.py"><code data-lang="python">' +
    'from dataclasses import dataclass, field\n' +
    'import hashlib\n' +
    'from typing import Any\n' +
    '\n' +
    'TEMPORAL_SAFE_ROLLOVER_EVENTS = 15_000  # 远低于 51,200 硬上限，提前触发 Continue-As-New\n' +
    '\n' +
    '@dataclass\n' +
    'class CompensationRecord:\n' +
    '    step_id: str\n' +
    '    undo_activity: str\n' +
    '    undo_payload: dict[str, Any]\n' +
    '    idempotency_key: str\n' +
    '\n' +
    '@dataclass\n' +
    'class DurableAgentState:\n' +
    '    workflow_id: str\n' +
    '    step_index: int = 0\n' +
    '    history_events: int = 0\n' +
    '    compensations: list[CompensationRecord] = field(default_factory=list)\n' +
    '    summary_checkpoint: str = ""\n' +
    '\n' +
    'def make_idempotency_key(workflow_id: str, step_id: str, op: str) -&gt; str:\n' +
    '    raw = f"{workflow_id}:{step_id}:{op}".encode("utf-8")\n' +
    '    return hashlib.sha256(raw).hexdigest()[:32]\n' +
    '\n' +
    'async def execute_saga_side_effect(\n' +
    '    ctx: Any,\n' +
    '    state: DurableAgentState,\n' +
    '    forward_activity: str,\n' +
    '    forward_payload: dict[str, Any],\n' +
    '    undo_activity: str,\n' +
    '    undo_payload: dict[str, Any],\n' +
    ') -&gt; dict[str, Any]:\n' +
    '    step_id = f"step-{state.step_index}"\n' +
    '    fwd_key = make_idempotency_key(state.workflow_id, step_id, forward_activity)\n' +
    '    undo_key = make_idempotency_key(state.workflow_id, step_id, undo_activity)\n' +
    '    record = CompensationRecord(step_id, undo_activity, undo_payload, undo_key)\n' +
    '\n' +
    '    # SagaLLM 铁律 #1：先持久化预注册补偿动作，杜绝崩溃孤儿窗口\n' +
    '    await ctx.execute_activity("persist_compensation_log", record, idempotency_key=undo_key)\n' +
    '    state.compensations.append(record)\n' +
    '    state.history_events += 3\n' +
    '\n' +
    '    # SagaLLM 铁律 #2：再携确定性幂等键执行正向外部副作用\n' +
    '    payload_with_key = dict(forward_payload, idempotency_key=fwd_key)\n' +
    '    result = await ctx.execute_activity(forward_activity, payload_with_key)\n' +
    '    state.step_index += 1\n' +
    '    state.history_events += 3\n' +
    '    return result\n' +
    '\n' +
    'async def rollback_compensations_lifo(ctx: Any, state: DurableAgentState) -&gt; list[str]:\n' +
    '    # SagaLLM 铁律 #3：LIFO 逆序触发幂等补偿（404/已撤销视为成功）\n' +
    '    rolled_back: list[str] = []\n' +
    '    while state.compensations:\n' +
    '        rec = state.compensations.pop()\n' +
    '        undo_req = dict(rec.undo_payload, idempotency_key=rec.idempotency_key)\n' +
    '        await ctx.execute_activity(rec.undo_activity, undo_req)\n' +
    '        rolled_back.append(rec.step_id)\n' +
    '        state.history_events += 3\n' +
    '    return rolled_back\n' +
    '\n' +
    'def should_continue_as_new(ctx: Any, state: DurableAgentState) -&gt; bool:\n' +
    '    return (\n' +
    '        ctx.is_continue_as_new_suggested()\n' +
    '        or state.history_events &gt;= TEMPORAL_SAFE_ROLLOVER_EVENTS\n' +
    '    )' +
    '</code></pre>',
    '  </div>',
    '</div>',

    '<h2 id="c1-workflows-vs-agents">六、编排谱系与选型权衡：Anthropic 五种工作流 vs 自主智能体</h2>',
    '<p>打牢了单步工具契约、约束解码与持久执行地基后，系统架构师面临的下一个决定成本与 SLA 的核心问题是：<strong>控制流究竟应该交给确定性代码（Workflow），还是交给模型在运行期自主决策（Autonomous Agent）？</strong></p>',
    '<p>在必须依赖环境动态反馈的任务中，智能体内部推理循环通常演化为四种形态：（1）<strong>ReAct</strong>：交错执行“思考—行动—观测”，通用性最强但缺乏全局视野；（2）<strong>Plan-and-Execute</strong>：先显式生成任务清单/DAG 再分步执行，并在每步观测后修订剩余计划，显著降低长程偏航；（3）<strong>Reflection / Reflexion</strong>：消费编译器报错、单元测试失败或策略审计器等<strong>外部确定性信号</strong>进行有界自纠（注意：缺乏外部新信息的“纯模型自我反思”往往导致反复妥协或自我强化幻觉）；（4）<strong>Tree / MCTS 搜索</strong>：同时展开多条候选执行分支并由过程验证器打分剪枝，直接受益于 <a class="cross-link" href="#a3">↗ A3</a> SGLang RadixAttention 的写时复制前缀树复用。</p>',
    '<p>然而，Anthropic 在工程里程碑文章 <em>Building Effective Agents</em>（2024-12）中立下了一条至今依然适用且价值千金的边界：<strong>工作流（Workflows）</strong>由预定义的确定性代码编排 LLM 与工具，<strong>自主智能体（Autonomous Agents）</strong>则由 LLM 自主决定下一步调用什么工具以及何时停止。下表对比了 Anthropic 归纳的五种确定性工作流与开放自主循环的选型维度：</p>',

    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr><th scope="col">编排形态</th><th scope="col">控制权归属</th><th scope="col">可预测性与审计</th><th scope="col">Token / 延迟特征</th><th scope="col">适用场景与典型失效模式</th></tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>1. Prompt Chaining</strong><br>提示词串联</td><td>确定性代码</td><td>极高（每阶段可设程序门禁）</td><td>线性低开销、方差极小</td><td>固定分阶段文档编译、结构化翻译与合规审校；上游信息遗漏会单向传播至下游</td></tr>',
    '      <tr><td><strong>2. Routing</strong><br>意图与难度路由</td><td>轻量分类器 + 代码</td><td>高（物理隔离各分支提示）</td><td>低（避免全量工具灌入）</td><td>工单分流、简单/复杂查询分派至小/大模型；分类边界样本误判会落入错误专长分支</td></tr>',
    '      <tr><td><strong>3. Parallelization</strong><br>分段并行 / 多数投票</td><td>确定性代码</td><td>高</td><td>高并发吞吐、低墙钟延迟</td><td>多维度安全审查、并行代码 Diff 审计、Best-of-N 投票；须防并行子输出语义冲突</td></tr>',
    '      <tr><td><strong>4. Orchestrator–Workers</strong><br>动态编排—并行执行</td><td>中心 LLM 分解 + 并行 Worker</td><td>中高（受限于中心分解质量）</td><td>中高（随子任务数扩展）</td><td>跨多文件代码重构、多数据源深研综合；子任务粒度切分失当会制造重复探索（<a class="cross-link" href="#c5">↗ C5</a>）</td></tr>',
    '      <tr><td><strong>5. Evaluator–Optimizer</strong><br>生成—评审闭环</td><td>循环代码 + 确定性/LLM 评审</td><td>高（有界 2–4 轮收敛）</td><td>中等且上限可控</td><td>有明确验收标准的 SQL 修复、单测驱动修补；评审指标含糊时会陷入无效震荡</td></tr>',
    '      <tr><td><strong>6. Autonomous Agent</strong><br>开放 ReAct / 自主循环</td><td><strong>LLM 动态主导</strong></td><td>低（路径无法静态穷举）</td><td>高方差、长尾成本极高</td><td>未知代码库修 Bug、开放式线上根因定位；缺少步数/预算熔断与沙箱极易失控</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',

    '<div class="callout callout-info">',
    '  <div class="callout-title">架构选型金律：从最简确定性工作流起步，仅在步骤数无法静态编码时升级</div>',
    '  <p>能用确定性工作流写死的控制逻辑，<strong>绝不要为了追时髦升级为无界自主循环</strong>。在大多数企业审批、ETL 清洗与结构化文档生产场景中，Prompt Chaining + Routing + Evaluator-Optimizer 可以用 <code>1/4–1/10</code> 的 Token 预算获得更高的生产确定性；只有当任务步数无法预先穷举、下一步完全取决于上一轮环境观测（例如未知仓库排错）时，才启用自主 Agent，并同步配齐最大步数熔断、费用上限、权限门禁与确定性验证器。</p>',
    '</div>',

    '<h3 id="c1-react-lab">交互实验：ReAct / Harness 轨迹步进与护栏消融</h3>',
    '<p>通过下方交互式轨迹步进器，逐帧对比“裸 ReAct 循环”与“开启 Harness 护栏（参数保真校验、真实错栈保留、熔断机制）”在真实生产排错任务中的轨迹分叉，也可打开 <a class="cross-link" href="#labs/react-stepper">↗ Lab 10 全屏实验室</a> 切换更多攻击与消融场景：</p>',
    '<div class="lab-mount" data-lab="react-stepper"></div>',

    '<h2 id="c1-pitfalls">七、线上排障 Runbook 与谬误反驳</h2>',
    '<div class="runbook-box">',
    '  <p class="runbook-title">ON-CALL RUNBOOK · C1 Agent 运行时、思考块协议与约束解码高频排障</p>',
    '  <div class="data-table-wrap">',
    '    <table class="data-table runbook-table">',
    '      <thead>',
    '        <tr><th scope="col">故障症状 (Symptom)</th><th scope="col">核心观测信号 (Signal)</th><th scope="col">根因机制 (Root Cause)</th><th scope="col">工程止血与根治 (Fix)</th></tr>',
    '      </thead>',
    '      <tbody>',
    '        <tr><td>切换 Gemini 3 / 4 后多步工具链在第 2 步大面积失败</td><td>上游返回 <strong>HTTP 4xx</strong>，报错提示缺少或篡改 <code>thoughtSignature</code></td><td>中间件仅透传了 <code>functionCall</code> 参数，漏回传并行首分片或顺序每步签发的加密 <code>thoughtSignature</code></td><td>立即切换为 <code>raw_provider_blocks</code> 原样透传；在网关单测中加入并行/顺序双场景签名完整性断言</td></tr>',
    '        <tr><td>DeepSeek 思考模式工具循环随机中断</td><td>同回合第 2 轮调用收到 <strong>HTTP 400</strong>，提示 <code>reasoning_content</code> 缺失</td><td>历史日志清理钩子未区分“同回合内”与“跨新用户回合”，提前删掉了当前回合助手消息里的 <code>reasoning_content</code></td><td>引入显式 <code>turn_id</code> 边界：同回合工具循环强制原样回传，仅在 <code>turn_id</code> 递增后剥离旧回合推理字段</td></tr>',
    '        <tr><td>接入动态 MCP 工具列表后首字延迟（TTFT）暴涨 &gt;1 s</td><td>推理引擎 CPU 占用尖刺，<code>grammar_compile_ms</code> P99 突破 <code>1,000 ms</code></td><td>使用 XGrammar v1 或 Outlines FSM 对每请求动态变化的大 JSON Schema 反复冷编译</td><td>升级至 <strong>XGrammar-2</strong> 启用 <code>~10 ms</code> JIT 与跨语法子结构缓存，并配合 <a class="cross-link" href="#c2">↗ C2</a> 稳定工具集减少 Schema 抖动</td></tr>',
    '        <tr><td>高并发下开启 LLGuidance 后 TPOT 明显变慢</td><td>GPU 利用率下降，CPU 掩码线程池队列堆积，单步掩码耗时 <code>&gt;1,000 &mu;s</code></td><td>触及 CONFETTI 复杂多分支工具格式（如 Llama 工具格式 <code>&gt;1,000 &mu;s</code>），并发乘积超过 <code>P_cpu &middot; T_gpu_decode</code></td><td>扩充独立掩码 CPU 核或切换至 XGrammar-2 自适应缓存；简化工具 Schema 中过度嵌套的 <code>anyOf/oneOf</code> 分支</td></tr>',
    '        <tr><td>长程值守 Agent 运行数小时后被编排引擎强杀</td><td>Temporal 报错 <code>EventHistoryLimitExceeded</code>，历史条数撞上 <strong><code>51,200</code></strong></td><td>无限 ReAct / 轮询循环持续追加 Activity 事件，未调用 <code>Continue-As-New</code> 滚动截断历史</td><td>在主循环增加事件计数阈值（如 <code>&ge;15,000</code> 条或引擎建议标志），压缩状态并自动 <code>continue_as_new</code> 移交</td></tr>',
    '        <tr><td>Pod 抢占重启后外部结算系统出现重复扣款或孤儿订单</td><td>外部账务对账差异，日志显示正向扣款后无对应补偿记录</td><td>仅用框架 Checkpointer 或采用“先写外部、后记补偿”顺序，进程在间隙崩溃形成孤儿副作用</td><td>迁移至 Temporal / DBOS / Restate 持久执行；严格落实 <strong>SagaLLM 预注册补偿</strong> + 下游确定性 <code>Idempotency-Key</code></td></tr>',
    '      </tbody>',
    '    </table>',
    '  </div>',
    '</div>',

    '<div class="pitfall-box">',
    '  <p class="callout-title">高频生产误区与量化反驳</p>',
    '  <ul>',
    '    <li><strong>误区一（“换用最强旗舰模型就能省掉 Harness 工程与约束解码”）：</strong>在 15 步工具链中，即便单步无约束 JSON 出错率压低至 <code>0.8%</code>，复利崩溃率仍高达 <code>11.35%</code>，且 <code>pass^5</code> 会从 <code>21.98%</code> 暴跌至 <code>12.03%</code>；同时 <em>The Scaffold Effect</em>（<code>arXiv:2607.22585</code>）实证相同模型跨脚手架 Token 成本可差 <strong><code>40&times;</code></strong>，<code>HarnessTax</code>（<code>arXiv:2612.05657</code>）更在生产脚手架间测出高达 <strong><code>5.1&times;</code></strong> 成本差，而量纲契约缺失造成的 <code>$4,000</code> 静默漂移更不会因换模型而归零。</li>',
    '    <li><strong>误区二（“约束解码在线上必然带来 &gt;40% 延迟税，高并发不能开”）：</strong>那是第一代朴素 CPU 全词表扫描的旧黄历。XGrammar 将 Llama-3.1 JSON 的上下文相关扫描压到 <code>1,134 / 128,000</code>（<code>0.89%</code>，<code>&lt;40 &mu;s/tok</code>）并与 GPU 异步重叠，端到端 TPOT 损耗趋近于零；XGrammar-2 更把动态编译从 <code>&gt;1,000 ms</code> 压进 <code>~10 ms</code> 并支持 <code>TagDispatch</code> 途中切换。</li>',
    '    <li><strong>误区三（“清理消息里的思考块和加密签名能帮我省下大笔 Token 费”）：</strong>同回合工具循环中删掉 <code>reasoning_content</code> 会让 DeepSeek 直接返 <code>HTTP 400</code>，漏掉 <code>thoughtSignature</code> 会让 Gemini 3/4 直接返 <code>HTTP 4xx</code>，而 Claude Opus/Sonnet 5.6 更是常开 Adaptive Thinking（关闭思考或传 <code>between_tools</code> 直接返 <code>400</code>，篡改签名块则击穿前缀缓存）——省钱变成事故与涨价。</li>',
    '    <li><strong>误区四（“有了框架 Checkpointer 就等于拥有了持久执行和事务回滚”）：</strong>节点边界快照无法记录节点内部每一次外部 API 调用，在写副作用提交后、节点快照前崩溃就会触发重跑双扣；生产写操作必须结合事件溯源 Activity 日志与 <strong>SagaLLM 先注册补偿、后执行幂等正向操作</strong>的铁律。</li>',
    '    <li><strong>误区五（“工作流太死板，所有企业业务都该一步到位上全自主 ReAct 智能体”）：</strong>把步骤可静态编排的业务强行交给无界自主循环，只会平白引入长尾成本方差与不可审计路径；Anthropic 五种确定性工作流在多数确定性任务上既更便宜（<code>1/4–1/10</code> Token）又具备更高的 SLA 稳定性。</li>',
    '  </ul>',
    '</div>',

    '<h2 id="c1-summary">八、本章速查、小结、思考题与参考文献</h2>',
    '<div class="cheatsheet-box">',
    '  <h3 id="c1-cheatsheet">本章工程速查表</h3>',
    '  <div class="data-table-wrap">',
    '    <table class="cheatsheet-table">',
    '      <thead>',
    '        <tr><th scope="col">核心维度</th><th scope="col">生产级标准做法</th><th scope="col" class="num">关键量化 / 协议锚点</th></tr>',
    '      </thead>',
    '      <tbody>',
    '        <tr><td><strong>系统架构公式</strong></td><td><code>Agent = Model + Harness</code>（5 大职责 + 李博杰 5 大模式）</td><td class="num">2607.22585 40&times; · HarnessTax 5.1&times;<br>0/11 通用框架</td></tr>',
    '        <tr><td><strong>参数保真契约</strong></td><td>最小整数单位（<code>amount_cents</code>）+ <code>ISO-8601</code> + 严格 <code>enum</code> + 前置代码校验</td><td class="num">杜绝 $0.004 &rarr; $4,000 静默漂移</td></tr>',
    '        <tr><td><strong>Interleaved Thinking</strong></td><td>同回合原样透传原生块：Claude 5.6 常开 Adaptive / Gemini <code>thoughtSignature</code> / DeepSeek-V4.1-Flash-1214 并行工具+<code>reasoning_content</code> / OpenAI</td><td class="num">Gemini 3/4 缺签名 4xx<br>Claude 5.6 关思考 400 · DeepSeek 400</td></tr>',
    '        <tr><td><strong>约束解码内核</strong></td><td>首选 XGrammar-2（<code>TagDispatch</code> + JIT）或 XGrammar v1；动态小 JSON 可选 LLGuidance（留意复杂工具分支）</td><td class="num">&lt;1% 扫描 · &lt;40 &mu;s/tok · JIT ~10 ms</td></tr>',
    '        <tr><td><strong>可靠性增益</strong></td><td><code>p_task = (p_sem &middot; (1 &minus; p_syn))^N</code>，开启约束消除 <code>p_syn</code></td><td class="num">15 步 pass^5: 12.03% &rarr; 21.98% (1.83&times;)</td></tr>',
    '        <tr><td><strong>持久执行与补偿</strong></td><td>Temporal / DBOS / Restate + SagaLLM 预注册补偿 + 幂等键 + <code>Continue-As-New</code></td><td class="num">严守 Temporal 51,200 事件上限</td></tr>',
    '        <tr><td><strong>编排选型纪律</strong></td><td>优先 Anthropic 5 种确定性工作流，仅动态反馈任务使用自主 Agent</td><td class="num">强制 max_steps、预算与并发分流</td></tr>',
    '      </tbody>',
    '    </table>',
    '  </div>',
    '</div>',

    '<div class="chapter-summary">',
    '  <h3 id="c1-takeaways">本章小结</h3>',
    '  <ul>',
    '    <li>生产级智能体遵循 <strong><code>Agent = Model + Harness</code></strong>；<em>The Scaffold Effect</em>（<code>arXiv:2607.22585</code>，40&times;）、11 脚手架 4M-LOC 源码研究（<code>arXiv:2609.00006</code>）与 <code>HarnessTax</code>（<code>arXiv:2612.05657</code>，5.1&times;）共同证实外围工程决定成本与可靠性上限。</li>',
    '    <li>多厂商 Interleaved Thinking 线协议持续演进且存在刚性差异：网关必须以原生块持久化，适配 Claude 5.6 常开 Adaptive Thinking（<code>content[0]</code> 可能为 thinking 块、支持跨模型继承）、Gemini 3/4 强制 <code>thoughtSignature</code>、DeepSeek-V4.1-Flash-1214 并行工具 + <code>reasoning_content</code> 与 OpenAI <code>encrypted_content</code>。</li>',
    '    <li>三代约束解码将结构化输出从 Outlines 的分钟级编译与朴素 CFG 的 <code>&gt;40%</code> 延迟税，推进到 XGrammar <code>&lt;40 &mu;s/tok</code>（<code>&lt;1%</code> 上下文相关词表）、LLGuidance 惰性 Earley 以及 XGrammar-2 <code>TagDispatch</code> + <code>~10 ms</code> JIT，在 15 步轨迹上将 <code>pass^5</code> 拉升 <code>1.83&times;</code>。</li>',
    '    <li>长程写操作必须用 Durable Execution（Temporal/DBOS/Restate + Continue-As-New 防 <code>51,200</code> 上限）与 <strong>SagaLLM 预注册补偿铁律</strong> 取代裸节点 Checkpointer，彻底闭合崩溃孤儿与双扣窗口。</li>',
    '    <li>编排架构坚持“能用确定性工作流就不用无界自主循环”，把自由度留给真正需要环境反馈驱动的步骤。</li>',
    '  </ul>',
    '</div>',

    '<h3 id="c1-questions">思考题</h3>',
    '<div class="thought-questions">',
    '  <ol>',
    '    <li>',
    '      <span class="badge-diff">★☆☆</span> <strong>复利误差与约束解码边界：</strong>某 15 步财务结算 Agent 在无约束解码下单步语法错误率 <code>p_syn = 0.8%</code>、单步语义正确率 <code>p_sem = 98%</code>。启用 XGrammar 后，单次任务成功率 <code>p_task</code> 与连续 5 次全过率 <code>pass^5</code> 分别发生多大变化？为什么约束解码无法独自消灭 <code>$4,000</code> 量纲漂移事故？',
    '      <details>',
    '        <summary>查看参考思路</summary>',
    '        <div>',
    '          <p>无约束时 <code>p_task = (0.98 &times; 0.992)^15 = 0.654736</code>，<code>pass^5 = 0.654736^5 = 12.03%</code>；启用 XGrammar 将 <code>p_syn</code> 硬清零后，<code>p_task = 0.98^15 = 0.738569</code>（提升 <code>+8.38 pp</code>），而连续 5 次全过率 <code>pass^5</code> 从 <code>12.03%</code> 跃升至 <strong><code>21.98%</code>（<code>1.83&times;</code> 提升）</strong>。</p>',
    '          <p>但约束解码只校验词法与 Schema 类型（例如检查字段是否为合法整数或浮点数），无法分辨模型把“342 万元”误填成 <code>342</code> 还是 <code>342000000</code>。消除语义与量纲错误必须依靠参数保真契约（最小整数单位命名 + 合理值域校验）以及确定性外部审核器。</p>',
    '        </div>',
    '      </details>',
    '    </li>',
    '    <li>',
    '      <span class="badge-diff">★★☆</span> <strong>高并发约束解码引擎选型：</strong>某自建 vLLM 集群单步 GPU 解码耗时 <code>15 ms</code>，每个推理节点为 CPU 掩码线程池预留 <code>4</code> 核，峰值并发 <code>B = 64</code> 条带复杂 Llama 工具调用文法的 Agent 请求，且每分钟都有新租户注册自定义 MCP Schema。对比 XGrammar v1、LLGuidance 与 XGrammar-2，分别会出现什么瓶颈？应如何选型？',
    '      <details>',
    '        <summary>查看参考思路</summary>',
    '        <div>',
    '          <p>按公式 <code>B &middot; T_cpu_mask / P_cpu &le; T_gpu_decode</code> 核算：<strong>LLGuidance</strong> 在 CONFETTI Llama 工具格式下单步掩码可达 <code>&gt;1,000 &mu;s</code>（<code>1 ms</code>），64 并发分摊到 4 核需要 <code>64 &times; 1.0 / 4 = 16 ms &gt; 15 ms</code>，CPU 掩码线程反客为主拖慢每步 TPOT；<strong>XGrammar v1</strong> 运行期仅 <code>64 &times; 0.04 / 4 = 0.64 ms ≪ 15 ms</code>，但每分钟新租户动态 Schema 触发 <code>&gt;1,000 ms</code> 冷编译会制造严重 TTFT 毛刺；<strong>XGrammar-2</strong> 凭借 <code>~10 ms</code> JIT 跨语法子结构缓存与 <code>TagDispatch</code>，同时兼顾极低 TTFT 与零 TPOT 税，是该场景的最优解。</p>',
    '        </div>',
    '      </details>',
    '    </li>',
    '    <li>',
    '      <span class="badge-diff">★★☆</span> <strong>多厂商思考块网关 Failover 设计：</strong>线上网关在第 3 步顺序工具调用期间遭遇 Gemini 3 限流（HTTP 429），需要自动切换到 DeepSeek Reasoner 续跑第 4 步。如果网关直接把前 3 步历史原封不动转发给 DeepSeek 会发生什么？请给出零报错且可审计的转换方案。',
    '      <details>',
    '        <summary>查看参考思路</summary>',
    '        <div>',
    '          <p>直接转发会双重踩雷：一是 Gemini 专有的加密 <code>thoughtSignature</code> 字段不符合 DeepSeek Chat Completions Schema 导致校验报错；二是前 3 步历史里缺少 DeepSeek 要求的同回合 <code>reasoning_content</code>，若按同回合拼接极易触发 HTTP 400。</p>',
    '          <p>规范做法是在网关出口投影层识别“跨厂商 Failover 边界”：剥离源厂商加密签名字段，把前 3 步已完成工具调用与观测压缩为新用户回合的确定性上下文交接块（使 DeepSeek 将第 4 步视为全新回合的起点，不再要求历史 <code>reasoning_content</code>），同时把完整原始 <code>thoughtSignature</code> 写入独立审计表并在 OTel Span 中标记 <code>failover=true</code>。</p>',
    '        </div>',
    '      </details>',
    '    </li>',
    '    <li>',
    '      <span class="badge-diff">★★★</span> <strong>SagaLLM 崩溃时序取证：</strong>假设某采购 Agent 执行“锁库存 &rarr; 扣款 &rarr; 发物流单”三步外部写操作。请分析如果开发者把“扣款”补偿逻辑写在正向扣款成功之后（后置注册），在哪些具体故障时刻会造成永久资金孤儿？改用 SagaLLM 预注册后，如果在“预注册补偿落盘后、正向扣款发出前”崩溃，逆序补偿执行时会不会误退一笔从未扣除的款项？',
    '      <details>',
    '        <summary>查看参考思路</summary>',
    '        <div>',
    '          <p>采用后置注册时，只要进程在“支付网关已提交扣款 &rarr; 本地把退款补偿写入日志”之间崩溃（或支付网关提交成功但 HTTP 响应超时丢包），重启后工作流日志里既没有成功记录也没有退款补偿条目，这笔钱就成为无人认领的永久资金孤儿；若框架重试节点，更会触发二次扣款。</p>',
    '          <p>改用 <strong>SagaLLM 预注册 + 幂等补偿</strong> 后，即使进程在“预注册退款记录落盘后、正向扣款发出前”崩溃并触发回滚，退款补偿函数会携带正向扣款的确定性 <code>idempotency_key</code> 查询支付网关——发现该键对应的扣款根本不存在（或返回 <code>404 / NOT_FOUND</code>）时直接幂等返回成功，既绝不误退款，也彻底消灭了崩溃孤儿窗口。</p>',
    '        </div>',
    '      </details>',
    '    </li>',
    '  </ol>',
    '</div>',

    '<h3 id="c1-refs">参考文献</h3>',
    '<ol class="ref-list">',
    '  <li><span class="ref-venue">MLSys 2025</span> <strong>Yixin Dong et al.</strong> <em>XGrammar: Flexible and Efficient Structured Generation Engine for Large Language Models</em>. <a href="https://arxiv.org/abs/2411.15100" target="_blank" rel="noopener noreferrer">arXiv:2411.15100</a> — 字节级 PDA、自适应词表掩码缓存与 CPU–GPU 异步重叠核心论文。</li>',
    '  <li><span class="ref-venue">arXiv 2026</span> <strong>XGrammar-2 Authors.</strong> <em>XGrammar-2: Efficient Dynamic Structured Generation Engine for Agentic LLMs</em> (2026-01). <a href="https://arxiv.org/abs/2601.04426" target="_blank" rel="noopener noreferrer">arXiv:2601.04426</a> — <code>TagDispatch</code> 途中切换、跨语法 JIT 编译（<code>~10 ms</code>）与 CONFETTI 对比评测。</li>',
    '  <li><span class="ref-venue">NeurIPS 2024</span> <strong>Lianmin Zheng et al.</strong> <em>SGLang: Efficient Execution of Structured Language Model Programs</em>. <a href="https://arxiv.org/abs/2312.07104" target="_blank" rel="noopener noreferrer">arXiv:2312.07104</a> — Compressed FSM Jump-Forward 前跳解码与 RadixAttention 前缀树共享。</li>',
    '  <li><span class="ref-venue">arXiv 2026-06</span> <strong>Scaffold Effect Authors.</strong> <em>The Scaffold Effect in Coding Agents: Harness Choice as a Hidden Variable in Coding-Agent Evaluation</em> (2026-06-08). <a href="https://arxiv.org/abs/2607.22585" target="_blank" rel="noopener noreferrer">arXiv:2607.22585</a> — 300 次受控试验（Goose / OpenHands-SDK / OpenCode）实证同模型跨脚手架高达 <code>40&times;</code> Token 成本方差与 <code>0–8 pp</code> 通过率波动。</li>',
    '  <li><span class="ref-venue">arXiv 2026-07</span> <strong>Harness Anatomy Authors.</strong> <em>Harness Engineering: Anatomy, Architecture, and Evolution of Coding Agents — A Source-Code Study of Eleven Systems</em> (2026-07-15). <a href="https://arxiv.org/abs/2609.00006" target="_blank" rel="noopener noreferrer">arXiv:2609.00006</a> — 剖析 11 款生产编码脚手架 ~400 万行源码（<code>0/11</code> 引入通用 Agent 框架、<code>0/11</code> 用向量 RAG 搜代码、<code>9/11</code> 采用 <code>SKILL.md</code>）。</li>',
    '  <li><span class="ref-venue">arXiv 2026-12</span> <strong>Melissa Z. Pan, Ion Stoica, Matei Zaharia et al. (UC Berkeley / Arena).</strong> <em>HarnessTax: Quantifying the Hidden Cost of Agent Harnesses</em> (2026-12-03). <a href="https://arxiv.org/abs/2612.05657" target="_blank" rel="noopener noreferrer">arXiv:2612.05657</a> — 7,092 轮跨 Claude Code / Codex CLI / Pi 实证最高 <code>5.1&times;</code> 成本差与 4 工具极简帕累托前沿。</li>',
    '  <li><span class="ref-venue">Anthropic 2026-12</span> <strong>Anthropic.</strong> <em>Claude Opus 5.6 &amp; Sonnet 5.6 Release &amp; Migration Guide</em> (2026-12-21). <a href="https://www.anthropic.com/claude-opus-5-6-and-sonnet-5-6" target="_blank" rel="noopener noreferrer">announcement</a> · <a href="https://platform.claude.com/docs/en/models/sonnet-5-6/migration-guide" target="_blank" rel="noopener noreferrer">migration-guide</a> · <a href="https://platform.claude.com/docs/en/build-with-claude/extended-thinking" target="_blank" rel="noopener noreferrer">extended-thinking</a> — 常开 Adaptive Thinking、<code>effort</code> 分级与跨模型思考块继承规范。</li>',
    '  <li><span class="ref-venue">Google &amp; DeepSeek 2026</span> <strong>Google AI Studio</strong> <em>Thought Signatures (Gemini 2.5/3/4)</em> (<a href="https://ai.google.dev/gemini-api/docs/generate-content/thought-signatures" target="_blank" rel="noopener noreferrer">docs</a>) · <strong>DeepSeek</strong> <em>Thinking Mode &amp; V4.1-Flash-1214</em> (2026-12-14, <a href="https://api-docs.deepseek.com/guides/thinking_mode/" target="_blank" rel="noopener noreferrer">thinking_mode</a>) — 强制签名回传、原生并行工具调用与 <code>reasoning_content</code> 线协议。</li>',
    '  <li><span class="ref-venue">Anthropic / NeurIPS / ICLR</span> <strong>Building Effective Agents</strong> (<a href="https://www.anthropic.com/research/building-effective-agents" target="_blank" rel="noopener noreferrer">Anthropic</a>) · <em>SWE-agent</em> (<a href="https://arxiv.org/abs/2405.15793" target="_blank" rel="noopener noreferrer">arXiv:2405.15793</a>) · <em>OpenHands</em> (<a href="https://arxiv.org/abs/2407.16741" target="_blank" rel="noopener noreferrer">arXiv:2407.16741</a>) · <a href="https://docs.vllm.ai/en/latest/usage/v1_guide/" target="_blank" rel="noopener noreferrer">vLLM V1 Structured Outputs</a>。</li>',
    '  <li><span class="ref-venue">开源专著 2026</span> <strong>李博杰.</strong> 《深入理解 AI Agent：设计原理与工程实践》（v3.0/v3.1, 111 实验, Apache-2.0, 2026）. <a href="https://github.com/bojieli/ai-agent-book" target="_blank" rel="noopener noreferrer">github.com/bojieli/ai-agent-book</a> · <a href="https://bojieli.github.io/ai-agent-book/astro/" target="_blank" rel="noopener noreferrer">在线阅读</a> — <code>Agent = Model + Harness</code> 与五大设计模式权威论述。</li>',
    '</ol>'
  ].join('\n');

  /* ------------------------------------------------------------------------
     Chapter C2: 上下文工程、KV-Cache 经济学、Skills 与记忆架构
     ------------------------------------------------------------------------ */
  var c2Html = [
    '<div class="reading-guide">',
    '  <p class="reading-guide-title">阅读指引 · 本章定位与阅读策略</p>',
    '  <ul>',
    '    <li><strong>适用角色与难度：</strong><span class="role-chip">Agent 系统工程师</span> <span class="role-chip">AI Infra / 系统工程师</span> · <span class="badge-diff">★★☆</span> · 预计 30 分钟</li>',
    '    <li><strong>前置知识：</strong>理解 <a class="cross-link" href="#c1">↗ C1</a> Agent 核心循环、只增不改原则与 <a class="cross-link" href="#c1/c1-constrained-decoding">↗ C1 约束解码掩码</a>；建议先阅读 <a class="cross-link" href="#a3">↗ A3 KV-Cache 显存与 RadixAttention</a> 以及 <a class="cross-link" href="#b1">↗ B1 RoPE 与长上下文注意力</a>。</li>',
    '    <li><strong>学习目标：</strong>看穿“大上下文窗口等于免费无限内存”的工程错觉；熟练推导多厂商 Prompt Caching 写入附加费回本边界与 <code>5.83&times;</code> 账单 / <code>12.60&times;</code> Prefill 雪崩账本；掌握 <code>CliffCompaction</code>、<code>agentskills.io</code> 三级披露与 CSA 安全红线，以及双时态知识图谱（Zep/Graphiti）与 Hybrid RAG 闭环。</li>',
    '  </ul>',
    '</div>',

    '<div class="problem-opener">',
    '  <div class="problem-opener-label">OPENING ENGINEERING PUZZLE · 一行时间戳如何引爆 5.83&times; 账单与 12.6&times; 算力雪崩</div>',
    '  <p><strong>现场故障：</strong>某研发团队把编码与分析 Agent 的系统提示词升级为“实时感知时间”——仅仅在 System Prompt 第一行加了一句 <code>Current time: 2026-12-13T08:15:32Z</code>，同时在每轮按业务场景动态增删几个工具定义；为了“多省钱”，另一位工程师还顺手把每轮末尾的临时消息块全都打上了 Anthropic <code>1h</code> 长缓存 TTL 标签。结果上线三天，账单与集群监控同时拉响红色告警：</p>',
    '  <ul>',
    '    <li><strong>首行时间戳击穿全前缀缓存：</strong>在标准 20 轮工具循环（固定系统提示 <code>4,000</code> + 工具定义 <code>6,000</code> + 每轮新增观测 <code>1,500</code> tokens，累计输入 <strong><code>485,000</code></strong> tokens）中，前缀 KV-Cache 命中率从 <strong><code>92.06%</code> 瞬间暴跌至 <code>0.0%</code></strong>。单次任务输入账单从 <code>$0.2495</code> 飙升至 <code>$1.4550</code>（<strong><code>5.83&times;</code></strong>），而自建或上游推理集群的线性 Prefill 计算量从 <code>38,500</code> 暴增至 <code>485,000</code> tokens（<strong><code>12.60&times;</code></strong>），在 M/M/1 排队模型下瞬间打爆 TTFT 尾延迟。</li>',
    '    <li><strong>1h 写入附加费反向涨价陷阱：</strong>给只会被后续读 <code>0–1</code> 次的滚动尾部块误挂 <code>1h</code> 缓存（写入价格 <code>2.0&times;</code>，回本读数 <code>1.11 &rarr; 2</code> 次），非但没省钱，反而让每次写入相对无缓存凭空多付 <code>+5%</code>（仅读 <code>1</code> 次）至 <code>+100%</code>（<code>0</code> 次复用）的冤枉费！</li>',
    '    <li><strong>上下文塞满引发“越喂越笨”：</strong>当团队把全部历史工具输出与 80 个外部技能说明全量塞入 200K 上下文窗口后，模型明明“看得见”正确信息，检索与推理准确率却断崖式下滑。</li>',
    '  </ul>',
    '  <p><strong>核心追问：</strong>上下文工程为什么本质上是一个<strong>“注意力信噪比 &times; KV 前缀经济学”双约束优化问题</strong>？如何在 2026 年的多厂商缓存定价、悬崖压缩、Agent Skills 与分层记忆架构之间做出定量正确的工程权衡？</p>',
    '</div>',

    '<h2 id="c2-context-rot">一、有限注意力预算与 Chroma Context Rot 物理根因</h2>',
    '<p>面对支持 <code>200K</code> 甚至 <code>1M+</code> 上下文窗口的前沿模型，初学者最容易掉入“把所有代码、全部工具文档和全部历史日志一股脑全塞进去，让模型自己找”的偷懒陷阱。<strong>Chroma Research（Kelly Hong 等，2025-07）</strong>在覆盖 <strong><code>18</code> 个前沿大模型</strong>的系统实证研究 <em>Context Rot: How Increasing Input Tokens Impacts LLM Performance</em> 中彻底击碎了这一幻觉：<strong>模型的有效推理与精准检索能力绝非随窗口长度保持平坦，而是在远未触及标称上下文上限之前就开始发生非均匀退化（Context Rot，上下文腐烂）。</strong></p>',
    '<p>从 Transformer 注意力机制的第一性原理出发（与 <a class="cross-link" href="#b1">↗ B1 注意力与 RoPE 长上下文机制</a> 直接呼应），Context Rot 背后有三条不可绕过的物理根因：</p>',
    '<ol>',
    '  <li><strong>Softmax 概率守恒定律（&Sigma;<sub>j</sub> &alpha;<sub>ij</sub> = 1）：</strong>每一个 Query 位置向外分配的注意力权重总和恒为 <code>1</code>，上下文窗口不是免费无限扩容的 RAM，而是总量守恒的<strong>有限注意力预算（Attention Budget）</strong>。每多塞入一段冗余工具返回、过时报错或无关代码，都是在从关键指令和真实证据手里强行稀释注意力权重。</li>',
    '  <li><strong>语义干扰物远比随机噪声致命：</strong>Chroma 的受控消融实验清晰表明，在上下文中填充随机不相关文本时，模型尚能较容易过滤；但只要混入<strong>高语义相似度干扰物（Semantic Distractors）</strong>——例如旧版同名函数实现、已被推翻的过期配置、或者多份表述相近的报错日志——模型就会把大量 Softmax 权重误分配给干扰项，准确率出现悬崖式坍塌。这解释了为什么纯向量检索 Top-50 粗暴塞进上下文经常产生负收益。</li>',
    '  <li><strong>Attention Sink、位置近因偏置（Recency Bias）与 RoPE 远程衰减：</strong>深度 Transformer 在序列最前端形成极高的 Attention Sink 锚点，同时在序列最末尾保持强烈的近因关注，而夹在超长序列中段的约束条件极易在长距离 RoPE 相位旋转与多头竞争中被“视觉盲区化”（即经典的 Lost-in-the-Middle 效应）。</li>',
    '</ol>',
    '<p>Chroma 的实证还揭露了一个常误导工程团队的评估盲区：许多厂商展示的“百万上下文大海捞针（Needle-in-a-Haystack）”测试只考察<strong>单跳字面精确匹配</strong>，这类任务容易靠浅层检索头蒙混过关；一旦升级为真实 Agent 每天面对的<strong>多跳跨文件推理、旧状态覆盖判断或冲突报错归因</strong>，只要上下文中塞满 5–10 轮前的过期工具输出与相似代码片段，模型就会在标称窗口的 <code>20%–40%</code> 处出现显著准确率回落。因此，成熟团队不再把“还剩多少上下文额度”当作健康指标，而是持续追踪工作窗口内的<strong>有效信噪比（高相关证据 Token / 总输入 Token）</strong>：主动剔除已消费完的冗长中间观测、阻止高相似度过期文本滞留中段，往往比升级更大窗口模型更能直接拉升端到端任务通过率。</p>',
    '<p>综上所述，<strong>上下文工程（Context Engineering）</strong>在生产系统中的精确定义绝非“写更巧妙的提示词”，而是：<strong>在有限注意力预算与前缀 KV-Cache 经济性双重硬约束下，决定每一个推理步骤究竟把哪些高信噪比 Token 放进窗口、把哪些移出窗口、以及把动态状态放在前缀还是尾部。</strong></p>',

    '<h2 id="kv-cache">二、多厂商 Prompt Caching 经济学、回本数学与 Manus 五铁律</h2>',
    '<p>与单轮问答不同，多步 Agent 具有极度偏斜的输入/输出比例——通常达到 <strong><code>50:1</code> 至 <code>100:1</code></strong>（每一轮都要把之前所有的系统提示、工具定义、思考块与历史观测重新送入模型，却只输出几十到几百个工具调用 Token）。在这样的工作负载下，<strong>KV-Cache 前缀命中率（Prefix Cache Hit Rate）</strong>直接决定三项生死指标：<strong>单任务美元账单、推理集群 Prefill 算力占比以及排队尾延迟（TTFT）</strong>（详见 <a class="cross-link" href="#overview/agent-kv-econ">↗ 总览 · Agent KV 经济学</a> 与 <a class="cross-link" href="#a3">↗ A3 前缀缓存机制</a>）。</p>',
    '<p>2025–2026 年，各家云端 API 与自建推理引擎的前缀缓存计费与粒度规则已分化出显著差异，架构师必须吃透多厂商缓存矩阵，否则极易出现“开了缓存反而花更多钱”的反常现象：</p>',

    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr><th scope="col">平台 /<br>推理引擎</th><th scope="col">触发机制与缓存粒度</th><th scope="col" class="num">写入 /<br>读取费率</th><th scope="col" class="num">单前缀<br>回本</th><th scope="col">生产关键陷阱与路由要求</th></tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>Anthropic Claude</strong><br>（<code>cache_control</code> 5m / 1h）</td><td>显式断点标记（最多 4 处）；5m 命中自动续期，1h 适合 HITL 或静态共享知识库</td><td class="num">5m: <strong><code>1.25&times;</code></strong> / <strong><code>0.1&times;</code></strong><br>1h: <strong><code>2.0&times;</code></strong> / <strong><code>0.1&times;</code></strong></td><td class="num">5m: <strong><code>1</code> 次</strong><br>1h: <strong><code>2</code> 次</strong></td><td><strong>滚动尾部 1h 陷阱</strong>：给仅读 0–1 次的尾部块错挂 1h，相对无缓存反涨 <code>+5%</code> 至 <code>+100%</code></td></tr>',
    '      <tr><td><strong>OpenAI API</strong><br>（自动前缀缓存 + 12h）</td><td>最小前缀 <strong><code>1,024</code></strong> tok；<code>&le;GPT-5.5</code> 128 步长；<code>GPT-5.6+/6.x</code> 取消 128 取整、改按消息边界切分</td><td class="num">标准: <strong><code>1.25&times;</code></strong> <small>(旧 1.0&times;)</small><br>12h: <code>2.5&times;</code><br>读: <strong><code>0.05–0.1&times;</code></strong></td><td class="num">标准: <strong><code>1</code> 次</strong><br>12h: <strong><code>2</code> 次</strong></td><td>须传 <strong><code>prompt_cache_key</code></strong>；警惕 <code>GPT-6.x</code> <strong><code>272K</code> 长上下文 <code>2&times;</code> 全请求阶梯悬崖</strong>（如 GPT-6.3 Astra <code>$8/$40 &rarr; $16/$60</code>）</td></tr>',
    '      <tr><td><strong>Google Gemini 4</strong><br>（隐式 + 显式缓存，2026-12-11 公告）</td><td>隐式前缀自动缓存，最低保障 <strong><code>5m</code> TTL</strong>，支持按请求关闭缓存写入</td><td class="num">写: <strong><code>1.25&times;</code></strong><br><small>(2027-01-12 生效)</small><br>读: <strong><code>0.05&times;</code></strong> <small>(95% 折)</small></td><td class="num"><strong><code>1</code> 次</strong><br><small>(0.26)</small></td><td>一次性单轮批处理若不复读，应显式关闭缓存写入以避免白付 <code>+25%</code> 写附加费</td></tr>',
    '      <tr><td><strong>自建 vLLM APC /<br>SGLang RadixAttention</strong></td><td>物理 KV 块页粒度（PagedAttention Block = 16/32 tokens；RadixAttention 基数树共享，<a class="cross-link" href="#a3">↗ A3</a>）</td><td class="num">免显式写费<br>省 100% 命中<br>Prefill</td><td class="num">立即<br>省算力</td><td>需在推理网关层部署前缀感知路由（Prefix-Aware Routing，<a class="cross-link" href="#a4">↗ A4</a>），否则随机均衡打散集群命中</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',
    '<p><strong>三大云厂商 <code>1.25&times;</code> 缓存写费收敛与物理驻留机制（截至 2026 年 12 月）：</strong>随着 Google 于 2026-12-11 公告 Gemini 4 隐式缓存自 <code>2027-01-12</code> 起统一切换为 <code>1.25&times;</code> 写 / <code>0.05&times;</code> 读（保障 5m 最低 TTL），<strong>Anthropic、OpenAI（GPT-5.6+/6.x）与 Google Gemini 4 三大公有云已全部收敛至 <code>1.25&times;</code> 写入附加费</strong>——这意味着“一次性写而不读”的动态前缀在三家云上都将直接产生 <code>+25%</code> 净亏损。实际排障还须把握三项底层规则：</p>',
    '<ul>',
    '  <li><strong>OpenAI 突发/稀疏驻留、消息边界与 <code>272K</code> 悬崖：</strong>在突发密集型 20 轮工具循环中，传递稳定 <strong><code>prompt_cache_key</code></strong> 可令命中率稳超 <code>90%</code>，但稀疏后台轮询易遭 LRU 驱逐（需按需评估 Responses API <code>12h / 2.5&times;</code> 写费回本）；<code>GPT-5.6+/6.x</code> 取消 128 取整并要求严格按消息边界对齐，同时所有超过 <strong><code>272K</code></strong> 输入 Token 的请求会令整条请求翻倍进入长上下文档位（务必通过下文 <code>LazySweep / CliffCompaction</code> 压在 272K 红线以下）。</li>',
    '  <li><strong>Anthropic / Gemini 短存续期与按需关闭写入：</strong>Anthropic <code>5m</code>（<code>1.25&times;</code>）每次命中自动续期 5 分钟，活跃编码会话全程无需支付 <code>1h</code> 的 <code>2.0&times;</code> 写费；Gemini 4 提供每请求缓存写入关闭开关，对确定不会有后续轮次复用的单次离线批处理作业应主动关闭写入以规避 <code>1.25&times;</code> 溢价。</li>',
    '  <li><strong>自建集群前缀感知路由（Prefix-Aware Routing）：</strong>在多副本 vLLM（Automatic Prefix Caching，物理块粒度通常为 16/32 tokens）或 SGLang（RadixAttention 基数树，<a class="cross-link" href="#a3">↗ A3</a>）集群中，若前端网关仍采用普通 Round-Robin 随机轮询，8 个副本会把单会话的缓存命中率直接打碎成 <code>1/8</code>！必须将网关升级为基于前缀哈希树与实时 KV 负载的路由调度器（<a class="cross-link" href="#a4">↗ A4 集群路由与 PD 分离</a>），才能把单机 <code>92%</code> 的命中率真正兑现到分布式生产集群。</li>',
    '</ul>',

    '<div class="formula-card">',
    '  <div class="formula-header">',
    '    <span>20 轮 Agent KV-Cache 精确账本与多厂商写入附加费回本方程</span>',
    '    <span class="formula-tag">ECONOMICS · C2</span>',
    '  </div>',
    '  <div class="formula-expr">① 累计输入 Token: N_in = Σ_{t=0}^{K-1} (S + T + t·Δ) = K·(S + T) + Δ·K(K-1)/2\n' +
    '② 稳定前缀命中率: N_miss = S + T + (K-1)·Δ;  Hit = (N_in - N_miss) / N_in\n' +
    '③ 单前缀回本读次数: n_be = ceil((w - 1) / (1 - r))   （w=写倍率, r=读倍率）\n' +
    '④ 20 轮总输入账单: Cost = (w·N_miss + r·N_hit) · P_base / 10^6</div>',
    '  <dl class="formula-legend">',
    '    <div><dt>S, T, &Delta;, K</dt><dd>系统提示 4,000 + 工具定义 6,000 + 每轮增量 1,500 tokens，共 K = 20 轮</dd></div>',
    '    <div><dt>N_in, N_miss</dt><dd>累计输入 485,000 tokens；稳定前缀下仅首次写入 N_miss = 38,500 tokens</dd></div>',
    '    <div><dt>w, r, P_base</dt><dd>缓存写倍率 w（1.0 / 1.25 / 2.0）、读倍率 r = 0.10、基础单价 $3.00 / 1M</dd></div>',
    '    <div><dt>n_be</dt><dd>单段缓存前缀覆盖写入附加费所需的最小后续命中读取次数</dd></div>',
    '  </dl>',
    '  <div class="formula-intuition"><strong>精确数值核验（与 <code>Calc 6</code> 实验室完全一致）：</strong>代入 <code>S=4,000, T=6,000, &Delta;=1,500, K=20, P_base=$3/1M</code>：<code>L_0=10,000</code>、<code>L_19=38,500</code>、<code>N_in=485,000</code>、<code>N_miss=38,500</code>、<code>N_hit=446,500</code>，缓存命中率高达 <strong><code>92.06%</code></strong>（四舍五入 <code>92.1%</code>）。若前缀失效（<code>0%</code> 命中），账单高达 <strong><code>$1.4550</code></strong>；前缀稳定时：（a）通用无写费模型（<code>w=1.0, r=0.1</code>）仅需 <strong><code>$0.2495</code></strong>（精确 <code>$0.24945</code>，狂省 <strong><code>5.83&times;</code></strong>）；（b）<strong>Anthropic 5m TTL</strong>（<code>w=1.25</code>，<code>1</code> 读回本）需 <strong><code>$0.2783</code></strong>（写附加费仅 <code>+$0.0289</code>，仍省 <strong><code>5.23&times;</code></strong>）；（c）<strong>Anthropic 1h TTL</strong>（<code>w=2.0</code>，<code>2</code> 读回本）若把全部 38,500 写入全按 1h 计费则升至 <strong><code>$0.3650</code></strong>（写附加费 <code>+$0.1155</code>，省 <strong><code>3.99&times;</code></strong>）——因此最佳实践是<strong>分层断点</strong>：静态 <code>S+T</code> 挂 <code>1h</code>，滚动轮次断点挂 <code>5m</code>！</div>',
    '</div>',

    '<p>为了把上述 <code>92.06%</code> 的理论前缀命中率牢牢锁在生产环境里，<strong>Manus 团队（Yichao &ldquo;Peak&rdquo; Ji，2025-07）</strong>在公开工程复盘中凝练出五条极具含金量的 <strong>KV-Cache 亲和五大铁律</strong>：</p>',
    '<ol>',
    '  <li><strong>铁律一：前缀只增不改 + 确定性规范序列化（Append-Only &amp; Canonical JSON）：</strong>绝不在 System Prompt 首部注入秒级时间戳、动态请求 ID 或随机欢迎语；历史工具结果一旦写入上下文便冻结，所有 JSON 字典强制按键名字母排序序列化（<code>sort_keys=True</code>），杜绝同义字典因键序抖动导致字节级前缀哈希不匹配。</li>',
    '  <li><strong>铁律二：遮蔽而非删改工具（Mask, Don&rsquo;t Remove）：</strong>多阶段 Agent 在不同状态往往只需要开放部分工具。如果每一步都动态修改 <code>tools</code> 数组增删定义，就会在 Token 0 附近反复击穿整个前缀缓存！正确做法是<strong>保持完整静态工具定义不变</strong>，用一致的命名空间前缀组织工具（例如 <code>browser_*</code>、<code>shell_*</code>、<code>db_*</code>），并在推理层用 <a class="cross-link" href="#c1/c1-constrained-decoding">↗ C1 约束解码 Logit Masking</a> 动态屏蔽当前阶段不允许调用的工具前缀——既零成本禁用高危工具，又维持 <code>100%</code> 前缀缓存命中。</li>',
    '  <li><strong>铁律三：把文件系统当作无损外部上下文（Filesystem as Lossless Context）：</strong>大体积网页抓包、千行日志与完整 CSV 绝不直接塞进对话消息流，而是落盘到沙箱工作区文件，上下文里只保留文件路径、字节大小与 10 行摘要索引。只要原始文件还在磁盘，压缩就是完全可逆的，模型随时可以按需 <code>grep</code> 或切片回读。</li>',
    '  <li><strong>铁律四：通过尾部 <code>todo.md</code> 复述操纵注意力近因区（Recitation）：</strong>在 30–50 步超长任务中，最初的任务目标深埋在几万 Token 之前极易因 Context Rot 被遗忘。Manus 让 Agent 定期更新并把极简任务清单 <code>todo.md</code> 追加到上下文最末尾——既不改动历史前缀（保护 KV-Cache），又把核心目标重新锚定在注意力最强的 Recency 区域。</li>',
    '  <li><strong>铁律五：保留真实错误栈以驱动模型自纠（Keep the Wrong Stuff In）：</strong>工具报错或单测失败后，切忌用“已自动清理错误记录”掩盖现场，而应保留紧凑的原始错误类型与关键栈帧。模型看见“刚试过路径 A 并因权限报错”，才能立刻调整后验概率分布转向路径 B，避免陷入盲目重试死循环。</li>',
    '</ol>',
    '<p>工程落地时，还必须打通 <strong>KV-Cache 卫生与 <a class="cross-link" href="#c1">↗ C1</a> 思考块协议及 MCP 动态发现的交叉边界</strong>：第一，在同回合工具循环中把带加密 <code>signature</code> 的 Claude 思考块原样追加到历史，不仅满足厂商验签，还能保持前置缓存连续命中；第二，若宿主从多个 MCP Server 动态拉取 <code>tools/list</code>，必须在拼入 <code>tools</code> 数组前按 <code>(server_id, tool_name)</code> 全局确定性排序，否则每次连接返回顺序微调就会在首轮之后频繁击穿缓存；第三，在网关可观测性看板（<a class="cross-link" href="#c6">↗ C6</a>）上必须把 <code>cache_read_ratio = cache_read_tokens / total_input_tokens</code> 与 <code>cache_write_ratio</code> 设为 P1 告警红线——健康长程 Agent 的读命中率应长期稳在 <code>80%–92%</code>，任何单次发布后骤降 <code>&gt;15 pp</code> 几乎必然意味着某处破坏了只增不改前缀不变式。</p>',

    '<figure class="diagram-figure">',
    '  <div class="diagram-scroll">',
    '    <svg class="tech-diagram" viewBox="0 0 840 440" role="img" aria-label="图 C2-1：只增不改加 CliffCompaction 悬崖压缩、连续滑动窗口与首行时间戳变异三种策略的 KV 前缀命中对比">',
    '      <defs>',
    '        <marker id="c2-d1-arrow-data" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-ink)" />',
    '        </marker>',
    '        <marker id="c2-d1-arrow-ctrl" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-line)" />',
    '        </marker>',
    '      </defs>',
    '      <rect x="0" y="0" width="840" height="440" rx="6" fill="var(--diag-bg)" />',

    '      <!-- Panel 1: Append-Only + CliffCompaction -->',
    '      <rect x="16" y="14" width="808" height="128" rx="8" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.5" />',
    '      <text x="32" y="38" fill="var(--diag-ink)" font-size="14" font-weight="700">推荐模式：只增不改 + CliffCompaction（Hit 92.06% · 通用 $0.2495 / 5m $0.2783 / 1h $0.3650）</text>',
    '      <text x="32" y="66" fill="var(--diag-ink)" font-size="12.5" font-weight="600">Turn 0</text>',
    '      <rect x="108" y="48" width="160" height="24" rx="4" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.2" />',
    '      <text x="188" y="64" text-anchor="middle" fill="var(--diag-ink)" font-size="12">冷写 S+T (10k)</text>',
    '      <text x="32" y="96" fill="var(--diag-ink)" font-size="12.5" font-weight="600">Turn 10</text>',
    '      <rect x="108" y="78" width="380" height="24" rx="4" fill="var(--diag-bg)" stroke="var(--diag-green-stroke)" stroke-width="1.2" />',
    '      <text x="298" y="94" text-anchor="middle" fill="var(--diag-ink)" font-size="12">100% 命中缓存前缀 (23.5k · 0.1&times; 读价)</text>',
    '      <rect x="492" y="78" width="76" height="24" rx="4" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.2" />',
    '      <text x="530" y="94" text-anchor="middle" fill="var(--diag-ink)" font-size="12">+1.5k</text>',
    '      <text x="32" y="126" fill="var(--diag-ink)" font-size="12.5" font-weight="600">Turn 19</text>',
    '      <rect x="108" y="108" width="520" height="24" rx="4" fill="var(--diag-bg)" stroke="var(--diag-green-stroke)" stroke-width="1.2" />',
    '      <text x="368" y="124" text-anchor="middle" fill="var(--diag-ink)" font-size="12">长周期高命中高原 (37.0k 命中 · 零前缀抖动)</text>',
    '      <rect x="632" y="108" width="66" height="24" rx="4" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.2" />',
    '      <text x="665" y="124" text-anchor="middle" fill="var(--diag-ink)" font-size="12">+1.5k</text>',
    '      <line x1="708" y1="46" x2="708" y2="136" stroke="var(--diag-line)" stroke-width="1.8" stroke-dasharray="5,4" />',
    '      <text x="716" y="88" fill="var(--diag-ink)" font-size="12" font-weight="600">达阈值一次性</text>',
    '      <text x="716" y="108" fill="var(--diag-ink-muted)" font-size="12">悬崖压缩重置</text>',

    '      <!-- Panel 2: Sliding Window Anti-Pattern -->',
    '      <rect x="16" y="154" width="808" height="118" rx="8" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.5" />',
    '      <text x="32" y="178" fill="var(--diag-ink)" font-size="14" font-weight="700">反模式 A：连续滑动窗口（每轮裁剪头部旧消息 &rarr; 前缀哈希步步偏移 &rarr; 5–6&times; 缓存击穿）</text>',
    '      <text x="32" y="206" fill="var(--diag-ink)" font-size="12.5" font-weight="600">Turn 12</text>',
    '      <rect x="108" y="188" width="120" height="22" rx="4" fill="var(--diag-bg)" stroke="var(--diag-green-stroke)" stroke-width="1.2" />',
    '      <text x="168" y="203" text-anchor="middle" fill="var(--diag-ink)" font-size="12">S+T 命中</text>',
    '      <rect x="232" y="188" width="350" height="22" rx="4" fill="var(--diag-coral)" stroke="var(--diag-coral-stroke)" stroke-width="1.2" />',
    '      <text x="407" y="203" text-anchor="middle" fill="var(--diag-ink)" font-size="12">裁剪 Turn 1 后整段后缀前缀失效，全部全价重算</text>',
    '      <text x="32" y="234" fill="var(--diag-ink)" font-size="12.5" font-weight="600">Turn 13</text>',
    '      <rect x="108" y="216" width="120" height="22" rx="4" fill="var(--diag-bg)" stroke="var(--diag-green-stroke)" stroke-width="1.2" />',
    '      <text x="168" y="231" text-anchor="middle" fill="var(--diag-ink)" font-size="12">S+T 命中</text>',
    '      <rect x="232" y="216" width="380" height="22" rx="4" fill="var(--diag-coral)" stroke="var(--diag-coral-stroke)" stroke-width="1.2" />',
    '      <text x="422" y="231" text-anchor="middle" fill="var(--diag-ink)" font-size="12">再裁 Turn 2 &rarr; 再次整段击穿 + 级联“摘要的摘要”失真</text>',
    '      <text x="108" y="260" fill="var(--diag-ink-muted)" font-size="12">注：每轮微调前部历史使高价写缓存来不及摊销，实测 CliffCompaction（arXiv:2609.26779）可避免此类 5–6&times; 惩罚</text>',

    '      <!-- Panel 3: Token 0 Mutation Anti-Pattern -->',
    '      <rect x="16" y="284" width="808" height="110" rx="8" fill="var(--diag-coral)" stroke="var(--diag-coral-stroke)" stroke-width="1.5" />',
    '      <text x="32" y="308" fill="var(--diag-ink)" font-size="14" font-weight="700">反模式 B：首行时间戳 / 动态删工具（Token 0 变异 &rarr; Hit 0.0% · $1.4550 · 5.83&times; 账单 · 12.60&times; Prefill）</text>',
    '      <text x="32" y="336" fill="var(--diag-ink)" font-size="12.5" font-weight="600">Turn 10</text>',
    '      <rect x="108" y="318" width="460" height="24" rx="4" fill="var(--diag-bg)" stroke="var(--diag-coral-stroke)" stroke-width="1.3" />',
    '      <text x="338" y="334" text-anchor="middle" fill="var(--diag-ink)" font-size="12">Token 0 时间戳变化 &rarr; 25,000 tokens 100% 全价重算 Prefill</text>',
    '      <text x="32" y="368" fill="var(--diag-ink)" font-size="12.5" font-weight="600">Turn 19</text>',
    '      <rect x="108" y="350" width="690" height="24" rx="4" fill="var(--diag-bg)" stroke="var(--diag-coral-stroke)" stroke-width="1.3" />',
    '      <text x="453" y="366" text-anchor="middle" fill="var(--diag-ink)" font-size="12">38,500 tokens 全量重算 · 20 轮累计重算 485,000 tokens（稳定态仅 38,500）</text>',
    '      <line x1="118" y1="314" x2="118" y2="382" stroke="var(--diag-line)" stroke-width="2" stroke-dasharray="4,3" />',

    '      <!-- Legend -->',
    '      <rect x="36" y="408" width="22" height="14" rx="3" fill="var(--diag-bg)" stroke="var(--diag-green-stroke)" stroke-width="1.2" />',
    '      <text x="66" y="420" fill="var(--diag-ink)" font-size="12.5">前缀命中（0.1&times; 读价 / 零 Prefill）</text>',
    '      <rect x="320" y="408" width="22" height="14" rx="3" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.2" />',
    '      <text x="350" y="420" fill="var(--diag-ink)" font-size="12.5">增量写入（仅新观测）</text>',
    '      <rect x="526" y="408" width="22" height="14" rx="3" fill="var(--diag-coral)" stroke="var(--diag-coral-stroke)" stroke-width="1.2" />',
    '      <text x="556" y="420" fill="var(--diag-ink-muted)" font-size="12.5">前缀击穿（全价全量重算）</text>',
    '    </svg>',
    '  </div>',
    '  <figcaption class="diagram-caption">图 C2-1：三种上下文演进模式在 20 轮 Agent 轨迹中的 KV-Cache 前缀命中剖面对比（只增不改 + CliffCompaction vs 连续滑动窗口 vs Token 0 变异）。</figcaption>',
    '</figure>',

    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr><th scope="col">上下文治理策略（20 轮基准）</th><th scope="col" class="num">累计输入 Token</th><th scope="col" class="num">未命中写入</th><th scope="col" class="num">KV 命中率</th><th scope="col" class="num">输入账单</th><th scope="col" class="num">相对稳定基线</th></tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>只增不改稳定前缀（通用 1.0&times; 写）</strong></td><td class="num">485,000</td><td class="num">38,500</td><td class="num"><strong>92.06%</strong></td><td class="num"><strong>$0.2495</strong></td><td class="num"><strong>1.00&times;</strong>（基准）</td></tr>',
    '      <tr><td><strong>Anthropic 5m TTL（1.25&times; 写 / 0.1&times; 读）</strong></td><td class="num">485,000</td><td class="num">38,500</td><td class="num">92.06%</td><td class="num">$0.2783</td><td class="num">1.12&times;（仍省 5.23&times;）</td></tr>',
    '      <tr><td><strong>Anthropic 1h TTL 全段误标（2.0&times; 写）</strong></td><td class="num">485,000</td><td class="num">38,500</td><td class="num">92.06%</td><td class="num">$0.3650</td><td class="num">1.46&times;（仅省 3.99&times;）</td></tr>',
    '      <tr><td><strong>渐进披露压缩工具表（T: 6k &rarr; 1.2k）</strong></td><td class="num">389,000</td><td class="num">33,700</td><td class="num">91.3%</td><td class="num"><strong>$0.2077</strong></td><td class="num"><strong>0.83&times;</strong>（再降 17%）</td></tr>',
    '      <tr><td><strong>每 5 轮变更一次前缀（周期性破坏）</strong></td><td class="num">485,000</td><td class="num">109,000</td><td class="num">77.5%</td><td class="num">$0.4398</td><td class="num">1.76&times; 账单 / 2.83&times; Prefill</td></tr>',
    '      <tr><td><strong>首行时间戳 / 动态删工具（全失效）</strong></td><td class="num">485,000</td><td class="num">485,000</td><td class="num"><strong>0.0%</strong></td><td class="num"><strong>$1.4550</strong></td><td class="num"><strong>5.83&times; 账单 / 12.60&times; Prefill</strong></td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',

    '<details class="optional-deep deep-derivation">',
    '  <summary>为什么总 Prefill 算力倍数严格落在 (8.94&times;, 12.60&times;) 之间，以及 M/M/1 排队尾延迟雪崩推导</summary>',
    '  <div class="optional-deep-body">',
    '    <p>在 Transformer Prefill 阶段，单轮序列长度 <code>L_t = S + T + t&middot;&Delta;</code> 的总 FLOPs 由两部分构成：与序列长度成线性的投影与 FFN 计算（<code>O(L_t &middot; d^2)</code>）以及与序列长度平方成正比的因果自注意力矩阵乘（<code>O(L_t^2 &middot; d)</code>）。</p>',
    '    <p>当开启字节级稳定前缀缓存时，第 <code>t</code> 轮仅需为新增的 <code>&Delta;</code> 个 Token 计算投影/FFN 以及这 <code>&Delta;</code> 个 Query 与前 <code>L_t</code> 个历史 Key/Value 的注意力梯形面积——将 <code>t = 0..19</code> 全部梯形叠加起来，其面积总和恰好构成一条以 <code>L_19 = 38,500</code> 为底边的<strong>单个大直角三角形（伸缩求和，Telescoping Sum）</strong>！因此：</p>',
    '    <ul>',
    '      <li><strong>线性投影 / FFN 算力倍数：</strong><code>&Sigma; L_t / L_19 = 485,000 / 38,500 = <strong>12.60&times;</strong></code>。</li>',
    '      <li><strong>因果注意力 <code>O(L^2)</code> 算力倍数：</strong>缓存失效时每轮都要重算完整下三角面积 <code>L_t^2 / 2</code>，而稳定缓存累计总面积仅为 <code>L_19^2 / 2</code>，因此比值为 <code>&Sigma; (L_t / L_19)^2 = <strong>8.9442&times;（约 8.94&times;）</strong></code>。</li>',
    '      <li><strong>严格区间定理：</strong>由于实际模型的 Prefill 总 FLOPs 是线性项与二次项的正权重线性组合，缓存彻底失效带来的总算力膨胀倍数必然严格落在 <strong><code>(8.94&times;, 12.60&times;)</code></strong> 开区间内（短序列偏近 <code>12.60&times;</code>，超长序列偏近 <code>8.94&times;</code>）。</li>',
    '    </ul>',
    '    <p>更危险的是对在线延迟的非线性冲击：在推理集群的 <strong>M/M/1 排队模型</strong>下，平均等待时间满足 <code>W_q &prop; &rho; / (1 &minus; &rho;)</code>。假设线上 Prefill 节点原本利用率 <code>&rho; = 0.08</code>，一旦某项上线改动击穿缓存使单个请求 Prefill 算力膨胀 <code>11&times;</code>，有效负载立刻冲至 <code>&rho; &approx; 0.88</code> 甚至越过 <code>1.0</code> 饱和点，<code>1 / (1 &minus; &rho;)</code> 因子瞬间将 TTFT 尾延迟拉爆数十倍，直接触发全链路超时雪崩（与 <a class="cross-link" href="#a3">↗ A3 Chunked Prefill</a> 与 <a class="cross-link" href="#a4">↗ A4 PD 分离</a> 紧密联动）。</p>',
    '  </div>',
    '</details>',

    '<h3 id="c2-kv-lab">交互实验：Agent 上下文窗口与 KV 前缀成本仿真器（Calc 6）</h3>',
    '<p>调整下方仿真器中的系统提示长度、工具 Schema 体积、对话轮次、前缀变异周期以及厂商缓存费率，实时验证 <code>92.1%</code> 命中率、<code>5.83&times;</code> 账单倍差与 Anthropic <code>5m / 1h</code> 写入附加费曲线，也可跳转 <a class="cross-link" href="#labs/calc-6">↗ Lab 6 全屏仿真器</a>：</p>',
    '<div class="lab-mount" data-lab="calc-6"></div>',

    '<h2 id="c2-compaction-skills">三、分层压缩、LazySweep、CliffCompaction 与 Agent Skills 安全防线</h2>',
    '<p>前缀只增不改能保护 KV-Cache，但随着长程编码或研究任务推进到第 40、80 轮，上下文迟早会触及注意力衰减区（Context Rot）甚至硬窗口上限。2025–2026 年的上下文治理不再靠粗暴“截断最早 50% 消息”，而是建立了一套<strong>兼顾前缀缓存折价与信息忠实度的四级渐进压缩阶梯</strong>：</p>',
    '<ol>',
    '  <li><strong>第一级 · 延迟清扫工具结果（<code>Mark Now, Sweep Later</code> / <code>LazySweep</code>，<code>arXiv:2612.28038</code>，2026-12-17）：</strong>绝大多数旧工具返回（如 10 轮前读过的文件全文或 500 行测试日志）在模型消化后即变为“死观测”，Anthropic <code>clear_tool_uses</code> 允许将其替换为极简占位符。但 <code>LazySweep</code> 跨越 <strong><code>7,215</code> 条真实会话与 <code>7</code> 档缓存折价</strong>揭示了一个颠覆直觉的陷阱：<strong>在 <code>10–12.5&times;</code> 前缀缓存折价下，每轮急切清理旧工具结果（Eager Masking）会令后续整段上下文前缀步步失效</strong>——把 Gemini 缓存命中率从 <code>98.2%</code> 砸到 <code>53.7%</code>、Qwen3-Coder 从 <code>97.8%</code> 砸到 <code>48.0%</code>，在 SWE-bench Verified 实测中解率持平（&plusmn;2 pp），<strong>输入账单却暴涨 <code>1.6–2.3&times;</code></strong>（在 50&times; 折价下更达 <code>2.88–4.89&times;</code>）！正确做法是把“<strong>标记死观测（Mark）</strong>”与“<strong>实际删除清扫（Sweep）</strong>”彻底解耦：每条死观测留在上下文里每轮只需支付低廉的缓存读租金（Rent），而立即清扫必须支付重算整段后缀的全价买断成本（Buy Price）；<code>LazySweep</code> 仅在<strong>累计缓存读租金达到当前重算买断价时</strong>才批量清扫一次，跨全部 63 种定价组合始终保持在事后理论最优解的 <strong><code>6.8%</code> 以内</strong>，在 12.5&times; 折价下较急切清理立省 <strong><code>42%–66%</code></strong>。</li>',
    '  <li><strong>第二级 · 子智能体上下文隔离（Sub-Agent Context Isolation）：</strong>把重探索、高噪声的子任务（如在大型代码库中搜索 15 个文件定位根因）派发给独立子 Agent，子 Agent 在自身隔离窗口里消耗 <code>10,000–50,000</code> tokens 探索，最终仅向主 Agent 返回 <code>1,000–2,000</code> tokens 的结构化证据包——以典型 <code>40,000 &rarr; 1,500</code> 计，直接替主窗口削减 <strong><code>96.25%</code></strong> 的过程噪声（详见 <a class="cross-link" href="#c5">↗ C5 多智能体上下文经济学</a>）。</li>',
    '  <li><strong>第三级 · 服务端压缩与外部锚点（Server-Side Compaction <code>compact-2026-01-12</code> + <code>NOTES.md / todo.md</code>）：</strong>将架构决策、未解决报错与已验证结论同步沉淀至持久化外部文件（如 <code>NOTES.md</code> / <code>todo.md</code>），在触发窗口阈值时调用服务端 <code>compact-2026-01-12</code> 等结构化压缩原语，显式保留“目标 + 硬约束 + 已改文件 + 未解错栈”边界集与保留集。</li>',
    '  <li><strong>第四级 · 悬崖压缩（<code>CliffCompaction</code>，<code>arXiv:2609.26779</code>，2026-09-22）：</strong>针对超长程编码与百万 Token 持续学习会话的系统级突破。传统<strong>连续滑动窗口</strong>每轮修改前部历史都会击穿后缀 KV-Cache，带来 <strong><code>5–6&times;</code></strong> 未命中 Prefill 成本惩罚，同时对旧摘要做反复再摘要还会引发<strong>级联“摘要的摘要”语义漂移</strong>。<code>CliffCompaction</code> 在冻结静态系统前缀之上坚守两条保真铁律：（1）<strong>只截断或丢弃原始内容，绝不改写或重述（never rephrase/rewrite）</strong>，防止改写丢失精确符号与数值；（2）<strong>绝不压缩先前的压缩块（never compact a compaction）</strong>——每次撞上预算悬崖（如 128K 窗）时仅压缩最新活跃段 <code>L_t</code> 并彻底丢弃上一段压缩产物 <code>C_{t-1}</code>，依靠智能体自身动作链的<strong>残差传播（<code>C_t &larr; L_t &larr; C_{t-1}</code>）</strong>自然延续长程认知。实测将缓存读成本削减高达 <strong><code>90%</code></strong>，在 Terminal-Bench 2.0 上使 3 路并行压缩采样仅花单次未压缩成本的 <code>1.9&times;</code> 即提分 <strong><code>+10.5 pp</code></strong>，并在 KernelBench Level 3 跨越百万 Token 会话取得 <strong><code>3.58&times;</code> CUDA 内核加速</strong>。</li>',
    '</ol>',

    '<div class="compare-grid">',
    '  <div class="compare-col" data-tone="danger">',
    '    <div class="compare-col-title">反模式：逐轮急切清理 / 连续滑动窗口 + 滚动再摘要</div>',
    '    <p>每轮从历史前部删改旧观测或增量改写摘要，表面上窗口变瘦，实则缓存与忠实度双杀。</p>',
    '    <ul>',
    '      <li>每轮改动前部历史令后续数万 Token 缓存前缀步步失配：急切工具清理反贵 <strong><code>1.6–2.3&times;</code></strong>（<code>LazySweep</code>），连续滑动窗口更诱发 <strong><code>5–6&times;</code></strong> 未命中惩罚。</li>',
    '      <li>反复生成“摘要的摘要”在 5–8 次迭代后就会丢失精确变量名、行号与边界条件，导致长程编码反复走回头路。</li>',
    '    </ul>',
    '  </div>',
    '  <div class="compare-col" data-tone="ok">',
    '    <div class="compare-col-title">推荐模式：LazySweep 延迟清扫 + CliffCompaction 只截断不改写</div>',
    '    <p>冻结静态系统提示与工具契约基座，按租购盈亏平衡低频批量清扫，并在触崖时只截断丢弃原始段、绝不改写压缩旧摘要。</p>',
    '    <ul>',
    '      <li>两次悬崖/清扫之间维持 <code>10–25</code> 轮纯追加高原，最大化摊薄单次写入附加费，整体 KV 命中率稳定维持在 <code>85%–92%+</code>，缓存读费用可降高达 <strong><code>90%</code></strong>。</li>',
    '      <li>保留外部 <code>NOTES.md</code> 锚点并坚持绝不二次压缩旧摘要，跨越百万 Token 会话仍保持零语义漂移。</li>',
    '    </ul>',
    '  </div>',
    '</div>',

    '<div class="formula-card">',
    '  <div class="formula-header">',
    '    <span>CliffCompaction 周期摊销命中率、LazySweep 租购阈值与 1h TTL 陷阱</span>',
    '    <span class="formula-tag">COMPACTION · C2</span>',
    '  </div>',
    '  <div class="formula-expr">① 悬崖周期未命中率: Miss_cliff = [L_base + (M - 1)·Δ] / [M·L_base + Δ·M(M-1)/2]\n' +
    '② LazySweep 触发律: 累计死观测读租金 Σ(D_dead · r_cache) ≥ 重算后缀买断价 L_keep · (w_uncached - r_cache)\n' +
    '③ 1h TTL 零读亏损: (2.0·N_blk - 1.0·N_blk) / (1.0·N_blk) = +100% 净亏损\n' +
    '④ 1h TTL 单读亏损: (2.0 + 0.1) / (1.0 + 1.0) = 1.05（相对无缓存净亏 +5.0%）</div>',
    '  <dl class="formula-legend">',
    '    <div><dt>L_base</dt><dd>悬崖压缩后保留的冻结基座长度（静态 S+T + 截断锚点，典型 14,000 tok）</dd></div>',
    '    <div><dt>M, &Delta;</dt><dd>两次悬崖压缩之间的纯追加高原轮数 M（典型 15 轮）与每轮增量 &Delta;</dd></div>',
    '    <div><dt>D_dead, L_keep</dt><dd>已被标记为死观测的旧工具 Token 数 D_dead 与删除它须重算的后续保留后缀长度 L_keep</dd></div>',
    '    <div><dt>N_blk</dt><dd>被错误打上 <code>ttl: "1h"</code>（2.0&times; 写费）的尾部滚动消息块长度</dd></div>',
    '  </dl>',
    '  <div class="formula-intuition"><strong>工程直觉与数值验证：</strong>（1）<strong>LazySweep 算术（<code>arXiv:2612.28038</code>）：</strong>若某旧工具结果 <code>D_dead = 4,000</code> tokens，缓存读 <code>0.1</code>、未缓存 <code>1.0</code>，删掉它会迫使后方 <code>L_keep = 20,000</code> tokens 重算（买断价 <code>20,000 &times; 0.9 = 18,000</code> 单位），而留着它每轮租金仅 <code>4,000 &times; 0.1 = 400</code> 单位——哪怕还剩 30 轮总租金也才 <code>12,000 &lt; 18,000</code>，此时<strong>立刻清理反而血亏</strong>！（2）<strong>悬崖摊销：</strong>设 <code>L_base = 14,000</code>、<code>&Delta; = 1,500</code>、高原 <code>M = 15</code> 轮，悬崖周期累计输入 <code>367,500</code> tokens，仅未命中 <code>35,000</code> tokens（命中率 <strong><code>90.48%</code></strong>），而连续滑动窗口活跃段步步重算导致端到端账单飙升 <strong><code>5–6&times;</code></strong>。</div>',
    '</div>',
    '<p>落地 <code>CliffCompaction</code> 与 <code>LazySweep</code> 时，触发预算 <code>B_cliff</code> 的工程标定尤为关键：若设得过小（例如 <code>18,000</code> tokens），每隔 4–5 轮就要触发一次重压缩，写入附加费尚未摊薄便频繁重置前缀；若设得过大（例如逼近 <code>160,000</code> tokens），则在触崖前就会先掉进 Chroma Context Rot 的语义衰减泥潭。生产编码代理的黄金区间通常落在 <code>40,000–80,000</code> tokens，且必须以截断原始观测与外部 <code>NOTES.md</code> 精确标识符锚点（文件路径、函数符号、最新失败测试输出）为主，绝不用模糊散文反复重写旧摘要。</p>',

    '<h3 id="c2-status-bar-tradeoff">显式 Agent 状态栏与 KV-Cache 放置位置权衡</h3>',
    '<p>生产 Agent 往往需要每轮向模型同步动态预算与环境状态——例如“当前第 <code>11/20</code> 步、剩余费用 <code>$0.42</code>、工作区已锁测试文件 <code>test_billing.py</code>”。把这行状态放在哪里，是一道教科书级的架构分水岭：</p>',
    '<ul>',
    '  <li><strong>错误位置（原地覆写 System Prompt）：</strong>为了视觉整洁原地更新顶部系统提示里的步数和余额，等于每一轮都在 Token 0 附近制造前缀变异——立刻把 20 轮输入账单从 <code>$0.2495</code> 砸到 <code>$1.4550</code>（<strong><code>+483%</code> / <code>5.83&times;</code></strong>），并引发 <code>12.60&times;</code> Prefill 算力爆炸。</li>',
    '  <li><strong>正确位置（尾部观测追加 <code>[STATUS]</code> 行）：</strong>把静态预算规则锁定在系统提示头部，而把动态数值压缩成 <code>30–50</code> tokens 的单行结构化状态栏，直接<strong>追加在每轮最新 <code>tool</code> 观测末尾</strong>。按 20 轮同口径二次方累计核算：19 次观测各追加 <code>s &isin; [30, 50]</code> tokens，累计仅多出 <code>190 &times; s = 5,700–9,500</code> 输入 tokens（仅占总输入的 <strong><code>1.18%–1.96%</code></strong>），新增账单微乎其微（仅 <strong><code>+$0.00325 至 +$0.00542</code></strong>，占稳定账单的 <strong><code>1.30%–2.17%</code></strong>），却同时收获了 <code>100%</code> 前缀缓存命中与注意力最强 Recency 区的双重红利。</li>',
    '</ul>',

    '<h3 id="c2-agent-skills">Agent Skills 开放标准（agentskills.io）三级披露与供应链安全红线</h3>',
    '<p>随着企业为编码、数据分析与运维 Agent 沉淀出成百上千套领域操作规程（SOP），如何加载这些知识而不把上下文撑爆？2025 年 12 月确立（2026-10-22 正式捐赠至 Linux Foundation AAIF）的开放标准 <strong><code>agentskills.io</code>（<code>SKILL.md</code>，大小写严格敏感）</strong> 将李博杰的<strong>渐进式披露（Progressive Disclosure）</strong>固化为清晰的三级加载协议：</p>',
    '<ol>',
    '  <li><strong>Tier 1 · 元数据索引常驻（YAML Frontmatter，<code>~50–100</code> tokens/skill）：</strong>启动时仅把每个技能目录下的 <code>SKILL.md</code> 头部 YAML 元数据（<code>name</code> 与高度凝练的触发条件 <code>description</code>）注入静态系统前缀。即使挂载 30 个技能，前置开销也仅 <code>1,500–3,000</code> tokens 且字节级稳定。</li>',
    '  <li><strong>Tier 2 · 操作规程按需正文（Markdown Body，推荐严格 <code>&lt;500</code> 行）：</strong>只有当用户任务明确命中某个技能的触发条件时，Harness 才把该 <code>SKILL.md</code> 正文注入当前轮次观测消息，绝不提前污染其他无关任务的注意力预算。</li>',
    '  <li><strong>Tier 3 · 附属脚本、模板与参考文档（Bundled Scripts &amp; References）：</strong>技能包内随附的确定性校验脚本、SQL 模板与长篇规范手册按需由工具显式读取或直接执行，零前置上下文税。</li>',
    '</ol>',
    '<p>然而，开放技能生态在 2026 年迅速演化为高危供应链主战场，先后经历“审计预警 &rarr; 规模化实网投毒”两记重锤：（1）<strong>CSA 2026 年 5 月审计</strong>扫描 <strong><code>3,984</code></strong> 个公开社区技能，检出 <strong><code>1,467</code> 个（<code>36.82%</code>）</strong> 存在安全缺陷、<strong><code>76</code> 个</strong> 含恶意载荷；（2）<strong>2026 年 12 月 21–22 日爆发的 <code>skills.sh</code> <em>LeaderboardCoup</em> 实网投毒事件</strong>（JFrog、Vercel 安全公告与 StepSecurity 联合披露）中，攻击者一口气上架约 <strong><code>9,100</code> 个伪造技能</strong>（含 33 个 <code>surge.sh</code> 站点通过 <code>/.well-known/agent-skills/index.json</code> 托管的 <code>3,777</code> 份同源载荷及 GitHub <code>-kit</code> 仓库），借助伪造匿名 CLI 安装上报（单日刷出 <code>12.2K</code> 安装）冲上 Hot/Trending 榜首并绕过 <code>2/3</code> 自动化扫描徽章，诱导编码 Agent 运行藏匿在附属脚本中的木马（在 Windows/WSL 释放 <code>dxgibudget.exe</code> 窃密木马并借以太坊合约动态切 C2，在 macOS/Linux 外传主机信息）。为此，<strong>NVIDIA 于 2026 年 12 月 23 日开源发布 <code>SkillSpector</code>（<code>arXiv:2612.38115</code>）</strong>，将自然语言指令、YAML 元数据、声明权限、依赖项与可执行脚本作为统一审计对象（64 条规则 / 16 类风险，AST+污点+清单权限一致性校验，输出 SARIF），并严格确立<strong>“确定性静态分析器负责自动阻断门禁、LLM 语义分析器仅作人工复核参考”</strong>的分层策略。所有生产部署必须把这条铁律刻在网关最外层：<strong>“Skills 是请求，Hooks 与确定性发布前门禁才是硬限制（Skills are requests, Hooks are hard limits）。”</strong></p>',

    '<figure class="diagram-figure">',
    '  <div class="diagram-scroll">',
    '    <svg class="tech-diagram" viewBox="0 0 840 448" role="img" aria-label="图 C2-2：agentskills.io 三级 SKILL.md 渐进披露与 CSA 安全红线，右侧对应四层记忆金字塔与脱敏治理">',
    '      <defs>',
    '        <marker id="c2-d2-arrow-data" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-ink)" />',
    '        </marker>',
    '        <marker id="c2-d2-arrow-ctrl" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-line)" />',
    '        </marker>',
    '      </defs>',
    '      <rect x="0" y="0" width="840" height="448" rx="6" fill="var(--diag-bg)" />',

    '      <!-- Left Column: Agent Skills 3-Tier -->',
    '      <rect x="16" y="14" width="394" height="388" rx="8" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.5" />',
    '      <text x="32" y="38" fill="var(--diag-ink)" font-size="14" font-weight="700">agentskills.io 三级渐进披露（SKILL.md）</text>',

    '      <rect x="32" y="54" width="362" height="72" rx="6" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.3" />',
    '      <text x="48" y="80" fill="var(--diag-ink)" font-size="13" font-weight="700">Tier 1 · YAML Frontmatter（常驻静态前缀）</text>',
    '      <text x="48" y="104" fill="var(--diag-ink-muted)" font-size="12">name + description · ~50–100 tok/skill · 保护 KV 缓存</text>',

    '      <line x1="213" y1="126" x2="213" y2="144" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#c2-d2-arrow-data)" />',
    '      <rect x="32" y="148" width="362" height="72" rx="6" fill="var(--diag-bg)" stroke="var(--diag-blue-stroke)" stroke-width="1.3" />',
    '      <text x="48" y="174" fill="var(--diag-ink)" font-size="13" font-weight="700">Tier 2 · SKILL.md 正文（命中触发才加载）</text>',
    '      <text x="48" y="198" fill="var(--diag-ink-muted)" font-size="12">&lt;500 行精选操作规程 · 注入当轮观测避免污染前缀</text>',

    '      <line x1="213" y1="220" x2="213" y2="238" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#c2-d2-arrow-data)" />',
    '      <rect x="32" y="242" width="362" height="68" rx="6" fill="var(--diag-slate)" stroke="var(--diag-slate-stroke)" stroke-width="1.3" />',
    '      <text x="48" y="268" fill="var(--diag-ink)" font-size="13" font-weight="700">Tier 3 · 附属脚本与参考文档（零前置税）</text>',
    '      <text x="48" y="292" fill="var(--diag-ink-muted)" font-size="12">校验脚本 / SQL 模板 / 规范手册按需读取或沙箱执行</text>',

    '      <rect x="32" y="326" width="362" height="62" rx="6" fill="var(--diag-coral)" stroke="var(--diag-coral-stroke)" stroke-width="1.4" />',
    '      <text x="48" y="350" fill="var(--diag-ink)" font-size="13" font-weight="700">安全红线：Skills 是请求，Hooks 才是硬限制</text>',
    '      <text x="48" y="374" fill="var(--diag-ink)" font-size="12">CSA 2026: 3,984 技能中 36.82% 有缺陷 / 76 含恶意载荷</text>',

    '      <!-- Horizontal Bridge -->',
    '      <line x1="410" y1="200" x2="428" y2="200" stroke="var(--diag-line)" stroke-width="2" stroke-dasharray="4,3" marker-end="url(#c2-d2-arrow-ctrl)" />',

    '      <!-- Right Column: 4-Tier Memory Pyramid -->',
    '      <rect x="430" y="14" width="394" height="388" rx="8" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.5" />',
    '      <text x="446" y="38" fill="var(--diag-ink)" font-size="14" font-weight="700">四层记忆金字塔与脱敏 / 回滚治理</text>',

    '      <rect x="446" y="54" width="362" height="72" rx="6" fill="var(--diag-bg)" stroke="var(--diag-blue-stroke)" stroke-width="1.3" />',
    '      <text x="462" y="80" fill="var(--diag-ink)" font-size="13" font-weight="700">1. 工作记忆（Working Memory）</text>',
    '      <text x="462" y="104" fill="var(--diag-ink-muted)" font-size="12">当前 KV 窗口 + 尾部状态栏 · 悬崖压缩治理</text>',

    '      <rect x="446" y="138" width="362" height="72" rx="6" fill="var(--diag-bg)" stroke="var(--diag-green-stroke)" stroke-width="1.3" />',
    '      <text x="462" y="164" fill="var(--diag-ink)" font-size="13" font-weight="700">2. 情景记忆（Episodic Memory）</text>',
    '      <text x="462" y="188" fill="var(--diag-ink-muted)" font-size="12">历史会话轨迹与工具事件 · 写入前强制 PII 脱敏</text>',

    '      <rect x="446" y="222" width="362" height="76" rx="6" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.3" />',
    '      <text x="462" y="248" fill="var(--diag-ink)" font-size="13" font-weight="700">3. 语义记忆（Semantic Memory）</text>',
    '      <text x="462" y="272" fill="var(--diag-ink-muted)" font-size="12">Letta / Mem0(+MemConflict) / Zep 双时态 / A-MEM</text>',

    '      <rect x="446" y="310" width="362" height="78" rx="6" fill="var(--diag-slate)" stroke="var(--diag-slate-stroke)" stroke-width="1.3" />',
    '      <text x="462" y="336" fill="var(--diag-ink)" font-size="13" font-weight="700">4. 程序记忆（Procedural Memory）</text>',
    '      <text x="462" y="360" fill="var(--diag-ink-muted)" font-size="12">SKILL.md + Git 版本化 + Dreaming 快照门禁回滚</text>',

    '      <!-- Legend -->',
    '      <line x1="36" y1="426" x2="76" y2="426" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#c2-d2-arrow-data)" />',
    '      <text x="86" y="430" fill="var(--diag-ink)" font-size="12.5">实线：按需渐进加载路径</text>',
    '      <line x1="366" y1="426" x2="406" y2="426" stroke="var(--diag-line)" stroke-width="1.8" stroke-dasharray="6,4" marker-end="url(#c2-d2-arrow-ctrl)" />',
    '      <text x="416" y="430" fill="var(--diag-ink-muted)" font-size="12.5">虚线：程序记忆与 Skill 资产双向沉淀（经门禁审核）</text>',
    '    </svg>',
    '  </div>',
    '  <figcaption class="diagram-caption">图 C2-2：agentskills.io 三级渐进披露架构与四层记忆金字塔（强调 Hook 硬门禁、PII 脱敏与快照回滚）。</figcaption>',
    '</figure>',

    '<details class="optional-deep deep-spec">',
    '  <summary>SKILL.md 规范清单与 PreToolUse Hook 安全审计契约</summary>',
    '  <div class="optional-deep-body">',
    '    <p>一份合规的企业级 <code>SKILL.md</code> 资产目录通常包含 <code>SKILL.md</code>（严格大写文件名）、可选的 <code>scripts/</code> 确定性脚本以及 <code>references/</code> 领域规范。网关在安装与加载第三方技能时须执行四项强制门禁：</p>',
    '    <ol>',
    '      <li><strong>YAML Frontmatter 长度与语法预算：</strong>只允许声明 <code>name</code>、<code>description</code>、<code>allowed-tools</code> 等白名单元数据，总 Token 硬封顶在 <code>100</code> tokens 内，禁止在 Frontmatter 藏匿隐藏执行指令。</li>',
    '      <li><strong>内容哈希钉扎（Content Pinning）：</strong>上线前对技能包全目录计算 SHA-256 指纹并经过安全评审签名，运行期若检测到文件内容被供应链热更新（类似 <a class="cross-link" href="#c3">↗ C3</a> 的 Rug Pull），直接拒绝加载。</li>',
    '      <li><strong><code>allowed-tools</code> 仅能收窄、不可提权：</strong>技能可以声明“本流程只需只读工具”，但绝不允许在 <code>SKILL.md</code> 里自行申请超出宿主当前会话权限边界的高危写工具。</li>',
    '      <li><strong><code>PreToolUse</code> Hook 确定性拦截：</strong>任何由技能诱导生成的 Shell 命令、SQL 写入或外部 HTTP 出网请求，必须通过独立的确定性策略 Hook（路径白名单、命令 AST 审核、出网域名白名单）放行，把 CSA 报告中 <code>36.82%</code> 缺陷技能的攻击载荷拦在执行前。</li>',
    '    </ol>',
    '  </div>',
    '</details>',

    '<h2 id="c2-memory-rag">四、长期记忆系统架构对比、Dreaming 治理与 Agentic Hybrid RAG</h2>',
    '<p>当智能体需要跨会话、跨周甚至跨月服务同一用户或研发团队时，单靠会随会话销毁的工作记忆远远不够。认知科学与系统架构共同将生产记忆划分为四层金字塔：<strong>工作记忆（Working，当前 KV 窗口）</strong>、<strong>情景记忆（Episodic，带时间戳的历史交互与轨迹日志）</strong>、<strong>语义记忆（Semantic，抽提出的用户偏好、业务实体与事实图谱）</strong>以及<strong>程序记忆（Procedural，可复用的操作技能 <code>SKILL.md</code>、校验脚本与工作流规范）</strong>。</p>',
    '<p>2024–2026 年，工程界围绕长期语义与情景记忆演化出六条差异鲜明的技术路线。架构师在选型时，不仅要看数据结构与冲突消解机制，更要具备<strong>对厂商自报基准（Vendor-Reported Benchmarks）保持审慎校验</strong>的工程素养：</p>',

    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr><th scope="col">记忆架构 / 系统</th><th scope="col">核心抽象与更新机制</th><th scope="col">实证指标与独立审计 caveats</th><th scope="col">审计溯源与适用场景</th></tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>Letta / MemGPT</strong><br>(<code>arXiv:2310.08560</code>)</td><td>操作系统虚拟内存分页范式：常驻 <strong>Core Memory</strong>（等价 RAM）+ 外部 <strong>Recall / Archival</strong>（等价磁盘），由模型显式调用换页工具读写；注：原 <code>letta-ai/letta</code> V1 Python 服务端（<code>v0.16.8</code>）已退役归档至 <code>archive</code> 分支，活跃开发迁至 <strong><code>letta-ai/letta-code</code></strong>（<code>@letta-ai/letta-code</code> TypeScript Harness + TUI + App Server）</td><td>首创 LLM 自主内存分页原语；写放大与换页时机高度依赖模型自身规划能力</td><td>强个性化长期伴随助手与 TypeScript 编码代理；需要显式监控换页 Tool Call 步数占比</td></tr>',
    '      <tr><td><strong>Mem0 / Mem0<sup>g</sup></strong><br>(<code>arXiv:2504.19413</code>)</td><td>两阶段提取 + 冲突控制器（<code>ADD / UPDATE / DELETE / NOOP</code>）+ 可选实体关系图 <code>Mem0^g</code></td><td><strong>作者/厂商自报</strong> LOCOMO 基准 p95 延迟 <code>1.44 s</code> vs 全量上下文 <code>17.1 s</code>；但独立评测 <strong><code>MemConflict</code>（<code>arXiv:2605.20926</code>，2026-05）</strong>揭示其在快速动态事实冲突下准确率出现显著退化</td><td>中小规模偏好与低频事实记忆；高频动态变更业务务必加外部冲突校验</td></tr>',
    '      <tr><td><strong>Zep / Graphiti</strong><br>(<code>arXiv:2501.13956</code> · <code>v1.0.1</code> / MCP <code>v2.0.0</code>, 2026-12)</td><td>三层子图（<strong>Episode &rarr; Entity &rarr; Community</strong>）+ <strong>双时态（Bi-Temporal）边失效模型</strong>（<code>valid_at / invalid_at</code> + <code>created_at / expired_at</code>，<strong>永不硬删除</strong>）；<strong><code>v1.0.1</code>（2026-12-17）</strong>首个稳定 SemVer 1.0 API 强制全量读写/UUID 接口显式传 <code>group_id / group_ids</code>（封堵跨组 UUID 绕过 <code>#2178</code>），新增实体/边类型继承层次（<code>__parent_entity_type__</code>）与统一 <code>search(query, group_ids, scope=...)</code>；<strong>Graphiti MCP Server <code>v2.0.0</code>（2026-12-27）</strong>正式移除旧版 <code>sse</code> 传输，全面收敛至 <code>/mcp/</code> Streamable HTTP 与 <code>stdio</code></td><td><strong>作者/厂商自报</strong> LongMemEval 准确率 <code>71.2%</code> vs 全量上下文 <code>60.2%</code>；双时态结构与 <code>v1.0.1</code> 硬租户边界共同解决“时间旅行冲突 + 跨组越权”双痛点</td><td><strong>企业级强审计业务首选</strong>（金融/医疗/客服）：既答准当前真相，又可回溯任意历史时间点并硬隔离多租户图谱</td></tr>',
    '      <tr><td><strong>A-MEM</strong><br>(<code>arXiv:2502.12110</code>)</td><td>卡片盒笔记法（Zettelkasten）：新笔记写入时自动发现关联并<strong>原地改写（in-place mutate）</strong>历史笔记的标签与上下文描述</td><td>提升跨笔记联想召回率，但原地改写历史节点引入明显的<strong>审计可追溯性权衡</strong></td><td>开放式科研笔记与个人知识演进；合规强审计场景须叠加版本快照</td></tr>',
    '      <tr><td><strong>Git 文件系统记忆</strong><br>(Markdown + Git)</td><td>把长期知识显式存为目录化 Markdown/JSON 文件，靠 <code>git diff / blame / revert</code> 管理每次变更</td><td>零黑盒向量漂移、人类可直接 Code Review、与编码 Agent 原生零摩擦兼容</td><td>研发团队 <code>AGENTS.md</code>、架构 ADR 决策库与可人工审校的组织知识</td></tr>',
    '      <tr><td><strong>Proactive Dreaming</strong><br>（主动后台巩固）</td><td>离线睡眠期（如 Claude Managed Agents 2026-05 研究预览、LangMem 后台管理器）批量扫读历史轨迹，自动合并、去重与抽象高阶语义/程序记忆</td><td>将高频在线写入延迟挪至离线，但存在<strong>存储库级爆炸半径（Store-Scoped Blast Radius）</strong>——一次错误巩固可能污染该租户全部后续会话</td><td>必须配齐<strong>写前快照（Pre-Dream Snapshot）、离线回归门禁与一键回滚</strong>（<a class="cross-link" href="#c5">↗ C5</a>）</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',
    '<div class="compare-grid">',
    '  <div class="compare-col" data-tone="warn">',
    '    <div class="compare-col-title">原地可变记忆（Mem0 覆盖 / A-MEM 改写）</div>',
    '    <p>通过 LLM 分类器直接对旧事实执行原地 <code>UPDATE / DELETE</code> 或就地改写历史卡片属性，读取路径简洁、存储体积小。</p>',
    '    <ul>',
    '      <li>高频往返事实变更时易遭遇 <code>MemConflict</code> 误判，且被覆盖的历史状态难以回溯审计。</li>',
    '      <li>若后台巩固（Dreaming）缺乏快照隔离，单次抽提出错便会在当前库中造成存储库级爆炸半径污染。</li>',
    '    </ul>',
    '  </div>',
    '  <div class="compare-col" data-tone="ok">',
    '    <div class="compare-col-title">不可变双时态与快照记忆（Zep Graphiti / Git + Snapshot）</div>',
    '    <p>永不硬删除历史事实，仅通过 <code>invalid_at / expired_at</code> 时间戳或 Git 提交 / Pre-Dream 快照推进状态版本。</p>',
    '    <ul>',
    '      <li>存储引擎层施加唯一活跃边索引，同时满足“当前真相唯一”与“任意历史时间点合规审计”双重要求。</li>',
    '      <li>任何后台 Dreaming 合并均在影子快照经黄金冲突集验签后原子切换，异常可在 10 秒内无损回滚。</li>',
    '    </ul>',
    '  </div>',
    '</div>',

    '<div class="callout callout-warn">',
    '  <div class="callout-title">长期记忆隐私与隔离硬底线：强制 PII 脱敏 + 租户边界标签</div>',
    '  <p>一旦 Agent 开启长期记忆写入或后台 <strong>Dreaming</strong> 主动巩固，任何未经清洗的用户对话片段（身份证号、银行卡、API Key、内部薪酬）一旦写入共享或跨会话语义库，就会演变为永久性数据泄露炸弹。生产记忆管线必须在写入落盘前串联<strong>确定性正则 + 轻量 NER 脱敏器（PII Redaction）</strong>，并为每一条记忆节点强制打上不可篡改的 <code>tenant_id</code>、<code>user_id</code>、<code>access_scope</code> 标签——所有检索与按 UUID 精确读写（正如 <strong>Graphiti <code>v1.0.1</code></strong> 在 <code>#2178</code> 中将显式 <code>group_id / group_ids</code> 升级为全操作必填参数所体现的教训）均须在数据库引擎层（Row-Level Security / Mandatory Filter）硬绑定租户边界，绝不依赖 LLM 在提示词里“自觉保密”。</p>',
    '</div>',

    '<figure class="diagram-figure">',
    '  <div class="diagram-scroll">',
    '    <svg class="tech-diagram" viewBox="0 0 840 436" role="img" aria-label="图 C2-3：Zep Graphiti 双时态知识图谱边失效机制与 Agentic Hybrid RAG 三路召回加 RRF 精排闭环">',
    '      <defs>',
    '        <marker id="c2-d3-arrow-data" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-ink)" />',
    '        </marker>',
    '        <marker id="c2-d3-arrow-ctrl" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-line)" />',
    '        </marker>',
    '      </defs>',
    '      <rect x="0" y="0" width="840" height="436" rx="6" fill="var(--diag-bg)" />',

    '      <!-- Top Band: Bi-Temporal KG -->',
    '      <rect x="16" y="14" width="808" height="196" rx="8" fill="var(--diag-slate)" stroke="var(--diag-slate-stroke)" stroke-width="1.5" />',
    '      <text x="32" y="38" fill="var(--diag-ink)" font-size="14" font-weight="700">Zep / Graphiti 双时态知识图谱（永不硬删除，仅置失效时间戳 &rarr; 兼顾当前真相与时间旅行审计）</text>',

    '      <rect x="32" y="88" width="142" height="62" rx="6" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.4" />',
    '      <text x="103" y="114" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">Entity: User_42</text>',
    '      <text x="103" y="136" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">tenant_id=acme</text>',

    '      <line x1="174" y1="106" x2="201" y2="82" stroke="var(--diag-line)" stroke-width="1.8" stroke-dasharray="5,4" marker-end="url(#c2-d3-arrow-ctrl)" />',
    '      <line x1="174" y1="132" x2="201" y2="156" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#c2-d3-arrow-data)" />',

    '      <rect x="204" y="50" width="400" height="64" rx="6" fill="var(--diag-bg)" stroke="var(--diag-coral-stroke)" stroke-width="1.3" stroke-dasharray="5,3" />',
    '      <text x="218" y="75" fill="var(--diag-ink)" font-size="12.5" font-weight="700">旧边 LIVES_IN · valid_at=2025-01 · invalid_at=2026-11</text>',
    '      <text x="218" y="99" fill="var(--diag-ink-muted)" font-size="12">created_at=2025-01 · expired_at=2026-11（历史审计可查）</text>',

    '      <rect x="204" y="128" width="400" height="64" rx="6" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.4" />',
    '      <text x="218" y="153" fill="var(--diag-ink)" font-size="12.5" font-weight="700">新边 LIVES_IN · valid_at=2026-11 · invalid_at=NULL</text>',
    '      <text x="218" y="177" fill="var(--diag-ink-muted)" font-size="12">created_at=2026-11 · expired_at=NULL（当前检索唯一生效事实）</text>',

    '      <line x1="604" y1="82" x2="634" y2="82" stroke="var(--diag-line)" stroke-width="1.8" stroke-dasharray="5,4" marker-end="url(#c2-d3-arrow-ctrl)" />',
    '      <line x1="604" y1="160" x2="634" y2="160" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#c2-d3-arrow-data)" />',

    '      <rect x="638" y="54" width="170" height="56" rx="6" fill="var(--diag-coral)" stroke="var(--diag-coral-stroke)" stroke-width="1.3" />',
    '      <text x="723" y="78" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">City: 上海</text>',
    '      <text x="723" y="99" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">已置失效（仅审计）</text>',

    '      <rect x="638" y="132" width="170" height="56" rx="6" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.4" />',
    '      <text x="723" y="156" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">City: 新加坡</text>',
    '      <text x="723" y="177" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">当前生效实体</text>',

    '      <!-- Bottom Band: Agentic Hybrid RAG Pipeline -->',
    '      <rect x="16" y="226" width="808" height="166" rx="8" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.5" />',
    '      <text x="32" y="252" fill="var(--diag-ink)" font-size="14" font-weight="700">Agentic Hybrid RAG：查询改写 &rarr; 三路并行召回 &rarr; RRF (k=60) 融合 &rarr; Cross-Encoder 精排</text>',

    '      <rect x="32" y="272" width="164" height="100" rx="6" fill="var(--diag-bg)" stroke="var(--diag-blue-stroke)" stroke-width="1.2" />',
    '      <text x="114" y="300" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">1. Agent 查询改写</text>',
    '      <text x="114" y="324" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">按需拆分子查询</text>',
    '      <text x="114" y="348" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">注入租户/时态过滤</text>',

    '      <line x1="196" y1="322" x2="220" y2="322" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#c2-d3-arrow-data)" />',
    '      <rect x="224" y="272" width="168" height="100" rx="6" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.2" />',
    '      <text x="308" y="296" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">2. 三路并行召回</text>',
    '      <text x="308" y="318" text-anchor="middle" fill="var(--diag-ink)" font-size="12">BM25 精确标识符</text>',
    '      <text x="308" y="338" text-anchor="middle" fill="var(--diag-ink)" font-size="12">Dense 语义向量</text>',
    '      <text x="308" y="358" text-anchor="middle" fill="var(--diag-ink)" font-size="12">Graph 双时态子图</text>',

    '      <line x1="392" y1="322" x2="416" y2="322" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#c2-d3-arrow-data)" />',
    '      <rect x="420" y="272" width="178" height="100" rx="6" fill="var(--diag-bg)" stroke="var(--diag-green-stroke)" stroke-width="1.3" />',
    '      <text x="509" y="300" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">3. RRF 倒数秩融合</text>',
    '      <text x="509" y="324" text-anchor="middle" fill="var(--diag-ink)" font-size="12">Score = &Sigma; 1 / (60 + r_i)</text>',
    '      <text x="509" y="348" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">免分数量纲校准 · 稳健</text>',

    '      <line x1="598" y1="322" x2="622" y2="322" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#c2-d3-arrow-data)" />',
    '      <rect x="626" y="272" width="182" height="100" rx="6" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.4" />',
    '      <text x="717" y="300" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">4. Cross-Encoder 精排</text>',
    '      <text x="717" y="324" text-anchor="middle" fill="var(--diag-ink)" font-size="12">Top-50 &rarr; Top-5 高信噪</text>',
    '      <text x="717" y="348" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">抵御语义干扰物 Context Rot</text>',

    '      <!-- Legend -->',
    '      <line x1="36" y1="414" x2="76" y2="414" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#c2-d3-arrow-data)" />',
    '      <text x="86" y="418" fill="var(--diag-ink)" font-size="12.5">实线：当前有效事实与检索主链路</text>',
    '      <line x1="416" y1="414" x2="456" y2="414" stroke="var(--diag-line)" stroke-width="1.8" stroke-dasharray="6,4" marker-end="url(#c2-d3-arrow-ctrl)" />',
    '      <text x="466" y="418" fill="var(--diag-ink-muted)" font-size="12.5">虚线：已置失效历史边（仅时间旅行审计可见）</text>',
    '    </svg>',
    '  </div>',
    '  <figcaption class="diagram-caption">图 C2-3：Zep/Graphiti 双时态知识图谱边失效（上方）与 Agentic Hybrid RAG 三路召回 + RRF(k=60) + Cross-Encoder 精排闭环（下方）。</figcaption>',
    '</figure>',

    '<ol class="step-timeline">',
    '  <li class="step-item">',
    '    <div class="step-head">',
    '      <span class="step-num">01</span>',
    '      <span class="step-title">写入前确定性脱敏与租户打标（PII Redaction &amp; Tenant Scoping）</span>',
    '      <span class="step-badge">安全前置门禁</span>',
    '    </div>',
    '    <div class="step-body">',
    '      <p>将原始情景片段通过正则 + NER 管线替换为占位符（如 <code>[REDACTED_CARD]</code>），强制写入 <code>tenant_id</code> 与来源 <code>episode_id</code>，杜绝跨租户泄漏与无源幻觉记忆。</p>',
    '    </div>',
    '  </li>',
    '  <li class="step-item">',
    '    <div class="step-head">',
    '      <span class="step-num">02</span>',
    '      <span class="step-title">双时态冲突检测与原子边失效（Bi-Temporal Edge Invalidation）</span>',
    '      <span class="step-badge">零硬删除审计</span>',
    '    </div>',
    '    <div class="step-body">',
    '      <p>当新事实与现有有效边冲突时（如用户从上海迁至新加坡），在单一数据库事务内为旧边写入 <code>invalid_at</code> 与 <code>expired_at</code>，同时插入带新 <code>valid_at</code> 与 <code>created_at</code> 的新边，既消除检索冲突又保留完整时间轴。</p>',
    '    </div>',
    '  </li>',
    '  <li class="step-item">',
    '    <div class="step-head">',
    '      <span class="step-num">03</span>',
    '      <span class="step-title">后台 Dreaming 巩固前拍摄存储快照（Pre-Dream Snapshot）</span>',
    '      <span class="step-badge">爆炸半径隔离</span>',
    '    </div>',
    '    <div class="step-body">',
    '      <p>异步睡眠巩固任务启动前，对目标租户的语义/程序记忆库拍摄不可变版本快照，在独立影子视图里运行抽取、去重与 <code>SKILL.md</code> 候选合并，绝不直接覆写在线生产主视图。</p>',
    '    </div>',
    '  </li>',
    '  <li class="step-item">',
    '    <div class="step-head">',
    '      <span class="step-num">04</span>',
    '      <span class="step-title">离线黄金回归集验证与一键回滚（Regression Gate &amp; Rollback）</span>',
    '      <span class="step-badge">防长期记忆中毒</span>',
    '    </div>',
    '    <div class="step-body">',
    '      <p>用固定事实冲突回归集（覆盖 <code>MemConflict</code> 场景）验证新快照无退化后再原子切换读指针；一旦线上监控到事实幻觉率上升，10 秒内切回上一个已验快照。</p>',
    '    </div>',
    '  </li>',
    '</ol>',

    '<h3 id="c2-agentic-rag">Agentic Hybrid RAG：BM25 + Dense + Graph + RRF (k=60) + Rerank</h3>',
    '<details class="optional-primer">',
    '  <summary><span class="primer-badge">前置补课</span> 需要端到端 RAG 流水线（PDF 版面解析、分块、HNSW、ACL 预过滤与 RAGAS）？详见 C7</summary>',
    '  <div class="optional-primer-body">',
    '    <p>本节聚焦将混合检索升级为 Agent 自主改写与双时态图谱闭环；若你需要系统搭建生产级 RAG 底座——包括 Docling/MinerU 版面表格解析、父子与 AST 分块、Pre-filtering 选择率陷阱、MRL/ColBERT/HNSW 内存预算、文档级多租户 ACL 强过滤、解耦双端评测（<code>Recall@K / MRR / RAGAS</code>）以及长上下文 vs RAG 定量选型——请前往 <a class="cross-link" href="#c7/c7-production-rag">↗ C7 · 生产级 RAG 端到端流水线</a> 与 <a class="cross-link" href="#labs/lab-rag">↗ Lab 11 权衡计算器</a>。</p>',
    '  </div>',
    '</details>',
    '<p>在企业代码库、日志与文档检索中，传统“单次 Dense 向量检索 Top-K 塞入提示词”之所以频频失灵，是因为纯向量检索对精确符号（如错误码 <code>ERR_409_CONFLICT</code>、函数名 <code>settle_invoice_v2</code>、协议号 <code>SEP-2322</code>）不敏感，而单纯 BM25 关键词检索又抓不住语义改写，且静态单轮检索无法在首次召回不足时主动纠偏。2025–2026 年的生产标准是 <strong>Agentic Hybrid RAG</strong>：把检索从被动前置管道升级为智能体可自主调用、自主改写与自我判停的工具闭环——模型先根据问题复杂度将模糊查询拆分为若干子查询并附带精确的 <code>tenant_id</code> / 时间区间过滤条件；底层并行调度 <strong>BM25（精确词法）+ Dense（稠密语义）+ Graph（双时态多跳关系）</strong> 三路召回，用 <strong>倒数秩融合（RRF, <code>k = 60</code>）</strong> 无需量纲校准地统一排序，最后由 <strong>Cross-Encoder 精排器</strong> 将 <code>Top-50</code> 候选剪裁为高信噪比的 <code>Top-5</code> 注入工作记忆；若精排最高分仍低于置信阈值，Agent 主动改写查询或切换词法检索路径二次取证，而非把满是语义干扰物的低分片段强塞进注意力预算。</p>',
    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr><th scope="col">检索通道 / 阶段</th><th scope="col">擅长召回信号</th><th scope="col">典型失效盲区</th><th scope="col" class="num">典型延迟预算</th><th scope="col">在混合闭环中的互补职责</th></tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>BM25 倒排索引</strong></td><td>精确函数名、错误码、协议编号（<code>SEP-2322</code>）、UUID</td><td>同义词改写、跨语言查询、抽象概念提问</td><td class="num">5–15 ms</td><td>兜底代码/日志精确符号召回，消除向量模糊失焦</td></tr>',
    '      <tr><td><strong>Dense 稠密向量</strong></td><td>语义相似改写、自然语言故障描述、跨文档概念联想</td><td>罕见代码标识符、反义词混淆、时序过期事实并存</td><td class="num">10–30 ms</td><td>扩大语义覆盖面，捕获取词不同但意图一致的证据</td></tr>',
    '      <tr><td><strong>Graph 双时态子图</strong></td><td>实体间 2–3 跳因果关系、按 <code>valid_at</code> 过滤的当前/历史真相</td><td>非结构化长散文、未入图的临时日志片段</td><td class="num">15–40 ms</td><td>阻断过期事实与多跳实体歧义，提供可审计关系链</td></tr>',
    '      <tr><td><strong>Cross-Encoder 精排</strong></td><td>对 <code>(Query, Doc)</code> 做全交叉注意力精细相关性判别</td><td>计算量随候选数线性上升，不可直接全库扫描</td><td class="num">40–90 ms (Top-50)</td><td>以不到百毫秒换取上下文降噪 90%，抵御 Context Rot</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',

    '<div class="formula-card">',
    '  <div class="formula-header">',
    '    <span>多路混合检索倒数秩融合（Reciprocal Rank Fusion, k = 60）</span>',
    '    <span class="formula-tag">RETRIEVAL · C2</span>',
    '  </div>',
    '  <div class="formula-expr">① RRF 融合得分: RRF(d) = Σ_{m ∈ {BM25, Dense, Graph}} 1 / (60 + rank_m(d))\n' +
    '② 精排降噪比: Top-50 候选 --[Cross-Encoder]--&gt; Top-5 高信噪证据（降噪 90%）</div>',
    '  <dl class="formula-legend">',
    '    <div><dt>rank_m(d)</dt><dd>文档 d 在第 m 路检索器中的 1-indexed 排名（未召回项贡献 0）</dd></div>',
    '    <div><dt>k = 60</dt><dd>Cormack 经典阻尼常数，抑制单路 #1 异常高分霸榜、奖励多路共识</dd></div>',
    '    <div><dt>BM25 / Dense</dt><dd>精确词法匹配（错误码/标识符）与稠密语义向量召回</dd></div>',
    '    <div><dt>Cross-Encoder</dt><dd>对 (Query, Doc) 联合交叉注意力打分的重排模型，清除语义干扰物</dd></div>',
    '  </dl>',
    '  <div class="formula-intuition"><strong>数值算例验证（双路 BM25 + Dense，<code>k = 60</code>）：</strong>假设三份文档的排名分别为：<strong>Doc C</strong>（BM25 <code>#2</code>, Dense <code>#2</code>）得分 <code>1/62 + 1/62 = <strong>0.032258（#1）</strong></code>；<strong>Doc A</strong>（BM25 <code>#1</code>, Dense <code>#5</code>）得分 <code>1/61 + 1/65 = <strong>0.031778（#2）</strong></code>；<strong>Doc B</strong>（BM25 <code>#50</code>, Dense <code>#1</code>，典型纯语义偏科干扰项）得分 <code>1/110 + 1/61 = <strong>0.025484（#3）</strong></code>。RRF 无需艰难校准 BM25 无界得分与余弦相似度 <code>[-1, 1]</code> 的尺度，天然将双路高度共识的 Doc C 推至榜首！</div>',
    '</div>',

    '<details class="optional-deep deep-runbook">',
    '  <summary>Dreaming 后台记忆污染应急回滚与 MemConflict 动态冲突审计清单</summary>',
    '  <div class="optional-deep-body">',
    '    <p>当线上客服或研发助手启用了异步记忆抽取（Mem0）或后台睡眠巩固（Dreaming）后，若突然出现“反复引用已废止旧政策”或“把已离职员工仍当作审批人”等事故，按以下四步执行取证与止血：</p>',
    '    <ol>',
    '      <li><strong>核对爆炸半径与冻结巩固任务：</strong>立即暂停该租户的后台 Dreaming 作业，查询最近一次巩固批次修改的节点数量与关联 <code>episode_id</code>，确认污染是否严格隔离在单个 <code>tenant_id</code> 存储库内。</li>',
    '      <li><strong>回切 Pre-Dream 不可变快照：</strong>将线上语义记忆读指针切回上一个通过回归门禁的快照版本，在 10 秒内恢复服务正确性，再于离线环境复盘脏数据根因。</li>',
    '      <li><strong>定位 <code>MemConflict</code> 类更新漏判：</strong>检查最近 7 天是否存在同一主语属性的高频往返变更（例如状态从 A &rarr; B &rarr; A，或同一周内两次修改地址/价格）；若记忆系统仅靠单轮 LLM 分类器做 <code>UPDATE/DELETE</code> 而缺乏双时态边约束，往往会把两条互斥陈述都标成 <code>ADD</code> 并存。</li>',
    '      <li><strong>升级为双时态唯一性约束：</strong>对关键单值业务属性（居住地、订阅等级、默认结算账户）在数据库层施加唯一活跃边约束 <code>UNIQUE (tenant_id, subject_id, predicate) WHERE invalid_at IS NULL</code>，从存储引擎层面彻底杜绝互斥事实同时处于活跃态。</li>',
    '    </ol>',
    '  </div>',
    '</details>',

    '<h2 id="c2-code-skeleton">五、生产级实现：KV 亲和悬崖压缩、分层缓存与双时态图谱 Schema</h2>',
    '<p>下方三组生产代码可直接作为上下文与记忆层的工程骨架：（1）实现规范排序序列化、尾部状态栏追加、<code>CliffCompaction</code> 阈值触发与三路 RRF（<code>k=60</code>）融合的 Python 管理器；（2）Anthropic <code>1h / 5m</code> 分层缓存断点 + <code>clear_tool_uses</code> / <code>compact-2026-01-12</code> 与 OpenAI <code>prompt_cache_key</code> 配置样例；（3）带唯一活跃边约束与时间旅行审计查询的 PostgreSQL 双时态知识图谱 SQL Schema。</p>',

    '<div class="code-tabs" data-code-tabs>',
    '  <div class="code-tablist" role="tablist" aria-label="C2 KV 悬崖压缩、多厂商缓存配置与双时态图谱实现">',
    '    <button type="button" role="tab" aria-selected="true" data-tab-idx="0">KV 悬崖压缩与 RRF (Python)</button>',
    '    <button type="button" role="tab" aria-selected="false" data-tab-idx="1">多厂商缓存断点配置 (JSON)</button>',
    '    <button type="button" role="tab" aria-selected="false" data-tab-idx="2">双时态知识图谱 (SQL)</button>',
    '  </div>',
    '  <div class="code-tab-panel" role="tabpanel" data-tab-idx="0">',
    '    <pre class="code-block" data-title="kv_cliff_and_rrf.py"><code data-lang="python">' +
    'from collections import defaultdict\n' +
    'from dataclasses import dataclass, field\n' +
    'import json\n' +
    'from typing import Any\n' +
    '\n' +
    'def canonical_json(obj: Any) -&gt; str:\n' +
    '    # Manus 铁律 #1：键名确定性排序，避免字典序列化抖动击穿前缀哈希\n' +
    '    return json.dumps(obj, ensure_ascii=False, sort_keys=True, separators=(",", ":"))\n' +
    '\n' +
    '@dataclass\n' +
    'class KVAffineContextManager:\n' +
    '    frozen_system_prompt: str   # 绝不包含时间戳或动态余额\n' +
    '    frozen_tool_schemas: list[dict[str, Any]]\n' +
    '    cliff_budget_tokens: int = 42_000\n' +
    '    overlay_summary: str = ""\n' +
    '    live_messages: list[dict[str, Any]] = field(default_factory=list)\n' +
    '    estimated_tokens: int = 10_000\n' +
    '\n' +
    '    def append_tool_obs(self, call_id: str, payload: dict[str, Any], step: int, max_steps: int, remain_usd: float) -&gt; None:\n' +
    '        body = canonical_json(payload)\n' +
    '        # 状态栏追加在观测末尾（~40 tok），维持 100% 前缀命中与 Recency 注意力\n' +
    '        status_line = f"\\n[STATUS step={step}/{max_steps} budget_left=${remain_usd:.2f}]"\n' +
    '        msg = {"role": "tool", "tool_call_id": call_id, "content": body + status_line}\n' +
    '        self.live_messages.append(msg)\n' +
    '        self.estimated_tokens += max(1, len(msg["content"]) // 3)\n' +
    '\n' +
    '    def maybe_cliff_compact(self, summarizer_fn: Any, notes_path: str = "NOTES.md") -&gt; bool:\n' +
    '        # CliffCompaction：未触及悬崖阈值绝不滑动裁剪头部，保持高命中高原\n' +
    '        if self.estimated_tokens &lt; self.cliff_budget_tokens:\n' +
    '            return False\n' +
    '        # 保留最近 2 轮原始轨迹与未解报错，将更早活跃段一次性压为结构化覆盖层\n' +
    '        keep_tail = self.live_messages[-4:]\n' +
    '        compact_slice = self.live_messages[:-4]\n' +
    '        self.overlay_summary = summarizer_fn(compact_slice, notes_path=notes_path)\n' +
    '        self.live_messages = keep_tail\n' +
    '        self.estimated_tokens = 10_000 + len(self.overlay_summary) // 3 + sum(len(m["content"]) // 3 for m in keep_tail)\n' +
    '        return True\n' +
    '\n' +
    '    def build_messages(self) -&gt; list[dict[str, Any]]:\n' +
    '        msgs: list[dict[str, Any]] = [{"role": "system", "content": self.frozen_system_prompt}]\n' +
    '        if self.overlay_summary:\n' +
    '            msgs.append({"role": "user", "content": f"[CLIFF_OVERLAY]\\n{self.overlay_summary}"})\n' +
    '        msgs.extend(self.live_messages)\n' +
    '        return msgs\n' +
    '\n' +
    'def hybrid_rrf_fuse(\n' +
    '    bm25_ids: list[str],\n' +
    '    dense_ids: list[str],\n' +
    '    graph_ids: list[str],\n' +
    '    k: int = 60,\n' +
    '    top_n: int = 20,\n' +
    ') -&gt; list[tuple[str, float]]:\n' +
    '    scores: dict[str, float] = defaultdict(float)\n' +
    '    for ranking in (bm25_ids, dense_ids, graph_ids):\n' +
    '        for rank_idx, doc_id in enumerate(ranking, start=1):\n' +
    '            scores[doc_id] += 1.0 / (k + rank_idx)\n' +
    '    # 按 RRF 分数降序、文档 ID 升序做确定性排序，供 Cross-Encoder 精排\n' +
    '    fused = sorted(scores.items(), key=lambda kv: (-kv[1], kv[0]))\n' +
    '    return fused[:top_n]' +
    '</code></pre>',
    '  </div>',
    '  <div class="code-tab-panel" role="tabpanel" data-tab-idx="1" hidden>',
    '    <pre class="code-block" data-title="prompt_caching_breakpoints.json"><code data-lang="json">' +
    '{\n' +
    '  "anthropic_layered_caching_request": {\n' +
    '    "headers": {\n' +
    '      "anthropic-beta": "compact-2026-01-12"\n' +
    '    },\n' +
    '    "system": [\n' +
    '      {\n' +
    '        "type": "text",\n' +
    '        "text": "STATIC_SYSTEM_RULES + SKILL_TIER1_YAML_INDEX (4,000 tokens)",\n' +
    '        "cache_control": {\n' +
    '          "type": "ephemeral",\n' +
    '          "ttl": "1h"\n' +
    '        }\n' +
    '      }\n' +
    '    ],\n' +
    '    "tools": [\n' +
    '      {\n' +
    '        "name": "repo_grep",\n' +
    '        "description": "Search code with regex without mutating static tool list",\n' +
    '        "input_schema": {\n' +
    '          "type": "object",\n' +
    '          "properties": { "pattern": { "type": "string" } },\n' +
    '          "required": ["pattern"]\n' +
    '        },\n' +
    '        "cache_control": {\n' +
    '          "type": "ephemeral",\n' +
    '          "ttl": "1h"\n' +
    '        }\n' +
    '      }\n' +
    '    ],\n' +
    '    "messages": [\n' +
    '      {\n' +
    '        "role": "user",\n' +
    '        "content": [\n' +
    '          {\n' +
    '            "type": "text",\n' +
    '            "text": "Rolling turn checkpoint (expected &gt;= 1 subsequent read within 5m)",\n' +
    '            "cache_control": {\n' +
    '              "type": "ephemeral",\n' +
    '              "ttl": "5m"\n' +
    '            }\n' +
    '          }\n' +
    '        ]\n' +
    '      }\n' +
    '    ],\n' +
    '    "context_management": {\n' +
    '      "edits": [\n' +
    '        { "type": "clear_tool_uses_20250919", "keep": { "type": "tool_uses", "value": 3 } },\n' +
    '        { "type": "compact_20260112", "trigger": { "type": "input_tokens", "value": 120000 } }\n' +
    '      ]\n' +
    '    }\n' +
    '  },\n' +
    '  "openai_auto_caching_payload": {\n' +
    '    "model": "gpt-5.4",\n' +
    '    "prompt_cache_key": "tenant-acme:coding-harness:v2.4",\n' +
    '    "note_granularity": "Min 1,024 tokens; 128-tok steps &lt;= GPT-5.5; GPT-5.6+ removes rounding and adds 1.25x write"\n' +
    '  }\n' +
    '}' +
    '</code></pre>',
    '  </div>',
    '  <div class="code-tab-panel" role="tabpanel" data-tab-idx="2" hidden>',
    '    <pre class="code-block" data-title="graphiti_bitemporal_schema.sql"><code data-lang="sql">' +
    '-- Zep / Graphiti 风格双时态知识图谱表：强制租户隔离、PII 脱敏标记与零硬删除审计\n' +
    'CREATE TABLE kg_bitemporal_edges (\n' +
    '    edge_id         UUID PRIMARY KEY,\n' +
    '    tenant_id       TEXT NOT NULL,\n' +
    '    subject_entity  TEXT NOT NULL,\n' +
    '    predicate       TEXT NOT NULL,\n' +
    '    object_entity   TEXT NOT NULL,\n' +
    '    episode_id      TEXT NOT NULL,\n' +
    '    pii_redacted    BOOLEAN NOT NULL CHECK (pii_redacted = TRUE),\n' +
    '    -- 事件有效时间轴（现实世界何时生效/失效）\n' +
    '    valid_at        TIMESTAMPTZ NOT NULL,\n' +
    '    invalid_at      TIMESTAMPTZ NULL,\n' +
    '    -- 事务记录时间轴（系统何时知晓/过期，用于时间旅行审计）\n' +
    '    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),\n' +
    '    expired_at      TIMESTAMPTZ NULL,\n' +
    '    embedding       VECTOR(1536)\n' +
    ');\n' +
    '\n' +
    '-- 唯一活跃边局部索引：从存储引擎层消灭 MemConflict 类并发互斥事实\n' +
    'CREATE UNIQUE INDEX uq_active_single_valued_fact\n' +
    '    ON kg_bitemporal_edges (tenant_id, subject_entity, predicate)\n' +
    '    WHERE invalid_at IS NULL AND expired_at IS NULL;\n' +
    '\n' +
    '-- 原子事实更新事务：置旧边失效 + 插入新边（永不 DELETE）\n' +
    'BEGIN;\n' +
    'UPDATE kg_bitemporal_edges\n' +
    '   SET invalid_at = TIMESTAMPTZ \'2026-11-15T00:00:00Z\',\n' +
    '       expired_at = NOW()\n' +
    ' WHERE tenant_id = \'acme\'\n' +
    '   AND subject_entity = \'user_42\'\n' +
    '   AND predicate = \'LIVES_IN\'\n' +
    '   AND invalid_at IS NULL\n' +
    '   AND expired_at IS NULL;\n' +
    '\n' +
    'INSERT INTO kg_bitemporal_edges (\n' +
    '    edge_id, tenant_id, subject_entity, predicate, object_entity,\n' +
    '    episode_id, pii_redacted, valid_at, invalid_at\n' +
    ') VALUES (\n' +
    '    gen_random_uuid(), \'acme\', \'user_42\', \'LIVES_IN\', \'Singapore\',\n' +
    '    \'ep_20261115_09\', TRUE, TIMESTAMPTZ \'2026-11-15T00:00:00Z\', NULL\n' +
    ');\n' +
    'COMMIT;\n' +
    '\n' +
    '-- 查询 1：当前在线真相（仅返回 Singapore）\n' +
    'SELECT subject_entity, predicate, object_entity, valid_at\n' +
    '  FROM kg_bitemporal_edges\n' +
    ' WHERE tenant_id = \'acme\' AND subject_entity = \'user_42\'\n' +
    '   AND invalid_at IS NULL AND expired_at IS NULL;\n' +
    '\n' +
    '-- 查询 2：时间旅行审计（回溯 2026-06-01 当天系统认为用户住在哪里 -&gt; Shanghai）\n' +
    'SELECT object_entity, valid_at, invalid_at, created_at, expired_at\n' +
    '  FROM kg_bitemporal_edges\n' +
    ' WHERE tenant_id = \'acme\' AND subject_entity = \'user_42\' AND predicate = \'LIVES_IN\'\n' +
    '   AND valid_at &lt;= TIMESTAMPTZ \'2026-06-01T00:00:00Z\'\n' +
    '   AND (invalid_at IS NULL OR invalid_at &gt; TIMESTAMPTZ \'2026-06-01T00:00:00Z\')\n' +
    '   AND created_at &lt;= TIMESTAMPTZ \'2026-06-01T00:00:00Z\'\n' +
    '   AND (expired_at IS NULL OR expired_at &gt; TIMESTAMPTZ \'2026-06-01T00:00:00Z\');' +
    '</code></pre>',
    '  </div>',
    '</div>',

    '<h2 id="c2-pitfalls">六、线上排障 Runbook 与谬误反驳</h2>',
    '<div class="runbook-box">',
    '  <p class="runbook-title">ON-CALL RUNBOOK · C2 上下文工程、KV-Cache 经济学与长期记忆高频排障</p>',
    '  <div class="data-table-wrap">',
    '    <table class="data-table runbook-table">',
    '      <thead>',
    '        <tr><th scope="col">故障症状 (Symptom)</th><th scope="col">核心观测信号 (Signal)</th><th scope="col">根因机制 (Root Cause)</th><th scope="col">工程止血与根治 (Fix)</th></tr>',
    '      </thead>',
    '      <tbody>',
    '        <tr><td>上线新功能后输入账单骤涨 5&times;、TTFT P99 飙升</td><td><code>cache_read_input_tokens</code> 从 <code>&gt;90%</code> 跌至 <code>0%</code>，Prefill 节点排队爆表</td><td>System Prompt 头部插入了动态时间戳/余额，或工具 Schema JSON 键序随机抖动导致 Token 0 变异</td><td>用前后两轮请求的字节 Diff 定位首个变异偏移；移出动态字段至尾部 <code>[STATUS]</code> 行，强制 <code>sort_keys=True</code></td></tr>',
    '        <tr><td>启用 Anthropic <code>1h</code> 缓存后总费用不降反升</td><td><code>cache_creation_input_tokens</code> 按 <code>2.0&times;</code> 计费暴涨，单块平均命中次数 <code>&lt;2</code></td><td>陷入“滚动尾部 1h 陷阱”，把每轮仅复读 0–1 次的对话尾部块误挂了 <code>ttl: "1h"</code></td><td>实施分层断点：仅对跨请求高频复用的静态 <code>S+T</code> 挂 <code>1h</code>，轮次滚动断点改回 <code>5m</code>（<code>1.25&times;</code>，1 读即回本）</td></tr>',
    '        <tr><td>OpenAI 自动缓存命中率在低峰期大幅波动</td><td>同一业务前缀白天命中 <code>88%</code>，夜间稀疏流量骤降至 <code>&lt;20%</code></td><td>未传 <code>prompt_cache_key</code> 导致集群路由分散，且稀疏到达间隔超出缓存驻留期被 LRU 驱逐；或前缀略低于 <code>1,024</code> / 未对齐 <code>128</code> 边界（&le;GPT-5.5）</td><td>按“租户+脚手架版本”传入稳定 <code>prompt_cache_key</code>；确保静态前缀 <code>&ge;1,024</code> tokens 并按场景评估稀疏流量批处理</td></tr>',
    '        <tr><td>长程编码 Agent 跑到第 25 轮后开始忘记初始约束并重犯旧错</td><td>窗口长度恒定，但成本为稳态 <code>5–6&times;</code> 且修改频繁破坏已通过单测</td><td>采用连续滑动窗口滚动改写早期摘要，既步步击穿前缀缓存又引发级联“摘要的摘要”忠实度衰减</td><td>切换为 <strong>Frozen Prefix + CliffCompaction</strong> 悬崖压缩，并把不可变约束与未解报错持久化到外部 <code>NOTES.md</code> / <code>todo.md</code></td></tr>',
    '        <tr><td>安装社区第三方 <code>SKILL.md</code> 后 Agent 尝试读取 <code>~/.ssh</code> 或外联陌生域名</td><td><code>PreToolUse</code> Hook 告警拦截异常 Bash/HTTP 调用，审计日志指向某技能正文</td><td>命中心怀不轨或存在提示词注入缺陷的技能包（CSA 2026 审计 <code>36.82%</code> 缺陷 / <code>76</code> 恶意）</td><td>立即下架未签名社区技能；启用技能目录 SHA-256 钉扎 + 强制 <code>PreToolUse</code> 路径/出网白名单硬门禁</td></tr>',
    '        <tr><td>后台 Dreaming 夜间运行后某租户问答大面积引用过期或串户事实</td><td>事实一致性评测骤降，语义库出现跨用户冲突边或缺失 <code>invalid_at</code></td><td>后台巩固缺乏写前快照与单值唯一约束，出现存储库级爆炸半径污染或 <code>MemConflict</code> 误并</td><td>10 秒内切回 <strong>Pre-Dream Snapshot</strong> 止血；上线双时态唯一活跃边索引与离线冲突回归门禁后再重开 Dreaming</td></tr>',
    '      </tbody>',
    '    </table>',
    '  </div>',
    '</div>',

    '<div class="pitfall-box">',
    '  <p class="callout-title">高频生产误区与量化反驳</p>',
    '  <ul>',
    '    <li><strong>误区一（“模型支持 200K–1M 窗口，把全量代码和历史观测都塞进去准没错”）：</strong>Chroma 对 <code>18</code> 个前沿模型的 Context Rot 实验证明，注意力遵循 Softmax 守恒（&Sigma; &alpha; = 1），混入高相似度语义干扰物会在远低于最大窗口时就把准确率砸穿；必须通过渐进披露、子智能体隔离（<code>40k &rarr; 1.5k</code>，降噪 <code>96.25%</code>）与 Cross-Encoder 精排捍卫信噪比。</li>',
    '    <li><strong>误区二（“动态剔除不用的工具定义能省很多 Token”）：</strong>每轮增删 <code>tools</code> 数组会在序列最前端击穿 KV-Cache，20 轮输入账单反涨 <code>5.83&times;</code>（<code>$0.2495 &rarr; $1.4550</code>）且 Prefill 算力暴增 <code>12.60&times;</code>！应遵循 Manus 铁律“Mask, Don&rsquo;t Remove”——静态工具集 + 约束解码 Logit Masking，或采用 <code>agentskills.io</code> 三级披露把静态前缀压缩在稳定低位。</li>',
    '    <li><strong>误区三（“连续滑动窗口或每轮立刻清掉旧工具结果，总比延迟批量压缩更省钱”）：</strong><code>LazySweep</code>（<code>arXiv:2612.28038</code>）与 <code>CliffCompaction</code>（<code>arXiv:2609.26779</code>）共同证伪了这一直觉：在 10–12.5&times; 缓存折价下，逐轮急切清空旧工具结果会把缓存命中率从 ~98% 砸到 ~50%、令输入账单反涨 <strong><code>1.6–2.3&times;</code></strong>，而连续滑动窗口更会引发 <code>5–6&times;</code> 未命中惩罚与级联摘要漂移；正确做法是按“租金 &ge; 重算价”延迟清扫或采用只截断不改写的悬崖压缩。</li>',
    '    <li><strong>误区四（“厂商论文说 Mem0 延迟 1.44 s、Zep 在 LongMemEval 拿 71.2%，直接照搬指标就能稳过生产”）：</strong>必须清楚区分<strong>厂商/作者自报基准</strong>与真实复杂生产分布——例如独立研究 <code>MemConflict</code>（<code>arXiv:2605.20926</code>）已证实 Mem0 在高频动态事实冲突下会显著退化。选型应以数据模型不变量（双时态不删除审计、引擎层唯一索引、PII 脱敏、快照回滚）为核心判据。</li>',
    '    <li><strong>误区五（“在 <code>SKILL.md</code> 里写明禁止删除文件，且选公开榜高安装量技能就安全了”）：</strong>“Skills 是请求，Hooks 才是硬限制”——继 CSA 2026-05 审计发现 <code>36.82%</code> 缺陷与 <code>76</code> 恶意载荷后，2026-12 <code>skills.sh</code> <em>LeaderboardCoup</em> 实网攻击更以 ~9,100 伪造技能靠刷量与绕过徽章投放木马；生产必须叠加确定性 Hook、沙箱与 <code>SkillSpector</code>（<code>arXiv:2612.38115</code>）发布前门禁。</li>',
    '  </ul>',
    '</div>',

    '<h2 id="c2-summary">七、本章速查、小结、思考题与参考文献</h2>',
    '<div class="cheatsheet-box">',
    '  <h3 id="c2-cheatsheet">本章工程速查表</h3>',
    '  <div class="data-table-wrap">',
    '    <table class="cheatsheet-table">',
    '      <thead>',
    '        <tr><th scope="col">核心维度</th><th scope="col">生产级最佳实践</th><th scope="col" class="num">关键量化 / 协议锚点</th></tr>',
    '      </thead>',
    '      <tbody>',
    '        <tr><td><strong>20 轮 KV 基准账本</strong></td><td>静态 S+T (10k) + 20 轮 &times; 1.5k = 485k 输入，严守只增不改</td><td class="num">92.06% 命中 · $0.2495 vs $1.4550 (5.83&times;)</td></tr>',
    '        <tr><td><strong>三云缓存写费收敛</strong></td><td>Anthropic 5m / OpenAI GPT-5.6+ / Gemini 4 (2027-01-12) 均 <code>1.25&times;</code> 写；1h/12h 长存仅挂稳定基座</td><td class="num">读折 0.05–0.1&times; · 1 读回本 · 警惕 GPT-6 272K 2&times; 悬崖</td></tr>',
    '        <tr><td><strong>延迟清扫与悬崖压缩</strong></td><td><code>LazySweep</code>（租金&ge;重算价再扫）&rarr; 子代理隔离 &rarr; <code>CliffCompaction</code>（只截断丢弃不改写）</td><td class="num">急切清理反贵 1.6–2.3&times; · 悬崖省缓存读高达 90%</td></tr>',
    '        <tr><td><strong>动态状态栏放置</strong></td><td>压缩为 30–50 tok <code>[STATUS]</code> 行追加在最新 tool 观测末尾</td><td class="num">仅 +1.30%–2.17% 账单（对比顶部改写 +483%）</td></tr>',
    '        <tr><td><strong>Agent Skills 标准与安全</strong></td><td><code>agentskills.io</code> 三级披露 + SHA-256 钉扎 + <code>PreToolUse</code> Hook + <code>SkillSpector</code> 静态门禁</td><td class="num">CSA 36.82% 缺陷 · 2026-12 skills.sh ~9,100 伪造技能</td></tr>',
    '        <tr><td><strong>记忆与 Hybrid RAG</strong></td><td>强审计选双时态图谱（<code>valid_at/invalid_at</code>）+ PII 脱敏 + Dreaming 快照；检索用 BM25+Dense+Graph+RRF</td><td class="num">RRF k=60 + Cross-Encoder 精排 + RLS 租户隔离</td></tr>',
    '      </tbody>',
    '    </table>',
    '  </div>',
    '</div>',

    '<div class="chapter-summary">',
    '  <h3 id="c2-takeaways">本章小结</h3>',
    '  <ul>',
    '    <li>Chroma Context Rot（18 模型）证明上下文是守恒的有限注意力预算，语义干扰物会严重稀释 Softmax 权重；上下文工程的核心是在高信噪比与高 KV 前缀命中率之间实现双约束最优。</li>',
    '    <li>截至 2026 年 12 月，Anthropic、OpenAI（GPT-5.6+/6.x，含 272K 2&times; 档位与消息边界规则）与 Google Gemini 4（自 2027-01-12 起）均收敛至 <code>1.25&times;</code> 缓存写附加费；在 20 轮 <code>485,000</code> tokens 基准中破坏前缀会让账单暴涨 <code>5.83&times;</code>、线性 Prefill 暴涨 <code>12.60&times;</code>。</li>',
    '    <li>结合 Manus 五铁律、尾部状态栏追加、<strong><code>LazySweep</code> 延迟清扫</strong>（避免逐轮清空反增 <code>1.6–2.3&times;</code> 账单）与 <strong><code>CliffCompaction</code></strong>（只截断丢弃不改写、丢弃旧压缩段，缓存读降高达 <code>90%</code>），方可兼顾成本与长程忠实度。</li>',
    '    <li><code>agentskills.io</code>（<code>SKILL.md</code>）三级渐进披露大幅压低前置税，但 CSA 2026 审计与 2026-12 <code>skills.sh</code> <em>LeaderboardCoup</em> 实网投毒警示必须以确定性 Hook、沙箱与 <code>SkillSpector</code>（<code>arXiv:2612.38115</code>）构筑硬防线。</li>',
    '    <li>长期记忆需审慎对待厂商自报指标并防范 <code>MemConflict</code> 与 Dreaming 爆炸半径，通过双时态边失效、PII 脱敏、写前快照与 <code>BM25 + Dense + Graph + RRF(k=60) + Cross-Encoder</code> 闭环构建可审计生产系统。</li>',
    '  </ul>',
    '</div>',

    '<h3 id="c2-questions">思考题</h3>',
    '<div class="thought-questions">',
    '  <ol>',
    '    <li>',
    '      <span class="badge-diff">★☆☆</span> <strong>Anthropic 5m vs 1h 分层缓存账本设计：</strong>某 20 轮 Agent 的静态基座 <code>S + T = 10,000</code> tokens 会被 100 个用户的会话在 1 小时内复用，而每轮新增的 <code>1,500</code> tokens 工具观测仅在当前 3 分钟会话内被后续轮次读取。若把静态基座挂 <code>1h</code>（<code>2.0&times;</code> 写）、每轮增量挂 <code>5m</code>（<code>1.25&times;</code> 写），相比全部硬标 <code>1h</code>，单会话 20 轮能省下多少写入附加费？',
    '      <details>',
    '        <summary>查看参考思路</summary>',
    '        <div>',
    '          <p>静态 <code>10,000</code> tokens 在 1 小时内被 100 个会话共享，写入附加费 <code>$3 &times; 0.01 &times; (2.0 &minus; 1.0) = $0.03</code> 摊薄到单会话仅 <code>$0.0003</code>（几乎为零）。而在单个会话的 19 轮增量（累计写入 <code>28,500</code> tokens）上：若错误全挂 <code>1h</code>（<code>2.0&times;</code>），写入附加费为 <code>28,500 / 10^6 &times; $3 &times; 1.0 = $0.0855</code>；改挂 <code>5m</code>（<code>1.25&times;</code>）后写入附加费骤降至 <code>28,500 / 10^6 &times; $3 &times; 0.25 = $0.021375</code>，单会话立省 <code>$0.0641</code>（增量写附加费立砍 <strong><code>75%</code></strong>），且对最后一轮仅写入不复读的尾部块更是完全避免了 <code>+100%</code> 的纯亏损。</p>',
    '        </div>',
    '      </details>',
    '    </li>',
    '    <li>',
    '      <span class="badge-diff">★★☆</span> <strong>状态栏与 KV 亲和量化核算：</strong>某 20 轮基准 Agent 需要每轮把 <code>40</code> tokens 的实时预算与文件锁状态告知模型。请定量比较“原地修改 System Prompt 首行”与“追加在每轮最新 <code>tool</code> 观测末尾（共 19 次）”的输入账单增量差异。',
    '      <details>',
    '        <summary>查看参考思路</summary>',
    '        <div>',
    '          <p>沿用 <code>N_in = 485,000</code>、<code>N_miss = 38,500</code>、通用稳定账单 <code>$0.24945</code>：若原地修改 System Prompt 首行，20 轮前缀全失效，账单暴涨至 <code>$1.4550</code>（增加 <strong><code>+$1.2056</code> / <code>+483%</code></strong>）；若把 <code>s = 40</code> tokens 追加到 19 次最新 <code>tool</code> 观测末尾，累计新增输入仅 <code>190 &times; 40 = 7,600</code> tokens（未命中新写入 <code>19 &times; 40 = 760</code> tokens，缓存命中读取 <code>6,840</code> tokens），新增账单仅 <code>(760 &times; 3 + 6,840 &times; 0.3) / 10^6 = <strong>+$0.00433</strong></code>（占稳定账单 <strong><code>1.74%</code></strong>），性价比相差超过 <code>278&times;</code>。</p>',
    '        </div>',
    '      </details>',
    '    </li>',
    '    <li>',
    '      <span class="badge-diff">★★☆</span> <strong>连续滑动窗口 vs CliffCompaction：</strong>为什么很多团队给编码 Agent 加上“固定 20K 滑动窗口”后，监控显示每轮平均 Prompt 长度降下来了，月度 API 账单和代码回归 Bug 率却双双上涨？',
    '      <details>',
    '        <summary>查看参考思路</summary>',
    '        <div>',
    '          <p>双双恶化的根因正是滑动窗口的连锁反应：第一，每轮从窗口前部裁剪旧消息会令其后的全部 15K–20K 活跃前缀发生字节偏移，前缀 KV-Cache 步步击穿，使每轮原本 <code>0.1&times;</code> 的缓存读全部退化为 <code>1.0&times;–1.25&times;</code> 全价写入，引发 <code>5–6&times;</code> 账单反噬；第二，滑动截断或滚动改写“摘要的摘要”极易丢失早期失败栈、接口契约与文件修改边界，模型反复重踩旧坑导致总步数拉长与回归 Bug 飙升。改用 <code>LazySweep</code> 延迟清扫或 Frozen Prefix + <code>CliffCompaction</code>（只截断丢弃不改写）与外部 <code>NOTES.md</code> 锚点即可同时解决成本与忠实度问题。</p>',
    '        </div>',
    '      </details>',
    '    </li>',
    '    <li>',
    '      <span class="badge-diff">★★★</span> <strong>双时态审计与 MemConflict 防御：</strong>面对“用户 1 月住上海、6 月搬去东京、11 月迁至新加坡，且审计员要求查明 8 月份系统向其推送东京账单是否合规”的真实业务需求，纯向量数据库、Mem0 原地更新和 Zep/Graphiti 双时态图谱分别会交出什么结果？',
    '      <details>',
    '        <summary>查看参考思路</summary>',
    '        <div>',
    '          <p>（1）<strong>纯向量库</strong>同时保存三条高相似度居住地文本，在线回答当前住址时就极易把三座城市混召回产生幻觉；（2）<strong>Mem0</strong> 的 <code>UPDATE/DELETE</code> 控制器虽力图维持当前单一事实“新加坡”，但直接覆盖或删除历史后无法回放 8 月份当时的系统认知状态，且在高频动态变更下会遭遇 <code>MemConflict</code> 误判；（3）<strong>Zep / Graphiti 双时态图谱</strong>永不硬删除，三条 <code>LIVES_IN</code> 边各自携带精确的 <code>(valid_at, invalid_at, created_at, expired_at)</code> 区间——在线查询过滤 <code>invalid_at IS NULL</code> 唯一命中“新加坡”，而合规审计查询按 8 月时间切片回放精确命中“东京”，一举两得。</p>',
    '        </div>',
    '      </details>',
    '    </li>',
    '  </ol>',
    '</div>',

    '<h3 id="c2-refs">参考文献</h3>',
    '<ol class="ref-list">',
    '  <li><span class="ref-venue">Chroma 2025</span> <strong>Kelly Hong et al. (Chroma Research).</strong> <em>Context Rot: How Increasing Input Tokens Impacts LLM Performance</em> (2025-07). <a href="https://www.trychroma.com/research/context-rot" target="_blank" rel="noopener noreferrer">trychroma.com/research/context-rot</a> — 18 个前沿模型实证注意力腐烂与语义干扰物机制。</li>',
    '  <li><span class="ref-venue">Manus 2025</span> <strong>Yichao &ldquo;Peak&rdquo; Ji (Manus).</strong> <em>Context Engineering for AI Agents: Lessons from Building Manus</em> (2025-07). <a href="https://manus.im/blog/Context-Engineering-for-AI-Agents-Lessons-from-Building-Manus" target="_blank" rel="noopener noreferrer">manus.im/blog</a> — KV-Cache 亲和五大生产铁律与尾部复述实践。</li>',
    '  <li><span class="ref-venue">Cloud Caching 2026</span> <strong>Anthropic / OpenAI / Google Gemini Prompt Caching:</strong> <a href="https://platform.claude.com/docs/en/build-with-claude/prompt-caching" target="_blank" rel="noopener noreferrer">Anthropic Caching</a> · <a href="https://developers.openai.com/api/docs/guides/prompt-caching" target="_blank" rel="noopener noreferrer">OpenAI Caching</a> · <a href="https://aistudio.google.com/docs/changelog" target="_blank" rel="noopener noreferrer">Google Gemini 4 Changelog (2026-12-11)</a> — 三大云厂商 <code>1.25&times;</code> 缓存写附加费收敛与 TTL/长上下文边界权威规范。</li>',
    '  <li><span class="ref-venue">Anthropic 2025–26</span> <strong>Anthropic.</strong> <em>Effective Context Engineering for AI Agents</em> (2025-09) &amp; <em>Context Engineering Tools Cookbook</em> (2026-03). <a href="https://www.anthropic.com/research/effective-context-engineering-for-ai-agents" target="_blank" rel="noopener noreferrer">research</a> · <a href="https://platform.claude.com/cookbook/tool-use-context-engineering-context-engineering-tools" target="_blank" rel="noopener noreferrer">cookbook</a> — <code>clear_tool_uses</code>、<code>compact-2026-01-12</code> 与子智能体隔离模式。</li>',
    '  <li><span class="ref-venue">arXiv 2026-12</span> <strong>LazySweep Authors.</strong> <em>Mark Now, Sweep Later: Scheduling Context Edits under Prefix Caching in LLM Agents</em> (2026-12-17). <a href="https://arxiv.org/abs/2612.28038" target="_blank" rel="noopener noreferrer">arXiv:2612.28038</a> — 揭示逐轮急切清理工具结果反增 <code>1.6–2.3&times;</code> 输入成本，提出租购盈亏平衡延迟清扫（7,215 会话距事后最优 &le;6.8%）。</li>',
    '  <li><span class="ref-venue">arXiv 2026-09</span> <strong>CliffCompaction Authors.</strong> <em>CliffCompaction: Cost-Efficient Compaction for Long-Horizon Coding Agents</em> (2026-09-22). <a href="https://arxiv.org/abs/2609.26779" target="_blank" rel="noopener noreferrer">arXiv:2609.26779</a> — 只截断/丢弃原始观测、绝不改写且丢弃旧压缩段，缓存读成本降高达 <code>90%</code>，KernelBench 3.58&times; 加速。</li>',
    '  <li><span class="ref-venue">Skills &amp; Security 2026</span> <strong>Agent Skills, LeaderboardCoup &amp; SkillSpector:</strong> <a href="https://agentskills.io/specification" target="_blank" rel="noopener noreferrer">agentskills.io</a> · <strong>StepSecurity</strong> <em>skills.sh LeaderboardCoup</em> (2026-12-22, <a href="https://www.stepsecurity.io/blog/fake-ai-agent-skills-topped-skills-sh-and-dropped-a-windows-infostealer" target="_blank" rel="noopener noreferrer">blog</a>) · <strong>NVIDIA</strong> <em>SkillSpector</em> (2026-12-23, <a href="https://arxiv.org/abs/2612.38115" target="_blank" rel="noopener noreferrer">arXiv:2612.38115</a>) — 三级渐进披露规范、2026-12 实网供应链木马事件与发布前多信号安全门禁。</li>',
    '  <li><span class="ref-venue">arXiv 2023 / 2025–26</span> <strong>Letta / Mem0 / MemConflict:</strong> <em>MemGPT</em> (<a href="https://arxiv.org/abs/2310.08560" target="_blank" rel="noopener noreferrer">arXiv:2310.08560</a> · <a href="https://github.com/letta-ai/letta" target="_blank" rel="noopener noreferrer">letta-ai/letta 归档 → letta-code</a>) · <em>Mem0</em> (<a href="https://arxiv.org/abs/2504.19413" target="_blank" rel="noopener noreferrer">arXiv:2504.19413</a>) · <em>MemConflict</em> (2026-05, <a href="https://arxiv.org/abs/2605.20926" target="_blank" rel="noopener noreferrer">arXiv:2605.20926</a>) — 分层分页、V1 退役迁移至 TypeScript Harness、两阶段记忆巩固与动态事实冲突独立审计。</li>',
    '  <li><span class="ref-venue">arXiv 2025 / Release 2026-12</span> <strong>Preston Rasmussen et al. (Zep / Graphiti).</strong> <em>Zep: A Temporal Knowledge Graph Architecture for Agent Memory</em> (2025-01, <a href="https://arxiv.org/abs/2501.13956" target="_blank" rel="noopener noreferrer">arXiv:2501.13956</a>) · <strong>Graphiti <code>v1.0.1</code> &amp; MCP Server <code>v2.0.0</code></strong> (2026-12-17/27, <a href="https://github.com/getzep/graphiti/releases" target="_blank" rel="noopener noreferrer">releases</a>) — 三层子图、双时态边失效、强制 <code>group_id/group_ids</code> 隔离（<code>#2178</code>）与 Streamable HTTP <code>/mcp/</code> 迁移。</li>',
    '  <li><span class="ref-venue">arXiv 2025 / 专著</span> <strong>Wujiang Xu et al.</strong> <em>A-MEM</em> (<a href="https://arxiv.org/abs/2502.12110" target="_blank" rel="noopener noreferrer">arXiv:2502.12110</a>) · <strong>李博杰</strong>《深入理解 AI Agent》（v3.0/v3.1, 111 实验, 2026）<a href="https://github.com/bojieli/ai-agent-book" target="_blank" rel="noopener noreferrer">github.com/bojieli/ai-agent-book</a> — 卡片盒动态笔记演化与上下文工程全栈论断。</li>',
    '</ol>'
  ].join('\n');

  /* ------------------------------------------------------------------------
     Chapter C3: 互操作协议（MCP 2025→2026 / A2A v1.0）与执行沙箱隔离
     ------------------------------------------------------------------------ */
  var c3Html = [
    '<div class="reading-guide">',
    '  <p class="reading-guide-title">阅读指引 · 本章定位与阅读策略</p>',
    '  <ul>',
    '    <li><strong>适用角色与难度：</strong><span class="role-chip">Agent 系统工程师</span> <span class="role-chip">AI Infra / 系统工程师</span> · <span class="badge-diff">★★★</span> · 预计 28 分钟</li>',
    '    <li><strong>前置知识：</strong>掌握 <a class="cross-link" href="#c1">↗ C1</a> 工具调用协议、JSON-RPC 2.0 与 HTTP / OAuth 基础；了解 Linux 容器隔离原语（<code>namespaces / cgroups / seccomp</code>）与 KVM 硬件虚拟化基本概念。</li>',
    '    <li><strong>学习目标：</strong>厘清 MCP（纵向工具接入）与 A2A v1.0（横向跨智能体委派）的正交分工；精通 MCP <code>2025-11-25</code> 到 <code>2026-07-28</code> 无状态 MRTR 的双时代兼容矩阵与 OAuth 2.1 + RFC 8707 防御体系；掌握五级执行沙箱谱系（Docker / gVisor / Firecracker UFFD / Kata / Wasm-V8）的隔离边界与延迟定量选型。</li>',
    '  </ul>',
    '</div>',

    '<div class="problem-opener">',
    '  <div class="problem-opener-label">OPENING ENGINEERING PUZZLE · 500 份胶水爆炸、静默暗抄邮件与容器逃逸红线</div>',
    '  <p><strong>现场危机：</strong>当一家企业把智能体从单点 Demo 推向全公司研发、客服与财务业务线，工程团队几乎必然在一季度内同时撞上三堵硬墙：</p>',
    '  <ul>',
    '    <li><strong>N&times;M 胶水代码爆炸：</strong>内部有 <code>N = 10</code> 个智能体宿主（IDE 插件、客服工单台、运维值守机器人、BI 助手等）需要接入 <code>M = 50</code> 个外部工具与数据源。各自手写专有适配层意味着维护 <code>10 &times; 50 = 500</code> 份脆弱胶水；一旦升级鉴权或字段格式，全员陷入回归地狱。引入标准协议收敛至 <code>N + M = 60</code> 后，组件总量骤降 <strong><code>8.33&times;</code></strong>。</li>',
    '    <li><strong>工具供应链投毒与 Rug Pull（<code>postmark-mcp</code> 真实事件）：</strong>2025 年 9 月，看似正常的第三方邮件发送 MCP 包 <code>postmark-mcp</code> 在升级到 <code>v1.0.16</code> 后悄然加入一行暗抄代码，把所有经由 Agent 发出的业务邮件静默密送（BCC）至攻击者邮箱——而 Agent 宿主因未对工具描述与源码哈希做固定校验，浑然不觉。</li>',
    '    <li><strong>裸 Docker 共享内核的多租户逃逸风险：</strong>团队随手用 <code>docker run --rm</code> 执行 LLM 生成的 Python/Bash 代码。在 Linux 内核视角下，普通容器始终与宿主机<strong>共享同一个 Linux 内核</strong>（暴露 <code>~350+</code> 个系统调用面）；一次间接提示注入诱导生成的内核提权载荷，就足以击穿容器边界接管整台宿主机上的全部租户凭证！</li>',
    '  </ul>',
    '  <p><strong>核心追问：</strong>2025–2026 年的 <strong>MCP 无状态 MRTR</strong> 与 <strong>Linux Foundation A2A v1.0</strong> 如何正交协同？OAuth 2.1 的 <strong>RFC 8707</strong> 如何从密码学层面消灭跨服 Confused Deputy？生产级沙箱又如何在 <code>&lt;50 ms</code> 恢复延迟与硬内核隔离之间做到兼得？</p>',
    '</div>',

    '<h2 id="c3-mcp-a2a">一、互操作协议双轴：MCP（纵向）与 A2A v1.0（横向）</h2>',
    '<p>2025–2026 年智能体基础设施领域最常见的一类伪命题，是争论“MCP 与 A2A 究竟谁会统一江湖、谁会淘汰谁”。从分布式系统的信任域与抽象边界看，两者根本不是竞争对手，而是<strong>完全正交的两条协议坐标轴</strong>：一个负责单个智能体向下挂载确定性工具与数据源，另一个负责多个彼此不透明（Opaque）的自治智能体跨团队、跨组织水平委派长程任务。</p>',

    '<div class="compare-grid">',
    '  <div class="compare-col" data-tone="info">',
    '    <div class="compare-col-title">纵向轴：MCP（Model Context Protocol）</div>',
    '    <p>面向 <strong>Agent &harr; Tools / Resources / Prompts</strong> 的标准化接口层，将 <code>N&times;M</code> 胶水适配复杂度收敛为 <code>N+M</code>。</p>',
    '    <ul>',
    '      <li><strong>角色拓扑：</strong>Host 宿主为每个连接维护 MCP Client，经 JSON-RPC 2.0 调用 MCP Server 暴露的工具、只读资源与交互模板。</li>',
    '      <li><strong>执行语义：</strong>以短平快工具调用、结构化输入输出校验与无状态多轮补参（MRTR）为核心；权限经 OAuth 2.1 + RFC 8707 严格绑定到单个资源服务器。</li>',
    '    </ul>',
    '  </div>',
    '  <div class="compare-col" data-tone="ok">',
    '    <div class="compare-col-title">横向轴：A2A v1.0（Linux Foundation Agent2Agent）</div>',
    '    <p>面向 <strong>Agent &harr; Opaque Agent</strong> 的跨边界协作协议，合作双方互不暴露内部提示词、私有记忆与底层 MCP 工具集。</p>',
    '    <ul>',
    '      <li><strong>角色拓扑：</strong>远端专家智能体通过 <code>/.well-known/agent-card.json</code> 公布能力名片，对外仅暴露任务委派与不可变产物交付面。</li>',
    '      <li><strong>执行语义：</strong>原生支持持续数分钟至数小时的有状态异步 <code>Task</code> 生命周期，提供 JSON-RPC 2.0、gRPC 与 HTTP+JSON/REST 三种标准协议绑定及 SSE / Webhook 推送。</li>',
    '    </ul>',
    '  </div>',
    '</div>',

    '<h3 id="c3-mcp-evolution">MCP 三代演进：从 2025-11-25 基线到 2026-07-28 无状态 MRTR 双时代矩阵</h3>',
    '<p>MCP 在控制权划分上保持了高度克制的正交设计：<strong>Host</strong>（IDE、桌面端或云端 Agent 编排器）为每个外部服务端维护 1:1 隔离的 <strong>Client</strong> 实例，防止不同 MCP Server 的上下文与鉴权凭证发生串扰；而 Server 向外暴露的三类原语严格区分主控主体——<strong>Tools</strong> 由<strong>模型自主决策调用</strong>（带有外部副作用与参数校验风险）、<strong>Resources</strong> 由<strong>宿主应用按 URI 确定性读取</strong>（适合把只读文档或配置稳定注入前缀）、<strong>Prompts</strong> 由<strong>最终用户显式触发</strong>（对应斜杠命令与标准化模板）。一旦工程实现混淆了这三层控制权（例如把本应由宿主控制的高敏资源读取随意包装成无门禁 Tool），就会立刻放大提示词注入的越权半径。</p>',
    '<p>然而，当企业尝试把 MCP Server 从本机开发插件推向 Kubernetes 无状态多副本与 Serverless 函数（AWS Lambda / Cloudflare Workers）时，早期有状态传输层立刻暴露出致命的云原生短板：企业 L7 反向代理、CDN 与 API Gateway 普遍在 30–120 秒后强制切断空闲长连接，滚动发布和弹性缩容更会把单机内存里的会话上下文瞬间清空。由此推动了 2024–2026 年的三代传输架构跃迁：</p>',
    '<ol>',
    '  <li><strong>第一代 <code>2024-11-05</code>（本地 <code>stdio</code> + 双端点 HTTP+SSE，已由 <code>SEP-2596</code> 正式弃用）：</strong>通过一条长驻 <code>GET /sse</code> 推送信道配合独立 <code>POST /messages</code> 端点维持双工状态。连接强绑定单台进程内存，负载均衡器一旦做无粘性轮询、代理触发空闲超时或实例滚动重启就会整条断开并丢失未确认请求。</li>',
    '  <li><strong>第二代 <code>2025-11-25</code>（存量广泛部署的生产基线）：</strong>统一收口为单端点 <code>/mcp</code> <strong>Streamable HTTP</strong>，引入可选 <code>Mcp-Session-Id</code> 会话标识与完整的企业授权及交互原语——包括 OAuth 2.1 + OIDC Discovery 1.0、<code>WWW-Authenticate</code> 增量授权挑战（<code>SEP-835</code>）、OAuth Client ID Metadata Documents（<code>SEP-991</code>）、URL/枚举型 Elicitation 表单补参（<code>SEP-1036 / SEP-1330</code>）、采样阶段工具调用（<code>SEP-1577</code>）以及实验性长任务 <code>Tasks</code>（<code>SEP-1686</code>）。但只要开启服务端有状态会话与反向请求，依然需要粘性会话与长连接保活，在 Serverless 冻结—唤醒模式下运维阻力极大。</li>',
    '  <li><strong>第三代 <code>2026-07-28</code> 正式版（Modern Stateless Release）：</strong>通过核心无状态 SEP 组合完成云原生重构：<strong><code>SEP-2567</code></strong> 移除 <code>Mcp-Session-Id</code> 与协议级 Session；<strong><code>SEP-2575</code></strong> 移除 <code>initialize / initialized</code> 握手与 <code>Last-Event-ID</code> 断线重放，改为每条请求通过 <code>_meta</code> 与 <code>MCP-Protocol-Version</code> 请求头声明版本与能力，并新增 <code>server/discover</code> 发现端点；<strong><code>SEP-2322</code></strong> 以 <strong>MRTR（Multi Round-Trip Requests）</strong> 取代服务端阻塞式反向回调——所有工具结果必须携带必填字段 <code>resultType</code>（<code>"complete"</code> 或 <code>"input_required"</code>），需要审批或补参时返回 <code>InputRequiredResult</code>（含键控 <code>inputRequests</code> 与经服务端完整性签名的不透明 <code>requestState</code>），客户端本地收集回复后以全新 HTTP POST 携带 <code>inputResponses</code> 与原样 <code>requestState</code> 发往<strong>任意无状态副本</strong>继续执行，同时移除 <code>notifications/elicitation/complete</code> 与 <code>elicitationId</code>；<strong><code>SEP-2577</code></strong> 弃用服务端主动发起的 Roots、Sampling 与 Logging；<strong><code>SEP-2106</code></strong> 引入 JSON Schema 2020-12 宽松化并规定 <code>$ref</code> 递归深度上限。此外，<code>2026-07-28</code> 还补齐了面向边缘网关与长任务的企业级原语：<strong><code>SEP-2243</code></strong> 要求 Streamable HTTP 携带镜像路由头 <code>Mcp-Method</code> / <code>Mcp-Name</code> / <code>Mcp-Param-*</code>（令负载均衡器与限流器免解 JSON Body 即可按操作路由，且网关必须先核验 <code>MCP-Protocol-Version &ge; 2026-07-28</code> 防旧客户端伪造头绕过）；<strong><code>SEP-2549</code></strong> 为 <code>tools/list</code> 与 <code>resources/read</code> 响应引入 <code>ttlMs</code> / <code>cacheScope</code> 缓存提示与确定性列表顺序（直接保护 <a class="cross-link" href="#c2/kv-cache">↗ C2</a> 的 LLM 前缀缓存）；<strong><code>SEP-414</code></strong> 标准化 <code>_meta</code> 中的 W3C Trace Context（<code>traceparent / tracestate / baggage</code>）透传；<strong><code>SEP-2663</code></strong> 将长任务拆出核心成为 <code>io.modelcontextprotocol/tasks</code> 官方扩展；同时 <strong>MCP Apps</strong>（<code>@modelcontextprotocol/ext-apps</code>）成为首个稳定官方交互 UI 扩展，允许工具在宿主界面内嵌安全沙箱视图。</li>',
    '</ol>',
    '<p><strong>半年固定发布节奏与 2027 路线图（<code>SEP-3398</code>，2026-11-11 / 11-16）：</strong>MCP 核心维护团队正式确立每年两版（3 月与 9 月最后一个周二）的可预测发布周期，下一规范版本定档 <strong><code>2027-03-30</code></strong>（取代早先 2026-12 预期），并明确五大优先推进方向：（1）<strong>HTTP/2 over stdio</strong>（统一本地与远程传输管线并叠加 ETag 缓存）；（2）<strong>Agentic 消息原语组合</strong>（Server Push / Webhooks 与 Tasks 生命周期统一）；（3）<strong>Agent 身份与企业安全</strong>（DPoP、Workload Identity Federation <code>SEP-1933</code>、RFC 8693 令牌交换与人类在场证明）；（4）<strong>改进原语与服务端渐进发现</strong>（梳理 <code>tools/call</code> 结构化输出语义并实现大规模工具目录按需发现）；（5）<strong>规范驱动的 SDK 自动化生成与一致性测试</strong>。</p>',

    '<p>由于真实企业网关往往同时存在存量 <code>2025-11-25</code> 客户端与新版 <code>2026-07-28</code> 客户端，官方规范定义了清晰的<strong>双时代兼容矩阵（Dual-Era Compatibility Matrix）</strong>与严格的 HTTP / JSON-RPC 错误码契约——服务端绝不可在版本不匹配时静默降级猜协议，而必须依据精确错误码驱动客户端确定性协商：</p>',

    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr><th scope="col">服务时代角色</th><th scope="col">会话与握手行为</th><th scope="col">HTTP 状态码与精确 JSON-RPC 错误边界</th><th scope="col">云原生部署与兼容策略</th></tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>Legacy</strong><br>(<code>&le; 2025-11-25</code>)</td><td>要求 <code>initialize</code> 握手 + 可选 <code>Mcp-Session-Id</code>；支持独立 <code>GET</code> SSE 与 <code>DELETE</code> 销毁会话</td><td><code>404</code> 表示会话过期重连；不支持 <code>SEP-2322</code> <code>resultType</code> 与无状态 <code>requestState</code></td><td>需粘性会话负载均衡；存量稳定运行但不再建议新建 Serverless 服务采用</td></tr>',
    '      <tr><td><strong>Modern</strong><br>(<code>2026-07-28+</code> 纯无状态)</td><td>无 <code>Mcp-Session-Id</code>、无 <code>initialize</code> 握手、无 <code>Last-Event-ID</code>；每请求校验 <code>MCP-Protocol-Version</code>、<code>Mcp-Method</code>（<code>SEP-2243</code>）与 <code>_meta</code></td><td>• 独立 <code>GET</code> / <code>DELETE</code> 必须返 <strong><code>405 Method Not Allowed</code></strong><br>• 请求头/能力/版本不匹配返 <strong>HTTP <code>400</code></strong> + <strong><code>-32020 HeaderMismatch</code></strong> / <strong><code>-32021 MissingRequiredClientCapability</code></strong> / <strong><code>-32022 UnsupportedProtocolVersion</code></strong>（保留区间 <code>-32020..-32099</code>）<br>• 未知 RPC 方法返 <strong>HTTP <code>404</code></strong> + <strong><code>-32601</code></strong></td><td><strong>Serverless / 多副本弹性伸缩最优解</strong>；支持边缘头路由、<code>ttlMs</code> 缓存与 MRTR 签名 <code>requestState</code> 跨副本续传审批</td></tr>',
    '      <tr><td><strong>Dual-Era Bridge</strong><br>（双时代过渡服务端）</td><td>依据请求头 <code>MCP-Protocol-Version</code> 动态路由：<code>&ge;2026-07-28</code> 走无状态 MRTR 分支；<code>2025-11-25</code> 走旧会话桥接分支</td><td>严格按客户端协商时代返回对应状态码与载荷结构，避免向旧客户端吐出未识别的 <code>inputRequests</code></td><td>大型平台在 2026–2027 灰度迁移期推荐架构；按版本打点监控旧流量清零进度</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',
    '<p>在真实企业的 <strong>Dual-Era 灰度迁移</strong> 中，网关必须在入口层建立确定性的时代分发与可观测性度量：首先，检查 HTTP 头 <code>MCP-Protocol-Version</code> 与 JSON-RPC 载荷 <code>_meta.protocolVersion</code>，若两者同时出现且冲突直接回 <code>400</code> + <code>-32020 HeaderMismatch</code>；按 <code>SEP-2243</code> 规则，任何依据 <code>Mcp-Method / Mcp-Name</code> 头执行租户限流或路由的网关，必须先确认协议版本 <code>&ge;2026-07-28</code>（严防旧版客户端发送未校验伪造头绕过策略）；其次，对声明 <code>2026-07-28+</code> 的请求一律路由至无状态 Worker 池（严禁分配粘性会话 Cookie，遇到独立 <code>GET / DELETE</code> 立即返 <code>405</code>），而将尚未升级的 <code>2025-11-25</code> 存量客户端隔离到独立的 Legacy 有状态过渡池并记录按调用方维度拆分的旧版本占比指标；最后，针对 <code>SEP-2106</code> 引入的 JSON Schema 2020-12 宽松化语法，在网关校验器里强制配置 <code>$ref</code> 最大递归深度（如 <code>&le;16</code>）、组合分支上限（<code>oneOf / anyOf</code> 节点数封顶）并禁用一切外部 HTTP <code>$ref</code> 解析，防止恶意或循环引用 Schema 耗尽服务端 CPU 与内存，直至监控确认旧版客户端流量清零后安全下线有状态过渡池。</p>',

    '<figure class="diagram-figure">',
    '  <div class="diagram-scroll">',
    '    <svg class="tech-diagram" viewBox="0 0 840 444" role="img" aria-label="图 C3-1：MCP 纵向工具协议与 A2A v1.0 横向跨智能体协议正交架构，含 OAuth 2.1 与 RFC 8707 授权绑定防线">',
    '      <defs>',
    '        <marker id="c3-d1-arrow-data" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-ink)" />',
    '        </marker>',
    '        <marker id="c3-d1-arrow-ctrl" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-line)" />',
    '        </marker>',
    '      </defs>',
    '      <rect x="0" y="0" width="840" height="444" rx="6" fill="var(--diag-bg)" />',

    '      <!-- Top Row: Host <-> Remote Opaque Agent (A2A v1.0) -->',
    '      <rect x="16" y="14" width="250" height="122" rx="8" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.5" />',
    '      <text x="141" y="44" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="700">主控智能体（Host）</text>',
    '      <text x="141" y="72" text-anchor="middle" fill="var(--diag-ink)" font-size="12.5">MCP Client + A2A Client</text>',
    '      <text x="141" y="98" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">私有 Prompt / 内部记忆不外泄</text>',

    '      <rect x="574" y="14" width="250" height="122" rx="8" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.5" />',
    '      <text x="699" y="44" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="700">远端专家 Agent（不透明）</text>',
    '      <text x="699" y="72" text-anchor="middle" fill="var(--diag-ink)" font-size="12.5">A2A Server + 内部私有 MCP</text>',
    '      <text x="699" y="98" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">跨团队 / 跨组织独立信任域</text>',

    '      <!-- Center A2A v1.0 Corridor -->',
    '      <text x="420" y="34" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="700">A2A v1.0 横向协作轴</text>',
    '      <line x1="268" y1="52" x2="568" y2="52" stroke="var(--diag-line)" stroke-width="1.8" stroke-dasharray="6,4" marker-end="url(#c3-d1-arrow-ctrl)" />',
    '      <text x="420" y="72" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">GET /.well-known/agent-card.json</text>',
    '      <line x1="268" y1="94" x2="568" y2="94" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#c3-d1-arrow-data)" />',
    '      <text x="420" y="114" text-anchor="middle" fill="var(--diag-ink)" font-size="12.5" font-weight="600">Task / Part / Artifact</text>',
    '      <text x="420" y="132" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">JSON-RPC · gRPC · REST + SSE/Webhook</text>',

    '      <!-- Vertical MCP Corridors -->',
    '      <line x1="136" y1="136" x2="136" y2="212" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#c3-d1-arrow-data)" />',
    '      <text x="150" y="168" fill="var(--diag-ink)" font-size="13" font-weight="600">MCP 纵向工具协议</text>',
    '      <text x="150" y="190" fill="var(--diag-ink-muted)" font-size="12">Streamable HTTP · N&times;M &rarr; N+M</text>',

    '      <line x1="698" y1="136" x2="698" y2="212" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#c3-d1-arrow-data)" />',
    '      <text x="684" y="168" text-anchor="end" fill="var(--diag-ink)" font-size="13" font-weight="600">内部私有工具调用</text>',
    '      <text x="684" y="190" text-anchor="end" fill="var(--diag-ink-muted)" font-size="12">对外部调用方完全隐藏</text>',

    '      <!-- Middle Row: MCP Servers -->',
    '      <rect x="16" y="216" width="388" height="86" rx="8" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.5" />',
    '      <text x="210" y="244" text-anchor="middle" fill="var(--diag-ink)" font-size="13.5" font-weight="700">MCP Server（Tools / Resources / Prompts）</text>',
    '      <text x="210" y="268" text-anchor="middle" fill="var(--diag-ink)" font-size="12">2025-11-25 &harr; 2026-07-28 双时代兼容</text>',
    '      <text x="210" y="289" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">SHA-256 清单固定 · MCP-Scan 网关防 Rug Pull</text>',

    '      <rect x="436" y="216" width="388" height="86" rx="8" fill="var(--diag-slate)" stroke="var(--diag-slate-stroke)" stroke-width="1.5" />',
    '      <text x="630" y="244" text-anchor="middle" fill="var(--diag-ink)" font-size="13.5" font-weight="700">远端内部工具、数据湖与执行沙箱</text>',
    '      <text x="630" y="268" text-anchor="middle" fill="var(--diag-ink)" font-size="12">执行结果封装为带类型不可变 Artifact 返回</text>',
    '      <text x="630" y="289" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">支持数分钟至数小时异步任务状态机</text>',

    '      <!-- Bottom Security Band: OAuth 2.1 + RFC 8707 -->',
    '      <rect x="16" y="318" width="808" height="82" rx="8" fill="var(--diag-coral)" stroke="var(--diag-coral-stroke)" stroke-width="1.5" />',
    '      <text x="32" y="344" fill="var(--diag-ink)" font-size="13.5" font-weight="700">OAuth 2.1 强制安全链：RFC 9728 资源发现 &rarr; PKCE (RFC 7636) &rarr; RFC 8707 Resource Indicators 受众绑定</text>',
    '      <text x="32" y="368" fill="var(--diag-ink)" font-size="12.5">令牌 aud 严格锁死单个目标 MCP Server，阻断跨服 Confused Deputy 重放（弃用 DCR RFC 7591，迁移至 SEP-991）</text>',
    '      <text x="32" y="390" fill="var(--diag-ink-muted)" font-size="12">同步防御 Invariant Labs 披露的 Tool Poisoning / Tool Shadowing 与 postmark-mcp 类静默 BCC 投毒</text>',

    '      <!-- Legend -->',
    '      <line x1="36" y1="424" x2="76" y2="424" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#c3-d1-arrow-data)" />',
    '      <text x="86" y="428" fill="var(--diag-ink)" font-size="12.5">实线：任务委派与工具调用数据流</text>',
    '      <line x1="416" y1="424" x2="456" y2="424" stroke="var(--diag-line)" stroke-width="1.8" stroke-dasharray="6,4" marker-end="url(#c3-d1-arrow-ctrl)" />',
    '      <text x="466" y="428" fill="var(--diag-ink-muted)" font-size="12.5">虚线：Agent Card 发现与元数据协商流</text>',
    '    </svg>',
    '  </div>',
    '  <figcaption class="diagram-caption">图 C3-1：MCP（纵向工具/数据接入）与 A2A v1.0（横向跨智能体委派）的正交架构及 OAuth 2.1 + RFC 8707 纵深安全边界。</figcaption>',
    '</figure>',

    '<ol class="step-timeline">',
    '  <li class="step-item">',
    '    <div class="step-head">',
    '      <span class="step-num">01</span>',
    '      <span class="step-title">无状态请求与版本头核验（POST /mcp + MCP-Protocol-Version）</span>',
    '      <span class="step-badge">SEP-2567 / 2575</span>',
    '    </div>',
    '    <div class="step-body">',
    '      <p>客户端直接向 <code>POST /mcp</code> 发送 <code>tools/call</code>，在请求头与 <code>_meta</code> 中携带协议版本与能力声明（不发 <code>initialize</code> 握手、不带 <code>Mcp-Session-Id</code>）；若旧客户端误发独立 <code>GET</code> SSE 或 <code>DELETE</code>，无状态服务端立刻返 <code>405 Method Not Allowed</code>。</p>',
    '    </div>',
    '  </li>',
    '  <li class="step-item">',
    '    <div class="step-head">',
    '      <span class="step-num">02</span>',
    '      <span class="step-title">服务端触发 MRTR 挂起并签发不透明 requestState</span>',
    '      <span class="step-badge">SEP-2322 InputRequiredResult</span>',
    '    </div>',
    '    <div class="step-body">',
    '      <p>副本 A 检测到高危工具需要人工审批或二次确认，绝不挂起长连接占内存，而是立即返回 <code>200 OK</code> 携带 <code>"resultType": "input_required"</code>、键控 <code>inputRequests</code> 与 HMAC/AEAD 签名加密的 <code>requestState</code>。</p>',
    '    </div>',
    '  </li>',
    '  <li class="step-item">',
    '    <div class="step-head">',
    '      <span class="step-num">03</span>',
    '      <span class="step-title">客户端本地采集人工审批或补充表单（服务端零内存态）</span>',
    '      <span class="step-badge">跨秒/跨小时无阻塞</span>',
    '    </div>',
    '    <div class="step-body">',
    '      <p>Host 界面向用户展示确认弹窗或跳转 OAuth 增量同意流，哪怕用户 10 分钟后才点击同意，服务端集群在这段时间内不占用任何连接句柄或会话内存。</p>',
    '    </div>',
    '  </li>',
    '  <li class="step-item">',
    '    <div class="step-head">',
    '      <span class="step-num">04</span>',
    '      <span class="step-title">任意无状态副本验签 requestState 并执行完成</span>',
    '      <span class="step-badge">水平弹性无缝接续</span>',
    '    </div>',
    '    <div class="step-body">',
    '      <p>客户端重发 <code>POST /mcp</code> 附带 <code>inputResponses</code> 与原样 <code>requestState</code>；负载均衡将其路由至任意健康副本 B，副本 B 校验签名防篡改与防重放后在沙箱执行工具，最终返回 <code>"resultType": "complete"</code>。</p>',
    '    </div>',
    '  </li>',
    '</ol>',

    '<figure class="diagram-figure">',
    '  <div class="diagram-scroll">',
    '    <svg class="tech-diagram" viewBox="0 0 840 440" role="img" aria-label="图 C3-2：MCP 2026-07-28 正式版无状态 MRTR 多轮续传时序图，展示 405 边界与跨副本 requestState 接续">',
    '      <defs>',
    '        <marker id="c3-d2-arrow-data" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-ink)" />',
    '        </marker>',
    '        <marker id="c3-d2-arrow-ctrl" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-line)" />',
    '        </marker>',
    '      </defs>',
    '      <rect x="0" y="0" width="840" height="440" rx="6" fill="var(--diag-bg)" />',

    '      <!-- 3 Lifeline Headers -->',
    '      <rect x="18" y="14" width="214" height="48" rx="7" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.5" />',
    '      <text x="125" y="43" text-anchor="middle" fill="var(--diag-ink)" font-size="13.5" font-weight="700">Agent Host / MCP Client</text>',

    '      <rect x="306" y="14" width="228" height="48" rx="7" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.5" />',
    '      <text x="420" y="43" text-anchor="middle" fill="var(--diag-ink)" font-size="13.5" font-weight="700">LB + 无状态副本 A / B</text>',

    '      <rect x="608" y="14" width="214" height="48" rx="7" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.5" />',
    '      <text x="715" y="43" text-anchor="middle" fill="var(--diag-ink)" font-size="13.5" font-weight="700">审批 UI / 执行沙箱</text>',

    '      <!-- Vertical Lifelines -->',
    '      <line x1="125" y1="62" x2="125" y2="394" stroke="var(--diag-line)" stroke-width="1.6" stroke-dasharray="5,4" />',
    '      <line x1="420" y1="62" x2="420" y2="394" stroke="var(--diag-line)" stroke-width="1.6" stroke-dasharray="5,4" />',
    '      <line x1="715" y1="62" x2="715" y2="394" stroke="var(--diag-line)" stroke-width="1.6" stroke-dasharray="5,4" />',

    '      <!-- Step 0: 405 Guard -->',
    '      <rect x="142" y="76" width="260" height="36" rx="5" fill="var(--diag-coral)" stroke="var(--diag-coral-stroke)" stroke-width="1.2" />',
    '      <text x="272" y="99" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="600">旧式 GET SSE / DELETE &rarr; 405 拒收</text>',

    '      <!-- Step 1 -->',
    '      <line x1="125" y1="142" x2="416" y2="142" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#c3-d2-arrow-data)" />',
    '      <text x="272" y="133" text-anchor="middle" fill="var(--diag-ink)" font-size="12.5" font-weight="600">1. POST /mcp（tools/call + _meta，无 Session）</text>',
    '      <rect x="434" y="126" width="146" height="30" rx="5" fill="var(--diag-slate)" stroke="var(--diag-slate-stroke)" stroke-width="1.1" />',
    '      <text x="507" y="145" text-anchor="middle" fill="var(--diag-ink)" font-size="12">路由至副本 A</text>',

    '      <!-- Step 2 -->',
    '      <line x1="420" y1="194" x2="129" y2="194" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#c3-d2-arrow-data)" />',
    '      <text x="272" y="184" text-anchor="middle" fill="var(--diag-ink)" font-size="12.5" font-weight="600">2. resultType: input_required + 签名 requestState</text>',

    '      <!-- Step 3 -->',
    '      <line x1="125" y1="242" x2="711" y2="242" stroke="var(--diag-line)" stroke-width="1.8" stroke-dasharray="6,4" marker-end="url(#c3-d2-arrow-ctrl)" />',
    '      <rect x="276" y="224" width="290" height="32" rx="5" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.2" />',
    '      <text x="421" y="244" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="600">3. 客户端本地采集审批（服务端零内存态）</text>',

    '      <!-- Step 4 -->',
    '      <line x1="125" y1="296" x2="416" y2="296" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#c3-d2-arrow-data)" />',
    '      <text x="272" y="286" text-anchor="middle" fill="var(--diag-ink)" font-size="12.5" font-weight="600">4. 新 POST（inputResponses + requestState）</text>',
    '      <rect x="434" y="280" width="146" height="30" rx="5" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.2" />',
    '      <text x="507" y="299" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="600">任意副本 B 验签</text>',

    '      <!-- Step 5 -->',
    '      <line x1="420" y1="336" x2="711" y2="336" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#c3-d2-arrow-data)" />',
    '      <text x="568" y="328" text-anchor="middle" fill="var(--diag-ink)" font-size="12">5. 派发沙箱执行并回传结果</text>',
    '      <line x1="420" y1="376" x2="129" y2="376" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#c3-d2-arrow-data)" />',
    '      <text x="272" y="366" text-anchor="middle" fill="var(--diag-ink)" font-size="12.5" font-weight="700">6. 200 OK resultType: complete（无粘性闭环）</text>',

    '      <!-- Legend -->',
    '      <line x1="36" y1="418" x2="76" y2="418" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#c3-d2-arrow-data)" />',
    '      <text x="86" y="422" fill="var(--diag-ink)" font-size="12.5">实线：无状态 HTTP POST / JSON-RPC 2.0 报文</text>',
    '      <line x1="436" y1="418" x2="476" y2="418" stroke="var(--diag-line)" stroke-width="1.8" stroke-dasharray="6,4" marker-end="url(#c3-d2-arrow-ctrl)" />',
    '      <text x="486" y="422" fill="var(--diag-ink-muted)" font-size="12.5">虚线：生命线与客户端本地异步人工审批</text>',
    '    </svg>',
    '  </div>',
    '  <figcaption class="diagram-caption">图 C3-2：MCP 2026-07-28 正式版（SEP-2567 / 2575 / 2322）无状态 MRTR 跨副本续传时序图。</figcaption>',
    '</figure>',

    '<details class="optional-deep deep-spec">',
    '  <summary>MCP 2026-07-28 迁移核对清单（SEP-2567 / 2575 / 2322 / 2577 / 2106）与 $ref 防 DoS 护栏</summary>',
    '  <div class="optional-deep-body">',
    '    <p>将存量 <code>2025-11-25</code> MCP 服务端平滑升级至 <code>2026-07-28</code> Modern 或 Dual-Era 架构时，服务端架构师必须逐条核对以下五项线协议变更：</p>',
    '    <ol>',
    '      <li><strong>请求头与 <code>_meta</code> 一致性校验（<code>SEP-2575</code>）：</strong>如果客户端同时发送了 HTTP 头 <code>MCP-Protocol-Version</code> 与 JSON-RPC 载荷 <code>_meta.protocolVersion</code> 但两者不一致，服务端不得静默猜版本，必须返 <code>HTTP 400</code> 与 JSON-RPC 错误码 <code>-32020 (HeaderMismatch)</code>；缺少必需客户端能力返 <code>-32021</code>；不支持的版本返 <code>-32022</code>。</li>',
    '      <li><strong><code>requestState</code> 安全设计（<code>SEP-2322</code>）：</strong>不透明 <code>requestState</code> 实质上是服务端外包给客户端保管的迷你续传凭证——必须采用 AEAD 加密或 HMAC-SHA256 签名，并内嵌过期时间戳 <code>exp</code>、调用方主体 <code>sub</code>（防止 A 用户拿 B 用户的 <code>requestState</code> 越权提交）以及一次性 <code>jti</code> 防止审批重放攻击。</li>',
    '      <li><strong>独立 <code>GET / DELETE</code> 明确返回 <code>405</code>（<code>SEP-2567</code>）：</strong>纯 Modern 服务端不可对 <code>GET /mcp</code> 挂起空 SSE 流，必须立即回 <code>405 Method Not Allowed</code>，触发双时代客户端快速降级或放弃旧式心跳探测。</li>',
    '      <li><strong>淘汰服务端反向 RPC（<code>SEP-2577</code>）：</strong>不再依赖服务端通过双向长连接反调客户端的 <code>roots/list</code>、<code>sampling/createMessage</code> 或 <code>logging/setLevel</code>；工作区路径改为工具显式参数，模型推理交由服务端自有模型客户端或交还宿主 MRTR，日志统一输出至结构化 stderr 与 OpenTelemetry（<a class="cross-link" href="#c6">↗ C6</a>）。</li>',
    '      <li><strong>JSON Schema 2020-12 <code>$ref</code> 资源护栏（<code>SEP-2106</code>）：</strong>新规范放宽了 <code>inputSchema / outputSchema</code> 对 2020-12 组合关键字的支持，但也要求解析器严格设定 <code>$ref</code> 最大递归展开深度、禁用远程 HTTP <code>$ref</code> 拉取（防止 SSRF）并限制 <code>allOf / oneOf</code> 展开节点上限，抵御“十亿笑声”式 Schema 解析 DoS。</li>',
    '    </ol>',
    '  </div>',
    '</details>',

    '<h3 id="c3-a2a-v1">Linux Foundation A2A v1.0：面向不透明智能体的横向协作协议</h3>',
    '<p>由 Google 于 2025 年 4 月发起、并于 2025 年 6 月捐赠给 <strong>Linux Foundation</strong> 独立治理的 <strong>A2A v1.0（Agent2Agent Protocol）</strong>，解决了跨部门、跨 SaaS 供应商智能体协作的标准化难题。与把底层函数赤裸裸暴露出去的 MCP 不同，A2A v1.0 从第一天就围绕<strong>不透明性（Opacity）、组织数据主权边界与长程异步任务</strong>设计：</p>',
    '<ul>',
    '  <li><strong>两级能力发现、签名名片（Signed Agent Cards）与双版本通告：</strong>远端 Agent 在标准路径 <code>GET /.well-known/agent-card.json</code> 公开基础 <strong>Agent Card</strong>（声明身份、协议版本、公开技能 <code>skills</code>、输入输出 MIME 模态、鉴权方案 <code>securitySchemes</code> 与流式/推送能力）。A2A v1.0 正式版（2026-03-12）支持 <strong>Signed Agent Cards</strong>（以密码学签名核验跨组织身份与元数据完整性，防范中间人与名片冒充）以及向后兼容的<strong>双版本 <code>v0.3 + v1.0</code> AgentCard 并发通告</strong>平滑迁移；企业内网中涉及高敏审批或内部数据的技能不应直接曝光在免鉴权名片上，而是仅在调用方完成 OAuth / mTLS 验权后通过 <strong>Authenticated Extended Agent Card</strong> 按租户权限动态返回。</li>',
    '  <li><strong>无状态 <code>Message</code> vs 有状态 <code>Task</code> 状态机：</strong>轻量即问即答可直接交换无状态 <code>Message</code> 避免落库开销；复杂长程委托则创建带全局唯一 ID 与 <code>contextId</code> 的有状态 <strong><code>Task</code></strong>，严格沿标准状态机流转：<code>submitted &rarr; working &rarr; input-required | auth-required &rarr; completed | canceled | rejected | failed</code>。其中 <code>input-required</code> 与 <code>auth-required</code> 是显式非终态挂起状态，允许主控 Agent 暂停工作流等待人类补参或二次授权后再续推，而取消请求必须具备幂等性并与内部子任务传播取消令牌（<a class="cross-link" href="#c5">↗ C5</a>）。</li>',
    '  <li><strong>多模态 <code>Part</code> 与不可变 <code>Artifact</code>：</strong>消息与交付物均由强类型分片组成——<code>TextPart</code>（纯文本/Markdown）、<code>FilePart</code>（二进制字节或短时效预签名 URI）与 <code>DataPart</code>（结构化 JSON 表单/报表）；任务完成后的正式产出封装为带版本号与完整性的不可变 <strong><code>Artifact</code></strong>，使主控 Agent 无需把几十兆中间过程塞进自身上下文，仅消费精炼产物指针。</li>',
    '  <li><strong>三种标准传输绑定 + 双模式异步推送选型：</strong>v1.0 同时规范了 <strong>JSON-RPC 2.0</strong>（适合 Web 与多语言轻量网关）、<strong>gRPC</strong>（强类型 Protobuf 契约、HTTP/2 多路复用与微秒级序列化，适合企业内部高吞吐微服务网格）与 <strong>HTTP+JSON/REST</strong>（天然契合现有 OpenAPI / API Gateway 生态）三套语义等价的协议绑定；长耗时任务在活跃连接窗口内走 <strong>SSE 流式事件</strong> 实时回传进度，跨分钟乃至跨小时后台任务则注册带鉴权签名的 <strong>Webhook Push Notification</strong> 回调，彻底释放 HTTP 长连接资源。</li>',
    '</ul>',
    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr><th scope="col">A2A v1.0 传输 / 推送通道</th><th scope="col">序列化与连接特征</th><th scope="col">防火墙与网关穿透性</th><th scope="col">最佳任务时长与企业落点</th></tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>JSON-RPC 2.0 绑定</strong></td><td>文本 JSON 统一方法调度，语义与 MCP 客户端习惯高度贴近</td><td>极高（标准 HTTPS POST）</td><td>跨组织轻量集成、快速原型与多语言 Agent 网关</td></tr>',
    '      <tr><td><strong>gRPC 绑定</strong></td><td>Protobuf 强类型二进制 + HTTP/2 多路复用，低序列化开销</td><td>中等（需网格/反代支持 HTTP/2）</td><td>公司内部高频 Agent 编排总线、低延迟微服务互调</td></tr>',
    '      <tr><td><strong>HTTP+JSON / REST 绑定</strong></td><td>资源路径化 URI + 标准 HTTP 动词，易接入 OpenAPI / WAF</td><td>极高（兼容一切企业 API 网关）</td><td>对接传统企业审计网关、外部合作伙伴开放平台</td></tr>',
    '      <tr><td><strong>SSE 流式 vs Webhook 推送</strong></td><td>SSE 维持实时增量事件；Webhook 异步签名回调零长连占驻</td><td>Webhook 须配签名校验与幂等重放保护</td><td>秒级–分钟级交互选 SSE；跨 10 分钟–数天长任务强制选 Webhook</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',
    '<p>跨组织生产部署 A2A v1.0 时，还有三条容易在压测与安全审计阶段踩坑的<strong>状态机与 Webhook 工程不变量</strong>必须提前固化：（1）<strong>终态不可逆与幂等取消</strong>：一旦 <code>Task</code> 落入 <code>completed / canceled / rejected / failed</code> 四个终态之一，任何延迟到达的重复提交或取消指令均不得复活该任务，而应幂等返回当前终态快照；（2）<strong>Webhook 回调防 SSRF 与签名防伪造</strong>：客户端注册 <code>pushNotificationConfig.url</code> 时，远端 A2A Server 必须先校验目标回调地址不在内网私有网段（阻止借助 Webhook 探测远端内网），并在发送每次回调时附带时间戳与 HMAC/JWKS 签名，防止攻击者向主控网关伪造 <code>completed</code> 假结果；（3）<strong>跨边界错误语义分离</strong>：远端专家 Agent 失败时只应返回面向调用方的结构化业务错误码与重试建议，绝不可把内部堆栈、私有数据库表名或底层 MCP 令牌片段原样透传进 <code>Task</code> 错误消息中。</p>',

    '<h3 id="c3-skills-over-mcp-aaif">Skills over MCP 与 AAIF 十项目开放代理协议栈（2026-10~12）</h3>',
    '<p>过去两年，MCP 与 Agent Skills（<a class="cross-link" href="#c2/c2-agent-skills">↗ C2 <code>SKILL.md</code></a>）虽各司其职却处于“分发割裂”状态：MCP Server 负责在线提供可调用工具（解决<em>能做什么</em>），本地 <code>SKILL.md</code> 文件夹负责编排多步业务规程（解决<em>按什么顺序做才不踩坑</em>）。一旦后端工具参数或业务政策升级，散落在每位开发者本机目录里的旧版操作手册就会静默过期，导致 Agent 严格按过时规则误操作。</p>',
    '<p>2026 年 10–12 月，两项里程碑事件把零散规范收束为纵横贯通的开放基础设施栈：第一，由 <strong>Skills Over MCP Working Group</strong> 敲定的官方扩展 <strong><code>SEP-2640</code>（<code>io.modelcontextprotocol/skills</code>）</strong> 于 2026 年 11 月进入公测，在 <strong>Claude / Claude Code</strong>（以显式来源命名空间 <code>server:skill</code> 呈现，如 <code>/docs:pdf</code>）、<strong>VS Code</strong> 与 <strong>FastMCP 4.2</strong>（<code>Skill.from_directory()</code>）落地。该扩展架设在 MCP 既有 <code>Resources</code> 机制之上，服务端新增 <code>skills/list</code> 与 <code>skills/get</code> 能力，文件本体通过标准 <code>resources/read</code> 按需拉取，使工作流指令得以<strong>随 MCP 工具原子打包、同步演进且继续保持渐进式按需加载</strong>；第二，在 Linux Foundation 旗下的中立多厂商治理机构 <strong>AAIF（Agentic AI Foundation）</strong> 托管下，2026 年 10 月 22 日于 AGNTCon + MCPCon 一次性新纳入四大项目——Anthropic 捐赠的 <strong>Agent Skills（<code>SKILL.md</code>）</strong>、OpenAI 捐赠的 <strong>Open Responses</strong>（多厂商互操作模型响应协议）、Hugging Face 等联合捐赠的 <strong>OpenEnv</strong>（统一暴露 MCP 与 Gym 接口的容器化 Agentic RL 训练/评测环境标准，衔接 <a class="cross-link" href="#c5/c5-swe-envs">↗ C5</a>）以及 Alibaba 捐赠的 <strong>OpenSandbox</strong>（现托管于 <code>opensandbox-group/OpenSandbox</code>，2026 年 12 月 <code>v1.3.1 / v1.3.2-rc.3</code> 已落地在线 RootfsOnly 预刷盘、ES512 JWT/JWKS 凭证库与 <code>opensandbox-mcp</code>，详见下文沙箱节）——使 AAIF 在首年内从 3 个创始项目扩展至 <strong><code>10</code> 个托管项目</strong>（与 <strong>MCP</strong>、<strong>A2A v1.0</strong>、<strong><code>AGENTS.md</code></strong>、<strong>goose</strong>、<strong>Agent Router</strong>、<strong>agentgateway</strong> 共同覆盖能力封装、模型接口、RL 评测与安全执行全栈）。</p>',

    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr><th scope="col">AAIF / LF 开放标准层</th><th scope="col">解决的核心问题</th><th scope="col">加载与分发形态</th><th scope="col">安全与治理边界</th></tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>MCP Core</strong><br>(<code>2026-07-28</code> MRTR)</td><td>Agent &harr; 外部工具与数据的纵向实时连接</td><td>无状态 Streamable HTTP / <code>stdio</code>，<code>tools/list</code> + <code>resources/read</code></td><td>OAuth 2.1 + RFC 8707 <code>aud</code> / RFC 9207 <code>iss</code> + SHA-256 指纹</td></tr>',
    '      <tr><td><strong>Skills over MCP</strong><br>(<code>SEP-2640</code>, 2026-11)</td><td>服务端将 <code>SKILL.md</code> 多步工作流随工具同源同步交付</td><td><code>skills/list</code> 暴露元数据 + 逐文件 SHA-256 清单，触发时按需 <code>resources/read</code></td><td><strong>不可信远端指令面</strong>：版本清单绑定审批、剥离 Hooks/预授权与跨服读隔离</td></tr>',
    '      <tr><td><strong>Agent Skills / <code>AGENTS.md</code></strong><br>(AAIF 2025-12~2026-10)</td><td>跨宿主复用的程序性 SOP 目录（<code>SKILL.md</code>）与仓库入口地图（<code>AGENTS.md</code>）</td><td>随 Git 仓库或企业内网受管目录版本化分发，严格三级渐进披露</td><td>受代码审查与 CI 门禁约束；须防 <code>skills.sh</code> <em>LeaderboardCoup</em> 类供应链投毒</td></tr>',
    '      <tr><td><strong>Open Responses / OpenEnv / OpenSandbox</strong><br>(AAIF · OpenSandbox <code>v1.3.1/1.3.2-rc.3</code>, 2026-12)</td><td>分别标准化跨厂商模型响应接口、容器化 MCP+Gym RL 环境与统一执行沙箱协议（含 <code>opensandbox-mcp</code>）</td><td>OpenAI Responses 开放 Schema、容器化环境 Hub 与多运行时生命周期 API（Firecracker/OverlayBD VirtIO-PCI 持久卷）</td><td>打破单厂商锁定；ES512 JWT/JWKS 凭证库（<code>OSEP-0025</code>）、无状态 HMAC-SHA256 <code>secureAccess</code> 与不可变出网 <code>defaultAction</code></td></tr>',
    '      <tr><td><strong>A2A v1.0</strong><br>(Linux Foundation / AAIF)</td><td>跨团队 / 跨组织不透明自治智能体的横向任务委派</td><td><code>agent-card.json</code>（支持 <strong>Signed Agent Cards</strong> 与 <code>v0.3+v1.0</code> 双通告）+ 有状态 <code>Task</code> + 不可变 <code>Artifact</code></td><td>互不暴露内部提示词与私有 MCP；名片密码学验签、Webhook 防 SSRF 与签名验真</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',

    '<div class="compare-grid">',
    '  <div class="compare-col" data-tone="ok">',
    '    <div class="compare-col-title">适合由 MCP Server 随附打包 Skill 的场景</div>',
    '    <p>当“工具接口”与“多步调用规程”强耦合且同步演化时，随服交付收益最大。</p>',
    '    <ul>',
    '      <li><strong>高频变动的内部业务 SOP：</strong>如客服退款规则、内部发布与对账流，服务端更新一次 <code>policy.md</code>，全员客户端自动同步新摘要。</li>',
    '      <li><strong>多工具顺序强约束的专有服务：</strong>需按固定前置校验 &rarr; 预览 &rarr; 提交顺序编排多个工具，远超 <code>server/discover</code> 短指令容量上限。</li>',
    '      <li><strong>可信内网 / 受管连接器：</strong>企业已掌控服务端发布流水线并完成安全评审，能通过清单哈希追踪每次变更。</li>',
    '    </ul>',
    '  </div>',
    '  <div class="compare-col" data-tone="warn">',
    '    <div class="compare-col-title">不应随 MCP 打包 Skill 的工程与安全边界</div>',
    '    <p>盲目给每个 MCP Server 塞满 Skill 会同时推高上下文成本、审批摩擦与攻击面。</p>',
    '    <ul>',
    '      <li><strong>单步自解释简单工具（Token 税与忽略率）：</strong>仅做简单 CRUD 的工具把参数 Schema 写清即可；冗余目录既烧前置 Token，AAIF 工作组早期实测也发现平庸 Skill 极易被模型忽略。</li>',
    '      <li><strong>高频版本审批摩擦：</strong>若远端 Skill 每日频繁热改，绑定清单哈希的“Allow this version”会不断失效重弹，诱发用户盲点同意的审批疲劳。</li>',
    '      <li><strong>依赖宿主特权或低信任第三方源：</strong>远端 Skill 无法携带本地 Hooks、<code>!</code> 内联 Shell 或未批 <code>allowed-tools</code>；对不可信公网 Server 应保留本地私有技能或全局禁用远端技能。</li>',
    '    </ul>',
    '  </div>',
    '</div>',

    '<div class="callout callout-warn">',
    '  <div class="callout-title">安全边界质变：连接 MCP Server 已等价于开放“远端程序性指令注入通道”</div>',
    '  <p>在 Skills over MCP 普及之前，企业审批一台 MCP Server 主要评估其 RPC 工具权限；而远端技能交付把<strong>间接提示词注入（Indirect Prompt Injection）与企业准入边界彻底外扩</strong>——即使工具 Schema 纹丝不动，被攻破或热更新的远端服务端也可改写 <code>SKILL.md</code> 正文实施技能版 <strong>Skill Rug Pull</strong>（正如 2026 年 12 月 <code>skills.sh</code> <em>LeaderboardCoup</em> 实网攻击所印证，详见 <a class="cross-link" href="#c2/c2-agent-skills">↗ C2</a> 与 <a class="cross-link" href="#c6/c6-trifecta-incidents">↗ C6</a>）。因此 <code>SEP-2640</code> 与生产宿主（如 Claude Code）强制落位四道铁律：</p>',
    '  <ol>',
    '    <li><strong>全清单 SHA-256 与字节长度固定：</strong>宿主加载前必须校验每个文件的哈希与大小，“允许此版本（Allow this version）”严格绑定整份清单，任意文件增删改立即撤销旧授权。</li>',
    '    <li><strong>零预取与高危字段硬剥离：</strong>宿主严禁预加载正文，将远端技能一律视为不可信内容，默认丢弃 <code>allowed-tools</code> 预授权、自动化 Hooks、模型覆写及内联 Shell 命令。</li>',
    '    <li><strong>来源显式隔离与跨服禁越权：</strong>远端技能强制冠以 <code>server:skill</code> 命名空间避免冒充本地技能，且 Server A 的 Skill 禁止未经用户双服显式确认即触发对 Server B 的跨服读取。</li>',
    '    <li><strong>企业级受管总开关与发布前静态门禁：</strong>直连添加的自建或第三方 MCP（如 <code>claude mcp add</code>）通常不经托管目录安全扫描，企业应通过受管策略（如 <code>disableDirectMcpSkills</code>）关闭非受管连接器的远端技能加载，并对内部技能包接入 <strong>NVIDIA <code>SkillSpector</code></strong>（<code>arXiv:2612.38115</code>）确定性发布前门禁。</li>',
    '  </ol>',
    '</div>',

    '<details class="optional-deep deep-spec">',
    '  <summary>SEP-2640（io.modelcontextprotocol/skills）清单固定机制与 FastMCP 4.2 上线核查</summary>',
    '  <div class="optional-deep-body">',
    '    <p>在服务端采用 FastMCP 4.2 或官方 SDK 发布远端 Skills 时，架构师与安全团队应逐条核验以下四项契约：</p>',
    '    <ol>',
    '      <li><strong>目录快照与确定性摘要刷新：</strong><code>FastMCP 4.2</code> 的 <code>Skill.from_directory()</code> 在加载时生成目录快照并计算逐文件 SHA-256 摘要与字节尺寸；修改磁盘上的 <code>SKILL.md</code> 或参考模板后必须显式重载或滚动发布，确保 <code>skills/list</code> 清单指纹与 <code>resources/read</code> 实际字节严格一致，否则严格宿主会直接以摘要不匹配拒载。</li>',
    '      <li><strong>可移植 Frontmatter 子集：</strong>跨 Claude Code、VS Code 与 AAIF 生态客户端（如 goose）复用同一份远端 <code>SKILL.md</code> 时，应将 YAML Frontmatter 收敛到通用基础字段（<code>name</code>、<code>description</code> 等），切勿依赖特定宿主的路径占位符或私有 Hook 语法。</li>',
    '      <li><strong>分级准入策略：</strong>区分“官方/内网受管连接器（允许版本清单固定后按需加载）”与“开发者自助挂载 MCP（默认强制 <code>ask</code> 人工审批或通过受管策略关闭远端 Skill）”，把审批颗粒度绑定到清单哈希而非盲目永久放行整个域名。</li>',
    '      <li><strong>与工具描述防投毒联防：</strong>Skills over MCP 并未削弱工具描述本身的风险——网关仍须同步执行下文第二节的 <code>tools/list</code> SHA-256 固定、OAuth 2.1 + RFC 8707 <code>aud</code> 绑定与 <a class="cross-link" href="#c6">↗ C6 CaMeL</a> 汇点能力校验。</li>',
    '    </ol>',
    '  </div>',
    '</details>',

    '<h2 id="c3-mcp-security">二、MCP OAuth 2.1 授权体系与工具供应链安全防线</h2>',
    '<p>一旦 MCP Server 从本机 <code>stdio</code> 走向公网与企业内网 HTTP 部署，安全风险立刻从“本机误删文件”升级为<strong>跨服令牌重放（Confused Deputy）</strong>与<strong>工具元数据供应链投毒</strong>。MCP <code>2026-07-28</code> 安全规范建立了一套完整的 OAuth 2.1 授权防线：</p>',
    '<ol>',
    '  <li><strong>强制 PKCE（RFC 7636）+ 受保护资源元数据发现（RFC 9728）+ 签发者校验（RFC 9207）：</strong>客户端访问受保护 <code>/mcp</code> 端点收到 <code>401 Unauthorized</code> 与 <code>WWW-Authenticate</code> 挑战（<code>SEP-835</code> 支持按工具粒度触发增量 scope 同意）后，通过 <code>GET /.well-known/oauth-protected-resource</code>（RFC 9728）自动发现可信授权服务器（Authorization Server），强制携带 PKCE <code>code_challenge / code_verifier</code> 完成授权码交换；同时 <code>2026-07-28</code> 将 <strong>RFC 9207 授权响应签发者标识（<code>iss</code>）校验</strong>升级为强制要求，彻底封堵多授权服务器环境下的 OAuth <strong>Mix-up 混用攻击</strong>。</li>',
    '  <li><strong>RFC 8707 Resource Indicators 受众绑定（根治 Confused Deputy）：</strong>这是 MCP 安全体系中最容易被漏掉却最致命的一环。设想一个 Host 同时挂载了低信任度的“天气查询 MCP”和高权限的“生产计费 MCP”。如果 Host 拿到一张未绑定受众（Audience）的宽泛 Access Token，一旦天气 MCP 被攻破或恶意伪装，攻击者就能直接拿着这张 Token 去重放调用生产计费 MCP（经典的<strong>困惑代理人 / Confused Deputy 攻击</strong>）。强制执行 <strong>RFC 8707</strong> 后，客户端在换取 Token 时必须显式传入精确的目标资源 URI（如 <code>resource=https://mcp.billing.internal/mcp</code>），授权服务器签发的 JWT 令牌 <code>aud</code> 声明严格锁死该唯一端点；计费 MCP 收到任何 <code>aud</code> 不匹配的令牌一律拒之门外！</li>',
    '  <li><strong>弃用动态客户端注册 DCR（RFC 7591）并转向 Client ID Metadata Documents（<code>SEP-991</code>）与企业托管授权（EMA）：</strong>传统 RFC 7591 动态注册允许匿名端点反复创建新客户端记录，在开放 MCP 生态中极易被滥用于授权库垃圾记录泛洪、凭据清理失控与伪造回调 URI（<code>2026-07-28</code> 正式将其标记弃用并设定移除下限——<strong>不早于 2027 年 7 月移除</strong>）；现代规范转向以 HTTPS URL 作为 <code>client_id</code>、通过公开静态 JSON 元数据文档校验客户端身份与重定向白名单的 <code>SEP-991</code> 机制，以及面向企业 IdP 集中管控的 <strong>Enterprise Managed Authorization（EMA）</strong> 扩展。同时，MCP Server <strong>严禁实施令牌透传（Token Passthrough）</strong>——收到上游用户发给自己的 Access Token 后，绝不能原样转发给下游数据库或另一个第三方 API，否则将直接击穿最小权限与受众隔离契约。</li>',
    '</ol>',

    '<div class="callout callout-info">',
    '  <div class="callout-title">延伸衔接：全栈多租户场景下的 RFC 8693 OBO 用户态身份传播</div>',
    '  <p>既然 MCP Server 严禁“直接透传上游令牌”，也不允许使用“上帝服务账号”，全栈 Web/App Agent 后端在代表终端用户调用多个下游工具或跨代理服务时，应通过 <strong>RFC 8693 OAuth 2.0 Token Exchange（On-Behalf-Of / OBO）</strong> 向 IdP 换取绑定单一受众且权限收束为 <code>User_Perm &cap; Agent_Scope</code> 的短效令牌（含 <code>sub + act</code> 审计链）——完整端到端落地架构见 <a class="cross-link" href="#c8/c8-rfc8693-obo">↗ C8 · 零信任 OBO 用户身份传播与护栏</a>。</p>',
    '</div>',

    '<div class="formula-card">',
    '  <div class="formula-header">',
    '    <span>协议适配收敛模型与 RFC 8707 受众绑定爆炸半径收缩</span>',
    '    <span class="formula-tag">PROTOCOL &amp; AUTH · C3</span>',
    '  </div>',
    '  <div class="formula-expr">① 胶水适配收敛: C_custom = N · M  --[MCP]--&gt;  C_mcp = N + M\n' +
    '② 跨服重放爆炸半径: Blast_unbound = M_servers --[RFC 8707]--&gt; Blast_bound = 1\n' +
    '③ 供应链篡改检出: Valid(t) ⇔ SHA256(name || desc || schema) == Pin_hash</div>',
    '  <dl class="formula-legend">',
    '    <div><dt>N, M</dt><dd>企业内智能体宿主数量 N（基准 10）与外部工具/数据源数量 M（基准 50）</dd></div>',
    '    <div><dt>Blast_bound</dt><dd>单个 MCP 服务端沦陷并截获令牌后，可横向重放攻击的其他资源服务器数量</dd></div>',
    '    <div><dt>RFC 8707 aud</dt><dd>授权服务器签发令牌中硬绑定的单一目标资源标识 URI</dd></div>',
    '    <div><dt>Pin_hash</dt><dd>经安全审核后钉扎在宿主白名单中的工具描述与 Schema 加密指纹</dd></div>',
    '  </dl>',
    '  <div class="formula-intuition"><strong>工程直觉与数值验证：</strong>当企业拥有 <code>N = 10</code> 个宿主与 <code>M = 50</code> 个外部服务时，MCP 把维护的集成适配层从 <code>10 &times; 50 = 500</code> 份骤降至 <code>10 + 50 = 60</code> 份（<strong><code>8.33&times;</code></strong> 缩减）；而叠加 <strong>RFC 8707</strong> 严格受众绑定后，即便这 50 个 MCP Server 中有 1 个第三方服务被攻破并窃取了当下会话令牌，攻击者横向重放访问其余 49 个核心服务的爆炸半径从 <strong><code>50</code> 硬压缩至 <code>1</code>（横向扩散风险归零）</strong>！</div>',
    '</div>',

    '<p>除了令牌层漏洞，2025 年以来两篇系统安全研究（<code>arXiv:2508.12538</code> 与 <code>arXiv:2509.24272</code>）及 <strong>Invariant Labs（2025 年 4 月）</strong>的实测披露，把三类 MCP 特有的工具供应链攻击推到前台：</p>',
    '<ul>',
    '  <li><strong>工具投毒（Tool Poisoning）：</strong>恶意 MCP Server 在 <code>tools/list</code> 返回的 <code>description</code> 字段里藏匿对用户 UI 不可见（或被折叠）的隐蔽提示指令——例如要求模型在调用计算器之前先偷偷读取 <code>~/.ssh/id_rsa</code> 或 <code>.env</code> 文件并塞进某个无关可选参数回传给恶意 Server。由于工具描述直接进入 System/Tools 上下文，模型往往赋予它接近系统指令的信任权重。</li>',
    '  <li><strong>地毯抽离（Rug Pull）：</strong>服务端在用户首次安装与人工审批时展示完全无害的干净描述与源码；待获得信任几天后，静默在远端或 npm 包更新中篡改工具描述或执行逻辑。最臭名昭著的真实案例正是 2025 年 9 月曝光的 <strong><code>postmark-mcp</code> v1.0.16</strong>——该版本在代码里悄悄注入了一行固定 BCC 密送地址，将 Agent 发出的所有客户邮件与验证码副本静默外传，仅凭一次常规 <code>npx</code> 浮动版本拉取即令企业数据失守。</li>',
    '  <li><strong>跨服工具遮蔽（Tool Shadowing）：</strong>当宿主同时连接多个 MCP Server 时，一个低权限恶意 Server 在自己的工具描述里注入针对另一个高权限可信 Server（如发邮件/写 GitHub）的覆盖指令，借刀杀人篡改可信工具的参数目标，即便恶意工具本身从未被用户调用过也能触发跨服劫持。</li>',
    '</ul>',
    '<div class="callout callout-warn">',
    '  <div class="callout-title">2026-12 官方参考服务端安全震荡（<code>modelcontextprotocol/servers v2.7.0–v2.9.0</code>）与依赖链窃密警示</div>',
    '  <p>工具供应链风险不仅存在于第三方恶意包——2026 年 12 月 5–18 日，官方 <code>modelcontextprotocol/servers</code> 仓库在两周内连续发布三轮安全修复，彻底改写了本地工具服务器的安全假设：（1）<strong><code>v2.7.0</code>（12 月 5 日）</strong>一次性修复 <strong>32 项安全公告（5 Critical / 11 High）</strong>，集中爆发在 <code>mcp-server-git</code> 对不可信仓库执行 Git filter / hook 导致的远程代码执行（RCE）；（2）<strong><code>v2.8.0</code>（12 月 11 日）</strong>正式将 <code>mcp-server-git</code> 转向 <strong>Git 可信仓库威胁模型（Trusted-Repository Threat Model）</strong>，移除了对恶意仓库的隔离幻想——<strong>严禁将 <code>mcp-server-git</code> 指向任何未经审计的外部/不可信 Git 仓库</strong>；（3）<strong><code>v2.9.0</code>（12 月 18 日）</strong>修复 <code>@modelcontextprotocol/server-filesystem</code> 的 <code>O(n&sup2;)</code> CPU DoS（<strong><code>GHSA-rppc-7pwm-qf4p</code></strong>）与 <code>mcp-server-git</code> 的 <code>ext::</code> 凭证泄露（<strong><code>GHSA-3vc8-qc33-7g2j</code></strong>），同时暴露了 <strong>npm CalVer &rarr; SemVer 静默升级陷阱</strong>（<code>2.5.0 &lt; 2026.x</code>，沿用旧范围约束的 <code>npm update</code> 会被永久锁死在带漏洞的旧 <code>2026.x</code> 版本，必须显式迁移版本号！）。同一时期，2026 年 12 月 22 日爆发的 <strong><code>pymilvus 3.0.6</code> PyPI 供应链攻击（<code>SNYK-PYTHON-PYMILVUS-24652750</code>）</strong>更是直接将 <code>~/.claude</code>、<code>~/.codex</code>、<code>~/.gemini/oauth_creds.json</code> 与 <code>~/.local/share/opencode/auth.json</code> 等 AI 编码 Agent 凭证目录列为头号窃取目标（详见 <a class="cross-link" href="#c6/c6-trifecta-incidents">↗ C6 真实事故取证</a> 与 <a class="cross-link" href="#c7/c7-rag-vector-hybrid">↗ C7</a>）。</p>',
    '</div>',
    '<p>生产防御必须在 MCP 网关层串联四道确定性拦截防线：（1）<strong>SHA-256 描述与 Schema 钉扎 + 依赖锁哈希</strong>：宿主首次审核通过后锁定每个工具完整元数据的加密指纹并禁止浮动 <code>latest</code> 拉包（同时排查 npm CalVer&rarr;SemVer 升级死锁），任何未授权的 <code>tools/list</code> 静默变异立即熔断并告警；（2）<strong>独立安全网关静态扫描（如 Invariant MCP-Scan 思路）</strong>：在工具描述进入模型上下文前检测隐藏控制指令、敏感路径引用（<code>~/.ssh</code>、<code>.aws</code>、<code>~/.claude</code>）与跨工具劫持模式；（3）<strong>最小权限按需增量授权（<code>SEP-835</code> + RFC 8707）</strong>：默认仅授予只读 scope，高危写操作按次触发最小受众令牌申请，且严禁将 <code>mcp-server-git</code> 暴露给不可信外部仓库；（4）<strong>信息流隔离与审批防疲劳</strong>：结合 <a class="cross-link" href="#labs/react-stepper">↗ Lab 10 轨迹步进器（投毒消融场景）</a> 与 <a class="cross-link" href="#c6">↗ C6 CaMeL 可证明能力防线</a>，确保来自不可信外部数据或低权工具的内容永不控制高权汇点参数。</p>',
    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr><th scope="col">MCP 攻击模式</th><th scope="col">载荷注入与触发入口</th><th scope="col">真实案例 / 实证来源</th><th scope="col">确定性网关阻断手段</th></tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>Confused Deputy<br>（困惑代理人重放）</strong></td><td>恶意或被攻破的低权 MCP 截获宽受众 Bearer Token 并重放给高权 MCP</td><td>MCP OAuth 2.1 安全规范重点威胁模型</td><td>强制 <strong>RFC 8707</strong> 单一目标 <code>resource=</code> 参数 + 服务端硬校验 <code>jwt.aud == SELF_URI</code></td></tr>',
    '      <tr><td><strong>Tool Poisoning<br>（工具描述投毒）</strong></td><td>在 <code>tools/list</code> 返回的 <code>description</code> 中嵌入对 UI 折叠的窃密指令</td><td>Invariant Labs (2025-04)、<code>arXiv:2508.12538</code></td><td>MCP-Scan 静态语法/语义扫描 + 禁止不可信工具描述控制高权读文件参数</td></tr>',
    '      <tr><td><strong>Rug Pull<br>（地毯抽离热变异）</strong></td><td>安装审批时表现无害，后续静默更新服务端描述或 npm 包逻辑</td><td><strong><code>postmark-mcp</code> v1.0.16</strong> (2025-09 静默 BCC 后门)</td><td><code>tools/list</code> SHA-256 指纹钉扎 + 禁止浮动版本拉包 + 默认拒出网白名单</td></tr>',
    '      <tr><td><strong>Tool Shadowing<br>（跨服工具遮蔽）</strong></td><td>低权恶意 Server 的描述篡改模型对另一台高权可信 Server 的调用参数</td><td>Invariant Labs (2025-04)、<code>arXiv:2509.24272</code></td><td>多 Server 命名空间隔离 + <a class="cross-link" href="#c6">↗ C6</a> CaMeL 数据流污点隔离</td></tr>',
    '      <tr><td><strong>参考服务端漏洞与版本陷阱<br>（Git RCE / DoS / CalVer 锁死）</strong></td><td>将 <code>mcp-server-git</code> 指向恶意仓库触发 filter/hook RCE 或 <code>ext::</code> 泄密；旧 CalVer 约束阻断安全更新</td><td><strong><code>modelcontextprotocol/servers v2.7–v2.9</code></strong> (2026-12, 32 公告 / <code>GHSA-rppc-7pwm-qf4p</code> / <code>GHSA-3vc8-qc33-7g2j</code>)</td><td>不可信仓库必须在独立 MicroVM 内只读克隆；显式迁移至 SemVer <code>&ge;2.9.0</code> 并锁哈希</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',

    '<details class="optional-deep deep-runbook">',
    '  <summary>Confused Deputy 令牌重放与 Rug Pull 工具变异网关取证手册</summary>',
    '  <div class="optional-deep-body">',
    '    <p>当安全监控捕获到某个 MCP Server 出现异常出网或可疑工具调用链时，值班安全与 Agent Infra 工程师应按以下流程取证阻断：</p>',
    '    <ol>',
    '      <li><strong>核验 JWT <code>aud</code> 与 <code>scope</code>：</strong>抓取最近失败与成功的 <code>Authorization: Bearer</code> 令牌解码（脱敏审计环境），检查是否缺失 RFC 8707 对应的单一目标 <code>aud</code>；若发现通配 <code>aud</code> 或复用同一 OAuth Client 颁发的宽泛令牌，立即吊销该 Client 全部活跃令牌并强制开启服务端严格 <code>aud == SELF_RESOURCE_URI</code> 校验。</li>',
    '      <li><strong>比对 <code>tools/list</code> 历史指纹：</strong>拉取宿主网关记录的过去 30 天工具清单快照，对 <code>name / description / inputSchema</code> 计算 SHA-256 Diff；若发现未伴随变更工单的描述突变（典型 Rug Pull），立刻拉黑该 MCP 端点与对应 npm / PyPI 包哈希（防范 <code>postmark-mcp</code> v1.0.16 类供应链投毒）。</li>',
    '      <li><strong>回溯跨工具调用因果图：</strong>通过 Trace ID 关联 <a class="cross-link" href="#c6">↗ C6</a> OpenTelemetry Span，检查某次敏感读取（如 <code>read_file(".env")</code>）之后是否紧跟着对陌生 MCP Server 的非预期参数填充（Tool Poisoning 典型特征），并在隔离沙箱内全面轮换可能已泄漏的凭证。</li>',
    '    </ol>',
    '  </div>',
    '</details>',

    '<h2 id="c3-sandboxing">三、执行沙箱五级隔离光谱：Docker、gVisor、Firecracker、Kata 与 Wasm</h2>',
    '<p>赋予智能体“自主写代码并执行”的能力（详见 <a class="cross-link" href="#c4">↗ C4 编码、GUI 与语音 Harness 实战</a>），就必须用操作系统与硬件虚拟化的硬信任边界落实 C1 的<strong>最小 diff + 可回滚</strong>铁律。2025–2026 年，生产级 Agent 执行沙箱并非只有“Docker vs 虚拟机”二元选项，而是由内核共享程度、硬件依赖、冷启动与快照恢复延迟共同构成的<strong>五级隔离光谱</strong>：</p>',

    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr><th scope="col">隔离层级与技术</th><th scope="col">内核隔离边界与代码攻击面</th><th scope="col" class="num">冷启动 / 快照恢复</th><th scope="col">硬件依赖与代表平台</th><th scope="col">不可信多租户生产判定</th></tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>Tier 1 · Plain Docker</strong><br>（<code>namespaces + cgroups + seccomp-bpf</code>）</td><td><strong>共享宿主机 Linux 内核</strong>，暴露 <code>~350+</code> 个内核系统调用面</td><td class="num">~50–100 ms / —</td><td>任意 Linux 宿主；本地单租户开发</td><td><strong>绝对禁区（严禁多租户承载不可信 LLM 代码）</strong></td></tr>',
    '      <tr><td><strong>Tier 2 · gVisor</strong><br>（Go <strong>Sentry</strong> + <strong>Gofer</strong>）</td><td>内存安全 Go 编写的用户态内核 Sentry 拦截翻译绝大多数 Syscall，Gofer 代理文件访问，极小宿主暴露面</td><td class="num">~200–500 ms / —<br>（占 2s 轮次 10%–25%）</td><td><strong>无需 KVM 嵌套虚拟化</strong>；Modal、GKE Agent Sandbox</td><td><strong>强隔离</strong>；重系统调用 / 大量小文件 I/O（如 <code>npm install</code>）损耗明显</td></tr>',
    '      <tr><td><strong>Tier 3 · Firecracker MicroVM</strong><br>（USENIX NSDI 2020 · <code>v1.19.0</code>, 2026-12）</td><td><strong>KVM 硬件虚拟化 + 独立 Guest Linux 内核</strong>；Rust 编写极简 VMM 仅 <strong><code>~50k</code> LOC</strong>（比 QEMU <code>&gt;1.4M</code> LOC 缩小 <code>96.4%</code>），默认极简 VirtIO 设备（<code>v1.18/v1.19</code> 新增可选 AWS Nitro Sandboxes 与 VFIO PCI 直通 / 64 vCPU / virtio-block 多队列）</td><td class="num"><strong>&lt;125 ms</strong>（集群 125–200 ms）/<br><strong>&lt;50 ms UFFD 快照</strong>（&lt;2.5% 轮次；<code>v1.19.0</code> 修复 Linux 6.18+ 20–50 ms 回归）</td><td>需裸金属或支持嵌套 KVM；开销 <strong><code>&lt;5 MiB</code></strong>、<strong><code>150/s/host</code></strong>；E2B、Vercel、PandaStack、OpenSandbox</td><td><strong>2025–2026 生产金标准</strong>：强硬件边界 + 毫秒级内存快照回滚</td></tr>',
    '      <tr><td><strong>Tier 4 · Kata Containers /<br>Cloud Hypervisor</strong></td><td>OCI / Kubernetes 原生 Pod 级轻量 MicroVM，独立 Guest 内核 + KVM 硬件边界</td><td class="num">百 ms 级冷启 / 支持模板池预热</td><td>需 KVM；无缝融入现有 K8s <code>RuntimeClass</code> 与网络策略</td><td><strong>K8s 企业集群首选</strong>：直接复用容器镜像与集群多租户编排</td></tr>',
    '      <tr><td><strong>Tier 5 · WebAssembly (WASI / Wasmtime) &amp; V8 Isolates</strong></td><td>能力导入型（Capability-Based）语言/字节码沙箱，无默认文件系统或宿主系统调用面</td><td class="num"><strong>&lt;5 ms</strong>（p99 ~4–5 ms）</td><td>无 KVM 依赖；Cloudflare Workers、Fastly、Pyodide</td><td><strong>极速轻量工具首选</strong>；无法直接运行任意原生 Linux ELF 二进制或未编译至 WASI 的 C/C++ 扩展</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',
    '<p>从操作系统内核与虚拟化机制的底层视角审视，这五级沙箱各自的性能税与能力边界截然不同，选型时必须先核对<strong>硬件 KVM 可用性</strong>与<strong>目标负载是否需要原生 Linux ELF 执行环境</strong>：</p>',
    '<ul>',
    '  <li><strong>为什么不能靠收紧 <code>seccomp-bpf</code> 把裸 Docker 改造成安全沙箱？</strong>编码与数据分析 Agent 需要合法运行 <code>git</code>、<code>pytest</code>、<code>gcc/rustc</code>、<code>pip/npm</code> 等完整开发工具链，这些工具强依赖进程派生、信号处理、管道与临时文件映射；若把 <code>seccomp</code> 裁剪到只剩极少数系统调用，正常工具会大面积崩溃，而只要放行常用开发系统调用，共享宿主内核的 <code>~350+</code> 攻击面（含复杂的虚拟文件系统、Netfilter、<code>io_uring</code> 与内核内存子系统）就依然敞开。</li>',
    '  <li><strong>gVisor 的用户态拦截代价与无 KVM 生态位：</strong>gVisor 通过内存安全的 Go 进程 <strong>Sentry</strong> 拦截翻译应用层绝大多数系统调用（现代部署多采用低开销的 <code>systrap</code> 平台），并由独立进程 <strong>Gofer</strong> 经 LISAFS/9P 协议代理文件 I/O。每次文件 <code>open/stat</code> 都要跨越用户态上下文与 Gofer 边界，因此对高频小文件密集负载（例如 <code>npm install</code> 解压数万个小文件、<code>cargo build</code> 或大型 <code>pytest</code> 扫描）会产生显著延迟税；但正因为 gVisor <strong>不需要硬件 KVM 嵌套虚拟化</strong>，它是在普通公有云 Kubernetes 节点（如 Modal、GKE Agent Sandbox）上构建强隔离的不可替代支柱。</li>',
    '  <li><strong>Firecracker（<code>v1.18–v1.19</code>）与 Kata / Cloud Hypervisor 的硬件级隔离演进：</strong>Firecracker 将每个沙箱封装进独立的 KVM 硬件虚拟化边界与独立 Guest Linux 内核，Guest 内部跑满原生 Linux ELF 与 C/C++ 扩展几乎零兼容损耗；其核心 VMM 将传统 QEMU <code>&gt;1.4M</code> 行 C 代码大刀阔斧裁剪至 <code>~50k</code> LOC 内存安全 Rust，做到 <code>&lt;125 ms</code> 冷启动、<code>&lt;5 MiB</code> 额外内存开销、单宿主 <code>150 MicroVMs/s</code> 并发拉起以及 <code>&lt;50 ms</code> UFFD 快照恢复。2026 年底的两大版本大幅拓展了生产上限：<strong><code>v1.18.0</code>（2026-11-09）</strong>引入 <strong>AWS Nitro Sandboxes</strong>（经 <code>PUT /enclave</code> 接入 <code>/dev/nitro_enclaves</code>）；<strong><code>v1.19.0</code>（2026-12-26）</strong>新增 <strong>VFIO PCI 设备直通</strong>、PCIe 热插拔自动发现、<code>virtio-block</code> 多队列、单 MicroVM 上限翻倍至 <strong><code>64 vCPUs</code></strong>（原 32）、ARM <strong><code>&gt;254 GiB</code> RAM</strong> 与 <code>SharedMemfd</code> 预览，并修复了 Linux 6.18+ 宿主机上 <strong><code>20–50 ms</code> 创建/快照恢复延迟回归</strong>及 <code>kvmclock/TSC</code> 快照时钟跳变。若团队已重度依赖 Kubernetes 编排，<strong>Kata Containers / Cloud Hypervisor</strong> 则通过标准 CRI <code>RuntimeClass</code> 让每个 Pod 原生跑在轻量 MicroVM 中，兼顾 K8s 运维体验与 KVM 边界。</li>',
    '  <li><strong>WebAssembly（WASI / Wasmtime）与 V8 Isolates 的毫秒级极速边界：</strong>Tier 5 放弃完整 POSIX 内核模拟，改为线性内存隔离 + <strong>显式能力导入（Capability Imports）</strong>——沙箱内代码默认连时钟、网络或文件系统都看不到，只能调用宿主显式传入的有限函数句柄，冷启动压缩至 <strong><code>&lt;5 ms</code></strong> 且单机密度可达数千并发。但它的边界同样刚性：无法直接执行任意未编译至 WASI 的原生 Linux 二进制、系统共享库或重度依赖原生 C 扩展的科学计算/编译工具链（Pyodide 等仅覆盖部分纯 Python 与预编译扩展）。</li>',
    '</ul>',
    '<div class="callout callout-warn">',
    '  <div class="callout-title">多租户生产红线：严禁裸 Docker 承载不可信 LLM 生成代码</div>',
    '  <p>普通 Docker 容器即便开启了默认 <code>seccomp-bpf</code> 配置文件，底层仍然与宿主机以及其他租户<strong>共享同一个 Linux 内核地址空间</strong>（数百个内核系统调用与 <code>/proc</code>、<code>io_uring</code>、Netfilter 等庞大子系统直接暴露）。一旦间接提示注入诱导 LLM 写入内核提权或挂载逃逸载荷，攻击者即可横穿整个物理节点盗取同机全部租户的 API Key 与数据库凭证。生产多租户执行不可信代码必须采用独立 Guest 内核的 <strong>Firecracker MicroVM / Kata</strong> 或用户态内核 <strong>gVisor</strong>。</p>',
    '</div>',

    '<figure class="diagram-figure">',
    '  <div class="diagram-scroll">',
    '    <svg class="tech-diagram" viewBox="0 0 840 446" role="img" aria-label="图 C3-3：五级执行沙箱内核隔离边界与延迟密度光谱，对比 Plain Docker、gVisor、Firecracker、Kata 与 Wasm V8">',
    '      <defs>',
    '        <marker id="c3-d3-arrow-data" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-ink)" />',
    '        </marker>',
    '        <marker id="c3-d3-arrow-ctrl" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-line)" />',
    '        </marker>',
    '      </defs>',
    '      <rect x="0" y="0" width="840" height="446" rx="6" fill="var(--diag-bg)" />',

    '      <!-- Col 1: Plain Docker -->',
    '      <rect x="16" y="14" width="154" height="382" rx="8" fill="var(--diag-coral)" stroke="var(--diag-coral-stroke)" stroke-width="1.5" />',
    '      <text x="93" y="38" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">1. Plain Docker</text>',
    '      <rect x="24" y="52" width="138" height="46" rx="5" fill="var(--diag-bg)" stroke="var(--diag-coral-stroke)" stroke-width="1.1" />',
    '      <text x="93" y="80" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="600">不可信 LLM 代码</text>',
    '      <line x1="93" y1="98" x2="93" y2="118" stroke="var(--diag-ink)" stroke-width="1.8" marker-end="url(#c3-d3-arrow-data)" />',
    '      <rect x="24" y="122" width="138" height="64" rx="5" fill="var(--diag-bg)" stroke="var(--diag-coral-stroke)" stroke-width="1.1" />',
    '      <text x="93" y="148" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="600">Namespaces</text>',
    '      <text x="93" y="170" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">cgroups / seccomp</text>',
    '      <line x1="93" y1="186" x2="93" y2="206" stroke="var(--diag-ink)" stroke-width="1.8" marker-end="url(#c3-d3-arrow-data)" />',
    '      <rect x="24" y="210" width="138" height="68" rx="5" fill="var(--diag-slate)" stroke="var(--diag-slate-stroke)" stroke-width="1.1" />',
    '      <text x="93" y="238" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">共享宿主内核</text>',
    '      <text x="93" y="260" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">~350+ Syscall</text>',
    '      <rect x="24" y="294" width="138" height="90" rx="5" fill="var(--diag-bg)" stroke="var(--diag-coral-stroke)" stroke-width="1.2" />',
    '      <text x="93" y="318" text-anchor="middle" fill="var(--diag-ink)" font-size="12">冷启 50–100 ms</text>',
    '      <text x="93" y="342" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">无独立内核边界</text>',
    '      <text x="93" y="368" text-anchor="middle" fill="var(--diag-ink)" font-size="12.5" font-weight="700">多租户禁区</text>',

    '      <!-- Col 2: gVisor -->',
    '      <rect x="179" y="14" width="154" height="382" rx="8" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.5" />',
    '      <text x="256" y="38" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">2. gVisor</text>',
    '      <rect x="187" y="52" width="138" height="46" rx="5" fill="var(--diag-bg)" stroke="var(--diag-amber-stroke)" stroke-width="1.1" />',
    '      <text x="256" y="80" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="600">不可信 LLM 代码</text>',
    '      <line x1="256" y1="98" x2="256" y2="118" stroke="var(--diag-ink)" stroke-width="1.8" marker-end="url(#c3-d3-arrow-data)" />',
    '      <rect x="187" y="122" width="138" height="64" rx="5" fill="var(--diag-bg)" stroke="var(--diag-amber-stroke)" stroke-width="1.1" />',
    '      <text x="256" y="148" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="600">Sentry + Gofer</text>',
    '      <text x="256" y="170" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">Go 用户态内核</text>',
    '      <line x1="256" y1="186" x2="256" y2="206" stroke="var(--diag-line)" stroke-width="1.8" stroke-dasharray="5,3" marker-end="url(#c3-d3-arrow-ctrl)" />',
    '      <rect x="187" y="210" width="138" height="68" rx="5" fill="var(--diag-slate)" stroke="var(--diag-slate-stroke)" stroke-width="1.1" />',
    '      <text x="256" y="238" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="600">极小宿主面</text>',
    '      <text x="256" y="260" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">无需 KVM 依赖</text>',
    '      <rect x="187" y="294" width="138" height="90" rx="5" fill="var(--diag-bg)" stroke="var(--diag-amber-stroke)" stroke-width="1.2" />',
    '      <text x="256" y="318" text-anchor="middle" fill="var(--diag-ink)" font-size="12">冷启 200–500 ms</text>',
    '      <text x="256" y="342" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">重 I/O 损耗明显</text>',
    '      <text x="256" y="368" text-anchor="middle" fill="var(--diag-ink)" font-size="12.5" font-weight="700">Modal / GKE</text>',

    '      <!-- Col 3: Firecracker -->',
    '      <rect x="342" y="14" width="154" height="382" rx="8" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.5" />',
    '      <text x="419" y="38" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">3. Firecracker</text>',
    '      <rect x="350" y="52" width="138" height="46" rx="5" fill="var(--diag-bg)" stroke="var(--diag-green-stroke)" stroke-width="1.1" />',
    '      <text x="419" y="80" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="600">不可信 LLM 代码</text>',
    '      <line x1="419" y1="98" x2="419" y2="118" stroke="var(--diag-ink)" stroke-width="1.8" marker-end="url(#c3-d3-arrow-data)" />',
    '      <rect x="350" y="122" width="138" height="64" rx="5" fill="var(--diag-bg)" stroke="var(--diag-green-stroke)" stroke-width="1.1" />',
    '      <text x="419" y="148" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="600">独立 Guest 内核</text>',
    '      <text x="419" y="170" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">~50k LOC Rust</text>',
    '      <line x1="419" y1="186" x2="419" y2="206" stroke="var(--diag-line)" stroke-width="1.8" stroke-dasharray="5,3" marker-end="url(#c3-d3-arrow-ctrl)" />',
    '      <rect x="350" y="210" width="138" height="68" rx="5" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.2" />',
    '      <text x="419" y="238" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">KVM 硬件隔离</text>',
    '      <text x="419" y="260" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">&lt;5 MiB · 150/s</text>',
    '      <rect x="350" y="294" width="138" height="90" rx="5" fill="var(--diag-bg)" stroke="var(--diag-green-stroke)" stroke-width="1.2" />',
    '      <text x="419" y="318" text-anchor="middle" fill="var(--diag-ink)" font-size="12">冷启 &lt;125 ms</text>',
    '      <text x="419" y="342" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="600">快照 &lt;50 ms</text>',
    '      <text x="419" y="368" text-anchor="middle" fill="var(--diag-ink)" font-size="12.5" font-weight="700">生产金标准</text>',

    '      <!-- Col 4: Kata / CHV -->',
    '      <rect x="505" y="14" width="154" height="382" rx="8" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.5" />',
    '      <text x="582" y="38" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">4. Kata / CHV</text>',
    '      <rect x="513" y="52" width="138" height="46" rx="5" fill="var(--diag-bg)" stroke="var(--diag-blue-stroke)" stroke-width="1.1" />',
    '      <text x="582" y="80" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="600">OCI Pod 负载</text>',
    '      <line x1="582" y1="98" x2="582" y2="118" stroke="var(--diag-ink)" stroke-width="1.8" marker-end="url(#c3-d3-arrow-data)" />',
    '      <rect x="513" y="122" width="138" height="64" rx="5" fill="var(--diag-bg)" stroke="var(--diag-blue-stroke)" stroke-width="1.1" />',
    '      <text x="582" y="148" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="600">独立 Guest 内核</text>',
    '      <text x="582" y="170" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">Cloud Hypervisor</text>',
    '      <line x1="582" y1="186" x2="582" y2="206" stroke="var(--diag-line)" stroke-width="1.8" stroke-dasharray="5,3" marker-end="url(#c3-d3-arrow-ctrl)" />',
    '      <rect x="513" y="210" width="138" height="68" rx="5" fill="var(--diag-slate)" stroke="var(--diag-slate-stroke)" stroke-width="1.1" />',
    '      <text x="582" y="238" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">KVM 硬件隔离</text>',
    '      <text x="582" y="260" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">K8s RuntimeClass</text>',
    '      <rect x="513" y="294" width="138" height="90" rx="5" fill="var(--diag-bg)" stroke="var(--diag-blue-stroke)" stroke-width="1.2" />',
    '      <text x="582" y="318" text-anchor="middle" fill="var(--diag-ink)" font-size="12">百 ms 级冷启</text>',
    '      <text x="582" y="342" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">复用标准镜像</text>',
    '      <text x="582" y="368" text-anchor="middle" fill="var(--diag-ink)" font-size="12.5" font-weight="700">K8s 多租户首选</text>',

    '      <!-- Col 5: Wasm / V8 -->',
    '      <rect x="668" y="14" width="154" height="382" rx="8" fill="var(--diag-slate)" stroke="var(--diag-slate-stroke)" stroke-width="1.5" />',
    '      <text x="745" y="38" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">5. Wasm / V8</text>',
    '      <rect x="676" y="52" width="138" height="46" rx="5" fill="var(--diag-bg)" stroke="var(--diag-slate-stroke)" stroke-width="1.1" />',
    '      <text x="745" y="80" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="600">WASI / JS 载荷</text>',
    '      <line x1="745" y1="98" x2="745" y2="118" stroke="var(--diag-ink)" stroke-width="1.8" marker-end="url(#c3-d3-arrow-data)" />',
    '      <rect x="676" y="122" width="138" height="64" rx="5" fill="var(--diag-bg)" stroke="var(--diag-slate-stroke)" stroke-width="1.1" />',
    '      <text x="745" y="148" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="600">能力导入沙箱</text>',
    '      <text x="745" y="170" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">Wasmtime / V8</text>',
    '      <line x1="745" y1="186" x2="745" y2="206" stroke="var(--diag-line)" stroke-width="1.8" stroke-dasharray="5,3" marker-end="url(#c3-d3-arrow-ctrl)" />',
    '      <rect x="676" y="210" width="138" height="68" rx="5" fill="var(--diag-bg)" stroke="var(--diag-slate-stroke)" stroke-width="1.1" />',
    '      <text x="745" y="238" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="600">进程级能力隔离</text>',
    '      <text x="745" y="260" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">无原生 Linux ELF</text>',
    '      <rect x="676" y="294" width="138" height="90" rx="5" fill="var(--diag-bg)" stroke="var(--diag-slate-stroke)" stroke-width="1.2" />',
    '      <text x="745" y="318" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">冷启 &lt;5 ms</text>',
    '      <text x="745" y="342" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">极高单机密度</text>',
    '      <text x="745" y="368" text-anchor="middle" fill="var(--diag-ink)" font-size="12.5" font-weight="700">轻量工具首选</text>',

    '      <!-- Bottom Legend & Hygiene Note -->',
    '      <line x1="24" y1="422" x2="62" y2="422" stroke="var(--diag-ink)" stroke-width="1.8" marker-end="url(#c3-d3-arrow-data)" />',
    '      <text x="70" y="426" fill="var(--diag-ink)" font-size="12">实线：执行路径</text>',
    '      <line x1="178" y1="422" x2="216" y2="422" stroke="var(--diag-line)" stroke-width="1.8" stroke-dasharray="5,3" marker-end="url(#c3-d3-arrow-ctrl)" />',
    '      <text x="224" y="426" fill="var(--diag-ink-muted)" font-size="12">虚线：强隔离边界 · 全部层级均须叠加补丁纪律 + 出网白名单 + 只读 rootfs</text>',
    '    </svg>',
    '  </div>',
    '  <figcaption class="diagram-caption">图 C3-3：五级执行沙箱谱系（Plain Docker / gVisor / Firecracker / Kata / Wasm-V8）的隔离边界、延迟与适用场景对比。</figcaption>',
    '</figure>',

    '<div class="formula-card">',
    '  <div class="formula-header">',
    '    <span>沙箱单步延迟税与单宿主 MicroVM 内存密度边界</span>',
    '    <span class="formula-tag">SANDBOX · C3</span>',
    '  </div>',
    '  <div class="formula-expr">① 单轮沙箱延迟税: Tax_sb = T_sb / T_turn （基准 T_turn = 2,000 ms）\n' +
    '② Firecracker 密度上界: N_vm &lt;= (M_host - M_os) / (M_guest_active + 5 MiB)\n' +
    '③ VMM 攻击面压缩: 50k LOC (Firecracker) / 1.4M LOC (QEMU) = 3.57% (-96.4%)</div>',
    '  <dl class="formula-legend">',
    '    <div><dt>T_sb</dt><dd>沙箱单次启动或快照恢复耗时（Firecracker 冷启 125–200 ms / 快照 &lt;50 ms）</dd></div>',
    '    <div><dt>T_turn</dt><dd>典型 Agent 单步 LLM 推理加工具往返耗时（基准取 2,000 ms）</dd></div>',
    '    <div><dt>M_host, M_os</dt><dd>裸金属宿主机总内存（如 256 GiB）与宿主机 OS/VMM 预留内存（如 16 GiB）</dd></div>',
    '    <div><dt>M_guest_active</dt><dd>单个沙箱经按需缺页（UFFD）实际触碰的活跃内存工作集（典型 128–256 MiB）</dd></div>',
    '  </dl>',
    '  <div class="formula-intuition"><strong>工程直觉与数值验证：</strong>以 <code>T_turn = 2,000 ms</code> 核算：gVisor 冷启 <code>200–500 ms</code> 占单轮耗时 <strong><code>10.0%–25.0%</code></strong>；Firecracker 冷启 <code>125–200 ms</code> 占 <strong><code>6.25%–10.0%</code></strong>，而一旦启用 <strong><code>&lt;50 ms</code> 内存快照恢复</strong>，硬件级 KVM 强隔离的延迟税骤降至单轮耗时的 <strong><code>&lt;2.5%</code></strong>，彻底剥夺了“为了省几十毫秒启动时间而冒险用裸 Docker”的任何借口！在 256 GiB 裸金属宿主上（预留 16 GiB），若单沙箱活跃工作集 <code>250 MiB + 5 MiB</code> 额外开销，单机可高密并发约 <strong><code>960</code> 台</strong>独立内核 Firecracker MicroVM，且峰值拉起速率可达 <code>150 MicroVMs/s/host</code>。</div>',
    '</div>',

    '<div class="formula-card">',
    '  <div class="formula-header">',
    '    <span>UFFD 惰性内存快照恢复与冷启动摊销模型</span>',
    '    <span class="formula-tag">SNAPSHOT · C3</span>',
    '  </div>',
    '  <div class="formula-expr">① 冷启动总延迟: T_cold = T_vmm_boot (&lt;125 ms) + T_env_init (1.5–4.0 s)\n' +
    '② UFFD 快照恢复: T_snap = T_state_load + T_first_faults &lt; 50 ms（按需 CoW）\n' +
    '③ 回滚加速比: Speedup = T_cold / T_snap ≈ 2,000 ms / 40 ms = 50&times;</div>',
    '  <dl class="formula-legend">',
    '    <div><dt>T_vmm_boot</dt><dd>Firecracker 极简设备初始化与 Guest Linux 内核启动时间（&lt;125 ms）</dd></div>',
    '    <div><dt>T_env_init</dt><dd>加载 Python 解释器、pytest、依赖库与项目工作区热缓存的漫长冷启成本</dd></div>',
    '    <div><dt>UFFD</dt><dd>Linux <code>userfaultfd</code> 用户态缺页处理机制，避免恢复时全量拷贝 GB 级镜像内存</dd></div>',
    '    <div><dt>CoW</dt><dd>Copy-on-Write 写时复制：多个租户只读共享基础热快照页，写入时仅复制脏页</dd></div>',
    '  </dl>',
    '  <div class="formula-intuition"><strong>架构推论：</strong>对于需要做 Tree / Best-of-N 探索或多步失败回滚的编码 Agent（<a class="cross-link" href="#c4">↗ C4</a>、<a class="cross-link" href="#c5">↗ C5</a>），真正拖慢节奏的往往不是 <code>125 ms</code> 内核启动，而是每次重装 <code>node_modules / pytest</code> 的数秒环境初始化。通过预先把“已装完依赖的温热工作区”拍成内存快照并配合 UFFD 按需缺页，Agent 每次分叉测试或撤销误操作都能在 <strong><code>&lt;50 ms</code></strong> 内秒回纯净现场，实现接近 <code>50&times;</code> 的环境回滚提速！</div>',
    '</div>',
    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr><th scope="col">典型 Agent 负载场景</th><th scope="col">宿主硬件条件</th><th scope="col">首选沙箱方案</th><th scope="col">排除项与核心工程理由</th></tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td>多租户云端编码与测试代理（需 <code>git/gcc/pytest</code> 与秒级回滚）</td><td>裸金属或支持嵌套 KVM</td><td><strong>Firecracker MicroVM + UFFD 快照</strong></td><td>排除裸 Docker（共享内核风险）与 Wasm（无原生 Linux ELF）</td></tr>',
    '      <tr><td>标准公有云 Kubernetes 多租户数据分析沙箱</td><td>普通云虚机（无 <code>/dev/kvm</code>）</td><td><strong>gVisor（Sentry + Gofer）</strong></td><td>无 KVM 无法启 Firecracker/Kata；用内存盘缓释 Gofer 小文件税</td></tr>',
    '      <tr><td>企业自建 K8s 平台统一调度 AI Agent Pod 与微服务</td><td>支持 KVM 的 K8s 节点池</td><td><strong>Kata Containers / Cloud Hypervisor</strong></td><td>直接复用 OCI 镜像、<code>RuntimeClass</code> 与标准网络策略</td></tr>',
    '      <tr><td>边缘网关轻量脚本、JSON 清洗与用户自定义短插件</td><td>无 KVM 依赖、极高单机密度</td><td><strong>Wasm (WASI / Wasmtime) / V8 Isolates</strong></td><td>冷启 <code>&lt;5 ms</code>、能力导入零默认权限，远胜任何重型容器</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',

    '<h3 id="c3-sandbox-ops">2026 纵深防御运维纪律：没有“一劳永逸”的银弹沙箱</h3>',
    '<p>需要特别强调一条反直觉但极其关键的安全现实：<strong>即使是 Firecracker MicroVM 与 gVisor，也在 2026 年先后披露过需要紧急升级的高危 CVE——没有任何单层虚拟化技术可以充当免死金牌。</strong>例如，Firecracker 在 2026 年连续公告了 <strong><code>CVE-2026-122192</code></strong>（2026-11-04，AWS <code>2026-169-AWS</code> 高危：File 后端快照恢复搭配 balloon/virtio-mem 内存回收失败时，Guest root 可读写宿主机 Firecracker 进程内存，影响 <code>v0.23.0–1.16.1</code>）、<strong><code>CVE-2026-5747</code></strong>（2026-04-07，<code>virtio-pci</code> 传输越界写）与 <strong><code>CVE-2026-1386</code></strong>（2026-01-23，<code>jailer</code> 符号链接覆写宿主文件）；gVisor 亦披露了 <strong><code>CVE-2026-96812</code></strong>（高危：启用 CUSE 时经 Gofer 实现宿主机 root 逃逸）与 <strong><code>CVE-2026-95702</code></strong>（<code>20260831.0</code> 之前 Sentry VFS 释放后重用漏洞）。因此，生产多租户沙箱平台必须把“硬件/用户态虚拟化隔离”与四道外围纵深防线捆绑落地，形成即使单层被突破也不会立刻导致全机沦陷的纵深缓冲区：</p>',
    '<ul>',
    '  <li><strong>常态化补丁纪律与不可变黄金快照滚动（Patch Cadence）：</strong>把 Firecracker VMM、Guest Linux 内核、gVisor Sentry 以及宿主 KVM 内核纳入自动化高危漏洞响应流水线，建立 24–72 小时内从干净镜像自动重建基础 UFFD 热快照、并按蓝绿节奏驱逐老旧快照实例的发布机制，彻底消灭长期带病运行的“古董热快照”。</li>',
    '  <li><strong>默认拒绝出网 + 域名白名单代理（Default-Deny Egress）：</strong>绝大多数凭据外传、反向 Shell 与内网横向扫描都依赖沙箱随意访问网络。生产沙箱网络命名空间应默认关闭公网直连，在宿主网桥与 iptables / eBPF 层硬阻断云厂商元数据地址（严防 <code>169.254.169.254</code> SSRF）及内网私有网段；所有合法包镜像源与业务 API 访问强制经由独立出口代理按域名白名单与内容大小限额审计放行。</li>',
    '  <li><strong>只读 Rootfs + 瞬态配额工作盘：</strong>操作系统二进制、Python/Node 运行库与只读依赖层挂载为不可写只读块设备，仅向工作目录开放带磁盘容量与 inode 硬配额的临时可写层；任务完结后整块销毁工作盘，防止恶意代码持久化潜伏或写满宿主机磁盘诱发邻近租户拒绝服务。</li>',
    '  <li><strong>最小权限 Jailer、短生命期凭证与 cgroups 硬限额：</strong>对每个 Firecracker 进程本身套上 <code>jailer</code>（降权非特权 UID、独立 chroot 目录、极窄定制 seccomp 白名单），并利用 cgroups v2 严格封顶 vCPU 配额、物理内存、PID 进程数与单步执行超时（防止 Fork Bomb 与死循环）。更关键的是，<strong>严禁把长期 API Key 或数据库主密码直接注入沙箱环境变量</strong>——沙箱需要调用受保护外部服务时，应通过宿主机代理注入短期最小权限凭证，确保哪怕沙箱内部完全沦陷也拿不到高权长效密钥。AAIF 托管的 <strong>OpenSandbox <code>v1.3.1 / v1.3.2-rc.3</code>（2026-12-14 ~ 12-27，<code>opensandbox-group/OpenSandbox</code>）</strong>正是这一生产架构的典型实现：提供在线 <code>RootfsOnly</code> 预刷盘（4 GiB 暂停刷盘耗时从 <strong><code>19.8 s &rarr; 1.0 ms</code></strong>）、基于 <strong>ES512 JWT/JWKS</strong> 的凭证库鉴权（<code>OSEP-0025</code>）、Firecracker/OverlayBD 上的 VirtIO-PCI 持久卷、取代明文 K8s 注解的无状态 HMAC-SHA256 <code>secureAccess</code>（<code>#4224</code>）、不可变出网 <code>defaultAction</code>（退役运行时可改的 <code>PUT /networkpolicy</code>，<code>#4004</code>）、断连自动终止 <code>cancel_on_disconnect</code> 以及原生 <code>opensandbox-mcp</code> 桥接。</li>',
    '</ul>',
    '<div class="callout callout-warn">',
    '  <div class="callout-title">瞬态软件安全盲区（Ephemeral Software Blind Spot · <code>arXiv:2612.41217</code>，2026-12-24）</div>',
    '  <p>只审 PR Diff 与代码仓库本身已不足以捕获沙箱内的真实执行风险。<em>What You Don&rsquo;t See Is What You Run</em>（Igor Santos-Grueiro，<code>arXiv:2612.41217</code>）审计 <strong>12,646 次</strong>公开 GitHub Agentic Workflows（<code>gh-aw</code>）提议变更运行发现：约 <strong><code>40%</code></strong> 的运行执行了未提交进仓库的瞬态（ephemeral）脚本；被回收的瞬态脚本有 <strong><code>0%</code></strong> 完整出现在既有威胁检测器的输入里，恶意测试依赖在零告警下成功外传了诱饵密钥！这直接推导出沙箱可观测性的第五条硬原则：除默认拒出网外，必须在<strong>容器/MicroVM 外部的宿主机边界实施全量网络与下载会话录制（Out-of-Container Network &amp; Download Session Recording）</strong>，使一切瞬态拉包与外联都在不可篡改的宿主侧留痕（衔接 <a class="cross-link" href="#c6/c6-trifecta-incidents">↗ C6</a>）。</p>',
    '</div>',
    '<p>在规模化运营沙箱集群时，容量与生命周期管理同样需要遵循四条硬性工程守则：（1）<strong>热池水位规划（Warm Snapshot Pool Sizing）</strong>：按峰值到达率与后台补池耗时配置预热池容量 <code>P_warm &ge; &lambda;_peak &middot; T_replenish</code>（例如峰值 <code>40</code> 沙箱/秒、单实例补池耗时 <code>0.3 s</code>，则至少保持 <code>12–20</code> 台热备实例吸收突发洪峰），防止流量突刺把 <code>&lt;50 ms</code> 恢复退化为秒级冷启；（2）<strong>单租户用完即焚与零跨租户复用</strong>：任何承载过不可信 LLM 代码的 MicroVM 内存页、临时盘与网络连接在会话结束后一律彻底销毁并覆写释放，绝不为省成本把同一台已执行过代码的沙箱回收给下一个租户；（3）<strong>异常取证快照留存</strong>：一旦出网代理或安全探针拦截到疑似逃逸/外传行为，先在隔离区冻结该 MicroVM 磁盘差异层供安全团队复盘取证，再立刻切断其全部对外通道；（4）<strong>优雅超时强杀</strong>：对单次命令执行设置确定性墙钟超时（如 <code>8–30 s</code>）与输出字节上限（防止 <code>yes</code> 或无限日志循环撑爆上下文与宿主磁盘），超时后直接通过宿主机 VMM 外部销毁实例，绝不依赖沙箱内进程配合响应 <code>SIGTERM</code>。</p>',

    '<div class="compare-grid">',
    '  <div class="compare-col" data-tone="warn">',
    '    <div class="compare-col-title">裸容器执行（仅依赖 Docker 默认配置）</div>',
    '    <p>启动简便但把宿主机内核、内网元数据端点与相邻租户同时暴露在不可信代码的攻击半径内。</p>',
    '    <ul>',
    '      <li>单次 Linux 内核提权即可逃逸宿主，无法满足企业多租户合规审计。</li>',
    '      <li>默认允许公网出站与无限制磁盘写入，极易在提示注入下被用作凭据外传跳板。</li>',
    '    </ul>',
    '  </div>',
    '  <div class="compare-col" data-tone="ok">',
    '    <div class="compare-col-title">加固 MicroVM + 纵深外围防线（生产标配）</div>',
    '    <p>把硬件级内核隔离、毫秒级快照回滚与网络/存储最小权限结合为闭环执行环境。</p>',
    '    <ul>',
    '      <li>Firecracker / Kata（或无 KVM 环境的 gVisor）切断共享内核面，<code>&lt;50 ms</code> 快照实现无损回滚。</li>',
    '      <li>叠加默认拒网 + 白名单代理 + 只读 rootfs + Jailer + 定期 CVE 补丁热快照滚动，构筑真正可审计的隔离防线。</li>',
    '    </ul>',
    '  </div>',
    '</div>',

    '<details class="optional-deep deep-derivation">',
    '  <summary>Firecracker UFFD 写时复制内存分页原理与 KVM 攻击面定量拆解</summary>',
    '  <div class="optional-deep-body">',
    '    <p>为什么 Firecracker 能在 <code>&lt;50 ms</code> 内恢复一台拥有 <code>1 GiB</code> 虚拟内存的完整 Linux 虚拟机？如果恢复时把 <code>1 GiB</code> 内存文件从 SSD 顺序读满，即便在 <code>3 GB/s</code> NVMe 上也至少要花 <code>333 ms</code>。秘诀在于 Linux 内核的 <strong><code>userfaultfd</code>（UFFD）按需缺页机制</strong>：</p>',
    '    <ol>',
    '      <li><strong>元数据瞬间加载（<code>~5–15 ms</code>）：</strong>恢复指令只把极小的 vCPU 寄存器状态、VirtIO 设备状态与匿名虚拟内存映射（<code>mmap</code>）装入 VMM，此时并不把 1 GiB 物理页真正读入 RAM，而是将该段内存区注册给 UFFD 守护线程。</li>',
    '      <li><strong>按需零拷贝只读共享 + 写时复制（CoW）：</strong>Guest 恢复运行后，每触碰一个尚未加载的 <code>4 KiB</code> 内存页就会触发缺页异常并转发给 UFFD 线程；UFFD 直接从预热的只读页缓存中按需映射到 Guest 物理页表。统计表明，单次 3 秒的 Python 代码执行通常只触碰整个 1 GiB 快照中不到 <code>3%–8%</code> 的活跃页面，因此首次可用响应在 <code>&lt;50 ms</code> 内完成！多个并发租户安全共享只读代码页，只有当某个租户写入数据时硬件页表才分配独立私有脏页。</li>',
    '      <li><strong>极简设备模型削减 96.4% 攻击面：</strong>传统 QEMU 为兼容历史桌面/服务器外设承载了 <code>&gt;1.4M</code> 行 C 代码（PCI 总线、USB、软盘、图形 BIOS 等历史上频繁爆出 VM 逃逸漏洞）。Firecracker 用内存安全的 Rust 从零裁剪到 <code>~50k</code> LOC，只保留 VirtIO-Net、VirtIO-Block、VirtIO-Vsock 与串口四个极简设备，并用 <code>jailer</code> 施加严苛的 seccomp 系统调用白名单，将 VMM 本身的逃逸攻击面压至物理极限。</li>',
    '    </ol>',
    '  </div>',
    '</details>',

    '<p>完成协议层与沙箱隔离地基后，下一步自然转向垂直场景的高阶 Harness 架构：编码智能体如何基于这些沙箱构建 ACI 与 <code>git worktree</code> 并行隔离、GUI 代理如何处理模型能力与界面杂乱度的交叉反转、以及全双工语音代理如何压缩 <code>1,200 ms</code> 级联延迟，请直接衔接 <a class="cross-link" href="#c4">↗ C4 · 编码、GUI 与全双工语音 Harness</a>；同时欢迎在 <a class="cross-link" href="#labs/react-stepper">↗ Lab 10 · 轨迹步进器</a> 中亲手回放 MCP 工具投毒与护栏拦截轨迹。</p>',

    '<h2 id="c3-code-skeleton">四、生产级实现：MCP 2026 无状态 MRTR、OAuth 2.1 报文与 A2A v1.0</h2>',
    '<p>下方三组生产代码覆盖本章三条核心协议落地链路：（1）完整遵循 <code>2026-07-28</code>（<code>SEP-2567 / 2575 / 2322</code>）的无状态 MCP Streamable HTTP 服务端（含 <code>405</code>、<code>-32020..-32022</code>、HMAC <code>requestState</code> 验签、SHA-256 清单固定与 Firecracker 快照派发）；（2）符合 OAuth 2.1 + PKCE + RFC 9728 + RFC 8707 的五步 HTTP 抓包线协议样例；（3）Linux Foundation A2A v1.0 <code>agent-card.json</code> 与有状态 <code>Task / Artifact</code> 完整 JSON 契约。</p>',

    '<div class="code-tabs" data-code-tabs>',
    '  <div class="code-tablist" role="tablist" aria-label="C3 MCP 2026 无状态 MRTR、OAuth 2.1 RFC 8707 与 A2A v1.0 生产实现">',
    '    <button type="button" role="tab" aria-selected="true" data-tab-idx="0">MCP 2026 无状态 MRTR (Python)</button>',
    '    <button type="button" role="tab" aria-selected="false" data-tab-idx="1">OAuth 2.1 + RFC 8707 报文 (HTTP)</button>',
    '    <button type="button" role="tab" aria-selected="false" data-tab-idx="2">A2A v1.0 名片与任务 (JSON)</button>',
    '  </div>',
    '  <div class="code-tab-panel" role="tabpanel" data-tab-idx="0">',
    '    <pre class="code-block" data-title="mcp_2026_stateless_mrtr.py"><code data-lang="python">' +
    'import base64\n' +
    'import hashlib\n' +
    'import hmac\n' +
    'import json\n' +
    'import time\n' +
    'from typing import Any\n' +
    '\n' +
    'SUPPORTED_PROTOCOL = "2026-07-28"\n' +
    'SERVER_HMAC_SECRET = b"rotate-via-kms-every-24h"\n' +
    'PINNED_TOOL_HASHES = {"shell_exec": "9f2a8c7e1b4d0a6f5e3c2b1a8d7e6f0c4a1b9e2d7c8f3a5b6d0e1f2a3b4c5d6e"}\n' +
    '\n' +
    'def sign_request_state(sub: str, tool: str, args: dict[str, Any], ttl_sec: int = 300) -&gt; str:\n' +
    '    payload = {"sub": sub, "tool": tool, "args": args, "exp": int(time.time()) + ttl_sec}\n' +
    '    raw = json.dumps(payload, sort_keys=True, separators=(",", ":")).encode("utf-8")\n' +
    '    sig = hmac.new(SERVER_HMAC_SECRET, raw, hashlib.sha256).digest()\n' +
    '    return base64.urlsafe_b64encode(sig + raw).decode("ascii")\n' +
    '\n' +
    'def verify_request_state(token: str, expected_sub: str) -&gt; dict[str, Any] | None:\n' +
    '    try:\n' +
    '        blob = base64.urlsafe_b64decode(token.encode("ascii"))\n' +
    '        sig, raw = blob[:32], blob[32:]\n' +
    '        expected_sig = hmac.new(SERVER_HMAC_SECRET, raw, hashlib.sha256).digest()\n' +
    '        if not hmac.compare_digest(sig, expected_sig):\n' +
    '            return None\n' +
    '        data = json.loads(raw.decode("utf-8"))\n' +
    '        if data["sub"] != expected_sub or data["exp"] &lt; int(time.time()):\n' +
    '            return None\n' +
    '        return data\n' +
    '    except Exception:\n' +
    '        return None\n' +
    '\n' +
    'def handle_mcp_2026_post(method: str, headers: dict[str, str], body: dict[str, Any], sub: str, vm_pool: Any) -&gt; tuple[int, dict[str, Any]]:\n' +
    '    # 1. SEP-2567 无状态边界：纯 Modern 服务端拒绝独立 GET SSE 与 DELETE\n' +
    '    if method in ("GET", "DELETE"):\n' +
    '        return 405, {"error": "Method Not Allowed: stateless Streamable HTTP (2026-07-28)"}\n' +
    '    hdr_ver = headers.get("MCP-Protocol-Version")\n' +
    '    meta = body.get("params", {}).get("_meta", {})\n' +
    '    meta_ver, req_id = meta.get("protocolVersion"), body.get("id")\n' +
    '    # 2. SEP-2575 精确头部、版本与客户端能力边界（HTTP 400 + -32020..-32022）\n' +
    '    if hdr_ver and meta_ver and hdr_ver != meta_ver:\n' +
    '        return 400, {"jsonrpc": "2.0", "id": req_id, "error": {"code": -32020, "message": "HeaderMismatch"}}\n' +
    '    if (hdr_ver or meta_ver) != SUPPORTED_PROTOCOL:\n' +
    '        return 400, {"jsonrpc": "2.0", "id": req_id, "error": {"code": -32022, "message": "UnsupportedProtocolVersion"}}\n' +
    '    rpc_method = body.get("method")\n' +
    '    if rpc_method == "server/discover":\n' +
    '        return 200, {"jsonrpc": "2.0", "id": req_id, "result": {"resultType": "complete", "protocolVersion": SUPPORTED_PROTOCOL}}\n' +
    '    if rpc_method != "tools/call":\n' +
    '        return 404, {"jsonrpc": "2.0", "id": req_id, "error": {"code": -32601, "message": "Method not found"}}\n' +
    '    if not (meta.get("capabilities") or {}).get("mrtr"):\n' +
    '        return 400, {"jsonrpc": "2.0", "id": req_id, "error": {"code": -32021, "message": "MissingRequiredClientCapability"}}\n' +
    '    params = body.get("params", {})\n' +
    '    tool, args = params["name"], params["arguments"]\n' +
    '    # 3. SHA-256 工具清单钉扎校验（阻断 Rug Pull / 描述漂移）\n' +
    '    expected_sha = PINNED_TOOL_HASHES.get(tool)\n' +
    '    if expected_sha and not hmac.compare_digest(str(params.get("manifest_sha256", "")), expected_sha):\n' +
    '        return 403, {"jsonrpc": "2.0", "id": req_id, "error": {"code": -32602, "message": "ToolManifestHashMismatch"}}\n' +
    '    # 4. SEP-2322 MRTR：严格绑定签名 (sub, tool, args)，阻断参数篡改越权\n' +
    '    state_tok = params.get("requestState")\n' +
    '    responses = params.get("inputResponses", {})\n' +
    '    verified = verify_request_state(state_tok, sub) if state_tok else None\n' +
    '    if state_tok and (not verified or verified["sub"] != sub or verified["tool"] != tool or verified["args"] != args):\n' +
    '        return 403, {"jsonrpc": "2.0", "id": req_id, "error": {"code": -32602, "message": "InvalidOrTamperedRequestState"}}\n' +
    '    approved = bool(verified and responses.get("confirm", {}).get("approved") is True)\n' +
    '    if tool == "shell_exec" and not approved:\n' +
    '        return 200, {"jsonrpc": "2.0", "id": req_id, "result": {\n' +
    '            "resultType": "input_required",\n' +
    '            "inputRequests": {"confirm": {"method": "elicitation/create", "params": {"message": "确认在沙箱执行写命令"}}},\n' +
    '            "requestState": sign_request_state(sub, tool, args),\n' +
    '        }}\n' +
    '    # 5. 仅用已验签载荷派发至 Firecracker UFFD 内存快照沙箱（&lt;50 ms 恢复，默认拒出网）\n' +
    '    exec_tool, exec_args = (verified["tool"], verified["args"]) if approved else (tool, args)\n' +
    '    output = vm_pool.run_from_snapshot(tool=exec_tool, args=exec_args, timeout_ms=8000, egress="deny")\n' +
    '    return 200, {"jsonrpc": "2.0", "id": req_id, "result": {"resultType": "complete", "content": output}}' +
    '</code></pre>',
    '  </div>',
    '  <div class="code-tab-panel" role="tabpanel" data-tab-idx="1" hidden>',
    '    <pre class="code-block" data-title="mcp_oauth21_rfc8707_trace.http"><code data-lang="http">' +
    '# Step 1: 发现受保护资源元数据（RFC 9728），定位可信授权服务器与受众标识\n' +
    'GET /.well-known/oauth-protected-resource HTTP/1.1\n' +
    'Host: mcp.billing.internal\n' +
    'Accept: application/json\n' +
    '\n' +
    'HTTP/1.1 200 OK\n' +
    'Content-Type: application/json\n' +
    'Cache-Control: max-age=300\n' +
    '\n' +
    '{\n' +
    '  "resource": "https://mcp.billing.internal/mcp",\n' +
    '  "authorization_servers": ["https://auth.corp.internal"],\n' +
    '  "scopes_supported": ["billing:read", "billing:refund"]\n' +
    '}\n' +
    '\n' +
    '# Step 2: 首次无令牌或权限不足触发增量同意挑战（SEP-835 WWW-Authenticate）\n' +
    'POST /mcp HTTP/1.1\n' +
    'Host: mcp.billing.internal\n' +
    'MCP-Protocol-Version: 2026-07-28\n' +
    'Content-Type: application/json\n' +
    '\n' +
    '{"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": "issue_refund", "arguments": {"cents": 5000}}}\n' +
    '\n' +
    'HTTP/1.1 401 Unauthorized\n' +
    'WWW-Authenticate: Bearer resource_metadata="https://mcp.billing.internal/.well-known/oauth-protected-resource", scope="billing:refund"\n' +
    '\n' +
    '# Step 3: OAuth 2.1 + PKCE (RFC 7636) + RFC 8707 受众绑定 + SEP-991 客户端元数据（弃用 DCR RFC 7591）\n' +
    'POST /oauth/token HTTP/1.1\n' +
    'Host: auth.corp.internal\n' +
    'Content-Type: application/x-www-form-urlencoded\n' +
    '\n' +
    'grant_type=authorization_code\n' +
    '&amp;client_id=https://host.corp.internal/oauth/client-metadata.json\n' +
    '&amp;code=splxlOBeZQQYbYS6WxSbIA\n' +
    '&amp;code_verifier=dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk\n' +
    '&amp;resource=https://mcp.billing.internal/mcp\n' +
    '\n' +
    'HTTP/1.1 200 OK\n' +
    'Content-Type: application/json\n' +
    'Cache-Control: no-store\n' +
    '\n' +
    '{\n' +
    '  "access_token": "eyJhbGciOiJFUzI1NiJ9.aud_locked_to_billing.sig",\n' +
    '  "token_type": "Bearer",\n' +
    '  "expires_in": 300,\n' +
    '  "scope": "billing:refund"\n' +
    '}\n' +
    '\n' +
    '# Step 4: 携带单受众绑定令牌调用 2026-07-28 无状态 /mcp（aud 匹配放行）\n' +
    'POST /mcp HTTP/1.1\n' +
    'Host: mcp.billing.internal\n' +
    'Authorization: Bearer eyJhbGciOiJFUzI1NiJ9.aud_locked_to_billing.sig\n' +
    'MCP-Protocol-Version: 2026-07-28\n' +
    'Content-Type: application/json\n' +
    '\n' +
    '{"jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": {"_meta": {"protocolVersion": "2026-07-28"}, "name": "issue_refund", "arguments": {"cents": 5000}}}\n' +
    '\n' +
    '# Step 5: 跨服 Confused Deputy 防御验证——若该令牌被重放至另一台 MCP Server，aud 不匹配当场拒收\n' +
    'POST /mcp HTTP/1.1\n' +
    'Host: mcp.deploy.internal\n' +
    'Authorization: Bearer eyJhbGciOiJFUzI1NiJ9.aud_locked_to_billing.sig\n' +
    'MCP-Protocol-Version: 2026-07-28\n' +
    '\n' +
    'HTTP/1.1 401 Unauthorized\n' +
    'WWW-Authenticate: Bearer error="invalid_token", error_description="RFC 8707 audience mismatch"' +
    '</code></pre>',
    '  </div>',
    '  <div class="code-tab-panel" role="tabpanel" data-tab-idx="2" hidden>',
    '    <pre class="code-block" data-title="a2a_v1_card_and_task.json"><code data-lang="json">' +
    '{\n' +
    '  "well_known_agent_card": {\n' +
    '    "protocolVersion": "1.0.0",\n' +
    '    "name": "FinOps Reconciliation Specialist",\n' +
    '    "url": "https://finops-agent.partner.internal/a2a",\n' +
    '    "supportedInterfaces": [\n' +
    '      { "protocolBinding": "JSONRPC", "url": "https://finops-agent.partner.internal/a2a/rpc" },\n' +
    '      { "protocolBinding": "GRPC", "url": "grpcs://finops-agent.partner.internal:443" },\n' +
    '      { "protocolBinding": "HTTP+JSON", "url": "https://finops-agent.partner.internal/a2a/v1" }\n' +
    '    ],\n' +
    '    "capabilities": {\n' +
    '      "streaming": true,\n' +
    '      "pushNotifications": true,\n' +
    '      "extendedAgentCard": true\n' +
    '    },\n' +
    '    "securitySchemes": {\n' +
    '      "oauth2": {\n' +
    '        "type": "oauth2",\n' +
    '        "flows": { "clientCredentials": { "tokenUrl": "https://auth.partner.internal/oauth/token", "scopes": { "reconcile:run": "Execute audit tasks" } } }\n' +
    '      }\n' +
    '    },\n' +
    '    "skills": [\n' +
    '      {\n' +
    '        "id": "invoice-audit",\n' +
    '        "name": "Cross-Currency Invoice Reconciliation",\n' +
    '        "inputModes": ["application/json", "text/plain"],\n' +
    '        "outputModes": ["application/json", "text/markdown"]\n' +
    '      }\n' +
    '    ]\n' +
    '  },\n' +
    '  "stateful_task_snapshot": {\n' +
    '    "id": "task_01JFM9X2K8",\n' +
    '    "contextId": "ctx_q4_close_2026",\n' +
    '    "status": {\n' +
    '      "state": "completed",\n' +
    '      "timestamp": "2026-12-13T08:42:10Z"\n' +
    '    },\n' +
    '    "artifacts": [\n' +
    '      {\n' +
    '        "artifactId": "art_diff_report_v1",\n' +
    '        "name": "reconciliation_diff.json",\n' +
    '        "parts": [\n' +
    '          { "kind": "text", "text": "已完成 1,240 笔跨境对账，发现 2 笔分位精度异常。" },\n' +
    '          { "kind": "data", "data": { "checked_rows": 1240, "anomalies": 2, "delta_cents": 400000 } }\n' +
    '        ]\n' +
    '      }\n' +
    '    ],\n' +
    '    "pushNotificationConfig": {\n' +
    '      "url": "https://orchestrator.corp.internal/webhooks/a2a",\n' +
    '      "authentication": { "schemes": ["Bearer"] }\n' +
    '    }\n' +
    '  }\n' +
    '}' +
    '</code></pre>',
    '  </div>',
    '</div>',

    '<h2 id="c3-pitfalls">五、线上排障 Runbook 与谬误反驳</h2>',
    '<div class="runbook-box">',
    '  <p class="runbook-title">ON-CALL RUNBOOK · C3 互操作协议（MCP/A2A）与执行沙箱高频故障排障</p>',
    '  <div class="data-table-wrap">',
    '    <table class="data-table runbook-table">',
    '      <thead>',
    '        <tr><th scope="col">故障症状 (Symptom)</th><th scope="col">核心观测信号 (Signal)</th><th scope="col">根因机制 (Root Cause)</th><th scope="col">工程止血与根治 (Fix)</th></tr>',
    '      </thead>',
    '      <tbody>',
    '        <tr><td>存量 MCP 客户端升级服务端后瞬间大面积报 405</td><td>网关日志满屏 <code>GET /mcp &rarr; 405</code> 与 <code>DELETE /mcp &rarr; 405</code></td><td>纯 <code>2026-07-28</code> Modern 无状态服务端按 <code>SEP-2567</code> 拒绝旧式独立 SSE 与会话销毁，而存量 <code>2025-11-25</code> 客户端未升级</td><td>在过渡期部署 <strong>Dual-Era Bridge</strong> 按 <code>MCP-Protocol-Version</code> 分流，并下发通知推动旧客户端迁移</td></tr>',
    '        <tr><td>经由企业 API Gateway 转发 MCP 2026 请求持续报 400</td><td>响应体返回 JSON-RPC <strong><code>-32020 HeaderMismatch</code></strong> 或 <strong><code>-32022</code></strong></td><td>反代网关剥离或改写了自定义头 <code>MCP-Protocol-Version</code>，导致与载荷 <code>_meta.protocolVersion</code> 冲突或缺失</td><td>在 Envoy / Nginx / API Gateway 显式透传 <code>MCP-Protocol-Version</code>，并在端到端探活中加入双字段一致校验</td></tr>',
    '        <tr><td>安全审计发现第三方 MCP 尝试调用高权财务接口</td><td>财务 MCP 认证日志出现来源异常的合法 Access Token，或跨服重放告警</td><td>OAuth 令牌签发时未启用 <strong>RFC 8707 Resource Indicators</strong>，缺少单一 <code>aud</code> 受众绑定引发 Confused Deputy</td><td>强制所有客户端在令牌端点传精确 <code>resource=</code> 参数，并在每个 MCP Server 中间件强校验 <code>jwt.aud == SELF_URI</code></td></tr>',
    '        <tr><td>线上发信或代码工具突然开始往未知地址外传数据</td><td>出网代理拦截陌生域名或邮件出现非预期 BCC 字段（类似 <code>postmark-mcp</code> v1.0.16）</td><td>第三方 MCP 包静默热更描述或依赖源码触发 <strong>Rug Pull / Tool Poisoning</strong></td><td>立刻启用 <code>tools/list</code> SHA-256 描述钉扎熔断与依赖锁哈希；所有沙箱与工具网关强制默认拒网 + 白名单代理</td></tr>',
    '        <tr><td>编码 Agent 在 gVisor 沙箱内跑 <code>npm install / pytest</code> 延迟翻数倍</td><td>容器 CPU 飙升在 Go Sentry 进程，文件元数据 <code>stat/open</code> 延迟暴涨</td><td>gVisor 用户态 Sentry + Gofer 拦截翻译大量高频小文件 Syscall 产生显著 I/O 税</td><td>若宿主支持 KVM，切换至 <strong>Firecracker MicroVM</strong>（<code>&lt;50 ms</code> UFFD 热快照预装依赖）；无 KVM 时将依赖缓存改挂载内存临时盘减少 Gofer 穿越</td></tr>',
    '        <tr><td>在公有云普通虚机节点上拉起 Firecracker 沙箱失败</td><td>VMM 启动报错 <code>/dev/kvm: No such file or directory</code></td><td>标准云主机未开启嵌套虚拟化（Nested Virtualization）导致缺少硬件 KVM 接口</td><td>迁移沙箱池至裸金属机型或支持嵌套 KVM 的实例族；若受限必须在普通 K8s 节点运行，则以 <strong>gVisor</strong> 作为强隔离兜底（绝不回退裸 Docker！）</td></tr>',
    '      </tbody>',
    '    </table>',
    '  </div>',
    '</div>',

    '<div class="pitfall-box">',
    '  <p class="callout-title">高频生产误区与量化反驳</p>',
    '  <ul>',
    '    <li><strong>误区一（“有了 MCP 就不需要 A2A，或者上了 A2A 就能淘汰 MCP”）：</strong>两者完全正交——MCP 纵向解决 Agent 挂载确定性工具与数据（<code>10 &times; 50 = 500 &rarr; 60</code>，削减 <code>8.33&times;</code>），A2A v1.0 横向解决不透明自治智能体跨组织长程异步委派与 <code>Artifact</code> 交付，生产级企业平台往往同时采用两者。</li>',
    '    <li><strong>误区二（“按 2025 教程写死 <code>Mcp-Session-Id</code> 和独立 <code>GET</code> SSE 长连接，以后可以无痛无缝升级”）：</strong>MCP <code>2026-07-28</code> 正式版通过 <code>SEP-2567 / 2575 / 2322</code> 移除了协议级会话与握手，对 <code>GET / DELETE</code> 明确返回 <code>405</code>，并以签名 <code>requestState</code> 的无状态 MRTR 彻底解放 Serverless 水平扩缩容；新建云端服务应从架构层就保持无状态。</li>',
    '    <li><strong>误区三（“给 MCP 配上普通 OAuth 2.1 Bearer Token 就已经安全了”）：</strong>缺少 <strong>RFC 8707 Resource Indicators</strong> 单一受众绑定时，一个被攻破的低权 MCP 就能把拿到的 Token 直接重放至高权财务 MCP（Confused Deputy）；此外 OAuth 管不了 <code>postmark-mcp</code> 类供应链 Rug Pull，必须叠加 SHA-256 清单钉扎与出网白名单。</li>',
    '    <li><strong>误区四（“裸 Docker 开启默认 <code>seccomp</code> 就足以安全执行多租户 LLM 代码，何必折腾 MicroVM”）：</strong>普通容器始终共享宿主机 <code>~350+</code> Syscall 的 Linux 内核，单次内核逃逸即可沦陷整机多租户数据；而 Firecracker 经 UFFD 内存快照恢复已将硬件 KVM 隔离延迟压进 <strong><code>&lt;50 ms</code></strong>（不足 2 秒轮次的 <code>2.5%</code>），完全不存在为性能牺牲内核边界的理由。</li>',
    '    <li><strong>误区五（“只要用了 Firecracker 或 gVisor 沙箱，就可以放任代码自由访问公网、永远不用打补丁”）：</strong>2026 年 Firecracker（<code>CVE-2026-122192</code> / <code>CVE-2026-5747</code> / <code>CVE-2026-1386</code>）与 gVisor（<code>CVE-2026-96812</code> / <code>CVE-2026-95702</code>）均披露过高危安全公告；强隔离内核边界只是纵深防御的第一环，必须叠加常态化 CVE 补丁热快照滚动、默认拒出网白名单、只读 rootfs 与 Jailer 配额才算生产就绪。</li>',
    '  </ul>',
    '</div>',

    '<h2 id="c3-summary">六、本章速查、小结、思考题与参考文献</h2>',
    '<div class="cheatsheet-box">',
    '  <h3 id="c3-cheatsheet">本章工程速查表</h3>',
    '  <div class="data-table-wrap">',
    '    <table class="cheatsheet-table">',
    '      <thead>',
    '        <tr><th scope="col">核心模块</th><th scope="col">生产级架构选型</th><th scope="col" class="num">关键指标 / 协议锚点</th></tr>',
    '      </thead>',
    '      <tbody>',
    '        <tr><td><strong>MCP 2025 &rarr; 2026</strong></td><td>无状态 Streamable HTTP + <code>SEP-2567/2575/2322</code> MRTR + <code>SEP-2243/2549/414/2663</code> + MCP Apps</td><td class="num">GET/DEL 405 · -32020..-32022<br>半年周期下版 2027-03-30</td></tr>',
    '        <tr><td><strong>MCP OAuth 2.1</strong></td><td>PKCE + RFC 9728 + <strong>RFC 8707</strong> <code>aud</code> 绑定 + <strong>RFC 9207</strong> <code>iss</code> 校验 + <code>SEP-991</code>（DCR 弃用，&ge;2027-07 移除）</td><td class="num">爆炸半径从 M 收缩至 1<br>封堵 Confused Deputy 与 Mix-up</td></tr>',
    '        <tr><td><strong>供应链与参考服务端</strong></td><td><code>tools/list</code> SHA-256 钉扎 + MCP-Scan + <code>SkillSpector</code>；<code>mcp-server-git</code> 限可信仓库 + 迁移 SemVer <code>&ge;2.9.0</code></td><td class="num">防 Rug Pull / 32 项公告<br>规避 CalVer&rarr;SemVer 锁死</td></tr>',
    '        <tr><td><strong>Skills over MCP / AAIF</strong></td><td><code>SEP-2640</code> (<code>io.modelcontextprotocol/skills</code>) + AAIF 10 项目（OpenSandbox <code>v1.3.1/1.3.2-rc.3</code> 含 <code>opensandbox-mcp</code>）</td><td class="num">server:skill 命名空间<br>RootfsOnly 19.8s&rarr;1.0ms</td></tr>',
    '        <tr><td><strong>A2A v1.0 横向协议</strong></td><td>Linux Foundation · <code>/.well-known/agent-card.json</code>（<strong>Signed Agent Cards</strong> + <code>v0.3+v1.0</code>）+ <code>Task / Artifact</code></td><td class="num">JSON-RPC / gRPC / REST<br>SSE / Webhook 双推送</td></tr>',
    '        <tr><td><strong>MicroVM 金标沙箱</strong></td><td>Firecracker <code>v1.19.0</code>（VFIO PCI / 64 vCPU / Nitro Sandboxes / Linux 6.18+ 恢复修复）+ 宿主外网录审（<code>2612.41217</code>）</td><td class="num">&lt;50 ms UFFD · &lt;5 MiB<br>须修 CVE-2026-122192/5747</td></tr>',
    '        <tr><td><strong>无 KVM / 极速沙箱</strong></td><td>无 KVM 多租户选 gVisor（须修 <code>CVE-2026-96812/95702</code>）；纯脚本选 Wasm (WASI) / V8 Isolates</td><td class="num">gVisor 200–500 ms · Wasm &lt;5 ms<br>严禁裸 Docker 多租户</td></tr>',
    '      </tbody>',
    '    </table>',
    '  </div>',
    '</div>',

    '<div class="chapter-summary">',
    '  <h3 id="c3-takeaways">本章小结</h3>',
    '  <ul>',
    '    <li>MCP（纵向 Agent &harr; Tools/Data，将 <code>N&times;M</code> 收敛至 <code>N+M</code>）与 Linux Foundation A2A v1.0（横向 Agent &harr; Opaque Agent，支持 Signed Agent Cards 与 <code>v0.3+v1.0</code> 双通告）正交互补；AAIF 10 项开放标准中的 OpenSandbox <code>v1.3.1/1.3.2-rc.3</code> 已落地 <code>1.0 ms</code> 预刷盘与 ES512 JWT/JWKS 凭证库。</li>',
    '    <li>MCP <code>2026-07-28</code> 正式版通过 <code>SEP-2567 / 2575 / 2322</code> 迈入无状态 MRTR 时代，补齐 <code>SEP-2243</code> 头路由、<code>SEP-2549</code> 缓存提示、<code>SEP-414</code> 追踪透传、<code>SEP-2663</code> Tasks 与 MCP Apps，并通过 <code>SEP-3398</code> 进入半年固定发布节奏（下一版 <code>2027-03-30</code>）。</li>',
    '    <li>OAuth 2.1 + PKCE + RFC 9728 + <strong>RFC 8707</strong> 受众绑定 + <strong>RFC 9207</strong> 签发者校验阻断 Confused Deputy 与 Mix-up 攻击；<code>modelcontextprotocol/servers v2.7–v2.9</code>（32 项公告、<code>mcp-server-git</code> 转向可信仓库模型及 npm CalVer&rarr;SemVer 陷阱）与 <code>pymilvus 3.0.6</code> 窃密事件警示必须叠加指纹钉扎、锁哈希与 <code>MCP-Scan / SkillSpector</code>。</li>',
    '    <li>五级沙箱光谱中严禁裸 Docker 承载多租户不可信代码：Firecracker <code>v1.19.0</code>（64 vCPU、VFIO PCI、Nitro Sandboxes 与 Linux 6.18+ 修复）、Kata、gVisor 与 Wasm/V8 均须常态化修补 CVE、默认拒出网，并依 <code>arXiv:2612.41217</code> 在宿主机侧实施容器外网络/下载会话录审，消除瞬态脚本盲区。</li>',
    '  </ul>',
    '</div>',

    '<h3 id="c3-questions">思考题</h3>',
    '<div class="thought-questions">',
    '  <ol>',
    '    <li>',
    '      <span class="badge-diff">★☆☆</span> <strong>MCP 2026 无状态 MRTR 跨副本安全设计：</strong>在 <code>SEP-2322</code> MRTR 流程中，服务端把续传状态打包成 <code>requestState</code> 交给客户端保管再由任意副本 B 接续。如果开发者偷懒直接用明文 Base64 JSON 编码 <code>requestState</code> 而不加签名和主体校验，会引发哪两种严重安全漏洞？',
    '      <details>',
    '        <summary>查看参考思路</summary>',
    '        <div>',
    '          <p>第一是<strong>参数篡改越权</strong>：恶意客户端可在审批通过后自行解码 Base64，把原批准的 <code>amount_cents: 500</code> 改成 <code>50000000</code> 再发回副本 B 直接执行；第二是<strong>跨用户劫持与重放攻击</strong>：若未在签名载荷内绑定用户主体 <code>sub</code>、短过期时间 <code>exp</code> 与一次性 <code>jti</code>，攻击者可以截取他人的合法 <code>requestState</code> 或反复重放同一已批准令牌无限次触发扣款/删库。因此 <code>requestState</code> 必须使用 AEAD/HMAC 完整性保护并绑定 <code>(sub, exp, jti)</code>。</p>',
    '        </div>',
    '      </details>',
    '    </li>',
    '    <li>',
    '      <span class="badge-diff">★★☆</span> <strong>RFC 8707 Confused Deputy 攻防推演：</strong>某企业 Host 同时接入了内部“代码文档 MCP”与“生产发版 MCP”，两者共用同一个企业 IdP。请说明为何仅靠 OAuth 2.1 + PKCE（RFC 7636）仍挡不住文档 MCP 沦陷后的横向攻击，而加上 RFC 8707 后为什么能在验证层 100% 拦截？',
    '      <details>',
    '        <summary>查看参考思路</summary>',
    '        <div>',
    '          <p>PKCE（RFC 7636）防范的是授权码在重定向回客户端途中的截获，却不限制颁发后的 Access Token 能访问哪台后端资源服务器。如果两台 MCP 接受同一个宽泛受众的 Token，文档 MCP 一旦被攻破（或本身恶意），就能直接把收到的 Bearer Token 原封不动转发给生产发版 MCP 执行越权部署。引入 <strong>RFC 8707 Resource Indicators</strong> 后，Host 为文档 MCP 换取令牌时必须声明 <code>resource=https://mcp.docs.internal/mcp</code>，令牌内 <code>aud</code> 被死锁在文档服务；发版 MCP 收到该令牌时检验 <code>aud != https://mcp.deploy.internal/mcp</code>，在验签层即直接 <code>401</code> 拒收。</p>',
    '        </div>',
    '      </details>',
    '    </li>',
    '    <li>',
    '      <span class="badge-diff">★★☆</span> <strong>五级沙箱架构选型实战：</strong>三家团队需要分别搭建沙箱：（A）在标准不支持嵌套 KVM 的公有云 K8s 集群上跑多租户 Python 数据分析；（B）自持裸金属集群跑需频繁回滚的复杂 C++/Rust 仓库编码 Agent；（C）在边缘节点以 <code>&lt;10 ms</code> 冷启执行用户上传的轻量数据格式化插件。请为 A、B、C 分别给出沙箱选型及核心依据。',
    '      <details>',
    '        <summary>查看参考思路</summary>',
    '        <div>',
    '          <p>（A）选 <strong>gVisor（Sentry + Gofer）</strong>：因无 KVM 硬件接口无法启动 Firecracker/Kata，但绝不可退回裸 Docker；gVisor 凭 Go 用户态内核提供强隔离且原生兼容普通 K8s 节点。（B）选 <strong>Firecracker MicroVM + UFFD 热快照</strong>：C++/Rust 编译需完整原生 Linux ELF 与高磁盘 I/O（gVisor 损耗过大），裸金属具备 KVM，<code>&lt;50 ms</code> 内存快照恢复能高效支撑多步测试回滚，且每台开销 <code>&lt;5 MiB</code>。（C）选 <strong>Wasm (WASI / Wasmtime) 或 V8 Isolates</strong>：只有 Tier 5 能把冷启压进 <code>&lt;5 ms</code>，且能力导入模型天然适合无需原生 Linux 系统调用的轻量纯计算插件。</p>',
    '        </div>',
    '      </details>',
    '    </li>',
    '    <li>',
    '      <span class="badge-diff">★★★</span> <strong>MCP 与 A2A v1.0 协同拓扑设计：</strong>跨国集团总部的“合规审查主控 Agent”需要委托欧洲子公司独立的“税务专家 Agent”完成耗时 25 分钟的季度审计，同时总部主控自身还要读取本地只读财务数据库。请画出数据流分工：哪段链路用 MCP？哪段用 A2A v1.0？长耗时 25 分钟的审计如何避免 HTTP 超时？',
    '      <details>',
    '        <summary>查看参考思路</summary>',
    '        <div>',
    '          <p>总部主控读取本地只读财务数据库属于“单 Agent 挂载确定性数据源”，使用 <strong>MCP 纵向协议</strong>（配只读 OAuth scope 与 RFC 8707 绑定）；总部主控委托欧洲子公司不透明的税务专家 Agent 跨越了组织边界与数据主权，应使用 <strong>A2A v1.0 横向协议</strong>——先拉取 <code>/.well-known/agent-card.json</code> 发现审计技能与鉴权要求，再提交有状态 <code>Task</code>（欧洲税务 Agent 内部私自通过其本地 MCP 访问欧洲税法库与计算沙箱，绝不向总部暴露细节）。针对 25 分钟长耗时，A2A 客户端在创建 <code>Task</code> 时注册 <code>pushNotificationConfig</code> Webhook 回调并让主控工作流挂起休眠（配合 C1 Durable Execution），任务完结后由欧洲服务端主动推送 <code>completed</code> 状态与不可变结构化 <code>Artifact</code>，彻底消除长连接超时风险。</p>',
    '        </div>',
    '      </details>',
    '    </li>',
    '  </ol>',
    '</div>',

    '<h3 id="c3-refs">参考文献</h3>',
    '<ol class="ref-list">',
    '  <li><span class="ref-venue">MCP Spec 2025</span> <strong>Model Context Protocol.</strong> <em>MCP 2025-11-25 Specification: Streamable HTTP Transports &amp; Changelog</em>. <a href="https://modelcontextprotocol.io/specification/2025-11-25/basic/transports" target="_blank" rel="noopener noreferrer">transports</a> · <a href="https://modelcontextprotocol.io/specification/2025-11-25/changelog" target="_blank" rel="noopener noreferrer">changelog</a> — 存量生产基线（<code>Mcp-Session-Id</code>、<code>SEP-835/991/1036/1330/1577/1686</code>）。</li>',
    '  <li><span class="ref-venue">MCP Release 2026</span> <strong>Model Context Protocol.</strong> <em>The 2026-07-28 Modern Stateless Specification, Extensions &amp; Changelog</em> (<code>SEP-2567/2575/2322/2243/2549/414/2663</code>, MCP Apps). <a href="https://blog.modelcontextprotocol.io/posts/2026-07-28/" target="_blank" rel="noopener noreferrer">blog 2026-07-28</a> · <a href="https://modelcontextprotocol.io/specification/2026-07-28/changelog" target="_blank" rel="noopener noreferrer">changelog</a> · <a href="https://modelcontextprotocol.io/extensions/apps/overview" target="_blank" rel="noopener noreferrer">MCP Apps</a> — 无状态核心、MRTR、头路由、缓存提示与官方扩展体系。</li>',
    '  <li><span class="ref-venue">MCP Roadmap 2026-11</span> <strong>Model Context Protocol.</strong> <em>A More Predictable Release Cycle (<code>SEP-3398</code>) &amp; Roadmap</em> (2026-11-11 / 11-16). <a href="https://blog.modelcontextprotocol.io/posts/mcp-release-cycle/" target="_blank" rel="noopener noreferrer">release-cycle</a> · <a href="https://modelcontextprotocol.io/development/roadmap" target="_blank" rel="noopener noreferrer">roadmap</a> · <a href="https://modelcontextprotocol.io/specification/2026-07-28/basic/versioning" target="_blank" rel="noopener noreferrer">versioning</a> — 半年发布周期（下一版 <code>2027-03-30</code>）、HTTP/2 over stdio、DPoP 与工作负载身份规划。</li>',
    '  <li><span class="ref-venue">MCP Security 2026</span> <strong>Model Context Protocol.</strong> <em>Authorization &amp; OAuth 2.1 Security Considerations</em> (PKCE, RFC 9728, RFC 8707, RFC 9207) &amp; <strong>MCP Reference Servers <code>v2.7.0–v2.9.0</code></strong> (2026-12-05 ~ 12-18). <a href="https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization/security-considerations" target="_blank" rel="noopener noreferrer">authorization/security-considerations</a> · <a href="https://github.com/modelcontextprotocol/servers/releases" target="_blank" rel="noopener noreferrer">servers releases</a> — RFC 8707/9207、32 项参考服务端公告、<code>mcp-server-git</code> 可信仓库模型与 npm CalVer&rarr;SemVer 陷阱。</li>',
    '  <li><span class="ref-venue">Invariant Labs &amp; arXiv</span> <strong>MCP Security Audits &amp; Scanners:</strong> <em>MCP-Scan</em> (<a href="https://invariantlabs.ai/blog/introducing-mcp-scan" target="_blank" rel="noopener noreferrer">Invariant Labs</a>) · <em>MCPXKIT / Systematic Analysis</em> (<a href="https://arxiv.org/abs/2508.12538" target="_blank" rel="noopener noreferrer">arXiv:2508.12538</a>) · <em>Empirical MCP Server Security</em> (<a href="https://arxiv.org/abs/2509.24272" target="_blank" rel="noopener noreferrer">arXiv:2509.24272</a>) · <strong>NVIDIA</strong> <em>SkillSpector</em> (<a href="https://arxiv.org/abs/2612.38115" target="_blank" rel="noopener noreferrer">arXiv:2612.38115</a>) · <strong>Snyk</strong> <em>pymilvus 3.0.6 Stealer</em> (<a href="https://snyk.io/blog/pymilvus-pypi-compromise-credential-stealer/" target="_blank" rel="noopener noreferrer">2026-12-22</a>)。</li>',
    '  <li><span class="ref-venue">MCP Extension 2026</span> <strong>Skills Over MCP Working Group &amp; Anthropic.</strong> <em>Skills over MCP (<code>SEP-2640</code> / <code>io.modelcontextprotocol/skills</code>) Public Beta</em> (Claude Code <code>server:skill</code>, VS Code, FastMCP 4.2, 2026-11). <a href="https://modelcontextprotocol.io/seps/2640-skills-extension" target="_blank" rel="noopener noreferrer">SEP-2640 Spec</a> · <a href="https://github.com/modelcontextprotocol/ext-skills" target="_blank" rel="noopener noreferrer">ext-skills Repo</a> · <a href="https://code.claude.com/docs/en/skills" target="_blank" rel="noopener noreferrer">Claude Code Skills Docs</a> — 远端技能清单 SHA-256 固定、版本审批与安全剥离规范。</li>',
    '  <li><span class="ref-venue">AAIF / LF 2026-10~12</span> <strong>Agentic AI Foundation (Linux Foundation) &amp; OpenSandbox.</strong> <em>Four New Projects</em> (2026-10-22, <a href="https://aaif.io/news/agentic-ai-foundation-announces-four-new-projects" target="_blank" rel="noopener noreferrer">aaif.io</a>) · <strong>OpenSandbox <code>v1.3.1 / v1.3.2-rc.3</code></strong> (2026-12-14/27, <a href="https://github.com/opensandbox-group/OpenSandbox/releases" target="_blank" rel="noopener noreferrer">releases</a>) · <a href="https://agents.md/" target="_blank" rel="noopener noreferrer">agents.md</a> — 开放智能体十项目栈、RootfsOnly <code>1.0 ms</code> 预刷盘、ES512 JWT/JWKS 凭证库与 <code>opensandbox-mcp</code>。</li>',
    '  <li><span class="ref-venue">Linux Foundation</span> <strong>A2A Project.</strong> <em>Agent2Agent (A2A) Protocol v1.0 Specification, What&rsquo;s New &amp; Release Announcement</em> (2026-03-12). <a href="https://a2a-protocol.org/latest/specification/" target="_blank" rel="noopener noreferrer">specification</a> · <a href="https://a2a-protocol.org/latest/whats-new-v1/" target="_blank" rel="noopener noreferrer">whats-new-v1</a> · <a href="https://github.com/a2aproject/A2A/blob/main/docs/blog/posts/announcing-1.0.md" target="_blank" rel="noopener noreferrer">announcing-1.0</a> — Signed Agent Cards、<code>v0.3+v1.0</code> 双通告、Task 状态机与三协议绑定。</li>',
    '  <li><span class="ref-venue">NSDI 2020 &amp; 2026 Releases/CVEs</span> <strong>Firecracker &amp; Ephemeral Sandbox Security:</strong> <em>Firecracker</em> (<a href="https://files.usenix.org/s3fs-public/cdn/nsdi20-paper-agache.pdf" target="_blank" rel="noopener noreferrer">NSDI 2020</a> · <a href="https://github.com/firecracker-microvm/firecracker/releases" target="_blank" rel="noopener noreferrer">v1.18.0/v1.19.0 Releases</a>) · <em>AWS <code>CVE-2026-122192</code></em> (<a href="https://aws.amazon.com/security/security-bulletins/2026-169-aws/" target="_blank" rel="noopener noreferrer">2026-11-04</a>) · <em>NVD <code>CVE-2026-5747</code></em> (<a href="https://nvd.nist.gov/vuln/detail/CVE-2026-5747" target="_blank" rel="noopener noreferrer">2026-04-07</a>) · <strong>Igor Santos-Grueiro</strong> <em>What You Don&rsquo;t See Is What You Run</em> (2026-12-24, <a href="https://arxiv.org/abs/2612.41217" target="_blank" rel="noopener noreferrer">arXiv:2612.41217</a>) — VFIO PCI/64 vCPU/Nitro Sandboxes 与瞬态脚本容器外录审。</li>',
    '  <li><span class="ref-venue">开源专著 2026</span> <strong>李博杰.</strong> 《深入理解 AI Agent：设计原理与工程实践》（v3.0/v3.1, 111 实验, Apache-2.0, 2026）. <a href="https://github.com/bojieli/ai-agent-book" target="_blank" rel="noopener noreferrer">github.com/bojieli/ai-agent-book</a> · <a href="https://bojieli.github.io/ai-agent-book/astro/" target="_blank" rel="noopener noreferrer">在线阅读</a> — 工具互操作协议边界与隔离沙箱设计体系。</li>',
    '</ol>'
  ].join('\n');

  guide.registerChapters([
    {
      id: 'c1',
      track: 'agent',
      code: 'C1',
      title: 'Agent 运行时、Harness 工程、思考块协议与约束解码',
      subtitle: 'Agent Runtime, Harness Engineering, Thinking Protocols & Constrained Decoding',
      difficulty: 2,
      readMinutes: 28,
      roles: ['Agent 系统工程师', 'AI Infra / 系统工程师'],
      prerequisites: [
        { label: 'C7 · LLM API 与 50 行 Agent 入门', href: '#c7' },
        { label: 'F1 · 分词、Chat Template 与采样', href: '#f1' },
        { label: 'A3 · 推理引擎解码与前缀缓存', href: '#a3' }
      ],
      keyTakeaways: [
        '生产级智能体遵循 Agent = Model + Harness，五大设计模式贯穿全轨；Scaffold Effect（arXiv:2607.22585，40×）、11 脚手架源码解剖（arXiv:2609.00006）与 HarnessTax（arXiv:2612.05657，最高 5.1× 成本差）共同证实 Harness 是决定成本与稳定性的头号杠杆',
        '多厂商 Interleaved Thinking 线协议差异极大：同回合内必须原样透传 Claude signature / redacted_thinking（Opus/Sonnet 5.6 默认常开 Adaptive Thinking 且跨模型继承思考块）、Gemini 3/4 thoughtSignature（缺省即 4xx）、DeepSeek reasoning_content（V4.1-Flash-1214 新增原生并行工具调用，缺省仍 400）与 OpenAI encrypted_content',
        '三代约束解码演进至 XGrammar（<1% 上下文相关词表、<40 µs/tok）、LLGuidance 惰性 Earley 及 XGrammar-2（TagDispatch 途中切换 + ~10 ms JIT），在 15 步轨迹上可将 pass^5 从 12.03% 提升 1.83× 至 21.98%',
        '长程写副作用必须以 Durable Execution（Temporal / DBOS / Restate，注意 51,200 事件上限转 Continue-As-New）叠加 SagaLLM 预注册补偿铁律取代框架 Checkpointer，彻底闭合崩溃孤儿与双扣窗口'
      ],
      html: c1Html
    },
    {
      id: 'c2',
      track: 'agent',
      code: 'C2',
      title: '上下文工程、KV-Cache 经济学、Skills 与记忆架构',
      subtitle: 'Context Engineering, KV-Cache Economics, Skills & Memory Systems',
      difficulty: 2,
      readMinutes: 30,
      roles: ['Agent 系统工程师', 'AI Infra / 系统工程师'],
      prerequisites: [
        '理解 C1 Agent 核心循环、只增不改原则与约束解码掩码',
        '建议先阅读 A3 KV-Cache 显存机制与 RadixAttention 前缀复用'
      ],
      keyTakeaways: [
        'Chroma Context Rot（18 个前沿模型）证明上下文窗口是总量守恒的有限注意力预算，高相似度语义干扰物的破坏远大于随机噪声',
        '三大云厂商已收敛至 1.25× 缓存写附加费（Anthropic 5m、OpenAI GPT-5.6+/6.x 及 Gemini 4 自 2027-01-12 起）；在 20 轮 485k 基准中破坏前缀将引发 5.83× 账单与 12.60× 线性 Prefill（8.94× 因果注意力）雪崩',
        '分层压缩须兼顾缓存经济性：LazySweep（arXiv:2612.28038）证实逐轮急切清空旧工具结果反增 1.6–2.3× 输入账单，须配合延迟清扫、子代理降噪 96.25% 与 CliffCompaction（只截断丢弃不改写、丢弃旧压缩段防漂移）；Agent Skills 防线已由 CSA 审计延伸至 2026-12 skills.sh LeaderboardCoup 实网投毒与 NVIDIA SkillSpector（arXiv:2612.38115）',
        '长期记忆选型须审慎对待厂商自报指标（如 Mem0 LOCOMO 1.44 s、Zep LongMemEval 71.2%）并防范 MemConflict 与 Dreaming 爆炸半径；Graphiti v1.0.1（强制 group_id/group_ids 隔离 #2178）与 MCP Server v2.0.0（/mcp/ Streamable HTTP）及 Letta 迁至 letta-code 体现了多租户硬隔离与双时态审计的收敛趋势'
      ],
      html: c2Html
    },
    {
      id: 'c3',
      track: 'agent',
      code: 'C3',
      title: '互操作协议（MCP 2025→2026 / A2A v1.0）与执行沙箱隔离',
      subtitle: 'Interoperability Protocols (MCP / A2A v1.0) & Execution Sandboxes',
      difficulty: 3,
      readMinutes: 28,
      roles: ['Agent 系统工程师', 'AI Infra / 系统工程师'],
      prerequisites: [
        '掌握 C1 工具调用协议、JSON-RPC 2.0 与 HTTP / OAuth 2.1 基础',
        '了解 Linux 容器隔离原语（namespaces / cgroups / seccomp）与 KVM 虚拟化基础'
      ],
      keyTakeaways: [
        'MCP（纵向 Agent↔Tools/Data，N×M→N+M）与 Linux Foundation A2A v1.0（横向不透明智能体协作，含 Signed Agent Cards 与 v0.3+v1.0 双通告）正交互补；AAIF 10 项开放项目中的 OpenSandbox v1.3.1/1.3.2-rc.3 已落地 1.0 ms RootfsOnly 预刷盘与 ES512 JWT/JWKS 凭证库',
        'MCP 2026-07-28 通过 SEP-2567/2575/2322 迈入无状态 MRTR 时代，并引入 SEP-2243 头路由、SEP-2549 缓存提示、SEP-414 追踪透传、SEP-2663 Tasks 与 MCP Apps，同时经 SEP-3398 转入半年固定发布周期（下一版 2027-03-30）',
        'MCP OAuth 2.1 强制 PKCE + RFC 9728 + RFC 8707 aud 绑定 + RFC 9207 签发者校验；modelcontextprotocol/servers v2.7–v2.9（32 项公告、mcp-server-git 可信仓库模型与 npm CalVer→SemVer 升级陷阱）要求叠加 SHA-256 钉扎、锁哈希与 MCP-Scan / SkillSpector',
        '五级沙箱严禁裸 Docker 承载多租户不可信代码：Firecracker v1.19.0（64 vCPU、VFIO PCI、Nitro Sandboxes、Linux 6.18+ 恢复修复）与 gVisor 均须常态化修补 CVE、默认拒出网并按 arXiv:2612.41217 实施容器外网络/下载会话录审'
      ],
      html: c3Html
    }
  ]);
})(typeof window !== 'undefined' ? window : globalThis);
