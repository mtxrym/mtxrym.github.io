/* ==========================================================================
   LLM Engineering Guide v3 — Track A (AI Infra) Part 3: A7, A8
   Registers 'a7', 'a8' on window.LLMGuide
   ========================================================================== */
(function (global) {
  'use strict';

  var guide = global.LLMGuide;
  if (!guide || typeof guide.registerChapters !== 'function') return;

  /* ------------------------------------------------------------------------
     Chapter A7: 生产推理平台工程：K8s GPU 编排、API 网关、冷启动与压测
     (Production Serving Platform: K8s GPU Orchestration, AI Gateways, Cold Start & Load Testing)
     ------------------------------------------------------------------------ */
  var a7Html = [
    '<div class="reading-guide">',
    '  <p class="reading-guide-title">阅读指引 · 本章定位与前置知识</p>',
    '  <ul>',
    '    <li><strong>适用角色</strong>：后端 / 全栈转大模型工程师、AI Infra / 推理平台工程师、SRE 与 Agent 系统架构师（从单机 Demo 跨入多租户 7&times;24 生产推理平台的必修核心章）。</li>',
    '    <li><strong>前置知识</strong>：已完成 <a class="cross-link" href="#f3">F3 单卡起步</a>（跑通单卡 <code>vllm serve</code>）并掌握 <a class="cross-link" href="#a3">A3 推理引擎内核</a> 中的 TTFT/ITL、KV Cache 显存池与前缀缓存原理；具备基础 Docker 与 Kubernetes 概念。</li>',
    '    <li><strong>本章主线</strong>：打通“单机能跑 &rarr; 集群稳跑”的六道工程关卡——从 <strong>K8s GPU 编排与多机拓扑（GPU Operator / MIG / MPS / DRA / LeaderWorkerSet）</strong> 出发，切入 <strong>Gateway API Inference Extension（EPP）与 <code>llm-d</code> KV 感知路由</strong> 及 <strong>KEDA 弹性扩缩容</strong>，系统拆解将冷启动从 7 分钟压进 15 秒的<strong>流式权重加载与 <code>cuda-checkpoint</code> (CRIU)</strong> 工程，补齐线上最后一公里的 <strong>LLM API 网关（SSE 零缓冲取消、RPM/TPM 令牌桶、熔断降级）</strong>，最后落脚于防 <strong>Coordinated Omission</strong> 的开环 Poisson 压测容量规划与<strong>推理集群 SRE / GPU TEE 机密计算</strong>。</li>',
    '  </ul>',
    '</div>',

    '<div class="problem-opener">',
    '  <p class="problem-opener-label">OPENING ENGINEERING PUZZLE · 单机丝滑的 vLLM，为什么搬上 Kubernetes 第一天就全线雪崩？</p>',
    '  <p>你的团队在单台开发机上用一行 <code>vllm serve</code> 稳稳跑起了 8B 与 70B 对话服务，本地压测延迟漂亮得令人放心。可真正上线 Kubernetes 承接早高峰流量后，仅仅 15 分钟内就连续炸出四起让后端与运维怀疑人生的事故：</p>',
    '  <p><strong>事故一（7 分钟扩容冷启动）：</strong>流量尖峰到来，新弹出的 70B 副本卡在 <code>ContainerCreating</code> 与权重初始化整整 <strong><code>420 秒</code>（7 分钟）</strong>——先花 2 分钟拉取 16 GB CUDA 镜像，再花 4 分钟从对象存储串行拉取 <code>141.11 GB</code> BF16 权重并反序列化，最后花 1 分钟捕获 CUDA Graph；等新 Pod 终于 Ready，早高峰已经把老副本彻底打崩。</p>',
    '  <p><strong>事故二（轮询负载均衡直接腰斩前缀命中率）：</strong>8 个推理副本前端挂了标准 K8s Service / Round-Robin 负载均衡，多轮 Agent 会话的连续 10 轮请求被均匀撒向 8 台不同机器，原本单机高达 <strong><code>88%</code> 的前缀缓存命中率瞬间暴跌至 <code>12.5%</code></strong>，等效 Prefill 算力消耗凭空暴涨 <code>7.3&times;</code>，P99 TTFT 从 <code>380 ms</code> 飙破 <code>4.2 秒</code>。</p>',
    '  <p><strong>事故三（HPA 装睡，KV 显存已 99% 爆仓）：</strong>默认按 CPU 利用率配置的 HPA 看着容器 <code>CPU = 8%</code> 纹丝不动，甚至改按 <code>DCGM_FI_DEV_GPU_UTIL</code> 监控也在单并发 Decode 时常年虚报 <code>96%</code> 触发误扩容；与此同时真实瓶颈指标 <code>vllm:gpu_cache_usage_perc</code> 早已冲到 <strong><code>99%</code></strong>，等待队列 <code>num_requests_waiting</code> 积压了 <code>140</code> 条请求并引发频繁抢占重算。</p>',
    '  <p><strong>事故四（Nginx 缓冲卡顿与幽灵算力空烧）：</strong>前端抱怨回答总是一整段一整段蹦出来而非逐字流式吐出，且用户点击“停止生成”或超时重试后，后端 GPU 监控显示依然在满载生成——原来 Ingress 默认开启了代理缓冲吞掉 SSE 块，且网关未把客户端断连信号透传为上游取消，导致全集群 <strong><code>25–35%</code> 的昂贵 GPU 算力全在为早已离开的客户端生成“幽灵 Token”</strong>！本章将按真实生产架构逐一拆解并根治这四类平台级顽疾。</p>',
    '</div>',

    '<h2 id="a7-k8s-gpu">一、容器化与 Kubernetes GPU 编排：切分机制、拓扑亲和与多机调度</h2>',
    '<p>把推理引擎装进容器并不难，难的是让 Kubernetes 这个为无状态 CPU 微服务设计的编排器，真正理解 GPU 显存硬隔离、NUMA/NVLink 物理拓扑以及多机多卡推理作业的“同生共死”语义。生产推理平台的地基由三层组成：节点运行时层（Container Toolkit + GPU Operator）、卡级资源切分与拓扑层（MIG / MPS / Time-Slicing / DRA），以及多节点副本编排层（LeaderWorkerSet / KServe / Ray Serve）。</p>',

    '<h3 id="a7-container-operator">1. 容器化底座：Docker、NVIDIA Container Toolkit、GPU Operator 与 /dev/shm 陷阱</h3>',
    '<p>标准 Linux 容器仅隔离命名空间与 cgroups，并不包含内核态显卡驱动。GPU 容器化遵循“<strong>宿主机提供内核驱动 <code>nvidia.ko</code>，容器内携带用户态 CUDA Runtime/cuBLAS/NCCL</strong>”的解耦契约：<code>nvidia-container-toolkit</code> 通过 <strong>CDI（Container Device Interface）</strong> 在容器创建阶段将 <code>/dev/nvidia*</code> 设备节点与宿主机驱动库 <code>libcuda.so</code> 注入容器，使不同 Pod 可以安全共存于同一台宿主机而各自使用不同版本的 PyTorch 与 CUDA Toolkit。</p>',
    '<p>在数十至数千节点的 Kubernetes 集群中，人工在每台宿主机维护驱动版本、设备插件与监控代理极易产生配置漂移。业界标准做法是部署 <strong>NVIDIA GPU Operator</strong>，用 DaemonSet 一次性统一托管五大核心组件：① <strong>Node Feature Discovery (NFD)</strong>（自动给节点打上 GPU 型号、显存容量、MIG 能力与计算能力标签）；② <strong>Driver Container</strong>（按节点内核自动装配或对接预装驱动）；③ <strong>NVIDIA Device Plugin / DRA Driver</strong>（向 kubelet 上报可调度 GPU 资源）；④ <strong>DCGM Exporter</strong>（以 Prometheus 格式暴露每卡温度、功耗、ECC、XID 与 Tensor Core 活跃度）；⑤ <strong>MIG Manager</strong>（声明式热切换节点 MIG 切分模板）。</p>',
    '<p><strong>第一条上线必踩坑——<code>/dev/shm</code> 默认 64 MB 静默炸裂：</strong>Docker 与 Kubernetes 默认给每个容器挂载仅 <code>64 MB</code> 的 <code>/dev/shm</code> 共享内存。而 vLLM V1 的多进程 <code>EngineCore</code> IPC 队列、PyTorch <code>DataLoader</code> 以及单机多卡 NCCL P2P 共享内存通信动辄消耗数 GB 共享内存——一旦 <code>/dev/shm</code> 写满，推理容器会直接抛出晦涩的 <code>SIGBUS (Bus error)</code> 或 <code>NCCL unhandled system error</code> 崩溃。生产 Pod Spec 必须显式挂载内存型 <code>emptyDir</code>（<code>medium: Memory</code>，按单机卡数设为 <code>16Gi–64Gi</code>）并在节点级预留同等内存配额防止驱逐。</p>',

    '<h3 id="a7-gpu-slicing-dra">2. GPU 切分与动态资源分配对比：MIG vs MPS vs Time-Slicing vs K8s DRA</h3>',
    '<p>中小模型（如 7B/8B 路由模型、BGE-M3 Embedding、Cross-Encoder 精排与 Llama Guard 护栏模型）往往吃不满一张 80 GB H100 或 48 GB L40S，直接整卡独占会造成 70% 以上的成本浪费；而另一端，70B/671B 大模型跨卡部署又对 NVLink 域与 NUMA 亲和极其敏感。选错 GPU 切分机制，轻则延迟抖动 <code>5&times;</code>，重则单个业务 OOM 连坐拖死同卡全部在线服务：</p>',

    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr>',
    '        <th scope="col">GPU 共享 / 分配机制</th>',
    '        <th scope="col">算力与显存隔离级别</th>',
    '        <th scope="col">故障域与尾延迟特性</th>',
    '        <th scope="col">硬件支持与典型生产场景</th>',
    '      </tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>Time-Slicing</strong><br><small>Device Plugin 虚拟副本</small></td><td>无硬件显存限制；驱动层时间片轮转切换上下文</td><td><strong>共享故障域</strong>；任一 Pod 显存泄漏 OOM 直接打崩同卡邻居，切换抖动大</td><td>全系 NVIDIA GPU；<strong>仅限开发机 / Notebook / 离线低优测试</strong>，严禁多租户 SLA 生产</td></tr>',
    '      <tr><td><strong>NVIDIA MPS</strong><br><small>多进程空间并发服务</small></td><td>空间 SM 比例限额（<code>ACTIVE_THREAD_PERCENTAGE</code>）+ 显存软上限（<code>PINNED_DEVICE_MEM_LIMIT</code>）</td><td>消除上下文切换延迟、吞吐高；但共享同一 MPS Server 与 GPU 故障域（致命 XID 全挂）</td><td>Volta/Ampere/Ada/Hopper/Blackwell；适合<strong>同租户混部</strong>（如 Embedding + Reranker + Guardrail）</td></tr>',
    '      <tr><td><strong>NVIDIA MIG</strong><br><small>硬件多实例切分</small></td><td><strong>硅片级硬隔离</strong>：独立 SM、独立 L2 切片、独立 HBM 控制器与显存带宽配额</td><td><strong>完全独立故障域与零噪音邻居</strong>；单实例 XID/OOM 零波及；代价是切分后禁用片间 NVLink P2P</td><td>A100/A30/H100/H200/B200（如 H100 可切 <code>1g.10gb</code>~<code>4g.40gb</code>）；<strong>多租户 7B/8B 与 SLA 隔离首选</strong></td></tr>',
    '      <tr><td><strong>K8s DRA</strong><br><small>Dynamic Resource Allocation<br><code>resource.k8s.io/v1</code></small></td><td>以结构化 <code>ResourceClaim</code> / <code>DeviceClass</code> 取代死板整数 <code>nvidia.com/gpu: 1</code></td><td>支持跨容器共享单卡、按属性精确筛选（驱动/算力/显存）及 <strong>NVLink Fabric / IMEX 域亲和</strong></td><td>K8s 1.32+ 与 GB200/Rubin NVL72 整机柜超节点；<strong>多节点 NVLink 域与细粒度策略编排未来标准</strong></td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',
    '<p><strong>被 80% 团队忽视的隐形杀手——Topology Manager 与 NUMA / PCIe / NIC 亲和：</strong>一台典型的双路 8 卡 GPU 服务器包含 2 颗 CPU（NUMA Node 0 与 NUMA Node 1），GPU 0–3 与网卡 NIC 0–3 挂在 NUMA 0 的 PCIe Switch 下，GPU 4–7 与 NIC 4–7 挂在 NUMA 1 下。如果 kubelet 未配置 <code>--topology-manager-policy=single-numa-node</code>（或 <code>restricted</code>）搭配 <code>cpu-manager-policy=static</code>，调度器很可能把运行在 GPU 0 上的 vLLM 进程分配到 NUMA 1 的 CPU 核与内存条上，导致所有 Host DRAM KV 卸载（<a class="cross-link" href="#a3">A3</a>）、Tokenizer 预处理与 RDMA 流量全部被迫跨 CPU 互连总线（UPI/xGMI）绕远路，PCIe 有效带宽腰斩 <code>30–50%</code>、延迟翻倍。生产节点必须强制开启静态 CPU 管理与单 NUMA 拓扑对齐，并用 <code>nvidia-smi topo -m</code> 验收拓扑矩阵。</p>',

    '<h3 id="a7-lws-kserve-ray">3. 多节点大模型编排选型：LeaderWorkerSet (LWS) vs KServe vs Ray Serve</h3>',
    '<p>一旦模型超过单机 8 卡容量（例如 671B DeepSeek-V3 FP8 做跨机 TP16/Wide-EP，或跨两台 4 卡机跑 70B BF16），Kubernetes 原生 <code>Deployment</code> 会彻底失灵——它把每个 Pod 视作孤立个体，升级时可能只重启了 Worker 而保留了旧 Leader，或者扩容时只调度出 1 台机器却凑不齐 2 台导致死锁空占 GPU。生产环境主要在三大编排方案之间做权衡：</p>',
    '<div class="compare-grid">',
    '  <div class="compare-col" data-tone="ok">',
    '    <p class="compare-col-title">K8s 原生路线 · LeaderWorkerSet (LWS) + KServe</p>',
    '    <ul>',
    '      <li><strong>LeaderWorkerSet (LWS)</strong>：K8s SIG-Apps 官方标准 CRD，把“1 个 Leader + N&minus;1 个 Worker”绑定为不可分割的原子副本组（Replica Group）。自动注入 <code>LWS_LEADER_ADDRESS</code>、<code>LWS_GROUP_SIZE</code> 与 <code>LWS_WORKER_INDEX</code>，支持组级原子滚动升级、同拓扑域亲和（<code>exclusive-topology</code> 确保整组落在同一 NVLink/IB Leaf 域）以及面向 PD 分离的 <code>SubGroupPolicy</code>。</li>',
    '      <li><strong>KServe（配合 LWS / Generative Runtime）</strong>：在 LWS 之上补齐标准化的 <code>InferenceService</code> 抽象、金丝雀按比例切流与 Gateway API 对接，适合追求纯云原生 K8s 控制面、无额外调度栈运维负担的中大型平台团队。</li>',
    '    </ul>',
    '  </div>',
    '  <div class="compare-col" data-tone="info">',
    '    <p class="compare-col-title">应用编排路线 · Ray Serve LLM（KubeRay）</p>',
    '    <ul>',
    '      <li><strong>核心优势</strong>：天然擅长复杂的<strong>多模型 Python 推理图（DAG）</strong>——例如“网关 &rarr; 意图分类小模型 &rarr; 并行 RAG 向量召回 + Cross-Encoder 精排 &rarr; 70B LLM &rarr; 安全护栏”可以在同一套 Python Actor 编排中以零序列化开销传递对象引用，且内置 Fractional GPU（如 <code>num_gpus=0.25</code>）与请求级细粒度扩缩容。</li>',
    '      <li><strong>工程权衡</strong>：需要在 K8s 内部再维护一套完整的 Ray Head / GCS 控制面（“调度器里的调度器”），在大规模多租户隔离、网络策略审计与升级故障爆炸半径控制上复杂度高于纯 LWS + Gateway API 架构。</li>',
    '    </ul>',
    '  </div>',
    '</div>',

    '<details class="optional-deep deep-spec">',
    '  <summary>深入机制：K8s DRA（Dynamic Resource Allocation）如何在 GB200/Rubin NVL72 上调度跨节点 NVLink 域</summary>',
    '  <div class="optional-deep-body">',
    '    <p>传统 Device Plugin 接口的致命短板是只能上报“某节点有 8 张同名 GPU”，完全无法表达<strong>多台物理主机通过机柜背板 NVSwitch 组成同一个 72-GPU 内存一致域（NVLink Domain / IMEX Domain）</strong>这一硬件拓扑。在 GB200 NVL72（18 台 4 卡 Compute Tray）或 Vera Rubin NVL72 集群上，若一个 16 卡推理 LWS 组被拆散在两个不同机柜上，原本 <code>1,800–3,000 GB/s</code> 的 NVLink 通信会瞬间退化为跨机柜 IB/Ethernet，性能暴跌一个数量级。</p>',
    '    <p>Kubernetes DRA（<code>resource.k8s.io/v1</code>）配合 NVIDIA DRA Driver 彻底解决了这一痛点：每个节点的 GPU 及其 <code>cliqueID / fabricUUID</code>（NVLink 域唯一标识）通过 <code>ResourceSlice</code> 上报给 kube-scheduler；部署 LWS 时通过 <code>ResourceClaimTemplate</code> 声明 <code>ComputeDomain</code> 约束，调度器在绑定 Pod 前即原子确保同一副本组的全部 16 张卡严格落在同一个 <code>fabricUUID</code> 机柜域内，并自动下发 <strong>NVIDIA IMEX（Internode Memory Exchange）</strong> 通道凭证，让容器进程像访问本地显存一样透明执行跨主机 NVLink 集合通信。</p>',
    '  </div>',
    '</details>',

    '<h2 id="a7-routing-autoscale">二、KV 感知推理路由与弹性扩缩容：从 EPP/llm-d 到 KEDA 指标闭环</h2>',
    '<p>容器编排只解决了“如何把 GPU Pod 稳定跑起来”，而决定线上集群吞吐上限与单位 Token 成本的真正胜负手在于<strong>流量如何路由</strong>与<strong>副本何时扩缩</strong>。传统微服务默认每个后端实例完全无状态且每个 HTTP 请求计算成本近乎相等；而大模型推理恰好完全相反——<strong>后端因 Radix/APC 前缀缓存而强有状态，且单条请求计算量横跨 3 个数量级（50 tokens vs 64,000 tokens）</strong>。</p>',

    '<h3 id="a7-epp-llmd">1. Gateway API Inference Extension（GAIE v1.6 规范）与 <code>llm-d v1.1.0</code> 分布式推理栈</h3>',
    '<p>在多轮对话、Coding Agent 与企业 RAG 场景下，如果前端使用标准 Round-Robin 或随机负载均衡向 <code>R = 8</code> 个副本派发流量，同一会话连续两轮落在同一副本的概率仅 <code>1 / R = 12.5%</code>，直接把单机 <code>85–90%</code> 的前缀缓存命中率碾成碎片；反之，如果死板采用 <code>session_id</code> 一致性哈希强粘滞，一旦某个大租户瞬间涌入 50 条共享系统提示词的长请求，单一热节点立刻 KV 爆仓抢占，而旁边 7 台机器却在晒太阳。</p>',
    '<p>为了在云原生生态统一解决这一难题，Kubernetes SIG-Network 与 vLLM / Google / Red Hat / NVIDIA 社区联合推出了 <strong>Gateway API Inference Extension（GAIE）</strong> 与开源分布式推理栈 <strong><code>llm-d</code></strong>。<strong>特别注意 2026 年 8–9 月 GAIE <code>v1.6.0 &rarr; v1.6.2</code> 的架构分界重构</strong>（切勿再沿用旧版 <code>InferenceModel</code> 等已移除 CRD）：</p>',
    '<ul>',
    '  <li><strong>GAIE <code>v1.6.0–v1.6.2</code> 核心职责收缩（仅保留标准规范 + <code>InferencePool</code> + <code>lwepp</code>）</strong>：自 <code>v1.6.0</code>（2026-08-17）至 <code>v1.6.2</code>（2026-09-17）起，GAIE 彻底回归中立的 Gateway API 核心规范与 CRD 定义——仅保留核心 <strong><code>InferencePool</code></strong>（其中 <code>spec.endpointPickerRef</code> 现改为可选）以及仅供一致性测试（Conformance）使用的轻量选点器 <strong>Lightweight EPP（<code>lwepp</code>）</strong>；原实验性 CRD <strong><code>InferenceObjective</code>、<code>InferenceModelRewrite</code>、<code>EndpointPickerConfig</code></strong>（以及更早的 <strong><code>InferenceModel</code></strong>）已从 GAIE 正式移除，全功能 <strong>EPP、Body-Based Routing（BBR）与 Latency Predictor</strong> 全部迁出并移交至 <strong><code>llm-d</code>（<code>llm-d/llm-d-router</code>）</strong>！</li>',
    '  <li><strong><code>llm-d</code> 全功能 Endpoint Picker（EPP）智能选点与联合打分</strong>：作为 <code>Envoy AI Gateway</code> / <code>kgateway</code> 的高性能 <code>ext-proc</code> 扩展，<code>llm-d</code> EPP 一方面以亚秒级频率采集后端 Pod 遥测（<code>vllm:gpu_cache_usage_perc</code>、<code>num_requests_waiting</code>、<code>num_requests_running</code>、已加载 LoRA 列表），另一方面在内存中维护<strong>分块前缀哈希索引（Prefix-Cache Indexer）</strong>。请求抵达时，EPP 在目标副本 KV 负载健康前提下优先导向最高前缀命中节点；一旦队列加深或 KV 触顶则平滑溢出到轻载节点，并在过载时对 <code>Sheddable</code> 低优批任务早拒（Load Shedding），死守 <code>Critical</code> 用户的 TTFT/ITL 红线。</li>',
    '  <li><strong><code>llm-d v1.1.0</code>（2026-12-06）分布式编排全栈</strong>：升级至 <strong><code>DisaggregatedSet</code></strong>（基于 LWS <code>v1.0.0</code>），集成 Alpha 级 <strong>P2P 双活 EPP 同步器</strong>、<strong>EPP 配置热重载</strong>、<strong>多集群路由（Multi-Cluster Routing）</strong>、<strong><code>ThunderAgent</code> 会话准入控制</strong>、面向未命中并发的 <strong>P/D 弹性扩缩容</strong>、超融合 <strong>CephFS KV 卸载</strong>，以及集成 <strong><code>ai-dynamo/modelexpress</code> P2P 权重分发</strong>，使中小团队无需自研 C++ 控制面即可在 K8s 上平滑落地 <a class="cross-link" href="#a4">A4</a> 的 PD 分离与跨副本前缀复用。</li>',
    '</ul>',
    '<div class="callout callout-info">',
    '  <p class="callout-title">2026-12-20 至 12-22 <code>llm-d</code> 三项一线生产运维实证（必看调优基准）</p>',
    '  <ul>',
    '    <li><strong>Pod 故障引发的级联过载与前缀路由抗抖（2026-12-22）</strong>：8 副本集群瞬间损失 4 副本时，朴素前缀路由会触发 <code>load_override</code> 剧烈颠簸，使请求完成率直接卡死在 <strong><code>33.8%</code></strong>；联合开启 <strong><code>full</code> 模式 TTFT 估算器 + 冷目标 KV 防线（<code>maxColdKVCacheUsage: 0.85</code>，抖动骤降 <code>&minus;94.2%</code>）+ EPP Flow Control + <code>prefix-cache-aware-admitter</code></strong> 后，完成率飙升至 <strong><code>91.5%</code></strong>（0 超时、P90 TTFT 仅 <code>0.71 s</code>、峰值排队从 <code>2,373 &rarr; 9</code>）。</li>',
    '    <li><strong>无状态 <code>llm-d Coordinator</code> 告别 Decode Sidecar（2026-12-20）</strong>：将 P/D 与 E/P/D 编排逻辑从 Decode Pod 内的 Sidecar 剥离为独立无状态 Go 服务，支持在 <strong>Prefill 完成后再动态择优挑选 Decode 副本</strong>（配合 RFC 7240 <code>Prefer: if-available</code> 条件解码），在 Qwen3-VL-235B 突发负载下净增 <strong><code>+4–10%</code> 吞吐</strong>。</li>',
    '    <li><strong>EPP OpenTelemetry 链路追踪采样税（2026-12-21）</strong>：生产默认 <strong><code>10%</code> 采样率</strong>对路由延迟几乎零开销；若全量开启 <strong><code>100%</code> 采样</strong>，EPP 进程 CPU 占用暴涨 <strong><code>+11–26%</code></strong>，调度器 P99 延迟从 <code>&lt;100 &mu;s</code> 恶化至 <strong><code>160–199 &mu;s</code></strong>，高 QPS 网关严禁无脑开全采样。</li>',
    '  </ul>',
    '</div>',

    '<figure class="diagram-figure">',
    '  <div class="diagram-scroll">',
    '    <svg class="tech-diagram" viewBox="0 0 760 448" role="img" aria-label="图 A7-1：Kubernetes 生产推理平台全链路架构——API 网关、Gateway API EPP 智能路由、LWS 副本组与 KEDA KV 弹性闭环">',
    '      <defs>',
    '        <marker id="a7-fig1-arrow-solid" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-ink)" />',
    '        </marker>',
    '        <marker id="a7-fig1-arrow-dashed" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-line)" />',
    '        </marker>',
    '      </defs>',
    '      <rect x="0" y="0" width="760" height="448" rx="6" fill="var(--diag-bg)" />',
    '      <text x="380" y="26" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="700">Kubernetes 生产推理平台：数据面（网关 + EPP 路由）与控制面（KEDA + 极速加载）</text>',

    '      <!-- Top Data Plane Band -->',
    '      <rect x="16" y="40" width="728" height="196" rx="8" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.4" />',
    '      <text x="30" y="62" fill="var(--diag-ink)" font-size="13" font-weight="700">在线数据面（Data Plane · 零缓冲 SSE + 前缀亲和 + 断连主动取消）</text>',

    '      <!-- Box 1: Clients -->',
    '      <rect x="28" y="78" width="112" height="138" rx="6" fill="var(--diag-bg)" stroke="var(--diag-slate-stroke)" stroke-width="1.2" />',
    '      <text x="84" y="104" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">多租户客户端</text>',
    '      <text x="84" y="128" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">Web / App SSE</text>',
    '      <text x="84" y="148" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">Agent 多轮会话</text>',
    '      <text x="84" y="168" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">Stop 断连信号</text>',
    '      <text x="84" y="196" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="600">Critical / Batch</text>',

    '      <line x1="140" y1="147" x2="164" y2="147" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#a7-fig1-arrow-solid)" />',

    '      <!-- Box 2: LLM API Gateway -->',
    '      <rect x="168" y="78" width="160" height="138" rx="6" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.3" />',
    '      <text x="248" y="102" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">LLM API 网关</text>',
    '      <text x="248" y="124" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">X-Accel-Buffering: no</text>',
    '      <text x="248" y="144" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">RPM / TPM 预扣结算</text>',
    '      <text x="248" y="164" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">熔断降级 + 租户计费</text>',
    '      <text x="248" y="186" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="600">FIN → 上游 Abort</text>',

    '      <line x1="328" y1="147" x2="352" y2="147" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#a7-fig1-arrow-solid)" />',

    '      <!-- Box 3: InferencePool + EPP -->',
    '      <rect x="356" y="78" width="166" height="138" rx="6" fill="var(--diag-bg)" stroke="var(--diag-blue-stroke)" stroke-width="1.5" />',
    '      <text x="439" y="102" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">InferencePool + EPP</text>',
    '      <text x="439" y="124" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">Envoy AI Gateway</text>',
    '      <text x="439" y="144" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">前缀块哈希索引匹配</text>',
    '      <text x="439" y="164" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">KV 利用率 + 队列打分</text>',
    '      <text x="439" y="186" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="600">过载早拒 Sheddable</text>',

    '      <line x1="522" y1="118" x2="548" y2="108" stroke="var(--diag-ink)" stroke-width="1.8" marker-end="url(#a7-fig1-arrow-solid)" />',
    '      <line x1="522" y1="147" x2="548" y2="147" stroke="var(--diag-ink)" stroke-width="1.8" marker-end="url(#a7-fig1-arrow-solid)" />',
    '      <line x1="522" y1="176" x2="548" y2="186" stroke="var(--diag-ink)" stroke-width="1.8" marker-end="url(#a7-fig1-arrow-solid)" />',

    '      <!-- Box 4: LWS GPU Replicas -->',
    '      <rect x="552" y="76" width="180" height="44" rx="5" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.2" />',
    '      <text x="642" y="95" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">LWS Replica 0 (热前缀)</text>',
    '      <text x="642" y="112" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">KV 52% · Wait 0 · Hit!</text>',

    '      <rect x="552" y="126" width="180" height="44" rx="5" fill="var(--diag-bg)" stroke="var(--diag-green-stroke)" stroke-width="1.2" />',
    '      <text x="642" y="145" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">LWS Replica 1 (轻载)</text>',
    '      <text x="642" y="162" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">KV 34% · Wait 0 · 溢出</text>',

    '      <rect x="552" y="176" width="180" height="44" rx="5" fill="var(--diag-coral)" stroke="var(--diag-coral-stroke)" stroke-width="1.2" />',
    '      <text x="642" y="195" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">LWS Replica 2 (告警)</text>',
    '      <text x="642" y="212" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">KV 86% · Wait 14 · 避让</text>',

    '      <!-- Telemetry / Scaling Vertical Flows -->',
    '      <line x1="642" y1="220" x2="642" y2="256" stroke="var(--diag-line)" stroke-width="1.7" stroke-dasharray="5,3" marker-end="url(#a7-fig1-arrow-dashed)" />',
    '      <text x="652" y="244" fill="var(--diag-ink-muted)" font-size="12">/metrics 采集</text>',
    '      <line x1="439" y1="258" x2="439" y2="220" stroke="var(--diag-line)" stroke-width="1.7" stroke-dasharray="5,3" marker-end="url(#a7-fig1-arrow-dashed)" />',
    '      <text x="448" y="244" fill="var(--diag-ink-muted)" font-size="12">亚秒 KV/队列状态</text>',

    '      <!-- Bottom Control Plane Band -->',
    '      <rect x="16" y="260" width="728" height="142" rx="8" fill="var(--diag-slate)" stroke="var(--diag-slate-stroke)" stroke-width="1.4" />',
    '      <text x="30" y="282" fill="var(--diag-ink)" font-size="13" font-weight="700">控制面与冷启动加速环（Prometheus + KEDA 扩缩容 + 极速权重流式加载 / 快照恢复）</text>',

    '      <rect x="28" y="296" width="212" height="92" rx="6" fill="var(--diag-bg)" stroke="var(--diag-green-stroke)" stroke-width="1.3" />',
    '      <text x="134" y="318" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">极速冷启动 / 休眠唤醒</text>',
    '      <text x="134" y="339" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">FastSafetensors / Streamer</text>',
    '      <text x="134" y="359" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">NVMe 预热 + Inductor 缓存</text>',
    '      <text x="134" y="379" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="600">cuda-checkpoint / Sleep v2</text>',

    '      <line x1="274" y1="342" x2="244" y2="342" stroke="var(--diag-ink)" stroke-width="1.9" marker-end="url(#a7-fig1-arrow-solid)" />',

    '      <rect x="276" y="296" width="216" height="92" rx="6" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.3" />',
    '      <text x="384" y="318" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">KEDA ScaledObject</text>',
    '      <text x="384" y="339" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">gpu_cache_usage &gt; 75%</text>',
    '      <text x="384" y="359" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">num_requests_waiting &gt; 4</text>',
    '      <text x="384" y="379" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="600">缩容冷静期 300–600s</text>',

    '      <line x1="524" y1="342" x2="496" y2="342" stroke="var(--diag-line)" stroke-width="1.8" stroke-dasharray="5,3" marker-end="url(#a7-fig1-arrow-dashed)" />',

    '      <rect x="526" y="296" width="206" height="92" rx="6" fill="var(--diag-bg)" stroke="var(--diag-blue-stroke)" stroke-width="1.3" />',
    '      <text x="629" y="318" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">Prometheus + DCGM</text>',
    '      <text x="629" y="339" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">P99 TTFT/ITL · Preemptions</text>',
    '      <text x="629" y="359" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">Prefix Hit · XID / PCIe</text>',
    '      <text x="629" y="379" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="600">SRE 黄金告警大盘</text>',

    '      <!-- Bottom Legend -->',
    '      <line x1="36" y1="426" x2="76" y2="426" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#a7-fig1-arrow-solid)" />',
    '      <text x="86" y="431" fill="var(--diag-ink)" font-size="12">请求数据流 / 扩容执行动作</text>',
    '      <line x1="316" y1="426" x2="356" y2="426" stroke="var(--diag-line)" stroke-width="1.8" stroke-dasharray="5,3" marker-end="url(#a7-fig1-arrow-dashed)" />',
    '      <text x="366" y="431" fill="var(--diag-ink-muted)" font-size="12">遥测指标反馈（/metrics · EPP 状态 · KEDA 查询）</text>',
    '    </svg>',
    '  </div>',
    '  <figcaption class="diagram-caption">图 A7-1：生产级 Kubernetes LLM 推理平台全栈架构——请求经零缓冲 API 网关与 EPP 前缀/KV 感知路由送达 LWS 副本，由 Prometheus + KEDA 驱动极速扩缩容闭环。</figcaption>',
    '</figure>',

    '<h3 id="a7-keda-autoscale">2. 为什么按 CPU / GPU Util 做 HPA 必然失效？KEDA 弹性扩缩容曲线与防抖</h3>',
    '<p>许多从传统后端转型的团队上线第一天就把 <code>HorizontalPodAutoscaler (HPA)</code> 绑在 CPU 利用率或 <code>nvidia-smi</code> GPU Util 上，结果遭遇双重灾难：① <strong>CPU 利用率彻底失明</strong>——大模型计算全在 GPU 上，即便 KV Cache 爆满、排队积压上百条请求，Python 主控进程的 CPU 利用率仍徘徊在 <code>5–15%</code>，HPA 永远不扩容；② <strong><code>DCGM_FI_DEV_GPU_UTIL</code> 是极其危险的假信号</strong>——该指标只统计“过去采样窗口内是否存在任意活跃 CUDA 内核”，只要有哪怕 <code>batch = 1</code> 的单用户请求在执行带宽受限 Decode，GPU Util 就会立刻飙到 <code>95–100%</code>，哪怕卡上还剩 <code>85%</code> 的 KV 显存与数十倍并发余量！</p>',
    '<p>正确的云原生弹性方案是用 <strong>KEDA（Kubernetes Event-driven Autoscaling）</strong> 或 <strong>Prometheus Adapter</strong> 直接订阅推理引擎暴露的内部队列与显存黄金指标，并用下述公式量化路由打分、目标副本数与冷启动缓冲余量：</p>',

    '<div class="formula-card">',
    '  <div class="formula-header">',
    '    <span>EPP 前缀负载联合打分、KEDA 扩缩目标副本与冷启动安全缓冲方程</span>',
    '    <span class="formula-tag">ROUTING &amp; AUTOSCALE · A7</span>',
    '  </div>',
    '  <div class="formula-expr">' +
    '① EPP 路由打分：Score(i) = w_p · H_prefix(i) - w_kv · U_kv(i) - w_q · (Q_wait(i) / Q_max)\n' +
    '② KEDA 扩容目标：N_target = ceil( N_curr · max(U_kv / U_target,  (B_run + Q_wait) / B_safe) )\n' +
    '③ 冷启动预留缓冲：N_warm_buf &gt;= ceil( (Δλ_surge · T_cold_start) / (μ_rep · T_slo_absorb) )' +
    '</div>',
    '  <dl class="formula-legend">',
    '    <div><dt>H_prefix(i) / U_kv(i)</dt><dd>副本 <code>i</code> 的估算前缀缓存块重合率（<code>0–1</code>）与实时 <code>vllm:gpu_cache_usage_perc</code>（<code>0–1</code>）</dd></div>',
    '    <div><dt>U_target / Q_wait</dt><dd>KEDA 扩容触发水位，典型设 <code>U_target = 0.72–0.78</code>、<code>num_requests_waiting &gt; 3–5</code>（严禁等到 <code>0.95</code> 抢占崩盘才扩容）</dd></div>',
    '    <div><dt>T_cold_start</dt><dd>新 GPU 副本从触发扩容到通过 <code>/health</code> 承接首请求的墙钟耗时；越长则必须常驻越多昂贵热备缓冲</dd></div>',
    '    <div><dt>缩容防抖与优雅摘流</dt><dd>设 <code>stabilizationWindowSeconds: 300–600</code> 防抖（缩容太快会反复清毁宝贵热前缀缓存！），且 <code>terminationGracePeriodSeconds &ge; 180s</code> 配合 <code>preStop</code> 等待在途 SSE 流吐完</dd></div>',
    '  </dl>',
    '  <p class="formula-intuition"><strong>扩缩容第一铁律（快扩慢缩 + 热前缀保护）：</strong>扩容要早、要快（KV 水位触达 <code>75%</code> 或等待队列 <code>&gt;4</code> 立即扩容，不要等 TTFT 超标）；缩容要极慢且保守（至少观察 5–10 分钟低水位才逐个缩减，并让 EPP 先停止向待摘除 Pod 派发新请求，等待存量长生成流自然结束后再终止进程，绝不可粗暴 <code>SIGKILL</code> 截断用户回答）。</p>',
    '</div>',

    '<h2 id="a7-cold-start">三、冷启动工程与极速权重加载：把 7 分钟扩容压进 15 秒</h2>',
    '<p>公式 ③ 暴露了一个残酷的经济学现实：如果一个 70B 副本的冷启动需要 <strong><code>7 分钟</code>（<code>420 秒</code>）</strong>，弹性扩缩容在面对突发流量时形同虚设——你要么眼睁睁看着 P99 TTFT 崩溃 7 分钟，要么全年 24 小时多花 30% 预算养着大量闲置 GPU 当缓冲垫。拆解一次未经优化的 70B BF16（<code>141.11 GB</code>）K8s Pod 冷启动时间账本：容器镜像拉取（16 GB CUDA + PyTorch + vLLM）吃掉 <code>120–150 s</code>，从 S3/HuggingFace 串行下载权重到容器盘再经 PyTorch CPU 内存反序列化搬入 GPU 吃掉 <code>180–240 s</code>，最后 TorchInductor/Triton 编译与 CUDA Graph 捕获再吃掉 <code>40–60 s</code>。把 7 分钟压进 15 秒，需要四级逐层剥皮的工程改造：</p>',

    '<ol class="step-timeline">',
    '  <li class="step-item">',
    '    <div class="step-head"><span class="step-num">STAGE 1</span><span class="step-title">镜像瘦身、节点预热与惰性挂载（eStargz / SOCI / Nydus）</span><span class="step-badge">150 s &rarr; 3 s</span></div>',
    '    <div class="step-body">多阶段构建剔除 <code>nvcc</code> 头文件、调试符号与非目标 SM 架构编译产物（例如纯 H100/B200 集群只保留 <code>SM90/SM100</code>，镜像可从 18 GB 瘦身至 ~7 GB）；生产节点通过轻量 <code>DaemonSet</code> 预拉取基础推理镜像，或在 Serverless 节点池启用 <strong>SOCI / eStargz / Nydus</strong> 按需只读懒加载容器文件系统层，容器拉起耗时瞬间压至 <strong><code>2–4 秒</code></strong>。</div>',
    '  </li>',
    '  <li class="step-item">',
    '    <div class="step-head"><span class="step-num">STAGE 2</span><span class="step-title">绕开落盘：流式并行直读权重（FastSafetensors / Run:ai Streamer / Fast Start / ModelExpress）</span><span class="step-badge">210 s &rarr; 10–16 s</span></div>',
    '    <div class="step-body">传统 <code>huggingface_hub</code> 下载会把几十 GB 权重先写满本地盘、再由单线程 Python 读入系统内存、再拷贝到 GPU，白白浪费两次 IO 往返。生产级方案直接打通“存储 &rarr; GPU”高并发流水线：① <strong><code>FastSafetensors</code></strong>（<code>--load-format fastsafetensors</code>）：利用多线程异步 IO 与 NVIDIA <strong>GPUDirect Storage (GDS)</strong> 将本地 NVMe / 高速并行文件系统上的 Safetensors 分片直接 DMA 送入 GPU 显存，绕开 CPU 页缓存；② <strong><code>Run:ai Model Streamer</code> 直达 GPU（vLLM <code>v0.36.0</code> <code>#71321</code>）</strong>：直接从 S3 / GCS / POSIX 高并发分块流式直达 GPU（TRT-LLM <code>v1.4.0rc8</code> 亦提供 <code>checkpoint_io_policy=model_streamer</code>），在 100 Gbps 网卡下流式加载 70B FP8（<code>70.55 GB</code>，线速 <code>~9.5 GB/s</code>）仅需 <strong><code>~12–16 秒</code></strong>；③ <strong>引擎间内存共享与 P2P 权重分发</strong>：vLLM <code>v0.36.0</code> 新增 <strong>Fast Start 引擎间模型共享（<code>#73272</code>）</strong>，<code>llm-d v1.1.0</code> 集成 <strong><code>ai-dynamo/modelexpress</code> P2P 权重加载</strong>，同机/同集群扩容可直接从热副本拉取权重；④ 对核心常驻主力模型，直接用节点本地 <strong>RAID-0 NVMe 预缓存池</strong>（实测读速 <code>12–24 GB/s</code>）配合 <code>FastSafetensors</code> 做到 <strong><code>~8–12 秒</code></strong> 满载入卡。</div>',
    '  </li>',
    '  <li class="step-item">',
    '    <div class="step-head"><span class="step-num">STAGE 3</span><span class="step-title">持久化编译产物缓存，跳过每次重启 JIT 重编</span><span class="step-badge">50 s &rarr; 6 s</span></div>',
    '    <div class="step-body">把 <code>TORCHINDUCTOR_CACHE_DIR</code>、<code>TRITON_CACHE_DIR</code> 与 <code>VLLM_CACHE_ROOT</code> 挂载到节点只读共享缓存卷（或随模型制品一并离线预热，配合 PyTorch 2.16 <code>torch.compiler.precompile</code>），消除容器冷启动阶段长达半分钟的 Triton/Inductor 编译卡顿，仅保留约 <code>5–8 秒</code> 的轻量化 Piecewise CUDA Graph 捕获。</div>',
    '  </li>',
    '  <li class="step-item">',
    '    <div class="step-head"><span class="step-num">STAGE 4</span><span class="step-title">原生 CRIU + <code>cuda-checkpoint</code> HTTP API（vLLM v0.36）与 Sleep Mode v2 联动</span><span class="step-badge">Serverless 缩零 2–5 s</span></div>',
    '    <div class="step-body">对于夜间低峰需要“缩容到零（Scale-to-Zero）”的 Serverless GPU 端点或百款 LoRA 长尾模型，哪怕权重加载缩到 15 秒仍不够极致。NVIDIA 官方开源的 <strong><code>cuda-checkpoint</code></strong> 搭配 Linux <strong>CRIU</strong> 实现了 GPU 进程级透明冻结与恢复——<strong>vLLM <code>v0.36.0</code>（<code>#62570</code>）现已原生暴露标准 CRIU 检查点 HTTP API（<code>/checkpoint/prepare</code>、<code>/status</code>、<code>/restore</code>）</strong>（TRT-LLM <code>v1.4.0rc8</code> 同步提供实验性 <code>--enable_checkpoint_mode</code> / <code>/checkpoint/*</code>）：运维平台无需再手工拼装外挂脚本，在模型完成权重加载与 CUDA Graph 捕获的干净就绪点触发 <code>/checkpoint/prepare</code> 将 GPU 显存上下文整体转移至主机内存/NVMe 快照并落盘；流量到来时通过 <code>/restore</code> 直接恢复进程与 GPU 上下文，彻底跳过 Python 导入、权重反序列化与图捕获全流程，将 8B 恢复压至 <strong><code>~2 秒</code></strong>、70B 压至 <strong><code>~5–10 秒</code></strong>！而对于希望在同节点快速切换模型或实现训推分时复卡的集群，直接联动 <a class="cross-link" href="#a3">A3</a> 中的 <strong>vLLM Sleep Mode v2</strong>（Level 2 仅占 <strong><code>~3 MiB/GPU</code></strong> 显存），即可在 1–3 秒内从主机内存/权重池唤醒热备副本。</div>',
    '  </li>',
    '</ol>',

    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr>',
    '        <th scope="col">冷启动 / 加载方案</th>',
    '        <th scope="col" class="num">8B BF16<br>(16.06 GB)</th>',
    '        <th scope="col" class="num">70B FP8<br>(70.55 GB)</th>',
    '        <th scope="col">核心依赖与工程适用边界</th>',
    '      </tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>朴素 S3/HF 下载 + 默认反序列化</strong></td><td class="num">95–140 s</td><td class="num">280–420 s</td><td>无额外组件；限速与双次 IO 拷贝导致扩容彻底滞后于流量尖峰</td></tr>',
    '      <tr><td><strong>Run:ai Model Streamer（直读 S3 &rarr; GPU）</strong></td><td class="num">12–18 s</td><td class="num">22–32 s</td><td>vLLM <code>v0.36.0</code> 直达 GPU；需 <code>&ge;100 Gbps</code> 带宽 + 高并发分片；无本地盘状态，云原生弹性最佳</td></tr>',
    '      <tr><td><strong>本地 NVMe 预缓存 + FastSafetensors</strong></td><td class="num">8–13 s</td><td class="num">15–24 s</td><td>需节点本地 NVMe 盘（<code>12+ GB/s</code>）与镜像/权重 DaemonSet 预拉；主力热模型性价比最高</td></tr>',
    '      <tr><td><strong>CRIU + <code>cuda-checkpoint</code>（vLLM 原生 API）</strong></td><td class="num"><strong>2–4 s</strong></td><td class="num"><strong>6–12 s</strong></td><td>vLLM <code>v0.36.0</code> <code>/checkpoint/prepare|status|restore</code> + 驱动 <code>&ge;550</code>；Serverless 缩零终极形态</td></tr>',
    '      <tr><td><strong>vLLM Sleep Mode v2 热备唤醒</strong></td><td class="num"><strong>&lt;1.5 s</strong></td><td class="num"><strong>2–5 s</strong></td><td>常驻进程仅占 <code>~3 MiB/GPU</code> 显存（权重暂驻主机 DRAM 或释放重载）；适合多模型热切与训推混部</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',

    '<h2 id="a7-api-gateway">四、LLM API 网关架构：流式 SSE 取消、RPM/TPM 令牌桶与多区域熔断</h2>',
    '<p>推理集群与业务应用之间存在一条极易被轻视的“最后 1 公里”——<strong>LLM API 网关</strong>。它既承担传统 API 网关的鉴权、审计与路由，又必须深度理解大模型独有的三个协议特征：<strong>长连接逐 Token SSE 流式输出</strong>、<strong>事前未知准确消耗量的 Token 计量限流</strong>，以及<strong>跨模型/跨区域的降级熔断</strong>。</p>',

    '<h3 id="a7-sse-cancel">1. 零缓冲 SSE 流式转发与断连主动取消（终结 30% 幽灵算力浪费）</h3>',
    '<p>LLM 在线对话普遍使用 <code>text/event-stream</code>（Server-Sent Events）逐 Token 推送。传统反向代理（Nginx Ingress、ALB、Cloudflare 默认策略）为了提升吞吐，默认开启响应体缓冲（如 Nginx <code>proxy_buffer_size 4k</code>）和 <code>gzip</code> 压缩——两者对大模型都是致命灾难：单条 SSE <code>data: {...}\n\n</code> 事件只有 80–150 字节，代理为了凑满 4 KB 缓冲区或 gzip 字典窗口，会硬生生把 30 个 Token 攒成一块延迟 1 秒才吐给前端，彻底毁掉流式体验！生产网关配置必须对流式路径强制执行三条铁律：① 响应头显式返回 <code>X-Accel-Buffering: no</code> 与 <code>Cache-Control: no-cache, no-transform</code>；② 网关侧关闭代理缓冲（<code>proxy_buffering off</code>）并<strong>对 <code>text/event-stream</code> 禁用 gzip/brotli 压缩</strong>；③ 调大读超时（<code>proxy_read_timeout 300s+</code>，适配推理模型长思考链），同时保持短连接超时（<code>proxy_connect_timeout 3s</code>）。</p>',
    '<p>更隐蔽的成本黑洞是<strong>取消信号断链（Cancellation Drop）</strong>：当用户看到前 50 字不对劲点击“停止生成”，或者客户端因超时断开 TCP 连接时，浏览器发出的 <code>TCP FIN</code> 只到达了 API 网关。如果网关代码没有主动监听客户端断开事件（如 Python ASGI 的 <code>await request.is_disconnected()</code> 或 Go 的 <code>r.Context().Done()</code>）并立即关闭发往 vLLM/SGLang 的上游 HTTP 连接，后端推理引擎根本不知道用户已经走了，依然会兢兢业业地占着 KV Cache 物理块生成完剩下的 2,000 个 Token！实证表明，在高交互编码与搜索场景中，打通“前端 AbortController &rarr; 网关立即断开上游流 &rarr; vLLM <code>AbortRequest</code> 秒级释放 KV 块”的端到端取消链路，能直接省下 <strong><code>15–30%</code> 的高峰有效 GPU 容量</strong>（关于 Agent 前端点击停止后如何修复悬空 <code>tool_use</code> 避免厂商 HTTP 400，详见 <a class="cross-link" href="#c8">C8 全栈 Agent 应用工程</a>）。</p>',

    '<h3 id="a7-tpm-circuit">2. 租户级 RPM / TPM 两阶段令牌桶限流与跨区熔断降级</h3>',
    '<p>传统按请求数（RPM）限流对大模型毫无防线可言：恶意或异常租户每分钟只发 20 个请求（远低于 100 RPM 上限），却每个都塞满 <code>64,000</code> Token 上下文，瞬间吃光全集群 KV Cache。因此必须同时实施 <strong>RPM + TPM（Tokens Per Minute）双维令牌桶限流</strong>。但这里存在一个经典时序悖论：<em>请求刚进网关时，我们知道输入 Token 数，却根本不知道模型最终会生成 20 个还是 4,096 个输出 Token！</em></p>',
    '<p>生产级网关采用<strong>两阶段预扣—结算（Reserve-then-Reconcile）令牌桶协议</strong>：① <strong>准入预扣（Admission Reserve）</strong>：入口用极速分词估算（如本地 <code>tiktoken</code> 或安全上界字节比）算出 <code>T_in</code>，加上受控预留输出上限 <code>T_out_est = min(max_tokens, cap_default)</code>，通过 Redis 原子 Lua 脚本执行 GCRA（Generic Cell Rate Algorithm）或滑动令牌桶预扣 <code>T_reserve = T_in + T_out_est</code>；余额不足立即返回带 <code>Retry-After</code> 头的 HTTP <code>429</code>；② <strong>完结结算（Completion Reconcile）</strong>：监听上游最终 SSE 事件中的精确 <code>usage</code>（开启 <code>stream_options: {"include_usage": true}</code>），计算真实消耗 <code>T_actual = prompt_tokens + completion_tokens</code>，立刻向 Redis 令牌桶退还多预扣的 <code>T_reserve &minus; T_actual</code>，并异步写入不可变多租户计量计费账本（严格区分 <code>cached_tokens</code>、未命中输入与输出三种单价，见 <a class="cross-link" href="#c2">C2 上下文经济学</a>）。</p>',
    '<p>在容灾侧，网关需内置面向模型服务的<strong>滑动窗口熔断器（Circuit Breaker）</strong>：不仅在 HTTP <code>5xx</code> 错误率超 <code>5%</code> 时跳闸，还要在 30 秒滑动窗口内 <strong>P95 TTFT 持续突破 <code>3&times; SLO</code></strong>（软过载/雪崩前兆）时主动切换至 <code>Open</code> 状态，将流量无感降级到异地热备集群、更轻量的备选模型（如 <code>70B &rarr; 14B</code>）或云厂商溢流 API，30 秒后经 <code>Half-Open</code> 放行少量探测流量确认恢复再切回。</p>',

    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr>',
    '        <th scope="col">LLM API 网关选型</th>',
    '        <th scope="col">实现语言与转发开销</th>',
    '        <th scope="col">核心强项（路由 / 限流 / 治理）</th>',
    '        <th scope="col">适用团队与架构短板</th>',
    '      </tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>LiteLLM Proxy</strong></td><td>Python (FastAPI)<br><small>高并发受 GIL/协程限制，&gt;2K RPS 需横向扩多副本</small></td><td>接入 100+ 厂商/自托管模型、虚拟 Key、租户 TPM/预算限额与成本账单开箱即用</td><td>中小团队快速统一多模型入口首选；超高并发场景注意关闭同步 DB 日志阻塞主路径</td></tr>',
    '      <tr><td><strong>Portkey AI Gateway</strong></td><td>TypeScript / Edge<br><small>轻量化亚毫秒代理开销</small></td><td>声明式 Fallback/重试、语义缓存、护栏插件与简洁多厂商路由配置</td><td>偏应用侧与云 API 聚合团队；深度 K8s GPU KV 感知调度需配合底层路由器</td></tr>',
    '      <tr><td><strong>Envoy AI Gateway</strong><br><small>(+ GAIE <code>InferencePool</code> / <code>llm-d</code> EPP)</small></td><td>C++ (Envoy) + Go <code>llm-d</code> EPP<br><small>亚毫秒，轻松承载 10K+ RPS</small></td><td>原生对接 GAIE v1.6 <code>InferencePool</code> 与 <code>llm-d-router</code> 前缀/KV 感知路由、企业级 mTLS 与可观测性</td><td><strong>自建 K8s GPU 推理集群的绝对主力</strong>；配置偏云原生声明式 YAML，学习曲线略陡</td></tr>',
    '      <tr><td><strong>agentgateway</strong><br><small>(Linux Foundation / AAIF)</small></td><td>Rust<br><small>极低内存占用与微秒级延迟</small></td><td>专为 <strong>LLM + MCP + A2A</strong> 代理流量设计，统一治理工具鉴权、SSE 流控与安全审计</td><td>同时托管模型与大规模 MCP 工具网关的现代化 Agent 平台（详见 <a class="cross-link" href="#c8">C8</a>）</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',

    '<h2 id="a7-benchmarking">五、严谨压测与容量规划：开环 Poisson、Coordinated Omission 与 Goodput 曲线</h2>',
    '<p>上线前最危险的自我欺骗，莫过于拿脚本起 32 个线程死循环跑完 1,000 条 512 字固定提示词，看着报告里写着“平均延迟 420 ms、吞吐 2,400 tok/s”便拍板买卡上线——结果真实流量刚到一半，线上 P99 TTFT 就飙上 10 秒。要做出经得起大促检验的容量规划，必须彻底看清<strong>闭环压测陷阱（Coordinated Omission）</strong>与<strong>流量分布失真</strong>。</p>',

    '<h3 id="a7-open-vs-closed">1. 开环 Poisson 到达 vs 闭环固定并发：为什么闭环压测会系统性撒谎？</h3>',
    '<p>性能工程大师 Gil Tene 命名的 <strong>Coordinated Omission（协同遗漏）</strong> 在大模型压测中几乎无处不在：在<strong>闭环（Closed-Loop）</strong>压测中，我们启动固定数量（如 <code>C = 32</code>）的并发压测协程，每个协程遵循“发 1 条请求 &rarr; 等完整响应回来 &rarr; 再发下一条”。一旦后端推理引擎因为某条 16K 长 Prompt 或 KV 抢占卡顿了 3 秒，这 32 个压测协程会非常“礼貌”地全部停下来陪着等——这 3 秒内没有任何新请求涌入，队列不会堆积，最终统计出的 P99 延迟把最惨烈的排队雪崩完全抹平了！</p>',
    '<p>真实世界的千万用户绝不会互相商量着等你的 GPU 算完再点发送。真实在线流量服从<strong>开环（Open-Loop）到达过程</strong>（常用 <strong>Poisson 泊松过程</strong>，请求到达间隔服从均值为 <code>1 / &lambda;</code> 的指数分布，到达节奏完全独立于服务端是否卡顿）。在开环压测下，哪怕服务端只短暂卡顿 2 秒，新请求依然按 <code>&lambda;</code> req/s 源源不断砸进等待队列，瞬间暴露真实系统的<strong>曲棍球棒（Hockey-Stick）排队悬崖</strong>！</p>',
    '<p><strong>三大主流生产压测工具链分工：</strong>① <strong><code>vllm bench serve</code></strong>（原 <code>benchmark_serving.py</code>）：vLLM 内置黄金标准，原生支持 <code>--request-rate &lt;&lambda;&gt;</code> 开环 Poisson 到达、<code>--burstiness</code> 突发度调节、ShareGPT 真实语料与多轮前缀复用（<code>prefix_repetition</code>）数据集；② <strong>NVIDIA <code>GenAI-Perf</code></strong>：自动输出符合行业口径的 TTFT/ITL/Output Throughput 百分位并可联动服务端 Prometheus 遥测，便于不同引擎（vLLM vs SGLang vs TRT-LLM）同台盲测；③ <strong><code>GuideLLM</code></strong>：一键执行自动阶梯速率扫描（Sweep），从低 QPS 一路递增直至触发饱和，自动绘制“QPS vs P95 TTFT / P99 ITL / Goodput”全曲线并标出精确的 SLO 合规拐点。</p>',
    '<p><strong>压测语料分布必须覆盖三种真实剖面，绝不可只跑合成等长 Prompt：</strong>(a) <strong>ShareGPT / 脱敏生产日志回放</strong>（真实重尾对数正态分布，检验长短混合下的 Chunked Prefill 与 KV 碎片）；(b) <strong>高前缀重合 Agent Trace</strong>（共享 <code>4K–16K</code> 系统提示词与工具 Schema，检验 EPP 前缀路由与 APC 实际增益）；(c) <strong>极端长上下文混合压测</strong>（混入 <code>5–10%</code> 的 <code>16K–32K</code> 请求，验证重尾请求是否会把同池短请求拖穿 TTFT 红线）。</p>',

    '<div class="formula-card">',
    '  <div class="formula-header">',
    '    <span>SLO 合规有效吞吐（Goodput）、M/G/1 重尾排队放大与生产集群副本容量规划公式</span>',
    '    <span class="formula-tag">CAPACITY &amp; GOODPUT · A7</span>',
    '  </div>',
    '  <div class="formula-expr">' +
    '① 合规有效吞吐：Goodput(λ) = λ · P(TTFT &lt;= S_TTFT  ∧  P99_ITL &lt;= S_ITL)\n' +
    '② 单副本 SLO 拐点：λ_max_slo = max { λ : P95_TTFT(λ) &lt;= S_TTFT ∧ P99_ITL(λ) &lt;= S_ITL }\n' +
    '③ M/G/1 排队等待：E[W_q] = [ρ / (1 - ρ)] · [(1 + C_v²) / 2] · E[S]\n' +
    '④ 生产副本容量：N_replicas = ceil( (λ_peak · F_burst) / (λ_max_slo · U_safe) ) + N_az_failover' +
    '</div>',
    '  <dl class="formula-legend">',
    '    <div><dt>S_TTFT / S_ITL</dt><dd>业务硬红线，典型在线对话为 <code>TTFT &le; 1.0 s</code>、<code>P99 ITL &le; 50 ms</code>（20 tok/s 流畅阅读底线）</dd></div>',
    '    <div><dt>C_v² (变异系数平方)</dt><dd>请求服务时长的方差/均值平方；合成等长 <code>C_v² = 0</code>，真实重尾生产流量常达 <code>C_v² = 2–5</code></dd></div>',
    '    <div><dt>F_burst / U_safe</dt><dd>业务峰值突发系数（典型 <code>1.3–1.5</code>）与排队安全水位（典型 <code>0.70–0.80</code>，远离 <code>ρ &rarr; 1</code> 悬崖）</dd></div>',
    '    <div><dt>N_az_failover</dt><dd>跨可用区 <code>N+1 / N+2</code> 容灾冗余副本，保障单机房断电或滚动升级时仍严守 SLO</dd></div>',
    '  </dl>',
    '  <p class="formula-intuition"><strong>容量规划实战算例：</strong>把公式 ④ 直接套进一套线上 70B FP8 对话服务，立刻得到精确的采购与扩容账本：</p>',
    '</div>',

    '<div class="math-block">',
    '  <div>已知业务目标：高峰 λ_peak = 45 req/s · 突发系数 F_burst = 1.4 ⇒ 设计峰值 λ_design = 63.0 req/s</div>',
    '  <div>开环实测（2×H100 SXM 单副本 Llama-3 70B FP8，ShareGPT 分布，SLO: P95 TTFT ≤ 1.0s, P99 ITL ≤ 50ms）：</div>',
    '  <div>  单副本合规拐点 λ_max_slo = 6.2 req/s · 排队安全水位 U_safe = 0.75 ⇒ 单副本规划容量 = 6.2 × 0.75 = 4.65 req/s</div>',
    '  <div>所需活跃副本 = ceil(63.0 / 4.65) = ceil(13.55) = 14 副本 + 跨可用区容灾 N_az_failover = 2 副本 = 16 副本（共 32 张 H100）</div>',
    '  <div class="math-note">对比常见错误拍脑袋算法：若团队错误按离线最大裸吞吐（不看 SLO 时单副本可跑 <code>10.5 req/s</code>）直接除以 <code>45</code> 只采购 <code>5</code> 副本（10 张卡），早高峰一旦叠加 <code>1.4&times;</code> 突发，集群负载率瞬间冲破 <code>120%</code>，开环排队队列在 30 秒内无限发散，所有用户 TTFT 全部超时！</div>',
    '</div>',

    '<figure class="diagram-figure">',
    '  <div class="diagram-scroll">',
    '    <svg class="tech-diagram" viewBox="0 0 760 416" role="img" aria-label="图 A7-2：开环 Poisson 与闭环压测 TTFT/Goodput 拐点曲线对比及冷启动耗时瀑布压缩图">',
    '      <defs>',
    '        <marker id="a7-fig2-arrow-solid" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-ink)" />',
    '        </marker>',
    '        <marker id="a7-fig2-arrow-dashed" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-line)" />',
    '        </marker>',
    '      </defs>',
    '      <rect x="0" y="0" width="760" height="416" rx="6" fill="var(--diag-bg)" />',

    '      <!-- Left Panel: Open-Loop vs Closed-Loop Goodput & TTFT Cliff -->',
    '      <rect x="16" y="14" width="376" height="356" rx="8" fill="var(--diag-slate)" stroke="var(--diag-slate-stroke)" stroke-width="1.4" />',
    '      <text x="32" y="38" fill="var(--diag-ink)" font-size="13" font-weight="700">开环 Poisson vs 闭环压测：TTFT 悬崖与 Goodput 拐点</text>',

    '      <rect x="44" y="52" width="328" height="218" rx="4" fill="var(--diag-bg)" stroke="var(--diag-slate-stroke)" stroke-width="1" />',
    '      <!-- Safe zone & Cliff zone tint -->',
    '      <rect x="45" y="53" width="196" height="216" fill="var(--diag-green)" opacity="0.22" />',
    '      <rect x="241" y="53" width="130" height="216" fill="var(--diag-coral)" opacity="0.25" />',

    '      <!-- Axes -->',
    '      <line x1="44" y1="270" x2="44" y2="56" stroke="var(--diag-ink)" stroke-width="1.6" marker-end="url(#a7-fig2-arrow-solid)" />',
    '      <line x1="44" y1="270" x2="370" y2="270" stroke="var(--diag-ink)" stroke-width="1.6" marker-end="url(#a7-fig2-arrow-solid)" />',
    '      <text x="52" y="70" fill="var(--diag-ink)" font-size="12" font-weight="600">P95 TTFT / Goodput</text>',

    '      <!-- SLO Horizontal Threshold -->',
    '      <line x1="44" y1="158" x2="370" y2="158" stroke="var(--diag-amber-stroke)" stroke-width="1.4" stroke-dasharray="5,4" />',
    '      <text x="366" y="152" text-anchor="end" fill="var(--diag-ink)" font-size="12" font-weight="600">SLO 红线 (≤ 1.0s)</text>',

    '      <!-- Vertical Knee Line -->',
    '      <line x1="241" y1="56" x2="241" y2="270" stroke="var(--diag-line)" stroke-width="1.3" stroke-dasharray="4,4" />',
    '      <text x="236" y="258" text-anchor="end" fill="var(--diag-ink)" font-size="12" font-weight="700">λ_max_slo 拐点</text>',

    '      <!-- Curve 1: Open-loop TTFT (Hockey-stick explosion) -->',
    '      <polyline points="52,248 118,242 184,228 228,196 241,158 264,98 286,62" fill="none" stroke="var(--diag-coral-stroke)" stroke-width="2.6" />',
    '      <circle cx="241" cy="158" r="4.5" fill="var(--diag-coral-stroke)" />',
    '      <text x="366" y="96" text-anchor="end" fill="var(--diag-ink)" font-size="12" font-weight="700">开环 TTFT 飙升</text>',

    '      <!-- Curve 2: Open-loop Goodput (rises then collapses) -->',
    '      <polyline points="52,262 118,224 184,182 241,134 268,170 304,236 356,262" fill="none" stroke="var(--diag-blue-stroke)" stroke-width="2.4" />',
    '      <circle cx="241" cy="134" r="4.5" fill="var(--diag-blue-stroke)" />',
    '      <text x="148" y="130" fill="var(--diag-ink)" font-size="12" font-weight="650">Goodput 峰值</text>',

    '      <!-- Curve 3: Closed-loop TTFT (deceptive flat line) -->',
    '      <polyline points="52,250 130,244 210,234 286,216 356,198" fill="none" stroke="var(--diag-slate-stroke)" stroke-width="2" stroke-dasharray="6,4" />',
    '      <text x="358" y="214" text-anchor="end" fill="var(--diag-ink-muted)" font-size="12">闭环假象 (遗漏排队)</text>',

    '      <text x="208" y="290" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="650">请求到达率 λ [req/s]</text>',

    '      <!-- Left Panel Callout -->',
    '      <rect x="30" y="302" width="348" height="56" rx="6" fill="var(--diag-bg)" stroke="var(--diag-coral-stroke)" stroke-width="1.2" />',
    '      <text x="204" y="324" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">核心警示：过载后裸吞吐看似持平，Goodput 实已归零！</text>',
    '      <text x="204" y="345" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">容量规划必须锁定 U_safe ≈ 0.75 × λ_max_slo</text>',

    '      <!-- Right Panel: Cold-Start Waterfall (70B FP8 / BF16) -->',
    '      <rect x="406" y="14" width="338" height="356" rx="8" fill="var(--diag-slate)" stroke="var(--diag-slate-stroke)" stroke-width="1.4" />',
    '      <text x="422" y="38" fill="var(--diag-ink)" font-size="13" font-weight="700">70B 副本冷启动耗时瀑布（420 s → 8 s）</text>',

    '      <!-- Bar 1: Naive 420s -->',
    '      <text x="422" y="70" fill="var(--diag-ink)" font-size="12" font-weight="700">1. 朴素 K8s 拉镜 + 串行下载 (~420 s)</text>',
    '      <rect x="422" y="78" width="96" height="24" rx="3" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.1" />',
    '      <text x="470" y="94" text-anchor="middle" fill="var(--diag-ink)" font-size="12">镜像 140s</text>',
    '      <rect x="520" y="78" width="166" height="24" rx="3" fill="var(--diag-coral)" stroke="var(--diag-coral-stroke)" stroke-width="1.1" />',
    '      <text x="603" y="94" text-anchor="middle" fill="var(--diag-ink)" font-size="12">权重下载/反序 230s</text>',
    '      <rect x="688" y="78" width="42" height="24" rx="3" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.1" />',
    '      <text x="709" y="94" text-anchor="middle" fill="var(--diag-ink)" font-size="12">50s</text>',

    '      <!-- Bar 2: Pre-pull + Streamer 28s -->',
    '      <text x="422" y="134" fill="var(--diag-ink)" font-size="12" font-weight="700">2. 预拉镜 + Run:ai Streamer + 缓存 (~26 s)</text>',
    '      <rect x="422" y="142" width="20" height="24" rx="3" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.1" />',
    '      <rect x="444" y="142" width="108" height="24" rx="3" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.1" />',
    '      <text x="498" y="158" text-anchor="middle" fill="var(--diag-ink)" font-size="12">流式直读 16s</text>',
    '      <rect x="554" y="142" width="54" height="24" rx="3" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.1" />',
    '      <text x="581" y="158" text-anchor="middle" fill="var(--diag-ink)" font-size="12">图 7s</text>',

    '      <!-- Bar 3: Local NVMe + FastSafetensors 18s -->',
    '      <text x="422" y="198" fill="var(--diag-ink)" font-size="12" font-weight="700">3. 本地 NVMe + FastSafetensors (~18 s)</text>',
    '      <rect x="422" y="206" width="84" height="24" rx="3" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.1" />',
    '      <text x="464" y="222" text-anchor="middle" fill="var(--diag-ink)" font-size="12">GDS 11s</text>',
    '      <rect x="508" y="206" width="52" height="24" rx="3" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.1" />',
    '      <text x="534" y="222" text-anchor="middle" fill="var(--diag-ink)" font-size="12">图 7s</text>',

    '      <!-- Bar 4: CRIU cuda-checkpoint / Sleep v2 -->',
    '      <text x="422" y="262" fill="var(--diag-ink)" font-size="12" font-weight="700">4. cuda-checkpoint / Sleep Mode v2 (2–8 s)</text>',
    '      <rect x="422" y="270" width="66" height="24" rx="3" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.4" />',
    '      <text x="455" y="286" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">2–8 s</text>',
    '      <text x="498" y="286" fill="var(--diag-ink)" font-size="12" font-weight="600">提速 50×+ · Serverless 缩零可行</text>',

    '      <!-- Right Panel Summary -->',
    '      <rect x="422" y="308" width="308" height="50" rx="6" fill="var(--diag-bg)" stroke="var(--diag-green-stroke)" stroke-width="1.2" />',
    '      <text x="576" y="328" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">冷启动每缩减 10×，峰值热备 GPU 缓冲立降 ~10×</text>',
    '      <text x="576" y="347" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">同步挂载 Inductor/Triton 缓存是零成本提速第一步</text>',

    '      <!-- Bottom Legend -->',
    '      <line x1="36" y1="394" x2="76" y2="394" stroke="var(--diag-coral-stroke)" stroke-width="2.5" />',
    '      <text x="86" y="399" fill="var(--diag-ink)" font-size="12">开环真实 P95 TTFT</text>',
    '      <line x1="240" y1="394" x2="280" y2="394" stroke="var(--diag-blue-stroke)" stroke-width="2.4" />',
    '      <text x="290" y="399" fill="var(--diag-ink)" font-size="12">合规 Goodput 曲线</text>',
    '      <line x1="444" y1="394" x2="484" y2="394" stroke="var(--diag-slate-stroke)" stroke-width="2" stroke-dasharray="6,4" />',
    '      <text x="494" y="399" fill="var(--diag-ink-muted)" font-size="12">闭环失真曲线（Coordinated Omission）</text>',
    '    </svg>',
    '  </div>',
    '  <figcaption class="diagram-caption">图 A7-2：左图揭示开环 Poisson 压测与闭环压测在过载拐点处的剧烈分歧（Goodput 塌缩 vs 假平坦）；右图量化四级冷启动优化如何把 70B 副本扩容从 420 秒压至秒级。</figcaption>',
    '</figure>',

    '<details class="optional-deep deep-derivation">',
    '  <summary>排队论精算：为什么 M/G/1 的重尾方差 C_v² 会把 80% 利用率下的等待延迟放大整整 5 倍？</summary>',
    '  <div class="optional-deep-body">',
    '    <p>根据排队论经典的 <strong>Pollaczek–Khinchine（P–K）公式</strong>，在泊松到达、一般服务时间分布的单服务台系统（M/G/1）中，平均排队等待时间满足 <code>E[W_q] = [&rho; / (1 &minus; &rho;)] &middot; [(1 + C_v&sup2;) / 2] &middot; E[S]</code>，其中 <code>&rho; = &lambda; &middot; E[S]</code> 为系统负载率，<code>C_v&sup2; = Var(S) / E[S]&sup2;</code> 为服务时长的变异系数平方。</p>',
    '    <p>对比两组同在 <code>&rho; = 0.80</code> 水位运行的集群：① 合成等长压测（每条请求严格 512 输入 + 256 输出，近似 M/D/1，<code>C_v&sup2; &approx; 0</code>）：排队等待倍数为 <code>(0.8 / 0.2) &times; (1 / 2) =</code> <strong><code>2.0 &middot; E[S]</code></strong>；② 真实企业混合业务（既有 100-token 短问答，又混入 10% 的 16K–32K RAG/代码摘要长请求，<code>C_v&sup2; &approx; 4.0</code>）：排队等待倍数暴涨为 <code>(0.8 / 0.2) &times; (5 / 2) =</code> <strong><code>10.0 &middot; E[S]</code></strong>——在完全相同的平均吞吐与 GPU 利用率下，排队等待延迟被重尾方差生生放大了 <strong><code>5.0&times;</code></strong>！这正是为什么生产级推理平台必须同时引入 <strong>Chunked Prefill</strong>（把超大 Prefill 切碎以压低有效方差 <code>C_v&sup2;</code>）、<strong>长短请求分池路由</strong>，并在容量规划中把 <code>U_safe</code> 严控在 <code>0.70–0.78</code> 的数学根源。</p>',
    '  </div>',
    '</details>',

    '<h2 id="a7-sre-tee">六、推理集群 SRE 黄金面板、安全灰度发布与 GPU 机密计算（TEE）</h2>',
    '<p>在 <a class="cross-link" href="#a6">A6 万卡训练可靠性与运维</a> 中，我们聚焦于万卡同步训练的 MTBF、XID 分诊、静默数据损坏（SDC）与 Young-Daly 异步检查点；而在线推理集群的 SRE 值班逻辑有着截然不同的侧重点——推理是<strong>无全局同步屏障、却面对实时多租户延迟红线与高频版本迭代</strong>的在线系统，同时在金融、医疗与政企私有云中日益面临<strong>模型权重与用户 Prompt 防窃取（机密计算）</strong>的合规硬要求。</p>',

    '<h3 id="a7-sre-panels">1. 推理集群 Prometheus / Grafana 四大黄金观测面板与灰度发布体系</h3>',
    '<p>在线值班大盘切忌堆砌上百张无人看懂的硬件曲线，必须将告警严格收敛到以下四组<strong>黄金因果信号</strong>：</p>',
    '<ul>',
    '  <li><strong>面板一 · 体验与合规性（SLO &amp; Goodput）</strong>：P50 / P95 / P99 <code>vllm:time_to_first_token_seconds</code>、<code>vllm:inter_token_latency_seconds</code>、网关 HTTP <code>429/5xx</code> 比例及客户端主动取消率（<code>client_cancel_ratio</code>，若突升往往意味着前端感知卡顿导致用户反复点停止/刷新）。</li>',
    '  <li><strong>面板二 · 调度器健康与显存抢占（Scheduler Pressure）</strong>：<code>vllm:gpu_cache_usage_perc</code>、<code>vllm:num_requests_waiting</code>，以及最关键的 P0 早期预警指标 <strong><code>vllm:num_preemptions_total</code></strong>——一旦抢占速率持续非零，说明活跃请求的 KV Cache 已撑爆显存池被迫逐出重算，ITL 会在几秒内全面崩坏，必须立即扩容或触发入口限流。</li>',
    '  <li><strong>面板三 · 缓存经济学健康度（Prefix Cache Efficiency）</strong>：<code>rate(vllm:prefix_cache_hits_total[5m]) / rate(vllm:prefix_cache_queries_total[5m])</code>。如果某次发布后命中率从 <code>85%</code> 骤降至 <code>20%</code>，99% 是 EPP 路由配置退化、网关改写了请求头，或者业务方误在 System Prompt 开头插入了实时秒级时间戳（详见 <a class="cross-link" href="#c2">C2 缓存破坏排障</a>）。</li>',
    '  <li><strong>面板四 · 底层硬件、灰度对比与追踪采样预算（Hardware, Canary &amp; OTel Budget）</strong>：DCGM XID 计数、PCIe Replay 错误与温度降频（与 <a class="cross-link" href="#a6">A6</a> 共享底座）；同时在 <code>llm-d</code> EPP 网关开启 OpenTelemetry 链路追踪时严守 <strong><code>10%</code> 生产默认采样率</strong>（<code>100%</code> 全采样会推高 EPP CPU <code>+11–26%</code>、调度 P99 从 <code>&lt;100 &mu;s</code> 飙至 <code>160–199 &mu;s</code>）。每次升级引擎版本、替换量化格式（如 BF16 &rarr; FP8/AWQ）或迭代模型权重时，必须执行三步发布门禁：① <strong>影子流量镜像（Shadow Traffic Mirroring）</strong>——异步复制 <code>1–5%</code> 线上真实请求至候选池，离线比对输出分布 KL 散度、JSON Schema 合法率与拒答率变化（零影响用户）；② <strong>会话粘滞金丝雀（Session-Pinned Canary 5% &rarr; 25% &rarr; 100%）</strong>——确保同一多轮会话固定落在旧版或新版，避免中途切换 Chat Template；③ <strong>跨可用区双活容灾（Multi-AZ Active-Active）</strong>，单区失联时网关 5 秒内自动摘流。</li>',
    '</ul>',

    '<h3 id="a7-gpu-tee">2. GPU 机密计算（Confidential Computing / GPU TEE）推理开销实测评估</h3>',
    '<p>当银行、医院或政府机构使用公有云或托管算力推理敏感病历与私有代码时，常规 TLS 只保护网络传输，宿主机 Hypervisor 或云运维仍理论上可转储内存与 PCIe 总线明文。<strong>NVIDIA Hopper（H100/H200）与 Blackwell（B200/GB200）硬件级 GPU TEE（Confidential Computing）</strong>将可信执行环境（TEE）从机密 CPU（AMD SEV-SNP / Intel TDX）无缝延伸至 GPU 硅片内部：GPU 启动时通过硬件 Root-of-Trust 与 SPDM 协议完成远程证明（Attestation），所有穿越 PCIe 总线的 H2D/D2H 数据均由片上加密引擎经 <strong>AES-GCM-256</strong> 在加密弹跳缓冲区（Bounce Buffer）加解密，而数据进入 GPU HBM（以及 Blackwell 的多卡加密 NVLink 域）后即以硬件保护明文全速运行。</p>',
    '<p><strong>打破“开启 GPU TEE 性能会腰斩”的常见误解——定量开销剖析：</strong>在标准在线 LLM 推理中，请求输入输出仅为数 KB 的 Token ID 序列，99% 的数据搬移完全发生在 GPU 封装内 HBM 与 Tensor Core 之间，<strong>片内计算与 HBM 带宽开销几乎为 <code>0%</code></strong>！因此 H100/B200 开启机密计算后的端到端 LLM 推理吞吐与 TTFT 损耗通常仅为 <strong><code>~2%–7%</code></strong>（短请求略高，长序列与大并发下趋近 <code>2–3%</code>）。但必须警惕一个关键架构反例：<strong>如果机密计算节点同时开启高频 PCIe Host DRAM KV 卸载（如 LMCache / HiCache 每请求跨 PCIe 搬运数 GB KV）</strong>，海量 KV 字节被迫反复穿越 AES-GCM-256 加密弹跳区，PCIe 有效带宽会跌落至 <code>28–35 GB/s</code>，导致重载延迟额外增加 <strong><code>30%–45%</code></strong>——因此高合规机密推理池应优先选用大显存 H200/B200 将热 KV 留在加密 HBM 域内，而非依赖 Host DRAM 卸载！</p>',

    '<h2 id="a7-code-practice">七、生产工程代码骨架：K8s LWS + EPP + KEDA、开环压测与异步 SSE 网关</h2>',
    '<p>以下三标签页给出可直接改造上线的生产推理平台三大核心工件：（1）串联 <strong><code>LeaderWorkerSet</code> + <code>InferencePool</code> + <code>KEDA ScaledObject</code></strong> 的声明式 K8s 编排配置；（2）基于 <strong><code>vllm bench serve</code> + <code>GenAI-Perf</code></strong> 的开环 Poisson 阶梯压测与 Goodput 拐点采集脚本；（3）内置 <strong><code>X-Accel-Buffering: no</code>、断连秒级取消上游与两阶段 TPM 令牌桶</strong> 的生产级异步 FastAPI SSE 网关骨架：</p>',

    '<div class="code-tabs" data-code-tabs>',
    '  <div class="code-tablist" role="tablist" aria-label="K8s LWS+InferencePool+KEDA 配置、开环 Poisson 压测脚本与异步 SSE+TPM 网关代码">',
    '    <button type="button" role="tab" aria-selected="true">K8s LWS + InferencePool + KEDA (yaml)</button>',
    '    <button type="button" role="tab" aria-selected="false">开环 Poisson 阶梯压测与 Goodput (bash)</button>',
    '    <button type="button" role="tab" aria-selected="false">FastAPI SSE 取消与 TPM 令牌桶网关 (python)</button>',
    '  </div>',
    '  <div class="code-tab-panel" role="tabpanel">',
    '    <pre class="code-block" data-title="k8s_lws_epp_keda.yaml"><code data-lang="yaml"># 1. LeaderWorkerSet: 跨 2 节点 (2x4=8 H100) 原子化部署 70B/MoE 推理副本组\n' +
    'apiVersion: leaderworkerset.x-k8s.io/v1\n' +
    'kind: LeaderWorkerSet\n' +
    'metadata:\n' +
    '  name: llama3-70b-fp8\n' +
    '  namespace: llm-serving\n' +
    'spec:\n' +
    '  replicas: 2\n' +
    '  leaderWorkerTemplate:\n' +
    '    size: 2  # 1 Leader + 1 Worker 组成原子多机副本\n' +
    '    restartPolicy: RecreateGroupOnPodRestart\n' +
    '    leaderTemplate:\n' +
    '      metadata:\n' +
    '        labels: { app: llama3-70b-fp8, role: leader }\n' +
    '      spec:\n' +
    '        terminationGracePeriodSeconds: 180  # 等待在途 SSE 流优雅完结\n' +
    '        containers:\n' +
    '          - name: vllm\n' +
    '            image: vllm/vllm-openai:v0.36.0-cu132\n' +
    '            args:\n' +
    '              - "serve"\n' +
    '              - "s3://model-registry/meta-llama-3.3-70b-fp8"\n' +
    '              - "--load-format=runai_streamer"      # v0.36.0 并行流式直达 GPU (#71321)\n' +
    '              - "--tensor-parallel-size=4"\n' +
    '              - "--pipeline-parallel-size=2"\n' +
    '              - "--enable-prefix-caching"\n' +
    '              - "--enable-chunked-prefill"\n' +
    '              # 注：v0.34–v0.36.0 默认开启 Extensible KV (gpu_memory_utilization=1.0)\n' +
    '              #     及 block_size=64；独占 GPU 省略 --gpu-memory-utilization（仅共卡时显式设置）\n' +
    '            env:\n' +
    '              - name: TORCHINDUCTOR_CACHE_DIR\n' +
    '                value: "/cache/inductor"\n' +
    '              - name: TRITON_CACHE_DIR\n' +
    '                value: "/cache/triton"\n' +
    '            resources:\n' +
    '              limits: { nvidia.com/gpu: "4", memory: "256Gi" }\n' +
    '            lifecycle:\n' +
    '              preStop:\n' +
    '                exec:\n' +
    '                  command: ["/bin/sh", "-c", "sleep 25"]  # 给 llm-d EPP 摘流窗口\n' +
    '            volumeMounts:\n' +
    '              - { name: dshm, mountPath: /dev/shm }\n' +
    '              - { name: compile-cache, mountPath: /cache }\n' +
    '        volumes:\n' +
    '          - name: dshm\n' +
    '            emptyDir: { medium: Memory, sizeLimit: 32Gi }\n' +
    '          - name: compile-cache\n' +
    '            hostPath: { path: /mnt/nvme/vllm-cache, type: DirectoryOrCreate }\n' +
    '---\n' +
    '# 2. GAIE v1.6+ InferencePool（全功能 EPP/BBR/Latency Predictor 由 llm-d-router 提供）\n' +
    'apiVersion: inference.networking.k8s.io/v1\n' +
    'kind: InferencePool\n' +
    'metadata:\n' +
    '  name: llama3-70b-pool\n' +
    '  namespace: llm-serving\n' +
    'spec:\n' +
    '  targetPortNumber: 8000\n' +
    '  selector:\n' +
    '    matchLabels:\n' +
    '      app: llama3-70b-fp8\n' +
    '      role: leader\n' +
    '  endpointPickerRef:\n' +
    '    name: llama3-70b-llmd-epp  # GAIE v1.6 可选字段：指向 llm-d EPP ext-proc 服务\n' +
    '---\n' +
    '# 3. KEDA ScaledObject: 基于 KV 水位与等待队列（绝非 CPU）弹性扩缩 LWS\n' +
    'apiVersion: keda.sh/v1alpha1\n' +
    'kind: ScaledObject\n' +
    'metadata:\n' +
    '  name: llama3-70b-kv-scaler\n' +
    '  namespace: llm-serving\n' +
    'spec:\n' +
    '  scaleTargetRef:\n' +
    '    apiVersion: leaderworkerset.x-k8s.io/v1\n' +
    '    kind: LeaderWorkerSet\n' +
    '    name: llama3-70b-fp8\n' +
    '  minReplicaCount: 2\n' +
    '  maxReplicaCount: 16\n' +
    '  pollingInterval: 15\n' +
    '  advanced:\n' +
    '    horizontalPodAutoscalerConfig:\n' +
    '      behavior:\n' +
    '        scaleUp:\n' +
    '          stabilizationWindowSeconds: 30\n' +
    '        scaleDown:\n' +
    '          stabilizationWindowSeconds: 420  # 7 分钟缩容防抖保护热前缀\n' +
    '  triggers:\n' +
    '    - type: prometheus\n' +
    '      metadata:\n' +
    '        serverAddress: http://prometheus-operated.monitoring:9090\n' +
    '        query: avg(vllm:gpu_cache_usage_perc{app="llama3-70b-fp8"})\n' +
    '        threshold: "0.75"\n' +
    '    - type: prometheus\n' +
    '      metadata:\n' +
    '        serverAddress: http://prometheus-operated.monitoring:9090\n' +
    '        query: avg(vllm:num_requests_waiting{app="llama3-70b-fp8"})\n' +
    '        threshold: "4"</code></pre>',
    '  </div>',
    '  <div class="code-tab-panel" role="tabpanel" hidden>',
    '    <pre class="code-block" data-title="goodput_sweep_bench.sh"><code data-lang="bash">#!/usr/bin/env bash\n' +
    'set -euo pipefail\n' +
    '\n' +
    '# =========================================================================\n' +
    '# 开环 Poisson 阶梯压测：规避 Coordinated Omission，绘制 Goodput-SLO 拐点\n' +
    '# =========================================================================\n' +
    'ENDPOINT="${ENDPOINT:-http://localhost:8000}"\n' +
    'MODEL="${MODEL:-meta-llama/Llama-3.3-70B-Instruct}"\n' +
    'SHAREGPT_JSON="${SHAREGPT_JSON:-./ShareGPT_V3_unfiltered_cleaned_split.json}"\n' +
    'SLO_TTFT_MS=1000\n' +
    'SLO_ITL_MS=50\n' +
    'OUT_DIR="./bench_results_$(date +%Y%m%d_%H%M%S)"\n' +
    'mkdir -p "${OUT_DIR}"\n' +
    '\n' +
    '# 1. 阶梯开环 Poisson 到达率扫描 (λ = 2, 4, 6, 8, 10 req/s)\n' +
    '#    注意：切勿用固定 --max-concurrency 替代 --request-rate！\n' +
    'for RATE in 2 4 6 8 10; do\n' +
    '  NUM_PROMPTS=$(( RATE * 90 ))  # 每档稳定持续 ~90 秒以消除预热偏差\n' +
    '  echo "[INFO] Open-loop Poisson sweep: rate=${RATE} req/s, n=${NUM_PROMPTS}"\n' +
    '  vllm bench serve \\\n' +
    '    --backend openai-chat \\\n' +
    '    --base-url "${ENDPOINT}" \\\n' +
    '    --endpoint "/v1/chat/completions" \\\n' +
    '    --model "${MODEL}" \\\n' +
    '    --dataset-name sharegpt \\\n' +
    '    --dataset-path "${SHAREGPT_JSON}" \\\n' +
    '    --request-rate "${RATE}" \\\n' +
    '    --burstiness 1.0 \\\n' +
    '    --num-prompts "${NUM_PROMPTS}" \\\n' +
    '    --percentile-metrics "ttft,tpot,itl,e2el" \\\n' +
    '    --metric-percentiles "50,95,99" \\\n' +
    '    --save-result --result-dir "${OUT_DIR}" \\\n' +
    '    --result-filename "poisson_r${RATE}.json"\n' +
    'done\n' +
    '\n' +
    '# 2. 专项前缀复用压测（模拟多轮 Agent 共享 8K 系统模板 + 工具定义）\n' +
    'vllm bench serve \\\n' +
    '  --backend openai-chat --base-url "${ENDPOINT}" --model "${MODEL}" \\\n' +
    '  --dataset-name prefix_repetition \\\n' +
    '  --prefix-repetition-prefix-len 8192 \\\n' +
    '  --prefix-repetition-suffix-len 256 \\\n' +
    '  --prefix-repetition-output-len 256 \\\n' +
    '  --request-rate 6 --num-prompts 300 \\\n' +
    '  --save-result --result-dir "${OUT_DIR}" --result-filename "agent_prefix8k.json"\n' +
    '\n' +
    '# 3. 可选：用 NVIDIA GenAI-Perf 交叉核验并联动引擎 /metrics 遥测\n' +
    '# genai-perf profile -m "${MODEL}" --endpoint-type chat --url "${ENDPOINT}" \\\n' +
    '#   --streaming --request-rate 6 --synthetic-input-tokens-mean 2048 \\\n' +
    '#   --output-tokens-mean 256 --server-metrics-url "${ENDPOINT}/metrics"\n' +
    '\n' +
    '# 4. 汇总 SLO 拐点与合规容量（Python 自动解析 JSON）\n' +
    'python3 - "${OUT_DIR}" "${SLO_TTFT_MS}" "${SLO_ITL_MS}" &lt;&lt;\'PY\'\n' +
    'import glob, json, os, sys\n' +
    'out_dir, slo_ttft, slo_itl = sys.argv[1], float(sys.argv[2]), float(sys.argv[3])\n' +
    'print(f"{\'Rate(rps)\':&gt;10} {\'P95 TTFT(ms)\':&gt;13} {\'P99 ITL(ms)\':&gt;12} {\'Out tok/s\':&gt;11} {\'SLO Pass?\':&gt;10}")\n' +
    'best_rate = 0.0\n' +
    'for fp in sorted(glob.glob(os.path.join(out_dir, "poisson_r*.json"))):\n' +
    '    d = json.load(open(fp))\n' +
    '    r = float(d.get("request_rate", 0))\n' +
    '    p95_ttft = float(d.get("p95_ttft_ms", 0))\n' +
    '    p99_itl = float(d.get("p99_itl_ms", 0))\n' +
    '    tps = float(d.get("output_throughput", 0))\n' +
    '    ok = (p95_ttft &lt;= slo_ttft) and (p99_itl &lt;= slo_itl)\n' +
    '    if ok:\n' +
    '        best_rate = max(best_rate, r)\n' +
    '    print(f"{r:10.1f} {p95_ttft:13.1f} {p99_itl:12.1f} {tps:11.1f} {\'PASS\' if ok else \'BREACH\':&gt;10}")\n' +
    'print(f"\\n[CAPACITY] λ_max_slo={best_rate:.1f} rps -&gt; safe planning (U=0.75)={best_rate*0.75:.2f} rps/replica")\n' +
    'PY</code></pre>',
    '  </div>',
    '  <div class="code-tab-panel" role="tabpanel" hidden>',
    '    <pre class="code-block" data-title="sse_gateway_tpm.py"><code data-lang="python">import asyncio\n' +
    'import json\n' +
    'import time\n' +
    'from dataclasses import dataclass\n' +
    'import httpx\n' +
    'from fastapi import FastAPI, Header, HTTPException, Request\n' +
    'from fastapi.responses import StreamingResponse\n' +
    '\n' +
    'app = FastAPI(title="LLM Production Gateway")\n' +
    'PRIMARY_URL = "http://llama3-70b-pool.llm-serving:8000"\n' +
    'FALLBACK_URL = "http://qwen3-14b-pool.llm-serving:8000"\n' +
    '\n' +
    '@dataclass\n' +
    'class TokenBucket:\n' +
    '    capacity_tpm: float\n' +
    '    tokens: float\n' +
    '    last_ts: float\n' +
    '\n' +
    '    def _refill(self) -&gt; None:\n' +
    '        now = time.monotonic()\n' +
    '        rate_per_sec = self.capacity_tpm / 60.0\n' +
    '        self.tokens = min(self.capacity_tpm, self.tokens + (now - self.last_ts) * rate_per_sec)\n' +
    '        self.last_ts = now\n' +
    '\n' +
    '    def reserve(self, est_tokens: int) -&gt; bool:\n' +
    '        self._refill()\n' +
    '        if self.tokens &lt; est_tokens:\n' +
    '            return False\n' +
    '        self.tokens -= est_tokens\n' +
    '        return True\n' +
    '\n' +
    '    def reconcile(self, reserved: int, actual: int) -&gt; None:\n' +
    '        self._refill()\n' +
    '        # 退还多预扣额度（或扣减超额部分，生产应落地为 Redis 原子 Lua 脚本）\n' +
    '        self.tokens = min(self.capacity_tpm, self.tokens + (reserved - actual))\n' +
    '\n' +
    'BUCKETS = {"tenant-pro": TokenBucket(120_000, 120_000, time.monotonic())}\n' +
    'CB_FAILURES = {"count": 0, "open_until": 0.0}\n' +
    'CLIENT = httpx.AsyncClient(timeout=httpx.Timeout(connect=3.0, read=180.0, write=30.0, pool=10.0))\n' +
    '\n' +
    'def pick_upstream() -&gt; str:\n' +
    '    return FALLBACK_URL if time.monotonic() &lt; CB_FAILURES["open_until"] else PRIMARY_URL\n' +
    '\n' +
    '@app.post("/v1/chat/completions")\n' +
    'async def proxy_chat(request: Request, x_tenant_id: str = Header(default="tenant-pro")):\n' +
    '    body = await request.json()\n' +
    '    bucket = BUCKETS.get(x_tenant_id)\n' +
    '    if not bucket:\n' +
    '        raise HTTPException(status_code=403, detail="Unknown tenant")\n' +
    '\n' +
    '    # 阶段 1：准入预扣（输入字符粗估 + 受控输出预留上限）\n' +
    '    prompt_chars = sum(len(str(m.get("content", ""))) for m in body.get("messages", []))\n' +
    '    est_in = max(16, int(prompt_chars / 2.2))  # 中英混合保守字节/字符比\n' +
    '    est_out = min(int(body.get("max_tokens", 1024)), 2048)\n' +
    '    reserved = est_in + est_out\n' +
    '    if not bucket.reserve(reserved):\n' +
    '        raise HTTPException(status_code=429, detail="TPM quota exceeded", headers={"Retry-After": "5"})\n' +
    '\n' +
    '    # 强制打开流式 usage 以便精准结算\n' +
    '    body["stream"] = True\n' +
    '    body["stream_options"] = {"include_usage": True}\n' +
    '    upstream = pick_upstream()\n' +
    '\n' +
    '    async def sse_streamer():\n' +
    '        actual_tokens = est_in\n' +
    '        try:\n' +
    '            async with CLIENT.stream("POST", f"{upstream}/v1/chat/completions", json=body) as resp:\n' +
    '                if resp.status_code &gt;= 500:\n' +
    '                    CB_FAILURES["count"] += 1\n' +
    '                    if CB_FAILURES["count"] &gt;= 5:\n' +
    '                        CB_FAILURES["open_until"] = time.monotonic() + 30.0  # 熔断 30s\n' +
    '                    raise HTTPException(status_code=502, detail="Upstream 5xx")\n' +
    '                CB_FAILURES["count"] = 0\n' +
    '                async for line in resp.aiter_lines():\n' +
    '                    # 关键：客户端点击 Stop/断连时立即退出 async with，关闭上游 TCP 触发 vLLM AbortRequest！\n' +
    '                    if await request.is_disconnected():\n' +
    '                        break\n' +
    '                    if line.startswith("data: ") and line != "data: [DONE]":\n' +
    '                        try:\n' +
    '                            evt = json.loads(line[6:])\n' +
    '                            if evt.get("usage"):\n' +
    '                                actual_tokens = int(evt["usage"].get("total_tokens", actual_tokens))\n' +
    '                        except json.JSONDecodeError:\n' +
    '                            pass\n' +
    '                    yield (line + "\\n").encode("utf-8")\n' +
    '        except asyncio.CancelledError:\n' +
    '            pass\n' +
    '        finally:\n' +
    '            # 阶段 2：无论正常结束还是用户中途取消，务必精准结算并退还多余预扣\n' +
    '            bucket.reconcile(reserved=reserved, actual=actual_tokens)\n' +
    '\n' +
    '    return StreamingResponse(\n' +
    '        sse_streamer(),\n' +
    '        media_type="text/event-stream",\n' +
    '        headers={"X-Accel-Buffering": "no", "Cache-Control": "no-cache, no-transform"},\n' +
    '    )</code></pre>',
    '  </div>',
    '</div>',

    '<details class="optional-deep deep-runbook">',
    '  <summary>生产排障细节：多副本 API 网关下的 Redis 原子 Lua TPM 限流与“取消前已吐 Token”漏计费修复</summary>',
    '  <div class="optional-deep-body">',
    '    <p>单进程内存 <code>TokenBucket</code> 仅作原理演示；生产网关通常横向扩展为 10–30 个无状态副本，必须把预扣与结算放进 <strong>Redis 原子 Lua 脚本</strong>（以 <code>tenant_id</code> 为 Key 执行单线程 GCRA 令牌桶更新），避免高并发竞态下的额度超卖。另一个高频财务漏洞是：如果用户在生成到第 600 个 Token 时点击 Stop 取消流，上游 vLLM 在 TCP 断开后通常来不及发送最终 <code>usage</code> 汇总事件——如果网关只在收到 <code>evt["usage"]</code> 时才计费，攻击者或批量脚本只需在快生成完时主动断连即可“白嫖”算力！正确做法是在 <code>sse_streamer</code> 循环里逐个累加已转发的非空 <code>choices[0].delta</code> 块数作为保底输出计数 <code>streamed_chunks</code>，当未收到官方 <code>usage</code> 就触发断连时，按 <code>est_in + streamed_chunks</code> 准确结算并落账。</p>',
    '  </div>',
    '</details>',

    '<h2 id="a7-runbook-pitfalls">八、线上排障 Runbook、高频陷阱、速查表、思考题与参考文献</h2>',
    '<h3 id="a7-runbook">1. 推理平台值班应急排障 Runbook</h3>',
    '<div class="runbook-box">',
    '  <p class="runbook-title">ON-CALL RUNBOOK · Kubernetes GPU 推理平台与 API 网关故障分诊矩阵</p>',
    '  <div class="data-table-wrap">',
    '    <table class="data-table runbook-table">',
    '      <thead>',
    '        <tr><th scope="col">线上症状</th><th scope="col">第一定位信号</th><th scope="col">底层根因</th><th scope="col">止损与根治动作</th></tr>',
    '      </thead>',
    '      <tbody>',
    '        <tr><td><strong>Pod 扩容冷启动超过 5 分钟，高峰反复雪崩</strong></td><td><code>kubectl describe pod</code> 停在 <code>Pulling</code> 或日志卡在 <code>Loading safetensors</code> / <code>torch.compile</code></td><td>镜像未预拉、串行 S3 下载落盘双拷贝、未持久化 Inductor 缓存</td><td>DaemonSet 预拉瘦身镜像 + <code>Run:ai Streamer</code> / 本地 NVMe <code>FastSafetensors</code> + 挂载编译缓存或 <code>cuda-checkpoint</code></td></tr>',
    '        <tr><td><strong>多副本上线后前缀命中率从 88% 跌至 12%</strong></td><td><code>vllm:prefix_cache_hits_total</code> 骤降，各副本 TTFT 齐涨 <code>3–5&times;</code></td><td>前端使用 K8s 默认 Round-Robin 轮询，打散多轮会话前缀局部性</td><td>接入 <strong>Gateway API Inference Extension (EPP)</strong> 或 <code>sgl-router</code> 开启前缀哈希 + KV 负载联合打分路由</td></tr>',
    '        <tr><td><strong>KV 显存飙至 99% 且抢占风暴，HPA 却不扩容</strong></td><td><code>vllm:num_preemptions_total &gt; 0</code>、<code>num_requests_waiting</code> 激增，HPA 显示 CPU 仅 10%</td><td>HPA 错绑 CPU 或假高位的 GPU Util，未感知 KV 显存与队列深度</td><td>切换 <strong>KEDA ScaledObject</strong> 绑定 <code>gpu_cache_usage_perc &gt; 0.75</code> 与 <code>num_requests_waiting &gt; 4</code>，配 420s 缩容防抖</td></tr>',
    '        <tr><td><strong>前端流式一卡一顿，且用户点 Stop 后 GPU 仍空烧</strong></td><td>响应缺 <code>X-Accel-Buffering: no</code>；客户端断连后 vLLM <code>num_requests_running</code> 久不回落</td><td>Ingress 缓冲/gzip 吞块，且网关未将 TCP FIN 透传为上游断连取消</td><td>网关显式禁缓冲与流式 gzip；监听 <code>is_disconnected()</code> 秒关上游流触发引擎 <code>AbortRequest</code></td></tr>',
    '        <tr><td><strong>压测报告 P99 400ms，上线半载流量即超时崩溃</strong></td><td>复核压测命令发现使用固定 <code>concurrency=32</code> 且合成等长 512 字 Prompt</td><td>闭环压测触发 <strong>Coordinated Omission</strong>，且等长样本掩盖重尾方差 <code>C_v&sup2;</code></td><td>改用 <code>vllm bench serve --request-rate</code> 开环 Poisson + ShareGPT/Agent 混合回放，按 <code>0.75 &times; &lambda;_max_slo</code> 重算容量</td></tr>',
    '      </tbody>',
    '    </table>',
    '  </div>',
    '</div>',

    '<h3 id="a7-pitfalls">2. 生产推理平台五大高频工程陷阱</h3>',
    '<div class="pitfall-box">',
    '  <p class="callout-title">推理平台编排、网关与压测五大定量误区</p>',
    '  <ul>',
    '    <li><strong>误区 1：“用 <code>DCGM_FI_DEV_GPU_UTIL &gt; 80%</code> 做 HPA 扩缩容比用 CPU 专业得多。”</strong> 证伪：<code>GPU Util</code> 只衡量任意 CUDA 核运行时间占比，哪怕单卡仅 <code>batch = 1</code> 跑内存带宽受限 Decode，该指标也能飙到 <code>96%</code>，导致集群在 10% 真实负载下疯狂误扩容；唯一可靠的扩缩信号是引擎内部 <code>gpu_cache_usage_perc</code> 与 <code>num_requests_waiting</code>。</li>',
    '    <li><strong>误区 2：“给多卡 Pod 配了 <code>nvidia.com/gpu: 4</code>，K8s 就会自动把最快的 CPU、网卡和 NVLink 绑在一起。”</strong> 证伪：默认 kubelet 不会对齐 NUMA 与 PCIe 拓扑；不配置 <code>Topology Manager (single-numa-node)</code> 或 K8s DRA <code>ComputeDomain</code>，跨 NUMA 访存与跨机柜割裂 NVLink 域会让多机推理与 KV 卸载带宽暴跌 <code>30–80%</code>。</li>',
    '    <li><strong>误区 3：“单卡 <code>Time-Slicing</code> 切成 4 份跑在线多租户小模型，省钱又省心。”</strong> 证伪：Time-Slicing 没有任何硬件显存与算力隔离，一个租户发来超长序列触发 OOM 会直接杀光同卡其余 3 个租户进程；多租户硬 SLA 必须用 <strong>MIG</strong>，同租户小模型混部至少应上 <strong>MPS</strong> 并限额显存。</li>',
    '    <li><strong>误区 4：“闭环并发压测跑到 2,000 tok/s 且平均延迟 500 ms，说明单副本能稳接 10 req/s。”</strong> 证伪：闭环压测因 Coordinated Omission 在卡顿时自动停止发压，彻底掩盖排队雪崩；叠加真实重尾方差 <code>C_v&sup2; = 4</code> 后，开环 <code>&rho; = 0.85</code> 处的 P99 TTFT 往往比闭环报告高出 <strong><code>5&times;–10&times;</code></strong>。</li>',
    '    <li><strong>误区 5：“金融医疗场景开启 GPU TEE 机密计算会让推理变慢一半，不如放弃。”</strong> 证伪：H100/B200 GPU TEE 对片内 HBM 计算几乎零开销，标准 LLM 推理端到端损耗仅 <strong><code>2–7%</code></strong>；真正会拖慢 <code>30–45%</code> 的是在机密模式下盲目开启跨 PCIe 主机 DRAM KV 卸载。</li>',
    '  </ul>',
    '</div>',

    '<h2 id="a7-wrapup">九、本章速查、小结、思考题与参考文献</h2>',
    '<h3 id="a7-cheatsheet">1. 生产推理平台核心速查表</h3>',
    '<div class="cheatsheet-box">',
    '  <div class="data-table-wrap">',
    '    <table class="cheatsheet-table">',
    '      <thead>',
    '        <tr><th scope="col">工程域</th><th scope="col">生产首选组件 / 协议</th><th scope="col" class="num">关键阈值 / 锚点</th><th scope="col">核心防线</th></tr>',
    '      </thead>',
    '      <tbody>',
    '        <tr><td><strong>K8s GPU 编排</strong></td><td>GPU Operator + MIG/DRA + <code>LeaderWorkerSet</code></td><td class="num"><code>/dev/shm &ge; 16Gi</code><br>单 NUMA 拓扑对齐</td><td>防 64 MB 共享内存崩与多机升级割裂</td></tr>',
    '        <tr><td><strong>KV 路由与扩缩</strong></td><td>GAIE v1.6 (<code>InferencePool</code>) + <strong><code>llm-d v1.1.0</code></strong> (EPP / Coordinator) + KEDA</td><td class="num">KV <code>&gt;75%</code> / Wait <code>&gt;4</code><br><code>maxColdKVCacheUsage: 0.85</code></td><td>防 Pod 震荡雪崩 (<code>33.8% &rarr; 91.5%</code>)；OTel 守 <code>10%</code> 采样</td></tr>',
    '        <tr><td><strong>极速冷启动</strong></td><td><code>FastSafetensors</code> / Streamer / <strong>vLLM v0.36 CRIU API</strong> / <code>modelexpress</code></td><td class="num">70B: <code>420s &rarr; 8–18s</code><br>Sleep v2 <code>~3 MiB</code></td><td>消除 7 分钟扩容黑洞与高额热备浪费</td></tr>',
    '        <tr><td><strong>API 网关</strong></td><td>Envoy AI Gateway / LiteLLM / <code>agentgateway</code></td><td class="num">禁缓冲 + 禁流式 gzip<br>两阶段 TPM 预扣结算</td><td>客户端断连秒触发 <code>AbortRequest</code> 止损空烧</td></tr>',
    '        <tr><td><strong>压测与 SRE/TEE</strong></td><td><code>vllm bench</code> 开环 Poisson + Grafana + GPU TEE</td><td class="num"><code>U_safe = 0.75</code><br>TEE 损耗 <code>2–7%</code></td><td>防 Coordinated Omission；禁机密态高频 PCIe KV 卸载</td></tr>',
    '      </tbody>',
    '    </table>',
    '  </div>',
    '</div>',

    '<div class="chapter-summary">',
    '  <h3 id="a7-summary">2. 本章小结</h3>',
    '  <ul>',
    '    <li>生产推理平台的核心矛盾在于用无状态云原生基础设施去托管<strong>强状态（前缀 KV）、重尾分布、硬件拓扑敏感</strong>的 GPU 工作负载：底层需以 GPU Operator、MIG/DRA、Topology Manager 与 <code>LeaderWorkerSet</code> 夯实编排确定性，中层需以 <strong>GAIE v1.6 核心 <code>InferencePool</code> + <code>llm-d v1.1.0</code>（全功能 EPP / <code>DisaggregatedSet</code> / 无状态 Coordinator / 防Pod震荡限流）</strong> 与 KEDA（KV 水位 + 排队深度）建立感知闭环，同时控制 EPP OTel 追踪采样在 <code>10%</code> 以免 CPU 激增。</li>',
    '    <li>冷启动时长直接决定弹性成本：通过瘦身预拉镜像、<code>FastSafetensors</code> / <strong>vLLM <code>v0.36.0</code> <code>runai_streamer</code> 直达 GPU &amp; Fast Start</strong> / <code>modelexpress</code> P2P 分发、持久化 Inductor 缓存以及 <strong>vLLM 原生 CRIU <code>/checkpoint/*</code> HTTP API</strong> / Sleep Mode v2，可将 70B 副本拉起从 7 分钟压进秒级，同时 API 网关必须严守零缓冲 SSE、断连秒级取消与两阶段 TPM 令牌桶结算。</li>',
    '    <li>容量规划绝不轻信闭环压测与合成等长数据——必须用开环 Poisson + ShareGPT/Agent 真实剖面找到 SLO 合规 Goodput 拐点并按 <code>0.75&times;</code> 安全水位与跨区容灾核算卡数；下一章 <a class="cross-link" href="#a8">A8 本地消费级部署、量化选型与多模态推理架构</a> 将把视角转向同样高频的消费级/本地单卡优化与多模态 VLM/视频推理工程。</li>',
    '  </ul>',
    '</div>',

    '<h3 id="a7-questions">3. 思考题</h3>',
    '<div class="thought-questions">',
    '  <ol>',
    '    <li><span class="badge-diff">★☆☆</span> 某团队将 <code>Llama-3.1 8B</code> 部署在 4 个 K8s vLLM 副本上，发现用户偶尔抱怨中途卡死重启，且多轮对话首字延迟比单机测试慢了 3 倍。请结合本章内容，写出检查 <code>/dev/shm</code>、Ingress 缓冲与前端路由策略的三步速查清单。',
    '      <details><summary>展开参考思路</summary><p>(1) 查 <code>df -h /dev/shm</code> 与 Pod 退出码（<code>Exit 135 / SIGBUS</code>）：确认是否沿用默认 64 MB 共享内存导致多进程 IPC/NCCL 崩溃，立即挂载 <code>16Gi</code> 内存型 <code>emptyDir</code>；(2) 用 <code>curl -N -i</code> 直测网关 SSE 响应头：核查是否存在 <code>X-Accel-Buffering: no</code> 且关闭了 <code>text/event-stream</code> 的 gzip 压缩，防止流式块被代理攒包卡顿；(3) 查 <code>vllm:prefix_cache_hits_total</code>：若 4 副本命中率跌至 ~25%，说明标准 K8s Service 轮询打散了前缀缓存，需切换至 GAIE <code>InferencePool</code> + <code>llm-d</code> EPP 前缀感知路由器。</p></details>',
    '    </li>',
    '    <li><span class="badge-diff">★★☆</span> 某生产 70B FP8 服务单副本在开环 Poisson 压测下满足 <code>P95 TTFT &le; 1.0 s</code> 且 <code>P99 ITL &le; 50 ms</code> 的最大速率为 <code>&lambda;_max_slo = 5.0 req/s</code>。业务高峰均值 <code>30 req/s</code>、峰值突发系数 <code>F_burst = 1.5</code>、排队安全系数 <code>U_safe = 0.75</code>，要求满足单可用区故障（<code>N+2</code> 冗余）。至少需要部署多少个副本？如果误按闭环压测得出的 <code>8.5 req/s</code> 且不留安全系数直接除以 <code>30</code> 只部署 4 个副本，早高峰会发生什么？',
    '      <details><summary>展开参考思路</summary><p>设计峰值速率 <code>&lambda;_design = 30 &times; 1.5 = 45.0 req/s</code>；单副本安全规划容量 <code>5.0 &times; 0.75 = 3.75 req/s</code>；活跃副本数 <code>ceil(45.0 / 3.75) = 12</code> 副本；叠加 <code>N+2</code> 跨区容灾冗余，至少需部署 <strong><code>14</code> 个副本</strong>。若仅部署 4 个副本（实际合规极限仅 <code>4 &times; 5.0 = 20 req/s</code>），早高峰哪怕均值 <code>30 req/s</code> 也已超过处理上限 <code>150%</code>，开环等待队列无限发散，所有请求 TTFT 迅速飙破数十秒，有效 <strong>Goodput 直接归零</strong>，用户疯狂超时重试还会进一步放大流量雪崩。</p></details>',
    '    </li>',
    '    <li><span class="badge-diff">★★☆</span> 为什么在 KEDA 弹性扩缩容配置中，我们主张“快速扩容（稳定窗口 30s）”却强制要求“极慢缩容（<code>stabilizationWindowSeconds: 300–600s</code>）”，并且在缩容终止 Pod 前必须配置 <code>preStop</code> 钩子与较长 <code>terminationGracePeriodSeconds</code>？',
    '      <details><summary>展开参考思路</summary><p>三层物理原因：(1) <strong>保护有状态热前缀缓存</strong>：推理副本内存里温养着数十 GB 共享系统提示词与多轮会话 KV Cache，一旦因 1 分钟短暂流量低谷过早缩容，下一次小波峰立刻又得冷启动并付出全量重算 Prefill 的高额延迟与算力税；(2) <strong>防止扩缩震荡（Flapping）</strong>：GPU 副本冷启动耗时显著高于 CPU 微服务，快缩快扩会导致集群长期处于“一半在重启加载、一半过载抢占”的震荡态；(3) <strong>长流优雅排空（Graceful Drain）</strong>：一条长推理/思考链 SSE 流可能持续 60–180 秒，必须先通过 <code>preStop</code> 让 EPP/Ingress 将该 Pod 标为不可路由停止接新流量，再留足 <code>180s+</code> 宽限期让存量请求体面吐完，杜绝用户端半截断流报错。</p></details>',
    '    </li>',
    '    <li><span class="badge-diff">★★★</span> 某金融机构要求在 H200 集群上部署高合规私有代码补全服务，开启 NVIDIA GPU TEE 机密计算并计划通过 <code>LMCache</code> 将 32K 仓库前缀卸载至节点主机 DRAM 以节省 GPU 采购量。请定量评估该方案的潜在性能陷阱，并给出兼顾机密合规、TTFT 红线与总拥有成本（TCO）的替代架构。',
    '      <details><summary>展开参考思路</summary><p>核心陷阱：H200 开启 GPU TEE 后，片内 HBM 计算与标准 LLM 推理端到端开销仅 <code>2–7%</code>，但<strong>所有跨 PCIe 的 H2D/D2H 流量必须经由 AES-GCM-256 加密弹跳缓冲区</strong>。32K 仓库前缀在 70B FP8 KV 下体积达 <code>5.37 GB</code>，高频跨 PCIe 从 Host DRAM 回灌不仅会遭遇 <code>30–45%</code> 带宽折损（回灌耗时从 <code>107 ms</code> 恶化至 <code>160–190 ms+</code>），还会额外挤占主机 CPU 加密周期与并发通道。更优架构：(1) 优先升级为 <strong>FP8 KV 量化</strong>或采用 <strong>MLA / 混合线性架构模型</strong>（如 DeepSeek MLA 32K 仅 <code>1.31 GB</code>），让热点仓库前缀尽可能 100% 驻留在 H200 <code>141 GB</code> 加密 HBM 内部；(2) 在前端部署 <strong><code>llm-d</code> EPP 前缀感知路由</strong>，将同一代码仓的所有开发者固定亲和到同一组 2 个 HBM 热副本，将 HBM 命中率推至 <code>90%+</code>，仅对极少数冷仓偶发回退至加密 Host DRAM。</p></details>',
    '    </li>',
    '  </ol>',
    '</div>',

    '<h3 id="a7-refs">4. 参考文献</h3>',
    '<ol class="ref-list">',
    '  <li><span class="ref-venue">Kubernetes SIG-Network · Aug–Sep 2026</span> <strong>Gateway API Inference Extension (GAIE) <code>v1.6.0–v1.6.2</code></strong>. <em>Core <code>InferencePool</code> Spec, <code>lwepp</code> Conformance &amp; EPP/BBR/CRD Migration to <code>llm-d</code></em>. <a href="https://github.com/kubernetes-sigs/gateway-api-inference-extension/releases" target="_blank" rel="noopener noreferrer">GAIE Releases</a> · <a href="https://gateway-api-inference-extension.sigs.k8s.io/" target="_blank" rel="noopener noreferrer">GAIE Docs</a></li>',
    '  <li><span class="ref-venue">Kubernetes SIG-Apps</span> <strong>LeaderWorkerSet (LWS)</strong>. <em>Multi-Node AI/ML Inference Orchestration API for Kubernetes</em>. <a href="https://lws.sigs.k8s.io/" target="_blank" rel="noopener noreferrer">lws.sigs.k8s.io</a></li>',
    '  <li><span class="ref-venue">llm-d Dec 2026</span> <strong><code>llm-d v1.1.0</code> &amp; Production Ops Studies</strong>: <a href="https://github.com/llm-d/llm-d/releases" target="_blank" rel="noopener noreferrer">llm-d v1.1.0 Releases</a> · <em>Keeping Prefix-Cache Routing Resilient Under Pod Disruptions (33.8% &rarr; 91.5%)</em> (<a href="https://llm-d.ai/blog/keeping-prefix-cache-routing-resilient-under-pod-disruptions" target="_blank" rel="noopener noreferrer">Dec 22</a>) · <em>Stateless Coordinator Disaggregation Without a Sidecar (+4–10%)</em> (<a href="https://llm-d.ai/blog/coordinator-disaggregation-without-a-sidecar" target="_blank" rel="noopener noreferrer">Dec 20</a>) · <em>EPP OpenTelemetry Tracing Overhead (10% vs 100%)</em> (<a href="https://llm-d.ai/blog/epp-tracing-overhead-in-llm-d" target="_blank" rel="noopener noreferrer">Dec 21</a>).</li>',
    '  <li><span class="ref-venue">CNCF Graduated</span> <strong>KEDA (Kubernetes Event-driven Autoscaling)</strong>. <em>Prometheus Scaler &amp; Stabilization Behavior for Stateful GPU Workloads</em>. <a href="https://keda.sh/docs/" target="_blank" rel="noopener noreferrer">keda.sh/docs</a></li>',
    '  <li><span class="ref-venue">NVIDIA Docs</span> <strong>NVIDIA GPU Operator, MIG, MPS &amp; Kubernetes DRA Driver</strong>. <em>Dynamic Resource Allocation &amp; NVLink ComputeDomain for Multi-Node Fabrics</em>. <a href="https://docs.nvidia.com/datacenter/cloud-native/gpu-operator/latest/" target="_blank" rel="noopener noreferrer">NVIDIA Cloud-Native Docs</a></li>',
    '  <li><span class="ref-venue">vLLM v0.36.0 / NVIDIA Dec 2026</span> <strong>vLLM Native CRIU API, <code>cuda-checkpoint</code>, Fast Start &amp; <code>runai_streamer</code> Direct-to-GPU</strong>. <a href="https://github.com/vllm-project/vllm/releases" target="_blank" rel="noopener noreferrer">vLLM v0.36.0 Releases</a> · <a href="https://github.com/NVIDIA/cuda-checkpoint" target="_blank" rel="noopener noreferrer">NVIDIA/cuda-checkpoint</a> · <a href="https://github.com/run-ai/runai-model-streamer" target="_blank" rel="noopener noreferrer">runai-model-streamer</a></li>',
    '  <li><span class="ref-venue">vLLM / NVIDIA / Neural Magic</span> <strong>LLM Serving Benchmarking Suite</strong>. <em>vLLM Bench Serve</em> (<a href="https://docs.vllm.ai/en/latest/benchmarking/" target="_blank" rel="noopener noreferrer">vLLM Docs</a>), <em>NVIDIA GenAI-Perf</em> (<a href="https://docs.nvidia.com/deeplearning/triton-inference-server/user-guide/docs/client/src/c%2B%2B/perf_analyzer/genai-perf/README.html" target="_blank" rel="noopener noreferrer">GenAI-Perf</a>) &amp; <em>GuideLLM</em> (<a href="https://github.com/vllm-project/guidellm" target="_blank" rel="noopener noreferrer">github.com/vllm-project/guidellm</a>).</li>',
    '  <li><span class="ref-venue">Systems Performance Classic</span> <strong>Gil Tene</strong>. <em>How NOT to Measure Latency — Coordinated Omission in Open vs. Closed Loop Load Testing</em>. <a href="https://www.infoq.com/presentations/latency-response-time/" target="_blank" rel="noopener noreferrer">InfoQ Keynote</a></li>',
    '  <li><span class="ref-venue">NVIDIA Security 2024–2026</span> <strong>NVIDIA Confidential Computing on Hopper &amp; Blackwell</strong>. <em>GPU TEE Attestation, Encrypted PCIe Bounce Buffers &amp; LLM Serving Performance Characterization</em>. <a href="https://www.nvidia.com/en-us/data-center/solutions/confidential-computing/" target="_blank" rel="noopener noreferrer">NVIDIA Confidential Computing</a></li>',
    '</ol>'
  ].join('\n');

  /* ------------------------------------------------------------------------
     Chapter A8: 本地消费级部署、量化选型与多模态推理架构
     (Local/Consumer Serving, Quantization Selection & Multimodal Inference Architecture)
     ------------------------------------------------------------------------ */
  var a8Html = [
    '<div class="reading-guide">',
    '  <p class="reading-guide-title">阅读指引 · 本章定位与前置知识</p>',
    '  <ul>',
    '    <li><strong>适用角色</strong>：后端 / 全栈转大模型工程师、本地与边缘推理工程师、中小团队 AI Infra 负责人及多模态（VLM / 视频）应用开发者。</li>',
    '    <li><strong>前置知识</strong>：熟悉 <a class="cross-link" href="#f3">F3 GPU 与浮点精度</a>、<a class="cross-link" href="#a1">A1 硬件屋顶线（带宽受限 Decode）</a> 与 <a class="cross-link" href="#a3">A3 PagedAttention / KV Cache 显存账本</a>。</li>',
    '    <li><strong>本章主线</strong>：聚焦万卡集群之外最贴近日常工作的两大高频基建任务——先以带宽经济学定量拆解 <strong><code>llama.cpp</code> / GGUF (<code>imatrix</code>)、<code>Ollama</code> 与 <code>Apple MLX</code></strong> 在消费级显卡与统一内存工作站上的极致调优；随后建立面向中小团队的<strong>六大推理量化格式选型矩阵（BF16 / FP8 / AWQ-Marlin / GGUF / EXL2 / NF4）</strong>与 <code>llm-compressor</code> 防退化校准方法论；最后深度剖析<strong>多模态（VLM / 图像 / 视频 / 音频）推理架构</strong>，攻克 CPU 媒体解码瓶颈、AnyRes/视频抽帧视觉 Token 爆炸、<strong>E-P-D 三阶段分离</strong>与图像内容哈希前缀缓存。</li>',
    '  </ul>',
    '</div>',

    '<div class="problem-opener">',
    '  <p class="problem-opener-label">OPENING ENGINEERING PUZZLE · 万卡集群之外的两大高频工程难题</p>',
    '  <p>并不是每支团队每天都在运维 16,384 张 H100——绝大多数工程师日常面对的其实是两类极其现实、却同样暗藏物理深坑的生产诉求：</p>',
    '  <p><strong>难题一（消费级硬件上的私有高速助手）：</strong>团队需要在内网单张 <strong>RTX 4090（24 GB）</strong>、<strong>RTX 5090（32 GB）</strong>、<strong>L40S（48 GB）</strong> 或一台 <strong>Apple M4 Max（128 GB 统一内存）</strong> 上交付 14B–70B 私有代码/对话助手。直接跑 BF16 瞬间 OOM；随手把 70B 拆出一半层卸载到 CPU 内存，吐字速度从 <code>90 tok/s</code> 断崖跌至 <strong><code>4 tok/s</code></strong> 根本没法交互；换用网上随手找的英文校准 4-bit 量化权重，中文对话开始夹杂乱码、JSON 工具调用频频缺括号——到底该选 GGUF、AWQ、EXL2、FP8 还是 MLX，校准集又该如何避坑？</p>',
    '  <p><strong>难题二（给线上推理节点接入 4K 截图与 30 秒视频后 TTFT 暴涨 4 倍）：</strong>原本稳稳支撑 64 路并发的文本服务升级为多模态 VLM 端点，允许用户上传 4K 桌面截图与 30 秒操作录屏。上线仅半小时，P99 TTFT 就从 <code>420 ms</code> 暴涨至 <strong><code>2.1 秒</code></strong>，并发刚到 10 路就触发 KV Cache OOM！排查发现三大连环爆点：CPU 侧 <code>Pillow/ffmpeg</code> 同步解码直接卡死事件循环，未设像素上限的 <strong>AnyRes / NaViT 动态切块把一张 4K 截图炸成 <code>10,764</code> 个视觉 Token（30 秒视频更是炸出 <code>7,680+</code> Token）</strong>，且 ViT 视觉编码与文本 Decode 混跑造成剧烈队头阻塞。本章用第一性原理逐一给出可落地的定量方案。</p>',
    '</div>',

    '<h2 id="a8-local-serving">一、本地、边缘与消费级 GPU 推理全景：llama.cpp、Ollama 与 Apple MLX</h2>',
    '<p>把 <a class="cross-link" href="#a1">A1</a> 的屋顶线模型搬到桌面与单机服务器，会得出一条极其简洁有力的本地部署定律：<strong>在 <code>batch = 1–4</code> 的本地低并发交互场景下，生成速度（tok/s）几乎 100% 由显存（或统一内存）持续带宽除以单步读取的活动权重与 KV 字节数决定，而非纸面 Tensor Core TFLOPS！</strong>正因如此，显存带宽高达 <code>1,792 GB/s</code> 的消费级 RTX 5090 在单用户解码速度上甚至能把许多昂贵的中端数据中心卡甩在身后；而内存带宽仅 <code>546 GB/s</code>、却拥有 <code>128 GB</code> 统一内存的 Apple M4 Max，则以极低功耗解锁了单张 24 GB 消费卡绝对装不下的 70B/235B MoE 模型。</p>',

    '<h3 id="a8-bandwidth-economics">1. 带宽经济学与混合卸载断崖：RTX 4090 / 5090 / L40S / M4 Max 定量速算</h3>',
    '<p>本地部署最常犯的致命错误，是以为“显存不够就把几层放到系统 DDR5 内存里凑合跑（<code>-ngl</code> 部分卸载）”——只要把带宽公式列出来，就会立刻明白为什么哪怕只溢出 <strong><code>20%</code></strong> 的模型层到 CPU，整体吐字速度就会遭遇 <strong><code>3&times;–5&times;</code></strong> 的断崖塌缩：</p>',

    '<div class="formula-card">',
    '  <div class="formula-header">',
    '    <span>本地单用户生成速率、显存容量硬红线与 GPU+CPU 混合卸载断崖方程</span>',
    '    <span class="formula-tag">LOCAL ROOFLINE · A8</span>',
    '  </div>',
    '  <div class="formula-expr">' +
    '① 单用户吐字上界：TPS_local(B=1) ≈ (β_peak · η_bw) / (M_weights_act + M_kv_step)\n' +
    '② 本地显存总账单：M_total = P · b_eff + 2 · L · n_kv · d_h · S · b_kv + M_ctx_ovh &lt;= VRAM_cap\n' +
    '③ 混合卸载单步耗时：T_hybrid = (f_gpu · M_w) / β_gpu_eff + ((1 - f_gpu) · M_w) / β_ddr_eff' +
    '</div>',
    '  <dl class="formula-legend">',
    '    <div><dt>β_peak · η_bw</dt><dd>GDDR/统一内存标称带宽与持续有效率（消费级/MLX 实测 <code>η_bw ≈ 0.72–0.82</code>，常取 <code>0.78</code> 估算）</dd></div>',
    '    <div><dt>b_eff / b_kv</dt><dd>权重等效字节宽（如 <code>Q4_K_M ≈ 0.606 B</code> / <code>4.85 bpw</code>，AWQ <code>≈ 0.56 B</code>）与 KV 单元素字节（FP16 <code>2 B</code> / Q8_0 <code>1 B</code>）</dd></div>',
    '    <div><dt>f_gpu</dt><dd>驻留在 GPU 显存中的层数占比（<code>n_gpu_layers / L</code>）；剩余 <code>1 &minus; f_gpu</code> 落入双通道 DDR5（有效仅 <code>~70–85 GB/s</code>）</dd></div>',
    '    <div><dt>M_ctx_ovh</dt><dd>推理框架、CUDA/Metal 上下文与计算缓冲余量（通常 <code>1.2–2.5 GB</code>，不可算到 100% 满载）</dd></div>',
    '  </dl>',
    '  <p class="formula-intuition"><strong>混合卸载断崖直觉：</strong>RTX 5090 有效显存带宽约 <code>1,398 GB/s</code>，双通道 DDR5 有效带宽仅约 <code>80 GB/s</code>（相差 <strong><code>17.5&times;</code></strong>）。对一台 <code>19.5 GB</code> 的 32B Q4_K_M 模型，100% 装入 RTX 5090 单步仅 <code>13.9 ms</code>（<strong><code>71.7 tok/s</code></strong>）；若只把 <code>20%</code>（<code>3.9 GB</code>）溢出到 DDR5，CPU 段立刻吃掉 <code>48.8 ms</code>，单步总耗时飙升至 <code>60.0 ms</code>（<strong><code>16.7 tok/s</code></strong>，暴跌 <strong><code>4.3&times;</code></strong>！）。宁可降一档量化（如 <code>Q5_K_M &rarr; Q4_K_M / IQ4_XS</code>）或开启 KV Q8_0 量化把全部层塞进显存，也绝不轻易跨过 CPU 卸载悬崖。</p>',
    '</div>',

    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr>',
    '        <th scope="col">本地 / 中小集群主力硬件</th>',
    '        <th scope="col" class="num">可用显存/内存<br>标称带宽 β</th>',
    '        <th scope="col" class="num">BF16 / FP8 稠密<br>算力 (TFLOPS)</th>',
    '        <th scope="col" class="num">Qwen3-14B Q4<br>B=1 估算速度</th>',
    '        <th scope="col">最佳甜点模型与经济学定位</th>',
    '      </tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>RTX 4090</strong><br><small>Ada SM89 · PCIe4 · 450 W</small></td><td class="num">24 GB GDDR6X<br><code>1,008 GB/s</code></td><td class="num">165.2 T<br><small>FP8: 330.3 T</small></td><td class="num"><strong>~80–88 tok/s</strong><br><small>(8B ~135 tok/s)</small></td><td>个人/小团队 8B–14B 与 32B IQ4 极速甜点；原生支持 FP8</td></tr>',
    '      <tr><td><strong>RTX 5090</strong><br><small>Blackwell SM120 · PCIe5 · 575 W</small></td><td class="num">32 GB GDDR7<br><code>1,792 GB/s</code></td><td class="num">209.5 T<br><small>FP8: 419 T / FP4: 838 T</small></td><td class="num"><strong>~140–155 tok/s</strong><br><small>(32B Q4 ~68 tok/s)</small></td><td>消费级带宽怪兽；32 GB 刚好完整吃下 32B Q4_K_M + 16K KV</td></tr>',
    '      <tr><td><strong>NVIDIA L40S</strong><br><small>Ada SM89 · PCIe4 · 350 W</small></td><td class="num">48 GB GDDR6<br><code>864 GB/s</code></td><td class="num">362.0 T<br><small>FP8: 733.0 T</small></td><td class="num">~68–74 tok/s<br><small>(70B AWQ ~16 tok/s)</small></td><td>机架级高性价比推理卡；FP8 算力强劲，适合 14B/32B 多并发生产</td></tr>',
    '      <tr><td><strong>A100 SXM 80GB</strong><br><small>Ampere SM80 · NVLink3 · 400 W</small></td><td class="num">80 GB HBM2e<br><code>2,039 GB/s</code></td><td class="num">312.0 T<br><small>(无原生 FP8)</small></td><td class="num">~155–170 tok/s<br><small>(70B AWQ ~38 tok/s)</small></td><td>存量集群主力；无 FP8 Tensor Core，选 <strong>AWQ Marlin W4A16</strong> 收益最大</td></tr>',
    '      <tr><td><strong>Apple M4 Max</strong><br><small>统一内存 · ~65–90 W 静音</small></td><td class="num">128 GB Unified<br><code>546 GB/s</code></td><td class="num">~36 T FP16<br><small>(Prefill 偏慢)</small></td><td class="num"><strong>~44–50 tok/s</strong><br><small>(70B 4b ~10 tok/s)</small></td><td>超低功耗桌面工作站；大统一内存极擅跑 <strong>70B 与稀疏 MoE</strong>（30B-A3B ~150+ tok/s）</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',

    '<h3 id="a8-llamacpp-ollama-mlx">2. 三大本地推理运行时剖析：llama.cpp (GGUF/imatrix)、Ollama v0.40 与跨平台 MLX v0.33</h3>',
    '<p>在单卡、边缘与桌面工作站生态中，工程落地高度收敛为三大核心引擎——截至 2026 年 12 月底，三者均已打破早期的硬件边界限制：</p>',
    '<ul>',
    '  <li><strong><code>llama.cpp</code>（<code>llama-server</code>，2026.12.30 持续迭代）与 GGUF + <code>imatrix</code> 精度密码</strong>：纯 C++ 零 Python 依赖运行时，采用单文件自描述的 <strong>GGUF</strong> 二进制格式（支持 <code>mmap</code> 瞬时零拷贝加载），<strong>2026 年 12 月底发布版本已全面覆盖 CUDA 13.5、ROCm 10.0、Metal/Vulkan、Android Snapdragon Hexagon NPU / Adreno 移动端构建与原生 NVFP4 权重支持</strong>。GGUF 量化绝非粗暴等宽截断——<strong>K-Quants</strong> 采用双层超块缩放，并对敏感张量（如 <code>attn_v</code> 与 <code>ffn_down</code>）自动分配更高比特：例如黄金甜点 <strong><code>Q4_K_M</code></strong> 平均仅 <code>4.85 bpw</code>（<code>~0.606 B/param</code>），困惑度损失极小；若显存宽裕优先 <strong><code>Q5_K_M</code></strong>（<code>5.69 bpw</code>）或 <strong><code>Q6_K</code></strong>（<code>6.56 bpw</code>）；若追求极致压榨 24 GB 装下 32B，可选非线性码本 <strong><code>IQ4_XS</code></strong>（<code>4.25 bpw</code>）。在 4-bit 及以下量化中，<strong><code>imatrix</code>（Importance Matrix，重要性矩阵）校准</strong>是决定质量生死的胜负手：先用覆盖代码、中文与指令的代表性语料跑一遍前向，记录每个权重通道的输入激活平方和 <code>&sum; x_j&sup2;</code>，量化时把更高分辨率倾斜给高重要性通道，同等文件体积下可将 <code>IQ4_XS / Q4_K_M</code> 的 PPL 退化砍掉 <strong><code>40–65%</code></strong>！生产级 <code>llama-server</code> 调优四板斧：<code>-ngl 99</code>（全层入显存防卸载断崖）、<code>-fa on</code>（开启 FlashAttention）、<code>-ctk q8_0 -ctv q8_0</code>（KV Cache Q8_0 量化显存立减半、PPL 波动 <code>&lt;0.05</code>）、<code>-np 4 --cache-reuse 256</code>（开启连续批处理并发槽与跨请求前缀复用）。</li>',
    '  <li><strong><code>Ollama v0.40.22–v0.40.26</code>（2026.12.10–23）能力跃迁与三大生产暗坑</strong>：Ollama 在 <code>llama.cpp</code>（<code>b13494+</code>）与原生 MLX Runner 外层包装了 OCI 模型拉取、<code>Modelfile</code> 与多模型生命周期管理，2026 年 12 月迎来四项关键升级：① <strong>MLX 对话磁盘分页（Conversation Paging to Disk）</strong>——有界自动落盘策略（24h TTL、磁盘占用 &le;10%、保留 &ge;5% 可用空间），模型卸载或进程重启后多轮前缀缓存依然存活；② <strong>MLX 构建正式登陆 Linux amd64 与 Windows amd64</strong>（彻底告别 macOS 独占），同时 <code>mlxrunner</code> 支持投机草稿与编辑历史回复时的前缀缓存保活，512 GB Mac Studio 已可本地运行 <code>DeepSeek-V4.1-Flash</code>；③ 推出 <strong><code>--ask</code> 本地决策模型</strong>（如 <code>Nemotron 3.5 Decision 8B</code>、<code>Clef 2</code>）。将其用于小团队内网共享服务时，仍须警惕三个默认配置坑：① <strong>静默截断 <code>num_ctx</code></strong>（默认常为 <code>2048/4096</code>，必须显式覆盖）；② <strong>并发乘数吃爆显存</strong>（<code>OLLAMA_NUM_PARALLEL</code> 为每槽预分配整份 KV，必配 <code>OLLAMA_FLASH_ATTENTION=1</code> 与 <code>OLLAMA_KV_CACHE_TYPE=q8_0</code>）；③ <strong>高并发天花板</strong>（超 8–16 路并发应迁移至 vLLM / SGLang）。</li>',
    '  <li><strong><code>Apple MLX v0.33.0</code>（2026.12.17，<code>mlx-lm</code> / <code>mlx-vlm</code>）——从 Apple Silicon 迈向 CUDA 与多机 RDMA 跨平台栈</strong>：MLX 已不再是“Apple Silicon 独占框架”！<strong><code>v0.33.0</code> 正式提供原生 CUDA 后端（覆盖 DGX Spark 与 cuDNN SDPA）与 Metal 后端双轨并行</strong>，同时针对新一代硬件加入 <strong>Metal M5 NAX <code>int8</code> 与 <code>nvfp4</code> 量化矩阵乘</strong>、<strong><code>MLX_COMPILE_RECOMPUTE=1</code> JIT 自动重计算检查点</strong>、<strong>Gated DeltaNet 的 Metal / CUDA 双端核</strong>以及面向多机雷电/高速直连的 <strong><code>jaccl</code> 多线缆 RDMA 网格通信</strong>。在 Apple Silicon（M3/M4/M5 Max 与 128–512 GB 统一内存工作站）上，CPU/GPU 零拷贝共享物理统一内存仍让 <code>mlx_lm.server</code> 解码领先同机 <code>llama.cpp</code> Metal <strong><code>15–30%</code></strong>，并天生适配百 GB 级<strong>稀疏 MoE 模型</strong>（如 Qwen3-30B-A3B、Qwen3-235B-A22B 乃至 DeepSeek-V4.1-Flash），在 65W 静音功耗下交付惊人的本地交互速度。</li>',
    '</ul>',
    '<p><strong>工程选型必看——GGUF 量化层级精度与体积梯度，以及 Apple Silicon 的 Prefill 算力暗礁：</strong>在本地部署场景里，最常见的两个实操盲区分别是“随便挑了一个 <code>Q3_K_M</code> 导致代码补全频繁编造 API”和“买回 128 GB M4 Max 发现 70B 吐字很顺，一粘贴 16K 代码库却白屏卡住一分半钟”。下表先给出 <code>llama.cpp</code> 主流 GGUF 档位的精确比特宽、14B/70B 体积与代码/工具调用退化红线：</p>',

    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr>',
    '        <th scope="col">GGUF 量化档位</th>',
    '        <th scope="col" class="num">等效位宽<br>(bpw)</th>',
    '        <th scope="col" class="num">14B / 70B<br>模型体积</th>',
    '        <th scope="col">相对 FP16 质量表现与工程推荐边界</th>',
    '      </tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong><code>Q8_0</code></strong></td><td class="num">8.50 bpw</td><td class="num">15.7 / 75.0 GB</td><td>几乎零精度损失（PPL <code>+&lt;0.01</code>）；适合 8B/14B 显存宽裕时充当本地评测基线</td></tr>',
    '      <tr><td><strong><code>Q6_K</code></strong></td><td class="num">6.56 bpw</td><td class="num">12.1 / 57.9 GB</td><td>极高保真（PPL <code>+0.01–0.02</code>）；对长程推理、数学证明与严苛代码生成最稳妥</td></tr>',
    '      <tr><td><strong><code>Q5_K_M</code></strong></td><td class="num">5.69 bpw</td><td class="num">10.5 / 50.2 GB</td><td>高性价比平衡点；当 24/32 GB 显存装完 <code>Q4_K_M</code> 仍有富余时优先升至本档</td></tr>',
    '      <tr><td><strong><code>Q4_K_M</code></strong>（推荐甜点）</td><td class="num">4.85 bpw</td><td class="num"><strong>9.0 / 42.8 GB</strong></td><td>对敏感层保 6-bit、主干 4-bit；配合 <code>imatrix</code> 后代码与 JSON 保持率极佳，<strong>本地首选</strong></td></tr>',
    '      <tr><td><strong><code>IQ4_XS</code></strong>（需 imatrix）</td><td class="num">4.25 bpw</td><td class="num">7.9 / 37.5 GB</td><td>非线性码本极限压缩；依赖多域 <code>imatrix</code>，适合将 32B 硬塞进 24 GB RTX 4090 全显存</td></tr>',
    '      <tr><td><strong><code>Q3_K_M / IQ3_XXS</code></strong></td><td class="num">3.1–3.9 bpw</td><td class="num">6.5 / 32.0 GB</td><td><strong>慎用于代码/Agent！</strong>7B/14B 跌至 3-bit 后工具调用 JSON 幻觉与逻辑跳步显著恶化，仅 70B+ 勉强可用</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',
    '<p><strong>为什么 Apple M4 Max 跑 70B Decode 流畅，却在 16K 长上下文 Prefill 骤然卡顿？</strong>回到 <a class="cross-link" href="#a1">A1</a> 屋顶线一眼即明：M4 Max 的强项是大容量统一内存与 <code>546 GB/s</code> 带宽（因此带宽受限的 <code>B=1</code> Decode 能稳跑 <code>~10 tok/s</code>），但它的 FP16 峰值稠密算力仅约 <strong><code>~36 TFLOPS</code></strong>（不到单张 RTX 4090 <code>165.2 T</code> 的 <code>1/4.5</code>、L40S FP8 <code>733 T</code> 的 <code>1/20</code>）。处理一条 <code>16,384</code> Token 提示词的 70B Prefill 需完成 <code>2 &times; 70.55B &times; 16,384 = 2.31 PFLOPs</code> 计算，哪怕按 <code>65%</code> 算力有效率，单次冷 Prefill 仍需 <strong><code>~95–110 秒</code></strong>！因此，在 Mac 本地工作站跑长上下文代码助手，<strong>必须开启并持久化前缀 KV 缓存</strong>（<code>mlx_lm.server --prompt-cache-bytes</code> 或 <code>llama-server --cache-reuse 256 --slot-save-path</code>），将项目仓库前缀的 KV 缓存在统一内存或 NVMe 上，让后续多轮提问的 TTFT 从 100 秒直接缩回 <code>1–2 秒</code>。</p>',

    '<h3 id="a8-local-multi-gpu">3. 消费级双卡工作站：无 NVLink 下的 TP vs DP 权衡与局域网安全边界</h3>',
    '<p>中小团队常采购 <code>2&times;RTX 4090</code>（48 GB）或 <code>2&times;RTX 5090</code>（64 GB）工作站托管内网私有模型，但消费级显卡已全面移除硬件 NVLink，卡间只能走 PCIe Gen4/Gen5 总线（且许多消费主板禁用 PCIe P2P，迫使 NCCL 经 CPU 内存共享通道中转）。由此衍生出两条极其关键的实战原则：</p>',
    '<ul>',
    '  <li><strong>单卡装得下绝不做跨卡张量并行（DP 完胜 TP）</strong>：部署 14B/32B 模型在 <code>2&times;RTX 5090</code> 上时，若强行开 <code>TP=2</code>，每层 Transformer 都要经慢速 PCIe 执行 2 次 AllReduce 同步（64 层即 128 次跨卡通信），总吞吐不仅不会翻倍，单用户延迟还会被 PCIe 同步开销抵消大半；正确做法是跑 <strong><code>2</code> 个独立单卡副本（Data Parallel）</strong>，前端挂轻量前缀感知路由（<a class="cross-link" href="#a7">A7</a>），总吞吐直接精准翻倍且单卡故障互不影响。仅当 70B AWQ/GGUF 单卡装不下时，才使用 <code>TP=2</code>（或在 <code>llama.cpp</code> 中按层流水切分 <code>--split-mode layer</code> 规避高频 AllReduce，仅在跨卡交界处传一次激活张量）。</li>',
    '  <li><strong>本地端口零裸奔守则</strong>：<code>llama-server</code>、<code>Ollama</code>（默认 <code>11434</code>）与 <code>mlx_lm.server</code> 默认均不带强鉴权。若将其暴露至公司内网或公网，极易沦为免费算力肉鸡并泄露模型日志与私有代码提示词——上线务必默认仅监听 <code>127.0.0.1</code>，经由 Nginx / Caddy / API 网关统一补齐 TLS 加密、Bearer Key 鉴权与单租户速率限制后再对外开放。</li>',
    '</ul>',

    '<figure class="diagram-figure">',
    '  <div class="diagram-scroll">',
    '    <svg class="tech-diagram" viewBox="0 0 760 432" role="img" aria-label="图 A8-1：消费级与统一内存带宽断崖（含 -ngl 混合卸载）及硬件架构×并发度量化选型决策树">',
    '      <defs>',
    '        <marker id="a8-fig1-arrow-solid" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-ink)" />',
    '        </marker>',
    '        <marker id="a8-fig1-arrow-dashed" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-line)" />',
    '        </marker>',
    '      </defs>',
    '      <rect x="0" y="0" width="760" height="432" rx="6" fill="var(--diag-bg)" />',

    '      <!-- Left Panel: Consumer Bandwidth & -ngl Offload Cliff -->',
    '      <rect x="16" y="14" width="356" height="370" rx="8" fill="var(--diag-slate)" stroke="var(--diag-slate-stroke)" stroke-width="1.4" />',
    '      <text x="30" y="38" fill="var(--diag-ink)" font-size="13" font-weight="700">本地硬件带宽阶梯与 -ngl 混合卸载断崖</text>',

    '      <!-- Bandwidth bars -->',
    '      <text x="30" y="66" fill="var(--diag-ink)" font-size="12" font-weight="650">RTX 5090 (32 GB GDDR7 · 1,792 GB/s)</text>',
    '      <rect x="30" y="73" width="322" height="22" rx="4" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.2" />',
    '      <text x="191" y="88" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">32B Q4 全入显存: ~68 tok/s</text>',

    '      <text x="30" y="118" fill="var(--diag-ink)" font-size="12" font-weight="650">RTX 4090 (24 GB GDDR6X · 1,008 GB/s)</text>',
    '      <rect x="30" y="125" width="182" height="22" rx="4" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.2" />',
    '      <text x="121" y="140" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="650">14B Q4: ~85 tok/s</text>',

    '      <text x="30" y="170" fill="var(--diag-ink)" font-size="12" font-weight="650">Apple M4 Max (128 GB Unified · 546 GB/s)</text>',
    '      <rect x="30" y="177" width="110" height="22" rx="4" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.2" />',
    '      <text x="148" y="192" fill="var(--diag-ink)" font-size="12" font-weight="600">装满 70B (~10 t/s) · MoE 极佳</text>',

    '      <text x="30" y="222" fill="var(--diag-ink)" font-size="12" font-weight="650">双通道 DDR5 内存 (~80 GB/s · 慢 17.5×)</text>',
    '      <rect x="30" y="229" width="24" height="22" rx="4" fill="var(--diag-coral)" stroke="var(--diag-coral-stroke)" stroke-width="1.3" />',
    '      <text x="62" y="244" fill="var(--diag-ink)" font-size="12" font-weight="700">CPU 瓶颈区（PCIe/DDR5 断崖）</text>',

    '      <!-- Offload Cliff Callout -->',
    '      <rect x="28" y="268" width="332" height="102" rx="6" fill="var(--diag-bg)" stroke="var(--diag-coral-stroke)" stroke-width="1.3" />',
    '      <text x="194" y="290" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">-ngl 溢出 20% 层到 CPU 的惨烈代价（32B Q4 @ 5090）</text>',
    '      <rect x="44" y="302" width="136" height="26" rx="4" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.1" />',
    '      <text x="112" y="319" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="650">100% GPU: 71.7 t/s</text>',
    '      <line x1="182" y1="315" x2="206" y2="315" stroke="var(--diag-ink)" stroke-width="1.8" marker-end="url(#a8-fig1-arrow-solid)" />',
    '      <rect x="210" y="302" width="136" height="26" rx="4" fill="var(--diag-coral)" stroke="var(--diag-coral-stroke)" stroke-width="1.1" />',
    '      <text x="278" y="319" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">80/20 混跑: 16.7 t/s</text>',
    '      <text x="194" y="352" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">宁可改 IQ4_XS + KV Q8_0 全入显存，绝不跨 DDR5 悬崖</text>',

    '      <!-- Right Panel: Quantization Decision Tree -->',
    '      <rect x="386" y="14" width="358" height="370" rx="8" fill="var(--diag-slate)" stroke="var(--diag-slate-stroke)" stroke-width="1.4" />',
    '      <text x="400" y="38" fill="var(--diag-ink)" font-size="13" font-weight="700">硬件架构 × 并发度 量化格式选型决策树</text>',

    '      <!-- Root Node -->',
    '      <rect x="448" y="52" width="234" height="36" rx="6" fill="var(--diag-bg)" stroke="var(--diag-blue-stroke)" stroke-width="1.4" />',
    '      <text x="565" y="75" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">部署形态与目标并发度 B？</text>',

    '      <line x1="496" y1="88" x2="452" y2="116" stroke="var(--diag-ink)" stroke-width="1.6" marker-end="url(#a8-fig1-arrow-solid)" />',
    '      <line x1="634" y1="88" x2="664" y2="116" stroke="var(--diag-ink)" stroke-width="1.6" marker-end="url(#a8-fig1-arrow-solid)" />',

    '      <!-- Branch Left: Local B=1..4 -->',
    '      <rect x="398" y="120" width="150" height="44" rx="5" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.2" />',
    '      <text x="473" y="139" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">本地 / 边缘 (B=1–4)</text>',
    '      <text x="473" y="156" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">纯带宽受限</text>',

    '      <line x1="473" y1="164" x2="473" y2="192" stroke="var(--diag-ink)" stroke-width="1.6" marker-end="url(#a8-fig1-arrow-solid)" />',

    '      <rect x="398" y="196" width="150" height="82" rx="5" fill="var(--diag-bg)" stroke="var(--diag-green-stroke)" stroke-width="1.2" />',
    '      <text x="473" y="216" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">Mac Apple Silicon:</text>',
    '      <text x="473" y="234" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">MLX 4-bit (g=64)</text>',
    '      <text x="473" y="254" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">PC / 跨平台:</text>',
    '      <text x="473" y="271" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">GGUF Q4_K_M+imatrix</text>',

    '      <!-- Branch Right: Server Production -->',
    '      <rect x="564" y="120" width="168" height="44" rx="5" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.2" />',
    '      <text x="648" y="139" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">生产服务 (vLLM/SGLang)</text>',
    '      <text x="648" y="156" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">按芯片架构与并发分叉</text>',

    '      <line x1="610" y1="164" x2="610" y2="192" stroke="var(--diag-ink)" stroke-width="1.6" marker-end="url(#a8-fig1-arrow-solid)" />',
    '      <line x1="690" y1="164" x2="690" y2="278" stroke="var(--diag-line)" stroke-width="1.6" stroke-dasharray="5,3" marker-end="url(#a8-fig1-arrow-dashed)" />',

    '      <rect x="564" y="196" width="168" height="68" rx="5" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.2" />',
    '      <text x="648" y="216" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">SM80 (A100/3090) 或低并发</text>',
    '      <text x="648" y="236" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="650">AWQ W4A16 (Marlin 核)</text>',
    '      <text x="648" y="254" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">低并发显存省 4× · 读速快</text>',

    '      <rect x="564" y="282" width="168" height="86" rx="5" fill="var(--diag-bg)" stroke="var(--diag-blue-stroke)" stroke-width="1.4" />',
    '      <text x="648" y="302" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">SM89/90/100 + 高并发</text>',
    '      <text x="648" y="322" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">FP8 W8A8 / NVFP4</text>',
    '      <text x="648" y="342" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">L40S/4090/H100/B200</text>',
    '      <text x="648" y="360" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">双倍 Tensor Core 算力</text>',

    '      <!-- Bottom Warning Pill inside Left column of right panel -->',
    '      <rect x="398" y="294" width="150" height="74" rx="5" fill="var(--diag-coral)" stroke="var(--diag-coral-stroke)" stroke-width="1.2" />',
    '      <text x="473" y="315" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">生产红线禁止项</text>',
    '      <text x="473" y="335" text-anchor="middle" fill="var(--diag-ink)" font-size="12">bitsandbytes NF4</text>',
    '      <text x="473" y="355" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">仅限 QLoRA · 推理慢 3×</text>',

    '      <!-- Bottom Legend -->',
    '      <line x1="36" y1="408" x2="76" y2="408" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#a8-fig1-arrow-solid)" />',
    '      <text x="86" y="413" fill="var(--diag-ink)" font-size="12">推荐主决策分支 / 性能跌落对照</text>',
    '      <line x1="352" y1="408" x2="392" y2="408" stroke="var(--diag-line)" stroke-width="1.8" stroke-dasharray="5,3" marker-end="url(#a8-fig1-arrow-dashed)" />',
    '      <text x="402" y="413" fill="var(--diag-ink-muted)" font-size="12">高并发跨越 B_cross 转向 FP8/NVFP4 算力区</text>',
    '    </svg>',
    '  </div>',
    '  <figcaption class="diagram-caption">图 A8-1：左图展示消费级显卡、Apple 统一内存与双通道 DDR5 间的带宽断崖及 20% CPU 卸载代价；右图给出面向中小团队的硬件×并发量化选型决策树。</figcaption>',
    '</figure>',

    '<h2 id="a8-quant-selection">二、中小团队量化选型矩阵与防退化校准实战</h2>',
    '<p>在 <a class="cross-link" href="#a4">A4 集群推理量化</a> 中，我们已经从底层寄存器解包与微块缩放拆解了 Marlin W4A16 与 Blackwell NVFP4 的内核机理；本节站在中小团队研发与架构选型视角，解决两个最直接的落地问题：<strong>手头现有显卡该选哪一种量化格式？以及自己用 <code>llm-compressor</code> / <code>AutoAWQ</code> 量化业务微调模型时，如何避免中文、代码与 JSON 输出悄悄退化？</strong></p>',

    '<h3 id="a8-quant-matrix">1. 六大主流推理量化格式横向对比</h3>',
    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr>',
    '        <th scope="col">量化格式与位宽</th>',
    '        <th scope="col" class="num">单参数体积<br>70B 权重</th>',
    '        <th scope="col">计算核与加速机理</th>',
    '        <th scope="col">最适场景与绝对禁区</th>',
    '      </tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>BF16</strong><br><small>原生 16-bit 基线</small></td><td class="num">2.00 B<br>141.1 GB</td><td>原生 Tensor Core BF16 MMA，零反量化开销</td><td>精度金标准与评测基线；显存与带宽成本最高</td></tr>',
    '      <tr><td><strong>FP8 (W8A8)</strong><br><small>E4M3 动态/静态缩放</small></td><td class="num">1.00 B<br>70.6 GB</td><td><strong>Ada(4090/L40S) / Hopper / Blackwell 硬件原生 2&times; 算力 + 2&times; 带宽</strong></td><td><strong>SM89+ 中高并发生产首选</strong>；Ampere A100/3090 无原生 FP8 核会退化掉速</td></tr>',
    '      <tr><td><strong>AWQ / GPTQ</strong><br><small>W4A16 + Marlin 核</small></td><td class="num">~0.54 B<br>~38.1 GB</td><td>片上寄存器免查表反量化 INT4&rarr;FP16；保留 FP16 Tensor Core 算力</td><td><strong>Ampere (A100/A10G) 与低中并发（B&le;32）之王</strong>；高并发算力区反输 FP8</td></tr>',
    '      <tr><td><strong>GGUF (Q4_K_M / IQ4)</strong><br><small>+ imatrix 重要性校准</small></td><td class="num">0.53–0.61 B<br>37–43 GB</td><td><code>llama.cpp</code> / Ollama 跨平台核；支持混合 CPU+GPU 与单文件 mmap</td><td><strong>单用户本地/边缘/跨平台部署首选</strong>；不适合百路高并发在线生产</td></tr>',
    '      <tr><td><strong>EXL2</strong><br><small>ExLlamaV2 混合 2.5–8 bpw</small></td><td class="num">可精确设定<br>如 4.65 bpw</td><td>按层敏感度自动分配比特预算以恰好塞满 24/32 GB 显存，极速单卡 CUDA 核</td><td>单机 RTX 4090/5090 极致单并发发烧与小团队内部服务；生态窄于 vLLM</td></tr>',
    '      <tr><td><strong>bitsandbytes NF4</strong><br><small>分位 4-bit 实时量化</small></td><td class="num">~0.55 B<br>~38.8 GB</td><td>零校准即插即用，专为 <strong>QLoRA 微调</strong>（<a class="cross-link" href="#b7">B7</a>）设计</td><td><strong>严禁用于在线推理服务！</strong>缺乏融合高优核，解码比 Marlin 慢 <code>2&times;–3&times;</code></td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',

    '<h3 id="a8-calibration-guard">2. 校准集防退化守则：为什么用英文 WikiText-2 校准会毁掉中文与代码 Agent？</h3>',
    '<p>许多团队用 <code>AutoAWQ</code> 或 <code>vLLM llm-compressor</code> 把自家微调的中文/代码模型压成 AWQ W4A16 或静态 FP8 后，发现通用英文基准分数只掉 0.2%，可一上线中文客服与 Function Calling 准确率却暴跌 15%！根因在于 <strong>AWQ 的通道缩放因子（Activation-Aware Scaling）与 GPTQ 的 Hessian 矩阵 <code>H = 2 X Xᵀ</code> 完全由校准集（Calibration Set）的前向激活统计量决定</strong>：如果校准集只塞了默认的 128 条 512 字英文 <code>WikiText-2 / C4</code> 维基百科片段，负责承载中文 UTF-8 高频词元、Python 缩进符号、JSON 花括号以及 <code>&lt;|im_start|&gt; / &lt;tool_call&gt;</code> 特殊控制 Token 的隐藏层离群激活通道在统计中几乎隐身，量化器便把它们的精度无情削平！</p>',
    '<div class="compare-grid">',
    '  <div class="compare-col" data-tone="ok">',
    '    <p class="compare-col-title">生产级抗退化校准配方（llm-compressor / imatrix）</p>',
    '    <ul>',
    '      <li><strong>多域均衡校准集</strong>：准备 <strong><code>512–1,024</code> 条</strong>、单条 <strong><code>2,048–4,096</code> Token</strong> 的混合校准样本——严格按业务比例混合中文多轮对话（应用完整 Chat Template）、代码仓库片段、带工具调用的 JSON Schema 交互及长上下文片段。</li>',
    '      <li><strong>强制白名单跳过敏感层</strong>：在量化配置中显式 <code>ignore=["lm_head", "re:.*gate$", "re:.*visual.*"]</code>——将词表输出头、MoE 路由门控以及 VLM 视觉编码器/Projector 保持在 <code>BF16 / FP8</code>，切忌对 MoE 门控做 4-bit 量化引发路由塌缩！</li>',
    '      <li><strong>双门禁上线验收</strong>：绝不只看 WikiText PPL！必须对 BF16 基线与量化产物同跑 <strong>Logits KL 散度（目标 <code>&lt; 0.03–0.05</code>）</strong> 与 <strong>业务真实 100 条 JSON/代码/中文回归集</strong> 验收。</li>',
    '    </ul>',
    '  </div>',
    '  <div class="compare-col" data-tone="warn">',
    '    <p class="compare-col-title">高频自毁操作（上线即掉质量）</p>',
    '    <ul>',
    '      <li>拿 64 条纯英文维基百科短句校准面向中文与 SQL/Python 的企业模型，导致中文复读与工具参数 JSON 语法错误飙升。</li>',
    '      <li>量化时不套用模型真实 Chat Template，导致 <code>&lt;|im_end|&gt;</code> 等终止符分布漂移、线上生成停不下来（死循环）。</li>',
    '      <li>在 Ampere A100/RTX 3090 上强行部署 W8A8 FP8 权重（触发软件反量化掉速），或在 Blackwell/Hopper 64 并发下死守 W4A16 放弃双倍 FP8/NVFP4 算力。</li>',
    '    </ul>',
    '  </div>',
    '</div>',

    '<details class="optional-deep deep-derivation">',
    '  <summary>屋顶线定量推导：为什么并发跨过 B ≈ 40–64 后，W4A16 Marlin 会反输给 FP8 W8A8？</summary>',
    '  <div class="optional-deep-body">',
    '    <p>以单张 <strong>NVIDIA L40S</strong>（SM89，带宽 <code>&beta; = 864 GB/s</code>，BF16/FP16 稠密算力 <code>&Pi;_16 = 362 TFLOPS</code>，FP8 稠密算力 <code>&Pi;_8 = 733 TFLOPS</code>）运行 <code>P</code> 参数稠密模型为例：在低并发带宽受限区（<code>B = 1..16</code>），单步耗时由读取权重字节支配——<code>W4A16 Marlin</code> 仅读 <code>0.5156 &middot; P</code> 字节，而 <code>FP8 W8A8</code> 需读 <code>1.00 &middot; P</code> 字节，因此 <code>W4A16</code> 凭借将近减半的显存搬运量领先约 <strong><code>1.6&times;–1.8&times;</code></strong>。</p>',
    '    <p>可一旦在线并发批大小 <code>B</code> 持续攀升（叠加 Chunked Prefill 混入的数百个 Token），两个格式的物理天平彻底逆转：① <code>W4A16</code> 必须把 INT4 权重反量化回 FP16 再喂入 <strong><code>362 TFLOPS</code></strong> 的 FP16 Tensor Core，不仅计算天花板只有 FP8 的一半，片上寄存器反量化指令还要额外吞掉约 <code>15–25%</code> 的指令发射槽位；② <code>FP8 W8A8</code> 直接原生喂入 <strong><code>733 TFLOPS</code></strong> 的 FP8 Tensor Core，算力上限是 <code>W4A16</code> 的 <strong><code>2.02&times;</code></strong> 且零软件解包税！当混合前向有效 Token 数跨过约 <code>48–96</code> 后，<code>W4A16</code> 率先撞上 FP16 算力墙，而 <code>FP8 W8A8</code> 继续飙升，最终在 Prefill 与高并发 Decode 吞吐上反超 <code>W4A16</code> 高达 <strong><code>1.7&times;–2.1&times;</code></strong>。</p>',
    '  </div>',
    '</details>',
    '<p><strong>权重量化之外的另一半收益——KV Cache 量化边界与上线前四步质量回归门禁：</strong>在中长上下文（<code>16K–64K</code>）高并发部署中，KV Cache 往往比权重更早吃空显存。对于 14B/32B/70B 模型，开启 <strong>FP8 E4M3 KV</strong>（vLLM <code>--kv-cache-dtype fp8</code>）或 <strong>Q8_0 KV</strong>（<code>llama-server -ctk q8_0 -ctv q8_0</code>）可将 KV 显存与解码期 KV 读取带宽同时砍半，而端到端质量波动通常低于 <code>0.3%</code>，属于“几乎免费”的必开红利；但若强行压至 <strong><code>Q4_0</code> 4-bit KV</strong>，则必须区分 Key 与 Value 的敏感度差异——Key 向量承受了 RoPE 旋转位置编码且包含显著的 Attention Sink 通道离群值，小模型（7B/8B）若对 Key 做粗粒度 4-bit 量化极易在 32K 大海捞针（NIAH）检索中大面积丢针，因此在显存吃紧时优先采用“<strong>Key 保持 Q8_0、仅 Value 降 Q4_0</strong>”或配合逐通道校准缩放因子。任何自量化权重推向生产前，必须依次通过四道硬门禁：① <strong>Logits KL 散度抽检</strong>（100 条真实 Prompt 前向分布 KL <code>&lt;0.05</code>）；② <strong>长上下文大海捞针（RULER/NIAH）</strong>确认 32K 处无位置退化；③ <strong>结构化输出与工具调用压测</strong>（校验 JSON Schema 合法率与参数字段完整率）；④ <strong>多轮中文/代码生成防复读测试</strong>（验证 <code>&lt;|im_end|&gt;</code> 停止率与长回答无乱码循环）。</p>',

    '<h2 id="a8-multimodal-serving">三、多模态（VLM / 图像 / 视频 / 音频）推理基础设施</h2>',
    '<p>当企业应用从纯文本聊天演进为 GUI 操作代理、PDF 复杂表格 OCR、电商图审与短视频理解，底层推理基础设施不再只是“一个自回归 Transformer”，而变成了一条横跨 <strong>CPU 媒体解码 &rarr; 视觉/音频编码器 &rarr; 跨模态投影器 &rarr; LLM Prefill/Decode</strong> 的异构四级流水线（模型训练侧原理见 <a class="cross-link" href="#b8">B8 多模态训练</a>，语音 Agent 交互见 <a class="cross-link" href="#c4">C4 全双工语音与 GUI Agent</a>）。直接把纯文本推理集群的配置套到多模态上，会瞬间触发三大全新瓶颈。</p>',

    '<h3 id="a8-mm-anatomy">1. VLM 端到端请求四阶段剖析与 CPU 媒体解码暗礁</h3>',
    '<ol class="step-timeline">',
    '  <li class="step-item">',
    '    <div class="step-head"><span class="step-num">STAGE 1</span><span class="step-title">CPU 媒体拉取、解封装与像素预处理（头号事件循环杀手）</span><span class="step-badge">4K 图 40–90 ms · 30s 视频 250–600 ms</span></div>',
    '    <div class="step-body">下载或 Base64 解码 8 MB 4K PNG / H.264 视频，执行 <code>Pillow</code> / <code>OpenCV</code> / <code>PyAV (ffmpeg)</code> 解码、抽帧、动态缩放与张量归一化。切记：这些全是 <strong>CPU 密集型同步操作</strong>！如果直接写在 FastAPI/Engine 前端异步事件循环里，一条 30 秒视频抽帧就会把整个 API 进程卡死半秒，连带阻塞所有纯文本用户的 SSE 推送！生产部署必须将媒体解码剥离到独立多进程 Worker 池、Rust/C++ 原生解码器，或在视频高频场景启用 GPU 硬件解码单元 <strong>NVDEC / NVIDIA DALI</strong>。</div>',
    '  </li>',
    '  <li class="step-item">',
    '    <div class="step-head"><span class="step-num">STAGE 2</span><span class="step-title">Vision Encoder（SigLIP / InternViT / NaViT）双向编码</span><span class="step-badge">小模型高突发 · 15–600 ms</span></div>',
    '    <div class="step-body">把切块后的图像 Patch 批量送入 <code>300M–6B</code> 参数的视觉编码器。与 LLM 因果注意力不同，ViT 采用<strong>全双向注意力</strong>且单图尺寸各异（变长 Patch 打包）。如果把 ViT 编码硬塞进正在跑低延迟文本 Decode 的同一张 GPU 调度步里，单次多帧视频 ViT 前向耗时可达 <code>200–500 ms</code>，瞬间把同卡所有在线文本用户的 ITL 撕裂！</div>',
    '  </li>',
    '  <li class="step-item">',
    '    <div class="step-head"><span class="step-num">STAGE 3</span><span class="step-title">Multimodal Projector / Spatial Merger（空间合并压缩）</span><span class="step-badge">2&times;2 合并降 4&times; Token</span></div>',
    '    <div class="step-body">将相邻 <code>2&times;2</code> 视觉 Patch 经 Pixel Shuffle 或 MLP Merger 压缩 <code>4&times;</code>（视频常叠加时间维 <code>M_t = 2</code> 3D 卷积合并）并投影至 LLM 隐藏维 <code>d_model</code>，按占位符位置拼入文本 Embedding 序列构成混合 <code>inputs_embeds</code>。</div>',
    '  </li>',
    '  <li class="step-item">',
    '    <div class="step-head"><span class="step-num">STAGE 4</span><span class="step-title">LLM Prefill &amp; Decode（视觉与文本同等占用 Paged KV 块）</span><span class="step-badge">视觉 Token 直接决定 KV 账单</span></div>',
    '    <div class="step-body">一旦进入 LLM 主干，1 个视觉 Embedding 与 1 个文本 Token 在 Prefill 算力消耗和 <strong>PagedAttention KV Cache 物理显存占用</strong>上完全等价——这也意味着多模态系统的显存与 TTFT 命运，几乎全被视觉 Token 数量牢牢锁死。</div>',
    '  </li>',
    '</ol>',

    '<h3 id="a8-visual-token-explosion">2. AnyRes 动态切块与视频抽帧的视觉 Token 爆炸及 KV 预算公式</h3>',
    '<p>早期 VLM（如固定 <code>336&times;336</code> CLIP，<code>patch = 14</code>）每张图只占 <code>(336 / 14)&sup2; = 576</code> Token，但面对 4K UI 截图或密集财报 PDF 时小字全糊成马赛克。因此现代旗舰 VLM（如 Qwen2.5-VL 原生动态分辨率 <strong>NaViT</strong>、InternVL / LLaVA-NeXT <strong>AnyRes</strong>）普遍支持按原图比例动态切分高分辨率图像与按帧率抽取视频序列——这在大幅拉升 OCR 与 GUI 定位精度的同时，也引爆了惊人的<strong>视觉 Token 膨胀</strong>：</p>',

    '<div class="formula-card">',
    '  <div class="formula-header">',
    '    <span>动态分辨率图像 / 视频视觉 Token 数、多模态 KV 预算与 VLM 首字延迟公式</span>',
    '    <span class="formula-tag">MULTIMODAL BUDGET · A8</span>',
    '  </div>',
    '  <div class="formula-expr">' +
    '① 动态图像 Token 数：N_vis_img = ceil(H / (P · M_s)) · ceil(W / (P · M_s))   [如 P=14, M_s=2 ⇒ 28 px/tok]\n' +
    '② 视频序列 Token 数：N_vis_vid = ceil((T_sec · fps) / M_t) · N_vis_frame     [M_t=2 时间维合并]\n' +
    '③ 单请求 KV 显存：M_kv_req = (N_text + ∑ N_vis) · (2 · L · n_kv · d_h · b_kv)\n' +
    '④ VLM 端到端 TTFT：TTFT_vlm = T_media_decode + T_vit(N_patches) + T_prefill(N_text + ∑ N_vis)' +
    '</div>',
    '  <dl class="formula-legend">',
    '    <div><dt>P / M_s / M_t</dt><dd>ViT Patch 步长（常见 <code>14 px</code>）、空间合并倍率（<code>2&times;2 &rarr; M_s = 2</code>）与视频时间合并步长（<code>M_t = 2</code>）</dd></div>',
    '    <div><dt>max_pixels</dt><dd>生产必配的像素硬红线！不设上限时一张 <code>3840&times;2160</code> 4K 图会炸出 <code>138 &times; 78 = 10,764</code> 个视觉 Token</dd></div>',
    '    <div><dt>KV_tok</dt><dd>以 72B GQA 模型（<code>L=80, n_kv=8, d_h=128</code>）为例：BF16 KV 为 <code>327,680 B/tok</code>，FP8 KV 为 <code>163,840 B/tok</code></dd></div>',
    '    <div><dt>T_media_decode</dt><dd>若 CPU 解码未异步隔离，该项还会直接叠加排队延迟并连坐拖慢同机纯文本请求</dd></div>',
    '  </dl>',
    '  <p class="formula-intuition"><strong>精准视觉预算精算：</strong>下面用一组 72B VLM 处理 4K 图与 30 秒视频的真实显存算例，看清为什么 <code>max_pixels</code> 与 <code>--limit-mm-per-prompt</code> 是多模态上线前第一条生死配置：</p>',
    '</div>',

    '<div class="math-block">',
    '  <div>对照 A（无像素上限的 4K 截图 3840×2160，NaViT 28px 步长）：N_vis = ceil(3840/28) × ceil(2160/28) = 138 × 78 = 10,764 tokens</div>',
    '  <div>  单张图在 72B BF16 KV 下独吞 10,764 × 327,680 B = 3.53 GB！而设 max_pixels = 1280×28×28 (1.00 MP) 后骤降至 1,280 tokens (0.42 GB，省 8.4×)</div>',
    '  <div>对照 B（30 秒 1 fps 录屏，M_t=2 合并为 15 组帧 × 512 视觉 tok/组 = 7,680 tokens，+ 512 文本 = 8,192 tokens）：</div>',
    '  <div>  单请求占用 2.684 GB (BF16 KV) / 1.342 GB (FP8 KV) ⇒ 单张 H200（净余 55 GB KV 池）最多仅容 20 路 BF16 或 40 路 FP8 视频并发！</div>',
    '  <div class="math-note">如果业务同时放任用户一次发 6 张未缩放 4K 图或 2 fps 长视频，单条请求即可吃掉 <code>15–25 GB</code> KV Cache，3 个并发用户就能把一台 141 GB H200 瞬间打成 OOM 或抢占死循环！因此生产网关与 vLLM 必须双层硬限 <code>max_pixels</code>、<code>fps</code> 与 <code>--limit-mm-per-prompt</code>。</div>',
    '</div>',

    '<h3 id="a8-epd-disagg">3. E-P-D（Encoder–Prefill–Decode）三阶段分离、共享 ViT 批处理与图像哈希缓存</h3>',
    '<p>在 <a class="cross-link" href="#a4">A4</a> 中我们看到文本集群通过 <strong>P-D 分离</strong>消除了 Prefill 对 Decode ITL 的干扰；而迈入大规模多模态服务后，业界进一步演进出 <strong>E-P-D（Encoder–Prefill–Decode）三阶段分离架构</strong>（TensorRT-LLM <code>v1.4.0rc8</code> 已落地基于 NIXL 的图像编码器分离，<code>llm-d Coordinator</code> 将 E/P/D 编排剥离为无状态 Go 服务在 Qwen3-VL-235B 突发负载提速 <code>+4–10%</code>，vLLM <code>v0.36.0</code> 同步引入 <strong>PyNvVideoCodec 3.0</strong> 内存直解视频消除落盘拷贝），并配套两项立竿见影的加速原语：</p>',
    '<ul>',
    '  <li><strong>E-P-D 三阶段异构分离</strong>：将 CPU 媒体解码 + Vision Encoder（<code>SigLIP/ViT</code>）+ Projector 剥离至独立的 <strong>E 池（Encoder Pool）</strong>，优先运行在廉价高性价比的中端卡（如 <code>L40S / RTX 4090 / A10G</code>）与高核数 CPU/NVDEC 节点上；E 池仅需把压缩后的紧凑视觉特征张量 <code>E_vis</code> 传给昂贵的 H100/H200/B200 <strong>P 池</strong>（或 PD 混部池）。算一笔惊人的传输带宽账：一张 <code>1,280</code> Token 的图在 72B 模型（<code>d_model = 8,192</code>, BF16）下的视觉 Embedding 体积仅为 <code>1,280 &times; 8,192 &times; 2 B =</code> <strong><code>20.97 MB</code>（<code>20.0 MiB</code>）</strong>——仅为对应 BF16 KV Cache（<code>419.4 MB</code>）的 <strong><code>1/20</code></strong>！经普通 100 Gbps 以太网（有效 <code>10 GB/s</code>）传输仅需 <strong><code>2.10 ms</code></strong>，无需昂贵 RDMA 即可让昂贵的大模型卡彻底摆脱媒体解码与 ViT 算子拖累，并支持 E 池与 P/D 池按图文请求占比独立弹性扩缩容！</li>',
    '  <li><strong>共享 ViT 微批合并（Shared ViT Micro-Batching）</strong>：E 池将 5–10 ms 时间窗口内来自多个并发用户的几十张不同尺寸图像打包（Ragged Tensor Packing）为单一连续大 Batch 喂给 ViT 核，把 Vision Encoder 的 GPU 利用率从单图逐条跑的 <code>15%</code> 猛拉至 <strong><code>75%+</code></strong>。</li>',
    '  <li><strong>多模态图像内容哈希前缀缓存（Content-Hash Multimodal Prefix Caching）</strong>：在 GUI 操作代理、长文档多轮问答与代码截屏调试中，用户常针对<strong>同一张 4K 截图或同一段视频</strong>连续追问 5–8 轮。vLLM 与 SGLang 通过对原始媒体字节与缩放参数计算加密哈希（<code>SHA-256</code>）作为前缀块键：只要命中热缓存，第 2–8 轮请求直接<strong>同时跳过 CPU 图像解码、ViT 编码以及全部视觉 Token Prefill</strong>，实测多轮 VLM TTFT 从 <code>850 ms</code> 断崖式压降至 <strong><code>&lt;60 ms</code>（提速 <code>14&times;+</code>）</strong>！对于实时语音/Omni 流式推理，则采用 <code>25 ms</code> 帧级环形缓冲编码器与增量音频 Token 切片，避免每轮重编码整段历史录音。</li>',
    '</ul>',

    '<figure class="diagram-figure">',
    '  <div class="diagram-scroll">',
    '    <svg class="tech-diagram" viewBox="0 0 760 444" role="img" aria-label="图 A8-2：多模态 VLM/视频 E-P-D（Encoder-Prefill-Decode）三阶段异构分离与图像内容哈希前缀缓存架构图">',
    '      <defs>',
    '        <marker id="a8-fig2-arrow-solid" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-ink)" />',
    '        </marker>',
    '        <marker id="a8-fig2-arrow-dashed" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-line)" />',
    '        </marker>',
    '      </defs>',
    '      <rect x="0" y="0" width="760" height="444" rx="6" fill="var(--diag-bg)" />',
    '      <text x="380" y="26" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="700">多模态（VLM / 视频）E-P-D 三阶段异构分离与图像内容哈希缓存架构</text>',

    '      <!-- Top Ingress & Multimodal Hash Guardrail -->',
    '      <rect x="16" y="40" width="728" height="80" rx="8" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.4" />',
    '      <text x="32" y="62" fill="var(--diag-ink)" font-size="13" font-weight="700">接入层门禁与内容哈希分流（限流 · 像素配额 · 图像 SHA-256 查表）</text>',

    '      <rect x="32" y="72" width="214" height="36" rx="5" fill="var(--diag-bg)" stroke="var(--diag-amber-stroke)" stroke-width="1.2" />',
    '      <text x="139" y="95" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="650">limit-mm + max_pixels 预算校验</text>',

    '      <line x1="246" y1="90" x2="274" y2="90" stroke="var(--diag-ink)" stroke-width="1.8" marker-end="url(#a8-fig2-arrow-solid)" />',

    '      <rect x="278" y="72" width="210" height="36" rx="5" fill="var(--diag-bg)" stroke="var(--diag-blue-stroke)" stroke-width="1.3" />',
    '      <text x="383" y="95" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">SHA-256(媒体字节+缩放配置)</text>',

    '      <line x1="488" y1="90" x2="518" y2="90" stroke="var(--diag-ink)" stroke-width="1.8" marker-end="url(#a8-fig2-arrow-solid)" />',

    '      <rect x="522" y="72" width="208" height="36" rx="5" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.3" />',
    '      <text x="626" y="95" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">命中快径: 跳过解码/ViT/Prefill!</text>',

    '      <!-- Miss arrow down to E-Pool & Hit arrow down to D-Pool -->',
    '      <line x1="139" y1="120" x2="139" y2="152" stroke="var(--diag-ink)" stroke-width="1.9" marker-end="url(#a8-fig2-arrow-solid)" />',
    '      <text x="148" y="142" fill="var(--diag-ink)" font-size="12" font-weight="600">未命中 (首次传图/视频)</text>',

    '      <line x1="626" y1="120" x2="626" y2="152" stroke="var(--diag-line)" stroke-width="1.8" stroke-dasharray="5,3" marker-end="url(#a8-fig2-arrow-dashed)" />',
    '      <text x="616" y="142" text-anchor="end" fill="var(--diag-ink-muted)" font-size="12">多轮追问直复用 KV (&lt;60ms)</text>',

    '      <!-- E-Pool -->',
    '      <rect x="16" y="156" width="224" height="232" rx="8" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.4" />',
    '      <text x="128" y="180" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">E 池 · Encoder Pool</text>',
    '      <text x="128" y="199" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">高核 CPU/NVDEC + L40S/4090</text>',

    '      <rect x="30" y="212" width="196" height="46" rx="5" fill="var(--diag-bg)" stroke="var(--diag-slate-stroke)" stroke-width="1.2" />',
    '      <text x="128" y="232" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="650">独立进程媒体解码池</text>',
    '      <text x="128" y="249" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">PyAV/DALI · 不阻塞事件循环</text>',

    '      <line x1="128" y1="258" x2="128" y2="274" stroke="var(--diag-ink)" stroke-width="1.6" marker-end="url(#a8-fig2-arrow-solid)" />',

    '      <rect x="30" y="278" width="196" height="46" rx="5" fill="var(--diag-bg)" stroke="var(--diag-blue-stroke)" stroke-width="1.2" />',
    '      <text x="128" y="298" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="650">共享微批 ViT / SigLIP</text>',
    '      <text x="128" y="315" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">多请求打包 · 利用率 15%→75%</text>',

    '      <line x1="128" y1="324" x2="128" y2="338" stroke="var(--diag-ink)" stroke-width="1.6" marker-end="url(#a8-fig2-arrow-solid)" />',

    '      <rect x="30" y="342" width="196" height="34" rx="5" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.2" />',
    '      <text x="128" y="364" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="650">2×2 Merger → E_vis (21 MB)</text>',

    '      <!-- E -> P Arrow -->',
    '      <line x1="240" y1="272" x2="274" y2="272" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#a8-fig2-arrow-solid)" />',
    '      <text x="257" y="262" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">2.1ms</text>',

    '      <!-- P-Pool -->',
    '      <rect x="278" y="156" width="212" height="232" rx="8" fill="var(--diag-slate)" stroke="var(--diag-slate-stroke)" stroke-width="1.4" />',
    '      <text x="384" y="180" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">P 池 · Prefill Pool</text>',
    '      <text x="384" y="199" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">高算力 H100/B200 (算力受限)</text>',

    '      <rect x="292" y="212" width="184" height="58" rx="5" fill="var(--diag-bg)" stroke="var(--diag-blue-stroke)" stroke-width="1.2" />',
    '      <text x="384" y="235" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="650">混合 inputs_embeds 拼接</text>',
    '      <text x="384" y="256" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">Text + E_vis + M-RoPE</text>',

    '      <line x1="384" y1="270" x2="384" y2="288" stroke="var(--diag-ink)" stroke-width="1.6" marker-end="url(#a8-fig2-arrow-solid)" />',

    '      <rect x="292" y="292" width="184" height="84" rx="5" fill="var(--diag-bg)" stroke="var(--diag-slate-stroke)" stroke-width="1.2" />',
    '      <text x="384" y="314" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">Chunked Visual Prefill</text>',
    '      <text x="384" y="335" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">按视觉哈希写入前缀块</text>',
    '      <text x="384" y="357" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="600">生成首 Token + FP8 KV</text>',

    '      <!-- P -> D Arrow -->',
    '      <line x1="490" y1="272" x2="522" y2="272" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#a8-fig2-arrow-solid)" />',
    '      <text x="506" y="262" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">KV</text>',

    '      <!-- D-Pool -->',
    '      <rect x="526" y="156" width="218" height="232" rx="8" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.4" />',
    '      <text x="635" y="180" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">D 池 · Decode Pool</text>',
    '      <text x="635" y="199" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">大显存 H200/B200 (稳 ITL)</text>',

    '      <rect x="540" y="212" width="190" height="70" rx="5" fill="var(--diag-bg)" stroke="var(--diag-green-stroke)" stroke-width="1.3" />',
    '      <text x="635" y="235" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">Radix / APC 视觉前缀池</text>',
    '      <text x="635" y="255" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">按 SHA-256 跨轮零重算</text>',
    '      <text x="635" y="272" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">FP8 KV 并发容量翻倍</text>',

    '      <line x1="635" y1="282" x2="635" y2="298" stroke="var(--diag-ink)" stroke-width="1.6" marker-end="url(#a8-fig2-arrow-solid)" />',

    '      <rect x="540" y="302" width="190" height="74" rx="5" fill="var(--diag-bg)" stroke="var(--diag-blue-stroke)" stroke-width="1.2" />',
    '      <text x="635" y="324" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">纯文本零阻塞解码</text>',
    '      <text x="635" y="345" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">不受 ViT/ffmpeg 突发干扰</text>',
    '      <text x="635" y="365" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="600">稳守 P99 ITL ≤ 40ms</text>',

    '      <!-- Bottom Legend -->',
    '      <line x1="36" y1="420" x2="76" y2="420" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#a8-fig2-arrow-solid)" />',
    '      <text x="86" y="425" fill="var(--diag-ink)" font-size="12">冷请求完整 E→P→D 数据流水（21 MB E_vis 仅 2.1 ms）</text>',
    '      <line x1="436" y1="420" x2="476" y2="420" stroke="var(--diag-line)" stroke-width="1.8" stroke-dasharray="5,3" marker-end="url(#a8-fig2-arrow-dashed)" />',
    '      <text x="486" y="425" fill="var(--diag-ink-muted)" font-size="12">多轮追问哈希命中快径</text>',
    '    </svg>',
    '  </div>',
    '  <figcaption class="diagram-caption">图 A8-2：E-P-D（Encoder–Prefill–Decode）三阶段异构分离架构——廉价卡专司媒体解码与共享微批 ViT，仅传紧凑视觉 Embedding 至主干池，叠加 SHA-256 哈希前缀缓存加速多轮视觉代理。</figcaption>',
    '</figure>',

    '<details class="optional-deep deep-spec">',
    '  <summary>工程细节：动态分辨率下 ViT 激活显存尖峰与 mm_processor_cache_gb 内存泄漏防线</summary>',
    '  <div class="optional-deep-body">',
    '    <p>即使把 LLM 主干的 KV Cache 规划得严丝合缝，VLM 在线上仍常因两处隐蔽开销突发 OOM：(1) <strong>ViT 双向自注意力瞬时激活尖峰</strong>——NaViT 对单张未裁剪超高分辨率图做 <code>10,000+</code> Patch 双向全注意力时，ViT 自身的瞬时激活与特征图即可额外吃掉 <code>4–8 GB</code> 显存（即便在 vLLM <code>v0.36.0</code> 默认开启 Extensible KV <code>gpu_memory_utilization=1.0</code> 时，若未做最坏分辨率预热仍可能遭遇突发尖峰）；因此在混部 VLM 节点上必须严锁 <code>max_pixels</code>，必要时仍将 <code>--gpu-memory-utilization</code> 保守限定在 <code>0.85–0.88</code>；(2) <strong>主机内存多模态处理器缓存膨胀</strong>——vLLM 的 <code>--mm-processor-cache-gb</code> 会在主机 RAM 缓存已解码的图像像素与特征，若不设上限（典型按主机内存配 <code>4–16 GB</code>），高吞吐图审服务会在几小时内把容器 CPU 内存吃满触发宿主机 <code>OOMKilled (Exit 137)</code>。</p>',
    '  </div>',
    '</details>',

    '<h3 id="a8-audio-omni">4. 音频 / 实时全双工（Omni）流式推理、vLLM-Omni 三重里程碑与文档理解成本账本</h3>',
    '<p>除了图像与视频，原生多模态（Omni）与扩散生成基础设施正以惊人速度演进：一端是<strong>低延迟全双工语音+工具调用（端到端预算 <code>&le;300–500 ms</code>）</strong>与<strong>数百 B 音视频 MoE DiT 跨平台推理</strong>，另一端则是高频落地的<strong>企业富版面 PDF 文档理解</strong>：</p>',
    '<ul>',
    '  <li><strong>实时音频 / 全双工 Omni 流式缓冲架构</strong>：相比“ASR 语音转文字 &rarr; LLM &rarr; TTS 语音合成”的级联三段式管线（端到端首字延迟常达 <code>1.2–2.5 秒</code>，且丢失语气停顿与情感特征），原生音频/Omni 模型以 <code>12.5–25 Hz</code> 帧率将连续语音切分为固定时间片送入流式音频编码器，并在音频侧维护<strong>滑动环形特征缓存（Streaming Ring Buffer）</strong>与独立 <strong>VAD / Barge-in 打断监听通道</strong>——用户突然插话时，网关在 <code>&lt;50 ms</code> 内中止当前音频 Token 合成流与声码器播放缓冲，同时保留截至打断时刻已播放的精确历史 KV 前缀（交互层协议详见 <a class="cross-link" href="#c4">C4 全双工语音 Agent</a>）。</li>',
    '  <li><strong>企业 PDF 文档理解的 Infra 成本账本：直接传图给 VLM vs 版面 OCR + 文本 RAG</strong>：一页标准 A4 文档纯文本约 <code>500–800</code> Token，而渲染为高清图送进 VLM 需耗费 <strong><code>1,280–1,800</code> 视觉 Token</strong>（单页 Prefill 与 KV 成本高出 <strong><code>2&times;–3&times;</code></strong>），但省去了脆弱的表格结构丢失与图表信息归零。因此生产级多模态文档平台的黄金策略是<strong>异构路由混合架构</strong>：常规纯文字页走离线高吞吐版面解析（<code>Docling / MinerU</code>，<a class="cross-link" href="#c7">C7</a>）入库（成本低 <code>3&times;</code>），仅对含折线图、工程图纸、多栏扫描件或跨页复杂财务附注的页面触发 VLM 高分视觉通道（配合 <code>SHA-256</code> 页面内容哈希缓存，使团队反复检索同一份财报时视觉 Prefill 命中率冲上 <code>90%+</code>）。</li>',
    '</ul>',
    '<div class="callout callout-info">',
    '  <p class="callout-title">2026-12-29 / 12-30 · vLLM-Omni 三重里程碑（TPU v7x 扩散、482B 音视频 MoE DiT 与全双工工具调用）</p>',
    '  <ul>',
    '    <li><strong>① Cloud TPU v7x 扩散后端（<code>vllm-omni-torchtpu 0.34.0</code>，2026-12-30）</strong>：无需修改模型代码即可在最高 <strong>8&times; TPU v7x（Ironwood）</strong> 上运行 vLLM-Omni 图像/视频扩散工作负载（FLUX、Qwen-Image、Wan 2.1/2.2、LTX-2），底层集成 <strong>Pallas Flash Attention</strong> 与 <strong>TP / CFG / Ulysses / Ring 并行</strong>，把通用多模态扩散服务正式带入 TPU 生态。</li>',
    '    <li><strong>② MAGI-2（482.26B MoE 音视频 DiT）Day-0 支持（2026-12-29）</strong>：针对 16 路由头 &times; 256 专家（Top-8 = 128/4,096 激活；视频路径 26.72B 激活）的超大规模音视频生成架构，vLLM-Omni 组合四项重器——<strong>Ulysses-8 按头分片 MoE</strong>、<strong>FlashInfer NVFP4</strong> 将 8&times;B300 峰值显存从 <strong><code>173.42 &rarr; 89.41 GiB（&minus;48.4%）</code></strong>、块稀疏注意力 <strong>Sol-Attn</strong>（RTX PRO 6000 / RTX 5090 核函数提速 <strong><code>3.55–4.89&times;</code></strong>，RTX PRO 6000 端到端 <strong><code>1.63–1.73&times;</code></strong>）以及 <strong>分布式逐层卸载（DLO，10s 视频片段实现 <code>99.06%</code> 拷贝—计算重叠）</strong>，并同步登陆 <strong>Ascend 950 MindIE-SD</strong>（<code>EagleQBSA</code> + <code>fused_mhmoe</code>）。</li>',
    '    <li><strong>③ MiniCPM-o 5.5 全双工工具调用（2026-12-29）</strong>：引入 <strong><code>OmniAgent-Flow</code> 双槽调度</strong>（有声播报槽 vs 无声 <code>ToolStream</code> 工具槽，45/25-tok 预算），底座基于 <strong>Qwen3.5-35B-A3B（3:1 GDN + GQA）</strong>，每位置 KV 压至仅 <strong><code>20 KiB/pos</code></strong>（720p 1fps 实时视频流每分钟仅占 <strong><code>~89 MiB/min</code></strong> KV！）；流式 Talker 与 <code>Code2Wav</code> 仅需 <strong>13 个语音码</strong>即可起播，并通过 <code>playback.ack</code> 精准闭环控制全双工打断（Barge-in）。</li>',
    '  </ul>',
    '</div>',

    '<h2 id="a8-code-practice">四、实战代码骨架：本地调优、llm-compressor 校准与 vLLM 多模态部署</h2>',
    '<p>下面三标签页提供开箱即用的实战命令与脚本：（1）<code>llama-server</code>、<code>mlx_lm.server</code> 与 <code>Ollama</code> 本地调优命令及显存/带宽速算脚本；（2）使用 <code>llm-compressor</code> 构建多域中文/代码校准集执行 AWQ W4A16 与 FP8 量化（跳过敏感层）的 Python 脚本；（3）生产级 <strong>vLLM 多模态 VLM 服务部署</strong>（含 <code>--limit-mm-per-prompt</code>、像素上限、内容哈希前缀缓存与请求侧视觉 Token 预算校验器）：</p>',

    '<div class="code-tabs" data-code-tabs>',
    '  <div class="code-tablist" role="tablist" aria-label="本地推理调优命令、llm-compressor 量化校准脚本与 vLLM 多模态部署配置">',
    '    <button type="button" role="tab" aria-selected="true">llama-server / MLX / Ollama 调优 (bash)</button>',
    '    <button type="button" role="tab" aria-selected="false">llm-compressor 多域校准量化 (python)</button>',
    '    <button type="button" role="tab" aria-selected="false">vLLM 多模态 VLM 与视觉预算控流 (bash)</button>',
    '  </div>',
    '  <div class="code-tab-panel" role="tabpanel">',
    '    <pre class="code-block" data-title="local_serving_tuning.sh"><code data-lang="bash">#!/usr/bin/env bash\n' +
    '# =========================================================================\n' +
    '# 1. llama.cpp: 先基于多域语料生成 imatrix，再量化为高保真 Q4_K_M / IQ4_XS\n' +
    '# =========================================================================\n' +
    'llama-imatrix -m ./qwen3-14b-bf16.gguf -f ./calib_zh_code_json.txt \\\n' +
    '  -ngl 99 -c 2048 --chunks 128 -o ./qwen3-14b.imatrix\n' +
    '\n' +
    'llama-quantize --imatrix ./qwen3-14b.imatrix \\\n' +
    '  ./qwen3-14b-bf16.gguf ./qwen3-14b-Q4_K_M.gguf Q4_K_M\n' +
    '\n' +
    '# 2. llama-server 消费级 GPU 生产调优启动（RTX 4090 / 5090）\n' +
    '#    -ngl 99 禁止溢到 CPU；-fa on 开 FlashAttention；KV Q8_0 省一半显存\n' +
    'llama-server \\\n' +
    '  -m ./qwen3-14b-Q4_K_M.gguf \\\n' +
    '  --host 0.0.0.0 --port 8080 \\\n' +
    '  -ngl 99 -fa on \\\n' +
    '  -ctk q8_0 -ctv q8_0 \\\n' +
    '  -c 32768 -np 4 --cache-reuse 256 \\\n' +
    '  --metrics  # 暴露 /metrics 供 Prometheus 监控槽位与吞吐\n' +
    '\n' +
    '# 3. Apple Silicon (M4 Max 128GB): MLX 原生统一内存服务（比 Metal 快 15-30%）\n' +
    '# pip install mlx-lm\n' +
    'mlx_lm.server \\\n' +
    '  --model mlx-community/Qwen2.5-72B-Instruct-4bit \\\n' +
    '  --host 127.0.0.1 --port 8081 \\\n' +
    '  --max-tokens 4096 --prompt-cache-bytes 8000000000\n' +
    '\n' +
    '# 4. Ollama 内网服务必配环境变量（防 num_ctx 截断与 KV OOM）\n' +
    'export OLLAMA_FLASH_ATTENTION=1\n' +
    'export OLLAMA_KV_CACHE_TYPE="q8_0"\n' +
    'export OLLAMA_NUM_PARALLEL=4\n' +
    'export OLLAMA_MAX_LOADED_MODELS=2\n' +
    'export OLLAMA_KEEP_ALIVE="30m"\n' +
    '# 启动并在 Modelfile 中固化 PARAMETER num_ctx 16384\n' +
    '\n' +
    '# 5. 一行本地显存与 B=1 吐字速算器（验证是否触碰 CPU 卸载断崖）\n' +
    'python3 - &lt;&lt;\'PY\'\n' +
    'specs = [\n' +
    '    ("RTX 4090 24GB", 24.0, 1008.0),\n' +
    '    ("RTX 5090 32GB", 32.0, 1792.0),\n' +
    '    ("Apple M4 Max 128GB", 128.0, 546.0),\n' +
    ']\n' +
    '# Qwen3-14B Q4_K_M (~9.0 GB) + 16K Q8_0 KV (40L*8kv*128dh*2*1B*16384 = 1.34 GB) + 1.5 GB 缓冲\n' +
    'w_gb, kv_gb, ovh_gb = 9.0, 1.34, 1.5\n' +
    'for name, vram, bw in specs:\n' +
    '    fits = (w_gb + kv_gb + ovh_gb) &lt;= vram\n' +
    '    tps = (bw * 0.78) / (w_gb + kv_gb) if fits else 0.0\n' +
    '    print(f"{name:20s} | fit={str(fits):5s} | est B=1 speed = {tps:5.1f} tok/s")\n' +
    'PY</code></pre>',
    '  </div>',
    '  <div class="code-tab-panel" role="tabpanel" hidden>',
    '    <pre class="code-block" data-title="llm_compressor_quant.py"><code data-lang="python">"""使用 vLLM 官方 llm-compressor 执行防退化多域校准量化 (AWQ W4A16 / FP8 W8A8)"""\n' +
    'from datasets import Dataset\n' +
    'from transformers import AutoModelForCausalLM, AutoTokenizer\n' +
    'from llmcompressor import oneshot\n' +
    'from llmcompressor.modifiers.awq import AWQModifier\n' +
    'from llmcompressor.modifiers.quantization import QuantizationModifier\n' +
    '\n' +
    'MODEL_ID = "Qwen/Qwen3-14B"\n' +
    'MODE = "awq_w4a16"  # 可切换 "fp8_w8a8" (L40S/4090/H100/B200 高并发推荐)\n' +
    'OUT_DIR = f"./quantized/{MODEL_ID.split(\'/\')[-1]}-{MODE}"\n' +
    '\n' +
    'tokenizer = AutoTokenizer.from_pretrained(MODEL_ID)\n' +
    'model = AutoModelForCausalLM.from_pretrained(MODEL_ID, device_map="auto", torch_dtype="auto")\n' +
    '\n' +
    '# 1. 构造多域均衡校准集（关键防退化：覆盖中文 + 代码 + JSON 工具调用 + 真实 Chat Template！）\n' +
    'raw_conversations = [\n' +
    '    [\n' +
    '        {"role": "system", "content": "你是资深 AI Infra 助手，回答精确严谨。"},\n' +
    '        {"role": "user", "content": "解释为什么 KEDA 扩缩容不能绑定 CPU 利用率，并给出 JSON 告警规则。"},\n' +
    '        {"role": "assistant", "content": "{\\"metric\\": \\"vllm:gpu_cache_usage_perc\\", \\"threshold\\": 0.75}"},\n' +
    '    ],\n' +
    '    [\n' +
    '        {"role": "user", "content": "用 Python 写一段异步 SSE 代理，断连时取消上游请求。"},\n' +
    '        {"role": "assistant", "content": "async for line in resp.aiter_lines():\\n    if await req.is_disconnected(): break"},\n' +
    '    ],\n' +
    '    # 生产环境应从脱敏真实日志 + 中文/代码/长文语料混合抽样 512~1024 条（2048~4096 tok/条）\n' +
    ']\n' +
    'calib_texts = [\n' +
    '    tokenizer.apply_chat_template(conv, tokenize=False, add_generation_prompt=False)\n' +
    '    for conv in raw_conversations\n' +
    ']\n' +
    'calib_ds = Dataset.from_dict({"text": calib_texts})\n' +
    '\n' +
    '# 2. 选择量化配方并强制保护敏感层（lm_head / MoE 门控 / VLM 视觉塔绝不做 4-bit！）\n' +
    'PROTECTED_LAYERS = ["lm_head", "re:.*mlp\\\\.gate$", "re:.*visual.*"]\n' +
    '\n' +
    'if MODE == "awq_w4a16":\n' +
    '    recipe = AWQModifier(\n' +
    '        targets="Linear",\n' +
    '        scheme="W4A16",     # vLLM 自动走 Marlin 寄存器零查表反量化核\n' +
    '        ignore=PROTECTED_LAYERS,\n' +
    '    )\n' +
    'else:\n' +
    '    recipe = QuantizationModifier(\n' +
    '        targets="Linear",\n' +
    '        scheme="FP8_DYNAMIC",  # 静态权重 FP8 + 动态逐 Token 激活 FP8，免受离群激活崩溃\n' +
    '        ignore=PROTECTED_LAYERS,\n' +
    '    )\n' +
    '\n' +
    '# 3. 执行一次性校准量化并保存为压缩 Safetensors（vLLM / SGLang 零转换直接加载）\n' +
    'oneshot(\n' +
    '    model=model,\n' +
    '    dataset=calib_ds,\n' +
    '    recipe=recipe,\n' +
    '    max_seq_length=2048,\n' +
    '    num_calibration_samples=len(calib_ds),\n' +
    ')\n' +
    'model.save_pretrained(OUT_DIR, save_compressed=True)\n' +
    'tokenizer.save_pretrained(OUT_DIR)\n' +
    'print(f"[DONE] Saved production quantized checkpoint -&gt; {OUT_DIR}")</code></pre>',
    '  </div>',
    '  <div class="code-tab-panel" role="tabpanel" hidden>',
    '    <pre class="code-block" data-title="vllm_vlm_serving.sh"><code data-lang="bash">#!/usr/bin/env bash\n' +
    'set -euo pipefail\n' +
    '\n' +
    '# =========================================================================\n' +
    '# 生产级 vLLM 多模态 VLM 服务部署（视觉像素硬上限 + 图像哈希前缀缓存）\n' +
    '# =========================================================================\n' +
    'vllm serve Qwen/Qwen2.5-VL-32B-Instruct-AWQ \\\n' +
    '  --host 0.0.0.0 --port 8000 \\\n' +
    '  --tensor-parallel-size 2 \\\n' +
    '  --quantization awq_marlin \\\n' +
    '  --kv-cache-dtype fp8 \\\n' +
    '  --gpu-memory-utilization 0.86 \\\n' +
    '  --max-model-len 32768 \\\n' +
    '  --enable-prefix-caching \\\n' +
    '  --enable-chunked-prefill \\\n' +
    '  --limit-mm-per-prompt \'{"image": 4, "video": 1}\' \\\n' +
    '  --mm-processor-kwargs \'{"min_pixels": 200704, "max_pixels": 1003520, "fps": 1.0}\' \\\n' +
    '  --mm-processor-cache-gb 8 \\\n' +
    '  --allowed-local-media-path /data/sanitized_media\n' +
    '\n' +
    '# 关键参数说明：\n' +
    '# - max_pixels=1003520 (=1280*28*28): 单张 4K 截图视觉 Token 硬顶锁死在 1,280（省 8.4x KV）\n' +
    '# - kv-cache-dtype=fp8: 视觉+文本 KV 显存减半，并发能力翻倍\n' +
    '# - gpu-memory-utilization=0.86: 为 ViT 双向注意力瞬时激活留足安全垫\n' +
    '# - mm-processor-cache-gb=8: 防止主机 RAM 多模态缓存无限膨胀触发 OOMKilled\n' +
    '# - enable-prefix-caching: 结合固定图像内容字节顺序，多轮追问同一截图直接跳过 ViT+Prefill！\n' +
    '\n' +
    '# =========================================================================\n' +
    '# 网关前置视觉 Token 预算拦截器（拒绝超预算媒体，保护同池文本 SLO）\n' +
    '# =========================================================================\n' +
    'python3 - &lt;&lt;\'PY\'\n' +
    'import math\n' +
    '\n' +
    'def estimate_visual_tokens(width: int, height: int, max_pixels: int = 1280 * 28 * 28,\n' +
    '                           patch_stride: int = 28) -&gt; int:\n' +
    '    pixels = width * height\n' +
    '    if pixels &gt; max_pixels:\n' +
    '        scale = math.sqrt(max_pixels / pixels)\n' +
    '        width, height = int(width * scale), int(height * scale)\n' +
    '    return math.ceil(width / patch_stride) * math.ceil(height / patch_stride)\n' +
    '\n' +
    'def check_request_kv_budget(images, video_sec=0, fps=1.0, text_toks=512,\n' +
    '                            kv_bytes_per_tok=163_840, max_kv_gb=2.0):\n' +
    '    vis_toks = sum(estimate_visual_tokens(w, h) for w, h in images)\n' +
    '    if video_sec &gt; 0:\n' +
    '        # M_t=2 时间合并，每帧组按 512 视觉 Token 预算\n' +
    '        vis_toks += math.ceil((video_sec * fps) / 2.0) * 512\n' +
    '    total_toks = text_toks + vis_toks\n' +
    '    kv_gb = (total_toks * kv_bytes_per_tok) / 1e9\n' +
    '    return {"vis_toks": vis_toks, "total_toks": total_toks, "kv_gb": round(kv_gb, 3), "allow": kv_gb &lt;= max_kv_gb}\n' +
    '\n' +
    'print("2x 4K screenshots:", check_request_kv_budget([(3840, 2160), (3840, 2160)]))\n' +
    'print("30s 1fps video:   ", check_request_kv_budget([], video_sec=30, fps=1.0))\n' +
    'print("60s 2fps video:   ", check_request_kv_budget([], video_sec=60, fps=2.0))\n' +
    'PY</code></pre>',
    '  </div>',
    '</div>',
    '<div class="callout callout-info">',
    '  <p class="callout-title">三段实战脚本上线前的三项验收核对清单</p>',
    '  <ul>',
    '    <li><strong>本地运行时验收（标签页 1）</strong>：启动 <code>llama-server</code> 后务必核查日志中 <code>offloaded N/N layers to GPU</code> 是否全部落卡且 <code>kv_buffer</code> 已切换至 <code>q8_0</code>；在 Mac 上跑 <code>mlx_lm.server</code> 时同步观测 <code>Activity Monitor</code> 内存压力条，确保统一内存占用不超过物理上限的 <code>75–80%</code>（macOS 默认给 GPU 金属缓冲区留出约 <code>75%</code> 硬上限，超限会触发系统级交换抖动）。</li>',
    '    <li><strong>量化校准产物验收（标签页 2）</strong>：<code>llm-compressor</code> 保存的压缩权重自带 <code>quantization_config</code>，部署进 vLLM 时务必核查日志确认命中 <strong><code>MarlinLinearKernel</code></strong>（AWQ W4A16）或 <strong><code>Fp8LinearKernel</code></strong>（SM89+）；若日志出现 <code>falling back to naive dequant</code>，说明卡型架构与量化方案错配，需立刻停发排查。</li>',
    '    <li><strong>多模态服务验收（标签页 3）</strong>：上线前构造一条 4K 截图多轮追问用例，第 1 轮记录冷 TTFT 与视觉 Token 数，第 2 轮复用同一字节流核查 <code>vllm:prefix_cache_hits_total</code> 是否精准加一且 TTFT 跌至 <code>&lt;100 ms</code>；再构造超限多图请求验证 <code>--limit-mm-per-prompt</code> 能否秒返回 HTTP <code>400</code> 而非把 GPU 打成 OOM。</li>',
    '  </ul>',
    '</div>',

    '<details class="optional-deep deep-runbook">',
    '  <summary>实战调优经验：把 VLM max_pixels 从无上限压到 1.0 MP（1,280 tok）后，OCR 与 GUI 定位质量损失多少？</summary>',
    '  <div class="optional-deep-body">',
    '    <p>在真实生产压测与业务回放中，把 <code>max_pixels</code> 从无上限（4K 图 <code>10,764</code> Token）收紧到 <code>1,003,520</code>（<code>1,280 &times; 28 &times; 28</code>，约 100 万像素，对应 <code>1,280</code> 视觉 Token），单张图 KV 显存立刻缩减 <strong><code>8.4&times;</code></strong>、Prefill TTFT 缩减 <strong><code>5&times;–7&times;</code></strong>，而通用自然图像理解与标准网页截图问答几乎零精度损失（<code>&lt;0.5%</code>）。唯一需要更高预算的场景是<strong>极密集 A4 双栏扫描件 OCR 或高分屏极小像素坐标点击（GUI Grounding）</strong>：对此最佳工程实践并非全站放开上限，而是在路由层做<strong>双档像素分级</strong>——常规对话走 <code>max_pixels = 1,003,520</code>（<code>1,280 tok</code>），仅对显式声明 <code>detail: "high"</code> 或 OCR 专用端点放宽至 <code>2,007,040</code>（<code>2,560 tok</code>）并单独计费核算容量。</p>',
    '  </div>',
    '</details>',

    '<h2 id="a8-runbook-pitfalls">五、排障 Runbook、高频陷阱、速查表、思考题与参考文献</h2>',
    '<h3 id="a8-runbook">1. 本地部署、量化与多模态推理应急排障 Runbook</h3>',
    '<div class="runbook-box">',
    '  <p class="runbook-title">ON-CALL RUNBOOK · 本地部署、量化退化与多模态 VLM 故障分诊矩阵</p>',
    '  <div class="data-table-wrap">',
    '    <table class="data-table runbook-table">',
    '      <thead>',
    '        <tr><th scope="col">线上 / 本地症状</th><th scope="col">第一定位信号</th><th scope="col">底层根因</th><th scope="col">止损与根治动作</th></tr>',
    '      </thead>',
    '      <tbody>',
    '        <tr><td><strong>RTX 4090/5090 本地生成突降至 5–12 tok/s</strong></td><td><code>llama-server</code> 日志显示 <code>offloaded 32/40 layers to GPU</code>，CPU 满载</td><td>部分模型层溢出至双通道 DDR5（带宽比 GDDR 慢 <code>12–17&times;</code>）</td><td>开启 <code>-fa on -ctk q8_0 -ctv q8_0</code> 或换用 <code>Q4_K_M / IQ4_XS</code>，确保 <code>-ngl 99</code> 100% 驻留显存</td></tr>',
    '        <tr><td><strong>自量化 AWQ 上线后中文乱码 / JSON 缺括号</strong></td><td>对比 BF16 基线 KL 散度 <code>&gt;0.1</code>，工具调用合法率暴跌</td><td>仅用英文 WikiText-2 短句校准，或误对 <code>lm_head</code>/MoE 门控做了 4-bit</td><td>改用 <code>llm-compressor</code> 多域 512+ 样本（中文+代码+Chat Template）重校，并 <code>ignore</code> 敏感层</td></tr>',
    '        <tr><td><strong>A100 上换用 FP8 模型反而比 BF16 更慢</strong></td><td><code>ncu</code> 显示大量软件反量化核且吞吐低于预期</td><td>Ampere SM80 缺乏原生 FP8 Tensor Core，被迫走软件转换路径</td><td>A100/RTX 3090 切回 <strong>AWQ W4A16 Marlin</strong>；FP8 W8A8 仅部署于 Ada(L40S/4090)/Hopper/Blackwell</td></tr>',
    '        <tr><td><strong>接入 4K 截图/视频后 VLM 突发 OOM 与 TTFT 飙升 4&times;</strong></td><td>单请求视觉 Token 达 <code>8K–10K+</code>，日志现 ViT 激活尖峰或主进程卡顿</td><td>未限制 <code>max_pixels / fps</code>，且 CPU 同步解码阻塞事件循环</td><td>硬限 <code>--limit-mm-per-prompt</code> 与 <code>max_pixels</code>，开启 FP8 KV + 图像哈希缓存，拆离 CPU 解码与 E 池</td></tr>',
    '        <tr><td><strong>Ollama 多轮对话离奇失忆，丢掉前几轮指令</strong></td><td>检查 <code>/api/show</code> 或日志发现上下文实际被截断在 <code>2,048 / 4,096</code></td><td>Ollama 默认 <code>num_ctx</code> 过小静默截断，且未显式覆盖</td><td>在 <code>Modelfile</code> 或请求参数固化 <code>num_ctx</code>，同步设 <code>OLLAMA_FLASH_ATTENTION=1</code> 与 <code>q8_0</code> KV</td></tr>',
    '      </tbody>',
    '    </table>',
    '  </div>',
    '</div>',

    '<h3 id="a8-pitfalls">2. 本地部署、量化与多模态推理五大高频误区</h3>',
    '<div class="pitfall-box">',
    '  <p class="callout-title">量化选型与多模态服务五大定量陷阱</p>',
    '  <ul>',
    '    <li><strong>误区 1：“线上直接用 HuggingFace <code>load_in_4bit=True</code>（bitsandbytes NF4）最省事，免去量化校准。”</strong> 证伪：<code>bitsandbytes NF4</code> 是面向 QLoRA 训练设计的权衡实现，反量化核缺乏 Marlin 级寄存器融合优化，线上解码速度比 <strong>AWQ W4A16 Marlin</strong> 慢 <code>2&times;–3&times;</code>，且难以支持高并发 PagedAttention 连续批处理，绝不应用于生产服务。</li>',
    '    <li><strong>误区 2：“4-bit 量化体积比 FP8 小一半，所以任何并发下 AWQ 都比 FP8 快。”</strong> 证伪：该结论仅在低并发带宽受限区（<code>B &le; 32</code>）成立；在 Ada/Hopper/Blackwell 高并发算力区，FP8 拥有双倍原生 Tensor Core 算力且零软件解包税，总吞吐可反超 W4A16 <strong><code>1.7&times;–2.1&times;</code></strong>。</li>',
    '    <li><strong>误区 3：“RTX 4090 只有 24 GB 显存没关系，靠 <code>llama.cpp</code> 卸载一半层到 64 GB DDR5 照样能流畅跑 70B。”</strong> 证伪：双通道 DDR5 带宽（<code>~80 GB/s</code>）不到 RTX 4090（<code>1,008 GB/s</code>）的 <code>1/12</code>，50% 层卸载的 70B Q4_K_M 单步耗时近 <code>300 ms</code>（仅 <strong><code>~3.4 tok/s</code></strong>），远低于人类阅读舒适底线；桌面跑 70B 应选大统一内存工作站（如 M4 Max 128 GB）或双卡 4090/单卡 L40S。</li>',
    '    <li><strong>误区 4：“量化精度验收只要 WikiText-2 困惑度涨幅小于 0.1 就万无一失。”</strong> 证伪：英文维基百科 PPL 对代码语法、中文长程推理与 JSON 工具调用几乎完全脱敏；缺乏多域校准集与 KL/业务回归门禁，上线极易出现静默格式崩坏。</li>',
    '    <li><strong>误区 5：“多模态服务直接复用文本服务的并发上限配置就行，不就是多传了一张图片吗？”</strong> 证伪：一张未限像素的 4K 截图可膨胀为 <code>10,764</code> 个视觉 Token（30 秒视频 <code>7,680+</code> Token），单请求就能吃掉 <code>2.7–3.5 GB</code> KV Cache 并叠加数百毫秒解码/ViT 抖动，不配像素硬上限与 E-P-D 隔离必将引发 OOM 与队头阻塞雪崩。</li>',
    '  </ul>',
    '</div>',

    '<h2 id="a8-wrapup">六、本章速查、小结、思考题与参考文献</h2>',
    '<h3 id="a8-cheatsheet">1. 本地部署、量化选型与多模态架构速查表</h3>',
    '<div class="cheatsheet-box">',
    '  <div class="data-table-wrap">',
    '    <table class="cheatsheet-table">',
    '      <thead>',
    '        <tr><th scope="col">核心维度</th><th scope="col">首选方案 / 工具链</th><th scope="col" class="num">关键定量锚点</th><th scope="col">核心工程铁律</th></tr>',
    '      </thead>',
    '      <tbody>',
    '        <tr><td><strong>本地与跨平台运行时</strong></td><td><code>llama.cpp</code> (12.30) / <code>Ollama v0.40.26</code> / <strong><code>MLX v0.33.0</code></strong></td><td class="num">4090 14B <code>~85 t/s</code><br>5090 32B <code>~68 t/s</code></td><td>MLX 已支持 <strong>CUDA + Metal M5 NAX NVFP4 + <code>jaccl</code></strong>；Ollama 增磁盘分页与 Win/Linux MLX</td></tr>',
    '        <tr><td><strong>统一内存经济学</strong></td><td>Apple M4/M5 Max (128–512 GB) + MLX / <code>llama.cpp</code></td><td class="num">70B 4b <code>~10 t/s</code><br>较 Metal 快 <code>15–30%</code></td><td>大统一内存专克 70B、稀疏 MoE 与本地 <code>DeepSeek-V4.1-Flash</code>（512 GB Mac）</td></tr>',
    '        <tr><td><strong>生产量化选型</strong></td><td><code>llm-compressor</code>: FP8 W8A8 vs AWQ Marlin</td><td class="num">低并发/A100 选 AWQ<br>SM89+ 高并发选 FP8</td><td>512+ 多域校准；保护 <code>lm_head</code>/门控/视觉塔；禁 BnB</td></tr>',
    '        <tr><td><strong>多模态预算控制</strong></td><td>vLLM VLM + <code>max_pixels</code> + <code>limit-mm</code> + PyNvVideoCodec 3.0</td><td class="num">4K <code>10.8K &rarr; 1.28K</code> tok<br>30s 视频 <code>~7.68K</code> tok</td><td>像素硬限省 <code>8.4&times;</code> KV；独立进程/NVDEC 解码防卡顿</td></tr>',
    '        <tr><td><strong>E-P-D 与 vLLM-Omni</strong></td><td>E-P-D + <code>vllm-omni-torchtpu</code> + MAGI-2 + MiniCPM-o 5.5</td><td class="num">MAGI-2 NVFP4 <code>&minus;48.4%</code><br>MiniCPM-o <code>20 KiB/pos</code></td><td>TPU v7x 扩散、Sol-Attn <code>3.55–4.89&times;</code>、DLO <code>99.06%</code> 与全双工 <code>OmniAgent-Flow</code></td></tr>',
    '      </tbody>',
    '    </table>',
    '  </div>',
    '</div>',

    '<div class="chapter-summary">',
    '  <h3 id="a8-summary">2. 本章小结</h3>',
    '  <ul>',
    '    <li>本地与边缘部署遵循纯粹的显存带宽经济学：<code>TPS &approx; &beta;_eff / (M_w + M_kv)</code>。宁可借助 <code>llama.cpp</code>（CUDA 13.5 / ROCm 10.0 / Hexagon NPU / NVFP4）、<code>Ollama v0.40.26</code>（MLX 磁盘分页 + Linux/Windows MLX + <code>--ask</code>）或跨平台 <strong><code>Apple MLX v0.33.0</code>（CUDA 后端 + Metal M5 NAX NVFP4 + <code>jaccl</code> RDMA）</strong> 将模型 100% 装进显存/统一内存，也绝不让 20% 模型层溢出到 DDR5 触发性能断崖。</li>',
    '    <li>中小团队量化选型必须同时看芯片架构与并发区：本地单机选 <code>GGUF+imatrix</code> / <code>MLX 4-bit</code>，Ampere 与低中并发生产选 <strong>AWQ W4A16 Marlin</strong>，Ada/Hopper/Blackwell 中高并发生产选 <strong>FP8 W8A8 / NVFP4</strong>，并严守多域校准集、跳过敏感层与 KL/业务回归双门禁（严禁将 <code>bitsandbytes NF4</code> 搬上在线服务）。</li>',
    '    <li>多模态与全双工推理的护城河正全面升级：以异步隔离解码 + <code>max_pixels</code> 锁死视觉 Token 爆炸、用 <strong>E-P-D 三阶段分离</strong>与图像 <code>SHA-256</code> 前缀缓存消除 ViT 队头阻塞，并结合 <strong>vLLM-Omni 2026-12-29/30 三重里程碑</strong>（8&times;TPU v7x 扩散、MAGI-2 482B MoE 音视频 DiT NVFP4/Sol-Attn/DLO、MiniCPM-o 5.5 <code>OmniAgent-Flow</code> 全双工工具调用）将多模态基础设施推向全模态生产化。至此，Track A 全部 8 章（A1–A8）打通了从单硅片微架构、单机消费卡、K8s 生产平台到万卡集群运维的完整 AI Infra 进阶谱系！</li>',
    '  </ul>',
    '</div>',

    '<h3 id="a8-questions">3. 思考题</h3>',
    '<div class="thought-questions">',
    '  <ol>',
    '    <li><span class="badge-diff">★☆☆</span> 你手头有一张 <strong>RTX 5090（32 GB GDDR7，标称带宽 <code>1,792 GB/s</code>，持续有效率取 <code>0.78</code>）</strong>，计划本地部署 <code>Qwen2.5-32B</code> 的 <code>Q4_K_M</code>（权重 <code>19.8 GB</code>，16K 上下文 Q8_0 KV 约 <code>1.2 GB</code>，框架缓冲 <code>1.5 GB</code>）。它能否完整装入显存？单用户 <code>B=1</code> 理论生成速度约为多少 <code>tok/s</code>？如果改用 <code>Q8_0</code>（权重 <code>34.8 GB</code>）迫使 30% 层卸载到 <code>80 GB/s</code> DDR5，速度会暴跌到多少？',
    '      <details><summary>展开参考思路</summary><p>① <strong>Q4_K_M 全显存方案</strong>：总占显存 <code>19.8 + 1.2 + 1.5 = 22.5 GB &le; 32 GB</code>，轻松全层驻留！有效带宽 <code>1,792 &times; 0.78 = 1,397.8 GB/s</code>，每步读约 <code>21.0 GB</code>（权重 + 活跃 KV），生成速率约 <code>1,397.8 / 21.0 =</code> <strong><code>~66.6 tok/s</code></strong>，极为丝滑。② <strong>Q8_0 混合卸载方案</strong>：30% 权重（<code>10.44 GB</code>）落入 DDR5，CPU 段单步耗时 <code>10.44 / 80 = 130.5 ms</code>；70% 权重（<code>24.36 GB</code>）在 GPU 耗时 <code>24.36 / 1,397.8 = 17.4 ms</code>；总耗时 <code>147.9 ms</code>，吐字暴跌至仅 <strong><code>~6.8 tok/s</code>（骤降 <code>9.8&times;</code>！）</strong>。可见绝不能为追求 Q8_0 微小质量增益而跨过 CPU 卸载悬崖。</p></details>',
    '    </li>',
    '    <li><span class="badge-diff">★★☆</span> 某创业公司拥有两批存量 GPU：A 批是 <code>4 &times; A100 80GB</code>，B 批是 <code>4 &times; L40S 48GB</code>。团队希望上线一套 <code>Qwen3-14B</code> 高并发客服与代码补全 API（单副本目标并发 <code>B = 48–64</code>），以及一套 <code>Llama-3 70B</code> 低并发专家问答（<code>B = 4–8</code>）。请分别为两套业务匹配最合理的卡型与量化格式（FP8 W8A8 vs AWQ W4A16 Marlin），并解释物理原因。',
    '      <details><summary>展开参考思路</summary><p>最佳错位配对：(1) <strong>14B 高并发服务 &rarr; L40S + FP8 W8A8</strong>：14B FP8 权重仅 ~<code>14.8 GB</code>，单张 48 GB L40S 留出 <code>~30 GB</code> 充裕 KV 池轻松跑高并发；且 L40S（Ada SM89）拥有 <code>733 TFLOPS</code> 原生 FP8 Tensor Core 算力（高达 A100 BF16 <code>312 T</code> 的 <code>2.35&times;</code>！），在 <code>B = 48–64</code> 算力受限区完胜 AWQ W4A16。(2) <strong>70B 低并发服务 &rarr; A100 80GB + AWQ W4A16 Marlin</strong>：A100（Ampere SM80）没有原生 FP8 核，但拥有高达 <code>2,039 GB/s</code> 的 HBM2e 带宽（L40S <code>864 GB/s</code> 的 <code>2.36&times;</code>）与 <code>80 GB</code> 单卡容量；用 AWQ W4A16（<code>~39.6 GB</code>）可单卡直接装下 70B + 35 GB 宽裕 KV 池，免去跨卡 TP 通信并在 <code>B = 4–8</code> 带宽受限区跑出近 <code>2.4&times;</code> 于 L40S 的极速单用户吐字！</p></details>',
    '    </li>',
    '    <li><span class="badge-diff">★★☆</span> 一个多轮 GUI 操作 Agent 每次用户交互都会附带同一张 <code>1920&times;1080</code> 屏幕截图并连续发起 6 轮定位与校验追问。某工程师为了“节省带宽”在客户端每次上传前都把截图重新做了不同压缩质量的 JPEG 编码并加上了随机水印时间戳，结果发现服务端开启了 <code>--enable-prefix-caching</code> 却始终 0% 命中！请诊断根因并给出修复方案。',
    '      <details><summary>展开参考思路</summary><p>根因在于 vLLM/SGLang 的多模态前缀缓存依赖<strong>原始媒体字节流的加密内容哈希（<code>SHA-256</code>）与前缀 Token 序列的完全逐字节一致</strong>。客户端每轮重新 JPEG 编码或叠加动态时间戳水印，会导致哪怕视觉内容一模一样，文件字节流与 SHA-256 哈希每轮全部剧变，直接把前缀命中率砸到 <code>0%</code>，迫使服务端连续 6 轮重复执行 CPU 解码 + ViT 前向 + 全量视觉 Prefill！修复方案：(1) 对同一张截图由服务端/客户端上传一次至对象存储生成不可变 <code>image_hash_id</code> 或保持原始字节原封不动复用；(2) 将动态时间戳与当前轮次指令严格放在图像占位符<strong>之后</strong>的尾部文本消息中，确保 <code>[System Prompt + Immutable Image Bytes]</code> 构成 100% 稳定的共享前缀，瞬间激活 <code>&gt;80%</code> 跨轮缓存命中。</p></details>',
    '    </li>',
    '    <li><span class="badge-diff">★★★</span> 你的多模态平台每天处理大量“纯文本对话（70%）+ 多图/30秒视频理解（30%）”混合流量，目前全部混部在 <code>8 &times; H200</code> 节点上，一到视频高峰期纯文本用户的 P99 ITL 就从 <code>30 ms</code> 飙到 <code>180 ms</code>。请基于 <strong>E-P-D 三阶段分离</strong>设计改造方案，并定量计算单张 <code>1,280</code> Token 图像从 E 池发往 P 池的视觉 Embedding 传输带宽与延迟成本。',
    '      <details><summary>展开参考思路</summary><p>改造方案：(1) <strong>拆出独立 E 池</strong>：采购高核 CPU（或 NVDEC）+ 2–4 张廉价 <code>L40S</code> 专职运行媒体解码 + 共享微批 ViT/SigLIP + <code>2&times;2</code> Spatial Merger，将原本阻塞 H200 的 CPU 解码与长达 <code>200–500 ms</code> 的多帧 ViT 突发计算彻底移出主干 GPU；(2) <strong>接入层双门禁</strong>：强制限制 <code>max_pixels = 1,003,520</code>（单图 <code>1,280 tok</code>）与视频 <code>fps = 1.0</code>，同时按媒体内容 SHA-256 查表命中多轮前缀缓存直接跳过 E 池；(3) <strong>传输成本精算</strong>：对 72B VLM（<code>d_model = 8,192</code>, BF16），单张 <code>1,280</code> Token 图像的 <code>E_vis</code> 体积仅 <code>1,280 &times; 8,192 &times; 2 B =</code> <strong><code>20.97 MB</code></strong>（仅为同图 BF16 KV <code>419.4 MB</code> 的 <code>1/20</code>），在普通 100 Gbps 以太网（有效 <code>10 GB/s</code>）上传输仅耗时 <strong><code>2.10 ms</code></strong>；哪怕 30s 视频（<code>7,680</code> Token）体积 <code>125.8 MB</code> 传输也仅 <code>12.6 ms</code>，彻底根除 ViT 对 H200 池纯文本 Decode ITL 的撕裂，并降低整体集群 GPU 采购成本。</p></details>',
    '    </li>',
    '  </ol>',
    '</div>',

    '<h3 id="a8-refs">4. 参考文献</h3>',
    '<ol class="ref-list">',
    '  <li><span class="ref-venue">Open Source · Dec 30, 2026</span> <strong>Georgi Gerganov et al.</strong> <em>llama.cpp (CUDA 13.5, ROCm 10.0, Android Snapdragon Hexagon NPU &amp; NVFP4), GGUF K-Quants &amp; imatrix</em>. <a href="https://github.com/ggml-org/llama.cpp/releases" target="_blank" rel="noopener noreferrer">llama.cpp Releases</a></li>',
    '  <li><span class="ref-venue">Apple ML Research · Dec 17, 2026</span> <strong>Awni Hannun et al.</strong> <em>MLX <code>v0.33.0</code> (CUDA Backend, Metal M5 NAX NVFP4, <code>jaccl</code> RDMA &amp; mlx-lm Serving)</em>. <a href="https://github.com/ml-explore/mlx/releases" target="_blank" rel="noopener noreferrer">MLX v0.33.0 Releases</a> · <a href="https://github.com/ml-explore/mlx-lm" target="_blank" rel="noopener noreferrer">mlx-lm</a></li>',
    '  <li><span class="ref-venue">Open Source · Dec 2026</span> <strong>Ollama <code>v0.40.22–v0.40.26</code></strong>. <em>MLX Conversation Paging to Disk, Linux/Windows amd64 MLX Builds &amp; <code>--ask</code> Local Decision Models</em>. <a href="https://github.com/ollama/ollama/releases" target="_blank" rel="noopener noreferrer">Ollama Releases</a></li>',
    '  <li><span class="ref-venue">vLLM-Omni · Dec 29–30, 2026</span> <strong>vLLM-Omni Team</strong>. <em>Cloud TPU v7x Diffusion Backend (<code>vllm-omni-torchtpu 0.34.0</code>)</em> (<a href="https://vllm.ai/blog/2026-12-30-vllm-omni-torchtpu" target="_blank" rel="noopener noreferrer">Dec 30</a>) · <em>MAGI-2 (482.26B MoE Audio-Video DiT) Day-0: FlashInfer NVFP4, Sol-Attn &amp; DLO</em> (<a href="https://vllm.ai/blog/2026-12-29-magi2-day0" target="_blank" rel="noopener noreferrer">Dec 29</a>) · <em>Full-Duplex Tool Calling with MiniCPM-o 5.5 (<code>OmniAgent-Flow</code>)</em> (<a href="https://vllm.ai/blog/2026-12-29-minicpm-o-5-5" target="_blank" rel="noopener noreferrer">Dec 29</a>).</li>',
    '  <li><span class="ref-venue">MLSys 2024 Best Paper</span> <strong>Ji Lin et al.</strong> <em>AWQ: Activation-aware Weight Quantization for LLM Compression and Acceleration</em>. <a href="https://arxiv.org/abs/2306.00978" target="_blank" rel="noopener noreferrer">arXiv:2306.00978</a></li>',
    '  <li><span class="ref-venue">ICLR 2023</span> <strong>Elias Frantar et al.</strong> <em>GPTQ: Accurate Post-Training Quantization for Generative Pre-trained Transformers</em>. <a href="https://arxiv.org/abs/2210.17323" target="_blank" rel="noopener noreferrer">arXiv:2210.17323</a></li>',
    '  <li><span class="ref-venue">IST Austria / vLLM</span> <strong>Elias Frantar et al.</strong> <em>MARLIN: Mixed-Precision Auto-Regressive Parallel Inference on GPUs (Near-Ideal 4x W4A16 Kernel)</em>. <a href="https://arxiv.org/abs/2408.11743" target="_blank" rel="noopener noreferrer">arXiv:2408.11743</a></li>',
    '  <li><span class="ref-venue">vLLM Project</span> <strong>LLM Compressor (vLLM Official Quantization Toolkit)</strong>. <em>Unified Calibration &amp; Compression for FP8, AWQ, GPTQ &amp; NVFP4</em>. <a href="https://github.com/vllm-project/llm-compressor" target="_blank" rel="noopener noreferrer">github.com/vllm-project/llm-compressor</a></li>',
    '  <li><span class="ref-venue">arXiv Feb 2025</span> <strong>Qwen Team</strong>. <em>Qwen2.5-VL Technical Report</em>（原生动态分辨率 NaViT、<code>2&times;2</code> 空间合并与动态帧率视频 M-RoPE 视觉 Token 建模）. <a href="https://arxiv.org/abs/2502.13923" target="_blank" rel="noopener noreferrer">arXiv:2502.13923</a></li>',
    '  <li><span class="ref-venue">vLLM Multimodal 2025–2026</span> <strong>vLLM Team</strong>. <em>Multimodal Serving Architecture, Content-Hash Prefix Caching &amp; Encoder-Prefill-Decode (E-P-D) Disaggregation</em>. <a href="https://docs.vllm.ai/en/latest/features/multimodal_inputs/" target="_blank" rel="noopener noreferrer">vLLM Multimodal Docs</a></li>',
    '  <li><span class="ref-venue">Open Source</span> <strong>turboderp</strong>. <em>ExLlamaV2 (EXL2) Variable-Bitrate Quantization &amp; Fast Consumer-GPU Kernels</em>. <a href="https://github.com/turboderp-org/exllamav2" target="_blank" rel="noopener noreferrer">github.com/turboderp-org/exllamav2</a></li>',
    '</ol>'
  ].join('\n');

  guide.registerChapters([
    {
      id: 'a7',
      track: 'infra',
      code: 'A7',
      title: '生产推理平台工程：K8s GPU 编排、API 网关、冷启动与压测',
      subtitle: 'Production Serving Platform: K8s GPU Orchestration, AI Gateways, Cold Start & Load Testing',
      difficulty: 2,
      readMinutes: 26,
      roles: ['后端 / 全栈转大模型', 'AI Infra / 系统工程师', 'Agent 系统工程师'],
      prerequisites: [
        { label: 'F3 · GPU 与单卡起步', href: '#f3' },
        { label: 'A3 · 推理引擎内核', href: '#a3' }
      ],
      keyTakeaways: [
        'K8s GPU 生产编排需夯实 GPU Operator、/dev/shm ≥ 16Gi、单 NUMA 拓扑对齐，按隔离诉求在 MIG / MPS / K8s DRA 间取舍，并用 LeaderWorkerSet (LWS) 原子编排多机副本组',
        'GAIE v1.6 聚焦核心 InferencePool 规范与 lwepp 一致性测试，全功能 EPP / BBR / Latency Predictor 迁入 llm-d v1.1.0（DisaggregatedSet、防 Pod 故障级联过载 33.8%→91.5%、无状态 Coordinator 与 10% OTel 追踪预算），配合 KEDA KV 水位/排队深度彻底替代失效的 CPU/GPU Util HPA',
        '借助预拉瘦身镜像、vLLM v0.36.0 runai_streamer 直达 GPU / Fast Start / modelexpress P2P 分发、持久化编译缓存及原生 CRIU (/checkpoint/*) / Sleep Mode v2，可将 70B 副本冷启动从 7 分钟压进秒级',
        'LLM API 网关必须强制零缓冲 SSE（X-Accel-Buffering: no）、客户端断连秒触发上游取消、两阶段 TPM 令牌桶预扣结算与熔断降级，并以开环 Poisson + ShareGPT 压测锁定 0.75×λ_max_slo 容量红线及 GPU TEE 2–7% 开销边界'
      ],
      html: a7Html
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
      prerequisites: [
        { label: 'F3 · GPU 与浮点精度', href: '#f3' },
        { label: 'A1 · 硬件屋顶线', href: '#a1' },
        { label: 'A3 · 推理引擎内核', href: '#a3' }
      ],
      keyTakeaways: [
        '本地单用户生成速率严格受显存/统一内存带宽支配：用 llama.cpp（CUDA 13.5 / ROCm 10.0 / Hexagon NPU / NVFP4）、Ollama v0.40.26（MLX 磁盘分页 + Linux/Win MLX）或跨平台 Apple MLX v0.33.0（CUDA + Metal M5 NAX NVFP4 + jaccl）全量装入显存/统一内存，绝不触发 DDR5 卸载断崖',
        '中小团队量化选型遵循芯片架构×并发度矩阵：本地单机选 GGUF/MLX，Ampere(A100) 与低中并发选 AWQ W4A16 Marlin，Ada(L40S/4090)/Hopper/Blackwell 高并发选 FP8 W8A8，严禁生产上线 bitsandbytes NF4',
        '使用 llm-compressor 量化微调模型必须以 512+ 多域样本（中文+代码+Chat Template+JSON）校准、跳过 lm_head/MoE 门控/视觉塔并以 KL 散度与业务回归双门禁验收',
        '多模态与全双工服务需隔离解码、以 max_pixels 锁死视觉 Token 爆炸、用 E-P-D 与图像 SHA-256 前缀缓存消除队头阻塞，并跟进 vLLM-Omni 2026-12-29/30 三重里程碑（8×TPU v7x 扩散、MAGI-2 482B NVFP4/Sol-Attn/DLO 与 MiniCPM-o 5.5 全双工工具调用）'
      ],
      html: a8Html
    }
  ]);
})(typeof window !== 'undefined' ? window : globalThis);
