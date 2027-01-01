/* ==========================================================================
   LLM Engineering Guide v3 — Track B (Model Training) Part 3: B7, B8
   Registers 'b7', 'b8' chapters on window.LLMGuide
   ========================================================================== */
(function (global) {
  'use strict';

  var guide = global.LLMGuide;
  if (!guide || typeof guide.registerChapters !== 'function') return;

  /* ------------------------------------------------------------------------
     Chapter B7: 中小团队微调实战：最小训练循环、PEFT（LoRA/QLoRA）与对齐入门
     ------------------------------------------------------------------------ */
  var b7Html = [
    '<div class="reading-guide">',
    '  <p class="reading-guide-title">阅读指引 · 本章定位、前置知识与中小团队落地主线</p>',
    '  <p><strong>适用读者</strong>：后端 / 全栈转大模型工程师、中小团队算法 / 后训练工程师，以及希望在进入万卡 5D 并行（<a class="cross-link" href="#b2">↗ B2</a>）和在线强化学习（<a class="cross-link" href="#b4">↗ B4</a>）之前先跑通单卡/单机微调闭环的开发者。建议先阅读 <a class="cross-link" href="#f1">↗ F1 分词与 Chat Template</a>、<a class="cross-link" href="#f2">↗ F2 Transformer 前向与 CE 损失</a> 与 <a class="cross-link" href="#f3">↗ F3 GPU 与浮点精度</a>。</p>',
    '  <ul>',
    '    <li><strong>核心主线</strong>：补齐 Track B 的入门实战链路——从 <strong>85 行标准 PyTorch DDP 最小训练循环与 3 项必跑 Sanity Check</strong> 出发，拆解 <strong>PEFT 参数高效微调（LoRA / rsLoRA / QLoRA / DoRA）</strong> 与 <code>1×24GB / 1×80GB / 8×80GB</code> 显存账本，讲透 <strong>Chat Template、Assistant-Only 掩码与防灾难性遗忘</strong>，梳理适合中小团队的主流微调框架，并完成<strong>指令与偏好数据构建、标量 Reward Model（Bradley-Terry）与安全拒答对齐入门</strong>。</li>',
    '    <li><strong>交互实验与进阶衔接</strong>：本章内嵌 <strong>Lab 2（PEFT / LoRA &amp; QLoRA 显存估算模式）</strong>，可直接核验单卡显存边界；掌握本章后再向上阅读 <a class="cross-link" href="#b8">↗ B8 通用评测、多模态训练与模型融合</a> 以及 <a class="cross-link" href="#b1">↗ B1–B6</a> 大规模预训练与 RLVR 章节会更顺畅。</li>',
    '  </ul>',
    '</div>',

    '<div class="problem-opener">',
    '  <p class="problem-opener-label">OPENING ENGINEERING PUZZLE · 开篇中小团队真实微调困境</p>',
    '  <p><strong>困境一（8B 全参微调需要 128.5 GB，单卡 24 GB / 80 GB 立刻 OOM）</strong>：假设团队只有 <strong><code>1×24 GB RTX 4090</code></strong>（或 <code>1×80 GB A100/H100</code>，最多一台 8 卡节点）和 <code>20,000</code> 条垂直领域工单与代码问答数据。如果直接启动 <code>Llama-3 8B</code>（<code>Ψ = 8.03B</code>）的全参数 BF16 AdamW 微调，连第一个 Batch 都还没跑完就会报 <code>CUDA Out of Memory</code>——按混合精度静态账本 <code>16Ψ</code> 估算，仅权重、梯度、FP32 主权重与 AdamW 动量就要占掉 <strong><code>128.5 GB</code></strong>（还没算激活值与 CUDA 运行时）。为什么 <strong>LoRA（<code>r = 16</code> 全线性层）</strong> 能把静态显存压到 <strong><code>16.73 GB</code></strong>，叠加 <strong>QLoRA（NF4 + Double Quantization）</strong> 更能压进 <strong><code>6.37 GB</code></strong>，让单张 24 GB 显卡在不明显损失精度的前提下微调 8B 甚至 14B 模型？</p>',
    '  <p><strong>困境二（Loss 一路下降，上线却遗忘通用能力、输出停不下来、动辄拒答）</strong>：另一位同事借来 8 卡节点跑完 5 个 Epoch 的全参 SFT，训练损失从 <code>2.1</code> 降到 <code>0.18</code>，上线却接连出问题：模型回答完停不下来（缺 EOS 终止符）、写 JSON 时把原本的通用编程能力忘掉一大半（灾难性遗忘），用户问一句<em>“Linux 里怎么 kill 掉一个僵尸进程？”</em>居然回复<em>“作为 AI 助手，我不能提供涉及伤害或杀害的指导”</em>（安全过度拒答）。本章将从第 0 步 Sanity Check 开始，搭建一条干净、可复现且安全边界可控的中小团队微调与对齐管线。</p>',
    '</div>',

    '<h2 id="b7-minimal-loop">一、最小端到端单机/多卡训练循环与三项必跑 Sanity Check</h2>',
    '<p>不少初学者直接从现成脚手架跳进高层 <code>Trainer</code> 或万卡 5D 并行框架（<a class="cross-link" href="#b2">↗ B2</a>），一旦遇到显存泄漏、梯度 <code>NaN</code>、多卡反而比单卡慢或指标不动，就因为黑盒太厚而无从下手。实际上，从 1 张 4090 到 8 张 H100，只要模型能放进单卡并通过标准数据并行（DDP）切分样本，现代大模型训练循环的核心骨架只需要<strong>约 85 行纯 PyTorch 代码</strong>。决定它能否稳定跑在生产环境里的，是下面 <strong>7 条基本工程不变量</strong>。</p>',

    '<h3 id="b7-ddp-anatomy">1. 85 行标准 PyTorch DDP 循环的 7 条工程不变量</h3>',
    '<ul>',
    '  <li><strong>① <code>DistributedDataParallel (DDP)</code> 与 <code>sampler.set_epoch(epoch)</code></strong>：每张 GPU 持有完整模型副本、读取互不重叠的样本分片，反向传播时经 NCCL <code>AllReduce</code> 同步平均梯度。工程上最常漏写的是每轮开头的 <code>train_sampler.set_epoch(epoch)</code>——漏掉它会导致每个 Epoch 所有卡重复看到相同的样本顺序，浪费多轮迭代的多样性。</li>',
    '  <li><strong>② <code>torch.amp.autocast("cuda", dtype=torch.bfloat16)</code></strong>：在 Ampere（RTX 3090 / A100）及更新架构上优先用 <strong>BF16</strong> 而非 FP16。如 <a class="cross-link" href="#f3">↗ F3 浮点格式</a> 与 <a class="cross-link" href="#b3">↗ B3 混合精度</a> 所示，BF16 与 FP32 同为 8 位指数（最大可表示 <code>3.39×10³⁸</code>），无需像 FP16 那样挂载 <code>GradScaler</code> 做动态 Loss Scaling 防下溢；同时优化器主权重与动量保持 FP32，避免 BF16 7 位尾数吞掉小步更新。</li>',
    '  <li><strong>③ 梯度累积（Gradient Accumulation）与 <code>model.no_sync()</code> 通信抑制</strong>：单卡显存往往只放得下极小微批 <code>b = 1</code> 或 <code>b = 2</code>，而稳定收敛通常要求全局有效批达到 <code>64–256</code> 条样本（或 <code>128K–512K</code> Token）。连续累加 <code>K</code> 个微批梯度再执行一次 <code>optimizer.step()</code> 可等效放大批大小。<strong>关键性能细节</strong>：在 DDP 下如果直接连跑 <code>K</code> 次 <code>loss.backward()</code>，PyTorch 会在<strong>每个微步</strong>都触发跨卡 <code>AllReduce</code>。必须把前 <code>K - 1</code> 个微步放进 <code>with model.no_sync():</code>，只在第 <code>K</code> 个微步同步梯度，把通信量精确压低 <strong><code>K×</code></strong>（含变长 Assistant-Only 掩码时，还要按全局批次的有效 Token 总数归一，而非微批均值再平均，详见 <a class="cross-link" href="#b4">↗ B4 9.00× 权重畸变推导</a>）。</li>',
    '  <li><strong>④ <code>decay / no_decay</code> 精细参数分组</strong>：对所有参数一刀切加权重衰减（AdamW <code>weight_decay = 0.01–0.1</code>）会引入隐性隐患——<strong>1D 归一化缩放权重（<code>RMSNorm / LayerNorm</code>）与偏置项（<code>bias</code>）不应加 Weight Decay</strong>。原因很直接：RMSNorm 增益初始化为 <code>1.0</code>，持续衰减会把它往 <code>0</code> 拉，迫使下游线性层放大权重去补偿并引发激活漂移（也是 <a class="cross-link" href="#b1">↗ B1 Zero-Centered RMSNorm</a> 的设计出发点）。标准写法是按 <code>p.ndim &gt;= 2</code> 分出 <code>decay</code> 组，其余 1D 参数归入 <code>weight_decay = 0.0</code>。</li>',
    '  <li><strong>⑤ 先 <code>clip_grad_norm_</code> 再 <code>step()</code>，并记录裁剪前范数</strong>：在 <code>optimizer.step()</code> 前调用 <code>grad_norm = torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)</code>，并把返回值写入监控日志。一旦数据里混入坏样本、异常长文本或损坏掩码，<strong>裁剪前梯度范数尖峰（从正常 <code>0.5–1.5</code> 跳到 <code>&gt; 10</code>）往往比 Loss 上扬提前 5–20 步预警</strong>。</li>',
    '  <li><strong>⑥ Linear Warmup + Cosine Decay 学习率日程</strong>：前 <code>3%–5%</code> 优化步从 <code>0</code> 线性预热到峰值 <code>η_max</code>，让 AdamW 的二阶方差矩 <code>v_t</code> 在大步长更新前先稳定下来；随后沿余弦曲线平滑降至 <code>0.1 η_max</code>（继续预训练 CPT）或 <code>0</code>（短程 SFT）。</li>',
    '  <li><strong>⑦ 确定性 Checkpoint 与随机种子固化</strong>：保存检查点时同步落盘 <code>model</code>、<code>optimizer</code>、<code>scheduler</code>、<code>global_step</code> 与数据游标，并确保仅由 <code>rank == 0</code> 写盘后 <code>dist.barrier()</code>，避免多进程并发覆盖写坏文件。</li>',
    '</ul>',

    '<ol class="step-timeline">',
    '  <li class="step-item">',
    '    <div class="step-head"><span class="step-num">01</span><span class="step-title">清零梯度与微步循环切分</span><span class="step-badge">optimizer.zero_grad(set_to_none=True)</span></div>',
    '    <div class="step-body">使用 <code>set_to_none=True</code> 释放梯度张量引用（比填零省一次显存写带宽）。将 <code>K</code> 个微批分为前 <code>K-1</code> 步（套用 <code>model.no_sync()</code> 仅本地累加）与最后第 <code>K</code> 步（开启 DDP <code>AllReduce</code>）。</div>',
    '  </li>',
    '  <li class="step-item">',
    '    <div class="step-head"><span class="step-num">02</span><span class="step-title">BF16 前向与全局有效 Token 归一化损失</span><span class="step-badge">autocast(bf16) · sum / N_valid</span></div>',
    '    <div class="step-body">在 <code>torch.amp.autocast("cuda", dtype=torch.bfloat16)</code> 下前向计算 Logits；对 <code>labels != -100</code> 的有效位置求交叉熵和，除以当前全局累积批的有效 Token 总数后执行 <code>loss.backward()</code>。</div>',
    '  </li>',
    '  <li class="step-item">',
    '    <div class="step-head"><span class="step-num">03</span><span class="step-title">全局梯度裁剪与范数体检</span><span class="step-badge">clip_grad_norm_(1.0)</span></div>',
    '    <div class="step-body"><code>K</code> 个微步全部反传并完成 <code>AllReduce</code> 后，统一计算全局 L2 梯度范数并钳位在 <code>1.0</code>；同步记录 <code>pre_clip_grad_norm</code>，用于及早捕捉坏数据与学习率过大。</div>',
    '  </li>',
    '  <li class="step-item">',
    '    <div class="step-head"><span class="step-num">04</span><span class="step-title">参数更新、学习率推进与周期验证</span><span class="step-badge">step() → scheduler.step()</span></div>',
    '    <div class="step-body">执行 <code>optimizer.step()</code>（内部在 FP32 主权重上更新 <code>decay</code> 与 <code>no_decay</code> 两组参数），随后推进 Warmup + Cosine 学习率并按固定步数在独立验证集上评估 Loss 与格式化抽检。</div>',
    '  </li>',
    '</ol>',

    '<h3 id="b7-sanity-checks">2. 新模型 / 新数据集上卡前必跑的三项 Sanity Check</h3>',
    '<p>微调工程里最冤枉的算力浪费，往往不是硬件选贵了，而是标签错位 1 位或 Chat Template 掩码写反，却连续跑完 48 小时才在验收时发现模型根本没学进去。无论是从零训一个小模型，还是用 20K 业务数据微调 8B/32B 开源基座，<strong>正式开训前都值得花 5 分钟跑完以下三项 Sanity Check</strong>：</p>',

    '<div class="formula-card">',
    '  <div class="formula-header">',
    '    <span>训练启动体检三基准：初始交叉熵 <code>ln(V)</code>、全局有效批与单批过拟合收敛</span>',
    '    <span class="formula-tag">SANITY CHECK · B7</span>',
    '  </div>',
    '  <div class="formula-expr">' +
    '① 从零初始化理论首步损失：L_0 = -ln(1 / V) = ln(V)\n' +
    '   · V = 32,000  → L_0 ≈ 10.3735  |  V = 128,256 (Llama-3) → 11.7618  |  V = 151,936 (Qwen3) → 11.9312\n' +
    '② 有效全局批大小（样本/Token）：B_eff = W_dp × b_micro × K_accum,   T_eff = B_eff × S_seq\n' +
    '③ 单批 50 步过拟合检验：关闭 Dropout/WD，固定 1 个 microbatch 迭代 50 步 ⇒ 必须压至 L &lt; 0.05' +
    '</div>',
    '  <dl class="formula-legend">',
    '    <div><dt>ln(V)</dt><dd>随机初始化权重在词表 <code>V</code> 上接近均匀分布 <code>p_i ≈ 1/V</code> 时的香农交叉熵；若偏离超过 <code>±0.8</code> 说明输出头缩放、标签移位或词表 ID 映射有严重 Bug</dd></div>',
    '    <div><dt>SFT 首步损失</dt><dd>加载预训练基座做 SFT 时，首步有效助手 Loss 通常落在 <strong><code>1.2–2.8</code></strong>；若首步高达 <code>&gt; 6.0</code>，大概率是 Chat Template 特殊符错误、Tokenizer 错配或权重未正确加载</dd></div>',
    '    <div><dt>单批过拟合</dt><dd>30 秒内验证“前向—标签移位—掩码—反向—优化器更新”全链路无断路；若 50 步后仍卡在 <code>&gt; 0.5</code>，不应进入全量训练</dd></div>',
    '    <div><dt>梯度范数基线</dt><dd>首 100 步 <code>grad_norm</code> 应平滑回落并稳定在 <code>0.3–2.0</code>，<code>tokens/sec</code> 吞吐波动 <code>&lt; 5%</code>，且零 <code>NaN/Inf</code></dd></div>',
    '  </dl>',
    '  <p class="formula-intuition"><strong>直觉检验：</strong>单 Batch 50 步过拟合相当于训练管线的“最小单元测试”——如果一个 80 亿参数的模型连固定的 4 条样本都背不下来，代码里几乎一定存在梯度断开、参数未解冻、标签位移出错或批次全被 <code>-100</code> 掩空的硬伤，此时加数据或调学习率都没有意义。</p>',
    '</div>',

    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr><th scope="col">Sanity Check 项目</th><th scope="col">健康通过标准</th><th scope="col">异常指纹信号</th><th scope="col">优先排查项</th></tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>1. Step-0 初始损失检验</strong></td><td>从零训 <code>≈ ln(V) ± 0.5</code>；SFT 预训练基座 <code>1.2–2.8</code></td><td>SFT 首步 <code>&gt; 6.0</code>、直接为 <code>0.000</code> 或 <code>NaN</code></td><td>是否误对齐 <code>input_ids</code> 与 <code>labels</code>（忘记或重复 shift-by-1）、全序列被截断导致全 <code>-100</code>、或未加载正确 Tokenizer</td></tr>',
    '      <tr><td><strong>2. 单 Batch 50 步过拟合</strong></td><td>50 步内平滑跌破 <strong><code>&lt; 0.05</code></strong>（生成能逐字复现该条回复）</td><td>Loss 卡死不动、剧烈震荡或降到 <code>1.0</code> 停滞</td><td>检查 <code>requires_grad</code> 冻结状态、学习率是否为 <code>0</code>（Warmup 步数写错）、<code>optimizer.step()</code> 是否漏调或 <code>zero_grad()</code> 放错位置</td></tr>',
    '      <tr><td><strong>3. 前 100 步曲线与吞吐基线</strong></td><td><code>grad_norm</code> 稳在 <code>0.3–2.0</code>，LR 线性爬升，卡间吞吐一致</td><td><code>grad_norm</code> 频繁 <code>&gt; 10</code> / <code>NaN</code>，或 8 卡比 1 卡更慢</td><td>排查脏超长样本、是否误用 FP16 无 Scaler、是否漏加 <code>model.no_sync()</code> 导致每个微步都触发 <code>AllReduce</code></td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',

    '<details class="optional-deep deep-runbook">',
    '  <summary>5 分钟排障实录：为什么单 Batch 过拟合测试中 Loss 直接等于 <code>0.0</code>、<code>NaN</code> 或纹丝不动？</summary>',
    '  <div class="optional-deep-body">',
    '    <p>在中小团队微调代码评审中，绝大多数“模型不收敛”都出自下面五个隐蔽的小错：</p>',
    '    <ol>',
    '      <li><strong>标签位移重复或缺失（Double Shift / No Shift）</strong>：HuggingFace 的 <code>AutoModelForCausalLM.forward(input_ids, labels=labels)</code> <strong>内部已经自动执行了</strong> <code>logits[..., :-1, :]</code> 对齐 <code>labels[..., 1:]</code>。如果在 DataCollator 里手动把 <code>labels</code> 提前左移 1 位再传给模型，模型实际是在学预测“下下个 Token”（<code>x_(t+2)</code>），首步 Loss 会显著偏高且学不好。相反，手写 <code>F.cross_entropy</code> 时则必须手动执行一次 <code>shift_logits / shift_labels</code>。</li>',
    '      <li><strong>整条样本全为 <code>-100</code> 触发除零 <code>NaN</code></strong>：开启 Assistant-Only 掩码且设 <code>max_length = 1024</code> 时，若某条数据的用户 Prompt 本身就有 1,100 Token，右侧截断会把助手回复整个切掉，使微批内所有标签都是 <code>-100</code>，<code>F.cross_entropy(..., ignore_index=-100)</code> 会算出 <code>NaN</code>，一步反传即污染权重。</li>',
    '      <li><strong><code>warmup_steps</code> 写成总样本数而非优化器步数</strong>：若 20K 样本、有效批 64、训 2 Epoch，总优化步数仅 <code>625</code> 步；误把 <code>warmup_steps</code> 设成 <code>2000</code> 会导致全程学习率爬不到峰值的一半。</li>',
    '      <li><strong>LoRA 注入后忘记检查 <code>trainable params</code></strong>：<code>target_modules</code> 名字拼错（如 Qwen/Llama 用 <code>q_proj</code> 而 GPT-2/Falcon 用 <code>c_attn / query_key_value</code>），导致实际可训练参数为 0 或只命中极少数层。开训第一行应打印 <code>model.print_trainable_parameters()</code>。</li>',
    '      <li><strong>梯度累积步末忘记 <code>zero_grad()</code> 或把 <code>loss /= accum_steps</code> 算了两次</strong>：如果已按全局有效 Token 数做归一化，不能再额外除以 <code>accum_steps</code>，否则梯度会被二次缩小 <code>K</code> 倍。</li>',
    '    </ol>',
    '  </div>',
    '</details>',

    '<h2 id="b7-peft">二、PEFT 参数高效微调精解：LoRA、rsLoRA、QLoRA 与 DoRA</h2>',
    '<p>跑通最小训练循环后，紧接着就会撞上单卡显存墙：全参数微调一个 <code>8.03B</code> 模型仅静态状态就占 <strong><code>128.5 GB</code></strong>，<code>32B</code> 占 <strong><code>524.2 GB</code></strong>，<code>70.55B</code> 更是高达 <strong><code>1,128.8 GB</code></strong>，远超单张 24 GB 或 80 GB 显卡的显存容量。<strong>PEFT（Parameter-Efficient Fine-Tuning）</strong>的出发点很清晰：预训练基座已经掌握绝大部分语言与世界知识，适配特定领域或对齐格式所需的权重增量 <code>ΔW</code> 通常落在很低秩的子空间里。通过冻结庞大的原权重 <code>W_0</code>、只训练极少量低秩旁路参数，可以把最占显存的 <strong><code>12Ψ</code> 优化器状态与 <code>2Ψ</code> 梯度项削减 99% 以上</strong>。</p>',

    '<h3 id="b7-lora-math">1. LoRA 数学推导、零初始化原因、rsLoRA 缩放与全线性层注入</h3>',
    '<p>对预训练模型中任意一个线性层 <code>W_0 ∈ ℝ^(d_out × d_in)</code>，<strong>LoRA（Low-Rank Adaptation，Hu et al., ICLR 2022）</strong>冻结 <code>W_0</code>，在旁路并联两个低秩矩阵 <code>A ∈ ℝ^(r × d_in)</code>（降维）和 <code>B ∈ ℝ^(d_out × r)</code>（升维），其中秩 <code>r ≪ min(d_in, d_out)</code>（常见取 <code>8, 16, 32, 64</code>）。前向公式与核心细节如下：</p>',

    '<div class="formula-card">',
    '  <div class="formula-header">',
    '    <span>LoRA / rsLoRA / DoRA 统一前向方程、零初始化梯度流与推理零延迟融合</span>',
    '    <span class="formula-tag">PEFT MATH · B7</span>',
    '  </div>',
    '  <div class="formula-expr">' +
    '① 标准 LoRA：  h = W_0 x + (α / r) · B (A x),       初始化 A ~ Kaiming_Uniform,  B = 0\n' +
    '② rsLoRA：     h = W_0 x + (α / √r) · B (A x)       （高秩 r ≥ 64 稳定梯度方差，防退化）\n' +
    '③ DoRA 解耦：  W\' = m ⊙ (W_0 + (α/r) B A) / ‖W_0 + (α/r) B A‖_c  （幅值 m ∈ R^(1×d_out) 与方向解耦）\n' +
    '④ 推理零延迟： W_merged = W_0 + s · B A              （merge_and_unload() 后零额外算子与延迟）' +
    '</div>',
    '  <dl class="formula-legend">',
    '    <div><dt>为何 B=0, A≠0</dt><dd>保证第 0 步 <code>ΔW = BA = 0</code> 严格等价于原基座；同时反向传播 <code>∂L/∂B = s · g (Ax)ᵀ ≠ 0</code> 立即打破对称，如果误把 <code>A, B</code> 同时初始化为 0，两路梯度均为 0，永远学不动</dd></div>',
    '    <div><dt>α 与 r 搭配</dt><dd>标准 LoRA 常设 <code>α = 2r</code>（如 <code>r=16, α=32</code>，缩放 <code>s=2.0</code>）或 <code>α = r</code>；增大 <code>r</code> 到 <code>64–256</code> 时应开启 <code>use_rslora=True</code>（<code>s = α/√r</code>）避免 <code>1/r</code> 过度压缩梯度</dd></div>',
    '    <div><dt>全线性层注入</dt><dd>务必覆盖全部 7 个线性层 <code>q, k, v, o, gate, up, down</code>（PEFT 中 <code>target_modules="all-linear"</code>）；仅调 <code>q, v</code> 虽省参数却明显损失知识吸收与推理容量</dd></div>',
    '    <div><dt>学习率标尺</dt><dd>LoRA 参数量少且无预热旧动量，所需峰值学习率通常为全参 SFT 的 <strong><code>5×–10×</code></strong>（典型 <strong><code>1e-4 – 2e-4</code></strong> vs 全参 <code>1e-5 – 2e-5</code>）</dd></div>',
    '  </dl>',
    '  <p class="formula-intuition"><strong>参数量账本（Llama-3 8B，<code>L=32, d=4096, d_kv=1024, d_ff=14336</code>）：</strong>若只注入 <code>q, v</code> 两层（<code>r = 16</code>），可训练参数仅 <code>6.82M</code>（<code>0.085%</code>）；扩展到全部 7 个 Attention + MLP 线性层（<code>q, k, v, o, gate, up, down</code>），每层参数为 <code>81,920 × r</code>，跨 32 层在 <code>r = 16</code> 时也仅 <strong><code>41.94M</code></strong>（占 8.03B 的 <strong><code>0.52%</code></strong>），其完整 BF16+FP32 AdamW <code>16Ψ_lora</code> 状态仅占 <strong><code>0.67 GB</code></strong>（<code>r = 32</code> 为 <code>83.89M / 1.34 GB</code>）。正如 <a class="cross-link" href="#b4">↗ B4 LoRA Without Regret</a> 所指出的，全线性层注入配合足够学习率，不仅在 SFT 上接近全参效果，在在线 RL 阶段也能以约 <code>67%</code> 算力追平全参 RL。</p>',
    '</div>',

    '<h3 id="b7-qlora-dora">2. QLoRA（NF4 + Double Quantization + Paged AdamW）与 DoRA 深度拆解</h3>',
    '<p>BF16 LoRA 把 8B 的优化器状态从 <code>112 GB</code> 降到 <code>0.67 GB</code>，但冻结基座 <code>W_0</code> 在 BF16 下仍占 <code>16.06 GB</code>——换成 <code>14B</code>（<code>29.5 GB</code>）或 <code>32B</code>（<code>65.5 GB</code>），单张 24 GB 4090 连加载基座都会 OOM。<strong>QLoRA（Dettmers et al., NeurIPS 2023，<code>arXiv:2305.14314</code>）</strong>组合三项机制把 <code>W_0</code> 显存再压缩近 <strong><code>4×</code></strong>，并在前向与反向计算时按块即时反量化回 BF16 执行矩阵乘，使单卡 4-bit 微调几乎不掉精度：</p>',
    '<ul>',
    '  <li><strong>① NF4（4-bit NormalFloat）正态分位量化</strong>：预训练 LLM 的线性权重高度接近零均值正态分布 <code>w ~ N(0, σ²)</code>。传统均匀 INT4 在 <code>[-1, 1]</code> 上等距铺刻度，导致靠近 0 的高频权重挤在寥寥几格里、尾部刻度却很少用到。NF4 把标准正态分布等概率划分为 16 个分位桶（保留精确零点：负半轴 7 格、正半轴 8 格加 0 点），让每个 4-bit 码字承接<strong>相等的期望权重数量</strong>，在信息论意义下最小化量化误差。</li>',
    '  <li><strong>② Double Quantization（双重量化，再省 <code>0.373 bits/param</code>）</strong>：为防个别离群权重拉大整块量化步长，NF4 每 <code>B_1 = 64</code> 个权重配 1 个 FP32 缩放常数（<code>c_1</code>），仅这一层缩放元数据就占 <code>32 / 64 = 0.500 bits/param</code>（合计 <code>4.500 b/p</code>）。QLoRA 对每 <code>B_2 = 256</code> 个一级 FP32 常量再做一次 FP8 量化（配 1 个二级 FP32 常量），将开销降至 <code>8/64 + 32/(256×64) = 0.125 + 0.0020 = 0.1270 bits/param</code>，每参数净省 <strong><code>0.373 bits/param</code></strong>，综合显存压到 <strong><code>4.127 bits/param = 0.5159 B/param</code></strong>。</li>',
    '  <li><strong>③ Paged Optimizers（分页优化器）</strong>：即使开启梯度检查点（Gradient Checkpointing），遇到极少数超长序列时激活峰值仍可能冲破显存上限。QLoRA 借助 NVIDIA Unified Memory，在显存逼近满载时自动将 <code>Paged AdamW 8-bit</code> 优化器状态临时换出到主机内存，待参数更新时再换回 GPU，显著降低长尾 OOM 概率。</li>',
    '  <li><strong>④ DoRA（Weight-Decomposed Low-Rank Adaptation，ICML 2024，<code>arXiv:2402.09353</code>）</strong>：将权重增量拆为<strong>幅值变化 <code>ΔM</code></strong> 与<strong>方向变化 <code>ΔD</code></strong> 后可见，全参微调可以自由组合大方向调整和小幅值调整，而标准 LoRA 的幅值与方向强相关，限制了低秩表达力。DoRA 额外引入可学习的列幅值向量 <code>m</code>，让 LoRA 专注学归一化方向增量，仅增不到总参 <code>0.01%</code> 的参数且推理期同样可无损合并回 <code>W_merged</code>，在常识推理与代码微调上常带来 <code>+1%–3%</code> 增益（训练耗时约高 <code>15–25%</code>）。</li>',
    '</ul>',

    '<figure class="diagram-figure">',
    '  <div class="diagram-scroll">',
    '    <svg class="tech-diagram" viewBox="0 0 760 400" role="img" aria-label="图 B7-1：LoRA、QLoRA（NF4+DQ）与 DoRA 前向数据流与 Llama-3 8B 静态显存压缩对比图">',
    '      <defs>',
    '        <marker id="b7-f1-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-ink)" />',
    '        </marker>',
    '        <marker id="b7-f1-dash" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-line)" />',
    '        </marker>',
    '      </defs>',
    '      <rect x="0" y="0" width="760" height="400" rx="6" fill="var(--diag-bg)" />',
    '      <text x="380" y="28" text-anchor="middle" fill="var(--diag-ink)" font-size="15" font-weight="700">PEFT 架构对比：LoRA / QLoRA (NF4+DQ) / DoRA 与 8B 显存实账</text>',

    '      <rect x="20" y="128" width="90" height="72" rx="6" fill="var(--diag-slate)" stroke="var(--diag-slate-stroke)" stroke-width="1.5" />',
    '      <text x="65" y="158" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">输入激活 x</text>',
    '      <text x="65" y="182" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">BF16 [B,S,d]</text>',

    '      <rect x="140" y="54" width="246" height="86" rx="6" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.6" />',
    '      <text x="263" y="78" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">冻结基座主路 W_0 (无梯度/优化器)</text>',
    '      <text x="263" y="102" text-anchor="middle" fill="var(--diag-ink)" font-size="12">LoRA: BF16 权重 (2.00 B/param)</text>',
    '      <text x="263" y="124" text-anchor="middle" fill="var(--diag-ink)" font-size="12">QLoRA: NF4+DQ (0.516B) · 算时反量化</text>',

    '      <rect x="148" y="168" width="106" height="78" rx="6" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.6" />',
    '      <text x="201" y="194" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">低秩矩阵 A</text>',
    '      <text x="201" y="216" text-anchor="middle" fill="var(--diag-ink)" font-size="12">d_in → r (16)</text>',
    '      <text x="201" y="236" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">Kaiming 初始化</text>',

    '      <rect x="272" y="168" width="106" height="78" rx="6" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.6" />',
    '      <text x="325" y="194" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">低秩矩阵 B</text>',
    '      <text x="325" y="216" text-anchor="middle" fill="var(--diag-ink)" font-size="12">r → d_out</text>',
    '      <text x="325" y="236" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">全零初始化 (B=0)</text>',

    '      <rect x="414" y="104" width="154" height="106" rx="6" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.6" />',
    '      <text x="491" y="130" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">合并输出 + 可选 DoRA</text>',
    '      <text x="491" y="154" text-anchor="middle" fill="var(--diag-ink)" font-size="12">s = α/r (rsLoRA: α/√r)</text>',
    '      <text x="491" y="176" text-anchor="middle" fill="var(--diag-ink)" font-size="12">DoRA: m ⊙ 方向归一化</text>',
    '      <text x="491" y="198" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">推理 merge_and_unload()</text>',

    '      <rect x="602" y="128" width="138" height="72" rx="6" fill="var(--diag-slate)" stroke="var(--diag-slate-stroke)" stroke-width="1.5" />',
    '      <text x="671" y="158" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">输出 h = W\'x</text>',
    '      <text x="671" y="182" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">合并后 0 额外延迟</text>',

    '      <path d="M110 150 L124 150 L124 96 L136 96" fill="none" stroke="var(--diag-ink)" stroke-width="1.8" marker-end="url(#b7-f1-arrow)" />',
    '      <path d="M110 176 L128 176 L128 206 L144 206" fill="none" stroke="var(--diag-ink)" stroke-width="1.8" marker-end="url(#b7-f1-arrow)" />',
    '      <line x1="254" y1="206" x2="268" y2="206" stroke="var(--diag-ink)" stroke-width="1.8" marker-end="url(#b7-f1-arrow)" />',
    '      <path d="M386 96 L400 96 L400 138 L410 138" fill="none" stroke="var(--diag-ink)" stroke-width="1.8" marker-end="url(#b7-f1-arrow)" />',
    '      <path d="M378 206 L396 206 L396 176 L410 176" fill="none" stroke="var(--diag-ink)" stroke-width="1.8" marker-end="url(#b7-f1-arrow)" />',
    '      <line x1="568" y1="162" x2="598" y2="162" stroke="var(--diag-ink)" stroke-width="1.8" marker-end="url(#b7-f1-arrow)" />',

    '      <rect x="20" y="274" width="720" height="108" rx="6" fill="var(--diag-slate)" stroke="var(--diag-slate-stroke)" stroke-width="1.2" />',
    '      <text x="36" y="298" fill="var(--diag-ink)" font-size="13" font-weight="700">Llama-3 8B (Ψ = 8.03B, r = 16 全 7 线性层 = 41.94M) 静态显存直观对比</text>',

    '      <text x="36" y="324" fill="var(--diag-ink)" font-size="12">全参 BF16 AdamW (16Ψ)</text>',
    '      <rect x="204" y="311" width="380" height="16" rx="3" fill="var(--diag-coral)" stroke="var(--diag-coral-stroke)" stroke-width="1.2" />',
    '      <text x="594" y="324" fill="var(--diag-ink)" font-size="12" font-weight="700">128.5 GB (单卡 OOM)</text>',

    '      <text x="36" y="348" fill="var(--diag-ink)" font-size="12">BF16 LoRA (2Ψ + 16Ψ_L)</text>',
    '      <rect x="204" y="335" width="49" height="16" rx="3" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.2" />',
    '      <text x="263" y="348" fill="var(--diag-ink)" font-size="12" font-weight="700">16.73 GB (省 7.68×，1×24GB/80GB 可跑)</text>',

    '      <text x="36" y="372" fill="var(--diag-ink)" font-size="12">QLoRA NF4+DQ + BF16头</text>',
    '      <rect x="204" y="359" width="19" height="16" rx="3" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.2" />',
    '      <text x="233" y="372" fill="var(--diag-ink)" font-size="12" font-weight="700">6.37 GB (省 20.2×，单张 RTX 4090 充裕 17+ GB 留给激活)</text>',
    '    </svg>',
    '  </div>',
    '  <figcaption class="diagram-caption">图 B7-1：LoRA / QLoRA / DoRA 旁路低秩计算路径，以及 Llama-3 8B 从全参 128.5 GB 压至 QLoRA 6.37 GB 的静态显存实账。</figcaption>',
    '</figure>',

    '<h3 id="b7-sizing-matrix">3. 单卡 24 GB / 单卡 80 GB / 单机 8×80 GB 精确显存与吞吐决策表</h3>',
    '<p>中小团队选型最容易踩的坑，是把 <code>8B × 0.5 B = 4 GB</code> 当作 QLoRA 的全部显存——忽略了<strong>词嵌入层（Embedding）与输出头（LM Head）通常保留 BF16</strong>（Llama-3 8B 的 <code>128K × 4096 × 2 = 1.05B</code> 参数在 BF16 下额外占 <code>2.10 GB</code>）、LoRA 自身 <code>16Ψ_lora</code>、CUDA 上下文（<code>~1.0–1.5 GB</code>）以及长序列激活值。下表给出 <code>7B/8B、14B、32B、70B</code> 四大主力尺寸在全 7 线性层 <code>r = 16</code> 下的<strong>精确静态显存与硬件落点决策矩阵</strong>：</p>',

    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr>',
    '        <th scope="col">代表模型（总参 / <code>r=16</code> LoRA 参数）</th>',
    '        <th scope="col" class="num">全参 BF16 AdamW (<code>16Ψ</code>)</th>',
    '        <th scope="col" class="num">BF16 LoRA 静态 (<code>2Ψ+16Ψ_L</code>)</th>',
    '        <th scope="col" class="num">QLoRA NF4+DQ 静态（含 BF16 头）</th>',
    '        <th scope="col">1×24 GB (4090)</th>',
    '        <th scope="col">1×80 GB (A100/H100)</th>',
    '        <th scope="col">8×80 GB 节点</th>',
    '      </tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>Llama-3 8B</strong> (<code>8.03B</code> / <code>41.94M</code>, <code>0.52%</code>)</td><td class="num"><code>128.5 GB</code></td><td class="num"><code>16.73 GB</code></td><td class="num"><strong><code>6.37 GB</code></strong></td><td><strong>推荐 QLoRA</strong>（4K–8K 流畅）；BF16 LoRA 需 GC+短序列</td><td><strong>推荐 BF16 LoRA</strong>（高吞吐）；全参需 8-bit AdamW/GC</td><td>全参 DDP/FSDP2 极速收尾（分钟级）</td></tr>',
    '      <tr><td><strong>Qwen2.5-14B</strong> (<code>14.77B</code> / <code>68.81M</code>, <code>0.47%</code>)</td><td class="num"><code>236.3 GB</code></td><td class="num"><code>30.64 GB</code></td><td class="num"><strong><code>11.04 GB</code></strong></td><td><strong>仅 QLoRA + GC</strong>（2K–4K 稳跑）</td><td><strong>推荐 BF16 LoRA</strong>（4K–8K 充裕）</td><td><strong>推荐全参 FSDP2</strong> 或高并发 BF16 LoRA</td></tr>',
    '      <tr><td><strong>Qwen2.5-32B</strong> (<code>32.76B</code> / <code>134.22M</code>, <code>0.41%</code>)</td><td class="num"><code>524.2 GB</code></td><td class="num"><code>67.67 GB</code></td><td class="num"><strong><code>21.36 GB</code></strong></td><td>极限 OOM 边缘（仅 512–1K 调试）</td><td><strong>推荐 QLoRA</strong>（4K–8K 稳跑）；BF16 LoRA 仅贴边</td><td><strong>推荐全参 FSDP2 + GC</strong> 或 BF16 LoRA</td></tr>',
    '      <tr><td><strong>Llama-3 70B</strong> (<code>70.55B</code> / <code>207.09M</code>, <code>0.29%</code>)</td><td class="num"><code>1,128.8 GB</code></td><td class="num"><code>144.41 GB</code></td><td class="num"><strong><code>42.83 GB</code></strong></td><td>不可行</td><td><strong>仅 QLoRA + GC + Paged 8-bit</strong>（单卡上限）</td><td><strong>推荐 BF16 LoRA FSDP2</strong>（全参需多机或 CPU Offload）</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',
    '<p class="table-note">*吞吐经验规律：同硬件与批大小下，<code>BF16 LoRA</code> 步速约为全参训练的 <code>1.25×–1.50×</code>（省去大权重梯度写回与优化器更新）；<code>QLoRA NF4</code> 因每次前/反向需按 64 元素块反量化回 BF16，单步算力开销比 <code>BF16 LoRA</code> 慢约 <code>25%–35%</code>——因此只要显存装得下 <code>BF16 LoRA</code>，就无需强上 <code>QLoRA</code>；单卡显存吃紧时再切换 QLoRA。</p>',

    '<p>在下方交互式 <strong>Lab 2（单机/小集群 LoRA &amp; QLoRA 显存估算模式）</strong> 中，你可以直接选择 <code>RTX 4090 24GB / A100 80GB / H100 80GB</code> 与 <code>8B / 14B / 32B / 70B</code> 模型，实时切换全参、BF16 LoRA、NF4 QLoRA 与不同秩 <code>r</code>、序列长度及梯度检查点，立刻确认你的微调任务是否会 OOM（也可打开 <a class="cross-link" href="#labs/calc-2">↗ 独立实验室全屏视图</a>）：</p>',
    '<div class="lab-mount" data-lab="calc-2" data-mode="peft"></div>',

    '<details class="optional-deep deep-derivation">',
    '  <summary>NF4 正态分位点构造、Double Quantization 精确 <code>0.373 b/p</code> 推导与反量化吞吐瓶颈</summary>',
    '  <div class="optional-deep-body">',
    '    <p><strong>1. NF4 16 级非对称分位推导</strong>：设标准正态分布 <code>N(0, 1)</code> 的分位函数（逆 CDF）为 <code>Q_X(p)</code>。为了同时精确表示 <code>0</code> 且覆盖对称区间 <code>[-1, 1]</code>，NF4 将负半轴划分为 <code>2^(k-1) = 8</code> 个等概率区间（生成 <code>7</code> 个负值 + <code>0</code>），正半轴划分为 <code>2^(k-1) + 1 = 9</code> 个等概率区间（生成 <code>0</code> + <code>8</code> 个正值），再将两端的理论均值中点 <code>q_i = ½ [Q_X(i/(N+1)) + Q_X((i+1)/(N+1))]</code> 归一化到 <code>[-1, 1]</code>，得到查表码本（精确 16 个常数如 <code>-1.0, -0.6962, -0.5251, ..., 0.0, ..., +0.7230, +1.0</code>）。</p>',
    '    <div class="math-block">',
    '      <div>单层量化开销 (B_1 = 64)：  32 bits / 64 = 0.5000 bits/param   ⇒  总计 4.5000 bits/param</div>',
    '      <div>双重量化开销 (B_2 = 256)： 8 / 64 + 32 / (256 × 64) = 0.1250 + 0.001953 = 0.1270 bits/param</div>',
    '      <div>净节省元数据：             0.5000 - 0.1270 = 0.3730 bits/param  （65B 模型立省 3.03 GB）</div>',
    '    </div>',
    '    <p><strong>2. 为何 QLoRA 训练比 BF16 LoRA 慢约 30%？</strong>：在训练期的典型微批下，线性层 <code>Y = X Wᵀ</code> 处于算力受限或中等算术强度区。<code>bitsandbytes</code> 在每次前向和反向读取 <code>W_0</code> 时，都必须先做二级反量化（FP8 常量 → FP32 常量），再用 NF4 查表还原出临时 BF16 权重送入 cuBLAS GEMM，随后立刻释放。额外的反量化指令与临时缓冲分配带来约 <code>25%–35%</code> 的单步耗时；而 <code>Unsloth</code> 等工具通过把反量化、RoPE、RMSNorm 与 Cross-Entropy 融合进 Triton 内核，可挽回其中大部分开销并进一步压低激活峰值。</p>',
    '  </div>',
    '</details>',

    '<h2 id="b7-sft-hygiene">三、Chat Template、Assistant-Only Mask 与 SFT 过拟合/灾难性遗忘排障</h2>',
    '<p>中小团队微调失败最常见的原因，往往不是 LoRA 秩设小了，而是<strong>数据格式化与掩码处理中的静默偏差</strong>。预训练基座只熟悉纯文本续写，指令微调模型（Instruct）则依赖严格的特殊分隔符来区分角色边界（详见 <a class="cross-link" href="#f1">↗ F1 Chat Template</a>）。训练期与推理期的模板哪怕只差一个换行符或一个特殊 Token，输出质量都会明显下滑。</p>',

    '<h3 id="b7-template-mask">1. <code>apply_chat_template</code> 两大常见陷阱与 <code>-100</code> 助手掩码</h3>',
    '<ul>',
    '  <li><strong>陷阱一：双 BOS（Double BOS）与错配 EOS/EOT 导致答不完</strong>：Llama-3、Qwen2.5/3 等官方分词器的 <code>apply_chat_template(messages, tokenize=False)</code> 生成的字符串<strong>通常已经自带起始符</strong>（如 <code>&lt;|begin_of_text|&gt;</code>）。如果紧接着再调用默认 <code>tokenizer(text)</code>（其默认参数 <code>add_special_tokens=True</code>），就会在序列最前面重复塞入<strong>第二个 BOS</strong>，使训练与推理分布错位。同理，Llama-3 的对话结束符是 <code>&lt;|eot_id|&gt;</code>（ID <code>128009</code>）而非文档结束符 <code>&lt;|end_of_text|&gt;</code>（<code>128001</code>）；如果训练时把 <code>&lt;|eot_id|&gt;</code> 掩成了 <code>-100</code>，或者推理时未将其列入 <code>stop_token_ids</code>，模型答完就会继续模拟下一轮用户提问直到耗尽 <code>max_tokens</code>。现代版 <code>TRL</code> 的 <code>SFTTrainer</code> 会自动检查并补齐对话模板的终止符到 <code>eos_token_id</code>，但在手写脚本或切换冷门模型时仍应打印首条解码样本做人工复核。</li>',
    '  <li><strong>陷阱二：Assistant-Only Loss Masking（<code>ignore_index = -100</code>）与截断全空</strong>：多轮对话里，System Prompt、用户提问和工具返回的 JSON 都是外部输入条件，并非模型需要生成的文本。训练时只应对 <strong>Assistant 回复内容 + 紧随其后的轮次结束符（<code>&lt;|im_end|&gt; / &lt;|eot_id|&gt;</code>）</strong> 保留真实 Token ID 作为 <code>labels</code>，其余前缀与观测位置一律设为 <code>-100</code>。同时务必在预处理阶段<strong>过滤掉截断后有效助手 Token 数为 0 的样本</strong>，避免单个微批出现 <code>0 / 0</code> 触发 <code>NaN</code>。</li>',
    '  <li><strong>长短样本打包（Packing）与序列长度对齐</strong>：当样本长度方差较大时，直接 Padding 会浪费 <code>60–80%</code> 算力。开启 Packing 时应确认框架支持 <code>FlashAttention-2 varlen (cu_seqlens)</code> 块对角掩码与独立 <code>position_ids</code> 重置，并采用全局有效 Token 梯度归一化（完整推导见 <a class="cross-link" href="#b4">↗ B4 SFT 生产级工程卫生</a>）；同时开启长度按 64/128 对齐填充与多模态掩码保护，既能提升 Tensor Core 效率，也能避免变长内核触发内存异常或破坏视觉 Token 的双向注意。</li>',
    '</ul>',

    '<h3 id="b7-forgetting">2. SFT 过拟合、灾难性遗忘与 Replay Mix 配比实战</h3>',
    '<p>面对 <code>5K–50K</code> 条垂直领域样本，许多团队习惯照搬传统分类任务经验去跑 <code>5–10 Epochs</code> 并盯着训练 Loss 降到 <code>0.1</code> 以下。对自回归 LLM 而言，这通常会诱发两类问题：<strong>① 表面过拟合</strong>（验证 Loss 从第 2–3 Epoch 起呈 U 型反弹，生成变得僵硬死板、反复背诵模板句）；<strong>② 灾难性遗忘（Catastrophic Forgetting）</strong>（领域格式学对了，但通用推理、基础代码和指令遵循 <code>IFEval</code> 下滑 <code>5–15</code> 分）。行之有效的四条抗遗忘做法如下：</p>',
    '<ol>',
    '  <li><strong>严控 Epoch 与早停口径</strong>：指令 SFT 通常只需 <strong><code>1–3 Epochs</code></strong>（数据越精炼、分布越集中，Epoch 越少）；早停不要看训练 Loss，而应每 <code>0.5 Epoch</code> 跑一次<strong>领域验证集 + 通用回归代理集</strong>（详见 <a class="cross-link" href="#b8">↗ B8 CI 回归门禁</a>）。</li>',
    '  <li><strong>通用能力回放混合比（Replay Mix 10%–30%）</strong>：在垂直领域语料中按 <strong><code>10%–30%</code></strong> 混入与基座分布贴近的高质量通用多轮对话、代码与数学推理样本（如精选开源指令集或由原基座自蒸馏的通用对话），把参数锚定在预训练流形附近，防止非目标子空间被梯度冲刷。</li>',
    '  <li><strong>LoRA 天然正则化 + NEFTune 嵌入噪声</strong>：相比全参微调，冻结主干的 LoRA 本身就是很强的低秩正则约束（实证结论为“LoRA Learns Less and Forgets Less”）；在纯对话 SFT 中开启 <strong>NEFTune</strong>（对词嵌入向量注入均匀噪声 <code>U(-α/√(Ld), +α/√(Ld))</code>，典型 <code>α = 5</code>）可进一步抑制逐字背诵。</li>',
    '  <li><strong>区分 SFT 与继续预训练（CPT）的数据边界</strong>：如果业务需要向模型注入大量全新私有文档知识（如公司代码库或行业法规全书），不要硬塞进问答 SFT，而应先用纯文本做 <strong>CPT（Continued Pre-Training，混合 ≥30% 通用预训练回放 + 较低学习率）</strong>，再做轻量 SFT 激活对话格式。</li>',
    '</ol>',

    '<div class="compare-grid">',
    '  <div class="compare-col" data-tone="warn">',
    '    <p class="compare-col-title">反模式：新手最容易出错的朴素 SFT 配置</p>',
    '    <ul>',
    '      <li><strong>纯领域 5–10 Epoch</strong>：零通用回放数据，训练 Loss 压至 <code>0.15</code>，通用代码与数学能力大幅退步。</li>',
    '      <li><strong>全序列算损失 + 双 BOS</strong>：连 2,000 字 System Prompt 与用户 JSON 一起背，浪费容量且复读提问。</li>',
    '      <li><strong>LoRA 仅配 Q/V + 全参低 LR</strong>：<code>target_modules=["q_proj","v_proj"]</code> 配 <code>lr=1e-5</code>，学完几乎无变化。</li>',
    '      <li><strong>直接按训练 Loss 挑权重</strong>：选出过拟合最严重、上线爱死循环的末轮检查点。</li>',
    '    </ul>',
    '  </div>',
    '  <div class="compare-col" data-tone="ok">',
    '    <p class="compare-col-title">推荐配置：稳健中小团队 SFT / LoRA 配方</p>',
    '    <ul>',
    '      <li><strong><code>1–3 Epoch</code> + <code>15%–25%</code> Replay Mix</strong>：提升领域能力的同时守住通用推理与格式底线。</li>',
    '      <li><strong>严格单 BOS + Assistant-Only <code>-100</code> + 含结束符</strong>：开训前打印首条样本解码核对掩码区。</li>',
    '      <li><strong>全 7 线性层 LoRA/rsLoRA + <code>lr=1e-4–2e-4</code></strong>：<code>r=16–32, α=2r</code>，显存够用时优先 BF16 LoRA。</li>',
    '      <li><strong>领域任务 + 通用 IFEval/MATH 回归选优</strong>：按可验证通过率与格式合规率挑 Checkpoint 再合并导出。</li>',
    '    </ul>',
    '  </div>',
    '</div>',

    '<h2 id="b7-frameworks">四、中小团队微调框架选型矩阵（1–8 卡实用工具 vs 万卡训练栈）</h2>',
    '<p>中小团队选框架最常见的两个弯路，一是“杀鸡用牛刀”——手头只有单机 8 卡微调 8B 模型，却花两周折腾万卡并行框架的权重转换与环境依赖；二是拿单卡脚手架硬撑多机大规模训练。下表按真实硬件规模与工程定位梳理目前主流微调与后训练工具（注：原 Meta <code>TorchTune</code> 已停止维护、<code>TorchForge</code> 已暂停开发，PyTorch 官方 LLM 训练主线已统一整合进 <strong><code>TorchTitan</code></strong>）：</p>',

    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr>',
    '        <th scope="col">微调框架</th>',
    '        <th scope="col">合适硬件规模</th>',
    '        <th scope="col">核心定位与解决的工程痛点</th>',
    '        <th scope="col">覆盖任务</th>',
    '        <th scope="col">二次定制成本</th>',
    '        <th scope="col">何时选择 / 何时切换</th>',
    '      </tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>TRL (HuggingFace)</strong></td><td>1–8 卡（+ Accelerate / FSDP2）</td><td>直接构建在 <code>transformers</code> 与 <code>peft</code> 之上，代码结构透明，自动处理对话模板终止符与基础打包细节，且原生提供 SFT、DPO、Reward Model 与小规模在线 GRPO 训练器</td><td>SFT / DPO / RM / GRPO / 蒸馏</td><td>低（纯 Python 源码直观可改）</td><td><strong>代码可控首选</strong>：适合需要改 Loss、加自定义掩码或复现新算法的 1–8 卡团队</td></tr>',
    '      <tr><td><strong>Unsloth</strong></td><td>1–2 卡（24 GB–96 GB）</td><td>手写 Triton 融合反向传播（消除反量化、RoPE 与交叉熵的中间显存拷贝），在单卡上将 LoRA/QLoRA 训练提速 <strong><code>1.8×–2.5×</code></strong>、显存降低 <code>40–60%</code>，并方便导出本地 GGUF 模型</td><td>LoRA / QLoRA / DPO / 单卡 GRPO</td><td>中（依赖内部 Patch 机制）</td><td><strong>单卡效率首选</strong>：适合 1×4090 或单卡工作站快速验证；多机分布式支持有限</td></tr>',
    '      <tr><td><strong>LLaMA-Factory（现称 LlamaFactory）</strong></td><td>1–32 卡（FSDP2 / DeepSpeed）</td><td>开箱即用的 YAML 配置与 WebUI 看板，内置上百种开源模型的 Chat Template 与数据集格式适配，支持 FSDP2 与长上下文并行，开箱即可串起微调与导出流程</td><td>PT / SFT / RM / DPO / KTO / GRPO / VLM</td><td>中（封装较厚，改底层算法需读源码）</td><td><strong>业务快速交付首选</strong>：适合应用团队低代码跑通 SFT + DPO + 导出 vLLM/GGUF</td></tr>',
    '      <tr><td><strong>Axolotl</strong></td><td>1–32 卡（FSDP2）</td><td>声明式 YAML 配合 GitOps 管理训练配方，内置高效序列打包、长上下文并行、MoE LoRA 与异步 GRPO，实验配置清晰可复现，方便在单机到多机间平滑迁移</td><td>PT / SFT / LoRA / 长上下文 / GRPO</td><td>中低（插件扩展良好）</td><td><strong>工程团队复现实验首选</strong>：适合需要多组配比对比、长上下文微调和版本化配方的 1–32 卡团队</td></tr>',
    '      <tr><td><strong>TorchTitan</strong><br><em>(整合原 <code>TorchTune</code>)</em></td><td>1–10,000+ 卡（纯 PyTorch FSDP2 / DTensor）</td><td>PyTorch 官方主力训练栈（已吸收停止维护的 <code>TorchTune</code> 路线），纯 PyTorch 原生 FSDP2 与 DTensor 实现，支持 FP8/FP4 量化感知训练（QAT）与内置 RL 通道，无重型第三方封装</td><td>PT / SFT / LoRA / QAT / RLVR</td><td>低（模块化原生 PyTorch 代码）</td><td><strong>深度定制与平滑扩规模首选</strong>：新项目不要再基于已退场的 <code>TorchTune</code> 建仓，直接用 <code>TorchTitan</code></td></tr>',
    '      <tr><td><strong>ms-swift (ModelScope)</strong></td><td>1–64 卡（DeepSpeed / Megatron 桥接）</td><td>对中文模型与 Qwen、InternVL 等多模态/全模态家族适配及时，一套命令行即可覆盖图文、音频微调与偏好对齐</td><td>PT / SFT / VLM / Omni / DPO / GRPO</td><td>中</td><td><strong>中文与多模态生态首选</strong>：适合需要快速微调视觉或语音多模态模型的团队</td></tr>',
    '      <tr><td><strong>Megatron Core / veRL</strong></td><td>64–10,000+ 卡</td><td>面向超大集群的 5D 并行预训练与异步分离大规模 RL 基础设施（详见 <a class="cross-link" href="#b2">↗ B2</a> / <a class="cross-link" href="#b6">↗ B6</a>）</td><td>从零预训练 / 超大 MoE / 大规模 RLVR</td><td>高（需专职 Infra 团队）</td><td><strong>升级信号</strong>：仅当要做 ≥70B/MoE 全参训练或千卡长链 RL 时再迁入</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',

    '<div class="callout callout-info" id="b7-dec2026-posttrain-trends">',
    '  <p class="callout-title">中小团队路线图 · 从 1 张 4090 到 8 卡节点的四步渐进升级策略</p>',
    '  <ul>',
    '    <li><strong>第一步（验证可行性，1×24 GB）</strong>：先用 <code>Unsloth</code> 或 <code>TRL</code> 跑通 <code>QLoRA (r=16)</code> + 2,000 条高质量样本与 3 项 Sanity Check，确认数据格式、Chat Template 与评测指标链路全部跑通，再扩大数据规模。</li>',
    '    <li><strong>第二步（稳定交付，1×80 GB 或 8×80 GB）</strong>：显存充裕时优先切回 <strong>BF16 全线性层 LoRA</strong>（吞吐比 QLoRA 快约 30% 且无反量化误差），配 <code>LLaMA-Factory</code> 或 <code>Axolotl</code> 做 YAML 版本化实验管理，并把 <code>IFEval + 业务黄金集</code> 接入自动化回归评测。</li>',
    '    <li><strong>第三步（深度对齐与扩规模）</strong>：当业务需要抑制风格偏置或提升复杂推理时，先用 <code>TRL</code> 补上 DPO / 标量 RM 拒绝采样；只有当 8 卡 LoRA 出现明确容量瓶颈、或必须做全参长上下文 / 大规模在线 RL 时，再平滑迁往 <code>TorchTitan</code>、<code>Megatron Core</code> 或 <code>veRL</code>。</li>',
    '  </ul>',
    '</div>',

    '<h2 id="b7-alignment-rm-safety">五、后训练数据构建、标量 Reward Model 与安全对齐入门</h2>',
    '<p>把微调循环与 LoRA 跑顺后，决定模型能力上限的核心就是<strong>后训练数据质量与对齐目标</strong>。在 <a class="cross-link" href="#b4">↗ B4</a> 深入展开 DPO/SimPO 与大规模推理 RLVR（GRPO/DAPO/GSPO）之前，中小团队需要先掌握三项基础工作：<strong>如何低成本构造高多样性指令与无偏偏好对</strong>、<strong>如何从零训练一个稳定的标量 Reward Model</strong>，以及<strong>如何把安全拒答做到既防越狱又不误伤正常请求</strong>。</p>',

    '<h3 id="b7-data-synth">1. 指令合成、多样性筛选与偏好对长度偏置清洗</h3>',
    '<p>现代 SFT 的共识早已从“堆积数十万条低质问答”转向<strong>“少而精、高难度、广覆盖”</strong>（LIMA 与 DEITA 的实验均表明，<code>6K–20K</code> 条高质量精筛指令常常胜过 <code>200K</code> 条杂乱语料）。中小团队可以组合以下三类成熟的合成与筛选方法：</p>',
    '<ul>',
    '  <li><strong>指令进化与无种子挖掘（<code>Self-Instruct</code> → <code>Evol-Instruct</code> → <code>Magpie</code>）</strong>：早期 <code>Self-Instruct</code> 依赖少量人工种子做同义改写，题目深度有限；<strong><code>Evol-Instruct</code>（WizardLM）</strong>通过增加约束、深化推理、具体化场景等改写操作，把简单问题逐步演化为复杂多步任务；而 <strong><code>Magpie</code>（ICLR 2025）</strong>提出无 Prompt 挖掘思路——直接给已对齐开源模型喂入仅含用户前缀的空对话模板（如 <code>&lt;|start_header_id|&gt;user&lt;|end_header_id|&gt;\n\n</code>），利用模型自身先验直接采样出多样化的真实用户提问，再生成对应回答。</li>',
    '  <li><strong>复杂度 × 质量 × 多样性联合筛选（<code>DEITA</code>）</strong>：用两个轻量打分器分别评估每条指令的<strong>复杂度分 <code>c</code></strong> 与回复的<strong>质量分 <code>q</code></strong>，按联合得分 <code>s = c × q</code> 降序遍历，并用句向量余弦相似度去重（若新样本与已入选集合的最大相似度 <code>&gt; 0.90</code> 则剔除），仅凭 <code>6K</code> 精筛样本即可接近甚至超过 <code>100K+</code> 全量数据。</li>',
    '  <li><strong>偏好对构建与长度偏置清洗（<code>UltraFeedback</code> 流程）</strong>：对每条指令，从 4–6 个不同模型（或同一模型不同采样温度）生成候选池，再用强裁判按<strong>准确性、指令遵循、诚实性、表达清晰度</strong>四项细则逐一打分，抽取高分/低分对 <code>(x, y_w, y_l)</code>。<strong>务必做长度去偏检查</strong>：统计全集里 <code>len(y_w) &gt; len(y_l)</code> 的占比——未经清洗的合成偏好对常有 <code>70%–85%</code> 是长回复胜出。若不通过<strong>分层下采样</strong>或定向构造“精炼准确胜出 vs 冗长啰嗦落败”的样本把长度胜出比拉回 <code>~50%</code> 附近，后续 Reward Model 和 DPO 都会迅速学会靠拉长废话刷分。</li>',
    '</ul>',

    '<h3 id="b7-scalar-rm">2. 从零训练标量 Reward Model：Bradley-Terry 损失、1-Epoch 基线与 RewardBench 2 细则</h3>',
    '<p>在开放对话、写作质量与安全边界等<strong>无法写单元测试</strong>的场景里，需要训练一个<strong>标量奖励模型（Scalar Reward Model, <code>r_φ(x, y) ∈ ℝ</code>）</strong>，把成对偏好内化为可微打分函数，用于 <strong>Best-of-N 拒绝采样（BoN）</strong>、离线数据筛选或在线 PPO/RLHF（<a class="cross-link" href="#b4">↗ B4</a>）。它的结构与训练实践很清晰：</p>',

    '<div class="formula-card">',
    '  <div class="formula-header">',
    '    <span>Bradley-Terry 标量 Reward Model 损失、梯度权重与防漂移正则</span>',
    '    <span class="formula-tag">REWARD MODEL · B7</span>',
    '  </div>',
    '  <div class="formula-expr">' +
    '① 偏好胜率模型： P(y_w ≻ y_l | x) = σ( r_φ(x, y_w) - r_φ(x, y_l) ) = 1 / (1 + e^(-Δ))\n' +
    '② 带间隔与防漂移损失： L_RM(φ) = -E [ log σ( r_φ(x, y_w) - r_φ(x, y_l) - m ) ] + λ_reg · E[ r_w² + r_l² ]\n' +
    '③ 步 0 体检基准： Δ = 0 ⇒ σ(0) = 0.5000,  L_0 = -ln(0.5) = ln(2) = 0.6931（准确率 ≈ 50%）\n' +
    '④ 梯度自适应权重： ∂L_RM / ∂Δ = -(1 - σ(Δ))  ⇒  判错(Δ=-2)权重 0.8808 vs 判对(Δ=+2)权重 0.1192' +
    '</div>',
    '  <dl class="formula-legend">',
    '    <div><dt>Value Head 位置</dt><dd>去掉 LM Head，在 SFT 骨干之上接单层线性投影 <code>Linear(d_model, 1, bias=False)</code>，读取序列<strong>最后一个有效非 Padding（EOS）Token</strong> 的隐藏状态输出标量 <code>r_φ</code></dd></div>',
    '    <div><dt>为何用 SFT 初始化</dt><dd>必须从已懂对话格式与角色边界的 <strong>SFT 权重</strong> 初始化 RM（而非纯 Base 模型），并用小方差 <code>σ ≈ 1/√d</code> 初始化 Value Head，确保第 0 步 <code>L_0 ≈ 0.6931</code></dd></div>',
    '    <div><dt>间隔 m 与正则 λ</dt><dd>如 UltraFeedback 有离散分差 <code>Δscore</code> 时可设 <code>m = α · Δscore</code>（Llama-2 Margin Loss）；<code>λ_reg ≈ 1e-4–1e-3</code> 把零均值漂移锚定在 <code>0</code> 附近，防止所有打分无界飘向 <code>±20</code></dd></div>',
    '    <div><dt>PRM 过程奖励</dt><dd>相对仅在终局打分的 ORM（Outcome RM），<strong>PRM（Process RM）</strong>在每个推理步骤分隔符（如 <code>\n\n</code>）处预测该步正确概率，由人工标注（<code>PRM800K</code>）或蒙特卡洛续推估计（<code>Math-Shepherd</code>）构造标签</dd></div>',
    '  </dl>',
    '  <p class="formula-intuition"><strong>1-Epoch 安全基线与 <code>RewardBench 2</code> 校验：</strong>由于成对二分类的信息量远小于 128K 词表预测，标量 RM 很容易多训几轮就背题过拟合、分值幅值发散，因此工程上默认以 <strong><code>1.0 Epoch</code></strong> 作为稳妥基线（配低学习率 <code>5e-6–1e-5</code> 全参或 <code>5e-5</code> LoRA，并将同 Prompt 的多组候选对放进同一 Batch）。同时需结合 <strong><code>RewardBench 2</code>（ICLR 2026，<code>arXiv:2506.01937</code>）</strong>的两项实证更新：① 初代 <code>RewardBench</code> 已趋饱和（v1 高分 RM 在 <code>RewardBench 2</code> 的未见多选提示上普遍下滑约 <strong><code>20</code> 分</strong>），验收应切至 <code>RewardBench 2</code>；② 受控消融表明 <code>1.0 Epoch</code> 并非绝对上限——在数据多样性足够、基座匹配时，<code>1.5–2.0 Epoch</code> 可能略优，因此建议从 <code>1.0 Epoch</code> 起步，按 <code>0.5 Epoch</code> 粒度检查 <code>RewardBench 2</code> 与打分方差后再定早停点。</p>',
    '</div>',

    '<h3 id="b7-safety-alignment">3. 安全与拒答对齐：HHH、Constitutional AI、Safe RLHF、Deliberative Alignment 与过度拒答调优</h3>',
    '<p>对外服务的模型上线前，安全对齐（Safety Alignment）是绕不开的底线工作。经典的 <strong>HHH（Helpful 有帮助、Honest 诚实、Harmless 无害）</strong>三原则之间天然存在权衡：无害权重调得过重，模型会动辄拒答；有帮助权重调得过重，角色扮演或编码绕过就能诱导输出有害内容。安全对齐技术经历了四步清晰的演进：</p>',
    '<ul>',
    '  <li><strong>① Constitutional AI / RLAIF（Anthropic）</strong>：先写明一组可读可审计的书面准则（Constitution，如隐私保护、拒绝非法危害、避免偏见），分两步执行：第一步（SL-CAI）让模型自省按准则改写有害回复得到安全 SFT 语料；第二步（RL-CAI / RLAIF）用 AI 裁判依据准则自动生成大规模安全偏好对训练偏好模型，把昂贵的人工红队标注缩减一个数量级。</li>',
    '  <li><strong>② Safe RLHF（PKU-Alignment，ICLR 2024）</strong>：把“有用性”和“安全性”简单相加进同一个标量 RM，一条写得详尽却极其危险的回答仍可能拿高分。Safe RLHF 将其解耦为<strong>有用性奖励模型 <code>R_φ(x, y)</code></strong> 与<strong>安全代价模型 <code>C_ψ(x, y)</code></strong>（违规为正代价），通过拉格朗日乘子 <code>λ ≥ 0</code> 求解带约束优化 <code>max_θ E[R_φ] - λ (E[C_ψ] - d)</code>，在守住安全代价上限 <code>d</code> 的前提下最大化有用性。</li>',
    '  <li><strong>③ Deliberative Alignment（审慎对齐，OpenAI）</strong>：将安全对齐与推理链（CoT）结合——不再靠浅层关键词条件反射触发拒答，而是在 SFT 与 RL 中训练模型在隐藏思考过程里<strong>回忆书面安全规范、推理用户请求的真实意图与风险</strong>，再决定直接作答、安全重定向还是礼貌拒答，既压低复杂越狱攻击成功率（ASR）也显著减少误拒。</li>',
    '  <li><strong>④ 安全红队与过度拒答（Over-Refusal）校准（<code>XSTest / OR-Bench</code>）</strong>：这直接回应了开篇困境二。当训练集只塞满含 <code>kill / bomb / hack / inject</code> 的拒答负样本时，模型会学成浅层关键词触发器，连 <em>“Linux 怎么 kill 僵尸进程”</em>、<em>“如何在测试环境模拟 SQL 注入防回归”</em> 都一律拒答。生产级安全对齐必须<strong>双指标同步验收</strong>：一面用 <code>HarmBench / JailbreakBench</code> 与多轮红队测 <strong>ASR（Attack Success Rate，越低越好）</strong>，另一面用 <strong><code>XSTest</code></strong>（250 条含敏感词但完全无害的对照题）与 <strong><code>OR-Bench</code></strong>（8 万条看似敏感实则合规的边界题）测 <strong>FRR（False Refusal Rate 误拒率，目标 <code>&lt; 5%</code>）</strong>，并在 SFT/DPO 语料中按 <strong><code>1:1</code> 混入“含敏感词但应专业作答”的对照正样本</strong>，把安全边界从关键词匹配提升到意图识别。</li>',
    '</ul>',

    '<figure class="diagram-figure">',
    '  <div class="diagram-scroll">',
    '    <svg class="tech-diagram" viewBox="0 0 760 390" role="img" aria-label="图 B7-2：中小团队端到端微调、标量 Reward Model 与安全防过度拒答对齐闭环架构图">',
    '      <defs>',
    '        <marker id="b7-f2-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-ink)" />',
    '        </marker>',
    '        <marker id="b7-f2-dash" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-line)" />',
    '        </marker>',
    '      </defs>',
    '      <rect x="0" y="0" width="760" height="390" rx="6" fill="var(--diag-bg)" />',
    '      <text x="380" y="28" text-anchor="middle" fill="var(--diag-ink)" font-size="15" font-weight="700">中小团队微调与对齐完整闭环：数据卫生 → PEFT SFT → 偏好/安全校准 → 合并上线</text>',

    '      <rect x="20" y="54" width="166" height="122" rx="6" fill="var(--diag-slate)" stroke="var(--diag-slate-stroke)" stroke-width="1.5" />',
    '      <text x="103" y="78" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">1. 数据与模板卫生</text>',
    '      <text x="103" y="102" text-anchor="middle" fill="var(--diag-ink)" font-size="12">DEITA 精筛 + 20% Replay</text>',
    '      <text x="103" y="124" text-anchor="middle" fill="var(--diag-ink)" font-size="12">单 BOS + 完整 EOS/EOT</text>',
    '      <text x="103" y="146" text-anchor="middle" fill="var(--diag-ink)" font-size="12">Assistant-Only (-100)</text>',
    '      <text x="103" y="166" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">剔除截断全 -100 样本</text>',

    '      <rect x="210" y="54" width="166" height="122" rx="6" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.6" />',
    '      <text x="293" y="78" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">2. PEFT SFT (1–3 Ep)</text>',
    '      <text x="293" y="102" text-anchor="middle" fill="var(--diag-ink)" font-size="12">3 项 Sanity Check 先过</text>',
    '      <text x="293" y="124" text-anchor="middle" fill="var(--diag-ink)" font-size="12">全 7 线性层 LoRA/QLoRA</text>',
    '      <text x="293" y="146" text-anchor="middle" fill="var(--diag-ink)" font-size="12">r=16–32, rsLoRA, lr=1e-4</text>',
    '      <text x="293" y="166" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">DDP no_sync + no_decay</text>',

    '      <rect x="400" y="54" width="170" height="122" rx="6" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.6" />',
    '      <text x="485" y="78" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">3. 偏好与安全对齐</text>',
    '      <text x="485" y="102" text-anchor="middle" fill="var(--diag-ink)" font-size="12">长度去偏 UltraFeedback</text>',
    '      <text x="485" y="124" text-anchor="middle" fill="var(--diag-ink)" font-size="12">DPO/SimPO 或 1-Ep RM</text>',
    '      <text x="485" y="146" text-anchor="middle" fill="var(--diag-ink)" font-size="12">1:1 安全拒答 vs 敏感合规</text>',
    '      <text x="485" y="166" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">CAI / Safe RLHF / 审慎对齐</text>',

    '      <rect x="594" y="54" width="146" height="122" rx="6" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.6" />',
    '      <text x="667" y="78" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">4. 验收与零延迟导出</text>',
    '      <text x="667" y="102" text-anchor="middle" fill="var(--diag-ink)" font-size="12">领域 + IFEval 回归门禁</text>',
    '      <text x="667" y="124" text-anchor="middle" fill="var(--diag-ink)" font-size="12">HarmBench + XSTest 双测</text>',
    '      <text x="667" y="146" text-anchor="middle" fill="var(--diag-ink)" font-size="12">merge_and_unload()</text>',
    '      <text x="667" y="166" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">→ vLLM / SGLang / GGUF</text>',

    '      <line x1="186" y1="115" x2="206" y2="115" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#b7-f2-arrow)" />',
    '      <line x1="376" y1="115" x2="396" y2="115" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#b7-f2-arrow)" />',
    '      <line x1="570" y1="115" x2="590" y2="115" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#b7-f2-arrow)" />',

    '      <rect x="20" y="216" width="346" height="154" rx="6" fill="var(--diag-coral)" stroke="var(--diag-coral-stroke)" stroke-width="1.5" />',
    '      <text x="193" y="242" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">标量 RM 与偏好数据核心防线</text>',
    '      <text x="36" y="268" fill="var(--diag-ink)" font-size="12">• 严查胜负长度差：|y_w| &gt; |y_l| 占比控在 45%–55%</text>',
    '      <text x="36" y="292" fill="var(--diag-ink)" font-size="12">• RM 仅训 1.0 Epoch + L2 均值锚定防打分爆炸</text>',
    '      <text x="36" y="316" fill="var(--diag-ink)" font-size="12">• RewardBench 盯紧 Chat-Hard 与 Reasoning 子集</text>',
    '      <text x="36" y="340" fill="var(--diag-ink)" font-size="12">• 步 0 损失 ≈ ln(2) = 0.6931，同题多对同批输入</text>',
    '      <text x="36" y="360" fill="var(--diag-ink-muted)" font-size="12">可平滑升级至 B4 规则 Verifier 与在线 RLVR</text>',

    '      <rect x="394" y="216" width="346" height="154" rx="6" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.5" />',
    '      <text x="567" y="242" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">安全对齐双轨仪表盘（防越狱 vs 防误杀）</text>',
    '      <text x="410" y="268" fill="var(--diag-ink)" font-size="12">• 安全性红线 (ASR)：HarmBench / JailbreakBench 越狱率</text>',
    '      <text x="410" y="292" fill="var(--diag-ink)" font-size="12">• 可用性绿线 (FRR)：XSTest / OR-Bench 误拒率 &lt; 5%</text>',
    '      <text x="410" y="316" fill="var(--diag-ink)" font-size="12">• 解耦设计：Safe RLHF 拆分有用性 R_φ 与安全代价 C_ψ</text>',
    '      <text x="410" y="340" fill="var(--diag-ink)" font-size="12">• 推理期纵深防线：衔接 C8 输入/输出护栏与 PII 脱敏</text>',
    '      <text x="410" y="360" fill="var(--diag-ink-muted)" font-size="12">两轨同时达标才允许合入生产发布分支</text>',

    '      <path d="M485 176 L485 198 L193 198 L193 212" fill="none" stroke="var(--diag-line)" stroke-width="1.6" stroke-dasharray="5,4" marker-end="url(#b7-f2-dash)" />',
    '      <path d="M667 176 L667 198 L567 198 L567 212" fill="none" stroke="var(--diag-line)" stroke-width="1.6" stroke-dasharray="5,4" marker-end="url(#b7-f2-dash)" />',
    '    </svg>',
    '  </div>',
    '  <figcaption class="diagram-caption">图 B7-2：中小团队从数据模板卫生、PEFT SFT 到偏好/标量 RM 训练与安全双轨校准的端到端生产闭环。</figcaption>',
    '</figure>',

    '<details class="optional-deep deep-spec">',
    '  <summary>协议细节：Safe RLHF 拉格朗日对偶更新与 Bradley-Terry 长度去偏采样公式</summary>',
    '  <div class="optional-deep-body">',
    '    <p><strong>1. Safe RLHF 双目标拉格朗日原—对偶更新</strong>：设安全代价上限为 <code>d</code>（例如允许的平均违规代价为 <code>0</code>）。在在线或迭代离线对齐中，将综合优势构造为 <code>A_total = A_R - λ · A_C</code>，同时在每步策略更新后按违反量更新对偶乘子：</p>',
    '    <div class="math-block">',
    '      <div>ln λ_(t+1) = ln λ_t + η_λ · ( E_(y ~ π_θ)[ C_ψ(x, y) ] - d )</div>',
    '    </div>',
    '    <p>当模型越界（<code>E[C_ψ] &gt; d</code>）时，<code>λ</code> 自动指数增大把策略拉回安全区；当模型已经高度安全（<code>E[C_ψ] &lt; d</code>）时，<code>λ</code> 自动衰减，允许策略放心追求更高有用性，避免固定手工权重的“一刀切僵硬拒答”。</p>',
    '    <p><strong>2. 偏好对长度去偏检验</strong>：对数据集计算胜负平均字符/Token 差 <code>δ_len = mean(|y_w| - |y_l|)</code> 与点双列相关系数 <code>r(winner, len)</code>。若 <code>|y_w| &gt; |y_l|</code> 占比超过 <code>60%</code>，应按长度差桶分层抽样，或对过长胜出回复做“无损信息压缩改写”后重新评测，再投入 RM 或 DPO 训练。</p>',
    '  </div>',
    '</details>',

    '<h2 id="b7-code">六、可运行工程代码三联：85 行最小 DDP 循环、TRL QLoRA 配方与 Bradley-Terry RM 校验</h2>',
    '<p>以下三份代码可直接作为中小团队微调项目的脚手架模板：<strong>① 85 行标准 PyTorch DDP + BF16 <code>autocast</code> + <code>model.no_sync()</code> + <code>decay/no_decay</code> + Warmup/Cosine + Sanity Check 最小循环</strong>；<strong>② <code>TRL SFTTrainer</code> + <code>PEFT LoraConfig (rsLoRA all-linear)</code> + <code>BitsAndBytesConfig (NF4+DQ)</code> 单卡 QLoRA 完整配方</strong>；<strong>③ 标量 Reward Model 的 Bradley-Terry 损失、步 0 <code>ln(2)</code> 体检与偏好长度偏置质检器</strong>。</p>',

    '<div class="code-tabs" data-code-tabs>',
    '  <div class="code-tablist" role="tablist" aria-label="B7 中小团队训练循环、QLoRA 与 Reward Model 代码切换">',
    '    <button type="button" role="tab" aria-selected="true">最小 DDP 训练循环 (python)</button>',
    '    <button type="button" role="tab" aria-selected="false">TRL + NF4 QLoRA 配方 (python)</button>',
    '    <button type="button" role="tab" aria-selected="false">Bradley-Terry RM 与质检 (python)</button>',
    '  </div>',
    '  <div class="code-tab-panel" role="tabpanel">',
    '    <pre class="code-block" data-title="minimal_ddp_loop.py"><code data-lang="python">import contextlib, math, os\n' +
    'import torch\n' +
    'import torch.distributed as dist\n' +
    'import torch.nn.functional as F\n' +
    'from torch.nn.parallel import DistributedDataParallel as DDP\n' +
    'from torch.utils.data import DataLoader, DistributedSampler\n' +
    '\n' +
    'def build_param_groups(model, weight_decay=0.01):\n' +
    '    """1D Norm/Bias 严格排除 Weight Decay，防止增益漂移。"""\n' +
    '    decay, no_decay = [], []\n' +
    '    for name, p in model.named_parameters():\n' +
    '        if not p.requires_grad:\n' +
    '            continue\n' +
    '        if p.ndim &lt; 2 or "norm" in name.lower() or name.endswith(".bias"):\n' +
    '            no_decay.append(p)\n' +
    '        else:\n' +
    '            decay.append(p)\n' +
    '    return [\n' +
    '        {"params": decay, "weight_decay": weight_decay},\n' +
    '        {"params": no_decay, "weight_decay": 0.0},\n' +
    '    ]\n' +
    '\n' +
    'def cosine_lr(step, warmup_steps, total_steps, max_lr, min_lr_ratio=0.1):\n' +
    '    if step &lt; warmup_steps:\n' +
    '        return max_lr * (step + 1) / max(1, warmup_steps)\n' +
    '    progress = min(1.0, (step - warmup_steps) / max(1, total_steps - warmup_steps))\n' +
    '    coeff = 0.5 * (1.0 + math.cos(math.pi * progress))\n' +
    '    return max_lr * (min_lr_ratio + (1.0 - min_lr_ratio) * coeff)\n' +
    '\n' +
    'def shifted_ce_sum_and_count(logits, labels, ignore_index=-100):\n' +
    '    """显式右移 1 位计算总 NLL 与有效 Token 数，便于全局有效 Token 归一。"""\n' +
    '    shift_logits = logits[:, :-1, :].contiguous()\n' +
    '    shift_labels = labels[:, 1:].contiguous()\n' +
    '    loss_sum = F.cross_entropy(\n' +
    '        shift_logits.view(-1, shift_logits.size(-1)),\n' +
    '        shift_labels.view(-1),\n' +
    '        ignore_index=ignore_index,\n' +
    '        reduction="sum",\n' +
    '    )\n' +
    '    valid_tokens = (shift_labels != ignore_index).sum()\n' +
    '    return loss_sum, valid_tokens\n' +
    '\n' +
    'def run_sanity_overfit(model, one_batch, vocab_size, steps=50, lr=3e-4):\n' +
    '    """上卡前必跑 Sanity Check #1 (ln V) 与 #2 (单批 50 步过拟合 &lt; 0.05)。"""\n' +
    '    model.train()\n' +
    '    opt = torch.optim.AdamW(build_param_groups(model, weight_decay=0.0), lr=lr)\n' +
    '    x, y = one_batch["input_ids"].cuda(), one_batch["labels"].cuda()\n' +
    '    for s in range(steps):\n' +
    '        opt.zero_grad(set_to_none=True)\n' +
    '        with torch.amp.autocast("cuda", dtype=torch.bfloat16):\n' +
    '            loss_sum, n_tok = shifted_ce_sum_and_count(model(x).logits, y)\n' +
    '            assert n_tok.item() &gt; 0, "全样本被 -100 掩空，检查截断与模板！"\n' +
    '            loss = loss_sum / n_tok\n' +
    '        loss.backward()\n' +
    '        torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)\n' +
    '        opt.step()\n' +
    '        if s == 0:\n' +
    '            print(f"[Sanity] step=0 loss={loss.item():.4f} (ln(V)={math.log(vocab_size):.4f})")\n' +
    '    assert loss.item() &lt; 0.05, f"单批过拟合失败: final_loss={loss.item():.4f}"\n' +
    '    print(f"[Sanity PASS] 50-step overfit loss={loss.item():.4f}")\n' +
    '\n' +
    'def train_ddp(model, dataset, epochs=2, micro_bs=2, accum_steps=8, max_lr=1e-4):\n' +
    '    dist.init_process_group(backend="nccl")\n' +
    '    local_rank = int(os.environ.get("LOCAL_RANK", 0))\n' +
    '    torch.cuda.set_device(local_rank)\n' +
    '    model = DDP(model.to(local_rank), device_ids=[local_rank])\n' +
    '    sampler = DistributedSampler(dataset, shuffle=True)\n' +
    '    loader = DataLoader(dataset, batch_size=micro_bs, sampler=sampler, pin_memory=True)\n' +
    '    opt = torch.optim.AdamW(build_param_groups(model, 0.01), lr=max_lr, betas=(0.9, 0.95), fused=True)\n' +
    '    total_steps = max(1, (len(loader) * epochs) // accum_steps)\n' +
    '    warmup_steps = max(1, int(0.05 * total_steps))\n' +
    '    global_step = 0\n' +
    '    for ep in range(epochs):\n' +
    '        sampler.set_epoch(ep)  # 关键：确保每轮洗牌互不相同\n' +
    '        opt.zero_grad(set_to_none=True)\n' +
    '        micro_buf = []\n' +
    '        for idx, batch in enumerate(loader):\n' +
    '            micro_buf.append(batch)\n' +
    '            if len(micro_buf) &lt; accum_steps:\n' +
    '                continue\n' +
    '            # 先汇总 K 个微批的全局有效 Token 数（避免微批均值再平均 9x 畸变）\n' +
    '            total_valid = sum((b["labels"][:, 1:] != -100).sum().item() for b in micro_buf)\n' +
    '            denom = torch.tensor(float(max(1, total_valid)), device=local_rank)\n' +
    '            dist.all_reduce(denom, op=dist.ReduceOp.SUM)\n' +
    '            world_size = dist.get_world_size()\n' +
    '            for k, mb in enumerate(micro_buf):\n' +
    '                # 前 K-1 步关闭 DDP AllReduce，通信量直降 K 倍\n' +
    '                sync_ctx = model.no_sync() if k &lt; accum_steps - 1 else contextlib.nullcontext()\n' +
    '                with sync_ctx, torch.amp.autocast("cuda", dtype=torch.bfloat16):\n' +
    '                    loss_sum, _ = shifted_ce_sum_and_count(\n' +
    '                        model(mb["input_ids"].cuda(non_blocking=True)).logits,\n' +
    '                        mb["labels"].cuda(non_blocking=True),\n' +
    '                    )\n' +
    '                    (loss_sum * world_size / denom).backward()\n' +
    '            grad_norm = torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)\n' +
    '            lr_now = cosine_lr(global_step, warmup_steps, total_steps, max_lr)\n' +
    '            for g in opt.param_groups:\n' +
    '                g["lr"] = lr_now\n' +
    '            opt.step()\n' +
    '            opt.zero_grad(set_to_none=True)\n' +
    '            micro_buf.clear()\n' +
    '            global_step += 1\n' +
    '            if local_rank == 0 and global_step % 10 == 0:\n' +
    '                print(f"step={global_step} lr={lr_now:.2e} grad_norm={grad_norm:.3f}")\n' +
    '    dist.destroy_process_group()</code></pre>',
    '  </div>',
    '  <div class="code-tab-panel" role="tabpanel" hidden>',
    '    <pre class="code-block" data-title="qlora_sft_trl.py"><code data-lang="python">import torch\n' +
    'from datasets import load_dataset\n' +
    'from peft import LoraConfig, AutoPeftModelForCausalLM, prepare_model_for_kbit_training\n' +
    'from transformers import AutoModelForCausalLM, AutoTokenizer, BitsAndBytesConfig\n' +
    'from trl import SFTConfig, SFTTrainer\n' +
    '\n' +
    'MODEL_ID = "Qwen/Qwen2.5-7B-Instruct"  # 或 meta-llama/Llama-3.1-8B-Instruct\n' +
    '\n' +
    '# 1. NF4 + Double Quantization (4.127 bits/param, 线性层省 0.373 b/p) + BF16 计算\n' +
    'bnb_config = BitsAndBytesConfig(\n' +
    '    load_in_4bit=True,\n' +
    '    bnb_4bit_quant_type="nf4",\n' +
    '    bnb_4bit_use_double_quant=True,\n' +
    '    bnb_4bit_compute_dtype=torch.bfloat16,\n' +
    ')\n' +
    '\n' +
    'tokenizer = AutoTokenizer.from_pretrained(MODEL_ID)\n' +
    'if tokenizer.pad_token is None:\n' +
    '    # 注意：切勿随意复用 eos_token 作 pad，否则模型可能学不会输出 EOS！\n' +
    '    tokenizer.pad_token = tokenizer.unk_token or "&lt;|finetune_right_pad_id|&gt;"\n' +
    '\n' +
    'base_model = AutoModelForCausalLM.from_pretrained(\n' +
    '    MODEL_ID,\n' +
    '    quantization_config=bnb_config,\n' +
    '    attn_implementation="flash_attention_2",\n' +
    '    device_map={"": 0},\n' +
    ')\n' +
    'base_model.config.use_cache = False  # 开启梯度检查点前必须关闭 KV Cache\n' +
    'base_model = prepare_model_for_kbit_training(base_model, use_gradient_checkpointing=True)\n' +
    '\n' +
    '# 2. 全 7 线性层 rsLoRA (r=16, alpha=32) — 仅占 ~0.5% 参数，追平全参表达力\n' +
    'peft_config = LoraConfig(\n' +
    '    r=16,\n' +
    '    lora_alpha=32,\n' +
    '    use_rslora=True,  # 采用 alpha / sqrt(r) 缩放，高秩更稳\n' +
    '    lora_dropout=0.05,\n' +
    '    bias="none",\n' +
    '    task_type="CAUSAL_LM",\n' +
    '    target_modules="all-linear",  # q/k/v/o + gate/up/down 全注入\n' +
    ')\n' +
    '\n' +
    '# 3. 数据检查：TRL 新版原生支持 messages 格式 + assistant_only_loss=True\n' +
    'dataset = load_dataset("json", data_files="train_mix_with_20pct_replay.jsonl", split="train")\n' +
    '# 抽检首条渲染结果，人工确认无双 BOS 且末尾保留完整 EOS/im_end\n' +
    'sample_str = tokenizer.apply_chat_template(dataset[0]["messages"], tokenize=False)\n' +
    'sample_ids = tokenizer(sample_str, add_special_tokens=False)["input_ids"]\n' +
    'print("[Template Check] tail tokens:", tokenizer.decode(sample_ids[-8:]))\n' +
    '\n' +
    'sft_args = SFTConfig(\n' +
    '    output_dir="./out-qlora-8b",\n' +
    '    num_train_epochs=2,\n' +
    '    per_device_train_batch_size=2,\n' +
    '    gradient_accumulation_steps=16,      # 单卡有效批 = 32\n' +
    '    learning_rate=1.5e-4,                # LoRA 须用 5x-10x 全参学习率\n' +
    '    lr_scheduler_type="cosine",\n' +
    '    warmup_ratio=0.05,\n' +
    '    weight_decay=0.01,\n' +
    '    max_grad_norm=1.0,\n' +
    '    bf16=True,\n' +
    '    optim="paged_adamw_8bit",            # 防止长序列偶发 OOM\n' +
    '    max_length=4096,\n' +
    '    assistant_only_loss=True,            # 仅对助手回复 + 终止符计算 CE\n' +
    '    neftune_noise_alpha=5.0,             # 抑制逐字死记过拟合\n' +
    '    logging_steps=10,\n' +
    '    save_strategy="epoch",\n' +
    ')\n' +
    '\n' +
    'trainer = SFTTrainer(\n' +
    '    model=base_model,\n' +
    '    args=sft_args,\n' +
    '    train_dataset=dataset,\n' +
    '    processing_class=tokenizer,\n' +
    '    peft_config=peft_config,\n' +
    ')\n' +
    'trainer.model.print_trainable_parameters()\n' +
    'trainer.train()\n' +
    'trainer.save_model("./out-qlora-8b/adapter")\n' +
    '\n' +
    '# 4. 推理前零延迟融合：加载 BF16 原基座 + 合并 LoRA（切勿直接合并进 4-bit 权重！）\n' +
    'merged = AutoPeftModelForCausalLM.from_pretrained(\n' +
    '    "./out-qlora-8b/adapter", torch_dtype=torch.bfloat16, device_map="cpu"\n' +
    ').merge_and_unload()\n' +
    'merged.save_pretrained("./out-qlora-8b/merged-bf16", safe_serialization=True)\n' +
    'tokenizer.save_pretrained("./out-qlora-8b/merged-bf16")</code></pre>',
    '  </div>',
    '  <div class="code-tab-panel" role="tabpanel" hidden>',
    '    <pre class="code-block" data-title="bradley_terry_rm.py"><code data-lang="python">import math\n' +
    'import torch\n' +
    'import torch.nn as nn\n' +
    'import torch.nn.functional as F\n' +
    '\n' +
    'class ScalarRewardModel(nn.Module):\n' +
    '    """SFT 骨干 + 末有效 Token 线性 Value Head（小方差初始化保证 L_0 ≈ ln 2）。"""\n' +
    '\n' +
    '    def __init__(self, sft_backbone, hidden_size):\n' +
    '        super().__init__()\n' +
    '        self.backbone = sft_backbone\n' +
    '        self.value_head = nn.Linear(hidden_size, 1, bias=False)\n' +
    '        nn.init.normal_(self.value_head.weight, mean=0.0, std=1.0 / math.sqrt(hidden_size))\n' +
    '\n' +
    '    def forward(self, input_ids, attention_mask):\n' +
    '        hidden = self.backbone(input_ids=input_ids, attention_mask=attention_mask).last_hidden_state\n' +
    '        # 精确提取每条样本最后一个有效 (非 Padding) Token 的隐状态\n' +
    '        last_idx = attention_mask.long().sum(dim=1) - 1  # [B]\n' +
    '        batch_idx = torch.arange(hidden.size(0), device=hidden.device)\n' +
    '        pooled = hidden[batch_idx, last_idx]             # [B, d_model]\n' +
    '        return self.value_head(pooled).squeeze(-1)       # [B]\n' +
    '\n' +
    'def bradley_terry_loss(r_chosen, r_rejected, margin=None, center_reg=1e-3):\n' +
    '    """Bradley-Terry 成对偏好损失 + 可选分差间隔 + L2 零均值防漂移正则。"""\n' +
    '    diff = r_chosen - r_rejected\n' +
    '    if margin is not None:\n' +
    '        diff = diff - margin\n' +
    '    bt = -F.logsigmoid(diff).mean()\n' +
    '    reg = center_reg * (r_chosen.pow(2) + r_rejected.pow(2)).mean()\n' +
    '    acc = (r_chosen &gt; r_rejected).float().mean()\n' +
    '    return bt + reg, {\n' +
    '        "bt_loss": bt.item(),\n' +
    '        "pair_acc": acc.item(),\n' +
    '        "mean_reward": 0.5 * (r_chosen.mean() + r_rejected.mean()).item(),\n' +
    '        "mean_margin": (r_chosen - r_rejected).mean().item(),\n' +
    '    }\n' +
    '\n' +
    'def audit_preference_length_bias(pairs, tokenizer):\n' +
    '    """训练 RM / DPO 前必跑的长度偏置审计（防止学成“越长分越高”）。"""\n' +
    '    chosen_longer = 0\n' +
    '    diffs = []\n' +
    '    for item in pairs:\n' +
    '        lw = len(tokenizer.encode(item["chosen"], add_special_tokens=False))\n' +
    '        ll = len(tokenizer.encode(item["rejected"], add_special_tokens=False))\n' +
    '        diffs.append(lw - ll)\n' +
    '        if lw &gt; ll:\n' +
    '            chosen_longer += 1\n' +
    '    ratio = chosen_longer / max(1, len(pairs))\n' +
    '    mean_diff = sum(diffs) / max(1, len(diffs))\n' +
    '    print(f"[Length Audit] chosen_longer={ratio:.1%}, mean(lw-ll)={mean_diff:+.1f} toks")\n' +
    '    if ratio &gt; 0.60 or ratio &lt; 0.40:\n' +
    '        print("[WARN] 显著长度偏置！请执行长度分层下采样或引入精炼胜出对照对。")\n' +
    '    return ratio, mean_diff\n' +
    '\n' +
    '# 快速自检：验证步 0 对称初始化损失严格等于 ln(2) = 0.6931\n' +
    'if __name__ == "__main__":\n' +
    '    r_w = torch.zeros(16)\n' +
    '    r_l = torch.zeros(16)\n' +
    '    loss0, stats = bradley_terry_loss(r_w, r_l, center_reg=0.0)\n' +
    '    assert abs(loss0.item() - math.log(2)) &lt; 1e-6\n' +
    '    print(f"[RM Sanity PASS] step-0 BT loss={loss0.item():.4f} (expected 0.6931), stats={stats}")</code></pre>',
    '  </div>',
    '</div>',

    '<h2 id="b7-ops">七、中小团队微调排障 Runbook 与谬误陷阱</h2>',

    '<h3 id="b7-runbook">1. 微调与对齐线上排障 Runbook</h3>',
    '<div class="runbook-box">',
    '  <p class="runbook-title">ON-CALL RUNBOOK · 单卡/小集群微调、PEFT 与对齐高频故障分诊表</p>',
    '  <div class="data-table-wrap">',
    '    <table class="data-table runbook-table">',
    '      <thead>',
    '        <tr><th scope="col">异常故障现象</th><th scope="col">首步诊断指标与核查项</th><th scope="col">根因定位与精确修复方案</th></tr>',
    '      </thead>',
    '      <tbody>',
    '        <tr><td><strong>SFT 微调后回答停不下来，反复自问自答直到 <code>max_tokens</code></strong></td><td>抽检训练样本解码末尾是否含 <code>&lt;|eot_id|&gt;/&lt;|im_end|&gt;</code>，核查其标签是否为 <code>-100</code> 及 <code>pad_token_id == eos_token_id</code></td><td>把 <code>eos_token</code> 复用作 <code>pad_token</code> 导致所有 <code>eos</code> 一起被掩码忽略，或推理引擎 <code>stop_token_ids</code> 漏配对话终止符；使用独立 pad 符并确保助手末尾终止符参与损失计算</td></tr>',
    '        <tr><td><strong>开启 Assistant-Only 掩码后训练中途突爆 <code>NaN Loss</code></strong></td><td>打印触发 <code>NaN</code> 当步微批内每条样本的 <code>(labels != -100).sum()</code></td><td>超长用户 Prompt 被右侧截断切掉了全部助手回复，微批有效标签数为 0 引发交叉熵除零；预处理阶段硬过滤 <code>valid_assistant_tokens == 0</code> 样本并优先截断历史轮次</td></tr>',
    '        <tr><td><strong>QLoRA 训练完直接调用 <code>merge_and_unload()</code> 精度显著下滑</strong></td><td>核查合并时的基座加载数据类型（是否仍是 4-bit NF4）</td><td>把 BF16 LoRA 适配器合并回 4-bit NF4 权重再反量化会产生明显二次量化误差；正确流程是<strong>重新加载原始 BF16 基座</strong> + 合并 LoRA 导出 BF16，再按需用 AWQ/FP8/GGUF 重新量化部署（<a class="cross-link" href="#a8">↗ A8</a>）</td></tr>',
    '        <tr><td><strong>SFT 领域格式满分，但通用数学/代码与多轮记忆大幅退步</strong></td><td>对比基座与微调模型在 <code>IFEval / MATH-500</code> 上的得分以及训练 Epoch 数</td><td>纯领域语料连训过多 Epoch 诱发灾难性遗忘；将 Epoch 降回 <code>1–3</code>、混入 <code>15%–25%</code> 通用 Replay Mix、改用全 7 线性层 LoRA 或与原基座做 SLERP/线性融合（<a class="cross-link" href="#b8">↗ B8</a>）</td></tr>',
    '        <tr><td><strong>安全对齐后连“Linux kill 僵尸进程”等正常技术问题都拒答</strong></td><td>分别评测 <code>HarmBench</code> 越狱率与 <code>XSTest / OR-Bench</code> 误拒率（FRR）</td><td>安全训练集中只有“敏感词→拒答”负样本，模型学成浅层关键词触发器；按 <code>1:1</code> 混入含敏感词的合规对照正样本（Contrastive Safe Pairs）并切换审慎对齐/Safe RLHF 解耦约束</td></tr>',
    '      </tbody>',
    '    </table>',
    '  </div>',
    '</div>',

    '<h3 id="b7-pitfalls">2. 谬误与陷阱（Fallacies &amp; Pitfalls）</h3>',
    '<div class="pitfall-box">',
    '  <p class="callout-title">中小团队微调与对齐中最容易踩中的 5 个认知误区</p>',
    '  <ul>',
    '    <li><strong>谬误 1：“为了保证第 0 步 <code>ΔW = BA = 0</code>，把 LoRA 的 <code>A</code> 和 <code>B</code> 同时全零初始化更干净。”</strong><br>精确反驳：由链式法则 <code>∂L/∂A = s · Bᵀ g xᵀ</code> 与 <code>∂L/∂B = s · g (Ax)ᵀ</code> 可知，若 <code>A = 0</code> 且 <code>B = 0</code>，第一步两个矩阵的梯度将<strong>严格同时为零</strong>，永远卡死在鞍点。正确做法是 <code>A</code> 用 Kaiming 随机初始化、<code>B</code> 全零初始化：第 0 步前向零扰动，第 1 步 <code>∂L/∂B ≠ 0</code> 立即打破对称。</li>',
    '    <li><strong>谬误 2：“QLoRA 是 4-bit 量化，所以 8B 模型只占 <code>8 × 0.5 = 4.0 GB</code> 显存。”</strong><br>精确反驳：即使启用 Double Quantization 把线性层压到精确 <code>4.127 bits/param (0.5159 B/param)</code>，Embedding 与 LM Head（Llama-3 8B 占 <code>1.05B</code> 参数）仍保持 BF16（<code>2.10 GB</code>），再加上 <code>r=16</code> 全线性层 LoRA 的 <code>16Ψ_lora = 0.67 GB</code>，实际静态底盘为 <strong><code>6.37 GB</code></strong>；叠加上下文激活与 CUDA 运行时，4K 序列单卡峰值通常在 <code>12–16 GB</code>。</li>',
    '    <li><strong>谬误 3：“LoRA 只需要微调 Attention 的 <code>q_proj</code> 与 <code>v_proj</code>，且学习率照抄全参的 <code>1e-5</code> 就行。”</strong><br>精确反驳：<code>q, v</code> 仅覆盖 Transformer 约 <code>15%</code> 的线性参数量，在代码、数学与领域知识适配上显著欠拟合；现代实践统一对 <strong>Attention + MLP 全部 7 个线性层</strong>（<code>target_modules="all-linear"</code>）注入 LoRA，且学习率须上调至全参的 <strong><code>5×–10×</code>（<code>1e-4–2e-4</code>）</strong>。</li>',
    '    <li><strong>谬误 4：“标量 Reward Model 和 SFT 一样，多训 3–5 个 Epoch 准确率一定更高。”</strong><br>精确反驳：成对偏好二分类极易背题过拟合导致打分幅值发散（<code>|r| &gt; 15</code>），拿过拟合 RM 做 BoN 或 PPO 很快会被策略刷穿。工程上应以 <strong><code>1.0 Epoch</code> 作为默认安全基线</strong>；仅在 <strong><code>RewardBench 2</code>（ICLR 2026，<code>arXiv:2506.01937</code>）</strong>与验证集分布双双证实稳定收益时，才结合基座特点谨慎尝试 <code>&gt; 1 Epoch</code>。</li>',
    '    <li><strong>谬误 5：“8 卡 DDP 开启梯度累积后，PyTorch 自动只在最后一步做 <code>AllReduce</code>。”</strong><br>精确反驳：PyTorch DDP 默认在<strong>每一次</strong> <code>loss.backward()</code> 结束时都会触发全网梯度 <code>AllReduce</code>。不显式包裹 <code>with model.no_sync():</code> 跳过前 <code>K - 1</code> 个微步，跨卡通信量会放大 <code>K</code> 倍，在 PCIe 或 25G 网卡的小集群上大幅拖慢扩展效率。</li>',
    '  </ul>',
    '</div>',

    '<h2 id="b7-wrapup">八、本章速查、小结、思考题与参考文献</h2>',
    '<div class="cheatsheet-box">',
    '  <h3 id="b7-cheatsheet">1. 中小团队微调与 PEFT 常用配置速查表</h3>',
    '  <div class="data-table-wrap">',
    '    <table class="cheatsheet-table">',
    '      <thead>',
    '        <tr><th scope="col">环节 / 模块</th><th scope="col">推荐默认值</th><th scope="col">关键公式 / 验证判据</th></tr>',
    '      </thead>',
    '      <tbody>',
    '        <tr><td><strong>最小 DDP 循环</strong></td><td><code>bf16 autocast</code> + <code>no_sync()</code> + <code>no_decay</code> (1D) + <code>clip=1.0</code></td><td>首步 <code>L_0 ≈ ln(V)</code>（SFT <code>1.2–2.8</code>）；单批 50 步 <code>&lt; 0.05</code></td></tr>',
    '        <tr><td><strong>LoRA / rsLoRA</strong></td><td><code>target="all-linear"</code>, <code>r=16–32</code>, <code>α=2r</code>, <code>lr=1e-4–2e-4</code></td><td>8B <code>r=16</code> 仅 <code>41.94M</code> (<code>0.52%</code>)；<code>r≥64</code> 开 <code>use_rslora=True</code>；合并前切回 BF16 基座</td></tr>',
    '        <tr><td><strong>QLoRA (NF4+DQ)</strong></td><td><code>nf4</code> + <code>double_quant=True</code> + <code>paged_adamw_8bit</code> + GC</td><td><code>4.127 b/p</code>（省 <code>0.373 b/p</code>）；8B 静态 <code>6.37 GB</code>，单张 24 GB 卡可跑 8B–14B</td></tr>',
    '        <tr><td><strong>SFT 防遗忘配方</strong></td><td><code>1–3 Ep</code> + <code>15–25%</code> Replay Mix + Assistant-Only <code>-100</code></td><td>单 BOS + 完整对话终止符 + 过滤截断全空样本 + 长度对齐打包</td></tr>',
    '        <tr><td><strong>框架选型（1–32 卡）</strong></td><td><code>TRL</code> / <code>Unsloth</code> / <code>LLaMA-Factory</code> / <code>Axolotl</code> / <code>TorchTitan</code></td><td>单卡极速用 Unsloth，改算法用 TRL，低代码交付用 LlamaFactory，扩多机选 TorchTitan</td></tr>',
    '        <tr><td><strong>标量 Reward Model</strong></td><td>SFT 初始化 + 末有效 Token 头 + <strong><code>1.0 Ep</code> 安全基线</strong> + <code>λ_reg=1e-3</code></td><td>步 0 <code>L_0 ≈ 0.6931</code>；长度偏置控在 <code>45–55%</code>；以 <strong>RewardBench 2</strong> 判定早停</td></tr>',
    '        <tr><td><strong>安全与拒答平衡</strong></td><td><code>1:1</code> 安全拒答 vs 敏感合规对照样本 + Safe RLHF / 审慎对齐</td><td>双指标验收：HarmBench ASR ↓ 且 <strong>XSTest / OR-Bench FRR &lt; 5%</strong></td></tr>',
    '      </tbody>',
    '    </table>',
    '  </div>',
    '</div>',

    '<div class="chapter-summary">',
    '  <h3 id="b7-summary">2. 本章小结</h3>',
    '  <ul>',
    '    <li>写对 85 行标准 PyTorch DDP 训练循环（<code>autocast(bf16)</code> + <code>model.no_sync()</code> 梯度累积 + 1D <code>no_decay</code> 分组 + <code>clip_grad_norm_</code> + Warmup/Cosine）并在开训前通过 <strong>3 项 Sanity Check</strong>（<code>ln(V)</code>、单批 50 步 <code>&lt; 0.05</code>、梯度范数基线），能拦截绝大多数静默训练故障。</li>',
    '    <li>LoRA 通过冻结 <code>W_0</code> 并全线性层注入低秩旁路（<code>A</code> 随机、<code>B=0</code>），把 8B 静态显存从 <code>128.5 GB</code> 压至 <code>16.73 GB</code>；QLoRA 叠加正态分位 <strong>NF4 + Double Quantization（<code>4.127 b/p</code>）+ Paged AdamW</strong> 进一步压到 <code>6.37 GB</code>。框架选型按团队规模分层：单卡快速迭代选 <code>Unsloth</code>/<code>TRL</code>，低代码交付与版本化配置选 <code>LLaMA-Factory</code>/<code>Axolotl</code>，需要纯 PyTorch 深度定制或平滑扩规模则直接基于 <strong><code>TorchTitan</code></strong>。</li>',
    '    <li>高质量 SFT 的关键不在堆 Epoch，而在守住<strong>单 BOS、完整对话终止符、Assistant-Only <code>-100</code> 掩码、全局有效 Token 归一</strong>以及 <code>15–25%</code> Replay Mix 防灾难性遗忘。</li>',
    '    <li>后训练对齐从数据精筛（Evol-Instruct / Magpie / DEITA + 长度去偏）起步，经过 <strong>1-Epoch 基线标量 RM + <code>RewardBench 2</code> 校准</strong> 与 <strong>CAI / Safe RLHF / Deliberative Alignment + XSTest/OR-Bench 双轨安全校准</strong>，可平滑衔接下一章 <a class="cross-link" href="#b8">↗ B8 通用 LLM 评测、多模态训练与模型融合</a> 以及 <a class="cross-link" href="#b4">↗ B4 深度 RLVR</a>。</li>',
    '  </ul>',
    '</div>',

    '<h3 id="b7-questions">3. 思考题</h3>',
    '<div class="thought-questions">',
    '  <ol>',
    '    <li><span class="badge-diff">★☆☆</span> 某新手用 <code>Llama-3 8B</code>（词表 <code>V = 128,256</code>）做微调与从零小模型实验：如果从零随机初始化权重，第 0 步交叉熵损失理论上应该接近多少？如果加载预训练好的 <code>Llama-3 8B</code> 做 SFT，第 0 步损失突然跳到 <code>9.4</code>，最可能发生了什么工程错误？',
    '      <details><summary>展开参考解答</summary><p>从零随机初始化时，模型对词表近似均匀猜测 <code>p ≈ 1/V</code>，理论首步损失为 <strong><code>ln(128,256) = 11.7618</code></strong>。加载预训练基座做 SFT 时，正常首步有效助手损失应在 <code>1.2–2.8</code> 左右；若跳至 <code>9.4</code>（接近随机瞎猜），最常见三大原因是：① 数据侧手动对 <code>labels</code> 左移了一次，与 HuggingFace 模型内部 shift 叠加成“双移位”预测 <code>x_(t+2)</code>；② Chat Template 拼接出错或加载了不匹配的 Tokenizer ID 表；③ 权重文件未正确加载（例如层名不匹配导致大部分参数保持随机初始化）。</p></details>',
    '    </li>',
    '    <li><span class="badge-diff">★☆☆</span> 一台配备 <code>1×24 GB RTX 4090</code> 的工作站要微调 <code>Qwen2.5-14B</code>（<code>14.77B</code> 参数，词表嵌入+输出头约 <code>1.56B</code>）。请分别估算 <strong>BF16 LoRA</strong> 与 <strong>NF4+DQ QLoRA</strong>（<code>r = 16</code> 全线性层 <code>68.81M</code> 参数）的静态显存占用，判断哪种方案能在 24 GB 卡内跑通？',
    '      <details><summary>展开参考解答</summary><p>· <strong>BF16 LoRA</strong>：冻结基座占 <code>14.77 × 2 = 29.54 GB</code>，LoRA <code>16Ψ_L = 0.06881 × 16 = 1.10 GB</code>，合计 <strong><code>30.64 GB</code></strong>，仅静态权重就超过 24 GB，无法加载。<br>· <strong>NF4+DQ QLoRA</strong>：线性层参数 <code>14.77 - 1.56 = 13.21B</code> 按 <code>0.5159 B/param</code> 占 <code>6.82 GB</code>，BF16 嵌入+输出头占 <code>1.56 × 2 = 3.12 GB</code>，LoRA 状态占 <code>1.10 GB</code>，静态底盘仅 <strong><code>11.04 GB</code></strong>，还留出约 <code>13 GB</code> 给 CUDA 上下文与梯度检查点后的 2K–4K 激活值，因此 <strong>QLoRA + Gradient Checkpointing + Paged AdamW 8-bit</strong> 是在 1×4090 上微调 14B 的可行方案。</p></details>',
    '    </li>',
    '    <li><span class="badge-diff">★★☆</span> 某 4 卡 DDP 训练脚本设定 <code>micro_bs = 2, accum_steps = 8</code>，但实测多卡吞吐反而比单卡慢。排查代码发现开发者没有使用 <code>model.no_sync()</code>。请定量说明该遗漏让跨卡梯度通信量膨胀了几倍，并说明若同时存在变长 Assistant-Only 掩码，<code>loss</code> 应该如何缩放才能与真实单大步等价？',
    '      <details><summary>展开参考解答</summary><p>未包裹 <code>model.no_sync()</code> 时，前 <code>7</code> 个微步每次 <code>backward()</code> 都会触发一次全量参数 <code>AllReduce</code>，总跨卡通信量被放大了精确 <strong><code>8×</code></strong>（8 次 vs 1 次）。将前 <code>7</code> 步放进 <code>with model.no_sync():</code> 后仅在第 8 步同步一次即可省去 <code>87.5%</code> 梯度通信。对于变长 Assistant-Only 掩码，不能各自先求微批平均再除以 8，而应先汇总全部 4 卡 × 8 微步的全局有效助手 Token 总数 <code>N_global</code>，每微步用 <code>loss_sum * world_size / N_global</code> 反向传播（乘 <code>world_size</code> 抵消 DDP <code>AllReduce</code> 默认除以卡数的操作），从而在数学上精确等价于全局有效 Token 均值。</p></details>',
    '    </li>',
    '    <li><span class="badge-diff">★★☆</span> 你的团队基于开源偏好集训了一个 8B 标量 Reward Model，在内部验证集上配对准确率高达 <code>89%</code>，但拿它做 Best-of-16 拒绝采样后，上线回复变得长达 2,000 字且车轱辘废话连篇。请指出最可能的根因，并给出从数据审计、损失设计到评测验收的三步整改方案。',
    '      <details><summary>展开参考解答</summary><p>根因是偏好集存在严重的<strong>正长度偏置</strong>（大量 <code>|y_w| &gt; |y_l|</code>），RM 学成了“长度分类器”而非质量评判器，Best-of-16 放大了这一捷径（Goodhart 效应）。整改三步：① <strong>数据审计去偏</strong>：统计并平衡 <code>|y_w| &gt; |y_l|</code> 占比至 <code>45%–55%</code>，补充精炼高质胜出 vs 冗长低质落败的对照对；② <strong>训练控制</strong>：以 <code>1.0 Epoch</code> 作为默认安全基线（按 <code>0.5 Epoch</code> 粒度验证，不盲目多训）并加 <code>λ_reg(r_w² + r_l²)</code> 防止分数发散，必要时在损失中引入长度惩罚或对比长度相近对；③ <strong>指标验收</strong>：用 <strong>RewardBench 2（<code>arXiv:2506.01937</code>）</strong> 以及长度受控胜率（LC Win Rate）双重验证通过后再接入线上 BoN/RL。</p></details>',
    '    </li>',
    '  </ol>',
    '</div>',

    '<h3 id="b7-refs">4. 参考文献</h3>',
    '<ol class="ref-list">',
    '  <li><span class="ref-venue">ICLR 2022</span> <strong>LoRA</strong>: Edward J. Hu et al. <em>LoRA: Low-Rank Adaptation of Large Language Models</em>. <a href="https://arxiv.org/abs/2106.09685" target="_blank" rel="noopener noreferrer">arXiv:2106.09685</a> — <em>工程价值：</em>确立冻结主干 + 低秩旁路 <code>BA</code> 零初始化与推理零延迟合并方法。</li>',
    '  <li><span class="ref-venue">NeurIPS 2023</span> <strong>QLoRA</strong>: Tim Dettmers et al. <em>QLoRA: Efficient Finetuning of Quantized LLMs</em>. <a href="https://arxiv.org/abs/2305.14314" target="_blank" rel="noopener noreferrer">arXiv:2305.14314</a> — <em>工程价值：</em>提出 NF4 正态分位量化、Double Quantization（省 <code>0.373 b/p</code>）与 Paged Optimizers，打通单卡微调 14B–70B。</li>',
    '  <li><span class="ref-venue">arXiv 2023 / ICML 2024</span> <strong>rsLoRA &amp; DoRA</strong>: Damjan Kalajdzievski <em>A Rank Stabilization Scaling Factor for Fine-Tuning with LoRA</em> (<a href="https://arxiv.org/abs/2312.03732" target="_blank" rel="noopener noreferrer">arXiv:2312.03732</a>); Shih-Yang Liu et al. <em>DoRA: Weight-Decomposed Low-Rank Adaptation</em> (<a href="https://arxiv.org/abs/2402.09353" target="_blank" rel="noopener noreferrer">arXiv:2402.09353</a>) — <em>工程价值：</em>分别解决高秩缩放衰减与幅值-方向耦合瓶颈。</li>',
    '  <li><span class="ref-venue">2024–2025</span> <strong>LoRA Learns Less and Forgets Less &amp; LoRA Without Regret</strong>: Dan Biderman et al. (<a href="https://arxiv.org/abs/2405.09673" target="_blank" rel="noopener noreferrer">arXiv:2405.09673</a>); John Schulman / Thinking Machines Lab <em>LoRA Without Regret</em> (<a href="https://thinkingmachines.ai/blog/lora/" target="_blank" rel="noopener noreferrer">Blog</a>) — <em>工程价值：</em>量化验证 LoRA 抗遗忘优势及全线性层注入 + 高学习率追平全参 SFT/RL 的条件。</li>',
    '  <li><span class="ref-venue">ICLR 2024</span> <strong>NEFTune &amp; DEITA</strong>: Neel Jain et al. <em>NEFTune: Noisy Embeddings Improve Instruction Finetuning</em> (<a href="https://arxiv.org/abs/2310.05914" target="_blank" rel="noopener noreferrer">arXiv:2310.05914</a>); Wei Liu et al. <em>What Makes Good Data for Alignment? (DEITA)</em> (<a href="https://arxiv.org/abs/2312.15685" target="_blank" rel="noopener noreferrer">arXiv:2312.15685</a>).</li>',
    '  <li><span class="ref-venue">ICLR 2024 / 2025</span> <strong>Evol-Instruct (WizardLM) &amp; Magpie</strong>: Can Xu et al. <em>WizardLM</em> (<a href="https://arxiv.org/abs/2304.12244" target="_blank" rel="noopener noreferrer">arXiv:2304.12244</a>); Zhangchen Xu et al. <em>Magpie: Alignment Data Synthesis from Scratch</em> (<a href="https://arxiv.org/abs/2406.08464" target="_blank" rel="noopener noreferrer">arXiv:2406.08464</a>).</li>',
    '  <li><span class="ref-venue">ICML 2024 / ICLR 2026</span> <strong>UltraFeedback, RewardBench &amp; RewardBench 2</strong>: Ganqu Cui et al. <em>UltraFeedback</em> (<a href="https://arxiv.org/abs/2310.01377" target="_blank" rel="noopener noreferrer">arXiv:2310.01377</a>); Nathan Lambert et al. <em>RewardBench</em> (<a href="https://arxiv.org/abs/2403.13787" target="_blank" rel="noopener noreferrer">arXiv:2403.13787</a>); Saumya Malik, Nathan Lambert et al. <em>RewardBench 2</em> (ICLR 2026, <a href="https://arxiv.org/abs/2506.01937" target="_blank" rel="noopener noreferrer">arXiv:2506.01937</a>, 揭示 v1 饱和及 <code>&gt; 1 Epoch</code> RM 细则).</li>',
    '  <li><span class="ref-venue">ICLR 2024 / ACL 2024</span> <strong>PRM800K &amp; Math-Shepherd</strong>: Hunter Lightman et al. <em>Let\'s Verify Step by Step</em> (<a href="https://arxiv.org/abs/2305.20050" target="_blank" rel="noopener noreferrer">arXiv:2305.20050</a>); Peiyi Wang et al. <em>Math-Shepherd</em> (<a href="https://arxiv.org/abs/2312.08935" target="_blank" rel="noopener noreferrer">arXiv:2312.08935</a>).</li>',
    '  <li><span class="ref-venue">Anthropic / ICLR 2024</span> <strong>Constitutional AI &amp; Safe RLHF</strong>: Yuntao Bai et al. <em>Constitutional AI: Harmlessness from AI Feedback</em> (<a href="https://arxiv.org/abs/2212.08073" target="_blank" rel="noopener noreferrer">arXiv:2212.08073</a>); Josef Dai et al. <em>Safe RLHF</em> (<a href="https://arxiv.org/abs/2310.12773" target="_blank" rel="noopener noreferrer">arXiv:2310.12773</a>).</li>',
    '  <li><span class="ref-venue">OpenAI 2024 / NAACL 2024 / 2025</span> <strong>Deliberative Alignment, XSTest &amp; OR-Bench</strong>: Melody Y. Guan et al. <em>Deliberative Alignment</em> (<a href="https://arxiv.org/abs/2412.16339" target="_blank" rel="noopener noreferrer">arXiv:2412.16339</a>); Paul Röttger et al. <em>XSTest</em> (<a href="https://arxiv.org/abs/2308.01263" target="_blank" rel="noopener noreferrer">arXiv:2308.01263</a>); Justin Cui et al. <em>OR-Bench: An Over-Refusal Benchmark for LLMs</em> (<a href="https://arxiv.org/abs/2405.20947" target="_blank" rel="noopener noreferrer">arXiv:2405.20947</a>).</li>',
    '  <li><span class="ref-venue">Open-Source</span> <strong>主流开源微调与后训练工具栈</strong>: HuggingFace <em>TRL</em> (<a href="https://github.com/huggingface/trl/releases" target="_blank" rel="noopener noreferrer">Releases</a>), <em>Axolotl</em> (<a href="https://github.com/axolotl-ai-cloud/axolotl/releases" target="_blank" rel="noopener noreferrer">Releases</a>), <em>LLaMA-Factory</em> (<a href="https://github.com/hiyouga/LLaMA-Factory/releases" target="_blank" rel="noopener noreferrer">Releases</a>), <em>Unsloth</em> (<a href="https://github.com/unslothai/unsloth/releases" target="_blank" rel="noopener noreferrer">Releases</a>), <em>ms-swift</em> (<a href="https://github.com/modelscope/ms-swift/releases" target="_blank" rel="noopener noreferrer">Releases</a>), PyTorch <em>TorchTitan</em> (<a href="https://github.com/pytorch/torchtitan/releases" target="_blank" rel="noopener noreferrer">Releases</a> — 整合已停止维护的 <a href="https://github.com/meta-pytorch/torchtune" target="_blank" rel="noopener noreferrer">TorchTune</a> 与暂停开发的 <a href="https://github.com/meta-pytorch/torchforge" target="_blank" rel="noopener noreferrer">TorchForge</a>).</li>',
    '</ol>'
  ].join('\n');

  /* ------------------------------------------------------------------------
     Chapter B8: 通用 LLM 评测体系、多模态（VLM/Omni）训练与模型融合
     ------------------------------------------------------------------------ */
  var b8Html = [
    '<div class="reading-guide">',
    '  <p class="reading-guide-title">阅读指引 · 本章定位、前置知识与模型全生命周期主线</p>',
    '  <p><strong>适用读者</strong>：大模型训练 / 后训练工程师、多模态算法工程师与负责模型选型验收的技术负责人。建议已掌握 <a class="cross-link" href="#b7">↗ B7 最小训练循环与 PEFT</a>、<a class="cross-link" href="#b1">↗ B1 现代架构（RoPE/MoE/原生多模态）</a> 及 <a class="cross-link" href="#b5">↗ B5 缩放定律、WSD 退火与数据去污染</a>。</p>',
    '  <ul>',
    '    <li><strong>核心主线</strong>：补齐模型训练全生命周期中“光会训还不够”的三项工程支柱——<strong>① 通用 LLM 评测体系</strong>（从跨词表 <code>BPB</code>、Base 与 Instruct 协议分化，到 Proxy Ladder 与 CI 回归门禁）；<strong>② 多模态（VLM / Native-Omni）训练</strong>（<code>CLIP → SigLIP-2 → NaViT/AnyRes + M-RoPE</code>、连接器与无编码器路线、渐进解冻配方与全双工语音架构）；<strong>③ 模型融合与稀疏升级</strong>（<code>EMA/SWA/Model Soups</code>、<code>SLERP / TIES / DARE</code> 与 <code>Dense → MoE Sparse Upcycling</code>）。</li>',
    '    <li><strong>跨柱衔接</strong>：本章聚焦模型侧通用评测、视觉/语音训练与权重合并；多模态推理引擎部署见 <a class="cross-link" href="#a8">↗ A8 本地量化与多模态推理</a>，端到端 Agent 轨迹可靠性（<code>pass^k</code> / <code>Cohen\'s κ</code>）见 <a class="cross-link" href="#c6">↗ C6 Agent 评测与安全</a>。</li>',
    '  </ul>',
    '</div>',

    '<div class="problem-opener">',
    '  <p class="problem-opener-label">OPENING ENGINEERING PUZZLE · 开篇三重全生命周期工程难题</p>',
    '  <p><strong>难题一（验证 Loss 降了 <code>0.08</code>，线上 JSON 却频繁报错、数学退步 6 分）</strong>：团队刚跑完一轮 10B Token 的继续预训练与 SFT，监控面板上验证集交叉熵下降了 <code>0.08 nats</code>；同时换用新 152K 词表后，Token 困惑度 PPL 反而从 <code>6.05</code> 升到了 <code>11.59</code>。新模型究竟是变强还是变弱了？为什么验证 Loss 下降反而伴随着线上 JSON 格式破坏和数学准确率回落？</p>',
    '  <p><strong>难题二（给文本基座加上视觉能力后，原本的编程能力却大幅退步）</strong>：业务需要把自研 14B 文本模型升级为能读懂 PDF 财报表格与前端截图的视觉语言模型（VLM）。同事直接把 <code>SigLIP</code> 视觉编码器接到 LLM 前面、全参解冻训了 3M 图文对，结果不仅小字表格 OCR 模糊不清（固定 <code>336×336</code> 缩放丢失像素细节），原本 <code>HumanEval+</code> 82% 的纯文本编程通过率也滑落到 54%。</p>',
    '  <p><strong>难题三（如何不花重训算力，把 3 个垂直微调权重合体并升级稀疏 MoE？）</strong>：三条业务线基于同一基座分别微调出代码版、金融 SQL 版和合规对话版三个 SFT 权重，线上维护三套 GPU 集群成本翻三倍；简单按 <code>1/3</code> 线性平均后格式全乱，该如何用 <strong>SLERP / TIES / DARE</strong> 实现低损耗合体，以及如何通过 <strong>Sparse Upcycling</strong> 把成熟的 8B 稠密基座平稳升级成 <code>8×8B</code> 稀疏 MoE？本章将逐一给出数学推导、工程配方与可运行 PyTorch 代码。</p>',
    '</div>',

    '<h2 id="b8-eval-methodology">一、通用 LLM 评测方法论：从 BPB 到 Base / Instruct / Reasoning 全链路门禁</h2>',
    '<p>没有可靠的评测标尺，预训练数据清洗、架构改动或微调超参调优都只能凭感觉猜测。工程里最容易踩的误区，就是把单一验证集 Loss 或已经饱和的旧榜单分数直接等同于真实能力。</p>',

    '<h3 id="b8-loss-vs-bpb">1. 为什么验证 Loss 下降不等于能力上升？PPL 陷阱与词表无关 BPB 公式</h3>',
    '<p>验证 Loss 下降而真实业务能力退步，背后通常有四类原因：<strong>① 分布漂移</strong>（通用网页验证集 Loss 下降，可能只是模型更贴近网页散文风格，却挤占了严格 JSON 语法与多步符号推理的容量）；<strong>② 数据污染假象</strong>（验证题或其改写版混入训练集，详见 <a class="cross-link" href="#b5">↗ B5 两级去污染</a>）；<strong>③ 代理损失饱和</strong>（如 <a class="cross-link" href="#b5">↗ B5 混合查表架构观察</a>，堆大查表记忆可以让交叉熵持续下降，下游推理指标却提前饱和）；<strong>④ 词表口径陷阱（PPL 不能跨分词器横向比较）</strong>。</p>',
    '<p>困惑度 <code>PPL = exp(L_tok)</code> 度量的是“模型每预测 <strong>1 个 Token</strong> 时的等效分支数”。当词表从 <code>32K</code> 扩到 <code>152K</code>（见 <a class="cross-link" href="#f1">↗ F1 词表膨胀率</a>），每个 Token 覆盖的原始字节数变长、候选空间扩大近 5 倍，单个 Token 本身更难预测，因此真实压缩能力更强的大词表模型反而常常显示出<strong>更高的 Token PPL</strong>。要跨词表、跨架构公平衡量模型对同一份 UTF-8 文本的信息压缩率，必须统一换算为词表无关的 <strong>BPB（Bits-Per-Byte，每字节比特数）</strong>：</p>',

    '<div class="formula-card">',
    '  <div class="formula-header">',
    '    <span>跨词表公平压缩尺：BPB（Bits-Per-Byte）与选择题字节归一化评分</span>',
    '    <span class="formula-tag">EVAL METRICS · B8</span>',
    '  </div>',
    '  <div class="formula-expr">' +
    '① Token 困惑度（仅限同词表）：   PPL = exp( L_tok ) = exp( (1 / N_tok) · Σ -ln p(x_t | x_&lt;t) )\n' +
    '② 词表无关 BPB（跨词表公平）：    BPB = ( Σ -ln p(x_t | x_&lt;t) ) / ( N_bytes · ln 2 ) = (L_tok / ln 2) · (N_tok / N_bytes)\n' +
    '③ 多选题字节归一化 (acc_norm)：   Score_norm(c | x) = (1 / len_bytes(c)) · Σ_(t∈c) log p(c_t | x, c_&lt;t)' +
    '</div>',
    '  <dl class="formula-legend">',
    '    <div><dt>N_bytes</dt><dd>评测文本按原始 UTF-8 编码的总字节数，与任何分词器实现无关，是客观统一的信息量基准</dd></div>',
    '    <div><dt>N_tok / N_bytes</dt><dd>分词器的字节级膨胀率（Fertility 倒数）；大词表该比值更小，在 BPB 分子分母中自动抵消</dd></div>',
    '    <div><dt>acc_norm</dt><dd>Base 模型评测选择题（ARC / HellaSwag）的必备归一：因为每个 Token 的对数概率都是负数，不除字节长度会天然偏向字数最短的选项</dd></div>',
    '    <div><dt>ln 2 ≈ 0.693147</dt><dd>将 PyTorch 默认自然对数（nats）换算为香农比特（bits）的精确换算常数</dd></div>',
    '  </dl>',
    '  <p class="formula-intuition"><strong>手算拆解开篇难题一：</strong>在同一份 <code>N_bytes = 100,000 B</code> 原始测试文本上对比两个模型：<br>· <strong>模型 A（32K 旧词表）</strong>：切出 <code>N_tok = 38,000</code>（<code>2.63 B/tok</code>），平均 <code>L_tok = 1.80 nats</code>，<code>PPL = 6.05</code>，算出 <strong><code>BPB_A = (38,000 × 1.80) / (100,000 × 0.693147) = 0.9868 bits/byte</code></strong>。<br>· <strong>模型 B（152K 新词表）</strong>：切出 <code>N_tok = 25,000</code>（<code>4.00 B/tok</code>），平均 <code>L_tok = 2.45 nats</code>，<code>PPL = 11.59</code>（表面高出 <code>1.92×</code>），但算出 <strong><code>BPB_B = (25,000 × 2.45) / (100,000 × 0.693147) = 0.8837 bits/byte</code></strong>。<br>结论一目了然：尽管模型 B 的 PPL 高了近一倍，但它的真实字节压缩效率反而<strong>领先模型 A <code>10.45%</code></strong>。因此跨词表选型不能比 PPL，一律以 <strong>BPB</strong> 为准；同理，做多项选择对数似然评测时必须使用字节归一化 <code>acc_norm</code>，否则更短的错误选项往往因为累加的负项少而被误判胜出。</p>',
    '</div>',

    '<h3 id="b8-base-vs-instruct-eval">2. Base 模型 vs Instruct / Reasoning 评测协议与六维基准能力谱系</h3>',
    '<p>第二条关键原则是<strong>评测协议必须匹配模型所处的训练阶段</strong>。拿对话模板去测 Base 基座，基座不懂何时输出终止符，会在续写废话里把分数拉低；反过来，用纯 log-likelihood 选项概率去测 Instruct 或 Reasoning 模型，又完全绕开了思维链（CoT）推理和指令遵循，测出的分数与线上真实体验脱节：</p>',

    '<div class="compare-grid">',
    '  <div class="compare-col" data-tone="info">',
    '    <p class="compare-col-title">Base 基座模型评测协议（预训练 / Mid-Training）</p>',
    '    <ul>',
    '      <li><strong>核心方法</strong>：<strong>Log-Likelihood Multiple-Choice</strong>（计算各候选续写的字节归一化对数概率 <code>acc_norm</code>）配合 <strong>Few-Shot In-Context 补全</strong>（3–5 shot 引导格式，不套 Chat Template）。</li>',
    '      <li><strong>核心优势</strong>：只需一次 Prefill 前向（无自回归解码），速度快、无采样随机波动、缩放曲线平滑连续，适合预训练中期对比架构与数据配方。</li>',
    '      <li><strong>局限盲区</strong>：无法评估多轮对话体验、安全拒答边界、工具 JSON Schema 稳定性以及长 CoT 自我纠错能力。</li>',
    '    </ul>',
    '  </div>',
    '  <div class="compare-col" data-tone="ok">',
    '    <p class="compare-col-title">Instruct / Reasoning 模型评测协议（SFT / DPO / RLVR）</p>',
    '    <ul>',
    '      <li><strong>核心方法</strong>：严格套用官方 <strong>Chat Template</strong> 执行真实自回归解码，采用 <strong>Generative Pass@1 / Exact Match / 程序验证器 / Rubric Judge</strong> 判分（小样本高难度题集采用 <code>avg@K</code> 压低抽样方差）。</li>',
    '      <li><strong>解码参数卫生</strong>：推理模型（如 R1/QwQ 风格）不宜强行设为 <code>temperature = 0</code> 贪心解码（容易陷入重复循环），应遵循推荐采样温度（常见 <code>T = 0.6, top_p = 0.95</code>）并给足 <code>max_tokens</code>。</li>',
    '      <li><strong>局限盲区</strong>：推理耗时高（长 CoT 耗时放大 10–50×），且对答案正则提取器、裁判偏置与提示词微小变动高度敏感。</li>',
    '    </ul>',
    '  </div>',
    '</div>',

    '<p>面对常规老榜单普遍趋于饱和（例如初代 MMLU 与 HumanEval 区分度大幅下降），主流模型验收已形成抗饱和的<strong>六维基准能力矩阵</strong>与<strong>五套核心开源评测基础设施</strong>：</p>',

    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr><th scope="col">能力维度</th><th scope="col">代表基准</th><th scope="col">评分协议与设计防线</th><th scope="col">典型失效信号</th></tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>1. 广度知识、前沿科学与幻觉校准</strong></td><td><code>MMLU-Pro</code>、<code>GPQA Diamond</code>、<strong><code>HLE</code>（Humanity\'s Last Exam）</strong>与幻觉/未知拒答校准集</td><td>生成式 CoT 配合选项或短答抽取；幻觉校准集同步惩罚胡编乱答并奖励在不确定时诚实拒答</td><td>SFT 过拟合时 <code>MMLU-Pro</code> 下滑 <code>&gt; 3 pts</code>；面对生僻事实强行编造导致幻觉率上升</td></tr>',
    '      <tr><td><strong>2. 数学与深度推理</strong></td><td><code>MATH-500</code>、<strong><code>AIME 2025 / 2026</code></strong>（30 题竞赛整数解）</td><td>符号等价校验（<code>SymPy</code> / <code>math-verify</code>）；AIME 题量少，必须跑 <code>avg@16–64</code> 压低抽样标准误</td><td><code>max_tokens</code> 截断过短导致推导未完成即收尾，得分大幅失真</td></tr>',
    '      <tr><td><strong>3. 算法与软件工程代码</strong></td><td><code>HumanEval+ / MBPP+ (EvalPlus)</code>、<code>LiveCodeBench</code>、<code>SWE-bench Verified</code> 与 <code>SWE-bench Pro</code></td><td>隔离容器单测与真实多仓修补；<code>LiveCodeBench</code> 按题目发布日期滚动切分防数据泄露</td><td>背题模型在旧 HumanEval 得分很高，但在新日期 <code>LiveCodeBench</code> 或真实仓库修补中明显掉队</td></tr>',
    '      <tr><td><strong>4. 严格指令与格式遵循</strong></td><td><code>IFEval</code>（541 条可验证规则）与多约束指令泛化集</td><td>确定性 Python 规则校验（<code>prompt-level</code> 与 <code>instruction-level strict</code>）</td><td>上线“JSON 格式损坏”与多约束漏遵循最敏感的信号，回归门禁必选项</td></tr>',
    '      <tr><td><strong>5. 开放对话、偏好与 RM 评估</strong></td><td><code>Arena-Hard</code>、<code>AlpacaEval 2 LC</code>、<strong><code>RewardBench 2</code></strong>（ICLR 2026，<code>arXiv:2506.01937</code>）</td><td>双盲成对裁判配<strong>长度控制（LC Win Rate）</strong>；<code>RewardBench 2</code> 用未见多选提示取代已饱和的 v1（顶榜 RM 降约 20 分）</td><td>不做长度控制时冗长套话虚涨；仅测 RewardBench v1 掩盖 RM 过拟合</td></tr>',
    '      <tr><td><strong>6. 长上下文真实检索与聚合</strong></td><td><code>RULER</code>（4K–128K+）、<strong><code>LongBench v2</code></strong>（<code>arXiv:2412.15204</code>，长文跨段推理）、<code>InfiniteBench</code></td><td>合成多针聚合压力测试（<code>RULER</code> 有效窗口 ≥ 85%）加真实长文跨段推理（<code>LongBench v2</code>）</td><td>单针 NIAH 全绿，但在 <code>RULER / LongBench v2</code> 多跳聚合上跌破 50%</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',

    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr><th scope="col">开源评测套件 / 协议</th><th scope="col">维护方</th><th scope="col">主要适用场景</th><th scope="col">关键工程特性</th></tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong><code>lm-evaluation-harness</code></strong></td><td>EleutherAI</td><td>全行业 Base/Instruct 通用评测底座（300+ 任务）</td><td>原生对接 <code>vLLM / SGLang / FSDP</code>；新版已修复历史版本中的 few-shot 泄露与约 <code>3×</code> 过窄的组标准误（group stderr）统计缺陷，并内置 <code>InfiniteBench</code> 等长窗任务</td></tr>',
    '      <tr><td><strong><code>Inspect AI</code> &amp; <code>LightEval</code></strong></td><td>UK AISI / HuggingFace</td><td>多轮沙箱 Agent 评测、安全红队与高频预训练/推理评测</td><td><code>Inspect AI</code> 擅长隔离容器工具评测与安全红队；<code>LightEval</code> 可直接复用 <code>Inspect AI</code> 作为执行后端，兼顾 <code>vLLM / SGLang</code> 分布式 <code>avg@K</code> 吞吐与沙箱能力</td></tr>',
    '      <tr><td><strong><code>Every Eval Ever</code> 统一日志规范</strong></td><td>开源评测联盟（<code>arXiv:2606.14516</code>）</td><td>跨框架统一结果归档与统计可复现审计</td><td>用统一 Schema 汇聚 <code>lm-eval / HELM / Inspect AI</code> 的逐题日志、模板哈希、采样超参与标准误，减少不同榜单口径对齐成本</td></tr>',
    '      <tr><td><strong><code>EvalPlus</code></strong></td><td>UIUC 等</td><td>代码生成边界质检（<code>HumanEval+ / MBPP+</code> 扩充 <code>80×</code> 边界单测）</td><td>Docker 隔离沙箱快速复验，识别只过基础示例测试却漏掉边界条件的伪通过代码</td></tr>',
    '      <tr><td><strong><code>OpenCompass</code></strong></td><td>上海 AI Lab</td><td>中英文双语、长上下文与视觉多模态（配 <code>VLMEvalKit</code>）评测</td><td>中文与多模态基准覆盖较全，支持多机并发调度与可视化对比报告</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',

    '<h3 id="b8-proxy-ladder-ci">3. 预训练 Proxy Ladder 与后训练 CI 回归门禁</h3>',
    '<p>工程上既不能每训 1,000 步就跑一次耗时 12 小时的全量榜单，也不能等到训练全部结束才“开盲盒”。成熟训练团队通常构建<strong>三层渐进评测漏斗（Proxy Ladder + CI Gate）</strong>：</p>',
    '<ul>',
    '  <li><strong>Tier-0 · 高频代理阶梯（预训练每 <code>2K–5K</code> 步，耗时 &lt; 10 分钟）</strong>：挑选在中小算力尺度下已具备<strong>单调平滑斜率与低方差</strong>的代理集——多域去污染 <strong>BPB</strong>（网页/代码/数学/论文分域）配合 <code>HellaSwag / ARC-Easy / Winogrande / GSM8K-5shot</code>，实时跟踪架构消融与 WSD 退火收益（见 <a class="cross-link" href="#b5">↗ B5</a>）。</li>',
    '  <li><strong>Tier-1 · 后训练自动 CI 回归门禁（每次 SFT/LoRA/DPO 提交或检查点落盘，耗时 ~20 分钟）</strong>：锁定固定 Prompt 模板与随机种子，通过本地 <code>vLLM / SGLang</code> 并发运行 <strong><code>IFEval</code>（格式硬底线，退步 &gt; 1.5% 阻断合并）+ <code>MATH-500</code> + <code>HumanEval+</code> + 私有核心业务黄金集（50–200 题）+ <code>XSTest</code> 误拒率</strong>。</li>',
    '  <li><strong>Tier-2 · 发版全量与 Agent 闭环验收</strong>：叠加 <code>GPQA Diamond / HLE / AIME / LiveCodeBench / SWE-bench Pro / LongBench v2 / RULER / RewardBench 2</code> 与 <a class="cross-link" href="#b5">↗ B5 数据去污染审计</a>，并按统一日志规范归档基于 <code>Inspect AI</code> 的多轮工具调用 <code>pass^k</code> 与裁判校准结果（衔接 <a class="cross-link" href="#c6">↗ C6 Agent 评测</a> 与 <a class="cross-link" href="#c8">↗ C8 Day-1 CI 门禁</a>）。</li>',
    '</ul>',

    '<div class="callout callout-info">',
    '  <p class="callout-title">工程实操防坑 · 评测脚本漂移、答案提取器缺陷与块扩散模型解码敏感度</p>',
    '  <p>团队协作中，不少“模型突然退步 4 分”的警报并非模型变差，而是<strong>评测脚本自身发生了静默漂移</strong>：例如升级了 <code>lm-evaluation-harness</code> 版本改变了默认 Prompt，或者数学正则把 <code>\\boxed{\\frac{1}{2}}</code> 抽错成 <code>1/2</code> 判错。此外，面向块扩散语言模型（dLLM）的代码实证研究（<code>arXiv:2612.42245</code>）也提醒：<strong>评测非自回归或块扩散模型时不能直接套用默认解码参数</strong>——块长、步数与重掩码阈值等解码超参对生成质量的影响极大（代码摘要任务上合理调参即可带来 <code>+19.7%</code> BLEU 与 <code>+30.6%</code> ROUGE-L 的改善）。生产级评测流水线应按 <strong>Every Eval Ever</strong> 规范锁定三要素：① 固定评测套件 Git Commit 与任务配置哈希；② 数学与符号题优先使用 <code>math-verify / SymPy</code> 等价判定而非脆弱正则，并留存前 50 条判错样本供人工复核；③ 统一记录 <code>model_sha + chat_template_sha + decoding_params</code> 元组，杜绝跨口径误判。</p>',
    '</div>',

    '<figure class="diagram-figure">',
    '  <div class="diagram-scroll">',
    '    <svg class="tech-diagram" viewBox="0 0 760 390" role="img" aria-label="图 B8-1：LLM 全生命周期三层渐进评测体系（Tier-0 BPB 代理阶梯、Tier-1 后训练 CI 门禁与 Tier-2 发版全量验收）">',
    '      <defs>',
    '        <marker id="b8-f1-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-ink)" />',
    '        </marker>',
    '        <marker id="b8-f1-dash" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-line)" />',
    '        </marker>',
    '      </defs>',
    '      <rect x="0" y="0" width="760" height="390" rx="6" fill="var(--diag-bg)" />',
    '      <text x="380" y="28" text-anchor="middle" fill="var(--diag-ink)" font-size="15" font-weight="700">LLM 全生命周期三层评测漏斗：高频 BPB 代理 → CI 回归门禁 → 发版六维验收</text>',

    '      <rect x="22" y="54" width="218" height="170" rx="6" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.6" />',
    '      <text x="131" y="78" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">Tier-0 · 预训练 Proxy Ladder</text>',
    '      <text x="131" y="100" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">每 2K–5K 步 · &lt; 10 min</text>',
    '      <text x="36" y="126" fill="var(--diag-ink)" font-size="12">• 分域词表无关 BPB (文/码/数)</text>',
    '      <text x="36" y="150" fill="var(--diag-ink)" font-size="12">• Log-Likelihood acc_norm 代理</text>',
    '      <text x="36" y="174" fill="var(--diag-ink)" font-size="12">• 低方差、单调缩放斜率检验</text>',
    '      <text x="36" y="198" fill="var(--diag-ink)" font-size="12">• 工具: LightEval / lm-eval</text>',

    '      <rect x="271" y="54" width="218" height="170" rx="6" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.6" />',
    '      <text x="380" y="78" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">Tier-1 · 后训练 CI 回归门禁</text>',
    '      <text x="380" y="100" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">每次 SFT/LoRA/DPO · ~20 min</text>',
    '      <text x="285" y="126" fill="var(--diag-ink)" font-size="12">• IFEval 严格格式/JSON 红线</text>',
    '      <text x="285" y="150" fill="var(--diag-ink)" font-size="12">• MATH-500 + EvalPlus 回归</text>',
    '      <text x="285" y="174" fill="var(--diag-ink)" font-size="12">• 私有业务黄金集 + XSTest</text>',
    '      <text x="285" y="198" fill="var(--diag-ink)" font-size="12">• 阻断退步 &gt; 1.5% 的权重合并</text>',

    '      <rect x="520" y="54" width="218" height="170" rx="6" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.6" />',
    '      <text x="629" y="78" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">Tier-2 · 发版全量六维验收</text>',
    '      <text x="629" y="100" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">版本冻结前 · 全量深度评测</text>',
    '      <text x="534" y="126" fill="var(--diag-ink)" font-size="12">• MMLU-Pro / GPQA / AIME avg@32</text>',
    '      <text x="534" y="150" fill="var(--diag-ink)" font-size="12">• LiveCodeBench / RULER 长文</text>',
    '      <text x="534" y="174" fill="var(--diag-ink)" font-size="12">• Arena-Hard LC + 去污染复核</text>',
    '      <text x="534" y="198" fill="var(--diag-ink)" font-size="12">• 衔接 C6 Agent pass^k 验收</text>',

    '      <line x1="240" y1="138" x2="267" y2="138" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#b8-f1-arrow)" />',
    '      <line x1="489" y1="138" x2="516" y2="138" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#b8-f1-arrow)" />',

    '      <rect x="22" y="256" width="716" height="114" rx="6" fill="var(--diag-slate)" stroke="var(--diag-slate-stroke)" stroke-width="1.3" />',
    '      <text x="380" y="280" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">四大评测防误判工程铁律（决定结论可信度）</text>',
    '      <text x="40" y="306" fill="var(--diag-ink)" font-size="12">1. 跨词表比 BPB 不比 PPL（例：152K 模型 PPL 11.59 表面更差，实则 BPB 0.8837 胜 32K 的 0.9868 达 10.45%）</text>',
    '      <text x="40" y="330" fill="var(--diag-ink)" font-size="12">2. 协议严格对齐：Base 测 log-likelihood / few-shot；Instruct 测官方 Chat Template + 推荐采样温度</text>',
    '      <text x="40" y="354" fill="var(--diag-ink)" font-size="12">3. 统计显著性护栏：小样本基准（如 AIME 30 题单次 SE = 9.13%）必须用 avg@16–64 + 配对检验证实非噪声</text>',
    '    </svg>',
    '  </div>',
    '  <figcaption class="diagram-caption">图 B8-1：从预训练高频 BPB Proxy Ladder、后训练自动 CI 回归门禁到发版六维深度验收的三层评测工程体系。</figcaption>',
    '</figure>',

    '<details class="optional-deep deep-derivation">',
    '  <summary>小样本高方差陷阱推导：为什么 AIME（30 题）单次采样 <code>+6.7%</code> 提升完全可能是纯噪声？</summary>',
    '  <div class="optional-deep-body">',
    '    <p>设基准包含 <code>N</code> 道独立二元判分题，模型真实平均正确率为 <code>p</code>。单次采样得分 <code>p̂</code> 的二项标准误为 <code>SE = √(p(1-p)/N)</code>：</p>',
    '    <div class="math-block">',
    '      <div>AIME (N = 30, p = 0.50)：    SE = √(0.25 / 30) = 9.13%  ⇒  95% 置信区间宽达 ±17.9%（±5.4 题）</div>',
    '      <div>MATH-500 (N = 500, p = 0.70)：SE = √(0.21 / 500) = 2.05%  ⇒  两模型差 &lt; 3% 难言显著</div>',
    '      <div>独立采样 K 次求 avg@K：     题目内随机采样方差缩小 K 倍，工程上 AIME 普遍取 K = 32 或 64</div>',
    '    </div>',
    '    <p>此外，比较新旧两个 Checkpoint（A vs B）时，切忌只看总分均值差，而应对<strong>完全相同的题集执行配对 McNemar 检验或配对 Bootstrap</strong>（剔除两模型同对同错的共有方差），可将检出真实回归所需的样本量缩小 <code>2×–4×</code>。</p>',
    '  </div>',
    '</details>',

    '<h2 id="b8-multimodal">二、多模态（VLM / Native-Omni）模型训练与架构演进</h2>',
    '<p>现代大模型已从纯文本系统扩展为统一处理图文、长视频与实时语音的多模态底座：包括擅长解析扫描 PDF 表格与 UI 截图的 <strong>VLM（Vision-Language Model）</strong>，以及支持边听边想边说的 <strong>Native-Omni 全模态模型</strong>（如 <code>Qwen3-VL / InternVL3.5 / Qwen3.5–3.8-Omni / LLaDA3.0-Live / Ling-3.3-flash / Hy4.1-flash</code>）。理解视觉编码器、跨模态连接器与渐进解冻训练配方，是构建不遗忘语言能力的多模态模型的基础。</p>',

    '<h3 id="b8-vision-encoder">1. 视觉编码器演进：CLIP → SigLIP-2 → 动态原分辨率 NaViT / AnyRes 与 M-RoPE</h3>',
    '<p>早期 VLM（如初代 LLaVA）采用冻结的 <strong>CLIP ViT-L/14</strong>，把任何长宽比的图片强制压缩成 <code>224×224</code> 或 <code>336×336</code> 正方形——这直接解释了开篇难题二：一张 <code>1600×2400</code> 的财务报表 PDF 压成 <code>336×336</code> 后，每个数字只剩寥寥几个模糊像素，连人眼都辨认不出，OCR 自然频频出错。工程上通过三条演进解决了这一局限：</p>',
    '<ul>',
    '  <li><strong>① 对比损失演进（<code>CLIP</code> → <code>SigLIP / SigLIP-2</code>）</strong>：CLIP 采用跨整批样本的 InfoNCE Softmax 对比损失，强依赖 <code>32K</code> 超大全局批大小与跨节点全局汇总；Google <strong>SigLIP</strong> 将其改为逐图文对独立的 <strong>Sigmoid 二元交叉熵</strong>，摆脱超大 Batch 依赖并在中等批大小下获得更细粒度的图文对齐；<strong>SigLIP-2（<code>arXiv:2502.14786</code>）</strong>进一步结合密集描述生成、自蒸馏与局部定位目标，成为开源 VLM 常用的视觉骨干（例如 <code>Hy4.1-flash</code> 采用 <code>SigLIP-2</code> 配合 <code>2×2</code> 空间合并接入多模态主干）。</li>',
    '  <li><strong>② 动态分辨率方案 A：<code>AnyRes</code> 网格切片与动态压缩路由（<code>LLaVA-NeXT</code> → <code>InternVL3 / InternVL3.5</code>）</strong>：与其把 <code>1600×2400</code> 的长报表硬塞进一张 <code>336×336</code> 方格，<code>AnyRes</code> 按原图长宽比自动匹配网格（例如切为 <code>2×3 = 6</code> 张 <code>448×448</code> 高清局部瓦片），再附带 1 张缩放后的全局缩略图提供整体版面上下文，既保留小字清晰度又不丢宏观布局。后续 <strong><code>InternVL3</code>（<code>arXiv:2504.10479</code>）</strong>转向原生多模态联合预训练，<strong><code>InternVL3.5</code>（<code>arXiv:2508.18265</code>）</strong>进一步引入按图像信息密度动态分配压缩率的视觉分辨率路由（细节密集的表格保留高 Token 预算，纯色背景图自动高倍压缩），再结合多阶段强化学习提升复杂视觉推理。</li>',
    '  <li><strong>③ 动态分辨率方案 B：<code>NaViT</code> 原生可变分辨率 + <code>M-RoPE</code> 3D 旋转位置编码（<code>Qwen2.5-VL → Qwen3-VL / Qwen4</code>）</strong>：完全抛弃固定正方形切片，直接把任意长宽比原图按原生像素切成变长 Patch 序列（ViT 内用 2D-RoPE 与变长 Packing），同时在 LLM 主干内把 1D RoPE 扩展为 <strong>M-RoPE（多维旋转位置编码）</strong>——沿<strong>时间 <code>t</code>、高度 <code>h</code>、宽度 <code>w</code></strong> 三个正交频率通道独立编码时空坐标，支撑长视频理解、精准空间定位与 GUI 界面操作。</li>',
    '</ul>',

    '<div class="formula-card">',
    '  <div class="formula-header">',
    '    <span>VLM 视觉 Token 预算、<code>2×2</code> Pixel Shuffle 压缩与 M-RoPE 3D 坐标方程</span>',
    '    <span class="formula-tag">VLM / M-ROPE · B8</span>',
    '  </div>',
    '  <div class="formula-expr">' +
    '① 原始 Patch 数：          N_raw = (H / p) × (W / p)       （如 1120×1120 @ p=14 ⇒ 80×80 = 6,400 Patch）\n' +
    '② 2×2 Pixel Shuffle 合并： N_vis = N_raw / 4,  d_cat = 4·d_v → MLP → d_llm （6,400 → 1,600 Token，注意力 FLOP 降 16×）\n' +
    '③ M-RoPE 频率切分 (d_h=128)：64 旋转对 = 16(时间 t) + 24(高度 h) + 24(宽度 w)\n' +
    '④ 文本严格退化恒等式：     纯文本 Token 令 (t, h, w) = (pos, pos, pos) ⇒ 严格退化为标准 1D RoPE' +
    '</div>',
    '  <dl class="formula-legend">',
    '    <div><dt>Pixel Shuffle 2×2</dt><dd>将空间上相邻 <code>2×2</code> 共 4 个视觉 Patch 沿通道维拼接（<code>4·d_v</code>），再经两层 MLP 投影到 <code>d_llm</code>；保留局部空间结构，同时把 LLM 侧视觉 Token 数与 KV Cache 压至 <strong><code>1/4</code></strong></dd></div>',
    '    <div><dt>动态帧率时间轴 t</dt><dd>对静态图像，整张图所有视觉 Token 共享同一 <code>t = p_0</code>，<code>(h, w)</code> 取 2D 网格坐标；对视频流，<code>t</code> 按物理时间戳（如每秒 2 格）递增，让模型原生感知视频绝对时长</dd></div>',
    '    <div><dt>位置续接法则</dt><dd>紧随一张 <code>H_m × W_m</code> 合并网格图之后的下一个文本 Token，其位置 ID 从 <code>p_0 + max(H_m, W_m)</code> 续接，避免坐标重叠</dd></div>',
    '    <div><dt>视觉 Prefill 算力账</dt><dd>1 张 <code>1120×1120</code> 图若不压缩占 <code>6,400</code> Token，20 页 PDF 就会逼近 <code>128K</code>；经 <code>2×2</code> 压缩后降至 <code>32K</code>，直接决定多模态服务成本与首字延迟（衔接 <a class="cross-link" href="#a8">↗ A8</a>）</dd></div>',
    '  </dl>',
    '  <p class="formula-intuition"><strong>M-RoPE 的架构兼容直觉：</strong>纯文本位置令 <code>t = h = w = pos</code>，意味着从纯文本预训练基座升级为多模态模型时，<strong>完全兼容原有纯文本权重与位置先验、第 0 步零破坏</strong>，同时为图像 2D 空间邻接关系与视频 3D 时空演化提供了原生的相对位移几何结构。</p>',
    '</div>',

    '<h3 id="b8-connector-omni">2. 视觉-语言连接器、Native-Omni 演进与全双工语音架构</h3>',
    '<p>把视觉或音频信号接入语言骨干，工程路线分化为<strong>“外挂编码器 + 连接器（Projector）”</strong>、<strong>“Thinker-Talker 全模态解耦”</strong>与<strong>“无编码器原生融合（Encoder-Free / Early-Fusion）”</strong>三条主线（规格对照见 <a class="cross-link" href="#b1">↗ B1 原生多模态架构</a>）：</p>',

    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr><th scope="col">多模态接入架构</th><th scope="col">代表模型</th><th scope="col">单图 / 音频 Token 特征</th><th scope="col">OCR / 实时交互保真度</th><th scope="col">训练数据与算力门槛</th></tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>2-Layer MLP Projector</strong></td><td>LLaVA-1.5 / 早期 VLM</td><td><code>576–729</code>（固定分辨率）</td><td>中（受限于输入缩放）</td><td>极低（百万图文对数小时可对齐）</td></tr>',
    '      <tr><td><strong>ViT + <code>2×2</code> Pixel Shuffle / 动态路由</strong></td><td><strong><code>Qwen3-VL</code>、<code>InternVL3 / 3.5</code></strong>、<code>Hy4.1-flash</code>（SigLIP-2）</td><td><code>256–2,048</code>（按图分辨率动态分配）</td><td><strong>极高</strong>（保留空间局部与高清 OCR/GUI 细节）</td><td>中（当前开源与企业级 VLM 主流平衡点）</td></tr>',
    '      <tr><td><strong>Thinker-Talker Native-Omni</strong></td><td><strong><code>Qwen3.5-Omni</code></strong>（<code>2604.15804</code>）、<strong><code>Qwen3.8-Omni</code></strong>（<code>2609.25611</code>）、<strong><code>LLaDA3.0-Live</code></strong>（<code>2612.44721</code>）</td><td>独立音频编码器 + 流式文本-语音对齐；400ms 分块摄入与 80ms 帧输出</td><td><strong>极高</strong>（支持 <code>1M</code> 全模态长上下文与 <strong><code>~10 ms</code> 首帧全双工</strong>）</td><td>高（需海量文本与音视频同步流式语料）</td></tr>',
    '      <tr><td><strong>Perceiver Resampler / Q-Former</strong></td><td>Flamingo / BLIP-2 / Llama-3.2 交叉注意力</td><td>固定 <code>64–256</code> 查询 Token</td><td>中低（固定瓶颈压缩易丢小字 OCR）</td><td>中高（极省 LLM Prefill，适合视频帧压缩）</td></tr>',
    '      <tr><td><strong>原生 Encoder-Free（Patch 直入）</strong></td><td>Chameleon、Gemma 4 12B Omni</td><td>按原始 Patch 线性投影直入主干</td><td>高（端到端统一理解与生成）</td><td>极高（需百亿级原生多模态语料 + QK-Norm 稳训）</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',

    '<p><strong>实时全双工语音与 Thinker-Talker 解耦直觉</strong>：当系统从图文 VLM 迈向 <strong>Omni（文本 + 视觉 + 实时语音）</strong> 时，最大工程难点在于用户希望“边听边想边说”且能随时打断，而单条自回归文本流在说话期间无法同步监听新输入。现代全双工语音架构普遍拆成职责分明的 <strong>Thinker（理解与推理大脑）</strong> 与 <strong>Talker（低延迟流式语音合成器）</strong> 两部分：</p>',
    '<ul>',
    '  <li><strong>长上下文全模态路线（<code>Qwen3.5-Omni</code> → <code>Qwen3.8-Omni</code>）</strong>：<code>Qwen3.5-Omni</code>（<code>arXiv:2604.15804</code>）采用 Thinker-Talker 混合 MoE 架构，配 <code>250K</code> 字节级多语种 BPE 词表、千万小时预训练的专用音频编码器与流式文本—语音对齐模块；后续 <strong><code>Qwen3.8-Omni</code>（<code>arXiv:2609.25611</code>）</strong>进一步把全模态原生窗口扩展至 <strong><code>1M</code> Token</strong>，支撑端到端长视频理解与实时语音 Agent。</li>',
    '  <li><strong>低延迟全双工与块扩散自投机路线（<code>LLaDA3.0-Live</code>，<code>arXiv:2612.44721</code>）</strong>：开源中英文实时全双工语音系统，<code>Thinker</code>（<code>7.9B-A1.3B</code> MoE）按 <code>400 ms</code> 块实时摄入 <code>16 kHz</code> 音频，并在同一套共享参数上联合优化自回归（AR）与块扩散（Block Diffusion）实现自投机解码（平均每步前向产出 <code>2.63</code> 个 Token）；<code>Talker</code> 则以 <code>80 ms</code> 音频帧流式输出 <code>24 kHz</code> 语音，将首帧延迟压至约 <strong><code>10 ms</code></strong>，支持约 <code>600 ms</code> 级打断停口与自然续说。</li>',
    '  <li><strong>从离线拼接到流式编解码</strong>：语音理解侧通常用连续音频编码器（如 Whisper 风格下采样卷积 + Transformer）对齐文本语义，语音生成侧则用低帧率离散音频 Codec（如 <code>12.5–25 Hz</code> 的 Mimi Codec）将语音压成紧凑离散码元，使语言模型不必在海量原始采样点上做自回归计算。</li>',
    '</ul>',

    '<h3 id="b8-vlm-stages">3. VLM / Omni 多阶段训练配方与纯文本能力防遗忘</h3>',
    '<p>解决开篇难题二（“加上视觉后不会写代码”）的关键，在于<strong>严守冻结→解冻的渐进四阶段配方</strong>，并在全参阶段维持<strong>分层学习率与纯文本回放底线</strong>：</p>',

    '<ol class="step-timeline">',
    '  <li class="step-item">',
    '    <div class="step-head"><span class="step-num">01</span><span class="step-title">Stage 1 · 连接器模态对齐预热（Connector Alignment）</span><span class="step-badge">冻结 ViT + LLM · 仅训 Projector</span></div>',
    '    <div class="step-body">刚随机初始化的 MLP Projector 输出接近随机噪声；若一开始就全参解冻，随机反向梯度会在前 500 步迅速破坏 LLM 预训练表征。因此 Stage 1 锁死 ViT 与 LLM，仅以较高学习率（<code>1e-3</code>）在 <code>1M–10M</code> 图文描述对上把视觉特征空间对齐到词嵌入流形。</div>',
    '  </li>',
    '  <li class="step-item">',
    '    <div class="step-head"><span class="step-num">02</span><span class="step-title">Stage 2 · 高分辨率退火与全参联合预训练</span><span class="step-badge">全参解冻 · 分层 LR (ViT 0.1–0.2×)</span></div>',
    '    <div class="step-body">解冻 ViT、Projector 与 LLM，引入高清 OCR 文档、LaTeX 公式、图表、GUI 界面、代码截图与视频流；对已充分预训练的视觉编码器使用 <strong><code>0.1×–0.2×</code></strong> 的较小学习率，并始终混入 <strong><code>≥ 30%</code> 高质量纯文本退火语料</strong> 稳固语言基盘。</div>',
    '  </li>',
    '  <li class="step-item">',
    '    <div class="step-head"><span class="step-num">03</span><span class="step-title">Stage 3 · 多模态指令微调（VLM SFT）与防遗忘配比</span><span class="step-badge">强制 20%–40% 纯文本回放</span></div>',
    '    <div class="step-body">将多轮图文对话、工具读图与 <strong><code>20%–40%</code> 纯文本指令/代码/数学回放</strong>混合微调（1–2 Epoch），并采用按序列长度均衡分桶（Length-Balanced Bucketing）消除“单卡纯文本快步 vs 邻卡多张高清图慢步”导致的多卡同步等待气泡。</div>',
    '  </li>',
    '  <li class="step-item">',
    '    <div class="step-head"><span class="step-num">04</span><span class="step-title">Stage 4 · 多模态 RLVR 与抗视觉幻觉对齐</span><span class="step-badge">可验证读图/几何/GUI 坐标奖励</span></div>',
    '    <div class="step-body">针对数学几何题、图表精确取值、GUI 框选 IoU 与代码渲染对齐接入确定性验证器运行 GRPO/DAPO 或级联多阶段 RL（离线偏好预热 + 在线 GSPO，参见 <a class="cross-link" href="#b4">↗ B4</a>），配合视觉对比偏好对专项压制“不看图凭语言先验瞎编”的视觉幻觉。</div>',
    '  </li>',
    '</ol>',

    '<div class="callout callout-info">',
    '  <p class="callout-title">多卡 VLM 训练隐形瓶颈 · 视觉-文本计算不均衡（Modality Load Imbalance）与视频帧预算</p>',
    '  <p>在 8 卡或 64 卡分布式训练中，如果直接按样本条数随机分配给各张 GPU，Rank 0 可能刚好拿到 4 条纯文本问答（无需跑 ViT、仅 1,200 Token，耗时 <code>60 ms</code>），而 Rank 1 拿到 4 条多图财报加 32 帧视频（需跑完整 ViT 编码器加 <code>14,000</code> 视觉 Token，耗时 <code>420 ms</code>）——其余 7 张卡就会有 <strong><code>85%</code> 的时间空等 Rank 1 过同步屏障</strong>，有效 MFU 大幅下滑。生产级多模态数据加载器通常配合三项治理：① <strong>模态感知均衡打包（Modality-Aware Packing）</strong>：每张卡的微批同时锁定视觉图像块总量与总序列长度上限，并保护双向视觉 Token 不被因果掩码误裁；② <strong>动态切片与最大像素封顶</strong>：对每张图设 <code>min_pixels / max_pixels</code>（如单图封顶 <code>1,280–2,048</code> 合并视觉 Token），防止单张 4K 长截图触发单卡激活 OOM；③ <strong>视频自适应帧率与时间聚合</strong>：静态 PPT 或长讲座按 <code>0.5–1 fps</code> 抽帧，高速动作场景提至 <code>2 fps</code>，必要时对相邻两帧执行 <code>2×2×2</code> 时空三维卷积合并，在守住上下文预算的同时保留准确时空线索。</p>',
    '</div>',

    '<figure class="diagram-figure">',
    '  <div class="diagram-scroll">',
    '    <svg class="tech-diagram" viewBox="0 0 760 410" role="img" aria-label="图 B8-2：VLM 与 Native-Omni 多模态编码流（AnyRes/NaViT + Pixel Shuffle + Whisper/Codec → M-RoPE 骨干）及三阶段训练解冻谱">',
    '      <defs>',
    '        <marker id="b8-f2-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-ink)" />',
    '        </marker>',
    '        <marker id="b8-f2-dash" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-line)" />',
    '        </marker>',
    '      </defs>',
    '      <rect x="0" y="0" width="760" height="410" rx="6" fill="var(--diag-bg)" />',
    '      <text x="380" y="28" text-anchor="middle" fill="var(--diag-ink)" font-size="15" font-weight="700">VLM / Native-Omni 多模态融合架构与渐进解冻训练谱</text>',

    '      <rect x="16" y="54" width="162" height="72" rx="6" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.5" />',
    '      <text x="97" y="78" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">图像 / 视频流</text>',
    '      <text x="97" y="100" text-anchor="middle" fill="var(--diag-ink)" font-size="12">SigLIP-2 + NaViT/AnyRes</text>',
    '      <text x="97" y="118" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">原分辨率 14×14 Patch</text>',

    '      <rect x="16" y="138" width="162" height="70" rx="6" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.5" />',
    '      <text x="97" y="161" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">语音 / 音频流</text>',
    '      <text x="97" y="182" text-anchor="middle" fill="var(--diag-ink)" font-size="12">Whisper / Mimi Codec</text>',
    '      <text x="97" y="200" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">12.5–25 Hz 低帧率</text>',

    '      <rect x="16" y="220" width="162" height="58" rx="6" fill="var(--diag-slate)" stroke="var(--diag-slate-stroke)" stroke-width="1.5" />',
    '      <text x="97" y="246" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">纯文本 Token 流</text>',
    '      <text x="97" y="268" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">Embedding [V, d_llm]</text>',

    '      <rect x="202" y="54" width="162" height="154" rx="6" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.6" />',
    '      <text x="283" y="80" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">模态连接器 / 压缩桥</text>',
    '      <text x="283" y="106" text-anchor="middle" fill="var(--diag-ink)" font-size="12">2×2 Pixel Shuffle (4×)</text>',
    '      <text x="283" y="128" text-anchor="middle" fill="var(--diag-ink)" font-size="12">2-Layer MLP → d_llm</text>',
    '      <text x="283" y="152" text-anchor="middle" fill="var(--diag-ink)" font-size="12">音频步长卷积 + Adapter</text>',
    '      <text x="283" y="176" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">(Encoder-Free 则直接</text>',
    '      <text x="283" y="195" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">线性投影 Patch 进主干)</text>',

    '      <rect x="388" y="54" width="356" height="224" rx="6" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.7" />',
    '      <text x="566" y="80" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="700">统一自回归骨干 + M-RoPE 3D 位置</text>',
    '      <text x="404" y="108" fill="var(--diag-ink)" font-size="12">• 统一序列：[&lt;text&gt;, &lt;img&gt;, V_1..V_m, &lt;/img&gt;]</text>',
    '      <text x="404" y="134" fill="var(--diag-ink)" font-size="12">• M-RoPE：文本(p,p,p) · 图(t_0,r,c) · 视频推进 t</text>',
    '      <text x="404" y="160" fill="var(--diag-ink)" font-size="12">• 防模态冲突：QK-Norm + 按需模态独立 FFN (MoT)</text>',
    '      <text x="404" y="186" fill="var(--diag-ink)" font-size="12">• 分布式负载：按图文 Token 总量均衡分桶防掉队</text>',
    '      <text x="404" y="212" fill="var(--diag-ink)" font-size="12">• 统一输出头：文本 Token / 离散音频 Codec 回复</text>',
    '      <text x="404" y="246" fill="var(--diag-ink-muted)" font-size="12">1120² 高清图：6,400 Patch → 2×2 合并 1,600 Tok</text>',
    '      <text x="404" y="266" fill="var(--diag-ink-muted)" font-size="12">纯文本回放 ≥ 20%–40% 守住编程与数学推理基线</text>',

    '      <line x1="178" y1="90" x2="198" y2="90" stroke="var(--diag-ink)" stroke-width="1.8" marker-end="url(#b8-f2-arrow)" />',
    '      <line x1="178" y1="172" x2="198" y2="172" stroke="var(--diag-ink)" stroke-width="1.8" marker-end="url(#b8-f2-arrow)" />',
    '      <line x1="364" y1="130" x2="384" y2="130" stroke="var(--diag-ink)" stroke-width="1.8" marker-end="url(#b8-f2-arrow)" />',
    '      <line x1="178" y1="248" x2="384" y2="248" stroke="var(--diag-ink)" stroke-width="1.8" marker-end="url(#b8-f2-arrow)" />',

    '      <rect x="20" y="302" width="720" height="90" rx="6" fill="var(--diag-slate)" stroke="var(--diag-slate-stroke)" stroke-width="1.3" />',
    '      <text x="36" y="326" fill="var(--diag-ink)" font-size="13" font-weight="700">渐进参数解冻谱：</text>',
    '      <rect x="166" y="312" width="174" height="24" rx="4" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.2" />',
    '      <text x="253" y="328" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">S1: 仅训 Projector (1e-3)</text>',
    '      <rect x="356" y="312" width="184" height="24" rx="4" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.2" />',
    '      <text x="448" y="328" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">S2: 全参退火 (ViT 0.1× LR)</text>',
    '      <rect x="556" y="312" width="170" height="24" rx="4" fill="var(--diag-coral)" stroke="var(--diag-coral-stroke)" stroke-width="1.2" />',
    '      <text x="641" y="328" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">S3/S4: SFT + 多模态 RLVR</text>',
    '      <text x="36" y="366" fill="var(--diag-ink-muted)" font-size="12">关键防坑：禁止跳步直接全参解冻；Stage 2/3 必须保留 20–40% 纯文本代码/推理回放并做多卡图文长度均衡打包。</text>',
    '    </svg>',
    '  </div>',
    '  <figcaption class="diagram-caption">图 B8-2：VLM / Native-Omni 多模态特征融合（NaViT/AnyRes + 2×2 Pixel Shuffle + 音频编码 → M-RoPE 统一骨干）与渐进解冻配方。</figcaption>',
    '</figure>',

    '<details class="optional-deep deep-spec">',
    '  <summary>协议与稳训细节：Encoder-Free 原生多模态为何极易梯度爆炸？QK-Norm 与 MoT 解耦解法</summary>',
    '  <div class="optional-deep-body">',
    '    <p>在 Chameleon 等早期统一原生多模态（Early-Fusion）训练中，研究者发现连续/离散图像 Token 与文本 Token 的特征分布、梯度范数与注意力熵截然不同（图像局部相邻 Patch 高度冗余，注意力分数极易形成尖峰），直接共享全部标准 Transformer 层会在中后期诱发严重的 <strong>Modality Competition（模态竞争）</strong> 与 Loss Spike。</p>',
    '    <ul>',
    '      <li><strong>QK-Norm + Norm 重排</strong>：对全层 <code>Q, K</code> 强制施加逐头 RMSNorm，把跨模态点积锁进有界安全区（与 <a class="cross-link" href="#b1">↗ B1</a> 一脉相承）。</li>',
    '      <li><strong>MoT（Mixture-of-Transformers，Meta 2024）</strong>：保留全局共享自注意力以实现跨模态深度交互，但把非注意力参数（FFN、RMSNorm 与 QKV/O 投影）按模态拆分为文本与图像/音频专属分支，在同等 FLOPs 下直接省去一半以上训练算力并根除模态互相踩踏。</li>',
    '    </ul>',
    '  </div>',
    '</details>',

    '<h2 id="b8-merging-upcycling">三、模型融合（Model Merging）、Checkpoint 平均与稀疏升级（Sparse Upcycling）</h2>',
    '<p>训练完多个检查点或多个垂直领域的 SFT 权重后，工程师还可以直接在参数空间做<strong>权重算术合并</strong>：不必重新跑昂贵的联合微调，就能稳定提升基座表现、把多项专精能力合进单个模型，甚至把现成的稠密基座原地升级为稀疏 MoE。</p>',

    '<h3 id="b8-ema-soups">1. 预训练末尾的免费增益：EMA / SWA / WSD Checkpoint Soups</h3>',
    '<p>在预训练或中后期退火的尾部（学习率已经降到低位），模型参数落入同一个相对平坦的局部盆地内，满足<strong>线性模式连通性（Linear Mode Connectivity, LMC）</strong>——同一盆地内不同步数或不同退火分支的权重凸组合，其验证损失往往<strong>低于任意单个检查点</strong>。</p>',
    '<ul>',
    '  <li><strong>EMA（指数滑动平均）与 SWA（随机权重平均）</strong>：在 WSD 退火末尾（<a class="cross-link" href="#b5">↗ B5</a>）每隔固定步数保存 <code>K = 4–8</code> 个快照，或维护一组滑动平均权重 <code>θ_EMA ← β θ_EMA + (1-β) θ_t</code>，最终在 <strong>FP32 精度</strong>下做等权或加权平均。</li>',
    '  <li><strong>Model Soups（多分支退火汤）</strong>：在 WSD 的 Stable 平台终点并行分叉出 3 条退火分支（例如分支 A 偏代码、分支 B 偏数学、分支 C 偏长文），分别退火后再按验证集表现做加权平均 <code>θ_soup = Σ w_i θ_i</code>。实践证明，Checkpoint Soup 能在<strong>零额外推理延迟、零额外 FLOPs</strong> 的前提下稳定提升下游基准 <code>+0.5–1.5</code> 个百分点。</li>',
    '</ul>',

    '<h3 id="b8-merging-algos">2. 多微调任务权重合并：Linear / SLERP / TIES-Merging / DARE</h3>',
    '<p>回到开篇难题三：三组团队基于同一基座 <code>θ_base</code> 分别微调出代码 <code>θ_code</code>、金融 SQL <code>θ_sql</code> 与合规对话 <code>θ_chat</code> 三个权重。为何简单取平均 <code>(θ_1 + θ_2 + θ_3)/3</code> 会让三项能力一起下滑？原因有二：<strong>① 径向范数收缩</strong>（高维空间中近正交向量的线性平均会缩短权重模长）；<strong>② 参数符号干涉</strong>（若任务 1 把某权重增量推到 <code>+0.08</code>，任务 2 把同一权重推到 <code>-0.06</code>，任务 3 推到 <code>+0.05</code>，直接三者平均只剩 <code>+0.023</code>，有效信号被反向噪声大幅稀释）。现代权重合并方法专门拆解这两类问题：</p>',

    '<div class="formula-card">',
    '  <div class="formula-header">',
    '    <span>SLERP 球面插值、TIES 符号消解与 DARE 无偏稀疏重缩放方程</span>',
    '    <span class="formula-tag">MODEL MERGING · B8</span>',
    '  </div>',
    '  <div class="formula-expr">' +
    '① SLERP（双模型球面插值）：  SLERP(θ_1, θ_2; t) = [sin((1-t)Ω) / sin Ω]·θ_1 + [sin(tΩ) / sin Ω]·θ_2\n' +
    '   其中 cos Ω = ⟨θ_1, θ_2⟩ / (‖θ_1‖·‖θ_2‖)；正交(Ω=90°, t=0.5)时线性平均范数缩至 0.7071(-29.3%)，SLERP 严格保范 1.0000\n' +
    '② 任务向量（Task Vector）：   τ_i = θ_i - θ_base    （合并全部权重必须共享同一祖先 θ_base）\n' +
    '③ TIES-Merging 三步曲：      Trim(留前 k≈20% 幅值) → Elect Sign γ_m = sgn(Σ τ_i) → Disjoint Mean(仅均值同号项)\n' +
    '④ DARE 稀疏去干涉：          m ~ Bernoulli(1 - p),  τ̃_i = (m ⊙ τ_i) / (1 - p)   （p = 0.80–0.90，E[τ̃_i] = τ_i 严格无偏）' +
    '</div>',
    '  <dl class="formula-legend">',
    '    <div><dt>TIES 数值算例</dt><dd>对同一坐标上的 3 个任务增量 <code>[+0.08, -0.06, +0.05]</code>：朴素平均得 <code>+0.023</code>；TIES 先按总幅值选举主导符号 <code>sgn(+0.08 - 0.06 + 0.05) = +</code>，再仅对同号项求平均 <code>(0.08 + 0.05)/2 = +0.065</code>，保住核心方向不被抵消</dd></div>',
    '    <div><dt>为何 DARE p=0.9 可行</dt><dd>微调后的任务向量 <code>τ_i</code> 在数十亿参数中高度冗余——随机丢弃 <strong><code>90%</code></strong> 增量并把留下的 <code>10%</code> 放大 <code>10×</code>，单任务精度几乎不受损；同时两模型存活参数在同一位置碰撞的概率降至 <code>(1-0.9)² = 1%</code>，大幅减少多任务冲突</dd></div>',
    '    <div><dt>DARE + TIES 组合</dt><dd>工程上最常用 <code>mergekit</code> 组合：先对每个 <code>τ_i</code> 做 DARE 随机稀疏重缩放，再执行 TIES 符号选举与同号均值，最后按 <code>θ_base + λ · τ_merged</code> 在验证集微调尺度 <code>λ ∈ [0.5, 1.2]</code></dd></div>',
    '    <div><dt>硬前提：同源祖先</dt><dd>所有参与合并的权重<strong>必须源自同一个预训练基座 <code>θ_base</code></strong>（同词表、同隐藏维、同初始化）；强行合并两个独立预训练模型会因隐藏神经元排列不同而退化为乱码</dd></div>',
    '  </dl>',
    '  <p class="formula-intuition"><strong>正交性直觉与 LoRA 直接合并：</strong>任务向量之间的余弦相似度越低（越接近正交），合并后的多任务保留度越高。如果两个领域微调改动了基本不重叠的参数方向，DARE + TIES 能在不重训的前提下保留各自 <code>95%–99%</code> 的单任务精度，省下 <code>2×–3×</code> 在线部署 GPU；若多个业务线基于同一基座训练了独立 LoRA 适配器，也可直接把低秩增量 <code>ΔW_i = s_i B_i A_i</code> 视作任务向量做 TIES / DARE 合并，无需提前保存多份完整大权重。</p>',
    '</div>',

    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr><th scope="col">权重合并算法</th><th scope="col">支持模型数</th><th scope="col">是否需 <code>θ_base</code></th><th scope="col">核心解决痛点</th><th scope="col">典型适用场景</th></tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>EMA / SWA / Linear Soup</strong></td><td><code>2–10+</code></td><td>否</td><td>平滑优化噪声、低成本提分</td><td>同一训练轨迹末尾 / WSD 多分支退火合并</td></tr>',
    '      <tr><td><strong>SLERP（球面线性插值）</strong></td><td>精确 <code>2</code> 个</td><td>否</td><td>防止高维权重模长收缩（<code>-29.3%</code>）</td><td>“强推理模型 + 强通用模型”双模型调和（可按层插值）</td></tr>',
    '      <tr><td><strong>Task Arithmetic</strong></td><td><code>2–N</code></td><td>是</td><td>支持技能加减（如减去不期望的风格向量）</td><td>快速验证多技能线性叠加基线</td></tr>',
    '      <tr><td><strong>TIES-Merging</strong></td><td><code>2–N</code></td><td>是</td><td>剪除冗余小扰动 + 消除异号相互抵消</td><td>3–5 个垂直领域 SFT 权重合并为单一服务模型</td></tr>',
    '      <tr><td><strong>DARE + TIES</strong></td><td><code>2–N</code></td><td>是</td><td>将参数碰撞率压至 <code>1%–4%</code>（<code>p=0.8–0.9</code>）</td><td>多领域 SFT/DPO 权重合并的<strong>生产常用默认</strong></td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',

    '<h3 id="b8-sparse-upcycling">3. Dense → MoE 稀疏升级（Sparse Upcycling）：零步跳变初始化与路由破对称</h3>',
    '<p>当团队已经拥有一个成熟的 8B/14B 稠密基座，希望扩充知识容量又不愿从 0 Token 重训时，<strong>Sparse Upcycling（Komatsuzaki et al., ICLR 2023，<code>arXiv:2212.05055</code>）</strong>提供了一条高性价比路径：把稠密模型原地升级为稀疏 MoE（如 <code>E = 8, top_k = 2</code>），再用原预训练 <code>10%–20%</code> 的继续预训练（CPT）预算让各个专家逐步分化专精，以接近稠密模型的推理激活算力换取数倍参数容量。</p>',
    '<p>工程落地时有<strong>三条关键数学细节</strong>：</p>',
    '<ol>',
    '  <li><strong>完整继承与 FFN 专家复制</strong>：直接拷贝原稠密模型的全部 Attention、RMSNorm 与 Embedding 权重；将每层的 SwiGLU FFN（<code>W_gate, W_up, W_down</code>）复制为 <code>E</code> 份专家（也可将宽 FFN 按列切块初始化为细粒度 MoE 专家）。</li>',
    '  <li><strong>第 0 步函数严格等价不变量（防 <code>4×</code> 输出衰减）</strong>：线性门控 <code>W_r ∈ ℝ^(d × E)</code> 采用小标准差正态初始化（<code>σ ≈ 0.01–0.02</code>）。选中 Top-K 专家后，<strong>必须对这 <code>k</code> 个门控概率做重归一化</strong> <code>g̃_i = g_i / Σ_(j∈TopK) g_j</code>，使 <code>Σ g̃_i = 1.0</code>。因为第 0 步所有专家完全相同 <code>F_i(x) = F_dense(x)</code>，此时 <code>Σ g̃_i F_i(x) = F_dense(x)</code> 严格零误差、<strong>第 0 步 Loss 零跳变</strong>。相反，如果直接把未重归一化的 8 选 2 Softmax 概率（初始均约 <code>1/8</code>，两项之和仅 <code>0.25</code>）乘上去，每层 FFN 输出就会缩小 <strong><code>4×</code></strong>，60 层叠乘后前向信号严重衰减，开训立刻出现巨大 Loss Spike。</li>',
    '  <li><strong>打破专家对称与负载均衡热启动</strong>：随着随机初始化的门控 <code>W_r</code> 将不同 Token 路由给不同专家，各自收到的梯度逐渐分化并打破对称（也常对复制后的专家权重加极微小 <code>1e-3</code> 高斯扰动加速专精）；同时启用 <code>Aux-Loss-Free</code> 动态偏置（<a class="cross-link" href="#b1">↗ B1</a>）或轻度辅助均衡损失，避免热启动早期所有 Token 集中涌向少数专家。</li>',
    '</ol>',
    '<p><strong>进阶实践：分层 SLERP 权重曲线与细粒度 MoE Upcycling</strong>：在 <code>mergekit</code> 的双模型调和场景中，对全部 60 层使用固定插值比 <code>t = 0.5</code> 往往不是最优——由于 Transformer 浅层（第 1–10 层）与自注意力层更偏重词法与句法结构，中深层 MLP 更集中存储领域知识与推理模式，工程师常采用<strong>分层 V 型或倒 V 型 SLERP 曲线</strong>（例如自注意力层偏向通用对话底座、中深层 MLP 偏向代码或数学模型），在验证集上几分钟就能搜出比全局常数高 <code>+1.5–3.0</code> 分的配方。同理，借鉴细粒度 MoE 缩放规律（见 <a class="cross-link" href="#b1">↗ B1</a> 与 <a class="cross-link" href="#b5">↗ B5 细粒度 MoE 缩放</a>），<strong>Fine-Grained Sparse Upcycling</strong> 不再简单整份复制大 FFN，而是把原稠密 FFN 沿中间维切成更细的子块并配 <code>1</code> 个常驻共享专家（Shared Expert），在保持激活参数量基本不变的前提下显著扩展专家组合空间。</p>',

    '<details class="optional-deep deep-runbook">',
    '  <summary>实战排障：为什么合并 3 个领域 SFT 权重后 JSON 格式和代码能力反而双双退化？</summary>',
    '  <div class="optional-deep-body">',
    '    <p>遇到合并模型性能不升反降时，按以下四步排查根因：</p>',
    '    <ol>',
    '      <li><strong>查血统与词表偏移</strong>：确认 3 个权重是否真的来自同一 <code>θ_base</code>，以及是否某分支在微调时调用了 <code>resize_token_embeddings</code> 扩展了特殊词表（导致 <code>embed_tokens</code> 与 <code>lm_head</code> 维度或行语义错位）。</li>',
    '      <li><strong>算逐层任务向量余弦相似度</strong>：若发现某分支的任务向量 <code>τ_i</code> 幅值明显偏大（例如过度全参微调了 8 Epoch，<code>‖τ_1‖</code> 是 <code>‖τ_2‖</code> 的 5 倍），TIES 符号选举会被大范数分支垄断。此时应降低该分支权重或把 <code>λ</code> 从 <code>1.0</code> 下调至 <code>0.5–0.7</code>。</li>',
    '      <li><strong>分模块差异化合并策略</strong>：Embedding 与 LM Head 对扰动很敏感，直接做高丢弃率 DARE 容易破坏特殊格式 Token（如 <code>{</code>、<code>}</code>、<code>&lt;|im_end|&gt;</code>）。通常对 <code>embed / lm_head / norm</code> 改用保守线性均值或保留主基座权重，仅对 Transformer 线性层施加 DARE + TIES。</li>',
    '      <li><strong>10 分钟 500 步轻量 Healing SFT</strong>：合并完成后，用极低学习率（<code>5e-6</code>）在混合的 <code>1K–2K</code> 条高质格式与领域样本上跑极短修复微调（Healing），通常就能抚平残余的格式毛刺。</li>',
    '    </ol>',
    '  </div>',
    '</details>',

    '<h2 id="b8-code">四、生产级评测、VLM 前向与模型融合 / Upcycling 代码三联</h2>',
    '<p>下面三份参考代码直接对应本章三项工程支柱：<strong>① 跨词表精确 <code>BPB</code> 计算、<code>lm-eval / LightEval</code> 调用与带统计显著性护栏的 CI 回归门禁脚本</strong>；<strong>② PyTorch VLM <code>2×2 Pixel Shuffle</code> 连接器 + <code>M-RoPE</code> 3D 位置编码构建与图文拼接前向骨架</strong>；<strong>③ <code>DARE + TIES</code> 多权重合并算法与带步 0 严格函数等价校验的 <code>Dense → MoE Sparse Upcycling</code> 初始化脚本</strong>。</p>',

    '<div class="code-tabs" data-code-tabs>',
    '  <div class="code-tablist" role="tablist" aria-label="B8 评测门禁、VLM M-RoPE 与 TIES/DARE Upcycling 代码切换">',
    '    <button type="button" role="tab" aria-selected="true">BPB 计算与 CI 门禁 (python)</button>',
    '    <button type="button" role="tab" aria-selected="false">VLM PixelShuffle + M-RoPE (python)</button>',
    '    <button type="button" role="tab" aria-selected="false">TIES/DARE 与 Upcycling (python)</button>',
    '  </div>',
    '  <div class="code-tab-panel" role="tabpanel">',
    '    <pre class="code-block" data-title="eval_bpb_and_ci_gate.py"><code data-lang="python">import json, math, subprocess, sys\n' +
    'import torch\n' +
    'import torch.nn.functional as F\n' +
    '\n' +
    '@torch.no_grad()\n' +
    'def compute_corpus_bpb(model, tokenizer, texts, max_len=2048, device="cuda"):\n' +
    '    """词表无关 Bits-Per-Byte (BPB) 计算：支持跨分词器公平对比。"""\n' +
    '    model.eval()\n' +
    '    total_nll_nats = 0.0\n' +
    '    total_tokens = 0\n' +
    '    total_bytes = 0\n' +
    '    for text in texts:\n' +
    '        ids = tokenizer.encode(text, add_special_tokens=False)[:max_len]\n' +
    '        if len(ids) &lt; 2:\n' +
    '            continue\n' +
    '        # 精确统计截断后实际参与评测的 UTF-8 字节数\n' +
    '        decoded_sub = tokenizer.decode(ids[1:], skip_special_tokens=False)\n' +
    '        total_bytes += len(decoded_sub.encode("utf-8"))\n' +
    '        x = torch.tensor([ids], device=device)\n' +
    '        with torch.amp.autocast("cuda", dtype=torch.bfloat16):\n' +
    '            logits = model(x).logits[:, :-1, :]\n' +
    '        targets = x[:, 1:]\n' +
    '        nll_sum = F.cross_entropy(\n' +
    '            logits.reshape(-1, logits.size(-1)), targets.reshape(-1), reduction="sum"\n' +
    '        )\n' +
    '        total_nll_nats += nll_sum.item()\n' +
    '        total_tokens += targets.numel()\n' +
    '    avg_nll = total_nll_nats / max(1, total_tokens)\n' +
    '    ppl = math.exp(avg_nll)\n' +
    '    bpb = total_nll_nats / (max(1, total_bytes) * math.log(2))\n' +
    '    return {"ppl": ppl, "bpb": bpb, "tokens": total_tokens, "bytes": total_bytes}\n' +
    '\n' +
    'def run_lm_eval_ci(model_path, output_json, tasks="ifeval,gsm8k,mmlu_pro"):\n' +
    '    """调用 lm-eval-harness (vLLM 后端) 执行后训练 Tier-1 CI 评测。"""\n' +
    '    cmd = [\n' +
    '        "lm_eval", "--model", "vllm",\n' +
    '        "--model_args", f"pretrained={model_path},dtype=bfloat16,gpu_memory_utilization=0.85",\n' +
    '        "--tasks", tasks,\n' +
    '        "--apply_chat_template",       # Instruct 模型必开官方对话模板\n' +
    '        "--batch_size", "auto",\n' +
    '        "--output_path", output_json,\n' +
    '    ]\n' +
    '    subprocess.run(cmd, check=True)\n' +
    '\n' +
    'def check_ci_regression_gate(baseline_scores, candidate_scores, sample_sizes, max_drop=0.015):\n' +
    '    """带二项标准误提示的后训练 CI 回归门禁：任何硬指标退步超阈值即拦截合并。"""\n' +
    '    failed = []\n' +
    '    for metric, base_val in baseline_scores.items():\n' +
    '        cand_val = candidate_scores.get(metric, 0.0)\n' +
    '        delta = cand_val - base_val\n' +
    '        n = sample_sizes.get(metric, 500)\n' +
    '        se = math.sqrt(max(1e-6, base_val * (1.0 - base_val)) / n)\n' +
    '        status = "PASS"\n' +
    '        if delta &lt; -max_drop:\n' +
    '            status = "FAIL"\n' +
    '            failed.append((metric, base_val, cand_val, delta))\n' +
    '        print(f"[CI Gate] {metric:14s}: base={base_val:.3f} -&gt; cand={cand_val:.3f} "\n' +
    '              f"(delta={delta:+.3f}, 1-SE={se:.3f}) [{status}]")\n' +
    '    if failed:\n' +
    '        print(f"[BLOCKED] {len(failed)} 项指标突破回归红线 -{max_drop:.1%}，禁止上线！")\n' +
    '        sys.exit(1)\n' +
    '    print("[CI Gate PASS] 全部回归红线检验通过。")\n' +
    '\n' +
    'if __name__ == "__main__":\n' +
    '    # 演示跨词表 BPB 反直觉核验：152K 模型 PPL 更高却 BPB 净胜 10.45%\n' +
    '    bpb_32k = (38000 * 1.80) / (100000 * math.log(2))\n' +
    '    bpb_152k = (25000 * 2.45) / (100000 * math.log(2))\n' +
    '    print(f"32K:  PPL={math.exp(1.80):.2f}, BPB={bpb_32k:.4f}")\n' +
    '    print(f"152K: PPL={math.exp(2.45):.2f}, BPB={bpb_152k:.4f} (better by {(1-bpb_152k/bpb_32k)*100:.2f}%)")</code></pre>',
    '  </div>',
    '  <div class="code-tab-panel" role="tabpanel" hidden>',
    '    <pre class="code-block" data-title="vlm_anyres_mrope.py"><code data-lang="python">import torch\n' +
    'import torch.nn as nn\n' +
    '\n' +
    'class PixelShuffleMLPProjector(nn.Module):\n' +
    '    """2x2 空间合并 + 两层 GELU MLP：将视觉 Token 压缩 4x 并投影至 d_llm。"""\n' +
    '\n' +
    '    def __init__(self, d_vision=1152, d_llm=4096, merge_size=2):\n' +
    '        super().__init__()\n' +
    '        self.m = merge_size\n' +
    '        self.norm = nn.RMSNorm(d_vision)\n' +
    '        self.mlp = nn.Sequential(\n' +
    '            nn.Linear(d_vision * merge_size * merge_size, d_llm, bias=True),\n' +
    '            nn.GELU(),\n' +
    '            nn.Linear(d_llm, d_llm, bias=True),\n' +
    '        )\n' +
    '\n' +
    '    def forward(self, vis_grid):\n' +
    '        # vis_grid: [H_p, W_p, d_vision]，要求 H_p, W_p 为 merge_size 整数倍\n' +
    '        H_p, W_p, D = vis_grid.shape\n' +
    '        m = self.m\n' +
    '        x = self.norm(vis_grid).view(H_p // m, m, W_p // m, m, D)\n' +
    '        x = x.permute(0, 2, 1, 3, 4).reshape((H_p // m) * (W_p // m), m * m * D)\n' +
    '        return self.mlp(x)  # [(H_p/2)*(W_p/2), d_llm]\n' +
    '\n' +
    'def build_mrope_position_ids(input_ids, image_token_id, image_grids):\n' +
    '    """构造 Qwen2-VL 风格 3D M-RoPE 坐标 [3, S] = (temporal, height, width)。\n' +
    '    纯文本位置满足 t=h=w=pos；图像区域共享 t=p_0 且展开 2D (h, w) 网格。"""\n' +
    '    S = len(input_ids)\n' +
    '    pos_t = torch.zeros(S, dtype=torch.long)\n' +
    '    pos_h = torch.zeros(S, dtype=torch.long)\n' +
    '    pos_w = torch.zeros(S, dtype=torch.long)\n' +
    '    cursor, img_idx, i = 0, 0, 0\n' +
    '    while i &lt; S:\n' +
    '        if input_ids[i] != image_token_id:\n' +
    '            pos_t[i] = pos_h[i] = pos_w[i] = cursor\n' +
    '            cursor += 1\n' +
    '            i += 1\n' +
    '        else:\n' +
    '            # 一整张图由 H_m * W_m 个连续的 image_token_id 占位符组成\n' +
    '            T_f, H_m, W_m = image_grids[img_idx]  # 静态图 T_f=1\n' +
    '            n_vis = T_f * H_m * W_m\n' +
    '            k = 0\n' +
    '            for t in range(T_f):\n' +
    '                for r in range(H_m):\n' +
    '                    for c in range(W_m):\n' +
    '                        pos_t[i + k] = cursor + t\n' +
    '                        pos_h[i + k] = cursor + r\n' +
    '                        pos_w[i + k] = cursor + c\n' +
    '                        k += 1\n' +
    '            cursor += max(T_f, H_m, W_m)\n' +
    '            img_idx += 1\n' +
    '            i += n_vis\n' +
    '    return torch.stack([pos_t, pos_h, pos_w], dim=0)  # [3, S]\n' +
    '\n' +
    'def fuse_visual_text_embeddings(input_ids, text_embed_layer, vis_embeds, image_token_id):\n' +
    '    """将投影后的视觉特征精准散射替换到文本序列的 &lt;image_pad&gt; 槽位。"""\n' +
    '    inputs_embeds = text_embed_layer(input_ids).clone()       # [1, S, d_llm]\n' +
    '    vis_mask = (input_ids == image_token_id)                  # [1, S]\n' +
    '    assert vis_mask.sum().item() == vis_embeds.size(0), "视觉占位符与特征数不匹配！"\n' +
    '    inputs_embeds[vis_mask] = vis_embeds.to(inputs_embeds.dtype)\n' +
    '    return inputs_embeds\n' +
    '\n' +
    'if __name__ == "__main__":\n' +
    '    # 演示 1120x1120 (p=14 -&gt; 80x80) 经 2x2 PixelShuffle 压缩为 40x40 = 1,600 Token\n' +
    '    proj = PixelShuffleMLPProjector(d_vision=1152, d_llm=4096, merge_size=2)\n' +
    '    vis_out = proj(torch.randn(80, 80, 1152))\n' +
    '    assert vis_out.shape == (1600, 4096)\n' +
    '    # 构造 [2 text, 4 img (2x2), 2 text] 演示 M-RoPE 3D 坐标与退化恒等性\n' +
    '    IMG_ID = 151655\n' +
    '    ids = [10, 11, IMG_ID, IMG_ID, IMG_ID, IMG_ID, 20, 21]\n' +
    '    mrope = build_mrope_position_ids(ids, IMG_ID, image_grids=[(1, 2, 2)])\n' +
    '    print("M-RoPE [t, h, w]:\\n", mrope)</code></pre>',
    '  </div>',
    '  <div class="code-tab-panel" role="tabpanel" hidden>',
    '    <pre class="code-block" data-title="ties_dare_and_upcycle.py"><code data-lang="python">import copy\n' +
    'import torch\n' +
    'import torch.nn as nn\n' +
    'import torch.nn.functional as F\n' +
    '\n' +
    '@torch.no_grad()\n' +
    'def ties_dare_merge_tensor(w_base, w_tasks, weights=None, drop_p=0.85, top_k_frac=0.20, lam=0.8):\n' +
    '    """DARE (随机丢弃重缩放) + TIES (幅值裁剪 -&gt; 符号选举 -&gt; 同号均值) 单张量合并。"""\n' +
    '    n = len(w_tasks)\n' +
    '    weights = weights or [1.0] * n\n' +
    '    base = w_base.float()\n' +
    '    deltas = []\n' +
    '    for w, alpha in zip(w_tasks, weights):\n' +
    '        tau = (w.float() - base) * alpha\n' +
    '        # 1. DARE: 以概率 drop_p 置零，存活项除以 (1 - drop_p) 保持数学期望无偏\n' +
    '        if drop_p &gt; 0.0:\n' +
    '            keep = (torch.rand_like(tau) &gt;= drop_p).float()\n' +
    '            tau = tau * keep / (1.0 - drop_p)\n' +
    '        # 2. TIES-Trim: 仅保留绝对值最大的前 top_k_frac 分量，剪除微小噪声\n' +
    '        if top_k_frac &lt; 1.0:\n' +
    '            flat_abs = tau.abs().reshape(-1)\n' +
    '            k = max(1, int(flat_abs.numel() * top_k_frac))\n' +
    '            thresh = torch.topk(flat_abs, k, sorted=False).values.min()\n' +
    '            tau = torch.where(tau.abs() &gt;= thresh, tau, torch.zeros_like(tau))\n' +
    '        deltas.append(tau)\n' +
    '    stacked = torch.stack(deltas, dim=0)                 # [N, ...]\n' +
    '    # 3. TIES-Elect Sign: 按各模型带符号幅值和决定每个位置的主导方向\n' +
    '    elected_sign = torch.sign(stacked.sum(dim=0))\n' +
    '    # 4. TIES-Disjoint Mean: 仅对与主导方向一致的非零任务向量求均值\n' +
    '    agree_mask = ((stacked * elected_sign) &gt; 0).float()\n' +
    '    denom = agree_mask.sum(dim=0).clamp(min=1.0)\n' +
    '    merged_delta = (stacked * agree_mask).sum(dim=0) / denom\n' +
    '    return (base + lam * merged_delta).to(w_base.dtype)\n' +
    '\n' +
    'class DenseSwiGLU(nn.Module):\n' +
    '    def __init__(self, d_model, d_ff):\n' +
    '        super().__init__()\n' +
    '        self.w_gate = nn.Linear(d_model, d_ff, bias=False)\n' +
    '        self.w_up = nn.Linear(d_model, d_ff, bias=False)\n' +
    '        self.w_down = nn.Linear(d_ff, d_model, bias=False)\n' +
    '\n' +
    '    def forward(self, x):\n' +
    '        return self.w_down(F.silu(self.w_gate(x)) * self.w_up(x))\n' +
    '\n' +
    'class UpcycledSparseMoE(nn.Module):\n' +
    '    """Dense -&gt; MoE 稀疏升级：复制专家 + Top-K 重归一化保证步 0 函数严格等价！"""\n' +
    '\n' +
    '    def __init__(self, dense_ffn, d_model, num_experts=8, top_k=2, jitter_std=0.0):\n' +
    '        super().__init__()\n' +
    '        self.top_k = top_k\n' +
    '        self.router = nn.Linear(d_model, num_experts, bias=False)\n' +
    '        nn.init.normal_(self.router.weight, mean=0.0, std=0.01)\n' +
    '        self.experts = nn.ModuleList([copy.deepcopy(dense_ffn) for _ in range(num_experts)])\n' +
    '        if jitter_std &gt; 0.0:\n' +
    '            with torch.no_grad():\n' +
    '                for e in self.experts:\n' +
    '                    for p in e.parameters():\n' +
    '                        p.add_(torch.randn_like(p) * jitter_std)\n' +
    '\n' +
    '    def forward(self, x):\n' +
    '        probs = F.softmax(self.router(x), dim=-1)        # [B, S, E]\n' +
    '        top_w, top_idx = torch.topk(probs, self.top_k, dim=-1)\n' +
    '        # 关键防坑：Top-K 概率必须重归一化使和为 1.0，避免步 0 输出塌缩 E/k 倍！\n' +
    '        top_w = top_w / top_w.sum(dim=-1, keepdim=True)\n' +
    '        out = torch.zeros_like(x)\n' +
    '        for k in range(self.top_k):\n' +
    '            idx_k = top_idx[..., k]\n' +
    '            w_k = top_w[..., k:k+1]\n' +
    '            for e_id, expert in enumerate(self.experts):\n' +
    '                mask = (idx_k == e_id)\n' +
    '                if mask.any():\n' +
    '                    out[mask] += w_k[mask] * expert(x[mask])\n' +
    '        return out\n' +
    '\n' +
    'if __name__ == "__main__":\n' +
    '    torch.manual_seed(42)\n' +
    '    dense = DenseSwiGLU(d_model=64, d_ff=128)\n' +
    '    moe = UpcycledSparseMoE(dense, d_model=64, num_experts=8, top_k=2, jitter_std=0.0)\n' +
    '    x = torch.randn(2, 16, 64)\n' +
    '    # 验证步 0 严格函数等价：零 Loss 跳变！\n' +
    '    assert torch.allclose(dense(x), moe(x), atol=1e-5)\n' +
    '    print("[Upcycling Sanity PASS] max_abs_diff =", (dense(x) - moe(x)).abs().max().item())</code></pre>',
    '  </div>',
    '</div>',

    '<h2 id="b8-ops">五、评测、多模态训练与模型融合排障 Runbook 与谬误陷阱</h2>',

    '<h3 id="b8-runbook">1. 生产故障排障 Runbook</h3>',
    '<div class="runbook-box">',
    '  <p class="runbook-title">ON-CALL RUNBOOK · 评测失真、VLM 退化与模型融合/升级排障矩阵</p>',
    '  <div class="data-table-wrap">',
    '    <table class="data-table runbook-table">',
    '      <thead>',
    '        <tr><th scope="col">线上 / 实验异常指纹</th><th scope="col">首步诊断指标与核查项</th><th scope="col">根因定位与精确止血方案</th></tr>',
    '      </thead>',
    '      <tbody>',
    '        <tr><td><strong>验证 Loss 降了 <code>0.08</code>，但上线 JSON 格式与数学表现下滑</strong></td><td>拆查 <code>IFEval / MATH-500</code> 回归曲线与验证集领域分布；检查训练数据去污染率</td><td>验证集被通用网页稀释或发生题库污染，掩盖了格式与推理退化；补建 Tier-1 CI 回归门禁（<code>IFEval + 私有黄金集</code>），并按 <a class="cross-link" href="#b7">↗ B7</a> 混入通用 Replay Mix</td></tr>',
    '        <tr><td><strong>换用大词表后 PPL 升至 <code>1.9×</code>，团队误判新分词器退步</strong></td><td>检查两版分词器的 <code>bytes/token</code> 压缩比并换算 <strong>BPB</strong></td><td>大词表拉高单 Token 候选空间导致 Token PPL 天然抬升；改用词表无关 <code>BPB = NLL_nats / (N_bytes · ln 2)</code> 公平重评</td></tr>',
    '        <tr><td><strong>VLM 全参微调后，纯文本编程与数学能力下滑 20+ 分</strong></td><td>核查 Stage 1 是否跳过连接器预热、ViT/LLM 学习率比例以及纯文本回放占比</td><td>随机 Projector 梯度破坏 LLM 表征或纯图文语料覆盖语言子空间；严格执行 <strong>Stage 1 仅训 Projector → Stage 2/3 保留 20%–40% 纯文本回放 + ViT <code>0.1×</code> LR</strong></td></tr>',
    '        <tr><td><strong>VLM 读清晰 PDF 财报表格总是看错小字与数字</strong></td><td>打印送入 ViT 前的实际输入图像尺寸与总视觉 Token 数</td><td>数据管道把高清长图硬压成了 <code>336×336</code> 正方形；切换 <code>AnyRes</code> 动态切块或 <code>NaViT + 2×2 Pixel Shuffle + M-RoPE</code> 保留原生高分辨率</td></tr>',
    '        <tr><td><strong>Dense → MoE Sparse Upcycling 刚开训就出现剧烈 Loss Spike</strong></td><td>在第 0 步对比原 Dense FFN 与新 MoE 层的逐层输出差值 <code>max |y_moe - y_dense|</code></td><td>Top-K 路由概率未做重归一化（<code>8 选 2</code> 和仅 <code>0.25</code> 导致每层 FFN 信号缩 <code>4×</code>）；补齐 <code>top_w /= top_w.sum(-1, keepdim=True)</code> 并确认第 0 步 <code>allclose</code> 通过</td></tr>',
    '      </tbody>',
    '    </table>',
    '  </div>',
    '</div>',

    '<h3 id="b8-pitfalls">2. 谬误与陷阱（Fallacies &amp; Pitfalls）</h3>',
    '<div class="pitfall-box">',
    '  <p class="callout-title">LLM 评测、多模态训练与权重融合中最易踩中的 5 个认知陷阱</p>',
    '  <ul>',
    '    <li><strong>谬误 1：“验证集 PPL 越低的模型语言建模能力一定越强，可以直接跨不同分词器对比。”</strong><br>精确反驳：PPL 是按 Token 归一的，词表越大、单 Token 包含字节越多，PPL 往往反而更高（如前文手算：152K 模型 PPL <code>11.59</code> 看似比 32K 的 <code>6.05</code> 差近一倍，但真实 <strong>BPB <code>0.8837</code> 比 <code>0.9868</code> 领先 <code>10.45%</code></strong>）。跨词表评测唯一公平的语言建模指标是 <strong>BPB</strong>。</li>',
    '    <li><strong>谬误 2：“AIME 2025 跑一次提升了 +6.7%（多对 2 题），说明新 RL 配方显著有效。”</strong><br>精确反驳：AIME 只有 <code>30</code> 道题，<code>p = 0.50</code> 时单次采样标准误高达 <strong><code>SE = 9.13%</code></strong>（95% 置信区间宽达 <code>±17.9%</code>），多对 2 题完全落在随机采样噪声带内。小样本推理基准必须跑 <code>avg@32–64</code> 并做配对显著性检验才能下结论。</li>',
    '    <li><strong>谬误 3：“测 Instruct 模型和测 Base 模型一样，用 <code>lm-eval</code> 默认 log-likelihood 跑完就行，省事省卡。”</strong><br>精确反驳：log-likelihood 只测单个选项字符的概率，绕开了 Instruct / Reasoning 模型的核心能力——Chat Template 对话遵循、长思维链推理、工具格式输出与终止符控制；Instruct 模型必须走 <code>--apply_chat_template</code> + 真实生成式 <code>pass@1 / exact match / judge</code>。</li>',
    '    <li><strong>谬误 4：“任意两个开源同架构 8B 模型（例如独立预训练的 A 模型和 B 模型）都可以用 SLERP / TIES 融合取长补短。”</strong><br>精确反驳：线性模式连通性（LMC）要求所有合并权重<strong>共享同一预训练祖先 <code>θ_base</code></strong>。两个独立随机初始化预训练的神经网络隐藏神经元排列完全不同，强行逐元素平均会把有效特征方向搅成噪声，合并结果只会输出乱码。</li>',
    '    <li><strong>谬误 5：“Perceiver Resampler 把每张高清图压成固定 64 个 Token 既省显存又无损，全面优于 <code>2×2</code> Pixel Shuffle。”</strong><br>精确反驳：64 个固定查询 Token 存在严格的信息带宽上限，面对自然风景分类游刃有余，但在密密麻麻包含 500 个财务数字的扫描 PDF 表格或 IDE 代码截图上会造成不可逆的细节丢失；面向 OCR、图表与 GUI Agent 的生产 VLM 普遍首选动态分辨率 <code>NaViT/AnyRes + 2×2 Pixel Shuffle</code>。</li>',
    '  </ul>',
    '</div>',

    '<h2 id="b8-wrapup">六、本章速查、小结、思考题与参考文献</h2>',
    '<div class="cheatsheet-box">',
    '  <h3 id="b8-cheatsheet">1. 通用评测、VLM 训练与模型融合速查表</h3>',
    '  <div class="data-table-wrap">',
    '    <table class="cheatsheet-table">',
    '      <thead>',
    '        <tr><th scope="col">核心模块</th><th scope="col">关键方程 / 协议</th><th scope="col">工程数值锚点与落地要点</th></tr>',
    '      </thead>',
    '      <tbody>',
    '        <tr><td><strong>跨词表压缩指标</strong></td><td><code>BPB = NLL_nats / (N_bytes · ln 2)</code></td><td>跨词表统一用 BPB；多选题 Base 评测须用字节归一 <code>acc_norm</code></td></tr>',
    '        <tr><td><strong>六维评测与工具栈</strong></td><td><code>MMLU-Pro / GPQA / HLE / AIME / SWE-bench Pro / IFEval / RewardBench 2 / LongBench v2</code></td><td><code>lm-evaluation-harness</code> + <code>Inspect AI</code> + <code>LightEval</code> + <code>Every Eval Ever</code> 统一归档；dLLM 须调解码超参</td></tr>',
    '        <tr><td><strong>VLM 视觉与 M-RoPE</strong></td><td><code>SigLIP-2 + NaViT/AnyRes + 2×2 Pixel Shuffle + M-RoPE</code></td><td><code>Qwen3-VL / InternVL3.5 / Hy4.1-flash</code>；<code>1120²</code> 经 <code>2×2</code> 合并 <code>6,400 → 1,600</code> Token</td></tr>',
    '        <tr><td><strong>VLM 渐进解冻</strong></td><td><code>S1 仅训 Projector → S2 全参退火 → S3 SFT → S4 RLVR</code></td><td>ViT 用 <code>0.1–0.2×</code> LLM LR；强制保留 <strong><code>20%–40%</code> 纯文本回放</strong> + 模态均衡打包</td></tr>',
    '        <tr><td><strong>Native-Omni 与全双工语音</strong></td><td><code>Qwen3.5/3.8-Omni (1M)</code> · <strong><code>LLaDA3.0-Live</code></strong> (Thinker-Talker)</td><td><code>LLaDA3.0-Live</code> AR+块扩散自投机 <code>2.63</code> tok/pass、Talker <code>~10 ms</code> 首帧、600 ms 打断停口</td></tr>',
    '        <tr><td><strong>模型融合 &amp; Upcycling</strong></td><td><code>EMA/SWA</code> · <code>SLERP</code> · <code>DARE (p=0.8–0.9) + TIES</code> · <code>Dense→MoE</code></td><td>必须同源 <code>θ_base</code>；SLERP 防正交 <code>-29.3%</code> 缩范；Upcycling Top-K 必重归一防 <code>4×</code> 衰减</td></tr>',
    '      </tbody>',
    '    </table>',
    '  </div>',
    '</div>',

    '<div class="chapter-summary">',
    '  <h3 id="b8-summary">2. 本章小结</h3>',
    '  <ul>',
    '    <li><strong>科学评测是训练迭代的校准尺</strong>：用词表无关的 <strong>BPB</strong> 取代跨词表 PPL，严格区分 Base（log-likelihood 与字节归一 <code>acc_norm</code>）与 Instruct/Reasoning（Chat Template 生成式与小样本 <code>avg@K</code>）协议；结合 <code>MMLU-Pro / GPQA / HLE / AIME / LiveCodeBench / SWE-bench Pro / IFEval / RewardBench 2 / RULER / LongBench v2</code> 与 <code>lm-evaluation-harness</code>、<code>Inspect AI</code>、<code>LightEval</code>、<code>Every Eval Ever</code> 构建三层渐进评测漏斗。</li>',
    '    <li><strong>现代 VLM 与 Native-Omni 走向动态分辨率与全双工解耦</strong>：视觉侧通过 <code>SigLIP-2</code>、<code>AnyRes</code> 网格切片、<code>NaViT</code> 可变分辨率与 <code>M-RoPE</code> 保留高清细节（<code>2×2</code> 合并将视觉注意算力降 <code>16×</code>）；全模态语音侧以 Thinker-Talker 解耦实现 <code>1M</code> 窗口（<code>Qwen3.8-Omni</code>）与约 <code>10 ms</code> 首帧全双工响应（<code>LLaDA3.0-Live</code>）。训练期须严守 <code>S1→S4</code> 渐进解冻、分层学习率与 <code>20–40%</code> 纯文本回放，避免纯文本编程和推理遗忘。</li>',
    '    <li><strong>权重空间算术提供零推理代价的能力组合</strong>：预训练末尾用 <code>EMA / SWA / Model Soups</code> 免费提分；同源多 SFT 权重用 <code>SLERP / TIES / DARE</code> 化解范数收缩与符号干涉；成熟稠密基座可用 <strong>Dense → MoE Sparse Upcycling（带 Top-K 概率重归一的步 0 等价不变量）</strong>以 <code>10–20%</code> 续训预算升级稀疏 MoE。</li>',
    '    <li>至此，Track B 全部 8 章（从 <a class="cross-link" href="#b7">↗ B7</a> 最小循环/PEFT/对齐入门 → 本章 <strong>B8</strong> 评测/多模态/融合 → <a class="cross-link" href="#b1">↗ B1–B6</a> 架构、5D 并行、低精度数值、RLVR、缩放定律与异步 RL 集群）形成完整的训练工程知识闭环。下一步可前往 <a class="cross-link" href="#c7">↗ C7 50 行 Agent 与生产级 RAG</a> 或 <a class="cross-link" href="#a7">↗ A7 生产推理平台工程</a> 将模型接入线上服务。</li>',
    '  </ul>',
    '</div>',

    '<h3 id="b8-questions">3. 思考题</h3>',
    '<div class="thought-questions">',
    '  <ol>',
    '    <li><span class="badge-diff">★☆☆</span> 一张 <code>896 × 896</code> 像素的财报截图送入 Patch 尺寸 <code>p = 14</code> 的视觉编码器。请计算：（1）原始视觉 Patch 数量是多少？（2）经过 <code>2×2</code> Pixel Shuffle / Patch Merger 后，输入给 LLM 的最终视觉 Token 数缩减为多少？这对自注意力 <code>O(N²)</code> 视觉内部计算量带来了多少倍的节省？',
    '      <details><summary>展开参考解答</summary><p>(1) 高宽网格均为 <code>896 / 14 = 64</code>，因此原始视觉 Patch 总数为 <code>64 × 64 = 4,096</code> 个。<br>(2) 经过 <code>2×2</code> 空间合并后，网格变为 <code>32 × 32</code>，输入 LLM 的视觉 Token 数精确缩小 <code>4×</code> 至 <strong><code>1,024</code> 个</strong>（每个 Token 通道维先拼为 <code>4·d_v</code> 再经 MLP 映回 <code>d_llm</code>）。由于注意力矩阵尺寸正比于 <code>N²</code>，Token 数降为 <code>1/4</code> 使纯视觉块内部二次注意力计算量降低 <strong><code>4² = 16×</code></strong>，同时 KV Cache 也压缩 <code>4×</code>。</p></details>',
    '    </li>',
    '    <li><span class="badge-diff">★★☆</span> 在同一份 <code>200,000</code> UTF-8 字节的中文技术文档测试集上：旧模型（32K 词表）切出 <code>90,000</code> Token、平均交叉熵 <code>L_tok = 1.60 nats</code>；新模型（152K 词表）切出 <code>55,000</code> Token、平均交叉熵 <code>L_tok = 2.40 nats</code>。请分别计算两个模型的 <code>PPL</code> 与 <code>BPB</code>，判断哪一个模型的真实压缩能力更强，领先百分比是多少？',
    '      <details><summary>展开参考解答</summary><p>· <strong>旧模型（32K）</strong>：<code>PPL = exp(1.60) = 4.95</code>；总 NLL = <code>90,000 × 1.60 = 144,000 nats</code> → <strong><code>BPB_old = 144,000 / (200,000 × 0.693147) = 1.0387 bits/byte</code></strong>。<br>· <strong>新模型（152K）</strong>：<code>PPL = exp(2.40) = 11.02</code>（表面 PPL 升至 <code>2.23×</code>）；总 NLL = <code>55,000 × 2.40 = 132,000 nats</code> → <strong><code>BPB_new = 132,000 / (200,000 × 0.693147) = 0.9522 bits/byte</code></strong>。<br>结论：尽管新模型 Token PPL 超过旧模型两倍，但其真实字节压缩效率（BPB）反而<strong>领先 <code>(1.0387 - 0.9522) / 1.0387 = 8.33%</code></strong>，新模型显著更强。</p></details>',
    '    </li>',
    '    <li><span class="badge-diff">★★☆</span> 假设你将两个完全正交（夹角 <code>Ω = 90°</code>）、模长同为 <code>1.0</code> 的权重张量 <code>θ_1, θ_2</code> 以权重 <code>t = 0.5</code> 合并；另外对 3 个同源任务向量施加 <strong>DARE（丢弃率 <code>p = 0.90</code>）</strong>。请分别回答：（1）普通线性平均 vs SLERP 合并后的权重模长分别是多少？（2）DARE 随机丢弃 90% 后，为什么必须把存活参数乘以 <code>10.0</code>？任意两个独立 DARE 向量在同一参数位同时非零的概率是多少？',
    '      <details><summary>展开参考解答</summary><p>(1) 线性平均 <code>0.5 θ_1 + 0.5 θ_2</code> 在正交下的模长为 <code>√(0.5² + 0.5²) = √0.5 = 0.7071</code>（模长收缩 <strong><code>-29.3%</code></strong>）；SLERP 系数为 <code>sin(45°)/sin(90°) = 0.7071</code>，模长为 <code>√(0.7071² + 0.7071²) = 1.0000</code>（严格保范）。<br>(2) 若丢弃概率 <code>p = 0.90</code>，每个元素存活概率为 <code>1 - p = 0.10</code>；只有把存活项除以 <code>1 - p = 0.10</code>（即乘 <code>10.0</code>），才能保证数学期望 <code>E[τ̃] = 0.10 × (10 τ) + 0.90 × 0 = τ</code> 严格无偏，不破坏单任务特征幅值。两个独立 DARE 向量在同坐标同时存活碰撞的概率仅为 <code>0.10 × 0.10 = 1.0%</code>，大幅减少多任务参数干涉。</p></details>',
    '    </li>',
    '    <li><span class="badge-diff">★★★</span> 某团队将 <code>L = 32</code> 层的 8B 稠密模型通过 Sparse Upcycling 升级为 <code>E = 16, top_k = 2</code> 的稀疏 MoE，但在路由器代码中忘记了 Top-K 概率重归一化，直接用 16 路 Softmax 原始输出加权求和。请估算第 0 步单层 MoE FFN 输出幅值会缩小几倍，并说明若改用 Fine-Grained Upcycling（把原 <code>d_ff = 14,336</code> 切分成 <code>E = 16</code> 个更窄的专家、每次激活 <code>k = 4</code>）时应如何设置缩放系数以同样实现步 0 精确等价？',
    '      <details><summary>展开参考解答</summary><p>· <strong>复制型 Upcycling 忘重归一</strong>：路由权重 <code>W_r ≈ 0</code> 时，16 路 Softmax 近似均匀，每路权重约 <code>1/16 = 0.0625</code>；选出 <code>top_k = 2</code> 后直接求和，权重总和仅为 <code>2 / 16 = 0.125</code>，因此单层 FFN 输出缩小 <strong><code>8×</code></strong>（仅为正确值的 <code>1/8</code>），必须重归一 <code>top_w /= top_w.sum(-1, keepdim=True)</code> 才能使第 0 步精确等于 <code>1.0 × F_dense(x)</code>。<br>· <strong>切块型 Fine-Grained Upcycling</strong>：当原 SwiGLU 被沿隐藏维切成 <code>E = 16</code> 份互不重叠的子块（每块宽度 <code>d_ff / 16</code>，总和等于原 FFN）且每步仅激活 <code>k = 4</code> 份时，第 0 步期望输出仅为原 FFN 的 <code>k / E = 4 / 16 = 1/4</code>；此时应令激活专家门控权重归一化后之和为 <code>E / k = 4.0</code>（或将各子块 <code>W_down</code> 初始化放大 <code>√(E/k)</code> / 结合共享专家保留主干能量），从而在第 0 步保持残差方差守恒、避免初期剧烈 Loss Spike。</p></details>',
    '    </li>',
    '  </ol>',
    '</div>',

    '<h3 id="b8-refs">4. 参考文献</h3>',
    '<ol class="ref-list">',
    '  <li><span class="ref-venue">Eval Harnesses</span> <strong>lm-evaluation-harness, Inspect AI, LightEval &amp; Every Eval Ever</strong>: EleutherAI <em>lm-evaluation-harness</em> (<a href="https://github.com/EleutherAI/lm-evaluation-harness/releases" target="_blank" rel="noopener noreferrer">Releases</a>); UK AISI <em>Inspect AI</em> (<a href="https://inspect.aisi.org.uk/" target="_blank" rel="noopener noreferrer">inspect.aisi.org.uk</a>); HuggingFace <em>LightEval</em> (<a href="https://github.com/huggingface/lighteval/releases" target="_blank" rel="noopener noreferrer">Releases</a>); <em>Every Eval Ever</em> (<a href="https://arxiv.org/abs/2606.14516" target="_blank" rel="noopener noreferrer">arXiv:2606.14516</a>).</li>',
    '  <li><span class="ref-venue">2025–2026 Benchmarks</span> <strong>HLE, LongBench v2, RewardBench 2 &amp; dLLM Code Study</strong>: Center for AI Safety &amp; Scale <em>Humanity\'s Last Exam (HLE)</em> (<a href="https://arxiv.org/abs/2501.14249" target="_blank" rel="noopener noreferrer">arXiv:2501.14249</a>); Yushi Bai et al. <em>LongBench v2</em> (<a href="https://arxiv.org/abs/2412.15204" target="_blank" rel="noopener noreferrer">arXiv:2412.15204</a>); Saumya Malik, Nathan Lambert et al. <em>RewardBench 2</em> (ICLR 2026, <a href="https://arxiv.org/abs/2506.01937" target="_blank" rel="noopener noreferrer">arXiv:2506.01937</a>); Dong et al. <em>Beyond Left-to-Right: Diffusion LLMs for Code Comprehension</em> (<a href="https://arxiv.org/abs/2612.42245" target="_blank" rel="noopener noreferrer">arXiv:2612.42245</a>).</li>',
    '  <li><span class="ref-venue">NeurIPS 2023 / ICLR 2025</span> <strong>EvalPlus &amp; LiveCodeBench</strong>: Jiawei Liu et al. <em>EvalPlus</em> (<a href="https://arxiv.org/abs/2305.01210" target="_blank" rel="noopener noreferrer">arXiv:2305.01210</a>); Naman Jain et al. <em>LiveCodeBench</em> (<a href="https://arxiv.org/abs/2403.07974" target="_blank" rel="noopener noreferrer">arXiv:2403.07974</a>).</li>',
    '  <li><span class="ref-venue">2023–2024</span> <strong>IFEval, MMLU-Pro, GPQA, RULER, Arena-Hard &amp; OpenCompass</strong>: <em>IFEval</em> (<a href="https://arxiv.org/abs/2311.07911" target="_blank" rel="noopener noreferrer">arXiv:2311.07911</a>); <em>MMLU-Pro</em> (<a href="https://arxiv.org/abs/2406.01574" target="_blank" rel="noopener noreferrer">arXiv:2406.01574</a>); <em>GPQA</em> (<a href="https://arxiv.org/abs/2311.12022" target="_blank" rel="noopener noreferrer">arXiv:2311.12022</a>); <em>RULER</em> (<a href="https://arxiv.org/abs/2404.06654" target="_blank" rel="noopener noreferrer">arXiv:2404.06654</a>); <em>Arena-Hard</em> (<a href="https://arxiv.org/abs/2406.11939" target="_blank" rel="noopener noreferrer">arXiv:2406.11939</a>); <em>AlpacaEval LC</em> (<a href="https://arxiv.org/abs/2404.04475" target="_blank" rel="noopener noreferrer">arXiv:2404.04475</a>); OpenCompass (<a href="https://github.com/open-compass/opencompass" target="_blank" rel="noopener noreferrer">GitHub</a>).</li>',
    '  <li><span class="ref-venue">ICCV 2023 / 2025</span> <strong>SigLIP &amp; SigLIP-2</strong>: Xiaohua Zhai et al. <em>SigLIP</em> (<a href="https://arxiv.org/abs/2303.15343" target="_blank" rel="noopener noreferrer">arXiv:2303.15343</a>); Michael Tschannen et al. <em>SigLIP 2</em> (<a href="https://arxiv.org/abs/2502.14786" target="_blank" rel="noopener noreferrer">arXiv:2502.14786</a>).</li>',
    '  <li><span class="ref-venue">NeurIPS 2023 / 2024</span> <strong>LLaVA / AnyRes &amp; NaViT</strong>: Haotian Liu et al. <em>Visual Instruction Tuning</em> (<a href="https://arxiv.org/abs/2304.08485" target="_blank" rel="noopener noreferrer">arXiv:2304.08485</a>) &amp; <em>LLaVA-NeXT AnyRes</em> (<a href="https://llava-vl.github.io/blog/2024-01-30-llava-next/" target="_blank" rel="noopener noreferrer">Blog</a>); Mostafa Dehghani et al. <em>Patch n\' Pack: NaViT</em> (<a href="https://arxiv.org/abs/2307.06304" target="_blank" rel="noopener noreferrer">arXiv:2307.06304</a>).</li>',
    '  <li><span class="ref-venue">2025–2026 VLM</span> <strong>Qwen3-VL &amp; InternVL3 / InternVL3.5</strong>: Qwen Team <em>Qwen2.5-VL</em> (<a href="https://arxiv.org/abs/2502.13923" target="_blank" rel="noopener noreferrer">arXiv:2502.13923</a>) &amp; <em>Qwen3-VL</em> (<a href="https://arxiv.org/abs/2511.21631" target="_blank" rel="noopener noreferrer">arXiv:2511.21631</a>); OpenGVLab <em>InternVL3</em> (<a href="https://arxiv.org/abs/2504.10479" target="_blank" rel="noopener noreferrer">arXiv:2504.10479</a>) &amp; <em>InternVL3.5</em> (<a href="https://arxiv.org/abs/2508.18265" target="_blank" rel="noopener noreferrer">arXiv:2508.18265</a>).</li>',
    '  <li><span class="ref-venue">2026 Native-Omni</span> <strong>Qwen3.5-Omni, Qwen3.8-Omni &amp; LLaDA3.0-Live</strong>: Qwen Team <em>Qwen3.5-Omni</em> (<a href="https://arxiv.org/abs/2604.15804" target="_blank" rel="noopener noreferrer">arXiv:2604.15804</a>) &amp; <em>Qwen3.8-Omni</em> (<a href="https://arxiv.org/abs/2609.25611" target="_blank" rel="noopener noreferrer">arXiv:2609.25611</a>); Ant inclusionAI <em>LLaDA3.0-Live</em> (<a href="https://arxiv.org/abs/2612.44721" target="_blank" rel="noopener noreferrer">arXiv:2612.44721</a> · <a href="https://huggingface.co/inclusionAI/LLaDA3.0-Live" target="_blank" rel="noopener noreferrer">HF</a>); <em>Ling-3.3-flash</em> (<a href="https://huggingface.co/inclusionAI/Ling-3.3-flash" target="_blank" rel="noopener noreferrer">HF</a>) · <em>Hy4.1-flash</em> (<a href="https://huggingface.co/tencent/Hy4.1-flash" target="_blank" rel="noopener noreferrer">HF</a>).</li>',
    '  <li><span class="ref-venue">Meta 2024 / Kyutai 2024</span> <strong>Encoder-Free (Chameleon / MoT) &amp; Speech Codecs (Whisper / Mimi)</strong>: Chameleon (<a href="https://arxiv.org/abs/2405.09818" target="_blank" rel="noopener noreferrer">arXiv:2405.09818</a>); <em>Mixture-of-Transformers (MoT)</em> (<a href="https://arxiv.org/abs/2411.04996" target="_blank" rel="noopener noreferrer">arXiv:2411.04996</a>); <em>Whisper</em> (<a href="https://arxiv.org/abs/2212.04356" target="_blank" rel="noopener noreferrer">arXiv:2212.04356</a>); Kyutai <em>Moshi &amp; Mimi</em> (<a href="https://arxiv.org/abs/2410.00037" target="_blank" rel="noopener noreferrer">arXiv:2410.00037</a>).</li>',
    '  <li><span class="ref-venue">ICML 2022–2024 / NeurIPS 2023</span> <strong>Model Soups, Task Arithmetic, TIES, DARE &amp; mergekit</strong>: <em>Model Soups</em> (<a href="https://arxiv.org/abs/2203.05482" target="_blank" rel="noopener noreferrer">arXiv:2203.05482</a>); <em>Task Arithmetic</em> (<a href="https://arxiv.org/abs/2212.04089" target="_blank" rel="noopener noreferrer">arXiv:2212.04089</a>); <em>TIES-Merging</em> (<a href="https://arxiv.org/abs/2306.01708" target="_blank" rel="noopener noreferrer">arXiv:2306.01708</a>); <em>DARE</em> (<a href="https://arxiv.org/abs/2311.03099" target="_blank" rel="noopener noreferrer">arXiv:2311.03099</a>); <em>MergeKit</em> (<a href="https://arxiv.org/abs/2403.13257" target="_blank" rel="noopener noreferrer">arXiv:2403.13257</a> · <a href="https://github.com/arcee-ai/mergekit" target="_blank" rel="noopener noreferrer">GitHub</a>).</li>',
    '  <li><span class="ref-venue">ICLR 2023 / 2024</span> <strong>Sparse Upcycling (Dense → MoE)</strong>: Aran Komatsuzaki et al. <em>Sparse Upcycling</em> (<a href="https://arxiv.org/abs/2212.05055" target="_blank" rel="noopener noreferrer">arXiv:2212.05055</a>); Ethan He et al. <em>Upcycling Large Language Models into Mixture of Experts</em> (<a href="https://arxiv.org/abs/2410.07524" target="_blank" rel="noopener noreferrer">arXiv:2410.07524</a>).</li>',
    '</ol>'
  ].join('\n');

  guide.registerChapters([
    {
      id: 'b7',
      track: 'training',
      code: 'B7',
      title: '中小团队微调实战：最小训练循环、PEFT（LoRA/QLoRA）与对齐入门',
      subtitle: 'Practical Fine-Tuning: Minimal DDP Loop, PEFT (LoRA/QLoRA/DoRA) & Alignment 101',
      difficulty: 1,
      readMinutes: 24,
      roles: ['后端 / 全栈转大模型', '架构 / 预训练工程师', '后训练 / RL 工程师'],
      prerequisites: [
        { label: 'F1 · 分词与 Chat Template', href: '#f1' },
        { label: 'F2 · Transformer 前向与 CE 损失', href: '#f2' },
        { label: 'F3 · GPU 与浮点精度', href: '#f3' }
      ],
      keyTakeaways: [
        '85 行标准 PyTorch DDP 循环必须守住 7 条工程不变量：BF16 autocast、前 K-1 微步 model.no_sync() 降通信 K 倍、1D Norm/Bias 排除 Weight Decay、先 clip_grad_norm_ 再 step、Warmup+Cosine，以及上卡前必过 3 项 Sanity Check（初始 ln(V)、单批 50 步 < 0.05、梯度范数基线）',
        '全 7 线性层 LoRA（A 随机、B=0、r=16 仅占 8B 的 0.52% = 41.94M 参数）把静态显存从全参 128.5 GB 压至 16.73 GB；QLoRA 叠加 NF4 正态分位量化 + Double Quantization（4.127 b/p，省 0.373 b/p）进一步压到 6.37 GB，配合 merge_and_unload() 实现推理零延迟',
        '生产级 SFT 成败取决于单 BOS、完整终止符（防答不完）、Assistant-Only -100 掩码（防截断全空 NaN）、1–3 Epoch 控过拟合以及 15%–25% 通用 Replay Mix 防灾难性遗忘',
        '标量 Reward Model 须由 SFT 初始化并以 1.0 Epoch 为安全基线（步 0 Bradley-Terry 损失 ≈ 0.6931，偏好集须清洗长度偏置，以 RewardBench 2 校准早停），安全对齐须通过 CAI / Safe RLHF / Deliberative Alignment 与 HarmBench + XSTest/OR-Bench 双轨验收平衡防越狱与防误拒'
      ],
      html: b7Html
    },
    {
      id: 'b8',
      track: 'training',
      code: 'B8',
      title: '通用 LLM 评测体系、多模态（VLM/Omni）训练与模型融合',
      subtitle: 'General LLM Evaluation, Multimodal (VLM/Omni) Training & Model Merging',
      difficulty: 2,
      readMinutes: 26,
      roles: ['架构 / 预训练工程师', '后训练 / RL 工程师', 'Agent 系统工程师'],
      prerequisites: [
        { label: 'B7 · 最小训练循环与 PEFT', href: '#b7' },
        { label: 'B1 · 现代大模型架构', href: '#b1' },
        { label: 'B5 · 缩放定律与数据', href: '#b5' }
      ],
      keyTakeaways: [
        '验证集 Loss 与 Token PPL 不可跨词表对比（152K 模型 PPL 11.59 看似高于 32K 的 6.05，实则词表无关 BPB 0.8837 领先 0.9868 达 10.45%）；评测须严格区分 Base（log-likelihood）与 Instruct/Reasoning（Chat Template 生成式 + avg@K 控小样本标准误）并建立三级 Proxy Ladder + CI 回归门禁',
        '现代 VLM 通过 SigLIP-2 + NaViT/AnyRes 原生动态分辨率 + 2×2 Pixel Shuffle（6,400 → 1,600 Token，视觉二次注意力降 16×）与 M-RoPE 3D 位置编码（文本 t=h=w 严格退化 1D RoPE）攻克高清 OCR/图表瓶颈，全双工语音端采用 Thinker-Talker 解耦实现低延迟交互',
        'VLM 训练必须严守 Stage 1 冻结骨干仅训 Projector → Stage 2/3 分层学习率（ViT 0.1–0.2×）+ 强制 20%–40% 纯文本代码/推理回放的防遗忘配方，避免加入视觉能力后遗忘纯文本编程与推理',
        '预训练末尾用 EMA / SWA / Model Soups 零代价提分；同源多 SFT 权重用 SLERP（防正交 -29.3% 缩范）与 DARE（p=0.85–0.90 碰撞率压至 1%）+ TIES 消解符号冲突；Dense → MoE Sparse Upcycling 须对 Top-K 门控概率重归一化确保第 0 步函数严格等价零跳变'
      ],
      html: b8Html
    }
  ]);
})(typeof window !== 'undefined' ? window : globalThis);
