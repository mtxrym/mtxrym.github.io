/* ==========================================================================
   LLM Engineering Guide — Track A (AI Infra) Chapters: A1, A2, A3
   Registers 'a1', 'a2', 'a3' on window.LLMGuide
   ========================================================================== */
(function (global) {
  'use strict';

  var guide = global.LLMGuide;
  if (!guide || typeof guide.registerChapters !== 'function') return;

  /* ------------------------------------------------------------------------
     Chapter A1: AI 硬件微架构、屋顶线模型与硅片约束
     (Silicon Microarchitecture, Roofline & Vera Rubin NVL72)
     ------------------------------------------------------------------------ */
  var a1Html = [
    '<div class="reading-guide">',
    '  <p class="reading-guide-title">阅读指引 · 本章定位与前置知识</p>',
    '  <ul>',
    '    <li><strong>适用角色</strong>：AI Infra / 系统工程师（全章精读）、架构与预训练工程师（重点掌握硅片面积权衡、扫盘率与屋顶线拐点）。</li>',
    '    <li><strong>前置知识</strong>：熟悉矩阵乘法的乘加浮点运算（FLOPs）计数方法，了解 GPU 显存层级与基础并行计算概念。</li>',
    '    <li><strong>本章主线</strong>：以“数据搬移五问”建立硬件计数器直觉，梳理从 H100 到 <strong>Vera Rubin NVL72</strong>（2026 年 10 月修订版）的六代芯片微架构演进与非对称缩放规律。接着推导屋顶线模型、扫盘率与 <code>GB/GiB</code> 换算规则，结合 Llama-3 70B 的 Decode 算术强度计算和 8B 两步差异归因案例，最后分析芯片封装、超节点与跨机互联的带宽落差。</li>',
    '    <li><strong>深入块提示</strong>：文中可折叠的深入解析模块可通过页首按钮一键展开，初读时可先沿主干建立定量直觉，二刷再细读硅片面积推导与排障细节。</li>',
    '  </ul>',
    '</div>',

    '<details class="optional-primer">',
    '  <summary><span>首次接触 GPU 硬件与 Roofline？先花 3 分钟补齐 SM / Warp / 2MNK / IEEE-754 底座（直达 F3）</span><span class="primer-badge">前置补课 · F3 桥接</span></summary>',
    '  <div class="optional-primer-body">',
    '    <p>如果你平时主要写后端、分布式或 PyTorch 上层代码，尚未系统学过 GPU 微架构与浮点位宽，建议先阅读 <a class="cross-link" href="#f3">F3 · GPU、2MNK 与浮点基础</a>，或快速复核以下四条基础概念后再进入屋顶线推导：</p>',
    '    <ul>',
    '      <li><strong>SM 与 Warp（32 线程锁步）</strong>：GPU 由上百个流多处理器（SM，如 H100 为 132 个）组成，每 <code>32</code> 条线程组成一个 <strong>Warp</strong> 同步发射指令；片上 SRAM 延迟低但容量仅百 KB 级，片外 HBM 容量大但访存开销高 1–2 个数量级。</li>',
    '      <li><strong>矩阵乘法 <code>2MNK</code> 运算账本</strong>：计算 <code>[M, K] &times; [K, N]</code> 需做 <code>M &middot; N &middot; K</code> 次乘加（FMA），即 <strong><code>2MNK</code> FLOPs</strong>，需读写 <code>(MK + KN + MN) &middot; b</code> 字节。两者的比值 <code>I = FLOPs / Bytes</code> 决定了算子受限于算力还是显存带宽。</li>',
    '      <li><strong>IEEE-754 与 ML 浮点速记</strong>：<code>FP32</code>（<code>4 B</code>，1-8-23）、<code>FP16</code>（<code>2 B</code>，1-5-10，超过 <code>65,504</code> 即溢出）、<code>BF16</code>（<code>2 B</code>，1-8-7，动态范围与 FP32 一致，无需 GradScaler）、<code>FP8 E4M3</code>（<code>1 B</code>，最大 448）、<code>NVFP4</code>（<code>0.5625 B</code> 含微缩放）；70B 参数在 BF16 占 <code>141 GB</code>，FP8 占 <code>70.6 GB</code>。</li>',
    '      <li><strong>十进制 GB vs 二进制 GiB</strong>：<code>1 GiB = 1.0737 GB</code>（相差 <code>7.37%</code>），本章所有显存计算均严格区分两种口径，避免误算导致 OOM。</li>',
    '    </ul>',
    '  </div>',
    '</details>',

    '<div class="problem-opener">',
    '  <p class="problem-opener-label">OPENING ENGINEERING PUZZLE · 开篇三个硬件与运行时谜题</p>',
    '  <p>在写自定义算子或调整推理引擎并发参数之前，先看三个在生产集群中经常遇到的反直觉现象：</p>',
    '  <p><strong>谜题一（可用显存缩水与 21 ms 延迟下界）：</strong>把 <strong>Llama-3 70B</strong>（精确参数量 <code>70,553,706,496</code>）的 BF16 权重（十进制 <code>141.11 GB</code>，二进制 <code>131.42 GiB</code>）装进两张 80 GB H100 SXM（总计 <code>160.00 GB</code> / <code>149.01 GiB</code>），静态加载后账面上还剩 <code>18.89 GB</code>（<code>17.59 GiB</code>），为何接入几条请求后很快触发 OOM？而即便改用单卡 FP8 权重（<code>70.55 GB</code>），在单张 H100 上运行单请求 Decode，每步延迟为何始终压不到 <code>21 ms</code> 以下？</p>',
    '  <p><strong>谜题二（3.07× 额外耗时与同算力卡的 1.43× 提速）：</strong>在一张持续带宽约 <code>1.86 TB/s</code> 的单卡工作站上运行 8B 稠密模型（BF16 权重约 <code>16 GB</code>）的 <code>batch = 1</code> 生成，按显存带宽计算的物理下界仅为 <strong><code>8.62 ms</code></strong>，但初版 PyTorch Eager 脚本的墙钟延迟却达到 <strong><code>26.5 ms</code></strong>（慢了 <code>3.07&times;</code>）。另一边，把线上节点从 H100 换成 <strong>BF16/FP8 峰值算力完全相同</strong>的 H200（同为 <code>989.5 TFLOPS</code> BF16 稠密），同配置下的单请求 Decode 吞吐却直接提升 <strong><code>1.43&times;</code></strong>。</p>',
    '  <p><strong>谜题三（Vera Rubin 为何将指数单元扩至 4 倍，同时将 HBM4 带宽回调至 19.2 TB/s）：</strong>在 2026 年 10 月公布的 <strong>Vera Rubin NVL72</strong> 量产规格中，NVIDIA 一方面将单卡 HBM4 带宽从早期预览的 <code>22 TB/s</code> 回调至 <code>19.2 TB/s</code>，NVLink 6 双向带宽从 <code>3.6 TB/s</code> 回调至 <code>3.0 TB/s</code>。另一方面却专门投入硅片面积，将特殊函数单元的 BF16 <code>exp2</code> 吞吐扩充至 Blackwell 的 <strong><code>4&times;</code></strong>，同时 NVFP4 的 2:4 稀疏加速比从惯例的 <code>2.00&times;</code> 收缩至 <strong><code>1.43&times;</code></strong>。这三个看似独立的变化，背后受同一套物理约束支配：数据搬移成本与芯片面积、功耗的零和权衡。</p>',
    '</div>',

    '<h2 id="a1-data-movement">一、核心原则：数据搬移五问与五级存储互联层次</h2>',
    '<p>在 4 nm 与 3 nm 制程下，芯片内部的晶体管开关能耗已降至飞焦耳（fJ）量级，一次片上 FP16/BF16 乘加（FMA）运算的成本很低。真正昂贵的是跨过硅中介层（Silicon Interposer）从片外 HBM 颗粒读取 1 字节数据：访问延迟高达 <code>400–600</code> 个时钟周期，单字节搬运能耗比一次片上浮点乘加高出 <strong>1 到 2 个数量级</strong>。李博杰在《深入理解 AI Infra：量化分析与系统设计》中总结过这一核心判断：<strong>数据搬移（Data Movement）而非峰值算力，主导了现代 AI 基础设施的绝大多数架构决策</strong>。算子融合、KV Cache 压缩、张量并行边界和超节点形态，归根结底都是在数据搬移的能耗墙与带宽墙之间做权衡。</p>',

    '<h3 id="a1-five-questions">1. 将“数据搬移五问”落地为硬件计数器诊断框架</h3>',
    '<p>面对一个慢于预期的训练步、推理迭代或自定义内核，不要急着修改超参数或凭直觉猜测瓶颈。把“搬什么、搬多少、搬几次、经过哪里、谁必须等它”这五个问题对应到具体的硬件计数器（如 Nsight Compute / <code>ncu</code> 与 Nsight Systems / <code>nsys</code> 指标）和字节账本，往往几分钟内就能锁定瓶颈：</p>',

    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr>',
    '        <th scope="col">数据搬移追问</th>',
    '        <th scope="col">核心工程审视对象</th>',
    '        <th scope="col">对应硬件性能计数器 / 诊断信号</th>',
    '        <th scope="col">典型大模型量化例子与优化手段</th>',
    '      </tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>1. 搬什么（What）</strong></td><td>区分有效张量（权重、KV、梯度）与可消除的中间物化张量</td><td><code>dram__bytes_read.sum</code> / <code>dram__bytes_write.sum</code> 读写比</td><td>标准注意力把 <code>N&times;N</code> 分数矩阵写回 HBM（32K 序列单层约 <code>274.88 GB</code>）；通过 <a class="cross-link" href="#a2">A2</a> FlashAttention 片上融合消除该中间矩阵写回</td></tr>',
    '      <tr><td><strong>2. 搬多少（How Much）</strong></td><td>精确元素数 &times; 字节宽，保持十进制 <code>GB</code> 与二进制 <code>GiB</code> 口径一致</td><td>实测 DRAM 流量 vs 理论最小字节 <code>R_min</code> 的放大倍率</td><td>Llama-3 70B 权重：BF16 <code>141.11 GB</code> &rarr; FP8 <code>70.55 GB</code> &rarr; NVFP4 <code>39.69 GB</code>；单步 Decode 读流量随位宽线性下降</td></tr>',
    '      <tr><td><strong>3. 搬几次（How Many Times）</strong></td><td>字节进入片上寄存器 / TMEM / SMEM 后的空间与时间复用率</td><td>L1/L2 命中率 <code>lts__t_sector_hit_rate</code> 与 SMEM Bank 冲突率</td><td>低批 Decode 权重读 1 次只做 2 次乘加（算术强度仅 <code>1–3.6</code>）；通过连续批处理把权重复用倍数从 <code>1</code> 提高到数百</td></tr>',
    '      <tr><td><strong>4. 经过哪里（Where）</strong></td><td>数据跨越了片上、封装内 HBM、Scale-Up 超节点还是跨机 RDMA 边界</td><td>NVLink 吞吐、PCIe 流量、<code>nccl-tests</code> 实测 BusBW</td><td>HBM4（<code>19.2 TB/s</code>）&rarr; NVLink 6 单向（<code>1.5 TB/s</code>）&rarr; 800G IB 单向（<code>100 GB/s</code>），每跨一层带宽逐级衰减约 <code>10–15&times;</code></td></tr>',
    '      <tr><td><strong>5. 谁必须等它（Who Waits）</strong></td><td>搬移是否阻塞关键路径，能否用异步拷贝与双缓冲掩盖</td><td><code>nsys</code> Timeline 空白气泡、<code>smsp__warps_issue_stalled_long_scoreboard</code></td><td>用 Hopper/Blackwell 硬件 TMA 预取掩盖 HBM 延迟，用 Piecewise CUDA Graphs 与 PDL 掩盖主机 Launch 间隙（详见 <a class="cross-link" href="#a2/a2-runtime-launch">A2 运行时消泡</a>）</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',
    '<p><strong>把“五问”落到单层 Transformer 权重账本上：</strong>拆解 Llama-3 70B（隐藏维 <code>d_model = 8,192</code>、中间维 <code>d_ff = 28,672</code>、<code>L = 80</code> 层）的单层参数构成，可以看到一个容易被忽略的比例。注意力投影 <code>W_Q (8,192&times;8,192)</code>、<code>W_K/W_V (2&times;8,192&times;1,024)</code> 与 <code>W_O (8,192&times;8,192)</code> 合计仅占单层参数的 <code>~17.6%</code>；而 SwiGLU FFN 的三张矩阵 <code>W_gate / W_up / W_down</code>（<code>3 &times; 8,192 &times; 28,672 = 704.6M</code> 参数/层，80 层共 <strong><code>56.37B</code></strong>）就占去了全模型 <strong><code>~79.9%</code></strong> 的权重字节。因此在短上下文低并发 Decode 中，整张 GPU 每毫秒绝大部分 HBM 流量都在反复搬运 FFN 权重。这也解释了为什么把稠密 FFN 拆成稀疏 MoE（每次仅读取少数激活专家，见 <a class="cross-link" href="#b1">B1</a>）或对线性层做 NVFP4 量化，能成倍降低单请求解码延迟。</p>',

    '<h3 id="a1-memory-tiers">2. 现代 GPU 的五级物理存储与互联带宽瀑布</h3>',
    '<p>从离 Tensor Core 最近的片上寄存器一路向外走到跨机交换机，每一级存储与互联在<strong>容量、延迟、带宽和成本</strong>四个维度上存在明显的阶梯权衡。做系统架构设计时，需要清楚掌握这五级层次的量级：</p>',
    '<ul>',
    '  <li><strong>L0 · 片上寄存器文件与 Blackwell/Rubin TMEM（Tensor Memory）</strong>：每个 SM 内置 <code>256 KB</code> 通用寄存器文件（<code>65,536</code> 个 32-bit 寄存器），访问延迟约 <code>1</code> 周期，全卡聚合带宽超过 <code>100 TB/s</code>。自 Blackwell SM100 起新增每 SM <code>256 KB</code> 专用 TMEM，专供矩阵指令直接读写累加器，避免大分块计算挤占通用寄存器导致寄存器溢出（Register Spill）。</li>',
    '  <li><strong>L1 · 片上共享内存（SMEM）与 L1 数据缓存</strong>：Hopper/Blackwell 每 SM 最高可配置 <code>228 KB</code> SMEM，延迟约 <code>20–30</code> 周期，全卡聚合带宽约 <code>19–33 TB/s</code>。它是算子工程师唯一可编程的片上高速暂存区，FlashAttention 分块与 GEMM 双缓冲都靠它减少 HBM 往返。</li>',
    '  <li><strong>L2 · 全芯片统一二级缓存（L2 Cache）</strong>：容量从 H100 的 <code>50 MB</code> 扩展至 B200 的约 <code>126 MB</code>，延迟约 <code>200</code> 周期，带宽约 <code>12–20 TB/s</code>。在多 CTA 协作读取热点权重、MoE 热点专家或原子累加梯度时承担跨 SM 缓冲职责。</li>',
    '  <li><strong>L3 · 封装内高带宽显存（HBM3 / HBM3e / HBM4）</strong>：通过 2.5D CoWoS 硅中介层与计算裸片集成，借助超宽并行总线提供 <strong><code>3.35 TB/s</code>（H100）&rarr; <code>4.80 TB/s</code>（H200）&rarr; <code>8.00 TB/s</code>（B200/GB300）&rarr; <code>19.20 TB/s</code>（Vera Rubin HBM4）</strong> 的持续带宽，容量从 <code>80 GB</code> 增至 <code>288 GB</code>，访问延迟 <code>400–600</code> 周期。它是绝大多数在线 Decode 负载的首要瓶颈。</li>',
    '  <li><strong>L4 · Scale-Up 超节点与 Scale-Out 集群网络</strong>：封装之外先经 NVLink 4/5/6 + NVSwitch 高速内存一致域（双向 <code>900 &rarr; 1,800 &rarr; 3,000 GB/s</code>，覆盖 8 卡至 72 卡整机柜），再跨机柜经 InfiniBand NDR/XDR 或 RoCEv2/Ultra Ethernet（单网卡单向 <code>50–100 GB/s</code>）连成万卡集群。详细集合通信协议见 <a class="cross-link" href="#a5">A5 互联与集合通信</a>。</li>',
    '</ul>',
    '<p><strong>为什么 HBM4 能把单卡带宽推升至 <code>19.2 TB/s</code>？</strong>传统 HBM3/HBM3e 每个垂直硅通孔（TSV）堆叠颗粒对外暴露 <strong><code>1,024-bit</code></strong> 接口。Blackwell 单封装部署 8 颗 HBM3e 颗粒，构成 <code>8,192-bit</code> 总线，在接近 <code>8 Gbps/pin</code> 速率下达到 <code>8.0 TB/s</code>，已经接近引脚速率的信号完整性与功耗边界。<strong>HBM4 将单颗堆叠的接口位宽翻倍至 <code>2,048-bit</code></strong>，并在底层采用先进制程定制逻辑基底裸片（Base Logic Die）承载部分路由与校验电路。在引脚频率保持可控的前提下，整卡总线位宽扩展至 <code>16,384-bit</code> 级，实现了 <code>19.2 TB/s</code> 持续吞吐（较 GB300 提升 <strong><code>2.40&times;</code></strong>，较 H100 提升 <strong><code>5.73&times;</code></strong>）。</p>',
    '<p><strong>为什么实测有效带宽通常止步于标称值的 <code>82–88%</code>？</strong>即便运行零冗余的连续向量拷贝内核，在 <code>ncu</code> 里也难以跑满 <code>100%</code> 纸面 HBM 带宽。DRAM 颗粒需要周期性执行行刷新（tREFI / tRFC），片上 ECC 校验会占用部分总线周期，随机页切换还会带来行缓冲未命中（Row-Buffer Miss）与 Bank Group 读写转向延迟；双裸片封装下跨片访问对侧 HBM 也会引入额外跳数。因此在一线调优中，连续大张量读取达到标称带宽的 <strong><code>82–88%</code></strong>（MBU <code>0.82–0.88</code>）就已接近真实硬件上限；若 MBU 仅在 <code>50–70%</code>，则多半存在 L2 分区冲突、非合并访问或波次量化（Wave Quantization）问题。</p>',

    '<figure class="diagram-figure">',
    '  <div class="diagram-scroll">',
    '    <svg class="tech-diagram" viewBox="0 0 760 448" role="img" aria-label="图 A1-1：现代 GPU 五级存储互联带宽瀑布与跨代屋顶线拐点漂移图">',
    '      <defs>',
    '        <marker id="a1-fig1-arrow-solid" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-ink)" />',
    '        </marker>',
    '        <marker id="a1-fig1-arrow-dashed" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-line)" />',
    '        </marker>',
    '      </defs>',
    '      <rect x="0" y="0" width="760" height="448" rx="6" fill="var(--diag-bg)" />',

    '      <!-- Left Panel: 5-Tier Physical Storage & Interconnect Waterfall -->',
    '      <rect x="16" y="14" width="352" height="390" rx="8" fill="var(--diag-slate)" stroke="var(--diag-slate-stroke)" stroke-width="1.4" />',
    '      <text x="32" y="38" fill="var(--diag-ink)" font-size="14" font-weight="700">五级物理存储与互联瀑布（每跨级跌 ~10×）</text>',

    '      <rect x="30" y="50" width="324" height="52" rx="6" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.3" />',
    '      <text x="192" y="71" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">L0 · 寄存器 / Blackwell TMEM</text>',
    '      <text x="192" y="91" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">&gt;100 TB/s · ~1 周期 · 256+256 KB/SM</text>',

    '      <line x1="192" y1="118" x2="192" y2="104" stroke="var(--diag-ink)" stroke-width="1.8" marker-end="url(#a1-fig1-arrow-solid)" />',

    '      <rect x="30" y="120" width="324" height="52" rx="6" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.2" />',
    '      <text x="192" y="141" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">L1/L2 · SMEM (228 KB) → L2 Cache</text>',
    '      <text x="192" y="161" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">~19–33 TB/s (SMEM) · 50–126 MB L2 (~200 cyc)</text>',

    '      <line x1="192" y1="188" x2="192" y2="174" stroke="var(--diag-ink)" stroke-width="1.8" marker-end="url(#a1-fig1-arrow-solid)" />',

    '      <rect x="30" y="190" width="324" height="56" rx="6" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.5" />',
    '      <text x="192" y="212" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">L3 · 封装内 HBM3 / HBM3e / HBM4</text>',
    '      <text x="192" y="233" text-anchor="middle" fill="var(--diag-ink)" font-size="12">3.35 → 4.8 → 8.0 → 19.2 TB/s · 80–288 GB</text>',

    '      <line x1="192" y1="262" x2="192" y2="248" stroke="var(--diag-ink)" stroke-width="1.8" marker-end="url(#a1-fig1-arrow-solid)" />',

    '      <rect x="30" y="264" width="324" height="56" rx="6" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.3" />',
    '      <text x="192" y="286" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">L4a · Scale-Up NVLink 4/5/6 超节点</text>',
    '      <text x="192" y="307" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">0.9 → 1.8 → 3.0 TB/s 双向 · 8–72 GPU 域</text>',

    '      <line x1="192" y1="336" x2="192" y2="322" stroke="var(--diag-ink)" stroke-width="1.8" marker-end="url(#a1-fig1-arrow-solid)" />',

    '      <rect x="30" y="338" width="324" height="54" rx="6" fill="var(--diag-coral)" stroke="var(--diag-coral-stroke)" stroke-width="1.3" />',
    '      <text x="192" y="359" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">L4b · Scale-Out IB XDR / RoCEv2 / UEC</text>',
    '      <text x="192" y="379" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">50–100 GB/s 单向/NIC · 万卡跨机 RDMA</text>',

    '      <!-- Coupling Arrow from HBM to Roofline -->',
    '      <line x1="356" y1="218" x2="380" y2="218" stroke="var(--diag-line)" stroke-width="1.8" stroke-dasharray="5,3" marker-end="url(#a1-fig1-arrow-dashed)" />',

    '      <!-- Right Panel: Multi-Gen Roofline & Ridge Point Shift -->',
    '      <rect x="384" y="14" width="360" height="390" rx="8" fill="var(--diag-slate)" stroke="var(--diag-slate-stroke)" stroke-width="1.4" />',
    '      <text x="400" y="38" fill="var(--diag-ink)" font-size="14" font-weight="700">跨代屋顶线演进与拐点右移（对数示意）</text>',

    '      <!-- Plot area -->',
    '      <rect x="414" y="54" width="316" height="226" rx="4" fill="var(--diag-bg)" stroke="var(--diag-slate-stroke)" stroke-width="1" />',
    '      <rect x="415" y="55" width="165" height="224" fill="var(--diag-amber)" opacity="0.28" />',
    '      <rect x="580" y="55" width="149" height="224" fill="var(--diag-blue)" opacity="0.24" />',

    '      <!-- Axes -->',
    '      <line x1="414" y1="280" x2="414" y2="56" stroke="var(--diag-ink)" stroke-width="1.6" marker-end="url(#a1-fig1-arrow-solid)" />',
    '      <line x1="414" y1="280" x2="730" y2="280" stroke="var(--diag-ink)" stroke-width="1.6" marker-end="url(#a1-fig1-arrow-solid)" />',
    '      <text x="424" y="72" fill="var(--diag-ink)" font-size="12" font-weight="600">有效性能 Π (TFLOPS)</text>',

    '      <!-- Roofline 1: H100 BF16 (I*=295.4, 989.5T, 3.35 TB/s) -->',
    '      <polyline points="418,268 518,194 720,194" fill="none" stroke="var(--diag-slate-stroke)" stroke-width="2" stroke-dasharray="5,3" />',
    '      <circle cx="518" cy="194" r="4" fill="var(--diag-slate-stroke)" />',
    '      <text x="558" y="220" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">H100 BF16 (I*=295)</text>',

    '      <!-- Roofline 2: GB300 NVFP4 (I*=1875, 15,000T, 8.0 TB/s) -->',
    '      <polyline points="418,248 630,126 720,126" fill="none" stroke="var(--diag-amber-stroke)" stroke-width="2.3" />',
    '      <circle cx="630" cy="126" r="4.5" fill="var(--diag-amber-stroke)" />',
    '      <text x="623" y="116" text-anchor="start" fill="var(--diag-ink)" font-size="12" font-weight="600">GB300 FP4 (1875)</text>',

    '      <!-- Roofline 3: Vera Rubin NVFP4 (I*=1823, 35,000T, 19.2 TB/s) -->',
    '      <polyline points="418,214 618,86 720,86" fill="none" stroke="var(--diag-blue-stroke)" stroke-width="2.8" />',
    '      <circle cx="618" cy="86" r="5" fill="var(--diag-blue-stroke)" />',
    '      <text x="624" y="76" text-anchor="start" fill="var(--diag-ink)" font-size="12" font-weight="700">Rubin FP4 (1823)</text>',

    '      <!-- Vertical Ridge Drop & Regime Labels -->',
    '      <line x1="618" y1="86" x2="618" y2="280" stroke="var(--diag-line)" stroke-width="1.3" stroke-dasharray="4,4" />',
    '      <text x="494" y="256" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">带宽受限区</text>',
    '      <text x="494" y="272" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">Decode (I ≈ 1–4)</text>',
    '      <text x="670" y="256" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">算力受限区</text>',
    '      <text x="670" y="272" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">Prefill / 大批训练</text>',
    '      <text x="572" y="299" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="650">算术强度 I = F / R [FLOPs/Byte]</text>',

    '      <!-- Sweep Rate Callout Box -->',
    '      <rect x="400" y="312" width="330" height="78" rx="6" fill="var(--diag-bg)" stroke="var(--diag-blue-stroke)" stroke-width="1.2" />',
    '      <text x="565" y="332" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">扫盘率 S_sweep = β / M_cap（每秒扫全显存次数）</text>',
    '      <text x="565" y="354" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">H100 41.9/s → GB300 跌至 28.7/s（容量+50% 带宽平）</text>',
    '      <text x="565" y="376" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="650">Vera Rubin HBM4 19.2 TB/s 强势反弹至 66.7/s (2.33×)</text>',

    '      <!-- Bottom Legend -->',
    '      <line x1="42" y1="426" x2="82" y2="426" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#a1-fig1-arrow-solid)" />',
    '      <text x="92" y="431" fill="var(--diag-ink)" font-size="13">片外到片上数据搬移主路径 / 实测屋顶线</text>',
    '      <line x1="416" y1="426" x2="456" y2="426" stroke="var(--diag-line)" stroke-width="1.8" stroke-dasharray="6,4" marker-end="url(#a1-fig1-arrow-dashed)" />',
    '      <text x="466" y="431" fill="var(--diag-ink-muted)" font-size="13">HBM 带宽斜率映射与拐点分界</text>',
    '    </svg>',
    '  </div>',
    '  <figcaption class="diagram-caption">图 A1-1：左图为从片上寄存器/TMEM 到跨机 RDMA 的五级带宽衰减瀑布；右图展示从 H100 到 GB300 再到 Vera Rubin 的屋顶线拐点漂移与扫盘率反转。</figcaption>',
    '</figure>',

    '<h2 id="roofline">二、屋顶线模型、六代 GPU 硅片演进与量化账本</h2>',
    '<p>面对复杂的芯片微架构参数，屋顶线模型（Roofline Model，Williams/Waterman/Patterson, CACM 2009）提供了一套简洁而有效的分析框架。它把任意芯片抽象为<strong>稠密峰值算力 <code>&Pi;</code></strong>（FLOPs/s）和<strong>持续显存带宽 <code>&beta;</code></strong>（Bytes/s）两个上限，把任意负载抽象为<strong>算术强度（Arithmetic Intensity）</strong><code>I = F / R</code>（每搬运 1 字节完成的浮点运算数）。在百 GB 级超大显存芯片上，还需要加入<strong>扫盘率（Sweep Rate）<code>S_sweep = &beta; / M_cap</code></strong>，它衡量芯片每秒能将整块显存完整读取几遍，直接决定了“装得下模型”与“读得动模型”之间的平衡。</p>',

    '<div class="formula-card">',
    '  <div class="formula-header">',
    '    <span>屋顶线物理下界、拐点 I* 与显存扫盘率 S_sweep</span>',
    '    <span class="formula-tag">ROOFLINE &amp; SWEEP · A1</span>',
    '  </div>',
    '  <div class="formula-expr">' +
    'P_max(I)  = min(Π_dense, I · β)                 [可达性能上界, FLOPs/s]\n' +
    'I*        = Π_dense / β                          [屋顶线拐点/脊点, FLOPs/Byte]\n' +
    'T_lower   = max(F / Π_dense, R / β)              [单步绝对物理时间下界, s]\n' +
    'S_sweep   = β / M_cap                            [显存扫盘率, sweeps/s]\n' +
    'M_total   = M_weights + M_kv + M_act + M_ovh &lt;= M_cap  [显存容量硬约束]' +
    '</div>',
    '  <dl class="formula-legend">',
    '    <div><dt>Π_dense</dt><dd>芯片在目标精度下的<strong>稠密（Dense）</strong>Tensor Core 峰值算力，严禁代入 2:4 稀疏数值</dd></div>',
    '    <div><dt>β / M_cap</dt><dd>封装内 HBM 持续带宽（TB/s）与软件实际可用显存容量（GB），必须同进制</dd></div>',
    '    <div><dt>I = F / R</dt><dd>算术强度；当 <code>I &lt; I*</code> 落入带宽受限区，当 <code>I &ge; I*</code> 跨入算力受限区</dd></div>',
    '    <div><dt>S_sweep</dt><dd>若整卡被权重与 KV 填满，完整扫一遍显存至少需要 <code>1 / S_sweep</code> 秒（GB300 仅 <code>28.67/s</code> &rarr; <code>34.9 ms</code>，Vera Rubin <code>66.67/s</code> &rarr; <code>15.0 ms</code>）</dd></div>',
    '  </dl>',
    '  <p class="formula-intuition"><strong>物理直觉：</strong>屋顶线拐点 <code>I*</code> 衡量的是硬件“算力相对于显存带宽有多充裕”。从 H200 BF16 的 <code>I* = 206.1</code> 升至 GB300 NVFP4 的 <code>1,875.0</code> 和 Vera Rubin NVFP4 的 <code>1,822.9</code>，意味着每从显存读入 1 字节，芯片上必须执行近两千次浮点运算才能不让 Tensor Core 空转。这也是低并发推理必须借助大批量、低比特量化与投机解码的根本原因。</p>',
    '</div>',

    '<h3 id="a1-gpu-specs">1. 从 Hopper 到 Vera Rubin NVL72：六代主力芯片微架构与规格对照</h3>',
    '<p>每个 NVIDIA GPU 架构都有一个<strong>计算能力编号（Compute Capability，简称 cc，编译目标写作 <code>sm_XX</code>）</strong>，它决定了编译器能生成哪些硬件指令，以及预编译好的二进制内核（cubin）能否直接运行。2023 年至 2026 年底，数据中心主力芯片依次演进为 Hopper（<code>SM90</code>）、Blackwell（<code>SM100</code>，cc 10.0）、Blackwell Ultra（<strong><code>SM103</code> / <code>sm_103</code>，cc 10.3</strong>，而非 <code>SM100a</code>）以及 2026 年 10 月定型修订的 <strong>Vera Rubin NVL72（<code>SM107</code> / <code>sm_107</code>，cc 10.7）</strong>（消费级 RTX 5090、边缘端 Thor 与桌面 DGX Spark 分别对应 <code>sm_120 / sm_110 / sm_121</code> 分支）。下表按<strong>单卡口径</strong>汇总了六款主力平台的可用容量、HBM 带宽、扫盘率、Dense 与 2:4 稀疏算力、真实拐点及 NVLink 一致域规模（与全站 <a class="cross-link" href="#overview/hardware-table">导读硬件总表</a> 口径一致）：</p>',

    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr>',
    '        <th scope="col">平台（单卡口径）</th>',
    '        <th scope="col">可用/封装 HBM<br>带宽 β · 扫盘率</th>',
    '        <th scope="col" class="num">BF16 Dense<br>(2:4 Sparse)</th>',
    '        <th scope="col" class="num">FP8 Dense<br>(2:4 Sparse)</th>',
    '        <th scope="col" class="num">NVFP4 Dense<br>(2:4 Sparse · 倍率)</th>',
    '        <th scope="col" class="num">拐点 I* [FLOPs/B]<br>BF16 / FP8 / FP4</th>',
    '        <th scope="col">Scale-Up NVLink 域<br>与整柜关键规格</th>',
    '      </tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr>',
    '        <td><strong>H100 SXM</strong><br><small>Hopper SM90 · 132 SM · 700 W</small></td>',
    '        <td><code>80 / 80 GB</code> HBM3<br><code>3.35 TB/s</code> · <code>41.88/s</code></td>',
    '        <td class="num"><strong>989.5 T</strong><br><small>(1,979 T)</small></td>',
    '        <td class="num"><strong>1,979 T</strong><br><small>(3,958 T)</small></td>',
    '        <td class="num">—</td>',
    '        <td class="num"><strong>295.4</strong> / <strong>590.7</strong> / —</td>',
    '        <td>NVLink 4 · <code>900 GB/s</code> 双向<br>8-GPU 节点域</td>',
    '      </tr>',
    '      <tr>',
    '        <td><strong>H200 SXM</strong><br><small>Hopper SM90 · 132 SM · 700 W</small></td>',
    '        <td><code>141 / 141 GB</code> HBM3e<br><code>4.80 TB/s</code> · <code>34.04/s</code></td>',
    '        <td class="num"><strong>989.5 T</strong><br><small>(1,979 T)</small></td>',
    '        <td class="num"><strong>1,979 T</strong><br><small>(3,958 T)</small></td>',
    '        <td class="num">—</td>',
    '        <td class="num"><strong>206.1</strong> / <strong>412.3</strong> / —</td>',
    '        <td>NVLink 4 · <code>900 GB/s</code> 双向<br>8-GPU 节点域</td>',
    '      </tr>',
    '      <tr>',
    '        <td><strong>HGX / DGX B200</strong><br><small>Blackwell SM100 · 148 SM · ~1 kW</small></td>',
    '        <td><code>180 / 192 GB</code> HBM3e<br><code>8.00 TB/s</code>* · <code>44.44/s</code></td>',
    '        <td class="num"><strong>2,250 T</strong><br><small>(4,500 T)</small></td>',
    '        <td class="num"><strong>4,500 T</strong><br><small>(9,000 T)</small></td>',
    '        <td class="num"><strong>9,000 T</strong><br><small>(18,000 T · 2.00&times;)</small></td>',
    '        <td class="num"><strong>281.3</strong> / <strong>562.5</strong> / <strong>1,125.0</strong></td>',
    '        <td>NVLink 5 · <code>1,800 GB/s</code> 双向<br>8-GPU 节点域</td>',
    '      </tr>',
    '      <tr>',
    '        <td><strong>GB200 NVL72</strong><br><small>72&times;B200 (SM100) · ~120–132 kW</small></td>',
    '        <td><code>~186 / 192 GB</code> HBM3e<br><code>8.00 TB/s</code> · <code>43.01/s</code></td>',
    '        <td class="num"><strong>2,500 T</strong><br><small>(5,000 T)</small></td>',
    '        <td class="num"><strong>5,000 T</strong><br><small>(10,000 T)</small></td>',
    '        <td class="num"><strong>10,000 T</strong><br><small>(20,000 T · 2.00&times;)</small></td>',
    '        <td class="num"><strong>312.5</strong> / <strong>625.0</strong> / <strong>1,250.0</strong></td>',
    '        <td>NVLink 5 · <code>1,800 GB/s</code> · 72 卡<br>整柜 <code>130 TB/s</code> · <code>720 P</code> 稠密 FP4</td>',
    '      </tr>',
    '      <tr>',
    '        <td><strong>GB300 NVL72</strong><br><small>Blackwell Ultra · SM103 (cc 10.3) · ~132–142 kW</small></td>',
    '        <td><code>~279 / 288 GB</code> 12-Hi<br><code>8.00 TB/s</code> · <strong><code>28.67/s</code></strong></td>',
    '        <td class="num"><strong>2,500 T</strong><br><small>(5,000 T)</small></td>',
    '        <td class="num"><strong>5,000 T</strong><br><small>(10,000 T)</small></td>',
    '        <td class="num"><strong>15,000 T</strong><br><small>(20,000 T · <strong>1.33&times;</strong>)</small></td>',
    '        <td class="num"><strong>312.5</strong> / <strong>625.0</strong> / <strong>1,875.0</strong></td>',
    '        <td>NVLink 5 · <code>1,800 GB/s</code> · 72 卡<br>整柜 <code>1,080 P</code> 稠密 / <code>1,440 P</code> 稀疏</td>',
    '      </tr>',
    '      <tr>',
    '        <td><strong>Vera Rubin NVL72</strong><br><small>Rubin SM107 (cc 10.7) · 2026.10 修订 · 224 SM</small></td>',
    '        <td><strong><code>288 / 288 GB</code></strong> HBM4<br><strong><code>19.20 TB/s</code></strong> · <strong><code>66.67/s</code></strong></td>',
    '        <td class="num"><strong>4,000 T</strong><br><small>(8,000 T)</small></td>',
    '        <td class="num"><strong>17,500 T</strong><br><small>(35,000 T)</small></td>',
    '        <td class="num"><strong>35,000 T</strong><br><small>(50,000 T · <strong>1.43&times;</strong>)</small></td>',
    '        <td class="num"><strong>208.3</strong> / <strong>911.5</strong> / <strong>1,822.9</strong></td>',
    '        <td>NVLink 6 · <strong><code>3.0 TB/s</code></strong> 双向 · 72 卡<br>整柜 <code>216 TB/s</code> · <code>2,520 P</code> 稠密 FP4</td>',
    '      </tr>',
    '    </tbody>',
    '  </table>',
    '</div>',
    '<p class="table-note">*注：表中 T/P 均为十进制 10<sup>12</sup> / 10<sup>15</sup> FLOPs/s；部分云端 HGX B200 的 HBM3e 档位为 <code>7.7 TB/s</code>（拐点 <code>292.2 / 584.4 / 1,168.8</code>）。<strong>Vera Rubin NVL72</strong>（<code>SM107 / sm_107</code>，cc 10.7）整柜包含 72 颗双裸片 Rubin GPU（每颗 <code>336B</code> 晶体管、<code>224</code> SM、<code>896</code> Tensor Cores，FP32 <code>130 T</code> / FP64 <code>33 T</code>）和 36 颗 Vera CPU（每颗 88 核，整柜最高 <code>54 TB</code> LPDDR5X）。整柜 HBM4 容量 <code>20.7 TB</code>，聚合带宽 <code>1,382.4 TB/s</code>（标称 <code>1,400 TB/s</code>，由早期 <code>22 TB/s/卡</code> 预览回调），NVLink 6 整柜 <code>216 TB/s</code>（由 <code>3.6 TB/s/卡</code> 回调），Scale-Out <code>32.4 TB/s</code>；整柜稠密算力为 BF16 <code>288 P</code> / FP8 <code>1,260 P</code> / NVFP4 <code>2,520 P</code>（稀疏 <code>3,600 P</code>）。供电支持高性能 <code>MaxP 227 kW</code>、高能效 <code>MaxQ 187 kW</code> 与低功耗机房 <code>MaxLPS 156 kW</code> 三档模式。</p>',

    '<h3 id="a1-asymmetric-scaling">2. 硅片面积零和博弈、非对称缩放与 Vera Rubin 架构拆解</h3>',
    '<p>纵向对比上面六代芯片，可以看到决定大模型算子与推理系统演进的四条硬件规律，它们也直接解释了开篇谜题三：</p>',
    '<ol>',
    '  <li><strong>澄清“NVL144”命名误解</strong>：早期路线图曾出现“NVL144”字样，让不少团队误以为 Rubin 机柜装了 144 张独立显卡。实际上与 Blackwell 一样，每颗 Rubin GPU 封装由 2 颗逼近光罩极限（约 <code>858 mm&sup2;</code>）的计算裸片经片内高速互连 <strong>NV-HBI</strong>（NVIDIA High-Bandwidth Interface）拼接而成。<code>72 颗封装 &times; 2 裸片 = 144 裸片</code>，但软件可见的 NVLink 6 一致性域依然是 <strong>72 颗逻辑 GPU（Vera Rubin NVL72）</strong>，规划并行切分时必须按 72 卡核算 Rank 数与单卡容量。</li>',
    '  <li><strong>为什么 2:4 稀疏加速比从 <code>2.00&times;</code> 收缩到 <code>1.33&times;</code>（GB300）与 <code>1.43&times;</code>（Rubin）</strong>：在 H100 和 GB200 上，2:4 结构化稀疏跳过一半零权重，可以把指令发射率提升到稠密算力的 <code>2.00&times;</code>。但到了 GB300 和 Vera Rubin，芯片为了在固定光罩面积与整柜功耗上限内把<strong>稠密 NVFP4 算力</strong>推高（GB300 单卡 <code>10,000 &rarr; 15,000 T</code>，Rubin 单卡达到 <code>35,000 T</code>），已经把乘加阵列、微缩放解包电路和 SM 发射端口推近饱和。此时再开 2:4 稀疏无法成倍叠加发射能力，只能多挤出 <code>20,000 / 15,000 = 1.33&times;</code>（GB300）和 <code>50,000 / 35,000 = 1.43&times;</code>（Rubin）的余量。这也意味着：在 GB300 上跑 BF16 会闲置 <strong><code>83.3%</code></strong> 的峰值算力，在 Vera Rubin 上跑 BF16 更是闲置 <strong><code>88.6%</code></strong>。</li>',
    '  <li><strong>扫盘率 <code>S_sweep</code> 的“V 型反转”说明了 HBM4 的价值</strong>：从 H100（<code>41.88/s</code>）、H200（<code>34.04/s</code>）到 B200（<code>44.44/s</code>），当 GB300 用 12-Hi 堆叠将可用显存扩大 <code>+50%</code> 至 <code>~279 GB</code> 却维持 <code>8.0 TB/s</code> 带宽不变时，扫盘率降到六代最低的 <strong><code>28.67/s</code></strong>。也就是说，GB300 更适合作为“大容量高并发容器”，而非单请求低延迟平台。直到 Vera Rubin 换装 2048-bit 宽接口的 <strong>HBM4（<code>19.2 TB/s</code>，较 GB300 提升 <code>2.40&times;</code>、较 H100 提升 <code>5.73&times;</code>）</strong>，扫盘率才回升 <strong><code>2.33&times;</code></strong> 至 <strong><code>66.67/s</code></strong>：即使装满 <code>288 GB</code> 权重与 KV，单遍全扫下界也只需 <code>15.0 ms</code>。而 HBM4 从 <code>22</code> 回调至 <code>19.2 TB/s</code>、NVLink 6 从 <code>3.6</code> 回调至 <code>3.0 TB/s</code>，正是 227 kW 液冷功耗墙下在良率、信号完整性与能效比之间做出的务实取舍。</li>',
    '  <li><strong>Rubin <code>SM107</code> 微架构与 CUDA 13.4/13.5 平台升级</strong>：针对 Blackwell 暴露出的非对称短板，Vera Rubin（<code>SM107 / sm_107</code>，cc 10.7）从三个层面做了补强：',
    '    <ul>',
    '      <li><strong>补齐 Softmax 指数短板</strong>：Blackwell 的矩阵算力增至 H100 的 <code>2.27&times;</code>，但负责指数计算的特殊函数单元（SFU <code>MUFU.EX2</code>）吞吐几乎没有增长，导致 <a class="cross-link" href="#a2/a2-fa3-fa4">A2 FlashAttention-4</a> 只能用通用 FP32 FMA 多项式软件分摊。Rubin 在硬件上将 <strong>BF16/FP16 <code>exp2</code> 吞吐提升 <code>4&times;</code>、FP32 <code>exp2</code> 提升 <code>2&times;</code></strong>，直接缓解长上下文注意力瓶颈。</li>',
    '      <li><strong>扩展片上存储、低比特查表与设备侧通信</strong>：每 SM 专用 TMEM 扩至 <strong><code>576</code> 列</strong>（较 Blackwell 512 列增 12.5%），共享内存（SMEM）单块分配上限升至 <strong><code>327 KiB</code></strong>；Tensor Core 沿 K 维吞吐翻倍（<code>2&times; K-dim</code>），并新增 <strong>3-bit LUT 硬件查表反量化单元</strong>（面向 3-bit 权重推理）、<strong>2:4 注意力激活稀疏</strong>，以及 <strong>Compute Fabric Transport（CFT）</strong>硬件计数写原语，使 GPU 无需 CPU 介入即可完成细粒度通信同步。</li>',
    '      <li><strong>编译目标兼容与运行时内存管理</strong>：Rubin 需 CUDA 13.4 + R615 驱动起步（CUDA 13.5 新增面向块级编程的 <code>sm_107</code> Tile IR 预览），注意<strong>针对 Blackwell Ultra 编译的架构专属 <code>sm_103a</code> 二进制在 Rubin 上无法运行</strong>，必须单独构建 <code>sm_107</code> 或保留 PTX 供即时编译。系统层方面，CUDA 13.4 将一致内存平台的默认内存管理从 NUMA 切换为驱动直管的 <strong>CDMM（Coherent Driver-based Memory Management）</strong>，并同步推出支持更细粒度共享隔离的 <strong>MPS V3</strong>（多进程服务）。</li>',
    '    </ul>',
    '  </li>',
    '</ol>',
    '<p><strong>跨代缩放倍率与投资回报结构：</strong>把六代芯片的规格换算成倍率，很容易看清硬件投入的重点。从 H100 到 Vera Rubin，FP8 稠密算力增长了 <strong><code>8.84&times;</code></strong>（<code>1,979 &rarr; 17,500 T</code>），但从 B200 到 Rubin 的 BF16 算力仅增长 <strong><code>1.78&times;</code></strong>（<code>2,250 &rarr; 4,000 T</code>）。相比之下，从 GB300 到 Rubin，NVFP4 稠密算力（<strong><code>2.33&times;</code></strong>：<code>15,000 &rarr; 35,000 T</code>）与 HBM4 带宽（<strong><code>2.40&times;</code></strong>：<code>8.0 &rarr; 19.2 TB/s</code>）几乎同步扩张。这意味着采购 Rubin 机柜后，算法与推理团队必须同步把主力模型迁至 FP8、NVFP4 乃至 3-bit 路径，才能兑现硬件资本开支。</p>',
    '<p>与此同时，现代超节点已进入<strong>功耗封顶（Power-Capped）</strong>运行阶段，整柜功耗不再是固定值，而是可按业务 SLO 选择的能效档位。Vera Rubin NVL72 提供三档配置：<strong><code>MaxP 227 kW</code></strong>（峰值性能）、<strong><code>MaxQ 187 kW</code></strong>（能效甜点，功耗降 <code>17.6%</code>）和 <strong><code>MaxLPS 156 kW</code></strong>（适配低功耗机房，功耗降 <code>31.3%</code>）。由于 CMOS 动态功耗随电压平方和频率上升，从 <code>MaxP</code> 切到 <code>MaxQ</code> 时主频仅小幅回落，却能获得更高的 <strong>Tokens/s/Watt</strong>。当机房以总供电额度（MW）而非机架数为上限时，用 <code>MaxQ</code> 部署更多机柜反而能产出更高的集群总吞吐。配合硬件原生的 <strong>NVFP4 微缩放解包</strong>（每 16 元素共享 FP8 缩放因子）、<strong>3-bit LUT 查表</strong>和 <strong>2:4 注意力激活稀疏</strong>，整柜得以在算力、带宽与功耗三者间取得平衡。</p>',

    '<figure class="diagram-figure">',
    '  <div class="diagram-scroll">',
    '    <svg class="tech-diagram" viewBox="0 0 760 424" role="img" aria-label="图 A1-2：Blackwell SM100 与 Vera Rubin 双裸片 NV-HBI 封装及 SM 微架构非对称回调对比图">',
    '      <defs>',
    '        <marker id="a1-fig2-arrow-solid" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-ink)" />',
    '        </marker>',
    '        <marker id="a1-fig2-arrow-dashed" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-line)" />',
    '        </marker>',
    '      </defs>',
    '      <rect x="0" y="0" width="760" height="424" rx="6" fill="var(--diag-bg)" />',

    '      <!-- Top Band: Dual-Die CoWoS Package & NV-HBI -->',
    '      <rect x="16" y="14" width="728" height="150" rx="8" fill="var(--diag-slate)" stroke="var(--diag-slate-stroke)" stroke-width="1.4" />',
    '      <text x="32" y="38" fill="var(--diag-ink)" font-size="14" font-weight="700">单 GPU 双裸片封装架构（为什么 144 Compute Dies 仍是 NVL72 而非 144 卡）</text>',

    '      <rect x="32" y="52" width="112" height="96" rx="6" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.3" />',
    '      <text x="88" y="80" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">HBM 堆栈</text>',
    '      <text x="88" y="102" text-anchor="middle" fill="var(--diag-ink)" font-size="12">HBM3e: 8.0T</text>',
    '      <text x="88" y="124" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">HBM4: 19.2T</text>',

    '      <line x1="144" y1="100" x2="174" y2="100" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#a1-fig2-arrow-solid)" />',

    '      <rect x="178" y="52" width="152" height="96" rx="6" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.4" />',
    '      <text x="254" y="78" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">Compute Die 0</text>',
    '      <text x="254" y="100" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">逼近 ~858 mm² 光罩墙</text>',
    '      <text x="254" y="122" text-anchor="middle" fill="var(--diag-ink)" font-size="12">112 SM · 448 TC (Rubin)</text>',

    '      <rect x="336" y="72" width="88" height="56" rx="6" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.5" />',
    '      <text x="380" y="96" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">NV-HBI</text>',
    '      <text x="380" y="116" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">片内一致互连</text>',

    '      <rect x="430" y="52" width="152" height="96" rx="6" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.4" />',
    '      <text x="506" y="78" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">Compute Die 1</text>',
    '      <text x="506" y="100" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">统一缓存一致视角</text>',
    '      <text x="506" y="122" text-anchor="middle" fill="var(--diag-ink)" font-size="12">112 SM · 448 TC (Rubin)</text>',

    '      <line x1="582" y1="100" x2="612" y2="100" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#a1-fig2-arrow-solid)" />',

    '      <rect x="616" y="52" width="112" height="96" rx="6" fill="var(--diag-coral)" stroke="var(--diag-coral-stroke)" stroke-width="1.3" />',
    '      <text x="672" y="78" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">NVLink 端口</text>',
    '      <text x="672" y="100" text-anchor="middle" fill="var(--diag-ink)" font-size="12">NL5: 1.8 TB/s</text>',
    '      <text x="672" y="120" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">NL6: 3.0 TB/s</text>',
    '      <text x="672" y="138" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">+ Counted Writes</text>',

    '      <!-- Bottom Left: Blackwell SM100 Asymmetric Bottleneck -->',
    '      <rect x="16" y="180" width="356" height="202" rx="8" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.4" />',
    '      <text x="32" y="204" fill="var(--diag-ink)" font-size="14" font-weight="700">Blackwell SM100：非对称缩放痛点</text>',

    '      <rect x="32" y="218" width="324" height="44" rx="5" fill="var(--diag-bg)" stroke="var(--diag-blue-stroke)" stroke-width="1.2" />',
    '      <text x="194" y="237" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="650">tcgen05.mma + 256 KB TMEM（BF16 2.27×）</text>',
    '      <text x="194" y="255" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">B200 2,250T / GB300 NVFP4 15,000T (Sp 1.33×)</text>',

    '      <rect x="32" y="272" width="324" height="44" rx="5" fill="var(--diag-coral)" stroke="var(--diag-coral-stroke)" stroke-width="1.4" />',
    '      <text x="194" y="291" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">瓶颈：SFU MUFU.EX2 与 SMEM 仅 ~1× 缩放</text>',
    '      <text x="194" y="309" text-anchor="middle" fill="var(--diag-ink)" font-size="12">Softmax 指数阻塞 MMA，逼出 FA-4 软件 FMA 仿真</text>',

    '      <rect x="32" y="326" width="324" height="42" rx="5" fill="var(--diag-bg)" stroke="var(--diag-slate-stroke)" stroke-width="1.1" />',
    '      <text x="194" y="345" text-anchor="middle" fill="var(--diag-ink)" font-size="12">GB300 扫盘率跌至 28.67/s · BF16 闲置 83.3% 算力</text>',
    '      <text x="194" y="362" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">12-Hi 279 GB 扩容更偏向大并发 KV 容器场景</text>',

    '      <!-- Transition Arrow -->',
    '      <line x1="372" y1="281" x2="386" y2="281" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#a1-fig2-arrow-solid)" />',

    '      <!-- Bottom Right: Vera Rubin Rebalanced SM -->',
    '      <rect x="390" y="180" width="354" height="202" rx="8" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.5" />',
    '      <text x="406" y="204" fill="var(--diag-ink)" font-size="14" font-weight="700">Vera Rubin（2026.10 修订）：硅片级再平衡</text>',

    '      <rect x="406" y="218" width="322" height="44" rx="5" fill="var(--diag-bg)" stroke="var(--diag-blue-stroke)" stroke-width="1.2" />',
    '      <text x="567" y="237" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="650">2× K-dim Tensor Core + 3-bit LUT 硬件单元</text>',
    '      <text x="567" y="255" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">Dense 4P / 17.5P / 35P · Sparse 50P (1.43×)</text>',

    '      <rect x="406" y="272" width="322" height="44" rx="5" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.4" />',
    '      <text x="567" y="291" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">直击短板：4× BF16 exp2 · 2× FP32 exp2 SFU</text>',
    '      <text x="567" y="309" text-anchor="middle" fill="var(--diag-ink)" font-size="12">硬件级缓解长上下文 Attention Softmax 瓶颈</text>',

    '      <rect x="406" y="326" width="322" height="42" rx="5" fill="var(--diag-bg)" stroke="var(--diag-slate-stroke)" stroke-width="1.1" />',
    '      <text x="567" y="345" text-anchor="middle" fill="var(--diag-ink)" font-size="12">HBM4 19.2 TB/s (66.7/s) · 整柜 227/187/156 kW</text>',
    '      <text x="567" y="362" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">336B 晶体管 · 224 SM · 2:4 注意力激活稀疏</text>',

    '      <!-- Legend -->',
    '      <line x1="42" y1="404" x2="82" y2="404" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#a1-fig2-arrow-solid)" />',
    '      <text x="92" y="409" fill="var(--diag-ink)" font-size="13">物理互联 / 架构代际演进方向</text>',
    '      <rect x="420" y="395" width="16" height="16" rx="3" fill="var(--diag-coral)" stroke="var(--diag-coral-stroke)" stroke-width="1.2" />',
    '      <text x="444" y="408" fill="var(--diag-ink-muted)" font-size="13">硅片瓶颈单元</text>',
    '      <rect x="568" y="395" width="16" height="16" rx="3" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.2" />',
    '      <text x="592" y="408" fill="var(--diag-ink-muted)" font-size="13">硬件协同再平衡单元</text>',
    '    </svg>',
    '  </div>',
    '  <figcaption class="diagram-caption">图 A1-2：双裸片 NV-HBI 统一封装（上）与 Blackwell SM100 非对称 SFU 瓶颈到 Vera Rubin 4× BF16 exp2 硬件再平衡（下）对比。</figcaption>',
    '</figure>',

    '<details class="optional-deep deep-derivation">',
    '  <summary>硅片面积零和博弈：为何低精度推理芯片被迫削减 FP64 并在 227 kW 功耗墙下微调 HBM4 频率？</summary>',
    '  <div class="optional-deep-body">',
    '    <p>受限于光刻机的单次曝光视场（Reticle Limit，约 <code>858 mm&sup2;</code>），单颗裸片在固定制程下可容纳的晶体管数量存在物理上限。Blackwell 通过 CoWoS-L 桥接两颗裸片达到约 <code>208B</code> 晶体管，Vera Rubin 进一步增至 <code>336B</code> 晶体管（双裸片合计 <code>224</code> SM、<code>896</code> Tensor Cores）。然而面积增幅仅约 <code>1.6&times;</code>，NVFP4 稠密算力却要从 GB200 的 <code>10 P</code> 增至 <code>35 P</code>（<code>3.5&times;</code>），FP8 也从 <code>5 P</code> 增至 <code>17.5 P</code>（<code>3.5&times;</code>）。</p>',
    '    <p>这笔面积账只有一种配平方式：大幅削减传统超算专用的 FP64 双精度乘加阵列。单个 FP64 乘加器占用的晶体管与布线面积是 FP4 单元的数十倍；Rubin 的 FP64 算力缩至 <code>33 T/卡</code>（与 <code>35,000 T</code> NVFP4 相差千倍），释放出的面积与供电网格全部倾斜给低比特张量阵列、<code>2&times; K-dim</code> 归约树和 <code>4&times;</code> BF16 <code>exp2</code> 单元。与此同时，HBM4 堆叠与 2048-bit 硅中介层物理层的动态功耗随频率超线性上升（<code>P &prop; C &middot; V&sup2; &middot; f</code>）。为了把 72 卡整柜稳妥控制在液冷供电包络内（<code>MaxP 227 kW / MaxQ 187 kW / MaxLPS 156 kW</code>），将 HBM4 目标带宽从 <code>22 TB/s</code> 下调约 <code>12.7%</code> 至 <code>19.2 TB/s</code>，可以显著降低物理层漏电，换取更高整柜良率与满载不降频的稳定吞吐。</p>',
    '  </div>',
    '</details>',

    '<h3 id="a1-gb-gib-ledger">3. 量化建模两条硬红线：Dense 算力口径与 GB vs GiB 7.37% 陷阱</h3>',
    '<p>在容量规划与项目评审中，大多数低级计算失误都源于两个单位口径错误。下面的对比卡片给出了必须遵守的两条基准纪律：</p>',

    '<div class="compare-grid">',
    '  <div class="compare-col" data-tone="ok">',
    '    <p class="compare-col-title">正确建模口径 · Dense + 统一进制</p>',
    '    <ul>',
    '      <li><strong>算力只认 Dense 稠密峰值</strong>：H100 BF16 = <code>989.5 T</code>，GB300 FP4 = <code>15,000 T</code>，Vera Rubin FP4 = <code>35,000 T</code>。三者的稀疏倍率分别为 <code>2.00&times; / 1.33&times; / 1.43&times;</code>，切勿直接拿 Sparse 表头除以 2 来估算 GB300 或 Rubin。</li>',
    '      <li><strong>容量先统一到纯字节再换算</strong>：<code>1 GB = 10<sup>9</sup> B</code>，<code>1 GiB = 2<sup>30</sup> B = 1,073,741,824 B = 1.07374 GB</code>（相差 <strong><code>+7.37%</code></strong>）。</li>',
    '      <li><strong>显存必留 10–15% 运行时安全垫</strong>：覆盖 CUDA Context、cuBLAS/cuDNN workspace、PyTorch caching allocator 碎片与前向临时激活。</li>',
    '    </ul>',
    '  </div>',
    '  <div class="compare-col" data-tone="danger">',
    '    <p class="compare-col-title">高频故障反模式 · Sparse 幻觉与单位混减</p>',
    '    <ul>',
    '      <li><strong>把 2:4 Sparse 当稠密峰值算 MFU</strong>：拿 H100 <code>1,979 T</code> 算训练 MFU，会把 <code>48%</code> 的高利用率误算成 <code>24%</code>，白白浪费数周排查人力；拿 Rubin <code>50 P</code> 直接除以 2 估算稠密算力，更会错算成 <code>25 P</code>，低估真实 <code>35 P</code> 达 <code>28.6%</code>。</li>',
    '      <li><strong>拿 GB 减 GiB 引发线上 OOM</strong>：<code>nvidia-smi</code> 报 <code>MiB/GiB</code>，而硬件标称 <code>80 GB</code> 和 safetensors 文件大小多按十进制 <code>GB</code> 计量。把 <code>160 GB</code> 当 <code>160 GiB</code> 减去 <code>131.42 GiB</code> 权重，会多算出 <code>11 GB</code> 并不存在的可用显存。</li>',
    '    </ul>',
    '  </div>',
    '</div>',

    '<p>以开篇谜题一的 <strong>Llama-3 70B</strong>（精确参数量 <code>70,553,706,496</code>）为例，下表核对了四种主流精度在十进制 <code>GB</code> 与二进制 <code>GiB</code> 下的权重体积。其中 NVFP4 每 16 个元素共享 1 个 FP8 E4M3 缩放因子，每参数等效 <code>4 + 8/16 = 4.5 bit = 0.5625 B</code>；OCP MXFP4 每 32 个元素共享 1 个 E8M0 缩放因子，每参数等效 <code>4 + 8/32 = 4.25 bit = 0.53125 B</code>：</p>',

    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr>',
    '        <th scope="col">Llama-3 70B 权重格式</th>',
    '        <th scope="col" class="num">等效字节/参数</th>',
    '        <th scope="col" class="num">精确字节数 (Bytes)</th>',
    '        <th scope="col" class="num">十进制 (GB, 10⁹)</th>',
    '        <th scope="col" class="num">二进制 (GiB, 2³⁰)</th>',
    '        <th scope="col">2× 80 GB H100 (160 GB / 149.01 GiB) 装机判定</th>',
    '      </tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>BF16 / FP16</strong></td><td class="num"><code>2.0000 B</code></td><td class="num">141,107,412,992</td><td class="num"><strong>141.11 GB</strong></td><td class="num"><strong>131.42 GiB</strong></td><td>仅余 <code>18.89 GB</code> (<code>17.59 GiB</code>)；扣 10–15% (<code>16–24 GB</code>) 系统开销后 KV 空间近零 &rarr; <strong>并发即 OOM</strong></td></tr>',
    '      <tr><td><strong>FP8 (E4M3)</strong></td><td class="num"><code>1.0000 B</code></td><td class="num">70,553,706,496</td><td class="num"><strong>70.55 GB</strong></td><td class="num"><strong>65.71 GiB</strong></td><td>单张 H100 仅余 <code>9.45 GB</code> 吃紧；单张 <strong>H200 (141 GB)</strong> 游刃有余（净余 ~<code>56 GB</code> 给 KV）</td></tr>',
    '      <tr><td><strong>NVFP4 (Blackwell/Rubin)</strong></td><td class="num"><code>0.5625 B</code></td><td class="num">39,686,459,904</td><td class="num"><strong>39.69 GB</strong></td><td class="num"><strong>36.96 GiB</strong></td><td>单张 GB300 (<code>279 GB</code>) 或 Rubin (<code>288 GB</code>) 权重仅占 <code>~14%</code>，留逾 <code>210 GB</code> 给超长 KV</td></tr>',
    '      <tr><td><strong>OCP MXFP4</strong></td><td class="num"><code>0.53125 B</code></td><td class="num">37,481,656,576</td><td class="num"><strong>37.48 GB</strong></td><td class="num"><strong>34.91 GiB</strong></td><td>比 NVFP4 再省 <code>5.56%</code> 权重体积（每 32 元素共享 1B E8M0 指数缩放，精度权衡详见 <a class="cross-link" href="#b3">B3</a>）</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',
    '<div class="formula-card">',
    '  <div class="formula-header">',
    '    <span>统一字节换算与训练 / 推理计算搬移对照账本</span>',
    '    <span class="formula-tag">BYTE &amp; FLOP LEDGER · A1</span>',
    '  </div>',
    '  <div class="formula-expr">' +
    'M_GB   = Bytes / 10^9     |   M_GiB = Bytes / 2^30   (M_GB = 1.07374 · M_GiB)\n' +
    'F_infer_lin ≈ 2 · P_act · B           [推理前向线性层，单 Token 约 2P_act FLOPs]\n' +
    'F_train_lin ≈ 6 · P_act · B_tok       [预训练前向+反传，若启用重计算约 8·P_act·B_tok]\n' +
    'M_avail_kv  = N_gpu · M_cap · (1 - ρ_res) - M_weights   [ρ_res ∈ 0.10 ~ 0.15]' +
    '</div>',
    '  <dl class="formula-legend">',
    '    <div><dt>P_act</dt><dd>单 Token 激活参数量（稠密模型等于总参数 <code>P</code>；DeepSeek-V3 总参 <code>671B</code> 但仅激活 <code>37B</code>）</dd></div>',
    '    <div><dt>ρ_res</dt><dd>CUDA Context、NCCL 缓冲区、临时激活与分配器碎片安全预留比例（生产一般取 <code>10–15%</code>）</dd></div>',
    '    <div><dt>M_weights</dt><dd>注意 MoE 模型的<strong>显存容量按总参数 <code>P_total</code> 核算</strong>，而单请求 FLOPs 按激活参数 <code>P_act</code> 核算</dd></div>',
    '    <div><dt>6·P vs 2·P</dt><dd>预训练微批常达数千至数万 Token 且含反向求导，算术强度轻松破千，几乎永远稳居算力受限区</dd></div>',
    '  </dl>',
    '  <p class="formula-intuition"><strong>MoE 装机算例（DeepSeek-V3 685B FP8）：</strong>DeepSeek-V3 主体 <code>671B</code> 加上 <code>14B</code> 多词元预测模块（MTP）共 <code>685B</code> 参数，FP8 权重连同保留 BF16 层与缩放因子共占约 <strong><code>688.6 GB</code>（<code>641.3 GiB</code>）</strong>。一台 <code>8&times; H100</code>（标称 <code>640 GB</code> / <code>596.0 GiB</code>）连静态权重本身都装不下；换成 <code>8&times; H200</code>（<code>1,128 GB</code> / <code>1,050.5 GiB</code>），扣除权重与 <code>12–15%</code> 安全垫后净余约 <code>270–304 GB</code> 给 MLA KV Cache，这在物理上决定了单机部署该模型的最低显存门槛。</p>',
    '</div>',

    '<h3 id="a1-lower-bounds">4. 物理下界实战：Llama-3 70B 逐批 Decode 推演与两步差异归因法</h3>',
    '<p id="a1-decode-walkthrough">现在把屋顶线公式推演到底，解答开篇谜题一和谜题二。对于 Llama-3 70B（<code>P = 70.55B</code>、<code>L = 80</code>、<code>n_h = 64</code>、<code>n_kv = 8</code>、<code>d_h = 128</code>），在批次 <code>B</code>、上下文长度 <code>S</code> 下执行 1 步 Decode 时，线性层浮点运算为 <code>F_lin = 2 &middot; P &middot; B</code>（<code>B = 1</code> 为 <code>0.1411 TFLOPs</code>，<code>B = 256</code> 为 <code>36.1235 TFLOPs</code>）。注意力核浮点运算为 <code>F_attn = 4 &middot; B &middot; L &middot; n_h &middot; d_h &middot; S</code>（<code>B = 256, S = 256</code> 为 <code>0.1718 TFLOPs</code>，<code>S = 1,024</code> 为 <code>0.6872 TFLOPs</code>）。单步总 HBM 读取量为 <code>R = W + B &middot; S &middot; KV_tok</code>，其中单 Token KV 在 FP8 下占 <code>163,840 B</code>，在 NVFP4 下占 <code>92,160 B</code>。</p>',
    '<p>下表对比了短上下文（<code>S = 256</code>）与中等上下文（<code>S = 1,024</code>）在五种硬件配置、<code>B = 1</code> 与 <code>B = 256</code> 两种并发下的物理下界（100% 理想利用率口径）。请特别留意 <strong><code>1&times; H200 FP8</code> 在 <code>B = 256</code> 时从算力受限翻转回带宽受限</strong>的临界变化：</p>',

    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr>',
    '        <th scope="col">部署配置与精度</th>',
    '        <th scope="col" class="num">条件 (B, S)</th>',
    '        <th scope="col" class="num">权重 W + KV<br>= R [GB]</th>',
    '        <th scope="col" class="num">总算量 F<br>[TFLOPs]</th>',
    '        <th scope="col" class="num">算术强度 I<br>vs 拐点 I*</th>',
    '        <th scope="col" class="num">T_mem / T_cmp<br>&rarr; <strong>T_lower [ms]</strong></th>',
    '        <th scope="col">瓶颈判定与物理洞察</th>',
    '      </tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>1× H100 FP8</strong><br><small>80G · 3.35 TB/s</small></td><td class="num">B=1, S=256</td><td class="num">70.55 + 0.04<br>= 70.60</td><td class="num">0.142</td><td class="num">2.0 vs 590.7</td><td class="num">21.07 / 0.07<br>&rarr; <strong>21.07 ms</strong></td><td><strong>深度带宽受限</strong>（揭开谜题一：理论下界已超 21 ms，单卡不可能压进 20 ms）</td></tr>',
    '      <tr><td><strong>2× H100 FP8 (TP2)</strong><br><small>160G · 6.70 TB/s</small></td><td class="num">B=256, S=256</td><td class="num">70.55 + 10.74<br>= 81.29</td><td class="num">36.295</td><td class="num">446.5 vs 590.7</td><td class="num">12.13 / 9.17<br>&rarr; <strong>12.13 ms</strong></td><td>仍处带宽区，系统理想吞吐 <code>21,099 tok/s</code>（单用户 <code>82.4 tok/s</code>）</td></tr>',
    '      <tr><td><strong>1× H200 FP8</strong><br><small>141G · 4.80 TB/s</small></td><td class="num">B=1, S=256</td><td class="num">70.55 + 0.04<br>= 70.60</td><td class="num">0.142</td><td class="num">2.0 vs 412.3</td><td class="num">14.71 / 0.07<br>&rarr; <strong>14.71 ms</strong></td><td>带宽较 H100 高 <strong><code>1.43&times;</code></strong>，零跨卡通信，单卡 Decode 直接提速 43%</td></tr>',
    '      <tr><td><strong>1× H200 FP8</strong><br><small>141G · 4.80 TB/s</small></td><td class="num">B=256, S=256</td><td class="num">70.55 + 10.74<br>= 81.29</td><td class="num">36.295</td><td class="num"><strong>446.5 &gt; 412.3</strong></td><td class="num">16.94 / <strong>18.34</strong><br>&rarr; <strong>18.34 ms</strong></td><td><strong>首次跨越进入算力受限区</strong>（系统 <code>13,958 tok/s</code>）</td></tr>',
    '      <tr><td><strong>1× H200 FP8</strong><br><small>141G · 4.80 TB/s</small></td><td class="num">B=256, S=1,024</td><td class="num">70.55 + 42.95<br>= 113.50</td><td class="num">36.811</td><td class="num"><strong>324.3 &lt; 412.3</strong></td><td class="num"><strong>23.65</strong> / 18.60<br>&rarr; <strong>23.65 ms</strong></td><td><strong>翻转回带宽受限</strong>：KV 读取增至 <code>4&times;</code> 稀释算术强度，拉高单步延迟</td></tr>',
    '      <tr><td><strong>1× GB300 NVFP4</strong><br><small>279G · 8.00 TB/s</small></td><td class="num">B=1 / B=256<br>(S=256)</td><td class="num">39.71 / 45.73</td><td class="num">0.142 / 36.295</td><td class="num">3.6 / 793.8<br>vs 1,875.0</td><td class="num"><strong>4.96</strong> / <strong>5.72 ms</strong></td><td>单用户理想 <code>201.5 / 175.0 tok/s</code>；即便 <code>B=256</code> 仍距拐点 <code>1,875</code> 逾两倍</td></tr>',
    '      <tr><td><strong>1× Vera Rubin FP8</strong><br><small>288G · 19.2 TB/s</small></td><td class="num">B=1 / B=256<br>(S=1,024)</td><td class="num">70.72 / 113.50</td><td class="num">0.144 / 36.811</td><td class="num">2.0 / 324.3<br>vs 911.5</td><td class="num"><strong>3.68</strong> / <strong>5.91 ms</strong></td><td>HBM4 把单卡 FP8 Decode 压至 <code>3.68 ms</code>（<code>272 tok/s</code>，较 H100 快 <code>5.73&times;</code>）</td></tr>',
    '      <tr><td><strong>1× Vera Rubin NVFP4</strong><br><small>288G · 19.2 TB/s</small></td><td class="num">B=1 / B=256<br>(S=256)</td><td class="num">39.71 / 45.73</td><td class="num">0.142 / 36.295</td><td class="num">3.6 / 793.8<br>vs 1,822.9</td><td class="num"><strong>2.07</strong> / <strong>2.38 ms</strong></td><td>单用户理论上限 <strong><code>483.5 tok/s</code></strong>，<code>B=256</code> 聚合吞吐可达 <strong><code>107,492 tok/s</code></strong></td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',
    '<p class="table-note">扩展检验：若上下文继续拉长至 <code>S = 4,096, B = 256</code>，Llama-3 70B 的 FP8 KV 将膨胀到 <code>171.80 GB</code>（总计 <code>242.35 GB</code>），<code>2&times; H100 (160 GB)</code> 与 <code>1&times; H200 (141 GB)</code> 均会触发 OOM；而单张 <strong>GB300 NVFP4</strong> 或 <strong>Vera Rubin NVFP4</strong> 权重加 NVFP4 KV 仅占 <code>39.69 + 96.64 = 136.32 GB</code>，单卡即可容纳，物理下界分别为 <code>17.04 ms</code> 与 <code>7.10 ms</code>。</p>',
    '<p><strong>理解“长上下文拉低算术强度”与实际带宽折算：</strong>上表中 <code>1&times; H200 FP8</code> 在 <code>B = 256</code> 时的两次状态切换很值得拆解。当 <code>S = 256</code> 时，权重读取（<code>70.55 GB</code>）占总搬移量的 <code>86.8%</code>，256 条并发请求分摊同一份权重，将全层算术强度推高到 <code>446.5 FLOPs/B</code>，越过拐点 <code>412.3</code> 进入算力区（<code>T_cmp = 18.34 ms &gt; T_mem = 16.94 ms</code>）。但上下文拉长 4 倍至 <code>S = 1,024</code> 后，每条请求必须各自读取 4 倍大的私有 KV Cache（无法跨请求共享），KV 搬移从 <code>10.74 GB</code> 增至 <code>42.95 GB</code>。由于 GQA-8 注意力核对每字节 FP8 KV 只做 <code>2 &times; (64 / 8) = 16 FLOPs/Byte</code> 的运算（远低于 <code>412.3</code>），全层平均算术强度被拉低至 <code>324.3</code>，整卡退回带宽受限区（<code>T_mem = 23.65 ms</code>）。按工程上常见的 <code>85%</code> 持续带宽利用率折算，<code>1&times; H100 FP8 B=1</code> 的实际物理下界约 <code>24.8 ms</code>；而开篇 8B 案例剥离主机开销后的 <code>10.7 ms</code>（相对 <code>8.62 ms</code> 达 <code>80.6%</code> MBU）已经接近真实 DRAM 上限的 <code>95%</code>。</p>',

    '<p><strong>三类典型负载的屋顶线落点：</strong>同一张 GPU 放进不同业务场景，物理瓶颈会完全不同。</p>',
    '<ul>',
    '  <li><strong>大规模预训练与长序列 Prefill</strong>：单步有效 Token 批高达 <code>2,048–32,768+</code>，线性层算术强度远超 <code>1,875</code>，稳定处于屋顶线右侧的算力受限区。此时增加 HBM 带宽收益很小，优化重心应放在提高 Tensor Core 利用率（FP8/NVFP4 矩阵乘、FlashAttention-4 减少 SFU 停顿以及 5D 并行隐藏通信，见 <a class="cross-link" href="#b2">B2</a>、<a class="cross-link" href="#b3">B3</a>）。</li>',
    '  <li><strong>低并发在线交互 Decode</strong>：如代码补全或实时语音（<code>B = 1–32</code>），算术强度仅 <code>1–100</code>，处于左侧带宽区。节点内开启张量并行（<code>TP = k</code>）能压低单用户延迟，是因为每卡读取的权重缩为 <code>W / k</code>（等效聚合带宽放大 <code>k&times;</code>），直到每层两次 AllReduce 的固定延迟超过省下的 HBM 读取时间为止。</li>',
    '  <li><strong>大并发吞吐型 Decode 与 RL 采样 Rollout</strong>：处于拐点附近，上下文长度或 KV 精度的细微变化都会使负载在带宽区和算力区之间切换，需要同时监控 <code>MFU</code> 与 <code>MBU</code> 联合调优。</li>',
    '</ul>',
    '<p>算出物理下界 <code>T_lower</code> 后，如果实测时间 <code>T_real</code> 明显偏慢，最忌跳过归因直接重写 CUDA 算子。李博杰提出的<strong>两步差异归因法（Two-Step Gap Attribution）</strong>配合 MFU / MBU 指标，可以清楚区分“分析模型漏项”与“可消除的运行时气泡”：</p>',

    '<div class="formula-card">',
    '  <div class="formula-header">',
    '    <span>模型利用率（MFU / MBU）与两步差异归因分解</span>',
    '    <span class="formula-tag">GAP ATTRIBUTION · A1</span>',
    '  </div>',
    '  <div class="formula-expr">' +
    'MFU       = (F / T_real) / Π_dense     |   MBU = (R / T_real) / β\n' +
    'Gap_ratio = T_real / T_lower           |   ΔT_total = T_real - T_lower\n' +
    'ΔT_total  = ΔT_missing_physics + ΔT_host_runtime + ΔT_kernel_inefficiency' +
    '</div>',
    '  <dl class="formula-legend">',
    '    <div><dt>MFU / MBU</dt><dd>分别衡量相对稠密峰值算力与持续 HBM 带宽的真实有效利用率（带宽区看 MBU，算力区看 MFU）</dd></div>',
    '    <div><dt>ΔT_missing_physics</dt><dd><strong>第一步先核查</strong>：分析公式是否漏算了长序列 KV 读取、词表 LM Head 投影、多卡 TP AllReduce 或 FP32 累加流量</dd></div>',
    '    <div><dt>ΔT_host_runtime</dt><dd><strong>第二步再剥离</strong>：Python 调度、每步 <code>.item()</code> 隐式同步、日志打印、Kernel Launch 气泡与多卡 Straggler 等待</dd></div>',
    '    <div><dt>ΔT_kernel_inefficiency</dt><dd>用 CUDA Event 剥离主机开销后，纯 GPU 执行时间与 <code>T_lower</code> 的剩余差值——这才是值得优化算子的真实空间</dd></div>',
    '  </dl>',
    '  <p class="formula-intuition"><strong>排查原则：</strong>只要 <code>Gap_ratio &gt; 1.35</code>，不要急着重写底层内核。先跑一次 <code>torch.cuda.Event</code> 纯 GPU 计时对照墙钟时间，通常几分钟内就能定位占掉大半耗时的主机侧同步开销。</p>',
    '</div>',

    '<p>下面用开篇谜题二的 8B 模型诊断记录（权重 <code>~16 GB</code> BF16，单卡带宽 <code>~1.86 TB/s</code>，<code>B = 1</code> 物理下界 <strong><code>8.62 ms</code></strong>），按步骤走完一次两步差异归因：</p>',

    '<ol class="step-timeline">',
    '  <li class="step-item">',
    '    <div class="step-head"><span class="step-num">STEP 01</span><span class="step-title">基线观测：PyTorch Eager 端到端墙钟耗时严重掉队</span><span class="step-badge">26.5 ms · MBU 32.5% · 3.07× 下界</span></div>',
    '    <div class="step-body">初版推理脚本实测单 Token 端到端耗时 <code>26.5 ms</code>，相比物理带宽下界 <code>8.62 ms</code> 多出 <strong><code>17.88 ms</code></strong>（<code>Gap_ratio = 3.07&times;</code>）。如果凭直觉判断，很容易误以为显卡带宽没跑满或 GEMM 算子太差。</div>',
    '  </li>',
    '  <li class="step-item">',
    '    <div class="step-head"><span class="step-num">STEP 02</span><span class="step-title">归因第一步：核查解析模型是否漏算真实物理流量</span><span class="step-badge">漏项 &lt; 0.5 ms · 排除模型偏差</span></div>',
    '    <div class="step-body">补算短上下文 KV Cache 读取、LM Head 投影以及逐层中间激活写回流量，增量数据搬移耗时不足 <code>0.5 ms</code>。由此可以确认：物理下界 <code>8.62 ms</code> 并未漏掉主要物理项，多出来的 <code>17+ ms</code> 属于系统或算子低效。</div>',
    '  </li>',
    '  <li class="step-item">',
    '    <div class="step-head"><span class="step-num">STEP 03</span><span class="step-title">归因第二步（A）：剥离主机侧同步日志与 CPU 统计</span><span class="step-badge">26.5 &rarr; 12.1 ms · MBU 71.2%</span></div>',
    '    <div class="step-body">移除解码主循环内每步触发 <code>cudaStreamSynchronize</code> 的 <code>tensor.item()</code> 日志打印与 Python 统计代码，未改一行 GPU 算子，单步墙钟时间就降至 <strong><code>12.1 ms</code></strong>，省下 <code>14.4 ms</code>，MBU 升至 <code>71.2%</code>。</div>',
    '  </li>',
    '  <li class="step-item">',
    '    <div class="step-head"><span class="step-num">STEP 04</span><span class="step-title">归因第二步（B）：用 CUDA Event 隔离纯 GPU 核执行时间</span><span class="step-badge">12.1 &rarr; 10.7 ms · MBU 80.6%</span></div>',
    '    <div class="step-body">在设备流前后用 <code>torch.cuda.Event</code> 打点，剥离剩余 <code>1.4 ms</code> 的 Python 逐核发射间隙，测得纯 GPU 执行耗时仅 <strong><code>10.7 ms</code></strong>（MBU 升至 <strong><code>80.6%</code></strong>，距理论下界仅余 <code>+2.08 ms</code> / <code>+24.1%</code> 真实核损耗）。全部 <code>17.88 ms</code> 差距中，有 <strong><code>15.8 ms / 17.88 ms = 88.4%</code></strong> 来自主机运行时开销；剩余发射间隙交由 <a class="cross-link" href="#a2/a2-runtime-launch">A2 Piecewise CUDA Graphs</a> 即可消除。</div>',
    '  </li>',
    '</ol>',

    '<p>下方嵌入了交互式 <strong>屋顶线与算术强度实验室（Calc 1）</strong>，可实时切换 Hopper、Blackwell 与 Vera Rubin 六代主流硬件预设、精度、批大小与序列长度，对照上文解析账本亲手观察算术强度如何跨越拐点 <code>I*</code>：</p>',
    '<div class="lab-mount" data-lab="calc-1" data-mode="roofline"></div>',

    '<h2 id="a1-estimator-code">三、核心机制骨架：零 GPU 屋顶线账本与 CUDA Event 归因探针</h2>',
    '<p>在申请 GPU 集群之前，先用不到 70 行无依赖的 Python 代码把物理下界、扫盘率与显存边界算清楚；拿到机器后第一时间用 CUDA Event 探针把墙钟时间拆成“主机发射开销”和“纯 GPU 执行耗时”。以下两段脚本可直接用于日常容量评估与性能剖析：</p>',

    '<div class="code-tabs" data-code-tabs>',
    '  <div class="code-tablist" role="tablist" aria-label="屋顶线零 GPU 诊断器与 CUDA Event 归因探针">',
    '    <button type="button" role="tab" aria-selected="true">零 GPU 屋顶线与六代芯片账本 (python)</button>',
    '    <button type="button" role="tab" aria-selected="false">PyTorch CUDA Event 归因探针 (python)</button>',
    '  </div>',
    '  <div class="code-tab-panel" role="tabpanel">',
    '    <pre class="code-block" data-title="roofline_ledger.py"><code data-lang="python">from dataclasses import dataclass\n' +
    '\n' +
    'GIB = 1024 ** 3\n' +
    'GB = 1000 ** 3\n' +
    '\n' +
    '@dataclass(frozen=True)\n' +
    'class GpuSpec:\n' +
    '    name: str\n' +
    '    hbm_gb: float          # 软件可用显存容量 (十进制 GB)\n' +
    '    bw_tb_s: float         # 持续 HBM 带宽 (TB/s)\n' +
    '    dense_bf16_t: float    # 严格 Dense 稠密峰值 (TFLOPS)\n' +
    '    dense_fp8_t: float\n' +
    '    dense_fp4_t: float     # 0.0 表示硬件不支持原生 FP4\n' +
    '\n' +
    '    def sweep_rate(self) -&gt; float:\n' +
    '        return (self.bw_tb_s * 1000.0) / self.hbm_gb\n' +
    '\n' +
    '    def peak_tflops(self, precision: str) -&gt; float:\n' +
    '        pi = {\n' +
    '            "bf16": self.dense_bf16_t, "fp8": self.dense_fp8_t,\n' +
    '            "nvfp4": self.dense_fp4_t, "mxfp4": self.dense_fp4_t,\n' +
    '        }[precision]\n' +
    '        if pi &lt;= 0.0:\n' +
    '            raise ValueError(f"{self.name} 不支持 {precision} 原生 Tensor Core")\n' +
    '        return pi\n' +
    '\n' +
    '    def ridge(self, precision: str) -&gt; float:\n' +
    '        return self.peak_tflops(precision) / self.bw_tb_s  # TFLOPS / (TB/s) == FLOPs / Byte\n' +
    '\n' +
    '# 六代主力芯片严格 Dense 口径（含 Vera Rubin NVL72 2026 年 10 月修订版）\n' +
    'SPECS = {\n' +
    '    "h100":  GpuSpec("H100 SXM",         80.0,   3.35,  989.5,  1979.0,     0.0),\n' +
    '    "h200":  GpuSpec("H200 SXM",        141.0,   4.80,  989.5,  1979.0,     0.0),\n' +
    '    "b200":  GpuSpec("HGX/DGX B200",    180.0,   8.00, 2250.0,  4500.0,  9000.0),\n' +
    '    "gb200": GpuSpec("GB200 NVL72",     186.0,   8.00, 2500.0,  5000.0, 10000.0),\n' +
    '    "gb300": GpuSpec("GB300 NVL72",     279.0,   8.00, 2500.0,  5000.0, 15000.0),\n' +
    '    "rubin": GpuSpec("Vera Rubin NVL72",288.0,  19.20, 4000.0, 17500.0, 35000.0),\n' +
    '}\n' +
    'BYTES_PER_PARAM = {"bf16": 2.0, "fp8": 1.0, "nvfp4": 0.5625, "mxfp4": 0.53125}\n' +
    '\n' +
    'def decode_lower_bound(\n' +
    '    gpu_key: str, n_gpus: int, params: int, n_layers: int, n_heads: int,\n' +
    '    n_kv: int, d_head: int, batch: int, seq_len: int, precision: str,\n' +
    '    t_real_ms: float = 0.0, reserve_frac: float = 0.12,\n' +
    ') -&gt; dict:\n' +
    '    g = SPECS[gpu_key]\n' +
    '    ridge = g.ridge(precision)  # 先校验原生 Tensor Core 精度支持，防止不支持精度触发除零\n' +
    '    b_el = BYTES_PER_PARAM[precision]\n' +
    '    w_bytes = params * b_el\n' +
    '    kv_tok_bytes = 2 * n_layers * n_kv * d_head * b_el\n' +
    '    kv_bytes = batch * seq_len * kv_tok_bytes\n' +
    '    total_bytes = w_bytes + kv_bytes\n' +
    '    cap_bytes = n_gpus * g.hbm_gb * GB * (1.0 - reserve_frac)\n' +
    '    if total_bytes &gt; cap_bytes:\n' +
    '        return {"status": "OOM", "need_gb": round(total_bytes / GB, 2), "need_gib": round(total_bytes / GIB, 2)}\n' +
    '\n' +
    '    f_lin = 2.0 * params * batch\n' +
    '    f_attn = 4.0 * batch * n_layers * n_heads * d_head * seq_len\n' +
    '    f_tot = f_lin + f_attn\n' +
    '    pi_tot = n_gpus * g.peak_tflops(precision) * 1e12\n' +
    '    beta_tot = n_gpus * g.bw_tb_s * 1e12\n' +
    '    t_cmp_ms = (f_tot / pi_tot) * 1e3\n' +
    '    t_mem_ms = (total_bytes / beta_tot) * 1e3\n' +
    '    t_low_ms = max(t_cmp_ms, t_mem_ms)\n' +
    '    ai = f_tot / total_bytes\n' +
    '    out = {\n' +
    '        "gpu": f"{n_gpus}x {g.name} ({precision})", "sweep_per_s": round(g.sweep_rate(), 2),\n' +
    '        "weight_gb": round(w_bytes / GB, 2), "weight_gib": round(w_bytes / GIB, 2),\n' +
    '        "ai": round(ai, 1), "ridge": round(ridge, 1),\n' +
    '        "regime": "compute-bound" if ai &gt;= ridge else "memory-bound",\n' +
    '        "t_lower_ms": round(t_low_ms, 2),\n' +
    '    }\n' +
    '    if t_real_ms &gt; 0.0:\n' +
    '        gap = t_real_ms / t_low_ms\n' +
    '        out["mbu"] = round((total_bytes / (t_real_ms * 1e-3)) / beta_tot, 3)\n' +
    '        out["gap_ratio"] = round(gap, 2)\n' +
    '        out["next_action"] = "先核漏算项再查 CUDA Event 剥离主机开销" if gap &gt; 1.35 else "逼近物理极限"\n' +
    '    return out\n' +
    '\n' +
    '# 验证：Llama-3 70B on 1x Vera Rubin NVFP4 (B=256, S=256) -&gt; t_lower_ms = 2.38 ms\n' +
    'print(decode_lower_bound("rubin", 1, 70_553_706_496, 80, 64, 8, 128, 256, 256, "nvfp4"))</code></pre>',
    '  </div>',
    '  <div class="code-tab-panel" role="tabpanel" hidden>',
    '    <pre class="code-block" data-title="cuda_event_gap_probe.py"><code data-lang="python">import time\n' +
    'import torch\n' +
    '\n' +
    'def isolate_host_vs_gpu_gap(\n' +
    '    step_fn, hbm_bytes_moved: float, hbm_tb_s: float,\n' +
    '    warmup_iters: int = 10, measure_iters: int = 50,\n' +
    ') -&gt; dict:\n' +
    '    """两步差异归因探针：精确拆解端到端墙钟时间与纯 GPU CUDA Event 时间。"""\n' +
    '    for _ in range(warmup_iters):\n' +
    '        step_fn()\n' +
    '    torch.cuda.synchronize()\n' +
    '\n' +
    '    # 1. 测量单步墙钟耗时（包含 Python 调度、隐式同步与 Kernel Launch 间隙）\n' +
    '    wall_ms_samples = []\n' +
    '    for _ in range(measure_iters):\n' +
    '        t0 = time.perf_counter()\n' +
    '        step_fn()\n' +
    '        torch.cuda.synchronize()\n' +
    '        wall_ms_samples.append((time.perf_counter() - t0) * 1e3)\n' +
    '\n' +
    '    # 2. 仅用设备侧 CUDA Event 打包连续发射，剥离逐核主机同步停顿\n' +
    '    ev_start = torch.cuda.Event(enable_timing=True)\n' +
    '    ev_end = torch.cuda.Event(enable_timing=True)\n' +
    '    ev_start.record()\n' +
    '    for _ in range(measure_iters):\n' +
    '        step_fn()\n' +
    '    ev_end.record()\n' +
    '    torch.cuda.synchronize()\n' +
    '    gpu_only_ms = ev_start.elapsed_time(ev_end) / measure_iters\n' +
    '\n' +
    '    wall_ms = sorted(wall_ms_samples)[measure_iters // 2]  # 取中位数抗抖动\n' +
    '    t_lower_ms = (hbm_bytes_moved / (hbm_tb_s * 1e12)) * 1e3\n' +
    '    total_gap_ms = max(wall_ms - t_lower_ms, 1e-6)\n' +
    '    host_overhead_ms = max(wall_ms - gpu_only_ms, 0.0)\n' +
    '    host_share_pct = 100.0 * host_overhead_ms / total_gap_ms\n' +
    '    mbu_wall = t_lower_ms / wall_ms\n' +
    '    mbu_gpu = t_lower_ms / gpu_only_ms\n' +
    '\n' +
    '    return {\n' +
    '        "t_lower_ms": round(t_lower_ms, 2),\n' +
    '        "wall_ms": round(wall_ms, 2),\n' +
    '        "gpu_only_ms": round(gpu_only_ms, 2),\n' +
    '        "host_overhead_ms": round(host_overhead_ms, 2),\n' +
    '        "host_gap_share_pct": round(host_share_pct, 1),\n' +
    '        "mbu_wall": round(mbu_wall, 3),\n' +
    '        "mbu_gpu": round(mbu_gpu, 3),\n' +
    '        "verdict": (\n' +
    '            "主机 Launch/同步为主因 -&gt; 先启用 Piecewise CUDA Graph 并清理 .item()"\n' +
    '            if host_share_pct &gt;= 40.0\n' +
    '            else "GPU 核本身存在访存/气泡低效 -&gt; 上 ncu 排查合并访存与 SMEM 复用"\n' +
    '        ),\n' +
    '    }</code></pre>',
    '  </div>',
    '</div>',
    '<p><strong>评审与压测中如何使用这两段脚本：</strong>在机型选型阶段，先用 <code>roofline_ledger.py</code> 扫描目标 SLA 下的 <code>(B, S)</code> 组合。如果理论下界 <code>t_lower_ms</code> 本身就高于 TPOT 指标（例如单张 H100 FP8 运行 Llama-3 70B 的物理底线是 <code>21.07 ms</code>，而业务要求 <code>&lt; 15 ms</code>），就应及时放弃单卡调参，改为采用 H200、2&times;H100 TP2、NVFP4 量化或投机解码。压测发现实际延迟偏高时，在 Worker 进程挂入 <code>cuda_event_gap_probe.py</code>：若 <code>host_gap_share_pct &ge; 40%</code>，先治理同步调用并开启 Piecewise CUDA Graphs；若纯 GPU 的 <code>mbu_gpu &lt; 0.75</code>（带宽区）或 <code>mfu &lt; 0.45</code>（算力区），再用 Nsight Compute（<code>ncu</code>）排查热点算子的访存与指令流水（进入 <a class="cross-link" href="#a2">A2</a> 与 <a class="cross-link" href="#a6">A6</a>）。</p>',

    '<h2 id="a1-interconnect">四、封装边界与超节点物理互联：NV-HBI、NVLink 4/5/6 与带宽落差</h2>',
    '<p>即便单颗芯片拥有 <code>288 GB</code> HBM4 与 <code>35 PFLOPS</code> 算力，面对 671B–1T+ 参数的 MoE 模型或百万级长上下文，数据仍然必须跨出单颗封装。理解芯片封装内、超节点机柜内（Scale-Up）和跨机集群（Scale-Out）三道边界上的带宽落差，是设计张量并行（TP）、专家并行（EP）与流水线并行（PP）切分方案的物理依据。</p>',

    '<h3 id="a1-silicon-fabric">1. 封装内与主机一致性边界：NV-HBI 与 Grace / Vera C2C</h3>',
    '<ul>',
    '  <li><strong>NV-HBI（High-Bandwidth Interface）</strong>：在 Blackwell 与 Vera Rubin 上，两颗光罩极限裸片之间通过约 <code>10 TB/s</code> 级的片内一致互连相连，延迟仅几十纳秒，向软件呈现单一逻辑 GPU 地址空间与统一 L2/HBM 视图，用于绕开单裸片光刻面积限制。</li>',
    '  <li><strong>CPU-GPU 内存一致互连（NVLink-C2C）</strong>：传统 x86 主机受限于 PCIe Gen5 &times;16（单向理论 <code>64 GB/s</code>、有效约 <code>50 GB/s</code>），主机内存很难参与高频 KV 卸载。GB200/GB300 的 Grace CPU 与 Vera Rubin 的 Vera CPU 通过 <strong>NVLink-C2C</strong>（单向 <code>450 GB/s</code>、双向 <code>900 GB/s</code>，Vera 进一步提升）把整柜 <code>16.7 TB</code>（GB300）至 <strong><code>54 TB</code>（Vera Rubin）</strong> 主机 LPDDR5X 纳入统一虚拟地址空间，将跨级 KV 卸载带宽提高近一个数量级。</li>',
    '</ul>',
    '<p><strong>封装内双裸片的非均匀访问与跨级搬移账本：</strong>不要把 NV-HBI 的“逻辑地址统一”当成“物理带宽处处均匀”。物理 L2 缓存与 HBM 控制器仍分属左右两片硅片：Vera Rubin 实测显示，<strong>单裸片读取本地 HBM4 可达约 <code>18 TB/s</code>，而权重跨双裸片条带化读取时，跨 NV-HBI 事务开销会使有效带宽降至约 <code>13 TB/s</code>（下降约 <code>28%</code>）</strong>。因此主流内核已引入<strong>裸片亲和放置（Die-Local / uGPU 局部域）</strong>：vLLM 的 Rubin-local MegaMoE 与 TensorRT-LLM 1.3 默认把每个 MoE 专家锚定在单颗裸片上，并由该裸片的 SM 计算，可将 MoE 核耗时降低 <strong><code>16%–18%</code></strong>。在 CPU–GPU 边界上，一条 <code>32,768</code> Token 的 Llama-3 70B FP8 前缀占 <code>5.37 GB</code>（<code>5.00 GiB</code>），走 PCIe 5.0 &times;16（有效约 <code>50 GB/s</code>）拉回 GPU 约需 <strong><code>107.4 ms</code></strong>，换用 NVLink-C2C 后可压至 <strong><code>15–20 ms</code></strong> 量级，使主机内存具备了充当二层热 KV 缓存的条件（详见 <a class="cross-link" href="#a3">A3 分层 KV 卸载</a>）。</p>',
    '<p>同样的硬件协同逻辑也体现在矩阵核心的数据通路上。从 Hopper 的 <code>WGMMA</code> 到 Blackwell 的 <code>tcgen05.mma</code> 再到 Vera Rubin 的 <code>2&times; K-dim</code> 阵列，微缩放解包（NVFP4 每 16 元素的 E4M3 缩放因子、MXFP4 每 32 元素的 E8M0 移位缩放）和 3-bit LUT 查表解码已直接集成进 Tensor Core 输入级流水线，省去了在软件侧先反量化成 BF16 再写回 SMEM 的寄存器和带宽开销。因此评估现代 AI 硬件不能只看纸面 TFLOPS，而应逐段核对每条物理总线（TMEM &harr; Tensor Core &harr; HBM4 &harr; NVLink-C2C &harr; NVLink 6 &harr; 800G NIC）的真实吞吐与硬件原语。</p>',

    '<h3 id="a1-supernode-cliff">2. Scale-Up 超节点扩展（8 卡 &rarr; 72 卡）与 Scale-Out 带宽落差</h3>',
    '<p>从 Hopper 到 Vera Rubin，集群层面最关键的变化不仅是单卡提速，而是<strong>高带宽内存语义域（Scale-Up Domain）的规模与硬件原语升级</strong>。GB200/GB300/Vera Rubin 超节点定格在 <strong>72 GPU 单机柜</strong>，背后受电信号衰减和液冷密度两条物理约束：在 <code>200+ Gbps/lane</code> 的 SerDes 速率下，无源铜缆背板（Copper Cartridge Backplane）的有效距离只有 <strong>1–2 米</strong>。这一距离恰好能把 18 个计算托盘（每托盘 4 GPU + 2 CPU）和中央 9 台 1U NVLink Switch 装进同一机柜，以零光模块开销换取 <code>130–216 TB/s</code> 的无阻塞全互联带宽。若要跨出单机柜继续扩大 Scale-Up 域，就必须改用高成本、高功耗的光收发器或共封装硅光（CPO）。华为 CloudMatrix 384（用全光互连把 UnifiedBus 扩至跨机柜 384 颗昇腾 NPU）与 Google TPU Pod（用三维环面片间互连 3D Torus ICI 加光路交换机 OCS 构建数千芯一致域），正是在“铜缆每字节能效”与“单域卡数上限”之间做出的不同权衡。</p>',

    '<div class="compare-grid">',
    '  <div class="compare-col" data-tone="info">',
    '    <p class="compare-col-title">Scale-Up 超节点（内存语义 · 亚微秒至微秒级）</p>',
    '    <ul>',
    '      <li><strong>Hopper NVLink 4</strong>：单卡 <code>900 GB/s</code> 双向（<code>450 GB/s</code> 单向），全互联止步于单机 <strong>8 GPU</strong>；一旦 TP 或 EP 跨出第 9 张卡，就回落到 IB NDR <code>50 GB/s</code>（<strong><code>9&times;</code> 落差</strong>）。</li>',
    '      <li><strong>Blackwell NVLink 5（NVL72）</strong>：通过 9 台 1U NVLink Switch 铜缆背板，将单卡 <code>1,800 GB/s</code> 双向（<code>900 GB/s</code> 单向）的一体化内存域扩大 9 倍至 <strong>72 GPU</strong>（整柜 <code>130 TB/s</code>）。</li>',
    '      <li><strong>Vera Rubin NVLink 6（NVL72）</strong>：量产修订版单卡达 <strong><code>3.0 TB/s</code> 双向 / <code>1.5 TB/s</code> 单向</strong>（整柜 <strong><code>216 TB/s</code></strong>），并新增硬件 <strong>Counted Writes</strong> 原语：GPU 线程向远端写入数据时，硬件自动递增完成计数器，无需额外握手或占用 SM 轮询，显著降低细粒度 All-to-All 延迟。</li>',
    '    </ul>',
    '  </div>',
    '  <div class="compare-col" data-tone="warn">',
    '    <p class="compare-col-title">Scale-Out 数据中心网络（消息/RDMA 语义 · 跨机柜）</p>',
    '    <ul>',
    '      <li><strong>跨机柜带宽落差依然显著</strong>：即便升级到主流 <strong>800 Gb/s</strong> 网卡（InfiniBand XDR ConnectX-8/9 或 RoCEv2/UEC 800GbE），单端口单向有效带宽约 <code>90–100 GB/s</code>，仅为 Rubin NVLink 6 单向（<code>1,500 GB/s</code>）的 <strong><code>1/15</code></strong>，为 HBM4（<code>19,200 GB/s</code>）的 <strong><code>1/192</code></strong>。</li>',
    '      <li><strong>并行映射的基本原则</strong>：高频紧耦合通信（TP AllReduce、小批 Wide-EP All-to-All、机柜内 KV 页直读）应严格收敛在 Scale-Up 超节点内；跨机柜 Scale-Out 仅承载可与计算异步重叠的大块流量（FSDP/ZeRO 梯度规约、PP 激活传递、跨池 RDMA KV 迁移）。</li>',
    '      <li><strong>延伸阅读</strong>：NCCL Ring/Tree/NVLS/PAT 协议数学、RoCEv2 ECN/PFC 拥塞控制、Ultra Ethernet 1.0/1.1 逐包喷洒以及 DeepEP vs UCCL-EP 传输机制见 <a class="cross-link" href="#a5">A5 互联与集合通信</a>；万卡集群故障、XID/SDC 与 <code>nsys/ncu</code> 剖析见 <a class="cross-link" href="#a6">A6 集群可靠性与性能剖析</a>。</li>',
    '    </ul>',
    '  </div>',
    '</div>',
    '<p><strong>NVSwitch 在网硬件规约（NVLS / SHARP）如何压缩 72 卡通信开销：</strong>在传统点对点环形（Ring）AllReduce 中，每张 GPU 要先发 <code>(N-1)/N</code> 份数据做 ReduceScatter，再发 <code>(N-1)/N</code> 份做 AllGather，单卡总流量接近张量体积的 <strong><code>2&times;</code></strong>，且跳数随卡数线性增加。而在 NVLink 4/5/6 + NVSwitch 超节点内，交换芯片内置硬件算术规约单元（<strong>NVLS / NVLink SHARP</strong>）。72 张卡只需各自把本地分片一次性发给交换背板，由 NVSwitch 在芯片内完成规约再单次硬件多播回全部 72 张卡。这把每卡注入流量减半至 <code>1&times;</code>，并将多卡规约延迟控制在常数微秒级，使 72 卡域内的高阶 TP 和大规模 Wide-EP 具备实用性（完整通信公式见 <a class="cross-link" href="#a5">A5</a>）。</p>',

    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr>',
    '        <th scope="col">物理互联边界</th>',
    '        <th scope="col">代表硬件协议</th>',
    '        <th scope="col" class="num">单向 / 双向带宽（单卡）</th>',
    '        <th scope="col">典型延迟与域规模</th>',
    '        <th scope="col">适配的并行与推理负载</th>',
    '      </tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>芯片双裸片间</strong></td><td>Blackwell / Rubin NV-HBI</td><td class="num">~5,000 / 10,000 GB/s</td><td>几十 ns · 单封装双裸片</td><td>硬件全透明 L2/HBM 一致共享</td></tr>',
    '      <tr><td><strong>封装内主显存</strong></td><td>HBM3e / HBM4 (Rubin)</td><td class="num">8,000 &rarr; 19,200 GB/s (聚合)</td><td>~400–600 周期 · 单 GPU</td><td>权重全扫描、KV Cache 读取与激活落盘</td></tr>',
    '      <tr><td><strong>主机一致互联</strong></td><td>NVLink-C2C (vs PCIe 5.0)</td><td class="num">450+ / 900+ GB/s (vs 50 GB/s)</td><td>亚微秒 · 整柜 16.7–54 TB DRAM</td><td>分层 KV Cache 卸载与主机优化器状态换出</td></tr>',
    '      <tr><td><strong>Scale-Up 超节点</strong></td><td>NVLink 4 / 5 / 6 + NVSwitch</td><td class="num">450 &rarr; 900 &rarr; <strong>1,500</strong> / <strong>3,000 GB/s</strong></td><td>~1–3 &mu;s · 8 &rarr; 72 GPU 域</td><td>高阶 TP、Wide-EP All-to-All、Counted Writes 直写</td></tr>',
    '      <tr><td><strong>Scale-Out 集群</strong></td><td>IB NDR/XDR · RoCEv2 / UEC</td><td class="num">50–100 / 100–200 GB/s/NIC</td><td>~2–8 &mu;s · 万卡至十万卡</td><td>跨机 DP/FSDP、PP、PD 分离与 Mooncake KV 池</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',

    '<details class="optional-deep deep-spec">',
    '  <summary>硬件 Counted Writes 如何进一步压低 GPU 发起的 NVLink 6 细粒度通信延迟？</summary>',
    '  <div class="optional-deep-body">',
    '    <p>在传统多卡 All-to-All（如 MoE Token 分发）中，发送端 GPU 把数据写入远端显存后，通常还需再发一条屏障信号或原子标记写（Flag Write），接收端则循环轮询内存等待全部 Rank 写完。这既增加了额外往返与内存排序栅栏（Memory Fence），也会占用大量 SM 线程空转轮询。</p>',
    '    <p>Vera Rubin 在 NVLink 6 控制器中原生支持硬件 <strong>Counted Writes</strong>：发送端执行设备侧单向写指令时，数据包头附带目标计数器地址；当数据可靠落入远端 HBM4/L2 后，接收端互联硬件自动递增计数器。计数一满，等待中的计算 Warp 立即继续执行下一层 GEMM，几乎不消耗软件侧 SM 周期（与 <a class="cross-link" href="#a5">A5</a> 的 IBGDA/NVSHMEM 思路一致）。</p>',
    '  </div>',
    '</details>',

    '<h3 id="a1-hetero-racks-2026">3. 2026 机柜级异构算力对照（The Rack is the Product）</h3>',
    '<p>到了 2026 年，AI 算力竞争已不再局限于单卡参数对比，而是转向 <strong>The Rack is the Product（整机柜作为最小交付单元）</strong> 与<strong>硬件异构分离（HBM 通用大吞吐机柜 + SRAM 低延迟解码机柜）</strong>并行演进。不同厂商在单卡 HBM 容量与带宽、铜缆 vs 以太网 Scale-Up vs 光互连一致域以及算子编译栈上做出了各自取舍：</p>',
    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr>',
    '        <th scope="col">机柜 / 超节点平台</th>',
    '        <th scope="col">单芯显存 /<br>SRAM 与带宽</th>',
    '        <th scope="col">主力精度稠密峰值<br>(Dense 基准)</th>',
    '        <th scope="col">Scale-Up 互联<br>与域规模</th>',
    '        <th scope="col">软件栈与典型定位</th>',
    '      </tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr>',
    '        <td><strong>NVIDIA Vera Rubin NVL72</strong><br><small><code>SM107</code> (cc 10.7) · 2026.10 修订</small></td>',
    '        <td><code>288 GB</code> HBM4<br><code>19.2 TB/s</code> <small>(由 22T 校准；单裸片本地 ~18T vs 跨片 ~13T)</small></td>',
    '        <td>BF16 <code>4,000 T</code> · FP8 <code>17,500 T</code><br>NVFP4 <strong><code>35,000 T</code> Dense</strong> <small>(<code>50 P</code> 2:4 Sparse · <code>1.43&times;</code>)</small></td>',
    '        <td><strong>NVLink 6</strong> · <code>3.0 TB/s</code> 双向 <small>(由 3.6T 校准)</small> · <strong>72 GPU</strong> 全铜背板（<code>216 TB/s</code>/柜）</td>',
    '        <td>CUDA 13.4/13.5（CDMM 驱动内存管理 / MPS V3 / CFT）+ CUTLASS 4.9 + TRT-LLM 1.4 + Dynamo 1.8；已登陆 <strong>AWS EC2 P7 UltraServers</strong>；vLLM 实测 Kimi K3.1 Pro 单卡吞吐达 GB300 的 <strong><code>8.08&times;</code></strong>（<code>103.5K tok/s/GPU</code> @ <code>238 tok/s/user</code>）</td>',
    '      </tr>',
    '      <tr>',
    '        <td><strong>NVIDIA Groq 3 LPX</strong><br><small>SRAM 低延迟解码机柜</small></td>',
    '        <td><strong><code>500 MB</code> 片上 SRAM</strong>/LPU（语言处理单元）<br><code>150 TB/s</code>/芯 · 整柜 <strong><code>128 GB</code> / <code>40 PB/s</code></strong></td>',
    '        <td>整柜 <strong><code>315 PFLOPS</code></strong><br><small>(单 2U 托盘 16 芯 <code>19.2 P</code> FP8)</small></td>',
    '        <td>片间高速直连（96&times;112G C2C）确定性互连 · <strong>256 LPU</strong> 域（整柜 <strong><code>640 TB/s</code></strong>）</td>',
    '        <td>与 Vera Rubin NVL72 经 Dynamo 协同构建<strong>注意力—FFN 异构分离（AFD）</strong>与投机草稿器，主打低抖动高吐字速率交互</td>',
    '      </tr>',
    '      <tr>',
    '        <td><strong>AMD Instinct MI455X + Helios</strong><br><small><strong><code>CDNA 5</code> (<code>gfx1250</code>)</strong> · 72-GPU 开放宽机柜 ORW</small></td>',
    '        <td><strong><code>432 GB</code> HBM4</strong> (12 叠)<br><strong><code>23.3 TB/s</code></strong> 峰值 <small>(早期口径 <code>19.6 TB/s</code>；另有 <code>MI450X</code> 288 GB)</small></td>',
    '        <td>BF16 <strong><code>5,000 T</code> Dense</strong> <small>(<code>10.1 P</code> Sparse)</small> · FP8 <strong><code>20,100 T</code></strong> · <strong>OCP MXFP4 <code>40,300 T</code></strong> <small>(<code>I*=214.6 / 862.7 / 1,729.6</code>)</small></td>',
    '        <td><strong>UALoE</strong>（基于以太网的开放 Scale-Up 协议，UALink over Ethernet）<strong><code>3.6 TB/s</code></strong> 双向/卡 · <strong>72 GPU</strong>（整柜 <strong><code>260 TB/s</code></strong>；Scale-Out <code>43 TB/s</code>，800G Vulcano 网卡）</td>',
    '        <td>ROCm 10.2/10.3 + <strong>AITER</strong>（AMD 推理算子库，含 <code>gfx1250</code> MLA / MegaMoE）+ <strong>FlyDSL</strong>（算子 DSL）；原生 4-bit 为 <strong>OCP MXFP4</strong>（非 NVFP4），单卡 HBM4 容量领先 <code>+50%</code>，Infinity Fabric 仅用于 CPU–GPU 互联</td>',
    '      </tr>',
    '      <tr>',
    '        <td><strong>Google Ironwood (TPU7x)</strong><br><small>2026 年全面商用</small></td>',
    '        <td><code>192 GiB</code> HBM3e<br><strong><code>7.38 TB/s</code></strong> (<code>7,380 GB/s</code>)<br><small>双芯粒 <code>2&times;96 GiB</code> 独立地址</small></td>',
    '        <td><strong><code>4,614 T</code> FP8 Dense</strong> <small>(<code>I* = 625.2</code>)</small><br>BF16 <code>2,307 T</code> <small>(<code>I* = 312.6</code>)</small></td>',
    '        <td>三维环面片间互连（3D Torus ICI，<code>1.2 TB/s</code> 双向/芯）+ 光路交换机（OCS）· 最大 <strong><code>9,216</code> 芯 Superpod</strong></td>',
    '        <td>JAX / XLA / <strong>Pallas</strong>（JAX 底层内核 DSL）；单芯在 JAX 中作为 <strong>2 个独立逻辑设备</strong> <code>(x,y,z,chiplet)</code> 调度（非合并单核）；支持 8&times;TPU v7x 多模态扩散推理（见 <a class="cross-link" href="#a8/a8-epd-disagg">A8</a>）</td>',
    '      </tr>',
    '      <tr>',
    '        <td><strong>AWS Trainium3 UltraServer + Trainium3SR</strong><br><small>AWS 自研机柜体系</small></td>',
    '        <td>Trn3: <code>144 GB</code> HBM3e / <code>4.9 TB/s</code><br>Trn3SR: <strong>片上 SRAM 专用解码芯片</strong></td>',
    '        <td>Trn3: <strong><code>2.52 PFLOPS</code> FP8</strong>/芯<br><small>(144 芯整柜 <code>362 P</code> FP8)</small></td>',
    '        <td>NeuronLink 机柜内互连 · <strong><code>144</code> 芯超节点</strong>；下代 <strong>Trainium4</strong>（计划接入 <strong>NVIDIA NVLink Fusion</strong>，<code>10&times;</code> MXFP4）</td>',
    '        <td>AWS Neuron SDK；<strong>Trainium3（Prefill）+ Trainium3SR（SRAM Decode）</strong>两阶段分离，实测将 Amazon Ergo 推至 <strong><code>2,200–2,500+ tok/s</code></strong></td>',
    '      </tr>',
    '      <tr>',
    '        <td><strong>Huawei Atlas 950 SuperPoD</strong><br><small>Ascend 950DT 商用超节点</small></td>',
    '        <td><code>96 GB</code> HBM / NPU<br><strong><code>4.0 TB/s</code></strong> / NPU<br><small>(64 NPU/计算柜)</small></td>',
    '        <td>64 芯计算柜：BF16 <strong><code>31.1 P</code></strong> (~486 T/芯) · MXFP8/HiF8（华为 8-bit 浮点）<strong><code>58.8 P</code></strong> · MXFP4 <strong><code>114.1 P</code></strong></td>',
    '        <td><strong>UnifiedBus</strong>（超节点统一总线）<strong><code>1.68 TB/s</code></strong> 双向/NPU（8 卡全互联刀片 + Clos；支持大规模光域扩展）</td>',
    '        <td>vLLM Ascend + CANN + <strong>URMA</strong>（统一远端内存访问，数据兼作完成标记）W4A4 MegaMoE；DeepSeek-V4.1-Flash 在 64 路数据专家并行（DEP64）下实测 <strong><code>11,062.7 tok/s/NPU</code></strong>（B=256）与 <code>319.9 tok/s/user</code>（B=8）</td>',
    '      </tr>',
    '    </tbody>',
    '  </table>',
    '</div>',
    '<div class="callout callout-info">',
    '  <p class="callout-title">异构机柜选型的四条核心物理判据</p>',
    '  <ul>',
    '    <li><strong>容量密度 vs 扫盘率</strong>：MI455X（<code>CDNA 5 / gfx1250</code>）的 <code>432 GB</code> HBM4（扫盘率 <code>53.9/s</code> @ <code>23.3 TB/s</code>）能用更少卡数装下万亿 MoE 或超长 KV；Rubin（<code>SM107</code>，已登陆 AWS EC2 P7 UltraServers）以 <code>288 GB / 19.2 TB/s</code> 维持更高扫盘率（<code>66.7/s</code>）。选型应按 <a class="cross-link" href="#overview/token-economics-four-metrics">固定模型生产成本 <code>c<sub>out</sub> = K / Y<sub>good</sub></code></a> 实测对比，同时注意 MI455X 原生 4-bit 为 <strong>OCP MXFP4</strong> 而非 NVFP4。</li>',
    '    <li><strong>HBM 通用吞吐机柜 vs SRAM 低延迟解码芯片</strong>：面向 <code>500–2,000+ tok/s</code> 的交互式智能体需求，业界同时出现了 <strong>NVIDIA Groq 3 LPX</strong>（<code>40 PB/s</code> 片上 SRAM 用于 AFD）与 <strong>AWS Trainium3SR</strong>（SRAM 专跑 Decode），把“按阶段分离”从软件池化推进到了物理芯片分离。</li>',
    '    <li><strong>铜缆 72 卡域 vs 以太网 Scale-Up vs 光互连超域</strong>：72 卡铜背板（NVL72）保持较高每瓦能效；AMD Helios 与多家云厂商把开放 Scale-Up 转向基于以太网的 <strong>UALoE / OCP ESUN</strong>（见 <a class="cross-link" href="#a5/a5-ualink-open-scaleup">A5 开放 Scale-Up 转向</a>）；Ironwood（<code>9,216</code> 芯 OCS）和 Atlas 950（UnifiedBus）则用更大的全局一致域来弥补单芯规模差异。</li>',
    '    <li><strong>编译器与算子库成熟度</strong>：纸面算力能否转化为端到端 MFU/MBU，很大程度上取决于软件栈——除 CUDA/CUTLASS/cuTile 外，AMD 的 <strong>AITER / FlyDSL</strong>、Google 的 <strong>Pallas</strong> 与跨平台 <strong>TileLang / Triton</strong> 正在成为降低迁移成本的关键杠杆（见 <a class="cross-link" href="#a2">A2</a>）。</li>',
    '  </ul>',
    '</div>',

    '<h2 id="a1-runbook">五、线上排障 Runbook：硬件降速、显存异常与性能偏差定位</h2>',
    '<p>当线上推理延迟突然升高、训练步时间偏离零 GPU 物理下界，或部署期遇到“账面显存够用却立即 OOM”时，按下列五步矩阵由硬件底层向上逐项收敛（集群级故障排查可串联 <a class="cross-link" href="#a6">A6</a>）：</p>',

    '<div class="runbook-box">',
    '  <p class="runbook-title">ON-CALL RUNBOOK · AI 硬件性能偏离与显存约束排障矩阵</p>',
    '  <div class="data-table-wrap">',
    '    <table class="data-table runbook-table">',
    '      <thead>',
    '        <tr><th scope="col">线上症状</th><th scope="col">第一定位信号</th><th scope="col">底层根因</th><th scope="col">止损与修复动作</th></tr>',
    '      </thead>',
    '      <tbody>',
    '        <tr><td><strong>单请求 Decode MBU 低于 40%，延迟远超 <code>W / &beta;</code></strong></td><td>对比墙钟时间与 <code>torch.cuda.Event</code> 纯 GPU 时间，或看 <code>nsys</code> 出现密集空白间隙</td><td>Python 主循环隐式同步（<code>.item()</code>/日志）或未启用 CUDA Graph，主机 Launch 占掉 <code>60–88%</code> 差距</td><td>清理同步调用，开启 Piecewise CUDA Graphs；若纯 GPU 仍慢，再用 <code>ncu</code> 查非合并访存</td></tr>',
    '        <tr><td><strong>纸面剩余 15+ GB 显存，刚接流量即 OOM</strong></td><td><code>nvidia-smi</code> 报 <code>MiB/GiB</code> 接近上限，<code>torch.cuda.memory_summary()</code> 显示高保留未分配碎片</td><td>混用十进制 <code>GB</code> 与二进制 <code>GiB</code>（<code>7.37%</code> 差额）且未预留 <code>10–15%</code> CUDA Context 与激活安全垫</td><td>全链路统一纯字节口径，按 <code>M_cap &times; 0.85</code> 设 KV 上限，启用 FP8/NVFP4 权重或 PagedAttention</td></tr>',
    '        <tr><td><strong>升级 B200/GB300 后低并发 Decode 提速远低于算力倍率</strong></td><td>监控批大小 <code>B &lt; 64</code>，算术强度 <code>I &lt; 250</code> 远低于 <code>I* = 1,875</code></td><td>深度带宽受限区仅受 HBM <code>&beta;</code> 支配；且 GB300 扫盘率（<code>28.67/s</code>）低于 B200（<code>44.44/s</code>）</td><td>放大并发批 <code>B</code>、启用投机解码拉高有效 Token 批，或将低延迟流量调度至高扫盘率/FP4 路径</td></tr>',
    '        <tr><td><strong>同一批 GB300/H100 节点中个别卡持续慢 15–25%</strong></td><td><code>nvidia-smi -q -d PERFORMANCE,CLOCK,POWER</code> 显示 <code>SW Thermal Slowdown</code> 或 <code>Power Cap</code></td><td>液冷歧管流量不足或机柜供电档位被锁在 <code>MaxQ/MaxLPS</code>，引发动态降频</td><td>核对液冷回水温度与机柜功耗策略，隔离降频慢节点（Straggler）防拖垮同步集合通信</td></tr>',
    '        <tr><td><strong>跨机 TP 扩展后单步耗时反升，AllReduce 占时大增</strong></td><td><code>nsys</code> 中 <code>ncclDevKernel</code> 带宽跌至 <code>&lt; 50 GB/s</code>，远低于 NVLink <code>450–1,500 GB/s</code></td><td>TP 维度跨越了 8 卡 NVLink 4 或 72 卡 NVL72 边界，踩上 Scale-Up &rarr; Scale-Out <code>9–15&times;</code> 带宽落差</td><td>将 TP 严格收敛在单个 NVLink 域内，跨节点改用 PP、DP 或异步重叠的 EP/FSDP（见 <a class="cross-link" href="#a5">A5</a>）</td></tr>',
    '      </tbody>',
    '    </table>',
    '  </div>',
    '</div>',

    '<details class="optional-deep deep-runbook">',
    '  <summary>实战排障细节：如何在 3 分钟内识别“虚假 MFU 偏低”与“真实热降频”？</summary>',
    '  <div class="optional-deep-body">',
    '    <p>接到“新集群训练 MFU 只有 24%”的告警时，先做两项快速交叉核查。第一，核对监控脚本分母中的芯片峰值 <code>&Pi;</code>：如果 H100 BF16 分母错填成了 <code>1,979 T</code>（2:4 稀疏值）而非 <code>989.5 T</code>（稠密值），真实 MFU 其实是 <code>48%</code>，纯属口径错误。同理，GB300 NVFP4 分母应为 <code>15,000 T</code>（非 <code>20,000 T</code>），Vera Rubin NVFP4 应为 <code>35,000 T</code>（非 <code>50,000 T</code>）。</p>',
    '    <p>第二，在压测持续 10 分钟热稳态后，于所有节点并发采样 <code>nvidia-smi --query-gpu=index,clocks.sm,clocks.mem,power.draw,temperature.gpu,clocks_throttle_reasons.active --format=csv</code>。若任意单卡因液冷气泡或散热异常降频 <code>20%</code>，在同步数据并行或张量并行下，其余 71 张健康卡每一步都会在 AllReduce 屏障处等待这张慢卡，把整柜有效算力直接拉低 <code>20%</code>。</p>',
    '  </div>',
    '</details>',

    '<h2 id="a1-pitfalls">六、谬误与陷阱（Fallacies &amp; Pitfalls）</h2>',
    '<div class="pitfall-box">',
    '  <p class="callout-title">AI 硬件与屋顶线五大高频工程误区（以精确物理数字证伪）</p>',
    '  <ul>',
    '    <li><strong>误区 1：“所有 NVIDIA GPU 的 Dense 稠密算力，都等于官方稀疏表头直接除以 2。”</strong> 证伪：该经验在 H100/B200/GB200 成立，但在 <strong>GB300 NVL72</strong>（NVFP4 稀疏 <code>20,000 T</code> / 稠密 <code>15,000 T</code> = <strong><code>1.33&times;</code></strong>）和 <strong>Vera Rubin NVL72</strong>（NVFP4 稀疏 <code>50,000 T</code> / 稠密 <code>35,000 T</code> = <strong><code>1.43&times;</code></strong>）上不再成立。拿 50 P 除以 2 估算 Rubin 稠密峰值会产生 <code>28.6%</code> 的系统偏差。</li>',
    '    <li><strong>误区 2：“80 GB 显存塞进 70 GB 权重后还余 10 GB，足够装下 9.5 GiB 的激活和 KV Cache。”</strong> 证伪：十进制与二进制相差 <code>7.37%</code>，<code>9.5 GiB = 10.20 GB</code>，光是显存体积就已经超标，加上 <code>1–2 GB</code> CUDA Context 与碎片很快就会触发 OOM。容量相减必须先统一到纯字节，并预留 <code>10–15%</code> 安全垫。</li>',
    '    <li><strong>误区 3：“Vera Rubin NVL144 意味着单机柜有 144 张独立显卡，能直接做 144 路并行。”</strong> 证伪：144 指的是双裸片封装下的 <code>72 &times; 2</code> 颗计算裸片，软件可见的逻辑 GPU 仍是 <strong>72 颗（Vera Rubin NVL72）</strong>，每颗 <code>288 GB</code> HBM4，整柜总计 <code>20.7 TB</code> 而非 <code>41.4 TB</code>。</li>',
    '    <li><strong>误区 4：“芯片峰值算力翻倍，单用户在线 Decode 吐字速度就会跟着翻倍。”</strong> 证伪：<code>batch = 1</code> Decode 的算术强度仅 <code>1.0–3.6 FLOPs/Byte</code>，处于屋顶线左侧带宽区。单用户延迟由 <strong>HBM 带宽 <code>&beta;</code></strong> 而非算力 <code>&Pi;</code> 决定——这就是 H200 算力与 H100 持平却提速 <code>1.43&times;</code>、而 GB300 NVFP4 算力比 GB200 高 <code>1.5&times;</code> 却在低批 Decode 延迟上基本打平的原因。</li>',
    '    <li><strong>误区 5：“实测比理论带宽下界慢了 3 倍，肯定是矩阵乘法算子写得太慢。”</strong> 证伪：在开篇 8B 归因案例中，<code>26.5 ms</code> 与 <code>8.62 ms</code> 之间 <code>17.88 ms</code> 的差距里，有 <code>15.8 ms</code>（<strong><code>88.4%</code></strong>）来自主机侧日志同步与 Kernel Launch 气泡，纯 GPU 执行早已达到 <code>10.7 ms</code>（MBU <code>80.6%</code>）。不做两步归因就重写 CUDA Kernel 很容易走弯路。</li>',
    '  </ul>',
    '</div>',

    '<h2 id="a1-wrapup">七、本章速查、小结、思考题与参考文献</h2>',
    '<h3 id="a1-cheatsheet">1. 本章关键硬件与屋顶线速查表</h3>',
    '<div class="cheatsheet-box">',
    '  <div class="data-table-wrap">',
    '    <table class="cheatsheet-table">',
    '      <thead>',
    '        <tr><th scope="col">核心概念 / 指标</th><th scope="col">精确公式或 2026 基准值</th><th scope="col">一线工程判定阈值</th></tr>',
    '      </thead>',
    '      <tbody>',
    '        <tr><td><strong>GB vs GiB 红线</strong></td><td><code>1 GiB = 1.07374 GB</code>（<code>+7.37%</code>）</td><td>Llama-3 70B BF16 = <code>141.11 GB</code> = <code>131.42 GiB</code>；预留 <code>10–15%</code> 安全垫</td></tr>',
    '        <tr><td><strong>Dense 拐点 <code>I*</code></strong></td><td><code>I* = &Pi;_dense / &beta;</code></td><td>H200 BF16 <code>206.1</code> · H100 FP8 <code>590.7</code> · Rubin FP8 <code>911.5</code> · Rubin FP4 <code>1,822.9</code> · GB300 FP4 <code>1,875.0</code></td></tr>',
    '        <tr><td><strong>扫盘率 <code>S_sweep</code></strong></td><td><code>S_sweep = &beta; / M_cap</code></td><td>H100 <code>41.9/s</code> · GB300 低谷 <code>28.7/s</code> · Vera Rubin 升至 <strong><code>66.7/s</code></strong></td></tr>',
    '        <tr><td><strong>Vera Rubin 修订规格</strong></td><td><code>SM107</code> (cc 10.7) · <code>288 GB</code> HBM4 · <code>19.2 TB/s</code> · <code>3.0 TB/s</code> NL6</td><td>Dense <code>4/17.5/35 P</code> vs Sparse <code>50 P</code>（<code>1.43&times;</code>）；<code>576</code> 列 TMEM / <code>327 KiB</code> SMEM / <code>4&times;</code> BF16 <code>exp2</code>；CUDA 13.4+ CDMM；<code>227/187/156 kW</code>（GB300 为 <code>SM103</code>，MI455X 为 <code>CDNA 5 / gfx1250</code>）</td></tr>',
    '        <tr><td><strong>互联带宽落差</strong></td><td>HBM4 <code>19.2T</code> : NL6 <code>1.5T</code> : IB XDR <code>0.1T</code></td><td>每跨一级衰减 <code>~12–15&times;</code>；TP/高频 EP 严禁跨出 Scale-Up 一致域</td></tr>',
    '        <tr><td><strong>两步差异归因</strong></td><td>先核模型漏项 &rarr; 再用 CUDA Event 剥主机开销</td><td><code>T_real / T_lower &gt; 1.35</code> 时优先抓 <code>nsys</code> 气泡而非重写算子</td></tr>',
    '      </tbody>',
    '    </table>',
    '  </div>',
    '</div>',

    '<div class="chapter-summary">',
    '  <h3 id="a1-summary">2. 本章小结</h3>',
    '  <ul>',
    '    <li>现代 AI 系统的绝大多数设计权衡都源自<strong>数据搬移成本</strong>：把“搬什么、搬多少、搬几次、经过哪里、谁等它”对应到硬件计数器，就能在申请集群前或线上排障时迅速锁定瓶颈。</li>',
    '    <li>从 H100、GB300（<code>SM103</code>）到 <strong>Vera Rubin NVL72（<code>SM107</code>）</strong>，硅片面积和功耗约束一方面把稠密 NVFP4 算力推至 <code>35 PFLOPS</code>（稀疏加速比收缩至 <code>1.33&times;/1.43&times;</code>），另一方面促使硬件以 HBM4（<code>19.2 TB/s</code>、扫盘率 <code>66.7/s</code>）、<code>576</code> 列 TMEM / <code>327 KiB</code> SMEM、<code>4&times;</code> BF16 <code>exp2</code>、CUDA 13.4 CDMM 与 CFT Counted Writes 补齐非对称短板。</li>',
    '    <li>坚持 <strong>Dense 稠密算力</strong>与 <strong>GB/GiB 统一进制</strong>，熟练使用屋顶线物理下界与两步差异归因法，是后续学习 <a class="cross-link" href="#a2">A2 算子内核</a>、<a class="cross-link" href="#a3">A3 推理引擎</a> 与 <a class="cross-link" href="#a5">A5 集群网络</a> 的共同基础。</li>',
    '  </ul>',
    '</div>',

    '<h3 id="a1-questions">3. 思考题</h3>',
    '<div class="thought-questions">',
    '  <ol>',
    '    <li><span class="badge-diff">★☆☆</span> 一台 8&times;H100 SXM 节点（总标称 <code>640 GB</code> HBM3）部署 FP8 精度的 DeepSeek-V3（主模型 <code>671B</code> + <code>14B</code> MTP = <code>685B</code> safetensors，含少量 BF16 保留层与缩放因子共约 <code>688.6 GB</code>）。请按十进制与二进制双重口径核证：单机 8&times;H100 能否装下？换成 8&times;H200（<code>141 GB/卡</code>）后，在不做 CPU Offload 的前提下，还能留出多少 GB 显存给 KV Cache？',
    '      <details><summary>展开参考思路</summary><p>按十进制：8&times;H100 总计 <code>640 GB &lt; 688.6 GB</code>，直接装不下；换算成二进制，<code>688.6 GB &approx; 641.3 GiB</code>，而 8&times;80 GB 实际可用仅 <code>596.0 GiB</code>，差额更明显。若换为 8&times;H200，总显存 <code>1,128 GB</code>（<code>1,050.5 GiB</code>），扣除 <code>688.6 GB</code> 权重及约 <code>12–15%</code>（<code>135–169 GB</code>）框架激活安全垫后，仍净余 <strong><code>270–304 GB</code></strong> 供 MLA KV Cache 使用——这是 8&times;H200 成为单机部署完整 FP8 DeepSeek-V3 常见配置的物理原因。</p></details>',
    '    </li>',
    '    <li><span class="badge-diff">★★☆</span> 比较单张 GB300 NVL72 GPU（<code>279 GB</code>，<code>8.0 TB/s</code>，NVFP4 <code>15,000 T</code>）与单张 Vera Rubin NVL72 GPU（<code>288 GB</code>，<code>19.2 TB/s</code>，NVFP4 <code>35,000 T</code>）运行 Llama-3 70B NVFP4 权重（<code>39.69 GB</code>）在 <code>S = 1,024</code>、<code>B = 1</code> 与 <code>B = 256</code> 时的延迟下界差异，并解释为什么两张卡的 NVFP4 拐点非常接近（<code>1,875.0</code> vs <code>1,822.9</code>），实际吞吐却拉开 <code>2.4&times;</code> 以上差距？',
    '      <details><summary>展开参考思路</summary><p><code>S = 1,024</code> 时，<code>B = 1</code> 总读取 <code>39.78 GB</code>，<code>B = 256</code> 总读取 <code>63.85 GB</code>（算术强度 <code>576.6</code>），两种并发下两张卡均处于带宽受限区。GB300 下界为 <code>4.97 ms</code>（<code>B=1</code>）与 <code>7.98 ms</code>（<code>B=256</code>），而 Vera Rubin 凭借 <code>2.40&times;</code> HBM4 带宽（<code>19.2 / 8.0</code>）把下界压低至 <strong><code>2.07 ms</code></strong> 与 <strong><code>3.33 ms</code></strong>。两卡拐点 <code>I* = &Pi;/&beta;</code> 几乎相等，是因为 Rubin 的 NVFP4 算力（<code>2.33&times;</code>）与 HBM4 带宽（<code>2.40&times;</code>）近似等比例放大：整体屋顶线抬升了约 <code>2.4&times;</code>，同时没有把对大批量并发的要求推得更高。</p></details>',
    '    </li>',
    '    <li><span class="badge-diff">★★☆</span> 结合正文 <code>1&times; H200 FP8</code> 运行 Llama-3 70B 的案例：为什么 <code>B = 256, S = 256</code> 时已经进入算力受限区（<code>I = 446.5 &gt; 412.3</code>），而仅仅把上下文长度拉长到 <code>S = 1,024</code>，同一张卡就重新掉回了带宽受限区（<code>I = 324.3 &lt; 412.3</code>）？从公式角度指出哪些架构创新能缓解这种现象？',
    '      <details><summary>展开参考思路</summary><p>注意力核读取 KV Cache 的算术强度仅与头数比 <code>n_h / n_kv</code> 有关（Llama-3 70B 为 GQA-8，FP8 KV 下每读 1 字节 KV 只做约 <code>16</code> 次浮点运算，远低于 <code>412.3</code>）。当 <code>S</code> 从 256 增至 1,024，KV 读取从 <code>10.74 GB</code> 增至 <code>42.95 GB</code>，在总流量 <code>R = W + KV</code> 中占比由 <code>13.2%</code> 升至 <code>37.8%</code>，把全层平均算术强度拉低至拐点下方。应对思路有三条：减小每 Token KV 字节（如 DeepSeek MLA、Gemma 5:1 SWA、Kimi KDA，见 <a class="cross-link" href="#a3/a3-kv-math">A3 KV 账本</a>）、对 KV 做 FP8/NVFP4 量化，以及采用 PD 分离为 Decode 集群配置更高的带宽与容量配比（见 <a class="cross-link" href="#a4">A4</a>）。</p></details>',
    '    </li>',
    '    <li><span class="badge-diff">★★★</span> 假如你的 64 卡推理集群上线后观测到 MFU 仅 <code>6%</code>、MBU 仅 <code>22%</code>，团队里有人主张立刻重写 FP8 GEMM 汇编内核，有人主张升级 800G 网卡。请严格按照两步差异归因法设计一套耗时不超过 30 分钟的诊断实验，用量化证据决定真正该投研发资源的环节。',
    '      <details><summary>展开参考思路</summary><p>步骤 1（5 分钟，零 GPU 账本核对）：按实测 <code>(B, S)</code> 代入 <code>roofline_ledger.py</code> 补齐完整物理项，检查是否漏算长序列 KV 流量、TP/EP 跨卡通信流量以及 MoE 激活专家并集权重，得出真实 <code>T_lower</code> 并确认所处区间。步骤 2（10 分钟，主机/设备拆分）：用 <code>cuda_event_gap_probe.py</code> 与 <code>nsys</code> 抓取 3 个迭代步，定量对比墙钟时间、纯 GPU 时间与 <code>ncclDevKernel</code> 通信占比。若主机空白间隙占比 <code>&gt; 40%</code>，优先修 Python 同步与 Piecewise CUDA Graphs；若 NCCL 占比大且跨出 NVLink 域，优先调整并行拓扑而非更换网卡；只有当纯 GPU 单核时间仍远高于 <code>T_lower</code> 时，才进入 <a class="cross-link" href="#a2">A2</a> 做算子重写。</p></details>',
    '    </li>',
    '  </ol>',
    '</div>',

    '<h3 id="a1-refs">4. 参考文献</h3>',
    '<ol class="ref-list">',
    '  <li><span class="ref-venue">Open Book 2026</span> <strong>李博杰 (Bojie Li)</strong>. 《深入理解 AI Infra：量化分析与系统设计》（数据搬移五问、物理下界、两步差异归因法与零 GPU 静态估算器）. <a href="https://github.com/bojieli/ai-infra-book" target="_blank" rel="noopener noreferrer">github.com/bojieli/ai-infra-book</a> · <a href="https://bojieli.github.io/ai-infra-book/" target="_blank" rel="noopener noreferrer">在线阅读</a></li>',
    '  <li><span class="ref-venue">CACM 2009</span> <strong>Samuel Williams, Andrew Waterman, David Patterson</strong>. <em>Roofline: An Insightful Visual Performance Model for Multicore Architectures</em>. Communications of the ACM, 52(4), 65–76 — 屋顶线模型与算术强度拐点奠基文献。</li>',
    '  <li><span class="ref-venue">NVIDIA Spec Oct–Dec 2026</span> <strong>NVIDIA</strong>. <em>NVIDIA Vera Rubin NVL72 Official Product Specification &amp; Oct 2026 Revised Datasheet</em>（<code>SM107</code>、288 GB HBM4、19.2 TB/s 修订带宽、3.0 TB/s NVLink 6、Dense 4/17.5/35 P vs Sparse 50 P 及 227/187/156 kW 机柜功耗）· <em>AWS EC2 P7 UltraServers (Vera Rubin) GA (Dec 1, 2026)</em>. <a href="https://www.nvidia.com/en-us/data-center/vera-rubin-nvl72/" target="_blank" rel="noopener noreferrer">Vera Rubin NVL72 产品页</a> · <a href="https://dam-cdn.nvd.orangelogic.com/AssetLink/56p68o47y6f1yucpubl0ump1c0aif422.pdf" target="_blank" rel="noopener noreferrer">官方修订规格书 PDF</a> · <a href="https://blogs.nvidia.com/blog/aws-vera-rubin-general-availability-amazon-ec2-agentic-physical-ai/" target="_blank" rel="noopener noreferrer">AWS P7 GA 公告</a></li>',
    '  <li><span class="ref-venue">NVIDIA CUDA 13.4–13.5 · 2026</span> <strong>NVIDIA Documentation &amp; Developer Blog</strong>. <em>CUDA Tile IR Target Stability (<code>sm_100/103/107/110/120/121</code>)</em> (<a href="https://docs.nvidia.com/cuda/tile-ir/latest/sections/stability.html" target="_blank" rel="noopener noreferrer">Tile IR Stability</a>) · <em>CUDA Toolkit 13.4 (Rubin SM107, CDMM, MPS V3, CFT)</em> (<a href="https://developer.nvidia.com/blog/cuda-toolkit-13-4-adds-windows-on-arm-support-and-greater-control-over-shared-gpus/" target="_blank" rel="noopener noreferrer">CUDA 13.4 Blog</a> · <a href="https://docs.nvidia.com/cuda/cuda-features-archive/index.html" target="_blank" rel="noopener noreferrer">CUDA Features Archive</a>) · <em>cuDNN SM107 SDPA Backward (576 TMEM / 327 KiB SMEM)</em> (<a href="https://docs.nvidia.com/cudnn/operations/Attention/sdpa_bwd_sm107" target="_blank" rel="noopener noreferrer">cuDNN SM107 Docs</a>).</li>',
    '  <li><span class="ref-venue">NVIDIA Blog 2026</span> <strong>NVIDIA Developer Blog</strong>. <em>Inside NVIDIA Rubin GPU Architecture: Powering the Era of Agentic AI</em>（双裸片 NV-HBI、336B 晶体管、224 SM、2&times; K-dim、4&times; BF16 <code>exp2</code>、3-bit LUT 与 Counted Writes）. <a href="https://developer.nvidia.com/blog/inside-nvidia-rubin-gpu-architecture-powering-the-era-of-agentic-ai/" target="_blank" rel="noopener noreferrer">Rubin 架构解析博文</a></li>',
    '  <li><span class="ref-venue">NVIDIA Arch 2023–2025</span> <strong>NVIDIA</strong>. <em>NVIDIA Hopper &amp; Blackwell Technical Architecture</em>（H100 SXM、H200 SXM、HGX/DGX B200、GB200 NVL72 <code>SM100</code> 与 GB300 NVL72 <code>SM103</code> 官方架构与 Dense/2:4 Sparse 规格基准）。</li>',
    '  <li><span class="ref-venue">NVIDIA Blog 2025</span> <strong>NVIDIA Developer Blog</strong>. <em>Introducing NVFP4 for Efficient and Accurate Low-Precision Inference</em>（16 元素 FP8+FP32 两级微缩放 <code>0.5625 B/param</code> 硬件格式）. <a href="https://developer.nvidia.com/blog/introducing-nvfp4-for-efficient-and-accurate-low-precision-inference/" target="_blank" rel="noopener noreferrer">NVFP4 技术博客</a></li>',
    '  <li><span class="ref-venue">arXiv 2025</span> <strong>NVIDIA Research</strong>. <em>Pretraining Large Language Models with NVFP4</em>（2D 块缩放、RHT 与随机舍入的硅片低精度算力需求实证）. <a href="https://arxiv.org/abs/2509.25149" target="_blank" rel="noopener noreferrer">arXiv:2509.25149</a></li>',
    '  <li><span class="ref-venue">arXiv 2024</span> <strong>DeepSeek-AI</strong>. <em>DeepSeek-V3 Technical Report</em>（671B/685B FP8 显存账本与 H800 NVLink/IB 带宽比协同设计实证）. <a href="https://arxiv.org/abs/2412.19437" target="_blank" rel="noopener noreferrer">arXiv:2412.19437</a></li>',
    '  <li><span class="ref-venue">arXiv 2024</span> <strong>Meta Llama Team</strong>. <em>The Llama 3 Herd of Models</em>（Llama-3 70B <code>70.55B</code> 几何参数与 16,384&times;H100 集群硬件约束基线）. <a href="https://arxiv.org/abs/2407.21783" target="_blank" rel="noopener noreferrer">arXiv:2407.21783</a></li>',
    '  <li><span class="ref-venue">MLSys 2026</span> <strong>Ted Zadouri et al. (Tri Dao, senior author)</strong>. <em>FlashAttention-4: Algorithm and Kernel Pipelining Co-Design for Asymmetric Hardware Scaling</em>（实证 Blackwell SM100 非对称 SFU 瓶颈，直接印证 Rubin 4&times; <code>exp2</code> 回调）. <a href="https://arxiv.org/abs/2603.05451" target="_blank" rel="noopener noreferrer">arXiv:2603.05451</a></li>',
    '  <li><span class="ref-venue">arXiv / UEC / UALink 2025–2026</span> <strong>Zhiyi Hu et al.</strong> <em>Demystifying NCCL</em> (<a href="https://arxiv.org/abs/2507.04786" target="_blank" rel="noopener noreferrer">arXiv:2507.04786</a>), <strong>Ultra Ethernet Consortium</strong> <em>UEC Spec 1.0 &amp; 1.1</em> (<a href="https://ultraethernet.org/wp-content/uploads/sites/20/2025/06/UE-Specification-6.11.25.pdf" target="_blank" rel="noopener noreferrer">Spec 1.0 PDF</a> · <a href="https://ultraethernet.org/ultra-ethernet-consortium-releases-specification-1-1-advancing-ai-and-hpc-networking/" target="_blank" rel="noopener noreferrer">Spec 1.1 发布</a>) &amp; <strong>UALink Consortium</strong> (<a href="https://ualinkconsortium.org/" target="_blank" rel="noopener noreferrer">ualinkconsortium.org</a>) — 异构机柜 Scale-Up / Scale-Out 物理边界延伸阅读。</li>',
    '  <li><span class="ref-venue">AMD Spec Jul–Dec 2026</span> <strong>AMD</strong>. <em>AMD Instinct MI455X (<code>CDNA 5 / gfx1250</code>) GPUs &amp; AMD Helios Rackscale Solution</em>（432 GB HBM4、23.3 TB/s、Dense 5P BF16 / 20.1P FP8 / 40.3P OCP MXFP4、UALoE 3.6 TB/s 双向 / 260 TB/s 整柜）. <a href="https://www.amd.com/en/products/accelerators/instinct/mi400/mi455x.html" target="_blank" rel="noopener noreferrer">MI455X 官方规格</a> · <a href="https://www.amd.com/en/products/rackscale-solutions/helios.html" target="_blank" rel="noopener noreferrer">AMD Helios 机柜页</a> · <a href="https://rocm.docs.amd.com/en/latest/release/versions.html" target="_blank" rel="noopener noreferrer">ROCm 10.2 Release</a></li>',
    '  <li><span class="ref-venue">Google / AWS / NVIDIA 2026</span> <strong>Google Cloud</strong> <em>TPU7x (Ironwood) Architecture</em>（GA 2026-03-31，192 GiB / 7.38 TB/s，双芯粒 2 设备暴露，<a href="https://docs.cloud.google.com/tpu/docs/tpu7x" target="_blank" rel="noopener noreferrer">TPU7x 官方文档</a>）· <strong>AWS re:Invent Dec 2026</strong> <em>Trainium3 UltraServer, Trainium3SR SRAM Decode &amp; Trainium4</em>（<a href="https://www.aboutamazon.com/news/aws/aws-trainium3sr-ai-inference-chip" target="_blank" rel="noopener noreferrer">Trainium3SR/4 官方发布</a> · <a href="https://aws.amazon.com/blogs/physical-ai/physical-ai-at-aws-reinvent-2026-the-recap/" target="_blank" rel="noopener noreferrer">AWS Blog Dec 2026</a>）· <strong>NVIDIA Groq 3 LPX</strong>（<a href="https://developer.nvidia.com/blog/inside-nvidia-groq-3-lpx-the-low-latency-inference-accelerator-for-the-nvidia-vera-rubin-platform/" target="_blank" rel="noopener noreferrer">Groq 3 LPX 架构博客</a>）。</li>',
    '  <li><span class="ref-venue">vLLM Dec 2026</span> <strong>NVIDIA / Inferact / vLLM &amp; Ascend Teams</strong>. <em>Optimizing Kimi K3.1 Pro on NVIDIA Vera Rubin (Up to 8&times; GB300 &amp; Dual-Die 18 vs 13 TB/s Locality)</em> (<a href="https://vllm.ai/blog/2026-12-10-kimi-k31-pro-vera-rubin" target="_blank" rel="noopener noreferrer">2026-12-10 Post</a>) &amp; <em>Serving DeepSeek-V4.1-Flash on Atlas 950 SuperPoD with vLLM Ascend</em> (<a href="https://vllm.ai/blog/2026-12-14-atlas-950-superpod-deepseek-v41-flash" target="_blank" rel="noopener noreferrer">2026-12-14 Post</a>).</li>',
    '</ol>'
  ].join('\n');


  /* ------------------------------------------------------------------------
     Chapter A2: GPU 算子编程、编译栈与前沿注意力/GEMM 内核
     (GPU Kernels, Compiler Stack & Frontier Attention/GEMM)
     ------------------------------------------------------------------------ */
  var a2Html = [
    '<div class="reading-guide">',
    '  <p class="reading-guide-title">阅读指引 · 本章定位与前置知识</p>',
    '  <ul>',
    '    <li><strong>适用角色</strong>：AI Infra / 系统工程师、Kernel / 编译器工程师（核心精读）；算法与架构工程师重点研读第二、四节以理解硬件友好算子设计。</li>',
    '    <li><strong>前置知识</strong>：已掌握 <a class="cross-link" href="#a1">A1</a> 屋顶线模型、五级存储带宽瀑布与非对称缩放规律，熟悉 PyTorch 张量语义及基础 Python / C++ 编程。</li>',
    '    <li><strong>本章主线</strong>：先从 SIMT 合并访存、32-Bank 共享内存 XOR Swizzle、Hopper TMA/WGMMA 与 Blackwell <code>tcgen05.mma</code> / <code>256 KB</code> TMEM 建立微架构直觉。随后推导 FlashAttention-1 到 <strong>FlashAttention-4（MLSys 2026）</strong> 的演进逻辑、反向 <code>D_i</code> 恒等式、Split-KV FlashDecoding 占用率公式与 FlashMLA / DeepGEMM 专用核。最后横向对比 <strong>Triton / PyTorch Helion / TileLang / Gluon / CuTe-DSL / FlexAttention + FA-4</strong> 编译栈，并分析如何用 <strong>Piecewise CUDA Graphs</strong> 与 <strong>CUDA PDL（Programmatic Dependent Launch）</strong> 消除运行时发射气泡。</li>',
    '  </ul>',
    '</div>',

    '<details class="optional-primer">',
    '  <summary><span>首次手写 GPU 算子？先爬完三阶入门阶梯（vector_add &rarr; fused_softmax &rarr; tiled GEMM）再进 FA-4 / PDL</span><span class="primer-badge">前置补课 · 算子三阶梯</span></summary>',
    '  <div class="optional-primer-body">',
    '    <p>从 PyTorch 跨到 FlashAttention-4 与 CUDA PDL 跨度较大。如果你尚未手写过 Triton 或 CUDA 内核，建议先在 <a class="cross-link" href="#f3">F3 · GPU 与 Triton 入门实战</a> 跑通前两个基础核，再结合以下三步进阶路径阅读本章：</p>',
    '    <ol>',
    '      <li><strong>第一阶 · <code>vector_add</code>（地址偏移与边界掩码）</strong>：理解 <code>pid = tl.program_id(0)</code> 如何把大数组切成固定块 <code>BLOCK_SIZE</code>、用 <code>offs = pid * BLOCK + tl.arange(0, BLOCK)</code> 生成连续合并访存坐标，并用 <code>mask = offs &lt; N</code> 防止尾部越界写坏显存。</li>',
    '      <li><strong>第二阶 · <code>fused_softmax</code>（片上 SRAM 融合减少往返）</strong>：PyTorch Eager 执行 Softmax 要把整行读写 HBM 三遍（求 <code>max</code>、算 <code>exp</code>、除 <code>sum</code>）。融合核一次 <code>tl.load</code> 把整行载入片上 SRAM，完成全部规约后只写回 1 次 HBM，这正是 <strong>Online Softmax 与 FlashAttention</strong> 的前身（见第四节前的入门示例）。</li>',
    '      <li><strong>第三阶 · <code>tiled GEMM</code>（二维分块与 K 维累加）</strong>：把 <code>[M, K] &times; [K, N]</code> 切为 <code>BM &times; BN</code> 输出块，沿 <code>K</code> 维以步长 <code>BK</code> 循环将 <code>A_tile / B_tile</code> 载入共享内存反复复用，并累加进 FP32 累加器 <code>acc</code>。理解这一步后，就能直接看懂 32-Bank XOR Swizzle、TMA 软件流水与 Blackwell TMEM 的设计动机。</li>',
    '    </ol>',
    '  </div>',
    '</details>',

    '<div class="problem-opener">',
    '  <p class="problem-opener-label">OPENING ENGINEERING PUZZLE · 算子与微架构的三次正面碰撞</p>',
    '  <p>从 <a class="cross-link" href="#a1">A1</a> 算出屋顶线物理下界之后，真正在 GPU 算子层逼近硬件上限时，往往会连续遇到三个反直觉的瓶颈：</p>',
    '  <p><strong>碰撞一（单层 274.88 GB 的中间矩阵开销）：</strong>按教科书公式用 PyTorch 直接写标准注意力 <code>softmax(QKᵀ / √d) · V</code>，处理一条 <code>N = 32,768</code>、<code>n_h = 64</code> 头、<code>d = 128</code> 的 BF16 序列。虽然 <code>Q, K, V, O</code> 四个张量各自仅占 <code>536.87 MB</code>（<code>512.00 MiB</code>），但中间物化的分数矩阵 <code>S</code> 与概率矩阵 <code>P</code> 仅单层就会占用 <code>2 &times; 64 &times; 32,768&sup2; &times; 2 B = 274.88 GB</code>（<code>256.00 GiB</code>），是单张 80 GB H100 显存的 <code>3.4&times;</code>。</p>',
    '  <p><strong>碰撞二（B200 算力增至 2.27×，旧版内核利用率却明显下滑）：</strong>把在 Hopper H100 上跑出 <code>740 TFLOPS</code> 的 FlashAttention-3 原样迁到 Blackwell B200 后，利用率反而大幅下降。B200 的 BF16 稠密矩阵算力增至 H100 的 <code>2.27&times;</code>（<code>2,250 TFLOPS</code>），但执行指数运算的特殊函数单元（SFU <code>MUFU.EX2</code>）与 SMEM 带宽几乎没有同步增长。结果 Softmax 成为整条流水线的瓶颈，Tensor Core 大量时间在等待指数结果。</p>',
    '  <p><strong>碰撞三（B=1 长上下文解码使超九成 SM 空闲）：</strong>即便换上成熟的 FlashAttention 内核，在 Llama-3 70B（<code>n_kv = 8</code>）上运行单请求 <code>B = 1</code> 长序列解码时，若仅按 <code>(B, n_kv)</code> 分配线程块，全卡只启动 8 个 CTA。在 132 SM 的 H100 上 SM 占用率仅 <strong><code>6.1%</code></strong>，在 148 SM 的 B200 上仅 <strong><code>5.4%</code></strong>，在 224 SM 的 Vera Rubin 上只有 <strong><code>3.6%</code></strong>。算子工程的核心工作，就是通过片上数据布局、异构管线编排与运行时发射协议依次解开这三道约束。</p>',
    '</div>',

    '<h2 id="a2-gpu-hierarchy">一、GPU 微架构执行模型、32-Bank XOR Swizzle 与 TMEM</h2>',
    '<p>要写出逼近屋顶线的内核，不能把 GPU 当成抽象的“超大 SIMD 加速器”，而需要理解单个流多处理器（SM，如 H100 含 <code>132</code> SM、B200 含 <code>148</code> SM、Vera Rubin 含 <code>224</code> SM）内部的线程调度器、片上内存体（Bank）和异步搬运引擎是如何配合运转的。</p>',

    '<h3 id="a2-simt-coalescing">1. SIMT Warp 执行与全局合并访存（Global Memory Coalescing）</h3>',
    '<p>CUDA 编程模型中的线程块（CTA / Thread Block）被调度到单个 SM 上常驻，每 <strong>32 个连续线程组成一个 Warp</strong> 在单指令多线程（SIMT）流水线上锁步发射。当一个 Warp 的 32 条线程同时执行全局 HBM 加载指令（如 <code>LDG.E.128</code>）时，内存控制器不会发出 32 次独立请求，而是按 <strong><code>32 B</code> 扇区（Sector）和 <code>128 B</code> 缓存行（Cache Line）</strong>合并地址。如果 32 个线程读取连续 <code>128 B</code>（32 个 FP32）或 <code>512 B</code>（32 个 <code>float4</code>），硬件只需极少数满载扇区事务即可一次取回；反之，若步长（Stride）不对齐或按列跨步读行主序矩阵，每个线程各拉一条 <code>32 B</code> 扇区却只用其中 <code>2–4 B</code>，会白白浪费 <strong><code>75–93.75%</code></strong> 的 HBM 有效带宽。</p>',
    '<p>每个 SM 内部通常包含 4 个 Warp 调度器（Warp Scheduler），依靠在就绪 Warp 之间做零周期切换来隐藏 HBM（<code>400–600</code> 周期）与片上算术（<code>4–20</code> 周期）延迟。如果单线程占用过多通用寄存器（每 SM 寄存器总量硬上限为 <code>256 KB = 65,536 &times; 32-bit</code>），能同时驻留的活跃 Warp 数（Occupancy）就会急剧下降，甚至迫使编译器把溢出变量写入位于 HBM 的本地内存（<strong>Register Spill</strong>），将算力受限核拖慢成显存带宽瓶颈。</p>',
    '<p><strong>高线程占用率（Occupancy）并非永远最快：</strong>早期 CUDA 优化教程常强调拉高 Occupancy 以掩盖访存延迟；但在 Hopper 和 Blackwell 上，FlashAttention-3/4 与高性能 CUTLASS GEMM 往往故意只让每个 SM 常驻 <strong><code>1–2</code> 个大型 CTA</strong>，却能跑到 <code>70–85%</code> 硬件峰值。这源于 Vasily Volkov 提出的 <strong>ILP（指令级并行）与 TLP（线程级并行）权衡</strong>：每个大 CTA 独享整块 <code>228 KB</code> SMEM（支撑 3–4 级 TMA 环形预取）与 <code>256 KB</code> TMEM，并在单个 Warp 内连续发射多条无依赖的异步 <code>tcgen05.mma</code> / <code>WGMMA</code> 指令。大尺寸分块直接拉高了算术强度与片上数据复用，不再需要堆叠大量互相争抢 SMEM 和寄存器的小 CTA。</p>',

    '<h3 id="a2-smem-swizzle">2. 共享内存 32-Bank 冲突与 XOR Swizzle 精确双射证明</h3>',
    '<p>片上共享内存（SMEM，Hopper/Blackwell 每 SM 最高 <code>228 KB</code>）之所以能提供约 <code>19–33 TB/s</code> 的聚合带宽，是因为硬件将其划分为 <strong>32 个宽度为 4 字节（32-bit）的独立存储体（Bank）</strong>。字节地址 <code>addr</code> 映射到 <code>bank = (addr / 4) mod 32</code>，每行恰好 <code>32 &times; 4 B = 128 B</code>。同一周期内，只要一个 Warp 的 32 条线程访问 32 个不同 Bank（或读取相同地址广播），就能 1 周期返回；若 <code>k</code> 条线程落在同一 Bank 的不同地址，硬件只能串行拆成 <code>k</code> 个周期（<strong>k-way Bank Conflict</strong>），最坏的 32 路冲突会让片上吞吐降至 <strong><code>1/32</code></strong>。</p>',
    '<p>在 GEMM 和 FlashAttention 中，矩阵指令（如 <code>ldmatrix</code> 或 WGMMA 描述符）常以 <code>16 B</code>（8 个 BF16 元素，跨连续 4 个 Bank）为最小访存块（Chunk），每条 <code>128 B</code> 的 SMEM 行恰好放 <code>8</code> 个 Chunk（列索引 <code>col &isin; {0..7}</code>）。如果不做布局变换，第 <code>row</code> 行的第 <code>col</code> 块永远落在起始 Bank <code>4 &middot; col</code>：按行 TMA 写入时 8 个块零冲突，但转置读取 <code>Kᵀ</code>（同一列跨 8 行）时，8 个块全部落在相同的 4 个 Bank 上，立刻触发 <strong>8 路 Bank 冲突</strong>。</p>',
    '<p>现代内核（CuTe / CUTLASS / Triton / TileLang）解决该问题的标准做法是 <strong>XOR Swizzle</strong>：写入 SMEM 时把逻辑坐标 <code>(row, col)</code> 映射到物理列 <strong><code>swizzled_col = col ^ (row &amp; 7)</code></strong>（按位异或），起始 Bank 编号变为 <code>4 &times; (col ^ (row &amp; 7))</code>。由于异或运算在有限域上是严格双射（Bijection），下面这张 8&times;8 起始 Bank 映射表直接证明了<strong>任意一行与任意一列都恰好遍历 <code>{0, 4, 8, 12, 16, 20, 24, 28}</code> 全部 8 组 Bank，行冲突和列冲突均为 0</strong>：</p>',

    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr>',
    '        <th scope="col">行 row / 逻辑列 col</th>',
    '        <th scope="col" class="num">col=0</th>',
    '        <th scope="col" class="num">col=1</th>',
    '        <th scope="col" class="num">col=2</th>',
    '        <th scope="col" class="num">col=3</th>',
    '        <th scope="col" class="num">col=4</th>',
    '        <th scope="col" class="num">col=5</th>',
    '        <th scope="col" class="num">col=6</th>',
    '        <th scope="col" class="num">col=7</th>',
    '        <th scope="col">行冲突审计</th>',
    '      </tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>row = 0</strong> (<code>^ 0</code>)</td><td class="num"><code>0</code></td><td class="num"><code>4</code></td><td class="num"><code>8</code></td><td class="num"><code>12</code></td><td class="num"><code>16</code></td><td class="num"><code>20</code></td><td class="num"><code>24</code></td><td class="num"><code>28</code></td><td>8/8 唯一（0 冲突）</td></tr>',
    '      <tr><td><strong>row = 1</strong> (<code>^ 1</code>)</td><td class="num"><code>4</code></td><td class="num"><code>0</code></td><td class="num"><code>12</code></td><td class="num"><code>8</code></td><td class="num"><code>20</code></td><td class="num"><code>16</code></td><td class="num"><code>28</code></td><td class="num"><code>24</code></td><td>8/8 唯一（0 冲突）</td></tr>',
    '      <tr><td><strong>row = 2</strong> (<code>^ 2</code>)</td><td class="num"><code>8</code></td><td class="num"><code>12</code></td><td class="num"><code>0</code></td><td class="num"><code>4</code></td><td class="num"><code>24</code></td><td class="num"><code>28</code></td><td class="num"><code>16</code></td><td class="num"><code>20</code></td><td>8/8 唯一（0 冲突）</td></tr>',
    '      <tr><td><strong>row = 3</strong> (<code>^ 3</code>)</td><td class="num"><code>12</code></td><td class="num"><code>8</code></td><td class="num"><code>4</code></td><td class="num"><code>0</code></td><td class="num"><code>28</code></td><td class="num"><code>24</code></td><td class="num"><code>20</code></td><td class="num"><code>16</code></td><td>8/8 唯一（0 冲突）</td></tr>',
    '      <tr><td><strong>row = 4</strong> (<code>^ 4</code>)</td><td class="num"><code>16</code></td><td class="num"><code>20</code></td><td class="num"><code>24</code></td><td class="num"><code>28</code></td><td class="num"><code>0</code></td><td class="num"><code>4</code></td><td class="num"><code>8</code></td><td class="num"><code>12</code></td><td>8/8 唯一（0 冲突）</td></tr>',
    '      <tr><td><strong>row = 5</strong> (<code>^ 5</code>)</td><td class="num"><code>20</code></td><td class="num"><code>16</code></td><td class="num"><code>28</code></td><td class="num"><code>24</code></td><td class="num"><code>4</code></td><td class="num"><code>0</code></td><td class="num"><code>12</code></td><td class="num"><code>8</code></td><td>8/8 唯一（0 冲突）</td></tr>',
    '      <tr><td><strong>row = 6</strong> (<code>^ 6</code>)</td><td class="num"><code>24</code></td><td class="num"><code>28</code></td><td class="num"><code>16</code></td><td class="num"><code>20</code></td><td class="num"><code>8</code></td><td class="num"><code>12</code></td><td class="num"><code>0</code></td><td class="num"><code>4</code></td><td>8/8 唯一（0 冲突）</td></tr>',
    '      <tr><td><strong>row = 7</strong> (<code>^ 7</code>)</td><td class="num"><code>28</code></td><td class="num"><code>24</code></td><td class="num"><code>20</code></td><td class="num"><code>16</code></td><td class="num"><code>12</code></td><td class="num"><code>8</code></td><td class="num"><code>4</code></td><td class="num"><code>0</code></td><td>8/8 唯一（0 冲突）</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',
    '<p class="table-note">纵向验证任意一列（例如 <code>col = 0</code> 为 <code>{0,4,8,12,16,20,24,28}</code>，<code>col = 3</code> 为 <code>{12,8,4,0,28,24,20,16}</code>），同样全部覆盖 8 组互不重叠的 4-Bank 通道，硬件 TMA 引擎在从 HBM 写入 SMEM 时甚至可由硬件直接完成 128B Swizzle 重排，实现零额外指令成本的双向无冲突访存。</p>',

    '<h3 id="a2-tma-tmem">3. Hopper SM90（TMA + WGMMA）到 Blackwell SM100（tcgen05.mma + 256 KB TMEM）</h3>',
    '<p>从 Ampere（SM80）、Hopper（SM90）到 Blackwell（SM100），GPU 算子编程模型逐步走向全面异步硬件化：</p>',
    '<ul>',
    '  <li><strong>Hopper SM90 · TMA + WGMMA + Warp Specialization</strong>：早期 <code>cp.async</code> 仍需所有线程逐个算地址与边界掩码，消耗大量寄存器和地址单元。Hopper 引入硬件 <strong>TMA（Tensor Memory Accelerator）</strong>，仅需单个 Warp 的一条线程发射描述符，硬件便异步把整块多维张量（含 Swizzle 与边界填零）从 HBM 搬入 SMEM，并自动触发 <code>mbarrier</code> 完成信号。配合跨 4 个 Warp（128 线程）的异步 <strong>WGMMA（Warpgroup Matrix Multiply-Accumulate）</strong>，内核开始采用 <strong>Warp Specialization（角色分工）</strong>：少数 Producer Warp 专职预取数据，其余 Consumer Warp 专职执行 MMA 与 Softmax，减少全线程同步等待。</li>',
    '  <li><strong>Blackwell SM100 · <code>tcgen05.mma</code> + 每 SM <code>256 KB</code> TMEM + 2-CTA Cluster</strong>：Hopper 的局限在于大型 WGMMA 累加器必须占用 SM 内 <code>256 KB</code> 通用寄存器文件，挤压 Softmax 的寄存器空间。Blackwell SM100 在每个 SM 内增设独立的 <strong><code>256 KB</code> 片上 Tensor Memory（TMEM）</strong>（128 lanes &times; 512 columns &times; 32-bit），由单线程异步发射指令 <strong><code>tcgen05.mma</code></strong> 直接读写累加器，大幅释放通用寄存器。此外，Blackwell 支持 <strong>2-CTA Cluster 协作 MMA</strong>：同一个 Thread Block Cluster 内相邻两个 CTA 可经 Distributed Shared Memory 共享同一份 SMEM 中的 <code>K/V</code> 或权重分块，使 SMEM 读取流量和反向传播的全局 <code>dQ</code> 原子加次数直接减半。</li>',
    '</ul>',
    '<p><strong>持久化内核（Persistent Kernel）、多级环形流水与 L2 块重排：</strong>在 Hopper 与 Blackwell 上，FA-3、FA-4、DeepGEMM 与 CUTLASS 4.x 普遍放弃了“每个输出块起一个短命 CTA”的模式，改为 <strong>Persistent Kernel</strong>——全卡仅一次性启动与 SM 数量相等的常驻 CTA（H100 132 个、B200 148 个、Rubin 224 个），在内核循环中动态领取下一个输出分块 <code>(tile_m, tile_n)</code>。这一设计同时解决了三个问题：</p>',
    '<ul>',
    '  <li><strong>消除波次量化尾效应（Wave Quantization）</strong>：不再出现最后一批剩余分块不足 <code>N_SM</code> 个导致部分 SM 空转的现象。</li>',
    '  <li><strong>重叠写回与预取</strong>：前一个输出块的 Epilogue（写回 HBM）与下一个输出块的 TMA Prologue（预取首批输入）在同一 CTA 内重叠，借助 <code>3–4</code> 级环形 SMEM 缓冲和配对 <code>mbarrier</code>（<code>full_barrier</code> / <code>empty_barrier</code>）保持流水线满载。</li>',
    '  <li><strong>L2 缓存块重排（L2 Swizzle）</strong>：按宽带条带或希尔伯特曲线顺序分配分块，让同时活跃的多个 SM 尽量复用 L2 Cache 中的同一批权重列或 <code>K, V</code> 块，将 L2 命中率提升至 <code>70–85%</code> 以上，减少 HBM 读取流量。</li>',
    '</ul>',

    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr><th scope="col">片上 / 片外存储层</th><th scope="col">典型容量（H100 / B200）</th><th scope="col" class="num">延迟量级</th><th scope="col" class="num">聚合带宽</th><th scope="col">算子微架构核心职责</th></tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>Register File</strong></td><td><code>256 KB / SM</code> (65,536 &times; 32b)</td><td class="num">~1 周期</td><td class="num">&gt; 100 TB/s</td><td>线程私有标量、Online Softmax 滚动统计量 <code>(m, l)</code> 与循环变量</td></tr>',
    '      <tr><td><strong>TMEM (SM100 新增)</strong></td><td><code>256 KB / SM</code> (Blackwell 独有)</td><td class="num">~几周期</td><td class="num">直连 MMA 阵列</td><td>专存 <code>tcgen05.mma</code> 累加器与 FA-4 反向中间块，根除 Register Spill</td></tr>',
    '      <tr><td><strong>SMEM / L1</strong></td><td>最高 <code>228 KB / SM</code> (32 Banks)</td><td class="num">~20–30 周期</td><td class="num">~19–33 TB/s</td><td>XOR Swizzle 分块暂存（Q/K/V）、TMA 多级环形缓冲与 2-CTA 共享</td></tr>',
    '      <tr><td><strong>L2 Cache</strong></td><td><code>50 MB</code> (H100) / <code>126 MB</code> (B200)</td><td class="num">~200 周期</td><td class="num">~12–20 TB/s</td><td>跨 SM 权重复用、Split-KV 归约暂存与全局原子加缓冲</td></tr>',
    '      <tr><td><strong>HBM3 / HBM3e / HBM4</strong></td><td><code>80–288 GB</code></td><td class="num">~400–600 周期</td><td class="num">3.35–19.2 TB/s</td><td>完整权重、KV Cache 与输入输出张量（算子优化的首要削减对象）</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',

    '<figure class="diagram-figure">',
    '  <div class="diagram-scroll">',
    '    <svg class="tech-diagram" viewBox="0 0 760 444" role="img" aria-label="图 A2-1：FlashAttention 片上 XOR Swizzle SMEM 与 TMEM 分块及 FA-3 到 FA-4 三类 Warp 异步流水线图">',
    '      <defs>',
    '        <marker id="a2-fig1-arrow-solid" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-ink)" />',
    '        </marker>',
    '        <marker id="a2-fig1-arrow-dashed" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-line)" />',
    '        </marker>',
    '      </defs>',
    '      <rect x="0" y="0" width="760" height="444" rx="6" fill="var(--diag-bg)" />',

    '      <!-- Top Band: HBM <-> SMEM (XOR Swizzle) + TMEM -->',
    '      <rect x="16" y="14" width="728" height="142" rx="8" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.5" />',
    '      <text x="32" y="38" fill="var(--diag-ink)" font-size="14" font-weight="700">片外 HBM（O(Nd) 显存）→ 片上 32-Bank XOR Swizzle SMEM + 256 KB TMEM 分块复用</text>',

    '      <rect x="32" y="52" width="196" height="88" rx="6" fill="var(--diag-bg)" stroke="var(--diag-blue-stroke)" stroke-width="1.2" />',
    '      <text x="130" y="75" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">HBM 输入 Q, K, V</text>',
    '      <text x="130" y="97" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">单张 536.87 MB (32K,64h)</text>',
    '      <text x="130" y="118" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">按 (Br=128, Bc=228) 分块</text>',

    '      <line x1="228" y1="96" x2="262" y2="96" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#a2-fig1-arrow-solid)" />',

    '      <rect x="266" y="52" width="228" height="88" rx="6" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.5" />',
    '      <text x="380" y="75" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">片上 SMEM + Blackwell TMEM</text>',
    '      <text x="380" y="97" text-anchor="middle" fill="var(--diag-ink)" font-size="12">XOR Swizzle: col ^ (row &amp; 7) 零冲突</text>',
    '      <text x="380" y="118" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">228 KB SMEM + 256 KB TMEM</text>',

    '      <line x1="494" y1="96" x2="528" y2="96" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#a2-fig1-arrow-solid)" />',

    '      <rect x="532" y="52" width="196" height="88" rx="6" fill="var(--diag-bg)" stroke="var(--diag-blue-stroke)" stroke-width="1.2" />',
    '      <text x="630" y="75" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">HBM 仅写回 O + LSE</text>',
    '      <text x="630" y="97" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">LSE 仅 8.39 MB (FP32)</text>',
    '      <text x="630" y="118" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="650">消除 274.88 GB S/P 落盘</text>',

    '      <!-- Corridor Arrows -->',
    '      <line x1="130" y1="158" x2="130" y2="188" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#a2-fig1-arrow-solid)" />',
    '      <text x="144" y="178" fill="var(--diag-ink)" font-size="13" font-weight="600">TMA 异步分块流进入 Warp Specialization 流水线</text>',
    '      <line x1="630" y1="190" x2="630" y2="160" stroke="var(--diag-line)" stroke-width="1.8" stroke-dasharray="6,4" marker-end="url(#a2-fig1-arrow-dashed)" />',

    '      <!-- Bottom Band: FA-3 / FA-4 3-Warp-Role Async Pipeline -->',
    '      <rect x="16" y="192" width="728" height="206" rx="8" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.5" />',
    '      <text x="32" y="216" fill="var(--diag-ink)" font-size="14" font-weight="700">FA-3 / FA-4 三类专用 Warp 异步流水线（破解 Blackwell SM100 非对称 SFU 瓶颈）</text>',

    '      <!-- Role 1: Producer -->',
    '      <rect x="32" y="232" width="212" height="148" rx="6" fill="var(--diag-bg)" stroke="var(--diag-blue-stroke)" stroke-width="1.3" />',
    '      <text x="138" y="255" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">1. Producer Warp (加载)</text>',
    '      <text x="138" y="279" text-anchor="middle" fill="var(--diag-ink)" font-size="12">TMA 单线程发描述符预取 K,V</text>',
    '      <text x="138" y="302" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">多级环形缓冲藏 400–600 周期</text>',
    '      <text x="138" y="325" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">SM100 2-CTA Cluster 共享 SMEM</text>',
    '      <text x="138" y="348" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="600">SMEM 流量与 dQ 原子加砍半</text>',
    '      <text x="138" y="370" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">触发 mbarrier 通知消费端</text>',

    '      <line x1="244" y1="286" x2="270" y2="286" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#a2-fig1-arrow-solid)" />',
    '      <line x1="274" y1="326" x2="248" y2="326" stroke="var(--diag-line)" stroke-width="1.8" stroke-dasharray="5,3" marker-end="url(#a2-fig1-arrow-dashed)" />',

    '      <!-- Role 2: MMA Consumer -->',
    '      <rect x="274" y="232" width="212" height="148" rx="6" fill="var(--diag-bg)" stroke="var(--diag-green-stroke)" stroke-width="1.3" />',
    '      <text x="380" y="255" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">2. MMA Warp (矩阵乘)</text>',
    '      <text x="380" y="279" text-anchor="middle" fill="var(--diag-ink)" font-size="12">WGMMA / tcgen05.mma 异步发射</text>',
    '      <text x="380" y="302" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">GEMM1: S_ij = Q_i · K_jᵀ</text>',
    '      <text x="380" y="325" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">GEMM2: O_i += P_ij · V_j</text>',
    '      <text x="380" y="348" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="600">累加器直驻 256 KB TMEM</text>',
    '      <text x="380" y="370" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">释放 256 KB 通用寄存器</text>',

    '      <line x1="486" y1="286" x2="512" y2="286" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#a2-fig1-arrow-solid)" />',
    '      <line x1="516" y1="326" x2="490" y2="326" stroke="var(--diag-line)" stroke-width="1.8" stroke-dasharray="5,3" marker-end="url(#a2-fig1-arrow-dashed)" />',

    '      <!-- Role 3: Softmax & Correction -->',
    '      <rect x="516" y="232" width="212" height="148" rx="6" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.4" />',
    '      <text x="622" y="255" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">3. Softmax &amp; Correction</text>',
    '      <text x="622" y="279" text-anchor="middle" fill="var(--diag-ink)" font-size="12">MUFU.EX2 + FMA exp2 双路并行</text>',
    '      <text x="622" y="302" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">Cody-Waite + Sollya 三次多项式</text>',
    '      <text x="622" y="325" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">条件重缩放：跳过 ~90% 冗余缩放</text>',
    '      <text x="622" y="348" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">B200 实测 1,613 TFLOPS (71.7%)</text>',
    '      <text x="622" y="370" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">比 cuDNN 快 1.3× · Triton 2.7×</text>',

    '      <!-- Bottom Legend -->',
    '      <line x1="42" y1="422" x2="82" y2="422" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#a2-fig1-arrow-solid)" />',
    '      <text x="92" y="427" fill="var(--diag-ink)" font-size="13">主数据流水（TMA / MMA / 指数概率）</text>',
    '      <line x1="418" y1="422" x2="458" y2="422" stroke="var(--diag-line)" stroke-width="1.8" stroke-dasharray="6,4" marker-end="url(#a2-fig1-arrow-dashed)" />',
    '      <text x="468" y="427" fill="var(--diag-ink-muted)" font-size="13">反向同步屏障（mbarrier 空槽回收信号）</text>',
    '    </svg>',
    '  </div>',
    '  <figcaption class="diagram-caption">图 A2-1：FlashAttention 利用 32-Bank XOR Swizzle 共享内存与 TMEM 消除 N×N 矩阵 HBM 落盘（上），以及 FA-3/FA-4 三类专用 Warp 异步重叠与 FMA exp2 双路分摊（下）。</figcaption>',
    '</figure>',

    '<h2 id="a2-flashattention">二、FlashAttention 1–4 演进、Split-KV 与前沿专用内核</h2>',
    '<p>从 2022 年 FlashAttention-1 到 2026 年 FlashAttention-4（MLSys 2026），四代迭代展示了如何围绕硬件约束反推算法结构。下面沿着精确的 IO 复杂度与微架构变化逐代拆解。</p>',

    '<h3 id="a2-online-softmax">1. Online Softmax、Dao Theorem 2 的 IO 复杂度证明与 FA-1 &rarr; FA-2</h3>',
    '<p>标准注意力之所以触发开篇碰撞一（<code>N = 32,768, n_h = 64, d = 128</code> BF16 单层 <code>S + P</code> 占用 <code>274.88 GB</code> / <code>256.00 GiB</code>），原因在于传统 Softmax 需要先扫整行求最大值 <code>m</code>，再扫一遍求分母 <code>l</code>，最后扫第三遍乘以 <code>V</code>，导致 <code>N &times; N</code> 中间矩阵反复读写 HBM。<strong>FlashAttention-1/2</strong> 将数值稳定的 <strong>Online Softmax</strong> 递推嵌入片上 SRAM 分块（Tiling）循环：将 <code>Q</code> 切为 <code>B_r &times; d</code> 块、<code>K, V</code> 切为 <code>B_c &times; d</code> 块，在片上算完一块局部分数 <code>S_ij</code> 后，立即更新滚动行最大值 <code>m_i</code>、修正因子 <code>&alpha;</code>、滚动分母 <code>l_i</code> 和未归一化累加器 <code>O_i</code>。整条序列扫完后再一次性除以最终 <code>l_i</code>，仅向 HBM 写回输出 <code>O</code>（<code>536.87 MB</code>）和供反向重算使用的标量 <code>logsumexp</code>（FP32 仅 <strong><code>8.39 MB</code> / <code>8.00 MiB</code></strong>）。</p>',

    '<div class="formula-card">',
    '  <div class="formula-header">',
    '    <span>Online Softmax 递推不变量与 Dao et al. Theorem 2 HBM IO 复杂度</span>',
    '    <span class="formula-tag">ONLINE SOFTMAX &amp; IO · A2</span>',
    '  </div>',
    '  <div class="formula-expr">' +
    'S_ij   = Q_i · K_jᵀ / √d                            [仅驻片上 SMEM/TMEM，绝不落盘]\n' +
    'm_new  = max(m_old, rowmax(S_ij))  |  α = exp(m_old - m_new)\n' +
    'P_ij   = exp(S_ij - m_new)         |  l_new = α · l_old + rowsum(P_ij)\n' +
    'O_new  = diag(α) · O_old + P_ij · V_j   ⇒  O_final = diag(l_final)^(-1) · O_acc\n' +
    'IO_FA1 = 2Nd + 3·ceil(N/B_c)·Nd  &lt;=  2Nd + 12·N²d² / M  =  Θ(N²d² / M)' +
    '</div>',
    '  <dl class="formula-legend">',
    '    <div><dt>M</dt><dd>片上 SRAM 可容纳的标量元素数（<code>228 KiB</code> SMEM 可存 <code>116,736</code> 个 BF16 元素）</dd></div>',
    '    <div><dt>B_c / B_r</dt><dd>分块尺寸 <code>B_c = ceil(M / 4d)</code>、<code>B_r = min(B_c, d)</code>；对 <code>d = 128</code> 得 <code>B_c = 228, B_r = 128</code></dd></div>',
    '    <div><dt>M / d² 缩减</dt><dd>因为 <code>d² = 16,384</code>，片上容量比达到 <code>M / d² = 7.12&times;</code>，显著压低片外搬运总量</dd></div>',
    '    <div><dt>FA-1 vs FA-2</dt><dd>FA-1 外循环遍历 K/V 需在内循环读写 Q/O；<strong>FA-2 翻转循环顺序</strong>外层遍历 Q_i，使 O_i 零 HBM 往返并按序列维切分 CTA，且对因果掩码直接跳过上三角半数无效块</dd></div>',
    '  </dl>',
    '  <p class="formula-intuition"><strong>精确字节验证（<code>N = 32,768, d = 128, M = 116,736</code> BF16）：</strong>单头标准 BF16 注意力总 HBM 读写为 <code>8.623 GB/head</code>，PyTorch Eager FP32 物化 <code>S, P</code> 更是达到 <strong><code>17.213 GB/head</code></strong>。FA-1 将其压降至 <strong><code>3.641 GB/head</code></strong>（较 BF16 省 <code>2.37&times;</code>，较 Eager FP32 省 <code>4.73&times;</code>）；FA-2 翻转循环并跳过因果掩码上三角后进一步降至 <strong><code>2.164 GB/head</code></strong>（较 Eager FP32 省 <strong><code>7.95&times;</code></strong>），峰值工作集显存也从 <code>O(N&sup2;)</code> 降至 <code>O(Nd)</code>。</p>',
    '</div>',
    '<p>把四代 FlashAttention 与传统实现放在同一口径（<code>N = 32,768, n_h = 64, d = 128</code>）下定量对比，可以清楚看到每一代分别削减了哪类硬件开销：</p>',
    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr>',
    '        <th scope="col">注意力实现演进</th>',
    '        <th scope="col" class="num">单层工作集显存 (32K,64h)</th>',
    '        <th scope="col" class="num">单头 HBM IO 量</th>',
    '        <th scope="col">目标硬件与核心微架构突破</th>',
    '        <th scope="col">代表实测吞吐与利用率</th>',
    '      </tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>PyTorch Eager (FP32 S/P)</strong></td><td class="num"><code>549.76 GB</code> (BF16: <code>274.88 GB</code>)</td><td class="num"><code>17.213 GB</code> (BF16: <code>8.623 GB</code>)</td><td>物化完整 <code>N&times;N</code> 矩阵并三遍扫描 HBM</td><td>32K 序列首层即 OOM，远低于带宽线</td></tr>',
    '      <tr><td><strong>FlashAttention-1 (2022)</strong></td><td class="num"><code>2.15 GB</code> (Q/K/V/O) + <code>8.39 MB</code> LSE</td><td class="num"><strong><code>3.641 GB</code></strong> (省 <code>4.73&times;</code>)</td><td>SRAM 分块 + Online Softmax，外层扫 <code>K, V</code></td><td>A100 达到约 <code>35–45%</code> 峰值，首次解锁长上下文</td></tr>',
    '      <tr><td><strong>FlashAttention-2 (2023)</strong></td><td class="num"><code>2.15 GB</code> + <code>8.39 MB</code> LSE</td><td class="num"><strong><code>2.164 GB</code></strong> (因果省 <code>7.95&times;</code>)</td><td>翻转外层扫 <code>Q</code> 消 <code>O</code> 读写 + 序列维并行 + 因果剪枝</td><td>A100 升至 <code>~70%</code> MFU，消除非矩阵乘冗余</td></tr>',
    '      <tr><td><strong>FlashAttention-3 (SM90)</strong></td><td class="num"><code>2.15 GB</code> + <code>8.39 MB</code> LSE</td><td class="num">同量级，但 <code>100%</code> 异步重叠</td><td>TMA + WGMMA Warp 分工 + Ping-Pong + Hadamard FP8</td><td>H100 <strong><code>~740 T</code></strong> BF16 (<code>74.8%</code>) / <strong><code>~1.2 P</code></strong> FP8 (<code>60.6%</code>)</td></tr>',
    '      <tr><td><strong>FlashAttention-4 (SM100)</strong></td><td class="num"><code>2.15 GB</code> + <code>8.39 MB</code> LSE</td><td class="num">2-CTA 集群 SMEM 流量减半</td><td>FMA <code>exp2</code> + 条件重缩放 + <code>256 KB</code> TMEM + CuTe-DSL</td><td>B200 <strong><code>1,613 T</code></strong> BF16 (<code>71.7%</code> / 论文 <code>71%</code>，快 Triton <code>2.7&times;</code>)</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',

    '<h3 id="a2-fa3-fa4">2. FlashAttention-3（Hopper 异步化）与 FlashAttention-4（MLSys 2026 Blackwell 协同设计）</h3>',
    '<p><strong>FlashAttention-3（NeurIPS 2024，<code>arXiv:2407.08608</code>）</strong>针对 Hopper SM90 上同步执行导致的 Tensor Core 空转做了三项改动。第一，采用 Producer/Consumer <strong>Warp Specialization</strong>，用硬件 TMA 预取 <code>K, V</code>、异步 WGMMA 做矩阵乘，让数据搬移与计算重叠。第二，采用双 Warpgroup <strong>Ping-Pong 调度</strong>：Warpgroup 0 在 CUDA Core/SFU 做 Softmax 归约时，Warpgroup 1 占用 Tensor Core 跑 GEMM，下一拍两者互换以消除流水线空泡。第三，针对 FP8 注意力中 <code>Q, K</code> 离群通道引起的精度下降，用块级量化配合 <strong>Hadamard 非相干变换</strong>将离群能量打散，使 FP8 注意力误差降低 <strong><code>2.6&times;</code></strong>。最终 FA-3 在 H100 上达到约 <strong><code>740 TFLOPS</code>（BF16，<code>74.8%</code> 稠密峰值）</strong>与 <strong><code>~1.2 PFLOPS</code>（FP8，<code>60.6%</code>）</strong>。</p>',
    '<p>到了 <strong>Blackwell SM100（B200）</strong>，硬件出现了明显的<strong>非对称缩放（Asymmetric Hardware Scaling）</strong>：BF16 稠密 Tensor Core 算力增至 H100 的 <strong><code>2.27&times;</code></strong>（<code>989.5 &rarr; 2,250 TFLOPS</code>），但执行指数指令的特殊函数单元（SFU <code>MUFU.EX2</code>）吞吐和 SMEM 带宽几乎停留在 <code>~1&times;</code>。<strong>FlashAttention-4（MLSys 2026，<code>arXiv:2603.05451</code>）</strong>围绕这一失衡做了四项协同设计，在 B200 上将 BF16 吞吐推至 <strong><code>1,613 TFLOPS</code></strong>（稠密峰值的 <strong><code>71.7%</code></strong>，论文取整 <code>71%</code>；较 cuDNN 快 <strong><code>1.3&times;</code></strong>、较 Triton 快 <strong><code>2.7&times;</code></strong>）：</p>',
    '<ol>',
    '  <li><strong>FMA 软件仿真 <code>exp2</code> 与硬件 <code>MUFU.EX2</code> 双路并行</strong>：B200 片上存在大量在注意力核中空闲的通用 FP32 FMA 管线。FA-4 采用 <strong>Cody-Waite 范围缩减 + Sollya 三次极小极大（Minimax）Horner 多项式</strong>，用 3 条 FP32 FMA 指令软件计算 <code>2^x</code>，与硬件 SFU <code>MUFU.EX2</code> 按行分摊指数任务，成倍提高 Softmax 吞吐。</li>',
    '  <li><strong>条件式在线 Softmax 重缩放（Conditional Rescaling）</strong>：设置专职 Correction Warp，仅当新块行最大值较上次缩放基准的变化超过阈值 <code>&tau;</code>（<code>m_new - m_scaled &gt; &tau;</code>）时，才对 <code>O_acc</code> 执行重缩放 <code>diag(&alpha;) &middot; O_old</code>。长序列扫描进入中后段后最大值趋于平稳，这一技巧可省去约 <strong><code>10&times;</code></strong> 的冗余向量重缩放指令。</li>',
    '  <li><strong>反向精确 <code>D_i</code> 恒等式 + <code>256 KB</code> TMEM 缓存 + <code>tcgen05.mma</code> 2-CTA 集群模式</strong>：反向传播包含 <strong>5 次大矩阵乘</strong>（<code>S = QKᵀ</code> 重算、<code>dV = PᵀdO</code>、<code>dP = dOVᵀ</code>、<code>dQ = dSK</code>、<code>dK = dSᵀQ</code>，是前向的 <strong><code>2.5&times;</code></strong>），寄存器与 SMEM 压力极大。FA-4 将全部中间累加器放进每 SM <code>256 KB</code> TMEM，并启用 SM100 <strong>2-CTA 协作矩阵乘</strong>让相邻两个 CTA 共享同一份 SMEM 中的 <code>K, V</code> 并在集群内先归约部分 <code>dQ</code>，使 SMEM 读取带宽和全局 HBM <code>dQ</code> 原子加次数均<strong>减半</strong>。</li>',
    '  <li><strong>100% Python 内嵌 CuTe-DSL</strong>：摆脱了传统 C++ CUTLASS 模板元编程动辄数分钟的编译开销，编译提速 <strong><code>20–30&times;</code></strong>，同时保留对 SM100 <code>tcgen05.mma</code>、TMEM 分配与 2-CTA 同步原语的底层控制。</li>',
    '</ol>',
    '<p><strong>两项算法—数值协同细节：Hadamard 非相干变换与条件重缩放的统计基础。</strong>在 FA-3 的 FP8 路径中，直接对 <code>Q</code> 和 <code>K</code> 按块量化会掉点，因为少数离群通道（Outlier Channels）幅值远高于均值，迫使整块缩放因子放大，其余大多数正常值被量化成零。FA-3 在片上用快速 Walsh-Hadamard 正交矩阵 <code>H</code>（满足 <code>H &middot; Hᵀ = I</code>，仅需加减法、复杂度 <code>O(d log d)</code>）同时右乘 <code>Q</code> 与 <code>K</code>：由于 <code>(QH)(KH)ᵀ = Q(HHᵀ)Kᵀ = QKᵀ</code>，点积严格不变，离群能量则均匀分散到全部 <code>d</code> 维，FP8 量化误差随之降低 <strong><code>2.6&times;</code></strong>。而在 FA-4 中，条件重缩放（<code>m_new - m_scaled &gt; &tau;</code>）能稳定省掉约 <code>10&times;</code> 重缩放乘法，源于长序列注意力分数的极值分布：早期注意力汇聚点（Attention Sink）与近邻块很快确立了接近全局峰值的行最大值，后续远距离 KV 块的微小波动大多落在阈值 <code>&tau;</code> 内。沿用旧基准 <code>m_scaled</code> 累加 <code>exp2(S_ij - m_scaled)</code> 不会溢出 FP32，从而省去大量向量乘法，把发射槽位留给 Softmax 和 GEMM。</p>',

    '<div class="formula-card">',
    '  <div class="formula-header">',
    '    <span>FA-4 软件 FMA exp2 误差界与反向传播核心恒等式 D_i</span>',
    '    <span class="formula-tag">FA-4 MATH · A2</span>',
    '  </div>',
    '  <div class="formula-expr">' +
    'e^x = 2^z,  z = x·log2(e) = n + f  (n = floor(z), f ∈ [0, 1))\n' +
    '2^z ≈ 2^n · p(f),   p(f) = p0 + f·(p1 + f·(p2 + f·p3))   [3 条 FP32 FMA]\n' +
    '    (p0 = 1.0, p1 ≈ 0.6951, p2 ≈ 0.2276, p3 ≈ 0.0771 ⇒ 最大相对误差 0.010%)\n' +
    'D_i = rowsum(dO_i ⊙ O_i) = rowsum(P_i ⊙ dP_i)   ⇒   dS_ij = P_ij · (dP_ij - D_i)' +
    '</div>',
    '  <dl class="formula-legend">',
    '    <div><dt>2^n 位操作</dt><dd>通过直接修改 IEEE-754 FP32 指数位（加偏移 127 左移 23 位）零乘法实现精确缩放</dd></div>',
    '    <div><dt>0.010% vs 0.391%</dt><dd>多项式在 <code>[0, 1)</code> 上最大绝对误差仅 <code>2.0&times;10⁻⁴</code>、相对误差 <code>0.010%</code>，比 BF16 半 ULP（<code>2⁻⁸ = 0.391%</code>）还小 <strong><code>39&times;</code></strong>，不会引入额外精度损失</dd></div>',
    '    <div><dt>D_i 恒等式</dt><dd>反向循环开始前仅用 <code>O</code> 和 <code>dO</code> 预计算一次标量行向量 <code>D_i</code>，即可在单遍流式重算中直接由 <code>P_ij</code> 与 <code>dP_ij</code> 推出 <code>dS_ij</code>，免去第二遍 HBM 扫描</dd></div>',
    '    <div><dt>硅片反馈闭环</dt><dd>正是 FA-4 暴露出的 Blackwell SFU 墙，促使 <a class="cross-link" href="#a1/a1-asymmetric-scaling">A1 Vera Rubin</a> 在硬件上将 BF16 <code>exp2</code> 扩充至 <code>4&times;</code></dd></div>',
    '  </dl>',
    '  <p class="formula-intuition"><strong>算法与硬件的双向塑形：</strong>FA-4 的思路不是硬扛硬件短板，而是利用片上剩余的执行余量（空闲 FMA 管线、独立 TMEM 和 2-CTA 共享），同时把近似误差严格控制在 BF16 截断噪声之下。</p>',
    '</div>',

    '<details class="optional-deep deep-derivation">',
    '  <summary>完整代数证明：为什么 D_i = rowsum(dO_i ⊙ O_i) 严格等于 rowsum(P_i ⊙ dP_i)？</summary>',
    '  <div class="optional-deep-body">',
    '    <p>对任意第 <code>i</code> 行，标准 Softmax 输出向量满足 <code>O_i = &sum;_j P_ij &middot; V_j</code>（其中 <code>P_ij = exp(S_ij - LSE_i)</code>），反向传播中损失对概率的梯度为 <code>dP_ij = dO_i &middot; V_jᵀ</code>（向量内积）。依据 Softmax 雅可比矩阵求导法则，对数空间分数梯度满足 <code>dS_ij = P_ij &middot; (dP_ij - &sum;_k P_ik &middot; dP_ik)</code>。</p>',
    '    <p>把 <code>dP_ik = &lt;dO_i, V_k&gt;</code> 代入括号内的求和项，利用内积线性性把 <code>dO_i</code> 提到求和号外：<code>&sum;_k P_ik &middot; &lt;dO_i, V_k&gt; = &lt;dO_i, &sum;_k P_ik &middot; V_k&gt; = &lt;dO_i, O_i&gt; = rowsum(dO_i ⊙ O_i) = D_i</code>。双精度验算下误差仅约机器精度 <code>1.11&times;10⁻¹⁶</code>。由于前向已把 <code>O</code> 留在 HBM、上层传入了 <code>dO</code>，反向只需先跑一次逐行点积得到 <code>D_i</code>（每头每序列仅 <code>N</code> 个 FP32 标量），就能在片上流式算出全部 <code>dS_ij, dQ, dK, dV</code>，避免了先物化完整 <code>dP</code> 矩阵的显存开销。</p>',
    '  </div>',
    '</details>',

    '<ol class="step-timeline">',
    '  <li class="step-item">',
    '    <div class="step-head"><span class="step-num">2022 · FA-1</span><span class="step-title">SRAM 分块 + Online Softmax 突破显存墙</span><span class="step-badge">显存 O(N²) → O(Nd) · IO Θ(N²d²/M)</span></div>',
    '    <div class="step-body">首次将标准注意力的 <code>N&times;N</code> 中间矩阵留在片上 SRAM，单层 32K 序列不再需要 <code>274.88 GB</code> HBM 空间，HBM IO 较 Eager FP32 缩减 <code>4.73&times;</code>。</div>',
    '  </li>',
    '  <li class="step-item">',
    '    <div class="step-head"><span class="step-num">2023 · FA-2</span><span class="step-title">翻转循环 + 序列维并行 + 因果剪枝</span><span class="step-badge">IO 再减半至 2.164 GB/head · 7.95×</span></div>',
    '    <div class="step-body">外循环改为遍历 <code>Q_i</code> 消除内循环 <code>O_i</code> 读写，推迟除法到收尾阶段并增加序列维 CTA 并行度，在 A100 上将 MFU 提升至 <code>~70%</code>。</div>',
    '  </li>',
    '  <li class="step-item">',
    '    <div class="step-head"><span class="step-num">2024 · FA-3</span><span class="step-title">Hopper SM90 异步化、Ping-Pong 与 Hadamard FP8</span><span class="step-badge">H100 ~740 T BF16 (74.8%) / 1.2 P FP8</span></div>',
    '    <div class="step-body">引入 TMA + WGMMA Producer/Consumer 分工和双 Warpgroup 乒乓调度隐藏延迟，Hadamard 非相干处理将 FP8 数值误差降低 <code>2.6&times;</code>。</div>',
    '  </li>',
    '  <li class="step-item">',
    '    <div class="step-head"><span class="step-num">2026 · FA-4</span><span class="step-title">Blackwell SM100 FMA exp2 + 条件重缩放 + TMEM 2-CTA</span><span class="step-badge">B200 1,613 T (71.7%) · 推动 Rubin 4× exp2</span></div>',
    '    <div class="step-body">用 Cody-Waite + Sollya 多项式双路缓解 SFU 瓶颈、条件重缩放减少 <code>~10&times;</code> 向量乘法、<code>256 KB</code> TMEM + 2-CTA 减半反向 SMEM 与原子加开销，并用 Python CuTe-DSL 加速编译 <code>20–30&times;</code>；直接促成 Vera Rubin 硬件扩充 <code>4&times;</code> BF16 <code>exp2</code>。</div>',
    '  </li>',
    '</ol>',

    '<h3 id="a2-split-kv">3. 破解碰撞三：Split-KV（FlashDecoding）如何提升低批解码 SM 占用率</h3>',
    '<p>FlashAttention-2/3/4 在长序列 Prefill 阶段可以沿 <code>Q</code> 的序列维 <code>N</code> 切出成百上千个 CTA 填满全部 SM。但在自回归 <strong>Decode 阶段</strong>，每条请求每次只输入 <strong><code>N_q = 1</code></strong> 个新 Token。以 Llama-3 70B（<code>n_h = 64, n_kv = 8</code>）在单请求 <code>B = 1</code> 解码为例：若一个 CTA 负责一个 GQA KV 组，全卡只启动 <strong><code>B &times; n_kv = 8</code> 个 CTA</strong>。在 132 SM 的 H100 上，有 <code>124</code> 个 SM 空闲（占用率仅 <strong><code>6.1%</code></strong>），在 148 SM 的 B200 上仅 <strong><code>5.4%</code></strong>，在 224 SM 的 Vera Rubin 上只有 <strong><code>3.6%</code></strong>。即便拆开 GQA 按 <code>n_h = 64</code> 启动 64 个 CTA，在三代卡上占用率仍不足一半，还会把同一份 KV Cache 重复从 HBM 读 8 遍。</p>',
    '<p><strong>Split-KV（又称 FlashDecoding）</strong>通过“两阶段归约”解决低并发并行度不足的问题。第一阶段沿 <strong>KV 历史长度维 <code>S_kv</code> 切分成 <code>K_split</code> 份</strong>（如 <code>16</code> 或 <code>32</code> 份），使总 CTA 数增至 <code>B &times; n_kv &times; K_split</code>：<code>16&times;</code> 切分启动 <code>128</code> 个 CTA（H100 占用率由 <code>6.1%</code> 升至 <code>97.0%</code>，B200 升至 <code>86.5%</code>，Rubin 升至 <code>57.1%</code>）；<code>32&times;</code> 切分（<code>256</code> 个 CTA）则让三代芯片都达到 <strong><code>100%</code> SM 占用率</strong>，充分并发跑满 HBM 读带宽。各分片 CTA 分别输出局部结果 <code>O^(k)</code> 和局部 <code>LSE^(k)</code>，第二阶段再由轻量的 Combine Kernel 用在线 Softmax 合并公式在数微秒内精确合成最终输出。</p>',

    '<div class="formula-card">',
    '  <div class="formula-header">',
    '    <span>Split-KV（FlashDecoding）SM 占用率与两阶段 LSE 精确合并方程</span>',
    '    <span class="formula-tag">SPLIT-KV DECODING · A2</span>',
    '  </div>',
    '  <div class="formula-expr">' +
    'SM_occ    = min(100%, (B · n_kv · K_split) / N_SM × 100%)\n' +
    'LSE_glob  = m_glob + log( Σ_k exp(LSE^(k) - m_glob) ),   m_glob = max_k LSE^(k)\n' +
    'O_final   = Σ_k  exp(LSE^(k) - LSE_glob) · O^(k)' +
    '</div>',
    '  <dl class="formula-legend">',
    '    <div><dt>K_split</dt><dd>沿 KV 历史长度切分的并行块数（动态启发式选择：短序列小切分防 Combine 占比过高，长序列切至填满 <code>N_SM</code>）</dd></div>',
    '    <div><dt>LSE^(k)</dt><dd>第 <code>k</code> 段 KV 分片的局部 <code>logsumexp</code> 标量，保障跨分片拼接在数值上与单遍 Softmax 逐位等价</dd></div>',
    '  </dl>',
    '  <p class="formula-intuition"><strong>调优边界：</strong>Split-KV 并非 <code>K_split</code> 越大越好。当 <code>S_kv</code> 很短（如 <code>&lt; 512</code>）却强行切 32 份时，第二阶段 Combine Kernel 的启动开销和全局读写会超过并行收益；生产引擎（vLLM V1 / SGLang / FlashMLA）均按 <code>(B, n_kv, S_kv, N_SM)</code> 动态计算最优 <code>K_split</code>。</p>',
    '</div>',
    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr>',
    '        <th scope="col">Split-KV 切分策略（Llama-3 70B · <code>B=1, n_kv=8</code>）</th>',
    '        <th scope="col" class="num">启动总 CTA 数</th>',
    '        <th scope="col" class="num">H100 (132 SM)</th>',
    '        <th scope="col" class="num">B200 (148 SM)</th>',
    '        <th scope="col" class="num">Vera Rubin (224 SM)</th>',
    '        <th scope="col">带宽利用与 Combine 代价权衡</th>',
    '      </tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>无切分 (<code>K_split = 1</code>)</strong></td><td class="num"><code>8</code></td><td class="num"><strong>6.1%</strong></td><td class="num"><strong>5.4%</strong></td><td class="num"><strong>3.6%</strong></td><td>逾 94% SM 空闲，HBM 控制器严重欠饱和</td></tr>',
    '      <tr><td>拆开 <code>n_h = 64</code>（反模式）</td><td class="num"><code>64</code></td><td class="num">48.5%</td><td class="num">43.2%</td><td class="num">28.6%</td><td>同份 KV 重复读 <code>8&times;</code>，且芯片仍有一半以上闲置</td></tr>',
    '      <tr><td><strong>Split-KV (<code>K_split = 16</code>)</strong></td><td class="num"><code>128</code></td><td class="num"><strong>97.0%</strong></td><td class="num"><strong>86.5%</strong></td><td class="num">57.1%</td><td>H100/B200 接近满载，Combine 归约极轻（16 路）</td></tr>',
    '      <tr><td><strong>Split-KV (<code>K_split = 32</code>)</strong></td><td class="num"><code>256</code></td><td class="num"><strong>100%</strong></td><td class="num"><strong>100%</strong></td><td class="num"><strong>100%</strong></td><td>三代芯片全员满占；在 <code>S_kv &ge; 4K</code> 时收益远超归约成本</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',
    '<p>更进一步看，Split-KV 解决的是“SM 并发度不足”，而决定解码注意力核能否从纯带宽区跨向算力区的，则是<strong>每个 KV 字节被多少个查询头共享（GQA 分组比 <code>g = n_h / n_kv</code>）</strong>。Llama-3 70B 的 <code>g = 8</code>，每读 1 个 BF16 KV 向量仅服务 8 个查询头，矩阵乘维度 <code>M = 8</code> 甚至填不满 Hopper/Blackwell 单条 WGMMA 指令的最小 <code>M = 64</code> 硬件粒度，导致大量零填充浪费。相比之下，DeepSeek-V3 的 MLA 吸收形态等效 <strong><code>g = 128</code></strong>（全部 128 个查询头共享同一份 <code>512 + 64</code> 维压缩潜变量），把解码注意力从向量—矩阵乘（GEMV）转为 <code>M = 128</code> 的标准 GEMM，这也是 FlashMLA 能在 H800 上同时达到 <code>3,000 GB/s</code> 带宽与 <code>660 TFLOPS</code> 算力的底层原因。</p>',

    '<h3 id="a2-flashmla-deepgemm">4. 专用内核解析：FlashMLA 与 DeepGEMM</h3>',
    '<p>随着模型架构演进至 MLA 潜变量压缩注意力和细粒度块缩放 FP8 MoE（数学推导见 <a class="cross-link" href="#b1">B1</a> 与 <a class="cross-link" href="#b3">B3</a>），通用标准库很难贴合非对称头维度与在线缩放布局。DeepSeek 开源的两套轻量内核库提供了很好的工程范例：</p>',
    '<ul>',
    '  <li><strong>FlashMLA（<code>deepseek-ai/FlashMLA</code>）</strong>：面向 Hopper SM90 与 Blackwell SM100 的 MLA 专用内核。在 MLA 矩阵吸收（Weight Absorption）解码形态下，查询维度为 <code>512 + 64 = 576</code>，输出维度为 <code>512</code>，且 <code>n_h = 128</code> 个查询头复用同一份压缩 KV 潜变量。其 <strong>BF16 Seesaw 流水内核</strong>在 H800 上内存受限区达到 <strong><code>3,000 GB/s</code></strong>，算力受限区达到 <strong><code>660 TFLOPS</code></strong>。面向 DeepSeek-V3.2 的 <strong>FP8 <code>656 B/层</code> 稀疏解码核</strong>（每层打包 <code>512 &times; 1 B</code> FP8 潜变量 + <code>64 &times; 2 B</code> BF16 解耦 RoPE + <code>4 &times; 4 B</code> FP32 缩放因子 = <code>656 B/层</code>，61 层合计 <code>40,016 B/tok</code>）在片上融合反缩放与 Top-k 稀疏注意力，在 H800 上达到 <strong><code>410 TFLOPS</code> Decode / <code>640 TFLOPS</code> Prefill</strong>。</li>',
    '  <li><strong>DeepGEMM（<code>deepseek-ai/DeepGEMM</code>）</strong>：核心实现仅约 <strong><code>300</code> 行</strong>，放弃静态 C++ 模板实例化，改为运行时 <strong>JIT 编译</strong>生成特定 <code>(M, N, K)</code> 形状的 FP8 稠密 GEMM 与 MoE Grouped GEMM。它重点修复了 <strong>Hopper FP8 WGMMA 累加器精度截断问题</strong>：Hopper 硬件 FP8 WGMMA 内部累加器尾数仅约 14-bit，长 K 维连续累加会产生数值漂移。DeepGEMM 在内循环每 <code>128</code> 个 K 步将累加器提升到通用 CUDA Core 的全精度 FP32 寄存器，并在线乘以 <strong><code>1&times;128</code> 激活分片 / <code>128&times;128</code> 权重分块缩放因子</strong>，既与双 Warpgroup 流水重叠，又保证了训练和推理的数值稳定。</li>',
    '</ul>',
    '<p><strong>FlashMLA 矩阵吸收（Weight Absorption）为何需要专用核？</strong>若按标准形式先用上投影矩阵 <code>W_UK</code> 将 <code>512</code> 维潜变量 <code>c_KV</code> 解压回 <code>128 &times; 128 = 16,384</code> 维 Key 矩阵再点积，会把 HBM/SMEM 流量放大 <code>32&times;</code>。FlashMLA 利用矩阵乘法结合律，提前将 <code>W_UK</code> 右乘吸收到查询向量中（<code>q_absorbed = q_nope &middot; W_UK</code>），使单查询头维度变为 <code>512</code>（加 <code>64</code> 维 RoPE 共 <strong><code>d_qk = 576</code></strong>），从而让 128 个查询头直接与片上驻留的压缩潜变量 <code>c_KV</code> 相乘；输出阶段先加权潜变量得到 <code>512</code> 维结果，核外再统一乘以 <code>W_UV</code> 还原。这种 <code>QK = 576, V = 512</code> 的非对称超宽维度超出常规 <code>d &isin; {64, 128, 256}</code> 模板范围，因此 FlashMLA 设计了 <strong>Seesaw 双阶段 Ping-Pong 切分</strong>（把 512 维拆成两个 256 维子块交替送入 WGMMA 与 Softmax），才在 H800 上同时达到 <code>3,000 GB/s</code> 带宽与 <code>660 TFLOPS</code> 算力。</p>',
    '<p><strong>MoE 分组矩阵乘（Grouped GEMM）与 Blackwell 原生块缩放演进：</strong>在 DeepSeek-V3（256 路由专家、每 Token 选 8 专家）这类 MoE 模型中，同批内路由到各专家的 Token 数 <code>(M_0, M_1, ..., M_E)</code> 极不均匀且每步变化。如果用循环依次调 256 次 <code>torch.mm</code>，大部分时间会消耗在主机发射延迟和尾部空转上。DeepGEMM 的 <strong>Contiguous / Masked Grouped GEMM</strong> 将路由后的 Token 按专家紧致拼接在连续缓冲区（每个专家边界对齐 <code>128</code> 行以匹配 TMA 与块缩放），用单个持久化内核动态查表取对应权重指针与缩放因子，把 256 次调用合并为 1 次满 SM 发射。到 Blackwell SM100 上，<code>tcgen05.mma</code> 已把 <code>1&times;32</code> 粒度的 MXFP8/MXFP4 与 <code>1&times;16</code> 粒度的 NVFP4 块缩放乘法直接做进 Tensor Core 硬件，省去了 Hopper 上每 128 步切回 CUDA Core 提精度与乘缩放因子的额外流水级。</p>',

    '<h2 id="a2-compiler-stack">三、2025–2026 GPU 算子 DSL 编译栈、内核智能体与运行时消泡器</h2>',
    '<p>手写 PTX/SASS 虽然能逼近硬件极限，但研发周期动辄数月，且芯片换代后需要大量重写。目前 GPU 算子生态已分化出从整图自动编译、跨厂商 Tile DSL 到显式硬件布局代数与<strong>内核设计智能体（Kernel Design Agents）</strong>的完整抽象谱系。工程团队的核心决策，在于把每类算子放到投入产出比最高的那一层。</p>',

    '<h3 id="a2-dsl-spectrum">1. 算子 DSL 与编译器谱系对照</h3>',

    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr>',
    '        <th scope="col">编程层 / DSL</th>',
    '        <th scope="col">核心编程抽象与<br>硬件掌控度</th>',
    '        <th scope="col">典型性能表现与<br>编译速度</th>',
    '        <th scope="col">最佳工程落点与<br>生态边界</th>',
    '      </tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong><code>torch.compile</code> / TorchInductor</strong><br><small>PyTorch 2.16+</small></td><td>整图 FX 捕获与自动融合；支持离线预编译冻结算子（<code>precompile</code>）和 C++ 符号推导加速</td><td>逐元素算子 HBM 往返缩减 <code>3–5&times;</code>；离线预编译可实现服务启动阶段零编译延迟</td><td>训练常规层与通用推理图优化的默认基线；配合 AOTInductor（提前编译）与 CUDA Graph 回放</td></tr>',
    '      <tr><td><strong>FlexAttention + FA-4 后端</strong><br><small><code>arXiv:2412.05496</code></small></td><td>用纯 Python 编写任意 <code>score_mod</code> 与稀疏 <code>BlockMask</code>，自动降低至 FlashAttention 内核</td><td>原生接入 Blackwell <strong>FA-4 后端</strong>，自定义掩码也能跳过无效分块并保持高算力利用率</td><td>文档打包掩码（Document Mask）、滑动窗口 SWA、Logit Soft-Cap、前缀 LM 等注意力变体</td></tr>',
    '      <tr><td><strong>PyTorch Helion</strong><br><small>PyTorch 高层 Tile DSL</small></td><td>嵌入 TorchInductor 生态的声明式块级 DSL（<code>hl.tile</code>），自动搜索分块与流水配置</td><td>约 <strong>30 行</strong> Python 即可写出高性能 Attention，支持 <strong>CuTe / Tile IR / Triton / ROCm HIP</strong> 多后端</td><td>算法与系统团队跨架构快速构建易维护的定制 Tile 算子</td></tr>',
    '      <tr><td><strong>NVIDIA <code>cuTile</code> / Tile IR</strong><br><small>CUDA 13.4/13.5 官方模型</small></td><td>NVIDIA 推出的原生 Tile 级编程模型与 MLIR <strong>Tile IR</strong>（含 Rubin <code>sm_107</code> 支持），屏蔽线程索引保留块原语</td><td>覆盖 Ampere、Blackwell 与 Rubin，在保持长期 ABI 稳定的同时减少手工索引错误</td><td>面向 NVIDIA 多代硬件长期维护、希望脱离底层 SIMT 索引的块级算子</td></tr>',
    '      <tr><td><strong>Triton &amp; Gluon</strong><br><small>Triton v3.9+</small></td><td>Block 级 Python DSL 配合显式底层方言 <strong>Gluon</strong>；支持 Rubin <code>SM107</code> 与 AMD <code>gfx1250</code>（CDNA 5），内置访存与精度诊断工具</td><td>带宽受限融合核达 <code>85–95%</code> 峰值；但高度依赖 SM100 专属指令的注意力核仍落后 FA-4 约 <code>2.7&times;</code></td><td>快速原型验证、自定义量化反量化核、跨 NVIDIA/AMD 的常规融合算子</td></tr>',
    '      <tr><td><strong>AMD <code>FlyDSL</code> + <code>AITER</code></strong><br><small>ROCm 10.2+ 算子栈</small></td><td>AMD 显式布局 Python DSL（FlyDSL）与 ROCm 推理算子库（AITER），覆盖 <code>gfx1250</code>（CDNA 5 / MI455X）MLA 解码与 MegaMoE</td><td>提供融合 <code>AllReduce + RMSNorm</code> 与多阶段持久化单核（Monokernel），驱动 SGLang 与 vLLM 的 AMD 低延迟路径</td><td>AMD Instinct（MI355X / MI455X）生产级低延迟与 MoE 主力算子栈</td></tr>',
    '      <tr><td><strong>TileLang</strong><br><small>ICLR 2026</small></td><td>可组合的块级 Python DSL，显式描述共享内存分块、流水与布局，按后端静态生成 CUDA / ROCm / Metal 代码</td><td>冷态 AOT 编译提速约 <strong><code>4&times;</code></strong>，约 80 行代码即可接近手写 CUDA 性能</td><td>需要跨异构芯片（NVIDIA / AMD / Metal / NPU）统一维护的高性能定制内核</td></tr>',
    '      <tr><td><strong>CUTLASS 4.9 / CuTe-DSL</strong><br><small>Python 显式硬件原语</small></td><td>基于 <code>Layout = (Shape, Stride)</code> 布局代数的硬件原语直控，直接操作 TMEM、TMA 与 <code>tcgen05.mma</code></td><td>FA-4 在 B200 跑出 <code>1,613 TFLOPS</code>；支持 Rubin 低延迟核与 2:4 FP4 稀疏，编译比 C++ 模板快 <code>20–30&times;</code></td><td>核心引擎的底层主力核（FA-4、NVFP4/MXFP8 GEMM、通信融合核）</td></tr>',
    '      <tr><td><strong>FlashInfer</strong><br><small>推理引擎统一算子底座</small></td><td>面向推理引擎的注意力、MoE 与通信核库；覆盖 SM100/103/107 批不变确定性模式（跨批大小逐位一致）与 Rubin 双裸片权重本地化</td><td>支持 FP8/NVFP4 KV、稀疏 MLA、CUDA Graph 以及由自动化智能体生成的 <code>CAKE</code> 注意力/GEMM 核</td><td>vLLM / SGLang / TensorRT-LLM 的生产注意力、NVFP4 MoE 与确定性推理底座</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',
    '<p><strong>为什么出现“显式中间表示 + 内核设计智能体”？</strong>底层芯片（Blackwell、Vera Rubin、MI455X、Ascend 950、Trainium）如今几乎按年换代，上层模型的注意力与 MoE 变体也不断演化，纯靠人工从零手写 CUDA/PTX 已跟不上节奏。但直接让 LLM 生成原始 CUDA 或 PTX 往往失败，因为底层指针算术和同步栅栏极易出错；反过来让智能体面向黑盒高层编译器，又无法表达 Warp 分工和片上流水。由此催生了两条务实路径：</p>',
    '<ul>',
    '  <li><strong>为智能体暴露显式硬件调度 IR（CAKE，<code>arXiv:2608.12629</code>）</strong>：Zihao Ye、Tianqi Chen 等提出编译器—智能体协同设计框架，引入带类型检查的 <strong>CAKE IR</strong>，向智能体显式暴露 Warp 角色分工、异步搬运与多级流水，同时由编译器接管繁琐的地址与寄存器细节。在 B200 上其生成核超过手工调优核 <strong><code>1.144&times;</code></strong>（而直接生成 CUDA/PTX 仅达基线的 <code>0.928&times;</code>）；在 Kimi Delta Attention 上相对官方手写核取得 <strong><code>2.05&times;</code></strong> 几何平均加速，部分生成核已合入 FlashInfer 与 vLLM。</li>',
    '  <li><strong>基于实测反馈闭环的 Kernel Design Agents（NVIDIA / CMU，<code>arXiv:2612.38337</code>）</strong>：为避免与前文注意力架构 Kimi Delta Attention（KDA）重名，这里写出全称 <strong>Kernel Design Agents</strong>。这类系统将“代码生成—编译—真实 GPU 画像验证—瓶颈归因”串成自动化进化循环，在开放内核挑战赛中跑出标准 SGLang <strong><code>4.42&times;</code></strong> 的 8&times;H200 吞吐，在 B300 端到端推理将 TPOT 提速 <strong><code>1.13–1.42&times;</code></strong>，并已有 <strong>53 个 PR</strong> 合并进 SGLang 与 FlashInfer。同类工作如 <strong>ARTISAN</strong> 探索陌生硬件（如 Trainium）的自动迁移，<strong>Kanon</strong>（<code>arXiv:2612.41831</code>）则将计算/DMA 计数器引入昇腾 Ascend C 优化，实现 <strong><code>2.22&times;</code></strong> 端到端加速。</li>',
    '  <li><strong>实证选层边界（<em>The Price of Control</em>，<code>arXiv:2612.39995</code>）</strong>：跨 5 个前沿模型与 4 层语言（<strong>Triton / CuTe / CUDA / PTX</strong>）的 1,500 条轨迹对照实验得出了清晰的工程结论。首先，最强的推理模型在 <strong>CuTe</strong> 层表现最好，其余模型则在 <strong>Triton</strong> 胜出（Triton 平均 Tensor Core 利用率达 <strong><code>75.4%</code></strong>，而手写 PTX 仅 <strong><code>3.1%</code></strong>）。其次，过早把细粒度 Nsight 计数器喂给智能体会提升 PTX 成绩（<code>+26.6%</code>），却反而让 Triton 下降 <code>8.7%</code>（陷入局部微调）。实践上应先按算子特性选对抽象层，再交给智能体迭代。</li>',
    '  <li><strong>低精度专用内核的共性演进</strong>：除注意力与常规 GEMM 外，低比特量化核正朝三个方向收敛：一是用统一框架取代碎片化的旧版 W4A16/NVFP4 实现（如蚂蚁与 vLLM 推出的 <strong>Humming</strong>，端到端提速 <code>1.1–3.4&times;</code>）；二是在 FP8 Softmax 中按块跳过极小注意力分数以削减冗余计算；三是将微缩放 FP4 权重在线桥接到 FP8 Tensor Core 上执行，使非原生 FP4 显卡也能受益于 4-bit 带宽缩减。</li>',
    '</ul>',

    '<h3 id="a2-flex-helion">2. 编译栈工程选型决策：何时用 FlexAttention / Helion，何时下沉 TileLang / CuTe-DSL？</h3>',
    '<div class="compare-grid">',
    '  <div class="compare-col" data-tone="ok">',
    '    <p class="compare-col-title">高层编译优先 · 80% 业务算子无需手写 CUDA</p>',
    '    <p>对于自定义注意力掩码（长上下文文档隔离、滑动窗口、Soft-Cap 截断），<strong>FlexAttention + FA-4 后端</strong>能将块级稀疏掩码编译为跳过空块的 SM100 高性能内核，把开发周期从数周压到半小时。常规融合算子（RMSNorm + RoPE + 量化）则按 <code>torch.compile</code>（配合离线预编译实现线上零编译）&rarr; <strong>PyTorch Helion</strong> &rarr; <strong>Triton / cuTile</strong> 的顺序递进：Helion 自动搜索分块与流水配置并对接 Triton / Tile IR / CuTe-DSL，大幅降低跨代硬件的维护成本。</p>',
    '  </div>',
    '  <div class="compare-col" data-tone="info">',
    '    <p class="compare-col-title">底层精确掌控 · 仅在占时 &gt;25% 的热点核下沉</p>',
    '    <p>只有当 <code>nsys</code> 实测证明某个核心算子（MLA 解码、NVFP4/MXFP8 MoE Grouped GEMM、自定义稀疏注意力）占去整步时间超过 <code>25%</code> 且明显低于屋顶线时，才值得投入底层显式布局与流水编排。跨 NVIDIA 与 AMD/NPU 平台首选 <strong>TileLang</strong>；专注 AMD Instinct（MI355X/MI455X）可选 <strong>FlyDSL + AITER</strong>；需要直接控制 Hopper/Blackwell/Rubin 专属指令（TMEM、<code>tcgen05.mma</code> 2-CTA、FMA <code>exp2</code>、Counted Writes）时，则使用 <strong>Python CuTe-DSL（CUTLASS 4.9）</strong>或配合 <strong>CAKE / Kernel Design Agents</strong> 迭代优化。</p>',
    '  </div>',
    '</div>',
    '<p><strong>理解 CuTe <code>Layout = (Shape, Stride)</code> 代数与 <code>torch.compile</code> 避坑原则：</strong>Python CuTe-DSL 之所以编译比传统 C++ CUTLASS 模板快 <code>20–30&times;</code>，又能清晰表达 2-CTA 与 TMEM 并发逻辑，是因为它把“张量逻辑坐标到一维物理偏移的映射”抽象为可组合的数学对象 <code>Layout = (Shape, Stride)</code>。无论是多层分块（Hierarchical Tiling）、32-Bank 128B XOR Swizzle 还是 TMEM 寄存器片区，都能通过统一的代数复合运算（Composition / Complement / Local Partition）自动生成线程索引，避免了手工指针算术的越界缺陷。而在 <strong><code>torch.compile</code> / TorchInductor</strong> 实践中需要守住两条基本原则：第一，不要在前向路径插入 <code>if x.sum().item() &gt; 0:</code> 这类触发 <strong>Graph Break</strong> 的分支，否则算子融合链会被切断，中间结果被迫写回 HBM；第二，面对在线推理的变长序列，要用 <code>torch._dynamo.mark_dynamic</code> 声明符号维并配合静态桶对齐，避免每个新长度反复触发秒级 JIT 重编译。</p>',

    '<h3 id="a2-runtime-launch">3. 运行时消泡手段：Piecewise CUDA Graphs、CUDA PDL 与低延迟融合核</h3>',
    '<p>回到 <a class="cross-link" href="#a1/a1-lower-bounds">A1 两步归因实战</a> 的发现：即使每个 GEMM 和 FlashAttention 内核都跑满 90% 硬件上限，80 层 Transformer 在低延迟 Decode 中每步仍需发射 <code>300–600</code> 个小核（每核仅持续 <code>5–30 &mu;s</code>）。如果由 CPU 逐条经 Python 和 CUDA Driver 提交，单次发射耗时约 <code>5–15 &mu;s</code>，累加起来会在 GPU 时间线上留下数毫秒空白（CPU-Bound Launch Storm）。现代推理引擎按三道防线逐级消除主机发射气泡、核间尾部空洞和跨卡通信停顿：</p>',
    '<ul>',
    '  <li><strong>第一道防线 · Piecewise CUDA Graphs（分段静态图捕获）</strong>：传统全模型 CUDA Graph 将整条前向录成一张静态图一次发射，但在动态批处理和 PagedAttention 下，每条请求的 KV 长度与页表形状组合极多，全图捕获不仅预热慢，还会为每份图锁住独立显存池导致 OOM。vLLM V1 与 SGLang 采用 <strong>Piecewise CUDA Graphs</strong>：以变长注意力算子为切点把计算图分段，将前后形状只取决于总 Token 数 <code>B_tok</code> 的 RMSNorm、QKV 投影、RoPE、MoE 路由与 MLP 按固定桶长（<code>B_tok &isin; {1, 2, 4, 8, 16, 32, 64, ...}</code>）录制成少量静态图，仅把变长 PagedAttention / FlashMLA 留在图外即时发射。这既消除了 <strong>90%+</strong> 的主机发射气泡，又把额外显存控制在安全范围内。</li>',
    '  <li><strong>第二道防线 · CUDA PDL（Programmatic Dependent Launch，程序化依赖发射）</strong>：即使开启了 CUDA Graph，同一 Stream 上相邻两个有数据依赖的内核（如 <code>Primary: RMSNorm + FP8 量化</code> &rarr; <code>Secondary: FP8 GEMM</code>）默认仍必须严格串行——必须等 Primary 的最后一个尾部 CTA（Tail Wave）全部退出并写回 HBM，Secondary 才能启动，形成明显的<strong>尾部效应空洞（Tail Effect Bubble）</strong>。Hopper 与 Blackwell 支持的 <strong>CUDA PDL</strong> 允许主机通过 <code>cudaLaunchAttributeProgrammaticStreamSerialization</code> 声明依赖：Primary 写完关键输出后即可调用 <strong><code>cudaTriggerProgrammaticLaunchCompletion()</code></strong> 提前放行 Secondary。随后 Secondary 立即并发执行初始化与权重 TMA 预取，直到读取前核输出前才调用 <strong><code>cudaGridDependencySynchronize()</code></strong>（底层 PTX 指令 <code>griddepcontrol.wait</code>）精确等待。在 <code>batch = 1–16</code> 的低延迟 Decode 路径上，PDL 可减少 <strong><code>10–25%</code></strong> 的核间尾部空洞。</li>',
    '  <li><strong>第三道防线 · 低延迟融合核（Mega/Monokernel）与 Epilogue 通信融合</strong>：在低并发交互场景中，即便做了静态图捕获，每层数十个小核边界与两次独立 TP AllReduce 仍是主要延迟来源。生产引擎沿两条路径继续合并边界：一是<strong>算子尾声融合通信</strong>，如 SGLang 在 NVIDIA 上通过 <code>sgl-nvidia-mega</code> 把跨卡 NVLink 多播写并入 <code>O_proj</code> GEMM 的尾声阶段（Epilogue），边计算边发送并提前触发 PDL，将 4&times;GB300 单层中位耗时从 <code>96.8 &mu;s</code> 降至 <strong><code>68.4 &mu;s（&minus;29%）</code></strong>、单会话吞吐提升 <strong><code>1.38&times;</code></strong>。二是<strong>整层持久化融合</strong>：SGLang 在 AMD 4&times;MI355X 上用 FlyDSL（<code>sgl-amd-mono</code>）把整层压成 2 个持久化核（4 并发吞吐提升 <strong><code>1.56&times;</code></strong>）；vLLM 则针对 <strong>GLM-5.4</strong> 在 Blackwell 上用单个 CuTe-DSL 核配合无锁 Lamport 缓冲将 AllReduce、残差加、RMSNorm 与量化融为一体，将单会话步时再降 <code>30%</code>（<strong><code>1.44&times;</code></strong>）。</li>',
    '</ul>',
    '<p><strong>Piecewise 分桶显存预算与 PDL 组合实践：</strong>在线推理通常采用对数加线性的 <code>B_tok</code> 捕获桶序列（如 <code>{1, 2, 4, 8, 16, 24, 32, 48, 64, 96, 128, ..., 512}</code>，共约 <code>25–35</code> 张静态图）。运行时把当前总 Token 数向上对齐到最近桶长并用零掩码补齐尾部，全部捕获图共享同一块工作空间显存池（Graph Memory Pool），额外显存可控制在 <strong><code>0.5–1.5 GB</code></strong> 以内，避免按 <code>(B, S_kv)</code> 笛卡尔积爆炸导致 OOM。同时，CUDA PDL 可以直接嵌入 Piecewise CUDA Graph 内部录制，兼得零 CPU 发射气泡与零核间尾部空洞两项收益。</p>',

    '<figure class="diagram-figure">',
    '  <div class="diagram-scroll">',
    '    <svg class="tech-diagram" viewBox="0 0 760 412" role="img" aria-label="图 A2-2：Eager 串行流、Piecewise CUDA Graphs 与 CUDA PDL 程序化依赖发射三轨时间线对比图">',
    '      <defs>',
    '        <marker id="a2-fig2-arrow-solid" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-ink)" />',
    '        </marker>',
    '        <marker id="a2-fig2-arrow-dashed" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-line)" />',
    '        </marker>',
    '      </defs>',
    '      <rect x="0" y="0" width="760" height="412" rx="6" fill="var(--diag-bg)" />',

    '      <!-- Track 1: PyTorch Eager Serial Stream -->',
    '      <rect x="16" y="14" width="728" height="106" rx="8" fill="var(--diag-coral)" stroke="var(--diag-coral-stroke)" stroke-width="1.4" />',
    '      <text x="30" y="37" fill="var(--diag-ink)" font-size="13" font-weight="700">轨道 1 · PyTorch Eager 串行发射（逐核 CPU Launch 5–15 µs 气泡 + 隐式同步 → 慢 3×）</text>',
    '      <rect x="30" y="50" width="102" height="48" rx="5" fill="var(--diag-bg)" stroke="var(--diag-slate-stroke)" stroke-width="1.2" />',
    '      <text x="81" y="72" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="650">RMSNorm</text>',
    '      <text x="81" y="90" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">GPU 核 1</text>',
    '      <text x="166" y="78" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">CPU 气泡</text>',
    '      <rect x="200" y="50" width="128" height="48" rx="5" fill="var(--diag-bg)" stroke="var(--diag-slate-stroke)" stroke-width="1.2" />',
    '      <text x="264" y="72" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="650">QKV GEMM</text>',
    '      <text x="264" y="90" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">GPU 核 2</text>',
    '      <text x="362" y="78" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">CPU 气泡</text>',
    '      <rect x="396" y="50" width="128" height="48" rx="5" fill="var(--diag-bg)" stroke="var(--diag-slate-stroke)" stroke-width="1.2" />',
    '      <text x="460" y="72" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="650">PagedAttn</text>',
    '      <text x="460" y="90" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">变长动态核</text>',
    '      <text x="558" y="78" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">CPU 气泡</text>',
    '      <rect x="592" y="50" width="136" height="48" rx="5" fill="var(--diag-bg)" stroke="var(--diag-slate-stroke)" stroke-width="1.2" />',
    '      <text x="660" y="72" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="650">O_proj + MLP</text>',
    '      <text x="660" y="90" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">长尾拖延完成</text>',

    '      <!-- Track 2: Piecewise CUDA Graphs -->',
    '      <rect x="16" y="132" width="728" height="110" rx="8" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.4" />',
    '      <text x="30" y="155" fill="var(--diag-ink)" font-size="13" font-weight="700">轨道 2 · Piecewise CUDA Graphs（分段静态图消 90%+ 主机气泡，动态注意力图外直发）</text>',
    '      <rect x="30" y="168" width="218" height="54" rx="6" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.4" />',
    '      <text x="139" y="191" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">Static Graph Segment A</text>',
    '      <text x="139" y="211" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">RMSNorm → QKV GEMM → RoPE</text>',
    '      <line x1="248" y1="195" x2="270" y2="195" stroke="var(--diag-ink)" stroke-width="1.8" marker-end="url(#a2-fig2-arrow-solid)" />',
    '      <rect x="274" y="168" width="136" height="54" rx="6" fill="var(--diag-bg)" stroke="var(--diag-amber-stroke)" stroke-width="1.4" />',
    '      <text x="342" y="191" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">Eager 变长核</text>',
    '      <text x="342" y="211" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">PagedAttn / FlashMLA</text>',
    '      <line x1="410" y1="195" x2="432" y2="195" stroke="var(--diag-ink)" stroke-width="1.8" marker-end="url(#a2-fig2-arrow-solid)" />',
    '      <rect x="436" y="168" width="214" height="54" rx="6" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.4" />',
    '      <text x="543" y="191" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">Static Graph Segment B</text>',
    '      <text x="543" y="211" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">O_proj → Norm → SwiGLU MLP</text>',
    '      <text x="698" y="199" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">省 ~55%</text>',

    '      <!-- Track 3: CUDA PDL Overlap -->',
    '      <rect x="16" y="254" width="728" height="122" rx="8" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.5" />',
    '      <text x="30" y="277" fill="var(--diag-ink)" font-size="13" font-weight="700">轨道 3 · CUDA PDL 程序化依赖发射（Hopper/Blackwell 重叠前核尾波与后核权重预取）</text>',

    '      <!-- Primary kernel bar -->',
    '      <rect x="30" y="290" width="224" height="32" rx="5" fill="var(--diag-bg)" stroke="var(--diag-blue-stroke)" stroke-width="1.3" />',
    '      <text x="142" y="311" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="650">Primary: RMSNorm+FP8 主体</text>',
    '      <rect x="254" y="290" width="96" height="32" rx="5" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.3" />',
    '      <text x="302" y="311" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="650">尾波 Epilogue</text>',

    '      <!-- Trigger arrow down-right -->',
    '      <line x1="254" y1="322" x2="254" y2="334" stroke="var(--diag-ink)" stroke-width="1.8" marker-end="url(#a2-fig2-arrow-solid)" />',

    '      <!-- Secondary kernel overlapping bar -->',
    '      <rect x="254" y="336" width="120" height="30" rx="5" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.3" />',
    '      <text x="314" y="355" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="650">Secondary 预取 W</text>',
    '      <rect x="374" y="336" width="204" height="30" rx="5" fill="var(--diag-bg)" stroke="var(--diag-green-stroke)" stroke-width="1.4" />',
    '      <text x="476" y="355" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">Sync() 后立即全速 GEMM</text>',

    '      <!-- Annotation on right -->',
    '      <rect x="592" y="290" width="138" height="76" rx="6" fill="var(--diag-bg)" stroke="var(--diag-green-stroke)" stroke-width="1.2" />',
    '      <text x="661" y="312" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">重叠窗口零空转</text>',
    '      <text x="661" y="333" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">Trigger() 提前放行</text>',
    '      <text x="661" y="353" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">Sync() 精准保依赖</text>',

    '      <!-- Bottom Legend -->',
    '      <line x1="36" y1="396" x2="76" y2="396" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#a2-fig2-arrow-solid)" />',
    '      <text x="86" y="401" fill="var(--diag-ink)" font-size="12">硬件流依赖触发 / 分段执行推进</text>',
    '      <rect x="350" y="388" width="16" height="14" rx="3" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.2" />',
    '      <text x="374" y="400" fill="var(--diag-ink-muted)" font-size="12">静态图段 / PDL 重叠前导</text>',
    '      <rect x="556" y="388" width="16" height="14" rx="3" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.2" />',
    '      <text x="580" y="400" fill="var(--diag-ink-muted)" font-size="12">被隐藏的前核尾部 Epilogue</text>',
    '    </svg>',
    '  </div>',
    '  <figcaption class="diagram-caption">图 A2-2：消除低延迟 Decode 气泡的三重演进——Eager 串行流的主机气泡（上）、Piecewise CUDA Graphs 分段消除主机开销（中），以及 CUDA PDL 重叠核间尾部与权重预取（下）。</figcaption>',
    '</figure>',

    '<h2 id="a2-kernel-code">四、核心机制骨架：Triton Online Softmax、FlexAttention/Helion 与 CUDA PDL 实战代码</h2>',
    '<p>下面通过三标签页并排展示 2026 年 GPU 算子栈的三个代表性工程层级：（1）可直接上机调优的 <code>@triton.jit</code> 分块 Online Softmax + 条件重缩放内核；（2）用 PyTorch <code>flex_attention</code>（FA-4 后端）与 <code>@helion.kernel</code> 实现复杂掩码与自动 Tile 调优；（3）基于 Hopper/Blackwell 硬件原语的 CUDA C++ <strong>PDL 程序化依赖发射</strong>主机与设备骨架：</p>',

    '<details class="optional-primer">',
    '  <summary><span>读 FA-4 核前先热身：10 行 Triton fused_softmax 入门示例（单次 SRAM 读写如何演化为 Online Softmax）</span><span class="primer-badge">入门阶梯 · fused_softmax</span></summary>',
    '  <div class="optional-primer-body">',
    '    <p>把下方 10 行 <code>fused_softmax</code> 与紧随其后的 <code>flash_attn_fwd_kernel</code> 对照阅读，很容易看清两者的演进关系：<code>fused_softmax</code> 一次把整行 <code>x</code> 载入 SRAM，原地完成 <code>max &rarr; exp &rarr; sum &rarr; div</code> 再写回一次。当序列长到整行放不进 SRAM 时，只需把单行 <code>tl.load</code> 拆成沿 <code>K/V</code> 块推进的 <code>for start_n</code> 循环，并维护递推量 <code>(m_i, l_i, acc)</code> 按 <code>exp2(m_old &minus; m_new)</code> 校正历史累加器，就得到了 <strong>FlashAttention Online Softmax</strong>。</p>',
    '    <pre class="code-block" data-title="starter_fused_softmax_triton.py"><code data-lang="triton">@triton.jit\n' +
    'def fused_softmax_kernel(out_ptr, in_ptr, row_stride, n_cols, BLOCK: tl.constexpr):\n' +
    '    row = tl.program_id(0)                               # 每个 Program 独占一行\n' +
    '    cols = tl.arange(0, BLOCK)                           # 连续合并访存偏移\n' +
    '    mask = cols &lt; n_cols                                 # 越界保护掩码\n' +
    '    x = tl.load(in_ptr + row * row_stride + cols, mask=mask, other=-float("inf"))\n' +
    '    x_shift = x - tl.max(x, axis=0)                      # 片上减最大值防 exp 溢出\n' +
    '    num = tl.exp(x_shift)\n' +
    '    den = tl.sum(num, axis=0)\n' +
    '    tl.store(out_ptr + row * row_stride + cols, num / den, mask=mask)  # 全程仅 1 读 1 写 HBM</code></pre>',
    '  </div>',
    '</details>',

    '<div class="code-tabs" data-code-tabs>',
    '  <div class="code-tablist" role="tablist" aria-label="Triton FlashAttention、FlexAttention/Helion 与 CUDA PDL 三层内核实现">',
    '    <button type="button" role="tab" aria-selected="true">Triton Online Softmax 内核 (triton)</button>',
    '    <button type="button" role="tab" aria-selected="false">FlexAttention + Helion DSL (python)</button>',
    '    <button type="button" role="tab" aria-selected="false">CUDA C++ PDL 依赖发射 (cuda)</button>',
    '  </div>',
    '  <div class="code-tab-panel" role="tabpanel">',
    '    <pre class="code-block" data-title="flash_attn_online_triton.py"><code data-lang="triton">import triton\n' +
    'import triton.language as tl\n' +
    '\n' +
    '@triton.autotune(\n' +
    '    configs=[\n' +
    '        triton.Config({"BM": 128, "BN": 64}, num_warps=4, num_stages=3),\n' +
    '        triton.Config({"BM": 128, "BN": 128}, num_warps=8, num_stages=3),\n' +
    '        triton.Config({"BM": 64, "BN": 64}, num_warps=4, num_stages=4),\n' +
    '    ],\n' +
    '    key=["N_CTX", "HEAD_DIM"],\n' +
    ')\n' +
    '@triton.jit\n' +
    'def flash_attn_fwd_kernel(\n' +
    '    Q_ptr, K_ptr, V_ptr, O_ptr, LSE_ptr,\n' +
    '    stride_qz, stride_qh, stride_qm, stride_qk,\n' +
    '    stride_kz, stride_kh, stride_kn, stride_kk,\n' +
    '    N_CTX, sm_scale,\n' +
    '    TAU: tl.constexpr,          # FA-4 启发式条件重缩放阈值\n' +
    '    HEAD_DIM: tl.constexpr, BM: tl.constexpr, BN: tl.constexpr, CAUSAL: tl.constexpr,\n' +
    '):\n' +
    '    pid_m = tl.program_id(0)    # 沿 Q 序列维并行 (FA-2 外循环策略)\n' +
    '    pid_bh = tl.program_id(1)   # 合并 (Batch, Head) 维\n' +
    '    q_base = pid_bh * stride_qh\n' +
    '    k_base = pid_bh * stride_kh\n' +
    '\n' +
    '    # 使用 Block Pointer 自动生成硬件 TMA / 合并访存描述符\n' +
    '    Q_blk = tl.make_block_ptr(\n' +
    '        Q_ptr + q_base, (N_CTX, HEAD_DIM), (stride_qm, stride_qk),\n' +
    '        (pid_m * BM, 0), (BM, HEAD_DIM), (1, 0),\n' +
    '    )\n' +
    '    K_blk = tl.make_block_ptr(\n' +
    '        K_ptr + k_base, (HEAD_DIM, N_CTX), (stride_kk, stride_kn),\n' +
    '        (0, 0), (HEAD_DIM, BN), (0, 1),\n' +
    '    )\n' +
    '    V_blk = tl.make_block_ptr(\n' +
    '        V_ptr + k_base, (N_CTX, HEAD_DIM), (stride_kn, stride_kk),\n' +
    '        (0, 0), (BN, HEAD_DIM), (1, 0),\n' +
    '    )\n' +
    '\n' +
    '    q = tl.load(Q_blk, boundary_check=(0, 1))               # Q_i 常驻片上\n' +
    '    m_i = tl.full((BM,), -1.0e9, dtype=tl.float32)          # 运行行最大值\n' +
    '    m_scaled = tl.full((BM,), -1.0e9, dtype=tl.float32)     # 上次实际缩放基准\n' +
    '    l_i = tl.zeros((BM,), dtype=tl.float32)\n' +
    '    acc = tl.zeros((BM, HEAD_DIM), dtype=tl.float32)\n' +
    '    qk_scale = sm_scale * 1.44269504                        # 换底 log2(e) 对齐 exp2\n' +
    '\n' +
    '    # 因果掩码直接截断上三角无效 K/V 块，立省 50% FLOPs 与 HBM IO\n' +
    '    hi = tl.minimum((pid_m + 1) * BM, N_CTX) if CAUSAL else N_CTX\n' +
    '    offs_m = pid_m * BM + tl.arange(0, BM)\n' +
    '    for start_n in range(0, hi, BN):\n' +
    '        k = tl.load(K_blk, boundary_check=(0, 1))\n' +
    '        qk = tl.dot(q, k) * qk_scale\n' +
    '        if CAUSAL:\n' +
    '            offs_n = start_n + tl.arange(0, BN)\n' +
    '            qk = tl.where(offs_m[:, None] &gt;= offs_n[None, :], qk, -1.0e9)\n' +
    '        m_new = tl.maximum(m_i, tl.max(qk, axis=1))\n' +
    '        # 条件重缩放：仅当最大值显著上跳时才缩放 acc，大幅减免向量乘法\n' +
    '        need_rescale = tl.max(m_new - m_scaled, axis=0) &gt; TAU\n' +
    '        if need_rescale:\n' +
    '            alpha = tl.math.exp2(m_scaled - m_new)\n' +
    '            acc = acc * alpha[:, None]\n' +
    '            l_i = l_i * alpha\n' +
    '            m_scaled = m_new\n' +
    '        p = tl.math.exp2(qk - m_scaled[:, None])\n' +
    '        l_i = l_i + tl.sum(p, axis=1)\n' +
    '        v = tl.load(V_blk, boundary_check=(0, 1))\n' +
    '        acc = tl.dot(p.to(tl.bfloat16), v, acc=acc)\n' +
    '        m_i = m_new\n' +
    '        K_blk = tl.advance(K_blk, (0, BN))\n' +
    '        V_blk = tl.advance(V_blk, (BN, 0))\n' +
    '\n' +
    '    # 仅一次 HBM 写回：最终输出 O 与反向重算所需的标量 logsumexp\n' +
    '    o = (acc / l_i[:, None]).to(tl.bfloat16)\n' +
    '    O_blk = tl.make_block_ptr(\n' +
    '        O_ptr + q_base, (N_CTX, HEAD_DIM), (stride_qm, stride_qk),\n' +
    '        (pid_m * BM, 0), (BM, HEAD_DIM), (1, 0),\n' +
    '    )\n' +
    '    tl.store(O_blk, o, boundary_check=(0, 1))\n' +
    '    tl.store(LSE_ptr + pid_bh * N_CTX + offs_m, m_scaled + tl.math.log2(l_i), mask=offs_m &lt; N_CTX)</code></pre>',
    '  </div>',
    '  <div class="code-tab-panel" role="tabpanel" hidden>',
    '    <pre class="code-block" data-title="flex_attn_helion.py"><code data-lang="python">import torch\n' +
    'from torch.nn.attention.flex_attention import flex_attention, create_block_mask\n' +
    '\n' +
    '# =========================================================================\n' +
    '# 1. PyTorch FlexAttention + FlashAttention-4 (Blackwell 2026.03 后端)\n' +
    '#    组合：长上下文文档隔离掩码 + 滑动窗口 W=1024 + Gemma 风格 Logit Soft-Cap\n' +
    '# =========================================================================\n' +
    'def build_hybrid_block_mask(doc_ids: torch.Tensor, seq_len: int, window: int = 1024):\n' +
    '    def doc_sliding_mask(b, h, q_idx, kv_idx):\n' +
    '        same_doc = doc_ids[b, q_idx] == doc_ids[b, kv_idx]\n' +
    '        causal = q_idx &gt;= kv_idx\n' +
    '        in_win = (q_idx - kv_idx) &lt; window\n' +
    '        return same_doc &amp; causal &amp; in_win\n' +
    '    # 预编译块稀疏索引，执行时自动跳过整块为 False 的无效 K/V 分块\n' +
    '    return create_block_mask(doc_sliding_mask, B=doc_ids.shape[0], H=None,\n' +
    '                             Q_LEN=seq_len, KV_LEN=seq_len, device=doc_ids.device)\n' +
    '\n' +
    'def softcap_score_mod(score, b, h, q_idx, kv_idx):\n' +
    '    cap = 50.0\n' +
    '    return cap * torch.tanh(score / cap)\n' +
    '\n' +
    '# 编译时自动路由至 Blackwell SM100 FA-4 后端（免手写 CuTe 核）\n' +
    'compiled_flex = torch.compile(flex_attention, fullgraph=True)\n' +
    '\n' +
    'def run_flex_fa4(q, k, v, doc_ids):\n' +
    '    bmask = build_hybrid_block_mask(doc_ids, seq_len=q.shape[2], window=1024)\n' +
    '    return compiled_flex(\n' +
    '        q, k, v, score_mod=softcap_score_mod, block_mask=bmask,\n' +
    '        kernel_options={"BACKEND": "FLASH"},  # 显式启用 FA-4 融合内核路径\n' +
    '    )\n' +
    '\n' +
    '# =========================================================================\n' +
    '# 2. PyTorch Helion (2025.10 发布)：约 30 行声明式 Tile Attention 骨架\n' +
    '#    自动搜索分块尺寸、Warp 数与软件流水，编译至 Triton / TileIR / CuTe-DSL\n' +
    '# =========================================================================\n' +
    'import helion\n' +
    'import helion.language as hl\n' +
    '\n' +
    '@helion.kernel()\n' +
    'def helion_flash_attention(q: torch.Tensor, k: torch.Tensor, v: torch.Tensor) -&gt; torch.Tensor:\n' +
    '    bh, n_ctx, head_dim = q.shape\n' +
    '    out = torch.empty_like(q)\n' +
    '    scale = (head_dim ** -0.5) * 1.44269504\n' +
    '    # 外层声明 Q 序列块，分块大小 BM 由 Helion Autotuner 自动搜索\n' +
    '    for tile_bh, tile_m in hl.tile([bh, n_ctx]):\n' +
    '        q_tile = q[tile_bh, tile_m, :]\n' +
    '        m_i = hl.full([tile_bh, tile_m], -1.0e9, dtype=torch.float32)\n' +
    '        l_i = hl.zeros([tile_bh, tile_m], dtype=torch.float32)\n' +
    '        acc = hl.zeros([tile_bh, tile_m, head_dim], dtype=torch.float32)\n' +
    '        for tile_n in hl.tile(n_ctx):\n' +
    '            s = torch.bmm(q_tile, k[tile_bh, tile_n, :].transpose(-1, -2)) * scale\n' +
    '            m_new = torch.maximum(m_i, s.amax(dim=-1))\n' +
    '            alpha = torch.exp2(m_i - m_new)\n' +
    '            p = torch.exp2(s - m_new.unsqueeze(-1))\n' +
    '            l_i = l_i * alpha + p.sum(dim=-1)\n' +
    '            acc = acc * alpha.unsqueeze(-1) + torch.bmm(p.to(v.dtype), v[tile_bh, tile_n, :])\n' +
    '            m_i = m_new\n' +
    '        out[tile_bh, tile_m, :] = (acc / l_i.unsqueeze(-1)).to(out.dtype)\n' +
    '    return out</code></pre>',
    '  </div>',
    '  <div class="code-tab-panel" role="tabpanel" hidden>',
    '    <pre class="code-block" data-title="pdl_dependent_launch.cu"><code data-lang="cuda">#include &lt;cuda_runtime.h&gt;\n' +
    '#include &lt;cuda_bf16.h&gt;\n' +
    '#include &lt;cuda_fp8.h&gt;\n' +
    '\n' +
    '// 1. Primary Kernel：RMSNorm + 动态 FP8 量化\n' +
    '//    在关键输出写完后、尾波退出前主动触发 PDL，提前唤醒下游 GEMM！\n' +
    '__global__ void rmsnorm_fp8_primary(\n' +
    '    const __nv_bfloat16* __restrict__ x, const __nv_bfloat16* __restrict__ gamma,\n' +
    '    __nv_fp8_e4m3* __restrict__ y_fp8, float* __restrict__ row_scales, int hidden\n' +
    ') {\n' +
    '    extern __shared__ float smem[];\n' +
    '    int row = blockIdx.x, tid = threadIdx.x;\n' +
    '    float sum_sq = 0.0f;\n' +
    '    for (int i = tid; i &lt; hidden; i += blockDim.x) {\n' +
    '        float v = __bfloat162float(x[row * hidden + i]);\n' +
    '        sum_sq += v * v;\n' +
    '    }\n' +
    '    smem[tid] = sum_sq;\n' +
    '    __syncthreads();\n' +
    '    for (int s = blockDim.x &gt;&gt; 1; s &gt; 0; s &gt;&gt;= 1) {\n' +
    '        if (tid &lt; s) smem[tid] += smem[tid + s];\n' +
    '        __syncthreads();\n' +
    '    }\n' +
    '    float inv_rms = rsqrtf(smem[0] / hidden + 1e-6f);\n' +
    '    __syncthreads();  // 防止 Warp 0 提前覆写 smem[0] 触发共享内存 WAR 竞争\n' +
    '    float row_absmax = 0.0f;\n' +
    '    for (int i = tid; i &lt; hidden; i += blockDim.x) {\n' +
    '        float val = __bfloat162float(x[row * hidden + i]) * inv_rms * __bfloat162float(gamma[i]);\n' +
    '        row_absmax = fmaxf(row_absmax, fabsf(val));\n' +
    '    }\n' +
    '    smem[tid] = row_absmax;\n' +
    '    __syncthreads();\n' +
    '    for (int s = blockDim.x &gt;&gt; 1; s &gt; 0; s &gt;&gt;= 1) {\n' +
    '        if (tid &lt; s) smem[tid] = fmaxf(smem[tid], smem[tid + s]);\n' +
    '        __syncthreads();\n' +
    '    }\n' +
    '    float scale = fmaxf(smem[0] / 448.0f, 1e-12f);  // FP8 E4M3 最大有限值 448.0\n' +
    '    if (tid == 0) row_scales[row] = scale;\n' +
    '    for (int i = tid; i &lt; hidden; i += blockDim.x) {\n' +
    '        float val = __bfloat162float(x[row * hidden + i]) * inv_rms * __bfloat162float(gamma[i]);\n' +
    '        y_fp8[row * hidden + i] = __nv_fp8_e4m3(val / scale);\n' +
    '    }\n' +
    '    __syncthreads();\n' +
    '    // 关键原语：通知硬件网格调度器——允许同 Stream 下游 Secondary 核提前并发发射\n' +
    '#if defined(__CUDA_ARCH__) &amp;&amp; (__CUDA_ARCH__ &gt;= 900)\n' +
    '    cudaTriggerProgrammaticLaunchCompletion();\n' +
    '#endif\n' +
    '    // （此处仍可收尾写遥测计数等非关键 Epilogue，不会拖慢下游核启动）\n' +
    '}\n' +
    '\n' +
    '// 2. Secondary Kernel：下游 FP8 GEMM\n' +
    '//    先并发做权重 TMA 预取与 SMEM 描述符初始化，仅在读取 y_fp8 前精准等待\n' +
    '__global__ void fp8_gemm_secondary(\n' +
    '    const __nv_fp8_e4m3* __restrict__ y_fp8, const float* __restrict__ row_scales,\n' +
    '    const __nv_fp8_e4m3* __restrict__ w_fp8, __nv_bfloat16* __restrict__ out,\n' +
    '    int M, int N, int K\n' +
    ') {\n' +
    '    // 阶段 A（完全与 Primary 尾波重叠）：计算块坐标、初始化 TMEM/SMEM 与预取权重 W\n' +
    '    int tile_m = blockIdx.y, tile_n = blockIdx.x;\n' +
    '    // ... async TMA prefetch W_tile[tile_n, 0] into SMEM ...\n' +
    '\n' +
    '    // 阶段 B（精准数据依赖栅栏，对应 SM90/SM100 PTX griddepcontrol.wait）：\n' +
    '    // 直到此刻才等待 Primary 全局内存写入全部可见\n' +
    '#if defined(__CUDA_ARCH__) &amp;&amp; (__CUDA_ARCH__ &gt;= 900)\n' +
    '    cudaGridDependencySynchronize();\n' +
    '#endif\n' +
    '    // 阶段 C：安全读取 y_fp8 / row_scales 并进入 WGMMA / tcgen05.mma 主循环\n' +
    '    (void)y_fp8; (void)row_scales; (void)w_fp8; (void)out; (void)tile_m; (void)tile_n;\n' +
    '}\n' +
    '\n' +
    '// 3. Host 侧启动配置：启用 Programmatic Stream Serialization 属性\n' +
    'void launch_norm_then_gemm_pdl(\n' +
    '    cudaStream_t stream, dim3 grid1, dim3 grid2, dim3 block,\n' +
    '    const __nv_bfloat16* x, const __nv_bfloat16* gamma,\n' +
    '    __nv_fp8_e4m3* y_fp8, float* scales, const __nv_fp8_e4m3* w_fp8,\n' +
    '    __nv_bfloat16* out, int M, int N, int K\n' +
    ') {\n' +
    '    size_t smem_bytes = block.x * sizeof(float);  // 要求 1D 且 block.x 为 2 的幂（如 256），匹配树状规约\n' +
    '    rmsnorm_fp8_primary&lt;&lt;&lt;grid1, block, smem_bytes, stream&gt;&gt;&gt;(x, gamma, y_fp8, scales, K);\n' +
    '    cudaLaunchAttribute attr[1];\n' +
    '    attr[0].id = cudaLaunchAttributeProgrammaticStreamSerialization;\n' +
    '    attr[0].val.programmaticStreamSerializationAllowed = 1;\n' +
    '    cudaLaunchConfig_t cfg{};\n' +
    '    cfg.gridDim = grid2; cfg.blockDim = block; cfg.stream = stream;\n' +
    '    cfg.attrs = attr; cfg.numAttrs = 1;\n' +
    '    cudaLaunchKernelEx(&amp;cfg, fp8_gemm_secondary, y_fp8, scales, w_fp8, out, M, N, K);\n' +
    '}</code></pre>',
    '  </div>',
    '</div>',
    '<p><strong>把三段代码骨架投入生产前，应先核对三条底层约束：</strong></p>',
    '<ul>',
    '  <li><strong>Triton 流水深度与 <code>exp2</code>（标签页 1）</strong>：<code>num_stages</code> 控制自动分配的多级 SMEM 缓冲区深度。增大 <code>num_stages</code>（如 <code>3 &rarr; 4</code>）能更好隐藏 HBM 延迟，但会线性消耗每 SM <code>228 KB</code> 上限，可能导致活跃 CTA 从 2 降到 1 反而变慢，因此必须用 <code>@triton.autotune</code> 在目标卡型上实测。同时提前乘以 <code>log2(e) &approx; 1.44269504</code> 并调 <code>tl.math.exp2</code>，可直接映射硬件单指令 <code>MUFU.EX2</code>。</li>',
    '  <li><strong>BlockMask 复用与缓存预热（标签页 2）</strong>：<code>create_block_mask</code> 应在批组装时预计算一次并在全部 <code>L</code> 层间复用，不要在每层前向重复构建。Helion 的 <code>hl.tile</code> 会持久化缓存搜索到的最优分块配置，适合纳入 CI 离线预热。</li>',
    '  <li><strong>PDL 内存一致性边界（标签页 3）</strong>：在调用 <code>cudaGridDependencySynchronize()</code>（PTX <code>griddepcontrol.wait</code>）之前，Secondary 内核禁止读取 Primary 内核写入的任何全局内存字节，只允许做地址计算、SMEM/TMEM 初始化和不依赖前核结果的权重 TMA 预取，否则会引入难以复现的跨核数据竞争。</li>',
    '</ul>',

    '<details class="optional-deep deep-spec">',
    '  <summary>生产踩坑细节：Hopper WGMMA FP8 累加器精度截断与 DeepGEMM 每 128 步提精度机制</summary>',
    '  <div class="optional-deep-body">',
    '    <p>在 H100/H800 上调用原生 FP8 WGMMA 指令（<code>wgmma.mma_async.sync.aligned.m64nNk32.f32.e4m3.e4m3</code>）时，尽管指令助记符写着 <code>.f32</code> 累加，硬件 Tensor Core 内部并未实现完整 23-bit 尾数的 IEEE-754 FP32 加法器，而是将内层累加尾数截断到了约 13–14 bit。在 <code>K = 4,096</code> 或 <code>7,168</code> 的隐藏层上连续做上百次累加而不刷新，舍入误差会单向累积，造成 FP8 训练 Loss 发散或推理乱码。</p>',
    '    <p>DeepGEMM 的解法非常直接：把 K 维按 <code>128</code> 元素切块（匹配 <code>1&times;128</code> 激活块缩放粒度），每执行 4 条 <code>k32</code> WGMMA 指令，就把临时累加结果交给通用 CUDA Core，乘以该块的 FP32 缩放因子 <code>scale_a &times; scale_b</code> 后累加到全精度 23-bit 尾数的 FP32 寄存器，随即清零 WGMMA 累加器进入下一块。因为 Tensor Core 与 CUDA Core 属于独立发射管线，这一步提精度几乎可与下一块 WGMMA 完全重叠，以不足 <code>2–3%</code> 的算力代价换回接近 BF16 的数值稳定性。</p>',
    '  </div>',
    '</details>',

    '<h2 id="a2-runbook">五、线上排障 Runbook：算子掉速、Bank 冲突与编译/图捕获故障定位</h2>',
    '<p>当自定义算子或升级新一代 GPU 后性能不及预期，按下列五维排障矩阵结合 <code>ncu</code> 与 <code>nsys</code> 精准定责：</p>',

    '<div class="runbook-box">',
    '  <p class="runbook-title">ON-CALL RUNBOOK · GPU 算子、编译栈与运行时发射排障矩阵</p>',
    '  <div class="data-table-wrap">',
    '    <table class="data-table runbook-table">',
    '      <thead>',
    '        <tr><th scope="col">线上症状</th><th scope="col">第一定位信号</th><th scope="col">底层根因</th><th scope="col">止损与修复动作</th></tr>',
    '      </thead>',
    '      <tbody>',
    '        <tr><td><strong>自定义 Triton/CUDA 核在 H100/B200 跑不满 40% 带宽</strong></td><td><code>ncu</code> 报 <code>l1tex__t_sectors_pipe_lsu_mem_global_op_ld</code> 远高于理想字节，或 <code>shared_op_ld_bank_conflicts</code> 偏高</td><td>未对齐全局合并访存，或 SMEM 缺少 <code>col ^ (row &amp; 7)</code> XOR Swizzle 触发 8–32 路 Bank 冲突</td><td>改用 <code>tl.make_block_ptr</code> / 硬件 TMA 128B Swizzle 描述符，确保最内维按 16B 对齐</td></tr>',
    '        <tr><td><strong>B200 长序列注意力 MFU 低于 45%</strong></td><td><code>ncu</code> 显示 <code>smsp__inst_executed_pipe_xu</code> (SFU) 满载而 Tensor Core 管线停顿</td><td>踩中 Blackwell 非对称缩放墙——旧版 FA-3 核把全部 <code>exp2</code> 塞给 <code>MUFU.EX2</code></td><td>升级至 <strong>FA-4</strong>（FMA <code>exp2</code> 双路 + 条件重缩放 + TMEM）或 FlexAttention FA-4 后端</td></tr>',
    '        <tr><td><strong><code>B = 1–4</code> 长上下文 Decode 注意力耗时异常偏高</strong></td><td><code>ncu</code> 显示 <code>Grid Size</code> 仅 <code>8–32</code>，<code>Achieved Occupancy &lt; 10%</code></td><td>仅按 <code>(B, n_kv)</code> 分配 CTA，未开启 Split-KV，导致 90%+ SM 空转</td><td>开启 <strong>Split-KV / FlashDecoding</strong>（或 FlashMLA 自动分片）将 CTA 推至 <code>&ge; N_SM</code></td></tr>',
    '        <tr><td><strong>开启 <code>torch.compile</code> / CUDA Graph 后首请求卡死数分钟或 OOM</strong></td><td>日志出现频繁 <code>Graph Break</code> 重编译，或静态图缓存随变长输入无限增长</td><td>动态控制流/形状未对齐桶边界导致全图捕获组合爆炸，锁定海量显存池</td><td>改用 <strong>Piecewise CUDA Graphs</strong> 切出变长注意力，使用 <code>mark_dynamic</code> 固定桶尺寸</td></tr>',
    '        <tr><td><strong>连续小算子间仍有 10–20% 尾部空洞</strong></td><td><code>nsys</code> 显示相邻依赖核间存在明显“尾波拖尾 &rarr; 空白 &rarr; 后核启动”阶梯</td><td>同 Stream 传统串行屏障要求等前核最后一个 CTA 退出后才启动后核</td><td>在 Hopper/Blackwell 热点链路上启用 <strong>CUDA PDL</strong>（<code>Trigger</code> + <code>Synchronize</code>）重叠前导预取</td></tr>',
    '      </tbody>',
    '    </table>',
    '  </div>',
    '</div>',

    '<details class="optional-deep deep-runbook">',
    '  <summary>实战排障细节：用 ncu 三个核心计数器 60 秒锁定算子死在寄存器溢出还是 Bank 冲突</summary>',
    '  <div class="optional-deep-body">',
    '    <p>拿到一个偏慢的自定义内核时，不必先看 <code>ncu --set full</code> 的上百个指标，优先检查三条核心计数器：</p>',
    '    <ul>',
    '      <li><strong><code>l1tex__t_sectors_pipe_lsu_mem_local_op_ld/st</code></strong>：只要非零就说明发生了 <strong>Register Spill</strong>（累加器或局部数组超出 <code>256 KB</code> 寄存器上限并溢出到 HBM），应缩小 <code>BM/BN</code> 分块、改用 Blackwell TMEM 或用 <code>__launch_bounds__</code> 限制寄存器数。</li>',
    '      <li><strong><code>l1tex__data_bank_conflicts_pipe_lsu_mem_shared_op_ld</code></strong>：若冲突次数达到访问次数的数倍，应立即核查 SMEM 布局是否缺少 XOR Swizzle 或 Padding。</li>',
    '      <li><strong><code>smsp__warps_issue_stalled_long_scoreboard</code> vs <code>math_pipe_throttle</code></strong>：前者偏高说明 HBM 延迟未被隐藏（增大 <code>num_stages</code> 或启用 TMA 异步预取）；后者偏高则说明已经打满 Tensor Core 或 SFU 管线，需要转向 FA-4 级别的算法与指令协同改造。</li>',
    '    </ul>',
    '  </div>',
    '</details>',

    '<h2 id="a2-pitfalls">六、谬误与陷阱（Fallacies &amp; Pitfalls）</h2>',
    '<div class="pitfall-box">',
    '  <p class="callout-title">GPU 算子与编译栈五大高频工程误区（以实测数字证伪）</p>',
    '  <ul>',
    '    <li><strong>误区 1：“FlashAttention 之所以快几倍，是因为它用近似算法减少了注意力的 FLOPs。”</strong> 证伪：恰恰相反。FlashAttention 在数学上与标准注意力精确等价，且因前向不保存 <code>N&times;N</code> 概率矩阵而在反向重算 <code>S, P</code>，总 FLOPs 反而略高于标准实现。它显著提速的原因是消除了 <code>274.88 GB</code> 级中间矩阵写回（显存从 <code>O(N&sup2;)</code> 降至 <code>O(Nd)</code>），并将 HBM IO 缩减 <code>4.73&times;–7.95&times;</code>（<code>&Theta;(N&sup2;d&sup2;/M)</code>），用廉价片上算力换取稀缺的片外带宽。</li>',
    '    <li><strong>误区 2：“只要用了 Triton，任何算子在 B200 上都能自动跑出接近手写 CUDA 的峰值。”</strong> 证伪：Triton 在带宽受限的常规融合算子上效率很高（可达 <code>85–95%</code> 峰值），但在强依赖 SM100 专属指令编排（<code>256 KB</code> TMEM、<code>tcgen05.mma</code> 2-CTA、FMA <code>exp2</code> 双路）的算力受限核上仍有明显差距——B200 上基于 CuTe-DSL 的 FA-4 跑出 <code>1,613 TFLOPS</code>，领先 Triton 约 <strong><code>2.7&times;</code></strong>。</li>',
    '    <li><strong>误区 3：“Blackwell TMEM 可以直接替代 SMEM，以后写算子再也不用关心 32-Bank Swizzle 了。”</strong> 证伪：TMEM 专供 <code>tcgen05.mma</code> 存放矩阵乘累加器与部分中间块，而 TMA 从 HBM 搬入的输入矩阵 <code>Q, K, V, W</code> 依然先进入 SMEM 供 MMA 读取，缺少 128B XOR Swizzle 仍会触发严重 Bank 冲突。</li>',
    '    <li><strong>误区 4：“开启全模型静态 CUDA Graph 永远比 Piecewise CUDA Graphs 更快更省心。”</strong> 证伪：在线推理的动态批大小叠加变长 PagedAttention 页表会让全图缓存份数迅速膨胀，每份图独立占用显存池极易触发 OOM。Piecewise CUDA Graphs 切出动态注意力核，才能同时兼顾低发射开销与显存安全。</li>',
    '    <li><strong>误区 5：“单请求解码只要用了 FlashAttention，就能把 H100/B200 的 HBM 带宽吃满。”</strong> 证伪：未启用 Split-KV 时，<code>B = 1</code> 的 Llama-3 70B（<code>n_kv = 8</code>）只启动 8 个 CTA，在 H100 / B200 / Rubin 上 SM 占用率分别只有 <code>6.1% / 5.4% / 3.6%</code>，无法饱和多通道 HBM 控制器；必须沿 KV 长度做 Split-KV 切分以填满全部 SM。</li>',
    '  </ul>',
    '</div>',

    '<h2 id="a2-wrapup">七、本章速查、小结、思考题与参考文献</h2>',
    '<h3 id="a2-cheatsheet">1. 本章算子微架构与编译栈速查表</h3>',
    '<div class="cheatsheet-box">',
    '  <div class="data-table-wrap">',
    '    <table class="cheatsheet-table">',
    '      <thead>',
    '        <tr><th scope="col">核心技术 / 机制</th><th scope="col">破解的物理瓶颈</th><th scope="col">标志性机制与实测关键数字</th></tr>',
    '      </thead>',
    '      <tbody>',
    '        <tr><td><strong>32-Bank XOR Swizzle</strong></td><td>SMEM 转置读取 8–32 路 Bank 冲突</td><td><code>swizzled_col = col ^ (row &amp; 7)</code>，行冲突 = 0 且列冲突 = 0</td></tr>',
    '        <tr><td><strong>FlashAttention-1 / 2</strong></td><td>HBM <code>O(N&sup2;)</code> 落盘（32K 单层 <code>274.88 GB</code>）</td><td>Online Softmax + SRAM Tiling；FA-2 因果 IO 仅 <code>2.164 GB/head</code>（较 Eager 省 <code>7.95&times;</code>）</td></tr>',
    '        <tr><td><strong>FlashAttention-3 (SM90)</strong></td><td>Hopper 管线气泡与 FP8 离群值误差</td><td>TMA + WGMMA Warp 分工 + Ping-Pong + Hadamard (<code>2.6&times;</code> 降噪)；H100 <code>740 T</code> BF16 / <code>1.2 P</code> FP8</td></tr>',
    '        <tr><td><strong>FlashAttention-4 (SM100)</strong></td><td>Blackwell 非对称缩放（SFU 仅 <code>~1&times;</code>）</td><td>FMA <code>exp2</code> (误差 <code>0.010%</code>) + 条件重缩放 (<code>~10&times;</code>) + <code>256 KB</code> TMEM + 2-CTA + CuTe-DSL (<code>20–30&times;</code> 快编)；B200 <code>1,613 T</code> (<code>71.7%</code>)</td></tr>',
    '        <tr><td><strong>Split-KV / FlashMLA / DeepGEMM</strong></td><td>低批 SM 闲置、MLA 吸收与 FP8 截断</td><td>Split-KV 占用率 <code>6.1% &rarr; 97–100%</code>；FlashMLA <code>3,000 GB/s</code> / <code>660 T</code> BF16、<code>410 T/640 T</code> FP8；DeepGEMM ~300 行 JIT 每 128 步提 FP32</td></tr>',
    '        <tr><td><strong>Helion / Triton / AITER / TileLang / FlashInfer</strong></td><td>研发周期、跨厂移植与确定性推理</td><td>Helion（默认 CuTe 后端）；Triton &amp; Gluon（支持 SM107/gfx1250）；AMD FlyDSL + AITER；TileLang 跨平台；FlashInfer 批不变与 Rubin 双裸片局部化</td></tr>',
    '        <tr><td><strong>内核设计智能体与选层边界</strong></td><td>芯片换代调优周期长与语言抽象层选择</td><td><code>CAKE</code> (<code>1.144&times;</code> / <code>2.05&times;</code>)、<code>Kernel Design Agents</code> (<code>4.42&times;</code>)、<code>Kanon</code> (Ascend <code>2.22&times;</code> E2E)、<em>The Price of Control</em> (Triton <code>75.4%</code> vs PTX <code>3.1%</code> TC 利用率)</td></tr>',
    '      </tbody>',
    '    </table>',
    '  </div>',
    '</div>',

    '<div class="chapter-summary">',
    '  <h3 id="a2-summary">2. 本章小结</h3>',
    '  <ul>',
    '    <li>GPU 算子优化的核心在于<strong>贴着微架构做好片上复用与延迟隐藏</strong>：合并访存守住 HBM 扇区，XOR Swizzle 消除 32-Bank 冲突，TMA 多级环形缓冲掩盖片外延迟，Blackwell <code>256 KB</code> TMEM（Rubin 扩至 576 列 + 327 KiB SMEM）承接累加器释放通用寄存器。</li>',
    '    <li>从 FlashAttention-1 到 MLSys 2026 的 <strong>FlashAttention-4</strong>，再到 <strong>Split-KV、FlashMLA 与 DeepGEMM</strong>，高性能内核都遵循“从非对称硬件短板反推算法与指令协同”的思路，并反向推动下一代芯片演进（如 Vera Rubin 将 BF16 <code>exp2</code> 扩至 <code>4&times;</code>）。</li>',
    '    <li>工程上应建立分层算子栈：常规融合交给 <code>torch.compile</code>、FlexAttention + FA-4、PyTorch Helion 与 Triton/cuTile；跨平台或 AMD 定制选用 TileLang 与 <strong>FlyDSL + AITER</strong>；热点算子下沉 <strong>CUTLASS 4.9 CuTe-DSL</strong> 或结合 <strong>CAKE / Kernel Design Agents</strong> 迭代，再用 <strong>Piecewise CUDA Graphs、CUDA PDL 与 Epilogue 融合核</strong>消除主机发射与核间尾部气泡。</li>',
    '  </ul>',
    '</div>',

    '<h3 id="a2-questions">3. 思考题</h3>',
    '<div class="thought-questions">',
    '  <ol>',
    '    <li><span class="badge-diff">★☆☆</span> 请精确计算 <code>N = 16,384, n_h = 32</code> 头的单层 BF16 标准注意力仅 <code>S</code> 和 <code>P</code> 两个中间矩阵占多少 GB（十进制）与 GiB（二进制）？如果改用 FlashAttention 分块 <code>B_r = 128, B_c = 64</code>，单块 FP32 <code>S_ij</code> 仅占多少 KiB？工作集压缩了多少倍？',
    '      <details><summary>展开参考思路</summary><p>标准注意力：<code>2 &times; 32 &times; 16,384&sup2; &times; 2 B = 34,359,738,368 B = 34.36 GB</code>（<code>32.00 GiB</code>），单层就占掉近半张 H100。而 FlashAttention 单块 FP32 <code>S_ij</code> 仅需 <code>128 &times; 64 &times; 4 B = 32,768 B = 32.0 KiB</code>，可常驻每 SM <code>228 KB</code> SMEM 或 <code>256 KB</code> TMEM；工作集压缩比为 <code>34,359,738,368 / 32,768 = 1,048,576&times;</code>（精确 <code>2<sup>20</sup></code> 倍）。</p></details>',
    '    </li>',
    '    <li><span class="badge-diff">★★☆</span> 为什么在 FlashAttention-4 中，反向传播（Backward）比前向传播更加依赖 Blackwell SM100 的 <code>256 KB</code> TMEM 与 <code>tcgen05.mma</code> 2-CTA Cluster 协作模式？',
    '      <details><summary>展开参考思路</summary><p>前向传播仅有 2 次矩阵乘（<code>QKᵀ</code> 与 <code>PV</code>），而反向传播因不保存 <code>P</code> 需先重算 <code>S = QKᵀ</code>，再算 <code>dV, dP, dQ, dK</code> 共 <strong>5 次大矩阵乘</strong>（<code>2.5&times;</code> 工作量），且同时活跃多个大尺寸累加器，在 Hopper 上极易因寄存器不足触发 Spill。Blackwell 的 <code>256 KB</code> TMEM 专门吸收这些大块累加器释放通用寄存器；同时 2-CTA Cluster 允许两个相邻 CTA 共享同一份 SMEM <code>K, V</code> 并在集群内合并部分 <code>dQ</code> 梯度，把本就紧绷的 SMEM 读取流量和竞争激烈的全局 HBM <code>dQ</code> 原子加次数双双减半。</p></details>',
    '    </li>',
    '    <li><span class="badge-diff">★★☆</span> 在 224 SM 的 Vera Rubin 上部署 Llama-3 70B（<code>n_kv = 8</code>）做单请求 <code>B = 1</code>、上下文 <code>S = 32,768</code> 的低延迟代码补全。如果不启用 Split-KV，SM 占用率是多少？至少需要将 <code>K_split</code> 设为多大才能跑满 100% SM 占用率，同时每段分片处理多少个 KV Token？',
    '      <details><summary>展开参考思路</summary><p>不启用 Split-KV 时仅启动 <code>1 &times; 8 = 8</code> 个 CTA，在 224 SM 上占用率低至 <code>8 / 224 = 3.57%</code>（约 <code>3.6%</code>），逾 96% 硬件处于空转。为覆盖 <code>224</code> 个 SM，最小整除切分数为 <code>K_split = 224 / 8 = 28</code>（工程上常取 2 的幂 <strong><code>32</code></strong> 启动 <code>256</code> 个 CTA 达成 100% SM 占用）。当 <code>K_split = 32</code> 时，每个分片恰好扫描 <code>32,768 / 32 = 1,024</code> 个 KV Token，既足够掩盖 HBM4 延迟，又让第二阶段 32 路 LSE Combine 耗时压在微秒级。</p></details>',
    '    </li>',
    '    <li><span class="badge-diff">★★★</span> 你的团队开发了一套全新的“分段滑动窗口 + 动态文档掩码”稀疏注意力架构，仅有 10 天上线窗口，目标部署卡型同时包含 Blackwell B200 与 AMD MI300X。请对比 FlexAttention、PyTorch Helion、TileLang 与 CuTe-DSL 四条技术路线，给出兼顾交付周期、性能与跨平台维护的架构选型方案。',
    '      <details><summary>展开参考思路</summary><p>分阶段双轨更稳妥：(1) <strong>第 1–3 天先出基线</strong>：若掩码可用 <code>BlockMask + score_mod</code> 表达，直接用 <strong>FlexAttention</strong>（B200 走 FA-4 后端，AMD 走 Triton/CK 后端），无需手写底层内核即可完成精度和端到端验证。(2) <strong>第 4–10 天专项优化</strong>：若包含 FlexAttention 难以表达的自定义动态索引或片上状态压缩，首选 <strong>TileLang</strong>（约 80 行代码统一生成 NVIDIA 与 AMD 后端；专注 AMD 时亦可用 <strong>FlyDSL + AITER</strong>），避免仅支持 NVIDIA 的 CuTe-DSL 带来双代码库维护负担；前后置常规融合层则交给 <code>torch.compile</code> 或 <strong>PyTorch Helion</strong>。</p></details>',
    '    </li>',
    '  </ol>',
    '</div>',

    '<h3 id="a2-refs">4. 参考文献</h3>',
    '<ol class="ref-list">',
    '  <li><span class="ref-venue">NeurIPS 2022 / ICLR 2024</span> <strong>Tri Dao et al.</strong> <em>FlashAttention: Fast and Memory-Efficient Exact Attention with IO-Awareness</em> (<a href="https://arxiv.org/abs/2205.14135" target="_blank" rel="noopener noreferrer">arXiv:2205.14135</a>) &amp; <em>FlashAttention-2: Faster Attention with Better Parallelism and Work Partitioning</em> (<a href="https://arxiv.org/abs/2307.08691" target="_blank" rel="noopener noreferrer">arXiv:2307.08691</a>) — Online Softmax、Theorem 2 IO 复杂度证明与序列维并行奠基之作。</li>',
    '  <li><span class="ref-venue">NeurIPS 2024</span> <strong>Jay Shah, Ganesh Bikshandi, Ying Zhang, Vijay Thakkar, Pradeep Ramani, Tri Dao</strong>. <em>FlashAttention-3: Fast and Accurate Attention with Asynchrony and Low-precision</em>（Hopper SM90 TMA+WGMMA、Ping-Pong 调度与 Hadamard FP8）. <a href="https://arxiv.org/abs/2407.08608" target="_blank" rel="noopener noreferrer">arXiv:2407.08608</a></li>',
    '  <li><span class="ref-venue">MLSys 2026</span> <strong>Ted Zadouri et al. (Tri Dao, senior author)</strong>. <em>FlashAttention-4: Algorithm and Kernel Pipelining Co-Design for Asymmetric Hardware Scaling</em>（Blackwell SM100 FMA <code>exp2</code>、条件重缩放、256 KB TMEM / 2-CTA 与 Python CuTe-DSL，B200 1,613 TFLOPS）. <a href="https://arxiv.org/abs/2603.05451" target="_blank" rel="noopener noreferrer">arXiv:2603.05451</a></li>',
    '  <li><span class="ref-venue">Open Source 2025</span> <strong>DeepSeek-AI</strong>. <em>FlashMLA: Efficient MLA Decoding Kernels for Hopper &amp; Blackwell</em>（BF16 seesaw 3,000 GB/s / 660 T；FP8 656 B/层稀疏核 410 T Decode / 640 T Prefill）. <a href="https://github.com/deepseek-ai/FlashMLA" target="_blank" rel="noopener noreferrer">github.com/deepseek-ai/FlashMLA</a></li>',
    '  <li><span class="ref-venue">Open Source 2025</span> <strong>DeepSeek-AI</strong>. <em>DeepGEMM: Clean and Efficient FP8 GEMM Kernels with Fine-Grained Scaling</em>（~300 行 JIT、1&times;128/128&times;128 块缩放与每 128 步 FP32 提精度累加）. <a href="https://github.com/deepseek-ai/DeepGEMM" target="_blank" rel="noopener noreferrer">github.com/deepseek-ai/DeepGEMM</a></li>',
    '  <li><span class="ref-venue">PyTorch 2024–2026</span> <strong>Juechu Dong et al. / PyTorch Team</strong>. <em>FlexAttention</em> (<a href="https://arxiv.org/abs/2412.05496" target="_blank" rel="noopener noreferrer">arXiv:2412.05496</a>), <em>FlexAttention + FlashAttention-4</em> (<a href="https://pytorch.org/blog/flexattention-flashattention-4-fast-and-flexible/" target="_blank" rel="noopener noreferrer">PyTorch Mar 2026</a>) &amp; <em>PyTorch 2.16 Release</em>（<code>torch.compiler.precompile</code> 与 AMD FlyDSL 集成，<a href="https://pytorch.org/blog/pytorch-2-16-release-blog/" target="_blank" rel="noopener noreferrer">PyTorch Dec 2026</a>）.</li>',
    '  <li><span class="ref-venue">PyTorch / Triton / FlashInfer / AMD · Oct–Dec 2026</span> <strong>PyTorch Helion</strong> (<a href="https://pytorch.org/blog/helion/" target="_blank" rel="noopener noreferrer">Helion 博文</a> · <a href="https://github.com/pytorch/helion/releases" target="_blank" rel="noopener noreferrer">Helion Releases</a>) · <strong>Triton</strong> (<a href="https://github.com/triton-lang/triton/releases" target="_blank" rel="noopener noreferrer">Triton Releases</a>) · <strong>FlashInfer</strong> (<a href="https://github.com/flashinfer-ai/flashinfer/releases" target="_blank" rel="noopener noreferrer">FlashInfer Releases</a>) · <strong>NVIDIA <code>cuTile</code> / Tile IR</strong> (<a href="https://docs.nvidia.com/cuda/cutile-python/" target="_blank" rel="noopener noreferrer">cuTile Docs</a> · <a href="https://arxiv.org/abs/2604.23466" target="_blank" rel="noopener noreferrer">arXiv:2604.23466</a>) · <strong>AMD ROCm 10.2 / FlyDSL &amp; AITER</strong> (<a href="https://rocm.docs.amd.com/projects/FlyDSL/en/latest/index.html" target="_blank" rel="noopener noreferrer">FlyDSL</a> · <a href="https://github.com/ROCm/aiter/releases" target="_blank" rel="noopener noreferrer">AITER</a> · <a href="https://rocm.docs.amd.com/en/latest/release/versions.html" target="_blank" rel="noopener noreferrer">ROCm 10.2</a>).</li>',
    '  <li><span class="ref-venue">ICLR 2026</span> <strong>Lei Wang et al.</strong> <em>TileLang: A Composable Tiled Programming Model for AI Systems</em>（静态分后端方言、SM120 NVFP4 与 Metal 4 协作张量）. <a href="https://arxiv.org/abs/2504.17577" target="_blank" rel="noopener noreferrer">arXiv:2504.17577</a> · <a href="https://github.com/tile-ai/tilelang/releases" target="_blank" rel="noopener noreferrer">TileLang Releases</a></li>',
    '  <li><span class="ref-venue">NVIDIA CUTLASS 4.9 · Dec 2026</span> <strong>NVIDIA CUTLASS</strong>. <em>CUTLASS v4.9.0 Release</em>（Rubin 低延迟核、2:4 FP4 稀疏、密集 FP6 与 CuTe-DSL 扩展，<a href="https://github.com/NVIDIA/cutlass/releases/tag/v4.9.0" target="_blank" rel="noopener noreferrer">v4.9.0 Release</a>）&amp; <em>Programmatic Dependent Launch (PDL) Guide</em>（<a href="https://docs.nvidia.com/cutlass/4.7.0/media/docs/cpp/dependent_kernel_launch.html" target="_blank" rel="noopener noreferrer">PDL 文档</a>）.</li>',
    '  <li><span class="ref-venue">arXiv Aug–Dec 2026</span> <strong>Zihao Ye, Tianqi Chen, Luis Ceze et al.</strong> <em>CAKE: Compiler-Agent Co-Design for Frontier Kernel Evolution</em> (<a href="https://arxiv.org/abs/2608.12629" target="_blank" rel="noopener noreferrer">arXiv:2608.12629</a>) · <strong>Dongyun Zou, Song Han et al. (NVIDIA/CMU)</strong> <em>Kernel Design Agents</em> (<a href="https://arxiv.org/abs/2612.38337" target="_blank" rel="noopener noreferrer">arXiv:2612.38337</a>) · <strong>ARTISAN</strong> (<a href="https://arxiv.org/abs/2612.36066" target="_blank" rel="noopener noreferrer">arXiv:2612.36066</a>) · <strong>Kanon</strong> <em>Ascend C Kernel Optimizer</em> (<a href="https://arxiv.org/abs/2612.41831" target="_blank" rel="noopener noreferrer">arXiv:2612.41831</a>) · <strong>The Price of Control</strong> <em>Triton vs CuTe vs CUDA vs PTX Empirical Study</em> (<a href="https://arxiv.org/html/2612.39995" target="_blank" rel="noopener noreferrer">arXiv:2612.39995</a>).</li>',
    '  <li><span class="ref-venue">LMSYS / vLLM / arXiv Oct–Dec 2026</span> <strong>SGLang, NVIDIA &amp; AMD Teams</strong>. <em>SGLang Low-Latency Mode: Kernels and Runtime</em> (<a href="https://www.lmsys.org/blog/2026-10-18-sglang-low-latency-mode/" target="_blank" rel="noopener noreferrer">LMSYS Oct 2026</a>) · <strong>Ant Group &amp; vLLM</strong> <em>Humming Quantized Kernels</em> (<a href="https://vllm.ai/blog/2026-10-21-humming" target="_blank" rel="noopener noreferrer">vLLM Oct 2026</a>) · <strong>Cursor Engineering</strong> <em>MXFP8 MoE Kernels</em> (<a href="https://cursor.com/blog/kernels" target="_blank" rel="noopener noreferrer">cursor.com/blog/kernels</a>).</li>',
    '  <li><span class="ref-venue">Open Book 2026</span> <strong>李博杰 (Bojie Li)</strong>. 《深入理解 AI Infra：量化分析与系统设计》（算子微架构、片上复用与运行时消泡方法论）. <a href="https://github.com/bojieli/ai-infra-book" target="_blank" rel="noopener noreferrer">github.com/bojieli/ai-infra-book</a> · <a href="https://bojieli.github.io/ai-infra-book/" target="_blank" rel="noopener noreferrer">在线阅读</a></li>',
    '</ol>'
  ].join('\n');


  /* ------------------------------------------------------------------------
     Chapter A3: 推理引擎内核、分层 KV 缓存与调度架构
     (Inference Engine Internals, Hierarchical KV & Scheduling)
     ------------------------------------------------------------------------ */
  var a3Html = [
    '<div class="reading-guide">',
    '  <p class="reading-guide-title">阅读指引 · 本章定位与前置知识</p>',
    '  <ul>',
    '    <li><strong>适用角色</strong>：AI Infra / 系统工程师（全章精读）、Agent 系统工程师（重点掌握前缀缓存物理机制、分层 KV 回灌延迟账本与 SLO 路由设计）。</li>',
    '    <li><strong>前置知识</strong>：已掌握 <a class="cross-link" href="#a1">A1</a> 屋顶线拐点公式与 <a class="cross-link" href="#a2">A2</a> 分段 CUDA Graph / FlashAttention 概念，理解 Transformer 自回归生成流程。</li>',
    '    <li><strong>本章主线</strong>：先用算术强度与饱和批 <code>B*</code> 量化 Prefill（TTFT）与 Decode（TPOT/ITL）的物理分化，建立覆盖 <strong>MHA / GQA / DeepSeek MLA / Qwen3-Next GDN / Gemma 3 5:1 SWA / Kimi Linear 3:1 KDA</strong> 的 KV 显存账本。随后拆解 PagedAttention、Continuous Batching、Unified Chunked Prefill 与 RadixAttention 四大原语，解析 <strong>vLLM V1（多进程 EngineCore）、SGLang（零开销 1-Step-Ahead 调度器）与 TensorRT-LLM</strong> 的内部引擎架构。最后展开<strong>四级分层 KV 卸载（LMCache / Mooncake Store / SGLang HiCache / NVIDIA Dynamo KVBM + NIXL）</strong>与 32K 前缀回灌延迟计算。</li>',
    '  </ul>',
    '</div>',

    '<details class="optional-primer">',
    '  <summary><span>首次部署推理引擎？3 分钟单卡 8B vllm serve + curl SSE + /metrics 极速上手（衔接 F2 / A7 / A8）</span><span class="primer-badge">前置补课 · 单卡上手</span></summary>',
    '  <div class="optional-primer-body">',
    '    <p>如果对 Prefill/Decode 张量流与 KV Cache 基本概念还不熟悉，建议先读 <a class="cross-link" href="#f2">F2 · Transformer 与 KV Cache 第一课</a>。若你在 24 GB+ 单卡（如 RTX 4090 / L40S / A100）上想先亲手跑通一个开放 API 端点再深究引擎内核，只需下面三条命令：</p>',
    '    <pre class="code-block" data-title="quickstart_vllm_8b.sh"><code data-lang="bash"># 1. 启动单卡 8B 推理服务（开启前缀缓存与分块预填充）\n' +
    'vllm serve meta-llama/Llama-3.1-8B-Instruct \\\n' +
    '  --port 8000 --max-model-len 8192 --enable-prefix-caching --enable-chunked-prefill\n' +
    '\n' +
    '# 2. 发起流式 SSE 对话请求（注意 -N 禁用 curl 本地缓冲以实时观察 TTFT/ITL）\n' +
    'curl -N http://localhost:8000/v1/chat/completions \\\n' +
    '  -H "Content-Type: application/json" \\\n' +
    '  -d \'{"model":"meta-llama/Llama-3.1-8B-Instruct","stream":true,"messages":[{"role":"user","content":"用三句话解释 PagedAttention"}]}\'\n' +
    '\n' +
    '# 3. 实时查看引擎内部 KV 显存水位、排队深度与前缀命中率\n' +
    'curl -s http://localhost:8000/metrics | grep -E "gpu_cache_usage_perc|num_requests_waiting|prefix_cache_hits|time_to_first_token"</code></pre>',
    '    <p>单卡跑通后：想进阶 <strong>K8s 集群编排、EPP 路由、冷启动、API 网关与开环压测</strong> 请读 <a class="cross-link" href="#a7">A7 · 生产推理平台工程</a>；想做 <strong>消费级显卡 / Mac MLX 本地部署、量化选型与多模态 VLM 服务</strong> 请读 <a class="cross-link" href="#a8">A8 · 本地部署、量化与多模态推理</a>。</p>',
    '  </div>',
    '</details>',

    '<div class="problem-opener">',
    '  <p class="problem-opener-label">OPENING ENGINEERING PUZZLE · 线上推理值班台的三通急警</p>',
    '  <p>凌晨两点，推理服务值班面板连续弹出三条看似独立的 P0 告警，恰好对应现代推理引擎必须同时解决的三类核心约束：</p>',
    '  <p><strong>告警一（141 GB H200 仅撑 40 路 4K 并发即触发抢占）：</strong>单张 <strong>H200 SXM（<code>141 GB</code> HBM3e）</strong>部署 FP8 权重的 Llama-3 70B（权重 <code>70.55 GB</code>，预留 <code>14.45 GB</code> 给框架与激活，净余 <code>56 GB</code> KV 池）。接入 40 条长度 <code>4,096</code> tokens 的 BF16 KV 请求后，KV Cache 已占用 <code>40 &times; 1.342 GB = 53.69 GB</code>（<code>50.00 GiB</code>），第 41 条请求到达便触发频繁抢占。若沿用早期按最大长度静态预分配的方案，内外部碎片还会额外浪费 <strong><code>60–80%</code></strong> 的显存。</p>',
    '  <p><strong>告警二（一条 16K RAG 请求让正在生成的 30 个用户同时卡顿逾 300 ms）：</strong>原本稳定在 <code>28 ms/tok</code> 字间延迟（ITL）的对话节点，因为新到一条 <code>16,384</code> tokens 的长文档检索 Prompt，GPU 停下所有正在进行的 Decode 步先跑完该条 Prefill，导致整批在线用户同时遭遇超过 <code>300 ms</code> 的生成停顿（Generation Stall）。</p>',
    '  <p><strong>告警三（多轮 Agent 返回的 32K 前缀被迫重算 4 秒，而跨节点拉回仅需 119 ms）：</strong>长程编码 Agent 在第 8 轮发回包含 <code>32,768</code> tokens 共享代码库的前缀（FP8 KV 仅占 <strong><code>5.37 GB</code> / <code>5.00 GiB</code></strong>）。由于该前缀刚被本地 HBM LRU 淘汰，单张 H200 FP8 被迫耗时 <strong><code>3.59–4.69 秒</code></strong> 重算整个 32K Prefill。若将其异步保存在主机内存或跨机 RDMA KV 池中，单向拉回 HBM 只需 <strong><code>107–119 ms</code></strong>，TTFT 可提速 <strong><code>30&times;–44&times;</code></strong>（前缀失配对 API 账单的 <code>5.83&times;</code> 放大效应见 <a class="cross-link" href="#c2">C2 上下文工程</a>）。现代推理引擎的架构演进，正是为了用系统化机制解决这三类问题。</p>',
    '</div>',

    '<h2 id="a3-prefill-decode">一、核心机制：Prefill 与 Decode 的物理分野与饱和批阈值 B*</h2>',
    '<p>任何自回归大语言模型请求在物理上都分为两个截然不同的阶段：<strong>Prefill（预填充）</strong>一次性并行处理整段长度为 <code>L_prompt</code> 的提示词、构建全部历史 KV Cache 并产出第一个输出 Token；随后进入 <strong>Decode（解码）</strong>，每步仅将上一步生成的 <code>1</code> 个 Token 喂入模型，逐字自回归扩展直至遇到 <code>&lt;EOS&gt;</code>。把 <a class="cross-link" href="#a1">A1</a> 的屋顶线方程代入线性投影层，就能清楚看出两个阶段的硬件瓶颈差异：</p>',

    '<div class="formula-card">',
    '  <div class="formula-header">',
    '    <span>Prefill vs Decode 线性层算术强度与算力饱和批阈值 B*</span>',
    '    <span class="formula-tag">PREFILL / DECODE · A3</span>',
    '  </div>',
    '  <div class="formula-expr">' +
    'F_lin(B)  ≈ 2 · P_act · B            [单步并行 B 个 Token 的线性层 FLOPs]\n' +
    'R_weight  ≈ P_act · b_w              [权重 HBM 读取字节；短上下文下主导 R]\n' +
    'I_linear  = F_lin / R_weight ≈ 2·B / b_w           [算术强度, FLOPs/Byte]\n' +
    'B*        = I* · b_w / 2 = (Π_dense / β) · (b_w / 2)   [跨入算力区的饱和批阈值]' +
    '</div>',
    '  <dl class="formula-legend">',
    '    <div><dt>P_act</dt><dd>每 Token 激活线性参数量（稠密模型为总参 <code>P</code>；MoE 小批按激活专家并集估算）</dd></div>',
    '    <div><dt>b_w</dt><dd>权重单参数字节宽：BF16 = <code>2.0 B</code>，FP8 = <code>1.0 B</code>，纯 FP4 = <code>0.5 B</code>，NVFP4 = <code>0.5625 B</code></dd></div>',
    '    <div><dt>B</dt><dd>单前向步有效并行 Token 总数（Prefill 为提示词总长度；Decode 为并发请求批大小）</dd></div>',
    '    <div><dt>B*</dt><dd>当 <code>B &lt; B*</code> 时处于带宽受限区（加并发几乎不增加权重读取时间）；跨过 <code>B*</code> 后算力打满，继续加并发会线性拉长 TPOT</dd></div>',
    '  </dl>',
    '  <p class="formula-intuition"><strong>反直觉的硬件结论：</strong>在 H100/H200/B200 上把权重从 BF16 量化到 FP8，单请求延迟减半，但饱和批阈值 <code>B*</code> <strong>完全不变</strong>（算力翻倍 <code>2&times;</code> 与字节减半 <code>0.5&times;</code> 精确抵消）。直到 <strong>GB300 NVFP4</strong> 与 <strong>Vera Rubin FP8/NVFP4</strong> 打破 <code>2&times;</code> 对称比例，<code>B*</code> 才被推升至 <code>456–527</code>。</p>',
    '</div>',

    '<h3 id="a3-saturation-batch">1. 六代主力芯片的线性层饱和批阈值 B* 精确对照</h3>',
    '<p>把 <a class="cross-link" href="#a1/a1-gpu-specs">A1 六代芯片表</a> 的稠密拐点 <code>I*</code> 代入 <code>B* = I* &middot; b_w / 2</code>，即可得到六代硬件对应的线性层饱和批阈值：</p>',

    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr>',
    '        <th scope="col">硬件平台（单卡口径）</th>',
    '        <th scope="col" class="num">BF16 (b_w=2 B)</th>',
    '        <th scope="col" class="num">FP8 (b_w=1 B)</th>',
    '        <th scope="col" class="num">纯 FP4 (0.5 B)</th>',
    '        <th scope="col" class="num">NVFP4 (0.5625 B)</th>',
    '        <th scope="col">调度与批大小架构洞察</th>',
    '      </tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>H100 SXM</strong> (<code>3.35 TB/s</code>)</td><td class="num"><strong>295.4</strong></td><td class="num"><strong>295.4</strong></td><td class="num">—</td><td class="num">—</td><td>FP8 算力 <code>2&times;</code> 与位宽 <code>0.5&times;</code> 精确抵消，<code>B*</code> 不变</td></tr>',
    '      <tr><td><strong>H200 SXM</strong> (<code>4.80 TB/s</code>)</td><td class="num"><strong>206.1</strong></td><td class="num"><strong>206.1</strong></td><td class="num">—</td><td class="num">—</td><td>HBM3e 带宽提升 <code>1.43&times;</code>，把 <code>B*</code> 压低 <code>30%</code>，更易饱和算力</td></tr>',
    '      <tr><td><strong>HGX/DGX B200</strong> (<code>8.0 TB/s</code>)</td><td class="num"><strong>281.3</strong></td><td class="num"><strong>281.3</strong></td><td class="num"><strong>281.3</strong></td><td class="num"><strong>316.4</strong></td><td>NVFP4 计入微缩放字节 <code>0.5625 B</code> 使 <code>B*</code> 温和上浮 <code>12.5%</code></td></tr>',
    '      <tr><td><strong>GB200 NVL72</strong> (<code>8.0 TB/s</code>)</td><td class="num"><strong>312.5</strong></td><td class="num"><strong>312.5</strong></td><td class="num"><strong>312.5</strong></td><td class="num"><strong>351.6</strong></td><td>更高核心主频（<code>2,500 T</code> BF16）略微拉高饱和门槛</td></tr>',
    '      <tr><td><strong>GB300 NVL72</strong> (<code>8.0 TB/s</code>)</td><td class="num"><strong>312.5</strong></td><td class="num"><strong>312.5</strong></td><td class="num"><strong>468.8</strong></td><td class="num"><strong>527.3</strong></td><td>NVFP4 稠密算力增至 <code>1.5&times;</code>（<code>15,000 T</code>），要求更大并发批</td></tr>',
    '      <tr><td><strong>Vera Rubin NVL72</strong> (<code>19.2 TB/s</code>)</td><td class="num"><strong>208.3</strong></td><td class="num"><strong>455.7</strong></td><td class="num"><strong>455.7</strong></td><td class="num"><strong>512.7</strong></td><td>FP8 算力是 BF16 的 <strong><code>4.375&times;</code></strong>（<code>17.5P</code> vs <code>4P</code>），FP8/NVFP4 <code>B*</code> 较 BF16 升至 <strong><code>2.2&times;–2.5&times;</code></strong></td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',

    '<h3 id="a3-slo-tension">2. TTFT vs TPOT/ITL 与 Goodput 吞吐—延迟帕累托前沿</h3>',
    '<p>上述 <code>B*</code> 门槛直接衍生出在线大模型服务的三大核心指标及其内在权衡：</p>',
    '<ul>',
    '  <li><strong>TTFT（Time To First Token，首字延迟）</strong>：受 <strong>Prefill 算力</strong>与排队等待时间支配。一条 <code>2,048</code> Token 的提示词单请求就能让 <code>B</code> 超过 <code>B*</code> 打满 Tensor Core；如果同时到达 4 条长 Prefill 并堆在一起执行，每条请求的 TTFT 会近乎线性翻 4 倍。</li>',
    '  <li><strong>TPOT（Time Per Output Token）与 ITL（Inter-Token Latency，字间延迟）</strong>：受 <strong>Decode 显存带宽</strong>与批次大小 <code>B</code> 支配。在 <code>B &lt; B*</code> 的带宽受限区间内，每多并发 1 条请求，读取固定权重的时间由更多请求分摊，系统总吞吐近线性上升，单用户 TPOT 仅因 KV 读取增量温和上升。直到 <strong>(a) 显存被 KV Cache 填满（<code>B = B_max</code>）</strong> 或 <strong>(b) 并发触达 <code>B*</code> 跨入算力区</strong>，单用户 ITL 才开始明显恶化。</li>',
    '  <li><strong>Goodput（达标有效吞吐）才是真正的优化目标</strong>：一味调高 <code>max_num_seqs</code> 刷高离线总 tok/s 并不等价于线上体验——若业务要求 <code>TTFT &le; 800 ms</code> 且 <code>P99 ITL &le; 50 ms</code>，任何超出 SLO 的请求都不算有效产出。推理调度器的核心任务，是在 TTFT 与 ITL 双约束下最大化每张 GPU 的 <strong>Goodput</strong>。</li>',
    '</ul>',
    '<p>从排队论（Little’s Law：平均在途并发 <code>B_avg = &lambda; &middot; T_service</code>）的角度看，当请求到达率 <code>&lambda;</code> 接近系统吞吐上限（负载率 <code>&rho; &rarr; 85–90%</code>）时，等待队列与 TTFT 并非线性增长，而是呈陡峭的<strong>曲棍球棒（Hockey-Stick）曲线上升</strong>。因此不同业务应选用不同的并发水位与调度策略：</p>',
    '<div class="compare-grid">',
    '  <div class="compare-col" data-tone="info">',
    '    <p class="compare-col-title">在线交互 / 实时 Agent（严格 TTFT + ITL SLO）</p>',
    '    <ul>',
    '      <li><strong>核心目标</strong>：守住 <code>TTFT &le; 500–1,000 ms</code> 与 <code>P99 ITL &le; 35–50 ms</code>，将 GPU 负载率控制在 <code>65–75%</code> 留出突发缓冲，避免排队失控。</li>',
    '      <li><strong>关键杠杆</strong>：较小 Chunk 预算（<code>C = 1,024–2,048</code>）、Prefix Caching + Cache-Aware 亲和路由、FP8/NVFP4 量化降带宽，必要时叠加投机解码（见 <a class="cross-link" href="#a4">A4</a>）。</li>',
    '      <li><strong>准入控制</strong>：当 <code>waiting</code> 队列估算等待耗时已超 SLO 红线时主动限流或溢出转发，避免全员超时导致 Goodput 归零。</li>',
    '    </ul>',
    '  </div>',
    '  <div class="compare-col" data-tone="ok">',
    '    <p class="compare-col-title">离线批处理 / RL 轨迹采样（最大化总吞吐）</p>',
    '    <ul>',
    '      <li><strong>核心目标</strong>：对单请求 TTFT 较为宽容，核心是让有效并发批 <code>B</code> 越过硬件拐点 <code>B*</code>（GB300/Rubin FP4 需达到 <code>500+</code>），充分利用每美元算力。</li>',
    '      <li><strong>关键杠杆</strong>：放大 <code>max_num_batched_tokens</code>（<code>4,096–16,384</code>）与 <code>max_num_seqs</code>，开启 FP8 KV Cache 与大批量并行采样（CoW 零拷贝共享 Prompt 物理页）。</li>',
    '      <li><strong>长尾治理</strong>：按预估输出长度分桶排队，减少高方差思维链（CoT）在最后 5% 长尾阶段拖低整卡批大小（见 <a class="cross-link" href="#b6">B6 规模化 RL 基础设施</a>）。</li>',
    '    </ul>',
    '  </div>',
    '</div>',

    '<h2 id="a3-kv-math">二、KV Cache 显存精算：MHA / GQA / MLA / Gemma SWA / Kimi KDA 全账本</h2>',
    '<p>提高并发批 <code>B</code> 是把低利用率 Decode 推向算力拐点 <code>B*</code> 的主要途径，而单卡显存扣除权重和 <code>10–15%</code> 安全垫后的剩余空间是固定的，因此<strong>单个 Token 的 KV Cache 占用字节数 <code>KV_tok</code></strong> 以倒数关系决定了并发上限 <code>B_max = M_avail_kv / (S_avg &middot; KV_tok)</code>。近年来模型架构围绕压缩 <code>KV_tok</code> 演化出五条主要路线（矩阵推导见 <a class="cross-link" href="#b1">B1</a>）：</p>',

    '<div class="formula-card">',
    '  <div class="formula-header">',
    '    <span>五大注意力家族的单 Token KV Cache 精确字节公式（128K = 131,072 tokens）</span>',
    '    <span class="formula-tag">KV CACHE LEDGER · A3</span>',
    '  </div>',
    '  <div class="formula-expr">' +
    '① 标准 MHA / GQA / MQA： KV_tok = 2 · L · n_kv · d_h · b_kv\n' +
    '② DeepSeek MLA (BF16)： KV_tok = L · (d_c + d_h^R) · 2     [L=61, d_c=512, d_h^R=64 ⇒ 70,272 B]\n' +
    '③ FlashMLA 生产 FP8：    每层 512×1 + 64×2 (BF16 RoPE) + 16 (4×FP32 scale) = 656 B ⇒ 40,016 B/tok\n' +
    '④ 混合 SWA (Gemma 3)：   KV(S) = 2·L_glob·n_kv·d_h·b_kv·S + 2·L_loc·n_kv·d_h·b_kv·min(S, W)\n' +
    '⑤ 混合线性 (GDN / KDA)： KV(S) = KV_attn_layers · S + M_recurrent_state   [75% 层 O(1) 常数状态]' +
    '</div>',
    '  <dl class="formula-legend">',
    '    <div><dt>b_kv</dt><dd>KV 缓存元素精度：BF16 = <code>2.0 B</code>，FP8 = <code>1.0 B</code>，NVFP4 = <code>0.5625 B</code>（KV 量化敏感度与 Attention Sink 见 <a class="cross-link" href="#a4">A4</a>）</dd></div>',
    '    <div><dt>656 B/层</dt><dd>FlashMLA 生产布局对 RoPE 位置分支保留 BF16 以保持长程位置精度，对 512 维潜变量做细粒度 FP8 量化，全模型 128K 仅 <code>5.24 GB</code></dd></div>',
    '    <div><dt>5:1 SWA (W=1024)</dt><dd>Gemma 3 27B（<code>L=62</code>）仅设 <code>10</code> 层全局注意力，其余 <code>52</code> 层局部窗口限制在 <code>W=1,024</code>（局部上限恒定仅 <code>436.2 MB</code>）</dd></div>',
    '    <div><dt>3:1 KDA / GDN</dt><dd>75% 线性注意力层只需维护固定尺寸递归状态矩阵（Qwen3-Next <code>37.75 MB</code>、Kimi Linear <code>25.17 MB</code>），不随上下文增长</dd></div>',
    '  </dl>',
    '  <p class="formula-intuition"><strong>架构带来的数量级差异：</strong>在 <code>128K</code>（<code>131,072</code> tokens）长上下文下单条请求，DeepSeek-V3 若用反事实 MHA 需占 <code>523.99 GB</code>（超 6.5 张 H100），而 MLA + FlashMLA FP8 仅需 <strong><code>5.24 GB</code></strong>（压缩 <strong><code>99.90&times;</code></strong>）。Kimi Linear 48B 凭借 3:1 KDA+MLA 将单条 128K 进一步压至 <strong><code>1.23 GB</code></strong>，在 <code>1M</code> 上下文下实测 TPOT 提速 <strong><code>6.3&times;</code></strong>（<code>1.84 ms</code> vs <code>11.48 ms</code>）。</p>',
    '</div>',

    '<h3 id="a3-kv-architectures">1. 跨代主流模型完整 KV Cache 显存精算表</h3>',
    '<p>下表按统一字节口径（<code>128K = 131,072</code> tokens，<code>4K = 4,096</code> tokens，同时列出十进制 <code>GB</code> 与二进制 <code>GiB</code>）核对十一组代表性模型与精度配置，与 <a class="cross-link" href="#overview/kv-comparison">导读总表</a> 及下方计算器口径一致：</p>',

    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr>',
    '        <th scope="col">模型与注意力机制</th>',
    '        <th scope="col">精确结构布局</th>',
    '        <th scope="col" class="num">单 Token 字节<br>(KiB)</th>',
    '        <th scope="col" class="num">固定状态 /<br>局部上限</th>',
    '        <th scope="col" class="num">4K (4,096) KV</th>',
    '        <th scope="col" class="num">128K (131,072) KV<br>(GB / GiB)</th>',
    '        <th scope="col">相对压缩比与工程意义</th>',
    '      </tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>Llama-3 70B · GQA-8</strong> (BF16)</td><td><code>L=80, n_kv=8, d_h=128</code></td><td class="num">327,680 B<br>(320.0 KiB)</td><td class="num">0</td><td class="num">1.342 GB<br>(1.25 GiB)</td><td class="num"><strong>42.95 GB</strong><br>(40.00 GiB)</td><td>比 64 头 MHA 省 <code>8.00&times;</code>；1&times;H200 仅撑 ~40 路 4K</td></tr>',
    '      <tr><td><strong>Llama-3 70B · GQA-8</strong> (FP8)</td><td><code>2&times;80&times;8&times;128&times;1</code></td><td class="num">163,840 B<br>(160.0 KiB)</td><td class="num">0</td><td class="num">0.671 GB<br>(0.625 GiB)</td><td class="num"><strong>21.47 GB</strong><br>(20.00 GiB)</td><td>比 BF16 再省 <code>2.00&times;</code>；1&times;H200 并发翻倍至 ~80 路</td></tr>',
    '      <tr><td><strong>Llama-3 70B · GQA-8</strong> (NVFP4)</td><td><code>2&times;80&times;8&times;128&times;0.5625</code></td><td class="num"><strong>92,160 B</strong><br>(90.0 KiB)</td><td class="num">0</td><td class="num">0.377 GB<br>(0.352 GiB)</td><td class="num"><strong>12.08 GB</strong><br>(11.25 GiB)</td><td>比 BF16 省 <code>3.56&times;</code>，单张 GB300/Rubin 可扛百路长并发</td></tr>',
    '      <tr><td>DeepSeek-V3 · 反事实 MHA</td><td><code>L=61, n_h=128, d_h=128</code></td><td class="num">3,997,696 B<br>(3,904 KiB)</td><td class="num">0</td><td class="num">16.37 GB</td><td class="num">523.99 GB<br>(488.00 GiB)</td><td><code>1.00&times;</code> 基准（单条 128K 超出 6.5 张 H100 显存）</td></tr>',
    '      <tr><td>DeepSeek-V3 · 反事实 GQA-16 / 8</td><td><code>n_kv=16 / n_kv=8</code></td><td class="num">499.7 / 249.9 KB</td><td class="num">0</td><td class="num">2.05 / 1.02 GB</td><td class="num">65.50 / 32.75 GB</td><td>较 MHA 省 <code>8.00&times;</code> / <code>16.00&times;</code>（仍偏重）</td></tr>',
    '      <tr><td><strong>DeepSeek-V3 · MLA</strong> (BF16)</td><td><code>61&times;(512+64)&times;2</code></td><td class="num"><strong>70,272 B</strong><br>(68.6 KiB)</td><td class="num">0</td><td class="num">0.288 GB</td><td class="num"><strong>9.21 GB</strong><br>(8.58 GiB)</td><td>较 MHA 省 <strong><code>56.89&times;</code></strong>（<code>-98.24%</code>），同时保持 128 头表达力</td></tr>',
    '      <tr><td><strong>DeepSeek-V3 · FlashMLA</strong> (FP8)</td><td><code>61&times;656 B/层</code></td><td class="num"><strong>40,016 B</strong><br>(39.1 KiB)</td><td class="num">0</td><td class="num">0.164 GB</td><td class="num"><strong>5.24 GB</strong><br>(4.88 GiB)</td><td>较 MHA 压缩 <strong><code>99.90&times;</code></strong>（<code>-99.00%</code>），生产高并发标杆</td></tr>',
    '      <tr><td><strong>Qwen3-Next 80B · 3:1 GDN</strong></td><td>12 全注意 + 36 GDN</td><td class="num"><strong>24,576 B</strong><br>(24.0 KiB)</td><td class="num">37.75 MB<br>(36.0 MiB)</td><td class="num">0.138 GB</td><td class="num"><strong>3.26 GB</strong><br>(3.04 GiB)</td><td>75% 线性层 <code>O(1)</code> 常数状态，超长上下文近线性扩展</td></tr>',
    '      <tr><td><strong>Gemma 3 27B · 5:1 SWA</strong> (BF16)</td><td>10 全局 + 52 局部 (<code>W=1024</code>)</td><td class="num">81,920 B<br>(仅全局层)</td><td class="num">436.2 MB<br>(局部封顶)</td><td class="num">0.772 GB</td><td class="num"><strong>11.17 GB</strong><br>(10.41 GiB)</td><td>较 62 层全 GQA（<code>66.57 GB</code>）省 <strong><code>5.96&times;</code></strong>（<code>-83.2%</code>）</td></tr>',
    '      <tr><td><strong>Kimi Linear 48B · 3:1 KDA+MLA</strong></td><td>8 MLA + 24 KDA</td><td class="num"><strong>9,216 B</strong><br>(9.0 KiB)</td><td class="num">25.17 MB<br>(24.0 MiB)</td><td class="num">0.063 GB</td><td class="num"><strong>1.23 GB</strong><br>(1.15 GiB)</td><td>较 32L 纯 MLA（<code>4.83 GB</code>）再省 <strong><code>75%</code></strong>；1M TPOT 快 <strong><code>6.3&times;</code></strong></td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',
    '<p><strong>混合注意力架构给显存管理器带来的新挑战（Hybrid KV Cache Manager）：</strong>早期 PagedAttention 默认模型所有层的 KV 页形状完全一致且生命周期单调增长，但 Gemma 3 5:1 SWA、Qwen3-Next 3:1 GDN 和 Kimi Linear 3:1 KDA 打破了这一前提。同一模型内的三类异构层需要分别管理：</p>',
    '<ul>',
    '  <li><strong>全局全注意力层</strong>：从第 <code>0</code> 到 <code>S</code> 的全部逻辑页都必须保留到请求结束。</li>',
    '  <li><strong>局部滑动窗口层（SWA，<code>W = 1,024</code>）</strong>：序列超过 <code>1,024</code> tokens 后，滑出窗口左侧的旧页必须像环形缓冲区一样就地回收，否则 52 层局部页会白白浪费省下的 <code>55.4 GB</code> 显存。</li>',
    '  <li><strong>线性递归状态层（GDN / KDA）</strong>：每条活跃请求只占一份固定大小的状态槽（<code>37.75 MB</code> 或 <code>25.17 MB</code>），且每步就地覆写（In-Place Mutation）。为了支持前缀缓存，引擎需按固定块边界（如每 <code>256</code> 或 <code>512</code> tokens）对状态打快照（State Checkpoint），才能在多轮命中前缀时无重算回滚。</li>',
    '</ul>',
    '<p>为此，vLLM V1 与 SGLang 均引入了<strong>分层组异构页池（Hybrid KV Page Groups）</strong>，将不同注意力类型的层映射为统一字节大小的页组，消除跨池显存碎片。</p>',

    '<h3 id="a3-kv-concurrency">2. 回到告警一：单卡并发精算与 16-Token 物理页对齐</h3>',
    '<p>复盘开篇告警一：在 <code>1&times; H200 (141 GB)</code> 上部署 Llama-3 70B FP8（权重 <code>70.55 GB</code>，留出 <code>14.45 GB</code> 框架缓冲，净可用 KV 显存 <code>56.00 GB</code>）。若 KV 采用 BF16（<code>327,680 B/tok</code>）并按 <code>16 tokens / block</code> 组织，每个物理页帧占 <code>5.243 MB</code>（<code>5.00 MiB</code>），整卡可切分 <code>10,681</code> 页。每条 <code>4,096</code> Token 请求需要 <code>256</code> 页（<code>1.342 GB</code> / <code>1.25 GiB</code>），因此 40 条并发就占满 <code>53.69 GB</code>，稳态最大并发约 <strong><code>40</code> 路</strong>，远低于 H200 的算力拐点 <code>B* = 206.1</code>。此时仅需将 KV 切换为 <strong>FP8 KV（<code>163,840 B/tok</code>）</strong>，每页减半至 <code>2.621 MB</code>，稳态并发上限即翻倍至 <strong><code>~80</code> 路</strong>，单卡吞吐随之提升近一倍。下方嵌入的 <strong>KV Cache 与最大批大小估算器（Calc 1）</strong>支持实时调整长度与精度，验证不同配置下的并发边界：</p>',
    '<div class="lab-mount" data-lab="calc-1" data-mode="kv"></div>',

    '<h2 id="a3-memory-scheduling">三、核心显存管理与调度原语：从分页到前缀树复用</h2>',
    '<p>算清静态页数只是第一步；让线上集群把显存利用率推至 <code>96%+</code> 且不出现长尾卡顿的，是现代推理引擎赖以立身的四大核心原语。</p>',

    '<h3 id="a3-paged-continuous">1. PagedAttention（虚拟分页与 CoW）与 Continuous Batching</h3>',
    '<ul>',
    '  <li><strong>PagedAttention（vLLM，ACM SOSP 2023，<code>arXiv:2309.06180</code>）</strong>：借鉴操作系统虚拟内存分页，将每条请求的逻辑 KV 序列切分为固定大小（常见 <code>16</code>、<code>32</code> 或 <code>64</code> tokens）的逻辑块，通过轻量 <strong>Block Table（页表）</strong>动态映射到 HBM 中不连续的物理页帧。这消除了按 <code>max_model_len</code> 静态预分配的浪费与变长请求退出后的外部空洞，将 KV 显存碎片率从 <strong><code>60–80%</code></strong> 降至 <strong><code>&lt; 4%</code></strong>（仅剩尾页平均半页的内碎片）。同时支持基于引用计数的 <strong>Copy-on-Write（CoW，写时复制）</strong>，并行采样（<code>n &gt; 1</code>）、束搜索与共享系统提示词只需在分叉尾页触发拷贝。</li>',
    '  <li><strong>Continuous Batching（迭代级连续批处理，Orca，USENIX OSDI 2022）</strong>：取代了早期静态请求级批处理（整批必须等待最长请求生成 <code>&lt;EOS&gt;</code>，短请求槽位空转）。迭代级调度在<strong>每个前向步结束后重新编排批次</strong>：生成结束的请求立即释放 KV 页，等待队列的新请求下一步即可补入空位，使重尾分布的真实流量也能保持较高 GPU 利用率。</li>',
    '</ul>',

    '<h3 id="a3-chunked-radix">2. Unified Chunked Prefill（Sarathi-Serve）与 RadixAttention 前缀树</h3>',
    '<ul>',
    '  <li><strong>Unified Chunked Prefill（统一分块预填充，Sarathi-Serve，OSDI 2024，<code>arXiv:2403.02310</code>）</strong>：直接解决开篇告警二的 <code>&gt;300 ms</code> 停顿。传统调度要么“Prefill 优先”阻塞全部 Decode，要么“Decode 优先”拖慢新请求 TTFT。Sarathi-Serve 把任意长 Prefill 切分成固定 <strong>Token 预算（Chunk Budget <code>C</code>，典型 <code>512–2,048</code> tokens）</strong>的微块，与当前所有在途 Decode 的 <code>B_dec</code> 个单 Token 合并进同一迭代步一起前向。这带来两项收益：一是将单步最坏 ITL 封顶在 <code>T_step(C)</code> 内，消除百毫秒级生成停顿；二是借 <code>C - B_dec</code> 个 Prefill Token 把带宽受限的 Decode 线性层算术强度推过 <code>B*</code>，顺带利用空闲的 Tensor Core（称作“Piggybacking 搭便车”）。</li>',
    '  <li><strong>RadixAttention（LRU 基数前缀树，SGLang，NeurIPS 2024，<code>arXiv:2312.07104</code>）</strong>：在多轮对话、Few-shot 模板与长程编码 Agent 中，请求结束并不意味着昂贵的 Prefill KV 要立刻丢弃。SGLang 将已释放但仍留在 HBM 中的 KV 页组织为一棵 <strong>按 LRU 淘汰的压缩基数树（Radix Tree）</strong>（边存 Token 片段，叶节点按最近使用时间挂在淘汰队列）。新请求到达时沿树做最长公共前缀匹配（Longest Prefix Match）：命中节点引用计数 <code>+1</code> 锁定，零拷贝、零计算跳过命中前缀的 Prefill；显存紧缺时，只从引用计数为 <code>0</code> 的树叶按 LRU 顺序回收。注意前缀树要求<strong>逐 Token 字节级一致</strong>，在头部插入动态时间戳或打乱工具 JSON 键顺序都会使前缀分叉失效（输入账单上升 <code>5.83&times;</code>，见 <a class="cross-link" href="#c2">C2</a>）。</li>',
    '</ul>',
    '<p><strong>物理块尺寸（<code>block_size = 16</code> vs <code>64</code>）的权衡与 vLLM 默认值变更：</strong>较小的块（如 <code>16</code> tokens）尾块平均浪费少（<code>8</code> tokens）、前缀匹配粒度更细，但会让 Block Table 条目膨胀 <code>4&times;</code>，在长上下文下削弱 L2 局部性与硬件 TMA 突发长度。增大到 <strong><code>block_size = 64</code></strong> 能对齐 Hopper/Blackwell 上 WGMMA/TMA（也是 DeepSeek FlashMLA 的标准块长），提升注意力访存效率，代价仅是每条序列多出平均 <code>24</code> tokens 的尾块碎片（在 <code>4K–128K</code> 场景下不足 <code>0.6%</code>）。因此 <strong>vLLM 从 <code>v0.34–v0.36.0</code> 起将默认 <code>--block-size</code> 从 <code>16</code> 提升至 <code>64</code></strong>（ROCm Paged Attention 仍保留 <code>16</code>）；旧脚本中若无极短前缀需求，建议移除硬编码的 <code>--block-size 16</code>。</p>',
    '<p>将这四大原语串联进时间维度，下面六步时间线展示了现代推理引擎单个前向迭代步（<code>Step t &rarr; Step t+1</code>）内部的主要协作：</p>',
    '<ol class="step-timeline">',
    '  <li class="step-item">',
    '    <div class="step-head"><span class="step-num">STAGE 01</span><span class="step-title">前端异步接入、分词与队列入栈</span><span class="step-badge">独立 Frontend 进程 · 零 GIL 干扰</span></div>',
    '    <div class="step-body">HTTP 网关收到请求后在独立 CPU 进程完成 BPE 分词与参数校验，将纯整数 Token ID 序列通过零拷贝 ZMQ 通道投递进 <code>EngineCore</code> 的等待队列，全程不抢占 GPU 调度线程周期。</div>',
    '  </li>',
    '  <li class="step-item">',
    '    <div class="step-head"><span class="step-num">STAGE 02</span><span class="step-title">Radix 前缀树最长匹配与分层预取判定</span><span class="step-badge">O(L_match) · 零拷贝 CoW 挂载</span></div>',
    '    <div class="step-body">调度器先在本地 HBM Radix 树查找最长公共前缀，对命中的物理页递增引用计数挂载进请求页表；若本地未全命中但远端 DRAM/RDMA 池存在热前缀，立即下发异步 NIXL/HiCache 预取，不阻塞当前步。</div>',
    '  </li>',
    '  <li class="step-item">',
    '    <div class="step-head"><span class="step-num">STAGE 03</span><span class="step-title">Decode 护航、LRU 回收与 Chunked Prefill 预算装填</span><span class="step-badge">统一输出 {req_id: num_tokens}</span></div>',
    '    <div class="step-body">先为全部在途请求分配本步 Token 槽位（页池紧缺时先淘汰 <code>ref=0</code> 的 Radix 冷叶，仍不足则抢占尾请求触发 <code>RECOMPUTE</code>），再用剩余 <code>token_budget</code> 塞入待处理 Prefill 微块，拼出兼顾 ITL 红线与高算术强度的混合批。</div>',
    '  </li>',
    '  <li class="step-item">',
    '    <div class="step-head"><span class="step-num">STAGE 04</span><span class="step-title">持久化批 Diff 更新与 Piecewise CUDA Graph 发射</span><span class="step-badge">省 90%+ CPU Launch · 零气泡</span></div>',
    '    <div class="step-body">仅把本步新增/退场的增量 Diff 修补进 GPU 常驻批元数据缓冲，随即按对齐桶重放 Piecewise CUDA Graphs（线性/MLP/MoE）并动态发射 PagedAttention / FlashMLA，同时在 SGLang 模式下 CPU 已提前准备第 <code>t+1</code> 拍调度。</div>',
    '  </li>',
    '  <li class="step-item">',
    '    <div class="step-head"><span class="step-num">STAGE 05</span><span class="step-title">XGrammar-2 语法掩码重叠与 GPU 侧采样</span><span class="step-badge">&lt;40 µs/tok 掩码 · 设备侧回填</span></div>',
    '    <div class="step-body">对结构化输出请求异步叠加预计算的有限状态机词表位掩码（详见 <a class="cross-link" href="#c1">C1</a>），在 GPU 上完成 Top-p/Temperature 采样并把新 Token ID 写入持久化槽位，同步通知后台 DMA/NIXL 通道将新完成的整块 Prefill KV 异步写回 Tier 1/2 缓存池。</div>',
    '  </li>',
    '  <li class="step-item">',
    '    <div class="step-head"><span class="step-num">STAGE 06</span><span class="step-title">增量流式反分词与无痛页回收</span><span class="step-badge">SSE 流式吐字 · 热点页留驻 Radix 树</span></div>',
    '    <div class="step-body">仅将刚产出的极小整数 Token 数组回传前端进程做 UTF-8 安全流式反分词吐给客户端；遇到 <code>&lt;EOS&gt;</code> 的请求立刻退场，其物理页引用计数归零但不清数据，自动沉降为 Radix 树冷叶等待下一轮 Agent 对话复用。</div>',
    '  </li>',
    '</ol>',

    '<details class="optional-deep deep-derivation">',
    '  <summary>显存告急抢占的精确成本账：为什么 vLLM V1 默认选择 RECOMPUTE 而非 SWAP 到 CPU？</summary>',
    '  <div class="optional-deep-body">',
    '    <p>当在途并发请求同时变长、空闲物理 KV 页归零时，调度器必须抢占低优先级请求（通常是最后入队的尾请求）释放页帧防死锁。早期 vLLM V0 提供 <code>SWAP</code>（通过 PCIe 换出至主机内存、空出显存后再换回）和 <code>RECOMPUTE</code>（直接释放 KV 页、恢复时重新 Prefill）两条路径，而 <strong>vLLM V1 将 <code>RECOMPUTE</code> 设为默认策略</strong>。背后是一笔清楚的带宽账：</p>',
    '    <p>对一条 <strong><code>4,096</code> Token</strong> 的 Llama-3 70B BF16 请求，其 KV 体积为 <code>1.342 GB</code>。走 PCIe Gen5 &times;16（有效带宽约 <code>50 GB/s</code>）时，<code>SWAP</code> 需要支付“换出 + 换入”双向拷贝，仅纯传输耗时就达 <code>2 &times; 1.342 / 50 =</code> <strong><code>53.7 ms</code></strong>，还要长期占用锁定主机内存（Pinned Host RAM）并维护复杂状态机。相比之下，在 <code>TP = 8</code> H100/H200 或单张 B200 上，直接把这 <code>4,096</code> Token 重新塞进 Chunked Prefill 的 FP8 流水里重算仅需约 <strong><code>~58 ms</code></strong>（对于 DeepSeek-V3 FlashMLA FP8，<code>4K</code> 仅 <code>163.9 MB</code>，重算成本更低且无状态机复杂度）。因此短中等上下文抢占应选 <code>RECOMPUTE</code>；只有面向 <code>32K+</code> 多轮 Agent 返回前缀时，将写回移出关键路径的<strong>异步分层 KV 卸载（Offloading）</strong>才会以 <code>30&times;–44&times;</code> 的优势显著胜出（见第五节）。</p>',
    '  </div>',
    '</details>',

    '<h2 id="a3-engines">四、现代三大推理引擎架构解析：vLLM v0.36 (MRV2) vs SGLang vs TensorRT-LLM</h2>',
    '<p>现代生产级推理引擎已经走出早期单进程 Python 同步调度的阶段，普遍转向主机调度与 GPU 执行解耦的架构，代表实现为 <strong>vLLM <code>v0.36.0</code>（V1 EngineCore + MRV2）</strong>、<strong>SGLang <code>v1.0</code></strong> 与 <strong>TensorRT-LLM（v1.3+ 纯 PyTorch 后端）</strong>。理解三者在进程模型、调度器接口和前缀缓存管理上的取舍，是架构选型与线上排障的基础。</p>',

    '<figure class="diagram-figure">',
    '  <div class="diagram-scroll">',
    '    <svg class="tech-diagram" viewBox="0 0 760 478" role="img" aria-label="图 A3-1：PagedAttention 与 RadixAttention 映射及 vLLM V1 EngineCore 对比 SGLang 零开销重叠调度架构图">',
    '      <defs>',
    '        <marker id="a3-fig1-arrow-solid" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-ink)" />',
    '        </marker>',
    '        <marker id="a3-fig1-arrow-dashed" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-line)" />',
    '        </marker>',
    '      </defs>',
    '      <rect x="0" y="0" width="760" height="478" rx="6" fill="var(--diag-bg)" />',

    '      <!-- Top Band: PagedAttention + RadixAttention -->',
    '      <rect x="16" y="14" width="728" height="156" rx="8" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.5" />',
    '      <text x="32" y="38" fill="var(--diag-ink)" font-size="14" font-weight="700">显存底座：PagedAttention 虚拟页表（碎片 &lt;4%）+ RadixAttention LRU 前缀树零拷贝复用</text>',

    '      <rect x="32" y="52" width="194" height="104" rx="6" fill="var(--diag-bg)" stroke="var(--diag-blue-stroke)" stroke-width="1.2" />',
    '      <text x="129" y="75" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">Radix 前缀树 (LRU)</text>',
    '      <text x="129" y="98" text-anchor="middle" fill="var(--diag-ink)" font-size="12">[SysPrompt: ref=2]</text>',
    '      <text x="129" y="120" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">├─ [Req A 独有尾块]</text>',
    '      <text x="129" y="142" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">└─ [Req B 独有尾块]</text>',

    '      <line x1="226" y1="104" x2="262" y2="104" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#a3-fig1-arrow-solid)" />',

    '      <rect x="266" y="52" width="194" height="104" rx="6" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.3" />',
    '      <text x="363" y="75" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">Block Table 页表</text>',
    '      <text x="363" y="98" text-anchor="middle" fill="var(--diag-ink)" font-size="12">Req A: [P3, P7, P12]</text>',
    '      <text x="363" y="120" text-anchor="middle" fill="var(--diag-ink)" font-size="12">Req B: [P3, P7, P19]</text>',
    '      <text x="363" y="142" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">P3/P7 CoW 引用计数=2</text>',

    '      <line x1="460" y1="104" x2="496" y2="104" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#a3-fig1-arrow-solid)" />',

    '      <rect x="500" y="52" width="228" height="104" rx="6" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.4" />',
    '      <text x="614" y="75" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">非连续物理 HBM 页池</text>',
    '      <text x="614" y="98" text-anchor="middle" fill="var(--diag-ink)" font-size="12">[P3:共享] [空闲] [P7:共享]</text>',
    '      <text x="614" y="120" text-anchor="middle" fill="var(--diag-ink)" font-size="12">[P12:A] [P19:B] [LRU可回收]</text>',
    '      <text x="614" y="142" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">16 tok/页 · 碎片 60–80%→&lt;4%</text>',

    '      <!-- Bottom Left: vLLM V1 EngineCore -->',
    '      <rect x="16" y="186" width="356" height="248" rx="8" fill="var(--diag-slate)" stroke="var(--diag-slate-stroke)" stroke-width="1.4" />',
    '      <text x="32" y="210" fill="var(--diag-ink)" font-size="14" font-weight="700">vLLM V1：多进程隔离 EngineCore 架构</text>',

    '      <rect x="32" y="224" width="324" height="48" rx="5" fill="var(--diag-bg)" stroke="var(--diag-blue-stroke)" stroke-width="1.2" />',
    '      <text x="194" y="245" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">Frontend 进程：API / Tokenizer / Detokenizer</text>',
    '      <text x="194" y="263" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">独立 CPU 进程，彻底隔离 Python GIL 与文本编解码</text>',

    '      <line x1="194" y1="272" x2="194" y2="296" stroke="var(--diag-ink)" stroke-width="1.8" marker-end="url(#a3-fig1-arrow-solid)" />',
    '      <text x="206" y="288" fill="var(--diag-ink-muted)" font-size="12">零拷贝 ZMQ IPC</text>',

    '      <rect x="32" y="298" width="324" height="56" rx="5" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.3" />',
    '      <text x="194" y="320" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">EngineCore：统一预算 {req_id: num_tokens}</text>',
    '      <text x="194" y="340" text-anchor="middle" fill="var(--diag-ink)" font-size="12">持久化输入批 (仅传 Diff) · 默认 RECOMPUTE 抢占</text>',

    '      <line x1="194" y1="354" x2="194" y2="376" stroke="var(--diag-ink)" stroke-width="1.8" marker-end="url(#a3-fig1-arrow-solid)" />',

    '      <rect x="32" y="378" width="324" height="44" rx="5" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.3" />',
    '      <text x="194" y="404" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="650">Piecewise CUDA Graphs + 自动前缀缓存 (&lt;1% 开销)</text>',

    '      <!-- Bottom Right: SGLang Zero-Overhead 1-Step-Ahead Overlap -->',
    '      <rect x="388" y="186" width="356" height="248" rx="8" fill="var(--diag-slate)" stroke="var(--diag-slate-stroke)" stroke-width="1.4" />',
    '      <text x="404" y="210" fill="var(--diag-ink)" font-size="14" font-weight="700">SGLang：零开销 1-Step-Ahead CPU/GPU 重叠</text>',

    '      <text x="404" y="236" fill="var(--diag-ink)" font-size="12" font-weight="700">CPU 调度线程（提前 1 拍异步准备）：</text>',
    '      <rect x="404" y="244" width="150" height="42" rx="5" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.2" />',
    '      <text x="479" y="262" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="650">准备 Step t 元数据</text>',
    '      <text x="479" y="279" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">Radix匹配 / 写元数据</text>',

    '      <rect x="572" y="244" width="156" height="42" rx="5" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.2" />',
    '      <text x="650" y="262" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="650">提前准备 Step t+1</text>',
    '      <text x="650" y="279" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">与 GPU Step t 完全重叠</text>',

    '      <line x1="540" y1="286" x2="588" y2="334" stroke="var(--diag-ink)" stroke-width="1.8" marker-end="url(#a3-fig1-arrow-solid)" />',
    '      <line x1="664" y1="286" x2="700" y2="334" stroke="var(--diag-line)" stroke-width="1.6" stroke-dasharray="5,3" marker-end="url(#a3-fig1-arrow-dashed)" />',

    '      <text x="404" y="328" fill="var(--diag-ink)" font-size="12" font-weight="700">GPU 零气泡执行流：</text>',
    '      <rect x="404" y="338" width="102" height="42" rx="5" fill="var(--diag-bg)" stroke="var(--diag-slate-stroke)" stroke-width="1.1" />',
    '      <text x="455" y="363" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">Step t-1</text>',

    '      <rect x="514" y="338" width="154" height="42" rx="5" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.4" />',
    '      <text x="591" y="356" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">GPU 执行 Step t</text>',
    '      <text x="591" y="373" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">直接回填未来 Token 槽</text>',

    '      <rect x="676" y="338" width="52" height="42" rx="5" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.3" />',
    '      <text x="702" y="363" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">t+1</text>',

    '      <rect x="404" y="390" width="324" height="32" rx="5" fill="var(--diag-bg)" stroke="var(--diag-slate-stroke)" stroke-width="1.1" />',
    '      <text x="566" y="410" text-anchor="middle" fill="var(--diag-ink)" font-size="12">Cache-Aware LB · Compressed FSM / XGrammar-2</text>',

    '      <!-- Bottom Legend -->',
    '      <line x1="40" y1="456" x2="80" y2="456" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#a3-fig1-arrow-solid)" />',
    '      <text x="90" y="461" fill="var(--diag-ink)" font-size="13">页表映射 / IPC 数据提交主路径</text>',
    '      <line x1="418" y1="456" x2="458" y2="456" stroke="var(--diag-line)" stroke-width="1.8" stroke-dasharray="6,4" marker-end="url(#a3-fig1-arrow-dashed)" />',
    '      <text x="468" y="461" fill="var(--diag-ink-muted)" font-size="13">提前一拍异步元数据预提交控制流</text>',
    '    </svg>',
    '  </div>',
    '  <figcaption class="diagram-caption">图 A3-1：PagedAttention 与 RadixAttention 共享物理页底座（上），以及 vLLM V1 多进程 EngineCore 与 SGLang 零开销 1-Step-Ahead 重叠调度核心机制（下）。</figcaption>',
    '</figure>',

    '<h3 id="a3-vllm-v1">1. vLLM <code>v0.36.0</code>（V1 EngineCore + MRV2）：多进程隔离、新默认值与统一调度</h3>',
    '<p>2025 年重写确立的 <strong>vLLM V1</strong> 多进程架构（吞吐较 V0 提升最高 <strong><code>1.7&times;</code></strong>），在 <strong><code>v0.34.0 &rarr; v0.36.0</code></strong> 系列中完成了向下一代运行时 <strong>MRV2（Model Runner V2）</strong> 的全面切换。其核心架构与需要留意的默认参数变更如下：</p>',
    '<ol>',
    '  <li><strong>多进程隔离与 MRV2 统一执行器</strong>：HTTP 接入、请求校验、Tokenizer 与 Detokenizer 全部剥离到独立前端进程，通过零拷贝 <strong>ZMQ IPC</strong> 向 <code>EngineCore</code> 传递紧凑的整数 Token ID 数组（并可选用 Rust 前端 <code>vllm-rs</code> 原生对接 <code>/v1/messages</code> 与 PD 转发）。旧版 Model Runner V1 已正式退役，<strong>MRV2</strong> 成为唯一的 GPU 执行运行时。</li>',
    '  <li><strong>极简统一调度接口 <code>{req_id: num_tokens}</code> 与持久化输入批</strong>：调度器不再区分僵硬的 Prefill/Decode 分支，每步仅输出 <strong><code>{req_id: num_tokens}</code></strong> 预算字典；GPU 侧常驻持久化批缓冲区，每步只应用新增或退场请求的增量 Diff。同时默认开启自动前缀缓存（开销 <code>&lt; 1%</code>）、Chunked Prefill、<code>RECOMPUTE</code> 抢占、Piecewise CUDA Graphs 以及支持故障恢复的弹性 DP+EP 扩缩容。</li>',
    '  <li><strong>运维脚本必须适配的默认行为变更</strong>：第一，<strong>Extensible KV Cache 默认开启且 <code>--gpu-memory-utilization</code> 默认值改为 <code>1.0</code></strong>，引擎在预热后按真实剩余空闲显存动态划拨 KV（独占卡部署建议省略该标志，仅多进程共卡时再显式下调）。第二，<strong>默认 <code>--block-size</code> 从 <code>16</code> 提升至 <code>64</code></strong>（ROCm Paged Attention 保持 <code>16</code>）。第三，Blackwell/Rubin 平台默认启用 GPU 侧单边 NVLink All-to-All（<code>+10.5%</code> 吞吐）。</li>',
    '  <li><strong>前沿算子、流式冷启动与原生检查点接口</strong>：涵盖 Hopper SM90 FlashAttention-4 原生 FP8-KV、NVFP4 全注意力加 FP8 滑动窗口的混合 KV、FlashInfer <code>CAKE</code> 注意力后端、统一 W4A16/NVFP4 量化线性核 <strong>Humming</strong>（较旧版 GPTQ/ExLlama 提速 <strong><code>1.1–3.4&times;</code></strong>）以及 Rubin <code>SM107</code> 独立构建。部署层提供跨引擎权重共享、流式直载显存与基于 <code>cuda-checkpoint</code> 的原生 <strong>CRIU HTTP API</strong>（<code>/checkpoint/prepare</code>、<code>/status</code>、<code>/restore</code>，见 <a class="cross-link" href="#a7/a7-cold-start">A7 冷启动与无损热迁移</a>）。</li>',
    '</ol>',

    '<h3 id="a3-sglang">2. SGLang v1.0：零开销 1-Step-Ahead 调度、多轮前缀树与端到端低延迟栈</h3>',
    '<p><strong>SGLang</strong> 在成立多厂联合的 <strong>SGLang Consortium</strong> 并发布 <strong>v1.0</strong> 生产基线后，形成了以“把 CPU 调度耗时隐藏在 GPU 执行阴影内”和“全栈前缀树复用”为核心的设计体系：</p>',
    '<ul>',
    '  <li><strong>Zero-Overhead 1-Step-Ahead CPU 调度器与 Rust 路由层</strong>：CPU 调度线程<strong>提前一拍</strong>为第 <code>t+1</code> 步分配页表槽位、完成 Radix 树匹配并写入 GPU 输入缓冲；等第 <code>t</code> 步计算结束，直接在设备侧把新采样 Token 填入预留槽位（Future Token Resolution），基本消除 CPU 调度停顿。配套 Rust 编写的官方路由器 <strong><code>sgl-router</code></strong> 提供缓存感知路由，并在高并发下支持在线低比特量化（如 B300 在线 NVFP4 提速 <strong><code>1.8&times;</code></strong>、显存从 <code>51 GB</code> 降至 <code>19 GB</code>）。</li>',
    '  <li><strong>端到端推理与 PD 分离联合优化</strong>：面向大规模 MoE 与长上下文分离部署（如 H200 1P1D 场景），SGLang 将尾段可拆分的 CUDA Graph、融合 MoE/注意力核、乐观预填充配合双网卡并行 KV 传输以及低比特专家负载均衡正交叠加，可将高命中率多轮对话的端到端延迟降低 <strong><code>21–24%</code></strong>。</li>',
    '  <li><strong>Unified Radix Cache、分层稀疏缓存与跨硬件生态</strong>：统一前缀树已同时覆盖标准注意力与混合线性/稀疏模型，并经由 <strong>HiCache</strong> 延伸至主机内存与远端存储池。执行后端覆盖 NVIDIA、AMD（低延迟单核路径）、Google TPU 与 AWS Trainium，同时原生集成 <strong>Compressed FSM / XGrammar-2</strong>（结构化解码掩码 <code>&lt; 40 &mu;s/tok</code>）和多种投机解码方法（见 <a class="cross-link" href="#a4">A4</a>）。</li>',
    '</ul>',

    '<h3 id="a3-trtllm">3. TensorRT-LLM v1.3+：退役静态编译引擎、纯 PyTorch 后端与超节点原生调度</h3>',
    '<p><strong>TensorRT-LLM（TRT-LLM）</strong>自 <code>v1.3.0</code> 起完成了一次关键架构瘦身：<strong>正式移除旧版静态 TensorRT 引擎后端</strong>（退役 <code>trtllm-build</code> 离线构建流程、旧版 C++ Executor 与 <code>tensorrt</code> 依赖），<strong>纯 PyTorch 成为唯一执行后端</strong>，可直接加载标准 Hugging Face 权重，免去耗时的离线图编译与权重格式转换。</p>',
    '<p>在统一 PyTorch 运行时之上，TRT-LLM 面向 NVIDIA 超节点（GB200 / GB300 / Vera Rubin NVL72）重点推进三类工程能力。一是新一代分层 KV 管理器（<code>KVCacheManagerV2</code>），原生整合异步 NIXL 远端传输、Mooncake Store 共享池、冷页低比特 KV 压缩，以及图像编码器与语言模型的分离调度。二是面向大规模 MoE 的在线动态专家负载均衡、流式权重加载与常驻检查点恢复。三是针对最新硬件的深度适配，包括 <strong>Vera Rubin（<code>SM107</code>）双裸片局部性域调度</strong>、长上下文并行以及 Blackwell 融合输出层采样，继续作为纯 NVIDIA 机柜的高吞吐主力引擎。</p>',

    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr>',
    '        <th scope="col">核心工程维度</th>',
    '        <th scope="col">vLLM<br>(<code>v0.36.0</code> / MRV2)</th>',
    '        <th scope="col">SGLang<br>(<code>v1.0</code> / Consortium)</th>',
    '        <th scope="col">TensorRT-LLM<br>(<code>v1.3+</code> 纯 PyTorch)</th>',
    '      </tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>调度与主循环解耦</strong></td><td>多进程 <code>EngineCore</code> + <strong>MRV2 唯一后端</strong> + <code>{req_id: num_tokens}</code> + 可选 Rust 前端</td><td><strong>Zero-Overhead 1-Step-Ahead</strong> 重叠调度 + Rust <strong><code>sgl-router</code></strong></td><td><strong>纯 PyTorch 唯一后端</strong>，直接加载 HF 权重与流式冷启动</td></tr>',
    '      <tr><td><strong>KV 与前缀缓存体系</strong></td><td><strong>Extensible KV 默认 <code>1.0</code></strong> + <strong>默认 <code>block_size=64</code></strong> + 混合精度 KV；接 LMCache / Mooncake / Dynamo</td><td><strong>Unified Radix Cache</strong> + <strong>HiCache</strong> 分层缓存 + 缓存感知路由</td><td><strong><code>KVCacheManagerV2</code></strong> + 异步 NIXL + Mooncake 池化 + 冷页低比特压缩</td></tr>',
    '      <tr><td><strong>图捕获与专用加速</strong></td><td>Piecewise Graph + <code>CAKE</code> 注意力 + <strong>Humming WNA16</strong> + 单边 NVLink All2All + CRIU API</td><td>尾段可拆分 CUDA Graph + 融合 MoE/低延迟核 + 在线 NVFP4 量化</td><td>动态 MoE 负载均衡 + 融合 Blackwell 采样 + <strong>Rubin 双裸片局部域</strong></td></tr>',
    '      <tr><td><strong>生态定位与最佳场景</strong></td><td>最广异构硬件（NVIDIA / AMD / TPU / Ascend）与新模型首日支持</td><td>多轮 Agent 前缀密集型、Wide-EP / PD 分离与跨平台插件</td><td>纯 NVIDIA 超节点（GB200/GB300/Vera Rubin NVL72）高吞吐部署</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',
    '<p><strong>三大引擎在三类复杂生产负载下的工程差异：</strong></p>',
    '<ul>',
    '  <li><strong>多模态视觉编码与前缀缓存</strong>：vLLM V1 与 SGLang 将图像/视频经视觉编码器产生的嵌入纳入 <strong>Multi-modal Prefix Cache</strong>（按图像内容哈希索引），避免多轮视觉 Agent 对同一张截图重复跑 ViT 与 Prefill，同时支持把超长视觉序列纳入 Chunked Prefill 切块。</li>',
    '  <li><strong>高并发多租户 LoRA 推理</strong>：单张 GPU 同时服务数十个客户微调适配器时，三大引擎均采用 <strong>SGMV / BGMV（Segmented / Batched Gather Matrix-Vector）</strong>融合核，将同批次内不同 LoRA 权重的隐藏状态分组乘加，避免退化为逐请求串行小 GEMM。</li>',
    '  <li><strong>结构化约束解码（JSON Schema / 正则 / 函数调用）</strong>：早期引擎在 CPU 逐 Token 扫全词表构造掩码（耗时 <code>5–20 ms/tok</code>），如今三大引擎均已集成 <strong>XGrammar / XGrammar-2</strong>，将文法拆为预计算静态掩码与轻量动态栈，把单步掩码开销压至 <strong><code>&lt; 40 &mu;s/tok</code></strong> 并与 GPU 前向异步重叠；SGLang 还结合 <strong>Compressed FSM</strong> 对固定 JSON 键名实现多 Token 跳跃生成（见 <a class="cross-link" href="#c1">C1</a>）。</li>',
    '</ul>',

    '<h2 id="a3-kv-offload">五、2025–2026 前沿支柱：四级分层 KV 卸载架构与 32K 回灌延迟账本</h2>',
    '<h3 id="a3-kv-tiers-detail">1. 四级存储金字塔、32K 回灌账本与严格前缀 vs CacheBlend 边界</h3>',
    '<p>当多轮编码 Agent、企业长文档 RAG 与长程上下文记忆成为常见负载时，即便单机 <code>8&times; H200</code>（<code>1.1 TB</code> HBM）也装不下数千名活跃用户的历史 KV Cache。如果任由 HBM 按 LRU 丢弃，用户几分钟后追问就要再付 <code>3.59–4.69 秒</code> 的重算成本。为此，推理系统普遍演进为 <strong>KVCache-Centric（以 KV 缓存为中心）的分层存储架构</strong>：按访问热度在 <strong>GPU HBM（Tier 0）&rarr; 主机 DRAM（Tier 1）&rarr; 跨节点 RDMA 内存池（Tier 2）&rarr; 本地 NVMe SSD / 共享存储（Tier 3）</strong> 间执行异步写回（Write-Behind Offload）与高速预取（Prefetch）。</p>',

    '<div class="formula-card">',
    '  <div class="formula-header">',
    '    <span>分层 KV 回灌延迟 vs Prefill 全量重算盈亏平衡公式</span>',
    '    <span class="formula-tag">HIERARCHICAL KV · A3</span>',
    '  </div>',
    '  <div class="formula-expr">' +
    'V_kv(S)        = S · KV_tok                          [前缀 KV 精确字节体积]\n' +
    'T_reload(tier) = α_ctrl + V_kv(S) / B_tier_eff       [单向回灌延迟；异步写回不占关键路径]\n' +
    'F_prefill(S)   = 2 · P_act · S + 2 · L · n_h · d_h · S²   [线性项 + 因果注意力二次方项]\n' +
    'T_recompute(S) = F_prefill(S) / (η_mfu · Π_dense)    [盈亏判定：T_reload &lt; T_recompute 即划算]' +
    '</div>',
    '  <dl class="formula-legend">',
    '    <div><dt>异步写回优势</dt><dd>Prefill 产出新 KV 后由后台 DMA/NIXL 通道异步镜像到 DRAM/RDMA 池，<strong>驱逐零延迟</strong>，命中回灌只付<strong>单向</strong> <code>T_reload</code></dd></div>',
    '    <div><dt>二次方放大</dt><dd>Prefill 注意力 FLOPs 按 <code>O(S²)</code> 增长而 KV 传输体积仅按 <code>O(S)</code> 线性增长，上下文越长，分层卸载的 TTFT 收益越显著</dd></div>',
    '  </dl>',
    '  <p class="formula-intuition"><strong>定量算例（告警三复盘）：</strong>对 <strong><code>32K</code>（<code>32,768</code> tok）Llama-3 70B FP8 前缀</strong>，KV 体积为 <code>32,768 &times; 163,840 B =</code> <strong><code>5.37 GB</code>（<code>5.00 GiB</code>）</strong>。单张 H200 FP8（<code>1,979 T</code>，按 <code>65%</code> MFU 计）仅重算线性层（<code>4.624 PF</code>）需 <strong><code>3,594.5 ms</code></strong>，计入因果注意力（<code>1.407 PF</code>，共 <code>6.031 PF</code>）全量重算需 <strong><code>4,688.6 ms</code></strong>（<code>60%</code> MFU 达 <code>5,079.3 ms</code>）。相比之下，从 PCIe 5.0 主机 DRAM 单向拉回仅需 <strong><code>107.4 ms</code></strong>，提速 <strong><code>33.5&times;–43.7&times;</code></strong>。</p>',
    '</div>',

    '<figure class="diagram-figure">',
    '  <div class="diagram-scroll">',
    '    <svg class="tech-diagram" viewBox="0 0 760 436" role="img" aria-label="图 A3-2：四级分层 KV 缓存存储金字塔及 32K FP8 5.37 GB 前缀回灌延迟对比全量重算图">',
    '      <defs>',
    '        <marker id="a3-fig2-arrow-solid" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-ink)" />',
    '        </marker>',
    '        <marker id="a3-fig2-arrow-dashed" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-line)" />',
    '        </marker>',
    '      </defs>',
    '      <rect x="0" y="0" width="760" height="436" rx="6" fill="var(--diag-bg)" />',

    '      <!-- Left Panel: 4-Tier Hierarchical KV Pyramid -->',
    '      <rect x="16" y="14" width="382" height="378" rx="8" fill="var(--diag-slate)" stroke="var(--diag-slate-stroke)" stroke-width="1.4" />',
    '      <text x="32" y="38" fill="var(--diag-ink)" font-size="14" font-weight="700">四级分层 KV 存储体系（热→冷异步写回 / 预取）</text>',

    '      <!-- Tier 0 -->',
    '      <rect x="76" y="52" width="262" height="60" rx="6" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.5" />',
    '      <text x="207" y="75" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">Tier 0 · GPU HBM 热缓存</text>',
    '      <text x="207" y="96" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">80–288 GB/卡 · 3.35–19.2 TB/s · &lt;1 ms 命中</text>',

    '      <line x1="207" y1="128" x2="207" y2="114" stroke="var(--diag-ink)" stroke-width="1.8" marker-end="url(#a3-fig2-arrow-solid)" />',

    '      <!-- Tier 1 -->',
    '      <rect x="56" y="130" width="302" height="66" rx="6" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.4" />',
    '      <text x="207" y="153" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">Tier 1 · 主机 DRAM (PCIe 5.0 / C2C)</text>',
    '      <text x="207" y="173" text-anchor="middle" fill="var(--diag-ink)" font-size="12">~50 GB/s (PCIe5) → 32K 回灌 107.4 ms</text>',
    '      <text x="207" y="190" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">SGLang HiCache · vLLM OffloadingConnector</text>',

    '      <line x1="207" y1="212" x2="207" y2="198" stroke="var(--diag-ink)" stroke-width="1.8" marker-end="url(#a3-fig2-arrow-solid)" />',

    '      <!-- Tier 2 -->',
    '      <rect x="38" y="214" width="338" height="66" rx="6" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.4" />',
    '      <text x="207" y="237" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">Tier 2 · 跨节点 RDMA 分布式 KV 池</text>',
    '      <text x="207" y="257" text-anchor="middle" fill="var(--diag-ink)" font-size="12">400G IB (~45 GB/s) → 32K 回灌 119.3 ms</text>',
    '      <text x="207" y="274" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">Mooncake Store · LMCache · Dynamo KVBM + NIXL</text>',

    '      <line x1="207" y1="296" x2="207" y2="282" stroke="var(--diag-ink)" stroke-width="1.8" marker-end="url(#a3-fig2-arrow-solid)" />',

    '      <!-- Tier 3 -->',
    '      <rect x="26" y="298" width="362" height="76" rx="6" fill="var(--diag-coral)" stroke="var(--diag-coral-stroke)" stroke-width="1.3" />',
    '      <text x="207" y="321" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">Tier 3 · 本地 NVMe Gen5 SSD / 共享存储</text>',
    '      <text x="207" y="342" text-anchor="middle" fill="var(--diag-ink)" font-size="12">NVMe ~12 GB/s → 447.4 ms · 100GbE → 536.9 ms</text>',
    '      <text x="207" y="362" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">TB–PB 级历史 Agent 会话与企业 RAG 语料持久化</text>',

    '      <!-- Right Panel: Latency Bar Comparison (32K FP8 = 5.37 GB) -->',
    '      <rect x="412" y="14" width="332" height="378" rx="8" fill="var(--diag-slate)" stroke="var(--diag-slate-stroke)" stroke-width="1.4" />',
    '      <text x="428" y="38" fill="var(--diag-ink)" font-size="14" font-weight="700">32K FP8 前缀 (5.37 GB) TTFT 实测对比</text>',
    '      <text x="428" y="58" fill="var(--diag-ink-muted)" font-size="12">基准：1× H200 FP8 (65% MFU) 全量 Prefill 重算</text>',

    '      <!-- Bar 1: Full Recompute -->',
    '      <text x="428" y="88" fill="var(--diag-ink)" font-size="12" font-weight="700">全量重算 (线性+注意): 4,688.6 ms (1.0×)</text>',
    '      <rect x="428" y="96" width="298" height="24" rx="4" fill="var(--diag-coral)" stroke="var(--diag-coral-stroke)" stroke-width="1.3" />',

    '      <!-- Bar 2: Linear Recompute -->',
    '      <text x="428" y="144" fill="var(--diag-ink)" font-size="12" font-weight="650">仅线性层重算基准: 3,594.5 ms</text>',
    '      <rect x="428" y="152" width="228" height="24" rx="4" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.3" />',

    '      <!-- Bar 3: Local NVMe -->',
    '      <text x="428" y="200" fill="var(--diag-ink)" font-size="12" font-weight="650">本地 NVMe Gen5 (~12 GB/s): 447.4 ms (10.5×)</text>',
    '      <rect x="428" y="208" width="52" height="22" rx="4" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.2" />',

    '      <!-- Bar 4: 400G IB RDMA -->',
    '      <text x="428" y="254" fill="var(--diag-ink)" font-size="12" font-weight="700">400G IB RDMA (~45 GB/s): 119.3 ms (39.3×)</text>',
    '      <rect x="428" y="262" width="22" height="22" rx="4" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.3" />',

    '      <!-- Bar 5: Host DRAM PCIe 5.0 -->',
    '      <text x="428" y="308" fill="var(--diag-ink)" font-size="12" font-weight="700">主机 DRAM PCIe 5 (~50 GB/s): 107.4 ms (43.7×)</text>',
    '      <rect x="428" y="316" width="19" height="22" rx="4" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.5" />',

    '      <rect x="426" y="348" width="302" height="34" rx="5" fill="var(--diag-bg)" stroke="var(--diag-blue-stroke)" stroke-width="1.1" />',
    '      <text x="577" y="369" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="650">短 4K 抢占选 RECOMPUTE · 32K+ 选异步 Offload!</text>',

    '      <!-- Bottom Legend -->',
    '      <line x1="42" y1="414" x2="82" y2="414" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#a3-fig2-arrow-solid)" />',
    '      <text x="92" y="419" fill="var(--diag-ink)" font-size="13">命中后单向 DMA / RDMA / NIXL 高速回灌至 GPU HBM</text>',
    '    </svg>',
    '  </div>',
    '  <figcaption class="diagram-caption">图 A3-2：四级分层 KV 缓存金字塔（左）与 32K Llama-3 70B FP8 前缀（5.37 GB）各层级回灌延迟对比单卡全量 Prefill 重算（右）。</figcaption>',
    '</figure>',

    '<p>围绕这套四级存储金字塔，工业界形成了四套互补且逐步互操作的代表性分层 KV 系统：</p>',
    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr>',
    '        <th scope="col">分层 KV 卸载系统</th>',
    '        <th scope="col">核心定位与存储层覆盖</th>',
    '        <th scope="col">标志性机制与传输底座</th>',
    '        <th scope="col">典型适配引擎与生产落点</th>',
    '      </tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>LMCache</strong></td><td>Prefill-Once, Reuse-Everywhere 跨节点 KV 共享层（DRAM / NVMe / Redis / InfiniBand）</td><td>支持块级哈希复用与<strong>非前缀 RAG 块拼接（CacheBlend）</strong>，与 vLLM <code>OffloadingConnector</code> 和 NVIDIA Dynamo 原生对接</td><td>vLLM V1 / NVIDIA Dynamo；多轮 RAG 文档知识库复用</td></tr>',
    '      <tr><td><strong>Mooncake Store</strong><br><small>USENIX FAST 2025 Best Paper</small></td><td>KVCache-Centric 集群级解耦存储池；覆盖超节点跨机共享内存池（NVLink EGM）、跨编码器多模态嵌入复用与 TRT-LLM <code>KVCMv2</code></td><td>自研 <strong>Transfer Engine</strong>（GPUDirect RDMA / NVMe-oF 零拷贝），支持 NCCL 设备侧 API 与异构 NPU 高速互联传输</td><td>SGLang / vLLM / TRT-LLM / 超大规模长文本与 PD 分离集群（见 <a class="cross-link" href="#a4">A4</a>）</td></tr>',
    '      <tr><td><strong>SGLang HiCache</strong><br><small>SGLang v1.0 原生分层缓存</small></td><td>将 Unified Radix Cache 基数树从 GPU HBM 延伸至 Host DRAM 与远端存储池，并支持稀疏注意力模型</td><td><strong>异步写回（Write-Through / Write-Back）+ 逐层流式预取</strong>，配合零拷贝页布局转置消除 PCIe 小包拷贝</td><td>SGLang v1.0 原生内建；高并发多轮 Agent 记忆与长会话保活</td></tr>',
    '      <tr><td><strong>NVIDIA Dynamo KVBM + NIXL</strong><br><small>Dynamo v1.8.0 · NIXL v1.6.0</small></td><td>统一 KV 块管理器覆盖 G1 HBM / G2 Host / G3 SSD / G4 远端池；支持独立容器 Sidecar 接入</td><td><strong>NIXL</strong> 封装 NVLink、GPUDirect RDMA、UCX、GPUDirect Storage 与 W3C 链路追踪（生产须升级 Dynamo <code>&ge;1.6.0</code> 修复 <code>CVE-2026-67467</code>）</td><td>TensorRT-LLM / vLLM V1 / SGLang（含 Sidecar 低侵入接入）；配合 Smart Router 与 PD 分离</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',
    '<p><strong>为什么分层 KV 池必须与集群调度器一体化设计（以 Mooncake Conductor 为例）？</strong>仅仅把冷 KV 卸载到跨节点 CPU 内存池并不会自动提升稳态吞吐。如果网关把突发长请求盲目塞进高负载节点，节点在 HBM 告急时会反复驱逐热页并触发级联抢占重算（Thrashing），导致整群 Goodput 大幅下滑。Mooncake（USENIX FAST 2025 Best Paper）将<strong>全局 KVCache 存储池（Mooncake Store）</strong>与<strong>全局预测调度器（Conductor）</strong>深度耦合：Conductor 实时追踪全集群每台节点的 HBM 水位、CPU DRAM/SSD 分片分布和队列负载，既选择通过 GPUDirect RDMA 拉回前缀代价最低的节点，也在极端突发流量下实施<strong>早期过载拒绝（Early Rejection）</strong>与预测性预热。宁可在入口按 SLO 预算限流或分流，也不放任全部请求超时并把算力消耗在无效重算上——这种“存储池与调度器协同感知”的做法，已成为大规模长上下文集群的通用蓝本（并延伸至 <a class="cross-link" href="#a4">A4 PD 分离集群</a>）。</p>',

    '<p>下表汇总了 <code>32K</code> Llama-3 70B FP8 前缀（<code>5.37 GB</code> / <code>5.00 GiB</code>）在全部四个层级与 <code>1&times; H200 FP8</code>（<code>65%</code> MFU）全量重算的精确延迟与加速比，方便容量规划直接查表：</p>',
    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr>',
    '        <th scope="col">回灌层级 / 重算基线</th>',
    '        <th scope="col" class="num">有效带宽 / 算力</th>',
    '        <th scope="col" class="num">精确延迟 (32K = 5.37 GB)</th>',
    '        <th scope="col" class="num">较线性重算加速<br>(3,594.5 ms)</th>',
    '        <th scope="col" class="num">较全量重算加速<br>(4,688.6 ms)</th>',
    '      </tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>Tier 1 · Host DRAM (PCIe 5.0 &times;16)</strong></td><td class="num"><code>~50 GB/s</code></td><td class="num"><strong>107.4 ms</strong></td><td class="num"><strong>33.5&times;</strong></td><td class="num"><strong>43.7&times;</strong></td></tr>',
    '      <tr><td><strong>Tier 2 · 跨节点 400G IB NDR RDMA 池</strong></td><td class="num"><code>~45 GB/s</code> (<code>42.5</code>@85%)</td><td class="num"><strong>119.3 ms</strong> (<code>126.3 ms</code>)</td><td class="num"><strong>30.1&times;</strong></td><td class="num"><strong>39.3&times;</strong></td></tr>',
    '      <tr><td><strong>Tier 3 · 本地 NVMe Gen5 SSD</strong></td><td class="num"><code>~12 GB/s</code></td><td class="num"><strong>447.4 ms</strong></td><td class="num"><strong>8.0&times;</strong></td><td class="num"><strong>10.5&times;</strong></td></tr>',
    '      <tr><td><strong>Tier 4 · 100GbE / 共享对象存储</strong></td><td class="num"><code>~10 GB/s</code></td><td class="num"><strong>536.9 ms</strong></td><td class="num"><strong>6.7&times;</strong></td><td class="num"><strong>8.7&times;</strong></td></tr>',
    '      <tr><td>基线 · <code>1&times; H200 FP8</code> Prefill 重算 (<code>65%</code> MFU)</td><td class="num">线性 <code>4.624 PF</code> + 注意 <code>1.407 PF</code></td><td class="num"><strong>3,594.5 / 4,688.6 ms</strong><br><small>(60% MFU: 3,894 / 5,079 ms)</small></td><td class="num">1.0&times;</td><td class="num">1.0&times;</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',
    '<p><strong>区分严格前缀复用（HiCache / Radix Offload）与非前缀 RAG 块拼接（LMCache CacheBlend）：</strong>多轮对话与自主 Agent 通常遵循“只增不改的前缀树”，直接复用 <code>0..K</code> 的前缀 KV 与全量重算完全等价。但在企业 RAG 场景中，每次动态检索 3–5 篇不同文档 <code>[Sys][Doc_A][Doc_C][Query]</code> 拼接进同一上下文，即便 <code>Doc_C</code> 之前算过 KV Cache，它在当前请求中的位置索引已经改变，还需要关注排在它前面的 <code>Doc_A</code>。由此形成分层卸载中的两类分工：</p>',
    '<div class="compare-grid">',
    '  <div class="compare-col" data-tone="ok">',
    '    <p class="compare-col-title">严格前缀分层卸载（HiCache / Dynamo KVBM / Mooncake）</p>',
    '    <ul>',
    '      <li><strong>适用形态</strong>：多轮聊天、编码 Agent 工具轨迹、固定系统指令 + 共享代码仓库（只增不改树结构）。</li>',
    '      <li><strong>数学精度</strong>：与全量重算 <strong>100% 逐位数学等价</strong>（零精度掉点），无需任何重算修补。</li>',
    '      <li><strong>硬件收益</strong>：32K FP8 仅需 <code>107–119 ms</code> 单向回灌，TTFT 加速 <strong><code>30&times;–44&times;</code></strong>，工程实现最稳健。</li>',
    '    </ul>',
    '  </div>',
    '  <div class="compare-col" data-tone="warn">',
    '    <p class="compare-col-title">非前缀块拼接复用（LMCache CacheBlend）</p>',
    '    <ul>',
    '      <li><strong>核心难题</strong>：直接拼接独立预计算的 <code>[Doc_A][Doc_C]</code> 会触发 <strong>RoPE 位置相位偏移</strong>并丢失 <code>Doc_C</code> 对 <code>Doc_A</code> 的跨文档注意力交互。</li>',
    '      <li><strong>核心机制</strong>：回灌时先按新绝对位置对 <code>K</code> 重新施加 RoPE 旋转修正，再在浅层筛出注意力分布偏差最大的 Top <strong><code>~15%</code></strong> 关键 Token，仅重算这 15% 的 KV 而复用其余 85%。</li>',
    '      <li><strong>工程权衡</strong>：在多文档组合 RAG 场景实现 <strong><code>3–5&times;</code></strong> TTFT 加速且精度接近全重算，上线前需在核心评测集上做回归校验。</li>',
    '    </ul>',
    '  </div>',
    '</div>',

    '<details class="optional-deep deep-spec">',
    '  <summary>零拷贝页布局暗坑：为什么直接按层零散卸载 PagedAttention KV 会把 PCIe/RDMA 带宽打废？</summary>',
    '  <div class="optional-deep-body">',
    '    <p>在 PagedAttention 的常见 GPU 显存布局中，KV 张量按 <code>[num_layers, 2, num_blocks, block_size, n_kv, d_h]</code> 分层存放。对 Llama-3 70B（<code>L = 80</code> 层、<code>16</code> tok/块、FP8 精度），单层单个物理块仅占 <code>2 &times; 16 &times; 8 &times; 128 &times; 1 B =</code> <strong><code>32 KiB</code></strong>。如果卸载连接器对每个块、每层逐次发起 <code>cudaMemcpyAsync</code> 或小包 RDMA <code>Write</code>，搬运一条 <code>32K</code> 前缀（<code>2,048</code> 块 &times; <code>80</code> 层）会发射 <strong><code>163,840</code> 次</strong> 32 KiB 小传输，把 PCIe DMA 与网卡门铃队列打满，有效带宽会从 <code>50 GB/s</code> 降至不足 <code>8 GB/s</code>。</p>',
    '    <p><strong>SGLang HiCache、LMCache 与 NVIDIA NIXL 的共同解法是“块聚合布局 + 逐层流式流水”</strong>：卸载前先在 GPU 上用轻量融合核把连续 <code>K</code> 个逻辑页沿层维聚合为 <code>2–16 MB</code> 的连续大块（Chunked Contiguous Slab），让单次 DMA/RDMA 传输越过带宽饱和拐点。回灌时则采用<strong>逐层流式重叠（Layer-wise Pipelining）</strong>：GPU 计算第 <code>l</code> 层前向时，NIXL 通过独立拷贝流把第 <code>l+1</code> 层 KV 搬入 HBM，进一步隐藏回灌延迟。</p>',
    '  </div>',
    '</details>',

    '<h3 id="a3-late2026-serving-ops">2. 推理系统新前沿：主机 N-gram 异步预取、循环层展开与运维路由标准化</h3>',
    '<p>随着长上下文与稀疏模型演进，推理引擎正沿着两个方向继续扩展：一是把主机内存查表、循环计算深度和亚 KB 级 KV 压缩变成原生服务能力；二是把集群配置、路由和防蒸馏防护工程化：</p>',
    '<div class="compare-grid">',
    '  <div class="compare-col" data-tone="ok">',
    '    <p class="compare-col-title">(a) 主机内存 N-gram 预取、循环层展开与亚 KB 级 KV</p>',
    '    <ul>',
    '      <li><strong>主机内存 N-gram 异步预取（以 Qwen4-35B-A3B 为例）</strong>：与 DeepSeek Engram 条件记忆同源，该模型（实测激活约 <strong><code>~3.8B</code></strong>）将 <strong><code>20.5B</code>（标称 <code>20B</code>）参数的 N-gram 查表权重常驻主机锁定内存（Pinned DRAM）</strong>，根据已知输入 Token ID 通过独立 <strong>CUDA 辅助流</strong>提前异步预取嵌入，不挤占 HBM 容量。配合 3:1 混合线性注意力与原生 <strong>NVFP4 KV Cache</strong>，整段 <strong><code>1M</code> 上下文 KV 仅约 <code>8 GiB</code></strong>（纯载荷 <code>5,760 B/tok &approx; 5.65 GiB</code>，见 <a class="cross-link" href="#labs/calc-1">Calc 1</a>），单张 <strong><code>1&times; B300</code></strong> 可达 <strong><code>514 tok/s</code></strong>。</li>',
    '      <li><strong>循环层槽展开与双库稀疏 MLA（以 GLM-5.4 为例）</strong>：对于 754B 总参 / ~32B 激活的循环 MoE（权重存 <code>78</code> 层，中间 <code>28</code> 层循环跑两次、实际计算 <code>106</code> 层），vLLM 将其展开为 <strong>106 个执行槽位</strong>。二次循环槽直接复用首次循环的权重与专家负载均衡布局，避免重复加载，并在 512 维潜空间内合并（<code>merge_attn_states</code>）首次循环的 <code>2048</code> 稀疏前缀库与自身仅 <code>128</code> Token 的局部滑动窗口，搭配上下文并行 Prefill 在 GB300 上实现单会话 <code>465 tok/s/user</code>、512 并发 <strong><code>65.6K tok/s/GPU</code></strong>。</li>',
    '      <li><strong>亚 KB 级 KV、SWA 有界重放与秒级休眠</strong>：跨层复用配合 FP4 KV 使 DeepSeek-V4.1-Flash 将全局 HBM KV 压至仅 <strong><code>890 B/tok</code></strong>（<code>128K = 116.7 MB</code>，<code>1M = 0.93 GB</code>，见 <a class="cross-link" href="#b1">B1</a>）。针对局部滑动窗口（SWA）与投机解码回退的冲突，DeepInfer 给出有界重放理论下限 <code>w + b = 128 + 6 = 134</code>（实配 <strong><code>KEEP_TOKENS = 140</code></strong>），仅重放窗口末尾少量 Token 即可恢复前缀缓存；冷上下文还可从 SSD 前瞻预取，空闲副本则可通过 <strong>vLLM Sleep Mode v2</strong> 将显存驻留压至 <code>~3 MiB/GPU</code>（<code>3–6 s</code> 休眠 / <code>4–7 s</code> 唤醒，见 <a class="cross-link" href="#b6">B6</a>）。</li>',
    '    </ul>',
    '  </div>',
    '  <div class="compare-col" data-tone="info">',
    '    <p class="compare-col-title">(b) 推理运维标准化、缓存钉死路由与防蒸馏防护</p>',
    '    <ul>',
    '      <li><strong>vLLM Recipes 版本化配置基线</strong>：用机器可读、绑定模型与硬件版本的声明式 Recipe 取代口口相传的 CLI 启动参数，并与 <strong>NVIDIA NIM</strong> 生产配置基线对齐，统一管理并行度、量化格式与 Piecewise CUDA Graphs 策略。</li>',
    '      <li><strong>Cache-Pinned Model Routing（如 Anthropic Auto Router）</strong>：传统“逐轮大小模型路由”每切换一次模型就会把底层 Prefix/Radix KV 缓存清零（导致输入账单上升 <code>5.83&times;</code>）。生产经济路由器改为<strong>首轮判型、整会话钉死模型</strong>，在模型单价档位与 <code>90%+</code> 前缀命中率间取得平衡，直接降低 <a class="cross-link" href="#overview/token-economics-four-metrics">成功任务成本（Cost per Successful Task）</a>。</li>',
    '      <li><strong>前沿 API 防蒸馏与思维链防护</strong>：为阻断通过批量自动化查询抽取长思维链（CoT）的黑盒蒸馏，前沿推理网关普遍在服务层叠加异常查询指纹检测、思维链摘要化或密码学签名封装（见 <a class="cross-link" href="#c1">C1</a> <code>signature</code> / <code>encrypted_content</code>）与动态限流水印防护。</li>',
    '    </ul>',
    '  </div>',
    '</div>',

    '<h2 id="a3-scheduler-code">六、核心机制骨架：vLLM V1 统一预算调度器与生产分层卸载配置</h2>',
    '<p>以下两标签页整理了可直接复用的工程骨架。标签页 1 是遵循 <strong>vLLM V1 统一预算字典 <code>{req_id: num_tokens}</code></strong> 思路的调度器核心，涵盖 Radix 树最长前缀匹配、CoW 引用计数、Decode 优先护航与尾请求 <code>RECOMPUTE</code> 抢占、Chunked Prefill 及异步卸载钩子。标签页 2 给出 <strong>vLLM V1 + LMCache</strong>、<strong>SGLang + HiCache</strong> 与 <strong>NVIDIA Dynamo KVBM + NIXL</strong> 的生产配置模板：</p>',

    '<div class="code-tabs" data-code-tabs>',
    '  <div class="code-tablist" role="tablist" aria-label="vLLM V1 统一预算调度器 Python 核心与生产分层 KV 卸载配置">',
    '    <button type="button" role="tab" aria-selected="true">vLLM V1 统一预算 + Radix 调度器 (python)</button>',
    '    <button type="button" role="tab" aria-selected="false">vLLM / SGLang HiCache / Dynamo 配置 (bash)</button>',
    '  </div>',
    '  <div class="code-tab-panel" role="tabpanel">',
    '    <pre class="code-block" data-title="v1_unified_scheduler.py"><code data-lang="python">from collections import deque\n' +
    'from dataclasses import dataclass, field\n' +
    '\n' +
    '@dataclass\n' +
    'class Request:\n' +
    '    req_id: str\n' +
    '    prompt_ids: list\n' +
    '    num_computed: int = 0            # 已完成 Prefill/Decode 的总 Token 数\n' +
    '    block_ids: list = field(default_factory=list)\n' +
    '    output_len: int = 0\n' +
    '\n' +
    '    @property\n' +
    '    def total_len(self) -&gt; int:\n' +
    '        return len(self.prompt_ids) + self.output_len\n' +
    '\n' +
    'class UnifiedV1Scheduler:\n' +
    '    """vLLM V1 风格统一预算调度器：输出 {req_id: num_tokens}，集成 Radix 前缀复用与 RECOMPUTE。"""\n' +
    '\n' +
    '    def __init__(self, kv_pool, radix_tree, offload_mgr, token_budget: int = 2048, max_seqs: int = 128):\n' +
    '        self.kv_pool = kv_pool\n' +
    '        self.radix_tree = radix_tree     # LRU 基数树：管理 ref_cnt == 0 的可复用 HBM 物理页\n' +
    '        self.offload_mgr = offload_mgr   # 分层异步写回/预取代理 (LMCache / HiCache / KVBM)\n' +
    '        self.token_budget, self.max_seqs = token_budget, max_seqs\n' +
    '        self.running, self.waiting = [], deque()\n' +
    '\n' +
    '    def _evict_or_preempt_for(self, req: Request, need_tokens: int) -&gt; tuple:\n' +
    '        # 仅允许阶段 1 为在途请求调用：先 LRU 淘汰 ref_cnt == 0 冷页，再 LIFO 抢占尾请求\n' +
    '        if self.kv_pool.free_slots() &lt; need_tokens:\n' +
    '            self.radix_tree.evict_lru_until(self.kv_pool, need_tokens)\n' +
    '        preempted = False\n' +
    '        while self.kv_pool.free_slots() &lt; need_tokens and self.running:\n' +
    '            victim = self.running.pop()\n' +
    '            self.kv_pool.dec_ref_and_free(victim.block_ids)\n' +
    '            victim.block_ids.clear()\n' +
    '            victim.num_computed = 0      # 重置进度，恢复时通过 Chunked Prefill 重算\n' +
    '            self.waiting.appendleft(victim)\n' +
    '            preempted = True\n' +
    '            if victim is req:\n' +
    '                return False, preempted\n' +
    '            if self.kv_pool.free_slots() &lt; need_tokens:\n' +
    '                self.radix_tree.evict_lru_until(self.kv_pool, need_tokens)\n' +
    '        return self.kv_pool.free_slots() &gt;= need_tokens, preempted\n' +
    '\n' +
    '    def step(self) -&gt; dict:\n' +
    '        scheduled_tokens, budget_left, preempted_this_step, idx = {}, self.token_budget, False, 0\n' +
    '\n' +
    '        # 阶段 1：优先护航全部在途请求（含未完成的 Chunked Prefill 与 1-tok Decode）\n' +
    '        while idx &lt; len(self.running) and budget_left &gt; 0:\n' +
    '            req = self.running[idx]\n' +
    '            alloc_tok = min(max(1, req.total_len - req.num_computed), budget_left)\n' +
    '            ok, did_preempt = self._evict_or_preempt_for(req, alloc_tok)\n' +
    '            preempted_this_step = preempted_this_step or did_preempt\n' +
    '            if not ok:\n' +
    '                continue                 # 当前请求自身被抢占，idx 不递增且绝不波及已调度前驱\n' +
    '            req.block_ids.extend(self.kv_pool.append_slots(req.block_ids, alloc_tok))\n' +
    '            req.num_computed += alloc_tok\n' +
    '            scheduled_tokens[req.req_id] = alloc_tok\n' +
    '            budget_left -= alloc_tok\n' +
    '            idx += 1\n' +
    '\n' +
    '        # 阶段 2：仅当本步未发生抢占时吸收新请求；绝不抢占在途请求，仅淘汰 ref_cnt == 0 冷前缀\n' +
    '        while not preempted_this_step and self.waiting and budget_left &gt; 0 and len(self.running) &lt; self.max_seqs:\n' +
    '            req = self.waiting[0]\n' +
    '            prompt_len = len(req.prompt_ids)\n' +
    '            if prompt_len == 0:\n' +
    '                self.waiting.popleft()\n' +
    '                continue\n' +
    '            hit_blocks, raw_hit = self.radix_tree.match_prefix(req.prompt_ids)\n' +
    '            if raw_hit &lt; prompt_len and self.offload_mgr.has_remote_prefix(req):\n' +
    '                self.offload_mgr.prefetch_async(req, after_len=raw_hit)  # 异步预取，本拍跳过\n' +
    '                break\n' +
    '            hit_len = min(raw_hit, prompt_len - 1)\n' +
    '            hit_blocks = list(hit_blocks[:hit_len])\n' +
    '            chunk = min(max(req.total_len - hit_len, 1), budget_left)\n' +
    '            # 先临时锁定命中前缀页防 LRU 误淘汰；HBM 不足时完整回滚，不脏化等待请求\n' +
    '            pinned = list(self.kv_pool.inc_ref(hit_blocks) or hit_blocks) if hit_blocks else []\n' +
    '            if self.kv_pool.free_slots() &lt; chunk:\n' +
    '                self.radix_tree.evict_lru_until(self.kv_pool, chunk)\n' +
    '            if self.kv_pool.free_slots() &lt; chunk:\n' +
    '                if pinned:\n' +
    '                    self.kv_pool.dec_ref_and_free(pinned)\n' +
    '                break\n' +
    '            req.block_ids = pinned + list(self.kv_pool.append_slots(pinned, chunk))\n' +
    '            req.num_computed = hit_len + chunk\n' +
    '            scheduled_tokens[req.req_id] = chunk\n' +
    '            budget_left -= chunk\n' +
    '            self.running.append(self.waiting.popleft())\n' +
    '        return scheduled_tokens</code></pre>',
    '  </div>',
    '  <div class="code-tab-panel" role="tabpanel" hidden>',
    '    <pre class="code-block" data-title="serving_offload_stack.sh"><code data-lang="bash"># ==========================================================================\n' +
    '# 1. vLLM v0.36.0 (MRV2 唯一后端) + FP8 KV + Extensible KV + LMCache 分层卸载\n' +
    '#    注：v0.34–v0.36 起 Extensible KV 默认开启且 gpu_memory_utilization=1.0\n' +
    '#        （独占卡无需传该参数；默认 --block-size 已升至 64）\n' +
    '# ==========================================================================\n' +
    'export LMCACHE_CONFIG_FILE="./lmcache_tier.yaml"\n' +
    'vllm serve meta-llama/Llama-3.3-70B-Instruct \\\n' +
    '  --tensor-parallel-size 2 \\\n' +
    '  --kv-cache-dtype fp8 \\\n' +
    '  --max-num-batched-tokens 2048 \\\n' +
    '  --max-num-seqs 128 \\\n' +
    '  --enable-prefix-caching \\\n' +
    '  --enable-chunked-prefill \\\n' +
    '  --kv-transfer-config \'{"kv_connector":"LMCacheConnectorV1","kv_role":"kv_both"}\'\n' +
    '\n' +
    '# 配套 lmcache_tier.yaml（本地 Host DRAM 128 GB + 跨节点 RDMA / NVMe 后端）：\n' +
    '# chunk_size: 256\n' +
    '# local_cpu: true\n' +
    '# max_local_cpu_size: 128.0\n' +
    '# remote_url: "lm://kv-pool-rdma:65432"\n' +
    '\n' +
    '# ==========================================================================\n' +
    '# 2. SGLang v1.0.1：Zero-Overhead 重叠调度 + RadixAttention + HiCache 分级卸载\n' +
    '# ==========================================================================\n' +
    'python3 -m sglang.launch_server \\\n' +
    '  --model-path deepseek-ai/DeepSeek-V3 \\\n' +
    '  --tp-size 8 \\\n' +
    '  --kv-cache-dtype fp8_e4m3 \\\n' +
    '  --mem-fraction-static 0.86 \\\n' +
    '  --chunked-prefill-size 2048 \\\n' +
    '  --enable-hierarchical-cache \\\n' +
    '  --hicache-ratio 2.0 \\\n' +
    '  --hicache-write-policy write_through_selective \\\n' +
    '  --grammar-backend xgrammar \\\n' +
    '  --port 30000\n' +
    '\n' +
    '# ==========================================================================\n' +
    '# 3. NVIDIA Dynamo v1.8.0+ (≥1.6.0 已修复 CVE-2026-67467)：KVBM 分层显存池 + NIXL v1.6.0\n' +
    '# ==========================================================================\n' +
    '# dynamo-kvbm.yaml 关键配置片段：\n' +
    '# kvbm:\n' +
    '#   page_size: 16\n' +
    '#   tiers:\n' +
    '#     g1_hbm:   { fraction: 0.85 }\n' +
    '#     g2_host:  { capacity_gb: 256, pinned: true }\n' +
    '#     g3_disk:  { path: "/mnt/nvme0/kv_cache", capacity_gb: 2048, gds: true }\n' +
    '#   transport:\n' +
    '#     backend: nixl\n' +
    '#     plugins: ["ucx", "gds", "posix"]\n' +
    '#     async_write_behind: true\n' +
    '#     layerwise_prefetch: true</code></pre>',
    '  </div>',
    '</div>',
    '<p><strong>生产配置核对要点（对应标签页 2 的四个关键参数）：</strong></p>',
    '<ul>',
    '  <li><strong>单步批预算（<code>--max-num-batched-tokens 2048</code> / <code>--chunked-prefill-size 2048</code>）</strong>：直接决定混合迭代步的 Token 上限 <code>C</code>。在交互式在线集群中不要盲目调大到 <code>16,384</code>，否则长 Prompt 会把单步耗时拉长至数百毫秒，抵消 Chunked Prefill 对 ITL 的保护。</li>',
    '  <li><strong>显存水位参数差异</strong>：在 <strong>vLLM <code>v0.34–v0.36.0</code></strong> 中，Extensible KV Cache 默认开启且 <code>--gpu-memory-utilization</code> 默认为 <code>1.0</code>（按预热后剩余空闲显存动态扩容，独占卡建议省略，仅多进程共卡时再显式下调）；而在 SGLang 中仍需通过 <strong><code>--mem-fraction-static 0.86</code></strong> 为 CUDA Graph 共享池、NCCL 缓冲与激活留出 <code>12–14%</code> 安全余量。</li>',
    '  <li><strong>选择性写回策略（<code>--hicache-write-policy write_through_selective</code>）</strong>：避免将每条一次性短请求都同步刷向 Host DRAM 占满 PCIe 5.0 带宽，仅对重复命中或超过长度阈值的前缀执行后台镜像。</li>',
    '  <li><strong>锁定内存与直连存储（<code>pinned: true</code> 与 <code>gds: true</code>）</strong>：分别防止 Tier 2 主机内存被操作系统换出，以及让 Tier 3 本地 NVMe SSD 通过 GPUDirect Storage 绕过内核页缓存直达 HBM，释放 <code>12 GB/s</code> 级 Gen5 磁盘带宽。</li>',
    '</ul>',

    '<h2 id="a3-runbook">七、线上排障 Runbook：KV 爆满、长尾 ITL 尖峰与前缀缓存失配定位</h2>',
    '<p>当推理服务出现 TTFT 升高、ITL 周期性卡顿、前缀缓存命中率大幅下降或抢占抖动时，可按下列排障表逐项定位：</p>',

    '<div class="runbook-box">',
    '  <p class="runbook-title">ON-CALL RUNBOOK · 在线推理引擎显存、调度与分层 KV 排障矩阵</p>',
    '  <div class="data-table-wrap">',
    '    <table class="data-table runbook-table">',
    '      <thead>',
    '        <tr><th scope="col">线上症状</th><th scope="col">第一定位信号</th><th scope="col">底层根因</th><th scope="col">止损与修复动作</th></tr>',
    '      </thead>',
    '      <tbody>',
    '        <tr><td><strong>ITL 周期性升至 200–500 ms</strong></td><td>监控出现 Prefill 批与 Decode 批交替尖峰，无 Chunked 切分日志</td><td>未开启 Chunked Prefill 或 <code>max_num_batched_tokens</code> 设得过大（如 <code>&gt; 8192</code>），长 Prompt 独占 GPU</td><td>开启 Chunked Prefill，将预算 <code>C</code> 调回 <code>1,024–2,048</code>；超长文场景迁移至 <a class="cross-link" href="#a4">A4 PD 分离</a></td></tr>',
    '        <tr><td><strong>并发未达预期即频繁触发 Preemption 重算</strong></td><td><code>vllm:num_preemptions_total</code> 持续攀升，<code>gpu_cache_usage_perc</code> 长期顶在 <code>99%</code></td><td>BF16 KV 体积过大、<code>max_num_seqs</code> 超出显存物理 <code>B_max</code>，或突发长输出耗尽空闲页</td><td>切换 <strong>FP8 KV Cache</strong>（容量翻倍）、按实测 <code>S_p95</code> 下调 <code>max_num_seqs</code>，并接入 HiCache/LMCache 卸载</td></tr>',
    '        <tr><td><strong>多轮 Agent 前缀缓存命中率突然归零</strong></td><td><code>prefix_cache_hit_rate</code> 从 <code>&gt;85%</code> 降至 <code>&lt;5%</code>，Prefill GPU 占用升高 <code>10&times;+</code></td><td>应用层在 System Prompt 头部插入动态时间戳/随机 UUID，或轮询 LB 将同会话打散到不同节点</td><td>冻结前缀尾部之前全部字节（见 <a class="cross-link" href="#c2">C2</a>），并在网关启用 <strong>Cache-Aware / 会话亲和路由</strong></td></tr>',
    '        <tr><td><strong>开启分层 KV Offload 后回灌反而拖慢 TTFT</strong></td><td>PCIe/NIC 吞吐仅 <code>5–10 GB/s</code>，大量小包 DMA 与主计算流争抢带宽</td><td>按单层单页（<code>32 KiB</code>）零碎同步拷贝，或短上下文（<code>&lt; 4K</code>）强行卸载开销超过重算</td><td>启用 <strong><code>chunk_size &ge; 256</code> 块聚合 + NIXL 异步写回</strong>，并仅对 <code>&ge; 8K–16K</code> 长前缀开启分层卸载</td></tr>',
    '        <tr><td><strong>GPU 利用率锯齿抖动，吞吐比压测低 30%</strong></td><td><code>nsys</code> 显示两步之间存在 <code>3–8 ms</code> CPU 空白缝隙</td><td>使用旧版单进程同步调度、Tokenizer 阻塞主线程，或未启用 Piecewise CUDA Graphs</td><td>升级 <strong>vLLM V1</strong>（多进程 <code>EngineCore</code>）或 <strong>SGLang v1.0 零开销 1-Step-Ahead 调度器</strong></td></tr>',
    '        <tr><td><strong>安全红线 · NVIDIA Dynamo <code>0–1.5.9</code> 暴露网络端口</strong></td><td>检查 <code>dynamo --version</code> 及 Linux 控制面监听地址是否对非受信任网络可达</td><td><strong><code>CVE-2026-67467</code>（CVSS 9.8 Critical）</strong>：未认证网络反序列化（CWE-502）可致远程代码执行</td><td>立即隔离未认证入站流量，并强制升级至 <strong>Dynamo <code>&ge;1.6.0</code>（推荐 <code>v1.8.0</code> + <code>NIXL v1.6.0</code>）</strong></td></tr>',
    '      </tbody>',
    '    </table>',
    '  </div>',
    '</div>',

    '<details class="optional-deep deep-runbook">',
    '  <summary>实战排障细节：如何在 5 分钟内区分“模型算力吃满”与“前缀路由打散引发的虚假过载”？</summary>',
    '  <div class="optional-deep-body">',
    '    <p>当多副本集群在高峰期触发 TTFT 告警且 GPU 算力利用率（<code>DCGM_FI_PROF_PIPE_TENSOR_ACTIVE</code>）升至 <code>85%+</code> 时，很容易误判为“业务流量激增、需要立刻扩容”。此时应先交叉对照两条指标：<strong>平均单请求实际计算的新 Prefill Token 数</strong>与<strong>全局前缀缓存命中率（<code>prefix_cache_hit_rate</code>）</strong>。</p>',
    '    <p>如果接入层总 QPS 与平均 Prompt 长度变化不大，但 <code>prefix_cache_hit_rate</code> 从平日的 <code>88%</code> 跌到 <code>12%</code>，说明每条请求实际重算的 Prefill Token 量膨胀了 <strong><code>7.3&times;</code></strong>，GPU 算力主要消耗在重复计算上。优先核查两处：（1）是否新上线了轮询负载均衡策略覆盖了 Prefix-Aware 路由；（2）上游 Agent 框架是否在 System Prompt 首行加入了动态字段。修复路由或模板后，通常十来分钟就能让集群算力占用回落至 <code>20%</code> 左右，避免无效扩容。</p>',
    '  </div>',
    '</details>',

    '<h2 id="a3-pitfalls">八、谬误与陷阱（Fallacies &amp; Pitfalls）</h2>',
    '<div class="pitfall-box">',
    '  <p class="callout-title">推理引擎与 KV 显存管理五大高频工程误区（以精确账本证伪）</p>',
    '  <ul>',
    '    <li><strong>误区 1：“把 <code>max_num_seqs</code> 拉到最大，在线服务的整体体验就会越好。”</strong> 证伪：加大批大小能提升离线吞吐，但并发冲破显存边界触发频繁 <code>RECOMPUTE</code> 抢占或跨过饱和拐点 <code>B*</code> 后，单用户 ITL 会迅速恶化。线上调优必须以同时满足 TTFT 与 TPOT/ITL 红线的 <strong>Goodput（达标有效吞吐）</strong>为准。</li>',
    '    <li><strong>误区 2：“只要引擎打开了 Prefix Caching，多轮 Agent 自动就能省钱提速。”</strong> 证伪：RadixAttention 依赖<strong>从第 0 个 Token 开始的逐字节严格一致</strong>。头部塞入动态时间戳、改变工具定义顺序，或者多副本前使用无状态轮询负载均衡，都会让缓存命中率归零。</li>',
    '    <li><strong>误区 3：“单卡显存很大，直接按 <code>max_model_len = 128K</code> 静态预分配连续 KV 省去页表查询更快。”</strong> 证伪：线上请求长度服从重尾分布，静态预分配会浪费 <code>60–80%</code> 显存，使并发上限成倍缩小；PagedAttention 的页表查址开销不足 <code>1%</code>，却将显存碎片压到 <code>&lt; 4%</code>。</li>',
    '    <li><strong>误区 4：“开了 Chunked Prefill 就消除了 Prefill 和 Decode 之间的一切干扰。”</strong> 证伪：Chunked Prefill 确实把单步 ITL 尖峰控制在 <code>T_step(C)</code> 内，但在混部模式下，持续涌入的长 Prompt 仍会占去每步 80%+ 的预算，且两者被迫共用同一套并行拓扑——这也是超大规模集群在 <a class="cross-link" href="#a4">A4</a> 迈向 <strong>PD 分离（Prefill-Decode Disaggregation）</strong>的原因。</li>',
    '    <li><strong>误区 5：“无论上下文多短，只要启用了 CPU/SSD KV 卸载就能显著降低首字延迟。”</strong> 证伪：对于 <code>4K</code> 短上下文（如 Llama-3 70B BF16 <code>1.342 GB</code>），PCIe 双向换入换出需 <code>53.7 ms</code>，与多卡 Chunked Prefill 重算接近且增加总线竞争；分层卸载的核心优势在于 <strong><code>16K–128K+</code> 长前缀异步写回与单向回灌</strong>（32K FP8 <code>107–119 ms</code> vs 重算 <code>3,594.5–4,688.6 ms</code>，加速 <code>30&times;–44&times;</code>）。</li>',
    '  </ul>',
    '</div>',

    '<h2 id="a3-wrapup">九、本章速查、小结、思考题与参考文献</h2>',
    '<h3 id="a3-cheatsheet">1. 推理显存、调度与分层 KV 速查表</h3>',
    '<div class="cheatsheet-box">',
    '  <div class="data-table-wrap">',
    '    <table class="cheatsheet-table">',
    '      <thead>',
    '        <tr><th scope="col">核心原语 / 模型架构</th><th scope="col">精确公式或定量锚点</th><th scope="col">解决的工程瓶颈</th></tr>',
    '      </thead>',
    '      <tbody>',
    '        <tr><td><strong>线性层饱和批 <code>B*</code></strong></td><td><code>B* = I* &middot; b_w / 2</code>；H100 <code>295</code> · H200 <code>206</code> · GB300 FP4 <code>527</code> · Rubin FP8/NVFP4 <code>456 / 513</code></td><td>划定 Decode 带宽墙与算力墙边界，指导并发与 SLO 配比</td></tr>',
    '        <tr><td><strong>架构级 KV 压缩 (128K)</strong></td><td>Llama-70B BF16 <code>42.95 GB</code> &rarr; Gemma 5:1 SWA <code>11.17 GB</code> &rarr; FlashMLA FP8 <code>5.24 GB</code> &rarr; Kimi KDA <code>1.23 GB</code></td><td>按数量级抬升单机并发上限 <code>B_max</code></td></tr>',
    '        <tr><td><strong>Paged + Chunked + Radix</strong></td><td>碎片 <code>60–80% &rarr; &lt;4%</code>；预算 <code>C = 512–2,048</code>；最长前缀零拷贝匹配</td><td>消除显存碎片、百毫秒 ITL 停顿与重复 Prefill</td></tr>',
    '        <tr><td><strong>vLLM v0.36 vs SGLang vs TRT-LLM</strong></td><td>vLLM <code>v0.36.0</code> (MRV2 / Extensible KV <code>1.0</code> / <code>block_size=64</code>)；SGLang <code>v1.0</code> (1-Step-Ahead / 1P1D <code>&minus;21–24%</code>)；TRT-LLM <code>v1.3+</code> (纯 PyTorch / <code>KVCMv2</code> / Rubin 局部域)</td><td>隐藏主机 CPU 调度延迟、简化显存与块配置并适配多代硬件</td></tr>',
    '        <tr><td><strong>四级分层 KV 回灌 (32K FP8)</strong></td><td><code>5.37 GB</code>：PCIe5 <code>107.4 ms</code> / 400G IB <code>119.3 ms</code> / NVMe <code>447.4 ms</code> vs 重算 <code>3.59–4.69 s</code>（LMCache / Mooncake / HiCache / Dynamo KVBM + NIXL）</td><td>以 <code>30&times;–44&times;</code> TTFT 加速盘活多轮长程 Agent 记忆</td></tr>',
    '      </tbody>',
    '    </table>',
    '  </div>',
    '</div>',

    '<div class="chapter-summary">',
    '  <h3 id="a3-summary">2. 本章小结</h3>',
    '  <ul>',
    '    <li>LLM 推理在物理上由算力受限的 <strong>Prefill（TTFT）</strong>与带宽受限的 <strong>Decode（TPOT/ITL）</strong>构成；随着硬件演进至 GB300 与 Vera Rubin NVFP4，饱和批阈值 <code>B*</code> 升至 <code>456–527</code>，把更高并发装进有限 HBM 成为推理系统设计的首要课题。</li>',
    '    <li>模型注意力架构直接决定显存上限：从 GQA 到 DeepSeek FlashMLA FP8（<code>40,016 B/tok</code>，<code>99.90&times;</code> 压缩）、Gemma 3 5:1 SWA（<code>11.17 GB</code> @ 128K），再到 Qwen3-Next 3:1 GDN 与 Kimi Linear 3:1 KDA+MLA（<code>1.23 GB</code> @ 128K、1M TPOT 快 <code>6.3&times;</code>），架构创新与引擎显存管理相互制约、共同演进。</li>',
    '    <li>以 PagedAttention、Continuous Batching、Chunked Prefill 与 RadixAttention 为核心原语，现代推理栈依托 <strong>vLLM <code>v0.36.0</code>（MRV2 / Extensible KV / <code>block_size=64</code>）、SGLang <code>v1.0</code> 与 TensorRT-LLM（纯 PyTorch 后端）</strong>完成单机调度。配合 <strong>LMCache / Mooncake / HiCache / Dynamo KVBM + NIXL</strong> 四级分层卸载，跨池前缀复用底座已经成形；下一章 <a class="cross-link" href="#a4">A4 集群级服务优化</a> 将继续展开 PD 分离、Wide-EP、投机解码与低比特量化。</li>',
    '  </ul>',
    '</div>',

    '<h3 id="a3-questions">3. 思考题</h3>',
    '<div class="thought-questions">',
    '  <ol>',
    '    <li><span class="badge-diff">★☆☆</span> 在单张 H200 SXM（<code>141 GB</code> HBM3e）上部署 FP8 权重（<code>70.55 GB</code>）的 Llama-3 70B，预留 <code>14.45 GB</code> 给框架与激活，净余 <code>56.00 GB</code> 供 KV Cache。对比 BF16 KV（<code>327,680 B/tok</code>）、FP8 KV（<code>163,840 B/tok</code>）与 NVFP4 KV（<code>92,160 B/tok</code>）三种配置下，平均 <code>4,096</code> Token 并发请求的理论最大并发数 <code>B_max</code> 分别是多少？哪一种配置能把并发推过 H200 的算力拐点 <code>B* = 206.1</code>？',
    '      <details><summary>展开参考思路</summary><p>每条 <code>4,096</code> Token 请求体积分别为：BF16 <code>1.342 GB</code>（<code>56 / 1.342 = 41</code> 路，计尾碎片稳态约 <code>40</code> 路）；FP8 <code>0.671 GB</code>（<code>56 / 0.671 = 83</code> 路，稳态约 <code>80</code> 路）；NVFP4 <code>0.377 GB</code>（<code>56 / 0.377 = 148</code> 路，稳态约 <code>142</code> 路）。可见在单张 H200 上，即便使用 NVFP4 KV，<code>4K</code> 上下文下的最大并发 <code>148</code> 仍低于算力拐点 <code>206.1</code>。想跨入算力区，需缩短上下文、借助 RadixAttention 大比例前缀共享减少物理页占用，或改用 MLA / 混合线性注意力架构。</p></details>',
    '    </li>',
    '    <li><span class="badge-diff">★★☆</span> 为什么在 H100/H200 上把权重从 BF16 切到 FP8 时饱和批阈值 <code>B*</code> 保持不变（<code>295.4</code> / <code>206.1</code>），而到了 <strong>Vera Rubin NVL72</strong> 上，从 BF16 切到 FP8 时 <code>B*</code> 却从 <code>208.3</code> 跳升至 <code>455.7</code>（翻了 <code>2.19&times;</code>）？',
    '      <details><summary>展开参考思路</summary><p>代入公式 <code>B* = (&Pi;_dense / &beta;) &middot; (b_w / 2)</code>，可见 <code>B* &prop; &Pi;_dense &middot; b_w</code>。在 H100/H200 上，FP8 稠密算力恰好是 BF16 的 <code>2.00&times;</code>（<code>1,979 / 989.5</code>），字节宽 <code>b_w</code> 减半为 <code>0.5&times;</code>，乘积 <code>2.00 &times; 0.5 = 1.00</code> 精确抵消。而在 Vera Rubin 上，BF16 稠密峰值为 <code>4,000 T</code>，FP8 稠密峰值为 <code>17,500 T</code>（是 BF16 的 <strong><code>4.375&times;</code></strong>），乘以位宽折半 <code>0.5</code> 后净增 <code>2.1875&times;</code>，因此 <code>208.3 &times; 2.1875 = 455.7</code>。这说明在 Rubin 上跑 FP8/NVFP4 推理时，调度器需要比 BF16 高出两倍以上的有效并发批才能充分利用 Tensor Core。</p></details>',
    '    </li>',
    '    <li><span class="badge-diff">★★☆</span> 某多轮代码助手在单张 H200 FP8 上服务平均 <code>32K</code> 共享仓库前缀（Llama-3 70B FP8 KV = <code>5.37 GB</code>），现有两种离线冷存方案：本地 NVMe Gen5（<code>12 GB/s</code>）与跨节点 400G IB RDMA 池（<code>45 GB/s</code>）。如果业务要求 <code>TTFT &le; 250 ms</code>，两种方案能否达标？如果把模型换成 DeepSeek-V3 FlashMLA FP8（<code>40,016 B/tok</code>），32K 前缀的 NVMe 回灌延迟又会降到多少毫秒？',
    '      <details><summary>展开参考思路</summary><p>对于 Llama-3 70B FP8（<code>5.37 GB</code>）：400G IB RDMA 单向回灌仅 <code>119.3 ms &lt; 250 ms</code>（达标，较全量重算 <code>4.69 s</code> 提速 <code>39.3&times;</code>），而本地 NVMe Gen5 需 <code>447.4 ms &gt; 250 ms</code>（不达标）。若模型换为 <strong>DeepSeek-V3 FlashMLA FP8</strong>（<code>40,016 B/tok</code>），<code>32,768</code> tokens 前缀体积降至 <code>32,768 &times; 40,016 B = 1.311 GB</code>（仅为 Llama-70B FP8 的 <code>1/4.1</code>），即便只用本地 NVMe Gen5 回灌也只需 <code>1.311 / 12 =</code> <strong><code>109.3 ms</code></strong>，不仅落入 <code>250 ms</code> 预算内，还显著降低了集群对 RDMA 内存池的依赖。</p></details>',
    '    </li>',
    '    <li><span class="badge-diff">★★★</span> 你的团队经营一套多租户企业 RAG 与 Agent 平台，8 个推理副本共享一组 <code>12K</code> 系统模板，但不同租户各有 <code>20K–64K</code> 私有文档库。请结合 <strong>vLLM V1 / SGLang + Cache-Aware LB + 分层 KV 卸载（LMCache / Mooncake / Dynamo KVBM）</strong>，设计一套从接入层路由到 HBM/DRAM/RDMA 淘汰策略的端到端缓存架构，避免高并发下的热点拥塞与跨租户侧信道泄露。',
    '      <details><summary>展开参考思路</summary><p>可采用四层闭环方案：(1) <strong>接入层前缀亲和与负载加权路由</strong>（参考 SGLang Cache-Aware LB / Dynamo Smart Router）：按“租户 ID + 文档前缀哈希”将请求路由至已有热前缀的副本，并设队列深度上限防止单副本过载。(2) <strong>节点内 Radix/APC 热保护</strong>：将公共 <code>12K</code> 模板常驻 HBM 高优先级区，租户私有 <code>20K–64K</code> 文档在 Prefill 完成后经 NIXL/HiCache 异步写回主机 DRAM 与跨机 RDMA 池。(3) <strong>跨副本共享与溢出切换</strong>：主副本过载时将请求溢出到空闲副本，后者通过 400G IB RDMA 在约 <code>120 ms</code> 内拉回共享 KV，避免重算 <code>4 秒</code> Prefill。(4) <strong>租户隔离边界</strong>：Radix 树与远端 KV 池的块哈希键必须混入 <code>tenant_id</code> 盐值（<code>hash(tenant_id, token_block)</code>），阻断跨租户利用 TTFT 差异探测他人私有文档的时序侧信道风险（见 <a class="cross-link" href="#c6">C6</a>）。</p></details>',
    '    </li>',
    '  </ol>',
    '</div>',

    '<h3 id="a3-refs">4. 参考文献</h3>',
    '<ol class="ref-list">',
    '  <li><span class="ref-venue">ACM SOSP 2023</span> <strong>Woosuk Kwon et al.</strong> <em>Efficient Memory Management for Large Language Model Serving with PagedAttention</em>（虚拟分页 Block Table、碎片 <code>60–80% &rarr; &lt;4%</code> 与 CoW 共享）. <a href="https://arxiv.org/abs/2309.06180" target="_blank" rel="noopener noreferrer">arXiv:2309.06180</a></li>',
    '  <li><span class="ref-venue">vLLM 2025–Dec 2026</span> <strong>vLLM Team</strong>. <em>vLLM <code>v0.34–v0.36.0</code> Releases (MRV2, Extensible KV <code>1.0</code>, <code>block_size=64</code>, SM90 FA-4 FP8-KV, CAKE, Humming WNA16, CRIU API)</em> (<a href="https://github.com/vllm-project/vllm/releases" target="_blank" rel="noopener noreferrer">vLLM Releases</a>) · <em>V1 Architecture</em> (<a href="https://vllm.ai/blog/2025-01-27-v1-alpha-release" target="_blank" rel="noopener noreferrer">V1 博文</a> · <a href="https://docs.vllm.ai/en/latest/usage/v1_guide/" target="_blank" rel="noopener noreferrer">V1 官方指南</a>) · <em>Qwen4-35B-A3B Day-0</em> (<a href="https://vllm.ai/blog/2026-12-04-qwen4-35b-a3b" target="_blank" rel="noopener noreferrer">Dec 4</a>) · <em>Sleep Mode v2</em> (<a href="https://vllm.ai/blog/2026-12-07-sleep-whole-gpu" target="_blank" rel="noopener noreferrer">Dec 7</a>) · <em>GLM-5.4 Day-0</em> (<a href="https://vllm.ai/blog/2026-12-23-glm54-day0" target="_blank" rel="noopener noreferrer">Dec 23</a>).</li>',
    '  <li><span class="ref-venue">arXiv Jan 2026</span> <strong>DeepSeek-AI</strong>. <em>Engram: Conditional Memory via Scalable N-gram Lookup</em>（O(1) 主机内存查表与异步预取的条件记忆架构基石）. <a href="https://arxiv.org/abs/2601.07372" target="_blank" rel="noopener noreferrer">arXiv:2601.07372</a></li>',
    '  <li><span class="ref-venue">USENIX OSDI 2022</span> <strong>Gyeong-In Yu et al.</strong> <em>Orca: A Distributed Serving System for Transformer-Based Generative Models</em> — 迭代级连续批处理（Continuous Batching）奠基工作。</li>',
    '  <li><span class="ref-venue">USENIX OSDI 2024</span> <strong>Amey Agrawal et al.</strong> <em>Taming Throughput-Latency Tradeoff in LLM Inference with Sarathi-Serve</em>（Unified Chunked Prefill 分块预填充与近零停顿调度）. <a href="https://arxiv.org/abs/2403.02310" target="_blank" rel="noopener noreferrer">arXiv:2403.02310</a></li>',
    '  <li><span class="ref-venue">LMSYS 2024–Dec 2026</span> <strong>Lianmin Zheng et al. / SGLang Consortium</strong>. <em>SGLang &amp; RadixAttention</em> (<a href="https://arxiv.org/abs/2312.07104" target="_blank" rel="noopener noreferrer">arXiv:2312.07104</a>), <em>SGLang Consortium</em> (<a href="https://www.lmsys.org/blog/2026-11-12-sglang-consortium/" target="_blank" rel="noopener noreferrer">Nov 2026</a>), <em>SGLang v1.0</em> (<a href="https://www.lmsys.org/blog/2026-12-04-sglang-v1/" target="_blank" rel="noopener noreferrer">Dec 4</a> · <a href="https://github.com/sgl-project/sglang/releases/tag/v1.0.1" target="_blank" rel="noopener noreferrer">v1.0.1</a>) &amp; <em>DeepSeek-V4.1-Flash H200 1P1D (&minus;21–24% E2E)</em> (<a href="https://www.lmsys.org/blog/2026-12-23-deepseek-v41-flash-h200-1p1d" target="_blank" rel="noopener noreferrer">Dec 23 Blog</a>).</li>',
    '  <li><span class="ref-venue">NVIDIA Nov–Dec 2026</span> <strong>NVIDIA TensorRT-LLM</strong>. <em>TensorRT-LLM <code>v1.3+</code> Releases</em>（纯 PyTorch 唯一后端、<code>KVCacheManagerV2</code> 异步 NIXL / Mooncake 集成、冷页低比特 KV 压缩与 Rubin 双裸片局部域）. <a href="https://github.com/NVIDIA/TensorRT-LLM/releases" target="_blank" rel="noopener noreferrer">TRT-LLM GitHub Releases</a> · <a href="https://nvidia.github.io/TensorRT-LLM/release-notes.html" target="_blank" rel="noopener noreferrer">Release Notes</a></li>',
    '  <li><span class="ref-venue">USENIX FAST 2025 · 2026</span> <strong>Ruoyu Qin et al. (Moonshot AI)</strong>. <em>Mooncake: A KVCache-centric Disaggregated Architecture for LLM Serving</em>（Transfer Engine、NVLink EGM 池化与全局 Conductor 调度）. <a href="https://arxiv.org/abs/2407.00079" target="_blank" rel="noopener noreferrer">arXiv:2407.00079</a> · <a href="https://github.com/kvcache-ai/Mooncake/releases" target="_blank" rel="noopener noreferrer">Mooncake Releases</a></li>',
    '  <li><span class="ref-venue">NVIDIA Dec 2026</span> <strong>NVIDIA Dynamo &amp; NIXL</strong>. <em>Dynamo v1.8.0 (Sidecar GA)</em> (<a href="https://github.com/ai-dynamo/dynamo/releases/tag/v1.8.0" target="_blank" rel="noopener noreferrer">v1.8.0 Release</a> · <a href="https://developer.nvidia.com/blog/run-any-inference-engine-in-its-own-container-with-a-more-modular-dynamo/" target="_blank" rel="noopener noreferrer">Modular Dynamo Blog</a>) · <em>NIXL v1.6.0</em> (<a href="https://github.com/ai-dynamo/nixl/releases/tag/v1.6.0" target="_blank" rel="noopener noreferrer">v1.6.0 Release</a>) · <em>CVE-2026-67467 (CVSS 9.8, patched &ge;1.6.0)</em> (<a href="https://www.ionix.io/threat-center/cve-2026-67467/" target="_blank" rel="noopener noreferrer">Advisory</a>).</li>',
    '  <li><span class="ref-venue">LMCache Sep 2025</span> <strong>LMCache &amp; NVIDIA Dynamo</strong>. <em>NVIDIA Dynamo + LMCache: Accelerating the Future of LLM Inference</em>（Prefill-Once Reuse-Everywhere 与跨级 KV 卸载实践）. <a href="https://blog.lmcache.ai/en/2025/09/07/nvidia-dynamo-lmcache-accelerating-the-future-of-llm-inference/" target="_blank" rel="noopener noreferrer">LMCache 官方技术博客</a></li>',
    '  <li><span class="ref-venue">arXiv 2024 / GitHub 2025</span> <strong>DeepSeek-AI</strong>. <em>DeepSeek-V2</em> (<a href="https://arxiv.org/abs/2405.04434" target="_blank" rel="noopener noreferrer">arXiv:2405.04434</a>), <em>DeepSeek-V3</em> (<a href="https://arxiv.org/abs/2412.19437" target="_blank" rel="noopener noreferrer">arXiv:2412.19437</a>) &amp; <em>FlashMLA</em> (<a href="https://github.com/deepseek-ai/FlashMLA" target="_blank" rel="noopener noreferrer">github.com/deepseek-ai/FlashMLA</a>) — MLA 与生产 <code>656 B/层</code> FP8 压缩。</li>',
    '  <li><span class="ref-venue">arXiv Mar 2025</span> <strong>Google Gemma Team</strong>. <em>Gemma 3 Technical Report</em>（5:1 局部滑动窗口 <code>W=1,024</code> + 全局注意力将 27B 128K KV 压至 <code>11.17 GB</code>）. <a href="https://arxiv.org/abs/2503.19786" target="_blank" rel="noopener noreferrer">arXiv:2503.19786</a></li>',
    '  <li><span class="ref-venue">arXiv Oct 2025</span> <strong>Moonshot AI / Kimi Team</strong>. <em>Kimi Linear: An Expressive, Efficient Attention Architecture</em>（3:1 KDA+MLA 48B-A3B，单 Token KV 再降 <code>75%</code>，1M 上下文 TPOT 提速 <code>6.3&times;</code>）. <a href="https://arxiv.org/abs/2510.26692" target="_blank" rel="noopener noreferrer">arXiv:2510.26692</a></li>',
    '  <li><span class="ref-venue">ICLR 2025 / Qwen 2025</span> <strong>Songlin Yang et al. &amp; Qwen Team</strong>. <em>Gated Delta Networks</em> (<a href="https://arxiv.org/abs/2412.06464" target="_blank" rel="noopener noreferrer">arXiv:2412.06464</a>) &amp; <em>Qwen3-Next 3:1 Hybrid</em> (<a href="https://qwen.ai/blog?id=qwen3-next" target="_blank" rel="noopener noreferrer">Qwen3-Next 技术博客</a>).</li>',
    '  <li><span class="ref-venue">MLSys 2025 / arXiv 2026</span> <strong>Yixin Dong et al.</strong> <em>XGrammar</em> (<a href="https://arxiv.org/abs/2411.15100" target="_blank" rel="noopener noreferrer">arXiv:2411.15100</a>) &amp; <em>XGrammar-2</em> (<a href="https://arxiv.org/abs/2601.04426" target="_blank" rel="noopener noreferrer">arXiv:2601.04426</a>) — 推理引擎内置结构化约束解码掩码重叠。</li>',
    '  <li><span class="ref-venue">Open Book 2026</span> <strong>李博杰 (Bojie Li)</strong>. 《深入理解 AI Infra：量化分析与系统设计》（含 DeepSeek-V4.1 / DeepInfer SWA 有界重放与 Token Cost 专项报告）. <a href="https://github.com/bojieli/ai-infra-book" target="_blank" rel="noopener noreferrer">github.com/bojieli/ai-infra-book</a> · <a href="https://bojieli.github.io/ai-infra-book/" target="_blank" rel="noopener noreferrer">在线阅读</a> · <a href="https://github.com/bojieli/ai-infra-book/blob/main/research/token-cost-2023-2026/report.md" target="_blank" rel="noopener noreferrer">Token Cost 2023–2026 Report</a></li>',
    '</ol>'
  ].join('\n');

  guide.registerChapters([
    {
      id: 'a1',
      track: 'infra',
      code: 'A1',
      title: 'AI 硬件微架构、屋顶线模型与硅片约束',
      subtitle: 'Silicon Microarchitecture, Roofline & Vera Rubin NVL72',
      difficulty: 2,
      readMinutes: 26,
      roles: ['AI Infra / 系统工程师', '架构 / 预训练工程师'],
      prerequisites: [
        { label: 'F3 · GPU、2MNK 与浮点基础', href: '#f3' },
        '理解矩阵乘法（GEMM）的 FLOPs 与字节搬移核算'
      ],
      keyTakeaways: [
        '用“数据搬移五问”绑定硬件计数器定位瓶颈，量化建模坚持 Dense 稠密口径（GB300 稀疏比 1.33×、Rubin 1.43×）与 GB/GiB（7.37%）统一换算',
        'Vera Rubin NVL72（SM107）配备 288 GB HBM4（19.2 TB/s，扫盘率 66.7/s）、NVLink 6（3.0 TB/s）与 35 P 稠密 NVFP4，并用 4× BF16 exp2 与 Counted Writes 补齐非对称短板',
        '实测慢于物理下界时遵循两步差异归因法：先核查漏算的物理流量，再用 CUDA Event 剥离主机运行时气泡（8B 案例中占总差距 88.4%）',
        'NV-HBI、NVLink-C2C 与 72-GPU Scale-Up 超节点同 800G Scale-Out 网络间存在 10–15× 带宽落差，直接划定 TP、EP 与 PP 的并行边界'
      ],
      html: a1Html
    },
    {
      id: 'a2',
      track: 'infra',
      code: 'A2',
      title: 'GPU 算子编程、编译栈与前沿注意力/GEMM 内核',
      subtitle: 'GPU Kernels, Compiler Stack & Frontier Attention/GEMM',
      difficulty: 3,
      readMinutes: 30,
      roles: ['AI Infra / 系统工程师', 'Kernel / 编译器工程师'],
      prerequisites: [
        '已掌握 A1 屋顶线模型、非对称缩放与五级存储层次',
        '熟悉 PyTorch 张量语义与基础 Python / C++ 编程'
      ],
      keyTakeaways: [
        '借助全局合并访存、32-Bank XOR Swizzle（col ^ (row & 7)）、TMA+WGMMA 与 Blackwell 256 KB TMEM，从微架构底层做好片上复用与延迟隐藏',
        'FlashAttention-1/2 用 Online Softmax 消除 N×N HBM 落盘并将 IO 压至 Θ(N²d²/M)；FA-3 在 H100 达 740 T BF16；FA-4 用 FMA exp2 与 2-CTA 在 B200 达 1,613 TFLOPS',
        '低批解码借 Split-KV 将 SM 占用率从 3.6–6.1% 提升至 97–100%；FlashMLA（3,000 GB/s / 660 T）与 DeepGEMM（~300 行 JIT 每 128 步提 FP32）展示专用核思路',
        '按算子占比分层选型：torch.compile / FlexAttention+FA-4 / Helion 负责常规融合，TileLang 覆盖跨平台，CuTe-DSL 攻热点核，Piecewise CUDA Graphs + PDL 消除发射气泡'
      ],
      html: a2Html
    },
    {
      id: 'a3',
      track: 'infra',
      code: 'A3',
      title: '推理引擎内核、分层 KV 缓存与调度架构',
      subtitle: 'Inference Engine Internals, Hierarchical KV & Scheduling',
      difficulty: 2,
      readMinutes: 28,
      roles: ['AI Infra / 系统工程师', 'Agent 系统工程师'],
      prerequisites: [
        '已掌握 A1 屋顶线拐点推导与 A2 Piecewise CUDA Graphs',
        '了解 Transformer 自回归生成与 KV Cache 基本工作流'
      ],
      keyTakeaways: [
        '线性层算术强度 I ≈ 2B/b_w 决定 Prefill 受算力约束（TTFT）、低批 Decode 受带宽约束（TPOT/ITL）；GB300 与 Rubin FP8/NVFP4 饱和批 B* 升至 456–527',
        '注意力架构决定单卡并发上限：128K KV 从 MHA 523.99 GB 压缩至 Gemma 5:1 SWA 11.17 GB、FlashMLA FP8 5.24 GB（99.90×）、Qwen3-Next 3.26 GB 与 Kimi KDA 1.23 GB',
        'PagedAttention（碎片 <4%）、Continuous Batching、Chunked Prefill 与 RadixAttention 构成 vLLM v0.36（EngineCore/MRV2）、SGLang（1-Step-Ahead）与 TRT-LLM（纯 PyTorch）的底座',
        'LMCache、Mooncake Store、SGLang HiCache 与 Dynamo KVBM + NIXL 组成四级分层 KV 卸载体系，将 32K FP8（5.37 GB）前缀回灌压至 107–119 ms（较重算提速 30×–44×）'
      ],
      html: a3Html
    }
  ]);
})(typeof window !== 'undefined' ? window : globalThis);
