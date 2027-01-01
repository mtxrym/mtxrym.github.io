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
      summary: '从基础原理、AI 基础设施、模型训练到 Agent 工程，建立大模型全栈系统的统一视角；通过一轮真实 Agent 请求的耗时与字节拆解、四种 Token 成本口径、六条学习路线和关键硬件参数速查，帮读者快速定位后续章节。',
      topics: [
        'L0 入门到 L3 精通：四轨道 27 章全栈知识结构',
        '单轮请求解剖：一次真实 Agent 调用的耗时与字节账本',
        '数据搬移五问、Agent = Model + Harness 与四种 Token 成本口径',
        '六条可激活学习路线（按背景与岗位直达核心章节与实验室）',
        '主流 GPU、模型显存与协议关键数字速查及全站符号表'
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
      summary: '讲清文本如何切分为整数 Token 并送入模型：拆解 BPE 与 Unigram 分词、中英代码压缩率、词表显存权衡、Chat Template 常见陷阱，以及 Temperature、Top-p 与 Min-p 采样流程。',
      topics: [
        'Byte-Level BPE 与 Unigram 分词流程、预分词正则及中英代码压缩率对比',
        '词表规模（32K 到 250K）在序列压缩与显存开销间的工程权衡',
        'BOS/EOS 控制符与主流 Chat Template 序列化常见陷阱',
        '从 Logits 到 Softmax：Temperature、Top-k、Top-p、Min-p 与重复惩罚机制'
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
      summary: '用显式张量维度梳理标准 Transformer 前向传播、因果注意力、交叉熵与 PPL/BPB 指标，阐明 Prefill 与 Decode 的瓶颈差异，并推导 KV Cache 显存公式与 MHA 到 MLA 的演进。',
      topics: [
        'Decoder-Only Transformer 逐层张量形状：Embedding、Pre-LN、因果注意力与 SwiGLU',
        '自回归训练目标：Teacher Forcing、交叉熵损失、PPL 与词表无关指标 BPB',
        'Prefill 与 Decode 两阶段分化：KV Cache 如何把重算复杂度从 O(S²) 降到 O(S)',
        'KV Cache 字节公式推导、MHA 到 MLA 演进与可运行 Mini-Transformer 代码'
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
      summary: '面向后端开发者的 GPU 硬件与数值精度入门：梳理 SM、Warp、HBM 与 SRAM 层次，推导 2MNK 算力与屋顶线模型，讲清 FP16/BF16/FP8/INT4 位宽差异，并附三套 0→1 实战代码。',
      topics: [
        '面向后端开发者的 GPU 架构图景：SM、Warp、Tensor Core、HBM 与 SRAM',
        '矩阵乘 2MNK 计算量与算术强度：为什么 Decode 受限于显存带宽',
        'FP32、FP16、BF16、FP8 与 INT4 位布局差异及 7B 模型显存速算',
        '三套 0→1 实战配方：单卡 vLLM 服务、25 行 Triton 算子与 50 行工具调用 Agent'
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
      summary: '用“数据搬移五问”和屋顶线模型分析 H100 到 Vera Rubin 等 GPU 的算力、显存带宽与互联约束，区分稠密与 2:4 稀疏口径，并用 MFU/MBU 归因法横向比较主流机柜级加速卡。',
      topics: [
        '稠密与 2:4 稀疏算力口径陷阱及主流计算能力架构代号对照',
        'HBM 显存带宽约束、扫盘率与屋顶线算术强度拐点推导',
        'Blackwell 与 Vera Rubin 机柜微架构：HBM4、NVLink 6 与跨片延迟约束',
        '数据搬移五问与 MFU/MBU 两步差异归因方法',
        '主流机柜级异构算力横向对比：MI455X、Ironwood TPU、Trainium、Groq 与 Atlas 950'
      ],
      embeddedLabs: [{ id: 'calc-1', mode: 'roofline', label: 'Roofline 与算术强度估算器' }],
      keywords: [
        'AI Infra', 'Roofline', '屋顶线', '算术强度', 'Arithmetic Intensity', 'Ridge Point', '拐点',
        'Tensor Core', 'Dense', '2:4 Sparse', '稀疏算力陷阱', 'H100', 'H200', 'B200', 'HGX B200',
        'GB200 NVL72', 'GB300 NVL72', 'SM103', 'Vera Rubin', 'SM107', 'CUDA 13.4', 'CDMM', 'EC2 P7 UltraServers', 'NVL72', 'Hopper', 'Blackwell', 'HBM3', 'HBM3e',
        'HBM4', '19.2 TB/s', '内存墙', '数据搬移', 'Sweep Rate', 'exp2', 'NV-HBI', '跨 Die HBM 延迟',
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
      summary: '从 GPU 合并访存、共享内存 Bank 冲突消除与异步张量指令出发，拆解 FlashAttention、FlashMLA 与 DeepGEMM 内核设计，并对比 Triton、Helion、TileLang 与 CUTLASS 编译栈选型。',
      topics: [
        'GPU 存储层次、32-Bank 共享内存 XOR Swizzle 与异步张量搬运指令',
        'Online Softmax 与 FlashAttention-1 到 4 的分块、流水线与硬件适配',
        'Decode 专用内核：Split-KV FlashDecoding、FlashMLA、FlashInfer 与 DeepGEMM',
        'GPU 算子编译栈选型：Triton、PyTorch Helion、TileLang、CuTe-DSL 与 CUTLASS',
        '分段 CUDA Graph、依赖启动（PDL）、低延迟融合内核与自动化内核生成评测'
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
      summary: '分析 Prefill 与 Decode 在屋顶线上的分化与 KV Cache 显存账本，拆解 PagedAttention、连续批处理、分块预填充以及 vLLM、SGLang、TensorRT-LLM 的调度与分层 KV 卸载机制。',
      topics: [
        'Prefill 与 Decode 算术强度分化、饱和批大小及 TTFT/TPOT/ITL 指标',
        'MHA、GQA、MLA、滑窗与混合线性注意力的精确 KV Cache 字节账本',
        'PagedAttention、连续批处理（Continuous Batching）与分块预填充调度',
        'vLLM、SGLang 与 TensorRT-LLM 的核心调度循环与前缀复用机制对比',
        '分层 KV 卸载（Host DRAM / RDMA / SSD）与缓存亲和路由工程实践'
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
      summary: '围绕高并发集群推理拆解四项核心优化：Prefill-Decode 分离与流水 KV 迁移、大规模 MoE 专家并行（Wide-EP）与负载均衡、高并发无损投机解码，以及 FP8/FP4 与 W4A16 推理量化方案。',
      topics: [
        'Prefill-Decode 分离架构、按层流水 KV 迁移与动态实例池调度',
        'Wide-EP MoE 服务：批内专家并集、DP-Attention、高速分发与动态负载均衡',
        '无损投机解码：拒绝采样、EAGLE 与 MTP、批自适应步长及高并发盈亏拐点',
        '推理量化方案对比：FP8、W4A16 Marlin、NVFP4、OCP MXFP4 与 KV Cache 量化'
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
      summary: '系统梳理机内 Scale-Up（NVLink、NVSwitch、UALoE）与跨机 Scale-Out（InfiniBand、RoCEv2、UEC）互联协议，拆解 NCCL 集合通信算法、总线带宽计算，以及 MoE All-to-All 低延迟传输栈。',
      topics: [
        '机内 Scale-Up 互联：NVLink 代际演进、NVSwitch 域与开放以太网互联方案',
        '跨机 Scale-Out 网络：InfiniBand、RoCEv2 拥塞控制与 UEC 负载均衡',
        'NCCL 集合通信内核：Ring、Tree、NVLS 算法带宽换算与 SM 资源占用',
        'MoE All-to-All 高速传输：IBGDA DeepEP 与无内核依赖传输栈对比'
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
      summary: '基于万卡训练集群的真实故障分布，梳理 GPU XID 排障矩阵、静默数据损坏（SDC）巡检与掉队节点定位，构建从系统追踪到内核剖析的性能诊断流程，并推导 Goodput 与最优 Checkpoint 周期。',
      topics: [
        '大规模 GPU 集群故障谱系、平均无故障时间（MTBF）与常见 XID 排障矩阵',
        '静默数据损坏（SDC）特征分析与确定性矩阵乘金丝雀巡检方法',
        '四层性能画像工具链（nsys、ncu、Kineto、Flight Recorder）与物理下界归因',
        '有效吞吐 Goodput、恢复耗时与 Young-Daly 最优 Checkpoint 周期推导'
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
      summary: '补齐单机推理引擎到多租户在线平台的工程环节：覆盖 Kubernetes GPU 切分与拓扑调度、前缀缓存感知路由与弹性扩缩容、模型冷启动权重加速加载，以及 LLM API 网关治理与开环压测方法。',
      topics: [
        'Kubernetes GPU 编排：MIG、MPS、动态资源分配（DRA）与多机推理调度',
        '前缀缓存感知路由（Gateway API EPP）、副本过载防护与队列指标扩缩容',
        '模型冷启动加速：流式权重加载、P2P 分发与 GPU 快照恢复',
        'LLM API 网关流控（SSE 取消、令牌桶、熔断）与严谨开环 Poisson 压测'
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
      summary: '聚焦消费级显卡与边缘部署场景，梳理 llama.cpp、Ollama 与 Apple MLX 的带宽限制与量化选型策略，并拆解多模态视觉与音视频模型在编码、预填充与解码三阶段的分离调度架构。',
      topics: [
        '本地与消费级推理栈对比：llama.cpp、Ollama 与 Apple MLX 统一内存架构',
        '常见量化格式选型与校准防退化：FP8、AWQ/GPTQ、GGUF 与 NF4 实测对比',
        '多模态 VLM 与音视频推理剖析：视觉编码器与动态切图 Token 开销账本',
        '编码-预填充-解码（E-P-D）三阶段分离、图像前缀缓存与多模态配额控制'
      ],
      embeddedLabs: [],
      keywords: [
        '本地部署', '消费级 GPU', '边缘推理', 'On-Prem', 'llama.cpp', 'llama-server', 'GGUF',
        'Q4_K_M', 'Q5_K_M', 'IQ4_XS', 'imatrix', 'Ollama', 'Ollama v0.40', 'Apple MLX', 'MLX CUDA', 'Apple MLX v0.33.0', 'mlx_lm', 'Unified Memory', '统一内存',
        'M4 Max', 'RTX 4090', 'RTX 5090', 'L40S', '量化选型', 'AWQ', 'GPTQ', 'Marlin', 'EXL2', 'NF4',
        'bitsandbytes', 'llm-compressor', 'AutoAWQ', '校准集', '多模态推理', 'Multimodal Serving', 'VLM Serving',
        'vLLM-Omni', 'vllm-omni-torchtpu', 'MAGI-2', 'Sol-Attn', 'MiniCPM-o 5.5', 'OmniAgent-Flow',
        'ViT', 'SigLIP', 'AnyRes', '视觉 Token 膨胀', 'E-P-D', 'E-P-D 分离', 'Encoder-Prefill-Decode',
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
      summary: '从显存与带宽约束出发，拆解现代大模型的归一化与残差变体、RoPE/YaRN 位置编码、MLA 与稀疏/混合线性注意力，以及稀疏 MoE 与多 Token 预测（MTP）架构。',
      topics: [
        '归一化、激活函数与残差变体：QK-Norm、ReLU² 激活稀疏与多流残差结构',
        '位置编码与局部窗口：RoPE/YaRN、NoPE 与交替滑动窗口注意力设计',
        'MLA 低秩压缩与权重吸收推导，以及稀疏检索注意力变体对比',
        '混合线性注意力（Mamba-2、GDN、KDA）与块扩散（dLLM）等前沿架构',
        '稀疏 MoE 无丢弃分组矩阵乘、无辅助损失负载均衡与因果顺序 MTP'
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
      summary: '建立大规模分布式训练的显存与通信账本：推导静态参数状态与激活重算权衡，拆解 ZeRO/FSDP2、TP+SP、低气泡流水线调度、长上下文并行（CP）与节点限制专家并行（EP）的组合策略。',
      topics: [
        '训练显存组成（16Ψ 与 12Ψ）与选择性激活重算的显存-算力权衡',
        '数据并行与分片状态：ZeRO-1/2/3、PyTorch FSDP2、TorchTitan 与 Megatron Core',
        '张量并行与序列并行（TP+SP）的通信量等价性与机内带宽约束',
        '流水线并行气泡演进：从 1F1B、交错调度到零气泡（ZB）与双向流水（DualPipe）',
        '长上下文并行（Ring 与 Ulysses Attention）及 MoE 专家并行拓扑约束'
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
      summary: '分析低精度训练中的数值误差来源，对比细粒度 FP8 与微块 FP4 预训练方案，讲解 AdamW、SOAP 与正交化优化器 Muon 的收敛特性，并给出 Loss Spike 排查与训练容错恢复体系。',
      topics: [
        'FP8 细粒度分块缩放、硬件累加精度修复与 FP4 预训练数值稳定机制',
        '优化器演进：AdamW、SOAP 与矩阵正交化优化器 Muon 及其后续改进',
        '训练 Loss Spike 四类常见根因取证与低精度预训练稳定性控制',
        '大规模训练异步检查点、内存快速恢复与容错拉起架构'
      ],
      embeddedLabs: [],
      keywords: [
        '低精度训练', 'FP8 训练', 'E4M3', '1x128', '128x128', 'WGMMA', 'FP32 累加', 'MXFP8',
        'NVFP4 预训练', 'Quartet II', 'MS-EDEN', 'Native MXFP4', 'Full-Stack FP4', 'Stochastic Rounding', '随机舍入', 'RHT', 'Hadamard',
        '优化器', 'AdamW', 'Adafactor', 'Shampoo', 'SOAP', 'Muon', 'Newton-Schulz', '牛顿-舒尔茨', 'Moonlight', 'MuonClip',
        'Muon Small-Block', 'arXiv:2612.08388', 'FP16 Newton-Schulz',
        'Polar Express', 'NorMuon', 'Dion3', 'Gram Newton-Schulz',
        'Kimi K2', 'QK-Clip', 'Attention Logit 溢出', '训练稳定性', 'Loss Spike', 'z-loss',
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
      summary: '梳理模型后训练与推理强化学习全流程：从 SFT 数据格式卫生与 DPO/PPO 偏好对齐出发，统一对比 RLOO、GRPO、DAPO、GSPO、GDPO 等可验证奖励优化算法，并讨论元验证器与在线自蒸馏。',
      topics: [
        'SFT 数据工程细节（样本打包、Assistant Mask、梯度累积）与离线偏好优化',
        'PPO 与 GAE 优势估计、LoRA 强化学习与 Schulman KL 散度估计器',
        '可验证奖励 RL 策略梯度谱系：RLOO、GRPO、DAPO、GSPO、Score Centering 与 GDPO',
        '奖励验证体系：元验证器、评分细则奖励（Rubrics）与在线自蒸馏方法'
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
      summary: '建立预训练资源分配的定量决策方法：梳理 Chinchilla、推理成本导向过训练、MoE 与低精度缩放律及 μP 超参迁移，并拆解万亿级语料去重、数据配比、WSD 学习率调度与分阶段长上下文扩展。',
      topics: [
        '缩放定律演进：Chinchilla、过训练权衡、MoE 缩放与混合精度训练缩放规律',
        'μP 与 MetaP 跨模型尺度超参数迁移及批量大小缩放规律',
        '万亿级预训练数据管线：去重、质量过滤与多领域配比优化方法',
        'WSD 学习率退火调度与 4K 到 1M 分阶段长上下文打包策略'
      ],
      embeddedLabs: [],
      keywords: [
        'Scaling Law', '缩放定律', 'Chinchilla', '过训练', 'Precision Scaling Law', '量化退化',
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
      summary: '针对大规模强化学习训练中的长尾 Rollout、拓扑割裂与训推精度失配，对比同步混部与异步分离两类 RL 设施，梳理权重同步、逐比特对齐与推理期测试时计算扩展（TTS/TTT）机制。',
      topics: [
        '大规模 RL 四类系统瓶颈：长尾生成气泡、训推拓扑割裂、数值失配与沙箱抖动',
        '同步混部（veRL、TitanRL、Sleep Mode）与异步分离（AReaL、slime、SkyRL）架构对比',
        '快速权重同步、Score Centering 与 TIS 校正及逐比特训推零失配方案',
        '测试时计算扩展（TTS）预算分配与推理期权重自适应（TTT）技术'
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
      summary: '面向 1–8 张 GPU 的中小团队微调实战：给出最小 PyTorch DDP 混合精度训练循环与校验清单，推导 LoRA、QLoRA 与 DoRA 显存账本，梳理主流微调框架选型、防遗忘策略及基础安全对齐方法。',
      topics: [
        '最小可运行训练循环：DDP、BF16 混合精度、梯度累积与启动自检清单',
        '参数高效微调显存账本：LoRA、rsLoRA、QLoRA（NF4 双量化）与 DoRA 选型',
        '对话模板掩码、防旧知识遗忘回放与主流微调框架工程选型对比',
        '微调数据合成、Bradley-Terry 奖励模型训练与基础安全拒答对齐'
      ],
      embeddedLabs: [{ id: 'calc-2', mode: 'peft', label: '单机/小集群 LoRA & QLoRA 显存估算器' }],
      keywords: [
        '微调', 'Fine-Tuning', '中小团队微调', '最小训练循环', 'DDP', 'autocast', 'no_sync', '梯度累积',
        'clip_grad_norm_', 'no_decay', 'Warmup', 'Cosine LR', 'Sanity Check', 'PEFT', 'LoRA', 'rsLoRA',
        'QLoRA', 'NF4', 'Double Quantization', 'Paged AdamW', 'DoRA', 'merge_and_unload', 'target_modules',
        'Assistant-Only Mask', 'Catastrophic Forgetting', '遗忘缓解', 'Replay Mix',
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
      summary: '补齐模型评估、多模态训练与权重融合三块实践：用词表无关 BPB 与代理评测梯队建立可靠评测体系，解析 VLM 与全双工多模态三阶段训练流程，并对比权重融合与稠密转 MoE 稀疏升级方法。',
      topics: [
        '通用模型评测方法：PPL 与 BPB 对比、主流开源评测套件与代理基准门禁',
        '多模态 VLM 与原生全双工模型结构：视觉编码器、动态切图与三维位置编码',
        '多模态三阶段训练流程与纯文本防遗忘数据配比控制',
        '模型权重融合（EMA、Model Soups、TIES、DARE）与稠密转 MoE 稀疏升级'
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
      summary: '从 Agent = Model + Harness 出发，分析外围执行脚手架对任务成功率与成本的影响，拆解多厂商思考块协议、语法约束解码（XGrammar/LLGuidance）、持久执行恢复，以及工作流与自主循环的选型边界。',
      topics: [
        'Agent = Model + Harness：脚手架效应、源码结构共性与运行时成本开销',
        '多厂商交替思考块线协议：签名续传、推理字段透传与并行工具调用',
        '约束解码演进：从有限状态机到 XGrammar 与 LLGuidance 零开销结构化输出',
        '持久执行引擎（Temporal、DBOS、Restate）与多步失败补偿（Saga）机制',
        '确定性工作流编排与自主 ReAct 循环的适用场景与选型边界'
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
      summary: '分析长上下文注意力衰减与多云 Prompt Caching 定价，说明保持前缀稳定、延迟清扫与阶段压缩为何能守住 KV 缓存命中率，并对比技能按需加载与主流外部记忆架构。',
      topics: [
        '长上下文注意力衰减现象与多云 Prompt Caching 写入及分档定价模型',
        '保持前缀字节稳定以复用 KV Cache 的五项工程原则与账单拆解',
        '上下文治理策略：延迟清扫（LazySweep）、工具结果清理与只截断式压缩',
        '技能按需加载（SKILL.md 渐进披露）与外部技能包的供应链安全审查',
        '外部记忆架构对比（Letta、Mem0、Graphiti 双时态图谱）与混合检索'
      ],
      embeddedLabs: [{ id: 'calc-6', mode: '', label: 'Agent 上下文窗口、KV 命中率与成本仿真器' }],
      keywords: [
        '上下文工程', 'Context Engineering', 'Context Rot', '上下文腐烂', 'Chroma', 'KV Cache',
        'Prompt Cache', 'Anthropic Prompt Caching', 'Gemini 4 Prompt Caching', '1.25x', '三云 1.25x', '272K 分档计费', 'OpenAI Prompt Caching',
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
      summary: '梳理 Agent 工具互联协议 MCP（从有状态到无状态演进、技能集成与 OAuth 鉴权）与跨智能体协作协议 A2A，并对比容器、用户态内核与 MicroVM 等五级执行沙箱的隔离边界。',
      topics: [
        'MCP 协议演进：无状态传输架构、工具规范扩展与常见协议安全风险',
        '开放标准生态（Skills over MCP、OpenEnv、OpenSandbox）与 OAuth 2.1 防护',
        '跨智能体协作协议 A2A：签名能力卡片（Agent Card）与异步任务状态机',
        '五级代码执行沙箱对比（Docker、gVisor、Firecracker、Wasm）与隔离加固'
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
      summary: '分析三类高频垂直 Agent 的外围工程设计：代码编辑 Agent 的工具原语、停机验证与工作树隔离，GUI 计算机操作 Agent 的界面定位与长程执行，以及全双工语音交互的打断与低延迟管线。',
      topics: [
        'Coding Agent 运行时设计：事件流循环、并发工具调度与脚手架开销对比',
        '代码编辑原语选择、测试验证不对称问题与 git worktree 并行隔离',
        'GUI 与计算机操作 Agent：界面元素定位、跨桌面操作与长程持久任务',
        '事件驱动异步交互与全双工音视频 Agent 的实时打断及延迟控制'
      ],
      embeddedLabs: [],
      keywords: [
        'Coding Harness', 'SWE-agent', 'ACI', 'OpenHands', 'OpenHands v1.73.1', 'EventStream', 'Claude Code', 'Claude Code v2.1.358',
        'OpenCode v2.7.0', 'Grok Build', 'Devin Desktop', 'Antigravity CLI', 'DiffScope', 'arXiv:2612.39844',
        'queryLoop', 'isConcurrencySafe', 'Codex CLI', 'HarnessTax', 'Scaffold Effect', 'ProcPilot', 'Verification-Stopping Asymmetry', 'RepoDiet', 'PurpAgent',
        'OpenAI Harness Engineering', 'Golden Principles', '核心工程原则', 'AGENTS.md', '清债 GC Agent', 'GC Agent', 'Agent-First', 'LSP Diagnostic', 'Search-Replace', 'Unified Diff', 'LibCST',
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
      summary: '从多智能体协作的通信与 Token 成本权衡出发，分析单 Agent 与多 Agent 分工边界、编排图设计与产物交接，并梳理可执行环境下的 Agentic RL、树搜索及非权重持续改进机制。',
      topics: [
        '多智能体上下文成本权衡、并发协作失效模式与任务分工图设计',
        '可执行环境下的 Agentic RL、测试时树搜索与自动化任务环境构建',
        '系统持续改进的四类载体：知识库、指令提示、确定性代码与模型权重',
        '提示词反思优化（DSPy、GEPA）、运行时工具自建与离线门禁回归'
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
      summary: '建立面向实际业务发布的 Agent 评测、可观测性与安全体系：分析基准饱和后的越界与维护性评测，推导 pass^k 与裁判偏差校正，规范 OTel 遥测字段，并梳理供应链防护与 CaMeL 隔离防线。',
      topics: [
        '四层 Agent 评测体系与基准饱和审计：越界修改、行为差分与过拟合识别',
        '长期代码维护质量与生成代码安全漏洞基准评测方法',
        '可靠性代数（pass^k、Cohen’s κ、Rogan–Gladen）与 OpenTelemetry 遥测规范',
        '供应链劫持防护、失控监控评估与控制流/数据流硬隔离安全架构 CaMeL'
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
      summary: '面向应用开发者的实战入门：梳理对话消息与工具调用协议、SSE 流式拼接和严格 JSON 输出，给出不依赖框架的 55 行可运行 ReAct Agent，并端到端拆解文档解析、混合检索与权限过滤 RAG 流水线。',
      topics: [
        'LLM API 协议、Prompt 结构设计与严格 JSON Schema 结构化输出入门',
        '零框架 55 行可运行 ReAct Agent：JSON 错误自修复与 tool_call_id 配对',
        'RAG 全链路工程：版面解析、父子与 AST 分块、混合召回与交叉编码精排',
        '上下文增强分块、文档级 ACL 权限过滤、召回评测与长上下文缓存选型'
      ],
      embeddedLabs: [{ id: 'lab-rag', mode: '', label: 'RAG 分块检索 vs 长上下文缓存权衡计算器' }],
      keywords: [
        'LLM 应用入门', 'Prompt Engineering', 'Prompt 工程', 'Tool Calling', 'Function Calling',
        'tool_call_id', 'finish_reason', 'Structured Output', 'json_schema', 'Pydantic',
        '50 行 Agent', 'ReAct', 'SSE', 'RAG', 'RAG 生产部署', 'Docling', 'Docling v2.159', 'MinerU', 'MinerU 4.5', 'LlamaParse',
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
      summary: '覆盖多租户 Web/App 端到端上线环节：拆解多通道 SSE 与 AG-UI 流式协议、断连恢复与人工审批，实现输入输出护栏、可逆 PII 脱敏与用户态权限透传，并客观对比裸 SDK 与主流 Agent 框架。',
      topics: [
        '前后端流式 UX：SSE 断线续传、AG-UI 协议、取消中断清理与人工审批（HITL）',
        '输入输出护栏、可逆 PII 隐私脱敏与 RFC 8693 用户态令牌透传',
        'LLM 网关运维与成本治理：模型分级路由、令牌桶限流与跨厂商熔断',
        '裸 SDK 与主流框架（MAF、Pydantic AI、LangGraph、ADK）选型及上线评测'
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
      summary: '集中收录 13 个纯前端确定性计算实验室，按入门、工程落地与前沿三档筛选，覆盖采样分布、KV Cache 步进、单卡与集群屋顶线、5D 并行与 LoRA、PD 分离、推理 RL、上下文缓存成本与 RAG 权衡。',
      topics: [
        'Lab 0A (L0–L1): 解码采样分布与信息熵实验室（Temperature、Top-k、Top-p 与 Min-p）',
        'Lab 0B (L0–L1): Prefill 与 Decode 张量形状与 KV Cache 步进器',
        'Lab 1 (L2): 显存、KV Cache 与屋顶线估算器（涵盖消费级与数据中心加速卡）',
        'Lab 2 (L3): 5D 分布式并行、激活重算与单机 LoRA/QLoRA 显存计算器',
        'Lab 3–5 (L3): PD 分离时序、MLA/RoPE/MoE 路由与推理 RL 策略动力学实验室',
        'Lab 6–9 (L2–L3): Agent KV 成本、投机解码拐点、集合通信延迟与 pass^k 裁判校准',
        'Lab 10 (L2): 5 场景 ReAct 与 Harness 轨迹步进及护栏消融回放器',
        'Lab 11 (L2): RAG 分块检索与长上下文缓存四架构成本延迟权衡计算器'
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
      summary: '说明本站独立编写定位与对李博杰《深入理解 AI Agent》及《深入理解 AI Infra》两部开源著作的方法论致谢，提供可复制 BibTeX 引用，以及全站经核验的一手论文、硬件手册与协议规范索引。',
      topics: [
        '本站独立编写说明与方法论致谢（Colophon）',
        '李博杰两部开源姊妹著作介绍及 2025 同主题中文译著消歧',
        '可直接复制使用的 BibTeX 学术引用格式',
        '按 Track A / B / C 分类的一手论文、硬件规格与协议规范反链索引'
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
      summary: '在代码补全、事实问答与中文创作预设下实时调节 Temperature、Top-k、Top-p 与 Min-p，观察候选 Token 概率重分布、截断边界、香农熵 H（bits）与有效词表大小 2^H。'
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
      summary: '单步推进主流稠密与 MLA 模型的自回归生成过程，实时查看 Q/K/V 张量形状演变与 KV Cache 累积显存，对比开关 KV 缓存时的 O(S²) 重算倍率。'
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
      summary: '覆盖消费级显卡（RTX 4090/5090、M4 Max）与主流数据中心加速卡（H100 至 Vera Rubin、MI455X、Ironwood TPU），实时核算屋顶线拐点、KV Cache 占用与最大并发批大小。'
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
      summary: '支持单机 LoRA/QLoRA 微调与万卡级 5D 并行配置，精确核算参数、梯度、优化器与选择性激活重算的显存占用，并拆解单步计算与通信耗时。'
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
      summary: '在相同请求到达率下对比静态批、分块预填充与 PD 分离的 TTFT/ITL 时序甘特图，支持按层流水 KV 迁移与 Host DRAM/RDMA 分层卸载建模。'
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
      summary: '量化对比 MHA、GQA 与 MLA 在 Prefill 阶段的计算量与 Decode 阶段的访存压缩倍率，同时支持 YaRN 频率外推斜坡与 MoE 路由负载分析。'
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
      summary: '在相同 Rollout 样本下对比 RLOO、GRPO、Dr.GRPO、DAPO、GSPO 与 CISPO 的优势估计与梯度行为，并验证 Schulman KL、TIS 与 Score Centering 训推失配校正。'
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
      summary: '模拟多轮工具调用的前缀缓存命中率，覆盖 Anthropic、Gemini 4 与 OpenAI GPT-6.x 分档计费模型，并定量对比延迟清扫、只截断压缩与滑动窗口的成本差异。'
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
      summary: '对比短上下文稠密模型的高并发退化边界、长上下文场景下的持续加速收益，以及 MoE 模型在专家并集效应下的非单调投机解码曲线。'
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
      summary: '在 NVLink、InfiniBand、RoCEv2 与 UEC 拓扑下计算 Ring、Tree、NVLS 与 SHARP 的通信延迟、有效总线带宽与交叉点，并评估 MoE All-to-All 传输与 SM 占用开销。'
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
      summary: '量化多步任务的 pass@k 与 pass^k 差异及约束解码收益，并提供 2×2 混淆矩阵下的 Cohen’s κ 一致性与 Rogan–Gladen 真实通过率偏差校正。'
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
      summary: '覆盖入门 ReAct 握手及 OOM 排障、提示注入、协议劫持与跨厂商思考块续传等 5 个真实场景，支持单步回放与护栏开启/关闭对照。'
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
      summary: '根据文档总量、分块长度、Top-K、日查询量与精排开关，核算 HNSW 索引内存、查询延迟与月度成本，辅助在长上下文缓存与各类 RAG 架构间做定量选型。'
    }
  ];

  var LEARNING_ROUTES = [
    {
      id: 'all',
      name: '全部章节（完整目录顺序）',
      shortName: '完整目录',
      badge: 'L0 → L3 · 全部',
      audience: '全栈系统性通读与按需检索',
      description: '按完整目录顺序浏览全站 27 篇章节（基础前置、AI Infra、模型训练与 Agent 机制）、13 个交互实验室与参考文献。',
      chapters: []
    },
    {
      id: 'starter-0-to-1',
      name: '零基础入门（0→1 全栈上手）',
      shortName: '0→1 入门',
      badge: 'L0 → L1 · 11 章',
      audience: '后端 / 全栈 / 非 AI 背景工程师',
      description: '从 Token、Transformer、KV Cache 与 GPU 基础起步，动手跑通 50 行 Agent、基础 RAG、本地部署与 LoRA 微调，再衔接推理引擎与全栈应用工程。',
      chapters: ['overview', 'f1', 'f2', 'f3', 'c7', 'a8', 'b7', 'a1', 'a3', 'c1', 'c8']
    },
    {
      id: 'small-team-prod',
      name: '中小团队生产落地（1–8 卡实战）',
      shortName: '中小团队落地',
      badge: 'L1 → L2 · 12 章',
      audience: '创业团队 / 应用工程 / 中小算力平台工程师',
      description: '面向 1–8 卡自建与商业 API 混合部署场景：覆盖 K8s 推理平台、本地量化、LoRA 微调、通用评测、RAG 工程、流式 UX 护栏与上线安全评估。',
      chapters: ['overview', 'f1', 'f3', 'a3', 'a7', 'a8', 'b7', 'b8', 'c7', 'c8', 'c2', 'c6']
    },
    {
      id: 'infra-pro',
      name: 'AI Infra 推理与集群精通',
      shortName: 'AI Infra 精通',
      badge: 'Track A · 10 章',
      audience: 'AI Infra / 推理引擎 / Kernel / 算力平台工程师',
      description: '从 GPU 屋顶线起步，经推理引擎内核、K8s 平台与多模态部署，深入 FlashAttention 算子、PD 分离、Wide-EP、高速互联与万卡运维。',
      chapters: ['overview', 'f3', 'a1', 'a3', 'a7', 'a8', 'a2', 'a4', 'a5', 'a6']
    },
    {
      id: 'train-pro',
      name: '模型架构、预训练与 RLVR 精通',
      shortName: '模型训练精通',
      badge: 'Track B · 11 章',
      audience: '模型架构 / 预训练 / 后训练与 RL 工程师',
      description: '从分词与标准 Transformer 出发，先掌握最小训练循环、PEFT 微调与通用评测，再深入 MLA 与 MoE 架构、5D 并行、低精度优化器、RLVR 与规模化 RL 设施。',
      chapters: ['overview', 'f1', 'f2', 'b7', 'b8', 'b1', 'b2', 'b3', 'b4', 'b5', 'b6']
    },
    {
      id: 'agent-pro',
      name: 'Agent Harness、协议与安全精通',
      shortName: 'Agent 精通',
      badge: 'Track C · 10 章',
      audience: 'Agent 系统 / AI 应用平台 / 评测与安全工程师',
      description: '从 50 行 Agent 与基础 RAG 起步，逐步深入 Harness 与约束解码、KV 缓存与记忆、流式 UX 护栏、MCP/A2A 沙箱、垂直领域 Agent、Agentic RL 与安全防线。',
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
      definition: 'GPU 微架构四核心要素：SM 流多处理器以 32 线程 Warp 为 SIMT 调度单位，通过容量小、极高速的片上 SRAM（Shared Memory）缓解片外 HBM 带宽瓶颈。'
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
      definition: '推理引擎在每个解码步（而非整批结束）动态插入新请求并释放已完成请求槽位，消除长短请求互相等待造成的调度气泡。'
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
      definition: '硬件位翻转引发无 ECC 报错也无异常退出的错误计算输出（约 99% 为有限数值偏差而非 NaN），需依赖确定性 GEMM 金丝雀巡检捕获。'
    },
    {
      term: 'Compute Capability (SM103/SM107)',
      zh: 'GPU 计算能力架构代号（SM103/SM107）',
      level: 'L2',
      track: 'infra',
      chapterId: 'a1',
      anchor: 'a1-gpu-specs',
      definition: 'NVIDIA CUDA 指令集与微架构代号，用于区分硬件代际特性：如 B200 为 SM100、GB300 为 SM103、Vera Rubin 为 SM107；特定架构后缀编译的内核二进制不可跨代运行。'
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
      definition: '去 Critic 的组内相对优势策略优化家族：GRPO 以组均值归一化基线，DAPO/GSPO 改进截断与序列级重要性采样，GDPO 解耦多奖励归一化避免梯度退化。'
    },
    {
      term: 'RLVR',
      zh: '可验证奖励强化学习',
      level: 'L2',
      track: 'training',
      chapterId: 'b4',
      anchor: 'rlvr',
      definition: '以数学判题、单元测试或形式化证明器等客观可验证信号替代主观偏好打分的强化学习方法，是长思维链推理能力提升的核心机制。'
    },
    {
      term: 'BPB (Bits-Per-Byte)',
      zh: '词表无关每字节比特压缩率',
      level: 'L2',
      track: 'training',
      chapterId: 'b8',
      anchor: '',
      definition: '按原始 UTF-8 字节数归一化的交叉熵指标（L_nats / (ln 2 · bytes/token)），消除词表大小与分词器带来的口径差异，适合跨模型家族公平评测。'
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
      definition: '结合块内双向去噪与块间因果注意力的混合生成架构，单次前向可并行更新多个 Token，在保留长上下文与推理能力的同时提高解码吞吐。'
    },
    {
      term: 'Score Centering',
      zh: '得分中心化（加法型训推失配校正）',
      level: 'L3',
      track: 'training',
      chapterId: 'b6',
      anchor: 'b6-weight-sync-tis',
      definition: '无超参数的加法型训推失配校正方法：在采样候选集合上减去采样器期望得分，与乘性重要性采样（TIS/MIS）互补，用于稳定 RLVR 训练。'
    },

    /* Track C · Agent Engineering (L0–L3) */
    {
      term: 'Tool Calling',
      zh: '函数 / 工具调用协议',
      level: 'L0',
      track: 'agent',
      chapterId: 'c7',
      anchor: '',
      definition: '模型根据注入的 JSON Schema 工具声明生成结构化 tool_calls（附带 tool_call_id），由外部运行时执行并返回 role:"tool" 观测的交互循环。'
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
      definition: '将外部私有知识库按语义、层级或 AST 切块建索引，查询时动态召回相关片段注入上下文，以降低幻觉并突破参数知识时效限制的检索架构。'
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
      definition: '保持多轮提示词前缀字节级不可变以复用 90%+ KV 缓存（降本 5×+）；LazySweep 延迟标记清扫过时工具输出，避免频繁改写前缀导致缓存失效。'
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
      definition: '微软整合 AutoGen 与 Semantic Kernel 推出的统一 Agent 开发框架，内置循环预算控制、MCP/A2A/AG-UI 协议支持、信息流标签透传与轻量执行隔离。'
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
