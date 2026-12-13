/* ==========================================================================
   LLM Engineering Guide — Shared Namespace, Manifest & Helpers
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
      subtitle: 'Orientation & First Principles',
      accent: 'primary',
      collapsible: false
    },
    {
      id: 'infra',
      code: 'A',
      name: 'Track A · AI Infra',
      subtitle: '硬件约束、算子与推理系统',
      accent: 'infra',
      collapsible: true
    },
    {
      id: 'training',
      code: 'B',
      name: 'Track B · 模型训练',
      subtitle: '架构演进、5D 并行与推理 RL',
      accent: 'training',
      collapsible: true
    },
    {
      id: 'agent',
      code: 'C',
      name: 'Track C · Agent 机制',
      subtitle: 'Harness、上下文工程、协议与安全',
      accent: 'agent',
      collapsible: true
    },
    {
      id: 'labs',
      code: 'LAB',
      name: '交互式工程实验室',
      subtitle: '6 大量化计算器 + ReAct 步进器',
      accent: 'teal',
      collapsible: false
    },
    {
      id: 'references',
      code: 'REF',
      name: '致谢与参考文献',
      subtitle: '李博杰原著致谢与论文索引',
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
      readMinutes: 12,
      roles: ['AI Infra / 系统工程师', '训练 / 算法工程师', '应用 / Agent 开发者'],
      summary: '从数据搬移（AI Infra）→ 架构与优化动力学（模型训练）→ 上下文经济学与可控闭环（Agent 机制）建立统一心智模型，提供角色阅读路线与 2024–2026 核心硬件/KV/成本关键数字速查。',
      topics: [
        '硅片到智能体统一工程栈',
        '数据搬移五问与物理下界',
        'Agent = Model + Harness 与五大模式',
        '三类工程师阅读路线',
        'Dense vs 2:4 稀疏算力与 GB/GiB 关键数字'
      ],
      embeddedLabs: [],
      keywords: [
        '导读', '统一工程栈', '数据搬移', '屋顶线', 'Roofline', 'MFU', 'MBU', '关键数字',
        '李博杰', 'Bojie Li', '深入理解 AI Infra', '深入理解 AI Agent',
        'Agent = Model + Harness', 'Agent = LLM + 上下文 + 工具', '学习路线', '阅读路线',
        'H100', 'H200', 'B200', 'GB200', 'GB300', 'NVL72', 'GB vs GiB',
        'KV Cache', '前缀缓存', '5.83x', '92.1%'
      ]
    },
    {
      id: 'a1',
      track: 'infra',
      code: 'A1',
      title: '硬件约束与屋顶线模型',
      subtitle: 'Hardware & Roofline First Principles',
      difficulty: 2,
      readMinutes: 18,
      roles: ['AI Infra / 系统工程师', '训练 / 算法工程师'],
      summary: '以数据搬移五问和屋顶线模型（Roofline）拆解 Hopper/Blackwell/Blackwell Ultra（H100→GB300 NVL72）的稠密算力、HBM3e 带宽墙、NVLink 4/5 超节点与 InfiniBand NDR/XDR、RoCEv2 互联约束。',
      topics: [
        'Dense vs 2:4 稀疏算力陷阱',
        'HBM3/HBM3e 带宽墙与屋顶线拐点',
        '数据搬移五问与 MFU/MBU 双因归因',
        'NVLink 4/5 与 72 卡超节点域',
        'InfiniBand NDR/XDR (SHARPv4) 与 RoCEv2'
      ],
      embeddedLabs: [{ id: 'calc-1', mode: 'roofline', label: 'Roofline 与算术强度估算器' }],
      keywords: [
        'AI Infra', 'Roofline', '屋顶线', '算术强度', 'Arithmetic Intensity', 'Ridge Point', '拐点',
        'Tensor Core', 'Dense', '2:4 Sparse', '稀疏算力陷阱', 'H100', 'H200', 'B200', 'HGX B200',
        'GB200 NVL72', 'GB300 NVL72', 'Hopper', 'Blackwell', 'HBM3', 'HBM3e', '内存墙', '数据搬移',
        'NVLink 4', 'NVLink 5', 'NVSwitch', 'InfiniBand NDR', 'XDR', 'Quantum-X800', 'SHARPv4',
        'RoCEv2', 'GPUDirect RDMA', 'Unified Bus', 'MFU', 'MBU'
      ]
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
      summary: '沿着 HBM→L2→SMEM/TMEM→寄存器层次，剖析 Online Softmax、FlashAttention-1/2/3/4（含 Blackwell SM100 FMA exp2 仿真、TMEM 与 2-CTA MMA）、FlashMLA、DeepGEMM 以及 Triton/CuTe-DSL/TileLang/Piecewise CUDA Graphs 编译运行时栈。',
      topics: [
        'GPU 存储层次与 SRAM 分块 (Tiling)',
        'Online Softmax 与 FlashAttention-1/2/3/4',
        'Blackwell SM100 TMEM、FMA exp2 与 CuTe-DSL',
        'FlashMLA 与 DeepGEMM 细粒度 FP8',
        'Triton / CUTLASS / TileLang / torch.compile / Piecewise CUDA Graphs'
      ],
      embeddedLabs: [],
      keywords: [
        'GPU 算子', 'Kernel', 'SRAM', 'SMEM', 'TMEM', 'Tiling', '分块', 'Online Softmax', '在线 Softmax',
        'FlashAttention', 'FlashAttention-2', 'FlashAttention-3', 'FlashAttention-4', 'TMA', 'WGMMA',
        'Warp Specialization', 'SM90', 'SM100', '2-CTA MMA', 'tcgen05', 'FMA exp2', 'FlashMLA',
        'DeepGEMM', 'Triton', 'CUTLASS', 'CuTe', 'CuTe-DSL', 'TileLang', 'torch.compile',
        'TorchInductor', 'CUDA Graph', 'Piecewise CUDA Graph', '算子融合'
      ]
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
      summary: '定量证明 Prefill（算力受限，TTFT）与 Decode（带宽受限，TPOT/ITL）的本质差异，精算 MHA/GQA/MLA/Hybrid-GDN 的 KV Cache 显存，并深入 PagedAttention、连续批处理、Chunked Prefill、RadixAttention 与 vLLM V1/SGLang/TRT-LLM 对比。',
      topics: [
        'Prefill vs Decode 算术强度与 TTFT/TPOT/ITL',
        'MHA / GQA / MLA / Hybrid-GDN 精确 KV 账本',
        'PagedAttention 虚拟分页与写时复制',
        'Continuous Batching 与 Chunked Prefill (Sarathi-Serve)',
        'RadixAttention 前缀缓存与 vLLM V1 / SGLang / TRT-LLM'
      ],
      embeddedLabs: [{ id: 'calc-1', mode: 'kv', label: 'KV Cache 与最大批大小估算器' }],
      keywords: [
        '推理引擎', 'Prefill', 'Decode', 'TTFT', 'TPOT', 'ITL', 'SLO', 'KV Cache', '显存管理',
        'PagedAttention', 'vLLM', 'vLLM V1', 'Continuous Batching', '连续批处理', 'Chunked Prefill',
        'Sarathi-Serve', '分块预填充', 'Prefix Caching', '前缀缓存', 'RadixAttention', 'SGLang',
        'TensorRT-LLM', 'MLA', 'GQA', 'MHA', 'Hybrid GDN'
      ]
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
      summary: '深入 2025–2026 生产级推理前沿：PD 分离（DistServe / Mooncake FAST 2025 / NVIDIA Dynamo+NIXL）、无损投机解码（EAGLE-2/3 与 MTP/DSpark 及高并发盈亏拐点）、FP8 与 Blackwell OCP MXFP4 vs NVFP4 量化，以及 Wide-EP MoE 服务（DP-Attention、DeepEP、EPLB、DBO）。',
      topics: [
        'PD 分离：DistServe、Mooncake 与 NVIDIA Dynamo + NIXL',
        '无损投机解码：拒绝采样、EAGLE-3 与 MTP/DSpark',
        '量化演进：SmoothQuant/AWQ/FP8 与 MXFP4 vs NVFP4',
        'Wide-EP MoE 服务：DP-Attention、DeepEP、EPLB 与 DBO'
      ],
      embeddedLabs: [{ id: 'calc-3', mode: '', label: 'PD 分离与 Prefill/Decode 时序仿真器' }],
      keywords: [
        'PD 分离', 'Prefill-Decode Disaggregation', 'DistServe', 'Mooncake', 'NVIDIA Dynamo', 'NIXL',
        'LMCache', 'Speculative Decoding', '投机解码', '推测解码', '拒绝采样', 'EAGLE-2', 'EAGLE-3',
        'MTP', 'DSpark', '量化', 'Quantization', 'SmoothQuant', 'GPTQ', 'AWQ', 'FP8',
        'OCP MXFP4', 'NVFP4', 'E2M1', 'E4M3', 'E8M0', 'Wide-EP', 'MoE 推理', 'DP-Attention',
        'DeepEP', 'EPLB', 'Dual-Batch Overlap', 'DBO'
      ]
    },
    {
      id: 'b1',
      track: 'training',
      code: 'B1',
      title: '现代大模型架构演进：MLA、原生稀疏与混合线性注意力',
      subtitle: 'Modern LLM Architecture Frontiers: MLA, Sparse & Hybrid Attention',
      difficulty: 3,
      readMinutes: 22,
      roles: ['训练 / 算法工程师', 'AI Infra / 系统工程师'],
      summary: '从硬件显存与带宽约束出发，解析 Pre-Norm/Zero-Centered RMSNorm、SwiGLU、QK-Norm、RoPE/YaRN、DeepSeek MLA（解耦 RoPE 与权重吸收）、原生稀疏注意力（NSA/MoBA/DSA）、混合线性注意力（Mamba-2/Nemotron-H、Gated DeltaNet 与 Qwen3-Next 3:1）及无辅助损失 MoE 路由。',
      topics: [
        'Zero-Centered RMSNorm、SwiGLU 与 QK-Norm',
        'RoPE 与 YaRN NTK-by-parts 长上下文外推',
        'MLA 潜变量压缩、解耦 RoPE 与解码权重吸收',
        '可训练原生稀疏注意力：NSA、MoBA 与 DeepSeek-V3.2 DSA',
        'Mamba-2 / Gated DeltaNet 3:1 混合架构与无辅助损失 MoE'
      ],
      embeddedLabs: [{ id: 'calc-4', mode: '', label: 'Attention / RoPE-YaRN / MoE 路由实验室' }],
      keywords: [
        '模型架构', 'Transformer', 'Pre-Norm', 'RMSNorm', 'Zero-Centered RMSNorm', 'SwiGLU', 'QK-Norm',
        'RoPE', 'YaRN', 'ABF', 'NTK-by-parts', 'MHA', 'MQA', 'GQA', 'MLA', 'Multi-Head Latent Attention',
        '解耦 RoPE', '权重吸收', 'Weight Absorption', '稀疏注意力', 'NSA', 'Native Sparse Attention',
        'MoBA', 'DSA', 'DeepSeek Sparse Attention', 'Lightning Indexer', '线性注意力', '混合注意力',
        'Mamba-2', 'Nemotron-H', 'Gated DeltaNet', 'GDN', 'Qwen3-Next', 'KDA', 'MoE', 'DeepSeekMoE',
        '共享专家', 'Aux-Loss-Free', '无辅助损失负载均衡', '动态偏置'
      ]
    },
    {
      id: 'b2',
      track: 'training',
      code: 'B2',
      title: '预训练数据工程、缩放定律与 5D 分布式并行',
      subtitle: 'Pre-training Data, Scaling Laws & 5D Distributed Parallelism',
      difficulty: 3,
      readMinutes: 24,
      roles: ['训练 / 算法工程师', 'AI Infra / 系统工程师'],
      summary: '系统梳理 Chinchilla 与推理最优过训练、去重/FineWeb-Edu/DCLM/合成改写与 WSD 退火，并通过精确显存与通信公式拆解 5D 并行：ZeRO-1/2/3 与 PyTorch FSDP2（DTensor）、TP+SP、PP（1F1B/Interleaved/ZB1P/DualPipe/DualPipeV）、CP（Ring/Ulysses/USP）与 EP。',
      topics: [
        'Chinchilla 缩放定律 vs 推理最优过训练',
        '数据管线：去重、质量过滤、合成改写与 WSD 退火',
        'ZeRO-1/2/3 与 PyTorch FSDP2 (DTensor) 显存账本',
        'PP 气泡演化：1F1B → ZB1P → DualPipe / DualPipeV',
        'TP+SP、CP (Ring/Ulysses/USP) 与节点限制 EP'
      ],
      embeddedLabs: [{ id: 'calc-2', mode: '', label: '5D 分布式并行拓扑、显存与通信计算器' }],
      keywords: [
        '预训练', 'Pre-training', 'Scaling Law', '缩放定律', 'Chinchilla', '推理最优过训练',
        '数据工程', '去重', 'MinHash', 'FineWeb-Edu', 'DCLM', '合成数据', 'WSD', 'Mid-training',
        '退火', '5D 并行', '3D 并行', 'DP', 'ZeRO', 'ZeRO-1', 'ZeRO-2', 'ZeRO-3', 'FSDP2', 'DTensor',
        'TP', 'SP', 'Tensor Parallelism', 'Sequence Parallelism', 'PP', 'Pipeline Parallelism',
        '1F1B', 'Interleaved', 'ZB1P', 'ZeroBubble', 'DualPipe', 'DualPipeV', '流水线气泡',
        'CP', 'Context Parallelism', 'Ring Attention', 'Ulysses', 'USP', 'EP', 'Expert Parallelism',
        '节点限制路由'
      ]
    },
    {
      id: 'b3',
      track: 'training',
      code: 'B3',
      title: '低精度预训练、Muon/MuonClip 优化器与训练稳定性',
      subtitle: 'Low-Precision Training, Muon/MuonClip & Cluster Stability',
      difficulty: 3,
      readMinutes: 20,
      roles: ['训练 / 算法工程师', 'AI Infra / 系统工程师'],
      summary: '深入 DeepSeek-V3 FP8 E4M3 细粒度分块训练（1×128 / 128×128 与 WGMMA FP32 提升）和 Blackwell MXFP8/NVFP4 前沿，对比 AdamW 与正交动量优化器 Muon / Kimi K2 MuonClip（QK-Clip τ=100），并给出 Loss Spike 诊断与异步容错体系。',
      topics: [
        'DeepSeek-V3 FP8 E4M3 细粒度分块与 FP32 累加修复',
        'Blackwell MXFP8 与 NVFP4 预训练前沿',
        'AdamW vs Muon (Newton-Schulz 正交化)',
        'Kimi K2 MuonClip (QK-Clip τ=100) 破解万亿规模 Logit 爆炸',
        'Loss Spike 排查、异步 Checkpoint 与 Straggler 弹性恢复'
      ],
      embeddedLabs: [],
      keywords: [
        '低精度训练', 'FP8 训练', 'E4M3', '1x128', '128x128', 'WGMMA', 'FP32 累加', 'MXFP8',
        'NVFP4 训练', '优化器', 'AdamW', 'Muon', 'Newton-Schulz', '牛顿-舒尔茨', 'Moonlight',
        'MuonClip', 'Kimi K2', 'QK-Clip', 'Attention Logit 爆炸', '训练稳定性', 'Loss Spike',
        'z-loss', 'QK-Norm', '异步 Checkpoint', 'Straggler', '掉队者', '弹性容错', 'MegaScale', 'TorchFT'
      ]
    },
    {
      id: 'b4',
      track: 'training',
      code: 'B4',
      title: '后训练对齐、推理强化学习（RLVR）与异步 RL 基础设施',
      subtitle: 'Post-Training, Reasoning RL (RLVR) & Async RL Infrastructure',
      difficulty: 3,
      readMinutes: 25,
      roles: ['训练 / 算法工程师', 'AI Infra / 系统工程师', '应用 / Agent 开发者'],
      summary: '贯通预训练→Mid-training→SFT→RL 四阶段，精讲 PPO/DPO/SimPO 与 2025–2026 推理 RLVR 演进（GRPO→DAPO→Dr.GRPO→GSPO 序列级重要性采样破解 MoE RL 崩溃）、DeepSeek-R1 蒸馏，以及 veRL/OpenRLHF vs slime+APRIL / AReaL 异步分离 RL 基础设施。',
      topics: [
        '训练四阶段全景与 PPO / DPO / SimPO 对照',
        'RLVR 演进：GRPO → DAPO → Dr.GRPO → GSPO 数学推导',
        'DeepSeek-R1 四阶段管线与小模型蒸馏',
        '同步混部 (veRL/OpenRLHF) vs 异步分离 (AReaL / slime+APRIL)',
        '训推精度失配 (TIS) 与 Agentic RL (ARLT)'
      ],
      embeddedLabs: [{ id: 'calc-5', mode: '', label: '推理 RL（GRPO/DAPO/Dr.GRPO/GSPO）动力学实验室' }],
      keywords: [
        '后训练', 'Post-Training', '对齐', 'Alignment', 'SFT', 'RLHF', 'PPO', 'DPO', 'SimPO',
        '推理强化学习', 'Reasoning RL', 'RLVR', '可验证奖励', 'GRPO', 'DAPO', 'Clip-Higher',
        'Dynamic Sampling', 'Dr.GRPO', '长度偏差', 'GSPO', '序列级重要性采样', 'MoE RL',
        'DeepSeek-R1', '蒸馏', 'Distillation', 'Test-Time Compute', 'PRM', 'ORM', 'RL Infra',
        'veRL', 'HybridFlow', 'OpenRLHF', 'slime', 'APRIL', 'AReaL', '异步 RL', 'TIS',
        'Agentic RL', 'ARLT'
      ]
    },
    {
      id: 'c1',
      track: 'agent',
      code: 'C1',
      title: 'Agent 核心循环、Harness 工程与约束解码',
      subtitle: 'Agent Core Loop, Harness Engineering & Constrained Decoding',
      difficulty: 2,
      readMinutes: 18,
      roles: ['应用 / Agent 开发者', 'AI Infra / 系统工程师'],
      summary: '从 Agent = LLM + 上下文 + 工具 与生产态 Model + Harness 出发，系统拆解五大设计模式、工具调用与思考块回传协议、约束解码内核（FSM/PDA、Compressed FSM、XGrammar 自适应掩码缓存），以及 Anthropic 五种确定性工作流与自主智能体的选型边界。',
      topics: [
        'Agent = Model + Harness 与五大贯穿设计模式',
        '工具调用模板、并行调用与 Thinking Token 回传约束',
        '约束解码内核：Outlines、Compressed FSM 与 XGrammar',
        'Anthropic 五种确定性工作流 vs 自主 ReAct 循环'
      ],
      embeddedLabs: [{ id: 'react-stepper', mode: '', label: 'ReAct / Harness 轨迹步进与消融回放器' }],
      keywords: [
        'Agent', '智能体', 'Agent = LLM + 上下文 + 工具', 'Agent = Model + Harness', 'Harness 工程',
        'ReAct', '五大设计模式', '提议者—审核者', '渐进式披露', '只增不改', '边界集', '最小 diff',
        '工具调用', 'Tool Calling', 'Function Calling', 'Chat Template', 'Thinking Token',
        'reasoning_content', '约束解码', 'Constrained Decoding', 'Structured Outputs', 'FSM', 'PDA',
        'Outlines', 'Compressed FSM', 'XGrammar', '自适应掩码缓存', 'Anthropic Workflows', '工作流', '自主智能体'
      ]
    },
    {
      id: 'c2',
      track: 'agent',
      code: 'C2',
      title: '上下文工程、KV-Cache 亲和设计与分层记忆系统',
      subtitle: 'Context Engineering, KV-Cache Hygiene & Memory Hierarchies',
      difficulty: 2,
      readMinutes: 20,
      roles: ['应用 / Agent 开发者', 'AI Infra / 系统工程师'],
      summary: '揭示 Chroma Context Rot 注意力衰减机制与 Manus KV-Cache 五大工程铁律（稳定前缀、Logit 工具掩码、文件系统外存、todo.md 复述、保留错误轨迹），结合 Anthropic 分层压缩与 Agent Skills 渐进式披露、四层记忆架构及 Agentic Hybrid RAG。',
      topics: [
        'Chroma Context Rot 与有限注意力预算',
        'Manus KV-Cache 亲和五大铁律（5.83× 成本差异根因）',
        'Anthropic 分层压缩、渐进式披露与 Agent Skills',
        '四层记忆体系：Letta/MemGPT、Mem0、Zep/Graphiti 与文件系统',
        'Agentic Hybrid RAG（BM25 + Dense + RRF + Rerank）'
      ],
      embeddedLabs: [{ id: 'calc-6', mode: '', label: 'Agent 上下文窗口、KV 命中率与成本仿真器' }],
      keywords: [
        '上下文工程', 'Context Engineering', 'Context Rot', '上下文腐烂', 'Chroma', 'KV Cache',
        'Prompt Cache', '前缀稳定性', 'Manus', 'Logit Masking', '工具掩码', '文件系统作为上下文',
        'todo.md', '复述机制', '错误轨迹', 'Compaction', '上下文压缩', 'Progressive Disclosure',
        'Agent Skills', '子 Agent 隔离', '记忆系统', 'Memory', 'Working Memory', 'Episodic',
        'Semantic', 'Procedural', 'Letta', 'MemGPT', 'Mem0', 'Zep', 'Graphiti', 'Agentic RAG',
        '混合检索', 'BM25', 'RRF', 'Rerank'
      ]
    },
    {
      id: 'c3',
      track: 'agent',
      code: 'C3',
      title: 'Agent 互操作协议（MCP/A2A）、安全沙箱与编码/GUI 智能体',
      subtitle: 'Protocols (MCP/A2A), Sandboxes & Coding/GUI Agents',
      difficulty: 2,
      readMinutes: 20,
      roles: ['应用 / Agent 开发者', 'AI Infra / 系统工程师'],
      summary: '详解纵向工具协议 MCP（2025 Streamable HTTP + OAuth 2.1 及 2026-07-28 正式版无状态 MRTR 演进）与横向跨组织协议 A2A v1.0，对比 Docker/gVisor/Firecracker MicroVM 隔离边界，剖析 SWE-agent ACI、OpenHands EventStream、Claude Code/Codex 及异步/全双工语音/GUI 智能体。',
      topics: [
        'MCP 纵向协议：2025 Streamable HTTP 与 2026-07-28 无状态 MRTR',
        'A2A v1.0 横向协议：Agent Card、Task/Artifact 与三绑定',
        '执行沙箱谱系：Docker vs gVisor vs Firecracker MicroVMs',
        'Coding Harness：SWE-agent ACI、OpenHands 与 Claude Code/Codex',
        '异步事件驱动、全双工语音与 Computer Use GUI Agent'
      ],
      embeddedLabs: [],
      keywords: [
        'MCP', 'Model Context Protocol', 'JSON-RPC 2.0', 'Tools', 'Resources', 'Prompts',
        'Streamable HTTP', 'OAuth 2.1', 'MRTR', '2026-07-28', 'SEP-2567', 'SEP-2575', 'SEP-2322', '无状态 MCP', 'A2A', 'Agent2Agent',
        'agent-card.json', 'Task', 'Artifact', 'Linux Foundation', '沙箱', 'Sandbox', 'Docker',
        'gVisor', 'Firecracker', 'MicroVM', 'Kata', 'E2B', 'Modal', 'Coding Agent', 'SWE-agent',
        'ACI', 'OpenHands', 'EventStream', 'CodeAct', 'Claude Code', 'Codex CLI', '事件驱动',
        '异步 Agent', '全双工语音', 'Computer Use', 'GUI Agent', 'Grounding', 'VLA'
      ]
    },
    {
      id: 'c4',
      track: 'agent',
      code: 'C4',
      title: '多智能体协同经济学、评测体系、持续进化与安全防线',
      subtitle: 'Multi-Agent Economics, Evaluation, Continual Evolution & Security',
      difficulty: 2,
      readMinutes: 20,
      roles: ['应用 / Agent 开发者', '训练 / 算法工程师'],
      summary: '从上下文经济学权衡多智能体编排（+90.2% 收益 vs 15× Token 成本），梳理四类持续进化载体、新一代评测基准（SWE-bench Pro/Terminal-Bench/OSWorld 2.0/τ-bench pass^k/BFCL V4/METR）、OpenTelemetry GenAI，以及“致命三元组”与 Google DeepMind CaMeL 结构化安全防御。',
      topics: [
        '多 Agent 编排经济学：Orchestrator-Worker vs Handoffs',
        '持续进化四载体（知识/指令/程序/参数）与睡眠学习',
        '现代评测：SWE-bench Pro、Terminal-Bench、τ-bench pass^k 与 Judge 偏置',
        'OpenTelemetry GenAI 可观测性（Development 演进注意）',
        '安全纵深防御：致命三元组、EchoLeak 与 CaMeL 能力解释器'
      ],
      embeddedLabs: [],
      keywords: [
        '多智能体', 'Multi-Agent', 'Orchestrator-Worker', 'Handoffs', '上下文经济学',
        '持续进化', 'Continual Evolution', '睡眠学习', '评测', 'Evaluation', 'SWE-bench Pro',
        'Terminal-Bench', 'OSWorld', 'τ-bench', 'pass^k', 'pass@k', 'BFCL V4', 'METR',
        'LLM-as-a-Judge', '可观测性', 'Observability', 'OpenTelemetry', 'OTel GenAI', 'gen_ai',
        '安全', 'Security', '提示注入', 'Prompt Injection', 'Lethal Trifecta', '致命三元组',
        'EchoLeak', 'CVE-2025-32711', 'CaMeL', '能力解释器', '最小权限', '人工审批'
      ]
    },
    {
      id: 'labs',
      track: 'labs',
      code: 'LAB',
      title: '交互式工程实验室',
      subtitle: 'Interactive LLM Engineering Calculators & Visualizers',
      difficulty: 2,
      readMinutes: 15,
      roles: ['AI Infra / 系统工程师', '训练 / 算法工程师', '应用 / Agent 开发者'],
      summary: '集中提供 6 大纯前端确定性量化计算器（Roofline/KV、5D 并行、PD 分离、Attention/RoPE/MoE、推理 RL、Agent KV 成本）与 ReAct/Harness 轨迹步进回放器，内置真实模型与硬件预设。',
      topics: [
        'Calc 1: 显存、KV Cache 与屋顶线估算器',
        'Calc 2: 5D 分布式并行拓扑与气泡计算器',
        'Calc 3: Prefill/Decode 与 PD 分离时序仿真器',
        'Calc 4: Attention 吸收、RoPE/YaRN 与 MoE 路由实验室',
        'Calc 5: 推理 RL (GRPO/DAPO/Dr.GRPO/GSPO) 实验室',
        'Calc 6: Agent 上下文与 KV 前缀成本仿真器',
        'Lab 7: ReAct / Harness 轨迹步进器'
      ],
      embeddedLabs: [],
      keywords: [
        '实验室', 'Labs', '计算器', 'Calculator', 'Roofline', 'KV Cache', '5D 并行', 'PD 分离',
        'Attention', 'MLA', 'RoPE', 'YaRN', 'MoE 路由', 'GRPO', 'DAPO', 'Dr.GRPO', 'GSPO',
        '上下文经济学', 'ReAct', 'Trajectory', '轨迹回放', '可视化', '仿真器'
      ]
    },
    {
      id: 'references',
      track: 'references',
      code: 'REF',
      title: '参考文献、原著致谢与延伸阅读',
      subtitle: 'References, Bojie Li Attribution & Further Reading',
      difficulty: 1,
      readMinutes: 10,
      roles: ['AI Infra / 系统工程师', '训练 / 算法工程师', '应用 / Agent 开发者'],
      summary: '说明本站独立原创定位与对李博杰两部 Apache-2.0 开源姊妹著作（《深入理解 AI Agent》与《深入理解 AI Infra》）的方法论致谢、可复制 BibTeX 引用，以及 Track A/B/C 全部 2024–2026 一手论文与官方规范索引。',
      topics: [
        '独立原创与方法论致谢（Colophon）',
        '李博杰两部开源姊妹篇与两部图灵译著',
        '可复制 BibTeX 引用格式',
        'Track A/B/C 分类一手论文与协议规范'
      ],
      embeddedLabs: [],
      keywords: [
        '参考文献', 'References', '原著致谢', 'Colophon', '李博杰', 'Bojie Li',
        '深入理解 AI Agent', '深入理解 AI Infra', '图解大模型', 'Hands-On LLM',
        '图解 DeepSeek 技术', 'BibTeX', 'Apache-2.0', 'arXiv', '论文索引', '延伸阅读', '学习路线'
      ]
    }
  ];

  var LAB_CATALOG = [
    {
      id: 'calc-1',
      code: 'LAB 1',
      title: '显存、KV Cache 与屋顶线估算器',
      track: 'infra',
      chapterId: 'a1',
      defaultMode: 'roofline',
      summary: '切换 H100/H200/B200/GB200/GB300 Dense 规格与 Llama-3 70B/DeepSeek-V3/Qwen3-Next 模型，实时计算屋顶线拐点、单 Token KV 字节、最大并发批大小与 Prefill/Decode 瓶颈判定。'
    },
    {
      id: 'calc-2',
      code: 'LAB 2',
      title: '5D 分布式并行拓扑、显存与通信计算器',
      track: 'training',
      chapterId: 'b2',
      defaultMode: '',
      summary: '配置 ZeRO/FSDP2、TP+SP、PP（1F1B/Interleaved/ZB1P/DualPipe）、CP（Ring vs Ulysses）与 EP，精确对比每卡静态显存、流水线气泡比例与跨节点通信瓶颈警告。'
    },
    {
      id: 'calc-3',
      code: 'LAB 3',
      title: 'Prefill/Decode 与 PD 分离时序仿真器',
      track: 'infra',
      chapterId: 'a4',
      defaultMode: '',
      summary: '在同一请求到达率下对比混部静态批、Chunked Prefill 与 PD 分离的 TTFT/ITL 时序甘特图、RDMA KV 传输耗时及最优 P:D GPU 配比。'
    },
    {
      id: 'calc-4',
      code: 'LAB 4',
      title: 'Attention、RoPE/YaRN 与 MoE 路由实验室',
      track: 'training',
      chapterId: 'b1',
      defaultMode: '',
      summary: '量化对比 MHA/GQA/MLA 解码权重吸收的 HBM 读取量、YaRN NTK-by-parts 频率分段斜坡，以及无辅助损失动态偏置 MoE 负载均衡收敛过程。'
    },
    {
      id: 'calc-5',
      code: 'LAB 5',
      title: '推理 RL（GRPO/DAPO/Dr.GRPO/GSPO）动力学实验室',
      track: 'training',
      chapterId: 'b4',
      defaultMode: '',
      summary: '交互式观察同一组 Rollout 在 GRPO、Dr.GRPO、DAPO 与 GSPO 下的组内优势、长度偏差（10× 惩罚失真）以及 MoE 离群 Token 下的序列级几何平均重要性采样比。'
    },
    {
      id: 'calc-6',
      code: 'LAB 6',
      title: 'Agent 上下文窗口、KV 命中率与成本仿真器',
      track: 'agent',
      chapterId: 'c2',
      defaultMode: '',
      summary: '模拟 20 轮以上多步工具调用的 KV 前缀缓存命中率，一键切换时间戳破坏前缀、工具重排与分层上下文压缩，量化 5.83× 账单暴涨与 Context Rot 区间。'
    },
    {
      id: 'react-stepper',
      code: 'LAB 7',
      title: 'ReAct / Harness 轨迹步进与消融回放器',
      track: 'agent',
      chapterId: 'c1',
      defaultMode: '',
      summary: '逐步回放生产级排障与多步工具调用的 Thought / Action / Observation / Harness Guardrail 轨迹，支持开关护栏消融对比。'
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
    version: '1.0.0',
    tracks: TRACKS,
    manifest: MANIFEST,
    labCatalog: LAB_CATALOG,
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

    getNeighbors: function (id) {
      if (!id) return { prev: null, next: null };
      var key = String(id).trim().toLowerCase();
      for (var i = 0; i < MANIFEST.length; i++) {
        if (MANIFEST[i].id === key) {
          return {
            prev: i > 0 ? MANIFEST[i - 1] : null,
            next: i < MANIFEST.length - 1 ? MANIFEST[i + 1] : null
          };
        }
      }
      return { prev: null, next: null };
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
        prerequisites: Array.isArray(chapterObj.prerequisites) ? chapterObj.prerequisites : [],
        keyTakeaways: Array.isArray(chapterObj.keyTakeaways) ? chapterObj.keyTakeaways : [],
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
