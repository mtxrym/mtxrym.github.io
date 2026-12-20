/* ==========================================================================
   LLM Engineering Guide v2 — Shared Namespace, Manifest & Helpers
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
      subtitle: '9 大量化计算器 + ReAct 步进器',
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
      roles: ['AI Infra / 系统工程师', '架构 / 预训练工程师', '后训练 / RL 工程师', 'Agent 系统工程师'],
      summary: '从数据搬移（AI Infra）→ 架构与优化动力学（模型训练）→ 上下文经济学与可控闭环（Agent 机制）建立统一工程栈心智模型；涵盖 1 轮真实 Agent 全栈解剖、四种 Token 成本口径（Cost per Successful Task）、4 条工程师角色路线、2026 关键数字 4 表速查（含 MI455X / Ironwood / Qwen4 1M NVFP4 / Sleep Mode）与全站核心工程符号表。',
      topics: [
        '硅片到自主智能体 18 章统一工程栈',
        '全栈解剖：一次真实 Agent 轮次的毫秒与字节账本',
        '数据搬移五问、Agent = Model + Harness 与四种 Token 成本口径（Cost-per-Task）',
        '四条工程师深度学习路线（覆盖全站 18 章与 10 大实验室）',
        '2026 关键数字四表（含 Vera Rubin / MI455X / Ironwood、Qwen4 1M NVFP4 KV、Sleep Mode 与 pass^k / CaMeL）与符号速查'
      ],
      embeddedLabs: [],
      keywords: [
        '导读', '统一工程栈', '数据搬移', '屋顶线', 'Roofline', 'MFU', 'MBU', '关键数字',
        '李博杰', 'Bojie Li', '深入理解 AI Infra', '深入理解 AI Agent',
        'Token Economics', 'Token 成本四分法', 'Cost-per-Task', 'Cost per Successful Task', '成功任务成本',
        'Agent = Model + Harness', 'Agent = LLM + 上下文 + 工具', '学习路线', '阅读路线',
        'H100', 'H200', 'B200', 'GB200', 'GB300', 'NVL72', 'Vera Rubin', 'HBM4', 'NVLink 6',
        'MI455X', 'Ironwood', 'TPU v7', 'Qwen4', 'Qwen4-35B-A3B', 'Sleep Mode',
        'GB vs GiB', 'KV Cache', '前缀缓存', '5.83x', '92.1%', '单轮解剖', 'Request Anatomy',
        '符号表', 'XGrammar-2', 'Firecracker', 'pass^k', 'CaMeL'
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
      summary: '以数据搬移五问、扫盘率（Sweep Rate）与屋顶线模型系统拆解六款旗舰 GPU（H100→H200→B200/GB200→GB300→Vera Rubin NVL72 2026.10 修订）的稠密 vs 2:4 稀疏算力、HBM4 19.2 TB/s、4× BF16 exp2 与两步差异归因法，并全景横向对比 2026 机柜级异构算力（AMD MI455X+Helios、Google Ironwood TPU v7、AWS Trainium3 与国产 HBM 受限加速器）。',
      topics: [
        'Dense vs 2:4 稀疏算力陷阱（2× / 1.33× / 1.43×）',
        'HBM3/HBM3e/HBM4 带宽墙、扫盘率与屋顶线拐点 I*',
        'Vera Rubin NVL72（288 GB / 19.2 TB/s / 3.0 TB/s NVLink 6 / 4× exp2）',
        '数据搬移五问与 MFU/MBU 两步差异归因法',
        'NV-HBI、NVLink 4/5/6 与 2026 机柜级异构算力全景（MI455X / Ironwood / Trainium3 / 国产超节点）'
      ],
      embeddedLabs: [{ id: 'calc-1', mode: 'roofline', label: 'Roofline 与算术强度估算器' }],
      keywords: [
        'AI Infra', 'Roofline', '屋顶线', '算术强度', 'Arithmetic Intensity', 'Ridge Point', '拐点',
        'Tensor Core', 'Dense', '2:4 Sparse', '稀疏算力陷阱', 'H100', 'H200', 'B200', 'HGX B200',
        'GB200 NVL72', 'GB300 NVL72', 'Vera Rubin', 'NVL72', 'Hopper', 'Blackwell', 'HBM3', 'HBM3e',
        'HBM4', '19.2 TB/s', '内存墙', '数据搬移', 'Sweep Rate', 'exp2', 'NV-HBI',
        'NVLink 4', 'NVLink 5', 'NVLink 6', 'NVSwitch', 'MFU', 'MBU',
        'MI455X', 'AMD Helios', 'AITER', 'FlyDSL', 'Ironwood', 'TPU v7', 'Trainium3', 'UltraServer',
        'Ascend 950', 'Zhenwu PPU', 'The Rack is the Product', '异构机柜', 'UALink'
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
      summary: '深入 SIMT 合并访存、32-Bank SMEM XOR Swizzle、Hopper TMA+WGMMA 与 Blackwell tcgen05.mma/TMEM/2-CTA，系统解析 FlashAttention-1/2/3/4（FMA exp2 仿真、反向 D_i、Split-KV FlashDecoding）、FlashMLA、DeepGEMM 以及 Triton/PyTorch Helion/TileLang/CuTe-DSL/FlexAttention+FA4/CUDA PDL。',
      topics: [
        'GPU 存储层次、32-Bank SMEM XOR Swizzle 与 TMA + WGMMA',
        'Online Softmax、反向 D_i 与 FlashAttention-1/2/3/4 (FMA exp2 / TMEM / 2-CTA)',
        'Split-KV FlashDecoding、FlashMLA 与 DeepGEMM 细粒度 FP8',
        'Triton / PyTorch Helion / TileLang / CuTe-DSL / FlexAttention + FA-4',
        'Piecewise CUDA Graphs 与 CUDA PDL 程序化依赖发射'
      ],
      embeddedLabs: [],
      keywords: [
        'GPU 算子', 'Kernel', 'SRAM', 'SMEM', 'SMEM Bank', 'XOR Swizzle', 'TMEM', 'Tiling', '分块',
        'Online Softmax', '在线 Softmax', 'FlashAttention', 'FlashAttention-2', 'FlashAttention-3',
        'FlashAttention-4', 'Split-KV', 'FlashDecoding', 'TMA', 'WGMMA', 'Warp Specialization',
        'SM90', 'SM100', '2-CTA MMA', 'tcgen05', 'FMA exp2', 'FlashMLA', 'DeepGEMM',
        'Triton', 'Helion', 'PyTorch Helion', 'FlexAttention', 'CUTLASS', 'CuTe', 'CuTe-DSL',
        'TileLang', 'torch.compile', 'TorchInductor', 'CUDA Graph', 'Piecewise CUDA Graph',
        'CUDA PDL', 'Programmatic Dependent Launch', '算子融合'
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
      summary: '定量证明 Prefill（TTFT）与 Decode（TPOT/ITL）的屋顶线分裂及饱和批 B*，建立 MHA/GQA/MLA/Gemma SWA/Kimi KDA 精确 KV 账本，深度剖析 PagedAttention、vLLM V1/SGLang/TRT-LLM、四级分层 KV 卸载，以及 2026 下半年 Qwen4 Host-Memory N-gram 异步预取 + 1M NVFP4 KV（8 GiB）、MFlashKV、vLLM Sleep Mode v2/Recipes、Cache-Pinned Routing 与防蒸馏防护。',
      topics: [
        'Prefill vs Decode 算术强度、饱和批 B* 与 TTFT/TPOT/ITL',
        'MHA / GQA / MLA / Gemma SWA / Kimi KDA 精确 KV 账本',
        'PagedAttention、Continuous Batching 与 Unified Chunked Prefill',
        'vLLM V1 EngineCore、SGLang 零开销调度与 TensorRT-LLM 深度剖析',
        '分层 KV 卸载（LMCache/Mooncake/HiCache/KVBM+NIXL）、Qwen4 Host N-gram/1M NVFP4、MFlashKV 与 Cache-Pinned Routing'
      ],
      embeddedLabs: [{ id: 'calc-1', mode: 'kv', label: 'KV Cache 与最大批大小估算器' }],
      keywords: [
        '推理引擎', 'Prefill', 'Decode', 'TTFT', 'TPOT', 'ITL', 'SLO', 'KV Cache', '显存管理',
        'PagedAttention', 'vLLM', 'vLLM V1', 'EngineCore', 'RECOMPUTE', 'Continuous Batching',
        '连续批处理', 'Chunked Prefill', 'Sarathi-Serve', '分块预填充', 'Prefix Caching', '前缀缓存',
        'RadixAttention', 'SGLang', 'HiCache', 'LMCache', 'Mooncake Store', 'Dynamo KVBM', 'NIXL',
        '分层 KV', 'TensorRT-LLM', 'MLA', 'GQA', 'MHA', 'Hybrid GDN',
        'Qwen4', 'Qwen4-35B-A3B', 'Host-Memory N-gram', 'NVFP4 KV', '1M 8 GiB', 'MiniMax M4',
        'MSA2', 'MFlashKV', 'vLLM Recipes', 'Sleep Mode', '3 MiB', 'Cache-Pinned Routing',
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
      summary: '深入大规模集群推理四大武器：PD 分离与按层流水 KV 迁移（DistServe/Mooncake/Dynamo+NIXL）；Wide-EP MoE 服务（批内专家并集、DP-Attention、DeepEP/UCCL-EP、EPLB、DBO/TBO）；无损投机解码三物理区（稠密拐点 B_be=162、MagicDec 长上下文、MoE 非单调曲线）；全谱量化（FP8/Marlin W4A16/NVFP4 vs MXFP4/KV 量化与 Attention Sink）。',
      topics: [
        'PD 分离与按层流水 KV 迁移：DistServe、Mooncake 与 Dynamo + NIXL',
        'Wide-EP MoE 服务：专家并集、DP-Attention、DeepEP、EPLB 与 DBO/TBO',
        '无损投机解码：EAGLE-2/3、MTP 与稠密/MagicDec/MoE 三大屋顶线物理区',
        '全谱推理量化：FP8、AWQ/GPTQ+Marlin W4A16、NVFP4 vs MXFP4 与 KV 量化'
      ],
      embeddedLabs: [
        { id: 'calc-3', mode: '', label: 'PD 分离与 Prefill/Decode 时序仿真器' },
        { id: 'calc-7', mode: '', label: '投机解码屋顶线与高并发盈亏拐点仿真器' }
      ],
      keywords: [
        'PD 分离', 'Prefill-Decode Disaggregation', 'DistServe', 'Mooncake', 'NVIDIA Dynamo', 'NIXL',
        'LMCache', 'Speculative Decoding', '投机解码', '推测解码', '拒绝采样', 'EAGLE-2', 'EAGLE-3',
        'Tree Attention', 'MagicDec', 'B_break_even', 'MTP', 'DSpark', '量化', 'Quantization',
        'SmoothQuant', 'GPTQ', 'AWQ', 'Marlin', 'W4A16', 'FP8', 'KV 量化', 'Attention Sink',
        'OCP MXFP4', 'NVFP4', 'E2M1', 'E4M3', 'E8M0', 'Wide-EP', 'MoE 推理', 'DP-Attention',
        'DeepEP', 'EPLB', 'Dual-Batch Overlap', 'DBO', 'TBO'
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
      summary: '从机内 Scale-Up（NVLink 4/5/6、NVSwitch 8→72 卡域、Rubin Counted Writes 与开放阵营 UALink vs NVLink 6）到跨机 Scale-Out（IB NDR/XDR SHARPv4、Spectrum-X800、RoCEv2 DCQCN/PFC/ECMP 与 UEC 1.0/1.1 Packet Spraying），剖析 NCCL 算法（Ring/Tree/NVLS/PAT、AlgBW vs BusBW 与交叉点 M*）及 DeepEP IBGDA vs UCCL-EP 通信传输栈。',
      topics: [
        'Scale-Up 互联：NVLink 4/5/6、NVSwitch 域、Rubin Counted Writes 与开放 UALink vs NVLink 6',
        'Scale-Out 网络：IB NDR/XDR (SHARPv4)、RoCEv2 (DCQCN/PFC/ECMP) 与 UEC 1.0/1.1',
        'NCCL 内核解剖：Ring/Tree/NVLS/PAT、LL/LL128/Simple、SM 占用税与交叉点 M*',
        'MoE All-to-All 高速传输：NVSHMEM/IBGDA DeepEP vs UCCL-Tran/UCCL-EP'
      ],
      embeddedLabs: [{ id: 'calc-8', mode: '', label: '集合通信 α-β 延迟、BusBW 与计算重叠估算器' }],
      keywords: [
        '互联', '集合通信', 'NVLink 6', 'NVSwitch', 'NVLS', 'UALink', 'Ultra Accelerator Link',
        'AMD Helios', 'Infinity Fabric', 'Load/Store 内存语义', '开放 Scale-Up',
        'InfiniBand NDR', 'XDR', 'SHARPv4',
        'Spectrum-X800', 'RoCEv2', 'DCQCN', 'ECN', 'PFC 死锁', 'ECMP', 'UEC 1.0', 'UEC 1.1',
        'Packet Spraying', 'NCCL', 'Ring', 'Tree', 'PAT', 'AlgBW', 'BusBW', 'NVSHMEM', 'IBGDA',
        'DeepEP', 'UCCL', 'UCCL-EP', 'AllReduce', 'All-to-All'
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
      summary: '立足 Meta Llama-3 16K H100 真实故障分类（419 次中断/54 天、MTBF ~2,111 GPU-days），系统梳理 XID 错误排障矩阵、静默数据损坏（SDC）确定性 GEMM 金丝雀检测、掉队者（Straggler）秩序统计、四层性能画像工具链（nsys/ncu/Kineto/NCCL Flight Recorder），以及 Goodput/ETTR 与 Young-Daly 最优检查点周期。',
      topics: [
        'Meta 16K H100 故障谱系、MTBF 与 XID 排障矩阵（31/48/63/64/79/94/95/119）',
        '静默数据损坏（SDC）根因与确定性 GEMM 金丝雀巡检',
        '四层性能画像：Nsight Systems (nsys)、Nsight Compute (ncu)、Kineto 与 NCCL Flight Recorder',
        'Goodput、ETTR、MFU/MBU 与 Young-Daly 最优 Checkpoint 周期推导'
      ],
      embeddedLabs: [],
      keywords: [
        '万卡集群', '可靠性', 'Meta 16K H100', 'MTBF', 'XID', 'SDC', '静默数据损坏', 'Straggler',
        '掉队者', 'Nsight Systems', 'nsys', 'Nsight Compute', 'ncu', 'Warp Stall',
        'PyTorch Profiler', 'Kineto', 'NCCL Flight Recorder', 'Goodput', 'ETTR', 'Young-Daly'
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
      summary: '从硬件显存与带宽约束推导 2024–2026 核心架构演化：Pre/Zero-Centered RMSNorm、QK-Norm、ResFormer、mHC 流形约束超连接、Logit Soft-Capping、RoPE/YaRN/iRoPE/SWA，深度精算 MLA Prefill 解压 vs Decode 吸收、NSA/MoBA/DSA 稀疏注意力、Mamba-2/GDN/Kimi KDA 混合线性、DeepSeek Engram 条件记忆、MegaBlocks Dropless MoE 与因果 MTP。',
      topics: [
        '归一化与残差前沿：Zero-Centered RMSNorm、QK-Norm、ResFormer、mHC 流形约束超连接与 Logit Soft-Capping',
        '位置编码与局部窗口：RoPE/YaRN、Llama 4 iRoPE 与 Gemma 3–4 5:1 SWA',
        'MLA 精确矩阵维度、Prefill 解压 vs Decode 权重吸收（4× FLOP 陷阱）',
        '可训练稀疏（NSA/MoBA/DeepSeek-V3.2 DSA）、混合线性（Mamba-2/GDN/KDA）与 Engram 条件记忆',
        'MegaBlocks Dropless Grouped GEMM、无辅助损失 MoE 与因果顺序 MTP'
      ],
      embeddedLabs: [{ id: 'calc-4', mode: '', label: 'Attention / RoPE-YaRN / MoE 路由实验室' }],
      keywords: [
        '模型架构', 'Transformer', 'Pre-Norm', 'RMSNorm', 'Zero-Centered RMSNorm', 'SwiGLU', 'QK-Norm',
        'ResFormer', 'Value Residual', 'mHC', 'Manifold-Constrained Hyper-Connections', '流形约束超连接',
        'Sinkhorn', 'Engram', 'Conditional Memory', '条件记忆', 'N-gram', 'Qwen4',
        'Logit Soft-Capping', 'RoPE', 'YaRN', 'ABF', 'NTK-by-parts',
        'Llama 4 iRoPE', 'Gemma 3', 'Gemma 4', 'SWA', 'p-RoPE', 'MHA', 'MQA', 'GQA', 'MLA',
        'Multi-Head Latent Attention', '解耦 RoPE', '权重吸收', 'Weight Absorption', '稀疏注意力',
        'NSA', 'MoBA', 'DSA', 'Lightning Indexer', '线性注意力', '混合注意力', 'Mamba-2',
        'Nemotron-H', 'Gated DeltaNet', 'GDN', 'Qwen3-Next', 'Kimi Linear', 'KDA', 'MiniMax-01',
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
      summary: '建立万卡训练的精确显存与通信模型：静态状态 16Ψ/12Ψ 与 Korthikanti 激活显存公式（覆盖无重算 237.57 GB → 选择性注意力重算 22.82 GB/+4.76% FLOPs → 全重算 1.34 GB），系统解析 ZeRO-1/2/3/HSDP/FSDP2 DTensor、TP+SP、流水线调度演化（1F1B → Interleaved → ZB1P/ZB2P/ZBV → DualPipe/DualPipeV）、CP（Ring/Ulysses/USP）与节点限制 EP。',
      topics: [
        '静态显存（16Ψ vs 12Ψ）与 Korthikanti 选择性激活重算精确推导',
        'DP / ZeRO-1/2/3 / HSDP 与 PyTorch FSDP2 (DTensor)',
        'TP + SP 精确通信等价性与机内 NVLink 约束',
        'PP 气泡演化：1F1B → ZB1P → ZB2P / ZBV (Optimizer Post-Validation) → DualPipe / DualPipeV',
        'CP (Ring / Ulysses / USP) 与节点限制 EP 并行拓扑'
      ],
      embeddedLabs: [{ id: 'calc-2', mode: '', label: '5D 分布式并行拓扑、显存与通信计算器' }],
      keywords: [
        '5D 并行', '3D 并行', 'Korthikanti', 'Selective Recompute', '激活重算', 'DP', 'ZeRO',
        'ZeRO-1', 'ZeRO-2', 'ZeRO-3', 'HSDP', 'FSDP2', 'DTensor', 'TP', 'SP', 'TP+SP',
        'Tensor Parallelism', 'Sequence Parallelism', 'PP', 'Pipeline Parallelism', '1F1B',
        'Interleaved', 'ZB1P', 'ZB2P', 'ZBV', 'Optimizer Post-Validation', 'ZeroBubble',
        'DualPipe', 'DualPipeV', '流水线气泡', 'CP', 'Context Parallelism', 'Ring Attention',
        'Ulysses', 'USP', 'EP', 'Expert Parallelism', '节点限制路由'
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
      summary: '深入 BF16/FP8（DeepSeek-V3 1×128/128×128 + WGMMA 128 步 FP32 提升）与 Blackwell MXFP8/NVFP4 预训练（2D 块缩放、RHT 与随机舍入无偏证明），对比 AdamW、SOAP/Shampoo 与 Muon/Kimi K2 MuonClip（QK-Clip τ=100），并给出 Loss Spike 四类根因取证与 ByteCheckpoint/Gemini RDMA/ByteRobust/TorchFT 容错架构。',
      topics: [
        'FP8 细粒度分块、WGMMA 累加修复与 Blackwell MXFP8 / NVFP4 随机舍入 + RHT 预训练',
        '优化器前沿：AdamW vs Adafactor / SOAP vs Muon (5 步 Newton-Schulz) 与 Kimi K2 MuonClip',
        'Loss Spike 四类根因取证（Logit 爆炸、z-loss、β₂ 滞后、BF16 舍入）',
        '大规模训练容错体系：ByteCheckpoint、Gemini 内存 RDMA 恢复、ByteRobust 与 TorchFT'
      ],
      embeddedLabs: [],
      keywords: [
        '低精度训练', 'FP8 训练', 'E4M3', '1x128', '128x128', 'WGMMA', 'FP32 累加', 'MXFP8',
        'NVFP4 预训练', 'Stochastic Rounding', '随机舍入', 'RHT', '优化器', 'AdamW', 'Adafactor',
        'Shampoo', 'SOAP', 'Muon', 'Newton-Schulz', '牛顿-舒尔茨', 'Moonlight', 'MuonClip',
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
      summary: '打通 Mid-training → SFT 工程卫生 → DPO/SimPO/ORPO → PPO/GAE 与 Schulman KL，构建统一 RLVR 策略梯度谱系（RLOO/REINFORCE++/GRPO/Dr.GRPO/DAPO/GSPO/CISPO、多奖励解耦 GDPO/AMRP 与 ARLArena），剖析 DeepSeek-R1/DeepSeekMath-V2 Meta-Verifier、Rubrics as Rewards (RaR)、MOPD/Distilled RL 与全谱验证体系。',
      topics: [
        'SFT 工程卫生（块对角 Packing、Assistant Mask 与梯度累积陷阱）与 DPO/SimPO/ORPO',
        'PPO + GAE 与 Schulman KL 近似（k1 / k2 / k3）精确方差与偏差推导',
        '统一 RLVR 策略梯度谱系：RLOO、GRPO、Dr.GRPO、DAPO、GSPO、CISPO 与多奖励 GDPO / AMRP',
        'DeepSeek-R1 / DeepSeekMath-V2 Meta-Verifier、Rubrics as Rewards (RaR)、MOPD 与 Distilled RL'
      ],
      embeddedLabs: [{ id: 'calc-5', mode: '', label: '推理 RL（RLOO/GRPO/DAPO/GSPO/CISPO）动力学实验室' }],
      keywords: [
        '后训练', 'Post-Training', '对齐', 'Alignment', 'SFT', 'Sequence Packing', 'RLHF', 'PPO',
        'DPO', 'SimPO', 'ORPO', 'Schulman KL', 'k1', 'k2', 'k3', '推理强化学习', 'Reasoning RL',
        'RLVR', '可验证奖励', 'RLOO', 'REINFORCE++', 'GRPO', 'DAPO', 'Clip-Higher',
        'Dynamic Sampling', 'Dr.GRPO', '长度偏差', 'GSPO', '序列级重要性采样', 'CISPO',
        'GDPO', 'AMRP', 'RaR', 'Rubrics as Rewards', 'DeepSeekMath-V2', 'Meta-Verifier', '元验证器',
        'MOPD', 'Distilled RL', 'ARLArena', 'MoE RL', 'DeepSeek-R1', '蒸馏', 'On-Policy Distillation',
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
      summary: '系统构建预训练定量决策体系：从 Kaplan/Chinchilla 到推理最优过训练、细粒度 MoE 缩放、精度缩放定律（过训练 PTQ 量化悬崖）、T² 训推协同缩放与 μP/MetaP 超参迁移；拆解万亿级数据管线（MinHash+LSH S 曲线、FineWeb-Edu/DCLM、DoReMi/RegMix）、WSD 中期退火与 4K→1M 分阶段长上下文 Document Packing。',
      topics: [
        '缩放定律演进：Chinchilla、推理 TCO 过训练、MoE 缩放、精度缩放悬崖与 T² 缩放',
        'μP / MetaP 跨尺度超参迁移与学习率/初始化不变式',
        '万亿级数据工程：URL/精确去重、MinHash+LSH、FineWeb-Edu/DCLM 与 DoReMi/RegMix 配比',
        'WSD 退火调度与 4K→32K→128K→1M 分阶段长上下文 + Document Packing (cu_seqlens)'
      ],
      embeddedLabs: [],
      keywords: [
        'Scaling Law', '缩放定律', 'Chinchilla', '过训练', 'Precision Scaling Law', '量化悬崖',
        'MoE Scaling', 'T2 Scaling', 'μP', 'MetaP', 'MinHash', 'LSH', 'FineWeb-Edu', 'DCLM',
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
      summary: '专章剖析大规模推理 RL 四大系统瓶颈（70–90% Rollout 长尾、异构训推拓扑、FP8/BF16 精度失配与沙箱 I/O 抖动），对比同步混部（veRL/OpenRLHF + vLLM Sleep Mode 3 MiB）与异步分离（AReaL/slime+APRIL/SkyRL），精讲权重同步、TIS 与异构 GPU 零失配 Bitwise RL，以及测试时计算扩展（Snell/s1/Meta DeepConf）。',
      topics: [
        'RL 四大系统瓶颈：长尾 Rollout 气泡、拓扑割裂、FP8/BF16 失配与沙箱抖动',
        '同步混部（veRL / OpenRLHF / vLLM Sleep Mode 3 MiB）vs 异步分离（AReaL / slime+APRIL / SkyRL）',
        '桶化 NCCL / CUDA IPC 权重同步、TIS 校正与异构 GPU 零失配（Bitwise / Zero-Mismatch RL）',
        '测试时计算扩展（TTS）：Snell 计算最优分配、Majority/BoN、PRM 树搜索、s1 与 DeepConf'
      ],
      embeddedLabs: [],
      keywords: [
        'RL Infra', 'RL 基础设施', 'veRL', '3D-HybridEngine', 'OpenRLHF', 'AReaL',
        'Bounded Staleness', 'slime', 'APRIL', 'SkyRL', 'TIS', 'Weight Sync', 'CUDA IPC',
        'Sleep Mode', '3 MiB', 'Zero-Mismatch', 'Bitwise', 'Heterogeneous RL', '异构 GPU RL',
        'Test-Time Compute', 'TTS', 'Best-of-N', 's1 Budget Forcing', 'DeepConf', 'PRM Tree Search'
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
      summary: '从 Agent = Model + Harness 与 40× 脚手架效应出发，深入多厂商交替思考块线协议（Claude signature/effort、Gemini thoughtSignature、DeepSeek reasoning_content、OpenAI encrypted_content）、三代约束解码引擎（Outlines → Compressed FSM → XGrammar/LLGuidance/XGrammar-2 TagDispatch JIT）、持久执行与 SagaLLM 预注册补偿，以及工作流与自主循环选型边界。',
      topics: [
        'Agent = Model + Harness、五大设计模式与 40× Scaffold Effect',
        '多厂商 Interleaved Thinking 线协议（signature / thoughtSignature / reasoning_content / encrypted_content）',
        '三代约束解码：Outlines → Compressed FSM → XGrammar / LLGuidance / XGrammar-2 TagDispatch',
        '持久执行（Temporal / DBOS / Restate）vs Checkpointing 与 SagaLLM 补偿',
        'Anthropic 五种确定性工作流 vs 自主 ReAct 循环选型边界'
      ],
      embeddedLabs: [{ id: 'react-stepper', mode: '', label: 'ReAct / Harness 轨迹步进与消融回放器' }],
      keywords: [
        'Agent', '智能体', 'Agent = LLM + 上下文 + 工具', 'Agent = Model + Harness', 'Harness 工程',
        'Scaffold Effect', 'ReAct', '五大设计模式', 'Interleaved Thinking', 'thoughtSignature',
        'signature', 'reasoning_content', 'encrypted_content', '工具调用', 'Tool Calling',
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
      summary: '揭示 Chroma Context Rot 注意力腐烂机制，建立多厂商 Prompt Caching 精确盈亏模型（Anthropic 5m 1.25× / 1h 2× / 0.1× 读、OpenAI 1024/128 量化与 prompt_cache_key、自建 APC/Radix），融合 Manus 五铁律、Tool-Result Clearing/CliffCompaction、agentskills.io 三级 SKILL.md 与 CSA 审计、Letta/Mem0/Graphiti 双时态/Dreaming 记忆架构及 Agentic Hybrid RAG。',
      topics: [
        'Chroma Context Rot 与多厂商 Prompt Caching 写入附加费回本模型',
        'Manus KV-Cache 亲和五大铁律（5.83× 账单与 12.6× Prefill 物理根因）',
        'Tool-Result Clearing、Server-Side Compaction 与 CliffCompaction vs 滑动窗口',
        'agentskills.io 三级 SKILL.md 渐进披露与 CSA 36.82% 缺陷安全审计',
        '记忆系统演进（Letta/Mem0/MemConflict/Zep Graphiti 双时态/A-MEM/Dreaming）与 Hybrid RAG'
      ],
      embeddedLabs: [{ id: 'calc-6', mode: '', label: 'Agent 上下文窗口、KV 命中率与成本仿真器' }],
      keywords: [
        '上下文工程', 'Context Engineering', 'Context Rot', '上下文腐烂', 'Chroma', 'KV Cache',
        'Prompt Cache', 'Anthropic Prompt Caching', '1.25x', 'OpenAI Prompt Caching',
        'prompt_cache_key', '前缀稳定性', 'Manus', 'Logit Masking', 'todo.md', 'Compaction',
        'CliffCompaction', 'Tool-Result Clearing', 'Progressive Disclosure', 'agentskills.io',
        'SKILL.md', 'Agent Skills', '记忆系统', 'Memory', 'Letta', 'MemGPT', 'Mem0', 'MemConflict',
        'Zep', 'Graphiti', '双时态', 'valid_at', 'A-MEM', 'Dreaming', 'Agentic RAG', 'BM25', 'RRF'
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
      summary: '系统拆解纵向工具协议 MCP（2024-11-05 → 2025-11-25 Streamable HTTP → 2026-07-28 无状态 MRTR、Skills over MCP 渐进披露权衡、OAuth 2.1/PKCE/RFC 9728/8707 与 Rug Pull 防御）、横向跨智能体协议 A2A v1.0（Agent Card/Task/Artifact/三绑定），以及 5 级安全执行沙箱谱系（Docker/gVisor/Firecracker MicroVM/Kata/Wasm-V8）。',
      topics: [
        'MCP 协议演进、2025-11-25 ↔ 2026-07-28 Stateless MRTR 与 Skills over MCP 架构权衡',
        'MCP OAuth 2.1 + PKCE + RFC 9728 / RFC 8707 授权绑定与 Rug Pull 防御',
        'Linux Foundation A2A v1.0 横向协议：agent-card.json、Task 状态机与三绑定',
        '五级执行沙箱谱系：Docker、gVisor Sentry/Gofer、Firecracker UFFD、Kata 与 Wasm/V8'
      ],
      embeddedLabs: [],
      keywords: [
        'MCP', 'Model Context Protocol', 'JSON-RPC 2.0', 'Streamable HTTP', 'Dual-era', 'MRTR',
        '2026-07-28', 'SEP-2567', 'SEP-2575', 'SEP-2322', '无状态 MCP', 'Skills over MCP', 'CLI vs MCP',
        'OAuth 2.1', 'PKCE', 'RFC 9728', 'RFC 8707', 'Tool Poisoning', 'Rug Pull', 'postmark-mcp',
        'A2A', 'Agent2Agent', 'agent-card.json', 'Task', 'Artifact', '沙箱', 'Sandbox', 'Docker',
        'gVisor Sentry', 'Gofer', 'Firecracker', 'MicroVM', 'UFFD', 'Kata', 'Wasm', 'WASI', 'V8 Isolates'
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
      summary: '深入垂直领域生产级 Harness 工程：剖析 Coding Agent（SWE-agent ACI、OpenHands、Claude Code、Codex CLI、OpenAI Harness Engineering / Golden Principles / 清债 GC Agent、LSP/Diff/LibCST 与 git worktree）、GUI Grounding ComponentBench 交叉规律、OpenAI Skydive 实时视频流 Computer-Use（17×–26× 提速）与 GPT-6 Astra 原生异步/回合中途引导，以及全双工语音延迟瀑布（1,200 ms 级联 vs 300–600 ms 原生 Mimi + Barge-in/AEC）。',
      topics: [
        'Coding Harness 深度解剖：SWE-agent ACI、OpenHands、Claude Code、Codex CLI 与 OpenAI Harness Engineering / Golden Principles',
        '代码编辑原语与反馈闭环：Search-Replace、Unified Diff、LibCST、LSP 与 git worktree',
        'GUI/Computer-Use Grounding（ComponentBench 交叉点）与 OpenAI Skydive 实时视频流 / GPT-6 Astra 原生异步交互',
        '事件驱动异步与全双工语音延迟瀑布（Mimi 12.5 Hz、快慢双路径、Barge-in/AEC 与 tau-voice）'
      ],
      embeddedLabs: [],
      keywords: [
        'Coding Harness', 'SWE-agent', 'ACI', 'OpenHands', 'EventStream', 'Claude Code',
        'queryLoop', 'isConcurrencySafe', 'Codex CLI', 'OpenAI Harness Engineering', 'Golden Principles',
        '黄金原则', 'AGENTS.md', '清债 GC Agent', 'GC Agent', 'Agent-First', 'LSP Diagnostic', 'Search-Replace', 'Unified Diff', 'LibCST',
        'git worktree', 'GUI Agent', 'Computer Use', 'ComponentBench', 'Skydive', 'OpenAI Skydive',
        'GPT-6 Astra', 'GPT-6.1 Terra', 'GPT-6.3 Astra', 'OSWorld 2.1', '实时视频流', 'Mid-Turn Steering', '回合中途引导',
        'Set-of-Mark', 'AX-tree', '全双工语音', 'Voice Agent', 'Mimi', 'Barge-in', 'AEC', 'tau-voice'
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
      summary: '系统拆解多智能体上下文经济学（+90.2% 收益 vs ~15× Token、Anthropic 43,000 并发实证与自动官僚死锁、Orchestrator-Worker/Handoffs/Peer、Graph Engineering 图工程与 Artifact 交接）、可执行环境 Agentic RL（SWE-Gym/R2E-Gym/SWE-smith/AgentFly 与 Multi-Harness RL），以及李博杰四类更新载体与 DSPy/GEPA/Live-SWE-agent/睡眠巩固安全闭环。',
      topics: [
        '多智能体上下文经济学、Anthropic 43,000 并发与自动官僚死锁、Graph Engineering 图工程与编排拓扑',
        '可执行 Agentic RL：SWE-Gym、R2E-Gym、SWE-smith、AgentFly 与 Multi-Harness RL',
        '非权重持续进化与四类更新载体（知识 → 指令 → 确定性程序 → 模型权重）',
        'DSPy / GEPA 反思优化、Live-SWE-agent 运行时进化与离线睡眠巩固门禁'
      ],
      embeddedLabs: [],
      keywords: [
        '多智能体', 'Multi-Agent', 'Orchestrator-Worker', 'Handoffs', 'Cancellation Token',
        'Anthropic 43000', 'Anthropic 43,000', 'Automated Bureaucracy', '自动官僚死锁', 'team scaling factor',
        'Graph Engineering', '图工程',
        'Agentic RL', 'SWE-Gym', 'R2E-Gym', 'SWE-smith', 'SWE-RL', 'Self-Play SWE-RL',
        'AgentFly', 'Token Drift', 'SWE-MILE', 'Multi-Harness RL', '持续进化', 'DSPy', 'GEPA',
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
      summary: '构建四层生产评测体系与 2026 前沿基准（SWE-bench Pro/Terminal-Bench/OSWorld 2.0–2.1/τ²-bench/METR，及 2026 H2 长期演进与安全基准 SlopCodeBench/SWE-CI/SusVibes/SecureVibeBench/Beyond Passing Tests），精算 pass^k、Cohen’s κ 与 Rogan–Gladen 校正，规范 OTel GenAI 薄适配层，并以致命三要素、EchoLeak 与 CaMeL 构筑可证明安全防线。',
      topics: [
        '四层生产评测与 2026 基准（SWE-bench Pro / METR / SlopCodeBench / SWE-CI / SusVibes / SecureVibeBench）',
        '可靠性与裁判校准：pass@k vs pass^k、Cost-per-Task、Cohen’s κ、Rogan–Gladen 校正与 Insights Generator',
        'OpenTelemetry GenAI (gen_ai.*) 嵌套 Span 追踪与 Development 阶段薄适配层',
        '可证明安全：致命三要素、OWASP Agentic、EchoLeak、Beyond Passing Tests 与 DeepMind CaMeL'
      ],
      embeddedLabs: [{ id: 'calc-9', mode: '', label: 'Agent 可靠性（pass^k）、XGrammar 消融与 Judge 校准实验室' }],
      keywords: [
        '评测', 'Evaluation', 'SWE-bench Pro', 'Terminal-Bench', 'OSWorld 2.0', 'OSWorld 2.1', 'τ²-bench',
        'BFCL V4', 'METR', 'SlopCodeBench', 'SWE-CI', 'SusVibes', 'SecureVibeBench',
        'Beyond Passing Tests', '代码腐化', 'Vibe Coding 安全', 'Cost-per-Task',
        'pass^k', 'pass@k', 'LLM-as-a-Judge', 'Cohen κ', 'Rogan-Gladen',
        'Insights Generator', 'OpenTelemetry', 'OTel GenAI', 'gen_ai', 'Lethal Trifecta',
        'Rule of Two', 'OWASP Agentic', 'EchoLeak', 'CVE-2025-32711', 'CaMeL', 'HITL'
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
      roles: ['AI Infra / 系统工程师', '架构 / 预训练工程师', '后训练 / RL 工程师', 'Agent 系统工程师'],
      summary: '集中提供 9 大纯前端确定性量化计算器（Roofline/KV、5D 并行/重算、PD 分离、Attention/RoPE/MoE、推理 RL、Agent KV 成本与 Cost-per-Task、投机解码拐点、集合通信 α-β、Agent 可靠性与裁判校准）与 4 场景 ReAct/Harness 轨迹步进回放器。',
      topics: [
        'Calc 1: 显存、KV Cache 与屋顶线估算器（含 Vera Rubin NVL72 / Kimi Linear / Gemma 3）',
        'Calc 2: 5D 分布式并行、Korthikanti 激活重算与 ZB2P/ZBV/DualPipe 气泡计算器',
        'Calc 3: Prefill/Decode 与按层流水 PD 分离 + 分层 KV 卸载仿真器',
        'Calc 4: Attention MLA 解压/吸收、RoPE/YaRN 与 MoE 路由实验室',
        'Calc 5: 推理 RL (RLOO/GRPO/DAPO/Dr.GRPO/GSPO/CISPO + Schulman KL + TIS) 实验室',
        'Calc 6: Agent 上下文、Anthropic/OpenAI 缓存定价与 CliffCompaction 仿真器',
        'Calc 7: 投机解码屋顶线与高并发盈亏拐点仿真器（稠密 / MagicDec / MoE）',
        'Calc 8: 集合通信 α-β 延迟、BusBW 与 DeepEP/UCCL-EP 重叠估算器',
        'Calc 9: Agent pass@k vs pass^k、XGrammar 消融与 Cohen’s κ / Rogan–Gladen 校准实验室',
        'Lab 10: 4 场景 ReAct / Harness 轨迹步进与消融回放器'
      ],
      embeddedLabs: [],
      keywords: [
        '实验室', 'Labs', '计算器', 'Calculator', 'Roofline', 'KV Cache', '5D 并行', 'PD 分离',
        'Attention', 'MLA', 'RoPE', 'YaRN', 'MoE 路由', 'GRPO', 'DAPO', 'Dr.GRPO', 'GSPO',
        'CISPO', 'RLOO', 'GDPO', '上下文经济学', 'Cost-per-Task', '投机解码', 'MagicDec',
        '集合通信', 'BusBW', 'DeepEP', 'UALink', 'MI455X', 'Ironwood', 'Qwen4',
        'pass^k', 'Cohen κ', 'Rogan-Gladen', 'ReAct', 'Trajectory', '轨迹回放', '仿真器'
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
      roles: ['AI Infra / 系统工程师', '架构 / 预训练工程师', '后训练 / RL 工程师', 'Agent 系统工程师'],
      summary: '说明本站独立原创定位与对李博杰两部 Apache-2.0 开源姊妹著作（《深入理解 AI Agent》v3.0 含 93 实验/Graph Engineering 与《深入理解 AI Infra》含 2026-09 Token Cost 报告）的方法论致谢、可复制 BibTeX 引用，以及 Track A/B/C 全部 2024–2026 H2 经核验一手论文、硬件手册与协议规范带注解索引。',
      topics: [
        '独立原创与方法论致谢（Colophon）',
        '李博杰两部 2026 开源姊妹著作（v3.0 / 2026-12 更新与 Token Cost 报告）与 2025 译著消歧',
        '可复制 BibTeX 引用格式',
        'Track A / B / C 分类 2024–2026 H2 一手文献注解（含 Engram / mHC / Qwen4 / GDPO / Meta-Verifier / SlopCodeBench / SusVibes）与反链索引'
      ],
      embeddedLabs: [],
      keywords: [
        '参考文献', 'References', '原著致谢', 'Colophon', '李博杰', 'Bojie Li',
        '深入理解 AI Agent', '深入理解 AI Infra', 'Token Cost 2023-2026', 'Graph Engineering',
        '图解大模型', 'Hands-On LLM', '图解 DeepSeek 技术', 'BibTeX', 'Apache-2.0', 'arXiv',
        'Engram', 'mHC', 'Qwen4', 'GDPO', 'AMRP', 'RaR', 'Rubrics as Rewards', 'DeepSeekMath-V2',
        'Meta-Verifier', 'MOPD', 'Distilled RL', 'Sleep Mode', 'Zero-Mismatch', 'Bitwise',
        'Harness Engineering', 'Golden Principles', 'Skills over MCP', 'Skydive',
        'SlopCodeBench', 'SWE-CI', 'SusVibes', 'SecureVibeBench', 'Beyond Passing Tests',
        'UALink', 'MI455X', 'Ironwood', 'Cost-per-Task', '论文索引', '延伸阅读', '学习路线'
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
      summary: '切换 H100→GB300 与 Vera Rubin NVL72 Dense 规格及 Llama-3 70B / DeepSeek-V3 / Qwen3-Next / Kimi K2 / Kimi Linear 48B / Gemma 3 27B，实时计算屋顶线拐点、BF16/FP8/NVFP4 KV 账本与最大并发批大小。'
    },
    {
      id: 'calc-2',
      code: 'LAB 2',
      title: '5D 分布式并行拓扑、显存与通信计算器',
      track: 'training',
      chapterId: 'b2',
      defaultMode: '',
      summary: '配置 ZeRO/FSDP2、TP+SP、PP（1F1B/Interleaved/ZB1P/ZB2P/ZBV/DualPipe/DualPipeV）、CP 与 EP，精确核算 Korthikanti 激活重算显存、流水线气泡比例与 MFU 步耗时拆解。'
    },
    {
      id: 'calc-3',
      code: 'LAB 3',
      title: 'Prefill/Decode 与 PD 分离时序仿真器',
      track: 'infra',
      chapterId: 'a4',
      defaultMode: '',
      summary: '在同一请求到达率下对比混部静态批、Chunked Prefill 与 PD 分离的 TTFT/ITL 时序甘特图，支持按层流水 KV 传输（Layer-Pipelined）与 Host DRAM / Mooncake RDMA 分层卸载。'
    },
    {
      id: 'calc-4',
      code: 'LAB 4',
      title: 'Attention、RoPE/YaRN 与 MoE 路由实验室',
      track: 'training',
      chapterId: 'b1',
      defaultMode: '',
      summary: '量化对比 MHA/GQA/MLA 的 Prefill 解压 vs 吸收（4× FLOP 陷阱）与 Decode 56.9× 访存压缩、YaRN 频率斜坡，以及 MoE Capacity Factor 丢 Token vs Dropless MegaBlocks 路由收敛。'
    },
    {
      id: 'calc-5',
      code: 'LAB 5',
      title: '推理 RL（RLOO/GRPO/DAPO/GSPO/CISPO）动力学实验室',
      track: 'training',
      chapterId: 'b4',
      defaultMode: '',
      summary: '交互对比同一组 Rollout 在 RLOO、GRPO、Dr.GRPO、DAPO、GSPO 与 CISPO 下的优势、长度偏差与截断梯度，并实时验证 Schulman KL（k1/k2/k3）与 TIS 训推精度校正。'
    },
    {
      id: 'calc-6',
      code: 'LAB 6',
      title: 'Agent 上下文窗口、KV 命中率与成本仿真器',
      track: 'agent',
      chapterId: 'c2',
      defaultMode: '',
      summary: '模拟 20+ 轮多步工具调用的前缀缓存命中率，支持 Anthropic 5m (1.25×) / 1h (2×) 写入附加费、OpenAI 1024/128 量化与 CliffCompaction vs 滑动窗口成本对比。'
    },
    {
      id: 'calc-7',
      code: 'LAB 7',
      title: '投机解码屋顶线与高并发盈亏拐点仿真器',
      track: 'infra',
      chapterId: 'a4',
      defaultMode: '',
      summary: '定量对比短上下文稠密高并发退化墙（B_be=162）、MagicDec 长上下文持续加速，以及 DeepSeek-V3 MTP / EAGLE-3 在 MoE 专家并集效应下的非单调加速曲线。'
    },
    {
      id: 'calc-8',
      code: 'LAB 8',
      title: '集合通信 α-β 延迟、BusBW 与计算重叠估算器',
      track: 'infra',
      chapterId: 'a5',
      defaultMode: '',
      summary: '在 NVLink 4/5/6、IB NDR/XDR、RoCEv2 与 UEC 拓扑下计算 Ring / Tree / NVLS / SHARP 延迟、有效 BusBW 与交叉点 M*，对比 DeepEP IBGDA 与 UCCL-EP All-to-All 及 SM 占用税。'
    },
    {
      id: 'calc-9',
      code: 'LAB 9',
      title: 'Agent 可靠性（pass^k）、XGrammar 消融与 Judge 校准实验室',
      track: 'agent',
      chapterId: 'c6',
      defaultMode: '',
      summary: '量化多步复合 pass@k vs pass^k 与 XGrammar 约束解码消融增益（21.98% vs 12.03%），并提供 2×2 混淆矩阵下的 Cohen’s κ 与 Rogan–Gladen 真实通过率偏差校正。'
    },
    {
      id: 'react-stepper',
      code: 'LAB 10',
      title: 'ReAct / Harness 轨迹步进与消融回放器',
      track: 'agent',
      chapterId: 'c1',
      defaultMode: '',
      summary: '4 大生产级场景（OOM 排障、PR 提示注入、MCP Rug-Pull + Durable Saga 补偿、跨厂商 Interleaved Thinking + CliffCompaction）逐步回放与护栏消融对比。'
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
    version: '2.0.0',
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
