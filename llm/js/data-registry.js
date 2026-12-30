/* ==========================================================================
   LLM Engineering Guide v3 — Shared Namespace, Manifest, Routes, Glossary & Helpers
   UMD/IIFE module exposing window.LLMGuide (browser) and module.exports (Node)
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var api = factory(root && root.LLMGuide ? root.LLMGuide : null);
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.LLMGuide = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this), function (existing) {
  'use strict';

  var TRACKS = [
    {
      id: 'overview',
      code: '00',
      name: '导读与统一栈',
      subtitle: 'Orientation, Request Anatomy & Key Numbers',
      accent: 'primary',
      collapsible: false
    },
    {
      id: 'foundations',
      code: 'F',
      name: 'Track 0 · 基础前置',
      subtitle: 'Tokenization、Transformer、GPU/浮点与 0→1 上手',
      accent: 'foundations',
      collapsible: true
    },
    {
      id: 'infra',
      code: 'A',
      name: 'Track A · AI Infra',
      subtitle: '硬件、算子、推理引擎、互联与万卡运维',
      accent: 'infra',
      collapsible: true
    },
    {
      id: 'training',
      code: 'B',
      name: 'Track B · 模型训练',
      subtitle: '架构、5D 并行、数值优化、缩放定律与 RL',
      accent: 'training',
      collapsible: true
    },
    {
      id: 'agent',
      code: 'C',
      name: 'Track C · Agent 机制',
      subtitle: 'Harness、上下文、协议沙箱、Agentic RL 与安全',
      accent: 'agent',
      collapsible: true
    },
    {
      id: 'labs',
      code: 'LAB',
      name: '交互式工程实验室',
      subtitle: '13 大交互实验室（L0 入门 → L3 前沿）',
      accent: 'teal',
      collapsible: false
    },
    {
      id: 'references',
      code: 'REF',
      name: '致谢与参考文献',
      subtitle: '李博杰原著致谢与 2024–2026 一手文献索引',
      accent: 'slate',
      collapsible: false
    }
  ];

  var MANIFEST = [
    {
      id: 'overview',
      track: 'overview',
      code: '00',
      title: '从硅片到自主智能体：大模型的统一工程栈',
      subtitle: 'The Unified LLM Stack: Silicon to Autonomous Agents',
      difficulty: 1,
      readMinutes: 18,
      roles: ['后端 / 全栈转大模型', 'AI Infra / 系统工程师', '架构 / 预训练工程师', '后训练 / RL 工程师', 'Agent 系统工程师'],
      summary: '从基础前置（Track 0：Token/Transformer/GPU）→ 数据搬移（AI Infra）→ 架构与优化动力学（模型训练）→ 上下文经济学与可控闭环（Agent 机制）建立 L0→L3 统一工程栈心智模型；涵盖 1 轮真实 Agent 全栈解剖、四种 Token 成本口径（Cost per Successful Task）、6 条按背景与角色划分的可激活学习路线（覆盖全站 27 章与 13 大交互实验室）、2026 关键数字 4 表速查与全站核心工程符号表。',
      topics: [
        '从 L0 入门到 L3 精通：27 章四轨道统一工程栈（Track 0 + Track A/B/C）',
        '全栈解剖：一次真实 Agent 轮次的毫秒与字节账本',
        '数据搬移五问、Agent = Model + Harness 与四种 Token 成本口径（Cost-per-Task）',
        '六条可激活学习路线（0→1 入门、中小团队落地、Infra/训练/Agent 精通，覆盖 27 章与 13 大实验室）',
        '2026 关键数字四表（含 Vera Rubin / MI455X / Ironwood TPU7x、DeepSeek-V4.1-Flash 890 B/tok、Qwen4 1M NVFP4 KV、Sleep Mode 与 pass^k / CaMeL）与符号速查'
      ],
      embeddedLabs: [],
      keywords: [
        '导读', '统一工程栈', '入门到精通', 'L0', 'L3', '数据搬移', '屋顶线', 'Roofline', 'MFU', 'MBU', '关键数字',
        '李博杰', 'Bojie Li', '深入理解 AI Infra', '深入理解 AI Agent',
        'Token Economics', 'Token 成本四分法', 'Cost-per-Task', 'Cost per Successful Task', '成功任务成本',
        'Agent = Model + Harness', 'Agent = LLM + 上下文 + 工具', '学习路线', '阅读路线',
        'H100', 'H200', 'B200', 'GB200', 'GB300', 'NVL72', 'Vera Rubin', 'HBM4', 'NVLink 6', 'SM103', 'SM107', 'gfx1250',
        'MI455X', 'Ironwood', 'TPU v7', 'TPU7x', 'DeepSeek-V4.1-Flash', '890 B/tok', 'Qwen4', 'Qwen4-35B-A3B', 'Ling-3.3-flash', 'Hy4.1-flash', 'Sleep Mode',
        'vLLM v0.36.0', 'Score Centering', 'OTel GenAI v0.1.0', 'Microsoft Agent Framework', 'pgvector 1.0',
        'GB vs GiB', 'KV Cache', '前缀缓存', '5.83x', '92.1%', '单轮解剖', 'Request Anatomy',
        '符号表', 'XGrammar-2', 'Firecracker', 'pass^k', 'CaMeL'
      ]
    },
    {
      id: 'f1',
      track: 'foundations',
      code: 'F1',
      title: '从文本到 Token：BPE 分词、词表工程、Chat Template 与解码采样',
      subtitle: 'Text to Tokens: BPE Tokenization, Vocabulary, Chat Templates & Decoding Sampling',
      difficulty: 1,
      readMinutes: 16,
      roles: ['后端 / 全栈转大模型', 'AI Infra / 系统工程师', '架构 / 预训练工程师', 'Agent 系统工程师'],
      summary: '从零建立大模型文本输入与概率采样第一性原理：逐步拆解 Byte-Level BPE 与 Unigram 分词算法、中英文/代码/数字的 Fertility 计费差异、32K→250K 词表压缩（含 Qwen3.5/Qwen4 250K BPE）与 Embedding/LM-Head 显存权衡、Special Tokens 与 ChatML/Llama-3/Harmony Chat Template 避坑（含 TRL v1.20 自动 EOT 修复），以及从原始 Logits 到 Softmax、Temperature、Top-k、Top-p、Min-p、重复惩罚与 logprobs 的完整采样链路。',
      topics: [
        'Byte-Level BPE vs Unigram（tiktoken / SentencePiece）合并流程、预分词正则与中英代码 Fertility 账本',
        '词表工程（32K→128K–250K）：序列压缩收益 vs Embedding/LM-Head 显存算力权衡与 Token Drift 伏笔',
        'Special Tokens（BOS/EOS/PAD）与 Chat Template（ChatML / Llama-3 / Harmony / apply_chat_template）避坑',
        '解码采样第一性原理：Logits → Softmax(z/T) → Temperature / Top-k / Top-p / Min-p / 惩罚项与 logprobs'
      ],
      embeddedLabs: [{ id: 'lab-sampling', mode: '', label: '解码采样分布与熵实验室' }],
      keywords: [
        '基础前置', '入门', 'Token', 'Tokenization', '分词', 'BPE', 'Byte-Level BPE', 'Unigram', '250K BPE',
        'SentencePiece', 'tiktoken', 'Pre-tokenization', 'Fertility', '分词繁殖率', '词表工程', 'Vocabulary',
        'Special Tokens', 'BOS', 'EOS', 'PAD', 'Chat Template', 'ChatML', 'Harmony', 'apply_chat_template',
        'Assistant Mask', 'Double BOS', 'TRL v1.20.0', 'Logits', 'Softmax', 'Greedy', 'Temperature', '采样温度',
        'Top-k', 'Top-p', 'Nucleus Sampling', 'Min-p', 'Repetition Penalty', 'Presence Penalty', 'Frequency Penalty',
        'seed', 'logprobs', '信息熵', 'Entropy', 'Token Drift', '解码采样'
      ]
    },
    {
      id: 'f2',
      track: 'foundations',
      code: 'F2',
      title: '标准 Transformer 前向传播、自回归循环与 KV Cache 第一课',
      subtitle: 'Standard Transformer Forward Pass, Autoregressive Loop & First-Principles KV Cache',
      difficulty: 1,
      readMinutes: 18,
      roles: ['后端 / 全栈转大模型', 'AI Infra / 系统工程师', '架构 / 预训练工程师', '后训练 / RL 工程师'],
      summary: '用显式 [B, S, d] 张量维度逐层打通标准 Decoder-Only Transformer 前向传播（Embedding + Weight Tying、Pre-LN RMSNorm、QKV 投影、因果缩放点积注意力、残差与 SwiGLU FFN、LM Head），推导自回归交叉熵损失、Perplexity 与词表无关 BPB 及 init loss ≈ ln(V) 校验法则，并从第一性原理推导 Prefill vs Decode 两阶段分裂与 KV Cache 精确字节公式（2·L·n_kv·d_h·b）。',
      topics: [
        'Decoder-Only Transformer 逐层张量解剖：[B, S, d] 形状流转、Causal Mask、SwiGLU、Pre-LN 与 Weight Tying',
        '自回归训练目标：Teacher Forcing、移位交叉熵损失、Perplexity (PPL) vs BPB 与 ln(V) 初始 Loss 体检',
        'Prefill vs Decode 两阶段分裂与 KV Cache 第一性原理（O(S²) 重算 → O(S) 访存读取）',
        'KV 字节账本公式 2·L·n_kv·d_h·b 与 MHA → GQA → MLA 演进桥接，配 85 行可运行 PyTorch Mini-Transformer'
      ],
      embeddedLabs: [{ id: 'lab-kv-trace', mode: '', label: 'Prefill/Decode 张量与 KV Cache 步进器' }],
      keywords: [
        '基础前置', '入门', 'Transformer', 'Decoder-Only', '张量维度', 'Embedding', 'Weight Tying',
        'Pre-LN', 'Post-LN', 'RMSNorm', 'QKV', 'Scaled Dot-Product Attention', 'Causal Mask', '因果掩码',
        'SwiGLU', 'FFN', 'MLP', 'Residual', '残差连接', 'LM Head', 'Teacher Forcing', 'Cross-Entropy', '交叉熵',
        'Perplexity', 'PPL', 'BPB', 'bits-per-byte', 'ln(V)', 'Autoregressive', '自回归',
        'Prefill', 'Decode', 'KV Cache', '键值缓存', 'MHA', 'GQA', 'MLA', 'Mini-Transformer', 'PyTorch'
      ]
    },
    {
      id: 'f3',
      track: 'foundations',
      code: 'F3',
      title: '非 CUDA 开发者的 GPU 硬件、数值精度与首个端到端 LLM 实战',
      subtitle: 'GPU Architecture, Floating-Point Precision & 0→1 End-to-End LLM Quickstart',
      difficulty: 1,
      readMinutes: 18,
      roles: ['后端 / 全栈转大模型', 'AI Infra / 系统工程师', '架构 / 预训练工程师', 'Agent 系统工程师'],
      summary: '面向后端/全栈/系统开发者的 GPU 与数值精度第一课：建立 CPU 延迟优化 vs GPU 吞吐优化的硬件心智模型（SM/Warp/SIMT/Tensor Core、HBM vs SRAM、CUDA Streams），从零推导 GEMM 2MNK 计算量与屋顶线算术强度，彻底讲清 FP32/FP16/BF16/FP8/INT4 位布局与 7B 显存心算，并给出 3 套 0→1 可直接运行的实战配方（单卡 vLLM 服务、25 行 Triton 算子、50 行 Tool-Calling Agent）。',
      topics: [
        '非 CUDA 视角的 GPU 心智模型：Grid / CTA / Warp (32 线程) / SM / Tensor Core、HBM vs SRAM 与 PCIe 传输',
        'GEMM 2MNK 计算量与屋顶线算术强度 I = FLOPs / Bytes：为什么 Decode 受限于显存带宽而 Prefill 受限于算力',
        'IEEE-754 与 ML 浮点位布局：FP32 / FP16 (65504 溢出) / BF16 / FP8 (E4M3/E5M2) / INT8 / INT4 (NF4) 与显存速算',
        '三套 0→1 可运行实战配方：单卡 vllm serve + SSE 流式调用、25 行 Triton 算子与 50 行 Tool-Calling Agent'
      ],
      embeddedLabs: [{ id: 'calc-1', mode: 'starter', label: '入门单卡显存与屋顶线估算器' }],
      keywords: [
        '基础前置', '入门', 'GPU', 'CPU vs GPU', 'SIMT', 'SM', 'Streaming Multiprocessor', 'Warp', 'CTA', 'Grid',
        'Tensor Core', 'HBM', 'SRAM', 'Shared Memory', 'PCIe', 'CUDA Stream', '2MNK', 'GEMM', 'FLOPs',
        'Arithmetic Intensity', '算术强度', 'Roofline', '屋顶线', 'IEEE-754', 'FP32', 'FP16', 'BF16',
        'FP8', 'E4M3', 'E5M2', 'INT8', 'INT4', 'NF4', 'GradScaler', 'RTX 4090', 'RTX 5090', 'A100',
        'vllm serve', 'Triton', 'vector_add', 'fused_softmax', 'Tool Calling', 'Hello World', '单卡显存'
      ]
    },
    {
      id: 'a1',
      track: 'infra',
      code: 'A1',
      title: 'AI 硬件微架构、屋顶线模型与硅片约束',
      subtitle: 'Silicon Microarchitecture, Roofline & Vera Rubin NVL72',
      difficulty: 2,
      readMinutes: 26,
      roles: ['AI Infra / 系统工程师', '架构 / 预训练工程师'],
      summary: '以数据搬移五问、扫盘率（Sweep Rate）与屋顶线模型系统拆解六款旗舰 GPU（H100→H200→B200/GB200 SM100→GB300 SM103→Vera Rubin NVL72 SM107 / CUDA 13.4 CDMM 与双 Die 跨片 HBM 悬崖 / AWS EC2 P7 GA）的稠密 vs 2:4 稀疏算力、HBM4 19.2 TB/s、4× BF16 exp2 与两步差异归因法，并全景横向对比 2026 机柜级异构算力（AMD MI455X CDNA 5 gfx1250 5,000T BF16 / 23.3 TB/s / UALoE 3.6 TB/s / OCP MXFP4、Google Ironwood TPU7x 双芯粒、AWS Trainium3 / Trainium3SR、NVIDIA Groq 3 LPX 40 PB/s SRAM 与华为 Atlas 950 SuperPoD / Ascend 950DT）。',
      topics: [
        'Dense vs 2:4 稀疏算力陷阱（2× / 1.33× / 1.43×）与计算能力代号（SM100 / SM103 / SM107 / gfx1250）',
        'HBM3/HBM3e/HBM4 带宽墙、扫盘率与屋顶线拐点 I*',
        'Vera Rubin NVL72（SM107 / 288 GB / 19.2 TB/s / 3.0 TB/s NVLink 6 / 4× exp2 / 576 TMEM / CUDA 13.4 CDMM）',
        '数据搬移五问与 MFU/MBU 两步差异归因法',
        '2026 机柜级异构算力全景（MI455X CDNA 5 gfx1250 / Ironwood TPU7x / Trainium3SR / Groq 3 LPX / Atlas 950 SuperPoD）'
      ],
      embeddedLabs: [{ id: 'calc-1', mode: 'roofline', label: 'Roofline 与算术强度估算器' }],
      keywords: [
        'AI Infra', 'Roofline', '屋顶线', '算术强度', 'Arithmetic Intensity', 'Ridge Point', '拐点',
        'Tensor Core', 'Dense', '2:4 Sparse', '稀疏算力陷阱', 'H100', 'H200', 'B200', 'HGX B200',
        'GB200 NVL72', 'GB300 NVL72', 'SM103', 'Vera Rubin', 'SM107', 'CUDA 13.4', 'CDMM', 'EC2 P7 UltraServers', 'NVL72', 'Hopper', 'Blackwell', 'HBM3', 'HBM3e',
        'HBM4', '19.2 TB/s', '内存墙', '数据搬移', 'Sweep Rate', 'exp2', 'NV-HBI', '跨 Die HBM 悬崖',
        'NVLink 4', 'NVLink 5', 'NVLink 6', 'NVSwitch', 'MFU', 'MBU',
        'MI455X', 'CDNA 5', 'gfx1250', 'AMD Helios', '23.3 TB/s', 'UALoE', 'OCP MXFP4', 'Ironwood', 'TPU v7', 'TPU7x', '7.38 TB/s',
        'Trainium3', 'Trainium3SR', 'Trainium4', 'NVLink Fusion', 'UltraServer', 'Groq 3 LPX', '40 PB/s SRAM', 'AFD',
        'Atlas 950', 'Atlas 950 SuperPoD', 'Ascend 950', 'Ascend 950DT', 'UnifiedBus', 'Zhenwu PPU', 'The Rack is the Product', '异构机柜', 'UALink'
      ]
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
      summary: '深入 SIMT 合并访存、32-Bank SMEM XOR Swizzle、Hopper TMA+WGMMA 与 Blackwell/Rubin tcgen05.mma/TMEM/2-CTA，系统解析 FlashAttention-1/2/3/4、FlashMLA、FlashInfer v0.7.8（确定性批不变模式与 SM107 双 Die 局部化）、DeepGEMM、Humming/SFFS/TensorBridge，以及 Triton v3.9.0 / PyTorch Helion v1.6.5 / TileLang v0.1.13 / CuTe-DSL / cuTile / AMD FlyDSL + AITER v0.1.34 (gfx1250) / CUTLASS v4.9.0 与自动化内核 Agent（Kanon Ascend C、The Price of Control 1,500 轨迹实证、CAKE/KDA/ARTISAN）。',
      topics: [
        'GPU 存储层次、32-Bank SMEM XOR Swizzle 与 TMA + WGMMA',
        'Online Softmax、反向 D_i 与 FlashAttention-1/2/3/4 (FMA exp2 / TMEM / 2-CTA)',
        'Split-KV FlashDecoding、FlashMLA、FlashInfer v0.7.8、DeepGEMM 与 Humming / SFFS / TensorBridge',
        '编译栈光谱：Triton v3.9.0 / Helion v1.6.5 / TileLang v0.1.13 / CuTe-DSL / cuTile / AMD FlyDSL + AITER v0.1.34 (gfx1250) / CUTLASS v4.9.0',
        'Piecewise CUDA Graphs、CUDA PDL、低延迟 Mega/Monokernel 与内核进化 Agent（Kanon / Price of Control / CAKE / KDA / ARTISAN）'
      ],
      embeddedLabs: [],
      keywords: [
        'GPU 算子', 'Kernel', 'SRAM', 'SMEM', 'SMEM Bank', 'XOR Swizzle', 'TMEM', 'Tiling', '分块',
        'Online Softmax', '在线 Softmax', 'FlashAttention', 'FlashAttention-2', 'FlashAttention-3',
        'FlashAttention-4', 'Split-KV', 'FlashDecoding', 'TMA', 'WGMMA', 'Warp Specialization',
        'SM90', 'SM100', 'SM103', 'SM107', 'gfx1250', '2-CTA MMA', 'tcgen05', 'FMA exp2', 'FlashMLA', 'FlashInfer v0.7.8', 'DeepGEMM',
        'Triton', 'Triton v3.9.0', 'Helion', 'Helion v1.6.5', 'PyTorch Helion', 'FlexAttention', 'CUTLASS', 'CUTLASS v4.9.0', 'CuTe', 'CuTe-DSL',
        'cuTile', 'TileIR', 'FlyDSL', 'AMD FlyDSL', 'AITER', 'AITER v0.1.34', 'ROCm AITER',
        'TileLang', 'TileLang v0.1.13', 'torch.compile', 'TorchInductor', 'torch.compiler.precompile', 'CUDA Graph', 'Piecewise CUDA Graph',
        'CUDA PDL', 'Programmatic Dependent Launch', 'MegaKernel', 'Monokernel', 'sgl-nvidia-mega', 'sgl-amd-mono',
        'Kanon', 'arXiv:2612.41831', 'The Price of Control', 'arXiv:2612.39995', 'CAKE', 'KDA', 'Kernel Design Agent', 'ARTISAN', 'Humming', 'SFFS', 'TensorBridge', '算子融合'
      ]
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
      summary: '定量证明 Prefill（TTFT）与 Decode（TPOT/ITL）的屋顶线分裂及饱和批 B*，建立 MHA/GQA/MLA/Gemma SWA/Kimi KDA/DeepSeek-V4.1-Flash 890 B/tok 精确 KV 账本，深度剖析 PagedAttention、vLLM v0.36.0（MRV2 唯一运行器、Extensible KV 默认 gpu_memory_utilization=1.0、block-size 64、Hopper FA-4 FP8-KV、Humming WNA16 与原生 CRIU API）、SGLang v1.0.1（H200 1P1D Part II 与 sgl-router）、TensorRT-LLM v1.4.0rc8（TurboQuant / HALO-R）、Dynamo v1.8.0 / NIXL v1.6.0 与 Mooncake v0.3.14。',
      topics: [
        'Prefill vs Decode 算术强度、饱和批 B* 与 TTFT/TPOT/ITL',
        'MHA / GQA / MLA / DeepSeek-V4.1-Flash (890 B/tok) / Gemma SWA / Kimi KDA 精确 KV 账本',
        'PagedAttention、Continuous Batching 与 Unified Chunked Prefill',
        '三大推理引擎 2026-12-30 基线：vLLM v0.36.0 (MRV2 / Extensible KV / Humming)、SGLang v1.0.1 (H200 1P1D) 与 TensorRT-LLM v1.4.0rc8',
        '分层 KV 卸载（Dynamo v1.8.0 / NIXL v1.6.0 / LMCache / Mooncake v0.3.14 / HiCache）、Qwen4 20.5B Host PLE、GLM-5.4 循环展开与 Cache-Pinned Routing'
      ],
      embeddedLabs: [{ id: 'calc-1', mode: 'kv', label: 'KV Cache 与最大批大小估算器' }],
      keywords: [
        '推理引擎', 'Prefill', 'Decode', 'TTFT', 'TPOT', 'ITL', 'SLO', 'KV Cache', '显存管理',
        'PagedAttention', 'vLLM', 'vLLM V1', 'vLLM v0.36.0', 'MRV2', 'Extensible KV Cache', 'block-size 64', 'Humming WNA16', 'EngineCore', 'RECOMPUTE', 'Continuous Batching',
        '连续批处理', 'Chunked Prefill', 'Sarathi-Serve', '分块预填充', 'Prefix Caching', '前缀缓存',
        'RadixAttention', 'SGLang', 'SGLang v1.0', 'SGLang v1.0.1', 'SGLang Consortium', 'sgl-router', 'Unified Radix Cache', 'HiSparse', 'SSD Expert Pack',
        'HiCache', 'LMCache', 'Mooncake Store', 'Mooncake v0.3.14', 'Dynamo', 'Dynamo v1.8', 'Dynamo v1.8.0', 'Dynamo Sidecar', 'Dynamo KVBM', 'NIXL', 'NIXL v1.6.0', 'CVE-2026-67467',
        '分层 KV', 'TensorRT-LLM', 'TensorRT-LLM v1.3.0', 'TensorRT-LLM v1.4.0rc8', 'TurboQuant', 'HALO-R', 'PyTorch-Only Backend', 'KVCacheManagerV2', 'MLA', 'GQA', 'MHA', 'Hybrid GDN',
        'Qwen4', 'Qwen4-35B-A3B', '20.5B PLE', 'Host-Memory N-gram', 'NVFP4 KV', '1M 8 GiB', 'DeepSeek-V4.1-Flash', 'SWA Bounded Replay', 'MiniMax M4',
        'MSA2', 'MFlashKV', 'PCP×DCP', 'vLLM Recipes', 'Sleep Mode', '3 MiB', 'Cache-Pinned Routing',
        'Anthropic Auto Router', '防蒸馏', 'Anti-Distillation', 'Engram'
      ]
    },
    {
      id: 'a4',
      track: 'infra',
      code: 'A4',
      title: '集群规模推理：PD 分离、Wide-EP、投机解码与量化',
      subtitle: 'Cluster Serving: PD, Wide-EP, Speculative Decoding & Quantization',
      difficulty: 3,
      readMinutes: 35,
      roles: ['AI Infra / 系统工程师'],
      summary: '深入大规模集群推理四大武器：PD 分离、DWDP / HBM KV Pool / DPLB 与按层流水 KV 迁移（DistServe/Mooncake/Dynamo v1.8.0+NIXL v1.6.0/AFD）；Wide-EP MoE 服务（批内专家并集、DP-Attention、DeepEP/UCCL-EP、Cov-EPLB、Async EPLB、Amazon Ergo ReLU² 84–97% 激活稀疏、DBO/TBO、Atlas 950 DEP64）；无损投机解码（EAGLE-3/4、DFlash2、DStream 流式特征并行 5.56×、DSpark、批自适应与草稿 KV 分离）；全谱量化（FP8/Marlin/NVFP4 vs OCP MXFP4/KV 量化）。',
      topics: [
        'PD 分离、DWDP / HBM KV Pool / DPLB 与按层流水 KV 迁移：DistServe、Mooncake 与 Dynamo v1.8.0 + NIXL v1.6.0',
        'Wide-EP MoE 服务：专家并集、DP-Attention、DeepEP、Cov-EPLB、Async EPLB、Amazon Ergo ReLU² 激活稀疏与 Atlas 950 DEP64',
        '无损投机解码：EAGLE-2/3/4、DFlash2、DStream (2612.46599)、MTP/DSpark、批自适应步长、分离草稿 KV 与三大屋顶线物理区',
        '全谱推理量化：FP8、AWQ/GPTQ+Marlin W4A16、NVFP4 vs OCP MXFP4 与 KV 量化'
      ],
      embeddedLabs: [
        { id: 'calc-3', mode: '', label: 'PD 分离与 Prefill/Decode 时序仿真器' },
        { id: 'calc-7', mode: '', label: '投机解码屋顶线与高并发盈亏拐点仿真器' }
      ],
      keywords: [
        'PD 分离', 'Prefill-Decode Disaggregation', 'DistServe', 'Mooncake', 'NVIDIA Dynamo', 'Dynamo v1.8', 'Dynamo v1.8.0', 'NIXL', 'NIXL v1.6.0', 'CVE-2026-67467',
        'DWDP', 'HBM KV Pool', 'DPLB', 'AFD', 'Attention-FFN Disaggregation',
        'LMCache', 'Speculative Decoding', '投机解码', '推测解码', '拒绝采样', 'EAGLE-2', 'EAGLE-3', 'EAGLE-4',
        'DFlash', 'DFlash2', 'DStream', 'arXiv:2612.46599', 'Batch-Adaptive Speculation', 'Disaggregated Draft KV',
        'Tree Attention', 'MagicDec', 'B_break_even', 'MTP', 'DSpark', '量化', 'Quantization',
        'SmoothQuant', 'GPTQ', 'AWQ', 'Marlin', 'W4A16', 'FP8', 'KV 量化', 'Attention Sink',
        'OCP MXFP4', 'NVFP4', 'E2M1', 'E4M3', 'E8M0', 'Amazon Ergo', 'ReLU²', 'Wide-EP', 'MoE 推理', 'DP-Attention',
        'DeepEP', 'EPLB', 'Cov-EPLB', 'Async EPLB', 'Dual-Batch Overlap', 'DBO', 'TBO', 'Atlas 950'
      ]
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
      summary: '从机内 Scale-Up（NVLink 4/5/6、NVSwitch 8→72 卡域、Rubin Counted Writes 及 2026-12 原生 UALink 转向以太网底座的 UALoE 与 OCP ESUN）到跨机 Scale-Out（IB NDR/XDR SHARPv4、Spectrum-X800、RoCEv2 DCQCN/PFC/ECMP 与 UEC 1.0/1.1 Scale-Up），剖析 NCCL 算法（Ring/Tree/NVLS/PAT、AlgBW vs BusBW、NCCL v2.32.7 CFT 计数写 / Device API / GIN / CuTe DSL 绑定与 NCCL4Py v0.7.0）、PyTorch 2.16 Mooncake 传输及 DeepEP IBGDA vs UCCL-EP 通信栈。',
      topics: [
        'Scale-Up 互联：NVLink 4/5/6、NVSwitch 域、Rubin Counted Writes 与 2026-12 UALoE / OCP ESUN 转向',
        'Scale-Out 网络：IB NDR/XDR (SHARPv4)、RoCEv2 (DCQCN/PFC/ECMP) 与 UEC 1.0/1.1 Scale-Up 扩展',
        'NCCL 内核解剖：Ring/Tree/NVLS/PAT、NCCL 2.32 CFT / Device API / GIN / CuTe DSL 绑定、SM 占用税与交叉点 M*',
        'MoE All-to-All 高速传输：NVSHMEM/IBGDA DeepEP vs UCCL-Tran/UCCL-EP 与 PyTorch 2.16 Mooncake 后端'
      ],
      embeddedLabs: [{ id: 'calc-8', mode: '', label: '集合通信 α-β 延迟、BusBW 与计算重叠估算器' }],
      keywords: [
        '互联', '集合通信', 'NVLink 6', 'NVSwitch', 'NVLS', 'UALink', 'Ultra Accelerator Link',
        'UALoE', 'UALink over Ethernet', 'ESUN', 'OCP ESUN', 'Marvell UALink 转向',
        'AMD Helios', 'Infinity Fabric', 'Load/Store 内存语义', '开放 Scale-Up',
        'InfiniBand NDR', 'XDR', 'SHARPv4',
        'Spectrum-X800', 'RoCEv2', 'DCQCN', 'ECN', 'PFC 死锁', 'ECMP', 'UEC 1.0', 'UEC 1.1', 'UEC 1.1 Scale-Up',
        'Packet Spraying', 'NCCL', 'NCCL Device API', 'GIN', 'LSA', 'Multimem', 'NCCL v2.32', 'NCCL 2.32 CFT', 'Compute Fabric Transport', 'NCCL4Py', 'CuTe DSL GIN', 'Ring', 'Tree', 'PAT', 'AlgBW', 'BusBW', 'NVSHMEM', 'IBGDA',
        'DeepEP', 'UCCL', 'UCCL-EP', 'PyTorch 2.16 Mooncake', 'AllReduce', 'All-to-All'
      ]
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
      summary: '立足 Meta Llama-3 16K H100 真实故障分类（419 次中断/54 天、MTBF ~2,111 GPU-days），系统梳理 XID 错误排障矩阵、IEEE/IFIP DSN 2026 Anatomy of SDC（仅 1.01% NaN vs 99% 静默有限错误）与确定性 GEMM 金丝雀巡检、掉队者秩序统计、四层性能画像工具链（nsys/ncu/Kineto/NCCL+Gloo Flight Recorder）、线缆物理下界证伪案例（+63% 解码提速）与 LMSysDojo 分析调优 Agent，以及 Goodput/ETTR 与 Young-Daly 检查点周期。',
      topics: [
        'Meta 16K H100 故障谱系、MTBF 与 XID 排障矩阵（31/48/63/64/79/94/95/119）',
        '静默数据损坏（Anatomy of SDC 1.01% NaN vs 99% 静默有限错误）与确定性 GEMM 金丝雀巡检',
        '四层性能画像（nsys / ncu / Kineto / Flight Recorder）、物理下界归因实证与 LMSysDojo 调优沙箱',
        'Goodput、ETTR、MFU/MBU 与 Young-Daly 最优 Checkpoint 周期推导'
      ],
      embeddedLabs: [],
      keywords: [
        '万卡集群', '可靠性', 'Meta 16K H100', 'MTBF', 'XID', 'SDC', '静默数据损坏', 'Anatomy of SDC', '1.01% NaN', 'Straggler',
        '掉队者', 'Nsight Systems', 'nsys', 'Nsight Compute', 'ncu', 'Warp Stall',
        'PyTorch Profiler', 'Kineto', 'NCCL Flight Recorder', 'Physical-Bound Profiling', 'LMSysDojo', 'Goodput', 'ETTR', 'Young-Daly'
      ]
    },
    {
      id: 'a7',
      track: 'infra',
      code: 'A7',
      title: '生产推理平台工程：K8s GPU 编排、API 网关、冷启动与压测',
      subtitle: 'Production Serving Platform: K8s GPU Orchestration, AI Gateways, Cold Start & Load Testing',
      difficulty: 2,
      readMinutes: 26,
      roles: ['后端 / 全栈转大模型', 'AI Infra / 系统工程师', 'Agent 系统工程师'],
      summary: '打通单机 vLLM v0.36.0 到多租户生产推理平台的最后一公里：覆盖 K8s GPU 编排（GPU Operator、MIG/MPS/Time-Slicing/DRA 与 LWS v1.0.0 DisaggregatedSet）、GAIE v1.6 核心 InferencePool 与迁移至 llm-d v1.1.0 的全功能 EPP / 无状态 Coordinator / Pod 故障防级联过载与 KEDA 弹性扩缩容、Run:ai Streamer 与 vLLM 原生 CRIU HTTP API 冷启动优化、API 网关与开环 Poisson 压测 / EPP OTel 采样成本。',
      topics: [
        'K8s GPU 编排：GPU Operator、MIG / MPS / Time-Slicing / DRA 拓扑调度与 LeaderWorkerSet (LWS) / DisaggregatedSet / KServe / Ray Serve',
        'KV 感知路由与弹性扩缩容：GAIE v1.6 (InferencePool/lwepp) 与 llm-d v1.1.0 (EPP / Coordinator / Pod-Disruption 防护) 及 KEDA 扩缩容',
        '冷启动与极速权重加载：FastSafetensors、Run:ai Model Streamer、modelexpress P2P 与 vLLM v0.36.0 原生 cuda-checkpoint (CRIU) API',
        'LLM API 网关与严谨压测：SSE 防缓冲取消、RPM/TPM 令牌桶、Circuit Breaker、开环 Poisson 压测、EPP OTel 采样与 GPU TEE'
      ],
      embeddedLabs: [],
      keywords: [
        '生产推理平台', 'Kubernetes', 'K8s GPU', 'GPU Operator', 'NVIDIA Container Toolkit',
        'MIG', 'MPS', 'Time-Slicing', 'DRA', 'Dynamic Resource Allocation', 'Topology Manager',
        'LeaderWorkerSet', 'LWS', 'DisaggregatedSet', 'KServe', 'Ray Serve', 'Gateway API', 'Gateway API Inference Extension',
        'GAIE v1.6', 'lwepp', 'InferencePool', 'EPP', 'Endpoint Picker', 'llm-d', 'llm-d v1.1.0', 'llm-d Coordinator', 'Envoy AI Gateway', 'Prefix-Aware Routing',
        'KEDA', 'HPA', 'Prometheus Adapter', '冷启动', 'Cold Start', 'vLLM v0.36.0', 'FastSafetensors', 'Run:ai Model Streamer',
        'Tensorizer', 'cuda-checkpoint', 'CRIU', 'API 网关', 'SSE', 'X-Accel-Buffering', 'RPM', 'TPM',
        'Circuit Breaker', 'LiteLLM', 'Portkey', 'agentgateway', '压测', 'vllm bench', 'GenAI-Perf',
        'GuideLLM', 'Poisson', 'Coordinated Omission', 'Goodput', 'SRE', 'GPU TEE', 'Confidential Computing'
      ]
    },
    {
      id: 'a8',
      track: 'infra',
      code: 'A8',
      title: '本地消费级部署、量化选型与多模态推理架构',
      subtitle: 'Local/Consumer Serving, Quantization Selection & Multimodal Inference Architecture',
      difficulty: 2,
      readMinutes: 24,
      roles: ['后端 / 全栈转大模型', 'AI Infra / 系统工程师', 'Agent 系统工程师'],
      summary: '聚焦万卡集群之外两大高频基础设施任务：覆盖本地/边缘/消费级 GPU 推理全景（llama.cpp CUDA 13.5/NVFP4、Ollama v0.40 MLX 磁盘对话分页与 Linux/Win amd64 支持、Apple MLX v0.33 CUDA 后端与 M5 NAX 及 RTX 4090/5090/M4 Max 带宽估算）、全谱量化选型，以及多模态 VLM/音视频推理前沿（vLLM-Omni TPU v7x 后端、MAGI-2 482B MoE 音视频 DiT + Sol-Attn、MiniCPM-o 5.5 全双工工具调用与 E-P-D 三阶段分离）。',
      topics: [
        '本地与消费级推理全景：llama.cpp (GGUF/NVFP4)、Ollama v0.40 (MLX 对话分页) 与 Apple MLX v0.33 (统一内存 + CUDA 后端)',
        '中小团队量化选型矩阵与校准防退化：BF16 vs FP8 vs AWQ/GPTQ (Marlin) vs GGUF vs EXL2 vs NF4 与 llm-compressor',
        '多模态（VLM / 音视频 DiT / 全双工）推理剖析：vLLM-Omni (TPU v7x / MAGI-2 / MiniCPM-o 5.5)、ViT/SigLIP 与 AnyRes 视觉 Token 账本',
        'E-P-D（Encoder-Prefill-Decode）三阶段分离、异构混部、图像内容哈希前缀缓存与 vLLM 多模态配额控制'
      ],
      embeddedLabs: [],
      keywords: [
        '本地部署', '消费级 GPU', '边缘推理', 'On-Prem', 'llama.cpp', 'llama-server', 'GGUF',
        'Q4_K_M', 'Q5_K_M', 'IQ4_XS', 'imatrix', 'Ollama', 'Ollama v0.40', 'Apple MLX', 'MLX CUDA', 'Apple MLX v0.33.0', 'mlx_lm', 'Unified Memory', '统一内存',
        'M4 Max', 'RTX 4090', 'RTX 5090', 'L40S', '量化选型', 'AWQ', 'GPTQ', 'Marlin', 'EXL2', 'NF4',
        'bitsandbytes', 'llm-compressor', 'AutoAWQ', '校准集', '多模态推理', 'Multimodal Serving', 'VLM Serving',
        'vLLM-Omni', 'vllm-omni-torchtpu', 'MAGI-2', 'Sol-Attn', 'MiniCPM-o 5.5', 'OmniAgent-Flow',
        'ViT', 'SigLIP', 'AnyRes', '视觉 Token 爆炸', 'E-P-D', 'E-P-D 分离', 'Encoder-Prefill-Decode',
        'limit-mm-per-prompt', '图像哈希缓存'
      ]
    },
    {
      id: 'b1',
      track: 'training',
      code: 'B1',
      title: '现代大模型架构深度解析：MLA、稀疏/混合线性、MoE 与 MTP',
      subtitle: 'Modern LLM Architecture Deep Mechanics: MLA, Sparse/Hybrid, MoE & MTP',
      difficulty: 3,
      readMinutes: 34,
      roles: ['架构 / 预训练工程师', 'AI Infra / 系统工程师'],
      summary: '从硬件显存与带宽约束推导 2024–2026 核心架构演化：Pre/Zero-Centered RMSNorm、QK-Norm、ResFormer、三大残差前沿（DeepSeek mHC、Kimi K3 Block AttnRes、Qwen4 门控残差）、RoPE/YaRN/NoPE/Gemma 4、MLA 解压 vs 吸收、NSA/MoBA/DSA/ReLay-LM/MSA2、Mamba-2/GDN/KDA 混合线性、块扩散 dLLM（DiffusionGemma-26B-A4B / LLaDA3.0-Live）、Ant Ling-3.3-flash（7:1 KDA+CSA）、Tencent Hy4.1-flash（63.5B Engram + 1:3 Sparse/SWA MLA + LatentMoE）、Nemotron 3.5 / Beam 1.0 / Mistral Large 4 / Muse Spark 与 MegaBlocks MoE。',
      topics: [
        '归一化、激活稀疏与三大残差前沿：QK-Norm、Amazon Ergo ReLU²、mHC vs Block AttnRes vs iHC 门控残差',
        '位置编码与局部窗口：RoPE/YaRN、NoPE 方向机制 (2612.41896)、Llama 4 iRoPE 与 Gemma 3–4（5:1 SWA / p-RoPE / K=V / PLE）',
        'MLA 精确矩阵维度、Prefill 解压 vs Decode 吸收、DeepSeek-V4.1-Flash CED+CSA2 与 ReLay-LM 检索层',
        '2026-12 混合前沿与块扩散 dLLM：Ling-3.3-flash (7:1 KDA+CSA)、Hy4.1-flash (63.5B Engram+MLA)、DiffusionGemma / LLaDA3.0-Live 与 Nemotron 3.5 / Beam 1.0 / Mistral Large 4',
        'MegaBlocks Dropless Grouped GEMM、LatentMoE、无辅助损失 MoE 与因果顺序 MTP'
      ],
      embeddedLabs: [{ id: 'calc-4', mode: '', label: 'Attention / RoPE-YaRN / MoE 路由实验室' }],
      keywords: [
        '模型架构', 'Transformer', 'Pre-Norm', 'RMSNorm', 'Zero-Centered RMSNorm', 'SwiGLU', 'QK-Norm',
        'ResFormer', 'Value Residual', 'mHC', 'Manifold-Constrained Hyper-Connections', '流形约束超连接',
        'AttnRes', 'Block Attention Residuals', '残差注意力', 'Sinkhorn', 'Engram', 'Conditional Memory', '条件记忆', 'N-gram',
        'GLM-5.4', 'Looped Transformer', '循环深度', 'Two-Bank Hybrid KV',
        'Kimi K3', 'Kimi K3.1', 'Kimi K3.1 Pro', 'Kimi K3.2 Flash', 'LatentMoE',
        'Ling-3.3-flash', 'Hy4.1-flash', 'LLaDA3.0-Live', 'DiffusionGemma', 'dLLM', 'Block-Diffusion', 'ReLay-LM',
        'Nemotron 3.5', 'Beam 1.0', 'Mistral Large 4', 'Muse Spark', 'Olmo 3',
        'DeepSeek-V4.1-Flash', 'CED', 'CSA2', '890 B/tok', 'MiniMax M4', 'MSA2', 'MFlashKV',
        'Amazon Ergo', 'ReLU²', 'Activation Sparsity', '激活稀疏', 'Qwen4', 'Qwen4-Max', 'Qwen4-35B-A3B', '20.5B PLE',
        'Logit Soft-Capping', 'RoPE', 'YaRN', 'ABF', 'NTK-by-parts',
        'Llama 4 iRoPE', 'Gemma 3', 'Gemma 4', 'Gemma 4 K=V', 'SWA', 'p-RoPE', 'MHA', 'MQA', 'GQA', 'MLA',
        'Multi-Head Latent Attention', '解耦 RoPE', '权重吸收', 'Weight Absorption', '稀疏注意力',
        'NSA', 'MoBA', 'DSA', 'Lightning Indexer', '线性注意力', '混合注意力', 'Mamba-2',
        'Nemotron-H', 'Gated DeltaNet', 'GDN', 'Qwen3-Next', 'Kimi Linear', 'KDA', 'Kimi Delta Attention', 'MiniMax-01',
        'MoE', 'MegaBlocks', 'Grouped GEMM', 'DeepSeekMoE', 'Aux-Loss-Free', 'MTP'
      ]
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
      summary: '建立万卡训练的精确显存与通信模型：静态状态 16Ψ/12Ψ 与 Korthikanti 激活显存公式（覆盖无重算 237.57 GB → 选择性注意力重算 22.82 GB/+4.76% FLOPs → 全重算 1.34 GB），系统解析 ZeRO-1/2/3/HSDP/FSDP2、PyTorch TorchTitan v0.5.0（零拷贝锁页主机 Fused AdamW、KDA/GDN Ulysses CP、GraphPP 与 TitanRL）与 NVIDIA Megatron Core v0.21.0（Megatron-FSDP v2、GTP、MoonEP、MoK 与 DeepEP v2）、TP+SP、流水线调度演化、CP 及节点限制 EP。',
      topics: [
        '静态显存（16Ψ vs 12Ψ）与 Korthikanti 选择性激活重算精确推导',
        'DP / ZeRO-1/2/3 / HSDP、PyTorch FSDP2 / TorchTitan v0.5.0 (TitanRL) 与 Megatron Core v0.21.0 (Megatron-FSDP v2 / MoonEP / MoK)',
        'TP + SP 精确通信等价性与机内 NVLink 约束',
        'PP 气泡演化：1F1B → ZB1P → ZB2P / ZBV → DualPipe / DualPipeV → Loop-PP 环状流水调度',
        'CP (Ring / Ulysses / USP / Composable Exact CP 512K–1M) 与节点限制 EP 并行拓扑'
      ],
      embeddedLabs: [{ id: 'calc-2', mode: '', label: '5D 分布式并行拓扑、显存与通信计算器' }],
      keywords: [
        '5D 并行', '3D 并行', 'Korthikanti', 'Selective Recompute', '激活重算', 'DP', 'ZeRO',
        'ZeRO-1', 'ZeRO-2', 'ZeRO-3', 'HSDP', 'FSDP2', 'DTensor', 'AutoParallel', 'TorchTitan', 'TorchTitan v0.5.0', 'TitanRL',
        'Megatron Core v0.21.0', 'Megatron-FSDP v2', 'MoonEP', 'Mixture-of-Kittens', 'TP', 'SP', 'TP+SP',
        'Tensor Parallelism', 'Sequence Parallelism', 'PP', 'Pipeline Parallelism', '1F1B',
        'Interleaved', 'ZB1P', 'ZB2P', 'ZBV', 'Optimizer Post-Validation', 'ZeroBubble',
        'DualPipe', 'DualPipeV', 'Loop-PP', '环状流水线', '流水线气泡', 'CP', 'Context Parallelism', 'Ring Attention',
        'Ulysses', 'USP', 'Composable CP', 'Composable Exact CP', 'EP', 'Expert Parallelism', '节点限制路由'
      ]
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
      summary: '深入 BF16/FP8（DeepSeek-V3 1×128/128×128 + WGMMA FP32 提升）与两代 FP4 预训练（Blackwell MXFP8/NVFP4、Quartet II MS-EDEN、MI355X 原生 MXFP4 + 确定性 Hadamard 及 Full-Stack FP4 优化器状态），对比 AdamW、SOAP 与后 Muon 谱系（MuonClip、Polar Express、NorMuon、Dion3 与小块 BF16 Newton-Schulz 静默发散 arXiv:2612.08388 修复），并给出 Loss Spike 取证与 ByteCheckpoint/ByteRobust/TorchFT 容错架构。',
      topics: [
        'FP8 细粒度分块、WGMMA 累加修复与两代 FP4 预训练（NVFP4 / Quartet II MS-EDEN / 原生 MXFP4 / Full-Stack FP4）',
        '优化器前沿：AdamW vs SOAP vs Muon / MuonClip → 后 Muon 演化（Polar Express / NorMuon / Dion3 / 小块 FP16 NS 修复）',
        'Loss Spike 四类根因取证（Logit 爆炸、z-loss、β₂ 滞后、BF16 舍入）与混合精度预训练缩放律',
        '大规模训练容错体系：ByteCheckpoint、Gemini 内存 RDMA 恢复、ByteRobust (SOSP 2025) 与 TorchFT'
      ],
      embeddedLabs: [],
      keywords: [
        '低精度训练', 'FP8 训练', 'E4M3', '1x128', '128x128', 'WGMMA', 'FP32 累加', 'MXFP8',
        'NVFP4 预训练', 'Quartet II', 'MS-EDEN', 'Native MXFP4', 'Full-Stack FP4', 'Stochastic Rounding', '随机舍入', 'RHT', 'Hadamard',
        '优化器', 'AdamW', 'Adafactor', 'Shampoo', 'SOAP', 'Muon', 'Newton-Schulz', '牛顿-舒尔茨', 'Moonlight', 'MuonClip',
        'Muon Small-Block', 'arXiv:2612.08388', 'FP16 Newton-Schulz',
        'Polar Express', 'NorMuon', 'Dion3', 'Gram Newton-Schulz',
        'Kimi K2', 'QK-Clip', 'Attention Logit 爆炸', '训练稳定性', 'Loss Spike', 'z-loss',
        'QK-Norm', 'ByteCheckpoint', 'Gemini RDMA', 'ByteRobust', 'TorchFT'
      ]
    },
    {
      id: 'b4',
      track: 'training',
      code: 'B4',
      title: '后训练对齐、推理强化学习（RLVR）与奖励验证体系',
      subtitle: 'Post-Training Alignment, Reasoning RL (RLVR) & Verifiers',
      difficulty: 3,
      readMinutes: 32,
      roles: ['后训练 / RL 工程师', '架构 / 预训练工程师'],
      summary: '打通 Mid-training → SFT 卫生 → DPO/SimPO/ORPO → PPO/GAE（含 GLM-5.2 长程 Critic 回归与 LoRA Without Regret）及 Schulman KL，构建统一 RLVR 谱系（RLOO/REINFORCE++/GRPO/Dr.GRPO/DAPO/GSPO/CISPO/Qwen SAPO、Score Centering arXiv:2609.20807 加法型 TIM 校正、多奖励解耦 GDPO/AMRP/Constrained GRPO 与 ARLArena），剖析 DeepSeekMath-V2 Meta-Verifier、Rubrics as Rewards、MOPD/OPSD/V-OPD 自蒸馏与全谱验证体系。',
      topics: [
        'SFT 工程卫生（块对角 Packing、Assistant Mask 与梯度累积陷阱）与 DPO/SimPO/ORPO',
        'PPO + GAE（含 GLM-5.2 长程 Critic 回归）、LoRA Without Regret 与 Schulman KL（k1 / k2 / k3）',
        '统一 RLVR 策略梯度谱系：RLOO、GRPO、Dr.GRPO、DAPO、GSPO、CISPO、Qwen SAPO、Score Centering (2609.20807) 与 GDPO / AMRP',
        'DeepSeekMath-V2 Meta-Verifier、Rubrics as Rewards / Rubric Curriculum、MOPD / OPSD / V-OPD 与 Nemotron-Cascade 2'
      ],
      embeddedLabs: [{ id: 'calc-5', mode: '', label: '推理 RL（RLOO/GRPO/DAPO/GSPO/CISPO）动力学实验室' }],
      keywords: [
        '后训练', 'Post-Training', '对齐', 'Alignment', 'SFT', 'Sequence Packing', 'RLHF', 'PPO', 'GLM-5.2 Critic PPO',
        'LoRA Without Regret', 'LoRA RL', 'DPO', 'SimPO', 'ORPO', 'Schulman KL', 'k1', 'k2', 'k3', '推理强化学习', 'Reasoning RL',
        'RLVR', '可验证奖励', 'RLOO', 'REINFORCE++', 'GRPO', 'DAPO', 'Clip-Higher',
        'Dynamic Sampling', 'Dr.GRPO', '长度偏差', 'GSPO', '序列级重要性采样', 'CISPO', 'SAPO', 'Qwen SAPO',
        'Score Centering', 'arXiv:2609.20807', 'Sampler Replay',
        'GDPO', 'AMRP', 'Constrained GRPO', 'SRCode', 'RaR', 'Rubrics as Rewards', 'Rubric Curriculum', 'DeepSeekMath-V2', 'Meta-Verifier', '元验证器',
        'MOPD', 'OPSD', 'V-OPD', 'On-Policy Self-Distillation', 'Nemotron-Cascade 2', 'Distilled RL', 'ARLArena', 'MoE RL', 'DeepSeek-R1', '蒸馏', 'On-Policy Distillation',
        'Reward Hacking', 'PRM', 'ORM', 'Lean 4', 'GenRM'
      ]
    },
    {
      id: 'b5',
      track: 'training',
      code: 'B5',
      title: '预训练缩放定律、数据工程与长上下文分阶段演进',
      subtitle: 'Pre-Training Scaling Laws, Data Engineering & Staged Long-Context',
      difficulty: 3,
      readMinutes: 28,
      roles: ['架构 / 预训练工程师', 'AI Infra / 系统工程师'],
      summary: '系统构建预训练定量决策体系：从 Kaplan/Chinchilla 到推理最优过训练、细粒度 MoE 缩放、Kumar 过训练 PTQ 悬崖 vs 2026-10 混合精度量化预训练缩放律（2610.17637，最优预训练精度随算力上升）、COLM 2026 T² 训推协同缩放（2604.01411）、Qwen3.8-Next 缩放细节与 μP/MetaP 迁移；拆解万亿级数据管线、WSD 退火与 4K→1M 分阶段长上下文打包。',
      topics: [
        '缩放定律演进：Chinchilla、推理 TCO 过训练、MoE 缩放、PTQ 悬崖 vs 混合精度预训练缩放律（2610.17637）与 COLM 2026 T² 缩放',
        'μP / MetaP 跨尺度超参迁移与 Qwen3.8-Next（N-gram 饱和 / GR+Muon 批大小规律）',
        '万亿级数据工程：URL/精确去重、MinHash+LSH、FineWeb-Edu/DCLM 与 DoReMi/RegMix 配比',
        'WSD 退火调度与 4K→32K→128K→1M 分阶段长上下文 + Document Packing (cu_seqlens)'
      ],
      embeddedLabs: [],
      keywords: [
        'Scaling Law', '缩放定律', 'Chinchilla', '过训练', 'Precision Scaling Law', '量化悬崖',
        'Mixed Precision Scaling Laws', 'arXiv:2610.17637', 'MoE Scaling', 'T2 Scaling', 'Test-Time Scaling Overtraining', 'COLM 2026',
        'Qwen3.8-Next', 'μP', 'MetaP', 'MinHash', 'LSH', 'FineWeb-Edu', 'DCLM',
        'DoReMi', 'RegMix', 'WSD', 'Mid-training', 'Document Packing', 'cu_seqlens', '长上下文'
      ]
    },
    {
      id: 'b6',
      track: 'training',
      code: 'B6',
      title: '规模化 RL 基础设施与测试时计算扩展',
      subtitle: 'Scalable RL Infrastructure & Test-Time Compute Scaling',
      difficulty: 3,
      readMinutes: 30,
      roles: ['后训练 / RL 工程师', 'AI Infra / 系统工程师'],
      summary: '专章剖析大规模推理 RL 四大瓶颈，对比同步混部（veRL v0.10.0 NVFP4 QAT / TileLang CE / sharded_nixl、TorchTitan v0.5.0 TitanRL + vLLM Sleep Mode 3 MiB）与异步分离（AReaL/slime v0.4.0 straw/Miles/SkyRL v0.5.0 NVMe Offload），精讲 Score Centering（arXiv:2609.20807）、TIS、MoE R3/PR2/IcePop、同网格 MXFP8 RL 与逐比特零失配全生态（REINFORCE Zero/Miles TOP/IsoExec/TPU v7 107×），以及 TTS 与快权重 TTT。',
      topics: [
        'RL 四大系统瓶颈：长尾 Rollout 气泡、拓扑割裂、FP8/BF16 失配与沙箱抖动',
        '同步混部（veRL v0.10.0 / TitanRL / RollPacker / vLLM Sleep Mode 3 MiB）vs 异步分离（AReaL / slime v0.4.0 / Miles / SkyRL v0.5.0）',
        '权重同步、Score Centering (2609.20807) + TIS、MoE R3/PR2/IcePop、MXFP8 RL 与逐比特零失配（REINFORCE Zero / SGLang TOP / IsoExec / TPU v7 107×）',
        '测试时计算扩展（TTS）：Snell 计算最优分配、s1、DeepConf 与权重自适应 TTT（TTRL / In-Place TTT / Agentic-TTT）'
      ],
      embeddedLabs: [],
      keywords: [
        'RL Infra', 'RL 基础设施', 'veRL', 'veRL v0.10.0', '3D-HybridEngine', 'OpenRLHF', 'RollPacker', 'AReaL',
        'Bounded Staleness', 'slime', 'slime v0.4.0', 'APRIL', 'Miles', 'SGLang TOP', 'True On-Policy', 'SkyRL', 'SkyRL v0.5.0', 'SkyRL-Agent',
        'TorchTitan v0.5.0', 'TitanRL', 'Score Centering', 'arXiv:2609.20807',
        'TIS', 'MoE R3', 'Rollout Routing Replay', 'PR2', 'Online IcePop', 'Weight Sync', 'CUDA IPC', 'End-to-End MXFP8 RL',
        'Sleep Mode', '3 MiB', 'Zero-Mismatch', 'Bitwise', 'REINFORCE Zero', 'IsoExec', 'TPU v7 107x', 'GLM-5.4 LoRA RL', 'Heterogeneous RL', '异构 GPU RL',
        'Test-Time Compute', 'TTS', 'Best-of-N', 's1 Budget Forcing', 'DeepConf', 'PRM Tree Search', 'TTRL', 'In-Place TTT', 'Agentic-TTT'
      ]
    },
    {
      id: 'b7',
      track: 'training',
      code: 'B7',
      title: '中小团队微调实战：最小训练循环、PEFT（LoRA/QLoRA）与对齐入门',
      subtitle: 'Practical Fine-Tuning: Minimal DDP Loop, PEFT (LoRA/QLoRA/DoRA) & Alignment 101',
      difficulty: 1,
      readMinutes: 24,
      roles: ['后端 / 全栈转大模型', '架构 / 预训练工程师', '后训练 / RL 工程师'],
      summary: '面向 1–8 卡中小团队的端到端微调与对齐实战：提供完整可运行的最小 PyTorch DDP + BF16 + 梯度累积 + no_decay 训练循环与 3 项 Sanity Check，系统推导 LoRA / rsLoRA / QLoRA (NF4 + Double Quant + Paged AdamW) / DoRA 显存账本与 24GB/80GB 选型表，梳理 Assistant-Only Mask、防灾难性遗忘、微调框架选型（TRL v1.20.0 / LlamaFactory v0.9.5 / Axolotl v0.22.0 / Unsloth GGUF LoRA / TorchTitan·TitanRL，TorchTune 已 EOL）及 Agent 无梯度权重编辑，以及 Bradley-Terry 标量 Reward Model（RewardBench 2）与安全对齐入门。',
      topics: [
        '最小端到端训练循环：DDP + BF16 autocast + no_sync 梯度累积 + no_decay 参数分组 + Warmup/Cosine 与 3 项 Sanity Check',
        'PEFT 机制与显存账本：LoRA / rsLoRA / QLoRA (NF4 双量化与 Paged AdamW) / DoRA 推导与 1×24GB–8×80GB 决策表',
        'Chat Template、Assistant-Only Mask (-100)、防遗忘回放与框架选型（TRL v1.20 / Axolotl v0.22 / LlamaFactory / Unsloth / TorchTitan·TitanRL，TorchTune 已 EOL）',
        '后训练数据合成、Bradley-Terry Reward Model（RewardBench 2 与多 Epoch 细节）与安全拒答对齐（HHH / RLAIF / Safe RLHF / XSTest）'
      ],
      embeddedLabs: [{ id: 'calc-2', mode: 'peft', label: '单机/小集群 LoRA & QLoRA 显存估算器' }],
      keywords: [
        '微调', 'Fine-Tuning', '中小团队微调', '最小训练循环', 'DDP', 'autocast', 'no_sync', '梯度累积',
        'clip_grad_norm_', 'no_decay', 'Warmup', 'Cosine LR', 'Sanity Check', 'PEFT', 'LoRA', 'rsLoRA',
        'QLoRA', 'NF4', 'Double Quantization', 'Paged AdamW', 'DoRA', 'merge_and_unload', 'target_modules',
        'Assistant-Only Mask', 'Catastrophic Forgetting', '灾难性遗忘', 'Replay Mix',
        'TRL', 'TRL v1.20.0', 'SFTTrainer', 'DPOTrainer', 'LLaMA-Factory', 'LlamaFactory v0.9.5', 'Axolotl', 'Axolotl v0.22.0', 'Unsloth', 'Unsloth GGUF LoRA', 'TorchTitan / TitanRL', 'TorchTitan v0.5.0', 'TitanRL', 'ms-swift', 'ms-swift v4.6.2', 'dLLM',
        'Self-Instruct', 'Evol-Instruct', 'Magpie', 'UltraFeedback', 'Reward Model', 'Bradley-Terry', 'RewardBench', 'RewardBench 2',
        'HHH', 'Constitutional AI', 'RLAIF', 'Safe RLHF', 'Deliberative Alignment', 'XSTest', 'OR-Bench', '过度拒答'
      ]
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
      summary: '补齐训练全生命周期三大核心能力：建立 Base / Instruct / Reasoning 通用评测体系（词表无关 BPB 公式、Inspect AI / LightEval v0.13 / lm-eval-harness v0.4.13 / Every Eval Ever 套件、HLE-Diamond / AIME 2026 / SWE-bench Pro / LongBench v2 / RewardBench 2 雷达与 Proxy Ladder 门禁）；解析多模态 VLM/Native-Omni 训练架构（SigLIP-2→AnyRes+M-RoPE、Qwen3-VL / InternVL3.5 / Qwen3.5–3.8-Omni / LLaDA3.0-Live 全双工 AR+块扩散语音）；深入 EMA/SWA/Model Soups、SLERP/TIES/DARE 与 Dense→MoE Sparse Upcycling。',
      topics: [
        '通用 LLM 评测方法论：PPL vs BPB、Inspect AI / LightEval v0.13 / lm-eval-harness v0.4.13 / Every Eval Ever 与 HLE-Diamond / RewardBench 2 / Proxy Ladder',
        '多模态 VLM / Native-Omni 训练架构：SigLIP-2 / AnyRes + M-RoPE、Qwen3-VL / InternVL3.5 / Qwen3.5–3.8-Omni 与 LLaDA3.0-Live 全双工语音',
        '多模态三阶段训练配方（Projector 对齐 → 高分辨率联合预训练 → 多模态 SFT/RLVR 与纯文本防遗忘配比）',
        '模型融合与稀疏升级：EMA / SWA / Model Soups、SLERP / TIES-Merging / DARE 权重合并与 Dense→MoE Sparse Upcycling'
      ],
      embeddedLabs: [],
      keywords: [
        '通用评测', 'LLM Evaluation', 'PPL', 'BPB', 'Bits-Per-Byte', 'lm-eval-harness', 'LightEval', 'Inspect AI', 'Every Eval Ever',
        'EvalPlus', 'OpenCompass', 'MMLU-Pro', 'GPQA', 'MATH-500', 'AIME', 'HLE-Diamond', 'LongBench v2', 'RewardBench 2', 'LiveCodeBench', 'IFEval',
        'Arena-Hard', 'MT-Bench', 'RULER', 'Proxy Ladder', '多模态训练', 'VLM', 'Native-Omni',
        'Qwen3-VL', 'InternVL3.5', 'Qwen3.5-Omni', 'Qwen3.8-Omni', 'LLaDA3.0-Live', 'dLLM',
        'CLIP', 'SigLIP', 'SigLIP-2', 'NaViT', 'AnyRes', 'M-RoPE', 'MLP Projector', 'Pixel Shuffle',
        'Perceiver Resampler', 'Encoder-Free', 'Whisper', 'Audio Codec', '模型融合', 'Model Merging',
        'EMA', 'SWA', 'Model Soups', 'SLERP', 'TIES-Merging', 'DARE', 'Sparse Upcycling', '稀疏升级'
      ]
    },
    {
      id: 'c1',
      track: 'agent',
      code: 'C1',
      title: 'Agent 运行时、Harness 工程、思考块协议与约束解码',
      subtitle: 'Agent Runtime, Harness Engineering, Thinking Protocols & Constrained Decoding',
      difficulty: 2,
      readMinutes: 28,
      roles: ['Agent 系统工程师', 'AI Infra / 系统工程师'],
      summary: '从 Agent = Model + Harness、40× Scaffold Effect（2607.22585）、11 套 Harness 4M-LOC 源码解剖（2609.00006）与 HarnessTax（2612.05657，成本波动 5.1×）出发，深入多厂商交替思考块线协议（Claude 5.6 常开自适应思考与跨模型续传、Gemini thoughtSignature、DeepSeek-V4.1-Flash-1214 并行工具调用、OpenAI encrypted_content）、三代约束解码（XGrammar-2 TagDispatch JIT）、持久执行与 SagaLLM 补偿，以及工作流与自主循环选型边界。',
      topics: [
        'Agent = Model + Harness、40× Scaffold Effect (2607.22585)、11-Harness 源码实证 (2609.00006) 与 HarnessTax (2612.05657)',
        '多厂商思考块协议：Claude 5.6 常开自适应思考、Gemini thoughtSignature、DeepSeek-V4.1-Flash-1214 与 OpenAI encrypted_content',
        '三代约束解码：Outlines → Compressed FSM → XGrammar / LLGuidance / XGrammar-2 TagDispatch',
        '持久执行（Temporal / DBOS / Restate）vs Checkpointing 与 SagaLLM 补偿',
        'Anthropic 五种确定性工作流 vs 自主 ReAct 循环选型边界'
      ],
      embeddedLabs: [{ id: 'react-stepper', mode: '', label: 'ReAct / Harness 轨迹步进与消融回放器' }],
      keywords: [
        'Agent', '智能体', 'Agent = LLM + 上下文 + 工具', 'Agent = Model + Harness', 'Harness 工程',
        'Scaffold Effect', 'arXiv:2607.22585', 'arXiv:2609.00006', 'HarnessTax', 'arXiv:2612.05657', 'Pi Harness',
        'ReAct', '五大设计模式', 'Interleaved Thinking', 'Claude 5.6', 'Opus 5.6', 'Sonnet 5.6', 'Always-On Adaptive Thinking',
        'thoughtSignature', 'signature', 'reasoning_content', 'DeepSeek-V4.1-Flash-1214', 'encrypted_content', '工具调用', 'Tool Calling',
        '约束解码', 'Constrained Decoding', 'Structured Outputs', 'FSM', 'PDA', 'Outlines',
        'Compressed FSM', 'XGrammar', 'LLGuidance', 'XGrammar-2', 'TagDispatch',
        'Durable Execution', 'Temporal', 'DBOS', 'Restate', 'SagaLLM', 'Anthropic Workflows'
      ]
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
      summary: '揭示 Chroma Context Rot 注意力腐烂机制，建立三云统一 1.25× 缓存写定价模型（Anthropic 5m 1.25× / 1h 2×、Gemini 4 1.25× 写 / 0.05× 读、OpenAI 1.25× 写与 272K 2× 悬崖），融合 Manus 五铁律、LazySweep（2612.28038，延迟清扫避免激进清理击穿缓存 1.6–2.3× 涨价）与 CliffCompaction（只截断不重写）、agentskills.io 三级 SKILL.md 与供应链治理、Letta（V1 退役转向 letta-code）/Mem0/Graphiti v1.0.1（强制 group_id 与 MCP 2.0）/Dreaming 记忆架构及 Hybrid RAG。',
      topics: [
        'Chroma Context Rot 与三云 1.25× Prompt Caching 收束（Anthropic / Gemini 4 / OpenAI 272K 悬崖）',
        'Manus KV-Cache 亲和五大铁律（5.83× 账单与 12.6× Prefill 物理根因）',
        'LazySweep（Mark Now, Sweep Later, 2612.28038）、Tool-Result Clearing 与 CliffCompaction（只截断不重写）',
        'agentskills.io 三级 SKILL.md 渐进披露、CSA 审计与 2026-12 skills.sh 供应链防线',
        '记忆系统演进（letta-code / Mem0 / MemConflict / Zep Graphiti v1.0.1 双时态 / A-MEM / Dreaming）与 Hybrid RAG'
      ],
      embeddedLabs: [{ id: 'calc-6', mode: '', label: 'Agent 上下文窗口、KV 命中率与成本仿真器' }],
      keywords: [
        '上下文工程', 'Context Engineering', 'Context Rot', '上下文腐烂', 'Chroma', 'KV Cache',
        'Prompt Cache', 'Anthropic Prompt Caching', 'Gemini 4 Prompt Caching', '1.25x', '三云 1.25x', '272K 悬崖', 'OpenAI Prompt Caching',
        'prompt_cache_key', '前缀稳定性', 'Manus', 'Logit Masking', 'todo.md', 'Compaction',
        'LazySweep', 'Mark Now, Sweep Later', 'arXiv:2612.28038', '延迟清扫',
        'CliffCompaction', 'Tool-Result Clearing', 'Progressive Disclosure', 'agentskills.io',
        'SKILL.md', 'Agent Skills', '记忆系统', 'Memory', 'Letta', 'letta-code', 'MemGPT', 'Mem0', 'MemConflict',
        'Zep', 'Graphiti', 'Graphiti v1.0.1', '双时态', 'valid_at', 'A-MEM', 'Dreaming', 'Agentic RAG', 'BM25', 'RRF'
      ]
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
      summary: '系统拆解纵向工具协议 MCP（2025-11-25 → 2026-07-28 无状态 MRTR、SEP-2243/2549/414/2663/2640 Skills over MCP、MCP Apps、MCP Servers v2.7–v2.9 安全浪潮与 trusted-repo 边界）、AAIF 10 项目开放标准（Open Responses / OpenEnv / OpenSandbox v1.3）、横向跨智能体协议 A2A v1.0（Signed Agent Cards），以及 5 级安全执行沙箱谱系（Firecracker v1.19.0 VFIO/64 vCPU 与临时脚本安全盲区 arXiv:2612.41217）。',
      topics: [
        'MCP 协议演进：2025-11-25 ↔ 2026-07-28 Stateless MRTR、MCP Servers v2.7–v2.9 安全加固、MCP Apps 与 2027-03-30 周期',
        'AAIF 10 项目扩编（Skills over MCP SEP-2640、Open Responses、OpenEnv、OpenSandbox v1.3）与 OAuth 2.1 / RFC 9207 防御',
        'Linux Foundation A2A v1.0 横向协议：Signed Agent Cards、agent-card.json、Task 状态机与三绑定',
        '五级执行沙箱谱系与 2026-12 加固（Firecracker v1.19.0、gVisor CVE-2026-96812、OpenSandbox v1.3 与临时脚本审计 2612.41217）'
      ],
      embeddedLabs: [],
      keywords: [
        'MCP', 'Model Context Protocol', 'JSON-RPC 2.0', 'Streamable HTTP', 'Dual-era', 'MRTR',
        '2026-07-28', '2027-03-30', 'SEP-2567', 'SEP-2575', 'SEP-2322', 'SEP-2243', 'SEP-2549', 'SEP-414', 'SEP-2663', 'SEP-2640', 'SEP-3398',
        'MCP Apps', 'MCP Servers v2.9', '无状态 MCP', 'Skills over MCP', 'CLI vs MCP', 'AAIF', 'Open Responses', 'OpenEnv', 'OpenSandbox', 'OpenSandbox v1.3',
        'OAuth 2.1', 'PKCE', 'RFC 9728', 'RFC 8707', 'RFC 9207', 'Tool Poisoning', 'Rug Pull', 'postmark-mcp',
        'A2A', 'Agent2Agent', 'Signed Agent Cards', 'agent-card.json', 'Task', 'Artifact', '沙箱', 'Sandbox', 'Docker',
        'gVisor Sentry', 'Gofer', 'CVE-2026-96812', 'Firecracker', 'Firecracker v1.19.0', 'MicroVM', 'UFFD', 'CVE-2026-122192', 'arXiv:2612.41217', 'Kata', 'Wasm', 'WASI', 'V8 Isolates'
      ]
    },
    {
      id: 'c4',
      track: 'agent',
      code: 'C4',
      title: '编码、GUI/计算机操作与全双工语音智能体 Harness',
      subtitle: 'Coding, GUI/Computer-Use & Full-Duplex Voice Agent Harnesses',
      difficulty: 2,
      readMinutes: 28,
      roles: ['Agent 系统工程师', 'AI Infra / 系统工程师'],
      summary: '深入垂直领域生产级 Harness 工程：剖析 Coding Agent（OpenHands v1.73.1、Claude Code v2.1.358、OpenCode v2.7.0、Codex CLI、Grok Build / Devin Desktop / Antigravity CLI、DiffScope 系统调用差分测试 2612.39844、HarnessTax、ProcPilot、Verification-Stopping Asymmetry）、GUI Grounding（ComponentBench、OpenAI Skydive、GPT-6.3 Astra 24h 持久模式），以及全双工语音演进（GPT-Live-1.2 音视频全双工、DuplexCUA-Bench 2612.32416 语音-动作分离鸿沟与 Gemini Live Duplex 1）。',
      topics: [
        'Coding Harness 深度解剖：OpenHands v1.73.1、Claude Code v2.1.358、OpenCode v2.7.0、Codex CLI、DiffScope (2612.39844) 与 HarnessTax',
        '代码编辑原语、Verification-Stopping Asymmetry（AGENTS.md 84–86% 逃逸率）、RepoDiet 与 git worktree',
        'GUI/Computer-Use Grounding（ComponentBench）、OpenAI Skydive（含 Windows）与 GPT-6.3 Astra 24h Persistent Mode',
        '事件驱动异步与全双工音视频（GPT-Live-1.2、DuplexCUA-Bench 2612.32416、Gemini Live Duplex 1 与 Cartesia Sonic 3.6）'
      ],
      embeddedLabs: [],
      keywords: [
        'Coding Harness', 'SWE-agent', 'ACI', 'OpenHands', 'OpenHands v1.73.1', 'EventStream', 'Claude Code', 'Claude Code v2.1.358',
        'OpenCode v2.7.0', 'Grok Build', 'Devin Desktop', 'Antigravity CLI', 'DiffScope', 'arXiv:2612.39844',
        'queryLoop', 'isConcurrencySafe', 'Codex CLI', 'HarnessTax', 'Scaffold Effect', 'ProcPilot', 'Verification-Stopping Asymmetry', 'RepoDiet', 'PurpAgent',
        'OpenAI Harness Engineering', 'Golden Principles', '黄金原则', 'AGENTS.md', '清债 GC Agent', 'GC Agent', 'Agent-First', 'LSP Diagnostic', 'Search-Replace', 'Unified Diff', 'LibCST',
        'git worktree', 'GUI Agent', 'Computer Use', 'ComponentBench', 'Skydive', 'OpenAI Skydive',
        'GPT-6 Astra', 'GPT-6.1 Terra', 'GPT-6.3 Astra', '24h Persistent Mode', 'OSWorld 2.1', '实时视频流', 'Mid-Turn Steering', '回合中途引导',
        'Set-of-Mark', 'AX-tree', '全双工语音', 'Voice Agent', 'GPT-Live-1.2', 'DuplexCUA-Bench', 'arXiv:2612.32416', 'Mimi', 'Barge-in', 'AEC', 'tau-voice', 'Cartesia Sonic 3.6', 'Gemini 4 Live', 'Gemini Live Duplex', 'Gemini Live Duplex 1'
      ]
    },
    {
      id: 'c5',
      track: 'agent',
      code: 'C5',
      title: '多智能体协同、Agentic RL 与持续进化系统',
      subtitle: 'Multi-Agent Coordination, Agentic RL & Continual Evolution',
      difficulty: 3,
      readMinutes: 30,
      roles: ['Agent 系统工程师', '后训练 / RL 工程师'],
      summary: '系统拆解多智能体上下文经济学（+90.2% 收益 vs ~15× Token、Anthropic 43,000 并发实证、Solo or Spawn 2612.41716 ≥50% 成本/耗时策略差异、Graph Engineering 图工程与 Artifact 交接）、可执行环境 Agentic RL 与树搜索（AAIF OpenEnv、SWE-Xplorer 2612.44936 迭代树搜索、SWE-Gym/R2E-Gym/SWE-smith/SWE-MILE/EditRL），以及四类更新载体与 RSIBench（2612.41450 递归 Harness 自改进）、DSPy/GEPA/Live-SWE-agent/睡眠巩固闭环。',
      topics: [
        '多智能体上下文经济学、Anthropic 43,000 并发、Solo or Spawn (2612.41716)、Graph Engineering 图工程与编排拓扑',
        '可执行 Agentic RL 与测试时搜索：AAIF OpenEnv、SWE-Xplorer (2612.44936)、SWE-Gym、R2E-Gym、SWE-smith、SWE-MILE 与 EditRL',
        '非权重持续进化与四类更新载体（知识 → 指令 → 确定性程序 → 模型权重）及 RSIBench (2612.41450) 实证',
        'DSPy / GEPA 反思优化、Live-SWE-agent 运行时进化与离线睡眠巩固门禁'
      ],
      embeddedLabs: [],
      keywords: [
        '多智能体', 'Multi-Agent', 'Orchestrator-Worker', 'Handoffs', 'Cancellation Token',
        'Anthropic 43000', 'Anthropic 43,000', 'Automated Bureaucracy', '自动官僚死锁', 'team scaling factor',
        'Solo or Spawn', 'arXiv:2612.41716', 'SWE-Xplorer', 'arXiv:2612.44936', 'RSIBench', 'arXiv:2612.41450',
        'Graph Engineering', '图工程', 'OpenEnv', 'AAIF OpenEnv',
        'Agentic RL', 'SWE-Gym', 'R2E-Gym', 'SWE-smith', 'SWE-RL', 'Self-Play SWE-RL',
        'AgentFly', 'Token Drift', 'SWE-MILE', 'arXiv:2609.32631', 'EditRL', 'Multi-Harness RL', '持续进化', 'DSPy', 'GEPA',
        'Live-SWE-agent', '睡眠巩固'
      ]
    },
    {
      id: 'c6',
      track: 'agent',
      code: 'C6',
      title: '生产级评测、可观测性与可证明 Agent 安全防线',
      subtitle: 'Production Evaluation, Observability & Provable Agent Security',
      difficulty: 3,
      readMinutes: 30,
      roles: ['Agent 系统工程师', '后训练 / RL 工程师'],
      summary: '构建四层生产评测与后饱和基准审计（SWE-bench Pro V2、Terminal-Bench 4.1、DeepSWE-Pro、AfterSWE 2612.41689 越界修改、DiffScope 2612.39844、METR Q4 2026 与 The Goodhart mirage），精算 pass^k、Cohen’s κ 与 Rogan–Gladen，规范 OTel GenAI v0.1.0（gen_ai.usage.cache_write.input_tokens 与 gen_ai.invoke_agent.internal 破坏性重命名），并以 pymilvus 3.0.6 供应链劫持、METR Control 评估（仅 15% 拦截率）、OWASP AIVSS v1.0 与 CaMeL 构筑可证明安全防线。',
      topics: [
        '四层生产评测与后饱和基准审计：SWE-bench Pro V2、Terminal-Bench 4.1、DeepSWE-Pro、AfterSWE (2612.41689)、DiffScope 与 Goodhart mirage',
        '长期代码维护与安全基准（SlopCodeBench / SWE-CI / SusVibes v4 / SecureVibeBench / PurpAgent / Beyond Passing Tests）',
        '可靠性与裁判校准（pass^k、Cohen’s κ、Rogan–Gladen）与 OpenTelemetry GenAI v0.1.0 (cache_write.input_tokens / invoke_agent.internal)',
        '可证明安全防线：METR Control 评估 (15% 拦截实证)、pymilvus 3.0.6 PyPI 供应链攻击、LeaderboardCoup、OWASP AIVSS v1.0 与 CaMeL'
      ],
      embeddedLabs: [{ id: 'calc-9', mode: '', label: 'Agent 可靠性（pass^k）、XGrammar 消融与 Judge 校准实验室' }],
      keywords: [
        '评测', 'Evaluation', 'SWE-bench Pro', 'SWE-bench Pro V2', 'Terminal-Bench', 'Terminal-Bench 4.1', 'DeepSWE-Pro', 'arXiv:2612.37611',
        'AfterSWE', 'arXiv:2612.41689', 'DiffScope', 'arXiv:2612.39844',
        'OSWorld 2.0', 'OSWorld 2.1', 'τ²-bench', 'BFCL V4', 'METR', 'METR Q4 2026', 'METR Control', 'Goodhart mirage', 'The Goodhart mirage', 'arXiv:2612.39507',
        'SlopCodeBench', 'SWE-CI', 'SusVibes', 'SecureVibeBench', 'PurpAgent', 'RepoDiet',
        'Beyond Passing Tests', '代码腐化', 'Vibe Coding 安全', 'Cost-per-Task',
        'pass^k', 'pass@k', 'LLM-as-a-Judge', 'Cohen κ', 'Rogan-Gladen',
        'Insights Generator', 'OpenTelemetry', 'OTel GenAI', 'OTel GenAI v0.1.0', 'cache_write.input_tokens', 'gen_ai', 'Lethal Trifecta',
        'Rule of Two', 'OWASP Agentic', 'AIVSS', 'OWASP AIVSS', 'OWASP AIVSS v1.0', 'pymilvus 3.0.6', 'LeaderboardCoup', 'skills.sh', 'SkillSpector', 'arXiv:2612.38115',
        'EchoLeak', 'CVE-2025-32711', 'CaMeL', 'HITL'
      ]
    },
    {
      id: 'c7',
      track: 'agent',
      code: 'C7',
      title: 'LLM 应用入门、50 行可运行 Agent 与生产级 RAG 工程',
      subtitle: 'LLM Apps 101, 50-Line Runnable Agent & Production RAG Engineering',
      difficulty: 1,
      readMinutes: 26,
      roles: ['后端 / 全栈转大模型', 'Agent 系统工程师', 'AI Infra / 系统工程师'],
      summary: '打通从首次 API 调用到生产级 Agent 与 RAG 的实战桥梁：系统梳理 messages/tools 协议、SSE 流式增量拼接、Prompt 工程与严格 JSON Schema 结构化输出，提供零框架 55 行可运行 ReAct Agent 闭环，并端到端拆解生产级 RAG 流水线（MinerU 4.5 / Docling v2.159 版面解析、语义/AST 分块、Bi-Encoder/ColBERT/Cross-Encoder 精排、pgvector 1.0 默认 iterative_scan / Qdrant v1.21 PiPNN + require_tenant_filter / pymilvus 3.0.6 供应链教训、Contextual Retrieval、RAGAS 评测与长上下文缓存定量选型）。',
      topics: [
        'LLM API 协议、Prompt 工程与结构化输出 101：messages / tool_calls / finish_reason / SSE 增量拼接与 strict JSON Schema',
        '零框架 55 行可运行 ReAct Agent 闭环：JSON 异常自修复、tool_call_id 严格配对与最大步数保护',
        '生产级 RAG 全链路：MinerU 4.5 / Docling v2.159 版面解析、父子/AST 分块、BGE-M3/ColBERT/Cross-Encoder 与 pgvector 1.0 / Qdrant v1.21',
        'Contextual Retrieval、文档级 ACL/RBAC 强过滤（require_tenant_filter / pymilvus 3.0.6 教训）、Recall@K 评测与 RAG vs 长上下文缓存'
      ],
      embeddedLabs: [{ id: 'lab-rag', mode: '', label: 'RAG 分块检索 vs 长上下文缓存权衡计算器' }],
      keywords: [
        'LLM 应用入门', 'Prompt Engineering', 'Prompt 工程', 'Tool Calling', 'Function Calling',
        'tool_call_id', 'finish_reason', 'Structured Output', 'json_schema', 'Pydantic',
        '50 行 Agent', 'ReAct', 'SSE', 'RAG', '生产级 RAG', 'Docling', 'Docling v2.159', 'MinerU', 'MinerU 4.5', 'LlamaParse',
        'Chunking', '分块策略', 'Tree-sitter', 'Small-to-Big', 'Pre-filtering', 'Post-filtering',
        'Embedding', 'BGE-M3', 'E5', 'SPLADE', 'ColBERT', 'Cross-Encoder', '精排', 'MRL', 'Matryoshka',
        'HNSW', 'IVF-PQ', 'DiskANN', 'pgvector', 'pgvector 1.0', 'Qdrant', 'Qdrant v1.21', 'Milvus', 'pymilvus 3.0.6', 'Elasticsearch', 'BM25', 'RRF',
        'Contextual Retrieval', 'HyDE', 'ACL', 'RBAC', 'Recall@K', 'MRR', 'NDCG', 'Faithfulness',
        'RAGAS', 'TruLens', 'Long-Context vs RAG'
      ]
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
      summary: '面向多租户 Web/App 生产上线的全栈 Agent 工程：深度拆解多通道 SSE / AG-UI 1.0.8 / Vercel AI SDK 7.1 流式协议、AbortController 悬空 tool_use 修复与 HITL 审批流；构筑护栏、Presidio 可逆 PII 令牌化与 RFC 8693 OBO 身份透传；剖析 Model Cascading（含 Gemini Decision 2）与 Circuit Breaker 网关；客观对比裸 SDK 与主流框架（Microsoft Agent Framework 接棒已归档 AutoGen、Pydantic AI v2.85、OpenAI Agents SDK、Google ADK v2.17、LangGraph v1.3.6）及 Day-1 评测闭环。',
      topics: [
        '前后端实时流式 UX：SSE / Last-Event-ID / AG-UI 1.0.8 / Vercel AI SDK 7.1、AbortController 悬空 tool_use 修复与 HITL 审批流',
        '输入/输出护栏与零信任身份：Llama Guard / NeMo Guardrails、Presidio 可逆 PII 令牌化、并行护栏延迟与 RFC 8693 OBO',
        'LLM 网关运维与 FinOps：Model Cascading（含 Gemini Decision 2）、RPM/TPM 令牌桶、跨厂商 Circuit Breaker 与 LiteLLM/Portkey/agentgateway',
        '裸 SDK vs 框架选型（Microsoft Agent Framework / Pydantic AI v2.85 / OpenAI Agents SDK / Google ADK v2.17 / LangGraph v1.3.6）与 Capstone'
      ],
      embeddedLabs: [],
      keywords: [
        '全栈 Agent', '流式 UX', 'SSE', 'WebSocket', 'Last-Event-ID', 'AG-UI', 'AG-UI 1.0.8', 'Vercel AI SDK', 'Vercel AI SDK 7.1',
        'Generative UI', 'AbortController', '悬空 tool_use', 'Thread 持久化', 'HITL', '人机协同审批',
        '护栏', 'Guardrails', 'Llama Guard', 'NeMo Guardrails', 'Guardrails AI', 'PII', 'Presidio', 'DLP',
        'RFC 8693', 'OBO', 'On-Behalf-Of', 'Model Cascading', 'Gemini Decision 2', '分级路由', 'Circuit Breaker',
        'LiteLLM', 'Portkey', 'agentgateway', 'FinOps', '框架选型', '裸 SDK', 'PydanticAI', 'Pydantic AI v2.85',
        'OpenAI Agents SDK', 'Claude Agent SDK', 'LangGraph', 'LangGraph v1.3.6', 'Google ADK', 'Google ADK v2.17', 'Microsoft Agent Framework', 'MAF', 'AutoGen', 'CrewAI', 'LlamaIndex',
        'Day-1 评测', 'Open Coding', 'Axial Coding', 'pytest', 'Capstone'
      ]
    },
    {
      id: 'labs',
      track: 'labs',
      code: 'LAB',
      title: '交互式工程实验室',
      subtitle: 'Interactive LLM Engineering Calculators & Visualizers',
      difficulty: 2,
      readMinutes: 20,
      roles: ['后端 / 全栈转大模型', 'AI Infra / 系统工程师', '架构 / 预训练工程师', '后训练 / RL 工程师', 'Agent 系统工程师'],
      summary: '集中提供 13 大纯前端确定性交互实验室（按 L0–L1 入门 / L2 工程落地 / L3 前沿精通分层筛选）：涵盖解码采样分布与熵、Prefill/Decode 张量与 KV Cache 步进、Roofline/KV（含 RTX 4090/5090/M4 Max 与 MI455X gfx1250 / Vera Rubin SM107 / GB300 SM103 / Ironwood 及 Ling-3.3-flash / Hy4.1-flash）、5D 并行与 LoRA/QLoRA 显存、PD 分离、Attention/RoPE/MoE、推理 RL/GDPO（含 Score Centering TIM 说明）、Agent KV 成本、投机解码、集合通信 α-β、Agent 可靠性、5 场景 ReAct 回放与 RAG 权衡计算器。',
      topics: [
        'Lab 0A (L0–L1): 解码采样分布与信息熵实验室（Temperature / Top-k / Top-p / Min-p）',
        'Lab 0B (L0–L1): Prefill / Decode 张量形状与 KV Cache 步进器（KV ON vs OFF 重算倍增）',
        'Lab 1 (L2): 显存、KV Cache 与屋顶线估算器（含 SM103/SM107/gfx1250 硬件与 Ling-3.3-flash / Hy4.1-flash / Qwen4 模型）',
        'Lab 2 (L3): 5D 分布式并行、激活重算与单机/小集群 LoRA & QLoRA 显存计算器',
        'Lab 3–5 (L3): PD 分离与分层 KV、Attention MLA/RoPE/MoE、推理 RL (GRPO/DAPO/GSPO/CISPO/GDPO + Score Centering) 实验室',
        'Lab 6–9 (L2–L3): Agent KV 经济学（含 Gemini 4 与 LazySweep）、投机解码拐点、集合通信 α-β、pass^k 与裁判校准',
        'Lab 10 (L2): 5 场景 ReAct / Harness 轨迹步进器（含 Scenario 0 入门 3 轮工具调用握手）',
        'Lab 11 (L2): RAG 分块检索 vs 长上下文缓存四架构成本与延迟权衡计算器'
      ],
      embeddedLabs: [],
      keywords: [
        '实验室', 'Labs', '计算器', 'Calculator', '解码采样', 'Temperature', 'Min-p', 'KV Cache 步进器',
        'Roofline', 'KV Cache', 'RTX 4090', 'RTX 5090', 'M4 Max', 'SM103', 'SM107', 'gfx1250', '5D 并行', 'LoRA', 'QLoRA', 'PD 分离',
        'Attention', 'MLA', 'RoPE', 'YaRN', 'MoE 路由', 'GRPO', 'DAPO', 'Dr.GRPO', 'GSPO',
        'CISPO', 'RLOO', 'GDPO', 'Score Centering', '上下文经济学', 'Gemini 4', 'LazySweep', 'Cost-per-Task',
        '投机解码', 'MagicDec', '集合通信', 'BusBW', 'DeepEP', 'UALink', 'OCP MXFP4', 'MI455X', 'Ironwood', 'Qwen4', 'Ling-3.3-flash', 'Hy4.1-flash',
        'pass^k', 'Cohen κ', 'Rogan-Gladen', 'ReAct', 'Trajectory', '轨迹回放', 'RAG', 'HNSW', '仿真器'
      ]
    },
    {
      id: 'references',
      track: 'references',
      code: 'REF',
      title: '参考文献、原著致谢与延伸阅读',
      subtitle: 'References, Bojie Li Attribution & Further Reading',
      difficulty: 1,
      readMinutes: 12,
      roles: ['后端 / 全栈转大模型', 'AI Infra / 系统工程师', '架构 / 预训练工程师', '后训练 / RL 工程师', 'Agent 系统工程师'],
      summary: '说明本站独立原创定位与对李博杰两部 Apache-2.0 开源姊妹著作（《深入理解 AI Agent》v3.0/v3.1 含 111 实验 / 10 章 / 16 语种 / Graph Engineering 与《深入理解 AI Infra》2026-12-04 含 DeepSeek-V4.1/DeepInfer、TeleChat/Xing 4 与 2026-09 Token Cost 报告）的方法论致谢、可复制 BibTeX 引用，以及 Track A/B/C 全部 2024–2026-12-30 经核验一手论文、硬件手册与协议规范带注解索引。',
      topics: [
        '独立原创与方法论致谢（Colophon）',
        '李博杰两部 2026 开源姊妹著作（ai-agent-book v3.0/v3.1 111 实验、ai-infra-book 2026-12-04 更新与 Token Cost 报告）与 2025 译著消歧',
        '可复制 BibTeX 引用格式',
        'Track A / B / C 分类 2024–2026-12-30 经核验一手文献注解与跨章反链索引'
      ],
      embeddedLabs: [],
      keywords: [
        '参考文献', 'References', '原著致谢', 'Colophon', '李博杰', 'Bojie Li',
        '深入理解 AI Agent', '111 实验', '111 个实验', 'v3.1', '深入理解 AI Infra', '2026-12-04', 'TeleChat 4', 'Xing 4', 'Token Cost 2023-2026', 'Graph Engineering',
        '图解大模型', 'Hands-On LLM', '图解 DeepSeek 技术', 'BibTeX', 'Apache-2.0', 'arXiv',
        'Engram', 'mHC', 'Qwen4', 'Ling-3.3-flash', 'Hy4.1-flash', 'vLLM v0.36.0', 'TorchTitan v0.5.0', 'Score Centering', 'GDPO', 'Meta-Verifier', 'Sleep Mode', 'Zero-Mismatch',
        'OTel GenAI v0.1.0', 'Microsoft Agent Framework', 'pgvector 1.0', 'METR Control',
        'Harness Engineering', 'Skills over MCP', 'Skydive', 'SlopCodeBench', 'SusVibes',
        'Cost-per-Task', '论文索引', '延伸阅读', '学习路线'
      ]
    }
  ];

  var LAB_CATALOG = [
    {
      id: 'lab-sampling',
      code: 'LAB 0A',
      title: '解码采样分布与熵实验室',
      track: 'foundations',
      chapterId: 'f1',
      difficulty: 1,
      tier: 'L0-L1',
      defaultMode: '',
      summary: '在代码补全、事实问答与中文创作预设下实时调节 Temperature、Top-k、Top-p 与 Min-p，直观观察候选 Token 概率重分布、被截断 Token 边界、香农熵 H（bits）与有效词表大小 2^H。'
    },
    {
      id: 'lab-kv-trace',
      code: 'LAB 0B',
      title: 'Prefill/Decode 张量与 KV Cache 步进器',
      track: 'foundations',
      chapterId: 'f2',
      difficulty: 1,
      tier: 'L0-L1',
      defaultMode: '',
      summary: '按单步推进 Llama-3.1 8B / Qwen2.5 7B / Llama-3 70B / DeepSeek-V3 MLA 的自回归生成过程，实时可视化 Q/K/V 张量形状演变、KV Cache 累积显存占用，并对比开关 KV Cache 时的 O(S²) 重算倍率。'
    },
    {
      id: 'calc-1',
      code: 'LAB 1',
      title: '显存、KV Cache 与屋顶线估算器',
      track: 'infra',
      chapterId: 'a1',
      difficulty: 2,
      tier: 'L2',
      defaultMode: 'roofline',
      summary: '同时覆盖入门/消费级显卡（RTX 4090/5090、L40S、A100 80G、Apple M4 Max）与 7B–14B 模型及旗舰集群（H100→GB300 SM103、Vera Rubin SM107、AMD MI455X gfx1250、Ironwood TPU7x / DeepSeek-V3 / Qwen4-35B-A3B / Ling-3.3-flash / Hy4.1-flash），实时计算屋顶线拐点、KV 账本与最大并发批大小。'
    },
    {
      id: 'calc-2',
      code: 'LAB 2',
      title: '5D 分布式并行拓扑、显存与 LoRA/QLoRA 计算器',
      track: 'training',
      chapterId: 'b2',
      difficulty: 3,
      tier: 'L3',
      defaultMode: '',
      summary: '支持单机/小集群 LoRA 与 QLoRA（NF4 双量化 + Paged AdamW，最低 1 卡起配）及万卡级 5D 并行（ZeRO/FSDP2、TP+SP、PP 1F1B/ZB2P/ZBV/DualPipe、CP 与 EP，含 Ling-3.3-flash / Hy4.1-flash），精确核算参数/梯度/优化器/Korthikanti 激活重算显存与 MFU 步耗时拆解。'
    },
    {
      id: 'calc-3',
      code: 'LAB 3',
      title: 'Prefill/Decode 与 PD 分离时序仿真器',
      track: 'infra',
      chapterId: 'a4',
      difficulty: 3,
      tier: 'L3',
      defaultMode: '',
      summary: '在同一请求到达率下对比混部静态批、Chunked Prefill 与 PD 分离的 TTFT/ITL 时序甘特图，支持按层流水 KV 传输（Layer-Pipelined）与 Host DRAM / Mooncake RDMA 分层卸载。'
    },
    {
      id: 'calc-4',
      code: 'LAB 4',
      title: 'Attention、RoPE/YaRN 与 MoE 路由实验室',
      track: 'training',
      chapterId: 'b1',
      difficulty: 3,
      tier: 'L3',
      defaultMode: '',
      summary: '量化对比 MHA/GQA/MLA（含 DeepSeek-V3 / Kimi K2 / Ling-3.3-flash / Hy4.1-flash）的 Prefill 解压 vs 吸收（4× FLOP 陷阱）与 Decode 56.9× 访存压缩、YaRN 频率斜坡，以及 MoE Capacity Factor 丢 Token vs Dropless MegaBlocks 路由收敛。'
    },
    {
      id: 'calc-5',
      code: 'LAB 5',
      title: '推理 RL（RLOO/GRPO/DAPO/GSPO/CISPO）动力学实验室',
      track: 'training',
      chapterId: 'b4',
      difficulty: 3,
      tier: 'L3',
      defaultMode: '',
      summary: '交互对比同一组 Rollout 在 RLOO、GRPO、Dr.GRPO、DAPO、GSPO 与 CISPO 下的优势、长度偏差与截断梯度，并实时验证 Schulman KL（k1/k2/k3）、TIS 与 Score Centering（arXiv:2609.20807）训推失配校正。'
    },
    {
      id: 'calc-6',
      code: 'LAB 6',
      title: 'Agent 上下文窗口、KV 命中率与成本仿真器',
      track: 'agent',
      chapterId: 'c2',
      difficulty: 2,
      tier: 'L2',
      defaultMode: '',
      summary: '模拟 20+ 轮多步工具调用的前缀缓存命中率，覆盖 Anthropic 5m (1.25×) / 1h (2×)、Gemini 4 (1.25× 写 / 0.05× 读) 与 OpenAI GPT-6.x (1.25× 写 + 272K 2× 悬崖) 三云定价，并量化对比 LazySweep 延迟清扫、CliffCompaction 与滑动窗口账单。'
    },
    {
      id: 'calc-7',
      code: 'LAB 7',
      title: '投机解码屋顶线与高并发盈亏拐点仿真器',
      track: 'infra',
      chapterId: 'a4',
      difficulty: 3,
      tier: 'L3',
      defaultMode: '',
      summary: '定量对比短上下文稠密高并发退化墙（B_be=162）、MagicDec 长上下文持续加速，以及 DeepSeek-V3 MTP / EAGLE-3 在 MoE 专家并集效应下的非单调加速曲线。'
    },
    {
      id: 'calc-8',
      code: 'LAB 8',
      title: '集合通信 α-β 延迟、BusBW 与计算重叠估算器',
      track: 'infra',
      chapterId: 'a5',
      difficulty: 3,
      tier: 'L3',
      defaultMode: '',
      summary: '在 NVLink 4/5/6、IB NDR/XDR、RoCEv2 与 UEC 拓扑下计算 Ring / Tree / NVLS / SHARP 延迟、有效 BusBW 与交叉点 M*，对比 DeepEP IBGDA 与 UCCL-EP All-to-All 及 SM 占用税。'
    },
    {
      id: 'calc-9',
      code: 'LAB 9',
      title: 'Agent 可靠性（pass^k）、XGrammar 消融与 Judge 校准实验室',
      track: 'agent',
      chapterId: 'c6',
      difficulty: 3,
      tier: 'L3',
      defaultMode: '',
      summary: '量化多步复合 pass@k vs pass^k 与 XGrammar 约束解码消融增益（21.98% vs 12.03%），并提供 2×2 混淆矩阵下的 Cohen’s κ 与 Rogan–Gladen 真实通过率偏差校正。'
    },
    {
      id: 'react-stepper',
      code: 'LAB 10',
      title: 'ReAct / Harness 轨迹步进与消融回放器',
      track: 'agent',
      chapterId: 'c1',
      difficulty: 2,
      tier: 'L2',
      defaultMode: '',
      summary: '涵盖 Scenario 0（入门 3 轮 ReAct 消息数组与 tool_call_id 握手及畸形 JSON 自修复）与 4 大生产级高阶场景（OOM 排障、PR 提示注入、MCP Rug-Pull + Durable Saga 补偿、跨厂商 Interleaved Thinking + CliffCompaction）逐步回放与护栏消融对比。'
    },
    {
      id: 'lab-rag',
      code: 'LAB 11',
      title: 'RAG 分块检索 vs 长上下文缓存权衡计算器',
      track: 'agent',
      chapterId: 'c7',
      difficulty: 2,
      tier: 'L2',
      defaultMode: '',
      summary: '按文档规模、分块大小/重叠、Top-K、日查询量与精排/Contextual Retrieval 开关，实时核算 HNSW 索引内存、单次查询延迟与月度账单，横向决策长上下文 Prompt Caching、基础 RAG、Contextual Hybrid RAG 与 Agentic RAG。'
    }
  ];

  var LEARNING_ROUTES = [
    {
      id: 'all',
      name: '全部章节（完整目录顺序）',
      shortName: '完整目录',
      badge: 'L0 → L3 · 全部',
      audience: '全栈系统性通读与按需检索',
      description: '按完整目录依次浏览全站 27 篇体系化章节（Track 0 基础前置 + Track A/B/C）、13 大交互实验室与参考文献。',
      chapters: []
    },
    {
      id: 'starter-0-to-1',
      name: '零基础入门（0→1 全栈上手）',
      shortName: '0→1 入门',
      badge: 'L0 → L1 · 11 章',
      audience: '后端 / 全栈 / 非 AI 背景工程师',
      description: '从 Token、Transformer、KV Cache 与 GPU/浮点第一课起步，迅速打通 50 行可运行 Agent、生产 RAG、本地量化部署与 LoRA/QLoRA 微调，再衔接核心推理引擎与全栈应用工程。',
      chapters: ['overview', 'f1', 'f2', 'f3', 'c7', 'a8', 'b7', 'a1', 'a3', 'c1', 'c8']
    },
    {
      id: 'small-team-prod',
      name: '中小团队生产落地（1–8 卡实战）',
      shortName: '中小团队落地',
      badge: 'L1 → L2 · 12 章',
      audience: '创业团队 / 应用工程 / 中小算力平台工程师',
      description: '聚焦 1–8 卡自建与商业 API 混合落地的真实工程痛点：K8s GPU 推理平台、本地量化与多模态推理、LoRA/QLoRA 微调、通用评测与模型融合、生产 RAG、全栈流式 UX 护栏与评测安全闭环。',
      chapters: ['overview', 'f1', 'f3', 'a3', 'a7', 'a8', 'b7', 'b8', 'c7', 'c8', 'c2', 'c6']
    },
    {
      id: 'infra-pro',
      name: 'AI Infra 推理与集群精通',
      shortName: 'AI Infra 精通',
      badge: 'Track A · 10 章',
      audience: 'AI Infra / 推理引擎 / Kernel / 算力平台工程师',
      description: '从 GPU 硬件与 Roofline 起步，经推理引擎内核、K8s 推理平台与本地/多模态部署，直抵 FlashAttention-4 算子、PD 分离/Wide-EP/投机解码、NVLink 6/UEC 互联与万卡可靠性运维。',
      chapters: ['overview', 'f3', 'a1', 'a3', 'a7', 'a8', 'a2', 'a4', 'a5', 'a6']
    },
    {
      id: 'train-pro',
      name: '模型架构、预训练与 RLVR 精通',
      shortName: '模型训练精通',
      badge: 'Track B · 11 章',
      audience: '模型架构 / 预训练 / 后训练与 RL 工程师',
      description: '从分词与标准 Transformer 出发，先掌握最小 DDP 循环、PEFT 微调、通用评测与 VLM/融合，再系统攻克 MLA/MoE/混合线性、5D 并行、FP8/FP4 与 Muon、RLVR、缩放律与规模化 RL 设施。',
      chapters: ['overview', 'f1', 'f2', 'b7', 'b8', 'b1', 'b2', 'b3', 'b4', 'b5', 'b6']
    },
    {
      id: 'agent-pro',
      name: 'Agent Harness、协议与安全精通',
      shortName: 'Agent 精通',
      badge: 'Track C · 10 章',
      audience: 'Agent 系统 / AI 应用平台 / 评测与安全工程师',
      description: '从 50 行可运行 Agent 与生产 RAG 起步，深入 Harness 架构与约束解码、KV 缓存经济学与记忆、全栈流式 UX 护栏、MCP/A2A/MicroVM 沙箱、编码/GUI/语音、Agentic RL 与 CaMeL 安全。',
      chapters: ['overview', 'f1', 'c7', 'c1', 'c2', 'c8', 'c3', 'c4', 'c5', 'c6']
    }
  ];

  var GLOSSARY = [
    /* Track 0 · Foundations (L0–L1) */
    {
      term: 'Token',
      zh: '词元',
      level: 'L0',
      track: 'foundations',
      chapterId: 'f1',
      anchor: '',
      definition: '大模型分词器切分文本后的最小离散计算与计费单元，可对应英文词根、子词、单个汉字或 UTF-8 字节片段。'
    },
    {
      term: 'BPE (Byte-Pair Encoding)',
      zh: '字节对编码',
      level: 'L0',
      track: 'foundations',
      chapterId: 'f1',
      anchor: '',
      definition: '按语料频次迭代合并最高频相邻字节/子词对构建固定词表的主流分词算法（如 tiktoken / Llama / DeepSeek）。'
    },
    {
      term: 'Fertility',
      zh: '分词繁殖率',
      level: 'L1',
      track: 'foundations',
      chapterId: 'f1',
      anchor: '',
      definition: '衡量分词压缩效率的核心指标（tokens/word 或 bytes/token），直接决定同等中文/代码内容占用的上下文窗口与 API 账单。'
    },
    {
      term: 'Chat Template',
      zh: '对话模板',
      level: 'L0',
      track: 'foundations',
      chapterId: 'f1',
      anchor: '',
      definition: '用特殊控制符（如 <|im_start|> / <|im_end|>）把多轮 system/user/assistant/tool 消息序列化为模型训练一致格式的规范。'
    },
    {
      term: 'Temperature',
      zh: '采样温度',
      level: 'L0',
      track: 'foundations',
      chapterId: 'f1',
      anchor: '',
      definition: 'Softmax 前对原始 logits 施加的缩放因子 T（softmax(z_i / T)）；T→0 趋近贪心确定输出，T>1 拉平分布增强发散度。'
    },
    {
      term: 'Top-p / Min-p',
      zh: '核采样与最小概率截断',
      level: 'L1',
      track: 'foundations',
      chapterId: 'f1',
      anchor: '',
      definition: '动态截断低概率长尾候选 Token 的采样策略：Top-p 按累积概率阈值保留最小集合，Min-p 按相对最高概率比例（p ≥ α·p_max）自适应过滤。'
    },
    {
      term: 'Logprobs',
      zh: '对数概率',
      level: 'L1',
      track: 'foundations',
      chapterId: 'f1',
      anchor: '',
      definition: '模型输出每个候选 Token 概率的自然对数 log p(x_t | x_<t)，常用于置信度校准、分类路由、幻觉检测与 PPL/BPB 计算。'
    },
    {
      term: 'Embedding',
      zh: '词嵌入向量',
      level: 'L0',
      track: 'foundations',
      chapterId: 'f2',
      anchor: '',
      definition: '通过查表矩阵 W_E ∈ R^(V×d) 将离散 Token ID 映射为连续稠密语义向量，或由专用编码器将整段文本映射为检索向量。'
    },
    {
      term: 'Causal Mask',
      zh: '因果注意力掩码',
      level: 'L0',
      track: 'foundations',
      chapterId: 'f2',
      anchor: '',
      definition: '在自注意力分数矩阵上施加的上三角 -∞ 掩码，确保位置 t 仅能关注 ≤t 的历史 Token，维持自回归生成因果性。'
    },
    {
      term: 'Prefill / Decode',
      zh: '预填充与自回归解码',
      level: 'L0',
      track: 'foundations',
      chapterId: 'f2',
      anchor: '',
      definition: 'LLM 推理的两个物理特征截然不同的阶段：Prefill 一次性并行计算全部 Prompt（算力受限），Decode 逐 Token 生成（显存带宽受限）。'
    },
    {
      term: 'KV Cache',
      zh: '键值缓存',
      level: 'L0',
      track: 'foundations',
      chapterId: 'f2',
      anchor: '',
      definition: '推理时把历史 Token 在每一层计算好的 Key/Value 张量缓存在显存中，避免 Decode 步 O(S²) 重复计算，以显存换算力。'
    },
    {
      term: 'Perplexity (PPL)',
      zh: '困惑度',
      level: 'L1',
      track: 'foundations',
      chapterId: 'f2',
      anchor: '',
      definition: '语言模型交叉熵损失的指数形式 exp(L)，直觉上表示模型预测下一个 Token 时的等效平均分支数；依赖特定词表，跨词表需改用 BPB。'
    },
    {
      term: '2MNK',
      zh: '矩阵乘法浮点计算量公式',
      level: 'L1',
      track: 'foundations',
      chapterId: 'f3',
      anchor: '',
      definition: '维度为 [M, K] × [K, N] 的稠密矩阵乘（GEMM）需执行 MNK 次乘加即 2MNK FLOPs，是估算模型前向/反向算力与 MFU 的基石。'
    },
    {
      term: 'Roofline',
      zh: '屋顶线性能模型',
      level: 'L1',
      track: 'foundations',
      chapterId: 'f3',
      anchor: '',
      definition: '以算术强度 I（FLOPs/Byte）为横轴、实测算力为纵轴的硬件性能上限模型，由内存带宽斜坡与峰值算力平顶在拐点 I* 交汇构成。'
    },
    {
      term: 'Arithmetic Intensity',
      zh: '算术强度',
      level: 'L1',
      track: 'foundations',
      chapterId: 'f3',
      anchor: '',
      definition: '单个算子或阶段每从 HBM 搬移 1 字节数据所执行的浮点运算数（I = FLOPs / Bytes），小于硬件拐点 I* 即落入内存带宽受限区。'
    },
    {
      term: 'FP16 / BF16 / FP8 / NVFP4',
      zh: '低精度浮点格式谱系',
      level: 'L1',
      track: 'foundations',
      chapterId: 'f3',
      anchor: '',
      definition: 'ML 常用低精度数值格式：BF16 保留 FP32 8 位指数防溢出，FP8（E4M3/E5M2）与 Blackwell 4-bit 微块缩放 NVFP4 进一步成倍压缩带宽与显存。'
    },
    {
      term: 'SM / Warp / SRAM / HBM',
      zh: 'GPU 计算与存储层次',
      level: 'L1',
      track: 'foundations',
      chapterId: 'f3',
      anchor: '',
      definition: 'GPU 微架构四核心要素：SM 流多处理器以 32 线程 Warp 为 SIMT 调度单位，通过容量小极高速片上 SRAM（Shared Memory）对抗片外 HBM 带宽墙。'
    },

    /* Track A · AI Infra (L1–L3) */
    {
      term: 'MFU / MBU',
      zh: '模型算力利用率与显存带宽利用率',
      level: 'L1',
      track: 'infra',
      chapterId: 'a1',
      anchor: 'a1-lower-bounds',
      definition: '衡量训练/推理逼近硬件屋顶线程度的两大指标：MFU 对应稠密峰值算力占比（Prefill/训练核心），MBU 对应 HBM 峰值带宽占比（Decode 核心）。'
    },
    {
      term: 'FlashAttention',
      zh: '分块在线 Softmax 融合注意力',
      level: 'L2',
      track: 'infra',
      chapterId: 'a2',
      anchor: 'a2-flashattention',
      definition: '利用片上 SRAM 分块 Tiling 与 Online Softmax 避免把 O(S²) 注意力矩阵写回 HBM 的 IO 感知融合内核，大幅降低访存与显存占用。'
    },
    {
      term: 'PagedAttention',
      zh: '分页显存注意力管理',
      level: 'L2',
      track: 'infra',
      chapterId: 'a3',
      anchor: 'a3-paged-continuous',
      definition: '借鉴操作系统虚拟内存分页机制，将请求 KV Cache 切分为固定 Token 块按需非连续分配，消除预分配碎片并支持零拷贝前缀共享。'
    },
    {
      term: 'Continuous Batching',
      zh: '连续批处理 / 迭代级调度',
      level: 'L2',
      track: 'infra',
      chapterId: 'a3',
      anchor: 'a3-paged-continuous',
      definition: '推理引擎在每个解码步（而非整批结束）动态插入新请求并释放已完成请求槽位，彻底消除长短请求木桶等待气泡。'
    },
    {
      term: 'Chunked Prefill',
      zh: '分块预填充调度',
      level: 'L2',
      track: 'infra',
      chapterId: 'a3',
      anchor: 'a3-chunked-radix',
      definition: '把超长 Prompt 切分为固定 Token 预算的分块与并发 Decode 请求混批执行，避免长 Prefill 独占 GPU 引发在线 Decode 尾延迟毛刺。'
    },
    {
      term: 'TTFT / TPOT / ITL',
      zh: '首字延迟与逐字生成延迟',
      level: 'L1',
      track: 'infra',
      chapterId: 'a3',
      anchor: 'a3-slo-tension',
      definition: '在线推理三大延迟 SLO：TTFT 为首 Token 返回耗时，TPOT 为平均每输出 Token 耗时，ITL 为相邻两 Token 间真实间隔（决定流式卡顿感）。'
    },
    {
      term: 'Goodput',
      zh: '有效吞吐 / 达标产出率',
      level: 'L2',
      track: 'infra',
      chapterId: 'a6',
      anchor: 'a6-goodput-metrics',
      definition: '剔除故障回滚/重算后的有效训练时间占比，或在在线推理中同时满足 P99 TTFT 与 ITL SLO 约束下的最大每秒请求/Token 吞吐。'
    },
    {
      term: 'PD Disaggregation',
      zh: 'Prefill-Decode 分离推理架构',
      level: 'L3',
      track: 'infra',
      chapterId: 'a4',
      anchor: 'a4-pd-disagg',
      definition: '将算力受限的 Prefill 实例与带宽受限的 Decode 实例物理拆池，按独立并行策略扩缩并通过高速 RDMA/NVLink 流水迁移 KV Cache。'
    },
    {
      term: 'Wide-EP',
      zh: '大规模专家并行推理',
      level: 'L3',
      track: 'infra',
      chapterId: 'a4',
      anchor: 'a4-wide-ep',
      definition: '把超大 MoE 模型的数百个专家分散部署至跨节点数十乃至上百张 GPU，配合 DP-Attention、DeepEP All-to-All 与动态负载均衡拉高单专家批大小。'
    },
    {
      term: 'Speculative Decoding',
      zh: '无损投机解码',
      level: 'L3',
      track: 'infra',
      chapterId: 'a4',
      anchor: 'a4-speculative',
      definition: '用轻量草稿模型或 MTP/EAGLE 头连续猜测多步 Token，再由目标模型单次并行前向验证并按拒绝采样保证数学上严格无损分布。'
    },
    {
      term: 'GGUF / AWQ / GPTQ',
      zh: '本地与生产权重量化格式',
      level: 'L1',
      track: 'infra',
      chapterId: 'a8',
      anchor: '',
      definition: '三大主流低比特部署方案：GGUF 面向 llama.cpp 本地/混合卸载（Q4_K_M/imatrix），AWQ 与 GPTQ 面向数据中心 W4A16 Marlin GPU 高速推理。'
    },
    {
      term: 'MIG / MPS / DRA',
      zh: 'K8s GPU 切分与动态资源分配',
      level: 'L2',
      track: 'infra',
      chapterId: 'a7',
      anchor: '',
      definition: 'Kubernetes 细粒度 GPU 共享与调度原语：MIG 提供硬件级显存/算力硬隔离，MPS 共享算力提升小模型并发，DRA 支持拓扑感知声明式调度。'
    },
    {
      term: 'Gateway API EPP',
      zh: 'KV 感知推理端点选择器',
      level: 'L2',
      track: 'infra',
      chapterId: 'a7',
      anchor: '',
      definition: 'Kubernetes Gateway API Inference Extension 中的 Endpoint Picker（EPP），依据实时前缀缓存命中率、KV 显存水位与等待队列将请求路由至最优副本。'
    },
    {
      term: 'FastSafetensors',
      zh: '极速流式模型权重加载',
      level: 'L2',
      track: 'infra',
      chapterId: 'a7',
      anchor: '',
      definition: '绕过宿主内存冗余拷贝、利用并发异步 I/O 与 GPUDirect 将 Safetensors 权重直通加载至显存，显著缩短推理容器冷启动时间。'
    },
    {
      term: 'E-P-D Disaggregation',
      zh: '多模态编码-预填充-解码分离',
      level: 'L2',
      track: 'infra',
      chapterId: 'a8',
      anchor: '',
      definition: '在 VLM/视频推理中将视觉编码器（ViT/SigLIP）、文本 Prefill 与自回归 Decode 拆分为独立弹性池，防止多模态视觉计算阻塞文本流。'
    },
    {
      term: 'NVLink / UALoE / UEC',
      zh: '机内 Scale-Up 与跨机 Scale-Out 互联',
      level: 'L3',
      track: 'infra',
      chapterId: 'a5',
      anchor: 'a5-scale-up-out',
      definition: 'AI 集群两级高速互联谱系：机柜级内存语义 Scale-Up（NVLink 4/5/6、UALoE/ESUN）与跨机 Scale-Out 集合通信网络（IB NDR/XDR、RoCEv2、UEC）。'
    },
    {
      term: 'SDC (Silent Data Corruption)',
      zh: 'GPU 静默数据损坏',
      level: 'L3',
      track: 'infra',
      chapterId: 'a6',
      anchor: 'a6-sdc-anatomy',
      definition: '硬件位翻转引发无 ECC 报错也无崩溃的错误计算输出（约 99% 为有限数值偏差而非 NaN），需依赖确定性 GEMM 金丝雀巡检捕获。'
    },
    {
      term: 'Compute Capability (SM103/SM107)',
      zh: 'GPU 计算能力架构代号（SM103/SM107）',
      level: 'L2',
      track: 'infra',
      chapterId: 'a1',
      anchor: 'a1-gpu-specs',
      definition: 'NVIDIA CUDA 指令集与微架构代号：B200/GB200 为 SM100，GB300 Blackwell Ultra 为 SM103（cc 10.3），Vera Rubin 为 SM107（cc 10.7，CUDA 13.4+、576 TMEM 列与 327 KiB SMEM）；sm_103a cubin 不可直接运行于 SM107。'
    },

    /* Track B · Model Training (L1–L3) */
    {
      term: 'MLA (Multi-Head Latent Attention)',
      zh: '多头潜在注意力',
      level: 'L3',
      track: 'training',
      chapterId: 'b1',
      anchor: 'mla',
      definition: '通过低秩联合压缩将多头 KV 投影为极窄潜在向量缓存，并利用 Decode 期矩阵吸收大幅削减 KV Cache 显存与访存带宽（DeepSeek 核心架构）。'
    },
    {
      term: 'MoE (Mixture of Experts)',
      zh: '稀疏混合专家架构',
      level: 'L2',
      track: 'training',
      chapterId: 'b1',
      anchor: 'moe-routing',
      definition: '通过路由器为每个 Token 仅激活 Top-K 少量 FFN 子网络，在总参数量扩展至数千亿时保持激活计算量与单步推理成本恒定。'
    },
    {
      term: 'RoPE / YaRN',
      zh: '旋转位置编码与长上下文外推',
      level: 'L2',
      track: 'training',
      chapterId: 'b1',
      anchor: 'rope-yarn',
      definition: '通过复平面旋转矩阵把相对位置注入 Q/K 内积的编码方式；YaRN 结合分频段插值与温度缩放将上下文平滑扩展至 128K–1M。'
    },
    {
      term: 'DDP / FSDP2 / ZeRO',
      zh: '数据并行与分片状态并行',
      level: 'L1',
      track: 'training',
      chapterId: 'b2',
      anchor: 'zero-fsdp2',
      definition: '多卡训练基础并行策略：DDP 每卡保存完整副本同步梯度；ZeRO 与 PyTorch FSDP2（基于 DTensor）按卡切分优化器状态、梯度与权重消除显存冗余。'
    },
    {
      term: '5D Parallelism',
      zh: '五维分布式并行拓扑',
      level: 'L3',
      track: 'training',
      chapterId: 'b2',
      anchor: 'parallelism-5d',
      definition: '万卡训练联合编排的五个切分维度：数据并行 DP、张量/序列并行 TP+SP、流水线并行 PP、上下文并行 CP 与专家并行 EP。'
    },
    {
      term: 'LoRA / QLoRA / DoRA',
      zh: '低秩参数高效微调谱系',
      level: 'L1',
      track: 'training',
      chapterId: 'b7',
      anchor: '',
      definition: '冻结基座权重仅训练低秩增量矩阵 ΔW=(α/r)BA 的微调技术；QLoRA 叠加 4-bit NF4 基座将 8B 微调压入单张 24GB 显卡，DoRA 进一步解耦幅值与方向。'
    },
    {
      term: 'Assistant-Only Mask',
      zh: '仅助手回复交叉熵掩码',
      level: 'L1',
      track: 'training',
      chapterId: 'b7',
      anchor: '',
      definition: 'SFT 数据整理中将 system/user 提示词标签置为 -100（ignore_index），使交叉熵损失仅监督助手回复 Token，防止模型背诵用户输入。'
    },
    {
      term: 'Muon / AdamW',
      zh: '矩阵正交化优化器与自适应一阶优化器',
      level: 'L3',
      track: 'training',
      chapterId: 'b3',
      anchor: 'muon-muonclip',
      definition: 'AdamW 维护逐元素一二阶矩（静态状态 16Ψ）；Muon 对 2D 权重梯度动量施加 Newton-Schulz 正交化（12Ψ），在同等算力下显著提升收敛效率。'
    },
    {
      term: 'SFT / DPO',
      zh: '监督微调与直接偏好优化',
      level: 'L1',
      track: 'training',
      chapterId: 'b4',
      anchor: 'ppo-dpo-simpo',
      definition: '后训练对齐核心两阶段：SFT 通过高质量示范指令教会对话与格式规范，DPO 利用成对偏好数据闭式优化策略对数似然比而无需显式 Reward Model。'
    },
    {
      term: 'GRPO / DAPO / GSPO / GDPO',
      zh: '可验证奖励推理强化学习谱系',
      level: 'L3',
      track: 'training',
      chapterId: 'b4',
      anchor: 'rlvr',
      definition: '去 Critic 的组内相对优势策略优化家族：GRPO 以组均值归一化基线，DAPO/GSPO 改进截断与序列级重要性采样，GDPO 解耦多奖励归一化避免塌缩。'
    },
    {
      term: 'RLVR',
      zh: '可验证奖励强化学习',
      level: 'L2',
      track: 'training',
      chapterId: 'b4',
      anchor: 'rlvr',
      definition: '以数学判题、单元测试或形式化证明器等客观可验证信号替代主观偏好打分的强化学习范式，是长思维链推理能力涌现的核心引擎。'
    },
    {
      term: 'BPB (Bits-Per-Byte)',
      zh: '词表无关每字节比特压缩率',
      level: 'L2',
      track: 'training',
      chapterId: 'b8',
      anchor: '',
      definition: '按原始 UTF-8 字节数归一化的交叉熵指标（L_nats / (ln 2 · bytes/token)），彻底消除词表大小与分词器差异，是跨模型家族公平评测标准。'
    },
    {
      term: 'SigLIP / AnyRes / M-RoPE',
      zh: '多模态动态分辨率视觉编码与 3D 位置编码',
      level: 'L2',
      track: 'training',
      chapterId: 'b8',
      anchor: '',
      definition: '现代 VLM/Omni 核心组件：SigLIP 用 Sigmoid 对比损失训练高细节视觉编码器，AnyRes 动态切图保留高分辨率，M-RoPE 统一编码时间-高-宽三维位置。'
    },
    {
      term: 'Sparse Upcycling',
      zh: '稠密模型稀疏升级为 MoE',
      level: 'L2',
      track: 'training',
      chapterId: 'b8',
      anchor: '',
      definition: '复用已预训练好的 Dense 检查点复制初始化多个 MoE FFN 专家并挂载随机路由门控继续训练，以更低算力成本扩容模型容量。'
    },
    {
      term: 'Chinchilla / Test-Time Compute',
      zh: '预训练缩放律与测试时计算扩展',
      level: 'L3',
      track: 'training',
      chapterId: 'b5',
      anchor: 'b5-scaling-laws',
      definition: 'Chinchilla 给出训练算力最优参数/数据配比（约 20 tokens/param），现代工程则结合推理 TCO 过训练与推理期测试时计算（TTS）联合最优分配。'
    },
    {
      term: 'Block-Diffusion LLM (dLLM)',
      zh: '块扩散大语言模型',
      level: 'L3',
      track: 'training',
      chapterId: 'b1',
      anchor: 'b1-engram-mhc-qwen4',
      definition: '结合块级双向去噪与自回归因果注意力的混合生成架构（如 DiffusionGemma-26B-A4B、LLaDA3.0-Live），单次前向可并行细化多枚 Token，在保持长上下文与思维链能力的同时大幅提升解码吞吐。'
    },
    {
      term: 'Score Centering',
      zh: '得分中心化（加法型训推失配校正）',
      level: 'L3',
      track: 'training',
      chapterId: 'b6',
      anchor: 'b6-weight-sync-tis',
      definition: 'RLVR 无超参加法型训推失配（TIM）漂移校正技术（arXiv:2609.20807）：在 top-k/top-p 采样支集上减去采样器期望得分，与乘性 TIS/MIS 正交互补，已成为 veRL v0.10、TRL v1.20、Axolotl v0.22 与 SkyRL v0.5 的默认稳定器。'
    },

    /* Track C · Agent Engineering (L0–L3) */
    {
      term: 'Tool Calling',
      zh: '函数 / 工具调用协议',
      level: 'L0',
      track: 'agent',
      chapterId: 'c7',
      anchor: '',
      definition: '模型根据注入的 JSON Schema 工具声明生成结构化 tool_calls（附带 tool_call_id），由外部运行时执行并返回 role:"tool" 观测的交互闭环。'
    },
    {
      term: 'Structured Output',
      zh: '结构化输出与约束解码',
      level: 'L1',
      track: 'agent',
      chapterId: 'c1',
      anchor: 'c1-constrained-decoding',
      definition: '通过语法状态机/下推自动机（如 XGrammar-2 / LLGuidance）在每步采样前屏蔽非法 Token logit，以极低开销保证 100% 合规 JSON Schema 输出。'
    },
    {
      term: 'RAG / Chunking',
      zh: '检索增强生成与文档分块',
      level: 'L0',
      track: 'agent',
      chapterId: 'c7',
      anchor: '',
      definition: '将外部私有知识库按语义/层级/AST 切块建索引，查询时动态召回相关片段注入上下文以降低幻觉并突破参数知识时效限制的工程范式。'
    },
    {
      term: 'HNSW / RRF',
      zh: '分层导航小世界图索引与倒数排名融合',
      level: 'L1',
      track: 'agent',
      chapterId: 'c7',
      anchor: '',
      definition: '生产检索两大基础算法：HNSW 以多层近邻图实现毫秒级高召回近似向量搜索，RRF（1/(k+rank)）无需分数标定即可稳健融合 BM25 与稠密检索排序。'
    },
    {
      term: 'Cross-Encoder',
      zh: '交叉编码器精排模型',
      level: 'L2',
      track: 'agent',
      chapterId: 'c7',
      anchor: '',
      definition: '将 Query 与候选文档块拼接后做全交叉自注意力打分的第二阶段重排器，相比双塔 Bi-Encoder 精度大幅提升，常对 Top-50 精排至 Top-5。'
    },
    {
      term: 'Contextual Retrieval',
      zh: '上下文增强块检索',
      level: 'L2',
      track: 'agent',
      chapterId: 'c7',
      anchor: '',
      definition: '建索引前用轻量 LLM 为每个文档分块补充 50–100 Token 所属章节与全局背景说明，显著消除孤立分块指代丢失并大幅降低检索失败率。'
    },
    {
      term: 'AG-UI / SSE',
      zh: 'Agent 流式交互协议与服务端推送事件',
      level: 'L2',
      track: 'agent',
      chapterId: 'c8',
      anchor: '',
      definition: '面向 Web/App 全栈 Agent 的实时传输与事件协议，单条 HTTP 流复用文本增量、思考状态、工具进度、HITL 审批与前端生成式 UI 卡片。'
    },
    {
      term: 'Guardrails / PII Tokenization',
      zh: '输入输出护栏与可逆隐私脱敏',
      level: 'L2',
      track: 'agent',
      chapterId: 'c8',
      anchor: '',
      definition: '在请求入模型前检测越狱/违规并将敏感 PII 替换为可逆占位符（如 Presidio），响应出模型时校验 DLP 泄漏并按权限还原的安全中间层。'
    },
    {
      term: 'RFC 8693 OBO',
      zh: '用户态令牌代理透传协议',
      level: 'L2',
      track: 'agent',
      chapterId: 'c8',
      anchor: '',
      definition: 'OAuth 2.0 Token Exchange（On-Behalf-Of）标准，使 Agent 调用下游 API/MCP 工具时严格继承当前终端用户的最小权限范围而非全局管理员密钥。'
    },
    {
      term: 'MCP / A2A',
      zh: '模型上下文协议与跨智能体互操作协议',
      level: 'L2',
      track: 'agent',
      chapterId: 'c3',
      anchor: 'c3-mcp-a2a',
      definition: 'Agent 生态纵横两大开放标准：MCP 标准化 Agent 到外部工具/资源的纵向连接，A2A v1.0 标准化异构 Agent 间通过 agent-card 与 Task 状态的横向协作。'
    },
    {
      term: 'Harness',
      zh: '智能体执行脚手架与外围运行时',
      level: 'L2',
      track: 'agent',
      chapterId: 'c1',
      anchor: 'c1-model-harness',
      definition: '包裹在 LLM 之外决定真实生产成败的系统工程层（Agent = Model + Harness），涵盖工具协议、上下文压缩、验证停机策略、持久化重试与沙箱隔离。'
    },
    {
      term: 'Context Rot',
      zh: '长上下文注意力腐烂',
      level: 'L2',
      track: 'agent',
      chapterId: 'c2',
      anchor: 'c2-context-rot',
      definition: '随着上下文窗口塞入过多无关工具输出与干扰历史，模型在远低于理论上下文上限时即出现检索召回与推理准确度显著下滑的现象。'
    },
    {
      term: 'Prefix Caching / LazySweep',
      zh: '前缀 KV 缓存与延迟上下文清扫',
      level: 'L2',
      track: 'agent',
      chapterId: 'c2',
      anchor: 'kv-cache',
      definition: '保持多轮提示词前缀字节级不可变以复用 90%+ KV 缓存（降本 5×+）；LazySweep 延迟标记清扫过时工具输出，避免频繁改写前缀击穿缓存。'
    },
    {
      term: 'pass^k vs pass@k',
      zh: '多轮一致性通过率与多次尝试成功率',
      level: 'L2',
      track: 'agent',
      chapterId: 'c6',
      anchor: 'c6-pass-k-algebra',
      definition: 'pass@k 衡量 k 次尝试至少成功 1 次（潜力上限），pass^k 衡量连续 k 次全部成功（p^k，生产可靠性底线）；单次 80% 时 pass^5 仅 32.8%。'
    },
    {
      term: 'CaMeL',
      zh: '控制流与数据流硬隔离安全架构',
      level: 'L3',
      track: 'agent',
      chapterId: 'c6',
      anchor: 'c6-camel-security',
      definition: '通过特权规划器生成受限程序、非特权提取器处理不可信外部文本并附带能力污点标签（Capabilities），从架构层面可证明地阻断间接提示注入。'
    },
    {
      term: 'Microsoft Agent Framework',
      zh: '微软统一智能体框架（MAF）',
      level: 'L2',
      track: 'agent',
      chapterId: 'c8',
      anchor: 'c8-framework-selection',
      definition: '微软整合已归档的 AutoGen 与 Semantic Kernel 推出的企业级统一 Agent 框架（MAF 1.0+），原生支持 AgentLoopMiddleware 预算控制、MCP/A2A/AG-UI 托管、重试/压缩期信息流标签保留与轻量隔离沙箱。'
    }
  ];

  function escHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function safeExternalUrl(url) {
    if (typeof url !== 'string') return '';
    var trimmed = url.trim();
    return /^https?:\/\//i.test(trimmed) ? trimmed : '';
  }

  function formatDifficulty(level) {
    var n = Number(level);
    if (n === 1) return '★☆☆';
    if (n === 2) return '★★☆';
    if (n === 3) return '★★★';
    return '★★☆';
  }

  function isForbiddenProtoKey(key) {
    return key === '__proto__' || key === 'constructor' || key === 'prototype';
  }

  var chaptersMap = (existing && existing.chapters && typeof existing.chapters === 'object')
    ? existing.chapters
    : Object.create(null);
  var labsMap = (existing && existing.labs && typeof existing.labs === 'object')
    ? existing.labs
    : Object.create(null);

  var api = {
    version: '3.0.0',
    tracks: TRACKS,
    manifest: MANIFEST,
    labCatalog: LAB_CATALOG,
    learningRoutes: LEARNING_ROUTES,
    glossary: GLOSSARY,
    chapters: chaptersMap,
    labs: labsMap,
    renderLabsHub: (existing && typeof existing.renderLabsHub === 'function') ? existing.renderLabsHub : null,
    CalcEngine: (existing && existing.CalcEngine) ? existing.CalcEngine : null,
    _chaptersVersion: (existing && typeof existing._chaptersVersion === 'number') ? existing._chaptersVersion : 0,

    escHtml: escHtml,
    safeExternalUrl: safeExternalUrl,
    formatDifficulty: formatDifficulty,

    getTrack: function (trackId) {
      if (!trackId) return null;
      var key = String(trackId).trim().toLowerCase();
      for (var i = 0; i < TRACKS.length; i++) {
        if (TRACKS[i].id === key) return TRACKS[i];
      }
      return null;
    },

    getManifestItem: function (id) {
      if (!id) return null;
      var key = String(id).trim().toLowerCase();
      for (var i = 0; i < MANIFEST.length; i++) {
        if (MANIFEST[i].id === key) return MANIFEST[i];
      }
      return null;
    },

    getChapter: function (id) {
      if (!id) return null;
      var key = String(id).trim().toLowerCase();
      if (!key || isForbiddenProtoKey(key)) return null;
      return (api.chapters && Object.prototype.hasOwnProperty.call(api.chapters, key)) ? api.chapters[key] : null;
    },

    getLearningRoute: function (routeId) {
      if (!routeId) return null;
      var key = String(routeId).trim().toLowerCase();
      for (var i = 0; i < LEARNING_ROUTES.length; i++) {
        if (LEARNING_ROUTES[i].id === key) return LEARNING_ROUTES[i];
      }
      return null;
    },

    getNeighbors: function (id, routeId) {
      if (!id) return { prev: null, next: null, index: -1, total: 0 };
      var key = String(id).trim().toLowerCase();

      if (routeId) {
        var rKey = String(routeId).trim().toLowerCase();
        if (rKey && rKey !== 'all') {
          var route = api.getLearningRoute(rKey);
          if (route && Array.isArray(route.chapters) && route.chapters.length > 0) {
            var rIdx = route.chapters.indexOf(key);
            if (rIdx >= 0) {
              return {
                prev: rIdx > 0 ? api.getManifestItem(route.chapters[rIdx - 1]) : null,
                next: rIdx < route.chapters.length - 1 ? api.getManifestItem(route.chapters[rIdx + 1]) : null,
                index: rIdx,
                total: route.chapters.length
              };
            }
          }
        }
      }

      for (var i = 0; i < MANIFEST.length; i++) {
        if (MANIFEST[i].id === key) {
          return {
            prev: i > 0 ? MANIFEST[i - 1] : null,
            next: i < MANIFEST.length - 1 ? MANIFEST[i + 1] : null,
            index: i,
            total: MANIFEST.length
          };
        }
      }
      return { prev: null, next: null, index: -1, total: MANIFEST.length };
    },

    getLabMeta: function (labId) {
      if (!labId) return null;
      var key = String(labId).trim().toLowerCase();
      for (var i = 0; i < LAB_CATALOG.length; i++) {
        if (LAB_CATALOG[i].id === key) return LAB_CATALOG[i];
      }
      return null;
    },

    registerChapter: function (chapterObj) {
      if (!chapterObj || typeof chapterObj !== 'object' || typeof chapterObj.id !== 'string') {
        return null;
      }
      var id = chapterObj.id.trim().toLowerCase();
      if (!id || isForbiddenProtoKey(id)) return null;
      var meta = api.getManifestItem(id) || {};
      var merged = {
        id: id,
        track: chapterObj.track || meta.track || 'overview',
        code: chapterObj.code || meta.code || id.toUpperCase(),
        title: chapterObj.title || meta.title || id,
        subtitle: chapterObj.subtitle || meta.subtitle || '',
        difficulty: chapterObj.difficulty || meta.difficulty || 2,
        readMinutes: chapterObj.readMinutes || meta.readMinutes || 15,
        roles: Array.isArray(chapterObj.roles) ? chapterObj.roles : (meta.roles || []),
        prerequisites: Array.isArray(chapterObj.prerequisites)
          ? chapterObj.prerequisites
          : (Array.isArray(meta.prerequisites) ? meta.prerequisites : []),
        keyTakeaways: Array.isArray(chapterObj.keyTakeaways)
          ? chapterObj.keyTakeaways
          : (Array.isArray(meta.keyTakeaways) ? meta.keyTakeaways : []),
        html: typeof chapterObj.html === 'string' ? chapterObj.html : ''
      };
      api.chapters[id] = merged;
      api._chaptersVersion += 1;
      return merged;
    },

    registerChapters: function (arr) {
      if (!Array.isArray(arr)) return;
      for (var i = 0; i < arr.length; i++) {
        api.registerChapter(arr[i]);
      }
    },

    registerLab: function (labId, mountFn) {
      if (typeof labId !== 'string' || typeof mountFn !== 'function') {
        return false;
      }
      var key = labId.trim().toLowerCase();
      if (!key || isForbiddenProtoKey(key)) {
        return false;
      }
      api.labs[key] = mountFn;
      return true;
    }
  };

  return api;
});
