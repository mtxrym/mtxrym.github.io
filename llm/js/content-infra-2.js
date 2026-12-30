/* ==========================================================================
   LLM Engineering Guide v2 — Track A (AI Infra) Part 2: A4, A5, A6
   Registers 'a4', 'a5', 'a6' on window.LLMGuide
   ========================================================================== */
(function (global) {
  'use strict';

  var guide = global.LLMGuide;
  if (!guide || typeof guide.registerChapters !== 'function') return;

  /* ------------------------------------------------------------------------
     Chapter A4: 集群规模推理：PD 分离、Wide-EP、投机解码与量化
     ------------------------------------------------------------------------ */
  var a4Html = [
    '<div class="reading-guide">',
    '  <p class="reading-guide-title">阅读指引 · 本章定位与前置知识</p>',
    '  <ul>',
    '    <li><strong>适用角色</strong>：AI Infra / 推理系统工程师、大规模模型服务架构师与集群容量规划负责人（Track A 核心进阶章）。</li>',
    '    <li><strong>前置知识</strong>：熟悉 <a class="cross-link" href="#a1">A1</a> 屋顶线临界算术强度 <code>I*</code> 与饱和批 <code>B*</code>、理解 <a class="cross-link" href="#a3">A3</a> PagedAttention / Chunked Prefill / RadixAttention 单机调度逻辑，并具备 <a class="cross-link" href="#b1">B1</a> MLA 与 MoE 路由基本概念。</li>',
    '    <li><strong>本章主线</strong>：当推理集群从“单机 8 卡”迈向“百卡级万 QPS 与 671B MoE 满血服务”，单机调度已触碰物理极限。本章围绕<strong>PD 分离与按层流水 KV 迁移</strong>、<strong>Wide-EP 超大专家并行</strong>、<strong>无损投机解码三大物理区</strong>与<strong>全谱推理量化（FP8 / Marlin W4A16 / NVFP4 vs MXFP4 / KV 量化）</strong>四大工程武器，建立从数学公式、核函数机制到生产配置与线上排障的完整闭环。</li>',
    '  </ul>',
    '</div>',

    '<div class="problem-opener">',
    '  <p class="problem-opener-label">OPENING ENGINEERING PUZZLE · 671B MoE 单机 TP8 为何触发“三重物理崩塌”？</p>',
    '  <p>当你把满血版 <strong>DeepSeek-V3（671B 主模型总参数 / 37B 激活参数，256 个路由专家 top-8）</strong>按传统稠密模型经验直接部署在单机 <code>TP8</code> 混部节点上，线上流量一上来就会同时撞穿三面物理墙：第一，长上下文代码补全与多轮 Agent 思考链并发抵达时，哪怕开启了 Chunked Prefill，只要同一池子强行共用同一套 <code>TP8</code> 拓扑与显存配额，Prefill 突发仍会反复击穿 Decode 的 P99 吐字间隔（ITL）；第二，MLA 将历史键值压缩为单份低秩潜变量（<code>512 + 64</code> 维），无法像 GQA 那样沿 KV 头维切分，强行跑 <code>TP8</code> 会把同一份潜变量 KV 原样复制 <strong><code>8&times;</code></strong>，瞬间吃空整机 HBM 容量；第三，工程师直觉以为每步 Decode 只读 <code>37B</code> 激活权重，可当单机并发拉到 <code>B = 64</code> 时，批内命中的不重复路由专家并集按概率论暴涨至 <strong><code>222.4 / 256</code>（高达 <code>86.9%</code>，对应 <code>585.21B</code> 权重！）</strong>——硬件每生成一个 Token 都被迫把几乎整套 671B 参数从 HBM 拖出来一遍，算术强度却停留在个位数。本章逐一拆解业界如何用集群级分离、Wide-EP、投机解码与微块低精度量化彻底改写这组物理方程。</p>',
    '</div>',

    '<h2 id="a4-pd-disagg">一、PD 分离与按层流水 KV 迁移：DistServe、Mooncake 与 Dynamo + NIXL</h2>',
    '<p>在 <a class="cross-link" href="#a3">A3</a> 中我们已经看到，Prefill 与 Decode 在屋顶线上分属两个截然不同的物理世界：Prefill 处理数千至数万个输入 Token，天然处于<strong>算力受限区</strong>（Compute-Bound），核心 SLO 是首字延迟（TTFT），偏好较高的张量并行度与紧凑算子流水以榨干 Tensor Core；Decode 每请求每步仅生成 1 个 Token，天然处于<strong>HBM 带宽与显存容量受限区</strong>（Memory-Bound），核心 SLO 是词间延迟（ITL / TPOT），需要极大的并发批大小与低同步延迟的并行拓扑来摊薄全量权重读取。只要把两阶段硬绑在同一组 GPU 上，无论是静态批还是 Chunked Prefill，都会在以下三个维度付出不可回避的折中代价：① <strong>跨请求抢占尾延迟</strong>（Prefill 块一旦拉长即推高同池 Decode ITL，块切太小又破坏 GEMM 分块效率与重复读权重）；② <strong>并行度耦合失配</strong>（Prefill 想要大 TP 缩 TTFT，而 Decode 想要 DP-Attention + 宽 EP 降通信并扩批容量）；③ <strong>显存池相互挤占</strong>（长 Prompt 的瞬时激活与前缀 KV 随时挤压长序列生成用户的 KV 预留空间）。</p>',
    '<p><strong>PD 分离（Prefill–Decode Disaggregation）</strong>的本质，就是用高速 RDMA / NVLink 互联把集群彻底解耦为专司计算的 <strong>Prefill 实例池（P 池）</strong>与专司低延迟生成的 <strong>Decode 实例池（D 池）</strong>：P 池算完 Prompt 并生成对应 KV Cache 后，直接经点对点零拷贝传输推送至选定的 D 池显存槽位，由 D 池接力完成全部自回归生成。两类池子各自选用最优的硬件型号（例如算力密度更高的节点跑 P 池，显存容量与带宽更大的 H200/B200 节点跑 D 池）、最优的并行切分策略，以及独立的弹性扩缩容曲线。</p>',

    '<h3 id="a4-pd-evolution">1. 三代生产演进：从干扰消除到以 KVCache 为中心的数据中心运行时</h3>',
    '<p>2024 至 2026 年间，PD 分离迅速走完了“学术验证 &rarr; 分布式 KVCache 池化 &rarr; 标准化数据中心编排运行时”三代演进，每一代都精准补齐了上一代的系统短板：</p>',
    '<ol class="step-timeline">',
    '  <li class="step-item">',
    '    <div class="step-head"><span class="step-num">GEN 1</span><span class="step-title">DistServe（OSDI 2024）：证明“异构并行解耦 + 零干扰”的 Goodput 上限</span><span class="step-badge">7.4&times; 吞吐 / 12.6&times; SLO</span></div>',
    '    <div class="step-body">Yinmin Zhong 等人（<code>arXiv:2401.09670</code>）首次以<strong>推理 Goodput（同时满足 TTFT 与 TPOT 双 SLO 的最大请求速率）</strong>而非裸 Token 吞吐为优化目标，构建了针对 P/D 两阶段独立搜索 TP/PP 并行度与机器配比的放置规划器。DistServe 将节点内 NVLink 优先用于高带宽 P/D 或 TP 通信、跨机 RDMA 用于 KV 迁移，实证在严格延迟红线下相较混部引擎取得最高 <strong><code>7.4&times;</code></strong> 的合规请求吞吐提升，或在同等吞吐下将 SLO 约束收紧 <strong><code>12.6&times;</code></strong>。但第一代原型仍以“单请求一次搬完再解码”的阻塞式迁移为主，尚未把全集群闲置内存池化为可复用的前缀缓存层。</div>',
    '  </li>',
    '  <li class="step-item">',
    '    <div class="step-head"><span class="step-num">GEN 2</span><span class="step-title">Mooncake（USENIX FAST 2025 Best Paper）：以 KVCache 为中心的架构与过载早拒</span><span class="step-badge">Kimi 线上 +75%</span></div>',
    '    <div class="step-body">月之暗面 Kimi 团队（<code>arXiv:2407.00079</code>）在海量长上下文多轮对话中发现：真正的瓶颈不仅在于 P/D 隔离，更在于<strong>跨节点前缀 KV 的重复计算与过载雪崩</strong>。Mooncake 将全集群计算节点的闲置 CPU DRAM、NVMe SSD 与未用 HBM 池化为统一的<strong>分布式 KVCache 存储池</strong>，通过自研的零拷贝 RDMA <strong>Transfer Engine</strong> 直接在 P 池、D 池与远端 DRAM 之间按块拉取/推送 KV。更关键的是其全局调度器 <strong>Conductor</strong> 引入了<strong>基于预测的过载早拒（Early Rejection）</strong>：当预测系统未来窗口内的 TTFT 或 TBT 必然超时时，宁可在入口直接拒掉或限流新请求，也不让 P 池把昂贵的算力白白消耗在“算完 Prefill 却在 D 池队列里超时丢弃”的无效任务上。该设计在基准仿真中录得 <code>+525%</code> 吞吐跃升，在 Kimi 真实生产流量下稳定多承载 <strong><code>+75%</code></strong> 请求。</div>',
    '  </li>',
    '  <li class="step-item">',
    '    <div class="step-head"><span class="step-num">GEN 3</span><span class="step-title">NVIDIA Dynamo v1.8 + NIXL v1.6、LMCache 与异构硬件分离（2025–2026.12）</span><span class="step-badge">按层流水 + AFD/SRAM 分离</span></div>',
    '    <div class="step-body">NVIDIA 开源的 <strong>Dynamo</strong>（截至 2026 年 12 月演进至 <strong><code>v1.8.0</code></strong>，<strong>Dynamo Sidecar</strong> 正式 GA，可直接挂接未修改的 stock vLLM / SGLang / TensorRT-LLM；注意 2026-12-22 披露的 <code>CVE-2026-67467</code> 要求 Linux 生产部署立即升级至 <code>&ge;1.6.0</code>）联合传输库 <strong>NIXL <code>v1.6.0</code></strong>（新增 GPU 经 CPU 代理发起 UCX 传输 <code>device_proxy=true</code>、W3C <code>traceparent</code> 端到端链路追踪及 Redis / BlueField DOCA MEMOS / S3-over-RDMA 后端）与 <strong>LMCache</strong>，将 PD 分离标准化为四大协同组件：① <strong>KV-Aware Smart Router</strong>；② <strong>Dynamo Planner</strong>（动态热切换节点 P/D 配比）；③ <strong>Distributed KV Cache Manager</strong>；④ <strong>NIXL 按层流水线 KV 推送</strong>。2026 年下半年更进一步迈向两类超前沿分离形态：一是在超长上下文（如 AgentX 中位 ~340K 提示词）中对 Prefill 池采用 <strong><code>TP1 &times; PCP4 &times; DCP4</code></strong>（64-Token KV 条带化，GLM-5.4 单会话 <code>465 tok/s/user</code>、512 并发 <code>65.6K tok/s/GPU</code>）；二是<strong>异构芯片级分离与注意力—FFN 分离（AFD）</strong>——如 <strong>NVIDIA Vera Rubin NVL72 + Groq 3 LPX</strong>（<code>40 PB/s</code> 片上 SRAM 专跑 Decode FFN/MoE 或草稿生成）以及 <strong>AWS Trainium3 + Trainium3SR</strong>（2026.12，SRAM 芯片专责 Decode 将 Amazon Ergo 推升至 <code>2,200–2,500+ tok/s</code>）。</div>',
    '  </li>',
    '</ol>',

    '<figure class="diagram-figure">',
    '  <div class="diagram-scroll">',
    '    <svg class="tech-diagram" viewBox="0 0 760 468" role="img" aria-label="图 A4-1：PD 分离、NIXL 按层流水 KV 迁移与 Wide-EP DP-Attention/DeepEP/EPLB/DBO 联合架构图">',
    '      <defs>',
    '        <marker id="a4-d1-arrow-solid" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-ink)" />',
    '        </marker>',
    '        <marker id="a4-d1-arrow-dashed" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-line)" />',
    '        </marker>',
    '      </defs>',
    '      <rect x="0" y="0" width="760" height="468" rx="6" fill="var(--diag-bg)" />',

    '      <!-- Top Band: PD Disaggregation + Layer-Wise Pipelining -->',
    '      <rect x="18" y="14" width="724" height="202" rx="8" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.5" />',
    '      <text x="34" y="37" fill="var(--diag-ink)" font-size="14" font-weight="700">阶段一：PD 分离数据面与 NIXL 按层流水 KV 迁移（DistServe / Mooncake / Dynamo）</text>',

    '      <rect x="34" y="48" width="692" height="34" rx="5" fill="var(--diag-bg)" stroke="var(--diag-slate-stroke)" stroke-width="1.2" />',
    '      <text x="380" y="70" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="600">KV-Aware Smart Router + Mooncake Early Rejection + Dynamo Planner（动态调节 P:D 配比）</text>',

    '      <line x1="138" y1="82" x2="138" y2="98" stroke="var(--diag-line)" stroke-width="1.6" stroke-dasharray="5,3" marker-end="url(#a4-d1-arrow-dashed)" />',
    '      <line x1="380" y1="82" x2="380" y2="98" stroke="var(--diag-line)" stroke-width="1.6" stroke-dasharray="5,3" marker-end="url(#a4-d1-arrow-dashed)" />',
    '      <line x1="622" y1="82" x2="622" y2="98" stroke="var(--diag-line)" stroke-width="1.6" stroke-dasharray="5,3" marker-end="url(#a4-d1-arrow-dashed)" />',

    '      <rect x="34" y="102" width="208" height="62" rx="6" fill="var(--diag-bg)" stroke="var(--diag-blue-stroke)" stroke-width="1.3" />',
    '      <text x="138" y="125" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">Prefill 实例池（P 池）</text>',
    '      <text x="138" y="148" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">算力受限 · 优 TTFT · EP32</text>',

    '      <line x1="242" y1="133" x2="272" y2="133" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#a4-d1-arrow-solid)" />',

    '      <rect x="276" y="102" width="208" height="62" rx="6" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.3" />',
    '      <text x="380" y="125" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">NIXL / Mooncake 传输池</text>',
    '      <text x="380" y="148" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">RDMA/NVLink + DRAM 卸载</text>',

    '      <line x1="484" y1="133" x2="514" y2="133" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#a4-d1-arrow-solid)" />',

    '      <rect x="518" y="102" width="208" height="62" rx="6" fill="var(--diag-bg)" stroke="var(--diag-green-stroke)" stroke-width="1.3" />',
    '      <text x="622" y="125" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">Decode 实例池（D 池）</text>',
    '      <text x="622" y="148" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">带宽受限 · 稳 ITL · EP320</text>',

    '      <!-- Layer-wise pipelining bar -->',
    '      <rect x="34" y="172" width="692" height="34" rx="5" fill="var(--diag-slate)" stroke="var(--diag-slate-stroke)" stroke-width="1.1" />',
    '      <rect x="44" y="178" width="136" height="22" rx="3" fill="var(--diag-bg)" stroke="var(--diag-blue-stroke)" stroke-width="1.1" />',
    '      <text x="112" y="193" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="600">Layer 0 算完即发</text>',
    '      <rect x="190" y="178" width="154" height="22" rx="3" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.1" />',
    '      <text x="267" y="193" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="600">L0..L-2 RDMA ∥ 计算</text>',
    '      <rect x="354" y="178" width="174" height="22" rx="3" fill="var(--diag-bg)" stroke="var(--diag-blue-stroke)" stroke-width="1.1" />',
    '      <text x="441" y="193" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="600">掩盖 (L−1)/L 传输耗时</text>',
    '      <rect x="538" y="178" width="178" height="22" rx="3" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.1" />',
    '      <text x="627" y="193" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="600">仅暴露末层 T_kv/L (≤1ms)</text>',

    '      <!-- Corridor -->',
    '      <line x1="138" y1="216" x2="138" y2="244" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#a4-d1-arrow-solid)" />',
    '      <text x="150" y="236" fill="var(--diag-ink)" font-size="13" font-weight="600">进入 D 池单步执行：DP-Attention + Wide-EP</text>',
    '      <line x1="622" y1="246" x2="622" y2="218" stroke="var(--diag-line)" stroke-width="1.6" stroke-dasharray="5,3" marker-end="url(#a4-d1-arrow-dashed)" />',
    '      <text x="610" y="236" text-anchor="end" fill="var(--diag-ink-muted)" font-size="13">EPLB 热度遥测反馈</text>',

    '      <!-- Bottom Band: Wide-EP & DBO -->',
    '      <rect x="18" y="248" width="724" height="174" rx="8" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.5" />',
    '      <text x="34" y="271" fill="var(--diag-ink)" font-size="14" font-weight="700">阶段二：Wide-EP MoE 服务四支柱（DP-Attention / DeepEP / EPLB / DBO 双批重叠）</text>',

    '      <rect x="34" y="284" width="208" height="66" rx="6" fill="var(--diag-bg)" stroke="var(--diag-blue-stroke)" stroke-width="1.3" />',
    '      <text x="138" y="308" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">DP-Attention (MLA)</text>',
    '      <text x="138" y="332" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">独立 KV · 消除 TP8 8×复制</text>',

    '      <line x1="242" y1="317" x2="272" y2="317" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#a4-d1-arrow-solid)" />',

    '      <rect x="276" y="284" width="208" height="66" rx="6" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.3" />',
    '      <text x="380" y="308" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">DeepEP / UCCL-EP</text>',
    '      <text x="380" y="332" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">FP8 Dispatch + BF16 Combine</text>',

    '      <line x1="484" y1="317" x2="514" y2="317" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#a4-d1-arrow-solid)" />',

    '      <rect x="518" y="284" width="208" height="66" rx="6" fill="var(--diag-bg)" stroke="var(--diag-green-stroke)" stroke-width="1.3" />',
    '      <text x="622" y="308" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">EP320 + EPLB 冗余槽</text>',
    '      <text x="622" y="332" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">256 专家 + 64 热点副本</text>',

    '      <!-- DBO Overlap Bar -->',
    '      <rect x="34" y="362" width="692" height="46" rx="6" fill="var(--diag-bg)" stroke="var(--diag-slate-stroke)" stroke-width="1.2" />',
    '      <rect x="46" y="370" width="314" height="30" rx="4" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.1" />',
    '      <text x="203" y="390" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="600">Micro-Batch A: 跨机 All-to-All 通信</text>',
    '      <text x="380" y="390" text-anchor="middle" fill="var(--diag-ink)" font-size="15" font-weight="700">∥</text>',
    '      <rect x="400" y="370" width="314" height="30" rx="4" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.1" />',
    '      <text x="557" y="390" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="600">Micro-Batch B: Attn / Grouped GEMM</text>',

    '      <!-- Legend -->',
    '      <line x1="48" y1="446" x2="88" y2="446" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#a4-d1-arrow-solid)" />',
    '      <text x="98" y="451" fill="var(--diag-ink)" font-size="13">数据流（零拷贝 KV RDMA / EP Dispatch）</text>',
    '      <line x1="420" y1="446" x2="460" y2="446" stroke="var(--diag-line)" stroke-width="1.6" stroke-dasharray="5,3" marker-end="url(#a4-d1-arrow-dashed)" />',
    '      <text x="470" y="451" fill="var(--diag-ink-muted)" font-size="13">控制流（Smart Router / Planner / EPLB）</text>',
    '    </svg>',
    '  </div>',
    '  <figcaption class="diagram-caption">图 A4-1：集群级 PD 分离与 NIXL 按层流水 KV 迁移（上），以及 Decode 池内部 DP-Attention、DeepEP、EPLB 与 DBO 双批重叠执行流水（下）。</figcaption>',
    '</figure>',

    '<h3 id="a4-pd-pipelining">2. 按层流水（Layer-Wise Pipelined）KV 迁移的精确数学界与分界区</h3>',
    '<p>早期阻塞式 PD 分离之所以在网络偏弱或 GQA 长提示词场景下被质疑，是因为必须等全部 <code>L</code> 层 Prefill 计算完毕，再一口气发起整块 KV 的跨机传输，导致完整 <code>T_kv</code> 直接叠加到 TTFT 上。现代引擎（NVIDIA Dynamo + NIXL、Mooncake Transfer Engine 与 SGLang Disaggregated Serving）全面转向<strong>按层流水迁移（Layer-Wise KV Pipelining）</strong>：当 Prefill 池刚算完第 <code>0</code> 层自注意力并写出该层 KV Block 时，立刻在独立的 RDMA/DMA 引擎上把第 <code>0</code> 层 KV 推向目标 Decode 池；与此同时，GPU 计算流马不停蹄继续推进第 <code>1, 2, &hellip;, L&minus;1</code> 层。前 <code>L&minus;1</code> 层的通信与后 <code>L&minus;1</code> 层的 Prefill 计算完全重叠，唯一无法被计算掩盖的只有末层 KV 的单层传输耗时 <code>T_kv / L</code>（前提是网络带宽跟得上单层产速）：</p>',

    '<div class="formula-card">',
    '  <div class="formula-header"><span>阻塞式 vs 按层流水式 KV 迁移暴露延迟与稳态 P:D 配比</span><span class="formula-tag">PD DISAGGREGATION · A4</span></div>',
    '  <div class="formula-expr">' +
    '① 阻塞总迁移耗时：T_kv = (L_p · KV_tok) / (BW_link · η_net)\n' +
    '② 按层流水暴露耗时：T_kv,exp = max(T_kv / L,  T_kv - T_p · (L - 1) / L)\n' +
    '③ 分离态首字延迟：TTFT_disagg = T_queue,P + T_p(L_p) + T_kv,exp\n' +
    '④ 稳态 P:D 机器配比：N_p / N_d ≈ [T_p(L_p) / B_p_eff] / [L_o · T_d(B_d) / B_d]' +
    '</div>',
    '  <dl class="formula-legend">',
    '    <div><dt>L / L_p / L_o</dt><dd>模型总层数（Llama-3 70B 为 80，DeepSeek-V3 为 61）、输入长度与输出长度</dd></div>',
    '    <div><dt>KV_tok</dt><dd>单 Token 全层 KV 字节数（Llama-3 70B BF16 为 327,680 B；DeepSeek-V3 FlashMLA FP8 为 40,016 B）</dd></div>',
    '    <div><dt>BW_link · η_net</dt><dd>跨机单向有效传输带宽（IB NDR 50 GB/s × 0.85 = 42.5 GB/s；默认保守值 η=0.80 → 40.0 GB/s）</dd></div>',
    '    <div><dt>T_p(L_p)</dt><dd>Prefill 池执行该 Prompt 的实际计算耗时（由屋顶线决定，算力利用率按 0.60 基准估算）</dd></div>',
    '  </dl>',
    '  <p class="formula-intuition"><strong>两区物理直觉：</strong>公式 ② 是严格的分段函数——只要 <code>T_kv &le; T_p</code>（计算慢于传输，算力主导区），前 <code>L&minus;1</code> 层传输 100% 躲在计算背后，暴露延迟骤降至 <strong><code>T_kv / L</code></strong>（对 80 层模型削减 <strong><code>98.8%</code></strong>！）；一旦网络极慢或 Prefill 极快使得 <code>T_kv &gt; T_p</code>（传输慢于计算，网络主导区），通信流水线积压，暴露耗时退化为 <code>T_kv &minus; T_p(L&minus;1)/L</code>，此时必须升级 RDMA 网卡或量化 KV Cache。</p>',
    '</div>',

    '<p>下表基于统一屋顶线参数（算力有效率 <code>0.60</code>、HBM 带宽有效率 <code>0.75</code>，与下方交互实验室 <code>Calc 3</code> 精确对齐），给出 Llama-3 70B（<code>L=80</code>）与 DeepSeek-V3（<code>L=61</code>）在不同链路与长度下的阻塞 vs 按层流水实测对照，并刻意纳入一组 <code>T_kv &gt; T_p</code> 的反面退化区算例：</p>',
    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr><th scope="col">模型、集群与互联链路</th><th scope="col" class="num">层数 L</th><th scope="col" class="num">KV 总量</th><th scope="col" class="num">Prefill T_p</th><th scope="col" class="num">阻塞 T_kv</th><th scope="col" class="num">按层流水 T_kv,exp</th><th scope="col">暴露降幅与主导区</th></tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>Llama-3 70B BF16</strong> · 2&times;H100 · L_p=8192 · IB NDR (42.5 GB/s, &eta;=0.85)</td><td class="num">80</td><td class="num">2.684 GB</td><td class="num">1,047.59 ms</td><td class="num"><strong>63.16 ms</strong></td><td class="num"><strong>0.790 ms</strong></td><td><strong>&minus;98.8%</strong>（<code>T_kv/80</code>，算力掩盖区）</td></tr>',
    '      <tr><td><strong>Llama-3 70B BF16</strong> · 2&times;H100 · L_p=8192 · IB NDR (40.0 GB/s, &eta;=0.80)</td><td class="num">80</td><td class="num">2.684 GB</td><td class="num">1,047.59 ms</td><td class="num"><strong>67.11 ms</strong></td><td class="num"><strong>0.839 ms</strong></td><td><strong>&minus;98.8%</strong>（<code>Calc 3</code> 默认保守链路）</td></tr>',
    '      <tr><td><strong>Llama-3 70B BF16</strong> · 2&times;H100 · L_p=8192 · 100GbE (10.0 GB/s 有效)</td><td class="num">80</td><td class="num">2.684 GB</td><td class="num">1,047.59 ms</td><td class="num"><strong>268.44 ms</strong></td><td class="num"><strong>3.355 ms</strong></td><td><strong>&minus;98.8%</strong>（流水挽救弱网，但带宽争用风险高）</td></tr>',
    '      <tr><td><strong>Llama-3 70B FP8 KV</strong>（BF16 权重）· 2&times;H100 · L_p=8192 · IB NDR (42.5 GB/s)</td><td class="num">80</td><td class="num">1.342 GB</td><td class="num">1,047.59 ms</td><td class="num"><strong>31.58 ms</strong></td><td class="num"><strong>0.395 ms</strong></td><td><strong>&minus;98.8%</strong>（KV 量化再砍半传输量）</td></tr>',
    '      <tr><td><strong>DeepSeek-V3 FP8 / FlashMLA FP8</strong> · 8&times;H200 · L_p=8192 · IB NDR (42.5 GB/s)</td><td class="num">61</td><td class="num">0.328 GB</td><td class="num">77.94 ms</td><td class="num"><strong>7.71 ms</strong></td><td class="num"><strong>0.126 ms</strong></td><td><strong>&minus;98.4%</strong>（MLA 令跨机分离近乎免费）</td></tr>',
    '      <tr><td><strong>DeepSeek-V3 FP8 / FlashMLA FP8</strong> · 8&times;H200 · L_p=8192 · 100GbE (10.0 GB/s)</td><td class="num">61</td><td class="num">0.328 GB</td><td class="num">77.94 ms</td><td class="num"><strong>32.78 ms</strong></td><td class="num"><strong>0.537 ms</strong></td><td><strong>&minus;98.4%</strong>（仍处于 <code>T_kv &lt; T_p</code> 区间）</td></tr>',
    '      <tr><td><strong>DeepSeek-V3 FP8 / FlashMLA FP8</strong> · 8&times;H200 · L_p=32768 · IB NDR (42.5 GB/s)</td><td class="num">61</td><td class="num">1.311 GB</td><td class="num">481.21 ms</td><td class="num"><strong>30.85 ms</strong></td><td class="num"><strong>0.506 ms</strong></td><td><strong>&minus;98.4%</strong>（32K 长文暴露不足 1 ms）</td></tr>',
    '      <tr><td><strong>退化区对照（<code>T_kv &gt; T_p</code>）</strong>：80 层模型，大 P 池算力极快 <code>T_p=100 ms</code>，弱网 <code>T_kv=268.44 ms</code></td><td class="num">80</td><td class="num">2.684 GB</td><td class="num">100.00 ms</td><td class="num">268.44 ms</td><td class="num"><strong>169.69 ms</strong></td><td>仅 &minus;36.8%（<code>T_kv&minus;T_p·79/80</code>，网络卡死区！）</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',

    '<h3 id="a4-pd-offload">3. 多级前缀 KV 卸载与重载经济学（Host DRAM PCIe5 vs Mooncake RDMA）</h3>',
    '<p>在多轮 Agent 会话、长系统提示词与 RAG 文档问答中，同一前缀的复用率常高达 <code>70%–95%</code>（详见 <a class="cross-link" href="#c2">C2 上下文工程与 KV 经济学</a>）。当 GPU HBM 容不下全部历史会话的 KV 块时，Dynamo + LMCache 与 Mooncake 将冷前缀异步驱逐到主机 CPU DRAM 或远端集群 DRAM 池，下一次请求命中前缀时直接执行零计算重载（Reload）。以 <strong>Llama-3 70B BF16（<code>L_p = 8,192</code>，全量 KV <code>2.684 GB</code>）</strong>为例，假设前缀命中率 <code>prefixHitRate = 0.80</code>（需重载 <code>2.147 GB</code> 历史 KV，仅重算剩余 20% 尾部 Token）：</p>',
    '<ul>',
    '  <li><strong>本地主机 DRAM 经 PCIe Gen5 x16 重载（<code>host_dram_pcie5</code>，有效 <code>50.0 GB/s</code>）</strong>：重载 <code>2.147 GB</code> 仅耗时 <strong><code>42.95 ms</code></strong>，相比整段重新 Prefill 的 <code>1,047.59 ms</code> 节省超过 <strong><code>95%</code></strong> 的前缀计算耗时，且几乎不消耗 Tensor Core 算力。</li>',
    '  <li><strong>跨节点远端 DRAM 经 IB NDR RDMA 重载（<code>rdma_mooncake</code>，有效 <code>42.5 GB/s</code>）</strong>：仅耗时 <strong><code>50.53 ms</code></strong>——只比本地 PCIe5 慢 <code>7.58 ms</code>，却换来全集群数十 TB 级全局可共享 KV 池，彻底打破单机内存墙并大幅放宽 Smart Router 的热点亲和压力。</li>',
    '  <li><strong>闲置 GPU HBM 切片并入全局 Mooncake 池（HBM KV Pool + DWDP，2026.12 实证）</strong>：在超高并发多轮 Agent 场景中，单靠主机 DRAM 仍可能在会话间歇触发前缀逐出。vLLM + NVIDIA 在 Vera Rubin NVL72 上部署 Kimi K3.1 Pro（2.78T）时引入<strong>分布式权重数据并行（DWDP，在 NVLink 上提前 2 层预取分片稠密权重，为每张 DEP16 Prefill 卡释放 <code>58 GiB</code> HBM）</strong>，并将 P/D 节点的富余 HBM 切片直接纳入全局 Mooncake KV 池——在 <code>C2176</code> 并发下凭空增加 <strong><code>2,752 GiB（+15%）</code></strong>高速热存，把最大吞吐下的前缀缓存命中率死死稳在 <strong><code>95.5%</code></strong>！</li>',
    '</ul>',
    '<p>在真实线上生产环境中，<strong>KV-Aware Smart Router 的亲和权重调参</strong>与 <strong>P&rarr;D 跨节点显存块生命周期握手协议</strong>是决定系统能否 7&times;24 小时无泄漏运行的两处隐蔽工程细节：</p>',
    '<ul>',
    '  <li><strong>前缀亲和与队列均衡的联合打分函数</strong>：如果路由器盲目采用轮询（Round-Robin），同一多轮 Agent 会话的 16 个轮次被撒到 16 台不同机器上，前缀命中率瞬间跌成 <code>1/16</code>；反之如果死盯前缀命中率 100% 路由，海量共享同一个企业系统提示词的请求会全涌向同一台热节点引发队列雪崩。生产级 Smart Router（如 NVIDIA Dynamo Router）实时维护全集群近似 Radix 树元数据，对每个候选 P 节点计算综合得分 <code>Score(i) = w_hit &middot; Overlap_Ratio(i) &minus; w_load &middot; (Active_Tokens(i) / T_budget)</code>：仅当目标节点的预计排队增量小于重算前缀的节省耗时时才坚持亲和命中，否则主动把流量溢出到轻载节点并异步把热门系统前缀复制到多副本。</li>',
    '  <li><strong>四步零拷贝 P&rarr;D 握手与孤儿块防泄漏</strong>：当一条请求被派发给一对 <code>(P_node, D_node)</code> 时，双方按严格状态机协同：① <em>槽位预留（Block Reservation）</em>——P 池在开始计算前先向目标 D 池申请并锁定对应长度的 Paged KV 物理块地址列表与 RDMA <code>rkey</code>，若 D 池显存告急则立刻触发早拒或改派，绝不做无用 Prefill；② <em>按层流水推送（Layer-Wise RDMA Write）</em>——P 池每算完一层即经 NIXL 将该层 KV 直写入 D 池预留好的非连续页地址；③ <em>原子提交与首字唤醒（Atomic Commit）</em>——末层写完后携带首 Token 采样结果发送轻量控制消息，D 池将该请求的 Block Table 正式挂载入 Continuous Batching 活跃队列；④ <em>异常超时回收（Lease Expiration）</em>——若客户端在 Prefill 中途断连取消，双方借助带租约超时的 Block ID 垃圾回收器自动释放预留页，杜绝万 QPS 下的显存“孤儿块”慢泄漏。</li>',
    '</ul>',

    '<details class="optional-deep deep-derivation">',
    '  <summary>为何按层流水迁移存在 <code>T_kv = T_p</code> 相变拐点？以及 Mooncake Early Rejection 的排队论直觉</summary>',
    '  <div class="optional-deep-body" id="a4-deep-layer-pipe">',
    '    <p><strong>1. 按层流水相变的严格归纳证明</strong>：设每层 Prefill 计算耗时近似均匀为 <code>t_c = T_p / L</code>，每层 KV 经单一 RDMA 通道发出的耗时为 <code>t_n = T_kv / L</code>。第 <code>i</code> 层（<code>i = 0, &hellip;, L&minus;1</code>）计算完成时刻为 <code>(i + 1) t_c</code>。若传输通道不排队（即 <code>t_n &le; t_c</code>），第 <code>i</code> 层传输立即启动并于 <code>(i + 1) t_c + t_n</code> 到达，因此末层 <code>L&minus;1</code> 到达时刻为 <code>L t_c + t_n = T_p + T_kv / L</code>，额外暴露时间恰好为 <code>T_kv / L</code>。反之，若 <code>t_n &gt; t_c</code>，传输通道从第 <code>0</code> 层算完的时刻 <code>t_c</code> 起便持续饱和无空闲，连续发出全部 <code>L</code> 层所需总时间为 <code>L t_n = T_kv</code>，故末层到达时刻为 <code>t_c + T_kv</code>，扣除整体计算时间 <code>T_p = L t_c</code> 后，暴露在关键路径外的耗时为 <code>t_c + T_kv &minus; L t_c = T_kv &minus; T_p (L&minus;1)/L</code>。合并两区即得 <code>T_kv,exp = max(T_kv / L, T_kv &minus; T_p(L&minus;1)/L)</code>。</p>',
    '    <p><strong>2. 过载早拒（Early Rejection）为何能把集群 Goodput 拉高 75%？</strong>在未设早拒的 PD 集群中，瞬时流量超过 D 池稳态处理能力时，P 池依然照单全收并塞满 D 池等待队列。结果形成恶性正反馈：队列越长 &rarr; 新请求拿到 KV 时已逼近 TTFT/TPOT 超时 &rarr; 客户端超时重试又发来新请求 &rarr; 全集群 80% 的 P 池 FLOPS 都在为最终被客户端丢弃的“僵尸请求”打工（Goodput 塌缩至近零）。Mooncake Conductor 维护每台 D 节点的实时预测排队模型，入口预估新请求即便完成 P 阶段也会违约时立即返回可降级/早拒信号，把 P 池 100% 的算力锁死在“必定合规交付”的有效请求上。</p>',
    '  </div>',
    '</details>',

    '<div class="lab-mount" data-lab="calc-3"></div>',

    '<h2 id="a4-wide-ep">二、Wide-EP MoE 服务：专家并集、DP-Attention、DeepEP、EPLB 与 DBO/TBO</h2>',
    '<p>解决了 P/D 隔离之后，超大规模推理面临的第二座大山是<strong>稀疏混合专家（MoE）模型的集群化解码</strong>。以 DeepSeek-V3/R1（主模型 <code>671B</code> 参数 + <code>14B</code> MTP = <code>685B</code> safetensors，256 个路由专家每次激活 <code>k = 8</code>，另含 1 个常驻共享专家）为例，它的显存容量账单由总参数 <code>671B</code> 决定，单 Token 算力账单由激活参数 <code>37B</code> 决定——可是在多用户并发 Decode 时，到底要从 HBM 读多少字节的权重？这绝不是 <code>37B</code>，而是一个由概率论支配的剧烈非线性放大过程。</p>',

    '<h3 id="a4-moe-expert-union">1. 批内唯一专家并集定律：为什么 B=64 会把 37B 激活模型变成 585B 访存怪兽？</h3>',
    '<p>假设路由门控在均衡状态下将每个 Token 独立均匀分配到 <code>E</code> 个路由专家中的 <code>k</code> 个，则单个专家不被某个 Token 选中的概率为 <code>(1 &minus; k / E)</code>；连续 <code>B</code> 个 Token 均未命中该专家的概率为 <code>(1 &minus; k / E)^B</code>。由期望线性性，一个并发批大小为 <code>B</code> 的前向步骤里，至少被命中一次因而<strong>必须从 HBM 完整读取权重</strong>的路由专家数期望以及等效读取权重规模精确如下：</p>',

    '<div class="formula-card">',
    '  <div class="formula-header"><span>MoE 批内活跃专家并集与等效 HBM 权重读取公式（Calc 7 底层方程）</span><span class="formula-tag">WIDE-EP MATH · A4</span></div>',
    '  <div class="formula-expr">' +
    '① 批内活跃路由专家期望：E_active(B) = E · [1 - (1 - k / E)^B]\n' +
    '② 等效读取权重参数量：P_eff(B) = P_dense + P_routed · (E_active(B) / E)\n' +
    '③ 单专家本地有效批大小：B_local = (B_global · k) / N_slots' +
    '</div>',
    '  <dl class="formula-legend">',
    '    <div><dt>E / k</dt><dd>路由专家总数与每 Token 激活数（DeepSeek-V3 为 E = 256, k = 8 → k/E = 1/32）</dd></div>',
    '    <div><dt>P_dense / P_routed</dt><dd>按 <code>CalcEngine</code> 分解：P_routed = (671−37)/(1−8/256) = 654.45 B，P_dense = 16.55 B</dd></div>',
    '    <div><dt>P_eff(B)</dt><dd>批大小 B 时全模型必须经 HBM 读取的总权重参数量（FP8 下 1B 参数 ≈ 1 GB）</dd></div>',
    '    <div><dt>B_local / N_slots</dt><dd>全局批 B_global 路由到 N_slots 个物理专家槽后，每个专家矩阵分摊到的平均 Token 数</dd></div>',
    '  </dl>',
    '  <p class="formula-intuition"><strong>关键推论：</strong>如果用传统单机 8 卡（每卡塞 32 个专家）硬抗 <code>B = 64</code>，批内会命中 <strong><code>222.4</code> 个专家（<code>86.9%</code>）</strong>，每步必须拖出 <strong><code>585.21 GB</code></strong> FP8 权重，可平均到每个专家只有 <code>B_local = 64 &times; 8 / 256 = 2</code> 个 Token，Tensor Core 算术强度不到 4！唯有把专家水平摊开到数十张乃至数百张卡（<strong>Wide-EP</strong>），把全集群几十台机器的全局大并发 <code>B_global</code> 汇聚到每张卡仅有的 ~1 个专家上，才能把 <code>B_local</code> 推上算力饱和区。</p>',
    '</div>',

    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr><th scope="col" class="num">批大小 B</th><th scope="col" class="num">精确 E_active(B)</th><th scope="col" class="num">活跃专家占比 (/256)</th><th scope="col" class="num">等效权重 P_eff(B) (FP8)</th><th scope="col" class="num">相对 B=1 权重读取倍数</th><th scope="col">物理工程含义</th></tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td class="num"><strong>1</strong></td><td class="num">8.00 (8.0)</td><td class="num">3.12%</td><td class="num">37.00 B (37.00 GB)</td><td class="num">1.00&times;</td><td>单用户极速低延迟基准</td></tr>',
    '      <tr><td class="num"><strong>5</strong></td><td class="num"><strong>37.58 (37.6)</strong></td><td class="num"><strong>14.68% (14.7%)</strong></td><td class="num"><strong>112.61 B (112.61 GB)</strong></td><td class="num"><strong>3.04&times;</strong></td><td><strong>B=1 投机解码 &gamma;=4（V=5）</strong>直接触发 3.04&times; 权重读暴涨！</td></tr>',
    '      <tr><td class="num"><strong>8</strong></td><td class="num">57.42 (57.4)</td><td class="num">22.43%</td><td class="num">163.34 B (163.34 GB)</td><td class="num">4.41&times;</td><td>轻并发阶段访存已超过 4 倍单请求量</td></tr>',
    '      <tr><td class="num"><strong>16</strong></td><td class="num">101.96 (102.0)</td><td class="num">39.83%</td><td class="num">277.21 B (277.21 GB)</td><td class="num">7.49&times;</td><td>接近四成专家被唤醒</td></tr>',
    '      <tr><td class="num"><strong>32</strong></td><td class="num">163.31 (163.3)</td><td class="num">63.79%</td><td class="num">434.05 B (434.05 GB)</td><td class="num">11.73&times;</td><td>过半模型权重每步重读</td></tr>',
    '      <tr><td class="num"><strong>64</strong></td><td class="num"><strong>222.44 (222.4)</strong></td><td class="num"><strong>86.89% (86.9%)</strong></td><td class="num"><strong>585.21 B (585.21 GB)</strong></td><td class="num"><strong>15.82&times;</strong></td><td>单机几乎拖出整套 671B 参数；也是 MoE 投机解码翻红区起点</td></tr>',
    '      <tr><td class="num"><strong>128</strong></td><td class="num">251.60 (251.6)</td><td class="num">98.28%</td><td class="num">659.75 B (659.75 GB)</td><td class="num">17.83&times;</td><td>专家并集近乎饱和，再增批不再新增权重读取</td></tr>',
    '      <tr><td class="num"><strong>256</strong></td><td class="num"><strong>255.92 (255.9)</strong></td><td class="num"><strong>99.97% (100.0%)</strong></td><td class="num"><strong>670.81 B (670.81 GB)</strong></td><td class="num"><strong>18.13&times;</strong></td><td>全部专家满载，MoE 在屋顶线上回归稠密矩阵吞吐形态</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',

    '<h3 id="a4-wide-ep-pillars">2. Wide-EP 生产架构四大支柱：DP-Attention、DeepEP/UCCL-EP、EPLB 与 DBO/TBO</h3>',
    '<p>从 DeepSeek 开源推理栈（<code>DeepEP</code> / <code>EPLB</code> / <code>FlashMLA</code> / <code>DeepInfer</code>）到 SGLang 96-H100 大规模 EP 实战（<code>lmsys.org/blog/2025-05-05-large-scale-ep/</code>）与 vLLM 分布式后端，现代超大规模 MoE 推理架构已经完全收敛为四根缺一不可的工程支柱：</p>',
    '<div class="compare-grid">',
    '  <div class="compare-col" data-tone="ok">',
    '    <p class="compare-col-title">支柱一：DP-Attention（彻底消除 MLA 8&times; KV 复制）</p>',
    '    <p>DeepSeek MLA 将所有头共享的 KV 压缩在单一低秩向量 <code>c_KV</code>（512 维）+ 旋转位置键 <code>k_R</code>（64 维）中。若在 Attention 层沿用 <code>TP8</code>，每张卡都必须存一份完整 <code>c_KV</code>，白白造成 <strong><code>8&times;</code> KV 显存冗余</strong>且把单卡并发批砍去近八成。<strong>DP-Attention</strong> 直接在 Attention 阶段将所有 GPU 设为纯数据并行（或低 TP 如 TP1/TP2）：每张卡独立持有互不重叠的用户请求及其唯一 KV Cache，随后通过一次跨卡 All-to-All 将全部 DP Rank 的隐藏态汇总分发给 Wide-EP 专家阵列。KV 容量瞬间放大 8 倍，全局可承载并发批直接跨入千级。</p>',
    '  </div>',
    '  <div class="compare-col" data-tone="info">',
    '    <p class="compare-col-title">支柱二：DeepEP 与 UCCL-EP 非对称高速 All-to-All</p>',
    '    <p>Wide-EP 将每层的两次 All-to-All（Dispatch 与 Combine）推上了关键路径。DeepSeek 开源的 <strong>DeepEP</strong> 针对两阶段提供两套物理内核：① <strong>Prefill 池（如 EP32，4 节点）</strong>采用高吞吐 Normal 模式，先经节点内 NVLink 汇聚再去重跨机 RDMA，打满双层带宽；② <strong>Decode 池（高达 EP320，40 节点）</strong>采用极低延迟 NVSHMEM / IBGDA 纯 RDMA 直通内核，且执行<strong>FP8 Dispatch（跨机流量砍半）+ BF16 Combine（高精度加权归约）</strong>非对称精度。在未开放 IBGDA 的公有云异构网卡上，可无缝切换至 UC Berkeley 开源的 <strong>UCCL-EP</strong>（底层架构详见 <a class="cross-link" href="#a5">A5</a>）。</p>',
    '  </div>',
    '  <div class="compare-col" data-tone="warn">',
    '    <p class="compare-col-title">支柱三：EPLB 动态热点负载均衡（对抗 Zipf 倾斜）</p>',
    '    <p>真实线上流量绝非理想均匀路由，而是呈现极陡的<strong>齐夫（Zipf）长尾倾斜</strong>：热门代码/推理专家收到的 Token 数往往是冷门专家的 5–10 倍，导致整个 EP320 同步点被最慢的那 1 张热卡死死卡住。<strong>EPLB（Expert Parallelism Load Balancer）</strong>基于滑动窗口统计各专家实时热度，在物理卡上预留<strong>冗余专家槽位</strong>（如 256 个逻辑专家 + 64 个热点副本 = 320 物理槽，每卡约 1 个路由专家 + 1 个共享专家副本），把最热的专家动态复制多份并把请求按权重分流。SGLang 96-H100 实测表明，开启 EPLB 后在重倾斜流量下带来 <strong><code>1.49&times;</code> Prefill 吞吐提升</strong>与高达 <strong><code>2.54&times;</code> Decode 吞吐提升</strong>。</p>',
    '  </div>',
    '  <div class="compare-col" data-tone="ok">',
    '    <p class="compare-col-title">支柱四：DBO / TBO 双批异步重叠（隐藏跨机 RDMA）</p>',
    '    <p>即便 DeepEP 低延迟核把一次跨机 Dispatch/Combine 压到了 <code>~90 &mu;s</code>，61 层叠加仍会暴露 <code>~11 ms/token</code> 的纯通信气泡。<strong>Dual-Batch Overlap（DBO，vLLM 术语） / Two-Batch Overlap（TBO，SGLang 术语）</strong>将每张 DP Rank 当前步的本地批次一劈为二：当 <code>Micro-Batch A</code> 发出异步 IBGDA Dispatch 在网卡线缆上飞行时，GPU 零等待立刻切换去算 <code>Micro-Batch B</code> 的 FlashMLA 与共享专家；待 <code>A</code> 数据落地触发无锁 Hook 后，立即算 <code>A</code> 的分组 MoE GEMM 并重叠 <code>B</code> 的 Dispatch 与 <code>A</code> 的 Combine。SGLang 线上实测 TBO 在 <code>B = 256/device</code> 下带来 <strong><code>+27%–35%</code> Prefill</strong> 与 <strong><code>+25.5%</code> Decode</strong> 净吞吐增益。</p>',
    '  </div>',
    '</div>',

    '<h3 id="a4-dbo-tbo">3. Wide-EP 显存账本、两级层次化 EPLB 放置与 DBO / TBO 边界条件</h3>',
    '<p>除了突破专家并集访存墙，Wide-EP 对单卡显存容量账本的解放同样具有决定性意义。仍以 <strong>DeepSeek-V3 FP8（主干 <code>671B</code>，其中稠密/MLA/共享专家 <code>16.55B</code> + 256 个路由专家 <code>654.45B</code>，单个路由专家跨全部 58 个 MoE 层合计仅约 <code>2.56 GB</code>）</strong>为例对比两种部署形态的单卡权重占用：</p>',
    '<ul>',
    '  <li><strong>传统 <code>TP8</code> 单机 8 卡混部</strong>：全量 <code>671B</code> 权重按 8 卡切分，每张 H100（80 GB HBM3）光权重就要吃掉约 <strong><code>84 GB</code></strong>——单机 8&times;H100 根本装不下，即便换用 8&times;H200（141 GB HBM3e），扣掉 84 GB 权重与激活缓冲区后仅余约 <code>45 GB</code> 给 KV Cache，偏偏 <code>TP8</code> 还要把 MLA 潜变量复制 <code>8&times;</code>，整机有效并发上限被死死锁在极低水位。</li>',
    '  <li><strong><code>DP-Attention + EP320</code>（40 节点，256 逻辑专家 + 64 热点冗余槽）</strong>：每张 GPU 只需常驻全部 <code>16.55 GB</code> 稠密/MLA/共享权重外加 <strong>1 个物理路由专家（<code>~2.56 GB</code>）</strong>，总权重占用骤降至区区 <strong><code>~19.1 GB/卡</code></strong>！单张 H100（80 GB）立刻腾出超过 <strong><code>52 GB</code></strong> 独占 KV 显存（H200 更腾出 <strong><code>110+ GB</code></strong>），按 DeepSeek-V3 FlashMLA FP8 <code>40,016 B/tok</code> 换算，单张 H100 即可独自缓存超过 <strong><code>130 万</code>个无冗余历史 Token 的 KV Cache</strong>，40 节点整池并发上下文容量直逼 <strong><code>4 亿+</code> Token</strong>。</li>',
    '</ul>',
    '<p>在运维侧，<strong>EPLB 的两级层次化重平衡算法（Hierarchical Load Balancing）</strong>巧妙兼顾了计算均衡与跨机通信成本：第一阶段（节点组级均衡），利用 DeepSeek-V3 训练期引入的节点受限路由（Node-Limited Routing）局部性，先将协同激活频繁的逻辑专家组打包分配到同一物理节点组内，尽量把高频专家路由锁在节点内 NVLink 域；第二阶段（卡级冗余复制与热切换），定期根据滑动热度重算物理副本布局并后台热迁移。到 2026 年 12 月，社区针对传统均值窗口 EPLB 的三大短板完成了代际升级：</p>',
    '<ul>',
    '  <li><strong>二阶协同均衡 · Cov-EPLB（vLLM，2026-12-12）</strong>：实证揭示跨卡 EP 负载方差中高达 <strong><code>70%–76%</code></strong> 源于单步之间的<strong>二阶共激活尖峰（Step-to-Step Co-Activation）</strong>——即便所有卡的长期平均负载完全一致，被放在同一张卡上的协同专家仍会同步爆发并拖垮全群。Cov-EPLB 无需额外冗余槽位，通过加载期跨层路由探针分散（Load-Time Dispersion）+ 在线协方差感知异步交换，在 8&times;B200 上将分体式 Prefill 吞吐再提 <strong><code>+5.04%</code></strong>、纯 Decode 再提 <strong><code>+2.29%</code></strong>。</li>',
    '  <li><strong>三平面纯异步 · Async EPLB（vLLM 默认 <code>use_async: true</code>；vLLM Ascend 2026-12-18）</strong>：将策略规划（如防突发共振的 <strong>STAIR</strong> 协方差风险策略）、单边权重搬移（如 <strong>HIXL</strong> 单边 READ 原位保留 Ascend <code>FRACTAL_NZ</code> 格式，零主机中转/零格式转换）与前台推理彻底解耦，并采用固定形状周期路由表实现逐层无阻塞提交——8&times;A5 实测 11 次在线热迁移零停顿，总吞吐 <strong><code>+7.5%</code></strong>、ITL P99 骤降 <strong><code>&minus;17.0%</code></strong>。</li>',
    '  <li><strong>数据并行负载均衡（DPLB）与超节点宽 EP 实战（2026.12）</strong>：在锁步运行的 DEP Prefill 中，vLLM + NVIDIA Dynamo 针对 Kimi K3.1 Pro（Vera Rubin NVL72，较 GB300 高达 <strong><code>8.08&times;</code></strong> 吞吐）引入<strong>上下文感知路由 + 单步时间预算（Time Budget）</strong>，把等最慢 Rank 的比例从 <code>30.0%</code> 压至 <code>24.5%</code>、P99 TTFT 直降 <strong><code>&minus;45%</code></strong>；而在华为 <strong>Atlas 950 SuperPoD（64&times; Ascend 950DT）</strong>上，vLLM Ascend 通过 <code>DEP64</code> + W4A4 MegaMoE + <strong>URMA Data-as-Flag</strong> 完成通知，将 DeepSeek-V4.1-Flash 128K 解码推升至 <strong><code>11,062.7 output tok/s/NPU</code></strong>（B=256；DEP8&rarr;DEP64 提速 <code>+93.7%</code>）。</li>',
    '</ul>',
    '<p>工程落地时切忌盲目对任何并发度开启 DBO/TBO：把原本已经很小的局部批劈成两半，若单半批 <code>B/2</code> 过小（例如 <code>B &lt; 32/device</code>），会导致两次小矩阵的 Kernel Launch 开销、FlashMLA 分裂开销以及专家权重被两半批重复读取（<code>2&times;</code> HBM 读权重！）反噬通信隐藏收益。生产实践普遍设置动态阈值：仅当单卡局部活跃 Token 数超过阈值（如 Decode <code>B_device &ge; 64–128</code> 或 Prefill 总块长度 <code>&ge; 2,048</code>）且启用了低 SM 占用传输核（DeepEP IBGDA / UCCL-EP / NCCL-EP）时自动激活双批重叠，低并发窗口则自动回落至单批极速路径。</p>',

    '<h2 id="a4-speculative">三、无损投机解码：EAGLE-2/3、MTP 与稠密 / MagicDec / MoE 三大屋顶线物理区</h2>',
    '<p>当线上并发量偏低（例如交互式编程助手、低延迟深度思考 Agent，<code>B = 1–16</code>）时，Decode 远低于 GPU 屋顶线饱和批 <code>B*</code>（H100 FP8 下单卡理论拐点 <code>I* = 590.7</code>，对应稠密权重饱和批近 <code>300</code>）。此时 GPU 把整个模型的数十至数百 GB 权重搬过 HBM，Tensor Core 利用率却连 <code>2%</code> 都不到，超过 <code>98%</code> 的算力周期在白白空转。<strong>投机解码（Speculative Decoding，Leviathan et al., ICML 2023）</strong>的精妙之处，在于将“多步串行访存”改写为“一次前向并行验证 <code>V = &gamma; + 1</code> 个候选位置”，用免费闲置算力换取真实的吐字加速，同时在数学上保持输出分布 <strong>100% 严格无损</strong>。</p>',

    '<h3 id="a4-spec-proof">1. 拒绝采样严格分布不变性证明与期望产出公式</h3>',
    '<p>设目标大模型在当前前缀下的真实条件分布为 <code>p(x)</code>，轻量草稿器给出的提议分布为 <code>q(x)</code>。每轮先由草稿器自回归生成 <code>&gamma;</code> 个候选 Token <code>x_1, &hellip;, x_&gamma;</code>（并缓存对应概率向量 <code>q_1, &hellip;, q_&gamma;</code>），再将整段前缀拼上这 <code>&gamma;</code> 个 Token 做一次并行前向，一次性拿到目标模型在全部 <code>&gamma; + 1</code> 个位置上的精确分布 <code>p_1, &hellip;, p_{&gamma;+1}</code>，随后从左至右逐位执行<strong>无损拒绝采样（Lossless Rejection Sampling）</strong>：</p>',

    '<div class="formula-card">',
    '  <div class="formula-header"><span>无损拒绝采样分布不变性证明、期望产出 E[τ] 与端到端加速比方程</span><span class="formula-tag">SPECULATIVE DECODING · A4</span></div>',
    '  <div class="formula-expr">' +
    '① 接受判据：对 x ~ q(x)，采 u ~ U(0,1)；若 u &le; min(1, p(x) / q(x)) 则接受 x\n' +
    '② 残差重采样：首次拒绝即丢弃后续草稿，从 p′(x) = max(0, p(x) - q(x)) / β 采 1 个修正 Token\n' +
    '↳ 其中总拒绝概率 β = 1 - Σ_y min(p(y), q(y)) = Σ_y max(0, p(y) - q(y))\n' +
    '③ 不变性证毕：P(out = x) = q(x)·min(1, p(x)/q(x)) + β·[max(0, p(x)-q(x))/β]\n' +
    '⇒ 化简得 P(out = x) = min(p(x), q(x)) + max(0, p(x) - q(x)) = p(x)（严格无损！）\n' +
    '④ 期望产出：E[τ] = (1 - α^(γ+1)) / (1 - α)\n' +
    '⑤ 端到端加速比：Speedup(B) = [E[τ] · T_base(B)] / [γ·c·T_base(B) + T_verify(B, V)]  (V = γ + 1)' +
    '</div>',
    '  <dl class="formula-legend">',
    '    <div><dt>γ / V</dt><dd>单轮草稿深度（如 EAGLE-3 取 γ=4 → 并行验证 V=5 位置；DeepSeek MTP 取 γ=1 → V=2）</dd></div>',
    '    <div><dt>α</dt><dd>草稿 Token 平均单步接受率（由草稿与目标分布重叠度 1−TV(p,q) 决定）</dd></div>',
    '    <div><dt>c</dt><dd>单步草稿前向相对目标基线耗时比（EAGLE-3 约 0.04；MTP 单头约 0.03）</dd></div>',
    '    <div><dt>T_verify(B, V)</dt><dd>并行验证 B×V 个 Token 的目标前向耗时：max(计算时间, 含 P_eff(B·V) 与 KV 的访存时间)</dd></div>',
    '  </dl>',
    '  <p class="formula-intuition"><strong>黄金数值验算：</strong>当 <code>&gamma; = 4, &alpha; = 0.75</code> 时，<code>E[&tau;] = (1 &minus; 0.75^5) / 0.25 = 3.0508 tokens/步</code>；若草稿代价 <code>c = 0.04</code> 且低并发验证完全被带宽吞掉（<code>T_verify &approx; T_base</code>），理论加速比为 <code>3.0508 / (1 + 4 &times; 0.04) = 3.0508 / 1.16 = 2.630&times;</code>——精确吻合 <code>Calc 7</code> 黄金向量 <code>7A</code> 与 <code>7B</code>！</p>',
    '</div>',

    '<h3 id="a4-spec-drafters">2. 现代草稿器演进：EAGLE-3/4、因果 MTP / DSpark、块扩散 DFlash2 与流式并行 DStream</h3>',
    '<p>早期独立小模型（如 70B 配 7B 草稿）在线上极难维护：两套分词/量化/KV 调度栈割裂，且小模型与大模型内部表征漂移导致接受率偏低。截至 2026 年底，生产环境已演进出<strong>自回归特征融合树（EAGLE-3/4）</strong>、<strong>内置因果多步预测（MTP / DSpark）</strong>与<strong>并行块扩散 / 流式特征重叠草稿（DFlash2 / DStream）</strong>三条主流路线，并补齐了批自适应调度与 PD 分离草稿传输：</p>',
    '<ul>',
    '  <li><strong>EAGLE-2/3 &rarr; EAGLE-4（<code>arXiv:2503.01840</code> · 2026.10）</strong>：EAGLE-3 放弃强迫回归顶层隐态，改用低/中/高三层特征拼接投影 <code>g = FC(concat(h_low, h_mid, h_high))</code> 与 Training-Time Test 直接词表预测，录得 <code>2–3&times;</code> 无损加速；2026 年 10 月发布的 <strong>EAGLE-4</strong>（<code>github.com/eagle-hq/eagle-4</code>）进一步推出面向全批大小与异构硬件的自适应单草稿树（封装硬件成本画像自动搜索树深与宽度），在 4&times;B300 上跑 Qwen3.8-27B 录得 <strong><code>3.59&times;</code></strong>（<code>863.8 tok/s</code>，对比 DFlash2 的 <code>2.80&times;</code>）。</li>',
    '  <li><strong>DeepSeek-V3 因果 MTP &rarr; DSpark 置信度变长验证（2026.11）</strong>：DeepSeek-V3 原生附带因果 MTP（仅增 <code>14B</code>，接受率 <code>85%–90%</code>）；DeepSeek-V4/V4.1 演进为 <strong>DSpark</strong>，并放弃固定验证全部草稿的死板策略——按 DeepInfer 与李博杰《深入理解 AI Infra》第 8 章推导的<strong>变长置信度验证</strong>：由逐位置接受率累乘 <code>p_k = &Pi;_{j&le;k} c_j</code> 得累计期望 <code>E(k) = &Sigma; p_j</code>，每步动态选择使单位时间产出 <strong><code>(1 + E(k)) / t(k)</code></strong> 最大化的最优长度 <code>k*</code>，避免把算力浪费在末尾低置信度草稿上。</li>',
    '  <li><strong>并行块扩散草稿 · DFlash / DFlash2（ICML 2026 <code>arXiv:2602.06036</code> · 2026.08）</strong>：与必须串行跑 <code>&gamma;</code> 步的传统草稿器不同，<strong>DFlash / DFlash2</strong> 利用轻量级掩码块扩散头读取目标模型隐藏态，在<strong>单次并行前向</strong>内一次性草拟 <code>5–15</code> 个候选 Token，将草稿侧延迟大幅砍低，实测实现 <strong><code>2.7–3.4&times;</code></strong> 无损加速（已原生集成 vLLM、SGLang v1.0 与 TensorRT-LLM 1.3+）。</li>',
    '  <li><strong>流式特征并行投机解码 · DStream（<code>arXiv:2612.46599</code>，2026.12.29）</strong>：打破“先完整跑完目标验证，再启动草稿器”的串行边界——在目标模型验证前向的<strong>早期层</strong>即对已提交草稿执行重打分以预测 <code>(boundary, anchor)</code> 接收分支，抢先利用<strong>中间层隐态（Layer <code>E</code>）</strong>起草初始候选块，待更深层特征（Layer <code>L</code>）流式抵达后再对草稿执行双向精炼，将 <strong>2 轮草稿前向无缝重叠塞进 1 轮目标验证内部</strong>。在块大小 <code>32</code> 下，于 Qwen3-4B / 8B 全部 <strong>28 项设置全面击败 DFlash</strong>：贪心解码最高加速 <strong><code>5.56&times;</code></strong>（平均接受长度 <code>AL 6.48 &rarr; 7.57</code>），随机采样（<code>T=1</code>）最高加速 <strong><code>4.14&times;</code></strong>。</li>',
    '  <li><strong>生产双引擎绝技：批自适应草稿深度 + PD 分离草稿 KV 迁移（2026.12）</strong>：① 面对不同并发下的屋顶线迁移，vLLM 在 <strong>Muse Glimmer 1.5（2026-12-21）</strong> 中落地 <code>num_speculative_tokens_per_batch_size</code>，随并发 <code>1..128</code> 自动将 DFlash2 验证深度从 <strong><code>15 &rarr; 7 &rarr; 3</code></strong> 动态回落（单用户 RTX 5090 达 <code>413.5 tok/s</code>、GB300 达 <code>804.3 tok/s</code>，128 并发仍保 <code>9,919 tok/s</code>）；② 在 PD 分离集群中，<strong>vLLM GLM-5.4（DFlash2）</strong>与 <strong>TRT-LLM 1.4（DeepSeek-V4.1 DSpark）</strong>均在 Prefill 侧同步构建草稿器 KV 并随目标 KV 经 NIXL 一并迁移至 Decode 节点，使首字生成即刻具备完整投机能力。</li>',
    '</ul>',

    '<h3 id="a4-spec-regimes">3. 屋顶线三大物理区与高并发盈亏拐点（精确对齐 Calc 7 黄金向量 7A–7D）</h3>',
    '<p>教科书式的早期误区是把“投机解码在高并发一定失效”当成绝对教条。事实上，结合 <em>MagicDec</em>（ICLR 2025，<code>arXiv:2408.11049</code>）与 <em>Batch Speculative Decoding Done Right</em>（<code>arXiv:2510.22876</code>）以及 MoE 专家并集定律，投机解码在不同模型结构与上下文长度下呈现出<strong>三种截然不同的屋顶线物理区</strong>（全部数字与下方 <code>Calc 7</code> 实验室精确一致）：</p>',

    '<figure class="diagram-figure">',
    '  <div class="diagram-scroll">',
    '    <svg class="tech-diagram" viewBox="0 0 760 392" role="img" aria-label="图 A4-2：EAGLE-3 三层特征融合树状注意力掩码与投机解码三大屋顶线物理区加速比曲线">',
    '      <defs>',
    '        <marker id="a4-d2-arrow-solid" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-ink)" />',
    '        </marker>',
    '      </defs>',
    '      <rect x="0" y="0" width="760" height="392" rx="6" fill="var(--diag-bg)" />',
    '      <text x="380" y="26" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="700">EAGLE-3 树状并行验证机制（左）与 Calc 7 三大屋顶线物理区实测曲线（右）</text>',

    '      <!-- Left Panel: EAGLE-3 Feature Fusion & Tree Mask -->',
    '      <rect x="18" y="42" width="320" height="332" rx="8" fill="var(--diag-slate)" stroke="var(--diag-slate-stroke)" stroke-width="1.3" />',
    '      <text x="178" y="65" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">EAGLE-3 三层特征融合 + Tree Mask</text>',

    '      <rect x="34" y="78" width="84" height="34" rx="4" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.1" />',
    '      <text x="76" y="100" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="600">低层 h_low</text>',
    '      <rect x="136" y="78" width="84" height="34" rx="4" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.1" />',
    '      <text x="178" y="100" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="600">中层 h_mid</text>',
    '      <rect x="238" y="78" width="84" height="34" rx="4" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.1" />',
    '      <text x="280" y="100" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="600">高层 h_high</text>',

    '      <line x1="76" y1="112" x2="152" y2="132" stroke="var(--diag-ink)" stroke-width="1.5" marker-end="url(#a4-d2-arrow-solid)" />',
    '      <line x1="178" y1="112" x2="178" y2="132" stroke="var(--diag-ink)" stroke-width="1.5" marker-end="url(#a4-d2-arrow-solid)" />',
    '      <line x1="280" y1="112" x2="204" y2="132" stroke="var(--diag-ink)" stroke-width="1.5" marker-end="url(#a4-d2-arrow-solid)" />',

    '      <rect x="52" y="136" width="252" height="34" rx="5" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.2" />',
    '      <text x="178" y="158" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="600">FC(concat) → 轻量草稿头生成动态树</text>',

    '      <!-- Tree nodes -->',
    '      <circle cx="178" cy="196" r="14" fill="var(--diag-bg)" stroke="var(--diag-blue-stroke)" stroke-width="1.4" />',
    '      <text x="178" y="200" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">t0</text>',
    '      <line x1="166" y1="205" x2="112" y2="232" stroke="var(--diag-ink)" stroke-width="1.5" />',
    '      <line x1="190" y1="205" x2="244" y2="232" stroke="var(--diag-ink)" stroke-width="1.5" />',
    '      <circle cx="104" cy="242" r="14" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.4" />',
    '      <text x="104" y="246" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">t1</text>',
    '      <circle cx="252" cy="242" r="14" fill="var(--diag-bg)" stroke="var(--diag-slate-stroke)" stroke-width="1.4" />',
    '      <text x="252" y="246" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">t2</text>',
    '      <line x1="94" y1="253" x2="68" y2="278" stroke="var(--diag-ink)" stroke-width="1.5" />',
    '      <line x1="114" y1="253" x2="140" y2="278" stroke="var(--diag-ink)" stroke-width="1.5" />',
    '      <line x1="252" y1="256" x2="252" y2="278" stroke="var(--diag-ink)" stroke-width="1.5" />',
    '      <circle cx="62" cy="290" r="14" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.4" />',
    '      <text x="62" y="294" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">t3</text>',
    '      <circle cx="146" cy="290" r="14" fill="var(--diag-bg)" stroke="var(--diag-slate-stroke)" stroke-width="1.4" />',
    '      <text x="146" y="294" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">t4</text>',
    '      <circle cx="252" cy="290" r="14" fill="var(--diag-bg)" stroke="var(--diag-slate-stroke)" stroke-width="1.4" />',
    '      <text x="252" y="294" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">t5</text>',

    '      <rect x="34" y="316" width="288" height="46" rx="5" fill="var(--diag-bg)" stroke="var(--diag-green-stroke)" stroke-width="1.2" />',
    '      <text x="178" y="335" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="600">树因果掩码：t3 仅可见 {t0, t1, t3}，屏蔽 t2/t4/t5</text>',
    '      <text x="178" y="354" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">一次前向并行验证整棵草稿树，选出最长接受路径</text>',

    '      <!-- Right Panel: 3 Physical Regimes Chart -->',
    '      <rect x="354" y="42" width="388" height="332" rx="8" fill="var(--diag-bg)" stroke="var(--diag-slate-stroke)" stroke-width="1.3" />',
    '      <text x="548" y="65" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">端到端加速比 Speedup(B) 随并发批 B 的三区演化</text>',

    '      <!-- Axes: x in [408, 720] (B=1..384), y in [88, 304] (Speedup 0.0..3.0x) -->',
    '      <line x1="408" y1="304" x2="722" y2="304" stroke="var(--diag-ink)" stroke-width="1.5" />',
    '      <line x1="408" y1="88" x2="408" y2="304" stroke="var(--diag-ink)" stroke-width="1.5" />',
    '      <!-- y grid & labels: 3.0x->88, 2.0x->160, 1.0x->232, 0.0x->304 (72px per 1.0x) -->',
    '      <line x1="408" y1="160" x2="720" y2="160" stroke="var(--diag-line)" stroke-width="0.9" stroke-dasharray="3,3" />',
    '      <line x1="408" y1="232" x2="720" y2="232" stroke="var(--diag-coral-stroke)" stroke-width="1.4" stroke-dasharray="6,4" />',
    '      <text x="400" y="93" text-anchor="end" fill="var(--diag-ink-muted)" font-size="12">3.0×</text>',
    '      <text x="400" y="164" text-anchor="end" fill="var(--diag-ink-muted)" font-size="12">2.0×</text>',
    '      <text x="400" y="236" text-anchor="end" fill="var(--diag-ink)" font-size="12" font-weight="700">1.0×</text>',
    '      <text x="400" y="308" text-anchor="end" fill="var(--diag-ink-muted)" font-size="12">0.0×</text>',

    '      <!-- X ticks: B=1(412), B=64(462), B=128(513), B=162(540), B=256(616), B=384(718) -->',
    '      <text x="412" y="322" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">1</text>',
    '      <text x="462" y="322" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">64</text>',
    '      <text x="513" y="322" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">128</text>',
    '      <text x="616" y="322" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">256</text>',
    '      <text x="714" y="322" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">384</text>',

    '      <!-- 7B MagicDec (S=32K): flat 2.630x -> y = 304 - 2.63*72 = 114.6 -->',
    '      <polyline points="412,115 462,115 513,115 616,115 716,115" fill="none" stroke="var(--diag-green-stroke)" stroke-width="2.5" />',
    '      <circle cx="616" cy="115" r="4" fill="var(--diag-green-stroke)" />',

    '      <!-- 7D MoE EAGLE-3: B=1(0.955->235), B=64(2.340->136), B=256(2.629->115), B=384(2.349->135) -->',
    '      <polyline points="412,235 462,136 513,121 616,116 716,135" fill="none" stroke="var(--diag-blue-stroke)" stroke-width="2.5" />',
    '      <circle cx="412" cy="235" r="4" fill="var(--diag-blue-stroke)" />',
    '      <circle cx="616" cy="116" r="4" fill="var(--diag-blue-stroke)" />',

    '      <!-- 7A Dense Short-Ctx: B=1(2.630->115), B=64(2.133->150), B=128(1.204->217), B=162(1.0->232), B=256(0.701->254), B=384(0.591->261) -->',
    '      <polyline points="412,115 462,150 513,217 540,232 616,254 716,261" fill="none" stroke="var(--diag-coral-stroke)" stroke-width="2.5" />',
    '      <circle cx="540" cy="232" r="4.5" fill="var(--diag-coral-stroke)" />',

    '      <!-- Annotations (strictly diag-ink / diag-ink-muted for WCAG contrast) -->',
    '      <text x="536" y="106" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="600">7B MagicDec 32K: 稳态 2.63×</text>',
    '      <text x="646" y="152" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="600">7D MoE: 峰值 2.63×</text>',
    '      <text x="418" y="255" text-anchor="start" fill="var(--diag-ink)" font-size="12" font-weight="600">MoE B=1: 0.955×</text>',
    '      <text x="634" y="279" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="600">7A 稠密短文 B_be=162 → 0.59×</text>',

    '      <!-- Legend inside right panel -->',
    '      <line x1="370" y1="350" x2="394" y2="350" stroke="var(--diag-coral-stroke)" stroke-width="2.5" />',
    '      <text x="400" y="354" fill="var(--diag-ink)" font-size="12">7A 稠密短文</text>',
    '      <line x1="484" y1="350" x2="508" y2="350" stroke="var(--diag-green-stroke)" stroke-width="2.5" />',
    '      <text x="514" y="354" fill="var(--diag-ink)" font-size="12">7B MagicDec</text>',
    '      <line x1="606" y1="350" x2="630" y2="350" stroke="var(--diag-blue-stroke)" stroke-width="2.5" />',
    '      <text x="636" y="354" fill="var(--diag-ink)" font-size="12">7D MoE 曲线</text>',
    '    </svg>',
    '  </div>',
    '  <figcaption class="diagram-caption">图 A4-2：左为 EAGLE-3 三层特征融合与 Tree Attention 树状掩码；右为 Calc 7 黄金向量揭示的投机解码三大屋顶线物理区。</figcaption>',
    '</figure>',

    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr><th scope="col">物理区与黄金向量</th><th scope="col">配置参数（Calc 7 基准）</th><th scope="col" class="num">E[&tau;]</th><th scope="col">关键批大小加速比与算术强度</th><th scope="col">深层物理根因与调度策略</th></tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>区一：稠密短上下文塌缩区</strong><br><small>黄金向量 <code>7A</code></small></td><td>Llama-3 70B FP8/FP8 · 2&times;H100 · <code>S=512</code> · <code>&gamma;=4, &alpha;=0.75, c=0.04</code></td><td class="num"><strong>3.0508</strong></td><td><code>B=1</code>: <strong>2.630&times;</strong> (14.06&rarr;5.34 ms)<br><code>B=64</code>: <strong>2.133&times;</strong> (<code>ver_AI=600.4 &gt; 590.7</code>)<br><code>B=128</code>: <strong>1.204&times;</strong> · <strong><code>B_be = 162</code></strong><br><code>B=256</code>: <strong>0.701&times;</strong> · <code>B=384</code>: <strong>0.591&times;</strong></td><td><code>B=64</code> 时验证批 <code>64&times;5=320</code> 率先越过 H100 FP8 临界强度 <code>I*=590.7</code> 进入算力竞争区；超过 <strong><code>B_be=162</code></strong> 后被拒绝草稿净耗稀缺 Tensor Core 算力，必须动态退避 <code>&gamma;</code> 或关闭投机。</td></tr>',
    '      <tr><td><strong>区二：MagicDec 长上下文抗退化区</strong><br><small>黄金向量 <code>7B</code></small></td><td>同 <code>7A</code>，仅将上下文拉长至 <strong><code>S = 32,768</code></strong></td><td class="num"><strong>3.0508</strong></td><td><code>B=256</code> 仍稳居 <strong>2.630&times;</strong><br><code>ver_AI = 201.1 &lt; 590.7</code><br><strong><code>B_be = null</code></strong>（<code>B &le; 2048</code> 全程正收益）</td><td>长序列下 KV Cache 读取量随 <code>B&middot;S</code> 爆炸并远超权重读取，把高并发系统牢牢钉死在 <strong>KV 带宽受限区</strong>！验证 <code>V=5</code> 个 Token 只读 1 次历史 KV，算力始终富余——推翻“高并发一律关投机”的旧教条。</td></tr>',
    '      <tr><td><strong>区三 A：MoE 因果 MTP 温和爬升区</strong><br><small>黄金向量 <code>7C</code></small></td><td>DeepSeek-V3 FP8/FP8 · 8&times;H200 · <code>S=4096</code> · <code>&gamma;=1, &alpha;=0.85, c=0.03</code></td><td class="num"><strong>1.8500</strong></td><td><code>B=1</code>: <strong>1.184&times;</strong><br><code>B=64</code>: <strong>1.602&times;</strong><br><code>B=192</code>: <strong>1.792&times;</strong></td><td>仅多验 1 步（<code>V=2</code>）虽使 <code>B=1</code> 活跃专家翻倍导致加速受抑，但随着 <code>B</code> 增大专家并集趋近 256 饱和，新增草稿几乎不再拉高权重访存，加速比稳步逼近理论上限 <code>1.85/1.03 = 1.796&times;</code>。</td></tr>',
    '      <tr><td><strong>区三 B：MoE 深草稿非单调倒 U 区</strong><br><small>黄金向量 <code>7D</code></small></td><td>DeepSeek-V3 FP8/FP8 · 8&times;H200 · <code>S=4096</code> · EAGLE-3 <code>&gamma;=4, &alpha;=0.75, c=0.04</code></td><td class="num"><strong>3.0508</strong></td><td><code>B=1</code>: <strong>0.955&times;（反慢于基线！）</strong><br><code>B=64</code>: <strong>2.340&times;</strong><br><code>B=256</code>: <strong>2.629&times;（峰值）</strong><br><code>B=384</code>: <strong>2.349&times;</strong></td><td><strong>极其反直觉的 MoE 现象</strong>：<code>B=1</code> 验 5 步唤醒 <code>37.58</code> 专家，权重读取暴涨 <strong><code>3.04&times;</code></strong>（含 4K KV 总访存 <code>37.2&rarr;112.8 GB = 3.03&times;</code>），把 <code>E[&tau;]=3.05</code> 的红利全吃光还倒贴草稿耗时（<code>0.955&times;</code>）；直到中大并发专家并集饱和后才冲上 <code>2.629&times;</code> 峰顶，<code>B=384</code> 以后再受算力墙轻微回落！</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',

    '<div class="lab-mount" data-lab="calc-7"></div>',

    '<h2 id="a4-quantization">四、全谱推理量化：FP8、AWQ/GPTQ + Marlin W4A16、NVFP4 vs MXFP4 与 KV 量化</h2>',
    '<p>从屋顶线视角审视，量化是唯一同时撬动<strong>显存容量（装得下更大模型与更长 KV）</strong>、<strong>HBM 带宽（Decode 权重搬运减半至四分之一）</strong>与<strong>Tensor Core 峰值算力（Hopper FP8 翻倍、Blackwell FP4 再翻倍至 9–15 PFLOPS）</strong>的三重物理杠杆。现代生产推理已分化为四条分工明确的精度路线：W8A8 FP8 细粒度缩放、W4A16 仅权重量化 + Marlin 极限反量化核、W4A4 Blackwell 原生微块浮点（NVFP4 vs OCP MXFP4），以及面向超长上下文的 KV Cache 量化。</p>',

    '<h3 id="a4-quant-w8a8-w4a16">1. W8A8 FP8 细粒度缩放与 W4A16 AWQ / GPTQ + Marlin 内核微架构</h3>',
    '<p><strong>第一路线：Hopper / Blackwell W8A8 FP8 细粒度缩放</strong>。传统 Per-Tensor FP8 只要单个通道出现百倍级激活离群值（SmoothQuant，ICML 2023 早已揭示这一现象），就会迫使整张张量缩放因子放大、其余 99% 正常值全部下溢归零。DeepSeek-V3 与 DeepGEMM 确立了 <strong>激活 <code>1&times;128</code> 分片在线量化 + 权重 <code>128&times;128</code> 分块离线量化</strong>的工业标准，并需严格区分缩放因子自身的数据类型开销：① 当 <code>1&times;128</code> 块配 <strong>1 字节</strong> <code>UE8M0</code>/FP8 缩放因子时，有效存储为 <code>1 + 1/128 = 1.0078125 B/elem</code>（<code>8.0625 bits</code>）；② 当 Hopper <code>1&times;128</code> 激活块配 <strong>4 字节 FP32</strong> 缩放因子时，有效存储为 <code>1 + 4/128 = 1.03125 B/elem</code>（<code>8.25 bits</code>）；③ DeepSeek-V3 权重采用 <code>128&times;128</code>（16,384 元素）共享 1 个 4 字节 FP32 缩放因子，开销几乎为零，仅 <code>1 + 4/16384 = 1.000244 B/elem</code>（<code>8.0020 bits</code>）。</p>',
    '<p><strong>第二路线：W4A16（AWQ / GPTQ）与 Marlin 混合精度内核</strong>。在 Ampere / Ada / Hopper 集群以及中低并发 Decode 场景（<code>B &le; 16–32</code>），激活保持 FP16/BF16、仅将权重压至 INT4 可避开低比特激活离群值难题。算法侧 <strong>GPTQ</strong>（ICLR 2023）利用近似二阶 Hessian 逆矩阵逐列补偿舍入误差，<strong>AWQ</strong>（MLSys 2024）通过激活幅值识别并保护仅占 <code>~1%</code> 的显著权重通道（Salient Channels）免去二阶求逆；但决定 W4A16 线上生死的真正瓶颈在<strong>算子反量化内核</strong>——朴素实现会因逐元素位提取与低效全局读造成严重指令停顿。IST-DASLab 开源的 <strong>Marlin</strong>（<code>github.com/IST-DASLab/marlin</code>）通过四项硬核微架构协同，将 W4A16 Decode 速度推至逼近理论 <strong><code>4&times;</code></strong> 带宽极限（直到 <code>B = 16–32</code> 仍接近满速）：</p>',
    '<ul>',
    '  <li><strong>离线权重重排（Striped 16&times;64 瓦片布局）</strong>：将 4-bit 权重预先按 Tensor Core <code>mma.sync.m16n8k16</code> 寄存器片段顺序交错打包进连续 128-bit 宽载入字，确保全局显存读 100% 合并且共享内存零 Bank 冲突。</li>',
    '  <li><strong>三级异步流水预取（<code>cp.async</code>）</strong>：利用全局显存直达共享内存的异步拷贝与多级环形缓冲，把下一块压缩权重的 HBM 访存完全隐藏在当前块的 Tensor Core MMA 计算背后。</li>',
    '  <li><strong>寄存器内免查表位运算并行解包（<code>lop3</code> / <code>sub</code> 技巧）</strong>：绝不在循环内做分支或查表，而是把 1 个 32-bit 寄存器里打包的 8 个 INT4 通过 PTX 三元逻辑指令 <code>lop3.b32</code> 直接拼接 FP16 指数魔数位（<code>0x6400</code> 偏置构造合法 <code>half2</code> 浮点位模式），再配合一次 <code>hsub2</code> 减去偏置常量与一次 <code>hmul2</code> 乘以组缩放因子，用区区几条整数/半精度指令在单周期级完成 4 对 FP16 解包。</li>',
    '  <li><strong>非对称与对称组存储账本</strong>：Marlin W4A16 对称 <code>group-128</code>（每 128 元素 1 个 2B FP16 Scale）精确占 <strong><code>0.515625 B/elem</code>（<code>4.125 bits</code>）</strong>；对称 <code>group-64</code> 精确占 <strong><code>0.53125 B/elem</code>（<code>4.250 bits</code>）</strong>；若启用非对称 <code>group-64</code>（额外 2B FP16 Zero-Point），则为 <strong><code>0.5625 B/elem</code>（<code>4.500 bits</code>）</strong>。</li>',
    '</ul>',

    '<h3 id="a4-quant-fp4">2. W4A4 Blackwell 微缩放时代：NVIDIA NVFP4 vs OCP MXFP4 比特级对决</h3>',
    '<p>当并发跨过 <code>B &gt; 32</code> 进入算力区，W4A16 的 Tensor Core 仍按 FP16 吞吐执行，无法解锁硬件 4-bit 算力翻倍。Blackwell（B200 / GB200 / GB300）在硬件指令层原生引入了 4-bit 浮点 <code>E2M1</code>（1 位符号、2 位指数、1 位尾数，仅能表达 <code>{0, &plusmn;0.5, &plusmn;1.0, &plusmn;1.5, &plusmn;2.0, &plusmn;3.0, &plusmn;4.0, &plusmn;6.0}</code> 共 16 个离散值）的微块矩阵乘加（Microscaling MMA）。但同样是 <code>E2M1</code> 载荷，<strong>OCP MXFP4</strong> 与 <strong>NVIDIA NVFP4</strong> 在块粒度与缩放因子表示上的细微差异，决定了复杂推理与代码任务的精度生死：</p>',

    '<figure class="diagram-figure">',
    '  <div class="diagram-scroll">',
    '    <svg class="tech-diagram" viewBox="0 0 760 396" role="img" aria-label="图 A4-3：FP8 1x128、OCP MXFP4、Blackwell NVFP4 微块比特布局与 Marlin W4A16 寄存器位解包对比图">',
    '      <defs>',
    '        <marker id="a4-d3-arrow-solid" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-ink)" />',
    '        </marker>',
    '      </defs>',
    '      <rect x="0" y="0" width="760" height="396" rx="6" fill="var(--diag-bg)" />',
    '      <text x="380" y="26" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="700">推理量化全谱微块比特布局（上）与 Marlin W4A16 寄存器并行解包流水（下）</text>',

    '      <!-- Row 1: FP8 1x128 -->',
    '      <rect x="20" y="44" width="720" height="62" rx="6" fill="var(--diag-slate)" stroke="var(--diag-slate-stroke)" stroke-width="1.2" />',
    '      <text x="34" y="67" fill="var(--diag-ink)" font-size="13" font-weight="700">W8A8 FP8 细粒度块</text>',
    '      <text x="34" y="90" fill="var(--diag-ink-muted)" font-size="12">1.0078 B (1B) / 1.0313 B (FP32)</text>',
    '      <rect x="256" y="56" width="320" height="36" rx="4" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.2" />',
    '      <text x="416" y="79" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="600">128 × FP8 (E4M3) 载荷 = 128 Bytes</text>',
    '      <rect x="586" y="56" width="140" height="36" rx="4" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.2" />',
    '      <text x="656" y="79" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="600">1B UE8M0 / 4B FP32</text>',

    '      <!-- Row 2: OCP MXFP4 -->',
    '      <rect x="20" y="116" width="720" height="62" rx="6" fill="var(--diag-slate)" stroke="var(--diag-slate-stroke)" stroke-width="1.2" />',
    '      <text x="34" y="139" fill="var(--diag-ink)" font-size="13" font-weight="700">OCP MXFP4 (开放标准)</text>',
    '      <text x="34" y="162" fill="var(--diag-ink-muted)" font-size="12">0.53125 B/elem (4.25 bits)</text>',
    '      <rect x="256" y="128" width="290" height="36" rx="4" fill="var(--diag-coral)" stroke="var(--diag-coral-stroke)" stroke-width="1.2" />',
    '      <text x="401" y="151" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="600">32 × FP4 (E2M1) 载荷 = 16 Bytes</text>',
    '      <rect x="556" y="128" width="170" height="36" rx="4" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.2" />',
    '      <text x="641" y="151" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="600">1B E8M0 (仅 2^k 粗缩放)</text>',

    '      <!-- Row 3: NVIDIA NVFP4 -->',
    '      <rect x="20" y="188" width="720" height="68" rx="6" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.4" />',
    '      <text x="34" y="213" fill="var(--diag-ink)" font-size="13" font-weight="700">NVIDIA NVFP4 (Blackwell)</text>',
    '      <text x="34" y="237" fill="var(--diag-ink-muted)" font-size="12">0.5625 B/elem (4.50 bits)</text>',
    '      <rect x="256" y="200" width="194" height="42" rx="4" fill="var(--diag-bg)" stroke="var(--diag-green-stroke)" stroke-width="1.2" />',
    '      <text x="353" y="226" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="600">16 × E2M1 = 8 Bytes</text>',
    '      <rect x="460" y="200" width="136" height="42" rx="4" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.2" />',
    '      <text x="528" y="218" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="600">1B FP8 (E4M3)</text>',
    '      <text x="528" y="236" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">带尾数微块缩放</text>',
    '      <rect x="606" y="200" width="120" height="42" rx="4" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.2" />',
    '      <text x="666" y="218" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="600">+ Tensor FP32</text>',
    '      <text x="666" y="236" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">二级全局缩放</text>',

    '      <!-- Row 4: Marlin W4A16 Register Unpacking Pipeline -->',
    '      <rect x="20" y="272" width="720" height="108" rx="8" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.4" />',
    '      <text x="36" y="296" fill="var(--diag-ink)" font-size="13" font-weight="700">Marlin W4A16 (0.5156 B g128 sym) 寄存器免查表解包：B ≤ 16–32 逼近 4× 带宽极限</text>',

    '      <rect x="34" y="310" width="152" height="54" rx="5" fill="var(--diag-bg)" stroke="var(--diag-blue-stroke)" stroke-width="1.2" />',
    '      <text x="110" y="332" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="600">Striped 16×64 权重</text>',
    '      <text x="110" y="352" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">cp.async 异步预取</text>',

    '      <line x1="186" y1="337" x2="210" y2="337" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#a4-d3-arrow-solid)" />',

    '      <rect x="214" y="310" width="158" height="54" rx="5" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.2" />',
    '      <text x="293" y="332" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="600">8×INT4 in 32b Reg</text>',
    '      <text x="293" y="352" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">lop3 拼 0x6400 魔数</text>',

    '      <line x1="372" y1="337" x2="396" y2="337" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#a4-d3-arrow-solid)" />',

    '      <rect x="400" y="310" width="150" height="54" rx="5" fill="var(--diag-bg)" stroke="var(--diag-green-stroke)" stroke-width="1.2" />',
    '      <text x="475" y="332" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="600">hsub2 去偏 + hmul2</text>',
    '      <text x="475" y="352" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">乘 FP16 组缩放因子</text>',

    '      <line x1="550" y1="337" x2="574" y2="337" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#a4-d3-arrow-solid)" />',

    '      <rect x="578" y="310" width="146" height="54" rx="5" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.2" />',
    '      <text x="651" y="332" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="600">Tensor Core MMA</text>',
    '      <text x="651" y="352" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">m16n8k16 零落盘直算</text>',
    '    </svg>',
    '  </div>',
    '  <figcaption class="diagram-caption">图 A4-3：W8A8 FP8、OCP MXFP4、Blackwell NVFP4 的微块缩放位布局对比，以及 Marlin W4A16 的片上寄存器无查表反量化流水。</figcaption>',
    '</figure>',

    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr><th scope="col">量化格式</th><th scope="col">载荷与缩放元数据</th><th scope="col" class="num">精确字节 / 元素</th><th scope="col" class="num">等效比特</th><th scope="col">精度与硬件行为特征</th></tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>BF16 基线</strong></td><td>16-bit 浮点无块缩放</td><td class="num">2.0000 B</td><td class="num">16.000 bits</td><td>参考精度基线</td></tr>',
    '      <tr><td><strong>FP8 <code>1&times;128</code>（1B Scale）</strong></td><td>E4M3 + 每 128 元素 1B UE8M0/FP8 缩放</td><td class="num"><strong>1.0078 B</strong></td><td class="num">8.0625 bits</td><td><code>1 + 1/128</code>，Blackwell MX/UE8M0-scaled FP8</td></tr>',
    '      <tr><td><strong>FP8 <code>1&times;128</code>（4B FP32 Scale）</strong></td><td>E4M3 + 每 128 元素 4B FP32 缩放</td><td class="num"><strong>1.03125 B</strong></td><td class="num">8.2500 bits</td><td><code>1 + 4/128</code>，DeepSeek-V3 Hopper 激活缩放标准</td></tr>',
    '      <tr><td><strong>FP8 <code>128&times;128</code>（4B FP32 Scale）</strong></td><td>E4M3 + 每 16,384 元素 4B FP32 缩放</td><td class="num"><strong>1.000244 B</strong></td><td class="num">8.0020 bits</td><td><code>1 + 4/16384</code>，DeepSeek-V3 权重近零元数据开销</td></tr>',
    '      <tr><td><strong>W4A16 g128 对称（Marlin）</strong></td><td>INT4 + 每 128 元素 2B FP16 缩放</td><td class="num"><strong>0.5156 B</strong></td><td class="num">4.1250 bits</td><td><code>0.5 + 2/128</code>；若加 FP16 零点则为 <code>0.53125 B (4.25b)</code></td></tr>',
    '      <tr><td><strong>W4A16 g64 对称 / 非对称</strong></td><td>INT4 + 每 64 元素 FP16 缩放（+ 零点）</td><td class="num"><strong>0.53125 B</strong> / 0.5625 B</td><td class="num">4.250 / 4.500 bits</td><td>更细分组压低激活离群点影响，适配中低并发卡槽</td></tr>',
    '      <tr><td><strong>OCP MXFP4</strong></td><td>E2M1 + 每 32 元素 1B <strong>E8M0</strong>（仅 2 的幂）</td><td class="num"><strong>0.53125 B</strong></td><td class="num">4.2500 bits</td><td><code>0.5 + 1/32</code>；2 的幂步进在最差情形浪费高达 50% 动态范围</td></tr>',
    '      <tr><td><strong>NVIDIA NVFP4</strong></td><td>E2M1 + 每 <strong>16 元素</strong> 1B <strong>FP8 (E4M3)</strong> + 全局 <strong>FP32</strong></td><td class="num"><strong>0.5625 B</strong></td><td class="num">4.5000 bits</td><td><code>0.5 + 1/16</code>；微块减半 + 尾数缩放，消除离群塌缩并解锁 Blackwell 9–15 PFLOPS</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',

    '<h3 id="a4-quant-kv">3. KV Cache 量化（FP8 / NVFP4 / INT4）、RoPE 非对称性与 Attention Sink 保护</h3>',
    '<p>在超长上下文与大规模并发场景（例如 <code>Calc 7</code> 的 MagicDec 32K/128K 区间）下，KV Cache 体积迅速超过权重本身成为显存与带宽第一杀手。以 <strong>Llama-3 70B（<code>L = 80, n_kv = 8, d_h = 128 &rarr; 163,840</code> 个 KV 元素/Token）</strong>为例，精算不同 KV 精度在 128K（<code>131,072</code> tokens）下的单请求显存账单：</p>',
    '<ul>',
    '  <li><strong>BF16 KV（<code>2.0 B/elem</code>）</strong>：<strong><code>327,680 B/tok</code></strong>（<code>320.0 KiB/tok</code>），单条 128K 请求独吞 <strong><code>42.95 GB</code>（<code>40.00 GiB</code>）</strong>——半张 H100 显存瞬间被一个用户填满。</li>',
    '  <li><strong>FP8 KV（<code>1.0 B/elem</code>）</strong>：<strong><code>163,840 B/tok</code></strong>（<code>160.0 KiB/tok</code>），128K 降至 <strong><code>21.47 GB</code>（<code>20.00 GiB</code>）</strong>，几乎零精度掉点，已成为 vLLM / SGLang 生产默认首选。</li>',
    '  <li><strong>NVFP4 KV（<code>0.5625 B/elem</code>）</strong>：<strong><code>92,160 B/tok</code></strong>（<code>90.0 KiB/tok</code>），128K 压至仅 <strong><code>12.08 GB</code>（<code>11.25 GiB</code>）</strong>（对照 OCP MXFP4 <code>0.53125 B</code> 为 <code>87,040 B/tok</code> / <code>11.41 GB</code>），并发承载能力暴涨 <strong><code>3.56&times;</code></strong>！</li>',
    '</ul>',
    '<p>但要让 4-bit KV 量化在长链推理与强化学习采样中不崩精度，必须尊重 Key 与 Value 在几何分布上的根本非对称性，并实施三项精细防护：① <strong>Key 按通道（Per-Channel / RoPE 感知）量化 vs Value 按 Token（Per-Token）量化</strong>：Key 矩阵存在跨 Token 持续稳定的固定离群通道（且经 RoPE 旋转后呈现成对维度耦合），若按 Token 量化会把整行动态范围撑爆；Value 矩阵的离群值则局限于少数特定 Token（如标点与首 Token），因此 Value 必须按 Token（或按 Head + Token）独立量化。② <strong>Attention Sink 锚点保护</strong>：自回归模型普遍将大量剩余注意力权重倾泻在序列最开头的 <code>4–8</code> 个初始 Token（<strong>Attention Sink</strong>）以及最新滑动窗口 Token 上；生产 KV 量化内核（如 FP8/INT4 KV 引擎）通常对前几个 Sink Token 与尚未满块的尾部残留 Buffer 保留 FP16/BF16 原精度，避免全局 Softmax 分母偏移引发语义雪崩。③ <strong>量化感知强化学习协同（如 <code>KV4-RL</code>，2026）</strong>：当长推理链进入万级思考 Token 并配合 RL Rollout 时，直接离线强压 4-bit KV 仍会放大推理路径分叉误差；在后训练或 RL 采样阶段显式对齐低比特 KV 分布，可将长链推理的 4-bit KV 精度损毁压缩至近乎无感。</p>',
    '<p>此外，无论是上线 FP8、Marlin W4A16 还是 Blackwell NVFP4，生产模型切忌执行“一刀切全模型低比特”，而必须严守<strong>敏感层混合精度白名单（Mixed-Precision Whitelist）</strong>与<strong>页对齐元数据布局</strong>两条工程铁律：① <strong>必须保留 BF16 / FP32 的核心敏感层</strong>——词嵌入表（Embedding）、全部 <code>RMSNorm / LayerNorm</code>、最终词表投影头（<code>LM Head</code>），以及 <strong>MoE 路由器门控矩阵（Router Gate）</strong>！这些层的总参数占比不足 <code>1%</code>，几乎不影响吞吐，却对数值扰动极度敏感：尤其一旦把 MoE Router Gate 压成 4-bit，微小 Logits 舍入就会颠倒 top-8 专家排序，不仅引发长链推理准确率陡降，还会人为制造极端 Zipf 路由塌缩压垮 EPLB；② <strong>Paged KV 块的缩放因子紧邻布局</strong>——在 PagedAttention / FlashMLA 的 16-token 或 64-token 物理页尾部紧凑内联存放该页各微块的 FP8/FP16 缩放因子，确保注意力核一次合并事务即可同时载入压缩 KV 与对应缩放因子，绝不引入二次随机指针跳转拖慢 HBM 带宽。</p>',

    '<details class="optional-deep deep-spec">',
    '  <summary>NVFP4 为何仅多花 0.25 bit/元素就能在推理基准上大幅拉开与 OCP MXFP4 的精度差距？</summary>',
    '  <div class="optional-deep-body">',
    '    <p>拆开两者量化误差上界即可一目了然：在 <code>E2M1</code> 最大可表达正值 <code>6.0</code> 的约束下，设微块内最大绝对值为 <code>m = max|x_i|</code>。<strong>OCP MXFP4</strong> 强制缩放因子 <code>s = 2^k</code>（<code>E8M0</code> 无尾数位）：假设某 32 元素块的最大值刚好是 <code>m = 6.1</code>（只比 <code>6.0</code> 大 1.7%），<code>E8M0</code> 被迫把缩放因子直接翻倍到 <code>s = 2</code>（映射上界 <code>12.0</code>）！整块内全部 32 个元素瞬间白白浪费掉近 <strong><code>50%</code></strong> 的编码动态范围，原本就只有 16 个离散刻度的 <code>E2M1</code> 等效掉失整整 1 bit 精度。反观 <strong>NVIDIA NVFP4</strong> 做出双重修正：① 微块尺寸从 <code>32</code> 砍半为 <strong><code>16</code></strong>，把单颗离群值祸害的邻近元素数量直接减半；② 块缩放因子采用带 3 位尾数的 <strong>FP8 (E4M3)</strong>，可精准贴合 <code>m / 6.0</code> 而不再粗暴跳 2 的整数次幂，外加一层张量级 <strong>FP32</strong> 缩放托底防 FP8 缩放本身上下溢——仅用 <code>0.5625 &minus; 0.53125 = 0.03125 B</code>（<code>0.25 bit</code>）的微小代价，换来质变级的数值保真度。</p>',
    '  </div>',
    '</details>',
    '<div class="callout callout-info">',
    '  <p class="callout-title">2026.12 反直觉实证 · ReLU&sup2; 激活稀疏下为何 8-bit E4M3 反而打败 4-bit MXFP4？（vLLM Amazon Ergo，2026-12-22）</p>',
    '  <p>除权重量化外，<strong>MoE 激活稀疏（Activation Sparsity）</strong>已成为低延迟解码的另一枚杠杆：vLLM 团队在 <strong>Amazon Ergo（1.1T 总参 / 55B 激活）</strong> 中实测，采用 ReLU&sup2; 门控后输入路由专家 <code>GEMM2</code> 的激活向量存在高达 <strong><code>84–97%</code> 的精确零值</strong>。通过专用稀疏 <code>GEMM2</code> 内核跳过零行后，实测在 B200 16 并发 AgentX 上取得 <strong><code>+7–10%</code> 端到端解码提速</strong>（<code>295 &rarr; 325 tok/s/user</code>），在 H200 上取得 <strong><code>1.7–2.1&times;</code> <code>GEMM2</code> 加速</strong>，在 B300 上实现 <strong><code>1.24–1.30&times;</code> 完整 MoE 加速</strong>。</p>',
    '  <p>更发人深省的量化微架构洞见出现在<strong>块缩放与非结构化稀疏的碰撞</strong>上：在 <code>B = 16</code> 稀疏 <code>GEMM2</code> 中，尽管 <strong>8-bit FP8 E4M3</strong> 需要读取 <code>82 MB</code>（远多于 <strong>4-bit MXFP4</strong> 的 <code>45 MB</code>），实测耗时却是 <strong>E4M3 <code>18.7 &mu;s</code> 反杀 MXFP4 <code>25.0 &mu;s</code></strong>！根因在于 <strong>MXFP4 的 32 元素共享缩放块碎片化</strong>——随机分散的非零活跃行几乎跨越了 <strong><code>127 / 128</code></strong> 个 MXFP4 缩放组，迫使内核必须把 <strong><code>33,320</code> 行</strong>整组拆包喂给 Tensor Core（而按行独立跳过零值的 E4M3 只需送入 <strong><code>9,961</code> 行</strong>），彻底抵消了 4-bit 带宽减半的理论红利。这提醒架构师：<strong>当模型同时叠加高激活稀疏与块量化时，必须按真实微块对齐膨胀后的有效行数评估，切忌只看纸面字节数</strong>。</p>',
    '</div>',

    '<h2 id="a4-spec-code">五、生产级实现骨架：树状投机验证、Wide-EP 双批重叠与量化微块仿真</h2>',
    '<p>下面给出三组可直接映射到生产推理引擎（SGLang / vLLM / NVIDIA Dynamo）的核心代码与配置骨架，覆盖树状无损投机验证与屋顶线自适应开关、Dynamo+NIXL 按层流水配置、Wide-EP DBO/TBO 异步双流调度及 CLI，以及 Marlin W4A16 位运算解包与 FP8/MXFP4/NVFP4 微块误差基准。</p>',

    '<h3 id="a4-code-spec">1. EAGLE-3 树状投机验证与 NVIDIA Dynamo + NIXL 生产配置</h3>',
    '<div class="code-tabs" data-code-tabs>',
    '  <div class="code-tablist" role="tablist" aria-label="树状无损投机解码引擎与 Dynamo NIXL PD 分离配置">',
    '    <button type="button" role="tab" aria-selected="true">树状无损验证 + 屋顶线门控 (python)</button>',
    '    <button type="button" role="tab" aria-selected="false">Dynamo + NIXL 按层流水配置 (yaml)</button>',
    '  </div>',
    '  <div class="code-tab-panel" role="tabpanel">',
    '    <pre class="code-block" data-title="eagle3-tree-specdec.py"><code data-lang="python"># EAGLE-3 树状注意力掩码 + 严格无损残差拒绝采样 + 高并发屋顶线自适应门控\n' +
    'from dataclasses import dataclass\n' +
    'import random\n' +
    '\n' +
    '@dataclass\n' +
    'class RooflineGateConfig:\n' +
    '    b_break_even_short: int = 162     # Calc 7A 稠密短上下文盈亏批拐点\n' +
    '    magicdec_ctx_threshold: int = 8192 # 超过该长度进入 MagicDec KV 带宽区\n' +
    '    moe_min_batch_deep_draft: int = 8 # MoE 深草稿规避 B=1 0.955x 倒挂区\n' +
    '    min_accept_rate: float = 0.55\n' +
    '\n' +
    'def choose_adaptive_gamma(batch_size, seq_len, is_moe, ema_alpha, base_gamma, cfg):\n' +
    '    if ema_alpha &lt; cfg.min_accept_rate:\n' +
    '        return 0\n' +
    '    if is_moe and batch_size &lt; cfg.moe_min_batch_deep_draft:\n' +
    '        return 1  # 低并发 MoE 切回轻量 MTP (gamma=1) 避免 3.04x 专家权重读暴涨\n' +
    '    if not is_moe and seq_len &lt; cfg.magicdec_ctx_threshold:\n' +
    '        if batch_size &gt;= cfg.b_break_even_short:\n' +
    '            return 0  # 短上下文越过算力饱和点，立即关闭投机防负吞吐\n' +
    '        if batch_size &gt;= cfg.b_break_even_short // 2:\n' +
    '            return max(1, base_gamma // 2)\n' +
    '    return base_gamma\n' +
    '\n' +
    'def build_tree_causal_mask(parents):\n' +
    '    # parents[i] 为节点 i 的父节点索引（根节点为 -1），构造 [N, N] 树状因果掩码\n' +
    '    n = len(parents)\n' +
    '    mask = [[False] * n for _ in range(n)]\n' +
    '    for i in range(n):\n' +
    '        cur = i\n' +
    '        while cur != -1:\n' +
    '            mask[i][cur] = True\n' +
    '            cur = parents[cur]\n' +
    '    return mask\n' +
    '\n' +
    'def verify_draft_path_lossless(draft_toks, q_dists, p_dists, rng=None):\n' +
    '    # 严格保证输出分布 P(out=x) == p(x) 的拒绝采样与残差修正\n' +
    '    rng = rng or random\n' +
    '    accepted = []\n' +
    '    for i, x in enumerate(draft_toks):\n' +
    '        p_x = p_dists[i][x]\n' +
    '        q_x = max(q_dists[i][x], 1e-12)\n' +
    '        if rng.random() &lt;= min(1.0, p_x / q_x):\n' +
    '            accepted.append(x)\n' +
    '        else:\n' +
    '            residual = [max(0.0, p_v - q_v) for p_v, q_v in zip(p_dists[i], q_dists[i])]\n' +
    '            beta = sum(residual)\n' +
    '            probs = [r / beta for r in residual] if beta &gt; 1e-12 else p_dists[i]\n' +
    '            accepted.append(rng.choices(range(len(probs)), weights=probs, k=1)[0])\n' +
    '            return accepted, False\n' +
    '    # 全部 gamma 个草稿均通过，额外收获目标分布第 gamma+1 个奖励 Token\n' +
    '    bonus_p = p_dists[len(draft_toks)]\n' +
    '    accepted.append(rng.choices(range(len(bonus_p)), weights=bonus_p, k=1)[0])\n' +
    '    return accepted, True</code></pre>',
    '  </div>',
    '  <div class="code-tab-panel" role="tabpanel" hidden>',
    '    <pre class="code-block" data-title="dynamo-nixl-pd-profile.yaml"><code data-lang="yaml"># NVIDIA Dynamo v1.8.0+ (含 Sidecar GA；≥1.6.0 已修复 CVE-2026-67467) + NIXL v1.6.0 + LMCache\n' +
    'cluster_serving:\n' +
    '  model: "deepseek-ai/DeepSeek-V3"\n' +
    '  kv_dtype: "fp8_e4m3"                # 40,016 B/tok (FlashMLA FP8)\n' +
    '  router:\n' +
    '    type: "kv_aware_smart_router"\n' +
    '    prefix_affinity_weight: 0.72      # 平衡 Radix 缓存命中率与队列深度\n' +
    '    early_rejection:\n' +
    '      enabled: true                   # Mooncake 风格过载早拒保护 Goodput\n' +
    '      max_predicted_ttft_ms: 850\n' +
    '      max_predicted_itl_ms: 45\n' +
    '  planner:\n' +
    '    dynamic_pd_rebalance: true        # 按输入/输出比实时热切换 P:D 配比\n' +
    '    min_prefill_workers: 4\n' +
    '    min_decode_workers: 12\n' +
    '    rebalance_window_sec: 30\n' +
    '  nixl_transport:\n' +
    '    backends: ["nvlink", "ucx_gdrcopy_rdma"]\n' +
    '    transfer_mode: "layer_wise_pipelined"\n' +
    '    pipeline_depth: 4                 # 并发挂起 4 层 RDMA Write 隐藏 (L-1)/L\n' +
    '    zero_copy_gpu_direct: true\n' +
    '    rdma_hca_list: "mlx5_0,mlx5_1,mlx5_2,mlx5_3,mlx5_4,mlx5_5,mlx5_6,mlx5_7"\n' +
    '  kv_offload:\n' +
    '    engine: "lmcache"\n' +
    '    local_host_dram_gb_per_node: 512  # PCIe5 重载 ~50 GB/s (42.95 ms @ 2.15 GB)\n' +
    '    remote_rdma_pool_enabled: true    # Mooncake 远端池 ~42.5 GB/s (50.53 ms)\n' +
    '    eviction_policy: "lru_prefix_tree"\n' +
    '  pools:\n' +
    '    prefill:\n' +
    '      parallelism: { dp_attn: 32, ep: 32, tp: 1 }\n' +
    '      deepep_mode: "normal_high_throughput"\n' +
    '    decode:\n' +
    '      parallelism: { dp_attn: 320, ep: 320, tp: 1 }\n' +
    '      deepep_mode: "low_latency_ibgda_fp8_dispatch"\n' +
    '      eplb_redundant_slots: 64\n' +
    '      enable_dbo_tbo: true</code></pre>',
    '  </div>',
    '</div>',

    '<h3 id="a4-code-wide-ep">2. Wide-EP DBO/TBO 双批重叠调度与 SGLang 生产启动脚本</h3>',
    '<div class="code-tabs" data-code-tabs>',
    '  <div class="code-tablist" role="tablist" aria-label="Wide-EP 双批重叠调度骨架与生产部署命令">',
    '    <button type="button" role="tab" aria-selected="true">DBO/TBO 双流调度与 EPLB 路由 (python)</button>',
    '    <button type="button" role="tab" aria-selected="false">Wide-EP + DeepEP + EPLB 启动命令 (bash)</button>',
    '  </div>',
    '  <div class="code-tab-panel" role="tabpanel">',
    '    <pre class="code-block" data-title="wide-ep-dbo-runtime.py"><code data-lang="python"># Wide-EP Decode：DP-Attention + EPLB 冗余槽映射 + DBO/TBO 双微批异步重叠\n' +
    'class EPLBRouterTable:\n' +
    '    def __init__(self, logical_to_physical):\n' +
    '        # logical_to_physical[e] = [slot_0, slot_1, ...] 热点专家拥有多个物理副本\n' +
    '        self.l2p = logical_to_physical\n' +
    '        self.rr_cursor = [0] * len(logical_to_physical)\n' +
    '\n' +
    '    def map_topk_experts(self, token_expert_ids):\n' +
    '        physical_ids = []\n' +
    '        for row in token_expert_ids:\n' +
    '            mapped_row = []\n' +
    '            for e in row:\n' +
    '                slots = self.l2p[e]\n' +
    '                idx = self.rr_cursor[e] % len(slots)\n' +
    '                self.rr_cursor[e] += 1\n' +
    '                mapped_row.append(slots[idx])\n' +
    '            physical_ids.append(mapped_row)\n' +
    '        return physical_ids\n' +
    '\n' +
    'def wide_ep_dbo_decode_layer(batch, layer, ep_comm, eplb_table, dbo_min_tokens=64):\n' +
    '    # 低并发时自动回落单批，避免劈半后重复读专家权重得不偿失\n' +
    '    if len(batch) &lt; dbo_min_tokens:\n' +
    '        h = layer.dp_flashmla_attention(batch)\n' +
    '        phys_ids = eplb_table.map_topk_experts(layer.gate_topk(h))\n' +
    '        recv = ep_comm.dispatch_fp8_sync(h, phys_ids)\n' +
    '        out = layer.local_moe_grouped_gemm(recv)\n' +
    '        return ep_comm.combine_bf16_sync(out) + layer.shared_expert(h)\n' +
    '\n' +
    '    mid = len(batch) // 2\n' +
    '    batch_a, batch_b = batch[:mid], batch[mid:]\n' +
    '\n' +
    '    # Stage 1: Batch A 完成 DP-Attention 后立刻走低延迟 IBGDA 异步 FP8 Dispatch\n' +
    '    h_a = layer.dp_flashmla_attention(batch_a)\n' +
    '    ids_a = eplb_table.map_topk_experts(layer.gate_topk(h_a))\n' +
    '    hook_disp_a = ep_comm.dispatch_async_fp8(h_a, ids_a)\n' +
    '\n' +
    '    # Stage 2: 用 Batch B 的 MLA + 共享专家计算完全隐藏 Batch A 的跨机网络延迟\n' +
    '    h_b = layer.dp_flashmla_attention(batch_b)\n' +
    '    shared_a = layer.shared_expert(h_a)\n' +
    '    ids_b = eplb_table.map_topk_experts(layer.gate_topk(h_b))\n' +
    '    recv_a = hook_disp_a.wait_and_receive()\n' +
    '    hook_disp_b = ep_comm.dispatch_async_fp8(h_b, ids_b)\n' +
    '\n' +
    '    # Stage 3: A 算完本地分组 GEMM 发起 BF16 Combine，同时计算 B 的共享与路由专家\n' +
    '    moe_a = layer.local_moe_grouped_gemm(recv_a)\n' +
    '    hook_comb_a = ep_comm.combine_async_bf16(moe_a)\n' +
    '    shared_b = layer.shared_expert(h_b)\n' +
    '    moe_b = layer.local_moe_grouped_gemm(hook_disp_b.wait_and_receive())\n' +
    '    hook_comb_b = ep_comm.combine_async_bf16(moe_b)\n' +
    '\n' +
    '    out_a = hook_comb_a.wait_and_receive() + shared_a\n' +
    '    out_b = hook_comb_b.wait_and_receive() + shared_b\n' +
    '    return out_a, out_b</code></pre>',
    '  </div>',
    '  <div class="code-tab-panel" role="tabpanel" hidden>',
    '    <pre class="code-block" data-title="launch-wide-ep-sglang.sh"><code data-lang="bash">#!/usr/bin/env bash\n' +
    '# 生产级 SGLang DeepSeek-V3 PD 分离 + DP-Attention + Wide-EP + DeepEP + EPLB + TBO\n' +
    'set -euo pipefail\n' +
    '\n' +
    'MODEL_PATH="/models/DeepSeek-V3-FP8"\n' +
    'MASTER_ADDR="${MASTER_ADDR:-10.20.0.10}"\n' +
    'NODE_RANK="${NODE_RANK:-0}"\n' +
    '\n' +
    '# 公共底层网络优化：启用 NVSHMEM IBGDA 绕过 CPU 代理，释放 SM 给 DBO/TBO 计算\n' +
    'export NVSHMEM_IB_ENABLE_IBGDA=1\n' +
    'export NVSHMEM_IBGDA_NUM_RC_PER_PE=2\n' +
    'export NCCL_IB_HCA="mlx5_0,mlx5_1,mlx5_2,mlx5_3,mlx5_4,mlx5_5,mlx5_6,mlx5_7"\n' +
    'export SGLANG_DEEPEP_NUM_MAX_DISPATCH_TOKENS_PER_RANK=256\n' +
    '\n' +
    'if [ "${ROLE:-decode}" = "prefill" ]; then\n' +
    '  # Prefill 池：4 节点 EP32 + DeepEP Normal 高吞吐模式 + Two-Batch Overlap\n' +
    '  python3 -m sglang.launch_server \\\n' +
    '    --model-path "${MODEL_PATH}" \\\n' +
    '    --disaggregation-mode prefill \\\n' +
    '    --disaggregation-transfer-backend nixl \\\n' +
    '    --tp-size 32 --dp-size 32 --enable-dp-attention \\\n' +
    '    --ep-size 32 --enable-deepep-moe --deepep-mode normal \\\n' +
    '    --enable-two-batch-overlap \\\n' +
    '    --enable-eplb --ep-num-redundant-experts 32 \\\n' +
    '    --eplb-rebalance-num-iterations 1000 \\\n' +
    '    --dist-init-addr "${MASTER_ADDR}:29500" --nnodes 4 --node-rank "${NODE_RANK}"\n' +
    'else\n' +
    '  # Decode 池：40 节点 EP320 + DeepEP Low-Latency FP8 Dispatch + 64 热点冗余槽 + MTP\n' +
    '  python3 -m sglang.launch_server \\\n' +
    '    --model-path "${MODEL_PATH}" \\\n' +
    '    --disaggregation-mode decode \\\n' +
    '    --disaggregation-transfer-backend nixl \\\n' +
    '    --tp-size 320 --dp-size 320 --enable-dp-attention \\\n' +
    '    --ep-size 320 --enable-deepep-moe --deepep-mode low_latency \\\n' +
    '    --moe-a2a-backend deepep --enable-two-batch-overlap \\\n' +
    '    --enable-eplb --ep-num-redundant-experts 64 \\\n' +
    '    --speculative-algorithm NEXTN --speculative-num-steps 1 \\\n' +
    '    --kv-cache-dtype fp8_e4m3 \\\n' +
    '    --dist-init-addr "${MASTER_ADDR}:29600" --nnodes 40 --node-rank "${NODE_RANK}"\n' +
    'fi</code></pre>',
    '  </div>',
    '</div>',

    '<h3 id="a4-code-quant">3. Marlin W4A16 寄存器位解包与 MXFP4 vs NVFP4 微块误差仿真器</h3>',
    '<pre class="code-block" data-title="marlin-nvfp4-quant-sim.py"><code data-lang="python"># 1) Marlin W4A16 无查表位打包/解包逻辑演示  2) OCP MXFP4 vs NVIDIA NVFP4 量化误差对比\n' +
    'import math\n' +
    'import struct\n' +
    '\n' +
    'E2M1_LEVELS = [-6.0, -4.0, -3.0, -2.0, -1.5, -1.0, -0.5, 0.0,\n' +
    '                0.5,  1.0,  1.5,  2.0,  3.0,  4.0,  6.0]\n' +
    '\n' +
    'def marlin_pack_8x_uint4(vals_8):\n' +
    '    # 将 8 个 [0..15] 无符号 4-bit 权重打入单个 uint32（交错位序便于 lop3 一次取 2 个 half）\n' +
    '    word = 0\n' +
    '    for i, v in enumerate(vals_8):\n' +
    '        word |= (int(v) &amp; 0xF) &lt;&lt; (4 * i)\n' +
    '    return word\n' +
    '\n' +
    'def marlin_lop3_unpack_pair_fp16(word, shift_bits, scale, zero_bias=8.0):\n' +
    '    # 模拟 Marlin 内核：将 4-bit 整数直接并入 FP16 魔数 0x6400 (代表 1024.0) 的低尾数位\n' +
    '    # 硬件单条 lop3 + hsub2 即可把整型无分支转为 IEEE-754 half，免除昂贵 I2F/查表\n' +
    '    nibble = (word &gt;&gt; shift_bits) &amp; 0xF\n' +
    '    fp16_bits = 0x6400 | nibble\n' +
    '    fp16_val = struct.unpack("&lt;e", struct.pack("&lt;H", fp16_bits))[0]\n' +
    '    return (fp16_val - 1024.0 - zero_bias) * scale\n' +
    '\n' +
    'def quant_nearest_e2m1(x):\n' +
    '    return min(E2M1_LEVELS, key=lambda lv: abs(x - lv))\n' +
    '\n' +
    'def quant_mxfp4_block32(block32):\n' +
    '    # OCP MXFP4：32 元素共享 1 个 E8M0 (仅 2^k 幂次) 缩放因子 → 0.53125 B/elem\n' +
    '    amax = max(max(abs(v) for v in block32), 1e-12)\n' +
    '    exp = math.ceil(math.log2(amax / 6.0))\n' +
    '    scale = float(2.0 ** exp)\n' +
    '    return [quant_nearest_e2m1(v / scale) * scale for v in block32], scale\n' +
    '\n' +
    'def quant_nvfp4_block16(block16, tensor_amax):\n' +
    '    # NVIDIA NVFP4：16 元素共享 FP8(E4M3) 带尾数缩放 + 张量级 FP32 缩放 → 0.5625 B/elem\n' +
    '    tensor_scale = max(tensor_amax, 1e-12) / (448.0 * 6.0)\n' +
    '    b_amax = max(max(abs(v) for v in block16), 1e-12)\n' +
    '    raw_block_scale = (b_amax / 6.0) / tensor_scale\n' +
    '    # 近似 E4M3 3-bit 尾数舍入（相对 E8M0 消除高达 50% 动态范围浪费）\n' +
    '    be = math.floor(math.log2(max(raw_block_scale, 1e-12)))\n' +
    '    mant = round((raw_block_scale / (2.0 ** be) - 1.0) * 8.0) / 8.0\n' +
    '    eff_scale = ((1.0 + mant) * (2.0 ** be)) * tensor_scale\n' +
    '    return [quant_nearest_e2m1(v / eff_scale) * eff_scale for v in block16], eff_scale\n' +
    '\n' +
    'def compare_fp4_formats_on_outlier_vector():\n' +
    '    # 构造含单个离群值 (6.2) 的 32 维权重块，直观量化 MXFP4 与 NVFP4 的 RMSE 差距\n' +
    '    vec = [0.22 * ((i % 7) - 3) for i in range(32)]\n' +
    '    vec[0] = 6.20  # 仅比 6.0 高 3.3%，迫使 MXFP4 E8M0 缩放直接翻倍至 2.0\n' +
    '    mx_rec, _ = quant_mxfp4_block32(vec)\n' +
    '    nv_rec = quant_nvfp4_block16(vec[:16], 6.20)[0] + quant_nvfp4_block16(vec[16:], 6.20)[0]\n' +
    '    rmse_mx = math.sqrt(sum((a - b) ** 2 for a, b in zip(vec, mx_rec)) / len(vec))\n' +
    '    rmse_nv = math.sqrt(sum((a - b) ** 2 for a, b in zip(vec, nv_rec)) / len(vec))\n' +
    '    return {"mxfp4_rmse": round(rmse_mx, 4), "nvfp4_rmse": round(rmse_nv, 4)}</code></pre>',

    '<h2 id="a4-tradeoffs">六、集群推理架构选型矩阵与线上排障 Runbook</h2>',
    '<h3 id="a4-arch-matrix">1. 生产架构决策矩阵</h3>',
    '<p>没有放之四海而皆准的银弹架构——每一项集群推理优化都强依赖具体的模型架构（Dense vs MoE、GQA vs MLA）、网络底盘（100GbE vs IB NDR/XDR vs NVL72）与流量画像（短文高并发 vs 长上下文 vs 极低延迟交互）：</p>',
    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr><th scope="col">前沿机制</th><th scope="col">击破的核心瓶颈</th><th scope="col">实证收益量级</th><th scope="col">硬性硬件 / 网络前提</th><th scope="col">失效或负收益边界</th></tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>PD 分离 + 按层流水 KV</strong><br><small>DistServe / Mooncake / Dynamo+NIXL</small></td><td>P/D 阶段干扰、并行度耦合、前缀复算</td><td>Goodput <strong><code>+75%</code></strong> 至 <strong><code>7.4&times;</code></strong>；按层流水砍 <strong><code>98.4%–98.8%</code></strong> 暴露延迟</td><td><code>&ge; 400G IB/RoCEv2</code> 或 NVLink 5/6；配合 Smart Router 与 Planner</td><td>低速网卡且 <code>T_kv &gt; T_p</code> 进入网络主导区；或静态划池无 Planner 弹性</td></tr>',
    '      <tr><td><strong>DP-Attention + Wide-EP + DBO</strong><br><small>DeepEP / UCCL-EP / EPLB / TBO</small></td><td>MLA <code>8&times;</code> KV 复制、MoE 批专家并集墙、Zipf 热点</td><td>省 <code>8&times;</code> KV；EPLB <strong><code>2.54&times;</code></strong> Decode；TBO <strong><code>+25.5%–35%</code></strong></td><td>多节点 IB NDR/XDR 或 NVL72 + 低 SM 税 EP 传输栈</td><td>单机低流量集群（无法摊薄跨机 All-to-All 延迟，且 DBO 劈半反降单卡批）</td></tr>',
    '      <tr><td><strong>无损投机解码</strong><br><small>EAGLE-3 / MTP / MagicDec</small></td><td>低并发权重带宽空转；长上下文 KV 带宽墙</td><td>低并发与长文 <strong><code>1.8–2.63&times;</code></strong>（100% 分布保真）</td><td>极少量草稿权重/头；无需新增高速网络</td><td>稠密短文超过 <strong><code>B_be=162</code></strong> 转负；MoE <code>B=1</code> 用深草稿 <code>&gamma;=4</code> 反降速至 <code>0.955&times;</code></td></tr>',
    '      <tr><td><strong>W4A16 Marlin / W8A8 FP8 / NVFP4</strong></td><td>权重容量墙 + HBM 带宽墙 + Tensor Core 算力墙</td><td>权重压至 <code>1/2–1/4</code>；Marlin <code>B&le;32</code> 近 <code>4&times;</code>；NVFP4 解锁 <code>9–15 PFLOPS</code></td><td>Marlin 兼容 Ampere/Hopper；NVFP4 需 Blackwell 原生微缩放硬件</td><td>对 Norm/Router Gate/LM Head 盲目量化会引发精度崩塌；MXFP4 离群块误差陡升</td></tr>',
    '      <tr><td><strong>KV Cache FP8 / NVFP4 量化</strong></td><td>长上下文 <code>42.95 GB</code> 显存容量与读取墙</td><td>Llama-3 70B 128K 从 <code>42.95 GB</code> 压至 <code>21.47 GB</code> (FP8) / <code>12.08 GB</code> (NVFP4)</td><td>FP8 适配 Hopper+；4-bit KV 需 Key Per-Channel + Sink 保护</td><td>不保护 Attention Sink 或对 Key 按 Token 粗量化导致长链推理幻觉飙升</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',

    '<h3 id="a4-runbook">2. 生产值班排障 Runbook</h3>',
    '<div class="runbook-box">',
    '  <p class="runbook-title">ON-CALL RUNBOOK · 大规模 PD 分离 / Wide-EP / 投机解码线上故障分诊表</p>',
    '  <div class="data-table-wrap">',
    '    <table class="data-table runbook-table">',
    '      <thead>',
    '        <tr><th scope="col">线上异常症状</th><th scope="col">第一定位信号与核查命令</th><th scope="col">物理根因</th><th scope="col">应急止损与根治动作</th></tr>',
    '      </thead>',
    '      <tbody>',
    '        <tr><td><strong>PD 分离后 TTFT 突刺 200+ ms，而 P 池计算耗时正常</strong></td><td>查 NIXL 传输埋点 <code>kv_xfer_exposed_ms</code> 与 <code>ibstat</code> / <code>rdma statistic</code> 链路速率</td><td>按层流水未生效退化为阻塞迁移，或 RDMA 退化走 CPU TCP / 100GbE 触发 <code>T_kv &gt; T_p</code></td><td>核实 <code>transfer_mode=layer_wise_pipelined</code> 与 GPUDirect RDMA 启用；对 GQA 模型立开 FP8 KV 砍半传输量</td></tr>',
    '        <tr><td><strong>Wide-EP Decode 池 P99 ITL 突然翻倍，各卡 GPU 利用率冷热悬殊</strong></td><td>抓 SGLang/vLLM <code>expert_token_count_max / avg</code> 倾斜比与 <code>eplb_rebalance_ts</code></td><td>线上突发垂直热点流量（如代码/数学集中）或共激活专家同卡共振触发倾斜</td><td>确认 <strong>Async EPLB</strong>（<code>use_async: true</code>）与 <strong>Cov-EPLB</strong> 协方差分散生效；扩增冗余槽位（如 32&rarr;64）做零停顿热迁移</td></tr>',
    '        <tr><td><strong>开启 EAGLE-3 / DFlash2 后晚高峰总吞吐反降 20%–35%，ITL 拉长</strong></td><td>监控实时并发批 <code>running_batch_size</code>、<code>avg_accept_len</code> 与上下文长度分布</td><td>短上下文高并发跨过盈亏拐点 <code>B_be</code>（如 <code>162</code>）进入算力区，或接受率 <code>&alpha; &lt; 0.55</code></td><td>立即启用批自适应门控（如 vLLM <code>num_speculative_tokens_per_batch_size</code> <code>15&rarr;7&rarr;3</code> 或 DSpark 变长验证），高并发短文自动回落</td></tr>',
    '        <tr><td><strong>长上下文（&gt;32K）切换 4-bit KV / FP4 后逻辑复读或代码报错率飙升</strong></td><td>按任务分桶对比 <code>ppl_drift</code>、关闭 4-bit KV 仅开 FP8 KV 做 A/B 回归</td><td>Key 误用 Per-Token 量化破坏 RoPE 离群通道，或未保护前 4–8 个 Attention Sink Token；或误用 MXFP4 替代 NVFP4</td><td>回切 FP8 KV 止损；4-bit KV 必须启用 Key Per-Channel + Value Per-Token + Sink FP16 保护；Blackwell 权重锁死 NVFP4（AMD 走 MXFP4）</td></tr>',
    '        <tr><td><strong>安全红线 · NVIDIA Dynamo Linux <code>0–1.5.9</code> 暴露公网/跨租户接口</strong></td><td>核查部署版本 <code>dynamo --version</code> 与控制面网络监听端口暴露范围</td><td><strong><code>CVE-2026-67467</code>（CVSS 9.8 Critical，2026-12-22 披露）</strong>：未认证网络反序列化漏洞（CWE-502），可致远程代码执行</td><td>立即封锁外部未认证访问，并强制将 Dynamo 集群全量升级至 <strong><code>&ge;1.6.0</code>（推荐 <code>v1.8.0</code>）</strong>，同步升级 <code>NIXL v1.6.0</code></td></tr>',
    '      </tbody>',
    '    </table>',
    '  </div>',
    '</div>',

    '<details class="optional-deep deep-runbook">',
    '  <summary>实战排障：当 P 池持续满载而 D 池利用率跌破 30%，如何用 Dynamo Planner 与 Early Rejection 联合稳态化？</summary>',
    '  <div class="optional-deep-body">',
    '    <p>这类“P 饱 D 饥”现象常见于业务从短问长答（如创意写作，输出/输入比 <code>4:1</code>）突然切到长文摘要或 RAG 多文档分析（输入/输出比 <code>20:1</code>）。第一步立查 <strong>Smart Router 前缀命中率</strong>：若命中率跌穿 20%，往往是因为上游负载均衡器按随机轮询打散了同一会话前缀，修复为会话/前缀哈希亲和路由并接入 LMCache/Mooncake DRAM 池后，P 池计算负载往往瞬间砍半。第二步检查 <strong>Early Rejection 门限</strong>，防止已注定超时的长 Prompt 挤爆 P 池队列形成重试风暴。第三步由 <strong>Dynamo Planner</strong> 按公式 <code>N_p / N_d &approx; [T_p / B_p] / [L_o &middot; T_d / B_d]</code> 触发热角色转换，将闲置 D 节点排空活跃请求后热加载为 P 节点（模型权重已在 HBM 中无需重新从磁盘拉取，切换仅需数秒）。</p>',
    '  </div>',
    '</details>',

    '<h2 id="a4-pitfalls">七、谬误与陷阱（Fallacies &amp; Pitfalls）</h2>',
    '<div class="pitfall-box">',
    '  <p class="callout-title">集群规模推理落地五大定量陷阱</p>',
    '  <ul>',
    '    <li><strong>谬误 1：“PD 分离一定会增加至少几十毫秒的完整 KV 网络搬运延迟，导致 TTFT 必然变差。”</strong> 证伪：这只对阻塞式迁移成立。采用 <strong>NIXL 按层流水迁移</strong>后，前 <code>L&minus;1</code> 层 RDMA 与计算并行重叠，Llama-3 70B 8K 上下文暴露延迟从 <code>63.16 ms</code> 骤降至 <strong><code>0.790 ms</code></strong>（<code>&minus;98.8%</code>），DeepSeek-V3 8K 更低至 <strong><code>0.126 ms</code></strong>；真正会拖垮 TTFT 的是落入 <code>T_kv &gt; T_p</code> 的低速网络区或未启用前缀卸载缓存。</li>',
    '    <li><strong>谬误 2：“高并发大 Batch 场景下，投机解码永远是负收益，必须一刀切关闭。”</strong> 证伪：该结论只适用于<strong>短上下文稠密模型</strong>（如 <code>Calc 7A</code> 中 <code>S=512</code> 在 <code>B_be=162</code> 处转负，<code>B=256</code> 跌至 <code>0.701&times;</code>）。一旦进入 <strong>MagicDec 长上下文区</strong>（<code>Calc 7B</code>，<code>S=32,768</code>），海量 KV 读取把 <code>B=256</code> 牢牢压在算术强度 <code>201.1 &lt; 590.7</code> 的带宽受限区，投机解码全程保持 <strong><code>2.630&times;</code></strong> 惊人提速！</li>',
    '    <li><strong>谬误 3：“单用户 <code>B=1</code> 跑 DeepSeek-V3 MoE 时，上深度草稿 <code>&gamma;=4</code> 的 EAGLE-3 一定比 <code>&gamma;=1</code> 的 MTP 更快。”</strong> 证伪：按批内专家并集公式，<code>B=1</code> 验证 <code>V=5</code> 个位置会把活跃专家从 <code>8</code> 个暴增至 <strong><code>37.58</code> 个</strong>，权重读取骤增 <strong><code>3.04&times;</code></strong>（总 HBM 流量增 <code>3.03&times;</code>），反把 <code>E[&tau;]=3.05</code> 的红利吞噬殆尽，端到端加速比跌至 <strong><code>0.955&times;</code>（比不开还慢！）</strong>；唯有并发拉升至 <code>B=64–256</code> 专家并集趋饱和后，MoE EAGLE-3 才跃升至 <strong><code>2.340&times;–2.629&times;</code></strong>。</li>',
    '    <li><strong>谬误 4：“OCP MXFP4 和 NVIDIA NVFP4 都是 E2M1 4-bit 浮点，只差 0.25 bit，精度应该差不多。”</strong> 证伪：MXFP4 的 32 元素大微块叠加仅支持 2 的整数次幂的 <code>E8M0</code> 缩放，单颗离群值就会让整块浪费高达 50% 动态范围；NVFP4 将微块砍半至 16 元素并引入带尾数的 <strong>FP8 (E4M3) 块缩放 + FP32 张量缩放</strong>（<code>0.5625 B/elem</code>），在数学、代码与长链推理上的精度稳定性远非 MXFP4 可比。</li>',
    '    <li><strong>谬误 5：“DeepSeek-V3 只有 37B 激活参数，所以单机 8 卡跑高并发 Decode 带宽压力只有 70B 稠密模型的一半。”</strong> 证伪：<code>B=64</code> 时批内命中的唯一专家已达 <strong><code>222.4 / 256</code>（<code>86.9%</code>，<code>585.21B</code> 权重）</strong>！如果不靠 <strong>DP-Attention + Wide-EP + EPLB + DBO</strong> 把专家摊到几十张卡上，单机每步权重搬运反而是 70B 稠密模型的 8 倍以上，同时 TP8 还会把 MLA KV 白白复制 <code>8&times;</code>。</li>',
    '  </ul>',
    '</div>',

    '<h2 id="a4-wrapup">八、本章速查、小结、思考题与参考文献</h2>',
    '<div class="cheatsheet-box">',
    '  <h3 id="a4-cheatsheet">1. 集群规模推理核心公式与参数速查表</h3>',
    '  <div class="data-table-wrap">',
    '    <table class="cheatsheet-table">',
    '      <thead>',
    '        <tr><th scope="col">核心模块</th><th scope="col">决定性公式 / 比特布局</th><th scope="col" class="num">黄金数量级锚点</th><th scope="col">生产启用条件</th></tr>',
    '      </thead>',
    '      <tbody>',
    '        <tr><td><strong>按层流水 PD 分离</strong></td><td><code>T_kv,exp = max(T_kv/L, T_kv &minus; T_p(L&minus;1)/L)</code></td><td class="num">Llama-70B 8K: 0.79 ms<br>DS-V3 8K: 0.126 ms</td><td><code>T_kv &le; T_p</code> 且配 Smart Router + Planner + Early Rejection</td></tr>',
    '        <tr><td><strong>MoE 专家并集</strong></td><td><code>E[1 &minus; (1 &minus; k/E)^B]</code></td><td class="num">B=5: 37.58 (3.04&times;)<br>B=64: 222.4 (86.9%)</td><td>中大规模 MoE 必选 DP-Attn + Wide-EP + DeepEP/UCCL-EP + EPLB + DBO</td></tr>',
    '        <tr><td><strong>投机解码三物理区</strong></td><td><code>E[&tau;] = (1 &minus; &alpha;^(&gamma;+1))/(1 &minus; &alpha;)</code> · DFlash2 / <strong>DStream</strong></td><td class="num">7A B_be=162 · 7B 2.63&times;<br>DStream: 5.56&times; 贪心 / 4.14&times; 随机</td><td>按 <code>(B, S, &alpha;, MoE)</code> 动态调节 <code>&gamma;</code>；DStream 1 验叠 2 拟</td></tr>',
    '        <tr><td><strong>量化与激活稀疏</strong></td><td>Marlin <code>0.5156 B</code> · MXFP4 <code>0.53125 B</code> · NVFP4 <code>0.5625 B</code> · ReLU&sup2; 稀疏</td><td class="num">70B 128K KV: 12.08 GB<br>Ergo E4M3 18.7 vs MXFP4 25.0 &mu;s</td><td>Blackwell 全速用 NVFP4；ReLU&sup2; 高稀疏警惕 MXFP4 缩放块碎片</td></tr>',
    '      </tbody>',
    '    </table>',
    '  </div>',
    '</div>',

    '<div class="chapter-summary">',
    '  <h3 id="a4-summary">2. 本章小结</h3>',
    '  <ul>',
    '    <li>PD 分离通过按层流水 KV 迁移（<code>T_kv,exp = max(T_kv/L, T_kv &minus; T_p(L&minus;1)/L)</code>）与多级 DRAM/RDMA 前缀池化，将 Prefill 算力密集型与 Decode 带宽密集型解耦并消除相互干扰，Mooncake Early Rejection 与 Dynamo Planner 守住了集群级 Goodput。</li>',
    '    <li>MoE 批内唯一专家并集定律揭示了单机高并发 <code>86.9%</code> 专家激活的访存死局，直接催生出 <strong>DP-Attention + Wide-EP + DeepEP/UCCL-EP + EPLB + DBO/TBO</strong> 工业四支柱；而在 ReLU&sup2; 路由激活存在 <code>84–97%</code> 精确零值的超大规模 MoE（如 Amazon Ergo）上，专用稀疏核还需警惕 8-bit E4M3 反超 4-bit MXFP4 的微块缩放碎片效应。</li>',
    '    <li>无损投机解码并非单调收益，而是由稠密短上下文盈亏点（<code>B_be = 162</code>）、MagicDec 长上下文抗退化区与 MoE 非单调倒 U 曲线三大屋顶线物理区共同支配，前沿草稿器则从 EAGLE-3/4、DSpark、DFlash2 演进至流式特征 1 验叠 2 拟的 <strong>DStream（最高 <code>5.56&times;</code>）</strong>；全谱量化从 FP8、Marlin W4A16 延伸至 Blackwell 16 元素两级缩放 NVFP4 与 RoPE/Sink 感知 KV 量化。</li>',
    '    <li>上述 PD 迁移、Wide-EP All-to-All 与多级前缀重载都把性能命门押在了底层网络与集合通信栈上——下一站进入 <a class="cross-link" href="#a5">A5 互联拓扑、集合通信与高速传输协议栈</a>，直击 NVLink 6、IB XDR、RoCEv2/UEC 1.1、NCCL 内核与 DeepEP/UCCL-EP 物理机制。</li>',
    '  </ul>',
    '</div>',

    '<h3 id="a4-questions">3. 思考题</h3>',
    '<div class="thought-questions">',
    '  <ol>',
    '    <li><span class="badge-diff">★☆☆</span> 某推理团队使用 2&times;H100 部署 Llama-3 70B BF16（<code>L=80</code>），<code>L_p=8,192</code> 的 Prefill 耗时 <code>T_p=1,047.59 ms</code>、KV 总量 <code>2.684 GB</code>。后来团队将 P 池扩成 16 卡把 <code>T_p</code> 压到了 <code>100.0 ms</code>，却仍沿用 <code>10.0 GB/s</code> 有效带宽的 100GbE 链路传输 KV。请用按层流水公式对比扩池前后的 <code>T_kv,exp</code>，说明为何 P 池提速 10 倍后 TTFT 反而可能恶化。',
    '      <details><summary>展开参考思路</summary><p>扩池前：<code>T_kv = 2.684 / 10.0 = 268.44 ms &lt; T_p = 1,047.59 ms</code>，处于计算掩盖区，按层流水暴露延迟仅为 <code>T_kv / 80 = 3.355 ms</code>，几乎无感。扩池后 <code>T_p</code> 降至 <code>100.0 ms</code>，瞬间跨越相变点进入 <strong><code>T_kv &gt; T_p</code> 网络主导区</strong>：代入 <code>T_kv,exp = max(268.44/80, 268.44 &minus; 100.0 &times; 79/80) = max(3.355, 169.69) = 169.69 ms</code>！虽然整体 TTFT（<code>100 + 169.69 = 269.69 ms</code>）仍低于原本的 <code>1,051 ms</code>，但 <strong>63% 的 TTFT 都白白堵死在 100GbE 网卡发送队列里</strong>，P 池昂贵的新增算力被完全浪费；唯有升级至 IB NDR（<code>42.5 GB/s &rarr; T_kv = 63.16 ms &lt; 100 ms &rarr; T_kv,exp = 0.79 ms</code>）或开启 FP8 KV，才能重新落回算力掩盖区。</p></details>',
    '    </li>',
    '    <li><span class="badge-diff">★★☆</span> 在 8&times;H200 上运行 DeepSeek-V3 FP8（<code>E=256, k=8</code>，<code>S=4,096</code>），为什么对单个用户（<code>B=1</code>）开启 EAGLE-3（<code>&gamma;=4, &alpha;=0.75, c=0.04</code>）实测加速比只有 <strong><code>0.955&times;</code></strong>（反慢于基线），而同样一套模型和参数在并发升至 <code>B=256</code> 时却飙升到 <strong><code>2.629&times;</code></strong>？在生产引擎里应如何优雅化解这个反直觉现象？',
    '      <details><summary>展开参考思路</summary><p>在 <code>B=1</code> 时，基线单步仅唤醒 <code>8</code> 个路由专家，读入 FP8 权重 <code>37.00 GB</code>（含 4K MLA KV 约 <code>0.164 GB</code>，总读 <code>37.16 GB</code>）。开启 <code>&gamma;=4</code> 后并行验证 <code>V=5</code> 个 Token，由专家并集公式 <code>256&times;[1&minus;(1&minus;8/256)^5] = 37.58</code>，等效读取权重暴涨至 <strong><code>112.61 GB</code>（<code>3.04&times;</code> 权重读，总 HBM 流量 <code>112.77 / 37.16 = 3.03&times;</code>）</strong>！验证单步时间直接膨胀 <code>3.03&times;</code>，叠加上 4 步草稿耗时 <code>0.16 T_base</code> 后总耗时达 <code>3.19 T_base</code>，而期望产出仅 <code>E[&tau;] = 3.0508</code>，净加速比 <code>3.0508 / 3.194 = 0.955&times;</code>。但到了 <code>B=256</code> 时，基线本身已经激活 <code>255.9 / 256</code>（<code>100%</code>）全部专家（<code>670.8 GB</code>），验证 <code>256&times;5</code> 个 Token 的专家读取量增幅为 <strong><code>1.00&times;</code>（零额外权重读取！）</strong>，且仍在带宽受限区，于是几乎完整兑现 <code>3.0508 / 1.16 = 2.629&times;</code> 理论峰速！工程解法：对 MoE 在极低并发（<code>B &lt; 8</code>）自动退回 <code>&gamma;=1</code> 轻量 MTP（<code>1.184&times;</code> 正收益），中大并发再平滑切入深树 EAGLE-3。</p></details>',
    '    </li>',
    '    <li><span class="badge-diff">★★★</span> 对比 72 卡 GB200 NVL72 超节点机柜与跨 9 台 8&times;H100 节点（IB NDR 400G）部署千亿 MoE 推理服务，PD 分离的 KV 迁移、Wide-EP 的 All-to-All 以及 <strong>EPLB</strong> 各自会发生什么变化？此时为什么依然不能删掉 EPLB？',
    '      <details><summary>展开参考思路</summary><p>在 GB200 NVL72 内，全部 72 张卡共享 <code>900 GB/s</code> 单向（<code>1,800 GB/s</code> 双向）NVLink 5 NVSwitch 一致域，点对点带宽是单卡 IB NDR（<code>50 GB/s</code>）的 <strong><code>18&times;</code></strong>，延迟也从微秒级 RDMA 降至亚微秒级片上存储语义。因此机柜内 PD 分离的 <code>T_kv</code> 几乎可忽略，甚至能把整柜 HBM3e 当作逻辑统一池动态漂移 P/D 边界；Wide-EP 的 All-to-All 通信瓶颈也被大幅推后。但 <strong>EPLB 依然不可或缺</strong>：即使网络传输耗时降为 <code>0</code>，当 Zipf 热点导致某张 GPU 上热门专家分到冷门卡 8 倍的 Token 时，该卡本地 Grouped GEMM 计算耗时直接拉长 8 倍，同步屏障迫使另外 71 张卡全部空等（Straggler 木桶效应），仍必须依靠 EPLB 动态复制热点专家槽位来抹平计算倾斜。</p></details>',
    '    </li>',
    '  </ol>',
    '</div>',

    '<h3 id="a4-refs">4. 参考文献</h3>',
    '<ol class="ref-list">',
    '  <li><span class="ref-venue">OSDI 2024</span> <strong>DistServe</strong>: Yinmin Zhong et al. <em>DistServe: Disaggregating Prefill and Decoding for Goodput-optimized Large Language Model Serving</em>. <a href="https://arxiv.org/abs/2401.09670" target="_blank" rel="noopener noreferrer">arXiv:2401.09670</a></li>',
    '  <li><span class="ref-venue">FAST 2025 Best Paper</span> <strong>Mooncake</strong>: Ruoyu Qin et al. <em>Mooncake: A KVCache-centric Disaggregated Architecture for LLM Serving</em>. <a href="https://arxiv.org/abs/2407.00079" target="_blank" rel="noopener noreferrer">arXiv:2407.00079</a> · <a href="https://github.com/kvcache-ai/Mooncake/releases" target="_blank" rel="noopener noreferrer">Mooncake Releases</a></li>',
    '  <li><span class="ref-venue">NVIDIA Dec 2026</span> <strong>NVIDIA Dynamo v1.8.0 &amp; NIXL v1.6.0</strong>: <a href="https://github.com/ai-dynamo/dynamo/releases/tag/v1.8.0" target="_blank" rel="noopener noreferrer">Dynamo v1.8.0 (Sidecar GA)</a> · <a href="https://developer.nvidia.com/blog/run-any-inference-engine-in-its-own-container-with-a-more-modular-dynamo/" target="_blank" rel="noopener noreferrer">Dec 18 Modular Dynamo Blog</a> · <a href="https://github.com/ai-dynamo/nixl/releases/tag/v1.6.0" target="_blank" rel="noopener noreferrer">NIXL v1.6.0</a> · <a href="https://www.ionix.io/threat-center/cve-2026-67467/" target="_blank" rel="noopener noreferrer">CVE-2026-67467 (CVSS 9.8, patched &ge;1.6.0)</a></li>',
    '  <li><span class="ref-venue">LMCache 2025</span> <strong>LMCache + NVIDIA Dynamo</strong>: <a href="https://blog.lmcache.ai/en/2025/09/07/nvidia-dynamo-lmcache-accelerating-the-future-of-llm-inference/" target="_blank" rel="noopener noreferrer">NVIDIA Dynamo &amp; LMCache: Accelerating the Future of LLM Inference</a></li>',
    '  <li><span class="ref-venue">LMSYS / NeurIPS</span> <strong>SGLang Large-Scale EP (EPLB &amp; TBO) &amp; H200 1P1D Part II</strong>: <a href="https://www.lmsys.org/blog/2025-05-05-large-scale-ep/" target="_blank" rel="noopener noreferrer">Large-Scale EP</a> · <a href="https://www.lmsys.org/blog/2026-12-23-deepseek-v41-flash-h200-1p1d" target="_blank" rel="noopener noreferrer">DeepSeek-V4.1-Flash H200 1P1D Part II (Dec 23, 2026)</a> · <a href="https://arxiv.org/abs/2312.07104" target="_blank" rel="noopener noreferrer">SGLang (arXiv:2312.07104)</a></li>',
    '  <li><span class="ref-venue">vLLM Dec 2026</span> <strong>Wide-EP, DWDP, DPLB, Cov-EPLB, Async EPLB &amp; Ergo ReLU&sup2; Sparsity</strong>: <em>Kimi K3.1 Pro on Vera Rubin</em> (<a href="https://vllm.ai/blog/2026-12-10-kimi-k31-pro-vera-rubin" target="_blank" rel="noopener noreferrer">Dec 10</a>) · <em>Cov-EPLB</em> (<a href="https://vllm.ai/blog/2026-12-12-cov-eplb-expert-load-balancing" target="_blank" rel="noopener noreferrer">Dec 12</a>) · <em>Atlas 950 SuperPoD DEP64</em> (<a href="https://vllm.ai/blog/2026-12-14-atlas-950-superpod-deepseek-v41-flash" target="_blank" rel="noopener noreferrer">Dec 14</a>) · <em>vLLM Ascend Async EPLB</em> (<a href="https://vllm.ai/blog/2026-12-18-vllm-ascend-eplb" target="_blank" rel="noopener noreferrer">Dec 18</a>) · <em>Amazon Ergo ReLU&sup2; Activation Sparsity (E4M3 vs MXFP4)</em> (<a href="https://vllm.ai/blog/2026-12-22-ergo-activation-sparsity" target="_blank" rel="noopener noreferrer">Dec 22</a>).</li>',
    '  <li><span class="ref-venue">DeepSeek 2024–2026</span> <strong>DeepSeek-V3 &amp; Serving Stack</strong>: <a href="https://arxiv.org/abs/2412.19437" target="_blank" rel="noopener noreferrer">arXiv:2412.19437</a> · <a href="https://github.com/deepseek-ai/DeepEP" target="_blank" rel="noopener noreferrer">DeepEP</a> · <a href="https://github.com/deepseek-ai/EPLB" target="_blank" rel="noopener noreferrer">EPLB</a> · <a href="https://github.com/deepseek-ai/DeepInfer" target="_blank" rel="noopener noreferrer">DeepInfer</a> · <a href="https://github.com/deepseek-ai/FlashMLA" target="_blank" rel="noopener noreferrer">FlashMLA</a></li>',
    '  <li><span class="ref-venue">2025–Dec 2026</span> <strong>EAGLE-3/4, DFlash / DFlash2 &amp; DStream</strong>: Yuhui Li et al. <em>EAGLE-3</em> (<a href="https://arxiv.org/abs/2503.01840" target="_blank" rel="noopener noreferrer">arXiv:2503.01840</a>) · <em>EAGLE-4</em> (<a href="https://github.com/eagle-hq/eagle-4" target="_blank" rel="noopener noreferrer">github.com/eagle-hq/eagle-4</a>) · Jian Chen et al. <em>DFlash</em> (ICML 2026, <a href="https://arxiv.org/abs/2602.06036" target="_blank" rel="noopener noreferrer">arXiv:2602.06036</a>) · <em>DFlash 2</em> (<a href="https://inco.ai/blog/dflash2/" target="_blank" rel="noopener noreferrer">Inco AI Aug 2026</a>) · <strong>DStream</strong> <em>Streaming-Feature Parallel Speculative Decoding (up to 5.56&times; greedy / 4.14&times; stochastic)</em> (Dec 29, 2026, <a href="https://arxiv.org/html/2612.46599" target="_blank" rel="noopener noreferrer">arXiv:2612.46599</a>) · <em>Muse Glimmer 1.5 Batch-Adaptive DFlash2</em> (<a href="https://vllm.ai/blog/2026-12-21-muse-glimmer-1-5" target="_blank" rel="noopener noreferrer">vLLM Dec 21</a>) · <em>GLM-5.4 Disaggregated DFlash2</em> (<a href="https://vllm.ai/blog/2026-12-23-glm54-day0" target="_blank" rel="noopener noreferrer">vLLM Dec 23</a>).</li>',
    '  <li><span class="ref-venue">ICLR 2025</span> <strong>MagicDec &amp; Batch Speculative Decoding</strong>: Jian Chen et al. <em>MagicDec</em> (<a href="https://arxiv.org/abs/2408.11049" target="_blank" rel="noopener noreferrer">arXiv:2408.11049</a> · <a href="https://infini-ai-lab.github.io/MagicDec/" target="_blank" rel="noopener noreferrer">Project Page</a>); <em>Batch Speculative Decoding Done Right</em> (<a href="https://arxiv.org/abs/2510.22876" target="_blank" rel="noopener noreferrer">arXiv:2510.22876</a>).</li>',
    '  <li><span class="ref-venue">Quantization</span> <strong>Marlin W4A16 &amp; NVIDIA NVFP4</strong>: Elias Frantar et al. <a href="https://github.com/IST-DASLab/marlin" target="_blank" rel="noopener noreferrer">github.com/IST-DASLab/marlin</a>; NVIDIA <a href="https://developer.nvidia.com/blog/introducing-nvfp4-for-efficient-and-accurate-low-precision-inference/" target="_blank" rel="noopener noreferrer">Introducing NVFP4 for Efficient and Accurate Low-Precision Inference</a>; 另参 SmoothQuant (ICML 2023)、GPTQ (ICLR 2023)、AWQ (MLSys 2024) 与 OCP MXFP4 规范。</li>',
    '  <li><span class="ref-venue">OSDI 2026 / UC Berkeley</span> <strong>UCCL-EP &amp; UCCL-Tran</strong>: <a href="https://arxiv.org/abs/2512.19849" target="_blank" rel="noopener noreferrer">UCCL-EP (arXiv:2512.19849)</a> · <a href="https://uccl-project.github.io/posts/uccl-ep/" target="_blank" rel="noopener noreferrer">UCCL-EP 博文</a> · Yang Zhou et al. <em>UCCL-Tran</em> (<a href="https://arxiv.org/abs/2504.17307" target="_blank" rel="noopener noreferrer">arXiv:2504.17307</a>)</li>',
    '  <li><span class="ref-venue">Book 2026</span> <strong>李博杰</strong>. 《深入理解 AI Infra：量化分析与系统设计》（含 2026-11 DeepSeek-V4.1 / DeepInfer 变长验证 <code>(1+E(k))/t(k)</code> 与 SWA 有界重放定量分析）. <a href="https://github.com/bojieli/ai-infra-book" target="_blank" rel="noopener noreferrer">github.com/bojieli/ai-infra-book</a> · <a href="https://bojieli.github.io/ai-infra-book/" target="_blank" rel="noopener noreferrer">在线阅读</a></li>',
    '</ol>'
  ].join('\n');

  /* ------------------------------------------------------------------------
     Chapter A5: 互联拓扑、集合通信与高速传输协议栈
     ------------------------------------------------------------------------ */
  var a5Html = [
    '<div class="reading-guide">',
    '  <p class="reading-guide-title">阅读指引 · 本章定位与前置知识</p>',
    '  <ul>',
    '    <li><strong>适用角色</strong>：AI Infra / 集群网络工程师、分布式预训练与超大规模推理系统架构师（核心必读）。</li>',
    '    <li><strong>前置知识</strong>：熟悉 <a class="cross-link" href="#a1">A1</a> GPU 屋顶线与基础带宽层级，理解 <a class="cross-link" href="#a4">A4</a> Wide-EP All-to-All / PD 分离通信压力与 <a class="cross-link" href="#b2">B2</a> 5D 分布式并行切分动机。</li>',
    '    <li><strong>本章主线</strong>：自底向上打穿现代万卡 AI 集群的两层物理互联与四套传输引擎——从机内 Scale-Up（NVLink 4/5/6、72 卡 NVSwitch 一致域与 Vera Rubin 硬件 Counted Writes）到跨机 Scale-Out（InfiniBand NDR/XDR + SHARPv4、Rail-Optimized RoCEv2 DCQCN/PFC/ECMP、Spectrum-X800 与 UEC 1.0/1.1 Packet Spraying）；随后解剖 NCCL 算法/协议状态机、SM 占用税与 Hockney <code>&alpha;-&beta;</code> 交叉点 <code>M*</code>；最后深潜至 DeepEP IBGDA 与 UCCL-Tran/UCCL-EP 无锁传输栈。</li>',
    '  </ul>',
    '</div>',

    '<div class="problem-opener">',
    '  <p class="problem-opener-label">OPENING ENGINEERING PUZZLE · 同一套 64 卡 IB 网络，为何换个算法能差出 6.25&times; 延迟？</p>',
    '  <p>在一座 64 卡 InfiniBand NDR 400G（单卡单向 <code>50 GB/s</code>）集群上执行一次 <code>1 MB</code> 小梯度 AllReduce：如果强行锁死经典的 <strong>Ring</strong> 算法，单次同步耗时高达 <strong><code>669.4 &mu;s</code></strong>，有效总线带宽跌成惨不忍睹的 <code>2.9 GB/s</code>；改用 <strong>Double Binary Tree（双二叉树）</strong> 耗时瞬间骤降至 <strong><code>107.1 &mu;s</code>（快 <code>6.25&times;</code>）</strong>；开启交换机在网归约 <strong>SHARPv4</strong> 更能压进 <strong><code>26.2 &mu;s</code></strong>！可奇怪的是，当你把消息放大到 <code>256 MB</code> 时，Ring（<strong><code>10,710.0 &mu;s</code></strong>，<code>47.1 GB/s</code>）竟反过来碾压 Tree（<code>12,107.1 &mu;s</code>）！更令新手困惑的是：在 <code>nsys</code> 里明明看到计算与 NCCL 通信已经“100% 重叠、暴露通信为 <code>0 &mu;s</code>”，为什么整步计算时间却平白慢了 <strong><code>+17.6%</code></strong>？本章用物理拓扑、协议状态机与精确数学模型一次讲透所有通信反直觉现象。</p>',
    '</div>',

    '<h2 id="a5-scale-up-out">一、Scale-Up 与 Scale-Out 互联谱系：NVLink 6、IB XDR、RoCEv2 与 UEC 1.1</h2>',
    '<p>现代大模型集群的网络并非扁平均质，而是一座存在 <strong>10–30 倍带宽断层</strong>的<strong>双层互联金字塔</strong>：底层是机箱/超节点机柜内部由高速铜缆或背板直连构成的 <strong>Scale-Up 一致域</strong>，提供 <code>450–1,500 GB/s</code> 单向点对点带宽与微秒级硬件加载/存储（Load/Store）语义；上层是跨机柜连接数千至十万卡的 <strong>Scale-Out 数据中心网络</strong>，单卡单向注入带宽仅 <code>50–100 GB/s</code>，且必须穿越多级光电转换、网卡 DMA 与交换机队列调度。并行切分的第一铁律由此锁定：<strong>通信最频繁、粒度最细的张量并行（TP+SP）、Ulysses 上下文并行与高频局部专家并行必须严丝合缝地封进 Scale-Up 域内，仅把跨层粗粒度的 PP、DP/ZeRO 与广域 Wide-EP 放上 Scale-Out 网络。</strong></p>',

    '<h3 id="a5-scale-up">1. Scale-Up 超节点跃迁：从 8 卡 HGX 到 72 卡 NVL72 与 NVLink 6 硬件 Counted Writes</h3>',
    '<p>决定现代大模型能把多大参数量的 TP/EP 留在超节点内的核心杠杆，是 NVLink 代际带宽与 NVSwitch 互连域尺寸（Coherent Domain Size）的同步扩张：</p>',
    '<ul>',
    '  <li><strong>NVLink 4 + NVSwitch（Hopper HGX H100 / H200，8 卡域）</strong>：每张 GPU 提供 <code>900 GB/s</code> 双向（<code>450 GB/s</code> 单向）互联带宽，经 4 颗第三代 NVSwitch 构成 8 卡全互联无阻塞域（单跳延迟 <code>&alpha; &approx; 1.5 &mu;s</code>），并首次引入 <strong>NVLink SHARP（NVLS）</strong>——在 NVSwitch 交换芯片内部的硬件 ALU 直接执行多播（Multicast）与在网归约（In-Network Reduction），使 8 卡 AllReduce 的有效总线流量减半。受限于 8 卡机箱物理边界，传统 Hopper 集群的 TP 上限通常被死死卡在 <code>TP8</code>。</li>',
    '  <li><strong>NVLink 5 + NVSwitch（Blackwell B200 / GB200 / GB300 NVL72，72 卡域）</strong>：单卡带宽翻倍至 <strong><code>1,800 GB/s</code> 双向（<code>900 GB/s</code> 单向）</strong>，单跳延迟压至 <code>&alpha; &approx; 1.2 &mu;s</code>。更具革命性的是通过全铜缆液冷背板将 <strong>72 颗 GPU</strong> 焊接进同一个无阻塞 NVSwitch 一致域（整柜聚合 NVLink 带宽 <strong><code>130 TB/s</code></strong>），相当于把 9 台传统服务器融合成一颗超大逻辑 GPU：在 <code>GB200/GB300 NVL72</code> 内可直接运行高达 <code>EP72</code> 的纯 Scale-Up MoE 推理，彻底消灭跨机 RDMA 墙。</li>',
    '  <li><strong>NVLink 6 + NVSwitch（Vera Rubin NVL72，2026 年 10 月正式修订量产规格）</strong>：面向 Agentic AI 与百万上下文时代，NVIDIA 在 2026 年 10 月正式修订并定型的 Vera Rubin NVL72 量产规格将单卡 NVLink 6 带宽推升至 <strong><code>3,000 GB/s</code> 双向（<code>1,500 GB/s</code> 单向）</strong>，72 卡整柜聚合 NVLink 带宽达 <strong><code>216 TB/s</code></strong>（较早期路线图 <code>3.6 TB/s</code> / <code>260 TB/s</code> 预览目标做了工程量产校准，单跳延迟低至 <code>&alpha; &approx; 1.0 &mu;s</code>），同时整柜配备 ConnectX-9 提供 <code>32.4 TB/s</code> Scale-Out 出柜带宽。除带宽跃升外，NVLink 6 新增一项针对 MoE 与异步通信的关键硬件原语——<strong>硬件计数写（Hardware Counted Writes）</strong>：当 GPU 线程执行设备端发起（Device-Initiated）的细粒度 NVLink 写入时，交换芯片与接收端硬件自动维护到达字节/包计数并在凑齐阈值时原位触发完成标志，无需发射额外的显式栅栏或逐消息原子轮询，把细粒度 All-to-All 与异步流水同步开销再砍一截。</li>',
    '</ul>',
    '<p>为什么现代超节点都不约而同地停在 <strong>72 卡（NVL72）</strong>而非一口气做到 512 卡纯 NVLink？这背后是高速电信号与数据中心机柜热物理的双重刚性边界：单通道 224G PAM4 SerDes 铜缆（Twinax）在免中继（Passive Copper）下的极限传输距离仅约 <code>2 米</code>，恰好覆盖一座标准 42U 液冷机柜的高度（18 块 4-GPU 计算托盘 + 9 块 NVSwitch 交换托盘，背面由数千根精密铜缆卡匣实现 72 卡全无阻塞互连，单柜热功耗密度达 <code>120–130 kW</code>）；一旦越出单机柜边界，就必须经过昂贵且高功耗的光电转换（光模块），端口成本、延迟与失效率陡增。而在软件编程模型层，NVLink SHARP（<strong>NVLS</strong>）通过 CUDA 虚拟内存多播对象（<code>cuMemCreate</code> 多播句柄）配合底层 PTX 指令 <code>multimem.ld_reduce</code> 与 <code>multimem.st</code>，让 GPU 只需执行一次单条加载/存储指令即可同时触发 NVSwitch 交换芯片内的硬件规约与全员多播广播，彻底省去软件循环中对本地 HBM 的反复中间读写。</p>',

    '<div class="formula-card">',
    '  <div class="formula-header"><span>Scale-Up vs Scale-Out 带宽悬崖对张量并行（TP）的物理封锁检验</span><span class="formula-tag">BANDWIDTH CLIFF · A5</span></div>',
    '  <div class="formula-expr">' +
    '① 单层 TP AllReduce 通信量（每次 2 次：Attn 后 + FFN 后）：V_TP = 4 · ((TP - 1)/TP) · (B · S · H · b_act)\n' +
    '② 单层前向矩阵计算量（近似）：F_layer ≈ 24 · B · S · H^2 / TP\n' +
    '③ 计算通信比（精确约去 1/TP）：R_cc = T_comp / T_comm ≈ [6 · H · B_eff] / [(TP - 1) · b_act · Π_eff]\n' +
    '↳ 大 TP 近似（(TP - 1)/TP ≈ 1）：R_cc ≈ [6 · H · B_eff] / [TP · b_act · Π_eff]（完全重叠需 &gt;1，无重叠 &lt;10% 需 &gt;10）' +
    '</div>',
    '  <dl class="formula-legend">',
    '    <div><dt>H / b_act</dt><dd>隐藏层维度（如 70B 模型 H = 8,192）与激活字节数（BF16 为 2 B，FP8 为 1 B）</dd></div>',
    '    <div><dt>B_eff / Π_eff</dt><dd>单卡有效单向通信带宽与有效 Tensor Core 算力（H100 BF16 有效 ~590 TFLOPS）</dd></div>',
    '    <div><dt>TP</dt><dd>张量并行度（8 卡 HGX 内 TP=8，72 卡 NVL72 可放宽至更高域或承载 EP72）</dd></div>',
    '    <div><dt>工程红线</dt><dd>跨 8 卡边界若强开 TP16 走 50 GB/s IB NDR，带宽暴跌 9&times;–18&times;，通信气泡瞬间吞噬 MFU</dd></div>',
    '  </dl>',
    '  <p class="formula-intuition"><strong>数量级检验：</strong>对 <code>H = 8,192, BF16, TP = 8</code>，在机内 NVLink 4（有效 <code>B_eff &approx; 400 GB/s</code>）上，单层精确计算通信比达 <code>R_cc &approx; 2.38</code>（按大 TP 近似约 <code>2.08</code>，加上 Sequence Parallelism 重叠后暴露不足 <code>8%</code>）；一旦跨越机箱用 <code>50 GB/s</code> 的 IB NDR 硬拉跨机 TP，<code>B_eff</code> 断崖暴跌 <code>8&times;</code>，<code>T_comm</code> 反超计算耗时 <strong><code>3.36&times;</code></strong>，整套集群 MFU 直接腰斩至 <code>15%</code> 以下！这就是“TP 绝不出 Scale-Up 域”背后的硬数学。</p>',
    '</div>',

    '<h3 id="a5-scale-out">2. Scale-Out 跨机网络：Rail-Optimized 拓扑、InfiniBand NDR/XDR 与 RoCEv2 拥塞解剖</h3>',
    '<p>走出单机柜后，万卡级 AI 集群广泛采用<strong>按轨优化（Rail-Optimized）Fat-Tree / Clos 拓扑</strong>：每台 8 卡计算节点配备 <strong>8 张独立 400G/800G 网卡（NIC 0–7）</strong>，每张网卡与同一 PCIe Switch 下的 1 张 GPU 1:1 绑定（GPUDirect RDMA 零跨 NUMA 直通）；全集群所有节点的第 <code>k</code> 号 GPU/网卡（<code>k &isin; {0..7}</code>）共同接入第 <code>k</code> 组专用叶子交换机（Rail <code>k</code> Leaf Switch）。这种设计的精妙在于：在 5D 并行中，DP / PP / FSDP 通信恰好发生在同号 GPU 之间（所有节点的 GPU <code>k</code> 互相归约），因此 <strong>90%+ 的跨机通信只需经 1 跳 Rail 叶子交换机直达，彻底绕开昂贵的 Spine 脊交换机</strong>！跨轨流量仅在 Wide-EP All-to-All 或节点故障重构时才经脊交换机转发。</p>',
    '<p>在协议栈选择上，InfiniBand 与传统以太网 RoCEv2 的根本分歧集中在<strong>流量控制（Flow Control）与多路径负载均衡（Load Balancing）</strong>两条生命线上：</p>',
    '<ul>',
    '  <li><strong>InfiniBand NDR（400G = 50 GB/s 单向）&rarr; XDR（800G Quantum-X800 = 100 GB/s 单向）</strong>：IB 链路层原生采用<strong>基于信用（Credit-Based）的逐跳无损流控</strong>，发送端只有在收到下游交换机剩余缓冲区信用后才发包，物理上杜绝缓冲区溢出丢包；同时支持硬件级<strong>自适应路由（Adaptive Routing）</strong>按实时端口队列深度动态选路，并在 Quantum 交换芯片上搭载 <strong>SHARPv3 / SHARPv4（Scalable Hierarchical Aggregation and Reduction Protocol）</strong>，把 AllReduce 的多节点归约卸载到交换机树形硬件中执行，单卡仅收发 1 次消息体积即可完成跨千卡归约（理论通信量再砍半，单跳延迟 <code>&alpha; &approx; 4.0–5.0 &mu;s</code>）。</li>',
    '  <li><strong>RoCEv2（RDMA over Converged Ethernet v2）的三大线上顽疾</strong>：将 IB 传输语义封装进 UDP/IP 以太网帧后，一旦遭遇 AI 集合通信特有的<strong>“低流数、超大带宽（大象流 Elephant Flow）、全节点毫秒级同步突发”</strong>流量模型，经典 RoCEv2 会同时暴露三大结构性弱点：① <strong>ECMP 五元组静态哈希极化（Hash Polarization）</strong>——少量大象流极易被随机哈希撞到同一条脊交换机上行链路，导致一条链路 100% 拥堵而相邻链路空载（实测有效带宽惩罚系数 <code>ecmpPenalty &approx; 0.55</code>）；② <strong>DCQCN / ECN 反应滞后</strong>——交换机队列越过 <code>K_min/K_max</code> 阈值打上 ECN 标记，接收端回传 CNP 降速报文需要 1 个 RTT 以上，来不及遏制微秒级 Incast 微突发；③ <strong>PFC 队头阻塞与暂停风暴死锁（Pause Storm Deadlock）</strong>——为了防丢包，RoCEv2 开启基于优先级的逐跳流控 PFC，一旦某条拥堵链路向上游回发 PAUSE 帧，会将同一优先级的无辜流全部锁死（Head-of-Line Blocking），在环形依赖拓扑下甚至演变为席卷整片集群的 PFC 死锁雪崩！</li>',
    '</ul>',

    '<h3 id="a5-uec-spectrum">3. 破局以太网：NVIDIA Spectrum-X800 与 Ultra Ethernet（UEC 1.0 / 1.1）</h3>',
    '<p>为了让开放以太网在万卡 AI 集群上追平乃至挑战 InfiniBand，2025–2026 年形成了两条决定性的以太网演进路线：</p>',
    '<ul>',
    '  <li><strong>NVIDIA Spectrum-X800（软硬协同端网一体以太网）</strong>：由 Spectrum-4/Spectrum-X800 交换机与 BlueField-3/ConnectX-8 SuperNIC 紧耦合，在以太网数据面实现了硬件级逐包<strong>自适应路由（Direct Adaptive Routing）</strong>与网卡端乱序重组（OOO Delivery），配合细粒度遥测拥塞隔离，彻底打破传统 ECMP 哈希极化，将多租户大模型训练的以太网有效吞吐拉齐至近 InfiniBand 水准。</li>',
    '  <li><strong>Ultra Ethernet Consortium（UEC 1.0，2025 年 6 月 11 日发布 &rarr; UEC 1.1，2026 年 10 月 12 日发布）</strong>：由业界主流云厂商、芯片商与网络厂商联合制定的开放 AI/HPC 以太网标准，在传输层引入全新的 <strong>UET（Ultra Ethernet Transport）</strong> 协议，从根子上推翻了“依赖无损 PFC + 严格保序”的 RoCEv2 旧范式：① <strong>逐包熵值多路径喷洒（Per-Packet Entropy Packet Spraying）</strong>——发送端不再把整条流绑死在单一五元组上，而是为每个数据包动态轮换源端口/熵值字段，把单条大象流均匀撒向 Clos 网络的所有等价路径（有效带宽利用率系数跃升至 <code>ecmpPenalty &approx; 0.92</code>）；② <strong>目标端原生乱序递交（Out-of-Order / OOO Delivery）</strong>——接收网卡借助硬件位图直接按 RDMA 虚拟地址乱序落盘并仅在整条消息收齐时上抛完成事件，令网络可以容忍任意路径延迟差与选择性重传，不再惧怕乱序；③ <strong>现代化端到端拥塞控制（NSCC / RCCC）</strong>——以基于精准往返时延（RTT）与带内遥测的发送端驱动拥塞控制 <strong>NSCC</strong> 及接收端信用驱动 <strong>RCCC</strong> 彻底淘汰极易死锁的 PFC 暂停帧。UEC 1.1 在 2026 年 10 月进一步增强了大规模 AI 集群互通性、细粒度遥测与容错弹性。</li>',
    '</ul>',
    '<p>进一步剖析 Clos 网络的<strong>收敛比（Oversubscription）</strong>与 <strong>UET 四子层栈</strong>，可以更精准地规划万卡级布线预算与协议参数：在典型的 3 层 Fat-Tree / Rail-Optimized 万卡集群中，通常将每 <code>1,024</code> 张 GPU（128 台 8 卡节点）划为一个无收敛 <code>1:1</code> <strong>可扩展单元（SU / Pod）</strong>，确保 Pod 内任意节点间的 PP、DP 与 Wide-EP 享有 100% 满二分带宽；而跨 Pod 的超级脊层（Core / Super-Spine）则可根据并行切分策略采用 <code>2:1</code> 甚至 <code>4:1</code> 收敛比来大幅削减光模块成本——前提是训练侧将通信最重的 MoE All-to-All 严格约束在有限节点内（例如 DeepSeek-V3 在算法侧专门设计的<strong>节点受限路由 Node-Limited Routing，强制每 Token 最多跨 <code>M = 4</code> 个节点</strong>，直接以数学约束封顶跨脊流量扇出！）。在协议栈设计上，UEC 1.0/1.1 的 <strong>UET</strong> 清晰解耦为四大正交子层：<strong>PDS（Packet Delivery Sublayer）</strong> 负责基于 <code>RODS</code>（可靠乱序投递）/ <code>RUD</code> / <code>UUD</code> 模式的逐包喷洒、位图去重与精准选择性重传；<strong>SES（Semantic Sublayer）</strong> 直接向 GPU 暴露零拷贝 RDMA Write/Read/Atomic 与 Tagged Message 语义；<strong>CMS（Congestion Management Sublayer）</strong> 融合 <strong>NSCC</strong>（发送端基于微秒级 RTT 梯度微调拥塞窗口）与 <strong>RCCC</strong>（接收端按缓冲余量精准签发信用额度，专治百对一 All-to-All Incast 拥塞）；以及面向多租户公有云的硬件线速加密子层 <strong>TSS</strong>。下面用一条 <code>64 KB</code> 梯度/专家消息的端到端生命历程，直观对比传统 RoCEv2 与 UEC 1.1 的物理差异：</p>',
    '<ol class="step-timeline">',
    '  <li class="step-item">',
    '    <div class="step-head"><span class="step-num">01</span><span class="step-title">发送端分包与选路：静态五元组大象流 vs 逐包熵值喷洒</span><span class="step-badge">RoCEv2 碰撞 / UEC 均摊</span></div>',
    '    <div class="step-body"><strong>传统 RoCEv2</strong> 将整条 <code>64 KB</code>（16 个 4 KB MTU 包）打上完全相同的五元组哈希，死死钉在 8 条脊上行链路中的某 1 条上；若恰好与另一对节点撞链，该链路瞬间 200% 超载。<strong>UEC 1.1 UET</strong> 为这 16 个包分别轮换 UDP 源端口熵值，将它们如花洒般均匀泼向全部 8 条等价路径，每条链路仅承压 <code>12.5%</code>。</div>',
    '  </li>',
    '  <li class="step-item">',
    '    <div class="step-head"><span class="step-num">02</span><span class="step-title">交换机拥塞响应：DCQCN 滞后 + PFC 阻塞 vs 带内遥测 + RCCC 信用</span><span class="step-badge">消除 Pause Storm</span></div>',
    '    <div class="step-body">在 <strong>RoCEv2</strong> 下，碰撞端口队列一旦越过 DCQCN 阈值 <code>K_min / K_max</code> 才标记 ECN，等接收端回传 CNP 降速报文至少延迟 1 个 RTT（<code>~10–15 &mu;s</code>），期间队列已撞破 PFC XOFF 水位迫使交换机回发 PAUSE 帧锁死全端口。而在 <strong>UEC 1.1</strong> 下，由于多路径喷洒极少产生局部队列尖刺，即便遇到多对一 Incast，<strong>NSCC</strong> 依据单包 RTT 梯度在 1 跳内微调发速，<strong>RCCC</strong> 从源头约束同时飞往同一接收卡的并发字节，全程零 PFC 暂停帧。</div>',
    '  </li>',
    '  <li class="step-item">',
    '    <div class="step-head"><span class="step-num">03</span><span class="step-title">接收端落盘与完成：Go-Back-N 严保序重传 vs OOO 乱序直写 HBM</span><span class="step-badge">效率 0.55&times; &rarr; 0.92&times;</span></div>',
    '    <div class="step-body"><strong>RoCEv2</strong> 网卡硬件严格要求按 PSN 序号依次到达，哪怕中间仅 1 个包晚到或丢弃，传统 Go-Back-N 机制就会把后续已收到的十几个完好包统统丢弃重传，尾延迟直接飙升数倍。<strong>UEC 1.1</strong> 网卡原生支持 <strong>OOO（乱序递交）</strong>：每个到达的数据包自带目标 GPU 虚拟内存偏移，硬件直接零拷贝 DMA 写入远端 HBM 对应地址并置位接收位图，仅在极少数真正丢包时做单包选择性重传，实测有效带宽从 <code>0.55&times;</code> 跃升至 <strong><code>0.92&times;</code></strong>。</div>',
    '  </li>',
    '</ol>',

    '<figure class="diagram-figure">',
    '  <div class="diagram-scroll">',
    '    <svg class="tech-diagram" viewBox="0 0 760 404" role="img" aria-label="图 A5-1：72 卡 NVL72 Scale-Up 域与 Rail-Optimized 8-NIC Scale-Out 网络架构对比图">',
    '      <defs>',
    '        <marker id="a5-d1-arrow-solid" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-ink)" />',
    '        </marker>',
    '      </defs>',
    '      <rect x="0" y="0" width="760" height="404" rx="6" fill="var(--diag-bg)" />',
    '      <text x="380" y="25" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="700">AI 万卡集群双层物理互联：Scale-Up 超节点（左）与 Rail-Optimized Scale-Out（右）</text>',

    '      <!-- Left Panel: Scale-Up NVL72 -->',
    '      <rect x="18" y="40" width="270" height="304" rx="8" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.5" />',
    '      <text x="153" y="64" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">Scale-Up：72 卡 NVL72 一致域</text>',

    '      <rect x="34" y="78" width="110" height="54" rx="5" fill="var(--diag-bg)" stroke="var(--diag-blue-stroke)" stroke-width="1.2" />',
    '      <text x="89" y="100" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">GPU 0..35</text>',
    '      <text x="89" y="120" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">HBM3e / HBM4</text>',
    '      <rect x="162" y="78" width="110" height="54" rx="5" fill="var(--diag-bg)" stroke="var(--diag-blue-stroke)" stroke-width="1.2" />',
    '      <text x="217" y="100" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">GPU 36..71</text>',
    '      <text x="217" y="120" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">全铜缆背板直连</text>',

    '      <line x1="89" y1="132" x2="124" y2="164" stroke="var(--diag-ink)" stroke-width="1.8" marker-end="url(#a5-d1-arrow-solid)" />',
    '      <line x1="217" y1="132" x2="182" y2="164" stroke="var(--diag-ink)" stroke-width="1.8" marker-end="url(#a5-d1-arrow-solid)" />',

    '      <rect x="34" y="168" width="238" height="72" rx="6" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.3" />',
    '      <text x="153" y="191" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">NVSwitch 全互联交换背板</text>',
    '      <text x="153" y="211" text-anchor="middle" fill="var(--diag-ink)" font-size="12">NVLink 5: 1.8 TB/s (130 TB/s/柜)</text>',
    '      <text x="153" y="230" text-anchor="middle" fill="var(--diag-ink)" font-size="12">NVLink 6: 3.0 TB/s (216 TB/s/柜)</text>',

    '      <rect x="34" y="254" width="238" height="76" rx="6" fill="var(--diag-bg)" stroke="var(--diag-blue-stroke)" stroke-width="1.2" />',
    '      <text x="153" y="276" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">片上硬件通信加速原语</text>',
    '      <text x="153" y="296" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">• NVLS 硬件多播与在网归约</text>',
    '      <text x="153" y="316" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">• Rubin 硬件 Counted Writes</text>',

    '      <!-- Bridge arrow -->',
    '      <line x1="288" y1="192" x2="316" y2="192" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#a5-d1-arrow-solid)" />',

    '      <!-- Right Panel: Scale-Out Rail-Optimized Fabric -->',
    '      <rect x="320" y="40" width="422" height="304" rx="8" fill="var(--diag-slate)" stroke="var(--diag-slate-stroke)" stroke-width="1.5" />',
    '      <text x="531" y="64" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">Scale-Out：Rail-Optimized 8-NIC 跨机网络</text>',

    '      <!-- Spine layer -->',
    '      <rect x="340" y="78" width="382" height="44" rx="5" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.2" />',
    '      <text x="531" y="98" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">Spine 脊交换层（Quantum-X800 / Spectrum-X800）</text>',
    '      <text x="531" y="115" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">跨轨 Wide-EP 转发 · IB XDR SHARPv4 · 400G/800G 光模块</text>',

    '      <!-- Leaf Rails -->',
    '      <rect x="340" y="144" width="178" height="48" rx="5" fill="var(--diag-bg)" stroke="var(--diag-green-stroke)" stroke-width="1.2" />',
    '      <text x="429" y="165" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">Rail 0 Leaf Switch</text>',
    '      <text x="429" y="183" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">聚合各节点 GPU 0 / NIC 0</text>',

    '      <rect x="544" y="144" width="178" height="48" rx="5" fill="var(--diag-bg)" stroke="var(--diag-green-stroke)" stroke-width="1.2" />',
    '      <text x="633" y="165" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">Rail 7 Leaf Switch</text>',
    '      <text x="633" y="183" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">聚合各节点 GPU 7 / NIC 7</text>',

    '      <line x1="429" y1="144" x2="460" y2="122" stroke="var(--diag-ink)" stroke-width="1.5" />',
    '      <line x1="633" y1="144" x2="602" y2="122" stroke="var(--diag-ink)" stroke-width="1.5" />',
    '      <line x1="429" y1="144" x2="582" y2="122" stroke="var(--diag-line)" stroke-width="1.3" stroke-dasharray="4,3" />',
    '      <line x1="633" y1="144" x2="480" y2="122" stroke="var(--diag-line)" stroke-width="1.3" stroke-dasharray="4,3" />',

    '      <!-- Protocol Comparison Cards -->',
    '      <rect x="340" y="210" width="184" height="118" rx="6" fill="var(--diag-coral)" stroke="var(--diag-coral-stroke)" stroke-width="1.3" />',
    '      <text x="432" y="232" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">传统 RoCEv2 (易劣化)</text>',
    '      <text x="432" y="254" text-anchor="middle" fill="var(--diag-ink)" font-size="12">• 静态 ECMP 大象流碰撞</text>',
    '      <text x="432" y="274" text-anchor="middle" fill="var(--diag-ink)" font-size="12">• 严保序 + PFC 队头阻塞</text>',
    '      <text x="432" y="294" text-anchor="middle" fill="var(--diag-ink)" font-size="12">• 极端触发 Pause Storm</text>',
    '      <text x="432" y="314" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">有效带宽罚至 ~0.55×</text>',

    '      <rect x="538" y="210" width="184" height="118" rx="6" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.3" />',
    '      <text x="630" y="232" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">UEC 1.0/1.1 &amp; IB XDR</text>',
    '      <text x="630" y="254" text-anchor="middle" fill="var(--diag-ink)" font-size="12">• 逐包熵值 Packet Spray</text>',
    '      <text x="630" y="274" text-anchor="middle" fill="var(--diag-ink)" font-size="12">• 网卡原生 OOO 乱序递交</text>',
    '      <text x="630" y="294" text-anchor="middle" fill="var(--diag-ink)" font-size="12">• NSCC/RCCC 淘汰 PFC</text>',
    '      <text x="630" y="314" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">有效带宽恢复至 ~0.92×</text>',

    '      <!-- Footer summary bar -->',
    '      <rect x="18" y="356" width="724" height="34" rx="5" fill="var(--diag-slate)" stroke="var(--diag-slate-stroke)" stroke-width="1" />',
    '      <text x="380" y="378" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="600">黄金配置原则：DP/PP 同轨直连走 1 跳 Leaf 避开 Spine；TP+SP 锁入 NVLink 域；跨轨 EP 启用自适应路由或 UEC 喷洒</text>',
    '    </svg>',
    '  </div>',
    '  <figcaption class="diagram-caption">图 A5-1：Scale-Up 超节点（72 卡 NVLink 5/6 NVSwitch 域）与 Scale-Out 跨机 Rail-Optimized 8-NIC 网络及 RoCEv2 vs UEC 1.1 协议对比。</figcaption>',
    '</figure>',

    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr><th scope="col">互联技术代际</th><th scope="col">层级</th><th scope="col" class="num">单卡双向 / 单向带宽</th><th scope="col">一致域 / 扩展规模</th><th scope="col">2025–2026 核心物理特性与工程锚点</th></tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>NVLink 4 + NVSwitch</strong> (Hopper)</td><td>Scale-Up</td><td class="num"><code>900 / 450 GB/s</code></td><td>8 卡 HGX 节点</td><td><code>&alpha; &approx; 1.5 &mu;s</code>；NVLS 机内多播与在网归约</td></tr>',
    '      <tr><td><strong>NVLink 5 + NVSwitch</strong> (Blackwell)</td><td>Scale-Up</td><td class="num"><code>1,800 / 900 GB/s</code></td><td>8 卡 (B200) / <strong>72 卡 NVL72</strong></td><td><code>&alpha; &approx; 1.2 &mu;s</code>；整柜聚合 <code>130 TB/s</code> NVLink 域</td></tr>',
    '      <tr><td><strong>NVLink 6 + NVSwitch</strong> (Vera Rubin)</td><td>Scale-Up</td><td class="num"><strong><code>3,000 / 1,500 GB/s</code></strong></td><td><strong>72 卡 Vera Rubin NVL72</strong></td><td>2026 年 10 月正式修订规格（<code>216 TB/s</code>/柜，较初稿 3.6 TB/s 校准）；硬件 <strong>Counted Writes</strong>；<code>&alpha; &approx; 1.0 &mu;s</code></td></tr>',
    '      <tr><td><strong>InfiniBand NDR</strong> (400G)</td><td>Scale-Out</td><td class="num"><code>50 GB/s</code> 单向</td><td>万卡级 Rail-Optimized Clos</td><td><code>&alpha; &approx; 5.0 &mu;s</code>；信用流控无损 + SHARPv3/v4</td></tr>',
    '      <tr><td><strong>InfiniBand XDR</strong> (800G Quantum-X800)</td><td>Scale-Out</td><td class="num"><strong><code>100 GB/s</code></strong> 单向</td><td>10K–100K+ 卡（ConnectX-8/9）</td><td><code>&alpha; &approx; 4.0 &mu;s</code>；SHARPv4；Rubin 整柜 <code>32.4 TB/s</code> 出柜带宽</td></tr>',
    '      <tr><td><strong>RoCEv2</strong> (400G 传统以太网)</td><td>Scale-Out</td><td class="num"><code>50 GB/s</code> 峰值</td><td>数据中心以太网 Clos</td><td><code>&alpha; &approx; 8.0 &mu;s</code>；ECMP 极化（<code>ecmpPenalty=0.55</code>）+ PFC 死锁隐患</td></tr>',
    '      <tr><td><strong>NVIDIA Spectrum-X800</strong></td><td>Scale-Out</td><td class="num"><code>100 GB/s</code> (800G)</td><td>大规模 AI 以太网</td><td>SuperNIC + 交换机端网一体自适应路由与多租户拥塞隔离</td></tr>',
    '      <tr><td><strong>Ultra Ethernet (UEC 1.0 / 1.1)</strong></td><td>Scale-Out</td><td class="num"><strong><code>100 GB/s+</code></strong> (800G+)</td><td>开放 AI / HPC 万卡标准</td><td>2025.06 v1.0 &rarr; 2026.10 v1.1；UET 逐包喷洒（<code>0.92</code> 效率）+ OOO + NSCC/RCCC 淘汰 PFC</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',

    '<details class="optional-deep deep-derivation">',
    '  <summary>剖析 RoCEv2 在 AI 集合通信下的 PFC 暂停风暴死锁（Pause Storm Deadlock）与 ECMP 极化物理成因</summary>',
    '  <div class="optional-deep-body" id="a5-deep-rocev2-pfc">',
    '    <p><strong>1. 为什么 AI 流量特别容易把 ECMP 打爆？</strong>通用 Web 集群每秒有数万条并发 TCP 短流，五元组哈希在大数定律下近似均匀。但在同步 5D 训练或 Wide-EP 推理中，单台计算节点向某叶子交换机只并发维持 <code>1–4</code> 个高吞吐 RDMA QP，每条流瞬间打满 <code>400 Gbps</code> 线速——这就是典型的<strong>低流数大象流（Elephant Flows）</strong>。把 8 条 400G 流随机哈希进 8 条 400G 上行口时，根据生日悖论与球盒模型，期望有高达 <code>~34%</code> 的上行口完全空置，而另有约 <code>26%</code> 的端口同时撞进 <code>&ge; 2</code> 条流！单条碰撞链路瞬间出现 <code>2:1</code> 超订，导致全集群同步屏障被迫按最慢那条碰撞流的 <code>50%</code> 速度运行。</p>',
    '    <p><strong>2. PFC 如何把局部拥塞放大为整网死锁？</strong>碰撞端口队列积压在数十微秒内超过 PFC XOFF 水位线，交换机向上游发出 PAUSE 暂停帧；上游端口停发后自身缓冲区随之塞满，继续向上一层扩散形成<strong>反压传染（Congestion Spreading）</strong>。不仅无辜的同优先级健康流被全部卡停（队头阻塞），如果物理布线或临时路由重收敛形成了环形缓冲区依赖，四台交换机互发 PAUSE 帧互相等待释放缓冲，整片网络在毫秒内陷入<strong>零吞吐死锁（PFC Deadlock）</strong>，直到 Watchdog 强制丢包复位！UEC 1.0/1.1 通过在发射端做逐包熵值喷洒彻底消灭单链路 <code>2:1</code> 碰撞，同时靠接收端 OOO 乱序容忍与快速选择性重传消除“绝对不能丢包”的刚性假设，一举拆除了 PFC 这颗定时炸弹。</p>',
    '  </div>',
    '</details>',

    '<h3 id="a5-ualink-open-scaleup">4. Scale-Up 开放互联阵营的 2026.12 转向：从原生 UALink 到 UALoE / OCP ESUN</h3>',
    '<p>UEC 1.0/1.1 打破的是跨机柜 <strong>Scale-Out</strong> 层的 InfiniBand 专有壁垒；而在机柜内部的 <strong>Scale-Up</strong> 层，2026 年下半年爆发了极具历史意义的路线收敛：虽然开放联盟最初提出独立的 <strong>原生 UALink</strong> 专用交换芯片对标 NVLink 6，但 AMD 于 2026 年 7 月发布的 <strong>Helios 72 卡机柜</strong>实际采用的是<strong>以太网承载的 UALoE（UALink over Ethernet，<code>3.6 TB/s</code> 双向/卡、整柜 <code>260 TB/s</code>）</strong>；更在 <strong>2026 年 12 月 1 日</strong>，<strong>Marvell 正式宣布取消独立原生 UALink 交换芯片研发</strong>（CEO 明确指出主要大客户已全面倒向以太网底座的 Scale-Up，独立 UAL 交换芯片已无商业市场），将研发力量整体转入 <strong>UALoE</strong> 与 <strong>OCP ESUN（Ethernet for Scale-Up Networking）</strong> 102.4T 以太网交换平台；加之 Broadcom 与 Cisco 均未推出原生 UALink 交换芯片（仅剩 Astera Labs 等少数独立供应商坚守原生方案）且 <strong>UEC 1.1（2026-10-12）</strong>也向 Scale-Up 场景延伸，行业开放阵营正全面走向<strong>“上层保留 Load/Store 内存语义，底层复用高速以太网交换硅片”</strong>的务实路线（配套机柜规格见 <a class="cross-link" href="#a1/a1-hetero-racks-2026">A1 异构机柜全景</a>）。</p>',
    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr>',
    '        <th scope="col">架构维度</th>',
    '        <th scope="col">NVIDIA NVLink 6<br>(Vera Rubin NVL72)</th>',
    '        <th scope="col">UALoE / OCP ESUN<br>(AMD Helios / 开放以太网 Scale-Up)</th>',
    '        <th scope="col">Scale-Out RDMA /<br>UEC 1.1（参照）</th>',
    '      </tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr>',
    '        <td><strong>传输语义与底层底座</strong></td>',
    '        <td>专有 <strong>Load/Store 内存语义</strong>（缓存行粒度直访远端 HBM + 硬件原子）</td>',
    '        <td><strong>协议/硅片解耦</strong>：上层保留 UALink Load/Store Flit 或超轻量 Scale-Up 帧，底层直接复用 200G SerDes 与 102.4T 以太网交换硅片（如 Helios 2&times;512-lane UALoE ASIC）</td>',
    '        <td><strong>RDMA 消息/DMA 语义</strong>（UEC 1.1 新增 Scale-Up 扩展与低延迟拥塞控制）</td>',
    '      </tr>',
    '      <tr>',
    '        <td><strong>带宽、延迟与域规模</strong></td>',
    '        <td>单卡 <code>3.0 TB/s</code> 双向（2026.10 修订，整柜 <code>216 TB/s</code>）· <code>&alpha; &approx; 1.0 &mu;s</code> · <strong>72 GPU</strong></td>',
    '        <td>AMD Helios <strong>UALoE <code>3.6 TB/s</code></strong> 双向/卡（整柜 <strong><code>260 TB/s</code></strong>，72 GPU 全互联；协议寻址上限 <code>1,024</code> 芯）</td>',
    '        <td>单 NIC <code>100 GB/s</code> 单向（800G，Helios 整柜 Scale-Out <code>43 TB/s</code>）· <code>&alpha; &approx; 4–8 &mu;s</code> · 万卡 Clos</td>',
    '      </tr>',
    '      <tr>',
    '        <td><strong>交换机在网原语</strong></td>',
    '        <td>NVSwitch 内置 <strong>NVLS 硬件多播/在网归约</strong> + Rubin <strong>硬件 Counted Writes</strong></td>',
    '        <td>开放多厂商高基数以太网交换芯片（Marvell Teralynx T100 / Broadcom 等）支持低延迟直通交换，避免另养一套小众专用交换机生态</td>',
    '        <td>IB Quantum 支持 SHARPv4；以太网侧以 UET 逐包喷洒 + NSCC/RCCC 替代 PFC</td>',
    '      </tr>',
    '      <tr>',
    '        <td><strong>生态与供应链权衡</strong></td>',
    '        <td>软硬垂直整合度最高、NCCL/NVSHMEM Day-0 榨干，但受单一厂商全栈锁定</td>',
    '        <td>2026.12 Marvell 取消独立原生 UALink 芯片后，<strong>UALoE + ESUN</strong> 成为主流开放共识：统一数据中心以太网运维与供应链，兼顾微秒级 Scale-Up</td>',
    '        <td>开放多厂商以太网生态最广，跨机柜后无缝承接万卡至十万卡扩展</td>',
    '      </tr>',
    '    </tbody>',
    '  </table>',
    '</div>',
    '<div class="callout callout-info">',
    '  <p class="callout-title">深度辨析：为什么“内存语义”依然必要，但“独立原生 UALink 交换芯片”却在 2026 年底败给了 UALoE / ESUN？</p>',
    '  <p>在物理语义层，张量并行 AllReduce 与细粒度 MoE Token Dispatch 依然需要极简、低抖动的缓存行/微块同步（避免传统重型 RDMA 协议栈的软件税）；但从半导体经济与运维视角看，为单一协议单独流片维护 100T+ 高基数专用交换机芯片的成本与生态风险极高。2026 年下半年 AMD Helios（<strong>UALoE</strong>）、OCP <strong>ESUN</strong> 以及 Marvell 2026-12-01 的路线转向给出了清晰答案：<strong>把 UALink 作为精简上层协议保留，但把底层 SerDes、PHY 与交换机芯片彻底统一到规模效应最大的以太网硅片上</strong>——正如网络界名言“Ethernet always wins”，既守住了微秒级 Scale-Up 延迟，又让机柜内与跨机柜 <strong>UEC 1.1</strong> 共享同一套以太网供应链。</p>',
    '</div>',

    '<h2 id="a5-nccl-internals">二、NCCL 内核解剖：算法、协议状态机、SM 占用税与 Hockney α-β 交叉点 M*</h2>',
    '<p>基于 <em>Demystifying NCCL</em>（<code>arXiv:2507.04786</code>）、<em>Collective Communication for 100k+ GPUs</em>（<code>arXiv:2510.20171</code>）以及 NVIDIA 2025 年 7 月公开的 Cross-DC 拓扑感知与 <code>PAT</code>（Parallel Aggregated Trees）架构演进，专业 Infra 工程师在排查集合通信慢速时，绝不能把 NCCL 当成黑盒，而必须看穿其内部的<strong>三层正交维度：通信算法（Algorithm）、传输协议（Protocol）与通道并发（Channels / SM Tax）</strong>。</p>',

    '<h3 id="a5-nccl-algos">1. 六大集合算法与 AlgBW vs BusBW 精确换算</h3>',
    '<p>在评估 <code>nccl-tests</code> 压测结果时，行业新人最常犯的错误是直接拿 <strong>算法带宽（AlgBW = M / T）</strong> 去对比物理网卡带宽。事实上，不同原语在总线上搬运的真实字节倍数完全不同——只有换算为<strong>有效总线带宽（BusBW）</strong>，才能直接除以物理单向带宽 <code>B_uni</code> 得到真实硬件利用率：</p>',
    '<ul>',
    '  <li><strong>Ring（环形流水算法）</strong>：将消息切分后沿逻辑环做 <code>N&minus;1</code> 步 ReduceScatter 再做 <code>N&minus;1</code> 步 AllGather（总跳数 <strong><code>2(N&minus;1)</code></strong>）。它的带宽利用率在大消息下逼近物理极限（每卡发 <code>2(N&minus;1)/N &middot; M</code>），但延迟随卡数 <code>N</code> 线性爆炸，小消息在百卡规模下极其惨烈。</li>',
    '  <li><strong>Double Binary Tree（双二叉树算法）</strong>：构造两棵互补的二叉树并发归约与广播，跳数由线性降至对数级 <strong><code>2 &lceil;log2 N&rceil;</code></strong>（64 卡从 <code>126</code> 跳骤降至仅 <code>12</code> 跳！），是中小消息的绝对王者；但树形调度流水气泡与根/叶非对称使有效带宽系数略低于满载环（模型中取 <code>&eta;_tree = 0.85</code>）。</li>',
    '  <li><strong>NVLS / NVLSTree（NVLink SHARP 硬件多播归约）</strong>：在支持 NVSwitch 多播引擎的 Hopper / Blackwell / Rubin 超节点内，GPU 直接向多播地址发起一次写/读即可由 NVSwitch 硬件完成规约，消除 Ring/Tree 多跳软件搬运；跨多机柜 NVL72 时由 <strong>NVLSTree</strong> 在机柜内用 NVLS、机柜间用树状 IB/Ethernet 衔接。</li>',
    '  <li><strong>CollNet / SHARP（交换机在网计算）</strong>：跨机走 InfiniBand Quantum 交换机 SHARPv4 硬件树，把 <code>2(N&minus;1)/N</code> 的双倍总线流量压回 <code>1&times;</code>，理论 BusBW 可达单卡物理单向带宽的近 <strong><code>1.8&times;</code></strong>（在 72 卡 NVL72 上 NVLS 实测 BusBW 高达 <code>1,520.5 GB/s</code>，远超 <code>900 GB/s</code> 单向物理线速！）。</li>',
    '  <li><strong>PAT（Parallel Aggregated Trees，2025）</strong>：面向 10 万卡及跨数据中心（Cross-DC）高延迟链路，针对传统非 AllReduce 原语（如大规模 AllGather 与 ReduceScatter 长期缺乏对数级树算法的短板），NCCL 引入 <strong>PAT 并行聚合树</strong>，以对数跳数与并行聚合调度显著压低超大规模 Gather/Scatter 的尾延迟。</li>',
    '</ul>',

    '<h3 id="a5-nccl-protocols">2. LL / LL128 / Simple 三大传输协议状态机与 SM 占用税（SM Occupancy Tax）</h3>',
    '<p>选定算法之后，NCCL 还要在三条传输协议之间动态切换，本质是在<strong>标志位同步延迟</strong>与<strong>有效载荷带宽利用率</strong>之间做权衡：</p>',
    '<div class="compare-grid">',
    '  <div class="compare-col" data-tone="info">',
    '    <p class="compare-col-title">LL（Low-Latency，极小消息 &lt; 16–32 KB）</p>',
    '    <p>把每 4 字节有效数据与 4 字节同步标志位（Flag）打包成一条 8 字节原子写指令随数据一起发射，接收端直接轮询数据本身即可确认到达，完全免除独立的内存栅栏（<code>__threadfence_system</code>）往返。代价是<strong>一半的带宽被 Flag 吃掉</strong>（峰值仅 50% 链路效率），仅用于微秒级极小张量同步。</p>',
    '  </div>',
    '  <div class="compare-col" data-tone="ok">',
    '    <p class="compare-col-title">LL128（NVLink 中小消息 32 KB – ~1 MB）</p>',
    '    <p>充分利用 NVLink 硬件 128 字节原子写保证：每 128 字节线中 120 字节装有效载荷、仅 8 字节装标志位，有效载荷带宽利用率飙升至 <strong><code>93.75%</code></strong>（15/16）同时维持接近 LL 的微秒级同步延迟。由于 PCIe / 多数 NIC 不保证 128B 原子顺序，LL128 主要称霸于机内 NVLink 通道。</p>',
    '  </div>',
    '  <div class="compare-col" data-tone="warn">',
    '    <p class="compare-col-title">Simple（大消息 &gt; 1–2 MB）与 SM 占用税真相</p>',
    '    <p>整块写入大块 FIFO 缓冲区后仅在块尾更新一次轻量内存栅栏，有效载荷利用率逼近 <strong><code>100%</code></strong>，是百 MB 梯度与 FSDP AllGather 的主力。但无论哪种协议，NCCL 都需要启动 <code>16–32</code> 个并行 <strong>Channel（对应 16–32 个 GPU Thread Block 独占 SM）</strong>来持续搬运数据与驱动状态机！在 H100（132 SM）上，哪怕 <code>nsys</code> 里通信和计算完美重叠（暴露通信为 <code>0</code>），被 NCCL 抢走的 <strong><code>15%</code> SM 占用税</strong>仍会让并发执行的 GEMM 算力直接缩水至 <code>85%</code>，导致 <code>500 &mu;s</code> 的计算核硬生生拉长到 <strong><code>500 / 0.85 = 588.2 &mu;s</code>（净慢 <code>+17.6%</code>！）</strong>。</p>',
    '  </div>',
    '</div>',
    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr><th scope="col">NCCL 传输协议</th><th scope="col">典型消息区间</th><th scope="col" class="num">有效载荷占比</th><th scope="col">底层同步原语</th><th scope="col">最佳适配互联与局限</th></tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>LL (Low-Latency)</strong></td><td><code>&lt; 16–32 KB</code></td><td class="num"><code>50.0%</code> (4B+4B)</td><td>8B 原子数据+标志同写，免 <code>__threadfence</code></td><td>机内/跨机极小张量；大消息带宽腰斩不可用</td></tr>',
    '      <tr><td><strong>LL128</strong></td><td><code>32 KB – 1 MB</code></td><td class="num"><strong><code>93.75%</code></strong> (120B/128B)</td><td>NVLink 128B 硬件原子线内嵌 8B Flag</td><td>NVLink 4/5/6 黄金协议；多数 PCIe/NIC 不保 128B 原子序</td></tr>',
    '      <tr><td><strong>Simple</strong></td><td><code>&gt; 1–2 MB</code></td><td class="num"><strong><code>~100.0%</code></strong></td><td>4 MB 环形槽分片拷贝 + 块尾内存栅栏 + CPU Proxy</td><td>百 MB 梯度与 FSDP 主力；启动延迟偏高且受 15% SM 税拖累</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',
    '<p>深入 NCCL 初始化阶段（<code>ncclTopoCompute</code>），系统启动时会自动扫描 Linux <code>/sys/class/pci_bus</code> 拓扑树、NVLink 邻接矩阵与 <code>ibv_query_device</code> 网卡属性，为每对 <code>(GPU, NIC)</code> 标定精确的物理距离等级：<strong><code>PIX</code></strong>（同 PCIe Switch 直连，最佳）&rarr; <strong><code>PXB</code></strong>（跨多级 PCIe Switch）&rarr; <strong><code>PHB</code></strong>（经同 CPU Root Complex）&rarr; <strong><code>NODE</code></strong>（同 NUMA 节点）&rarr; <strong><code>SYS</code></strong>（跨越 CPU QPI/UPI 互连总线，最差）。一旦机房运维忘记关闭 BIOS 中的 PCIe <strong>ACS（Access Control Services）</strong> 或 <code>NCCL_NET_GDR_LEVEL</code> 设得过于保守，GPUDirect RDMA 就会悄无声息地降级为 <code>SYS</code> 路径绕行主机内存，实测跨机 BusBW 瞬间从 <code>47 GB/s</code> 惨跌至不足 <code>18 GB/s</code>。而在跨机大消息执行期，NCCL 会在每个 Channel 上维护默认 <code>NCCL_BUFFSIZE = 4 MB</code>、切分为 <strong>8 个流水槽（8-Slot Ring Buffer）</strong>的异步管道：GPU 内核向槽位 <code>i</code> 写完数据并翻转头指针，主机侧常驻的 <strong>NCCL Proxy 线程</strong>轮询发现槽位就绪后立即调用 <code>ibv_post_send</code> 推给网卡 DMA，以此掩盖 PCIe 与网络延迟；但也正因 Proxy 线程轮询与多 Channel SM 常驻机制，导致小消息 All-to-All 面临 <code>~22 &mu;s</code> 启动墙与 <code>15%</code> SM 税。</p>',
    '<p>面向十万卡规模与跨数据中心（Cross-DC）训练（<code>arXiv:2510.20171</code> 与 NVIDIA 2025 年 7 月技术更新），传统 Ring 在 <strong>AllGather / ReduceScatter</strong> 上同样遭遇 <code>O(N)</code> 跳数灾难——在 <code>N = 100,000</code> 卡上哪怕单跳仅 <code>5 &mu;s</code>，线性跳数也会膨胀出数百毫秒纯空转。NCCL 引入的 <strong>PAT（Parallel Aggregated Trees，并行聚合树）</strong> 首次为 AllGather 与 ReduceScatter 构造了兼具对数级跳数 <code>O(log N)</code> 与满链路带宽利用率的多树并行聚合调度，并在跨 DC 场景下感知机房级带宽层次，把机房内局部归约与跨城广域网传输解耦，将 10 万卡 FSDP 与 ZeRO 通信的尾延迟压低了一个数量级。</p>',
    '<p>为方便在架构评审与 <a class="cross-link" href="#b2">B2 5D 并行</a> 切分时快速查表核算网络负载，下表系统对齐了六大核心集合通信原语的单卡真实线缆流量、BusBW 换算因子与最佳互联层级归属：</p>',
    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr><th scope="col">集合原语</th><th scope="col">主要并行 / 推理调用点</th><th scope="col" class="num">单卡发包量</th><th scope="col" class="num">BusBW 换算系数</th><th scope="col">首选互联与核心优化要点</th></tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>AllReduce</strong></td><td>传统 TP 前反向、DDP 梯度同步、小张量归约</td><td class="num"><code>2(N&minus;1)/N &middot; M</code></td><td class="num"><code>2(N&minus;1)/N</code></td><td>机内用 NVLS 多播；跨机用 SHARPv4；<code>M&lt;M*</code> 走 Tree</td></tr>',
    '      <tr><td><strong>ReduceScatter</strong></td><td>TP+SP 激活同步、ZeRO-2/3 与 FSDP 反向梯度分片</td><td class="num"><code>(N&minus;1)/N &middot; M</code></td><td class="num"><code>(N&minus;1)/N</code></td><td>与后向矩阵乘按桶异步重叠；十万卡级切 <code>PAT</code></td></tr>',
    '      <tr><td><strong>AllGather</strong></td><td>TP+SP 前向还原、ZeRO-3 / FSDP 权重预取</td><td class="num"><code>(N&minus;1)/N &middot; M</code></td><td class="num"><code>(N&minus;1)/N</code></td><td>同轨 1 跳 Leaf 直达；双缓冲预取隐藏下一层权重拉取</td></tr>',
    '      <tr><td><strong>All-to-All</strong></td><td>Wide-EP MoE Dispatch/Combine、Ulysses CP 序列转置</td><td class="num"><code>(N&minus;1)/N &middot; M</code></td><td class="num"><code>(N&minus;1)/N</code></td><td>极度怕 ECMP 碰撞与 SM 税；必选 DeepEP IBGDA / UCCL-EP</td></tr>',
    '      <tr><td><strong>Broadcast</strong></td><td>小规模控制元数据、热备节点权重恢复同步</td><td class="num"><code>1.0 &middot; M</code></td><td class="num"><code>1.0</code></td><td>走 Tree 流水线避免根节点单口扇出瓶颈</td></tr>',
    '      <tr><td><strong>P2P Send/Recv</strong></td><td>PP 流水线微批传递、PD 分离 KV 块迁移（NIXL/Mooncake）</td><td class="num"><code>1.0 &middot; M</code></td><td class="num"><code>1.0</code></td><td>异步非阻塞双工发收 + 8 轨多网卡条带化并发加速</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',
    '<p>在硬件布线预算、零拷贝注册与 2026 年 NCCL/PyTorch 传输栈演进环节，资深集群网络架构师紧抓四组实战升级：① <strong>64 端口交换机基数与无收敛 Pod 算术</strong>——单台 64 口 800G 交换芯片在 Rail-Optimized 2 层 Clos 下按 <code>32</code> 下行 + <code>32</code> 上行严格 <code>1:1</code> 无收敛，每轨 <code>32&times;32 = 1,024</code> 张同号 GPU、8 轨并行正好构成 <code>1,024</code> 节点（<strong><code>8,192</code> GPU</strong>）无阻塞两层集群，同轨 1 跳、跨轨 3 跳直达！② <strong>铜缆 DAC/ACC 与 800G 光模块失效率账</strong>——机柜内短距（&le;2–3 m）死守无源/有源铜缆（&lt;1–3 W），跨机柜长距 800G OSFP 硅光模块单口 <code>12–16 W</code> 且贡献网络故障半壁江山（见 <a class="cross-link" href="#a6">A6</a>）。③ <strong>NCCL <code>v2.32.7-1</code> + <code>NCCL4Py v0.7.0</code>（2026-11-23）设备侧传输栈重构</strong>——现代 NCCL 已不再局限于传统的 15% SM 税主机代理路径！基于<strong>对称显存（Symmetric Memory / <code>ncclCommRegister</code>）</strong>，设备侧原语涵盖 <code>LSA</code>、<code>Multimem</code> 与 <strong>GIN（GPU-Initiated Networking：支持 <code>AlltoAll_LL</code>、<code>GENK</code> Flow API、AWS <code>EFA-GDA GIN</code>、<code>socket GIN</code> 及 GDAKI <code>16.7 &mu;s</code> RTT）</strong>，叠加 <strong>Copy-Engine Collectives</strong> 实现近 0% SM 税；<code>v2.32.7-1</code> 同步落地 <strong>Vera Rubin <code>SM107</code> 与 ConnectX-9（CX9）代价模型</strong>、面向硬件计数的 <strong>Compute Fabric Transport（CFT）counted-write / wait</strong>、针对 uTLB 局部性重构的 <strong>Rubin NVLS FIFO 布局</strong>、<code>NCCL_SYM_GINBUFF_MAX_SIZE</code> 显存上限控制、<strong>RAS GPU 常驻卡死（Stall）硬件计数器</strong>，以及通过 <code>NCCL4Py v0.7.0</code> 暴露的 <strong>CuTe DSL 绑定（<code>nccl.core.device.cute</code>）</strong>，允许开发者直接在 Python CuTe 核内融合作业计算与无主机干预的跨卡通信。④ <strong>PyTorch 2.16 分布式传输与加密（2026-12-17）</strong>——<code>torch.distributed._transport</code> 在 NIXL 之外正式新增 <strong>Mooncake 后端</strong>（支持多对等端、通知信号与缓冲区切片），同时新增 <strong>TCPStore 与 NCCL 2.32.3+ TCP 的可选 TLS 1.3 加密</strong>（<code>ProcessGroupNCCL.Options.encryption_psk</code>，不加密 RDMA/NVLink 数据面）。</p>',

    '<h3 id="a5-hockney-math">3. Hockney α-β 精确模型、交叉点 M* 与 Calc 8 黄金向量（8A–8E）</h3>',
    '<p>将上述算法与物理链路参数统一写进 Hockney <code>&alpha;-&beta;</code> 模型（为与下方交互实验室 <code>Calc 8</code> 及全站基准精确对齐，SHARP/NVLS 在网归约统一取解析常数 <code>2&alpha;_sw = 4.0 &mu;s</code>、<code>&eta;_sharp = 0.90</code>，Tree 带宽系数 <code>&eta;_tree = 0.85</code>）：</p>',

    '<div class="formula-card">',
    '  <div class="formula-header"><span>Hockney α-β 集合通信方程、BusBW 与 Ring/Tree 精确交叉点 M*（Calc 8 核心）</span><span class="formula-tag">HOCKNEY α-β · A5</span></div>',
    '  <div class="formula-expr">' +
    '① Ring AllReduce： T_ring  = 2(N - 1)·α + 2·((N - 1)/N)·(M / B_uni)\n' +
    '② Tree AllReduce： T_tree  = 2·ceil(log2 N)·α + 2·M / (B_uni · η_tree)   (η_tree = 0.85)\n' +
    '③ SHARP / NVLS：   T_sharp = 2·α_sw + M / (B_uni · η_sharp)              (2α_sw = 4.0 μs, η_sharp = 0.90)\n' +
    '④ 交叉点消息体积： M* = B_uni · α · [N - 1 - ceil(log2 N)] / [1/η_tree - (N - 1)/N]\n' +
    '⑤ 总线带宽换算：   AlgBW = M / T  |  BusBW_AR = 2·((N - 1)/N)·AlgBW  |  BusBW_RS/AG/A2A = ((N - 1)/N)·AlgBW\n' +
    '⑥ All-to-All &amp; SM 税重叠：T_a2a = α_bk + (M · f_inter) / (B_uni · η_bk),  f_inter = max(0, 1 - G_node / N)\n' +
    '↳ 重叠单步耗时：T_step = max(T_comp / (1 - tax_SM), T_a2a)' +
    '</div>',
    '  <dl class="formula-legend">',
    '    <div><dt>N / M</dt><dd>参与集合通信的 GPU 卡数与单卡张量消息体积（单位 MB 或 GB）</dd></div>',
    '    <div><dt>B_uni / α</dt><dd>单卡单向物理带宽（如 NVLink 4: 450, NVLink 5: 900, NVLink 6: 1500, IB NDR: 50 GB/s）与单跳延迟</dd></div>',
    '    <div><dt>M*</dt><dd>Ring 与 Tree 的精确延迟交叉点：M &lt; M* 选 Tree 压跳数，M &gt; M* 选 Ring 压满带宽</dd></div>',
    '    <div><dt>tax_SM / f_inter</dt><dd>通信核占用 SM 比例（DeepEP IBGDA 0%，UCCL-EP 2%，NCCL 15%）与跨节点流量占比</dd></div>',
    '  </dl>',
    '  <p class="formula-intuition"><strong>数量级洞察：</strong>观察 <code>M*</code> 公式的分子 <code>B_uni &middot; &alpha; &middot; (N &minus; 1 &minus; log2 N)</code>——随着互联带宽 <code>B_uni</code> 和规模 <code>N</code> 暴涨，交叉点 <code>M*</code> 急速右移！在 8 卡 NVLink 4 上 <code>M*</code> 仅 <strong><code>8.96 MB</code></strong>，在 64 卡 IB NDR 上扩至 <strong><code>74.18 MB</code></strong>，而在 72 卡 GB200 NVL72 上竟然高达 <strong><code>363.10 MB</code></strong>（Vera Rubin NVLink 6 更达 <strong><code>504.31 MB</code></strong>）——这意味着在超节点机柜里，几乎所有中小梯度桶都应走 Tree 或直接走 NVLS，再盲目锁死 Ring 就是白白浪费数倍延迟！</p>',
    '</div>',

    '<figure class="diagram-figure">',
    '  <div class="diagram-scroll">',
    '    <svg class="tech-diagram" viewBox="0 0 760 396" role="img" aria-label="图 A5-2：NCCL Ring、Double Binary Tree 与 NVLS/SHARP 数据流对比及 64 卡 IB NDR 交叉点 M*=74.18 MB 延迟曲线">',
    '      <defs>',
    '        <marker id="a5-d2-arrow-solid" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-ink)" />',
    '        </marker>',
    '      </defs>',
    '      <rect x="0" y="0" width="760" height="396" rx="6" fill="var(--diag-bg)" />',
    '      <text x="380" y="25" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="700">NCCL 三大归约拓扑数据流（上）与 64 卡 IB NDR 400G 交叉点 M* = 74.18 MB 曲线（下）</text>',

    '      <!-- Top 3 topology mini-cards -->',
    '      <!-- Ring -->',
    '      <rect x="20" y="40" width="226" height="128" rx="7" fill="var(--diag-coral)" stroke="var(--diag-coral-stroke)" stroke-width="1.3" />',
    '      <text x="133" y="61" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">1. Ring 环（2(N−1) 跳）</text>',
    '      <circle cx="88" cy="90" r="12" fill="var(--diag-bg)" stroke="var(--diag-coral-stroke)" stroke-width="1.3" />',
    '      <text x="88" y="94" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="600">G0</text>',
    '      <circle cx="178" cy="90" r="12" fill="var(--diag-bg)" stroke="var(--diag-coral-stroke)" stroke-width="1.3" />',
    '      <text x="178" y="94" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="600">G1</text>',
    '      <circle cx="178" cy="128" r="12" fill="var(--diag-bg)" stroke="var(--diag-coral-stroke)" stroke-width="1.3" />',
    '      <text x="178" y="132" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="600">G2</text>',
    '      <circle cx="88" cy="128" r="12" fill="var(--diag-bg)" stroke="var(--diag-coral-stroke)" stroke-width="1.3" />',
    '      <text x="88" y="132" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="600">G3</text>',
    '      <line x1="100" y1="90" x2="163" y2="90" stroke="var(--diag-ink)" stroke-width="1.5" marker-end="url(#a5-d2-arrow-solid)" />',
    '      <line x1="178" y1="102" x2="178" y2="113" stroke="var(--diag-ink)" stroke-width="1.5" marker-end="url(#a5-d2-arrow-solid)" />',
    '      <line x1="166" y1="128" x2="103" y2="128" stroke="var(--diag-ink)" stroke-width="1.5" marker-end="url(#a5-d2-arrow-solid)" />',
    '      <line x1="88" y1="116" x2="88" y2="105" stroke="var(--diag-ink)" stroke-width="1.5" marker-end="url(#a5-d2-arrow-solid)" />',
    '      <text x="133" y="160" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">大消息满载 · 小消息跳数爆炸</text>',

    '      <!-- Tree -->',
    '      <rect x="267" y="40" width="226" height="128" rx="7" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.3" />',
    '      <text x="380" y="61" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">2. 双二叉树（2·log₂N 跳）</text>',
    '      <circle cx="380" cy="88" r="13" fill="var(--diag-bg)" stroke="var(--diag-blue-stroke)" stroke-width="1.3" />',
    '      <text x="380" y="92" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="600">R</text>',
    '      <circle cx="322" cy="130" r="13" fill="var(--diag-bg)" stroke="var(--diag-blue-stroke)" stroke-width="1.3" />',
    '      <text x="322" y="134" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="600">L</text>',
    '      <circle cx="438" cy="130" r="13" fill="var(--diag-bg)" stroke="var(--diag-blue-stroke)" stroke-width="1.3" />',
    '      <text x="438" y="134" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="600">R</text>',
    '      <line x1="333" y1="121" x2="368" y2="96" stroke="var(--diag-ink)" stroke-width="1.5" marker-end="url(#a5-d2-arrow-solid)" />',
    '      <line x1="427" y1="121" x2="392" y2="96" stroke="var(--diag-ink)" stroke-width="1.5" marker-end="url(#a5-d2-arrow-solid)" />',
    '      <text x="380" y="160" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">1 MB 快 Ring 6.25× (η=0.85)</text>',

    '      <!-- SHARP / NVLS -->',
    '      <rect x="514" y="40" width="226" height="128" rx="7" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.3" />',
    '      <text x="627" y="61" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">3. NVLS / SHARPv4 在网归约</text>',
    '      <rect x="564" y="76" width="126" height="28" rx="4" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.2" />',
    '      <text x="627" y="95" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">Switch ALU 归约</text>',
    '      <circle cx="552" cy="130" r="12" fill="var(--diag-bg)" stroke="var(--diag-green-stroke)" stroke-width="1.3" />',
    '      <text x="552" y="134" text-anchor="middle" fill="var(--diag-ink)" font-size="12">G0</text>',
    '      <circle cx="627" cy="130" r="12" fill="var(--diag-bg)" stroke="var(--diag-green-stroke)" stroke-width="1.3" />',
    '      <text x="627" y="134" text-anchor="middle" fill="var(--diag-ink)" font-size="12">G1</text>',
    '      <circle cx="702" cy="130" r="12" fill="var(--diag-bg)" stroke="var(--diag-green-stroke)" stroke-width="1.3" />',
    '      <text x="702" y="134" text-anchor="middle" fill="var(--diag-ink)" font-size="12">Gn</text>',
    '      <line x1="562" y1="120" x2="594" y2="106" stroke="var(--diag-ink)" stroke-width="1.4" marker-end="url(#a5-d2-arrow-solid)" />',
    '      <line x1="627" y1="118" x2="627" y2="107" stroke="var(--diag-ink)" stroke-width="1.4" marker-end="url(#a5-d2-arrow-solid)" />',
    '      <line x1="692" y1="120" x2="660" y2="106" stroke="var(--diag-ink)" stroke-width="1.4" marker-end="url(#a5-d2-arrow-solid)" />',
    '      <text x="627" y="160" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">单程 1× 流量 · 162 / 26.2 μs</text>',

    '      <!-- Bottom Chart: 64-GPU IB NDR 400G Latency Crossover (log-like schematic) -->',
    '      <rect x="20" y="182" width="720" height="200" rx="8" fill="var(--diag-slate)" stroke="var(--diag-slate-stroke)" stroke-width="1.3" />',
    '      <text x="380" y="203" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">64 卡 InfiniBand NDR 400G（8B &amp; 8C）：有效总线带宽 BusBW 随消息体积跨越 M* = 74.18 MB</text>',

    '      <!-- Axes: x in [86, 706], y in [220, 336] (BusBW 0..95 GB/s) -->',
    '      <line x1="86" y1="336" x2="706" y2="336" stroke="var(--diag-ink)" stroke-width="1.5" />',
    '      <line x1="86" y1="220" x2="86" y2="336" stroke="var(--diag-ink)" stroke-width="1.5" />',
    '      <text x="78" y="226" text-anchor="end" fill="var(--diag-ink-muted)" font-size="12">90 GB/s</text>',
    '      <text x="78" y="278" text-anchor="end" fill="var(--diag-ink-muted)" font-size="12">45 GB/s</text>',
    '      <text x="78" y="338" text-anchor="end" fill="var(--diag-ink-muted)" font-size="12">0</text>',

    '      <!-- Vertical M* line at x=460 -->',
    '      <line x1="460" y1="220" x2="460" y2="336" stroke="var(--diag-amber-stroke)" stroke-width="1.6" stroke-dasharray="5,4" />',
    '      <text x="474" y="256" text-anchor="start" fill="var(--diag-ink)" font-size="12" font-weight="700">交叉点 M* = 74.18 MB</text>',

    '      <!-- X axis ticks -->',
    '      <text x="120" y="354" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">1 MB (8B)</text>',
    '      <text x="290" y="354" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">16 MB</text>',
    '      <text x="460" y="354" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">74.2 MB</text>',
    '      <text x="660" y="354" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">256 MB (8C)</text>',

    '      <!-- SHARP curve: 1MB 75.1 (y=244) -> 256MB 88.5 (y=227) -->',
    '      <polyline points="120,244 290,231 460,228 660,227" fill="none" stroke="var(--diag-green-stroke)" stroke-width="2.5" />',
    '      <circle cx="120" cy="244" r="4" fill="var(--diag-green-stroke)" />',
    '      <circle cx="660" cy="227" r="4" fill="var(--diag-green-stroke)" />',

    '      <!-- Tree curve: 1MB 18.4 (y=313) -> 16MB 38.5 (y=289) -> 74.2MB 41.2 (y=285) -> 256MB 41.6 (y=285) -->',
    '      <polyline points="120,313 290,289 460,285 660,285" fill="none" stroke="var(--diag-blue-stroke)" stroke-width="2.5" />',
    '      <circle cx="120" cy="313" r="4" fill="var(--diag-blue-stroke)" />',

    '      <!-- Ring curve: 1MB 2.9 (y=332) -> 16MB 24.8 (y=305) -> 74.2MB 41.2 (y=285) -> 256MB 47.1 (y=278) -->',
    '      <polyline points="120,332 290,305 460,285 660,278" fill="none" stroke="var(--diag-coral-stroke)" stroke-width="2.5" />',
    '      <circle cx="460" cy="285" r="4.5" fill="var(--diag-amber-stroke)" />',
    '      <circle cx="660" cy="278" r="4" fill="var(--diag-coral-stroke)" />',

    '      <!-- Value callouts -->',
    '      <text x="248" y="253" text-anchor="start" fill="var(--diag-ink)" font-size="12" font-weight="600">SHARP: 75.1→88.5 GB/s</text>',
    '      <text x="126" y="277" text-anchor="start" fill="var(--diag-ink)" font-size="12">M&lt;M*: Tree 胜 (18.4 vs 2.9)</text>',
    '      <text x="474" y="314" text-anchor="start" fill="var(--diag-ink)" font-size="12" font-weight="600">M&gt;M*: Ring 胜 (47.1 vs 41.6)</text>',

    '      <!-- Legend -->',
    '      <line x1="120" y1="371" x2="146" y2="371" stroke="var(--diag-green-stroke)" stroke-width="2.5" />',
    '      <text x="152" y="375" fill="var(--diag-ink)" font-size="12">SHARPv4 (26.2 / 5,692.9 μs)</text>',
    '      <line x1="346" y1="371" x2="372" y2="371" stroke="var(--diag-blue-stroke)" stroke-width="2.5" />',
    '      <text x="378" y="375" fill="var(--diag-ink)" font-size="12">Tree (107.1 / 12,107.1 μs)</text>',
    '      <line x1="554" y1="371" x2="580" y2="371" stroke="var(--diag-coral-stroke)" stroke-width="2.5" />',
    '      <text x="586" y="375" fill="var(--diag-ink)" font-size="12">Ring (669.4 / 10,710.0 μs)</text>',
    '    </svg>',
    '  </div>',
    '  <figcaption class="diagram-caption">图 A5-2：Ring、双二叉树与 NVLS/SHARPv4 的归约拓扑对照（上），以及 64 卡 IB NDR 400G 下 BusBW 跨越交叉点 M* = 74.18 MB 的实测规律（下）。</figcaption>',
    '</figure>',

    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr><th scope="col">黄金向量</th><th scope="col">拓扑与消息配置（<code>Calc 8</code>）</th><th scope="col" class="num">Ring 延迟 / BusBW</th><th scope="col" class="num">Tree 延迟 / BusBW</th><th scope="col" class="num">NVLS / SHARP (2&alpha;_sw=4&mu;s, &eta;=0.90)</th><th scope="col" class="num">交叉点 M*</th></tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>8A</strong></td><td>AllReduce · <code>N=8</code> · <code>M=64 MB</code> · NVLink 4 (<code>450 GB/s, &alpha;=1.5 &mu;s</code>)</td><td class="num"><strong>269.9 &mu;s</strong><br><small>415.0 GB/s (Alg 237.1)</small></td><td class="num">343.6 &mu;s<br><small>325.9 GB/s</small></td><td class="num"><strong>162.0 &mu;s</strong><br><small>691.3 GB/s</small></td><td class="num"><strong>8.96 MB</strong></td></tr>',
    '      <tr><td><strong>8B</strong></td><td>AllReduce · <code>N=64</code> · <code>M=1 MB</code> · IB NDR 400G (<code>50 GB/s, &alpha;=5.0 &mu;s</code>)</td><td class="num">669.4 &mu;s<br><small>2.9 GB/s</small></td><td class="num"><strong>107.1 &mu;s (6.25&times;!)</strong><br><small>18.4 GB/s</small></td><td class="num"><strong>26.2 &mu;s</strong><br><small>75.1 GB/s</small></td><td class="num"><strong>74.18 MB</strong></td></tr>',
    '      <tr><td><strong>8C</strong></td><td>AllReduce · <code>N=64</code> · <code>M=256 MB</code> · IB NDR 400G (<code>50 GB/s, &alpha;=5.0 &mu;s</code>)</td><td class="num"><strong>10,710.0 &mu;s</strong><br><small>47.1 GB/s (胜 Tree)</small></td><td class="num">12,107.1 &mu;s<br><small>41.6 GB/s</small></td><td class="num"><strong>5,692.9 &mu;s</strong><br><small>88.5 GB/s</small></td><td class="num"><strong>74.18 MB</strong></td></tr>',
    '      <tr><td><strong>8D</strong></td><td>AllReduce · <code>N=72</code> · <code>M=64 MB</code> · NVLink 5 NVL72 (<code>900 GB/s, &alpha;=1.2 &mu;s</code>)</td><td class="num">310.6 &mu;s<br><small>406.3 GB/s</small></td><td class="num">184.1 &mu;s<br><small>685.5 GB/s</small></td><td class="num"><strong>83.0 &mu;s</strong><br><small><strong>1,520.5 GB/s</strong></small></td><td class="num"><strong>363.10 MB</strong></td></tr>',
    '      <tr><td><strong>8D-Rubin</strong></td><td>AllReduce · <code>N=72</code> · <code>M=64 MB</code> · NVLink 6 NVL72 (<code>1,500 GB/s, &alpha;=1.0 &mu;s</code>)</td><td class="num">226.1 &mu;s<br><small>558.1 GB/s</small></td><td class="num">114.4 &mu;s<br><small>1,103.4 GB/s</small></td><td class="num"><strong>51.4 &mu;s</strong><br><small>2,455.3 GB/s</small></td><td class="num"><strong>504.31 MB</strong></td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',

    '<div class="lab-mount" data-lab="calc-8"></div>',

    '<h2 id="a5-ep-transports">三、MoE All-to-All 高速传输协议栈：DeepEP IBGDA vs UCCL-Tran / UCCL-EP</h2>',
    '<p>传统 NCCL 是为“稠密梯度、统一大小、MB–GB 级 AllReduce/ReduceScatter”而生的杰作；可一旦进入 <a class="cross-link" href="#a4">A4</a> 的 <strong>Wide-EP MoE 推理（EP64–EP320）</strong> 或 <a class="cross-link" href="#b2">B2</a> 的 DeepSeek-V3 DualPipe 训练，通信载荷变成了<strong>每个 Token 仅数 KB、路由目标动态不均、要求亚百微秒往返且必须与 Attention/MLP 零干扰重叠的稀疏 All-to-All</strong>。在这个新战场，标准 NCCL 同时撞上三道死墙：① <code>15%</code> SM 占用税把并发计算生生拖慢 <code>+17.6%</code>；② CPU Proxy 线程轮询引入 <code>~22 &mu;s</code> 固定软件启动延迟；③ 静态单路径 QP 映射到 RoCEv2 时在 ECMP 哈希下雪崩至 <code>174.3 &mu;s</code>。2025–2026 年，业界给出了两条针锋相对的破局架构——<strong>DeepEP（NVSHMEM / IBGDA）</strong>与 <strong>UCCL-Tran / UCCL-EP</strong>。</p>',

    '<h3 id="a5-deepep-ibgda">1. DeepEP + NVSHMEM / IBGDA：让 GPU Warp 直接按响网卡门铃</h3>',
    '<p>DeepSeek 开源的 <strong>DeepEP</strong>（<code>github.com/deepseek-ai/DeepEP</code>）在 InfiniBand 与支持 <strong>GPUDirect Async（IBGDA）</strong> 的 Mellanox ConnectX 网卡上，彻底剪掉了 Host CPU 代理线程：发送端 GPU 线程直接在片上构造 RDMA WQE（Work Queue Element）并经 PCIe MMIO 写入网卡硬件<strong>门铃寄存器（Doorbell Register）</strong>，随后立即返回计算；接收端借助无锁到达计数 Hook 感知微批落地。根据阶段特征，DeepEP 拆出两套独立内核：</p>',
    '<ul>',
    '  <li><strong>Normal 高吞吐内核（用于 Prefill / 训练）</strong>：先在节点内经 NVLink 把发往同一远端节点的 Token 汇聚去重，再经 RDMA 批量转发，将每条跨机消息上限压低到节点级路由数，最大化双层带宽利用率。</li>',
    '  <li><strong>Low-Latency 纯 RDMA 低延迟内核（用于 Wide-EP Decode）</strong>：直接由 GPU Warp 发起非阻塞 <strong>IBGDA</strong> 点对点 RDMA Write，Dispatch 载荷原生压成 <strong>FP8</strong>（跨机字节减半），Combine 切回 <strong>BF16</strong> 保障 MoE 路由加权精度；占用 SM 趋近于 <strong><code>0%</code></strong>（实测黄金向量 <code>8E</code> 中 64 卡 <code>3.84 MB</code> All-to-All 仅 <strong><code>87.5 &mu;s</code></strong>，重叠 <code>500 &mu;s</code> 计算步总耗时纹丝不动保持 <strong><code>500.0 &mu;s (+0.0%)</code></strong>！）。</li>',
    '</ul>',

    '<h3 id="a5-uccl-ep">2. UCCL-Tran（OSDI 2026）与 UCCL-EP：去硬件锁定的无锁 GPU→CPU FIFO + 256-QP 多路径</h3>',
    '<p>IBGDA 虽然极致，却有一个致命的部署软肋：它强绑定特定厂商（NVIDIA ConnectX）的闭源硬件门铃与内核驱动支持——在 AWS EFA、Broadcom Thor、AMD Pensando 或各类公有云虚拟化 RoCEv2 网卡上，IBGDA 往往根本不可用！UC Berkeley 团队提出的 <strong>UCCL-Tran</strong>（OSDI 2026，<code>arXiv:2504.17307</code>）及其 2025 年 10 月发布的 MoE 专用落地方案 <strong>UCCL-EP</strong>（<code>uccl-project.github.io/posts/uccl-ep/</code>），用精巧的软硬件协同思路给出了<strong>跨厂商零依赖（Vendor-Neutral）的 DeepEP 原位平替</strong>：</p>',
    '<ul>',
    '  <li><strong>控制面卸载至主机 CPU + 无锁 128-bit <code>TransferCmd</code> 环形 FIFO</strong>：UCCL-EP 不在 GPU SM 里硬跑通信状态机（仅消耗 <strong><code>~2%</code> SM 税</strong>，远低于 NCCL 的 <code>15%</code>），而是让 GPU 线程通过极轻量的 <strong>128-bit 原子指令</strong>把每个传输请求写入主机固定内存中的无锁环形队列（实测吞吐突破 <strong><code>&gt;50M ops/s</code></strong>），完全由富余的多核主机 CPU 代理线程负责消费与驱网卡。</li>',
    '  <li><strong>32 KB 控制合并（Control Coalescing）与单操作 <code>libibverbs</code> RDMA Write-with-Immediate</strong>：CPU 代理自动将同一目标节点的多条小专家令牌合并至 <code>32 KB</code> 粒度，并通过标准开放的 <strong><code>libibverbs</code></strong> 接口发射 <strong>1-op RDMA Write-with-Immediate</strong>（数据直抵远端 GPU HBM，同时用 32-bit Immediate 字段携带完成通知信号，避免额外一次 RDMA 通知写）。</li>',
    '  <li><strong>256-QP 多路径喷洒（256-QP Multipathing）对抗以太网 ECMP 碰撞</strong>：在标准 RoCEv2/EFA 交换机下，UCCL-EP 主动在点对点之间并行打开多达 <strong><code>256</code> 个 RDMA QP</strong> 并做动态拥塞选路与包喷洒，凭软件传输层就在普通以太网上打散了大象流哈希极化，将 <code>8E</code> 延迟压至 <strong><code>92.2 &mu;s</code></strong>（仅比原生 IBGDA 慢 <code>4.7 &mu;s</code>，却比标准 NCCL 快 <code>36%</code>、比传统 RoCEv2 ECMP 快近 <strong><code>2&times;</code></strong>！）。</li>',
    '</ul>',
    '<p>深挖两者底层数据面的实现差异更能体会架构权衡的精妙：① 在 <strong>DeepEP Normal 内核</strong>中，假设每个 Token 路由到 <code>k = 8</code> 个专家且受节点受限路由约束最多分布于 <code>M = 4</code> 个节点，同一节点内的 8 张 GPU 先经 <code>450–900 GB/s</code> 高速 NVLink 完成局部汇总，把发往同一目标远端节点的重复令牌合并成单一副本发送，使跨机 RDMA 流量直接砍掉 <code>(k &minus; M)/k = 50%</code>；而在 <strong>Low-Latency Decode 内核</strong>中，DeepEP 预先在 NVSHMEM 对称堆（Symmetric Heap）上开辟双缓冲收发槽，将每个 Token 的 <code>FP8</code> 激活与对应 <code>1&times;128</code> 块缩放因子紧凑打包成单条连续消息直接经 IBGDA 推送到目标专家槽，接收端在硬件原子计数达标后零拷贝送入 Grouped GEMM。② <strong>UCCL-Tran（OSDI 2026）</strong>则从更宏大的系统演进视角指出：把拥塞控制、多路径喷洒与丢包恢复全部硬编码焊死在昂贵网卡 ASIC 固件里的旧模式，迭代周期动辄 3–5 年，根本追不上大模型通信模式的半年一变！将“数据面零拷贝 DMA（继续走 GPUDirect RDMA 直达 GPU HBM）”与“控制面可编程传输引擎（运行在每台 AI 服务器普遍闲置的 64–128 核主机 CPU 上）”彻底分离，既通过 <code>128-bit</code> 无锁环形 FIFO 与 <code>32 KB</code> 批量合并摊薄了 PCIe 交互延迟，又能让工程师以纯软件迭代速度在任意厂商网卡（ConnectX / EFA / Broadcom / Pensando）上第一时间部署最新的多路径拥塞控制算法。</p>',
    '<p>在生产上调优 DeepEP / NVSHMEM 低延迟内核时，最容易踩坑的隐藏参数是<strong>对称堆通信缓冲区的显存账本与最坏热点容量</strong>：由于每个物理专家卡必须提前为来自全部 <code>EP</code> 个源卡的最坏情况（所有源卡的 Token 恰好全部路由给本卡）预留静态锁页收发槽，单卡 NVSHMEM 对称堆占用量近似正比于 <code>2 &times; B_max_per_rank &times; H &times; b_comb &times; EP_size</code>（含双缓冲 + BF16 Combine 槽）。以 <code>EP = 320, H = 7,168, BF16 = 2 B</code> 为例，若把单卡最大分发槽 <code>SGLANG_DEEPEP_NUM_MAX_DISPATCH_TOKENS_PER_RANK</code> 盲目拉到 <code>512</code>，光通信暂存区就可能吃掉数 GB 宝贵 HBM 显存，挤压 KV Cache 并发空间；反之若设得过小（如 <code>64</code>），高并发时又被迫把同一批次拆成多次串行 Dispatch 浪费微秒级启动开销。生产最佳实践是将该上限精确对齐到“单卡稳态最大 Decode 批 &divide; 2（DBO 微批）”并预留 <code>1.25&times;</code> 冗余系数，同时借助 DeepSeek-V3 的 <strong>DualPipe</strong> 双向流水或 SGLang TBO 把通信槽与计算流严密错峰。</p>',
    '<p>此外，跨厂商混合集群（例如自建 IB 专区负责预训练、公有云 EFA/RoCEv2 负责弹性推理）正在倒逼通信抽象层走向统一：工程师在设计模型并行层接口时，应将底层的 <code>dispatch_async / combine_async</code> 与上层的 MoE 分组矩阵乘解耦为标准无锁 Hook 契约——机房内 ConnectX 节点热插拔绑定 <strong>DeepEP IBGDA</strong>，云上非 IBGDA 节点零改业务代码无缝切换至 <strong>UCCL-EP</strong>，从而同时守住极致低延迟与多云算力调度弹性。</p>',
    '<div class="compare-grid">',
    '  <div class="compare-col" data-tone="danger">',
    '    <p class="compare-col-title">路径一：Host-Staged Bounce（故障退化态）</p>',
    '    <p>数据路径：GPU HBM &rarr; PCIe &rarr; Host DRAM &rarr; PCIe &rarr; NIC（两次穿越 PCIe 与主机内存带宽墙）。常由 PCIe ACS 未关、NUMA 错配或 GDR 驱动缺失悄悄触发，跨机 BusBW 暴跌 60%+，必须在线上压测阶段一票否决。</p>',
    '  </div>',
    '  <div class="compare-col" data-tone="warn">',
    '    <p class="compare-col-title">路径二：标准 GPUDirect RDMA（NCCL Proxy）</p>',
    '    <p>数据路径直通 GPU HBM &harr; NIC（零主机拷贝），但控制面由 GPU SM 写通道状态 + Host Proxy 轮询发包。对百 MB 大消息 AllReduce 极其高效，但对 KB 级稀疏 MoE All-to-All 付出 <code>~22 &mu;s</code> 启动延迟与 <code>15%</code> SM 占用税。</p>',
    '  </div>',
    '  <div class="compare-col" data-tone="ok">',
    '    <p class="compare-col-title">路径三：IBGDA（DeepEP）vs 轻量无锁卸载（UCCL-EP）</p>',
    '    <p>两者数据面均坚持 GPUDirect RDMA 零拷贝直抵远端 HBM：DeepEP IBGDA 由 GPU Warp 直按 ConnectX 硬件门铃（<code>0%</code> SM 税，<code>87.5 &mu;s</code>）；UCCL-EP 由 GPU 128-bit 无锁入队 + Host CPU 驱动 256-QP <code>libibverbs</code>（<code>2%</code> SM 税，<code>92.2 &mu;s</code>，跨厂商无锁死）。</p>',
    '  </div>',
    '</div>',
    '<p>除 MoE All-to-All 之外，集群级推理中的 <strong>PD 分离点对点 KV 传输引擎（Mooncake Transfer Engine 与 NVIDIA NIXL）</strong> 在底层协议语义上也与传统 NCCL 集合通信存在三项根本分叉：① <strong>动态非对称成员关系（Dynamic Asymmetric Membership）</strong>——训练集群的 NCCL 通信组一旦初始化便静态锁定成员，任一节点扩缩或掉线都会令整个通信器失效；而在 PD 分离与多级 KV 池中，P 节点、D 节点与远端 CPU DRAM 存储节点随时弹性上下线，必须采用基于元数据中心按需建链的零拷贝点对点 RDMA 传输语义；② <strong>非连续分页块的分散聚集与内存区预注册（SGL + Pre-Registered MR）</strong>——PagedAttention 的 KV Cache 物理上散落在成百上千个离散内存页里，若每次传输临时调用 <code>ibv_reg_mr</code> 锁页注册会触发毫秒级内核态开销；Mooncake 与 NIXL 在进程启动时便把整块 KV 显存池与主机 DRAM 池一次性预注册为大页 RDMA Memory Region，热路径上仅把目标页偏移列表打入 RDMA <strong>Scatter-Gather List（SGL）</strong>一次性零拷贝直推；③ <strong>多轨网卡条带化（Multi-Rail Striping）</strong>——当一台 8 卡节点执行单条 <code>2.684 GB</code> 长上下文 KV 迁移时，传输引擎自动将不同层或不同块哈希条带到全部 8 张 400G/800G 网卡并发发射，把有效聚合传输带宽放大至单卡限速的数倍。</p>',

    '<figure class="diagram-figure">',
    '  <div class="diagram-scroll">',
    '    <svg class="tech-diagram" viewBox="0 0 760 376" role="img" aria-label="图 A5-3：DeepEP IBGDA 硬件门铃直通路径与 UCCL-EP 无锁 128-bit FIFO 加 256-QP 多路径架构对比图">',
    '      <defs>',
    '        <marker id="a5-d3-arrow-solid" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-ink)" />',
    '        </marker>',
    '      </defs>',
    '      <rect x="0" y="0" width="760" height="376" rx="6" fill="var(--diag-bg)" />',
    '      <text x="380" y="25" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="700">MoE Wide-EP All-to-All 传输路径解剖：DeepEP IBGDA（上）vs UCCL-EP（下）</text>',

    '      <!-- Track 1: DeepEP IBGDA -->',
    '      <rect x="18" y="42" width="724" height="128" rx="8" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.4" />',
    '      <text x="34" y="65" fill="var(--diag-ink)" font-size="13" font-weight="700">路径 A：DeepEP NVSHMEM / IBGDA（0% SM 税 · α=3.5 μs · 8E=87.5 μs · 强依赖 ConnectX IBGDA）</text>',

    '      <rect x="34" y="80" width="168" height="72" rx="6" fill="var(--diag-bg)" stroke="var(--diag-blue-stroke)" stroke-width="1.2" />',
    '      <text x="118" y="106" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">GPU Dispatch Warp</text>',
    '      <text x="118" y="130" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">直接构造 WQE + FP8 载荷</text>',

    '      <line x1="202" y1="116" x2="262" y2="116" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#a5-d3-arrow-solid)" />',
    '      <text x="232" y="106" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="600">绕过 CPU</text>',

    '      <rect x="266" y="80" width="212" height="72" rx="6" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.3" />',
    '      <text x="372" y="106" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">NIC 硬件 Doorbell MMIO</text>',
    '      <text x="372" y="130" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">IBGDA 零拷贝 RDMA Write</text>',

    '      <line x1="478" y1="116" x2="538" y2="116" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#a5-d3-arrow-solid)" />',
    '      <text x="508" y="106" text-anchor="middle" fill="var(--diag-ink)" font-size="12">IB/RoCE</text>',

    '      <rect x="542" y="80" width="184" height="72" rx="6" fill="var(--diag-bg)" stroke="var(--diag-green-stroke)" stroke-width="1.2" />',
    '      <text x="634" y="106" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">远端 GPU HBM 专家槽</text>',
    '      <text x="634" y="130" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">无锁 Hook → Grouped GEMM</text>',

    '      <!-- Track 2: UCCL-EP -->',
    '      <rect x="18" y="186" width="724" height="136" rx="8" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.4" />',
    '      <text x="34" y="209" fill="var(--diag-ink)" font-size="13" font-weight="700">路径 B：UCCL-EP 跨厂商方案（2% SM 税 · α=6.0 μs · 8E=92.2 μs · 适配云端异构 NIC）</text>',

    '      <rect x="34" y="224" width="144" height="80" rx="6" fill="var(--diag-bg)" stroke="var(--diag-green-stroke)" stroke-width="1.2" />',
    '      <text x="106" y="250" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">GPU 轻量发射器</text>',
    '      <text x="106" y="272" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">128-bit TransferCmd</text>',
    '      <text x="106" y="292" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">&gt;50M ops/s 零阻塞</text>',

    '      <line x1="178" y1="264" x2="206" y2="264" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#a5-d3-arrow-solid)" />',

    '      <rect x="210" y="224" width="152" height="80" rx="6" fill="var(--diag-slate)" stroke="var(--diag-slate-stroke)" stroke-width="1.2" />',
    '      <text x="286" y="250" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">无锁环形 FIFO</text>',
    '      <text x="286" y="272" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">主机 CPU 代理消费</text>',
    '      <text x="286" y="292" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">32 KB 控制合并</text>',

    '      <line x1="362" y1="264" x2="390" y2="264" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#a5-d3-arrow-solid)" />',

    '      <rect x="394" y="224" width="156" height="80" rx="6" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.2" />',
    '      <text x="472" y="250" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">libibverbs 256-QP</text>',
    '      <text x="472" y="272" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">多路径打散 ECMP</text>',
    '      <text x="472" y="292" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">1-op Write-with-Imm</text>',

    '      <line x1="550" y1="264" x2="578" y2="264" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#a5-d3-arrow-solid)" />',

    '      <rect x="582" y="224" width="144" height="80" rx="6" fill="var(--diag-bg)" stroke="var(--diag-green-stroke)" stroke-width="1.2" />',
    '      <text x="654" y="250" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">远端 HBM + Imm</text>',
    '      <text x="654" y="272" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">支持 EFA / Broadcom</text>',
    '      <text x="654" y="292" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">原位平替 DeepEP API</text>',

    '      <!-- Bottom Comparison Footer -->',
    '      <rect x="18" y="334" width="724" height="30" rx="5" fill="var(--diag-coral)" stroke="var(--diag-coral-stroke)" stroke-width="1.1" />',
    '      <text x="380" y="354" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">反面对照（8E）：标准 NCCL 15% SM 税 → 125.4 μs（重叠 500 μs 计算实慢 +17.6%）；RoCEv2 ECMP 碰撞 → 174.3 μs</text>',
    '    </svg>',
    '  </div>',
    '  <figcaption class="diagram-caption">图 A5-3：DeepEP IBGDA 硬件门铃直通与 UCCL-EP 无锁 128-bit GPU→CPU FIFO + libibverbs 256-QP 架构对比及 8E 延迟锚点。</figcaption>',
    '</figure>',

    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr><th scope="col">传输后端（黄金向量 <code>8E</code>：64 卡 3.84 MB, <code>f_inter=87.5%</code>）</th><th scope="col" class="num">&alpha; (&mu;s)</th><th scope="col" class="num">&eta;</th><th scope="col" class="num">SM 占用税</th><th scope="col" class="num">精确 T_a2a</th><th scope="col" class="num">重叠 T_comp=100 &mu;s</th><th scope="col" class="num">重叠 T_comp=500 &mu;s</th></tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>DeepEP IBGDA</strong>（NVSHMEM 纯 RDMA 门铃直通）</td><td class="num">3.5</td><td class="num">0.80</td><td class="num"><strong>0%</strong></td><td class="num"><strong>87.5 &mu;s</strong></td><td class="num">100.0 &mu;s (+0.0%)</td><td class="num"><strong>500.0 &mu;s (+0.0%)</strong></td></tr>',
    '      <tr><td><strong>UCCL-EP</strong>（GPU&rarr;CPU 128b FIFO + 256-QP 多路径）</td><td class="num">6.0</td><td class="num">0.78</td><td class="num"><strong>2%</strong></td><td class="num"><strong>92.2 &mu;s</strong></td><td class="num">102.0 &mu;s (+2.0%)</td><td class="num"><strong>510.2 &mu;s (+2.0%)</strong></td></tr>',
    '      <tr><td><strong>标准 NCCL All-to-All</strong>（传统 Proxy + SM 驱动）</td><td class="num">22.0</td><td class="num">0.65</td><td class="num"><strong>15%</strong></td><td class="num"><strong>125.4 &mu;s</strong></td><td class="num">125.4 &mu;s (+25.4%)</td><td class="num"><strong>588.2 &mu;s (+17.6%!)</strong></td></tr>',
    '      <tr><td><strong>RoCEv2 ECMP 碰撞态</strong>（静态五元组哈希极化）</td><td class="num">25.0</td><td class="num">0.45</td><td class="num">15%</td><td class="num"><strong>174.3 &mu;s</strong></td><td class="num">174.3 &mu;s (+74.3%)</td><td class="num">588.2 &mu;s (+17.6%)</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',

    '<h3 id="a5-code-stack">3. 生产级调优脚本、无锁 FIFO 内核与 Hockney SM 税分析工具</h3>',
    '<div class="code-tabs" data-code-tabs>',
    '  <div class="code-tablist" role="tablist" aria-label="Rail-Optimized NCCL 生产环境脚本与 RoCEv2/UEC 1.1 策略对照">',
    '    <button type="button" role="tab" aria-selected="true">Rail-Optimized NCCL 调优与诊断 (bash)</button>',
    '    <button type="button" role="tab" aria-selected="false">RoCEv2 vs Spectrum-X / UEC 1.1 策略 (yaml)</button>',
    '  </div>',
    '  <div class="code-tab-panel" role="tabpanel">',
    '    <pre class="code-block" data-title="nccl-rail-opt-prod.sh"><code data-lang="bash">#!/usr/bin/env bash\n' +
    '# 64-1024 卡 IB NDR/XDR Rail-Optimized 生产通信基线与拓扑诊断脚本\n' +
    'set -euo pipefail\n' +
    '\n' +
    '# 1. 强制 8 轨独立网卡绑定，严禁 GPU 跨 NUMA/PCIe Root 绕道主机内存\n' +
    'export NCCL_IB_HCA="mlx5_0,mlx5_1,mlx5_2,mlx5_3,mlx5_4,mlx5_5,mlx5_6,mlx5_7"\n' +
    'export NCCL_NET_GDR_LEVEL=5              # PIX/PXB 直通 PCIe Switch 零 Host 拷贝\n' +
    'export NCCL_IB_QPS_PER_CONNECTION=4      # 提升跨机 QP 并发度缓解单队列争用\n' +
    'export NCCL_IB_SPLIT_DATA_ON_QPS=1       # 大消息切分至多 QP 增强路径多样性\n' +
    'export NCCL_CROSS_NIC=1                  # 允许跨轨动态负载均衡\n' +
    '\n' +
    '# 2. 开启 NVSwitch 多播 (NVLS)、IB SHARPv4 (CollNet) 与跨 DC PAT 算法\n' +
    'export NCCL_NVLS_ENABLE=1\n' +
    'export NCCL_COLLNET_ENABLE=1\n' +
    'export NCCL_ALGO="NVLS,NVLSTree,CollNet,Tree,Ring,PAT"\n' +
    'export NCCL_PROTO="LL,LL128,Simple"\n' +
    'export NCCL_IB_TIMEOUT=22\n' +
    'export NCCL_IB_RETRY_CNT=7\n' +
    '\n' +
    '# 3. 为 A6 故障排查常驻开启 PyTorch NCCL Flight Recorder 环形轨迹\n' +
    'export TORCH_NCCL_TRACE_BUFFER_SIZE=2000\n' +
    'export TORCH_NCCL_DUMP_ON_TIMEOUT=1\n' +
    '\n' +
    '# 4. 上线前硬件拓扑红线校验：检查 PCIe ACS 是否关闭（ACS 开启会扼杀 P2P/GDR）\n' +
    'echo "[CHECK] Inspecting PCIe ACS status on root/switch ports..."\n' +
    'lspci -vvv 2&gt;/dev/null | grep -E "ACSCtl:.*SrcValid\\+" &amp;&amp; \\\n' +
    '  echo "[WARN] PCIe ACS enabled! Disable ACS in BIOS/OS to restore full GDR BusBW." || \\\n' +
    '  echo "[OK] PCIe ACS disabled on P2P paths."\n' +
    '\n' +
    '# 5. 用 nccl-tests 阶梯压测验证 1 MB (Tree 优) 到 256 MB (Ring/SHARP 优) BusBW\n' +
    'mpirun --allow-run-as-root -np 64 -N 8 \\\n' +
    '  /opt/nccl-tests/build/all_reduce_perf \\\n' +
    '  -b 1M -e 256M -f 2 -g 1 -d bf16 -w 10 -n 50</code></pre>',
    '  </div>',
    '  <div class="code-tab-panel" role="tabpanel" hidden>',
    '    <pre class="code-block" data-title="rocev2-vs-uec11-fabric.yaml"><code data-lang="yaml"># Scale-Out 以太网传输配置对照：传统 RoCEv2 (防死锁极限调优) vs UEC 1.1 / Spectrum-X800\n' +
    'fabric_profiles:\n' +
    '  legacy_rocev2_400g:\n' +
    '    routing: "static_ecmp_5tuple"\n' +
    '    expected_ecmp_penalty: 0.55\n' +
    '    flow_control:\n' +
    '      pfc_enabled: true\n' +
    '      pfc_priority_class: 3\n' +
    '      pfc_watchdog_detect_ms: 200      # 防止 PFC Pause Storm 拖死整集群\n' +
    '      pfc_watchdog_restore_ms: 400\n' +
    '    dcqcn:\n' +
    '      ecn_kmin_kb: 150                 # 必须远早于 PFC XOFF 水位触发降速\n' +
    '      ecn_kmax_kb: 600\n' +
    '      ecn_pmax: 0.20\n' +
    '      cnp_dscp: 48\n' +
    '    ep_mitigation:\n' +
    '      backend: "uccl_ep_256qp"         # 用 256 条并行 QP 在软件层强行打散大象流\n' +
    '\n' +
    '  modern_uec_1_1_or_spectrum_x800:\n' +
    '    spec_version: "UEC-1.1-2026-10"\n' +
    '    transport: "UET_RODS_OOO"          # 原生支持目标端乱序落盘与选择性重传\n' +
    '    multipath:\n' +
    '      mode: "per_packet_entropy_spraying"\n' +
    '      entropy_buckets: 1024\n' +
    '      expected_ecmp_penalty: 0.92      # 消除 ECMP 碰撞，逼近物理线速\n' +
    '    congestion_control:\n' +
    '      pfc_enabled: false               # 彻底淘汰易死锁的无损 PFC 暂停帧！\n' +
    '      primary: "nscc_rtt_telemetry"    # 基于微秒级 RTT 与带内遥测的发送端控速\n' +
    '      incast_guard: "rccc_credit"      # 接收端信用制防止多对一 All-to-All Incast\n' +
    '    ep_backend:\n' +
    '      prefer: "deepep_ibgda_if_connectx"\n' +
    '      fallback: "uccl_ep_lockfree_fifo"</code></pre>',
    '  </div>',
    '</div>',

    '<div class="code-tabs" data-code-tabs>',
    '  <div class="code-tablist" role="tablist" aria-label="MoE All-to-All 异步重叠挂钩与 UCCL 无锁 128-bit FIFO 设备核">',
    '    <button type="button" role="tab" aria-selected="true">Async All-to-All 双流重叠 (python)</button>',
    '    <button type="button" role="tab" aria-selected="false">UCCL-EP 128-bit 无锁 FIFO 内核 (cuda)</button>',
    '  </div>',
    '  <div class="code-tab-panel" role="tabpanel">',
    '    <pre class="code-block" data-title="ep-alltoall-overlap-hook.py"><code data-lang="python"># MoE Wide-EP 双流异步 All-to-All 重叠骨架（统一封装 DeepEP / UCCL-EP / PyTorch）\n' +
    'import torch\n' +
    'import torch.distributed as dist\n' +
    '\n' +
    'class EPAsyncTransport:\n' +
    '    def __init__(self, ep_group, backend="deepep"):\n' +
    '        self.ep_group = ep_group\n' +
    '        self.backend = backend  # "deepep" | "uccl_ep" | "nccl_fallback"\n' +
    '        self.comm_stream = torch.cuda.Stream(priority=-1)\n' +
    '\n' +
    '    def dispatch_async_fp8(self, x_bf16, send_splits, recv_splits):\n' +
    '        # Dispatch 前将激活量化为 FP8，直接把跨机 All-to-All 通信字节砍半\n' +
    '        x_fp8 = x_bf16.to(torch.float8_e4m3fn)\n' +
    '        recv_buf = torch.empty(\n' +
    '            (sum(recv_splits), x_bf16.shape[-1]),\n' +
    '            dtype=torch.float8_e4m3fn,\n' +
    '            device=x_bf16.device,\n' +
    '        )\n' +
    '        ready_event = torch.cuda.Event()\n' +
    '        ready_event.record(torch.cuda.current_stream())\n' +
    '        with torch.cuda.stream(self.comm_stream):\n' +
    '            self.comm_stream.wait_event(ready_event)\n' +
    '            work = dist.all_to_all_single(\n' +
    '                recv_buf, x_fp8,\n' +
    '                output_split_sizes=recv_splits,\n' +
    '                input_split_sizes=send_splits,\n' +
    '                group=self.ep_group, async_op=True,\n' +
    '            )\n' +
    '        return recv_buf, work\n' +
    '\n' +
    '    def combine_async_bf16(self, expert_out_bf16, send_splits, recv_splits):\n' +
    '        # Combine 保持 BF16 高精度，防止多专家路由加权求和累积舍入漂移\n' +
    '        out_buf = torch.empty(\n' +
    '            (sum(recv_splits), expert_out_bf16.shape[-1]),\n' +
    '            dtype=torch.bfloat16, device=expert_out_bf16.device,\n' +
    '        )\n' +
    '        work = dist.all_to_all_single(\n' +
    '            out_buf, expert_out_bf16,\n' +
    '            output_split_sizes=recv_splits,\n' +
    '            input_split_sizes=send_splits,\n' +
    '            group=self.ep_group, async_op=True,\n' +
    '        )\n' +
    '        return out_buf, work</code></pre>',
    '  </div>',
    '  <div class="code-tab-panel" role="tabpanel" hidden>',
    '    <pre class="code-block" data-title="uccl-lockfree-fifo-cmd.cu"><code data-lang="cuda">// UCCL-EP 架构原型：GPU 侧无锁 128-bit TransferCmd 环形队列写入（&gt;50M ops/s）\n' +
    '#include &lt;cuda_runtime.h&gt;\n' +
    '#include &lt;stdint.h&gt;\n' +
    '\n' +
    'struct alignas(16) TransferCmd {\n' +
    '    uint64_t src_dst_packed;  // 低 40b 本地偏移 | 高 24b 目标 Rank + QP 路由槽\n' +
    '    uint32_t bytes_and_flags; // 传输字节数（CPU 代理按 32 KB 粒度合并）\n' +
    '    uint32_t imm_seq_token;   // 随 1-op RDMA Write-with-Immediate 下发的完成号\n' +
    '};\n' +
    '\n' +
    'struct alignas(64) HostProxyRing {\n' +
    '    TransferCmd* slots;       // 映射在 Pinned Host DRAM 中的环形命令槽\n' +
    '    uint64_t*    tail_gpu;    // GPU 原子递增生产指针\n' +
    '    uint64_t*    head_cpu;    // Host CPU 代理异步更新的消费指针\n' +
    '    uint32_t     mask;        // ring_size - 1（2 的幂次便于位与取模）\n' +
    '};\n' +
    '\n' +
    '__device__ __forceinline__ void post_uccl_transfer_cmd(\n' +
    '    HostProxyRing* ring, uint64_t packed_addr, uint32_t nbytes, uint32_t imm_seq\n' +
    ') {\n' +
    '    // 仅由单 Warp Leader 发射命令，几乎不占计算 SM（整体 SM 税 ~2%）\n' +
    '    uint64_t idx = atomicAdd((unsigned long long*)ring-&gt;tail_gpu, 1ULL);\n' +
    '    // 轻量背压：仅当环形队列满时短暂退避等待 CPU 消费\n' +
    '    while (idx - *(volatile uint64_t*)ring-&gt;head_cpu &gt; ring-&gt;mask) {\n' +
    '        __nanosleep(64);\n' +
    '    }\n' +
    '    uint4 cmd;\n' +
    '    cmd.x = (uint32_t)(packed_addr &amp; 0xFFFFFFFFULL);\n' +
    '    cmd.y = (uint32_t)(packed_addr &gt;&gt; 32);\n' +
    '    cmd.z = nbytes;\n' +
    '    cmd.w = imm_seq;\n' +
    '    // 128-bit 合并宽写直达 Host Pinned Memory，随后系统级释放栅栏通知 CPU 轮询核\n' +
    '    uint4* dst_slot = reinterpret_cast&lt;uint4*&gt;(&amp;ring-&gt;slots[idx &amp; ring-&gt;mask]);\n' +
    '    *dst_slot = cmd;\n' +
    '    __threadfence_system();\n' +
    '}</code></pre>',
    '  </div>',
    '</div>',

    '<pre class="code-block" data-title="hockney-sm-tax-analyzer.py"><code data-lang="python"># Hockney α-β 集合通信建模、交叉点 M* 与 SM 占用税重叠分析（精确对齐 Calc 8 8A-8E）\n' +
    'import math\n' +
    '\n' +
    'def analyze_allreduce(n_gpus, msg_mb, bw_uni_gbs, alpha_us,\n' +
    '                      eta_tree=0.85, eta_sharp=0.90, sharp_2alpha_us=4.0):\n' +
    '    # 注意单位统一：1 MB / (1 GB/s) = 1,000 μs（十进制 1 GB = 1,000 MB）\n' +
    '    m_gb = msg_mb / 1000.0\n' +
    '    t_ring = 2.0 * (n_gpus - 1) * alpha_us + 2.0 * ((n_gpus - 1) / n_gpus) * (m_gb / bw_uni_gbs) * 1e6\n' +
    '    t_tree = 2.0 * math.ceil(math.log2(n_gpus)) * alpha_us + (2.0 * m_gb / (bw_uni_gbs * eta_tree)) * 1e6\n' +
    '    t_sharp = sharp_2alpha_us + (m_gb / (bw_uni_gbs * eta_sharp)) * 1e6\n' +
    '\n' +
    '    # Ring 与 Tree 延迟相等时的临界消息体积 M* (MB)\n' +
    '    num = bw_uni_gbs * (alpha_us * 1e-6) * (n_gpus - 1 - math.ceil(math.log2(n_gpus)))\n' +
    '    den = (1.0 / eta_tree) - ((n_gpus - 1) / n_gpus)\n' +
    '    m_star_mb = (num / den) * 1000.0\n' +
    '\n' +
    '    def busbw(t_us):\n' +
    '        alg_bw = m_gb / (t_us * 1e-6)\n' +
    '        return 2.0 * ((n_gpus - 1) / n_gpus) * alg_bw\n' +
    '\n' +
    '    return {\n' +
    '        "ring_us": round(t_ring, 1), "ring_busbw": round(busbw(t_ring), 1),\n' +
    '        "tree_us": round(t_tree, 1), "tree_busbw": round(busbw(t_tree), 1),\n' +
    '        "sharp_us": round(t_sharp, 1), "sharp_busbw": round(busbw(t_sharp), 1),\n' +
    '        "m_star_mb": round(m_star_mb, 2),\n' +
    '    }\n' +
    '\n' +
    'def analyze_ep_overlap(n_gpus, msg_mb, bw_uni_gbs, g_node, t_comp_us):\n' +
    '    # 复现 8E：比较不同 EP 传输后端的纯通信延迟与 SM 税对重叠步耗时的真实拖累\n' +
    '    f_inter = max(0.0, 1.0 - g_node / float(n_gpus))\n' +
    '    backends = [\n' +
    '        ("DeepEP_IBGDA", 3.5, 0.80, 0.00),\n' +
    '        ("UCCL_EP",      6.0, 0.78, 0.02),\n' +
    '        ("NCCL_A2A",    22.0, 0.65, 0.15),\n' +
    '        ("RoCEv2_ECMP", 25.0, 0.45, 0.15),\n' +
    '    ]\n' +
    '    report = []\n' +
    '    for name, alpha_us, eta, sm_tax in backends:\n' +
    '        t_a2a = alpha_us + ((msg_mb / 1000.0) * f_inter / (bw_uni_gbs * eta)) * 1e6\n' +
    '        t_comp_taxed = t_comp_us / (1.0 - sm_tax)\n' +
    '        t_step = max(t_comp_taxed, t_a2a)\n' +
    '        slowdown_pct = (t_step / t_comp_us - 1.0) * 100.0\n' +
    '        report.append((name, round(t_a2a, 1), round(t_step, 1), round(slowdown_pct, 1)))\n' +
    '    return report</code></pre>',

    '<details class="optional-deep deep-spec">',
    '  <summary>为什么 NVLink 6 硬件 Counted Writes 能直接削减细粒度 All-to-All 的同步延迟？</summary>',
    '  <div class="optional-deep-body">',
    '    <p>在传统 NVLink 4/5 编程模型下，当 72 张卡中的任意发送方把变长专家令牌写入远端 HBM 槽位后，必须再额外发射一次写栅栏（Memory Fence）加一条独立的原子递增（<code>atomicAdd</code>）信号通知接收方“我发完了”——为了避免弱序写导致信号先于数据落地，发射端被迫停顿等待写路径排空，造成每次小消息都要承担额外的跨片往返延迟。Vera Rubin NVLink 6 引入的<strong>硬件 Counted Writes</strong> 将“数据到达统计”直接下沉到接收端 NVLink 控制器与 NVSwitch 芯片内：接收方预先在硬件寄存器里配置本次预期收到的字节或包计数阈值，发送端只需以全速流水线发射普通异步写请求；一旦硬件确认对应数量的数据包全部安全落盘，硬件直接原位拉高接收端完成标志，彻底消灭软件层的二次往返信号同步，尤其利好 EP72 超节点内微秒级 Decode Token 分发。</p>',
    '  </div>',
    '</details>',

    '<h2 id="a5-runbook-pitfalls">四、线上排障 Runbook 与高频陷阱</h2>',
    '<h3 id="a5-runbook">1. 集群上线验收基线与 On-Call 排障矩阵</h3>',
    '<p>新交付的 GPU 集群绝不可直接投入大模型预训练或 Wide-EP 推理，必须先跑通标准化的 <strong><code>nccl-tests</code> 分层验收红线</strong>：只有每一层实测 <code>BusBW</code> 均达到下表绿色基线，才算确认物理线缆、PCIe ACS、GPUDirect RDMA、交换机路由与在网计算硬件全栈健康：</p>',
    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr><th scope="col">验收场景（<code>all_reduce_perf -d bf16</code>）</th><th scope="col" class="num">理论物理上限</th><th scope="col" class="num">上线达标绿线 (BusBW)</th><th scope="col" class="num">故障红线 (必须停机查因)</th><th scope="col">首要排查方向</th></tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td>单机 8&times;H100 NVLink 4（256 MB）</td><td class="num">450 GB/s (NVLS ~788)</td><td class="num"><strong>&ge; 380 GB/s</strong> (NVLS &ge; 650)</td><td class="num">&lt; 320 GB/s</td><td>查 NVLink 降速链路、<code>nvidia-smi nvlink -e</code> 错帧</td></tr>',
    '      <tr><td>单柜 72 卡 GB200 NVL72 NVLink 5（64–256 MB）</td><td class="num">900 GB/s (NVLS ~1,600)</td><td class="num"><strong>&ge; 1,350 GB/s</strong> (NVLS)</td><td class="num">&lt; 1,000 GB/s</td><td>核实 <code>NCCL_NVLS_ENABLE=1</code> 与铜缆背板卡匣健康</td></tr>',
    '      <tr><td>跨机 64 卡 IB NDR 400G（256 MB）</td><td class="num">50 GB/s (SHARP ~90)</td><td class="num"><strong>&ge; 44 GB/s</strong> (SHARP &ge; 82)</td><td class="num">&lt; 36 GB/s</td><td>查 PCIe ACS、<code>GDR_LEVEL</code>、Rail 错插与光模块 FEC</td></tr>',
    '      <tr><td>跨机 64 卡以太网 400G（UEC / Spectrum-X）</td><td class="num">50 GB/s</td><td class="num"><strong>&ge; 40 GB/s</strong></td><td class="num">&lt; 28 GB/s</td><td>查 ECMP 哈希极化、DCQCN ECN 阈值与 PFC 暂停计数</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',
    '<div class="runbook-box">',
    '  <p class="runbook-title">ON-CALL RUNBOOK · 集合通信降速、RoCEv2 抖动与 SM 抢占故障分诊表</p>',
    '  <div class="data-table-wrap">',
    '    <table class="data-table runbook-table">',
    '      <thead>',
    '        <tr><th scope="col">线上症状</th><th scope="col">第一定位信号 / 核查命令</th><th scope="col">物理根因</th><th scope="col">应急止损与根治动作</th></tr>',
    '      </thead>',
    '      <tbody>',
    '        <tr><td><strong>跨机 <code>all_reduce_perf</code> BusBW 跌破物理带宽 40%</strong></td><td><code>nccl-tests</code> 256 MB 仅 15–20 GB/s；<code>nvidia-smi topo -m</code>；<code>lspci -vvv | grep ACSCtl</code></td><td>PCIe ACS 未关闭或 <code>NCCL_NET_GDR_LEVEL</code> 配置不当，GPUDirect RDMA 退化回主机 CPU 内存拷贝</td><td>BIOS/内核禁用 PCIe Switch ACS，锁定 <code>NCCL_NET_GDR_LEVEL=5</code> 与 8 轨 <code>NCCL_IB_HCA</code> 一一映射</td></tr>',
    '        <tr><td><strong>RoCEv2 集群每逢 All-to-All / DP 同步出现周期性 P99 尖峰</strong></td><td>交换机遥测 <code>pfc_pause_frames</code>、<code>ecn_marked_pkts</code> 突刺，各上行口流量极度不均</td><td>静态 5 元组 ECMP 哈希极化引发局部 2:1 拥塞，DCQCN 降速滞后触发 PFC 队头阻塞</td><td>短期启用 <code>NCCL_IB_QPS_PER_CONNECTION=4</code> 或切换 UCCL-EP 256-QP；长期迁移 Spectrum-X800 / UEC 1.1 逐包喷洒</td></tr>',
    '        <tr><td><strong>Wide-EP 开启 DBO 后 <code>nsys</code> 暴露通信为 0，但总步速反而变慢 15%+</strong></td><td><code>nsys</code> 对比开启重叠前后的单 GEMM Kernel 持续时长，核查 NCCL Channel 数</td><td>标准 NCCL 占用 16–32 个 SM（<code>15%</code> SM 税）且争抢 L2/HBM 带宽，把并发计算的 GEMM 拉长 <code>+17.6%</code></td><td>生产替换至零 SM 税 <strong>DeepEP IBGDA</strong>（ConnectX）或 2% SM 税 <strong>UCCL-EP</strong>（异构云网卡）</td></tr>',
    '        <tr><td><strong>72 卡超节点小梯度 AllReduce 延迟比预期高出 3–5 倍</strong></td><td>设 <code>NCCL_DEBUG=INFO</code> 检查实际选中算法是否被环境变量硬编码锁死为 <code>Ring</code></td><td>小消息远小于交叉点 <code>M*</code>（IB64 为 <code>74.18 MB</code>，NVL72 为 <code>363.10 MB</code>），强跑 Ring 陷入 <code>2(N&minus;1)</code> 跳数泥潭</td><td>删除僵化的 <code>NCCL_ALGO=Ring</code> 强锁，放开 <code>NVLS,NVLSTree,CollNet,Tree,Ring,PAT</code> 自动择优</td></tr>',
    '      </tbody>',
    '    </table>',
    '  </div>',
    '</div>',

    '<details class="optional-deep deep-runbook">',
    '  <summary>实战排障：用 3 分钟二分法定位 64 节点集群中的单根劣化 400G/800G 光模块或错位 Rail 线缆</summary>',
    '  <div class="optional-deep-body">',
    '    <p>在 Rail-Optimized 万卡集群里，哪怕只有 1 根 400G 光纤因灰尘或光衰触发频繁物理层纠错重传（FEC Symbol Error），或者某台机器的第 3 号网线错插进第 4 号叶子交换机迫使同轨流量绕道 Spine，整组 64 卡同步 AllReduce 的 BusBW 都会集体腰斩。标准 3 分钟二分排查法：① 先在全部节点并发跑 <code>ibstat</code> 与 <code>ethtool -S</code> / <code>mlxlink</code>，秒级筛出 <code>LinkDownedCounter &gt; 0</code>、<code>SymbolErrorCounter</code> 突增或物理速率协商降级（如 400G 掉成 200G）的异常端口；② 用集群内置 <strong>成对二分 <code>all_reduce_perf</code></strong>（先把 64 节点折半拆成 32+32 并行跑，哪一半掉速就继续折半至 16、8、4、2 节点），仅需 <code>log2(64) = 6</code> 轮（总耗时 &lt; 90 秒）即可精确锁定肇事节点；③ 最后在该节点执行单轨 <code>NIC 0..7</code> 逐一与健康参考节点对测，揪出具体那根坏光纤或错轨端口后立刻通知机房隔离替换。</p>',
    '  </div>',
    '</details>',

    '<h3 id="a5-pitfalls">2. 互联与集合通信五大高频误区</h3>',
    '<div class="pitfall-box">',
    '  <p class="callout-title">集群互联与集合通信五大定量陷阱</p>',
    '  <ul>',
    '    <li><strong>谬误 1：“<code>nccl-tests</code> 测出 AllReduce <code>AlgBW = 237 GB/s</code>，说明 450 GB/s 的 NVLink 4 只利用了一半。”</strong> 证伪：AllReduce 物理上包含 ReduceScatter 与 AllGather 两遍数据搬运，实际总线上跑过的流量是 <code>2(N&minus;1)/N &middot; M</code>。在 8 卡上必须乘以 <code>2 &times; 7/8 = 1.75</code> 换算成 <strong><code>BusBW = 415.0 GB/s</code></strong>，链路利用率高达 <strong><code>92.2%</code></strong>！汇报物理网络健康度永远只能看 <code>BusBW</code>。</li>',
    '    <li><strong>谬误 2：“8&times;400G RoCEv2 的纸面物理带宽和 8&times;400G InfiniBand NDR 一样，所以跑 MoE 训练和推理速度也一样。”</strong> 证伪：纸面端口速率不等于有效尾吞吐。在 <code>Calc 8</code> 黄金向量 <code>8E</code> 中，未经喷洒改造的 RoCEv2 受 ECMP 哈希碰撞（有效系数仅 <code>0.45–0.55</code>）与 PFC 队头阻塞拖累，单次 All-to-All 飙升至 <strong><code>174.3 &mu;s</code></strong>，比 IB NDR + DeepEP（<code>87.5 &mu;s</code>）慢整整 <strong><code>2&times;</code></strong>！唯有升级 UEC 1.1 / Spectrum-X800 或引入 UCCL-EP 256-QP 才能抹平差距。</li>',
    '    <li><strong>谬误 3：“<code>nsys</code> 时间线里 NCCL 通信块完全躲在计算核下面（暴露通信 = 0 &mu;s），说明通信已经零开销了。”</strong> 证伪：这是最隐蔽的“伪完美重叠陷阱”！标准 NCCL 在后台悄悄占用了 <code>15%</code> 的 GPU SM 与部分 L2 带宽；如 <code>8E</code> 所示，即便暴露通信严格为 <code>0 &mu;s</code>，原本 <code>500 &mu;s</code> 的计算核也会因 SM 缩水被拉长到 <strong><code>588.2 &mu;s</code>（隐形降速 <code>+17.6%</code>）</strong>。</li>',
    '    <li><strong>谬误 4：“大集群里 Ring 算法带宽最优，所以我们应该全局配置 <code>NCCL_ALGO=Ring</code> 避免切换开销。”</strong> 证伪：在 64 卡 IB NDR 上交叉点 <code>M* = 74.18 MB</code>（72 卡 NVL72 更是高达 <code>363.10 MB</code>），线上大量控制张量、LayerNorm 梯度和 Decode 激活都在数 MB 量级，硬锁 Ring 会让 <code>1 MB</code> AllReduce 从 <code>107.1 &mu;s</code> 退化到 <code>669.4 &mu;s</code>（直降 <strong><code>6.25&times;</code></strong>）。</li>',
    '    <li><strong>谬误 5：“没有 ConnectX IBGDA 硬件门铃的云上节点就彻底没法高效跑 Wide-EP 了。”</strong> 证伪：<strong>UCCL-EP</strong> 通过把控制面完全卸载给主机 CPU、GPU 仅用 128-bit 原子写投递 <code>&gt;50M ops/s</code> 无锁 FIFO 并由 CPU 驱动 256-QP <code>libibverbs</code> Write-with-Immediate，在异构云网卡上仅花 <code>2%</code> SM 税就跑出 <strong><code>92.2 &mu;s</code></strong>，逼近原生 DeepEP IBGDA（<code>87.5 &mu;s</code>）。</li>',
    '  </ul>',
    '</div>',

    '<h2 id="a5-wrapup">五、本章速查、小结、思考题与参考文献</h2>',
    '<div class="cheatsheet-box">',
    '  <h3 id="a5-cheatsheet">1. 互联拓扑与集合通信核心速查表</h3>',
    '  <div class="data-table-wrap">',
    '    <table class="cheatsheet-table">',
    '      <thead>',
    '        <tr><th scope="col">维度</th><th scope="col">核心公式 / 协议要点</th><th scope="col" class="num">关键数量级锚点</th><th scope="col">生产落点</th></tr>',
    '      </thead>',
    '      <tbody>',
    '        <tr><td><strong>Scale-Up</strong></td><td>NVLink 4 &rarr; 5 &rarr; 6 + NVSwitch + NVLS + Counted Writes</td><td class="num">900 &rarr; 1,800 &rarr; 3,000 GB/s<br>(NVL72: 216 TB/s)</td><td>承载 TP+SP、Ulysses CP 与机柜内局部 EP</td></tr>',
    '        <tr><td><strong>Scale-Out</strong></td><td>Rail-Optimized 8-NIC · IB XDR SHARPv4 · UEC 1.1 Spray+OOO</td><td class="num">NDR 50 / XDR 100 GB/s<br>UEC 效率 0.92 vs RoCE 0.55</td><td>承载 DP/FSDP、PP 与跨机 Wide-EP</td></tr>',
    '        <tr><td><strong>NCCL &alpha;-&beta; &amp; v2.32</strong></td><td><code>BusBW_AR = 2(N&minus;1)/N &middot; AlgBW</code> · 交叉点 <code>M*</code> · <strong>CFT / GIN / CuTe DSL</strong></td><td class="num">M*: 8.96 / 74.18 / 363.10 MB<br>NVL72 NVLS: 1,520.5 GB/s</td><td><code>v2.32.7-1 + NCCL4Py v0.7.0</code> (<code>nccl.core.device.cute</code> / RAS 计数)</td></tr>',
    '        <tr><td><strong>EP 传输栈</strong></td><td>DeepEP IBGDA (0% SM) vs UCCL-EP (128b FIFO + 256-QP) vs NCCL GIN</td><td class="num">8E: 87.5 vs 92.2 &mu;s<br>(NCCL 125.4 / RoCE 174.3)</td><td>专网 IB 用 DeepEP/GIN，云上异构网用 UCCL-EP / EFA-GDA GIN</td></tr>',
    '      </tbody>',
    '    </table>',
    '  </div>',
    '</div>',

    '<div class="chapter-summary">',
    '  <h3 id="a5-summary">2. 本章小结</h3>',
    '  <ul>',
    '    <li>AI 集群存在 10–30&times; 带宽断层的双层物理结构：机内以 NVLink 5/6 72 卡 NVL72 超节点（<code>1.8 &rarr; 3.0 TB/s</code>，含硬件 Counted Writes）构成超级一致域；跨机以 Rail-Optimized 8-NIC 拓扑将同轨流量封在 1 跳叶子交换机内，并用 IB XDR SHARPv4、Spectrum-X800 或 UEC 1.0/1.1 逐包喷洒 + OOO + NSCC/RCCC 根治 RoCEv2 的 ECMP 极化与 PFC 死锁。</li>',
    '    <li>Hockney <code>&alpha;-&beta;</code> 模型与 <code>BusBW</code> 换算揭示了 Ring、Tree、NVLS/SHARP 与 PAT 的精确适用边界（交叉点 <code>M*</code> 随带宽和卡数右移至数百 MB），同时揭露了传统 NCCL <code>15%</code> SM 占用税在完美重叠假象下仍造成 <code>+17.6%</code> 计算拖慢的真相；最新 <strong>NCCL <code>v2.32.7-1</code> + <code>NCCL4Py v0.7.0</code></strong> 凭借 Rubin/CX9 代价模型、CFT counted-write、GIN（<code>AlltoAll_LL</code> / <code>GENK</code> / <code>EFA-GDA</code>）、<code>nccl.core.device.cute</code> 绑定与 RAS GPU 卡死计数器正将设备侧零代理通信推向标配。</li>',
    '    <li>在 MoE Wide-EP 战场上，DeepEP IBGDA 以零 SM 税直按网卡门铃跑出 <code>87.5 &mu;s</code>，而 UCCL-EP 以无锁 128-bit GPU&rarr;CPU FIFO 与 256-QP <code>libibverbs</code> 在异构云网卡上跑出 <code>92.2 &mu;s</code>。</li>',
    '    <li>当数以万计的 GPU、数万根 400G/800G 光模块与海量交换机被同步集合通信绑在一起，硬件故障、光链路抖动与静默数据损坏便成为每小时必现的常态——下一站进入 <a class="cross-link" href="#a6">A6 万卡集群可靠性、性能画像（Profiling）与生产运维</a>，打通 Track A 的最后一公里。</li>',
    '  </ul>',
    '</div>',

    '<h3 id="a5-questions">3. 思考题</h3>',
    '<div class="thought-questions">',
    '  <ol>',
    '    <li><span class="badge-diff">★☆☆</span> 在 64 卡 InfiniBand NDR 400G（<code>B_uni = 50 GB/s, &alpha; = 5.0 &mu;s, &eta;_tree = 0.85</code>）集群上执行 AllReduce，请根据 Hockney 模型定量解释：为何 <code>1 MB</code> 时 Tree 比 Ring 快 <code>6.25&times;</code>，而 <code>256 MB</code> 时 Ring 反而胜过 Tree？如果集群扩展到 256 卡，交叉点 <code>M*</code> 会如何移动？',
    '      <details><summary>展开参考思路</summary><p><code>1 MB</code>（<code>0.001 GB</code>）时，带宽传输项仅约 <code>40 &mu;s</code>，延迟完全被跳数项支配：Ring 需 <code>2 &times; 63 &times; 5 = 630 &mu;s</code> 跳数（总 <code>669.4 &mu;s</code>），而 Tree 仅 <code>2 &times; 6 &times; 5 = 60 &mu;s</code> 跳数（总 <code>107.1 &mu;s</code>），快出 <strong><code>6.25&times;</code></strong>。当 <code>M = 256 MB</code> 远超交叉点 <code>M* = 74.18 MB</code> 后，跳数占比退居次位，带宽项主导：Ring 需 <code>2 &times; (63/64) &times; 0.256 / 50 = 10,080 &mu;s</code>（总 <code>10,710.0 &mu;s</code>），而 Tree 因 <code>&eta;_tree = 0.85</code> 带宽项达 <code>12,047 &mu;s</code>（总 <code>12,107.1 &mu;s</code>），Ring 反超 <code>13%</code>。若扩展到 <code>N = 256</code> 卡，分子 <code>N &minus; 1 &minus; log2 N</code> 从 <code>57</code> 暴涨至 <code>247</code>（<code>4.33&times;</code>），分母几乎不变，<code>M*</code> 将右移至约 <strong><code>343 MB</code></strong>——万卡训练里绝大多数中小桶都将落入 Tree/PAT 优势区！</p></details>',
    '    </li>',
    '    <li><span class="badge-diff">★★☆</span> 某团队把 Wide-EP 模型从单机迁到 8 节点 64 卡集群后，用 <code>nsys</code> 看到每层 <code>500 &mu;s</code> 的 GEMM 计算核与 <code>125.4 &mu;s</code> 的标准 NCCL All-to-All 在不同 CUDA Stream 上 100% 重叠，但实测端到端步耗时却从 <code>500 &mu;s</code> 暴涨到 <code>588.2 &mu;s</code>。请精算这多出来的 <code>88.2 &mu;s</code> 去了哪里，并给出两种工程根治方案。',
    '      <details><summary>展开参考思路</summary><p>问题出在<strong>NCCL 的 SM 占用税（SM Occupancy Tax）</strong>：标准 NCCL 通信核需要常驻约 <code>15%</code> 的 SM（例如 H100 132 SM 中的 ~20 个 SM）来驱动协议状态机与数据搬运。当 GEMM 与 NCCL 并发执行时，计算核可用的 SM 仅剩 <code>1 &minus; 0.15 = 85%</code>，因此原本需要 <code>500 &mu;s</code> 的计算耗时被拉长到 <code>500 / 0.85 = 588.24 &mu;s</code>（凭空多出 <code>+88.2 &mu;s</code>，即 <strong><code>+17.6%</code></strong> 隐性减速！）。根治方案：① 若集群配备支持 IBGDA 的 ConnectX 网卡，切换至 <strong>DeepEP Low-Latency IBGDA</strong>（0% SM 税，步耗时回归 <code>500.0 &mu;s</code>）；② 若为公有云 EFA/异构以太网，切换至 <strong>UCCL-EP</strong>（将控制面卸给主机 CPU，GPU 侧仅用 128-bit 无锁 FIFO，SM 税压至 <code>2%</code>，步耗时压回 <code>510.2 &mu;s</code>）。</p></details>',
    '    </li>',
    '    <li><span class="badge-diff">★★★</span> 对比 72 卡 GB200 NVL72（NVLink 5）与下一代 72 卡 Vera Rubin NVL72（NVLink 6，2026 年 10 月修订规格 <code>3.0 TB/s</code> 双向），为何在 <code>M = 64 MB</code> 的 72 卡 AllReduce 上开启 NVLS 后，有效总线带宽分别高达 <code>1,520.5 GB/s</code> 与 <code>2,455.3 GB/s</code>，双双突破了单卡单向物理带宽（<code>900</code> 与 <code>1,500 GB/s</code>）？这是否违背了物理定律？',
    '      <details><summary>展开参考思路</summary><p>完全不违背物理定律，这正是 <strong>NVLS（在网归约）打破 <code>2&times;</code> 算法系数枷锁</strong>的直观体现！回忆公式：<code>BusBW_AR = 2 &middot; ((N&minus;1)/N) &middot; (M / T)</code>——它定义的是“如果用传统无在网计算的点对点算法达到同样耗时 <code>T</code>，需要多大的单向链路带宽”。常规 Ring/Tree 每卡必须物理发送 <code>~2M</code> 字节，因此 <code>BusBW</code> 的物理上限死死锁在 <code>1.0 &times; B_uni</code>（900 或 1,500 GB/s）。而开启 NVLS/SHARP 后，每张 GPU 仅向 NVSwitch 发送 <code>1&times; M</code> 数据并在交换芯片 ALU 内直接完成规约与多播回传，通信耗时减半（<code>83.0 &mu;s</code> / <code>51.4 &mu;s</code>），代入统一的 <code>BusBW_AR</code> 换算公式后，理论极限跃升至 <strong><code>2 &middot; ((N&minus;1)/N) &middot; &eta;_sharp &middot; B_uni &approx; 1.775 &times; B_uni</code></strong>！因此 <code>1,520.5 GB/s</code> 与 <code>2,455.3 GB/s</code> 准确衡量了在网计算硬件相对于传统软件归约带来的近 2 倍等效带宽红利。</p></details>',
    '    </li>',
    '  </ol>',
    '</div>',

    '<h3 id="a5-refs">4. 参考文献</h3>',
    '<ol class="ref-list">',
    '  <li><span class="ref-venue">2025</span> <strong>Demystifying NCCL</strong>: Zhiyi Hu et al. <em>Demystifying NCCL: An In-depth Analysis of GPU Communication Protocols and Algorithms</em>. <a href="https://arxiv.org/abs/2507.04786" target="_blank" rel="noopener noreferrer">arXiv:2507.04786</a></li>',
    '  <li><span class="ref-venue">NVIDIA 2025–Nov 2026</span> <strong>NCCL <code>v2.32.7-1</code> + <code>NCCL4Py v0.7.0</code> (CFT / GIN / CuTe DSL / Rubin SM107 / RAS)</strong>: <a href="https://docs.nvidia.com/deeplearning/nccl/user-guide/docs/usage/deviceapi.html" target="_blank" rel="noopener noreferrer">NCCL Device API / GIN 官方文档</a> · <a href="https://github.com/NVIDIA/nccl/releases" target="_blank" rel="noopener noreferrer">NVIDIA NCCL Releases (v2.32.7-1)</a> · <strong>PyTorch 2.16 (Dec 2026)</strong> <em>Mooncake Distributed Transport &amp; TCPStore/NCCL TLS</em> (<a href="https://pytorch.org/blog/pytorch-2-16-release-blog/" target="_blank" rel="noopener noreferrer">PyTorch 2.16 Blog</a>).</li>',
    '  <li><span class="ref-venue">Nov 2025</span> <strong>Collective Communication for 100k+ GPUs</strong>: <em>Collective Communication for 100k+ GPUs</em> (scale-out topology, PAT &amp; tail latency). <a href="https://arxiv.org/abs/2510.20171" target="_blank" rel="noopener noreferrer">arXiv:2510.20171</a></li>',
    '  <li><span class="ref-venue">UEC 2025–Oct 2026</span> <strong>Ultra Ethernet Specification v1.0 &amp; v1.1</strong>: Ultra Ethernet Consortium. <a href="https://ultraethernet.org/wp-content/uploads/sites/20/2025/06/UE-Specification-6.11.25.pdf" target="_blank" rel="noopener noreferrer">UE Spec v1.0 PDF</a> · <a href="https://ultraethernet.org/ultra-ethernet-consortium-releases-specification-1-1-advancing-ai-and-hpc-networking/" target="_blank" rel="noopener noreferrer">UEC Spec 1.1 Release (含 Scale-Up 扩展)</a></li>',
    '  <li><span class="ref-venue">OSDI 2026 / UC Berkeley</span> <strong>UCCL-Tran &amp; UCCL-EP</strong>: Yang Zhou et al. <em>UCCL-Tran</em> (<a href="https://arxiv.org/abs/2504.17307" target="_blank" rel="noopener noreferrer">arXiv:2504.17307</a>) · <em>UCCL-EP</em> (<a href="https://arxiv.org/abs/2512.19849" target="_blank" rel="noopener noreferrer">arXiv:2512.19849</a> · <a href="https://uccl-project.github.io/posts/uccl-ep/" target="_blank" rel="noopener noreferrer">UCCL-EP 博文</a>).</li>',
    '  <li><span class="ref-venue">Open Source 2025</span> <strong>DeepSeek DeepEP</strong>: DeepSeek-AI. <em>An Efficient Expert-Parallel Communication Library</em>. <a href="https://github.com/deepseek-ai/DeepEP" target="_blank" rel="noopener noreferrer">github.com/deepseek-ai/DeepEP</a></li>',
    '  <li><span class="ref-venue">NVIDIA 2026</span> <strong>NVIDIA Vera Rubin NVL72 (NVLink 6 &amp; Counted Writes)</strong>: <a href="https://www.nvidia.com/en-us/data-center/vera-rubin-nvl72/" target="_blank" rel="noopener noreferrer">Product Page</a> · <a href="https://developer.nvidia.com/blog/inside-nvidia-rubin-gpu-architecture-powering-the-era-of-agentic-ai/" target="_blank" rel="noopener noreferrer">Architecture Blog</a> · <a href="https://dam-cdn.nvd.orangelogic.com/AssetLink/56p68o47y6f1yucpubl0ump1c0aif422.pdf" target="_blank" rel="noopener noreferrer">Oct 2026 Revised Datasheet</a></li>',
    '  <li><span class="ref-venue">Scale-Up Pivot Jul–Dec 2026</span> <strong>UALink / UALoE / OCP ESUN</strong>: <a href="https://ualinkconsortium.org/" target="_blank" rel="noopener noreferrer">UALink Consortium</a> · <a href="https://www.amd.com/en/products/rackscale-solutions/helios.html" target="_blank" rel="noopener noreferrer">AMD Helios UALoE (3.6 TB/s bidir)</a> · <a href="https://www.tomshardware.com/networking/ualink-adopters-drop-the-technology-as-marvell-cancels-native-ualink-switches-as-they-say-in-the-networking-business-ethernet-always-wins-says-ceo-during-earnings-call" target="_blank" rel="noopener noreferrer">Marvell Dec 2026 Native-UALink Cancellation &amp; UALoE/ESUN Pivot</a>.</li>',
    '  <li><span class="ref-venue">DeepSeek 2024</span> <strong>DeepSeek-V3 &amp; DualPipe</strong>: DeepSeek-AI (Node-Limited Routing &amp; All-to-All Overlap). <a href="https://arxiv.org/abs/2412.19437" target="_blank" rel="noopener noreferrer">arXiv:2412.19437</a> · <a href="https://github.com/deepseek-ai/DualPipe" target="_blank" rel="noopener noreferrer">github.com/deepseek-ai/DualPipe</a></li>',
    '  <li><span class="ref-venue">FAST 2025 / NVIDIA Dec 2026</span> <strong>Mooncake Transfer Engine &amp; NVIDIA Dynamo v1.8 / NIXL v1.6</strong>: <a href="https://arxiv.org/abs/2407.00079" target="_blank" rel="noopener noreferrer">arXiv:2407.00079</a> · <a href="https://github.com/kvcache-ai/Mooncake" target="_blank" rel="noopener noreferrer">Mooncake</a> · <a href="https://github.com/ai-dynamo/dynamo/releases/tag/v1.8.0" target="_blank" rel="noopener noreferrer">Dynamo v1.8.0</a> · <a href="https://github.com/ai-dynamo/nixl/releases/tag/v1.6.0" target="_blank" rel="noopener noreferrer">NIXL v1.6.0</a></li>',
    '  <li><span class="ref-venue">Book 2026</span> <strong>李博杰</strong>. 《深入理解 AI Infra：量化分析与系统设计》（超节点互联与数据中心网络，另参 NVIDIA NCCL PAT / Quantum-X800 / Spectrum-X800 / NVSHMEM 技术文档）. <a href="https://github.com/bojieli/ai-infra-book" target="_blank" rel="noopener noreferrer">github.com/bojieli/ai-infra-book</a> · <a href="https://bojieli.github.io/ai-infra-book/" target="_blank" rel="noopener noreferrer">在线阅读</a></li>',
    '</ol>'
  ].join('\n');

  /* ------------------------------------------------------------------------
     Chapter A6: 万卡集群可靠性、性能画像（Profiling）与生产运维
     ------------------------------------------------------------------------ */
  var a6Html = [
    '<div class="reading-guide">',
    '  <p class="reading-guide-title">阅读指引 · 本章定位与前置知识</p>',
    '  <ul>',
    '    <li><strong>适用角色</strong>：AI Infra / 万卡集群可靠性工程师（SRE）、大规模预训练性能优化与运维负责人（Track A 收官必读）。</li>',
    '    <li><strong>前置知识</strong>：已掌握 <a class="cross-link" href="#a1">A1</a> MFU/MBU 物理下界、<a class="cross-link" href="#a5">A5</a> 集合通信拓扑，并了解 <a class="cross-link" href="#b3">B3</a> 大规模训练稳定性与异步容错检查点。</li>',
    '    <li><strong>本章主线</strong>：以 Meta Llama-3 16,384 卡 H100 真实 54 天故障谱系为实证基石，系统建构万卡集群生产的四大防线——<strong>硬件故障与 XID 排障矩阵</strong>、<strong>静默数据损坏（SDC）解剖与确定性 GEMM 金丝雀</strong>、<strong>掉队者（Straggler）秩序统计与四层 Profiling 诊断漏斗（Flight Recorder / Kineto / nsys / ncu）</strong>，以及 <strong>Goodput / ETTR 与 Young-Daly 异步检查点定量优化</strong>。</li>',
    '  </ul>',
    '</div>',

    '<div class="problem-opener">',
    '  <p class="problem-opener-label">OPENING ENGINEERING PUZZLE · 单卡 MTBF 近 6 年，为何万卡集群每 3.09 小时必崩一次？</p>',
    '  <p>单张数据中心级 H100 的平均无故障时间（MTBF）高达 <strong><code>2,111.5 GPU-days</code>（约 <code>5.78</code> GPU-年）</strong>，放在单机服务器上几乎可以几年不宕机。可一旦将 <strong><code>16,384</code> 张卡</strong>用同步 AllReduce 与 5D 并行锁进同一场万亿 Token 预训练作业，串联系统的整群 MTBF 会遵循冷酷的除法坍缩为 <code>2,111.54 / 16,384 = 0.1289 天</code>——即<strong>平均每 <code>3.09 小时</code>（<code>185.6 分钟</code>）全集群必然遭遇一次非计划中断</strong>！更令运维团队脊背发凉的是两类“隐形算力黑洞”：一是占比 <strong><code>1.4%</code> 的静默数据损坏（SDC）</strong>，既不弹 XID 也不崩进程，却悄悄把污染的比特位通过梯度同步扩散至全部 16,384 张卡；二是<strong>极值秩序统计效应</strong>，单卡区区 <code>0.01%</code>（万分之一）概率的偶发慢步抖动，在 16,384 卡同步屏障下竟然会在 <strong><code>80.6%</code></strong> 的训练步中准时撞上！本章给出将万卡有效训练时间占比（ETTR）稳守 <code>90%+</code>、把 Goodput 榨到极致的完整生产运维与 Profiling 工程体系。</p>',
    '</div>',

    '<h2 id="a6-failure-taxonomy">一、万卡故障谱系、XID 排障矩阵、静默数据损坏（SDC）与掉队者统计</h2>',
    '<p>在单机或百卡规模下，硬件故障是“小概率偶发事故”，靠人工提工单重启即可应付；跨入万卡门槛后，<strong>故障不再是异常，而是每 3 小时发生一次的常规运行时事件</strong>。如果缺乏精准的故障归因谱系、分钟级 XID 自动化分诊与静默硬件体检机制，任何精妙的 5D 并行与算子优化都会被无休止的挂死、回滚与重跑吞噬殆尽。</p>',

    '<h3 id="a6-llama3-table2">1. Meta Llama-3 16,384 H100 54 天真实故障谱系（arXiv:2407.21783 Table 2）</h3>',
    '<p>Meta 在 <em>The Llama 3 Herd of Models</em>（<code>arXiv:2407.21783</code>，&sect;3.3.2 &amp; Table 2）中首次向全行业公开了 16,384 卡 H100 连续 54 天预训练期间的完整中断账本：共计 <code>466</code> 次作业中断，剔除 <code>47</code> 次计划内维护（系统升级、固件更新等）后，录得 <strong><code>419</code> 次非计划中断</strong>。经逐项核验：单卡 MTBF 为 <code>(16,384 &times; 54) / 419 = 2,111.54 GPU-days</code>，集群墙钟 MTBF 为 <code>(54 &times; 24) / 419 = 3.093 小时</code>（<code>185.58 分钟</code>）；全部非计划中断中，<strong>确认或疑似硬件故障占 <code>327 / 419 = 78.0%</code></strong>，软件、调度与运维仅占 <strong><code>92 / 419 = 22.0%</code></strong>。需要特别严守原始论文的精确分类边界——<strong><code>Faulty GPU</code>（<code>126</code> 次，<code>30.1%</code>）与 <code>GPU NVLink</code>（<code>3</code> 次，<code>0.7%</code>）是两行严格互斥的独立类别</strong>，绝不可混为一谈：</p>',

    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr><th scope="col">故障分类（Meta Llama-3 <code>arXiv:2407.21783</code> Table 2）</th><th scope="col" class="num">中断次数</th><th scope="col" class="num">精确占比</th><th scope="col" class="num">展示占比</th><th scope="col">故障归属域</th></tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>Faulty GPU</strong>（GPU 芯片本体与计算单元故障）</td><td class="num"><strong>126</strong></td><td class="num">30.07%</td><td class="num"><strong>30.1%</strong></td><td>Confirmed Hardware (GPU)</td></tr>',
    '      <tr><td><strong>GPU HBM3 memory</strong>（GPU HBM3 高带宽显存故障）</td><td class="num"><strong>72</strong></td><td class="num">17.18%</td><td class="num"><strong>17.2%</strong></td><td>Confirmed Hardware (GPU)</td></tr>',
    '      <tr><td><strong>Network switch / cable</strong>（交换机端口与光缆/铜缆故障）</td><td class="num"><strong>35</strong></td><td class="num">8.35%</td><td class="num"><strong>8.4%</strong></td><td>Confirmed Hardware (Network)</td></tr>',
    '      <tr><td><strong>GPU SRAM memory</strong>（GPU 片上 SRAM / 寄存器文件故障）</td><td class="num"><strong>19</strong></td><td class="num">4.53%</td><td class="num"><strong>4.5%</strong></td><td>Confirmed Hardware (GPU)</td></tr>',
    '      <tr><td><strong>Silent data corruption (SDC)</strong>（无报错静默数据损坏）</td><td class="num"><strong>6</strong></td><td class="num">1.43%</td><td class="num"><strong>1.4%</strong></td><td>Suspected Hardware</td></tr>',
    '      <tr><td><strong>GPU NVLink</strong>（GPU NVLink 机内高速互联故障 — 独立行）</td><td class="num"><strong>3</strong></td><td class="num">0.72%</td><td class="num"><strong>0.7%</strong></td><td>Confirmed Hardware (GPU)</td></tr>',
    '      <tr><td><strong>其他确认 / 疑似硬件与宿主故障汇总</strong>（主机内存、GSP、宿主 NIC、SSD、温控/供电、CPU、非计划宿主维护等）</td><td class="num"><strong>66</strong></td><td class="num">15.75%</td><td class="num"><strong>15.8%</strong></td><td>Confirmed / Suspected Hardware</td></tr>',
    '      <tr><td><strong>软件、调度与未归类中断汇总</strong>（软件 Bug、Slurm、依赖、运维与未归类）</td><td class="num"><strong>92</strong></td><td class="num">21.96%</td><td class="num"><strong>22.0%</strong></td><td>Software / Ops / Other</td></tr>',
    '      <tr><td><strong>合计（54 天 16,384 卡非计划中断总计）</strong></td><td class="num"><strong>419</strong></td><td class="num"><strong>100.00%</strong></td><td class="num">100.1%<sup>*</sup></td><td><strong>327 硬件 (78.0%) + 92 软件/其他 (22.0%)</strong></td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',
    '<p><small><sup>*</sup>注：整数计数严格守恒 <code>126 + 72 + 35 + 19 + 6 + 3 + 66 + 92 = 419</code>；1 位小数展示占比之和 <code>100.1%</code> 为常规四舍五入尾差。另参 Google Gemini 大规模训练实地报告披露，超大集群平均每 1–2 周即观测到约 1 次硬件 SDC 事件，印证了静默坏卡是全行业共性挑战。</small></p>',

    '<figure class="diagram-figure">',
    '  <div class="diagram-scroll">',
    '    <svg class="tech-diagram" viewBox="0 0 760 406" role="img" aria-label="图 A6-1：Meta Llama-3 16384 卡 H100 54 天 419 次非计划中断构成条形图与 Goodput 瀑布对比">',
    '      <rect x="0" y="0" width="760" height="406" rx="6" fill="var(--diag-bg)" />',
    '      <text x="380" y="25" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="700">Meta 16,384 H100 故障谱系（419 次非计划中断）与集群 Goodput 瀑布损耗</text>',

    '      <!-- Top Panel: Horizontal Bar Breakdown (total 419; max bar 126 -> 410px, scale 3.25px/event) -->',
    '      <rect x="18" y="38" width="724" height="222" rx="8" fill="var(--diag-slate)" stroke="var(--diag-slate-stroke)" stroke-width="1.3" />',
    '      <text x="34" y="60" fill="var(--diag-ink)" font-size="13" font-weight="700">arXiv:2407.21783 Table 2（硬件 327 / 78.0% · 软件与其他 92 / 22.0% · 合计严格 = 419）</text>',

    '      <!-- Row 1: Faulty GPU 126 -->',
    '      <text x="206" y="84" text-anchor="end" fill="var(--diag-ink)" font-size="12" font-weight="600">Faulty GPU (本体)</text>',
    '      <rect x="216" y="71" width="409" height="16" rx="3" fill="var(--diag-coral)" stroke="var(--diag-coral-stroke)" stroke-width="1.2" />',
    '      <text x="633" y="84" fill="var(--diag-ink)" font-size="12" font-weight="700">126 (30.1%)</text>',

    '      <!-- Row 2: Software/Ops 92 -->',
    '      <text x="206" y="107" text-anchor="end" fill="var(--diag-ink)" font-size="12" font-weight="600">软件 / 调度 / 未归类</text>',
    '      <rect x="216" y="94" width="299" height="16" rx="3" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.2" />',
    '      <text x="523" y="107" fill="var(--diag-ink)" font-size="12" font-weight="600">92 (22.0%)</text>',

    '      <!-- Row 3: HBM3 72 -->',
    '      <text x="206" y="130" text-anchor="end" fill="var(--diag-ink)" font-size="12" font-weight="600">GPU HBM3 显存</text>',
    '      <rect x="216" y="117" width="234" height="16" rx="3" fill="var(--diag-coral)" stroke="var(--diag-coral-stroke)" stroke-width="1.2" />',
    '      <text x="458" y="130" fill="var(--diag-ink)" font-size="12" font-weight="600">72 (17.2%)</text>',

    '      <!-- Row 4: Other HW 66 -->',
    '      <text x="206" y="153" text-anchor="end" fill="var(--diag-ink)" font-size="12" font-weight="600">其他硬件与宿主汇总</text>',
    '      <rect x="216" y="140" width="214" height="16" rx="3" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.2" />',
    '      <text x="438" y="153" fill="var(--diag-ink)" font-size="12" font-weight="600">66 (15.8%)</text>',

    '      <!-- Row 5: Network 35 -->',
    '      <text x="206" y="176" text-anchor="end" fill="var(--diag-ink)" font-size="12" font-weight="600">网络交换机 / 线缆</text>',
    '      <rect x="216" y="163" width="114" height="16" rx="3" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.2" />',
    '      <text x="338" y="176" fill="var(--diag-ink)" font-size="12" font-weight="600">35 (8.4%)</text>',

    '      <!-- Row 6: SRAM 19 -->',
    '      <text x="206" y="199" text-anchor="end" fill="var(--diag-ink)" font-size="12" font-weight="600">GPU SRAM 片上存储</text>',
    '      <rect x="216" y="186" width="62" height="16" rx="3" fill="var(--diag-coral)" stroke="var(--diag-coral-stroke)" stroke-width="1.2" />',
    '      <text x="286" y="199" fill="var(--diag-ink)" font-size="12" font-weight="600">19 (4.5%)</text>',

    '      <!-- Row 7: SDC 6 -->',
    '      <text x="206" y="222" text-anchor="end" fill="var(--diag-ink)" font-size="12" font-weight="600">静默数据损坏 (SDC)</text>',
    '      <rect x="216" y="209" width="20" height="16" rx="3" fill="var(--diag-coral)" stroke="var(--diag-coral-stroke)" stroke-width="1.2" />',
    '      <text x="244" y="222" fill="var(--diag-ink)" font-size="12" font-weight="700">6 (1.4% · 隐蔽高危)</text>',

    '      <!-- Row 8: GPU NVLink 3 (separate!) -->',
    '      <text x="206" y="245" text-anchor="end" fill="var(--diag-ink)" font-size="12" font-weight="600">GPU NVLink (独立行)</text>',
    '      <rect x="216" y="232" width="12" height="16" rx="3" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.2" />',
    '      <text x="236" y="245" fill="var(--diag-ink)" font-size="12" font-weight="700">3 (0.7% · 与 126 严格分离)</text>',

    '      <!-- Bottom Panel: Goodput Waterfall -->',
    '      <rect x="18" y="272" width="724" height="120" rx="8" fill="var(--diag-bg)" stroke="var(--diag-slate-stroke)" stroke-width="1.3" />',
    '      <text x="34" y="294" fill="var(--diag-ink)" font-size="13" font-weight="700">16,384 H100 集群 Goodput 瀑布分解（MFU = 50.0% · M = 185.58 min）</text>',

    '      <!-- Sync Disk bar -->',
    '      <text x="34" y="328" fill="var(--diag-ink)" font-size="12" font-weight="600">Sync Disk (C=5m, T_rec=10m)</text>',
    '      <rect x="236" y="313" width="296" height="22" rx="3" fill="var(--diag-coral)" stroke="var(--diag-coral-stroke)" stroke-width="1.2" />',
    '      <text x="384" y="328" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">Goodput 37.00% (ETTR 85.0% · 回滚 13.0%)</text>',

    '      <!-- Async + Hot-Spare bar -->',
    '      <text x="34" y="366" fill="var(--diag-ink)" font-size="12" font-weight="600">Async + 热备 (C=15s, T_rec=3m)</text>',
    '      <rect x="236" y="351" width="374" height="22" rx="3" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.3" />',
    '      <text x="423" y="366" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">Goodput 46.68% (ETTR 95.9% · 回滚 2.7%)</text>',
    '      <text x="620" y="366" fill="var(--diag-ink)" font-size="12" font-weight="700">+26.2% 净算力！</text>',
    '    </svg>',
    '  </div>',
    '  <figcaption class="diagram-caption">图 A6-1：Meta 16,384 卡 H100 54 天 419 次非计划中断精确分布（Faulty GPU 126 与 GPU NVLink 3 独立列示）及 Sync vs Async+Hot-Spare 的 Goodput 瀑布对照。</figcaption>',
    '</figure>',

    '<h3 id="a6-xid-matrix">2. NVIDIA XID 关键错误码分诊与隔离决策</h3>',
    '<p>当硬件或驱动异常击穿训练进程时，Linux 内核日志（<code>dmesg -T | grep NVRM.*Xid</code>）与 <code>DCGM</code> 遥测会记录具体的 <strong>NVIDIA XID 错误码</strong>。值班工程师的第一原则是<strong>精准区分“软件越界”与“物理不可逆损毁”</strong>——既不能把软件 Bug 误判成硬件 RMA 白白下线健康节点，也绝不能把 HBM3 永久损毁卡重启后放回集群反复引爆整群作业：</p>',
    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr><th scope="col">XID 编码</th><th scope="col">硬件 / 驱动语义</th><th scope="col">典型根因归属</th><th scope="col">是否可自愈</th><th scope="col">标准自动化处置阶梯</th></tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>XID 31</strong></td><td>GPU Memory Page Fault（MMU 页错误）</td><td><strong>多数为软件 Bug</strong>（越界指针、非法索引、异步流竞争）</td><td>无需报修硬件</td><td>保留核心转储与堆栈定位 CUDA 算子；仅在多作业复现且伴随 ECC 时查硬件</td></tr>',
    '      <tr><td><strong>XID 48</strong></td><td>Double-Bit ECC Error（DBE 双比特不可纠错）</td><td><strong>确定硬件显存/SRAM 故障</strong></td><td>视重映射余量</td><td>立即 <code>cordon</code> 排空 &rarr; 检查 <code>Row Remapping</code> 状态；若重映射失败直接 RMA</td></tr>',
    '      <tr><td><strong>XID 63 / 64</strong></td><td>ECC Page Retirement / Row Remapping 触发（63）或失败（64）</td><td><strong>HBM3 行损毁累积</strong>（64 意味着备用冗余行已耗尽！）</td><td>63 复位后复测；<strong>64 永久不可逆</strong></td><td>XID 63 须重置 GPU 并跑 DCGM Diag L3；<strong>XID 64 零容忍直接下线 RMA</strong></td></tr>',
    '      <tr><td><strong>XID 79</strong></td><td>GPU Has Fallen Off the Bus（GPU 脱离 PCIe 总线）</td><td>供电瞬跌、散热过温关断、主板 PCIe/NVLink 插槽或 GPU 芯片硬损毁</td><td>极低（需冷启核查）</td><td>立即摘除节点 + 热备顶替；查 BMC 电源/温控日志 + IPMI 冷重启 + DCGM L3 复检</td></tr>',
    '      <tr><td><strong>XID 94 / 95</strong></td><td>Contained ECC Error（94 隔离在单进程）vs Uncontained ECC Error（95 污染全局）</td><td><strong>HBM/L2/SM 不可纠错错误</strong>（95 已破坏跨上下文一致性）</td><td>94 杀进程复测；<strong>95 必须复位 GPU</strong></td><td>94 允许排空后 DCGM 复测；<strong>95 必须 <code>nvidia-smi --gpu-reset</code> 或整机重启并强制烤机</strong></td></tr>',
    '      <tr><td><strong>XID 119</strong></td><td>GSP RPC Timeout（GPU System Processor 固件通信超时）</td><td>GSP 固件死锁、驱动 Bug 或底层 PCIe/硬件悬挂连带效应</td><td>视驱动与复发率</td><td>抓取 <code>nvidia-bug-report.sh</code> &rarr; 整机重启；同一卡 7 天内复发 &ge; 2 次触发硬件替换</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',
    '<p>从芯片微架构与机房物理审视 Meta Table 2 背后的失效机理，能帮助运维团队把被动救火前移为主动治理：把 GPU 芯片本体（<code>126</code>）、HBM3 显存（<code>72</code>）、片上 SRAM（<code>19</code>）与 NVLink（<code>3</code>）四项合计，单 GPU 模块本身便贡献了全部中断的 <strong><code>220 / 419 = 52.5%</code></strong>。其中 HBM3 采用 8–12 层硅通孔（TSV）3D 堆叠工艺，在 <code>700 W</code> 级持续满载与“前向高功耗 &harr; AllReduce/写盘低功耗”剧烈热循环下极易诱发微凸点应力与单行位单元退化；NVIDIA 硬件在每个 HBM Bank 内部预留了少量备用冗余行，当检测到不可纠正错误触发 <strong><code>XID 63</code></strong> 时，驱动会在下次 GPU 复位后用备用行透明替换坏行（<strong>Row Remapping</strong>），可一旦某 Bank 的备用行池彻底耗尽，系统便会抛出永久不可逆的 <strong><code>XID 64</code></strong>，宣告该卡显存物理寿命终结。而排在硬件第三位的网络交换机与线缆（<code>35</code> 次，<code>8.4%</code>）中，超过半数源于 400G/800G 硅光模块激光器热老化或光纤端面微尘污染——它们几乎从不瞬间彻底断死，而是在崩断前数小时持续吐出物理层 FEC 纠错计数飙升的预警信号。</p>',

    '<h3 id="a6-sdc-anatomy">3. 静默数据损坏（SDC）解剖、OCP 分类与确定性 GEMM 金丝雀</h3>',
    '<p>基于 2025 年 2 月 <em>Characterizing Silent Data Corruptions in Large-Scale LLM Training</em>（<code>arXiv:2502.12340</code>）、2026 年 5 月 IEEE/IFIP DSN 2026 工业界论文 <em>The Anatomy of Silent Data Corruption: GPU Error Pattern Study and Modeling Guidance</em>（<code>arXiv:2605.04213</code>）以及 OCP（Open Compute Project）硬件可靠性分类，辐射粒子翻转、供电边缘降压（Vmin Drift）与晶体管制造微缺陷在芯片内引发的比特错分为四个层级：① <strong>Benign（无害错误）</strong>——翻转发生在未读掩码位或死代码寄存器；② <strong>Corrected（硬件可纠正 CE）</strong>——被 HBM/SRAM SECDED ECC 自动纠偏；③ <strong>DUE（可检测不可纠正错误）</strong>——触发 XID 48/94/95 中断作业；④ <strong>SDC（Silent Data Corruption，静默数据损坏）</strong>——故障发生在缺乏 ECC 保护的 Tensor Core 乘加组合逻辑（ALU / Systolic Array 数据通路）或计算流水线毛刺，硬件完全不知情，直接输出错误的 BF16/FP8 矩阵结果！</p>',
    '<p>为什么 HBM3、L2 缓存与寄存器文件都配备了 SECDED ECC，却独独不给 Tensor Core 乘加阵列加全链路 ECC？根本原因在于硅片面积与功耗代价：存储阵列加 8-bit ECC 校验码仅增约 <code>12.5%</code> 面积，但要给数以万计的脉动阵列浮点乘加器（FMA）做双模冗余（DMR）校验会直接翻倍核心算力面积与功耗，在追求每瓦 FLOPS 极限的 AI 加速器上不可接受。更令运维团队警醒的是 <strong><code>arXiv:2605.04213</code></strong>（耗时超 300 万仿真机时、跨 63 个 CUDA 微基准的门级固定型故障注入研究）揭示的三条反直觉实证：① <strong><code>NaN / &plusmn;Inf</code> 仅占全部 GPU SDC 结果的 <code>1.01%</code></strong>——意味着高达 <strong><code>~99%</code> 的静默损坏表现仍为“合法有限浮点数”</strong>，传统仅靠监控 Loss/梯度 <code>NaN</code> 的告警完全抓不到它们！② <strong>单比特翻转不足全部比特翻转事件的 <code>40%</code></strong>（多比特联动翻转才是常态）；③ 损坏输出地址呈现显著的 <strong>Warp 对齐空间周期性</strong>。此外在物理供电层面，万卡同步训练在 AllReduce 屏障结束瞬间全群切入高电流 GEMM 引发的<strong>同步功耗阶跃（<code>di/dt</code> Voltage Droop）</strong>与 Vmin 边缘失锁，亦会在运行时诱发难以静态复现的瞬态时序违例。</p>',
    '<p>在分布式训练中，SDC 的破坏力呈指数放大：一颗坏卡在前向或反向的某次 GEMM 中吐出 <code>NaN</code> 或极端幅值梯度，几毫秒后就会经 AllReduce 传染到全集群 16,384 张卡的参数副本，表现为毫无规律的随机 <strong>Loss Spike</strong> 或发散。工程界依靠两道防线精准捕杀 SDC：</p>',
    '<ol>',
    '  <li><strong>作业启动与重启间隙的确定性 GEMM 黄金金丝雀（Deterministic GEMM Golden Canary）</strong>：在全部空闲与待回归节点上，锁定随机种子运行一组覆盖 BF16 / FP8 / FP32 多种矩阵尺寸、强加压 Tensor Core 功耗与热负载的确定性 GEMM，反复计算 8–16 遍并比对输出二进制 SHA-256 哈希值——同一张卡多次结果自相矛盾，或偏离全集群多数派黄金哈希（Golden Checksum），即在 10 秒内当场钉死静默坏卡！</li>',
    '  <li><strong>确定性二分重放取证（Deterministic Binary Replay）</strong>：遇到线上无法解释的 Loss Spike 且零 XID 报错时，将触发异常前最近一个 Checkpoint 与同一批微数据加载到<strong>另一组已通过金丝雀体检的健康节点</strong>上开启确定性算子原位重放——若在完全相同的步数 100% 必现尖峰，根因归属<strong>数据坏样本或优化器/学习率数值失稳</strong>（转 <a class="cross-link" href="#b3">B3</a> 处理）；若换节点后 Loss 丝滑如常，则铁证为<strong>原节点集合内的硬件 SDC</strong>，立刻用二分法对原节点池跑高功耗 GEMM 烤机精准缉凶。</li>',
    '</ol>',

    '<h3 id="a6-straggler-math">4. 串联集群可靠性坍缩、掉队者（Straggler）秩序统计与光模块 Link Flap 先兆</h3>',
    '<div class="formula-card">',
    '  <div class="formula-header"><span>万卡串联系统生存概率、MTBF 坍缩与同步屏障极值秩序统计模型</span><span class="formula-tag">SCALE RELIABILITY · A6</span></div>',
    '  <div class="formula-expr">' +
    '① 串联失效率叠加：λ_cluster = N · λ_gpu   ⇒   MTBF_cluster = MTBF_gpu / N\n' +
    '② 连续运行 t 小时无故障生存概率：P(survive t) = exp(-N · t / MTBF_gpu)\n' +
    '③ 同步屏障极值步耗时：T_step = max(T_1, T_2, ..., T_N)\n' +
    '↳ 高斯大 N 渐近：E[max Z_i] ≈ sqrt(2 · ln N)（N=16,384 精确数值积分为 3.970）\n' +
    '④ 单卡偶发慢步概率 p 在 N 卡同步下的命中率：P(≥1 slow rank) = 1 - (1 - p)^N ≈ 1 - exp(-N·p)' +
    '</div>',
    '  <dl class="formula-legend">',
    '    <div><dt>N / MTBF_gpu</dt><dd>同步训练总卡数与单卡平均无故障时间（Meta 实测 MTBF_gpu = 2,111.54 GPU-days）</dd></div>',
    '    <div><dt>P(survive 24h)</dt><dd>在 16,384 卡上连续 24 小时 0 中断的概率仅为 exp(−24/3.093) ≈ 0.043%（几乎为零！）</dd></div>',
    '    <div><dt>E[max Z_i]</dt><dd>N 个独立标准正态随机变量最大值的精确数学期望（决定了高频微抖动的木桶惩罚系数）</dd></div>',
    '    <div><dt>p</dt><dd>单张卡在单步内遭遇光模块 FEC 重传、OS 抢占或热降频等瞬态慢事件的概率</dd></div>',
    '  </dl>',
    '  <p class="formula-intuition"><strong>十万卡前瞻警示：</strong>若把作业从 <code>16,384</code> 卡推向下一代 <code>100,000</code> 卡同步训练（假设单卡可靠性不变），整群墙钟 MTBF 将进一步暴跌至区区 <strong><code>30.4 分钟</code></strong>！这从根本上解释了为什么 2025–2026 年的万卡/十万卡架构必须全面从“全员停机重来”进化到<strong>异步内存快照 + 热备秒切 + 局部副本弹性容错（TorchFT / ByteRobust）</strong>。</p>',
    '</div>',
    '<p>即便集群 0 宕机、0 XID，万卡作业的真实步速依然可能莫名其妙掉队 <code>20%–45%</code>。数学根源在于同步 AllReduce 屏障将全集群步耗时锁定为 <code>N</code> 张卡单步耗时的<strong>极值秩序统计量（Order Statistic）</strong>：<code>T_step = max(T_1, T_2, &hellip;, T_N)</code>。下表通过精确数值积分给出不同同步规模 <code>N</code> 下，高斯微抖动（<code>CV=2%</code>）、重尾对数正态抖动（<code>LogNormal &sigma;=0.05/0.10</code>）以及极低概率偶发慢卡事件（<code>p=10^&minus;4</code> / <code>10^&minus;3</code>）对整群步速的残酷放大：</p>',
    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr><th scope="col" class="num">同步卡数 N</th><th scope="col" class="num">精确 E[max Z_i]</th><th scope="col" class="num">高斯抖动 (CV=2%) 拖慢</th><th scope="col" class="num">重尾 LogNormal (&sigma;=0.05)</th><th scope="col" class="num">重尾 LogNormal (&sigma;=0.10)</th><th scope="col" class="num">P(&ge;1 慢卡 | p=10<sup>&minus;4</sup>)</th><th scope="col" class="num">P(&ge;1 慢卡 | p=10<sup>&minus;3</sup>)</th></tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td class="num">8</td><td class="num">1.423</td><td class="num">+2.85%</td><td class="num">+7.4%</td><td class="num">+15.3%</td><td class="num">0.1%</td><td class="num">0.80%</td></tr>',
    '      <tr><td class="num">64</td><td class="num">2.343</td><td class="num">+4.69%</td><td class="num">+12.4%</td><td class="num">+26.4%</td><td class="num">0.6%</td><td class="num">6.20%</td></tr>',
    '      <tr><td class="num">512</td><td class="num">3.043</td><td class="num">+6.09%</td><td class="num">+16.4%</td><td class="num">+35.6%</td><td class="num">5.0%</td><td class="num">40.09%</td></tr>',
    '      <tr><td class="num">1,024</td><td class="num">3.247</td><td class="num">+6.49%</td><td class="num">+17.6%</td><td class="num">+38.4%</td><td class="num">9.7%</td><td class="num">64.10%</td></tr>',
    '      <tr><td class="num"><strong>16,384</strong></td><td class="num"><strong>3.970</strong></td><td class="num"><strong>+7.94%</strong></td><td class="num"><strong>+22.0%</strong></td><td class="num"><strong>+48.7%</strong></td><td class="num"><strong>80.6%</strong></td><td class="num"><strong>~100.00%</strong></td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',
    '<p>工程启示震耳欲聋：在 <code>16,384</code> 卡规模下，哪怕每张卡仅存在看似温和的 <code>2%</code> 高斯频率波动，也会把整群步速固定拖慢 <strong><code>+7.94%</code></strong>；温和的重尾抖动（<code>&sigma; = 0.05–0.10</code>）直接吃掉 <strong><code>+22.0%–48.7%</code></strong> 的宝贵算力；而只要单个光模块老化、散热风扇积灰降频或操作系统守护进程干扰以万分之一概率（<code>p = 10^&minus;4</code>）偶发，就有高达 <strong><code>80.6%</code></strong> 的每一步都要为此陪等！实战中，绝大多数网络型 Straggler 与硬断链在彻底崩掉前数小时都会释放清晰先兆——<strong>光模块收光功率偏离基线、InfiniBand / NVLink 物理层 FEC Symbol Error 速率爬坡与 Link Flap（链路秒级闪断重训）计数抬升</strong>。监控系统必须在 <code>Link Flap</code> 演变成 XID/NCCL Timeout 之前实施预测性排空摘除。</p>',
    '<p>为了把事后抢修升级为事前预测性拦截，成熟万卡集群在全网常驻采集<strong>四维预测性健康遥测指标（Predictive Pre-Failure Telemetry）</strong>并接入 Prometheus / 自动化控制面：</p>',
    '<ul>',
    '  <li><strong>GPU 芯片与显存遥测（<code>dcgm-exporter</code>）</strong>：紧盯单比特 ECC 爬坡斜率 <code>DCGM_FI_DEV_ECC_SBE_VOL_TOTAL</code>（突增常为双比特 XID 48 前夜）、<code>DCGM_FI_DEV_ROW_REMAP_FAILURE</code>、<code>DCGM_FI_DEV_CLOCK_THROTTLE_REASONS</code>（识别热降频/供电限幅慢卡）与 <code>DCGM_FI_DEV_NVLINK_REPLAY_ERROR_COUNT_TOTAL</code>。</li>',
    '  <li><strong>光模块与交换机 PHY 层遥测（<code>mlxlink</code> / <code>perfquery</code> / <code>ibdiagnet</code>）</strong>：监控每根 400G/800G 链路的 <code>SymbolErrorCounter</code>、等效误码率 <code>EffectiveBER</code>（越过 <code>1e&minus;9</code> 即预警）、<code>LinkDownedCounter</code>（Link Flap 计数）以及光模块 Tx/Rx 收发光功率漂移（偏离标称值 &gt; 3 dBm 往往意味着光纤端面脏污或激光器热老化）。</li>',
    '  <li><strong>主机与 PCIe 总线健康（Kernel AER / Sysfs）</strong>：巡检 PCIe 链路协商宽度与代际是否意外从 <code>Gen5 x16</code> 降级为 <code>x8</code> 或 <code>Gen4</code>（直接砍半 Host&harr;GPU 检查点吞吐与 GDR 带宽），并捕获 <code>PCIe AER</code> 纠错风暴。</li>',
    '  <li><strong>作业层活体哨兵（Live Training Watchdog）</strong>：实时计算万卡步耗时的 <code>P99 / P50</code> 偏斜比与各 Rank 梯度范数稳健 Z-Score，在单一掉队节点拖慢整群超过 <code>10%</code> 或连续 3 步吐出离群梯度前即刻发出预警。</li>',
    '</ul>',

    '<h2 id="a6-profiling-stack">二、四层生产性能画像（Profiling）方法论：从 Flight Recorder 到 ncu Warp Stall</h2>',
    '<p>面对万卡训练“莫名挂死在某一步”或“单步 MFU 从 52% 跌到 38%”，最忌讳盲目给上万张卡同时挂载全量 CUDA Profiler（不仅瞬时写爆共享存储，且采样开销自身会扭曲时序）。成熟 Infra 团队严格遵循<strong>自顶向下、逐级缩放的四层生产性能画像漏斗</strong>，先用零开销工具锁死问题节点与阶段，再用微秒级与周期级显微镜挖出真正根因：</p>',

    '<figure class="diagram-figure">',
    '  <div class="diagram-scroll">',
    '    <svg class="tech-diagram" viewBox="0 0 760 388" role="img" aria-label="图 A6-2：四层生产性能画像决策树漏斗（Flight Recorder、Kineto、nsys 到 ncu SOL 与四大 Warp Stall 根因）">',
    '      <defs>',
    '        <marker id="a6-d2-arrow-solid" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-ink)" />',
    '        </marker>',
    '      </defs>',
    '      <rect x="0" y="0" width="760" height="388" rx="6" fill="var(--diag-bg)" />',
    '      <text x="380" y="25" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="700">四层生产性能画像决策漏斗：从万卡挂死首卡定位到单 Kernel Warp Stall 微架构归因</text>',

    '      <!-- Layer 1 -->',
    '      <rect x="26" y="42" width="708" height="58" rx="7" fill="var(--diag-coral)" stroke="var(--diag-coral-stroke)" stroke-width="1.4" />',
    '      <text x="44" y="65" fill="var(--diag-ink)" font-size="13" font-weight="700">L1 集群级 · PyTorch NCCL Flight Recorder（常驻内存环形缓冲区，近 0 开销）</text>',
    '      <text x="44" y="88" fill="var(--diag-ink)" font-size="12">专治：万卡挂死 / NCCL Timeout → 超时自动 Dump 最近 2,000 条集合通信 seq_id，分钟级揪出首个卡死 Rank 与坏链路</text>',

    '      <line x1="380" y1="100" x2="380" y2="116" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#a6-d2-arrow-solid)" />',

    '      <!-- Layer 2 -->',
    '      <rect x="56" y="120" width="648" height="58" rx="7" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.4" />',
    '      <text x="74" y="143" fill="var(--diag-ink)" font-size="13" font-weight="700">L2 框架级 · PyTorch Profiler + Kineto Trace（抽样 2–8 Rank，采集 2–3 步）</text>',
    '      <text x="74" y="166" fill="var(--diag-ink)" font-size="12">专治：DataLoader 阻塞、Python GIL / Dispatcher 延迟、算子级显存峰值与同步 .item() 隐形气泡</text>',

    '      <line x1="380" y1="178" x2="380" y2="194" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#a6-d2-arrow-solid)" />',

    '      <!-- Layer 3 -->',
    '      <rect x="86" y="198" width="588" height="58" rx="7" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.4" />',
    '      <text x="104" y="221" fill="var(--diag-ink)" font-size="13" font-weight="700">L3 节点级 · Nsight Systems (nsys) 全系统硬件时间线（CPU + GPU + NVLink + NIC）</text>',
    '      <text x="104" y="244" fill="var(--diag-ink)" font-size="12">专治：多流重叠气泡归因、CUDA Launch 间隙、NCCL 15% SM 税拉长计算核、OS 调度与 PCIe 争用</text>',

    '      <line x1="380" y1="256" x2="380" y2="272" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#a6-d2-arrow-solid)" />',

    '      <!-- Layer 4: ncu + 4 Warp Stall branches -->',
    '      <rect x="26" y="276" width="708" height="98" rx="7" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.4" />',
    '      <text x="44" y="298" fill="var(--diag-ink)" font-size="13" font-weight="700">L4 单核微架构级 · Nsight Compute (ncu)：SOL Compute/Memory % 屋顶线 + 四大 Warp Stall 根因</text>',

    '      <rect x="40" y="309" width="160" height="54" rx="5" fill="var(--diag-bg)" stroke="var(--diag-blue-stroke)" stroke-width="1.1" />',
    '      <text x="120" y="330" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">Long Scoreboard</text>',
    '      <text x="120" y="350" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">等 HBM/L2 → 提预取/融合</text>',

    '      <rect x="214" y="309" width="160" height="54" rx="5" fill="var(--diag-bg)" stroke="var(--diag-amber-stroke)" stroke-width="1.1" />',
    '      <text x="294" y="330" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">Wait / Short SB</text>',
    '      <text x="294" y="350" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">指令/SMEM 依赖→展开</text>',

    '      <rect x="388" y="309" width="160" height="54" rx="5" fill="var(--diag-bg)" stroke="var(--diag-coral-stroke)" stroke-width="1.1" />',
    '      <text x="468" y="330" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">Barrier 停顿</text>',
    '      <text x="468" y="350" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">Warp 不均→均衡分块</text>',

    '      <rect x="562" y="309" width="158" height="54" rx="5" fill="var(--diag-bg)" stroke="var(--diag-green-stroke)" stroke-width="1.1" />',
    '      <text x="641" y="330" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">MIO Throttle</text>',
    '      <text x="641" y="350" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">Bank 冲突→Swizzle</text>',
    '    </svg>',
    '  </div>',
    '  <figcaption class="diagram-caption">图 A6-2：万卡集群四层生产性能画像决策漏斗——从零开销 NCCL Flight Recorder 挂死首卡定位逐层下钻至 ncu SOL 屋顶线与 Warp Stall 周期级剖析。</figcaption>',
    '</figure>',

    '<h3 id="a6-four-layer-funnel">1. L1–L3 全局诊断：Flight Recorder、Kineto 与 nsys 气泡归因</h3>',
    '<ol class="step-timeline">',
    '  <li class="step-item">',
    '    <div class="step-head"><span class="step-num">L1</span><span class="step-title">PyTorch NCCL / Gloo Flight Recorder：万卡挂死 60 秒锁定罪魁祸首</span><span class="step-badge">零性能损耗常驻</span></div>',
    '    <div class="step-body">在传统集群里，一旦出现 <code>Watchdog caught collective operation timeout</code>，16,384 张卡齐刷刷抛超时日志，根本分不清是谁先卡住拖死了大家。启用 <code>TORCH_NCCL_TRACE_BUFFER_SIZE=2000</code> 与 <code>TORCH_NCCL_DUMP_ON_TIMEOUT=1</code> 后，每个 Rank 在内存中以极轻量环形缓冲持续记录最近 <code>2,000</code> 条集合通信的 <code>pg_id</code>、全局单调序号 <code>seq_id</code>、通信张量形状与入队/完成状态（<strong>PyTorch 2.16</strong> 已进一步将 <strong>Gloo</strong> 集合通信纳入 Flight Recorder，补齐了 CPU 控制面卡死盲区）；挂死瞬间自动落盘 JSON/Pickle，横向扫描各通信组内<strong>已完成最大 <code>seq_id</code> 落后或处于 <code>scheduled/started</code> 未完成态的极少数 Rank</strong>，即可一举锁定卡死的那张 GPU 或故障交换端口！</div>',
    '  </li>',
    '  <li class="step-item">',
    '    <div class="step-head"><span class="step-num">L2</span><span class="step-title">PyTorch Profiler + Kineto Trace：框架调度与主机同步气泡透视</span><span class="step-badge">抽样 2–3 步</span></div>',
    '    <div class="step-body">借助 <code>torch.profiler.profile(schedule=...)</code> 跳过 Warmup 后仅对关键节点抽样 2 步并导出 Perfetto / Chrome Trace JSON，直接把 Python 栈帧、Autograd 反向算子、显存分配峰谷与底层 CUDA Kernel 一一连线。最常揪出的低级性能杀手是训练循环里无意残留的 <code>loss.item()</code>、<code>torch.cuda.synchronize()</code> 或动态形状触发的反复重编译与内存碎片 <code>cudaMalloc</code> 停顿。</div>',
    '  </li>',
    '  <li class="step-item">',
    '    <div class="step-head"><span class="step-num">L3</span><span class="step-title">Nsight Systems (<code>nsys</code>) / <code>rocprof</code> + 物理下界反证：谨防“假通信瓶颈”</span><span class="step-badge">微秒级全栈</span></div>',
    '    <div class="step-body"><code>nsys profile</code> 以极低开销同时采样 CPU 线程调度、CUDA Driver/Runtime API、GPU 多流执行区间、NVTX 自定义阶段标签、NVLink 与 NIC 流量，将 MFU 缺口精准切分为 Host Launch 气泡、暴露通信等待与单核效率三块。<strong>2026 年 12 月 15 日 vLLM 实战案例（<em>When the Trace Blamed All-Reduce</em>）</strong>给出了教科书级的物理下界反证：在 8&times;MI355X TP8 推理中，<code>rocprof</code> 时间线把 <strong><code>7.81 ms</code></strong> 跨卡耗时全算在了 AllReduce 头上——但手算物理传输下界（<code>39 MB</code> 双程流量 / <code>150–240 GB/s</code> &approx; <strong><code>0.17 ms</code></strong>）瞬间证伪“带宽不足”假说（实测等待竟是真实搬运的 <strong><code>30–49&times;</code></strong>！）；顺藤摸瓜清掉宿主机竞争卡顿（<code>130–160 ms</code>）、切回 AITER 核路径（跨卡错位暴降 <strong><code>460&times;</code></strong> 至 <code>0.017 ms</code>）并放宽 HIP Graph 捕获后，Decode 吞吐飙升 <strong><code>+63%</code></strong>、Prefill 飙升 <strong><code>+48%</code></strong>。同期 <strong>LMSysDojo（<code>arXiv:2612.31405</code>，2026-12-23）</strong>更进一步基于 100 个真实 vLLM/SGLang 性能 PR 沙盒证明：先通过<strong>结构化差距分析（Gap Analysis）</strong>结合 Profile 与屋顶线模型定量预测收益再动手改代码，分析智能体在 <code>K=50</code> 并行探索下已可达到人类系统专家端到端提速的 <strong><code>99.6%–103.8%</code></strong>！</div>',
    '  </li>',
    '</ol>',
    '<p>在 16,384 卡生产作业上执行在线 Profiling 必须严守<strong>“低扰动采样卫生规范（Fleet-Scale Profiling Hygiene）”</strong>，否则排查工具本身就会把训练拖入假性 Straggler 或冲垮共享存储：① <strong>极小代表集抽样</strong>——绝不对全部 16K Rank 同时开 Trace，而只挑选 <code>4–8</code> 个具有拓扑代表性的 Rank：主 Rank 0、PP 流水线首/中/末边界 Rank（捕获 1F1B 气泡差异）、疑似掉队的慢 Rank 及其同轨健康对照 Rank；② <strong>精准起止窗口</strong>——在训练脚本中用 <code>torch.cuda.profiler.start()/stop()</code> 与 Kineto <code>schedule(skip_first=20, wait=1, warmup=1, active=2)</code> 严控仅录稳态 <code>2 步</code>，剔除编译、首次 CUDA Allocator 扩容与冷缓存干扰；③ <strong>本地高速暂存与异步上传</strong>——将几十至数百 MB 的 <code>.nsys-rep</code> 与 Kineto JSON 优先写入节点本地 <code>/dev/shm</code> 内存盘或 NVMe SSD，待本步结束后由后台低优先级守护线程异步归档至对象存储，绝不让共享 Lustre/NFS 的元数据抖动反向污染待测的时间线！④ <strong>常驻轻量指标替代重采样</strong>——在 99.9% 的日常运行时间里，仅常驻 0 开销的 <strong>NCCL Flight Recorder</strong> 与每 10 步聚合一次的步耗时/显存重试计数器，只在 MFU 相对基线偏离超过 <code>3%</code> 时自动触发单步定向抓包。</p>',

    '<h3 id="a6-ncu-microarch">2. L4 核函数微架构显微镜：Nsight Compute (<code>ncu</code>) SOL 与 Warp Stall 解读</h3>',
    '<p>当 <code>nsys</code> 确认 GPU 忙得满满当当（零气泡）但实测 MFU / MBU 仍远低于 <a class="cross-link" href="#a1">A1</a> 物理下界，说明瓶颈藏在某个热点 CUDA / Triton Kernel 内部。此时对单一目标 Kernel 运行 <code>ncu --set full</code>（切忌对整步全部 Kernel 开 full，因重放收集硬件性能计数器会慢数十倍），核心盯紧三组决定性硬件指标：</p>',
    '<ul>',
    '  <li><strong>SOL（Speed-of-Light）Compute % vs Memory % 与 Roofline 落点</strong>：若 <code>SOL Memory &gt; 80%</code> 且 <code>SOL Compute &lt; 30%</code>，核函数已贴紧 HBM 带宽天花板，进一步优化只能靠<strong>算子融合（减少 HBM 往返）或降精度量化</strong>；若 <code>SOL Compute &gt; 80%</code>，已接近 Tensor Core 算力墙；最值得兴奋的是<strong>双低区（Compute &lt; 50% 且 Memory &lt; 50%）</strong>——说明核函数既没吃饱算力也没吃饱带宽，而是死在了延迟停顿、占用率不足或共享内存冲突上！</li>',
    '  <li><strong>四大决定性 Warp Stall Reasons（Warp 停顿归因）</strong>：① <strong><code>Stall Long Scoreboard</code></strong>：Warp 苦等来自 HBM/L2 的高延迟全局内存加载返回，根治手段为提高 TMA/<code>cp.async</code> 异步多级预取深度、增大共享内存分块复用或提升 L2 Hit Rate；② <strong><code>Stall Wait</code> / <code>Short Scoreboard</code></strong>：等待固定延迟算术流水线或共享内存读写依赖，需展开内循环增加指令级并行（ILP）或错开寄存器依赖链；③ <strong><code>Stall Barrier</code></strong>：线程块内 <code>__syncthreads()</code> 或 <code>mbarrier</code> 等待慢 Warp 齐步，根源常是负载划分不均（如变长序列未按长度均衡分块）或 Warp 角色分工失衡；④ <strong><code>Stall MIO Throttle</code></strong>：内存输入输出队列塞满，通常是 <strong>Shared Memory Bank Conflict（32-Bank 冲突）</strong>或高频特殊函数指令（SFU，如非近似 <code>exp/rsqrt</code>）拥堵，必须引入共享内存 <strong>Swizzle 异或寻址</strong>（详见 <a class="cross-link" href="#a2">A2</a>）。</li>',
    '  <li><strong>L2 缓存命中率（L2 Hit Rate）与 SM 占用率（Achieved Occupancy）</strong>：查看寄存器压力（Registers/Thread）是否因超额导致每 SM 驻留 Warp 数腰斩，丧失延迟隐藏能力；同时检查矩阵访存是否通过 L2 Persistent / Thread-Block Swizzling 提升跨 CTA 复用。</li>',
    '</ul>',
    '<p>将这套四层工具链与李博杰《深入理解 AI Infra》倡导的<strong>“两步差异归因法”</strong>合二为一，便形成了无懈可击的性能调优闭环：<strong>第一步</strong>先用 <a class="cross-link" href="#a1">A1</a> 屋顶线算出理论物理下界 <code>T_ideal = max(F / &Pi;_dense, R / &beta;_HBM)</code>，用实测步耗时 <code>T_real</code> 减去 <code>T_ideal</code> 明确到底还有多少真实优化空间；<strong>第二步</strong>用 L1–L3 把总差距 <code>T_real &minus; T_ideal</code> 精确劈成“主机发射/内存分配器停顿”“暴露集合通信等待”“NCCL SM 税拉长”和“单核微架构低效”四份账单，其中 PyTorch 隐蔽的 <strong>CUDA 缓存分配器碎片重试（<code>torch.cuda.memory_stats()["num_alloc_retries"]</code>）</strong>常在单张卡上触发 <code>50–200 ms</code> 的隐形全盘 <code>cudaFree/cudaMalloc</code> 阻塞，极易伪装成网络 Straggler，必须结合 <code>torch.cuda.memory._record_memory_history()</code> 内存时间线一并排查。下表汇总 L4 <code>ncu</code> 最核心的 6 项硬件计数器、健康基线与精准改码动作：</p>',
    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr><th scope="col"><code>ncu</code> 核心硬件计数器</th><th scope="col">微架构物理含义</th><th scope="col">健康 / 告警红线</th><th scope="col">源码级 CUDA / Triton 根治动作</th></tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><code>sm__throughput.avg.pct_of_peak</code><br><small>(SOL Compute %)</small></td><td>SM 计算单元持续吞吐占硬件理论峰值比例</td><td>GEMM/Attn 应 <code>&gt; 70%</code>；双低 <code>&lt; 50%</code> 必有停顿</td><td>核查 Tensor Core 指令占比（确认未退化回 FP32 SIMT）与分块波次尾效应（Tile Quantization）</td></tr>',
    '      <tr><td><code>gpu__dram_throughput.avg.pct_of_peak</code><br><small>(SOL Memory %)</small></td><td>HBM 显存带宽实测吞吐占峰值比例</td><td>Elementwise/Decode 应 <code>&gt; 75%</code>；低则访存未合并</td><td>改 128-bit 向量化宽载入（<code>float4</code>）、合并相邻算子融合减少 HBM 往返</td></tr>',
    '      <tr><td><code>smsp__warp_issue_stalled_long_scoreboard</code></td><td>Warp 等待高延迟 HBM / L2 全局载入数据的停顿占比</td><td>告警红线 <code>&gt; 25%</code></td><td>升级 TMA / <code>cp.async</code> 3–4 级异步软件流水线，增大共享内存瓦片复用并提升 L2 命中</td></tr>',
    '      <tr><td><code>smsp__warp_issue_stalled_mio_throttle</code></td><td>共享内存 / SFU 内存 IO 队列背压停顿占比</td><td>告警红线 <code>&gt; 15%</code></td><td>引入 <strong>XOR Swizzle</strong> 消灭 32-Bank 共享内存冲突；用近似指令替换高频 <code>exp/rsqrt</code></td></tr>',
    '      <tr><td><code>smsp__warp_issue_stalled_barrier</code></td><td>线程块在 <code>__syncthreads()</code> / <code>mbarrier</code> 空等慢 Warp</td><td>告警红线 <code>&gt; 15%</code></td><td>消除分支发散，均衡变长序列分块，或在 Hopper/Blackwell 改用 Warp-Specialized 生产者/消费者分工</td></tr>',
    '      <tr><td><code>lts__t_sector_hit_rate.pct</code> &amp; <code>warps_active</code></td><td>L2 缓存扇区命中率与有效 SM 占用率</td><td>L2 命中 <code>&lt; 40%</code> 或活跃 Warp <code>&lt; 30%</code></td><td>引入 CTA Thread-Block Swizzling 提升跨块 L2 复用；压低每线程寄存器数（<code>maxrregcount</code>）防溢出至 Local Mem</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',
    '<p>在日常排查 <code>nsys</code> 与 Kineto 时间线（Perfetto / Chrome Tracing）时，老练的系统工程师一眼就能通过<strong>五类标志性时间线波形（Signature Waveforms）</strong>秒判病灶归属，省去数小时盲猜：① <strong>梳齿状密集空隙（Comb-Tooth Host Gap）</strong>——GPU 流上每两个极短计算核之间均夹着几十微秒空白，铁证 CPU Python Dispatcher 发射过慢或算子未融合，立开 <code>torch.compile</code> / CUDA Graph 消除发射墙；② <strong>阶梯状尾等长条（Trailing Barrier Staircase）</strong>——多数 Rank 提前进入 <code>ncclKernel_AllReduce</code> 空等，唯独 1–2 个 Rank 计算条明显拖尾，锁定数据长度不均或硬件 Straggler；③ <strong>重叠区计算条集体拉宽（Stretched Compute Bar）</strong>——与 NCCL 通信流上下重叠的那段 GEMM 耗时比非重叠段长出 <code>15%–20%</code>，即 <a class="cross-link" href="#a5">A5</a> 剖析的 NCCL SM 占用税现形；④ <strong>单卡突发 50–200 ms 黑色真空带（Single-Rank Allocator Freeze）</strong>——伴随 <code>cudaFree</code> 同步调用与 <code>num_alloc_retries &gt; 0</code>，说明显存逼近上限触发 PyTorch 缓存分配器全局碎片整理，须调大 <code>PYTORCH_CUDA_ALLOC_CONF=expandable_segments:True</code> 或微降批长；⑤ <strong>无缝密实绿墙但 MFU 偏低（Dense Low-MFU Wall）</strong>——GPU 100% 忙碌零气泡却算力产出惨淡，直接转交 L4 <code>ncu</code> 按上表拆解 SOL 与 Warp Stall。</p>',

    '<h3 id="a6-profiling-code">3. 四层 Profiling、Flight Recorder 诊断与 SDC / Straggler 巡检工具链</h3>',
    '<div class="code-tabs" data-code-tabs>',
    '  <div class="code-tablist" role="tablist" aria-label="nsys 与 ncu 采集流水线及 SQLite 时间线气泡归因脚本">',
    '    <button type="button" role="tab" aria-selected="true">nsys / ncu / DCGM 采集命令 (bash)</button>',
    '    <button type="button" role="tab" aria-selected="false">nsys SQLite 气泡归因脚本 (python)</button>',
    '  </div>',
    '  <div class="code-tab-panel" role="tabpanel">',
    '    <pre class="code-block" data-title="nsys-ncu-profiling-pipeline.sh"><code data-lang="bash">#!/usr/bin/env bash\n' +
    '# 万卡生产四层性能画像与硬件健康采集标准命令集\n' +
    'set -euo pipefail\n' +
    '\n' +
    '# 1. L3: Nsight Systems 轻量抓取指定训练步窗口（配合代码 cudaProfilerStart/Stop）\n' +
    'nsys profile \\\n' +
    '  --trace=cuda,nvtx,osrt,cudnn,cublas \\\n' +
    '  --capture-range=cudaProfilerApi \\\n' +
    '  --capture-range-end=stop \\\n' +
    '  --cuda-memory-usage=true \\\n' +
    '  --nic-metrics=true \\\n' +
    '  --output="trace_rank${RANK:-0}_step100" \\\n' +
    '  python3 train_step_entry.py --profile-step 100\n' +
    '\n' +
    '# 导出 SQLite 以便脚本自动计算 GPU 活跃率、Host Launch 气泡与暴露 NCCL 占比\n' +
    'nsys export --type=sqlite --force-overwrite=true \\\n' +
    '  --output="trace_rank${RANK:-0}.sqlite" "trace_rank${RANK:-0}_step100.nsys-rep"\n' +
    '\n' +
    '# 2. L4: Nsight Compute 精准聚焦单一热点 Kernel（如 FlashMLA / GroupedGEMM）\n' +
    'ncu --set full \\\n' +
    '  --kernel-name "regex:.*(flash_mla|cutlass_grouped_gemm).*" \\\n' +
    '  --launch-skip 20 --launch-count 3 \\\n' +
    '  --metrics sm__throughput.avg.pct_of_peak_sustained_elapsed,\\\n' +
    'gpu__dram_throughput.avg.pct_of_peak_sustained_elapsed,\\\n' +
    'lts__t_sector_hit_rate.pct,\\\n' +
    'l1tex__data_bank_conflicts_pipe_lsu_mem_shared_op_ld.sum,\\\n' +
    'smsp__warp_issue_stalled_long_scoreboard_per_warp_active.pct,\\\n' +
    'smsp__warp_issue_stalled_mio_throttle_per_warp_active.pct \\\n' +
    '  -o "ncu_hotspot_rank0" python3 microbench_kernel.py\n' +
    '\n' +
    '# 3. 硬件先兆巡检：DCGM Level 3 诊断 + IB/NVLink 物理层 FEC 错帧与 Link Flap 检查\n' +
    'dcgmi diag -r 3 --verbose\n' +
    'perfquery -x 2&gt;/dev/null | grep -E "SymbolErrorCounter|LinkDownedCounter|PortXmitWait" || true\n' +
    'nvidia-smi nvlink -e | grep -E "Replay|Recovery|CRC" || true</code></pre>',
    '  </div>',
    '  <div class="code-tab-panel" role="tabpanel" hidden>',
    '    <pre class="code-block" data-title="nsys-bubble-attributor.py"><code data-lang="python"># 基于 nsys 导出 SQLite 的端到端 GPU 活跃度、Host 气泡与 NCCL 暴露通信自动归因\n' +
    'import sqlite3\n' +
    '\n' +
    'def merge_intervals(intervals):\n' +
    '    # 将多条 CUDA Stream 上重叠的 [start_ns, end_ns] 区间合并为真实墙钟并集\n' +
    '    if not intervals:\n' +
    '        return []\n' +
    '    ordered = sorted(intervals, key=lambda x: x[0])\n' +
    '    merged = [list(ordered[0])]\n' +
    '    for s, e in ordered[1:]:\n' +
    '        if s &lt;= merged[-1][1]:\n' +
    '            if e &gt; merged[-1][1]:\n' +
    '                merged[-1][1] = e\n' +
    '        else:\n' +
    '            merged.append([s, e])\n' +
    '    return merged\n' +
    '\n' +
    'def total_ns(intervals):\n' +
    '    return sum(e - s for s, e in intervals)\n' +
    '\n' +
    'def attribute_step_bubbles(sqlite_path):\n' +
    '    conn = sqlite3.connect(sqlite_path)\n' +
    '    cur = conn.cursor()\n' +
    '    rows = cur.execute(\n' +
    '        "SELECT k.start, k.end, s.value "\n' +
    '        "FROM CUPTI_ACTIVITY_KIND_KERNEL k "\n' +
    '        "JOIN StringIds s ON k.shortName = s.id"\n' +
    '    ).fetchall()\n' +
    '    conn.close()\n' +
    '    if not rows:\n' +
    '        return {"error": "no_kernels_found"}\n' +
    '\n' +
    '    win_start = min(r[0] for r in rows)\n' +
    '    win_end = max(r[1] for r in rows)\n' +
    '    wall_ns = max(win_end - win_start, 1)\n' +
    '\n' +
    '    comp_iv, comm_iv, all_iv = [], [], []\n' +
    '    for s, e, name in rows:\n' +
    '        all_iv.append((s, e))\n' +
    '        if "nccl" in name.lower() or "allreduce" in name.lower() or "alltoall" in name.lower():\n' +
    '            comm_iv.append((s, e))\n' +
    '        else:\n' +
    '            comp_iv.append((s, e))\n' +
    '\n' +
    '    all_busy = total_ns(merge_intervals(all_iv))\n' +
    '    comp_busy = total_ns(merge_intervals(comp_iv))\n' +
    '    exposed_comm = max(0, all_busy - comp_busy)\n' +
    '    host_idle_bubble = max(0, wall_ns - all_busy)\n' +
    '    return {\n' +
    '        "wall_ms": round(wall_ns / 1e6, 2),\n' +
    '        "compute_active_pct": round(100.0 * comp_busy / wall_ns, 2),\n' +
    '        "exposed_comm_pct": round(100.0 * exposed_comm / wall_ns, 2),\n' +
    '        "host_bubble_pct": round(100.0 * host_idle_bubble / wall_ns, 2),\n' +
    '    }</code></pre>',
    '  </div>',
    '</div>',

    '<div class="code-tabs" data-code-tabs>',
    '  <div class="code-tablist" role="tablist" aria-label="PyTorch NCCL Flight Recorder 开启配置与挂死首卡自动分析脚本">',
    '    <button type="button" role="tab" aria-selected="true">Flight Recorder + 自愈钩子 (bash)</button>',
    '    <button type="button" role="tab" aria-selected="false">Flight Recorder 挂死首卡解析 (python)</button>',
    '  </div>',
    '  <div class="code-tab-panel" role="tabpanel">',
    '    <pre class="code-block" data-title="flight-recorder-enable.sh"><code data-lang="bash">#!/usr/bin/env bash\n' +
    '# 万卡预训练生产常驻配置：NCCL Flight Recorder + 合理超时 + K8s/Slurm 自动隔离\n' +
    'set -euo pipefail\n' +
    '\n' +
    '# 1. 启用 PyTorch NCCL Flight Recorder（近零开销内存环形队列）\n' +
    'export TORCH_NCCL_TRACE_BUFFER_SIZE=2000\n' +
    'export TORCH_NCCL_DUMP_ON_TIMEOUT=1\n' +
    'export TORCH_NCCL_DEBUG_INFO_TEMP_FILE="/var/log/nccl_fr/dump_rank_"\n' +
    'export TORCH_NCCL_ASYNC_ERROR_HANDLING=1\n' +
    'export TORCH_NCCL_ENABLE_MONITORING=1\n' +
    'export TORCH_NCCL_HEARTBEAT_TIMEOUT_SEC=300  # 5 分钟心跳止损，拒绝白烧 60 分钟电费\n' +
    '\n' +
    '# 2. 启用 CUDA 确定性校验开关（仅在 SDC 二分取证重放时打开）\n' +
    'if [ "${SDC_REPLAY_MODE:-0}" = "1" ]; then\n' +
    '  export CUBLAS_WORKSPACE_CONFIG=":4096:8"\n' +
    '  export NCCL_ALGO="Ring"\n' +
    'fi\n' +
    '\n' +
    '# 3. 节点级自愈隔离阶梯：发现 XID 48/64/79/95 或 SDC 立即 cordon -&gt; drain -&gt; diag\n' +
    'quarantine_node() {\n' +
    '  local node="$1"\n' +
    '  local reason="$2"\n' +
    '  kubectl cordon "${node}" &amp;&amp; \\\n' +
    '    kubectl taint nodes "${node}" "ai-infra/unhealthy=${reason}:NoSchedule" --overwrite\n' +
    '  kubectl drain "${node}" --ignore-daemonsets --delete-emptydir-data --timeout=120s\n' +
    '  echo "[REMEDIATE] Node ${node} quarantined for ${reason}; dispatching DCGM L3 + Canary."\n' +
    '}\n' +
    '\n' +
    '# 4. 启动分布式训练并挂接超时自动首卡分诊脚本\n' +
    'mkdir -p /var/log/nccl_fr\n' +
    'torchrun --nnodes="${NNODES:-64}" --nproc_per_node=8 train_llm.py || \\\n' +
    '  python3 /opt/ops/flight_recorder_triage.py --dump-dir /var/log/nccl_fr</code></pre>',
    '  </div>',
    '  <div class="code-tab-panel" role="tabpanel" hidden>',
    '    <pre class="code-block" data-title="flight-recorder-triage.py"><code data-lang="python"># 解析全集群 PyTorch NCCL Flight Recorder 转储，自动揪出首个挂死 Rank 与通信组\n' +
    'import glob\n' +
    'import json\n' +
    'import os\n' +
    'from collections import defaultdict\n' +
    '\n' +
    'def triage_flight_recorder_dumps(dump_dir):\n' +
    '    # 读取各 Rank 在超时瞬间落盘的环形集合通信记录\n' +
    '    pg_rank_progress = defaultdict(dict)   # pg_name -&gt; {rank: (max_completed_seq, inflight_op)}\n' +
    '    for path in sorted(glob.glob(os.path.join(dump_dir, "dump_rank_*.json"))):\n' +
    '        with open(path, "r", encoding="utf-8") as fh:\n' +
    '            data = json.load(fh)\n' +
    '        rank = int(data["rank"])\n' +
    '        for entry in data.get("entries", []):\n' +
    '            pg = entry["process_group"]\n' +
    '            seq = int(entry["collective_seq_id"])\n' +
    '            state = entry.get("state", "unknown")\n' +
    '            prev_seq, prev_inflight = pg_rank_progress[pg].get(rank, (-1, None))\n' +
    '            if state == "completed" and seq &gt; prev_seq:\n' +
    '                pg_rank_progress[pg][rank] = (seq, prev_inflight)\n' +
    '            elif state in ("scheduled", "started"):\n' +
    '                pg_rank_progress[pg][rank] = (prev_seq, (seq, entry.get("profiling_name", "")))\n' +
    '\n' +
    '    suspects = []\n' +
    '    for pg, rank_map in pg_rank_progress.items():\n' +
    '        if not rank_map:\n' +
    '            continue\n' +
    '        # 多数健康 Rank 已推进到 seq_k 并等待；落后于中位进度的极少数 Rank 即为罪魁祸首\n' +
    '        seqs = sorted(v[0] for v in rank_map.values())\n' +
    '        median_seq = seqs[len(seqs) // 2]\n' +
    '        laggards = [\n' +
    '            {"rank": r, "completed_seq": s, "inflight": inf}\n' +
    '            for r, (s, inf) in rank_map.items()\n' +
    '            if s &lt; median_seq\n' +
    '        ]\n' +
    '        if laggards:\n' +
    '            suspects.append({\n' +
    '                "process_group": pg,\n' +
    '                "median_completed_seq": median_seq,\n' +
    '                "culprit_ranks": laggards[:8],\n' +
    '                "action": "Inspect dmesg XID, ibstat/mlxlink FEC errors and cordon culprit hosts",\n' +
    '            })\n' +
    '    return suspects</code></pre>',
    '  </div>',
    '</div>',

    '<pre class="code-block" data-title="sdc-canary-straggler-guard.py"><code data-lang="python"># 确定性 GEMM 黄金校验和 SDC 金丝雀 + 跨节点步耗时 Straggler 检测 + Young-Daly 求解器\n' +
    'import hashlib\n' +
    'import math\n' +
    'import statistics\n' +
    'import torch\n' +
    '\n' +
    'def run_deterministic_gemm_sdc_canary(device="cuda:0", dim=4096, repeats=12, golden_sha=None):\n' +
    '    # 在作业启动与节点回归烤机时执行高功耗确定性 GEMM，10 秒内揪出静默坏卡 (SDC)\n' +
    '    torch.use_deterministic_algorithms(True)\n' +
    '    torch.manual_seed(20260501)\n' +
    '    a = torch.randn((dim, dim), device=device, dtype=torch.bfloat16)\n' +
    '    b = torch.randn((dim, dim), device=device, dtype=torch.bfloat16)\n' +
    '    seen_hashes = set()\n' +
    '    for _ in range(repeats):\n' +
    '        out = torch.matmul(a, b)\n' +
    '        torch.cuda.synchronize(device)\n' +
    '        digest = hashlib.sha256(out.view(torch.uint16).cpu().numpy().tobytes()).hexdigest()\n' +
    '        seen_hashes.add(digest)\n' +
    '    if len(seen_hashes) != 1:\n' +
    '        raise RuntimeError(f"SDC_SELF_INCONSISTENT: {sorted(seen_hashes)}")\n' +
    '    digest = next(iter(seen_hashes))\n' +
    '    if golden_sha is not None and digest != golden_sha:\n' +
    '        raise RuntimeError(f"SDC_GOLDEN_MISMATCH: got={digest} expected={golden_sha}")\n' +
    '    return digest\n' +
    '\n' +
    'def detect_straggler_ranks(rank_step_ms, mad_threshold=4.5, min_ratio=1.12):\n' +
    '    # 用稳健中位数绝对偏差 (MAD) 在万卡步耗时中揪出降频/光模块抖动掉队者\n' +
    '    vals = list(rank_step_ms.values())\n' +
    '    med = statistics.median(vals)\n' +
    '    mad = max(statistics.median(abs(v - med) for v in vals), 1e-6)\n' +
    '    flagged = []\n' +
    '    for rank, ms in rank_step_ms.items():\n' +
    '        z_robust = 0.6745 * (ms - med) / mad\n' +
    '        if z_robust &gt;= mad_threshold and ms &gt;= med * min_ratio:\n' +
    '            flagged.append((rank, round(ms, 2), round(ms / med, 3)))\n' +
    '    return sorted(flagged, key=lambda x: x[1], reverse=True)\n' +
    '\n' +
    'def compute_young_daly_goodput(mtbf_min, ckpt_stall_min, t_rec_min, mfu=0.50):\n' +
    '    # 零重复计数的精确 Goodput 与 Young 最优检查点周期公式（对齐本章 16K H100 基准表）\n' +
    '    t_opt = math.sqrt(2.0 * ckpt_stall_min * mtbf_min)\n' +
    '    t_active = mtbf_min * (t_opt / (t_opt + ckpt_stall_min))\n' +
    '    ettr = t_active / (mtbf_min + t_rec_min)\n' +
    '    rollback_loss = (0.5 * t_opt) / t_active\n' +
    '    goodput = mfu * ettr * (1.0 - rollback_loss)\n' +
    '    return {\n' +
    '        "t_ckpt_opt_min": round(t_opt, 2),\n' +
    '        "ettr_pct": round(ettr * 100.0, 2),\n' +
    '        "rollback_loss_pct": round(rollback_loss * 100.0, 2),\n' +
    '        "goodput_pct": round(goodput * 100.0, 2),\n' +
    '    }</code></pre>',

    '<details class="optional-deep deep-spec">',
    '  <summary>确定性二分重放取证协议：如何在 30 分钟内铁证区分“硬件 SDC”与“数据毒样本 / 学习率尖峰”？</summary>',
    '  <div class="optional-deep-body" id="a6-deep-sdc-replay">',
    '    <p>线上训练一旦爆发突发 Loss Spike（例如 <code>Loss</code> 在 1 步内从 <code>1.85</code> 跳到 <code>4.20</code> 且梯度范数暴涨 <code>50&times;</code>）但 <code>dmesg</code> 零 XID 报错，团队常陷入“算法怪硬件、硬件怪数据”的扯皮泥潭。规范的 30 分钟铁证取证协议分三步走：① <strong>隔离原池并在认证健康池确定性重放</strong>：从故障步前最近的 Checkpoint 拉起作业，开启 <code>CUBLAS_WORKSPACE_CONFIG=:4096:8</code> 与固定数据切片指针，在另一组刚通过确定性 GEMM 金丝雀的健康节点上原位重跑该 50 步窗口。② <strong>双分支定性</strong>：若健康池在完全相同的 Global Step <code>100%</code> 复现完全一致的 Loss 曲线，则 100% 排除硬件 SDC，问题锁定在<strong>该批次数据毒样本（异常超长乱码/空梯度）或优化器数值失稳</strong>（参考 DeepSeek-V3 / Kimi K2 <code>arXiv:2507.20534</code> 零尖峰控制与 <a class="cross-link" href="#b3">B3</a> 梯度裁剪/Muon/QK-Clip）；反之，若健康池平滑越过该步，则 100% 确诊<strong>原节点集合存在硬件 SDC 坏卡</strong>！③ <strong>原池全量压力金丝雀追凶</strong>：不要只在冷机状态下跑单次矩阵乘（不少 Vmin/热敏感 SDC 仅在满载高功耗高温下触发），而是在原节点集合上连续跑 5 分钟高功耗 <code>BF16 + FP8</code> 确定性 GEMM 烤机并逐卡比对多数派哈希，立刻揪出潜伏坏卡并永久隔离。</p>',
    '  </div>',
    '</details>',

    '<h2 id="a6-goodput-ettr">三、Goodput、ETTR、Young-Daly 最优检查点周期与集群自愈体系</h2>',
    '<p>万卡集群运维最终要向公司算力预算负责。把单步峰值 <code>MFU</code> 冲到 <code>55%</code> 固然令人振奋，但如果集群因为缺乏异步快照与热备顶替，频繁故障重启导致有效训练时间占比（ETTR）跌到 <code>70%</code>、每次宕机还要白白回滚半小时训练进度，那么花掉数亿美元采购的 GPU 实际上有一半在空烧电费！</p>',

    '<h3 id="a6-goodput-metrics">1. 四大顶层效率指标辨析：MFU vs MBU vs ETTR vs 端到端 Goodput</h3>',
    '<div class="compare-grid">',
    '  <div class="compare-col" data-tone="info">',
    '    <p class="compare-col-title">单步硬件效率：MFU 与 MBU</p>',
    '    <p><strong>MFU（Model FLOPs Utilization）</strong>衡量单步有效模型算力占 GPU 稠密峰值算力的比例（大模型预训练优良基线 <code>40%–55%</code>）；<strong>MBU（Model Bandwidth Utilization）</strong>衡量 Decode 等带宽受限步的真实字节吞吐占 HBM 峰值带宽比例。两者只看“正常跑着的那 1 步快不快”，完全屏蔽了宕机、重启、写盘阻塞与回滚损失。</p>',
    '  </div>',
    '  <div class="compare-col" data-tone="ok">',
    '    <p class="compare-col-title">集群级北极星：ETTR 与端到端 Goodput</p>',
    '    <p><strong>ETTR（Effective Training Time Ratio）</strong>是作业处于有效前向/反向迭代推进状态的墙钟时间占总集群租用墙钟的比例（剔除故障检出、重启恢复与同步写 Checkpoint 阻塞；Meta 16K H100 54 天实测 <code>&gt; 90%</code>）。在此基础上再扣除因未及时落盘而白做的回滚步占比（<code>Rollback_Loss</code>），即得真正反映算力回报的 <strong>端到端 Goodput</strong>。</p>',
    '  </div>',
    '</div>',

    '<h3 id="a6-young-daly">2. 零重复计数 Goodput 与 Young-Daly 最优 Checkpoint 周期定量推导</h3>',
    '<p>经典 <strong>Young（1974）/ Daly（2006）</strong>理论回答了万卡训练最核心的权衡：Checkpoint 写得太频繁，每次阻塞训练 <code>C_ckpt</code> 累积损耗巨大；写得太稀疏，一旦撞上每 <code>M = 185.58 分钟</code> 一次的集群故障，平均白白丢失 <code>T_ckpt / 2</code> 的宝贵进度！建立严格无重复计数的集群周期模型（每个平均故障周期总墙钟为 <code>M + T_rec</code>，其中 <code>T_rec</code> 为单次故障检出、节点摘除、热备替换与加载权重恢复耗时）：</p>',

    '<div class="formula-card">',
    '  <div class="formula-header"><span>Young-Daly 最优检查点间隔与零重复计数 Goodput 恒等式</span><span class="formula-tag">GOODPUT &amp; YOUNG-DALY · A6</span></div>',
    '  <div class="formula-expr">' +
    '① 最优检查点周期：T_ckpt* ≈ sqrt(2 · C_ckpt · M)     （Daly 一阶修正：sqrt(2·C·M) - C）\n' +
    '② 周期有效运行墙钟：T_active = M · [T_ckpt* / (T_ckpt* + C_ckpt)]\n' +
    '③ 有效训练时间占比：ETTR = T_active / (M + T_rec)\n' +
    '④ 平均回滚损失占比：Rollback_Loss = (T_ckpt* / 2) / T_active\n' +
    '⑤ 端到端有效算力：Goodput = MFU × ETTR × (1 - Rollback_Loss)\n' +
    '⇒ 化简恒等式：Goodput = MFU × [(T_active - T_ckpt* / 2) / (M + T_rec)]' +
    '</div>',
    '  <dl class="formula-legend">',
    '    <div><dt>M (MTBF_cluster)</dt><dd>整群平均无故障间隔（Meta 16,384 H100 实测为 185.58 分钟 = 3.093 小时）</dd></div>',
    '    <div><dt>C_ckpt</dt><dd>单次写 Checkpoint 阻塞 GPU 算力推进的同步停顿耗时（同步落盘 5 min vs 异步内存快照 15 s）</dd></div>',
    '    <div><dt>T_rec</dt><dd>单次故障检出、隔离换机与加载 Checkpoint 恢复训练的平均修复时间（常规 10 min vs 热备 3 min）</dd></div>',
    '    <div><dt>MFU</dt><dd>稳态单步模型算力利用率基准（下表统一取 MFU = 50.0% 测算）</dd></div>',
    '  </dl>',
    '  <p class="formula-intuition"><strong>震撼算力收益对比：</strong>在 16,384 卡 H100（<code>M = 185.58 min, MFU = 50%</code>）上，仅靠把<strong>同步写盘（<code>C = 5 min</code>）</strong>升级为 <strong>ByteCheckpoint（<code>arXiv:2407.20143</code>）/ 内存 RDMA 异步双缓冲快照（<code>C = 15 s</code>）</strong>，最优检查点周期从 <code>43.08 分钟</code>缩短至 <code>9.63 分钟</code>，有效 Goodput 就从 <strong><code>37.00%</code></strong> 跃升至 <strong><code>45.01%</code>（净增 <code>+8.01 个百分点</code> / <code>+21.64%</code>，白白凭空多出 <code>+3,546</code> 张等效满载 H100！）</strong>；再叠加<strong>热备节点池 + 内存 RDMA 秒级恢复</strong>（Wang et al. <em>Gemini</em>, SOSP 2023 实现 &gt;13&times; 内存恢复提速；PyTorch <strong>TorchFT</strong> / <strong>ByteRobust</strong> <code>arXiv:2509.16293</code>）将 <code>T_rec</code> 从 <code>10 min</code> 压至 <code>3 min</code>，Goodput 更冲上 <strong><code>46.68%</code>（较基线暴涨 <code>+26.2%</code>）</strong>！</p>',
    '</div>',

    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr><th scope="col">16,384 H100 容错与快照方案（M=185.58m, MFU=50%）</th><th scope="col" class="num">阻塞 C_ckpt</th><th scope="col" class="num">最优周期 T* (Daly)</th><th scope="col" class="num">写盘开销</th><th scope="col" class="num">平均回滚 T*/2</th><th scope="col" class="num">ETTR</th><th scope="col" class="num">Rollback Loss</th><th scope="col" class="num">有效 Goodput</th></tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>Sync Disk 同步落盘</strong>（<code>T_rec = 10 min</code>）</td><td class="num">5.0 min</td><td class="num"><strong>43.08 min</strong> (38.08)</td><td class="num">10.40%</td><td class="num">21.54 min</td><td class="num"><strong>85.02%</strong></td><td class="num"><strong>12.95%</strong></td><td class="num"><strong>37.00%</strong></td></tr>',
    '      <tr><td><strong>Async Staging 异步快照</strong>（<code>T_rec = 10 min</code>）</td><td class="num"><strong>15 s</strong> (0.25m)</td><td class="num"><strong>9.63 min</strong> (9.38)</td><td class="num">2.53%</td><td class="num">4.82 min</td><td class="num"><strong>92.49%</strong></td><td class="num"><strong>2.66%</strong></td><td class="num"><strong>45.01%</strong> (+21.64%)</td></tr>',
    '      <tr><td><strong>Sync Disk + 热备池</strong>（<code>T_rec = 3 min</code>）</td><td class="num">5.0 min</td><td class="num">43.08 min</td><td class="num">10.40%</td><td class="num">21.54 min</td><td class="num">88.18%</td><td class="num">12.95%</td><td class="num">38.38%</td></tr>',
    '      <tr><td><strong>Async + 热备池 / 内存 RDMA</strong>（<code>T_rec = 3 min</code>）</td><td class="num"><strong>15 s</strong> (0.25m)</td><td class="num"><strong>9.63 min</strong></td><td class="num">2.53%</td><td class="num">4.82 min</td><td class="num"><strong>95.92%</strong></td><td class="num"><strong>2.66%</strong></td><td class="num"><strong>46.68%</strong> (+26.2%)</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',

    '<details class="optional-deep deep-derivation">',
    '  <summary>Young-Daly 最优周期的微积分极值推导与“为何不能直接相减重复扣费”的代数证明</summary>',
    '  <div class="optional-deep-body">',
    '    <p><strong>1. Young (1974) 一阶最优化推导</strong>：设在集群平均无故障运行时间 <code>M</code> 内，每隔 <code>T</code> 分钟保存一次 Checkpoint，每次阻塞耗时 <code>C</code> 分钟。则在单位有效计算时间内，用于写 Checkpoint 的时间开销占比为 <code>C / T</code>；假设硬件故障在相邻两次检查点之间近似均匀到达，单次宕机平均回滚浪费 <code>T / 2</code> 分钟有效计算，摊到平均无故障周期 <code>M</code> 上的回滚损失占比为 <code>(T / 2) / M = T / (2M)</code>。令总浪费率函数 <code>L(T) = C / T + T / (2M)</code> 对 <code>T</code> 求一阶导数并令其为零：<code>dL/dT = &minus;C / T^2 + 1 / (2M) = 0</code>，立得唯一全局极小值点 <strong><code>T* = sqrt(2 &middot; C &middot; M)</code></strong>（此时写盘开销 <code>C / T*</code> 与平均回滚损失 <code>T* / (2M)</code> 恰好严格相等，均为 <code>sqrt(C / (2M))</code>）。Daly（2006）进一步保留泊松到达的高阶项，得到更精确的闭式近似 <code>T_Daly* &approx; sqrt(2CM) &minus; C</code>（代入 <code>C=5, M=185.58</code> 得 <code>43.08 &minus; 5 = 38.08 min</code>）。</p>',
    '    <p><strong>2. 零重复计数 Goodput 恒等式的严格性</strong>：工程文档中常犯的算术错误，是把写盘阻塞、故障恢复与回滚三项百分比盲目连减（甚至在 <code>ETTR</code> 里扣一次写盘、在回滚里又拿总墙钟当分母导致重复扣费）。严格按时间守恒分解单次完整周期总墙钟 <code>T_cycle = M + T_rec</code>：在 <code>M</code> 分钟正常运行时段内，GPU 交替执行有效训练 <code>T*</code> 与写盘阻塞 <code>C</code>，因此真实推进训练的活跃墙钟为 <code>T_active = M &middot; T* / (T* + C)</code>，由此 <code>ETTR = T_active / (M + T_rec)</code>；而在故障降临那一刻，我们损失的是 <code>T_active</code> 中最后未落盘的那 <code>T* / 2</code> 分钟，故 <code>Rollback_Loss = (T* / 2) / T_active</code>。将两者相乘得 <code>ETTR &times; (1 &minus; Rollback_Loss) = (T_active &minus; T*/2) / (M + T_rec)</code>——分子分母严丝合缝，完全杜绝重复计数！</p>',
    '  </div>',
    '</details>',

    '<figure class="diagram-figure">',
    '  <div class="diagram-scroll">',
    '    <svg class="tech-diagram" viewBox="0 0 760 386" role="img" aria-label="图 A6-3：Young-Daly 同步与异步检查点总损耗 U 型曲线对照及 24-48h Burn-In 到 RMA 自愈处置阶梯图">',
    '      <defs>',
    '        <marker id="a6-d3-arrow-solid" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-ink)" />',
    '        </marker>',
    '      </defs>',
    '      <rect x="0" y="0" width="760" height="386" rx="6" fill="var(--diag-bg)" />',
    '      <text x="380" y="25" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="700">Young-Daly 检查点损耗优化（上）与万卡 24–48h Burn-In 自愈处置阶梯（下）</text>',

    '      <!-- Top Band: Young-Daly U-curves -->',
    '      <rect x="18" y="40" width="724" height="174" rx="8" fill="var(--diag-slate)" stroke="var(--diag-slate-stroke)" stroke-width="1.3" />',
    '      <text x="34" y="61" fill="var(--diag-ink)" font-size="13" font-weight="700">16,384 卡集群（M=185.58m）：写盘阻塞 + 平均回滚总损耗率随检查点周期 T_ckpt 演化</text>',

    '      <!-- Axes: x in [78, 490] (T_ckpt 5..120m), y in [76, 182] (Loss 0..45%) -->',
    '      <line x1="78" y1="182" x2="494" y2="182" stroke="var(--diag-ink)" stroke-width="1.4" />',
    '      <line x1="78" y1="76" x2="78" y2="182" stroke="var(--diag-ink)" stroke-width="1.4" />',
    '      <text x="70" y="83" text-anchor="end" fill="var(--diag-ink-muted)" font-size="12">40%</text>',
    '      <text x="70" y="132" text-anchor="end" fill="var(--diag-ink-muted)" font-size="12">20%</text>',
    '      <text x="70" y="184" text-anchor="end" fill="var(--diag-ink-muted)" font-size="12">0%</text>',

    '      <!-- X ticks -->',
    '      <text x="112" y="198" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">9.6m</text>',
    '      <text x="224" y="198" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">43.1m</text>',
    '      <text x="352" y="198" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">80m</text>',
    '      <text x="478" y="198" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">120m</text>',

    '      <!-- Sync U-curve (C=5m): min ~22% at T*=43.1m (x=224, y=126) -->',
    '      <polyline points="92,82 130,108 176,121 224,126 290,119 370,108 478,92" fill="none" stroke="var(--diag-coral-stroke)" stroke-width="2.5" />',
    '      <circle cx="224" cy="126" r="4.5" fill="var(--diag-coral-stroke)" />',
    '      <text x="266" y="99" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="600">Sync C=5m: 谷底 22.0% 损耗</text>',

    '      <!-- Async U-curve (C=15s): min ~5.1% at T*=9.63m (x=112, y=168) -->',
    '      <polyline points="86,158 112,168 176,162 248,150 352,134 478,116" fill="none" stroke="var(--diag-green-stroke)" stroke-width="2.5" />',
    '      <circle cx="112" cy="168" r="4.5" fill="var(--diag-green-stroke)" />',
    '      <text x="262" y="172" text-anchor="start" fill="var(--diag-ink)" font-size="12" font-weight="600">Async C=15s: 谷底仅 5.1% (+3,546 卡!)</text>',

    '      <!-- Right callout box in top band -->',
    '      <rect x="514" y="76" width="212" height="122" rx="6" fill="var(--diag-bg)" stroke="var(--diag-green-stroke)" stroke-width="1.2" />',
    '      <text x="620" y="98" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">核心工程杠杆</text>',
    '      <text x="620" y="120" text-anchor="middle" fill="var(--diag-ink)" font-size="12">1. ByteCheckpoint 双缓冲</text>',
    '      <text x="620" y="140" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">GPU→Host 拷贝仅阻塞 15s</text>',
    '      <text x="620" y="162" text-anchor="middle" fill="var(--diag-ink)" font-size="12">2. 内存 RDMA + 热备池</text>',
    '      <text x="620" y="182" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">T_rec 10m→3m 守 ETTR 96%</text>',

    '      <!-- Bottom Band: Burn-In & Self-Healing Ladder -->',
    '      <rect x="18" y="226" width="724" height="146" rx="8" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.4" />',
    '      <text x="34" y="249" fill="var(--diag-ink)" font-size="13" font-weight="700">新机上线 24–48h Burn-In 烤机筛查与线上分钟级自愈隔离阶梯（Cordon → RMA）</text>',

    '      <rect x="32" y="264" width="124" height="62" rx="6" fill="var(--diag-coral)" stroke="var(--diag-coral-stroke)" stroke-width="1.2" />',
    '      <text x="94" y="288" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">1. 异常检出</text>',
    '      <text x="94" y="309" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">XID / SDC / Flap</text>',

    '      <line x1="156" y1="295" x2="174" y2="295" stroke="var(--diag-ink)" stroke-width="1.8" marker-end="url(#a6-d3-arrow-solid)" />',

    '      <rect x="178" y="264" width="124" height="62" rx="6" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.2" />',
    '      <text x="240" y="288" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">2. Cordon/Drain</text>',
    '      <text x="240" y="309" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">摘除+热备顶替</text>',

    '      <line x1="302" y1="295" x2="320" y2="295" stroke="var(--diag-ink)" stroke-width="1.8" marker-end="url(#a6-d3-arrow-solid)" />',

    '      <rect x="324" y="264" width="124" height="62" rx="6" fill="var(--diag-bg)" stroke="var(--diag-blue-stroke)" stroke-width="1.2" />',
    '      <text x="386" y="288" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">3. DCGM L3 复检</text>',
    '      <text x="386" y="309" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">GEMM 金丝雀烤机</text>',

    '      <line x1="448" y1="295" x2="466" y2="295" stroke="var(--diag-ink)" stroke-width="1.8" marker-end="url(#a6-d3-arrow-solid)" />',

    '      <rect x="470" y="264" width="120" height="62" rx="6" fill="var(--diag-bg)" stroke="var(--diag-slate-stroke)" stroke-width="1.2" />',
    '      <text x="530" y="288" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">4. Reboot / Reset</text>',
    '      <text x="530" y="309" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">通过则回热备池</text>',

    '      <line x1="590" y1="295" x2="608" y2="295" stroke="var(--diag-ink)" stroke-width="1.8" marker-end="url(#a6-d3-arrow-solid)" />',

    '      <rect x="612" y="264" width="116" height="62" rx="6" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.2" />',
    '      <text x="670" y="288" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">5. 永久 RMA</text>',
    '      <text x="670" y="309" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">XID 64 / 复发 SDC</text>',

    '      <text x="380" y="356" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="600">新机入池前必过 24–48h 满载 Burn-In（HPL / AllReduce / GEMM 烤机），过滤“婴儿期早夭”坏卡与劣化光模块</text>',
    '    </svg>',
    '  </div>',
    '  <figcaption class="diagram-caption">图 A6-3：Young-Daly 同步落盘与异步快照总损耗率曲线（上），以及从异常发现到 Cordon、DCGM 复检、重启回池或永久 RMA 的自愈处置阶梯（下）。</figcaption>',
    '</figure>',

    '<h3 id="a6-burnin-recovery">3. 24–48 小时 Burn-In 烤机、热备顶替与零人工值守自愈</h3>',
    '<p>硬件故障率严格遵循经典浴盆曲线（Bathtub Curve）：新上架或刚维修回来的 GPU 节点与 400G/800G 光模块在最初 48 小时内的失效率（“婴儿期早夭”）高达稳态期的数倍。ByteDance MegaScale（USENIX NSDI 2024）、Meta Llama-3 以及 <strong>ByteRobust</strong>（<code>arXiv:2509.16293</code>）共同验证了一套标准集群准入与自愈生命周期：</p>',
    '<ul>',
    '  <li><strong>准入前 24–48h 满载 Burn-In（烤机筛选）</strong>：任何新节点与 RMA 回池节点绝不允许直接塞进万卡主作业，必须先在隔离烤机区连续 <code>24–48 小时</code>跑满功耗 GEMM 矩阵乘、HBM 显存全地址压力测试、<code>nccl-tests</code> 全节点 AllReduce 与确定性 SDC 金丝雀，把热降频、Row Remapping 边际卡、弱光模块提前筛除。</li>',
    '  <li><strong>全自动自愈阶梯（<code>cordon &rarr; drain &rarr; DCGM diag &rarr; reboot &rarr; RMA</code>）</strong>：集群控制面常驻轻量守护探针，一旦收到 XID 48/64/79/95、Flight Recorder 挂死首卡或光模块 FEC 爆表告警，30 秒内自动执行 <code>cordon</code> 禁止新调度、排空作业并从预热好的 <strong>Hot-Spare 热备节点池（通常预留 1%–2% 冗余节点）</strong>秒级顶替拉起作业（配合 PyTorch <strong>TorchFT</strong> Lighthouse 协调器或 ByteCheckpoint 异步快速重分片加载，令 <code>T_rec &le; 3 分钟</code>）；被摘除节点自动进入后台诊断流，通过 <code>DCGM Diag L3</code> 与冷启复测的偶发故障机自动回归热备池，未通过或 7 天内反复复发（Lemon Node，“柠檬节点”）直接锁定生成硬件 RMA 报修工单。</li>',
    '</ul>',
    '<p>纵观近三年万卡级容错与检查点系统的演进，业界已经彻底跨越了“停机落盘 &rarr; 人工拉起”的作坊阶段，迈入三代渐进式高可用架构：</p>',
    '<ol class="step-timeline">',
    '  <li class="step-item">',
    '    <div class="step-head"><span class="step-num">GEN 1</span><span class="step-title">同步共享存储落盘（POSIX / Lustre / GPFS）</span><span class="step-badge">C=5–10m · Goodput ~37%</span></div>',
    '    <div class="step-body">全部 2,048 台节点在同一步停下 GPU 计算，同时向并行文件系统倾泻数十 TB 优化器状态，瞬间打爆元数据服务器与存储带宽，不仅每次同步阻塞 5–10 分钟，故障重拉时读盘同样面临严重的读风暴，整群 Goodput 被死死压在 40% 以下。</div>',
    '  </li>',
    '  <li class="step-item">',
    '    <div class="step-head"><span class="step-num">GEN 2</span><span class="step-title">三级异步快照 + 内存 RDMA 备份（ByteCheckpoint / Gemini）</span><span class="step-badge">C=15s · Goodput ~45–47%</span></div>',
    '    <div class="step-body"><strong>ByteCheckpoint</strong>（NSDI 2025，<code>arXiv:2407.20143</code>）与 <strong>Gemini</strong>（SOSP 2023）将持久化拆成三级流水：GPU 仅用 <strong><code>~15 秒</code></strong>经 PCIe 将参数与优化器状态拷贝至本地锁页主机内存（Host Pinned DRAM）后立刻恢复训练；后台 CPU 线程一方面经 RDMA 把快照互备到邻居节点内存（故障重启时直接内存秒级拉回，实现 <code>&gt;13&times;</code> 恢复提速），另一方面低优先级异步落盘至对象存储并支持跨并行度无冗余自动重分片（Zero-Redundancy Resharding）。</div>',
    '  </li>',
    '  <li class="step-item">',
    '    <div class="step-head"><span class="step-num">GEN 3</span><span class="step-title">局部副本弹性容错与零停机摘除（PyTorch TorchFT / ByteRobust）</span><span class="step-badge">秒级局部自愈</span></div>',
    '    <div class="step-body">面向数万至十万卡规模，全集群集体陪葬式重启已触碰物理极限。<strong>PyTorch TorchFT</strong>（<code>github.com/meta-pytorch/torchft</code>）通过轻量 <strong>Lighthouse 协调器</strong>把作业拆分为多个半自治数据并行副本组（Replica Groups）：任一副本内某卡故障仅隔离该单个副本，其余健康副本以动态 Quorum 权重无缝继续推进训练；待热备节点顶替并从健康副本内存直接拉取最新权重追平步数后热插拔归队，结合 <strong>ByteRobust</strong>（<code>arXiv:2509.16293</code>）的自动化根因诊断，将全群中断停机时间压缩至秒级！</div>',
    '  </li>',
    '</ol>',
    '<p>最后，在万卡数据中心落地运维还必须面对一项超越纯软件范畴的<strong>兆瓦级供电与热瞬态治理（Power Ramp / <code>di/dt</code> Governance）</strong>：一座 16,384 卡 H100 集群单 IT 负载就高达 <strong><code>~11.5 MW</code></strong>（GB200/Rubin 超节点集群更迈向 <code>20–30 MW</code>）。如果全部 16,384 张卡在同步写 Checkpoint、NCCL 集体超时或作业重启的同一秒内把功耗从 11.5 MW 瞬间砸到 2 MW 并在 10 秒后又瞬间拉回 11.5 MW，剧烈的兆瓦级阶跃会直接冲击数据中心变电站变压器与机柜配电母线，反过来诱发大面积供电跌落与级联 XID 79 / SDC！因此顶尖万卡集群会在写盘与重启窗口插入<strong>交错斜坡软启停（Staggered Power Ramp）</strong>或后台轻量占位功耗核（Dummy Load Kernel），把整场功率波动斜率控制在电网安全包络线内——这也是从“百卡算法调参”真正跨入“万卡基础设施工程”的分水岭。</p>',
    '<p>值得注意的是，本章建立的可靠性底座不仅守护万卡预训练集群，更与 <a class="cross-link" href="#a4">A4</a> 大规模线上推理集群的 SRE 体系一脉相承：训练侧的核心北极星是 <strong>Training Goodput = <code>MFU &times; ETTR &times; (1 &minus; Rollback)</code></strong>，追求的是百天维度内零回滚、高持续算力输出；推理侧的核心北极星是 <strong>Serving Goodput（满足 TTFT 与 ITL 双重 SLA 约束的合规 QPS / GPU）</strong>，要求单台 P 节点或 D 节点遭遇 XID 79 / 光模块闪断时，Smart Router 在 5 秒内完成摘流并把活跃请求平滑重路由，绝不允许一颗坏卡通过 Wide-EP All-to-All 同步组把整组 EP320 池子拖入超时雪崩。两套业务形态看似迥异，底层倚仗的却完全是同一套 24–48h Burn-In 准入、XID 自动化分诊、确定性 GEMM 金丝雀与光链路先兆预测基础设施。</p>',
    '<p>在真正摁下为期两个月、耗资数千万美元的万卡预训练正式启动键之前，顶级 AI Infra 团队还会强制执行一轮<strong>“端到端上线前混沌演练与热压验收（Pre-Flight Chaos &amp; Thermal Governance）”</strong>，确保容错链路绝不是停留在纸面上的幻觉：</p>',
    '<ul>',
    '  <li><strong>三级弱缩放 MFU 阶梯验收（Weak-Scaling Gate）</strong>：依次在 <code>8 卡 &rarr; 512 卡 &rarr; 4,096 卡 &rarr; 16,384 卡</code> 上运行相同单卡微批与 5D 并行拓扑，硬性要求万卡相对单机的单步 MFU 衰减严格控制在 <code>&le; 3%–5%</code> 以内；若在 512 卡就出现超过 8% 的跌落，说明 Rail-Optimized 拓扑绑定、AllReduce 桶切分或光链路存在隐患，严禁带病扩群。</li>',
    '  <li><strong>全链路主动故障注入演练（Chaos Fault Injection Drill）</strong>：在全尺寸作业稳定跑满 100 步后，刻意对随机 1 个节点注入 <code>SIGKILL</code> / 禁用 1 个 IB 端口 / 模拟触发 XID 告警，实地掐表验收四大硬指标：① Watchdog + <strong>NCCL Flight Recorder</strong> 是否在 <code>&le; 15 秒</code>内精确转储并自动定位到被注入故障的唯一肇事节点；② 集群控制面是否在 <code>&le; 30 秒</code>内完成 <code>cordon</code> 隔离与热备池顶替调度；③ ByteCheckpoint / TorchFT 恢复耗时 <code>T_rec</code> 是否严守 <code>&le; 3 分钟</code>红线；④ 断点续训后的 Loss 曲线、学习率调度器与数据切片游标是否严格无缝衔接（无尖峰、无重复消费同一批样本）。</li>',
    '  <li><strong>液冷冷板温差（Cold-Plate &Delta;T）与热降频早筛</strong>：迈入 <code>120–130 kW/柜</code> 的直触式液冷（Direct-to-Chip）NVL72 时代，哪怕某张卡的快拆液冷接头出现轻微气泡或微堵，单卡核心温度就会比同柜其余 71 张卡高出 <code>10–15&deg;C</code>，在满载半小时后悄悄触发 <code>HW_THERMAL_SLOWDOWN</code> 降频 15% 沦为永久 Straggler。运维大盘必须监控每台机柜内 <strong>72 卡温度极差（<code>T_max &minus; T_min</code>）</strong>，而非只看绝对高温红线，一旦单卡温差持续异常即刻预警维护液冷支路。</li>',
    '</ul>',

    '<div class="callout callout-info">',
    '  <p class="callout-title">延伸阅读：在线推理集群 SRE、Serverless 冷启动（CRIU）与 GPU TEE 机密计算 &rarr; 直达 A7</p>',
    '  <p>本章（A6）核心聚焦于<strong>万卡同步训练集群</strong>的故障谱系、XID/SDC 排障与 Young-Daly 异步检查点。如果你的主战场是<strong>在线推理平台 SRE</strong>——包括 vLLM/SGLang 的 Prometheus/Grafana 四大黄金面板（P99 TTFT/ITL、<code>num_preemptions_total</code>、Prefix Hit Rate、KV 水位）、影子流量与金丝雀灰度发布、基于 <code>cuda-checkpoint</code> (CRIU) + Sleep Mode v2 的秒级冷启动恢复，以及金融/医疗合规场景下 <strong>NVIDIA GPU TEE（Confidential Computing）</strong> 推理开销实测评估（<code>2–7%</code> vs 跨 PCIe 卸载陷阱）——请直接衔接下一章 <a class="cross-link" href="#a7">A7 · 生产推理平台工程</a>（消费级/本地部署与多模态推理则见 <a class="cross-link" href="#a8">A8</a>）。</p>',
    '</div>',

    '<h2 id="a6-runbook-pitfalls">四、万卡运维综合排障 Runbook 与高频陷阱</h2>',
    '<h3 id="a6-runbook">1. 线上值班全栈排障 Runbook（XID + SDC + Straggler + Profiling）</h3>',
    '<div class="runbook-box">',
    '  <p class="runbook-title">ON-CALL RUNBOOK · 万卡集群 XID、SDC、Straggler 与挂死应急分诊矩阵</p>',
    '  <div class="data-table-wrap">',
    '    <table class="data-table runbook-table">',
    '      <thead>',
    '        <tr><th scope="col">线上告警 / 异常症状</th><th scope="col">第一定位信号与核查命令</th><th scope="col">物理根因</th><th scope="col">应急止损与根治动作</th></tr>',
    '      </thead>',
    '      <tbody>',
    '        <tr><td><strong>作业突崩，<code>dmesg</code> 报 XID 48 / 64 / 79 / 95</strong></td><td><code>dmesg -T | grep NVRM.*Xid</code>；<code>nvidia-smi -q -d ECC,REMAPPED_ROWS</code></td><td>HBM3 不可纠正 ECC、行重映射耗尽（64）、GPU 脱总线（79）或全局污染（95）</td><td>自动 <code>cordon</code> + 热备顶替恢复训练；64 直接 RMA；79/95 必须冷重启/Reset 并过 <code>dcgmi diag -r 3</code></td></tr>',
    '        <tr><td><strong>万卡集体挂死在集合通信，报 NCCL Watchdog Timeout</strong></td><td>立刻解析 <code>/var/log/nccl_fr/</code> Flight Recorder JSON 对比各 Rank <code>collective_seq_id</code></td><td>单一慢/死 Rank、XID 119 GSP 卡死或某条交换机光口 Link Flap 导致全局屏障无限等待</td><td>脚本锁定落后于中位 <code>seq_id</code> 的极少数肇事节点立即隔离；检查 <code>perfquery</code> FEC 错帧与端口状态</td></tr>',
    '        <tr><td><strong>无任何 XID 报错，训练突发不可解释 Loss Spike / NaN</strong></td><td>在健康认证池开启确定性算子原位重放故障前 Checkpoint + 同一微批数据</td><td>若重放必现为数据毒样本/优化器数值失稳；若换机消失则为原节点池 <strong>1.4% 硬件 SDC</strong></td><td>确诊 SDC 后对原节点池全量跑 5 分钟高功耗 <strong>确定性 GEMM 金丝雀</strong>比对 SHA-256 揪出坏卡并 RMA</td></tr>',
    '        <tr><td><strong>0 报错但整群步速慢 15%–35%，MFU 神秘滑坡</strong></td><td>按 Rank 统计步耗时 MAD 离群值 + <code>nvidia-smi -q -d CLOCK,PERFORMANCE</code> + <code>mlxlink</code></td><td>极值秩序统计 Straggler：单卡过温降频（Thermal Throttling）或光模块高 FEC 重传拖垮全群</td><td>摘除离群慢卡换入热备；查冷板液冷/风扇与光模块收光功率；抽样 <code>nsys</code> 核查是否混入 Host 气泡</td></tr>',
    '        <tr><td><strong>单机 <code>nsys</code> 无气泡但 MFU 低于 35%</strong></td><td>对前 3 热点 Kernel 跑 <code>ncu --set full</code> 检查 SOL Compute/Memory % 与 Warp Stalls</td><td>Long Scoreboard（缺预取）、MIO Throttle（SMEM Bank 冲突）或 Barrier 负载不均</td><td>按 Stall 分支对症优化：加 <code>cp.async</code>/TMA 流水、SMEM Swizzle 或均衡变长序列分块（见 <a class="cross-link" href="#a2">A2</a>）</td></tr>',
    '      </tbody>',
    '    </table>',
    '  </div>',
    '</div>',

    '<details class="optional-deep deep-runbook">',
    '  <summary>实战排障：为什么集群运维中“柠檬节点（Lemon Node）”的危害远大于直接烧毁的硬坏卡？</summary>',
    '  <div class="optional-deep-body">',
    '    <p>一颗直接触发 XID 79 或 XID 64 的彻底坏卡其实最好处理——监控秒级捕获、自动摘除报修，最多中断一次作业。真正让万卡集群 ETTR 跌破 75% 的头号公敌是<strong>间歇性亚健康节点（Lemon Node）</strong>：它在冷机轻量体检时一切指标全绿，可一旦塞回万卡作业满载跑 4–6 小时、机箱局部温度升至 72&deg;C 后，要么偶发一次光模块 Link Flap，要么因供电边缘降压吐出一个静默 SDC 比特错或 XID 119 超时，害得 16,384 张卡反复重启回滚，随后它又因为重启降温通过了初级巡检被再次放回集群，形成恶性死循环！根治策略唯有建立<strong>节点健康履历数据库（Node Health Ledger）</strong>：凡单节点在 7 天滑动窗口内触发 <code>&ge; 2</code> 次非软件中断（或连续 2 次成为 Flight Recorder 挂死首卡），无论单次复检是否通过，强制升级为长周期 48h 烤机或直接拆机硬件更换。</p>',
    '  </div>',
    '</details>',

    '<h3 id="a6-pitfalls">2. 万卡集群运维与 Profiling 五大高频误区</h3>',
    '<div class="pitfall-box">',
    '  <p class="callout-title">万卡可靠性与性能画像五大定量陷阱</p>',
    '  <ul>',
    '    <li><strong>谬误 1：“只要训练日志零报错且 <code>dmesg</code> 没有任何 XID，GPU 硬件就 100% 健康。”</strong> 证伪：Meta 16K H100 54 天数据铁证了 <strong><code>1.4%</code>（<code>6 / 419</code>）</strong> 的故障属于无任何硬件告警的 <strong>SDC 静默数据损坏</strong>，Google Gemini 亦报告每 1–2 周出现约 1 次 SDC。唯有确定性 GEMM 金丝雀与健康池二分重放才能捕杀这类无声杀手。</li>',
    '    <li><strong>谬误 2：“单步 MFU 高达 50% 就说明万卡训练集群运行效率极佳。”</strong> 证伪：如果沿用耗时 5 分钟的同步写盘 Checkpoint 且缺乏热备池（<code>T_rec = 10 min</code>），在每 <code>185.6 分钟</code> 一次故障的 16K 集群上，<code>ETTR</code> 会被压到 <code>85.02%</code> 再叠加上 <code>12.95%</code> 回滚损失，真实有效 <strong>Goodput 暴跌至仅 <code>37.00%</code></strong>——相当于白白扔掉了 <code>3,546</code> 张 H100 的算力！</li>',
    '    <li><strong>谬误 3：“遇到 NCCL Watchdog Timeout 经常误杀，应该把超时时间从 5 分钟拉长到 60 分钟求稳。”</strong> 证伪：在 16,384 卡集群上，把死锁等待窗口拉长 55 分钟等于每次真挂死都要白白空烧 <strong><code>15,000+</code> 卡小时</strong>的电费与租金！正确做法是保持短心跳超时（如 3–5 分钟），常驻开启 <strong>NCCL Flight Recorder</strong> 在秒级转储挂死首卡，并联动自动 <code>cordon</code> 与热备秒切。</li>',
    '    <li><strong>谬误 4：“只有 1 张卡偶尔慢个 10% 或万分之一概率抖动一下，在 16,384 张卡里平均摊下来几乎可以忽略。”</strong> 证伪：同步集合通信屏障服从<strong>极值秩序统计 <code>max(T_1, &hellip;, T_N)</code></strong>而非算术平均！万分之一概率的单卡偶发慢步在 16,384 卡上会在 <strong><code>80.6%</code></strong> 的每一步命中，重尾抖动（<code>&sigma;=0.10</code>）更是把整群拖慢高达 <strong><code>+48.7%</code></strong>。</li>',
    '    <li><strong>谬误 5：“在 Meta Llama-3 Table 2 中，GPU 故障 30.1%（126 次）已经把 NVLink 故障 0.7%（3 次）包含进去了。”</strong> 证伪：在 <code>arXiv:2407.21783</code> Table 2 原始统计中，<code>Faulty GPU (126, 30.1%)</code> 与 <code>GPU NVLink (3, 0.7%)</code> 是<strong>两行严格互斥、独立计数的硬件故障类目</strong>，共同与 HBM3（72）、网络（35）、SRAM（19）、SDC（6）、其他硬件（66）构成 <code>327</code> 次硬件中断（<code>78.0%</code>），再加 <code>92</code> 次软件/其他中断严格相加等于 <code>419</code>。</li>',
    '  </ul>',
    '</div>',

    '<h2 id="a6-wrapup">五、本章速查、小结、思考题与参考文献</h2>',
    '<div class="cheatsheet-box">',
    '  <h3 id="a6-cheatsheet">1. 万卡可靠性、XID 与 Profiling 核心速查表</h3>',
    '  <div class="data-table-wrap">',
    '    <table class="cheatsheet-table">',
    '      <thead>',
    '        <tr><th scope="col">核心域</th><th scope="col">关键公式 / 错误码 / 工具</th><th scope="col" class="num">黄金工程锚点</th><th scope="col">核心动作</th></tr>',
    '      </thead>',
    '      <tbody>',
    '        <tr><td><strong>16K 故障基准</strong></td><td>Meta Table 2: GPU 126 + HBM3 72 + Net 35 + SRAM 19 + SDC 6 + NVLink 3 + 他硬 66 + 软 92</td><td class="num">合计 419 次 / 54d<br>MTBF 3.09h (2,111.5d/卡)</td><td>24–48h Burn-In + 1–2% 热备池 + 柠檬节点黑名单</td></tr>',
    '        <tr><td><strong>XID 分诊速查</strong></td><td>31(软MMU) · 48/63/64(ECC/Remap) · 79(脱总线) · 94/95(Cont/Uncont) · 119(GSP)</td><td class="num">XID 64 零容忍 RMA<br>XID 95 必 Reset</td><td>自动化 <code>cordon &rarr; drain &rarr; DCGM L3 &rarr; reboot/RMA</code></td></tr>',
    '        <tr><td><strong>四层 Profiling</strong></td><td>L1 Flight Recorder &rarr; L2 Kineto &rarr; L3 <code>nsys</code> &rarr; L4 <code>ncu</code></td><td class="num">SOL% + Long SB / Wait / Barrier / MIO</td><td>先定首卡与气泡，再下钻单核 Warp Stall</td></tr>',
    '        <tr><td><strong>Goodput &amp; Young-Daly</strong></td><td><code>T* &approx; sqrt(2&middot;C&middot;M)</code> · <code>Goodput = MFU &times; ETTR &times; (1&minus;Rollback)</code></td><td class="num">Sync 37.00% &rarr; Async 45.01%<br>Async+热备 46.68%</td><td>异步快照压 <code>C&le;15s</code> + 热备压 <code>T_rec&le;3m</code></td></tr>',
    '      </tbody>',
    '    </table>',
    '  </div>',
    '</div>',

    '<div class="chapter-summary">',
    '  <h3 id="a6-summary">2. 本章小结</h3>',
    '  <ul>',
    '    <li>Meta 16,384 H100 54 天 419 次中断实证揭示了万卡同步训练的物理常态：单卡近 6 年的 MTBF 在万卡串联下坍缩至 <code>3.09 小时</code>，其中 <code>78.0%</code> 源自硬件（<code>Faulty GPU 126</code>、<code>HBM3 72</code>、<code>网络 35</code>、<code>SRAM 19</code>、<code>SDC 6</code>、独立行 <code>GPU NVLink 3</code> 等）。自动化 XID 排障、24–48h Burn-In、确定性 GEMM 金丝雀与极值 Straggler 治理是万卡生存底线。</li>',
    '    <li>四层生产 Profiling 漏斗（NCCL Flight Recorder &rarr; Kineto &rarr; <code>nsys</code> &rarr; <code>ncu</code> SOL 与四大 Warp Stall）打通了从万卡集合挂死、主机发射气泡到共享内存 Bank 冲突的全栈可观测性。</li>',
    '    <li>用零重复计数 Goodput 与 Young-Daly 公式量化可知，以 ByteCheckpoint 异步快照将阻塞压至 <code>15 s</code> 并配合热备池，可将 16K 集群有效算力从 <code>37.00%</code> 跃升至 <code>46.68%</code>（相当于凭空多赢回 <code>3,500+</code> 张满载 H100）。</li>',
    '    <li>至此，<strong>Track A（AI Infra，A1–A6）</strong>完成了从单硅片屋顶线（<a class="cross-link" href="#a1">A1</a>）&rarr; GPU 算子内核（<a class="cross-link" href="#a2">A2</a>）&rarr; 单机推理调度（<a class="cross-link" href="#a3">A3</a>）&rarr; 集群级推理（<a class="cross-link" href="#a4">A4</a>）&rarr; 互联与集合通信（<a class="cross-link" href="#a5">A5</a>）&rarr; 万卡可靠性与运维（A6）的完整工程闭环！下一站正式步入 <strong>Track B（模型训练）</strong>——从 <a class="cross-link" href="#b1">B1 现代大模型架构深度解析</a> 出发，亲眼见证底层硬件与互联约束如何反向重塑 MLA、稀疏注意力、MoE 与 MTP 等神经网络架构本身。</li>',
    '  </ul>',
    '</div>',

    '<h3 id="a6-questions">3. 思考题</h3>',
    '<div class="thought-questions">',
    '  <ol>',
    '    <li><span class="badge-diff">★☆☆</span> 一座 <code>8,192</code> 卡集群单卡 MTBF 为 <code>2,048 GPU-days</code>，作业稳态 <code>MFU = 50%</code>，单次故障恢复耗时 <code>T_rec = 10 分钟</code>。请用零重复计数 Young-Daly 公式对比“同步写盘阻塞 <code>C = 8 分钟</code>”与“异步内存快照阻塞 <code>C = 0.25 分钟</code>（15 秒）”的最优检查点周期、<code>ETTR</code>、回滚损失与端到端 <code>Goodput</code> 差异。',
    '      <details><summary>展开参考思路</summary><p>集群墙钟 MTBF 为 <code>M = 2,048 / 8,192 = 0.25 天 = 360.0 分钟</code>。① <strong>同步写盘（<code>C = 8.0 min</code>）</strong>：<code>T* = sqrt(2 &times; 8 &times; 360) = 75.89 min</code>；<code>T_active = 360 &times; 75.89 / (75.89 + 8) = 325.67 min</code>；<code>ETTR = 325.67 / (360 + 10) = 88.02%</code>；<code>Rollback_Loss = (75.89 / 2) / 325.67 = 11.65%</code>；端到端 <strong><code>Goodput = 50% &times; 88.02% &times; (1 &minus; 11.65%) = 38.88%</code></strong>。② <strong>异步快照（<code>C = 0.25 min</code>）</strong>：<code>T* = sqrt(2 &times; 0.25 &times; 360) = 13.42 min</code>；<code>T_active = 360 &times; 13.42 / 13.67 = 353.42 min</code>；<code>ETTR = 353.42 / 370 = 95.52%</code>；<code>Rollback_Loss = 6.71 / 353.42 = 1.90%</code>；端到端 <strong><code>Goodput = 50% &times; 95.52% &times; (1 &minus; 1.90%) = 46.85%</code></strong>——净增 <strong><code>+7.97 个百分点（+20.5%）</code></strong>，相当于为 8,192 卡集群白白多赢得 <strong><code>+1,679</code> 张等效满载 GPU</strong>！</p></details>',
    '    </li>',
    '    <li><span class="badge-diff">★★☆</span> 某万卡作业连续三天在完全不同的随机步数上突然出现 Loss Spike，但 <code>dmesg</code> 和监控大盘里一条 XID 告警都没有。请按严格逻辑顺序设计一套可在 1 小时内结案的排查取证方案，明确如何排除数据毒样本与优化器失稳、如何揪出肇事静默坏卡。',
    '      <details><summary>展开参考思路</summary><p>第一步<strong>确定性健康池二分重放</strong>：从最近一次异常步之前的 Checkpoint 加载，在另一组刚通过确定性 GEMM 金丝雀的健康节点上固定随机种子、固定 <code>CUBLAS_WORKSPACE_CONFIG=:4096:8</code> 与完全相同的微批数据重放。若健康池在同一 Global Step 精准复现尖峰，立即定性为<strong>数据毒样本或优化器/学习率失稳</strong>（交由算法组查梯度范数与坏样本，无需动硬件）；若健康池丝滑通过，则 100% 确诊<strong>原节点池存在 1.4% 级静默坏卡（SDC）</strong>。第二步<strong>高功耗热压确定性 GEMM 金丝雀扫全池</strong>：对原节点池全部 GPU 并行连续运行 5 分钟满功耗 BF16/FP8 确定性矩阵乘，每卡校验自身重复一致性并与全集群多数派 SHA-256 黄金校验和比对（避开冷机漏检），揪出哈希漂移卡后立刻 <code>cordon + RMA</code>。</p></details>',
    '    </li>',
    '    <li><span class="badge-diff">★★★</span> 某核心 Triton 算子在 <code>nsys</code> 中显示占据了单步 28% 的墙钟且毫无主机发射气泡，于是工程师用 <code>ncu --set full</code> 剖析该核，发现 <code>SOL Compute = 29%</code>、<code>SOL Memory = 34%</code>，而 Warp Stall 前两名分别是 <code>MIO Throttle = 41%</code> 与 <code>Long Scoreboard = 26%</code>。请判断该核处于 Roofline 的哪个区域，并给出针对这两类 Stall 的具体代码级改造方向。',
    '      <details><summary>展开参考思路</summary><p><code>SOL Compute (29%)</code> 与 <code>SOL Memory (34%)</code> 双双远低于 60%，说明该算子处于典型的<strong>“双低延迟/结构受限区”</strong>——远未逼近硅片物理上限，优化空间高达 2–3 倍！① 针对首要瓶颈 <strong><code>MIO Throttle = 41%</code></strong>：进一步核查 <code>l1tex__data_bank_conflicts_pipe_lsu_mem_shared</code> 与 SFU 指令占比，极大概率存在严重的 <strong>32-Way Shared Memory Bank Conflict</strong>（例如矩阵转置或按列步长 32 读 SMEM），应立即改用 <strong>XOR Swizzle 共享内存布局</strong>或添加 <code>+8/+16</code> 元素 Padding，若由高频 <code>exp/div</code> 引起则改用硬件近似指令（如 <code>__expf</code> / <code>ex2.approx</code>）。② 针对次要瓶颈 <strong><code>Long Scoreboard = 26%</code></strong>：说明全局内存 HBM 加载延迟未被掩盖，应将加载改写为 <strong>TMA / <code>cp.async</code> 3–4 级软件流水线（Software Pipelining）</strong>并检查寄存器占用是否过高导致 SM 驻留 Warp 过少，释放寄存器抬高有效 Occupancy 后即可将双 SOL 指标推向 75%+ 物理天花板。</p></details>',
    '    </li>',
    '  </ol>',
    '</div>',

    '<h3 id="a6-refs">4. 参考文献</h3>',
    '<ol class="ref-list">',
    '  <li><span class="ref-venue">Meta 2024</span> <strong>Meta Llama 3 Herd of Models (16K H100 Reliability)</strong>: Meta AI (&sect;3.3.2 &amp; Table 2: 54-day 419 unplanned interruptions). <a href="https://arxiv.org/abs/2407.21783" target="_blank" rel="noopener noreferrer">arXiv:2407.21783</a></li>',
    '  <li><span class="ref-venue">Feb 2025</span> <strong>SDC in LLM Training</strong>: <em>Characterizing Silent Data Corruptions in Large-Scale LLM Training</em>. <a href="https://arxiv.org/abs/2502.12340" target="_blank" rel="noopener noreferrer">arXiv:2502.12340</a></li>',
    '  <li><span class="ref-venue">IEEE/IFIP DSN 2026</span> <strong>Chung-Hsuan Tung et al.</strong> <em>The Anatomy of Silent Data Corruption: GPU Error Pattern Study and Modeling Guidance</em>（&gt;300 万仿真机时，NaN/&plusmn;Inf 仅占 1.01%、单比特翻转 &lt;40%、Warp 对齐周期性）. <a href="https://arxiv.org/abs/2605.04213" target="_blank" rel="noopener noreferrer">arXiv:2605.04213</a></li>',
    '  <li><span class="ref-venue">ACM SOSP 2025</span> <strong>ByteDance</strong>. <em>Robust LLM Training Infrastructure at ByteDance (ByteRobust)</em>. <a href="https://arxiv.org/abs/2509.16293" target="_blank" rel="noopener noreferrer">arXiv:2509.16293</a></li>',
    '  <li><span class="ref-venue">NSDI 2025</span> <strong>ByteCheckpoint</strong>: Borui Wan et al. <em>ByteCheckpoint: A Unified Checkpointing System for Large Foundation Model Development</em>. <a href="https://arxiv.org/abs/2407.20143" target="_blank" rel="noopener noreferrer">arXiv:2407.20143</a></li>',
    '  <li><span class="ref-venue">Meta PyTorch</span> <strong>PyTorch TorchFT &amp; PyTorch 2.16 Flight Recorder</strong>: <a href="https://github.com/meta-pytorch/torchft" target="_blank" rel="noopener noreferrer">github.com/meta-pytorch/torchft</a> · <a href="https://pytorch.org/blog/pytorch-2-16-release-blog/" target="_blank" rel="noopener noreferrer">PyTorch 2.16 (Gloo Flight Recorder)</a></li>',
    '  <li><span class="ref-venue">vLLM / arXiv Dec 2026</span> <strong>Physical-Bound Profiling &amp; Analytical Serving Agents</strong>: <em>When the Trace Blamed All-Reduce: Checking a Profiler Against Physical Bounds in vLLM</em> (<a href="https://vllm.ai/blog/2026-12-15-when-the-trace-blamed-all-reduce" target="_blank" rel="noopener noreferrer">vLLM Dec 15</a>) · <em>LMSysDojo: Building Scalable Analytical Agents for Optimizing LLM Serving Systems</em> (<a href="https://arxiv.org/abs/2612.31405" target="_blank" rel="noopener noreferrer">arXiv:2612.31405</a>, Dec 23).</li>',
    '  <li><span class="ref-venue">2025</span> <strong>Demystifying NCCL</strong>: Zhiyi Hu et al. <em>Demystifying NCCL: GPU Communication Protocols &amp; Algorithms</em>. <a href="https://arxiv.org/abs/2507.04786" target="_blank" rel="noopener noreferrer">arXiv:2507.04786</a></li>',
    '  <li><span class="ref-venue">Nov 2025</span> <strong>Collective Communication for 100k+ GPUs</strong>: <em>Collective Communication for 100k+ GPUs</em> (scale-out straggler &amp; tail latency). <a href="https://arxiv.org/abs/2510.20171" target="_blank" rel="noopener noreferrer">arXiv:2510.20171</a></li>',
    '  <li><span class="ref-venue">2024–2025</span> <strong>DeepSeek-V3 &amp; Kimi K2 Stability Reports</strong>: DeepSeek-AI (<a href="https://arxiv.org/abs/2412.19437" target="_blank" rel="noopener noreferrer">arXiv:2412.19437</a>); Moonshot AI <em>Kimi K2</em> (<a href="https://arxiv.org/abs/2507.20534" target="_blank" rel="noopener noreferrer">arXiv:2507.20534</a>); 另参 ByteDance MegaScale (NSDI 2024)、Wang et al. <em>Gemini</em> (SOSP 2023) 与 Young (1974) / Daly (2006)。</li>',
    '  <li><span class="ref-venue">Book 2026</span> <strong>李博杰</strong>. 《深入理解 AI Infra：量化分析与系统设计》（物理下界、两步差异归因与万卡集群运维，另参 NVIDIA XID / Nsight Systems / Nsight Compute 与 PyTorch Kineto / Flight Recorder 文档）. <a href="https://github.com/bojieli/ai-infra-book" target="_blank" rel="noopener noreferrer">github.com/bojieli/ai-infra-book</a> · <a href="https://bojieli.github.io/ai-infra-book/" target="_blank" rel="noopener noreferrer">在线阅读</a></li>',
    '</ol>'
  ].join('\n');

  guide.registerChapters([
    {
      id: 'a4',
      track: 'infra',
      code: 'A4',
      title: '集群规模推理：PD 分离、Wide-EP、投机解码与量化',
      subtitle: 'Cluster Serving: PD, Wide-EP, Speculative Decoding & Quantization',
      difficulty: 3,
      readMinutes: 35,
      roles: ['AI Infra / 系统工程师'],
      prerequisites: [
        '已掌握 A1 硬件屋顶线临界算术强度 I* 与饱和批 B*',
        '熟悉 A3 PagedAttention、Chunked Prefill 与 RadixAttention 单机调度',
        '了解 B1 MLA 低秩潜变量压缩与 MoE 稀疏路由基本概念'
      ],
      keyTakeaways: [
        'PD 分离（DistServe / Mooncake FAST 2025 / NVIDIA Dynamo + NIXL）结合按层流水 KV 迁移隐藏 (L−1)/L 通信耗时，将 Llama-3 70B 8K 暴露延迟从 63.16 ms 压至 0.790 ms，配合 Early Rejection 守住集群 Goodput。',
        'MoE 批内唯一专家并集定律证明 DeepSeek-V3 在 B=64 激活 222.4/256（86.9%）专家，直接催生 DP-Attention、Wide-EP、DeepEP/UCCL-EP、EPLB 与 DBO/TBO 四支柱生产架构。',
        '无损投机解码（EAGLE-3 / MTP）分属稠密短文盈亏拐点（B_be=162）、MagicDec 长上下文抗退化区（S=32K 稳态 2.630×）与 MoE 非单调倒 U 区（B=1 仅 0.955× → B=256 达 2.629×）三大物理区。',
        '全谱推理量化覆盖细粒度 FP8、Marlin W4A16 寄存器免查表解包（0.5156 B）、Blackwell 两级微块缩放 NVFP4（0.5625 B 显著优于 OCP MXFP4）与 RoPE/Attention Sink 感知 KV 量化。'
      ],
      html: a4Html
    },
    {
      id: 'a5',
      track: 'infra',
      code: 'A5',
      title: '互联拓扑、集合通信与高速传输协议栈',
      subtitle: 'Interconnects, Collective Communication & High-Speed Transports',
      difficulty: 3,
      readMinutes: 30,
      roles: ['AI Infra / 系统工程师', '架构 / 预训练工程师'],
      prerequisites: [
        '已掌握 A1 GPU 硬件屋顶线与基础片外带宽层级',
        '了解 A4 Wide-EP MoE 推理与 B2 5D 分布式并行通信需求',
        '熟悉数据中心以太网与 RDMA 基本概念'
      ],
      keyTakeaways: [
        'AI 集群呈 Scale-Up（NVLink 5 1.8 TB/s → NVLink 6 3.0 TB/s 72 卡超节点与 Counted Writes）与 Scale-Out（Rail-Optimized 8-NIC IB XDR / RoCEv2 / UEC 1.1）双层 10–30× 带宽断层。',
        'UEC 1.0/1.1 通过逐包熵值 Packet Spraying、目标端 OOO 乱序递交与 NSCC/RCCC 拥塞控制彻底根治传统 RoCEv2 的 ECMP 哈希极化与 PFC Pause Storm 死锁。',
        'Hockney α-β 模型给出 Ring 与 Tree 精确交叉点 M*（8 卡 NVLink 4 为 8.96 MB、64 卡 IB 为 74.18 MB、72 卡 NVL72 为 363.10 MB），并揭示标准 NCCL 15% SM 税导致 +17.6% 隐形计算拖慢。',
        '面向 Wide-EP MoE All-to-All，DeepEP IBGDA（0% SM 税，87.5 μs）与跨厂商 UCCL-EP（无锁 128-bit FIFO + 256-QP，2% SM 税，92.2 μs）大幅超越标准 NCCL 与传统 RoCEv2。'
      ],
      html: a5Html
    },
    {
      id: 'a6',
      track: 'infra',
      code: 'A6',
      title: '万卡集群可靠性、性能画像（Profiling）与生产运维',
      subtitle: '10K-GPU Cluster Reliability, Profiling & Production Ops',
      difficulty: 3,
      readMinutes: 28,
      roles: ['AI Infra / 系统工程师', '架构 / 预训练工程师'],
      prerequisites: [
        '已掌握 A1 MFU/MBU 物理下界与 A5 集合通信与网络传输栈',
        '了解 B2 5D 并行同步屏障与 B3 大规模训练稳定性问题',
        '具备 Linux / CUDA / 分布式训练作业基本排查经验'
      ],
      keyTakeaways: [
        'Meta Llama-3 16,384 H100 54 天 419 次非计划中断（硬件 327 次 78.0%，Faulty GPU 126 与 GPU NVLink 3 独立列示）证明万卡集群 MTBF 坍缩至 3.09 小时，且含 1.4% 无报错静默数据损坏（SDC）。',
        '万卡必须建立 XID 自动化分诊（31/48/63/64/79/94/95/119）、24–48h Burn-In 烤机、确定性 GEMM 金丝雀与极值秩序统计 Straggler 隔离（16K 下 p=1e-4 抖动命中 80.6% 训练步）。',
        '四层生产 Profiling 漏斗（NCCL Flight Recorder → PyTorch Kineto → nsys 气泡归因 → ncu SOL 与 Long Scoreboard/Wait/Barrier/MIO Throttle）实现从万卡挂死到单核微架构的全链路定位。',
        '以零重复计数 Goodput = MFU × ETTR × (1−Rollback) 与 Young-Daly 公式衡量，将同步落盘（5 min）升级为异步双缓冲快照（15 s）加热备池可将 16K 集群 Goodput 从 37.00% 提升至 46.68%。'
      ],
      html: a6Html
    }
  ]);
})(typeof window !== 'undefined' ? window : globalThis);
