/* ==========================================================================
   LLM Engineering Guide v2 — Track B (Model Training) Part 1: B1, B2, B3
   Registers 'b1', 'b2', 'b3' chapters on window.LLMGuide
   ========================================================================== */
(function (global) {
  'use strict';

  var guide = global.LLMGuide;
  if (!guide || typeof guide.registerChapters !== 'function') return;

  /* ------------------------------------------------------------------------
     Chapter B1: 现代大模型架构深度解析：MLA、稀疏/混合线性、MoE 与 MTP
     ------------------------------------------------------------------------ */
  var b1Html = [
    '<div class="reading-guide">',
    '  <p class="reading-guide-title">阅读指引 · 本章定位、前置知识与工程主线</p>',
    '  <p><strong>适用读者</strong>：大模型架构 / 预训练工程师、AI Infra / 推理系统工程师。建议先熟悉标准 Transformer 的多头注意力与前馈网络矩阵维度，并结合 <a class="cross-link" href="#a1">↗ A1 硬件屋顶线</a> 与 <a class="cross-link" href="#a3">↗ A3 KV Cache 显存账本</a> 阅读，以便将每个公式直接映射到 GPU HBM 带宽墙与 Tensor Core 算术强度。</p>',
    '  <ul>',
    '    <li><strong>核心视角</strong>：沿袭李博杰《深入理解 AI Infra》的“从物理约束推导系统与算法设计”方法论，把 2024–2026 前沿模型架构拆解为四条硬约束的求解——深层梯度与 Logit 稳态、长上下文位置分辨率、HBM 显存与带宽墙，以及万亿参数下的算力—容量解耦。</li>',
    '    <li><strong>阅读节奏</strong>：正文主干给出完整矩阵维数、精确字节账本与工程决策表；标注有 <code>[深度推导]</code> 与 <code>[协议/源码细节]</code> 的折叠块提供 YaRN 波长分带、MLA 逐项 GFLOPs 核算、GDN/KDA 分块 WY 变换等严格证明，可按需一键展开。</li>',
    '  </ul>',
    '</div>',

    '<details class="optional-primer">',
    '  <summary>零基础 / 转行前置速览：进入 MLA 与 MoE 之前，先确认标准 Transformer 矩阵维数与 KV Cache <span class="primer-badge">[前置补课]</span></summary>',
    '  <div class="optional-primer-body">',
    '    <p>本章直接从 2024–2026 前沿架构（Zero-Centered RMSNorm、YaRN、MLA、混合线性与 MoE）切入。如果你还不熟悉标准 Decoder-only Transformer 的 <code>[B, S, d]</code> 维度流转、因果缩放点积注意力 <code>softmax(QKᵀ/√d_k + M)V</code>、两层 MLP 与自回归 KV Cache 的第一性原理推导，建议先花 15 分钟补读 <a class="cross-link" href="#f2">↗ F2 标准 Transformer 前向传播与 KV Cache 第一课</a>（如需复习 BPE 分词与 BF16/FP8 字节换算，可一并速览 <a class="cross-link" href="#f1">↗ F1</a> 与 <a class="cross-link" href="#f3">↗ F3</a>）。</p>',
    '  </div>',
    '</details>',

    '<div class="problem-opener">',
    '  <p class="problem-opener-label">OPENING ENGINEERING PUZZLE · 开篇双重工程谜题</p>',
    '  <p><strong>谜题一（单请求吃光六张 H100 的 KV 显存墙）</strong>：假设你要在线部署一个类似 DeepSeek-V3 规模的旗舰模型（<code>L = 61</code> 层、<code>n_h = 128</code> 个注意力头、每头内容维 <code>d_h = 128</code>），并把单条请求上下文推到二进制 <code>128K = 131,072</code> tokens。若沿用经典 BF16 多头注意力（MHA），单个 Token 在每层需要缓存 <code>2 × 128 × 128 × 2 = 65,536 B</code>，跨 61 层合计 <strong><code>3,997,696 B/tok</code>（<code>3,904.00 KiB/tok</code>）</strong>，仅<strong>一条并发请求</strong>的 KV Cache 就高达 <strong><code>523.99 GB</code>（<code>488.00 GiB</code>）</strong>——超过 6 张 80 GB H100 的总显存！为什么 DeepSeek-V3 能在保持 128 头等效表达力甚至反超 MHA 质量的前提下，用 MLA 把 BF16 KV 压缩 <strong><code>56.89×</code>（减少 <code>98.24%</code>）</strong> 至 <strong><code>9.21 GB</code>（<code>8.58 GiB</code>）</strong>，再叠加 FlashMLA FP8 压到惊人的 <strong><code>5.24 GB</code>（<code>4.88 GiB</code>，<code>40,016 B/tok</code>）</strong>？</p>',
    '  <p><strong>谜题二（权重吸收让 Prefill 反慢 4 倍的反直觉退化）</strong>：某推理团队照搬 MLA 论文的“解码期权重吸收”公式，把同一套吸收算子直接复用到长提示词 Prefill 阶段，结果 <code>32K</code> 提示词的首字延迟（TTFT）不仅没加速，反而暴涨 <strong><code>2.88×</code></strong>，注意力核心计算量足足膨胀了 <strong><code>3.40×–4.00×</code></strong>！同一套代数恒等式，为何在 Decode 阶段是救命稻草，在 Prefill 阶段却是性能毒药？而当上下文继续冲向 <code>256K–1M</code> 时，行业又为何在 MLA 之上进一步分化出<strong>原生可训练稀疏（NSA / MoBA / DeepSeek-V3.2 DSA）</strong>与<strong>混合线性（Mamba-2 / Gated DeltaNet / Kimi Linear KDA / MiniMax-01）</strong>两条大路线？</p>',
    '</div>',

    '<h2 id="first-principles">一、Transformer 块微创新与位置编码前沿</h2>',
    '<p>在讨论宏大的注意力压缩与稀疏混合专家之前，必须先看清单个 Transformer 层的微架构演进。2017 年原版论文采用 <code>Post-LayerNorm + ReLU + Sinusoidal PE</code>，但在扩展到 60–128 层、15T–45T tokens、低精度 FP8/FP4 与高阶优化器训练时，每一处看似微小的原语选择都会在万亿 Token 尺度上被放大为梯度爆炸、深层秩坍缩（Rank Collapse）或长程检索盲区。2024–2026 年的现代基座模型（Llama 3/4、Qwen3/4、DeepSeek-V3/V4.1、Gemma 3/4、Kimi K2/K3.1、GLM-5.4、MiniMax M4、Amazon Ergo）在单层骨架上已经完成了系统性的工程重铸。</p>',

    '<h3 id="block-anatomy">1. 归一化、残差与前馈演进：Zero-Centered RMSNorm、QK-Norm、ResFormer、Soft-Capping 与 SwiGLU / ReLU²</h3>',
    '<p>把一个现代 Transformer 块的内部数据流放在显微镜下，可以看到六个彼此协同的稳定性与容量设计：</p>',
    '<ul>',
    '  <li><strong>Pre-RMSNorm 与 Zero-Centered RMSNorm</strong>：Pre-Norm 将归一化置于子层入口，确保残差支路 <code>x_(l+1) = x_l + F_l(Norm(x_l))</code> 形成畅通的恒等梯度高速公路；RMSNorm 去掉均值中心化，仅保留均方根缩放 <code>RMSNorm(x) = (x / sqrt(mean(x²) + ε)) ⊙ g</code>，减少一次跨通道同步归约并降低 SRAM 寄存器占用。然而在超长程训练中存在一个隐蔽陷阱：优化器对所有参数施加解耦权重衰减（Weight Decay）时，若可学习缩放向量 <code>g</code> 按常规初始化为全 <code>1</code>，Weight Decay 会持续将 <code>g</code> 往 <code>0</code> 拉扯，迫使后续线性层不断放大权重范数来补偿信号衰减，最终诱发深层激活幅值漂移。Gemma 系列与 <strong>Qwen3-Next</strong> 因此采用 <strong>Zero-Centered RMSNorm</strong>，将缩放改写为 <code>y = (x / RMS(x)) ⊙ (1 + g)</code> 并把 <code>g</code> 初始化为全 <code>0</code>。此时 Weight Decay 的平衡点天然落在 <code>g = 0</code>（即有效缩放 <code>1.0</code>），既抑制了无界增益膨胀，又与残差分支的稳态尺度严格对齐。</li>',
    '  <li><strong>QK-Norm（查询—键头级归一化）</strong>：在缩放点积注意力之前，对每个注意力头的 <code>Q</code> 和 <code>K</code> 分别施加独立的 RMSNorm，再执行旋转位置编码与点积。当模型加深、学习率拉高或切换到正交动量优化器（见 <a class="cross-link" href="#b3">↗ B3 Muon / MuonClip</a>）时，某几个注意力头的 <code>W_Q</code> 与 <code>W_K</code> 奇异值协同增长，会使注意力分数 <code>Q Kᵀ / sqrt(d_h)</code> 迅速突破数百甚至上千，触发 Softmax 熵坍缩（几乎全部概率质量压在单个 Token 上，其余位置梯度归零）。QK-Norm 给 <code>‖q_t‖</code> 与 <code>‖k_s‖</code> 施加了显式范数上界，以极低算子开销（零额外 KV 显存）显著抬升训练可承受的最大学习率，现已成为 Gemma 3/4、Qwen3/4 与 Llama 4 系列的默认配置。</li>',
    '  <li><strong>Value Residual Learning（ResFormer / SVFormer，ACL 2025，<code>arXiv:2410.17897</code>）</strong>：随着层数堆叠到 60 层以上，研究者发现深层自注意力输出的 Value 向量呈现严重的过平滑与低秩坍缩——底层细粒度的词法与实体锚点信息在经过数十次残差混合后被高频背景噪声稀释。ResFormer 提出极简却极其高效的<strong>值残差连接（Value Residual）</strong>：将第 1 层的原始值投影 <code>v^(1)</code> 通过短接通路直连至后续每一层 <code>l &ge; 2</code>，令该层的有效 Value 变为线性凸组合 <code>v^(l)_eff = λ_1 v^(l) + λ_2 v^(1)</code>（<code>λ_1, λ_2</code> 可固定为 <code>0.5</code> 或设为按头可学习标量）。这项改动几乎不增加额外参数量与显存（只多缓存一层临时值或复用首层特征），在严格等算力对照下实现同等验证集损失时减少 <strong><code>16.11%</code> 参数量</strong>或节省 <strong><code>20.3%</code> 训练数据量</strong>，直接缓解深层注意力退化。</li>',
    '  <li><strong>Attention &amp; Final Logit Soft-Capping（软截断）</strong>：除 QK-Norm 外，Gemma 2/3 引入了基于双曲正切的光滑有界映射 <code>s\' = t · tanh(s / t)</code>（注意力层常取 <code>t = 50.0</code>，输出词表 LM Head 常取 <code>t = 30.0</code>）。当 <code>|s| &ll; t</code> 时，由泰勒展开 <code>t · tanh(s/t) ≈ s - s³/(3t²)</code> 可知几乎保持恒等无失真；一旦出现离群极大 Logit，输出被平滑钳位在 <code>(-t, +t)</code> 内，避免了硬截断 <code>clip</code> 导致梯度突变归零的问题。工程上需注意：在注意力内部开启 Soft-Capping 会打破标准 FlashAttention 内核的纯线性缩放假定，需要在自定义 Triton/CUTLASS 内核的片上 SRAM 累加器内融合 <code>tanh</code>，这也是 Gemma 3 在部分推理配置中权衡转向 QK-Norm 的底层系统动因。</li>',
    '  <li><strong>SwiGLU 门控前馈网络与 <code>8/3</code> 参数守恒推导</strong>：经典 Transformer 的两矩阵 FFN（<code>d → 4d → d</code>）包含 <code>W_1 ∈ R^(d × 4d)</code> 与 <code>W_2 ∈ R^(4d × d)</code>，总参数量为 <code>8 d²</code>。现代大模型普遍切换为门控激活 <strong>SwiGLU</strong>：<code>SwiGLU(x) = (SiLU(x W_gate) ⊙ (x W_up)) W_down</code>，其中 <code>SiLU(z) = z · σ(z)</code>。因为多了一个并行门控投影矩阵，SwiGLU 包含 3 个 <code>d × d_ff</code> 矩阵，总参数量为 <code>3 d · d_ff</code>。令 <code>3 d · d_ff = 8 d²</code> 即可严格导出 <strong><code>d_ff = (8/3) d ≈ 2.6667 d</code></strong>；在硬件落地时，为了对齐 GPU Tensor Core 的 <code>128</code> 或 <code>256</code> 块尺寸并吃满 Warp 级矩阵指令，工程上按 <code>256</code> 向上取整。例如 <strong>Llama-2 7B</strong>（<code>d = 4,096</code>）计算 <code>(8/3) × 4,096 = 10,922.67</code>，向上对齐 <code>256</code> 倍数恰好得到 <strong><code>11,008</code></strong>（<code>2.688 d</code>）；<strong>Llama-3 70B</strong>（<code>d = 8,192</code>）基准为 <code>21,845.33</code>，但团队把 GQA-8 省下的 K/V 投影参数重新投入 FFN，将 <code>d_ff</code> 扩大至 <strong><code>28,672</code></strong>（<code>3.500 d</code>）以增强知识容量；<strong>DeepSeek-V3</strong>（<code>d = 7,168</code>）更展现出教科书般的对称美学——前 3 个稠密层采用 <code>d_ff = 18,432</code>（<code>72 × 256</code>），而后 58 个 MoE 层每个专家宽度设为 <code>2,048</code>，每次激活 <code>1</code> 个共享专家 + <code>8</code> 个路由专家合计 <code>9 × 2,048 = 18,432</code>，实现了稠密层与稀疏层激活宽度的精确守恒！</li>',
    '  <li><strong><code>ReLU²</code> 原生激活稀疏回潮（Amazon Ergo，2026 年 12 月）</strong>：在 MoE 推理的带宽受限 Decode 阶段，SwiGLU 几乎不存在精确零激活，导致下投影权重矩阵 <code>W_down</code> 必须全量从 HBM 搬入。<strong>Amazon Ergo（1.1T / 55B 激活）</strong>在路由专家内部原生采用两矩阵 <strong><code>ReLU(x W_1)² W_2</code></strong>，将所有负值精确归零：实测在 batch 16 下路由专家 <code>GEMM2</code> 输入含 <strong><code>84–97%</code> 精确零值</strong>（<code>76–97%</code> 的 <code>W_2</code> 权重行可整行跳过加载！），无需任何剪枝或微调即可在 Blackwell/Hopper 上实现 <strong><code>7–16%</code> 无损 Decode 提速</strong>（高并发 &gt;96 请求时自动回退稠密核）。</li>',
    '</ul>',

    '<div class="formula-card">',
    '  <div class="formula-header">',
    '    <span>现代 Transformer 块四大核心原语：Zero-Centered RMSNorm、SwiGLU、ResFormer 与 Soft-Capping</span>',
    '    <span class="formula-tag">BLOCK ANATOMY · B1</span>',
    '  </div>',
    '  <div class="formula-expr">' +
    '① Zero-Centered RMSNorm：y = (x / sqrt(mean(x²) + ε)) ⊙ (1 + g)        （初始化 g = 0，WD 拉回 1.0）\n' +
    '② SwiGLU 参数守恒：     3 · d · d_ff = 8 d²  ⇒  d_ff = (8/3) d ≈ 2.67 d （对齐 128/256 Tile）\n' +
    '③ ResFormer 值残差：    v^(l)_eff = λ_1 · v^(l) + λ_2 · v^(1)          （缓解深层秩坍缩，-16.11% 参数）\n' +
    '④ Logit Soft-Capping：  s_cap = t · tanh(s / t)                         （t = 50 Attn / 30 Final）' +
    '</div>',
    '  <dl class="formula-legend">',
    '    <div><dt>g ∈ R^d</dt><dd>零中心化缩放偏移量，初值为 <code>0</code>，消除 Weight Decay 对常规 <code>g=1</code> 的持续衰减漂移</dd></div>',
    '    <div><dt>d_ff</dt><dd>SwiGLU 隐藏宽度；Llama-2 7B 为 <code>11,008</code>，DeepSeek-V3 稠密层与 9 激活专家均为 <code>18,432</code></dd></div>',
    '    <div><dt>v^(1)</dt><dd>第 1 层注意力原始 Value 表征，跨层短接保留细粒度底层词法信号</dd></div>',
    '    <div><dt>t</dt><dd>双曲正切软截断阈值；小幅值近线性，极端离群 Logit 光滑收敛到 <code>±t</code></dd></div>',
    '  </dl>',
    '  <p class="formula-intuition"><strong>架构协同直觉：</strong>单层内的所有微创新本质都在做同一件事——让残差主干在 100+ 层深度与 20T+ tokens 训练中维持“高秩、单位方差、有界 Logit”的良态动力学，把稳定性问题消灭在注意力与归一化边界，而非寄希望于无限调小学习率。</p>',
    '</div>',

    '<h3 id="rope-yarn">2. 位置编码与局部窗口演进：RoPE → ABF / YaRN → NoPE / Llama 4 iRoPE 与 Gemma 3–4 5:1 SWA</h3>',
    '<p><strong>RoPE（Rotary Position Embedding，<code>arXiv:2104.09864</code>）</strong>之所以能一统 2022–2025 年的大模型位置编码，核心在于将绝对位置的工程简洁性与相对位置的数学平移不变性融为一体：把每个头维度 <code>d_h</code> 两两配对为 <code>d_h / 2</code> 个二维复平面，对第 <code>i</code> 对分量施加基础角频率 <code>θ_i = b^(-2i/d_h)</code>、旋转角 <code>m · θ_i</code> 的正交变换矩阵 <code>R_m</code>。由于二维旋转矩阵满足 <code>R_mᵀ R_n = R_(n-m)</code>，注意力内积 <code>(R_m q)ᵀ (R_n k) = qᵀ R_(n-m) k</code> 严格只取决于相对位移 <code>n - m</code>，且天然支持增量 Decode 的 KV Cache 缓存（历史 <code>k_n</code> 旋转一次即可复用，无需随序列增长重算）。</p>',
    '<p>然而，当业务将上下文从预训练窗口 <code>L_train</code>（如 <code>4,096</code>）扩展 <code>s = L_ext / L_train</code> 倍至 <code>128K</code>（<code>s = 32</code>）乃至 <code>1M</code> 时，标准 RoPE 遭遇双重挑战：直接外推会让低频分量落入从未见过的相位角；朴素位置插值（PI，所有频率统一除以 <code>s</code>）则把负责相邻词序分辨的<strong>高频维度</strong>也压缩了 <code>s</code> 倍，直接拉崩短距句法与代码局部精度。工业界由此演化出两代递进方案：</p>',
    '<ol>',
    '  <li><strong>第一代外推组合（ABF + YaRN，ICLR 2024，<code>arXiv:2309.00071</code>）</strong>：<strong>ABF（Adjusted Base Frequency）</strong>将基频底数 <code>b</code> 从 <code>10,000</code> 大幅上调至 <code>500,000</code>（Llama-3）或 <code>10,000,000</code>（Qwen2.5/3），拉长全体波长；<strong>YaRN（Yet another RoPE extensioN）</strong>则基于波长周期数 <code>r_i = L_train / λ_i</code> 实施 <strong>NTK-by-parts 分频斜坡</strong>——高频维度（窗口内已转过超过 <code>β = 32</code> 圈）保持原频不动，低频维度（转不满 <code>α = 1</code> 圈）按 <code>1/s</code> 线性插值，中频过渡带按斜坡函数 <code>γ(r_i)</code> 平滑混合。以标准头维 <code>d_h = 128, b = 10,000, L_train = 4,096</code> 为例，全部 <code>64</code> 对频率恰好切分为 <strong><code>21</code> 对高频原频 + <code>25</code> 对中频斜坡 + <code>18</code> 对低频插值</strong>（DeepSeek-V3 解耦 RoPE 支路 <code>d_h^R = 64</code> 对应 <code>32</code> 对，切分为 <code>11</code> 高 + <code>12</code> 过渡 + <code>9</code> 低）。同时，YaRN 指出长窗口内 Softmax 分布变平会引入注意力熵漂移，必须在点积缩放中施加<strong>温度修正 <code>sqrt(1/t) = 0.1 ln(s) + 1</code></strong>（直接预乘到 <code>Q</code> 和 <code>K</code> 上，零改动 FlashAttention 内核）：在 <code>s = 4</code> 时为 <code>1.1386</code>（Logit 乘子 <code>1.2965</code>），<code>s = 8</code> 时为 <code>1.2079</code>（<code>1.4591</code>），<code>s = 16</code> 时为 <code>1.2773</code>（<code>1.6314</code>），在 <code>s = 32</code>（<code>4K → 128K</code>）时达到 <strong><code>1.3466</code></strong>（精确 Logit 乘子 <strong><code>1.8133</code></strong>）！</li>',
    '  <li><strong>第二代长程解耦（NoPE 机理 / Llama 4 iRoPE 与 Gemma 3–4 5:1 SWA + p-RoPE）</strong>：2025–2026 年的实证与机理研究揭示了 RoPE 内置远程衰减偏置对百万级跨章节检索的阻碍（<code>arXiv:2501.18795</code> RoPE-to-NoPE）；2026 年 12 月 <strong>NeurIPS 2026（<code>arXiv:2612.41896</code>，<em>Position Without Positional Embeddings: A Directional Mechanism in NoPE Transformers</em>）</strong>进一步从几何层面证明：无位置编码（NoPE）因果 Transformer 并非只靠隐式计数，而是利用因果掩码诱导的<strong>方向性残差机制（Directional Mechanism）</strong>在隐藏空间中编码单调相对位置方向，解释了为何仅在全局层去掉 RoPE 仍可实现超高精度长程召回。由此衍生出两条主流工程路线：<br>① <strong>Llama 4 的 iRoPE（Interleaved Chunked RoPE + Global NoPE）与 Meta Muse Glimmer 1.5</strong>：Llama 4 以 <strong>3:1</strong> 比例交错堆叠 3 层局部块 RoPE 注意力层与 1 层<strong>全局 NoPE 注意力层</strong>（推理期动态施加随位置递增的温度缩放），原生支撑 <strong><code>10M</code></strong> 上下文；2026 年 12 月 18 日开源的 <strong>Muse Glimmer 1.5（29.6B 稠密多模态，Apache 2.0）</strong>亦沿用 <strong><code>39</code> 层局部 SWA + <code>13</code> 层全局 NoPE</strong> 的 3:1 组合实现 <code>1M</code> 上下文。<br>② <strong>Gemma 3 与 Gemma 4 的 5:1 局部滑动窗口注意力（SWA）与比例旋转编码（p-RoPE）</strong>：Gemma 3（<code>arXiv:2503.19786</code>）将模型层按 <strong>5 层局部滑动窗口（窗口宽度 <code>W = 1,024</code>，使用 <code>b = 10,000</code>）+ 1 层全局全注意力（<code>b = 1,000,000</code>）</strong>的 <strong>5:1</strong> 节拍交错排列。在 <code>S = 128K (131,072)</code> 上下文下，理想 5:1 比例使 KV Cache 占用率骤降至 <code>1/6 + (5/6) × (1024 / 131072) = 133/768 = 17.32%</code>（直接压缩 <strong><code>5.77×</code>，省去 <code>82.68%</code> 显存</strong>）！在真实整数层数配置 <strong>Gemma-3 27B</strong>（<code>L = 62, n_kv = 16, d_h = 128</code>，每层每 Token BF16 占 <code>8,192 B</code>）上，62 层包含 <code>10</code> 层全局（每第 6 层）与 <code>52</code> 层局部 SWA，128K 总 KV 从全全局基线的 <strong><code>66.57 GB</code>（<code>62.00 GiB</code>）</strong> 锐减至 <strong><code>11.17 GB</code>（<code>10.41 GiB</code>，节省 <code>83.22%</code>，<code>5.96×</code> 压缩</strong>；理想连续 <code>1/6 + 5/6</code> 公式对应 <code>11.53 GB / 10.74 GiB</code>）。2026 年的 <strong>Gemma 4（<code>arXiv:2607.02770</code>）</strong>在此基础上叠出四项标志性架构设计：<strong>比例旋转编码（p-RoPE）</strong>（部分通道 RoPE + 其余 NoPE）、<strong>全局注意力层 <code>K = V</code> 键值投影共享</strong>（单存一份键张量，全局 KV 显存再省至多 <strong><code>37.5%</code></strong>，参见 <code>arXiv:2611.23035</code>）、端侧 <code>E2B/E4B</code> 的<strong>逐层嵌入（Per-Layer Embeddings, PLE）</strong>、统一无编码器（Encoder-Free）原生摄入原始图像/音频 Patch 的 <code>12B</code> 多模态架构，以及 <code>26B-A4B</code> 稀疏 MoE（128 选 8 + 1 共享，实测仅 <code>3.8B</code> 激活）。</li>',
    '</ol>',

    '<div class="compare-grid">',
    '  <div class="compare-col" data-tone="info">',
    '    <p class="compare-col-title">方案 A：全层 ABF + YaRN 频段外推（Llama-3 / DeepSeek-V3）</p>',
    '    <ul>',
    '      <li><strong>物理机制</strong>：保留全部层的全局注意力感受野，靠调大基频底数 <code>b</code> + NTK-by-parts 三段斜坡 + <code>sqrt(1/t)</code> 温度校准平滑扩窗。</li>',
    '      <li><strong>KV Cache 影响</strong>：不改变注意力层数结构，需与 GQA 或 MLA 正交叠加来压缩单 Token 字节数。</li>',
    '      <li><strong>适用边界</strong>：<code>32K–256K</code> 通用长上下文，短长文一致性极强，无需修改全层因果掩码。</li>',
    '    </ul>',
    '  </div>',
    '  <div class="compare-col" data-tone="ok">',
    '    <p class="compare-col-title">方案 B：周期性局部窗口 + 全局 NoPE/p-RoPE（Llama 4 iRoPE / Gemma 3–4）</p>',
    '    <ul>',
    '      <li><strong>物理机制</strong>：<code>75%–83.3%</code> 层数锁死在固定局部窗口（<code>W=1024</code> 或 Chunked RoPE），剩余全局层采用 NoPE 或 p-RoPE 突破相位外推极限。</li>',
    '      <li><strong>KV Cache 影响</strong>：局部层 KV 随上下文封顶为 <code>O(W)</code> 常数，5:1 SWA 在 128K 天然砍掉 <strong><code>82.68%–83.22%</code></strong> KV 显存。</li>',
    '      <li><strong>适用边界</strong>：端侧/高并发部署与 <code>1M–10M</code> 超长上下文，需引擎支持按层异构 Ring-Buffer KV 分页。</li>',
    '    </ul>',
    '  </div>',
    '</div>',

    '<details class="optional-deep deep-derivation">',
    '  <summary>YaRN NTK-by-parts 波长分带与注意力温度精确推导（含 d_h=128 与 d_h^R=64 分段表）</summary>',
    '  <div class="optional-deep-body">',
    '    <p>对第 <code>i ∈ {0, ..., d_h/2 - 1}</code> 对旋转维度，原始角频率 <code>θ_i = b^(-2i/d_h)</code>，完整旋转 <code>2π</code> 弧度对应的特征波长为 <code>λ_i = 2π / θ_i = 2π · b^(2i/d_h)</code>，在预训练窗口 <code>L_train</code> 内转过的周期数记为 <code>r_i = L_train / λ_i</code>。YaRN 设定低频阈值 <code>α = 1</code> 与高频阈值 <code>β = 32</code>，定义分段斜坡函数：</p>',
    '    <div class="math-block">',
    '      <div>γ(r_i) = clip((r_i - α) / (β - α), 0, 1)</div>',
    '      <div>θ_i\'   = (1 - γ(r_i)) · (θ_i / s) + γ(r_i) · θ_i</div>',
    '      <div>√(1/t) = 0.1 · ln(s) + 1   ⇒   1/t = (0.1 · ln(s) + 1)²</div>',
    '      <div class="math-note">代入经典配置 <code>d_h = 128, b = 10,000, L_train = 4,096</code>：当 <code>i = 0..20</code>（共 <code>21</code> 对）时 <code>r_i &gt; 32</code>，保持 <code>γ = 1</code> 原频；<code>i = 21..45</code>（共 <code>25</code> 对）落在中频过渡带 <code>0 &lt; γ &lt; 1</code>；<code>i = 46..63</code>（共 <code>18</code> 对）满足 <code>r_i &lt; 1</code>，执行完整 <code>1/s</code> 线性插值。当扩展倍率 <code>s = 32</code>（<code>4K → 128K</code>）时，<code>ln(32) = 3.465736</code>，得 <code>√(1/t) = 1.346574</code>、Logit 乘子 <code>1/t = 1.813260</code>；若推理引擎遗漏此温度缩放，注意力分布将系统性过平，导致 128K 困惑度上升 <code>+0.4–1.2</code>。</div>',
    '    </div>',
    '  </div>',
    '</details>',

    '<h2 id="mla">二、DeepSeek MLA 全矩阵推导：解耦 RoPE 与 Prefill/Decode 双路径分化</h2>',
    '<p>要从根子上理解 <strong>DeepSeek-V2 / V3 的 MLA（Multi-Head Latent Attention，<code>arXiv:2405.04434</code> / <code>arXiv:2412.19437</code>）</strong>，必须用硬件屋顶线（见 <a class="cross-link" href="#a1">↗ A1</a>）同时审视两个物理截然相反的阶段：<strong>Decode 阶段</strong>是极度受限于 HBM 访存带宽的阶段（每吐 1 个 Token 必须把整段历史的 KV Cache 从 HBM 扫入 SRAM 一次，经典 BF16 MHA 在 <code>B = 1</code> 下的算术强度低至可怜的 <strong><code>1.00 FLOPs/B</code></strong>，距 H100 BF16 屋顶线拐点 <code>295.4 FLOPs/B</code> 差了近 300 倍）；而 <strong>Prefill 阶段</strong>一次性并行处理数千至数万个输入 Token，属于典型的 <strong>Compute-Bound（算力受限）</strong>阶段。</p>',
    '<p>传统的 MQA 与 GQA 试图通过暴力砍掉独立 KV 头数（例如从 128 头砍到 8 头）来减少 HBM 搬移量，但这直接锁死了不同注意力头关注异构键值子空间的自由度。MLA 走了一条完全不同的代数路线：<strong>用低秩联合潜空间投影替代头数裁剪，用解耦共享 RoPE 绕开矩阵结合律障碍，并在运行期按算力/带宽瓶颈动态切换“Prefill 解压”与“Decode 权重吸收”两条执行路径！</strong>把过去四年注意力机制沿着 HBM 带宽墙的演进压成一条工程时间线，可以清晰看到每一步的物理驱动力：</p>',
    '<ol class="step-timeline">',
    '  <li class="step-item">',
    '    <div class="step-head"><span class="step-num">01</span><span class="step-title">MHA 全多头基准：最高表达力，撞死 HBM 带宽墙</span><span class="step-badge">1.00 FLOPs/B · 523.99 GB@128K</span></div>',
    '    <div class="step-body">128 个 Q/K/V 头完全独立，每 Token 搬运 <code>3.998 MB</code> KV Cache；在 <code>B = 1</code> 解码下 GPU Tensor Core <code>99.6%</code> 的时间都在空等 HBM 数据送达。</div>',
    '  </li>',
    '  <li class="step-item">',
    '    <div class="step-head"><span class="step-num">02</span><span class="step-title">MQA / GQA 共享 KV 头：线性压缩，头数与质量两难</span><span class="step-badge">16.00 FLOPs/B · 32.75 GB@128K</span></div>',
    '    <div class="step-body">每 8–16 个 Query 头强行绑定同一对 K/V 头，将 HBM 读量压缩 <code>8×–16×</code>，但减少了独立键值对子空间，且 128K 并发下仍需数十 GB KV 缓冲。</div>',
    '  </li>',
    '  <li class="step-item">',
    '    <div class="step-head"><span class="step-num">03</span><span class="step-title">DeepSeek MLA + FlashMLA FP8：潜空间压缩与结合律吸收</span><span class="step-badge">424.59 FLOPs/B · 5.24 GB@128K</span></div>',
    '    <div class="step-body">全部 128 个头共享 <code>512+64</code> 维压缩潜态，Decode 吸收把有效复用度推至 <code>128×</code>，算术强度一举跨过 H100 BF16 屋顶线拐点（<code>295.4</code>），实现 <code>99.90×</code> 访存压缩且质量反超 MHA。</div>',
    '  </li>',
    '  <li class="step-item">',
    '    <div class="step-head"><span class="step-num">04</span><span class="step-title">DSA 原生稀疏 + 3:1 混合线性：攻克 256K–4M 二次与线性墙</span><span class="step-badge">O(S·k) &amp; O(1) · 3.26 GB@128K</span></div>',
    '    <div class="step-body">在 MLA 之上叠加 FP8 Lightning Indexer（只精算 <code>2,048</code> 关键 Token），或将 <code>75%</code> 层替换为定长循环状态（GDN / KDA），把百万级上下文推入亚毫秒至两毫秒级 TPOT。</div>',
    '  </li>',
    '</ol>',

    '<p>以 <strong>DeepSeek-V3（671B 总参 / 37B 激活，<code>L = 61</code> 层，<code>d = 7,168</code>，<code>n_h = 128</code>）</strong> 的精确生产维度为例，单层 MLA 完整包含 <strong>8 个核心投影矩阵</strong>，其输入输出维数与角色分工如下表所示：</p>',
    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr>',
    '        <th scope="col">矩阵符号</th>',
    '        <th scope="col">物理角色</th>',
    '        <th scope="col">DeepSeek-V3 精确形状</th>',
    '        <th scope="col" class="num">单层参数量</th>',
    '        <th scope="col">是否进入 KV Cache / 吸收去向</th>',
    '      </tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><code>W^{DQ}</code></td><td>Query 下投影（省训练激活）</td><td><code>7,168 → 1,536</code> (<code>d_c\'=1536</code>)</td><td class="num">11.01 M</td><td>不缓存；输出 <code>c_t^Q</code> 经 RMSNorm</td></tr>',
    '      <tr><td><code>W^{UQ}</code></td><td>Query 内容（NoPE）上投影</td><td><code>1,536 → 128 × 128</code> (<code>16,384</code>)</td><td class="num">25.17 M</td><td>Decode 吸收目标：与 <code>(W^{UK})ᵀ</code> 合并</td></tr>',
    '      <tr><td><code>W^{QR}</code></td><td>Query 解耦 RoPE 投影</td><td><code>1,536 → 128 × 64</code> (<code>8,192</code>)</td><td class="num">12.58 M</td><td>逐头施加 RoPE，输出 <code>q_t^R</code></td></tr>',
    '      <tr><td><code>W^{DKV}</code></td><td>KV 联合低秩下投影</td><td><code>7,168 → 512</code> (<code>d_c=512</code>)</td><td class="num">3.67 M</td><td><strong>核心 HBM 缓存对象：<code>c_t^{KV} ∈ R^512</code></strong></td></tr>',
    '      <tr><td><code>W^{UK}</code></td><td>Key 内容（NoPE）上投影</td><td><code>512 → 128 × 128</code> (<code>16,384</code>)</td><td class="num">8.39 M</td><td>Prefill 显式解压；Decode 吸收到 <code>Q</code> 侧</td></tr>',
    '      <tr><td><code>W^{UV}</code></td><td>Value 内容上投影</td><td><code>512 → 128 × 128</code> (<code>16,384</code>)</td><td class="num">8.39 M</td><td>Prefill 显式解压；Decode 吸收到 <code>W^O</code> 侧</td></tr>',
    '      <tr><td><code>W^{KR}</code></td><td>跨头共享解耦 RoPE Key 投影</td><td><code>7,168 → 64</code> (<code>d_h^R=64</code>)</td><td class="num">0.46 M</td><td><strong>核心 HBM 缓存对象：<code>k_t^R ∈ R^64</code>（全 128 头共享）</strong></td></tr>',
    '      <tr><td><code>W^O</code></td><td>多头汇聚输出投影</td><td><code>128 × 128 → 7,168</code></td><td class="num">117.44 M</td><td>Decode 吸收目标：与 <code>W^{UV}</code> 融合</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',

    '<p>为什么 MLA 必须把 64 维 RoPE 分支单独“解耦”出来，而不是把 RoPE 直接施加在 <code>W^{UK} c_s^{KV}</code> 上？答案就在矩阵乘法结合律里：假如位置编码矩阵 <code>R_t</code> 和 <code>R_s</code> 直接乘在升维后的 <code>q</code> 和 <code>k</code> 上，点积就会变成 <code>(c_t^Q)ᵀ (W^{UQ})ᵀ R_(s-t) W^{UK} c_s^{KV}</code>。正交旋转矩阵 <code>R_(s-t)</code> 被夹在两个静态权重矩阵中间，且随相对距离 <code>s - t</code> 动态变化，导致 <code>W^{UK}</code> <strong>永远无法静态吸收到 <code>W^{UQ}</code> 里</strong>，推理期每步仍不得不把整个历史 <code>c_s^{KV}</code> 解压成 128 个完整 Key 头！通过将每个头拆分为 <strong>128 维无位置内容段 <code>NoPE</code></strong> 与 <strong>64 维共享 RoPE 位置段</strong>（每头总查询维 <code>128 + 64 = 192</code>），内容段彻底清除了位置矩阵障碍，于是 <code>W^{UK}</code> 和 <code>W^{UV}</code> 都能在 Decode 期无损吸收；而全部 128 个头共享同一个 64 维 <code>k_s^R</code>，使每层每 Token 只需在 HBM 缓存 <code>512 + 64 = 576</code> 个标量——BF16 下为 <code>1,152 B/层 × 61 层 = 70,272 B/tok</code>（压缩 <strong><code>56.89×</code></strong>）！</p>',

    '<div class="formula-card">',
    '  <div class="formula-header">',
    '    <span>MLA 联合潜变量压缩、Decode 结合律权重吸收、FlashMLA FP8 布局与 Prefill 4× 陷阱</span>',
    '    <span class="formula-tag">MLA ALGEBRA &amp; ROOFLINE · B1</span>',
    '  </div>',
    '  <div class="formula-expr">' +
    '① HBM 缓存态：   c_s^{KV} = RMSNorm(W^{DKV} h_s) ∈ R^512,   k_s^R = RoPE(W^{KR} h_s) ∈ R^64\n' +
    '② Prefill 解压： K_i^C = W_i^{UK} c^{KV} (d_h^C=128),  Score_i = (q_i^C (K_i^C)ᵀ + q_i^R (k^R)ᵀ) / √192\n' +
    '③ Decode 吸收：  q_i^{abs} = (W_i^{UK})ᵀ q_i^C ∈ R^512, Score_i = (q_i^{abs} (c^{KV})ᵀ + q_i^R (k^R)ᵀ) / √192\n' +
    '④ Output 吸收：  u_i = Attn_i · c^{KV} ∈ R^512,   o = Σ_i (W_i^O W_i^{UV}) u_i   （零展开 128 头 V）\n' +
    '⑤ FlashMLA FP8： 512×1 B (FP8 c^{KV}) + 64×2 B (BF16 k^R) + 4×4 B (FP32 Scale) = 656 B/层 → 40,016 B/tok' +
    '</div>',
    '  <dl class="formula-legend">',
    '    <div><dt>Prefill 4.00× 陷阱</dt><dd>吸收使 NoPE 得分 <code>Q^C(K^C)ᵀ</code> 与值聚合 <code>PV</code> 的内积维从 <code>d_h^C=128</code> 膨胀至 <code>d_c=512</code>（精确 <strong><code>4.00×</code></strong> FLOPs；含 <code>d_h^R=64</code> RoPE 后总注意力核心为 <code>1088/320 = 3.40×</code>）</dd></div>',
    '    <div><dt>Decode AI 跃迁</dt><dd>吸收把 <code>B=1</code> 解码注意力算术强度从 MHA 的 <code>1.00 FLOPs/B</code> 跃升至 BF16 <strong><code>241.78 FLOPs/B</code></strong>、FlashMLA FP8 <strong><code>424.59 FLOPs/B</code></strong>（跨过 H100 BF16 屋顶线拐点 <code>295.4</code>！）</dd></div>',
    '    <div><dt>656 B/层原因</dt><dd><code>k_s^R</code> 承载高频旋转相位，压成 FP8 会直接拉崩长文 PPL，故保留 BF16（<code>128 B</code>）；512 维 <code>c^{KV}</code> 每 128 维配 1 个 FP32 缩放因子（<code>4×4 = 16 B</code>）</dd></div>',
    '    <div><dt>动态切换判据</dt><dd>当批次内 Query 总 Token 数 <code>T_q</code> 大（Prefill/Chunked Prefill）走解压路径；当 <code>T_q</code> 小（Decode）走权重吸收类 MQA 路径</dd></div>',
    '  </dl>',
    '  <p class="formula-intuition"><strong>李博杰五问穿透本质：</strong>Decode 阶段瓶颈是“从 HBM 搬什么”，吸收把 128 头 KV 搬移折叠成 1 份 576 维潜向量，直接把类 MHA 变成了 128× 复用率的类 MQA；但 Prefill 阶段 <code>#Q = #K = S</code>，瓶颈是 <code>O(S²)</code> Tensor Core GEMM，吸收把核心点积维放大 4 倍，属于典型的“算力受限区硬套带宽优化”反模式。</p>',
    '</div>',

    '<figure class="diagram-figure">',
    '  <div class="diagram-scroll">',
    '    <svg class="tech-diagram" viewBox="0 0 760 420" role="img" aria-label="图 B1-1：DeepSeek-V3 MLA 完整 8 矩阵维度与 Prefill 解压对比 Decode 权重吸收双路径架构图">',
    '      <defs>',
    '        <marker id="b1-f1-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-ink)" />',
    '        </marker>',
    '        <marker id="b1-f1-dash" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-line)" />',
    '        </marker>',
    '      </defs>',
    '      <rect x="0" y="0" width="760" height="420" rx="6" fill="var(--diag-bg)" />',
    '      <text x="380" y="28" text-anchor="middle" fill="var(--diag-ink)" font-size="15" font-weight="700">DeepSeek-V3 MLA：8 矩阵维度与 Prefill 解压 / Decode 吸收双流分化</text>',

    '      <rect x="18" y="140" width="114" height="96" rx="6" fill="var(--diag-slate)" stroke="var(--diag-slate-stroke)" stroke-width="1.5" />',
    '      <text x="75" y="170" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="700">隐藏态 h_t</text>',
    '      <text x="75" y="194" text-anchor="middle" fill="var(--diag-ink)" font-size="13">d = 7,168</text>',
    '      <text x="75" y="216" text-anchor="middle" fill="var(--diag-ink)" font-size="13">128 头 / 61 层</text>',

    '      <rect x="164" y="48" width="214" height="72" rx="6" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.5" />',
    '      <text x="271" y="74" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">Query 低秩链 (W^DQ→UQ/QR)</text>',
    '      <text x="271" y="98" text-anchor="middle" fill="var(--diag-ink)" font-size="13">c^Q(1536) → q^C(128) + q^R(64)</text>',

    '      <rect x="164" y="140" width="214" height="96" rx="6" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.8" />',
    '      <text x="271" y="166" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="700">HBM 唯一 KV Cache</text>',
    '      <text x="271" y="190" text-anchor="middle" fill="var(--diag-ink)" font-size="13">c^KV(512) + 共享 k^R(64)</text>',
    '      <text x="271" y="214" text-anchor="middle" fill="var(--diag-ink)" font-size="13">BF16 1152B · FP8 656B/层</text>',

    '      <rect x="164" y="256" width="214" height="94" rx="6" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.5" />',
    '      <text x="271" y="282" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="700">屋顶线执行路径切换</text>',
    '      <text x="271" y="306" text-anchor="middle" fill="var(--diag-ink)" font-size="13">Prefill (算力受限) → 解压</text>',
    '      <text x="271" y="330" text-anchor="middle" fill="var(--diag-ink)" font-size="13">Decode (带宽受限) → 吸收</text>',

    '      <rect x="424" y="48" width="318" height="136" rx="6" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.5" />',
    '      <text x="583" y="74" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="700">Prefill 路径：标准解压 MLA</text>',
    '      <text x="583" y="98" text-anchor="middle" fill="var(--diag-ink)" font-size="13">显式展开 K^C=W^UK c^KV, V=W^UV c^KV</text>',
    '      <text x="583" y="122" text-anchor="middle" fill="var(--diag-ink)" font-size="13">内积维保持 d_h^C=128（加 RoPE 64）</text>',
    '      <text x="583" y="146" text-anchor="middle" fill="var(--diag-ink)" font-size="13">避免吸收导致 NoPE 4.00× / 总核 3.40×</text>',
    '      <text x="583" y="168" text-anchor="middle" fill="var(--diag-ink)" font-size="13">32K 全层 FLOPs 省 2.88×（56.2 vs 161.8T）</text>',

    '      <rect x="424" y="204" width="318" height="146" rx="6" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.8" />',
    '      <text x="583" y="230" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="700">Decode 路径：权重吸收（类 MQA）</text>',
    '      <text x="583" y="254" text-anchor="middle" fill="var(--diag-ink)" font-size="13">q_abs = (W^UK)ᵀ q^C (512维) 直接乘 c^KV</text>',
    '      <text x="583" y="278" text-anchor="middle" fill="var(--diag-ink)" font-size="13">W^UV 吸收到输出端 W^O，HBM 零 K/V 展开</text>',
    '      <text x="583" y="302" text-anchor="middle" fill="var(--diag-ink)" font-size="13">128K KV: 523.99GB → 9.21GB / FP8 5.24GB</text>',
    '      <text x="583" y="326" text-anchor="middle" fill="var(--diag-ink)" font-size="13">Decode AI: 1.00 → 241.78 → 424.59 FLOPs/B</text>',

    '      <path d="M132 166 L148 166 L148 84 L160 84" fill="none" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#b1-f1-arrow)" />',
    '      <line x1="132" y1="188" x2="160" y2="188" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#b1-f1-arrow)" />',
    '      <line x1="378" y1="84" x2="420" y2="84" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#b1-f1-arrow)" />',
    '      <path d="M378 172 L396 172 L396 118 L420 118" fill="none" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#b1-f1-arrow)" />',
    '      <path d="M378 206 L396 206 L396 254 L420 254" fill="none" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#b1-f1-arrow)" />',
    '      <path d="M378 286 L408 286 L408 152 L420 152" fill="none" stroke="var(--diag-line)" stroke-width="1.8" stroke-dasharray="6,4" marker-end="url(#b1-f1-dash)" />',
    '      <line x1="378" y1="316" x2="420" y2="316" stroke="var(--diag-line)" stroke-width="1.8" stroke-dasharray="6,4" marker-end="url(#b1-f1-dash)" />',

    '      <line x1="26" y1="392" x2="66" y2="392" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#b1-f1-arrow)" />',
    '      <text x="76" y="397" fill="var(--diag-ink)" font-size="13">实线：潜变量与激活张量数据流</text>',
    '      <line x1="388" y1="392" x2="428" y2="392" stroke="var(--diag-line)" stroke-width="1.8" stroke-dasharray="6,4" marker-end="url(#b1-f1-dash)" />',
    '      <text x="438" y="397" fill="var(--diag-ink-muted)" font-size="13">虚线：Prefill/Decode 算子路径调度</text>',
    '    </svg>',
    '  </div>',
    '  <figcaption class="diagram-caption">图 B1-1：DeepSeek-V3 MLA 完整维度流转与屋顶线双路径分化——Prefill 显式解压保 128 维核心内积，Decode 结合律吸收压榨 56.89×–99.90× 访存压缩。</figcaption>',
    '</figure>',

    '<details class="optional-deep deep-derivation">',
    '  <summary>DeepSeek-V3 单层因果 Prefill 解压 vs 吸收逐项 GFLOPs 精确核算表（S = 4K / 8K / 32K）</summary>',
    '  <div class="optional-deep-body">',
    '    <p>记序列长度为 <code>S</code>，考察单层 MLA 的全部乘加算力（因果注意力下三角有效对数为 <code>S²/2</code>，单个 <code>(M, K) × (K, N)</code> 矩阵乘计 <code>2 M K N</code> FLOPs）：</p>',
    '    <ul>',
    '      <li><strong>共享线性投影（两种路径完全相同，随 <code>S</code> 线性增长）</strong>：<code>W^{DQ}</code>（<code>7168→1536</code>）、<code>W^{UQ}</code>（<code>1536→16384</code>）、<code>W^{QR}</code>（<code>1536→8192</code>）、<code>W^{DKV}</code>（<code>7168→512</code>）、<code>W^{KR}</code>（<code>7168→64</code>）与 <code>W^O</code>（<code>16384→7168</code>）六项合计每 Token <code>340.66 MFLOPs</code>。</li>',
    '      <li><strong><code>W^{UK} / W^{UV}</code> 投影（Prefill 阶段两者也完全相等！）</strong>：解压路径执行 <code>W^{UK} c^{KV}</code> 与 <code>W^{UV} c^{KV}</code>（每 Token <code>33.55 MFLOPs</code>）；吸收路径执行 <code>(W_i^{UK})ᵀ q_i^C</code> 与 <code>W_i^{UV} u_i</code>，因为 Prefill 阶段 Query 数量与 Key 数量同为 <code>S</code>，两者的投影 FLOPs 完全一致！真正产生优势的是 Decode 阶段（<code>#Q = 1, #K = S</code>），吸收把 <code>O(S)</code> 次上投影压成 <code>O(1)</code>。</li>',
    '      <li><strong>注意力核心（<code>O(S²)</code>，分水岭所在）</strong>：因果模式下总注意力核心 FLOPs 为 <code>n_h · S² · (d_q_nope + d_rope + d_v)</code>。解压路径括号内为 <code>128 + 64 + 128 = 320</code>；吸收路径把 NoPE 点积维和 Value 聚合维双双从 <code>128</code> 膨胀至 <code>d_c = 512</code>（单项精确 <strong><code>4.00×</code></strong>），括号内飙升至 <code>512 + 64 + 512 = 1,088</code>，总注意力核心精确膨胀 <strong><code>1,088 / 320 = 3.40×</code></strong>！</li>',
    '    </ul>',
    '    <div class="data-table-wrap">',
    '      <table class="data-table">',
    '        <thead><tr><th scope="col">上下文长度 S</th><th scope="col" class="num">共享投影 (GFLOPs)</th><th scope="col" class="num">W^UK/W^UV (GFLOPs)</th><th scope="col" class="num">核心: 解压 → 吸收</th><th scope="col" class="num">全层总计: 解压 → 吸收</th><th scope="col" class="num">全层退化倍率</th></tr></thead>',
    '        <tbody>',
    '          <tr><td><code>4,096</code> (4K)</td><td class="num">1,395.33</td><td class="num">137.44</td><td class="num">687.19 → 2,336.46 (3.40×)</td><td class="num">2,219.96 → 3,869.23</td><td class="num"><strong>1.74×</strong></td></tr>',
    '          <tr><td><code>8,192</code> (8K)</td><td class="num">2,790.66</td><td class="num">274.88</td><td class="num">2,748.78 → 9,345.85 (3.40×)</td><td class="num">5,814.31 → 12,411.38</td><td class="num"><strong>2.13×</strong></td></tr>',
    '          <tr><td><code>32,768</code> (32K)</td><td class="num">11,162.62</td><td class="num">1,099.51</td><td class="num">43,980.47 → 149,533.58 (3.40×)</td><td class="num">56,242.60 → 161,795.71</td><td class="num"><strong>2.88×</strong></td></tr>',
    '        </tbody>',
    '      </table>',
    '    </div>',
    '    <p>可见在 <code>32K</code> 提示词上误开权重吸收，单层就会多白烧超过 <code>105 TFLOPs</code>（61 层合计多烧 <code>6.44 PFLOPs</code>），直接击穿 TTFT SLO！而生产服务在做 Chunked Prefill 混批时（见 <a class="cross-link" href="#a3">↗ A3</a>），也必须按请求类型将 Prefill 块路由给 FlashAttention 解压核、将 Decode 步路由给 FlashMLA 吸收核。</p>',
    '  </div>',
    '</details>',

    '<h2 id="b1-longctx-frontiers">三、突破 O(S²) 与 O(S) 双路线：原生稀疏与混合线性注意力</h2>',
    '<p>MLA 把每 Token 的 KV Cache 体积砍掉了近两个数量级，但它本质上仍是<strong>全连接稠密注意力</strong>——随着 Agent 长轨迹、代码库全仓理解与深度思考链把上下文长度推向 <code>256K–1M</code>，Prefill 的 <code>O(S²)</code> 算力墙与 Decode 的 <code>O(S)</code> 线性扫描依然会重新接管延迟主导权。2025–2026 年的架构突破围绕两条互补路线全面展开：一条保留完整历史 KV、靠<strong>硬件对齐的原生可训练稀疏选择</strong>把每步读取量压到 <code>O(k)</code>；另一条用<strong>定长循环状态矩阵</strong>把大部分层的显存与算力彻底降维到 <code>O(1)</code> 常数级。</p>',

    '<h3 id="sparse-attention">1. 可训练原生稀疏注意力：NSA、MoBA 与 DeepSeek-V3.2 DSA</h3>',
    '<p>2023–2024 年大量推理期事后 KV 驱逐方法（如 H2O、StreamingLLM、SnapKV）在实验室困惑度上看似无损，一旦上线做复杂多跳推理或“大海捞针”精确召回便频频掉点。根本原因在于两点：第一，<strong>训练—推理分布失配</strong>（全连接训练出的注意力头在推理期被强行砍边）；第二，<strong>非结构化稀疏与 GPU Tensor Core 格格不入</strong>（逐 Token 离散挑点导致 HBM 随机访存且算术强度过低，实际墙钟时间反而比 FlashAttention 更慢）。2025 年的三项标志性架构一次性解决了算法对齐与硬件吞吐两大难题：</p>',
    '<ul>',
    '  <li><strong>NSA（Native Sparse Attention，ACL 2025 Best Paper，<code>arXiv:2502.11089</code>）</strong>：DeepSeek 与北京大学提出将稀疏结构直接纳入预训练端到端反向传播。每个 Query 通过可学习门控并行汇聚三条注意力支路——<strong>① 粗粒度块压缩支路</strong>（将连续块压缩为代表性摘要向量，廉价捕获全局语义轮廓）；<strong>② 细粒度 Top-k 块选择支路</strong>（复用压缩支路打分精准挑出最重要的 <code>k</code> 个原始精细 KV 块）；<strong>③ 局部滑动窗口支路</strong>（兜底近邻句法与局部实体连贯性）。NSA 最具含金量的硬件协同设计是 <strong>GQA 组共享块选择</strong>：同一个 GQA 组内的全部 Query 头必须共享同一批选中的历史 KV 块！为什么？因为如果每个 Query 头各自挑不同的块，每次从 HBM 加载一个 KV 块只能服务 1 个头，算术强度低到无法填满 Tensor Core MMA 指令流水；强制组内共享后，单次 KV 块加载立刻同时喂给整组 16 个 Query 头，实测在 <code>64K</code> 序列下相对全注意力 FlashAttention 取得高达 <strong><code>9×</code> 解码加速</strong>、<strong><code>6×</code> 前向与反向加速</strong>，且长文基准全面反超稠密基线。</li>',
    '  <li><strong>MoBA（Mixture of Block Attention，Moonshot AI，<code>arXiv:2502.13189</code>）</strong>：将混合专家（MoE）的路由范式直接迁移到长上下文分块管理上——把整段历史 KV 划分为等长连续块，每个 Query 与各块内 Key 的均值向量计算亲和度，路由至 Top-k 历史块（外加当前所在块保证因果局部性）。MoBA 最大的工程优雅性在于<strong>零新增可学习参数</strong>，支持预训练前期全注意力收敛后平滑切换为稀疏训练，甚至在单模型内逐层灵活设定稀疏度。</li>',
    '  <li><strong>DeepSeek-V3.2 DSA（DeepSeek Sparse Attention，<code>arXiv:2512.02556</code>）</strong>：在 MLA 紧凑潜空间之上进一步叠加极轻量的 <strong>FP8 Hadamard Lightning Indexer（闪电索引器）</strong>。索引器拥有极少头数、采用低成本 ReLU 激活与 FP8 精度（叠加 Hadamard 变换平滑离群值），以几乎可忽略的算力对全部历史 Token 计算细粒度相关性得分，然后严格挑选出 Top-k（生产典型配置 <strong><code>index_topk = 2,048</code></strong>）最关键的压缩潜向量送入稀疏 MLA 内核！通过“轻索引器全扫 + 稀疏 MLA 精算”两级漏斗，DeepSeek-V3.2 在保持长文本与推理基准持平的同时，将超长上下文 API 的推理计算成本直降 <strong><code>50%</code> 以上</strong>，成为 2025 年底 MLA 与原生稀疏融合的里程碑范本。</li>',
    '  <li><strong>端到端可学习检索层：ReLay-LM（<code>arXiv:2612.44477</code>，2026-12-28）</strong>：针对千万级文档库场景下外挂 RAG 管线碎片化与长上下文 Prefill 高延迟的两难，Agrawal 等人提出在标准自回归骨干（如 <code>Qwen3-4B</code>）中直接插入<strong>可学习稀疏交叉注意力检索层（Retrieval Layers）</strong>并经 SFT + RL 端到端联合训练——模型在内部直接对外部海量语料块执行硬件友好稀疏检索，实测在全面超越外挂 RAG 精度的同时将首字延迟（TTFT）压低 <strong><code>&gt; 3×</code></strong>，并在高达 <strong><code>32M</code> Token</strong> 的大海捞针（NIAH）评测中保持高召回。</li>',
    '</ul>',

    '<h3 id="hybrid-linear-attention">2. 线性与混合注意力前沿：Mamba-2 / Nemotron-H、Gated DeltaNet / Qwen3-Next、Kimi Linear KDA 与 MiniMax-01</h3>',
    '<p>即便有原生稀疏加速，历史 KV 池的物理容量依然随上下文长度 <code>S</code> 线性膨胀。另一条路线直接重写序列建模的状态方程：把无限增长的 KV 列表折叠进一个<strong>固定大小的循环状态矩阵 <code>S_t ∈ R^(d_k × d_v)</code></strong>，让单步 Decode 的显存与访存彻底变为 <strong><code>O(1)</code> 常数</strong>，Prefill 算力降为 <strong><code>O(S)</code> 线性</strong>。纯线性模型（纯 Mamba、纯 RWKV）曾因状态容量有限在精确字符串复制与超长召回上吃亏；2025–2026 年的工业共识已经清晰收敛到<strong>周期性“线性为主 + 少量全注意力锚点层兜底”的混合架构</strong>：</p>',
    '<ul>',
    '  <li><strong>Mamba-2（SSD，<code>arXiv:2405.21060</code>）与 NVIDIA Nemotron-H（<code>arXiv:2504.03624</code>）</strong>：Mamba-2 建立了状态空间模型与结构化半可分矩阵乘法之间的数学对偶（State Space Duality, SSD），首次让状态空间循环以高算术强度跑满 GPU Tensor Core。NVIDIA <strong>Nemotron-H</strong>（8B / 47B / 56B）在工业级训练上大规模验证了混合范式——主体采用 Mamba-2 与 FFN 层，仅穿插约 <strong><code>8%</code></strong> 的全 GQA 注意力层作为全局精确召回锚点，在推理吞吐大幅领先同尺寸 Transformer 的同时追平甚至反超评测精度。</li>',
    '  <li><strong>Gated DeltaNet（GDN，ICLR 2025，<code>arXiv:2412.06464</code>）与 Qwen3-Next 3:1（80B-A3B）</strong>：早期线性注意力（<code>S_t = S_(t-1) + k_t v_tᵀ</code>）只会往固定尺寸的矩阵里不断做加法，当历史键值超过维度秩后必然发生严重干扰（记忆碰撞）。<strong>Gated DeltaNet</strong> 同时引入<strong>标量指数遗忘门 <code>α_t ∈ (0, 1]</code></strong>（快速清空过时上下文）与<strong>秩一 Delta 规则精确覆写</strong>（对归一化键 <code>‖k_t‖_2 = 1</code>，先从旧状态读出当前预测值 <code>S̃_(t-1)ᵀ k_t</code>，再按写入门控 <code>β_t ∈ (0, 1)</code> 将残差 <code>v_t - S̃_(t-1)ᵀ k_t</code> 定点写回），把线性状态升级为一台可微分的<strong>擦除—覆写型关联内存</strong>！阿里巴巴 <strong>Qwen3-Next</strong>（80B 总参 / 3B 激活，以及后续演进 Qwen3.8-Next <code>arXiv:2608.30320</code>）将 <strong>3 层 Gated DeltaNet（75%）+ 1 层 Gated Full GQA（25%）</strong> 按 <strong><code>3:1</code></strong> 节拍堆叠（<code>L = 48</code> 层：<code>36</code> 层 GDN + <code>12</code> 层 GQA-2 <code>d_h = 256</code>）：经精确核算，每 Token 动态 KV 仅 <strong><code>24,576 B/tok</code>（<code>24.00 KiB/tok</code>）</strong> 外加恒定 <strong><code>37,748,736 B</code>（<code>36.00 MiB/seq</code>）</strong> 的 GDN 循环状态，在 <code>128K</code> 上下文下总状态体积仅 <strong><code>3.26 GB</code>（<code>3.04 GiB</code>）</strong>，将 75% 层数的长文显存膨胀彻底归零！</li>',
    '  <li><strong>Kimi Linear（<code>3:1 KDA + MLA</code>，<code>arXiv:2510.26692</code>）</strong>：月之暗面在 48B-A3B 架构上迈出了更激进的融合一步——用 <strong>Kimi Delta Attention（KDA）</strong> 把 GDN 的粗粒度标量衰减 <code>α_t</code> 泛化为<strong>逐特征通道对角衰减矩阵 <code>F_t = diag(f_t)</code></strong>（使状态矩阵不同维度拥有各自独立的遗忘半衰期，数学上对应细粒度 DPLR 转移），再将其与 <strong>MLA</strong> 以 <strong><code>3:1</code></strong> 比例混合（3 层 KDA + 1 层无 RoPE 的全局 MLA）。相比纯 MLA，Kimi Linear 直接再削减 <strong><code>75%</code> KV Cache 显存</strong>；在 <strong><code>1M</code></strong> 百万级上下文解码基准中，单步 TPOT 延迟从全注意力的 <strong><code>11.48 ms</code> 骤降至 <code>1.84 ms</code></strong>（按四舍五入值折算为 <strong><code>6.24×</code></strong>，论文未舍入实测报告 <strong><code>6.3×</code></strong> 加速），且长程与短程综合质量全面超越纯全注意力基线！</li>',
    '  <li><strong>MiniMax-01（<code>7:1 Lightning Attention</code>，<code>arXiv:2501.08313</code>）</strong>：在 456B-A45.9B 超大规模 MoE 模型上采用更极端的 <strong><code>7:1</code> 混合比</strong>——每 7 层硬件分块优化的 <strong>Lightning Attention（线性注意力）</strong> 配 1 层传统 Softmax 全注意力，使模型原生扩展至 <strong><code>4M</code></strong> Token 推理窗口，证明了高比例线性层在 400B+ 参数规模下的可行性。</li>',
    '</ul>',

    '<figure class="diagram-figure">',
    '  <div class="diagram-scroll">',
    '    <svg class="tech-diagram" viewBox="0 0 760 412" role="img" aria-label="图 B1-2：2025-2026 长上下文注意力四大范式对照图：Full MLA、DeepSeek-V3.2 DSA、Kimi Linear 3:1 KDA+MLA 与 Gemma 3-4 5:1 SWA">',
    '      <defs>',
    '        <marker id="b1-f2-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-ink)" />',
    '        </marker>',
    '        <marker id="b1-f2-dash" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-line)" />',
    '        </marker>',
    '      </defs>',
    '      <rect x="0" y="0" width="760" height="412" rx="6" fill="var(--diag-bg)" />',
    '      <text x="380" y="28" text-anchor="middle" fill="var(--diag-ink)" font-size="15" font-weight="700">2025–2026 长上下文注意力四大主流路线：显存、算力与召回权衡</text>',

    '      <rect x="20" y="48" width="352" height="156" rx="8" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.5" />',
    '      <text x="196" y="74" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="700">① 稠密潜空间：DeepSeek-V3 MLA</text>',
    '      <text x="196" y="100" text-anchor="middle" fill="var(--diag-ink)" font-size="13">全层 512+64 低秩潜向量 · 解码权重吸收</text>',
    '      <text x="196" y="124" text-anchor="middle" fill="var(--diag-ink)" font-size="13">128K KV: 9.21 GB (BF16) / 5.24 GB (FP8)</text>',
    '      <text x="196" y="148" text-anchor="middle" fill="var(--diag-ink)" font-size="13">Prefill: O(S²) · Decode 读: O(S) 极低常数</text>',
    '      <text x="196" y="176" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="600">强项：32K–128K 高并发 API 与前缀缓存</text>',

    '      <rect x="388" y="48" width="352" height="156" rx="8" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.5" />',
    '      <text x="564" y="74" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="700">② 原生稀疏：NSA / MoBA / DS-V3.2 DSA</text>',
    '      <text x="564" y="100" text-anchor="middle" fill="var(--diag-ink)" font-size="13">DSA: FP8 Hadamard Lightning Indexer</text>',
    '      <text x="564" y="124" text-anchor="middle" fill="var(--diag-ink)" font-size="13">细粒度筛选 index_topk = 2,048 进稀疏 MLA</text>',
    '      <text x="564" y="148" text-anchor="middle" fill="var(--diag-ink)" font-size="13">NSA GQA 组共享块选：喂饱 Tensor Core</text>',
    '      <text x="564" y="176" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="600">强项：128K–1M 精确召回，长文成本 -50%+</text>',

    '      <rect x="20" y="220" width="352" height="156" rx="8" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.6" />',
    '      <text x="196" y="246" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="700">③ 混合线性：Qwen3-Next / Kimi Linear</text>',
    '      <text x="196" y="272" text-anchor="middle" fill="var(--diag-ink)" font-size="13">3:1 节拍：3 层 GDN/KDA + 1 层 Full/MLA</text>',
    '      <text x="196" y="296" text-anchor="middle" fill="var(--diag-ink)" font-size="13">Qwen3-Next 128K 总态仅 3.26 GB (含 36 MiB)</text>',
    '      <text x="196" y="320" text-anchor="middle" fill="var(--diag-ink)" font-size="13">Kimi Linear: -75% KV, 1M TPOT 1.84 vs 11.48ms</text>',
    '      <text x="196" y="348" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="600">强项：256K–4M 超长 Agent 轨迹与超大 Batch</text>',

    '      <rect x="388" y="220" width="352" height="156" rx="8" fill="var(--diag-slate)" stroke="var(--diag-slate-stroke)" stroke-width="1.5" />',
    '      <text x="564" y="246" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="700">④ 局部窗+NoPE：Gemma 3–4 / Llama 4</text>',
    '      <text x="564" y="272" text-anchor="middle" fill="var(--diag-ink)" font-size="13">Gemma 3–4: 5:1 SWA (W=1024) + p-RoPE</text>',
    '      <text x="564" y="296" text-anchor="middle" fill="var(--diag-ink)" font-size="13">Gemma-3 27B 128K: 66.57 → 11.17 GB (-83.2%)</text>',
    '      <text x="564" y="320" text-anchor="middle" fill="var(--diag-ink)" font-size="13">Llama 4 iRoPE: 3:1 局部 RoPE + 全局 NoPE</text>',
    '      <text x="564" y="348" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="600">强项：极简内核生态、端侧部署与 10M 外推</text>',

    '      <line x1="372" y1="126" x2="384" y2="126" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#b1-f2-arrow)" />',
    '      <line x1="196" y1="204" x2="196" y2="216" stroke="var(--diag-line)" stroke-width="1.8" stroke-dasharray="5,4" marker-end="url(#b1-f2-dash)" />',
    '      <text x="380" y="400" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="13">演进趋势：单维度压缩（MLA）正与稀疏索引（DSA）及线性状态（KDA/GDN）正交叠加，形成复合架构</text>',
    '    </svg>',
    '  </div>',
    '  <figcaption class="diagram-caption">图 B1-2：四大长上下文架构路线的机制与定量对照——从单层潜变量压缩（MLA）演化出稀疏索引叠加（DSA）与混合循环状态（3:1 KDA/GDN）两条超长程路径。</figcaption>',
    '</figure>',

    '<details class="optional-deep deep-derivation">',
    '  <summary>Gated DeltaNet 与 Kimi Linear KDA 的状态递推与分块并行 WY 变换推导</summary>',
    '  <div class="optional-deep-body">',
    '    <p>在解码期，Gated DeltaNet（GDN）与 Kimi Delta Attention（KDA）维持定长矩阵状态 <code>S_t ∈ R^(d_k × d_v)</code>，每步执行“衰减旧记忆 → 读出旧预测并求写残差 → 秩一覆写 → 线性查询”四步递推：</p>',
    '    <div class="math-block">',
    '      <div>① 状态衰减：S̃_(t-1) = F_t · S_(t-1)          （GDN 取标量 F_t = α_t I；KDA 取逐通道对角阵 F_t = diag(f_t)）</div>',
    '      <div>② 残差覆写：S_t = S̃_(t-1) + β_t k_t (v_t - S̃_(t-1)ᵀ k_t)ᵀ = (I - β_t k_t k_tᵀ) F_t S_(t-1) + β_t k_t v_tᵀ</div>',
    '      <div>③ 输出读出：y_t = S_tᵀ q_t                   （‖k_t‖_2 = 1 保障 Householder 谱半径 ≤ 1，递推绝不发散）</div>',
    '      <div class="math-note"><strong>训练期为何也能吃满 Tensor Core？</strong>直接按时间步 <code>t = 1..S</code> 串行循环完全无法利用 GPU 并行度。GDN 与 KDA 将序列切为长度 <code>C = 64</code> 的连续分块，把连续 <code>C</code> 次广义对角加秩一（DPLR）转移 <code>∏ (I - β_j k_j k_jᵀ) F_j</code> 通过数值线性代数经典的 <strong>WY 分解</strong>（求解 <code>C × C</code> 严格下三角线性系统 <code>T = (I + strictLower(Γ ⊙ diag(β) K Kᵀ))⁻¹</code>）打包成两个稠密块矩阵 <code>W, U ∈ R^(C × d)</code>。由此，块内因果输出与跨块状态跳转全部转化为高算术强度的 <strong>BF16 Tensor Core GEMM</strong>，实现“训练并行吃满算力、推理 <code>O(1)</code> 逐 Token 低延迟”的双赢。</div>',
    '    </div>',
    '  </div>',
    '</details>',

    '<details class="optional-deep deep-spec">',
    '  <summary>DeepSeek-V3.2 DSA FP8 Hadamard Lightning Indexer 与 FlashMLA 分页内存布局规格</summary>',
    '  <div class="optional-deep-body">',
    '    <p>在生产引擎（FlashMLA / SGLang / TileLang）中，单靠算法公式还不足以兑现理论加速，底层内存布局必须与 Hopper/Blackwell 的 <code>128 B</code> 缓存行及 <code>TMA</code>（Tensor Memory Accelerator）异步块拷贝严格对齐：</p>',
    '    <ul>',
    '      <li><strong>FlashMLA FP8 精确 <code>656 B</code> 物理行打包</strong>：单个 Token 在单层 KV 页内被紧凑排布为连续三段——前 <code>512 B</code> 存放 <code>E4M3</code> 量化后的 <code>c_t^{KV}</code>，紧接着 <code>16 B</code> 存放 4 个按 128 维分块的 <code>FP32</code> 缩放因子（每 128 维对应 1 个 <code>float32</code>），末尾 <code>128 B</code> 存放未量化的 <code>BF16</code> 共享 RoPE 键 <code>k_t^R</code>。页块按 <code>Page Size = 64</code> tokens 对齐后单页恰好为 <code>64 × 656 = 41,984 B</code>，与 PagedAttention 块表和前缀哈希缓存（RadixCache，见 <a class="cross-link" href="#a3">↗ A3</a>）无缝衔接，无需在缓存命中时重做任何在线反量化。</li>',
    '      <li><strong>DSA Lightning Indexer 两级筛选执行流水</strong>：传统稠密 MLA 在 <code>128K</code> 长度下仍需遍历全部 <code>131,072</code> 个潜向量；DeepSeek-V3.2 的闪电索引器先对 Query 与 Key 施加轻量正交 <strong>Hadamard 旋转</strong>，把极端离群通道能量均匀打散至全体维度，从而在极低比特 FP8 下以 <code>ReLU(q_I · k_Iᵀ)</code> 聚合各索引头得分。因为索引头数量极少且使用廉价 <code>ReLU</code> 替代昂贵 <code>Softmax</code> 指数归约，全序列粗排耗时仅占主 MLA 注意力的个位数百分比；随后通过片上 Top-k 筛选出 <strong><code>index_topk = 2,048</code></strong> 个高分历史索引（占比仅 <code>1.56%</code> @ 128K），将其对应的 <code>656 B</code> 潜向量压缩页异步拉入 SM 共享内存执行稀疏 FlashMLA 精确计算。</li>',
    '      <li><strong>长上下文 KV 缓存与混合线性状态分页的共存约束</strong>：在 Qwen3-Next 或 Kimi Linear 等 <code>3:1</code> 混合架构中，<code>25%</code> 的全注意力/MLA 层继续使用传统 PagedAttention 页表（每 Token 线性增长，支持按块共享前缀），而 <code>75%</code> 的 GDN/KDA 线性层每条请求仅占用一块定长状态张量（例如 Qwen3-Next 全部 36 层线性状态合计固定 <strong><code>36.00 MiB/seq</code></strong>）。为了不让 Agent 多轮对话丢失前缀复用优势，推理引擎需在 System Prompt 与历史工具轮次边界为线性层维护轻量级 <strong>State Radix Tree</strong>（在关键节点拷贝一份 <code>36 MiB</code> 状态快照），避免每次追加新用户消息时被迫从第 0 个 Token 重跑线性递推。</li>',
    '    </ul>',
    '  </div>',
    '</details>',

    '<h2 id="moe-routing">四、细粒度共享 MoE、Dropless Grouped GEMM 与因果顺序 MTP</h2>',
    '<p>注意力模块决定了上下文长度边界，而占模型参数 <code>65%–90%</code> 的 FFN 模块决定了知识存储密度与单 Token 计算成本。<strong>稀疏混合专家（MoE）</strong>通过条件计算打破了稠密模型“总参数量 = 单 Token 计算量”的铁律：每个 Token 仅激活极少数专家，使总容量迈向万亿级而推理成本留在 30B 级。然而，从早期的 Switch Transformer / Mixtral 8×7B 到 2025–2026 的 DeepSeek-V3（671B-A37B）与 Kimi K2（1.04T-A32B），MoE 经历了<strong>细粒度切分、Dropless 无丢弃算子、无辅助损失动态路由</strong>与<strong>因果顺序多 Token 预测（MTP）</strong>四重范式升级。</p>',

    '<h3 id="b1-moe-grouped">1. 细粒度共享专家、Dropless MegaBlocks Grouped GEMM 与无辅助损失动态偏置路由</h3>',
    '<p>首先看<strong>专家粒度缩放定律（Fine-Grained MoE Scaling，ICML 2024，<code>arXiv:2402.07871</code>）</strong>：在总参数量与单 Token 激活参数量完全守恒的前提下，把一个大专家切成 <code>G</code> 个细粒度小专家并同步把激活专家数从 <code>k</code> 增至 <code>G · k</code>，组合自由度按组合数 <code>C(G·E, G·k)</code> 呈指数级暴涨，同等算力下模型验证损失单调下降！叠加 1–2 个<strong>常驻共享专家（Shared Experts）</strong>专门承接高频通用语法与常识，路由专家就能彻底解放去专攻长尾领域知识。这就是 DeepSeek-V3 采用 <strong><code>256 路由（Top-8）+ 1 共享</code></strong>、Kimi K2 推进到 <strong><code>384 路由（Top-8）+ 1 共享</code></strong>（每专家宽度仅 <code>2,048</code>，与 3 层稠密宽度 <code>18,432 = 9 × 2,048</code> 严丝合缝）的理论依据。</p>',
    '<p>然而，当专家数扩大到 256–384 个时，如何把每个微批的数万个 Token 路由并计算到对应专家，立即暴露出三大工程生死线：</p>',
    '<ol>',
    '  <li><strong>传统 Token-Choice 固定容量因子（<code>CF</code>）的“丢弃—空转”两难</strong>：早期 MoE 框架为了凑齐规则静态张量 <code>[E, Capacity, d]</code> 做 Batched GEMM，强制规定每个专家最多接纳 <code>Capacity = CF × (T·k / E)</code> 个 Token。以 <code>E = 64, k = 8, T = 8,192</code>（均值 <code>1,024</code> tok/专家）为例精确核算：即便路由完全均匀（<code>max/avg = 1.00×</code>），把 <code>CF</code> 设为 <code>1.25</code> 就会白烧 <strong><code>20.00%</code></strong> 零填充无效算力，<code>CF = 1.50</code> 更是白烧 <strong><code>33.33%</code></strong>！更致命的是真实语料必然存在 Zipf 分布倾斜（如温和倾斜 <code>α_z = 0.6</code>，<code>max/avg = 5.67×</code>）：此时 <code>CF = 1.00</code> 会直接丢弃高达 <strong><code>25.75%</code></strong> 的路由 Token（信息直接残差直通、梯度丢失），即使拉高到 <code>CF = 1.25</code> 依然丢掉 <strong><code>20.11%</code></strong> 且同时浪费 <strong><code>36.09%</code></strong> 算力，拉到 <code>CF = 1.50</code> 仍丢 <strong><code>16.13%</code></strong> 并浪费高达 <strong><code>44.09%</code></strong> 的 Tensor Core 周期！</li>',
    '  <li><strong>Expert-Choice 的隐藏致命缺陷（自回归因果泄露）</strong>：有人曾提出反转路由方向，让每个专家自己挑选得分最高的 <code>Capacity</code> 个 Token，看似天生 100% 满载零丢弃。但在解码器自回归大模型上，Expert-Choice 存在不可接受的<strong>跨位置因果泄露（Causal Leakage）</strong>：序列中位置 <code>t</code> 的 Token 是否被某个专家选中，取决于同序列中未来位置 <code>t\' &gt; t</code> 的路由得分竞争结果！训练期模型会无意中利用这种“偷看未来”的隐式信道，导致在线逐 Token 自回归 Decode 时（根本看不到未来 Token！）路由分布崩溃、精度暴跌。</li>',
    '  <li><strong>现代生产终极解：Dropless MegaBlocks Grouped GEMM + DeepSeek-V3 无辅助损失动态偏置</strong>：<br>① <strong>算子层（MegaBlocks，MLSys 2023，<code>arXiv:2211.15841</code>）</strong>：彻底放弃固定 <code>Capacity</code> 静态缓冲！先按目标专家编号对全部路由 Token 做紧凑重排（Token Permutation / Scatter），再调用定制的 <strong>Grouped GEMM（如 DeepGEMM / CUTLASS Grouped GEMM）</strong> 一次性处理各专家不等长变长矩阵块——<strong>Token 丢弃率严格 <code>0.00%</code></strong>，仅在各专家尾部补齐至 128 行 Tile 对齐，算力浪费压低到 <strong><code>&lt; 1%–3%</code></strong>！<br>② <strong>路由控制层（Aux-Loss-Free Dynamic Bias，DeepSeek-V3）</strong>：彻底弃用会与交叉熵梯度正面冲突的全局辅助均衡损失，为每个路由专家维护一个<strong>无梯度的动态偏置标量 <code>b_i</code></strong>。选 Top-K 专家时按 <code>s_(i,t) + b_i</code> 排序；但选出入围专家后，最终加权融合系数<strong>只使用原始亲和度 <code>s_(i,t)</code> 归一化</strong>，<code>b_i</code> 绝不进入前向幅值与反向梯度！每步结束后统计实际负载，超载专家执行 <code>b_i ← b_i - γ</code>、欠载专家执行 <code>b_i ← b_i + γ</code>（<code>γ ≈ 10⁻³</code>，末期退火归零）。在下方 <code>Calc 4</code> 实验室的 60 步标准仿真（<code>E=8, k=2, seed=42</code>，初始倾斜 <code>3.18×</code>）中：无均衡彻底坍缩至 <code>4.00×</code>，传统 Aux-Loss 停滞在 <code>1.57×</code> 且持续污染 LM 梯度，而无辅助损失动态偏置收敛至 <strong><code>1.16×</code></strong> 且 LM 梯度干扰严格为 <strong><code>0.0</code></strong>！</li>',
    '</ol>',

    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr>',
    '        <th scope="col">MoE 路由与执行范式（E=64, k=8, T=8,192）</th>',
    '        <th scope="col">负载分布假设</th>',
    '        <th scope="col" class="num">Token 丢弃率</th>',
    '        <th scope="col" class="num">填充空转算力浪费</th>',
    '        <th scope="col">自回归因果安全性与工程结论</th>',
    '      </tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td>固定 Token-Choice (<code>CF = 1.00</code>)</td><td>完全均匀 (<code>1.00×</code>)</td><td class="num">0.00%</td><td class="num">0.00%</td><td>理想基准；真实语料一倾斜立即大面积丢 Token</td></tr>',
    '      <tr><td>固定 Token-Choice (<code>CF = 1.25 / 1.50</code>)</td><td>完全均匀 (<code>1.00×</code>)</td><td class="num">0.00%</td><td class="num">20.00% / 33.33%</td><td>哪怕负载完美均匀，仍固定白烧 1/5 至 1/3 算力</td></tr>',
    '      <tr><td>固定 Token-Choice (<code>CF = 1.00</code>)</td><td>温和 Zipf (<code>α_z=0.6, 5.67×</code>)</td><td class="num"><strong>25.75%</strong></td><td class="num">25.75%</td><td>超四分之一路由激活被丢弃，训练收敛显著受损</td></tr>',
    '      <tr><td>固定 Token-Choice (<code>CF = 1.25 / 1.50</code>)</td><td>温和 Zipf (<code>α_z=0.6, 5.67×</code>)</td><td class="num">20.11% / 16.13%</td><td class="num"><strong>36.09% / 44.09%</strong></td><td>加高 CF 陷入“既丢 Token 又暴烧空转”的双输死局</td></tr>',
    '      <tr><td>Expert-Choice (固定专家容量)</td><td>任意分布</td><td class="num">0.00%</td><td class="num">0.00%</td><td><strong>严禁用于自回归 Decoder</strong>：跨位置偷看未来触发因果泄露</td></tr>',
    '      <tr><td><strong>Dropless MegaBlocks + Aux-Loss-Free</strong></td><td>动态偏置压至 <code>~1.16×</code></td><td class="num"><strong>0.00%</strong></td><td class="num"><strong>&lt; 1%–3%</strong></td><td><strong>2025–2026 生产唯一正解</strong>：变长 Grouped GEMM + 零 LM 梯度干扰</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',

    '<h3 id="b1-mtp">2. 多 Token 预测（MTP）：从 Gloeckle 并行头到 DeepSeek-V3 因果顺序 MTP</h3>',
    '<p>标准语言模型每步只预测下一个 Token <code>t+1</code>，不仅监督信号稀疏，而且迫使模型缺乏“提前规划句子结构与代码骨架”的远见。多 Token 预测（Multi-Token Prediction, MTP）在单次前向中同时监督未来 <code>D</code> 个 Token（<code>t+1, ..., t+D</code>），但两种实现拓扑在表达能力与推理复用上差距悬殊：</p>',
    '<ul>',
    '  <li><strong>独立并行预测头（Gloeckle et al., 2024）</strong>：从主干最后一层隐藏状态 <code>h_t^(0)</code> 并行分出 <code>D</code> 个独立输出头，各自直接预测 <code>t+1, t+2, ..., t+D</code>。由于第 <code>k</code> 个头在预测 <code>x_(t+k)</code> 时看不到前面 <code>x_(t+1..t+k-1)</code> 的真实词元条件，各头被迫做条件独立假设，在分支众多的长程生成中预测准确率迅速衰减。</li>',
    '  <li><strong>因果顺序 MTP 链（DeepSeek-V3 / Qwen3-Next）</strong>：彻底保留完整的自回归因果链条！第 <code>k</code> 阶 MTP 模块将上一阶隐藏状态 <code>h_i^(k-1)</code> 与真实偏移词元嵌入 <code>Emb(x_(i+k))</code> 各自经 RMSNorm 后沿特征维拼接，通过线性投影 <code>M_k ∈ R^(d × 2d)</code> 压回 <code>d</code> 维，再送入单个轻量级 Transformer 块输出 <code>h_i^(k)</code>，最终<strong>与主干完全共享同一个 Embedding 表与 LM Head</strong>！训练期以权重系数 <code>λ_MTP</code>（DeepSeek-V3 前 10T tokens 取 <code>0.3</code>，后 4.8T tokens 退火为 <code>0.1</code>）叠加至主交叉熵损失，密度更高的前瞻梯度直接提升主干表征质量；到了在线推理阶段，这颗几乎零成本附赠的 MTP 模块更可直接变身为<strong>原生零训练草稿头（Self-Speculative Draft Head）</strong>，与主模型共享 KV 语义、无需挂载外部小模型即可在验证阶段实现 <code>1.5×–2.0×</code> 以上的无损投机解码加速（完整投机接受率推导见 <a class="cross-link" href="#a4">↗ A4 投机解码</a>）！</li>',
    '</ul>',

    '<div class="formula-card">',
    '  <div class="formula-header">',
    '    <span>无辅助损失动态偏置 MoE 路由与 DeepSeek-V3 因果顺序 MTP 联合目标</span>',
    '    <span class="formula-tag">MOE ROUTING &amp; CAUSAL MTP · B1</span>',
    '  </div>',
    '  <div class="formula-expr">' +
    '① 动态偏置选人：  I_t = TopK({ s_(i,t) + b_i | i = 1..E }, K)            （b_i 仅参与排序，无梯度）\n' +
    '② 原始亲和加权：  g_(i,t) = s_(i,t) / Σ_{j ∈ I_t} s_(j,t)                （b_i 严禁污染前向幅值）\n' +
    '③ 步末闭环反馈：  b_i ← b_i - γ · sign(load_i - avg_load)                （Dropless 零 Token 丢弃）\n' +
    '④ 因果顺序 MTP：  h\'_i^(k) = M_k [ RMSNorm(h_i^(k-1)) ‖ RMSNorm(Emb(x_(i+k))) ]\n' +
    '⑤ 联合训练损失：  L_total = L_main + (λ_MTP / D) Σ_{k=1}^D L_CE(LMHead(TRM_k(h\'^(k))), x_(i+k+1))' +
    '</div>',
    '  <dl class="formula-legend">',
    '    <div><dt>s_(i,t)</dt><dd>Sigmoid 原始路由亲和度（DeepSeek-V3 弃用 Softmax 门控以防多专家间虚假竞争）</dd></div>',
    '    <div><dt>γ</dt><dd>动态偏置步长（典型 <code>1e-3</code>，预训练最后阶段置 <code>0</code> 锁定路由稳态）</dd></div>',
    '    <div><dt>M_k, TRM_k</dt><dd>第 <code>k</code> 阶 MTP 拼接投影与单层轻量 Transformer 块；共享主干 Embedding 与 LM Head</dd></div>',
    '    <div><dt>λ_MTP</dt><dd>MTP 损失加权系数（DeepSeek-V3 设 <code>D = 1</code>，先 <code>0.3</code> 后 <code>0.1</code>），推理期直接充当投机解码草稿头</dd></div>',
    '  </dl>',
    '  <p class="formula-intuition"><strong>架构闭环直觉：</strong>Aux-Loss-Free 用控制论的积分反馈解耦了“均衡约束”与“梯度纯度”；MegaBlocks Grouped GEMM 消除了硬件规则张量对路由的容量枷锁；因果 MTP 则把一次额外的前向损失同时转化为了训练期稠密梯度与推理期免费投机草稿头。</p>',
    '</div>',

    '<figure class="diagram-figure">',
    '  <div class="diagram-scroll">',
    '    <svg class="tech-diagram" viewBox="0 0 760 404" role="img" aria-label="图 B1-3：无辅助损失动态偏置 MoE 路由、Dropless Token Permutation Grouped GEMM 与因果顺序 MTP 链协同架构图">',
    '      <defs>',
    '        <marker id="b1-f3-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-ink)" />',
    '        </marker>',
    '        <marker id="b1-f3-dash" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-line)" />',
    '        </marker>',
    '      </defs>',
    '      <rect x="0" y="0" width="760" height="404" rx="6" fill="var(--diag-bg)" />',
    '      <text x="380" y="28" text-anchor="middle" fill="var(--diag-ink)" font-size="15" font-weight="700">Dropless Grouped-GEMM MoE 动态偏置闭环 与 因果顺序 MTP 链</text>',

    '      <rect x="18" y="48" width="424" height="314" rx="8" fill="var(--diag-slate)" stroke="var(--diag-slate-stroke)" stroke-width="1.4" />',
    '      <text x="230" y="72" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="700">无辅助损失 MoE + Dropless Grouped GEMM</text>',

    '      <rect x="34" y="88" width="392" height="42" rx="5" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.4" />',
    '      <text x="230" y="114" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="600">原始亲和度 s_(i,t) = Sigmoid(h_t · e_i)  [T × 256]</text>',

    '      <rect x="34" y="148" width="186" height="58" rx="5" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.5" />',
    '      <text x="127" y="172" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">Top-8 选人（加偏置）</text>',
    '      <text x="127" y="194" text-anchor="middle" fill="var(--diag-ink)" font-size="13">argmax_8(s_(i,t) + b_i)</text>',

    '      <rect x="240" y="148" width="186" height="58" rx="5" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.5" />',
    '      <text x="333" y="172" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">门控归一化（纯 s）</text>',
    '      <text x="333" y="194" text-anchor="middle" fill="var(--diag-ink)" font-size="13">w = s / Σs（不含 b_i）</text>',

    '      <rect x="34" y="224" width="392" height="54" rx="5" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.6" />',
    '      <text x="230" y="247" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">Token Permutation → MegaBlocks Grouped GEMM</text>',
    '      <text x="230" y="268" text-anchor="middle" fill="var(--diag-ink)" font-size="13">0.00% 丢弃 · 变长块计算 + 1 共享专家汇聚</text>',

    '      <rect x="34" y="298" width="392" height="46" rx="5" fill="var(--diag-coral)" stroke="var(--diag-coral-stroke)" stroke-width="1.5" />',
    '      <text x="230" y="326" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="600">步末无梯度反馈：b_i ← b_i - γ·sign(load - avg)</text>',

    '      <line x1="127" y1="130" x2="127" y2="144" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#b1-f3-arrow)" />',
    '      <line x1="333" y1="130" x2="333" y2="144" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#b1-f3-arrow)" />',
    '      <line x1="220" y1="177" x2="236" y2="177" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#b1-f3-arrow)" />',
    '      <line x1="230" y1="206" x2="230" y2="220" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#b1-f3-arrow)" />',
    '      <line x1="230" y1="278" x2="230" y2="294" stroke="var(--diag-line)" stroke-width="1.8" stroke-dasharray="6,4" marker-end="url(#b1-f3-dash)" />',
    '      <path d="M34 321 L24 321 L24 177 L30 177" fill="none" stroke="var(--diag-line)" stroke-width="1.8" stroke-dasharray="6,4" marker-end="url(#b1-f3-dash)" />',

    '      <rect x="460" y="48" width="282" height="314" rx="8" fill="var(--diag-slate)" stroke="var(--diag-slate-stroke)" stroke-width="1.4" />',
    '      <text x="601" y="72" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="700">DeepSeek-V3 因果顺序 MTP</text>',

    '      <rect x="476" y="88" width="250" height="46" rx="5" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.4" />',
    '      <text x="601" y="116" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="600">主干末层 h_t^(0) → 预测 x_(t+1)</text>',

    '      <rect x="476" y="154" width="250" height="58" rx="5" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.5" />',
    '      <text x="601" y="178" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">拼接 RMSNorm(h^(0)) ‖ Emb(x_(t+1))</text>',
    '      <text x="601" y="200" text-anchor="middle" fill="var(--diag-ink)" font-size="13">线性投影 M_1 (2d → d)</text>',

    '      <rect x="476" y="232" width="250" height="46" rx="5" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.5" />',
    '      <text x="601" y="260" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="600">TRM_1 → 共享 LMHead 预测 x_(t+2)</text>',

    '      <rect x="476" y="298" width="250" height="46" rx="5" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.4" />',
    '      <text x="601" y="326" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="600">推理复用：原生零成本投机草稿头</text>',

    '      <line x1="601" y1="134" x2="601" y2="150" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#b1-f3-arrow)" />',
    '      <line x1="601" y1="212" x2="601" y2="228" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#b1-f3-arrow)" />',
    '      <line x1="601" y1="278" x2="601" y2="294" stroke="var(--diag-line)" stroke-width="1.8" stroke-dasharray="6,4" marker-end="url(#b1-f3-dash)" />',

    '      <line x1="26" y1="384" x2="66" y2="384" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#b1-f3-arrow)" />',
    '      <text x="76" y="389" fill="var(--diag-ink)" font-size="13">实线：前向特征与原始门控数据流</text>',
    '      <line x1="396" y1="384" x2="436" y2="384" stroke="var(--diag-line)" stroke-width="1.8" stroke-dasharray="6,4" marker-end="url(#b1-f3-dash)" />',
    '      <text x="446" y="389" fill="var(--diag-ink-muted)" font-size="13">虚线：无梯度偏置控制与推理投机复用</text>',
    '    </svg>',
    '  </div>',
    '  <figcaption class="diagram-caption">图 B1-3：左为无辅助损失动态偏置与 Dropless Grouped GEMM 闭环（零 Token 丢弃且零 LM 梯度污染），右为 DeepSeek-V3 因果顺序 MTP 链及其推理投机解码复用。</figcaption>',
    '</figure>',

    '<h3 id="b1-engram-mhc-qwen4">3. 第四与第五维度扩展：条件查表记忆、新型残差拓扑、循环深度（Looped）与 2026-12 旗舰混合全景</h3>',
    '<p>在注意力压缩（MLA / 稀疏 / 混合线性）与 MoE 条件计算之外，2026 年开放权重旗舰架构在<strong>容量解耦（查表记忆）</strong>、<strong>残差拓扑</strong>与<strong>免增参数循环计算深度（Looped Transformer）</strong>三条全新正交轴上全面爆发，形成五大标志性生产范式：</p>',
    '<ul>',
    '  <li><strong>条件查表记忆（Engram / PLE）——与 MoE 正交的“第四维度稀疏性”</strong>：',
    '    <ul>',
    '      <li><strong>DeepSeek Engram（<code>arXiv:2601.07372</code>）</strong>：以多哈希 N-gram <code>O(1)</code> 查表 + 上下文门控承接静态短语/实体/句法记忆，把“记知识”从 HBM 与深层 FFN 中剥离；因索引仅取决于输入 Token ID，百亿至近两千亿查表可常驻 Host DRAM 并经 PCIe 异步预取掩盖延迟（<strong>DeepSeek-V4.1-Flash</strong> 在第 1、14 层挂载 <code>196B</code> Engram）。</li>',
    '      <li><strong>Qwen4 Host-RAM PLE（Per-Layer N-gram Embedding）</strong>：在 <strong>Qwen4-35B-A3B</strong> 中配置 <strong><code>~20.5B</code>（标称 <code>20B</code>）</strong> 主机内存 N-gram 表（每 Token 查 16 行：8 个 bigram + 8 个 trigram + 短卷积门控），旗舰 <strong>Qwen4-Max</strong> 进一步扩展至 <code>328B</code> N-gram 表。</li>',
    '    </ul>',
    '  </li>',
    '  <li><strong>新型残差拓扑三足鼎立（DeepSeek mHC · Kimi Block AttnRes · Qwen4 Gated Residuals）</strong>：',
    '    <ul>',
    '      <li><strong>DeepSeek mHC（流形约束超连接，<code>arXiv:2512.24880</code>）</strong>：通过 20 步 <strong>Sinkhorn-Knopp 迭代</strong>将 4 流跨流混合矩阵 <code>H_res ∈ R^(4×4)</code> 投影至双随机流形（Birkhoff Polytope），把无约束 HC 的 <code>3,000×</code> 信号爆炸压回约 <strong><code>~1.6×</code></strong>，叠加算子融合仅增约 <strong><code>6.7%</code></strong> 训练开销。</li>',
    '      <li><strong>Kimi Block Attention Residuals（AttnRes，<code>arXiv:2603.15031</code>）</strong>：直指标准 PreNorm 固定单位权重叠加导致的深层表征稀释，将深度维残差替换为<strong>对前序层块输出的可学习、输入相关 Softmax 注意力汇聚</strong>；<code>Block AttnRes</code> 按块缓存表征并结合两阶段流水线通信，几乎零显存膨胀即可落地万亿模型。</li>',
    '      <li><strong>Qwen4 4 流 Gated Residuals（<code>arXiv:2608.30320</code>）</strong>：以可学习通道门控稳定多流汇聚，并与 Muon 优化器协同抬升最优学习率与批大小。</li>',
    '    </ul>',
    '  </li>',
    '  <li><strong>免增参数循环计算深度（Looped Transformer）进入旗舰生产：GLM-5.4（2026-11-23 发布 / 12-23 开源权重）</strong>：',
    '    <ul>',
    '      <li><strong>78 存储层 → 106 执行层</strong>：<strong>GLM-5.4（<code>754B</code> 总参 / <code>~32B</code> 激活，1M 原生多模态，MXFP8 权重，256 选 8 + 1 共享 MoE）</strong>由 GLM-5（<code>arXiv:2602.15763</code>，744B-A40B）继续训练演化，前 <code>26</code> 层 Prelude + <strong>中间 <code>28</code> 层共享权重循环执行 <code>2</code> 轮</strong> + 后 <code>24</code> 层 Coda，仅需约 <code>+10%</code> 额外训练算力即显著拉升长链推理深度，并在 GPQA/MMLU-Pro 上把显式 CoT 输出长度压缩 <strong><code>10–14%</code></strong>（将部分显式思考转移进隐式循环深度）。</li>',
    '      <li><strong>三项万亿级循环稳态设计</strong>：① <strong>门控渐进残差更新（Gated Progressive Updates）</strong>：每轮配独立每 Token 门控 <code>β = σ(gate(RMSNorm(x)))</code>，首轮保守建全局上下文、次轮开闸精修，杜绝循环激活范数爆炸；② <strong>两库混合 KV Cache</strong>：次轮在 512 维潜空间经 <code>merge_attn_states</code> 同时注意首轮稀疏选中的 Top-2048 全局 KV 库 + 次轮自持的 <code>128</code>-token 局部滑窗库，1M 上下文下新增循环几乎零全量 KV 成本；③ <strong>稀疏索引复用（Sparse Index Reuse）</strong>：每 4 层配 1 个 DSA 索引器，次轮零开销复用首轮索引。</li>',
    '    </ul>',
    '  </li>',
    '  <li><strong>2026-12 旗舰开放权重混合架构全景（含 12 月 24–26 日最新开源与欧美混合路线）</strong>：',
    '    <ul>',
    '      <li><strong>DeepSeek-V4.1-Flash（<code>arXiv:2609.19969</code>）&amp; <code>V4.1-Flash-1214</code>（2026-12-14）</strong>：从 V4 的 CSA/HCA（V4-Pro <code>1.6T / 49B</code>，1M FLOPs/KV 降至 V3.2 的 <code>27%/10%</code>）进一步演进为 <strong>Causal Encoder-Decoder（CED）非对称架构</strong>（20 层因果编码器 + 20 层解码器共 40 层，384 路由 FP4-E2M1 专家 Top-6 + 4 流 mHC + 196B Engram）：<strong>Prefill 仅激活 <code>8B</code>、Decode 激活 <code>16B</code></strong>，精准适配输入重度 Agent 负载；叠加 <strong>CSA2 跨层 KV 复用 + FP4 KV</strong> 将常驻 HBM 全局 KV 压至惊人的 <strong><code>890 B/tok</code></strong>（V4-Flash 的 <code>~1/4</code>），<strong>SWA Bounded Replay</strong> 将 SSD/Host 持久 KV 压至 <code>~1/8</code>（45T 多模态预训练；12 月 14 日 <code>1214</code> 版进一步引入 NVIDIA + Ascend 950DT 联合训练与递归自改进内核评测）。</li>',
    '      <li><strong>Kimi K3（<code>arXiv:2607.24653</code>）→ K3.1 Pro（2026-10-23）→ K3.2 Flash（2026-12-22）</strong>：<strong>2.8T 总参 / 104B 激活</strong>，1M 原生视觉，93 层为 <strong>69 层 KDA + 24 层 Gated MLA</strong>（K3.1 Pro 将 24 层 Gated MLA 升级为 <strong>Gated DSA 稀疏注意</strong>）+ <strong>Block AttnRes</strong> + <strong>Stable LatentMoE（896 选 16 专家，MXFP4/MXFP8 QAT）</strong>，相对 Kimi K2 取得约 <strong><code>2.5×</code> 缩放效率</strong>；12 月 22 日推出的 <strong>Kimi K3.2 Flash</strong> 主打 1M 多模态低价高速（适配 Ascend 950DT / Zhenwu M890），定位 K3.1 Pro 编排器下的并行子 Agent 执行器。</li>',
    '      <li><strong>MiniMax M4（2026-12-03）</strong>：<strong>2.74T 总参 / 66B 激活</strong>，1M 原生多模态，全 68 层采用 <strong>MSA2（MiniMax Sparse Attention 2）</strong>——KV 共享 MQA + 细粒度块稀疏 + 压缩多头索引器 + <strong>2 层前瞻索引预测</strong>，实现 <strong><code>4×</code> KV 压缩</strong>与 <strong><code>4.48×</code> Prefill / <code>8×</code> Decode 吞吐</strong>，并配合 <strong>MFlashKV</strong> 用 2 层前瞻隐藏 SSD KV 预取延迟（后训练将相当于预训练 <strong><code>20%</code></strong> 的算力投入 CISPO RL 融合 28 个领域专家）。</li>',
    '      <li><strong>Qwen4-35B-A3B（2026-12-04）&amp; Qwen4-Max（2026-11-16）</strong>：<code>Qwen4-35B-A3B</code> 原生支持文本/图像/视频多模态与可调 <code>reasoning_effort</code>（<code>xhigh/high/low/none</code>），40 层融合 <strong>10 × [3 层 GDN + 1 层 QSA（4-token 均值分组索引，至多选 512 组即 ≤2,048 tokens）]</strong> + <strong>256 选 8 MoE（35B 骨干，<code>3B</code> 标称 / <code>~3.8B</code> 实测激活）</strong> + <strong><code>~20.5B</code> Host-RAM PLE</strong>（总计 ~56B）+ <strong>4 流 Gated Residuals</strong> + <strong>原生 NVFP4 KV（<code>1M</code> 仅 <code>8 GiB</code>）</strong> + <strong><code>3-token</code> MTP（2B）</strong>；同构旗舰 <strong>Qwen4-Max</strong> 扩至 <strong><code>2.4T / 71B</code> 激活 + <code>328B</code> N-gram</strong>，1M 视觉多模态。</li>',
    '      <li><strong>Ant Group <code>inclusionAI/Ling-3.3-flash</code>（2026-12-26，MIT 开源）</strong>：<strong>560B 总参 / 25B 激活</strong>，原生支持文本/图像/视频与 <strong><code>1M</code> 上下文</strong>；72 层采用极具代表性的 <strong><code>7:1</code> 混合线性—稀疏比（63 层 KDA + 9 层 CSA 稀疏注意）</strong>，4 层稠密 + 512 路由 Top-8 + 1 共享 MoE，32 头索引器（<code>4×</code> 压缩、Top-k <code>2,048</code>），词表 <code>157,184</code>，提供 FP8/BF16 与配套 <strong><code>DSpark</code> 投机草稿器</strong>（<code>Ling-3.3-flash-dspark</code>，块长 4、单步 5 草稿 Token）。在尺寸与上代 <code>Ling-3.2-flash</code> 完全一致的前提下，AA Intelligence Index v5.1.1 跃升至 <strong><code>41</code>（<code>+11</code> 分）</strong>、HLE Diamond 从 <code>18.5</code> 翻倍至 <strong><code>37.1</code></strong>、Terminal-Bench-Science 达 <strong><code>39.0%</code></strong>，AA-Omniscience 幻觉率直降 <strong><code>-40%</code></strong>（<code>34.7% → 20.8%</code>）。</li>',
    '      <li><strong>Tencent <code>tencent/Hy4.1-flash</code>（2026-12-24 开源）</strong>：<strong>220B 总参</strong>（<code>155.5B</code> 骨干 + <strong><code>63.5B</code> Host Engram N-gram 表</strong> + <code>0.43B</code> <code>SigLIP2-So400m-Patch16-Res512</code> 视觉塔 + <code>0.85B</code> <code>DFly2.1</code> 草稿器）/ <strong><code>~12B</code> 激活</strong>（<code>11.3B</code> 文本 + <code>0.43B</code> 视觉），<code>1M</code> 图文上下文。42 层（1 稠密 + 41 MoE）把五大前沿机制精准拼装为一体：<strong>4 流 iHC 残差</strong> + <strong><code>1:3</code> Sparse（IndexPool Top-2048）与 SWA（512）</strong>（<code>12</code> 层稀疏 + <code>30</code> 层 SWA <strong>全部统一表示为 <code>kv_lora_rank = 512</code> 的 MLA + 交错 MRoPE</strong>！）+ <strong>LatentMoE</strong>（512 选 16 + 1 共享，潜维 <code>1,536</code>）+ 第 <code>1, 11, 21, 31</code> 层四组 <strong>Engram</strong>（8 哈希头 × 10.3M 词表）+ 内置 5 层 <strong><code>DFly2.1</code> 投机草稿器</strong>直接通过 <code>KV Share + Index Share</code> 零额外 KV 显存复用主干缓存；实测 <strong><code>74.9%</code> OSWorld 2.1</strong>、<strong><code>57.8</code> SuperGPQA Base</strong>。</li>',
    '      <li><strong>Amazon Ergo（2026-12-01 发布 / 12-22 vLLM 稀疏核）</strong>：<strong>1.1T / 55B 激活</strong>（256 选 8 MXFP4 路由 + 1 共享 BF16；3:1 512-tok SWA），原生采用 <strong><code>ReLU²</code></strong> 激活，路由专家 GEMM2 输入天然含 <strong><code>84–97%</code> 精确零值</strong>，无剪枝实现 <strong><code>7–16%</code></strong> Decode 加速。</li>',
    '      <li><strong>2026 Q4 欧美与独立实验室开放权重阵营</strong>：① <strong>NVIDIA <code>Nemotron 3.5 Super VL</code>（120B-A12B）与 <code>Lightning</code>（30B-A3B，<code>arXiv:2610.38095</code>，10-28）</strong>：Mamba-Transformer 混合 + LatentMoE + 2 层共享权重 MTP + MOPD 蒸馏 + 原生 NVFP4（<code>99.62%</code> BF16 精度恢复，以较 Nemotron 3 Ultra 少 <code>4.6×</code> 激活参数拿到 <code>51.78%</code> SWE-bench Pro）；② <strong>Reflection <code>Beam 1.0</code>（501.3B-A23.4B，Apache 2.0，<code>arXiv:2611.26358</code>）</strong>：52 层（3 稠密 + 49 MoE，256 专家）+ Gated GQA / SWA + <code>1M</code> 上下文 + Modified Harmony 模板，斩获 <code>97.7%</code> AIME 2026、<code>90.6%</code> GPQA Diamond、<code>76.5%</code> SWE-bench Pro v2-Hard 与 <code>36.0%</code> 无工具 HLE；③ <strong>Mistral <code>Mistral Large 4</code>（1.05T-A52B）</strong>：128 选 4 + 1 共享 MoE、<code>1M</code> 多模态（Pixtral ViT），于 3,800 张 GB200 上训练并内置 3 层 MLA <code>DSpark</code> 草稿器（<code>1.9×</code> 提速）；④ <strong>Meta <code>Muse Spark Open</code>（816B-A42B，10-15）与 <code>Muse Glimmer 1.5</code>（29.6B 稠密多模态，Apache 2.0，12-18）</strong>（39 SWA + 13 全局 NoPE、<code>1M</code> 上下文、NVFP4/INT4 + DFlash-2，AA Index <code>34</code>），以及 <strong><code>thinkingmachines/Inkling-2-Mini</code></strong>（26B-A5.4B 3× 循环 MoE + Block AttnRes）与 <strong>AllenAI <code>Olmo 3</code>（<code>arXiv:2512.13961</code>）/ <code>Olmo Hybrid</code> / <code>Olmo-core 3</code></strong> 全透明开源栈。</li>',
    '    </ul>',
    '  </li>',
    '</ul>',

    '<div class="formula-card">',
    '  <div class="formula-header">',
    '    <span>第四维度稀疏（Engram）、多流/注意力残差（mHC / AttnRes）与循环门控核心方程</span>',
    '    <span class="formula-tag">ENGRAM · MHC · ATTNRES · LOOP · B1</span>',
    '  </div>',
    '  <div class="formula-expr">' +
    '① Engram / PLE 查表： e_t = Concat_k Lookup(E_k, hash_k(x_(t-n+1..t))),   h_t ← h_t + σ(W_g h_t) ⊙ (W_v e_t)\n' +
    '② mHC 多流残差：      X_(l+1) = P_Birkhoff(H_res^(l)) · X_l + H_post^(l) · F_l(H_pre^(l) · X_l)\n' +
    '③ Block AttnRes：     h_l = Σ_(b≤l) softmax_b(q_lᵀ RMSNorm(v_b)) · v_b   （深度维输入相关选择性残差）\n' +
    '④ 循环门控更新：      x^(r) = x^(r-1) + σ(gate^(r)(RMSNorm(x^(r-1)))) ⊙ Block_loop(x^(r-1))\n' +
    '⑤ 百万上下文压缩轴：  KV 总量 ∝ (单条潜维 d_entry) × (序列/跨层压缩 1/m) × (非线性层占比 α_attn) × (比特宽 b_kv)' +
    '</div>',
    '  <dl class="formula-legend">',
    '    <div><dt>E_k, hash_k</dt><dd>多头哈希 N-gram 静态记忆表（可驻留 Host DRAM，每 Token <code>O(1)</code> 查表 + 异步预取）</dd></div>',
    '    <div><dt>P_Birkhoff vs AttnRes</dt><dd>mHC 用 Sinkhorn-Knopp 投影保证 <code>‖M‖_2 ≤ 1</code>；Block AttnRes 用深度 Softmax 消除 PreNorm 稀释</dd></div>',
    '    <div><dt>循环门控 β^(r)</dt><dd>GLM-5.4 首轮低门控建上下文、次轮高门控精修输出，配合两库混合 KV 防止显存随循环数倍增</dd></div>',
    '    <div><dt>五轴乘积压缩</dt><dd>MLA/MSA2 压 <code>d_entry</code>、CSA2 跨层复用压 <code>1/m</code>、GDN/KDA 压 <code>α_attn</code>、FP4/NVFP4 压 <code>b_kv</code>（DS-V4.1-Flash <code>890 B/tok</code>）</dd></div>',
    '  </dl>',
    '  <p class="formula-intuition"><strong>架构收敛直觉：</strong>2024 年我们在单一维度上优化注意力，2025 年叠加稀疏或混合线性，而到了 2026 年底，DeepSeek-V4.1-Flash、Qwen4、Kimi K3.1、MiniMax M4、GLM-5.4、Ling-3.3-flash 与 Hy4.1-flash 共同证明了“非对称 CED / 跨层块稀疏 / 线性状态 / 统一 MLA+SWA / FP4 KV / Host 条件查表 / 稳态多流与深度注意力残差 / 循环深度”可正交叠加，把百万上下文的显存与单 Token 算力双双压低一至两个数量级。</p>',
    '</div>',

    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr>',
    '        <th scope="col">架构代际与代表模型</th>',
    '        <th scope="col">KV 存储与<br>读取复杂度</th>',
    '        <th scope="col">残差、深度与<br>容量扩展轴</th>',
    '        <th scope="col">128K / 1M 关键<br>量化锚点</th>',
    '        <th scope="col">核心权衡与最佳落点</th>',
    '      </tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>Dense Attention（MHA / GQA）</strong><br>Llama-3 70B / Qwen2.5</td><td>存 <code>O(S)</code> · 读 <code>O(S)</code>（高常数）</td><td>单流 Pre-RMSNorm + 稠密/经典 MoE</td><td>DS-V3 反事实 MHA 128K <code>523.99 GB</code>；GQA-8 <code>32.75 GB</code></td><td>生态最通用，但 128K+ 高并发立即撞死 HBM 容量与带宽墙</td></tr>',
    '      <tr><td><strong>MLA 低秩潜空间</strong><br>DeepSeek-V2 / V3</td><td>存 <code>O(S)</code>（压缩 <code>57×–100×</code>）· 读 <code>O(S)</code></td><td>单流残差 + 256-choose-8 细粒度 MoE + 1-tok MTP</td><td>128K <code>9.21 GB</code>（BF16）/ <code>5.24 GB</code>（FP8）；Decode AI <code>424.6</code></td><td>32K–128K 黄金标杆；扩展到 1M 时条目数仍线性增长且 Prefill 仍为 <code>O(S²)</code></td></tr>',
    '      <tr><td><strong>CED + CSA2 + Engram</strong><br>DeepSeek-V4.1-Flash (2026-09/12)</td><td>CSA2 跨层复用 + <strong>FP4 KV</strong> + SWA Bounded Replay</td><td>20L+20L <strong>CED</strong>（<code>8B</code> Prefill / <code>16B</code> Decode）+ 4 流 mHC + <strong>196B Engram</strong></td><td>全局 HBM KV 仅 <strong><code>890 B/tok</code></strong>（1M ≈ <code>0.87 GiB</code>）；SSD KV 降至 <code>~1/8</code></td><td>输入重度长程 Agent 旗舰；非对称激活显著拉低 Prefill 成本</td></tr>',
    '      <tr><td><strong>Hybrid KDA + Gated DSA</strong><br>Kimi K3.1 Pro (2026-10)</td><td>69 KDA <code>O(1)</code> + 24 Gated DSA 块稀疏</td><td><strong>Block AttnRes</strong> + <strong>Stable LatentMoE</strong>（896 选 16，2.8T / 104B 激活）</td><td>较 K2 <strong><code>2.5×</code> 缩放效率</strong>；1M 多模态；配 K3.2 Flash 子代理</td><td>3T 级开源通用与长程代码编排器；权重体量与部署门槛较高</td></tr>',
    '      <tr><td><strong>MSA2 + MFlashKV</strong><br>MiniMax M4 (2026-12)</td><td>KV 共享 MQA + 2 层前瞻块稀疏 + SSD 卸载</td><td>68L 全稀疏 + 2.74T / 66B 激活 + 20% 预训算力 CISPO RL</td><td>KV 缩 <strong><code>4×</code></strong>；Prefill <strong><code>4.48×</code></strong> / Decode <strong><code>8×</code></strong></td><td>前瞻索引把 SSD 延迟藏进前序层算力，兼顾长上下文精度与吞吐</td></tr>',
    '      <tr><td><strong>Looped Transformer</strong><br>GLM-5.4 (2026-11 / 12-23 开源)</td><td>两库混合 KV（首轮 Top-2048 + 次轮 128-SWA）+ 索引复用</td><td><strong>78 存储层 → 106 执行层</strong>（28L×2）+ 门控渐进残差 + 754B / 32B</td><td>约 <code>+10%</code> 训练算力换深度；CoT 长度降 <strong><code>10–14%</code></strong></td><td>免增参数拉升复杂逻辑/泛化编程深度；需 Loop-PP 与循环槽展开支持</td></tr>',
    '      <tr><td><strong>Hybrid GDN + QSA + PLE</strong><br>Qwen4-35B-A3B / Qwen4-Max</td><td>75% GDN <code>O(1)</code> + 25% QSA 块稀疏 + 原生 NVFP4 KV</td><td>4 流 Gated Res + <strong><code>~20.5B</code> Host PLE</strong>（3B 标称 / <code>~3.8B</code> 激活）+ 3-tok MTP</td><td><strong>1M NVFP4 KV 仅 <code>8 GiB</code></strong>；Qwen4-Max <code>2.4T / 71B</code> + 328B N-gram</td><td>极致性价比与端云统一 1M 多模态 Agent；需 Host 异步查表与状态快照</td></tr>',
    '      <tr><td><strong>7:1 KDA + CSA + DSpark</strong><br>Ant Ling-3.3-flash (2026-12-26, MIT)</td><td>63 KDA <code>O(1)</code> + 9 CSA 块稀疏（Top-2048，4× 索引压缩）</td><td>560B / <strong>25B 激活</strong>（512 选 8 + 1 共享）+ 原生音视频 + DSpark 5-tok 草稿</td><td>1M 上下文；AA v5.1.1 = <strong><code>41</code></strong>（+11）；HLE Diamond <strong><code>37.1</code></strong>；幻觉 <code>-40%</code></td><td>高比例线性（87.5%）与稀疏锚点结合，MIT 商用友好低幻觉旗舰</td></tr>',
    '      <tr><td><strong>Unified MLA(Sparse+SWA) + Engram</strong><br>Tencent Hy4.1-flash (2026-12-24)</td><td>12 Sparse(Top-2048) + 30 SWA(512) <strong>全层 MLA 512</strong> + DFly2.1 KV/Index 共享</td><td>220B（155.5B + <strong>63.5B Engram</strong>）/ <strong>~12B 激活</strong> + 4 流 iHC + LatentMoE <code>16/512</code></td><td>1M 图文；DFly2.1 零新增 KV 显存；<strong><code>74.9%</code></strong> OSWorld 2.1</td><td>把 Engram、MLA、LatentMoE 与零额外显存草稿器合于 12B 激活预算</td></tr>',
    '      <tr><td><strong>Native Activation Sparsity</strong><br>Amazon Ergo (2026-12)</td><td>3:1 512-tok SWA + 全局注意</td><td>1.1T / 55B 激活（256 选 8 MXFP4）+ 原生 <strong><code>ReLU²</code></strong></td><td>GEMM2 输入 <strong><code>84–97%</code> 精确零</strong>；无剪枝提速 <strong><code>7–16%</code></strong></td><td>小中并发编码 Agent 显存带宽减负；大并发（&gt;96 请求）回退稠密路径</td></tr>',
    '      <tr><td><strong>Q4 欧美/混合开放权重</strong><br>Nemotron 3.5 / Beam 1.0 / Mistral Large 4 / Muse Glimmer 1.5</td><td>Mamba-2 混合 / Gated GQA+SWA / 3:1 SWA+NoPE</td><td>LatentMoE + 共享 MTP / 501B-A23B / 1.05T-A52B / 29.6B 稠密</td><td>Nemotron 3.5 <code>51.78%</code> SWE-Pro；Beam 1.0 <code>97.7%</code> AIME’26；Large 4 <code>1.9×</code> DSpark</td><td>NVFP4 / Apache-2.0 与 1M 原生多模态快速收敛，生态全面多极化</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',

    '<details class="optional-deep deep-derivation">',
    '  <summary>mHC Birkhoff 双随机流形谱范数守恒证明与 Engram Host-DRAM 异步预取延迟核算</summary>',
    '  <div class="optional-deep-body">',
    '    <p><strong>1. 为何双随机流形能把 <code>3,000×</code> 信号爆炸压回 <code>~1.6×</code>？</strong>设任意非负双随机矩阵 <code>M ∈ B_n</code>（每行和与每列和均为 <code>1</code>）。由 Birkhoff–von Neumann 定理，<code>M</code> 必可表示为置换矩阵的凸组合 <code>M = Σ_p α_p P_p</code>（<code>α_p ≥ 0, Σ α_p = 1</code>）。因每个置换矩阵正交且谱范数 <code>‖P_p‖_2 = 1</code>，由三角不等式立得 <code>‖M‖_2 ≤ Σ_p α_p ‖P_p‖_2 = 1</code>；进一步地，任意深层连乘 <code>∏_(l=1..L) M_l</code> 仍严格闭合于双随机流形 <code>B_n</code> 内，其最大奇异值恒不超过 <code>1</code>，从代数上封死了无约束 HC 的指数增益发散。</p>',
    '    <p><strong>2. 为何 20.5B–196B 条件查表放进 Host DRAM 不拖慢 GPU Decode？</strong>不同于 MoE 路由需要依赖上一层激活 <code>h_t</code> 才能动态决定访问哪几个专家（无法提前预取），Engram / Qwen4 PLE 的 N-gram 查表索引完全由<strong>输入 Token ID 窗口</strong>静态决定。在单步 Decode（或 Prefill 块）进入第 0 层之前，主机端即可发起 PCIe 异步 DMA 拷贝——即便单 Token 查 <code>16</code> 行、每行 <code>4 KB</code>（合计仅 <code>64 KB/tok</code>），在 PCIe Gen5 ×16（<code>~50 GB/s</code> 有效带宽）上传输耗时仅约 <strong><code>1.3 μs</code></strong>，远远短于第 0–1 层 GPU 前向耗时（数百微秒至毫秒级），实现近乎 <strong><code>100%</code> 通信—计算重叠隐藏</strong>！</p>',
    '  </div>',
    '</details>',

    '<h3 id="b1-block-diffusion">4. 非自回归新前沿：块扩散语言模型（Block-Diffusion LLM, dLLM）与混合自投机</h3>',
    '<div class="callout callout-info">',
    '  <p class="callout-title">突破“一次前向只吐 1 个 Token”的物理天花板 · 2026 块扩散语言模型（dLLM）工程落地</p>',
    '  <p>标准自回归（AR）解码受制于严格的从左到右串行依赖，每次遍历几十 GB 权重只能产出 1 个 Token（即便配合 MTP 投机也多在 <code>2–5</code> tok/步）。2026 年下半年，<strong>半自回归块扩散语言模型（Block-Diffusion LLM, dLLM）</strong>——块间保持因果 KV Cache 复用、块内执行双向并行掩码去噪——从纯学术原型跃升为可商用高速生成范式，形成三条关键工程路线：</p>',
    '  <ul>',
    '    <li><strong>从 AR 基座低成本改编为高速块扩散：Google DeepMind <code>DiffusionGemma-26B-A4B</code>（<code>arXiv:2608.00146</code>，Apache 2.0）</strong>：直接基于 <code>Gemma 4 26B-A4B</code>（<code>25.2B</code> 总参 / <code>3.8B</code> 激活），仅消耗<strong>不足原 AR 预训练 <code>10%</code> 的 Token 预算</strong>完成两阶段转换（Stage 1 块内双向去噪 SFT → Stage 2 强化学习 + 采样器蒸馏），在不牺牲思考链、原生多模态、<code>256K</code> 上下文与 <strong>AR 逐字回退能力</strong>的前提下，每次前向并行精炼 <code>256</code>-token 块并稳定产出 <strong><code>~20</code> tok/forward pass</strong>，在<strong>单张 H100</strong> 上飙出惊人的 <strong><code>~1,500</code> output tok/s</strong>！</li>',
    '    <li><strong>单骨干联合优化 AR + 块扩散自投机：Ant Group <code>inclusionAI/LLaDA3.0-Live</code>（<code>arXiv:2612.44721</code>，2026-12-28，Apache 2.0）</strong>：其 <code>Thinker</code>（<code>7.9B-A1.3B</code> MoE）在同一套共享参数上同时联合优化自回归目标与块扩散去噪目标，推理期以块扩散并行起草、AR 路径自校验实现<strong>零外挂草稿模型自投机（<code>2.63</code> tok/forward pass）</strong>，端到端驱动 <code>~10 ms</code> 首帧延迟的全双工语音交互（详见 <a class="cross-link" href="#b8/b8-connector-omni">↗ B8 全双工语音架构</a>）。</li>',
    '    <li><strong>dLLM 后训练生态与代码理解实证边界（<code>DARE</code> <code>arXiv:2604.04215</code> · <code>arXiv:2612.42245</code>）</strong>：2026 年 <code>DARE</code> 打通了 dLLM 的直接策略优化 RL，<strong><code>Axolotl v0.21–0.22</code></strong> 已原生内置 <code>diffusion_lm:</code> 训练管线；与此同时，2026 年 12 月 25 日 Dong 等人对 9 款 dLLM 与 7 款 AR 模型的系统代码评测（<strong><code>arXiv:2612.42245</code></strong>）提示了一个关键工程教训——dLLM 凭借块内双向视野在代码摘要等全局理解任务上经调优解码可取得 <strong><code>+19.7%</code> BLEU / <code>+30.6%</code> ROUGE-L</strong> 优势（配合仓库工具时 <code>Mercury 2</code> 在 SWE-QA-Pro 上由 <code>29.98</code> 跃升至 <code>39.22/50</code>），但其质量对 <strong>5 项解码旋钮（块长、重掩码策略、置信度阈值、步数、温度）高度敏感</strong>，线上必须做与 AR 截然不同的解码网格校准。</li>',
    '  </ul>',
    '</div>',

    '<h2 id="b1-quant">五、数量级估算、128K KV 显存总账与交互实验室</h2>',
    '<p>严格贯彻十进制 <code>GB = 10⁹ B</code> 与二进制 <code>GiB = 2³⁰ B</code> 并列标注以及 <strong><code>128K = 128 × 1,024 = 131,072</code> tokens</strong> 口径，我们将 2024–2026 七种最具代表性的注意力架构放在同一把标尺下完成精确 KV 账本清算（同步对照 <a class="cross-link" href="#overview/kv-comparison">↗ 导读页 KV 对照表</a>）：</p>',

    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr>',
    '        <th scope="col">架构与精度配置</th>',
    '        <th scope="col">每层每 Token 精确布局</th>',
    '        <th scope="col" class="num">单 Token<br>精确字节</th>',
    '        <th scope="col" class="num">128K (131,072)<br>总显存</th>',
    '        <th scope="col" class="num">相对 MHA<br>压缩比</th>',
    '        <th scope="col" class="num">Decode AI<br>(B=1)</th>',
    '      </tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr>',
    '        <td>DeepSeek-V3 · 反事实 MHA (BF16)</td>',
    '        <td><code>L=61, 2×128×128×2 = 65,536 B</code></td>',
    '        <td class="num">3,997,696 B</td>',
    '        <td class="num">523.99 GB (488.00 GiB)</td>',
    '        <td class="num">1.00× (基准)</td>',
    '        <td class="num">1.00 FLOPs/B</td>',
    '      </tr>',
    '      <tr>',
    '        <td>DeepSeek-V3 · 反事实 GQA-8 (BF16)</td>',
    '        <td><code>L=61, 2×8×128×2 = 4,096 B</code></td>',
    '        <td class="num">249,856 B</td>',
    '        <td class="num">32.75 GB (30.50 GiB)</td>',
    '        <td class="num">16.00× (-93.75%)</td>',
    '        <td class="num">16.00 FLOPs/B</td>',
    '      </tr>',
    '      <tr>',
    '        <td>Gemma-3 27B · 5:1 SWA (BF16)</td>',
    '        <td><code>10G + 52L(W=1024) × 8,192 B</code></td>',
    '        <td class="num">均摊 85,248 B</td>',
    '        <td class="num">11.17 GB (10.41 GiB)</td>',
    '        <td class="num">5.96× vs 自身全层</td>',
    '        <td class="num">受限于局部窗</td>',
    '      </tr>',
    '      <tr>',
    '        <td><strong>DeepSeek-V3 · MLA (BF16)</strong></td>',
    '        <td><code>L=61, (512 + 64)×2 = 1,152 B</code></td>',
    '        <td class="num"><strong>70,272 B</strong></td>',
    '        <td class="num"><strong>9.21 GB (8.58 GiB)</strong></td>',
    '        <td class="num"><strong>56.89× (-98.24%)</strong></td>',
    '        <td class="num"><strong>241.78 FLOPs/B</strong></td>',
    '      </tr>',
    '      <tr>',
    '        <td><strong>DeepSeek-V3 · FlashMLA (FP8)</strong></td>',
    '        <td><code>L=61, 512+128+16 = 656 B</code></td>',
    '        <td class="num"><strong>40,016 B</strong></td>',
    '        <td class="num"><strong>5.24 GB (4.88 GiB)</strong></td>',
    '        <td class="num"><strong>99.90× (-99.00%)</strong></td>',
    '        <td class="num"><strong>424.59 FLOPs/B</strong></td>',
    '      </tr>',
    '      <tr>',
    '        <td><strong>Qwen3-Next 80B · 3:1 GDN+GQA</strong></td>',
    '        <td><code>12 GQA-2(256) + 36 GDN 定长态</code></td>',
    '        <td class="num">24,576 B + 36 MiB</td>',
    '        <td class="num"><strong>3.26 GB (3.04 GiB)</strong></td>',
    '        <td class="num"><strong>160.7× vs DS-MHA</strong></td>',
    '        <td class="num">75% 常数 O(1)</td>',
    '      </tr>',
    '      <tr>',
    '        <td><strong>DeepSeek-V4.1-Flash · CSA2 + FP4</strong></td>',
    '        <td><code>40L CED 跨层复用 + FP4 全局 KV</code></td>',
    '        <td class="num"><strong>890 B/tok</strong><br>(全局 HBM)</td>',
    '        <td class="num"><strong>116.7 MB</strong><br>(111.3 MiB)</td>',
    '        <td class="num"><strong>4,492×</strong><br>vs DS-MHA</td>',
    '        <td class="num">1M 仅 0.87 GiB</td>',
    '      </tr>',
    '    </tbody>',
    '  </table>',
    '</div>',
    '<p class="table-note">*注：Gemma-3 27B 自身全全局基线为 <code>66.57 GB (62.00 GiB)</code>，5:1 SWA 实测压缩 <code>5.96× (-83.22%)</code>（连续 <code>1/6+5/6</code> 公式对应 <code>5.77× / -82.68%</code>）。DeepSeek-V3 FlashMLA FP8 单请求 128K 需 <code>5.24 GB</code>，而 DeepSeek-V4.1-Flash 的 CSA2 跨层复用 + FP4 全局 KV 将 HBM 常驻降至 <code>890 B/tok</code>（<code>128K = 116.65 MB / 111.25 MiB</code>，<code>1M = 0.93 GB / 0.87 GiB</code>，另有定长 SWA 窗口缓存）。</p>',

    '<p>在下方交互式 <strong>Lab 4（Attention / RoPE-YaRN / MoE 路由实验室）</strong>中，你可以实时切换 MHA/GQA/MLA 与 FlashMLA 维度观察算术强度跃迁，调节 YaRN 扩展倍率验证 <code>21 / 25 / 18</code> 波长分带与 <code>1.3466</code> 温度系数，并亲自对比 Aux-Loss 与 Aux-Loss-Free 动态偏置在 60 步内的负载收敛曲线（也可前往 <a class="cross-link" href="#labs/calc-4">↗ 独立实验室全屏视图</a>）：</p>',
    '<div class="lab-mount" data-lab="calc-4"></div>',

    '<h2 id="b1-code">六、生产级 PyTorch 核心代码三联：MLA 双路径、KDA/Dropless MoE 与因果 MTP</h2>',
    '<p>下面三个可独立通过语法检验的 PyTorch 模块对应本章最核心的架构工程契约：<strong>① MLA Prefill 解压与 Decode 权重吸收双路径切换</strong>（展示同一组参数如何动态切换防止 4× FLOP 退化）；<strong>② Kimi Linear KDA 逐通道对角 Delta 递推 + DeepSeek-V3 无辅助损失路由与 Dropless Grouped GEMM Token 重排</strong>；<strong>③ 因果顺序 MTP 联合损失模块</strong>。</p>',

    '<div class="code-tabs" data-code-tabs>',
    '  <div class="code-tablist" role="tablist" aria-label="B1 核心架构生产级 PyTorch 实现切换">',
    '    <button type="button" role="tab" aria-selected="true">MLA 双路径模块 (python)</button>',
    '    <button type="button" role="tab" aria-selected="false">KDA + Dropless MoE (python)</button>',
    '    <button type="button" role="tab" aria-selected="false">因果顺序 MTP 链 (python)</button>',
    '  </div>',
    '  <div class="code-tab-panel" role="tabpanel">',
    '    <pre class="code-block" data-title="mla_dual_path.py"><code data-lang="python">import math\n' +
    'import torch\n' +
    'import torch.nn as nn\n' +
    'import torch.nn.functional as F\n' +
    '\n' +
    'class DeepSeekMLA(nn.Module):\n' +
    '    """DeepSeek-V3 风格 MLA：Prefill 显式解压 vs Decode 结合律权重吸收。"""\n' +
    '\n' +
    '    def __init__(self, d_model=7168, n_heads=128, d_c=512, d_cq=1536, d_hc=128, d_hr=64):\n' +
    '        super().__init__()\n' +
    '        self.n_heads, self.d_c, self.d_hc, self.d_hr = n_heads, d_c, d_hc, d_hr\n' +
    '        self.scale = 1.0 / math.sqrt(d_hc + d_hr)  # 1 / sqrt(192)\n' +
    '        self.w_dq = nn.Linear(d_model, d_cq, bias=False)\n' +
    '        self.q_norm = nn.RMSNorm(d_cq)\n' +
    '        self.w_uq = nn.Linear(d_cq, n_heads * d_hc, bias=False)\n' +
    '        self.w_qr = nn.Linear(d_cq, n_heads * d_hr, bias=False)\n' +
    '        self.w_dkv = nn.Linear(d_model, d_c, bias=False)\n' +
    '        self.kv_norm = nn.RMSNorm(d_c)\n' +
    '        self.w_kr = nn.Linear(d_model, d_hr, bias=False)\n' +
    '        self.w_uk = nn.Linear(d_c, n_heads * d_hc, bias=False)\n' +
    '        self.w_uv = nn.Linear(d_c, n_heads * d_hc, bias=False)\n' +
    '        self.w_o = nn.Linear(n_heads * d_hc, d_model, bias=False)\n' +
    '\n' +
    '    def _project_q(self, h):\n' +
    '        B, T, _ = h.shape\n' +
    '        c_q = self.q_norm(self.w_dq(h))\n' +
    '        q_c = self.w_uq(c_q).view(B, T, self.n_heads, self.d_hc)\n' +
    '        q_r = self.w_qr(c_q).view(B, T, self.n_heads, self.d_hr)\n' +
    '        return q_c, q_r\n' +
    '\n' +
    '    def compress_kv(self, h):\n' +
    '        # HBM KV Cache 唯一持久化态：c_kv [B, S, 512] 与共享 k_r [B, S, 64]\n' +
    '        return self.kv_norm(self.w_dkv(h)), self.w_kr(h)\n' +
    '\n' +
    '    def forward_prefill_decompressed(self, h, rope_fn):\n' +
    '        """算力受限 Prefill：显式解压 K^C/V，保持 d_h^C=128 规避 4x 吸收 FLOP 膨胀。"""\n' +
    '        B, S, _ = h.shape\n' +
    '        q_c, q_r = self._project_q(h)\n' +
    '        c_kv, k_r = self.compress_kv(h)\n' +
    '        q_r, k_r = rope_fn(q_r), rope_fn(k_r.unsqueeze(2)).expand(-1, -1, self.n_heads, -1)\n' +
    '        k_c = self.w_uk(c_kv).view(B, S, self.n_heads, self.d_hc)\n' +
    '        v_c = self.w_uv(c_kv).view(B, S, self.n_heads, self.d_hc)\n' +
    '        q = torch.cat([q_c, q_r], dim=-1).transpose(1, 2)  # [B, H, S, 192]\n' +
    '        k = torch.cat([k_c, k_r], dim=-1).transpose(1, 2)\n' +
    '        v = v_c.transpose(1, 2)\n' +
    '        out = F.scaled_dot_product_attention(q, k, v, is_causal=True, scale=self.scale)\n' +
    '        return self.w_o(out.transpose(1, 2).reshape(B, S, -1)), (c_kv, k_r[:, :, 0, :])\n' +
    '\n' +
    '    def forward_decode_absorbed(self, h_step, cache_c_kv, cache_k_r, rope_fn):\n' +
    '        """带宽受限 Decode：将 W_uk 吸收到 Query、W_uv 吸收到输出端，HBM 零展开。"""\n' +
    '        B, _, _ = h_step.shape\n' +
    '        q_c, q_r = self._project_q(h_step)                 # [B, 1, H, 128/64]\n' +
    '        q_r = rope_fn(q_r).squeeze(1)                      # [B, H, 64]\n' +
    '        w_uk = self.w_uk.weight.view(self.n_heads, self.d_hc, self.d_c)\n' +
    '        w_uv = self.w_uv.weight.view(self.n_heads, self.d_hc, self.d_c)\n' +
    '        q_abs = torch.einsum("bhd,hdc-&gt;bhc", q_c.squeeze(1), w_uk)\n' +
    '        score_c = torch.einsum("bhc,bsc-&gt;bhs", q_abs, cache_c_kv)\n' +
    '        score_r = torch.einsum("bhr,bsr-&gt;bhs", q_r, cache_k_r)\n' +
    '        attn = F.softmax((score_c + score_r) * self.scale, dim=-1)\n' +
    '        u_latent = torch.einsum("bhs,bsc-&gt;bhc", attn, cache_c_kv)\n' +
    '        o_head = torch.einsum("bhc,hdc-&gt;bhd", u_latent, w_uv)\n' +
    '        return self.w_o(o_head.reshape(B, 1, -1))</code></pre>',
    '  </div>',
    '  <div class="code-tab-panel" role="tabpanel" hidden>',
    '    <pre class="code-block" data-title="kda_and_dropless_moe.py"><code data-lang="python">import torch\n' +
    'import torch.nn as nn\n' +
    'import torch.nn.functional as F\n' +
    '\n' +
    'def kda_decode_step(state, q_t, k_t, v_t, log_decay_f, beta_t):\n' +
    '    """Kimi Linear KDA 单步 O(1) 递推：逐通道对角衰减 F_t + 秩一 Delta 覆写。\n' +
    '    state: [B, H, d_k, d_v]; q_t, k_t, log_decay_f: [B, H, d_k]; v_t: [B, H, d_v].\n' +
    '    """\n' +
    '    k_unit = F.normalize(k_t, p=2.0, dim=-1, eps=1e-6)           # ||k_t||_2 = 1 保稳态\n' +
    '    f_diag = torch.exp(log_decay_f.clamp(max=0.0)).unsqueeze(-1) # F_t = diag(f_t) in (0,1]\n' +
    '    decayed = state * f_diag                                     # 逐通道精细遗忘旧记忆\n' +
    '    old_val = torch.einsum("bhkv,bhk-&gt;bhv", decayed, k_unit)\n' +
    '    delta_err = v_t - old_val                                    # 计算键值覆写残差\n' +
    '    write_term = torch.einsum("bhk,bhv-&gt;bhkv", beta_t * k_unit, delta_err)\n' +
    '    new_state = decayed + write_term                             # O(d_k * d_v) 常数状态\n' +
    '    y_t = torch.einsum("bhkv,bhk-&gt;bhv", new_state, q_t)\n' +
    '    return y_t, new_state\n' +
    '\n' +
    'class AuxLossFreeDroplessRouter(nn.Module):\n' +
    '    """DeepSeek-V3 无辅助损失动态偏置路由 + MegaBlocks Dropless 重排索引构造。"""\n' +
    '\n' +
    '    def __init__(self, d_model=7168, num_experts=256, top_k=8, bias_gamma=1e-3):\n' +
    '        super().__init__()\n' +
    '        self.num_experts = num_experts\n' +
    '        self.top_k = top_k\n' +
    '        self.bias_gamma = bias_gamma\n' +
    '        self.gate = nn.Linear(d_model, num_experts, bias=False)\n' +
    '        self.register_buffer("expert_bias", torch.zeros(num_experts))\n' +
    '\n' +
    '    def forward(self, x_flat):\n' +
    '        # x_flat: [T, d] -&gt; 返回紧凑重排索引、每专家 token 数与无偏置归一化门控\n' +
    '        raw_affinity = torch.sigmoid(self.gate(x_flat))          # [T, E]\n' +
    '        biased_scores = raw_affinity + self.expert_bias.unsqueeze(0)\n' +
    '        _, topk_idx = torch.topk(biased_scores, k=self.top_k, dim=-1)\n' +
    '        # 关键不变式：门控融合权重只使用原始 raw_affinity，绝不混入 expert_bias\n' +
    '        topk_weights = raw_affinity.gather(-1, topk_idx)\n' +
    '        topk_weights = topk_weights / (topk_weights.sum(dim=-1, keepdim=True) + 1e-9)\n' +
    '\n' +
    '        # MegaBlocks Dropless 重排：按专家 ID 排序，0.00% Token 丢弃\n' +
    '        flat_experts = topk_idx.reshape(-1)                      # [T * K]\n' +
    '        perm = torch.argsort(flat_experts, stable=True)\n' +
    '        token_ids = perm // self.top_k                           # 原 Token 行索引\n' +
    '        expert_counts = torch.bincount(flat_experts, minlength=self.num_experts)\n' +
    '        return token_ids, perm, expert_counts, topk_weights.reshape(-1)[perm]\n' +
    '\n' +
    '    @torch.no_grad()\n' +
    '    def step_bias_update(self, expert_counts, gamma_override=None):\n' +
    '        """步末无梯度积分反馈：超载减偏置，欠载加偏置（末期可设 gamma=0 冻结）。"""\n' +
    '        gamma = self.bias_gamma if gamma_override is None else gamma_override\n' +
    '        if gamma &lt;= 0.0:\n' +
    '            return\n' +
    '        avg_load = expert_counts.float().mean()\n' +
    '        load_sign = torch.sign(expert_counts.float() - avg_load)\n' +
    '        self.expert_bias.sub_(gamma * load_sign)</code></pre>',
    '  </div>',
    '  <div class="code-tab-panel" role="tabpanel" hidden>',
    '    <pre class="code-block" data-title="causal_sequential_mtp.py"><code data-lang="python">import torch\n' +
    'import torch.nn as nn\n' +
    'import torch.nn.functional as F\n' +
    '\n' +
    'class CausalMTPModule(nn.Module):\n' +
    '    """DeepSeek-V3 因果顺序 MTP 模块：与主干共享 Embedding 与 LM Head。"""\n' +
    '\n' +
    '    def __init__(self, d_model: int, trm_block: nn.Module):\n' +
    '        super().__init__()\n' +
    '        self.norm_h = nn.RMSNorm(d_model)\n' +
    '        self.norm_e = nn.RMSNorm(d_model)\n' +
    '        self.proj = nn.Linear(2 * d_model, d_model, bias=False)\n' +
    '        self.trm_block = trm_block\n' +
    '\n' +
    '    def forward(self, prev_hidden: torch.Tensor, shifted_emb: torch.Tensor) -&gt; torch.Tensor:\n' +
    '        fused = torch.cat([self.norm_h(prev_hidden), self.norm_e(shifted_emb)], dim=-1)\n' +
    '        return self.trm_block(self.proj(fused))\n' +
    '\n' +
    'def compute_causal_mtp_loss(\n' +
    '    h_main: torch.Tensor,\n' +
    '    input_ids: torch.Tensor,\n' +
    '    embed_layer: nn.Embedding,\n' +
    '    lm_head: nn.Linear,\n' +
    '    mtp_modules: nn.ModuleList,\n' +
    '    lambda_mtp: float = 0.3,\n' +
    ') -&gt; tuple[torch.Tensor, dict[str, float]]:\n' +
    '    """计算主干交叉熵 + D 阶因果顺序 MTP 联合损失。\n' +
    '    h_main: [B, S, d]; input_ids: [B, S + 1]（已含末端目标词元）。\n' +
    '    """\n' +
    '    main_logits = lm_head(h_main)                                # 预测 x_(t+1)\n' +
    '    main_targets = input_ids[:, 1 : h_main.size(1) + 1]\n' +
    '    loss_main = F.cross_entropy(main_logits.reshape(-1, main_logits.size(-1)),\n' +
    '                                main_targets.reshape(-1))\n' +
    '    depth = len(mtp_modules)\n' +
    '    if depth == 0 or lambda_mtp &lt;= 0.0:\n' +
    '        return loss_main, {"loss_main": float(loss_main.item()), "loss_mtp": 0.0}\n' +
    '\n' +
    '    h_curr = h_main\n' +
    '    loss_mtp_acc = h_main.new_tensor(0.0)\n' +
    '    for k, mod in enumerate(mtp_modules, start=1):\n' +
    '        valid_len = h_curr.size(1) - 1\n' +
    '        if valid_len &lt;= 0:\n' +
    '            break\n' +
    '        # 第 k 阶输入：上阶隐态 h^(k-1)_(0..T-1) + 真实偏移词元 Emb(x_(k..k+T-1))\n' +
    '        cond_tokens = input_ids[:, k : k + valid_len]\n' +
    '        next_targets = input_ids[:, k + 1 : k + 1 + valid_len]\n' +
    '        h_next = mod(h_curr[:, :valid_len, :], embed_layer(cond_tokens))\n' +
    '        logits_k = lm_head(h_next)\n' +
    '        loss_k = F.cross_entropy(logits_k.reshape(-1, logits_k.size(-1)),\n' +
    '                                 next_targets.reshape(-1))\n' +
    '        loss_mtp_acc = loss_mtp_acc + loss_k\n' +
    '        h_curr = h_next\n' +
    '    loss_mtp = loss_mtp_acc / depth\n' +
    '    total = loss_main + lambda_mtp * loss_mtp\n' +
    '    return total, {"loss_main": float(loss_main.item()), "loss_mtp": float(loss_mtp.item())}</code></pre>',
    '  </div>',
    '</div>',

    '<p><strong>从参考 PyTorch 代码到生产内核的最后三公里</strong>：上述三个模块清晰呈现了精确代数不变式，而在万卡训练与高并发在线服务（如 SGLang / vLLM / FlashMLA）中还需完成三项底层融合——① <strong>MLA 吸收权重离线预折叠</strong>：Decode 路径中的 <code>q_abs</code> 在推理部署前可把 <code>W^{UK}</code> 直接预乘到 <code>W^{UQ}</code> 中、把 <code>W^{UV}</code> 与 <code>W^O</code> 折叠融合，再把吸收后的 <code>512+64</code> 维内积交由 Hopper/Blackwell 专用 <strong>FlashMLA</strong> 分页汇编核执行，免去 Python 层中间张量落地；② <strong>KDA / GDN 分块 WY 的 Triton 核融合</strong>：训练期把 <code>C = 64</code> 块内 <code>T = (I + strictLower(…))⁻¹</code> 求逆与状态推进全融合进单次 SRAM 扫描内核（如 <code>flash-linear-attention</code>），使 <code>75%</code> 线性层的训练 MFU 逼近甚至超过 FlashAttention-3；③ <strong>因果 MTP 零拷贝草稿验证</strong>：推理期把主干最后隐藏态 <code>h_t^(0)</code> 与采样出的词元无缝喂给 <code>CausalMTPModule</code> 生成 <code>k</code> 步草稿词元，再复用主干 PagedAttention KV 页一次性并行校验，几乎零额外显存即可换回 <code>1.5×–2.0×</code> 端到端解码吞吐提升。</p>',

    '<h2 id="b1-evolution">七、架构选型矩阵、值班排障 Runbook 与高频陷阱</h2>',
    '<p>没有一种架构在所有约束下通吃——架构选型本质上是在<strong>显存预算、上下文跨度、长程精确召回要求、推理内核成熟度与前缀缓存（Prefix Cache）复用</strong>五维空间里寻找帕累托最优：</p>',

    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr>',
    '        <th scope="col">架构路线</th>',
    '        <th scope="col">KV / 状态复杂度</th>',
    '        <th scope="col">Prefill 复杂度</th>',
    '        <th scope="col">前缀缓存友好度</th>',
    '        <th scope="col">核心内核依赖</th>',
    '        <th scope="col">最佳生产落点</th>',
    '      </tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>GQA (8:1) + YaRN</strong></td><td><code>O(S)</code> · 中 (250–328 KB/tok)</td><td><code>O(S²)</code></td><td>极高（逐页复用）</td><td>FA-3/4 原生零改</td><td>≤64K 通用稠密基座与端侧生态</td></tr>',
    '      <tr><td><strong>DeepSeek MLA (FP8)</strong></td><td><code>O(S)</code> · 极低 (40.0 KB/tok)</td><td><code>O(S²)</code></td><td>极高（压缩态直接缓存）</td><td>FlashMLA / DeepGEMM</td><td>32K–128K 高并发 API 与 Agent 前缀命中</td></tr>',
    '      <tr><td><strong>原生稀疏 (NSA / DSA)</strong></td><td><code>O(S)</code> 存 / <code>O(k)</code> 读</td><td>亚二次 <code>O(S·k)</code></td><td>高（索引态可缓存）</td><td>Lightning Indexer + 稀疏 MLA</td><td>128K–1M 长文档/代码库精确召回降本</td></tr>',
    '      <tr><td><strong>混合线性 (3:1 GDN / KDA)</strong></td><td>75% <code>O(1)</code> + 25% <code>O(S)</code></td><td>75% <code>O(S)</code> + 25% <code>O(S²)</code></td><td>中（需显式状态快照）</td><td>分块 WY + 状态分页</td><td>256K–4M 超长 Agent 轨迹与超大并发 Batch</td></tr>',
    '      <tr><td><strong>5:1 SWA + iRoPE/p-RoPE</strong></td><td>83% <code>O(W)</code> + 17% <code>O(S)</code></td><td>83% <code>O(S·W)</code> + 17% <code>O(S²)</code></td><td>高（全局层分页+局部环）</td><td>滑动窗口 FlashAttention</td><td>端侧多模态与 1M–10M 极限上下文窗口</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',

    '<h3 id="b1-runbook">1. 架构线上退化与故障排障 Runbook</h3>',
    '<div class="runbook-box">',
    '  <p class="runbook-title">ON-CALL RUNBOOK · 现代架构推理与预训练异常分诊矩阵</p>',
    '  <div class="data-table-wrap">',
    '    <table class="data-table runbook-table">',
    '      <thead>',
    '        <tr><th scope="col">线上异常指纹</th><th scope="col">首步诊断指标与命令</th><th scope="col">根因定位与止血方案</th></tr>',
    '      </thead>',
    '      <tbody>',
    '        <tr><td><strong>MLA 长提示词 TTFT 暴涨 2–3×</strong></td><td>Profiling 检查 Prefill 核是否走吸收矩阵乘（内维 <code>512</code> vs <code>128</code>）</td><td>Prefill 阶段误开 Decode 权重吸收触发 <code>4.00×</code> NoPE / <code>3.40×</code> 总核 FLOP 膨胀；立即在引擎中按 <code>T_q</code> 阈值拆分为 Prefill 解压核 + Decode 吸收核</td></tr>',
    '        <tr><td><strong>MoE 训练吞吐抖动或部分卡 OOM</strong></td><td>拉取各层 <code>max_tokens_per_expert / avg</code> 与动态偏置 <code>b_i</code> 分布</td><td>热点专家拥塞或仍在用固定 <code>CF</code> 导致静默丢 Token / 缓冲溢出；切换 MegaBlocks Dropless Grouped GEMM 并检查 Aux-Loss-Free <code>γ</code> 步长是否过小或过早归零</td></tr>',
    '        <tr><td><strong>混合线性模型多轮前缀缓存失效</strong></td><td>监控 SGLang / vLLM RadixCache 命中率与 GDN/KDA 循环状态重算耗时</td><td>线性层循环态 <code>S_t</code> 具有强路径依赖，无法像 KV Cache 那样任意截断拼接；需在系统提示词与轮次边界显式固化状态快照（State Checkpointing）</td></tr>',
    '        <tr><td><strong>YaRN 扩窗至 128K 后困惑度劣化</strong></td><td>对比短文与 64K–128K NIAH 召回，核对 <code>attention_scale</code> 与 <code>mscale</code></td><td>推理框架遗漏温度修正 <code>sqrt(1/t) = 0.1 ln(s) + 1</code>（<code>s=32</code> 应乘 <code>1.3466</code>，Logit 放大 <code>1.8133×</code>）；补齐温度缩放并校验 <code>α=1, β=32</code> 分带边界</td></tr>',
    '        <tr><td><strong>MoE 离线评估优秀但在线推理崩盘</strong></td><td>对比 Batch=32 离线推理与 Batch=1 逐 Token 自回归输出分布差异</td><td>误用 Expert-Choice 路由导致训练期跨位置因果泄露，在线单步 Decode 无法看到未来 Token；彻底切换为 Dropless Token-Choice 路由重训</td></tr>',
    '      </tbody>',
    '    </table>',
    '  </div>',
    '</div>',

    '<h2 id="b1-pitfalls">八、谬误与陷阱（Fallacies &amp; Pitfalls）</h2>',
    '<div class="pitfall-box">',
    '  <p class="callout-title">架构设计与 KV 精算中最容易踩中的 5 个认知陷阱</p>',
    '  <ul>',
    '    <li><strong>谬误 1：“MLA 开启 FP8 KV 缓存后，字节数就是 BF16 的一半（1,152 / 2 = 576 B/层）。”</strong><br>精确反驳：64 维解耦 RoPE 键 <code>k_s^R</code> 承载高频相位旋转信息，强压成 FP8 会立刻拉崩长文召回。DeepSeek 生产 <strong>FlashMLA FP8</strong> 仅量化 512 维潜变量（<code>512 B</code>），<code>k_s^R</code> 保留 BF16（<code>128 B</code>），再加 4 个按 128 维分块的 FP32 缩放因子（<code>16 B</code>），精确体积是 <strong><code>656 B/层</code>（<code>40,016 B/tok</code>，128K 为 <code>5.24 GB</code>）</strong>，比天真减半高出 <code>13.9%</code>。</li>',
    '    <li><strong>谬误 2：“既然权重吸收能把 Decode 显存读量砍掉 56.9×，那 Prefill 和训练期全开吸收肯定更快。”</strong><br>精确反驳：Decode 阶段 Query 数为 <code>1</code>、处于极端带宽受限区（AI <code>1.00 → 424.59 FLOPs/B</code>）；Prefill 阶段处于算力受限区，吸收会把 NoPE <code>Q^C(K^C)ᵀ</code> 与 <code>PV</code> 的内积维从 <code>128</code> 膨胀 <strong><code>4.00×</code></strong> 至 <code>512</code>（含 RoPE 总核心 <strong><code>3.40×</code></strong>），在 <code>32K</code> 下单层总算力从 <code>56.24 T</code> 暴涨至 <code>161.80 TFLOPs</code>（慢 <strong><code>2.88×</code></strong>）。</li>',
    '    <li><strong>谬误 3：“MoE 开大固定 Capacity Factor（如 CF = 1.5）就能彻底避免 Token 丢弃且成本不高。”</strong><br>精确反驳：在 <code>E = 64, k = 8</code> 且存在温和 Zipf 倾斜（<code>α_z = 0.6</code>）时，即使拉高到 <code>CF = 1.50</code> 依然会静默丢弃 <strong><code>16.13%</code></strong> 的热点专家 Token，同时白白浪费 <strong><code>44.09%</code></strong> 的 Tensor Core 填充算力！只有 MegaBlocks Dropless Grouped GEMM 才能做到 <code>0.00%</code> 丢弃且浪费 <code>&lt; 1%–3%</code>。</li>',
    '    <li><strong>谬误 4：“无辅助损失 MoE 里的动态偏置 <code>b_i</code> 加进门控分数里一起归一化也没关系。”</strong><br>精确反驳：一旦把 <code>b_i</code> 混进门控加权 <code>g_(i,t)</code>，欠载专家会被人为塞入极大正偏置，导致本来不相关的专家输出被错误放大，等价于破坏语言模型表征精度。<code>b_i</code> 必须严格锁死在 Top-K 离散选人步骤内，融合加权只能用原始亲和度 <code>s_(i,t)</code>。</li>',
    '    <li><strong>谬误 5：“纯线性注意力（100% Mamba-2 或 GDN）已经完全可以取代全部 Softmax 注意力层。”</strong><br>精确反驳：定长状态矩阵 <code>S_t ∈ R^(d_k × d_v)</code> 受信息论容量上界限制，在精确多键检索、超长字符串原样复制与上下文学习任务上存在不可逾越的硬缺口。Qwen3-Next（<code>3:1</code>）、Kimi Linear（<code>3:1</code>）、MiniMax-01（<code>7:1</code>）与 Nemotron-H（约 <code>8%</code> 全层）共同证明：保留 <code>8%–25%</code> 的全注意力/MLA 层作为全局检索锚点，才是兼得 <code>O(1)</code> 速度与无损精度的工业正解。</li>',
    '  </ul>',
    '</div>',

    '<h2 id="b1-wrapup">九、本章速查、小结、思考题与参考文献</h2>',
    '<div class="cheatsheet-box">',
    '  <h3 id="b1-cheatsheet">1. 现代大模型架构核心公式与维度速查表</h3>',
    '  <div class="data-table-wrap">',
    '    <table class="cheatsheet-table">',
    '      <thead>',
    '        <tr><th scope="col">核心模块</th><th scope="col">关键方程 / 维度规格</th><th scope="col">黄金数值与工程要点</th></tr>',
    '      </thead>',
    '      <tbody>',
    '        <tr><td><strong>块微创新</strong></td><td><code>(1+g)</code> Zero-Centered RMSNorm · <code>d_ff=(8/3)d</code> · <code>v^(l)+v^(1)</code> · <code>ReLU²</code></td><td>Llama-2 7B <code>11,008</code>；DS-V3 <code>18,432 = 9×2,048</code>；Ergo <code>ReLU²</code> <code>84–97%</code> 激活零值</td></tr>',
    '        <tr><td><strong>位置编码</strong></td><td>YaRN <code>γ(r_i)</code> + <code>√(1/t)=0.1ln(s)+1</code> · 5:1 SWA · iRoPE · Gemma 4 <code>K=V</code></td><td><code>d_h=128</code> 分带 <code>21/25/18</code>；<code>s=32</code> 温度 <code>1.3466</code>；Gemma 4 全局 <code>K=V</code> 再省 <code>37.5%</code></td></tr>',
    '        <tr><td><strong>DeepSeek MLA / CED</strong></td><td>MLA <code>d_c=512, d_h^R=64</code> · V4.1-Flash CED <code>20L+20L</code> + CSA2 + FP4 KV</td><td>V3 FP8 <code>656 B/层</code> (<code>5.24 GB</code>)；V4.1-Flash <strong><code>8B</code> Prefill / <code>16B</code> Decode</strong>，全局 KV <strong><code>890 B/tok</code></strong></td></tr>',
    '        <tr><td><strong>原生稀疏</strong></td><td>NSA / MoBA / DSA / CSA2 / MiniMax M4 <code>MSA2 + MFlashKV</code></td><td>MSA2 2 层前瞻索引预测：KV 缩 <code>4×</code>，Prefill <code>4.48×</code> / Decode <code>8×</code></td></tr>',
    '        <tr><td><strong>混合线性 &amp; 残差拓扑</strong></td><td>GDN / KDA · mHC (Birkhoff) · <strong>Block AttnRes</strong> · 4 流 Gated Res</td><td>Kimi K3.1 Pro <code>2.8T-A104B</code> (69 KDA+24 Gated DSA + LatentMoE <code>16/896</code>，效率 <code>2.5×</code>)</td></tr>',
    '        <tr><td><strong>MoE + MTP + 查表</strong></td><td>Aux-Loss-Free · <code>O(1)</code> Host N-gram (Engram <code>196B</code> / Qwen4 PLE <code>20.5B</code>)</td><td>Qwen4-35B-A3B 标称 3B / 实测 <code>~3.8B</code> 激活，1M NVFP4 KV 仅 <code>8 GiB</code></td></tr>',
    '        <tr><td><strong>循环深度 (Looped)</strong></td><td><strong>GLM-5.4</strong> (<code>754B-A32B</code>)：<code>26 + 28×2 + 24 = 106</code> 执行层</td><td>门控渐进残差 + 两库混合 KV (<code>2048+128</code>) + 稀疏索引复用，CoT 长度降 <code>10–14%</code></td></tr>',
    '        <tr><td><strong>12 月混合新旗 &amp; 块扩散</strong></td><td><strong>Ling-3.3-flash</strong> (<code>63 KDA+9 CSA</code>) · <strong>Hy4.1-flash</strong> (<code>63.5B Engram+MLA</code>) · <strong>dLLM</strong></td><td><code>DiffusionGemma-26B-A4B</code> <code>~20</code> tok/pass (<code>~1,500</code> tok/s@1×H100)；<code>ReLay-LM</code> <code>&gt;3×</code> TTFT &amp; <code>32M</code> NIAH</td></tr>',
    '      </tbody>',
    '    </table>',
    '  </div>',
    '</div>',

    '<div class="chapter-summary">',
    '  <h3 id="b1-summary">2. 本章小结</h3>',
    '  <ul>',
    '    <li>现代架构的每一次演进都能直接回溯到物理瓶颈：Zero-Centered RMSNorm、QK-Norm、ResFormer、Soft-Capping 与原生 <code>ReLU²</code> 激活稀疏（Amazon Ergo <code>84–97%</code> 零激活）重塑单层算子动力学；YaRN、iRoPE（及 NeurIPS 2026 <code>arXiv:2612.41896</code> 揭示的 NoPE 方向性残差机理、Meta Muse Glimmer 1.5 的 3:1 SWA+NoPE）与 Gemma 3–4 的 5:1 SWA / p-RoPE / 全局 <code>K=V</code> 共享突破位置外推与窗口容量墙。</li>',
    '    <li>DeepSeek MLA 通过低秩联合潜空间与解耦共享 RoPE 打破 MHA/GQA 表达力折衷（Prefill 显式解压规避 <code>4.00×</code> FLOP 陷阱，Decode 权重吸收榨干 <code>56.89×–99.90×</code> 带宽压缩）；到 2026 年底，<strong>DeepSeek-V4.1-Flash</strong> 以 <strong>CED 非对称激活（8B Prefill / 16B Decode）+ CSA2 + FP4 KV</strong> 将全局 HBM KV 压至 <strong><code>890 B/tok</code></strong>，<strong>MiniMax M4</strong> 以 <strong>MSA2 + MFlashKV</strong> 实现 <code>4×</code> KV 缩减与 <code>8×</code> 解码提速，而 <strong>ReLay-LM（<code>arXiv:2612.44477</code>）</strong>进一步将端到端可学习稀疏检索层嵌入骨干，打通 <code>32M</code> NIAH 与 <code>&gt;3×</code> 更低 TTFT。</li>',
    '    <li>2026 年底开放权重架构在五条正交轴上全面开花——<strong>条件查表记忆</strong>（DeepSeek Engram <code>196B</code> / Qwen4 <code>20.5B</code> PLE / 腾讯 <strong>Hy4.1-flash</strong> <code>63.5B</code> Engram + 全层 MLA）、<strong>多流/注意力残差</strong>（DeepSeek mHC、Kimi <strong>Block AttnRes</strong>、Qwen4 4 流 Gated Res）、<strong>高比例线性+稀疏混合</strong>（蚂蚁 <strong>Ling-3.3-flash</strong> <code>560B-A25B</code> 7:1 KDA+CSA、Kimi K3.1 <code>2.8T-A104B</code>、NVIDIA Nemotron 3.5 / Reflection Beam 1.0 / Mistral Large 4）、<strong>循环深度</strong>（GLM-5.4 <code>78→106</code> 层），以及打破逐字串行上限的<strong>块扩散语言模型（dLLM）</strong>（<code>DiffusionGemma-26B-A4B</code> <code>~1,500 tok/s</code>、<code>LLaDA3.0-Live</code> AR+块扩散自投机）；下一章 <a class="cross-link" href="#b2">↗ B2 5D 分布式并行与显存精确建模</a> 将揭示如何把这些混合与循环架构高效映射到万卡集群。</li>',
    '  </ul>',
    '</div>',

    '<h3 id="b1-questions">3. 思考题</h3>',
    '<div class="thought-questions">',
    '  <ol>',
    '    <li><span class="badge-diff">★☆☆</span> 【入门热身】某标准模型隐藏维 <code>d = 3,072</code>、每头维数 <code>d_h = 128</code>。请分别手算：（1）为了与传统 <code>4d</code> 两矩阵 MLP 保持总参数量守恒，SwiGLU 的中间宽度 <code>d_ff = (8/3) d</code> 应设为多少（并检查是否已是 256 的整数倍）？（2）对比单层 BF16（2 字节/标量）下，<code>32</code> 头 MHA、<code>n_kv = 8</code> 的 GQA-4 以及 DeepSeek-V3 规格的 MLA（<code>512 + 64 = 576</code> 维潜变量）各自每 Token 占用多少字节 KV Cache？',
    '      <details><summary>展开参考解答</summary><p>(1) <code>d_ff = (8 / 3) × 3,072 = 8,192</code>，且 <code>8,192 = 32 × 256</code>，恰好直接对齐 GPU Tensor Core 的 256 Tile 边界。<br>(2) 单层每 Token BF16 字节数：· <strong>32 头 MHA</strong>：<code>2 (K+V) × 32 × 128 × 2 B = 16,384 B</code>；· <strong>GQA-4（8 个 KV 头）</strong>：<code>2 × 8 × 128 × 2 B = 4,096 B</code>（压缩 <code>4×</code>）；· <strong>MLA（576 维潜变量）</strong>：<code>576 × 2 B = 1,152 B</code>（相比 32 头 MHA 压缩 <strong><code>14.22×</code></strong>，相比 128 头 MHA 更是压缩 <code>56.89×</code>）。</p></details>',
    '    </li>',
    '    <li><span class="badge-diff">★★☆</span> 假如某团队把 DeepSeek-V3 的解耦 RoPE 维度 <code>d_h^R</code> 从 <code>64</code> 翻倍至 <code>128</code>，但保持 <code>d_c = 512</code> 和 <code>L = 61</code> 不变，单 Token 的 BF16 MLA 与 FlashMLA FP8 KV 字节数分别会变成多少？在 <code>128K (131,072)</code> 上下文下总体积各增加多少 GB？',
    '      <details><summary>展开参考解答</summary><p>BF16 每层变为 <code>(512 + 128) × 2 = 1,280 B</code>，跨 61 层为 <code>78,080 B/tok</code>，128K 总体积为 <code>10.23 GB (9.53 GiB)</code>，比原 <code>9.21 GB</code> 增加 <code>1.02 GB (+11.1%)</code>。FlashMLA FP8 中 <code>k^R</code> 仍须保留 BF16（<code>128 × 2 = 256 B</code>），故每层变为 <code>512 + 256 + 16 = 784 B</code>，跨 61 层为 <code>47,824 B/tok</code>，128K 总体积增至 <code>6.27 GB (5.84 GiB)</code>，增加 <code>1.02 GB (+19.5%)</code>。这直观说明了为何生产模型把共享 RoPE 键严格压缩在 <code>64</code> 维。</p></details>',
    '    </li>',
    '    <li><span class="badge-diff">★★★</span> 已知某 128 头 MLA 模型 <code>d_h^C = 128, d_h^V = 128, d_h^R = 64, d_c = 512</code>。为什么在 <code>S = 32,768</code> 的 Prefill 阶段，开启权重吸收会导致总注意力核心算力膨胀精确 <code>3.40×</code>，而在 <code>B = 1</code> 的 Decode 阶段却几乎只算一次 <code>512</code> 维向量内积就换来 <code>56.89×</code> HBM 访存下降？',
    '      <details><summary>展开参考解答</summary><p>Prefill 阶段 Query 与 Key 长度同为 <code>S</code>，核心点积与值加权 FLOPs 正比于 <code>S² · (d_q_nope + d_rope + d_v)</code>；吸收将 <code>d_q_nope</code> 和 <code>d_v</code> 双双从 <code>128</code> 拉升到 <code>512</code>，使该和从 <code>320</code> 暴涨至 <code>1,088</code>（精确 <code>3.40×</code>，NoPE 单项 <code>4.00×</code>），此时 GPU 处于 Compute-Bound，耗时直接同比例恶化。相反，Decode 阶段每步只算 <code>1</code> 个 Query，瓶颈 100% 在读取历史 KV 的 HBM 带宽上；吸收避免了解压 128 头 <code>K, V</code>（<code>65,536 B/层</code>），仅从 HBM 读 <code>1,152 B/层</code> 的共享潜向量，且 128 个 Query 头在 SRAM 里复用同一份 <code>c^{KV}</code>，算术强度从 <code>1.00</code> 飙升至 <code>241.78 FLOPs/B</code>（FP8 下达 <code>424.59</code>），因此端到端速度暴涨。</p></details>',
    '    </li>',
    '    <li><span class="badge-diff">★★☆</span> 在 Gated DeltaNet / Kimi Linear KDA 的递推公式 <code>S_t = (I - β_t k_t k_tᵀ) F_t S_(t-1) + β_t k_t v_tᵀ</code> 中，为什么工程上必须对键向量施加 L2 归一化 <code>‖k_t‖_2 = 1</code> 并约束 <code>β_t ∈ (0, 1)</code>？如果去掉 L2 归一化，长序列递推会发生什么数值灾难？',
    '      <details><summary>展开参考解答</summary><p>广义 Householder 矩阵 <code>H_t = I - β_t k_t k_tᵀ</code> 的特征值分别为 <code>1</code>（与 <code>k_t</code> 正交的 <code>d-1</code> 个方向）和 <code>1 - β_t ‖k_t‖_2²</code>（沿 <code>k_t</code> 方向）。当 <code>‖k_t‖_2 = 1</code> 且 <code>β_t ∈ (0, 2)</code>（实践取 <code>(0, 1)</code> 或 <code>(0, 2)</code>）时，该特征值严格落在 <code>(-1, 1)</code> 内，叠加 <code>F_t ≤ I</code> 可确保状态转移谱范数 <code>≤ 1</code>，任意长度序列递推绝不爆炸。一旦去掉 L2 归一化，只要个别 Token 出现离群 <code>‖k_t‖_2 &gt; √(2/β_t)</code>，特征值绝对值就会突破 <code>1</code>，在数千步递归乘积后迅速指数溢出至 <code>NaN/Inf</code>。</p></details>',
    '    </li>',
    '    <li><span class="badge-diff">★★☆</span> 为什么 NSA 强制同一个 GQA 组内的所有 Query 头共享同一批 Top-k 历史 KV 块，而不是允许每个头自由挑选各自最相关的块？请从 GPU 访存粒度与 Tensor Core 算术强度定量解释。',
    '      <details><summary>展开参考解答</summary><p>GPU Tensor Core（如 Hopper WGMMA）单条矩阵乘指令要求 M 维（Query 头或 Token 维）至少凑齐 <code>16–64</code> 行才能吃满乘加阵列；同时 HBM 每次突发读取一个 KV 块（如 64 Token × 128 维）具有固定访存代价。若组内 16 个 Query 头各自选中完全不同的 KV 块，HBM 总读量立刻放大 16 倍且每个块仅服务 1 行 Query，算术强度暴跌 16 倍彻底退化为带宽空转；强制 GQA 组内共享选中块后，一次 HBM 加载同时喂饱整组 16 个头，把算术强度抬回 Tensor Core 高效区。</p></details>',
    '    </li>',
    '  </ol>',
    '</div>',

    '<h3 id="b1-refs">4. 参考文献</h3>',
    '<ol class="ref-list">',
    '  <li><span class="ref-venue">Apache-2.0 · 2026</span><strong>李博杰 (Bojie Li)</strong>：《深入理解 AI Infra：量化分析与系统设计》（数据搬移五问与硬件—架构协同方法论），<a href="https://github.com/bojieli/ai-infra-book" target="_blank" rel="noopener noreferrer">github.com/bojieli/ai-infra-book</a> · <a href="https://bojieli.github.io/ai-infra-book/" target="_blank" rel="noopener noreferrer">在线版</a>（完整致谢见 <a href="#references">参考文献与原著致谢</a>）。</li>',
    '  <li><span class="ref-venue">arXiv 2021 / ICLR 2024 / NeurIPS 2026</span><strong>RoPE, YaRN &amp; NoPE 机理</strong>: Jianlin Su et al. <em>RoFormer</em> (<a href="https://arxiv.org/abs/2104.09864" target="_blank" rel="noopener noreferrer">arXiv:2104.09864</a>); Bowen Peng et al. <em>YaRN</em> (<a href="https://arxiv.org/abs/2309.00071" target="_blank" rel="noopener noreferrer">arXiv:2309.00071</a>); <em>RoPE-to-NoPE</em> (<a href="https://arxiv.org/abs/2501.18795" target="_blank" rel="noopener noreferrer">arXiv:2501.18795</a>); <em>Position Without Positional Embeddings: A Directional Mechanism in NoPE Transformers</em> (NeurIPS 2026, <a href="https://arxiv.org/abs/2612.41896" target="_blank" rel="noopener noreferrer">arXiv:2612.41896</a>).</li>',
    '  <li><span class="ref-venue">ACL 2025</span><strong>Value Residual Learning (ResFormer)</strong>: Zhanchao Zhou et al. <em>Value Residual Learning For Alleviating Attention Concentration In Transformers</em>. <a href="https://arxiv.org/abs/2410.17897" target="_blank" rel="noopener noreferrer">arXiv:2410.17897</a></li>',
    '  <li><span class="ref-venue">Google 2025–2026</span><strong>Gemma 3 &amp; Gemma 4 (p-RoPE, K=V Global KV, PLE, Encoder-Free 12B)</strong>: Gemma 3 (<a href="https://arxiv.org/abs/2503.19786" target="_blank" rel="noopener noreferrer">arXiv:2503.19786</a>) · Gemma 4 Technical Report (<a href="https://arxiv.org/abs/2607.02770" target="_blank" rel="noopener noreferrer">arXiv:2607.02770</a>) · <em>Storing the Gemma 4 K=V Cache Once</em> (<a href="https://arxiv.org/abs/2611.23035" target="_blank" rel="noopener noreferrer">arXiv:2611.23035</a>).</li>',
    '  <li><span class="ref-venue">Meta Apr 2025 / Dec 2026</span><strong>Llama 4 (iRoPE) &amp; Muse Glimmer 1.5</strong>: Meta AI <em>The Llama 4 herd</em> (<a href="https://ai.meta.com/blog/llama-4-multimodal-intelligence/" target="_blank" rel="noopener noreferrer">ai.meta.com</a>) · <em>Muse Glimmer 1.5</em> (29.6B 3:1 SWA+NoPE, 2026-12-18, <a href="https://research.meta.ai/blog/muse-glimmer-1-5" target="_blank" rel="noopener noreferrer">research.meta.ai</a>).</li>',
    '  <li><span class="ref-venue">DeepSeek 2024</span><strong>DeepSeek-V2 (MLA &amp; DeepSeekMoE)</strong>: DeepSeek-AI. <em>DeepSeek-V2: A Strong, Economical, and Efficient Mixture-of-Experts Language Model</em>. <a href="https://arxiv.org/abs/2405.04434" target="_blank" rel="noopener noreferrer">arXiv:2405.04434</a></li>',
    '  <li><span class="ref-venue">DeepSeek 2024–2025</span><strong>DeepSeek-V3 &amp; FlashMLA</strong>: DeepSeek-AI. <em>DeepSeek-V3 Technical Report</em> (<a href="https://arxiv.org/abs/2412.19437" target="_blank" rel="noopener noreferrer">arXiv:2412.19437</a>) · <em>FlashMLA Kernel</em> (<a href="https://github.com/deepseek-ai/FlashMLA" target="_blank" rel="noopener noreferrer">github.com/deepseek-ai/FlashMLA</a>).</li>',
    '  <li><span class="ref-venue">DeepSeek Dec 2025</span><strong>DeepSeek-V3.2 (DSA)</strong>: DeepSeek-AI. <em>DeepSeek Sparse Attention with FP8 Hadamard Lightning Indexer</em>. <a href="https://arxiv.org/abs/2512.02556" target="_blank" rel="noopener noreferrer">arXiv:2512.02556</a></li>',
    '  <li><span class="ref-venue">ACL 2025 / Dec 2026</span><strong>NSA, MoBA &amp; ReLay-LM</strong>: Jingyang Yuan et al. <em>Native Sparse Attention</em> (<a href="https://arxiv.org/abs/2502.11089" target="_blank" rel="noopener noreferrer">arXiv:2502.11089</a>); Enzhe Lu et al. <em>MoBA</em> (<a href="https://arxiv.org/abs/2502.13189" target="_blank" rel="noopener noreferrer">arXiv:2502.13189</a>); Agrawal et al. <em>Retrieval Layers: Fast End-to-End Retrieval with Sparse Attention (ReLay-LM)</em> (2026-12-28, <a href="https://arxiv.org/abs/2612.44477" target="_blank" rel="noopener noreferrer">arXiv:2612.44477</a>).</li>',
    '  <li><span class="ref-venue">2024–2026</span><strong>Mamba-2 (SSD), Nemotron-H &amp; Nemotron 3.5</strong>: Tri Dao &amp; Albert Gu (<a href="https://arxiv.org/abs/2405.21060" target="_blank" rel="noopener noreferrer">arXiv:2405.21060</a>); NVIDIA <em>Nemotron-H</em> (<a href="https://arxiv.org/abs/2504.03624" target="_blank" rel="noopener noreferrer">arXiv:2504.03624</a>) · <em>Nemotron 3.5 Super VL / Lightning</em> (2026-10-28, <a href="https://arxiv.org/abs/2610.38095" target="_blank" rel="noopener noreferrer">arXiv:2610.38095</a>).</li>',
    '  <li><span class="ref-venue">ICLR 2025 / 2025–2026</span><strong>Gated DeltaNet &amp; Qwen3-Next / Qwen3.8-Next</strong>: Songlin Yang et al. (<a href="https://arxiv.org/abs/2412.06464" target="_blank" rel="noopener noreferrer">arXiv:2412.06464</a>); Qwen Team (<a href="https://qwen.ai/blog?id=qwen3-next" target="_blank" rel="noopener noreferrer">qwen.ai/blog?id=qwen3-next</a> · <a href="https://arxiv.org/abs/2608.30320" target="_blank" rel="noopener noreferrer">arXiv:2608.30320</a>).</li>',
    '  <li><span class="ref-venue">MLSys 2023 / 2024–2025</span><strong>Kimi Linear (KDA), MiniMax-01, MegaBlocks &amp; MoE Scaling</strong>: Kimi Linear (<a href="https://arxiv.org/abs/2510.26692" target="_blank" rel="noopener noreferrer">arXiv:2510.26692</a>); MiniMax-01 (<a href="https://arxiv.org/abs/2501.08313" target="_blank" rel="noopener noreferrer">arXiv:2501.08313</a>); MegaBlocks (<a href="https://arxiv.org/abs/2211.15841" target="_blank" rel="noopener noreferrer">arXiv:2211.15841</a>); Fine-Grained MoE Scaling (<a href="https://arxiv.org/abs/2402.07871" target="_blank" rel="noopener noreferrer">arXiv:2402.07871</a>).</li>',
    '  <li><span class="ref-venue">DeepSeek Dec 2025 / Jan 2026</span><strong>mHC &amp; Engram</strong>: DeepSeek-AI. <em>mHC: Manifold-Constrained Hyper-Connections</em> (<a href="https://arxiv.org/abs/2512.24880" target="_blank" rel="noopener noreferrer">arXiv:2512.24880</a>) · <em>Conditional Memory via Scalable Lookup: A New Axis of Sparsity for LLMs (Engram)</em> (<a href="https://arxiv.org/abs/2601.07372" target="_blank" rel="noopener noreferrer">arXiv:2601.07372</a> · <a href="https://github.com/deepseek-ai/Engram" target="_blank" rel="noopener noreferrer">GitHub</a>).</li>',
    '  <li><span class="ref-venue">Sep–Dec 2026</span><strong>DeepSeek-V4.1-Flash (CED / CSA2 / 1214) &amp; Qwen4 (35B-A3B / Max)</strong>: DeepSeek-AI <em>DeepSeek-V4.1-Flash: Pushing the Limits of KV Cache Compression</em> (<a href="https://arxiv.org/abs/2609.19969" target="_blank" rel="noopener noreferrer">arXiv:2609.19969</a>) &amp; <em>V4.1-Flash-1214</em> (<a href="https://api-docs.deepseek.com/news/news261214/" target="_blank" rel="noopener noreferrer">2026-12-14</a>); Qwen Team <em>Qwen4-35B-A3B</em> (<a href="https://huggingface.co/blog/qwen4" target="_blank" rel="noopener noreferrer">HF Launch Blog</a> · <a href="https://huggingface.co/Qwen/Qwen4-35B-A3B" target="_blank" rel="noopener noreferrer">Model Card</a> · <a href="https://recipes.vllm.ai/Qwen/Qwen4-35B-A3B" target="_blank" rel="noopener noreferrer">vLLM Recipe</a>) &amp; <em>Qwen4-Max</em> (<a href="https://www.alibabagroup.com/en-US/document-2060139246777270272" target="_blank" rel="noopener noreferrer">2026-11-16</a>).</li>',
    '  <li><span class="ref-venue">Mar–Dec 2026</span><strong>Kimi K3 / K3.1 Pro / K3.2 Flash &amp; Attention Residuals</strong>: Kimi Team <em>Attention Residuals (Block AttnRes)</em> (<a href="https://arxiv.org/abs/2603.15031" target="_blank" rel="noopener noreferrer">arXiv:2603.15031</a>) · <em>Kimi K3: Open Frontier Intelligence</em> (<a href="https://arxiv.org/abs/2607.24653" target="_blank" rel="noopener noreferrer">arXiv:2607.24653</a>) · <em>Kimi K3.1 Pro</em> (<a href="https://huggingface.co/moonshotai/Kimi-K3.1-Pro" target="_blank" rel="noopener noreferrer">HF Model Card</a>) · <em>Kimi K3.2 Flash</em> (<a href="https://www.kimi.ai/blog/kimi-k3-2-flash" target="_blank" rel="noopener noreferrer">2026-12-22</a>).</li>',
    '  <li><span class="ref-venue">Nov–Dec 2026</span><strong>GLM-5.4 Looped Transformer, MiniMax M4 &amp; Amazon Ergo</strong>: Z.ai <em>GLM-5.4: Toward Generalized Coding with Our First Loop Transformer</em> (<a href="https://z.ai/blog/glm-5.4" target="_blank" rel="noopener noreferrer">2026-11-23</a> · <a href="https://huggingface.co/zai-org/GLM-5.4" target="_blank" rel="noopener noreferrer">HF Open Weights 2026-12-23</a> · <a href="https://vllm.ai/blog/2026-12-23-glm54-day0" target="_blank" rel="noopener noreferrer">vLLM Day-0</a> · GLM-5 Base <a href="https://arxiv.org/abs/2602.15763" target="_blank" rel="noopener noreferrer">arXiv:2602.15763</a>); MiniMax <em>MiniMax M4 (MSA2 + MFlashKV)</em> (<a href="https://www.minimax.io/blog/m4" target="_blank" rel="noopener noreferrer">2026-12-03</a>); Amazon / vLLM <em>Exploiting Activation Sparsity in Amazon Ergo</em> (<a href="https://vllm.ai/blog/2026-12-22-ergo-activation-sparsity" target="_blank" rel="noopener noreferrer">2026-12-22</a>).</li>',
    '  <li><span class="ref-venue">Dec 24–26, 2026</span><strong>Ant Ling-3.3-flash &amp; Tencent Hy4.1-flash</strong>: inclusionAI <em>Ling-3.3-flash</em> (560B-A25B, 7:1 KDA+CSA, MIT, <a href="https://huggingface.co/inclusionAI/Ling-3.3-flash" target="_blank" rel="noopener noreferrer">HF Model Card</a>); Tencent <em>Hy4.1-flash</em> (220B-A12B, 63.5B Engram + Unified MLA + DFly2.1, <a href="https://huggingface.co/tencent/Hy4.1-flash" target="_blank" rel="noopener noreferrer">HF Model Card</a>).</li>',
    '  <li><span class="ref-venue">Q4 2026 Open Weights</span><strong>Reflection Beam 1.0, Mistral Large 4 &amp; AllenAI Olmo 3</strong>: Reflection <em>Beam 1.0</em> (501B-A23B, Apache 2.0, <a href="https://huggingface.co/reflection/Beam-1.0-501B-A23B" target="_blank" rel="noopener noreferrer">HF</a> · <a href="https://arxiv.org/abs/2611.26358" target="_blank" rel="noopener noreferrer">arXiv:2611.26358</a>); Mistral <em>Mistral Large 4</em> (1.05T-A52B, <a href="https://huggingface.co/mistralai/Mistral-Large-4-1T-A52B" target="_blank" rel="noopener noreferrer">HF</a>); AllenAI <em>Olmo 3</em> (<a href="https://arxiv.org/abs/2512.13961" target="_blank" rel="noopener noreferrer">arXiv:2512.13961</a>).</li>',
    '  <li><span class="ref-venue">Apr–Dec 2026 dLLM</span><strong>Block-Diffusion LLMs (DiffusionGemma, LLaDA3.0-Live, DARE &amp; Code Study)</strong>: Google DeepMind <em>DiffusionGemma-26B-A4B</em> (<a href="https://arxiv.org/abs/2608.00146" target="_blank" rel="noopener noreferrer">arXiv:2608.00146</a>); Ant inclusionAI <em>LLaDA3.0-Live</em> (2026-12-28, <a href="https://arxiv.org/abs/2612.44721" target="_blank" rel="noopener noreferrer">arXiv:2612.44721</a> · <a href="https://huggingface.co/inclusionAI/LLaDA3.0-Live" target="_blank" rel="noopener noreferrer">HF</a>); <em>DARE</em> (<a href="https://arxiv.org/abs/2604.04215" target="_blank" rel="noopener noreferrer">arXiv:2604.04215</a>); Dong et al. <em>Beyond Left-to-Right: An Empirical Study of Diffusion LLMs for Code Comprehension</em> (2026-12-25, <a href="https://arxiv.org/abs/2612.42245" target="_blank" rel="noopener noreferrer">arXiv:2612.42245</a>).</li>',
    '</ol>'
  ].join('\n');

  /* ------------------------------------------------------------------------
     Chapter B2: 5D 分布式并行、激活重算与集群显存精确建模
     ------------------------------------------------------------------------ */
  var b2Html = [
    '<div class="reading-guide">',
    '  <p class="reading-guide-title">阅读指引 · 本章定位、前置知识与物理拓扑主线</p>',
    '  <p><strong>适用读者</strong>：大模型架构 / 预训练工程师、AI Infra / 分布式训练系统工程师。建议先掌握 <a class="cross-link" href="#a1">↗ A1 硬件屋顶线</a>、<a class="cross-link" href="#a5">↗ A5 集合通信与集群网络</a> 与 <a class="cross-link" href="#b1">↗ B1 现代架构矩阵维度</a>。</p>',
    '  <ul>',
    '    <li><strong>核心视角</strong>：以李博杰《深入理解 AI Infra》的“数据搬移五问”和物理带宽层级为钢尺——机内 NVLink（<code>900–1,800 GB/s</code> 双向）与跨机 InfiniBand（每卡 <code>50–100 GB/s</code> 单向）之间横亘着一个数量级的物理断层，5D 并行的全部设计归根结底就是把高频大字节通信锁在机内、把低频流水通信放到跨机。</li>',
    '    <li><strong>与 B5 的边界分工</strong>：本章聚焦 <strong>5D 并行拓扑、精确显存账本与激活重算物理</strong>；关于 Chinchilla 过训练缩放定律、万亿级去重过滤与 WSD 退火数据管线的深度拆解已独立成篇，详见 <a class="cross-link" href="#b5">↗ B5 预训练缩放定律与数据工程</a>（本章末尾保留 <a href="#b2/data-pipeline"><code>#data-pipeline</code></a> 系统衔接节说明批大小与序列长度边界）。</li>',
    '  </ul>',
    '</div>',

    '<details class="optional-primer">',
    '  <summary>单机 / 1–8 卡前置速览：进入万卡 5D 并行之前，先写对最小 PyTorch DDP 训练循环 <span class="primer-badge">[前置补课]</span></summary>',
    '  <div class="optional-primer-body">',
    '    <p>本章面向 64–16,384 卡级 5D 并行（FSDP2/TP/SP/PP/CP/EP）与 Korthikanti 精确激活重算。如果你还没写过单机多卡的 <strong>PyTorch DDP + BF16 <code>autocast</code> + <code>model.no_sync()</code> 梯度累积 + <code>no_decay</code> 参数分组</strong>，或者手头只有 <code>1×24 GB / 1×80 GB / 8×80 GB</code> 节点需要用 LoRA/QLoRA 微调 8B–70B 模型，建议先读 <a class="cross-link" href="#b7">↗ B7 中小团队微调实战与最小 DDP 循环</a>，再回到本章理解跨机显存墙与零气泡流水线。</p>',
    '  </div>',
    '</details>',

    '<div class="problem-opener">',
    '  <p class="problem-opener-label">OPENING ENGINEERING PUZZLE · 开篇双重集群谜题</p>',
    '  <p><strong>谜题一（静态显存仅 <code>5.24 GB</code>，为何一开训就秒爆 80 GB H100？）</strong>：你在 <code>W = 1,024</code> 张 80 GB H100 上启动 <strong>Llama-3 70B</strong>（<code>Ψ = 70.55B</code>）预训练，配置了经典的 3D 并行 <code>TP = 8, PP = 8 (1F1B), DP = 16 (ZeRO-1)</code>、序列长 <code>s = 8,192</code>、微批 <code>b = 1</code>。按 <code>16Ψ</code> 静态账本一算，每张卡的权重 + 梯度 + 优化器状态总共才区区 <strong><code>5.24 GB</code>（<code>4.88 GiB</code>）</strong>，仿佛还有 74 GB 富裕空间——可任务刚跑到第一个前向微批，Stage 0 便瞬间抛出 <code>CUDA Out of Memory</code>！用 Korthikanti 精确公式逐张量清点后才会倒吸一口冷气：在 <code>1F1B</code> 调度下，Stage 0 必须同时挂起 <code>PP = 8</code> 个在飞微批的 <code>10</code> 层完整激活，无重算时峰值激活显存高达惊人的 <strong><code>237.57 GB</code>（<code>221.25 GiB</code>）</strong>，是 80 GB 显存的 <strong><code>2.97×</code></strong>，且其中高达 <strong><code>90.40%</code></strong> 全被注意力分数与 Softmax 吞噬！</p>',
    '  <p><strong>谜题二（为何 DeepSeek-V3 在 2,048 张 H800 上果断砍掉 TP？）</strong>：传统千亿稠密训练奉 <code>TP = 8</code> 为铁律，但 DeepSeek-V3（671B MoE）在 2,048 张 H800 上反而采用了极具颠覆性的 <strong><code>TP = 1, PP = 16, EP = 64, DP = 128</code> + DualPipe 双向流水线</strong>。为什么砍掉 TP 不仅没有爆显存，反而通过节点限制路由（<code>M = 4</code>）与双向 F&amp;B 调度把昂贵的跨机 EP All-to-All 通信几乎完全藏进了计算背后？本章将用精确到字节的显存与通信方程把 5D 并行的全部底牌一次摊开。</p>',
    '</div>',

    '<h2 id="parallelism-5d">一、静态状态显存与 Korthikanti 激活重算精确建模</h2>',
    '<p>分布式训练排兵布阵的第一条铁律是<strong>先算清显存账本，再决定切分维度</strong>。单卡 HBM 中驻留的张量严格分为两大阵营：与批量大小和序列长度无关的<strong>静态状态显存（模型权重、梯度、优化器状态）</strong>，以及随微批大小 <code>b</code>、序列长度 <code>s</code> 与流水线在飞微批数线性乃至二次膨胀的<strong>动态激活显存（Forward Activations）</strong>。大量团队在估算新集群配额时只算静态 <code>16Ψ</code> 而忽略动态激活与碎片余量，最终导致上线反复 OOM 或盲目打开全重算白烧三分之一算力。</p>',

    '<h3 id="b2-static-memory">1. 混合精度静态显存精确账本：AdamW 16Ψ vs Muon 12Ψ</h3>',
    '<p>在现代 BF16 混合精度预训练中（为何不能直接用纯 BF16 更新权重，详见 <a class="cross-link" href="#b3">↗ B3 BF16 舍入死区</a>），每个可训练参数需要同时维护四类张量：前向/反向参与 GEMM 的 <strong>BF16 权重（<code>2 B</code>）</strong>、反向归约生成的 <strong>BF16 梯度（<code>2 B</code>）</strong>、供优化器精细累加的 <strong>FP32 主权重（<code>4 B</code>）</strong>，以及优化器自身的状态张量——<strong>AdamW</strong> 需保存一阶动量 <code>m_t</code>（<code>4 B</code>）与二阶方差 <code>v_t</code>（<code>4 B</code>），合计优化器 + 主权重占 <code>12 B</code>、全状态精确为 <strong><code>16Ψ</code> 字节</strong>；而下一代正交动量优化器 <strong>Muon</strong>（见 <a class="cross-link" href="#b3">↗ B3</a>）对 2D 线性权重彻底抛弃二阶矩 <code>v_t</code>，仅保留单份 FP32 动量缓冲 <code>B_t</code>（<code>4 B</code>），使 2D 参数全状态降至 <strong><code>12Ψ</code> 字节</strong>（优化器 + 主权重占 <code>8 B</code>）！</p>',
    '<p>以 <strong>Llama-3 70B</strong>（精确参数量 <code>Ψ = 70,553,706,496 ≈ 70.55B</code>）为基准标尺：纯 AdamW（<code>16Ψ</code>）全集群静态总显存为 <strong><code>1,128.86 GB</code>（<code>1,051.33 GiB</code>）</strong>；理想纯 Muon（<code>12Ψ</code>）为 <strong><code>846.64 GB</code>（<code>788.50 GiB</code>，省 <code>25.00%</code>）</strong>；而工程真实落地中，约 <code>2.10B</code> 的词嵌入、LM Head 与 1D RMSNorm 权重仍需保留 AdamW（<code>16 B</code>），其余 <code>68.45B</code> 的 2D 权重走 Muon（<code>12 B</code>），全集群精确静态显存为 <strong><code>855.06 GB</code>（<code>796.33 GiB</code>，实省 <code>24.25%</code>）</strong>。</p>',
    '<p>当我们将模型切分到 <code>W = 1,024</code> 张 GPU（<code>TP = 8, PP = 8, DP = 16, CP = 1</code>，每张卡仅负责 <code>1 / (TP × PP) = 1/64</code> 的模型切片，即 <code>1.102B</code> 参数）时，不同 ZeRO 切分级别与优化器组合下的精确单卡静态账本如下表所示（注：若缩小集群至 <code>W = 128</code> 即 <code>TP = 8, PP = 8, DP = 2</code>，ZeRO-1 + AdamW 单卡静态显存为 <code>2.20 + 2.20 + 13.23/2 = 11.02 GB</code>）：</p>',

    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr>',
    '        <th scope="col">切分策略与优化器（TP=8, PP=8, DP=16）</th>',
    '        <th scope="col" class="num">BF16 权重</th>',
    '        <th scope="col" class="num">BF16 梯度</th>',
    '        <th scope="col" class="num">FP32 主权重+状态</th>',
    '        <th scope="col" class="num">单卡静态总计</th>',
    '        <th scope="col" class="num">每步 DP 跨机通信</th>',
    '      </tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>ZeRO-0 (DDP) + AdamW</strong></td><td class="num">2.20 GB</td><td class="num">2.20 GB</td><td class="num">13.23 GB</td><td class="num"><strong>17.64 GB</strong> (16.43 GiB)</td><td class="num">4.13 GB (<code>4Ψ</code> B eq.)</td></tr>',
    '      <tr><td><strong>ZeRO-1 + AdamW</strong></td><td class="num">2.20 GB</td><td class="num">2.20 GB</td><td class="num">0.83 GB</td><td class="num"><strong>5.24 GB</strong> (4.88 GiB)</td><td class="num">4.13 GB (<code>4Ψ</code> B eq.)</td></tr>',
    '      <tr><td><strong>ZeRO-1 + Muon</strong></td><td class="num">2.20 GB</td><td class="num">2.20 GB</td><td class="num">0.55 GB</td><td class="num"><strong>4.96 GB</strong> (4.62 GiB)</td><td class="num">4.13 GB (<code>4Ψ</code> B eq.)</td></tr>',
    '      <tr><td><strong>ZeRO-2 + AdamW</strong></td><td class="num">2.20 GB</td><td class="num">0.14 GB</td><td class="num">0.83 GB</td><td class="num"><strong>3.17 GB</strong> (2.95 GiB)</td><td class="num">4.13 GB (<code>4Ψ</code> B eq.)</td></tr>',
    '      <tr><td><strong>ZeRO-3 / FSDP2 + AdamW</strong></td><td class="num">0.14 GB</td><td class="num">0.14 GB</td><td class="num">0.83 GB</td><td class="num"><strong>1.10 GB</strong> (1.03 GiB)</td><td class="num"><strong>6.20 GB</strong> (<code>6Ψ</code> B, 1.5×)</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',

    '<p>当模型从稠密 70B 切换为 <strong>细粒度 MoE（如 DeepSeek-V3 <code>671B</code> 总参）</strong> 时，静态显存切分不能简单把全参数除以 <code>TP × PP</code>，必须把总参数拆为<strong>非路由共享参数 <code>Ψ_shared</code></strong>（Attention / Embedding / LM Head / 稠密层 / 共享专家，沿 <code>TP × PP</code> 切分并在 <code>DP</code> 间做 ZeRO 切分）与<strong>路由专家参数 <code>Ψ_routed</code></strong>（沿 <code>PP × EP</code> 切分并在 <code>expertDp = (DP × TP) / EP</code> 间做优化器切分）。以 DeepSeek-V3 在 <code>W = 2,048</code> 张 H800（<code>TP = 1, PP = 16, EP = 64, DP = 128, expertDp = 2</code>）开启 <strong>DualPipe（<code>2×</code> 权重驻留）</strong> 为例：每个 Stage 托管全模 <code>1/16</code> 的共享权重与 <code>1/(16 × 64) = 1/1,024</code> 的路由专家权重，乘以 DualPipe 的双端权重倍率并叠加 ZeRO-1 优化器分片（共享态除以 <code>128</code>、专家态除以 <code>expertDp = 2</code>）后，单卡静态状态总计恰好收敛在极其健康的 <strong><code>21.25 GB/GPU</code></strong>（与下方 <code>Calc 2</code> 引擎逐字节对齐），为 80 GB H800 留出了超过 50 GB 的激活与通信缓冲空间！</p>',
    '<p><strong>为何万卡集群宁可加大 <code>DP</code> 做 ZeRO-1/2 切分，也极少在预训练启用 ZeRO-Offload（CPU 优化器卸载）？</strong> 还是算一笔 PCIe 带宽账就彻底明白：在 Llama-3 70B（<code>TP=8, PP=8</code>）单卡未做 DP 切分时，FP32 主权重 + AdamW 状态合计 <code>13.23 GB</code>，BF16 梯度 <code>2.20 GB</code>；如果把优化器卸到主机内存跑 CPU Adam，每步不仅要经 PCIe Gen5（<code>50 GB/s</code> 有效单向）把 <code>2.20 GB</code> 梯度搬给 CPU、算完再把 <code>2.20 GB</code> 新权重搬回 GPU（双向通信外加 CPU 端 <code>~100–250 ms</code> 标量更新），远慢于跨机 <code>DP = 16</code> 切分后每卡仅 <code>0.83 GB</code> 常驻 HBM 并在 GPU 上 <code>&lt; 2 ms</code> 完成的融合 <code>FusedAdamW</code>！CPU 优化器卸载因此仅适用于单机/小集群显存极端受限的微调场景。</p>',

    '<h3 id="b2-korthikanti">2. Korthikanti 逐层激活公式、选择性重算与 PCIe CPU Offload 带宽账</h3>',
    '<p>为什么单卡静态显存仅 <code>5.24 GB</code> 依然会秒爆 80 GB H100？答案在于<strong>前向激活张量的生命周期</strong>：反向传播计算 <code>dW = Xᵀ dY</code> 时，每个线性层、非线性门控和 Softmax 都必须持有对应的前向输入张量。Korthikanti 等人（MLSys 2023，<code>arXiv:2205.05198</code>）首次给出了标准 Transformer 层在开启与关闭 Sequence Parallelism（SP）时的精确激活字节公式：</p>',

    '<div class="formula-card">',
    '  <div class="formula-header">',
    '    <span>Korthikanti 精确激活显存方程（SP vs 无 SP）与选择性注意力重算算力开销</span>',
    '    <span class="formula-tag">ACTIVATION MEMORY · B2</span>',
    '  </div>',
    '  <div class="formula-expr">' +
    '① 开启 SP（单层）：   M_act/layer = s_loc · b · h · ( 34 / t  +  5 · a · s_loc / (h · t) )   [Bytes]\n' +
    '② 关闭 SP（单层）：   M_act/layer = s_loc · b · h · ( 10 + 24 / t  +  5 · a · s_loc / (h · t) )\n' +
    '③ 1F1B Stage 0 峰值： M_peak      = (L / PP) × PP × M_act/layer = L × M_act/layer\n' +
    '④ 选择性注意力重算：  ΔFLOPs      = (4 b s² h) / [3 · (24 b s h² + 4 b s² h)] = 1 / 21 = +4.76%  (@ s = h)' +
    '</div>',
    '  <dl class="formula-legend">',
    '    <div><dt>s_loc, b, h, a</dt><dd>本地序列长 <code>s / CP</code>、微批大小、隐藏维、注意力 Q 头数（Llama-3 70B: <code>8192, 1, 8192, 64</code>）</dd></div>',
    '    <div><dt>34/t vs 10+24/t</dt><dd>关闭 SP 时 LayerNorm/Dropout 的 <code>10 sbh</code> 激活在每张 TP 卡上完整冗余复制；开启 SP 后全部除以 <code>t = TP</code></dd></div>',
    '    <div><dt>5·a·s_loc/(h·t)</dt><dd>注意力核心激活项（Score <code>2</code> + Softmax <code>2</code> + Dropout mask <code>1</code> = <code>5</code> B）；当 <code>s = 8192, a = 64, t = 8</code> 时该项高达 <strong><code>40.00</code></strong>！</dd></div>',
    '    <div><dt>1F1B Stage 0</dt><dd>最早启动前向、最晚完成反向，同时在飞 <code>PP</code> 个微批，承受 <code>(L/PP)×PP = L</code> 整模等效层激活</dd></div>',
    '  </dl>',
    '  <p class="formula-intuition"><strong>黄金压缩杠杆：</strong>在 <code>s = 8,192</code> 下，注意力激活系数 <code>40.00</code> 占去总激活 <code>44.25</code> 的 <strong><code>90.40%</code></strong>，但其计算量却只占整层前反向 FLOPs 的区区 <strong><code>4.76%</code></strong>（Llama-3 70B 含 GQA-8 与 <code>3.5h</code> SwiGLU 精确为 <code>4.52%</code>）！只丢弃并重算注意力核心（<code>selective_attn</code>），就能用不到 5% 的算力税把峰值激活狂砍 <strong><code>10.4×</code></strong>（<code>237.57 → 22.82 GB</code>），彻底甩开“全重算浪费 <code>+33.33%</code> 算力（<code>6ND → 8ND</code>）”的粗暴旧时代。</p>',
    '</div>',

    '<p>把 <strong>Llama-3 70B</strong>（<code>L = 80, h = 8,192, a = 64, s = 8,192, b = 1, TP = 8, PP = 8 (1F1B), CP = 1</code>，基准单元 <code>s_loc · b · h = 67,108,864</code>，Stage 0 乘子为 <code>80</code>）代入全部重算档位，并用 PCIe Gen5 单向带宽（理论 <code>64 GB/s</code>，真实 DMA 有效吞吐约 <strong><code>50 GB/s</code></strong>）对比 H100 单层前向计算时间（每卡单层因果前向 <code>1.890 TFLOPs</code>，在 <code>50%</code> MFU 即 <code>494.8 TFLOPS</code> 下耗时精确为 <strong><code>3.82 ms</code></strong>），即可看穿 <strong>CPU Offload（激活卸载）</strong> 何时有效、何时彻底卡死流水线：</p>',

    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr>',
    '        <th scope="col">激活重算模式</th>',
    '        <th scope="col">SP 开关</th>',
    '        <th scope="col" class="num">系数 (×sbh)</th>',
    '        <th scope="col" class="num">单层激活体积</th>',
    '        <th scope="col" class="num">Stage 0 峰值显存</th>',
    '        <th scope="col" class="num">重算 FLOP 税</th>',
    '        <th scope="col" class="num">PCIe Gen5 Offload (@50GB/s)</th>',
    '      </tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong><code>none</code> (无重算)</strong></td><td>开</td><td class="num">44.25</td><td class="num">2,969.57 MB (2,832 MiB)</td><td class="num"><strong>237.57 GB</strong> (221.25 GiB)</td><td class="num">0.00%</td><td class="num">59.39 ms (<strong>15.5×</strong> 严重阻塞)</td></tr>',
    '      <tr><td><code>none</code> (无重算)</td><td>关</td><td class="num">53.00</td><td class="num">3,556.77 MB (3,392 MiB)</td><td class="num"><strong>284.54 GB</strong> (265.00 GiB)</td><td class="num">0.00%</td><td class="num">71.14 ms (18.6× 严重阻塞)</td></tr>',
    '      <tr><td><strong><code>selective_attn</code> (最优)</strong></td><td><strong>开</strong></td><td class="num"><strong>4.25</strong></td><td class="num"><strong>285.21 MB</strong> (272 MiB)</td><td class="num"><strong>22.82 GB</strong> (21.25 GiB)</td><td class="num"><strong>+4.76%</strong>*</td><td class="num">5.70 ms (1.49× 仍卡 PCIe)</td></tr>',
    '      <tr><td><code>selective_attn</code> (无 SP 陷阱)</td><td>关</td><td class="num">13.00</td><td class="num">872.42 MB (832 MiB)</td><td class="num"><strong>69.79 GB</strong> (65.00 GiB)</td><td class="num">+4.76%*</td><td class="num">17.45 ms (3.06× 激活暴涨)</td></tr>',
    '      <tr><td><strong><code>selective_attn_swiglu</code></strong></td><td>开</td><td class="num">2.50</td><td class="num">167.77 MB (160 MiB)</td><td class="num"><strong>13.42 GB</strong> (12.50 GiB)</td><td class="num">~+11%</td><td class="num"><strong>3.36 ms &lt; 3.82 ms</strong> (完美掩盖!)</td></tr>',
    '      <tr><td><code>full</code> (逐层全重算)</td><td>开</td><td class="num">0.25</td><td class="num">16.78 MB (16 MiB)</td><td class="num"><strong>1.34 GB</strong> (1.25 GiB)</td><td class="num"><strong>+33.33%</strong></td><td class="num">0.34 ms (显存极省但白烧 1/3 算力)</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',
    '<p class="table-note">*注：<code>+4.76%</code> 对应 Korthikanti 标准 4h-FFN（<code>24 bsh² + 4 bs²h</code>）；Llama-3 70B 含 GQA-8 与 <code>3.5h</code> SwiGLU（<code>25.5 bsh² + 4 bs²h</code>）精确为 <code>+4.52%</code>。另见“无 SP 陷阱”：忘记开启 SP 会让 <code>selective_attn</code> 的 Stage 0 峰值瞬间暴涨 <strong><code>3.06×</code></strong>（从 <code>22.82 GB</code> 飙升至 <code>69.79 GB</code>，白白多吃 <strong><code>46.97 GB</code></strong> 显存！）。同时，仅在叠加 <code>selective_attn_swiglu</code> 把单层待卸载体压到 <code>167.77 MB</code>（<code>3.36 ms &lt; 3.82 ms</code>）或换用 Grace-Hopper NVLink-C2C（<code>450 GB/s</code>）时，CPU Offload 才能实现零停顿计算通信掩盖。</p>',

    '<p>在把理论显存公式映射到真实物理 GPU 时，还必须同时核算两项极易踩坑的系统工程余量：<strong>① HBM 实际可用安全水位（Memory Headroom）</strong>：标称 <code>80.0 GB (74.51 GiB)</code> 的 H100 并不能把张量塞满到 <code>79 GB</code>——CUDA 运行时上下文与 cuBLAS/cuDNN GEMM 临时工作区（Workspace）常驻占用 <code>1.5–2.5 GB</code>，多组 NCCL 集合通信（DP/TP/PP/CP/EP）的 Ring/Tree 通信缓冲合计占用 <code>2.0–4.0 GB</code>，叠加 PyTorch 缓存分配器在长短生命周期张量交错时的 <code>5%–8%</code> 地址碎片，真正留给“静态状态 + 动态激活”的安全上限仅为 <strong><code>68–72 GB</code></strong>（生产必备环境变量 <code>PYTORCH_CUDA_ALLOC_CONF=expandable_segments:True</code>，用虚拟内存页映射消除大块碎片 OOM）。<strong>② CPU Offload 的微批不变性陷阱</strong>：有工程师直觉认为“把微批 <code>b</code> 从 <code>1</code> 增大到 <code>4</code> 能摊薄 PCIe 卸载开销”——这是一个经典误判！当 <code>b</code> 放大 <code>4×</code> 时，单层前向 FLOPs（<code>3.82 ms → 15.28 ms</code>）与待卸载的 <code>selective_attn</code> 激活体积（<code>285.21 MB → 1,140.85 MB</code>）严格同比例放大 <code>4×</code>，PCIe 有效耗时也同步拉长到 <code>22.82 ms</code>，依然 <strong><code>1.49×</code> 卡死在 PCIe Gen5 总线上</strong>！改变“算力 vs 卸载带宽”比值的唯一途径只有两条：向上减少单层待卸载体（切到 <code>selective_attn_swiglu</code> 把比值压到 <code>3.36 / 3.82 = 0.88</code>），或向下升级主机互连物理带宽（如 Grace-Hopper / GB200 的 <code>450 GB/s</code> NVLink-C2C，将 <code>285.21 MB</code> 卸载时间从 <code>5.70 ms</code> 压缩至仅 <code>0.63 ms</code>）。</p>',

    '<details class="optional-deep deep-derivation">',
    '  <summary>Korthikanti 34 字节系数与 5as/h 注意力项逐张量精确清点（BF16=2B, Mask=1B）</summary>',
    '  <div class="optional-deep-body">',
    '    <p>把一个标准 Transformer 块拆开，清点反向传播必须留存的每一个前向中间张量（单位均归约为 <code>s · b · h</code> 字节倍数）：</p>',
    '    <ul>',
    '      <li><strong>Self-Attention 非二次项（非 TP <code>3 sbh</code> + TP 切分 <code>8 sbh / t</code>）</strong>：QKV 线性投影共享输入（<code>2 sbh</code>，开 SP 后降为 <code>2/t</code>）与注意力残差 Dropout 掩码（<code>1 sbh</code>，SP 降为 <code>1/t</code>）合计 <code>3 sbh</code>；经列切分后的 <code>Q, K</code> 输入（<code>2/t + 2/t = 4/t</code>）、<code>V</code> 输入（<code>2/t</code>）以及输出线性层 <code>W_O</code> 输入（<code>2/t</code>）合计 <strong><code>8 sbh / t</code></strong>。</li>',
    '      <li><strong>MLP / FFN 支路（非 TP <code>3 sbh</code> + TP 切分 <code>16 sbh / t</code>）</strong>：第一线性层 <code>W_1 (h→4h)</code> 共享输入（<code>2 sbh</code>，SP 降为 <code>2/t</code>）与残差 Dropout 掩码（<code>1 sbh</code>，SP 降为 <code>1/t</code>）合计 <code>3 sbh</code>；进入 GeLU 非线性层的 <code>4h</code> 宽度张量（<code>8/t</code>）与第二线性层 <code>W_2 (4h→h)</code> 输入（<code>8/t</code>）合计 <strong><code>16 sbh / t</code></strong>。</li>',
    '      <li><strong>双归一化层（非 TP <code>4 sbh</code>）与精确汇总</strong>：Attention 入口与 MLP 入口的两次 LayerNorm/RMSNorm 各保留 BF16 输入 <code>2 sbh</code>，合计 <code>4 sbh</code>。汇总全部非二次项：在纯 TP（关闭 SP）下，冗余复制项精确为 <code>3 + 3 + 4 = 10 sbh</code>，原生 TP 切分项精确为 <code>8/t + 16/t = 24 sbh / t</code>，即 <strong><code>(10 + 24/t) sbh</code></strong>；开启 SP 后，全部 <code>10 sbh</code> 沿序列维切分 <code>t</code> 份，精确化简为 <strong><code>34 sbh / t</code></strong>！</li>',
    '      <li><strong>注意力核心 <code>O(s²)</code> 项（<code>5 a s² b / t</code>）</strong>：Attention Score 矩阵 <code>Q Kᵀ</code>（BF16 占 <code>2 a s² b / t</code>）+ Softmax 概率输出 <code>P</code>（BF16 占 <code>2 a s² b / t</code>）+ Attention Dropout 布尔掩码（INT8 占 <code>1 a s² b / t</code>）= <strong><code>5 a s² b / t = sbh · (5 a s / (h t))</code></strong>。当开启 FlashAttention-2/3/4 或 <code>selective_attn</code> 时，整个 <code>5 a s² b / t</code> 项从未落地到 HBM，而是于反向传播在片上 SRAM 内以微不足道的 <code>+4.76%</code> FLOPs 即时重算！</li>',
    '    </ul>',
    '  </div>',
    '</details>',

    '<h2 id="b2-dp-tp">二、DP / ZeRO / FSDP2 与 TP+SP 通信精确等价证明</h2>',
    '<p>把单卡显存压进安全线后，下一步的核心工程命题是：如何在 <code>1,024–16,384</code> 张卡上切分权重、序列与计算，同时不让集合通信拖垮 MFU？先厘清最基础、也最容易产生“因子 2 笔误”的两个并行维度：<strong>跨机数据并行（DP / ZeRO / FSDP2）</strong>与<strong>机内张量+序列并行（TP + SP）</strong>。</p>',

    '<h3 id="zero-fsdp2">1. DP / ZeRO-1/2/3 / HSDP 与 PyTorch FSDP2（DTensor）</h3>',
    '<p>经典 <strong>DDP（ZeRO-0）</strong> 在每张 DP 卡上完整复制全部 <code>16Ψ</code> 状态，反向结束后对 BF16 梯度执行一次 Ring AllReduce。以精确单位口径记（切忌混淆“BF16 元素数”与“字节数”！）：Ring AllReduce 拆分为一次 ReduceScatter（搬运 <code>((N_d-1)/N_d)Ψ</code> 元素）+ 一次 AllGather（再搬运 <code>((N_d-1)/N_d)Ψ</code> 元素），合计每卡每步收发 <strong><code>2((N_d-1)/N_d)Ψ</code> 个 BF16 元素 = <code>4((N_d-1)/N_d)Ψ</code> 字节</strong>。在 Llama-3 70B（<code>TP=8, PP=8, DP=16</code>，每卡分片参数 <code>Ψ_loc = 1.102B</code>）下，单步精确为 <strong><code>4.13 GB</code></strong>。</p>',
    '<p><strong>ZeRO（Rajbhandari et al., SC 2020）</strong> 逐步消除冗余副本，却在通信量上划出了一条关键分界线：</p>',
    '<ul>',
    '  <li><strong>ZeRO-1（切分优化器状态）与 ZeRO-2（切分优化器 + 梯度）</strong>：反向阶段改用 ReduceScatter 让每张 DP 卡只聚合自己管辖的那 <code>1/N_d</code> 份梯度，更新本地优化器切片后再通过 AllGather 广播更新后的 BF16 权重——总通信量与 DDP <strong>严格完全相等</strong>，同为 <strong><code>2Ψ</code> BF16 元素 = <code>4Ψ</code> 字节（<code>4.13 GB/step</code>）</strong>，却砍掉了 <code>75%–87.5%</code> 静态显存！这也是工业界万卡 3D 并行最常用 ZeRO-1 的原因。</li>',
    '  <li><strong>ZeRO-3 / FSDP（全切分权重 + 梯度 + 优化器）</strong>：每层前向计算前必须临时 AllGather 完整 BF16 权重（<code>+1Ψ</code> 元素）并在算完后释放；反向计算前必须<strong>再次 AllGather 权重（<code>+1Ψ</code> 元素）</strong>，梯度算出后 ReduceScatter 归约（<code>+1Ψ</code> 元素）——总通信量升至 <strong><code>3((N_d-1)/N_d)Ψ</code> 个 BF16 元素 = <code>6((N_d-1)/N_d)Ψ</code> 字节（精确 <code>1.5×</code> DDP，Llama-3 70B 下为 <code>6.20 GB/step</code>）</strong>。在数百节点跨机规模下，通常结合 <strong>HSDP（Hybrid Sharded Data Parallel）</strong>：机内（或单 Pod 内）做 ZeRO-3 切分、跨 Pod 做 ZeRO-0/1 梯度 AllReduce，将 <code>1.5×</code> 权重预取通信锁在高速域内。</li>',
    '</ul>',

    '<div class="compare-grid">',
    '  <div class="compare-col" data-tone="danger">',
    '    <p class="compare-col-title">✕ 上一代 PyTorch FSDP1（FlatParameter 拼接模型）</p>',
    '    <ul>',
    '      <li>将整层所有异构权重（Norm、2D Linear、Bias）强行展平拼接成一根巨大 1D <code>FlatParameter</code> 缓冲再做切分。</li>',
    '      <li><strong>致命痛点</strong>：① 极易引发 CUDA Allocator 显存碎片与 <code>record_stream</code> 延迟释放毛刺；② 难以与 <code>TP</code>、<code>CP</code> 正交叠加（手写钩子冲突）；③ 无法按参数粒度差异化应用 FP8 量化或 <strong>Muon 2D / AdamW 1D 混合优化器</strong>；④ 保存 Checkpoint 需昂贵的全局聚合重排。</li>',
    '    </ul>',
    '  </div>',
    '  <div class="compare-col" data-tone="ok">',
    '    <p class="compare-col-title">✓ 现代 PyTorch FSDP2（fully_shard + 逐参数 DTensor）</p>',
    '    <ul>',
    '      <li>彻底废除 <code>FlatParameter</code>，将每个模型权重独立表示为第 0 维切分的 <strong><code>DTensor(Shard(0))</code></strong>（详见官方文档）。</li>',
    '      <li><strong>工程红利</strong>：① 原生零碎片、显存行为完全确定；② 无缝组合多维 <code>DeviceMesh("dp", "cp", "tp")</code>，轻松实现 <code>FSDP2 + TP + SP + CP</code> 组合并行；③ 天然支持按张量类型挂载 <code>Float8Tensor</code> 与 <code>torch.optim.Muon</code>；④ 配合 PyTorch DCP / ByteCheckpoint 直接按 <code>DTensor</code> 元数据异步无聚合存盘。</li>',
    '    </ul>',
    '  </div>',
    '</div>',

    '<p>在通信隐藏与扩展性层面，PyTorch FSDP2 与底层 NCCL 集合通信（参见 Zhiyi Hu 等人 <code>arXiv:2507.04786</code> 与十万卡通信综述 <code>arXiv:2510.20171</code>）的协同细节决定了万卡规模下的有效带宽利用率：首先，FSDP2 虽然相比 ZeRO-1/2 多出 <code>1.5×</code> 权重拉取通信（<code>6Ψ</code> B vs <code>4Ψ</code> B），但通过<strong>前向双缓冲异步预取（<code>set_modules_to_forward_prefetch</code>）</strong>与<strong>反向异步 <code>ReduceScatter</code> 重叠</strong>——在 GPU 正在计算第 <code>l</code> 层 Tensor Core GEMM 时，后台独立通信流提前执行第 <code>l+1</code> 层权重的 <code>AllGather</code>——只要单层计算时间大于该层权重的跨机 <code>AllGather</code> 时间（即足够大的每卡批大小 <code>b·s</code>），这 <code>+2Ψ</code> B 额外通信几乎可以 100% 隐身在计算背后！其次，当 <code>DP</code> 规模推上数千节点时，单纯依赖跨机全范围 FSDP2（纯 ZeRO-3）会让小包 <code>AllGather</code> 延迟迅速放大并受限于跨机树形带宽；此时切换为 <strong>2D HSDP（机内 8 卡或单机柜 72 卡 NVLink 域做 <code>Shard</code>，跨机 InfiniBand 域做 <code>Replicate</code> 梯度归约）</strong>，既吃到了 NVSwitch NVLS 多播硬件加速（机内聚合带宽近乎线速），又把跨机通信彻底降回了每步末尾一次大块异步梯度 <code>AllReduce</code>。最后，在梯度累积（<code>M</code> 个微批才更新一次参数）场景下，务必对前 <code>M - 1</code> 个微批调用 <code>model.set_requires_gradient_sync(False)</code> 关闭跨卡梯度归约，仅在本地累加未切分梯度，等到最后一个微批才触发单次 <code>ReduceScatter</code>；若单卡显存尚有余量，甚至可将 FSDP2 设为 <code>reshard_after_forward=False</code>（退化为 ZeRO-2 行为，前向后不释放权重，彻底省去反向传播的第二次 <code>AllGather</code>），把每步网络流量直接削减三分之一！</p>',

    '<details class="optional-deep deep-spec">',
    '  <summary>PyTorch FSDP2 DTensor 布局语义（Shard / Replicate / Partial）与嵌套 TP 零重排规则</summary>',
    '  <div class="optional-deep-body">',
    '    <p>PyTorch 2.x 分布式体系之所以能够以声明式代码组合 <code>(dp, cp, tp)</code> 多维并行，全赖 <strong><code>DTensor</code>（Distributed Tensor）</strong> 的三种正交分片放置原语（Placement）：<strong><code>Shard(dim)</code></strong> 表示沿指定逻辑维均匀切分、<strong><code>Replicate()</code></strong> 表示在子网格各卡完全复制、<strong><code>Partial(reduce_op)</code></strong> 表示各卡持有待归约的部分和（如 <code>RowwiseParallel</code> 刚算完矩阵乘尚未归约的状态）。在 <code>FSDP2 + TP + SP</code> 联合装配时必须严格遵守三条底层契约：</p>',
    '    <ul>',
    '      <li><strong>正交切分轴防步幅拷贝</strong>：<code>fully_shard</code> 默认沿模型参数第 <code>0</code> 维施加 <code>Shard(0)</code>，而 <code>ColwiseParallel</code> 同样切分输出维度（<code>weight.shape[0]</code>），<code>RowwiseParallel</code> 切分输入维度（<code>weight.shape[1]</code>）。在二维 <code>DeviceMesh("dp", "tp")</code> 上，同一权重先被 TP 切分、再被 FSDP2 沿第 0 维做二次嵌套切分，要求每层权重外维必须被 <code>TP × DP_shard</code> 整除（或在无法整除时退化为显式 padding），否则会触发隐式内存重排导致性能退化。</li>',
    '      <li><strong>消除 <code>Partial → Replicate</code> 多余 <code>AllReduce</code></strong>：如果忘记在 <code>RowwiseParallel</code> 上显式传入 <code>output_layouts=Shard(1)</code>（序列维），<code>DTensor</code> 会先触发一次 <code>AllReduce</code> 把 <code>Partial</code> 转为 <code>Replicate</code>，再在下一层的 <code>SequenceParallel</code> 入口重新切分序列——直接平白浪费一半通信带宽！声明 <code>output_layouts=Shard(1)</code> 后，<code>DTensor</code> 调度器会自动将 <code>Partial → Shard(1)</code> 精确编译为单次 <code>ReduceScatter</code>，守住 TP+SP 零增字节不变式。</li>',
    '      <li><strong>混合精度 <code>reduce_dtype=torch.float32</code> 与梯度累加语义</strong>：虽然前向与反向 GEMM 在 BF16/FP8 中执行，跨数千张 DP 卡的梯度 <code>ReduceScatter</code> 若在 BF16 中直接归约，极易因指数对齐舍入导致小梯度系统性消失（见 <a class="cross-link" href="#b3">↗ B3</a>）。FSDP2 的 <code>MixedPrecisionPolicy(param_dtype=bfloat16, reduce_dtype=float32)</code> 保证跨节点归约全程保持 FP32 精度，仅在单卡权重更新完毕后再向下转型回 BF16。</li>',
    '    </ul>',
    '  </div>',
    '</details>',
    '<p><strong>从手写配方走向 PyTorch 原生自动并行（AutoParallel，<code>arXiv:2611.08660</code>，2026 年 11 月）</strong>：在多维 <code>DeviceMesh</code> 与异构/MoE 混合架构下，手工编写切分策略极易在序列长度或硬件拓扑变化时落入次优。Meta PyTorch 团队推出的 <strong>AutoParallel</strong> 在联合前反向计算图上基于硬件感知代价模型自动求解全局 SPMD 切分方案，直接物化为<strong>普通 PyTorch 代码</strong>并与 TorchTitan <code>GraphTrainer</code> 全图 Inductor 编译（含通信—计算重叠与集合分桶）无缝衔接，同时允许以显式放置契约与用户自定义的 CP / MoE 动态并行区域组合；在最多 4D 网格 / <code>128 × H100</code> 上实测吞吐持平或超越专家手写 TorchTitan 配方最高 <strong><code>+18.3%</code></strong>。</p>',

    '<h3 id="tp-sp">2. Megatron TP + Sequence Parallelism（SP）共轭通信精确守恒证明</h3>',
    '<p>当单层权重或激活仍超出单卡容量时，<strong>张量并行（Tensor Parallelism，Megatron-LM，Narayanan et al., SC 2021）</strong> 沿隐藏维切分每层内部的两个大型矩阵乘块（Self-Attention 与 MLP）：第一个投影采用 <strong>ColumnParallelLinear</strong>（按输出列切分 <code>t</code> 份，各卡各自独立完成 SiLU/Softmax 非线性），第二个投影采用 <strong>RowParallelLinear</strong>（按输入行切分 <code>t</code> 份，局部乘完后执行一次 <code>AllReduce</code> 求和还原完整隐藏态）。</p>',
    '<p>但经典 TP 留下了一块顽固盲区：夹在 Attention 与 MLP 之间的 <strong>RMSNorm / LayerNorm 与残差 Dropout</strong> 在每张 TP 卡上仍以完整序列长度 <code>s</code> 冗余运行并保存 <code>10 sbh</code> 激活！Korthikanti（<code>arXiv:2205.05198</code>）引入 <strong>Sequence Parallelism（SP）</strong>：利用 <code>AllReduce ≡ ReduceScatter + AllGather</code> 的代数分解，在 RowParallel 出口<strong>只做 <code>ReduceScatter</code></strong>（把聚合后的完整张量立刻沿序列维 <code>s</code> 切分给 <code>t</code> 张卡，每卡仅持 <code>s/t</code> 长度！），于是 RMSNorm、残差加法与 Dropout 全部在 <code>s/t</code> 切片上零冗余执行并省去 <code>10(1 - 1/t) sbh</code> 激活；等到进入下一个 ColumnParallel 入口前再做一次 <code>AllGather</code> 拼回完整序列！</p>',

    '<div class="formula-card">',
    '  <div class="formula-header">',
    '    <span>TP vs TP+SP 共轭算子 f/f̄ 通信量严格守恒证明（严守元素与字节双口径）</span>',
    '    <span class="formula-tag">TP+SP INVARIANCE · B2</span>',
    '  </div>',
    '  <div class="formula-expr">' +
    '① 纯 TP（无 SP）：前向 2×AllReduce + 反向 2×AllReduce = 4×AllReduce(bsh)\n' +
    '                  = 4 × [ 2 · ((t-1)/t) · bsh ] = 8 · ((t-1)/t) · bsh  [BF16 元素]\n' +
    '                  = 16 · ((t-1)/t) · bsh                               [BF16 字节]\n' +
    '② TP + SP：       前向 (2×AG + 2×RS) + 反向 (2×RS + 2×AG) = 4×AG + 4×RS\n' +
    '                  = (4 + 4) × ((t-1)/t) · bsh   = 8 · ((t-1)/t) · bsh  [BF16 元素]\n' +
    '                  = 16 · ((t-1)/t) · bsh                               [BF16 字节]\n' +
    '③ Llama-3 70B 核验 (t=8, s=8192, b=1, h=8192)：469.76M 元素 = 939.52 MB (896.00 MiB) / 层！' +
    '</div>',
    '  <dl class="formula-legend">',
    '    <div><dt>要素零增量</dt><dd>SP 不仅没有增加哪怕 <code>1 Byte</code> 的总通信量，反而将每层激活显存硬生生砍掉 <code>8.75 sbh = 587.20 MB/层</code>（Stage 0 总省 <strong><code>46.97 GB</code></strong>！）</dd></div>',
    '    <div><dt>强同步硬约束</dt><dd>TP+SP 通信全部落在前向/反向关键路径（无法完全被下层遮蔽）；按 <code>939.52 MB/层 × 80 层 = 75.16 GB/step</code> 算，必须死锁机内 <strong>NVLink（<code>450–900 GB/s</code> 单向）</strong>，严禁跨机 IB（<code>50 GB/s</code> 会让通信暴涨 <code>9×</code> 直接腰斩 MFU）！</dd></div>',
    '  </dl>',
    '  <p class="formula-intuition"><strong>物理铁律：</strong>凡是开启 <code>TP &gt; 1</code> 的现代预训练任务，永远默认绑定开启 <code>SP</code>（零通信税、白赚 3× 激活压缩）；同时除非使用 GB200 NVL72 全机柜大 NVLink 域，否则单节点 8 卡机器上 <code>TP</code> 的绝对物理上限就是 <code>8</code>。</p>',
    '</div>',

    '<p>进一步用集合通信的 <strong><code>α-β</code> 延迟—带宽模型</strong>（参见 <a class="cross-link" href="#a5">↗ A5 集合通信与集群网络</a>）定量验算 <code>TP+SP</code> 为何绝不可跨机：在 Llama-3 70B（<code>TP=8, s=8,192, b=1, h=8,192</code>）下，单层前向 + 反向全双工单向链路合计传输 <strong><code>939.52 MB</code></strong>（即前向与反向各 <code>469.76 MB</code>，各对应 <code>2×AG + 2×RS</code>）。单层因果前向计算在 H100（50% MFU = <code>494.8 TFLOPS</code>）上仅耗 <code>3.82 ms</code>，前反向总计算约 <strong><code>11.46 ms</code></strong>。如果在机内 <strong>NVLink 4（单卡单向有效带宽约 <code>380–420 GB/s</code>，开启 NVSwitch 多播归约 NVLS 接近满速）</strong> 上跑，每层全部 <code>939.52 MB</code> 通信耗时仅约 <strong><code>2.24–2.47 ms</code></strong>，占单层计算时间不到 <code>20%</code>，且其中 <code>AllGather</code> 还可与 <code>ColumnParallel</code> 分块矩阵乘做细粒度 GEMM-Comm 重叠（异步 Tensor Core 切块流水），将真实暴露通信压到 <code>&lt; 8%</code>；但一旦把 <code>TP</code> 跨过节点边界压到 <strong>400Gb/s InfiniBand（有效单向 <code>~45–50 GB/s</code>）</strong>，同样 <code>939.52 MB</code> 的强同步通信时间立刻暴涨至 <strong><code>18.79–20.88 ms</code></strong>——整整比单层全部前反向计算（<code>11.46 ms</code>）还要长 <strong><code>1.6×–1.8×</code></strong>，GPU 超过六成时间彻底停在 NCCL 同步栅栏上，整机 MFU 从 <code>52%</code> 断崖跌破 <code>20%</code>！因此，在规划任何新模型并行拓扑前，必须先把每层 <code>TP+SP</code> 字节数除以目标物理域的有效单向 BusBW（AG/RS 为 <code>AlgBW × (t-1)/t</code>，等效 AllReduce 为 <code>AlgBW × 2(t-1)/t</code>），确认 <code>T_comm / T_comp &lt; 0.25</code> 再落地。</p>',

    '<figure class="diagram-figure">',
    '  <div class="diagram-scroll">',
    '    <svg class="tech-diagram" viewBox="0 0 760 392" role="img" aria-label="图 B2-1：Megatron TP+SP 共轭算子前反向数据流、通信守恒与 10 sbh 激活切分图">',
    '      <defs>',
    '        <marker id="b2-f1-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-ink)" />',
    '        </marker>',
    '        <marker id="b2-f1-dash" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-line)" />',
    '        </marker>',
    '      </defs>',
    '      <rect x="0" y="0" width="760" height="392" rx="6" fill="var(--diag-bg)" />',
    '      <text x="380" y="28" text-anchor="middle" fill="var(--diag-ink)" font-size="15" font-weight="700">Megatron TP + SP 前反向共轭通信守恒：零增字节切分 10 sbh 激活</text>',

    '      <rect x="18" y="48" width="126" height="106" rx="6" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.6" />',
    '      <text x="81" y="76" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="700">SP 区域 (s/t)</text>',
    '      <text x="81" y="100" text-anchor="middle" fill="var(--diag-ink)" font-size="13">RMSNorm + 残差</text>',
    '      <text x="81" y="122" text-anchor="middle" fill="var(--diag-ink)" font-size="13">激活除以 t = TP</text>',
    '      <text x="81" y="144" text-anchor="middle" fill="var(--diag-ink)" font-size="13">省 46.97 GB 峰</text>',

    '      <rect x="166" y="64" width="106" height="74" rx="6" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.5" />',
    '      <text x="219" y="88" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="700">算子 g (AG)</text>',
    '      <text x="219" y="110" text-anchor="middle" fill="var(--diag-ink)" font-size="13">前: AllGather</text>',
    '      <text x="219" y="130" text-anchor="middle" fill="var(--diag-ink)" font-size="13">反: ReduceScat</text>',

    '      <rect x="294" y="48" width="176" height="106" rx="6" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.5" />',
    '      <text x="382" y="76" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="700">TP 区域 (完整 s)</text>',
    '      <text x="382" y="100" text-anchor="middle" fill="var(--diag-ink)" font-size="13">ColumnParallel (QKV/Up)</text>',
    '      <text x="382" y="122" text-anchor="middle" fill="var(--diag-ink)" font-size="13">本地头/门控非线性计算</text>',
    '      <text x="382" y="144" text-anchor="middle" fill="var(--diag-ink)" font-size="13">RowParallel (W_O/Down)</text>',

    '      <rect x="492" y="64" width="106" height="74" rx="6" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.5" />',
    '      <text x="545" y="88" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="700">算子 ḡ (RS)</text>',
    '      <text x="545" y="110" text-anchor="middle" fill="var(--diag-ink)" font-size="13">前: ReduceScat</text>',
    '      <text x="545" y="130" text-anchor="middle" fill="var(--diag-ink)" font-size="13">反: AllGather</text>',

    '      <rect x="620" y="48" width="122" height="106" rx="6" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.6" />',
    '      <text x="681" y="76" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="700">SP 区域 (s/t)</text>',
    '      <text x="681" y="100" text-anchor="middle" fill="var(--diag-ink)" font-size="13">Dropout + 残差加</text>',
    '      <text x="681" y="122" text-anchor="middle" fill="var(--diag-ink)" font-size="13">下层 RMSNorm</text>',
    '      <text x="681" y="144" text-anchor="middle" fill="var(--diag-ink)" font-size="13">全程零冗余序列</text>',

    '      <line x1="144" y1="101" x2="162" y2="101" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#b2-f1-arrow)" />',
    '      <line x1="272" y1="101" x2="290" y2="101" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#b2-f1-arrow)" />',
    '      <line x1="470" y1="101" x2="488" y2="101" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#b2-f1-arrow)" />',
    '      <line x1="598" y1="101" x2="616" y2="101" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#b2-f1-arrow)" />',

    '      <rect x="18" y="182" width="724" height="164" rx="8" fill="var(--diag-slate)" stroke="var(--diag-slate-stroke)" stroke-width="1.4" />',
    '      <text x="380" y="208" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="700">每层通信量严格守恒核算（Attention + MLP 两个 TP 块 · 前向 + 反向）</text>',

    '      <rect x="36" y="224" width="330" height="106" rx="6" fill="var(--diag-coral)" stroke="var(--diag-coral-stroke)" stroke-width="1.4" />',
    '      <text x="201" y="250" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="700">纯 TP (关闭 SP)</text>',
    '      <text x="201" y="274" text-anchor="middle" fill="var(--diag-ink)" font-size="13">通信：4 × AllReduce = 8((t-1)/t)bsh 元素</text>',
    '      <text x="201" y="296" text-anchor="middle" fill="var(--diag-ink)" font-size="13">BF16 字节：16((t-1)/t)bsh = 939.52 MB/层</text>',
    '      <text x="201" y="318" text-anchor="middle" fill="var(--diag-ink)" font-size="13">激活痛点：Norm/Dropout 10 sbh 冗余 69.79 GB</text>',

    '      <rect x="394" y="224" width="330" height="106" rx="6" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.6" />',
    '      <text x="559" y="250" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="700">TP + SP (生产标配)</text>',
    '      <text x="559" y="274" text-anchor="middle" fill="var(--diag-ink)" font-size="13">通信：4×AG + 4×RS = 8((t-1)/t)bsh 元素</text>',
    '      <text x="559" y="296" text-anchor="middle" fill="var(--diag-ink)" font-size="13">BF16 字节：16((t-1)/t)bsh = 939.52 MB/层</text>',
    '      <text x="559" y="318" text-anchor="middle" fill="var(--diag-ink)" font-size="13">激活红利：选择性重算峰值压至 22.82 GB (3.06×)</text>',

    '      <text x="380" y="376" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="13">物理红线：TP+SP 每层 939.52 MB 强同步通信必须锁定机内 NVLink，严禁跨越 InfiniBand 节点边界</text>',
    '    </svg>',
    '  </div>',
    '  <figcaption class="diagram-caption">图 B2-1：TP+SP 通过将 AllReduce 拆解为成对共轭的 AllGather 与 ReduceScatter，在严格零新增字节下将 LayerNorm/Dropout 激活均摊给 t 张卡。</figcaption>',
    '</figure>',

    '<h2 id="dualpipe">三、流水线并行（PP）调度演化与气泡精确公式</h2>',
    '<p>跨出单个 8 卡节点边界后，<strong>流水线并行（Pipeline Parallelism, PP）</strong> 按网络层数将模型纵向切成 <code>PP</code> 个 Stage，相邻 Stage 之间在每步仅需通过点对点（P2P）收发一个隐藏态激活张量（<code>b · s_loc · h · 2 B</code>，且受 SP 切分），通信量远小于 TP，对跨机 InfiniBand 极为友好。然而 PP 面临自己的核心敌人——<strong>流水线启动/排空空转气泡（Pipeline Bubble）</strong>与<strong>Stage 0 峰值激活堆积</strong>。从 2021 年到 2025 年，流水线调度经历了五次革命性跃迁：</p>',

    '<ol class="step-timeline">',
    '  <li class="step-item">',
    '    <div class="step-head"><span class="step-num">01</span><span class="step-title">1F1B（Megatron-LM）与 Interleaved 1F1B（虚拟 Stage 交错）</span><span class="step-badge">17.9% → 5.2% · 4× P2P 税</span></div>',
    '    <div class="step-body">1F1B 用“前向一个、立刻反向一个”的稳态交错将峰值在飞微批从朴素 GPipe 的 <code>M</code> 压到 <code>PP</code>；但气泡时间 <code>(PP-1)(F+B_tot)</code> 在 <code>PP=8, M=32</code> 下仍高达 <strong><code>17.9%</code></strong>。Interleaved 1F1B 给每卡分配 <code>v</code> 个不连续的虚拟层块，把气泡缩小 <code>v</code> 倍（<code>v=4</code> 时降至 <strong><code>5.2%</code></strong>），代价是跨机 P2P 通信激增 <strong><code>v</code> 倍（<code>4×</code>）</strong>且峰值激活微升至 <code>PP + (PP-1)/v</code>。</div>',
    '  </li>',
    '  <li class="step-item">',
    '    <div class="step-head"><span class="step-num">02</span><span class="step-title">Zero-Bubble ZB1P / ZB2P（ICLR 2024，arXiv:2401.10241）</span><span class="step-badge">6.8% → 0.0% · 拆解 B_in / W</span></div>',
    '    <div class="step-body">Penghui Qi 等人发现：线性层反向传播由两个完全独立的矩阵乘构成——<strong>对输入求导 <code>B_in</code>（<code>dX = dY W</code>，阻塞上游 Stage）</strong> 与 <strong>对权重求导 <code>W</code>（<code>dW = Xᵀ dY</code>，毫无上游依赖，可以推迟到任意空闲气泡里填缝！）</strong>。记标准计算时间 <code>F = 1, B_in = 1, W = 1 (B_tot = 2)</code>：<strong>ZB1P</strong> 保持与 1F1B 相同的 <code>1× PP</code> 激活上限，把气泡从 <code>17.9%</code> 猛压至 <strong><code>6.8%</code></strong>；<strong>ZB2P</strong> 允许峰值激活翻倍至 <code>2× PP</code>，塞满全部尾气泡，首次达成理论 <strong><code>0.0%</code> 零气泡</strong>！</div>',
    '  </li>',
    '  <li class="step-item">',
    '    <div class="step-head"><span class="step-num">03</span><span class="step-title">ZBV（V-Shape Zero-Bubble + Optimizer Post-Validation）</span><span class="step-badge">0.0% 气泡 · 1× 激活 · 零全局同步</span></div>',
    '    <div class="step-body">Sea AI Lab 进一步推出 V 形对称折叠调度 <strong>ZBV</strong>：每张卡同时托管正反两半对称层（如 Stage 0 持第 1 层与最后 1 层），既实现 <strong><code>0.0%</code> 零气泡</strong>，又把峰值在飞激活从 ZB2P 的 <code>2× PP</code> 压回 <strong><code>1× PP</code></strong>（代价是 P2P 通信 <code>2×</code>）；更关键的是引入 <strong>Optimizer Post-Validation</strong> 乐观提交机制，彻底消除每步末尾阻断零气泡的全局 <code>grad_norm</code> 同步栅栏！</div>',
    '  </li>',
    '  <li class="step-item">',
    '    <div class="step-head"><span class="step-num">04</span><span class="step-title">DeepSeek-V3 DualPipe 与开源 DualPipeV（双向重叠掩盖 EP）</span><span class="step-badge">5.9% (2× 权) → 6.8% (1× 权)</span></div>',
    '    <div class="step-body">纯零气泡在稠密模型上很完美，但在 64 路跨机 EP MoE 上，单步 EP All-to-All 通信极难被单个前向或反向掩盖。<strong>DualPipe</strong> 从流水线两端同时灌入两股反向微批流，在稳态区将前向块与反向块拼成对称 <strong><code>F&amp;B</code> 重叠核</strong>（让前向的 EP All-to-All 与反向的计算互相遮蔽），在 <code>PP=8, M=32</code> 下实现 <strong><code>5.9%</code></strong> 气泡，唯独需要在每张卡存放 <strong><code>2×</code> 权重</strong>；随后开源的 <strong>DualPipeV</strong> 吸收 V 形折叠思路，以 <code>2× P2P</code> 换回 <strong><code>1×</code> 权重</strong>（气泡 <strong><code>6.8%</code></strong>，峰值激活 <code>PP+0.5 = 8.5</code>，且支持奇数 <code>PP</code>）。</div>',
    '  </li>',
    '  <li class="step-item">',
    '    <div class="step-head"><span class="step-num">05</span><span class="step-title">Loop-PP（深度循环 / Looped Transformer 有环流水线，<code>arXiv:2611.30581</code>）</span><span class="step-badge">-32.8% 峰存 · +12.7% 吞吐 · 零位差</span></div>',
    '    <div class="step-body">2026 年底随着 <strong>GLM-5.4</strong>（78 存储层 → 106 执行层）等深度循环模型进入生产，传统基于<strong>无环 Stage 图</strong>的 Interleaved 1F1B 彻底失灵：同一微批必须多次重访同一 Stage 且末端 Stage 存在回边指向首端，邻接 P2P 会直接死锁或乱序。<strong>Loop-PP</strong> 按迭代轮次显式拆分重访时间表，将 1F1B 骨架特化为全局一致的有环执行序，并为每张卡发射“通信投递（Post）与等待（Wait）分离”的静态指令流以掩盖回边通信；与单阶段参考实现严格逐位等价，在 8B–60B MoE 循环模型上将峰值显存压降 <strong><code>32.8%</code></strong>、等算力吞吐提升 <strong><code>12.7%</code></strong>。</div>',
    '  </li>',
    '</ol>',

    '<div class="formula-card">',
    '  <div class="formula-header">',
    '    <span>统一口径流水线气泡闭式方程（固定标尺：PP = 8, M = 32, F = 1, B_in = 1, W = 1, Useful = 96.0）</span>',
    '    <span class="formula-tag">PIPELINE SCHEDULING · B2</span>',
    '  </div>',
    '  <div class="formula-expr">' +
    '① 1F1B：           T_bub = (PP - 1) · (F + B_tot)                  = 7 × 3 = 21.00  →  17.95% (17.9%)\n' +
    '② Interleaved(v)： T_bub = ((PP - 1) / v) · (F + B_tot)            = 5.25 (@v=4)    →   5.19%  (5.2%)\n' +
    '③ ZB1P：           T_bub = (PP - 1) · max(0, F + B_tot - 2W)       = 7 × 1 =  7.00  →   6.80%  (6.8%)\n' +
    '④ ZB2P / ZBV：     T_bub = (PP - 1) · max(0, F + B_tot - 3W)       = 7 × 0 =  0.00  →   0.00%  (0.0%)\n' +
    '⑤ DualPipe：       T_bub = (PP/2 - 1) · (T_{F&amp;B} + B_tot - 3W)     = 3 × 2 =  6.00  →   5.88%  (5.9%)\n' +
    '⑥ DualPipeV：      T_bub = ((PP - 1) / 2) · (T_{F&amp;B} + B_tot - 3W) = 3.5×2 =  7.00  →   6.80%  (6.8%)' +
    '</div>',
    '  <dl class="formula-legend">',
    '    <div><dt>气泡率定义</dt><dd><code>Bubble % = T_bub / (M · (F + B_tot) + T_bub)</code>；在 <code>M = 32, F+B_tot = 3</code> 时有效计算总量为 <code>96.0</code></dd></div>',
    '    <div><dt>T_{F&amp;B}</dt><dd>DualPipe 双向融合重叠块耗时，取 <code>F + B_tot = 3.0</code>（当 EP 通信被完美遮蔽于计算之内）</dd></div>',
    '    <div><dt>权重 vs 激活</dt><dd>DualPipe 付出 <code>2×</code> 权重换双向零阻 EP 重叠；DualPipeV 与 ZBV 用 V 形折叠守住 <code>1×</code> 权重与 <code>1×</code> 级激活，仅多 <code>2×</code> P2P</dd></div>',
    '    <div><dt>与 Calc 2 一致</dt><dd>以上全部闭式数值与下方 Lab 2（<code>calc-engine.js</code>）实算结果精确吻合至小数点后两位</dd></div>',
    '  </dl>',
    '  <p class="formula-intuition"><strong>调度选型铁律：</strong>稠密模型（无 EP All-to-All 通信掩盖刚需）首选 <strong>ZBV / ZB1P</strong>——绝不要给稠密模型硬套 DualPipe 白白让权重显存翻倍；大规模细粒度 MoE（高 EP 度跨机通信受限）优先选用 <strong>DualPipeV / DualPipe</strong>；深度循环 Looped 模型则需切换至支持有环回边的 <strong>Loop-PP</strong>。</p>',
    '</div>',

    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr>',
    '        <th scope="col">PP 调度策略（PP=8, M=32）</th>',
    '        <th scope="col" class="num">气泡时间<br>T_bub</th>',
    '        <th scope="col" class="num">气泡率</th>',
    '        <th scope="col" class="num">权重倍率</th>',
    '        <th scope="col" class="num">峰值在飞<br>微批</th>',
    '        <th scope="col" class="num">P2P 通信</th>',
    '        <th scope="col">核心工程取舍</th>',
    '      </tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>1F1B (基线)</strong></td><td class="num">21.00</td><td class="num">17.9%</td><td class="num">1×</td><td class="num">8 (<code>PP</code>)</td><td class="num">1×</td><td>实现简单，小 <code>M/PP</code> 下空转高</td></tr>',
    '      <tr><td>Interleaved (<code>v = 2</code>)</td><td class="num">10.50</td><td class="num">9.9%</td><td class="num">1×</td><td class="num">11.5</td><td class="num">2×</td><td>气泡减半，激活增 44% 且 P2P 翻倍</td></tr>',
    '      <tr><td>Interleaved (<code>v = 4</code>)</td><td class="num">5.25</td><td class="num">5.2%</td><td class="num">1×</td><td class="num">9.75</td><td class="num">4×</td><td>跨机小包 P2P 延迟税重</td></tr>',
    '      <tr><td><strong>Zero-Bubble ZB1P</strong></td><td class="num">7.00</td><td class="num">6.8%</td><td class="num">1×</td><td class="num">8 (<code>1×PP</code>)</td><td class="num">1×</td><td>拆 <code>B_in/W</code>，零额外显存压缩气泡 2.6×</td></tr>',
    '      <tr><td>Zero-Bubble ZB2P</td><td class="num">0.00</td><td class="num"><strong>0.0%</strong></td><td class="num">1×</td><td class="num"><strong>16</strong> (<code>2×PP</code>)</td><td class="num">1×</td><td>彻底零气泡，但峰值激活翻倍易 OOM</td></tr>',
    '      <tr><td><strong>Zero-Bubble ZBV</strong></td><td class="num">0.00</td><td class="num"><strong>0.0%</strong></td><td class="num">1×</td><td class="num"><strong>8</strong> (<code>1×PP</code>)</td><td class="num">2×</td><td>V 形折叠 + 乐观验证，稠密模型终极解</td></tr>',
    '      <tr><td><strong>DualPipe (DS-V3)</strong></td><td class="num">6.00</td><td class="num">5.9%</td><td class="num"><strong>2×</strong></td><td class="num">9 (<code>PP+1</code>)</td><td class="num">1×</td><td>双向 <code>F&amp;B</code> 掩盖 MoE EP；代价 2× 权重</td></tr>',
    '      <tr><td><strong>DualPipeV</strong></td><td class="num">7.00</td><td class="num">6.8%</td><td class="num"><strong>1×</strong></td><td class="num">8.5 (<code>PP+0.5</code>)</td><td class="num">2×</td><td>V 形消去 2× 权重税，支持奇数 PP</td></tr>',
    '      <tr><td><strong>Loop-PP (<code>2611.30581</code>)</strong></td><td class="num">有环特化</td><td class="num"><strong>+12.7% 吞吐</strong></td><td class="num"><strong>1×</strong></td><td class="num"><strong>-32.8% 峰存</strong></td><td class="num">回边重叠</td><td>面向 Looped Transformer 有环 Stage 图，与单机逐位等价</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',

    '<figure class="diagram-figure">',
    '  <div class="diagram-scroll">',
    '    <svg class="tech-diagram" viewBox="0 0 760 416" role="img" aria-label="图 B2-2：1F1B、ZB1P、ZB2P、ZBV 与 DualPipe 五轨流水线调度甘特演化对比图">',
    '      <defs>',
    '        <marker id="b2-f2-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-ink)" />',
    '        </marker>',
    '        <marker id="b2-f2-dash" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-line)" />',
    '        </marker>',
    '      </defs>',
    '      <rect x="0" y="0" width="760" height="416" rx="6" fill="var(--diag-bg)" />',
    '      <text x="380" y="28" text-anchor="middle" fill="var(--diag-ink)" font-size="15" font-weight="700">流水线调度五代演进：拆分 B_in / W 与 V 形双向重叠压缩气泡</text>',

    '      <text x="20" y="76" fill="var(--diag-ink)" font-size="13" font-weight="700">1F1B (17.9%)</text>',
    '      <rect x="148" y="54" width="68" height="34" rx="4" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.3" />',
    '      <text x="182" y="76" text-anchor="middle" fill="var(--diag-ink)" font-size="13">F1..F4</text>',
    '      <rect x="220" y="54" width="78" height="34" rx="4" fill="var(--diag-coral)" stroke="var(--diag-coral-stroke)" stroke-width="1.3" stroke-dasharray="4,3" />',
    '      <text x="259" y="76" text-anchor="middle" fill="var(--diag-ink)" font-size="13">启动气泡</text>',
    '      <rect x="302" y="54" width="236" height="34" rx="4" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.3" />',
    '      <text x="420" y="76" text-anchor="middle" fill="var(--diag-ink)" font-size="13">稳态交错 F / B_tot(不可拆)</text>',
    '      <rect x="542" y="54" width="112" height="34" rx="4" fill="var(--diag-coral)" stroke="var(--diag-coral-stroke)" stroke-width="1.3" stroke-dasharray="4,3" />',
    '      <text x="598" y="76" text-anchor="middle" fill="var(--diag-ink)" font-size="13">尾排空气泡</text>',
    '      <text x="702" y="76" text-anchor="middle" fill="var(--diag-ink)" font-size="13">1×权 · 1×活</text>',

    '      <text x="20" y="136" fill="var(--diag-ink)" font-size="13" font-weight="700">ZB1P (6.8%)</text>',
    '      <rect x="148" y="114" width="68" height="34" rx="4" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.3" />',
    '      <text x="182" y="136" text-anchor="middle" fill="var(--diag-ink)" font-size="13">F 预热</text>',
    '      <rect x="220" y="114" width="38" height="34" rx="4" fill="var(--diag-coral)" stroke="var(--diag-coral-stroke)" stroke-width="1.3" stroke-dasharray="4,3" />',
    '      <text x="239" y="136" text-anchor="middle" fill="var(--diag-ink)" font-size="13">小</text>',
    '      <rect x="262" y="114" width="240" height="34" rx="4" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.3" />',
    '      <text x="382" y="136" text-anchor="middle" fill="var(--diag-ink)" font-size="13">稳态 F + B_in + 延迟 W</text>',
    '      <rect x="506" y="114" width="148" height="34" rx="4" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.4" />',
    '      <text x="580" y="136" text-anchor="middle" fill="var(--diag-ink)" font-size="13">延迟 W 填补尾气泡</text>',
    '      <text x="702" y="136" text-anchor="middle" fill="var(--diag-ink)" font-size="13">1×权 · 1×活</text>',

    '      <text x="20" y="196" fill="var(--diag-ink)" font-size="13" font-weight="700">ZB2P (0.0%)</text>',
    '      <rect x="148" y="174" width="120" height="34" rx="4" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.3" />',
    '      <text x="208" y="196" text-anchor="middle" fill="var(--diag-ink)" font-size="13">2×PP 深度预热 F</text>',
    '      <rect x="272" y="174" width="214" height="34" rx="4" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.3" />',
    '      <text x="379" y="196" text-anchor="middle" fill="var(--diag-ink)" font-size="13">无间断 F / B_in / W</text>',
    '      <rect x="490" y="174" width="164" height="34" rx="4" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.5" />',
    '      <text x="572" y="196" text-anchor="middle" fill="var(--diag-ink)" font-size="13">W 队列 100% 填平尾部</text>',
    '      <text x="702" y="196" text-anchor="middle" fill="var(--diag-ink)" font-size="13">1×权 · 2×活</text>',

    '      <text x="20" y="256" fill="var(--diag-ink)" font-size="13" font-weight="700">ZBV (0.0%)</text>',
    '      <rect x="148" y="234" width="506" height="34" rx="4" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.6" />',
    '      <text x="401" y="256" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="600">V 形对称层折叠（前/后半对称）+ W 填缝 + 乐观提交去全局 grad_norm 栅栏</text>',
    '      <text x="702" y="256" text-anchor="middle" fill="var(--diag-ink)" font-size="13">1×权 · 1×活</text>',

    '      <text x="20" y="316" fill="var(--diag-ink)" font-size="13" font-weight="700">DualPipe(V)</text>',
    '      <rect x="148" y="294" width="90" height="34" rx="4" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.3" />',
    '      <text x="193" y="316" text-anchor="middle" fill="var(--diag-ink)" font-size="13">双端启动</text>',
    '      <rect x="242" y="294" width="322" height="34" rx="4" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.6" />',
    '      <text x="403" y="316" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="600">双向 F&amp;B 融合重叠：EP All-to-All 零暴露</text>',
    '      <rect x="568" y="294" width="86" height="34" rx="4" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.3" />',
    '      <text x="611" y="316" text-anchor="middle" fill="var(--diag-ink)" font-size="13">W 收尾 5.9%</text>',
    '      <text x="702" y="316" text-anchor="middle" fill="var(--diag-ink)" font-size="13">2×→1×权(V)</text>',

    '      <rect x="24" y="352" width="16" height="14" rx="2" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" />',
    '      <text x="48" y="364" fill="var(--diag-ink)" font-size="13">前向 F</text>',
    '      <rect x="122" y="352" width="16" height="14" rx="2" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" />',
    '      <text x="146" y="364" fill="var(--diag-ink)" font-size="13">反向 B_in / 稳态</text>',
    '      <rect x="288" y="352" width="16" height="14" rx="2" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" />',
    '      <text x="312" y="364" fill="var(--diag-ink)" font-size="13">延迟 W 填缝 / F&amp;B 重叠</text>',
    '      <rect x="498" y="352" width="16" height="14" rx="2" fill="var(--diag-coral)" stroke="var(--diag-coral-stroke)" stroke-dasharray="3,2" />',
    '      <text x="522" y="364" fill="var(--diag-ink)" font-size="13">空转流水气泡</text>',
    '      <text x="380" y="396" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="13">固定标尺 PP=8, M=32, F=1, B_in=1, W=1：拆出无上游依赖的 dW (W) 才是零气泡与双端重叠的数学钥匙</text>',
    '    </svg>',
    '  </div>',
    '  <figcaption class="diagram-caption">图 B2-2：五代流水线并行调度时间轴对比——通过拆分权重梯度 W 填平尾气泡、V 形折叠压缩激活、双向 F&amp;B 遮蔽 MoE 跨机通信。</figcaption>',
    '</figure>',

    '<details class="optional-deep deep-derivation">',
    '  <summary>ZBV 的 Optimizer Post-Validation 如何消除阻断零气泡的全局 grad_norm 同步栅栏？</summary>',
    '  <div class="optional-deep-body">',
    '    <p>即便在单个迭代步内部把所有前向和反向气泡填到了 <code>0.0%</code>，传统分布式训练在步末仍藏着一根隐形减速带：为了计算跨全部 PP Stage 的全局梯度 L2 范数（用于梯度裁剪 <code>clip_grad_norm_</code>）并检查是否存在 <code>NaN/Inf</code>，所有 Stage 必须停下来做一次全局 <code>AllReduce</code>，等到最晚结束的 Stage 算完最后一笔 <code>W</code> 才能同步执行 <code>optimizer.step()</code>——这一步同步栅栏立刻在相邻迭代步之间重新撕开一道与 <code>PP-1</code> 成正比的硬气泡！</p>',
    '    <p><strong>Optimizer Post-Validation（后验校验，<code>arXiv:2401.10241</code>）</strong> 用“先乐观提交、再事后纠偏”彻底拆除这根栅栏：每个 Stage 只要算完本卡最后一个微批的 <code>W</code>，立即基于本地历史步滑动估计或无阻更新，不等最慢 Stage 就提前推进参数，直接无缝进入下一个迭代步的 <code>F</code> 流水线；与此同时，全局 <code>NaN/Inf</code> 标志与精确全局梯度范数在后台异步归约，待校验完成时：</p>',
    '    <ul>',
    '      <li><strong>99.9%+ 正常步</strong>：无需裁剪且无 <code>NaN</code>，后台校验直接通过，真正实现跨迭代步连续 <code>0.0%</code> 零气泡！</li>',
    '      <li><strong>偶发异常步（检出 <code>NaN/Inf</code> 或需强裁剪）</strong>：利用轻量级可逆更新或提前保留的单步权重快照迅速回滚并按正确缩放系数重算一步，把极小概率事件的代价摊薄至可忽略不计。</li>',
    '    </ul>',
    '  </div>',
    '</details>',

    '<p>要真正落地 <strong>DualPipe / DualPipeV</strong>，单有宏观调度图还远远不够，必须深入单个 <strong><code>F&amp;B</code> 双向重叠块</strong> 的微秒级算子排程：DeepSeek-V3 将每个 Transformer 层精细拆解为 4 个原子子阶段——<code>Attention</code>、<code>Dispatch (EP All-to-All)</code>、<code>MoE MLP</code> 与 <code>Combine (EP All-to-All)</code>。当正向流微批 <code>i</code> 执行跨机 <code>Dispatch</code> 通信时，GPU 立即在同一时刻调度反向流微批 <code>j</code> 的重型 <code>Attention / MLP</code> 矩阵乘填满全部计算单元；反之，当反向流执行跨机 <code>Combine</code> 时，由正向流的计算核心接管 Tensor Core！为了防止 NCCL/DeepEP 通信核与 CUTLASS/DeepGEMM 矩阵乘核在流多处理器（SM）和寄存器文件上互相挤占导致双方同时掉速，DeepSeek 团队甚至在 H800 全部 <code>132</code> 个 SM 中显式划出 <strong><code>20</code> 个专用通信 SM</strong> 跑 PTX 定制 Warp 级 RDMA 搬运，将剩余 <code>112</code> 个 SM 留给纯 GEMM 算力——这种硬件感知的静态 SM 分区彻底消除了计算—通信争抢毛刺。</p>',

    '<p>把三套经过千卡至万卡工业实证的旗舰 5D 并行配置放在同一张全景对照表里，可以一眼看穿稠密巨兽与细粒度 MoE 架构在并行策略上的深刻分流：</p>',
    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr>',
    '        <th scope="col">标杆训练案例</th>',
    '        <th scope="col">集群规模与硬件</th>',
    '        <th scope="col">核心并行拓扑</th>',
    '        <th scope="col">PP 调度与显存控制</th>',
    '        <th scope="col">核心系统设计亮点</th>',
    '      </tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>Meta Llama-3 405B</strong><br>(<code>arXiv:2407.21783</code>)</td><td>16,384×H100 80GB<br>(400G RoCE/IB)</td><td><code>TP=8, CP=1/16, PP=16, FSDP=128</code></td><td>深度交错 1F1B + 选择性重算</td><td>4D 并行标杆；<code>TP=8</code> 严锁单机 NVLink，128K 阶段在线切出 <code>CP=16</code>，无 EP 需求</td></tr>',
    '      <tr><td><strong>Llama-3 70B 标尺</strong><br>(本章 <code>Calc 2</code> 黄金案例)</td><td>1,024×H100 80GB<br>(800G/400G IB)</td><td><code>TP=8, PP=8, DP=16 (ZeRO-1), CP=1</code></td><td>1F1B / ZBV + <code>SP</code> + <code>selective_attn</code></td><td>单卡静态 <code>5.24 GB</code> + 激活 <code>22.82 GB</code>；切 ZBV 把气泡从 <code>17.9%</code> 归零至 <code>0.0%</code></td></tr>',
    '      <tr><td><strong>DeepSeek-V3 671B MoE</strong><br>(<code>arXiv:2412.19437</code>)</td><td>2,048×H800 80GB<br>(缩水版 400G NVL)</td><td><code>TP=1, PP=16, EP=64, DP=128</code></td><td><strong>DualPipe</strong> + FP8 Dispatch + <code>20</code> 通信 SM</td><td>果断砍掉 TP 省去同步税；<code>expertDp=2</code>，节点限路由 <code>M=4</code>，静态 <code>21.25 GB/GPU</code></td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',

    '<h2 id="b2-cp-ep">四、上下文并行（CP）、专家并行（EP）与 B5 缩放数据边界</h2>',
    '<p>当训练序列拉长到 <code>128K–1M</code> 或模型结构转向 256–384 专家的细粒度 MoE 时，传统 3D 并行（DP + TP + PP）已力不从心，必须再引入第四维 <strong>Context Parallelism（CP）</strong> 与第五维 <strong>Expert Parallelism（EP）</strong>，构成完整的 <strong>5D 分布式并行矩阵</strong>。</p>',

    '<h3 id="context-parallel">1. 上下文并行（CP）：Ring Attention（Zigzag）、DeepSpeed-Ulysses 与 Hybrid USP</h3>',
    '<p>在 <code>s = 128K</code> 训练中，哪怕 <code>b = 1</code>，单条序列经 TP=8 切分后的激活依然惊人，必须把序列本身切成 <code>CP</code> 段分摊到不同 GPU 上。两大基础流派在通信拓扑、带宽敏感度与头数上限上形成鲜明互补：</p>',
    '<ul>',
    '  <li><strong>Ring Attention（<code>arXiv:2310.01889</code>）与 Zigzag 因果均衡</strong>：每张 CP 卡常驻自己那段 <code>s/CP</code> 的 Query，而把本地紧凑的 KV 块沿着逻辑环（Ring）逐跳异步 P2P 传给下一张卡，同时用 FlashAttention 计算当前到达的 KV 块（通信与注意力计算完美流水线重叠！）。每层单卡通信量仅取决于 <strong>KV 头维度</strong>：<code>2((CP-1)/CP) · b · s_loc · (n_kv · d_h) · 2 B</code>。在 <strong>Llama-3 70B（<code>s = 128K, b = 1, CP = 16, n_kv = 8</code>）</strong> 下，每层仅传 <strong><code>31.46 MB</code></strong>！<br><strong>关键工程细节（Zigzag 切分）</strong>：千万不能把序列按连续区间 <code>[0..S/CP), [S/CP..2S/CP)...</code> 切给各卡！在因果下三角掩码下，第 0 张卡只算极小三角、而最后一张卡要算满整个历史前缀，负载相差高达 <strong><code>(2·CP - 1)</code> 倍</strong>（<code>CP = 4</code> 时即差 <strong><code>7×</code></strong>！）。生产必开 <strong>Zigzag / Striped 均衡切分</strong>：将序列切成 <code>2 · CP</code> 段，第 <code>r</code> 张卡首尾配对持有第 <code>r</code> 段与第 <code>2·CP - 1 - r</code> 段，令每张卡的因果有效三角形面积严格 <code>100%</code> 相等！</li>',
    '  <li><strong>DeepSpeed-Ulysses（<code>arXiv:2309.14509</code>）与 <code>CP &le; n_kv</code> 硬红线</strong>：通过一次 <code>All-to-All</code> 把张量从“按序列切分、持完整多头”瞬间转置为“持完整序列、按注意力头切分”，各卡独立调用标准 FlashAttention 算完后再一次 <code>All-to-All</code> 转置回来。其单层通信量按完整隐藏维计算：<code>4((CP-1)/CP) · b · s_loc · h · 2 B</code>——同样在 Llama-3 70B（<code>s = 128K, CP = 16</code>）下高达 <strong><code>503.32 MB/层</code></strong>（是 Ring 的 <strong><code>16×</code></strong>），且撞上致命硬上限：<strong><code>CP</code> 绝对不能超过 <code>n_kv</code>（Llama-3 70B 仅 <code>n_kv = 8</code>）</strong>！若强行在 <code>n_kv = 8</code> 上跑 <code>Ulysses CP = 16</code>，必须把同一份 KV 头复制发给多张卡，通信带宽瞬间恶化。</li>',
    '  <li><strong>Hybrid USP（Unified Sequence Parallelism，<code>arXiv:2405.07719</code>）</strong>：把 <code>CP = N_u × N_r</code> 拆成两层正交维度——<strong>机内 NVLink 域跑低延迟 Ulysses（<code>N_u &le; min(NVL/TP, n_kv)</code>）</strong>，<strong>跨机 InfiniBand 域跑紧凑 KV 传输的 Ring Attention（<code>N_r</code>）</strong>！在 Llama-3 70B（<code>s = 128K, CP = 16, NVL = 8</code>）下：若 <code>TP = 4</code>，则机内自动划出 <code>N_u = 2</code> 路 Ulysses + 跨机 <code>N_r = 8</code> 路 Ring，单层混合通信为 <strong><code>297.80 MB</code></strong>；若 <code>TP = 8</code> 占满整机 NVLink，则 <code>N_u = 1, N_r = 16</code> 自动退化为纯 Ring <strong><code>31.46 MB/层</code></strong>。</li>',
    '  <li><strong>组合精确上下文并行（Composable &amp; Exact CP，Huawei，<code>arXiv:2612.28227</code>，2026 年 12 月）</strong>：2026 年百万上下文旗舰（DeepSeek-V4.1-Flash、Qwen4、Kimi K3.1）在单步前反向内同时交错 <strong>Softmax 注意力、索引器块稀疏注意、分块 Delta 线性注意（GDN/KDA）、ViT 视觉塔与 20B+ 参数 N-gram 查表</strong>，传统单一 CP 方案会同时触发显存暴涨与边界数值失真。该框架为 <strong>6 类异构模块</strong>形式化精确序列依赖契约并映射到 <strong>5 种 CP 方案</strong>（含 7 条组合正确性条件）：① 视觉塔按图像切分；② 20B+ N-gram 查表按行切分并在分片边界交换邻域 Token 保证 N-gram 窗口与整序列完全等价；③ 稀疏注意力用局部化索引将通信量绑定到<strong>选中 Token 数</strong>而非总序列长度 <code>S</code>。在 7 款模型上实测将 <strong><code>512K–1M</code></strong> 训练压进 <strong><code>30–60 GB/卡</code></strong>，同等序列长度下显存与步时较单一 CP 方案双双腰斩！</li>',
    '</ul>',

    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr>',
    '        <th scope="col">CP 并行方案<br>（Llama-3 70B 128K / 2026 1M）</th>',
    '        <th scope="col">通信原语与理论单层字节</th>',
    '        <th scope="col" class="num">实算通信 /<br>显存收益</th>',
    '        <th scope="col">头数 / 模块约束</th>',
    '        <th scope="col">负载均衡与物理域归属</th>',
    '      </tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>Ring Attention (Zigzag)</strong></td><td>环形异步 P2P 传 KV：<code>4((CP-1)/CP) b s_loc n_kv d_h</code></td><td class="num"><strong>31.46 MB/层</strong></td><td>无上限（任意 <code>CP</code>）</td><td>必开 Zigzag 消去 <code>2·CP-1</code> 因果倾斜；极适跨机 IB</td></tr>',
    '      <tr><td><strong>DeepSpeed-Ulysses</strong></td><td>头/序转置 All-to-All：<code>8((CP-1)/CP) b s_loc h</code></td><td class="num">503.32 MB (<code>16×</code>)</td><td><strong><code>CP ≤ n_kv</code> (70B 限 8!)</strong></td><td>天然因果均衡；高带宽仅适合机内 NVLink，<code>CP=16</code> 违规</td></tr>',
    '      <tr><td><strong>Hybrid USP (TP=4, N_u=2, N_r=8)</strong></td><td>机内 Ulysses + 跨机 Ring 混合</td><td class="num"><strong>297.80 MB/层</strong></td><td><code>N_u ≤ min(NVL/TP, n_kv)</code></td><td>同时榨干机内 NVLink 与跨机 IB；<code>TP=8</code> 时自动退化为纯 Ring</td></tr>',
    '      <tr><td><strong>组合精确 CP (<code>2612.28227</code>)</strong></td><td>6 类异构模块 × 5 种 CP 契约 + 局部化稀疏索引</td><td class="num"><strong>512K–1M 仅 30–60 GB/卡</strong></td><td>覆盖稀疏 / GDN / ViT / N-gram</td><td>显存与步时较单一 CP 双腰斩；2026 混合多模态 1M 训练标配</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',

    '<h3 id="expert-parallel">2. 专家并行（EP）、节点限制路由与 DeepSeek-V3 TP = 1 范式</h3>',
    '<p>面对 DeepSeek-V3（<code>256</code> 路由专家）与 Kimi K2（<code>384</code> 路由专家），<strong>专家并行（Expert Parallelism, EP）</strong> 把不同专家的 FFN 权重分散到 <code>EP</code> 张卡上，前向与反向各执行两次 <code>All-to-All</code>（Dispatch 派发 Token → 本地 Grouped GEMM → Combine 聚合返回）。EP 必须严格满足<strong>设备维度守恒定理</strong>：由于 MoE 层通常不做 TP 或与 DP 共享数据并行池，专家数据并行度严格等于 <strong><code>expertDp = (DP × TP) / EP</code></strong>（必须整除！）。</p>',
    '<p>为什么 <strong>DeepSeek-V3</strong> 在 <code>W = 2,048</code> 张 H800 上果断放弃 <code>TP = 8</code>，转而采用 <strong><code>TP = 1, PP = 16, EP = 64, DP = 128</code>（满足 <code>expertDp = (128 × 1) / 64 = 2</code>）+ DualPipe（<code>M = 64, s = 4,096</code>）</strong>？核验实算账本立见分晓（与下方 Lab 2 <code>calc-engine.js</code> 精确对齐）：① 671B 总参经 <code>PP = 16, EP = 64</code> 切分后，即便在 DualPipe <code>2×</code> 权重约束下，单卡静态显存仍仅为健康的 <strong><code>21.25 GB/GPU</code></strong>，DP 跨机通信 <code>10.77 GB/step</code>，DualPipe 气泡低至 <strong><code>6.80%</code></strong>；② 砍掉 <code>TP = 8</code> 彻底免去了每层 <code>4×AG + 4×RS</code> 的强同步通信税；③ 为了防止 <code>EP = 64</code> 跨 8 个节点把 IB 网卡打爆，DeepSeek-V3 实施<strong>节点限制路由（Node-Limited Routing，<code>M = 4</code>）</strong>——每个 Token 最多发往 <code>4</code> 个目标节点，先把 Token 经 IB 发到目标节点一次，再在节点内通过 NVLink（带宽比 IB 高 <code>~3.2×</code>）广播到多个专家，配合 <strong>FP8 Dispatch（单层 <code>462.42 MB</code>）</strong>与 <strong>DeepEP / UCCL-EP</strong> 专用内核，在 DualPipe 双向 <code>F&amp;B</code> 掩盖下实现了几乎零通信暴露！</p>',

    '<details class="optional-deep deep-spec">',
    '  <summary>节点限制路由 M=4 带宽守恒推导与 DeepEP IBGDA / UCCL-EP 底层传输机制</summary>',
    '  <div class="optional-deep-body">',
    '    <p>在 <code>EP = 64</code>（横跨 <code>8</code> 台 8 卡 H800 节点）、每 Token 激活 <code>Top-8</code> 专家的场景下，如果不限制目标节点数，最坏情况下单个 Token 的 8 个目标专家会随机散落在全部 <code>8</code> 台不同机器上，迫使本地 IB 网卡对外发出 <code>8</code> 份完整隐藏态副本！而一旦在路由打分阶段把每个 Token 最多允许跨越的节点上限锁死在 <strong><code>M = 4</code></strong>（先选 Top-4 节点，再在这 4 个节点托管的专家里挑 Top-8）：</p>',
    '    <ul>',
    '      <li><strong>跨机 IB 带宽瞬间减半</strong>：单个 Token 经 IB 发往外节点的份数严格 <code>≤ 4</code> 份（即便这 4 个节点内有 2–3 个本地专家都需要该 Token，IB 网络层也只跨机发送 <code>1</code> 份，落地后由接收节点内部通过高速 NVLink 免费扇出转发！）。在 H800 单卡 NVLink 单向带宽约 <code>160–200 GB/s</code>、单卡 IB 带宽约 <code>50 GB/s</code>（比值 <code>~3.2×–4×</code>）的物理比例下，<code>M = 4</code> 恰好让跨机 IB 传输与机内 NVLink 转发同时踩在满载平衡点上！</li>',
    '      <li><strong>DeepEP（NVSHMEM / IBGDA）vs UCCL-EP（无锁 GPU→CPU FIFO + 256-QP）</strong>：传统 NCCL All-to-All 依赖 CPU 代理线程下发 RDMA 队列请求且常占用数十个 GPU SM；<strong>DeepEP</strong>（开源于 <code>github.com/deepseek-ai/DeepEP</code>）区分训练/Prefill 高吞吐（Normal）与 Decode 极低延迟（Low-Latency）两种模式，在支持 Mellanox/NVIDIA InfiniBand GPUDirect Async（IBGDA）的集群上让 GPU Warp 线程直接写网卡门铃寄存器，绕过 CPU 抖动；而在缺乏 IBGDA 支持的异构云网卡或 RoCEv2 环境下，UC Berkeley 的 <strong>UCCL-EP</strong>（<code>arXiv:2504.17307</code>）通过无锁 GPU→CPU FIFO 队列与 256 路并行 RDMA Queue Pairs（<code>libibverbs</code>），在不绑定专有 NIC 固件的前提下复现了逼近 DeepEP 的跨机 All-to-All 吞吐（网络层深入对比见 <a class="cross-link" href="#a5">↗ A5 集合通信与集群网络</a>）。</li>',
    '    </ul>',
    '  </div>',
    '</details>',

    '<h3 id="data-pipeline">3. 与预训练缩放定律及数据管线的系统边界（B2 → B5 衔接）</h3>',
    '<div class="callout callout-info">',
    '  <p class="callout-title">跨章系统边界 · 数据管线如何反塑 5D 并行拓扑配置</p>',
    '  <p>5D 并行并不是孤立调出来的，它的三个关键超参完全由上游预训练缩放定律与数据管线（完整深度剖析见 <a class="cross-link" href="#b5">↗ B5 预训练缩放定律与数据工程</a>）直接决定：</p>',
    '  <ul>',
    '    <li><strong>全局批大小（<code>GBS = DP × b × M × s</code>）约束 <code>PP</code> 气泡下限</strong>：为保证优化器信噪比（Critical Batch Size）不被过大的批大小稀释，前期 <code>4K</code> 阶段通常将 <code>GBS</code> 锁在 <code>4M–16M tokens</code>。一旦 <code>DP</code> 很大，留给单路流水线的微批数 <code>M</code> 就被迫压低，此时必须从 <code>1F1B</code> 切换至 <code>ZB1P / ZBV / DualPipe</code> 才能保住 MFU。</li>',
    '    <li><strong>WSD 分阶段扩窗（<code>4K → 32K → 128K</code>）驱动运行期 5D 拓扑切换</strong>：前期 <code>4K</code> 阶段关闭 CP（<code>CP = 1</code>）吃满高 <code>DP</code> 吞吐；进入退火与长文扩窗阶段（叠加 <a class="cross-link" href="#b1/rope-yarn">↗ B1 ABF + YaRN</a> 与 <code>cu_seqlens</code> 文档打包）时，则需借助无并行态耦合的 <strong>ByteCheckpoint / PyTorch DCP</strong> 在线重分片，动态拉起 <code>CP = 8/16</code>（Ring/USP）与 <code>selective_attn</code> 重算，且遵循 MoE 算力口径 <code>C ≈ 6 · N_active · D</code>（Chinchilla，<code>arXiv:2203.15556</code>）核算整段训练预算。</li>',
    '    <li><strong>Batch Size 爬坡与动态微批对齐</strong>：现代预训练在最初数百亿 Token 常使用较小 <code>GBS</code>（如 <code>4M</code>）加速早期特征收敛，中后期再平滑爬坡至 <code>16M–60M</code> tokens 以抬升流水线微批数 <code>M</code>、压榨气泡并提高 <code>DP</code> 通信隐藏率——这要求分布式框架在保持逻辑样本顺序与随机种子完全确定性的前提下，支持不停机无缝调整梯度累积步数 <code>M</code>。</li>',
    '  </ul>',
    '</div>',

    '<figure class="diagram-figure">',
    '  <div class="diagram-scroll">',
    '    <svg class="tech-diagram" viewBox="0 0 760 416" role="img" aria-label="图 B2-3：5D 并行 DeviceMesh 物理映射（机内 NVLink vs 跨机 IB）与 Korthikanti 激活显存阶梯压缩对照图">',
    '      <defs>',
    '        <marker id="b2-f3-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-ink)" />',
    '        </marker>',
    '        <marker id="b2-f3-dash" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-line)" />',
    '        </marker>',
    '      </defs>',
    '      <rect x="0" y="0" width="760" height="416" rx="6" fill="var(--diag-bg)" />',
    '      <text x="380" y="28" text-anchor="middle" fill="var(--diag-ink)" font-size="15" font-weight="700">5D 并行物理带宽层级映射 与 Korthikanti 峰值激活压缩阶梯</text>',

    '      <rect x="18" y="48" width="366" height="320" rx="8" fill="var(--diag-slate)" stroke="var(--diag-slate-stroke)" stroke-width="1.4" />',
    '      <text x="201" y="72" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="700">5D DeviceMesh → 硬件带宽域铁律</text>',

    '      <rect x="34" y="88" width="334" height="114" rx="6" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.6" />',
    '      <text x="201" y="112" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="700">机内高速域：NVLink (450–900 GB/s 单向)</text>',
    '      <text x="201" y="136" text-anchor="middle" fill="var(--diag-ink)" font-size="13">• TP + SP：每层 939.52 MB 强同步必锁机内</text>',
    '      <text x="201" y="158" text-anchor="middle" fill="var(--diag-ink)" font-size="13">• Ulysses CP：All-to-All 503.32 MB (N_u ≤ n_kv)</text>',
    '      <text x="201" y="180" text-anchor="middle" fill="var(--diag-ink)" font-size="13">• 节点内 EP 扇出 + HSDP 局部 ZeRO-3</text>',

    '      <rect x="34" y="220" width="334" height="132" rx="6" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.5" />',
    '      <text x="201" y="244" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="700">跨机网络域：InfiniBand (50–100 GB/s 单向)</text>',
    '      <text x="201" y="268" text-anchor="middle" fill="var(--diag-ink)" font-size="13">• PP (ZBV / DualPipeV)：极低体积 P2P 激活</text>',
    '      <text x="201" y="290" text-anchor="middle" fill="var(--diag-ink)" font-size="13">• Ring CP (Zigzag)：仅 31.46 MB/层异步环</text>',
    '      <text x="201" y="312" text-anchor="middle" fill="var(--diag-ink)" font-size="13">• DP / ZeRO-1/2 (4.13 GB) &amp; 限节点 EP (M=4)</text>',
    '      <text x="201" y="334" text-anchor="middle" fill="var(--diag-ink)" font-size="13">• DeepSeek-V3: TP=1, PP=16, EP=64, DP=128</text>',

    '      <rect x="402" y="48" width="340" height="320" rx="8" fill="var(--diag-slate)" stroke="var(--diag-slate-stroke)" stroke-width="1.4" />',
    '      <text x="572" y="72" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="700">Llama-3 70B Stage 0 激活峰值 (80GB 线)</text>',

    '      <text x="418" y="106" fill="var(--diag-ink)" font-size="13" font-weight="600">none (SP=T): 237.57 GB (2.97× OOM)</text>',
    '      <rect x="418" y="114" width="306" height="24" rx="4" fill="var(--diag-coral)" stroke="var(--diag-coral-stroke)" stroke-width="1.4" />',
    '      <text x="571" y="131" text-anchor="middle" fill="var(--diag-ink)" font-size="13">90.40% 来自注意力 O(s²) 激活</text>',

    '      <text x="418" y="164" fill="var(--diag-ink)" font-size="13" font-weight="600">selective_attn (SP=F): 69.79 GB (紧绷)</text>',
    '      <rect x="418" y="172" width="164" height="24" rx="4" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.4" />',
    '      <text x="500" y="189" text-anchor="middle" fill="var(--diag-ink)" font-size="13">漏开 SP 暴涨 3.06×</text>',

    '      <text x="418" y="222" fill="var(--diag-ink)" font-size="13" font-weight="600">selective_attn (SP=T): 22.82 GB (+4.76%)</text>',
    '      <rect x="418" y="230" width="88" height="24" rx="4" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.6" />',
    '      <text x="562" y="247" fill="var(--diag-ink)" font-size="13" font-weight="600">← 甜点最优解</text>',

    '      <text x="418" y="280" fill="var(--diag-ink)" font-size="13" font-weight="600">selective_swiglu: 13.42 GB (~+11%)</text>',
    '      <rect x="418" y="288" width="54" height="24" rx="4" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.4" />',
    '      <text x="480" y="305" fill="var(--diag-ink)" font-size="13">PCIe Offload 3.36ms 隐藏</text>',

    '      <text x="418" y="334" fill="var(--diag-ink)" font-size="13" font-weight="600">full 全重算: 1.34 GB (+33.33% 算力税)</text>',
    '      <rect x="418" y="342" width="16" height="18" rx="3" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.4" />',
    '      <text x="442" y="356" fill="var(--diag-ink)" font-size="13">仅作极端长序列保底</text>',

    '      <line x1="201" y1="202" x2="201" y2="216" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#b2-f3-arrow)" />',
    '      <text x="380" y="396" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="13">架构铁律：高频大通信锁机内 NVLink，低频大步通信走跨机 IB；永远优先选 SP + selective_attn</text>',
    '    </svg>',
    '  </div>',
    '  <figcaption class="diagram-caption">图 B2-3：左为 5D DeviceMesh 到机内 NVLink 与跨机 IB 的物理映射边界，右为 Llama-3 70B 在 1F1B Stage 0 下各档激活重算的显存阶梯。</figcaption>',
    '</figure>',

    '<h2 id="b2-quant">五、交互式 5D 显存与拓扑实验室</h2>',
    '<p>在工程调优中，团队最常追问的终极指标是：<strong>为何同样一套 70B/671B 模型，不同集群的 MFU（Model FLOPs Utilization）能差出 <code>36%</code> 到 <code>55%</code> 整整半倍算力？</strong> 把一次完整全局优化步的墙钟耗时拆成六段加法预算，就能立刻看清全部算力去向：<code>T_step = T_gemm_attn + T_recompute + T_pp_bubble + T_tp_exposed + T_dp_ep_exposed + T_straggler_io</code>。以 H100 BF16 稠密峰值 <code>989.5 TFLOPS</code> 计，单卡理论算力有效转化率等于 <code>6 · N_active · GBS / (W · T_step · 989.5 TFLOPS)</code>：单单把 <code>full</code> 全重算（<code>+33.3%</code> 税）换成 <code>selective_attn</code>（<code>+4.76%</code> 税）就能夺回超过 <code>11%</code> 绝对 MFU；再把 <code>1F1B</code>（<code>17.9%</code> 气泡）换成 <code>ZBV / DualPipeV</code>（<code>0.0%–6.8%</code> 气泡）又夺回 <code>6%–9%</code> 绝对 MFU；而把 <code>TP+SP</code> 严锁 NVLink 与消除 Ring Attention 因果倾斜则守住了剩余 <code>10%+</code> 有效吞吐。下方嵌入了实时运行的 <strong>Lab 2（5D 分布式并行拓扑、显存与通信计算器）</strong>，你可以自由切换 Llama-3 70B 与 DeepSeek-V3 671B，拖动 <code>TP / PP / CP / EP / DP</code>、在 <code>AdamW (16Ψ)</code> 与 <code>Muon (12Ψ)</code> 之间切换、测试 <code>SP</code> 开关与各档 Korthikanti 激活重算对 80 GB 显存红线的冲击，并实时核验 8 种流水线调度气泡率与 Ulysses <code>CP &gt; n_kv</code> 违规告警（亦可前往 <a class="cross-link" href="#labs/calc-2">↗ 独立实验室全屏视图</a>）：</p>',
    '<div class="lab-mount" data-lab="calc-2"></div>',

    '<h2 id="b2-code">六、生产级 PyTorch 2.x 分布式代码三联：FSDP2+TP/SP+SAC、共轭通信原语与 Zero-Bubble 调度器</h2>',
    '<p>下面三个完整的 PyTorch 2.x 生产模块将本章最核心的系统机制落到代码层：<strong>① 3D <code>DeviceMesh</code> 组合 FSDP2（<code>fully_shard</code>）+ TP/SP（<code>parallelize_module</code>）+ 选择性注意力重算（SAC 策略保留线性层 GEMM、仅重算 SDPA）</strong>；<strong>② 手写 <code>torch.autograd.Function</code> 实现 TP+SP 共轭原语与 <code>ColumnParallel/RowParallel</code></strong>；<strong>③ Zero-Bubble（<code>ZB1P/ZB2P</code>）将 <code>B_in (dX)</code> 与 <code>W (dW)</code> 解耦为延迟队列的核心调度骨架</strong>。</p>',

    '<div class="code-tabs" data-code-tabs>',
    '  <div class="code-tablist" role="tablist" aria-label="B2 分布式并行与激活重算生产 PyTorch 实现切换">',
    '    <button type="button" role="tab" aria-selected="true">FSDP2 + TP/SP + SAC (python)</button>',
    '    <button type="button" role="tab" aria-selected="false">TP+SP 共轭 Autograd (python)</button>',
    '    <button type="button" role="tab" aria-selected="false">Zero-Bubble B/W 拆分 (python)</button>',
    '  </div>',
    '  <div class="code-tab-panel" role="tabpanel">',
    '    <pre class="code-block" data-title="fsdp2_tp_sp_sac.py"><code data-lang="python">import functools\n' +
    'import torch\n' +
    'import torch.nn as nn\n' +
    'from torch.distributed.device_mesh import init_device_mesh\n' +
    'from torch.distributed.fsdp import MixedPrecisionPolicy, fully_shard\n' +
    'from torch.distributed.tensor import Replicate, Shard\n' +
    'from torch.distributed.tensor.parallel import (\n' +
    '    ColwiseParallel, PrepareModuleInput, RowwiseParallel,\n' +
    '    SequenceParallel, parallelize_module,\n' +
    ')\n' +
    'from torch.utils.checkpoint import CheckpointPolicy, create_selective_checkpoint_contexts\n' +
    '\n' +
    '# Selective Activation Checkpointing (SAC)：保留昂贵 GEMM，仅重算注意力核心\n' +
    '_RECOMPUTE_ATTN_OPS = {\n' +
    '    torch.ops.aten._scaled_dot_product_flash_attention.default,\n' +
    '    torch.ops.aten._scaled_dot_product_efficient_attention.default,\n' +
    '    torch.ops.aten._softmax.default,\n' +
    '}\n' +
    '\n' +
    'def selective_attn_policy(ctx, op, *args, **kwargs):\n' +
    '    if op in _RECOMPUTE_ATTN_OPS:\n' +
    '        return CheckpointPolicy.PREFER_RECOMPUTE\n' +
    '    return CheckpointPolicy.MUST_SAVE\n' +
    '\n' +
    'def apply_3d_fsdp2_tp_sp_sac(model: nn.Module, dp_size: int, cp_size: int, tp_size: int):\n' +
    '    """构建 (dp, cp, tp) 3D DeviceMesh：机内 TP+SP，跨机 FSDP2(DTensor) + SAC。"""\n' +
    '    mesh = init_device_mesh("cuda", (dp_size, cp_size, tp_size),\n' +
    '                            mesh_dim_names=("dp", "cp", "tp"))\n' +
    '    tp_mesh = mesh["tp"]\n' +
    '    dp_mesh = mesh["dp"]\n' +
    '\n' +
    '    tp_plan = {\n' +
    '        "attn_norm": SequenceParallel(),\n' +
    '        "attn": PrepareModuleInput(input_layouts=(Shard(1),), desired_input_layouts=(Replicate(),)),\n' +
    '        "attn.wq": ColwiseParallel(),\n' +
    '        "attn.wk": ColwiseParallel(),\n' +
    '        "attn.wv": ColwiseParallel(),\n' +
    '        "attn.wo": RowwiseParallel(output_layouts=Shard(1)),  # 出口 ReduceScatter 回 SP 态\n' +
    '        "ffn_norm": SequenceParallel(),\n' +
    '        "ffn": PrepareModuleInput(input_layouts=(Shard(1),), desired_input_layouts=(Replicate(),)),\n' +
    '        "ffn.w_gate": ColwiseParallel(),\n' +
    '        "ffn.w_up": ColwiseParallel(),\n' +
    '        "ffn.w_down": RowwiseParallel(output_layouts=Shard(1)),\n' +
    '    }\n' +
    '    mp_policy = MixedPrecisionPolicy(param_dtype=torch.bfloat16, reduce_dtype=torch.float32)\n' +
    '    sac_ctx = functools.partial(create_selective_checkpoint_contexts, selective_attn_policy)\n' +
    '\n' +
    '    for layer in model.layers:\n' +
    '        parallelize_module(layer, tp_mesh, tp_plan)\n' +
    '        orig_fwd = layer.forward\n' +
    '        layer.forward = functools.partial(\n' +
    '            torch.utils.checkpoint.checkpoint, orig_fwd,\n' +
    '            use_reentrant=False, context_fn=sac_ctx\n' +
    '        )\n' +
    '        # FSDP2 逐参数 DTensor(Shard(0))，免去 FSDP1 FlatParameter 碎片\n' +
    '        fully_shard(layer, mesh=dp_mesh, mp_policy=mp_policy)\n' +
    '    fully_shard(model, mesh=dp_mesh, mp_policy=mp_policy)\n' +
    '    return model, mesh</code></pre>',
    '  </div>',
    '  <div class="code-tab-panel" role="tabpanel" hidden>',
    '    <pre class="code-block" data-title="tp_sp_autograd.py"><code data-lang="python">import torch\n' +
    'import torch.distributed as dist\n' +
    'import torch.nn as nn\n' +
    'import torch.nn.functional as F\n' +
    '\n' +
    'class _GatherFromSeqParallel(torch.autograd.Function):\n' +
    '    """算子 g：前向 AllGather 拼回完整序列，反向 ReduceScatter 切回 SP 态。"""\n' +
    '\n' +
    '    @staticmethod\n' +
    '    def forward(ctx, x_local, tp_group):\n' +
    '        ctx.tp_group = tp_group\n' +
    '        world = dist.get_world_size(tp_group)\n' +
    '        out = torch.empty((x_local.size(0) * world, *x_local.shape[1:]),\n' +
    '                          dtype=x_local.dtype, device=x_local.device)\n' +
    '        dist.all_gather_into_tensor(out, x_local.contiguous(), group=tp_group)\n' +
    '        return out\n' +
    '\n' +
    '    @staticmethod\n' +
    '    def backward(ctx, grad_full):\n' +
    '        world = dist.get_world_size(ctx.tp_group)\n' +
    '        out = torch.empty((grad_full.size(0) // world, *grad_full.shape[1:]),\n' +
    '                          dtype=grad_full.dtype, device=grad_full.device)\n' +
    '        dist.reduce_scatter_tensor(out, grad_full.contiguous(), group=ctx.tp_group)\n' +
    '        return out, None\n' +
    '\n' +
    'class _ReduceScatterToSeqParallel(torch.autograd.Function):\n' +
    '    """算子 g_bar：前向 ReduceScatter 归约并切分序列，反向 AllGather 还原。"""\n' +
    '\n' +
    '    @staticmethod\n' +
    '    def forward(ctx, x_partial, tp_group):\n' +
    '        ctx.tp_group = tp_group\n' +
    '        world = dist.get_world_size(tp_group)\n' +
    '        out = torch.empty((x_partial.size(0) // world, *x_partial.shape[1:]),\n' +
    '                          dtype=x_partial.dtype, device=x_partial.device)\n' +
    '        dist.reduce_scatter_tensor(out, x_partial.contiguous(), group=tp_group)\n' +
    '        return out\n' +
    '\n' +
    '    @staticmethod\n' +
    '    def backward(ctx, grad_local):\n' +
    '        world = dist.get_world_size(ctx.tp_group)\n' +
    '        out = torch.empty((grad_local.size(0) * world, *grad_local.shape[1:]),\n' +
    '                          dtype=grad_local.dtype, device=grad_local.device)\n' +
    '        dist.all_gather_into_tensor(out, grad_local.contiguous(), group=ctx.tp_group)\n' +
    '        return out, None\n' +
    '\n' +
    'class TPSPMLPBlock(nn.Module):\n' +
    '    """单个 TP+SP MLP 子块（2xAG + 2xRS）：通信 4((t-1)/t)bsh BF16 元素（8((t-1)/t)bsh 字节）；\n' +
    '    与同层 Attention 子块合并后整层 Transformer 合计 8((t-1)/t)bsh BF16 元素（16((t-1)/t)bsh 字节，零增量）。\n' +
    '    """\n' +
    '\n' +
    '    def __init__(self, hidden: int, ffn_local: int, tp_group):\n' +
    '        super().__init__()\n' +
    '        self.tp_group = tp_group\n' +
    '        self.w_gate_up = nn.Parameter(torch.empty(2 * ffn_local, hidden))\n' +
    '        self.w_down = nn.Parameter(torch.empty(hidden, ffn_local))\n' +
    '\n' +
    '    def forward(self, x_sp):\n' +
    '        # x_sp: [S/t, B, H] -&gt; AllGather -&gt; [S, B, H] -&gt; ColParallel -&gt; RowParallel -&gt; RS\n' +
    '        x_full = _GatherFromSeqParallel.apply(x_sp, self.tp_group)\n' +
    '        gate, up = F.linear(x_full, self.w_gate_up).chunk(2, dim=-1)\n' +
    '        partial_out = F.linear(F.silu(gate) * up, self.w_down)\n' +
    '        return _ReduceScatterToSeqParallel.apply(partial_out, self.tp_group)</code></pre>',
    '  </div>',
    '  <div class="code-tab-panel" role="tabpanel" hidden>',
    '    <pre class="code-block" data-title="zb_bw_scheduler.py"><code data-lang="python">from collections import deque\n' +
    'import torch\n' +
    '\n' +
    'class WeightGradStore:\n' +
    '    """Zero-Bubble (ZB1P/ZB2P/ZBV) 核心延迟队列：将 dW 计算从 B_in 关键路径剥离。"""\n' +
    '\n' +
    '    def __init__(self):\n' +
    '        self._pending_jobs = deque()\n' +
    '\n' +
    '    def enqueue(self, grad_output: torch.Tensor, saved_input: torch.Tensor, weight: torch.Tensor):\n' +
    '        # 仅入队闭包，不立即执行 dW GEMM，让 dX 立刻回传唤醒上游 Pipeline Stage\n' +
    '        self._pending_jobs.append((grad_output.detach(), saved_input.detach(), weight))\n' +
    '\n' +
    '    def pop_and_run_one(self) -&gt; bool:\n' +
    '        """在流水线气泡槽内弹出并执行一笔延迟的 W (dW = grad_out^T @ x) 计算。"""\n' +
    '        if not self._pending_jobs:\n' +
    '            return False\n' +
    '        grad_out, x_in, weight = self._pending_jobs.popleft()\n' +
    '        grad_w = grad_out.reshape(-1, grad_out.size(-1)).T @ x_in.reshape(-1, x_in.size(-1))\n' +
    '        if weight.grad is None:\n' +
    '            weight.grad = grad_w\n' +
    '        else:\n' +
    '            weight.grad.add_(grad_w)\n' +
    '        return True\n' +
    '\n' +
    'class SplitBWLinearFn(torch.autograd.Function):\n' +
    '    """将反向传播拆为：即时 B_in (dX) + 入队延迟 W (dW)。"""\n' +
    '\n' +
    '    @staticmethod\n' +
    '    def forward(ctx, x: torch.Tensor, weight: torch.Tensor, store: WeightGradStore):\n' +
    '        ctx.save_for_backward(x, weight)\n' +
    '        ctx.store = store\n' +
    '        return x @ weight.T\n' +
    '\n' +
    '    @staticmethod\n' +
    '    def backward(ctx, grad_out: torch.Tensor):\n' +
    '        x, weight = ctx.saved_tensors\n' +
    '        grad_x = grad_out @ weight                 # B_in：立刻算出并 P2P 发往上游 Stage\n' +
    '        ctx.store.enqueue(grad_out, x, weight)     # W：压入队列，留待气泡空槽填缝\n' +
    '        return grad_x, None, None\n' +
    '\n' +
    'def zb_flush_bubbles(store: WeightGradStore, budget_slots: int) -&gt; int:\n' +
    '    """调度器在空闲时钟槽内按预算消耗延迟 W 队列，实测把 1F1B 气泡从 17.9% 压至 0.0–6.8%。"""\n' +
    '    executed = 0\n' +
    '    while executed &lt; budget_slots and store.pop_and_run_one():\n' +
    '        executed += 1\n' +
    '    return executed\n' +
    '\n' +
    'def zbv_post_validation_guard(local_ok: bool, global_nan_found: bool, rollback_fn) -&gt; bool:\n' +
    '    """ZBV Optimizer Post-Validation：先乐观步进消除全局同步栅栏，仅在极罕见 NaN 时回滚。"""\n' +
    '    if local_ok and not global_nan_found:\n' +
    '        return True\n' +
    '    rollback_fn()\n' +
    '    return False</code></pre>',
    '  </div>',
    '</div>',

    '<p><strong>生产编译与流水线集成要点</strong>：将上面三段分布式骨架装配进真实训练引擎时，有三项关键工程实践决定最终 MFU——① <strong>配合 <code>torch.compile</code> 融合逐元素通信边界</strong>：在 <code>fsdp2_tp_sp_sac.py</code> 上对每层 Transformer 启用 <code>torch.compile</code>，Inductor 编译器会自动把 <code>SequenceParallel</code> 区域内的 <code>RMSNorm + Residual Add + Dropout</code> 融合成单一内核，并配合 <code>AsyncTP</code> 把 <code>AllGather</code> 拆块与 <code>ColwiseParallel</code> GEMM 并发重叠；② <strong>严格限制 <code>WeightGradStore</code> 队列深度防止激活爆仓</strong>：<code>SplitBWLinearFn</code> 推迟执行 <code>W</code> 时必须继续持有前向激活 <code>saved_input</code>，因此在 <code>ZB1P</code> 显存受限模式下必须限定队列最大长度不超过 <code>PP</code> 个微批（每推进 1 笔新前向 <code>F</code> 前强制消费 1 笔积压 <code>W</code>），否则峰值激活会悄悄漂移到 <code>ZB2P</code> 的 <code>2× PP</code> 触发 Stage 0 OOM；③ <strong>独立通信流与确定性事件同步</strong>：在自定义 <code>TPSPMLPBlock</code> 与 <code>DualPipe</code> 中，务必为 P2P 激活收发、EP All-to-All 与计算 GEMM 分配独立 CUDA Stream，并用轻量 <code>torch.cuda.Event</code> 取代全局 <code>cudaDeviceSynchronize()</code>，确保零 CPU 线程空等。</p>',

    '<h2 id="b2-evolution">七、5D 并行选型矩阵、值班排障 Runbook 与高频陷阱</h2>',
    '<p>总结 2024–2026 年主流万卡预训练集群（Llama-3 16,384×H100、DeepSeek-V3 2,048×H800、GB200 NVL72 集群）的拓扑配方，五个并行维度各有严密的适用域与扩展优先级：</p>',

    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr>',
    '        <th scope="col">并行维度</th>',
    '        <th scope="col">核心通信原语</th>',
    '        <th scope="col">物理域硬边界</th>',
    '        <th scope="col">切分收益</th>',
    '        <th scope="col">工业典型配置</th>',
    '      </tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>TP + SP</strong></td><td>4×AG + 4×RS (<code>16((t-1)/t)bsh</code> B)</td><td><strong>严格锁机内 NVLink</strong></td><td>降单层权重 + 降 <code>34/t</code> 激活</td><td>稠密 <code>TP=4/8</code>；MoE 可降 <code>TP=1</code></td></tr>',
    '      <tr><td><strong>PP (ZBV/DualPipeV)</strong></td><td>P2P 隐藏态传递</td><td>跨机 InfiniBand 友好</td><td>线性切分权重与层数</td><td><code>PP=4/8/16</code>（<code>M ≥ 4×PP</code>）</td></tr>',
    '      <tr><td><strong>DP / ZeRO / FSDP2</strong></td><td>RS+AG (<code>4Ψ</code> B) / ZeRO-3 (<code>6Ψ</code> B)</td><td>跨机 IB / HSDP 分层</td><td>线性扩吞吐 + 切分静态态</td><td>ZeRO-1/2 或 FSDP2/HSDP</td></tr>',
    '      <tr><td><strong>CP (Ring/USP)</strong></td><td>Ring P2P (<code>31.5 MB</code>) / Ulysses A2A</td><td>Ulysses 机内 + Ring 跨机</td><td>攻克 128K–1M 二次激活</td><td><code>CP=8/16</code> 必开 Zigzag</td></tr>',
    '      <tr><td><strong>EP (DeepEP)</strong></td><td>FP8 All-to-All Dispatch/Combine</td><td>限节点路由 (<code>M=4</code>) 跨机</td><td>承载 256–384 细粒度专家</td><td><code>EP=32/64</code>，守 <code>(DP×TP)%EP==0</code></td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',

    '<p><strong>面向 GB200 / GB300 NVL72 全机柜 Scale-Up 域的 5D 边界重构</strong>：上述物理铁律基于传统的 8 卡单机 NVLink 岛；而当集群升级至 <strong>72 卡全互联 NVLink 5 机柜（单卡单向 <code>900 GB/s</code>、双向 <code>1.8 TB/s</code>，总 NVSwitch 交换带宽 <code>130 TB/s</code>）</strong> 时，5D 并行的物理边界被大幅向外推宽——① <strong>64 路专家并行（<code>EP = 64</code>）可以直接全部装进同一个 NVLink 机柜内</strong>，彻底免去跨机 InfiniBand 节点限制路由的折衷，使 256–384 专家 MoE 的 All-to-All Dispatch/Combine 享受 <code>18×</code> 于单卡 IB 的机内带宽；② 长上下文 <code>1M</code> 训练中，<code>TP = 8</code> 与 <strong><code>Ulysses CP = 8</code></strong> 可以并排塞入同一机柜（<code>8 × 8 = 64 ≤ 72</code>），无需退化到多跳延迟更高的 Ring Attention；③ <strong>HSDP</strong> 的内层 ZeRO-3 切分域从 8 卡扩大至 72 卡，单卡静态权重显存压缩 <code>9×</code> 且全程走机内 NVLS 硬件多播。即便硬件演进，决定拓扑优劣的底层物理准则依然亘古不变：<strong>先量清每层通信字节数与隐藏机会，再将其对齐到恰好满足 <code>T_comm &lt; T_comp</code> 的最廉价网络层级</strong>。</p>',

    '<div class="callout callout-ok" id="b2-dec2026-stacks">',
    '  <p class="callout-title">2026 年 12 月两大万卡分布式训练栈里程碑 · <code>TorchTitan v0.5.0</code> 与 <code>Megatron Core v0.21.0</code></p>',
    '  <ul>',
    '    <li><strong>PyTorch <code>TorchTitan v0.5.0</code>（2026-12-22/27 · PyTorch 2.16 / CUDA 13.2 + TorchAO MXFP8/NVFP4）</strong>：在 <code>TorchTune</code> 退场与 <code>TorchForge</code> 暂停开发后，PyTorch 官方 LLM 训练全面收敛至 <code>TorchTitan</code>。<code>v0.5.0</code> 新增 <code>Qwen3.8-Flash-Next</code>（125B-A6B 行切分 PLE）、<code>Kimi K3.1 Pro</code>（Gated DSA / MXFP8 / Dist-MoE）、<code>DeepSeek V4</code>（PP + DistMuon）与 <code>Muse Spark</code>（816B-A42B）生产配方；提供 <code>torch_remat</code> 激活卸载、<strong>零拷贝锁页主机内存 Fused AdamW</strong>（优化器一二阶矩 <code>0</code> GPU 显存）、面向 <strong>KDA / GDN 混合线性注意的 Ulysses CP（突破 <code>CP &gt; n_kv</code> 限制！）</strong>、<code>GraphTrainer / GraphPP</code>（原生 DualPipeV），并正式毕业内置 <strong><code>TitanRL</code>（<code>torchtitan.rl</code>）</strong>——同时支持 vLLM 与 SGLang 后端、<code>ModelStateDictTransport</code>、Monarch RDMA、纯 LoRA 权重同步与 Mooncake CPU KV 卸载。</li>',
    '    <li><strong>NVIDIA <code>Megatron Core v0.21.0</code>（<code>core_v0.21.0</code>，2026-12-17）</strong>：正式推出 <strong><code>Megatron-FSDP v2</code></strong>（在 576×GB300 上较 Torch FSDP 提速 <strong><code>+10%</code></strong>，原生支持 Muon + MXFP8 参数 <code>AllGather</code> + EP 重叠，同步宣布弃用 Torch FSDP 与 MFSDP v1）；引入 <strong>Generalized TP（<code>GTP</code>）</strong>、<strong>Dynamic CP</strong>、热点专家动态复制 <strong><code>MoonEP</code></strong>、CUDA Graph 融合 MoE 超级内核 <strong><code>Mixture-of-Kittens (MoK)</code></strong>、NCCL EP NVFP4 Dispatch/Combine 与 <strong><code>DeepEP v2</code></strong>，并在 FP4 模型中提供 <strong>MXFP8 LM-Head</strong> 与<strong>批不变确定性训练（Batch-Invariant Deterministic Training）</strong>。</li>',
    '  </ul>',
    '</div>',

    '<h3 id="b2-runbook">1. 集群并行与显存 OOM 值班排障 Runbook</h3>',
    '<div class="runbook-box">',
    '  <p class="runbook-title">ON-CALL RUNBOOK · 5D 分布式训练显存与通信故障分诊矩阵</p>',
    '  <div class="data-table-wrap">',
    '    <table class="data-table runbook-table">',
    '      <thead>',
    '        <tr><th scope="col">线上异常指纹</th><th scope="col">首步诊断指标与命令</th><th scope="col">根因定位与止血方案</th></tr>',
    '      </thead>',
    '      <tbody>',
    '        <tr><td><strong>Step 1 仅 Stage 0 瞬间 OOM</strong></td><td>导出 <code>torch.cuda.memory_snapshot()</code> 核对激活占比与 <code>SP</code> 标志</td><td>未开启 <code>selective_attn</code>（237.57 GB 激活爆仓）或漏开 SP（69.79 GB 暴涨 3.06×）；开启 SP + SAC，或改用 ZBV 均摊首尾层</td></tr>',
    '        <tr><td><strong>跨节点开启 TP=16 后 MFU 腰斩</strong></td><td>Nsight Systems 观察 <code>ncclAllGather / ReduceScatter</code> 跨 IB 耗时占比</td><td>TP+SP 每层 939.52 MB 强同步跨越了 50 GB/s IB 瓶颈；立即把 TP 缩回单机 NVLink 内（<code>TP ≤ 8</code>），改用 PP 或 FSDP2 扩节点</td></tr>',
    '        <tr><td><strong>长序列 CP=16 训练通信暴涨 16×</strong></td><td>校验 <code>CP</code> 与模型 <code>n_kv</code> 头数及 Ulysses 通信字节</td><td>GQA-8 模型强跑 Ulysses <code>CP=16</code> 违反 <code>CP ≤ n_kv</code> 硬红线导致 KV 重复发送；切换至 Hybrid USP、纯 Zigzag Ring Attention（31.46 MB/层）或 <code>TorchTitan v0.5</code> 针对 KDA/GDN 的 <code>CP &gt; n_kv</code> 路径</td></tr>',
    '        <tr><td><strong>稠密 70B 套 DualPipe 显存莫名翻倍</strong></td><td>对比每卡 <code>param_bytes</code> 与理论 <code>1/PP</code> 切片大小</td><td>DualPipe 双向调度强制在每卡持有 <code>2×</code> 权重且稠密模型无 EP 通信可掩盖；立刻切换至 ZBV（<code>1×</code> 权重 + <code>0.0%</code> 气泡）或 DualPipeV</td></tr>',
    '        <tr><td><strong>Ring Attention 多卡步调严重不齐</strong></td><td>Profiling 对比 CP Rank 0 与 Rank <code>CP-1</code> 的 FlashAttention 耗时</td><td>按连续段落切分序列引发因果下三角负载倾斜（<code>CP=4</code> 差 7×）；启用 <strong>Zigzag / Striped 首尾对称配对切分</strong>即可秒级拉平</td></tr>',
    '      </tbody>',
    '    </table>',
    '  </div>',
    '</div>',

    '<details class="optional-deep deep-runbook">',
    '  <summary>万卡任务上线前 5D 显存与通信健康度核验清单（Pre-Flight Verification SOP）</summary>',
    '  <div class="optional-deep-body">',
    '    <p>在大规模训练正式起跑前，务必先用 2–4 个节点按真实单卡分片（模拟 Stage 0 与末尾 Stage）跑满 <code>10</code> 步冷热身，逐项通过以下四道硬核校验，避免百卡千卡起跑后才踩雷：</p>',
    '    <ol>',
    '      <li><strong>首尾 Stage 显存不对称核验（Embedding / LM Head 偏移）</strong>：在 PP 切分下，Stage 0 额外承载词表 <code>Embedding</code> 与全部 <code>PP</code> 路在飞激活，而末尾 Stage <code>PP-1</code> 额外承载巨大的 <code>LM Head</code> 词表投影（以 Llama-3 <code>V = 128,256</code> 词表、<code>h = 8,192</code> 计，单份 <code>16Ψ</code> AdamW 静态状态达 <strong><code>16.81 GB</code></strong>，且微批 <code>b=1, s=8,192</code> 的 FP32 Logits 张量 <code>[b, s, V]</code> 高达 <strong><code>4.20 GB</code></strong>！）。若所有 Stage 均分网络层数，极易出现中间 Stage 空着 25 GB 而首尾 Stage OOM——生产标准做法是首尾 Stage 各少放 <code>1–2</code> 层 Transformer（如 80 层在 <code>PP=8</code> 下排布为 <code>9, 11, 10, 10, 10, 10, 11, 9</code>（总计 80 层，首尾各减 1 层）或 <code>8, 11, 11, 10, 10, 11, 11, 8</code>（首尾各减 2 层）），并启用 <strong>Chunked Cross-Entropy / Fused Linear Cross-Entropy</strong> 避免完整 <code>[b, s, V]</code> FP32 Logits 落地 HBM。</li>',
    '      <li><strong>PyTorch Memory Snapshot 碎片与峰值审计</strong>：打开 <code>torch.cuda.memory._record_memory_history(max_entries=100000)</code> 跑完第 3 步导出 <code>.pickle</code>，核查 <code>reserved_bytes / allocated_bytes</code> 比值；若超过 <code>1.12</code> 说明存在大块生命周期错位碎片，应立即启用 <code>expandable_segments:True</code> 并排查 FSDP2 预取窗口是否开得过大。</li>',
    '      <li><strong>Nsight Systems 通信掩盖率测量</strong>：抓取第 5–7 步的 <code>nsys</code> 轨迹，重点测量三条指标：① Tensor Core GEMM 流占满率（无长段空白）；② <code>AllGather / ReduceScatter</code> 暴露在计算之外的净时间比例（机内 TP+SP 应 <code>&lt; 10%</code>，DP/FSDP2 跨机通信应被反向计算遮蔽 <code>&gt; 85%</code>）；③ CP 各 Rank 之间或 EP 各专家之间的最长/最短耗时比（应 <code>&lt; 1.15×</code>，超过 <code>1.3×</code> 立即检查 Zigzag 开关或路由偏置 <code>γ</code>）。</li>',
    '      <li><strong>拓扑守恒与离线 Reshard 压测</strong>：强制断言 <code>TP × PP × CP × DP == WorldSize</code>、<code>(DP × TP) % EP == 0</code> 与 <code>Ulysses_N_u ≤ n_kv</code>；随后模拟一次 <code>ByteCheckpoint / DCP</code> 异步存盘并在缩容 <code>DP/2</code> 的测试拓扑上执行一次热加载，确认容错恢复与扩窗切换链路 100% 畅通。</li>',
    '    </ol>',
    '  </div>',
    '</details>',

    '<h2 id="b2-pitfalls">八、谬误与陷阱（Fallacies &amp; Pitfalls）</h2>',
    '<div class="pitfall-box">',
    '  <p class="callout-title">5D 并行拓扑与显存精算中最危险的 5 个工程陷阱</p>',
    '  <ul>',
    '    <li><strong>谬误 1：“TP + SP 的总通信字节是 <code>8((t-1)/t)bsh</code>，且 ZeRO-3 通信量是 <code>3Ψ</code> 字节。”</strong><br>精确反驳：这是一个流传极广的<strong>因子 2 单位混淆陷阱</strong>！<code>8((t-1)/t)bsh</code> 与 <code>3Ψ</code> 都是 <strong>BF16 元素个数</strong>，乘以 <code>2 B/elem</code> 后真实网络字节数分别是 <strong><code>16((t-1)/t)bsh</code> 字节（Llama-3 70B 精确 <code>939.52 MB/层</code>）</strong> 与 <strong><code>6((N_d-1)/N_d)Ψ</code> 字节（<code>6.20 GB/step</code>）</strong>。算带宽预算漏乘 2 会导致整套集群网络选型直接翻车！</li>',
    '    <li><strong>谬误 2：“只要把模型权重切到单卡 10 GB 以下，80 GB H100 跑 8K 序列绝对不会 OOM。”</strong><br>精确反驳：在 Llama-3 70B（<code>TP=8, PP=8, DP=16</code>）下，单卡静态状态仅 <strong><code>5.24 GB</code></strong>，但 1F1B Stage 0 的无重算动态激活高达 <strong><code>237.57 GB</code>（<code>2.97×</code> 爆卡）</strong>！不把 Korthikanti 激活项纳入显存预算，静态算得再准也必 OOM。</li>',
    '    <li><strong>谬误 3：“CPU Offload 只要挂在 PCIe Gen5（64 GB/s）上，就能零成本把任意激活卸载到主机内存。”</strong><br>精确反驳：实测 PCIe Gen5 有效单向 DMA 约 <code>50 GB/s</code>，而 H100 单层前向计算仅 <strong><code>3.82 ms</code></strong>。卸载无重算（<code>2,969.57 MB</code>）需 <strong><code>59.39 ms</code>（阻塞 <code>15.5×</code>）</strong>；即便开了 <code>selective_attn</code>（<code>285.21 MB</code>）仍需 <strong><code>5.70 ms &gt; 3.82 ms</code></strong> 还是卡在 PCIe 上！唯有叠到 <code>selective_attn_swiglu</code>（<code>167.77 MB → 3.36 ms</code>）才能被计算完全掩盖。</li>',
    '    <li><strong>谬误 4：“开了选择性重算，顺便省事不开 Sequence Parallelism 也没差多少显存。”</strong><br>精确反驳：不开 SP 时 LayerNorm 与残差 Dropout 的 <code>10 sbh</code> 激活会在全部 8 张 TP 卡上完整复制，使 Llama-3 70B <code>selective_attn</code> 的 Stage 0 峰值从 <strong><code>22.82 GB</code> 瞬间飙升 <code>3.06×</code> 至 <code>69.79 GB</code></strong>（白扔 <code>46.97 GB</code> HBM），而开启 SP 的通信代价严格为 <code>0 Byte</code>！</li>',
    '    <li><strong>谬误 5：“DualPipe 是最新论文，所以不管稠密模型还是 MoE 全部无脑上 DualPipe 最优。”</strong><br>精确反驳：DualPipe 的杀手锏是用双向 <code>F&amp;B</code> 重叠掩盖 MoE 的跨机 EP All-to-All，为此付出 <strong><code>2×</code> 模型权重</strong>的昂贵代价；稠密模型既无 EP 通信要藏、又对权重显存敏感，套用 DualPipe 得不偿失，而 <strong>ZBV</strong> 只需 <code>1×</code> 权重 + <code>1×</code> 激活即可拿到更优的 <strong><code>0.0%</code></strong> 零气泡。</li>',
    '  </ul>',
    '</div>',

    '<h2 id="b2-wrapup">九、本章速查、小结、思考题与参考文献</h2>',
    '<div class="cheatsheet-box">',
    '  <h3 id="b2-cheatsheet">1. 5D 分布式并行与显存建模速查表</h3>',
    '  <div class="data-table-wrap">',
    '    <table class="cheatsheet-table">',
    '      <thead>',
    '        <tr><th scope="col">建模维度</th><th scope="col">核心精确方程</th><th scope="col">黄金数值标尺（Llama-3 70B / DS-V3 / 2026 前沿）</th></tr>',
    '      </thead>',
    '      <tbody>',
    '        <tr><td><strong>静态显存</strong></td><td>AdamW <code>16Ψ</code> vs Muon <code>12Ψ</code> (2D)</td><td>70B 全集群 <code>1,128.86 GB</code> vs 混合 <code>855.06 GB</code>；TorchTitan v0.5 零拷贝主机 Fused AdamW 0 GPU 矩存</td></tr>',
    '        <tr><td><strong>激活重算</strong></td><td><code>s_loc·b·h·(34/t + 5as_loc/(ht))</code></td><td><code>237.57 GB</code> → <code>22.82 GB</code> (<code>+4.76%</code>) → <code>13.42 GB</code> → <code>1.34 GB</code> (<code>+33.33%</code>)</td></tr>',
    '        <tr><td><strong>DP / FSDP2 / MFSDP v2</strong></td><td>ZeRO-1/2: <code>4Ψ</code> B；ZeRO-3/FSDP2: <code>6Ψ</code> B</td><td><code>4.13 GB/step</code> vs <code>6.20 GB/step</code>；Megatron-FSDP v2 (576×GB300 <code>+10%</code>)；AutoParallel <code>+18.3%</code></td></tr>',
    '        <tr><td><strong>TP + SP / GTP</strong></td><td>4×AG+4×RS = <code>8((t-1)/t)bsh</code> 元 = <code>16…</code> B</td><td>精确 <code>939.52 MB/层</code>（零增通信省 <code>46.97 GB</code> 激活）；MCore v0.21 新增 <code>GTP</code></td></tr>',
    '        <tr><td><strong>PP / Loop-PP 调度</strong></td><td>1F1B / ZB1P / ZBV / DualPipe(V) / Loop-PP</td><td><code>PP=8, M=32</code>：<code>17.9% → 0.0% / 5.9%</code>；Loop-PP 省峰存 <code>-32.8%</code> / 吞吐 <code>+12.7%</code>；TorchTitan <code>GraphPP</code></td></tr>',
    '        <tr><td><strong>CP + EP 生产栈</strong></td><td>Ring / Ulysses / 组合精确 CP · <code>MoonEP / MoK / DeepEP v2</code></td><td>组合精确 CP 512K–1M 仅 <code>30–60 GB/卡</code>；TorchTitan v0.5 KDA/GDN <code>CP &gt; n_kv</code></td></tr>',
    '      </tbody>',
    '    </table>',
    '  </div>',
    '</div>',

    '<div class="chapter-summary">',
    '  <h3 id="b2-summary">2. 本章小结</h3>',
    '  <ul>',
    '    <li>集群显存建模必须静态动态两手抓：<code>16Ψ / 12Ψ</code> 决定静态底盘，Korthikanti 方程与 <code>SP + selective_attn</code>（<code>+4.76%</code> FLOPs 换 <code>10.4×</code> 压缩）决定实际可跑的最大序列与微批。</li>',
    '    <li>务必牢记通信字节的因子 2 口径与带宽层级铁律：<code>TP+SP</code>（<code>16((t-1)/t)bsh</code> B）与 Ulysses 锁定机内 NVLink；<code>PP</code>、Zigzag Ring CP、<code>DP/FSDP2</code> 与节点限制 EP 承载跨机 InfiniBand。</li>',
    '    <li>拆分反向权重梯度 <code>W</code> 解锁了 <code>ZB1P / ZB2P / ZBV</code> 零气泡家族与 <code>DualPipe / DualPipeV</code> 双向 EP 掩盖；面向 2026 年底混合异构、百万上下文与循环深度模型，<strong>AutoParallel</strong>、<strong>Loop-PP</strong>、<strong>组合精确 CP</strong> 已同步落地 <strong><code>PyTorch TorchTitan v0.5.0</code></strong>（零拷贝锁页主机 Fused AdamW、KDA/GDN <code>CP &gt; n_kv</code>、<code>GraphPP</code> 与 <code>TitanRL</code>）及 <strong><code>NVIDIA Megatron Core v0.21.0</code></strong>（<code>Megatron-FSDP v2</code>、<code>GTP</code>、<code>MoonEP</code>、<code>MoK</code> 与 <code>DeepEP v2</code>）。</li>',
    '    <li>集群骨架搭稳之后，下一章 <a class="cross-link" href="#b3">↗ B3 低精度数值、下一代优化器与大规模训练稳定性</a> 将解决更棘手的难题——如何在 FP8/NVFP4 数值边缘与 Muon 高阶优化下确保万亿 Token 训练零崩溃；而数据配比与缩放定律请同步参阅 <a class="cross-link" href="#b5">↗ B5</a>。</li>',
    '  </ul>',
    '</div>',

    '<h3 id="b2-questions">3. 思考题</h3>',
    '<div class="thought-questions">',
    '  <ol>',
    '    <li><span class="badge-diff">★☆☆</span> 【入门热身】设一个 <code>Ψ = 8B</code>（<code>8 × 10⁹</code>）参数的稠密模型采用标准 BF16 + FP32 混合精度 AdamW 训练（静态状态 <code>16Ψ</code> 字节）。请逐项手算：（1）BF16 权重、BF16 梯度、FP32 主权重与优化器动量各自占多少 GB？（2）为什么单张 80 GB GPU 连静态状态都装不下？（3）如果在 <code>4</code> 张 80 GB GPU 上仅开启 <strong>ZeRO-1（切分优化器状态）</strong>，单卡静态显存能降到多少 GB？',
    '      <details><summary>展开参考解答</summary><p>(1) 逐项静态显存：· BF16 权重 <code>2Ψ = 16 GB</code>；· BF16 梯度 <code>2Ψ = 16 GB</code>；· FP32 主权重 + AdamW 一/二阶动量 <code>12Ψ = 96 GB</code>（其中主权重 <code>32 GB</code>、<code>m</code> <code>32 GB</code>、<code>v</code> <code>32 GB</code>），总计 <strong><code>128 GB</code></strong>。<br>(2) 仅静态状态 <code>128 GB</code> 就已超过单张 80 GB GPU 的全部 HBM 容量（尚不含前向激活值），因此单卡全参训练必 OOM（若只有单卡，需改用 <a class="cross-link" href="#b7">↗ B7 LoRA / QLoRA</a>）。<br>(3) 在 4 卡上开启 ZeRO-1 后，<code>96 GB</code> 的 FP32 主权重与优化器状态均匀切分到 4 张卡，每卡仅存 <code>96 / 4 = 24 GB</code>，叠加每卡完整保留的 <code>16 GB</code> 权重与 <code>16 GB</code> 梯度，单卡静态显存降至 <strong><code>16 + 16 + 24 = 56 GB</code></strong>，顺利放进 80 GB 显存并留出 <code>24 GB</code> 激活余量。</p></details>',
    '    </li>',
    '    <li><span class="badge-diff">★★☆</span> 保持 Llama-3 70B（<code>L=80, h=8192, a=64, TP=8, PP=8, b=1</code>）其他参数不变，仅把序列长度 <code>s</code> 从 <code>8,192</code> 翻倍到 <code>16,384</code>（<code>CP=1</code>，开启 SP）。在 <code>none</code> 与 <code>selective_attn</code> 两种模式下，Stage 0 峰值激活显存分别会变成多少 GB？为何二者膨胀倍数截然不同？',
    '      <details><summary>展开参考解答</summary><p><code>s</code> 翻倍后，基准单元 <code>sbh</code> 翻倍至 <code>134.22M</code>。在 <code>selective_attn</code> 下，系数仍为固定 <code>34/8 = 4.25</code>，故峰值激活线性翻倍至 <strong><code>45.63 GB</code>（<code>2×</code>）</strong>，仍在 80 GB 卡内可控；而在 <code>none</code> 模式下，注意力项 <code>5as/(ht)</code> 自身也随 <code>s</code> 翻倍至 <code>80.00</code>，总系数暴涨至 <code>84.25</code>，乘以翻倍的 <code>sbh</code> 后峰值激活飙升至 <strong><code>904.63 GB</code>（暴涨 <code>3.81×</code>，接近 <code>O(s²)</code>）</strong>！这正是长序列必须同时启用选择性注意力重算与 Context Parallelism 的数学原因。</p></details>',
    '    </li>',
    '    <li><span class="badge-diff">★★☆</span> 某集群部署 <code>W = 512</code> 张 80 GB H100 训练某 128 专家 MoE 模型，工程师设定 <code>TP = 4, PP = 8, DP = 16</code>，计划开启 <code>EP = 32</code>。请检查该拓扑是否满足 <code>expertDp</code> 守恒定律；如果改成 <code>TP = 1, PP = 8, DP = 64, EP = 64</code>，<code>expertDp</code> 又是多少？',
    '      <details><summary>展开参考解答</summary><p>首先核验总卡数 <code>TP × PP × DP = 4 × 8 × 16 = 512</code>。专家数据并行度 <code>expertDp = (DP × TP) / EP = (16 × 4) / 32 = 2</code>（恰好整除，说明每组 <code>EP = 32</code> 专家并行组在集群内复制了 <code>2</code> 份用于数据并行，拓扑合法）。改为 <code>TP = 1, PP = 8, DP = 64, EP = 64</code> 时，<code>expertDp = (64 × 1) / 64 = 1</code>（同样合法，每个 Pipeline Stage 的 64 张卡各自独占 <code>128 / 64 = 2</code> 个专家，且彻底免去了 <code>TP = 4</code> 的机内通信）。</p></details>',
    '    </li>',
    '    <li><span class="badge-diff">★★★</span> 在 <code>PP = 8, M = 16</code>（注意微批数减半为 16！）且 <code>F = 1, B_in = 1, W = 1</code> 下，分别计算 <code>1F1B</code>、<code>ZB1P</code> 与 <code>DualPipe</code> 的精确流水线气泡率。为何在全局批大小受限（小 <code>M</code>）场景下，<code>ZB1P / ZBV / DualPipe</code> 带来的 MFU 收益更加惊人？',
    '      <details><summary>展开参考解答</summary><p>有效计算量 <code>Useful = M × (F + B_tot) = 16 × 3 = 48.0</code>。各调度气泡时间不变：<code>1F1B</code> <code>T_bub = 21.0</code> → 气泡率 <code>21 / (48 + 21) = 30.43%</code>（近三分之一算力白烧！）；<code>ZB1P</code> <code>T_bub = 7.0</code> → <code>7 / 55 = 12.73%</code>；<code>DualPipe</code> <code>T_bub = 6.0</code> → <code>6 / 54 = 11.11%</code>；而 <code>ZBV</code> 依然保持 <strong><code>0.00%</code></strong>！因为总气泡时间与 <code>M</code> 无关而有效计算随 <code>M</code> 缩水，小 <code>M</code> 场景下消除气泡直接把吞吐拉升 <code>25%–43%</code>。</p></details>',
    '    </li>',
    '    <li><span class="badge-diff">★★☆</span> 某团队用 <code>TP = 8, PP = 4, CP = 8</code> 训练一个 <code>n_kv = 4</code> 的长上下文 GQA 模型（<code>s = 128K</code>），结果刚切入 CP 就发现通信带宽暴涨且报错。请指出违背了哪条约束，并给出无需改动模型头数的正确 CP 拓扑改造方案。',
    '      <details><summary>展开参考解答</summary><p>该团队误用了 DeepSpeed-Ulysses <code>CP = 8</code>，违背了硬约束 <code>CP ≤ n_kv = 4</code>（头数不够切分，被迫复制 KV 头发送），且 <code>TP = 8</code> 已占满单机 8 卡 NVLink，导致 Ulysses 的 <code>All-to-All</code> 溢出到慢速跨机 InfiniBand。正确方案：保持 <code>TP = 8</code> 在机内 NVLink，跨机 <code>CP = 8</code> 全部切换为 <strong>Zigzag Ring Attention</strong>（每层仅传递极紧凑的 <code>n_kv = 4</code> 路 KV 块，完全不受 <code>CP ≤ n_kv</code> 限制且通信与 FlashAttention 完全重叠）。</p></details>',
    '    </li>',
    '  </ol>',
    '</div>',

    '<h3 id="b2-refs">4. 参考文献</h3>',
    '<ol class="ref-list">',
    '  <li><span class="ref-venue">Apache-2.0 · 2026</span><strong>李博杰 (Bojie Li)</strong>：《深入理解 AI Infra：量化分析与系统设计》（数据搬移五问与并行通信建模），<a href="https://github.com/bojieli/ai-infra-book" target="_blank" rel="noopener noreferrer">github.com/bojieli/ai-infra-book</a> · <a href="https://bojieli.github.io/ai-infra-book/" target="_blank" rel="noopener noreferrer">在线版</a>（完整致谢见 <a href="#references">参考文献与原著致谢</a>）。</li>',
    '  <li><span class="ref-venue">MLSys 2023</span><strong>Selective Activation Recomputation &amp; Sequence Parallelism</strong>: Vijay Korthikanti et al. <em>Reducing Activation Recomputation in Large Transformer Models</em>. <a href="https://arxiv.org/abs/2205.05198" target="_blank" rel="noopener noreferrer">arXiv:2205.05198</a></li>',
    '  <li><span class="ref-venue">ICLR 2024 / Sea AI Lab</span><strong>Zero-Bubble Pipeline Parallelism (ZB1P / ZB2P / ZBV)</strong>: Penghui Qi et al. <em>Zero Bubble Pipeline Parallelism</em> (<a href="https://arxiv.org/abs/2401.10241" target="_blank" rel="noopener noreferrer">arXiv:2401.10241</a>) · Sea AI Lab <em>DualPipe &amp; ZBV Cut-in-Half Analysis</em> (<a href="https://sail.sea.com/blog/articles/63" target="_blank" rel="noopener noreferrer">sail.sea.com/blog/articles/63</a>).</li>',
    '  <li><span class="ref-venue">DeepSeek 2024–2025</span><strong>DeepSeek-V3 &amp; DualPipe / DualPipeV</strong>: DeepSeek-AI. <em>DeepSeek-V3 Technical Report</em> (<a href="https://arxiv.org/abs/2412.19437" target="_blank" rel="noopener noreferrer">arXiv:2412.19437</a>) · <em>DualPipe Open-Source Repo</em> (<a href="https://github.com/deepseek-ai/DualPipe" target="_blank" rel="noopener noreferrer">github.com/deepseek-ai/DualPipe</a>).</li>',
    '  <li><span class="ref-venue">PyTorch / Dec 2026</span><strong>PyTorch FSDP2, AutoParallel &amp; TorchTitan v0.5.0 (TitanRL)</strong>: PyTorch FSDP2 (<code>fully_shard</code> &amp; <code>DTensor</code>, <a href="https://docs.pytorch.org/docs/stable/distributed.fsdp.fully_shard.html" target="_blank" rel="noopener noreferrer">Official Docs</a>) · Kaijian Wang et al. (Meta PyTorch) <em>AutoParallel</em> (<a href="https://arxiv.org/abs/2611.08660" target="_blank" rel="noopener noreferrer">arXiv:2611.08660</a>, 2026-11) · PyTorch <em>TorchTitan v0.5.0</em> (Dec 2026, 零拷贝主机 Fused AdamW / KDA Ulysses CP / GraphPP / TitanRL, <a href="https://github.com/pytorch/torchtitan/releases" target="_blank" rel="noopener noreferrer">GitHub Releases</a>).</li>',
    '  <li><span class="ref-venue">NVIDIA Dec 2026</span><strong>NVIDIA Megatron Core v0.21.0</strong>: <em>Megatron-LM core_v0.21.0</em> (2026-12-17, <code>Megatron-FSDP v2</code> +10% / <code>GTP</code> / Dynamic CP / <code>MoonEP</code> / <code>Mixture-of-Kittens</code> / <code>DeepEP v2</code> / MXFP8 LM-Head, <a href="https://github.com/NVIDIA/Megatron-LM/releases" target="_blank" rel="noopener noreferrer">GitHub Releases</a>).</li>',
    '  <li><span class="ref-venue">Nov–Dec 2026</span><strong>Loop-PP &amp; Composable Exact Context Parallelism</strong>: Yunjia Xi et al. <em>A Pipeline-Parallel System for Depth-Recurrent Models (Loop-PP)</em> (<a href="https://arxiv.org/abs/2611.30581" target="_blank" rel="noopener noreferrer">arXiv:2611.30581</a>, 2026-11) · Honghao Ma &amp; Hengmao Zhang (Huawei) <em>Composable and Exact Context Parallelism for Million-Token LLM Training</em> (<a href="https://arxiv.org/abs/2612.28227" target="_blank" rel="noopener noreferrer">arXiv:2612.28227</a>, 2026-12).</li>',
    '  <li><span class="ref-venue">arXiv 2023</span><strong>Ring Attention</strong>: Hao Liu, Matei Zaharia &amp; Pieter Abbeel. <em>Ring Attention with Blockwise Transformers for Near-Infinite Context</em>. <a href="https://arxiv.org/abs/2310.01889" target="_blank" rel="noopener noreferrer">arXiv:2310.01889</a></li>',
    '  <li><span class="ref-venue">arXiv 2023</span><strong>DeepSpeed-Ulysses</strong>: Sam Ade Jacobs et al. <em>DeepSpeed Ulysses: System Optimizations for Enabling Training of Extreme Long Sequence Transformer Models</em>. <a href="https://arxiv.org/abs/2309.14509" target="_blank" rel="noopener noreferrer">arXiv:2309.14509</a></li>',
    '  <li><span class="ref-venue">arXiv 2024</span><strong>USP (Unified Sequence Parallelism)</strong>: Jiarui Fang &amp; Shangchun Zhao. <em>USP: A Unified Sequence Parallelism Approach for Long Context Generative AI</em>. <a href="https://arxiv.org/abs/2405.07719" target="_blank" rel="noopener noreferrer">arXiv:2405.07719</a></li>',
    '  <li><span class="ref-venue">DeepSeek / OSDI 2026</span><strong>DeepEP &amp; UCCL-EP</strong>: DeepSeek-AI <em>DeepEP</em> (<a href="https://github.com/deepseek-ai/DeepEP" target="_blank" rel="noopener noreferrer">github.com/deepseek-ai/DeepEP</a>); UC Berkeley <em>UCCL-Tran / UCCL-EP</em> (<a href="https://arxiv.org/abs/2504.17307" target="_blank" rel="noopener noreferrer">arXiv:2504.17307</a> · <a href="https://uccl-project.github.io/posts/uccl-ep/" target="_blank" rel="noopener noreferrer">uccl-project.github.io/posts/uccl-ep</a>).</li>',
    '  <li><span class="ref-venue">arXiv 2025</span><strong>NCCL &amp; 100k+ GPU Collectives</strong>: Zhiyi Hu et al. <em>Demystifying NCCL</em> (<a href="https://arxiv.org/abs/2507.04786" target="_blank" rel="noopener noreferrer">arXiv:2507.04786</a>) · <em>Collective Communication for 100k+ GPUs</em> (<a href="https://arxiv.org/abs/2510.20171" target="_blank" rel="noopener noreferrer">arXiv:2510.20171</a>).</li>',
    '  <li><span class="ref-venue">Meta 2024 / NSDI 2025 / 2022</span><strong>Meta Llama-3 4D Training, ByteCheckpoint &amp; Chinchilla</strong>: Meta AI <em>The Llama 3 Herd of Models</em> (<a href="https://arxiv.org/abs/2407.21783" target="_blank" rel="noopener noreferrer">arXiv:2407.21783</a>); Borui Wan et al. <em>ByteCheckpoint</em> (<a href="https://arxiv.org/abs/2407.20143" target="_blank" rel="noopener noreferrer">arXiv:2407.20143</a>); Hoffmann et al. <em>Chinchilla</em> (<a href="https://arxiv.org/abs/2203.15556" target="_blank" rel="noopener noreferrer">arXiv:2203.15556</a>).</li>',
    '</ol>'
  ].join('\n');

  /* ------------------------------------------------------------------------
     Chapter B3: 低精度数值、下一代优化器与大规模训练稳定性
     ------------------------------------------------------------------------ */
  var b3Html = [
    '<div class="reading-guide">',
    '  <p class="reading-guide-title">阅读指引 · 本章定位、前置知识与数值—容错双主线</p>',
    '  <p><strong>适用读者</strong>：大模型架构 / 预训练工程师、数值优化与 AI Infra 系统可靠性工程师。建议先熟悉 <a class="cross-link" href="#overview/hardware-table">↗ GPU Dense 算力表</a>、<a class="cross-link" href="#b1">↗ B1 MLA 解耦 RoPE 结构</a> 与 <a class="cross-link" href="#b2/zero-fsdp2">↗ B2 16Ψ/12Ψ 显存账本</a>。</p>',
    '  <ul>',
    '    <li><strong>核心主线</strong>：拆解现代万亿预训练的“提效双核”与“保命底盘”——硬件微缩放低精度训练（BF16 舍入物理、DeepSeek-V3 FP8 <code>1×128 / 128×128</code> + WGMMA 修复、Blackwell MXFP8 / NVFP4 随机舍入 + RHT）、下一代矩阵正交优化器（AdamW / SOAP → Muon / Kimi K2 MuonClip），以及万卡级 Loss Spike 四类根因取证与弹性容错栈。</li>',
    '    <li><strong>跨章联动</strong>：本章关于“数据毒丸 vs 静默硬件计算错误（SDC）”的取证边界与 <a class="cross-link" href="#a6">↗ A6 万卡集群可靠性与 Profiling</a> 互为表里；低精度后训练量化悬崖则与 <a class="cross-link" href="#b5">↗ B5 精度缩放定律</a> 呼应。</li>',
    '  </ul>',
    '</div>',

    '<div class="problem-opener">',
    '  <p class="problem-opener-label">OPENING ENGINEERING PUZZLE · 开篇三重数值与稳定性地雷</p>',
    '  <p><strong>地雷一（BF16 纯低精度更新的静默冻结）</strong>：某团队为了省下 FP32 主权重显存，尝试把全部参数直接存成 BF16 就地更新，结果模型在热身结束后损失纹丝不动。展开 IEEE-754 尾数位才恍然大悟：在 <code>w = 1.0</code> 附近，BF16 的最小可分辨步长 <code>ULP(1.0) = 2⁻⁷ = 0.0078125</code>，采用标准四舍六入五留双（RTNE）时，任何幅度 <strong><code>|Δw| &le; 3.90625 × 10⁻³</code></strong> 的更新都会直接舍入为精确的 <code>0</code>——在学习率 <code>η = 10⁻⁴</code> 下，所有绝对值小于等于 <strong><code>39.0625</code></strong> 的梯度全部人间蒸发！</p>',
    '  <p><strong>地雷二（Hopper FP8 WGMMA 的隐形 14-bit 尾数黑洞）</strong>：把主 GEMM 切到 Hopper FP8（Dense 峰值算力翻倍：H100 <code>1,979</code> vs <code>989.5 TFLOPS</code>）后，即使开启 NVIDIA Transformer Engine 延迟缩放，千亿模型跑过百亿 Token 损失依然偏离 BF16 基线超过 <code>1%</code>——DeepSeek 团队通过微内核探针揭开了鲜为人知的芯片硬件硬伤：Hopper <code>WGMMA</code> FP8 指令内部累加器的实际有效精度仅约 <strong><code>14-bit</code></strong>（比标准 FP32 <code>24-bit</code> 粗糙整整 <strong><code>1,024×</code></strong>）！</p>',
    '  <p><strong>地雷三（1 万亿参数 Muon 训练的 Attention Logit 核爆）</strong>：正交动量优化器 <strong>Muon</strong> 在百亿模型上跑出了近 <code>2×</code> 算力效率且把 2D 权重状态从 <code>16Ψ</code> 压到 <code>12Ψ</code>，可一旦放大到万亿规模，原本温顺的 Attention Logits 竟在无预兆下突然飙破 <strong><code>&gt; 1,000</code></strong> 引发梯度雪崩！DeepSeek-V3 的 <strong><code>1×128 / 128×128 + 每 N_C=128 元素 FP32 提升</code></strong>、NVIDIA Blackwell <strong>NVFP4（2D 块 + RHT + 随机舍入）</strong> 与 Kimi K2 的 <strong><code>MuonClip (QK-Clip τ=100)</code></strong>，是如何一颗接一颗精准排雷的？</p>',
    '</div>',

    '<h2 id="fp8-training">一、低精度预训练数值物理：BF16 死区、FP8 分块与 Blackwell NVFP4</h2>',
    '<p>从 Hopper 到 Blackwell，GPU 硅片演进的最强主旋律是把矩阵乘指令不断推向更低比特——严格按 <strong>Dense 稠密算力口径</strong>（严禁混入 2:4 稀疏宣传翻倍值！详见 <a class="cross-link" href="#overview/hardware-table">↗ 导读页硬件表</a>）：H100 的 FP8 为 <code>1,979 TFLOPS</code>（<code>2×</code> BF16 <code>989.5</code>）；HGX B200 的 FP8 达 <code>4,500 TFLOPS</code>（<code>2×</code> BF16 <code>2,250</code>），而 FP4 更进一步飙升至 <code>9,000 TFLOPS</code>（<code>4×</code> BF16）；GB200 的 FP8 达 <code>5,000 TFLOPS</code>、Dense FP4 达 <code>10,000 TFLOPS</code>；GB300 的 FP8 达 <code>5,000 TFLOPS</code>、Dense FP4 跃升至 <code>15,000 TFLOPS</code>（<code>20,000 T</code> 为 2:4 稀疏值）。但预训练的数值容错远比推理苛刻：单个优化步内前向激活（Fprop）、输入反向梯度（Dgrad）与权重反向梯度（Wgrad）跨越十余个数量级，且微小舍入偏差会在数百万步累加中发生系统性漂移。</p>',

    '<h3 id="b3-bf16-ulp">1. 浮点数值物理底线：BF16 ULP 死区与 FP32 主权重的不可替代性</h3>',
    '<p>IEEE-754 浮点数用 <code>1</code> 位符号、<code>E</code> 位指数与 <code>M</code> 位显式尾数编码实数。两个相邻可表示浮点数之间的物理间距称为 <strong>ULP（Unit in the Last Place）</strong>：在区间 <code>[2^e, 2^(e+1))</code> 内，<code>ULP(x) = 2^(e - M)</code>。对比训练最常用的 BF16（<code>1-8-7</code>）与 FP32（<code>1-8-23</code>），两者虽然拥有完全相同的 <code>8</code> 位指数（因此动态范围同为 <code>~10^±38</code>，不易像 FP16 那样上溢），但尾数宽度相差整整 <code>16</code> 比特——意味着分辨率相差 <strong><code>2¹⁶ = 65,536×</code></strong>！</p>',

    '<div class="formula-card">',
    '  <div class="formula-header">',
    '    <span>BF16 vs FP32 单位末位间距（ULP）与 RTNE 零更新死区精确边界</span>',
    '    <span class="formula-tag">FLOATING-POINT PHYSICS · B3</span>',
    '  </div>',
    '  <div class="formula-expr">' +
    '① BF16 (1-8-7) @ w = 1.0：  ULP_BF16(1.0) = 2⁻⁷ = 0.0078125\n' +
    '                            RTNE 吸收死区：|Δw| ≤ ULP/2 = 2⁻⁸ = 3.90625 × 10⁻³\n' +
    '                            当 η = 10⁻⁴ 时：所有 |g| ≤ 39.0625 全部舍入归零！（Swamping）\n' +
    '② FP32 (1-8-23) @ w = 1.0： ULP_FP32(1.0) = 2⁻²³ = 1.19209 × 10⁻⁷  （精细 65,536×）\n' +
    '                            RTNE 吸收死区：|Δw| ≤ 2⁻²⁴ = 5.96046 × 10⁻⁸  （保住 |g| ≥ 5.96×10⁻⁴）\n' +
    '③ IEEE-754 实测位验证：     bf16(1.0 + 0.00390625) == 1.0000000；bf16(1.0 + 0.00391) == 1.0078125' +
    '</div>',
    '  <dl class="formula-legend">',
    '    <div><dt>RTNE 吞噬效应</dt><dd>Round-to-Nearest-Even 是确定性向最近偶数网格对齐；当微小步长持续小于 <code>ULP/2</code> 时，即便累加一万步也会永远停在原地</dd></div>',
    '    <div><dt>两条破局出路</dt><dd>① 维护 <strong>FP32 主权重（Master Weights）</strong>做高精度累加（常规 <code>16Ψ/12Ψ</code> 方案）；② 对低精度权重或梯度施加无偏 <strong>随机舍入（Stochastic Rounding）</strong></dd></div>',
    '  </dl>',
    '  <p class="formula-intuition"><strong>数值第一性原理：</strong>混合精度训练之所以“前反向算 BF16/FP8、主权重与归约留 FP32”，根本不是工程保守，而是因为单步梯度乘以学习率通常落在 <code>10⁻⁵–10⁻⁴</code> 量级，恰好跌死在 BF16 的 <code>3.91 × 10⁻³</code> 死区正中央。</p>',
    '</div>',

    '<p><strong>为什么 BF16 淘汰了早期的 FP16 动态梯度缩放（Dynamic Loss Scaling），却依然无法摆脱 FP32 主权重？</strong> 对比三者的比特分配即可一清二楚：传统 <strong>FP16（<code>1-5-10</code>）</strong> 虽然拥有 <code>10</code> 位尾数（分辨率比 BF16 精细 <code>8×</code>），但其 <code>5</code> 位指数将最大有限值锁死在区区 <code>65,504</code>、最小正规数仅 <code>6.10 × 10⁻⁵</code>——反向梯度动辄跌入 <code>10⁻⁶</code> 下溢归零，迫使工程团队引入极其脆弱的 <code>GradScaler</code> 动态放缩因子（上溢就跳过整步并减半缩放，在大模型 MoE/长上下文中极易诱发步进抖动）。<strong>BF16（<code>1-8-7</code>）</strong> 毫不犹豫地从尾数砍掉 3 位补给指数，换来与 FP32 完全一致的 <code>~10^±38</code> 宽动态范围，一举终结了 <code>GradScaler</code> 的历史使命；然而尾数从 10 位缩到 7 位也带来了前文算出的 <code>3.90625 × 10⁻³</code> 吸收死区——不仅权重更新必须依托 FP32 主权重，连跨千张卡的 DP 梯度 <code>ReduceScatter</code> 与大内维累加也必须在 FP32 中完成，否则成百上千个微弱有效梯度会在逐次 BF16 加法中被彻底吞噬！</p>',

    '<h3 id="deepseek-fp8">2. FP8 E4M3 / E5M2、Delayed Scaling 滞后风险与 DeepSeek-V3 细粒度分块 + WGMMA 修复</h3>',
    '<p>把 GEMM 进一步压到 8 比特时，FP8 分化出两种互补编码：<strong><code>E4M3</code>（<code>1-4-3</code>，偏置 <code>7</code>，无 Inf 表示以多换一个有限码位）</strong> 尾数精度较高但最大有限值仅有 <strong><code>448.0</code></strong>（最小正规数 <code>2⁻⁶ = 0.015625</code>）；<strong><code>E5M2</code>（<code>1-5-2</code>，偏置 <code>15</code>）</strong> 范围极宽、最大有限值达 <strong><code>57,344.0</code></strong>（最小正规数 <code>2⁻¹⁴ = 6.10 × 10⁻⁵</code>），但尾数只剩区区 2 位。早期 <strong>NVIDIA Transformer Engine（TE）</strong> 配方采取“前向用 <code>E4M3</code>、反向梯度用 <code>E5M2</code> + 逐张量 <strong>Delayed Scaling（延迟缩放）</strong>”——拿历史若干步的绝对最大值 <code>amax</code> 窗口预测当前步的缩放因子，借此省去在线归约扫盘。</p>',
    '<p>然而在 600B+ 规模的 MoE 预训练上，传统 Delayed Scaling 暴露出两大致命伤：① <strong>历史滞后溢出</strong>：某个通道一旦突发离群激活尖峰，历史缩放因子来不及放大，整个张量瞬间截断饱和或下溢归零，逐张量共用同一缩放因子更会让单根超大离群通道把其余数千个正常通道全部压死在零附近；② <strong>Hopper WGMMA 硬件累加精度截断</strong>。<strong>DeepSeek-V3（<code>arXiv:2412.19437</code>）</strong> 与其开源内核库 <strong>DeepGEMM</strong> 用一套硬件感知的三联配方，首次在 671B 参数、14.8T tokens 上证明 FP8 预训练可以无损替代 BF16：</p>',
    '<ol>',
    '  <li><strong>全链路统一 <code>E4M3</code> + 在线细粒度分块缩放（Online Tilewise / Blockwise Scaling）</strong>：彻底放弃粗糙的 <code>E5M2</code> 与历史延迟缩放，Fprop、Dgrad、Wgrad 三路 GEMM 全部统一为更高尾数精度的 <code>E4M3</code>，并在片上 SRAM 写回 HBM 前<strong>在线实时计算</strong>超细粒度 FP32 缩放因子——<strong>激活张量按 <code>1 × 128</code> Tile 缩放</strong>（单 Token 每 128 个通道独立配 1 个 FP32 缩放因子，把离群激活严格关在 128 元素小笼子里，额外元数据开销仅 <code>32 / 128 = +0.25 bit/elem</code>，等效 <code>8.25 b = 1.03125 B</code>，仅增 <code>+3.125%</code>）；<strong>权重矩阵按 <code>128 × 128</code> Block 缩放</strong>（每 <code>16,384</code> 个元素共享 1 个 FP32 缩放因子，开销仅 <code>+0.002 bit/elem</code>，等效 <code>8.002 b = 1.00024 B</code>，几乎零成本 <code>+0.024%</code>）！</li>',
    '  <li><strong>修复 Hopper FP8 <code>WGMMA</code> ~14-bit 尾数累加陷阱</strong>：Hopper 架构的 FP8 Tensor Core 指令（<code>wgmma.mma_async</code>）虽然输出到名义上的 FP32 寄存器，但在内部多乘积右移对齐归约时只保留了约 <strong><code>14-bit</code> 有效尾数精度</strong>——相比标准 FP32 的 <code>24-bit</code> 有效尾数，每次内维归约粗糙了 <code>2¹⁰ = 1,024×</code>，沿 <code>K = 7,168</code> 大隐藏维连续累加会导致高达 <code>2%</code> 的相对误差！DeepSeek-V3 的修复手段极其硬核：每执行 4 条 <code>K = 32</code> 的 WGMMA 指令（即每累加满 <strong><code>N_C = 128</code></strong> 个 K 维元素），立刻把部分和从 Tensor Core 累加器搬到 <strong>CUDA Core 的真 FP32 寄存器</strong>中乘以两端的分块缩放因子并完成高精度累加，随后清零 WGMMA 累加器进入下一块！如此一来，既完美兼容 <code>1×128 / 128×128</code> 分块去量化，又彻底绕开了 14-bit 硬件缺陷，实测 671B 全程预训练相对 BF16 基线的相对损失偏差严格控制在 <strong><code>&lt; 0.25%</code></strong> 以内！</li>',
    '  <li><strong>严格的高精度保留边界与精度缩放定律警示</strong>：并非所有层都可塞进 FP8——<strong>Embedding 词表、LM Head 输出头、MoE 路由器门控、RMSNorm、Attention 核心矩阵乘</strong>以及全部主权重与优化器状态必须留在 BF16/FP32。同时需结合两代<strong>精度缩放定律</strong>审慎决策：① Tanishq Kumar 等人（ICLR 2025 <code>arXiv:2411.04330</code>）揭示模型越过训练（高 <code>D/N</code> 比值），权重信息熵越逼近比特容量上限，事后粗暴 4-bit PTQ 越容易跌落悬崖；② 2026 年 10 月的<strong>《Mixed Precision Scaling Laws for Quantized Pretraining》（<code>arXiv:2610.17637</code>）</strong>进一步分离量化对“模型容量”与“前反向持久优化误差”的影响（预测损失 MSE 比前人定律低至 <strong><code>11×</code></strong>），推翻旧缩放直觉地证明：在硬件算力预算扩大时，<strong>最优量化预训练精度反而随总算力上升而提高</strong>，需按层与前/反向精细配比。</li>',
    '</ol>',

    '<p>在 GPU 内存布局与内核执行层面，DeepSeek-V3 FP8 还解决了一个教科书级的<strong>三路 GEMM 转置量化一致性难题</strong>：在线性层 <code>Y = X Wᵀ</code> 的一次完整前反向迭代中，<strong>Fprop（<code>X Wᵀ</code>）</strong> 与 <strong>Dgrad（<code>dY W</code>）</strong> 均沿特征通道维归约，要求激活 <code>X</code> 与输出梯度 <code>dY</code> 按行 <code>1 × 128</code> 量化；然而 <strong>Wgrad（<code>dYᵀ X</code>）</strong> 必须沿 <strong>Token 维（批量 × 序列维）</strong> 归约！如果权重梯度直接拿按通道量化过的 <code>X</code> 去做转置，量化块方向与内积归约轴垂直，就无法在每 <code>N_C = 128</code> 步做统一标量尺度提升！如果先写回 BF16 到 HBM、反向再读出来按列 <code>128 × 1</code> 重做一次转置量化，又会徒增一整倍 HBM 带宽开销。DeepSeek-V3 的系统级破解法是编写<strong>融合转置量化内核（Fused Transpose-Quantize）</strong>：激活与梯度仍在片上 SRAM 时，直接一次性写出面向 Fprop/Dgrad 的行主序 <code>1 × 128</code> FP8 副本与面向 Wgrad 的列主序 <code>128 × 1</code> FP8 副本（同时将权重保持 <code>128 × 128</code> 对称 2D 分块，使 Fprop 与 Dgrad 共享同一份权重缩放表、免除任何权重重量化！），让 FP8 的理论带宽红利在端到端真实吞吐上得到 100% 兑现。</p>',

    '<h3 id="mxfp8-nvfp4">3. Blackwell / MI355X 时代前沿：OCP MXFP8、NVFP4 与 2026 第二代 FP4 预训练（Quartet II / 原生 MXFP4 / Full-Stack FP4）</h3>',
    '<p>到了 NVIDIA Blackwell（B200 / GB200 / GB300）与 AMD Instinct MI355X 架构，细粒度微缩放从软件手写 CUDA Core 提升正式下沉为 <strong>Tensor Core 原生硬件微缩放指令（<code>tcgen05</code>）</strong>，将低精度预训练推入 <strong>MXFP8</strong>、<strong>NVFP4</strong> 与 <strong>原生 MXFP4</strong> 多线演进时代：</p>',
    '<ul>',
    '  <li><strong>OCP MXFP8（<code>E4M3</code> + 每 <code>32</code> 元素 <code>1</code> 个 <code>E8M0</code> 2 的幂次缩放）</strong>：等效 <strong><code>8.25 bits/elem</code>（<code>1.03125 B</code>）</strong>，硬件自动在矩阵乘指令内完成 32 元素块的指数对齐与真 FP32 累加，彻底消除了 Hopper WGMMA 14-bit 历史包袱；2025 年 Cursor 工程团队已公开验证在 Blackwell 上基于定制 MXFP8 MoE 核取得 <strong><code>1.5×</code></strong> 端到端生产训练提速。</li>',
    '  <li><strong>NVIDIA NVFP4 预训练（<code>arXiv:2509.25149</code>，v1 Sep 2025 / v2 Mar 2026）与四大支柱</strong>：4-bit 浮点 <code>E2M1</code>（1 符号 + 2 指数 + 1 尾数）全部有限网格只有区区 <strong>15 个离散数值</strong> <code>±{0, 0.5, 1.0, 1.5, 2.0, 3.0, 4.0, 6.0}</code>！若仅用 32 元 2 次幂 <code>E8M0</code> 缩放（<strong>OCP MXFP4</strong>，<code>4.25 b = 0.53125 B/elem</code>），块内极值略超 2 次幂边界时动态浪费较大。<strong>NVFP4</strong> 采用<strong>两级微缩放</strong>——每 <strong><code>16</code> 元配 <code>1</code> 个带尾数的 <code>FP8 E4M3</code> 局部缩放因子</strong> + 整张张量共享 <code>1</code> 个 <code>FP32</code> 全局缩放因子，等效仅 <strong><code>4.50 bits/elem</code>（<code>0.56250 B/elem</code>）</strong>，局部动态匹配误差砍半。为使 12B 模型在 10T tokens 上稳定收拢至追平 FP8 基线，<code>arXiv:2509.25149</code> 确立四大工程支柱：<br>① <strong>权重 2D 分块缩放（<code>16 × 16</code> Block）</strong>保障前后向转置严格守恒 <code>Q(W)ᵀ ≡ Q(Wᵀ)</code>；<br>② <strong>对 Wgrad 施加随机 Hadamard 变换（RHT）</strong>：沿归约维左乘正交阵 <code>Q = H_d D_s</code>（<code>(Q dY)ᵀ(Q X) = dYᵀ X</code> 零代数偏差），以 <code>O(d log d)</code> 打散极端离群尖峰；<br>③ <strong>梯度与反向张量启用无偏随机舍入（SR）</strong>，消除 4-bit 网格确定性 RTNE 吸收死区；<br>④ <strong>选择性高精度保留</strong>：除 Embedding / LM Head / Norm / Attention 外，保留最前与最后约 <code>15%</code> 敏感层在 BF16/FP8（或在末期退火切回 BF16/FP8）。</li>',
    '  <li><strong>2026 第二代 FP4 预训练三连突破（原生 MXFP4、Quartet II 与 Full-Stack FP4）</strong>：<br>① <strong>MXFP4 原生预训练破局</strong>：NVIDIA <code>2509.25149v2</code>（2026 年 3 月）实测表明配 <code>d = 32</code> RHT 的 MXFP4 可稳定收敛（1T tokens 相对 BF16 误差 <code>2.5%</code> vs NVFP4 <code>1.5%</code>，多训 <strong><code>+36%</code></strong> tokens 即 <code>1.36T</code> 可追平 NVFP4）；随后 AMD 与宾夕法尼亚州立大学（<code>arXiv:2605.09825</code>，2026 年 5 月）首次在原生 FP4 硬件 <strong>AMD Instinct MI355X</strong> 上跑通 Llama-3.1-8B 全程 MXFP4 预训练（端到端比 FP8 快 <strong><code>9–10%</code></strong>、仅需 <strong><code>+8–9%</code></strong> tokens），并颠覆性揭示：<code>Wgrad</code> 量化才是失稳主因，且问题源于敏感梯度路径上的结构化微缩放误差而非“随机性不足”——用<strong>确定性 Hadamard 旋转</strong>即可稳定恢复收敛！<br>② <strong>Quartet II（<code>arXiv:2601.22813</code>，v2 Jun 2026）</strong>：提出专为微缩放 FP4 设计的无偏量化原语 <strong>MS-EDEN</strong>，相对传统 FP4 随机舍入（SR）将量化误差再砍 <strong><code>&gt; 2×</code></strong>，在 Blackwell 上实现相对 BF16 最高 <strong><code>4.2×</code></strong> 的线性层加速。<br>③ <strong>Full-Stack FP4（<code>arXiv:2607.04422</code>，v2 Aug 2026）</strong>：把 NVFP4 从线性投影推进至全栈——以 <code>LoRA-SVD</code> 在 BF16 保护极小关键子空间，并将 AdamW 动量存储（峰值显存降 <strong><code>37.9–42.5%</code></strong>）与 Root/Muon 优化器迭代（原生加速 <strong><code>2.50–2.83×</code></strong>）一并压入 NVFP4，在 3B / 64B tokens 预训练上相对 BF16 损失差仅 <strong><code>0.838%</code></strong>。</li>',
    '</ul>',

    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr>',
    '        <th scope="col">数值格式</th>',
    '        <th scope="col">位布局</th>',
    '        <th scope="col" class="num">最大有限值</th>',
    '        <th scope="col">分块缩放元数据</th>',
    '        <th scope="col" class="num">等效比特 /<br>字节</th>',
    '        <th scope="col">生产定位与关键工程要点</th>',
    '      </tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>FP8 <code>E4M3</code> (DS-V3)</strong></td><td><code>1-4-3</code> (无 Inf)</td><td class="num">448.0</td><td><code>1×128</code> 活 / <code>128×128</code> 权 FP32</td><td class="num">8.25 b (1.031 B) / 8.002 b</td><td>全链路 Fprop/Dgrad/Wgrad + 每 <code>N_C=128</code> FP32 提升</td></tr>',
    '      <tr><td>FP8 <code>E5M2</code> (旧 TE)</td><td><code>1-5-2</code></td><td class="num">57,344.0</td><td>逐张量 Delayed Scaling</td><td class="num">8.00 b (1.000 B)</td><td>历史 amax 滞后易受离群尖峰冲击，正被在线分块取代</td></tr>',
    '      <tr><td><strong>OCP MXFP8</strong></td><td><code>E4M3</code> + <code>E8M0</code></td><td class="num"><code>448×2¹²⁷</code></td><td>每 <code>32</code> 元配 1×<code>E8M0</code></td><td class="num"><strong>8.25 b (1.03125 B)</strong></td><td>Blackwell 原生硬件微缩放；MoE 训练实测 <code>1.5×</code> 加速</td></tr>',
    '      <tr><td><strong>NVIDIA NVFP4</strong></td><td><code>E2M1</code> + <code>E4M3</code></td><td class="num">6.0 (局部)</td><td>每 <code>16</code> 元 <code>E4M3</code> + 张量 FP32</td><td class="num"><strong>4.50 b (0.56250 B)</strong></td><td><code>16×16</code> 权块 + RHT + SR / Quartet II MS-EDEN (<code>4.2×</code>) + Full-Stack FP4</td></tr>',
    '      <tr><td><strong>OCP MXFP4</strong></td><td><code>E2M1</code> + <code>E8M0</code></td><td class="num">6.0 (局部)</td><td>每 <code>32</code> 元配 1×<code>E8M0</code></td><td class="num"><strong>4.25 b (0.53125 B)</strong></td><td>配 <code>d=32</code> 确定性 Hadamard 可原生稳训（MI355X 较 FP8 快 <code>9–10%</code>；同等质量较 NVFP4 需多 <code>~8–36%</code> tokens）</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',

    '<div class="formula-card">',
    '  <div class="formula-header">',
    '    <span>随机舍入（Stochastic Rounding）无偏期望、方差上界与 RHT 正交不变式</span>',
    '    <span class="formula-tag">STOCHASTIC ROUNDING &amp; RHT · B3</span>',
    '  </div>',
    '  <div class="formula-expr">' +
    '① 随机舍入定义（x ∈ [q_lo, q_hi], Δ = q_hi - q_lo, p = (x - q_lo) / Δ）：\n' +
    '   SR(x) = q_hi  (以概率 p)   |   q_lo  (以概率 1 - p)\n' +
    '② 严格无偏性：  E[SR(x)]   = q_hi · p + q_lo · (1 - p) = q_lo + Δ · ((x - q_lo)/Δ) = x   (零偏差!)\n' +
    '③ 方差紧上界：  Var(SR(x)) = Δ² · p · (1 - p) = (x - q_lo)(q_hi - x) ≤ Δ² / 4          (p = 0.5 取等)\n' +
    '④ RHT 矩阵不变：设 Q = H_d D_s (QᵀQ = I)，沿归约维左乘：(Q dY)ᵀ (Q X) = dYᵀ (Qᵀ Q) X = dYᵀ X' +
    '</div>',
    '  <dl class="formula-legend">',
    '    <div><dt>无偏累加意义</dt><dd>即使单步 <code>Δw &ll; ULP/2</code>，经 <code>T</code> 步累加的期望仍精确等于 <code>T · Δw</code>，方差仅以 <code>O(√T)</code> 增长而非 <code>O(T)</code> 吞噬</dd></div>',
    '    <div><dt>Q = H_d D_s</dt><dd>随机 <code>±1</code> 符号对角阵 <code>D_s</code> 与归一化 Walsh-Hadamard 正交阵 <code>H_d</code> 的乘积，沿 Wgrad 归约维作用实现零代数偏差打散离群尖峰</dd></div>',
    '  </dl>',
    '  <p class="formula-intuition"><strong>数学直觉：</strong>RTNE 在 4-bit/BF16 网格上把微小信号系统性地“截死为零”（确定性偏差随步数线性放大）；随机舍入用零均值随机抖动换取统计无偏，让海量微步在期望意义下忠实穿透粗糙的离散网格。</p>',
    '</div>',

    '<figure class="diagram-figure">',
    '  <div class="diagram-scroll">',
    '    <svg class="tech-diagram" viewBox="0 0 760 412" role="img" aria-label="图 B3-1：DeepSeek-V3 Hopper FP8 细粒度分块与 WGMMA 每 128 步 FP32 提升 对比 Blackwell NVFP4 2D 块、RHT 与随机舍入管线图">',
    '      <defs>',
    '        <marker id="b3-f1-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-ink)" />',
    '        </marker>',
    '        <marker id="b3-f1-dash" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-line)" />',
    '        </marker>',
    '      </defs>',
    '      <rect x="0" y="0" width="760" height="412" rx="6" fill="var(--diag-bg)" />',
    '      <text x="380" y="28" text-anchor="middle" fill="var(--diag-ink)" font-size="15" font-weight="700">低精度预训练双代管线：Hopper DeepSeek-V3 FP8 vs Blackwell NVFP4</text>',

    '      <rect x="18" y="48" width="724" height="156" rx="8" fill="var(--diag-slate)" stroke="var(--diag-slate-stroke)" stroke-width="1.4" />',
    '      <text x="380" y="72" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="700">代际一 · Hopper DeepSeek-V3 FP8（全链路 E4M3 + WGMMA 14-bit 修复，误差 &lt; 0.25%）</text>',

    '      <rect x="34" y="88" width="176" height="98" rx="6" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.5" />',
    '      <text x="122" y="114" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">在线细粒度块量化</text>',
    '      <text x="122" y="138" text-anchor="middle" fill="var(--diag-ink)" font-size="13">激活 1×128 (+0.25 b)</text>',
    '      <text x="122" y="160" text-anchor="middle" fill="var(--diag-ink)" font-size="13">权重 128×128 (+0.002 b)</text>',
    '      <text x="122" y="180" text-anchor="middle" fill="var(--diag-ink)" font-size="13">弃 Delayed Scaling</text>',

    '      <rect x="236" y="88" width="224" height="98" rx="6" fill="var(--diag-coral)" stroke="var(--diag-coral-stroke)" stroke-width="1.5" />',
    '      <text x="348" y="114" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">Hopper WGMMA 4×(K=32)</text>',
    '      <text x="348" y="138" text-anchor="middle" fill="var(--diag-ink)" font-size="13">内部累加仅 ~14-bit 尾数</text>',
    '      <text x="348" y="160" text-anchor="middle" fill="var(--diag-ink)" font-size="13">严控每次仅累 N_C = 128 元</text>',
    '      <text x="348" y="180" text-anchor="middle" fill="var(--diag-ink)" font-size="13">防大 K 维累积截断漂移</text>',

    '      <rect x="486" y="88" width="240" height="98" rx="6" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.6" />',
    '      <text x="606" y="114" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">CUDA Core 真 FP32 提升</text>',
    '      <text x="606" y="138" text-anchor="middle" fill="var(--diag-ink)" font-size="13">乘两端 FP32 Tile Scale</text>',
    '      <text x="606" y="160" text-anchor="middle" fill="var(--diag-ink)" font-size="13">累加进 24-bit 尾数寄存器</text>',
    '      <text x="606" y="180" text-anchor="middle" fill="var(--diag-ink)" font-size="13">Emb/Head/Gate/Attn 留高精度</text>',

    '      <line x1="210" y1="137" x2="232" y2="137" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#b3-f1-arrow)" />',
    '      <line x1="460" y1="137" x2="482" y2="137" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#b3-f1-arrow)" />',

    '      <rect x="18" y="220" width="724" height="158" rx="8" fill="var(--diag-slate)" stroke="var(--diag-slate-stroke)" stroke-width="1.4" />',
    '      <text x="380" y="244" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="700">代际二 · Blackwell NVFP4 预训练（0.5625 B/元 · 硬件原生微缩放 + 四大稳态支柱）</text>',

    '      <rect x="34" y="260" width="166" height="100" rx="6" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.5" />',
    '      <text x="117" y="286" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">① Wgrad RHT 旋转</text>',
    '      <text x="117" y="310" text-anchor="middle" fill="var(--diag-ink)" font-size="13">正交矩阵 D_s H_d</text>',
    '      <text x="117" y="332" text-anchor="middle" fill="var(--diag-ink)" font-size="13">打散离群梯度尖峰</text>',
    '      <text x="117" y="352" text-anchor="middle" fill="var(--diag-ink)" font-size="13">HᵀH = I 零代数偏差</text>',

    '      <rect x="218" y="260" width="166" height="100" rx="6" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.5" />',
    '      <text x="301" y="286" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">② 两级 16 元缩放</text>',
    '      <text x="301" y="310" text-anchor="middle" fill="var(--diag-ink)" font-size="13">16 元 E4M3 + FP32</text>',
    '      <text x="301" y="332" text-anchor="middle" fill="var(--diag-ink)" font-size="13">权重 16×16 2D 对称</text>',
    '      <text x="301" y="352" text-anchor="middle" fill="var(--diag-ink)" font-size="13">Q(W)ᵀ ≡ Q(Wᵀ) 守恒</text>',

    '      <rect x="402" y="260" width="156" height="100" rx="6" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.6" />',
    '      <text x="480" y="286" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">③ 无偏随机舍入</text>',
    '      <text x="480" y="310" text-anchor="middle" fill="var(--diag-ink)" font-size="13">E[SR(x)] = x 零偏</text>',
    '      <text x="480" y="332" text-anchor="middle" fill="var(--diag-ink)" font-size="13">Var ≤ Δ² / 4</text>',
    '      <text x="480" y="352" text-anchor="middle" fill="var(--diag-ink)" font-size="13">破除 E2M1 吸收死区</text>',

    '      <rect x="576" y="260" width="150" height="100" rx="6" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.5" />',
    '      <text x="651" y="286" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">④ 硬件 tcgen05</text>',
    '      <text x="651" y="310" text-anchor="middle" fill="var(--diag-ink)" font-size="13">真 FP32 硬件累加</text>',
    '      <text x="651" y="332" text-anchor="middle" fill="var(--diag-ink)" font-size="13">末 15% 层保高精度</text>',
    '      <text x="651" y="352" text-anchor="middle" fill="var(--diag-ink)" font-size="13">4× BF16 稠密峰值</text>',

    '      <line x1="200" y1="310" x2="214" y2="310" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#b3-f1-arrow)" />',
    '      <line x1="384" y1="310" x2="398" y2="310" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#b3-f1-arrow)" />',
    '      <line x1="558" y1="310" x2="572" y2="310" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#b3-f1-arrow)" />',

    '      <text x="380" y="400" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="13">核心趋势：缩放粒度从逐张量 → 1×128 (FP8) → 1×32 (MXFP8) → 1×16 两级 (NVFP4)，极微元数据换倍增算力</text>',
    '    </svg>',
    '  </div>',
    '  <figcaption class="diagram-caption">图 B3-1：低精度预训练从 Hopper 软件 CUDA Core 提升（DeepSeek-V3 FP8）演进至 Blackwell 硬件微缩放（MXFP8 / NVFP4 + RHT + 随机舍入）。</figcaption>',
    '</figure>',

    '<details class="optional-deep deep-derivation">',
    '  <summary>随机舍入 1,000 步数值对照实验与方差上界完整证明（BF16 RTNE 1.0000 vs SR 1.0938）</summary>',
    '  <div class="optional-deep-body">',
    '    <p>设连续待量化实数 <code>x ∈ [q_lo, q_hi]</code>，局部网格步长 <code>Δ = q_hi - q_lo</code>，向上取整概率 <code>p = (x - q_lo) / Δ ∈ [0, 1]</code>。定义随机变量 <code>Z = SR(x) - q_lo ∈ {0, Δ}</code>，则 <code>Z / Δ ~ Bernoulli(p)</code>：</p>',
    '    <ul>',
    '      <li><strong>期望无偏</strong>：<code>E[SR(x)] = q_lo + Δ · E[Z/Δ] = q_lo + Δ · p = q_lo + (x - q_lo) = x</code>。无论网格间距 <code>Δ</code> 多么粗糙，单步舍入误差 <code>ε = SR(x) - x</code> 的数学期望严格等于 <code>0</code>。</li>',
    '      <li><strong>紧方差上界</strong>：<code>Var(SR(x)) = Δ² · Var(Bernoulli(p)) = Δ² p(1 - p)</code>。由基本不等式 <code>p(1 - p) = 1/4 - (p - 1/2)² &le; 1/4</code>，得精确上界 <strong><code>Var(SR(x)) &le; Δ² / 4</code></strong>（仅在中点 <code>p = 0.5</code> 取等）。</li>',
    '      <li><strong>1,000 步 BF16 累加实证</strong>：令初值 <code>w_0 = 1.0</code>，连续执行 <code>1,000</code> 步微小更新 <code>Δw = +10⁻⁴</code>（精确解析终值 <strong><code>1.100000</code></strong>）。每步 <code>Δw = 10⁻⁴</code> 远小于 BF16 死区阈值 <code>3.90625 × 10⁻³</code>：确定性 <strong>RTNE</strong> 连续一千步全部向下吸死，最终停在 <strong><code>1.000000</code>（100% 梯度更新彻底丢失！）</strong>；而 <strong>BF16 随机舍入</strong> 每步以概率 <code>p = 10⁻⁴ / 0.0078125 = 1.28%</code> 向上跳升 1 个 ULP，1,000 步后稳定落在 <strong><code>1.093750</code></strong>——距离精确值 <code>1.100000</code> 误差不到 <code>1</code> 个 BF16 ULP（<code>0.0078125</code>）！</li>',
    '    </ul>',
    '  </div>',
    '</details>',

    '<h2 id="muon-muonclip">二、下一代优化器动力学：AdamW 变体、SOAP、Muon 与 MuonClip</h2>',
    '<p>在长达八年的大模型时代里，<strong>AdamW</strong> 几乎垄断了全部基座预训练。它的成功源于对每个标量参数独立追踪一阶动量 <code>m_t</code> 与二阶方差 <code>v_t</code>（即对角预处理矩阵），把不同量级的梯度拉回统一更新步长。但对角预处理存在两个根本局限：第一，忽略了 2D 权重矩阵内部行与列之间的耦合曲率结构（条件数高达数十至数百倍）；第二，为每个参数保存 <code>m_t + v_t</code> 耗费了整整 <code>8Ψ</code> 额外显存。</p>',

    '<h3 id="b3-adamw-soap">1. 优化器演进谱系：AdamW（β₂ 窗口动力学）、Adafactor、8-bit Adam、Shampoo 与 SOAP</h3>',
    '<p>在全面理解 Muon 之前，先沿“降显存”与“逼近二阶曲率”两条轴线梳理经典 AdamW 及其改进家族：</p>',
    '<ul>',
    '  <li><strong>AdamW <code>β₂</code> 窗口动力学（为何大模型弃用 <code>0.999</code> 改用 <code>0.95</code>？）</strong>：指数移动平均 <code>v_t = β₂ v_(t-1) + (1 - β₂) g_t²</code> 的等效历史时间常数是 <code>τ = 1 / (1 - β₂)</code>（半衰期 <code>ln(2) / (-ln β₂)</code>）。PyTorch 默认 <code>β₂ = 0.999</code> 对应长达 <strong><code>1,000</code> 步</strong>的历史窗口（半衰期 <code>692.8</code> 步）——当预训练遭遇偶发数据毒丸或路由尖峰导致 <code>g_t</code> 暴涨时，过老的 <code>v_t</code> 来不及把分母抬高，致使瞬间步长 <code>m_t / √v_t</code> 失控击穿损失！因此 Llama-3、DeepSeek-V3 等大模型一致收紧至 <strong><code>β₁ = 0.9, β₂ = 0.95</code></strong>（等效窗口仅 <strong><code>20</code> 步</strong>，半衰期 <strong><code>13.5</code> 步</strong>），以极快响应速度压制梯度突变。</li>',
    '  <li><strong>显存压缩派（Adafactor 与 8-bit Adam）</strong>：<strong>Adafactor</strong>（Shazeer &amp; Stern, ICML 2018）用行均值与列均值的秩一外积近似 2D 二阶矩矩阵 <code>v_t</code>，把优化器状态从 <code>O(mn)</code> 降至 <code>O(m+n)</code>，但在超大规模下收敛稳定性常略逊于全状态 AdamW；<strong>8-bit Adam</strong>（Dettmers et al., ICLR 2022）将 <code>m_t, v_t</code> 按 <code>2,048</code> 元素分块做非线性动态量化，可省约 <code>75%</code> 优化器显存，多见于单机微调与显存紧缺的开源训练。</li>',
    '  <li><strong>Kronecker 二阶预处理派（Shampoo 与 SOAP，<code>arXiv:2409.11321</code>）</strong>：<strong>Shampoo</strong>（Gupta et al., ICML 2018）对 2D 梯度矩阵 <code>G ∈ R^(m×n)</code> 分别维护左协方差 <code>L_t = Σ G Gᵀ</code> 与右协方差 <code>R_t = Σ Gᵀ G</code>，以 <code>L_t^(-1/4) G R_t^(-1/4)</code> 实现低成本全矩阵二阶预处理；但频繁求矩阵负四次方根易受数值噪声干扰且对超参敏感。Nikhil Vyas 等人提出的 <strong>SOAP（Shampoo + Adam in the Eigenbasis，<code>arXiv:2409.11321</code>）</strong> 证明了一个惊人的等价性：当只保留 Shampoo 左右预条件矩阵的特征向量正交基 <code>Q_L, Q_R</code> 并将梯度旋转进该特征基 <code>G\' = Q_Lᵀ G Q_R</code> 后，直接在特征基内运行标准 <strong>Adam</strong>，即可兼得二阶曲率收敛速度与 Adam 的极端超参鲁棒性，比 AdamW 节省 <code>35%–40%</code> 迭代步数（不过仍需存储 <code>L_t, R_t</code> 协方差矩阵，状态开销大于 AdamW）。</li>',
    '</ul>',

    '<h3 id="muon-ns">2. Muon（torch.optim.Muon）：5 步五次 Newton-Schulz、Moonlight RMS 对齐与 12Ψ 状态革命</h3>',
    '<p><strong>Muon（MomentUm Orthogonalized by Newton-Schulz，现已进入 PyTorch 2.9+ 原生 <code>torch.optim.Muon</code>）</strong> 与 <strong>Moonlight（<code>arXiv:2502.16982</code>）</strong> 提出了比 SOAP 更轻、更猛的几何视角：不要耗费显存维护二阶协方差矩阵，直接把 2D 动量矩阵 <code>B_t = μ B_(t-1) + G_t</code> 投影到最近的<strong>半正交矩阵（即极分解因子 <code>U Vᵀ</code>，把全部非零奇异值拉平到 <code>1</code>！）</strong>——在数学上，这恰好等价于在<strong>谱范数（Spectral Norm）约束下的最速下降</strong>！</p>',
    '<p>直接对数千个 <code>7168 × 18432</code> 大矩阵做精确 SVD 耗时不可接受；Muon 的神来之笔是只用 <strong>5 步 BF16 五次 Newton-Schulz（NS）矩阵多项式迭代</strong> 在 Tensor Core 上极速逼近极分解因子 <code>O_t ≈ U Vᵀ</code>：先做 Frobenius 归一化 <code>X_0 = B_t / (‖B_t‖_F + ε)</code> 把所有奇异值压进 <code>(0, 1]</code>，再连续执行 5 次 <code>X_(k+1) = a X_k + (b A_k + c A_k²) X_k</code>（<code>A_k = X_k X_kᵀ</code>，最优经验系数 <strong><code>a = 3.4445, b = -4.7750, c = 2.0315</code></strong>）。为什么 5 步纯矩阵乘就能奇迹般拉平奇异值？考察原点导数 <code>φ\'(0) = a = 3.4445</code>，连续复合 5 次带来高达 <strong><code>3.4445⁵ = 484.9×</code></strong> 的小奇异值放大率！经独立 Jacobi SVD 数值实证（<code>64 × 64</code> 随机高斯动量矩阵）：归一化后输入奇异值横跨 <strong><code>[0.0042, 0.2391]</code>（条件数 <code>κ = 56.9×</code>）</strong>，仅仅 5 步 NS 迭代后全部 64 个奇异值瞬间收束进 <strong><code>[0.6820, 1.2022]</code>（中位数 <code>0.8578</code>，条件数 <code>κ</code> 暴降 <code>32×</code> 至 <code>1.76×</code>！）</strong>——把淹没在噪声里的弱特征方向一口气抬到与主方向同等权重！</p>',
    '<p>而把 Muon 从小型学术实验推向 16B–1T 旗舰工业预训练的临门一脚，来自 <strong>Moonlight（<code>arXiv:2502.16982</code>）</strong> 与 <strong>GLM-4.5（<code>arXiv:2508.06471</code>）</strong> 解决的三项工程难题：</p>',
    '<ol>',
    '  <li><strong>AdamW 兼容的 RMS 尺度对齐因子 <code>0.2 · √max(A, B)</code></strong>：一个 <code>A × B</code> 半正交矩阵 <code>O_t</code> 满足 <code>‖O_t‖_F² = min(A, B)</code>，因此其元素均方根 <code>RMS(O_t) = √(min(A,B) / (A·B)) = 1 / √max(A, B)</code>——它会随矩阵宽高比剧烈变化（比如 <code>64×64</code> 实测 <code>0.11030</code>，<code>64×128</code> 跌到 <code>0.07753</code>），导致每个模块被迫单独调学习率！Moonlight 给更新量乘上 <strong><code>0.2 · √max(A, B)</code></strong> 后，不同形状矩阵的有效更新 RMS 全部精准锁定在 <strong><code>0.175–0.177 ≈ 0.2</code></strong>（精确匹配 AdamW 稳态更新 RMS），实现了<strong>直接复用成熟 AdamW 学习率与 Weight Decay 配方</strong>的零痛迁移，并在等算力对比中交出约 <strong><code>~2×</code> 训练算力效率</strong>的惊艳成绩！</li>',
    '  <li><strong>分布式 DP 分片 Newton-Schulz（&lt; 1% 算力开销）与 <code>12Ψ</code> 显存红利</strong>：Muon 彻底省去二阶矩 <code>v_t</code>，把 2D 权重状态从 <code>16Ψ</code> 降至 <strong><code>12Ψ</code></strong>（Llama-3 70B 混合部署实省 <strong><code>24.25%</code></strong>，Embedding / LM Head / 1D RMSNorm 保持 AdamW）。在 ZeRO-1 / FSDP2 集群中，不同 2D 权重矩阵均匀分配给各 DP Rank 并行执行各自负责矩阵的 5 步 BF16 NS 迭代，再经一次权重 AllGather 同步——在大批大小下，NS 额外 FLOPs 占整步总算力不足 <strong><code>1%</code></strong>！</li>',
    '  <li><strong>2025–2026 Post-Muon 三代加速与收敛升级（Polar Express / NorMuon / Dion3）</strong>：<br>① <strong>Polar Express（<code>arXiv:2505.16932</code>）</strong>：用可证明极小极大最优的逐迭代奇次多项式（收敛界 <code>δ ≤ (1 - ℓ²)^(3^K)</code>）替代原版 Muon 固定经验系数 <code>(3.4445, -4.7750, 2.0315)</code>，在更少迭代内精确压平奇异值谱。<br>② <strong>NorMuon（<code>arXiv:2510.05491</code>）</strong>：在极分解正交化后叠加几乎零额外开销的逐神经元（逐行）自适应二阶矩归一化，兼取正交谱平衡与 Adam 式逐通道尺度稳定。<br>③ <strong>Dion3（<code>arXiv:2608.11612</code>，Microsoft / Dao-AILab）</strong>：面向分布式分片场景做全栈提速——改在更小的对称 Gram 矩阵上执行 <strong>Gram Newton-Schulz（GNS）</strong>（在 FP16 第 2 次迭代后重启以防止 BF16 发散），叠加仅算上三角的对称 <strong>CuTe DSL</strong> 核、通信 Megabatching 与带误差反馈的分段行抽样正交化，将优化器单步耗时最高压缩 <strong><code>6×</code></strong>，且在 3B–14B 规模下验证损失持平或优于 Muon / NorMuon！</li>',
    '</ol>',

    '<div class="callout callout-warn" id="b3-muon-small-block-bf16">',
    '  <p class="callout-title">2026-12 高危数值陷阱 · Muon 小块矩阵 BF16 Newton-Schulz 静默发散（<code>arXiv:2612.08388</code>）</p>',
    '  <p>Wang / Brunswic / Sengupta（2026-12-04，<code>arXiv:2612.08388</code>）揭示了一个极具欺骗性的 Muon 工程盲区：当对<strong>小维度块矩阵</strong>（例如逐头切分的注意力投影或超细粒度 MoE 窄专家权重）在 <strong>BF16</strong> 下运行五次 Newton-Schulz 迭代时，8 组预注册实验中有高达 <strong><code>6/8</code></strong> 出现数值发散——更危险的是，<strong>其中一半发散运行的训练 Loss 表面完全正常（被 QK-Norm 强行遮蔽）</strong>，却悄然毁掉了下游泛化与架构搜索结论！彻底根治仅需将 NS 迭代切至 <strong><code>FP16</code></strong>（10 位尾数替代 BF16 7 位尾数）或放宽谱收敛边界（实测失败率立刻从 <code>6/8</code> 归零至 <strong><code>0/8</code></strong>）；此外需注意，改回整块大矩阵（Whole-Matrix Muon）虽可避开逐头注意力小块，但<strong>无法修复天然较窄的细粒度 MoE 专家矩阵</strong>。</p>',
    '</div>',

    '<details class="optional-deep deep-derivation">',
    '  <summary>Muon 谱范数最速下降的变分推导 与 QKV / SwiGLU 拼接矩阵拆分铁律</summary>',
    '  <div class="optional-deep-body">',
    '    <p>为什么“把动量矩阵 <code>B_t</code> 的所有奇异值全部压平成 <code>1</code>”在理论上对应最优矩阵更新步？考察带<strong>谱范数球约束 <code>‖ΔW‖_2 &le; η</code></strong>（最大奇异值不超过 <code>η</code>）的一阶最速下降问题：<code>min_{‖ΔW‖_2 ≤ η} ⟨B_t, ΔW⟩</code>。将 <code>B_t</code> 做奇异值分解 <code>B_t = U Σ Vᵀ</code>，利用迹的循环不变性与冯·诺依曼迹不等式：</p>',
    '    <div class="math-block">',
    '      <div>⟨B_t, ΔW⟩ = tr(V Σ Uᵀ ΔW) = tr(Σ · (Uᵀ ΔW V)) &ge; -η · Σ_i σ_i(B_t) = -η · ‖B_t‖_*</div>',
    '      <div>当且仅当 Uᵀ ΔW V = -η I  ⇔  ΔW* = -η · U Vᵀ = -η · msign(B_t) 时取到严格全局最小值！</div>',
    '      <div class="math-note">与欧几里得 L2 球约束得到普通梯度下降（<code>ΔW ∝ -B_t</code>）、L∞ 立方体约束得到符号下降 SignSGD / Adam（<code>ΔW ∝ -sign(B_t)</code>）形成完美几何对应：<strong>Muon 正是矩阵空间的谱范数 SignSGD</strong>！</div>',
    '    </div>',
    '    <p><strong>生产工程极易踩中的拼接矩阵陷阱（Split QKV / Gate-Up）</strong>：Megatron-LM 与 HuggingFace 为了提高 GEMM 融合效率，习惯把 <code>W_Q, W_K, W_V</code> 沿输出维拼成一块 <code>[3d, d]</code> 权重，把 SwiGLU 的 <code>W_gate, W_up</code> 拼成 <code>[2 d_ff, d]</code>。如果直接对拼接后的 <code>[W_Q; W_K; W_V]</code> 整体执行 5 步 Newton-Schulz，就会强迫原本语义完全独立的 Query 空间、Key 空间与 Value 空间彼此正交化，直接干扰注意力匹配与价值读取并削弱 Muon 收敛收益！因此 Moonlight 与 Kimi K2 生产实现必须在进入 <code>newton_schulz_quintic_5</code> 前把 <code>Q / K / V</code> 与 <code>Gate / Up</code> 逻辑切分为独立 2D 子矩阵各自正交化，算完更新量后再原地写回融合缓冲。</p>',
    '  </div>',
    '</details>',

    '<h3 id="muonclip-qkclip">3. Kimi K2 MuonClip（QK-Clip τ = 100）：万亿规模 MLA 零 Loss Spike 闭环</h3>',
    '<p>然而，当月之暗面把 Moonlight 的 Muon 推向 <strong>1.04 万亿参数、384 专家的 Kimi K2 MoE（<code>arXiv:2507.20534</code>）</strong> 时，正交更新的高效性竟成了双刃剑：因为 Muon 强行抬升全部奇异值方向，某些注意力头的 <code>W_Q</code> 与 <code>W_K</code> 奇异值产生隐式共振，导致最大注意力得分 <code>S_max^h = max (q_t^h · (k_s^h)ᵀ / √d_h)</code> 在训练中期突然飙破 <strong><code>&gt; 1,000</code></strong>，引发不可逆的 Softmax 饱和与 Loss Spike！如果硬加 QK-Norm，又与 MLA 权重吸收路径存在额外架构改造耦合。</p>',
    '<p><strong>Kimi K2 MuonClip</strong> 给出了外科手术级的事后控制原语 <strong><code>QK-Clip（阈值 τ = 100）</code></strong>：在每步优化器更新完毕后，检查各个注意力头 <code>h</code> 在当前批次实测到的最大注意力分数 <code>S_max^h</code>。只有当 <code>S_max^h &gt; τ</code> 时，才对该异常头的 Q/K 权重做精确收缩，且<strong>完美适配 DeepSeek MLA 的共享解耦 RoPE 结构</strong>！</p>',
    '<p>以单个失控头 <strong><code>S_max^h = 400</code>（超过阈值 <code>τ = 100</code> 整整 4 倍）</strong> 为例核算 MLA 的<strong>对称 / 非对称精确切分</strong>：</p>',
    '<ul>',
    '  <li><strong>独立内容（NoPE）支路——对称平方根缩放</strong>：每个头拥有独立的 <code>W_h^{UQ}</code> 与 <code>W_h^{UK}</code>，两者各乘以 <strong><code>γ_sym = √(τ / S_max^h) = √(100 / 400) = 0.5000</code></strong>，乘积恰好将内容点积缩小 <code>0.5² = 0.25×</code>。</li>',
    '  <li><strong>共享解耦 RoPE 支路——非对称单边缩放（核心精髓！）</strong>：在 MLA 架构中（见 <a class="cross-link" href="#b1/mla">↗ B1 MLA</a>），64 维 RoPE 键矩阵 <code>W^{KR}</code> 是<strong>全部 128 个头跨头共享</strong>的！如果盲目也把 <code>W^{KR}</code> 乘以 <code>0.5</code>，就会误伤其余 127 个完全健康的注意力头！因此 MuonClip 对共享 <code>W^{KR}</code> 保持 <strong><code>× 1.0000</code> 纹丝不动</strong>，而把全部缩放比例 <strong><code>γ_asym = τ / S_max^h = 100 / 400 = 0.2500</code></strong> 单独施加在该失控头私有的 <code>W_h^{QR}</code> 上！</li>',
    '  <li><strong>效果与退火收拢</strong>：缩放后该头最大 Logit 精确回落至 <code>400 × 0.25 = 100.0 = τ</code>，且训练前期触发数千步后注意力头自然进入良态区，中后期 <code>QK-Clip</code> 触发率自动衰减归零——最终 Kimi K2 在 <strong>1.04T 参数、15.5T tokens</strong> 的全程预训练中交出了史无前例的 <strong>零 Loss Spike（Zero Loss Spike）</strong> 传奇曲线！</li>',
    '</ul>',

    '<details class="optional-deep deep-spec">',
    '  <summary>分布式 ZeRO-1 / FSDP2 下 Muon Newton-Schulz 与 QK-Clip 的跨卡通信编排规格</summary>',
    '  <div class="optional-deep-body">',
    '    <p>很多团队在准备上线 <strong>Muon + QK-Clip</strong> 时最担心两件事：“每步多算 5 次大矩阵乘会不会拖慢训练？”“跨卡统计每个头的 <code>S_max^h</code> 会不会引入昂贵的全局同步？”核验实际通信与算力字节账后就能彻底打消顾虑：</p>',
    '    <ul>',
    '      <li><strong>DP 分片 Newton-Schulz 零额外动量通信</strong>：如果像朴素实现那样先把切碎的 2D 权重梯度 <code>AllGather</code> 到每张 DP 卡都重复跑一遍 5 步 NS，不仅算力白烧 <code>DP</code> 倍，还会额外吃掉显存。标准生产实现（Moonlight / Kimi K2）采用 <strong>矩阵级归属分片（Parameter-Level Assignment）</strong>：将整层所有 2D 权重按大小均匀指派给不同 DP Rank 托管，梯度 <code>ReduceScatter</code> 完成后，每张卡仅对归属自己的完整 2D 动量矩阵在本地独立执行 5 步 BF16 NS 与权重更新，最后经原有的 <strong>1 次 BF16 权重 <code>AllGather</code></strong> 同步至全 DP 组——<strong>相比 ZeRO-1 AdamW 严格零新增跨机通信字节</strong>，而 5 步 NS 的总计算量在全局批大小 <code>GBS ≥ 4M</code> tokens 时不足整步前反向 FLOPs 的 <strong><code>0.8%</code></strong>！</li>',
    '      <li><strong><code>QK-Clip</code> 极微全局最大 Logit 归约（&lt; 20 μs）</strong>：在前向 FlashAttention 内核中顺手记录本地微批内每层每头的最大注意力分数张量 <code>S_local_max ∈ R^(L_stage × H)</code>（例如 <code>61 × 128 = 7,808</code> 个 FP32 标量，仅 <strong><code>31.2 KB</code></strong>！）。步末跨 DP+CP 组做一次 <code>AllReduce(MAX)</code> 耗时不到 <strong><code>20 微秒</code></strong>，随后各卡独立原地执行 <code>apply_mla_qk_clip</code>，完全不阻塞任何通信流水线。</li>',
    '    </ul>',
    '  </div>',
    '</details>',

    '<div class="formula-card">',
    '  <div class="formula-header">',
    '    <span>Muon 5 步五次 Newton-Schulz、Moonlight RMS 对齐与 Kimi K2 QK-Clip（MLA 切分）</span>',
    '    <span class="formula-tag">MUON &amp; MUONCLIP · B3</span>',
    '  </div>',
    '  <div class="formula-expr">' +
    '① 5 步 quintic NS：  X_0 = B_t / (‖B_t‖_F + ε),   X_{k+1} = 3.4445 X_k + (-4.7750 A_k + 2.0315 A_k²) X_k\n' +
    '② Moonlight 对齐：   W_{t+1} = (1 - η·λ) W_t - η · [ 0.2 · √max(A, B) ] · O_t   （RMS 锁定 ~0.176 ≈ 0.2）\n' +
    '③ QK-Clip 触发：     若 S_max^h &gt; τ (= 100)，记 η_h = τ / S_max^h：\n' +
    '   • 对称独立支路：  W_h^{UQ} ← √η_h · W_h^{UQ},   W_h^{UK} ← √η_h · W_h^{UK}   (S_max=400 → ×0.50)\n' +
    '   • 非对称共享 RoPE：W_h^{QR} ← η_h · W_h^{QR},    W^{KR}   ← 1.0 · W^{KR}       (S_max=400 → ×0.25 / ×1.0)' +
    '</div>',
    '  <dl class="formula-legend">',
    '    <div><dt>A_k = X_k X_kᵀ</dt><dd>若 <code>rows &gt; cols</code> 则先转置保持小方阵乘法以省 FLOPs；5 步 BF16 GEMM 即可把条件数从 <code>56.9×</code> 压到 <code>1.76×</code></dd></div>',
    '    <div><dt>无损收敛特性</dt><dd><code>QK-Clip</code> 仅作用于异常超限的少数头、不改前向网络结构，中后期自然零触发，零干扰最终收敛精度</dd></div>',
    '  </dl>',
    '  <p class="formula-intuition"><strong>优化器范式转移：</strong>AdamW 用逐标量方差拉平每个参数的步长；Muon 用 5 步矩阵多项式拉平整个权重矩阵的奇异值谱；MuonClip 则在谱正交的高速公路旁装上精准的按头 Logit 护栏，彻底驯服万亿规模正交优化。</p>',
    '</div>',

    '<div class="compare-grid">',
    '  <div class="compare-col" data-tone="info">',
    '    <p class="compare-col-title">标量/二阶系：AdamW (β₂=0.95) &amp; SOAP</p>',
    '    <ul>',
    '      <li><strong>AdamW</strong>：<code>16Ψ</code> 状态，极度通用（适用 1D/Embedding/2D），但对角预处理忽略矩阵耦合曲率。</li>',
    '      <li><strong>SOAP</strong>：在 Shampoo 特征基中跑 Adam，省 <code>35%–40%</code> 步数且超参稳健，但需额外维护左右协方差矩阵，显存与特征分解开销高于 Muon。</li>',
    '    </ul>',
    '  </div>',
    '  <div class="compare-col" data-tone="ok">',
    '    <p class="compare-col-title">谱正交系：Muon + Moonlight + MuonClip</p>',
    '    <ul>',
    '      <li><strong>2D 权重专属</strong>：仅需 <code>12Ψ</code> 状态（比 AdamW 省 <code>25%</code>），DP 分片 5 步 BF16 NS 计算开销 <code>&lt; 1%</code>，算力效率约 <code>~2×</code>。</li>',
    '      <li><strong>万亿稳态闭环</strong>：1D/Embedding 保留 AdamW，2D 权重用 Moonlight <code>0.2·√max(A,B)</code> + Kimi K2 <code>QK-Clip (τ=100)</code> 根治 Logit 爆炸。</li>',
    '    </ul>',
    '  </div>',
    '</div>',

    '<figure class="diagram-figure">',
    '  <div class="diagram-scroll">',
    '    <svg class="tech-diagram" viewBox="0 0 760 400" role="img" aria-label="图 B3-2：Muon 5 步五次 Newton-Schulz 奇异值压缩收敛与 Kimi K2 MuonClip QK-Clip MLA 非对称稳定闭环图">',
    '      <defs>',
    '        <marker id="b3-f2-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-ink)" />',
    '        </marker>',
    '        <marker id="b3-f2-dash" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-line)" />',
    '        </marker>',
    '      </defs>',
    '      <rect x="0" y="0" width="760" height="400" rx="6" fill="var(--diag-bg)" />',
    '      <text x="380" y="28" text-anchor="middle" fill="var(--diag-ink)" font-size="15" font-weight="700">Muon 5 步 Newton-Schulz 谱压缩 与 Kimi K2 QK-Clip (τ=100) 闭环</text>',

    '      <rect x="18" y="48" width="350" height="314" rx="8" fill="var(--diag-slate)" stroke="var(--diag-slate-stroke)" stroke-width="1.4" />',
    '      <text x="193" y="72" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="700">① Muon 5 步 NS 奇异值拉平（64×64 实测）</text>',

    '      <rect x="34" y="88" width="318" height="62" rx="6" fill="var(--diag-coral)" stroke="var(--diag-coral-stroke)" stroke-width="1.4" />',
    '      <text x="193" y="114" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">输入动量 X_0 = B_t / ‖B_t‖_F</text>',
    '      <text x="193" y="136" text-anchor="middle" fill="var(--diag-ink)" font-size="13">σ ∈ [0.0042, 0.2391] · 条件数 κ = 56.9×</text>',

    '      <rect x="34" y="170" width="318" height="72" rx="6" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.5" />',
    '      <text x="193" y="196" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">5 步五次多项式迭代 (BF16 GEMM)</text>',
    '      <text x="193" y="218" text-anchor="middle" fill="var(--diag-ink)" font-size="13">a=3.4445, b=-4.7750, c=2.0315</text>',
    '      <text x="193" y="236" text-anchor="middle" fill="var(--diag-ink)" font-size="13">原点斜率 3.4445⁵ = 484.9× 抬升弱特征</text>',

    '      <rect x="34" y="262" width="318" height="84" rx="6" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.6" />',
    '      <text x="193" y="288" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">输出近正交 O_t + Moonlight 缩放</text>',
    '      <text x="193" y="310" text-anchor="middle" fill="var(--diag-ink)" font-size="13">σ ∈ [0.6820, 1.2022] · κ 降至 1.76×</text>',
    '      <text x="193" y="332" text-anchor="middle" fill="var(--diag-ink)" font-size="13">乘 0.2·√max(A,B) → RMS ≈ 0.176 (12Ψ)</text>',

    '      <line x1="193" y1="150" x2="193" y2="166" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#b3-f2-arrow)" />',
    '      <line x1="193" y1="242" x2="193" y2="258" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#b3-f2-arrow)" />',

    '      <rect x="392" y="48" width="350" height="314" rx="8" fill="var(--diag-slate)" stroke="var(--diag-slate-stroke)" stroke-width="1.4" />',
    '      <text x="567" y="72" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="700">② Kimi K2 QK-Clip MLA 非对称保护 (τ=100)</text>',

    '      <rect x="408" y="88" width="318" height="58" rx="6" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.5" />',
    '      <text x="567" y="112" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">监控单头最大得分 S_max^h（如 400 &gt; 100）</text>',
    '      <text x="567" y="134" text-anchor="middle" fill="var(--diag-ink)" font-size="13">计算缩放因子 η_h = τ / S_max^h = 0.25</text>',

    '      <rect x="408" y="166" width="152" height="96" rx="6" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.5" />',
    '      <text x="484" y="189" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">独立内容 NoPE</text>',
    '      <text x="484" y="211" text-anchor="middle" fill="var(--diag-ink)" font-size="13">W_h^UQ × √η = 0.50</text>',
    '      <text x="484" y="233" text-anchor="middle" fill="var(--diag-ink)" font-size="13">W_h^UK × √η = 0.50</text>',
    '      <text x="484" y="254" text-anchor="middle" fill="var(--diag-ink)" font-size="13">对称各半收缩</text>',

    '      <rect x="574" y="166" width="152" height="96" rx="6" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.6" />',
    '      <text x="650" y="189" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">共享解耦 RoPE</text>',
    '      <text x="650" y="211" text-anchor="middle" fill="var(--diag-ink)" font-size="13">W_h^QR × η = 0.25</text>',
    '      <text x="650" y="233" text-anchor="middle" fill="var(--diag-ink)" font-size="13">共享 W^KR × 1.00</text>',
    '      <text x="650" y="254" text-anchor="middle" fill="var(--diag-ink)" font-size="13">零误伤另 127 头</text>',

    '      <rect x="408" y="282" width="318" height="64" rx="6" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.6" />',
    '      <text x="567" y="308" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">新峰值严格回落至 100.0 = τ</text>',
    '      <text x="567" y="330" text-anchor="middle" fill="var(--diag-ink)" font-size="13">1.04T MoE · 15.5T tokens 全程零 Loss Spike</text>',

    '      <line x1="484" y1="146" x2="484" y2="162" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#b3-f2-arrow)" />',
    '      <line x1="650" y1="146" x2="650" y2="162" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#b3-f2-arrow)" />',
    '      <line x1="484" y1="262" x2="484" y2="278" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#b3-f2-arrow)" />',
    '      <line x1="650" y1="262" x2="650" y2="278" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#b3-f2-arrow)" />',

    '      <text x="380" y="388" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="13">工程要点：1D/Embedding/LM Head 保留 AdamW，2D 矩阵启用 Muon + QK-Clip 组成万亿稳态最优组合</text>',
    '    </svg>',
    '  </div>',
    '  <figcaption class="diagram-caption">图 B3-2：左为 Muon 5 步五次 Newton-Schulz 将 64×64 动量条件数从 56.9× 压至 1.76×，右为 Kimi K2 QK-Clip 针对 MLA 共享 RoPE 的非对称保护闭环。</figcaption>',
    '</figure>',

    '<h2 id="training-stability">三、Loss Spike 四类根因取证与大规模容错系统栈</h2>',
    '<p>在百万美元级的万卡预训练任务中，“把模型跑起来”只占 20% 精力，真正决定成败的 80% 战场在于：<strong>突发 Loss Spike 时如何在半小时内准确切中根因，以及在集群每三小时挂一张卡的物理常态下如何保住 <code>&gt; 95%</code> 的有效训练时间（ETTR / Goodput）</strong>。</p>',

    '<h3 id="loss-spike-triage">1. Loss Spike 四类根因指纹与精确机理</h3>',
    '<p>把工业界千卡万亿训练中出现过的所有 Loss Spike 归类复盘，99% 的突发发散都可以用以下四级取证链精准锁定，切忌盲目调低学习率或随意重启掩盖病灶：</p>',

    '<ol class="step-timeline">',
    '  <li class="step-item">',
    '    <div class="step-head"><span class="step-num">01</span><span class="step-title">根因一：Attention Logit 爆炸与 Softmax 熵坍缩</span><span class="step-badge">指纹：单头 max_logit &gt; 200–1,000</span></div>',
    '    <div class="step-body">个别注意力头 <code>W_Q, W_K</code> 谱范数协同漂移，使 Softmax 概率退化为 one-hot 脉冲并切断梯度回流。<strong>治理三选一</strong>：架构期加 <strong>QK-Norm</strong> 或 <strong>Logit Soft-Capping（<code>t = 50</code>）</strong>；高阶正交优化器下直接挂载 Kimi K2 <strong><code>QK-Clip (τ = 100)</code></strong>，无需修改模型结构。</div>',
    '  </li>',
    '  <li class="step-item">',
    '    <div class="step-head"><span class="step-num">02</span><span class="step-title">根因二：输出词表 Logits 与 MoE 路由器的 Z 漂移（Output &amp; Router z-loss）</span><span class="step-badge">指纹：log Z 漂移至 30–80</span></div>',
    '    <div class="step-body">交叉熵损失对所有 Logits 同时加常数 <code>c</code> 完全不变，导致最终输出配分函数 <code>log Z = log Σ exp(z_i)</code> 在 BF16/FP8 下缓慢漂移到极大值引发数值下溢。<strong>PaLM Output z-loss（Chowdhery et al., 2022）</strong>与 MoE <strong>Router z-loss</strong> 追加极轻量二次正则 <code>L_z = c_z (log Z)²</code>（典型 <code>c_z = 10⁻⁴</code>），其精确梯度为 <strong><code>∂L_z / ∂z_i = 2 c_z (log Z) · p_i</code></strong>：正常态 <code>log Z = 2</code> 时梯度仅 <code>0.0004 p_i</code> 几乎零干扰；一旦失控漂移至 <code>log Z = 50</code>，梯度瞬间拉大 25 倍至 <strong><code>0.0100 p_i</code></strong> 把高概率 Logits 强力拉回原点！</div>',
    '  </li>',
    '  <li class="step-item">',
    '    <div class="step-head"><span class="step-num">03</span><span class="step-title">根因三：异常梯度尖峰、Adam β₂ 陈旧滞后与数据毒丸微批</span><span class="step-badge">指纹：grad_norm 突跳 &gt; 10× EMA</span></div>',
    '    <div class="step-body">若使用 <code>β₂ = 0.999</code>（1,000 步陈旧窗口），单批损坏样本（如 128K 纯重复乱码或极低频异常 Unicode 序列）就会在二阶矩来不及响应前炸毁权重。<strong>标准防线</strong>：① 固定 <code>β₂ = 0.95</code>（20 步响应）；② 强制执行全局 <code>clip_grad_norm_(1.0)</code>；③ 部署 <strong>Loss / Grad-Norm EMA 熔断器</strong>，当单步梯度范数突破移动均值 <code>5×–10×</code> 或出现 <code>NaN/Inf</code> 时直接跳过该微批更新，并将该批次样本 ID 落盘送入数据清洗黑名单。</div>',
    '  </li>',
    '  <li class="step-item">',
    '    <div class="step-head"><span class="step-num">04</span><span class="step-title">根因四：BF16 舍入死区停滞 与 硬件静默计算错误（SDC）</span><span class="step-badge">指纹：换机确定性回放无法复现</span></div>',
    '    <div class="step-body">纯 BF16 权重或低精度梯度归约在退火低 LR 阶段容易陷入 <code>ULP/2</code> 舍入停滞（必须保证 FP32 主权重与 FP32 梯度归约或随机舍入）；而若同一组固定样本在同一批节点上触发尖峰、换另一组健康节点以确定性内核回放却完全平稳，则铁证指向 <strong>GPU 静默数据损坏（SDC，<code>arXiv:2502.12340</code> / <code>arXiv:2605.04213</code>）</strong>——需立即隔离故障卡并交由 <a class="cross-link" href="#a6">↗ A6 硬件排障与黄金 GEMM 探针</a> 处置！</div>',
    '  </li>',
    '</ol>',

    '<h3 id="fault-tolerance">2. 万卡容错系统栈与 Young-Daly / Straggler 定量模型</h3>',
    '<p>根据 Meta 公开的 <strong>Llama-3 405B 16,384×H100 54 天真实生产故障报告（<code>arXiv:2407.21783</code>）</strong>，集群在 54 天内共遭遇 <strong><code>419</code> 次非计划中断</strong>（约 78% 源自 GPU HBM ECC / NVLink / 网卡等硬件故障）——精确折算得集群平均无故障时间仅 <strong><code>MTBF_cluster = 54 × 1,440 / 419 = 185.58 min ≈ 186 min</code>（每 <code>3.09</code> 小时必挂一次！）</strong>，对应单卡物理 MTBF 约 <strong><code>2,111.5 GPU-days</code></strong>。与此同时，在全同步集合通信下，只要 <code>N</code> 张卡中有任意 <code>1</code> 张发生短暂降频或网络微抖动（单卡掉队概率 <code>p</code>），整套集群都必须空等这名 <strong>Straggler（掉队者）</strong>，其步级触发概率由阶次统计公式 <code>1 - (1 - p)^N</code> 统治！</p>',

    '<div class="formula-card">',
    '  <div class="formula-header">',
    '    <span>Young-Daly 最优快照周期方程 与 万卡 Straggler 掉队者阶次统计</span>',
    '    <span class="formula-tag">FAULT TOLERANCE MATH · B3</span>',
    '  </div>',
    '  <div class="formula-expr">' +
    '① Young-Daly 最优快照周期： T_opt = √(2 · C_ckpt · MTBF_cluster)\n' +
    '② 理论最小算力浪费率：     W_min = √(2 · C_ckpt / MTBF_cluster)\n' +
    '   • 同步 PFS (C=5.0 min, MTBF=185.58m)：T_opt = 43.08 min  →  浪费高达 23.21%（近 1/4 集群烧废!）\n' +
    '   • 异步快照 (C=0.2 min = 12s)：        T_opt =  8.62 min  →  浪费骤降至 4.64%（开销直降 5.0×!）\n' +
    '③ 万卡掉队概率 P(≥1 慢卡)： P_straggler = 1 - (1 - p)^N\n' +
    '   • p = 10⁻⁴：N = 1,024 →  9.73%   |   N = 16,384 → 80.57%（超八成迭代步都在等最慢那张卡!）\n' +
    '   • p = 10⁻³：N = 1,024 → 64.10%   |   N = 16,384 → 100.00%（每步必现掉队者）' +
    '</div>',
    '  <dl class="formula-legend">',
    '    <div><dt>C_ckpt</dt><dd>每次打快照造成 GPU 停摆的有效阻塞时间；异步快照仅阻塞 <code>GPU → Host 锁页内存</code> 拷贝几秒至十余秒</dd></div>',
    '    <div><dt>双重杠杆</dt><dd>把 <code>C_ckpt</code> 从 <code>5 min</code> 压到 <code>12 s</code> 带来 <code>25×</code> 加速，代入平方根直接砍掉 <code>5.0×</code> 集群有效算力损耗</dd></div>',
    '  </dl>',
    '  <p class="formula-intuition"><strong>系统可靠性法则：</strong>在 16,384 卡规模下，“企图靠挑出永不坏的硬件”在统计上已不可能；唯一解是通过异步内存快照把 <code>C_ckpt</code> 压到十秒级、把恢复从分钟级 PFS 拉回秒级 RDMA，并在副本级引入弹性接管。</p>',
    '</div>',

    '<p>围绕“快存、快查、快恢复、抗掉队”四大目标，2024–2026 年的工业界容错体系已经形成四层清晰的标准组件栈：</p>',
    '<ul>',
    '  <li><strong>异步并行无关快照：ByteCheckpoint（NSDI 2025，<code>arXiv:2407.20143</code>）与 PyTorch DCP</strong>：传统 Megatron Checkpoint 把每个 Rank 的局部张量死绑在特定 <code>(TP, PP, DP)</code> 文件名下，一旦换拓扑扩容或坏卡缩容就必须运行耗时数小时的离线重分片脚本。<strong>ByteCheckpoint</strong> 与 PyTorch <code>torch.distributed.checkpoint</code>（DCP）引入了<strong>并行态无关的逻辑张量元数据表示 <code>(FQN, global_offset, length)</code></strong>——每个参数切片只记录自身在完整逻辑权重中的全局坐标，配合“GPU 瞬时拷贝至 Host 锁页内存 + 后台零拷贝流水落盘”与自动在线 <strong>Online Resharding</strong>，支持在任意新拓扑下秒级无损加载恢复。</li>',
    '  <li><strong>内存级邻居 RDMA 热恢复：Gemini（Wang et al., SOSP 2023）</strong>：将每次检查点同时冗余镜像到拓扑相邻节点的 CPU 内存中，一旦某节点 GPU/主机宕机，替换节点直接通过高速 RDMA 从邻居节点主机内存拉取完整模型与优化器状态，绕开拥塞的远端并行文件系统（PFS），实测故障恢复速度比传统磁盘/对象存储快 <strong><code>&gt; 13×</code></strong>！</li>',
    '  <li><strong>秒级故障精确定位与隔离：ByteRobust（<code>arXiv:2509.16293</code>，Sept 2025）</strong>：在万卡训练卡死（NCCL Hang）时，传统人工翻看一万份日志定位慢卡或坏链路往往耗去 <code>15–40</code> 分钟；ByteRobust 利用带外心跳、通信拓扑图诊断与轻量算子探针自动将故障精确隔离至单卡/单光模块级别，并在秒级完成节点摘除与热备拉起。</li>',
    '  <li><strong>副本级弹性容错：PyTorch TorchFT（<code>github.com/meta-pytorch/torchft</code>）</strong>：面对单副本故障导致全局一万张卡同时停摆重连的放大效应，TorchFT 将大集群拆分为多个独立容错的 <strong>HSDP / LocalSGD / DiLoCo 副本组</strong>，由轻量级 <strong>Lighthouse 协调服务</strong> 监控各副本健康度——单台机器故障只需踢出对应小副本而不阻断其余 95% 正常副本继续训练，坏节点修好后直接通过副本间 Quorum 权重同步热插拔归队！</li>',
    '</ul>',

    '<p>在把上述四层组件装配到真实万卡作业调度器时，还必须处理好两条极易引发“次生雪崩”的系统耦合问题：<strong>① 异步快照与训练集合通信的带宽隔离</strong>——即使把模型和优化器张量瞬时拷贝到了主机锁页内存（Pinned Host RAM），如果后台落盘线程不加限速地通过与 InfiniBand 共享 PCIe Root Complex 的通道猛刷并行文件系统，或占用与 NCCL 同一张 RDMA 网卡的队列，就会直接制造人为的跨机 Straggler 掉队抖动！成熟集群（如 ByteCheckpoint 生产部署）将快照刷盘严格绑定在独立存储网卡（Storage NIC / Frontend Ethernet）并对后台 I/O 施加令牌桶限速，同时通过 <code>pending_future.result()</code> 背压门控确保内存中至多同时驻留 1 份未落盘快照。<strong>② NCCL 挂死诊断与弱同步（DiLoCo / LocalSGD）爆炸半径收束</strong>——开启 PyTorch <code>TORCH_NCCL_TRACE_BUFFER_SIZE=2000</code> 保留环状 Flight Recorder 通信轨迹，一旦某张卡因为光模块丢包触发超时，ByteRobust 与调度器可在数秒内从环状轨迹中抓出唯一未发包的罪魁 Rank；而对于跨越多个数据中心或低稳定性算力池的训练，TorchFT 支持 <strong>LocalSGD / DiLoCo</strong>（各副本独立跑 <code>H = 50–500</code> 步内循环后再做一次外层伪梯度动量平均），将单次通信同步频率砍掉两个数量级，把单卡故障爆炸半径严格封锁在单个副本组内部。</p>',

    '<figure class="diagram-figure">',
    '  <div class="diagram-scroll">',
    '    <svg class="tech-diagram" viewBox="0 0 760 404" role="img" aria-label="图 B3-3：Loss Spike 确定性二分排障流与三级大规模训练弹性容错恢复架构图">',
    '      <defs>',
    '        <marker id="b3-f3-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-ink)" />',
    '        </marker>',
    '        <marker id="b3-f3-dash" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-line)" />',
    '        </marker>',
    '      </defs>',
    '      <rect x="0" y="0" width="760" height="404" rx="6" fill="var(--diag-bg)" />',
    '      <text x="380" y="28" text-anchor="middle" fill="var(--diag-ink)" font-size="15" font-weight="700">Loss Spike 根因分诊流 与 万卡三级弹性容错恢复架构</text>',

    '      <rect x="18" y="48" width="348" height="316" rx="8" fill="var(--diag-slate)" stroke="var(--diag-slate-stroke)" stroke-width="1.4" />',
    '      <text x="192" y="72" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="700">① Loss Spike 快速取证决策树</text>',

    '      <rect x="34" y="88" width="316" height="44" rx="5" fill="var(--diag-coral)" stroke="var(--diag-coral-stroke)" stroke-width="1.5" />',
    '      <text x="192" y="115" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">捕获尖峰：Loss / grad_norm &gt; 5× EMA</text>',

    '      <rect x="34" y="150" width="150" height="70" rx="5" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.5" />',
    '      <text x="109" y="172" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">Logit / log Z 飙升</text>',
    '      <text x="109" y="192" text-anchor="middle" fill="var(--diag-ink)" font-size="13">QK-Clip(τ=100)</text>',
    '      <text x="109" y="212" text-anchor="middle" fill="var(--diag-ink)" font-size="13">z-loss 10⁻⁴ 护栏</text>',

    '      <rect x="200" y="150" width="150" height="70" rx="5" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.5" />',
    '      <text x="275" y="172" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">换健康节点重放</text>',
    '      <text x="275" y="192" text-anchor="middle" fill="var(--diag-ink)" font-size="13">确定性二分核验</text>',
    '      <text x="275" y="212" text-anchor="middle" fill="var(--diag-ink)" font-size="13">剥离软/硬根因</text>',

    '      <rect x="34" y="240" width="150" height="106" rx="5" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.5" />',
    '      <text x="109" y="266" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">可复现 → 数据/数值</text>',
    '      <text x="109" y="290" text-anchor="middle" fill="var(--diag-ink)" font-size="13">• 剔除毒丸微批</text>',
    '      <text x="109" y="312" text-anchor="middle" fill="var(--diag-ink)" font-size="13">• 紧 β₂=0.95</text>',
    '      <text x="109" y="334" text-anchor="middle" fill="var(--diag-ink)" font-size="13">• 查 FP8/SR 舍入</text>',

    '      <rect x="200" y="240" width="150" height="106" rx="5" fill="var(--diag-coral)" stroke="var(--diag-coral-stroke)" stroke-width="1.5" />',
    '      <text x="275" y="266" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">不可复现 → 硬件 SDC</text>',
    '      <text x="275" y="290" text-anchor="middle" fill="var(--diag-ink)" font-size="13">• 跑黄金 GEMM 探针</text>',
    '      <text x="275" y="312" text-anchor="middle" fill="var(--diag-ink)" font-size="13">• 剔除静默坏卡</text>',
    '      <text x="275" y="334" text-anchor="middle" fill="var(--diag-ink)" font-size="13">• 回滚最近快照</text>',

    '      <line x1="109" y1="132" x2="109" y2="146" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#b3-f3-arrow)" />',
    '      <line x1="275" y1="132" x2="275" y2="146" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#b3-f3-arrow)" />',
    '      <line x1="250" y1="220" x2="134" y2="238" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#b3-f3-arrow)" />',
    '      <line x1="275" y1="220" x2="275" y2="236" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#b3-f3-arrow)" />',

    '      <rect x="384" y="48" width="358" height="316" rx="8" fill="var(--diag-slate)" stroke="var(--diag-slate-stroke)" stroke-width="1.4" />',
    '      <text x="563" y="72" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="700">② 万卡三级弹性容错恢复体系 (ETTR &gt; 95%)</text>',

    '      <rect x="400" y="88" width="326" height="74" rx="6" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.5" />',
    '      <text x="563" y="112" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">L1 异步快照：ByteCheckpoint / PyTorch DCP</text>',
    '      <text x="563" y="133" text-anchor="middle" fill="var(--diag-ink)" font-size="13">(FQN, offset, len) 脱离拓扑 · C_ckpt ≈ 12s</text>',
    '      <text x="563" y="154" text-anchor="middle" fill="var(--diag-ink)" font-size="13">Young-Daly 浪费从 23.2% 骤降至 4.6%</text>',

    '      <rect x="400" y="178" width="326" height="74" rx="6" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.6" />',
    '      <text x="563" y="202" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">L2 内存热恢复：Gemini RDMA + ByteRobust</text>',
    '      <text x="563" y="223" text-anchor="middle" fill="var(--diag-ink)" font-size="13">邻居 CPU 内存 RDMA 直拉（快于 PFS &gt;13×）</text>',
    '      <text x="563" y="244" text-anchor="middle" fill="var(--diag-ink)" font-size="13">秒级自动定界慢卡/坏链路并热替换节点</text>',

    '      <rect x="400" y="268" width="326" height="78" rx="6" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.5" />',
    '      <text x="563" y="294" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">L3 副本弹性隔离：PyTorch TorchFT</text>',
    '      <text x="563" y="316" text-anchor="middle" fill="var(--diag-ink)" font-size="13">Lighthouse 协调 HSDP / LocalSGD 独立副本</text>',
    '      <text x="563" y="336" text-anchor="middle" fill="var(--diag-ink)" font-size="13">单卡挂机零阻断其余副本 · 坏卡修好热归队</text>',

    '      <line x1="563" y1="162" x2="563" y2="174" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#b3-f3-arrow)" />',
    '      <line x1="563" y1="252" x2="563" y2="264" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#b3-f3-arrow)" />',

    '      <text x="380" y="388" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="13">万卡生存法则（MTBF ≈ 186 min）：把不可避免的硬件单点故障压成对全局吞吐透明的常规后台事件</text>',
    '    </svg>',
    '  </div>',
    '  <figcaption class="diagram-caption">图 B3-3：左为基于确定性二分回放的 Loss Spike 软/硬根因分诊决策树，右为 ByteCheckpoint → Gemini RDMA → TorchFT 三级容错恢复体系。</figcaption>',
    '</figure>',

    '<details class="optional-deep deep-runbook">',
    '  <summary>确定性二分回放 SOP：如何在 15 分钟内铁证区分“数据毒丸”与“硬件 SDC”？</summary>',
    '  <div class="optional-deep-body">',
    '    <p>半夜三点告警群弹出单步 Loss 从 <code>1.82</code> 跳到 <code>4.75</code>，值班工程师最怕误把硬件坏卡当成数据问题浪费几小时排查，或者误踢好卡放过毒丸样本。严格按以下四步确定性二分流程执行，15 分钟即可定性：</p>',
    '    <ol>',
    '      <li><strong>冻结现场与导出前后 <code>5</code> 步元数据</strong>：锁定触发尖峰前最近一次异步快照（<code>step = S - k</code>）与微批全局样本偏移表，同时抓取每层 <code>max_attn_logit</code>、<code>output_log_z</code>、<code>grad_norm</code> 与各 Rank 独立局部 Loss。</li>',
    '      <li><strong>在原节点集开启确定性内核重放</strong>：设置环境变量 <code>CUBLAS_WORKSPACE_CONFIG=:4096:8</code> 与 <code>torch.use_deterministic_algorithms(True)</code>，关闭 FlashAttention 非确定性反向原子加，原位重跑 <code>[S - 2, S + 1]</code>：若原位重放<strong>完美复现完全一致的尖峰</strong>，说明不是瞬态随机宇宙射线位翻转，再进入第 3 步；若原位重放不再出现尖峰，立刻对触发局部高 Loss 的 Rank 执行 <strong>黄金参考 FP8/BF16 GEMM 校验探针</strong>（对比同一矩阵乘与 CPU/健康卡哈希值），检出不一致立即拉黑该卡报修硬件 SDC！</li>',
    '      <li><strong>跨健康备用节点集异地重放</strong>：将相同快照与相同数据微批迁移到一组完全无重叠的备用健康节点重跑：若异地重放<strong>同样精确复现尖峰</strong>，则 100% 实锤为算法/数据问题（二分微批内的具体文档 ID 即可揪出毒丸样本，或检查 <code>QK-Clip / z-loss / FP8 scale</code>）；若异地完全平稳而原节点集复现，则 100% 实锤原节点集存在永久性硬件 SDC（如特定 Tensor Core 乘法器硅片缺陷），对原节点集做对半分组二分 <code>log₂(N)</code> 步即可精确锁死故障卡！</li>',
    '      <li><strong>安全恢复与长期加固</strong>：毒丸样本加入数据过滤黑名单并从 <code>S - 1</code> 跳过该步续训；SDC 故障卡移出调度池并触发机房 ECC/RMA 巡检（完整集群监控体系见 <a class="cross-link" href="#a6">↗ A6</a>）。</li>',
    '    </ol>',
    '  </div>',
    '</details>',

    '<h2 id="b3-quant">四、数量级估算与实测对照：低精度、优化器与万卡可靠性总账</h2>',
    '<p>把本章全部关键数值物理指标汇总至同一张对照账本，方便工程师在立项评审硬件选型、优化器显存与集群快照周期时直接查表验算：</p>',
    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr>',
    '        <th scope="col">核心物理机制</th>',
    '        <th scope="col">对照基线</th>',
    '        <th scope="col">前沿生产方案</th>',
    '        <th scope="col" class="num">量化收益 / 精确差值</th>',
    '        <th scope="col">硬工程约束条件</th>',
    '      </tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>BF16 vs FP32 权重累加</strong></td><td>纯 BF16 RTNE 死区 <code>|g|≤39.06</code></td><td>FP32 主权重 / 随机舍入 SR</td><td class="num"><code>65,536×</code> ULP / 1000 步 <code>1.0938 vs 1.0000</code></td><td><code>η=10⁻⁴</code> 时纯 BF16 RTNE 吞噬 100% 小梯度</td></tr>',
    '      <tr><td><strong>Hopper FP8 WGMMA 修复</strong></td><td>TE 逐张量 Delayed Scaling</td><td>DS-V3 <code>1×128 / 128×128</code> + <code>N_C=128</code> 提升</td><td class="num">相对 BF16 损失差 <strong><code>&lt; 0.25%</code></strong></td><td>绕开 WGMMA <code>~14-bit</code> 累加器（<code>1,024×</code> 粗糙）</td></tr>',
    '      <tr><td><strong>Blackwell 4-bit 预训练</strong></td><td>OCP MXFP4 (<code>0.53125 B</code>, <code>32</code> 元)</td><td>NVIDIA NVFP4 (<code>0.56250 B</code>, <code>16</code> 元)</td><td class="num"><strong><code>4×</code></strong> BF16 Dense 算力峰值</td><td>必配 2D <code>16×16</code> 权块 + Wgrad RHT + SR + 末层保精度</td></tr>',
    '      <tr><td><strong>2D 矩阵优化器效率</strong></td><td>AdamW (<code>16Ψ</code>, <code>β₂=0.95</code>)</td><td>Muon + Moonlight + QK-Clip (<code>12Ψ</code>)</td><td class="num"><strong><code>~2×</code></strong> 算力效率 · 省 <code>24.25%</code> 静态显存</td><td>5 步 NS 压 <code>κ: 56.9×→1.76×</code>；MLA 共享 <code>W^{KR}</code> 不缩放</td></tr>',
    '      <tr><td><strong>万卡快照损耗 (16K 卡)</strong></td><td>同步 PFS (<code>C_ckpt = 5.0 min</code>)</td><td>异步 ByteCheckpoint / Gemini (<code>12 s</code>)</td><td class="num">浪费 <code>23.21%</code> → <strong><code>4.64%</code> (<code>5.0×</code>)</strong></td><td>Gemini 邻节点内存 RDMA 恢复快于 PFS <strong><code>&gt; 13×</code></strong></td></tr>',
    '      <tr><td><strong>万卡掉队者概率</strong></td><td><code>N = 1,024</code> 卡 (<code>p = 10⁻⁴</code>)</td><td><code>N = 16,384</code> 卡 (<code>p = 10⁻⁴</code>)</td><td class="num"><code>9.73%</code> → <strong><code>80.57%</code></strong></td><td>需配合 TorchFT 副本解耦与 ByteRobust 秒级剔除</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',

    '<h2 id="b3-code">五、生产级 PyTorch 代码三联：MuonClip、NVFP4 RHT+SR 与 DCP 异步熔断循环</h2>',
    '<p>下面三个可直接通过 Python AST 校验的生产级实现模块，精准还原了本章最核心的三项工程机制：<strong>① 完整 <code>MuonClip2DOptimizer</code></strong>（5 步 BF16 五次 Newton-Schulz + Moonlight <code>0.2·√max(A,B)</code> RMS 对齐 + Kimi K2 MLA 非对称 <code>QK-Clip τ=100</code>）；<strong>② NVFP4 两级微缩放（16 元素块缩放 + 张量 FP32）、Walsh-Hadamard 随机旋转（RHT）与无偏随机舍入（Stochastic Rounding）数值验证</strong>；<strong>③ PyTorch DCP 异步非阻塞快照 + 梯度范数/Loss EMA 毒丸微批熔断守卫</strong>。</p>',

    '<div class="code-tabs" data-code-tabs>',
    '  <div class="code-tablist" role="tablist" aria-label="B3 数值、优化器与容错训练循环生产 PyTorch 实现切换">',
    '    <button type="button" role="tab" aria-selected="true">Muon + QK-Clip (python)</button>',
    '    <button type="button" role="tab" aria-selected="false">NVFP4 RHT + SR (python)</button>',
    '    <button type="button" role="tab" aria-selected="false">DCP 异步 + 尖峰熔断 (python)</button>',
    '  </div>',
    '  <div class="code-tab-panel" role="tabpanel">',
    '    <pre class="code-block" data-title="muon_qkclip.py"><code data-lang="python">import math\n' +
    'import torch\n' +
    '\n' +
    'def newton_schulz_quintic_5(G: torch.Tensor, steps: int = 5, eps: float = 1e-7) -&gt; torch.Tensor:\n' +
    '    """Muon 5 步五次 Newton-Schulz 正交化：把 2D 动量条件数从 ~57x 压至 ~1.8x。"""\n' +
    '    assert G.ndim == 2\n' +
    '    a, b, c = 3.4445, -4.7750, 2.0315\n' +
    '    X = G.to(torch.bfloat16)\n' +
    '    transposed = X.size(0) &gt; X.size(1)\n' +
    '    if transposed:\n' +
    '        X = X.T\n' +
    '    X = X / (X.norm() + eps)\n' +
    '    for _ in range(steps):\n' +
    '        A = X @ X.T\n' +
    '        B = b * A + c * (A @ A)\n' +
    '        X = a * X + B @ X\n' +
    '    return X.T if transposed else X\n' +
    '\n' +
    'class MuonClip2DOptimizer(torch.optim.Optimizer):\n' +
    '    """Moonlight RMS 对齐 Muon (12Ψ) + Kimi K2 MLA 非对称 QK-Clip (tau=100)。"""\n' +
    '\n' +
    '    def __init__(self, params, lr=3e-4, momentum=0.95, weight_decay=0.1, ns_steps=5):\n' +
    '        super().__init__(params, dict(lr=lr, momentum=momentum, wd=weight_decay, ns_steps=ns_steps))\n' +
    '\n' +
    '    @torch.no_grad()\n' +
    '    def step(self, closure=None):\n' +
    '        for group in self.param_groups:\n' +
    '            lr, mu, wd, ns = group["lr"], group["momentum"], group["wd"], group["ns_steps"]\n' +
    '            for p in group["params"]:\n' +
    '                if p.grad is None:\n' +
    '                    continue\n' +
    '                state = self.state[p]\n' +
    '                buf = state.setdefault("momentum_buffer", torch.zeros_like(p, dtype=torch.float32))\n' +
    '                buf.mul_(mu).add_(p.grad.float())                # 仅单份 FP32 动量 (12Ψ)\n' +
    '                ortho = newton_schulz_quintic_5(buf, steps=ns)\n' +
    '                # Moonlight RMS 缩放对齐 AdamW (~0.2)，直接兼容既有 LR / WD\n' +
    '                rms_scale = 0.2 * math.sqrt(max(p.size(0), p.size(1)))\n' +
    '                p.mul_(1.0 - lr * wd)\n' +
    '                p.add_(ortho.to(p.dtype), alpha=-lr * rms_scale)\n' +
    '\n' +
    '@torch.no_grad()\n' +
    'def apply_mla_qk_clip(w_uq, w_uk, w_qr, head_max_logits, tau: float = 100.0):\n' +
    '    """Kimi K2 QK-Clip：对独立 W_uq/W_uk 乘 sqrt(eta)，对私有 W_qr 乘 eta，共享 W_kr 保持 1.0！\n' +
    '    w_uq, w_uk: [H, d_hc, d_in]; w_qr: [H, d_hr, d_cq]; head_max_logits: [H].\n' +
    '    """\n' +
    '    eta = (tau / head_max_logits.clamp(min=tau)).clamp(max=1.0)  # [H]，未超限头严格为 1.0\n' +
    '    if bool((eta &lt; 1.0).any()):\n' +
    '        sqrt_eta = torch.sqrt(eta).view(-1, 1, 1)\n' +
    '        full_eta = eta.view(-1, 1, 1)\n' +
    '        w_uq.mul_(sqrt_eta)                                      # S_max=400 -&gt; x0.50\n' +
    '        w_uk.mul_(sqrt_eta)                                      # S_max=400 -&gt; x0.50\n' +
    '        w_qr.mul_(full_eta)                                      # S_max=400 -&gt; x0.25 (护共享 W_kr)</code></pre>',
    '  </div>',
    '  <div class="code-tab-panel" role="tabpanel" hidden>',
    '    <pre class="code-block" data-title="nvfp4_rht_sr.py"><code data-lang="python">import math\n' +
    'import torch\n' +
    '\n' +
    'E2M1_GRID = torch.tensor([-6.0, -4.0, -3.0, -2.0, -1.5, -1.0, -0.5,\n' +
    '                          0.0, 0.5, 1.0, 1.5, 2.0, 3.0, 4.0, 6.0])\n' +
    '\n' +
    'def apply_random_hadamard(x: torch.Tensor, signs: torch.Tensor) -&gt; torch.Tensor:\n' +
    '    """对最后一维施加正交随机 Hadamard 变换 D_s H_d，平滑 Wgrad 极端通道离群尖峰。"""\n' +
    '    d = x.size(-1)\n' +
    '    assert (d &amp; (d - 1)) == 0, "Hadamard 块维必须是 2 的幂次"\n' +
    '    y = x * signs\n' +
    '    h = 1\n' +
    '    while h &lt; d:\n' +
    '        y = y.view(*x.shape[:-1], -1, 2, h)\n' +
    '        a, b = y[..., 0, :], y[..., 1, :]\n' +
    '        y = torch.stack((a + b, a - b), dim=-2).reshape_as(x)\n' +
    '        h *= 2\n' +
    '    return y / math.sqrt(d)\n' +
    '\n' +
    'def stochastic_round_to_grid(x: torch.Tensor, grid: torch.Tensor) -&gt; torch.Tensor:\n' +
    '    """无偏随机舍入：E[SR(x)] = x, Var(SR(x)) &lt;= Delta^2 / 4，消除离散网格死区。"""\n' +
    '    g = grid.to(device=x.device, dtype=x.dtype)\n' +
    '    xc = x.clamp(min=float(g[0]), max=float(g[-1]))\n' +
    '    hi_idx = torch.searchsorted(g, xc).clamp(min=1, max=g.numel() - 1)\n' +
    '    lo_idx = hi_idx - 1\n' +
    '    q_lo, q_hi = g[lo_idx], g[hi_idx]\n' +
    '    prob_hi = (xc - q_lo) / (q_hi - q_lo).clamp(min=1e-12)\n' +
    '    choose_hi = torch.rand_like(prob_hi) &lt; prob_hi\n' +
    '    return torch.where(choose_hi, q_hi, q_lo)\n' +
    '\n' +
    'def nvfp4_two_level_quantize(x: torch.Tensor, block_size: int = 16, use_sr: bool = True):\n' +
    '    """Blackwell NVFP4 两级微缩放（每 16 元素 E4M3 局部缩放 + 张量 FP32 全局缩放）。"""\n' +
    '    orig_shape = x.shape\n' +
    '    blocks = x.float().reshape(-1, block_size)\n' +
    '    tensor_amax = blocks.abs().max().clamp(min=1e-12)\n' +
    '    global_scale = tensor_amax / (6.0 * 448.0)                   # FP32 张量级缩放\n' +
    '    blk_amax = blocks.abs().amax(dim=-1, keepdim=True).clamp(min=1e-12)\n' +
    '    # 局部缩放因子对齐 FP8 E4M3 动态范围，等效总开销 4.50 bits/elem (0.5625 B)\n' +
    '    local_scale = (blk_amax / (6.0 * global_scale)).clamp(max=448.0)\n' +
    '    eff_scale = local_scale * global_scale\n' +
    '    scaled = blocks / eff_scale\n' +
    '    if use_sr:\n' +
    '        q = stochastic_round_to_grid(scaled, E2M1_GRID)\n' +
    '    else:\n' +
    '        idx = (scaled.unsqueeze(-1) - E2M1_GRID.to(scaled.device)).abs().argmin(dim=-1)\n' +
    '        q = E2M1_GRID.to(scaled.device)[idx]\n' +
    '    return (q * eff_scale).reshape(orig_shape), local_scale, global_scale</code></pre>',
    '  </div>',
    '  <div class="code-tab-panel" role="tabpanel" hidden>',
    '    <pre class="code-block" data-title="dcp_async_spike_guard.py"><code data-lang="python">from concurrent.futures import Future\n' +
    'import torch\n' +
    'import torch.distributed.checkpoint as dcp\n' +
    'from torch.distributed.checkpoint.state_dict import get_state_dict\n' +
    '\n' +
    'class SpikeGuardAndAsyncCheckpointer:\n' +
    '    """Loss / Grad-Norm EMA 毒丸熔断器 + PyTorch DCP 异步非阻塞快照调度。"""\n' +
    '\n' +
    '    def __init__(self, ckpt_dir: str, spike_ratio: float = 6.0, ema_decay: float = 0.98):\n' +
    '        self.ckpt_dir = ckpt_dir\n' +
    '        self.spike_ratio = spike_ratio\n' +
    '        self.ema_decay = ema_decay\n' +
    '        self.grad_ema = None\n' +
    '        self.pending_future: Future | None = None\n' +
    '        self.poison_steps: list[int] = []\n' +
    '\n' +
    '    def should_skip_poison_step(self, step: int, loss_val: float, grad_norm: float) -&gt; bool:\n' +
    '        """拦截 NaN/Inf 或超过滑动均值 6x 的极端毒丸微批，阻止损坏权重与 v_t。"""\n' +
    '        if not (torch.isfinite(torch.tensor(loss_val)) and torch.isfinite(torch.tensor(grad_norm))):\n' +
    '            self.poison_steps.append(step)\n' +
    '            return True\n' +
    '        if self.grad_ema is None:\n' +
    '            self.grad_ema = grad_norm\n' +
    '            return False\n' +
    '        if grad_norm &gt; self.spike_ratio * self.grad_ema:\n' +
    '            self.poison_steps.append(step)\n' +
    '            return True\n' +
    '        self.grad_ema = self.ema_decay * self.grad_ema + (1.0 - self.ema_decay) * grad_norm\n' +
    '        return False\n' +
    '\n' +
    '    def maybe_async_checkpoint(self, step: int, interval: int, model, optimizer):\n' +
    '        """按 Young-Daly 周期触发 DCP 异步快照（并行无关元数据 + 背压保护防 Host OOM）。"""\n' +
    '        if step % interval != 0:\n' +
    '            return\n' +
    '        # 背压门控：若上一笔后台落盘尚未写完，强制等待以防 Host 锁页内存爆仓\n' +
    '        if self.pending_future is not None:\n' +
    '            self.pending_future.result()\n' +
    '        model_sd, optim_sd = get_state_dict(model, optimizer)\n' +
    '        state = {"step": step, "model": model_sd, "optimizer": optim_sd}\n' +
    '        # GPU -&gt; Host 锁页内存仅暂停数秒，随后立刻恢复训练由后台线程刷盘\n' +
    '        self.pending_future = dcp.async_save(state, checkpoint_id=f"{self.ckpt_dir}/step_{step}")\n' +
    '\n' +
    'def compute_output_z_loss(logits: torch.Tensor, coeff: float = 1e-4) -&gt; torch.Tensor:\n' +
    '    """PaLM 风格输出 z-loss：精确梯度 2 * c_z * (log Z) * p_i 抑制配分函数漂移。"""\n' +
    '    log_z = torch.logsumexp(logits.float(), dim=-1)\n' +
    '    return coeff * (log_z * log_z).mean()</code></pre>',
    '  </div>',
    '</div>',

    '<p><strong>三联代码在单步万卡训练循环中的精确串联顺序</strong>：要把低精度数值、MuonClip 优化器与弹性容错无缝咬合，单步主循环必须严守以下六拍确定性执行节拍——① <strong>前反向低精度计算</strong>：线性层走 DeepSeek-V3 FP8（<code>1×128 / 128×128 + N_C=128</code> FP32 提升）或 Blackwell NVFP4（2D 权块 + Wgrad RHT + SR），同时在注意力核片上顺手采集各头 <code>head_max_logits</code> 并累加 <code>compute_output_z_loss(logits, 1e-4)</code>；② <strong>FP32 梯度归约与范数核算</strong>：跨 DP 组以 FP32 精度完成 <code>ReduceScatter</code> 并计算全局 <code>grad_norm</code>；③ <strong>毒丸微批熔断</strong>：调用 <code>should_skip_poison_step</code>，一旦检出 <code>NaN/Inf</code> 或梯度突跳超过 <code>6× EMA</code> 立即清零梯度跳过更新并留档样本偏移；④ <strong>混合优化器更新</strong>：对拆分后的 2D 线性权重执行 <code>MuonClip2DOptimizer.step()</code>（5 步 NS + Moonlight <code>0.2·√max(A,B)</code>），对 Embedding / LM Head / 1D RMSNorm 执行 <code>AdamW (β₂=0.95)</code>；⑤ <strong>事后 QK-Clip 护栏</strong>：跨卡归约 <code>31 KB</code> 的 <code>head_max_logits</code> 后立即执行 <code>apply_mla_qk_clip(tau=100.0)</code>（对称缩 <code>W^{UQ}/W^{UK}</code>、单边缩 <code>W^{QR}</code>、保护共享 <code>W^{KR}</code>）；⑥ <strong>异步非阻塞快照</strong>：按 Young-Daly 周期调用 <code>maybe_async_checkpoint</code>，在背压门控保护下以 <code>~12 s</code> 极短停顿完成内存拷贝，把万卡有效训练时间稳稳锁在 <code>&gt; 95%</code>。</p>',

    '<h2 id="b3-evolution">六、稳定性机制选型矩阵、值班排障 Runbook 与高频陷阱</h2>',
    '<p>把低精度、优化器与稳定性防护组件按“算力代价、显存代价、可根治的问题”对齐成工程决策表，避免把不同层次的机制互相误用：</p>',

    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr>',
    '        <th scope="col">稳定与提效原语</th>',
    '        <th scope="col">主要治理靶点</th>',
    '        <th scope="col">算力 / 显存开销</th>',
    '        <th scope="col">适用架构与规模</th>',
    '        <th scope="col">关键工程注意事项</th>',
    '      </tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>DS-V3 FP8 (<code>1×128</code>)</strong></td><td>离群激活 + WGMMA 14-bit 截断</td><td><code>2×</code> BF16 算力 · <code>+3.1%</code> 缩放元数据</td><td>Hopper 100B–1T 预训练</td><td>必须每 <code>N_C=128</code> 元素提至 FP32 累加器</td></tr>',
    '      <tr><td><strong>NVFP4 (2D+RHT+SR)</strong></td><td>4-bit <code>E2M1</code> 离群与舍入死区</td><td><code>4×</code> BF16 算力 · <code>0.5625 B/元</code></td><td>Blackwell 前沿预训练</td><td>末 15% 层与敏感算子保留 BF16/FP8</td></tr>',
    '      <tr><td><strong>Muon + QK-Clip</strong></td><td>低效一阶收敛 + 万亿 Logit 爆炸</td><td><code>~2×</code> 效率 · <code>12Ψ</code> (-25% 显存)</td><td>16B–1T+ 稠密与 MoE</td><td>MLA 共享 <code>W^{KR}</code> 严禁缩放；1D 留 AdamW</td></tr>',
    '      <tr><td><strong>Output/Router z-loss</strong></td><td>Softmax <code>log Z</code> 缓慢漂移溢出</td><td><code>&lt; 0.2%</code> 算力 · 零显存</td><td>全规模自回归与 MoE</td><td><code>c_z = 10⁻⁴</code>，与 QK-Clip 互补不互斥</td></tr>',
    '      <tr><td><strong>ByteCheckpoint + Gemini</strong></td><td>万卡 <code>186 min</code> MTBF 停摆浪费</td><td>浪费从 <code>23.2%</code> 降至 <code>4.6%</code></td><td>1,024–16,384+ 卡集群</td><td>务必加背压门控防异步队列打爆 Host RAM</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',

    '<h3 id="b3-runbook">1. 低精度与训练稳定性线上排障 Runbook</h3>',
    '<div class="runbook-box">',
    '  <p class="runbook-title">ON-CALL RUNBOOK · 训练 Loss Spike、低精度偏移与容错异常值班矩阵</p>',
    '  <div class="data-table-wrap">',
    '    <table class="data-table runbook-table">',
    '      <thead>',
    '        <tr><th scope="col">线上异常指纹</th><th scope="col">首步诊断指标与命令</th><th scope="col">根因定位与止血方案</th></tr>',
    '      </thead>',
    '      <tbody>',
    '        <tr><td><strong>Attention Logit 飙破 &gt; 500</strong></td><td>监控逐层逐头 <code>max_attn_logit</code> 与 Q/K 权重谱范数</td><td>Muon/大 LR 诱发 Q/K 奇异值共振；立即开启 Kimi K2 <code>QK-Clip (τ=100)</code>（MLA 注意仅缩 <code>W^{QR}</code> 勿动共享 <code>W^{KR}</code>）或 QK-Norm</td></tr>',
    '        <tr><td><strong>FP8 跑 10B tokens 后偏离 BF16 &gt; 0.5%</strong></td><td>核查 FP8 累加周期 <code>N_C</code>、缩放模式与敏感层白名单</td><td>Hopper WGMMA 14-bit 截断或误把 Gate/LM Head/Attention 压进 FP8；切换在线 <code>1×128 / 128×128</code> + <code>N_C=128</code> FP32 提升并恢复白名单</td></tr>',
    '        <tr><td><strong>单步突发 Loss Spike 疑似毒丸或 SDC</strong></td><td>用 <code>CUBLAS_WORKSPACE_CONFIG=:4096:8</code> 在健康备机异地重放该微批</td><td>异地可复现 → 二分揪出毒丸样本拉黑并查 <code>β₂=0.95</code>；异地不复现 → 跑黄金 GEMM 探针隔离 SDC 坏卡并回滚快照</td></tr>',
    '        <tr><td><strong>异步 Checkpoint 跑数小时后 Host OOM</strong></td><td>监控主机锁页内存使用率与 PFS 后台刷盘耗时 vs 快照间隔</td><td>后台落盘速度慢于 Young-Daly 触发频率导致多份 <code>pending_future</code> 堆积；立即给 <code>async_save</code> 加前序 <code>future.result()</code> 背压门控</td></tr>',
    '        <tr><td><strong>退火末期纯 BF16 训练 Loss 停滞</strong></td><td>统计各层 <code>‖Δw‖ / ULP_BF16(w)</code> 分布与零更新参数占比</td><td>低学习率下梯度更新跌入 BF16 <code>3.91×10⁻³</code> RTNE 死区；恢复 FP32 主权重或开启无偏随机舍入（Stochastic Rounding）</td></tr>',
    '        <tr><td><strong>Muon 架构搜索 Loss 正常但下游泛化莫名崩盘</strong></td><td>核查小维度块（逐头 QKV 或细粒度 MoE 窄专家）NS 迭代奇异值谱与精度</td><td><strong>小块 BF16 NS 静默发散（<code>arXiv:2612.08388</code>，6/8 发散且半数被 QK-Norm 掩盖 Loss）</strong>；立即将 NS 迭代切至 <strong><code>FP16</code></strong> 或放宽谱边界（失败率降至 <code>0/8</code>；注意 Whole-Matrix Muon 无法修复细粒度 MoE 专家小块）</td></tr>',
    '      </tbody>',
    '    </table>',
    '  </div>',
    '</div>',

    '<h2 id="b3-pitfalls">七、谬误与陷阱（Fallacies &amp; Pitfalls）</h2>',
    '<div class="pitfall-box">',
    '  <p class="callout-title">低精度数值、Muon 优化器与万卡稳定性中最易踩中的 5 个陷阱</p>',
    '  <ul>',
    '    <li><strong>谬误 1：“Hopper FP8 WGMMA 指令输出是 FP32，所以只要做好逐张量缩放就能和 BF16 一样准。”</strong><br>精确反驳：Hopper <code>WGMMA</code> 只是输出寄存器格式为 FP32，内部硬件累加器的有效尾数精度仅有约 <strong><code>14-bit</code></strong>（比真 FP32 粗糙 <strong><code>1,024×</code></strong>）。不采用 DeepSeek-V3 每 <strong><code>N_C = 128</code></strong> 元素提升到 CUDA Core FP32 寄存器累加与 <code>1×128 / 128×128</code> 在线细粒度分块，大模型跑过百亿 Token 必然出现不可接受的损失偏移。</li>',
    '    <li><strong>谬误 2：“NVFP4 就是把 OCP MXFP4 换个商业名字，两者精度和位宽没区别。”</strong><br>精确反驳：OCP MXFP4 是每 <strong><code>32</code></strong> 元素配 1 个 2 次幂 <code>E8M0</code> 缩放（<code>4.25 b = 0.53125 B</code>），动态浪费严重且易受离群尖峰击穿；<strong>NVFP4</strong> 是每 <strong><code>16</code></strong> 元素配 1 个带尾数 <code>E4M3</code> + 张量级 FP32 两级缩放（<code>4.50 b = 0.56250 B</code>），且必须叠加 <code>16×16</code> 2D 权重块转置守恒、Wgrad RHT 与随机舍入，四者缺一都会在万亿 Token 尺度崩盘。</li>',
    '    <li><strong>谬误 3：“Muon 可以直接替换模型里全部参数的 AdamW，而且直接沿用原始输出不用缩放。”</strong><br>精确反驳：两条全是雷区！① Embedding、LM Head 与 1D RMSNorm 不是 2D 线性变换矩阵，强跑牛顿-舒尔茨会直接毁掉收敛，必须保留 AdamW；② 原始正交矩阵 <code>O_t</code> 的 RMS 等于 <code>1/√max(A, B)</code> 随形状剧烈抖动，漏乘 Moonlight <strong><code>0.2 · √max(A, B)</code></strong> 对齐因子会让不同宽度层有效学习率差出数倍。</li>',
    '    <li><strong>谬误 4：“在 MLA 模型上启用 QK-Clip 时，把 <code>W^{QR}</code> 和 <code>W^{KR}</code> 对称各乘 <code>√(τ/S_max)</code> 最公平。”</strong><br>精确反驳：MLA 的 <code>W^{KR}</code> 是全 128 个注意力头<strong>共享</strong>的！为了压制 1 个超限头（如 <code>S_max = 400</code>）而把共享 <code>W^{KR}</code> 缩小 <code>0.5×</code>，会同时把其余 127 个健康头的 RoPE 位置得分全部腰斩！正确做法是保持 <code>W^{KR} × 1.0</code> 不变，把全部 <code>τ / S_max = 0.25</code> 收缩施加在失控头私有的 <code>W_h^{QR}</code> 上。</li>',
    '    <li><strong>谬误 5：“万卡集群挂卡时最稳妥的做法是每 10 分钟停下来做一次全同步 PFS Checkpoint。”</strong><br>精确反驳：代入 Young-Daly 方程与 Meta 16K H100 真实 <code>MTBF = 185.58 min</code>：单次同步 PFS 快照耗时 <code>5 min</code> 意味着即便按理论最优周期（<code>43.08 min</code>）打快照仍白烧 <strong><code>23.21%</code></strong> 集群算力，强行缩到 10 分钟更会把一半算力全浪费在写盘上！唯有切到异步内存快照（<code>C_ckpt ≈ 12 s</code>，浪费骤降至 <strong><code>4.64%</code></strong>）+ Gemini RDMA 热恢复，才能把万卡有效训练时间推过 <code>95%</code>。</li>',
    '  </ul>',
    '</div>',

    '<h2 id="b3-wrapup">八、本章速查、小结、思考题与参考文献</h2>',
    '<div class="cheatsheet-box">',
    '  <h3 id="b3-cheatsheet">1. 低精度、优化器与大规模训练稳定性速查表</h3>',
    '  <div class="data-table-wrap">',
    '    <table class="cheatsheet-table">',
    '      <thead>',
    '        <tr><th scope="col">核心专题</th><th scope="col">关键公式 / 参数配方</th><th scope="col">黄金数值与工程红线</th></tr>',
    '      </thead>',
    '      <tbody>',
    '        <tr><td><strong>BF16 舍入死区</strong></td><td><code>ULP(1.0)=2⁻⁷</code> · <code>|Δw|≤ULP/2</code></td><td><code>η=10⁻⁴</code> 下 <code>|g|≤39.0625</code> RTNE 归零；需 FP32 主权或 SR</td></tr>',
    '        <tr><td><strong>DeepSeek-V3 FP8</strong></td><td>全链路 <code>E4M3</code> · <code>1×128</code> 活 / <code>128×128</code> 权</td><td>每 <code>N_C=128</code> 提至 FP32 绕开 14-bit WGMMA；误差 <code>&lt; 0.25%</code></td></tr>',
    '        <tr><td><strong>Blackwell / MI355X FP4</strong></td><td>MXFP8 <code>8.25 b</code> · NVFP4 <code>4.50 b</code> · MXFP4 <code>4.25 b</code></td><td>NVFP4 四支柱 + Quartet II (<code>4.2×</code>)；MCore v0.21 FP4 模型配 MXFP8 LM-Head 与批不变确定性训练</td></tr>',
    '        <tr><td><strong>Muon → Dion3 + QK-Clip</strong></td><td>5 步 NS（小块切 <strong>FP16</strong>！）/ Polar Express · NorMuon · Dion3</td><td>小块 BF16 NS <code>6/8</code> 发散被 QK-Norm 掩盖（<code>2612.08388</code>）→ FP16 归零 <code>0/8</code>；<code>S_max=400</code> MLA <code>W^{QR}×0.25</code></td></tr>',
    '        <tr><td><strong>Loss Spike 护栏</strong></td><td><code>β₂=0.95</code> (20 步) · z-loss <code>10⁻⁴(log Z)²</code></td><td><code>∂L_z/∂z_i = 2 c_z (log Z) p_i</code>；确定性异地重放剥离毒丸 vs SDC</td></tr>',
    '        <tr><td><strong>万卡容错栈</strong></td><td><code>T_opt=√(2·C·MTBF)</code> · <code>1-(1-p)^N</code></td><td>同步 <code>23.2%</code> → 异步 <code>4.6%</code>；Gemini RDMA <code>&gt;13×</code>；16K 卡掉队 <code>80.6%</code></td></tr>',
    '      </tbody>',
    '    </table>',
    '  </div>',
    '</div>',

    '<div class="chapter-summary">',
    '  <h3 id="b3-summary">2. 本章小结</h3>',
    '  <ul>',
    '    <li>低精度预训练不是简单切换张量类型，而是与硬件累加器精度和舍入数学的深度博弈：Hopper 靠 DeepSeek-V3 <code>1×128 / 128×128</code> + <code>N_C=128</code> FP32 提升实现 <code>&lt; 0.25%</code> 无损 FP8；2026 年第二代 4-bit 预训练进一步从 NVFP4 拓展至 <strong>Quartet II（MS-EDEN）</strong>、MI355X 原生 <strong>MXFP4 + 确定性 Hadamard</strong>、<strong>Full-Stack FP4</strong> 与 <code>Megatron Core v0.21</code> 的 FP4 MXFP8 LM-Head / 批不变确定性训练。</li>',
    '    <li>下一代优化器已从标量对角预处理（AdamW <code>16Ψ</code>）演进至二阶特征基（SOAP）与谱正交动量家族（Muon <code>12Ψ</code> → <strong>Polar Express</strong> → <strong>NorMuon</strong> → <strong>Dion3</strong> Gram NS + CuTe DSL 最高 <code>6×</code> 步速），叠加 Kimi K2 <code>QK-Clip (τ=100)</code> MLA 非对称保护与 <strong>FP16 Newton-Schulz</strong>（根治 <code>arXiv:2612.08388</code> 小块矩阵 BF16 静默发散）实现万亿规模零 Loss Spike。</li>',
    '    <li>面对万卡集群 <code>186 min</code> 级 MTBF 与 <code>80.57%</code> 步级掉队概率，必须用四类 Loss Spike 确定性取证叠加 ByteCheckpoint/DCP、Gemini RDMA 内存热恢复、ByteRobust（SOSP 2025）与 TorchFT 构建端到端弹性防线。</li>',
    '    <li>至此，Track B Part 1（架构 <code>B1</code> → 5D 并行 <code>B2</code> → 数值/优化/容错 <code>B3</code>）的预训练底座全部打通；下一站 <a class="cross-link" href="#b4">↗ B4 后训练对齐、推理强化学习（RLVR）与奖励验证</a> 将把基座推向思考链涌现与高阶推理能力！</li>',
    '  </ul>',
    '</div>',

    '<h3 id="b3-questions">3. 思考题</h3>',
    '<div class="thought-questions">',
    '  <ol>',
    '    <li><span class="badge-diff">★☆☆</span> 【入门热身】<code>FP16</code>（1 位符号、5 位指数、10 位尾数，最大有限值 <code>65,504</code>）与 <code>BF16</code>（1 位符号、8 位指数、7 位尾数，最大有限值 <code>3.39 × 10³⁸</code>）同为 16-bit 浮点格式（基础位宽图解见 <a class="cross-link" href="#f3">↗ F3</a>）。请简述：（1）为什么训练期用 FP16 必须挂接 <code>GradScaler</code> 做动态损失缩放，而切到 BF16 后就可以彻底移除它？（2）既然 BF16 动态范围已经和 FP32 一样大，为什么现代混合精度训练依然要在优化器里保存一份 <strong>FP32 主权重（Master Weights）</strong>？',
    '      <details><summary>展开参考解答</summary><p>(1) <strong>动态范围差异</strong>：FP16 只有 5 位指数，最小正规正数仅 <code>6.10 × 10⁻⁵</code>、最大仅 <code>65,504</code>；反向传播中大量细小梯度会直接下溢成 <code>0</code>，而前向激活又容易上溢成 <code>Inf/NaN</code>，必须靠 <code>GradScaler</code> 先放大 Loss 再缩回梯度。BF16 与 FP32 共享完整的 8 位指数，几乎彻底消除了梯度下溢与激活上溢风险，因此无需 <code>GradScaler</code>。<br>(2) <strong>尾数精度差异</strong>：BF16 把位宽让给了指数，尾数只剩 <code>7</code> 位（在 <code>w = 1.0</code> 处相邻两个可表示数间距 <code>ULP = 2⁻⁷ = 0.0078125</code>）。当单步更新量 <code>|η · g| &lt; ULP / 2</code> 时，直接加到 BF16 权重上会被就近舍入（RTNE）静默吞掉归零；保留 23 位尾数的 <strong>FP32 主权重</strong> 才能持续累积微小的梯度更新。</p></details>',
    '    </li>',
    '    <li><span class="badge-diff">★★☆</span> 假设某权重参数当前幅值为 <code>w = 4.0</code>（落在区间 <code>[4, 8)</code>），使用纯 BF16（7 位尾数）与确定性 RTNE 更新，学习率 <code>η = 2 × 10⁻⁴</code>。请计算此时 <code>ULP_BF16(4.0)</code> 以及会被静默清零的最大梯度幅度 <code>|g|_dead</code>；如果改用随机舍入，梯度 <code>g = +20.0</code> 在单步内向上跳升 1 个 ULP 的概率是多少？',
    '      <details><summary>展开参考解答</summary><p>在 <code>w = 4.0 = 2²</code> 处，<code>ULP_BF16(4.0) = 2^(2 - 7) = 2⁻⁵ = 0.03125</code>，RTNE 吸收死区为 <code>ULP / 2 = 0.015625</code>。当 <code>η = 2 × 10⁻⁴</code> 时，所有满足 <code>|g| ≤ 0.015625 / (2 × 10⁻⁴) = 78.125</code> 的梯度都会被清零！改用随机舍入时，<code>g = +20.0</code> 对应步长 <code>Δw = 4 × 10⁻³</code>，单步向上跳升 1 个 ULP（<code>+0.03125</code>）的概率为 <code>p = 0.004 / 0.03125 = 0.128 = 12.8%</code>，数学期望精确等于 <code>0.128 × 0.03125 = +0.004 = Δw</code>，彻底消除死区。</p></details>',
    '    </li>',
    '    <li><span class="badge-diff">★★☆</span> 某工程师把 DeepSeek-V3 的 MLA 模型接入 MuonClip（<code>τ = 100</code>），在某步观测到第 17 号注意力头的最大注意力分数飙升至 <code>S_max^(17) = 625</code>。请精确算出该步应施加在 <code>W_17^{UQ}</code>、<code>W_17^{UK}</code>、<code>W_17^{QR}</code> 与跨头共享矩阵 <code>W^{KR}</code> 上的缩放系数。',
    '      <details><summary>展开参考解答</summary><p>总缩放比 <code>η_17 = τ / S_max^(17) = 100 / 625 = 0.16</code>。对于每头独立的 NoPE 内容投影矩阵，对称施加平方根缩放：<code>W_17^{UQ} × √0.16 = 0.40</code>、<code>W_17^{UK} × 0.40</code>（乘积缩小 <code>0.16×</code>）。对于跨全部 128 头共享的 RoPE 键矩阵，必须保持 <strong><code>W^{KR} × 1.00</code></strong> 不动以保护其余 127 个头，把全部 <strong><code>η_17 = 0.16</code></strong> 单独乘在私有矩阵 <code>W_17^{QR}</code> 上。操作完成后，第 17 号头内容与 RoPE 两路点积同步缩放 <code>0.16×</code>，峰值精确回落至 <code>625 × 0.16 = 100.0 = τ</code>。</p></details>',
    '    </li>',
    '    <li><span class="badge-diff">★★★</span> 在 NVFP4 预训练的 <code>Wgrad = dYᵀ X</code> 计算前，为什么随机 Hadamard 变换（RHT）不会改变最终精确矩阵乘积，且为何能够大幅降低 <code>E2M1</code> 4-bit 量化信噪比误差？',
    '      <details><summary>展开参考解答</summary><p>设 <code>dY ∈ R^(T × d_out)</code>、<code>X ∈ R^(T × d_in)</code>，权重梯度 <code>Wgrad = dYᵀ X</code> 的内积归约轴是 Token 维 <code>T</code>（行维）。构造随机正交矩阵 <code>Q = H_d D_s</code>（归一化 Walsh-Hadamard 阵乘以随机 <code>±1</code> 符号对角阵，满足 <code>Qᵀ Q = I</code>），沿归约维对两张输入同时左乘 <code>Q</code>，立刻有代数恒等式 <strong><code>(Q dY)ᵀ (Q X) = dYᵀ (Qᵀ Q) X = dYᵀ X</code></strong>，精确结果严格零误差！在数值物理上，正交旋转将极少数极端离群 Token 或梯度尖峰的能量均匀分散到 16 元素量化块内的全部位置，大幅压缩块内峰值因子（<code>max / rms</code>），从而避免粗糙的 <code>E2M1</code> 4-bit 网格被单个离群极值撑爆导致其余元素集体塌陷归零。</p></details>',
    '    </li>',
    '    <li><span class="badge-diff">★★☆</span> 假设某 <code>8,192</code> 卡集群实测 <code>MTBF_cluster = 360 min</code>（6 小时）。如果从同步 PFS 快照（<code>C_ckpt = 4.5 min</code>）升级到异步内存快照（<code>C_ckpt = 0.18 min = 10.8 s</code>），根据 Young-Daly 模型，最优快照周期 <code>T_opt</code> 与理论最小算力浪费率 <code>W_min</code> 分别如何变化？每天能为这 8,192 张卡多挽回多少 GPU 小时？',
    '      <details><summary>展开参考解答</summary><p>同步 PFS：<code>T_opt = √(2 × 4.5 × 360) = √3240 = 56.92 min</code>，浪费率 <code>W_min = √(9 / 360) = 15.81%</code>。升级异步快照（<code>0.18 min</code>）后：<code>T_opt = √(2 × 0.18 × 360) = √129.6 = 11.38 min</code>，浪费率暴跌 <code>5.0×</code> 至 <strong><code>3.16%</code></strong>！净挽回集群算力占比 <code>15.81% - 3.16% = 12.65%</code>，折合 8,192 张卡每天（<code>196,608 GPU·h</code>）多挽回高达 <strong><code>24,871 GPU 小时/天</code></strong>——相当于白白多出一千多张满载算力卡！</p></details>',
    '    </li>',
    '  </ol>',
    '</div>',

    '<h3 id="b3-refs">4. 参考文献</h3>',
    '<ol class="ref-list">',
    '  <li><span class="ref-venue">Apache-2.0 · 2026</span><strong>李博杰 (Bojie Li)</strong>：《深入理解 AI Infra：量化分析与系统设计》（低精度硬件数值与大规模训练系统稳定性分析），<a href="https://github.com/bojieli/ai-infra-book" target="_blank" rel="noopener noreferrer">github.com/bojieli/ai-infra-book</a> · <a href="https://bojieli.github.io/ai-infra-book/" target="_blank" rel="noopener noreferrer">在线版</a>（完整致谢见 <a href="#references">参考文献与原著致谢</a>）。</li>',
    '  <li><span class="ref-venue">DeepSeek 2024–2025</span><strong>DeepSeek-V3 FP8 &amp; DeepGEMM</strong>: DeepSeek-AI. <em>DeepSeek-V3 Technical Report</em> (<a href="https://arxiv.org/abs/2412.19437" target="_blank" rel="noopener noreferrer">arXiv:2412.19437</a>) · <em>DeepGEMM FP8 Kernels</em> (<a href="https://github.com/deepseek-ai/DeepGEMM" target="_blank" rel="noopener noreferrer">github.com/deepseek-ai/DeepGEMM</a>).</li>',
    '  <li><span class="ref-venue">NVIDIA 2025–2026</span><strong>NVIDIA NVFP4 Pretraining &amp; MXFP4 Comparison</strong>: NVIDIA Research. <em>Pretraining Large Language Models with NVFP4</em> (v1 Sep 2025 / v2 Mar 2026, <a href="https://arxiv.org/abs/2509.25149" target="_blank" rel="noopener noreferrer">arXiv:2509.25149</a>) · <em>NVFP4 Technical Blog</em> (<a href="https://developer.nvidia.com/blog/introducing-nvfp4-for-efficient-and-accurate-low-precision-inference/" target="_blank" rel="noopener noreferrer">developer.nvidia.com/blog/introducing-nvfp4...</a>) · <em>Megatron Core v0.21.0</em> (MXFP8 LM-Head for FP4 &amp; Batch-Invariant Deterministic Training, <a href="https://github.com/NVIDIA/Megatron-LM/releases" target="_blank" rel="noopener noreferrer">GitHub Releases</a>).</li>',
    '  <li><span class="ref-venue">2026 FP4 Frontier</span><strong>Quartet II, Native MXFP4 (MI355X) &amp; Full-Stack FP4</strong>: Andrei Panferov et al. <em>Quartet II: Accurate LLM Pre-Training in NVFP4 by Improved Unbiased Gradient Estimation</em> (<a href="https://arxiv.org/abs/2601.22813" target="_blank" rel="noopener noreferrer">arXiv:2601.22813</a>) · AMD &amp; Penn State <em>Pretraining Large Language Models with MXFP4 on Native FP4 Hardware</em> (<a href="https://arxiv.org/abs/2605.09825" target="_blank" rel="noopener noreferrer">arXiv:2605.09825</a>) · <em>Full-Stack FP4: Stable LLM Pretraining with Quantized Projections, Optimizer States, and Attention</em> (<a href="https://arxiv.org/abs/2607.04422" target="_blank" rel="noopener noreferrer">arXiv:2607.04422</a>).</li>',
    '  <li><span class="ref-venue">Cursor 2025</span><strong>Cursor Engineering — Custom MXFP8 MoE Kernels</strong>: Production Blackwell OCP MXFP8 (<code>block-32 E8M0</code>) <code>1.5×</code> MoE Training Speedup. <a href="https://cursor.com/blog/kernels" target="_blank" rel="noopener noreferrer">cursor.com/blog/kernels</a></li>',
    '  <li><span class="ref-venue">ICLR 2025 / Oct 2026</span><strong>Precision &amp; Mixed-Precision Pretraining Scaling Laws</strong>: Tanishq Kumar et al. <em>Scaling Laws for Precision</em> (<a href="https://arxiv.org/abs/2411.04330" target="_blank" rel="noopener noreferrer">arXiv:2411.04330</a>) · <em>Mixed Precision Scaling Laws for Quantized Pretraining</em> (<a href="https://arxiv.org/abs/2610.17637" target="_blank" rel="noopener noreferrer">arXiv:2610.17637</a>, <code>11×</code> lower MSE &amp; compute-increasing optimal precision).</li>',
    '  <li><span class="ref-venue">arXiv 2025 / Dec 2026</span><strong>Moonlight (Muon Scaling) &amp; Small-Block BF16 NS Silent Failure</strong>: Jingyuan Liu et al. <em>Muon is Scalable for LLM Training</em> (<a href="https://arxiv.org/abs/2502.16982" target="_blank" rel="noopener noreferrer">arXiv:2502.16982</a>) · Wang, Brunswic &amp; Sengupta <em>Small-Block BF16 Newton-Schulz Silent Divergence in Muon</em> (2026-12-04, <a href="https://arxiv.org/abs/2612.08388" target="_blank" rel="noopener noreferrer">arXiv:2612.08388</a> · <a href="https://papers.cool/arxiv/2612.08388" target="_blank" rel="noopener noreferrer">papers.cool</a>).</li>',
    '  <li><span class="ref-venue">2025–2026 Post-Muon</span><strong>Polar Express, NorMuon &amp; Dion3</strong>: Noah Amsel et al. <em>The Polar Express: Optimal Matrix Sign Methods and Their Application to the Muon Algorithm</em> (<a href="https://arxiv.org/abs/2505.16932" target="_blank" rel="noopener noreferrer">arXiv:2505.16932</a>) · <em>NorMuon: Making Muon More Efficient and Scalable</em> (<a href="https://arxiv.org/abs/2510.05491" target="_blank" rel="noopener noreferrer">arXiv:2510.05491</a>) · Microsoft / Dao-AILab <em>Dion3: Full-Stack Orthogonal Updates</em> (<a href="https://arxiv.org/abs/2608.11612" target="_blank" rel="noopener noreferrer">arXiv:2608.11612</a> · <a href="https://github.com/microsoft/dion" target="_blank" rel="noopener noreferrer">GitHub</a>).</li>',
    '  <li><span class="ref-venue">Moonshot AI 2025</span><strong>Kimi K2 (MuonClip &amp; QK-Clip τ=100)</strong>: Moonshot AI. <em>Kimi K2: Open Agentic Intelligence</em>. <a href="https://arxiv.org/abs/2507.20534" target="_blank" rel="noopener noreferrer">arXiv:2507.20534</a></li>',
    '  <li><span class="ref-venue">arXiv 2024</span><strong>SOAP (Shampoo + Adam in Eigenbasis)</strong>: Nikhil Vyas et al. <em>SOAP: Improving and Stabilizing Shampoo using Adam</em>. <a href="https://arxiv.org/abs/2409.11321" target="_blank" rel="noopener noreferrer">arXiv:2409.11321</a></li>',
    '  <li><span class="ref-venue">Zhipu AI 2025</span><strong>GLM-4.5 (Large-Scale Muon + FP8 Stability)</strong>: Zhipu AI. <em>GLM-4.5: Agentic, Reasoning, and Coding (ARC) Foundation Models</em>. <a href="https://arxiv.org/abs/2508.06471" target="_blank" rel="noopener noreferrer">arXiv:2508.06471</a></li>',
    '  <li><span class="ref-venue">NSDI 2025</span><strong>ByteCheckpoint</strong>: Borui Wan et al. <em>ByteCheckpoint: A Unified Checkpointing System for Large Foundation Model Development</em>. <a href="https://arxiv.org/abs/2407.20143" target="_blank" rel="noopener noreferrer">arXiv:2407.20143</a></li>',
    '  <li><span class="ref-venue">SOSP 2025 / Meta PyTorch</span><strong>ByteRobust &amp; PyTorch TorchFT</strong>: ByteDance <em>Robust LLM Training Infrastructure at ByteDance (ByteRobust)</em> (<a href="https://arxiv.org/abs/2509.16293" target="_blank" rel="noopener noreferrer">arXiv:2509.16293</a>) · Meta PyTorch <em>TorchFT</em> (<a href="https://github.com/meta-pytorch/torchft" target="_blank" rel="noopener noreferrer">github.com/meta-pytorch/torchft</a>).</li>',
    '  <li><span class="ref-venue">Meta 2024 / DSN 2026</span><strong>Meta Llama-3 16K H100 Failure Taxonomy &amp; GPU SDC Forensics</strong>: Llama-3 (<a href="https://arxiv.org/abs/2407.21783" target="_blank" rel="noopener noreferrer">arXiv:2407.21783</a>) · GPU SDC 2025 (<a href="https://arxiv.org/abs/2502.12340" target="_blank" rel="noopener noreferrer">arXiv:2502.12340</a>) · <em>The Anatomy of Silent Data Corruption</em> (<a href="https://arxiv.org/abs/2605.04213" target="_blank" rel="noopener noreferrer">arXiv:2605.04213</a>, <code>1.01%</code> NaN/±Inf vs <code>99%</code> silent finite corruptions).</li>',
    '</ol>'
  ].join('\n');

  guide.registerChapters([
    {
      id: 'b1',
      track: 'training',
      code: 'B1',
      title: '现代大模型架构深度解析：MLA、稀疏/混合线性、MoE 与 MTP',
      subtitle: 'Modern LLM Architecture Deep Mechanics: MLA, Sparse/Hybrid, MoE & MTP',
      difficulty: 3,
      readMinutes: 34,
      roles: ['架构 / 预训练工程师', 'AI Infra / 系统工程师'],
      prerequisites: [
        { label: 'F2 · 标准 Transformer 与 KV Cache', href: '#f2' },
        '已了解 GPU HBM 带宽墙、屋顶线模型与 KV Cache 显存账本（建议先读 A1 / A3）',
        '理解基础混合精度（BF16 / FP8）与稀疏条件计算概念'
      ],
      keyTakeaways: [
        '现代 Transformer 块通过 Zero-Centered RMSNorm、QK-Norm、ResFormer 值残差、Soft-Capping 与 SwiGLU 8/3 参数守恒，在 100+ 层深度与 20T+ tokens 训练中维持高秩稳态',
        'DeepSeek-V3 MLA 以 512+64 维潜变量压缩与解耦共享 RoPE 将 BF16 KV 压至 70,272 B/tok（缩小 56.89×），FlashMLA FP8 为 656 B/层（128K 仅 5.24 GB）；但必须区分 Prefill 解压（规避 4.00× NoPE / 3.40× 总核 FLOP 陷阱）与 Decode 吸收（AI 1.00→424.59 FLOPs/B）',
        '256K–1M+ 超长上下文已收敛为两条正交路线：原生可训练稀疏（NSA 组共享、MoBA、DeepSeek-V3.2 DSA FP8 闪电索引器）与混合线性（Qwen3-Next 3:1 GDN 仅 3.26 GB@128K、Kimi Linear 3:1 KDA+MLA -75% KV 且 1M TPOT 提速 6.3×）',
        '细粒度共享 MoE 结合 MegaBlocks Dropless Grouped GEMM（0.00% 丢弃）、无辅助损失动态偏置路由（s+b 选人与原始 s 加权解耦）及因果顺序 MTP，实现训练表征与推理原生投机解码双赢'
      ],
      html: b1Html
    },
    {
      id: 'b2',
      track: 'training',
      code: 'B2',
      title: '5D 分布式并行、激活重算与集群显存精确建模',
      subtitle: '5D Distributed Parallelism, Activation Checkpointing & Exact Memory',
      difficulty: 3,
      readMinutes: 32,
      roles: ['架构 / 预训练工程师', 'AI Infra / 系统工程师'],
      prerequisites: [
        '理解反向传播前向激活保存机制与集合通信原语（AllReduce / AllGather / ReduceScatter / All-to-All）',
        '已掌握机内 NVLink 与跨机 InfiniBand 的带宽层级差异及屋顶线建模（参考 A1 / A5）',
        '熟悉现代 Transformer 与 MoE 层矩阵结构（参考 B1）'
      ],
      keyTakeaways: [
        '混合精度训练的静态状态显存为 AdamW 16Ψ（Llama-3 70B 全集群 1,128.86 GB）vs Muon 12Ψ（理想 846.64 GB / 混合 855.06 GB）；单卡常因激活而非权重 OOM——Korthikanti 精确公式揭示 8K 序列无重算高达 237.57 GB（90.40% 来自注意力），开启 SP + 选择性注意力重算以 +4.76% FLOPs 压回 22.82 GB',
        'ZeRO-1/2 每步跨机通信 2Ψ BF16 元素（4Ψ 字节 = 4.13 GB），ZeRO-3 / FSDP2 为 3Ψ 元素（6Ψ 字节 = 6.20 GB，1.5×）；FSDP2 逐参数 DTensor 消除 FSDP1 FlatParameter 碎片并原生组合 2D/3D DeviceMesh',
        'Megatron TP+SP 将 4 次 AllReduce 拆为 4 次 AllGather + 4 次 ReduceScatter，通信量严格守恒在 8((t-1)/t)bsh BF16 元素（16((t-1)/t)bsh 字节 = 939.52 MB/层）同时切分 10 sbh 激活并严锁机内 NVLink 域',
        '在 PP=8, M=32, F=1, B_tot=2(B_in=1, W=1) 标尺下，流水线气泡从 1F1B 的 17.9% 演化至 ZB1P 6.8%、ZB2P/ZBV 0.0%（ZBV 通过 Optimizer Post-Validation 消除全局梯度范数同步）；DualPipe 以 5.9% 气泡（2×权重）掩盖 EP 通信，DualPipeV 以 6.8% 气泡将权重降回 1×'
      ],
      html: b2Html
    },
    {
      id: 'b3',
      track: 'training',
      code: 'B3',
      title: '低精度数值、下一代优化器与大规模训练稳定性',
      subtitle: 'Low-Precision Numerics, Next-Gen Optimizers & Training Stability',
      difficulty: 3,
      readMinutes: 30,
      roles: ['架构 / 预训练工程师', 'AI Infra / 系统工程师'],
      prerequisites: [
        '理解 IEEE-754 浮点尾数、指数动态范围与 GPU Dense 算力口径（参考 A1）',
        '已掌握 AdamW 16Ψ 静态显存账本与 5D 并行分布式训练通信基础（参考 B2）',
        '熟悉 MLA 解耦 RoPE 维度与注意力 Logit 缩放机制（参考 B1）'
      ],
      keyTakeaways: [
        'BF16 在 1.0 处的 ULP 为 2⁻⁷ = 0.0078125，η=10⁻⁴ 时 |g| ≤ 39.0625 的更新会被 RTNE 静默清零；DeepSeek-V3 用全链路 E4M3 在线 1×128 / 128×128 分块与每 N_C=128 元素 FP32 CUDA Core 提升修复 Hopper WGMMA ~14-bit 累加缺陷，相对 BF16 损失差 <0.25%',
        'Blackwell 时代推进至 OCP MXFP8（8.25 b/elem）与 NVIDIA NVFP4 预训练（0.5625 B 两级 16 元素 E4M3+FP32 缩放、2D 权重块转置一致性、Wgrad 随机 Hadamard 变换与无偏随机舍入 Var ≤ Δ²/4）',
        'Muon 通过 5 步五次 Newton-Schulz 将 2D 动量矩阵条件数从 56.9× 压至 1.76× 并以 0.2·√max(A,B) 对齐 AdamW RMS（静态状态 16Ψ→12Ψ）；Kimi K2 MuonClip（QK-Clip τ=100）按头缩放并对 MLA 共享 k^R 做非对称切分，1.04T MoE 15.5T tokens 零 Loss Spike',
        '面对万卡 186 min 级群 MTBF 与 80.57% Straggler 概率，必须以四类 Loss Spike 取证（Logit 爆炸、z-loss、β₂ 滞后、BF16 死区/SDC）配合异步 ByteCheckpoint、Gemini RDMA 热恢复（>13×）、ByteRobust 与 TorchFT 构建端到端容错闭环'
      ],
      html: b3Html
    }
  ]);
})(typeof window !== 'undefined' ? window : globalThis);
