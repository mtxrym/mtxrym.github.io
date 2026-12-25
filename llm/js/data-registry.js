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
      summary: '从数据搬移（AI Infra）→ 架构与优化动力学（模型训练）→ 上下文经济学与可控闭环（Agent 机制）建立统一工程栈心智模型；涵盖 1 轮真实 Agent 全栈解剖、四种 Token 成本口径（Cost per Successful Task）、4 条工程师角色路线、2026 关键数字 4 表速查（含 MI455X 23.3 TB/s / Ironwood TPU7x 7.38 TB/s / DeepSeek-V4.1-Flash 890 B/tok / Qwen4 1M NVFP4 / Sleep Mode）与全站核心工程符号表。',
      topics: [
        '硅片到自主智能体 18 章统一工程栈',
        '全栈解剖：一次真实 Agent 轮次的毫秒与字节账本',
        '数据搬移五问、Agent = Model + Harness 与四种 Token 成本口径（Cost-per-Task）',
        '四条工程师深度学习路线（覆盖全站 18 章与 10 大实验室）',
        '2026 关键数字四表（含 Vera Rubin / MI455X / Ironwood TPU7x、DeepSeek-V4.1-Flash 890 B/tok、Qwen4 1M NVFP4 KV、Sleep Mode 与 pass^k / CaMeL）与符号速查'
      ],
      embeddedLabs: [],
      keywords: [
        '导读', '统一工程栈', '数据搬移', '屋顶线', 'Roofline', 'MFU', 'MBU', '关键数字',
        '李博杰', 'Bojie Li', '深入理解 AI Infra', '深入理解 AI Agent',
        'Token Economics', 'Token 成本四分法', 'Cost-per-Task', 'Cost per Successful Task', '成功任务成本',
        'Agent = Model + Harness', 'Agent = LLM + 上下文 + 工具', '学习路线', '阅读路线',
        'H100', 'H200', 'B200', 'GB200', 'GB300', 'NVL72', 'Vera Rubin', 'HBM4', 'NVLink 6',
        'MI455X', 'Ironwood', 'TPU v7', 'TPU7x', 'DeepSeek-V4.1-Flash', '890 B/tok', 'Qwen4', 'Qwen4-35B-A3B', 'Sleep Mode',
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
      summary: '以数据搬移五问、扫盘率（Sweep Rate）与屋顶线模型系统拆解六款旗舰 GPU（H100→H200→B200/GB200→GB300→Vera Rubin NVL72 2026.10 修订与双 Die 跨片 HBM 悬崖 / 8.08× 生产吞吐）的稠密 vs 2:4 稀疏算力、HBM4 19.2 TB/s、4× BF16 exp2 与两步差异归因法，并全景横向对比 2026 机柜级异构算力（AMD MI455X 5,000T BF16 / 23.3 TB/s / UALoE 3.6 TB/s / OCP MXFP4、Google Ironwood TPU7x 双芯粒、AWS Trainium3 / Trainium3SR、NVIDIA Groq 3 LPX 40 PB/s SRAM 与华为 Atlas 950 SuperPoD / Ascend 950DT）。',
      topics: [
        'Dense vs 2:4 稀疏算力陷阱（2× / 1.33× / 1.43×）',
        'HBM3/HBM3e/HBM4 带宽墙、扫盘率与屋顶线拐点 I*',
        'Vera Rubin NVL72（288 GB / 19.2 TB/s / 3.0 TB/s NVLink 6 / 4× exp2 / 跨 Die HBM 局部性）',
        '数据搬移五问与 MFU/MBU 两步差异归因法',
        '2026 机柜级异构算力全景（MI455X UALoE / Ironwood TPU7x / Trainium3SR / Groq 3 LPX / Atlas 950 SuperPoD）'
      ],
      embeddedLabs: [{ id: 'calc-1', mode: 'roofline', label: 'Roofline 与算术强度估算器' }],
      keywords: [
        'AI Infra', 'Roofline', '屋顶线', '算术强度', 'Arithmetic Intensity', 'Ridge Point', '拐点',
        'Tensor Core', 'Dense', '2:4 Sparse', '稀疏算力陷阱', 'H100', 'H200', 'B200', 'HGX B200',
        'GB200 NVL72', 'GB300 NVL72', 'Vera Rubin', 'NVL72', 'Hopper', 'Blackwell', 'HBM3', 'HBM3e',
        'HBM4', '19.2 TB/s', '内存墙', '数据搬移', 'Sweep Rate', 'exp2', 'NV-HBI', '跨 Die HBM 悬崖',
        'NVLink 4', 'NVLink 5', 'NVLink 6', 'NVSwitch', 'MFU', 'MBU',
        'MI455X', 'AMD Helios', '23.3 TB/s', 'UALoE', 'OCP MXFP4', 'Ironwood', 'TPU v7', 'TPU7x', '7.38 TB/s',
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
      summary: '深入 SIMT 合并访存、32-Bank SMEM XOR Swizzle、Hopper TMA+WGMMA 与 Blackwell tcgen05.mma/TMEM/2-CTA，系统解析 FlashAttention-1/2/3/4（FMA exp2 仿真、反向 D_i、Split-KV FlashDecoding）、FlashMLA、DeepGEMM、Humming/SFFS/TensorBridge，以及 Triton/PyTorch Helion/TileLang/CuTe-DSL/NVIDIA cuTile/AMD FlyDSL+AITER/CUTLASS v4.9.0/低延迟 Mega-Monokernel 与自动化内核 Agent（CAKE / KDA / ARTISAN）。',
      topics: [
        'GPU 存储层次、32-Bank SMEM XOR Swizzle 与 TMA + WGMMA',
        'Online Softmax、反向 D_i 与 FlashAttention-1/2/3/4 (FMA exp2 / TMEM / 2-CTA)',
        'Split-KV FlashDecoding、FlashMLA、DeepGEMM 与 Humming / SFFS / TensorBridge',
        '编译栈光谱：Triton / Helion / TileLang / CuTe-DSL / cuTile (TileIR) / AMD FlyDSL + AITER / CUTLASS v4.9.0',
        'Piecewise CUDA Graphs、CUDA PDL、低延迟 Mega/Monokernel 与内核进化 Agent（CAKE / KDA / ARTISAN）'
      ],
      embeddedLabs: [],
      keywords: [
        'GPU 算子', 'Kernel', 'SRAM', 'SMEM', 'SMEM Bank', 'XOR Swizzle', 'TMEM', 'Tiling', '分块',
        'Online Softmax', '在线 Softmax', 'FlashAttention', 'FlashAttention-2', 'FlashAttention-3',
        'FlashAttention-4', 'Split-KV', 'FlashDecoding', 'TMA', 'WGMMA', 'Warp Specialization',
        'SM90', 'SM100', '2-CTA MMA', 'tcgen05', 'FMA exp2', 'FlashMLA', 'DeepGEMM',
        'Triton', 'Helion', 'PyTorch Helion', 'FlexAttention', 'CUTLASS', 'CUTLASS v4.9.0', 'CuTe', 'CuTe-DSL',
        'cuTile', 'TileIR', 'FlyDSL', 'AMD FlyDSL', 'AITER', 'ROCm AITER',
        'TileLang', 'torch.compile', 'TorchInductor', 'torch.compiler.precompile', 'CUDA Graph', 'Piecewise CUDA Graph',
        'CUDA PDL', 'Programmatic Dependent Launch', 'MegaKernel', 'Monokernel', 'sgl-nvidia-mega', 'sgl-amd-mono',
        'CAKE', 'KDA', 'Kernel Design Agent', 'ARTISAN', 'Humming', 'SFFS', 'TensorBridge', '算子融合'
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
      summary: '定量证明 Prefill（TTFT）与 Decode（TPOT/ITL）的屋顶线分裂及饱和批 B*，建立 MHA/GQA/MLA/Gemma SWA/Kimi KDA/DeepSeek-V4.1-Flash 890 B/tok 精确 KV 账本，深度剖析 PagedAttention、vLLM V1、SGLang v1.0.1（Consortium / Rust sgl-router / Unified Radix Cache）、TensorRT-LLM v1.3.0 纯 PyTorch 后端、Dynamo v1.8.0 / NIXL v1.6.0（CVE-2026-67467），以及 Qwen4（~3.8B / 20.5B Host PLE）、GLM-5.4 循环槽位展开、MFlashKV、Sleep Mode v2 与防蒸馏防护。',
      topics: [
        'Prefill vs Decode 算术强度、饱和批 B* 与 TTFT/TPOT/ITL',
        'MHA / GQA / MLA / DeepSeek-V4.1-Flash (890 B/tok) / Gemma SWA / Kimi KDA 精确 KV 账本',
        'PagedAttention、Continuous Batching 与 Unified Chunked Prefill',
        '三大推理引擎 2026-12 基线：vLLM V1、SGLang v1.0.1 (sgl-router / HiSparse) 与 TensorRT-LLM v1.3.0 纯 PyTorch 后端',
        '分层 KV 卸载（Dynamo v1.8.0 / NIXL v1.6.0 / LMCache / Mooncake / HiCache）、Qwen4 20.5B Host PLE、GLM-5.4 循环展开与 Cache-Pinned Routing'
      ],
      embeddedLabs: [{ id: 'calc-1', mode: 'kv', label: 'KV Cache 与最大批大小估算器' }],
      keywords: [
        '推理引擎', 'Prefill', 'Decode', 'TTFT', 'TPOT', 'ITL', 'SLO', 'KV Cache', '显存管理',
        'PagedAttention', 'vLLM', 'vLLM V1', 'EngineCore', 'RECOMPUTE', 'Continuous Batching',
        '连续批处理', 'Chunked Prefill', 'Sarathi-Serve', '分块预填充', 'Prefix Caching', '前缀缓存',
        'RadixAttention', 'SGLang', 'SGLang v1.0', 'SGLang v1.0.1', 'SGLang Consortium', 'sgl-router', 'Unified Radix Cache', 'HiSparse', 'SSD Expert Pack',
        'HiCache', 'LMCache', 'Mooncake Store', 'Dynamo', 'Dynamo v1.8', 'Dynamo v1.8.0', 'Dynamo Sidecar', 'Dynamo KVBM', 'NIXL', 'NIXL v1.6.0', 'CVE-2026-67467',
        '分层 KV', 'TensorRT-LLM', 'TensorRT-LLM v1.3.0', 'PyTorch-Only Backend', 'KVCacheManagerV2', 'MLA', 'GQA', 'MHA', 'Hybrid GDN',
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
      summary: '深入大规模集群推理四大武器：PD 分离、DWDP / HBM KV Pool / DPLB 与按层流水 KV 迁移（DistServe/Mooncake/Dynamo v1.8.0+NIXL v1.6.0/AFD）；Wide-EP MoE 服务（批内专家并集、DP-Attention、DeepEP/UCCL-EP、Cov-EPLB 二阶共激活与纯异步 Async EPLB、DBO/TBO、Atlas 950 DEP64）；无损投机解码（EAGLE-3/4、DFlash2、DSpark 变长验证、批自适应与草稿 KV 分离）；全谱量化（FP8/Marlin W4A16/NVFP4 vs OCP MXFP4/KV 量化）。',
      topics: [
        'PD 分离、DWDP / HBM KV Pool / DPLB 与按层流水 KV 迁移：DistServe、Mooncake 与 Dynamo v1.8.0 + NIXL v1.6.0',
        'Wide-EP MoE 服务：专家并集、DP-Attention、DeepEP、Cov-EPLB、Async EPLB、DBO/TBO 与 Atlas 950 DEP64',
        '无损投机解码：EAGLE-2/3/4、DFlash2、MTP/DSpark、批自适应步长、分离草稿 KV 与三大屋顶线物理区',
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
        'DFlash', 'DFlash2', 'Batch-Adaptive Speculation', 'Disaggregated Draft KV',
        'Tree Attention', 'MagicDec', 'B_break_even', 'MTP', 'DSpark', '量化', 'Quantization',
        'SmoothQuant', 'GPTQ', 'AWQ', 'Marlin', 'W4A16', 'FP8', 'KV 量化', 'Attention Sink',
        'OCP MXFP4', 'NVFP4', 'E2M1', 'E4M3', 'E8M0', 'Wide-EP', 'MoE 推理', 'DP-Attention',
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
      summary: '从机内 Scale-Up（NVLink 4/5/6、NVSwitch 8→72 卡域、Rubin Counted Writes 及 2026-12 原生 UALink 转向以太网底座的 UALoE 与 OCP ESUN）到跨机 Scale-Out（IB NDR/XDR SHARPv4、Spectrum-X800、RoCEv2 DCQCN/PFC/ECMP 与 UEC 1.0/1.1 Scale-Up），剖析 NCCL 算法（Ring/Tree/NVLS/PAT、AlgBW vs BusBW、NCCL v2.32 Device API / GIN 近零 SM 税）、PyTorch 2.16 Mooncake 传输及 DeepEP IBGDA vs UCCL-EP 通信栈。',
      topics: [
        'Scale-Up 互联：NVLink 4/5/6、NVSwitch 域、Rubin Counted Writes 与 2026-12 UALoE / OCP ESUN 转向',
        'Scale-Out 网络：IB NDR/XDR (SHARPv4)、RoCEv2 (DCQCN/PFC/ECMP) 与 UEC 1.0/1.1 Scale-Up 扩展',
        'NCCL 内核解剖：Ring/Tree/NVLS/PAT、Device API (LSA/Multimem) / GIN (v2.32)、SM 占用税与交叉点 M*',
        'MoE All-to-All 高速传输：NVSHMEM/IBGDA DeepEP vs UCCL-Tran/UCCL-EP 与 PyTorch 2.16 Mooncake 后端'
      ],
      embeddedLabs: [{ id: 'calc-8', mode: '', label: '集合通信 α-β 延迟、BusBW 与计算重叠估算器' }],
      keywords: [
        '互联', '集合通信', 'NVLink 6', 'NVSwitch', 'NVLS', 'UALink', 'Ultra Accelerator Link',
        'UALoE', 'UALink over Ethernet', 'ESUN', 'OCP ESUN', 'Marvell UALink 转向',
        'AMD Helios', 'Infinity Fabric', 'Load/Store 内存语义', '开放 Scale-Up',
        'InfiniBand NDR', 'XDR', 'SHARPv4',
        'Spectrum-X800', 'RoCEv2', 'DCQCN', 'ECN', 'PFC 死锁', 'ECMP', 'UEC 1.0', 'UEC 1.1', 'UEC 1.1 Scale-Up',
        'Packet Spraying', 'NCCL', 'NCCL Device API', 'GIN', 'LSA', 'Multimem', 'NCCL v2.32', 'Ring', 'Tree', 'PAT', 'AlgBW', 'BusBW', 'NVSHMEM', 'IBGDA',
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
      id: 'b1',
      track: 'training',
      code: 'B1',
      title: '现代大模型架构深度解析：MLA、稀疏/混合线性、MoE 与 MTP',
      subtitle: 'Modern LLM Architecture Deep Mechanics: MLA, Sparse/Hybrid, MoE & MTP',
      difficulty: 3,
      readMinutes: 34,
      roles: ['架构 / 预训练工程师', 'AI Infra / 系统工程师'],
      summary: '从硬件显存与带宽约束推导 2024–2026 核心架构演化：Pre/Zero-Centered RMSNorm、QK-Norm、ResFormer、三大残差前沿（DeepSeek mHC、Kimi K3 Block AttnRes、Qwen4 门控残差）、RoPE/YaRN/iRoPE/Gemma 4 (SWA + K=V 共享)、MLA 解压 vs 吸收、NSA/MoBA/DSA/MiniMax M4 MSA2、Mamba-2/GDN/Kimi KDA 混合线性、GLM-5.4 循环深度（78→106 层）、DeepSeek-V4.1-Flash CED（890 B/tok）与 Engram、Amazon Ergo ReLU² 激活稀疏及 MegaBlocks MoE。',
      topics: [
        '归一化、激活稀疏与三大残差前沿：QK-Norm、Amazon Ergo ReLU²（84–97% 零稀疏）、mHC vs Block AttnRes vs 门控残差',
        '位置编码与局部窗口：RoPE/YaRN、Llama 4 iRoPE 与 Gemma 3–4（5:1 SWA、p-RoPE、K=V 全局共享与 PLE）',
        'MLA 精确矩阵维度、Prefill 解压 vs Decode 吸收（4× FLOP 陷阱）与 DeepSeek-V4.1-Flash CED+CSA2（890 B/tok）',
        '稀疏/混合线性与新维度：NSA/MoBA/DSA/MiniMax M4 MSA2、Mamba-2/GDN/Kimi K3.1 (KDA+DSA)、GLM-5.4 循环深度与 Engram/Qwen4-Max',
        'MegaBlocks Dropless Grouped GEMM、LatentMoE、无辅助损失 MoE 与因果顺序 MTP'
      ],
      embeddedLabs: [{ id: 'calc-4', mode: '', label: 'Attention / RoPE-YaRN / MoE 路由实验室' }],
      keywords: [
        '模型架构', 'Transformer', 'Pre-Norm', 'RMSNorm', 'Zero-Centered RMSNorm', 'SwiGLU', 'QK-Norm',
        'ResFormer', 'Value Residual', 'mHC', 'Manifold-Constrained Hyper-Connections', '流形约束超连接',
        'AttnRes', 'Block Attention Residuals', '残差注意力', 'Sinkhorn', 'Engram', 'Conditional Memory', '条件记忆', 'N-gram',
        'GLM-5.4', 'Looped Transformer', '循环深度', 'Two-Bank Hybrid KV',
        'Kimi K3', 'Kimi K3.1', 'Kimi K3.1 Pro', 'Kimi K3.2 Flash', 'LatentMoE',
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
      summary: '建立万卡训练的精确显存与通信模型：静态状态 16Ψ/12Ψ 与 Korthikanti 激活显存公式（覆盖无重算 237.57 GB → 选择性注意力重算 22.82 GB/+4.76% FLOPs → 全重算 1.34 GB），系统解析 ZeRO-1/2/3/HSDP/FSDP2 DTensor 与 Meta AutoParallel、TP+SP、流水线调度演化（1F1B → ZB1P/ZB2P/ZBV → DualPipe → 环状循环模型 Loop-PP）、CP（Ring/Ulysses/USP 与 Composable Exact CP）及节点限制 EP。',
      topics: [
        '静态显存（16Ψ vs 12Ψ）与 Korthikanti 选择性激活重算精确推导',
        'DP / ZeRO-1/2/3 / HSDP、PyTorch FSDP2 (DTensor) 与 Meta AutoParallel 自动 SPMD 规划',
        'TP + SP 精确通信等价性与机内 NVLink 约束',
        'PP 气泡演化：1F1B → ZB1P → ZB2P / ZBV → DualPipe / DualPipeV → Loop-PP 环状流水调度',
        'CP (Ring / Ulysses / USP / Composable Exact CP 512K–1M) 与节点限制 EP 并行拓扑'
      ],
      embeddedLabs: [{ id: 'calc-2', mode: '', label: '5D 分布式并行拓扑、显存与通信计算器' }],
      keywords: [
        '5D 并行', '3D 并行', 'Korthikanti', 'Selective Recompute', '激活重算', 'DP', 'ZeRO',
        'ZeRO-1', 'ZeRO-2', 'ZeRO-3', 'HSDP', 'FSDP2', 'DTensor', 'AutoParallel', 'TorchTitan', 'TP', 'SP', 'TP+SP',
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
      summary: '深入 BF16/FP8（DeepSeek-V3 1×128/128×128 + WGMMA FP32 提升）与两代 FP4 预训练（Blackwell MXFP8/NVFP4、Quartet II MS-EDEN、MI355X 原生 MXFP4 + 确定性 Hadamard 及 Full-Stack FP4 优化器状态），对比 AdamW、SOAP 与后 Muon 谱系（MuonClip、Polar Express、NorMuon、Dion3 6× 提速），并给出 Loss Spike 取证与 ByteCheckpoint/ByteRobust/TorchFT 容错架构。',
      topics: [
        'FP8 细粒度分块、WGMMA 累加修复与两代 FP4 预训练（NVFP4 / Quartet II MS-EDEN / 原生 MXFP4 / Full-Stack FP4）',
        '优化器前沿：AdamW vs SOAP vs Muon / MuonClip → 后 Muon 演化（Polar Express / NorMuon / Dion3）',
        'Loss Spike 四类根因取证（Logit 爆炸、z-loss、β₂ 滞后、BF16 舍入）与混合精度预训练缩放律',
        '大规模训练容错体系：ByteCheckpoint、Gemini 内存 RDMA 恢复、ByteRobust (SOSP 2025) 与 TorchFT'
      ],
      embeddedLabs: [],
      keywords: [
        '低精度训练', 'FP8 训练', 'E4M3', '1x128', '128x128', 'WGMMA', 'FP32 累加', 'MXFP8',
        'NVFP4 预训练', 'Quartet II', 'MS-EDEN', 'Native MXFP4', 'Full-Stack FP4', 'Stochastic Rounding', '随机舍入', 'RHT', 'Hadamard',
        '优化器', 'AdamW', 'Adafactor', 'Shampoo', 'SOAP', 'Muon', 'Newton-Schulz', '牛顿-舒尔茨', 'Moonlight', 'MuonClip',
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
      summary: '打通 Mid-training → SFT 卫生 → DPO/SimPO/ORPO → PPO/GAE（含 GLM-5.2 长程 Critic 回归与 LoRA Without Regret）及 Schulman KL，构建统一 RLVR 谱系（RLOO/REINFORCE++/GRPO/Dr.GRPO/DAPO/GSPO/CISPO/Qwen SAPO、多奖励解耦 GDPO/AMRP/Constrained GRPO 与 ARLArena），剖析 DeepSeekMath-V2 Meta-Verifier、Rubrics as Rewards / Rubric Curriculum、MOPD / OPSD / V-OPD 自蒸馏与全谱验证体系。',
      topics: [
        'SFT 工程卫生（块对角 Packing、Assistant Mask 与梯度累积陷阱）与 DPO/SimPO/ORPO',
        'PPO + GAE（含 GLM-5.2 长程 Critic 回归）、LoRA Without Regret 与 Schulman KL（k1 / k2 / k3）',
        '统一 RLVR 策略梯度谱系：RLOO、GRPO、Dr.GRPO、DAPO、GSPO、CISPO、Qwen SAPO 与 GDPO / AMRP / Constrained GRPO',
        'DeepSeekMath-V2 Meta-Verifier、Rubrics as Rewards / Rubric Curriculum、MOPD / OPSD / V-OPD 与 Nemotron-Cascade 2'
      ],
      embeddedLabs: [{ id: 'calc-5', mode: '', label: '推理 RL（RLOO/GRPO/DAPO/GSPO/CISPO）动力学实验室' }],
      keywords: [
        '后训练', 'Post-Training', '对齐', 'Alignment', 'SFT', 'Sequence Packing', 'RLHF', 'PPO', 'GLM-5.2 Critic PPO',
        'LoRA Without Regret', 'LoRA RL', 'DPO', 'SimPO', 'ORPO', 'Schulman KL', 'k1', 'k2', 'k3', '推理强化学习', 'Reasoning RL',
        'RLVR', '可验证奖励', 'RLOO', 'REINFORCE++', 'GRPO', 'DAPO', 'Clip-Higher',
        'Dynamic Sampling', 'Dr.GRPO', '长度偏差', 'GSPO', '序列级重要性采样', 'CISPO', 'SAPO', 'Qwen SAPO',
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
      summary: '专章剖析大规模推理 RL 四大瓶颈，对比同步混部（veRL/OpenRLHF/RollPacker + vLLM Sleep Mode 3 MiB）与异步分离（AReaL/slime+APRIL/Miles/SkyRL-Agent + Anyscale FP8 Sync），精讲 TIS、MoE R3/PR2/IcePop、同网格 MXFP8 RL 与逐比特零失配全生态（REINFORCE Zero Lag 64、Miles+SGLang TOP、IsoExec、异构 GPU/Atlas 950、GLM-5.4 LoRA MXFP8 与 TPU v7 107×），以及 TTS 与快权重 TTT。',
      topics: [
        'RL 四大系统瓶颈：长尾 Rollout 气泡、拓扑割裂、FP8/BF16 失配与沙箱抖动',
        '同步混部（veRL / RollPacker / vLLM Sleep Mode 3 MiB）vs 异步分离（AReaL / slime+APRIL / Miles / SkyRL-Agent）',
        '权重同步、TIS、MoE R3/PR2/IcePop、同网格 End-to-End MXFP8 RL 与逐比特零失配（REINFORCE Zero / SGLang TOP / IsoExec / TPU v7 107×）',
        '测试时计算扩展（TTS）：Snell 计算最优分配、s1、DeepConf 与权重自适应 TTT（TTRL / In-Place TTT / Agentic-TTT）'
      ],
      embeddedLabs: [],
      keywords: [
        'RL Infra', 'RL 基础设施', 'veRL', '3D-HybridEngine', 'OpenRLHF', 'RollPacker', 'AReaL',
        'Bounded Staleness', 'slime', 'APRIL', 'Miles', 'SGLang TOP', 'True On-Policy', 'SkyRL', 'SkyRL-Agent',
        'TIS', 'MoE R3', 'Rollout Routing Replay', 'PR2', 'Online IcePop', 'Weight Sync', 'CUDA IPC', 'End-to-End MXFP8 RL',
        'Sleep Mode', '3 MiB', 'Zero-Mismatch', 'Bitwise', 'REINFORCE Zero', 'IsoExec', 'TPU v7 107x', 'GLM-5.4 LoRA RL', 'Heterogeneous RL', '异构 GPU RL',
        'Test-Time Compute', 'TTS', 'Best-of-N', 's1 Budget Forcing', 'DeepConf', 'PRM Tree Search', 'TTRL', 'In-Place TTT', 'Agentic-TTT'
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
      summary: '揭示 Chroma Context Rot 注意力腐烂机制，建立三云统一 1.25× 缓存写定价模型（Anthropic 5m 1.25× / 1h 2×、Gemini 4 1.25× 写 / 0.05× 读、OpenAI 1.25× 写与 272K 2× 悬崖），融合 Manus 五铁律、LazySweep（2612.28038，延迟清扫避免激进清理击穿缓存 1.6–2.3× 涨价）与 CliffCompaction（只截断不重写）、agentskills.io 三级 SKILL.md 与供应链治理、Letta/Mem0/Graphiti/Dreaming 记忆架构及 Hybrid RAG。',
      topics: [
        'Chroma Context Rot 与三云 1.25× Prompt Caching 收束（Anthropic / Gemini 4 / OpenAI 272K 悬崖）',
        'Manus KV-Cache 亲和五大铁律（5.83× 账单与 12.6× Prefill 物理根因）',
        'LazySweep（Mark Now, Sweep Later, 2612.28038）、Tool-Result Clearing 与 CliffCompaction（只截断不重写）',
        'agentskills.io 三级 SKILL.md 渐进披露、CSA 审计与 2026-12 skills.sh 供应链防线',
        '记忆系统演进（Letta/Mem0/MemConflict/Zep Graphiti 双时态/A-MEM/Dreaming）与 Hybrid RAG'
      ],
      embeddedLabs: [{ id: 'calc-6', mode: '', label: 'Agent 上下文窗口、KV 命中率与成本仿真器' }],
      keywords: [
        '上下文工程', 'Context Engineering', 'Context Rot', '上下文腐烂', 'Chroma', 'KV Cache',
        'Prompt Cache', 'Anthropic Prompt Caching', 'Gemini 4 Prompt Caching', '1.25x', '三云 1.25x', '272K 悬崖', 'OpenAI Prompt Caching',
        'prompt_cache_key', '前缀稳定性', 'Manus', 'Logit Masking', 'todo.md', 'Compaction',
        'LazySweep', 'Mark Now, Sweep Later', 'arXiv:2612.28038', '延迟清扫',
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
      summary: '系统拆解纵向工具协议 MCP（2025-11-25 → 2026-07-28 无状态 MRTR、SEP-2243/2549/414/2663/2640 Skills over MCP、MCP Apps、RFC 9207 与 SEP-3398 2027-03-30 周期）、AAIF 10 项目开放标准（Open Responses / OpenEnv / OpenSandbox）、横向跨智能体协议 A2A v1.0，以及 5 级安全执行沙箱谱系（Docker/gVisor CVE-2026-96812/Firecracker CVE-2026-122192/Kata/Wasm-V8）。',
      topics: [
        'MCP 协议演进：2025-11-25 ↔ 2026-07-28 Stateless MRTR、SEP-2243/2549/414/2663、MCP Apps 与 2027-03-30 周期',
        'AAIF 10 项目扩编（Skills over MCP SEP-2640、Open Responses、OpenEnv、OpenSandbox）与 OAuth 2.1 / RFC 9207 防御',
        'Linux Foundation A2A v1.0 横向协议：agent-card.json、Task 状态机与三绑定',
        '五级执行沙箱谱系与 2026 漏洞加固（Firecracker CVE-2026-122192、gVisor CVE-2026-96812、OpenSandbox）'
      ],
      embeddedLabs: [],
      keywords: [
        'MCP', 'Model Context Protocol', 'JSON-RPC 2.0', 'Streamable HTTP', 'Dual-era', 'MRTR',
        '2026-07-28', '2027-03-30', 'SEP-2567', 'SEP-2575', 'SEP-2322', 'SEP-2243', 'SEP-2549', 'SEP-414', 'SEP-2663', 'SEP-2640', 'SEP-3398',
        'MCP Apps', '无状态 MCP', 'Skills over MCP', 'CLI vs MCP', 'AAIF', 'Open Responses', 'OpenEnv', 'OpenSandbox',
        'OAuth 2.1', 'PKCE', 'RFC 9728', 'RFC 8707', 'RFC 9207', 'Tool Poisoning', 'Rug Pull', 'postmark-mcp',
        'A2A', 'Agent2Agent', 'agent-card.json', 'Task', 'Artifact', '沙箱', 'Sandbox', 'Docker',
        'gVisor Sentry', 'Gofer', 'CVE-2026-96812', 'Firecracker', 'MicroVM', 'UFFD', 'CVE-2026-122192', 'Kata', 'Wasm', 'WASI', 'V8 Isolates'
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
      summary: '深入垂直领域生产级 Harness 工程：剖析 Coding Agent（SWE-agent、OpenHands v1.57、Claude Code 2.1、Codex CLI、OpenAI Harness Engineering / GC Agent、11-Harness 实证与 HarnessTax、ProcPilot、Verification-Stopping Asymmetry、RepoDiet）、GUI Grounding（ComponentBench、OpenAI Skydive 含 Windows 与 GPT-6.3 Astra 24h 持久模式），以及全双工语音演进（Cartesia Sonic 3.6 级联 vs Gemini 4 Live 79.6% τ-voice 与 Gemini Live Duplex 1 原生全双工音视频）。',
      topics: [
        'Coding Harness 深度解剖：SWE-agent、OpenHands、Claude Code、Codex CLI、HarnessTax、ProcPilot 与 OpenAI GC Agent',
        '代码编辑原语、Verification-Stopping Asymmetry（AGENTS.md 84–86% 逃逸率）、RepoDiet 与 git worktree',
        'GUI/Computer-Use Grounding（ComponentBench）、OpenAI Skydive（含 Windows）与 GPT-6.3 Astra 24h Persistent Mode',
        '事件驱动异步与全双工语音（Cartesia Sonic 3.6 级联 vs Gemini 4 Live 79.6% / Gemini Live Duplex 1 原生音视频）'
      ],
      embeddedLabs: [],
      keywords: [
        'Coding Harness', 'SWE-agent', 'ACI', 'OpenHands', 'EventStream', 'Claude Code',
        'queryLoop', 'isConcurrencySafe', 'Codex CLI', 'HarnessTax', 'Scaffold Effect', 'ProcPilot', 'Verification-Stopping Asymmetry', 'RepoDiet', 'PurpAgent',
        'OpenAI Harness Engineering', 'Golden Principles', '黄金原则', 'AGENTS.md', '清债 GC Agent', 'GC Agent', 'Agent-First', 'LSP Diagnostic', 'Search-Replace', 'Unified Diff', 'LibCST',
        'git worktree', 'GUI Agent', 'Computer Use', 'ComponentBench', 'Skydive', 'OpenAI Skydive',
        'GPT-6 Astra', 'GPT-6.1 Terra', 'GPT-6.3 Astra', '24h Persistent Mode', 'OSWorld 2.1', '实时视频流', 'Mid-Turn Steering', '回合中途引导',
        'Set-of-Mark', 'AX-tree', '全双工语音', 'Voice Agent', 'Mimi', 'Barge-in', 'AEC', 'tau-voice', 'Cartesia Sonic 3.6', 'Gemini 4 Live', 'Gemini Live Duplex', 'Gemini Live Duplex 1'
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
      summary: '系统拆解多智能体上下文经济学（+90.2% 收益 vs ~15× Token、Anthropic 43,000 并发实证 / 195× 扩张 / 1× Opus 5.5 胜 4× Opus 5、Graph Engineering 图工程与 Artifact 交接）、可执行环境 Agentic RL（AAIF OpenEnv、SWE-Gym/R2E-Gym/SWE-smith/AgentFly/SWE-MILE 2609.32631/EditRL 与 Multi-Harness RL），以及李博杰四类更新载体与 DSPy/GEPA/Live-SWE-agent/睡眠巩固闭环。',
      topics: [
        '多智能体上下文经济学、Anthropic 43,000 并发（195× 扩张与自动官僚死锁）、Graph Engineering 图工程与编排拓扑',
        '可执行 Agentic RL：AAIF OpenEnv、SWE-Gym、R2E-Gym、SWE-smith、AgentFly、SWE-MILE (2609.32631)、EditRL 与 Multi-Harness RL',
        '非权重持续进化与四类更新载体（知识 → 指令 → 确定性程序 → 模型权重）',
        'DSPy / GEPA 反思优化、Live-SWE-agent 运行时进化与离线睡眠巩固门禁'
      ],
      embeddedLabs: [],
      keywords: [
        '多智能体', 'Multi-Agent', 'Orchestrator-Worker', 'Handoffs', 'Cancellation Token',
        'Anthropic 43000', 'Anthropic 43,000', 'Automated Bureaucracy', '自动官僚死锁', 'team scaling factor',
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
      summary: '构建四层生产评测与后饱和基准审计（SWE-bench Pro V2、Terminal-Bench 4.1、DeepSWE-Pro、METR Q4 2026 3.6 个月倍增与 Dec 19 Reward Hacking、The Goodhart mirage 31% 误拒与 39 处排名倒挂、SlopCodeBench/SWE-CI/SusVibes v4/PurpAgent），精算 pass^k、Cohen’s κ 与 Rogan–Gladen，规范 OTel GenAI 薄适配层，并以 LeaderboardCoup、NVIDIA SkillSpector、OWASP AIVSS v1.0 与 CaMeL 构筑可证明安全防线。',
      topics: [
        '四层生产评测与后饱和基准审计：SWE-bench Pro V2、Terminal-Bench 4.1、DeepSWE-Pro、METR Q4 2026 与 The Goodhart mirage',
        '长期代码维护与安全基准（SlopCodeBench / SWE-CI / SusVibes v4 / SecureVibeBench / PurpAgent / Beyond Passing Tests）',
        '可靠性与裁判校准（pass^k、Cohen’s κ、Rogan–Gladen、Insights Generator）与 OpenTelemetry GenAI (gen_ai.*) 薄适配层',
        '可证明安全防线：致命三要素、LeaderboardCoup (skills.sh)、NVIDIA SkillSpector、OWASP AIVSS v1.0 与 DeepMind CaMeL'
      ],
      embeddedLabs: [{ id: 'calc-9', mode: '', label: 'Agent 可靠性（pass^k）、XGrammar 消融与 Judge 校准实验室' }],
      keywords: [
        '评测', 'Evaluation', 'SWE-bench Pro', 'SWE-bench Pro V2', 'Terminal-Bench', 'Terminal-Bench 4.1', 'DeepSWE-Pro', 'arXiv:2612.37611',
        'OSWorld 2.0', 'OSWorld 2.1', 'τ²-bench', 'BFCL V4', 'METR', 'METR Q4 2026', 'Goodhart mirage', 'The Goodhart mirage', 'arXiv:2612.39507',
        'SlopCodeBench', 'SWE-CI', 'SusVibes', 'SecureVibeBench', 'PurpAgent', 'RepoDiet',
        'Beyond Passing Tests', '代码腐化', 'Vibe Coding 安全', 'Cost-per-Task',
        'pass^k', 'pass@k', 'LLM-as-a-Judge', 'Cohen κ', 'Rogan-Gladen',
        'Insights Generator', 'OpenTelemetry', 'OTel GenAI', 'gen_ai', 'Lethal Trifecta',
        'Rule of Two', 'OWASP Agentic', 'AIVSS', 'OWASP AIVSS', 'LeaderboardCoup', 'skills.sh', 'SkillSpector', 'arXiv:2612.38115',
        'EchoLeak', 'CVE-2025-32711', 'CaMeL', 'HITL'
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
      summary: '集中提供 9 大纯前端确定性量化计算器（Roofline/KV 含 MI455X 23.3 TB/s OCP MXFP4 与 Ironwood 7.38 TB/s、5D 并行/重算、PD 分离、Attention/RoPE/MoE、推理 RL 与 GDPO、Agent KV 成本与 Cost-per-Task、投机解码拐点、集合通信 α-β、Agent 可靠性与裁判校准）与 4 场景 ReAct/Harness 轨迹步进回放器。',
      topics: [
        'Calc 1: 显存、KV Cache 与屋顶线估算器（含 Vera Rubin NVL72 / MI455X OCP MXFP4 / Ironwood TPU7x / Qwen4-35B-A3B）',
        'Calc 2: 5D 分布式并行、Korthikanti 激活重算与 ZB2P/ZBV/DualPipe 气泡计算器',
        'Calc 3: Prefill/Decode 与按层流水 PD 分离 + 分层 KV 卸载仿真器',
        'Calc 4: Attention MLA 解压/吸收、RoPE/YaRN 与 MoE 路由实验室',
        'Calc 5: 推理 RL (RLOO/GRPO/DAPO/Dr.GRPO/GSPO/CISPO + Conditional GDPO + Schulman KL + TIS) 实验室',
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
        '集合通信', 'BusBW', 'DeepEP', 'UALink', 'OCP MXFP4', 'MI455X', 'Ironwood', 'Qwen4',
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
      summary: '说明本站独立原创定位与对李博杰两部 Apache-2.0 开源姊妹著作（《深入理解 AI Agent》v3.0/v3.1 含 111 实验 / 10 章 / 16 语种 / Graph Engineering 与《深入理解 AI Infra》2026-12-04 含 DeepSeek-V4.1/DeepInfer、TeleChat/Xing 4 与 2026-09 Token Cost 报告）的方法论致谢、可复制 BibTeX 引用，以及 Track A/B/C 全部 2024–2026-12 经核验一手论文、硬件手册与协议规范带注解索引。',
      topics: [
        '独立原创与方法论致谢（Colophon）',
        '李博杰两部 2026 开源姊妹著作（ai-agent-book v3.0/v3.1 111 实验、ai-infra-book 2026-12-04 更新与 Token Cost 报告）与 2025 译著消歧',
        '可复制 BibTeX 引用格式',
        'Track A / B / C 分类 2024–2026-12 经核验一手文献注解与跨章反链索引'
      ],
      embeddedLabs: [],
      keywords: [
        '参考文献', 'References', '原著致谢', 'Colophon', '李博杰', 'Bojie Li',
        '深入理解 AI Agent', '111 实验', '111 个实验', 'v3.1', '深入理解 AI Infra', '2026-12-04', 'TeleChat 4', 'Xing 4', 'Token Cost 2023-2026', 'Graph Engineering',
        '图解大模型', 'Hands-On LLM', '图解 DeepSeek 技术', 'BibTeX', 'Apache-2.0', 'arXiv',
        'Engram', 'mHC', 'Qwen4', 'GDPO', 'Meta-Verifier', 'Sleep Mode', 'Zero-Mismatch',
        'Harness Engineering', 'Skills over MCP', 'Skydive', 'SlopCodeBench', 'SusVibes',
        'Cost-per-Task', '论文索引', '延伸阅读', '学习路线'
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
      summary: '切换 H100→GB300、Vera Rubin NVL72、AMD MI455X（23.3 TB/s / 5,000T BF16 / OCP MXFP4）与 Google Ironwood（TPU7x 7.38 TB/s）及 Llama-3 70B / DeepSeek-V3 / Qwen4-35B-A3B（~3.8B + 20.5B Host PLE）/ Kimi Linear / Gemma 3，实时计算屋顶线拐点、BF16/FP8/NVFP4/MXFP4 KV 账本与最大并发批大小。'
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
