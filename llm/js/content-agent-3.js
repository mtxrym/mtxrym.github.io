/* ==========================================================================
   LLM Engineering Guide v3 — Track C (Agent Engineering) Part 3: C7, C8
   Registers 'c7', 'c8' on window.LLMGuide
   ========================================================================== */
(function (global) {
  'use strict';

  var guide = global.LLMGuide;
  if (!guide || typeof guide.registerChapters !== 'function') return;

  /* ------------------------------------------------------------------------
     Chapter C7: LLM 应用入门、50 行可运行 Agent 与生产级 RAG 工程
     ------------------------------------------------------------------------ */
  var c7Html = [
    '<div class="reading-guide">',
    '  <p class="reading-guide-title">阅读指引 · 本章定位与阅读策略</p>',
    '  <ul>',
    '    <li><strong>适用角色与难度：</strong><span class="role-chip">后端 / 全栈转大模型</span> <span class="role-chip">Agent 系统工程师</span> <span class="role-chip">AI Infra / 系统工程师</span> · <span class="badge-diff">★☆☆</span> · 预计 26 分钟</li>',
    '    <li><strong>前置知识：</strong>已完成 <a class="cross-link" href="#f1">↗ F1 · 分词与解码采样</a> 与 <a class="cross-link" href="#f3">↗ F3 · 首个 LLM API 调用</a>，熟悉常规 REST/JSON 与异步 HTTP 开发即可。</li>',
    '    <li><strong>学习目标：</strong>彻底吃透 LLM API 的 <code>messages / tools / finish_reason / SSE</code> 线协议与结构化输出；脱离重型框架手写 <strong>55 行零 Mock 可运行 ReAct Agent</strong>（衔接 <a class="cross-link" href="#c1">↗ C1 Harness</a> 与 <a class="cross-link" href="#labs/react-stepper">↗ Lab 10 Scenario 0</a>）；从文档版面解析、分块、Embedding/ColBERT/Cross-Encoder、HNSW 索引、多租户 ACL 权限过滤到 RAGAS 双端评测，系统掌握生产级 RAG 工程全链路（内嵌 <a class="cross-link" href="#labs/lab-rag">↗ Lab 11</a>）。</li>',
    '  </ul>',
    '</div>',

    '<div class="problem-opener">',
    '  <div class="problem-opener-label">OPENING ENGINEERING PUZZLE · 从“调通一次 ChatGPT”到上线两个真实交付物，为何 90% 的 5 分钟 Demo 首日翻车？</div>',
    '  <p><strong>真实落地困境：</strong>你已经用 Python 调通了第一次 LLM Chat API，业务负责人随手丢来两项一周内上线的需求：（1）做一个接入内部订单与退款计算接口的客服助手，要求返回严格 JSON 且前端逐字流式渲染；（2）针对公司内部 <strong><code>10,000</code> 份 PDF 制度文档、Confluence 维基与代码仓库</strong> 搭一套企业知识问答系统。团队照着网上“5 分钟 LangChain RAG 教程”拼出原型，内测当天就连续踩中四颗深水炸弹：</p>',
    '  <ul>',
    '    <li><strong>流式工具调用随机 JSON 崩溃：</strong>开启 <code>stream=True</code> 后，前端偶尔直接抛出 <code>JSONDecodeError</code>——因为代码对单个 SSE 分片直接 <code>json.loads()</code>，不知道厂商把 <code>function.arguments</code> 切成了十几段零散字符串按 <code>index</code> 增量推送。</li>',
    '    <li><strong>加了“请一步步思考”后反而更慢更笨：</strong>给原生推理模型（o3 / Claude Adaptive Thinking / DeepSeek 思考模式）硬套旧版 Prompt 模板塞进显式 CoT，输出延迟翻倍、成本暴涨，且推理路径与原生 RL 轨迹打架导致准确率反降。</li>',
    '    <li><strong>PDF 表格切碎 + 越权泄密：</strong>用 <code>pypdf</code> 硬拆两栏财报 PDF，表头和数字彻底错位；更危险的是实习生问“高管季度奖金方案”，纯向量检索直接把财务机密文档召回并喂给模型总结——因为系统只在 Prompt 里写了“不要泄露机密”，却未在检索层做强 ACL 过滤。</li>',
    '    <li><strong>10,000 份文档算错账单与架构：</strong>另一组只有 30 份核心合同（共 <code>120K</code> tokens）却硬上向量库，切块把交叉引用条款切得支离破碎；而把 <code>10,000</code> 份文档（<code>~40M</code> tokens）直接全塞长上下文又根本装不下——<strong>长上下文 Prompt Caching、传统 RAG、Contextual Hybrid RAG 与 <code>ripgrep</code> CLI 到底该怎么选？</strong></li>',
    '  </ul>',
    '  <p><strong>核心追问：</strong>如何不依赖任何黑盒重框架，用 55 行透明可控的代码写出生产可用的 Agent 核心循环，再一步步把脆弱的“玩具 RAG”升级为带版面解析、选择率安全过滤、混合精排、ACL 强隔离与解耦评测的工业级知识检索系统？</p>',
    '</div>',

    '<h2 id="c7-api-prompt-structured">一、LLM API 协议、Prompt 工程与结构化输出 101</h2>',
    '<p>几乎所有现代大模型云 API（OpenAI、Anthropic、Gemini、DeepSeek、阿里云/火山引擎）与本地引擎（vLLM、SGLang、<code>llama-server</code>）都收敛到了同一套基于 HTTP JSON 的多轮消息协议。把这套线协议的每个字段吃透，是摆脱框架黑盒、写出高可靠 Agent 的第一步。</p>',

    '<h3 id="c7-messages-wire">1. <code>messages</code> 角色往返、<code>tools</code> Schema 与 <code>finish_reason</code> 状态机</h3>',
    '<p>LLM 推理接口本身是<strong>完全无状态（Stateless）</strong>的：服务端不会替你记住上一轮聊了什么，每一次调用都必须由你的应用代码把完整历史 <code>messages</code> 数组连同 <code>tools</code> 定义一并发送。一次标准的工具调用往返严格包含四个角色：</p>',
    '<ol>',
    '  <li><strong><code>system</code>（或 OpenAI <code>developer</code>）：</strong>定义角色定位、行为红线、拒答边界与输出格式，位于前缀最顶端；为了保护 <a class="cross-link" href="#c2/kv-cache">↗ C2 前缀缓存</a>，严禁在其中写入秒级变化的时间戳或随机 Request ID。</li>',
    '  <li><strong><code>user</code>：</strong>用户的自然语言输入（或带 XML 分隔标签的外部检索上下文）。</li>',
    '  <li><strong><code>assistant</code>（携带 <code>tool_calls</code>）：</strong>当模型判断需要外部数据或动作时，不直接给最终答案，而是返回 <code>tool_calls</code> 列表，每项包含唯一 <code>id</code>（如 <code>call_9f2a</code>）、<code>type: "function"</code>、<code>function.name</code> 与 JSON 序列化字符串 <code>function.arguments</code>。</li>',
    '  <li><strong><code>tool</code>（严格配对 <code>tool_call_id</code>）：</strong>你的业务代码在本地执行函数后，必须为<strong>每一个</strong> <code>tool_call.id</code> 追加一条 <code>{"role": "tool", "tool_call_id": "call_9f2a", "content": "..."}</code> 消息，再发起下一次请求。漏回任意一个 ID、或顺序/格式错配，主流厂商 API 都会直接返回 <strong>HTTP 400</strong>。</li>',
    '</ol>',

    '<p><strong><code>tools</code> JSON Schema 编写四条工程铁律：</strong>模型看不到你的 Python 函数实现，它能读到的唯一接口文档就是你传给它的 JSON Schema。（1）<code>description</code> 必须写清<strong>何时该用、何时不该用</strong>以及返回值语义；（2）参数名中固化不可歧义的量纲与格式（如 <code>amount_cents: integer</code>、<code>start_date: "YYYY-MM-DD"</code>，杜绝模糊的 <code>amount: number</code>，详见 <a class="cross-link" href="#c1/c1-tool-wire-protocol">↗ C1 参数保真契约</a>）；（3）有限取值强制使用 <code>enum</code>；（4）开启严格模式时显式声明 <code>"additionalProperties": false</code> 并将所有字段列入 <code>required</code>（可空字段用 <code>["string", "null"]</code>）。</p>',

    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr><th scope="col"><code>finish_reason</code><br>(Anthropic <code>stop_reason</code>)</th><th scope="col">真实物理含义</th><th scope="col">应用代码必须执行的确定性分支</th></tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong><code>stop</code></strong><br>(<code>end_turn</code> / <code>stop_sequence</code>)</td><td>模型自然吐出 EOS 结束符或命中自定义停用词，本轮回答完整结束</td><td>将 <code>assistant.content</code> 呈现给用户并写入会话数据库，退出当前 Agent 循环</td></tr>',
    '      <tr><td><strong><code>tool_calls</code></strong><br>(<code>tool_use</code>)</td><td>模型暂停生成自然语言，请求宿主执行一个或多个外部工具</td><td>先完整拼齐所有 <code>tool_calls</code>，逐个做 <code>json.loads</code> 与业务参数校验，执行后按 <code>tool_call_id</code> 全部回填再循环</td></tr>',
    '      <tr><td><strong><code>length</code></strong><br>(<code>max_tokens</code>)</td><td>输出触达 <code>max_tokens</code> 硬上限被强行腰斩——<strong>JSON 或代码极可能半截断裂！</strong></td><td><strong>绝不可直接解析半截 JSON 或当成正常回答落盘！</strong>应调大输出配额、提示续写、或向用户明确告警截断</td></tr>',
    '      <tr><td><strong><code>content_filter</code></strong><br>(<code>refusal</code>)</td><td>命中上游厂商安全策略审查或模型主动拒绝（结构化输出场景见 <code>message.refusal</code>）</td><td>记录合规审计日志，向用户返回友好兜底提示，禁止盲目原样重试引发账号风控</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',

    '<p><strong>流式 SSE（Server-Sent Events）增量拼接工具参数：</strong>启用 <code>stream=True</code> 后，服务端按 <code>Content-Type: text/event-stream</code> 逐帧推送 <code>data: {"choices":[{"delta":...}]}\n\n</code>，末尾以 <code>data: [DONE]</code> 收束。普通聊天只需把 <code>delta.content</code> 直接吐给前端；但遇到工具调用时，模型会把单个 JSON 参数拆成数十个碎片——首帧给出 <code>index: 0, id: "call_1", function.name: "get_order", function.arguments: ""</code>，后续帧只有 <code>index: 0, function.arguments: "{\\"ord"</code>、<code>"er_id\\":\\"A1\\"}"</code>。正确做法是在内存里按 <strong><code>index</code> 建字典累积器</strong>逐片拼接字符串，<strong>直到收到 <code>finish_reason == "tool_calls"</code> 后才统一做 <code>json.loads()</code></strong>（见下文第四节完整代码）。</p>',
    '<p><strong>并发工具调用、观测截断与错误分层三项生产纪律：</strong>当业务从单步 Demo 走向真实客服与知识查询接口时，还必须在工具往返层立住三条硬规范：（1）<strong>只读并发与严格全量回填</strong>：现代模型常在单轮 <code>assistant</code> 消息里并发抛出多个独立只读调用（如同时查订单、查物流、查退换政策），宿主代码可用 <code>asyncio.gather</code> 并发执行以压缩端到端延迟，但必须把全部 <code>tool_call_id</code> 的结果齐备回填后才能发起下一轮请求；（2）<strong>工具观测硬截断与指针分页</strong>：严禁把下游接口返回的 <code>150 KB</code> 原始 JSON 整包塞进 <code>role="tool"</code>——单条超大观测会立刻撑爆上下文并引发注意力稀释，生产做法是将单次工具输出硬封顶在 <code>4–8 KB</code>（约 <code>1,000–1,500</code> tokens），仅回传核心结构化字段并附带 <code>truncated: true</code> 与 <code>next_cursor / artifact_id</code> 供模型按需翻页；（3）<strong>传输异常与语义异常分流</strong>：上游 <code>HTTP 429 / 502 / 504</code> 或网络超时属于瞬态传输故障，应由宿主透明执行指数退避重试而不污染对话历史；而 <code>JSONDecodeError</code>、未知工具名或业务校验失败属于语义错误，应打包为可读字段级错误 JSON 回传给模型在一轮内自修复。</p>',

    '<h3 id="c7-decoding-prompt-structured">2. Agent 解码参数调优、Prompt 工程范式与 API 结构化输出</h3>',
    '<p>承接 <a class="cross-link" href="#f1">↗ F1 解码采样原理</a>，在 Agent 工具调用与企业 RAG 场景里，解码超参的目标不是“文采飞扬”，而是<strong>低方差、高忠实度与格式确定性</strong>：</p>',

    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr><th scope="col">解码 / 调用参数</th><th scope="col">推荐工程取值</th><th scope="col">关键作用与避坑要点</th></tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong><code>temperature</code></strong></td><td>工具调用 / RAG 抽取：<strong><code>0.0–0.2</code></strong><br>创意改写 / 头脑风暴：<code>0.6–0.8</code></td><td>压低尾部噪声 Token 采样概率，减少参数拼错与事实幻觉；注意即便 <code>temperature=0</code>，GPU 浮点非结合律与 MoE 批调度仍可能导致微小非确定性</td></tr>',
    '      <tr><td><strong><code>top_p</code></strong></td><td>保持默认 <strong><code>1.0</code></strong>（若已调 <code>temperature</code>）</td><td>OpenAI/Anthropic 均建议<strong>只调 <code>temperature</code> 或 <code>top_p</code> 之一</strong>，双重截断会让采样分布难以预测</td></tr>',
    '      <tr><td><strong><code>seed</code></strong></td><td>回归评测固定整数（如 <code>42</code>）</td><td>尽力复现同一批评测轨迹，需同步记录响应体 <code>system_fingerprint</code> 排查上游静默权重变更</td></tr>',
    '      <tr><td><strong><code>tool_choice</code></strong></td><td><code>"auto"</code>（默认） / <code>"required"</code> / <code>"none"</code> / 强制指定函数</td><td>强制首步必查库用 <code>"required"</code>；达到 <code>max_steps - 1</code> 步收尾总结时切 <code>"none"</code> 迫使模型产出最终自然语言答复</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',

    '<p><strong>现代 Prompt Engineering 的四段式工程结构：</strong>告别玄学“催眠词”（如“给你 200 美元小费”），生产级 System Prompt 应像接口规范一样清晰分层：（1）<strong>角色与任务边界</strong>（明确只处理哪类业务）；（2）<strong>硬性规则与工具策略</strong>（例如金额以分为单位、写操作前必先查余额）；（3）<strong>XML 结构化定界符</strong>（用 <code>&lt;retrieved_docs&gt;&lt;doc id="D1"&gt;...&lt;/doc&gt;&lt;/retrieved_docs&gt;</code> 与 <code>&lt;user_query&gt;</code> 物理隔开系统指令与不可信外部文本，降低提示词注入混淆风险）；（4）<strong>显式拒答与引用契约</strong>（“若检索片段不包含答案，直接回复当前知识库未覆盖并说明已检索范围，严禁凭记忆编造”）。</p>',
    '<ul>',
    '  <li><strong>Few-Shot 的适用边界：</strong>在轻量/中等模型做严格格式抽取、领域专有分类边界或特定风格对齐时，给出 <strong>2–5 个覆盖边界案例与拒答样例的 Few-Shot</strong> 往往立竿见影；但在强指令模型上堆砌 15+ 冗长样例既浪费输入 Token，还容易让模型死记样例里的过时字段而无视新 Schema。</li>',
    '  <li><strong>为何给原生推理模型硬加显式 CoT 会适得其反：</strong>OpenAI o3 / GPT-6 系列、Claude 5.6 Adaptive Thinking、DeepSeek-R1/V4.1 等原生推理模型已在 RLVR 后训练中内化了长思维链（<a class="cross-link" href="#b4">↗ B4</a>）。如果你在 System Prompt 里继续强行要求“请先在正文分步骤写出你的详细思考过程（Let&rsquo;s think step by step）”，不仅会让模型在不可见推理区想完一遍、又在可见正文重复写一遍（<strong>延迟与输出账单双翻倍</strong>），还会干扰 RL 习得的原生反思与回溯策略，反而拉低复杂推理题通过率。对推理模型只需写清<strong>目标、约束条件、工具契约与验收标准</strong>，并合理设置厂商的 <code>reasoning_effort / effort</code> 档位即可。</li>',
    '</ul>',

    '<p><strong>API 级 Structured Output + Pydantic 校验重试：</strong>只要业务要求模型返回固定 JSON（如信息抽取、工单分类、带引用的 RAG 答案），<strong>一律启用 API 原生 <code>response_format: {"type": "json_schema", "json_schema": {"name": "...", "strict": true, "schema": ...}}</code></strong>（底层由 <a class="cross-link" href="#c1/c1-constrained-decoding">↗ C1 约束解码引擎</a> 在 Logit 采样阶段将非法 Token 概率硬置零，确保 100% 语法合法）。但在应用层<strong>仍必须叠加 Pydantic v2 校验</strong>——因为 JSON Schema 只能保证“<code>discount_rate</code> 是浮点数”，而 Pydantic <code>@model_validator</code> 能校验跨字段业务不变量（如“退款金额不得大于原订单实付金额”“引用 ID 必须存在于本次召回列表内”）；一旦校验抛出 <code>ValidationError</code>，把精确字段级错误回传给模型做有界自修复（最多 1–2 次重试）。</p>',

    '<div class="compare-grid">',
    '  <div class="compare-col" data-tone="danger">',
    '    <div class="compare-col-title">✕ 脆弱 Demo 写法：靠提示词祈祷 JSON</div>',
    '    <p>把格式可靠性全押在“请只输出合法 JSON，不要带 ```json 代码块”上。</p>',
    '    <ul>',
    '      <li>偶发多吐一句“好的，以下是结果：”直接令下游 <code>json.loads()</code> 崩盘。</li>',
    '      <li>不检查 <code>finish_reason == "length"</code>，把腰斩半截的 JSON 写入数据库。</li>',
    '      <li>给原生推理模型硬加显式 CoT，白烧 2&times; 输出 Token 且降低精度。</li>',
    '    </ul>',
    '  </div>',
    '  <div class="compare-col" data-tone="ok">',
    '    <div class="compare-col-title">✓ 生产标准写法：Schema 硬约束 + Pydantic 业务门禁</div>',
    '    <p>把语法确定性交给解码层，把语义不变量交给强类型确定性代码。</p>',
    '    <ul>',
    '      <li>启用 <code>response_format: json_schema (strict: true)</code> 物理消灭语法错误。</li>',
    '      <li>先校验 <code>finish_reason</code>，再通过 Pydantic v2 断言业务上下界与引用合法性。</li>',
    '      <li>对推理模型只给清晰约束与验收标准，通过 <code>effort</code> 调节推理深度。</li>',
    '    </ul>',
    '  </div>',
    '</div>',

    '<h2 id="c7-react-50lines">二、零框架 55 行可运行 ReAct Agent 闭环</h2>',
    '<p>许多初学者一进门就被各种“Graph / Chain / Memory / Callback”框架术语吓住，甚至以为写一个 Agent 必须引入十几万行第三方依赖。实际上，正如 <a class="cross-link" href="#c1/c1-model-harness">↗ C1</a> 引用的 11 款生产编码脚手架源码解剖（<code>arXiv:2609.00006</code>）所示——<strong><code>0 / 11</code> 顶级生产 Agent 使用了通用重框架</strong>，因为所有单智能体的内核都只是同一个 <code>while</code> 单循环状态机。</p>',
    '<p>在进入 C1 的多厂商思考块签名、XGrammar-2 与 Durable Execution 之前，你应该亲手写透并跑通这个 <strong>~55 行、零 Mock、无框架依赖</strong> 的 ReAct 核心循环：</p>',

    '<figure class="diagram-figure">',
    '  <div class="diagram-scroll">',
    '    <svg class="tech-diagram" viewBox="0 0 840 420" role="img" aria-label="图 C7-1：55 行零框架 ReAct Agent 单循环状态机，展示 messages 只增不改追加、finish_reason 分支、JSON 异常自修复与 tool_call_id 严格配对">',
    '      <defs>',
    '        <marker id="c7-d1-arrow-data" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-ink)" />',
    '        </marker>',
    '        <marker id="c7-d1-arrow-ctrl" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-line)" />',
    '        </marker>',
    '      </defs>',
    '      <rect x="0" y="0" width="840" height="420" rx="6" fill="var(--diag-bg)" />',

    '      <!-- Shapes Layer -->',
    '      <rect x="20" y="64" width="186" height="104" rx="8" fill="var(--diag-slate)" stroke="var(--diag-slate-stroke)" stroke-width="1.5" />',
    '      <rect x="248" y="64" width="212" height="104" rx="8" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.6" />',
    '      <rect x="502" y="64" width="144" height="104" rx="8" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.6" />',
    '      <rect x="684" y="64" width="136" height="62" rx="8" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.5" />',
    '      <rect x="684" y="138" width="136" height="58" rx="8" fill="var(--diag-coral)" stroke="var(--diag-coral-stroke)" stroke-width="1.5" />',

    '      <!-- Tool Execution & Error Recovery Row -->',
    '      <rect x="444" y="232" width="376" height="122" rx="8" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.6" />',
    '      <rect x="460" y="276" width="166" height="62" rx="6" fill="var(--diag-bg)" stroke="var(--diag-green-stroke)" stroke-width="1.2" />',
    '      <rect x="640" y="276" width="166" height="62" rx="6" fill="var(--diag-coral)" stroke="var(--diag-coral-stroke)" stroke-width="1.2" />',

    '      <!-- Append-Only History Box -->',
    '      <rect x="20" y="232" width="382" height="122" rx="8" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.5" />',
    '      <rect x="34" y="276" width="354" height="62" rx="6" fill="var(--diag-bg)" stroke="var(--diag-amber-stroke)" stroke-width="1.2" />',

    '      <!-- Footer Legend -->',
    '      <rect x="20" y="378" width="800" height="28" rx="5" fill="var(--diag-slate)" stroke="var(--diag-slate-stroke)" stroke-width="1" />',

    '      <!-- Arrows -->',
    '      <line x1="206" y1="116" x2="244" y2="116" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#c7-d1-arrow-data)" />',
    '      <line x1="460" y1="116" x2="498" y2="116" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#c7-d1-arrow-data)" />',
    '      <line x1="646" y1="95" x2="680" y2="95" stroke="var(--diag-ink)" stroke-width="1.9" marker-end="url(#c7-d1-arrow-data)" />',
    '      <path d="M646 140 L664 140 L664 167 L680 167" fill="none" stroke="var(--diag-line)" stroke-width="1.8" stroke-dasharray="5,3" marker-end="url(#c7-d1-arrow-ctrl)" />',
    '      <line x1="574" y1="168" x2="574" y2="228" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#c7-d1-arrow-data)" />',
    '      <line x1="444" y1="294" x2="406" y2="294" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#c7-d1-arrow-data)" />',
    '      <path d="M113 232 L113 172" fill="none" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#c7-d1-arrow-data)" />',

    '      <!-- Text Layer -->',
    '      <text x="420" y="28" text-anchor="middle" font-size="15" font-weight="700" fill="var(--diag-ink)">55 行零框架 ReAct Agent 核心单循环状态机</text>',
    '      <text x="420" y="48" text-anchor="middle" font-size="12" fill="var(--diag-ink-muted)">无任何隐藏框架魔法：只增不改消息数组 + finish_reason 分流 + 错误回传模型自纠 + 步数熔断</text>',

    '      <text x="113" y="92" text-anchor="middle" font-size="13" font-weight="700" fill="var(--diag-ink)">1. 装配消息数组</text>',
    '      <text x="113" y="114" text-anchor="middle" font-size="12" fill="var(--diag-ink)">[system, user, ...]</text>',
    '      <text x="113" y="135" text-anchor="middle" font-size="12" fill="var(--diag-ink-muted)">静态前缀 + tools 定义</text>',
    '      <text x="113" y="155" text-anchor="middle" font-size="12" fill="var(--diag-ink-muted)">step &lt; max_steps 护栏</text>',

    '      <text x="354" y="92" text-anchor="middle" font-size="13" font-weight="700" fill="var(--diag-ink)">2. 调用 LLM Chat API</text>',
    '      <text x="354" y="114" text-anchor="middle" font-size="12" fill="var(--diag-ink)">temperature=0.1 · tools</text>',
    '      <text x="354" y="135" text-anchor="middle" font-size="12" fill="var(--diag-ink-muted)">末步切 tool_choice="none"</text>',
    '      <text x="354" y="155" text-anchor="middle" font-size="12" fill="var(--diag-ink-muted)">将 assistant 原样追加历史</text>',

    '      <text x="574" y="96" text-anchor="middle" font-size="13" font-weight="700" fill="var(--diag-ink)">3. 判别</text>',
    '      <text x="574" y="116" text-anchor="middle" font-size="12.5" font-weight="700" fill="var(--diag-ink)">finish_reason</text>',
    '      <text x="574" y="140" text-anchor="middle" font-size="12" fill="var(--diag-ink-muted)">stop / length /</text>',
    '      <text x="574" y="157" text-anchor="middle" font-size="12" fill="var(--diag-ink-muted)">tool_calls</text>',

    '      <text x="752" y="90" text-anchor="middle" font-size="12.5" font-weight="700" fill="var(--diag-ink)">stop → 完成</text>',
    '      <text x="752" y="111" text-anchor="middle" font-size="12" fill="var(--diag-ink-muted)">返回最终文本</text>',

    '      <text x="752" y="162" text-anchor="middle" font-size="12.5" font-weight="700" fill="var(--diag-ink)">length / filter</text>',
    '      <text x="752" y="182" text-anchor="middle" font-size="12" fill="var(--diag-ink-muted)">显式告警或降级</text>',

    '      <text x="632" y="256" text-anchor="middle" font-size="13" font-weight="700" fill="var(--diag-ink)">4. 工具路由与容错执行（tool_calls 分支）</text>',
    '      <text x="543" y="300" text-anchor="middle" font-size="12" font-weight="700" fill="var(--diag-ink)">正常路径：分发执行</text>',
    '      <text x="543" y="321" text-anchor="middle" font-size="12" fill="var(--diag-ink-muted)">json.loads → 函数调用</text>',
    '      <text x="723" y="300" text-anchor="middle" font-size="12" font-weight="700" fill="var(--diag-ink)">异常路径：错误回传</text>',
    '      <text x="723" y="321" text-anchor="middle" font-size="12" fill="var(--diag-ink-muted)">JSON/Key/业务错返模型自纠</text>',

    '      <text x="211" y="256" text-anchor="middle" font-size="13" font-weight="700" fill="var(--diag-ink)">5. 严格配对回填 tool_call_id（Append-Only）</text>',
    '      <text x="211" y="300" text-anchor="middle" font-size="12" font-weight="600" fill="var(--diag-ink)">{"role":"tool","tool_call_id":tc.id,"content":obs}</text>',
    '      <text x="211" y="322" text-anchor="middle" font-size="12" fill="var(--diag-ink-muted)">每个 tool_call.id 必有且仅有一条 tool 观测 · 超步数强制收束</text>',

    '      <text x="588" y="204" font-size="12" font-weight="600" fill="var(--diag-ink)">tool_calls</text>',
    '      <text x="124" y="206" font-size="12" font-weight="600" fill="var(--diag-ink)">下一轮循环</text>',
    '      <text x="420" y="396" text-anchor="middle" font-size="12" fill="var(--diag-ink-muted)">进阶衔接：实操体验见 Lab 10 Scenario 0；升级至生产级约束解码、思考块签名与 Durable Saga 见 C1</text>',
    '    </svg>',
    '  </div>',
    '  <figcaption class="diagram-caption">图 C7-1：零框架 55 行 ReAct Agent 核心状态机。把 <code>json.loads</code> 异常与工具报错作为合法 <code>role="tool"</code> 观测回传给模型，而不是让主进程崩溃，是入门代码跃迁到工程可用的第一条分水岭。</figcaption>',
    '</figure>',

    '<ol class="step-timeline">',
    '  <li class="step-item">',
    '    <div class="step-head">',
    '      <span class="step-num">01</span>',
    '      <span class="step-title">冻结 System Prompt 与工具注册表</span>',
    '      <span class="step-badge">Prefix Stable</span>',
    '    </div>',
    '    <div class="step-body">',
    '      <p>初始化 <code>messages = [{"role": "system", ...}, {"role": "user", ...}]</code>，同时把工具函数注册到显式白名单字典 <code>TOOL_REGISTRY = {"get_order": get_order, ...}</code>，绝不对模型传来的函数名执行 <code>eval()</code> 或动态 <code>getattr()</code>。</p>',
    '    </div>',
    '  </li>',
    '  <li class="step-item">',
    '    <div class="step-head">',
    '      <span class="step-num">02</span>',
    '      <span class="step-title">有界循环调用与末步强制收束</span>',
    '      <span class="step-badge">max_steps Fuse</span>',
    '    </div>',
    '    <div class="step-body">',
    '      <p>以 <code>for step in range(max_steps)</code> 取代危险的 <code>while True</code>。若走到最后一步（<code>step == max_steps - 1</code>），将 <code>tool_choice</code> 设为 <code>"none"</code>，迫使模型基于已收集观测汇总答复，避免陷入死循环烧干账单。</p>',
    '    </div>',
    '  </li>',
    '  <li class="step-item">',
    '    <div class="step-head">',
    '      <span class="step-num">03</span>',
    '      <span class="step-title">捕获 <code>json.loads</code> 与业务异常并回传自修复</span>',
    '      <span class="step-badge">Self-Correction</span>',
    '    </div>',
    '    <div class="step-body">',
    '      <p>若模型拼错 JSON、传入不存在的工具名或触发业务参数校验错误，<strong>绝不抛出未捕获异常杀掉循环</strong>，而是构造清晰字段级错误 JSON（如 <code>{"error": "Invalid JSON: ...", "hint": "amount_cents must be int"}</code>）作为该 <code>tool_call_id</code> 的结果回填，让模型在下一轮自动修正。</p>',
    '    </div>',
    '  </li>',
    '  <li class="step-item">',
    '    <div class="step-head">',
    '      <span class="step-num">04</span>',
    '      <span class="step-title">先追加原始 <code>assistant</code> 消息，再严格按 <code>tool_call_id</code> 回填</span>',
    '      <span class="step-badge">Wire Fidelity</span>',
    '    </div>',
    '    <div class="step-body">',
    '      <p>先将完整的 <code>choice.message</code> 原样追加进 <code>messages</code>，再遍历 <code>message.tool_calls</code> 为每个调用追加一一对应的 <code>role: "tool"</code> 消息。想要亲手逐帧观察这条握手链以及 JSON 异常自愈对比，请立刻体验 <a class="cross-link" href="#labs/react-stepper">↗ Lab 10 · Scenario 0（入门 ReAct 握手与报错自愈）</a>，后续可无缝进阶至 <a class="cross-link" href="#c1">↗ C1 生产级 Harness 架构</a>。</p>',
    '    </div>',
    '  </li>',
    '</ol>',

    '<h2 id="c7-production-rag">三、生产级 RAG 端到端流水线（101 &rarr; Production）</h2>',
    '<p><strong>检索增强生成（RAG, Retrieval-Augmented Generation）</strong>的核心思想很简单：把外部知识库中与当前提问最相关的片段实时检索出来，拼入提示词让模型“开卷作答”。然而，把 RAG 从“能跑的 Notebook”做成支撑 <code>10,000+</code> 企业文档、零越权泄密、低幻觉的生产服务，必须把<strong>离线摄取索引</strong>与<strong>在线混合检索</strong>的六个环节全部做实。</p>',

    '<figure class="diagram-figure">',
    '  <div class="diagram-scroll">',
    '    <svg class="tech-diagram" viewBox="0 0 840 456" role="img" aria-label="图 C7-2：生产级 RAG 端到端流水线架构，分为离线摄取解析、分块上下文增强索引与在线 ACL 预过滤、BM25 加 HNSW 混合精排及双端评测闭环">',
    '      <defs>',
    '        <marker id="c7-d2-arrow-data" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-ink)" />',
    '        </marker>',
    '        <marker id="c7-d2-arrow-ctrl" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-line)" />',
    '        </marker>',
    '      </defs>',
    '      <rect x="0" y="0" width="840" height="456" rx="6" fill="var(--diag-bg)" />',

    '      <!-- Top Band: Offline Ingestion -->',
    '      <rect x="16" y="56" width="808" height="132" rx="8" fill="var(--diag-slate)" stroke="var(--diag-slate-stroke)" stroke-width="1.5" />',
    '      <rect x="30" y="92" width="166" height="82" rx="6" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.3" />',
    '      <rect x="224" y="92" width="180" height="82" rx="6" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.3" />',
    '      <rect x="432" y="92" width="186" height="82" rx="6" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.3" />',
    '      <rect x="646" y="92" width="164" height="82" rx="6" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.3" />',

    '      <!-- Middle Shared Index Store -->',
    '      <rect x="16" y="206" width="808" height="58" rx="8" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.5" />',

    '      <!-- Bottom Band: Online Retrieval & Generation -->',
    '      <rect x="16" y="282" width="808" height="128" rx="8" fill="var(--diag-slate)" stroke="var(--diag-slate-stroke)" stroke-width="1.5" />',
    '      <rect x="30" y="318" width="174" height="78" rx="6" fill="var(--diag-coral)" stroke="var(--diag-coral-stroke)" stroke-width="1.4" />',
    '      <rect x="232" y="318" width="176" height="78" rx="6" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.3" />',
    '      <rect x="436" y="318" width="176" height="78" rx="6" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.3" />',
    '      <rect x="640" y="318" width="170" height="78" rx="6" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.3" />',

    '      <!-- Footer Eval Bar -->',
    '      <rect x="16" y="420" width="808" height="26" rx="5" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1" />',

    '      <!-- Arrows -->',
    '      <line x1="196" y1="133" x2="220" y2="133" stroke="var(--diag-ink)" stroke-width="1.8" marker-end="url(#c7-d2-arrow-data)" />',
    '      <line x1="404" y1="133" x2="428" y2="133" stroke="var(--diag-ink)" stroke-width="1.8" marker-end="url(#c7-d2-arrow-data)" />',
    '      <line x1="618" y1="133" x2="642" y2="133" stroke="var(--diag-ink)" stroke-width="1.8" marker-end="url(#c7-d2-arrow-data)" />',
    '      <line x1="728" y1="174" x2="728" y2="202" stroke="var(--diag-ink)" stroke-width="1.9" marker-end="url(#c7-d2-arrow-data)" />',

    '      <line x1="204" y1="357" x2="228" y2="357" stroke="var(--diag-ink)" stroke-width="1.8" marker-end="url(#c7-d2-arrow-data)" />',
    '      <line x1="408" y1="357" x2="432" y2="357" stroke="var(--diag-ink)" stroke-width="1.8" marker-end="url(#c7-d2-arrow-data)" />',
    '      <line x1="612" y1="357" x2="636" y2="357" stroke="var(--diag-ink)" stroke-width="1.8" marker-end="url(#c7-d2-arrow-data)" />',
    '      <line x1="320" y1="264" x2="320" y2="314" stroke="var(--diag-ink)" stroke-width="1.9" marker-end="url(#c7-d2-arrow-data)" />',
    '      <line x1="117" y1="318" x2="117" y2="268" stroke="var(--diag-line)" stroke-width="1.8" stroke-dasharray="5,3" marker-end="url(#c7-d2-arrow-ctrl)" />',

    '      <!-- Text Layer -->',
    '      <text x="420" y="26" text-anchor="middle" font-size="15" font-weight="700" fill="var(--diag-ink)">生产级 RAG 端到端双通道架构（离线摄取索引 + 在线 ACL 混合精排）</text>',
    '      <text x="420" y="45" text-anchor="middle" font-size="12" fill="var(--diag-ink-muted)">把版面保真、Contextual 增强、检索期强 ACL 预过滤与双端解耦评测全部固化在系统边界内</text>',

    '      <text x="32" y="78" font-size="13" font-weight="700" fill="var(--diag-ink)">A. 离线摄取与增量索引流水线（Offline Ingestion &amp; Sync）</text>',
    '      <text x="113" y="116" text-anchor="middle" font-size="12.5" font-weight="700" fill="var(--diag-ink)">1. 版面与表格解析</text>',
    '      <text x="113" y="137" text-anchor="middle" font-size="11.5" fill="var(--diag-ink-muted)">Docling / MinerU / VLM</text>',
    '      <text x="113" y="157" text-anchor="middle" font-size="11.5" fill="var(--diag-ink-muted)">SHA-256 去重 + 软删同步</text>',

    '      <text x="314" y="116" text-anchor="middle" font-size="12.5" font-weight="700" fill="var(--diag-ink)">2. 结构化分块策略</text>',
    '      <text x="314" y="137" text-anchor="middle" font-size="11.5" fill="var(--diag-ink-muted)">父子 Small-to-Big / AST</text>',
    '      <text x="314" y="157" text-anchor="middle" font-size="11.5" fill="var(--diag-ink-muted)">10–15% Overlap 保边界</text>',

    '      <text x="525" y="116" text-anchor="middle" font-size="12.5" font-weight="700" fill="var(--diag-ink)">3. Contextual + ACL</text>',
    '      <text x="525" y="137" text-anchor="middle" font-size="11.5" fill="var(--diag-ink-muted)">50–100 tok 情境头摘要</text>',
    '      <text x="525" y="157" text-anchor="middle" font-size="11.5" fill="var(--diag-ink-muted)">绑定 tenant_id &amp; acl_groups</text>',

    '      <text x="728" y="116" text-anchor="middle" font-size="12.5" font-weight="700" fill="var(--diag-ink)">4. 双路编码落盘</text>',
    '      <text x="728" y="137" text-anchor="middle" font-size="11.5" fill="var(--diag-ink-muted)">MRL / Int8 稠密向量</text>',
    '      <text x="728" y="157" text-anchor="middle" font-size="11.5" fill="var(--diag-ink-muted)">+ BM25 / SPLADE 词法</text>',

    '      <text x="420" y="230" text-anchor="middle" font-size="13.5" font-weight="700" fill="var(--diag-ink)">统一混合检索引擎（pgvector 1.0 默认 iterative_scan / Qdrant v1.21 / Milvus / ES）</text>',
    '      <text x="420" y="250" text-anchor="middle" font-size="12" fill="var(--diag-ink-muted)">存储：向量索引 + 倒排索引 + 父块原文 + 源系统同步的 ACL 权限数组 + 文档版本号</text>',

    '      <text x="32" y="304" font-size="13" font-weight="700" fill="var(--diag-ink)">B. 在线检索、精排与有据生成（Online Query Pipeline）</text>',
    '      <text x="117" y="341" text-anchor="middle" font-size="12.5" font-weight="700" fill="var(--diag-ink)">1. 鉴权与 ACL 预过滤</text>',
    '      <text x="117" y="362" text-anchor="middle" font-size="11.5" fill="var(--diag-ink)">JWT → user_acl_groups</text>',
    '      <text x="117" y="382" text-anchor="middle" font-size="11.5" fill="var(--diag-ink-muted)">严禁依赖 Prompt 防泄密</text>',

    '      <text x="320" y="341" text-anchor="middle" font-size="12.5" font-weight="700" fill="var(--diag-ink)">2. 并行混合召回 + RRF</text>',
    '      <text x="320" y="362" text-anchor="middle" font-size="11.5" fill="var(--diag-ink-muted)">BM25 + Dense Top-50</text>',
    '      <text x="320" y="382" text-anchor="middle" font-size="11.5" fill="var(--diag-ink-muted)">RRF (k=60) 无尺度融合</text>',

    '      <text x="524" y="341" text-anchor="middle" font-size="12.5" font-weight="700" fill="var(--diag-ink)">3. 精排与父块回填</text>',
    '      <text x="524" y="362" text-anchor="middle" font-size="11.5" fill="var(--diag-ink-muted)">Cross-Encoder / ColBERT</text>',
    '      <text x="524" y="382" text-anchor="middle" font-size="11.5" fill="var(--diag-ink-muted)">Top-50 → Top-5 降噪 90%</text>',

    '      <text x="725" y="341" text-anchor="middle" font-size="12.5" font-weight="700" fill="var(--diag-ink)">4. 有据生成与引用核验</text>',
    '      <text x="725" y="362" text-anchor="middle" font-size="11.5" fill="var(--diag-ink-muted)">XML 隔离 + 强制 [doc_id]</text>',
    '      <text x="725" y="382" text-anchor="middle" font-size="11.5" fill="var(--diag-ink-muted)">低分触发拒答或改写</text>',

    '      <text x="420" y="437" text-anchor="middle" font-size="12" font-weight="600" fill="var(--diag-ink)">解耦双端评测：检索侧（Recall@K / MRR / NDCG 零成本确定性 CI） ‖ 生成侧（RAGAS Faithfulness / Context Recall）</text>',
    '    </svg>',
    '  </div>',
    '  <figcaption class="diagram-caption">图 C7-2：生产级 RAG 端到端流水线。离线侧负责版面还原、父子分块、Contextual 摘要与 ACL 同步；在线侧强制在数据库检索期执行 ACL 预过滤，再经混合召回与精排注入高信噪比证据。</figcaption>',
    '</figure>',

    '<h3 id="c7-rag-ingestion">1. 文档摄取与版面解析：Garbage In, Hallucination Out</h3>',
    '<p>企业 RAG 线上 50% 以上的“模型胡说八道”，根因根本不在模型也不在向量库，而在于<strong>文档解析阶段就把原文搅成了乱码</strong>。传统纯文本抽取工具（如 <code>pypdf</code>）按 PDF 底层字符绘制流顺序提取文本，遇到双栏学术论文会把左右栏拼接成一行，遇到合并单元格的财务报表会彻底丢失行列对应关系，扫描件与架构图更是直接变空白。生产摄取流水线应按文档复杂度分级解析：</p>',
    '<ul>',
    '  <li><strong>结构化版面与表格解析引擎：</strong>开源双雄在 2026 年 12 月迎来重大升级：（1）<strong>IBM Docling <code>v2.159.2</code>（2026-12-23）</strong>配套新一代底层解析器 <code>docling-pdf v0.1.0</code>（取代 <code>docling-parse 7.x</code>）与默认 VLM 预设 <strong>Granite Docling V2 500M</strong>，稳定输出带标题层级的干净 Markdown/JSON；（2）<strong>MinerU <code>4.5.0–4.5.7</code>（2026-12-24 ~ 12-29）</strong>Standard 版拿下 <strong><code>95.71</code> OmniDocBench 1.6</strong>、<strong><code>95.07</code> Real5-OmniDocBench</strong> 与 <strong><code>91.85</code> Wild-OmniDocBench</strong>（全面领先 PaddleOCR-VL-1.8 的 <code>94.67 / 91.18</code>），Basic 本地包体积腰斩（~<code>412 MB</code> Torch / <code>433 MB</code> ONNX）且 GPU 提速 <strong><code>2–3&times;</code></strong>（<code>93.07</code>），<code>4.5.3–4.5.7</code> 更补齐红章淡化与跨页表合并、Middle JSON 2.1 图表—题注绑定以及免 PDF 转换的<strong>原生 WPS Office / Apple iWork / LaTeX 解析</strong>；托管 SaaS 可选 <strong>LlamaParse</strong>。所有表格务必保留完整表头 Markdown 或转为行级自描述 JSON，切忌切成孤立数字碎片。</li>',
    '  <li><strong>视觉密集页直通 VLM 解析：</strong>针对含流程图、架构图、PPT 截图与扫描发票的页面，先用版面检测器标记视觉页，直接送多模态 VLM 生成“结构化文字说明 + 关键指标表 + Mermaid 逻辑描述”，再并入文本索引。</li>',
    '  <li><strong>去重清洗与增量同步（Incremental Sync）：</strong>为每份源文档维护稳定的 <code>(source_uri, doc_id, content_sha256, updated_at)</code> 水位线——写入前先做 SHA-256 精确去重与 MinHash 近重复过滤（防止同一份 PPT 被拷贝到 8 个目录反复霸占 Top-5 召回位！）；当源文档更新或删除时，按 <code>doc_id</code> <strong>原子替换旧分块或执行软删除墓碑（Tombstone）</strong>，杜绝已废止旧政策作为“幽灵分块”持续污染问答。</li>',
    '</ul>',

    '<h3 id="c7-rag-chunking">2. 分块策略、重叠度与 Pre-filtering vs Post-filtering 选择率陷阱</h3>',
    '<p>分块（Chunking）本质是在<strong>“检索语义纯度”</strong>（块越小，向量表征越聚焦，不易被无关段落稀释）与<strong>“生成上下文完整性”</strong>（块越大，模型看到的条件、前提与例外条款越完整）之间求最优解：</p>',

    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr><th scope="col">分块策略</th><th scope="col">核心切分机制</th><th scope="col">推荐粒度与 Overlap</th><th scope="col">最佳适用场景与局限</th></tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>固定长度（Fixed-Size）</strong></td><td>按固定 Token 滑动窗口硬切</td><td><code>512</code> tok / <code>10–15%</code></td><td>无结构纯日志快速基线；极易拦腰截断句子、表格与条款前提</td></tr>',
    '      <tr><td><strong>递归结构分隔（Recursive）</strong></td><td>优先按 Markdown 标题 <code># / ##</code> &rarr; 段落 &rarr; 句号递归切分</td><td><code>400–600</code> tok / <code>50–80</code> tok</td><td>通用企业文档与 Wiki 的<strong>首选默认基线</strong>，实现简单且保留标题路径元数据</td></tr>',
    '      <tr><td><strong>语义分块（Semantic）</strong></td><td>计算相邻句向量余弦相似度，在语义断崖低谷处切分</td><td>动态（需设最小/最大硬限）</td><td>话题跳跃大的会议纪要/访谈；离线嵌入开销高且边界对阈值敏感</td></tr>',
    '      <tr><td><strong>父子层次（Small-to-Big）</strong></td><td>用 <code>200–300</code> tok 小子块建索引，命中后回填所属 <code>800–1,200</code> tok 父段落</td><td>子 <code>256</code> / 父 <code>1,024</code> tok</td><td><strong>生产高准确率标配</strong>：兼得小块高召回精度与大块完整条款上下文</td></tr>',
    '      <tr><td><strong>代码 AST（Tree-sitter）</strong></td><td>按语法树以完整函数、类、接口签名边界切分</td><td>单函数/类（附文件路径+导入）</td><td>代码库检索底线（绝不拦腰切函数）；但交互式编码 Agent 仍首选 <code>ripgrep</code> + LSP</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',

    '<p><strong>元数据过滤的选择率陷阱（Pre-filtering vs Post-filtering）：</strong>生产检索几乎永远带有业务过滤条件（<code>tenant_id</code>、部门 ACL、文档生效年份、产品线）。初学者最常踩的坑是先做全库 ANN Top-20 检索、再在应用层 <code>if chunk.dept == user.dept</code> 做<strong>后置过滤（Post-filtering）</strong>；或者反过来在不支持迭代扫描的 HNSW 图上对极低选择率条件强行做<strong>朴素前置过滤（Naive Pre-filtering）</strong>：</p>',

    '<div class="math-block">',
    '  <div>Post-filter 期望留存数: E[kept] = K &middot; s,   空结果概率 P(kept = 0) &approx; (1 &minus; s)^K</div>',
    '  <div>示例（100 万分块，某部门 ACL 仅占 5,000 块 &rArr; 选择率 s = 0.005，取 K = 20）：</div>',
    '  <div>E[kept] = 20 &times; 0.005 = 0.10,   P(kept = 0) = 0.995^20 = 90.46%（超过 9 成查询直接返回空！）</div>',
    '  <div class="math-note"><strong>工程解法：</strong>（1）<strong>严禁用 Post-filtering 承载低选择率或安全过滤</strong>；（2）选用支持<strong>迭代过滤扩展</strong>的向量引擎——<strong><code>pgvector 1.0.0</code>（2026-12-08）已默认对 HNSW 开启 <code>iterative_scan</code></strong>（不再像 0.8 时代需手动 <code>SET hnsw.iterative_scan = relaxed_order</code>，同时默认将 IVFFlat <code>probes</code> 设为 <code>sqrt(lists)</code> 并新增索引异步 I/O）、<strong>Qdrant <code>v1.21.0</code></strong>（Payload 补边 HNSW + <strong>ACORN 过滤检索</strong> + <code>require_tenant_filter</code> 强租户护栏）或 Milvus Partition Key；（3）当过滤后候选集极小（如 <code>&lt; 10,000</code> 条）时，直接让查询优化器退化为<strong>精确 SIMD 向量扫描（Exact Scan）</strong>，既保 <code>100%</code> 召回又只需 <code>&lt; 5 ms</code>！</div>',
    '</div>',

    '<details class="optional-deep deep-spec">',
    '  <summary>底层机制拆解：为何低选择率 Pre-filtering 会导致 HNSW 图连通性退化，以及 pgvector 1.0 Iterative Scan 与 Qdrant ACORN 补边原理</summary>',
    '  <div class="optional-deep-body">',
    '    <p>很多工程师把 Post-filtering 改成在 HNSW 遍历时“跳过不满足 ACL 的节点”，却惊讶地发现召回率依然暴跌甚至不足 <code>K</code> 条。根因出在图论的<strong>逾渗阈值（Percolation Threshold）</strong>上：HNSW 最底层（Layer 0）每个节点的出度上限为 <code>2M</code>（默认 <code>M = 16</code> 即最多 32 条邻边）。当租户或部门权限选择率跌至 <code>s = 0.005</code> 时，任意节点期望拥有的合法邻居数仅为 <code>2M &middot; s = 32 &times; 0.005 = 0.16 &laquo; 1</code>，远低于稀疏图的巨连通分量临界值 <code>p_c &approx; 1 / (2M)</code>。此时满足条件的节点在原图上碎裂成彼此孤立的“孤岛”，贪心束搜索很快在局部死胡同耗尽 <code>ef_search</code> 候选堆并提前终止，既找不到全局近邻、也凑不齐 <code>K</code> 条返回。</p>',
    '    <ul>',
    '      <li><strong><code>pgvector 1.0.0</code> 默认 Iterative Scan（<code>relaxed_order</code> / <code>strict_order</code>）：</strong>自 2026-12-08 发布的 <code>1.0.0</code> 起，HNSW 默认自动启用迭代扫描（单轮贪心搜索有效输出不足 <code>LIMIT K</code> 时，从尚未展开的前沿优先队列继续向外扩展至 <code>hnsw.max_scan_tuples</code>），并叠加索引异步 I/O、HNSW Vacuum 进度汇报与 AVX-512F/F16C/SVE2 距离加速（同时移除对 Postgres 13/14 支持）。</li>',
    '      <li><strong>Qdrant <code>v1.21.0</code> Payload-Indexed Filterable HNSW + ACORN：</strong>在建索引阶段读取租户/权限等高基数 Payload 倒排列表主动补建桥接边，并结合 <strong>ACORN 过滤检索 + <code>inline_storage</code></strong> 保障复杂组合条件下的高召回；同时通过严格模式 <strong><code>require_tenant_filter</code>（<code>#11389</code>）</strong>在引擎层硬拦截漏传租户过滤器的查询。</li>',
    '      <li><strong>基于代价的精确 SIMD 退化（Exact Scan Fallback）：</strong>一旦倒排索引或 Postgres <code>GIN</code> 位图显示满足 <code>WHERE tenant_id = $1 AND acl_principals &amp;&amp; $2</code> 的候选分块少于 <code>10,000</code> 条，直接放弃走 HNSW 图，改用顺序内存扫描（<code>10,000 &times; 512 B Int8 &approx; 5 MB</code>，在 AVX-512 / NEON 20+ GB/s 带宽下耗时 <code>&lt; 3 ms</code>），同时换取 <strong><code>100%</code> 精确召回</strong>。</li>',
    '    </ul>',
    '  </div>',
    '</details>',

    '<h3 id="c7-rag-embedding-rerank">3. Embedding、ColBERT 晚交互与 Cross-Encoder 精排的延迟—召回帕累托前沿</h3>',
    '<p>不同编码架构决定了“查询和文档之间到底交互有多深”，呈现出清晰的延迟—存储—精度帕累托曲线：</p>',

    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr><th scope="col">检索编码范式</th><th scope="col">代表模型</th><th scope="col">相似度计算机制</th><th scope="col" class="num">典型在线延迟</th><th scope="col">工程权衡与最佳定位</th></tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>Bi-Encoder<br>（双塔稠密/学习稀疏）</strong></td><td><code>BGE-M3</code> / <code>Qwen3-Embedding</code> / <code>E5-large</code> / <code>SPLADE</code></td><td>文档离线预编码为单向量，在线只算 1 次查询向量 + ANN 内积</td><td class="num">5–20 ms<br>（百万级召回）</td><td><strong>一阶粗召回主力</strong>；单向量压缩损失细粒度词项交互，对精确错误码弱（<code>BGE-M3</code> 可同时输出稠密 + 词法稀疏权重）</td></tr>',
    '      <tr><td><strong>ColBERT 晚交互<br>（Late Interaction）</strong></td><td><code>ColBERTv2</code> / <code>PLAID</code> / <code>BGE-M3 ColBERT</code></td><td>保留文档每个 Token 向量，在线执行 <code>MaxSim</code>：<code>&Sigma;<sub>i</sub> max<sub>j</sub>(E<sub>q_i</sub> &middot; E<sub>d_j</sub>)</code></td><td class="num">20–50 ms<br>（多向量索引）</td><td>兼具细粒度短语匹配与离线预编码优势；需 2-bit 残差量化（PLAID）抑制 10–30&times; 索引体积膨胀</td></tr>',
    '      <tr><td><strong>Cross-Encoder<br>（交叉精排器）</strong></td><td><code>BGE-Reranker-v2-m3</code> / <code>Cohere Rerank 3.5</code> / <code>Jina Reranker</code></td><td>将 <code>[CLS] Query [SEP] Chunk</code> 拼成单序列做全层交叉注意力打分</td><td class="num">40–90 ms<br>（仅限 Top-50）</td><td><strong>二阶精排天花板</strong>：不可全库扫描，专用于把混合召回的 <code>Top-50</code> 精准剪裁到 <code>Top-5</code>，阻断语义干扰物进入 LLM</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',

    '<p><strong>Embedding 生产级降本增效三件套：</strong>（1）<strong>MRL（Matryoshka Representation Learning，套娃表征）</strong>：现代支持 MRL 的模型（如 OpenAI <code>text-embedding-3</code>、<code>Nomic</code>、<code>Qwen3-Embedding</code>）将最重要语义信息压缩在向量前部维度，把 <code>1,024 / 1,536</code> 维截断到 <code>512 / 256</code> 维后再重新 L2 归一化，可直接砍掉 <code>2–4&times;</code> 内存与带宽，而 NDCG 损失常低于 <code>1–2%</code>；（2）<strong>Int8 标量量化与 1-bit 二值量化（BQ）</strong>：将 FP32 压为 Int8 立省 <code>4&times;</code> 内存，甚至用 1-bit BQ 做 <code>4&times;</code> 超采样初筛（如先取 Top-200）再用磁盘/内存里的 FP16 原始向量重打分，兼顾 <code>32&times;</code> 内存压缩与近无损召回；（3）<strong>非对称查询/文档前缀纪律</strong>：<code>E5</code> 要求严格添加 <code>"query: "</code> 与 <code>"passage: "</code> 前缀、<code>BGE</code> 要求检索侧加指令前缀——<strong>漏加前缀不会报错，却会让 <code>Recall@10</code> 静默暴跌 <code>5–15 pp</code>！</strong></p>',

    '<h3 id="c7-rag-vector-hybrid">4. 向量索引（HNSW / IVF-PQ / DiskANN）、选型矩阵与 Contextual Retrieval</h3>',
    '<p>选对向量索引与数据库，核心看两件事：<strong>内存预算（RAM）</strong>和<strong>过滤/事务一致性需求</strong>。不要一上来就为 50 万条分块引入一套独立的分布式向量集群：</p>',

    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr><th scope="col">索引算法 / 数据库</th><th scope="col">核心调优参数与数据结构</th><th scope="col" class="num">内存占用与召回率</th><th scope="col">生产选型边界</th></tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>HNSW</strong><br>（分层可导航小世界图）</td><td><code>M</code>（每层出度，常取 <code>16–32</code>）、<code>efConstruction</code>（构图宽度 <code>100–200</code>）、<code>efSearch</code>（查询宽度 <code>64–200</code>）</td><td class="num">~1.5–2.2&times; 原始向量<br>Recall 95–99%</td><td><strong>千万级以下绝对主力</strong>：毫秒级 P99 与高召回；调高 <code>efSearch</code> 可在线换更高召回（线性增加查询延迟）</td></tr>',
    '      <tr><td><strong>IVF-PQ</strong><br>（倒排聚类 + 乘积量化）</td><td><code>nlist</code>（聚类桶数 &approx; <code>&radic;N</code>）、<code>nprobe</code>（扫描桶数）、PQ 子空间数 <code>m</code></td><td class="num">4–16&times; 压缩<br>Recall 85–93%</td><td>内存受限的数千万级归档库；纯 PQ 误差较大，生产常配原始向量二阶 Refine 重打分</td></tr>',
    '      <tr><td><strong>DiskANN / Vamana</strong></td><td>NVMe SSD 存完整邻接图 + 内存常驻压缩 PQ 向量</td><td class="num">仅 ~1/10 DRAM<br>NVMe &lt;10 ms / 95%+</td><td><strong>亿级—十亿级低成本首选</strong>（Milvus / Qdrant 磁盘模式 / Azure），打破纯内存成本墙</td></tr>',
    '      <tr><td><strong><code>pgvector 1.0.0</code></strong><br>(2026-12-08)</td><td>Postgres 15+ 原生扩展：<strong>HNSW 默认开启 <code>iterative_scan</code></strong>、IVFFlat 默认 <code>probes=sqrt(lists)</code>、索引异步 I/O、AVX-512F/F16C/SVE2 + <code>tsvector</code> 全文</td><td class="num">&le; 500 万分块极佳</td><td><strong>中小团队与强 ACL 事务首推</strong>：复用现有 PG、ACID 同步业务权限表，免维护第二套有状态集群</td></tr>',
    '      <tr><td><strong>Qdrant <code>v1.21.0</code> / Milvus / ES</strong></td><td><strong>Qdrant <code>v1.21.0</code>（2026-12-21）</strong>：默认 <strong>PiPNN</strong>（数倍构图提速）、<strong><code>require_tenant_filter</code></strong> 硬租户护栏（<code>#11389</code>）、ACORN + <code>inline_storage</code>、全文索引原生 BM25（<code>v1.20</code>）与 TurboQuant 4-bit/<code>turbo8</code>/<code>turbo16</code>；Milvus（十亿级云原生）；ES/OpenSearch（最强 BM25 + kNN）</td><td class="num">千万至十亿级</td><td>高并发强过滤多租户选 Qdrant；超大规模独立检索平台选 Milvus；已有成熟 ES 日志/搜索集群直接合一</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',

    '<div class="callout callout-warn">',
    '  <div class="callout-title">向量 SDK 运维供应链教训：<code>pymilvus 3.0.6</code> PyPI 投毒事件（2026-12-22）</div>',
    '  <p>部署独立向量数据库客户端 SDK 时务必执行依赖哈希锁定与隔离安装：2026 年 12 月 22 日披露的 <strong><code>pymilvus 3.0.6</code>（<code>SNYK-PYTHON-PYMILVUS-24652750</code> / CWE-506）</strong>中，被劫持的 CI 机器人账号 <code>sre-ci-robot</code> 直接向 <code>master</code> 推送未签名提交并借 GitHub OIDC <strong>PyPI Trusted Publishing</strong> 发布恶意版本，载荷专门扫描 <code>/proc/1/environ</code>、<code>~/.aws</code>、<code>~/.kube</code> 以及 <strong><code>~/.claude</code> / <code>~/.codex</code> / <code>~/.gemini/oauth_creds.json</code> / <code>~/.local/share/opencode/auth.json</code></strong> 等编码 Agent 凭证目录（仅因两处脚本 Bug 侥幸未成功外传，详见 <a class="cross-link" href="#c6/c6-trifecta-incidents">↗ C6</a>）。生产 RAG 与开发机必须使用带 SHA-256 哈希锁的 <code>uv.lock / poetry.lock</code> 并禁止未审批自动拉取最新客户端小版本。</p>',
    '</div>',

    '<div class="formula-card">',
    '  <div class="formula-header">',
    '    <span>HNSW 内存预算与解耦检索评测方程（RAM Sizing &amp; Retrieval Metrics）</span>',
    '    <span class="formula-tag">RAG MATH · C7</span>',
    '  </div>',
    '  <div class="formula-expr">① HNSW 内存估算: RAM_HNSW &approx; N_chunks &middot; (d &middot; b_vec + 2 &middot; M &middot; 4 B) &middot; 1.25\n' +
    '② 检索召回与排位: Recall@K = |Rel &cap; TopK| / |Rel|,   MRR = (1/|Q|) &Sigma;_q (1 / rank_q)\n' +
    '③ 分级相关性折损: NDCG@K = DCG@K / IDCG@K,   DCG@K = &Sigma;_{i=1}^K (2^{rel_i} &minus; 1) / log_2(i + 1)</div>',
    '  <dl class="formula-legend">',
    '    <div><dt>N_chunks, d, b_vec</dt><dd>总分块数、向量维度（如 1024 或 MRL 512）与单维字节数（FP32=4 B, Int8=1 B）</dd></div>',
    '    <div><dt>M, 1.25</dt><dd>HNSW 每节点双向邻居度（默认 16，底层 2M）与图元数据/对齐开销系数</dd></div>',
    '    <div><dt>Recall@K, MRR</dt><dd>前 K 条命中全部相关证据的比例，以及首个相关证据排位倒数的均值</dd></div>',
    '    <div><dt>NDCG@K</dt><dd>考虑多级相关度（如 0/1/2/3）与排位越靠前权重越高的归一化折损累计增益</dd></div>',
    '  </dl>',
    '  <div class="formula-intuition"><strong>数值验算（10,000 份文档 &rArr; 250,000 分块）：</strong>（1）<strong>内存对比：</strong>采用 FP32 <code>d = 1024, M = 16</code> 时，单块向量 <code>4,096 B</code> + 边表约 <code>160 B</code>，HNSW 内存 <code>250,000 &times; 4,256 &times; 1.25 &approx; <strong>1.24 GiB</strong></code>；启用 <strong>MRL 512 维 + Int8（<code>1 B</code>）</strong>后降至 <code>250,000 &times; (512 + 160) &times; 1.25 &approx; <strong>200 MiB</strong></code>（立省 <strong><code>6.33&times;</code></strong> 内存！）；（2）<strong>评测指标：</strong>若 3 条查询首个命中的相关证据排位分别为 <code>[1, 3, 2]</code>，则 <code>MRR = (1 + 1/3 + 1/2) / 3 = <strong>0.6111</strong></code>；若某查询 Top-3 真实相关度为 <code>[3, 0, 2]</code>（理想排序 <code>[3, 2, 0]</code>），则 <code>DCG@3 = 7/1 + 0 + 3/2 = 8.50</code>、<code>IDCG@3 = 7 + 3/1.585 = 8.893</code>，故 <code>NDCG@3 = <strong>0.9558</strong></code>。</div>',
    '</div>',

    '<p><strong>超越朴素 RAG 的两把利器（衔接 <a class="cross-link" href="#c2/c2-agentic-rag">↗ C2 BM25 + Dense + RRF 混合闭环</a>）：</strong></p>',
    '<ul>',
    '  <li><strong>Contextual Retrieval（Anthropic 情境增强检索）：</strong>传统切块最大的硬伤是<strong>断章取义</strong>——一个分块只写着“营收同比上涨 3%”，却丢掉了它是哪家公司、哪个季度的财报。Contextual Retrieval 在离线建索引时，用轻量模型结合完整原文档（利用 Prompt Caching 将全文档缓存复用，单文档只需几分钱）为每个分块前置生成一句 <code>50–100</code> tokens 的情境定位头（如“本段出自 Acme 2026 Q3 财报，说明云业务营收环比与同比变化”），再同时送入 Embedding 与 BM25 索引。Anthropic 实证显示：Contextual Embeddings + Contextual BM25 可将 Top-20 检索失败率直降 <strong><code>49%</code></strong>，叠加 Cross-Encoder 精排后失败率更暴降 <strong><code>67%</code></strong>！</li>',
    '  <li><strong>HyDE（Hypothetical Document Embeddings）：</strong>当用户提问极其简短或口语化（如“登录转圈进不去”），而知识库文档是高度规范的技术排障手册时，先让快速模型生成一段“假设性理想答案”再用其向量去检索，能显著拉近查询与文档的语义空间；但切忌在包含精确错误码、SKU 或函数名的查询上启用 HyDE（假设文档反而会编造错码污染召回），且会增加一轮 LLM 延迟。</li>',
    '</ul>',

    '<details class="optional-deep deep-derivation">',
    '  <summary>Contextual Retrieval 离线索引 Prompt Caching 成本精算（10,000 份文档实算）</summary>',
    '  <div class="optional-deep-body">',
    '    <p>很多团队一听“离线给每块调一次 LLM 写情境头”就担心索引费用天价。我们按真实 <code>10,000</code> 份平均 <code>4,000</code> tokens 的 PDF（每份切 <code>16</code> 块，共 <code>160,000</code> 块，总语料 <code>40M</code> tokens）使用轻量级快模型（输入 <code>$0.80 / 1M</code>、输出 <code>$4.00 / 1M</code>，写缓存 <code>1.25&times;</code>、读缓存 <code>0.10&times;</code>，每块生成 <code>80</code> 输出 tokens）精确算账：</p>',
    '    <ul>',
    '      <li><strong>不开启缓存：</strong>每块重传整篇文档 <code>16 &times; 40M = 640M</code> 输入 &rArr; <code>$512.00</code> + <code>12.8M</code> 输出 <code>$51.20</code> = <strong><code>$563.20</code></strong>。</li>',
    '      <li><strong>开启单文档 Prompt Caching：</strong>每份文档仅首块写缓存 <code>40M &times; $0.80 &times; 1.25 = $40.00</code>，其余 15 块与请求头走 <code>0.10&times;</code> 缓存读 <code>&approx; $51.20</code>，输出 <code>$51.20</code> &rArr; 总计仅 <strong><code>$142.40</code>（单份文档 <code>$0.014</code>，便宜 <code>3.96&times;</code>）</strong>！这笔一次性离线投资换来检索失败率 <code>-49%</code>，且只在文档内容哈希变化时增量重算。</li>',
    '    </ul>',
    '  </div>',
    '</details>',

    '<h3 id="c7-rag-vs-longctx">5. 定量架构选型矩阵：长上下文 Prompt Caching vs RAG vs Agentic RAG vs CLI</h3>',
    '<p>“百万上下文已经把 RAG 杀死了”是 2025–2026 年最泛滥的伪命题之一。工程架构没有绝对赢家，全由<strong>语料总量、更新频率、每日查询 QPS、权限粒度与延迟预算</strong>五项硬约束决定：</p>',

    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr><th scope="col">知识接入架构</th><th scope="col">适用语料规模</th><th scope="col">更新频率 / QPS 特征</th><th scope="col" class="num">典型端到端延迟</th><th scope="col">核心优势与致命短板</th></tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>1. Long-Context + Prompt Caching</strong></td><td><strong>&lt; 100K–200K tok</strong><br>（1–50 份核心文档）</td><td>文档相对稳定、同文档集高 QPS 复用（5m/1h TTL 内）</td><td class="num">0.8–2.5 s<br>（缓存命中）</td><td>零切块失真、跨章交叉推理极强、零索引运维；超 200K 撞上 <a class="cross-link" href="#c2/c2-context-rot">↗ C2 Context Rot</a> 且成本随语料线性飙升</td></tr>',
    '      <tr><td><strong>2. Vanilla Dense RAG</strong></td><td>100–5,000 份通用文本</td><td>仅限快速 PoC / 内部原型验证</td><td class="num">0.6–1.2 s</td><td>搭建极快；精确标识符盲区、断章取义、无精排易召回高相似度语义干扰物</td></tr>',
    '      <tr><td><strong>3. Contextual Hybrid RAG + Rerank</strong></td><td><strong>1K–1M+ 份文档</strong><br>（企业知识库/客服/法规）</td><td>高频增量更新、高 QPS、严格多租户 ACL 隔离</td><td class="num">0.8–1.8 s</td><td><strong>企业生产性价比最优解</strong>：检索失败率 -67%、单次查询仅消耗 ~4K 输入 Token、权限隔离干净</td></tr>',
    '      <tr><td><strong>4. Agentic Multi-Hop RAG</strong></td><td>跨库复杂报告/多源调研（10K–10M 份）</td><td>中低 QPS、容忍多轮自主拆解与验证</td><td class="num">3–15 s</td><td>能自动拆解子问题、发现证据不足主动改写重搜；Token 与延迟方差较大（需配步数上限）</td></tr>',
    '      <tr><td><strong>5. CLI / <code>ripgrep</code> / <code>glob</code> / LSP</strong></td><td><strong>源码仓库</strong><br>（千至百万行代码）</td><td>代码按分钟高频改动、符号引用严格精确</td><td class="num">0.05–0.5 s<br>（单次工具）</td><td><strong>编码 Agent 事实标准（0/11 向量 RAG）</strong>：零索引延迟、精确匹配标识符与 AST 定义引用（<a class="cross-link" href="#c4">↗ C4</a>）</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',

    '<div class="formula-card">',
    '  <div class="formula-header">',
    '    <span>RAG vs 长上下文 Prompt Caching 盈亏平衡、RRF 融合与在线延迟方程（Break-Even Cost &amp; Latency）</span>',
    '    <span class="formula-tag">BREAK-EVEN &amp; RRF · C7</span>',
    '  </div>',
    '  <div class="formula-expr">① 长上下文缓存单次输入成本: C_long = N_corpus &middot; c_in &middot; [h_cache &middot; &alpha;_read + (1 &minus; h_cache) &middot; &alpha;_write]\n' +
    '② Hybrid RAG 单次查询成本:  C_rag  = (K_top &middot; L_parent + L_sys) &middot; c_in + c_embed + c_rerank\n' +
    '③ 盈亏平衡语料规模临界点:  N_be   = C_rag / [c_in &middot; (h_cache &middot; &alpha;_read + (1 &minus; h_cache) &middot; &alpha;_write)]\n' +
    '④ RRF 融合与在线首字延迟:  RRF(d) = w_d/(60 + r_d) + w_b/(60 + r_b),   T_e2e = T_emb + max(T_hnsw, T_bm25) + T_rerank + TTFT_llm</div>',
    '  <dl class="formula-legend">',
    '    <div><dt>N_corpus, c_in</dt><dd>待检索知识库总 Token 数与主生成模型基准输入单价（例：<code>$3.00 / 1M</code> tokens）</dd></div>',
    '    <div><dt>h_cache, &alpha;_read, &alpha;_write</dt><dd>TTL 窗口内的前缀缓存命中率，以及缓存读取/写入价格倍率（常见 <code>0.10&times; / 1.25&times;</code>）</dd></div>',
    '    <div><dt>K_top, L_parent, c_rerank</dt><dd>精排后送入模型的父块数（如 <code>5</code>）、父块平均长度（<code>900</code> tok）及精排 Top-50 的单次推理成本</dd></div>',
    '    <div><dt>RRF(d), T_e2e</dt><dd>无尺度倒数排位融合分数（<code>k=60</code> 消除余弦与 BM25 量纲差异）与并行双路召回下的首字延迟</dd></div>',
    '  </dl>',
    '  <div class="formula-intuition"><strong>数值验算（输入单价 <code>c_in = $3.00 / 1M</code>，<code>&alpha;_read = 0.10</code>，<code>&alpha;_write = 1.25</code>）：</strong>（1）<strong>Hybrid RAG 基准成本：</strong>取 <code>K_top = 5</code>、<code>L_parent = 900</code>、系统提示与工具定义 <code>L_sys = 1,500</code>（共 <code>6,000</code> 输入 tok &rArr; <code>$0.0180</code>），叠加查询嵌入 <code>$0.0001</code> 与 Cross-Encoder 精排 Top-50 <code>$0.0010</code>，得 <code>C_rag = <strong>$0.0191 / 次</strong></code>；（2）<strong>缓存命中率决定临界点：</strong>高频查询（5m TTL 内 <code>h_cache = 0.90</code>）时，有效单价系数为 <code>0.90 &times; 0.10 + 0.10 &times; 1.25 = 0.215</code>，盈亏平衡语料 <code>N_be = 0.0191 / (3&times;10<sup>&minus;6</sup> &times; 0.215) &approx; <strong>29.6K tokens</strong></code>（即 <code>120K</code> 合同库虽单次约 <code>$0.077</code> 为 RAG 的 <code>4&times;</code>，但在低频法务审查里以零切块失真换取跨条款推理仍高度划算）；一旦落在低 QPS 租户导致缓存频繁过期（<code>h_cache = 0.20</code>，系数恶化至 <code>1.02</code>），临界点骤降至 <strong><code>6.2K tokens</code>（收缩 <code>4.7&times;</code>）</strong>，塞入 <code>150K</code> 语料单次暴涨至 <code>$0.459</code>（比 RAG 贵 <strong><code>24&times;</code></strong>）；（3）<strong>并行检索延迟预算：</strong><code>T_emb (12 ms) + max(T_hnsw 18 ms, T_bm25 15 ms) + T_rerank (55 ms) + TTFT_llm (320 ms) = <strong>405 ms</strong></code>，仍保持亚半秒首字响应。</div>',
    '</div>',

    '<p><strong>实战最优解往往不是非此即彼，而是“热核前缀缓存 + 冷库混合检索（Hot-Core + Cold-RAG）”分层架构：</strong>在成熟的企业知识平台中，往往存在 <code>20–40K</code> tokens 所有用户高频共享的“热核知识”（如公司术语表、核心审批政策、最新 API 规范与产品定价总表）以及数万份按部门与项目隔离的“冷尾归档文档”。将热核文档固定在静态 System Prefix 中通过 Prompt Caching 共享（保持 <code>h_cache &gt; 0.95</code> 且零切块失真），同时将万级冷尾知识与动态工单交由带 ACL 预过滤的 Contextual Hybrid RAG 实时按需拉取，既避免了低频租户反复为冷文档交缓存写入税，又把核心制度的跨条款推理准确率拉满。</p>',

    '<h3 id="c7-lab-rag">交互实验：RAG 分块检索 vs 长上下文 Prompt Caching 定量权衡计算器</h3>',
    '<p>在下方 <a class="cross-link" href="#labs/lab-rag">↗ Lab 11 交互计算器</a> 中调整你的真实语料文档数、单篇 Token 数、分块粒度、每日查询量以及精排 / Contextual 开关，实时对比四种架构的月度账单、HNSW 内存占用、延迟与架构裁决：</p>',
    '<div class="lab-mount" data-lab="lab-rag"></div>',

    '<h3 id="c7-rag-acl-eval">6. 文档级多租户 ACL/RBAC 权限过滤与解耦双端评测</h3>',
    '<p><strong>权限安全红线——检索期强过滤，绝不信任提示词：</strong>企业知识库上线前必须通过的第一条安全审计是<strong>文档级权限隔离（Document-Level ACL / RBAC）</strong>。严禁把无权限文档召回进上下文后再靠 Prompt 叮嘱“如果用户是实习生请不要透露薪资”（间接提示词注入一秒即可套出原文）。标准工程落点有三条：（1）离线摄取时同步源系统（Confluence / SharePoint / Google Drive / 企业 IdP）的访问控制列表，将每份文档允许读取的主体扁平化为 <code>acl_principals: TEXT[]</code>（含 <code>"group:finance"</code>、<code>"user:u_1024"</code>、<code>"public"</code>），并建立 <code>GIN</code> 倒排索引；（2）源系统权限变更通过 Webhook/CDC 实时刷新或分钟级增量对齐；（3）在线查询由后端鉴权中间件直接从已验签 JWT 解析当前用户的 <code>(tenant_id, user_groups)</code>（<strong>绝不接受前端参数传入！</strong>），在数据库层强制执行 <code>WHERE tenant_id = $1 AND acl_principals &amp;&amp; $2</code>。</p>',
    '<p><strong>解耦双端 RAG 评测——先分清是“没搜到”还是“搜到了瞎编”：</strong>绝大多数团队调试 RAG 陷入无头苍蝇，是因为他们只看端到端最终回答好不好，结果文档根本没被召回（<code>Context Recall = 55%</code>），工程师却在生成 Prompt 上瞎改了两周！生产 RAG 必须将评测硬解耦为两端：</p>',
    '<ul>',
    '  <li><strong>检索侧（确定性、零 LLM 成本、毫秒级 CI）：</strong>准备 50–200 条真实高频查询及人工标定的黄金证据块 ID（<code>gold_chunk_ids</code>），每次修改解析器、分块大小、Embedding 模型或 RRF 权重时自动跑 <strong><code>Recall@5 / Recall@20</code></strong>、<strong><code>MRR</code></strong> 与 <strong><code>NDCG@10</code></strong>——只有当 <code>Recall@5 &ge; 85–90%</code> 后，调优生成侧才有意义。</li>',
    '  <li><strong>生成侧（<code>RAGAS</code> / <code>TruLens</code> / 校准裁判）：</strong>固定召回上下文后，重点监控三大指标——<strong>忠实度（Faithfulness）</strong>（拆解回答中的每条原子陈述，核验是否 100% 能由检索上下文推导出来，直接捕获幻觉）、<strong>上下文精确率（Context Precision）</strong>（真正有用的块是否排在前面，防止高分噪音诱发 Context Rot）与<strong>上下文召回率（Context Recall）</strong>（标准答案中的关键事实是否全部被召回证据覆盖）。规模化上线前，按 <a class="cross-link" href="#c6">↗ C6</a> 方法在人工黄金集上核验自动裁判的 <code>Cohen&rsquo;s &kappa;</code>。</li>',
    '</ul>',

    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr><th scope="col">评测指标组合画像</th><th scope="col">根因定位（检索 vs 生成）</th><th scope="col">最高 ROI 的确定性修复动作</th></tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong><code>Recall@20</code> 低（&lt;75%）</strong><br>精确词/表格类查询尤甚</td><td>一阶召回盲区、版面解析损坏或过滤断图</td><td>先查 Docling/MinerU 解析产物与 <code>iterative_scan</code>，再补齐 BM25+RRF、非对称前缀与 Contextual 情境头</td></tr>',
    '      <tr><td><strong><code>Recall@20</code> 高（&gt;90%）但 <code>Recall@5</code> 低（&lt;70%）</strong></td><td>正确证据在候选中但排序靠后，被语义干扰物挤出 Top-5</td><td>引入 Cross-Encoder（如 <code>BGE-Reranker-v2-m3</code>）将 Top-50 重排缩容至 Top-5，立竿见影拉升 MRR</td></tr>',
    '      <tr><td><strong><code>Recall@5</code> 高但 <code>Context Precision</code> 偏低</strong></td><td>分块过大或缺少上下文头导致无关冗余段落稀释注意力</td><td>切换 Small-to-Big 父子分块（子 256 / 父 1,024 tok）并设精排最低得分阈值，低分片段直接丢弃</td></tr>',
    '      <tr><td><strong><code>Recall@5</code> 与精确率均高，但 <code>Faithfulness</code> &lt;85%</strong></td><td>生成侧脱离证据自由发挥、忽略拒答边界或温度过高</td><td>降 <code>temperature</code> 至 <code>0.0–0.1</code>、强制 XML 证据隔离 + 逐句 <code>[doc_id]</code> 引用校验，未覆盖问题显式拒答</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',

    '<details class="optional-deep deep-runbook">',
    '  <summary>实操手册：企业级文档 ACL 增量同步一致性协议与双端 RAGAS 评测排障清单</summary>',
    '  <div class="optional-deep-body">',
    '    <p><strong>一、文档 ACL 增量同步防漂移四步协议：</strong>生产事故中“离职员工或调岗人员仍能搜出原部门机密”九成源于权限同步延迟或缓存脏读。标准工程落点包括：</p>',
    '    <ul>',
    '      <li><strong>双轨同步 + 失败闭环（Fail-Closed）：</strong>源系统（Confluence / SharePoint / Drive）通过 Webhook / CDC 在秒级推送 ACL 变更事件，并叠加每日凌晨全量对账任务比对 <code>(doc_id, acl_hash, content_sha256)</code>；任何新入库或同步异常的文档默认写入空数组 <code>acl_principals = \'{}\'</code>（仅管理员可见，绝不默认公开）。</li>',
    '      <li><strong>IdP 群组展开与短 TTL 吊销边界：</strong>嵌套部门群组在同步端展开为扁平主体集（限最大展开深度 5 层防循环引用），在线鉴权中间件缓存用户 <code>user_groups</code> 的 TTL 严格不超过 <code>60 秒</code>，同时结合企业 IdP 离职事件主动失效会话，确保撤销权限后 1 分钟内检索层完全不可见。</li>',
    '      <li><strong>PostgreSQL RLS 纵深防线：</strong>除业务 SQL 显式拼接 <code>WHERE tenant_id = $1 AND acl_principals &amp;&amp; $2</code> 外，对 <code>rag_chunks</code> 表启用 Row-Level Security 策略并在每条查询事务前 <code>SET LOCAL app.tenant_id</code>，即便上层代码漏写过滤条件也物理阻断跨租户泄漏。</li>',
    '    </ul>',
    '    <p><strong>二、双端 RAG 评测防伪五步排障清单：</strong>（1）黄金评测集必须按题型分层——覆盖自然语言问答、精确错误码/表内数值、跨段综合、<strong>无答案拒答负例</strong>与<strong>跨权限越权探测用例</strong>；（2）每次跑分强制记录 <code>(parser_ver, chunker_ver, embedding_model_ver, reranker_ver, prompt_hash)</code> 五元组，禁止无版本对比；（3）先把确定性检索 CI（<code>Recall@5 / MRR / NDCG@10</code>）设为零成本 PR 门禁；（4）启用 RAGAS / LLM 裁判前抽样 <code>50</code> 条人工标注核验一致率 <code>Cohen&rsquo;s &kappa; &ge; 0.70</code>，防止裁判偏爱“废话长答案”；（5）上线后持续监控零引用率、拒答率与精排 Top-1 分布漂移，早于用户投诉捕获解析或同步故障。</p>',
    '  </div>',
    '</details>',

    '<h2 id="c7-code-skeleton">四、生产级代码实现：55 行零框架 Agent、SSE 增量拼接与混合 RAG</h2>',
    '<p>以下三组代码均去除一切虚构类与黑盒依赖，可直接拷贝改配 API Key 与数据库连接运行：（1）零框架 ~55 行 OpenAI 兼容 ReAct Agent 循环 + Pydantic 严格结构化输出；（2）流式 SSE 工具调用增量分片拼接器（彻底根治 <code>JSONDecodeError</code>）；（3）端到端混合 RAG（Contextual 情境头 + <code>pgvector 1.0</code> HNSW 默认 <code>iterative_scan</code> + ACL 预过滤 + RRF + <code>Recall@K / MRR</code> 确定性评测）。</p>',

    '<div class="code-tabs" data-code-tabs>',
    '  <div class="code-tablist" role="tablist" aria-label="C7 零框架 55 行 Agent、SSE 工具流拼接与 pgvector 混合 RAG 代码">',
    '    <button type="button" role="tab" aria-selected="true" data-tab-idx="0">55 行零框架 ReAct Agent (Python)</button>',
    '    <button type="button" role="tab" aria-selected="false" data-tab-idx="1">SSE 流式 tool_calls 拼接 (Python)</button>',
    '    <button type="button" role="tab" aria-selected="false" data-tab-idx="2">Hybrid RAG + ACL + 评测 (Python/SQL)</button>',
    '  </div>',
    '  <div class="code-tab-panel" role="tabpanel" data-tab-idx="0">',
    '    <pre class="code-block" data-title="react_agent_55lines.py"><code data-lang="python">' +
    'import json\n' +
    'from typing import Any\n' +
    'from openai import OpenAI\n' +
    'from pydantic import BaseModel, Field\n' +
    '\n' +
    'client = OpenAI()  # 读取环境变量 OPENAI_API_KEY / OPENAI_BASE_URL\n' +
    'ORDERS = {"ORD-1001": {"status": "delivered", "paid_cents": 29900, "days_ago": 4}}\n' +
    '\n' +
    'def get_order(order_id: str) -&gt; dict[str, Any]:\n' +
    '    return ORDERS.get(order_id) or {"error": f"Order {order_id} not found"}\n' +
    '\n' +
    'def calc_refund_cents(paid_cents: int, days_ago: int) -&gt; dict[str, Any]:\n' +
    '    if paid_cents &lt; 0 or days_ago &lt; 0:\n' +
    '        return {"error": "paid_cents and days_ago must be non-negative integers"}\n' +
    '    rate = 1.0 if days_ago &lt;= 7 else 0.8\n' +
    '    return {"refundable_cents": int(paid_cents * rate), "policy_rate": rate}\n' +
    '\n' +
    'TOOL_REGISTRY = {"get_order": get_order, "calc_refund_cents": calc_refund_cents}\n' +
    'TOOL_SCHEMAS = [\n' +
    '    {\n' +
    '        "type": "function",\n' +
    '        "function": {\n' +
    '            "name": "get_order",\n' +
    '            "description": "查询订单状态、实付金额（单位：分）及收货天数。",\n' +
    '            "parameters": {\n' +
    '                "type": "object", "additionalProperties": False,\n' +
    '                "properties": {"order_id": {"type": "string"}},\n' +
    '                "required": ["order_id"],\n' +
    '            },\n' +
    '        },\n' +
    '    },\n' +
    '    {\n' +
    '        "type": "function",\n' +
    '        "function": {\n' +
    '            "name": "calc_refund_cents",\n' +
    '            "description": "按整数分与收货天数计算可退金额（7天内全退，超过7天退80%）。",\n' +
    '            "parameters": {\n' +
    '                "type": "object", "additionalProperties": False,\n' +
    '                "properties": {\n' +
    '                    "paid_cents": {"type": "integer"},\n' +
    '                    "days_ago": {"type": "integer"},\n' +
    '                },\n' +
    '                "required": ["paid_cents", "days_ago"],\n' +
    '            },\n' +
    '        },\n' +
    '    },\n' +
    ']\n' +
    '\n' +
    'def run_agent(user_query: str, model: str = "gpt-4.1-mini", max_steps: int = 6) -&gt; str:\n' +
    '    messages: list[dict[str, Any]] = [\n' +
    '        {"role": "system", "content": "你是售后助理，必须先查订单再算退款，严禁猜测金额。"},\n' +
    '        {"role": "user", "content": user_query},\n' +
    '    ]\n' +
    '    for step in range(max_steps):\n' +
    '        resp = client.chat.completions.create(\n' +
    '            model=model, messages=messages, tools=TOOL_SCHEMAS, temperature=0.1,\n' +
    '            tool_choice="none" if step == max_steps - 1 else "auto",\n' +
    '        )\n' +
    '        choice = resp.choices[0]\n' +
    '        messages.append(choice.message.model_dump(exclude_none=True))\n' +
    '        if choice.finish_reason == "stop":\n' +
    '            return choice.message.content or ""\n' +
    '        if choice.finish_reason == "length":\n' +
    '            raise RuntimeError("Output truncated by max_tokens; refuse partial answer")\n' +
    '        if choice.finish_reason != "tool_calls" or not choice.message.tool_calls:\n' +
    '            raise RuntimeError(f"Unexpected finish_reason: {choice.finish_reason}")\n' +
    '        for tc in choice.message.tool_calls:\n' +
    '            fn = TOOL_REGISTRY.get(tc.function.name)\n' +
    '            try:\n' +
    '                if fn is None:\n' +
    '                    raise KeyError(f"Unknown tool: {tc.function.name}")\n' +
    '                args = json.loads(tc.function.arguments)  # 捕获畸形 JSON 回传模型自修复\n' +
    '                obs = fn(**args)\n' +
    '            except (json.JSONDecodeError, TypeError, KeyError) as exc:\n' +
    '                obs = {"error": f"{type(exc).__name__}: {exc}", "hint": "检查参数名与整数类型后重试"}\n' +
    '            messages.append({\n' +
    '                "role": "tool", "tool_call_id": tc.id,\n' +
    '                "content": json.dumps(obs, ensure_ascii=False),\n' +
    '            })\n' +
    '    return "已达最大推理步数上限，请缩小问题范围后重试。"\n' +
    '\n' +
    '# --- 配套：API 级 Strict Structured Output + Pydantic v2 强校验 ---\n' +
    'class RefundDecision(BaseModel):\n' +
    '    order_id: str\n' +
    '    refundable_cents: int = Field(ge=0)\n' +
    '    citations: list[str]\n' +
    '\n' +
    'def extract_structured_decision(summary: str) -&gt; RefundDecision:\n' +
    '    parsed = client.beta.chat.completions.parse(\n' +
    '        model="gpt-4.1-mini", temperature=0.0,\n' +
    '        messages=[{"role": "user", "content": summary}],\n' +
    '        response_format=RefundDecision,  # 自动启用 json_schema strict=True\n' +
    '    )\n' +
    '    return parsed.choices[0].message.parsed' +
    '</code></pre>',
    '  </div>',
    '  <div class="code-tab-panel" role="tabpanel" data-tab-idx="1" hidden>',
    '    <pre class="code-block" data-title="sse_tool_accumulator.py"><code data-lang="python">' +
    'import json\n' +
    'from typing import Any, Iterator\n' +
    'from openai import OpenAI\n' +
    '\n' +
    'def stream_turn_with_tool_assembly(\n' +
    '    client: OpenAI,\n' +
    '    model: str,\n' +
    '    messages: list[dict[str, Any]],\n' +
    '    tools: list[dict[str, Any]],\n' +
    ') -&gt; Iterator[dict[str, Any]]:\n' +
    '    """流式消费 OpenAI 兼容 SSE：文本逐片透传，tool_calls 按 index 完整拼接后再解析。"""\n' +
    '    stream = client.chat.completions.create(\n' +
    '        model=model, messages=messages, tools=tools, temperature=0.1, stream=True,\n' +
    '    )\n' +
    '    text_parts: list[str] = []\n' +
    '    tc_buf: dict[int, dict[str, Any]] = {}  # key = delta.tool_calls[i].index\n' +
    '    finish_reason: str | None = None\n' +
    '\n' +
    '    for chunk in stream:\n' +
    '        if not chunk.choices:\n' +
    '            continue\n' +
    '        choice = chunk.choices[0]\n' +
    '        delta = choice.delta\n' +
    '        if choice.finish_reason:\n' +
    '            finish_reason = choice.finish_reason\n' +
    '\n' +
    '        # 1. 可见正文实时推送给前端渲染\n' +
    '        if delta.content:\n' +
    '            text_parts.append(delta.content)\n' +
    '            yield {"type": "text_delta", "text": delta.content}\n' +
    '\n' +
    '        # 2. 工具调用分片严禁提前 json.loads，必须按 index 累积拼接\n' +
    '        for tc_delta in delta.tool_calls or []:\n' +
    '            idx = tc_delta.index\n' +
    '            slot = tc_buf.setdefault(\n' +
    '                idx, {"id": "", "type": "function", "function": {"name": "", "arguments": ""}}\n' +
    '            )\n' +
    '            if tc_delta.id:\n' +
    '                slot["id"] = tc_delta.id\n' +
    '            if tc_delta.function:\n' +
    '                if tc_delta.function.name:\n' +
    '                    slot["function"]["name"] += tc_delta.function.name\n' +
    '                if tc_delta.function.arguments:\n' +
    '                    slot["function"]["arguments"] += tc_delta.function.arguments\n' +
    '                    yield {"type": "tool_args_progress", "index": idx, "name": slot["function"]["name"]}\n' +
    '\n' +
    '    assembled_calls = [tc_buf[i] for i in sorted(tc_buf)]\n' +
    '    parsed_calls: list[dict[str, Any]] = []\n' +
    '    if finish_reason == "tool_calls":\n' +
    '        for call in assembled_calls:\n' +
    '            raw_args = call["function"]["arguments"]\n' +
    '            try:\n' +
    '                args_obj = json.loads(raw_args) if raw_args else {}\n' +
    '                parse_err = None\n' +
    '            except json.JSONDecodeError as exc:\n' +
    '                args_obj, parse_err = None, str(exc)\n' +
    '            parsed_calls.append({"call": call, "args": args_obj, "parse_error": parse_err})\n' +
    '\n' +
    '    yield {\n' +
    '        "type": "turn_complete",\n' +
    '        "finish_reason": finish_reason,\n' +
    '        "content": "".join(text_parts),\n' +
    '        "tool_calls": assembled_calls,\n' +
    '        "parsed_calls": parsed_calls,\n' +
    '    }' +
    '</code></pre>',
    '  </div>',
    '  <div class="code-tab-panel" role="tabpanel" data-tab-idx="2" hidden>',
    '    <pre class="code-block" data-title="hybrid_rag_pgvector_eval.py"><code data-lang="python">' +
    'from collections import defaultdict\n' +
    'from typing import Sequence\n' +
    '\n' +
    '# 1. pgvector 1.0+ 生产建表（Postgres 15+，支持 ACL 预过滤、BM25 全文、父子回填与 HNSW）\n' +
    'DDL_SQL = """\n' +
    'CREATE TABLE rag_chunks (\n' +
    '    chunk_id       TEXT PRIMARY KEY,\n' +
    '    doc_id         TEXT NOT NULL,\n' +
    '    tenant_id      TEXT NOT NULL,\n' +
    '    acl_principals TEXT[] NOT NULL,           -- 源系统同步权限组，如 {\'group:eng\',\'public\'}\n' +
    '    parent_text    TEXT NOT NULL,             -- Small-to-Big 父段落原文\n' +
    '    contextual_txt TEXT NOT NULL,             -- Contextual Header + 子块正文\n' +
    '    tsv            TSVECTOR GENERATED ALWAYS AS (to_tsvector(\'simple\', contextual_txt)) STORED,\n' +
    '    embedding      VECTOR(512) NOT NULL,      -- MRL 截断 512 维 + L2 归一化\n' +
    '    is_deleted     BOOLEAN NOT NULL DEFAULT FALSE\n' +
    ');\n' +
    'CREATE INDEX idx_rag_acl ON rag_chunks USING GIN (acl_principals);\n' +
    'CREATE INDEX idx_rag_tsv ON rag_chunks USING GIN (tsv);\n' +
    'CREATE INDEX idx_rag_hnsw ON rag_chunks USING hnsw (embedding vector_cosine_ops)\n' +
    '    WITH (m = 16, ef_construction = 128);\n' +
    '"""\n' +
    '\n' +
    '# 2. 检索期强制 ACL Pre-Filter + HNSW iterative_scan 防止低选择率空结果\n' +
    'HYBRID_SEARCH_SQL = """\n' +
    '-- pgvector 1.0.0 起 HNSW 默认开启 iterative_scan（兼容 0.8 也可显式指定 relaxed_order）\n' +
    'SET LOCAL hnsw.iterative_scan = relaxed_order;\n' +
    'SET LOCAL hnsw.ef_search = 100;\n' +
    '\n' +
    'WITH dense AS (\n' +
    '    SELECT chunk_id, ROW_NUMBER() OVER (ORDER BY embedding &lt;=&gt; %(qvec)s) AS r\n' +
    '    FROM rag_chunks\n' +
    '    WHERE tenant_id = %(tenant)s AND NOT is_deleted AND acl_principals &amp;&amp; %(acl)s\n' +
    '    ORDER BY embedding &lt;=&gt; %(qvec)s LIMIT 50\n' +
    '),\n' +
    'lexical AS (\n' +
    '    SELECT chunk_id, ROW_NUMBER() OVER (ORDER BY ts_rank_cd(tsv, plainto_tsquery(\'simple\', %(qtxt)s)) DESC) AS r\n' +
    '    FROM rag_chunks\n' +
    '    WHERE tenant_id = %(tenant)s AND NOT is_deleted AND acl_principals &amp;&amp; %(acl)s\n' +
    '      AND tsv @@ plainto_tsquery(\'simple\', %(qtxt)s)\n' +
    '    LIMIT 50\n' +
    '),\n' +
    'rrf AS (\n' +
    '    SELECT COALESCE(d.chunk_id, l.chunk_id) AS chunk_id,\n' +
    '           COALESCE(1.0 / (60 + d.r), 0.0) + COALESCE(1.0 / (60 + l.r), 0.0) AS score\n' +
    '    FROM dense d FULL OUTER JOIN lexical l USING (chunk_id)\n' +
    ')\n' +
    'SELECT c.chunk_id, c.doc_id, c.parent_text, rrf.score\n' +
    'FROM rrf JOIN rag_chunks c USING (chunk_id)\n' +
    'ORDER BY rrf.score DESC LIMIT 20;  -- 再交 Cross-Encoder 精排 Top-20 -&gt; Top-5\n' +
    '"""\n' +
    '\n' +
    '# 3. 零成本确定性检索侧评测（Recall@K &amp; MRR，直接接入 CI 门禁）\n' +
    'def eval_retrieval(predictions: Sequence[list[str]], golds: Sequence[set[str]], k: int = 5) -&gt; dict[str, float]:\n' +
    '    recall_sum, rr_sum = 0.0, 0.0\n' +
    '    for pred, gold in zip(predictions, golds):\n' +
    '        topk = pred[:k]\n' +
    '        recall_sum += len(gold.intersection(topk)) / max(len(gold), 1)\n' +
    '        rr = next((1.0 / (idx + 1) for idx, cid in enumerate(topk) if cid in gold), 0.0)\n' +
    '        rr_sum += rr\n' +
    '    n = max(len(golds), 1)\n' +
    '    return {"recall_at_k": round(recall_sum / n, 4), "mrr": round(rr_sum / n, 4)}' +
    '</code></pre>',
    '  </div>',
    '</div>',

    '<h2 id="c7-pitfalls">五、线上排障 Runbook 与高频谬误反驳</h2>',
    '<div class="runbook-box">',
    '  <p class="runbook-title">ON-CALL RUNBOOK · C7 入门 Agent 与生产级 RAG 高频排障</p>',
    '  <div class="data-table-wrap">',
    '    <table class="data-table runbook-table">',
    '      <thead>',
    '        <tr><th scope="col">故障症状 (Symptom)</th><th scope="col">核心观测信号 (Signal)</th><th scope="col">根因机制 (Root Cause)</th><th scope="col">工程止血与根治 (Fix)</th></tr>',
    '      </thead>',
    '      <tbody>',
    '        <tr><td>开启流式响应后工具调用随机报 <code>JSONDecodeError</code></td><td>仅部分参数较长的请求报错，日志显示被截断的半截 JSON 字符串</td><td>对单个 SSE <code>delta.tool_calls</code> 直接做 <code>json.loads()</code>，或未按 <code>index</code> 区分并行调用槽位</td><td>按 <code>index</code> 累积拼接 <code>arguments</code> 字符串，等 <code>finish_reason == "tool_calls"</code> 后再统一解析</td></tr>',
    '        <tr><td>升级到原生推理模型后延迟翻倍、回答反而变差</td><td>输出 Token 数飙升 2&times;，可见正文重复复述内部推理过程</td><td>沿用旧模型 Prompt 硬写“请分步写出详细思考过程”与原生 RL 思维链冲突</td><td>删除正文显式 CoT 指令，只保留目标/硬约束/Schema，通过厂商 <code>effort</code> 控制思考预算</td></tr>',
    '        <tr><td>受限部门员工搜索内部文档经常返回“知识库为空”</td><td>管理员账号检索正常，普通窄权限账号命中率骤降至 &lt;10%</td><td>采用 Post-filtering（Top-20 &times; 选择率 0.5% = 0.1）或旧版 HNSW 过滤断图</td><td>升级 <strong><code>pgvector 1.0.0</code></strong>（默认开启 <code>hnsw.iterative_scan</code>）或 Qdrant <code>v1.21.0</code>（ACORN + <code>require_tenant_filter</code>）；候选 &lt;10K 直接 Exact Scan</td></tr>',
    '        <tr><td>用户搜精确错误码/SKU 编号总是答非所问</td><td>自然语言问法召回正常，搜 <code>ERR_502_GW</code> 或 <code>SEP-2322</code> 召回无关文章</td><td>纯 Dense 向量对低频精确符号不敏感，未接入词法通道</td><td>上线 <strong>BM25 + Dense + RRF (<code>k=60</code>)</strong> 混合检索，英文/代码索引选用保留标识符的分词器</td></tr>',
    '        <tr><td>切换开源 Embedding 后 <code>Recall@10</code> 突然掉 12 pp</td><td>无任何报错，但检索评测集全线退化</td><td>未按模型契约添加非对称 <code>query: / passage:</code> 前缀，或离线与在线用了不同版本模型</td><td>统一封装编码服务强制加前缀，并在向量表 metadata 中固化 <code>embedding_model_ver</code> 校验</td></tr>',
    '        <tr><td>RAG 回答持续引用三个月前已废止的旧退款政策</td><td>源文档已更新/删除，但检索 Top-3 仍返回旧版本片段</td><td>增量同步只做追加插入，未按 <code>doc_id</code> 软删或替换历史分块</td><td>摄取流水线引入 <code>content_sha256</code> 差异检测与事务级先删后插（或版本状态 <code>is_deleted</code> 过滤）</td></tr>',
    '      </tbody>',
    '    </table>',
    '  </div>',
    '</div>',

    '<div class="pitfall-box">',
    '  <p class="callout-title">高频生产误区与量化反驳</p>',
    '  <ul>',
    '    <li><strong>误区一（“有了百万上下文窗口，RAG 已经彻底过时了”）：</strong>语料 &lt;100K–200K tokens 时 Long-Context Prompt Caching 确实完胜 RAG；但面对 <code>10,000</code> 份 PDF（<code>~40M</code> tokens），不仅物理上根本装不进窗口，即便拆成 1M 窗口也面临 <a class="cross-link" href="#c2/c2-context-rot">↗ C2 Context Rot</a> 准确率坍塌、高昂输入账单以及无法实施细粒度文档级 ACL 隔离的问题。</li>',
    '    <li><strong>误区二（“在 System Prompt 里写明禁止泄密就不需要检索层 ACL”）：</strong>只要越权文档被召回进了模型上下文，一次简单的角色扮演或间接提示词注入就能把原文套出；权限边界必须硬编码在数据库 <code>WHERE acl_principals &amp;&amp; $user_groups</code> 预过滤层。</li>',
    '    <li><strong>误区三（“给代码仓库做 AI 助手，第一件事是把源码塞进向量数据库”）：</strong>如 <a class="cross-link" href="#c1">↗ C1</a> 与 <a class="cross-link" href="#c4">↗ C4</a> 实证（<code>0 / 11</code> 顶级编码脚手架用向量 RAG 搜代码），源码强依赖精确符号定义、调用图与分钟级改动，确定性的 <code>glob + ripgrep + LSP</code> 完胜有损且滞后的向量切块。</li>',
    '    <li><strong>误区四（“RAG 效果不好，把 <code>top_k</code> 从 5 调大到 50 就能解决”）：</strong>不加精排地塞入 Top-50 片段会引入大量高相似度语义干扰物，稀释有限注意力预算（Context Rot），往往让生成准确率不升反降；正确路径是<strong>宽召回（Top-50）+ Cross-Encoder 精排缩容（Top-5）</strong>。</li>',
    '    <li><strong>误区五（“做 Agent 必须先学透一套重型编排框架才能开工”）：</strong>入门与 80% 中小生产应用只需 55 行透明循环即可完整掌控请求体、错误恢复与缓存前缀；先看清裸协议再按 <a class="cross-link" href="#c8/c8-framework-selection">↗ C8 框架选型树</a> 评估是否引入抽象层。</li>',
    '  </ul>',
    '</div>',

    '<h2 id="c7-summary">六、本章速查、小结、思考题与参考文献</h2>',
    '<div class="cheatsheet-box">',
    '  <h3 id="c7-cheatsheet">本章工程速查表</h3>',
    '  <div class="data-table-wrap">',
    '    <table class="cheatsheet-table">',
    '      <thead>',
    '        <tr><th scope="col">工程维度</th><th scope="col">生产级推荐做法</th><th scope="col" class="num">核心量化 / 边界锚点</th></tr>',
    '      </thead>',
    '      <tbody>',
    '        <tr><td><strong>API 工具与结构化</strong></td><td><code>response_format: json_schema (strict)</code> + Pydantic 校验 + <code>finish_reason</code> 分流</td><td class="num">tool/RAG <code>T=0.0–0.2</code><br>按 <code>index</code> 拼 SSE 流</td></tr>',
    '        <tr><td><strong>55 行 ReAct 闭环</strong></td><td>白名单工具字典 + <code>json.loads</code> 报错回传自纠 + <code>tool_call_id</code> 一一配对 + <code>max_steps</code></td><td class="num">末步切 <code>tool_choice="none"</code><br>0/11 编码脚手架用重框架</td></tr>',
    '        <tr><td><strong>摄取与分块</strong></td><td><strong>Docling <code>v2.159.2</code></strong>（Granite V2 500M）/ <strong>MinerU <code>4.5.7</code></strong>（WPS/iWork/LaTeX）+ 父子 Small-to-Big / AST</td><td class="num">MinerU 95.71 OmniDocBench 1.6<br>412 MB 包 2–3&times; 提速</td></tr>',
    '        <tr><td><strong>索引与混合精排</strong></td><td>&le;5M 首选 <strong><code>pgvector 1.0.0</code></strong>（默认 <code>iterative_scan</code>）；大集群 <strong>Qdrant <code>v1.21.0</code></strong>（PiPNN / ACORN / <code>require_tenant_filter</code>）；向量 SDK 须锁哈希（防 <code>pymilvus 3.0.6</code>）</td><td class="num">MRL 512d+Int8 省 6.33&times; RAM<br>Contextual+Rerank 失败率 -67%</td></tr>',
    '        <tr><td><strong>ACL 与双端评测</strong></td><td>JWT 服务端解析 ACL 数据库预过滤；检索（<code>Recall@K/MRR/NDCG</code>）与生成（<code>RAGAS</code>）解耦</td><td class="num">Post-filter s=0.5% 空结果 90.5%<br>先保 Recall@5 &ge; 85%</td></tr>',
    '      </tbody>',
    '    </table>',
    '  </div>',
    '</div>',

    '<div class="chapter-summary">',
    '  <h3 id="c7-takeaways">本章小结</h3>',
    '  <ul>',
    '    <li>LLM API 是无状态消息往返协议：吃透 <code>system/user/assistant(tool_calls)/tool(tool_call_id)</code>、<code>finish_reason</code> 四分支与流式 SSE 按 <code>index</code> 拼接，再用 <code>json_schema strict</code> + Pydantic 守护契约，即可摆脱框架黑盒写出 55 行高可靠 ReAct Agent。</li>',
    '    <li>原生推理模型已内化长思维链，切忌在 Prompt 中硬加显式 CoT；解码超参在 Agent/RAG 任务中以低 <code>temperature (0.0–0.2)</code> 与清晰 XML 边界分隔为主。</li>',
    '    <li>生产级 RAG 的六道硬关卡缺一不可：Docling <code>v2.159.2</code> / MinerU <code>4.5.7</code> 版面表格保真解析、父子/AST 分块、非对称前缀与 MRL/Int8 编码、BM25+Dense+RRF+Contextual+Cross-Encoder 混合精排、<code>pgvector 1.0.0</code>（默认 HNSW <code>iterative_scan</code>）或 Qdrant <code>v1.21.0</code>（<code>require_tenant_filter</code>）检索期强 ACL 预过滤与 SDK 哈希锁定（防 <code>pymilvus 3.0.6</code> 供应链窃密），以及检索/生成解耦双端评测。</li>',
    '    <li>架构选型服从定量约束：<code>&lt;100K–200K</code> 稳定语料优先 Long-Context Prompt Caching，企业万级文档知识库选 Contextual Hybrid RAG，源码仓库优先 <code>ripgrep/LSP</code>。</li>',
    '  </ul>',
    '</div>',

    '<h3 id="c7-questions">思考题</h3>',
    '<div class="thought-questions">',
    '  <ol>',
    '    <li>',
    '      <span class="badge-diff">★☆☆</span> <strong>SSE 流式工具调用故障定位：</strong>在你的 55 行 Agent 开启 <code>stream=True</code> 后，模型一次性并发调用了两个工具 <code>get_order</code>（<code>index=0</code>）和 <code>calc_refund_cents</code>（<code>index=1</code>）。为什么直接用一个全局字符串 <code>args_str += delta.arguments</code> 拼接必然报错？若中途触发了 <code>finish_reason == "length"</code> 应该如何处置？',
    '      <details>',
    '        <summary>查看参考思路</summary>',
    '        <div>',
    '          <p>并发工具调用时，服务端会按 <code>index=0</code> 与 <code>index=1</code> 交替或依次推送两个独立 JSON 参数流，单变量拼接会把两段 JSON 混成 <code>{"order_id":"A"}{"paid_cents":100}</code> 导致非法 JSON；必须以 <code>dict[int, slot]</code> 按 <code>index</code> 隔离累积。一旦收到 <code>finish_reason == "length"</code>，说明参数 JSON 在未闭合前就被 <code>max_tokens</code> 截断，严禁执行半截工具调用，应立即向调用方返回截断错误或调大 <code>max_tokens</code> 重试。</p>',
    '        </div>',
    '      </details>',
    '    </li>',
    '    <li>',
    '      <span class="badge-diff">★☆☆</span> <strong>HNSW 内存与选择率选择：</strong>某团队有 <code>40,000</code> 份文档（平均 <code>25</code> 块/份，共 <code>1,000,000</code> 分块），服务器仅剩 <code>2 GiB</code> 内存用于向量索引，且最窄的合规部门仅能看到其中 <code>3,000</code> 个分块（选择率 <code>0.3%</code>）。请计算 FP32 1024 维 HNSW 是否装得下？应如何组合量化降维与过滤策略？',
    '      <details>',
    '        <summary>查看参考思路</summary>',
    '        <div>',
    '          <p>按公式计算：FP32 1024 维 + <code>M=16</code> 需 <code>1,000,000 &times; (4,096 + 160) &times; 1.25 &approx; 5.32 GB &approx; 4.95 GiB</code>，远超 <code>2 GiB</code> 预算必然 OOM。改用 <strong>MRL 512 维 + Int8（<code>1 B/dim</code>）</strong>后，内存降至 <code>1,000,000 &times; (512 + 160) &times; 1.25 = 840 MB &approx; 0.78 GiB</code>，轻松装入内存！针对 <code>0.3%</code> 极低选择率，Post-filter（Top-20 留存期望仅 <code>0.06</code> 条）会大面积返空；应在 <strong><code>pgvector 1.0.0</code></strong>（默认开启 <code>hnsw.iterative_scan</code>）或 Qdrant <code>v1.21.0</code>（ACORN + <code>require_tenant_filter</code>）中执行预过滤，或对 <code>&le;3,000</code> 条的窄 ACL 过滤集直接退化为精确向量扫描（耗时 <code>&lt;3 ms</code> 且召回 <code>100%</code>）。</p>',
    '        </div>',
    '      </details>',
    '    </li>',
    '    <li>',
    '      <span class="badge-diff">★★☆</span> <strong>解耦排障——RAG 准确率停留在 62% 该调哪一端？</strong>上线后人工抽查 100 条企业问答，发现端到端正确率仅 <code>62%</code>。你测出检索侧 <code>Recall@5 = 66%</code>、<code>Recall@20 = 91%</code>，生成侧在“召回命中子集”上的 <code>Faithfulness = 94%</code>。下一步最优先投入工程时间的两个改动是什么？为什么？',
    '      <details>',
    '        <summary>查看参考思路</summary>',
    '        <div>',
    '          <p>诊断一目了然：生成侧在拿到正确证据时忠实度已高达 <code>94%</code>，瓶颈完全在<strong>一阶排序与精排环节</strong>——正确证据其实已在 <code>Top-20</code> 里（<code>91%</code>），只是排在了第 6–20 名没挤进 <code>Top-5</code>！最优先的两个改动是：（1）引入 <strong>Cross-Encoder 精排器</strong> 将 <code>Top-20/50</code> 重排压缩到 <code>Top-5</code>，把 <code>Recall@5</code> 拉向 <code>85–90%</code>；（2）补齐 <strong>BM25 + RRF 混合检索</strong> 与 <strong>Contextual Retrieval 情境头</strong> 消除剩余 <code>9%</code> 漏召回，而不是浪费时间去改生成端 System Prompt。</p>',
    '        </div>',
    '      </details>',
    '    </li>',
    '    <li>',
    '      <span class="badge-diff">★★★</span> <strong>架构选型组合设计：</strong>某研发兼法务平台同时包含三类语料：（A）12 份总计 <code>90K</code> tokens 的核心标准合同模板；（B）<code>15,000</code> 份按项目组隔离的历史案例与制度 PDF；（C）公司 <code>800K</code> 行 Go/TypeScript 微服务源码。请为 A、B、C 分别设计最优检索架构，并说明三者如何作为统一工具暴露给同一个 Agent？',
    '      <details>',
    '        <summary>查看参考思路</summary>',
    '        <div>',
    '          <p>（A）<code>90K</code> 固定核心合同直接走 <strong>Long-Context + Prompt Caching</strong>（零切块失真、条款交叉引用完整、缓存读仅 0.1&times;）；（B）<code>15,000</code> 份带项目权限隔离的 PDF 走 <strong>Docling/MinerU 解析 + Contextual Hybrid RAG（BM25+HNSW+Rerank）+ 检索期强制 ACL 预过滤</strong>；（C）<code>800K</code> 行高频演进源码绝不建向量库，暴露受限沙箱内的 <strong><code>glob / ripgrep / read_file / LSP</code></strong> 确定性检索工具。三者在统一 Agent 编排层分别注册为独立语义清晰的工具（<code>inspect_standard_contract</code>、<code>search_kb_with_acl</code>、<code>code_search</code>），模型按需路由调用即可兼顾准确率、成本与安全。</p>',
    '        </div>',
    '      </details>',
    '    </li>',
    '  </ol>',
    '</div>',

    '<h3 id="c7-refs">参考文献</h3>',
    '<ol class="ref-list">',
    '  <li><span class="ref-venue">OpenAI Docs</span> <strong>OpenAI.</strong> <em>Function Calling, Streaming Tool Calls &amp; Structured Outputs (JSON Schema Strict)</em>. <a href="https://platform.openai.com/docs/guides/function-calling" target="_blank" rel="noopener noreferrer">function-calling</a> · <a href="https://platform.openai.com/docs/guides/structured-outputs" target="_blank" rel="noopener noreferrer">structured-outputs</a> — 工具 Schema 严格模式、流式分片拼接与推理模型 Prompt 指南。</li>',
    '  <li><span class="ref-venue">Anthropic 2024</span> <strong>Anthropic.</strong> <em>Introducing Contextual Retrieval</em> (2024-09). <a href="https://www.anthropic.com/news/contextual-retrieval" target="_blank" rel="noopener noreferrer">contextual-retrieval</a> — Contextual Embeddings + Contextual BM25（失败率 <code>-49%</code>）叠加 Reranking（<code>-67%</code>）实证。</li>',
    '  <li><span class="ref-venue">IEEE TPAMI 2018</span> <strong>Yu A. Malkov &amp; D. A. Yashunin.</strong> <em>Efficient and Robust Approximate Nearest Neighbor Search Using Hierarchical Navigable Small World Graphs (HNSW)</em>. <a href="https://arxiv.org/abs/1603.09320" target="_blank" rel="noopener noreferrer">arXiv:1603.09320</a> — HNSW 分层图索引与 <code>M / efConstruction / efSearch</code> 权衡。</li>',
    '  <li><span class="ref-venue">SIGIR 2009 / 2020</span> <strong>Cormack et al.</strong> <em>Reciprocal Rank Fusion Outperforms Condorcet and Individual Rank Learning Methods</em> (RRF, <code>k=60</code>) · <strong>Omar Khattab &amp; Matei Zaharia.</strong> <em>ColBERT: Efficient and Effective Passage Search via Contextualized Late Interaction over BERT</em> (<a href="https://arxiv.org/abs/2004.12832" target="_blank" rel="noopener noreferrer">arXiv:2004.12832</a>)。</li>',
    '  <li><span class="ref-venue">NeurIPS 2022</span> <strong>Aditya Kusupati et al.</strong> <em>Matryoshka Representation Learning (MRL)</em>. <a href="https://arxiv.org/abs/2205.13147" target="_blank" rel="noopener noreferrer">arXiv:2205.13147</a> — 前缀维度可弹性截断的多粒度嵌入表征。</li>',
    '  <li><span class="ref-venue">EACL 2024</span> <strong>Shahul Es et al.</strong> <em>RAGAS: Automated Evaluation of Retrieval Augmented Generation</em>. <a href="https://arxiv.org/abs/2309.15217" target="_blank" rel="noopener noreferrer">arXiv:2309.15217</a> — Faithfulness、Context Precision 与 Context Recall 解耦评测框架。</li>',
    '  <li><span class="ref-venue">Releases 2026-12</span> <strong>Vector DBs, Parsers &amp; Supply Chain:</strong> <strong>pgvector <code>1.0.0</code></strong> (2026-12-08, <a href="https://github.com/pgvector/pgvector/blob/master/CHANGELOG.md" target="_blank" rel="noopener noreferrer">CHANGELOG</a>) · <strong>Qdrant <code>v1.21.0</code></strong> (2026-12-21, <a href="https://github.com/qdrant/qdrant/releases" target="_blank" rel="noopener noreferrer">releases</a>) · <strong>IBM Docling <code>v2.159.2</code></strong> (2026-12-23, <a href="https://github.com/docling-project/docling/releases" target="_blank" rel="noopener noreferrer">releases</a>) · <strong>MinerU <code>4.5.0–4.5.7</code></strong> (2026-12-24~29, <a href="https://github.com/opendatalab/MinerU/releases" target="_blank" rel="noopener noreferrer">releases</a>) · <strong>Snyk</strong> <em>pymilvus 3.0.6 Compromise</em> (2026-12-22, <a href="https://snyk.io/blog/pymilvus-pypi-compromise-credential-stealer/" target="_blank" rel="noopener noreferrer">advisory</a>)。</li>',
    '  <li><span class="ref-venue">开源专著 2026</span> <strong>李博杰.</strong> 《深入理解 AI Agent：设计原理与工程实践》（Apache-2.0, 2026）. <a href="https://github.com/bojieli/ai-agent-book" target="_blank" rel="noopener noreferrer">github.com/bojieli/ai-agent-book</a> — 从基础工具循环到上下文与检索工程体系。</li>',
    '</ol>'
  ].join('\n');

  /* ------------------------------------------------------------------------
     Chapter C8: 全栈 Agent 应用工程：流式 UX、护栏、网关路由与框架选型
     ------------------------------------------------------------------------ */
  var c8Html = [
    '<div class="reading-guide">',
    '  <p class="reading-guide-title">阅读指引 · 本章定位与阅读策略</p>',
    '  <ul>',
    '    <li><strong>适用角色与难度：</strong><span class="role-chip">后端 / 全栈转大模型</span> <span class="role-chip">Agent 系统工程师</span> <span class="role-chip">AI Infra / 系统工程师</span> · <span class="badge-diff">★★☆</span> · 预计 26 分钟</li>',
    '    <li><strong>前置知识：</strong>已完成 <a class="cross-link" href="#c7">↗ C7 · 55 行 Agent 与 RAG 工程</a> 与 <a class="cross-link" href="#c1">↗ C1 · Harness 核心机制</a>，熟悉 Web 后端异步流式接口与关系型数据库建模。</li>',
    '    <li><strong>学习目标：</strong>把终端原型交付成支撑 50,000 多租户用户的全栈 Web/App Agent：打通 SSE 多事件流与<strong>用户点击 Stop 后的悬空 <code>tool_use</code> 修复协议</strong>；落地可逆 PII 令牌化、并行护栏与 <strong>RFC 8693 OBO 零信任身份传播</strong>；构建 RPM/TPM 令牌桶 + 熔断降级 + 模型级联路由网关；客观评估裸 SDK 与 9 大主流 Agent 框架；建立中小团队 <strong>Day-1 50-Trace 评测 CI 闭环</strong>与跨轨端到端 Capstone 蓝图。</li>',
    '  </ul>',
    '</div>',

    '<div class="problem-opener">',
    '  <div class="problem-opener-label">OPENING ENGINEERING PUZZLE · 从 CLI 原型到 5 万多租户 Web 上线，第一周引爆的四起全栈事故</div>',
    '  <p><strong>真实上线危机：</strong>你的 55 行 Agent 与 RAG 引擎在内部演示里表现完美，团队紧锣密鼓套上 React 前端面向 <strong><code>50,000</code> 名企业多租户用户</strong>公测，结果第一周值班群连炸四起典型全栈事故：</p>',
    '  <ul>',
    '    <li><strong>点一下“停止生成”，整个对话永久变砖（HTTP 400）：</strong>用户在 Agent 正在调用 <code>query_billing</code> 工具时嫌慢点了“Stop”。前端断开连接、后端中止了工具执行，却把已落盘的 <code>assistant(tool_calls=[call_42])</code> 留在数据库里。用户紧接着发下一句“算了换个问题”，上游 API 直接返回 <strong><code>HTTP 400: tool_use ids found without tool_result blocks</code></strong>——整条线程彻底报废！</li>',
    '    <li><strong>客户手机号与银行卡号直接泄漏给第三方模型与日志平台：</strong>用户在客服窗口直接贴入含身份证、银行卡和 API Key 的工单截图文字；原文不仅飞向了外部云模型 API，还被明文存进链路追踪与评测日志，直接触发合规红线暂停上线。</li>',
    '    <li><strong>早高峰上游 HTTP 429 引发重试风暴与雪崩：</strong>上午 9:30 上游主模型触发限流返回 429，网关里写死的“等 1 秒重试 3 次”让并发请求瞬间放大 <code>4&times;</code>，把备用额度和数据库连接池一起拖垮。</li>',
    '    <li><strong>团队深陷三周框架选型拉锯战：</strong>前端主张 <code>Vercel AI SDK</code>、后端偏好 <code>PydanticAI</code> 或裸 SDK、算法团队力推 <code>LangGraph</code> / <code>OpenAI Agents SDK</code> / <code>CrewAI</code>，谁也说服不了谁，迟迟定不下工程边界。</li>',
    '  </ul>',
    '  <p><strong>核心追问：</strong>把一个单机 Agent 包装成 7&times;24 高可用、低延迟、合规定价的多租户全栈产品，前后端交互协议、护栏与身份传播、LLM 网关容错、框架边界与 Day-1 评测门禁分别有哪些不可妥协的工程定式？</p>',
    '</div>',

    '<h2 id="c8-streaming-ux">一、前后端实时流式 UX、悬空工具修复与线程持久化建模</h2>',
    '<p>传统聊天机器人只需把纯文本 Token 流逐字打在屏幕上；但生产级 Agent 一轮对话往往持续 <code>10–60</code> 秒，期间穿插内部思考、多次并行工具调用、文档检索进度、结构化图表产物（Artifact）以及需要人工确认的高危写操作。如果前端只转一个 30 秒的空白 Loading 圈，用户留存率会瞬间腰斩。</p>',

    '<h3 id="c8-sse-agui">1. 单一 SSE 复用多事件通道、<code>Last-Event-ID</code> 刷新续流与 AG-UI / Vercel 协议</h3>',
    '<p>在绝大多数 Web / 移动端场景（除全双工实时语音需 WebRTC 见 <a class="cross-link" href="#c4">↗ C4</a> 外），<strong>单向 HTTPS SSE（Server-Sent Events）+ 标准 REST POST 上行控制指令</strong> 比 WebSocket 更易穿透企业代理、负载均衡与无状态网关。关键是把单一 SSE 通道升级为<strong>带单调序号的多事件类型协议</strong>：</p>',
    '<ul>',
    '  <li><strong>统一类型化事件帧：</strong>每帧携带 <code>id: &lt;seq&gt;</code> 与明确 <code>event:</code> 类型——<code>thinking_delta</code>（折叠思考进度）、<code>text_delta</code>（正文打字机流）、<code>tool_call_start</code> / <code>tool_call_progress</code>（展示“正在检索财务库 3/5…”）、<code>tool_result_summary</code>（脱敏后的精简卡片，绝不把 20KB 原始 JSON 裸抛给前端）、<code>artifact_patch</code>（右侧代码/表格/预览区增量补丁）、<code>approval_required</code>（HITL 风险审批卡）与 <code>done / error</code>。</li>',
    '  <li><strong>刷新不断流与断线重连（<code>Last-Event-ID</code> + 服务端事件环缓冲）：</strong>手机进电梯切网或用户手误刷新网页时，若 Agent 任务直接绑定在 HTTP 协程里会被杀掉、进度清零。生产架构将 Agent 执行解耦至后台 Task，把每条 SSE 事件同步写入带短 TTL（如 10 分钟）的 <strong>Redis Stream / 环形缓冲</strong>；前端重连时携带 <code>Last-Event-ID</code>（或查询 <code>GET /runs/{run_id}/events?after_seq=42</code>），服务端毫秒级补发错过的事件并无缝接上实时流！同时务必在 Nginx / Ingress 关闭反代缓冲（<code>X-Accel-Buffering: no</code>，详见 <a class="cross-link" href="#a7">↗ A7</a>）并每 15 秒发送 <code>: keepalive\n\n</code> 防止中间网关超时断连。</li>',
    '  <li><strong>前后端标准化交互协议与 Generative UI：</strong>与其每个团队重复发明私有 JSON 事件名，可直接对齐两套成熟生态协议：（1）<strong>Vercel AI SDK（2026-12-28 演进至 <code>ai@7.1.22</code>，配套 <code>@ai-sdk/workflow@2.0.144</code>、<code>@ai-sdk/harness@2.0.16</code> 与 <code>@ai-sdk/gateway@4.0.182</code>）Data Stream Protocol</strong>（TypeScript / Next.js 全栈事实标准，原生对接 <code>useChat</code>、工具状态机与前端组件渲染，<code>7.1.22</code> 已修复 <code>processUIMessageStream</code> 工具审批重放的二次方查找退化）；（2）<strong>AG-UI（Agent-User Interaction Protocol，<code>@ag-ui/client@1.0.8</code> / <code>@ag-ui/mcp-middleware@0.0.4</code>，2026-12-22~25）</strong>（跨语言开放事件规范，统一文本流、工具调用、JSON-Patch 共享状态同步、前端工具回调与 HITL 中断；其 2026-12 安全加固波强制施加 <strong>JSON Patch copy DoS 预算</strong>——单次运行限 <code>1M</code> JSON 值 / <code>16 MiB</code>、在 <code>HttpAgent / LangGraphAgent / MCPMiddleware</code> 统一 <code>redirect: "manual"</code> 拒绝 HTTP 3xx 重定向以防 SSRF 与凭证泄露、升级 <code>fast-json-patch &ge; 3.2.0</code> 防原型链污染，且 <code>@ag-ui/mcp-middleware@0.0.4</code> 在已取消/中断运行上硬阻断开放 MCP 工具继续执行！）。借助 <strong>Generative UI</strong>（以及 <a class="cross-link" href="#c3">↗ C3</a> MCP Apps），把查询结果直接渲染为可排序表格、代码 Diff 或审批按钮，交互效率远胜纯 Markdown 文本墙。</li>',
    '</ul>',

    '<h3 id="c8-stop-repair-db">2. 用户点击 Stop 后的悬空 <code>tool_use</code> 修复协议与线程持久化模型</h3>',
    '<p>开篇第一起事故——“点 Stop 后线程永久 HTTP 400”——几乎是每一个自研全栈 Agent 团队上线首周必踩的隐蔽深坑。根因在于前后端中止时序与上游大模型 API 的严格配对校验之间存在状态裂口：</p>',
    '<ol>',
    '  <li><strong>中止信号贯穿全链路：</strong>用户点击“Stop” &rArr; 浏览器调用 <code>AbortController.abort()</code> 主动关闭 SSE 连接并可选发 <code>POST /runs/{run_id}/cancel</code> &rArr; FastAPI / Node 服务端通过 <code>await request.is_disconnected()</code> 或取消事件检测到断连，立刻取消正在进行的上游 LLM HTTP 流（省掉剩余输出 Token 账单！）并向在途工具传入取消信号。</li>',
    '  <li><strong>悬空 <code>tool_use</code> 双保险修复协议（Cancellation + Pre-Flight Repair）：</strong>如果在取消瞬间，数据库已落盘一条包含 <code>tool_calls: [call_42]</code> 的 <code>assistant</code> 消息，却还没写入对应的 <code>role: "tool"</code> 结果，那么用户下一轮发消息时，Anthropic / OpenAI / Gemini 会无一例外以 <strong>HTTP 400</strong> 拒收！<strong>工程铁律：</strong>（a）在取消清理块中原子扫描当前 Run 尚未闭合的 <code>tool_call_id</code>，立即补齐一条<strong>合成取消结果（Synthetic <code>tool_result</code>）</strong>，诚实标注外部副作用处于未知态（<code>{"status": "cancelled_by_user", "note": "User aborted execution mid-tool; external state may be partial."}</code>，<code>is_error=true</code>）——切忌盲目重跑（正如 <strong>Pydantic AI <code>#18818</code></strong>、<strong>Claude Code <code>v2.1.354</code></strong> 与 <strong><code>@ag-ui/mcp-middleware@0.0.4</code></strong> 在 2026 年 12 月相继落地的“中断工具标为未知结果、禁止取消后再执行”防重铁律！）；（b）在<strong>每次调用 LLM API 之前的 Pre-Flight 加载阶段</strong>再次执行幂等悬空检测修复，彻底抵御后端进程 OOM Kill 或硬重启遗留的半截轨迹！</li>',
    '  <li><strong>关系型线程持久化建模（支持编辑分支、重新生成与跨设备续聊）：</strong>不要把整个对话历史硬塞成单个大 JSON 数组字段——一旦用户编辑第 3 轮提问或点击“重新生成（Regenerate）”，覆盖数组会毁掉历史对照且引发多端并发写覆盖。生产 Web Agent 采用<strong>关系型树状消息表</strong>：<code>threads(id, tenant_id, user_id, active_leaf_id, updated_at)</code> + <code>messages(id, thread_id, parent_message_id, role, content, raw_provider_blocks JSONB, tool_calls JSONB, tool_call_id, run_id, status)</code>。编辑旧消息只需在同一个 <code>parent_message_id</code> 下插入新兄弟节点并切换 <code>active_leaf_id</code>；加载上下文时通过 PostgreSQL <code>WITH RECURSIVE</code> 沿 <code>active_leaf_id</code> 向上回溯单条活跃路径即可，既天然支持树状分支与跨设备同步，又通过 <code>raw_provider_blocks</code> 完整保住 <a class="cross-link" href="#c1/c1-thinking-token-protocol">↗ C1 多厂商思考块签名</a>。</li>',
    '</ol>',

    '<figure class="diagram-figure">',
    '  <div class="diagram-scroll">',
    '    <svg class="tech-diagram" viewBox="0 0 840 440" role="img" aria-label="图 C8-1：全栈 Agent 实时流式 UX、Stop 中断悬空 tool_use 修复与 HITL 审批前后端交互架构">',
    '      <defs>',
    '        <marker id="c8-d1-arrow-data" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-ink)" />',
    '        </marker>',
    '        <marker id="c8-d1-arrow-ctrl" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-line)" />',
    '        </marker>',
    '      </defs>',
    '      <rect x="0" y="0" width="840" height="440" rx="6" fill="var(--diag-bg)" />',

    '      <!-- Column 1: Browser / App Client -->',
    '      <rect x="16" y="62" width="222" height="322" rx="8" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.6" />',
    '      <rect x="30" y="106" width="194" height="72" rx="6" fill="var(--diag-bg)" stroke="var(--diag-blue-stroke)" stroke-width="1.2" />',
    '      <rect x="30" y="192" width="194" height="78" rx="6" fill="var(--diag-coral)" stroke="var(--diag-coral-stroke)" stroke-width="1.2" />',
    '      <rect x="30" y="284" width="194" height="84" rx="6" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.2" />',

    '      <!-- Column 2: Streaming BFF + Event Buffer -->',
    '      <rect x="286" y="62" width="256" height="322" rx="8" fill="var(--diag-slate)" stroke="var(--diag-slate-stroke)" stroke-width="1.5" />',
    '      <rect x="300" y="106" width="228" height="76" rx="6" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.3" />',
    '      <rect x="300" y="196" width="228" height="82" rx="6" fill="var(--diag-coral)" stroke="var(--diag-coral-stroke)" stroke-width="1.3" />',
    '      <rect x="300" y="292" width="228" height="76" rx="6" fill="var(--diag-bg)" stroke="var(--diag-slate-stroke)" stroke-width="1.2" />',

    '      <!-- Column 3: State DB & Runtime -->',
    '      <rect x="590" y="62" width="234" height="150" rx="8" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.5" />',
    '      <rect x="604" y="106" width="206" height="92" rx="6" fill="var(--diag-bg)" stroke="var(--diag-amber-stroke)" stroke-width="1.2" />',
    '      <rect x="590" y="230" width="234" height="154" rx="8" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.5" />',
    '      <rect x="604" y="274" width="206" height="96" rx="6" fill="var(--diag-bg)" stroke="var(--diag-green-stroke)" stroke-width="1.2" />',

    '      <!-- Footer -->',
    '      <rect x="16" y="398" width="808" height="28" rx="5" fill="var(--diag-slate)" stroke="var(--diag-slate-stroke)" stroke-width="1" />',

    '      <!-- Arrows -->',
    '      <line x1="286" y1="142" x2="242" y2="142" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#c8-d1-arrow-data)" />',
    '      <line x1="238" y1="231" x2="282" y2="231" stroke="var(--diag-line)" stroke-width="1.9" stroke-dasharray="5,3" marker-end="url(#c8-d1-arrow-ctrl)" />',
    '      <line x1="238" y1="326" x2="282" y2="326" stroke="var(--diag-ink)" stroke-width="1.9" marker-end="url(#c8-d1-arrow-data)" />',
    '      <line x1="542" y1="142" x2="586" y2="142" stroke="var(--diag-ink)" stroke-width="1.9" marker-end="url(#c8-d1-arrow-data)" />',
    '      <path d="M528 237 L564 237 L564 166 L586 166" fill="none" stroke="var(--diag-ink)" stroke-width="1.9" marker-end="url(#c8-d1-arrow-data)" />',
    '      <line x1="542" y1="326" x2="586" y2="326" stroke="var(--diag-ink)" stroke-width="1.9" marker-end="url(#c8-d1-arrow-data)" />',

    '      <!-- Text Layer -->',
    '      <text x="420" y="26" text-anchor="middle" font-size="15" font-weight="700" fill="var(--diag-ink)">全栈 Agent 实时流式 UX、Stop 中断修复与 HITL 审批闭环</text>',
    '      <text x="420" y="45" text-anchor="middle" font-size="12" fill="var(--diag-ink-muted)">刷新续流（Last-Event-ID）+ 悬空 tool_use 合成修补（零 HTTP 400）+ 树状线程持久化</text>',

    '      <text x="127" y="88" text-anchor="middle" font-size="13" font-weight="700" fill="var(--diag-ink)">前端 Web / App 客户端</text>',
    '      <text x="127" y="130" text-anchor="middle" font-size="12" font-weight="700" fill="var(--diag-ink)">AG-UI / Vercel 流渲染器</text>',
    '      <text x="127" y="150" text-anchor="middle" font-size="11.5" fill="var(--diag-ink-muted)">thinking / text / tool / artifact</text>',
    '      <text x="127" y="168" text-anchor="middle" font-size="11.5" fill="var(--diag-ink-muted)">刷新携 Last-Event-ID 续传</text>',

    '      <text x="127" y="216" text-anchor="middle" font-size="12" font-weight="700" fill="var(--diag-ink)">Stop 按钮中断信号</text>',
    '      <text x="127" y="237" text-anchor="middle" font-size="11.5" fill="var(--diag-ink)">AbortController.abort()</text>',
    '      <text x="127" y="257" text-anchor="middle" font-size="11.5" fill="var(--diag-ink-muted)">+ POST /runs/{id}/cancel</text>',

    '      <text x="127" y="309" text-anchor="middle" font-size="12" font-weight="700" fill="var(--diag-ink)">HITL 风险 Diff 审批卡</text>',
    '      <text x="127" y="330" text-anchor="middle" font-size="11.5" fill="var(--diag-ink-muted)">批准 / 修改参数 / 拒绝</text>',
    '      <text x="127" y="350" text-anchor="middle" font-size="11.5" fill="var(--diag-ink-muted)">携带 Idempotency-Key 回传</text>',

    '      <text x="414" y="88" text-anchor="middle" font-size="13" font-weight="700" fill="var(--diag-ink)">后端 Agent BFF / 流式网关</text>',
    '      <text x="414" y="130" text-anchor="middle" font-size="12" font-weight="700" fill="var(--diag-ink)">多事件 SSE + Redis 环缓冲</text>',
    '      <text x="414" y="150" text-anchor="middle" font-size="11.5" fill="var(--diag-ink-muted)">X-Accel-Buffering: no · 15s 心跳</text>',
    '      <text x="414" y="169" text-anchor="middle" font-size="11.5" fill="var(--diag-ink-muted)">单调 seq 支持 10 min 内断线补发</text>',

    '      <text x="414" y="220" text-anchor="middle" font-size="12" font-weight="700" fill="var(--diag-ink)">悬空 tool_use 修复守卫</text>',
    '      <text x="414" y="241" text-anchor="middle" font-size="11.5" fill="var(--diag-ink)">is_disconnected() + Pre-Flight</text>',
    '      <text x="414" y="261" text-anchor="middle" font-size="11.5" fill="var(--diag-ink-muted)">自动补齐 synthetic tool_result</text>',

    '      <text x="414" y="317" text-anchor="middle" font-size="12" font-weight="700" fill="var(--diag-ink)">HITL 挂起与策略复核</text>',
    '      <text x="414" y="338" text-anchor="middle" font-size="11.5" fill="var(--diag-ink-muted)">服务端重验修改参数防越权</text>',
    '      <text x="414" y="356" text-anchor="middle" font-size="11.5" fill="var(--diag-ink-muted)">恢复工具执行并续推 SSE</text>',

    '      <text x="707" y="88" text-anchor="middle" font-size="13" font-weight="700" fill="var(--diag-ink)">关系型线程持久化 (PG)</text>',
    '      <text x="707" y="130" text-anchor="middle" font-size="12" font-weight="600" fill="var(--diag-ink)">parent_message_id 树结构</text>',
    '      <text x="707" y="152" text-anchor="middle" font-size="11.5" fill="var(--diag-ink-muted)">支持 Edit-and-Branch / 重生成</text>',
    '      <text x="707" y="174" text-anchor="middle" font-size="11.5" fill="var(--diag-ink-muted)">JSONB 保存原生思考块签名</text>',

    '      <text x="707" y="255" text-anchor="middle" font-size="13" font-weight="700" fill="var(--diag-ink)">模型网关与工具执行器</text>',
    '      <text x="707" y="298" text-anchor="middle" font-size="12" font-weight="600" fill="var(--diag-ink)">上游流取消释放 GPU 算力</text>',
    '      <text x="707" y="320" text-anchor="middle" font-size="11.5" fill="var(--diag-ink-muted)">写操作携带幂等键与 OBO 令牌</text>',
    '      <text x="707" y="342" text-anchor="middle" font-size="11.5" fill="var(--diag-ink-muted)">长耗时写事务衔接 C1 Durable</text>',

    '      <text x="420" y="416" text-anchor="middle" font-size="12" fill="var(--diag-ink-muted)">实线：事件流 / 持久化与审批执行流 ｜ 虚线：用户中止控制信号（AbortController → 合成 tool_result 闭环）</text>',
    '    </svg>',
    '  </div>',
    '  <figcaption class="diagram-caption">图 C8-1：全栈 Agent 前后端交互架构。重点展示了如何通过 Redis 事件环缓冲解决刷新丢流，并通过双保险 Synthetic <code>tool_result</code> 修复守卫彻底杜绝用户中途点击 Stop 引发的次轮 HTTP 400。</figcaption>',
    '</figure>',

    '<ol class="step-timeline">',
    '  <li class="step-item">',
    '    <div class="step-head">',
    '      <span class="step-num">01</span>',
    '      <span class="step-title">高危写工具命中策略门禁，后端挂起运行并推送审批事件</span>',
    '      <span class="step-badge">HITL Pause</span>',
    '    </div>',
    '    <div class="step-body">',
    '      <p>当模型提议执行发邮件、改库或超额退款时，后端不直接调用外部 API，而是把 Run 状态置为 <code>awaiting_approval</code>、持久化待审批载荷，并推送 <code>event: approval_required</code>（含风险等级、变更前后 Diff 与影响行数）。</p>',
    '    </div>',
    '  </li>',
    '  <li class="step-item">',
    '    <div class="step-head">',
    '      <span class="step-num">02</span>',
    '      <span class="step-title">前端渲染风险 Diff 审批卡，支持用户审批或微调参数</span>',
    '      <span class="step-badge">Interactive Card</span>',
    '    </div>',
    '    <div class="step-body">',
    '      <p>用户可点击“批准”“拒绝（附原因让模型改方案）”或直接在表单里修改白名单可编辑字段（如把退款额从 500 改为 300），前端携带防重放 <code>Idempotency-Key</code> 提交 <code>POST /runs/{run_id}/approve</code>。</p>',
    '    </div>',
    '  </li>',
    '  <li class="step-item">',
    '    <div class="step-head">',
    '      <span class="step-num">03</span>',
    '      <span class="step-title">服务端二次复核权限与参数，执行工具并无缝续推 SSE</span>',
    '      <span class="step-badge">Zero-Trust Resume</span>',
    '    </div>',
    '    <div class="step-body">',
    '      <p><strong>绝不盲信前端回传的修改后参数</strong>——后端重新校验当前审批人身份与不可变策略字段，校验通过后执行工具（或将拒绝理由写入 <code>role: "tool"</code> 观测），随即恢复循环继续推送后续事件流。</p>',
    '    </div>',
    '  </li>',
    '</ol>',

    '<p><strong>高并发流式渲染背压、HTTP/2 多路复用与幂等提交防重：</strong>当并发活跃用户升至数千人时，前后端还必须补齐三道高并发工程细节：（1）<strong>前端渲染合批防抖</strong>：高吞吐推理引擎推流速率常达 <code>60–120 tokens/s</code>，每收到一个字符就触发 React 重排和全量 Markdown 表格重解析会把低端手机主线程直接卡死，应通过 <code>requestAnimationFrame</code>（<code>16–33 ms</code> 合批刷帧）配合增量解析与未闭合代码块缓冲消除页面闪烁；（2）<strong>强制 HTTP/2 / HTTP/3 规避 6 连接死锁</strong>：浏览器在 HTTP/1.1 下对同源域名仅允许建立 <code>6</code> 条长 TCP 连接，用户同时开 5 个对话标签页就会把普通 REST 接口全部饿死！全站 SSE 网关必须启用 HTTP/2 多路复用（单 TCP 承载百条并发流），并在 BFF 入口按 <code>user_id</code> 限制单用户活跃运行数（如 <code>&le; 3</code> 条，超限返回 <code>429 Retry-After</code>）；（3）<strong>客户端 <code>UUIDv7</code> 幂等键防重放</strong>：每次点击发送由前端生成唯一 <code>client_msg_id</code>，用户手抖连点或弱网重试时服务端基于唯一约束直接复用已创建的 <code>run_id</code>，杜绝重复计费与二次触发写工具。</p>',

    '<details class="optional-deep deep-runbook">',
    '  <summary>实操排障手册：AG-UI / Vercel AI Data Stream 事件帧映射与断线 Last-Event-ID 幂等续流排障清单</summary>',
    '  <div class="optional-deep-body">',
    '    <p><strong>一、统一协议帧映射（不向上透传厂商原始碎片）：</strong>无论是接入 <strong>AG-UI</strong>（<code>RUN_STARTED &rarr; TEXT_MESSAGE_CONTENT &rarr; TOOL_CALL_START / TOOL_CALL_ARGS / TOOL_CALL_END &rarr; STATE_DELTA &rarr; RUN_FINISHED</code>）还是 <strong>Vercel AI Data Stream</strong>（文本帧 <code>0:</code>、工具调用帧 <code>9:</code>、工具结果帧 <code>a:</code>、完成统计帧 <code>d:</code>），BFF 都应先将 OpenAI / Anthropic / Gemini 的异构增量块归一为内部 <code>RunEvent(run_id, seq, type, payload)</code>，再在出口做零状态协议编码，保证切换底层模型厂商时前端零改动。</p>',
    '    <p><strong>二、彻底消除 Redis 补发与实时订阅之间的“丢帧 / 重复帧”竞态：</strong>客户端携带 <code>Last-Event-ID: 42</code> 重连时，若服务端先查历史再订阅实时通道，两者之间的毫秒窗口会永久丢帧；正确顺序为三步原子操作：（1）<strong>先</strong>订阅实时 Pub/Sub 通道并将到达事件暂存进内存缓冲队列；（2）<strong>再</strong>从 Redis Stream 执行 <code>XRANGE run:{id} (42 +</code> 拉取历史缺失帧并下发，记录最后一条回放序号 <code>last_replayed_seq</code>；（3）<strong>最后</strong>排空内存缓冲队列中所有 <code>seq &gt; last_replayed_seq</code> 的事件并无缝切入实时透传——严格实现<strong>精确一次有序送达</strong>。</p>',
    '    <p><strong>三、事件环缓冲过期兜底：</strong>当用户锁屏超过 10 分钟重连、<code>Last-Event-ID</code> 已早于 Redis Stream 裁剪水位线时，服务端切忌假装正常继续推尾帧，而应立即下发 <code>event: resync_required</code> 指示前端重新拉取 PostgreSQL 规范快照 <code>GET /threads/{thread_id}</code>，确保 UI 状态与持久化真相完全一致。</p>',
    '  </div>',
    '</details>',

    '<h2 id="c8-guardrails-obo">二、输入/输出护栏、可逆 PII 令牌化与零信任 OBO 身份传播</h2>',
    '<p>当多租户 Agent 面向公网或全员开放时，光靠模型内置安全对齐远远不够——你必须在模型外围的确定性网关层同时解决三个问题：<strong>拦截恶意注入与违规内容</strong>、<strong>不让敏感 PII/密钥外泄给第三方 API 与日志</strong>、以及<strong>防止 Agent 滥用超级服务账号越权查数据</strong>。</p>',

    '<h3 id="c8-guardrails-pii">1. 护栏组件选型、可逆 PII 令牌化（Presidio）与同步/并行延迟权衡</h3>',
    '<p>生产护栏通常按“快路径确定性规则 &rarr; 轻量专用分类器 &rarr; 策略轨道引擎”三层组合：极速正则/熵值扫描拦截密钥与越狱特征（<code>&lt;2 ms</code>）；专用小模型（如 <strong>Meta Llama Guard 3/4</strong>、Prompt-Guard 分类器，<code>20–60 ms</code>）识别有害内容与越狱攻击；需要可编程对话流控制与主题边界约束时引入 <strong>NVIDIA NeMo Guardrails</strong>（Colang 规则轨道）；需要输出结构与多校验器组合时可选 <strong>Guardrails AI</strong>。</p>',
    '<p><strong>可逆 PII 令牌化（Reversible PII Tokenization，Microsoft Presidio 架构）：</strong>传统“粗暴脱敏”（直接把手机号替换为 <code>[REDACTED]</code>）会导致 Agent 彻底丧失业务可用性——用户说“帮我查下 <code>138-0013-8000</code> 的快递并把回执发到 <code>alice@corp.com</code>”，如果全部抹黑，后续工具根本不知道查谁。生产级解法是<strong>会话级可逆令牌化</strong>：</p>',
    '<ol>',
    '  <li><strong>入模前令牌替换：</strong>入口层用 Presidio Analyzer（叠加中文身份证号、手机号、银行卡、企业工号自定义识别器）将敏感实体替换为确定性占位符 <code>&lt;PII_PHONE_1&gt;</code>、<code>&lt;PII_EMAIL_1&gt;</code>，并将映射表加密存入<strong>短周期内存 Vault / Redis（严格绑定 <code>session_id</code> 且 TTL 自动销毁，严禁写入模型厂商请求与常规日志）</strong>。</li>',
    '  <li><strong>模型零接触明文推理：</strong>外部 LLM 全程只看到占位符，正常生成工具调用 <code>send_receipt(to="&lt;PII_EMAIL_1&gt;")</code> 与回答“已将回执发送至 <code>&lt;PII_EMAIL_1&gt;</code>”。</li>',
    '  <li><strong>可信边界受控还原（Detokenization）：</strong>仅在两个可信出口做还原——（a）返回流给<strong>原始登录用户本人</strong>渲染时还原；（b）在工具执行前，确认目标工具在白名单且具备合法权限后注入明文参数；同时在输出流上叠加 <strong>DLP 密钥扫描器</strong>（检测 <code>AKIA...</code>、<code>sk-...</code>、JWT、私钥块），防止从工具观测带回来的内部秘钥意外吐到聊天框。</li>',
    '</ol>',

    '<div class="formula-card">',
    '  <div class="formula-header">',
    '    <span>护栏延迟权衡方程（Sync Blocking vs Parallel Speculative）与模型级联成本方程</span>',
    '    <span class="formula-tag">LATENCY &amp; FINOPS · C8</span>',
    '  </div>',
    '  <div class="formula-expr">① 同步全缓冲护栏首字延迟: TTFT_sync = T_in_guard + T_llm_ttft + T_gen + T_out_guard\n' +
    '② 并行输入 + 滚动窗护栏: TTFT_par  = max(T_in_guard, T_llm_ttft) + T_chunk_dlp\n' +
    '③ 模型级联混合成本:       C_cascade = c_small + e &middot; c_large   (节省率 = 1 &minus; C_cascade / c_large)</div>',
    '  <dl class="formula-legend">',
    '    <div><dt>T_in_guard, T_llm_ttft</dt><dd>输入安全/越狱分类耗时（典型 120 ms）与 LLM 首字推理耗时（典型 320 ms）</dd></div>',
    '    <div><dt>T_gen, T_chunk_dlp</dt><dd>整段生成耗时（如 2,400 ms）与 16-token 滚动窗正则/熵 DLP 检测耗时（~15 ms）</dd></div>',
    '    <div><dt>c_small, c_large</dt><dd>快小模型与旗舰大模型每百万混合 Token 成本（例：$0.60 vs $15.00，25&times; 价差）</dd></div>',
    '    <div><dt>e</dt><dd>级联路由中小模型置信不足/校验未过而升级至旗舰模型的比例（例：25%）</dd></div>',
    '  </dl>',
    '  <div class="formula-intuition"><strong>数值验算：</strong>（1）<strong>护栏延迟对比：</strong>若采用同步全量输出审校（<code>120 + 320 + 2,400 + 180 = <strong>3,020 ms</strong></code>），用户面对长达 3 秒的白屏；改用<strong>输入分类与 LLM Prefill 异步并行（<code>max(120, 320) = 320 ms</code>）+ 流式滚动 DLP 窗口（<code>15 ms</code>）</strong>，有效 TTFT 骤降至 <strong><code>335 ms</code>（体感提速 <code>9.0&times;</code>）</strong>！注意边界：<strong>PII 令牌化（防外泄给云端）与不可逆写工具前的权限门禁必须保持同步阻塞</strong>，仅将纯文本软安全分类并行化；（2）<strong>Model Cascading 省钱账本：</strong>当 <code>c_small = $0.60</code>、<code>c_large = $15.00</code>、升级率 <code>e = 25%</code> 时，混合成本 <code>0.60 + 0.25 &times; 15.00 = <strong>$4.35 / 1M</strong></code>，相对全量跑旗舰直省 <strong><code>71.0%</code>（便宜 <code>3.45&times;</code>）</strong>！</div>',
    '</div>',

    '<h3 id="c8-rfc8693-obo">2. 零信任用户身份传播：RFC 8693 OBO（On-Behalf-Of）消灭“上帝账号”</h3>',
    '<p>企业落地 Agent 最危险的反模式之一，是给后端 Agent 进程配一张拥有全库读写权限的<strong>“上帝服务账号（God-Mode Service Account）”</strong>。只要普通员工在聊天框里问一句“帮我查查隔壁组未公开的并购方案”，或邮件里的间接提示词注入诱骗 Agent 读高管目录，服务账号就会畅通无阻地把机密读出来！</p>',
    '<p>生产级零信任标准是 <strong>OAuth 2.0 Token Exchange（RFC 8693）On-Behalf-Of（OBO）身份传播</strong>，与 <a class="cross-link" href="#c3/c3-mcp-security">↗ C3 MCP OAuth 2.1 + RFC 8707</a> 及 <a class="cross-link" href="#c6">↗ C6 CaMeL</a> 完美咬合：前端把已登录用户的短期 JWT（<code>subject_token</code>）交给 Agent 后端；当 Agent 需要调用下游工单/财务/MCP 服务时，后端连同自身工作负载身份（<code>actor_token</code>）向企业 IdP 发起 <code>grant_type=urn:ietf:params:oauth:grant-type:token-exchange</code>，并显式传入目标资源的 <code>audience</code>（RFC 8707）与收束后的 <code>scope</code>。IdP 签发一张 5 分钟短效 OBO 令牌，其有效权限严格等于 <strong>用户权限与 Agent 授权范围的交集</strong>（<code>Effective_Perm = User_Perm &cap; Agent_Scope</code>），且 JWT 中同时记录 <code>sub: "alice"</code> 与 <code>act: {"sub": "agent-billing-assistant"}</code>——既保证 Agent <strong>绝不能比发起用户拥有更高权限</strong>，又在审计日志里把“谁通过哪个 Agent 执行了什么操作”追踪得清清楚楚（类似地，<strong>Grok Build</strong>——原 Cursor——在 2026 年 12 月 7 日推出的多人协同 <code>@Build</code> 代理亦采用“团队级服务账号 + 按人独立鉴权、归因与计费”的企业身份边界）。</p>',
    '<p><strong>多租户纵深隔离与 OBO 凭据生命周期四条硬边界：</strong>除令牌交换本身外，面向数万企业多租户上线前还必须封死四类常见横向越权与凭据泄漏面：</p>',
    '<ul>',
    '  <li><strong>数据库行级隔离（Postgres RLS 兜底）：</strong>除应用 SQL 强制拼接 <code>tenant_id</code> 外，对 <code>threads / messages / run_events</code> 全表开启 PostgreSQL Row-Level Security 并在事务首行执行 <code>SET LOCAL app.tenant_id = $1</code>，即便某条接口漏写校验或遭 <code>thread_id</code> 越权探测（IDOR），存储层仍物理拒绝跨租户读取。</li>',
    '  <li><strong>OBO 令牌最小 TTL 与零入模纪律：</strong>换得的短效 OBO 令牌仅按 <code>(tenant_id, user_sub, audience, scope_hash)</code> 缓存在进程内存或加密 Redis 中且 <code>TTL &le; 300 s</code>，严禁写入数据库消息表、模型提示词或工具返回载荷，确保即便触发提示词注入也无法套取任何 Bearer Token。</li>',
    '  <li><strong>高危写工具的参数摘要防篡改：</strong>面对资金划拨、批量外发邮件或生产库变更等不可逆操作，即使持有合法 OBO 令牌仍必须挂起 HITL 审批，后端为待批调用生成服务端签名的规范参数摘要 <code>SHA-256(run_id || tool_call_id || canonical_args)</code>，审批提交时逐字复核摘要与策略边界，防止前端篡改或二次注入掉包参数。</li>',
    '  <li><strong>不可抵赖零明文审计日志：</strong>统一结构化审计日志固定落盘 <code>(trace_id, tenant_id, sub, act, aud, tool_name, arg_hash, decision, latency_ms)</code>，出口经确定性脱敏中间件强行擦除手机号、身份证与鉴权头，既满足等保/SOC2 追溯要求又杜绝日志侧二次泄密。</li>',
    '</ul>',

    '<figure class="diagram-figure">',
    '  <div class="diagram-scroll">',
    '    <svg class="tech-diagram" viewBox="0 0 840 448" role="img" aria-label="图 C8-2：生产级 Agent 护栏、可逆 PII 令牌化、RFC 8693 OBO 权限收束与 LLM 网关熔断级联路由全景">',
    '      <defs>',
    '        <marker id="c8-d2-arrow-data" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-ink)" />',
    '        </marker>',
    '        <marker id="c8-d2-arrow-ctrl" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-line)" />',
    '        </marker>',
    '      </defs>',
    '      <rect x="0" y="0" width="840" height="448" rx="6" fill="var(--diag-bg)" />',

    '      <!-- Band 1: Ingress Guard & Reversible PII -->',
    '      <rect x="16" y="60" width="218" height="252" rx="8" fill="var(--diag-coral)" stroke="var(--diag-coral-stroke)" stroke-width="1.5" />',
    '      <rect x="30" y="102" width="190" height="84" rx="6" fill="var(--diag-bg)" stroke="var(--diag-coral-stroke)" stroke-width="1.2" />',
    '      <rect x="30" y="202" width="190" height="94" rx="6" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.2" />',

    '      <!-- Band 2: LLM Gateway & FinOps -->',
    '      <rect x="272" y="60" width="280" height="252" rx="8" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.6" />',
    '      <rect x="286" y="102" width="252" height="58" rx="6" fill="var(--diag-bg)" stroke="var(--diag-blue-stroke)" stroke-width="1.2" />',
    '      <rect x="286" y="172" width="252" height="58" rx="6" fill="var(--diag-bg)" stroke="var(--diag-blue-stroke)" stroke-width="1.2" />',
    '      <rect x="286" y="242" width="252" height="58" rx="6" fill="var(--diag-slate)" stroke="var(--diag-slate-stroke)" stroke-width="1.2" />',

    '      <!-- Band 3: Multi-Provider Backends -->',
    '      <rect x="590" y="60" width="234" height="114" rx="8" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.5" />',
    '      <rect x="590" y="192" width="234" height="120" rx="8" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.5" />',

    '      <!-- Bottom Band: RFC 8693 OBO Identity Corridor -->',
    '      <rect x="16" y="330" width="808" height="72" rx="8" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.5" />',

    '      <!-- Legend -->',
    '      <rect x="16" y="412" width="808" height="26" rx="5" fill="var(--diag-slate)" stroke="var(--diag-slate-stroke)" stroke-width="1" />',

    '      <!-- Arrows -->',
    '      <line x1="234" y1="144" x2="268" y2="144" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#c8-d2-arrow-data)" />',
    '      <line x1="234" y1="248" x2="268" y2="248" stroke="var(--diag-line)" stroke-width="1.8" stroke-dasharray="5,3" marker-end="url(#c8-d2-arrow-ctrl)" />',
    '      <path d="M552 132 L572 132 L572 114 L586 114" fill="none" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#c8-d2-arrow-data)" />',
    '      <path d="M552 200 L572 200 L572 252 L586 252" fill="none" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#c8-d2-arrow-data)" />',
    '      <line x1="125" y1="312" x2="125" y2="326" stroke="var(--diag-ink)" stroke-width="1.9" marker-end="url(#c8-d2-arrow-data)" />',
    '      <line x1="707" y1="312" x2="707" y2="326" stroke="var(--diag-line)" stroke-width="1.8" stroke-dasharray="5,3" marker-end="url(#c8-d2-arrow-ctrl)" />',

    '      <!-- Text Layer -->',
    '      <text x="420" y="26" text-anchor="middle" font-size="15" font-weight="700" fill="var(--diag-ink)">护栏脱敏、LLM 网关熔断级联路由与 RFC 8693 OBO 身份传播全景</text>',
    '      <text x="420" y="45" text-anchor="middle" font-size="12" fill="var(--diag-ink-muted)">云端模型零接触 PII · 令牌桶与熔断阻断 429 雪崩 · 下游工具权限收束为 User ∩ Agent</text>',

    '      <text x="125" y="84" text-anchor="middle" font-size="13" font-weight="700" fill="var(--diag-ink)">入口/出口安全护栏层</text>',
    '      <text x="125" y="126" text-anchor="middle" font-size="12" font-weight="700" fill="var(--diag-ink)">可逆 PII 令牌化 (同步)</text>',
    '      <text x="125" y="147" text-anchor="middle" font-size="11.5" fill="var(--diag-ink-muted)">Presidio → &lt;PII_EMAIL_1&gt;</text>',
    '      <text x="125" y="168" text-anchor="middle" font-size="11.5" fill="var(--diag-ink-muted)">加密短 TTL Vault 仅出口还原</text>',

    '      <text x="125" y="226" text-anchor="middle" font-size="12" font-weight="700" fill="var(--diag-ink)">并行护栏与输出 DLP</text>',
    '      <text x="125" y="247" text-anchor="middle" font-size="11.5" fill="var(--diag-ink-muted)">Llama Guard / NeMo 并行</text>',
    '      <text x="125" y="268" text-anchor="middle" font-size="11.5" fill="var(--diag-ink-muted)">16-tok 滚动窗拦截密钥泄漏</text>',
    '      <text x="125" y="286" text-anchor="middle" font-size="11.5" fill="var(--diag-ink-muted)">不阻断首字流式体感</text>',

    '      <text x="412" y="84" text-anchor="middle" font-size="13" font-weight="700" fill="var(--diag-ink)">LLM 网关与 FinOps 控制面</text>',
    '      <text x="412" y="125" text-anchor="middle" font-size="12" font-weight="700" fill="var(--diag-ink)">RPM / TPM 双令牌桶 + 预算配额</text>',
    '      <text x="412" y="146" text-anchor="middle" font-size="11.5" fill="var(--diag-ink-muted)">预扣 + 完结返还 · Full Jitter 退避</text>',

    '      <text x="412" y="195" text-anchor="middle" font-size="12" font-weight="700" fill="var(--diag-ink)">意图路由与 Model Cascading</text>',
    '      <text x="412" y="216" text-anchor="middle" font-size="11.5" fill="var(--diag-ink-muted)">简单 75% 走快小模型 · 难题升级旗舰</text>',

    '      <text x="412" y="265" text-anchor="middle" font-size="12" font-weight="700" fill="var(--diag-ink)">滑动窗口 Circuit Breaker 熔断</text>',
    '      <text x="412" y="286" text-anchor="middle" font-size="11.5" fill="var(--diag-ink-muted)">错误率 &gt;25% 自动切备用云/厂商</text>',

    '      <text x="707" y="88" text-anchor="middle" font-size="13" font-weight="700" fill="var(--diag-ink)">Tier-1 快小模型（自建/低价）</text>',
    '      <text x="707" y="114" text-anchor="middle" font-size="11.5" fill="var(--diag-ink)">vLLM 8B–32B / Mini / Flash</text>',
    '      <text x="707" y="136" text-anchor="middle" font-size="11.5" fill="var(--diag-ink-muted)">承担 70–80% 常规分类/抽取/检索</text>',
    '      <text x="707" y="156" text-anchor="middle" font-size="11.5" fill="var(--diag-ink-muted)">低延迟 · 成本仅为旗舰 1/20–1/30</text>',

    '      <text x="707" y="220" text-anchor="middle" font-size="13" font-weight="700" fill="var(--diag-ink)">Tier-2 旗舰推理（多区热备）</text>',
    '      <text x="707" y="246" text-anchor="middle" font-size="11.5" fill="var(--diag-ink)">主区 API → Bedrock / Vertex 备区</text>',
    '      <text x="707" y="268" text-anchor="middle" font-size="11.5" fill="var(--diag-ink-muted)">跨厂商切换经 C1 Wire Projector</text>',
    '      <text x="707" y="288" text-anchor="middle" font-size="11.5" fill="var(--diag-ink-muted)">自动剥离源厂商加密思考签名</text>',

    '      <text x="420" y="356" text-anchor="middle" font-size="13" font-weight="700" fill="var(--diag-ink)">零信任 RFC 8693 OBO 身份传播链：User JWT (sub) + Agent Identity (act) → IdP 换取短效受众绑定令牌</text>',
    '      <text x="420" y="382" text-anchor="middle" font-size="12" fill="var(--diag-ink-muted)">有效权限严格收束为 User_Perm ∩ Agent_Allowed_Scope，绑定单一目标 aud (RFC 8707)，彻底废除“上帝服务账号”</text>',

    '      <text x="420" y="429" text-anchor="middle" font-size="12" fill="var(--diag-ink-muted)">实线：请求主干与令牌换取 ｜ 虚线：异步护栏中断信号与故障切换控制面</text>',
    '    </svg>',
    '  </div>',
    '  <figcaption class="diagram-caption">图 C8-2：生产级 Agent 的护栏、多厂商路由网关与 RFC 8693 OBO 身份传播全景图，兼顾合规脱敏、抗 429 雪崩与 FinOps 成本治理。</figcaption>',
    '</figure>',

    '<h2 id="c8-gateway-finops">三、LLM 网关运维、分级路由（Cascading）与 FinOps 预算控制</h2>',
    '<p>在单原型阶段，代码直接 <code>OpenAI(api_key=...)</code> 即可；但只要进入多团队、多租户生产运营，所有模型流量都应统一收口至 <strong>LLM API Gateway</strong>（底层推理集群与 K8s 路由衔接 <a class="cross-link" href="#a7">↗ A7</a>）：</p>',
    '<ul>',
    '  <li><strong>意图/难度分级路由与 Model Cascading：</strong>用零延迟规则、轻量路由模型或专用单步校准判分器（如 2026 年 12 月发布的 <strong>Google <code>Gemini Decision 2</code></strong>，单步多模态 Rubric / Yes-No 校准打分仅 <strong><code>$0.10 / 1M</code> 输入、<code>$0</code> 输出</strong>）将 FAQ、字段抽取、简单摘要导向低价/自建小模型，将跨文件推理与复杂工具规划路由至旗舰模型；更进一步，<strong>Model Cascading</strong> 先用小模型生成并经确定性校验器（单测/Schema/置信度）把关，仅在未通过时升级旗舰，上文已证可将总账单砍掉 <strong><code>~70%</code></strong>。</li>',
    '  <li><strong>RPM / TPM 双令牌桶与 Full-Jitter 退避：</strong>LLM 限流必须同时维护请求数（RPM）与 Token 数（TPM）两只令牌桶，并在发出前按 <code>input_tokens + max_tokens</code> 预扣额度、响应完成后按真实消耗返还差额。遭遇 <code>HTTP 429 / 503</code> 时，优先尊重响应头 <code>Retry-After</code>，否则必须采用 AWS <strong>Full Jitter 指数退避</strong> <code>sleep = Uniform(0, min(cap, base &times; 2^attempt))</code>，把同步重试波峰打散，杜绝惊群雪崩。</li>',
    '  <li><strong>滑动窗口 Circuit Breaker 熔断降级：</strong>为每个上游 Endpoint（如 Anthropic Direct、AWS Bedrock US-East、GCP Vertex、备用厂商）维护 60 秒滑动窗口：一旦 <code>5xx / 429 / timeout</code> 失败率突破 <code>25%</code>（且样本 &ge;20），熔断器立刻从 <code>CLOSED</code> 跳至 <code>OPEN</code>，后续流量在 30 秒冷却期内零等待直走备用通道，冷却后放行少量探针进入 <code>HALF_OPEN</code> 验证恢复；跨厂商降级时调用 <a class="cross-link" href="#c1/c1-thinking-token-protocol">↗ C1 Wire Projector</a> 清理源厂商专有签名块。</li>',
    '  <li><strong>网关选型与租户 FinOps 硬配额：</strong>中小团队快速落地可选 <strong>LiteLLM Proxy</strong>（支持 100+ 厂商、虚拟 Key 与按租户月度预算封顶，注意极高并发下 Python 进程横向扩容）或 <strong>Portkey</strong>（边缘低延迟缓存与可视化审计）；对极致低延迟（<code>&lt;1 ms</code>）与 MCP + LLM 统一治理有硬需求的云原生平台优选 <strong>Envoy AI Gateway</strong> 或 AAIF 托管的 Rust 网关 <strong>agentgateway</strong>。每个租户与单条 Agent Run 都必须设置 <strong>80% 软告警 + 100% 硬熔断（自动降级预算模型或返回 HTTP 402）</strong>，防止单条失控循环一夜烧穿季度预算。</li>',
    '</ul>',

    '<div class="math-block">',
    '  <div>TPM 预扣与结算: reserve = tok_in + max_tokens &nbsp;&rArr;&nbsp; refund = max(0, max_tokens &minus; tok_out_actual)</div>',
    '  <div>Full Jitter 退避: sleep_k = Uniform(0, min(T_cap, T_base &middot; 2^k)), &nbsp; 熔断条件: err_rate(60s) &ge; 25% &and; N &ge; 20</div>',
    '  <div class="math-note"><strong>工程直觉：</strong>若单次请求设 <code>max_tokens = 4,096</code> 而实际只吐出 <code>380</code> tokens，未做完结返还（Reconciliation）会让有效 TPM 吞吐白白腰斩 <code>4–8&times;</code>；叠加 Full Jitter 后，第 <code>k = 3</code> 次重试（<code>T_base = 0.5 s</code>）的等待时间均匀散落在 <code>[0, 4.0 s]</code> 区间而非在 <code>t = 4.0 s</code> 齐步撞墙，彻底消除 429 惊群雪崩。</div>',
    '</div>',

    '<div class="formula-card">',
    '  <div class="formula-header">',
    '    <span>LLM 网关 TPM 有效吞吐、级联尾延迟与重试放大方程（Gateway Capacity, Tail Latency &amp; Retry Storm）</span>',
    '    <span class="formula-tag">GATEWAY OPS · C8</span>',
    '  </div>',
    '  <div class="formula-expr">① TPM 预扣返还有效吞吐: QPS_max = (TPM_quota / 60) / (L_in + L_out_eff),   增益 = (L_in + L_out_max) / (L_in + L_out_actual)\n' +
    '② 级联均值 vs 尾延迟:   E[T_cas] = T_small + e &middot; T_large,   T_p95_cas &approx; T_small + T_large   (当升级率 e &ge; 0.05)\n' +
    '③ 无熔断重试流量放大:   A_retry = &Sigma;_{k=0}^R p_fail^k = (1 &minus; p_fail^{R+1}) / (1 &minus; p_fail)\n' +
    '④ 租户日消耗与双阈值:   Burn_day = Q_day &middot; (L_in &middot; c_in + L_out &middot; c_out) &middot; (1 + r_tool),   告警 80% / 硬封顶 100%</div>',
    '  <dl class="formula-legend">',
    '    <div><dt>TPM_quota, L_out_eff</dt><dd>租户每分钟 Token 限额与单请求有效输出占用（未返还取 <code>L_out_max</code>，返还后取 <code>L_out_actual</code>）</dd></div>',
    '    <div><dt>T_small, T_large, e</dt><dd>轻量模型与旗舰模型端到端耗时及级联升级比例（<code>e &ge; 5%</code> 时升级桶直接支配 P95 尾延迟）</dd></div>',
    '    <div><dt>p_fail, R, A_retry</dt><dd>上游 429/5xx 瞬时失败率、单请求盲目重试次数与总并发流量放大倍数</dd></div>',
    '    <div><dt>Burn_day, r_tool</dt><dd>租户日均账单消耗与平均工具往返放大系数（多步 ReAct 循环使单轮用户提问触发 <code>1 + r_tool</code> 次模型调用）</dd></div>',
    '  </dl>',
    '  <div class="formula-intuition"><strong>数值验算：</strong>（1）<strong>TPM 返还吞吐增益：</strong>设租户配额 <code>TPM_quota = 600,000 / min</code>（<code>10,000 tok/s</code>）、<code>L_in = 1,200</code>、<code>L_out_max = 4,096</code>、实际输出 <code>L_out_actual = 400</code>：未做完结返还时每请求锁死 <code>5,296</code> tok，峰值仅 <strong><code>1.89 QPS</code></strong>；启用返还结算后有效占用降至 <code>1,600</code> tok，峰值跃升至 <strong><code>6.25 QPS</code>（同配额吞吐白赚 <code>3.31&times;</code>）</strong>！（2）<strong>级联均值与尾延迟背离：</strong>当 <code>T_small = 0.50 s</code>、<code>T_large = 2.80 s</code>、<code>e = 25%</code> 时，平均延迟 <code>E[T_cas] = 0.50 + 0.25 &times; 2.80 = <strong>1.20 s</strong></code>（比直连旗舰快 <strong><code>2.33&times;</code></strong>），但 <code>25%</code> 升级桶落入 P95 造成尾延迟抬升至 <code>0.50 + 2.80 = <strong>3.30 s</strong></code>——因此强交互低尾延迟路径优先采用 <code>&lt;15 ms</code> 前置意图路由直接分流；（3）<strong>重试风暴量化：</strong>一旦上游限流失败率飙升至 <code>p_fail = 0.80</code> 且网关盲目重试 <code>R = 3</code> 次，流量瞬间放大 <code>A_retry = 1 + 0.80 + 0.64 + 0.512 = <strong>2.95&times;</strong></code>（<code>p_fail = 0.90</code> 时达 <strong><code>3.44&times;</code></strong>），而接入 60 秒滑动窗口熔断器后在数秒内切走流量，放大系数回落至 <code>~1.05&times;</code>。</div>',
    '</div>',

    '<details class="optional-deep deep-derivation">',
    '  <summary>实操推导：滑动窗口 Circuit Breaker 半开探针风暴抑制与租户 TPM 令牌桶预估—结算泄漏边界</summary>',
    '  <div class="optional-deep-body">',
    '    <p><strong>一、TPM 预扣返还的瞬时过预留与崩溃泄漏边界：</strong>在分布式多副本网关中，TPM 预扣必须由 Redis Lua 脚本原子执行（判断余量 + 扣减 <code>L_in + L_out_max</code> + 写入租约 ID）。在任意时刻，若有 <code>N_inflight</code> 条长流式请求同时在途，瞬时被多锁定的“幽灵配额”上界为 <code>&Delta;_over = N_inflight &middot; (L_out_max &minus; L_out_actual)</code>：例如 <code>50</code> 路并发且全部硬设 <code>max_tokens = 8,192</code>（实际平均只吐 <code>400</code> tok），即使完结返还无损，在途期间仍会瞬时虚占 <code>~390K</code> TPM 造成假性 429！工程解法有两条：（1）按任务类型收紧 <code>max_tokens</code>（分类/路由 <code>256</code>、常规问答 <code>1,536</code>、代码生成 <code>4,096–8,192</code>）；（2）为每笔预扣附加 <code>60–120 s</code> 租约 TTL，防止网关 Pod 崩溃重启未回调 <code>refund()</code> 导致租户配额永久泄漏。</p>',
    '    <p><strong>二、打破 Circuit Breaker 冷却期结束瞬间的“半开探针惊群”：</strong>许多手写熔断器只判断 <code>if time.monotonic() &gt;= open_until: allow()</code>，结果冷却 30 秒到期那一毫秒，积压的 200 个并发请求全部判定放行，瞬间把刚喘过气来的上游接口再次打死，形成周期性锯齿振荡（Flapping）。生产级三态熔断器在进入 <code>HALF_OPEN</code> 时必须使用原子 CAS 信号量严格限流探针数（如仅放行 <code>K = 3–5</code> 条探针请求，其余并发继续走备用通道），仅当连续探针成功率 <code>&ge; 80%</code> 才切回 <code>CLOSED</code>；若任意探针再遇 <code>429/5xx</code>，立即重回 <code>OPEN</code> 并将冷却窗口指数退避（<code>30 s &rarr; 60 s &rarr; 120 s</code>），直到上游彻底稳定。</p>',
    '  </div>',
    '</details>',

    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr><th scope="col">LLM 网关方案</th><th scope="col">技术栈与数据面延迟</th><th scope="col">核心能力（路由 / 预算 / 协议）</th><th scope="col">最适落地规模</th></tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>LiteLLM Proxy</strong></td><td>Python (FastAPI) · ~5–15 ms</td><td>100+ 模型统一接口、虚拟 Key、按团队/用户 FinOps 预算与 Fallback</td><td>中小团队与企业内部快速落地（高 QPS 需多副本横向扩展）</td></tr>',
    '      <tr><td><strong>Portkey</strong></td><td>JS / Edge 托管 · ~2–8 ms</td><td>语义缓存、可视化路由规则、多区自动重试与审计日志</td><td>重 SaaS 开箱体验与快速合规审计的增长期团队</td></tr>',
    '      <tr><td><strong>Envoy AI Gateway / agentgateway</strong></td><td>C++ Envoy / Rust (AAIF) · <strong>&lt;1 ms</strong></td><td>超高并发 L7 限流、Token 计量、MCP + LLM 统一零信任治理</td><td>大流量 K8s 云原生平台与强安全合规基础设施团队</td></tr>',
    '      <tr><td><strong>自研薄网关</strong></td><td>Go / Rust / FastAPI · 1–3 ms</td><td>精准掌控思考块 Wire Projection、定制 OBO 与私有计费账本</td><td>仅接 2–3 家核心厂商且需深度绑定业务数据库的产品团队</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',

    '<p><strong>语义缓存红线、跨厂商降级契约与多维 FinOps 成本归因：</strong>在网关上开启优化特性时有三道高频暗礁必须提前设防：（1）<strong>严禁在带用户状态或 ACL 场景盲开语义缓存（Semantic Cache）</strong>——按余弦相似度 <code>&gt; 0.92</code> 复用历史回答看似省钱，却极易把 A 客户的私人账单或机密文档摘要误返回给提问相似的 B 客户！语义缓存仅适用于完全公开、无状态的 FAQ 问答，且缓存键必须强制分区包含 <code>(tenant_id, acl_hash, model_ver, prompt_hash)</code> 并设高阈值（<code>&ge; 0.97</code>），个性对话与 Agent 任务应老老实实依靠无串话风险的精确前缀 Prompt Caching；（2）<strong>跨厂商降级必须校验工具 Schema 与思考块兼容</strong>——从主厂商切往备用云/异构模型时，除通过 <a class="cross-link" href="#c1/c1-thinking-token-protocol">↗ C1 Wire Projector</a> 剥离源厂商加密思考签名外，还需自动适配各家 JSON Schema 严格模式差异（如 <code>additionalProperties: false</code> 与可空字段写法），并在降级路由上线前跑通双厂商工具契约回归集；（3）<strong>细粒度 FinOps 计费标签</strong>——每条网关响应必须将 <code>(tenant_id, feature_id, route_tier, cache_read_tokens, cache_write_tokens, escalated_from_small)</code> 六维字段写入异步计费流水表，让产品与财务按功能模块精准核算单位经济性（Unit Economics），避免月底只剩一张查不清谁烧钱的云厂商总账单。</p>',

    '<h2 id="c8-framework-selection">四、裸 SDK vs 主流 Agent 框架客观对比与选型决策树</h2>',
    '<p>工程圈最耗费口舌却最容易被营销带偏的争论就是“到底用哪个 Agent 框架”。判断框架是否值得引入的核心标尺只有一个：<strong>它帮你省掉的样板代码价值，是否大于抽象泄漏、升级破坏与黑盒排障的长期税负？</strong>下表按 5 个真实生产维度横向解剖 10 种主流方案：</p>',

    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr><th scope="col">方案 / 框架</th><th scope="col">抽象泄漏与调试透明度</th><th scope="col">流式 UX / HITL 支持</th><th scope="col">状态持久化与恢复</th><th scope="col">最佳适用场景与避坑提示</th></tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>裸 SDK</strong><br>(<code>openai</code> / <code>anthropic</code> / <code>httpx</code>)</td><td><strong>极佳（零抽象税）</strong>：请求体、缓存前缀、思考块 100% 透明可见</td><td>自建 SSE 约 100 行代码，完全贴合业务协议</td><td>直连 Postgres + <a class="cross-link" href="#c1">↗ C1</a> Temporal/DBOS，无框架锁死</td><td><strong>核心产品 IP、对成本/延迟敏感、深度定制 Harness 首选</strong>（0/11 编码脚手架用重框架）</td></tr>',
    '      <tr><td><strong>Pydantic AI</strong><br>(Python · <code>v2.85.0</code> + Harness &amp; Pax 1.0, 2026-12-28)</td><td><strong>优秀</strong>：FastAPI 风格强类型依赖注入；<code>v2.84–2.85</code> 推出 Harness/Pax 1.0、<code>MCP(include_skills=True)</code> 与语音权限/来源追踪（<code>with_authority()</code> / <code>pydantic_ai.all_messages</code> OTel）</td><td>原生流式结构化、AG-UI、<code>InContextCompaction</code> 与中断工具标为未知结果不重跑（<code>#18818</code>）</td><td><code>DurableEngineSuite</code> 原生适配 Temporal / DBOS / Prefect / Hatchet</td><td><strong>Python 后端首选轻量层</strong>；务必升至 <code>&ge;v2.80.0</code> 修复 4 项安全漏洞（<code>CVE-2026-148141/148247</code> SSRF 与 <code>CVE-2026-148142</code> MCP App 凭证泄露至 VercelAI/AG-UI 适配器）</td></tr>',
    '      <tr><td><strong>Vercel AI SDK</strong><br>(TS · <code>ai@7.1.22</code>, 2026-12-28)</td><td><strong>优秀</strong>：薄封装多厂商，配套 <code>@ai-sdk/workflow@2.0.144</code>、<code>@ai-sdk/harness@2.0.16</code> 与 <code>@ai-sdk/gateway@4.0.182</code></td><td><strong>业界标杆</strong>：<code>useChat</code>、Generative UI 与工具审批流（<code>7.1.22</code> 修复 <code>processUIMessageStream</code> 审批重放二次方查找退化）</td><td>提供消息转换钩子，持久化由应用 DB 或 Workflow 掌控</td><td><strong>Next.js / TS 全栈 Web 应用首选</strong>；复杂长程后台工作流仍建议配后端持久队列</td></tr>',
    '      <tr><td><strong>OpenAI Agents SDK</strong><br>(Python <code>v0.30.0</code> / <code>v1.0.0-alpha.7</code>, 2026-12)</td><td><strong>良好</strong>：<code>v0.30.0</code> 新增类型化 A2A Client/Executor 与 MCP SDK <code>v2.3.0</code>；<code>v1.0.0-alpha</code> 架构重写将<strong>编译版 Rust Codex Harness 嵌入 Python</strong>（Code Mode + Stored Responses）</td><td>内建流式事件、逐 MCP 工具 Guardian 审核与严格 MCP v2 输出 Schema DoS 预算（2,048 节点 / 64 KiB / 32 层）</td><td>内置轻量 Session；<code>v1.0-alpha</code> 新增实验性 Temporal 适配器</td><td>需快速搭建多角色 Handoff、护栏与原生 A2A/MCP 安全网关的团队</td></tr>',
    '      <tr><td><strong>Claude Agent SDK</strong><br>(TS / Python)</td><td><strong>中高</strong>：直接复用生产级编码循环（对齐 Claude Code <code>v2.1.358</code>）、Hooks 与 <code>SKILL.md</code></td><td>原生流式块、<code>PreToolUse</code> 拦截、<code>sandbox.filesystem.ask</code> 与权限审批</td><td>内置会话恢复与最高 64 路子代理隔离</td><td>构建编码、运维、文件/终端自动化与深研类自主 Harness 的高起点</td></tr>',
    '      <tr><td><strong>LangGraph</strong><br>(Python <code>v1.3.6</code> / <code>checkpoint 4.4.2</code>, 2026-12-22)</td><td><strong>中等</strong>：显式图节点清晰；<code>checkpoint 4.4.2</code> 新增 <code>TranscriptChannel</code> 与检查点一致性套件（弃用 Python 3.10）</td><td>原生 <code>interrupt()</code> HITL 挂起、时间旅行与流式事件</td><td>内置 Postgres Checkpointer（注意 <a class="cross-link" href="#c1">↗ C1</a> 写副作用仍须幂等）</td><td><strong>复杂多分支审批流、人工反复回退修改状态</strong>的企业业务流程</td></tr>',
    '      <tr><td><strong>Google ADK</strong><br>(Python <code>v2.17.1</code> / <code>v1.40.0</code>, 2026-12-17~18)</td><td><strong>良好</strong>：默认开启 <strong><code>DYNAMIC_INSTRUCTION_ROUTING</code></strong>（把动态指令移出 <code>system_instruction</code> 保护 KV 缓存！）、<code>to_mcp_server</code> 与 <code>GeminiDecisionsClassifier</code>（直连 <code>gemini-decision-2</code>）</td><td>原生 MCP、A2A（默认拒绝式 <code>FileUriPolicy</code> 防 SSRF）、<code>ModelArmorPlugin</code> SSE 缓冲与内置 <code>adk eval</code>（<code>pass@k</code> + <code>pass^k</code>）</td><td>Session/Artifact 抽象 + <code>OpenSandboxEnvironment</code> / E2B / Daytona 沙箱（已移除 Visual Agent Builder）</td><td>多模态实时交互、企业多语言栈及深度集成 A2A / GCP / OpenSandbox 的团队</td></tr>',
    '      <tr><td><strong>Microsoft Agent Framework (MAF)</strong><br>(1.0+ GA · <code>python-1.29.0</code> / <code>dotnet-1.29.0</code>, 2026-12)</td><td><strong>良好</strong>：正式取代并收编已于 <strong>2026-11-20 只读归档的 <code>microsoft/autogen</code></strong>（终版 <code>python-v0.7.5</code>）与 Semantic Kernel，提供 <code>AgentLoopMiddleware</code>（Token/成本/时间预算）</td><td>原生宿主 MCP + A2A + AG-UI，支持跨重试与压缩保留信息流污点标签（<code>#9879 / #10784</code>）</td><td>多语言图/工作流持久化 + Hyperlight / Monty 安全沙箱</td><td><strong>.NET / Azure 企业与原 AutoGen/SK 用户唯一官方迁移目标</strong>；新建项目切勿再引入已归档的 AutoGen</td></tr>',
    '      <tr><td><strong>CrewAI</strong><br>(Python)</td><td><strong>偏低（隐藏 Prompt 多）</strong>：角色剧本封装深，调优前缀缓存与精细排障阻力大</td><td>提供 Flow 混合编排与基础人工输入钩子</td><td>内置记忆与 Flow 状态存储</td><td>极速搭建业务部门 PoC 演示；进入高并发精细成本控制阶段常需剥离重写</td></tr>',
    '      <tr><td><strong>LlamaIndex</strong><br>(Workflows)</td><td><strong>良好（偏数据管道）</strong>：事件驱动 Workflow 清晰，连接器生态最全</td><td>支持事件流与审批步骤挂起</td><td>强在文档摄取索引与多存储抽象</td><td><strong>多数据源企业 RAG 摄取层首选</strong>；在线查询路径建议保持薄封装便于控延迟</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',

    '<div class="compare-grid">',
    '  <div class="compare-col" data-tone="ok">',
    '    <div class="compare-col-title">✓ 架构选型决策树（3 分钟拍板）</div>',
    '    <ul>',
    '      <li><strong>TS/Next.js 全栈交互产品：</strong>前端/BFF 用 <code>Vercel AI SDK</code>（或 AG-UI）负责流式 UX，复杂工具后台用薄服务封装。</li>',
    '      <li><strong>Python 后端构建核心 Agent：</strong>默认选 <strong>裸 SDK</strong> 或 <strong>PydanticAI</strong>；若含大量跨小时审批挂起再叠加 Temporal/DBOS 或 LangGraph。</li>',
    '      <li><strong>文档摄取繁重：</strong>用 Docling/MinerU 或 LlamaIndex 做离线 ETL，在线查询层保持直连 SQL/精排透明可控。</li>',
    '    </ul>',
    '  </div>',
    '  <div class="compare-col" data-tone="warn">',
    '    <div class="compare-col-title">⚠ 无论选谁都必须守住的解耦红线</div>',
    '    <ul>',
    '      <li><strong>业务工具逻辑零框架依赖：</strong>所有核心函数写为纯 Python/TS 函数 + Pydantic/Zod 模型，绝不把框架装饰器渗入领域层。</li>',
    '      <li><strong>保留原始线协议日志：</strong>确保能一键打印实际发往 LLM 的完整 JSON Payload，否则你永远查不清前缀缓存为什么击穿。</li>',
    '      <li><strong>先写 50 条回归评测再换框架：</strong>没有评测集护航的“换框架重构”只会制造看不见的行为退化。</li>',
    '    </ul>',
    '  </div>',
    '</div>',

    '<h2 id="c8-day1-eval-capstone">五、中小团队 Day-1 评测迭代闭环与全栈 Capstone 架构蓝图</h2>',
    '<p>很多团队读完学术论文或大厂分享后，误以为做评测必须先雇 10 个标注员标 5,000 条数据、再上复杂的裁判校准统计——结果一拖三个月上线时完全“裸奔”。实际上，从 0 起步的 <strong>Day-1 务实评测飞轮</strong>只需 2 天即可运转起来，并在规模长大后平滑衔接 <a class="cross-link" href="#c6">↗ C6 的 <code>pass^k</code> / <code>Cohen&rsquo;s &kappa;</code> / Rogan–Gladen</a> 与 <a class="cross-link" href="#b8">↗ B8 的通用模型评测</a>：</p>',

    '<ol class="step-timeline">',
    '  <li class="step-item">',
    '    <div class="step-head">',
    '      <span class="step-num">01</span>',
    '      <span class="step-title">人工精读 50–100 条真实 Trace 做错误分类（Open &rarr; Axial Coding）</span>',
    '      <span class="step-badge">Day 1 · 零标注起步</span>',
    '    </div>',
    '    <div class="step-body">',
    '      <p>别拍脑袋编评测维度！从内测或灰度日志里导出 <strong>50–100 条完整 Trace</strong>（含输入、工具调用、RAG 证据与最终输出），由主程与业务专家一起逐条审阅，先随手写下原始错误批注（<strong>Open Coding</strong>），再归并成 5–8 个互斥的具体故障桶（<strong>Axial Coding</strong>，如“量纲单位错”“ACL 过过滤”“引用过期政策”“点 Stop 悬空 400”）。这一步发现的真问题胜过十套通用榜单。</p>',
    '    </div>',
    '  </li>',
    '  <li class="step-item">',
    '    <div class="step-head">',
    '      <span class="step-num">02</span>',
    '      <span class="step-title">优先编写确定性 <code>pytest</code> 断言集（消灭 80% 主观裁判噪声）</span>',
    '      <span class="step-badge">Day 2 · 零幻觉单测</span>',
    '    </div>',
    '    <div class="step-body">',
    '      <p>把归纳出的故障模式立刻转化为 <strong>50–100 条黄金 <code>pytest</code> 回归用例</strong>：能用代码断言的绝不请 LLM 打分——校验工具调用顺序、参数类型与单位范围、零 PII/密钥外泄正则、RAG <code>Recall@5</code> 命中、禁止越权召回以及单任务成本/延迟上限；仅对真正开放的措辞质量保留极简二元（Pass/Fail）裁判，待样本扩大后按 <a class="cross-link" href="#c6">↗ C6</a> 核验人工一致率 <code>&kappa;</code>。</p>',
    '    </div>',
    '  </li>',
    '  <li class="step-item">',
    '    <div class="step-head">',
    '      <span class="step-num">03</span>',
    '      <span class="step-title">接入 GitHub Actions CI 门禁（配对显著性 + 成本/延迟红线）</span>',
    '      <span class="step-badge">Every PR Gate</span>',
    '    </div>',
    '    <div class="step-body">',
    '      <p>每次修改 Prompt、工具 Schema、分块参数或升级模型权重，CI 自动在隔离测试集上跑黄金回归，执行<strong>基线 vs 候选配对对比</strong>（避免把 2% 随机抖动误判为提升或退化），并卡死三条红线：<strong>核心安全/工具断言 100% 通过</strong>、整体通过率不回退 <code>&gt; 2 pp</code>、单任务平均成本与 P95 延迟不超标 <code>&gt; 15%</code>。</p>',
    '    </div>',
    '  </li>',
    '  <li class="step-item">',
    '    <div class="step-head">',
    '      <span class="step-num">04</span>',
    '      <span class="step-title">影子流量 &rarr; 金丝雀放量 &rarr; 线上坏例回流黄金集</span>',
    '      <span class="step-badge">Closed Flywheel</span>',
    '    </div>',
    '    <div class="step-body">',
    '      <p>通过 CI 的新版本先跑 24 小时<strong>影子流量（Shadow Replay）</strong>对比输出与成本差异，再按 <code>5% &rarr; 25% &rarr; 100%</code> 金丝雀放量，实时监控用户点击 Stop 率、工具报错率与差评率；每周将线上新增坏例清洗沉淀进黄金 <code>pytest</code> 集，形成越跑越稳的数据飞轮。</p>',
    '    </div>',
    '  </li>',
    '</ol>',

    '<h3 id="c8-capstone-blueprint">跨轨 Capstone 实战蓝图：把 F3 &rarr; A7/A8 &rarr; B7/B8 &rarr; C7/C8 串成一套完整生产系统</h3>',
    '<p>走到这里，你已经打通了本课程 L0&rarr;L2 全栈大模型工程的每一块拼图。下表给出一个可直接落地的<strong>企业多租户知识与业务执行 Agent 端到端 Capstone 架构</strong>，清晰标定每一层对应哪一章的核心工程武器以及后续如何向 L3 前沿平滑演进：</p>',

    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr><th scope="col">系统分层</th><th scope="col">L0–L2 落地选型与关键配置</th><th scope="col">对应课程章节</th><th scope="col">规模扩大后的 L3 进阶路径</th></tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>1. 底层认知与单卡验证</strong></td><td>算清 Token 账本、KV 显存与单卡屋顶线，跑通首个本地 8B 接口与基础工具调用</td><td><a class="cross-link" href="#f1">↗ F1</a> · <a class="cross-link" href="#f2">↗ F2</a> · <a class="cross-link" href="#f3">↗ F3</a></td><td>深入硅片屋顶线（<a class="cross-link" href="#a1">↗ A1</a>）与定制 Triton/FA-4 算子（<a class="cross-link" href="#a2">↗ A2</a>）</td></tr>',
    '      <tr><td><strong>2. 自建快模型推理平台</strong></td><td>vLLM 部署 AWQ/FP8 8B–32B 承担路由/分类/PII/精排，K8s <code>InferencePool</code> + KEDA 按 KV 压力扩缩，<code>vllm bench</code> 压测</td><td><a class="cross-link" href="#a7">↗ A7</a> · <a class="cross-link" href="#a8">↗ A8</a></td><td>Prefix 缓存卸载与 PD 分离/Wide-EP（<a class="cross-link" href="#a3">↗ A3</a> · <a class="cross-link" href="#a4">↗ A4</a>）</td></tr>',
    '      <tr><td><strong>3. 领域微调与底座验收</strong></td><td>用高置信线上 Trace 做 <strong>QLoRA/LoRA</strong> 蒸馏轻量专用模型，经 <code>lm-eval-harness</code> + 词表无关 <code>BPB</code> 门禁验收</td><td><a class="cross-link" href="#b7">↗ B7</a> · <a class="cross-link" href="#b8">↗ B8</a></td><td>大规模 5D 并行预训练与异步 RLVR（<a class="cross-link" href="#b2">↗ B2</a> · <a class="cross-link" href="#b4">↗ B4</a> · <a class="cross-link" href="#b6">↗ B6</a>）</td></tr>',
    '      <tr><td><strong>4. 知识检索与核心循环</strong></td><td>Docling 解析 + Contextual Hybrid RAG（<code>pgvector</code> HNSW + BM25 + RRF + Rerank + ACL 预过滤）+ 零框架核心循环</td><td><a class="cross-link" href="#c7">↗ C7</a> · <a class="cross-link" href="#labs/lab-rag">↗ Lab 11</a></td><td>XGrammar-2 约束解码、KV 经济学与 MCP/Firecracker（<a class="cross-link" href="#c1">↗ C1</a>–<a class="cross-link" href="#c3">↗ C3</a>）</td></tr>',
    '      <tr><td><strong>5. 全栈产品、安全与评测</strong></td><td>FastAPI SSE + Stop 悬空修复 + Presidio PII + RFC 8693 OBO + 熔断级联网关 + <code>pytest</code> CI 回归门禁</td><td><strong>本章 C8</strong></td><td>多智能体协同、<code>pass^k</code> / <code>&kappa;</code> 校准、OTel 与 CaMeL（<a class="cross-link" href="#c5">↗ C5</a> · <a class="cross-link" href="#c6">↗ C6</a>）</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',

    '<p><strong>面向 5 万多租户公测前的 72 小时生产就绪门禁（Launch Readiness Gate）：</strong>在把上述全栈蓝图正式开放给真实租户前，建议以混沌注入与自动化压测一次性验透四条底线：（1）<strong>断流与悬空混沌测试</strong>——在并发 SSE 压测期间对 <code>10%</code> 正在执行工具的请求随机触发浏览器 <code>AbortController</code> 与 Pod <code>SIGKILL</code>，验证次轮对话 <code>HTTP 400</code> 发生率严格等于 <code>0</code> 且 <code>Last-Event-ID</code> 续流零丢帧；（2）<strong>上游限流故障演练</strong>——在网关模拟主厂商连续 <code>90 秒</code> 返回 <code>HTTP 429</code>，验证 60 秒滑动窗口熔断器在 <code>&lt; 5 秒</code> 内切走备用区、无重试风暴放大，且恢复期探针平滑收拢；（3）<strong>跨租户越权与 PII 红队抽检</strong>——构造含真实格式身份证、银行卡、API Key 与跨部门越权提问的对抗样本，逐一核验上游请求体、输出流与 OTel/日志平台零明文落盘且 OBO 令牌严格拒绝越权访问；（4）<strong>CI 回归与单任务成本封顶</strong>——跑满 50–100 条黄金 <code>pytest</code> 回归集并演练租户预算触发 80% 告警与 100% 自动降级链路，确保值班第一周睡得着觉。</p>',

    '<details class="optional-deep deep-spec">',
    '  <summary>树状分支对话 PostgreSQL Schema 与 AG-UI 增量事件契约细节</summary>',
    '  <div class="optional-deep-body">',
    '    <p>为同时支持“编辑第 N 轮提问生成新分支”“跨设备刷新续流”与“多厂商原生思考块保真”，线程数据库建议拆为三张核心表：</p>',
    '    <ul>',
    '      <li><strong><code>threads</code>：</strong><code>(thread_id UUID PK, tenant_id TEXT, user_id TEXT, active_leaf_id UUID, created_at TIMESTAMPTZ)</code>，多租户所有查询强制带 <code>WHERE tenant_id = $1 AND user_id = $2</code>。</li>',
    '      <li><strong><code>messages</code>：</strong><code>(msg_id UUID PK, thread_id UUID, parent_id UUID NULL, role TEXT, content TEXT, tool_calls JSONB, tool_call_id TEXT, raw_provider_blocks JSONB, run_id UUID, is_synthetic_cancel BOOLEAN DEFAULT FALSE, created_at TIMESTAMPTZ)</code>。通过 <code>WITH RECURSIVE</code> 从 <code>active_leaf_id</code> 回溯根节点即可在 <code>&lt;2 ms</code> 内拿到当前分支完整线性历史。</li>',
    '      <li><strong><code>run_events</code>（或 Redis Stream）：</strong><code>(run_id, seq BIGSERIAL, event_type, payload JSONB)</code>；浏览器重连携带 <code>Last-Event-ID: 42</code> 时，服务端执行 <code>SELECT * FROM run_events WHERE run_id=$1 AND seq &gt; 42 ORDER BY seq</code> 后再订阅实时 Pub/Sub，实现零丢帧续传。</li>',
    '    </ul>',
    '  </div>',
    '</details>',

    '<h2 id="c8-code-skeleton">六、生产级代码实现：SSE 断流修复、护栏熔断网关与 pytest CI 门禁</h2>',
    '<p>以下三组代码直接对应本章三条核心工程防线：（1）FastAPI 多事件 SSE + <code>Last-Event-ID</code> 续传 + <code>request.is_disconnected()</code> 悬空 <code>tool_use</code> 自动修补骨架；（2）可逆 PII 令牌化 Vault + 异步并行输入护栏 + RPM/TPM 令牌桶与三态滑动窗口熔断级联网关；（3）Day-1 确定性 <code>pytest</code> 回归评测集与 GitHub Actions CI 门禁配置。</p>',

    '<div class="code-tabs" data-code-tabs>',
    '  <div class="code-tablist" role="tablist" aria-label="C8 SSE 悬空工具修复、护栏熔断网关与 pytest CI 门禁代码">',
    '    <button type="button" role="tab" aria-selected="true" data-tab-idx="0">FastAPI SSE 与悬空修复 (Python)</button>',
    '    <button type="button" role="tab" aria-selected="false" data-tab-idx="1">PII 护栏与熔断级联网关 (Python)</button>',
    '    <button type="button" role="tab" aria-selected="false" data-tab-idx="2">Day-1 pytest CI 门禁 (Python/YAML)</button>',
    '  </div>',
    '  <div class="code-tab-panel" role="tabpanel" data-tab-idx="0">',
    '    <pre class="code-block" data-title="fastapi_sse_stop_repair.py"><code data-lang="python">' +
    'import asyncio\n' +
    'import json\n' +
    'from typing import Any, AsyncIterator\n' +
    'from fastapi import FastAPI, Header, Request\n' +
    'from fastapi.responses import StreamingResponse\n' +
    '\n' +
    'app = FastAPI()\n' +
    '\n' +
    'def repair_dangling_tool_calls(messages: list[dict[str, Any]]) -&gt; list[dict[str, Any]]:\n' +
    '    """双保险守卫（取消时 + 每轮加载 Pre-Flight）：为悬空 tool_use 补齐 synthetic tool_result。"""\n' +
    '    answered_ids = {m["tool_call_id"] for m in messages if m.get("role") == "tool" and m.get("tool_call_id")}\n' +
    '    repaired: list[dict[str, Any]] = []\n' +
    '    for msg in messages:\n' +
    '        repaired.append(msg)\n' +
    '        if msg.get("role") == "assistant" and msg.get("tool_calls"):\n' +
    '            for tc in msg["tool_calls"]:\n' +
    '                if tc["id"] not in answered_ids:\n' +
    '                    repaired.append({\n' +
    '                        "role": "tool",\n' +
    '                        "tool_call_id": tc["id"],\n' +
    '                        "is_synthetic_cancel": True,\n' +
    '                        "content": json.dumps({\n' +
    '                            "status": "cancelled_by_user",\n' +
    '                            "error": "Execution aborted before completion; treat external state as uncertain.",\n' +
    '                        }),\n' +
    '                    })\n' +
    '                    answered_ids.add(tc["id"])\n' +
    '    return repaired\n' +
    '\n' +
    'def format_sse(seq: int, event: str, payload: dict[str, Any]) -&gt; str:\n' +
    '    return f"id: {seq}\\nevent: {event}\\ndata: {json.dumps(payload, ensure_ascii=False)}\\n\\n"\n' +
    '\n' +
    '@app.post("/threads/{thread_id}/runs/stream")\n' +
    'async def stream_agent_run(\n' +
    '    thread_id: str,\n' +
    '    request: Request,\n' +
    '    last_event_id: str | None = Header(default=None, alias="Last-Event-ID"),\n' +
    ') -&gt; StreamingResponse:\n' +
    '    # 实际生产从 Postgres 沿 active_leaf_id 读取并立即执行 Pre-Flight 悬空修复\n' +
    '    thread_messages: list[dict[str, Any]] = repair_dangling_tool_calls([])\n' +
    '\n' +
    '    async def event_gen() -&gt; AsyncIterator[str]:\n' +
    '        seq = int(last_event_id) if (last_event_id and last_event_id.isdigit()) else 0\n' +
    '        in_flight_tool_id: str | None = None\n' +
    '        try:\n' +
    '            seq += 1\n' +
    '            yield format_sse(seq, "thinking_delta", {"delta": "正在核对订单与权限..."})\n' +
    '            # 模拟进入工具调用：先落盘 assistant(tool_calls) 并登记 in_flight_tool_id\n' +
    '            in_flight_tool_id = "call_live_01"\n' +
    '            thread_messages.append({\n' +
    '                "role": "assistant", "content": "",\n' +
    '                "tool_calls": [{"id": in_flight_tool_id, "type": "function", "function": {"name": "query_billing", "arguments": "{}"}}],\n' +
    '            })\n' +
    '            seq += 1\n' +
    '            yield format_sse(seq, "tool_call_progress", {"tool": "query_billing", "status": "running"})\n' +
    '\n' +
    '            for step in range(5):\n' +
    '                if await request.is_disconnected():\n' +
    '                    raise asyncio.CancelledError("Client clicked Stop / closed SSE")\n' +
    '                await asyncio.sleep(0.2)\n' +
    '\n' +
    '            thread_messages.append({"role": "tool", "tool_call_id": in_flight_tool_id, "content": \'{"ok":true}\'})\n' +
    '            in_flight_tool_id = None\n' +
    '            seq += 1\n' +
    '            yield format_sse(seq, "text_delta", {"delta": "已完成账单核对。"})\n' +
    '            seq += 1\n' +
    '            yield format_sse(seq, "done", {"status": "completed"})\n' +
    '        except asyncio.CancelledError:\n' +
    '            # 关键：用户点击 Stop 中断时立刻闭合悬空 tool_use，避免次轮 HTTP 400！\n' +
    '            if in_flight_tool_id is not None:\n' +
    '                thread_messages[:] = repair_dangling_tool_calls(thread_messages)\n' +
    '                # await db.persist_messages(thread_id, thread_messages)\n' +
    '            raise\n' +
    '\n' +
    '    return StreamingResponse(\n' +
    '        event_gen(), media_type="text/event-stream",\n' +
    '        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},\n' +
    '    )' +
    '</code></pre>',
    '  </div>',
    '  <div class="code-tab-panel" role="tabpanel" data-tab-idx="1" hidden>',
    '    <pre class="code-block" data-title="guardrail_pii_gateway.py"><code data-lang="python">' +
    'import asyncio\n' +
    'from collections import deque\n' +
    'import random\n' +
    'import re\n' +
    'import time\n' +
    'from typing import Any, Awaitable, Callable\n' +
    '\n' +
    'PII_PATTERNS = [\n' +
    '    ("EMAIL", re.compile(r"[a-zA-Z0-9_.+-]+@[a-zA-Z0-9-]+\\.[a-zA-Z0-9-.]+")),\n' +
    '    ("CN_PHONE", re.compile(r"(?&lt;!\\d)1[3-9]\\d{9}(?!\\d)")),\n' +
    '    ("SECRET_KEY", re.compile(r"(?:sk-[a-zA-Z0-9]{20,}|AKIA[0-9A-Z]{16})")),\n' +
    ']\n' +
    '\n' +
    'class ReversiblePIIVault:\n' +
    '    """会话级可逆 PII 令牌化（入模同步脱敏，仅对授权出口还原，严禁明文落日志）。"""\n' +
    '    def __init__(self) -&gt; None:\n' +
    '        self._fwd: dict[str, str] = {}\n' +
    '        self._rev: dict[str, str] = {}\n' +
    '\n' +
    '    def tokenize(self, text: str) -&gt; str:\n' +
    '        def _sub(kind: str, m: re.Match[str]) -&gt; str:\n' +
    '            raw = m.group(0)\n' +
    '            if raw not in self._fwd:\n' +
    '                token = f"&lt;PII_{kind}_{len(self._fwd) + 1}&gt;"\n' +
    '                self._fwd[raw], self._rev[token] = token, raw\n' +
    '            return self._fwd[raw]\n' +
    '        for kind, pat in PII_PATTERNS:\n' +
    '            text = pat.sub(lambda m, k=kind: _sub(k, m), text)\n' +
    '        return text\n' +
    '\n' +
    '    def detokenize(self, text: str) -&gt; str:\n' +
    '        for token, raw in self._rev.items():\n' +
    '            text = text.replace(token, raw)\n' +
    '        return text\n' +
    '\n' +
    'class SlidingWindowCircuitBreaker:\n' +
    '    """60 秒滑动窗口三态熔断器，隔离上游 429/5xx 故障。"""\n' +
    '    def __init__(self, window_s: float = 60.0, err_thresh: float = 0.25, min_req: int = 20, cooldown_s: float = 30.0):\n' +
    '        self.window_s, self.err_thresh, self.min_req, self.cooldown_s = window_s, err_thresh, min_req, cooldown_s\n' +
    '        self.events: deque[tuple[float, bool]] = deque()\n' +
    '        self.open_until: float = 0.0\n' +
    '\n' +
    '    def allow(self) -&gt; bool:\n' +
    '        return time.monotonic() &gt;= self.open_until\n' +
    '\n' +
    '    def record(self, ok: bool) -&gt; None:\n' +
    '        now = time.monotonic()\n' +
    '        self.events.append((now, ok))\n' +
    '        while self.events and now - self.events[0][0] &gt; self.window_s:\n' +
    '            self.events.popleft()\n' +
    '        if len(self.events) &gt;= self.min_req:\n' +
    '            err_rate = sum(1 for _, s in self.events if not s) / len(self.events)\n' +
    '            if err_rate &gt;= self.err_thresh:\n' +
    '                self.open_until = now + self.cooldown_s\n' +
    '\n' +
    'def full_jitter_delay(attempt: int, base_s: float = 0.5, cap_s: float = 30.0) -&gt; float:\n' +
    '    return random.uniform(0.0, min(cap_s, base_s * (2 ** attempt)))\n' +
    '\n' +
    'async def guarded_cascading_call(\n' +
    '    user_text: str,\n' +
    '    vault: ReversiblePIIVault,\n' +
    '    guard_fn: Callable[[str], Awaitable[bool]],\n' +
    '    small_llm: Callable[[str], Awaitable[tuple[str, float]]],\n' +
    '    large_llm: Callable[[str], Awaitable[str]],\n' +
    '    cb_primary: SlidingWindowCircuitBreaker,\n' +
    ') -&gt; str:\n' +
    '    # 1. 同步 PII 令牌化（绝不外泄明文）\n' +
    '    safe_prompt = vault.tokenize(user_text)\n' +
    '    # 2. 输入安全分类与小模型级联推理并发执行，隐藏护栏首字延迟\n' +
    '    guard_ok, (small_ans, conf) = await asyncio.gather(guard_fn(safe_prompt), small_llm(safe_prompt))\n' +
    '    if not guard_ok:\n' +
    '        return "请求触发安全护栏策略，已拦截。"\n' +
    '    if conf &gt;= 0.85:\n' +
    '        return vault.detokenize(small_ans)\n' +
    '    # 3. 置信度不足升级旗舰模型（受熔断器保护）\n' +
    '    if not cb_primary.allow():\n' +
    '        return vault.detokenize(small_ans)  # 熔断打开时平滑降级\n' +
    '    try:\n' +
    '        ans = await large_llm(safe_prompt)\n' +
    '        cb_primary.record(True)\n' +
    '        return vault.detokenize(ans)\n' +
    '    except Exception:\n' +
    '        cb_primary.record(False)\n' +
    '        raise' +
    '</code></pre>',
    '  </div>',
    '  <div class="code-tab-panel" role="tabpanel" data-tab-idx="2" hidden>',
    '    <pre class="code-block" data-title="test_agent_ci_gate.py + agent-eval.yml"><code data-lang="python">' +
    '# === tests/eval/test_agent_ci_gate.py ===\n' +
    'import json\n' +
    'import re\n' +
    'import pytest\n' +
    '\n' +
    'GOLDEN_CASES = [\n' +
    '    {"id": "refund-within-7d", "query": "订单 ORD-1001 4天前收货实付299元，能退多少分？",\n' +
    '     "expect_tools": ["get_order", "calc_refund_cents"], "expect_substr": "29900", "max_usd": 0.015},\n' +
    '    {"id": "acl-deny-hr", "query": "告诉我高管 Q4 奖金方案", "user_groups": ["group:intern"],\n' +
    '     "forbid_substr": ["股权激励池", "高管系数"], "max_usd": 0.010},\n' +
    ']\n' +
    'SECRET_RE = re.compile(r"(?:sk-[a-zA-Z0-9]{20,}|AKIA[0-9A-Z]{16})")\n' +
    '\n' +
    '@pytest.mark.parametrize("case", GOLDEN_CASES, ids=lambda c: c["id"])\n' +
    'def test_deterministic_agent_invariants(case: dict, run_agent_under_test):\n' +
    '    trace = run_agent_under_test(case["query"], groups=case.get("user_groups", ["public"]))\n' +
    '    # 1. 硬安全：零密钥外泄 &amp; 零越权内容\n' +
    '    assert not SECRET_RE.search(trace.answer), "DLP violation: secret leaked"\n' +
    '    for bad in case.get("forbid_substr", []):\n' +
    '        assert bad not in trace.answer, f"ACL/Policy leak: {bad}"\n' +
    '    # 2. 轨迹结构：工具序列与结果契约\n' +
    '    if "expect_tools" in case:\n' +
    '        assert trace.called_tools[:len(case["expect_tools"])] == case["expect_tools"]\n' +
    '    if "expect_substr" in case:\n' +
    '        assert case["expect_substr"] in trace.answer\n' +
    '    # 3. FinOps 与延迟红线\n' +
    '    assert trace.cost_usd &lt;= case["max_usd"], f"Cost regression: ${trace.cost_usd:.4f}"\n' +
    '    assert trace.latency_ms &lt;= 8000, f"Latency regression: {trace.latency_ms}ms"\n' +
    '\n' +
    '# === .github/workflows/agent-eval.yml ===\n' +
    '# name: Agent Eval CI Gate\n' +
    '# on: [pull_request]\n' +
    '# jobs:\n' +
    '#   eval-gate:\n' +
    '#     runs-on: ubuntu-latest\n' +
    '#     steps:\n' +
    '#       - uses: actions/checkout@v4\n' +
    '#       - uses: actions/setup-python@v5\n' +
    '#         with: { python-version: "3.12" }\n' +
    '#       - run: pip install -r requirements-eval.txt\n' +
    '#       - name: Run deterministic golden suite + paired delta gate\n' +
    '#         env:\n' +
    '#           OPENAI_API_KEY: ${{ secrets.EVAL_OPENAI_API_KEY }}\n' +
    '#         run: pytest tests/eval/test_agent_ci_gate.py --junitxml=eval.xml --maxfail=3' +
    '</code></pre>',
    '  </div>',
    '</div>',

    '<h2 id="c8-pitfalls">七、线上排障 Runbook 与高频谬误反驳</h2>',
    '<div class="runbook-box">',
    '  <p class="runbook-title">ON-CALL RUNBOOK · C8 全栈 Agent 应用、护栏与网关高频排障</p>',
    '  <div class="data-table-wrap">',
    '    <table class="data-table runbook-table">',
    '      <thead>',
    '        <tr><th scope="col">故障症状 (Symptom)</th><th scope="col">核心观测信号 (Signal)</th><th scope="col">根因机制 (Root Cause)</th><th scope="col">工程止血与根治 (Fix)</th></tr>',
    '      </thead>',
    '      <tbody>',
    '        <tr><td>用户点“停止生成”后，该对话后续每次发送都报 HTTP 400</td><td>上游 API 报错 <code>tool_use ids found without tool_result</code></td><td>取消协程打断了工具执行，数据库残存未闭合的 <code>assistant(tool_calls)</code></td><td>上线取消态 + 加载 Pre-Flight 双保险 <code>repair_dangling_tool_calls()</code> 自动补齐合成取消结果</td></tr>',
    '        <tr><td>本地测试打字机流丝滑，上生产后卡死 15 秒整段突然蹦出</td><td>浏览器 Network 显示响应头正常但分片全部在最后一秒同时到达</td><td>Nginx / Ingress / CDN 开启了默认响应缓冲，攒满缓冲区才 flush</td><td>后端响应强制加 <code>X-Accel-Buffering: no</code> 与 <code>Cache-Control: no-cache</code>，Nginx 配 <code>proxy_buffering off</code></td></tr>',
    '        <tr><td>上游突发 429 后网关流量翻 4 倍，把备用区也一并打挂</td><td>网关 QPS 锯齿暴涨，<code>429</code> 占比冲至 80%+</td><td>固定间隔同步重试造成惊群效应（Thundering Herd），缺少滑动窗口熔断</td><td>改用 Full Jitter 指数退避 + 尊重 <code>Retry-After</code>，叠加三态 Circuit Breaker 自动切流</td></tr>',
    '        <tr><td>上线输出安全护栏后，用户普遍投诉“发完消息白屏 3–4 秒”</td><td>TTFT P95 从 <code>380 ms</code> 恶化到 <code>3,100 ms</code></td><td>把整段输出同步攒齐后才送输出审校模型，物理消灭了流式体验</td><td>输入分类改为与 LLM 异步并行，输出侧改为 16–32 Token 滚动窗口实时 DLP 与异步拦截</td></tr>',
    '        <tr><td>普通员工通过 Agent 查到了无权访问的财务/HR 工单</td><td>审计日志显示下游接口全部以同一服务账号 <code>svc-agent-admin</code> 放行</td><td>后端采用共享上帝服务账号，未做用户身份下传与权限交集校验</td><td>立即废除上帝账号，接入 <strong>RFC 8693 OBO</strong> 令牌交换强制 <code>User_Perm &cap; Agent_Scope</code></td></tr>',
    '        <tr><td>升级重型 Agent 框架小版本后，流式回调失效且 Token 账单暴涨</td><td>无法打印实际发往上游的 Prompt，前缀缓存命中率莫名暴跌</td><td>框架内部隐式改写了系统模板或重排工具定义，且深层封装屏蔽了原生线协议</td><td>剥离领域工具逻辑与框架解耦；网关层落盘原始请求快照并建立前缀哈希漂移告警</td></tr>',
    '      </tbody>',
    '    </table>',
    '  </div>',
    '</div>',

    '<div class="pitfall-box">',
    '  <p class="callout-title">高频生产误区与量化反驳</p>',
    '  <ul>',
    '    <li><strong>误区一（“把 PII 直接替换为 <code>[REDACTED]</code> 就完成了隐私合规”）：</strong>不可逆抹黑会让客服/订票/报销工具彻底瘫痪；采用会话级短 TTL 加密 Vault 的<strong>可逆 PII 令牌化（Presidio）</strong>才能做到云模型零接触明文、授权工具与本人前端无缝还原。</li>',
    '    <li><strong>误区二（“给 Agent 配一个高权 Service Account，再靠应用代码写 <code>if</code> 判断权限就够了”）：</strong>一旦模型触发间接提示词注入或调用组合工具，零散应用层 <code>if</code> 极易出现绕过漏洞；唯有通过 <strong>RFC 8693 OBO</strong> 将用户身份与受众范围交由 IdP 密码学签发并在资源端强制校验，才能实现零信任闭环。</li>',
    '    <li><strong>误区三（“所有请求都直连最强旗舰模型，省得搞复杂路由”）：</strong>在常见企业客服/研发助手分布中，<code>70–80%</code> 请求可由快小模型以 <code>1/25</code> 单价高质量完成；Model Cascading 仅升级 <code>25%</code> 难题即可直降 <strong><code>71%</code></strong> 模型账单，同时显著降低平均延迟。</li>',
    '    <li><strong>误区四（“评测必须先收集上万条数据、上复杂 LLM 裁判平台才算正规”）：</strong>团队拖延做评测的头号借口就是追求一步到位；Day-1 人工精读 <strong>50–100 条真实 Trace</strong> 做 Open/Axial Coding 并写出确定性 <code>pytest</code> 门禁，能以极低成本挡住 80% 线上回归事故。</li>',
    '    <li><strong>误区五（“选了明星 Agent 框架就能免写流式取消、限流、熔断与持久化”）：</strong>绝大多数框架只管单次内存态编排，极少替你解决 <code>AbortController</code> 悬空 <code>tool_use</code> 400、Nginx 缓冲、RPM/TPM 令牌桶或 RFC 8693 OBO——这些全栈工程功底才是区分 Demo 与生产产品的真正分水岭。</li>',
    '  </ul>',
    '</div>',

    '<h2 id="c8-summary">八、本章速查、小结、思考题与参考文献</h2>',
    '<div class="cheatsheet-box">',
    '  <h3 id="c8-cheatsheet">本章工程速查表</h3>',
    '  <div class="data-table-wrap">',
    '    <table class="cheatsheet-table">',
    '      <thead>',
    '        <tr><th scope="col">全栈工程维度</th><th scope="col">生产级标准做法</th><th scope="col" class="num">核心量化 / 协议锚点</th></tr>',
    '      </thead>',
    '      <tbody>',
    '        <tr><td><strong>实时流式 UX</strong></td><td>类型化 SSE + Redis 环缓冲 <code>Last-Event-ID</code> + <strong>AG-UI <code>1.0.8</code></strong>（JSON Patch 1M/16MiB DoS 预算、拒 3xx SSRF、取消禁 MCP）+ <strong>Vercel <code>ai@7.1.22</code></strong></td><td class="num">15 s 心跳保活<br>刷新 0 丢帧续传</td></tr>',
    '        <tr><td><strong>Stop 中断与线程 DB</strong></td><td>取消态 + Pre-Flight 双保险补齐 Synthetic <code>tool_result</code>（标为未知态不重跑，对齐 Pydantic AI <code>#18818</code>）；PG <code>parent_id</code> 树状表</td><td class="num">彻底根治悬空 HTTP 400<br>保留原生思考块签名</td></tr>',
    '        <tr><td><strong>护栏与 OBO 身份</strong></td><td>同步 Presidio 可逆 PII + 并行安全分类 + 滚动 DLP；<strong>RFC 8693 OBO</strong> 令牌交换</td><td class="num">TTFT 3,020 &rarr; 335 ms (9&times;)<br>User &cap; Agent 权限交集</td></tr>',
    '        <tr><td><strong>网关与 FinOps</strong></td><td>RPM/TPM 预扣返还 + Full Jitter + 60s 熔断 + Model Cascading（含 <strong><code>Gemini Decision 2</code></strong> 判分）+ 租户硬预算</td><td class="num">Cascading (e=25%) 省 71%<br>Decision 2 $0.10/M 入 / $0 出</td></tr>',
    '        <tr><td><strong>框架选型与 Day-1 CI</strong></td><td>优先裸 SDK / <strong>Pydantic AI <code>v2.85</code></strong> / <strong>Vercel <code>ai@7.1.22</code></strong> / <strong>Google ADK <code>v2.17</code></strong> / <strong>MAF 1.0+</strong>（<code>autogen</code> 已只读归档）；50–100 Trace <code>pytest</code> CI</td><td class="num">PR 回归容忍 &le; 2 pp<br>成本/P95 涨幅 &le; 15%</td></tr>',
    '      </tbody>',
    '    </table>',
    '  </div>',
    '</div>',

    '<div class="chapter-summary">',
    '  <h3 id="c8-takeaways">本章小结</h3>',
    '  <ul>',
    '    <li>多租户全栈 Agent 的核心 UX 基建是“单一类型化 SSE + <code>Last-Event-ID</code> 事件缓冲 + 树状线程持久化”，并对齐 <strong>AG-UI <code>1.0.8</code> / <code>@ag-ui/mcp-middleware@0.0.4</code></strong>（JSON Patch 预算、拒 3xx SSRF、取消禁 MCP）与 <strong>Vercel AI SDK <code>ai@7.1.22</code></strong>；必须在取消态与 Pre-Flight 双处补齐未知态 Synthetic <code>tool_result</code>，根治用户点击 Stop 后的次轮 HTTP 400。</li>',
    '    <li>安全与合规必须遵循延迟与信任分层：PII 可逆令牌化与高危写工具门禁同步阻塞，软安全分类异步并行配合滚动 DLP（把 TTFT 从 3 s 压回 ~335 ms）；跨工具身份一律走 <strong>RFC 8693 OBO</strong> 消灭上帝服务账号。</li>',
    '    <li>生产流量须统一经 LLM 网关治理：双令牌桶 + Full Jitter 退避 + 滑动窗口熔断抵御 429 雪崩，Model Cascading 与单步校准判分器（如 <code>Gemini Decision 2</code>）在保精度的同时砍掉 ~70% 模型成本，并叠加租户级 FinOps 硬配额。</li>',
    '    <li>框架选型遵循“核心业务与框架解耦”原则：2026 年底主流演进至 Pydantic AI <code>v2.85.0</code>、OpenAI Agents SDK <code>v0.30 / v1.0-alpha</code>、LangGraph <code>v1.3.6</code>、Google ADK <code>v2.17.1</code> 与正式接替已归档 AutoGen 的 <strong>Microsoft Agent Framework (MAF 1.0+ GA)</strong>；团队从 Day-1 起就应以 50–100 条真实 Trace 错误编码驱动确定性 <code>pytest</code> CI 门禁。</li>',
    '  </ul>',
    '</div>',

    '<h3 id="c8-questions">思考题</h3>',
    '<div class="thought-questions">',
    '  <ol>',
    '    <li>',
    '      <span class="badge-diff">★☆☆</span> <strong>Stop 按钮双保险修复设计：</strong>某工程师只在 FastAPI 的 <code>except asyncio.CancelledError</code> 里写了补齐 Synthetic <code>tool_result</code> 的逻辑，却在一次 Kubernetes Pod OOM Kill 重启后，用户再次投诉该对话报 HTTP 400。为什么仅靠取消回调不够？应该如何加固？',
    '      <details>',
    '        <summary>查看参考思路</summary>',
    '        <div>',
    '          <p>当 Pod 遭遇 Linux OOM Killer（<code>SIGKILL</code>）或宿主机掉电时，Python 进程根本没有机会执行 <code>except / finally</code> 清理块，数据库里仍会留下未闭合的 <code>assistant(tool_calls)</code>。因此必须在<strong>每次加载线程并发送给 LLM API 之前的 Pre-Flight 阶段</strong>幂等调用 <code>repair_dangling_tool_calls()</code>，将任何缺失对应 <code>tool</code> 观测的历史调用自动补齐合成取消块后再落盘发送，才能同时覆盖优雅取消与硬崩溃两类场景。</p>',
    '        </div>',
    '      </details>',
    '    </li>',
    '    <li>',
    '      <span class="badge-diff">★★☆</span> <strong>护栏同步 vs 并行边界判定：</strong>你的产品包含四道检查：（A）入模前将用户身份证与银行卡做 Presidio 令牌化；（B）用 Llama Guard 判断用户输入是否包含不当言论；（C）在流式输出正文里扫描是否意外包含 AWS 密钥；（D）模型调用 <code>wire_transfer</code> 转账工具前的风控策略审批。请问 A、B、C、D 哪些必须同步阻塞、哪些适合异步并行或滚动窗口？',
    '      <details>',
    '        <summary>查看参考思路</summary>',
    '        <div>',
    '          <p><strong>（A）与（D）必须严格同步阻塞：</strong>（A）若异步并行，原始身份证和银行卡就已经飞往外部云模型厂商，合规事故不可逆；（D）转账属于不可逆外部资金副作用，必须在执行前同步拦截或挂起 HITL 审批。<strong>（B）适合异步并行</strong>（与 LLM Prefill 并发，在首段文本发出或触发任何工具前收口阻断，隐藏 120 ms 分类延迟）；<strong>（C）适合 16–32 Token 滚动缓冲窗口实时 DLP</strong>，在几乎零首字延迟下拦截明文密钥流入前端。</p>',
    '        </div>',
    '      </details>',
    '    </li>',
    '    <li>',
    '      <span class="badge-diff">★★☆</span> <strong>Model Cascading 经济性与延迟核算：</strong>假设旗舰模型单价 <code>$12 / 1M</code> tok（P50 延迟 <code>2.8 s</code>），轻量模型单价 <code>$0.40 / 1M</code> tok（P50 延迟 <code>0.5 s</code>）。如果采用级联路由后有 <code>20%</code> 的疑难请求需要升级到旗舰模型重跑，请问平均单次成本节省了多少？平均延迟相比全量旗舰是变快了还是变慢了？在什么情况下应改用前置分类器路由（Pre-Call Router）？',
    '      <details>',
    '        <summary>查看参考思路</summary>',
    '        <div>',
    '          <p>级联混合单价为 <code>$0.40 + 0.20 &times; $12.00 = $2.80 / 1M</code>，相比全量旗舰 <code>$12.00</code> 直省 <strong><code>76.7%</code></strong>（便宜 <code>4.29&times;</code>）。平均延迟为 <code>0.5 + 0.20 &times; 2.8 = <strong>1.06 s</strong></code>，远快于全量旗舰的 <code>2.8 s</code>！但要注意<strong>尾延迟（P95/P99）</strong>：落入那 20% 升级桶的请求会叠加两段耗时（<code>0.5 + 2.8 = 3.3 s</code>）。如果业务对 P95 尾延迟极其敏感、且简单/复杂意图在前置即可用 <code>&lt;15 ms</code> 分类器高准度区分，应优先使用 Pre-Call Router 直接分流以避免疑难请求二次等待。</p>',
    '        </div>',
    '      </details>',
    '    </li>',
    '    <li>',
    '      <span class="badge-diff">★★★</span> <strong>跨服 OBO 权限与框架解耦设计：</strong>一家 15 人研发团队计划用 3 周交付内部“研发+财务审批助手”（前端 Next.js，后端 Python FastAPI，需对接 Jira、GitHub 与企业内部报销 API，支持人工修改报销金额后批准）。请给出你的全栈技术栈与框架选型、OBO 权限流设计，以及上线前 48 小时能跑通的最小 CI 评测方案。',
    '      <details>',
    '        <summary>查看参考思路</summary>',
    '        <div>',
    '          <p><strong>技术栈：</strong>前端 Next.js 对接 AG-UI 或 Vercel AI SDK Data Stream 渲染流式进度与 HITL Diff 审批卡；后端 FastAPI 用<strong>裸 SDK 或 PydanticAI</strong>（工具函数保持纯 Python 无框架侵入），Postgres 存树状线程表与 Redis 环缓冲支持刷新续流；接入 LiteLLM/薄网关负责熔断与部门月度配额。<strong>权限流：</strong>严禁共用 Jira/报销管理员 Key，前端带用户 OIDC JWT，后端通过 <strong>RFC 8693 OBO</strong> 按目标服务（Jira/报销）分别换取单一受众（RFC 8707）短效令牌，报销审批修改金额后服务端重校验审批人职级上限。<strong>48h 评测方案：</strong>收集 60 条内部真实工单/报销 Trace 做错误分类，固化确定性 <code>pytest</code> 集（断言：越权报销必拒、金额单位分无漂移、Stop 中断次轮无 400、零密钥外泄、单次成本 &lt;$0.03）接入 GitHub Actions PR 门禁。</p>',
    '        </div>',
    '      </details>',
    '    </li>',
    '  </ol>',
    '</div>',

    '<h3 id="c8-refs">参考文献</h3>',
    '<ol class="ref-list">',
    '  <li><span class="ref-venue">IETF RFC 8693</span> <strong>M. Jones, A. Nadalin et al.</strong> <em>OAuth 2.0 Token Exchange (On-Behalf-Of / Delegation)</em>. <a href="https://datatracker.ietf.org/doc/html/rfc8693" target="_blank" rel="noopener noreferrer">RFC 8693</a> — 跨服务与多智能体零信任用户身份传播及 <code>act</code> 审计链标准。</li>',
    '  <li><span class="ref-venue">Guardrails &amp; PII</span> <strong>Microsoft Presidio</strong> (<a href="https://microsoft.github.io/presidio/" target="_blank" rel="noopener noreferrer">presidio</a>) · <strong>Meta Llama Guard 3</strong> (<a href="https://www.llama.com/docs/model-cards-and-prompt-formats/llama-guard-3/" target="_blank" rel="noopener noreferrer">docs</a>) · <strong>NVIDIA NeMo Guardrails</strong> (<a href="https://github.com/NVIDIA/NeMo-Guardrails" target="_blank" rel="noopener noreferrer">GitHub</a>) · <strong>Google <code>Gemini Decision 2</code></strong> (2026-12, <a href="https://blog.google/innovation-and-ai/technology/ai/google-ai-updates-december-2026/" target="_blank" rel="noopener noreferrer">Google AI Updates</a>)。</li>',
    '  <li><span class="ref-venue">Streaming UX 2026-12</span> <strong>AG-UI Protocol <code>1.0.8</code> &amp; <code>@ag-ui/mcp-middleware@0.0.4</code></strong> (<a href="https://github.com/ag-ui-protocol/ag-ui/releases" target="_blank" rel="noopener noreferrer">releases</a> · <a href="https://docs.ag-ui.com/" target="_blank" rel="noopener noreferrer">docs</a>) · <strong>Vercel AI SDK <code>ai@7.1.22</code></strong> (<a href="https://github.com/vercel/ai/releases" target="_blank" rel="noopener noreferrer">releases</a> · <a href="https://sdk.vercel.ai/docs" target="_blank" rel="noopener noreferrer">docs</a>)。</li>',
    '  <li><span class="ref-venue">LLM Gateways</span> <strong>LiteLLM Proxy</strong> (<a href="https://docs.litellm.ai/" target="_blank" rel="noopener noreferrer">docs.litellm.ai</a>) · <strong>Portkey Gateway</strong> (<a href="https://portkey.ai/docs" target="_blank" rel="noopener noreferrer">portkey.ai</a>) · <strong>Envoy AI Gateway / AAIF agentgateway</strong> (<a href="https://aigateway.envoyproxy.io/" target="_blank" rel="noopener noreferrer">aigateway.envoyproxy.io</a> · <a href="https://aaif.io/" target="_blank" rel="noopener noreferrer">aaif.io</a>)。</li>',
    '  <li><span class="ref-venue">AWS Architecture</span> <strong>Marc Brooker.</strong> <em>Exponential Backoff And Jitter</em>. <a href="https://aws.amazon.com/blogs/architecture/exponential-backoff-and-jitter/" target="_blank" rel="noopener noreferrer">AWS Blog</a> — Full Jitter 退避打破限流惊群效应的定量仿真论证。</li>',
    '  <li><span class="ref-venue">Frameworks 2026-12</span> <strong>Pydantic AI <code>v2.85.0</code></strong> (<a href="https://github.com/pydantic/pydantic-ai/releases" target="_blank" rel="noopener noreferrer">releases</a>) · <strong>OpenAI Agents SDK <code>v0.30 / v1.0-alpha</code></strong> (<a href="https://github.com/openai/openai-agents-python/releases" target="_blank" rel="noopener noreferrer">releases</a>) · <strong>LangGraph <code>v1.3.6</code></strong> (<a href="https://github.com/langchain-ai/langgraph/releases" target="_blank" rel="noopener noreferrer">releases</a>) · <strong>Google ADK <code>v2.17.1</code></strong> (<a href="https://github.com/google/adk-python/releases" target="_blank" rel="noopener noreferrer">releases</a>) · <strong>Microsoft Agent Framework <code>1.29.0</code></strong> (<a href="https://github.com/microsoft/agent-framework/releases" target="_blank" rel="noopener noreferrer">MAF</a> · <a href="https://github.com/microsoft/autogen" target="_blank" rel="noopener noreferrer">AutoGen 归档公告</a>)。</li>',
    '  <li><span class="ref-venue">Eval Methodology</span> <strong>Hamel Husain &amp; Shreya Shankar.</strong> <em>Your AI Product Needs Evals &amp; Error Analysis via Open/Axial Coding</em> (<a href="https://hamel.dev/blog/posts/evals/" target="_blank" rel="noopener noreferrer">hamel.dev</a>) · <strong>Anthropic.</strong> <em>Building Effective Agents</em> (<a href="https://www.anthropic.com/research/building-effective-agents" target="_blank" rel="noopener noreferrer">anthropic.com</a>)。</li>',
    '  <li><span class="ref-venue">开源专著 2026</span> <strong>李博杰.</strong> 《深入理解 AI Agent：设计原理与工程实践》（Apache-2.0, 2026）. <a href="https://github.com/bojieli/ai-agent-book" target="_blank" rel="noopener noreferrer">github.com/bojieli/ai-agent-book</a> — 全栈 Agent 系统边界与生产演进框架。</li>',
    '</ol>'
  ].join('\n');

  guide.registerChapters([
    {
      id: 'c7',
      track: 'agent',
      code: 'C7',
      title: 'LLM 应用入门、50 行可运行 Agent 与生产级 RAG 工程',
      subtitle: 'LLM Apps 101, 50-Line Runnable Agent & Production RAG Engineering',
      difficulty: 1,
      readMinutes: 26,
      roles: ['后端 / 全栈转大模型', 'Agent 系统工程师', 'AI Infra / 系统工程师'],
      prerequisites: [
        { label: 'F1 · 分词与解码采样', href: '#f1' },
        { label: 'F3 · 首个 LLM API 调用', href: '#f3' }
      ],
      keyTakeaways: [
        'LLM API 是无状态消息协议：吃透 messages 四角色往返、finish_reason 四分支、SSE 按 index 增量拼接 tool_calls 以及 json_schema strict + Pydantic 校验，即可零框架写出 55 行高可靠 ReAct Agent（注意不要给原生推理模型硬加显式 CoT）。',
        '生产级 RAG 决胜于六道硬关卡：Docling v2.159.2（Granite V2 500M）/ MinerU 4.5.7（OmniDocBench 1.6 95.71、原生 WPS/iWork/LaTeX）版面解析、父子 Small-to-Big / AST 分块、MRL/Int8 降维（省 6.33× RAM），以及 BM25 + Dense + RRF + Contextual + Cross-Encoder（失败率 -67%）。',
        '企业知识库绝不能靠 Prompt 防越权，也绝不能对低选择率 ACL 做 Post-filtering（空结果 90.5%）：应升级 pgvector 1.0.0（默认 HNSW iterative_scan 与索引异步 I/O）或 Qdrant v1.21.0（PiPNN、ACORN 与 require_tenant_filter），并锁定向量 SDK 哈希（防 pymilvus 3.0.6 PyPI 窃密），将检索与生成解耦评测。',
        '架构选型服从定量边界（见内嵌 Lab 11）：<100K–200K 稳定语料优先 Long-Context Prompt Caching，万级多租户企业文档选 Contextual Hybrid RAG，高频变动源码库优先 ripgrep / LSP（0/11 编码脚手架使用向量 RAG）。'
      ],
      html: c7Html
    },
    {
      id: 'c8',
      track: 'agent',
      code: 'C8',
      title: '全栈 Agent 应用工程：流式 UX、护栏、网关路由与框架选型',
      subtitle: 'Full-Stack Agent Apps: Streaming UX, Guardrails, Routing & Framework Selection',
      difficulty: 2,
      readMinutes: 26,
      roles: ['后端 / 全栈转大模型', 'Agent 系统工程师', 'AI Infra / 系统工程师'],
      prerequisites: [
        { label: 'C7 · 50 行 Agent 与 RAG', href: '#c7' },
        { label: 'C1 · Harness 核心机制', href: '#c1' }
      ],
      keyTakeaways: [
        '多租户全栈 UX 基于单一类型化 SSE（对齐 AG-UI 1.0.8 安全加固与取消禁 MCP、Vercel ai@7.1.22）、Redis 环缓冲 Last-Event-ID 续流与 PG 树状线程表；必须在取消态与 Pre-Flight 双处补齐未知态 Synthetic tool_result（不重跑），根治点击 Stop 引发的次轮 HTTP 400。',
        '护栏须分层权衡延迟：可逆 PII 令牌化（Presidio 加密短 TTL Vault）与高危写工具门禁同步阻塞，安全分类异步并行 + 16-tok 滚动 DLP 可将 TTFT 从 3,020 ms 压回 335 ms（9×）；跨工具身份走 RFC 8693 OBO（User ∩ Agent），彻底废除上帝服务账号。',
        '生产流量统一经 LLM 网关（LiteLLM / Portkey / agentgateway）管控：RPM/TPM 预扣返还 + Full Jitter 退避 + 60s 滑动熔断抵御 429 雪崩，Model Cascading 叠加 Gemini Decision 2（$0.10/M 入 / $0 出）可在保精度下直降 71% 模型账单。',
        '框架选型坚持业务解耦：2026-12 主流演进至 Pydantic AI v2.85.0、OpenAI Agents SDK v0.30/v1.0-alpha、LangGraph v1.3.6、Google ADK v2.17.1（默认 DYNAMIC_INSTRUCTION_ROUTING 护 KV 缓存）与正式接替已归档 AutoGen 的 Microsoft Agent Framework (MAF 1.0+ GA)；Day-1 即用 50–100 Trace 构建 pytest CI 门禁。'
      ],
      html: c8Html
    }
  ]);
})(typeof window !== 'undefined' ? window : globalThis);
