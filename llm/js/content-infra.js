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
    '    <li><strong>适用角色</strong>：AI Infra / 系统工程师（全章精读）、架构与预训练工程师（重点掌握硅片面积博弈、扫盘率与屋顶线拐点）。</li>',
    '    <li><strong>前置知识</strong>：熟悉矩阵乘法的乘加浮点运算（FLOPs）计数方法，了解 GPU 显存层级与基础并行计算概念。</li>',
    '    <li><strong>本章主线</strong>：以“数据搬移五问”建立硬件计数器直觉，纵览 H100 到 <strong>Vera Rubin NVL72（2026 年 10 月官方修订版）</strong> 的六代芯片微架构演进与非对称缩放规律，严格推导屋顶线模型、扫盘率与 <code>GB/GiB</code> 换算红线，落地 Llama-3 70B 逐批 Decode 算术强度推演与 8B 两步差异归因实战，最终厘清芯片封装、超节点与跨机互联的物理带宽断崖。</li>',
    '    <li><strong>深入块提示</strong>：文中可折叠的深入解析模块可通过页首按钮一键展开，初读时可先沿主干建立定量直觉，二刷再精读硅片面积推导与排障细节。</li>',
    '  </ul>',
    '</div>',

    '<details class="optional-primer">',
    '  <summary><span>首次接触 GPU 硬件与 Roofline？先花 3 分钟补齐 SM / Warp / 2MNK / IEEE-754 底座（直达 F3）</span><span class="primer-badge">前置补课 · F3 桥接</span></summary>',
    '  <div class="optional-primer-body">',
    '    <p>如果你平时主要写后端、分布式或 PyTorch 上层代码，尚未系统学过 GPU 微架构与浮点位宽，建议先精读 <a class="cross-link" href="#f3">F3 · GPU、2MNK 与浮点基础</a>，或快速复核以下四条硬概念后再进入本章屋顶线推导：</p>',
    '    <ul>',
    '      <li><strong>SM 与 Warp（32 线程锁步）</strong>：GPU 由上百个流多处理器（SM，如 H100 为 132 个）组成，每 <code>32</code> 条线程绑定为一个 <strong>Warp</strong> 同步发射指令；片上 SRAM 极快但仅百 KB 级，片外 HBM 容量大但访存贵 1–2 个数量级。</li>',
    '      <li><strong>矩阵乘法 <code>2MNK</code> 运算账本</strong>：计算 <code>[M, K] &times; [K, N]</code> 需做 <code>M &middot; N &middot; K</code> 次乘加（FMA），即 <strong><code>2MNK</code> FLOPs</strong>，需读写 <code>(MK + KN + MN) &middot; b</code> 字节——比值 <code>I = FLOPs / Bytes</code> 决定你是被算力卡住还是被显存带宽卡住。</li>',
    '      <li><strong>IEEE-754 与 ML 浮点速记</strong>：<code>FP32</code>（<code>4 B</code>，1-8-23）、<code>FP16</code>（<code>2 B</code>，1-5-10，极易 <code>65,504</code> 溢出）、<code>BF16</code>（<code>2 B</code>，1-8-7，同 FP32 范围免 GradScaler）、<code>FP8 E4M3</code>（<code>1 B</code>，最大 448）、<code>NVFP4</code>（<code>0.5625 B</code> 含微缩放）；70B 参数在 BF16 占 <code>141 GB</code>，FP8 占 <code>70.6 GB</code>。</li>',
    '      <li><strong>十进制 GB vs 二进制 GiB</strong>：<code>1 GiB = 1.0737 GB</code>（相差 <code>7.37%</code>），本章所有显存账本均严格区分口径防止隐性 OOM。</li>',
    '    </ul>',
    '  </div>',
    '</details>',

    '<div class="problem-opener">',
    '  <p class="problem-opener-label">OPENING ENGINEERING PUZZLE · 开篇三个硬件与运行时谜题</p>',
    '  <p>在写下第一行自定义算子或调整推理引擎并发参数之前，先直面三个在生产集群中反复让资深工程师踩坑的真实物理反常：</p>',
    '  <p><strong>谜题一（显存凭空蒸发与 20 ms 延迟红线）：</strong>把 <strong>Llama-3 70B</strong>（精确参数量 <code>70,553,706,496</code>）的 BF16 权重（十进制 <code>141.11 GB</code>，二进制 <code>131.42 GiB</code>）装进两张 80 GB H100 SXM（总计 <code>160.00 GB</code> / <code>149.01 GiB</code>），静态加载后看似还剩 <code>18.89 GB</code>（<code>17.59 GiB</code>），为何刚接入几条真实请求便触发 OOM？而即便改用单卡 FP8 权重（<code>70.55 GB</code>），在单张 H100 上跑单请求 Decode 延迟为何死活压不进 <code>21 ms</code>？</p>',
    '  <p><strong>谜题二（3.07× 神秘慢速与同算力卡的 1.43× 反杀）：</strong>在一张持续带宽约 <code>1.86 TB/s</code> 的单卡工作站上运行 8B 稠密模型（BF16 权重约 <code>16 GB</code>）的 <code>batch = 1</code> 生成，按显存带宽计算的物理耗时下界仅为 <strong><code>8.62 ms</code></strong>，初版 PyTorch Eager 脚本的墙钟延迟却飙到 <strong><code>26.5 ms</code></strong>（慢了整整 <code>3.07&times;</code>）；另一边，把线上节点从 H100 换成 <strong>BF16/FP8 峰值算力分毫未涨</strong>的 H200（同为 <code>989.5 TFLOPS</code> BF16 稠密），同配置单请求 Decode 吞吐却瞬间暴涨 <strong><code>1.43&times;</code></strong>。</p>',
    '  <p><strong>谜题三（Vera Rubin 为何把指数单元猛扩 4 倍，却把 HBM4 带宽从 22 下修至 19.2 TB/s）：</strong>在 2026 年 10 月公布的 <strong>Vera Rubin NVL72</strong> 正式量产规格中，NVIDIA 一方面在单封装内把 HBM4 带宽目标从早期预览的 <code>22 TB/s</code> 务实回调至 <code>19.2 TB/s</code>、NVLink 6 从 <code>3.6 TB/s</code> 回调至 <code>3.0 TB/s</code>，另一方面却专门为看似微不足道的特殊函数单元投入宝贵硅片面积，将 BF16 <code>exp2</code> 吞吐拉升至 Blackwell 的 <strong><code>4&times;</code></strong>，同时 NVFP4 稀疏对稠密的加速倍率从历史惯例的 <code>2.00&times;</code> 收缩到了 <strong><code>1.43&times;</code></strong>。这三个看似割裂的数字，背后受同一套硅片物理规律支配——<strong>数据搬移成本与芯片面积零和约束</strong>。</p>',
    '</div>',

    '<h2 id="a1-data-movement">一、第一性原理：数据搬移五问与五级存储互联层次</h2>',
    '<p>在 4 nm 乃至 3 nm 先进制程下，芯片内部的晶体管开关能量已压低到飞焦耳（fJ）量级，一次片上 FP16/BF16 乘加（FMA）运算几乎“不要钱”；真正昂贵的是跨过硅中介层（Silicon Interposer）从片外 HBM 颗粒读取 1 字节数据，其延迟高达 <code>400–600</code> 个时钟周期，单字节搬运能耗比片上一次浮点乘加高出 <strong>1 到 2 个数量级</strong>。李博杰在《深入理解 AI Infra：量化分析与系统设计》中一针见血地指出：<strong>数据搬移（Data Movement）而非裸算力，塑造了现代 AI 基础设施的全部架构决策</strong>。算子融合、KV Cache 压缩、张量并行边界乃至超节点形态，本质上全都是在与数据搬移的能耗墙和带宽墙做交易。</p>',

    '<h3 id="a1-five-questions">1. 将“数据搬移五问”落地为硬件计数器诊断框架</h3>',
    '<p>面对任意一个慢于预期的训练步、推理迭代或自定义内核，不要急着修改超参数或凭直觉猜测瓶颈。将“搬什么、搬多少、搬几次、经过哪里、谁必须等它”这五个问题逐一绑定到具体的硬件计数器（如 Nsight Compute / <code>ncu</code> 与 Nsight Systems / <code>nsys</code> 指标）和字节账本，就能在几分钟内定位真正的物理瓶颈：</p>',

    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr>',
    '        <th scope="col">数据搬移追问</th>',
    '        <th scope="col">核心工程审视对象</th>',
    '        <th scope="col">对应硬件性能计数器 / 诊断信号</th>',
    '        <th scope="col">典型大模型量化例子与破局手段</th>',
    '      </tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>1. 搬什么（What）</strong></td><td>区分有效张量（权重、KV、梯度）与可消除的中间物化张量</td><td><code>dram__bytes_read.sum</code> / <code>dram__bytes_write.sum</code> 读写比</td><td>标准注意力把 <code>N&times;N</code> 分数矩阵落盘 HBM（32K 序列单层吃掉 <code>274.88 GB</code>）；通过 <a class="cross-link" href="#a2">A2</a> FlashAttention 片上融合彻底消除写回</td></tr>',
    '      <tr><td><strong>2. 搬多少（How Much）</strong></td><td>精确元素数 &times; 字节宽，严守十进制 <code>GB</code> 与二进制 <code>GiB</code> 一致口径</td><td>实测 DRAM 流量 vs 理论最小字节 <code>R_min</code> 的放大倍率</td><td>Llama-3 70B 权重：BF16 <code>141.11 GB</code> &rarr; FP8 <code>70.55 GB</code> &rarr; NVFP4 <code>39.69 GB</code>；单步 Decode 读流量随位宽线性削减</td></tr>',
    '      <tr><td><strong>3. 搬几次（How Many Times）</strong></td><td>字节进入片上寄存器 / TMEM / SMEM 后的空间与时间复用率</td><td>L1/L2 命中率 <code>lts__t_sector_hit_rate</code> 与 SMEM Bank 冲突率</td><td>低批 Decode 权重读 1 次只做 2 次乘加（算术强度仅 <code>1–3.6</code>）；通过连续批处理把权重复用倍数从 <code>1</code> 拉高到数百</td></tr>',
    '      <tr><td><strong>4. 经过哪里（Where）</strong></td><td>数据跨越了片上、封装内 HBM、Scale-Up 超节点还是跨机 RDMA 边界</td><td>NVLink 吞吐、PCIe 流量、<code>nccl-tests</code> 实测 BusBW</td><td>HBM4（<code>19.2 TB/s</code>）&rarr; NVLink 6 单向（<code>1.5 TB/s</code>）&rarr; 800G IB 单向（<code>100 GB/s</code>），每跨一层带宽断崖跌落约 <code>10–15&times;</code></td></tr>',
    '      <tr><td><strong>5. 谁必须等它（Who Waits）</strong></td><td>搬移是否直接阻塞关键路径，能否用异步拷贝与双缓冲完全掩盖</td><td><code>nsys</code> Timeline 空白气泡、<code>smsp__warps_issue_stalled_long_scoreboard</code></td><td>用 Hopper/Blackwell 硬件 TMA 预取掩盖 HBM 延迟，用 Piecewise CUDA Graphs 与 PDL 掩盖主机 Launch 间隙（详见 <a class="cross-link" href="#a2/a2-runtime-launch">A2 运行时消泡</a>）</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',
    '<p><strong>把“五问”直接落到单层 Transformer 权重账本上：</strong>拆解 Llama-3 70B（隐藏维 <code>d_model = 8,192</code>、中间维 <code>d_ff = 28,672</code>、<code>L = 80</code> 层）的单层权重分布，会发现一个常被低估的工程事实——注意力的 <code>W_Q (8,192&times;8,192)</code>、<code>W_K/W_V (2&times;8,192&times;1,024)</code> 与 <code>W_O (8,192&times;8,192)</code> 合计仅占单层参数的 <code>~17.6%</code>，而 SwiGLU FFN 的三张超大矩阵 <code>W_gate / W_up / W_down</code>（<code>3 &times; 8,192 &times; 28,672 = 704.6M</code> 参数/层，80 层合计 <strong><code>56.37B</code></strong> 参数）一家就吞掉了全模型 <strong><code>~79.9%</code></strong> 的权重字节与线性层搬移带宽！换言之，在短上下文低并发 Decode 中，整张 GPU 每毫秒绝大部分 HBM 流量都在反复搬运那三块 FFN 权重——这也解释了为什么把稠密 FFN 拆成稀疏 MoE（每次仅搬少数激活专家，详见 <a class="cross-link" href="#b1">B1</a>）或对线性层权重做 NVFP4 压缩，能立竿见影地将单请求解码延迟砍掉数倍。</p>',

    '<h3 id="a1-memory-tiers">2. 现代 GPU 的五级物理存储与互联带宽瀑布</h3>',
    '<p>从离 Tensor Core 最近的晶体管阵列一路向外走到万卡数据中心交换机，每一级存储与互联在<strong>容量、延迟、带宽和成本</strong>四个维度上呈现出剧烈的阶梯交换关系。架构师做系统设计时，必须在脑海里刻下这张五级物理层次图：</p>',
    '<ul>',
    '  <li><strong>L0 · 片上寄存器文件与 Blackwell/Rubin TMEM（Tensor Memory）</strong>：每个 SM 内置 <code>256 KB</code> 通用寄存器文件（<code>65,536</code> 个 32-bit 寄存器），访问延迟仅约 <code>1</code> 周期，全卡聚合带宽突破 <code>100 TB/s</code>。自 Blackwell SM100 起新增每 SM <code>256 KB</code> 专用 TMEM，专供矩阵指令直接读写累加器，避免高阶分块计算挤爆通用寄存器触发 Register Spill。</li>',
    '  <li><strong>L1 · 片上共享内存（SMEM）与 L1 数据缓存</strong>：Hopper/Blackwell 每 SM 最高可配置 <code>228 KB</code> SMEM，延迟约 <code>20–30</code> 周期，全卡聚合带宽约 <code>19–33 TB/s</code>。它是算子工程师唯一可编程的片上高速暂存区，FlashAttention 分块与 GEMM 双缓冲全靠它切断 HBM 往返。</li>',
    '  <li><strong>L2 · 全芯片统一二级缓存（L2 Cache）</strong>：容量从 H100 的 <code>50 MB</code> 扩张至 B200 的约 <code>126 MB</code>，延迟约 <code>200</code> 周期，带宽约 <code>12–20 TB/s</code>。在多 CTA 协作读取热点权重、MoE 热点专家或原子累加梯度时承担跨 SM 缓冲职责。</li>',
    '  <li><strong>L3 · 封装内高带宽显存（HBM3 / HBM3e / HBM4）</strong>：通过 2.5D CoWoS 硅中介层与计算裸片紧密集成，通过上千条至数千条超宽并行位线提供 <strong><code>3.35 TB/s</code>（H100）&rarr; <code>4.80 TB/s</code>（H200）&rarr; <code>8.00 TB/s</code>（B200/GB300）&rarr; <code>19.20 TB/s</code>（Vera Rubin HBM4）</strong> 的持续带宽，容量从 <code>80 GB</code> 演进至 <code>288 GB</code>，访问延迟 <code>400–600</code> 周期。它是绝大多数在线 Decode 负载的绝对第一瓶颈。</li>',
    '  <li><strong>L4 · Scale-Up 超节点与 Scale-Out 集群网络</strong>：芯片封装之外先走 NVLink 4/5/6 + NVSwitch 高速内存一致域（双向 <code>900 &rarr; 1,800 &rarr; 3,000 GB/s</code>，覆盖 8 卡至 72 卡整机柜），再跨出机柜经由 InfiniBand NDR/XDR 或 RoCEv2/Ultra Ethernet（单网卡单向 <code>50–100 GB/s</code>）连成万卡集群。Scale-Up 与 Scale-Out 的详细集合通信协议将在 <a class="cross-link" href="#a5">A5 互联与集合通信</a> 展开。</li>',
    '</ul>',
    '<p><strong>为什么 HBM4 能把单卡带宽直接推升至 <code>19.2 TB/s</code>，以及为什么实测有效带宽天花板通常止步于标称值的 <code>82–88%</code>？</strong>理解这一点必须深入封装微架构。传统 HBM3/HBM3e 每个垂直硅通孔（TSV）堆叠颗粒对外暴露 <strong><code>1,024-bit</code></strong> 接口——Blackwell 单封装部署 8 颗 HBM3e 颗粒构成 <code>8,192-bit</code> 总线，在接近 <code>8 Gbps/pin</code> 速率下榨出 <code>8.0 TB/s</code>，已逼近引脚速率的信号完整性与热功耗天花板。<strong>HBM4 的革命性在于把单颗堆叠接口位宽直接翻倍至 <code>2,048-bit</code></strong>，并在底层引入先进制程定制逻辑基底裸片（Base Logic Die）吸收部分路由与校验电路，因此在引脚频率温和可控的前提下，把整卡位宽暴扩至 <code>16,384-bit</code> 级，实现 <code>19.2 TB/s</code> 持续吞吐（较 GB300 跃升 <strong><code>2.40&times;</code></strong>，较 H100 跃升 <strong><code>5.73&times;</code></strong>）。</p>',
    '<p>与此同时，哪怕写出一行零冗余的连续向量拷贝内核，你在 <code>ncu</code> 里也很难看到 <code>100%</code> 的纸面 HBM 带宽：DRAM 颗粒必须周期性执行行刷新（tREFI / tRFC），片上 ECC 纠错码会切走一小部分总线周期，随机页切换触发行缓冲未命中（Row-Buffer Miss）与 Bank Group 读写转向延迟（Read-to-Write Turnaround），双裸片封装下跨 NV-HBI 访问对侧 HBM 还会叠加细微的协议跳数。因此在一线工程调优中，连续大张量读取达到标称带宽的 <strong><code>82–88%</code></strong>（即 MBU <code>0.82–0.88</code>）便已逼近真实硅片物理天花板；若 MBU 落在 <code>50–70%</code>，则往往指向 L2 分区冲突、非合并访问或小张量尾部不足（Wave Quantization）。</p>',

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
    '<p>面对错综复杂的芯片微架构参数，屋顶线模型（Roofline Model，Williams/Waterman/Patterson, CACM 2009）提供了一把极其锋利的奥卡姆剃刀：将任意芯片抽象为<strong>稠密峰值算力 <code>&Pi;</code></strong>（FLOPs/s）与<strong>持续显存带宽 <code>&beta;</code></strong>（Bytes/s）两个上限，并将任意负载抽象为<strong>算术强度（Arithmetic Intensity）</strong><code>I = F / R</code>（每搬运 1 字节对应完成的浮点运算数）。在 2025–2026 年的超大显存芯片时代，我们还必须把<strong>扫盘率（Sweep Rate）<code>S_sweep = &beta; / M_cap</code></strong> 纳入同一张分析卡片——它衡量芯片每秒能把整块显存完整扫描多少遍，直接决定了“装得下大模型”与“读得动大模型”之间的平衡。</p>',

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
    '  <p class="formula-intuition"><strong>物理直觉：</strong>屋顶线拐点 <code>I*</code> 是衡量硬件“算力相对带宽有多饥渴”的温度计。当 H200 BF16 的 <code>I* = 206.1</code> 飙升至 GB300 NVFP4 的 <code>1,875.0</code> 和 Vera Rubin NVFP4 的 <code>1,822.9</code> 时，单次权重读取必须在芯片上支撑近两千次乘加运算才能让 Tensor Core 不空转——这就是为什么低并发推理必须向高批处理、低比特量化与投机解码演进。</p>',
    '</div>',

    '<h3 id="a1-gpu-specs">1. 从 Hopper 到 Vera Rubin NVL72：六代主力芯片微架构与规格对照</h3>',
    '<p>2023 年至 2026 年底，AI 加速器的演进跨越了 Hopper（<code>SM90</code>）、Blackwell（<code>SM100</code>，cc 10.0）、Blackwell Ultra（<strong><code>SM103</code> / <code>sm_103</code>，cc 10.3</strong>，而非 <code>SM100a</code>；同代分支另有 Thor <code>sm_110</code>、RTX 5090 / RTX PRO 6000 <code>sm_120</code> 与 DGX Spark GB10 <code>sm_121</code>）以及 2026 年 10 月定型修订的 <strong>Vera Rubin NVL72（<code>SM107</code> / <code>sm_107</code>，cc 10.7）</strong>四大代际节点。下表按<strong>单卡口径</strong>完整汇总了六款主力平台的可用容量、HBM 带宽、扫盘率、Dense 与 2:4 稀疏算力、真实拐点及 NVLink 一致域规模（所有数值均以官方最新修订版校核，与全站 <a class="cross-link" href="#overview/hardware-table">导读硬件总表</a> 严格一致）：</p>',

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
    '<p class="table-note">*注：所有 T/P 单位均为十进制 10<sup>12</sup> / 10<sup>15</sup> FLOPs/s。部分云端 HGX B200 实测 HBM3e 档位为 <code>7.7 TB/s</code>（对应拐点 <code>292.2 / 584.4 / 1,168.8</code>）。<strong>Vera Rubin NVL72（2026 年 10 月官方量产修订版，计算能力 <code>SM107</code> / <code>sm_107</code> / cc 10.7）</strong>详细整柜指标：72 颗双裸片 Rubin GPU（每颗 <code>336B</code> 晶体管、<code>224</code> SM、<code>896</code> Tensor Cores，FP32 <code>130 T</code> / FP64 <code>33 T</code>）+ 36 颗 Vera CPU（每颗 88 核自研 Olympus 核心，机柜总计最高 <code>54 TB</code> LPDDR5X 内存）；整柜 HBM4 容量 <code>20.7 TB</code>（<code>72 &times; 288 GB = 20,736 GB</code>），聚合 HBM4 带宽 <code>1,382.4 TB/s</code>（官方四舍五入标称 <code>1,400 TB/s</code>，由早期 <code>22 TB/s/卡</code> / <code>1,580 TB/s</code> 预览目标回调），NVLink 6 整柜 <code>216 TB/s</code>（由早期 <code>3.6 TB/s/卡</code> / <code>260 TB/s</code> 回调），Scale-Out 达 <code>32.4 TB/s</code>（ConnectX-9 + Quantum-X800/Spectrum-X）；整柜稠密算力 BF16 <code>288 P</code> / FP8 <code>1,260 P</code> / NVFP4 <code>2,520 P</code>（稀疏 <code>3,600 P</code>）；机柜三档供电模式为 <strong><code>MaxP 227 kW / MaxQ 187 kW / MaxLPS 156 kW</code></strong>。</p>',

    '<h3 id="a1-asymmetric-scaling">2. 硅片面积零和博弈、非对称缩放与 Vera Rubin 架构拆解</h3>',
    '<p>把上面这张六代芯片表纵向读透，能看到过去三年决定大模型算子与推理系统走向的四条核心硅片规律，每一条都直击开篇谜题三的本质：</p>',
    '<ol>',
    '  <li><strong>“NVL144”命名迷思彻底澄清</strong>：早期路线图幻灯片曾出现“NVL144”字样，让不少团队误以为 Rubin 机柜装了 144 张独立显卡。事实并非如此——与 Blackwell 一样，每颗 Rubin GPU 封装由 2 颗逼近光罩极限（约 <code>858 mm&sup2;</code>）的计算裸片经由片内 <strong>NV-HBI</strong> 极速互连拼接而成。<code>72 颗封装 &times; 2 裸片 = 144 裸片</code>，但软件视角下的 NVLink 6 一致性域依然是 <strong>72 颗逻辑 GPU（Vera Rubin NVL72）</strong>。做并行切分规划时必须按 72 卡而非 144 卡核算 Rank 数与单卡容量。</li>',
    '  <li><strong>为什么 2:4 稀疏加速比从 <code>2.00&times;</code> 崩塌到 <code>1.33&times;</code>（GB300）与 <code>1.43&times;</code>（Rubin）</strong>：在 H100 和 GB200 上，2:4 结构化稀疏恰好跳过一半零权重，把指令发射率拉满至稠密算力的 <code>2.00&times;</code>。但到了 GB300 和 Vera Rubin，芯片架构师为了在有限光罩面积与整柜功耗上限下把<strong>稠密 NVFP4 算力</strong>暴力推高（GB300 单卡 <code>10,000 &rarr; 15,000 T</code>，Rubin 单卡飙至 <code>35,000 T</code>），已经把 Tensor Core 的乘加脉动阵列、微缩放解包逻辑与 SM 指令发射端口逼近了硬件饱和上限。此时开启 2:4 稀疏无法再成倍叠加发射端口，只能挤出 <code>20,000 / 15,000 = 1.33&times;</code>（GB300）和 <code>50,000 / 35,000 = 1.43&times;</code>（Rubin）的剩余裕度。由此衍生一条残酷的算力浪费现实：在 GB300 上如果仍跑 BF16 推理，相当于把 <strong><code>83.3%</code></strong>（<code>1 - 2,500/15,000</code>）的峰值算力闲置；在 Vera Rubin 上跑 BF16 更是白白浪费掉 <strong><code>88.6%</code></strong>（<code>1 - 4,000/35,000</code>）的硅片算力！</li>',
    '  <li><strong>扫盘率 <code>S_sweep</code> 的“V 型反转”揭示 HBM4 的战略价值</strong>：从 H100（<code>41.88/s</code>）到 H200（<code>34.04/s</code>）再到 B200（<code>44.44/s</code>），当 GB300 用 12-Hi 堆叠把可用显存一口气扩充 <code>+50%</code> 至 <code>~279 GB</code> 却维持 <code>8.0 TB/s</code> 带宽不变时，扫盘率骤降到六代最低的 <strong><code>28.67/s</code></strong>——换言之，GB300 更偏向“大容量高并发容器”，而非极致单请求低延迟怪兽。直到 Vera Rubin 换装全新 2048-bit 超宽接口的 <strong>HBM4（<code>19.2 TB/s</code>，较 GB300 暴涨 <code>2.40&times;</code>、较 H100 暴涨 <code>5.73&times;</code>）</strong>，扫盘率才猛烈反弹 <strong><code>2.33&times;</code></strong> 至惊人的 <strong><code>66.67/s</code></strong>，即便装满 <code>288 GB</code> 权重与 KV，单遍全扫下界也只需 <code>15.0 ms</code>。而 2026 年 10 月将 HBM4 从 <code>22 TB/s</code> 修订至 <code>19.2 TB/s</code>、NVLink 6 从 <code>3.6 TB/s</code> 修订至 <code>3.0 TB/s</code>，恰恰反映了 227 kW 液冷功耗墙下良率、信号完整性与能效比的现实妥协。</li>',
    '  <li><strong>Rubin <code>SM107</code> 微架构与 CUDA 13.4/13.5 平台重构</strong>：在 Blackwell <code>SM100/SM103</code> 上，BF16 矩阵算力相对 H100 膨胀了 <code>2.27&times;</code>，而负责 Softmax 指数的特殊函数单元（SFU <code>MUFU.EX2</code>）吞吐几乎原地踏步，逼得 <a class="cross-link" href="#a2/a2-fa3-fa4">A2 FlashAttention-4</a> 不得不用通用 FP32 FMA 软件多项式去分摊指数负载。<strong>Vera Rubin（<code>SM107</code> / <code>sm_107</code>，cc 10.7，CUDA 13.4 + R615 驱动起原生支持，CUDA 13.5 新增 <code>sm_107</code> Tile IR 预览）</strong>在硅片与运行时两层同步修补短板：片上将 <strong>BF16/FP16 <code>exp2</code> 吞吐提升 <code>4&times;</code>、FP32 <code>exp2</code> 提升 <code>2&times;</code></strong>，将每 SM TMEM 扩容至 <strong><code>576</code> 列</strong>（相对 Blackwell 512 列再扩 12.5%）并支持高达 <strong><code>327 KiB</code> 超大共享内存（SMEM）分配</strong>，同时引入<strong>每周期 <code>2&times;</code> K 维 Tensor Core 吞吐</strong>、<strong>3-bit LUT 权重查表硬件单元</strong>、<strong>2:4 注意力激活稀疏</strong>与面向 GPU 侧无 CPU 干预通信的 <strong>Compute Fabric Transport（CFT）硬件 Counted Writes</strong>；软件编译需格外警惕<strong>架构专属 <code>sm_103a</code> cubin 在 Rubin 上直接失效</strong>（必须单独构建 <code>sm_107</code> 或保留 PTX JIT）。在系统层，<strong>CUDA 13.4</strong> 将 GH/GB/VR 等一致内存平台的默认内存管理从 NUMA 切换为 <strong>CDMM（Coherent Driver-based Memory Management）</strong>，并同步推出支持更细粒度共享 GPU 隔离的 <strong>MPS V3</strong>。</li>',
    '</ol>',
    '<p><strong>跨代缩放倍率、低精度硬件单元与机柜功耗模式的工程联动：</strong>将六代芯片的跃迁换算成无量纲倍率，可以一眼看穿 2026 年的硬件投资回报结构——从 H100 到 Vera Rubin，FP8 稠密算力飙升 <strong><code>8.84&times;</code></strong>（<code>1,979 &rarr; 17,500 T</code>），从 B200 到 Rubin 的 BF16 算力仅温和提升 <strong><code>1.78&times;</code></strong>（<code>2,250 &rarr; 4,000 T</code>），而从 GB300 到 Rubin 的 NVFP4 稠密算力则与 HBM4 带宽几乎实现同步扩张（算力 <strong><code>2.33&times;</code></strong>：<code>15,000 &rarr; 35,000 T</code>；带宽 <strong><code>2.40&times;</code></strong>：<code>8.0 &rarr; 19.2 TB/s</code>）。这意味着数据中心采购 Rubin 机柜后，算法与推理团队必须同步把主力工作负载迁移至 FP8/NVFP4 乃至 3-bit LUT 路径，才能真正兑现机柜资本开支。</p>',
    '<p>此外，现代超节点早已进入<strong>功耗封顶（Power-Capped）</strong>时代，整柜供电不再是一条固定常数，而是可按业务 SLO 动态切换的能效曲线。以 Vera Rubin NVL72 为例，官方提供 <strong><code>MaxP 227 kW</code>（极限峰值性能）</strong>、<strong><code>MaxQ 187 kW</code>（最佳能效甜点，功耗降 <code>17.6%</code>）</strong> 与 <strong><code>MaxLPS 156 kW</code>（低功耗受限机房兼容，功耗降 <code>31.3%</code>）</strong> 三档配置。由于 CMOS 动态功耗与频率近似呈立方关系（电压随频率同步抬升），从 <code>MaxP</code> 下调到 <code>MaxQ</code> 时，单卡峰值主频仅小幅回落，却换来更高的 <strong>Tokens/s/Watt</strong> 能效比；如果机房配电以总千瓦数（MW）而非机架数为上限，以 <code>MaxQ</code> 铺设更多机柜反而能在同等电费与供电额度下产出更高的集群总吞吐。同时，Rubin 原生支持 <strong>NVFP4 微缩放解包</strong>（每 16 元素共享 FP8 缩放因子）与 <strong>3-bit LUT 查表压缩</strong>，旨在让低并发权重受限推理进一步压缩 <code>R</code>；而 <strong>2:4 注意力激活稀疏</strong> 则专攻超长上下文 Prefill 阶段二次方注意力算量，形成“算力—带宽—功耗”三维协同。</p>',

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
    '  <figcaption class="diagram-caption">图 A1-2：双裸片 NV-HBI 统一封装（上）与 Blackwell SM100 非对称 SFU 瓶颈到 Vera Rubin 4× BF16 exp2 硅片级再平衡（下）对比。</figcaption>',
    '</figure>',

    '<details class="optional-deep deep-derivation">',
    '  <summary>硅片面积零和博弈：为何低精度推理芯片被迫削减 FP64 并在 227 kW 功耗墙下微调 HBM4 频率？</summary>',
    '  <div class="optional-deep-body">',
    '    <p>根据光刻机最大单次曝光视场（Reticle Limit，约 <code>858 mm&sup2;</code>），单颗裸片可容纳的晶体管总数在固定制程节点下存在物理天花板。Blackwell 通过 CoWoS-L 桥接两颗裸片达到约 <code>208B</code> 晶体管，Vera Rubin 进一步演进至 <code>336B</code> 晶体管（双裸片合计 <code>224</code> SM、<code>896</code> Tensor Cores）。然而面积增幅仅约 <code>1.6&times;</code>，NVFP4 稠密算力却要从 GB200 的 <code>10 P</code> 拉升至 <code>35 P</code>（<code>3.5&times;</code>），FP8 更是从 <code>5 P</code> 跃升至 <code>17.5 P</code>（<code>3.5&times;</code>）。</p>',
    '    <p>这笔面积账只有一种配平方式：大幅削减传统超算专用的 FP64 双精度乘加阵列（单个 FP64 乘加器占用的晶体管与布线面积是 FP4 单元的数十倍；Rubin FP64 为 <code>33 T/卡</code>，相比 <code>35,000 T</code> NVFP4 相差逾千倍），并将释放出的金属布线层和供电网格集中倾斜给低比特张量阵列、<code>2&times; K-dim</code> 归约树和 <code>4&times;</code> BF16 <code>exp2</code> 特殊函数单元。与此同时，HBM4 颗粒堆叠与 2048-bit 硅中介层物理层的动态功耗随频率呈超线性增长（<code>P &prop; C &middot; V&sup2; &middot; f</code>）：为了把 72 卡整柜稳稳压进数据中心液冷供电的三档包络（<code>MaxP 227 kW / MaxQ 187 kW / MaxLPS 156 kW</code>），将 HBM4 频率对应带宽从激进的 <code>22 TB/s</code> 回调约 <code>12.7%</code> 至 <code>19.2 TB/s</code>，可显著降低物理层漏电与电压裕量，换取更高整柜良率与持续满载不降频（Zero Thermal Throttling）的稳定吞吐。</p>',
    '  </div>',
    '</details>',

    '<h3 id="a1-gb-gib-ledger">3. 量化建模两条硬红线：Dense 算力口径与 GB vs GiB 7.37% 陷阱</h3>',
    '<p>在实际项目评审与容量规划中，八成低级翻车都源于两个单位口径错误。先用对比卡片立住两条绝对纪律：</p>',

    '<div class="compare-grid">',
    '  <div class="compare-col" data-tone="ok">',
    '    <p class="compare-col-title">正确建模口径 · Dense + 统一进制</p>',
    '    <ul>',
    '      <li><strong>算力只认 Dense 稠密峰值</strong>：H100 BF16 = <code>989.5 T</code>，GB300 FP4 = <code>15,000 T</code>，Vera Rubin FP4 = <code>35,000 T</code>（稀疏倍率分别为 <code>2.00&times; / 1.33&times; / 1.43&times;</code>，绝不直接拿 Sparse 表头除 2 估算 Rubin 或 GB300！）。</li>',
    '      <li><strong>容量先统一到纯字节再换算</strong>：<code>1 GB = 10<sup>9</sup> B</code>，<code>1 GiB = 2<sup>30</sup> B = 1,073,741,824 B = 1.07374 GB</code>（相差 <strong><code>+7.37%</code></strong>）。</li>',
    '      <li><strong>显存必留 10–15% 运行时安全垫</strong>：覆盖 CUDA Context、cuBLAS/cuDNN workspace、PyTorch caching allocator 碎片与前向临时激活。</li>',
    '    </ul>',
    '  </div>',
    '  <div class="compare-col" data-tone="danger">',
    '    <p class="compare-col-title">高频翻车反模式 · Sparse 幻觉与单位混减</p>',
    '    <ul>',
    '      <li><strong>把 2:4 Sparse 当稠密峰值算 MFU</strong>：拿 H100 <code>1,979 T</code> 算训练 MFU，会误把业界顶尖的 <code>48%</code> 算成 <code>24%</code>，白白浪费数周优化人力；拿 Rubin <code>50 P</code> 直接除以 2 估算稠密算力，更会错算成 <code>25 P</code> 而低估真实 <code>35 P</code> 达 <code>28.6%</code>！</li>',
    '      <li><strong>拿 GB 减 GiB 酿成线上 OOM</strong>：<code>nvidia-smi</code> 报 <code>MiB/GiB</code>，而硬件标称 <code>80 GB</code> 和 safetensors 估算常按十进制 <code>GB</code>。把 <code>160 GB</code> 当 <code>160 GiB</code> 减去 <code>131.42 GiB</code> 权重，会凭空虚构出 <code>11 GB</code> 根本不存在的显存。</li>',
    '    </ul>',
    '  </div>',
    '</div>',

    '<p>以开篇谜题一的 <strong>Llama-3 70B</strong>（精确参数量 <code>70,553,706,496</code>）为例，逐项核对四种主流存储精度在十进制 <code>GB</code> 与二进制 <code>GiB</code> 下的精确权重占用（注意 NVFP4 采用 16 元素共享 1 个 FP8 E4M3 缩放因子的两级微缩放，每参数等效 <code>4 + 8/16 = 4.5 bit = 0.5625 B</code>；OCP MXFP4 采用 32 元素共享 1 个 E8M0 缩放因子，每参数等效 <code>4 + 8/32 = 4.25 bit = 0.53125 B</code>）：</p>',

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
    '  <p class="formula-intuition"><strong>MoE 装机铁证（DeepSeek-V3 685B FP8）：</strong>DeepSeek-V3 主体 <code>671B</code> 叠加 <code>14B</code> 多词元预测模块（MTP）共 <code>685B</code> 参数，FP8 权重加保留 BF16 层与缩放因子共占约 <strong><code>688.6 GB</code>（<code>641.3 GiB</code>）</strong>。一台 <code>8&times; H100</code>（总标称 <code>640 GB</code> / <code>596.0 GiB</code>）连静态权重本身都装不下；换成 <code>8&times; H200</code>（<code>1,128 GB</code> / <code>1,050.5 GiB</code>），扣除权重与 <code>12–15%</code> 安全垫后净余约 <code>270–304 GB</code> 给 MLA KV Cache——这也从物理上锁死了单机部署旗舰 MoE 的最低显存门槛。</p>',
    '</div>',

    '<h3 id="a1-lower-bounds">4. 物理下界实战：Llama-3 70B 逐批 Decode 推演与两步差异归因法</h3>',
    '<p id="a1-decode-walkthrough">现在把屋顶线公式真正推演到底，解答开篇谜题一与谜题二的全部量化细节。对于 Llama-3 70B（<code>P = 70.55B</code>、<code>L = 80</code>、<code>n_h = 64</code>、<code>n_kv = 8</code>、<code>d_h = 128</code>），在批次 <code>B</code>、上下文长度 <code>S</code> 下执行 1 步 Decode 时，线性层浮点运算为 <code>F_lin = 2 &middot; P &middot; B</code>（<code>B = 1</code> 时为 <code>0.1411 TFLOPs</code>，<code>B = 256</code> 时为 <code>36.1235 TFLOPs</code>），注意力核浮点运算为 <code>F_attn = 4 &middot; B &middot; L &middot; n_h &middot; d_h &middot; S</code>（<code>B = 256, S = 256</code> 为 <code>0.1718 TFLOPs</code>，<code>S = 1,024</code> 为 <code>0.6872 TFLOPs</code>），单步总 HBM 读取量为 <code>R = W + B &middot; S &middot; KV_tok</code>（其中 Llama-3 70B 单 Token KV 在 FP8 下为 <code>163,840 B</code>，NVFP4 下为 <code>92,160 B</code>）。</p>',
    '<p>下表精确对比了短上下文（<code>S = 256</code>）与中等上下文（<code>S = 1,024</code>）在五种硬件部署配置、<code>B = 1</code> 与 <code>B = 256</code> 两种并发下的物理下界（100% 理想硬件利用率口径）。请特别留意 <strong><code>1&times; H200 FP8</code> 在 <code>B = 256</code> 时从算力受限翻转回带宽受限</strong>的经典临界现象：</p>',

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
    '      <tr><td><strong>1× H200 FP8</strong><br><small>141G · 4.80 TB/s</small></td><td class="num">B=256, S=256</td><td class="num">70.55 + 10.74<br>= 81.29</td><td class="num">36.295</td><td class="num"><strong>446.5 &gt; 412.3</strong></td><td class="num">16.94 / <strong>18.34</strong><br>&rarr; <strong>18.34 ms</strong></td><td><strong>首次跨越进入算力受限区！</strong>（系统 <code>13,958 tok/s</code>）</td></tr>',
    '      <tr><td><strong>1× H200 FP8</strong><br><small>141G · 4.80 TB/s</small></td><td class="num">B=256, S=1,024</td><td class="num">70.55 + 42.95<br>= 113.50</td><td class="num">36.811</td><td class="num"><strong>324.3 &lt; 412.3</strong></td><td class="num"><strong>23.65</strong> / 18.60<br>&rarr; <strong>23.65 ms</strong></td><td><strong>翻转回带宽受限！</strong>KV 读取暴涨 <code>4&times;</code> 稀释算术强度，拖垮整卡延迟</td></tr>',
    '      <tr><td><strong>1× GB300 NVFP4</strong><br><small>279G · 8.00 TB/s</small></td><td class="num">B=1 / B=256<br>(S=256)</td><td class="num">39.71 / 45.73</td><td class="num">0.142 / 36.295</td><td class="num">3.6 / 793.8<br>vs 1,875.0</td><td class="num"><strong>4.96</strong> / <strong>5.72 ms</strong></td><td>单用户理想 <code>201.5 / 175.0 tok/s</code>；即便 <code>B=256</code> 仍距拐点 <code>1,875</code> 逾两倍</td></tr>',
    '      <tr><td><strong>1× Vera Rubin FP8</strong><br><small>288G · 19.2 TB/s</small></td><td class="num">B=1 / B=256<br>(S=1,024)</td><td class="num">70.72 / 113.50</td><td class="num">0.144 / 36.811</td><td class="num">2.0 / 324.3<br>vs 911.5</td><td class="num"><strong>3.68</strong> / <strong>5.91 ms</strong></td><td>HBM4 把单卡 FP8 Decode 压至 <code>3.68 ms</code>（<code>272 tok/s</code>，较 H100 快 <code>5.73&times;</code>）</td></tr>',
    '      <tr><td><strong>1× Vera Rubin NVFP4</strong><br><small>288G · 19.2 TB/s</small></td><td class="num">B=1 / B=256<br>(S=256)</td><td class="num">39.71 / 45.73</td><td class="num">0.142 / 36.295</td><td class="num">3.6 / 793.8<br>vs 1,822.9</td><td class="num"><strong>2.07</strong> / <strong>2.38 ms</strong></td><td>单用户极限 <strong><code>483.5 tok/s</code></strong>，<code>B=256</code> 聚合吞吐破 <strong><code>107,492 tok/s</code></strong>！</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',
    '<p class="table-note">扩展检验：若上下文继续拉长至 <code>S = 4,096, B = 256</code>，Llama-3 70B 的 FP8 KV 将膨胀到 <code>171.80 GB</code>（<code>70.55 + 171.80 = 242.35 GB</code>），直接把 <code>2&times; H100 (160 GB)</code> 与 <code>1&times; H200 (141 GB)</code> 双双打爆 OOM；而单张 <strong>GB300 NVFP4</strong> 或 <strong>Vera Rubin NVFP4</strong> 权重加 NVFP4 KV 仅 <code>39.69 + 96.64 = 136.32 GB</code>，单卡轻松容纳，物理下界分别为 <code>17.04 ms</code> 与 <code>7.10 ms</code>！</p>',
    '<p><strong>深度解读“长上下文算术强度反噬”与实际天花板折算：</strong>上表中 <code>1&times; H200 FP8</code> 在 <code>B = 256</code> 时的两次相变极具教学价值。当 <code>S = 256</code> 时，权重读取（<code>70.55 GB</code>）占总搬移量的 <code>86.8%</code>，256 条并发请求共同分摊这份权重，把全层算术强度推升到 <code>446.5 FLOPs/B</code>，成功越过 H200 FP8 拐点 <code>412.3</code> 进入算力区（<code>T_cmp = 18.34 ms &gt; T_mem = 16.94 ms</code>）。但只要每条请求的上下文长度拉长 4 倍到 <code>S = 1,024</code>，每条请求必须各自读取 4 倍大的私有 KV Cache（彼此无法跨请求复用！），导致 KV 搬移从 <code>10.74 GB</code> 暴涨至 <code>42.95 GB</code>，而 GQA-8 注意力核对每个 FP8 KV 字节仅执行 <code>2 &times; (64 / 8) = 16 FLOPs/Byte</code> 的运算（远低于 <code>412.3</code>）。结果整个步骤的平均算术强度被硬生生拉回 <code>324.3</code>，整卡重新跌回带宽受限区（<code>T_mem = 23.65 ms</code>）。更现实的是，若代入 <code>85%</code> 工程可持续 HBM 带宽利用率折算，<code>1&times; H100 FP8 B=1</code> 的物理墙会从理论 <code>21.07 ms</code> 抬升至约 <code>24.8 ms</code>，而开篇 8B 案例剥离主机开销后的 <code>10.7 ms</code>（相对 <code>8.62 ms</code> 达 <code>80.6%</code> MBU）实际上已经触及了真实 DRAM 物理天花板的 <code>95%</code> 左右！</p>',

    '<p><strong>三大典型负载的屋顶线落点与并行策略对拐点的影响：</strong>把同一块 GPU 放进不同业务场景，它的物理瓶颈会彻底反转。第一，<strong>大规模预训练与长序列 Prefill</strong> 的单步有效 Token 批高达 <code>2,048–32,768+</code>，线性层算术强度远超 <code>1,875</code>，系统牢牢钉在屋顶线右侧算力受限区——此时多给 HBM 带宽几乎无收益，优化重心应放在提高 Tensor Core 利用率（FP8/NVFP4 矩阵乘、FlashAttention-4 消 SFU 停顿与 5D 并行隐藏梯度通信，见 <a class="cross-link" href="#b2">B2</a>、<a class="cross-link" href="#b3">B3</a>）。第二，<strong>低并发在线交互 Decode</strong>（如高价值代码补全或实时语音助手，<code>B = 1–32</code>）的算术强度跌至 <code>1–100</code>，深陷屋顶线左侧带宽区——此时对单节点加张量并行（TP）之所以能压低单用户延迟，是因为 <code>TP = k</code> 把每卡需读的权重体积缩小为 <code>W / k</code>（等效聚合带宽放大 <code>k&times;</code>），直到每层两次 AllReduce 的固定跳数延迟（<code>2 &middot; &alpha;_hop</code>）反超省下的 HBM 读取时间为止。第三，<strong>大并发吞吐型 Decode 与 RL 采样 Rollout</strong> 则游走在拐点边缘：微小的上下文增长或 KV 精度变化都会让整机在带宽墙与算力墙之间反复横跳，必须借持续监控 <code>MFU</code> 与 <code>MBU</code> 联合调优。</p>',
    '<p>当算出了绝对物理下界 <code>T_lower</code>，实测时间 <code>T_real</code> 却远远落后时，最忌讳的是跳过归因、一上来就盲目手写 CUDA 算子。李博杰提出的<strong>两步差异归因法（Two-Step Gap Attribution）</strong>配合 MFU / MBU 指标，能像手术刀一样把“分析模型漏项”与“可消除的运行时气泡”彻底剥离：</p>',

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
    '  <p class="formula-intuition"><strong>决策铁律：</strong>只要 <code>Gap_ratio &gt; 1.35</code>，严禁直接重写底层内核！先跑一次 <code>torch.cuda.Event</code> 纯 GPU 计时对照墙钟时间，通常能在 5 分钟内抓出占掉一大半耗时的主机侧同步毒瘤。</p>',
    '</div>',

    '<p>让我们用开篇谜题二的真实 8B 模型诊断记录（权重 <code>~16 GB</code> BF16，单卡带宽 <code>~1.86 TB/s</code>，<code>B = 1</code> 物理下界 <strong><code>8.62 ms</code></strong>），按时间线走完一次标准的两步差异归因全过程：</p>',

    '<ol class="step-timeline">',
    '  <li class="step-item">',
    '    <div class="step-head"><span class="step-num">STEP 01</span><span class="step-title">基线观测：PyTorch Eager 端到端墙钟耗时严重掉队</span><span class="step-badge">26.5 ms · MBU 32.5% · 3.07× 下界</span></div>',
    '    <div class="step-body">初版推理脚本实测单 Token 端到端耗时 <code>26.5 ms</code>，相比物理带宽下界 <code>8.62 ms</code> 凭空多出 <strong><code>17.88 ms</code></strong>（<code>Gap_ratio = 3.07&times;</code>）。如果凭感觉下结论，很容易误判为“显卡带宽没跑满”或“GEMM 算子太差”。</div>',
    '  </li>',
    '  <li class="step-item">',
    '    <div class="step-head"><span class="step-num">STEP 02</span><span class="step-title">归因第一步：核查解析模型是否漏算真实物理流量</span><span class="step-badge">漏项 &lt; 0.5 ms · 排除模型偏差</span></div>',
    '    <div class="step-body">补算短上下文 KV Cache 读取、LM Head 投影以及逐层中间激活写回流量，总计增量数据搬移耗时不足 <code>0.5 ms</code>。由此铁证确认：物理下界 <code>8.62 ms</code> 并未漏掉主要物理项，多出来的 <code>17+ ms</code> 必为系统或算子低效。</div>',
    '  </li>',
    '  <li class="step-item">',
    '    <div class="step-head"><span class="step-num">STEP 03</span><span class="step-title">归因第二步（A）：剥离主机侧同步日志与 CPU 统计</span><span class="step-badge">26.5 &rarr; 12.1 ms · MBU 71.2%</span></div>',
    '    <div class="step-body">移除解码主循环内每步触发 <code>cudaStreamSynchronize</code> 的 <code>tensor.item()</code> 日志打印与 Python 统计代码，未改一行 GPU 算子，单步墙钟时间瞬间腰斩至 <strong><code>12.1 ms</code></strong>，立省 <code>14.4 ms</code>，MBU 直接翻倍突破 <code>71.2%</code>。</div>',
    '  </li>',
    '  <li class="step-item">',
    '    <div class="step-head"><span class="step-num">STEP 04</span><span class="step-title">归因第二步（B）：用 CUDA Event 隔离纯 GPU 核执行时间</span><span class="step-badge">12.1 &rarr; 10.7 ms · MBU 80.6%</span></div>',
    '    <div class="step-body">在设备流前后打点 <code>torch.cuda.Event</code> 剥离掉剩余 <code>1.4 ms</code> 的 Python 逐核 Launch 间隙，测得纯 GPU 执行耗时仅 <strong><code>10.7 ms</code></strong>（MBU 跃升至 <strong><code>80.6%</code></strong>，距理论下界仅余 <code>+2.08 ms</code> / <code>+24.1%</code> 真实核损耗）。算总账：全部 <code>17.88 ms</code> 差距中，高达 <strong><code>15.8 ms / 17.88 ms = 88.4%</code></strong> 竟是纯主机运行时开销！剩余发射间隙交由 <a class="cross-link" href="#a2/a2-runtime-launch">A2 Piecewise CUDA Graphs</a> 一键抹平。</div>',
    '  </li>',
    '</ol>',

    '<p>下方嵌入了交互式 <strong>屋顶线与算术强度实验室（Calc 1）</strong>，可实时切换 Hopper、Blackwell 与 Vera Rubin 六代主流硬件预设、精度、批大小与序列长度，对照上文解析账本亲手观察算术强度如何跨越拐点 <code>I*</code>：</p>',
    '<div class="lab-mount" data-lab="calc-1" data-mode="roofline"></div>',

    '<h2 id="a1-estimator-code">三、核心机制骨架：零 GPU 屋顶线账本与 CUDA Event 归因探针</h2>',
    '<p>专业 AI Infra 工程师的习惯是在申请昂贵 GPU 集群之前，先用不到 70 行零依赖 Python 把物理下界、扫盘率与显存红线算死；拿到机器后第一时间用 CUDA Event 探针把墙钟时间劈成“主机发射开销”和“纯 GPU 执行耗时”。以下两段生产级脚本可直接带入日常容量评估与性能剖析：</p>',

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
    '<p><strong>一线评审如何使用这两套诊断脚本：</strong>在立项评审或机型选型阶段，先用 <code>roofline_ledger.py</code> 扫一遍目标 SLA 下的 <code>(B, S)</code> 矩阵——如果单卡或多卡物理下界 <code>t_lower_ms</code> 本身已经高于业务 TPOT 红线（例如单张 H100 FP8 跑 Llama-3 70B 的物理底线已是 <code>21.07 ms</code>，而业务要求 <code>&lt; 15 ms</code>），就应立刻叫停“靠调参压进 15 ms”的徒劳尝试，改为切换 H200 / 2&times;H100 TP2 / NVFP4 或投机解码方案。等到系统上线压测、发现实测耗时超标时，再在推理 Worker 进程中挂入 <code>cuda_event_gap_probe.py</code>：若输出显示 <code>host_gap_share_pct &ge; 40%</code>，说明大量时间被浪费在 CPU 调度队列、Python 分词同步或逐小核发射间隙上，优先治理同步点并开启 Piecewise CUDA Graphs；若 <code>mbu_gpu</code> 本身显著低于 <code>0.75</code>（在带宽区）或 <code>mfu</code> 低于 <code>0.45</code>（在算力区），再将问题精准移交给 Nsight Compute（<code>ncu</code>）硬件屋顶线图谱，逐个击破热点算子的访存与指令流水瓶颈（进入 <a class="cross-link" href="#a2">A2</a> 与 <a class="cross-link" href="#a6">A6</a>）。</p>',

    '<h2 id="a1-interconnect">四、硅片边界与超节点物理互联：NV-HBI、NVLink 4/5/6 与带宽断崖</h2>',
    '<p>单颗芯片即便拥有 <code>288 GB</code> HBM4 与 <code>35 PFLOPS</code> 算力，面对 671B–1T+ 参数量的 MoE 旗舰模型或百万 Token 级长上下文，数据依然必须跨出单颗封装。理解芯片封装内、超节点机柜内（Scale-Up）与跨机集群（Scale-Out）三道物理边界上的带宽断崖，是决定张量并行（TP）、专家并行（EP）与流水线并行（PP）切分方案的唯一物理依据。</p>',

    '<h3 id="a1-silicon-fabric">1. 封装内与主机一致性边界：NV-HBI 与 Grace / Vera C2C</h3>',
    '<ul>',
    '  <li><strong>NV-HBI（High-Bandwidth Interface）</strong>：在 Blackwell 与 Vera Rubin 上，两颗光罩极限裸片之间采用高达 <code>10 TB/s</code> 量级的片内全一致互连，延迟低至几十纳秒，向软件呈现单一逻辑 GPU 地址空间与统一 L2/HBM 视图——这是克服光刻机面积墙的物理基石。</li>',
    '  <li><strong>CPU-GPU 内存一致互连（NVLink-C2C）</strong>：传统 x86 主机受限于 PCIe Gen5 &times;16（单向理论 <code>64 GB/s</code>、实测约 <code>50 GB/s</code>），CPU 内存很难参与高频 KV 卸载或激活换出。GB200/GB300 的 Grace CPU 与 Vera Rubin 的 Vera CPU 通过 <strong>NVLink-C2C</strong>（单向 <code>450 GB/s</code>、双向 <code>900 GB/s</code>，Vera 进一步跃升）把每机柜高达 <code>16.7 TB</code>（GB300）至 <strong><code>54 TB</code>（Vera Rubin）</strong> 的主机 LPDDR5X 内存纳入统一虚拟地址空间，使跨级 KV Offload 的带宽暴涨近一个数量级。</li>',
    '</ul>',
    '<p><strong>封装内双裸片 NUMA 悬崖与跨级搬移实战账本：</strong>切忌把 NV-HBI 的“逻辑地址统一”误解为“物理带宽完全均匀”！底层物理 L2 缓存与 HBM 控制器依然分属左右两片硅片——NVIDIA 与 vLLM 团队在 2026 年 12 月 Vera Rubin 实测中首次披露：<strong>单裸片本地 HBM4 读取可达约 <code>18 TB/s</code>，而当权重跨双裸片条带化（Striped）读取时，跨 NV-HBI 事务开销会使有效带宽骤降至仅约 <code>13 TB/s</code>（落差高达 <code>&minus;28%</code>！）</strong>。因此旗舰内核已全面引入<strong>裸片亲和放置（Die-Local / uGPU Locality Domains）</strong>：vLLM 的 Rubin-local MegaMoE 与 TensorRT-LLM 1.3 默认将每个 MoE 专家完整锚定在单颗裸片上、仅由该裸片 SM 计算，实测立砍 MoE 核耗时 <strong><code>16%–18%</code></strong>！而在 CPU–GPU 边界上，一条 <code>32,768</code> Token 的 Llama-3 70B FP8 前缀占 <code>5.37 GB</code>（<code>5.00 GiB</code>），经传统 PCIe 5.0 &times;16（有效约 <code>50 GB/s</code>）拉回 GPU HBM 需耗时约 <strong><code>107.4 ms</code></strong>；换成 Grace/Vera 的 NVLink-C2C 一致链路后可压进 <strong><code>15–20 ms</code></strong> 量级，使主机 DRAM 从“冷备份仓库”升级为可热换入的二层 KV 缓存（与 <a class="cross-link" href="#a3">A3 分层 KV 卸载</a> 直接耦合）。</p>',
    '<p>同样的硬件协同逻辑也贯穿了矩阵核心内部的数据通道：从 Hopper 的 <code>WGMMA</code> 到 Blackwell 的 <code>tcgen05.mma</code> 再到 Vera Rubin 的 <code>2&times; K-dim</code> 阵列，硬件设计师把微缩放解包（NVFP4 每 16 元素的 E4M3 缩放因子乘法、MXFP4 每 32 元素的 E8M0 移位缩放）与 3-bit LUT 查表解码直接熔进了 Tensor Core 输入级流水线，省去了在软件侧用通用 CUDA Core 先把权重反量化成 BF16 再写回 SMEM 的巨大寄存器与带宽开销。换言之，理解 2026 年的 AI 硬件，已经不能只盯着纸面上的 TFLOPS 总数，而必须看懂每一条物理总线（片上 TMEM &harr; Tensor Core &harr; HBM4 &harr; NVLink-C2C &harr; NVLink 6 &harr; 800G NIC）的真实吞吐与硬件原生原语。</p>',

    '<h3 id="a1-supernode-cliff">2. Scale-Up 超节点跃迁（8 卡 &rarr; 72 卡）与 Scale-Out 物理断崖</h3>',
    '<p>从 Hopper 到 Vera Rubin，AI 集群最深刻的系统架构剧变不是单卡变快了，而是<strong>高带宽内存语义域（Scale-Up Domain）的规模与硬件原语发生了质变</strong>。理解为何 NVIDIA 把 GB200/GB300/Vera Rubin 超节点定格在 <strong>72 GPU 单机柜</strong>，需要同时看懂电信号衰减与液冷密度两条物理锁链：在 <code>200+ Gbps/lane</code> 的 SerDes 速率下，无源铜缆背板（Copper Cartridge Backplane）的有效传输距离被死死锁在 <strong>1–2 米</strong> 以内——这刚好够把 18 个计算托盘（每托盘 4 GPU + 2 CPU）和中央 9 台 1U NVLink Switch 托盘装进同一个标准机柜内，以零光模块成本与极低电转光延迟换取 <code>130–216 TB/s</code> 的无阻塞全互联带宽。一旦试图跨出单个机柜扩展 Scale-Up 域，就必须用昂贵且高功耗的光收发器（Optical Transceiver）或共封装硅光（CPO）替代铜缆——这正是华为 CloudMatrix 384（通过全光互连将 Unified Bus 扩展至跨机柜 384 颗昇腾 NPU）与 Google TPU Pod（利用 3D 环面 ICI 加光路交换 OCS 构建数千芯一致域）在“每字节铜缆能效”与“单域卡数上限”之间做出的不同物理权衡。</p>',

    '<div class="compare-grid">',
    '  <div class="compare-col" data-tone="info">',
    '    <p class="compare-col-title">Scale-Up 超节点（内存语义 · 亚微秒至微秒级）</p>',
    '    <ul>',
    '      <li><strong>Hopper NVLink 4</strong>：单卡 <code>900 GB/s</code> 双向（<code>450 GB/s</code> 单向），全互联止步于单机 <strong>8 GPU</strong>；一旦 TP 或 EP 跨出第 9 张卡，立刻跌落至 IB NDR <code>50 GB/s</code>（<strong><code>9&times;</code> 断崖</strong>）。</li>',
    '      <li><strong>Blackwell NVLink 5（NVL72）</strong>：通过 9 台 1U NVLink Switch 铜缆背板，将单卡 <code>1,800 GB/s</code> 双向（<code>900 GB/s</code> 单向）的一体化内存域扩张 9 倍至 <strong>72 GPU</strong>（整柜 <code>130 TB/s</code>）。</li>',
    '      <li><strong>Vera Rubin NVLink 6（NVL72）</strong>：2026 年 10 月修订版单卡达 <strong><code>3.0 TB/s</code> 双向 / <code>1.5 TB/s</code> 单向</strong>（整柜 <strong><code>216 TB/s</code></strong>），并新增硬件 <strong>Counted Writes</strong> 原语——允许 GPU 线程直接向远端 GPU 写入数据并由硬件自动递增完成计数器，无需额外往返握手或牺牲 SM 充当通信代理，极大加速低延迟 All-to-All。</li>',
    '    </ul>',
    '  </div>',
    '  <div class="compare-col" data-tone="warn">',
    '    <p class="compare-col-title">Scale-Out 数据中心网络（消息/RDMA 语义 · 跨机柜）</p>',
    '    <ul>',
    '      <li><strong>带宽物理断崖依然尖锐</strong>：即便升级到 2026 年主流 <strong>800 Gb/s</strong> 网卡（InfiniBand XDR ConnectX-8/9 或 RoCEv2/UEC 800GbE），单端口单向有效带宽约 <code>90–100 GB/s</code>，仍仅为 Rubin NVLink 6 单向（<code>1,500 GB/s</code>）的 <strong><code>1/15</code></strong>、为 HBM4（<code>19,200 GB/s</code>）的 <strong><code>1/192</code></strong>！</li>',
    '      <li><strong>并行策略的铁律</strong>：高频紧耦合通信（TP AllReduce、小批 Wide-EP All-to-All、机柜内 KV 页直读）必须死死锁在 Scale-Up 超节点内；跨机柜 Scale-Out 仅承载可与计算异步重叠的大块流量（FSDP/ZeRO 梯度规约、PP 激活传递、跨池 RDMA KV 迁移）。</li>',
    '      <li><strong>延伸深潜</strong>：关于 NCCL Ring/Tree/NVLS/PAT 协议数学、RoCEv2 ECN/PFC 拥塞控制、Ultra Ethernet 1.0/1.1 逐包喷洒以及 DeepEP vs UCCL-EP 无锁传输机制，请参阅 <a class="cross-link" href="#a5">A5 互联与集合通信</a>；万卡级硬件故障、XID/SDC 与 <code>nsys/ncu</code> 剖析栈请参阅 <a class="cross-link" href="#a6">A6 集群可靠性与性能剖析</a>。</li>',
    '    </ul>',
    '  </div>',
    '</div>',
    '<p><strong>NVSwitch 在网硬件多播（NVLS / SHARP）如何改写 72 卡域内的通信代价：</strong>在传统点对点环形（Ring）AllReduce 中，每个 GPU 必须先发送 <code>(N-1)/N</code> 份数据完成 ReduceScatter、再发送 <code>(N-1)/N</code> 份完成 AllGather，总链路流量是张量体积的近 <strong><code>2&times;</code></strong>，且跳数随卡数线性膨胀。而在 NVLink 4/5/6 + NVSwitch 超节点内，交换芯片内置硬件算术归约引擎（<strong>NVLS / NVLink SHARP</strong>）：72 张卡只需各自把本地分片<strong>一次性</strong>射入交换背板，NVSwitch 在芯片内部就地完成浮点规约并单次硬件多播（Multicast）回全部 72 张卡——不仅把每卡注入流量从 <code>2&times;</code> 砍半至 <code>1&times;</code>，更将多卡规约延迟压缩至常数微秒级，这也是 GB200/GB300/Vera Rubin 超节点能把高阶 TP 与超大规模 Wide-EP 推向 72 卡而不崩盘的物理基石（完整集合通信协议公式将在 <a class="cross-link" href="#a5">A5</a> 展开）。</p>',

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
    '  <summary>硬件 Counted Writes 如何把 GPU 发起的 NVLink 6 细粒度通信延迟压至极限？</summary>',
    '  <div class="optional-deep-body">',
    '    <p>在传统多卡 All-to-All（如 MoE Token 分发）中，发送端 GPU 将数据写入远端 GPU 显存后，通常还需要额外发送一条屏障信号或原子写入标记位（Flag Write），接收端再不断轮询内存等待全部 Rank 写完——这不仅引入了额外的网络往返与内存排序栅栏（Memory Fence），还会让大量 SM 线程空转在轮询循环里消耗宝贵的执行周期。</p>',
    '    <p>Vera Rubin 在 NVLink 6 控制器中原生引入硬件 <strong>Counted Writes</strong>：发送端执行一条普通设备侧单向写指令时，硬件数据包头自动携带目标计数器地址，当有效载荷可靠落入远端 HBM4/L2 后，由接收端互联硬件自动递增完成计数。一旦计数达到预期分片数，等待中的计算 Warp 立即被硬件唤醒进入下一层 GEMM，把通信控制面的软件 SM 税压缩到近乎为零（与 <a class="cross-link" href="#a5">A5</a> 中的 IBGDA/NVSHMEM 理念一脉相承）。</p>',
    '  </div>',
    '</details>',

    '<h3 id="a1-hetero-racks-2026">3. 2026 机柜级异构算力全景（The Rack is the Product）</h3>',
    '<p>步入 2026 年底，AI 算力竞争已彻底告别“单卡参数表比拼”，全面进入 <strong>The Rack is the Product（整机柜即最小交付产品）</strong> 与<strong>硬件异构分离（HBM 通用大吞吐机柜 + SRAM 超低延迟解码机柜）</strong>并行演进的新时代。不同阵营围绕单卡 HBM 容量/带宽、铜缆 vs 以太网 Scale-Up vs 全光一致域尺度，以及底层算子编译栈形成了截然不同的工程权衡：</p>',
    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr>',
    '        <th scope="col">机柜 / 超节点平台</th>',
    '        <th scope="col">单芯显存 /<br>SRAM 与带宽</th>',
    '        <th scope="col">主力精度稠密峰值<br>(Dense 基准)</th>',
    '        <th scope="col">Scale-Up 互联<br>与域规模</th>',
    '        <th scope="col">软件栈与 2026.12 实测定位</th>',
    '      </tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr>',
    '        <td><strong>NVIDIA Vera Rubin NVL72</strong><br><small><code>SM107</code> (cc 10.7) · 2026.10 修订</small></td>',
    '        <td><code>288 GB</code> HBM4<br><code>19.2 TB/s</code> <small>(由 22T 预览校准；单裸片本地 ~18T vs 跨片 ~13T)</small></td>',
    '        <td>BF16 <code>4,000 T</code> · FP8 <code>17,500 T</code><br>NVFP4 <strong><code>35,000 T</code> Dense</strong> <small>(<code>50 P</code> 2:4 Sparse · <code>1.43&times;</code>)</small></td>',
    '        <td><strong>NVLink 6</strong> · <code>3.0 TB/s</code> 双向 <small>(原 3.6T 校准)</small> · <strong>72 GPU</strong> 全铜背板（<code>216 TB/s</code>/柜）</td>',
    '        <td>CUDA 13.4/13.5（CDMM / MPS V3 / CFT）/ CUTLASS 4.9 / TRT-LLM 1.4 / Dynamo 1.8；<strong>AWS EC2 P7 UltraServers（Vera Rubin）已于 2026-12-01 GA</strong>；2026.12 vLLM Kimi K3.1 Pro 实测达 GB300 <strong><code>8.08&times;</code></strong> 单卡吞吐（<code>103.5K tok/s/GPU</code> @ <code>238 tok/s/user</code>）</td>',
    '      </tr>',
    '      <tr>',
    '        <td><strong>NVIDIA Groq 3 LPX</strong><br><small>SRAM 超低延迟解码机柜</small></td>',
    '        <td><strong><code>500 MB</code> 片上 SRAM</strong>/LPU<br><code>150 TB/s</code>/芯 · 整柜 <strong><code>128 GB</code> / <code>40 PB/s</code></strong></td>',
    '        <td>整柜 <strong><code>315 PFLOPS</code></strong><br><small>(单 2U 托盘 16 芯 <code>19.2 P</code> FP8)</small></td>',
    '        <td>96&times;112G C2C 确定性互联 · <strong>256 LPU</strong> 域（整柜 <strong><code>640 TB/s</code></strong>）</td>',
    '        <td>与 Vera Rubin NVL72 经 Dynamo 协同构成<strong>注意力—FFN 分离（AFD）</strong>与异构投机草稿器，主打微秒级零抖动交互</td>',
    '      </tr>',
    '      <tr>',
    '        <td><strong>AMD Instinct MI455X + Helios</strong><br><small><strong><code>CDNA 5</code> (<code>gfx1250</code>)</strong> · 72-GPU ORW</small></td>',
    '        <td><strong><code>432 GB</code> HBM4</strong> (12 叠)<br><strong><code>23.3 TB/s</code></strong> 峰值 <small>(早期托盘口径 <code>19.6 TB/s</code>；另增 <code>MI450X</code> 288 GB)</small></td>',
    '        <td>BF16 <strong><code>5,000 T</code> Dense</strong> <small>(<code>10.1 P</code> Sparse)</small> · FP8 <strong><code>20,100 T</code></strong> · <strong>OCP MXFP4 <code>40,300 T</code></strong> <small>(<code>I*=214.6 / 862.7 / 1,729.6</code>)</small></td>',
    '        <td><strong>UALoE（UALink over Ethernet）</strong> <strong><code>3.6 TB/s</code></strong> 双向/卡 · <strong>72 GPU</strong>（整柜 <strong><code>260 TB/s</code></strong>；Scale-Out <code>43 TB/s</code> Vulcano 800G）</td>',
    '        <td>ROCm 10.2/10.3 + <strong>AITER <code>v0.1.34</code></strong>（<code>gfx1250</code> MLA / MegaMoE）+ <strong>FlyDSL</strong>；原生 4-bit 为 <strong>OCP MXFP4</strong>（非 NVFP4），单卡 HBM4 容量领先 <code>+50%</code>，Infinity Fabric 仅用于 EPYC Venice CPU–GPU 互联</td>',
    '      </tr>',
    '      <tr>',
    '        <td><strong>Google Ironwood (TPU7x)</strong><br><small>GA 2026.03.31</small></td>',
    '        <td><code>192 GiB</code> HBM3e<br><strong><code>7.38 TB/s</code></strong> (<code>7,380 GB/s</code>)<br><small>双芯粒 <code>2&times;96 GiB</code> 独立地址</small></td>',
    '        <td><strong><code>4,614 T</code> FP8 Dense</strong> <small>(<code>I* = 625.2</code>)</small><br>BF16 <code>2,307 T</code> <small>(<code>I* = 312.6</code>)</small></td>',
    '        <td>3D Torus ICI（<code>1.2 TB/s</code> 双向/芯）+ OCS 光路交换 · 最大 <strong><code>9,216</code> 芯 Superpod</strong></td>',
    '        <td>JAX / XLA / Pallas（非 MegaCore，JAX 将单芯暴露为 <strong>2 个逻辑设备</strong> <code>(x,y,z,chiplet)</code>）；2026-12-30 新增 <strong><code>vllm-omni-torchtpu 0.34.0</code></strong> 支撑 8&times;TPU v7x 多模态扩散推理（见 <a class="cross-link" href="#a8/a8-epd-disagg">A8</a>）</td>',
    '      </tr>',
    '      <tr>',
    '        <td><strong>AWS Trainium3 UltraServer + Trainium3SR</strong><br><small>re:Invent 2026.12</small></td>',
    '        <td>Trn3: <code>144 GB</code> HBM3e / <code>4.9 TB/s</code><br>Trn3SR: <strong>片上 SRAM 专用解码芯片</strong></td>',
    '        <td>Trn3: <strong><code>2.52 PFLOPS</code> FP8</strong>/芯<br><small>(144 芯整柜 <code>362 P</code> FP8)</small></td>',
    '        <td>NeuronLink 机柜级互连 · <strong><code>144</code> 芯超节点</strong>；下代 <strong>Trainium4</strong>（2027 H2，<code>10&times;</code> MXFP4）接入 <strong>NVIDIA NVLink Fusion</strong></td>',
    '        <td>AWS Neuron SDK；<strong>Trainium3（Prefill）+ Trainium3SR（SRAM Decode）</strong>两阶段分离将 Amazon Ergo 推升至 <strong><code>2,200–2,500+ tok/s</code></strong></td>',
    '      </tr>',
    '      <tr>',
    '        <td><strong>Huawei Atlas 950 SuperPoD</strong><br><small>Ascend 950DT · 2026.12 商用</small></td>',
    '        <td><code>96 GB</code> HBM / NPU<br><strong><code>4.0 TB/s</code></strong> / NPU<br><small>(64 NPU/计算柜)</small></td>',
    '        <td>64 芯计算柜：BF16 <strong><code>31.1 P</code></strong> (~486 T/芯) · MXFP8/HiF8 <strong><code>58.8 P</code></strong> · MXFP4 <strong><code>114.1 P</code></strong></td>',
    '        <td><strong>UnifiedBus</strong> <strong><code>1.68 TB/s</code></strong> 双向/NPU（15&times;112 GB/s，8 卡全互联刀片 + Clos；支持超大规模光域扩展）</td>',
    '        <td>vLLM Ascend + CANN + <strong>URMA Data-as-Flag</strong> W4A4 MegaMoE；2026.12 DeepSeek-V4.1-Flash DEP64 实测达 <strong><code>11,062.7 tok/s/NPU</code></strong>（B=256）与 <code>319.9 tok/s/user</code>（B=8）</td>',
    '      </tr>',
    '    </tbody>',
    '  </table>',
    '</div>',
    '<div class="callout callout-info">',
    '  <p class="callout-title">2026 年底异构机柜选型的四条核心物理判据</p>',
    '  <ul>',
    '    <li><strong>容量密度 vs 扫盘率</strong>：MI455X（<code>CDNA 5 / gfx1250</code>）的 <code>432 GB</code> HBM4（扫盘率 <code>53.9/s</code> @ <code>23.3 TB/s</code>）能以更少卡数装下万亿 MoE 或超长 KV，而 Rubin（<code>SM107</code>，已登陆 AWS EC2 P7 UltraServers）以 <code>288 GB / 19.2 TB/s</code> 维持更高扫盘率（<code>66.7/s</code>）；选型须按 <a class="cross-link" href="#overview/token-economics-four-metrics">固定模型生产成本 <code>c<sub>out</sub> = K / Y<sub>good</sub></code></a> 实测对比，并严格核验 MI455X 原生 4-bit 为 <strong>OCP MXFP4</strong> 而非 NVFP4。</li>',
    '    <li><strong>HBM 通用吞吐机柜 vs SRAM 超低延迟解码芯片</strong>：针对 <code>&gt;500–2,000+ tok/s</code> 的交互式智能体新需求，2026 年底同时涌现了 <strong>NVIDIA Groq 3 LPX</strong>（<code>40 PB/s</code> 片上 SRAM 做 AFD）与 <strong>AWS Trainium3SR</strong>（SRAM 专跑 Decode），把“按阶段分离”从软件池化推进到了物理硅片分离。</li>',
    '    <li><strong>铜缆 72 卡域 vs 以太网 Scale-Up vs 光互连超域</strong>：72 卡铜背板（NVL72）吃透每瓦能效甜点，AMD Helios 与超大规模云厂则将开放 Scale-Up 转向 <strong>UALoE / OCP ESUN</strong> 以太网芯片底座（详见 <a class="cross-link" href="#a5/a5-ualink-open-scaleup">A5 Scale-Up 阵营 2026.12 转向</a>），而 Ironwood（<code>9,216</code> 芯 OCS）与 Atlas 950（UnifiedBus）继续用大一致域补偿单芯约束。</li>',
    '    <li><strong>编译器与算子库税</strong>：硬件纸面算力能否兑现为端到端 MFU/MBU，取决于软件栈成熟度——除 CUDA/CUTLASS/cuTile 外，AMD 的 <strong>AITER <code>v0.1.34</code>/FlyDSL</strong>、Google 的 <strong>Pallas</strong> 与社区 <strong>TileLang/Triton 3.9</strong> 正成为跨厂商迁移的核心杠杆（详见 <a class="cross-link" href="#a2">A2</a>）。</li>',
    '  </ul>',
    '</div>',

    '<h2 id="a1-runbook">五、线上排障 Runbook：硬件降速、显存异常与算力黑洞定位</h2>',
    '<p>当线上推理延迟突然劣化、训练步时间偏离零 GPU 物理下界，或部署期频繁遭遇“纸面够用却秒 OOM”时，按下列五步排障矩阵由硬件底层向上逐项收敛（深度集群级故障排查可串联 <a class="cross-link" href="#a6">A6</a>）：</p>',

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
    '        <tr><td><strong>跨机 TP 扩展后单步耗时反升，AllReduce 占时飙升</strong></td><td><code>nsys</code> 中 <code>ncclDevKernel</code> 带宽跌至 <code>&lt; 50 GB/s</code>，远低于 NVLink <code>450–1,500 GB/s</code></td><td>TP 维度不慎跨越 8 卡 NVLink 4 或 72 卡 NVL72 边界，踩上 Scale-Up &rarr; Scale-Out <code>9–15&times;</code> 断崖</td><td>将 TP 严格收敛在单个 NVLink 域内，跨节点改用 PP、DP 或异步重叠的 EP/FSDP（见 <a class="cross-link" href="#a5">A5</a>）</td></tr>',
    '      </tbody>',
    '    </table>',
    '  </div>',
    '</div>',

    '<details class="optional-deep deep-runbook">',
    '  <summary>实战排障细节：如何在 3 分钟内识别“虚假 MFU 偏低”与“真实热降频”？</summary>',
    '  <div class="optional-deep-body">',
    '    <p>接到“新集群训练 MFU 只有 24%”的告警时，先执行两行快速交叉验证，再决定是否通宵改代码：第一，核查监控脚本分母中的芯片峰值 <code>&Pi;</code>——若 H100 BF16 分母写成了 <code>1,979 T</code>（2:4 稀疏值）而非 <code>989.5 T</code>（稠密值），真实 MFU 其实是 <code>48%</code>，纯属报表公式乌龙；同理，核查 GB300 NVFP4 分母应为 <code>15,000 T</code>（非 <code>20,000 T</code>），Vera Rubin NVFP4 应为 <code>35,000 T</code>（非 <code>50,000 T</code>）。</p>',
    '    <p>第二，在压测持续 10 分钟热稳态后，于所有节点并发采样 <code>nvidia-smi --query-gpu=index,clocks.sm,clocks.mem,power.draw,temperature.gpu,clocks_throttle_reasons.active --format=csv</code>。如果任何单张卡因液冷气泡或风扇故障掉频 <code>20%</code>，在同步数据并行或张量并行下，其余 71 张健康卡每一步都会被迫在 AllReduce 屏障处原地等待这 1 张慢卡，直接把整柜有效算力拉低 <code>20%</code>。</p>',
    '  </div>',
    '</details>',

    '<h2 id="a1-pitfalls">六、谬误与陷阱（Fallacies &amp; Pitfalls）</h2>',
    '<div class="pitfall-box">',
    '  <p class="callout-title">AI 硬件与屋顶线五大高频工程误区（以精确物理数字证伪）</p>',
    '  <ul>',
    '    <li><strong>误区 1：“所有 NVIDIA GPU 的 Dense 稠密算力，都等于官方稀疏表头直接除以 2。”</strong> 证伪：这一经验法则在 H100/B200/GB200 成立，但在 <strong>GB300 NVL72</strong>（NVFP4 稀疏 <code>20,000 T</code> / 稠密 <code>15,000 T</code> = <strong><code>1.33&times;</code></strong>）和 <strong>Vera Rubin NVL72</strong>（NVFP4 稀疏 <code>50,000 T</code> / 稠密 <code>35,000 T</code> = <strong><code>1.43&times;</code></strong>）上已彻底失效！拿 50 P 除以 2 估算 Rubin 稠密峰值会产生 <code>28.6%</code> 的系统性偏差。</li>',
    '    <li><strong>误区 2：“80 GB 显存塞进 70 GB 权重后还余 10 GB，足够装下 9.5 GiB 的激活和 KV Cache。”</strong> 证伪：十进制与二进制相差 <code>7.37%</code>，<code>9.5 GiB = 10.20 GB</code>，光是显存体积就已经超标，叠加 <code>1–2 GB</code> CUDA Context 与碎片必然瞬间 OOM。任何容量相减必须先统一到同一字节进制，并预留 <code>10–15%</code> 安全垫。</li>',
    '    <li><strong>误区 3：“Vera Rubin NVL144 意味着单机柜有 144 张独立显卡，能把 144 路并行无痛塞进去。”</strong> 证伪：144 指的是双裸片封装下的 <code>72 &times; 2</code> 颗计算裸片，软件可见的逻辑 GPU 仍是 <strong>72 颗（Vera Rubin NVL72）</strong>，每颗 <code>288 GB</code> HBM4，整柜总计 <code>20.7 TB</code> 而非 <code>41.4 TB</code>。</li>',
    '    <li><strong>误区 4：“芯片峰值算力翻倍，单用户在线 Decode 吐字速度就会跟着翻倍。”</strong> 证伪：<code>batch = 1</code> Decode 的算术强度仅 <code>1.0–3.6 FLOPs/Byte</code>，深陷屋顶线左侧带宽区。单用户延迟由 <strong>HBM 带宽 <code>&beta;</code></strong> 而非算力 <code>&Pi;</code> 决定——这就是 H200 算力与 H100 持平却提速 <code>1.43&times;</code>、而 GB300 NVFP4 算力比 GB200 高 <code>1.5&times;</code> 却在低批 Decode 延迟上几乎打平的铁证。</li>',
    '    <li><strong>误区 5：“实测比理论带宽下界慢了 3 倍，肯定是矩阵乘法算子写得太烂。”</strong> 证伪：在开篇 8B 归因案例中，<code>26.5 ms</code> vs <code>8.62 ms</code> 的 <code>17.88 ms</code> 总差距里，高达 <code>15.8 ms</code>（<strong><code>88.4%</code></strong>）是主机侧日志同步与 Kernel Launch 气泡，纯 GPU 执行其实早已达到 <code>10.7 ms</code>（MBU <code>80.6%</code>）。不做两步归因就盲目重写 CUDA Kernel 往往白忙一场。</li>',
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
    '        <tr><td><strong>扫盘率 <code>S_sweep</code></strong></td><td><code>S_sweep = &beta; / M_cap</code></td><td>H100 <code>41.9/s</code> · GB300 低谷 <code>28.7/s</code> · Vera Rubin 跃升 <strong><code>66.7/s</code></strong></td></tr>',
    '        <tr><td><strong>Vera Rubin 修订规格</strong></td><td><code>SM107</code> (cc 10.7) · <code>288 GB</code> HBM4 · <code>19.2 TB/s</code> · <code>3.0 TB/s</code> NL6</td><td>Dense <code>4/17.5/35 P</code> vs Sparse <code>50 P</code>（<code>1.43&times;</code>）；<code>576</code> 列 TMEM / <code>327 KiB</code> SMEM / <code>4&times;</code> BF16 <code>exp2</code>；CUDA 13.4+ CDMM；<code>227/187/156 kW</code>（GB300 为 <code>SM103</code>，MI455X 为 <code>CDNA 5 / gfx1250</code>）</td></tr>',
    '        <tr><td><strong>带宽物理断崖</strong></td><td>HBM4 <code>19.2T</code> : NL6 <code>1.5T</code> : IB XDR <code>0.1T</code></td><td>每跨一级衰减 <code>~12–15&times;</code>；TP/高频 EP 严禁跨出 Scale-Up 一致域</td></tr>',
    '        <tr><td><strong>两步差异归因</strong></td><td>先核模型漏项 &rarr; 再用 CUDA Event 剥主机开销</td><td><code>T_real / T_lower &gt; 1.35</code> 时优先抓 <code>nsys</code> 气泡而非重写算子</td></tr>',
    '      </tbody>',
    '    </table>',
    '  </div>',
    '</div>',

    '<div class="chapter-summary">',
    '  <h3 id="a1-summary">2. 本章小结</h3>',
    '  <ul>',
    '    <li>现代 AI 系统的所有设计抉择皆源自<strong>数据搬移成本</strong>：用“搬什么、搬多少、搬几次、经过哪里、谁等它”绑定硬件计数器，即可在无 GPU 或上线排障时快速看穿系统本质。</li>',
    '    <li>从 H100 到 GB300（<code>SM103</code>）再到 <strong>Vera Rubin NVL72（<code>SM107</code>，2026 年 10 月修订版，12 月起登陆 AWS EC2 P7 UltraServers）</strong>，硅片面积零和博弈一方面把 NVFP4 算力推高至 <code>35 PFLOPS</code> 稠密（稀疏倍率收缩至 <code>1.33&times;/1.43&times;</code>），另一方面倒逼硬件以 HBM4（<code>19.2 TB/s</code>、扫盘率 <code>66.7/s</code>）、<code>576</code> 列 TMEM / <code>327 KiB</code> SMEM、<code>4&times;</code> BF16 <code>exp2</code>、CUDA 13.4 CDMM 与 CFT Counted Writes 修补非对称短板。</li>',
    '    <li>严守 <strong>Dense 稠密算力</strong>与 <strong>GB/GiB 统一进制</strong>，熟练运用屋顶线物理下界与两步差异归因法，是进入后续 <a class="cross-link" href="#a2">A2 算子内核</a>、<a class="cross-link" href="#a3">A3 推理引擎</a> 与 <a class="cross-link" href="#a5">A5 集群网络</a> 的共同物理底座。</li>',
    '  </ul>',
    '</div>',

    '<h3 id="a1-questions">3. 思考题</h3>',
    '<div class="thought-questions">',
    '  <ol>',
    '    <li><span class="badge-diff">★☆☆</span> 一台 8&times;H100 SXM 节点（总标称 <code>640 GB</code> HBM3）部署 FP8 精度的 DeepSeek-V3（主模型 <code>671B</code> + <code>14B</code> MTP = <code>685B</code> safetensors，含少量 BF16 保留层与缩放因子共约 <code>688.6 GB</code>）。请按十进制与二进制双重口径核证：单机 8&times;H100 能否装下？换成 8&times;H200（<code>141 GB/卡</code>）后，在不做 CPU Offload 的前提下，还能留出多少 GB 显存给 KV Cache？',
    '      <details><summary>展开参考思路</summary><p>按十进制：8&times;H100 总计 <code>640 GB &lt; 688.6 GB</code>，直接装不下；换算成二进制，<code>688.6 GB &approx; 641.3 GiB</code>，而 8&times;80 GB 实际可用仅 <code>596.0 GiB</code>，差额更清晰。若换为 8&times;H200，总显存 <code>1,128 GB</code>（<code>1,050.5 GiB</code>），扣除 <code>688.6 GB</code> 权重及约 <code>12–15%</code>（<code>135–169 GB</code>）框架激活安全垫后，仍净余 <strong><code>270–304 GB</code></strong> 专供高并发 MLA KV Cache——这正是 8&times;H200 成为单机部署满血 DeepSeek-V3 黄金配置的物理原因。</p></details>',
    '    </li>',
    '    <li><span class="badge-diff">★★☆</span> 比较单张 GB300 NVL72 GPU（<code>279 GB</code>，<code>8.0 TB/s</code>，NVFP4 <code>15,000 T</code>）与单张 Vera Rubin NVL72 GPU（<code>288 GB</code>，<code>19.2 TB/s</code>，NVFP4 <code>35,000 T</code>）运行 Llama-3 70B NVFP4 权重（<code>39.69 GB</code>）在 <code>S = 1,024</code>、<code>B = 1</code> 与 <code>B = 256</code> 时的延迟下界差异，并解释为什么两张卡的 NVFP4 拐点非常接近（<code>1,875.0</code> vs <code>1,822.9</code>），实际吞吐却拉开 <code>2.4&times;</code> 以上差距？',
    '      <details><summary>展开参考思路</summary><p><code>S = 1,024</code> 时，<code>B = 1</code> 总读取 <code>39.78 GB</code>，<code>B = 256</code> 总读取 <code>63.85 GB</code>（算术强度 <code>576.6</code>），两种并发下两张卡均处于带宽受限区。GB300 下界为 <code>4.97 ms</code>（<code>B=1</code>）与 <code>7.98 ms</code>（<code>B=256</code>），而 Vera Rubin 凭借 <code>2.40&times;</code> HBM4 带宽（<code>19.2 / 8.0</code>）把下界同步压低至 <strong><code>2.07 ms</code></strong> 与 <strong><code>3.33 ms</code></strong>。两卡拐点 <code>I* = &Pi;/&beta;</code> 之所以几乎相等，是因为 Rubin 的 NVFP4 算力（<code>2.33&times;</code>）与 HBM4 带宽（<code>2.40&times;</code>）实现了罕见的<strong>等比例同步放大</strong>——即在把整个屋顶线包络整体抬升 <code>~2.4&times;</code> 的同时，没有让机器变得比 GB300 更“挑食”高批大小。</p></details>',
    '    </li>',
    '    <li><span class="badge-diff">★★☆</span> 结合正文 <code>1&times; H200 FP8</code> 运行 Llama-3 70B 的案例：为什么 <code>B = 256, S = 256</code> 时已经进入算力受限区（<code>I = 446.5 &gt; 412.3</code>），而仅仅把上下文长度拉长到 <code>S = 1,024</code>，同一张卡就重新掉回了带宽受限区（<code>I = 324.3 &lt; 412.3</code>）？从公式角度指出哪些架构创新能阻止这种“长上下文反噬”？',
    '      <details><summary>展开参考思路</summary><p>注意力核读取 KV Cache 的算术强度仅与头数比 <code>n_h / n_kv</code> 有关（Llama-3 70B 为 GQA-8，FP8 KV 下每读 1 字节 KV 仅做约 <code>16</code> 次浮点运算，远低于 <code>412.3</code>）。当 <code>S</code> 从 256 涨到 1,024，KV 读取从 <code>10.74 GB</code> 膨胀至 <code>42.95 GB</code>，在总流量 <code>R = W + KV</code> 中占比由 <code>13.2%</code> 跳升至 <code>37.8%</code>，把全层平均算术强度狠狠拉低至拐点下方。根治手段有三条：减小每 Token KV 字节（如 DeepSeek MLA、Gemma 5:1 SWA、Kimi KDA，详见 <a class="cross-link" href="#a3/a3-kv-math">A3 KV 账本</a>）、对 KV 实施 FP8/NVFP4 量化，以及采用 PD 分离让 Decode 集群专享更大显存与带宽配比（详见 <a class="cross-link" href="#a4">A4</a>）。</p></details>',
    '    </li>',
    '    <li><span class="badge-diff">★★★</span> 假如你的 64 卡推理集群上线后观测到 MFU 仅 <code>6%</code>、MBU 仅 <code>22%</code>，团队里有人主张立刻重写 FP8 GEMM 汇编内核，有人主张升级 800G 网卡。请严格按照两步差异归因法设计一套耗时不超过 30 分钟的诊断实验，用量化证据决定真正该投研发资源的环节。',
    '      <details><summary>展开参考思路</summary><p>步骤 1（5 分钟，零 GPU 账本核对）：按实测 <code>(B, S)</code> 代入 <code>roofline_ledger.py</code> 补齐完整物理项——检查是否漏算长序列 KV 流量、TP/EP 跨卡通信流量以及 MoE 激活专家并集权重，得出真实 <code>T_lower</code> 并先区分处于带宽区还是算力区。步骤 2（10 分钟，主机/设备劈分）：用 <code>cuda_event_gap_probe.py</code> 与 <code>nsys</code> 抓取 3 个迭代步，定量对比墙钟时间、纯 GPU 时间与 <code>ncclDevKernel</code> 通信占比。若主机空白间隙占比 <code>&gt; 40%</code>，优先修 Python 同步与 Piecewise CUDA Graphs；若 NCCL 占比大且跨出 NVLink 域，优先调并行拓扑而非买新网卡；只有当纯 GPU 单核时间仍远高于 <code>T_lower</code> 时，才立项进入 <a class="cross-link" href="#a2">A2</a> 算子重写。</p></details>',
    '    </li>',
    '  </ol>',
    '</div>',

    '<h3 id="a1-refs">4. 参考文献</h3>',
    '<ol class="ref-list">',
    '  <li><span class="ref-venue">Open Book 2026</span> <strong>李博杰 (Bojie Li)</strong>. 《深入理解 AI Infra：量化分析与系统设计》（数据搬移五问、物理下界、两步差异归因法与零 GPU 静态估算器）. <a href="https://github.com/bojieli/ai-infra-book" target="_blank" rel="noopener noreferrer">github.com/bojieli/ai-infra-book</a> · <a href="https://bojieli.github.io/ai-infra-book/" target="_blank" rel="noopener noreferrer">在线阅读</a></li>',
    '  <li><span class="ref-venue">CACM 2009</span> <strong>Samuel Williams, Andrew Waterman, David Patterson</strong>. <em>Roofline: An Insightful Visual Performance Model for Multicore Architectures</em>. Communications of the ACM, 52(4), 65–76 — 屋顶线模型与算术强度拐点奠基文献。</li>',
    '  <li><span class="ref-venue">NVIDIA Spec Oct–Dec 2026</span> <strong>NVIDIA</strong>. <em>NVIDIA Vera Rubin NVL72 Official Product Specification &amp; Oct 2026 Revised Datasheet</em>（<code>SM107</code>、288 GB HBM4、19.2 TB/s 修订带宽、3.0 TB/s NVLink 6、Dense 4/17.5/35 P vs Sparse 50 P 及 227/187/156 kW 机柜功耗）· <em>AWS EC2 P7 UltraServers (Vera Rubin) GA (Dec 1, 2026)</em>. <a href="https://www.nvidia.com/en-us/data-center/vera-rubin-nvl72/" target="_blank" rel="noopener noreferrer">Vera Rubin NVL72 产品页</a> · <a href="https://dam-cdn.nvd.orangelogic.com/AssetLink/56p68o47y6f1yucpubl0ump1c0aif422.pdf" target="_blank" rel="noopener noreferrer">官方修订规格书 PDF</a> · <a href="https://blogs.nvidia.com/blog/aws-vera-rubin-general-availability-amazon-ec2-agentic-physical-ai/" target="_blank" rel="noopener noreferrer">AWS P7 GA 公告</a></li>',
    '  <li><span class="ref-venue">NVIDIA CUDA 13.4–13.5 · 2026</span> <strong>NVIDIA Documentation &amp; Developer Blog</strong>. <em>CUDA Tile IR Target Stability (<code>sm_100/103/107/110/120/121</code>)</em> (<a href="https://docs.nvidia.com/cuda/tile-ir/latest/sections/stability.html" target="_blank" rel="noopener noreferrer">Tile IR Stability</a>) · <em>CUDA Toolkit 13.4 (Rubin SM107, CDMM, MPS V3, CFT)</em> (<a href="https://developer.nvidia.com/blog/cuda-toolkit-13-4-adds-windows-on-arm-support-and-greater-control-over-shared-gpus/" target="_blank" rel="noopener noreferrer">CUDA 13.4 Blog</a> · <a href="https://docs.nvidia.com/cuda/cuda-features-archive/index.html" target="_blank" rel="noopener noreferrer">CUDA Features Archive</a>) · <em>cuDNN SM107 SDPA Backward (576 TMEM / 327 KiB SMEM)</em> (<a href="https://docs.nvidia.com/cudnn/operations/Attention/sdpa_bwd_sm107" target="_blank" rel="noopener noreferrer">cuDNN SM107 Docs</a>).</li>',
    '  <li><span class="ref-venue">NVIDIA Blog 2026</span> <strong>NVIDIA Developer Blog</strong>. <em>Inside NVIDIA Rubin GPU Architecture: Powering the Era of Agentic AI</em>（双裸片 NV-HBI、336B 晶体管、224 SM、2&times; K-dim、4&times; BF16 <code>exp2</code>、3-bit LUT 与 Counted Writes）. <a href="https://developer.nvidia.com/blog/inside-nvidia-rubin-gpu-architecture-powering-the-era-of-agentic-ai/" target="_blank" rel="noopener noreferrer">Rubin 架构深潜博文</a></li>',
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
    '    <li><strong>本章主线</strong>：从 SIMT 合并访存、32-Bank 共享内存 XOR Swizzle、Hopper TMA/WGMMA 与 Blackwell <code>tcgen05.mma</code> / <code>256 KB</code> TMEM 切入，完整推导 FlashAttention-1 到 <strong>FlashAttention-4（MLSys 2026）</strong> 的演进逻辑、反向 <code>D_i</code> 恒等式、Split-KV FlashDecoding 占用率公式与 FlashMLA / DeepGEMM 专用核，继而横向对比 <strong>Triton / PyTorch Helion / TileLang / Gluon / CuTe-DSL / FlexAttention + FA-4</strong> 现代编译栈，最终落脚于 <strong>Piecewise CUDA Graphs</strong> 与 <strong>CUDA PDL（Programmatic Dependent Launch）</strong> 消除运行时发射气泡。</li>',
    '  </ul>',
    '</div>',

    '<details class="optional-primer">',
    '  <summary><span>首次手写 GPU 算子？先爬完三阶入门阶梯（vector_add &rarr; fused_softmax &rarr; tiled GEMM）再进 FA-4 / PDL</span><span class="primer-badge">前置补课 · 算子三阶梯</span></summary>',
    '  <div class="optional-primer-body">',
    '    <p>从 PyTorch 跨越到 FlashAttention-4 与 CUDA PDL 跨度极陡。如果你尚未亲手写过 Triton/CUDA 核，建议先在 <a class="cross-link" href="#f3">F3 · GPU 与 Triton 入门实战</a> 跑通前两阶基础核，再带着以下三阶心智地图精读本章：</p>',
    '    <ol>',
    '      <li><strong>第一阶 · <code>vector_add</code>（地址偏移与边界掩码）</strong>：理解 <code>pid = tl.program_id(0)</code> 如何把大数组切成固定块 <code>BLOCK_SIZE</code>、用 <code>offs = pid * BLOCK + tl.arange(0, BLOCK)</code> 生成连续合并访存坐标，并用 <code>mask = offs &lt; N</code> 防止尾部越界写坏显存。</li>',
    '      <li><strong>第二阶 · <code>fused_softmax</code>（片上 SRAM 融合消往返）</strong>：PyTorch Eager 执行 Softmax 要把整行读写 HBM 3 遍（算 <code>max</code> &rarr; 算 <code>exp</code> &rarr; 除 <code>sum</code>）；融合核一次 <code>tl.load</code> 把整行拉进片上 SRAM，在片上完成全部规约后只写回 1 次 HBM——这正是 <strong>Online Softmax 与 FlashAttention</strong> 的直接前身（详见下文第四节前的入门心智模型）。</li>',
    '      <li><strong>第三阶 · <code>tiled GEMM</code>（二维分块与 K 维累加）</strong>：把 <code>[M, K] &times; [K, N]</code> 切为 <code>BM &times; BN</code> 输出块，沿 <code>K</code> 维以步长 <code>BK</code> 循环加载 <code>A_tile / B_tile</code> 至共享内存反复复用并累加进 <code>acc</code>（FP32）——理解了这一步，就瞬间看透了 32-Bank XOR Swizzle、TMA 软件流水与 Blackwell TMEM 存在的全部意义！</li>',
    '    </ol>',
    '  </div>',
    '</details>',

    '<div class="problem-opener">',
    '  <p class="problem-opener-label">OPENING ENGINEERING PUZZLE · 算子与微架构的三次正面碰撞</p>',
    '  <p>当你从 <a class="cross-link" href="#a1">A1</a> 拿到屋顶线物理下界，准备亲手把模型压榨到极限时，会在 GPU 算子层连续撞上三面反直觉的高墙：</p>',
    '  <p><strong>碰撞一（单层 274.88 GB 的中间张量爆炸）：</strong>按教科书公式直接用 PyTorch 写标准注意力 <code>softmax(QKᵀ / √d) · V</code>，处理一条 <code>N = 32,768</code>、<code>n_h = 64</code> 头、<code>d = 128</code> 的 BF16 序列——哪怕 <code>Q, K, V, O</code> 四个张量单张仅占 <code>536.87 MB</code>（<code>512.00 MiB</code>），中间物化的注意力分数矩阵 <code>S</code> 与概率矩阵 <code>P</code> 仅在<strong>单层</strong>就会吃掉 <code>2 &times; 64 &times; 32,768&sup2; &times; 2 B = 274.88 GB</code>（<code>256.00 GiB</code>），第一层还没算完就把 80 GB H100 撑爆 <code>3.4&times;</code>！</p>',
    '  <p><strong>碰撞二（B200 算力涨 2.27×，旧版旗舰核利用率反而暴跌）：</strong>把在 Hopper H100 上跑出 <code>740 TFLOPS</code> 的 FlashAttention-3 原样迁到 Blackwell B200（BF16 稠密峰值暴涨 <code>2.27&times;</code> 至 <code>2,250 TFLOPS</code>），利用率却剧烈下滑——因为芯片上负责算指数的特殊函数单元（SFU <code>MUFU.EX2</code>）与 SMEM 带宽几乎维持 <code>~1&times;</code> 原地踏步，原本微不足道的 Softmax 瞬间反客为主，把 2.25 PFLOPS 的矩阵核心活活饿死。</p>',
    '  <p><strong>碰撞三（B=1 长上下文解码让 94% 的 SM 全程躺平）：</strong>即便换上最快的 FlashAttention 内核，在 Llama-3 70B（<code>n_kv = 8</code>）上做单请求 <code>B = 1</code> 长序列解码，按 <code>(B, n_kv)</code> 分配线程块只启动 8 个 CTA——在 132 SM 的 H100 上 SM 占用率仅 <strong><code>6.1%</code></strong>，在 148 SM 的 B200 上仅 <strong><code>5.4%</code></strong>，到了 224 SM 的 Vera Rubin 上更是跌至 <strong><code>3.6%</code></strong>！算子工程师的全部功力，就藏在如何用片上布局、双路指令编排与运行时发射协议逐一击碎这三面墙。</p>',
    '</div>',

    '<h2 id="a2-gpu-hierarchy">一、GPU 微架构执行模型、32-Bank XOR Swizzle 与 TMEM</h2>',
    '<p>要写出逼近硅片屋顶线的内核，不能把 GPU 当成抽象的“超大 SIMD 加速器”，而必须看清一个流多处理器（SM，如 H100 含 <code>132</code> SM、B200 含 <code>148</code> SM、Vera Rubin 含 <code>224</code> SM）内部的线程调度器、片上内存体（Bank）以及异步搬运引擎是如何咬合运转的。</p>',

    '<h3 id="a2-simt-coalescing">1. SIMT Warp 执行与全局合并访存（Global Memory Coalescing）</h3>',
    '<p>CUDA 编程模型中的线程块（CTA / Thread Block）被硬件调度到单个 SM 上常驻，并按每 <strong>32 个连续线程组成一个 Warp</strong> 在单指令多线程（SIMT）流水线上锁步发射。当一个 Warp 的 32 条线程同时执行全局 HBM 加载指令（如 <code>LDG.E.128</code>）时，L1/L2 内存控制器并不会发 32 次独立请求，而是按 <strong><code>32 B</code> 扇区（Sector）与 <code>128 B</code> 缓存行（Cache Line）</strong>合并地址：如果 32 个线程访问的是连续 <code>128 B</code>（如 32 个 FP32）或连续 <code>512 B</code>（如 32 个 <code>float4</code>），硬件只需发射极少数满载扇区事务即可一次取回；反之，一旦访存步长（Stride）不对齐或按列跨步读取行主序矩阵，每个线程都会各自拉取一条 <code>32 B</code> 扇区却只用其中 <code>2–4 B</code>，直接白白浪费 <strong><code>75–93.75%</code></strong> 的 HBM 有效带宽。</p>',
    '<p>此外，每个 SM 内部通常包含 4 个 Warp 调度器（Warp Scheduler），依靠在就绪 Warp 之间做零周期上下文切换来隐藏 HBM（<code>400–600</code> 周期）与片上算术（<code>4–20</code> 周期）的发射延迟。一旦单个线程占用过多通用寄存器（每 SM 寄存器总量硬上限为 <code>256 KB = 65,536 &times; 32-bit</code>），能同时驻留 SM 的活跃 Warp 数量（Occupancy）就会断崖式下跌，甚至触发编译器把溢出变量悄悄写入 HBM 的本地内存（<strong>Register Spill</strong>），直接把算力受限核拖成带宽灾难。</p>',
    '<p><strong>破除旧观念：100% 线程占用率（Occupancy）并非永远最快！</strong>在早期 CUDA 教材里，工程师常被要求不惜一切代价拉高 Occupancy 来掩盖内存延迟；但在 Hopper/Blackwell 时代，FlashAttention-3/4 与顶级 CUTLASS GEMM 往往故意以极低 CTA 占用率（每个 SM 仅常驻 <strong><code>1–2</code> 个大型 CTA</strong>）跑出 <code>70–85%</code> 硬件峰值！原因在于 Vasily Volkov 早就揭示的 <strong>ILP（指令级并行）与 TLP（线程级并行）交换律</strong>：当每个 CTA 独享整块 <code>228 KB</code> SMEM（支撑 3–4 级 TMA 环形预取）与 <code>256 KB</code> TMEM、并在单个 Warp 内连续发射多条无依赖异步 <code>tcgen05.mma</code> / <code>WGMMA</code> 指令时，大尺寸分块直接把算术强度与片上复用拉到极限，无需再靠堆叠几十个互相争抢 SMEM 和寄存器的小 CTA 去换延迟隐藏。</p>',

    '<h3 id="a2-smem-swizzle">2. 共享内存 32-Bank 冲突与 XOR Swizzle 精确双射证明</h3>',
    '<p>片上共享内存（SMEM，Hopper/Blackwell 每 SM 最高 <code>228 KB</code>）之所以能提供高达 <code>~19–33 TB/s</code> 的聚合片上带宽，是因为硬件在物理上将其切分为 <strong>32 个宽度为 4 字节（32-bit）的独立存储体（Bank）</strong>，字节地址 <code>addr</code> 映射到 <code>bank = (addr / 4) mod 32</code>，每行恰好 <code>32 &times; 4 B = 128 B</code>。同一周期内，只要一个 Warp 的 32 条线程访问的是 32 个不同 Bank（或读取完全相同的广播地址），就能 1 周期全速返回；但若 <code>k</code> 条线程落在同一个 Bank 的不同地址，硬件只能被迫串行化为 <code>k</code> 个周期（<strong>k-way Bank Conflict</strong>）——最坏的 32 路冲突会让片上吞吐暴跌至 <strong><code>1/32</code></strong>！</p>',
    '<p>在 GEMM 和 FlashAttention 中，每次 Tensor Core 矩阵指令（如 <code>ldmatrix</code> 或 WGMMA 描述符）常以 <code>16 B</code>（8 个 BF16 元素，跨越连续 4 个 Bank）为最小访存块（Chunk），每条 <code>128 B</code> 的 SMEM 行恰好容纳 <code>8</code> 个 Chunk（列索引 <code>col &isin; {0..7}</code>）。如果不做任何布局变换，行号 <code>row</code> 对应的第 <code>col</code> 块永远落在起始 Bank <code>4 &middot; col</code>：按行 TMA 写入时 8 个块零冲突，但做 <code>Kᵀ</code> 转置读取同一列跨 8 行时，8 个块全部撞死在相同的 4 个 Bank 上，立刻触发 <strong>8 路 Bank 冲突</strong>！</p>',
    '<p>现代高性能内核（CuTe / CUTLASS / Triton / TileLang）彻底根治该问题的标准技法是 <strong>XOR Swizzle</strong>：在存入 SMEM 时将逻辑坐标 <code>(row, col)</code> 映射到物理列 <strong><code>swizzled_col = col ^ (row &amp; 7)</code></strong>（按位异或），起始 Bank 编号随之变为 <code>4 &times; (col ^ (row &amp; 7))</code>。因为异或运算在有限域上是严格双射（Bijection），下面这张 8&times;8 起始 Bank 映射表直接证明了<strong>任意一行与任意一列都恰好遍历 <code>{0, 4, 8, 12, 16, 20, 24, 28}</code> 全部 8 组 Bank，行冲突 = 0 且列冲突 = 0</strong>：</p>',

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
    '<p>从 Ampere（SM80）到 Hopper（SM90）再到 Blackwell（SM100），GPU 算子编程范式经历了一次彻底的“异步硬件化”重构：</p>',
    '<ul>',
    '  <li><strong>Hopper SM90 · TMA + WGMMA + Warp Specialization</strong>：早期 <code>cp.async</code> 仍需要所有线程逐个计算二维张量地址与越界掩码，白白消耗寄存器和地址生成单元。Hopper 新增硬件 <strong>TMA（Tensor Memory Accelerator）</strong>，仅需单个 Warp 的一条线程发射描述符，硬件便异步把整块多维张量（含 Swizzle 与边界填零）从 HBM 搬入 SMEM 并自动触发 <code>mbarrier</code> 到达信号；同时推出跨 4 个 Warp（128 线程）协同执行的异步 <strong>WGMMA（Warpgroup Matrix Multiply-Accumulate）</strong>。这直接催生了 <strong>Warp Specialization（生产者/消费者角色分工）</strong>——少数 Producer Warp 专职喂数据，大多数 Consumer Warp 专职执行 MMA 与 Softmax，不再让所有线程在同步栅栏前互相干等。</li>',
    '  <li><strong>Blackwell SM100 · <code>tcgen05.mma</code> + 每 SM <code>256 KB</code> TMEM + 2-CTA Cluster</strong>：Hopper 的一大暗伤在于大型 WGMMA 累加器必须死死霸占 SM 内宝贵的 <code>256 KB</code> 通用寄存器文件，导致 Softmax 寄存器极度拮据。Blackwell SM100 破天荒地在每个 SM 内开辟了独立的 <strong><code>256 KB</code> 片上 Tensor Memory（TMEM）</strong>（结构为 128 lanes &times; 512 columns &times; 32-bit），由新一代单线程异步发射指令 <strong><code>tcgen05.mma</code></strong> 直接读写累加器，彻底解放通用寄存器！更进一步，Blackwell 支持 <strong>2-CTA Cluster 协作 MMA</strong>：同一个 Thread Block Cluster 内的相邻两个 CTA 可以通过 Distributed Shared Memory 共享同一份位于 SMEM 中的 <code>K/V</code> 或权重分块，使 SMEM 读取带宽消耗与反向传播时的全局 <code>dQ</code> 原子加次数直接<strong>腰斩</strong>。</li>',
    '</ul>',
    '<p><strong>持久化内核（Persistent Kernel）、多级环形软件流水与 L2 缓存块重排：</strong>在 Hopper 与 Blackwell 上，最顶级的矩阵乘与注意力核（包括 FA-3、FA-4、DeepGEMM 与 CUTLASS 4.x）几乎全部放弃了“为每个输出块启动一个短命 CTA”的传统模式，转而采用 <strong>Persistent Kernel</strong>：全卡仅一次性启动与 SM 数量严格相等的常驻 CTA（例如 H100 启动 132 个、B200 启动 148 个、Rubin 启动 224 个），每个常驻 CTA 在内部循环动态领取下一个输出分块 <code>(tile_m, tile_n)</code>。这一设计同时消除了三大损耗：第一，彻底根除了最后一批不足 <code>N_SM</code> 个分块引发的<strong>波次量化尾效应（Wave Quantization）</strong>；第二，使前一个输出分块的 Epilogue（写回 HBM）与下一个输出分块的 TMA Prologue（预取第一批输入块）在同一个 CTA 内部无缝重叠，依靠 <code>N</code> 级环形共享内存缓冲区（典型 <code>N = 3–4</code> 级）配对两组硬件 <code>mbarrier</code>（<code>full_barrier</code> 通知消费端数据已到，<code>empty_barrier</code> 通知生产端槽位已释放）驱动永不停歇的流水线；第三，持久化调度器可按 <strong>L2 Swizzle（如宽带条带或希尔伯特曲线）</strong> 顺序分配分块坐标，让同时活跃的多个 SM 尽量复用 L2 Cache 中的同一批权重列或 <code>K, V</code> 块，将 L2 命中率推高至 <code>70–85%</code> 以上，间接削减大量 HBM 读取流量。</p>',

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
    '<p>从 2022 年 FlashAttention-1 到 2026 年 FlashAttention-4（MLSys 2026），短短四年间的四次代际跃迁是“用硬件约束反推算法结构”的教科书范本。下面我们沿着精确的数学复杂度与硅片微架构演进逐代拆解。</p>',

    '<h3 id="a2-online-softmax">1. Online Softmax、Dao Theorem 2 的 IO 复杂度证明与 FA-1 &rarr; FA-2</h3>',
    '<p>标准注意力之所以触发开篇碰撞一（<code>N = 32,768, n_h = 64, d = 128</code> BF16 单层 <code>S + P</code> 爆掉 <code>274.88 GB</code> / <code>256.00 GiB</code>），根源在于传统 Softmax 需要先扫完整行求全局最大值 <code>m</code>、再扫第二遍求分母 <code>l</code>、最后扫第三遍乘以 <code>V</code>，迫使中间 <code>N &times; N</code> 矩阵反复往返 HBM。<strong>FlashAttention-1/2</strong> 将数值稳定的 <strong>Online Softmax</strong> 递推嵌入片上 SRAM 分块（Tiling）循环：把 <code>Q</code> 切为 <code>B_r &times; d</code> 块、<code>K, V</code> 切为 <code>B_c &times; d</code> 块，每次在片上算完一块局部注意力分数 <code>S_ij</code> 就立即更新滚动行最大值 <code>m_i</code>、修正因子 <code>&alpha;</code>、滚动分母 <code>l_i</code> 与未归一化输出累加器 <code>O_i</code>；整条序列扫完后仅一次性除以最终 <code>l_i</code>，向 HBM 写回输出 <code>O</code>（<code>536.87 MB</code>）以及供反向重算使用的标量 <code>logsumexp</code>（FP32 仅 <strong><code>8.39 MB</code> / <code>8.00 MiB</code></strong>）。</p>',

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
    '  <p class="formula-intuition"><strong>精确字节验证（<code>N = 32,768, d = 128, M = 116,736</code> BF16）：</strong>单头标准 BF16 注意力总 HBM 读写达 <code>8.623 GB/head</code>（PyTorch Eager FP32 物化 <code>S, P</code> 更达 <strong><code>17.213 GB/head</code></strong>）；FA-1 压降至 <strong><code>3.641 GB/head</code></strong>（较 BF16 省 <code>2.37&times;</code>、较 Eager FP32 省 <code>4.73&times;</code>）；FA-2 翻转循环加因果掩码剪枝后进一步降至 <strong><code>2.164 GB/head</code></strong>（较 Eager FP32 狂省 <strong><code>7.95&times;</code></strong>），且峰值工作集显存从 <code>O(N&sup2;)</code> 永久降维至 <code>O(Nd)</code>！</p>',
    '</div>',
    '<p>把四代 FlashAttention 与传统标准实现放在同一把标尺（<code>N = 32,768, n_h = 64, d = 128</code>）下定量横向对比，能一目了然地看到每一次演进到底砍掉了哪一块硬件开销：</p>',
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
    '      <tr><td><strong>FlashAttention-2 (2023)</strong></td><td class="num"><code>2.15 GB</code> + <code>8.39 MB</code> LSE</td><td class="num"><strong><code>2.164 GB</code></strong> (因果省 <code>7.95&times;</code>)</td><td>翻转外层扫 <code>Q</code> 消 <code>O</code> 读写 + 序列维并行 + 因果剪枝</td><td>A100 跃升至 <code>~70%</code> MFU，消除非矩阵乘冗余</td></tr>',
    '      <tr><td><strong>FlashAttention-3 (SM90)</strong></td><td class="num"><code>2.15 GB</code> + <code>8.39 MB</code> LSE</td><td class="num">同量级，但 <code>100%</code> 异步重叠</td><td>TMA + WGMMA Warp 分工 + Ping-Pong + Hadamard FP8</td><td>H100 <strong><code>~740 T</code></strong> BF16 (<code>74.8%</code>) / <strong><code>~1.2 P</code></strong> FP8 (<code>60.6%</code>)</td></tr>',
    '      <tr><td><strong>FlashAttention-4 (SM100)</strong></td><td class="num"><code>2.15 GB</code> + <code>8.39 MB</code> LSE</td><td class="num">2-CTA 集群 SMEM 流量再砍半</td><td>FMA <code>exp2</code> + 条件重缩放 + <code>256 KB</code> TMEM + CuTe-DSL</td><td>B200 <strong><code>1,613 T</code></strong> BF16 (<code>71.7%</code> / 论文 <code>71%</code>，快 Triton <code>2.7&times;</code>)</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',

    '<h3 id="a2-fa3-fa4">2. FlashAttention-3（Hopper 异步化）与 FlashAttention-4（MLSys 2026 Blackwell 协同设计）</h3>',
    '<p><strong>FlashAttention-3（NeurIPS 2024，<code>arXiv:2407.08608</code>）</strong>直指 Hopper SM90 上同步执行导致的 Tensor Core 空洞：第一，引入 Producer/Consumer <strong>Warp Specialization</strong>，用硬件 TMA 预取 <code>K, V</code>、异步 WGMMA 计算矩阵乘，令数据搬移与矩阵乘完全重叠；第二，构造双 Warpgroup <strong>Ping-Pong 调度</strong>——当 Warpgroup 0 在 CUDA Core/SFU 上做 Softmax 归约时，Warpgroup 1 独占 Tensor Core 跑 GEMM，下一拍二者互换，彻底消灭流水气泡；第三，针对 FP8 注意力中 <code>Q, K</code> 离群通道导致的精度崩塌，引入块级量化配合 <strong>Hadamard 非相干变换（Incoherent Processing）</strong>将离群能量均匀打散，把 FP8 注意力数值误差压低 <strong><code>2.6&times;</code></strong>。最终 FA-3 在 H100 上跑出约 <strong><code>740 TFLOPS</code>（BF16，达 <code>989.5 T</code> 稠密峰值的 <code>74.8%</code>）</strong>与 <strong><code>~1.2 PFLOPS</code>（FP8，达 <code>1,979 T</code> 稠密峰值的 <code>60.6%</code>）</strong>。</p>',
    '<p>然而，正如开篇碰撞二所揭示，到了 <strong>Blackwell SM100（B200）</strong>，硬件爆发了剧烈的<strong>非对称缩放（Asymmetric Hardware Scaling）</strong>：BF16 稠密 Tensor Core 算力相对 H100 飙升 <strong><code>2.27&times;</code></strong>（<code>989.5 &rarr; 2,250 TFLOPS</code>），但执行指数指令的特殊函数单元（SFU <code>MUFU.EX2</code>）吞吐与 SMEM 带宽却停留在 <code>~1&times;</code>。<strong>FlashAttention-4（MLSys 2026，<code>arXiv:2603.05451</code>）</strong>围绕这一硬件失衡完成了四项协同突破，在 B200 上将 BF16 实测性能推上 <strong><code>1,613 TFLOPS</code></strong>（达到 <code>2,250 TFLOPS</code> 稠密峰值的 <strong><code>71.7%</code></strong>，论文取整口径 <code>71%</code>；领先 cuDNN <strong><code>1.3&times;</code></strong>、领先 Triton <strong><code>2.7&times;</code></strong>）：</p>',
    '<ol>',
    '  <li><strong>FMA 软件仿真 <code>exp2</code> 与硬件 <code>MUFU.EX2</code> 双路并行</strong>：B200 片上存在大量在注意力核里闲置的通用 FP32 FMA 管线。FA-4 采用 <strong>Cody-Waite 范围缩减 + Sollya 三次极小极大（Minimax）Horner 多项式</strong>，仅凭 3 条 FP32 FMA 指令软件仿真 <code>2^x</code>，与硬件 SFU <code>MUFU.EX2</code> 按行分摊指数负载，使 Softmax 指数总吞吐成倍扩张。</li>',
    '  <li><strong>条件式在线 Softmax 重缩放（Conditional Rescaling）</strong>：引入专职 Correction Warp，仅当新块行最大值较上次缩放基准的跳变超过安全阈值 <code>&tau;</code>（<code>m_new - m_scaled &gt; &tau;</code>）时，才触发对 <code>O_acc</code> 的向量重缩放 <code>diag(&alpha;) &middot; O_old</code>；实际序列进入中后段后最大值趋于平稳，这一技巧直接砍掉约 <strong><code>10&times;</code></strong> 的冗余向量重缩放指令！</li>',
    '  <li><strong>反向精确 <code>D_i</code> 恒等式 + <code>256 KB</code> TMEM 缓存 + <code>tcgen05.mma</code> 2-CTA 集群模式</strong>：反向传播包含 <strong>5 次大矩阵乘</strong>（<code>S = QKᵀ</code> 重算、<code>dV = PᵀdO</code>、<code>dP = dOVᵀ</code>、<code>dQ = dSK</code>、<code>dK = dSᵀQ</code>，足足是前向的 <strong><code>2.5&times;</code></strong>），寄存器与 SMEM 压力极度残酷。FA-4 将全部中间累加器装进每 SM <code>256 KB</code> TMEM，并启用 SM100 的 <strong>2-CTA 协作矩阵乘</strong>让两个相邻 CTA 共享同一份 SMEM 中的 <code>K, V</code> 并在集群内先归约部分 <code>dQ</code>，使 SMEM 读取带宽与全局 HBM <code>dQ</code> 原子加冲突双双<strong>减半</strong>。</li>',
    '  <li><strong>100% Python 内嵌 CuTe-DSL</strong>：摆脱了传统 C++ CUTLASS 模板元编程编译一次动辄数分钟的痛苦，编译耗时猛降 <strong><code>20–30&times;</code></strong>，同时保留对 SM100 <code>tcgen05.mma</code>、TMEM 分配与 2-CTA 同步原语的底层直控。</li>',
    '</ol>',
    '<p><strong>深挖两项算法—数值协同巧思：Hadamard 正交非相干变换与条件重缩放的统计基础。</strong>在 FA-3 的 FP8 路径中，直接对 <code>Q</code> 与 <code>K</code> 做按块量化之所以精度掉点，是因为大模型注意力激活普遍存在少数幅值高出均值数十倍的离群通道（Outlier Channels），迫使整块的缩放因子放大，导致其余 95% 正常数值全部被量化成零。FA-3 在片上用快速 Walsh-Hadamard 正交矩阵 <code>H</code>（满足 <code>H &middot; Hᵀ = I</code>，仅需蝶形加减法、计算复杂度 <code>O(d log d)</code>）同时右乘 <code>Q</code> 与 <code>K</code>：由于 <code>(QH)(KH)ᵀ = Q(HHᵀ)Kᵀ = QKᵀ</code>，点积分数在数学上<strong>零误差严格不变</strong>，而离群能量被均匀打散到全部 <code>d</code> 个维度，令 FP8 量化误差瞬间压降 <strong><code>2.6&times;</code></strong>。而在 FA-4 中，条件重缩放（<code>m_new - m_scaled &gt; &tau;</code>）之所以能稳定省掉约 <code>10&times;</code> 的重缩放乘法，源于长序列注意力分数的极值分布特性：随着扫描推进，早期注意力汇聚点（Attention Sink，如首 Token）与局部近邻块往往迅速确立了接近全局峰值的行最大值，后续绝大多数远距离 KV 块即使带来细微波动也落在阈值 <code>&tau;</code> 之内；此时继续沿用旧基准 <code>m_scaled</code> 累加 <code>exp2(S_ij - m_scaled)</code> 绝不溢出 FP32 动态范围，却让 <code>O_acc</code> 免去了每轮都被迫执行整块向量乘法的命运，把宝贵的 SM 向量发射槽位彻底还给 Softmax 与 GEMM。</p>',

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
    '    <div><dt>0.010% vs 0.391%</dt><dd>多项式在 <code>[0, 1)</code> 上最大绝对误差仅 <code>2.0&times;10⁻⁴</code>、相对误差 <code>0.010%</code>，比 BF16 半 ULP（<code>2⁻⁸ = 0.391%</code>）还小 <strong><code>39&times;</code></strong>，完全不会引入精度损失</dd></div>',
    '    <div><dt>D_i 恒等式</dt><dd>在反向循环开始前仅用 <code>O</code> 和 <code>dO</code> 预计算一次标量行向量 <code>D_i</code>，即可在单遍流式重算中直接由 <code>P_ij</code> 与 <code>dP_ij</code> 推出 <code>dS_ij</code>，彻底消除第二遍 HBM 扫描</dd></div>',
    '    <div><dt>硅片反馈闭环</dt><dd>正是 FA-4 暴露出的 Blackwell SFU 墙，直接推动 <a class="cross-link" href="#a1/a1-asymmetric-scaling">A1 Vera Rubin</a> 在硬件层将 BF16 <code>exp2</code> 猛扩 <code>4&times;</code>！</dd></div>',
    '  </dl>',
    '  <p class="formula-intuition"><strong>算法与硬件的双向塑形：</strong>FA-4 的精妙之处在于绝不硬碰硬件短板，而是精确测算片上剩余执行单元的吞吐红利（闲置 FMA 管线 + 独立 TMEM + 2-CTA 共享），同时把精确的数值误差界压死在 BF16 截断噪声之下。这也是为何顶刊级内核工程师必须同时精通数值分析与硬件指令管线。</p>',
    '</div>',

    '<details class="optional-deep deep-derivation">',
    '  <summary>完整代数证明：为什么 D_i = rowsum(dO_i ⊙ O_i) 严格等于 rowsum(P_i ⊙ dP_i)？</summary>',
    '  <div class="optional-deep-body">',
    '    <p>对任意第 <code>i</code> 行，标准 Softmax 输出向量满足 <code>O_i = &sum;_j P_ij &middot; V_j</code>（其中 <code>P_ij = exp(S_ij - LSE_i)</code>），反向传播中损失对概率的梯度为 <code>dP_ij = dO_i &middot; V_jᵀ</code>（向量内积）。依据 Softmax 雅可比矩阵的求导法则，对数空间分数梯度满足 <code>dS_ij = P_ij &middot; (dP_ij - &sum;_k P_ik &middot; dP_ik)</code>。</p>',
    '    <p>把 <code>dP_ik = &lt;dO_i, V_k&gt;</code> 代入括号内的求和项，并利用内积线性性把 <code>dO_i</code> 提到求和号外部：<code>&sum;_k P_ik &middot; &lt;dO_i, V_k&gt; = &lt;dO_i, &sum;_k P_ik &middot; V_k&gt; = &lt;dO_i, O_i&gt; = rowsum(dO_i ⊙ O_i) = D_i</code>！数值验算下，双精度误差仅为机器精度 <code>1.11&times;10⁻¹⁶</code>。因为前向已经把 <code>O</code> 留在 HBM、上层已经传来 <code>dO</code>，反向传播只需在进入主循环前跑一个极轻量的逐行点积算好 <code>D_i</code>（每头每序列仅 <code>N</code> 个 FP32 标量），就能在片上逐块流式算出全部 <code>dS_ij, dQ, dK, dV</code>，彻底避免了先存完整 <code>dP</code> 矩阵的灾难。</p>',
    '  </div>',
    '</details>',

    '<ol class="step-timeline">',
    '  <li class="step-item">',
    '    <div class="step-head"><span class="step-num">2022 · FA-1</span><span class="step-title">SRAM 分块 + Online Softmax 击穿显存墙</span><span class="step-badge">显存 O(N²) → O(Nd) · IO Θ(N²d²/M)</span></div>',
    '    <div class="step-body">首次将标准注意力的 <code>N&times;N</code> 中间矩阵彻底留在片上 SRAM，单层 32K 序列告别 <code>274.88 GB</code> HBM 爆炸，HBM IO 较 Eager FP32 削减 <code>4.73&times;</code>。</div>',
    '  </li>',
    '  <li class="step-item">',
    '    <div class="step-head"><span class="step-num">2023 · FA-2</span><span class="step-title">翻转循环 + 序列维并行 + 因果剪枝</span><span class="step-badge">IO 再砍半至 2.164 GB/head · 7.95×</span></div>',
    '    <div class="step-body">将外循环改为遍历 <code>Q_i</code> 消除内循环 <code>O_i</code> 读写，并推迟除法到收尾阶段、增加序列维 CTA 并行度，在 A100 上把 MFU 翻倍推升至 <code>~70%</code>。</div>',
    '  </li>',
    '  <li class="step-item">',
    '    <div class="step-head"><span class="step-num">2024 · FA-3</span><span class="step-title">Hopper SM90 异步化、Ping-Pong 与 Hadamard FP8</span><span class="step-badge">H100 ~740 T BF16 (74.8%) / 1.2 P FP8</span></div>',
    '    <div class="step-body">引入 TMA + WGMMA Producer/Consumer 分工和双 Warpgroup 乒乓调度隐藏延迟，Hadamard 非相干处理将 FP8 数值误差压低 <code>2.6&times;</code>。</div>',
    '  </li>',
    '  <li class="step-item">',
    '    <div class="step-head"><span class="step-num">2026 · FA-4</span><span class="step-title">Blackwell SM100 FMA exp2 + 条件重缩放 + TMEM 2-CTA</span><span class="step-badge">B200 1,613 T (71.7%) · 倒逼 Rubin 4× exp2</span></div>',
    '    <div class="step-body">用 Cody-Waite + Sollya 多项式双路缓解 SFU 瓶颈、条件重缩放降量 <code>~10&times;</code>、<code>256 KB</code> TMEM + 2-CTA 减半反向 SMEM/原子加，并以 Python CuTe-DSL 提速编译 <code>20–30&times;</code>；直接促成 Vera Rubin 硬件回调 <code>4&times;</code> BF16 <code>exp2</code>。</div>',
    '  </li>',
    '</ol>',

    '<h3 id="a2-split-kv">3. 破解碰撞三：Split-KV（FlashDecoding）如何拉满低批解码 SM 占用率</h3>',
    '<p>FlashAttention-2/3/4 在长序列 Prefill 阶段可以沿 <code>Q</code> 的序列维 <code>N</code> 切出成百上千个 CTA 轻松填满全部 SM。但进入自回归 <strong>Decode 阶段</strong>后，每条请求每次只输入 <strong><code>N_q = 1</code></strong> 个新 Token！以 Llama-3 70B（<code>n_h = 64, n_kv = 8</code>）在单请求 <code>B = 1</code> 下解码为例：如果一个 CTA 负责一个 GQA KV 组，全卡仅仅启动 <strong><code>B &times; n_kv = 8</code> 个 CTA</strong>！在 132 SM 的 H100 上，足足有 <code>124</code> 个 SM 全程闲置（SM 占用率仅 <strong><code>6.1%</code></strong>），在 148 SM 的 B200 上仅 <strong><code>5.4%</code></strong>，在 224 SM 的 Vera Rubin 上更是跌到 <strong><code>3.6%</code></strong>！哪怕把 GQA 拆开按 <code>n_h = 64</code> 启动 64 个 CTA，在 H100 / B200 / Rubin 上仍分别只占 <code>48.5% / 43.2% / 28.6%</code>，而且还会把同一份 KV Cache 重复从 HBM 读 8 遍！</p>',
    '<p><strong>Split-KV（又称 FlashDecoding）</strong> 用“两阶段归约”彻底根治这一低并发饿死现象：第一阶段沿长上下文的 <strong>KV 序列长度维 <code>S_kv</code> 切分成 <code>K_split</code> 份</strong>（例如 <code>16</code> 或 <code>32</code> 份），将总 CTA 数瞬间放大至 <code>B &times; n_kv &times; K_split</code>——以 <code>16&times;</code> 切分为例，总 CTA 跃升至 <code>128</code> 个（H100 占用率 <code>6.1% &rarr; 97.0%</code>，B200 <code>5.4% &rarr; 86.5%</code>，Rubin <code>3.6% &rarr; 57.1%</code>）；当提升至 <code>32&times;</code> 切分（<code>256</code> 个 CTA）时，三代芯片全部拉满 <strong><code>100%</code> SM 占用率</strong>，全力并发拉满 HBM 读带宽！每个分片 CTA 各自产出局部输出 <code>O^(k)</code> 和局部 <code>LSE^(k)</code>，第二阶段再由极轻量的 Combine Kernel 利用在线 Softmax 合并法则 <code>LSE_global = log(&sum;_k exp(LSE^(k)))</code> 与 <code>O_final = &sum;_k exp(LSE^(k) - LSE_global) &middot; O^(k)</code> 在数微秒内精确拼合最终结果。</p>',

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
    '  <p class="formula-intuition"><strong>调优红线：</strong>Split-KV 并非 <code>K_split</code> 越大越好——当 <code>S_kv</code> 很短（如 <code>&lt; 512</code>）却强行切 32 份时，第二阶段 Combine Kernel 的启动开销和全局读写会反超第一阶段收益；生产推理引擎（vLLM V1 / SGLang / FlashMLA）均按 <code>(B, n_kv, S_kv, N_SM)</code> 实时计算最优 <code>K_split</code>。</p>',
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
    '      <tr><td><strong>无切分 (<code>K_split = 1</code>)</strong></td><td class="num"><code>8</code></td><td class="num"><strong>6.1%</strong></td><td class="num"><strong>5.4%</strong></td><td class="num"><strong>3.6%</strong></td><td>逾 94% SM 彻底躺平，HBM 控制器严重欠饱和</td></tr>',
    '      <tr><td>拆开 <code>n_h = 64</code>（反模式）</td><td class="num"><code>64</code></td><td class="num">48.5%</td><td class="num">43.2%</td><td class="num">28.6%</td><td>同份 KV 重复读 <code>8&times;</code>，且芯片仍有一半以上闲置</td></tr>',
    '      <tr><td><strong>Split-KV (<code>K_split = 16</code>)</strong></td><td class="num"><code>128</code></td><td class="num"><strong>97.0%</strong></td><td class="num"><strong>86.5%</strong></td><td class="num">57.1%</td><td>H100/B200 接近满载，Combine 归约极轻（16 路）</td></tr>',
    '      <tr><td><strong>Split-KV (<code>K_split = 32</code>)</strong></td><td class="num"><code>256</code></td><td class="num"><strong>100%</strong></td><td class="num"><strong>100%</strong></td><td class="num"><strong>100%</strong></td><td>三代芯片全员满占；在 <code>S_kv &ge; 4K</code> 时收益远超归约成本</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',
    '<p>更深一层看，Split-KV 解决的是“SM 并发度不够”的问题，而决定解码注意力核能否从纯带宽区跨向算力区的，则是<strong>每个 KV 字节被多少个查询头共享（GQA 分组比 <code>g = n_h / n_kv</code>）</strong>：Llama-3 70B 的 <code>g = 8</code>，每读 1 个 BF16 KV 向量仅服务 8 个查询头，单次矩阵乘维度 <code>M = 8</code> 甚至填不满 Hopper/Blackwell 单条 WGMMA 指令的最小 <code>M = 64</code> 硬件粒度（导致 Tensor Core 大量零填充浪费！）；而 DeepSeek-V3 的 MLA 吸收形态等效 <strong><code>g = 128</code></strong>（全部 128 个查询头共享同一份 <code>512 + 64</code> 维压缩潜变量），直接把解码注意力从尴尬的向量—矩阵乘（GEMV）拔升成了饱含 <code>M = 128</code> 的标准矩阵—矩阵乘（GEMM），这也正是接下来 FlashMLA 能在 H800 上同时吃满 <code>3,000 GB/s</code> 带宽与 <code>660 TFLOPS</code> 算力的底层微架构根因。</p>',

    '<h3 id="a2-flashmla-deepgemm">4. 前沿专用内核深潜：FlashMLA 与 DeepGEMM</h3>',
    '<p>2025–2026 年模型架构走向 MLA 潜变量压缩注意力与细粒度块缩放 FP8 MoE（架构数学详见 <a class="cross-link" href="#b1">B1</a> 与 <a class="cross-link" href="#b3">B3</a>），通用标准库往往无法贴合非对称维度与在线缩放布局。DeepSeek 开源的两套轻量级内核库树立了新一代“小而极快”硬件协同内核典范：</p>',
    '<ul>',
    '  <li><strong>FlashMLA（<code>deepseek-ai/FlashMLA</code>）</strong>：面向 Hopper SM90 与 Blackwell SM100 的 MLA 专用内核。在 MLA 矩阵吸收（Weight Absorption）解码形态下，查询头维度膨胀至 <code>512 + 64 = 576</code> 而输出维度保持 <code>512</code>（非方阵、超高算术强度 <code>n_h = 128</code> 复用同一份压缩 KV 潜变量！）。FlashMLA 的 <strong>BF16 Seesaw 流水内核</strong>在 H800 上将内存受限区打到 <strong><code>3,000 GB/s</code></strong>（逼近 HBM3 物理极限），算力受限区从初版 <code>580 TFLOPS</code> 进化至 <strong><code>660 TFLOPS</code></strong>；而面向 DeepSeek-V3.2 的 <strong>FP8 <code>656 B/层</code> 稀疏解码内核</strong>（每层紧致打包 <code>512 &times; 1 B</code> FP8 潜变量 + <code>64 &times; 2 B</code> BF16 解耦 RoPE + <code>4 &times; 4 B</code> FP32 缩放因子 = <code>656 B/层</code>，全模型 61 层仅 <code>40,016 B/tok</code>）在片上直接执行反缩放与 Top-k 稀疏注意力，在 H800 上跑出惊人的 <strong><code>410 TFLOPS</code> Decode / <code>640 TFLOPS</code> Prefill</strong>。</li>',
    '  <li><strong>DeepGEMM（<code>deepseek-ai/DeepGEMM</code>）</strong>：核心实现仅约 <strong><code>300</code> 行</strong>代码，彻底抛弃庞大静态 C++ 模板实例化，改为运行时轻量化 <strong>JIT 编译</strong>生成特定 <code>(M, N, K)</code> 形状的 FP8 稠密矩阵乘与 MoE 分组矩阵乘（Grouped GEMM）。其最关键的微架构修补在于<strong>直击 Hopper FP8 WGMMA 累加精度暗坑</strong>：Hopper 硬件 FP8 WGMMA 内部累加器尾数位宽不足完整 FP32（实际仅约 14-bit 级截断精度），在长 K 维连续累加时会出现显著数值漂移；DeepGEMM 在内循环中强制执行<strong>每 <code>128</code> 个 K 步将累加器提升回通用 CUDA Core 的全精度 FP32 寄存器</strong>并与 <strong><code>1&times;128</code> 激活分片 / <code>128&times;128</code> 权重分块缩放因子</strong>在线融合相乘，既零成本藏进了双 Warpgroup 流水，又将 FP8 训练与推理的精度牢牢锁在安全区。</li>',
    '</ul>',
    '<p><strong>FlashMLA 矩阵吸收（Weight Absorption）的内核维度魔术：</strong>为什么标准 FlashAttention 内核直接跑 DeepSeek-V3 MLA 解码会严重失速？在标准形式下，MLA 需先用上投影矩阵 <code>W_UK</code> 将 <code>512</code> 维潜变量 <code>c_KV</code> 解压回 <code>128 &times; 128 = 16,384</code> 维完整 Key 矩阵再与 <code>Q</code> 点积——这会瞬间把 HBM/SMEM 流量放大 <code>32&times;</code>！FlashMLA 依托矩阵乘法结合律，在解码前直接把 <code>W_UK</code> 提前右乘吸收到查询向量 <code>q_nope</code> 中（<code>q_absorbed = q_nope &middot; W_UK</code>），使单查询头的有效维度变为 <code>512</code> 维（叠加上 <code>64</code> 维解耦 RoPE 共 <strong><code>d_qk = 576</code></strong>），从而让全部 <code>128</code> 个查询头直接与片上驻留的压缩潜变量 <code>c_KV</code>（仅 <code>512 + 64 = 576</code> 维）相乘；输出阶段同样先用概率 <code>P</code> 直接加权潜变量 <code>c_KV</code> 得到 <code>512</code> 维潜输出，最后在注意力核外部一次性乘以 <code>W_UV</code> 还原！这种 <code>QK = 576</code>、<code>V = 512</code> 的非对称超宽头维度恰好超出了常规 <code>d &isin; {64, 128, 256}</code> 注意力模板的支持范围，迫使 FlashMLA 专门设计 <strong>Seesaw 双阶段 Ping-Pong 切分</strong>（把 512 维拆成两个 256 维子块交替喂给 WGMMA 与 Softmax）才在 H800 上同时榨出 <code>3,000 GB/s</code> 带宽与 <code>660 TFLOPS</code> 峰值。</p>',
    '<p><strong>面向 MoE 的分组矩阵乘（Grouped GEMM）与 Blackwell MXFP8/NVFP4 生产内核演进：</strong>在 DeepSeek-V3（256 路由专家、每 Token 激活 8 专家）等现代 MoE 架构中，同一批次内路由到各个专家的 Token 数量 <code>(M_0, M_1, ..., M_E)</code> 极不均匀且每步动态变化。如果在 PyTorch 里写一个循环依次对 256 个专家调用标准 <code>torch.mm</code>，主机将连续发射 256 次小核——绝大部分时间都花在发射延迟和尾波空转上。DeepGEMM 的 <strong>Contiguous / Masked Grouped GEMM</strong> 将全部路由后的 Token 按专家编号紧致拼接在连续缓冲区中（并把每个专家的边界对齐到 <code>128</code> 行以匹配 TMA 与 <code>1&times;128</code> 块缩放边界），再通过单个持久化内核动态查表获取当前分块归属的专家权重指针与缩放因子，把 256 次独立调用压成 1 次满 SM 占用的单核发射！到了 Blackwell SM100 时代（参见 Cursor Engineering 的 MXFP8 MoE 内核实践），<code>tcgen05.mma</code> 已经把 <code>1&times;32</code> 粒度的 MXFP8/MXFP4 与 <code>1&times;16</code> 粒度的 NVFP4 块缩放乘法直接原生做进了硬件 Tensor Core 阵列中，省去了 Hopper 上必须在 CUDA Core 中每 128 步手动提精度与乘缩放因子的额外流水级，使超大规模 MoE 内核在低精度下依然能把 Tensor Core 吃满。</p>',

    '<h2 id="a2-compiler-stack">三、2025–2026 GPU 算子 DSL 编译栈、内核智能体与运行时消泡器</h2>',
    '<p>手写 PTX/SASS 虽然能触达芯片绝对极限，但研发周期动辄数月且换代芯片即全部报废。截至 2026 年底，GPU 算子编程生态已经分化出从整图自动编译、跨厂商 Tile DSL 到硬件显式布局代数与<strong>自动化内核设计智能体（Kernel Design Agents）</strong>的完整抽象光谱，工程师的核心竞争力在于“把每一类算子精准匹配到投入产出比最高的那一层”。</p>',

    '<h3 id="a2-dsl-spectrum">1. 算子 DSL 与编译器全谱系深度对照</h3>',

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
    '      <tr><td><strong><code>torch.compile</code> / TorchInductor</strong><br><small>PyTorch 2.16 (2026.12)</small></td><td>整图 FX 捕获 + 自动融合；PyTorch 2.16 新增 <strong><code>torch.compiler.precompile</code></strong> 冻结 Triton/C++ 核与 <code>CPP_FAKETENSOR=1</code></td><td>逐元素算子 HBM 往返削减 <code>3–5&times;</code>；<code>CPP_FAKETENSOR</code> 将编译耗时再降 <strong><code>30%</code></strong>，<code>precompile.no_compilation()</code> 实现线上零编译启动</td><td>训练常规层与通用推理图优化的首选默认基线；AOTInductor 支持 CUDA Graph 回放</td></tr>',
    '      <tr><td><strong>FlexAttention + FA-4 后端</strong><br><small><code>arXiv:2412.05496</code> · 2026.03 集成</small></td><td>以纯 Python 编写任意 <code>score_mod</code> 与稀疏 <code>BlockMask</code>，自动降低至 FlashAttention 内核</td><td>原生接入 Blackwell <strong>FA-4 后端</strong>，告别“定制掩码=退回慢核”的魔咒</td><td>文档打包掩码（Document Mask）、滑动窗口 SWA、Logit Soft-Cap、前缀 LM 等变体</td></tr>',
    '      <tr><td><strong>PyTorch Helion</strong><br><small>PyTorch <code>v1.6.2–v1.6.5</code> (2026.12)</small></td><td>嵌入 TorchInductor 生态的高层 Tile DSL（<code>hl.tile</code>），支持 <strong><code>torch.compile(backend="helion")</code></strong>（默认 CuTe 后端）与 <code>helion.dist_moe</code></td><td>约 <strong>30 行</strong> Python 即可写出高性能 Attention，覆盖 <strong>CuTe / TileIR 13.5 / Triton / HIP Megakernel (ROCm 10.2) / Metal M5 NAX</strong></td><td>算法与系统团队跨代硬件快速构建高可维护性定制 Tile 核</td></tr>',
    '      <tr><td><strong>NVIDIA <code>cuTile</code> Python / Tile IR</strong><br><small>CUDA 13.4/13.5 官方模型 · <code>arXiv:2604.23466</code></small></td><td>NVIDIA CUDA 13 推出的原生 Tile 级编程模型与 MLIR <strong>Tile IR</strong>，CUDA 13.5 新增 <code>sm_107</code>（Rubin）预览，屏蔽线程索引保留块原语</td><td>覆盖 Ampere/Blackwell/Rubin，并已接入 FlagTree 等跨芯片编译框架</td><td>希望脱离 SIMT 手工索引、面向 NVIDIA 新代际持久维护的 Tile 算子</td></tr>',
    '      <tr><td><strong>Triton <code>v3.9.0</code> &amp; Gluon</strong><br><small>v3.9.0 (2026.10.27)</small></td><td>Block 级 Python DSL + 底层 <strong>Gluon</strong> 方言；v3.9 新增 <strong>Rubin <code>SM107</code></strong> 与 <strong>AMD <code>gfx1250</code>（CDNA 5）TDM/WMMA</strong>、<code>tl.atomic_load/store/poll</code>、独立 barrier pass 及 <strong>FpSan / GSan / ConSan</strong> 诊断器</td><td>带宽受限融合核达 <code>85–95%</code> 峰值；NVIDIA batched MMAv2 点积提速 <strong><code>40&times;</code></strong>；复杂 SM100 注意力仍落后 FA-4 约 <code>2.7&times;</code></td><td>快速原型验证、自定义量化反量化核、跨 NVIDIA/AMD 常规融合核</td></tr>',
    '      <tr><td><strong>AMD <code>FlyDSL</code> + <code>AITER</code></strong><br><small>FlyDSL <code>0.6.0</code> · AITER <strong><code>v0.1.34</code></strong> (2026.12.27–30)</small></td><td>基于 MLIR <code>!fly.layout</code> 显式布局代数的 Python DSL 与 ROCm AI 张量核库；v0.1.34 新增 <strong>ROCm 10.2/10.3</strong> wheel 与 <strong><code>gfx1250</code>（CDNA 5 / MI455X）MLA 解码 / MegaMoE</strong></td><td>集成 <strong>Lamport 两阶段 <code>AR+RMSNorm</code></strong>、<strong><code>PostAttentionMonokernel</code></strong> 及 <code>gfx942</code> 确定性批不变 Prefill，驱动 SGLang <code>sgl-amd-mono</code> 与 vLLM MXFP4/MXFP8 MoE</td><td>AMD Instinct（<code>gfx942 / gfx950 / gfx1250</code>）生产级低延迟与 MoE 主力算子栈</td></tr>',
    '      <tr><td><strong>TileLang</strong><br><small>ICLR 2026 · <code>v0.1.13</code> (2026.11.25)</small></td><td>可组合 Tile 中心化 Python DSL；v0.1.13 落地 CUDA/ROCm/Metal 静态分后端方言、Reducer v2 与 CuTe 代数 TMA</td><td>新增 <strong>SM120 NVFP4 块缩放 MMA</strong> 与 <strong>Metal 4（M5）协作张量 GEMM</strong>，冷态 AOT 编译提速 <strong><code>~4&times;</code></strong>，~80 行逼近手写 CUDA</td><td>跨异构加速卡（NVIDIA / AMD / Metal / NPU）的高性能定制核与推理算子库</td></tr>',
    '      <tr><td><strong>CUTLASS 4.9 / CuTe-DSL</strong><br><small>v4.9.0 (2026.12)</small></td><td>基于 <code>Layout = (Shape, Stride)</code> 严谨代数的硬件原语直控；<code>@cute.jit</code> 现默认启用扩展编译器并支持 <code>print_tmem_tensor</code></td><td>FA-4 B200 <code>1,613 TFLOPS</code>；v4.9 新增 <strong>Rubin 低延迟核、2:4 FP4 MMA 稀疏、密集 FP6 (<code>K=64</code>) 与 TMA 有效性报告</strong>，较 C++ 快编 <code>20–30&times;</code></td><td>旗舰库底层主力核（FA-4、NVFP4/MXFP8 GEMM、引擎核心注意力与通信融合核）</td></tr>',
    '      <tr><td><strong>FlashInfer</strong><br><small><strong><code>v0.7.8</code></strong> (2026.12.16)</small></td><td>面向推理引擎的统一注意力 / GEMM / MoE / 通信核库；v0.7.8 将<strong>批不变确定性模式（Batch-Invariant）</strong>全面覆盖至 SM100/103/107 的 FP8/NVFP4 KV、CUDA Graph、稀疏 MLA、NVFP4 <code>4over6</code> 与 MoE</td><td>支持 <strong>Rubin SM107 双裸片权重局部化</strong>（<code>prepare_weights(..., localize=True)</code>）、<code>FireflyNvfp4Config</code>、<strong><code>CAKE</code> 注意力/GEMM 核</strong>与 SM120 GPU 侧 <code>RdmaMoeAlltoAll</code></td><td>vLLM / SGLang / TRT-LLM 生产推理注意力、NVFP4 MoE 与确定性服务底座</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',
    '<p><strong>2026 下半年新维度：编译器—智能体协同设计（Compiler-Agent Co-Design）、实证抽象边界与前沿低精度算子。</strong>当芯片代际（Blackwell &rarr; Rubin / MI455X / Ascend 950 / Trainium）迭代周期缩短至一年、新模型注意力变体层出不穷时，纯手工调优已难以跟上节奏，2026 年底由此涌现出“硬件显式 IR + 自动化内核智能体”的实证前沿与新一代量化算子库：</p>',
    '<ul>',
    '  <li><strong>CAKE（<code>arXiv:2608.12629</code>，2026.08）</strong>：Zihao Ye、Tianqi Chen、Luis Ceze 等提出的<em>编译器—智能体协同设计（Compiler-Agent Co-Design for Frontier Kernel Evolution）</em>框架——摒弃把黑盒编译器扔给 LLM 的脆弱范式，让智能体直接编写带类型与硬件显式调度的 <strong>CAKE IR</strong>（暴露 Warp 角色、数据搬移、同步与流水），在 B200 上超越手工调优 FlashML <strong><code>1.144&times;</code></strong>（而直写 CUDA/PTX 仅 <code>0.928&times;</code>），并在 Kimi Delta Attention 上录得相对官方 FlashKDA 的 <strong><code>2.05&times;</code></strong> 几何平均加速（其生成的 <code>CAKE</code> FMHA/GEMM 核已合入 FlashInfer <code>v0.7.8</code> 与 vLLM <code>v0.36.0</code>）。</li>',
    '  <li><strong>KDA（<code>arXiv:2612.38337</code>，2026.12.23）与 ARTISAN（<code>arXiv:2612.36066</code>，2026.12.22）</strong>：NVIDIA / CMU 团队发布的 <strong>KDA: Kernel Design Agents</strong> 凭借技能化工作流与 Ralph Loop 进化机制，在 Muse Spark 开放内核挑战赛服务赛道斩获第一（8&times;H200 吞吐达 stock SGLang 的 <strong><code>4.42&times;</code></strong>），在 B300 端到端推理将 TPOT 提速 <strong><code>1.13–1.42&times;</code></strong> 且已有 <strong>53 个 PR</strong> 合并进 SGLang / FlashInfer 主干；<strong>ARTISAN</strong> 则专门攻克智能体在陌生硬件（如 AWS Trainium）上缺乏架构先验的短板。</li>',
    '  <li><strong>Kanon（<code>arXiv:2612.41831</code>，2026.12.25）——基础设施级 RSI Ascend C 内核优化器</strong>：结合计算/DMA 交错画像、AI Core 流水线硬件计数器与带硬件防线的蒸馏策略知识库，开源 <strong><code>KanonBench</code></strong>（从 17.5B 生产核发射记录中提炼 48 类算子、694 个真实用例）；在全部 136 项任务上全面超越原生 CANN，在 <strong>Ascend <code>910B2C / 910C / 950PR</code></strong> 上分别实现 <strong><code>2.35&times; / 2.39&times; / 1.56&times;</code></strong> 算子加速，并在 PyTorch 端到端推理斩获 <strong><code>2.22&times;</code> 几何平均提速</strong>（TTFT 最高 <code>22.1&times;</code>、MoE TPOT 最高 <code>4.13&times;</code>）。</li>',
    '  <li><strong>The Price of Control（<code>arXiv:2612.39995</code>，2026.12.25–26）——1,500 条轨迹揭秘“内核智能体该写哪一层抽象”</strong>：跨 5 个前沿 LLM、4 层语言（<strong>Triton vs CuTe vs CUDA vs PTX</strong>）与 3 种 Nsight Compute 画像策略的严格对照实验给出反直觉定论：① 最强模型（<code>Kimi K3</code>、<code>GPT-5.6 Sol</code>）在 <strong>CuTe</strong> 层夺冠，其余模型则在 <strong>Triton</strong> 胜出（Triton 平均 Tensor Core 利用率高达 <strong><code>75.4%</code></strong>，而手写 PTX 仅 <strong><code>3.1%</code></strong>）；② 立即注入 Nsight 硬件画像可把 PTX 成绩拉升 <strong><code>+26.6%</code></strong>，却会反噬 Triton <strong><code>&minus;8.7%</code></strong>（过早陷入微调局部最优）；③ 按算子最优选择抽象层的 Oracle 还可额外榨出 <code>+6.8–26.3%</code> 增益，但模型几乎从不主动选择 CuTe/PTX——证明“先选对编译层，再放智能体优化”远比盲目下探底层有效。</li>',
    '  <li><strong>低精度专用前沿核（2026.10–12）</strong>：蚂蚁与 vLLM 社区推出的 <strong>Humming</strong>（2026-10-21）统一了多卡多格式 W4A16/NVFP4 量化 GEMM/MoE（vLLM <code>v0.36.0</code> 已用 Humming WNA16 全面取代旧版 <code>gptq_gemm</code> / <code>ExllamaLinearKernel</code>，端到端提速 <code>1.1–3.4&times;</code>）；<strong>SFFS</strong>（<code>arXiv:2612.36450</code>，2026-12-22）通过 FP8 Softmax 在 32K Prefill 中跳过高达 <code>92.6%</code> 的分数指数与 <code>40.2%</code> 的 <code>PV</code> 块；<strong>TensorBridge</strong>（<code>arXiv:2612.39491</code>，2026-12-23）将微缩放 FP4 权重高效桥接至 FP8 Tensor Core，释放非原生 FP4 卡型的低比特潜力。</li>',
    '</ul>',

    '<h3 id="a2-flex-helion">2. 编译栈工程选型决策：何时用 FlexAttention / Helion，何时下沉 TileLang / CuTe-DSL？</h3>',
    '<div class="compare-grid">',
    '  <div class="compare-col" data-tone="ok">',
    '    <p class="compare-col-title">高层编译优先 · 80% 业务算子不该手写 CUDA</p>',
    '    <p>对于自定义注意力掩码（如长上下文训练文档隔离、Gemma 滑动窗口、Soft-Cap 截断），<strong>FlexAttention + FA-4 后端</strong> 已能自动把块级稀疏掩码编译为跳过零计算块的 SM100 旗舰内核，研发周期从 3 周压到 30 分钟。对于常规融合算子（RMSNorm + RoPE + 量化），优先顺序为 <code>torch.compile</code>（配合 PyTorch 2.16 <code>precompile</code> 实现线上零编译）&rarr; <strong>PyTorch Helion</strong> &rarr; <strong>Triton / cuTile</strong>：Helion 通过自动搜索分块大小与流水级数，并在底层无缝对接 Triton / Tile IR / CuTe-DSL，大幅降低跨芯片代际迁移的维护债务。</p>',
    '  </div>',
    '  <div class="compare-col" data-tone="info">',
    '    <p class="compare-col-title">底层精确掌控 · 仅在占时 &gt;25% 的热点核下沉</p>',
    '    <p>只有当 <code>nsys</code> 铁证显示某个核心算子（如 MLA 解码、NVFP4/MXFP8 MoE Grouped GEMM、自定义 Top-k 稀疏注意力）独占整步时间逾 <code>25%</code> 且实测显著落后屋顶线时，才值得投入底层的显式布局与流水编排：需要同时覆盖 NVIDIA 与 AMD/异构 NPU 时首选 <strong>TileLang</strong>；针对 AMD Instinct（MI355X/MI455X）直下 <strong>FlyDSL + AITER</strong>；深度压榨 Hopper/Blackwell/Rubin 独占硬件指令（TMEM、<code>tcgen05.mma</code> 2-CTA、FMA <code>exp2</code>、Counted Writes）时，则直接上 <strong>Python CuTe-DSL（CUTLASS 4.9）</strong>或结合 <strong>CAKE/KDA 内核智能体</strong>迭代。</p>',
    '  </div>',
    '</div>',
    '<p><strong>理解 CuTe <code>Layout = (Shape, Stride)</code> 代数与 <code>torch.compile</code> 避坑红线：</strong>为什么 Python CuTe-DSL 既能比传统 C++ CUTLASS 模板快编 <code>20–30&times;</code>，又能轻松写出 Blackwell 2-CTA 与 TMEM 这种极度复杂的并发内核？秘密在于 CuTe 把“张量逻辑坐标到一维物理偏移的映射”抽象成可组合的数学对象 <code>Layout = (Shape, Stride)</code>：无论是多层嵌套的分块视图（Hierarchical Tiling）、32-Bank 128B XOR Swizzle，还是 128-lane &times; 512-column TMEM 寄存器片区，都可以用统一的代数复合运算（Composition / Complement / Local Partition）自动推导线程索引，从根源上消灭了手写 C++ 指针算术最容易引入的越界和竞态缺陷。而在更上层的 <strong><code>torch.compile</code> / TorchInductor</strong> 实践中，工程师必须守住两条铁律：第一，绝不在前向路径插入 <code>if x.sum().item() &gt; 0:</code> 或动态 Python 字典分支——任何一次 <strong>Graph Break</strong> 都会把原本可垂直融合的算子链拦腰斩断，强迫中间激活重新写回 HBM；第二，面对在线推理的变长输入，必须借助 <code>torch._dynamo.mark_dynamic</code> 显式声明符号维并配合静态桶对齐，防止编译器为每个新序列长度反复触发数秒级的 JIT 重编译风暴。</p>',

    '<h3 id="a2-runtime-launch">3. 运行时消泡三剑：Piecewise CUDA Graphs、CUDA PDL 与低延迟 Mega/Monokernel</h3>',
    '<p>回到 <a class="cross-link" href="#a1/a1-lower-bounds">A1 两步归因实战</a> 留下的悬念：哪怕你把每一个 GEMM 和 FlashAttention 内核都优化到 90% 硬件峰值，在低延迟在线 Decode 中，一个 80 层 Transformer 每步仍需发射 <code>300–600</code> 个小内核（每核持续仅 <code>5–30 &mu;s</code>）。如果由 CPU 逐条经由 Python/CUDA Driver 提交，单次 Launch 开销约 <code>5–15 &mu;s</code>，累加起来就会在 GPU Timeline 上撕出数毫秒的纯空白气泡（CPU-Bound Launch Storm）！2025–2026 年生产级推理引擎采用三道递进防线把主机气泡、核间尾部效应与跨卡通信停顿彻底碾平：</p>',
    '<ul>',
    '  <li><strong>第一道防线 · Piecewise CUDA Graphs（分段静态图捕获）</strong>：传统全模型 CUDA Graph 把整个前向录成一张静态图一次发射，但在动态批处理与 PagedAttention 环境下，每条请求的 KV 历史长度与页表指针千变万化，导致注意力核形状组合爆炸——强行按每套形状录一张全图不仅启动预热极慢，每个图还会锁定独立显存池触发 OOM。vLLM V1 与 SGLang 全面落地 <strong>Piecewise CUDA Graphs</strong>：以动态注意力算子为刀口把计算图自动切段，将前后形状仅取决于总 Token 数 <code>B_tok</code> 的 RMSNorm、QKV 投影、RoPE、MoE 路由与 MLP 录制成少量按桶对齐（如 <code>B_tok &isin; {1, 2, 4, 8, 16, 32, 64, ...}</code>）的静态 CUDA Graph，仅将变长 PagedAttention / FlashMLA 留在图外即时发射。此举既消除了 <strong>90%+</strong> 的主机 Launch 气泡，又把图缓存显存压回可控区间。</li>',
    '  <li><strong>第二道防线 · CUDA PDL（Programmatic Dependent Launch，程序化依赖发射）</strong>：即便启用了 CUDA Graph，同一 CUDA Stream 上相邻两个存在数据依赖的内核（例如 <code>Primary: RMSNorm + FP8 动态量化</code> &rarr; <code>Secondary: FP8 GEMM</code>）在传统硬件模型下也必须严格串行——必须等 Primary 内核的<strong>最后一个尾部 CTA（Tail Wave）彻底退出写回 HBM</strong>，Secondary 内核的第一个 CTA 才被允许发射启动，导致前核收尾（Epilogue）与后核启动预热（Prologue / TMA 预取权重）之间出现显著的 <strong>尾部效应空洞（Tail Effect Bubble）</strong>。Hopper 与 Blackwell 硬件原生支持的 <strong>CUDA PDL</strong> 打破了这条僵硬屏障：主机端通过 <code>cudaLaunchAttributeProgrammaticStreamSerialization</code> 标记依赖关系后，Primary 内核一旦写完关键共享数据、还在收尾或退出前即可主动调用 <strong><code>cudaTriggerProgrammaticLaunchCompletion()</code></strong> 提前放行 Secondary 内核并发上线；Secondary 内核立刻并发执行不依赖前核结果的初始化与权重 TMA 预取，直到真正读取前核输出的前一刻才调用 <strong><code>cudaGridDependencySynchronize()</code></strong>（对应 Hopper/Blackwell 底层 PTX 指令 <code>griddepcontrol.wait</code>）精准阻塞等待！在 <code>batch = 1–16</code> 的超低延迟 Decode 链路中，PDL 可把连续小核间的尾部气泡直接吃掉 <strong><code>10–25%</code></strong>。</li>',
    '  <li><strong>第三道防线 · 低延迟 Mega/Monokernel 与 Epilogue 通信融合（2026.10–12 生产落地）</strong>：单用户极致交互下，哪怕有图捕获，数十个小核边界与两次独立 TP AllReduce 仍是主要瓶颈。<strong>SGLang Low-Latency Mode（2026-10-18）</strong>通过插件化内核框架在双平台同时突破：① NVIDIA <strong><code>sgl-nvidia-mega</code></strong> 将跨卡 NVLink 多播写直接搬进 <code>O_proj</code> GEMM 的 <strong>Epilogue（尾声阶段）</strong>，边算边发并提前释放 PDL 依赖，将 4&times;GB300 上 DeepSeek-V4.1-Flash 单层中位耗时从 <code>96.8 &mu;s</code> 压至 <strong><code>68.4 &mu;s（&minus;29%）</code></strong>、单会话 P90 吞吐飙升 <strong><code>1.38&times;</code></strong>（<code>671.2 &rarr; 928.4 tok/s/user</code>）；② AMD <strong><code>sgl-amd-mono</code></strong> 用 <strong>FlyDSL</strong> 把整层压缩为仅 <strong>2 个持久化 Monokernel</strong>（<code>K1</code> 投影写 KV，<code>K2</code> 注意力+MoE+核内 AllReduce），将 4&times;MI355X 四并发 P90 速度拉升 <strong><code>1.56&times;</code></strong>（<code>331.6 &rarr; 516.0 tok/s/user</code>）。同期 <strong>vLLM Specialized TP Decode（2026-12-23，GLM-5.4）</strong>在 Blackwell 上以单个 CuTe-DSL 核通过 <strong>Lamport 邮箱</strong>将 AllReduce + 残差加 + RMSNorm + 量化一举熔断，单会话步时再降 <code>30%</code>（<strong><code>1.44&times;</code></strong>）。</li>',
    '</ul>',
    '<p><strong>Piecewise 分桶显存预算与 PDL 嵌入静态图组合实践：</strong>在线推理配置 Piecewise CUDA Graphs 时，工程上通常采用对数+线性混合的 <code>B_tok</code> 捕获桶序列（如 <code>{1, 2, 4, 8, 16, 24, 32, 48, 64, 96, 128, ..., 512}</code>，总计约 <code>25–35</code> 个静态图）：运行时把当前步实际总 Token 数向上对齐到最近桶长并用零掩码填充尾部空槽（浪费极低），而全部捕获图共享同一块预分配工作空间池（Graph Memory Pool），总额外显存占用稳稳压在 <strong><code>0.5–1.5 GB</code></strong> 以内，彻底杜绝全图捕获按 <code>(B, S_kv)</code> 笛卡尔积爆炸导致的 OOM。更妙的是，CUDA PDL 并非与静态图互斥——将启用 <code>cudaLaunchAttributeProgrammaticStreamSerialization</code> 的节点直接录制进 Piecewise CUDA Graph 内部后，就能同时收获<strong>零 CPU 发射气泡 + 零核间尾部空洞</strong>的双重收益，把单步纯硬件空闲间隙压低到微秒级以下。</p>',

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
    '  <summary><span>读 FA-4 核前先热身：10 行 Triton fused_softmax 心智模型（单次 SRAM 读写如何演化为 Online Softmax）</span><span class="primer-badge">入门阶梯 · fused_softmax</span></summary>',
    '  <div class="optional-primer-body">',
    '    <p>把下方 10 行 <code>fused_softmax</code> 与紧随其后的 <code>flash_attn_fwd_kernel</code> 对照阅读，你会瞬间打通任督二脉：<code>fused_softmax</code> 一次把整行 <code>x</code> 载入 SRAM，原地做 <code>max &rarr; exp &rarr; sum &rarr; div</code> 再写回一次；当序列长到整行装不下 SRAM 时，只需把单行 <code>tl.load</code> 拆成沿 <code>K/V</code> 块推进的 <code>for start_n</code> 循环，并维护递推量 <code>(m_i, l_i, acc)</code> 随时按 <code>exp2(m_old &minus; m_new)</code> 校正历史累加器，就自然生长成了 <strong>FlashAttention Online Softmax</strong>！</p>',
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
    '<p><strong>三段代码骨架的一线调优与正确性检查清单：</strong>在把上面三个标签页的代码改造成生产算子前，务必逐一核对三条极易被忽略的底层约束：(1) 在标签页 1（<code>flash_attn_online_triton.py</code>）中，<code>num_stages</code> 控制了 Triton 为软件流水自动分配的多级 SMEM 缓冲区深度——增大 <code>num_stages</code>（如 <code>3 &rarr; 4</code>）能更好隐藏 HBM 延迟，但也会线性吃光每 SM <code>228 KB</code> 上限，导致每 SM 活跃 CTA 数从 2 跌到 1 反而掉速，因此必须配合 <code>@triton.autotune</code> 在目标卡型上实测找甜点；同时注意代码中提前乘以 <code>log2(e) &approx; 1.44269504</code> 并调用 <code>tl.math.exp2</code>，直接映射 GPU 硬件单指令 <code>MUFU.EX2</code> 而绕开昂贵的自然指数换底。(2) 在标签页 2（<code>flex_attn_helion.py</code>）中，<code>create_block_mask</code> 必须在序列批组装时预计算一次并在全部 <code>L</code> 层 Transformer 之间复用，绝不可在每一层前向里重复构建；而 Helion 的 <code>hl.tile</code> 会将搜索到的最优分块与流水配置持久化缓存，适合纳入 CI 离线预热。(3) 在标签页 3（<code>pdl_dependent_launch.cu</code>）中，PDL 最严苛的内存一致性铁律是<strong>在调用 <code>cudaGridDependencySynchronize()</code>（PTX <code>griddepcontrol.wait</code>）之前，Secondary 内核绝对禁止读取 Primary 内核写入的任何全局内存字节</strong>，只允许执行地址算术、SMEM/TMEM 初始化以及不依赖前核数据的权重矩阵 TMA 预取；否则将触发隐蔽且极难复现的跨核数据竞争（Data Race）。</p>',

    '<details class="optional-deep deep-spec">',
    '  <summary>生产踩坑细节：Hopper WGMMA FP8 累加器精度截断与 DeepGEMM 每 128 步提精度机制</summary>',
    '  <div class="optional-deep-body">',
    '    <p>在 H100/H800 上手写或调用原生 FP8 WGMMA 指令（<code>wgmma.mma_async.sync.aligned.m64nNk32.f32.e4m3.e4m3</code>）时，尽管指令助记符写着 <code>.f32</code> 累加，硬件 Tensor Core 内部为了省面积并未实现完整 23-bit 尾数的 IEEE-754 FP32 加法器，而是将内层累加尾数截断到了约 13–14 bit。如果在 <code>K = 4,096</code> 或 <code>7,168</code> 的大模型隐藏层上连续做上百次 WGMMA 累加而不刷新，微小舍入误差会单向累积，造成 FP8 预训练 Loss 发散或推理输出乱码。</p>',
    '    <p>DeepGEMM 给出的硬件级解法极其干脆：把 K 维度按 <code>128</code> 元素切块（正好匹配 <code>1&times;128</code> 激活块缩放粒度），每做完 4 条 <code>k32</code> WGMMA 指令（即累计满 <code>128</code> 个 K 元素），便将 WGMMA 临时累加结果移交至通用 CUDA Core，乘以该块的 FP32 缩放因子 <code>scale_a &times; scale_b</code> 后累加到真正的全精度 23-bit 尾数 FP32 寄存器中，随即清零 WGMMA 累加器进入下一块！由于 Tensor Core 与 CUDA Core 属于独立发射管线，这一步提精度累加几乎可以与下一块 WGMMA 完全重叠，以不足 <code>2–3%</code> 的算力代价换回媲美 BF16 的全链路数值稳定性。</p>',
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
    '        <tr><td><strong>自定义 Triton/CUDA 核在 H100/B200 跑不满 40% 带宽</strong></td><td><code>ncu</code> 报 <code>l1tex__t_sectors_pipe_lsu_mem_global_op_ld</code> 远高于理想字节，或 <code>shared_op_ld_bank_conflicts</code> 飙升</td><td>未对齐全局合并访存，或 SMEM 缺少 <code>col ^ (row &amp; 7)</code> XOR Swizzle 触发 8–32 路 Bank 冲突</td><td>改用 <code>tl.make_block_ptr</code> / 硬件 TMA 128B Swizzle 描述符，确保最内维按 16B 对齐</td></tr>',
    '        <tr><td><strong>B200 长序列注意力 MFU 低于 45%</strong></td><td><code>ncu</code> 显示 <code>smsp__inst_executed_pipe_xu</code> (SFU) 满载而 Tensor Core 管线停顿</td><td>踩中 Blackwell 非对称缩放墙——旧版 FA-3 核把全部 <code>exp2</code> 塞给 <code>MUFU.EX2</code></td><td>升级至 <strong>FA-4</strong>（FMA <code>exp2</code> 双路 + 条件重缩放 + TMEM）或 FlexAttention FA-4 后端</td></tr>',
    '        <tr><td><strong><code>B = 1–4</code> 长上下文 Decode 注意力耗时异常偏高</strong></td><td><code>ncu</code> 显示 <code>Grid Size</code> 仅 <code>8–32</code>，<code>Achieved Occupancy &lt; 10%</code></td><td>仅按 <code>(B, n_kv)</code> 分配 CTA，未开启 Split-KV，导致 90%+ SM 空转</td><td>开启 <strong>Split-KV / FlashDecoding</strong>（或 FlashMLA 自动分片）将 CTA 推至 <code>&ge; N_SM</code></td></tr>',
    '        <tr><td><strong>开启 <code>torch.compile</code> / CUDA Graph 后首请求卡死数分钟或 OOM</strong></td><td>日志出现频繁 <code>Graph Break</code> 重编译，或静态图缓存随变长输入无限增长</td><td>动态控制流/形状未对齐桶边界导致全图捕获组合爆炸，锁定海量显存池</td><td>改用 <strong>Piecewise CUDA Graphs</strong> 切出变长注意力，使用 <code>mark_dynamic</code> 固定桶尺寸</td></tr>',
    '        <tr><td><strong>连续小算子间仍有 10–20% 尾部空洞</strong></td><td><code>nsys</code> 显示相邻依赖核间存在明显“尾波拖尾 &rarr; 空白 &rarr; 后核启动”阶梯</td><td>同 Stream 传统串行屏障强迫等前核最后一个 CTA 彻底退出后才启动后核</td><td>在 Hopper/Blackwell 热点链路上启用 <strong>CUDA PDL</strong>（<code>Trigger</code> + <code>Synchronize</code>）重叠前导预取</td></tr>',
    '      </tbody>',
    '    </table>',
    '  </div>',
    '</div>',

    '<details class="optional-deep deep-runbook">',
    '  <summary>实战排障细节：用 ncu 三个核心计数器 60 秒锁定算子死在寄存器溢出还是 Bank 冲突</summary>',
    '  <div class="optional-deep-body">',
    '    <p>拿到一个偏慢的自定义内核时，不要淹没在 <code>ncu --set full</code> 上百个指标里，先盯紧以下三条黄金指标：(1) <strong><code>l1tex__t_sectors_pipe_lsu_mem_local_op_ld/st</code></strong>——只要非零就意味着发生了 <strong>Register Spill</strong>（累加器或局部数组挤爆了 <code>256 KB</code> 寄存器文件掉进 HBM 本地内存），应立即缩小 <code>BM/BN</code> 分块、开启 Blackwell TMEM 或用 <code>__launch_bounds__</code> 限制每线程寄存器上限；(2) <strong><code>l1tex__data_bank_conflicts_pipe_lsu_mem_shared_op_ld</code></strong>——若冲突次数接近访问总数的数倍，立刻核查 SMEM 步长是否缺失 XOR Swizzle 或 Padding；(3) <strong><code>smsp__warps_issue_stalled_long_scoreboard</code> vs <code>math_pipe_throttle</code></strong>——前者高说明 HBM 延迟未隐藏（增加 <code>num_stages</code> 双缓冲/启用 TMA 异步预取），后者高则恭喜你已经打满 Tensor Core 或 SFU 管线，需要转向 FA-4 级算法—指令协同改造。</p>',
    '  </div>',
    '</details>',

    '<h2 id="a2-pitfalls">六、谬误与陷阱（Fallacies &amp; Pitfalls）</h2>',
    '<div class="pitfall-box">',
    '  <p class="callout-title">GPU 算子与编译栈五大高频工程误区（以实测数字证伪）</p>',
    '  <ul>',
    '    <li><strong>误区 1：“FlashAttention 之所以快几倍，是因为它用近似算法减少了注意力的 FLOPs。”</strong> 证伪：恰恰相反！FlashAttention 数学上与标准注意力完全精确等价（非近似），且因前向不保存 <code>N&times;N</code> 概率矩阵而在反向重算 <code>S, P</code>，总 FLOPs 反而略高于标准实现。它狂提数倍速度的唯一根因是彻底消除 <code>274.88 GB</code> 级中间矩阵落盘（显存 <code>O(N&sup2;) &rarr; O(Nd)</code>），并将 HBM IO 压缩 <code>4.73&times;–7.95&times;</code>（<code>&Theta;(N&sup2;d&sup2;/M)</code>），用廉价片上算力换昂贵片外带宽。</li>',
    '    <li><strong>误区 2：“只要用了 Triton，任何算子在 B200 上都能自动跑出接近手写 CUDA 的峰值。”</strong> 证伪：Triton 在带宽受限的常规融合算子上性价比极高（可达 <code>85–95%</code> 峰值），但在极度依赖 SM100 专属硬件指令编排（<code>256 KB</code> TMEM、<code>tcgen05.mma</code> 2-CTA、FMA <code>exp2</code> 双路）的旗舰算力核上仍有明显代差——B200 上基于 CuTe-DSL 的 FA-4 跑出 <code>1,613 TFLOPS</code>，领先 Triton 高达 <strong><code>2.7&times;</code></strong>。</li>',
    '    <li><strong>误区 3：“Blackwell TMEM 可以直接替代 SMEM，以后写算子再也不用关心 32-Bank Swizzle 了。”</strong> 证伪：TMEM 专供 <code>tcgen05.mma</code> 存放矩阵乘累加器与部分中间块，而 TMA 从 HBM 搬入的输入矩阵 <code>Q, K, V, W</code> 依然首先落入 SMEM 缓冲区并供 MMA 读取——缺少 128B XOR Swizzle 仍会瞬间引爆 Bank 冲突。</li>',
    '    <li><strong>误区 4：“开启全模型静态 CUDA Graph 永远比 Piecewise CUDA Graphs 更快更省心。”</strong> 证伪：在线推理的动态批大小叠加变长 PagedAttention 页表会让全图缓存份数呈组合爆炸，每个图都独立锁住显存池极易触发 OOM；Piecewise CUDA Graphs 精准切出动态注意力核，才能在生产集群里兼顾零主机气泡与显存安全。</li>',
    '    <li><strong>误区 5：“单请求解码只要用了 FlashAttention，就能把 H100/B200 的 HBM 带宽吃满。”</strong> 证伪：未启用 Split-KV 时，<code>B = 1</code> 的 Llama-3 70B（<code>n_kv = 8</code>）只启动 8 个 CTA，在 H100 / B200 / Rubin 上 SM 占用率分别低至 <code>6.1% / 5.4% / 3.6%</code>，根本喂不满多通道 HBM 控制器；必须沿 KV 长度做 Split-KV 切分拉满全部 SM。</li>',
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
    '        <tr><td><strong>Helion / Triton / AITER / TileLang / FlashInfer</strong></td><td>研发周期、跨厂移植、低延迟与确定性推理</td><td>Helion <code>v1.6.5</code> (默认 CuTe)；Triton <code>v3.9.0</code> (SM107/gfx1250/FpSan)；AITER <code>v0.1.34</code>；TileLang <code>v0.1.13</code>；FlashInfer <code>v0.7.8</code> (SM100–107 批不变 + Rubin 局部化 + CAKE)</td></tr>',
    '        <tr><td><strong>内核智能体与实证边界</strong></td><td>新架构调优周期长与语言抽象层选型</td><td><code>CAKE</code> (<code>1.144&times;</code> / <code>2.05&times;</code>)、<code>KDA</code> (<code>4.42&times;</code>)、<code>Kanon</code> (Ascend <code>2.35–2.39&times;</code> / <code>2.22&times;</code> E2E)、<em>The Price of Control</em> (Triton <code>75.4%</code> vs PTX <code>3.1%</code> TC 利用率)</td></tr>',
    '      </tbody>',
    '    </table>',
    '  </div>',
    '</div>',

    '<div class="chapter-summary">',
    '  <h3 id="a2-summary">2. 本章小结</h3>',
    '  <ul>',
    '    <li>GPU 算子性能的底层密码永远是<strong>贴着微架构做片上复用与延迟隐藏</strong>：合并访存守住 HBM 扇区，XOR Swizzle 消灭 32-Bank 冲突，TMA 多级双缓冲掩盖片外延迟，Blackwell <code>256 KB</code> TMEM（Rubin 扩至 576 列 + 327 KiB SMEM）承接累加器解放通用寄存器。</li>',
    '    <li>从 FlashAttention-1 到 MLSys 2026 的 <strong>FlashAttention-4</strong>，再到 <strong>FlashInfer <code>v0.7.8</code>、Split-KV、FlashMLA、DeepGEMM、Humming、SFFS 与 TensorBridge</strong>，现代旗舰内核全部遵循“从非对称硬件短板反推算法—指令协同”的第一性原理，并反向塑造下一代硅片（如 Vera Rubin <code>4&times;</code> BF16 <code>exp2</code>）。</li>',
    '    <li>工程团队应构建分层算子栈：常规融合交给 <code>torch.compile</code>（PyTorch 2.16 <code>precompile</code>）/ FlexAttention + FA-4 / PyTorch Helion <code>v1.6.5</code> / Triton <code>v3.9.0</code> / <code>cuTile</code>，跨平台与 AMD 定制交给 TileLang <code>v0.1.13</code> 与 <strong>FlyDSL + AITER <code>v0.1.34</code></strong>，核心热点交给 <strong>CUTLASS 4.9 CuTe-DSL</strong> 及 <strong>CAKE / KDA / Kanon</strong> 内核智能体（遵循 <em>The Price of Control</em> 的抽象层实证边界），并用 <strong>Piecewise CUDA Graphs + CUDA PDL + 低延迟 Mega/Monokernel</strong> 彻底清除主机发射与核间尾部气泡。</li>',
    '  </ul>',
    '</div>',

    '<h3 id="a2-questions">3. 思考题</h3>',
    '<div class="thought-questions">',
    '  <ol>',
    '    <li><span class="badge-diff">★☆☆</span> 请精确计算 <code>N = 16,384, n_h = 32</code> 头的单层 BF16 标准注意力仅 <code>S</code> 和 <code>P</code> 两个中间矩阵占多少 GB（十进制）与 GiB（二进制）？如果改用 FlashAttention 分块 <code>B_r = 128, B_c = 64</code>，单块 FP32 <code>S_ij</code> 仅占多少 KiB？工作集压缩了多少倍？',
    '      <details><summary>展开参考思路</summary><p>标准注意力：<code>2 &times; 32 &times; 16,384&sup2; &times; 2 B = 34,359,738,368 B = 34.36 GB</code>（<code>32.00 GiB</code>），单层就吃掉近半张 H100。而 FlashAttention 单块 FP32 <code>S_ij</code> 仅需 <code>128 &times; 64 &times; 4 B = 32,768 B = 32.0 KiB</code>，轻松常驻每 SM <code>228 KB</code> SMEM 或 <code>256 KB</code> TMEM；工作集压缩比为 <code>34,359,738,368 / 32,768 = 1,048,576&times;</code>（精确 <code>2<sup>20</sup></code> 倍！）。</p></details>',
    '    </li>',
    '    <li><span class="badge-diff">★★☆</span> 为什么在 FlashAttention-4 中，反向传播（Backward）比前向传播更加依赖 Blackwell SM100 的 <code>256 KB</code> TMEM 与 <code>tcgen05.mma</code> 2-CTA Cluster 协作模式？',
    '      <details><summary>展开参考思路</summary><p>前向传播仅有 2 次矩阵乘（<code>QKᵀ</code> 与 <code>PV</code>），而反向传播因不保存 <code>P</code> 需先重算 <code>S = QKᵀ</code>，再算 <code>dV, dP, dQ, dK</code> 共 <strong>5 次大矩阵乘</strong>（<code>2.5&times;</code> 工作量），且同时活跃多个大尺寸累加器，在 Hopper 上极易因寄存器不足触发 Spill。Blackwell 的 <code>256 KB</code> TMEM 专门吸收这些大块累加器释放通用寄存器；同时 2-CTA Cluster 允许两个相邻 CTA 共享同一份 SMEM <code>K, V</code> 并在集群内合并部分 <code>dQ</code> 梯度，把本就紧绷的 SMEM 读取流量和竞争激烈的全局 HBM <code>dQ</code> 原子加次数双双砍半。</p></details>',
    '    </li>',
    '    <li><span class="badge-diff">★★☆</span> 在 224 SM 的 Vera Rubin 上部署 Llama-3 70B（<code>n_kv = 8</code>）做单请求 <code>B = 1</code>、上下文 <code>S = 32,768</code> 的低延迟代码补全。如果不启用 Split-KV，SM 占用率是多少？至少需要将 <code>K_split</code> 设为多大才能跑满 100% SM 占用率，同时每段分片处理多少个 KV Token？',
    '      <details><summary>展开参考思路</summary><p>不启用 Split-KV 时仅启动 <code>1 &times; 8 = 8</code> 个 CTA，在 224 SM 上占用率低至 <code>8 / 224 = 3.57%</code>（约 <code>3.6%</code>），逾 96% 硬件处于空转！为覆盖 <code>224</code> 个 SM，最小整除切分数为 <code>K_split = 224 / 8 = 28</code>（工程上常取 2 的幂 <strong><code>32</code></strong> 启动 <code>256</code> 个 CTA 达成 100% SM 占用）。当 <code>K_split = 32</code> 时，每个分片恰好扫描 <code>32,768 / 32 = 1,024</code> 个 KV Token，既足够掩盖 HBM4 延迟，又让第二阶段 32 路 LSE Combine 耗时压在微秒级。</p></details>',
    '    </li>',
    '    <li><span class="badge-diff">★★★</span> 你的团队开发了一套全新的“分段滑动窗口 + 动态文档掩码”稀疏注意力架构，仅有 10 天上线窗口，目标部署卡型同时包含 Blackwell B200 与 AMD MI300X。请对比 FlexAttention、PyTorch Helion、TileLang 与 CuTe-DSL 四条技术路线，给出兼顾交付周期、性能与跨平台维护的架构拍板方案。',
    '      <details><summary>展开参考思路</summary><p>分阶段双轨最优：(1) <strong>第 1–3 天上线基线</strong>——若掩码可表达为 <code>BlockMask + score_mod</code>，立即用 <strong>FlexAttention</strong>（在 B200 上原生走 FA-4 后端、在 AMD 上走 Triton/CK 后端），零底层代码即可在两天内跑通全链路精度与端到端性能验证；(2) <strong>第 4–10 天压榨极限</strong>——若结构包含 FlexAttention 难以表达的自定义动态索引或片上状态压缩，首选 <strong>TileLang</strong>（约 80 行显式描述分块布局与多级流水，单套 Python 源码同时编译 NVIDIA 与 AMD 后端；若专注 AMD 亦可下沉 <strong>FlyDSL + AITER</strong>），避免仅支持 NVIDIA 的 CuTe-DSL 陷入双代码库维护泥潭；而在常规前后置融合层（RMSNorm/量化）上则交由 <code>torch.compile</code> 或 <strong>PyTorch Helion</strong> 自动调优。</p></details>',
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
    '  <li><span class="ref-venue">PyTorch 2024–2026</span> <strong>Juechu Dong et al. / PyTorch Team</strong>. <em>FlexAttention</em> (<a href="https://arxiv.org/abs/2412.05496" target="_blank" rel="noopener noreferrer">arXiv:2412.05496</a>), <em>FlexAttention + FlashAttention-4</em> (<a href="https://pytorch.org/blog/flexattention-flashattention-4-fast-and-flexible/" target="_blank" rel="noopener noreferrer">PyTorch Mar 2026</a>) &amp; <em>PyTorch 2.16 Release</em>（<code>torch.compiler.precompile</code>、<code>CPP_FAKETENSOR=1</code> 与 AMD FlyDSL 集成，<a href="https://pytorch.org/blog/pytorch-2-16-release-blog/" target="_blank" rel="noopener noreferrer">PyTorch Dec 2026</a>）.</li>',
    '  <li><span class="ref-venue">PyTorch / Triton / FlashInfer / AMD · Oct–Dec 2026</span> <strong>PyTorch Helion <code>v1.6.5</code></strong> (<a href="https://pytorch.org/blog/helion/" target="_blank" rel="noopener noreferrer">Helion 博文</a> · <a href="https://github.com/pytorch/helion/releases" target="_blank" rel="noopener noreferrer">Helion Releases</a>) · <strong>Triton <code>v3.9.0</code></strong> (<a href="https://github.com/triton-lang/triton/releases" target="_blank" rel="noopener noreferrer">Triton Releases</a>) · <strong>FlashInfer <code>v0.7.8</code></strong> (<a href="https://github.com/flashinfer-ai/flashinfer/releases" target="_blank" rel="noopener noreferrer">FlashInfer Releases</a>) · <strong>NVIDIA <code>cuTile</code> / Tile IR</strong> (<a href="https://docs.nvidia.com/cuda/cutile-python/" target="_blank" rel="noopener noreferrer">cuTile Docs</a> · <a href="https://arxiv.org/abs/2604.23466" target="_blank" rel="noopener noreferrer">arXiv:2604.23466</a>) · <strong>AMD ROCm 10.2 / FlyDSL &amp; AITER <code>v0.1.34</code></strong> (<a href="https://rocm.docs.amd.com/projects/FlyDSL/en/latest/index.html" target="_blank" rel="noopener noreferrer">FlyDSL 0.6</a> · <a href="https://github.com/ROCm/aiter/releases" target="_blank" rel="noopener noreferrer">AITER v0.1.34</a> · <a href="https://rocm.docs.amd.com/en/latest/release/versions.html" target="_blank" rel="noopener noreferrer">ROCm 10.2</a>).</li>',
    '  <li><span class="ref-venue">ICLR 2026 · v0.1.13</span> <strong>Lei Wang et al.</strong> <em>TileLang: A Composable Tiled Programming Model for AI Systems</em>（<code>v0.1.13</code> 静态分后端方言、SM120 NVFP4 与 Metal 4 M5 协作张量）. <a href="https://arxiv.org/abs/2504.17577" target="_blank" rel="noopener noreferrer">arXiv:2504.17577</a> · <a href="https://github.com/tile-ai/tilelang/releases" target="_blank" rel="noopener noreferrer">TileLang Releases</a></li>',
    '  <li><span class="ref-venue">NVIDIA CUTLASS 4.9 · Dec 2026</span> <strong>NVIDIA CUTLASS</strong>. <em>CUTLASS v4.9.0 Release</em>（Rubin 低延迟核、2:4 FP4 稀疏、密集 FP6 与 CuTe-DSL 扩展，<a href="https://github.com/NVIDIA/cutlass/releases/tag/v4.9.0" target="_blank" rel="noopener noreferrer">v4.9.0 Release</a>）&amp; <em>Programmatic Dependent Launch (PDL) Guide</em>（<a href="https://docs.nvidia.com/cutlass/4.7.0/media/docs/cpp/dependent_kernel_launch.html" target="_blank" rel="noopener noreferrer">PDL 文档</a>）.</li>',
    '  <li><span class="ref-venue">arXiv Aug–Dec 2026</span> <strong>Zihao Ye, Tianqi Chen, Luis Ceze et al.</strong> <em>CAKE: Compiler-Agent Co-Design for Frontier Kernel Evolution</em> (<a href="https://arxiv.org/abs/2608.12629" target="_blank" rel="noopener noreferrer">arXiv:2608.12629</a>) · <strong>Dongyun Zou, Song Han et al. (NVIDIA/CMU)</strong> <em>KDA: Kernel Design Agents</em> (<a href="https://arxiv.org/abs/2612.38337" target="_blank" rel="noopener noreferrer">arXiv:2612.38337</a>) · <strong>ARTISAN</strong> (<a href="https://arxiv.org/abs/2612.36066" target="_blank" rel="noopener noreferrer">arXiv:2612.36066</a>) · <strong>Kanon</strong> <em>RSI Ascend C Kernel Optimizer &amp; KanonBench</em> (Dec 25, <a href="https://arxiv.org/abs/2612.41831" target="_blank" rel="noopener noreferrer">arXiv:2612.41831</a>) · <strong>The Price of Control</strong> <em>Triton vs CuTe vs CUDA vs PTX Empirical Study</em> (Dec 25–26, <a href="https://arxiv.org/html/2612.39995" target="_blank" rel="noopener noreferrer">arXiv:2612.39995</a>).</li>',
    '  <li><span class="ref-venue">LMSYS / vLLM / arXiv Oct–Dec 2026</span> <strong>SGLang, NVIDIA &amp; AMD Teams</strong>. <em>SGLang Low-Latency Mode: Kernels and Runtime</em> (<a href="https://www.lmsys.org/blog/2026-10-18-sglang-low-latency-mode/" target="_blank" rel="noopener noreferrer">LMSYS Oct 2026</a>) · <strong>Ant Group &amp; vLLM</strong> <em>Humming Quantized Kernels</em> (<a href="https://vllm.ai/blog/2026-10-21-humming" target="_blank" rel="noopener noreferrer">vLLM Oct 2026</a>) · <strong>SFFS</strong> (<a href="https://arxiv.org/abs/2612.36450" target="_blank" rel="noopener noreferrer">arXiv:2612.36450</a>) · <strong>TensorBridge</strong> (<a href="https://arxiv.org/abs/2612.39491" target="_blank" rel="noopener noreferrer">arXiv:2612.39491</a>) · <strong>Cursor Engineering</strong> <em>MXFP8 MoE Kernels</em> (<a href="https://cursor.com/blog/kernels" target="_blank" rel="noopener noreferrer">cursor.com/blog/kernels</a>).</li>',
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
    '    <li><strong>本章主线</strong>：先用算术强度与饱和批 <code>B*</code> 量化 Prefill（TTFT）与 Decode（TPOT/ITL）的物理分裂，建立覆盖 <strong>MHA / GQA / DeepSeek MLA / Qwen3-Next GDN / Gemma 3 5:1 SWA / Kimi Linear 3:1 KDA</strong> 的精确 KV 显存账本；随后拆解 PagedAttention、Continuous Batching、Unified Chunked Prefill 与 RadixAttention 四大原语，深度剖析 <strong>vLLM V1（多进程 EngineCore）、SGLang（零开销 1-Step-Ahead 调度器）与 TensorRT-LLM</strong> 的内部引擎架构，最后展开 2025–2026 最前沿的<strong>四级分层 KV 卸载（LMCache / Mooncake Store / SGLang HiCache / NVIDIA Dynamo KVBM + NIXL）</strong>与 32K 前缀回灌延迟精算。</li>',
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
    '  <p>凌晨两点，推理服务值班面板连续弹出三条看似互不相关的 P0 告警，恰好揭开了现代大模型推理引擎必须同时驯服的三头物理怪兽：</p>',
    '  <p><strong>告警一（141 GB H200 仅撑 40 路 4K 并发即触发抢占风暴）：</strong>单张 <strong>H200 SXM（<code>141 GB</code> HBM3e）</strong>部署 FP8 精度的 Llama-3 70B（权重 <code>70.55 GB</code>，预留 <code>14.45 GB</code> 给框架与激活，净余 <code>56 GB</code> KV 显存池）。线上涌入 40 条长度 <code>4,096</code> tokens 的 BF16 KV 请求后，仅 KV Cache 就吃掉 <code>40 &times; 1.342 GB = 53.69 GB</code>（<code>50.00 GiB</code>），第 41 条请求瞬间挤爆页表、触发频繁抢占！而若未用分页管理、按最大长度静态预分配，早期引擎更会因内外部碎片白白浪费 <strong><code>60–80%</code></strong> 显存。</p>',
    '  <p><strong>告警二（一条 16K RAG 请求把全机正在吐字的 30 个用户同时卡死逾 300 ms）：</strong>原本平稳运行在 <code>28 ms/tok</code> 字间延迟（ITL）的对话节点，因为突然涌入一条 <code>16,384</code> tokens 的长文档检索 Prompt，整机 GPU 被迫停下所有正在进行的 Decode 步去专心算完这条 Prefill，造成全批用户同时遭遇超过 <code>300 ms</code> 的剧烈停顿（Generation Stall）。</p>',
    '  <p><strong>告警三（多轮 Agent 返回的 32K 前缀被迫全量重算 4 秒，而跨节点拉回只需 119 ms）：</strong>一个长程编码 Agent 在第 8 轮重新发回包含 <code>32,768</code> tokens 共享代码库的前缀（FP8 KV 体积仅 <strong><code>5.37 GB</code> / <code>5.00 GiB</code></strong>），因为该前缀刚被本地 HBM LRU 淘汰，单张 H200 FP8 被迫耗时 <strong><code>3.59–4.69 秒</code></strong> 重新跑完整个 32K Prefill——而倘若把它异步卸存在主机内存或跨机 RDMA KV 池中，单向拉回 HBM 仅需 <strong><code>107–119 ms</code></strong>（TTFT 狂提 <strong><code>30&times;–44&times;</code></strong>！关于前缀失配对上层 API 账单的 <code>5.83&times;</code> 放大效应，请参阅 <a class="cross-link" href="#c2">C2 上下文工程</a>）。现代推理引擎的一切架构演化，都是为了用确定性机制一次性根除这三类事故。</p>',
    '</div>',

    '<h2 id="a3-prefill-decode">一、第一性原理：Prefill 与 Decode 的物理分野与饱和批阈值 B*</h2>',
    '<p>任何自回归大语言模型服务请求在物理上都被割裂为两个性质截然对立的阶段：<strong>Prefill（预填充）</strong>一次性并行吃入整段长度为 <code>L_prompt</code> 的提示词、构建全部历史 KV Cache 并吐出第一个输出 Token；随后进入 <strong>Decode（解码）</strong>，每步仅将上一步生成的 <code>1</code> 个 Token 喂入模型，逐字自回归扩展直至遇到 <code>&lt;EOS&gt;</code>。把 <a class="cross-link" href="#a1">A1</a> 的屋顶线方程直接套进线性投影层，就能瞬间证明这两个阶段为何在硬件上“水火不容”：</p>',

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
    '    <div><dt>B*</dt><dd>当 <code>B &lt; B*</code> 时处于带宽受限区（加并发几乎白嫖算力）；跨过 <code>B*</code> 后算力打满，继续加并发会线性拉长 TPOT</dd></div>',
    '  </dl>',
    '  <p class="formula-intuition"><strong>极其反直觉的硬件结论：</strong>在 H100/H200/B200 上把权重从 BF16 量化到 FP8，单请求延迟减半，但饱和批阈值 <code>B*</code> 居然<strong>完全不变</strong>（因为算力翻倍 <code>2&times;</code> 与字节减半 <code>0.5&times;</code> 精确抵消）！直到 <strong>GB300 NVFP4</strong> 与 <strong>Vera Rubin FP8/NVFP4</strong> 打破 <code>2&times;</code> 对称比例，<code>B*</code> 才被暴力推升至 <code>456–527</code>。</p>',
    '</div>',

    '<h3 id="a3-saturation-batch">1. 六代主力芯片的线性层饱和批阈值 B* 精确对照</h3>',
    '<p>把 <a class="cross-link" href="#a1/a1-gpu-specs">A1 六代芯片表</a> 的严格稠密拐点 <code>I*</code> 代入 <code>B* = I* &middot; b_w / 2</code>，立刻得到推理引擎调度器必须刻在配置文件里的六代饱和批红线：</p>',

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
    '      <tr><td><strong>H200 SXM</strong> (<code>4.80 TB/s</code>)</td><td class="num"><strong>206.1</strong></td><td class="num"><strong>206.1</strong></td><td class="num">—</td><td class="num">—</td><td>HBM3e 带宽暴涨 <code>1.43&times;</code>，把 <code>B*</code> 压低 <code>30%</code>，更易喂饱算力</td></tr>',
    '      <tr><td><strong>HGX/DGX B200</strong> (<code>8.0 TB/s</code>)</td><td class="num"><strong>281.3</strong></td><td class="num"><strong>281.3</strong></td><td class="num"><strong>281.3</strong></td><td class="num"><strong>316.4</strong></td><td>NVFP4 计入微缩放字节 <code>0.5625 B</code> 使 <code>B*</code> 温和上浮 <code>12.5%</code></td></tr>',
    '      <tr><td><strong>GB200 NVL72</strong> (<code>8.0 TB/s</code>)</td><td class="num"><strong>312.5</strong></td><td class="num"><strong>312.5</strong></td><td class="num"><strong>312.5</strong></td><td class="num"><strong>351.6</strong></td><td>更高核心主频（<code>2,500 T</code> BF16）略微拉高饱和门槛</td></tr>',
    '      <tr><td><strong>GB300 NVL72</strong> (<code>8.0 TB/s</code>)</td><td class="num"><strong>312.5</strong></td><td class="num"><strong>312.5</strong></td><td class="num"><strong>468.8</strong></td><td class="num"><strong>527.3</strong></td><td>NVFP4 稠密算力跳涨 <code>1.5&times;</code>（<code>15,000 T</code>），逼迫批大小冲向 <code>500+</code></td></tr>',
    '      <tr><td><strong>Vera Rubin NVL72</strong> (<code>19.2 TB/s</code>)</td><td class="num"><strong>208.3</strong></td><td class="num"><strong>455.7</strong></td><td class="num"><strong>455.7</strong></td><td class="num"><strong>512.7</strong></td><td>FP8 算力是 BF16 的 <strong><code>4.375&times;</code></strong>（<code>17.5P</code> vs <code>4P</code>），FP8/NVFP4 <code>B*</code> 较 BF16 暴涨 <strong><code>2.2&times;–2.5&times;</code></strong>！</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',

    '<h3 id="a3-slo-tension">2. TTFT vs TPOT/ITL 与 Goodput 吞吐—延迟帕累托前沿</h3>',
    '<p>上述 <code>B*</code> 门槛直接衍生出在线大模型服务的三大核心指标及其内在撕裂：</p>',
    '<ul>',
    '  <li><strong>TTFT（Time To First Token，首字延迟）</strong>：受 <strong>Prefill 算力</strong>与排队等待时间支配。一条 <code>2,048</code> Token 的提示词单请求就能把 <code>B</code> 顶过 <code>B*</code> 打满全部 Tensor Core；如果同时来 4 条长 Prefill 并行堆在一起，每条请求的 TTFT 会近乎线性翻 4 倍。</li>',
    '  <li><strong>TPOT（Time Per Output Token）与 ITL（Inter-Token Latency，字间延迟）</strong>：受 <strong>Decode 显存带宽</strong>与批次大小 <code>B</code> 支配。在 <code>B &lt; B*</code> 的广袤带宽受限区间内，每多塞进 1 条并发请求，读取固定权重的时间摊薄给更多人，系统总产出（Throughput, tok/s）几乎线性攀升，而单用户 TPOT 仅因 KV 读取增量温和上升——直到 <strong>(a) 显存容量被 KV Cache 填满（<code>B = B_max</code>）</strong> 或 <strong>(b) 并发触达 <code>B*</code> 跨入算力墙</strong>，单用户 ITL 开始陡峭恶化。</li>',
    '  <li><strong>Goodput（达标有效吞吐）才是唯一真北极星</strong>：一味拉高 <code>max_num_seqs</code> 刷出漂亮的离线总 tok/s 毫无意义——如果在线业务要求 <code>TTFT &le; 800 ms</code> 且 <code>P99 ITL &le; 50 ms</code>，任何违反 SLO 红线的请求都属于无效服务。推理调度器的本质，是在 TTFT 与 ITL 双约束下最大化每张 GPU 的 <strong>Goodput</strong>。</li>',
    '</ul>',
    '<p>从排队论（Little’s Law：平均在途并发 <code>B_avg = &lambda; &middot; T_service</code>）的角度看，当业务请求到达率 <code>&lambda;</code> 不断逼近系统的极限吞吐容量（负载率 <code>&rho; &rarr; 85–90%</code>）时，等待队列长度与 TTFT 并非线性缓涨，而是呈陡峭的<strong>曲棍球棒（Hockey-Stick）指数级飙升</strong>。因此不同业务形态必须选用完全不同的并发水位与引擎调度策略：</p>',
    '<div class="compare-grid">',
    '  <div class="compare-col" data-tone="info">',
    '    <p class="compare-col-title">在线交互 / 实时 Agent（严格 TTFT + ITL SLO）</p>',
    '    <ul>',
    '      <li><strong>核心目标</strong>：死守 <code>TTFT &le; 500–1,000 ms</code> 与 <code>P99 ITL &le; 35–50 ms</code>，宁可把 GPU 负载率压在 <code>65–75%</code> 留出突发缓冲，也绝不放任排队失控。</li>',
    '      <li><strong>关键杠杆</strong>：较小 Chunk 预算（<code>C = 1,024–2,048</code>）、激进 Prefix Caching + Cache-Aware 亲和路由、FP8/NVFP4 量化降带宽，必要时叠加投机解码（详见 <a class="cross-link" href="#a4">A4</a>）。</li>',
    '      <li><strong>准入控制</strong>：当 <code>waiting</code> 队列估算等待耗时已超 SLO 红线时主动执行过载限流或溢出转发，避免全员超时导致 Goodput 归零。</li>',
    '    </ul>',
    '  </div>',
    '  <div class="compare-col" data-tone="ok">',
    '    <p class="compare-col-title">离线批处理 / RL 轨迹采样（最大化总吞吐）</p>',
    '    <ul>',
    '      <li><strong>核心目标</strong>：对单请求 TTFT 极度宽容，唯一目标是将有效并发批 <code>B</code> 顶过硬件拐点 <code>B*</code>（如 GB300/Rubin FP4 需冲上 <code>500+</code>），榨干每美元算力。</li>',
    '      <li><strong>关键杠杆</strong>：放大 <code>max_num_batched_tokens</code>（<code>4,096–16,384</code>）与 <code>max_num_seqs</code>，开启 FP8 KV Cache 与大批量并行采样（CoW 零拷贝共享 Prompt 物理页）。</li>',
    '      <li><strong>长尾治理</strong>：按预估输出长度分桶排队，减少高方差思维链（CoT）在最后 5% 长尾阶段拖低整卡批大小（与 <a class="cross-link" href="#b6">B6 规模化 RL 基础设施</a> 直接衔接）。</li>',
    '    </ul>',
    '  </div>',
    '</div>',

    '<h2 id="a3-kv-math">二、KV Cache 显存精算：MHA / GQA / MLA / Gemma SWA / Kimi KDA 全账本</h2>',
    '<p>既然提高并发批 <code>B</code> 是将低利用率 Decode 推向算力拐点 <code>B*</code> 的核心杠杆，而单卡显存扣除权重与 <code>10–15%</code> 安全垫后的净剩余空间是死常数，那么<strong>单个 Token 的 KV Cache 占用字节数 <code>KV_tok</code></strong> 就以倒数关系直接锁定了并发天花板 <code>B_max = M_avail_kv / (S_avg &middot; KV_tok)</code>。2024–2026 年间，大模型架构师围绕压缩 <code>KV_tok</code> 演化出了五条截然不同的技术路线（详细模型矩阵推导见 <a class="cross-link" href="#b1">B1</a>）：</p>',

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
    '    <div><dt>b_kv</dt><dd>KV 缓存元素精度：BF16 = <code>2.0 B</code>，FP8 = <code>1.0 B</code>，NVFP4 = <code>0.5625 B</code>（注意 KV 量化敏感度与 Attention Sink 详见 <a class="cross-link" href="#a4">A4</a>）</dd></div>',
    '    <div><dt>656 B/层</dt><dd>FlashMLA 生产布局对 RoPE 位置分支保留 BF16 防止长程位置崩塌，对 512 维潜变量做细粒度 FP8 量化，全模型 128K 仅 <code>5.24 GB</code></dd></div>',
    '    <div><dt>5:1 SWA (W=1024)</dt><dd>Gemma 3 27B（<code>L=62</code>）仅设 <code>10</code> 层全局注意力，其余 <code>52</code> 层局部窗口锁死在 <code>W=1,024</code>（上限恒定仅 <code>436.2 MB</code>！）</dd></div>',
    '    <div><dt>3:1 KDA / GDN</dt><dd>75% 线性注意力层只需维护固定尺寸递归状态矩阵（Qwen3-Next <code>37.75 MB</code>、Kimi Linear <code>25.17 MB</code>），不再随上下文增长！</dd></div>',
    '  </dl>',
    '  <p class="formula-intuition"><strong>架构决定并发的残酷倍数：</strong>在 <code>128K</code>（<code>131,072</code> tokens）长上下文下，同样跑单条请求，DeepSeek-V3 若用反事实 MHA 需吃掉 <code>523.99 GB</code>（逾 6.5 张 H100），而 MLA + FlashMLA FP8 仅需 <strong><code>5.24 GB</code></strong>（压缩 <strong><code>99.90&times;</code></strong>）；Kimi Linear 48B 靠 3:1 KDA+MLA 更把单条 128K 压至惊人的 <strong><code>1.23 GB</code></strong>，在 <code>1M</code> 上下文实测 TPOT 提速 <strong><code>6.3&times;</code></strong>（<code>1.84 ms</code> vs <code>11.48 ms</code>）！</p>',
    '</div>',

    '<h3 id="a3-kv-architectures">1. 跨代主流模型完整 KV Cache 显存精算表</h3>',
    '<p>下表严格按统一字节口径（<code>128K = 131,072</code> tokens，<code>4K = 4,096</code> tokens，同时列出十进制 <code>GB</code> 与二进制 <code>GiB</code>）核对 2024–2026 最具代表性的十一组模型—精度配置，确保与 <a class="cross-link" href="#overview/kv-comparison">导读总表</a> 及下方交互式计算器逐位对齐：</p>',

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
    '      <tr><td><strong>Llama-3 70B · GQA-8</strong> (FP8)</td><td><code>2&times;80&times;8&times;128&times;1</code></td><td class="num">163,840 B<br>(160.0 KiB)</td><td class="num">0</td><td class="num">0.671 GB<br>(0.625 GiB)</td><td class="num"><strong>21.47 GB</strong><br>(20.00 GiB)</td><td>比 BF16 再省 <code>2.00&times;</code>；1&times;H200 并发直接翻倍至 ~80 路</td></tr>',
    '      <tr><td><strong>Llama-3 70B · GQA-8</strong> (NVFP4)</td><td><code>2&times;80&times;8&times;128&times;0.5625</code></td><td class="num"><strong>92,160 B</strong><br>(90.0 KiB)</td><td class="num">0</td><td class="num">0.377 GB<br>(0.352 GiB)</td><td class="num"><strong>12.08 GB</strong><br>(11.25 GiB)</td><td>比 BF16 省 <code>3.56&times;</code>，单张 GB300/Rubin 可扛百路长并发</td></tr>',
    '      <tr><td>DeepSeek-V3 · 反事实 MHA</td><td><code>L=61, n_h=128, d_h=128</code></td><td class="num">3,997,696 B<br>(3,904 KiB)</td><td class="num">0</td><td class="num">16.37 GB</td><td class="num">523.99 GB<br>(488.00 GiB)</td><td><code>1.00&times;</code> 基准（单条 128K 直接撑爆 6.5 张 H100）</td></tr>',
    '      <tr><td>DeepSeek-V3 · 反事实 GQA-16 / 8</td><td><code>n_kv=16 / n_kv=8</code></td><td class="num">499.7 / 249.9 KB</td><td class="num">0</td><td class="num">2.05 / 1.02 GB</td><td class="num">65.50 / 32.75 GB</td><td>较 MHA 省 <code>8.00&times;</code> / <code>16.00&times;</code>（仍偏重）</td></tr>',
    '      <tr><td><strong>DeepSeek-V3 · MLA</strong> (BF16)</td><td><code>61&times;(512+64)&times;2</code></td><td class="num"><strong>70,272 B</strong><br>(68.6 KiB)</td><td class="num">0</td><td class="num">0.288 GB</td><td class="num"><strong>9.21 GB</strong><br>(8.58 GiB)</td><td>较 MHA 狂省 <strong><code>56.89&times;</code></strong>（<code>-98.24%</code>），同时保持 128 头表达力</td></tr>',
    '      <tr><td><strong>DeepSeek-V3 · FlashMLA</strong> (FP8)</td><td><code>61&times;656 B/层</code></td><td class="num"><strong>40,016 B</strong><br>(39.1 KiB)</td><td class="num">0</td><td class="num">0.164 GB</td><td class="num"><strong>5.24 GB</strong><br>(4.88 GiB)</td><td>较 MHA 压缩 <strong><code>99.90&times;</code></strong>（<code>-99.00%</code>），生产高并发标杆</td></tr>',
    '      <tr><td><strong>Qwen3-Next 80B · 3:1 GDN</strong></td><td>12 全注意 + 36 GDN</td><td class="num"><strong>24,576 B</strong><br>(24.0 KiB)</td><td class="num">37.75 MB<br>(36.0 MiB)</td><td class="num">0.138 GB</td><td class="num"><strong>3.26 GB</strong><br>(3.04 GiB)</td><td>75% 线性层 <code>O(1)</code> 常数状态，超长上下文近线性扩展</td></tr>',
    '      <tr><td><strong>Gemma 3 27B · 5:1 SWA</strong> (BF16)</td><td>10 全局 + 52 局部 (<code>W=1024</code>)</td><td class="num">81,920 B<br>(仅全局层)</td><td class="num">436.2 MB<br>(局部封顶)</td><td class="num">0.772 GB</td><td class="num"><strong>11.17 GB</strong><br>(10.41 GiB)</td><td>较 62 层全 GQA（<code>66.57 GB</code>）狂省 <strong><code>5.96&times;</code></strong>（<code>-83.2%</code>）</td></tr>',
    '      <tr><td><strong>Kimi Linear 48B · 3:1 KDA+MLA</strong></td><td>8 MLA + 24 KDA</td><td class="num"><strong>9,216 B</strong><br>(9.0 KiB)</td><td class="num">25.17 MB<br>(24.0 MiB)</td><td class="num">0.063 GB</td><td class="num"><strong>1.23 GB</strong><br>(1.15 GiB)</td><td>较 32L 纯 MLA（<code>4.83 GB</code>）再省 <strong><code>75%</code></strong>；1M TPOT 快 <strong><code>6.3&times;</code></strong></td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',
    '<p><strong>异构混合架构给推理引擎显存管理器带来的全新挑战（vLLM V1 Hybrid KV Cache Manager）：</strong>早期 PagedAttention 引擎默认一个根本假设——“模型全部 <code>L</code> 层的 KV 页形状完全相同，且生命周期都随序列单调增长到结束”。然而 2025–2026 年的 <strong>Gemma 3 5:1 SWA</strong>、<strong>Qwen3-Next 3:1 GDN</strong> 与 <strong>Kimi Linear 3:1 KDA</strong> 一举击碎了这一同质化假设！在同一模型内部，三类异构层对显存页的管理需求截然不同：（1）<strong>全局全注意力层</strong>需终身保留从第 <code>0</code> 到 <code>S</code> 全部逻辑页；（2）<strong>局部滑动窗口层（SWA，<code>W = 1,024</code>）</strong>在序列推进超过 <code>1,024</code> tokens 后，滑出窗口左侧的旧物理页必须立刻像环形缓冲区一样就地回收复用，否则 52 层局部页会把省下来的 <code>55.4 GB</code> 显存白白漏掉；（3）<strong>线性递归状态层（GDN / KDA）</strong>根本不存在“按 Token 增长的页表”，而是每条活跃请求占用一份固定大小的矩阵状态槽（<code>37.75 MB</code> 或 <code>25.17 MB</code>），且因其状态随新 Token 就地覆盖更新（In-Place Mutation），若要支持 Radix 前缀缓存，引擎必须按固定块边界（如每 <code>256</code> 或 <code>512</code> tokens）对递归状态打轻量快照（State Checkpoint），才能在多轮 Agent 命中历史前缀时实现零重算回滚！现代 vLLM V1 与 SGLang 均已引入<strong>分层组异构页池（Hybrid KV Page Groups）</strong>，将不同注意力类型的层映射为统一字节大小的逻辑页组，彻底消除异构层间的跨池显存碎片。</p>',

    '<h3 id="a3-kv-concurrency">2. 回到告警一：单卡并发精算与 16-Token 物理页对齐</h3>',
    '<p>直接复盘开篇告警一：在 <code>1&times; H200 (141 GB)</code> 上部署 Llama-3 70B FP8（权重 <code>70.55 GB</code>，留出 <code>14.45 GB</code> 框架激活缓冲，净可用 KV 显存 <code>56.00 GB</code>）。若 KV 保持 BF16（<code>327,680 B/tok</code>），按 PagedAttention 典型的 <code>16 tokens / block</code> 组织，每个物理页帧占 <code>16 &times; 327,680 B = 5.243 MB</code>（<code>5.00 MiB</code>），整张卡共可切分 <code>10,681</code> 个物理 KV 页。每条 <code>4,096</code> Token 请求需要 <code>256</code> 页 = <code>1.342 GB</code>（<code>1.25 GiB</code>），因此 40 条并发请求正好消耗 <code>53.69 GB</code>（<code>50.00 GiB</code>），理论最大并发 <code>B_max = floor(56.00 / 1.342) = 41</code>（计入 <code>&lt;4%</code> 尾块内碎片稳态约 <strong><code>40</code> 路</strong>）——远远摸不到 H200 的算力拐点 <code>B* = 206.1</code>！此时哪怕只把 KV Cache 从 BF16 切换为 <strong>FP8 KV（<code>163,840 B/tok</code>）</strong>，每页减半至 <code>2.621 MB</code>，稳态并发上限立刻翻倍至 <strong><code>~80</code> 路</strong>，把单卡算力利用率与吞吐硬生生推高近一倍。下方嵌入的 <strong>KV Cache 与最大批大小估算器（Calc 1）</strong>支持实时调整并发长度与精度，亲自测算你的集群并发边界：</p>',
    '<div class="lab-mount" data-lab="calc-1" data-mode="kv"></div>',

    '<h2 id="a3-memory-scheduling">三、核心显存管理与调度原语：从分页到前缀树复用</h2>',
    '<p>算清楚单卡能塞下多少物理 KV 页只是静态账本；真正决定在线推理集群能否把显存用到 <code>96%+</code> 且不发生长尾抖动的，是现代推理引擎赖以立身的四大核心原语。</p>',

    '<h3 id="a3-paged-continuous">1. PagedAttention（虚拟分页与 CoW）与 Continuous Batching</h3>',
    '<ul>',
    '  <li><strong>PagedAttention（vLLM，ACM SOSP 2023，<code>arXiv:2309.06180</code>）</strong>：直接引入操作系统虚拟内存分页范式，将每条请求的逻辑 KV 序列切分为固定大小（常见 <code>16</code> 或 <code>32</code> tokens）的逻辑块，通过一张极轻量的 <strong>Block Table（页表）</strong>动态映射到 HBM 中完全无需连续的物理页帧。这一创举彻底根除了两类致命浪费：（1）按 <code>max_model_len</code> 静态预分配造成的预留浪费；（2）变长请求退出后留下的外部显存空洞。整体 KV 显存碎片率从早期静态框架的 <strong><code>60–80%</code></strong> 暴跌至 <strong><code>&lt; 4%</code></strong>（仅剩每条序列最后一个未满页的期望半页内碎片），并天然支持基于引用计数的 <strong>Copy-on-Write（CoW，写时复制）</strong>——并行采样（<code>n &gt; 1</code>）、束搜索（Beam Search）以及多请求共享系统提示词只需在产生分叉的尾页才触发一次物理块拷贝。</li>',
    '  <li><strong>Continuous Batching（迭代级连续批处理，Orca，USENIX OSDI 2022）</strong>：彻底淘汰早期静态请求级批处理（整批必须傻等最长的那条请求吐完 <code>&lt;EOS&gt;</code>，短请求槽位全程空转浪费）。迭代级调度在<strong>每一次前向推理步（Iteration）结束后立即重新编排批次</strong>：刚生成结束符的请求当场退场并把物理 KV 页还给空闲池，等待队列中的新请求在下一毫秒无缝顶上空位，令 GPU 在请求长度服从重尾分布的真实线上流量中保持饱满负载。</li>',
    '</ul>',

    '<h3 id="a3-chunked-radix">2. Unified Chunked Prefill（Sarathi-Serve）与 RadixAttention 前缀树</h3>',
    '<ul>',
    '  <li><strong>Unified Chunked Prefill（统一分块预填充，Sarathi-Serve，OSDI 2024，<code>arXiv:2403.02310</code>）</strong>：精准破解开篇告警二的 <code>&gt;300 ms</code> 停顿危机。传统混部调度要么“Prefill 优先”冻结所有正在 Decode 的老用户，要么“Decode 优先”饿死新请求的 TTFT。Sarathi-Serve 将任意长度的 Prefill 切分成固定 <strong>Token 预算（Chunk Budget <code>C</code>，典型 <code>512–2,048</code> tokens）</strong> 的微块，与当前所有在途 Decode 请求的 <code>B_dec</code> 个单 Token 合并进同一个迭代步里一起跑前向！其双重红利极为惊人：第一，将单步最坏 ITL 严格封顶在 <code>T_step(C)</code> 以内，彻底消除百毫秒级生成停顿（Stall-Free）；第二，顺手借这 <code>C - B_dec</code> 个 Prefill Token 把原本带宽受限的 Decode 线性层算术强度直接推过 <code>B*</code>，白嫖了大量闲置的 Tensor Core 算力（业界称作“Piggybacking 搭便车”）。</li>',
    '  <li><strong>RadixAttention（LRU 基数前缀树，SGLang，NeurIPS 2024，<code>arXiv:2312.07104</code>）</strong>：在多轮对话、Few-shot 模板、Tree-of-Thought 与长程编码 Agent 中，请求结束释放 KV 槽位并不意味着这些昂贵的 Prefill 成果应该被立刻清零！SGLang 将保留在 HBM 中的已释放 KV 页组织成一棵 <strong>按 LRU 淘汰的压缩基数树（Radix Tree）</strong>（节点边存储 Token 序列片段，叶节点按最近使用时间挂在淘汰队列上）。新请求到达时沿树做最长公共前缀匹配（Longest Prefix Match）：命中节点引用计数 <code>+1</code> 锁定免淘汰，直接零拷贝、零计算跳过全部命中前缀的 Prefill！当物理页紧缺时，分配器仅从引用计数为 <code>0</code> 的树叶按 LRU 顺序安全逐出回收。注意 Radix 树对前缀要求<strong>逐 Token 字节级精确一致</strong>——任何提前插入动态时间戳或重排工具 JSON 键顺序的脏代码都会让前缀树分叉失效（成本暴涨 <code>5.83&times;</code>，详见 <a class="cross-link" href="#c2">C2</a>）。</li>',
    '</ul>',
    '<p><strong>物理块尺寸（<code>block_size = 16</code> vs <code>32</code> vs <code>64</code>）的隐蔽权衡与 vLLM 默认值跃迁：</strong>别小看配置文件里一行不起眼的 <code>--block-size</code>。块越小（如 <code>16</code> tokens），每条请求尾块的平均浪费（<code>block_size / 2 = 8</code> tokens）越低，且前缀缓存匹配的最小粒度越细；但块过小会让 Block Table 页表条目膨胀 <code>4&times;</code>，导致 PagedAttention 内核每读 16 个 Token 就要重新做一次随机页指针查址，在超长上下文下拖累 L2 缓存局部性与硬件 TMA 突发长度。反之，增大到 <strong><code>block_size = 64</code></strong>（正是 DeepSeek <strong>FlashMLA</strong> 在 Hopper/Blackwell 上强制对齐的黄金块尺寸！）能完美匹配 WGMMA/TMA 的 <code>64</code> 行矩阵分块，将注意力内核访存效率拉满，代价仅是每条序列多出平均 <code>24</code> tokens 的尾块内碎片——在 <code>4K–128K</code> 场景下微不足道（<code>&lt; 0.6%</code>）。正因如此，<strong>vLLM 从 <code>v0.34–v0.36.0</code>（<code>#63231</code>）起已正式将默认 <code>--block-size</code> 从 <code>16</code> 提升至 <code>64</code></strong>（仅 ROCm Paged Attention 仍保留 <code>16</code>），旧脚本中照搬的 <code>--block-size 16</code> 如无极短前缀硬需求应及时移除。</p>',
    '<p>将这四大原语串联进时间维度，下面这条六步执行时间线完整刻画了现代推理引擎单个前向迭代步（<code>Step t &rarr; Step t+1</code>）内部发生的全部精密协作：</p>',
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
    '    <div class="step-body">仅把本步新增/退场的增量 Diff 修补进 GPU 常驻批元数据缓冲，随即按对齐桶重放 Piecewise CUDA Graphs（线性/MLP/MoE）并动态发射 PagedAttention / FlashMLA，同时在 SGLang 模式下 CPU 已提前开始准备第 <code>t+1</code> 拍调度！</div>',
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
    '    <p>当在途并发请求同时变长、空闲物理 KV 页归零时，调度器必须抢占低优先级请求（通常是最晚入队的尾请求）释放页帧防死锁。早期 vLLM V0 提供 <code>SWAP</code>（通过 PCIe 换出至 CPU 主机内存、待显存充裕再换回）和 <code>RECOMPUTE</code>（直接丢弃 KV 页、退回等待队列在恢复时重新执行 Prefill）两条路径，而 <strong>vLLM V1 果断将 <code>RECOMPUTE</code> 设为默认且推荐的抢占策略</strong>。背后是一笔毫不含糊的物理带宽账：</p>',
    '    <p>对于一条 <strong><code>4,096</code> Token</strong> 的 Llama-3 70B BF16 请求，其 KV 体积为 <code>1.342 GB</code>。若走 PCIe Gen5 &times;16（有效带宽约 <code>50 GB/s</code>），一次完整的 <code>SWAP</code> 抢占必须支付<strong>“换出 + 换入”双向拷贝</strong>，仅纯传输耗时就高达 <code>2 &times; 1.342 / 50 =</code> <strong><code>53.7 ms</code></strong>，还要永久占用钉扎主机内存（Pinned Host RAM）、维护复杂的异步换出状态机与主机页碎片；而在 <code>TP = 8</code> 的 H100/H200 或单张 B200 上，直接把这 <code>4,096</code> Token 重新塞进 Chunked Prefill 的 FP8 算力流水里重算仅需约 <strong><code>~58 ms</code></strong>（对于 DeepSeek-V3 FlashMLA FP8，<code>4K</code> 仅 <code>163.9 MB</code>，重算更是廉价且零状态机复杂度！）。因此对于短中等上下文抢占，<code>RECOMPUTE</code> 综合代价完胜同步 <code>SWAP</code>；只有面向 <code>32K+</code> 多轮 Agent 返回前缀时，将驱逐彻底移出关键路径的<strong>异步写回式分层 KV 卸载（Offloading）</strong>才会以 <code>30&times;–44&times;</code> 优势彻底反杀（见第五节）！</p>',
    '  </div>',
    '</details>',

    '<h2 id="a3-engines">四、现代三大推理引擎架构深潜：vLLM v0.36 (MRV2) vs SGLang vs TensorRT-LLM</h2>',
    '<p>2025–2026 年生产级大模型推理引擎完成了代际重构：早期以单进程 Python 同步调度为核心的初代架构已经退出历史舞台，取而代之的是全面解耦主机调度与 GPU 计算的三大主力引擎——<strong>vLLM <code>v0.36.0</code>（V1 EngineCore + MRV2 唯一后端）</strong>、<strong>SGLang <code>v1.0.1</code>（Consortium + H200 1P1D 极致调优栈）</strong> 与 <strong>TensorRT-LLM（<code>v1.3.0</code> 稳定版 / <code>v1.4.0rc8</code> 纯 PyTorch 后端）</strong>。理解它们在进程模型、调度器数据结构与前缀管理上的深层差异，是生产架构选型与源码级排障的关键。</p>',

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

    '<h3 id="a3-vllm-v1">1. vLLM <code>v0.36.0</code>（V1 EngineCore + MRV2）：多进程隔离、破壁默认值与极简统一调度</h3>',
    '<p>2025 年初推倒重写确立的 <strong>vLLM V1</strong> 多进程架构（吞吐较 V0 提升最高 <strong><code>1.7&times;</code></strong>），在 2026 年 11–12 月的 <strong><code>v0.34.0 &rarr; v0.36.0</code>（2026-12-25/26，1,055 commits / 427 位贡献者，CUDA 13.2 / Python 3.14 / ROCm 10.1）</strong>中完成了向下一代运行时 <strong>MRV2</strong> 的关键跃迁——架构骨架与必须警惕的<strong>破坏性默认值变更</strong>如下：</p>',
    '<ol>',
    '  <li><strong>彻底多进程隔离 + Model Runner V1 正式退役（MRV2 为唯一 GPU 运行时）</strong>：HTTP 接入、请求校验、Tokenizer 与 Detokenizer 全部剥离到独立前端进程，通过零拷贝 <strong>ZMQ IPC</strong> 仅向 <code>EngineCore</code> 推送紧凑整数 ID 数组，并新增 Rust 前端 <strong><code>vllm-rs</code></strong> 原生支持 Anthropic <code>/v1/messages</code> 与 PD 分离转发；自 <code>v0.34–v0.36</code> 起 <strong>Model Runner V1 已被彻底移除（<code>#63373</code>）</strong>，CUDA 12.9 与 ROCm 7.2 镜像同步退役，<strong>MRV2</strong> 成为唯一 GPU 执行器。</li>',
    '  <li><strong>统一极简调度器接口 <code>{req_id: num_tokens}</code> 与持久化输入批</strong>：彻底抹除 Prefill/Decode 僵硬分支，每步仅输出 <strong><code>{req_id: num_tokens}</code></strong> 并在 GPU 侧常驻持久化批数组以增量 Diff 修补；同步标配默认 APC（<code>&lt;1%</code> 税）、Chunked Prefill、<code>RECOMPUTE</code> 抢占、Piecewise CUDA Graphs 与 <strong>fault-tolerant DP+EP 在线缩容（<code>#46370</code>）</strong>。</li>',
    '  <li><strong>三大必须更新运维脚本的破坏性默认值（<code>v0.34 &rarr; v0.36.0</code>）</strong>：① <strong>Extensible KV Cache 默认开启且 <code>--gpu-memory-utilization</code> 默认值改为 <code>1.0</code>（<code>#56492</code>）</strong>——引擎改为按实际预热后的剩余空闲显存动态划拨 KV（例如 MiniMax-M3 在 H200 上可容纳 KV 从 <code>433k &rarr; 672k</code> tokens），<strong>官方明确建议：除非多进程共享 GPU，否则应省略 <code>--gpu-memory-utilization</code></strong>；② <strong>默认 <code>--block-size</code> 从 <code>16 &rarr; 64</code>（<code>#63231</code></strong>，ROCm Paged Attn 保持 16）；③ Blackwell/Rubin 上默认启用 <strong><code>flashinfer_nvlink_one_sided</code> All2All</strong>（<code>+10.5%</code>，<code>#54268</code>）。</li>',
    '  <li><strong><code>v0.36.0</code> 前沿算子与低比特特性</strong>：Hopper SM90 首发 <strong>FlashAttention-4 原生 FP8-KV 注意力（<code>#63139</code>）</strong>；支持 <strong>NVFP4 全注意力 + FP8 SWA 混合 KV Cache（<code>#69031</code>）</strong>；新增 <strong><code>--attention-backend CAKE</code></strong>（FlashInfer Cake FMHA，<code>#71023</code>）；<strong>Humming WNA16 线性核全面取代旧版 <code>gptq_gemm</code> / <code>ExllamaLinearKernel</code></strong>（端到端提速 <strong><code>1.1–3.4&times;</code></strong>，<code>#69020/#73517</code>）；原生支持 <strong>Rubin <code>SM107</code> 独立构建（<code>#71444</code>）</strong>。</li>',
    '  <li><strong>极速冷启动、视频解码与原生 CRIU 检查点 API</strong>：新增 <strong>Fast Start 引擎间内存模型共享（<code>#73272</code>）</strong>、<strong><code>runai_streamer</code> 直达 GPU 流式加载（<code>#71321</code>）</strong>、<strong>PyNvVideoCodec 3.0 内存直解视频（<code>#74096</code>）</strong>，以及原生集成 <code>cuda-checkpoint</code> 的 <strong>CRIU HTTP API</strong>（<code>/checkpoint/prepare</code>、<code>/status</code>、<code>/restore</code>，<code>#62570</code>，详见 <a class="cross-link" href="#a7/a7-cold-start">A7 冷启动与无损热迁移</a>）。</li>',
    '</ol>',

    '<h3 id="a3-sglang">2. SGLang v1.0.1：零开销 1-Step-Ahead 调度、H200 1P1D 极致栈与联盟生态</h3>',
    '<p><strong>SGLang</strong> 在 2026 年 11 月由 LMSYS 联合 NVIDIA、AMD、Intel、Google、Meta、Thinking Machines Lab、Cloudflare、Modal 与 RadixArk 等 9 家创始成员成立 <strong>SGLang Consortium</strong>，并于 <strong>2026 年 12 月 4 日正式发布 v1.0.0（12 月 22 日更新至 v1.0.1）</strong>，从快速演进期迈入具备严格兼容性承诺的生产基线期，围绕“把 CPU 调度耗时彻底藏进 GPU 执行阴影里”和“极致前缀树复用”构建了完整栈：</p>',
    '<ul>',
    '  <li><strong>Zero-Overhead 1-Step-Ahead CPU 调度器 + Rust 路由栈 + v1.0.1 新特性</strong>：调度线程<strong>提前一拍（1-Step-Ahead）</strong>为第 <code>t+1</code> 步分配好页表槽位、做好 Radix 树查找并预写入 GPU 侧输入缓冲区，待第 <code>t</code> 步完成后在设备侧就地回填新 Token ID（Future Token Resolution）几乎零 CPU 停顿；v1.0 引入 Rust 编写的唯一官方路由器 <strong><code>sgl-router v0.1.0</code></strong>（取代已移除的 <code>sgl-model-gateway</code>）与实验性 Rust HTTP 前端（<code>sglang-server</code> + <code>sglang-processor</code>），要求 NVIDIA 端升级至 <strong>CUDA 13+</strong>；<strong>v1.0.1</strong> 进一步新增推理期免训练循环测试时扩展 <strong><code>--training-free-loop</code></strong>（<code>gpt-oss-20b</code> 在 AIME 2025 上 <strong><code>+7.6</code> 分</strong>）与在线量化 <strong><code>--quantization nvfp4_online</code></strong>（B300 提速 <strong><code>1.8&times;</code></strong>，显存 <code>51 &rarr; 19 GB</code>）。</li>',
    '  <li><strong>DeepSeek-V4.1-Flash H200 1P1D Part II 全栈深度压榨（2026-12-23）</strong>：LMSYS 实测将六项微架构与网络优化正交叠加——<strong>Tail Breakable CUDA Graphs</strong>（<code>+8.6–21.6%</code> E2E）、<strong>FP8 Decode Indexer + DSpark 键复用</strong>（打分核 <code>&minus;19.6%</code>）、<strong>Hopper MegaMoE</strong>（<code>+8.1–11.1%</code> E2E）、<strong>MegaMHC</strong>（<code>+3.1–4.4%</code> E2E）+ <strong>MegaGate</strong>、<strong>HiCache Linker 乐观预填充 + 双网卡并行前缀/后缀传输</strong>（双机 AgentX P50 TTFT <code>&minus;9.36%</code>）以及 <strong>MXFP4 E8M0 字节视图 EPLB</strong>（TTFT <code>&minus;9.3%</code>），最终将平均端到端延迟砍掉 <strong><code>21.05–24.12%</code></strong>（<code>c=32</code>、0.93 命中率下 <code>3,882 &rarr; 2,976 ms</code>）。</li>',
    '  <li><strong>Unified Radix Cache、HiSparse、SSD Expert Pack 与 Low-Latency Mode</strong>：v1.0 将混合线性/注意力模型统一进 <strong>Unified Radix Cache</strong>，新增稀疏注意力分层缓存 <strong>HiSparse</strong> 与消费级超显存 MoE 方案 <strong>SSD Expert Pack</strong>；平台插件横向延伸至 Google TPU（<code>SGLang-TorchTPU</code>）、AWS Trainium（<code>SGLang-Neuron</code>）、AMD（<code>sgl-amd-mono</code>）与 NVIDIA（<code>sgl-nvidia-mega</code>），并原生集成 Compressed FSM / XGrammar-2（<code>&lt; 40 &mu;s/tok</code>）与 DSpark / DFlash / EAGLE-4 投机解码（见 <a class="cross-link" href="#a4">A4</a>）。</li>',
    '</ul>',

    '<h3 id="a3-trtllm">3. TensorRT-LLM v1.3.0 / v1.4.0rc8：彻底退役静态引擎、纯 PyTorch 后端与 Rubin 原生压榨</h3>',
    '<p><strong>TensorRT-LLM（TRT-LLM）</strong>在 2026 年底完成了架构史上的关键断舍离：<strong>2026 年 11 月 20 日发布的最新稳定版 <code>v1.3.0</code> 正式彻底移除了旧版静态 TensorRT 引擎后端</strong>（<code>LLM(backend="tensorrt")</code> 直接抛出 <code>ValueError</code>，<code>trtllm-build</code>、旧版 C++ Executor、<code>TRTLLMSampler</code> 乃至 <code>tensorrt</code> pip 依赖均已退役），<strong>PyTorch 成为唯一执行后端</strong>，Hugging Face 权重直接免转换加载！进入 <strong><code>v1.4.0rc8</code>（2026-12-20，基于 CUDA 13.5 / PyTorch 2.15）</strong>后，引擎能力全面进阶：默认启用 <strong><code>KVCacheManagerV2</code></strong>（集成异步 NIXL 远端 I/O、<strong>Mooncake Store 链式模式（Chain Mode）</strong>与分数比特 <strong>2.5/3.5-bit TurboQuant</strong> 冷页 KV 压缩 + NoPE NVFP4 / RoPE 2FP4）、在线漂移感知动态专家均衡 <strong>HALO-R EPLB</strong>、<strong><code>checkpoint_io_policy=model_streamer</code></strong>（Run:ai）、<strong>基于 NIXL 的 E-P-D 图像编码器分离</strong>、实验性常驻检查点模式 <strong><code>--enable_checkpoint_mode</code>（<code>/checkpoint/*</code>）</strong>、NVFP4 QK 注意力 <strong>DeCo-Attention</strong>、Blackwell 融合 LM-Head argmax/Gumbel-Max，以及 <strong>Vera Rubin（<code>SM107</code>）uGPU 双裸片局部性域</strong>、DWDP、Helix 上下文并行与 Anthropic <code>/v1/messages</code> 接口，继续充当纯 NVIDIA 旗舰超节点的吞吐天花板。</p>',

    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr>',
    '        <th scope="col">深度工程维度</th>',
    '        <th scope="col">vLLM<br>(<code>v0.36.0</code> / MRV2)</th>',
    '        <th scope="col">SGLang<br>(<code>v1.0.1</code> / Consortium)</th>',
    '        <th scope="col">TensorRT-LLM<br>(<code>v1.3.0</code> / <code>v1.4.0rc8</code>)</th>',
    '      </tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>调度与主循环解耦</strong></td><td>多进程 <code>EngineCore</code> + <strong>MRV2 唯一后端</strong>（MRV1 移除）+ <code>{req_id: num_tokens}</code> + Rust <code>vllm-rs</code> (<code>/v1/messages</code>)</td><td><strong>Zero-Overhead 1-Step-Ahead</strong> + Rust <strong><code>sgl-router</code></strong> 与实验性 Rust <code>sglang-server</code></td><td><strong>纯 PyTorch 单一后端</strong>（CUDA 13.5 / PyTorch 2.15），直接加载 HF 权重 + <code>model_streamer</code> 流式加载</td></tr>',
    '      <tr><td><strong>KV 与前缀缓存体系</strong></td><td><strong>Extensible KV 默认 <code>1.0</code></strong> + <strong>默认 <code>block_size=64</code></strong> + SM90 FA-4 FP8-KV + NVFP4+FP8 混合 KV；接 LMCache / Mooncake / Dynamo</td><td><strong>Unified Radix Cache</strong> + <strong>HiCache Linker</strong>（乐观预填充 + 双网卡并发）+ <strong>HiSparse</strong> + <code>sgl-router</code></td><td><strong><code>KVCacheManagerV2</code></strong> + 异步 NIXL + <strong>Mooncake Chain Mode</strong> + <strong>2.5/3.5-bit TurboQuant</strong> 冷页压缩 + E-P-D NIXL</td></tr>',
    '      <tr><td><strong>图捕获与前沿加速</strong></td><td>Piecewise Graph + <code>--attention-backend CAKE</code> + <strong>Humming WNA16</strong> (<code>1.1–3.4&times;</code>) + <code>flashinfer_nvlink_one_sided</code> + 原生 CRIU HTTP API</td><td><strong>Tail Breakable CUDA Graphs</strong> + Hopper <strong>MegaMoE/MegaMHC</strong> (<code>&minus;21–24%</code> E2E) + <code>--training-free-loop</code> + <code>nvfp4_online</code></td><td><strong>HALO-R</strong> 动态 EPLB + <strong>DeCo-Attention</strong> + 融合 Blackwell LM-Head + <strong>Rubin uGPU</strong> + <code>--enable_checkpoint_mode</code></td></tr>',
    '      <tr><td><strong>生态定位与最佳场景</strong></td><td>最广多卡异构（NVIDIA SM107 / AMD ROCm 10.1 / TPU / Ascend）与新模型 Day-0 首日生态</td><td>9 厂联盟背书、多轮 Agent 前缀密集型、Wide-EP / H200 1P1D 与跨平台插件</td><td>纯 NVIDIA 旗舰超节点（GB200/GB300/Vera Rubin NVL72）NVFP4 极致压榨</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',
    '<p><strong>三大引擎在复杂生产负载（多模态、多租户 LoRA 与结构化输出）下的工程差异：</strong>除纯文本标准基准外，2026 年一线团队选型时还会重点考核三项高频复杂场景的内核成熟度：(1) <strong>多模态视觉编码与前缀缓存协同</strong>——在 vLLM V1 与 SGLang 中，图像/视频经 Vision Encoder 产生的视觉 Token 嵌入会被纳入统一的 <strong>Multi-modal Prefix Cache</strong> 哈希树（依据图像内容哈希而非仅文本 ID 索引），避免多轮视觉 Agent 对同一张截图反复重跑 ViT 编码器与语言层 Prefill，且 V1 的统一预算调度可将超长视觉嵌入自然纳入 Chunked Prefill 切块；(2) <strong>高并发多租户 LoRA 推理</strong>——当同一张 GPU 同时服务数十个不同客户的微调适配器时，三大引擎均依赖 <strong>SGMV / BGMV（Segmented / Batched Gather Matrix-Vector）</strong> 融合内核把同一批次内属于不同 LoRA 权重的隐藏状态一次性按组乘加，避免退化为逐请求的串行小 GEMM；(3) <strong>结构化约束解码（JSON Schema / 正则 / 函数调用）</strong>——早期引擎在 CPU 上逐 Token 扫描全词表构造合法掩码（耗时 <code>5–20 ms/tok</code>）直接拖垮整个批次，如今 vLLM V1、SGLang 与 TensorRT-LLM 均已深度集成 <strong>XGrammar / XGrammar-2</strong>（将上下文无关文法预先拆分为与栈无关的静态词表掩码与极小动态栈，单步掩码计算压缩至 <strong><code>&lt; 40 &mu;s/tok</code></strong> 且与 GPU 前向完全异步重叠，SGLang 更可叠加 <strong>Compressed FSM</strong> 对固定 JSON 键名实现多 Token 跳跃生成，详见 <a class="cross-link" href="#c1">C1</a>）。</p>',

    '<h2 id="a3-kv-offload">五、2025–2026 前沿支柱：四级分层 KV 卸载架构与 32K 回灌延迟账本</h2>',
    '<h3 id="a3-kv-tiers-detail">1. 四级存储金字塔、32K 回灌账本与严格前缀 vs CacheBlend 边界</h3>',
    '<p>当多轮编码 Agent、企业级长文档 RAG 与万亿级上下文记忆成为日常负载时，哪怕最顶级的单机 <code>8&times; H200</code>（<code>1.1 TB</code> HBM）也装不下数千个活跃用户的历史 KV Cache——如果全放任 HBM 的 LRU 淘汰掉，每次用户 5 分钟后回来追问，都要再付 <code>3.59–4.69 秒</code> 的重复 Prefill 算力！2025–2026 年，推理系统正式跨入了 <strong>KVCache-Centric（以 KV 缓存为中心）的分层存储架构时代</strong>：将冷热不一的 KV 页按访问热度在 <strong>GPU HBM（Tier 0）&rarr; 主机 DRAM（Tier 1）&rarr; 跨节点 RDMA 内存池（Tier 2）&rarr; 本地 NVMe SSD / 共享存储（Tier 3）</strong> 之间异步写回（Write-Behind Offload）与高速预取（Prefetch）。</p>',

    '<div class="formula-card">',
    '  <div class="formula-header">',
    '    <span>分层 KV 回灌延迟 vs Prefill 全量重算盈亏平衡公式</span>',
    '    <span class="formula-tag">HIERARCHICAL KV · A3</span>',
    '  </div>',
    '  <div class="formula-expr">' +
    'V_kv(S)        = S · KV_tok                          [前缀 KV 精确字节体积]\n' +
    'T_reload(tier) = α_ctrl + V_kv(S) / B_tier_eff       [单向回灌延迟；异步写回不占关键路径]\n' +
    'F_prefill(S)   = 2 · P_act · S + 2 · L · n_h · d_h · S²   [线性项 + 因果注意力二次方项]\n' +
    'T_recompute(S) = F_prefill(S) / (η_mfu · Π_dense)    [盈亏判定：T_reload &lt; T_recompute 即大赚!]' +
    '</div>',
    '  <dl class="formula-legend">',
    '    <div><dt>异步写回优势</dt><dd>Prefill 产出新 KV 后由后台 DMA/NIXL 通道异步镜像到 DRAM/RDMA 池，<strong>驱逐零延迟</strong>，命中回灌只付<strong>单向</strong> <code>T_reload</code>！</dd></div>',
    '    <div><dt>二次方放大</dt><dd>Prefill 注意力 FLOPs 按 <code>O(S²)</code> 增长而 KV 传输体积仅按 <code>O(S)</code> 线性增长——上下文越长，分层卸载的 TTFT 加速比越爆炸！</dd></div>',
    '  </dl>',
    '  <p class="formula-intuition"><strong>精准压阵算例（告警三复盘）：</strong>对 <strong><code>32K</code>（<code>32,768</code> tok）Llama-3 70B FP8 前缀</strong>，KV 体积精确为 <code>32,768 &times; 163,840 B =</code> <strong><code>5.37 GB</code>（<code>5.00 GiB</code>）</strong>；单张 H200 FP8（<code>1,979 T</code>，按 <code>65%</code> MFU 计）重算线性层（<code>4.624 PF</code>）需 <strong><code>3,594.5 ms</code></strong>，计入因果注意力（<code>1.407 PF</code>，合计 <code>6.031 PF</code>）全量重算需 <strong><code>4,688.6 ms</code></strong>（<code>60%</code> MFU 更达 <code>5,079.3 ms</code>）——相比之下，从 PCIe 5.0 主机 DRAM 拉回仅需 <strong><code>107.4 ms</code></strong>，提速高达 <strong><code>33.5&times;–43.7&times;</code></strong>！</p>',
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

    '<p>围绕这套四级存储金字塔，2025–2026 工业界形成了四套互补且正走向互操作的代表性分层 KV 系统：</p>',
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
    '      <tr><td><strong>Mooncake Store</strong><br><small>USENIX FAST 2025 Best Paper · <code>v0.3.14-pre-4</code></small></td><td>KVCache-Centric 集群级解耦存储池；<code>v0.3.14-pre-4</code> 新增 GB/Vera Rubin <strong>NVLink EGM 池化</strong>、vLLM 跨编码器多模态嵌入复用与 TRT-LLM <code>KVCMv2</code> 集成</td><td>自研 <strong>Transfer Engine</strong>（GPUDirect RDMA / NVMe-oF 零拷贝）+ <strong>NCCL Device API</strong> 驱动 EP <code>ElasticBuffer</code> + <strong>Ascend MemFabric UB Transport</strong></td><td>SGLang / vLLM / TRT-LLM / Moonshot 线上超大规模长文本与 PD 分离集群（见 <a class="cross-link" href="#a4">A4</a>）</td></tr>',
    '      <tr><td><strong>SGLang HiCache + HiSparse</strong><br><small>v1.0.1 (2026.12)</small></td><td>将 Unified Radix Cache 基数树从 GPU HBM 无缝延伸至 Host DRAM 与远端存储池，并扩展至稀疏注意力模型</td><td><strong>异步写回（Write-Through / Write-Back）+ 逐层流式预取</strong> + 零拷贝页布局转置消除 PCIe 零碎拷贝</td><td>SGLang v1.0 原生内建；高并发多轮 Agent 记忆与长会话保活</td></tr>',
    '      <tr><td><strong>NVIDIA Dynamo KVBM + NIXL</strong><br><small>Dynamo v1.8.0 · NIXL v1.6.0</small></td><td>企业级统一 KV 块管理器覆盖 G1 HBM / G2 Host / G3 SSD / G4 远端池；<strong>Dynamo Sidecar</strong> 现已 GA</td><td><strong>NIXL v1.6.0</strong> 封装 NVLink、GPUDirect RDMA、UCX（支持 <code>device_proxy=true</code>）、GDS、W3C <code>traceparent</code> 与 Redis/DOCA MEMOS（生产须升级 <code>&ge;1.6.0</code> 修复 <code>CVE-2026-67467</code>）</td><td>TensorRT-LLM / vLLM V1 / SGLang（含 Sidecar 零侵入接入）；配合 Smart Router 与 PD 分离</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',
    '<p><strong>解剖 Mooncake Store 与全局 Conductor 预测调度：为什么分层 KV 池必须和集群调度器一体化设计？</strong>仅仅把冷 KV 卸到跨节点 CPU DRAM 池里并不自动带来稳态高吞吐——如果集群网关盲目把大批突发长请求塞进已经过载的节点，节点会在 HBM 告急时疯狂驱逐热页、触发级联抢占重算（Thrashing），导致整群 Goodput 断崖崩盘。Mooncake（USENIX FAST 2025 Best Paper）的核心架构创新在于将<strong>全局 KVCache 分布式存储池（Mooncake Store）</strong>与<strong>全局预测调度器（Conductor）</strong>深度耦合：Conductor 实时掌握全集群每台机器的 HBM 水位、CPU DRAM/SSD 分片分布与预计 TTFT/TBT 队列负荷——当新请求到达时，它不仅评估“哪台节点能通过 GPUDirect RDMA / Transfer Engine 以最低跨机跳数拉回已有前缀块”，更会基于当前全局负载实施<strong>早期过载拒绝（Early Rejection）</strong>与<strong>预测性前缀预热</strong>：宁可在入口处按 SLO 预算果断拒绝或分流超出红线的极端突发流量，也绝不放任系统跌入“全部请求一起超时、算力全烧在无效重算上”的死循环。这种“存储池与调度器协同感知”的范式，已成为 2026 年超大规模长上下文推理集群的标准架构蓝本（并自然延伸至 <a class="cross-link" href="#a4">A4 PD 分离集群</a>）。</p>',

    '<p>下表汇总了 <code>32K</code> Llama-3 70B FP8 前缀（<code>5.37 GB</code> / <code>5.00 GiB</code>）在全部四个层级与 <code>1&times; H200 FP8</code>（<code>65%</code> MFU）全量重算的精确延迟与加速比账本，方便容量规划时直接查表：</p>',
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
    '<p><strong>进阶区分：前缀严格复用（HiCache / Radix Offload）vs 非前缀 RAG 块拼接（LMCache CacheBlend）的物理边界。</strong>多轮对话与自主 Agent 往往严格遵循“只增不改的单一前缀树”，直接复用 <code>0..K</code> 的前缀 KV 在数学上 100% 精确无损。但在企业级 RAG（检索增强生成）场景中，系统每次动态检索出 3–5 篇不同文档 <code>[Sys][Doc_A][Doc_C][Query]</code> 拼接进同一上下文——哪怕 <code>Doc_C</code> 昨天已经算过一遍 KV Cache，它在今天请求里的起始位置索引改变了，且必须关注排在它前面的 <code>Doc_A</code>！由此引出分层卸载领域的两大范式分工：</p>',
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
    '      <li><strong>破局机制</strong>：回灌时先按新绝对位置对 <code>K</code> 重新施加 RoPE 旋转修正，再在浅层快速筛出注意力分布偏差最大的 Top <strong><code>~15%</code></strong> 关键 Token（HKVD），仅对这 15% 的 Token 重新计算 KV 并复用其余 85%！</li>',
    '      <li><strong>工程权衡</strong>：在多文档组合 RAG 场景实现 <strong><code>3–5&times;</code></strong> TTFT 加速且精度逼近全重算，但需在上线前针对核心评测集做回归校验。</li>',
    '    </ul>',
    '  </div>',
    '</div>',

    '<details class="optional-deep deep-spec">',
    '  <summary>零拷贝页布局暗坑：为什么直接按层零散卸载 PagedAttention KV 会把 PCIe/RDMA 带宽打废？</summary>',
    '  <div class="optional-deep-body">',
    '    <p>在 PagedAttention 的常见 GPU 显存布局中，KV 张量常按 <code>[num_layers, 2, num_blocks, block_size, n_kv, d_h]</code> 分层存放。对于 Llama-3 70B（<code>L = 80</code> 层、<code>16</code> tok/块、FP8 精度），单层单个物理块仅占 <code>2 &times; 16 &times; 8 &times; 128 &times; 1 B =</code> <strong><code>32 KiB</code></strong>！如果卸载连接器天真地对每个块、每一层逐次发起 <code>cudaMemcpyAsync</code> 或小包 RDMA <code>Write</code>，拷贝一条 <code>32K</code> 前缀（<code>2,048</code> 块 &times; <code>80</code> 层）就会发射逾 <strong><code>163,840</code> 次</strong> 32 KiB 零碎传输，把 PCIe DMA 控制器与网卡门铃彻底打爆，有效带宽直接从 <code>50 GB/s</code> 暴跌到不足 <code>8 GB/s</code>！</p>',
    '    <p><strong>SGLang HiCache、LMCache 与 NVIDIA NIXL 的共同破局之道是“块聚合布局 + 分层流式流水”</strong>：在卸载前或于 GPU 上通过极轻量的融合核把连续 <code>K</code> 个逻辑页在层维聚合为 <code>2–16 MB</code> 的大块连续切片（Chunked Contiguous Slab），使每次 DMA/RDMA 事务长度跨过 <code>2 MB</code> 带宽饱和拐点；回灌时更可采用<strong>逐层流式重叠（Layer-wise Pipelining）</strong>——GPU 正在算第 <code>l</code> 层前向时，NIXL 同步把第 <code>l+1</code> 层的 KV 块经由独立拷贝流搬进 HBM，把回灌延迟进一步藏到计算阴影之下。</p>',
    '  </div>',
    '</details>',

    '<h3 id="a3-late2026-serving-ops">2. 2026 下半年推理前沿：主机 N-gram 异步预取、循环层槽展开与运维路由标准化</h3>',
    '<p>2026 年下半年至 12 月底，推理系统在“把非 HBM 内存与循环计算深度变成一等服务原语”和“把生产推理运维工程化/经济化”两条战线上同时取得标志性突破：</p>',
    '<div class="compare-grid">',
    '  <div class="compare-col" data-tone="ok">',
    '    <p class="compare-col-title">(a) 主机内存 N-gram 预取、循环层槽展开与单卡 1M NVFP4</p>',
    '    <ul>',
    '      <li><strong>Qwen4-35B-A3B（2026.12 vLLM Day-0 实测）</strong>：标称 <code>3B</code>、实测激活约 <strong><code>~3.8B</code></strong> 且原生多模态，与 DeepSeek Engram 条件记忆同源，将 <strong><code>20.5B</code>（标称 <code>20B</code>）参数的 PLE / N-gram 查表权重常驻主机 Pinned DRAM</strong>，利用输入 Token ID 确定性通过独立 <strong>CUDA Side Stream</strong> 异步预取所需嵌入；配合 <strong>3:1 Gated DeltaNet + QSA</strong> 混合注意力与原生 <strong>NVFP4 KV Cache</strong>，整段 <strong><code>1M</code> 上下文 KV 约占 <code>8 GiB</code></strong>（纯载荷 <code>5,760 B/tok &approx; 5.65 GiB</code>，见 <a class="cross-link" href="#labs/calc-1">Calc 1</a>），单张 <strong><code>1&times; B300</code></strong> 跑出 <strong><code>514 tok/s</code></strong>。</li>',
    '      <li><strong>GLM-5.4 循环模型槽展开与双库稀疏 MLA（2026-12-23 vLLM Day-0）</strong>：754B 总参 / ~32B 激活、1M 上下文的循环 MoE，检查点存 <code>78</code> 层却把中间 <code>28</code> 层循环跑两次（实算 <code>106</code> 层）。vLLM 将其展开为 <strong>106 个执行槽位</strong>——二次循环槽直接复用首次循环的权重与 EPLB（零重复加载），并通过<strong>512 维潜空间双库合并（<code>merge_attn_states</code>）</strong>同时关注首次循环的 <code>2048</code> 稀疏前缀库与自身仅 <code>128</code> Token 的局部滑动窗口，搭配 <strong><code>TP1 &times; PCP4 &times; DCP4</code></strong> Prefill 在 GB300 AgentX 上单会话达 <code>465 tok/s/user</code>、512 并发达 <strong><code>65.6K tok/s/GPU</code></strong>。</li>',
    '      <li><strong>DeepSeek-V4.1-Flash（890 B/tok 与 SWA 有界重放）+ MiniMax M4（MFlashKV）+ Sleep Mode v2</strong>：DeepSeek-V4.1-Flash 通过 CED + CSA2 跨层复用与 FP4 KV 将全局 HBM KV 压至仅 <strong><code>890 B/tok</code></strong>（<code>128K = 116.7 MB / 111.3 MiB</code>，<code>1M = 0.93 GB / 0.87 GiB</code>，详见 <a class="cross-link" href="#b1">B1</a>），同时 DeepInfer 与李博杰《深入理解 AI Infra》第 9 章针对局部 SWA + 投机解码回退给出有界重放严格下限 <code>w + b = 128 + 6 = 134</code>（实配 <strong><code>KEEP_TOKENS = 140</code></strong>），仅重放末段 128 Token 即可精准恢复前缀复用；MiniMax M4 以 <strong>MSA2 + MFlashKV</strong> 前瞻预取 SSD 冷 KV；<strong>vLLM Sleep Mode v2</strong> 休眠仅驻留 <code>~3 MiB/GPU</code>（<code>3–6 s</code> 休眠 / <code>4–7 s</code> 唤醒，见 <a class="cross-link" href="#b6">B6</a>）。</li>',
    '    </ul>',
    '  </div>',
    '  <div class="compare-col" data-tone="info">',
    '    <p class="compare-col-title">(b) 推理运维标准化、缓存钉死路由与防蒸馏防护</p>',
    '    <ul>',
    '      <li><strong>vLLM Recipes 版本化 Serving Profiles</strong>：用机器可读、绑定模型与硬件版本的声明式 Recipe 取代口口相传的 CLI 启动参数调优，并与 <strong>NVIDIA NIM</strong> 生产配置基线自动对齐，一键锁定最优并行度、量化格式与 Piecewise CUDA Graphs 策略。</li>',
    '      <li><strong>Cache-Pinned Model Routing（如 Anthropic Auto Router）</strong>：传统“逐轮大小模型路由”每切换一次模型就会把底层 Prefix/Radix KV 缓存打成 <code>0%</code>（触发 <code>5.83&times;</code> 输入账单暴涨）；生产级经济路由器改为<strong>首轮判型、整会话钉死模型</strong>，在模型成本档位与 <code>90%+</code> 前缀缓存命中率间取得最优平衡，直接压低 <a class="cross-link" href="#overview/token-economics-four-metrics">成功任务成本（Cost per Successful Task）</a>。</li>',
    '      <li><strong>前沿 API 防蒸馏与思维链防护</strong>：为阻断竞争对手通过批量自动化查询抽取长思维链（CoT）实施黑盒模型蒸馏，前沿推理网关普遍在服务层叠加异常查询指纹检测、思维链摘要化/密码学签名封装（见 <a class="cross-link" href="#c1">C1</a> <code>signature</code> / <code>encrypted_content</code>）与动态限流水印防护。</li>',
    '    </ul>',
    '  </div>',
    '</div>',

    '<h2 id="a3-scheduler-code">六、核心机制骨架：vLLM V1 统一预算调度器与生产分层卸载配置</h2>',
    '<p>以下两标签页把本章全部核心机制浓缩成可直接复用的工程蓝本：（1）遵循 <strong>vLLM V1 统一预算字典 <code>{req_id: num_tokens}</code></strong> 思想的完整调度器核心（集成 Radix 树最长前缀匹配、CoW 引用计数、Decode 优先护航与尾请求 <code>RECOMPUTE</code> 抢占、Chunked Prefill 预算填满及异步分层卸载钩子）；（2）生产环境下 <strong>vLLM V1 + LMCache</strong>、<strong>SGLang + HiCache</strong> 以及 <strong>NVIDIA Dynamo KVBM + NIXL</strong> 的真实启动命令与配置模板：</p>',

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
    '<p><strong>生产配置逐项解码（避开部署期四大高频暗雷）：</strong>仔细对照上面标签页 2（<code>serving_offload_stack.sh</code>）里的关键参数，每一项背后都对应着硬核的物理约束：(1) <strong><code>--max-num-batched-tokens 2048</code> / <code>--chunked-prefill-size 2048</code></strong> 直接锁定了单步混合迭代的预算上限 <code>C</code>——在交互式在线集群中若盲目调大到 <code>16,384</code>，一旦遭遇长 Prompt，单步耗时会被瞬间拉长至数百毫秒，彻底抵消 Chunked Prefill 保护 ITL 的初衷；(2) <strong>显存水位参数代际差异</strong>——在 <strong>vLLM <code>v0.34–v0.36.0</code></strong> 中，<strong>Extensible KV Cache 默认开启且 <code>--gpu-memory-utilization</code> 默认为 <code>1.0</code></strong>（预热后按真实剩余空闲显存动态扩容，独占卡官方建议直接省略该标志，仅多进程共卡时才显式下调）；而在 SGLang 中仍需通过 <strong><code>--mem-fraction-static 0.86</code></strong> 为 Piecewise CUDA Graph 共享池、NCCL 缓冲与前向激活留足 <code>12–14%</code> 安全余量，盲目推高至 <code>0.95+</code> 易在并发峰时 OOM；(3) SGLang HiCache 中的 <strong><code>--hicache-write-policy write_through_selective</code></strong> 极其关键——如果把每一条一次性短请求的 KV 都无脑同步刷向 Host DRAM，会把 PCIe 5.0 写入通道打满并与正常回灌流量互抢带宽，开启选择性写回仅对重复命中或超过长度阈值的长前缀执行后台镜像；(4) Dynamo KVBM 中的 <strong><code>pinned: true</code> 与 <code>gds: true</code>（GPUDirect Storage）</strong> 分别确保 Tier 2 主机内存免受 OS 页交换干扰、以及 Tier 3 本地 NVMe SSD 绕过内核态页缓存直达 GPU HBM，把 <code>12 GB/s</code> 级别的 Gen5 盘带宽真正兑现到线上。</p>',

    '<h2 id="a3-runbook">七、线上排障 Runbook：KV 爆满、长尾 ITL 尖峰与前缀缓存失配定位</h2>',
    '<p>当推理服务出现 TTFT 飙升、ITL 周期性卡顿、前缀缓存命中率断崖下跌或抢占抖动时，直接对照下列值班排障表定位止损：</p>',

    '<div class="runbook-box">',
    '  <p class="runbook-title">ON-CALL RUNBOOK · 在线推理引擎显存、调度与分层 KV 排障矩阵</p>',
    '  <div class="data-table-wrap">',
    '    <table class="data-table runbook-table">',
    '      <thead>',
    '        <tr><th scope="col">线上症状</th><th scope="col">第一定位信号</th><th scope="col">底层根因</th><th scope="col">止损与修复动作</th></tr>',
    '      </thead>',
    '      <tbody>',
    '        <tr><td><strong>ITL 周期性飙升至 200–500 ms</strong></td><td>监控出现 Prefill 批与 Decode 批交替尖峰，无 Chunked 切分日志</td><td>未开启 Chunked Prefill 或 <code>max_num_batched_tokens</code> 设得过大（如 <code>&gt; 8192</code>），长 Prompt 独占 GPU</td><td>强制开启 Chunked Prefill，将预算 <code>C</code> 回调至 <code>1,024–2,048</code>；极端长文场景迁移至 <a class="cross-link" href="#a4">A4 PD 分离</a></td></tr>',
    '        <tr><td><strong>并发未达预期即频繁触发 Preemption 重算</strong></td><td><code>vllm:num_preemptions_total</code> 持续攀升，<code>gpu_cache_usage_perc</code> 长期顶死 <code>99%</code></td><td>BF16 KV 体积过大、<code>max_num_seqs</code> 超出显存物理 <code>B_max</code>，或突发长输出耗尽空闲页</td><td>切换 <strong>FP8 KV Cache</strong>（容量翻倍）、按实测 <code>S_p95</code> 下调 <code>max_num_seqs</code>，并接入 HiCache/LMCache 卸载</td></tr>',
    '        <tr><td><strong>多轮 Agent 前缀缓存命中率突然归零</strong></td><td><code>prefix_cache_hit_rate</code> 从 <code>&gt;85%</code> 暴跌至 <code>&lt;5%</code>，Prefill GPU 占用飙升 <code>10&times;+</code></td><td>应用层在 System Prompt 头部塞入动态时间戳/随机 UUID，或轮询 LB 将同会话打散到不同节点</td><td>冻结前缀尾部之前全部字节（详见 <a class="cross-link" href="#c2">C2</a>），并在网关启用 <strong>Cache-Aware / 会话亲和路由</strong></td></tr>',
    '        <tr><td><strong>开启分层 KV Offload 后回灌反而拖慢 TTFT</strong></td><td>PCIe/NIC 吞吐仅 <code>5–10 GB/s</code>，大量小包 DMA 与主计算流争抢带宽</td><td>按单层单页（<code>32 KiB</code>）零碎同步拷贝，或短上下文（<code>&lt; 4K</code>）强行卸载开销反超重算</td><td>启用 <strong><code>chunk_size &ge; 256</code> 块聚合 + NIXL 异步写回</strong>，并仅对 <code>&ge; 8K–16K</code> 长前缀开启分层卸载</td></tr>',
    '        <tr><td><strong>GPU 利用率锯齿抖动，吞吐比压测低 30%</strong></td><td><code>nsys</code> 显示两步之间存在 <code>3–8 ms</code> CPU 空白缝隙</td><td>使用旧版单进程同步调度、Tokenizer 阻塞主线程，或未启用 Piecewise CUDA Graphs</td><td>升级 <strong>vLLM V1</strong>（多进程 <code>EngineCore</code>）或 <strong>SGLang v1.0 零开销 1-Step-Ahead 调度器</strong></td></tr>',
    '        <tr><td><strong>安全红线 · NVIDIA Dynamo <code>0–1.5.9</code> 暴露网络端口</strong></td><td>检查 <code>dynamo --version</code> 及 Linux 控制面监听地址是否对非受信任网络可达</td><td><strong><code>CVE-2026-67467</code>（CVSS 9.8 Critical，2026-12-22 披露）</strong>：未认证网络反序列化（CWE-502）可致 RCE</td><td>立即隔离未认证入站流量，并强制升级至 <strong>Dynamo <code>&ge;1.6.0</code>（推荐 <code>v1.8.0</code> + <code>NIXL v1.6.0</code>）</strong></td></tr>',
    '      </tbody>',
    '    </table>',
    '  </div>',
    '</div>',

    '<details class="optional-deep deep-runbook">',
    '  <summary>实战排障细节：如何在 5 分钟内区分“模型算力吃满”与“前缀路由打散引发的虚假过载”？</summary>',
    '  <div class="optional-deep-body">',
    '    <p>当多副本集群在高峰期集体触发 TTFT 告警且 GPU 算力利用率（<code>DCGM_FI_PROF_PIPE_TENSOR_ACTIVE</code>）全部飙到 <code>85%+</code> 时，值班工程师很容易误判为“业务流量暴涨、必须紧急扩容买卡”。此时务必先拉出两条核心指标交叉对照：<strong>平均单请求实际计算的新 Prefill Token 数</strong>与<strong>全局前缀缓存命中率（<code>prefix_cache_hit_rate</code>）</strong>。</p>',
    '    <p>如果接入层总 QPS 和平均 Prompt 总长度均无显著变化，但 <code>prefix_cache_hit_rate</code> 从平日的 <code>88%</code> 跌到了 <code>12%</code>，就意味着每个请求实际需要重算的 Prefill Token 量一夜之间膨胀了 <strong><code>7.3&times;</code></strong>（<code>88% / 12%</code>）——整群 GPU 正在拼命做重复无用功！立刻核查两处：（1）是否刚上线了新的 Nginx/Envoy 轮询策略覆盖了原本的 Prefix-Aware 路由；（2）上游 Agent 框架是否刚刚在 System Prompt 首行新增了动态字段。修复路由或提示词模板往往 10 分钟就能把集群算力瞬间释放回 <code>20%</code>，省下数十万美元的盲目扩容费用。</p>',
    '  </div>',
    '</details>',

    '<h2 id="a3-pitfalls">八、谬误与陷阱（Fallacies &amp; Pitfalls）</h2>',
    '<div class="pitfall-box">',
    '  <p class="callout-title">推理引擎与 KV 显存管理五大高频工程误区（以精确账本证伪）</p>',
    '  <ul>',
    '    <li><strong>误区 1：“把 <code>max_num_seqs</code> 拉到最大，在线服务的整体体验就会越好。”</strong> 证伪：加大批大小能提升裸吞吐，但当并发冲破显存安全边界引发频繁 <code>RECOMPUTE</code> 抢占，或跨过饱和拐点 <code>B*</code> 后，单用户 ITL 会陡峭恶化。生产调优必须盯紧满足 TTFT 与 TPOT/ITL 红线的 <strong>Goodput（达标有效吞吐）</strong>。</li>',
    '    <li><strong>误区 2：“只要引擎打开了 Prefix Caching，多轮 Agent 自动就能省钱提速。”</strong> 证伪：RadixAttention 依赖<strong>从第 0 个 Token 开始的逐字节严格一致</strong>。头部塞一行动态时间戳、改变工具定义顺序，或者在多副本前使用无状态轮询负载均衡，都会让缓存命中率瞬间归零。</li>',
    '    <li><strong>误区 3：“单卡显存很大，直接按 <code>max_model_len = 128K</code> 静态预分配连续 KV 省去页表查询更快。”</strong> 证伪：线上请求长度服从极端重尾分布，静态预分配会浪费 <code>60–80%</code> 显存，令并发上限直接腰斩数倍；PagedAttention 的页表查址开销不足 <code>1%</code>，却将显存碎片压到 <code>&lt; 4%</code>。</li>',
    '    <li><strong>误区 4：“开了 Chunked Prefill 就彻底根除了 Prefill 和 Decode 的一切互相干扰。”</strong> 证伪：Chunked Prefill 确实把单步 ITL 尖峰压进了 <code>T_step(C)</code>，但在混部模式下，持续涌入的万字长 Prompt 仍会霸占每步 80%+ 的 Token 预算并强迫 Decode 和 Prefill 共用同一套并行拓扑——这也是超大规模集群必须在 <a class="cross-link" href="#a4">A4</a> 迈向 <strong>PD 分离（Prefill-Decode Disaggregation）</strong>的物理根源。</li>',
    '    <li><strong>误区 5：“无论上下文多短，只要启用了 CPU/SSD KV 卸载就能大幅降低首字延迟。”</strong> 证伪：对于 <code>4K</code> 短上下文（如 Llama-3 70B BF16 <code>1.342 GB</code>），PCIe 双向换入换出需 <code>53.7 ms</code>，几乎与多卡 Chunked Prefill 重算打平且额外引入总线竞争；分层卸载的真正杀手锏在于 <strong><code>16K–128K+</code> 长前缀异步写回 + 单向回灌</strong>（32K FP8 <code>107–119 ms</code> vs 重算 <code>3,594.5–4,688.6 ms</code>，加速 <code>30&times;–44&times;</code>）。</li>',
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
    '        <tr><td><strong>架构级 KV 压缩 (128K)</strong></td><td>Llama-70B BF16 <code>42.95 GB</code> &rarr; Gemma 5:1 SWA <code>11.17 GB</code> &rarr; FlashMLA FP8 <code>5.24 GB</code> &rarr; Kimi KDA <code>1.23 GB</code></td><td>按数量级抬升单机并发天花板 <code>B_max</code></td></tr>',
    '        <tr><td><strong>Paged + Chunked + Radix</strong></td><td>碎片 <code>60–80% &rarr; &lt;4%</code>；预算 <code>C = 512–2,048</code>；最长前缀零拷贝匹配</td><td>消除显存碎片、百毫秒 ITL 停顿与重复 Prefill</td></tr>',
    '        <tr><td><strong>vLLM v0.36 vs SGLang vs TRT-LLM</strong></td><td>vLLM <code>v0.36.0</code> (MRV2 / Extensible KV <code>1.0</code> / <code>block_size=64</code> / CAKE / Humming)；SGLang <code>v1.0.1</code> (H200 1P1D <code>&minus;21–24%</code> E2E)；TRT-LLM <code>v1.4.0rc8</code> (TurboQuant / HALO-R)</td><td>彻底掩盖主机 CPU 调度延迟、刷新默认显存/块尺寸并压榨多代 GPU 极限</td></tr>',
    '        <tr><td><strong>四级分层 KV 回灌 (32K FP8)</strong></td><td><code>5.37 GB</code>：PCIe5 <code>107.4 ms</code> / 400G IB <code>119.3 ms</code> / NVMe <code>447.4 ms</code> vs 重算 <code>3.59–4.69 s</code>（Mooncake <code>v0.3.14-pre-4</code> 增 NVLink EGM + NCCL Device API）</td><td>以 <code>30&times;–44&times;</code> TTFT 加速盘活多轮长程 Agent 记忆</td></tr>',
    '      </tbody>',
    '    </table>',
    '  </div>',
    '</div>',

    '<div class="chapter-summary">',
    '  <h3 id="a3-summary">2. 本章小结</h3>',
    '  <ul>',
    '    <li>LLM 推理在物理上由算力受限的 <strong>Prefill（TTFT）</strong>与带宽受限的 <strong>Decode（TPOT/ITL）</strong>拼装而成；随着硬件演进至 GB300 与 Vera Rubin NVFP4，饱和批阈值 <code>B*</code> 跃升至 <code>456–527</code>，把更高并发装进有限 HBM 成为推理系统设计的头号命题。</li>',
    '    <li>模型注意力架构直接决定显存天花板：从 GQA 到 DeepSeek FlashMLA FP8（<code>40,016 B/tok</code>，<code>99.90&times;</code> 压缩）、Gemma 3 5:1 SWA（<code>11.17 GB</code> @ 128K）再到 Qwen3-Next 3:1 GDN 与 Kimi Linear 3:1 KDA+MLA（<code>1.23 GB</code> @ 128K、1M TPOT 快 <code>6.3&times;</code>），架构创新与系统调度深度共生。</li>',
    '    <li>以 PagedAttention、Continuous Batching、Chunked Prefill 与 RadixAttention 为内核，叠加 <strong>vLLM <code>v0.36.0</code>（MRV2 / Extensible KV <code>1.0</code> / <code>block_size=64</code> / CAKE / Humming）/ SGLang <code>v1.0.1</code>（H200 1P1D Part II）/ TensorRT-LLM <code>v1.4.0rc8</code>（TurboQuant / HALO-R）</strong> 及 <strong>LMCache / Mooncake <code>v0.3.14-pre-4</code> / HiCache / Dynamo v1.8.0 + NIXL v1.6.0</strong> 四级分层卸载，现代推理栈已构建出完整的单机与跨池加速底座——下一章 <a class="cross-link" href="#a4">A4 集群级服务优化</a> 将进一步迈向 PD 分离、Wide-EP、投机解码与低比特量化。</li>',
    '  </ul>',
    '</div>',

    '<h3 id="a3-questions">3. 思考题</h3>',
    '<div class="thought-questions">',
    '  <ol>',
    '    <li><span class="badge-diff">★☆☆</span> 在单张 H200 SXM（<code>141 GB</code> HBM3e）上部署 FP8 权重（<code>70.55 GB</code>）的 Llama-3 70B，预留 <code>14.45 GB</code> 给框架与激活，净余 <code>56.00 GB</code> 供 KV Cache。对比 BF16 KV（<code>327,680 B/tok</code>）、FP8 KV（<code>163,840 B/tok</code>）与 NVFP4 KV（<code>92,160 B/tok</code>）三种配置下，平均 <code>4,096</code> Token 并发请求的理论最大并发数 <code>B_max</code> 分别是多少？哪一种配置能把并发推过 H200 的算力拐点 <code>B* = 206.1</code>？',
    '      <details><summary>展开参考思路</summary><p>每条 <code>4,096</code> Token 请求体积分别为：BF16 <code>1.342 GB</code>（<code>56 / 1.342 = 41</code> 路，计尾碎片稳态 ~<code>40</code> 路）；FP8 <code>0.671 GB</code>（<code>56 / 0.671 = 83</code> 路，稳态 ~<code>80</code> 路）；NVFP4 <code>0.377 GB</code>（<code>56 / 0.377 = 148</code> 路，稳态 ~<code>142</code> 路）。可见在单张 H200 上，哪怕用上 NVFP4 KV，<code>4K</code> 上下文下的最大并发 <code>148</code> 仍低于算力拐点 <code>206.1</code>——想跨入算力区，要么缩短上下文，要么借助 RadixAttention 大比例前缀共享把物理页占用打折，或者改用 MLA / 混合线性注意力架构！</p></details>',
    '    </li>',
    '    <li><span class="badge-diff">★★☆</span> 为什么在 H100/H200 上把权重从 BF16 切到 FP8 时饱和批阈值 <code>B*</code> 保持不变（<code>295.4</code> / <code>206.1</code>），而到了 <strong>Vera Rubin NVL72</strong> 上，从 BF16 切到 FP8 时 <code>B*</code> 却从 <code>208.3</code> 猛跳至 <code>455.7</code>（翻了 <code>2.19&times;</code>）？',
    '      <details><summary>展开参考思路</summary><p>代入公式 <code>B* = (&Pi;_dense / &beta;) &middot; (b_w / 2)</code>，可见 <code>B* &prop; &Pi;_dense &middot; b_w</code>。在 H100/H200 上，FP8 稠密算力恰好是 BF16 的 <code>2.00&times;</code>（<code>1,979 / 989.5</code>），而字节宽 <code>b_w</code> 减半为 <code>0.5&times;</code>，乘积 <code>2.00 &times; 0.5 = 1.00</code> 精确抵消；但在 Vera Rubin 上，BF16 稠密峰值为 <code>4,000 T</code>，FP8 稠密峰值高达 <code>17,500 T</code>（高达 BF16 的 <strong><code>4.375&times;</code></strong>！），乘以位宽折半 <code>0.5</code> 后净增 <code>4.375 &times; 0.5 = 2.1875&times;</code>，因此 <code>208.3 &times; 2.1875 = 455.7</code>！这说明在 Rubin 上跑 FP8/NVFP4 推理时，调度器需要比 BF16 高出两倍以上的有效并发批才能榨干 Tensor Core。</p></details>',
    '    </li>',
    '    <li><span class="badge-diff">★★☆</span> 某多轮代码助手在单张 H200 FP8 上服务平均 <code>32K</code> 共享仓库前缀（Llama-3 70B FP8 KV = <code>5.37 GB</code>），现有两种离线冷存方案：本地 NVMe Gen5（<code>12 GB/s</code>）与跨节点 400G IB RDMA 池（<code>45 GB/s</code>）。如果业务要求 <code>TTFT &le; 250 ms</code>，两种方案能否达标？如果把模型换成 DeepSeek-V3 FlashMLA FP8（<code>40,016 B/tok</code>），32K 前缀的 NVMe 回灌延迟又会降到多少毫秒？',
    '      <details><summary>展开参考思路</summary><p>对于 Llama-3 70B FP8（<code>5.37 GB</code>）：400G IB RDMA 单向回灌仅 <code>119.3 ms &lt; 250 ms</code>（轻松达标，较全量重算 <code>4.69 s</code> 提速 <code>39.3&times;</code>），而本地 NVMe Gen5 需 <code>447.4 ms &gt; 250 ms</code>（超时不达标）。但若模型升级为 <strong>DeepSeek-V3 FlashMLA FP8</strong>（<code>40,016 B/tok</code>），<code>32,768</code> tokens 前缀体积骤降至仅 <code>32,768 &times; 40,016 B = 1.311 GB</code>（仅为 Llama-70B FP8 的 <code>1/4.1</code>！），哪怕只用本地 NVMe Gen5 回灌也只需 <code>1.311 / 12 =</code> <strong><code>109.3 ms</code></strong>，不仅轻松压进 <code>250 ms</code> 红线，还把集群对昂贵 RDMA 内存池的依赖大幅削弱！</p></details>',
    '    </li>',
    '    <li><span class="badge-diff">★★★</span> 你的团队经营一套多租户企业 RAG 与 Agent 平台，8 个推理副本共享一组 <code>12K</code> 系统模板，但不同租户各有 <code>20K–64K</code> 私有文档库。请结合 <strong>vLLM V1 / SGLang + Cache-Aware LB + 分层 KV 卸载（LMCache / Mooncake / Dynamo KVBM）</strong>，设计一套从接入层路由到 HBM/DRAM/RDMA 淘汰策略的端到端缓存架构，避免高并发下的热点雪崩与跨租户侧信道泄露。',
    '      <details><summary>展开参考思路</summary><p>四层闭环架构：(1) <strong>接入层前缀亲和 + 负载加权路由</strong>（参考 SGLang Cache-Aware LB / Dynamo Smart Router）：依据“租户 ID + 文档前缀哈希”将请求定向到已有热前缀的副本，同时设队列深度阈值防单副本热点打爆；(2) <strong>节点内 Radix/APC 热保护</strong>：将公共 <code>12K</code> 系统模板 pinned 在 HBM 高优先级区，租户私有 <code>20K–64K</code> 文档在 Prefill 完成后经 NIXL/HiCache 异步写回主机 DRAM 与跨机 RDMA 池；(3) <strong>跨副本共享与故障切换</strong>：当主亲和副本过载时，溢出路由把请求发往空闲副本，后者通过 400G IB RDMA 从共享 KV 池在 <code>~120 ms</code> 内拉回 KV，无需重算 <code>4 秒</code> Prefill；(4) <strong>租户隔离红线</strong>：Radix 树与远端 KV 池的块哈希键必须强制混入 <code>tenant_id</code> 盐值（<code>hash(tenant_id, token_block)</code>），彻底阻断跨租户通过 TTFT 耗时差异探测他人私有文档的时序侧信道攻击（安全纵深详见 <a class="cross-link" href="#c6">C6</a>）。</p></details>',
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
    '  <li><span class="ref-venue">LMSYS 2024–Dec 2026</span> <strong>Lianmin Zheng et al. / SGLang Consortium</strong>. <em>SGLang &amp; RadixAttention</em> (<a href="https://arxiv.org/abs/2312.07104" target="_blank" rel="noopener noreferrer">arXiv:2312.07104</a>), <em>SGLang Consortium</em> (<a href="https://www.lmsys.org/blog/2026-11-12-sglang-consortium/" target="_blank" rel="noopener noreferrer">Nov 2026</a>), <em>SGLang v1.0 &amp; v1.0.1</em> (<a href="https://www.lmsys.org/blog/2026-12-04-sglang-v1/" target="_blank" rel="noopener noreferrer">Dec 4</a> · <a href="https://github.com/sgl-project/sglang/releases/tag/v1.0.1" target="_blank" rel="noopener noreferrer">v1.0.1</a>) &amp; <em>DeepSeek-V4.1-Flash H200 1P1D Part II (&minus;21–24% E2E)</em> (<a href="https://www.lmsys.org/blog/2026-12-23-deepseek-v41-flash-h200-1p1d" target="_blank" rel="noopener noreferrer">Dec 23 Blog</a>).</li>',
    '  <li><span class="ref-venue">NVIDIA Nov–Dec 2026</span> <strong>NVIDIA TensorRT-LLM</strong>. <em>TensorRT-LLM <code>v1.3.0</code> &amp; <code>v1.4.0rc8</code> (Dec 20)</em>（纯 PyTorch 唯一后端、<code>KVCacheManagerV2</code> + 2.5/3.5-bit TurboQuant + HALO-R + Mooncake Chain Mode + E-P-D NIXL + DeCo-Attention + Rubin uGPU）. <a href="https://github.com/NVIDIA/TensorRT-LLM/releases" target="_blank" rel="noopener noreferrer">TRT-LLM GitHub Releases</a> · <a href="https://nvidia.github.io/TensorRT-LLM/release-notes.html" target="_blank" rel="noopener noreferrer">Release Notes</a></li>',
    '  <li><span class="ref-venue">USENIX FAST 2025 · Dec 2026</span> <strong>Ruoyu Qin et al. (Moonshot AI)</strong>. <em>Mooncake: A KVCache-centric Disaggregated Architecture for LLM Serving</em> &amp; <em><code>v0.3.14-pre-4</code> (NVLink EGM, NCCL Device API EP, Ascend MemFabric UB)</em>. <a href="https://arxiv.org/abs/2407.00079" target="_blank" rel="noopener noreferrer">arXiv:2407.00079</a> · <a href="https://github.com/kvcache-ai/Mooncake/releases" target="_blank" rel="noopener noreferrer">Mooncake Releases</a></li>',
    '  <li><span class="ref-venue">NVIDIA Dec 2026</span> <strong>NVIDIA Dynamo &amp; NIXL</strong>. <em>Dynamo v1.8.0 (Sidecar GA)</em> (<a href="https://github.com/ai-dynamo/dynamo/releases/tag/v1.8.0" target="_blank" rel="noopener noreferrer">v1.8.0 Release</a> · <a href="https://developer.nvidia.com/blog/run-any-inference-engine-in-its-own-container-with-a-more-modular-dynamo/" target="_blank" rel="noopener noreferrer">Dec 18 Modular Dynamo Blog</a>) · <em>NIXL v1.6.0</em> (<a href="https://github.com/ai-dynamo/nixl/releases/tag/v1.6.0" target="_blank" rel="noopener noreferrer">v1.6.0 Release</a>) · <em>CVE-2026-67467 (CVSS 9.8, patched &ge;1.6.0)</em> (<a href="https://www.ionix.io/threat-center/cve-2026-67467/" target="_blank" rel="noopener noreferrer">Advisory</a>).</li>',
    '  <li><span class="ref-venue">LMCache Sep 2025</span> <strong>LMCache &amp; NVIDIA Dynamo</strong>. <em>NVIDIA Dynamo + LMCache: Accelerating the Future of LLM Inference</em>（Prefill-Once Reuse-Everywhere 与跨级 KV 卸载实战）. <a href="https://blog.lmcache.ai/en/2025/09/07/nvidia-dynamo-lmcache-accelerating-the-future-of-llm-inference/" target="_blank" rel="noopener noreferrer">LMCache 官方技术博客</a></li>',
    '  <li><span class="ref-venue">arXiv 2024 / GitHub 2025</span> <strong>DeepSeek-AI</strong>. <em>DeepSeek-V2</em> (<a href="https://arxiv.org/abs/2405.04434" target="_blank" rel="noopener noreferrer">arXiv:2405.04434</a>), <em>DeepSeek-V3</em> (<a href="https://arxiv.org/abs/2412.19437" target="_blank" rel="noopener noreferrer">arXiv:2412.19437</a>) &amp; <em>FlashMLA</em> (<a href="https://github.com/deepseek-ai/FlashMLA" target="_blank" rel="noopener noreferrer">github.com/deepseek-ai/FlashMLA</a>) — MLA 与生产 <code>656 B/层</code> FP8 压缩。</li>',
    '  <li><span class="ref-venue">arXiv Mar 2025</span> <strong>Google Gemma Team</strong>. <em>Gemma 3 Technical Report</em>（5:1 局部滑动窗口 <code>W=1,024</code> + 全局注意力将 27B 128K KV 压至 <code>11.17 GB</code>）. <a href="https://arxiv.org/abs/2503.19786" target="_blank" rel="noopener noreferrer">arXiv:2503.19786</a></li>',
    '  <li><span class="ref-venue">arXiv Oct 2025</span> <strong>Moonshot AI / Kimi Team</strong>. <em>Kimi Linear: An Expressive, Efficient Attention Architecture</em>（3:1 KDA+MLA 48B-A3B，单 Token KV 再降 <code>75%</code>，1M 上下文 TPOT 提速 <code>6.3&times;</code>）. <a href="https://arxiv.org/abs/2510.26692" target="_blank" rel="noopener noreferrer">arXiv:2510.26692</a></li>',
    '  <li><span class="ref-venue">ICLR 2025 / Qwen 2025</span> <strong>Songlin Yang et al. &amp; Qwen Team</strong>. <em>Gated Delta Networks</em> (<a href="https://arxiv.org/abs/2412.06464" target="_blank" rel="noopener noreferrer">arXiv:2412.06464</a>) &amp; <em>Qwen3-Next 3:1 Hybrid</em> (<a href="https://qwen.ai/blog?id=qwen3-next" target="_blank" rel="noopener noreferrer">Qwen3-Next 技术博客</a>).</li>',
    '  <li><span class="ref-venue">MLSys 2025 / arXiv 2026</span> <strong>Yixin Dong et al.</strong> <em>XGrammar</em> (<a href="https://arxiv.org/abs/2411.15100" target="_blank" rel="noopener noreferrer">arXiv:2411.15100</a>) &amp; <em>XGrammar-2</em> (<a href="https://arxiv.org/abs/2601.04426" target="_blank" rel="noopener noreferrer">arXiv:2601.04426</a>) — 推理引擎内置结构化约束解码掩码重叠。</li>',
    '  <li><span class="ref-venue">Open Book 2026</span> <strong>李博杰 (Bojie Li)</strong>. 《深入理解 AI Infra：量化分析与系统设计》（含 2026-11–12 DeepSeek-V4.1 / DeepInfer SWA 有界重放与 Token Cost 专项报告）. <a href="https://github.com/bojieli/ai-infra-book" target="_blank" rel="noopener noreferrer">github.com/bojieli/ai-infra-book</a> · <a href="https://bojieli.github.io/ai-infra-book/" target="_blank" rel="noopener noreferrer">在线阅读</a> · <a href="https://github.com/bojieli/ai-infra-book/blob/main/research/token-cost-2023-2026/report.md" target="_blank" rel="noopener noreferrer">Token Cost 2023–2026 Report</a></li>',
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
        '以“数据搬移五问”绑定硬件计数器定位瓶颈，所有量化账本严守 Dense 稠密算力（警惕 GB300 1.33× 与 Vera Rubin 1.43× 稀疏陷阱）与 GB/GiB 7.37% 换算红线',
        'Vera Rubin NVL72（2026.10 官方修订）单卡配 288 GB HBM4（19.2 TB/s，扫盘率跃升至 66.7/s）、NVLink 6 3.0 TB/s 与 35 P 稠密 NVFP4，并用 4× BF16 exp2 与 Counted Writes 修补 Blackwell 短板',
        '实测慢于屋顶线物理下界时严守“先核漏算物理项、再用 CUDA Event 剥离主机运行时开销”两步差异归因法（8B 案例中 88.4% 差距来自主机气泡）',
        'NV-HBI、NVLink-C2C 与 72-GPU Scale-Up 超节点（130–216 TB/s）同 800G Scale-Out 网络间存在 10–15× 带宽断崖，直接锁死 TP/EP/PP 并行边界'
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
        '通过合并访存、32-Bank XOR Swizzle（col ^ (row & 7) 零冲突双射）、TMA+WGMMA 与 Blackwell 256 KB TMEM / tcgen05.mma，从微架构底层锁死片上复用与延迟隐藏',
        'FlashAttention-1/2 借 Online Softmax 消除 274.88 GB 级 N×N HBM 落盘并将 IO 压至 Θ(N²d²/M)；FA-3 在 H100 跑出 740 T BF16 / 1.2 P FP8；FA-4 用 FMA exp2（误差 0.010%）、条件重缩放与 2-CTA 在 B200 冲上 1,613 TFLOPS',
        '低批解码借 Split-KV（FlashDecoding）将 SM 占用率从 3.6–6.1% 拉满至 97–100%；FlashMLA（3,000 GB/s / 660 T BF16）与 DeepGEMM（~300 行 JIT 每 128 步提 FP32）树立前沿专用核标杆',
        '算子工程分层落地：torch.compile / FlexAttention+FA-4 / PyTorch Helion 攻高层融合，TileLang 攻跨平台定制，CuTe-DSL 攻极致峰值，Piecewise CUDA Graphs + CUDA PDL 彻底碾平主机与尾波气泡'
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
        '线性层算术强度 I ≈ 2B/b_w 决定了 Prefill 受算力约束（TTFT）、低批 Decode 受带宽约束（TPOT/ITL）；饱和批 B* 在 GB300 与 Vera Rubin FP8/NVFP4 上跃升至 456–527',
        '模型架构决定并发天花板：128K 上下文 KV 从反事实 MHA 523.99 GB 压缩至 Gemma 5:1 SWA 11.17 GB、FlashMLA FP8 5.24 GB（99.90×）、Qwen3-Next GDN 3.26 GB 与 Kimi Linear KDA 1.23 GB',
        'PagedAttention（碎片 <4%）、Continuous Batching、Unified Chunked Prefill 与 RadixAttention 支撑起 vLLM V1（多进程 EngineCore + 统一预算 + RECOMPUTE）与 SGLang（零开销 1-Step-Ahead 调度）',
        'LMCache、Mooncake Store、SGLang HiCache 与 NVIDIA Dynamo KVBM + NIXL 构建四级分层 KV 卸载体系，将 32K FP8（5.37 GB）前缀回灌压至 107–119 ms（较单卡重算提速 30×–44×）'
      ],
      html: a3Html
    }
  ]);
})(typeof window !== 'undefined' ? window : globalThis);
