/* ==========================================================================
   LLM Engineering Guide — Track A (AI Infra) Chapters: A1, A2, A3, A4
   Registers 'a1', 'a2', 'a3', 'a4' on window.LLMGuide
   ========================================================================== */
(function (global) {
  'use strict';

  var guide = global.LLMGuide;
  if (!guide || typeof guide.registerChapters !== 'function') return;

  /* ------------------------------------------------------------------------
     Chapter A1: 硬件约束与屋顶线模型 (Hardware & Roofline First Principles)
     ------------------------------------------------------------------------ */
  var a1Html = [
    '<div class="reading-guide">',
    '  <p class="reading-guide-title">阅读指引 · 本章定位与前置知识</p>',
    '  <ul>',
    '    <li><strong>适用角色</strong>：AI Infra / 系统工程师（必读）、训练与算法工程师（建立硬件成本直觉）。</li>',
    '    <li><strong>前置知识</strong>：理解矩阵乘法（GEMM）的 FLOPs 计数、了解 GPU 显存与并行计算的基本概念。</li>',
    '    <li><strong>学习目标</strong>：掌握“数据搬移五问”与屋顶线（Roofline）物理下界，能徒手算出 H100→GB300 的算力拐点、严守 <code>GB/GiB</code> 与稠密/稀疏算力口径，并看懂超节点与集群网络如何决定并行上限。带有 <code>[可选深入]</code> 标记的折叠块可在二刷时展开。</li>',
    '  </ul>',
    '</div>',

    '<div class="problem-opener">',
    '  <p class="problem-opener-label">OPENING ENGINEERING PUZZLE · 开篇工程问题</p>',
    '  <p>上线前排查两个真实生产谜题：第一，将 <strong>Llama-3 70B</strong>（精确参数量 <code>70,553,706,496</code>）的 BF16 权重（十进制 <code>141.11 GB</code>，二进制 <code>131.42 GiB</code>）装进两张 80 GB H100（合计 <code>160 GB</code> / <code>149.01 GiB</code>），静态权重后看似还有约 <code>19 GB</code>（<code>17.6 GiB</code>）余量，可为什么并发稍一升高就 OOM，且单请求 Decode 延迟死活压不进 20 ms？</p>',
    '  <p>第二，在一台单卡工作站上跑一个 8B 稠密模型（BF16 权重约 <code>16 GB</code>，带宽约 <code>1.86 TB/s</code>）的 <code>batch = 1</code> 生成，按物理带宽算每步只需 <strong><code>8.62 ms</code></strong>，可初版 PyTorch Eager 脚本实测却高达 <strong><code>26.5 ms</code></strong>（慢了 <code>3.07×</code>）；更反直觉的是，把 H100 换成 <strong>BF16 峰值算力完全相同</strong>的 H200（同样 <code>989.5 TFLOPS</code>），同款模型的单卡 Decode 速度却直接暴涨约 <code>1.43×</code>。答案不在“玄学调参”，而在<strong>数据搬移的物理下界</strong>。</p>',
    '</div>',

    '<h2 id="a1-data-movement">一、第一性原理：数据搬移五问与存储互联层次</h2>',
    '<p>面对现代 GPU 动辄数千 TFLOPS 的 Tensor Core，大多数工程师的直觉偏差来自 CPU 时代的惯性——总以为“算得慢是因为算力不够”。事实上，在 4 nm 制程芯片上，<strong>从片外 HBM 搬运 1 字节数据的延迟与能耗，比在片上做一次 FP16 乘加（FMA）高出 1–2 个数量级</strong>。正如李博杰在《深入理解 AI Infra》中强调的核心方法论：<strong>数据搬移（Data Movement）塑造了整个 AI 基础设施架构</strong>。剖析任何算子、推理调度或分布式拓扑之前，必须连续追问五个问题：</p>',
    '<ol>',
    '  <li><strong>搬什么（What）</strong>：这一步到底在搬模型权重、中间激活、KV Cache、梯度还是优化器状态？哪些中间张量可以通过算子融合原地消掉？</li>',
    '  <li><strong>搬多少（How Much）</strong>：精确核算字节数——参数/元素个数乘以精度字节宽度（BF16 = 2 B、FP8 = 1 B、NVFP4 ≈ 0.5625 B），严禁估算时把 <code>GB</code> 与 <code>GiB</code> 混为一谈。</li>',
    '  <li><strong>搬几次（How Many Times）</strong>：一次从 HBM 读入的数据，能否在片上 SRAM（SMEM / Blackwell TMEM）或寄存器中复用足够多次？（例如 <a href="#a2">A2</a> 的 FlashAttention 本质上就是消除 <code>O(N²)</code> 中间矩阵的 HBM 落盘，将峰值显存占用降至 <code>O(Nd)</code>，并将 HBM 读写 IO 复杂度压降至 <code>&Theta;(N²d² / M)</code>）。</li>',
    '  <li><strong>经过哪里（Where）</strong>：走片上 SRAM（数十 TB/s）、封装内 HBM（3.35–8.0 TB/s）、机柜内 NVLink（900–1,800 GB/s），还是跨机 InfiniBand/RoCEv2（50–100 GB/s）？每跨越一层物理边界，带宽往往断崖下跌 1–2 个数量级。</li>',
    '  <li><strong>谁必须等它（Who Waits）</strong>：这次搬移是否卡在关键路径（Critical Path）上？能否用异步 TMA 拷贝、双缓冲或流水重叠把通信彻底藏到计算背后？</li>',
    '</ol>',

    '<figure class="diagram-figure">',
    '  <div class="diagram-scroll">',
    '    <svg class="tech-diagram" viewBox="0 0 760 416" role="img" aria-label="GPU 存储与互联物理层次及屋顶线模型瓶颈判定图">',
    '      <defs>',
    '        <marker id="a1-arrow-solid" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-ink)" />',
    '        </marker>',
    '        <marker id="a1-arrow-dashed" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-line)" />',
    '        </marker>',
    '      </defs>',
    '      <rect x="0" y="0" width="760" height="416" rx="6" fill="var(--diag-bg)" />',

    '      <!-- Left Panel: Storage & Interconnect Hierarchy -->',
    '      <rect x="18" y="16" width="348" height="354" rx="8" fill="var(--diag-slate)" stroke="var(--diag-slate-stroke)" stroke-width="1.4" />',
    '      <text x="34" y="40" fill="var(--diag-ink)" font-size="15" font-weight="700">物理存储与互联层次（带宽逐级跌落）</text>',

    '      <rect x="32" y="54" width="320" height="58" rx="6" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.3" />',
    '      <text x="192" y="77" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="650">片上 SRAM / TMEM / 寄存器</text>',
    '      <text x="192" y="99" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="14">~20–100+ TB/s · 百 KB/SM</text>',

    '      <line x1="192" y1="132" x2="192" y2="116" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#a1-arrow-solid)" />',

    '      <rect x="32" y="136" width="320" height="58" rx="6" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.3" />',
    '      <text x="192" y="159" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="650">封装内 HBM3 / HBM3e 显存</text>',
    '      <text x="192" y="181" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="14">3.35–8.0 TB/s · 80–288 GB/卡</text>',

    '      <line x1="192" y1="214" x2="192" y2="198" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#a1-arrow-solid)" />',

    '      <rect x="32" y="218" width="320" height="58" rx="6" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.3" />',
    '      <text x="192" y="241" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="650">Scale-Up NVLink 4/5 超节点</text>',
    '      <text x="192" y="263" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="14">900–1,800 GB/s · 8–72 GPU 域</text>',

    '      <line x1="192" y1="296" x2="192" y2="280" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#a1-arrow-solid)" />',

    '      <rect x="32" y="300" width="320" height="58" rx="6" fill="var(--diag-coral)" stroke="var(--diag-coral-stroke)" stroke-width="1.3" />',
    '      <text x="192" y="323" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="650">Scale-Out IB NDR/XDR / RoCEv2</text>',
    '      <text x="192" y="345" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="14">50–100 GB/s/NIC · 跨机 RDMA</text>',

    '      <!-- Dashed coupling arrow: HBM BW determines Roofline slope -->',
    '      <line x1="354" y1="165" x2="380" y2="165" stroke="var(--diag-line)" stroke-width="1.8" stroke-dasharray="5,3" marker-end="url(#a1-arrow-dashed)" />',

    '      <!-- Right Panel: Roofline Model -->',
    '      <rect x="384" y="16" width="358" height="354" rx="8" fill="var(--diag-slate)" stroke="var(--diag-slate-stroke)" stroke-width="1.4" />',
    '      <text x="400" y="40" fill="var(--diag-ink)" font-size="15" font-weight="700">屋顶线模型：算术强度 I = F / R</text>',

    '      <!-- Shaded Regimes -->',
    '      <rect x="418" y="84" width="154" height="190" fill="var(--diag-amber)" opacity="0.55" />',
    '      <rect x="572" y="84" width="152" height="190" fill="var(--diag-blue)" opacity="0.45" />',

    '      <!-- Axes -->',
    '      <line x1="418" y1="274" x2="418" y2="78" stroke="var(--diag-ink)" stroke-width="1.6" marker-end="url(#a1-arrow-solid)" />',
    '      <line x1="418" y1="274" x2="728" y2="274" stroke="var(--diag-ink)" stroke-width="1.6" marker-end="url(#a1-arrow-solid)" />',
    '      <text x="426" y="70" fill="var(--diag-ink)" font-size="14" font-weight="600">有效性能 (TFLOPS)</text>',

    '      <!-- Roofline Curve & Ridge Vertical -->',
    '      <polyline points="418,262 572,118 720,118" fill="none" stroke="var(--diag-ink)" stroke-width="2.6" />',
    '      <line x1="572" y1="118" x2="572" y2="274" stroke="var(--diag-line)" stroke-width="1.8" stroke-dasharray="6,4" />',
    '      <circle cx="572" cy="118" r="4.5" fill="var(--diag-ink)" />',

    '      <text x="648" y="105" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="650">Dense 峰值 Π</text>',
    '      <text x="476" y="130" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="600">斜率 = 带宽 β</text>',
    '      <text x="510" y="240" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="650">带宽受限区</text>',
    '      <text x="510" y="261" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="14">Decode (B=1)</text>',
    '      <text x="648" y="200" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="650">算力受限区</text>',
    '      <text x="648" y="221" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="14">Prefill / 大批</text>',
    '      <text x="572" y="296" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="650">拐点 I* = Π / β</text>',

    '      <rect x="400" y="308" width="326" height="50" rx="6" fill="var(--diag-bg)" stroke="var(--diag-slate-stroke)" stroke-width="1.2" />',
    '      <text x="563" y="329" text-anchor="middle" fill="var(--diag-ink)" font-size="14">H100 BF16: I*=295.4 · FP8: 590.7</text>',
    '      <text x="563" y="349" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="14">GB300 FP4: I*=1875 (需 B≥469)</text>',

    '      <!-- Bottom Legend -->',
    '      <line x1="48" y1="396" x2="88" y2="396" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#a1-arrow-solid)" />',
    '      <text x="98" y="401" fill="var(--diag-ink)" font-size="14">数据搬移主路径 / 屋顶线包络</text>',
    '      <line x1="414" y1="396" x2="454" y2="396" stroke="var(--diag-line)" stroke-width="1.8" stroke-dasharray="6,4" marker-end="url(#a1-arrow-dashed)" />',
    '      <text x="464" y="401" fill="var(--diag-ink-muted)" font-size="14">物理约束映射 / 拐点控制分界</text>',
    '    </svg>',
    '  </div>',
    '  <figcaption class="diagram-caption">图 A1-1：现代 GPU 从片上 SRAM/TMEM 到跨机 RDMA 的四级带宽衰减（左）及其如何直接锁定屋顶线模型的斜率与拐点（右）。</figcaption>',
    '</figure>',

    '<h2 id="roofline">二、屋顶线模型、Dense vs Sparse 算力与量化账本</h2>',
    '<p>屋顶线模型（Roofline Model）把芯片的物理能力压缩成两个核心参数：<strong>稠密峰值算力 <code>&Pi;</code></strong>（TFLOPS）与<strong>持续显存带宽 <code>&beta;</code></strong>（TB/s）。对于任意一个执行核或神经网络层，设其总浮点运算量为 <code>F</code>（FLOPs）、需从 HBM 读写的总字节数为 <code>R</code>（Bytes），则定义<strong>算术强度（Arithmetic Intensity）</strong>为 <code>I = F / R</code>（FLOPs/Byte），硬件的实际可达性能上限严格受限于：</p>',

    '<div class="math-block">',
    '  <div><strong>屋顶线基本方程与三大物理下界</strong></div>',
    '  <div>① 可达性能上界：P_max(I) = min(&Pi;, I &times; &beta;)</div>',
    '  <div>② 硬件拐点（Ridge Point）：I* = &Pi; / &beta;  [单位：FLOPs / Byte]</div>',
    '  <div>③ 显存容量下界：M_weights + M_kv + M_activations + M_overhead &le; M_cap</div>',
    '  <div>④ 执行时间下界：T_lower = max(T_compute, T_memory) = max(F / &Pi;, R / &beta;)</div>',
    '  <div>⑤ 实测利用率：MFU = (F / T_real) / &Pi;，MBU = (R / T_real) / &beta;</div>',
    '  <div class="math-note">物理直觉：只要算术强度 I &lt; I*，哪怕把 Tensor Core 堆大 10 倍，实际耗时仍纹丝不动——此时必须优化数据搬移（增大 Batch 复用权重、量化权重位宽、算子融合或升级 HBM 带宽）。</div>',
    '</div>',

    '<div class="callout callout-warn">',
    '  <p class="callout-title">量化建模两条不可逾越的红线</p>',
    '  <ul>',
    '    <li><strong>严守 Dense 稠密算力口径（警惕 NVIDIA 2:4 稀疏陷阱）</strong>：NVIDIA 官宣规格表经常将“开启 2:4 结构化稀疏”的 <code>2&times;</code> 数字印在最醒目位置——例如将 H100 BF16 标成 <code>1,979 TFLOPS</code>，将 GB200 NVL72 FP4 标成 <code>1,440 PFLOPS</code>。但当今主流大模型预训练与推理均为<strong>稠密矩阵乘</strong>，真实的 Dense 峰值恰好只有一半（H100 BF16 为 <code>989.5 TFLOPS</code>，GB200 NVL72 FP4 为 <code>720 PFLOPS</code>）。拿稀疏值算 MFU 或拐点，结论会系统性错差 2 倍。</li>',
    '    <li><strong>严守十进制 <code>GB</code>（10<sup>9</sup> B）与二进制 <code>GiB</code>（2<sup>30</sup> B）换算纪律</strong>：Llama-3 70B 精确参数量为 <code>70,553,706,496</code>，BF16（2 B/参数）权重占 <code>141,107,412,992 B</code>——按十进制是 <strong><code>141.11 GB</code></strong>，按二进制则是 <strong><code>131.42 GiB</code></strong>，二者相差 <strong><code>7.4%</code></strong>。做显存容量减法前必须先把 GPU 标称容量与权重/KV 统一到同一进制，绝不混减。</li>',
    '  </ul>',
    '</div>',

    '<h3 id="a1-gpu-specs">1. Hopper 到 Blackwell Ultra 硬件规格与拐点对照</h3>',
    '<p>纵观 2023–2026 三代主力 AI 加速器，有一条极其关键的工程趋势正在发生：<strong>低精度算力（FP8 / NVFP4）的扩张速度远超 HBM3e 带宽增速</strong>。从 H200 BF16 的 <code>I* = 206.1</code> 一路飙升到 GB300 NVL72 FP4 的 <code>I* = 1,875.0</code>，意味着芯片越来越容易“饿死在显存墙前面”：</p>',

    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr>',
    '        <th scope="col">硬件平台（单卡口径）</th>',
    '        <th scope="col">显存容量与 HBM 带宽</th>',
    '        <th scope="col" class="num">BF16 Dense<br>(2:4 Sparse)</th>',
    '        <th scope="col" class="num">FP8 Dense<br>(2:4 Sparse)</th>',
    '        <th scope="col" class="num">FP4 Dense<br>(2:4 Sparse)</th>',
    '        <th scope="col" class="num">拐点 I* (FLOPs/B)<br>BF16 / FP8 / FP4</th>',
    '        <th scope="col">Scale-Up / 机柜规模</th>',
    '      </tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr>',
    '        <td><strong>H100 SXM</strong><br><small>Hopper SM90 · 700 W</small></td>',
    '        <td><code>80 GB</code> HBM3<br><code>3.35 TB/s</code></td>',
    '        <td class="num"><strong>989.5 T</strong><br><small>(1,979 T)</small></td>',
    '        <td class="num"><strong>1,979 T</strong><br><small>(3,958 T)</small></td>',
    '        <td class="num">—</td>',
    '        <td class="num"><strong>295.4</strong> / <strong>590.7</strong> / —</td>',
    '        <td>NVLink 4 · <code>900 GB/s</code><br>8-GPU 节点域</td>',
    '      </tr>',
    '      <tr>',
    '        <td><strong>H200 SXM</strong><br><small>Hopper SM90 · 700 W</small></td>',
    '        <td><code>141 GB</code> HBM3e<br><code>4.80 TB/s</code></td>',
    '        <td class="num"><strong>989.5 T</strong><br><small>(1,979 T)</small></td>',
    '        <td class="num"><strong>1,979 T</strong><br><small>(3,958 T)</small></td>',
    '        <td class="num">—</td>',
    '        <td class="num"><strong>206.1</strong> / <strong>412.3</strong> / —</td>',
    '        <td>NVLink 4 · <code>900 GB/s</code><br>8-GPU 节点域</td>',
    '      </tr>',
    '      <tr>',
    '        <td><strong>HGX / DGX B200</strong><br><small>Blackwell SM100 · ~1 kW</small></td>',
    '        <td><code>180 GB</code> 可用 HBM3e<br><code>8.0 TB/s</code>* (HGX 7.7)</td>',
    '        <td class="num"><strong>2,250 T</strong><br><small>(4,500 T)</small></td>',
    '        <td class="num"><strong>4,500 T</strong><br><small>(9,000 T)</small></td>',
    '        <td class="num"><strong>9,000 T</strong><br><small>(18,000 T)</small></td>',
    '        <td class="num"><strong>281.3</strong> / <strong>562.5</strong> / <strong>1125.0</strong></td>',
    '        <td>NVLink 5 · <code>1,800 GB/s</code><br>8-GPU 节点域</td>',
    '      </tr>',
    '      <tr>',
    '        <td><strong>GB200 NVL72</strong><br><small>72&times;B200 · ~120–132 kW</small></td>',
    '        <td><code>~186 GB</code> 可用 (192 封装)<br><code>8.0 TB/s</code> · 整柜 <code>13.5 TB</code></td>',
    '        <td class="num"><strong>2,500 T</strong><br><small>(5,000 T)</small></td>',
    '        <td class="num"><strong>5,000 T</strong><br><small>(10,000 T)</small></td>',
    '        <td class="num"><strong>10,000 T</strong><br><small>(20,000 T)</small></td>',
    '        <td class="num"><strong>312.5</strong> / <strong>625.0</strong> / <strong>1250.0</strong></td>',
    '        <td>NVLink 5 · <code>1,800 GB/s</code><br>72-GPU <code>130 TB/s</code> 一致域<br>整柜 <code>720 P</code> 稠密 FP4</td>',
    '      </tr>',
    '      <tr>',
    '        <td><strong>GB300 NVL72</strong><br><small>Blackwell Ultra · ~132–142 kW</small></td>',
    '        <td><code>~279 GB</code> 可用 (288 封装)<br><code>8.0 TB/s</code> · 整柜 <code>~20 TB</code></td>',
    '        <td class="num"><strong>2,500 T</strong><br><small>(5,000 T)</small></td>',
    '        <td class="num"><strong>5,000 T</strong><br><small>(10,000 T)</small></td>',
    '        <td class="num"><strong>15,000 T</strong><br><small>(20,000 T)</small></td>',
    '        <td class="num"><strong>312.5</strong> / <strong>625.0</strong> / <strong>1875.0</strong></td>',
    '        <td>NVLink 5 · <code>1,800 GB/s</code><br>72-GPU <code>130 TB/s</code> 一致域<br>整柜 <code>1,080 P</code> 稠密 / <code>1,440 P</code> 稀疏 FP4</td>',
    '      </tr>',
    '    </tbody>',
    '  </table>',
    '</div>',
    '<p class="table-note">*注：上表所有 T/P 单位均以十进制 10<sup>12</sup> / 10<sup>15</sup> FLOPs/s 计；H100 FP32 CUDA Core 为 <code>67 T</code>、TF32 Tensor Core 稠密为 <code>494.5 T</code>。HGX B200 部分云端实测档位带宽为 <code>7.7 TB/s</code>（对应 BF16 拐点 <code>292.2</code>），DGX B200 / NVL72 官方档位为 <code>8.0 TB/s</code>。GB200 NVL72 整柜稠密算力为 BF16 <code>180 PFLOPS</code> / FP8 <code>360 PFLOPS</code> / FP4 <code>720 PFLOPS</code>（稀疏 <code>1,440 PFLOPS</code>）；GB300 NVL72 整柜稠密 FP4 为 <code>1,080 PFLOPS</code>（单卡 <code>15,000 T</code>），2:4 稀疏 FP4 仍为 <code>1,440 PFLOPS</code>（单卡 <code>20,000 T</code>，即 Dense 的 <code>1.33&times;</code> 而非 <code>2&times;</code>），另配约 <code>16.7 TB</code> Grace CPU LPDDR5X 内存。</p>',

    '<h3 id="a1-lower-bounds">2. 物理下界、MFU/MBU 与两步差异归因实战</h3>',
    '<p>现在回到开篇的两个生产谜题。先看 <strong>H100 vs H200 现象</strong>：当系统执行单请求 Decode（<code>batch = 1</code>）时，每个线性层权重读入一次只做 2 次浮点运算（乘加），BF16 算术强度仅为 <code>I &approx; 2 / 2 = 1.0 FLOP/Byte</code>，远低于两款卡的拐点（<code>295.4</code> 与 <code>206.1</code>）。此时决定延迟的是 <code>T_memory = R / &beta;</code>。H200 的 HBM3e 带宽（<code>4.80 TB/s</code>）恰好是 H100（<code>3.35 TB/s</code>）的 <strong><code>1.43&times;</code></strong>——哪怕 Tensor Core 算力分毫未涨，Decode 延迟下界也直接缩短 30%！同理，Llama-3 70B 权重在 FP8 下仅占 <code>70.55 GB</code>，单张 H200（<code>141 GB</code>）即可装下整模型并留出约 <code>70 GB</code> 剩余显存（扣除 <code>10–15%</code> 框架与激活预留后仍约余 <code>56 GB</code> 给 KV Cache），单步权重读取下界为 <code>70.55 GB / 4.80 TB/s = 14.70 ms</code>（零跨卡 AllReduce 开销）。</p>',
    '<p>再看第二个谜题——<strong>当实测耗时大幅落后于物理下界时，如何避免瞎猜？</strong>李博杰在《深入理解 AI Infra》中总结出极具杀伤力的<strong>两步差异归因法</strong>：</p>',
    '<ol>',
    '  <li><strong>第一步：核查解析模型是否漏算了真实物理项</strong>（例如忽略了随上下文增长的 KV Cache 读取、LM Head 词表投影、多卡 TP AllReduce 同步，或 FP32 累加导致的额外带宽）。</li>',
    '  <li><strong>第二步：剥离可消除的系统与运行时开销</strong>（Python 调度与日志同步、逐小算子 Launch 延迟、主机—设备隐式同步、未启用 CUDA Graph 或负载均衡失衡）。</li>',
    '</ol>',
    '<p>以开篇 8B 模型（BF16 权重约 <code>16 GB</code>）在约 <code>1.86 TB/s</code> 带宽显卡上的 <code>batch = 1</code> Decode 实测拆解为例：物理带宽下界 <code>T_memory = 8.62 ms</code>，初版 PyTorch Eager 端到端耗时却高达 <strong><code>26.5 ms</code></strong>（差距 <code>17.88 ms</code>，MBU 仅 <code>32.5%</code>）。先按第一步核算短上下文下的 KV 与激活流量（合计不足 <code>0.5 ms</code>），确认模型并未大幅漏项；随即进入第二步剥离系统开销——仅仅移除每步循环里的同步日志打印与 CPU 侧统计，墙钟时间便从 <code>26.5 ms</code> 暴跌至 <strong><code>12.1 ms</code></strong>；再用 CUDA Event 排除主机发射间隙、仅测 GPU 核执行时间，进一步降至 <strong><code>10.7 ms</code></strong>（MBU 跃升至 <strong><code>80.6%</code></strong>，距理论下界仅差 <code>24%</code>）。换言之，<strong>最初看似“硬件不给力”的 3 倍慢速中，有近 88% 都是纯主机侧系统开销</strong>——这正是 <a href="#a2">A2</a> 引入 CUDA Graph 与算子融合的直接动机。</p>',

    '<details class="optional-deep">',
    '  <summary>[可选深入] 芯片面积墙与 Blackwell Ultra 为何用 FP64 换取 1.5&times; NVFP4？</summary>',
    '  <div class="optional-deep-body">',
    '    <p>在光罩尺寸上限（约 <code>858 mm&sup2;</code>，Blackwell 采用双裸片 10 TB/s NV-HBI 互连拼成单封装）与整柜供电/液冷上限（GB200/GB300 NVL72 约 <code>120–142 kW</code>）锁死的情况下，芯片架构师面对的是残酷的<strong>硅片面积零和博弈</strong>。传统超算所需的 FP64 双精度乘加单元占用的晶体管面积与功耗，是 FP4 单元的数十倍。</p>',
    '    <p>从 B200 到 B300（GB300 NVL72），NVIDIA 主动缩减了通用 FP64/INT8 阵列配比，在维持 BF16（<code>2,500 T</code>）与 FP8（<code>5,000 T</code>）不变的同时，将原生 <strong>NVFP4 稠密算力从 <code>10,000 T</code> 暴力拉升至 <code>15,000 T</code></strong>（达到 FP8 的 <code>3&times;</code>，整柜 <code>1,080 PFLOPS</code>），并将 HBM3e 封装堆叠扩展到 <code>288 GB</code>（可用约 <code>279 GB</code>）。其工程含义极为清晰：在 2026 年的 Blackwell Ultra 上，如果你仍以 BF16 运行推理，就白白放弃了超过 <code>83%</code> 的硅片峰值算力。</p>',
    '  </div>',
    '</details>',

    '<div class="lab-mount" data-lab="calc-1" data-mode="roofline"></div>',

    '<h2 id="a1-estimator-code">三、核心机制骨架：零 GPU 屋顶线与两步归因诊断器</h2>',
    '<p>动手写一行 CUDA 或调一个 vLLM 参数前，先用 27 行纯 Python 把物理下界和瓶颈类型算死。下面这段确定性骨架直接对应本页嵌入的 <code>Calc 1</code> 核心逻辑：</p>',

    '<pre class="code-block"><code data-lang="python"># 屋顶线物理下界与两步差异归因诊断器（严格使用 Dense 稠密算力）\n' +
    'def diagnose_step(flops, hbm_bytes, t_real_s, peak_tflops_dense, hbm_tb_s):\n' +
    '    pi = peak_tflops_dense * 1e12       # Dense 峰值算力 (FLOPs/s)\n' +
    '    beta = hbm_tb_s * 1e12              # 持续显存带宽 (Bytes/s)\n' +
    '    ridge = pi / beta                   # 屋顶线拐点 I* (FLOPs/Byte)\n' +
    '    ai = flops / max(hbm_bytes, 1.0)    # 实际算术强度 I = F / R\n' +
    '\n' +
    '    t_compute = flops / pi              # 计算物理下界 (s)\n' +
    '    t_memory = hbm_bytes / beta         # 访存物理下界 (s)\n' +
    '    t_lower = max(t_compute, t_memory)\n' +
    '    regime = "memory-bound" if ai &lt; ridge else "compute-bound"\n' +
    '\n' +
    '    mfu = (flops / t_real_s) / pi       # 模型算力利用率\n' +
    '    mbu = (hbm_bytes / t_real_s) / beta # 模型带宽利用率\n' +
    '    gap_ratio = t_real_s / t_lower      # 实测 / 物理下界倍率\n' +
    '\n' +
    '    if gap_ratio &gt; 1.35:\n' +
    '        hint = "差距 &gt;35%: (1) 核查是否漏算 KV/AllReduce; (2) 排查 CPU Launch/同步开销"\n' +
    '    elif regime == "memory-bound":\n' +
    '        hint = "逼近带宽墙: 提升 Batch 复用权重、量化位宽 (FP8/NVFP4) 或启用算子融合"\n' +
    '    else:\n' +
    '        hint = "逼近算力墙: 检查低精度 Tensor Core 路径或扩大并行规模"\n' +
    '    return {\n' +
    '        "ridge": round(ridge, 1), "ai": round(ai, 2), "regime": regime,\n' +
    '        "t_lower_ms": round(t_lower * 1e3, 3), "mfu": round(mfu, 3),\n' +
    '        "mbu": round(mbu, 3), "gap_ratio": round(gap_ratio, 2), "hint": hint,\n' +
    '    }</code></pre>',

    '<h2 id="a1-interconnect">四、演进脉络：Scale-Up 超节点与 Scale-Out 数据中心网络</h2>',
    '<p>当单卡显存装不下 70B–671B 参数，或单卡算力跑不完 15T tokens 预训练时，数据搬移必须跨出单颗 GPU。现代万卡集群的互联演进呈现出清晰的双层分化——<strong>向上扩域（Scale-Up Supernode）</strong>与<strong>向外扩群（Scale-Out Fabric）</strong>：</p>',
    '<ul>',
    '  <li><strong>Scale-Up（节点内 / 机柜内高带宽一致域）</strong>：Hopper 时代的 <strong>NVLink 4 + NVSwitch</strong> 把 8 张 GPU 联成 <code>900 GB/s</code>（双向，单向 <code>450 GB/s</code>）的全互联平面；一旦跨出 8 卡边界，带宽立刻跌落到 InfiniBand 的 <code>50 GB/s</code>（相差近 9 倍），迫使张量并行（TP）被死死锁在 8 卡以内。Blackwell 时代的 <strong>GB200 / GB300 NVL72</strong> 通过 9 台 1U NVLink Switch 交换托盘，将 <strong>NVLink 5（单卡 <code>1,800 GB/s</code> 双向 / <code>900 GB/s</code> 单向）</strong>的一体化内存与计算域从 8 卡暴力扩张 9 倍到 <strong>72 卡整机柜</strong>（聚合带宽高达 <strong><code>130 TB/s</code></strong>），让超大规模专家并行（Wide-EP）与全机柜 KV 共享首次拥有微秒级、百 GB/s 级的硬件底座。类似地，面向非 NVIDIA 生态的华为 <strong>Unified Bus（UB）与 CloudMatrix 超节点</strong> 也沿着完全一致的物理逻辑，把高带宽内存语义互联延伸至机柜乃至跨机柜尺度。</li>',
    '  <li><strong>Scale-Out（跨节点 / 跨机柜数据中心网络）</strong>：用于连接数百个超节点构成万卡集群，核心目标是<strong>绕过主机 CPU/DRAM 的零拷贝 GPUDirect RDMA</strong> 与集合通信卸载：',
    '    <ul>',
    '      <li><strong>InfiniBand NDR（Quantum-2）</strong>：单端口 <code>400 Gb/s</code>（理论单向 <strong><code>50 GB/s</code></strong>，8 网卡满配单机 <code>400 GB/s</code>），基于信用（Credit-Based）无损流控与原生 SHARP 在网归约。</li>',
    '      <li><strong>InfiniBand XDR（Quantum-X800 / Q3400-RA + ConnectX-8 SuperNIC）</strong>：2025–2026 主力跨机互联，单端口翻倍至 <code>800 Gb/s</code>（单向 <strong><code>100 GB/s</code></strong>），单台交换机 144 端口提供 <code>115.2 Tb/s</code> 交换容量与亚 100 ns 级转发延迟，并升级 <strong>SHARPv4</strong> 实现 <strong><code>14.4 TFLOPS</code></strong> 在网集合归约（为 NDR 的 9&times;），可选共封装硅光（CPO）降低万卡光模块故障率。</li>',
    '      <li><strong>RoCEv2 以太网（NVIDIA Spectrum-X800 / Ultra Ethernet）</strong>：提供 <code>400/800 GbE</code>（<code>50/100 GB/s</code>）开放以太网生态，借助硬件自适应路由（Adaptive Routing）、端到端遥测拥塞控制（取代脆弱的全局 PFC 死锁）以及 GPUDirect RDMA，在大规模多租户云集群中逼近 InfiniBand 的尾延迟表现。</li>',
    '    </ul>',
    '  </li>',
    '</ul>',

    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr>',
    '        <th scope="col">互联层级</th>',
    '        <th scope="col">代表技术</th>',
    '        <th scope="col" class="num">单向 / 双向带宽</th>',
    '        <th scope="col">典型延迟与域规模</th>',
    '        <th scope="col">适配的大模型并行 / 服务负载</th>',
    '      </tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>芯片封装内</strong></td><td>HBM3e (B200/GB200)</td><td class="num">8,000 GB/s (聚合)</td><td>~400–600 周期 · 单卡</td><td>单卡权重读、KV 读取、算子片外访存</td></tr>',
    '      <tr><td><strong>Scale-Up (上一代)</strong></td><td>NVLink 4 + NVSwitch</td><td class="num">450 / 900 GB/s</td><td>~1–2 &mu;s · 8 GPU</td><td>节点内 TP8、Ulysses CP、小规模 EP</td></tr>',
    '      <tr><td><strong>Scale-Up (超节点)</strong></td><td>NVLink 5 (NVL72)</td><td class="num">900 / 1,800 GB/s</td><td>~1–3 &mu;s · 72 GPU (130 TB/s)</td><td>超大规模 Wide-EP、机柜级 KV 共享、高阶 TP</td></tr>',
    '      <tr><td><strong>Scale-Out (IB)</strong></td><td>InfiniBand NDR (400G)</td><td class="num">50 / 100 GB/s/NIC</td><td>~2–5 &mu;s · 万卡集群</td><td>跨机 DP/FSDP、PP、PD 分离 RDMA KV 传输</td></tr>',
    '      <tr><td><strong>Scale-Out (前沿 IB)</strong></td><td>InfiniBand XDR (800G)</td><td class="num">100 / 200 GB/s/NIC</td><td>亚 100 ns 交换 · SHARPv4 14.4 T</td><td>万卡跨机 EP All-to-All、千卡 PD 分离与 RL 权重同步</td></tr>',
    '      <tr><td><strong>Scale-Out (以太网)</strong></td><td>RoCEv2 / Spectrum-X800</td><td class="num">50–100 GB/s/NIC</td><td>~3–8 &mu;s · 开放多租户</td><td>云厂商弹性训练、LMCache/Mooncake 分布式 KV 池</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',

    '<h2 id="a1-pitfalls">五、谬误与陷阱（Fallacies &amp; Pitfalls）</h2>',
    '<div class="pitfall-box">',
    '  <p class="callout-title">工程高频误区对照（以物理数字证伪）</p>',
    '  <ul>',
    '    <li><strong>谬误 1：“H100 的 BF16 算力是 1,979 TFLOPS，所以我们训练 MFU 只有 24% 说明代码写砸了。”</strong> 证伪：<code>1,979 TFLOPS</code> 是 2:4 稀疏算力，H100 真实稠密 BF16 峰值是 <code>989.5 TFLOPS</code>。实际 MFU 其实是 <code>48%</code>（接近业界顶尖水平）。汇报或压测前务必先核对是否误用了稀疏表头。</li>',
    '    <li><strong>谬误 2：“80 GB 显存减去 70 GB 权重还剩 10 GB，肯定够塞下 9.5 GiB 的激活和 KV。”</strong> 证伪：<code>9.5 GiB = 10.20 GB</code>，再加上 CUDA Context（约 1–2 GB）与 allocator 碎片，瞬间 OOM。任何显存容量预算必须统一到同一单位（推荐全用十进制 <code>GB</code> 或全用二进制 <code>GiB</code>），且至少预留 <code>10–15%</code> 运行时安全垫。</li>',
    '    <li><strong>谬误 3：“单卡峰值算力翻倍，在线推理的单个用户吐字速度（TPS）就会翻倍。”</strong> 证伪：<code>batch = 1</code> BF16 Decode 的算术强度仅约 <code>1 FLOP/Byte</code>，死死落在屋顶线左侧带宽受限区。单用户 TPS 由 <strong>HBM 带宽 <code>&beta;</code></strong> 决定而非算力 <code>&Pi;</code>——这就是 H200 算力与 H100 持平却提速 <code>1.43&times;</code> 的根本原因。</li>',
    '    <li><strong>谬误 4：“实测速度只有理论带宽下界的 1/3，说明算子访存一定写得很差。”</strong> 证伪：在开篇 8B 案例中，<code>26.5 ms</code> vs <code>8.62 ms</code> 的 3 倍差距里有 <code>15.8 ms</code> 竟是主机侧 Python 日志与 Launch 开销（移除后 GPU 实测直接达到 <code>10.7 ms</code>，MBU <code>80.6%</code>）。未做两步归因就盲目重写 CUDA Kernel，往往南辕北辙。</li>',
    '  </ul>',
    '</div>',

    '<h2 id="a1-wrapup">六、本章速查、小结、思考题与参考文献</h2>',
    '<h3 id="a1-cheatsheet">1. 本章关键数字速查</h3>',
    '<div class="cheatsheet-box">',
    '  <div class="data-table-wrap">',
    '    <table class="cheatsheet-table">',
    '      <thead>',
    '        <tr><th scope="col">核心指标 / 换算规则</th><th scope="col">公式或数值</th><th scope="col">典型工程判断阈值</th></tr>',
    '      </thead>',
    '      <tbody>',
    '        <tr><td><strong>单位换算</strong></td><td><code>1 GiB = 1.07374 GB</code></td><td>70.55B BF16 权重 = <code>141.11 GB</code> = <code>131.42 GiB</code></td></tr>',
    '        <tr><td><strong>屋顶线拐点</strong></td><td><code>I* = &Pi;_dense / &beta;</code></td><td>H100 BF16 <code>295.4</code> · H200 <code>206.1</code> · B200 FP4 <code>1125</code> · GB300 FP4 <code>1875</code></td></tr>',
    '        <tr><td><strong>HBM → NVLink → IB 带宽比</strong></td><td><code>8,000 : 900 : 100 GB/s</code> (单向)</td><td>每跨一级衰减约 <code>9&times;</code>；TP 绝不轻易跨出 Scale-Up 域</td></tr>',
    '        <tr><td><strong>两步差异归因顺序</strong></td><td>先查模型漏项 &rarr; 再查系统开销</td><td>实测 / 下界 <code>&gt; 1.35&times;</code> 时优先抓 Nsight Timeline 查 Launch 气泡</td></tr>',
    '      </tbody>',
    '    </table>',
    '  </div>',
    '</div>',

    '<div class="chapter-summary">',
    '  <h3 id="a1-summary">2. 本章小结</h3>',
    '  <ul>',
    '    <li>现代大模型系统的性能瓶颈归根结底是<strong>数据搬移瓶颈</strong>；用“搬什么、搬多少、搬几次、经过哪里、谁等它”五问可以穿透一切框架封装。</li>',
    '    <li>屋顶线拐点 <code>I* = &Pi; / &beta;</code> 把负载一分为二：左侧带宽受限（低批 Decode、逐元素算子），右侧算力受限（长序列 Prefill、大批量训练）。使用 <strong>Dense 稠密算力</strong> 与统一 <code>GB/GiB</code> 口径是量化估算的底线。</li>',
    '    <li>从 Hopper 8-GPU NVLink 4 到 Blackwell 72-GPU NVLink 5 超节点，再到 800 Gb/s IB XDR 与 RoCEv2，硬件互联的演进直接决定了后续章节（<a href="#a2">A2 算子融合</a>、<a href="#a4">A4 PD 分离与 Wide-EP</a>、<a href="#b2">B2 5D 并行</a>）的设计边界。</li>',
    '  </ul>',
    '</div>',

    '<h3 id="a1-questions">3. 思考题</h3>',
    '<div class="thought-questions">',
    '  <ol>',
    '    <li><span class="badge-diff">★☆☆</span> 一台 8&times;H100 SXM 节点部署 FP8 精度的 DeepSeek-V3（主模型 <code>671B</code> + <code>14B</code> MTP 模块 = Hugging Face safetensors <code>685B</code> 参数，含少量保留 BF16 层与缩放因子合计约 <code>688.6 GB</code>；若不含 MTP，仅 <code>671B</code> 主体 FP8 约 <code>674 GB</code>）。按十进制与二进制分别核算，这台 8 卡机器（总标称 <code>640 GB</code> HBM3）能否装下该模型权重？需要至少几张 H200（<code>141 GB</code>）才能在不做 CPU Offload 的前提下留出 <code>&ge; 200 GB</code> 给 KV Cache？',
    '      <details><summary>展开参考思路</summary><p>8&times;H100 合计仅 <code>640 GB</code>，小于 <code>688.6 GB</code> 权重本身（即使用二进制换算，<code>688.6 GB &approx; 641.3 GiB</code>，而 8&times;80 GB 实际可用仅约 <code>596 GiB</code>），单机 8&times;H100 <strong>装不下</strong>，必须跨机（如 16&times;H100）。若换用 H200（单卡 <code>141 GB</code>）：8&times;H200 合计 <code>1,128 GB</code>，减去 <code>688.6 GB</code> 权重及约 <code>15–20 GB</code>/卡框架开销（约 <code>120–160 GB</code>）后，仍余约 <code>280–320 GB</code> 可用于 KV Cache，刚好满足 <code>&ge; 200 GB</code> 的要求——这正是 8&times;H200 成为单机部署满血 DeepSeek-V3 FP8 黄金规格的物理原因。</p></details>',
    '    </li>',
    '    <li><span class="badge-diff">★★☆</span> 比较 GB200 NVL72 单卡（FP4 <code>10,000 T</code>，<code>8.0 TB/s</code>）与 GB300 NVL72 单卡（FP4 <code>15,000 T</code>，<code>8.0 TB/s</code>）。为什么在 <code>batch = 32</code> 的在线低延迟 Decode 场景下，两者吐字延迟几乎完全相同，而只有在超大并发批或超长 Prefill 下 GB300 的 1.5&times; 算力红利才会兑现？',
    '      <details><summary>展开参考思路</summary><p>FP4 下线性层每权重占 <code>0.5 B</code>（计入 NVFP4 缩放约 <code>0.5625 B</code>），批大小 <code>B</code> 的算术强度约为 <code>I &approx; 2B / 0.5625 &approx; 3.56B</code>。当 <code>B = 32</code> 时，<code>I &approx; 114 FLOPs/Byte</code>，远低于 GB200 的 <code>1,250</code> 和 GB300 的 <code>1,875</code>，两张卡均处于深度带宽受限区且 HBM3e 带宽同为 <code>8.0 TB/s</code>，故延迟几乎一致。只有当有效 Token 并发 <code>B</code> 跨过 GB200 拐点（约 <code>313–352</code> tokens）继续攀升至 <code>469–527</code> tokens 以上（如长上下文 Prefill 或超高吞吐离线批处理），GB300 的 1.5&times; FP4 Tensor Core 优势才会完全释放（不过 GB300 多出的 <code>~93 GB/卡</code> 显存能容纳更大 KV 并发，间接帮系统推高 <code>B</code>！）。</p></details>',
    '    </li>',
    '    <li><span class="badge-diff">★★★</span> 假设你在多卡推理服务里观测到端到端 MFU 只有 <code>8%</code>，MBU 只有 <code>25%</code>。请严格按照“两步差异归因法”给出完整的排查清单与验证实验设计。',
    '      <details><summary>展开参考思路</summary><p>第一步（检查分析模型漏项）：(a) 核实是否误把跨机 AllReduce/All-to-All 通信时间算进了计算时间；(b) 检查长上下文场景下的 Attention KV 读取字节是否被漏算（当序列长到数万时，KV 读带宽可能超过权重读带宽）；(c) 检查 MoE 场景下按“激活参数”估算是否低估了大批次时的实际读取权重并集（详见 <a href="#a4">A4</a>）。第二步（隔离系统开销）：(a) 用 Nsight Systems 抓取 GPU timeline，量化内核之间空白间隙（CPU Launch / Python 调度 / 隐式 <code>.item()</code> 同步）；(b) 开启 CUDA Graph 对比前后差异；(c) 对比多卡各 rank 的等待屏障时间，排查数据/专家负载不均导致的 Straggler 拖尾。</p></details>',
    '    </li>',
    '  </ol>',
    '</div>',

    '<h3 id="a1-refs">4. 参考文献</h3>',
    '<ol class="ref-list">',
    '  <li><strong>李博杰</strong>. 《深入理解 AI Infra：量化分析与系统设计》（第 1、4、6、7 章：量化估算、加速器架构、超节点与数据中心网络），2026. <a href="https://github.com/bojieli/ai-infra-book" target="_blank" rel="noopener noreferrer">github.com/bojieli/ai-infra-book</a> · <a href="https://bojieli.github.io/ai-infra-book/" target="_blank" rel="noopener noreferrer">在线阅读</a></li>',
    '  <li><strong>Samuel Williams, Andrew Waterman, David Patterson</strong>. <em>Roofline: An Insightful Visual Performance Model for Multicore Architectures</em>. Communications of the ACM, 2009（屋顶线模型奠基文献）。</li>',
    '  <li><strong>NVIDIA Hopper / Blackwell / NVFP4 官方架构规范</strong>：<em>NVIDIA H100 / H200 / HGX B200 / GB200 &amp; GB300 NVL72 Technical Architecture</em>；<a href="https://developer.nvidia.com/blog/introducing-nvfp4-for-efficient-and-accurate-low-precision-inference/" target="_blank" rel="noopener noreferrer">NVIDIA NVFP4 Technical Blog</a>。</li>',
    '  <li><strong>DeepSeek-AI</strong>. <em>DeepSeek-V3 Technical Report</em>（节点限域路由与 H800 NVLink/IB 带宽比工程实证，2024）. <a href="https://arxiv.org/abs/2412.19437" target="_blank" rel="noopener noreferrer">arXiv:2412.19437</a></li>',
    '</ol>'
  ].join('\n');

  /* ------------------------------------------------------------------------
     Chapter A2: GPU 算子编程、编译栈与 FlashAttention 演进
     ------------------------------------------------------------------------ */
  var a2Html = [
    '<div class="reading-guide">',
    '  <p class="reading-guide-title">阅读指引 · 本章定位与前置知识</p>',
    '  <ul>',
    '    <li><strong>适用角色</strong>：AI Infra / 系统工程师、Kernel / 编译器工程师（核心精读）；算法工程师可重点阅读第二、四节。</li>',
    '    <li><strong>前置知识</strong>：已掌握 <a href="#a1">A1</a> 屋顶线模型与存储层次，了解 PyTorch 张量语义与基础 C++/Python 编程。</li>',
    '    <li><strong>学习目标</strong>：理解算子优化如何通过片上 SRAM/TMEM 复用击穿显存墙，贯通 FlashAttention-1 到 FlashAttention-4（MLSys 2026 Blackwell SM100 协同设计）、FlashMLA 与 DeepGEMM 的底层原理，并掌握 Triton / CuTe-DSL / TileLang 与 Piecewise CUDA Graphs 的工程选型。</li>',
    '  </ul>',
    '</div>',

    '<div class="problem-opener">',
    '  <p class="problem-opener-label">OPENING ENGINEERING PUZZLE · 开篇工程问题</p>',
    '  <p>先看两场让算子工程师印象深刻的“硬件反杀”：第一，按教科书公式直接用 PyTorch 写标准注意力 <code>softmax(QKᵀ / √d) · V</code>，处理一条 <code>N = 32,768</code>、<code>n_h = 64</code> 头的 BF16 序列——仅仅是<strong>单层</strong>的注意力分数矩阵 <code>S</code> 与概率矩阵 <code>P</code>，就会在 HBM 中吃掉 <code>2 &times; 64 &times; 32,768&sup2; &times; 2 B = 274.88 GB</code>（<code>256 GiB</code>），还没算完第一层就把 80 GB H100 直接撑爆！</p>',
    '  <p>第二，到了 2026 年的 Blackwell B200，BF16 Tensor Core 算力相比 H100 暴涨约 <strong><code>2.27&times;</code></strong>（<code>989.5 &rarr; 2,250 TFLOPS</code>），可工程师把 Hopper 上跑出 <code>740 TFLOPS</code> 的 FlashAttention-3 搬上去后却发现利用率断崖下跌——因为芯片上负责算指数的特殊函数单元（SFU <code>MUFU.EX2</code>）与 SMEM 带宽<strong>几乎原地踏步</strong>，原本不起眼的 Softmax 突然成了扼杀 2.25 PFLOPS 矩阵单元的罪魁祸首。本章将带你亲历从硬件微观约束推导顶刊级算子的全过程。</p>',
    '</div>',

    '<h2 id="a2-gpu-hierarchy">一、GPU 执行模型与片上存储层次</h2>',
    '<p>现代 NVIDIA GPU 由上百个流多处理器（SM，如 H100 SXM 含 132 SM，B200 双裸片含 148+ SM）组成。软件视角的线程块（CTA / Thread Block）被调度到 SM 上，并按每 <strong>32 个线程构成一个 Warp</strong> 执行单指令多线程（SIMT）发射。决定一个算子能否逼近 <a href="#a1">A1</a> 物理下界的，是四条紧贴微架构的底层纪律：</p>',
    '<ul>',
    '  <li><strong>全局访存合并（Global Memory Coalescing）</strong>：同一 Warp 内 32 个线程访问 HBM 时，若地址落在连续的 <code>128 B</code> 缓存行内，硬件将其合并为极少数内存事务；一旦按跨步（Strided）散乱访问，有效 HBM 带宽会瞬间跌去数倍。</li>',
    '  <li><strong>共享内存 32-Bank 冲突与 Swizzle</strong>：片上共享内存（SMEM）被划分为 <strong>32 个宽度为 4 字节的 Bank</strong>。同一 Warp 访问同一 Bank 的不同地址会触发串行化停顿（Bank Conflict）。高性能 GEMM/Attention Kernel 普遍采用 <strong>XOR Swizzling</strong> 布局重排矩阵行偏移，消除转置读取时的 32 路冲突。</li>',
    '  <li><strong>异步拷贝与双缓冲（Double Buffering）</strong>：HBM 延迟高达 <code>400–600+</code> 时钟周期。从 Ampere 的 <code>cp.async</code> 到 Hopper/Blackwell 的硬件 <strong>TMA（Tensor Memory Accelerator）</strong>，数据可以直接绕过寄存器异步写入 SMEM，并配合双/多级环形缓冲区让第 <code>k+1</code> 块搬运与第 <code>k</code> 块 Tensor Core 计算完全重叠。</li>',
    '  <li><strong>Blackwell 新存储层——TMEM（Tensor Memory）</strong>：在 Hopper 上，大型 WGMMA 的累加器必须长期霸占 SM 宝贵的 <code>256 KB</code> 通用寄存器文件（Register File），动辄触发 Register Spill 掉回 HBM。Blackwell SM100 专门在每个 SM 内新增了独立的 <strong><code>256 KB</code> 片上 Tensor Memory（TMEM）</strong>，直接供新一代 <code>tcgen05.mma</code> 指令读写累加器，彻底解放通用寄存器用于 Softmax 与控制流水。</li>',
    '</ul>',

    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr><th scope="col">片上 / 片外层级</th><th scope="col">典型容量（H100 / B200）</th><th scope="col" class="num">访问延迟</th><th scope="col" class="num">聚合带宽量级</th><th scope="col">核心工程角色</th></tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>Register File</strong></td><td><code>256 KB / SM</code>（65,536 &times; 32-bit）</td><td class="num">~1 周期</td><td class="num">&gt; 100 TB/s</td><td>线程私有标量、Softmax 归约状态与循环变量</td></tr>',
    '      <tr><td><strong>TMEM (Blackwell 新增)</strong></td><td><code>256 KB / SM</code>（SM100 独有）</td><td class="num">~几周期</td><td class="num">直连 MMA 阵列</td><td>专存 <code>tcgen05.mma</code> 累加器与反向中间结果，防寄存器溢出</td></tr>',
    '      <tr><td><strong>SMEM / L1 Cache</strong></td><td>最高 <code>228 KB / SM</code>（32 Banks）</td><td class="num">~20–30 周期</td><td class="num">~19–33 TB/s</td><td>软件可控分块缓冲区（Q/K/V Tile）、TMA 落点与双缓冲</td></tr>',
    '      <tr><td><strong>L2 Cache</strong></td><td><code>50 MB</code> (H100) / <code>~126 MB</code> (B200)</td><td class="num">~200 周期</td><td class="num">~12+ TB/s</td><td>跨 SM 权重与热点 KV 块复用、原子归约缓存</td></tr>',
    '      <tr><td><strong>HBM3 / HBM3e</strong></td><td><code>80–288 GB</code></td><td class="num">~400–600 周期</td><td class="num">3.35–8.0 TB/s</td><td>模型权重、KV Cache 与激活主存（最窄的带宽瓶颈）</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',

    '<figure class="diagram-figure">',
    '  <div class="diagram-scroll">',
    '    <svg class="tech-diagram" viewBox="0 0 760 426" role="img" aria-label="FlashAttention SRAM 与 TMEM 分块搬移及 FA-3 到 FA-4 异步流水线协同图">',
    '      <defs>',
    '        <marker id="a2-arrow-solid" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-ink)" />',
    '        </marker>',
    '        <marker id="a2-arrow-dashed" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-line)" />',
    '        </marker>',
    '      </defs>',
    '      <rect x="0" y="0" width="760" height="426" rx="6" fill="var(--diag-bg)" />',

    '      <!-- Top Band: HBM <-> SRAM/TMEM Tiling -->',
    '      <rect x="18" y="16" width="724" height="134" rx="8" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.5" />',
    '      <text x="34" y="40" fill="var(--diag-ink)" font-size="15" font-weight="700">片外 HBM3e（3.35–8.0 TB/s）→ 片上 SRAM / TMEM 分块载入</text>',

    '      <rect x="34" y="54" width="204" height="82" rx="6" fill="var(--diag-bg)" stroke="var(--diag-blue-stroke)" stroke-width="1.2" />',
    '      <text x="136" y="78" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="650">HBM 输入张量</text>',
    '      <text x="136" y="100" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="14">Q, K, V [N×d]</text>',
    '      <text x="136" y="122" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="14">按块 (Br, Bc) 切片</text>',

    '      <line x1="238" y1="95" x2="274" y2="95" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#a2-arrow-solid)" />',

    '      <rect x="278" y="54" width="204" height="82" rx="6" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.4" />',
    '      <text x="380" y="78" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="650">片上 SMEM + TMEM</text>',
    '      <text x="380" y="100" text-anchor="middle" fill="var(--diag-ink)" font-size="14">228 KB SMEM</text>',
    '      <text x="380" y="122" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="14">+ 256 KB TMEM</text>',

    '      <line x1="482" y1="95" x2="518" y2="95" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#a2-arrow-solid)" />',

    '      <rect x="522" y="54" width="204" height="82" rx="6" fill="var(--diag-bg)" stroke="var(--diag-blue-stroke)" stroke-width="1.2" />',
    '      <text x="624" y="78" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="650">HBM 输出张量</text>',
    '      <text x="624" y="100" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="14">仅写回最终 O [N×d]</text>',
    '      <text x="624" y="122" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="14">零 N×N 矩阵落盘</text>',

    '      <!-- Corridor -->',
    '      <line x1="136" y1="152" x2="136" y2="182" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#a2-arrow-solid)" />',
    '      <text x="150" y="173" fill="var(--diag-ink)" font-size="14" font-weight="550">分块数据流进入 SM90/SM100 流水</text>',
    '      <line x1="624" y1="184" x2="624" y2="154" stroke="var(--diag-line)" stroke-width="1.8" stroke-dasharray="6,4" marker-end="url(#a2-arrow-dashed)" />',
    '      <text x="610" y="173" text-anchor="end" fill="var(--diag-ink-muted)" font-size="14" font-weight="550">Warp 分工与条件重缩放控制</text>',

    '      <!-- Bottom Band: FA-3 / FA-4 Warp Specialization Pipeline -->',
    '      <rect x="18" y="186" width="724" height="192" rx="8" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.5" />',
    '      <text x="34" y="210" fill="var(--diag-ink)" font-size="15" font-weight="700">Warp Specialization 异步重叠（FA-4 破解 Blackwell 非对称扩展）</text>',

    '      <!-- Lane 1: Producer -->',
    '      <rect x="34" y="226" width="212" height="136" rx="6" fill="var(--diag-bg)" stroke="var(--diag-blue-stroke)" stroke-width="1.3" />',
    '      <text x="140" y="250" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="700">Producer Warp</text>',
    '      <text x="140" y="274" text-anchor="middle" fill="var(--diag-ink)" font-size="14">TMA 异步预取 K, V</text>',
    '      <text x="140" y="298" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="14">多级缓冲藏 HBM 延迟</text>',
    '      <text x="140" y="322" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="14">2-CTA 集群共享 SMEM</text>',
    '      <text x="140" y="346" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="14">（SMEM 流量减半）</text>',

    '      <!-- Arrows 1 -> 2 -->',
    '      <line x1="246" y1="274" x2="270" y2="274" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#a2-arrow-solid)" />',
    '      <line x1="274" y1="316" x2="250" y2="316" stroke="var(--diag-line)" stroke-width="1.8" stroke-dasharray="5,3" marker-end="url(#a2-arrow-dashed)" />',

    '      <!-- Lane 2: MMA Consumer -->',
    '      <rect x="274" y="226" width="212" height="136" rx="6" fill="var(--diag-bg)" stroke="var(--diag-green-stroke)" stroke-width="1.3" />',
    '      <text x="380" y="250" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="700">MMA Consumer Warp</text>',
    '      <text x="380" y="274" text-anchor="middle" fill="var(--diag-ink)" font-size="14">tcgen05 / WGMMA</text>',
    '      <text x="380" y="298" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="14">S_j = Q_i · K_jᵀ</text>',
    '      <text x="380" y="322" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="14">O_i += P_j · V_j</text>',
    '      <text x="380" y="346" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="14">直驻 256 KB TMEM</text>',

    '      <!-- Arrows 2 -> 3 -->',
    '      <line x1="486" y1="274" x2="510" y2="274" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#a2-arrow-solid)" />',
    '      <line x1="514" y1="316" x2="490" y2="316" stroke="var(--diag-line)" stroke-width="1.8" stroke-dasharray="5,3" marker-end="url(#a2-arrow-dashed)" />',

    '      <!-- Lane 3: Softmax & Correction -->',
    '      <rect x="514" y="226" width="212" height="136" rx="6" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.3" />',
    '      <text x="620" y="250" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="700">Softmax / Correction</text>',
    '      <text x="620" y="274" text-anchor="middle" fill="var(--diag-ink)" font-size="14">MUFU.EX2 + FMA exp2</text>',
    '      <text x="620" y="298" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="14">双路并行破 SFU 墙</text>',
    '      <text x="620" y="322" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="14">条件重缩放减量 ~10×</text>',
    '      <text x="620" y="346" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="600">B200 达 1,613 TFLOPS</text>',

    '      <!-- Legend -->',
    '      <line x1="48" y1="404" x2="88" y2="404" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#a2-arrow-solid)" />',
    '      <text x="98" y="409" fill="var(--diag-ink)" font-size="14">数据流（TMA 分块 / MMA 张量）</text>',
    '      <line x1="414" y1="404" x2="454" y2="404" stroke="var(--diag-line)" stroke-width="1.8" stroke-dasharray="6,4" marker-end="url(#a2-arrow-dashed)" />',
    '      <text x="464" y="409" fill="var(--diag-ink-muted)" font-size="14">控制流（mbarrier 同步 / 调度反馈）</text>',
    '    </svg>',
    '  </div>',
    '  <figcaption class="diagram-caption">图 A2-1：FlashAttention 片上 SRAM/TMEM 分块访存原理（上）与 FA-3/FA-4 三类专用 Warp 异步流水线协同（下）。</figcaption>',
    '</figure>',

    '<h2 id="a2-flashattention">二、FlashAttention 1–4 演进：从在线 Softmax 到非对称硬件协同</h2>',

    '<h3 id="a2-online-softmax">1. Online Softmax 与 SRAM 分块 IO 复杂度</h3>',
    '<p>标准注意力之所以把 H100 显存打爆，核心矛盾在于 <code>softmax</code> 看似需要看完全部 <code>N</code> 列分数才能求出全局最大值 <code>m</code> 与归一化分母 <code>l</code>，从而强迫系统先把完整的 <code>N&times;N</code> 矩阵写回 HBM。<strong>FlashAttention-1/2</strong> 的破局点是把数值稳定的 <strong>Online Softmax</strong> 与片上 SRAM 分块（Tiling）结合：外层按块载入 <code>Q_i</code>（<code>B_r &times; d</code>），内层逐块流式扫过 <code>K_j, V_j</code>（<code>B_c &times; d</code>），在寄存器中维护滚动统计量 <code>(m_i, l_i, O_i)</code>，整轮扫描结束后再一次性除以 <code>l_i</code> 写回 <code>O_i</code>：</p>',

    '<div class="math-block">',
    '  <div><strong>Online Softmax 逐块修正递推与 HBM IO 下界</strong></div>',
    '  <div>① 局部块分数：S_ij = Q_i &middot; K_jᵀ / &radic;d    (仅驻留片上 SRAM / TMEM，绝不写回 HBM)</div>',
    '  <div>② 更新行最大值：m_new = max(m_old, rowmax(S_ij))</div>',
    '  <div>③ 局部指数与修正系数：P_ij = exp(S_ij &minus; m_new)，&alpha; = exp(m_old &minus; m_new)</div>',
    '  <div>④ 更新分母与未归一化输出：l_new = &alpha; &middot; l_old + rowsum(P_ij)，O_new = diag(&alpha;) &middot; O_old + P_ij &middot; V_j</div>',
    '  <div>⑤ 扫描完全部 K/V 块后统一归一化：O_final = diag(l_final)⁻¹ &middot; O_final</div>',
    '  <div class="math-note">显存与 HBM IO 复杂度对比（设片上 SRAM 可容 M 个元素，Dao et al. Theorem 2）：标准注意力的峰值 HBM 显存占用为 O(N²)、HBM 读写 IO 为 &Theta;(N² + Nd)；FlashAttention 彻底消除了 N&times;N 中间矩阵落盘，将<strong>峰值 HBM 显存占用</strong>从 O(N²) 降至 O(Nd)，并将 <strong>HBM 读写 IO 复杂度</strong>压降至 &Theta;(N²d² / M)——在典型 M &gg; d² 条件下（如 228 KB SMEM 可存 ~1.1&times;10⁵ 个 BF16 元素，而 d² = 16,384），片外访存较标准注意力的 N² 缩减约 M / d² 倍（仅当 M = &Omega;(Nd) 时才逼近 O(Nd) 下界）。FlashAttention-2 进一步把并行维度从 Batch/Head 扩展到 Sequence 维并推迟归一化，在 A100 上利用率翻倍至 ~70%。</div>',
    '</div>',

    '<h3 id="a2-fa3-fa4">2. FA-3（Hopper 异步化）与 FA-4（Blackwell SM100 协同设计）</h3>',
    '<p><strong>FlashAttention-3（NeurIPS 2024，<code>arXiv:2407.08608</code>）</strong>针对 Hopper SM90 架构做了三项关键升级：第一，启用硬件 <strong>TMA</strong> 异步批量载入与异步 <strong>WGMMA</strong> 矩阵指令，并采用<strong>Warp Specialization（生产者/消费者分工）</strong>将搬数据与算矩阵解耦；第二，引入双 Warpgroup <strong>Ping-Pong 调度</strong>，让一组 Warpgroup 执行 Softmax 时另一组独占 Tensor Core，彻底消除管线气泡；第三，引入块量化 FP8 配合 Hadamard <strong>非相干处理（Incoherent Processing）</strong>打散离群值，将 FP8 注意力数值误差压低 <code>2.6&times;</code>，在 H100 上跑出约 <strong><code>740 TFLOPS</code>（BF16）</strong> 与 <strong><code>1.2 PFLOPS</code>（FP8）</strong>。</p>',
    '<p>然而，进入 <strong>Blackwell SM100（B200）</strong> 时代，硬件出现了剧烈的<strong>非对称扩展（Asymmetric Hardware Scaling）</strong>：BF16 Tensor Core 稠密算力飙升约 <code>2.27&times;</code>（从 <code>989.5</code> 跃至 <code>2,250 TFLOPS</code>），但执行指数计算的 SFU（<code>MUFU.EX2</code>）吞吐与 SMEM 带宽几乎没有增长。<strong>FlashAttention-4（MLSys 2026，<code>arXiv:2603.05451</code>）</strong>通过四项算法—微架构协同突破，在 B200 上将 BF16 实测推升至 <strong><code>1,613 TFLOPS</code></strong>（达到 <code>2,250 TFLOPS</code> 稠密峰值的 <strong><code>71.7%</code></strong>，论文口径 <code>71%</code>；领先 cuDNN <code>1.3&times;</code>、领先 Triton <code>2.7&times;</code>）：</p>',
    '<ol>',
    '  <li><strong>FMA 软件仿真 <code>exp2</code> 与 <code>MUFU.EX2</code> 双路并行</strong>：利用片上大量闲置的 FP32 FMA 单元，以 Cody-Waite 范围缩减加 Sollya 三次 Horner 多项式仿真 <code>2^x</code>，与硬件 SFU <code>MUFU.EX2</code> 同时分摊指数负载，使 Softmax 指数吞吐直接翻倍。</li>',
    '  <li><strong>条件式在线 Softmax 重缩放（Conditional Rescaling）</strong>：引入独立 Correction Warp，只有当新块最大值 <code>m_new</code> 相比旧值 <code>m_old</code> 跨过显著阈值时才触发向量重缩放 <code>diag(&alpha;) &middot; O_old</code>，将重缩放次数削减约 <strong><code>10&times;</code></strong>，大幅缓解向量单元拥堵。</li>',
    '  <li><strong>每 SM <code>256 KB</code> TMEM 反向缓存 + <code>tcgen05.mma</code> 2-CTA 集群模式</strong>：反向传播把大块中间累加结果直接驻留 TMEM，并利用 SM100 的 2-CTA 协作矩阵乘让相邻两个 CTA 共享一份 SMEM 中的 <code>K/V</code> 块，将 SMEM 访存流量与全局 <code>dQ</code> 原子加冲突双双<strong>砍半</strong>。</li>',
    '  <li><strong>100% Python 内嵌 CuTe-DSL</strong>：彻底告别 C++ CUTLASS 模板元编程动辄数分钟的漫长编译，编译耗时缩短 <strong><code>20–30&times;</code></strong>，同时保留对 SM100 TMEM/2-CTA 指令的像素级掌控。</li>',
    '</ol>',

    '<details class="optional-deep">',
    '  <summary>[可选深入] Cody-Waite 范围缩减与 Sollya 三次多项式为何能安全加速 exp2？</summary>',
    '  <div class="optional-deep-body">',
    '    <p>硬件 Softmax 计算 <code>e^x</code> 在底层统一换底为 <code>2^(x &middot; log₂e)</code>。记 <code>z = x &middot; log₂e</code>，通过 <strong>Cody-Waite 范围缩减</strong>将其拆为整数部分 <code>n = floor(z)</code> 与小数部分 <code>f = z &minus; n &isin; [0, 1)</code>，于是 <code>2^z = 2^n &middot; 2^f</code>。</p>',
    '    <p>其中 <code>2^n</code> 只需直接操作 IEEE-754 FP32 指数位（零乘法开销），而 <code>2^f</code> 在 <code>[0, 1)</code> 区间极其平滑，使用 Sollya 工具拟合的 3 次极小极大（Minimax）Horner 多项式 <code>p(f) = p₀ + f&middot;(p₁ + f&middot;(p₂ + f&middot;p₃))</code>（系数约 <code>p₀ = 1.0, p₁ &approx; 0.6951, p₂ &approx; 0.2276, p₃ &approx; 0.0771</code>），仅需 3 条普通 FP32 FMA 指令即可把误差控制在 BF16 精度噪声以下——借用充裕的 FMA 管线成功卸下 <code>MUFU.EX2</code> 硬件瓶颈。</p>',
    '  </div>',
    '</details>',

    '<h3 id="a2-flashmla-deepgemm">3. 面向前沿架构的专用算子：FlashMLA 与 DeepGEMM</h3>',
    '<p>随着模型架构演进到 MLA 潜变量注意力与细粒度 FP8 MoE（详见 <a href="#b1">B1</a>、<a href="#b3">B3</a>），通用标准算子已不足以吃满硬件，2025–2026 涌现出两套极具代表性的开源轻量级高性能内核：</p>',
    '<ul>',
    '  <li><strong>FlashMLA</strong>（<code>deepseek-ai/FlashMLA</code>）：专为 Hopper SM90 与 Blackwell SM100 打造的稠密与稀疏 MLA 内核。其 <strong>BF16 解码内核</strong>（2025 年 2 月首版，4 月升级 seesaw 流水）在 H800 上实测可达 <strong><code>3,000 GB/s</code></strong> 带宽受限吞吐与 <strong><code>580 TFLOPS</code></strong>（升级后达 <strong><code>660 TFLOPS</code></strong>）算力受限吞吐；而面向 DeepSeek-V3.2 的 <strong>FP8 <code>656 B/层</code> 稀疏内核</strong>（2025 年 9 月，片上直接对 <code>512</code> 维 FP8 潜变量 + <code>64</code> 维 BF16 解耦 RoPE + <code>16 B</code> 缩放因子执行权重吸收解码）在 H800 上实测可达 <strong><code>410 TFLOPS</code> Decode / <code>640 TFLOPS</code> Prefill</strong>。</li>',
    '  <li><strong>DeepGEMM</strong>（<code>deepseek-ai/DeepGEMM</code>）：核心代码仅约 <strong>300 行</strong>的轻量级运行时 JIT 编译 FP8 GEMM 库，原生支持稠密矩阵与 MoE 分组布局（Grouped GEMM），深度贴合 DeepSeek-V3 的 <strong><code>1&times;128</code> 激活分片 / <code>128&times;128</code> 权重分块缩放</strong>与 Hopper WGMMA 每 128 步向 FP32 寄存器提精度累加机制。</li>',
    '</ul>',

    '<h2 id="a2-kernel-code">三、核心机制骨架：分块 Online Softmax 与条件重缩放</h2>',
    '<p>下面用 25 行类 Tile/Triton 风格伪代码浓缩 FlashAttention-2/4 最关键的数据流与不变量——请留意循环内部如何始终不落地 <code>N&times;N</code> 矩阵，并如何通过阈值 <code>TAU</code> 跳过冗余重缩放：</p>',

    '<pre class="code-block"><code data-lang="python"># 分块 Online Softmax + FA-4 条件重缩放骨架（每 CTA 负责一块 Q_i: [Br, d]）\n' +
    'def flash_attn_tile_fwd(Q_i, K_blocks, V_blocks, scale, tau=0.25):\n' +
    '    # Q_i 常驻片上 SRAM/寄存器；输出累加器 O_acc 驻留寄存器或 Blackwell TMEM\n' +
    '    m_i = full((Br,), -inf, dtype=FP32)    # 当前行运行最大值\n' +
    '    l_i = zeros((Br,), dtype=FP32)         # 当前行指数分母累加\n' +
    '    O_acc = zeros((Br, d), dtype=FP32)\n' +
    '    m_scaled = full((Br,), -inf, dtype=FP32)\n' +
    '\n' +
    '    for K_j, V_j in async_tma_prefetch(K_blocks, V_blocks):  # 双缓冲异步搬入 SMEM\n' +
    '        S_ij = mma_dot(Q_i, K_j.T) * scale                   # [Br, Bc] 留在片上\n' +
    '        m_new = maximum(m_i, rowmax(S_ij))\n' +
    '        # FA-4 优化：最大值漂移小于阈值 tau 时跳过 O_acc 向量重缩放\n' +
    '        if any(m_new - m_scaled &gt; tau):\n' +
    '            alpha = fast_exp2((m_scaled - m_new) * LOG2E)    # MUFU.EX2 + FMA 双路\n' +
    '            O_acc = O_acc * alpha[:, None]\n' +
    '            l_i = l_i * alpha\n' +
    '            m_scaled = m_new\n' +
    '        P_ij = fast_exp2((S_ij - m_scaled[:, None]) * LOG2E)\n' +
    '        l_i = l_i + rowsum(P_ij)\n' +
    '        O_acc = O_acc + mma_dot(cast_bf16(P_ij), V_j)        # 累加进 TMEM\n' +
    '        m_i = m_new\n' +
    '\n' +
    '    # 全程仅一次 HBM 写回：O_out [Br, d] 与 logsumexp（供反向重算）\n' +
    '    O_out = O_acc / l_i[:, None]\n' +
    '    return O_out, m_scaled + log(l_i)</code></pre>',

    '<h2 id="a2-compiler-stack">四、演进脉络与工程权衡：算子 DSL、编译栈与 Piecewise CUDA Graphs</h2>',
    '<p>手写 PTX/CUDA 能榨干最后一滴硬件性能，但研发与维护周期动辄以月计。2024–2026 年 GPU 算子编程栈已经收敛为清晰的三层分工，工程师应按瓶颈所在精准选用：</p>',

    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr><th scope="col">编程层 / DSL</th><th scope="col">抽象粒度与控制力</th><th scope="col">典型性能与编译速度</th><th scope="col">最佳工程落点</th></tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>Triton</strong></td><td>Block 级 Python DSL；自动管理合并访存与 SMEM 布局</td><td>常规融合算子达 85–95% 带宽；复杂 SM100 注意力落后 FA-4 约 <code>2.7&times;</code></td><td>快速原型、RMSNorm/RoPE/SwiGLU、自定义轻量融合核</td></tr>',
    '      <tr><td><strong>TileLang</strong><br><small>ICLR 2026 · <code>arXiv:2504.17577</code></small></td><td>可组合 Tile 中心化 Python DSL；显式暴露数据流、布局与流水调度</td><td>~80 行即可写出逼近手写 CUDA 的 MLA / GEMM 核，支持 NVIDIA / AMD / NPU</td><td>跨异构硬件的高性能注意力、稀疏算子与定制研究核</td></tr>',
    '      <tr><td><strong>CUTLASS / CuTe / CuTe-DSL</strong></td><td>基于 <code>Layout = (Shape, Stride)</code> 代数的硬件原生控制；Python 版 CuTe-DSL 彻底消除 C++ 模板瓶颈</td><td>可达峰值极限（FA-4 <code>1,613 TFLOPS</code>）；CuTe-DSL 编译提速 <strong><code>20–30&times;</code></strong></td><td>旗舰库内核（FA-4、NVFP4 GEMM、底层推理引擎主力核）</td></tr>',
    '      <tr><td><strong><code>torch.compile</code> / TorchInductor</strong></td><td>整图捕获自动垂直融合与 Triton 代码生成</td><td>无需手写核即可大幅消除逐元素算子的 HBM 往返读写</td><td>训练前向/反向常规层加速、推理端通用图优化</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',

    '<p><strong>运行时消泡器——从 CUDA Graphs 到 Piecewise CUDA Graphs</strong>：回到 <a href="#a1">A1</a> 那个 <code>26.5 ms &rarr; 10.7 ms</code> 的开篇谜题。在低延迟 Decode 阶段，一个 80 层 Transformer 每步要发射 <code>300–600</code> 个细碎 Kernel，每次 CPU 端提交约需 <code>5–15 &mu;s</code>，累加起来就会制造数毫秒的纯主机发射气泡。标准 <strong>CUDA Graphs</strong> 把整段发射序列录制成静态图，一次提交整批执行；但在线推理中每条请求的 KV 长度和批内位置都在动态变化，导致注意力算子输入形状呈组合爆炸。为此，vLLM V1 与 SGLang 全面落地了 <strong>Piecewise CUDA Graphs（分段图捕获）</strong>：将计算图在动态注意力算子处自动切开——对前后形状规整的 RMSNorm、线性投影、MoE 路由与 MLP 录制静态 CUDA Graph，仅把变长 PagedAttention / FlashMLA 留在图外即时发射，既消除了 90%+ 的 CPU Launch 开销，又避免了海量静态图占爆显存。</p>',

    '<h2 id="a2-pitfalls">五、谬误与陷阱（Fallacies &amp; Pitfalls）</h2>',
    '<div class="pitfall-box">',
    '  <p class="callout-title">算子与编译栈四大高频误区</p>',
    '  <ul>',
    '    <li><strong>谬误 1：“FlashAttention 变快是因为它减少了注意力的 FLOPs 计算量。”</strong> 证伪：恰好相反！FlashAttention 在前向不保存 <code>N&times;N</code> 概率矩阵，反向传播时必须<strong>重新计算</strong> <code>S</code> 与 <code>P</code>，因此总 FLOPs 反而略高于标准实现。它提速数倍的唯一原因是彻底消除了 <code>N&times;N</code> 中间矩阵落盘（HBM 显存占用 <code>O(N²) &rarr; O(Nd)</code>），并将 HBM 读写 IO 复杂度压降至 <code>&Theta;(N²d² / M)</code>（按 <code>M / d²</code> 量级大幅削减片外搬运），用便宜的片上算力换取了极其昂贵的片外带宽。</li>',
    '    <li><strong>谬误 2：“只要用了 Triton，任何算子都能在最新一代 GPU 上跑满峰值。”</strong> 证伪：Triton 在带宽受限的融合算子上性价比极高，但对 SM90/SM100 上极度依赖硬件指令编排（TMEM、2-CTA 集群 MMA、双路 FMA <code>exp2</code>）的算力密集核仍有代差——B200 上 FA-4（CuTe-DSL）达到 <code>1,613 TFLOPS</code>，比 Triton 快 <strong><code>2.7&times;</code></strong>。</li>',
    '    <li><strong>谬误 3：“生产推理里把全模型强行录进一整张 CUDA Graph 效果一定最好。”</strong> 证伪：动态批大小叠加不规则变长前缀会让静态图缓存份数呈指数膨胀，每个捕获图还会锁定独立显存池；现代推理引擎普遍改用 <strong>Piecewise CUDA Graphs</strong> 兼顾零气泡与动态注意力灵活性。</li>',
    '    <li><strong>谬误 4：“写自定义算子只要算术强度够高就不用管访存对齐与 Bank Conflict。”</strong> 证伪：一次非合并全局读取可能浪费 <code>3/4</code> 的 HBM 缓存行，32 路 SMEM Bank 冲突会让片上吞吐暴跌至 <code>1/32</code>，直接把本应吃满 Tensor Core 的算子拖回内存延迟泥潭。</li>',
    '  </ul>',
    '</div>',

    '<h2 id="a2-wrapup">六、本章速查、小结、思考题与参考文献</h2>',
    '<h3 id="a2-cheatsheet">1. 本章算子与编译栈速查</h3>',
    '<div class="cheatsheet-box">',
    '  <div class="data-table-wrap">',
    '    <table class="cheatsheet-table">',
    '      <thead>',
    '        <tr><th scope="col">演进代际 / 技术</th><th scope="col">针对的核心硬件瓶颈</th><th scope="col">标志性机制与实测指标</th></tr>',
    '      </thead>',
    '      <tbody>',
    '        <tr><td><strong>FlashAttention-1 / 2</strong></td><td>HBM <code>O(N²)</code> 读写与容量爆炸</td><td>SRAM 分块 + Online Softmax + 序列维并行</td></tr>',
    '        <tr><td><strong>FlashAttention-3 (SM90)</strong></td><td>Hopper 同步管线气泡与 FP8 离群值</td><td>TMA + WGMMA Warp 分工 + Ping-Pong + Hadamard；H100 <code>~740 T</code> BF16 / <code>1.2 P</code> FP8</td></tr>',
    '        <tr><td><strong>FlashAttention-4 (SM100)</strong></td><td>Blackwell 非对称扩展（SFU &amp; SMEM 落后 MMA）</td><td>FMA <code>exp2</code> 仿真 + 条件重缩放(<code>~10&times;</code>减量) + <code>256 KB</code> TMEM + 2-CTA + CuTe-DSL；B200 <code>1,613 T</code> (71.7% / 论文口径 71%)</td></tr>',
    '        <tr><td><strong>FlashMLA / DeepGEMM</strong></td><td>MLA 解码权重吸收与 <code>1&times;128</code> FP8 缩放</td><td>FlashMLA H800：BF16 达 <code>3,000 GB/s</code> / <code>580&rarr;660 T</code>；FP8 <code>656 B</code> 稀疏核 <code>410 T</code> Decode / <code>640 T</code> Prefill；DeepGEMM ~300 行 JIT 分组核</td></tr>',
    '        <tr><td><strong>Piecewise CUDA Graphs</strong></td><td>低延迟 Decode 的 CPU Launch 气泡</td><td>静态分段捕获线性/MLP + 图外动态执行 PagedAttention</td></tr>',
    '      </tbody>',
    '    </table>',
    '  </div>',
    '</div>',

    '<div class="chapter-summary">',
    '  <h3 id="a2-summary">2. 本章小结</h3>',
    '  <ul>',
    '    <li>GPU 算子优化的本质是<strong>贴着微架构做数据复用与延迟隐藏</strong>：利用合并访存、Swizzle 消 Bank Conflict、TMA 异步双缓冲和 Blackwell <code>256 KB</code> TMEM，让昂贵的 Tensor Core 永不断粮。</li>',
    '    <li>FlashAttention-1 到 FlashAttention-4 的四年演进，完美诠释了“从硬件约束推导算法”：从消除 <code>O(N²)</code> 中间矩阵 HBM 落盘（显存占用降至 <code>O(Nd)</code>、HBM IO 压降至 <code>&Theta;(N²d² / M)</code>），到异步化掩盖延迟，再到 2026 年在 Blackwell 上用 FMA 多项式分担 SFU <code>exp2</code> 瓶颈与 2-CTA 共享 SMEM。</li>',
    '    <li>工程落地切忌盲目手写汇编：通用融合交给 <code>torch.compile</code> / Triton，跨平台定制交给 TileLang，核心瓶颈核交给 CuTe-DSL / FlashMLA / DeepGEMM，主机侧发射延迟交给 Piecewise CUDA Graphs。</li>',
    '  </ul>',
    '</div>',

    '<h3 id="a2-questions">3. 思考题</h3>',
    '<div class="thought-questions">',
    '  <ol>',
    '    <li><span class="badge-diff">★☆☆</span> 请核算 <code>N = 16,384</code>、<code>n_h = 32</code> 头的单层 BF16 标准注意力仅 <code>S</code> 和 <code>P</code> 两个中间矩阵就占多少 GB（十进制）显存？如果采用 FlashAttention 分块大小 <code>B_r = 128, B_c = 64</code>，单块 <code>S_ij</code>（FP32）仅占多少 KB 片上内存？',
    '      <details><summary>展开参考思路</summary><p>标准注意力：<code>2 &times; 32 &times; 16,384&sup2; &times; 2 B = 34,359,738,368 B = 34.36 GB</code>（<code>32.00 GiB</code>），仅单层就吃掉近半张 H100！而 FlashAttention 单块 <code>S_ij</code>（FP32，4 B/元素）仅需 <code>128 &times; 64 &times; 4 B = 32,768 B = 32 KiB</code>，轻松常驻每 SM <code>228 KB</code> 的 SMEM 或 <code>256 KB</code> 的 TMEM 中，实现从 34 GB 到 32 KiB 的 <strong>百万倍级</strong>片外工作集压缩。</p></details>',
    '    </li>',
    '    <li><span class="badge-diff">★★☆</span> 为什么在 FlashAttention-4 中，向后传播（Backward）特别受益于 Blackwell 的 <code>tcgen05.mma</code> 2-CTA 集群模式与 <code>256 KB</code> TMEM？',
    '      <details><summary>展开参考思路</summary><p>注意力反向传播包含 5 次矩阵乘（是前向的 2.5 倍）且需要同时累积 <code>dQ, dK, dV</code>，在 Hopper 上极易因寄存器压力过大产生 Spill，且多个并行 CTA 同时更新同一块 <code>dQ</code> 会触发高竞争的全局 HBM 原子加（Atomic Add）。Blackwell 的 <code>256 KB</code> TMEM 专门承接大矩阵累加器解放通用寄存器；而 2-CTA 集群模式让两个 CTA 协同读取同一份 <code>K/V</code> 分块并直接在集群内归约部分梯度，将 SMEM 带宽消耗与全局 <code>dQ</code> 原子加次数双双减半。</p></details>',
    '    </li>',
    '    <li><span class="badge-diff">★★★</span> 在你负责的推理服务中，出现了一个新的自定义稀疏注意力变体，团队只有 2 周上线窗口且需同时支持 H100 与 AMD MI300X。你会选择 Triton、TileLang 还是 CUTLASS C++？为什么？',
    '      <details><summary>展开参考思路</summary><p>优先选择 <strong>TileLang</strong>（次选 Triton）：CUTLASS C++ / CuTe 深度绑定 NVIDIA 生态且 2 周工期极易在模板调试中超时；Triton 虽然上手最快且跨厂商，但对稀疏索引下的双缓冲流水与显式片上布局调度表达能力有限；TileLang 作为可组合 Tile 级 Python DSL，约 80 行代码即可显式指定片上缓冲区布局与异步流水，且原生编译覆盖 NVIDIA 与 AMD 后端，最契合“2 周交付 + 跨架构 + 逼近峰值”的三角约束。</p></details>',
    '    </li>',
    '  </ol>',
    '</div>',

    '<h3 id="a2-refs">4. 参考文献</h3>',
    '<ol class="ref-list">',
    '  <li><strong>FlashAttention-1 &amp; 2</strong>: Tri Dao et al. <em>FlashAttention: Fast and Memory-Efficient Exact Attention with IO-Awareness</em> (<a href="https://arxiv.org/abs/2205.14135" target="_blank" rel="noopener noreferrer">arXiv:2205.14135</a>) &amp; <em>FlashAttention-2</em> (<a href="https://arxiv.org/abs/2307.08691" target="_blank" rel="noopener noreferrer">arXiv:2307.08691</a>).</li>',
    '  <li><strong>FlashAttention-3</strong>: Jay Shah et al. <em>FlashAttention-3: Fast and Accurate Attention with Asynchrony and Low-precision</em> (NeurIPS 2024). <a href="https://arxiv.org/abs/2407.08608" target="_blank" rel="noopener noreferrer">arXiv:2407.08608</a></li>',
    '  <li><strong>FlashAttention-4</strong>: Ted Zadouri et al. (Tri Dao, senior author). <em>FlashAttention-4: Algorithm and Kernel Pipelining Co-Design for Asymmetric Hardware Scaling</em> (MLSys 2026). <a href="https://arxiv.org/abs/2603.05451" target="_blank" rel="noopener noreferrer">arXiv:2603.05451</a></li>',
    '  <li><strong>FlashMLA &amp; DeepGEMM</strong>: DeepSeek-AI. <a href="https://github.com/deepseek-ai/FlashMLA" target="_blank" rel="noopener noreferrer">github.com/deepseek-ai/FlashMLA</a> · <a href="https://github.com/deepseek-ai/DeepGEMM" target="_blank" rel="noopener noreferrer">github.com/deepseek-ai/DeepGEMM</a></li>',
    '  <li><strong>TileLang</strong>: Lei Wang et al. <em>TileLang: A Composable Tiled Programming Model for AI Systems</em> (ICLR 2026，OpenReview 原题 <em>Bridge Programmability and Performance in Modern Neural Kernels</em>). <a href="https://arxiv.org/abs/2504.17577" target="_blank" rel="noopener noreferrer">arXiv:2504.17577</a> · <a href="https://github.com/tile-ai/tilelang" target="_blank" rel="noopener noreferrer">github.com/tile-ai/tilelang</a></li>',
    '  <li><strong>李博杰</strong>. 《深入理解 AI Infra：量化分析与系统设计》（第 5 章：算子与运行时），2026. <a href="https://github.com/bojieli/ai-infra-book" target="_blank" rel="noopener noreferrer">github.com/bojieli/ai-infra-book</a></li>',
    '</ol>'
  ].join('\n');

  /* ------------------------------------------------------------------------
     Chapter A3: 推理引擎核心机制与显存管理
     ------------------------------------------------------------------------ */
  var a3Html = [
    '<div class="reading-guide">',
    '  <p class="reading-guide-title">阅读指引 · 本章定位与前置知识</p>',
    '  <ul>',
    '    <li><strong>适用角色</strong>：AI Infra / 系统工程师（核心必读）、应用与 Agent 开发者（看懂 API 账单、TTFT/TPOT 指标与前缀缓存物理根因）。</li>',
    '    <li><strong>前置知识</strong>：已掌握 <a href="#a1">A1</a> 屋顶线拐点公式，理解 Transformer 自回归生成与 KV Cache 的基本流程。</li>',
    '    <li><strong>学习目标</strong>：能定量证明 Prefill 与 Decode 的物理分裂，精算 MHA / GQA / MLA / Hybrid-GDN 的单 Token 显存，透彻理解 PagedAttention、Continuous Batching、Chunked Prefill、RadixAttention 与 vLLM V1 / SGLang / TensorRT-LLM 的设计差异。</li>',
    '  </ul>',
    '</div>',

    '<div class="problem-opener">',
    '  <p class="problem-opener-label">OPENING ENGINEERING PUZZLE · 开篇工程问题</p>',
    '  <p>把同一份 <strong>Llama-3 70B（BF16）</strong> 部署在两张 80 GB H100 上对外提供在线对话服务，监控面板上会立刻出现三个看似矛盾的现象：第一，用户输入 2,048 Token 提示词的<strong>首字计算（Prefill）</strong>能把 Tensor Core 吃满，可紧接着进入逐字吐词（<strong>Decode</strong>）时，<code>B = 1</code> 的算力利用率骤跌到不足 <strong><code>0.4%</code></strong>（深度带宽受限近 <strong><code>300&times;</code></strong>）；第二，早期推理框架按最大长度预分配连续显存，静态权重外明明还剩几十 GB，却因为内部/外部碎片白白浪费掉 <strong><code>60–80%</code></strong> 的 KV 空间，并发数刚上两位数就触发排队；第三，一个 20 轮编码 Agent 在同一引擎上运行，仅仅改写了一行系统提示时间戳，首字延迟与输入成本立刻暴涨 <strong><code>5.83&times;</code></strong>。现代推理引擎的一切精妙设计，都是为了同时驯服这三头怪兽。</p>',
    '</div>',

    '<h2 id="a3-prefill-decode">一、第一性原理：Prefill 与 Decode 的物理分野</h2>',
    '<p>自回归大模型推理的一个请求，在物理特征上被硬生生劈成两个截然相反的阶段：一次性并行吃入整段 Prompt 并产出首字 KV Cache 的 <strong>Prefill（预填充）</strong>，以及每次仅输入 1 个新 Token、逐步生成完整回复的 <strong>Decode（解码）</strong>。用 <a href="#a1">A1</a> 的屋顶线公式做一次单步线性层核算，答案瞬间水落石出：</p>',

    '<div class="math-block">',
    '  <div><strong>Prefill vs Decode 算术强度精确推导</strong></div>',
    '  <div>设模型活跃参数量为 N，权重单参数字节宽为 b_w（BF16 = 2 B，FP8 = 1 B，FP4 = 0.5 B），单步并行处理 B 个 Token：</div>',
    '  <div>① 线性投影浮点运算量：F &approx; 2 &middot; N &middot; B   [FLOPs]</div>',
    '  <div>② 权重 HBM 读取量：R_w &approx; N &middot; b_w          [Bytes]（短上下文下远大于激活与 KV 读取）</div>',
    '  <div>③ 算术强度：I_linear = F / R_w &approx; (2 &middot; N &middot; B) / (N &middot; b_w) = <strong>2B / b_w</strong>  [FLOPs/Byte]</div>',
    '  <div>④ 算力饱和批大小阈值：B* = I_ridge &middot; b_w / 2</div>',
    '  <div class="math-note">代入真实硬件拐点：<strong>H100 BF16</strong>（I*=295.4, b_w=2）在 B=1 时 I &approx; 1.0，低于拐点近 <strong>300&times;</strong>，需 B &gtrsim; <strong>295</strong> 才能跨入算力区；<strong>H100 FP8</strong>（I*=590.7, b_w=1）算力翻倍且权重字节减半，饱和阈值仍为 B &gtrsim; <strong>295</strong>；<strong>B200 FP4</strong>（I*=1125.0, b_w=0.5）需 B &gtrsim; <strong>282</strong>；而 <strong>GB300 FP4</strong>（I*=1875.0, b_w=0.5）因 1.5&times; FP4 算力跃升，需要 B &gtrsim; <strong>469</strong> 才能喂饱矩阵单元！</div>',
    '</div>',

    '<p>由此直接推导出在线服务的两大核心服务等级目标（SLO）及其内在张力：</p>',
    '<ul>',
    '  <li><strong>Prefill 受算力约束 &rarr; 决定 TTFT（Time To First Token，首字延迟）</strong>：单条请求就有 <code>B = L_prompt</code>（常达数千至数万 Token），轻松越过 <code>B*</code> 打满 Tensor Core；此时再把两条长 Prefill 拼批并不能降低单条 TTFT，只会互相拖慢。</li>',
    '  <li><strong>Decode 受显存带宽约束 &rarr; 决定 TPOT / ITL（每输出 Token 平均耗时 / 字间延迟）</strong>：因为每次读取全量权重只为每个并发请求产出 1 个 Token，只要总并发批 <code>B &lt; B*</code>，提高批大小就能把读取权重的固定带宽成本分摊给更多用户——吞吐几乎线性翻倍而单用户 ITL 仅小幅上升，<strong>直到显存容量被 KV Cache 填满</strong>！</li>',
    '</ul>',

    '<h2 id="a3-kv-math">二、KV Cache 显存精算：从 MHA/GQA 到 MLA 与混合线性注意力</h2>',
    '<p>既然增大 Decode 并发批 <code>B</code> 是把系统从带宽墙推向算力墙的唯一杠杆，那么<strong>单个 Token 的 KV Cache 占用字节数</strong>就直接决定了单机能撑起的最大并发上限 <code>B_max</code>。下式给出四大主流注意力机制的精确 KV 核算公式（按 <code>128K = 128 &times; 1,024 = 131,072</code> tokens 统一口径，与导读总表 100% 严格对齐）：</p>',

    '<div class="math-block">',
    '  <div><strong>单 Token KV Cache 精确公式（全模型 L 层，KV 元素精度 b_kv）</strong></div>',
    '  <div>① 标准 MHA / GQA / MQA：KV_tok = 2 &middot; L &middot; n_kv &middot; d_h &middot; b_kv</div>',
    '  <div>② DeepSeek MLA（BF16 潜变量 + 解耦 RoPE）：KV_tok = L &middot; (d_c + d_h^R) &middot; b_kv</div>',
    '  <div>③ FlashMLA 生产 FP8 布局（DeepSeek-V3）：每层 512&times;1 B + 64&times;2 B (BF16 RoPE) + 16 B (4&times;FP32 scale) = <strong>656 B/层</strong></div>',
    '  <div>④ 混合线性注意力（如 Qwen3-Next 3:1 GDN:GQA）：75% 线性层仅持固定递归状态 S &isin; &Ropf;^(d_k&times;d_v)（长度 O(1)），仅 25% 全注意力层随上下文增长！</div>',
    '</div>',

    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr>',
    '        <th scope="col">模型与注意力机制</th>',
    '        <th scope="col">结构参数</th>',
    '        <th scope="col" class="num">每 Token 精确字节</th>',
    '        <th scope="col" class="num">128K (131,072 tok) KV</th>',
    '        <th scope="col" class="num">相对 MHA 压缩比</th>',
    '      </tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>Llama-3 70B · GQA-8</strong> (BF16)</td><td><code>L=80, n_kv=8, d_h=128</code></td><td class="num">327,680 B (320.0 KiB)</td><td class="num"><strong>40.00 GiB</strong> (42.95 GB)</td><td class="num">8.00&times; (vs 64-head MHA)</td></tr>',
    '      <tr><td>DeepSeek-V3 · 反事实 MHA (BF16)</td><td><code>L=61, n_h=128, d_h=128</code></td><td class="num">3,997,696 B (~4.00 MB)</td><td class="num">523.99 GB (488.00 GiB)</td><td class="num">1.00&times; (基准)</td></tr>',
    '      <tr><td>DeepSeek-V3 · 反事实 GQA-16 (BF16)</td><td><code>L=61, n_kv=16, d_h=128</code></td><td class="num">499,712 B (~500 KB)</td><td class="num">65.50 GB (61.00 GiB)</td><td class="num">8.00&times;</td></tr>',
    '      <tr><td>DeepSeek-V3 · 反事实 GQA-8 (BF16)</td><td><code>L=61, n_kv=8, d_h=128</code></td><td class="num">249,856 B (~250 KB)</td><td class="num">32.75 GB (30.50 GiB)</td><td class="num">16.00&times;</td></tr>',
    '      <tr><td><strong>DeepSeek-V3 · MLA</strong> (BF16)</td><td><code>L=61, d_c=512, d_h^R=64</code></td><td class="num"><strong>70,272 B</strong> (~70.3 KB)</td><td class="num"><strong>9.21 GB</strong> (8.58 GiB)</td><td class="num"><strong>56.89&times;</strong> (-98.24%)</td></tr>',
    '      <tr><td><strong>DeepSeek-V3 · FlashMLA</strong> (生产 FP8)</td><td><code>61 层 &times; 656 B/层</code></td><td class="num"><strong>40,016 B</strong> (~40.0 KB)</td><td class="num"><strong>5.24 GB</strong> (4.88 GiB)</td><td class="num"><strong>99.90&times;</strong> (-99.00%)</td></tr>',
    '      <tr><td><strong>Qwen3-Next 3:1 Hybrid</strong> (GDN:GQA)</td><td>75% Gated DeltaNet + 25% GQA</td><td class="num">动态 KV 再减 ~4&times;</td><td class="num">线性层 O(1) 常数状态</td><td class="num">超长上下文近线性突破</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',
    '<p class="table-note">工程含义：如果不做 MLA 压缩，DeepSeek-V3 跑一条 128K 对话仅 KV Cache 就要吃掉 <code>523.99 GB</code>（相当于 6.5 张 H100）；启用 MLA + 生产 FP8 后骤降至仅 <strong><code>5.24 GB</code></strong>（缩减 <code>99.00%</code>），直接将高并发长上下文服务从“不可行”拉回单机 8 卡可行域（MLA 权重吸收数学详见 <a href="#b1">B1</a>）。</p>',

    '<div class="lab-mount" data-lab="calc-1" data-mode="kv"></div>',

    '<h2 id="a3-memory-scheduling">三、显存管理与调度原语：PagedAttention、Chunked Prefill 与 RadixAttention</h2>',
    '<p>算出 KV 理论最小体积只是第一步；把显存管好、把 Prefill 与 Decode 排好队，则是现代推理引擎架构的四大支柱。</p>',

    '<figure class="diagram-figure">',
    '  <div class="diagram-scroll">',
    '    <svg class="tech-diagram" viewBox="0 0 760 416" role="img" aria-label="PagedAttention 虚拟页表映射与 RadixAttention 前缀树复用机制图">',
    '      <defs>',
    '        <marker id="a3-arrow-solid" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-ink)" />',
    '        </marker>',
    '        <marker id="a3-arrow-dashed" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-line)" />',
    '        </marker>',
    '      </defs>',
    '      <rect x="0" y="0" width="760" height="416" rx="6" fill="var(--diag-bg)" />',

    '      <!-- Top Band: PagedAttention -->',
    '      <rect x="18" y="16" width="724" height="160" rx="8" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.5" />',
    '      <text x="34" y="40" fill="var(--diag-ink)" font-size="15" font-weight="700">PagedAttention 虚拟内存映射（碎片 60–80% → &lt;4%，支持 CoW 共享）</text>',

    '      <!-- Logical Requests -->',
    '      <rect x="34" y="54" width="198" height="50" rx="5" fill="var(--diag-bg)" stroke="var(--diag-blue-stroke)" stroke-width="1.2" />',
    '      <text x="133" y="75" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="650">请求 A 逻辑块</text>',
    '      <text x="133" y="96" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="14">[Sys0][Sys1][A2]</text>',

    '      <rect x="34" y="114" width="198" height="50" rx="5" fill="var(--diag-bg)" stroke="var(--diag-amber-stroke)" stroke-width="1.2" />',
    '      <text x="133" y="135" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="650">请求 B 逻辑块</text>',
    '      <text x="133" y="156" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="14">[Sys0][Sys1][B2]</text>',

    '      <!-- Dashed mapping arrows -->',
    '      <line x1="232" y1="79" x2="254" y2="95" stroke="var(--diag-line)" stroke-width="1.8" stroke-dasharray="5,3" marker-end="url(#a3-arrow-dashed)" />',
    '      <line x1="232" y1="139" x2="254" y2="123" stroke="var(--diag-line)" stroke-width="1.8" stroke-dasharray="5,3" marker-end="url(#a3-arrow-dashed)" />',

    '      <!-- Block Table -->',
    '      <rect x="258" y="54" width="190" height="110" rx="6" fill="var(--diag-bg)" stroke="var(--diag-slate-stroke)" stroke-width="1.3" />',
    '      <text x="353" y="77" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="700">Block Table 页表</text>',
    '      <text x="353" y="102" text-anchor="middle" fill="var(--diag-ink)" font-size="14">Sys0→P1 · Sys1→P4</text>',
    '      <text x="353" y="126" text-anchor="middle" fill="var(--diag-ink)" font-size="14">A2→P2 · B2→P6</text>',
    '      <text x="353" y="150" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="14">ref(P1,P4)=2 (CoW)</text>',

    '      <!-- Solid data arrow -->',
    '      <line x1="448" y1="109" x2="472" y2="109" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#a3-arrow-solid)" />',

    '      <!-- Physical Pool -->',
    '      <rect x="476" y="54" width="250" height="110" rx="6" fill="var(--diag-bg)" stroke="var(--diag-blue-stroke)" stroke-width="1.2" />',
    '      <text x="601" y="76" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="650">HBM 物理块池（16 tok/块）</text>',
    '      <rect x="490" y="86" width="104" height="30" rx="4" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.2" />',
    '      <text x="542" y="106" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="600">P1 共享</text>',
    '      <rect x="608" y="86" width="104" height="30" rx="4" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.2" />',
    '      <text x="660" y="106" text-anchor="middle" fill="var(--diag-ink)" font-size="14">P2 (A2)</text>',
    '      <rect x="490" y="124" width="104" height="30" rx="4" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.2" />',
    '      <text x="542" y="144" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="600">P4 共享</text>',
    '      <rect x="608" y="124" width="104" height="30" rx="4" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.2" />',
    '      <text x="660" y="144" text-anchor="middle" fill="var(--diag-ink)" font-size="14">P6 (B2)</text>',

    '      <!-- Corridor -->',
    '      <line x1="133" y1="178" x2="133" y2="206" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#a3-arrow-solid)" />',
    '      <text x="147" y="198" fill="var(--diag-ink)" font-size="14" font-weight="550">物理块句柄挂入 Radix 树按前缀索引</text>',
    '      <line x1="620" y1="208" x2="620" y2="180" stroke="var(--diag-line)" stroke-width="1.8" stroke-dasharray="6,4" marker-end="url(#a3-arrow-dashed)" />',
    '      <text x="606" y="198" text-anchor="end" fill="var(--diag-ink-muted)" font-size="14" font-weight="550">LRU 淘汰冷前缀回收显存块</text>',

    '      <!-- Bottom Band: RadixAttention -->',
    '      <rect x="18" y="210" width="724" height="160" rx="8" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.5" />',
    '      <text x="34" y="234" fill="var(--diag-ink)" font-size="15" font-weight="700">RadixAttention 前缀树（20 轮 Agent 稳定前缀命中率 92.1%）</text>',

    '      <rect x="34" y="266" width="204" height="66" rx="6" fill="var(--diag-bg)" stroke="var(--diag-green-stroke)" stroke-width="1.3" />',
    '      <text x="136" y="293" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="650">Root: System + Tools</text>',
    '      <text x="136" y="317" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="14">10,000 tok · 常驻命中</text>',

    '      <line x1="238" y1="299" x2="264" y2="299" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#a3-arrow-solid)" />',

    '      <rect x="268" y="266" width="194" height="66" rx="6" fill="var(--diag-bg)" stroke="var(--diag-green-stroke)" stroke-width="1.3" />',
    '      <text x="365" y="293" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="650">历史轮次 T1..T19</text>',
    '      <text x="365" y="317" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="14">直接复用 · 零 Prefill</text>',

    '      <line x1="462" y1="286" x2="494" y2="274" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#a3-arrow-solid)" />',
    '      <line x1="462" y1="312" x2="494" y2="328" stroke="var(--diag-line)" stroke-width="1.8" stroke-dasharray="5,3" marker-end="url(#a3-arrow-dashed)" />',

    '      <rect x="498" y="246" width="228" height="52" rx="6" fill="var(--diag-bg)" stroke="var(--diag-blue-stroke)" stroke-width="1.3" />',
    '      <text x="612" y="268" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="650">第 20 轮增量 (+1.5K)</text>',
    '      <text x="612" y="289" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="14">仅算新增 · 账单 $0.2495</text>',

    '      <rect x="498" y="308" width="228" height="52" rx="6" fill="var(--diag-coral)" stroke="var(--diag-coral-stroke)" stroke-width="1.3" />',
    '      <text x="612" y="330" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="650">前缀被篡改（时间戳）</text>',
    '      <text x="612" y="351" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="14">整树失配 · 5.83× 账单</text>',

    '      <!-- Legend -->',
    '      <line x1="48" y1="395" x2="88" y2="395" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#a3-arrow-solid)" />',
    '      <text x="98" y="400" fill="var(--diag-ink)" font-size="14">数据流 / 物理 KV 块零拷贝复用</text>',
    '      <line x1="414" y1="395" x2="454" y2="395" stroke="var(--diag-line)" stroke-width="1.8" stroke-dasharray="6,4" marker-end="url(#a3-arrow-dashed)" />',
    '      <text x="464" y="400" fill="var(--diag-ink-muted)" font-size="14">控制流（页表映射 / LRU 与失配分支）</text>',
    '    </svg>',
    '  </div>',
    '  <figcaption class="diagram-caption">图 A3-1：PagedAttention 逻辑块到非连续物理显存页的映射与 CoW 共享（上），及 RadixAttention 前缀树如何直接决定多轮 Agent 成本（下）。</figcaption>',
    '</figure>',

    '<h3 id="a3-paged-continuous">1. PagedAttention 与 Continuous Batching</h3>',
    '<ul>',
    '  <li><strong>PagedAttention（vLLM，SOSP 2023，<code>arXiv:2309.06180</code>）</strong>：直接借鉴操作系统的虚拟内存分页思想，将每个请求的 KV Cache 切分为固定大小的 <strong>KV Block</strong>（典型如每块 <code>16</code> 个 Token），逻辑上连续、物理 HBM 上完全无需连续，通过一张轻量 <strong>Block Table</strong> 按需动态申请页帧。它一举将 KV 显存碎片浪费从早期静态预分配的 <strong><code>60–80%</code></strong> 压降至 <strong><code>&lt; 4%</code></strong>（仅剩尾块半页内碎片），并天然支持基于引用计数的 <strong>Copy-on-Write（CoW）</strong>——多条并行采样（<code>n &gt; 1</code>）、束搜索或共享系统提示词只需在写分叉时复制尾块。</li>',
    '  <li><strong>Continuous Batching（连续批处理，Orca，OSDI 2022）</strong>：抛弃传统请求级静态批处理（必须等批里最长的一条生成完 <code>&lt;EOS&gt;</code>，短请求槽位才能释放），改为<strong>迭代级（Iteration-Level）调度</strong>：每完成一个 Decode 步，已结束请求立刻退出释放 KV 块，等待队列中的新请求无缝补入当前批次，大幅消除尾长度空转。</li>',
    '</ul>',

    '<h3 id="a3-chunked-radix">2. Chunked Prefill 与 RadixAttention 前缀复用</h3>',
    '<ul>',
    '  <li><strong>Chunked Prefill（分块预填充，Sarathi-Serve，OSDI 2024，<code>arXiv:2403.02310</code>）</strong>：混部连续批处理存在致命隐患——当一条 8K Token 的新 Prompt 突然抵达并抢占 GPU 做 Prefill 时，同卡正在平滑吐字的所有 Decode 请求会被瞬间冻结数百毫秒（<strong>生成停顿 / Generation Stall</strong>）。Sarathi-Serve 将长 Prefill 切分成固定 Token 预算（如 <code>C = 512–2,048</code> tokens）的微块，与当前所有 Decode Token 拼进同一个迭代步里并行执行，既把最坏字间延迟（ITL）严密锁死在 <code>T_p(C)</code> 以内，又借 Prefill 顺手拉高了线性层算术强度，实现近乎零停顿（Stall-Free）的吞吐—延迟双赢。</li>',
    '  <li><strong>Prefix Caching 与 RadixAttention（SGLang，<code>arXiv:2312.07104</code>）</strong>：在多轮对话、Few-shot 提示与自主 Agent 工具循环中，相邻请求往往共享数千至数万 Token 的完全一致前缀。SGLang 用一棵 <strong>LRU 淘汰的基数树（Radix Tree）</strong> 组织已释放但仍留在 HBM 中的物理 KV 块句柄：新请求到来时沿树匹配最长公共前缀，命中部分实现<strong>零拷贝、零计算复用</strong>。这也正是底层 AI Infra 与上层 Agent 经济学的直接交汇点——在 <a href="#c2">C2 上下文工程</a> 的 20 轮编码 Agent 基准测试中（<code>S = 4,000, T = 6,000, step = 1,500</code>），保持只增不改前缀可实现 <strong><code>92.1%</code></strong> 的 KV 命中率（446,500 / 485,000 tokens）；而一旦首行被时间戳篡改导致前缀失配，账单立刻飙涨 <strong><code>5.83&times;</code></strong>（<code>$0.2495 &rarr; $1.4550</code>），后台 Prefill 算力消耗狂翻 <strong><code>12.6&times;</code></strong>！</li>',
    '</ul>',

    '<details class="optional-deep">',
    '  <summary>[可选深入] 显存告急抢占时，为什么 vLLM V1 默认选择 RECOMPUTE 而非 Swap 到 CPU？</summary>',
    '  <div class="optional-deep-body">',
    '    <p>当并发解码突发拉长、HBM 物理 KV 块耗尽时，引擎必须抢占部分低优先级请求以防死锁。早期系统常提供两种策略：把被抢占请求的 KV 换出到主机内存（<code>SWAP</code>），或者直接丢弃 KV 并在恢复时重新做一次 Prefill（<code>RECOMPUTE</code>）。</p>',
    '    <p>算一笔物理账就能看清为什么 <strong>vLLM V1 默认改为 <code>RECOMPUTE</code></strong>：一条 <code>4,096</code> Token 的 Llama-3 70B 请求，KV 体积为 <code>1.34 GB</code>。走 PCIe Gen5 &times;16（有效约 <code>50 GB/s</code>）一出一进两次拷贝耗时约 <strong><code>54 ms</code></strong>，还要长期占用昂贵主机 DRAM 与 DMA 通道；而在 H100/B200 配合 FlashAttention 与 Chunked Prefill 下，把 4K Token 拼接重算的增量开销往往与换入换出持平甚至更快（尤其是 DeepSeek FlashMLA FP8 仅 <code>164 MB</code> 时），且无需维护复杂的异步换出状态机与主机内存碎片。只有超长上下文（<code>&gt; 32K</code>）或搭配 Mooncake/LMCache 分布式 RDMA 内存池时，异步 Offload 才会重新占据上风。</p>',
    '  </div>',
    '</details>',

    '<h2 id="a3-scheduler-code">四、核心机制骨架：带前缀复用与 Token 预算的迭代调度循环</h2>',
    '<p>现代推理引擎调度器的精髓，就是在每一个前向迭代步里同时平衡“前缀命中复用”“Decode 延迟护航”与“Chunked Prefill 预算填满”。以下 30 行骨架完整展示了这一核心闭环：</p>',

    '<pre class="code-block"><code data-lang="python"># 迭代级连续批调度器：Radix 前缀复用 + Decode 优先 + Chunked Prefill 预算\n' +
    'def schedule_step(running, waiting, radix_tree, kv_pool, token_budget=2048):\n' +
    '    batch_tokens, used, i = [], 0, 0\n' +
    '    # 1. 优先护航在途 Decode，显存不足时按尾请求抢占并退回 waiting 重算\n' +
    '    while i &lt; len(running) and used &lt; token_budget:\n' +
    '        req = running[i]\n' +
    '        while not kv_pool.can_append_token(req):\n' +
    '            victim = running.pop()              # 抢占最新进入的请求\n' +
    '            kv_pool.free_blocks(victim.blocks)  # vLLM V1 默认 RECOMPUTE\n' +
    '            victim.reset_to_prefill()\n' +
    '            waiting.appendleft(victim)\n' +
    '            if victim is req: break             # 自身也被抢占则跳过\n' +
    '        else:\n' +
    '            kv_pool.append_slot(req)            # 必要时分配新 16-tok 物理页\n' +
    '            batch_tokens.append((req.id, req.last_token, "decode"))\n' +
    '            used, i = used + 1, i + 1\n' +
    '    # 2. 用剩余 Token 预算塞入 Chunked Prefill，并先走 Radix 树零拷贝命中前缀\n' +
    '    while waiting and used &lt; token_budget:\n' +
    '        req = waiting[0]\n' +
    '        if req.prefill_pos == 0:\n' +
    '            blocks, req.prefill_pos = radix_tree.match_prefix(req.prompt_ids)\n' +
    '            req.attach_shared_blocks(blocks)    # CoW 引用计数 +1\n' +
    '        chunk = min(req.remaining_prefill(), token_budget - used)\n' +
    '        if not kv_pool.alloc_for_tokens(req, chunk):\n' +
    '            break\n' +
    '        batch_tokens.append((req.id, req.slice_prompt(chunk), "prefill"))\n' +
    '        used += chunk\n' +
    '        if req.prefill_done():\n' +
    '            running.append(waiting.popleft())\n' +
    '    return batch_tokens</code></pre>',

    '<h2 id="a3-engines">五、演进脉络与推理引擎对比：vLLM V1 vs SGLang vs TensorRT-LLM</h2>',
    '<p>2023 年还是“各显神通”的草创期，到 2025–2026 年生产级推理引擎已收敛为三大主力阵营。三者在核心原语上殊途同归，但在运行时架构、生态定位与前沿特性节奏上各有鲜明取舍：</p>',

    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr>',
    '        <th scope="col">对比维度</th>',
    '        <th scope="col">vLLM（V1 架构）</th>',
    '        <th scope="col">SGLang</th>',
    '        <th scope="col">TensorRT-LLM</th>',
    '      </tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>核心运行时架构</strong></td><td>独立多进程 <code>EngineCore</code> + ZMQ 通信，彻底重叠 CPU 分词调度与 GPU 执行（较 V0 吞吐<strong>最高 1.7&times;</strong>，即最高 +70%）</td><td>零开销（Zero-Overhead）CPU 调度器，异步提前一拍准备下一轮元数据，极低调度抖动</td><td>NVIDIA 深度定制 C++/CUDA 编译引擎与新 PyTorch 后端双轨并进</td></tr>',
    '      <tr><td><strong>KV 与前缀缓存</strong></td><td>PagedAttention + 自动前缀缓存（未命中开销 <code>&lt;1%</code>）与 Chunked Prefill <strong>默认全开</strong>；默认 <code>RECOMPUTE</code> 抢占</td><td><strong>RadixAttention</strong> 基数树原生自动前缀复用，多轮 Agent / 树搜索前缀命中体验极佳</td><td>Paged KV Cache + KV 复用；深度对接 NVIDIA Dynamo 与 LMCache 多级卸载</td></tr>',
    '      <tr><td><strong>CUDA Graph 与约束解码</strong></td><td><strong>Piecewise CUDA Graphs</strong> 默认启用；集成 XGrammar / Guidance</td><td>分段 CUDA Graph；首创 <strong>Compressed FSM 跳跃解码</strong> + XGrammar 原生集成</td><td>静态/动态 Shape 深度图融合与低层算子特调；支持 XGrammar</td></tr>',
    '      <tr><td><strong>前沿特性与硬件生态</strong></td><td>硬件覆盖最广（NVIDIA、AMD ROCm、Intel XPU、TPU），社区模型首日适配极快</td><td>DeepSeek <strong>DP-Attention + Wide-EP</strong>、Spec V2（EAGLE-3 / MTP）落地极其激进</td><td>NVIDIA 独占生态，Hopper/Blackwell <strong>NVFP4 / GB300</strong> Day-0 峰值压榨与 Dynamo 原生协同</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',

    '<h2 id="a3-pitfalls">六、谬误与陷阱（Fallacies &amp; Pitfalls）</h2>',
    '<div class="pitfall-box">',
    '  <p class="callout-title">推理服务调优四大高频误区</p>',
    '  <ul>',
    '    <li><strong>谬误 1：“只要把最大并发批大小（max_num_seqs）拉得越大，系统体验就越好。”</strong> 证伪：增大批大小只能提升<strong>系统总吞吐</strong>，却会同步拉长单用户 ITL——因为每步要扫过更大总量的 KV Cache 且逐步逼近算力拐点 <code>B*</code>。生产配置必须在 TTFT 与 TPOT/ITL SLO 红线约束下求最大 <strong>Goodput（达标有效吞吐）</strong>，而非裸吞吐。</li>',
    '    <li><strong>谬误 2：“开启了引擎的 Prefix Caching，多轮 Agent 就自动省钱提速了。”</strong> 证伪：RadixAttention 依赖<strong>逐 Token 字节级精确前缀匹配</strong>。只要应用层在 System Prompt 头部放了动态时间戳、随机 Request ID，或每轮动态增删工具 JSON 顺序，命中率就会瞬间归零（账单暴涨 <code>5.83&times;</code>、Prefill 算力暴涨 <code>12.6&times;</code>）。</li>',
    '    <li><strong>谬误 3：“单卡显存很大，直接按 <code>max_model_len = 128K</code> 给每条请求预分配连续 KV 更简单高效。”</strong> 证伪：真实线上请求长度服从重尾分布（大量请求仅几百 Token），静态按上限预分配会造成 <code>60–80%</code> 的显存空置浪费，并发上限直接腰斩数倍；必须使用 PagedAttention 动态按页分配。</li>',
    '    <li><strong>谬误 4：“开了 Chunked Prefill 就彻底解决了 Prefill 与 Decode 的一切互相干扰。”</strong> 证伪：Chunked Prefill 确实把单步 ITL 尖峰压进了 <code>T_p(C)</code>，但混部模式下高并发长 Prompt 仍会持续争抢同一批 GPU 的 HBM 带宽与计算片，导致 Decode 尾延迟飘升且难以针对两个阶段采用不同的并行策略——这正是 <a href="#a4">A4</a> 引入 PD 分离的根本原因。</li>',
    '  </ul>',
    '</div>',

    '<h2 id="a3-wrapup">七、本章速查、小结、思考题与参考文献</h2>',
    '<h3 id="a3-cheatsheet">1. 推理显存与调度速查表</h3>',
    '<div class="cheatsheet-box">',
    '  <div class="data-table-wrap">',
    '    <table class="cheatsheet-table">',
    '      <thead>',
    '        <tr><th scope="col">核心机制 / 公式</th><th scope="col">关键定量指标</th><th scope="col">解决的核心痛点</th></tr>',
    '      </thead>',
    '      <tbody>',
    '        <tr><td><strong>算术强度与饱和批</strong></td><td><code>I &approx; 2B / b_w</code>，<code>B* = I* &middot; b_w / 2</code></td><td>量化 Prefill (TTFT) vs Decode (TPOT) 物理边界</td></tr>',
    '        <tr><td><strong>KV Cache 压缩代差</strong></td><td>Llama-70B <code>320 KiB/tok</code> vs FlashMLA <code>40.0 KB/tok</code></td><td>突破 <code>B_max</code> 显存容量天花板，让单机撑起高并发长上下文</td></tr>',
    '        <tr><td><strong>PagedAttention</strong></td><td>显存碎片 <code>60–80% &rarr; &lt;4%</code>，支持 CoW</td><td>消除静态连续预分配导致的内部/外部显存浪费</td></tr>',
    '        <tr><td><strong>Chunked Prefill</strong></td><td>单步 Token 预算 <code>C = 512–2,048</code></td><td>消除长 Prompt 引发的数百毫秒 Decode ITL 停顿</td></tr>',
    '        <tr><td><strong>RadixAttention</strong></td><td>20 轮 Agent 命中率 <code>92.1%</code>，省 <code>5.83&times;</code> 账单</td><td>跨多轮对话、Agent 与树搜索的零拷贝前缀复用</td></tr>',
    '      </tbody>',
    '    </table>',
    '  </div>',
    '</div>',

    '<div class="chapter-summary">',
    '  <h3 id="a3-summary">2. 本章小结</h3>',
    '  <ul>',
    '    <li>LLM 推理是两个物理特性截然对立的阶段拼装而成的：Prefill 算力受限、主导 TTFT；Decode 带宽受限、主导 TPOT，靠提高并发批 <code>B</code> 逼近拐点 <code>B*</code> 摊薄权重读取。</li>',
    '    <li>KV Cache 显存决定并发天花板：从 GQA 到 DeepSeek MLA（<code>56.89&times;</code> 压缩，FP8 下 128K 仅 <code>5.24 GB</code>）与 Hybrid Gated DeltaNet，模型架构与推理显存强耦合。</li>',
    '    <li>PagedAttention（消碎片）、Continuous Batching（消尾空转）、Chunked Prefill（消停顿）与 RadixAttention（消重复预填充）共同构成了 vLLM V1、SGLang 与 TensorRT-LLM 的现代化底座。</li>',
    '  </ul>',
    '</div>',

    '<h3 id="a3-questions">3. 思考题</h3>',
    '<div class="thought-questions">',
    '  <ol>',
    '    <li><span class="badge-diff">★☆☆</span> 在单张 H200 SXM（<code>141 GB</code> HBM3e）上部署 FP8 精度的 Llama-3 70B（权重约 <code>70.55 GB</code>），预留 <code>14.45 GB</code> 给框架与激活，剩余 <code>56 GB</code>（十进制）全部用于 BF16 KV Cache（<code>327,680 B/tok</code>）。如果每条并发请求平均长度为 <code>4,096</code> tokens，理论上最多支持多少路并发？若开启 FP8 KV Cache，并发上限如何变化？',
    '      <details><summary>展开参考思路</summary><p>每条 4,096 Token 请求占用的 BF16 KV 为 <code>4,096 &times; 327,680 B = 1,342,177,280 B &approx; 1.342 GB</code>（<code>1.25 GiB</code>）。用 <code>56 GB / 1.342 GB &approx; 41</code> 路并发（计入 PagedAttention 约 <code>&lt;4%</code> 尾块碎片，稳态约 <code>40</code> 路）。若开启 FP8 KV Cache，每 Token 减半至 <code>163,840 B</code>，并发上限直接翻倍至约 <strong><code>80</code> 路</strong>——这能把总有效批大小显著推向 H200 的算力拐点，同步抬高整卡吞吐。</p></details>',
    '    </li>',
    '    <li><span class="badge-diff">★★☆</span> 为什么在 H100 上把模型权重从 BF16 量化到 FP8 后，单请求 Decode 延迟减半，但<strong>让线性层刚好饱和算力的批大小阈值 <code>B*</code> 却几乎没有变化</strong>（仍约 <code>295</code>）？',
    '      <details><summary>展开参考思路</summary><p>因为 <code>B* = I_ridge &middot; b_w / 2 = (&Pi; / &beta;) &middot; (b_w / 2)</code>。从 BF16 切到 FP8 时，权重字节 <code>b_w</code> 减半（<code>2 &rarr; 1</code>，让单请求读取时间减半），但同时 H100 的 FP8 稠密峰值算力 <code>&Pi;</code> 恰好翻倍（<code>989.5 &rarr; 1,979 TFLOPS</code>），两者在乘积 <code>&Pi; &middot; b_w</code> 中精确抵消！因此要真正抬高饱和批大小阈值，必须出现算力增长倍数大于位宽缩减倍数的情形——例如 GB300 NVL72 的 NVFP4（算力为 FP8 的 <code>3&times;</code> 而位宽仅减半，故 <code>B*</code> 跃升至 <code>469</code>）。</p></details>',
    '    </li>',
    '    <li><span class="badge-diff">★★★</span> 你的团队开发了一个多租户文档问答 Agent，不同用户共享一套 <code>8,000</code> tokens 的系统指令与工具定义，但各自追问不同文档。如果在 SGLang / vLLM 集群前面部署普通轮询（Round-Robin）负载均衡，会发生什么？应如何改造路由层？',
    '      <details><summary>展开参考思路</summary><p>普通轮询会把同一个用户的第 <code>k</code> 轮和第 <code>k+1</code> 轮对话随机打散到不同副本节点上——尽管每台机器都能缓存公共的 <code>8,000</code> tokens 系统前缀，但该用户动辄数万 tokens 的多轮文档观测历史将在每次轮询时全部缓存失配、被迫重算 Prefill！正确做法是在接入层引入 <strong>KV-Cache 感知亲和路由（Prefix-Aware / Session-Affinity Router）</strong>，依据对话前缀哈希或会话 ID 将同一上下文树持续定向到已热缓存该前缀的节点，并在节点过载时结合队列深度做加权折中（如 <a href="#a4">A4</a> NVIDIA Dynamo Smart Router 所做）。</p></details>',
    '    </li>',
    '  </ol>',
    '</div>',

    '<h3 id="a3-refs">4. 参考文献</h3>',
    '<ol class="ref-list">',
    '  <li><strong>PagedAttention / vLLM</strong>: Woosuk Kwon et al. <em>Efficient Memory Management for Large Language Model Serving with PagedAttention</em> (SOSP 2023). <a href="https://arxiv.org/abs/2309.06180" target="_blank" rel="noopener noreferrer">arXiv:2309.06180</a></li>',
    '  <li><strong>Orca (Continuous Batching)</strong>: Gyeong-In Yu et al. <em>Orca: A Distributed Serving System for Transformer-Based Generative Models</em> (USENIX OSDI 2022).</li>',
    '  <li><strong>Sarathi-Serve (Chunked Prefill)</strong>: Amey Agrawal et al. <em>Taming Throughput-Latency Tradeoff in LLM Inference with Sarathi-Serve</em> (USENIX OSDI 2024). <a href="https://arxiv.org/abs/2403.02310" target="_blank" rel="noopener noreferrer">arXiv:2403.02310</a></li>',
    '  <li><strong>SGLang / RadixAttention</strong>: Lianmin Zheng et al. <em>SGLang: Efficient Execution of Structured Language Model Programs</em> (2023/2024). <a href="https://arxiv.org/abs/2312.07104" target="_blank" rel="noopener noreferrer">arXiv:2312.07104</a></li>',
    '  <li><strong>DeepSeek-V2 / V3 (MLA) &amp; FlashMLA</strong>: <a href="https://arxiv.org/abs/2405.04434" target="_blank" rel="noopener noreferrer">arXiv:2405.04434</a> · <a href="https://arxiv.org/abs/2412.19437" target="_blank" rel="noopener noreferrer">arXiv:2412.19437</a> · <a href="https://github.com/deepseek-ai/FlashMLA" target="_blank" rel="noopener noreferrer">github.com/deepseek-ai/FlashMLA</a></li>',
    '  <li><strong>Gated DeltaNet &amp; Qwen3-Next</strong>: Songlin Yang et al. (<a href="https://arxiv.org/abs/2412.06464" target="_blank" rel="noopener noreferrer">arXiv:2412.06464</a>); Qwen Team (<a href="https://qwen.ai/blog?id=qwen3-next" target="_blank" rel="noopener noreferrer">Qwen3-Next Blog</a>).</li>',
    '  <li><strong>李博杰</strong>. 《深入理解 AI Infra：量化分析与系统设计》（第 2、8 章：模型架构与推理优化），2026. <a href="https://github.com/bojieli/ai-infra-book" target="_blank" rel="noopener noreferrer">github.com/bojieli/ai-infra-book</a></li>',
    '</ol>'
  ].join('\n');

  /* ------------------------------------------------------------------------
     Chapter A4: 前沿推理架构：PD 分离、投机解码、FP4 与 Wide-EP
     ------------------------------------------------------------------------ */
  var a4Html = [
    '<div class="reading-guide">',
    '  <p class="reading-guide-title">阅读指引 · 本章定位与前置知识</p>',
    '  <ul>',
    '    <li><strong>适用角色</strong>：AI Infra / 分布式系统工程师与推理架构师（核心必读）。</li>',
    '    <li><strong>前置知识</strong>：已掌握 <a href="#a1">A1</a> 互联拓扑（NVLink / IB RDMA）与 <a href="#a3">A3</a> 批处理/KV 显存调度。</li>',
    '    <li><strong>学习目标</strong>：掌握 2025–2026 超大规模生产推理的四大核心武器——PD 分离（DistServe / Mooncake / Dynamo+NIXL）、无损投机解码（EAGLE-3 / MTP 与高并发盈亏拐点）、Blackwell 低精度量化（FP8 / OCP MXFP4 vs NVFP4），以及 Wide-EP MoE 服务（DP-Attention / DeepEP / EPLB / DBO）。</li>',
    '  </ul>',
    '</div>',

    '<div class="problem-opener">',
    '  <p class="problem-opener-label">OPENING ENGINEERING PUZZLE · 开篇工程问题</p>',
    '  <p>当你准备把满血版 <strong>DeepSeek-V3（671B 总参数 / 37B 激活参数，256 个路由专家 top-8）</strong>推上百万日活生产环境时，沿用传统的 <code>TP8</code> 单机混部方案会瞬间触发“三重崩塌”：第一，长提示词与思考链并发抵达时，Prefill 即使分块仍持续抬高 Decode 尾延迟（ITL 抖动失控）；第二，MLA 的单份潜变量 KV（<code>512 + 64</code> 维）无法沿头维切分，强行跑 <code>TP8</code> 会把同一份 KV 原样复制 <strong><code>8&times;</code></strong> 吃光显存；第三，工程师本以为每步 Decode 只读 <code>37B</code> 激活权重，可当并发批拉到 <code>B = 64</code> 时，批内命中的不重复专家并集竟然暴涨到 <strong><code>222.4 / 256</code>（高达 <code>86.9%</code> 的总专家权重！）</strong>——硬件被迫每步把几乎整个 671B 模型从 HBM 拖出来一遍！本章拆解业界如何用四套前沿架构逐一击破上述物理死局。</p>',
    '</div>',

    '<h2 id="a4-pd-disagg">一、Prefill–Decode 分离：从干扰消除到以 KVCache 为中心的集群</h2>',
    '<p>既然 Prefill（算力受限、追求 TTFT、偏好较高 TP）与 Decode（带宽与容量受限、追求平滑 ITL、偏好大并发批与低并行延迟）在屋顶线上分居两侧，把它们死绑在同一批 GPU 上必然互相掣肘。<strong>PD 分离（Prefill-Decode Disaggregation）</strong>将集群拆为独立的 Prefill 实例池（P 池）与 Decode 实例池（D 池）：P 池算完 Prompt 后，经高速 RDMA/NVLink 把生成的 KV Cache 异步直传给 D 池接力解码。</p>',

    '<figure class="diagram-figure">',
    '  <div class="diagram-scroll">',
    '    <svg class="tech-diagram" viewBox="0 0 760 444" role="img" aria-label="PD 分离 NIXL KV 传输与 Wide-EP MoE 双批重叠架构图">',
    '      <defs>',
    '        <marker id="a4-arrow-solid" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-ink)" />',
    '        </marker>',
    '        <marker id="a4-arrow-dashed" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-line)" />',
    '        </marker>',
    '      </defs>',
    '      <rect x="0" y="0" width="760" height="444" rx="6" fill="var(--diag-bg)" />',

    '      <!-- Top Band: PD Disaggregation -->',
    '      <rect x="18" y="16" width="724" height="176" rx="8" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.5" />',
    '      <text x="34" y="39" fill="var(--diag-ink)" font-size="15" font-weight="700">PD 分离与分层 KV 池（DistServe / Mooncake / NVIDIA Dynamo + NIXL）</text>',

    '      <!-- Smart Router -->',
    '      <rect x="34" y="48" width="692" height="36" rx="5" fill="var(--diag-bg)" stroke="var(--diag-slate-stroke)" stroke-width="1.2" />',
    '      <text x="380" y="71" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="600">KV-Aware Smart Router（缓存亲和路由 + Planner 动态调节 P:D 配比）</text>',

    '      <!-- Router dashed control arrows -->',
    '      <line x1="137" y1="84" x2="137" y2="100" stroke="var(--diag-line)" stroke-width="1.8" stroke-dasharray="5,3" marker-end="url(#a4-arrow-dashed)" />',
    '      <line x1="623" y1="84" x2="623" y2="100" stroke="var(--diag-line)" stroke-width="1.8" stroke-dasharray="5,3" marker-end="url(#a4-arrow-dashed)" />',

    '      <!-- Prefill Pool -->',
    '      <rect x="34" y="104" width="206" height="76" rx="6" fill="var(--diag-bg)" stroke="var(--diag-blue-stroke)" stroke-width="1.3" />',
    '      <text x="137" y="127" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="700">Prefill 实例池</text>',
    '      <text x="137" y="149" text-anchor="middle" fill="var(--diag-ink)" font-size="14">优化 TTFT · 算力受限</text>',
    '      <text x="137" y="170" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="14">高算术强度 · EP32</text>',

    '      <line x1="240" y1="142" x2="272" y2="142" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#a4-arrow-solid)" />',

    '      <!-- NIXL / Mooncake -->',
    '      <rect x="276" y="104" width="208" height="76" rx="6" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.3" />',
    '      <text x="380" y="127" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="700">NIXL / Mooncake 传输</text>',
    '      <text x="380" y="149" text-anchor="middle" fill="var(--diag-ink)" font-size="14">零拷贝 RDMA/NVLink</text>',
    '      <text x="380" y="170" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="14">T_kv = L_p·KV / BW</text>',

    '      <line x1="484" y1="142" x2="516" y2="142" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#a4-arrow-solid)" />',

    '      <!-- Decode Pool -->',
    '      <rect x="520" y="104" width="206" height="76" rx="6" fill="var(--diag-bg)" stroke="var(--diag-green-stroke)" stroke-width="1.3" />',
    '      <text x="623" y="127" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="700">Decode 实例池</text>',
    '      <text x="623" y="149" text-anchor="middle" fill="var(--diag-ink)" font-size="14">平滑 ITL · 带宽受限</text>',
    '      <text x="623" y="170" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="14">大批 + NVFP4 / EP320</text>',

    '      <!-- Corridor -->',
    '      <line x1="137" y1="194" x2="137" y2="222" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#a4-arrow-solid)" />',
    '      <text x="151" y="214" fill="var(--diag-ink)" font-size="14" font-weight="550">Decode 池：DP-Attention + Wide-EP</text>',
    '      <line x1="623" y1="224" x2="623" y2="196" stroke="var(--diag-line)" stroke-width="1.8" stroke-dasharray="6,4" marker-end="url(#a4-arrow-dashed)" />',
    '      <text x="609" y="214" text-anchor="end" fill="var(--diag-ink-muted)" font-size="14" font-weight="550">EPLB 热点复制冗余槽</text>',

    '      <!-- Bottom Band: Wide-EP & DBO -->',
    '      <rect x="18" y="226" width="724" height="172" rx="8" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.5" />',
    '      <text x="34" y="250" fill="var(--diag-ink)" font-size="15" font-weight="700">Wide-EP MoE 服务步内流水：DP-Attention 省显存 + DBO 双批隐藏通信</text>',

    '      <rect x="34" y="266" width="206" height="66" rx="6" fill="var(--diag-bg)" stroke="var(--diag-blue-stroke)" stroke-width="1.3" />',
    '      <text x="137" y="292" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="650">DP-Attention (MLA)</text>',
    '      <text x="137" y="316" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="14">无 TP 复制 · 省 8× KV</text>',

    '      <line x1="240" y1="299" x2="272" y2="299" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#a4-arrow-solid)" />',

    '      <rect x="276" y="266" width="208" height="66" rx="6" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.3" />',
    '      <text x="380" y="292" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="650">DeepEP All-to-All</text>',
    '      <text x="380" y="316" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="14">NVSHMEM 低延迟 FP8</text>',

    '      <line x1="484" y1="299" x2="516" y2="299" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#a4-arrow-solid)" />',

    '      <rect x="520" y="266" width="206" height="66" rx="6" fill="var(--diag-bg)" stroke="var(--diag-green-stroke)" stroke-width="1.3" />',
    '      <text x="623" y="292" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="650">EP320 + EPLB 冗余槽</text>',
    '      <text x="623" y="316" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="14">每卡 ~1 专家 · 高本地批</text>',

    '      <!-- DBO Overlap Bar -->',
    '      <rect x="34" y="344" width="692" height="42" rx="6" fill="var(--diag-bg)" stroke="var(--diag-slate-stroke)" stroke-width="1.2" />',
    '      <rect x="46" y="351" width="318" height="28" rx="4" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.1" />',
    '      <text x="205" y="370" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="600">Micro-Batch A: All-to-All 通信</text>',
    '      <text x="380" y="370" text-anchor="middle" fill="var(--diag-ink)" font-size="15" font-weight="700">∥</text>',
    '      <rect x="396" y="351" width="318" height="28" rx="4" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.1" />',
    '      <text x="555" y="370" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="600">Micro-Batch B: Attn / MLP 计算</text>',

    '      <!-- Legend -->',
    '      <line x1="48" y1="422" x2="88" y2="422" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#a4-arrow-solid)" />',
    '      <text x="98" y="427" fill="var(--diag-ink)" font-size="14">数据流（KV RDMA 迁移 / EP Dispatch）</text>',
    '      <line x1="414" y1="422" x2="454" y2="422" stroke="var(--diag-line)" stroke-width="1.8" stroke-dasharray="6,4" marker-end="url(#a4-arrow-dashed)" />',
    '      <text x="464" y="427" fill="var(--diag-ink-muted)" font-size="14">控制流（Smart Router / Planner / EPLB）</text>',
    '    </svg>',
    '  </div>',
    '  <figcaption class="diagram-caption">图 A4-1：面向超大规模推理的 PD 分离数据面（上）与 Decode 池内部 DP-Attention + DeepEP + DBO 双批重叠流水（下）。</figcaption>',
    '</figure>',

    '<p>2024–2026 年间，PD 分离迅速走完“学术原型 &rarr; 集群级 KV 池 &rarr; 标准化数据中心运行时”三级跳：</p>',
    '<ul>',
    '  <li><strong>DistServe（OSDI 2024，<code>arXiv:2401.09670</code>）</strong>：首次系统证明了分阶段独立定制并行度（P/D 各自求解最优 TP/PP）并彻底隔离干扰的价值，在严格 TTFT/TPOT SLO 下实现最高 <strong><code>7.4&times;</code></strong> 请求吞吐或 <strong><code>12.6&times;</code></strong> 更紧的延迟达标边界。</li>',
    '  <li><strong>Mooncake（USENIX FAST 2025 Best Paper，月之暗面 Kimi，<code>arXiv:2407.00079</code>）</strong>：提出<strong>以 KVCache 为中心（KVCache-Centric）</strong>的分离架构——把全集群闲置的 CPU DRAM、SSD 池化为统一的分布式 KV 存储池，经高速 RDMA Transfer Engine 跨节点共享前缀，并引入基于预测的<strong>过载早拒（Early Rejection）</strong>调度器避免无效 Prefill 算力浪费，在仿真中录得 <strong><code>+525%</code></strong> 吞吐提升，在真实 Kimi 线上流量中多承载 <strong><code>+75%</code></strong> 请求。</li>',
    '  <li><strong>NVIDIA Dynamo + NIXL（GTC 2025，<code>ai-dynamo/dynamo</code>）</strong>：面向 vLLM / SGLang / TensorRT-LLM 的统一开源数据中心级运行时，整合了 <strong>KV-Aware Smart Router</strong>、按负载实时扩缩 P:D 实例配比的 <strong>Dynamo Planner</strong>、对接 <strong>LMCache</strong> 的多级 KV 卸载，以及底层 <strong>NIXL</strong> 异步零拷贝点对点传输库（自动择优走 NVLink / GPUDirect RDMA）。</li>',
    '</ul>',

    '<div class="math-block">',
    '  <div><strong>PD 分离的物理约束检验：RDMA KV 传输开销与最优 P:D 配比</strong></div>',
    '  <div>① 单请求 KV 迁移耗时：T_kv = (L_p &middot; KV_tok) / (BW_link &middot; &eta;_net)</div>',
    '  <div>② 分离态首字延迟：TTFT_disagg = T_queue,P + T_p(L_p) + T_kv   （可按层流水边算边传进一步掩盖 T_kv）</div>',
    '  <div>③ 稳态均衡配比：N_p / N_d &approx; [T_p(L_p) / B_p_eff] / [L_o &middot; T_d(B_d) / B_d]</div>',
    '  <div class="math-note">代入真实数字检验（L_p = 8,192 tokens）：<strong>Llama-3 70B</strong> BF16 KV 体积为 <code>2.684 GB</code>——经 IB NDR（50 GB/s，&eta;=0.85 &rarr; 42.5 GB/s）迁移仅需 <strong><code>63.2 ms</code></strong>（远低于 500 ms TTFT 红线）；若退化到 100 GbE（有效 ~10 GB/s），<code>T_kv</code> 暴涨至 <strong><code>268 ms</code></strong> 瞬间侵蚀大半 TTFT！对比 <strong>DeepSeek-V3 FlashMLA FP8</strong>（40,016 B/tok &rarr; 8K 仅 <code>0.328 GB</code>），经 IB NDR 迁移只需区区 <strong><code>7.7 ms</code></strong>——可见 <a href="#b1">B1</a> 的 MLA 架构直接让跨机 PD 分离几乎“免费”。</div>',
    '</div>',

    '<div class="lab-mount" data-lab="calc-3"></div>',

    '<h2 id="a4-speculative">二、无损投机解码：拒绝采样证明、EAGLE-3、MTP 与高并发拐点</h2>',
    '<p>当并发量低（如代码补全、交互式推理 Agent，<code>B = 1–8</code>）时，Decode 离屋顶线拐点 <code>B* &approx; 295</code> 差出两个数量级——GPU 读一次全量权重，算力只用了不到 1%，另外 99% 的算力白白空转。<strong>投机解码（Speculative Decoding，Leviathan et al., ICML 2023）</strong>把这份免费算力回收起来：用极轻量的草稿模型 <code>q</code> 串行草拟 <code>&gamma;</code> 个候选 Token，再把这 <code>&gamma; + 1</code> 个位置打包成一次并行前向送给目标大模型 <code>p</code> 一次性验证！</p>',

    '<div class="math-block">',
    '  <div><strong>无损拒绝采样（Lossless Rejection Sampling）精确分布不变性证明</strong></div>',
    '  <div>对草稿提议的每个位置 Token x ~ q(x)，计算目标概率 p(x)：</div>',
    '  <div>① 接受规则：若 u ~ Uniform(0, 1) &le; min(1, p(x) / q(x))，则接受 x；</div>',
    '  <div>② 首次拒绝修正：若在某位置拒绝，立刻丢弃后续草稿，并从残差分布 p&prime;(x) = norm((p(x) &minus; q(x))₊) 重采样 1 个修正 Token。</div>',
    '  <div>③ 精确恒等式证明：记拒绝总概率 &beta; = 1 &minus; &Sigma;_y min(p(y), q(y)) = &Sigma;_y max(0, p(y) &minus; q(y))，则输出任意 x 的精确概率为：</div>',
    '  <div>   P(out = x) = q(x) &middot; min(1, p(x)/q(x)) + &beta; &middot; [max(0, p(x) &minus; q(x)) / &beta;] = min(p(x), q(x)) + max(0, p(x) &minus; q(x)) = <strong>p(x)</strong>  (100% 严格无损！)</div>',
    '  <div>④ 每步期望产出 Token 数（设平均单 Token 接受率为 &alpha;）：E[L] = (1 &minus; &alpha;^(&gamma;+1)) / (1 &minus; &alpha;)</div>',
    '  <div class="math-note">算例检验：当 &gamma; = 4、&alpha; = 0.75 时，E[L] = (1 &minus; 0.75⁵) / (1 &minus; 0.75) = <strong>3.05 tokens/步</strong>——单次验证几乎只花 1 步带宽时间却吐出 3 个严格符合大模型分布的 Token！</div>',
    '</div>',

    '<p>2024–2026 年，工程界淘汰了维护成本极高的“独立小模型草稿”，进化出两类零额外模型部署的内置高速草稿架构：</p>',
    '<ul>',
    '  <li><strong>EAGLE-2 &rarr; EAGLE-3（<code>arXiv:2503.01840</code>，2025）</strong>：EAGLE-2 引入基于置信度的动态草稿树与树注意力掩码（Tree Attention）并行验证多分支；<strong>EAGLE-3</strong> 彻底抛弃早期“仅回归顶层特征”的限制，改用训练时模拟多步测试（Training-Time Test）的<strong>直接 Token 预测</strong>，并融合目标模型低/中/高三层隐藏态 <code>g = FC(concat(l, m, h))</code>，把平均接受率推升至 <code>&alpha; &approx; 0.6–0.8</code>，低并发实测获得 <strong><code>2–3&times;</code></strong> 真实吐字加速。</li>',
    '  <li><strong>DeepSeek-V3 因果 MTP &rarr; DeepSeek-V4 DSpark</strong>：DeepSeek-V3（<code>arXiv:2412.19437</code>）在预训练阶段直接随权重附带因果 <strong>Multi-Token Prediction（MTP）</strong> 预测头（671B 主模型外仅增 <code>14B</code> MTP 参数），线上第二 Token 接受率高达 <strong><code>85–90%</code></strong>，开箱即获约 <strong><code>1.8&times;</code></strong> 单用户 TPS 提速；至 2026 年 DeepSeek-V4 进一步演进为多步高效草稿器 <strong>DSpark</strong>。</li>',
    '</ul>',

    '<div class="callout callout-warn">',
    '  <p class="callout-title">高并发盈亏拐点（Break-Even Degradation）：何时必须关闭投机解码？</p>',
    '  <p>投机解码的“免费午餐”前提是目标模型处于<strong>带宽受限区</strong>。验证阶段每次前向需输入 <code>B &middot; (&gamma; + 1)</code> 个 Token——一旦 <code>B &middot; (&gamma; + 1)</code> 逼近或跨过 GPU 屋顶线饱和批 <code>B*</code>（例如 H100 上 <code>B = 64, &gamma; = 4 &rarr; 320 &gt; 295</code>），目标模型瞬间切换为<strong>算力受限</strong>！此时验证延迟随 <code>&gamma; + 1</code> 线性膨胀，任何一个被拒绝的草稿 Token 都在实打实浪费 Tensor Core 算力——当 <code>B</code> 过高或接受率 <code>&alpha; &lt; 0.55</code> 时，投机解码会导致系统吞吐<strong>负增长</strong>。生产引擎必须按实时批大小动态自适应开关（或缩减 <code>&gamma;</code>）。</p>',
    '</div>',

    '<h2 id="a4-quantization">三、低精度推理量化：INT8/INT4、FP8 细粒度缩放到 Blackwell NVFP4</h2>',
    '<p>从屋顶线看，量化是唯一同时打穿<strong>显存容量墙</strong>、<strong>HBM 带宽墙</strong>与<strong>算力墙</strong>的三重杠杆（BF16 &rarr; FP8 &rarr; FP4 将权重搬移砍至 1/2 乃至 1/4，并把 Blackwell 算力推高至 <code>9–15 PFLOPS</code>）。现代 LLM 量化经历了三代关键跃迁：</p>',
    '<ol>',
    '  <li><strong>第一代 INT8 / INT4 校准量化</strong>：<strong>SmoothQuant</strong>（W8A8 INT8）发现激活通道存在百倍级离群值，通过逐通道等价缩放 <code>Y = (X diag(s)⁻¹) &middot; (diag(s) W)</code> 将量化难度平滑迁移到权重；<strong>GPTQ</strong>（W4A16）基于近似二阶 Hessian 逆矩阵逐列补偿量化误差；<strong>AWQ</strong>（W4A16）发现仅约 <strong><code>1%</code></strong> 的显著权重通道（Salient Channels）主导精度损失，按激活幅值缩放保护关键通道即可免二阶求逆。</li>',
    '  <li><strong>第二代 Hopper FP8 W8A8</strong>：在 <code>E4M3</code>（高精度，动态范围 &plusmn;448）与 <code>E5M2</code>（宽指数范围）之间，现代推理主力全部采用 <code>E4M3</code>。为根除粗粒度 Per-Tensor 缩放带来的离群截断，DeepSeek-V3 与 DeepGEMM 确立了 <strong><code>1&times;128</code> 激活分片 + <code>128&times;128</code> 权重分块</strong>在线细粒度缩放标准，将 FP8 推理精度拉齐 BF16。</li>',
    '  <li><strong>第三代 Blackwell 4-bit 微缩放（OCP MXFP4 vs NVIDIA NVFP4）</strong>：把每个权重压到仅 4 比特（<code>E2M1</code>，含符号 1 位、指数 2 位、尾数 1 位，仅 16 个离散值），成败完全取决于<strong>块大小（Block Size）与缩放因子格式</strong>：</li>',
    '</ol>',

    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr><th scope="col">量化格式</th><th scope="col">元素编码</th><th scope="col" class="num">微块大小</th><th scope="col">缩放因子层级与精度</th><th scope="col" class="num">有效字节 / 参数</th><th scope="col">工程精度与硬件特性</th></tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>FP8 (DeepSeek 块缩放)</strong></td><td><code>E4M3</code></td><td class="num">1&times;128 / 128&times;128</td><td>单级 FP32 块缩放</td><td class="num">~1.00 B</td><td>Hopper/Blackwell 通用标配，几乎零精度掉点</td></tr>',
    '      <tr><td><strong>OCP MXFP4</strong></td><td><code>E2M1</code></td><td class="num">32 元素</td><td>单级 <strong><code>E8M0</code></strong>（仅 2 的整数次幂）</td><td class="num">0.53125 B<br><small>(4.25 bit)</small></td><td>开放标准；2 的幂缩放步进粗糙，离群值区间动态范围浪费较大</td></tr>',
    '      <tr><td><strong>NVIDIA NVFP4</strong><br><small>Blackwell 官方推荐</small></td><td><code>E2M1</code></td><td class="num"><strong>16 元素</strong></td><td><strong>两级缩放</strong>：每块 <strong>FP8 (E4M3)</strong> 小数缩放 + 每张量 <strong>FP32</strong> 全局缩放</td><td class="num"><strong>0.5625 B</strong><br><small>(4.50 bit)</small></td><td>块尺寸减半 + 带尾数缩放，显著压低量化误差，解锁 B200/GB300 <strong>9–15 PFLOPS</strong> 稠密 FP4</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',

    '<h2 id="a4-wide-ep">四、MoE 推理与 Wide-EP：从专家并集公式到 DP-Attention、DeepEP 与 DBO</h2>',
    '<p>现在回过头彻底解答开篇的 DeepSeek-V3 MoE 生产难题。MoE 模型的显存容量由<strong>总参数量</strong>决定（DeepSeek-V3 主模型 <code>671B</code> + <code>14B</code> MTP 模块 = Hugging Face safetensors <code>685B</code> 参数，含少量保留 BF16 层与 FP8 缩放因子合计约 <code>688.6 GB</code>；仅 <code>671B</code> 主体 FP8 约 <code>674 GB</code>），而单请求 Decode 的访存量表面上看只等于<strong>活跃参数量</strong>（约 <code>37B</code>，精确 <code>37.5B = 17.1B</code> 稠密与共享层 + <code>20.4B</code> 来自 8/256 个路由专家）。可一旦进入高并发批处理，每个 Token 都会独立路由到 <code>k = 8</code> 个专家——一个批大小为 <code>B</code> 的前向步骤，究竟要从 HBM 读入多少个不重复的路由专家？概率论给出了冷酷的<strong>批内唯一专家并集公式</strong>：</p>',

    '<div class="math-block">',
    '  <div><strong>MoE 批内唯一激活专家数期望（均匀路由，总路由专家 E_routed，每 Token 选 k 个）</strong></div>',
    '  <div>E_active(B) = E_routed &middot; [1 &minus; (1 &minus; k / E_routed)^B]</div>',
    '  <div>代入 DeepSeek-V3（E_routed = 256, k = 8 &rarr; k / E_routed = 1/32）：</div>',
    '  <div>&bull; B = 1：  E_active = <strong>8.0</strong>   （仅读 3.1% 专家权重，单请求极快）</div>',
    '  <div>&bull; B = 16： E_active = <strong>102.0</strong> （已读 39.8% 专家权重）</div>',
    '  <div>&bull; B = 32： E_active = <strong>163.3</strong> （已读 63.8% 专家权重）</div>',
    '  <div>&bull; B = 64： E_active = <strong>222.4</strong> （高达 <strong>86.9%</strong> 专家权重被拖出 HBM！）</div>',
    '  <div>&bull; B = 128：E_active = <strong>251.6</strong> （<strong>98.3%</strong>，每卡几乎重读全量 671B 权重！）</div>',
    '  <div class="math-note">物理推导结论：若仅用 8 卡部署（每卡存 32 个专家），在 B=64 时几乎每个专家每步只分到 2 个 Token（B_local = 64 &times; 8 / 256 = 2），却要被完整读出 HBM——算术强度惨不忍睹！唯有把专家分散到<strong>极大规模的专家并行（Wide-EP）</strong>，让每卡只负责 ~1 个专家同时聚合几十台机器的全局大批次，才能把每个专家的本地批大小 <code>B_local</code> 推上算力区！</div>',
    '</div>',

    '<p>正是从上述数学约束出发，DeepSeek（2025 开源周 &rarr; 2026 DeepInfer）与 SGLang/vLLM 共同定型了现代超大规模 MoE 推理的“四件套”：</p>',
    '<ul>',
    '  <li><strong>DP-Attention + Wide-EP 解耦并行</strong>：Attention 层彻底放弃 TP，改用 <strong>Data Parallel（DP-Attention）</strong>，每个副本各自处理不同请求并持有独立 KV Cache——直接根除 TP8 复制 MLA 单潜变量造成的 <strong><code>8&times;</code> KV 显存浪费</strong>！紧接着通过跨卡 All-to-All 把全部 DP Rank 的 Token 路由汇总到 <strong>Wide-EP</strong>（典型配置：Prefill 池 <code>EP32</code>，Decode 池高达 <code>EP320</code>，跨 40 个 8 卡节点），每张卡只需存放并读取约 1 个专家权重，吞吐与显存效率双双跃升。</li>',
    '  <li><strong>DeepEP（非对称 NVLink/RDMA 通信内核）</strong>：针对 Prefill 与 Decode 截然不同的延迟特征，提供两套专用 All-to-All Dispatch/Combine 核：Prefill 使用高吞吐 Normal 模式兼顾 NVLink 与 RDMA；Decode 使用超低延迟 <strong>NVSHMEM / 纯 RDMA 直通内核</strong>（原生 FP8 Dispatch 砍半跨机字节 + BF16 Combine 保精度），微秒级完成 320 卡令牌分发。</li>',
    '  <li><strong>EPLB（Expert Parallelism Load Balancer）</strong>：线上真实流量下专家命中服从齐夫（Zipf）倾斜分布，少数热门专家会成为拖慢全部 320 张卡的 Straggler。EPLB 持续统计专家访问热度，动态将热点专家复制到额外的<strong>冗余专家槽位</strong>（例如 256 个逻辑专家 + 64 个热复制冗余槽 = 320 物理槽），均匀摊平每卡计算负载。</li>',
    '  <li><strong>Dual-Batch Overlap（DBO / 双批重叠）</strong>：在 Wide-EP Decode 步内把当前批次劈成 <code>Micro-Batch A</code> 与 <code>Micro-Batch B</code>——当 <code>A</code> 在网卡上执行跨机 All-to-All Dispatch/Combine 时，GPU 计算单元无缝切换去跑 <code>B</code> 的 Attention 与共享/路由 MLP，把原本卡在关键路径上的跨机 RDMA 延迟彻底隐藏在计算背后！</li>',
    '</ul>',

    '<details class="optional-deep">',
    '  <summary>[可选深入] 为什么 Wide-EP Decode 要用纯 RDMA/NVSHMEM 核取代标准 NCCL All-to-All？</summary>',
    '  <div class="optional-deep-body">',
    '    <p>标准 NCCL 集合通信内核为大消息吞吐设计，执行时往往需要霸占 GPU 相当比例的 SM 流多处理器（例如 16–32 个 SM）来驱动通信代理与协议状态机，且启动同步存在数十微秒级固定抖动。在 Wide-EP Decode 阶段，每个 Token 仅几 KB 的 FP8 载荷需要跨越数十个节点在亚毫秒内往返，NCCL 占用的 SM 会直接和 <strong>Dual-Batch Overlap</strong> 中并发执行的 Attention/MLP 争抢计算与寄存器资源。</p>',
    '    <p><strong>DeepEP 低延迟模式</strong>直接由 GPU 线程通过 NVSHMEM / InfiniBand GPUDirect Async（IBGDA）绕过 CPU 代理向网卡门铃寄存器写入 RDMA 描述符，实现几乎零 SM 占用的真异步背景收发，并通过无锁 Hook 机制让算子在数据到达瞬间自动接续执行——这正是“谁必须等它（Who Waits）”一问在万卡推理上的极致演绎。</p>',
    '  </div>',
    '</details>',

    '<h2 id="a4-spec-code">五、核心机制骨架：无损投机解码验证与 Wide-EP 双批重叠</h2>',
    '<p>先看 26 行精确无损拒绝采样验证骨架——注意 <code>p_res</code> 残差分布如何严格保证无论草稿模型多差，最终输出分布与目标大模型 <code>p</code> 比特级等价：</p>',

    '<pre class="code-block"><code data-lang="python"># 无损投机解码验证骨架（严格保持目标分布 p(x) 不变）\n' +
    'def speculative_verify_step(prefix, draft_model, target_model, gamma=4):\n' +
    '    draft_toks, q_probs = [], []\n' +
    '    cur = list(prefix)\n' +
    '    for _ in range(gamma):\n' +
    '        q = draft_model.next_probs(cur)         # 轻量草稿 (EAGLE-3 / MTP)\n' +
    '        tok = sample(q)\n' +
    '        draft_toks.append(tok)\n' +
    '        q_probs.append(q)\n' +
    '        cur.append(tok)\n' +
    '\n' +
    '    # 单次并行前向验证全部 gamma + 1 个位置（回收低并发闲置算力）\n' +
    '    p_all = target_model.forward_probs(cur)     # 形状: [gamma + 1, vocab]\n' +
    '    accepted = []\n' +
    '    for i in range(gamma):\n' +
    '        x = draft_toks[i]\n' +
    '        if uniform(0.0, 1.0) &lt;= min(1.0, p_all[i][x] / max(q_probs[i][x], 1e-12)):\n' +
    '            accepted.append(x)\n' +
    '        else:\n' +
    '            # 首次拒绝：从 norm(max(0, p - q)) 采样 1 个修正 Token 并立即停止\n' +
    '            residual = clip_min(p_all[i] - q_probs[i], 0.0)\n' +
    '            accepted.append(sample(residual / sum(residual)))\n' +
    '            return accepted\n' +
    '    # 全部 gamma 个草稿均被接受时，额外收获第 gamma + 1 个奖励 Token\n' +
    '    accepted.append(sample(p_all[gamma]))\n' +
    '    return accepted</code></pre>',

    '<p>再看 Wide-EP Decode 中用 18 行表达的 <strong>Dual-Batch Overlap（DBO）</strong> 异步重叠流水骨架——核心不变量是绝不让同一批次既做通信又干等：</p>',

    '<pre class="code-block"><code data-lang="python"># Wide-EP 双批重叠（DBO）单层 Decode 流水骨架\n' +
    'def wide_ep_dbo_layer(batch_a, batch_b, layer, ep_comm):\n' +
    '    # 1. Batch A 执行 DP-Attention 后立刻发起异步 FP8 Dispatch\n' +
    '    h_a = layer.dp_mla_attention(batch_a)\n' +
    '    req_disp_a = ep_comm.dispatch_async_fp8(h_a)        # 非阻塞 IBGDA / NVSHMEM\n' +
    '\n' +
    '    # 2. 用 Batch B 的 DP-Attention 计算完全掩盖 Batch A 的跨机 Dispatch 延迟\n' +
    '    h_b = layer.dp_mla_attention(batch_b)\n' +
    '    recv_a = req_disp_a.wait()                          # 此时 A 已到达本地专家\n' +
    '    req_disp_b = ep_comm.dispatch_async_fp8(h_b)\n' +
    '\n' +
    '    # 3. A 算完本地分组 MoE GEMM 后发起异步 Combine，同时 B 接续进入计算\n' +
    '    out_a = layer.local_moe_grouped_gemm(recv_a)\n' +
    '    req_comb_a = ep_comm.combine_async_bf16(out_a)\n' +
    '    out_b = layer.local_moe_grouped_gemm(req_disp_b.wait())\n' +
    '    req_comb_b = ep_comm.combine_async_bf16(out_b)\n' +
    '\n' +
    '    return req_comb_a.wait(), req_comb_b.wait()</code></pre>',

    '<h2 id="a4-tradeoffs">六、演进脉络与前沿架构选型矩阵</h2>',
    '<p>没有放之四海而皆准的银弹架构——每一项前沿推理优化都建立在特定硬件与负载前提之上。上线架构评审时可按以下决策矩阵逐项对号入座：</p>',

    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr><th scope="col">前沿机制</th><th scope="col">击破的物理瓶颈</th><th scope="col">核心收益量级</th><th scope="col">硬件 / 网络前提</th><th scope="col">失效或退化边界</th></tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>单池 Chunked Prefill</strong></td><td>混部 ITL 抢占尖峰</td><td>中小集群零运维实现平滑 ITL</td><td>单机 1–8 卡任意互联</td><td>高并发长 Prompt 下仍争抢同池带宽与并行度</td></tr>',
    '      <tr><td><strong>PD 分离 (Dynamo/Mooncake)</strong></td><td>P/D 算力—带宽冲突与跨机 KV 复算</td><td>Goodput 最高 <code>+75%</code> 到 <code>7.4&times;</code>；SLO 严苛度 <code>12.6&times;</code></td><td><code>&ge; 400G IB/RoCEv2</code> 或 NVLink 5（确保低 <code>T_kv</code>）</td><td>低速以太网（100GbE）传输长 GQA KV 反拖垮 TTFT</td></tr>',
    '      <tr><td><strong>投机解码 (EAGLE-3 / MTP)</strong></td><td>低并发 Decode 算力闲置（<code>B &ll; B*</code>）</td><td>低并发单用户 TPS 提速 <strong><code>1.8–3.0&times;</code></strong>（100% 无损）</td><td>无需额外高速网络，仅需少量草稿权重/头</td><td>高并发 <code>B&middot;(&gamma;+1) &gtrsim; B*</code> 或 <code>&alpha; &lt; 0.55</code> 时净吞吐转负</td></tr>',
    '      <tr><td><strong>FP8 / Blackwell NVFP4</strong></td><td>权重容量墙 + HBM 带宽墙 + 算力墙</td><td>权重体积压至 <code>1/2–1/4</code>；GB300 算力达 <code>15 PFLOPS</code></td><td>Hopper (FP8) / Blackwell (NVFP4 原生微缩放)</td><td>极敏感数学/代码任务需对敏感层（Norm/Gate/Head）保 BF16</td></tr>',
    '      <tr><td><strong>DP-Attention + Wide-EP</strong></td><td>MoE TP KV 冗余 + 批专家并集带宽墙</td><td>消除 <code>8&times;</code> MLA KV 复制；每卡局部批拉高数倍</td><td>多节点 IB XDR/NDR 或 NVL72 超节点 + DeepEP/EPLB</td><td>低流量中小规模集群（不足以摊薄跨机 All-to-All 固定延迟）</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',

    '<h2 id="a4-pitfalls">七、谬误与陷阱（Fallacies &amp; Pitfalls）</h2>',
    '<div class="pitfall-box">',
    '  <p class="callout-title">前沿推理架构落地四大高频陷阱</p>',
    '  <ul>',
    '    <li><strong>谬误 1：“PD 分离是绝对先进架构，任何集群、任何网络切过去一定更快。”</strong> 证伪：若集群只有 100 GbE 普通网卡（有效 ~10 GB/s）且部署 GQA 模型（8K prompt 的 KV 达 <code>2.68 GB</code>），单次迁移 <code>T_kv &approx; 268 ms</code> 就会把收益吃干抹净；此外，如果业务 P/D 负载昼夜剧烈波动却不做 <strong>Planner 动态扩缩配比</strong>，静态 P:D 池反会造成一侧排队、另一侧空转。</li>',
    '    <li><strong>谬误 2：“投机解码数学上 100% 无损，所以在线服务应该对所有并发流量常开。”</strong> 证伪：输出分布无损不代表<strong>算力成本为零</strong>！当并发批 <code>B</code> 拉升导致 <code>B&middot;(&gamma;+1)</code> 越过屋顶线拐点 <code>B*</code> 后，被拒绝的草稿 Token 消耗的是稀缺 Tensor Core 算力，系统总吞吐会显著低于关闭投机解码的基线。</li>',
    '    <li><strong>谬误 3：“OCP MXFP4 和 NVIDIA NVFP4 都是 4-bit 浮点格式，权重直接互换精度差不多。”</strong> 证伪：MXFP4 使用 <code>32</code> 元素微块与 <code>E8M0</code>（仅 2 的整数次幂）单级缩放，离群值会导致同块内其余 31 个小值严重精度塌陷；NVFP4 改用 <code>16</code> 元素微块加 <strong>FP8 (E4M3) 块缩放 + FP32 全局张量缩放</strong>两级机制（仅多花 <code>0.25 bit/参数</code>），在长链推理与代码基准上的精度稳定性远胜一筹。</li>',
    '    <li><strong>谬误 4：“DeepSeek-V3 只有 37B 激活参数，所以高并发 Decode 带宽压力永远只是 70B 稠密模型的一半。”</strong> 证伪：按批内唯一专家并集公式，<code>B = 64</code> 时批内会命中 <code>222.4 / 256</code>（<code>86.9%</code>）个路由专家！如果不靠 <strong>Wide-EP</strong> 将专家摊到几十张卡上，单节点每步实际读取的 HBM 权重逼近 <code>600 GB</code>，带宽压力反而是 70B 模型的数倍。</li>',
    '  </ul>',
    '</div>',

    '<h2 id="a4-wrapup">八、本章速查、小结、思考题与参考文献</h2>',
    '<h3 id="a4-cheatsheet">1. 前沿推理架构速查表</h3>',
    '<div class="cheatsheet-box">',
    '  <div class="data-table-wrap">',
    '    <table class="cheatsheet-table">',
    '      <thead>',
    '        <tr><th scope="col">核心模块</th><th scope="col">标志性公式 / 参数</th><th scope="col">代表系统与基准数</th></tr>',
    '      </thead>',
    '      <tbody>',
    '        <tr><td><strong>PD 分离传输</strong></td><td><code>T_kv = L_p &middot; KV_tok / (BW &middot; &eta;)</code></td><td>DistServe (<code>7.4&times;</code>)、Mooncake (FAST&rsquo;25, <code>+75%</code> Kimi)、Dynamo + NIXL</td></tr>',
    '        <tr><td><strong>投机解码期望</strong></td><td><code>E[L] = (1 &minus; &alpha;^(&gamma;+1)) / (1 &minus; &alpha;)</code></td><td>EAGLE-3 (<code>2–3&times;</code>)、DeepSeek MTP (<code>14B</code> 头, <code>85–90%</code> 接受, <code>~1.8&times;</code>)</td></tr>',
    '        <tr><td><strong>Blackwell FP4</strong></td><td>NVFP4: <code>E2M1</code>, 块 <code>16</code>, <code>FP8+FP32</code> (<code>0.5625 B</code>)</td><td>对比 OCP MXFP4 (块 <code>32</code>, <code>E8M0</code>, <code>0.53125 B</code>)</td></tr>',
    '        <tr><td><strong>MoE 专家并集</strong></td><td><code>E_routed &middot; (1 &minus; (1 &minus; k/E)^B)</code></td><td>DeepSeek-V3 <code>B=64 &rarr; 86.9%</code> 专家激活；催生 <code>DP-Attn + EP320 + DeepEP + EPLB + DBO</code></td></tr>',
    '      </tbody>',
    '    </table>',
    '  </div>',
    '</div>',

    '<div class="chapter-summary">',
    '  <h3 id="a4-summary">2. 本章小结</h3>',
    '  <ul>',
    '    <li>至此，Track A（AI Infra）完成了从单芯片屋顶线（<a href="#a1">A1</a>）&rarr; 片上算子流水（<a href="#a2">A2</a>）&rarr; 单机显存调度（<a href="#a3">A3</a>）&rarr; 集群级 PD 分离与 Wide-EP（<a href="#a4">A4</a>）的完整闭环。</li>',
    '    <li>PD 分离化解了算力受限与带宽受限的阶段冲突，投机解码回收了低并发闲置算力，NVFP4 击穿了权重与算力天花板，而 DP-Attention + Wide-EP + DBO 则是从 MoE 专家并集公式直接推导出的必然系统形态。</li>',
    '    <li>下一站进入 <strong>Track B（模型训练）</strong>：我们将从 <a href="#b1">B1 现代大模型架构演进</a> 揭开 MLA 权重吸收、原生稀疏注意力与 Gated DeltaNet 的数学全貌，亲眼见证下层 Infra 约束如何反向重塑神经网络本身。</li>',
    '  </ul>',
    '</div>',

    '<h3 id="a4-questions">3. 思考题</h3>',
    '<div class="thought-questions">',
    '  <ol>',
    '    <li><span class="badge-diff">★☆☆</span> 某线上业务运行 DeepSeek-V3 风格 MoE（<code>E_routed = 256, k = 8</code>），某天为追求更高吞吐把单副本批大小从 <code>B = 8</code> 调到 <code>B = 64</code>。请用批内唯一专家并集公式分别算出激活专家占比，并解释为什么单步 Decode 延迟跳涨得远超预期。',
    '      <details><summary>展开参考思路</summary><p>代入 <code>E_active(B) = 256 &times; (1 &minus; (1 &minus; 8/256)^B)</code>：在 <code>B = 8</code> 时，<code>256 &times; (1 &minus; 0.96875⁸) &approx; 57.4</code> 个专家（占 <strong><code>22.4%</code></strong>）；在 <code>B = 64</code> 时，跃升至 <strong><code>222.4</code> 个专家（占 <code>86.9%</code>）</strong>！单步 HBM 专家权重读取量暴涨近 <code>3.9&times;</code>，直接导致单步 ITL 飙升——如果不配合 Wide-EP 把专家打散到更多卡上，增大 MoE 单机批大小的边际代价远高于稠密模型。</p></details>',
    '    </li>',
    '    <li><span class="badge-diff">★★☆</span> 假设用 EAGLE-3 投机解码（<code>&gamma; = 4</code>）加速一台 H100 BF16 服务（<code>I* = 295.4</code>），每步草稿头耗时占目标单步的 <code>10%</code>（<code>&gamma; = 4</code> 共 <code>0.40 T</code>），平均接受率 <code>&alpha; = 0.70</code>。按屋顶线模型计算：在 <code>B = 1</code>（带宽受限）时理论端到端加速比是多少？当并发升至 <code>B = 80</code> 与 <code>B = 200</code>（此时 <code>B&middot;(&gamma;+1) = 1,000 &gt; 295.4</code>）时又分别会发生什么？',
    '      <details><summary>展开参考思路</summary><p>每步期望产出 Token 数 <code>E[L] = (1 &minus; 0.70⁵) / (1 &minus; 0.70) = (1 &minus; 0.16807) / 0.30 = 2.773 &approx; 2.77</code> tokens。① <strong><code>B = 1</code>（带宽受限）</strong>：基线单步 <code>T_base = 1.0 T</code>，验证 <code>5</code> 个 Token 仍处于带宽受限区（耗时约 <code>1.0 T</code>），加上 4 步草稿 <code>0.40 T</code> 后总耗时 <code>1.40 T</code>，净加速比为 <strong><code>2.773 / 1.40 = 1.98&times;</code></strong>。② <strong><code>B = 80</code>（基线仍带宽受限，验证进入算力区）</strong>：未开投机解码的基线 <code>80 &lt; 295.4</code> 仍为 <code>1.0 T</code>；开启后验证 <code>80 &times; 5 = 400 &gt; 295.4</code> 个 Token 进入算力受限区，验证耗时 <code>400 / 295.4 = 1.354 T</code>，总耗时 <code>1.354 + 0.40 = 1.754 T</code>，净加速比收窄至 <strong><code>2.773 / 1.754 = 1.58&times;</code></strong>（收益缩小但仍为正）。③ <strong>盈亏拐点与 <code>B = 200</code> 负收益</strong>：令 <code>5B / 295.4 + 0.40 = 2.773</code> 解得盈亏平衡点 <strong><code>B &approx; 140</code></strong>；升至 <code>B = 200</code> 时，基线 <code>200 &lt; 295.4</code> 仍为 <code>1.0 T</code>，而验证 <code>5 &times; 200 = 1,000</code> Token 需 <code>1,000 / 295.4 = 3.385 &approx; 3.39 T</code>，总耗时 <code>3.39 + 0.40 = 3.79 T</code>，净加速比跌至 <strong><code>2.773 / 3.785 = 0.73&times; &lt; 1.0&times;</code></strong>，转为真实负吞吐！</p></details>',
    '    </li>',
    '    <li><span class="badge-diff">★★★</span> 在一个 72 卡 GB200 NVL72 超节点机柜内部署千亿级 MoE 推理服务，与跨 9 台 8&times;H100 节点（IB NDR 400G）部署相比，PD 分离的 <code>T_kv</code> 与 Wide-EP 的 All-to-All 通信分别会发生什么质变？此时 <strong>EPLB</strong> 是否仍然必要？',
    '      <details><summary>展开参考思路</summary><p>在 GB200 NVL72 机柜内，全部 72 张 GPU 共享 <code>1,800 GB/s</code> 双向（<code>900 GB/s</code> 单向）NVLink 5 NVSwitch 一致域——相比跨机 IB NDR（单卡 <code>50 GB/s</code>），点对点 KV 迁移带宽暴涨 <strong><code>18&times;</code></strong>，跨卡 All-to-All 延迟与带宽墙被大幅推后，P/D 实例甚至可把整柜 <code>13.5 TB</code> HBM3e 视作近乎统一的高速 KV 池并随时动态滑移 P:D 边界。但 <strong>EPLB 依然高度必要</strong>：因为即使通信零开销，若线上热门专家的 Token 数达到冷门专家的 5–10 倍，计算时间仍受最慢那张热卡的分组 GEMM 拖尾支配（Amdahl / Straggler 效应），仍需靠动态冗余槽摊平计算热点。</p></details>',
    '    </li>',
    '  </ol>',
    '</div>',

    '<h3 id="a4-refs">4. 参考文献</h3>',
    '<ol class="ref-list">',
    '  <li><strong>DistServe</strong>: Yinmin Zhong et al. <em>DistServe: Disaggregating Prefill and Decoding for Goodput-optimized Large Language Model Serving</em> (USENIX OSDI 2024). <a href="https://arxiv.org/abs/2401.09670" target="_blank" rel="noopener noreferrer">arXiv:2401.09670</a></li>',
    '  <li><strong>Mooncake</strong>: Ruoyu Qin et al. <em>Mooncake: A KVCache-centric Disaggregated Architecture for LLM Serving</em> (USENIX FAST 2025 Best Paper). <a href="https://arxiv.org/abs/2407.00079" target="_blank" rel="noopener noreferrer">arXiv:2407.00079</a> · <a href="https://github.com/kvcache-ai/Mooncake" target="_blank" rel="noopener noreferrer">github.com/kvcache-ai/Mooncake</a></li>',
    '  <li><strong>NVIDIA Dynamo &amp; NIXL</strong>: NVIDIA Technical Blog (2025). <a href="https://developer.nvidia.com/blog/introducing-nvidia-dynamo-a-low-latency-distributed-inference-framework-for-scaling-reasoning-ai-models/" target="_blank" rel="noopener noreferrer">Introducing NVIDIA Dynamo</a> · <a href="https://github.com/ai-dynamo/dynamo" target="_blank" rel="noopener noreferrer">github.com/ai-dynamo/dynamo</a></li>',
    '  <li><strong>Speculative Decoding &amp; EAGLE-3</strong>: Yaniv Leviathan et al. <em>Fast Inference from Transformers via Speculative Decoding</em> (ICML 2023); Yuhui Li et al. <em>EAGLE-3</em> (2025, <a href="https://arxiv.org/abs/2503.01840" target="_blank" rel="noopener noreferrer">arXiv:2503.01840</a>).</li>',
    '  <li><strong>Quantization &amp; NVIDIA NVFP4</strong>: SmoothQuant (ICML 2023), GPTQ (ICLR 2023), AWQ (MLSys 2024); NVIDIA Technical Blog <a href="https://developer.nvidia.com/blog/introducing-nvfp4-for-efficient-and-accurate-low-precision-inference/" target="_blank" rel="noopener noreferrer">Introducing NVFP4</a> (2025).</li>',
    '  <li><strong>DeepSeek-V3 (MTP/FP8/Wide-EP) &amp; DeepInfer / DeepEP / EPLB</strong>: DeepSeek-AI (<a href="https://arxiv.org/abs/2412.19437" target="_blank" rel="noopener noreferrer">arXiv:2412.19437</a>); DeepSeek Open Source Infrastructure (<a href="https://github.com/deepseek-ai/DeepInfer" target="_blank" rel="noopener noreferrer">github.com/deepseek-ai/DeepInfer</a> · <a href="https://github.com/deepseek-ai/DeepEP" target="_blank" rel="noopener noreferrer">github.com/deepseek-ai/DeepEP</a> · <a href="https://github.com/deepseek-ai/EPLB" target="_blank" rel="noopener noreferrer">github.com/deepseek-ai/EPLB</a>).</li>',
    '  <li><strong>李博杰</strong>. 《深入理解 AI Infra：量化分析与系统设计》（第 8、9 章：推测解码、量化与分布式推理），2026. <a href="https://github.com/bojieli/ai-infra-book" target="_blank" rel="noopener noreferrer">github.com/bojieli/ai-infra-book</a></li>',
    '</ol>'
  ].join('\n');

  guide.registerChapters([
    {
      id: 'a1',
      track: 'infra',
      code: 'A1',
      title: '硬件约束与屋顶线模型',
      subtitle: 'Hardware & Roofline First Principles',
      difficulty: 2,
      readMinutes: 18,
      roles: ['AI Infra / 系统工程师', '训练 / 算法工程师'],
      prerequisites: [
        '理解矩阵乘法（GEMM）的 FLOPs 与字节访存估算',
        '了解 GPU 显存与并行计算的基本概念'
      ],
      keyTakeaways: [
        '以“搬什么、搬多少、搬几次、经过哪里、谁等它”五问定位一切系统瓶颈，所有估算严守 Dense 稠密算力与 GB/GiB 统一口径',
        '屋顶线拐点 I* = Π/β 从 H200 BF16 (206.1) 攀升至 GB300 NVL72 FP4 (1,875.0)，显存墙越发主导低并发推理',
        '实测慢于物理下界时严守“先查分析模型漏项、再剥离系统与主机开销”两步差异归因法',
        'NVLink 5 72-GPU 超节点（130 TB/s）与 800 Gb/s IB XDR / RoCEv2 共同决定了跨卡并行与分布式推理边界'
      ],
      html: a1Html
    },
    {
      id: 'a2',
      track: 'infra',
      code: 'A2',
      title: 'GPU 算子编程、编译栈与 FlashAttention 演进',
      subtitle: 'GPU Kernels, Compiler Stack & FlashAttention 1–4',
      difficulty: 3,
      readMinutes: 22,
      roles: ['AI Infra / 系统工程师', 'Kernel / 编译器工程师'],
      prerequisites: [
        '已掌握 A1 屋顶线模型与片上/片外存储层次',
        '熟悉 PyTorch 张量语义与基础 C++/Python 编程'
      ],
      keyTakeaways: [
        'FlashAttention-1/2 借 SRAM 分块与 Online Softmax 消除 O(N²) 中间矩阵 HBM 落盘（显存占用 O(N²) → O(Nd)），并将 HBM IO 压降至 Θ(N²d² / M)',
        'FlashAttention-3 以 TMA + WGMMA Warp 分工与 Ping-Pong 在 H100 跑出 ~740 TFLOPS BF16 / ~1.2 PFLOPS FP8',
        'FlashAttention-4 破解 Blackwell 非对称扩展：FMA exp2 仿真 + 条件重缩放 + 256 KB TMEM / 2-CTA + Python CuTe-DSL，在 B200 达 1,613 TFLOPS（71.7% 稠密峰值，论文口径 71%）',
        '工程选型分层落地：torch.compile/Triton 攻通用融合，TileLang 攻跨平台定制，CuTe-DSL/FlashMLA/DeepGEMM 攻极致峰值，Piecewise CUDA Graphs 消主机发射气泡'
      ],
      html: a2Html
    },
    {
      id: 'a3',
      track: 'infra',
      code: 'A3',
      title: '推理引擎核心机制与显存管理',
      subtitle: 'Inference Serving Fundamentals & KV Cache Management',
      difficulty: 2,
      readMinutes: 20,
      roles: ['AI Infra / 系统工程师', '应用 / Agent 开发者'],
      prerequisites: [
        '已掌握 A1 屋顶线与算术强度推导',
        '了解 Transformer 自回归生成与 KV Cache 基本工作流'
      ],
      keyTakeaways: [
        '线性层算术强度 I ≈ 2B/b_w 决定了 Prefill 受算力约束（主导 TTFT）、低批 Decode 深度受带宽约束（主导 TPOT/ITL）',
        'DeepSeek MLA 将 128K 上下文 KV 从反事实 MHA 的 523.99 GB 压缩 56.89× 至 9.21 GB（生产 FlashMLA FP8 仅 5.24 GB），Hybrid GDN 更将 75% 层压缩至 O(1) 常数状态',
        'PagedAttention 将碎片从 60–80% 压至 <4%，配合 Continuous Batching、Chunked Prefill 与 RadixAttention 构成现代推理引擎四大原语',
        'RadixAttention 依赖字节级稳定前缀：20 轮 Agent 保持只增不改可实现 92.1% 命中率，避免 5.83× 账单与 12.6× Prefill 算力飙升'
      ],
      html: a3Html
    },
    {
      id: 'a4',
      track: 'infra',
      code: 'A4',
      title: '前沿推理架构：PD 分离、投机解码、FP4 与 Wide-EP',
      subtitle: 'Frontier Serving: PD Disaggregation, Speculation, FP4 & Wide-EP',
      difficulty: 3,
      readMinutes: 24,
      roles: ['AI Infra / 系统工程师'],
      prerequisites: [
        '已掌握 A1 互联拓扑（NVLink / IB RDMA）与 A3 批处理调度',
        '了解 MoE 稀疏专家与低精度量化的基本动机'
      ],
      keyTakeaways: [
        'PD 分离（DistServe / Mooncake FAST 2025 / NVIDIA Dynamo + NIXL）彻底解耦 P/D 并行度与 SLO，其成败受 RDMA KV 传输时间 T_kv 与动态配比制约',
        '投机解码（EAGLE-3 / DeepSeek MTP）经拒绝采样数学保真，在低并发带来 1.8–3× 无损加速，但在高并发跨过屋顶线拐点 B* 时净吞吐会转负',
        'Blackwell NVIDIA NVFP4 以 16-元素微块 + FP8/FP32 两级缩放（0.5625 B/参数）显著优于 OCP MXFP4，解锁 9–15 PFLOPS 稠密 FP4',
        '批内专家并集公式证明 DeepSeek-V3 在 B=64 时激活 86.9% 专家，驱动生产架构收敛为 DP-Attention + Wide-EP + DeepEP + EPLB + DBO'
      ],
      html: a4Html
    }
  ]);
})(typeof window !== 'undefined' ? window : globalThis);
