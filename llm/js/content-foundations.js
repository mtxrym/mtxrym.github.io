/* ==========================================================================
   LLM Engineering Guide — Track 0 (Foundations) Chapters: F1, F2, F3
   Registers 'f1', 'f2', 'f3' on window.LLMGuide
   ========================================================================== */
(function (global) {
  'use strict';

  var guide = global.LLMGuide;
  if (!guide || typeof guide.registerChapters !== 'function') return;

  /* ------------------------------------------------------------------------
     Chapter F1: 从文本到 Token：BPE 分词、词表工程、Chat Template 与解码采样
     (Text to Tokens: BPE Tokenization, Vocabulary Engineering, Chat Templates & Sampling)
     ------------------------------------------------------------------------ */
  var f1Html = [
    '<div class="reading-guide">',
    '  <p class="reading-guide-title">阅读指引 · 本章定位与前置知识</p>',
    '  <ul>',
    '    <li><strong>适用角色</strong>：全体准备进入大模型工程的开发者（后端 / 全栈 / 客户端 / 数据 / 系统工程师 0&rarr;1 第一课）。</li>',
    '    <li><strong>前置知识</strong>：只需具备任意编程语言（Python / Go / TypeScript / C++）经验与基础概率（条件概率、归一化）常识，<strong>不需要</strong> GPU 或深度学习基础。</li>',
    '    <li><strong>本章主线</strong>：拆穿“大模型直接读文字”的直觉幻觉——完整走通 <code>字符串 &rarr; UTF-8 字节 &rarr; 字节级 BPE 分词 &rarr; 词表与 Chat Template 封装 &rarr; Logits &rarr; Softmax 采样</code> 的首尾闭环，并在交互式采样实验室（Lab 0A）中亲手验证 Temperature、Top-k、Top-p 与 Min-p 的分布重塑规律。</li>',
    '    <li><strong>学习节奏</strong>：主干内容约 <code>16</code> 分钟通读；文中的折叠深入块（<code>[深度推导]</code> / <code>[协议/源码细节]</code> / <code>[实战排障]</code>）可在首次阅读时跳过，遇到真实线上问题时再回头精读。</li>',
    '  </ul>',
    '</div>',

    '<div class="problem-opener">',
    '  <p class="problem-opener-label">OPENING ENGINEERING PUZZLE · 开篇两个让新手第一时间踩坑的真实问题</p>',
    '  <p>在写下第一行大模型业务代码或评估 API 预算时，几乎每位工程师都会撞上这两个看似玄学、实则完全由分词与解码机制决定的现象：</p>',
    '  <p><strong>谜题一（同样的 1,000 字中英代码混合提示词，为何账单相差近 3 倍？）：</strong>你把一段包含中文业务需求与 Python 片段、总共 <code>1,000</code> 个字符的 Prompt 分别送给两套开源/商业模型——在 Qwen2.5 / GPT-4o（<code>152K–200K</code> 现代多语词表）上只计费 <strong><code>~340</code> tokens</strong>，而换到早期 Llama-2（<code>32K</code> 英文偏置词表）上却暴涨到 <strong><code>~980</code> tokens</strong>！不仅 API 费用瞬间翻了 <strong><code>2.88&times;</code></strong>，上下文窗口也被凭空吃掉近三倍，连响应延迟都跟着变慢。同样一段文本，Token 数为什么能差出这么多？</p>',
    '  <p><strong>谜题二（<code>temperature = 0.8</code> + 漏配停止符，为何模型开始自问自答无限循环？）：</strong>你在本地用推理引擎启动了一个微调后的对话模型，调高 <code>temperature = 0.8</code> 想让回答更灵活，结果模型答完问题后没有停下来，而是自己吐出 <code>user: 请继续解释</code>、<code>assistant: 好的……</code> 疯狂自导自演直到撞满 <code>max_tokens = 4,096</code> 才强行截断。检查日志发现，原来请求里漏传了该模型 Chat Template 对应的结束控制符 <code>&lt;|im_end|&gt;</code>，导致解码循环根本不知道“该停了”。</p>',
    '</div>',

    '<h2 id="f1-tokenization">一、为什么大模型既不按“字符”也不按“词”读文本：Byte-Level BPE 与 Unigram 原理</h2>',
    '<p>计算机底层只认整数与浮点矩阵，不认识汉字或英文字母。要把一段人类文本喂给神经网络，必须先经过一道双向编码翻译器——<strong>分词器（Tokenizer）</strong>，将字符串映射为整数 ID 序列（<code>encode</code>），再在生成结束后把模型吐出的整数 ID 还原成人类文本（<code>decode</code>）。</p>',
    '<p>工程上存在三种切分粒度，而现代大语言模型几乎清一色站在了第三条路线上：</p>',
    '<ul>',
    '  <li><strong>按字符切分（Character-level）</strong>：词表极小（英文只需不到 100 个 ASCII 字符），永远没有未登录词，但序列长度会急剧膨胀——一篇 2,000 词的文章会变成上万字符，让复杂度为 <code>O(S&sup2;)</code> 的自注意力计算量暴增几十倍，且模型被迫把大量容量浪费在“拼写单词”上。</li>',
    '  <li><strong>按完整词切分（Word-level）</strong>：序列最短，但自然语言存在海量屈折变化（<code>run / running / ran</code>）、复合词、代码变量名（<code>get_user_token_count</code>）、拼写错误与中英文混排。即便塞入 <code>100</code> 万个词，遇到新专有名词仍只能吐出破坏语义的 <code>&lt;unk&gt;</code>（Unknown）占位符。</li>',
    '  <li><strong>按子词切分（Subword-level：BPE / Unigram）</strong>：取两者黄金折中——把高频完整词（如 <code>" the"</code>、<code>"function"</code>、<code>"人工智能"</code>）直接编成 <code>1</code> 个整数 Token，把罕见词、新造变量名与生僻汉字拆解为几个高频子词或 UTF-8 字节片。这样既把词表规模稳稳控制在 <strong><code>32K–256K</code></strong> 的工程甜蜜点，又彻底消灭了 <code>&lt;unk&gt;</code>。</li>',
    '</ul>',

    '<h3 id="f1-bpe-walkthrough">1. 字节级 BPE 合并算法逐步演示与预分词正则（Pre-tokenization Regex）</h3>',
    '<p>自 GPT-2 起，业界主流分词算法（OpenAI <code>tiktoken</code>、Llama-3、Qwen2.5/3、DeepSeek-V3）均采用 <strong>字节级字节对编码（Byte-Level BPE，Byte Pair Encoding）</strong>。它的思想源自 1994 年的数据无损压缩算法，训练逻辑异常朴素，只有三步循环：</p>',
    '<ol class="step-timeline">',
    '  <li class="step-item">',
    '    <div class="step-head"><span class="step-num">01</span><span class="step-title">UTF-8 字节化打底（永远零 &lt;unk&gt;）</span><span class="step-badge">基础词表 256 字节</span></div>',
    '    <div class="step-body">把所有 Unicode 文本先编码为标准 UTF-8 字节流（取值范围 <code>0x00–0xFF</code>）。例如英文 <code>"a"</code> 占 <code>1</code> 字节（<code>0x61</code>），汉字 <code>"你"</code> 占 <code>3</code> 字节（<code>0xE4 0xBD 0xA0</code>），Emoji <code>"🚀"</code> 占 <code>4</code> 字节。由于基础词表已完整覆盖全部 <code>256</code> 个单字节，任何语言、颜文字甚至损坏字节都能无损切分，<strong>绝对不会出现 <code>&lt;unk&gt;</code></strong>。</div>',
    '  </li>',
    '  <li class="step-item">',
    '    <div class="step-head"><span class="step-num">02</span><span class="step-title">预分词正则切块（Pre-tokenization Regex）</span><span class="step-badge">防跨边界污染</span></div>',
    '    <div class="step-body">在统计相邻字节对之前，先用正则表达式把文本切成独立片段（例如 <code>tiktoken</code> <code>cl100k_base</code> / <code>o200k_base</code> 的规则）：把英文缩写（<code>\'s</code>、<code>\'t</code>）、前导空格（<code>" world"</code> 连带前导空格作为一个块，注意 <code>"hello"</code> 与 <code>" hello"</code> 是两个不同 Token！）、标点符号与数字拆开。特别是 <strong>Llama-3 / GPT-4o 强制按每 1–3 位切分数字</strong>（<code>"2026" &rarr; "202" + "6"</code> 或单数字切分），避免模型把某些年份背成单独 Token 而破坏算术泛化。</div>',
    '  </li>',
    '  <li class="step-item">',
    '    <div class="step-head"><span class="step-num">03</span><span class="step-title">统计最高频相邻对并执行合并（Merge Table）</span><span class="step-badge">贪心迭代至 V</span></div>',
    '    <div class="step-body">假设语料只有三个词块：<code>l o w</code>（出现 5 次）、<code>l o w e r</code>（2 次）、<code>l o w e s t</code>（3 次）。第 1 轮相邻对 <code>(l, o)</code> 出现 10 次最高 &rarr; 合并为新符号 <code>lo</code>（写入 Merge 规则 #1）；第 2 轮 <code>(lo, w)</code> 出现 10 次 &rarr; 合并为 <code>low</code>（规则 #2）；第 3 轮 <code>(e, s)</code> / <code>(s, t)</code> 依次合并。不断重复直到词表达到目标规模 <code>V</code>（如 <code>128,000</code>）。</div>',
    '  </li>',
    '  <li class="step-item">',
    '    <div class="step-head"><span class="step-num">04</span><span class="step-title">推理期编码：按 Merge 优先级顺序贪心归约</span><span class="step-badge">O(N log V)</span></div>',
    '    <div class="step-body">线上推理拿到新字符串时，同样先过一遍预分词正则并拆成 UTF-8 字节，然后在每个片段内反复寻找“在训练 Merge 表中排名最靠前（rank 最小）”的相邻符号对并合并，直到再无规则可触发，最终查表输出整数 ID 数组。</div>',
    '  </li>',
    '  <li class="step-item">',
    '    <div class="step-head"><span class="step-num">05</span><span class="step-title">特殊控制符直通匹配（Special Tokens）</span><span class="step-badge">绕过 BPE 拆分</span></div>',
    '    <div class="step-body">诸如 <code>&lt;|im_start|&gt;</code>、<code>&lt;|im_end|&gt;</code>、<code>&lt;|begin_of_text|&gt;</code> 等协议控制符拥有最高优先级的整串匹配权，直接映射为词表尾部保留的单一整数 ID（如 <code>151645</code>），绝不会被拆成 <code>"&lt;"</code>、<code>"|"</code>、<code>"im"</code>、<code>"_"</code> 等碎片。</div>',
    '  </li>',
    '</ol>',

    '<figure class="diagram-figure">',
    '  <div class="diagram-scroll">',
    '    <svg class="tech-diagram" viewBox="0 0 760 412" role="img" aria-label="图 F1-1：字节级 BPE 分词四步流水线与同一段 1000 字中英代码提示词在不同词表下的 Token 账单对比">',
    '      <defs>',
    '        <marker id="f1-fig1-arrow-solid" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-ink)" />',
    '        </marker>',
    '        <marker id="f1-fig1-arrow-dashed" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-line)" />',
    '        </marker>',
    '      </defs>',
    '      <rect x="0" y="0" width="760" height="412" rx="6" fill="var(--diag-bg)" />',
    '      <text x="380" y="28" text-anchor="middle" fill="var(--diag-ink)" font-size="15" font-weight="700">字节级 BPE 编码全链路（左）与多词表 Fertility 账单差异（右）</text>',

    '      <!-- Left Panel: Byte-Level BPE Pipeline -->',
    '      <rect x="16" y="42" width="356" height="352" rx="8" fill="var(--diag-slate)" stroke="var(--diag-slate-stroke)" stroke-width="1.4" />',
    '      <text x="32" y="66" fill="var(--diag-ink)" font-size="13" font-weight="700">一、字符串如何变成整数 Token ID</text>',

    '      <rect x="30" y="78" width="328" height="48" rx="6" fill="var(--diag-bg)" stroke="var(--diag-slate-stroke)" stroke-width="1.2" />',
    '      <text x="194" y="98" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">1. 原始 Unicode 文本</text>',
    '      <text x="194" y="117" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">"你好, def f(x): return 2026"</text>',

    '      <line x1="194" y1="126" x2="194" y2="146" stroke="var(--diag-ink)" stroke-width="1.8" marker-end="url(#f1-fig1-arrow-solid)" />',

    '      <rect x="30" y="150" width="328" height="50" rx="6" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.3" />',
    '      <text x="194" y="171" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">2. 预分词正则 + UTF-8 字节流</text>',
    '      <text x="194" y="191" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">[E4 BD A0 E5 A5 BD] [,] [ def] [ f] [(x):] [ 202] [6]</text>',

    '      <line x1="194" y1="200" x2="194" y2="220" stroke="var(--diag-ink)" stroke-width="1.8" marker-end="url(#f1-fig1-arrow-solid)" />',

    '      <rect x="30" y="224" width="328" height="54" rx="6" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.3" />',
    '      <text x="194" y="246" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">3. BPE Merge 表按优先级贪心合并</text>',
    '      <text x="194" y="266" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">现代词表: "你好"→1 块 | 旧 32K: 拆成 6 个散字节</text>',

    '      <line x1="194" y1="278" x2="194" y2="298" stroke="var(--diag-ink)" stroke-width="1.8" marker-end="url(#f1-fig1-arrow-solid)" />',

    '      <rect x="30" y="302" width="328" height="76" rx="6" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.3" />',
    '      <text x="194" y="324" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">4. 最终 Token ID 数组 (送入 Embedding)</text>',
    '      <text x="194" y="345" text-anchor="middle" fill="var(--diag-ink)" font-size="12">[108386, 11, 755, 282, 368, 916, 471, 220, 2366, 21]</text>',
    '      <text x="194" y="366" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">无损可逆解码 · 零 &lt;unk&gt; · 特殊符直通保留 ID</text>',

    '      <!-- Right Panel: Fertility Billing Comparison -->',
    '      <rect x="388" y="42" width="356" height="352" rx="8" fill="var(--diag-slate)" stroke="var(--diag-slate-stroke)" stroke-width="1.4" />',
    '      <text x="404" y="66" fill="var(--diag-ink)" font-size="13" font-weight="700">二、同一 1,000 字中英+Python 提示词 Token 数</text>',
    '      <text x="404" y="86" fill="var(--diag-ink-muted)" font-size="12">同样业务内容，词表训练语料分布直接决定 2.9× 账单差</text>',

    '      <!-- Bar 1: o200k_base -->',
    '      <text x="404" y="118" fill="var(--diag-ink)" font-size="12" font-weight="700">o200k_base (200K · GPT-4o 族)</text>',
    '      <rect x="404" y="126" width="112" height="26" rx="4" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.3" />',
    '      <text x="524" y="144" fill="var(--diag-ink)" font-size="12" font-weight="700">~330 tok (1.00× 基准)</text>',

    '      <!-- Bar 2: Qwen2.5 152K -->',
    '      <text x="404" y="178" fill="var(--diag-ink)" font-size="12" font-weight="700">Qwen2.5 / Qwen3 (152K · 中英代码优化)</text>',
    '      <rect x="404" y="186" width="116" height="26" rx="4" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.3" />',
    '      <text x="528" y="204" fill="var(--diag-ink)" font-size="12" font-weight="700">~340 tok (1.03×)</text>',

    '      <!-- Bar 3: Llama-3 128K -->',
    '      <text x="404" y="238" fill="var(--diag-ink)" font-size="12" font-weight="700">Llama-3 (128K · cl100k 继承)</text>',
    '      <rect x="404" y="246" width="156" height="26" rx="4" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.3" />',
    '      <text x="568" y="264" fill="var(--diag-ink)" font-size="12" font-weight="700">~460 tok (1.39×)</text>',

    '      <!-- Bar 4: Llama-2 32K -->',
    '      <text x="404" y="298" fill="var(--diag-ink)" font-size="12" font-weight="700">Llama-2 (32K · 英文偏置, 汉字退化字节)</text>',
    '      <rect x="404" y="306" width="320" height="26" rx="4" fill="var(--diag-coral)" stroke="var(--diag-coral-stroke)" stroke-width="1.5" />',
    '      <text x="564" y="324" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">~980 tok (2.88× 账单与 KV 膨胀!)</text>',

    '      <!-- Summary note box -->',
    '      <rect x="404" y="346" width="324" height="36" rx="5" fill="var(--diag-bg)" stroke="var(--diag-amber-stroke)" stroke-width="1.2" />',
    '      <text x="566" y="369" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="600">不仅费用 ×2.88，Prefill/KV Cache 显存同步 ×2.88</text>',
    '    </svg>',
    '  </div>',
    '  <figcaption class="diagram-caption">图 F1-1：左图为字节级 BPE 从原始文本到 Token ID 的标准四步转换；右图定量解释开篇谜题一——为何同一 1,000 字中英混合 Prompt 在 32K 英文偏置词表与 152K–200K 现代多语词表上账单相差近 3 倍。</figcaption>',
    '</figure>',

    '<h3 id="f1-bpe-vs-unigram">2. Byte-Level BPE vs SentencePiece Unigram 与多语言 Fertility 实测账本</h3>',
    '<p>除了 <code>tiktoken</code> / HuggingFace <code>tokenizers</code> 阵营的 Byte-Level BPE，另一大主流家族是 Google 推出的 <strong>SentencePiece Unigram LM</strong>（曾广泛用于 T5、PaLM、早期 LLaMA 与部分多语模型；Gemma 2/3 则采用 SentencePiece 封装的 BPE 并启用字节回退）。两者的核心区别在于构建词表的方向截然相反：</p>',

    '<div class="compare-grid">',
    '  <div class="compare-col" data-tone="info">',
    '    <p class="compare-col-title">Byte-Level BPE（自底向上贪心合并 · 2024–2026 主流）</p>',
    '    <ul>',
    '      <li><strong>训练方向</strong>：从 <code>256</code> 个单字节出发，每轮贪心合并全局最高频相邻字节对，直到词表增至 <code>V</code>（如 <code>128K–250K</code>）。</li>',
    '      <li><strong>代表实现</strong>：OpenAI <code>tiktoken</code>（<code>cl100k_base</code> / <code>o200k_base</code>）、Llama-3、Qwen2.5/3/3.5/4、DeepSeek-V3/V4。</li>',
    '      <li><strong>工程优势</strong>：切分规则完全确定、Rust 实现极快（百万字符级毫秒编码），天然保留空白缩进（对 Python/JSON 代码极为友好）。</li>',
    '    </ul>',
    '  </div>',
    '  <div class="compare-col" data-tone="ok">',
    '    <p class="compare-col-title">SentencePiece Unigram LM（自顶向下概率剪枝）</p>',
    '    <ul>',
    '      <li><strong>训练方向</strong>：先用海量候选子词建一张超大种子词表，再用 EM 算法估计每个子词的概率 <code>P(x_i)</code>，反复删掉“删去后语料整体对数似然损失最小”的 <code>10–20%</code> 子词，收缩至目标 <code>V</code>。</li>',
    '      <li><strong>推理切分</strong>：用 Viterbi 动态规划寻找使整句概率乘积 <code>&prod; P(x_i)</code> 最大的最优切分路径，并天然支持 Subword Regularization（训练期随机采样次优切分增强鲁棒性）。</li>',
    '      <li><strong>空格处理</strong>：默认把空格编码为可见元符号 <code>▁</code>（U+2581），使分词器不依赖语言空格规则，跨语言统一性极佳。</li>',
    '    </ul>',
    '  </div>',
    '</div>',

    '<p>评估一把分词器好坏的核心工程指标叫 <strong>繁殖率（Fertility）</strong> 与 <strong>单 Token 压缩字节数（Bytes per Token, BPT）</strong>。繁殖率越低（或 BPT 越高），意味着相同业务信息只需要更少的 Token——这直接等价于<strong>更低的 API 账单、更小的 KV Cache 显存和更快的生成速度</strong>。下表给出四类真实文本在不同代际词表上的典型实测区间：</p>',

    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr>',
    '        <th scope="col">分词器 / 代表模型</th>',
    '        <th scope="col" class="num">词表大小 V</th>',
    '        <th scope="col" class="num">英文散文<br>(tok / word)</th>',
    '        <th scope="col" class="num">中文正文<br>(tok / 汉字)</th>',
    '        <th scope="col" class="num">Python 代码<br>(chars / tok)</th>',
    '        <th scope="col">核心工程特征</th>',
    '      </tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>Llama-2 (SentencePiece BPE)</strong></td><td class="num">32,000</td><td class="num">~1.35</td><td class="num"><strong>1.5–2.2</strong></td><td class="num">~2.6</td><td>仅收录约 700 个常用汉字，生僻字回退为 3 个 UTF-8 字节 Token，中文成本极高</td></tr>',
    '      <tr><td><strong>OpenAI <code>cl100k_base</code> (GPT-4)</strong></td><td class="num">100,277</td><td class="num">~1.30</td><td class="num">~1.1–1.4</td><td class="num">~3.4</td><td>合并了常见多空格缩进（4/8 空格合为 1 Token），代码压缩比显著跃升</td></tr>',
    '      <tr><td><strong>Llama-3 (tiktoken BPE)</strong></td><td class="num">128,256</td><td class="num">~1.26</td><td class="num">~0.9–1.2</td><td class="num">~3.6</td><td>在 <code>cl100k</code> 基础上增补 <code>28K</code> 多语子词，并强制 1–3 位数字切分</td></tr>',
    '      <tr><td><strong>Qwen2.5 / Qwen3 → Qwen3.5 / Qwen4 (BPE)</strong></td><td class="num">151,936–152,064<br>&rarr; <strong>250K</strong></td><td class="num">~1.25<br>(&rarr;更低)</td><td class="num"><strong>~0.55–0.70</strong></td><td class="num"><strong>~3.9+</strong></td><td>Qwen2.5/3 大量收录中文词组与代码关键字；<strong>Qwen3.5 / Qwen4</strong> 将字节级 BPE 进一步扩至 <strong><code>250K</code></strong>，跨语言编码效率再升 <strong><code>+10–60%</code></strong>（<code>arXiv:2604.15804</code>）</td></tr>',
    '      <tr><td><strong>OpenAI <code>o200k_base</code> (GPT-4o+)</strong></td><td class="num">200,019</td><td class="num">~1.22</td><td class="num"><strong>~0.60–0.75</strong></td><td class="num"><strong>~4.0</strong></td><td>20 万大词表，大幅压缩非拉丁语系（CJK/阿拉伯/印地语）与 JSON 符号序列</td></tr>',
    '      <tr><td><strong>Gemma 2 / 3 (SentencePiece)</strong></td><td class="num">256,000</td><td class="num">~1.20</td><td class="num">~0.65–0.80</td><td class="num">~4.0</td><td>25.6 万超大词表，每位数字强制拆成独立单 Token（0–9），且权重绑定省显存</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',
    '<p>现在回看开篇谜题一，账本一目了然：假设那段 <code>1,000</code> 字符的提示词由 <code>600</code> 个汉字（约 <code>1,800</code> UTF-8 字节）和 <code>400</code> 字符 Python 代码组成。在 Qwen2.5 <code>152K</code> 词表上，中文约占 <code>600 &times; 0.40 &approx; 240</code> tokens（含高频双字词），Python 约占 <code>400 / 4.0 = 100</code> tokens，合计约 <strong><code>340</code> tokens</strong>；而在 Llama-2 <code>32K</code> 词表上，大量汉字退化为 <code>1.4–2.0</code> 个 UTF-8 字节 Token（约 <code>830</code> tokens），叠加未合并缩进的 Python 代码（约 <code>150</code> tokens），合计直接飙到 <strong><code>~980</code> tokens</strong>！</p>',

    '<div class="formula-card">',
    '  <div class="formula-header">',
    '    <span>分词压缩效率（Fertility / BPT）与词表参数显存公式</span>',
    '    <span class="formula-tag">F1 · FERTILITY &amp; VOCAB</span>',
    '  </div>',
    '  <div class="formula-expr">' +
    'Fertility = N_tokens / N_words                  [每词平均 Token 数, 越低越省]\n' +
    'BPT       = N_utf8_bytes / N_tokens             [单 Token 压缩字节数, 越高越省]\n' +
    'P_emb     = V · d_model                         [单张词表矩阵参数量]\n' +
    'M_vocab   = (1 或 2) · V · d_model · b_w        [词表显存: 权重绑定取 1, 不绑定取 2]' +
    '</div>',
    '  <dl class="formula-legend">',
    '    <div><dt>N_tokens / N_utf8_bytes</dt><dd>分词后的 Token 总数与原始文本 UTF-8 总字节数；现代多语词表在英文上 <code>BPT &approx; 4.0–4.5</code>，中文上可达 <code>4.2–5.0</code></dd></div>',
    '    <div><dt>V &middot; d_model</dt><dd>词表大小 <code>V</code> 与模型隐藏维度 <code>d_model</code> 之积；既出现在入口词嵌入矩阵 <code>W_E</code>，也出现在出口分类头 <code>W_out</code>（LM Head）</dd></div>',
    '    <div><dt>b_w</dt><dd>每个权重参数占用的字节数（FP32 = <code>4 B</code>，BF16/FP16 = <code>2 B</code>，FP8 = <code>1 B</code>，见 <a class="cross-link" href="#f3">F3 浮点精度</a>）</dd></div>',
    '  </dl>',
    '  <p class="formula-intuition"><strong>工程直觉：</strong>不要只看模型定价表里的“每百万 Token 单价”就贸然拍板！如果你有大量中文、代码或日志 JSON，实际成本 = <code>单价 &times; (字节数 / BPT)</code>。一把对中文压缩率高 <code>1.5&times;</code> 的词表，等价于所有 API 调用免费打六七折，同时还把推理延迟和显存消耗同步打了六七折。</p>',
    '</div>',

    '<h2 id="f1-vocab-engineering">二、词表工程：32K &rarr; 256K 的显存/算力权衡、领域扩表与 BPE Token Drift</h2>',
    '<p>既然大词表能让序列变短、省钱又提速，那为什么不把词表一口气做到 <code>1,000,000</code>？因为词表大小 <code>V</code> 是一场严酷的<strong>序列压缩收益 vs 词表矩阵开销</strong>的拉锯战——而且模型越小，超大词表吃掉的参数比例越惊人：</p>',
    '<ul>',
    '  <li><strong>参数量与显存税</strong>：以隐藏维 <code>d_model = 4,096</code>（8B 级模型典型尺寸）为例，<code>V = 32,000</code> 时单张 Embedding 矩阵仅 <code>131.07M</code> 参数（BF16 占 <code>262.1 MB</code>）；扩到 Llama-3 的 <code>V = 128,256</code> 后单张表涨至 <code>525.34M</code> 参数（<code>1.05 GB</code> BF16），若输入 <code>W_E</code> 与输出 <code>W_out</code> 不共享权重（Untied），光词表两头就吃掉 <strong><code>1.05B</code> 参数</strong>（占整个 8.03B 模型的 <strong><code>13.1%</code></strong>！）；若再扩到 Gemma 的 <code>V = 256,000</code>，单张表就高达 <code>1.05B</code> 参数（<code>2.10 GB</code>），这也是为什么 Gemma 系列和小尺寸模型（<code>0.5B–3B</code>）普遍强制采用 <strong>权重绑定（Weight Tying，<code>W_out = W_E^T</code>）</strong> 省下一半词表显存。</li>',
    '  <li><strong>出口 LM Head 计算与激活尖峰</strong>：每生成一个 Token，最后一层隐藏向量 <code>h &isin; R^d</code> 必须与 <code>W_out [d, V]</code> 做一次超大矩阵乘并计算长度为 <code>V</code> 的 Softmax。在训练期，如果直接物化 <code>[B, S, V]</code> 的 FP32 Logits 张量，当 <code>B = 4, S = 4,096, V = 152,064</code> 时，光是这一个临时张量就要吞掉 <strong><code>9.97 GB</code>（<code>9.28 GiB</code>）显存</strong>！</li>',
    '  <li><strong>稀疏尾部欠训练风险</strong>：词表越大，排在后半段的生僻子词在预训练语料中出现次数越少，其对应的 Embedding 行几乎得不到足够梯度更新，反而会沦为“幽灵 Token（Glitch Tokens）”导致推理期胡言乱语。</li>',
    '</ul>',

    '<details class="optional-deep deep-derivation">',
    '  <summary>词表扩表（Mean-Embedding 初始化）与分块交叉熵显存账本</summary>',
    '  <div class="optional-deep-body">',
    '    <p><strong>1. 垂直领域扩表为何不能随机初始化？</strong>当团队给一个英文 32K 基座模型扩充 <code>10,000</code> 个中文或医疗专有词 Token 时，如果用高斯随机向量初始化新增的 Embedding 行，模型原有注意力权重看到这些从未见过的向量分布，初始交叉熵损失会剧烈飙升并冲毁预训练知识。工程标准做法是 <strong>子词均值初始化（Mean-Embedding Initialization）</strong>：把每个新词先用旧词表拆成 <code>k</code> 个旧子词 <code>t_1, &hellip;, t_k</code>，令新 Embedding 向量等于这 <code>k</code> 个旧子词向量的算术平均（对 LM Head 同理），实现近乎零震荡平滑热启动。</p>',
    '    <div class="math-block">',
    '      <div>e_new = (1 / k) &middot; &sum;_{j=1..k} W_E[t_j]        (新词 Embedding 均值热启动)</div>',
    '      <div>M_logits_FP32 = B &middot; S &middot; V &middot; 4 B  = 4 &times; 4,096 &times; 152,064 &times; 4 = 9.97 GB</div>',
    '      <div>M_chunked_CE  = B &middot; (S / C) &middot; V &middot; 4 B  (取分块数 C = 16 &rarr; 峰值骤降至 0.62 GB!)</div>',
    '      <div class="math-note">这也是为什么现代训练与微调框架（如 Liger Kernel / <strong>TorchTitan</strong>〔注：原 <code>TorchTune</code> 已于 2025 年停止维护并整合进 <code>TorchTitan</code>〕/ Unsloth / veRL TileLang Fused CE）全部采用 <strong>Fused Linear Cross-Entropy（分块融合交叉熵）</strong>：绝不把完整的 <code>[B, S, V]</code> FP32 Logits 写回 HBM，而是沿着序列维切块在线算完 Loss 与梯度直接释放，单步省下近 <code>10 GB</code> 显存。</div>',
    '    </div>',
    '  </div>',
    '</details>',

    '<p><strong>高阶前瞻警报——BPE Token Drift（分词边界漂移）：</strong>BPE 分词存在一个极易被忽视的数学性质——它对字符串拼接<strong>不满足分配律</strong>，即 <code>encode(A + B) &ne; encode(A) + encode(B)</code>！例如 <code>encode("hel") + encode("lo")</code> 可能得到两个 ID，但把它们先 <code>decode</code> 成 <code>"hello"</code> 再 <code>encode</code> 却会被合并成一个 ID。在普通聊天里这无伤大雅，但到了强化学习训练（RLVR）或长程多轮 Agent 中，如果推理引擎采样出的原始 Token ID 序列被转成文本再重新分词送回训练引擎，微小的分词边界漂移就会导致训练与推理两端的对数概率 <code>log &pi;</code> 失配，直接诱发梯度爆炸！这套生产级故障的完整解法（Token-In-Token-Out 全链路传递 Token ID）将在 <a class="cross-link" href="#b6">B6 RL 基础设施</a> 与 <a class="cross-link" href="#c5">C5 Agentic RL</a> 展开。</p>',

    '<h2 id="f1-chat-template">三、特殊控制符与 Chat Template：多轮对话与工具调用的真实字节面貌</h2>',
    '<p>你在调用 OpenAI 或 vLLM API 时传入的是结构化 JSON 数组 <code>messages = [{"role": "system", ...}, {"role": "user", ...}]</code>，但 Transformer 底层并没有“角色数组”这种输入类型——<strong>它永远只吞进一条扁平的一维整数 Token ID 序列</strong>。把结构化 <code>messages</code> 翻译成模型预训练/后训练时认得的一维文本协议的桥梁，正是 <strong>Chat Template（对话模板）</strong> 与 <strong>特殊控制符（Special Tokens）</strong>。</p>',

    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr>',
    '        <th scope="col">协议模板家族</th>',
    '        <th scope="col">代表模型</th>',
    '        <th scope="col">轮次起止与角色控制符</th>',
    '        <th scope="col">核心停止符（Stop / EOT）</th>',
    '      </tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>ChatML</strong></td><td>Qwen2.5 / Qwen3 / Qwen4、OpenAI 经典格式、众多开源微调</td><td><code>&lt;|im_start|&gt;role\\n...&lt;|im_end|&gt;\\n</code></td><td><code>&lt;|im_end|&gt;</code>（注意：常常不是词表默认的 <code>&lt;|endoftext|&gt;</code>！）</td></tr>',
    '      <tr><td><strong>Llama-3 Instruct</strong></td><td>Llama-3 / 3.1 / 3.2 / 3.3</td><td><code>&lt;|begin_of_text|&gt;&lt;|start_header_id|&gt;role&lt;|end_header_id|&gt;\\n\\n...&lt;|eot_id|&gt;</code></td><td><code>&lt;|eot_id|&gt;</code>（工具调用触发时吐 <code>&lt;|eom_id|&gt;</code>）</td></tr>',
    '      <tr><td><strong>Reasoning / Harmony</strong></td><td>DeepSeek-R1、Qwen3/4 Thinking、OpenAI Harmony 通道</td><td>在助手轮内嵌套思考通道 <code>&lt;think&gt;...&lt;/think&gt;</code> 或 <code>&lt;|channel|&gt;analysis / final</code></td><td>轮次终止控制符（如 <code>&lt;|return|&gt;</code> / <code>&lt;|im_end|&gt;</code>）</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',

    '<p>工程落地时必须牢记四条特殊控制符与模板铁律，否则会在上线第一天踩坑：</p>',
    '<ul>',
    '  <li><strong>绝对不要手拼模板字符串，一律用 <code>tokenizer.apply_chat_template</code></strong>：HuggingFace 的 <code>tokenizer_config.json</code> 内置了经过官方测试的 Jinja2 模板。推理时传 <code>add_generation_prompt=True</code>，会在末尾自动追加 <code>&lt;|im_start|&gt;assistant\\n</code>，明确提示模型“现在轮到你开口了”。</li>',
    '  <li><strong>严防“双 BOS（Double-BOS）”隐蔽降智 Bug</strong>：<code>apply_chat_template(..., tokenize=False)</code> 生成的字符串往往已经自带了开头的 <code>&lt;|begin_of_text|&gt;</code>（BOS）；如果你随后再调 <code>tokenizer(text)</code> 且没有显式传 <code>add_special_tokens=False</code>，分词器会再往最前面硬塞第二个 BOS！模型虽然不会报错崩溃，但在基准测试与线上指令遵循中会出现难以察觉的莫名掉点。</li>',
    '  <li><strong>区分 <code>EOS</code> 与 <code>EOT</code>（解开开篇谜题二）</strong>：很多模型有两个停止符——预训练文档结束符（如 <code>&lt;|endoftext|&gt;</code>）与对话轮次结束符（如 <code>&lt;|im_end|&gt;</code> 或 <code>&lt;|eot_id|&gt;</code>）。如果在本地推理服务里只配了 <code>&lt;|endoftext|&gt;</code> 而漏掉 <code>&lt;|im_end|&gt;</code>，模型生成完答案吐出 <code>&lt;|im_end|&gt;</code> 后引擎并未停机，紧接着采样器就会按语料惯性继续续写下一轮 <code>&lt;|im_start|&gt;user</code>，造成“自问自答无限循环”！这个问题在开源社区极为普遍——<strong>2026 年 12 月 <code>TRL v1.20.0</code></strong> 抽检 HuggingFace Hub 上 3,000 个模型仓库时发现高达 <strong><code>348/3,000</code></strong> 个仓库漏将对话模板 EOT 写入 <code>eos_token_id</code>，因此现已在 <code>SFTTrainer</code> 与全部在线训练器中<strong>自动将模板 EOT 补入 <code>eos_token_id</code></strong>。</li>',
    '  <li><strong>微调期 Assistant-Only Loss Masking</strong>：做指令微调（SFT）时，整条对话（<code>system + user + assistant</code>）会一起送入前向传播，但在计算交叉熵 Loss 时，必须把所有非助手部分的标签掩码为 <code>-100</code>，只监督模型学习生成 <code>assistant</code> 的回复及其结尾的 <code>&lt;|im_end|&gt;</code>（实战微调代码见 <a class="cross-link" href="#b7">B7 中小团队微调实战</a>，复杂多轮前缀协议见 <a class="cross-link" href="#c1">C1 Agent Harness</a>）。</li>',
    '</ul>',

    '<details class="optional-deep deep-spec">',
    '  <summary>协议细节：一段两轮对话经 ChatML 与 Llama-3 模板展开后的精确字节序列</summary>',
    '  <div class="optional-deep-body">',
    '    <p>同一条输入 <code>[{"role":"system","content":"你是助手"},{"role":"user","content":"1+1="}]</code> 经 <code>apply_chat_template(..., add_generation_prompt=True)</code> 展开后，真实送入分词器的原始字符串分别是：</p>',
    '    <p><strong>ChatML（Qwen2.5/3）：</strong><code>&lt;|im_start|&gt;system\\n你是助手&lt;|im_end|&gt;\\n&lt;|im_start|&gt;user\\n1+1=&lt;|im_end|&gt;\\n&lt;|im_start|&gt;assistant\\n</code>（注意每个角色名后都有精确的换行符 <code>\\n</code>，少一个换行符就会偏离后训练分布）。</p>',
    '    <p><strong>Llama-3 Instruct：</strong><code>&lt;|begin_of_text|&gt;&lt;|start_header_id|&gt;system&lt;|end_header_id|&gt;\\n\\n你是助手&lt;|eot_id|&gt;&lt;|start_header_id|&gt;user&lt;|end_header_id|&gt;\\n\\n1+1=&lt;|eot_id|&gt;&lt;|start_header_id|&gt;assistant&lt;|end_header_id|&gt;\\n\\n</code>（头部标记后是<strong>双换行</strong> <code>\\n\\n</code>，推理引擎必须同时把 <code>128001</code> 与 <code>128009</code> 列入 <code>stop_token_ids</code>）。</p>',
    '  </div>',
    '</details>',

    '<h2 id="f1-sampling">四、解码与采样第一性原理：Logits、Temperature、Top-k、Top-p 与 Min-p</h2>',
    '<p>当一维 Token ID 序列穿越全部 Transformer 层（我们将在 <a class="cross-link" href="#f2">F2</a> 解剖其内部结构）后，模型在最后一步并不会直接吐出文字，而是吐出一个长度等于词表大小 <code>V</code> 的原始实数得分向量——<strong>Logits</strong> <code>z = (z_1, z_2, &hellip;, z_V) &isin; R^V</code>。得分越高，代表模型认为这个 Token 作为下一个词越合理。</p>',
    '<p>如何把这 <code>128,256</code> 个原始得分变成最终选中的那 <strong>1 个 Token</strong>？这正是<strong>解码采样管线（Decoding &amp; Sampling Pipeline）</strong>的工作，每一步都有清晰直观的数学含义：</p>',
    '<ol>',
    '  <li><strong>温度缩放与 Softmax 归一化（<code>z_i / T &rarr; p_i</code>）</strong>：先将全部 Logits 除以温度超参 <code>T &gt; 0</code>，再用 Softmax 转为和为 <code>1</code> 的概率分布。实际计算必须先减去最大值 <code>m = max(z/T)</code> 防止 <code>exp(89)</code> 在 FP32/BF16 下直接溢出 <code>Inf / NaN</code>。',
    '    <ul>',
    '      <li><code>T &rarr; 0</code>（极限即 <strong>Greedy 贪心解码</strong> <code>argmax z_i</code>）：拉开高分与低分的指数差距，第一名概率迅速趋近 <code>100%</code>，输出确定但容易死板重复。</li>',
    '      <li><code>T = 1.0</code>：忠实保留模型训练学到的原始校准概率分布。</li>',
    '      <li><code>T &gt; 1.0</code>（如 <code>1.5–1.8</code>）：抹平分差、抬高尾部小概率词，创意增加但也极易把完全不合逻辑的乱码词拉进候选池。</li>',
    '    </ul>',
    '  </li>',
    '  <li><strong>Top-k 截断</strong>：只保留概率最高的前 <code>k</code> 个候选（如 <code>k = 40</code>），其余全部置零。缺点是<strong>一刀切太僵硬</strong>——当模型非常确定（如“中国的首都是__”，第 1 名占 <code>98%</code>）时硬留 40 个词反而引入噪音；当模型需要发散（如“起一个科幻小说标题”）时 40 个又可能不够。</li>',
    '  <li><strong>Top-p（Nucleus 核采样，Holtzman et al., ICLR 2020）</strong>：把候选词按概率从大到小排序，累加概率直到首次达到或超过阈值 <code>p</code>（如 <code>0.90</code> 或 <code>0.95</code>）就截断。相比 Top-k 它能随分布陡峭程度自适应调整候选数量，但在<strong>高温度下仍有软肋</strong>：如果 <code>T = 1.5</code> 把分布拍扁，为了凑满 <code>95%</code> 的累计质量，Top-p 可能会把几百个概率只有 <code>0.001</code> 的胡言乱语长尾全放进来。</li>',
    '  <li><strong>Min-p（自适应相对阈值截断，Nguyen et al., ICLR 2025）</strong>：近年开源推理引擎（vLLM / SGLang / llama.cpp）强烈推荐的新标准！它不再看固定个数或累计和，而是以<strong>当前最高概率 <code>p_max</code> 为标尺</strong>，只保留满足 <code>p_i &ge; p_base &middot; p_max</code> 的候选（典型 <code>p_base = 0.05–0.10</code>）。直觉极美：当模型胸有成竹（<code>p_max = 0.92</code>），<code>min_p = 0.10</code> 自动把门槛抬高到 <code>0.092</code>，一刀切掉所有低概率胡话；当模型拿捏不定、多路皆通（<code>p_max = 0.31</code>），门槛自动降到 <code>0.031</code>，保留全部 <code>5</code> 个合理选项！</li>',
    '  <li><strong>重复惩罚三兄弟（Repetition / Frequency / Presence Penalty）</strong>：在进入 Softmax 之前，对历史上下文已经出现过的 Token 修改 Logit：',
    '    <ul>',
    '      <li><strong>Repetition Penalty（CTRL，乘法型，默认 <code>1.0</code>，常用 <code>1.05–1.15</code>）</strong>：若历史词 <code>z_i &gt; 0</code> 则除以 <code>&theta;</code>，若 <code>z_i &lt; 0</code> 则乘以 <code>&theta;</code>（切记：负数乘以大于 1 的数才会变得更负，否则就变成鼓励重复的经典 Bug！）。</li>',
    '      <li><strong>Frequency Penalty（OpenAI 规范，线性频次减法）</strong>：<code>z_i\' = z_i - &alpha;_f &middot; count(i)</code>，出现次数越多惩罚越重，专治“车轱辘话”。</li>',
    '      <li><strong>Presence Penalty（OpenAI 规范，一次性出现减法）</strong>：<code>z_i\' = z_i - &alpha;_p &middot; 1[count(i) &gt; 0]</code>，只要出现过一次就扣固定分，鼓励切换新话题。</li>',
    '    </ul>',
    '  </li>',
    '  <li><strong><code>seed</code> 与 API <code>logprobs</code></strong>：传入固定 <code>seed</code> 可在同硬件、同批大小下复现伪随机采样序列，但无法抵消 GPU 动态合批带来的浮点加法非结合性微小漂移（因此线上并非 100% 比特级确定）；打开 API 的 <code>logprobs=True, top_logprobs=5</code> 可直接拿到每个生成 Token 的对数概率 <code>ln p_i</code>，极其适合做分类置信度校准、幻觉预警与路由门控。</li>',
    '</ol>',

    '<p><strong>用 5 个具体数字亲手算一遍（<code>z = [5.0, 4.2, 3.0, 1.5, 0.2]</code>）：</strong>观察同一组 Logits 在三种温度下的概率重塑与香农熵 <code>H</code>（衡量不确定性，有效候选词数 <code>2^H</code>）：</p>',

    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr>',
    '        <th scope="col">温度 T</th>',
    '        <th scope="col" class="num">p₁ (z=5.0)</th>',
    '        <th scope="col" class="num">p₂ (z=4.2)</th>',
    '        <th scope="col" class="num">p₃ (z=3.0)</th>',
    '        <th scope="col" class="num">p₄ (z=1.5)</th>',
    '        <th scope="col" class="num">p₅ (z=0.2)</th>',
    '        <th scope="col" class="num">熵 H (bits) / 2^H</th>',
    '        <th scope="col">Top-p=0.90 vs Min-p=0.10 保留集合</th>',
    '      </tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong><code>T = 0.2</code> (尖锐)</strong></td><td class="num"><strong>98.20%</strong></td><td class="num">1.80%</td><td class="num">0.00%</td><td class="num">0.00%</td><td class="num">0.00%</td><td class="num">0.131 / <strong>1.09</strong></td><td>两者均只保留 <code>{t₁}</code>（几乎等价于贪心解码）</td></tr>',
    '      <tr><td><strong><code>T = 1.0</code> (原始)</strong></td><td class="num"><strong>61.61%</strong></td><td class="num">27.68%</td><td class="num">8.34%</td><td class="num">1.86%</td><td class="num">0.51%</td><td class="num">1.388 / <strong>2.62</strong></td><td>Top-p 留 <code>{t₁,t₂,t₃}</code>；Min-p 门槛 <code>6.16%</code> 也留 <code>{t₁,t₂,t₃}</code></td></tr>',
    '      <tr><td><strong><code>T = 1.8</code> (高温)</strong></td><td class="num"><strong>45.81%</strong></td><td class="num">29.37%</td><td class="num">15.08%</td><td class="num">6.55%</td><td class="num">3.18%</td><td class="num">1.863 / <strong>3.64</strong></td><td>Top-p 留 <code>{t₁,t₂,t₃}</code> (累计 90.26%)；Min-p 门槛 <code>4.58%</code> 留 <code>{t₁..t₄}</code> 并砍掉 <code>t₅</code></td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',

    '<div class="formula-card">',
    '  <div class="formula-header">',
    '    <span>温度 Softmax、Top-p 核集合、Min-p 自适应阈值与香农熵</span>',
    '    <span class="formula-tag">F1 · DECODING &amp; SAMPLING</span>',
    '  </div>',
    '  <div class="formula-expr">' +
    'p_i(T)  = exp((z_i - m) / T) / &sum;_j exp((z_j - m) / T),   m = max_j z_j\n' +
    'V_top_p = smallest sorted prefix {i_1..i_k} s.t. &sum;_{r=1..k} p_{i_r} &ge; p\n' +
    'V_min_p = { i &isin; V : p_i &ge; p_base &middot; max_j p_j }        [自适应相对阈值]\n' +
    'H(p)    = -&sum;_i p_i &middot; log_2(p_i)   [香农熵, bits]  &rArr;  N_eff = 2^H(p)' +
    '</div>',
    '  <dl class="formula-legend">',
    '    <div><dt>T (Temperature)</dt><dd>控制分布熵的单一旋钮：代码/JSON/SQL 推荐 <code>T = 0.0–0.2</code>；常规对话 <code>0.6–0.8</code>；配合 Min-p 创意写作可用 <code>1.0–1.3</code></dd></div>',
    '    <div><dt>p_base (Min-p)</dt><dd>相对最高概率 <code>p_max</code> 的保留底线（通常 <code>0.05–0.10</code>）；高置信时严格收紧，低置信时温和放宽</dd></div>',
    '    <div><dt>N_eff = 2^H(p)</dt><dd>等效等概率候选词数量（即单步困惑度）：<code>H = 0</code> 表示 <code>100%</code> 确定（<code>N_eff = 1</code>），<code>H = 2 bits</code> 等效于 <code>4</code> 选 <code>1</code></dd></div>',
    '  </dl>',
    '  <p class="formula-intuition"><strong>物理直觉：</strong>工程上采样器的执行顺序至关重要——标准顺序是 <strong>重复惩罚（修改原始 Logit） &rarr; 温度缩放（<code>z/T</code>） &rarr; Softmax &rarr; Top-k / Top-p / Min-p 截断 &rarr; 重归一化 &rarr; 多项式抽样</strong>。调参时不要同时猛拉多个截断旋钮，推荐在“<code>T + Top-p</code>”或“<code>T + Min-p</code>”中二选一精调。</p>',
    '</div>',

    '<figure class="diagram-figure">',
    '  <div class="diagram-scroll">',
    '    <svg class="tech-diagram" viewBox="0 0 760 404" role="img" aria-label="图 F1-2：解码采样五步流水线与高置信度 vs 高不确定性场景下 Top-p 与 Min-p 截断行为对比">',
    '      <defs>',
    '        <marker id="f1-fig2-arrow-solid" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-ink)" />',
    '        </marker>',
    '        <marker id="f1-fig2-arrow-dashed" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-line)" />',
    '        </marker>',
    '      </defs>',
    '      <rect x="0" y="0" width="760" height="404" rx="6" fill="var(--diag-bg)" />',
    '      <text x="380" y="26" text-anchor="middle" fill="var(--diag-ink)" font-size="15" font-weight="700">解码采样标准管线（上）与 Min-p 自适应截断机制对比（下）</text>',

    '      <!-- Top Row: 5-Stage Pipeline -->',
    '      <rect x="18" y="42" width="126" height="58" rx="6" fill="var(--diag-slate)" stroke="var(--diag-slate-stroke)" stroke-width="1.3" />',
    '      <text x="81" y="65" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">1. Raw Logits</text>',
    '      <text x="81" y="85" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">z ∈ R^V + 惩罚</text>',

    '      <line x1="144" y1="71" x2="164" y2="71" stroke="var(--diag-ink)" stroke-width="1.8" marker-end="url(#f1-fig2-arrow-solid)" />',

    '      <rect x="168" y="42" width="126" height="58" rx="6" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.3" />',
    '      <text x="231" y="65" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">2. 温度缩放</text>',
    '      <text x="231" y="85" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">(z_i - m) / T</text>',

    '      <line x1="294" y1="71" x2="314" y2="71" stroke="var(--diag-ink)" stroke-width="1.8" marker-end="url(#f1-fig2-arrow-solid)" />',

    '      <rect x="318" y="42" width="126" height="58" rx="6" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.3" />',
    '      <text x="381" y="65" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">3. Softmax</text>',
    '      <text x="381" y="85" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">概率 p_i, ∑=1</text>',

    '      <line x1="444" y1="71" x2="464" y2="71" stroke="var(--diag-ink)" stroke-width="1.8" marker-end="url(#f1-fig2-arrow-solid)" />',

    '      <rect x="468" y="42" width="134" height="58" rx="6" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.4" />',
    '      <text x="535" y="65" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">4. 候选截断滤波</text>',
    '      <text x="535" y="85" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">Top-k / Top-p / Min-p</text>',

    '      <line x1="602" y1="71" x2="622" y2="71" stroke="var(--diag-ink)" stroke-width="1.8" marker-end="url(#f1-fig2-arrow-solid)" />',

    '      <rect x="626" y="42" width="116" height="58" rx="6" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.4" />',
    '      <text x="684" y="65" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">5. 抽样输出</text>',
    '      <text x="684" y="85" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">重归一化 + seed</text>',

    '      <!-- Bottom Left: Peaked Distribution (Confident Factual) -->',
    '      <rect x="18" y="120" width="354" height="266" rx="8" fill="var(--diag-slate)" stroke="var(--diag-slate-stroke)" stroke-width="1.4" />',
    '      <text x="34" y="144" fill="var(--diag-ink)" font-size="13" font-weight="700">场景 A：高置信度事实问答（p_max = 91.7%）</text>',
    '      <text x="34" y="164" fill="var(--diag-ink-muted)" font-size="12">Min-p(0.10) 门槛 = 9.17% → 干净剔除全部 4.6% 幻觉尾</text>',

    '      <rect x="34" y="180" width="322" height="156" rx="4" fill="var(--diag-bg)" stroke="var(--diag-slate-stroke)" stroke-width="1" />',
    '      <!-- Bars scaled: height 130 = 100% -> y_base = 316 -->',
    '      <rect x="52" y="197" width="40" height="119" rx="3" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.4" />',
    '      <text x="72" y="192" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">91.7%</text>',
    '      <text x="72" y="331" text-anchor="middle" fill="var(--diag-ink)" font-size="12">t₁</text>',

    '      <rect x="108" y="309" width="40" height="7" rx="2" fill="var(--diag-coral)" stroke="var(--diag-coral-stroke)" stroke-width="1.2" />',
    '      <text x="128" y="299" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">4.6%</text>',
    '      <text x="128" y="331" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">t₂</text>',

    '      <rect x="164" y="313" width="40" height="3" rx="1" fill="var(--diag-coral)" stroke="var(--diag-coral-stroke)" stroke-width="1" />',
    '      <text x="184" y="304" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">1.7%</text>',
    '      <text x="184" y="331" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">t₃</text>',

    '      <rect x="220" y="314" width="40" height="2" rx="1" fill="var(--diag-coral)" stroke="var(--diag-coral-stroke)" stroke-width="1" />',
    '      <text x="240" y="304" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">1.0%</text>',
    '      <text x="240" y="331" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">t₄</text>',

    '      <rect x="276" y="314" width="40" height="2" rx="1" fill="var(--diag-coral)" stroke="var(--diag-coral-stroke)" stroke-width="1" />',
    '      <text x="296" y="304" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">0.6%</text>',
    '      <text x="296" y="331" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">t₅</text>',

    '      <!-- Min-p threshold line at 9.17% -> 316 - 12 = 304? Wait: put line clearly above 4.6% bar -->',
    '      <line x1="38" y1="286" x2="350" y2="286" stroke="var(--diag-amber-stroke)" stroke-width="2" stroke-dasharray="6,3" />',
    '      <text x="346" y="280" text-anchor="end" fill="var(--diag-ink)" font-size="12" font-weight="700">Min-p 线 = 9.17%</text>',

    '      <text x="34" y="358" fill="var(--diag-ink)" font-size="12">• Top-p(0.95) 仍放进 t₂(4.6%)；Min-p(0.10) 只留 t₁</text>',
    '      <text x="34" y="376" fill="var(--diag-ink-muted)" font-size="12">• 高置信时刻绝不因凑累计概率而混入离谱次选</text>',

    '      <!-- Bottom Right: Flat Distribution (Creative / Uncertain) -->',
    '      <rect x="388" y="120" width="354" height="266" rx="8" fill="var(--diag-slate)" stroke="var(--diag-slate-stroke)" stroke-width="1.4" />',
    '      <text x="404" y="144" fill="var(--diag-ink)" font-size="13" font-weight="700">场景 B：高不确定创意续写（p_max = 30.9%）</text>',
    '      <text x="404" y="164" fill="var(--diag-ink-muted)" font-size="12">Min-p(0.10) 门槛自动降至 3.09% → 保留 5 个好词</text>',

    '      <rect x="404" y="180" width="322" height="156" rx="4" fill="var(--diag-bg)" stroke="var(--diag-slate-stroke)" stroke-width="1" />',
    '      <!-- Scale: 35% = 115px so bars are clear! 30.9%->102, 25.3%->83, 18.7%->62, 13.9%->46, 9.3%->31, 1.9%->6 -->',
    '      <rect x="416" y="214" width="38" height="102" rx="3" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.3" />',
    '      <text x="435" y="208" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">30.9%</text>',
    '      <text x="435" y="331" text-anchor="middle" fill="var(--diag-ink)" font-size="12">t₁</text>',

    '      <rect x="466" y="233" width="38" height="83" rx="3" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.3" />',
    '      <text x="485" y="227" text-anchor="middle" fill="var(--diag-ink)" font-size="12">25.3%</text>',
    '      <text x="485" y="331" text-anchor="middle" fill="var(--diag-ink)" font-size="12">t₂</text>',

    '      <rect x="516" y="254" width="38" height="62" rx="3" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.3" />',
    '      <text x="535" y="248" text-anchor="middle" fill="var(--diag-ink)" font-size="12">18.7%</text>',
    '      <text x="535" y="331" text-anchor="middle" fill="var(--diag-ink)" font-size="12">t₃</text>',

    '      <rect x="566" y="270" width="38" height="46" rx="3" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.3" />',
    '      <text x="585" y="264" text-anchor="middle" fill="var(--diag-ink)" font-size="12">13.9%</text>',
    '      <text x="585" y="331" text-anchor="middle" fill="var(--diag-ink)" font-size="12">t₄</text>',

    '      <rect x="616" y="285" width="38" height="31" rx="3" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.3" />',
    '      <text x="635" y="279" text-anchor="middle" fill="var(--diag-ink)" font-size="12">9.3%</text>',
    '      <text x="635" y="331" text-anchor="middle" fill="var(--diag-ink)" font-size="12">t₅</text>',

    '      <rect x="666" y="310" width="38" height="6" rx="2" fill="var(--diag-coral)" stroke="var(--diag-coral-stroke)" stroke-width="1.2" />',
    '      <text x="685" y="299" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">1.9%</text>',
    '      <text x="685" y="331" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">t₆</text>',

    '      <!-- Min-p threshold line at 3.09% -> 316 - 10 = 306 -->',
    '      <line x1="408" y1="306" x2="720" y2="306" stroke="var(--diag-amber-stroke)" stroke-width="2" stroke-dasharray="6,3" />',
    '      <line x1="712" y1="210" x2="712" y2="306" stroke="var(--diag-amber-stroke)" stroke-width="1.3" stroke-dasharray="3,2" />',
    '      <circle cx="712" cy="306" r="2.5" fill="var(--diag-amber-stroke)" />',
    '      <text x="716" y="204" text-anchor="end" fill="var(--diag-ink)" font-size="12" font-weight="700">Min-p 线 = 3.09%</text>',

    '      <text x="404" y="358" fill="var(--diag-ink)" font-size="12">• 保留全部 5 个高质分支 {t₁..t₅}，精准剪掉 1.9% 噪音</text>',
    '      <text x="404" y="376" fill="var(--diag-ink-muted)" font-size="12">• 高温下既保住表达多样性，又不触发尾部乱码崩塌</text>',
    '    </svg>',
    '  </div>',
    '  <figcaption class="diagram-caption">图 F1-2：解码采样五步管线（上）及 Min-p 在高置信与高不确定两种分布下自动升降阈值的对比（下）——绿色为保留候选，珊瑚色为截断淘汰词。</figcaption>',
    '</figure>',

    '<h3 id="f1-lab-sampling">交互实验室 Lab 0A：Logits 温度缩放与 Top-k / Top-p / Min-p 实时探索</h3>',
    '<p>纸上算公式不如亲手拨动滑块：在下方嵌入的 <strong>Lab 0A（采样分布与香农熵实验室）</strong> 中，你可以切换代码补全、事实问答与中文创意续写三套真实 Logits 场景，实时观察调整 <code>Temperature</code>、<code>Top-k</code>、<code>Top-p</code>、<code>Min-p</code> 与 <code>Repetition Penalty</code> 后，哪些候选词被精准剪枝、香农熵 <code>H</code> 与等效候选数 <code>2^H</code> 如何联动变化：</p>',
    '<div class="lab-mount" data-lab="lab-sampling"></div>',

    '<h2 id="f1-code">五、可运行代码实战：分词 Fertility 诊断与手写多策略采样器</h2>',
    '<p>下面两段零魔法、可直接粘贴运行的 Python 脚本分别对应本章的两大核心工具：（1）诊断任意业务文本在多词表下的 Token 成本与 Chat Template 双 BOS / 停止符风险；（2）仅用纯 Python + NumPy 完整实现生产级 Temperature + 重复惩罚 + Top-k + Top-p + Min-p 采样与 <code>logprobs</code> 统计。</p>',

    '<div class="code-tabs" data-code-tabs>',
    '  <div class="code-tablist" role="tablist" aria-label="分词 Fertility 诊断脚本与手写多策略采样器">',
    '    <button type="button" role="tab" aria-selected="true">分词 Fertility 与 Chat Template 体检 (python)</button>',
    '    <button type="button" role="tab" aria-selected="false">纯 NumPy 完整采样管线：Temp/Top-k/Top-p/Min-p (python)</button>',
    '  </div>',
    '  <div class="code-tab-panel" role="tabpanel">',
    '    <pre class="code-block" data-title="tokenizer_fertility_inspector.py"><code data-lang="python">"""检查不同词表的 Fertility/BPT，并验证 Chat Template 双 BOS 与停止符配置。"""\n' +
    'from __future__ import annotations\n' +
    '\n' +
    'SAMPLES = {\n' +
    '    "english": "Large language models convert text into integer token IDs before attention.",\n' +
    '    "chinese": "大模型推理引擎的核心瓶颈往往不是算力，而是显存带宽与上下文前缀缓存命中率。",\n' +
    '    "python":  "def softmax(xs):\\n    m = max(xs)\\n    exps = [math.exp(x - m) for x in xs]\\n    return [e / sum(exps) for e in exps]",\n' +
    '    "numbers": "order_id=20261226009812 amount=14901.75 latency_ms=23.48",\n' +
    '}\n' +
    '\n' +
    'def inspect_with_tiktoken() -&gt; None:\n' +
    '    try:\n' +
    '        import tiktoken\n' +
    '    except ImportError:\n' +
    '        print("提示：运行 `pip install tiktoken` 可直接对比 cl100k_base 与 o200k_base")\n' +
    '        return\n' +
    '    for enc_name in ("cl100k_base", "o200k_base"):\n' +
    '        enc = tiktoken.get_encoding(enc_name)\n' +
    '        print(f"=== {enc_name} (vocab={enc.n_vocab:,}) ===")\n' +
    '        for tag, text in SAMPLES.items():\n' +
    '            ids = enc.encode(text)\n' +
    '            n_bytes = len(text.encode("utf-8"))\n' +
    '            bpt = n_bytes / max(len(ids), 1)\n' +
    '            print(f"  {tag:&lt;8} | chars={len(text):&gt;3} | bytes={n_bytes:&gt;3} | tokens={len(ids):&gt;3} | BPT={bpt:.2f}")\n' +
    '\n' +
    'def audit_chat_template_safety(model_id: str = "Qwen/Qwen2.5-7B-Instruct") -&gt; None:\n' +
    '    """演示 apply_chat_template 正确姿势：严防 Double-BOS 并打印 stop_token_ids。"""\n' +
    '    try:\n' +
    '        from transformers import AutoTokenizer\n' +
    '    except ImportError:\n' +
    '        print("提示：安装 transformers 后可本地拉取任意开源模型 tokenizer_config.json 体检")\n' +
    '        return\n' +
    '    tok = AutoTokenizer.from_pretrained(model_id)\n' +
    '    msgs = [\n' +
    '        {"role": "system", "content": "你是严谨的后端架构师。"},\n' +
    '        {"role": "user", "content": "一句话解释什么是 KV Cache。"},\n' +
    '    ]\n' +
    '    rendered = tok.apply_chat_template(msgs, tokenize=False, add_generation_prompt=True)\n' +
    '    # 关键：rendered 已含模板特殊符，二次编码必须关闭 add_special_tokens 避免双 BOS！\n' +
    '    ids_safe = tok.encode(rendered, add_special_tokens=False)\n' +
    '    ids_buggy = tok.encode(rendered, add_special_tokens=True)\n' +
    '    if tok.bos_token_id is not None and ids_buggy[:2] == [tok.bos_token_id, tok.bos_token_id]:\n' +
    '        print("[WARN] 检测到 Double-BOS Bug！必须传 add_special_tokens=False")\n' +
    '    print("Rendered preview:\\n", repr(rendered))\n' +
    '    print("Safe token count:", len(ids_safe), "| eos_token_id:", tok.eos_token_id)\n' +
    '\n' +
    'if __name__ == "__main__":\n' +
    '    inspect_with_tiktoken()\n' +
    '    # audit_chat_template_safety("Qwen/Qwen2.5-7B-Instruct")</code></pre>',
    '  </div>',
    '  <div class="code-tab-panel" role="tabpanel" hidden>',
    '    <pre class="code-block" data-title="sampling_from_logits.py"><code data-lang="python">"""纯 NumPy 实现标准解码采样管线：Penalty -&gt; Temperature -&gt; Top-k -&gt; Top-p -&gt; Min-p。"""\n' +
    'from __future__ import annotations\n' +
    'import math\n' +
    'import numpy as np\n' +
    '\n' +
    'def sample_next_token(\n' +
    '    logits: np.ndarray,\n' +
    '    seen_counts: dict[int, int] | None = None,\n' +
    '    temperature: float = 0.8,\n' +
    '    top_k: int = 0,\n' +
    '    top_p: float = 0.95,\n' +
    '    min_p: float = 0.05,\n' +
    '    repetition_penalty: float = 1.0,\n' +
    '    frequency_penalty: float = 0.0,\n' +
    '    presence_penalty: float = 0.0,\n' +
    '    seed: int = 42,\n' +
    ') -&gt; tuple[int, dict[str, float]]:\n' +
    '    z = logits.astype(np.float64).copy()\n' +
    '    # 1. 在 Softmax 之前施加重复惩罚（注意负 Logit 必须乘以 penalty 才会变得更负！）\n' +
    '    if seen_counts:\n' +
    '        for tid, cnt in seen_counts.items():\n' +
    '            if cnt &lt;= 0 or tid &gt;= len(z):\n' +
    '                continue\n' +
    '            if repetition_penalty != 1.0:\n' +
    '                z[tid] = z[tid] / repetition_penalty if z[tid] &gt; 0 else z[tid] * repetition_penalty\n' +
    '            z[tid] -= frequency_penalty * cnt + presence_penalty\n' +
    '\n' +
    '    # 2. 贪心快速路径（T &lt;= 0）\n' +
    '    if temperature &lt;= 1e-6:\n' +
    '        best = int(np.argmax(z))\n' +
    '        return best, {"prob": 1.0, "logprob": 0.0, "entropy_bits": 0.0, "kept": 1}\n' +
    '\n' +
    '    # 3. 数值稳定的温度缩放 Softmax（先减 max 防 exp 上溢）\n' +
    '    scaled = z / temperature\n' +
    '    scaled -= np.max(scaled)\n' +
    '    probs = np.exp(scaled)\n' +
    '    probs /= np.sum(probs)\n' +
    '\n' +
    '    # 4. 依次执行 Top-k -&gt; Top-p (Nucleus) -&gt; Min-p 自适应滤波\n' +
    '    order = np.argsort(-probs)\n' +
    '    keep = np.ones_like(probs, dtype=bool)\n' +
    '    if 0 &lt; top_k &lt; len(probs):\n' +
    '        keep[order[top_k:]] = False\n' +
    '    if 0.0 &lt; top_p &lt; 1.0:\n' +
    '        sorted_p = probs[order]\n' +
    '        cum_p = np.cumsum(sorted_p)\n' +
    '        # 保留首次达到/超过 top_p 的那个边界 Token（右移一位判定）\n' +
    '        drop_sorted = (cum_p - sorted_p) &gt;= top_p\n' +
    '        drop_sorted[0] = False  # 永远至少保留概率最高词\n' +
    '        keep[order[drop_sorted]] = False\n' +
    '    if min_p &gt; 0.0:\n' +
    '        threshold = min_p * float(np.max(probs))\n' +
    '        keep &amp;= (probs &gt;= threshold)\n' +
    '        keep[order[0]] = True\n' +
    '\n' +
    '    # 5. 重归一化并按 seed 执行多项式采样 + 计算香农熵与 logprob\n' +
    '    filtered = np.where(keep, probs, 0.0)\n' +
    '    filtered /= np.sum(filtered)\n' +
    '    rng = np.random.default_rng(seed)\n' +
    '    chosen = int(rng.choice(len(filtered), p=filtered))\n' +
    '    nz = filtered[filtered &gt; 0]\n' +
    '    entropy = float(-np.sum(nz * np.log2(nz)))\n' +
    '    return chosen, {\n' +
    '        "prob": round(float(filtered[chosen]), 4),\n' +
    '        "logprob": round(math.log(float(filtered[chosen])), 4),\n' +
    '        "entropy_bits": round(entropy, 3),\n' +
    '        "kept": int(np.sum(keep)),\n' +
    '    }\n' +
    '\n' +
    'if __name__ == "__main__":\n' +
    '    vocab = ["return", "yield", "raise", "pass", "banana"]\n' +
    '    raw = np.array([5.0, 4.2, 3.0, 1.5, 0.2])\n' +
    '    idx, stats = sample_next_token(raw, temperature=1.0, top_p=0.90, min_p=0.10)\n' +
    '    print(f"Chosen={vocab[idx]!r} | stats={stats}")</code></pre>',
    '  </div>',
    '</div>',

    '<h2 id="f1-runbook">六、线上排障 Runbook 与高频工程陷阱</h2>',
    '<p>当业务接入大模型出现账单异常、输出失控或质量莫名下滑时，先查以下五项最常见的分词与采样一线故障：</p>',

    '<div class="runbook-box">',
    '  <p class="runbook-title">ON-CALL RUNBOOK · 分词、Chat Template 与解码采样排障矩阵</p>',
    '  <div class="data-table-wrap">',
    '    <table class="data-table runbook-table">',
    '      <thead>',
    '        <tr><th scope="col">线上症状</th><th scope="col">第一定位信号</th><th scope="col">底层根因</th><th scope="col">止损与修复动作</th></tr>',
    '      </thead>',
    '      <tbody>',
    '        <tr><td><strong>模型答完后自问自答无限循环直至撞满 <code>max_tokens</code></strong></td><td>原始输出文本中出现裸露的 <code>&lt;|im_end|&gt;</code>、<code>user:</code> 或 <code>&lt;|eot_id|&gt;</code></td><td>推理引擎漏配该模型 Chat Template 的轮次结束符（EOT），只配了预训练 EOS</td><td>在 <code>stop_token_ids</code> 显式补全模型专属 EOT ID（如 Qwen <code>151645</code>、Llama-3 <code>128009</code>）</td></tr>',
    '        <tr><td><strong>中文或代码 JSON 账单比估算暴涨 2–3&times;</strong></td><td>对比 <code>len(text)</code> 与响应 <code>usage.prompt_tokens</code>，发现中文 <code>&gt;1.2 tok/字</code></td><td>选用了早期英文偏置小词表（32K）或传入了大量未压缩的空白缩进/Base64 载荷</td><td>切换到 128K–200K 现代多语词表模型，并对 JSON 载荷执行 <code>separators=(",", ":")</code> 紧凑序列化</td></tr>',
    '        <tr><td><strong>自部署开源模型效果明显低于官方 Demo</strong></td><td>打印送入模型的完整 Token ID 前 5 位与模板字符串</td><td>手动拼接提示词缺少换行，或 <code>apply_chat_template</code> 后未关 <code>add_special_tokens</code> 导致 <strong>Double-BOS</strong></td><td>严格使用官方 <code>tokenizer_config.json</code> 模板，二次 <code>encode</code> 一律设 <code>add_special_tokens=False</code></td></tr>',
    '        <tr><td><strong>设了 <code>temperature = 0</code> 和固定 <code>seed</code>，多次调用结果仍偶尔不一致</strong></td><td>检查 <code>logprobs</code> 发现前两名候选词概率极其接近（如 <code>49.8% vs 50.2%</code>）</td><td>服务端动态连续批处理导致 GEMM 规约顺序随并发批大小微变，FP16/BF16 浮点误差翻转 <code>argmax</code></td><td>业务上不要依赖“绝对比特级确定输出”；结构化提取改用严格 JSON Schema 约束解码（见 <a class="cross-link" href="#c1">C1</a>）</td></tr>',
    '        <tr><td><strong>长对话复读机循环，或 JSON 键值被莫名跳过</strong></td><td>复读时 <code>repetition_penalty = 1.0</code>；JSON 缺引号时 <code>repetition_penalty &gt; 1.2</code></td><td>过高重复惩罚会误伤合法高频语法符（如 <code>"</code>、<code>,</code>、<code>}</code>、<code>return</code>）</td><td>结构化输出将 <code>repetition_penalty</code> 保持在 <code>1.0–1.05</code>，改用轻度 <code>frequency_penalty</code>（<code>0.1–0.3</code>）防复读</td></tr>',
    '      </tbody>',
    '    </table>',
    '  </div>',
    '</div>',

    '<details class="optional-deep deep-runbook">',
    '  <summary>实战排障技巧：3 行代码审计推理服务端“真实吃进去的 Token 序列”</summary>',
    '  <div class="optional-deep-body">',
    '    <p>排查任何“模型发疯 / 工具调用格式崩坏 / 缓存不命中”问题时，最忌讳只看业务代码里的 <code>messages</code> 列表。请直接在本地用与服务端同版本的 <code>AutoTokenizer</code> 打印两样东西：（1）<code>repr(tokenizer.apply_chat_template(messages, tokenize=False, add_generation_prompt=True))</code>，逐字符核对换行符、角色标签和 <code>&lt;|im_end|&gt;</code>；（2）把输出的 Token ID 用 <code>[tokenizer.decode([i]) for i in ids]</code> 逐块摊开，检查有没有双 BOS、异常切碎的特殊标签或无意义的空白 Token 爆炸。90% 的“模型变傻”悬案都能在 2 分钟内水落石出。</p>',
    '  </div>',
    '</details>',

    '<div class="pitfall-box">',
    '  <p class="callout-title">分词与解码采样五大高频工程误区</p>',
    '  <ul>',
    '    <li><strong>误区 1：“1 个 Token 大约等于 1 个汉字或 1 个英文单词。”</strong> 证伪：在现代 Qwen2.5/3 或 <code>o200k_base</code> 词表上，1 个 Token 可承载 <strong><code>~1.5</code> 个常用汉字</strong>或 <code>~0.78</code> 个英文词；而在旧 32K 词表上 1 个生僻汉字会被拆成 <strong><code>3</code> 个字节 Token</strong>——不看具体词表拍脑袋估 Token 数误差可达 <code>300%</code>。</li>',
    '    <li><strong>误区 2：“设 <code>temperature = 0</code> 就能保证生产 API 100% 每次返回逐字相同的结果。”</strong> 证伪：除浮点并行归约非结合性外，MoE 模型的批内专家容量路由（见 <a class="cross-link" href="#b1">B1</a>）也会引入微小数值差异，只要前两名 Logit 足够接近就会触发分叉。</li>',
    '    <li><strong>误区 3：“词表越大，模型推理一定越快、越省显存。”</strong> 证伪：对 <code>1B–3B</code> 端侧小模型，<code>256K</code> 词表仅 Embedding + LM-Head 就可能吃掉 <code>30–50%</code> 参数量，且每步 Decode 都要把庞大的 <code>W_out [d, V]</code> 扫一遍，反而拖慢小模型吐字速度。</li>',
    '    <li><strong>误区 4：“靠调低 <code>temperature = 0.1</code> + Prompt 写‘请严格输出 JSON’，就能保证 100% 合法 JSON。”</strong> 证伪：采样参数只改变概率权重，不改变词表可行域；百万次调用中模型仍可能吐出多余的 Markdown 代码围栏 <code>```json</code> 或漏写右括号。生产级 100% 合法结构化输出必须靠解码期词表位掩码（Structured Outputs / XGrammar-2，见 <a class="cross-link" href="#c1">C1</a> 与 <a class="cross-link" href="#c7">C7</a>）。</li>',
    '    <li><strong>误区 5：“<code>encode(decode(token_ids))</code> 永远等于原始的 <code>token_ids</code>。”</strong> 证伪：由于 BPE 贪心合并跨边界重组，拼接文本重分词常常改变切分边界（BPE Token Drift）；在多轮 RL 训练与严格前缀缓存复用中必须直传原始 Token ID。</li>',
    '  </ul>',
    '</div>',

    '<h2 id="f1-wrapup">七、本章速查、小结、思考题与参考文献</h2>',
    '<h3 id="f1-cheatsheet">1. 分词、模板与采样速查表</h3>',
    '<div class="cheatsheet-box">',
    '  <div class="data-table-wrap">',
    '    <table class="cheatsheet-table">',
    '      <thead>',
    '        <tr><th scope="col">工程场景 / 核心概念</th><th scope="col">推荐配置或精确规律</th><th scope="col">避坑要点</th></tr>',
    '      </thead>',
    '      <tbody>',
    '        <tr><td><strong>现代词表规模甜蜜点</strong></td><td><code>128K–250K</code>（Llama-3 <code>128K</code> / Qwen2.5–3 <code>152K</code> / GPT-4o <code>200K</code> / Qwen3.5–4 <code>250K</code>）</td><td>小模型宜开启 Weight Tying，训练期用 Chunked CE 防 <code>[B,S,V]</code> 显存尖峰</td></tr>',
    '        <tr><td><strong>Chat Template 渲染</strong></td><td><code>apply_chat_template(..., add_generation_prompt=True)</code></td><td>二次 <code>encode</code> 必设 <code>add_special_tokens=False</code> 防 Double-BOS；<code>TRL v1.20</code> 自动补齐模板 EOT</td></tr>',
    '        <tr><td><strong>代码 / SQL / 工具调用采样</strong></td><td><code>T = 0.0–0.2</code>，<code>top_p = 0.95</code>，<code>rep_penalty = 1.0</code></td><td>严禁对 JSON/代码开高重复惩罚，否则误杀引号与括号</td></tr>',
    '        <tr><td><strong>通用对话 / 创意写作采样</strong></td><td><code>T = 0.7–1.1</code> + <code>min_p = 0.05–0.10</code></td><td>Min-p 按 <code>p_max</code> 动态设阈值，高温下稳健度显著优于固定 Top-p</td></tr>',
    '        <tr><td><strong>置信度与幻觉探测</strong></td><td>开启 API <code>logprobs = True, top_logprobs = 5</code></td><td>计算单步熵 <code>H</code> 或关键字段平均 <code>logprob</code>，低置信自动触发人工/重检索</td></tr>',
    '      </tbody>',
    '    </table>',
    '  </div>',
    '</div>',

    '<div class="chapter-summary">',
    '  <h3 id="f1-summary">2. 本章小结</h3>',
    '  <ul>',
    '    <li>现代大模型以 <strong>UTF-8 字节级 BPE / Unigram</strong> 在字符与整词之间取得最优折中，消除 <code>&lt;unk&gt;</code>；不同词表的 <code>Fertility</code> 与 <code>BPT</code> 差异会同步放大 API 费用、KV Cache 显存和延迟，扩表则须权衡 <code>V &middot; d_model</code> 权重与 <code>[B, S, V]</code> Softmax 开销。</li>',
    '    <li>多轮对话与工具调用的本质是 <strong>Chat Template + 特殊控制符</strong> 拼装的一维 Token 流；务必坚持 <code>apply_chat_template</code>、防范 Double-BOS，并配置完整的 EOT 停止符。</li>',
    '    <li>解码采样管线通过重复惩罚、温度缩放 <code>z_i / T</code> 与 <strong>Top-k / Top-p / Min-p</strong> 重塑分布——拿到这一串输入与输出 Token ID 后，下一章 <a class="cross-link" href="#f2">F2 标准 Transformer 与 KV Cache</a> 将正式揭开模型内部究竟如何把整数序列变成 Logits。</li>',
    '  </ul>',
    '</div>',

    '<h3 id="f1-questions">3. 思考题</h3>',
    '<div class="thought-questions">',
    '  <ol>',
    '    <li><span class="badge-diff">★☆☆</span> 某团队需要为一份 <code>30,000</code> 汉字的中文合同做摘要。模型 A（词表 A，中文平均 <code>0.60 tok/汉字</code>）输入定价 <code>$1.50 / 1M tokens</code>；模型 B（词表 B，中文平均 <code>1.50 tok/汉字</code>）输入定价 <code>$0.80 / 1M tokens</code>。不考虑输出费用，单看这份合同的输入成本，哪款模型实际更便宜？相差多少？',
    '      <details><summary>展开参考思路</summary><p>模型 A 消耗 <code>30,000 &times; 0.60 = 18,000</code> tokens，输入费用为 <code>0.018 &times; $1.50 = $0.0270</code>；模型 B 消耗 <code>30,000 &times; 1.50 = 45,000</code> tokens，输入费用为 <code>0.045 &times; $0.80 = $0.0360</code>！尽管模型 B 的纸面百万 Token 单价便宜了近一半，但因为中文词表压缩率低 <code>2.5&times;</code>，实际总账单反而比模型 A <strong>贵了 <code>33.3%</code></strong>（且占用的上下文窗口和 KV Cache 显存也多出 <code>2.5&times;</code>）。</p></details>',
    '    </li>',
    '    <li><span class="badge-diff">★☆☆</span> 一款 <code>1.5B</code> 端侧小模型（<code>d_model = 1,536</code>）如果采用 <code>V = 152,064</code> 的大词表，分别计算“开启 Weight Tying（<code>W_out = W_E^T</code>）”与“不开启 Weight Tying”两种情况下，词表参数量占整模型 <code>1.5B</code> 参数的比例各是多少？',
    '      <details><summary>展开参考思路</summary><p>单张词表矩阵参数量 <code>P_emb = 152,064 &times; 1,536 = 233,570,304 &approx; 0.234B</code>。开启 Weight Tying 时词表仅占 <code>0.234 / 1.5 = 15.6%</code>；若不绑定，入口 <code>W_E</code> 与出口 <code>W_out</code> 两张表合计高达 <code>0.467B</code>，一口气吃掉整模型 <strong><code>31.1%</code></strong> 的参数容量（BF16 下多占 <code>467 MB</code> 显存），留给核心 Transformer 推理层的参数被严重挤压。这正是 Qwen2.5-1.5B 与 Gemma-2B 全部开启 Weight Tying 的定量原因。</p></details>',
    '    </li>',
    '    <li><span class="badge-diff">★★☆</span> 假设某一步模型预测的 4 个候选词概率为 <code>[0.88, 0.06, 0.04, 0.02]</code>。如果分别采用 <code>Top-p = 0.95</code> 与 <code>Min-p = 0.10</code>，各自会保留哪些候选词？若把温度调高使概率变为 <code>[0.36, 0.30, 0.24, 0.10]</code>，两者的保留集合又会如何变化？',
    '      <details><summary>展开参考思路</summary><p>在尖锐分布 <code>[0.88, 0.06, 0.04, 0.02]</code> 下：<code>Top-p = 0.95</code> 累加 <code>0.88 + 0.06 = 0.94 &lt; 0.95</code>，必须再纳入第 3 个词（累计 <code>0.98</code>）才停止，因此放进了 <code>{t₁, t₂, t₃}</code> 三个词；而 <code>Min-p = 0.10</code> 的动态阈值是 <code>0.10 &times; 0.88 = 0.088</code>，只有 <code>t₁ (0.88)</code> 达标，干净剔除了低概率尾词。而在平缓分布 <code>[0.36, 0.30, 0.24, 0.10]</code> 下：<code>Min-p</code> 阈值自动下调为 <code>0.10 &times; 0.36 = 0.036</code>，全部 4 个高质词 <code>{t₁, t₂, t₃, t₄}</code> 均被保留，展现出自适应门槛的优雅之处。</p></details>',
    '    </li>',
    '    <li><span class="badge-diff">★★☆</span> 某公司将一套自托管的 Qwen2.5-7B-Instruct 用于自动化代码审查，开发者为了“防止代码里重复写注释”将 <code>repetition_penalty</code> 设为了 <code>1.35</code>，同时在 Python 中手写字符串 <code>"&lt;|im_start|&gt;user\\n" + code</code> 拼接提示词。请指出这套配置至少潜藏的 <strong>3 个严重工程隐患</strong> 并给出修复方案。',
    '      <details><summary>展开参考思路</summary><p>（1）<code>repetition_penalty = 1.35</code> 会对代码中必然高频复现的合法 Token（缩进空格、括号、引号、<code>self</code>、<code>return</code>、变量名）施加严厉惩罚，导致生成语法错误甚至破坏 JSON 审查格式——应改回 <code>1.0–1.05</code>；（2）手拼字符串遗漏了结尾的 <code>&lt;|im_end|&gt;\\n&lt;|im_start|&gt;assistant\\n</code>，导致模型不知何时切换为助手回答——应一律改用 <code>tokenizer.apply_chat_template(..., add_generation_prompt=True)</code>；（3）若代码内容本身碰巧包含字面量字符串 <code>&lt;|im_end|&gt;</code>（例如审查 Prompt 处理脚本），直接拼接还会引发特殊控制符注入越狱，需要转义或隔离用户载荷。</p></details>',
    '    </li>',
    '  </ol>',
    '</div>',

    '<h3 id="f1-refs">4. 参考文献</h3>',
    '<ol class="ref-list">',
    '  <li><span class="ref-venue">ACL 2016</span> <strong>Rico Sennrich, Barry Haddow &amp; Alexandra Birch</strong>. <em>Neural Machine Translation of Rare Words with Subword Units</em>（将 BPE 子词切分引入神经网络语言模型的奠基论文）. <a href="https://arxiv.org/abs/1508.07909" target="_blank" rel="noopener noreferrer">arXiv:1508.07909</a></li>',
    '  <li><span class="ref-venue">ACL 2018</span> <strong>Taku Kudo</strong>. <em>Subword Regularization: Improving Neural Network Translation Models with Multiple Subword Candidates</em>（Unigram LM 分词与 SentencePiece 理论基石）. <a href="https://arxiv.org/abs/1804.10959" target="_blank" rel="noopener noreferrer">arXiv:1804.10959</a></li>',
    '  <li><span class="ref-venue">OpenAI 2019</span> <strong>Alec Radford et al.</strong> <em>Language Models are Unsupervised Multitask Learners</em>（GPT-2：首次系统确立 Byte-Level BPE 零 <code>&lt;unk&gt;</code> 现代分词范式）. <a href="https://cdn.openai.com/better-language-models/language_models_are_unsupervised_multitask_learners.pdf" target="_blank" rel="noopener noreferrer">OpenAI Technical Report</a></li>',
    '  <li><span class="ref-venue">OpenAI OSS</span> <strong>OpenAI</strong>. <em>tiktoken: A fast BPE tokeniser for use with OpenAI\'s models</em>（<code>cl100k_base</code> / <code>o200k_base</code> 预分词正则与高速 Rust 核心）. <a href="https://github.com/openai/tiktoken" target="_blank" rel="noopener noreferrer">github.com/openai/tiktoken</a></li>',
    '  <li><span class="ref-venue">ICLR 2020</span> <strong>Ari Holtzman et al.</strong> <em>The Curious Case of Neural Text Degeneration</em>（揭示贪心/Beam 退化问题并提出 Nucleus Top-p 核采样）. <a href="https://arxiv.org/abs/1904.09751" target="_blank" rel="noopener noreferrer">arXiv:1904.09751</a></li>',
    '  <li><span class="ref-venue">ICLR 2025</span> <strong>Minh Nguyen et al.</strong> <em>Turning Up the Heat: Min-p Sampling for Creative and Coherent LLM Outputs</em>（提出按 <code>p_max</code> 动态设阈值的 Min-p 截断算法）. <a href="https://arxiv.org/abs/2407.01082" target="_blank" rel="noopener noreferrer">arXiv:2407.01082</a></li>',
    '  <li><span class="ref-venue">arXiv 2019</span> <strong>Nitish Shirish Keskar et al.</strong> <em>CTRL: A Conditional Transformer Language Model for Controllable Generation</em>（确立乘法型 Repetition Penalty 公式）. <a href="https://arxiv.org/abs/1909.05858" target="_blank" rel="noopener noreferrer">arXiv:1909.05858</a></li>',
    '  <li><span class="ref-venue">ICML 2024</span> <strong>Gautier Dagan, Gabriel Synnaeve &amp; Baptiste Rozi&egrave;re</strong>. <em>Getting the Most out of Your Tokenizer for Pre-training and Domain Adaptation</em>（词表规模扩展、压缩效率与领域扩表系统实验）. <a href="https://arxiv.org/abs/2402.01035" target="_blank" rel="noopener noreferrer">arXiv:2402.01035</a></li>',
    '  <li><span class="ref-venue">HuggingFace Docs &amp; TRL Dec 2026</span> <strong>HuggingFace Transformers &amp; TRL v1.20.0</strong>. <em>Chat Templating &amp; Auto-EOT Guardrail</em>（<code>apply_chat_template</code> Jinja2 规范与 <code>TRL v1.20.0</code> 面向 3,000 Hub 仓库审计后的模板 EOT 自动补齐）. <a href="https://huggingface.co/docs/transformers/main/en/chat_templating" target="_blank" rel="noopener noreferrer">HF Chat Templating Docs</a> · <a href="https://github.com/huggingface/trl/releases" target="_blank" rel="noopener noreferrer">TRL Releases</a></li>',
    '  <li><span class="ref-venue">Qwen 2026 / PyTorch Dec 2026</span> <strong>Qwen3.5-Omni 250K BPE &amp; PyTorch TorchTitan</strong>: <em>Qwen3.5-Omni</em> 250K 字节级 BPE 跨语言效率提升（<a href="https://arxiv.org/abs/2604.15804" target="_blank" rel="noopener noreferrer">arXiv:2604.15804</a>）; PyTorch <em>TorchTitan v0.5.0</em>（原 <code>TorchTune</code> 已整合归并，<a href="https://github.com/pytorch/torchtitan/releases" target="_blank" rel="noopener noreferrer">TorchTitan Releases</a>）.</li>',
    '</ol>'
  ].join('\n');

  /* ------------------------------------------------------------------------
     Chapter F2: 标准 Transformer 前向传播、自回归循环与 KV Cache 第一课
     (Standard Transformer Forward Pass, Autoregressive Loop & KV Cache 101)
     ------------------------------------------------------------------------ */
  var f2Html = [
    '<div class="reading-guide">',
    '  <p class="reading-guide-title">阅读指引 · 本章定位与前置知识</p>',
    '  <ul>',
    '    <li><strong>适用角色</strong>：全体 LLM 工程师（补齐从传统软件/算法迈向大模型核心架构与推理引擎的最关键一跃）。</li>',
    '    <li><strong>前置知识</strong>：已完成 <a class="cross-link" href="#f1">F1 · 分词与采样</a>，只需知道基础矩阵乘法维度规则 <code>[M, K] &times; [K, N] &rarr; [M, N]</code> 即可顺畅通读。</li>',
    '    <li><strong>本章主线</strong>：逐层追踪一次标准 Decoder-only Transformer 前向传播中每一张张量 <code>[B, S, d]</code> 的精确维度变化；讲透训练期 Teacher Forcing、<code>ln(V)</code> 初始损失校验与 <code>PPL vs BPB</code>；从第一性原理推导推理期 <strong>Prefill vs Decode</strong> 撕裂与 <strong>KV Cache</strong> 精确字节公式，并在交互实验室（Lab 0B）与 85 行可运行 PyTorch 代码中亲手验证缓存数值等价性。</li>',
    '    <li><strong>进阶衔接</strong>：掌握本章的基准模型后，你就能零障碍读懂 <a class="cross-link" href="#b1">B1 前沿架构演进（MLA / MoE / 线性注意力）</a> 与 <a class="cross-link" href="#a3">A3 推理引擎分页调度</a>。</li>',
    '  </ul>',
    '</div>',

    '<div class="problem-opener">',
    '  <p class="problem-opener-label">OPENING ENGINEERING PUZZLE · 开篇两个决定大模型性能与成本的物理谜题</p>',
    '  <p>当你把 <a class="cross-link" href="#f1">F1</a> 切好的 Token ID 送入一台部署了 7B 模型的 GPU 服务器后，监控面板会立刻呈现两个违背传统后端直觉的怪现象：</p>',
    '  <p><strong>谜题一（吞进 2,048 个词只要 80 ms，吐出 1 个词却要 25 ms？）：</strong>在一张 48 GB L40S（<code>362 TFLOPS</code> BF16 算力、<code>864 GB/s</code> 显存带宽）上部署 Qwen2.5-7B（BF16 权重约 <code>15.2 GB</code>）。用户发来一段长达 <code>2,048</code> tokens 的代码提示词，系统仅用 <strong><code>~80 ms</code></strong> 就完成了全部理解并吐出第一个字（折合处理速率 <code>~25,600 tok/s</code>）；可紧接着每往后多生成 <strong>1 个新 Token</strong>，居然都要耗掉 <strong><code>~25 ms</code></strong>（速率骤降至 <code>40 tok/s</code>——单字耗时慢了整整 <strong>600 倍以上</strong>）！为什么读 2,048 个字只比吐 1 个字慢 3 倍？</p>',
    '  <p><strong>谜题二（关掉 <code>use_cache=False</code>，计算量为何瞬间爆炸两千倍？）：</strong>同样是 <code>2,048</code> tokens 提示词、续写 <code>512</code> tokens，如果你在测试脚本里顺手把 HuggingFace 的 <code>use_cache</code> 设为 <code>False</code>，单步计算复杂度就会从线性 <code>O(S)</code> 恶化为二次 <code>O(S&sup2;)</code>，整段 512 步生成的总注意力计算量暴增 <strong><code>2,314&times;</code></strong>！那个名为 <strong>KV Cache</strong> 的缓存里，究竟存了什么，又为何会随着并发和上下文长度把整张显卡的显存瞬间吃空？</p>',
    '</div>',

    '<h2 id="f2-anatomy">一、Decoder-Only Transformer 完整前向解剖：追踪每一步 <code>[B, S, d]</code> 张量形状</h2>',
    '<p>虽然现代开源旗舰模型动辄数百亿乃至上万亿参数，但在代码结构上，几乎所有主流自回归大语言模型（GPT / Llama / Qwen / DeepSeek / Gemma）都是极其工整的<strong>同构模块堆叠</strong>：输入 Token ID 经过一次查表变成向量，连续穿过 <code>L</code> 层结构一模一样的 <strong>Transformer Decoder Block</strong>（例如 Llama-3.1 8B 为 <code>L = 32</code> 层，Llama-3 70B 为 <code>L = 80</code> 层），最后经一次线性投影输出 <code>V</code> 维 Logits 交给 <a class="cross-link" href="#f1">F1</a> 采样器。</p>',
    '<p>读懂任何大模型论文或 PyTorch 源码的秘诀只有一条：<strong>死盯每一步的张量形状（Tensor Shape）</strong>。下面以标准现代 Llama 架构（<code>B = 2</code> 条并发请求、序列长 <code>S = 128</code>、隐藏维 <code>d = 4,096</code>、注意力头数 <code>n_h = 32</code>、KV 头数 <code>n_kv = 8</code>、每头维度 <code>d_h = 128</code>、FFN 中间维 <code>d_ff = 14,336</code>、词表 <code>V = 128,256</code>）为例，逐层核对完整张量流：</p>',

    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr>',
    '        <th scope="col">前向计算步骤</th>',
    '        <th scope="col">数学运算 / 权重矩阵</th>',
    '        <th scope="col">输出张量形状</th>',
    '        <th scope="col">直觉作用（这一步到底在干什么？）</th>',
    '      </tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>1. 词嵌入查表</strong></td><td><code>X = W_E[ids]</code>，<code>W_E: [V, d]</code></td><td><code>[B, S, d]</code></td><td>把离散整数 ID 查表映射为连续语义向量（类似哈希表按行取值，无矩阵乘）</td></tr>',
    '      <tr><td><strong>2. Pre-LN RMSNorm</strong></td><td><code>x_n = RMSNorm(X)</code></td><td><code>[B, S, d]</code></td><td>把每个 Token 向量的均方根幅值拉回 <code>1</code>，稳定深层前向幅值与反向梯度</td></tr>',
    '      <tr><td><strong>3. Q / K / V 线性投影</strong></td><td><code>Q=x_n W_Q</code>，<code>K=x_n W_K</code>，<code>V=x_n W_V</code></td><td><code>Q: [B, n_h, S, d_h]</code><br><code>K,V: [B, n_kv, S, d_h]</code></td><td>把每个词同时投影成三个角色：<strong>Query（想找什么）</strong>、<strong>Key（我有什么特征）</strong>、<strong>Value（我的内容载体）</strong>；随后对 <code>Q, K</code> 施加 RoPE 旋转位置编码（详见 <a class="cross-link" href="#b1">B1</a>）</td></tr>',
    '      <tr><td><strong>4. 因果缩放点积注意力</strong></td><td><code>softmax(QK^T/&radic;d_h + M) V</code></td><td>分数 <code>[B, n_h, S, S]</code><br>输出 <code>[B, n_h, S, d_h]</code></td><td>每个词用自己的 <code>Q</code> 去和<strong>自己及之前所有词</strong>的 <code>K</code> 做内积打分（未来位置用 <code>-&infin;</code> 掩码屏蔽），再用 Softmax 权重加权汇总对应 <code>V</code></td></tr>',
    '      <tr><td><strong>5. 拼接输出 + 残差连接</strong></td><td><code>H = X + Concat(O) W_O</code></td><td><code>[B, S, d]</code></td><td>把 <code>n_h</code> 个头的局部检索结果混合回 <code>d</code> 维，并与本层原始输入 <code>X</code> 直接相加（梯度高速公路）</td></tr>',
    '      <tr><td><strong>6. Pre-LN + SwiGLU FFN</strong></td><td><code>Y = H + (SiLU(h W_g) &odot; h W_u) W_d</code></td><td>中间 <code>[B, S, d_ff]</code><br>输出 <code>[B, S, d]</code></td><td><strong>逐 Token 独立思考</strong>（跨 Token 零交互）：将向量升维至 <code>d_ff</code> 做门控非线性变换再降回 <code>d</code> 维，承担了模型 ~<code>70–80%</code> 的参数与知识记忆</td></tr>',
    '      <tr><td><strong>7. 终层 Norm + LM Head</strong></td><td><code>Z = RMSNorm(Y_L) W_out</code></td><td><code>[B, S, V]</code></td><td>将最终隐藏态投影回词表维度 <code>V</code>，得到每个位置预测下一个词的原始 Logits</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',

    '<p>新手阅读这张表时，有三个最常冒出来的“为什么”，把它们一次想通，Transformer 在你眼里就彻底透明了：</p>',
    '<ul>',
    '  <li><strong>为什么注意力点积一定要除以 <code>&radic;d_h</code>？</strong>如果 <code>q</code> 和 <code>k</code> 的每个分量都是均值为 <code>0</code>、方差为 <code>1</code> 的独立随机变量，那么 <code>d_h = 128</code> 维点积 <code>q &middot; k = &sum;_{i=1}^{128} q_i k_i</code> 的方差会膨胀到 <code>128</code>（标准差高达 <code>11.3</code>）！如此巨大的数值送进 Softmax 后，最大值对应的概率会瞬间贴死 <code>1.0</code>、其余全变 <code>0.0</code>，导致反向传播梯度彻底消失。除以 <code>&radic;d_h</code> 恰好把方差精确拉回 <code>1.0</code>。</li>',
    '  <li><strong>为什么现代大模型全部采用 Pre-LN 而非 2017 原版论文的 Post-LN？</strong>原始 Transformer 把 LayerNorm 放在残差加法<strong>之后</strong>（<code>x_{l+1} = LN(x_l + F(x_l))</code>），梯度反向穿过 80 层时必须经过 80 次归一化雅可比矩阵连乘，极易在训练初期失稳；<strong>Pre-LN</strong>（<code>x_{l+1} = x_l + F(RMSNorm(x_l))</code>）在主干道上留出了一条没有任何非线性遮挡的恒等直通车（<code>+</code>），让梯度直抵底层，使百层大模型得以稳定收敛。</li>',
    '  <li><strong>什么是权重绑定（Weight Tying，<code>W_out = W_E^T</code>）？</strong>入口 Embedding <code>W_E [V, d]</code> 把 Token ID 变成向量，出口 LM Head <code>W_out [d, V]</code> 把向量变回 Token 得分，两者互为转置对称。在小模型（<code>0.5B–3B</code>）或超大词表模型（如 Gemma <code>256K</code>）中共享同一份矩阵能直接省掉数亿参数；而在 <code>7B–70B+</code> 大模型中，解绑 <code>W_E</code> 与 <code>W_out</code> 允许输入表征与输出分类器各司其职，带来稳定的损失收益。</li>',
    '</ul>',

    '<figure class="diagram-figure">',
    '  <div class="diagram-scroll">',
    '    <svg class="tech-diagram" viewBox="0 0 760 440" role="img" aria-label="图 F2-1：现代 Decoder-only Transformer 单层前向传播张量形状流、因果注意力下三角掩码与训练期右移一位交叉熵目标">',
    '      <defs>',
    '        <marker id="f2-fig1-arrow-solid" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-ink)" />',
    '        </marker>',
    '        <marker id="f2-fig1-arrow-dashed" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-line)" />',
    '        </marker>',
    '      </defs>',
    '      <rect x="0" y="0" width="760" height="440" rx="6" fill="var(--diag-bg)" />',
    '      <text x="380" y="26" text-anchor="middle" fill="var(--diag-ink)" font-size="15" font-weight="700">标准 Decoder-Only Transformer 张量解剖（左）与因果掩码 / Teacher Forcing（右）</text>',

    '      <!-- Left Panel: Transformer Forward Flow -->',
    '      <rect x="16" y="40" width="386" height="384" rx="8" fill="var(--diag-slate)" stroke="var(--diag-slate-stroke)" stroke-width="1.4" />',
    '      <text x="32" y="62" fill="var(--diag-ink)" font-size="13" font-weight="700">Pre-LN Transformer 前向主干（L 层堆叠）</text>',

    '      <!-- Input & Embedding -->',
    '      <rect x="64" y="72" width="290" height="34" rx="5" fill="var(--diag-bg)" stroke="var(--diag-slate-stroke)" stroke-width="1.2" />',
    '      <text x="209" y="94" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">Token IDs [B, S] → W_E 查表 → X [B, S, d]</text>',

    '      <line x1="209" y1="106" x2="209" y2="122" stroke="var(--diag-ink)" stroke-width="1.8" marker-end="url(#f2-fig1-arrow-solid)" />',

    '      <!-- Residual bypass 1 (left rail) -->',
    '      <path d="M 209 114 L 34 114 L 34 226 L 191 226" fill="none" stroke="var(--diag-green-stroke)" stroke-width="2" stroke-dasharray="5,3" marker-end="url(#f2-fig1-arrow-solid)" />',
    '      <text x="42" y="176" fill="var(--diag-ink-muted)" font-size="12" font-weight="600">残差</text>',

    '      <!-- Attention Sub-block -->',
    '      <rect x="74" y="126" width="270" height="82" rx="6" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.4" />',
    '      <text x="209" y="147" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">RMSNorm → QKV 投影 + RoPE</text>',
    '      <text x="209" y="167" text-anchor="middle" fill="var(--diag-ink)" font-size="12">Causal Attn: softmax(QKᵀ/√d_h + M)·V</text>',
    '      <text x="209" y="187" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">跨 Token 信息路由 → Concat W_O [B, S, d]</text>',

    '      <!-- Residual Add 1 -->',
    '      <circle cx="209" cy="226" r="11" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.5" />',
    '      <text x="209" y="231" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="700">+</text>',
    '      <line x1="209" y1="208" x2="209" y2="215" stroke="var(--diag-ink)" stroke-width="1.6" />',

    '      <line x1="209" y1="237" x2="209" y2="253" stroke="var(--diag-ink)" stroke-width="1.8" marker-end="url(#f2-fig1-arrow-solid)" />',

    '      <!-- Residual bypass 2 -->',
    '      <path d="M 209 245 L 34 245 L 34 342 L 191 342" fill="none" stroke="var(--diag-green-stroke)" stroke-width="2" stroke-dasharray="5,3" marker-end="url(#f2-fig1-arrow-solid)" />',

    '      <!-- FFN Sub-block -->',
    '      <rect x="74" y="257" width="270" height="68" rx="6" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.4" />',
    '      <text x="209" y="278" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">RMSNorm → SwiGLU FFN (W_g, W_u, W_d)</text>',
    '      <text x="209" y="298" text-anchor="middle" fill="var(--diag-ink)" font-size="12">[B, S, d] → [B, S, d_ff] → [B, S, d]</text>',
    '      <text x="209" y="316" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">逐 Token 独立非线性计算（~75% 模型权重）</text>',

    '      <!-- Residual Add 2 -->',
    '      <circle cx="209" cy="342" r="11" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.5" />',
    '      <text x="209" y="347" text-anchor="middle" fill="var(--diag-ink)" font-size="14" font-weight="700">+</text>',
    '      <line x1="209" y1="325" x2="209" y2="331" stroke="var(--diag-ink)" stroke-width="1.6" />',

    '      <line x1="209" y1="353" x2="209" y2="370" stroke="var(--diag-ink)" stroke-width="1.8" marker-end="url(#f2-fig1-arrow-solid)" />',

    '      <!-- Output LM Head -->',
    '      <rect x="64" y="374" width="290" height="38" rx="5" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.4" />',
    '      <text x="209" y="398" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">×L 层后 Final Norm → W_out → Logits [B, S, V]</text>',

    '      <!-- Right Top Panel: Causal Mask Matrix -->',
    '      <rect x="418" y="40" width="326" height="214" rx="8" fill="var(--diag-slate)" stroke="var(--diag-slate-stroke)" stroke-width="1.4" />',
    '      <text x="434" y="62" fill="var(--diag-ink)" font-size="13" font-weight="700">因果掩码 M（严禁偷看未来 Token）</text>',
    '      <text x="434" y="80" fill="var(--diag-ink-muted)" font-size="12">行 = Query 位置，列 = Key 位置（上三角填 -∞）</text>',

    '      <!-- Matrix Headers -->',
    '      <text x="530" y="102" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">K:我</text>',
    '      <text x="580" y="102" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">K:爱</text>',
    '      <text x="630" y="102" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">K:写</text>',
    '      <text x="680" y="102" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">K:码</text>',

    '      <!-- Row 0 -->',
    '      <text x="492" y="128" text-anchor="end" fill="var(--diag-ink)" font-size="12" font-weight="700">Q:我</text>',
    '      <rect x="508" y="110" width="44" height="26" rx="3" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" /><text x="530" y="128" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">0</text>',
    '      <rect x="558" y="110" width="44" height="26" rx="3" fill="var(--diag-coral)" stroke="var(--diag-coral-stroke)" /><text x="580" y="128" text-anchor="middle" fill="var(--diag-ink)" font-size="12">-∞</text>',
    '      <rect x="608" y="110" width="44" height="26" rx="3" fill="var(--diag-coral)" stroke="var(--diag-coral-stroke)" /><text x="630" y="128" text-anchor="middle" fill="var(--diag-ink)" font-size="12">-∞</text>',
    '      <rect x="658" y="110" width="44" height="26" rx="3" fill="var(--diag-coral)" stroke="var(--diag-coral-stroke)" /><text x="680" y="128" text-anchor="middle" fill="var(--diag-ink)" font-size="12">-∞</text>',

    '      <!-- Row 1 -->',
    '      <text x="492" y="160" text-anchor="end" fill="var(--diag-ink)" font-size="12" font-weight="700">Q:爱</text>',
    '      <rect x="508" y="142" width="44" height="26" rx="3" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" /><text x="530" y="160" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">0</text>',
    '      <rect x="558" y="142" width="44" height="26" rx="3" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" /><text x="580" y="160" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">0</text>',
    '      <rect x="608" y="142" width="44" height="26" rx="3" fill="var(--diag-coral)" stroke="var(--diag-coral-stroke)" /><text x="630" y="160" text-anchor="middle" fill="var(--diag-ink)" font-size="12">-∞</text>',
    '      <rect x="658" y="142" width="44" height="26" rx="3" fill="var(--diag-coral)" stroke="var(--diag-coral-stroke)" /><text x="680" y="160" text-anchor="middle" fill="var(--diag-ink)" font-size="12">-∞</text>',

    '      <!-- Row 2 -->',
    '      <text x="492" y="192" text-anchor="end" fill="var(--diag-ink)" font-size="12" font-weight="700">Q:写</text>',
    '      <rect x="508" y="174" width="44" height="26" rx="3" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" /><text x="530" y="192" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">0</text>',
    '      <rect x="558" y="174" width="44" height="26" rx="3" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" /><text x="580" y="192" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">0</text>',
    '      <rect x="608" y="174" width="44" height="26" rx="3" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" /><text x="630" y="192" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">0</text>',
    '      <rect x="658" y="174" width="44" height="26" rx="3" fill="var(--diag-coral)" stroke="var(--diag-coral-stroke)" /><text x="680" y="192" text-anchor="middle" fill="var(--diag-ink)" font-size="12">-∞</text>',

    '      <!-- Row 3 -->',
    '      <text x="492" y="224" text-anchor="end" fill="var(--diag-ink)" font-size="12" font-weight="700">Q:码</text>',
    '      <rect x="508" y="206" width="44" height="26" rx="3" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" /><text x="530" y="224" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">0</text>',
    '      <rect x="558" y="206" width="44" height="26" rx="3" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" /><text x="580" y="224" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">0</text>',
    '      <rect x="608" y="206" width="44" height="26" rx="3" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" /><text x="630" y="224" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">0</text>',
    '      <rect x="658" y="206" width="44" height="26" rx="3" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" /><text x="680" y="224" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">0</text>',

    '      <!-- Right Bottom Panel: Teacher Forcing Shift-by-1 -->',
    '      <rect x="418" y="268" width="326" height="156" rx="8" fill="var(--diag-slate)" stroke="var(--diag-slate-stroke)" stroke-width="1.4" />',
    '      <text x="434" y="290" fill="var(--diag-ink)" font-size="13" font-weight="700">Teacher Forcing 右移一位训练</text>',
    '      <text x="434" y="310" fill="var(--diag-ink-muted)" font-size="12">一次前向并行计算全部 S-1 个 Next-Token 损失</text>',

    '      <rect x="434" y="324" width="294" height="28" rx="4" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" />',
    '      <text x="581" y="343" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">输入 x[:-1] :  [我]   [爱]   [写]   [代]</text>',

    '      <text x="581" y="368" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">↓ 并行预测下一词（交叉熵 Loss） ↓</text>',

    '      <rect x="434" y="376" width="294" height="28" rx="4" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" />',
    '      <text x="581" y="395" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">目标 y[1:]  :  [爱]   [写]   [代]   [码]</text>',
    '    </svg>',
    '  </div>',
    '  <figcaption class="diagram-caption">图 F2-1：标准 Pre-LN Decoder-only Transformer 前向张量流（左），以及保障历史不可变与并行训练的因果下三角掩码和右移一位监督目标（右）。</figcaption>',
    '</figure>',

    '<div class="formula-card">',
    '  <div class="formula-header">',
    '    <span>因果缩放点积注意力、RMSNorm 与 SwiGLU 核心前向公式</span>',
    '    <span class="formula-tag">F2 · TRANSFORMER FORWARD</span>',
    '  </div>',
    '  <div class="formula-expr">' +
    'RMSNorm(x)    = (x / &radic;(mean(x&sup2;) + &epsilon;)) &odot; &gamma;            [无均值平移, 比 LayerNorm 更轻]\n' +
    'Attn(Q,K,V)   = softmax(Q K^T / &radic;d_h + M) &middot; V       [M_ij = 0 (i&ge;j), -&infin; (i&lt;j)]\n' +
    'SwiGLU(x)     = (SiLU(x W_gate) &odot; (x W_up)) W_down  [SiLU(u) = u / (1 + e^-u)]' +
    '</div>',
    '  <dl class="formula-legend">',
    '    <div><dt>&radic;d_h</dt><dd>缩放因子（常用 <code>d_h = 128</code> &rArr; <code>&radic;128 &approx; 11.31</code>），防止点积方差膨胀把 Softmax 推入梯度饱和区</dd></div>',
    '    <div><dt>M (Causal Mask)</dt><dd>上三角全为 <code>-&infin;</code> 的因果掩码；经 <code>exp(-&infin;) = 0</code> 保证位置 <code>i</code> 只能看 <code>0..i</code>，绝对看不到未来 Token</dd></div>',
    '    <div><dt>W_gate / W_up / W_down</dt><dd>SwiGLU 三矩阵结构，中间维通常取 <code>d_ff &approx; (8/3) d_model</code>（对齐 128/256 倍数），使总参数与传统两矩阵 <code>4 d_model</code> FFN 持平</dd></div>',
    '  </dl>',
    '  <p class="formula-intuition"><strong>架构直觉：</strong>整个 Transformer Block 只有两件事在交替发生——<strong>Attention 负责在序列轴（<code>S</code>）跨词搬运与聚合上下文</strong>，<strong>FFN 负责在通道轴（<code>d</code>）逐词独立思考与提取参数记忆</strong>，而两条残差捷径把 <code>L</code> 层串联成一条平滑的渐进式特征精炼流水线。</p>',
    '</div>',

    '<details class="optional-deep deep-derivation">',
    '  <summary>数学推导：为什么除以 &radic;d_h 精确保持单位方差，以及 Pre-LN 残差梯度恒等式</summary>',
    '  <div class="optional-deep-body">',
    '    <p>设 <code>q, k &isin; R^{d_h}</code> 的各分量独立同分布，满足 <code>E[q_m] = E[k_m] = 0</code> 且 <code>Var(q_m) = Var(k_m) = 1</code>。则点积 <code>s = &sum;_{m=1}^{d_h} q_m k_m</code> 的方差为各乘积方差之和：</p>',
    '    <div class="math-block">',
    '      <div>Var(q_m &middot; k_m) = Var(q_m) &middot; Var(k_m) = 1 &rArr; Var(&sum;_{m=1}^{d_h} q_m k_m) = d_h</div>',
    '      <div>Var(s / &radic;d_h) = (1 / d_h) &middot; Var(s) = 1.0   (精确恢复单位方差!)</div>',
    '      <div>&part;L / &part;x_0 = (&part;L / &part;x_L) &middot; [ I + &sum;_{l=0}^{L-1} (&part;F_l(x_l) / &part;x_0) ]   (Pre-LN 梯度直通项 I)</div>',
    '      <div class="math-note">Pre-LN 反向梯度里的恒等项 <code>I</code> 确保了哪怕深层网络初始化尚不完美，顶层交叉熵误差信号也能无衰减直达第 1 层与 Embedding 矩阵，极大降低了早期训练发散风险。</div>',
    '    </div>',
    '  </div>',
    '</details>',

    '<h2 id="f2-training-objective">二、自回归训练目标：Teacher Forcing、交叉熵、PPL 与词表无关 BPB</h2>',
    '<p>大语言模型预训练的核心目标惊人地纯粹——<strong>给定上文，最大化下一个真实 Token 的条件概率</strong>。借助上面那张因果下三角掩码 <code>M</code>，训练期根本不需要像推理那样一个词一个词地串行生成！因为位置 <code>t</code> 看不见 <code>t+1</code> 之后的任何真实词，我们可以把整条真实语料 <code>x_0, x_1, &hellip;, x_{S-1}</code> 一次性喂进模型（这叫做 <strong>Teacher Forcing</strong>），同时用位置 <code>0..S-2</code> 的输出 Logits 去监督预测右移一位的真实目标 <code>x_1..x_{S-1}</code>，在单次高度并行的矩阵乘法里一口气算完 <code>S - 1</code> 个样本的<strong>交叉熵损失（Cross-Entropy Loss）</strong>：</p>',
    '<ul>',
    '  <li><strong>交叉熵损失 <code>L</code></strong>：<code>L = -(1/T) &sum;_{t=1}^T ln p(x_t | x_{&lt;t})</code>（自然对数，单位为 nats）。真实下一词的预测概率越接近 <code>1.0</code>，<code>-ln(1) = 0</code> 损失越趋近零；若预测概率仅 <code>0.01</code>，惩罚高达 <code>4.61</code>。</li>',
    '  <li><strong>开跑第 0 步的黄金体检红线——<code>init loss &approx; ln(V)</code></strong>：模型刚随机初始化、尚未看到任何训练数据时，每个词的 Logits 都接近 <code>0</code>，Softmax 后均匀分配概率 <code>p_i &approx; 1 / V</code>，因此第 0 步交叉熵损失<strong>必须</strong>精准落在 <code>ln(V)</code> 附近——例如 <code>V = 32,000</code> 时为 <strong><code>10.37</code></strong>，Llama-3 <code>V = 128,256</code> 时为 <strong><code>11.76</code></strong>，Qwen2.5 <code>V = 152,064</code> 时为 <strong><code>11.93</code></strong>！如果你写的训练代码第 0 步 Loss 偏离 <code>ln(V)</code> 超过 <code>5%</code>（比如算出 <code>18.0</code> 或 <code>2.5</code>），别往下训了，一定是权重初始化方差、Label 右移对齐或 Padding 掩码写错了。</li>',
    '  <li><strong>困惑度（Perplexity, <code>PPL = exp(L)</code>）的直觉与陷阱</strong>：<code>PPL = 10</code> 意味着模型平均每一步预测下一个词时，困惑程度相当于“在 10 个等概率选项里猜”。<strong>切记：PPL 只能在词表完全相同的两个模型之间比较！</strong>如果模型 A 用 <code>32K</code> 词表、模型 B 用 <code>152K</code> 词表，同样一段文章模型 B 单 Token 承载信息更多、类别更细，单 Token 损失 <code>L</code> 与 <code>PPL</code> 往往天生更大，绝不代表模型 B 更差！</li>',
    '  <li><strong>跨词表公平标尺——BPB（Bits-Per-Byte）</strong>：将整篇文章的总负对数似然（转为以 <code>2</code> 为底的比特数 <code>NLL / ln 2</code>）除以原文的 <strong>UTF-8 总字节数</strong>（而非 Token 数），即 <code>BPB = (L / ln 2) &middot; (N_tokens / N_utf8_bytes)</code>。由于原文 UTF-8 字节数与分词器完全无关，BPB 成了评估任意跨词表语言模型压缩能力的唯一公平金标准（前沿评测体系详见 <a class="cross-link" href="#b8">B8 通用 LLM 评测</a>）。</li>',
    '</ul>',

    '<div class="compare-grid">',
    '  <div class="compare-col" data-tone="warn">',
    '    <p class="compare-col-title">Perplexity (PPL = exp(L)) · 仅限同词表内对比</p>',
    '    <ul>',
    '      <li><strong>物理含义</strong>：每个 Token 平均有效分支数（越低越好）。</li>',
    '      <li><strong>跨词表失效</strong>：词表从 <code>32K</code> 扩到 <code>152K</code>，每个 Token 包含更多字符，分类难度增加导致 PPL 上升，但整句联合概率反而更高！</li>',
    '      <li><strong>适用场景</strong>：同一基座模型不同 Checkpoint、消融实验或量化前后精度回归检查。</li>',
    '    </ul>',
    '  </div>',
    '  <div class="compare-col" data-tone="ok">',
    '    <p class="compare-col-title">Bits-Per-Byte (BPB) · 词表无关的公平标尺</p>',
    '    <ul>',
    '      <li><strong>精确公式</strong>：<code>BPB = (L / ln 2) &times; (N_tok / N_bytes) = L / (ln 2 &middot; BPT)</code>。</li>',
    '      <li><strong>物理含义</strong>：模型把原文压缩为二进制比特流时，每 1 个原始 UTF-8 字节平均需要多少比特（越低越聪明，等价于信息论香农压缩率）。</li>',
    '      <li><strong>适用场景</strong>：跨模型家族（Llama vs Qwen vs Gemma）与词表改造实验的唯一公正对比指标。</li>',
    '    </ul>',
    '  </div>',
    '</div>',

    '<details class="optional-deep deep-spec">',
    '  <summary>源码细节：PyTorch 右移一位切片与 ignore_index = -100 的精确对齐规范</summary>',
    '  <div class="optional-deep-body">',
    '    <p>在 HuggingFace Transformers 与几乎所有开源训练框架中，输入 <code>input_ids</code> 与 <code>labels</code> 传入模型时形状完全一致（均为 <code>[B, S]</code>），在计算损失的前一刻执行右移切片：<code>shift_logits = logits[:, :-1, :].contiguous()</code> 与 <code>shift_labels = labels[:, 1:].contiguous()</code>，再调用 <code>F.cross_entropy(shift_logits.view(-1, V), shift_labels.view(-1), ignore_index=-100)</code>。所有 Padding 位以及 SFT 中不参与监督的 <code>system / user</code> 提示词位均把 <code>labels</code> 置为 <code>-100</code>，切忌误把 <code>0</code> 当作忽略值（ID <code>0</code> 通常是合法词表 Token！）。</p>',
    '  </div>',
    '</details>',

    '<h2 id="f2-prefill-decode-kv">三、推理两阶段（Prefill vs Decode）与 KV Cache 第一性原理推导</h2>',
    '<p>训练结束后，模型上线面对真实用户请求，执行模式发生戏剧性分裂。因为你无法预知模型接下来要吐什么字，推理必须分成<strong>物理特性完全相反的两个阶段</strong>——这也正是解开开篇谜题一与谜题二的全部真相：</p>',

    '<ol class="step-timeline">',
    '  <li class="step-item">',
    '    <div class="step-head"><span class="step-num">01</span><span class="step-title">阶段一：Prefill（预填充 / 首字理解）</span><span class="step-badge">[B, S, d] · Compute-Bound</span></div>',
    '    <div class="step-body">用户的整段 Prompt（长度 <code>S = 2,048</code>）已全部已知！推理引擎把全部 <code>2,048</code> 个 Token 排成一张大矩阵 <code>[B, 2048, d]</code> 一次性灌进 GPU：读取 1 遍 <code>15.2 GB</code> 权重，同时与 <code>2,048</code> 个词向量相乘（极高权重复用率），把 Tensor Core 算力瞬间拉满！因此吞吐高达 <code>~25,600 tok/s</code>，<code>~80 ms</code> 就能吐出第 1 个生成词（即 <strong>TTFT</strong>），同时把这 <code>S</code> 个词在每一层算出的 <code>K</code> 与 <code>V</code> 矩阵原封不动存进显存——这就是 <strong>KV Cache</strong>。</div>',
    '  </li>',
    '  <li class="step-item">',
    '    <div class="step-head"><span class="step-num">02</span><span class="step-title">阶段二：Decode（自回归逐字解码）</span><span class="step-badge">[B, 1, d] · Memory-Bound</span></div>',
    '    <div class="step-body">吐出第 1 个新词后，必须等它采样完毕才能把它作为输入去算第 2 个词，严格串行！当 <code>batch = 1</code> 时，每步只输入<strong>单个 Token</strong> <code>[1, 1, d]</code>。可为了给这 1 个词做前向计算，GPU 仍然必须把全部 <code>15.2 GB</code> 模型权重从显存（HBM/GDDR）完整搬到片上扫一遍！在 <code>864 GB/s</code> 显卡上（实测有效带宽 ~<code>600 GB/s</code>），光搬权重就死死卡在 <code>15.2 GB / 600 GB/s &approx; 25 ms</code>——算力单元 <code>99%</code> 的时间都在发呆等数据！这就是为什么读 2,048 个词只要 80 ms，吐 1 个词却要 25 ms！</div>',
    '  </li>',
    '  <li class="step-item">',
    '    <div class="step-head"><span class="step-num">03</span><span class="step-title">为什么 KV Cache 可以安全复用且绝不改变数学结果？</span><span class="step-badge">因果掩码不变性</span></div>',
    '    <div class="step-body">回头看图 F2-1 的因果下三角掩码：过去第 <code>i</code> 个 Token 的隐藏态及其投影出的 <code>k_i, v_i</code> <strong>永远只依赖 <code>1..i</code></strong>，绝不会因为后面新生成了第 <code>S+1</code> 个词而发生任何改变！因此 Decode 第 <code>t</code> 步只需要为新词算出 <code>q_t, k_t, v_t</code>（形状 <code>[B, n_kv, 1, d_h]</code>），把 <code>k_t, v_t</code> 追加到缓存尾部变成 <code>[B, n_kv, S+t, d_h]</code>，再用单个 <code>q_t</code> 与整张缓存做一次 <code>[1, d_h] &times; [d_h, S+t]</code> 向量-矩阵乘即可，数学上与全量重算<strong>完全等价</strong>！</div>',
    '  </li>',
    '  <li class="step-item">',
    '    <div class="step-head"><span class="step-num">04</span><span class="step-title">为什么不缓存 Q，只缓存 K 和 V？</span><span class="step-badge">单步只需 q_t</span></div>',
    '    <div class="step-body">在第 <code>t</code> 步解码时，我们只需要预测第 <code>t+1</code> 个词，也就是只需要当前最后一个位置 <code>t</code> 的注意力输出——过去那些旧词的 Query（<code>q_1..q_{t-1}</code>）再也用不到了，唯有它们的 Key 与 Value 需要被最新的 <code>q_t</code> 反复检索。</div>',
    '  </li>',
    '</ol>',

    '<p><strong>定量算清开关 KV Cache 的惊人差距（解开开篇谜题二）：</strong>给定提示词 <code>S = 2,048</code>、续写 <code>T = 512</code> tokens。若关闭 KV Cache，第 <code>t</code> 步都要重算全序列 <code>S + t</code> 个词的线性层与 <code>(S + t)&sup2;</code> 注意力矩阵；开启 KV Cache 后，第 <code>t</code> 步线性层只算 <code>1</code> 个词、注意力只算 <code>1 &times; (S + t)</code> 向量点积。求和对比：总线性计算量相差 <strong><code>2,304.5&times;</code></strong>，总注意力计算量相差 <strong><code>2,314.0&times;</code></strong>！</p>',
    '<p><strong>但空间换时间是有代价的——KV Cache 精确字节公式：</strong>每多缓存 <code>1</code> 个 Token，模型必须在全部 <code>L</code> 层同时保存 <code>K</code> 和 <code>V</code> 两份张量（系数 <code>2</code>），每份有 <code>n_kv</code> 个 KV 头、每头 <code>d_h</code> 维、每元素占 <code>b_kv</code> 字节（BF16 为 <code>2 B</code>，FP8 为 <code>1 B</code>）。代入真实主流模型算一笔账，立刻就能看懂为什么业界拼命从 <strong>MHA（每头独立 KV） &rarr; GQA（多 Query 共享少 KV） &rarr; DeepSeek MLA（低秩潜变量压缩）</strong> 演进：</p>',

    '<div class="formula-card">',
    '  <div class="formula-header">',
    '    <span>单 Token KV Cache 精确显存公式与总缓存体积</span>',
    '    <span class="formula-tag">F2 · KV CACHE BYTES</span>',
    '  </div>',
    '  <div class="formula-expr">' +
    'KV_per_token = 2 &middot; L &middot; n_kv &middot; d_h &middot; b_kv            [Bytes / Token]\n' +
    'KV_total     = B &middot; (S_prompt + T_gen) &middot; KV_per_token   [随并发 B 与上下文线性膨胀]\n' +
    'Attn_FLOPs   : 无 Cache &sum; (S+t)&sup2; = O(T&middot;S&sup2; + T&sup3;)  &rarr;  有 Cache &sum; (S+t) = O(T&middot;S + T&sup2;)' +
    '</div>',
    '  <dl class="formula-legend">',
    '    <div><dt>2</dt><dd>同时存储 <code>K</code>（键）与 <code>V</code>（值）两份矩阵（注：DeepSeek MLA 仅存一份压缩潜向量 + 解耦位置键，彻底打破此公式结构，见 <a class="cross-link" href="#b1">B1</a>）</dd></div>',
    '    <div><dt>L &middot; n_kv &middot; d_h</dt><dd>层数 &times; <strong>KV 头数</strong>（GQA 下远小于 Query 头数 <code>n_h</code>！）&times; 单头维度（通常 <code>128</code>）</dd></div>',
    '    <div><dt>b_kv</dt><dd>KV 缓存存储精度：BF16/FP16 = <code>2 B</code>，FP8 KV 量化 = <code>1 B</code>，NVFP4 KV = <code>0.5625 B</code>（详见 <a class="cross-link" href="#a3">A3</a>）</dd></div>',
    '  </dl>',
    '  <p class="formula-intuition"><strong>架构演进的直接推手：</strong>把 70B 模型从 MHA（<code>64</code> 个 KV 头）改为 Llama-3 的 GQA（<code>8</code> 个 KV 头），单 Token KV 瞬间暴降 <strong><code>8&times;</code></strong>（128K 上下文从无法装机的 <code>320 GiB</code> 降到 <code>40 GiB</code>）；再进一步到 DeepSeek-V3 MLA 与混合线性注意力，更可压缩近 <strong><code>100&times;</code></strong>——这些你将在 <a class="cross-link" href="#a3">A3 推理引擎</a> 与 <a class="cross-link" href="#b1">B1 现代架构</a> 里彻底吃透。</p>',
    '</div>',

    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr>',
    '        <th scope="col">模型与注意力结构（BF16 KV）</th>',
    '        <th scope="col" class="num">L / n_h / n_kv / d_h</th>',
    '        <th scope="col" class="num">单 Token KV</th>',
    '        <th scope="col" class="num">8K 上下文 (单路)</th>',
    '        <th scope="col" class="num">128K 上下文 (单路)</th>',
    '      </tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>Qwen2.5-7B (GQA 7:1)</strong></td><td class="num">28 / 28 / <strong>4</strong> / 128</td><td class="num"><code>57,344 B</code> (56 KiB)</td><td class="num">0.44 GiB</td><td class="num"><strong>7.00 GiB</strong></td></tr>',
    '      <tr><td><strong>Llama-3.1 8B (GQA 4:1)</strong></td><td class="num">32 / 32 / <strong>8</strong> / 128</td><td class="num"><code>131,072 B</code> (128 KiB)</td><td class="num">1.00 GiB</td><td class="num"><strong>16.00 GiB</strong></td></tr>',
    '      <tr><td><strong>Llama-3 70B (GQA 8:1)</strong></td><td class="num">80 / 64 / <strong>8</strong> / 128</td><td class="num"><code>327,680 B</code> (320 KiB)</td><td class="num">2.50 GiB</td><td class="num"><strong>40.00 GiB</strong></td></tr>',
    '      <tr><td><strong>反事实 70B (传统 MHA 1:1)</strong></td><td class="num">80 / 64 / <strong>64</strong> / 128</td><td class="num"><code>2,621,440 B</code> (2.5 MiB)</td><td class="num">20.00 GiB</td><td class="num"><strong>320.00 GiB (爆炸!)</strong></td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',

    '<figure class="diagram-figure">',
    '  <div class="diagram-scroll">',
    '    <svg class="tech-diagram" viewBox="0 0 760 416" role="img" aria-label="图 F2-2：Prefill 并行矩阵计算阶段与 Decode 单 Token KV Cache 追加复用的张量维度及计算量对比">',
    '      <defs>',
    '        <marker id="f2-fig2-arrow-solid" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-ink)" />',
    '        </marker>',
    '        <marker id="f2-fig2-arrow-dashed" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-line)" />',
    '        </marker>',
    '      </defs>',
    '      <rect x="0" y="0" width="760" height="416" rx="6" fill="var(--diag-bg)" />',
    '      <text x="380" y="26" text-anchor="middle" fill="var(--diag-ink)" font-size="15" font-weight="700">推理两阶段物理分裂：Prefill 并行建缓存（左） vs Decode 增量读缓存（右）</text>',

    '      <!-- Left Panel: Prefill -->',
    '      <rect x="16" y="42" width="356" height="296" rx="8" fill="var(--diag-slate)" stroke="var(--diag-slate-stroke)" stroke-width="1.4" />',
    '      <text x="32" y="66" fill="var(--diag-ink)" font-size="13" font-weight="700">阶段 1：Prefill（读一次权重算 S 个词）</text>',
    '      <text x="32" y="84" fill="var(--diag-ink-muted)" font-size="12">算力受限（Compute-Bound）· 决定首字延迟 TTFT</text>',

    '      <rect x="32" y="98" width="324" height="44" rx="5" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.3" />',
    '      <text x="194" y="118" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">输入整段 Prompt: X [B, S=2048, d]</text>',
    '      <text x="194" y="135" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">大矩阵×大矩阵 (GEMM) · Tensor Core 满载</text>',

    '      <line x1="194" y1="142" x2="194" y2="164" stroke="var(--diag-ink)" stroke-width="1.8" marker-end="url(#f2-fig2-arrow-solid)" />',

    '      <rect x="32" y="168" width="100" height="48" rx="5" fill="var(--diag-bg)" stroke="var(--diag-blue-stroke)" stroke-width="1.2" />',
    '      <text x="82" y="189" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">Q_all</text>',
    '      <text x="82" y="207" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">[B,n_h,S,d_h]</text>',

    '      <rect x="144" y="168" width="100" height="48" rx="5" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.4" />',
    '      <text x="194" y="189" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">K_cache</text>',
    '      <text x="194" y="207" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">[B,n_kv,S,d_h]</text>',

    '      <rect x="256" y="168" width="100" height="48" rx="5" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.4" />',
    '      <text x="306" y="189" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">V_cache</text>',
    '      <text x="306" y="207" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">[B,n_kv,S,d_h]</text>',

    '      <line x1="194" y1="216" x2="194" y2="240" stroke="var(--diag-ink)" stroke-width="1.8" marker-end="url(#f2-fig2-arrow-solid)" />',

    '      <rect x="32" y="244" width="324" height="78" rx="5" fill="var(--diag-bg)" stroke="var(--diag-green-stroke)" stroke-width="1.3" />',
    '      <text x="194" y="266" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">写入 HBM KV Cache + 输出第 1 个新词</text>',
    '      <text x="194" y="287" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">L40S 7B (S=2048): ~80 ms (~25,600 tok/s)</text>',
    '      <text x="194" y="308" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">Q_all 用完即弃，仅持久化 K_cache 与 V_cache</text>',

    '      <!-- Handoff dashed arrow from Prefill KV to Decode KV -->',
    '      <line x1="356" y1="192" x2="400" y2="192" stroke="var(--diag-green-stroke)" stroke-width="2" stroke-dasharray="5,3" marker-end="url(#f2-fig2-arrow-solid)" />',

    '      <!-- Right Panel: Decode -->',
    '      <rect x="388" y="42" width="356" height="296" rx="8" fill="var(--diag-slate)" stroke="var(--diag-slate-stroke)" stroke-width="1.4" />',
    '      <text x="404" y="66" fill="var(--diag-ink)" font-size="13" font-weight="700">阶段 2：Decode 第 t 步（每次只进 1 个新词）</text>',
    '      <text x="404" y="84" fill="var(--diag-ink-muted)" font-size="12">显存带宽受限（Memory-Bound）· 决定吐字延迟 TPOT</text>',

    '      <rect x="404" y="98" width="324" height="44" rx="5" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.3" />',
    '      <text x="566" y="118" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">仅输入最新 1 个 Token: x_t [B, 1, d]</text>',
    '      <text x="566" y="135" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">向量×大矩阵 (GEMV) · 仍须搬全量 15.2 GB 权重!</text>',

    '      <line x1="566" y1="142" x2="566" y2="164" stroke="var(--diag-ink)" stroke-width="1.8" marker-end="url(#f2-fig2-arrow-solid)" />',

    '      <rect x="404" y="168" width="96" height="48" rx="5" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.3" />',
    '      <text x="452" y="189" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">新 q_t</text>',
    '      <text x="452" y="207" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">[B,n_h,1,d_h]</text>',

    '      <rect x="512" y="168" width="216" height="48" rx="5" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.4" />',
    '      <text x="620" y="189" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">追加 k_t, v_t → K/V Cache</text>',
    '      <text x="620" y="207" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">尺寸增长至 [B, n_kv, S+t, d_h]</text>',

    '      <line x1="566" y1="216" x2="566" y2="240" stroke="var(--diag-ink)" stroke-width="1.8" marker-end="url(#f2-fig2-arrow-solid)" />',

    '      <rect x="404" y="244" width="324" height="78" rx="5" fill="var(--diag-bg)" stroke="var(--diag-amber-stroke)" stroke-width="1.3" />',
    '      <text x="566" y="266" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">增量注意力 q_t · K_cacheᵀ → O(S+t)</text>',
    '      <text x="566" y="287" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">L40S 7B (B=1): ~25 ms/tok (~40 tok/s)</text>',
    '      <text x="566" y="308" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">免重算全部历史，但 HBM 扫权重锁死单字速度</text>',

    '      <!-- Bottom Bar: Complexity Savings Summary -->',
    '      <rect x="16" y="352" width="728" height="48" rx="6" fill="var(--diag-coral)" stroke="var(--diag-coral-stroke)" stroke-width="1.3" />',
    '      <text x="380" y="373" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">S = 2,048 提示词续写 T = 512 步对比：关闭 KV Cache = 2,314× 注意力冗余计算！</text>',
    '      <text x="380" y="392" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">KV Cache 以显存空间换百倍算力节省，但也把显存容量推上了高并发推理的头号瓶颈（→ A3 分页管理）</text>',
    '    </svg>',
    '  </div>',
    '  <figcaption class="diagram-caption">图 F2-2：Prefill 并行矩阵计算与 Decode 单词增量 KV Cache 复用的张量流对比，直观揭示 TTFT 快、TPOT 慢及 KV Cache 省算力的第一性原理。</figcaption>',
    '</figure>',

    '<h3 id="f2-lab-kv">交互实验室 Lab 0B：Prefill / Decode 张量形状与 KV Cache 增长步进器</h3>',
    '<p>在下方嵌入的 <strong>Lab 0B（Prefill vs Decode 与 KV Cache 追踪器）</strong> 中，尝试点击 <code>Next Token (+1)</code> 逐步解码，或切换 <code>KV Cache ON / OFF</code> 与不同模型（<code>Llama-3.1 8B</code> / <code>Qwen2.5 7B</code> / <code>Llama-3 70B</code> / <code>DeepSeek-V3 MLA</code>），亲眼观察张量形状、累计 KV 显存以及节省的计算量倍率如何随步数 <code>t</code> 实时演化：</p>',
    '<div class="lab-mount" data-lab="lab-kv-trace"></div>',

    '<h2 id="f2-code">四、可运行代码实战：85 行 PyTorch 完整 Mini-Transformer（含 KV Cache 与 <code>ln(V)</code> 校验）</h2>',
    '<p>没有任何第三方黑盒封装——下面两段代码可直接用标准 PyTorch 在 CPU 或单张 GPU 上运行：（1）完整的现代 Decoder-only Mini-Transformer（含 RMSNorm、GQA、因果掩码、SwiGLU、Weight Tying 与 <code>past_kv</code> 增量解码），并自动断言<strong>带缓存逐字推理与不带缓存全量重算数值精确等价（误差 <code>&lt; 1e-5</code>）</strong>；（2）任何新模型上线前必跑的黄金 2 步训练自检（验证初始 Loss &approx; <code>ln(V)</code> 与 50 步单批过拟合至 <code>&lt; 0.05</code>）。</p>',

    '<div class="code-tabs" data-code-tabs>',
    '  <div class="code-tablist" role="tablist" aria-label="可运行 Mini-Transformer KV Cache 与训练自检脚本">',
    '    <button type="button" role="tab" aria-selected="true">85 行完整 PyTorch Mini-Transformer + KV Cache (python)</button>',
    '    <button type="button" role="tab" aria-selected="false">初始 ln(V) 体检、单批过拟合与 BPB 计算 (python)</button>',
    '  </div>',
    '  <div class="code-tab-panel" role="tabpanel">',
    '    <pre class="code-block" data-title="mini_transformer_kv.py"><code data-lang="python">"""85 行零依赖现代 Decoder-only Transformer（RMSNorm + GQA + SwiGLU + KV Cache）。"""\n' +
    'import math\n' +
    'import torch\n' +
    'import torch.nn as nn\n' +
    'import torch.nn.functional as F\n' +
    '\n' +
    'class RMSNorm(nn.Module):\n' +
    '    def __init__(self, d: int, eps: float = 1e-6):\n' +
    '        super().__init__()\n' +
    '        self.weight = nn.Parameter(torch.ones(d))\n' +
    '        self.eps = eps\n' +
    '\n' +
    '    def forward(self, x: torch.Tensor) -&gt; torch.Tensor:\n' +
    '        rms = torch.rsqrt(x.pow(2).mean(dim=-1, keepdim=True) + self.eps)\n' +
    '        return x * rms * self.weight\n' +
    '\n' +
    'class CausalSelfAttention(nn.Module):\n' +
    '    def __init__(self, d: int, n_h: int, n_kv: int):\n' +
    '        super().__init__()\n' +
    '        assert n_h % n_kv == 0 and d % n_h == 0\n' +
    '        self.n_h, self.n_kv, self.d_h = n_h, n_kv, d // n_h\n' +
    '        self.wq = nn.Linear(d, n_h * self.d_h, bias=False)\n' +
    '        self.wk = nn.Linear(d, n_kv * self.d_h, bias=False)\n' +
    '        self.wv = nn.Linear(d, n_kv * self.d_h, bias=False)\n' +
    '        self.wo = nn.Linear(n_h * self.d_h, d, bias=False)\n' +
    '\n' +
    '    def forward(self, x: torch.Tensor, past_kv=None):\n' +
    '        B, S, _ = x.shape  # Prefill 时 S=prompt_len; Decode 时 S=1\n' +
    '        q = self.wq(x).view(B, S, self.n_h, self.d_h).transpose(1, 2)\n' +
    '        k = self.wk(x).view(B, S, self.n_kv, self.d_h).transpose(1, 2)\n' +
    '        v = self.wv(x).view(B, S, self.n_kv, self.d_h).transpose(1, 2)\n' +
    '\n' +
    '        # 关键：将新步 k, v 追加至历史缓存，避免重复计算 [0..past_len-1]\n' +
    '        past_len = 0\n' +
    '        if past_kv is not None:\n' +
    '            past_len = past_kv[0].size(2)\n' +
    '            k = torch.cat([past_kv[0], k], dim=2)\n' +
    '            v = torch.cat([past_kv[1], v], dim=2)\n' +
    '        new_kv = (k, v)\n' +
    '\n' +
    '        # GQA：将 n_kv 个头沿头维复制到 n_h 个 Query 头对齐\n' +
    '        rep = self.n_h // self.n_kv\n' +
    '        k_exp = k.repeat_interleave(rep, dim=1)\n' +
    '        v_exp = v.repeat_interleave(rep, dim=1)\n' +
    '\n' +
    '        scores = torch.matmul(q, k_exp.transpose(-2, -1)) / math.sqrt(self.d_h)\n' +
    '        if S &gt; 1:  # Prefill 或训练期构造精确因果下三角掩码\n' +
    '            total_len = past_len + S\n' +
    '            mask = torch.triu(torch.ones(S, total_len, device=x.device, dtype=torch.bool), diagonal=past_len + 1)\n' +
    '            scores = scores.masked_fill(mask, float("-inf"))\n' +
    '        attn = F.softmax(scores, dim=-1)\n' +
    '        out = torch.matmul(attn, v_exp).transpose(1, 2).contiguous().view(B, S, -1)\n' +
    '        return self.wo(out), new_kv\n' +
    '\n' +
    'class TransformerBlock(nn.Module):\n' +
    '    def __init__(self, d: int, n_h: int, n_kv: int, d_ff: int):\n' +
    '        super().__init__()\n' +
    '        self.n1, self.attn = RMSNorm(d), CausalSelfAttention(d, n_h, n_kv)\n' +
    '        self.n2 = RMSNorm(d)\n' +
    '        self.wg, self.wu = nn.Linear(d, d_ff, bias=False), nn.Linear(d, d_ff, bias=False)\n' +
    '        self.wd = nn.Linear(d_ff, d, bias=False)\n' +
    '\n' +
    '    def forward(self, x: torch.Tensor, past_kv=None):\n' +
    '        a_out, new_kv = self.attn(self.n1(x), past_kv=past_kv)\n' +
    '        x = x + a_out\n' +
    '        h = self.n2(x)\n' +
    '        x = x + self.wd(F.silu(self.wg(h)) * self.wu(h))\n' +
    '        return x, new_kv\n' +
    '\n' +
    'class MiniTransformer(nn.Module):\n' +
    '    def __init__(self, vocab: int = 1024, d: int = 128, n_layers: int = 2, n_h: int = 4, n_kv: int = 2):\n' +
    '        super().__init__()\n' +
    '        self.emb = nn.Embedding(vocab, d)\n' +
    '        self.blocks = nn.ModuleList([TransformerBlock(d, n_h, n_kv, int(d * 8 / 3)) for _ in range(n_layers)])\n' +
    '        self.norm = RMSNorm(d)\n' +
    '        self.lm_head = nn.Linear(d, vocab, bias=False)\n' +
    '        self.lm_head.weight = self.emb.weight  # Weight Tying: 共享词表矩阵\n' +
    '\n' +
    '    def forward(self, idx: torch.Tensor, past_kvs=None):\n' +
    '        x = self.emb(idx)\n' +
    '        next_kvs = []\n' +
    '        for i, blk in enumerate(self.blocks):\n' +
    '            x, kv = blk(x, None if past_kvs is None else past_kvs[i])\n' +
    '            next_kvs.append(kv)\n' +
    '        return self.lm_head(self.norm(x)), next_kvs\n' +
    '\n' +
    'if __name__ == "__main__":\n' +
    '    torch.manual_seed(0)\n' +
    '    model = MiniTransformer().eval()\n' +
    '    ids = torch.randint(0, 1024, (1, 10))\n' +
    '    with torch.no_grad():\n' +
    '        logits_full, _ = model(ids)  # 一次性不带缓存全量重算\n' +
    '        _, kvs = model(ids[:, :8])   # Prefill 前 8 个词并建立 KV Cache\n' +
    '        _, kvs = model(ids[:, 8:9], kvs)      # Decode 第 9 个词\n' +
    '        logits_step, _ = model(ids[:, 9:10], kvs)  # Decode 第 10 个词\n' +
    '    diff = (logits_full[:, -1, :] - logits_step[:, -1, :]).abs().max().item()\n' +
    '    print(f"KV Cache 数值最大误差 = {diff:.2e} (应 &lt; 1e-5)")\n' +
    '    assert diff &lt; 1e-5</code></pre>',
    '  </div>',
    '  <div class="code-tab-panel" role="tabpanel" hidden>',
    '    <pre class="code-block" data-title="sanity_check_overfit.py"><code data-lang="python">"""任何新模型/训练代码上线前必跑的两项黄金自检：ln(V) 校验 + 50 步单批过拟合。"""\n' +
    'import math\n' +
    'import torch\n' +
    'import torch.nn.functional as F\n' +
    'from mini_transformer_kv import MiniTransformer\n' +
    '\n' +
    'def run_sanity_checks(vocab: int = 1024, seq_len: int = 32) -&gt; None:\n' +
    '    torch.manual_seed(42)\n' +
    '    model = MiniTransformer(vocab=vocab, d=128, n_layers=2, n_h=4, n_kv=2)\n' +
    '    # 标准小方差初始化：保证第 0 步 Logits 接近 0，初始 Loss 逼近 ln(V)\n' +
    '    for m in model.modules():\n' +
    '        if isinstance(m, (torch.nn.Linear, torch.nn.Embedding)):\n' +
    '            torch.nn.init.normal_(m.weight, mean=0.0, std=0.02)\n' +
    '\n' +
    '    batch = torch.randint(0, vocab, (4, seq_len))\n' +
    '    x_in, y_tgt = batch[:, :-1], batch[:, 1:]  # Teacher Forcing 右移一位\n' +
    '\n' +
    '    # 检查 1：第 0 步未训练时的初始交叉熵必须约等于 ln(V)\n' +
    '    with torch.no_grad():\n' +
    '        logits, _ = model(x_in)\n' +
    '        init_loss = F.cross_entropy(logits.reshape(-1, vocab), y_tgt.reshape(-1)).item()\n' +
    '    expected = math.log(vocab)\n' +
    '    print(f"[Check 1] Init Loss = {init_loss:.4f} | Expected ln({vocab}) = {expected:.4f}")\n' +
    '    assert abs(init_loss - expected) / expected &lt; 0.08, "初始 Loss 异常，请查权重初始化或标签移位！"\n' +
    '\n' +
    '    # 检查 2：固定 1 个 batch 训练 60 步，验证反向传播链路健康（Loss 必须快速逼近 0）\n' +
    '    opt = torch.optim.AdamW(model.parameters(), lr=3e-3)\n' +
    '    for step in range(1, 61):\n' +
    '        opt.zero_grad(set_to_none=True)\n' +
    '        logits, _ = model(x_in)\n' +
    '        loss = F.cross_entropy(logits.reshape(-1, vocab), y_tgt.reshape(-1))\n' +
    '        loss.backward()\n' +
    '        torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)\n' +
    '        opt.step()\n' +
    '        if step in (1, 20, 40, 60):\n' +
    '            ppl = math.exp(min(loss.item(), 20.0))\n' +
    '            # 假设平均每 Token 承载 BPT = 4.0 UTF-8 字节，演示 BPB 换算\n' +
    '            bpb = (loss.item() / math.log(2.0)) / 4.0\n' +
    '            print(f"  step={step:&gt;2} | loss={loss.item():.4f} | PPL={ppl:&gt;7.2f} | BPB={bpb:.4f}")\n' +
    '\n' +
    '    assert loss.item() &lt; 0.05, "单批无法过拟合：梯度可能断裂或掩码泄露/错位！"\n' +
    '    print("[Check 2] PASS: 前向/因果掩码/交叉熵/反向梯度链路完全健康！")\n' +
    '\n' +
    'if __name__ == "__main__":\n' +
    '    run_sanity_checks()</code></pre>',
    '  </div>',
    '</div>',

    '<h2 id="f2-runbook">五、线上排障 Runbook 与高频工程陷阱</h2>',
    '<p>当你自己实现或修改 Transformer 推理/微调代码时，以下五类张量与缓存故障覆盖了 90% 的一线踩坑场景：</p>',

    '<div class="runbook-box">',
    '  <p class="runbook-title">ON-CALL RUNBOOK · Transformer 前向、训练损失与 KV Cache 排障矩阵</p>',
    '  <div class="data-table-wrap">',
    '    <table class="data-table runbook-table">',
    '      <thead>',
    '        <tr><th scope="col">故障症状</th><th scope="col">第一定位信号</th><th scope="col">底层根因</th><th scope="col">止损与修复动作</th></tr>',
    '      </thead>',
    '      <tbody>',
    '        <tr><td><strong>开启 KV Cache 后生成乱码，关掉缓存却输出正常</strong></td><td>对比 <code>model(ids)</code> 与缓存分步输出，发现在第 2 步起 <code>max_diff &gt; 1e-2</code></td><td>最常见根因：Decode 单步忘加 <code>past_len</code> 偏移量，导致 RoPE 位置编码永远把每个新词当成第 <code>0</code> 号位置</td><td>向 RoPE 显式传入 <code>position_ids = past_len + arange(S)</code>，并在 CI 强制跑缓存等价性单测</td></tr>',
    '        <tr><td><strong>训练第 1 步 Loss 瞬间掉到 <code>0.001</code>，上线推理却胡言乱语</strong></td><td>验证集 Loss 同步接近 <code>0</code>，完全不合常理</td><td><strong>因果掩码漏加或标签忘右移一位</strong>，模型直接把输入里的自己当成预测答案“作弊抄题”</td><td>检查 <code>labels[:, 1:]</code> 右移与上三角 <code>-inf</code> 掩码，先跑 <code>init loss &approx; ln(V)</code> 体检</td></tr>',
    '        <tr><td><strong>批量补齐（Left/Right Padding）时注意力突然冒出 <code>NaN</code></strong></td><td>单条请求正常，Batch 含短句 Padding 时 Softmax 输出全 <code>NaN</code></td><td>某行全被掩码填成了 <code>-&infin;</code>，导致 <code>softmax([-inf, -inf]) = 0 / 0 = NaN</code></td><td>将 Padding 行损失设为 <code>ignore_index = -100</code>，或在推理期采用无 Padding 的变长序列打包（Varlen / FlashAttention）</td></tr>',
    '        <tr><td><strong>并发从 4 路升到 16 路，推理进程突然 OOM 崩溃</strong></td><td><code>nvidia-smi</code> 显存阶梯飙升，但权重体积固定不变</td><td>连续静态预分配最大上下文 KV Cache，<code>B &times; S_max &times; KV_per_token</code> 撑爆剩余显存</td><td>启用 PagedAttention 虚拟分页（vLLM/SGLang）、限制 <code>--max-model-len</code> 或切 FP8 KV（详见 <a class="cross-link" href="#a3">A3</a>）</td></tr>',
    '        <tr><td><strong>生成超过 500 字后速度越来越慢，延迟呈抛物线上升</strong></td><td>每步耗时随长度线性甚至二次恶化</td><td>推理循环未传回 <code>past_key_values</code> 或误设 <code>use_cache=False</code>，退化为 <code>O(S&sup2;)</code> 每步全量重算</td><td>检查框架生成配置确保 <code>use_cache=True</code>，并核对循环中是否正确传递上一轮返回的 <code>past_kv</code></td></tr>',
    '      </tbody>',
    '    </table>',
    '  </div>',
    '</div>',

    '<details class="optional-deep deep-runbook">',
    '  <summary>实战防呆单测：5 行断言彻底消灭 RoPE 位置偏移与 KV Cache 拼接 Bug</summary>',
    '  <div class="optional-deep-body">',
    '    <p>无论你是手写自定义注意力算子、魔改位置编码还是给开源模型写推理适配层，上线前必加一条 <code>test_kv_equivalence</code>：随机采样一段长度 <code>16</code> 的 Token 序列 <code>ids</code>，先一次全量前向取最后位置 Logits <code>z_full</code>；再先 Prefill 前 <code>10</code> 个 Token 得到 <code>kv</code>，随后按 Chunk <code>[10:13]</code>（测试分块预填充 <code>S=3 &gt; 1</code> 时的对角线偏移！）与单步 <code>[13:14]</code>、<code>[14:15]</code>、<code>[15:16]</code> 依次推进得到 <code>z_cached</code>。在 FP32 下断言 <code>(z_full - z_cached).abs().max() &lt; 1e-5</code>（BF16 下 <code>&lt; 2e-2</code>）。这条 5 行测试能提前拦截 95% 的自定义模型推理事故。</p>',
    '  </div>',
    '</details>',

    '<div class="pitfall-box">',
    '  <p class="callout-title">Transformer 前向与 KV Cache 五大高频误区</p>',
    '  <ul>',
    '    <li><strong>误区 1：“KV Cache 把 Q、K、V 三个矩阵都缓存了下来。”</strong> 证伪：绝对不缓存 <code>Q</code>！Decode 第 <code>t</code> 步只用最新词的 <code>q_t</code> 去检索历史全部 <code>K</code> 与 <code>V</code>，缓存 <code>Q</code> 纯属浪费 <code>1/3</code> 显存且毫无用处。</li>',
    '    <li><strong>误区 2：“模型 A 的 PPL 是 7.5，模型 B 的 PPL 是 9.0，所以模型 A 语言能力一定更强。”</strong> 证伪：若两模型词表不同（如 32K vs 152K），PPL 不可直接横向比较；必须统一折算为词表无关的 <strong>BPB（Bits-Per-Byte）</strong>。</li>',
    '    <li><strong>误区 3：“Prefill 和 Decode 跑的是同一套 Transformer 权重，所以硬件瓶颈也完全相同。”</strong> 证伪：Prefill 的大矩阵乘法是<strong>算力受限</strong>，Decode（低批）的向量-矩阵乘法是<strong>显存带宽受限</strong>——这也是现代集群演化出 PD 分离架构（<a class="cross-link" href="#a4">A4</a>）的物理根源。</li>',
    '    <li><strong>误区 4：“长上下文（128K）只会增加 KV Cache 显存，不会拖慢每一步的 Decode 速度。”</strong> 证伪：每吐 1 个新词，注意力核都必须把整段 128K 的 KV Cache 从 HBM 完整扫读一遍！对 Llama-3.1 8B，128K 上下文单路 KV 达 <code>16 GiB</code>，与模型权重本身（<code>15 GiB</code>）体积相当，直接把每步 HBM 读取量和吐字延迟拉翻一倍！</li>',
    '    <li><strong>误区 5：“Attention 是 Transformer 里参数量最多、最吃计算的部分。”</strong> 证伪：在短/中等上下文下，SwiGLU FFN 的三张超大矩阵占了整模型 <strong><code>70–80%</code> 的参数与权重搬移流量</strong>；只有当上下文拉长到数万乃至数十万 Token 后，<code>O(S&sup2;)</code> 注意力才会反超 FFN 成为绝对主角。</li>',
    '  </ul>',
    '</div>',

    '<h2 id="f2-wrapup">六、本章速查、小结、思考题与参考文献</h2>',
    '<h3 id="f2-cheatsheet">1. Transformer 张量与 KV Cache 速查表</h3>',
    '<div class="cheatsheet-box">',
    '  <div class="data-table-wrap">',
    '    <table class="cheatsheet-table">',
    '      <thead>',
    '        <tr><th scope="col">核心概念 / 公式</th><th scope="col">精确表达或基准值</th><th scope="col">一线工程含义</th></tr>',
    '      </thead>',
    '      <tbody>',
    '        <tr><td><strong>隐藏态主干形状</strong></td><td><code>[B, S, d_model]</code>（Decode 时 <code>S = 1</code>）</td><td>抓牢这一形状就能逐行读懂任意模型前向代码</td></tr>',
    '        <tr><td><strong>初始损失红线</strong></td><td><code>L_init &approx; ln(V)</code>（32K: <code>10.37</code> · 128K: <code>11.76</code>）</td><td>偏离即查权重初始化、因果掩码或标签右移 Bug</td></tr>',
    '        <tr><td><strong>跨词表公平指标</strong></td><td><code>BPB = (L / ln 2) &middot; (N_tok / N_bytes)</code></td><td>绝对不要跨不同 Tokenizer 直接比较 PPL</td></tr>',
    '        <tr><td><strong>单 Token KV 字节</strong></td><td><code>2 &middot; L &middot; n_kv &middot; d_h &middot; b_kv</code></td><td>Llama-3.1 8B BF16 = <code>128 KiB/tok</code>；70B GQA = <code>320 KiB/tok</code></td></tr>',
    '        <tr><td><strong>Prefill vs Decode</strong></td><td>Prefill <code>[B, S, d]</code> 吃算力；Decode <code>[B, 1, d]</code> 吃带宽</td><td>分别支配 TTFT 与 TPOT，直通 <a class="cross-link" href="#f3">F3</a> 屋顶线与 <a class="cross-link" href="#a3">A3</a> 引擎调度</td></tr>',
    '      </tbody>',
    '    </table>',
    '  </div>',
    '</div>',

    '<div class="chapter-summary">',
    '  <h3 id="f2-summary">2. 本章小结</h3>',
    '  <ul>',
    '    <li>现代 Decoder-only Transformer 由 <code>L</code> 层同构的 <strong>Pre-LN RMSNorm + 因果 GQA 自注意力 + SwiGLU FFN + 残差捷径</strong>堆叠而成；除以 <code>&radic;d_h</code> 保方差、因果掩码保单向信息流。</li>',
    '    <li>训练期借 Teacher Forcing 一次并行算完 <code>S - 1</code> 个下一词交叉熵，以 <code>init loss &approx; ln(V)</code> 体检并用 <code>BPB</code> 跨词表评估压缩率。</li>',
    '    <li>推理期分裂为算力受限的 <strong>Prefill</strong> 与带宽受限的 <strong>Decode</strong>；KV Cache 利用因果不变性把每步 <code>O(S&sup2;)</code> 重算化为 <code>O(S)</code> 增量读取，而单 Token 显存 <code>2 &middot; L &middot; n_kv &middot; d_h &middot; b_kv</code> 成为系统容量核心约束——下一章 <a class="cross-link" href="#f3">F3 GPU 硬件、数值精度与首个端到端实战</a> 将把这些张量落到真实的 GPU 硅片与可运行服务上。</li>',
    '  </ul>',
    '</div>',

    '<h3 id="f2-questions">3. 思考题</h3>',
    '<div class="thought-questions">',
    '  <ol>',
    '    <li><span class="badge-diff">★☆☆</span> 某新开源 <code>14B</code> 模型规格为 <code>L = 40</code> 层、<code>n_h = 40</code> Query 头、<code>n_kv = 8</code> KV 头、<code>d_h = 128</code>。请用公式精确计算：在 BF16（<code>b_kv = 2 B</code>）下，该模型每 1 个 Token 占用多少 KiB KV Cache？一条 <code>32,768</code>（32K）上下文的请求需要多少 GiB KV Cache？如果改用 FP8 KV（<code>1 B</code>），又能省下多少显存？',
    '      <details><summary>展开参考思路</summary><p>代入公式 <code>KV_per_token = 2 &times; 40 &times; 8 &times; 128 &times; 2 = 163,840 B = 160 KiB/tok</code>。长度 <code>32,768</code> tokens 占用 <code>32,768 &times; 160 KiB = 5,242,880 KiB = 5.00 GiB</code>（约 <code>5.37 GB</code>）。若改用 FP8 KV，单 Token 减半至 <code>80 KiB/tok</code>，32K 请求直接省下一半显存至 <strong><code>2.50 GiB</code></strong>。</p></details>',
    '    </li>',
    '    <li><span class="badge-diff">★☆☆</span> 你从零初始化了一个词表大小 <code>V = 50,257</code>（GPT-2 词表）的小型 Transformer，启动训练第 0 步打印出的 Cross-Entropy Loss 应该是多少左右？如果在第 1 步 Loss 就莫名跌到 <code>0.02</code>，你最先排查哪两行代码？',
    '      <details><summary>展开参考思路</summary><p>随机初始化下第 0 步初始损失应接近 <code>ln(50,257) &approx; 10.825</code>。如果第 1 步瞬间跌到 <code>0.02</code>，这是教科书级的“信息泄露作弊”：第一先查 <strong>Label 是否忘记右移一位</strong>（拿 <code>x[t]</code> 去预测 <code>x[t]</code> 自己）；第二查<strong>因果掩码是否漏加或上下三角写反</strong>（让位置 <code>t</code> 直接偷看到了位置 <code>t+1</code> 的输入词）。</p></details>',
    '    </li>',
    '    <li><span class="badge-diff">★★☆</span> 某测试集原文共 <code>100,000</code> UTF-8 字节。模型 A（32K 词表）将其切成 <code>30,000</code> tokens，测得平均交叉熵 <code>L_A = 2.00 nats</code>（<code>PPL = 7.39</code>）；模型 B（152K 词表）将其切成 <code>20,000</code> tokens，测得平均交叉熵 <code>L_B = 2.50 nats</code>（<code>PPL = 12.18</code>）。哪一个模型对该测试集的真实预测压缩能力更强？请算出两者的 BPB 证明。',
    '      <details><summary>展开参考思路</summary><p>计算总比特数除以总字节数：模型 A 的 <code>BPB_A = (2.00 / ln 2) &times; (30,000 / 100,000) = 2.8854 &times; 0.30 = 0.8656 bits/byte</code>；模型 B 的 <code>BPB_B = (2.50 / ln 2) &times; (20,000 / 100,000) = 3.6067 &times; 0.20 = 0.7213 bits/byte</code>！虽然模型 B 的 PPL（<code>12.18</code>）看起来远差于模型 A（<code>7.39</code>），但按词表无关的 BPB 口径，<strong>模型 B 实际上领先了高达 <code>0.144 bits/byte</code></strong>，预测质量完胜模型 A！</p></details>',
    '    </li>',
    '    <li><span class="badge-diff">★★☆</span> 同样是 <code>MiniTransformer</code> 的 <code>CausalSelfAttention</code>：为什么上面代码里 <code>if S &gt; 1:</code> 分支中 <code>torch.triu(..., diagonal = past_len + 1)</code> 的对角线参数是 <code>past_len + 1</code> 而不是常见的 <code>1</code>？如果在 Chunked Prefill（第一块 1,024 词，第二块 <code>S = 512</code> 词）中错写成了 <code>diagonal = 1</code>，会发生什么后果？',
    '      <details><summary>展开参考思路</summary><p>当已有 <code>past_len = 1,024</code> 个缓存历史词、当前新进入 <code>S = 512</code> 个词时，Key 矩阵总长度是 <code>total_len = 1,536</code>，分数矩阵形状为 <code>[512, 1536]</code>。当前第 <code>i</code> 行（对应全局位置 <code>1024 + i</code>）必须能看到全部历史 <code>0..1023</code> 以及本块内的 <code>1024..1024+i</code>，只有列号 <code>&gt; 1024 + i</code>（即 <code>diagonal = past_len + 1</code>）的未来位置才应填 <code>-&infin;</code>！如果误写成 <code>diagonal = 1</code>，新块里的全部 512 个词都会把历史缓存的第 <code>1..1023</code> 列甚至自己本身全都错误遮挡，导致 Chunked Prefill 输出瞬间崩溃！</p></details>',
    '    </li>',
    '  </ol>',
    '</div>',

    '<h3 id="f2-refs">4. 参考文献</h3>',
    '<ol class="ref-list">',
    '  <li><span class="ref-venue">NeurIPS 2017</span> <strong>Ashish Vaswani et al.</strong> <em>Attention Is All You Need</em>（提出缩放点积注意力 <code>QK^T/&radic;d_k</code> 与多头 Transformer 架构的里程碑论文）. <a href="https://arxiv.org/abs/1706.03762" target="_blank" rel="noopener noreferrer">arXiv:1706.03762</a></li>',
    '  <li><span class="ref-venue">OpenAI 2018</span> <strong>Alec Radford et al.</strong> <em>Improving Language Understanding by Generative Pre-Training</em>（GPT-1：确立 Decoder-only 自回归因果语言模型范式）. <a href="https://cdn.openai.com/research-covers/language-unsupervised/language_understanding_paper.pdf" target="_blank" rel="noopener noreferrer">OpenAI Paper</a></li>',
    '  <li><span class="ref-venue">NeurIPS 2019</span> <strong>Biao Zhang &amp; Rico Sennrich</strong>. <em>Root Mean Square Layer Normalization</em>（提出更轻量高效的 RMSNorm）. <a href="https://arxiv.org/abs/1910.07467" target="_blank" rel="noopener noreferrer">arXiv:1910.07467</a></li>',
    '  <li><span class="ref-venue">arXiv 2020</span> <strong>Noam Shazeer</strong>. <em>GLU Variants Improve Transformer</em>（提出 SwiGLU 门控前馈网络，成为现代大模型标配 FFN）. <a href="https://arxiv.org/abs/2002.05202" target="_blank" rel="noopener noreferrer">arXiv:2002.05202</a></li>',
    '  <li><span class="ref-venue">ICML 2020</span> <strong>Ruibin Xiong et al.</strong> <em>On Layer Normalization in the Transformer Architecture</em>（理论证明 Pre-LN 相比 Post-LN 的梯度稳定性优势）. <a href="https://arxiv.org/abs/2002.04745" target="_blank" rel="noopener noreferrer">arXiv:2002.04745</a></li>',
    '  <li><span class="ref-venue">EMNLP 2023</span> <strong>Joshua Ainslie et al.</strong> <em>GQA: Training Generalized Multi-Query Transformer Models from Multi-Head Checkpoints</em>（分组查询注意力 GQA，成倍压缩 KV Cache 显存）. <a href="https://arxiv.org/abs/2305.13245" target="_blank" rel="noopener noreferrer">arXiv:2305.13245</a></li>',
    '  <li><span class="ref-venue">arXiv 2021</span> <strong>Jianlin Su et al.</strong> <em>RoFormer: Enhanced Transformer with Rotary Position Embedding</em>（现代大模型旋转位置编码 RoPE 奠基论文）. <a href="https://arxiv.org/abs/2104.09864" target="_blank" rel="noopener noreferrer">arXiv:2104.09864</a></li>',
    '  <li><span class="ref-venue">MLSys 2023</span> <strong>Reiner Pope et al.</strong> <em>Efficiently Scaling Transformer Inference</em>（系统定量剖析 Prefill vs Decode 与 KV Cache 显存/带宽瓶颈）. <a href="https://arxiv.org/abs/2211.05102" target="_blank" rel="noopener noreferrer">arXiv:2211.05102</a></li>',
    '</ol>'
  ].join('\n');

  /* ------------------------------------------------------------------------
     Chapter F3: 非 CUDA 开发者的 GPU 硬件、数值精度与首个端到端 LLM 实战
     (GPU Hardware, Numeric Precision & Your First End-to-End LLM Stack)
     ------------------------------------------------------------------------ */
  var f3Html = [
    '<div class="reading-guide">',
    '  <p class="reading-guide-title">阅读指引 · 本章定位与前置知识</p>',
    '  <ul>',
    '    <li><strong>适用角色</strong>：无 CUDA / 底层 GPU 背景的后端、全栈、客户端、算法与系统工程师（打通进入 Track A / B / C 全部进阶章节的最后一公里）。</li>',
    '    <li><strong>前置知识</strong>：已完成 <a class="cross-link" href="#f1">F1 · 分词与采样</a> 与 <a class="cross-link" href="#f2">F2 · Transformer 与 KV Cache</a>。</li>',
    '    <li><strong>本章主线</strong>：用后端工程师熟悉的语言建立 <strong>GPU 执行与存储心智模型</strong>（SM / Warp / Tensor Core / HBM vs SRAM / PCIe / CUDA Stream）；从第一性原理手推矩阵乘法 <code>2MNK</code> 与屋顶线直觉；拆解 <strong>IEEE-754 浮点位布局</strong>（FP32 / FP16 / BF16 / FP8 / INT4）并练就 3 秒显存心算；最后用 <strong>3 条 10 分钟可运行“Hello World”配方</strong>分别启动你的第一个单卡推理服务、第一个 Triton GPU 算子与第一个 Tool-Calling Agent。</li>',
    '    <li><strong>进阶出口</strong>：读完本章后，你将同时拥有进入 <a class="cross-link" href="#a1">Track A（AI Infra）</a>、<a class="cross-link" href="#b1">Track B（模型训练）</a> 与 <a class="cross-link" href="#c1">Track C（Agent 机制）</a> 的完整门票。</li>',
    '  </ul>',
    '</div>',

    '<div class="problem-opener">',
    '  <p class="problem-opener-label">OPENING ENGINEERING PUZZLE · 拿到第一张显卡时，每位新手都会碰上的三连问</p>',
    '  <p>当你终于领到一张 <strong>24 GB RTX 4090</strong>（或云端 <strong>80 GB A100 / H100</strong>）准备把大模型真正跑起来时，三个最接地气的工程问题会立刻摆在桌面：</p>',
    '  <p><strong>问题一（能装下吗？）：</strong>24 GB 显存的 RTX 4090 能不能直接用 FP16 / BF16 跑 <strong>Llama-3.1 8B</strong>？如果权重本身只占 <code>16 GB</code>，为什么一启动默认配置的推理服务还是秒报 <code>CUDA Out Of Memory</code>，而把精度换成 INT4（<code>~4.4 GB</code>）后速度反而暴涨近 3 倍？</p>',
    '  <p><strong>问题二（为什么 FP16 动不动就 NaN，换 BF16 立刻稳如泰山？）：</strong>同样是 16 比特（2 字节）浮点数，为什么第一次尝试微调时开 <code>FP16</code> 跑到第 40 步 Loss 就直接炸成 <code>NaN</code>，而把配置里的 <code>fp16=True</code> 改成 <code>bf16=True</code>、一行公式都不改，训练曲线就丝滑收敛到底？</p>',
    '  <p><strong>问题三（怎样在 10 分钟内从零跑通全栈 Hello World？）：</strong>不想一上来就啃 10 万行分布式集群代码——怎样用最短、零黑盒的命令和脚本，把（1）单卡 OpenAI 兼容推理引擎、（2）自己的第一个 GPU 内核、（3）能调用本地函数的 50 行工具调用 Agent 一次性跑通？</p>',
    '</div>',

    '<h2 id="f3-gpu-mental-model">一、给后端/系统工程师的 GPU 心智模型：从 CPU 线程到 SM / Warp / HBM / Stream</h2>',
    '<p>许多资深后端工程师初接触 GPU 时最大的思维误区，是把 GPU 当成“核数特别多的 CPU”。事实上，CPU 与 GPU 从晶体管面积分配的第一天起就奔向了完全相反的设计目标——用系统工程师最熟悉的话总结：<strong>CPU 是一辆追求单程极致低延迟的 F1 赛车，GPU 是一列一次拉上万人的重载货运高铁。</strong></p>',

    '<div class="compare-grid">',
    '  <div class="compare-col" data-tone="info">',
    '    <p class="compare-col-title">CPU（延迟导向 · Latency-Oriented）</p>',
    '    <ul>',
    '      <li><strong>晶体管预算</strong>：大面积投入超大 L1/L2/L3 缓存、复杂分支预测、乱序执行引擎，真正做算术的 ALU 占比很小。</li>',
    '      <li><strong>核心并发</strong>：几十个“重型核心”，擅长复杂逻辑、树遍历、I/O 调度与单线程极速响应。</li>',
    '      <li><strong>内存带宽</strong>：DDR5 典型 <code>50–100 GB/s</code>（服务器 8 通道约 <code>300–450 GB/s</code>），靠大容量片上缓存避开主存访问。</li>',
    '    </ul>',
    '  </div>',
    '  <div class="compare-col" data-tone="ok">',
    '    <p class="compare-col-title">GPU（吞吐导向 · Throughput-Oriented）</p>',
    '    <ul>',
    '      <li><strong>晶体管预算</strong>：大幅精简分支预测与大缓存，塞进上百个<strong>流多处理器（SM）</strong>与海量 <strong>Tensor Core（矩阵乘加硬件引擎）</strong>。</li>',
    '      <li><strong>核心并发</strong>：同时驻留数万条极轻量线程；当某组线程等显存数据时，硬件在 <strong>1 个时钟周期内零开销切换</strong>到另一组就绪线程干活（用海量并发掩盖访存延迟）。</li>',
    '      <li><strong>显存带宽</strong>：GDDR6X / HBM3 / HBM4 提供 <strong><code>1.0–19.2 TB/s</code></strong> 超高带宽，比主机内存高出一个数量级！</li>',
    '    </ul>',
    '  </div>',
    '</div>',

    '<p>你不需要背诵全部 CUDA C++ 语法，只需把下面 <strong>4 层并行调度抽象</strong> 和 <strong>3 条数据搬移铁律</strong> 刻进脑子，就能直接看懂 <a class="cross-link" href="#a1">A1 硬件屋顶线</a> 与 <a class="cross-link" href="#a2">A2 GPU 算子编程</a> 的全部核心思想：</p>',
    '<ul>',
    '  <li><strong>四级并行层级：<code>Grid &rarr; Block (CTA) &rarr; Warp (32 线程) &rarr; Thread</code></strong>：一次 GPU 核函数调用叫一个 <code>Grid</code>（类似一次批处理 Job）；<code>Grid</code> 被切成许多互不依赖的 <code>Thread Block</code>（也称 CTA，调度器把每个 Block 派给一颗物理 <strong>SM</strong> 执行，块内线程共享一块超快的片上 <strong>SRAM / Shared Memory</strong>）；SM 硬件实际执行时永远把 <strong>32 条连续线程捆成 1 个 <code>Warp</code></strong> 同步执行同一条指令（SIMT）；每条 <code>Thread</code> 负责计算结果张量里的 1 个或几个元素。</li>',
    '  <li><strong>Tensor Core 是专门算小矩阵乘加（MMA）的“硬件外挂”</strong>：普通标量 CUDA Core 一拍做 1 次乘加，而一颗 Tensor Core 一拍能直接吃进整块 <code>16&times;8&times;16</code> 的 BF16/FP8 小矩阵完成数百次乘加。大模型之所以飞快，95% 靠的是把线性层与注意力尽量写成规整矩阵乘以喂给 Tensor Core。</li>',
    '  <li><strong>HBM（慢但大） vs 片上 SRAM（极快但极小）</strong>：GPU 显存（RTX 4090 的 24 GB GDDR6X 或 H100 的 80 GB HBM3）容量大，但离计算核心远、延迟约 <code>400–600</code> 周期；而每颗 SM 内部紧挨计算单元的片上 <strong>Shared Memory (SRAM)</strong> 容量仅有 <code>100–228 KB</code>，带宽却高达 <code>20+ TB/s</code>、延迟仅 <code>~20</code> 周期！所有高性能大模型算子（如 FlashAttention、算子融合，详见 <a class="cross-link" href="#a2">A2</a>）的唯一心法就是：<strong>把一小块数据从 HBM 搬进 SRAM 后，在片上把能算的活一口气全算完，少写回 HBM！</strong></li>',
    '  <li><strong>PCIe 窄桥（H2D / D2H）与异步 CUDA Stream</strong>：主机 CPU 内存与 GPU 显存之间只靠 PCIe 总线相连（PCIe Gen4 x16 实测仅 <code>~25 GB/s</code>，比 GPU 内部显存慢 <strong><code>40&times;–130&times;</code></strong>！）。切忌在循环里反复把张量 <code>.cpu()</code> 或 <code>.item()</code> 拷回主机。同时，Python 调用 PyTorch GPU 算子默认是<strong>异步入队（CUDA Stream）</strong>——CPU 把任务扔进命令队列就立刻往下走，绝不会等 GPU 算完！因此想测 GPU 真实耗时，必须插入 <code>torch.cuda.synchronize()</code> 或使用 <code>torch.cuda.Event</code>。</li>',
    '</ul>',

    '<figure class="diagram-figure">',
    '  <div class="diagram-scroll">',
    '    <svg class="tech-diagram" viewBox="0 0 760 426" role="img" aria-label="图 F3-1：CPU 与 GPU 并行架构对比、Grid-Block-Warp 执行层级以及片上 SRAM、HBM 与 PCIe 带宽断崖">',
    '      <defs>',
    '        <marker id="f3-fig1-arrow-solid" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-ink)" />',
    '        </marker>',
    '        <marker id="f3-fig1-arrow-dashed" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-line)" />',
    '        </marker>',
    '      </defs>',
    '      <rect x="0" y="0" width="760" height="426" rx="6" fill="var(--diag-bg)" />',
    '      <text x="380" y="26" text-anchor="middle" fill="var(--diag-ink)" font-size="15" font-weight="700">非 CUDA 开发者的 GPU 全景心智模型：执行层级、存储速度墙与异步流</text>',

    '      <!-- Left Panel: Host CPU & Async Stream Queue -->',
    '      <rect x="16" y="42" width="234" height="368" rx="8" fill="var(--diag-slate)" stroke="var(--diag-slate-stroke)" stroke-width="1.4" />',
    '      <text x="30" y="66" fill="var(--diag-ink)" font-size="13" font-weight="700">主机侧（Host CPU）</text>',

    '      <rect x="30" y="80" width="206" height="64" rx="6" fill="var(--diag-bg)" stroke="var(--diag-slate-stroke)" stroke-width="1.2" />',
    '      <text x="133" y="102" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">Python / PyTorch 主进程</text>',
    '      <text x="133" y="121" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">低延迟控制、Tokenize</text>',
    '      <text x="133" y="137" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">异步发射 Kernel（不阻塞）</text>',

    '      <line x1="133" y1="144" x2="133" y2="168" stroke="var(--diag-ink)" stroke-width="1.8" marker-end="url(#f3-fig1-arrow-solid)" />',

    '      <rect x="30" y="172" width="206" height="74" rx="6" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.3" />',
    '      <text x="133" y="194" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">CUDA Stream 异步命令队列</text>',
    '      <text x="133" y="214" text-anchor="middle" fill="var(--diag-ink)" font-size="12">[K1: Norm] → [K2: GEMM] →</text>',
    '      <text x="133" y="233" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">遇 .item()/.cpu() 强制停等!</text>',

    '      <line x1="133" y1="246" x2="133" y2="286" stroke="var(--diag-coral-stroke)" stroke-width="2" stroke-dasharray="5,3" marker-end="url(#f3-fig1-arrow-solid)" />',
    '      <text x="142" y="271" fill="var(--diag-ink)" font-size="12" font-weight="600">PCIe 窄桥</text>',

    '      <rect x="30" y="290" width="206" height="106" rx="6" fill="var(--diag-coral)" stroke="var(--diag-coral-stroke)" stroke-width="1.3" />',
    '      <text x="133" y="313" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">主机 DDR5 RAM &amp; PCIe</text>',
    '      <text x="133" y="334" text-anchor="middle" fill="var(--diag-ink)" font-size="12">PCIe Gen4 x16: ~25 GB/s</text>',
    '      <text x="133" y="354" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">比 HBM 慢 40×–130×</text>',
    '      <text x="133" y="376" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">H2D/D2H 尽量移出热循环</text>',

    '      <!-- Arrow from CUDA Stream to GPU -->',
    '      <line x1="236" y1="208" x2="274" y2="208" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#f3-fig1-arrow-solid)" />',

    '      <!-- Right Panel: GPU Execution + Memory Hierarchy -->',
    '      <rect x="278" y="42" width="466" height="368" rx="8" fill="var(--diag-slate)" stroke="var(--diag-slate-stroke)" stroke-width="1.4" />',
    '      <text x="294" y="66" fill="var(--diag-ink)" font-size="13" font-weight="700">设备侧（GPU 芯片：Grid → Block → Warp → SM + HBM）</text>',

    '      <!-- Top: Grid & Blocks -->',
    '      <rect x="294" y="78" width="434" height="64" rx="6" fill="var(--diag-bg)" stroke="var(--diag-blue-stroke)" stroke-width="1.3" />',
    '      <text x="310" y="99" fill="var(--diag-ink)" font-size="12" font-weight="700">Grid（一次内核启动）= 数百至数千个独立 Thread Block (CTA)</text>',
    '      <rect x="310" y="108" width="90" height="24" rx="4" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" /><text x="355" y="124" text-anchor="middle" fill="var(--diag-ink)" font-size="12">Block 0</text>',
    '      <rect x="410" y="108" width="90" height="24" rx="4" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" /><text x="455" y="124" text-anchor="middle" fill="var(--diag-ink)" font-size="12">Block 1</text>',
    '      <rect x="510" y="108" width="90" height="24" rx="4" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" /><text x="555" y="124" text-anchor="middle" fill="var(--diag-ink)" font-size="12">Block 2</text>',
    '      <rect x="610" y="108" width="102" height="24" rx="4" fill="var(--diag-slate)" stroke="var(--diag-slate-stroke)" /><text x="661" y="124" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">... Block N</text>',

    '      <line x1="511" y1="142" x2="511" y2="162" stroke="var(--diag-ink)" stroke-width="1.8" marker-end="url(#f3-fig1-arrow-solid)" />',

    '      <!-- Middle: Inside an SM -->',
    '      <rect x="294" y="166" width="434" height="122" rx="6" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.5" />',
    '      <text x="310" y="188" fill="var(--diag-ink)" font-size="13" font-weight="700">物理 SM（流多处理器 × 100+ 颗）· 片上极速区</text>',

    '      <rect x="310" y="198" width="194" height="76" rx="5" fill="var(--diag-bg)" stroke="var(--diag-green-stroke)" stroke-width="1.2" />',
    '      <text x="407" y="218" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">Warp 调度 + Tensor Core</text>',
    '      <text x="407" y="238" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">1 Warp = 32 线程齐步走</text>',
    '      <text x="407" y="258" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">硬件矩阵乘加 (MMA) 引擎</text>',

    '      <rect x="518" y="198" width="194" height="76" rx="5" fill="var(--diag-bg)" stroke="var(--diag-green-stroke)" stroke-width="1.2" />',
    '      <text x="615" y="218" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">片上 SRAM (SMEM + 寄存器)</text>',
    '      <text x="615" y="238" text-anchor="middle" fill="var(--diag-ink)" font-size="12">容量极小 (~200 KB/SM)</text>',
    '      <text x="615" y="258" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">带宽极快 (&gt;20 TB/s · ~20 周期)</text>',

    '      <!-- Bidirectional high-traffic arrow SM <-> HBM -->',
    '      <line x1="511" y1="288" x2="511" y2="322" stroke="var(--diag-ink)" stroke-width="2" marker-end="url(#f3-fig1-arrow-solid)" marker-start="url(#f3-fig1-arrow-solid)" />',
    '      <text x="522" y="310" fill="var(--diag-ink)" font-size="12" font-weight="600">L2 Cache → HBM 读写（带宽瓶颈）</text>',

    '      <!-- Bottom: HBM / GDDR Global Memory -->',
    '      <rect x="294" y="326" width="434" height="70" rx="6" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.5" />',
    '      <text x="511" y="349" text-anchor="middle" fill="var(--diag-ink)" font-size="13" font-weight="700">片外显存（GDDR6X / HBM3 / HBM4）：放模型权重与 KV Cache</text>',
    '      <text x="511" y="370" text-anchor="middle" fill="var(--diag-ink)" font-size="12">RTX 4090: 24 GB · 1.0 TB/s | A100: 80 GB · 2.0 TB/s | H100: 80 GB · 3.35 TB/s</text>',
    '      <text x="511" y="388" text-anchor="middle" fill="var(--diag-ink-muted)" font-size="12">延迟 400–600 周期：能在片上 SRAM 融合算完的中间值，绝不写回！</text>',
    '    </svg>',
    '  </div>',
    '  <figcaption class="diagram-caption">图 F3-1：给非 CUDA 开发者的 GPU 完整心智模型——理解异步流、PCIe 窄桥、Grid/Block/Warp 分发以及“片上 SRAM 极快但小、片外 HBM 够大但慢”的内存墙，即已打通 A1/A2 的底层语境。</figcaption>',
    '</figure>',

    '<h2 id="f3-gemm-roofline">二、矩阵乘法 <code>2MNK</code> 推导与屋顶线直觉：为什么 Decode 吃带宽、Prefill 吃算力？</h2>',
    '<p>在 <a class="cross-link" href="#f2">F2</a> 中我们看到了一句结论：“Prefill 吃算力，Decode 吃显存带宽”。现在我们只用初中乘法，<strong>三行推导</strong>彻底证明它，并为进入 <a class="cross-link" href="#a1">A1 屋顶线模型</a> 铺平道路。</p>',
    '<p>大模型 95% 以上的计算都是一次通用矩阵乘法（GEMM）：输入激活 <code>A</code>（形状 <code>[M, K]</code>，其中 <code>M = 批大小 B &times; 当前处理 Token 数 S</code>）乘以权重矩阵 <code>B</code>（形状 <code>[K, N]</code>），得到输出矩阵 <code>C</code>（形状 <code>[M, N]</code>）：</p>',
    '<ol>',
    '  <li><strong>总浮点运算量（FLOPs）</strong>：输出矩阵 <code>C</code> 共有 <code>M &times; N</code> 个元素；算出每 1 个元素，都需要对长度为 <code>K</code> 的行向量和列向量做一次点积——即 <code>K</code> 次乘法加 <code>K</code> 次加法 = <code>2K</code> 次浮点运算。因此整次矩阵乘法精确执行 <strong><code>2 &middot; M &middot; N &middot; K</code> FLOPs</strong>！</li>',
    '  <li><strong>总显存搬运字节数（Bytes）</strong>：假定每个元素占 <code>b</code> 字节（BF16 取 <code>2 B</code>），GPU 至少要从显存读入 <code>A</code>（<code>M&middot;K&middot;b</code>）、读入权重 <code>B</code>（<code>K&middot;N&middot;b</code>），再把结果 <code>C</code>（<code>M&middot;N&middot;b</code>）写回显存，合计 <strong><code>(M&middot;K + K&middot;N + M&middot;N) &middot; b</code> 字节</strong>。</li>',
    '  <li><strong>算术强度（Arithmetic Intensity, <code>I = FLOPs / Bytes</code>）</strong>：它衡量“每从显存费劲搬进 1 字节数据，GPU 能在片上做多少次浮点运算”。把 Llama-3.1 8B 的一张方阵权重 <code>K = 4,096, N = 4,096, BF16 (b = 2 B)</code> 代入不同 Token 批大小 <code>M</code>，震撼的结果瞬间浮现：</li>',
    '</ol>',

    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr>',
    '        <th scope="col">单步处理 Token 总数 M</th>',
    '        <th scope="col" class="num">浮点运算量 (2MNK)</th>',
    '        <th scope="col" class="num">显存搬运字节 (BF16)</th>',
    '        <th scope="col" class="num">算术强度 I (FLOPs/B)</th>',
    '        <th scope="col">对比 RTX 4090 拐点 (I* = 163.9)</th>',
    '      </tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong><code>M = 1</code>（单请求 Decode）</strong></td><td class="num">0.034 GFLOPs</td><td class="num">33.57 MB</td><td class="num"><strong>1.00</strong></td><td>远低于 <code>163.9</code> &rarr; <strong>重度带宽受限</strong>（算力利用率 &lt;1%）</td></tr>',
    '      <tr><td><strong><code>M = 16</code>（小批 Decode）</strong></td><td class="num">0.537 GFLOPs</td><td class="num">33.82 MB</td><td class="num"><strong>15.88</strong></td><td>搬运字节几乎没涨，算力翻 16 倍！仍处带宽受限区</td></tr>',
    '      <tr><td><strong><code>M = 128</code>（中批 Decode）</strong></td><td class="num">4.295 GFLOPs</td><td class="num">35.65 MB</td><td class="num"><strong>120.47</strong></td><td>逼近 RTX 4090 屋顶线拐点，接近饱和批</td></tr>',
    '      <tr><td><strong><code>M = 1,024</code>（Prefill 预填充）</strong></td><td class="num">34.360 GFLOPs</td><td class="num">50.33 MB</td><td class="num"><strong>682.67</strong></td><td>远超 <code>163.9</code>（也超 H100 <code>295.4</code>）&rarr; <strong>彻底算力受限！</strong></td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',
    '<p>盯着第二列和第三列看两秒钟，你就彻底悟透了现代大模型推理的核心秘密：当 <code>M</code> 从 <code>1</code> 涨到 <code>16</code>，<strong>显存搬运量只微增了 <code>0.7%</code>（<code>33.57 &rarr; 33.82 MB</code>），GPU 却一口气多算了 <code>16</code> 倍的 Token！</strong>因为那张 <code>33.55 MB</code> 的权重矩阵无论你算 1 个词还是算 16 个词都只读一遍——这就是 <strong>Continuous Batching（连续批处理）</strong> 能在几乎不拖慢单用户延迟的前提下把整卡吞吐拉高几十倍的物理本质！</p>',

    '<div class="formula-card">',
    '  <div class="formula-header">',
    '    <span>GEMM 精确算力/访存公式与屋顶线拐点 I*</span>',
    '    <span class="formula-tag">F3 · GEMM 2MNK &amp; ROOFLINE</span>',
    '  </div>',
    '  <div class="formula-expr">' +
    'FLOPs(GEMM) = 2 &middot; M &middot; N &middot; K                                 [单次矩阵乘浮点次数]\n' +
    'Bytes(GEMM) = (M&middot;K + K&middot;N + M&middot;N) &middot; b                         [读写三张矩阵总字节]\n' +
    'I_gemm      = FLOPs / Bytes  &approx;  2 &middot; M / b   (当 M &ll; K, N) [低批 Decode 极简法则!]\n' +
    'I*          = &Pi;_peak / &beta;_hbm                                [硬件屋顶线拐点 FLOPs/B]' +
    '</div>',
    '  <dl class="formula-legend">',
    '    <div><dt>I_gemm &approx; 2M / b</dt><dd>当 <code>M</code> 远小于矩阵宽 <code>K, N</code> 时，<code>KN</code> 权重主导流量，算术强度直接简化为 <code>2M / b</code>（BF16 下 <code>I &approx; M</code>；FP8 下 <code>I &approx; 2M</code>）</dd></div>',
    '    <div><dt>I* = &Pi; / &beta;</dt><dd>芯片峰值算力（TFLOPS）除以显存带宽（TB/s）：RTX 4090 BF16 <code>165.2 / 1.008 = 163.9</code>，A100 <code>153.0</code>，H100 <code>295.4</code></dd></div>',
    '    <div><dt>瓶颈判定</dt><dd><code>I &lt; I*</code> 卡显存带宽（提速靠降权重字节或加大批 <code>M</code>）；<code>I &ge; I*</code> 卡算力（提速靠更高 TFLOPS 硬件或低精度 Tensor Core）</dd></div>',
    '  </dl>',
    '  <p class="formula-intuition"><strong>一秒钟记住：</strong>在 BF16（<code>b = 2 B</code>）下，低并发 Decode 的算术强度就约等于你的并发批大小 <code>B</code>！只有当并发批 <code>B</code> 涨到接近硬件拐点 <code>I*</code>（如 <code>150–300</code> 路并发）时，昂贵的 GPU Tensor Core 才算真正吃饱。</p>',
    '</div>',

    '<details class="optional-deep deep-derivation">',
    '  <summary>全模型速算推导：为什么推理约等于 2·P·T FLOPs，训练约等于 6·P·T FLOPs？</summary>',
    '  <div class="optional-deep-body">',
    '    <p>把全模型所有线性层权重矩阵的元素总和记为总参数量 <code>P = &sum; (K_i &middot; N_i)</code>。前向处理 <code>T</code> 个 Token 时，每个权重参数恰好与输入做 <code>1</code> 次乘加（<code>2</code> FLOPs），因此整模型线性层前向计算量直接聚合为极其优雅的近似式：</p>',
    '    <div class="math-block">',
    '      <div>F_forward  &approx; 2 &middot; P &middot; T    (例: 8B 模型 Prefill 2,048 词 = 2 &times; 8.03e9 &times; 2,048 = 32.89 TFLOPs)</div>',
    '      <div>F_backward &approx; 4 &middot; P &middot; T    (反向传播须同时算输入激活梯度 dX 与权重梯度 dW，各 2&middot;P&middot;T)</div>',
    '      <div>F_train    = F_forward + F_backward &approx; 6 &middot; P &middot; T   (如启用激活重算则为 ~8&middot;P&middot;T，见 B2/B5)</div>',
    '      <div class="math-note">用这条速算验算开篇数字：8.03B 模型在 H100（<code>989.5 T</code> BF16）上 Prefill <code>2,048</code> 词理论算力下界仅 <code>32.89 / 989.5 = 33.2 ms</code>，在 A100（<code>312 T</code>）为 <code>105.4 ms</code>，在 RTX 4090（<code>165.2 T</code>）为 <code>199.1 ms</code>！</div>',
    '    </div>',
    '  </div>',
    '</details>',

    '<h2 id="f3-numeric-precision">三、IEEE-754 与大模型数值精度解剖：为什么 BF16 终结了 FP16 的 NaN 噩梦？</h2>',
    '<p>理解了“显存容量”与“显存带宽”为什么如此金贵之后，就立刻明白为什么大模型工程对每一个比特都斤斤计较——<strong>把每个参数从 4 字节（FP32）压到 2 字节（BF16）、1 字节（FP8）乃至 0.5 字节（INT4），显存占用直接砍半再砍半，单请求 Decode 速度也跟着翻倍再翻倍！</strong></p>',
    '<p>但在缩减比特数时，浮点数内部藏着一个决定训练生死的精妙设计。根据 <strong>IEEE-754 标准</strong>，任何二进制浮点数都由三段比特拼成：<code>(-1)^sign &times; 2^(exp - bias) &times; (1 + mantissa)</code>：</p>',
    '<ul>',
    '  <li><strong>符号位（Sign，1 bit）</strong>：决定正负号。</li>',
    '  <li><strong>指数位（Exponent，决定动态范围 Range）</strong>：决定能表示的最大数有多大、最小非零数有多小——<strong>训练不溢出 NaN 全靠它！</strong></li>',
    '  <li><strong>尾数位（Mantissa，决定有效数字精度 Precision）</strong>：决定相邻两个可表示浮点数之间的细腻程度——神经网络天然对微小的尾数舍入噪声不敏感。</li>',
    '</ul>',
    '<p>现在一眼就能解开开篇<strong>问题二（为什么 FP16 爱炸 NaN 而 BF16 稳如泰山）</strong>：传统 <strong>FP16（1-5-10）</strong> 只分了 5 位给指数，最大能表示的正数仅有区区 <strong><code>65,504</code></strong>！反向传播里稍大一点的激活或梯度瞬间突破 <code>65,504</code> 变成 <code>Inf &rarr; NaN</code>，而小于 <code>6.1 &times; 10^-5</code> 的小梯度又直接下溢归零，迫使工程师不得不维护繁琐易错的动态损失缩放器（<code>GradScaler</code>）。Google 提出的 <strong>BF16（Brain Float 16，1-8-7）</strong> 天才般地从 FP16 的尾数里“借”走 3 位直接补给指数——让指数位和 FP32 一模一样都是 <strong>8 位</strong>（最大正数高达 <strong><code>3.39 &times; 10^38</code></strong>），彻底拥有 FP32 的超大防溢范围，同时省下一半显存，一举终结了 <code>GradScaler</code> 时代！</p>',

    '<figure class="diagram-figure">',
    '  <div class="diagram-scroll">',
    '    <svg class="tech-diagram" viewBox="0 0 760 416" role="img" aria-label="图 F3-2：IEEE-754 与大模型主流浮点/整数精度比特位布局对比，以及 RTX 4090 24 GB 运行 Llama-3.1 8B 在 BF16 与 INT4 下的显存分配账本">',
    '      <defs>',
    '        <marker id="f3-fig2-arrow-solid" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '          <path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--diag-ink)" />',
    '        </marker>',
    '      </defs>',
    '      <rect x="0" y="0" width="760" height="416" rx="6" fill="var(--diag-bg)" />',
    '      <text x="380" y="26" text-anchor="middle" fill="var(--diag-ink)" font-size="15" font-weight="700">大模型主流数值精度比特布局（上）与 RTX 4090 24 GB 装机显存账本（下）</text>',

    '      <!-- Legend for bit fields -->',
    '      <rect x="180" y="38" width="16" height="12" rx="2" fill="var(--diag-coral)" stroke="var(--diag-coral-stroke)" />',
    '      <text x="202" y="49" fill="var(--diag-ink)" font-size="12" font-weight="600">符号位 Sign</text>',
    '      <rect x="310" y="38" width="16" height="12" rx="2" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" />',
    '      <text x="332" y="49" fill="var(--diag-ink)" font-size="12" font-weight="600">指数位 Exponent（防 NaN 范围）</text>',
    '      <rect x="530" y="38" width="16" height="12" rx="2" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" />',
    '      <text x="552" y="49" fill="var(--diag-ink)" font-size="12" font-weight="600">尾数位 Mantissa（精度）</text>',

    '      <!-- Top Panel: Bit-field bars (scale: 1 bit = 13px, start x=156) -->',
    '      <rect x="16" y="60" width="728" height="202" rx="8" fill="var(--diag-slate)" stroke="var(--diag-slate-stroke)" stroke-width="1.4" />',

    '      <!-- Row 1: FP32 (1-8-23 = 32 bits -> 416px) -->',
    '      <text x="28" y="88" fill="var(--diag-ink)" font-size="12" font-weight="700">FP32 (4 B)</text>',
    '      <rect x="156" y="72" width="13" height="22" rx="2" fill="var(--diag-coral)" stroke="var(--diag-coral-stroke)" /><text x="162" y="87" text-anchor="middle" fill="var(--diag-ink)" font-size="11">1</text>',
    '      <rect x="171" y="72" width="104" height="22" rx="2" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" /><text x="223" y="87" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">Exp: 8 bit</text>',
    '      <rect x="277" y="72" width="299" height="22" rx="2" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" /><text x="426" y="87" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="600">Mantissa: 23 bit</text>',
    '      <text x="588" y="88" fill="var(--diag-ink-muted)" font-size="12">Max 3.4e38 (主权重/优化器)</text>',

    '      <!-- Row 2: FP16 (1-5-10 = 16 bits -> 208px) -->',
    '      <text x="28" y="122" fill="var(--diag-ink)" font-size="12" font-weight="700">FP16 (2 B)</text>',
    '      <rect x="156" y="106" width="13" height="22" rx="2" fill="var(--diag-coral)" stroke="var(--diag-coral-stroke)" /><text x="162" y="121" text-anchor="middle" fill="var(--diag-ink)" font-size="11">1</text>',
    '      <rect x="171" y="106" width="65" height="22" rx="2" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" /><text x="203" y="121" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">5 bit!</text>',
    '      <rect x="238" y="106" width="130" height="22" rx="2" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" /><text x="303" y="121" text-anchor="middle" fill="var(--diag-ink)" font-size="12">Mantissa: 10 bit</text>',
    '      <text x="380" y="122" fill="var(--diag-ink)" font-size="12" font-weight="700">Max 仅 65,504 → 训练极易 NaN!</text>',

    '      <!-- Row 3: BF16 (1-8-7 = 16 bits) -->',
    '      <text x="28" y="156" fill="var(--diag-ink)" font-size="12" font-weight="700">BF16 (2 B)</text>',
    '      <rect x="156" y="140" width="13" height="22" rx="2" fill="var(--diag-coral)" stroke="var(--diag-coral-stroke)" /><text x="162" y="155" text-anchor="middle" fill="var(--diag-ink)" font-size="11">1</text>',
    '      <rect x="171" y="140" width="104" height="22" rx="2" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.8" /><text x="223" y="155" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">Exp: 8 bit ✓</text>',
    '      <rect x="277" y="140" width="91" height="22" rx="2" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" /><text x="322" y="155" text-anchor="middle" fill="var(--diag-ink)" font-size="12">7 bit</text>',
    '      <text x="380" y="156" fill="var(--diag-ink)" font-size="12" font-weight="700">同 FP32 范围 (3.4e38) · 无需 GradScaler</text>',

    '      <!-- Row 4: FP8 E4M3 & E5M2 -->',
    '      <text x="28" y="190" fill="var(--diag-ink)" font-size="12" font-weight="700">FP8 (1 B)</text>',
    '      <rect x="156" y="174" width="13" height="22" rx="2" fill="var(--diag-coral)" stroke="var(--diag-coral-stroke)" /><text x="162" y="189" text-anchor="middle" fill="var(--diag-ink)" font-size="11">1</text>',
    '      <rect x="171" y="174" width="52" height="22" rx="2" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" /><text x="197" y="189" text-anchor="middle" fill="var(--diag-ink)" font-size="12">E4</text>',
    '      <rect x="225" y="174" width="39" height="22" rx="2" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" /><text x="244" y="189" text-anchor="middle" fill="var(--diag-ink)" font-size="12">M3</text>',
    '      <text x="276" y="190" fill="var(--diag-ink-muted)" font-size="12">E4M3 (Max 448 前向/推理) | E5M2 (Max 57K 梯度)</text>',

    '      <!-- Row 5: INT4 / NF4 -->',
    '      <text x="28" y="224" fill="var(--diag-ink)" font-size="12" font-weight="700">INT4 / NF4</text>',
    '      <rect x="156" y="208" width="60" height="22" rx="2" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.4" /><text x="186" y="223" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">4 bit</text>',
    '      <text x="228" y="224" fill="var(--diag-ink)" font-size="12">~0.55 B/参数 (含分组缩放因子) · 单卡跑大模型/QLoRA 神器</text>',

    '      <text x="28" y="250" fill="var(--diag-ink-muted)" font-size="12">速算口诀：7B 权重 ≈ 28 GB (FP32) → 14 GB (BF16) → 7 GB (FP8) → 3.5–4.0 GB (INT4)</text>',

    '      <!-- Bottom Panel: RTX 4090 24GB VRAM Budget for Llama-3.1 8B -->',
    '      <rect x="16" y="276" width="728" height="126" rx="8" fill="var(--diag-slate)" stroke="var(--diag-slate-stroke)" stroke-width="1.4" />',
    '      <text x="30" y="299" fill="var(--diag-ink)" font-size="13" font-weight="700">单张 RTX 4090（24 GB 显存）部署 Llama-3.1 8B 账本对比（1.0 TB/s 带宽）</text>',

    '      <!-- Bar 1: BF16 (24 GB = 576px -> 24px/GB, start x=150) -->',
    '      <text x="30" y="334" fill="var(--diag-ink)" font-size="12" font-weight="700">BF16 (2 B)</text>',
    '      <rect x="150" y="314" width="385" height="28" rx="4" fill="var(--diag-blue)" stroke="var(--diag-blue-stroke)" stroke-width="1.3" />',
    '      <text x="342" y="333" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">权重 16.06 GB (67%) · ~63 tok/s 上界</text>',
    '      <rect x="537" y="314" width="60" height="28" rx="4" fill="var(--diag-coral)" stroke="var(--diag-coral-stroke)" />',
    '      <text x="567" y="333" text-anchor="middle" fill="var(--diag-ink)" font-size="12">系统 2.5</text>',
    '      <rect x="599" y="314" width="127" height="28" rx="4" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" />',
    '      <text x="662" y="333" text-anchor="middle" fill="var(--diag-ink)" font-size="12">KV 5.4 GB</text>',

    '      <!-- Bar 2: INT4/AWQ -->',
    '      <text x="30" y="376" fill="var(--diag-ink)" font-size="12" font-weight="700">INT4 (0.55 B)</text>',
    '      <rect x="150" y="356" width="106" height="28" rx="4" fill="var(--diag-amber)" stroke="var(--diag-amber-stroke)" stroke-width="1.4" />',
    '      <text x="203" y="375" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">4.42 GB</text>',
    '      <rect x="258" y="356" width="48" height="28" rx="4" fill="var(--diag-coral)" stroke="var(--diag-coral-stroke)" />',
    '      <text x="282" y="375" text-anchor="middle" fill="var(--diag-ink)" font-size="12">2.0</text>',
    '      <rect x="308" y="356" width="418" height="28" rx="4" fill="var(--diag-green)" stroke="var(--diag-green-stroke)" stroke-width="1.3" />',
    '      <text x="517" y="375" text-anchor="middle" fill="var(--diag-ink)" font-size="12" font-weight="700">剩余 17.58 GB 充裕 KV 空间 · ~228 tok/s 带宽上界 (提速 3.6×!)</text>',
    '    </svg>',
    '  </div>',
    '  <figcaption class="diagram-caption">图 F3-2：IEEE-754 与 ML 专用低精度位布局对比（上），及 RTX 4090 24 GB 运行 Llama-3.1 8B 在 BF16 与 INT4 下的显存空间和理论吐字速度对比（下）。</figcaption>',
    '</figure>',

    '<div class="data-table-wrap">',
    '  <table class="data-table">',
    '    <thead>',
    '      <tr>',
    '        <th scope="col">数值格式</th>',
    '        <th scope="col" class="num">位布局 (S-E-M)</th>',
    '        <th scope="col" class="num">字节/参数</th>',
    '        <th scope="col" class="num">最大正数</th>',
    '        <th scope="col" class="num">Llama-3.1 8B 权重</th>',
    '        <th scope="col">大模型工程典型职责</th>',
    '      </tr>',
    '    </thead>',
    '    <tbody>',
    '      <tr><td><strong>FP32</strong></td><td class="num">1 - 8 - 23</td><td class="num"><code>4.00 B</code></td><td class="num"><code>3.40&times;10^38</code></td><td class="num">32.12 GB</td><td>训练主权重副本（Master Weights）、AdamW 动量/方差、Softmax 规约累加</td></tr>',
    '      <tr><td><strong>FP16</strong></td><td class="num">1 - 5 - 10</td><td class="num"><code>2.00 B</code></td><td class="num"><strong><code>65,504</code></strong></td><td class="num">16.06 GB</td><td>老旧 Turing/Volta 显卡（T4/V100）推理；训练极易 NaN 需配 <code>GradScaler</code></td></tr>',
    '      <tr><td><strong>BF16</strong></td><td class="num">1 - 8 - 7</td><td class="num"><code>2.00 B</code></td><td class="num"><code>3.39&times;10^38</code></td><td class="num"><strong>16.06 GB</strong></td><td>Ampere/Ada/Hopper/Blackwell <strong>默认黄金训练与高精度推理格式</strong></td></tr>',
    '      <tr><td><strong>FP8 (E4M3 / E5M2)</strong></td><td class="num">1-4-3 / 1-5-2</td><td class="num"><code>1.00 B</code></td><td class="num"><code>448 / 57,344</code></td><td class="num"><strong>8.03 GB</strong></td><td>Ada(4090/L40S)/Hopper(H100)/Blackwell 生产级 <code>2&times;</code> 吞吐量化推理与前沿预训练</td></tr>',
    '      <tr><td><strong>INT8</strong></td><td class="num">整数 (-128..127)</td><td class="num"><code>1.00 B</code></td><td class="num">缩放决定</td><td class="num">~8.2 GB</td><td>权重量化或 W8A8（SmoothQuant）通用整型推理加速</td></tr>',
    '      <tr><td><strong>INT4 / NF4 / AWQ</strong></td><td class="num">4-bit + 分组缩放</td><td class="num"><code>~0.55 B</code></td><td class="num">分组缩放</td><td class="num"><strong>~4.42 GB</strong></td><td>消费级单卡（4090/Mac）本地推理神器（AWQ/GGUF）与单卡 QLoRA 微调（NF4）</td></tr>',
    '    </tbody>',
    '  </table>',
    '</div>',

    '<p>现在回看开篇<strong>问题一</strong>，三秒钟就能心算清楚：Llama-3.1 8B（<code>8.03B</code> 参数）在 BF16 下权重是 <code>16.06 GB</code>（约 <code>14.96 GiB</code>）。24 GB RTX 4090 扣掉权重和约 <code>2.5 GB</code> CUDA/PyTorch 运行时开销后，只剩下约 <strong><code>5.4 GB</code></strong> 留给 KV Cache——它<strong>完全能跑</strong>，但只够容纳约 <code>40K</code> Token 的并发 KV！如果你不加参数直接启动 <code>vllm serve</code>，引擎按 Llama-3.1 默认的 <code>128K</code> 最大上下文（单条就要 <code>17.2 GB</code> KV！）去预分配显存，自然瞬间 OOM！只要加上 <code>--max-model-len 8192</code>，或切换到 INT4/AWQ（权重骤降至 <code>4.42 GB</code>，带宽理论吐字上限也从 <code>62.8 tok/s</code> 飙升至 <code>228.2 tok/s</code>！），立刻丝滑起飞。更前沿的硬件 FP4 量化与低精度训练动力学将在 <a class="cross-link" href="#a1">A1</a>、<a class="cross-link" href="#a4">A4</a>、<a class="cross-link" href="#a8">A8</a> 与 <a class="cross-link" href="#b3">B3</a> 中深入展开。</p>',

    '<div class="formula-card">',
    '  <div class="formula-header">',
    '    <span>3 秒单卡装机显存与全参微调显存心算公式</span>',
    '    <span class="formula-tag">F3 · VRAM &amp; PRECISION</span>',
    '  </div>',
    '  <div class="formula-expr">' +
    'M_weights_infer &approx; P &middot; b_w                              [7B BF16 &approx; 14 GB | INT4 &approx; 3.5–4.0 GB]\n' +
    'M_infer_total   = M_weights + M_kv + M_ovh &le; 0.88 &middot; M_cap  [必留 10–15% CUDA/激活余量]\n' +
    'M_full_adamw    &approx; (2 + 2 + 4 + 8) &middot; P = 16 &middot; P Bytes     [8B 全参微调 &approx; 128 GB &rArr; 单卡必用 QLoRA!]' +
    '</div>',
    '  <dl class="formula-legend">',
    '    <div><dt>b_w</dt><dd>权重量化字节宽：BF16 = <code>2 B</code>，FP8 = <code>1 B</code>，INT4/AWQ/NF4（含每 64–128 权重共享缩放因子）= <code>~0.55 B</code></dd></div>',
    '    <div><dt>16 &middot; P Bytes</dt><dd>全参混合精度 AdamW 训练的四大静存：BF16 权重 (<code>2P</code>) + BF16 梯度 (<code>2P</code>) + FP32 主权重 (<code>4P</code>) + Adam 一二阶矩 <code>m,v</code> (<code>8P</code>)——单张 24 GB 显卡训 8B 模型必须用 <a class="cross-link" href="#b7">B7 QLoRA</a></dd></div>',
    '    <div><dt>0.88 &middot; M_cap</dt><dd>切勿把显卡标称 <code>24 GB</code> 填满到 <code>24.0 GB</code>：CUDA Context、算子临时缓冲与显存对齐碎片通常固定吃掉 <code>1.5–3.0 GB</code></dd></div>',
    '  </dl>',
    '  <p class="formula-intuition"><strong>一招避坑：</strong>拿到新机器想评估能不能跑某个模型，先做两道心算——<strong>推理静态权重 = 参数量(B) &times; 精度字节</strong>，<strong>全参训练静存 = 参数量(B) &times; 16 GB</strong>。3 秒就能淘汰 90% 不切实际的硬件选型方案。</p>',
    '</div>',

    '<h3 id="f3-lab-starter">交互实验室（Starter 模式）：单卡显存、带宽与屋顶线实操计算器</h3>',
    '<p>下面嵌入了预置为 <strong>Starter 入门模式</strong>（默认 <code>RTX 4090 24 GB + Llama-3.1 8B</code>）的 <strong>Calc 1 显存与屋顶线计算器</strong>。试着把精度在 <code>BF16 / FP8 / INT4</code> 之间切换，或把显卡换成 <code>RTX 5090 / L40S / A100 / M4 Max</code>，亲手验证单卡显存余额与理论吐字速度的变化：</p>',
    '<div class="lab-mount" data-lab="calc-1" data-mode="starter"></div>',

    '<h2 id="f3-hello-world">四、0&rarr;1 端到端实战：三条 10 分钟可运行的“Hello World”配方</h2>',
    '<p>概念已经全部打通，现在动手把你的大模型工程之旅真正跑起来！下面按本站三大进阶轨道准备了 <strong>3 份极简、无黑盒、可直接复制运行</strong>的“Hello World”起步配方——跑完哪一份，就可以直接无缝跨入对应轨道：</p>',

    '<ol class="step-timeline">',
    '  <li class="step-item">',
    '    <div class="step-head"><span class="step-num">01</span><span class="step-title">Infra Quickstart：单卡 <code>vllm serve</code> + SSE 流式对话 + <code>/metrics</code> 观测</span><span class="step-badge">直通 Track A (A1/A3/A7/A8)</span></div>',
    '    <div class="step-body">一条命令拉起兼容 OpenAI 协议的生产级单卡推理服务，用 <code>curl</code> 观察流式 SSE 吐字与 <code>logprobs</code>，并读取 Prometheus <code>/metrics</code> 里的真实 TTFT、TPOT 与 KV Cache 水位。</div>',
    '  </li>',
    '  <li class="step-item">',
    '    <div class="step-head"><span class="step-num">02</span><span class="step-title">Kernel Quickstart：25 行 Triton <code>vector_add</code> + <code>fused_softmax</code></span><span class="step-badge">直通 A2 算子内核</span></div>',
    '    <div class="step-body">不用写一行复杂的 C++ CUDA 样板代码——用 Python 风格的 OpenAI Triton 亲手体验 <code>tl.program_id(0)</code>、边界 <code>mask</code>、片上 SRAM 融合 Softmax 与规范的 <code>torch.cuda.Event</code> 计时。</div>',
    '  </li>',
    '  <li class="step-item">',
    '    <div class="step-head"><span class="step-num">03</span><span class="step-title">Agent Quickstart：50 行零框架 OpenAI 兼容 Tool-Calling Agent 循环</span><span class="step-badge">直通 Track C (C7/C1/C2)</span></div>',
    '    <div class="step-body">直接对接你刚启动的本地 vLLM 或任意云端 API，不依赖任何重型框架，手写标准 <code>tools</code> JSON Schema &rarr; 识别 <code>finish_reason == "tool_calls"</code> &rarr; 执行本地函数 &rarr; 回传 <code>role: "tool"</code> 的完整自主闭环！</div>',
    '  </li>',
    '</ol>',

    '<div class="code-tabs" data-code-tabs>',
    '  <div class="code-tablist" role="tablist" aria-label="0到1三条可运行 Hello World 配方：Infra、Kernel 与 Agent">',
    '    <button type="button" role="tab" aria-selected="true">配方 1：单卡 vLLM 服务 + SSE + /metrics (bash)</button>',
    '    <button type="button" role="tab" aria-selected="false">配方 2：Triton vector_add + fused_softmax (triton)</button>',
    '    <button type="button" role="tab" aria-selected="false">配方 3：50 行零框架 Tool-Calling Agent (python)</button>',
    '  </div>',
    '  <div class="code-tab-panel" role="tabpanel">',
    '    <pre class="code-block" data-title="vllm_quickstart.sh"><code data-lang="bash"># ======================================================================\n' +
    '# 1) 安装并启动单卡 OpenAI 兼容推理服务（RTX 4090 24GB / A100 80GB 通用）\n' +
    '#    注意：24GB 显卡务必限制 --max-model-len 防默认 128K KV 撑爆显存！\n' +
    '# ======================================================================\n' +
    'pip install -U vllm\n' +
    '\n' +
    '# 方式 A：80GB A100/H100 或 24GB 4090 (限制 8K 上下文) 直接 BF16 启动\n' +
    'vllm serve meta-llama/Llama-3.1-8B-Instruct \\\n' +
    '  --dtype bfloat16 \\\n' +
    '  --max-model-len 8192 \\\n' +
    '  --gpu-memory-utilization 0.88 \\\n' +
    '  --enable-auto-tool-choice \\\n' +
    '  --tool-call-parser llama3_json \\\n' +
    '  --port 8000\n' +
    '\n' +
    '# （若在 24GB 4090 上需大并发/32K 长上下文，改用 FP8 动态量化或 AWQ 模型）\n' +
    '# vllm serve Qwen/Qwen2.5-7B-Instruct-AWQ --quantization awq_marlin --max-model-len 32768 --port 8000\n' +
    '\n' +
    '# ======================================================================\n' +
    '# 2) 发送流式 SSE 对话请求（同时返回 top_logprobs 观测置信度）\n' +
    '# ======================================================================\n' +
    'curl -N http://127.0.0.1:8000/v1/chat/completions \\\n' +
    '  -H "Content-Type: application/json" \\\n' +
    '  -d \'{\n' +
    '    "model": "meta-llama/Llama-3.1-8B-Instruct",\n' +
    '    "messages": [\n' +
    '      {"role": "system", "content": "用一句话精准回答技术问题。"},\n' +
    '      {"role": "user", "content": "为什么 BF16 比 FP16 更不容易在训练中出现 NaN？"}\n' +
    '    ],\n' +
    '    "temperature": 0.2,\n' +
    '    "max_tokens": 128,\n' +
    '    "stream": true,\n' +
    '    "logprobs": true\n' +
    '  }\'\n' +
    '\n' +
    '# ======================================================================\n' +
    '# 3) 查看 Prometheus 黄金可观测指标（KV 水位、TTFT、TPOT 与排队数）\n' +
    '# ======================================================================\n' +
    'curl -s http://127.0.0.1:8000/metrics | grep -E "gpu_cache_usage_perc|time_to_first_token|time_per_output_token|num_requests_waiting" | head -n 20</code></pre>',
    '  </div>',
    '  <div class="code-tab-panel" role="tabpanel" hidden>',
    '    <pre class="code-block" data-title="triton_hello_kernels.py"><code data-lang="triton">"""25 行入门 Triton：从 vector_add 到片上 SRAM 融合 fused_softmax + CUDA Event 计时。"""\n' +
    'import torch\n' +
    'import triton\n' +
    'import triton.language as tl\n' +
    '\n' +
    '@triton.jit\n' +
    'def vector_add_kernel(x_ptr, y_ptr, out_ptr, n_elements, BLOCK: tl.constexpr):\n' +
    '    # 每个程序实例（对应一个 Thread Block/CTA）按编号认领连续的 BLOCK 个元素\n' +
    '    pid = tl.program_id(axis=0)\n' +
    '    offsets = pid * BLOCK + tl.arange(0, BLOCK)\n' +
    '    mask = offsets &lt; n_elements  # 关键边界掩码：防尾部越界读写触发 Illegal Memory Access!\n' +
    '    x = tl.load(x_ptr + offsets, mask=mask)\n' +
    '    y = tl.load(y_ptr + offsets, mask=mask)\n' +
    '    tl.store(out_ptr + offsets, x + y, mask=mask)\n' +
    '\n' +
    '@triton.jit\n' +
    'def fused_softmax_kernel(in_ptr, out_ptr, row_stride, n_cols, BLOCK: tl.constexpr):\n' +
    '    # 每个 Block 认领 1 整行：从 HBM 读一次进片上 SRAM，一口气做完 max/exp/sum/div！\n' +
    '    row_idx = tl.program_id(0)\n' +
    '    cols = tl.arange(0, BLOCK)\n' +
    '    mask = cols &lt; n_cols\n' +
    '    row = tl.load(in_ptr + row_idx * row_stride + cols, mask=mask, other=-float("inf"))\n' +
    '    row_minus_max = row - tl.max(row, axis=0)\n' +
    '    num = tl.exp(row_minus_max)\n' +
    '    probs = num / tl.sum(num, axis=0)\n' +
    '    tl.store(out_ptr + row_idx * row_stride + cols, probs, mask=mask)\n' +
    '\n' +
    'def benchmark_demo() -&gt; None:\n' +
    '    assert torch.cuda.is_available(), "本示例需要支持 CUDA 的 GPU"\n' +
    '    # 1) 验证 vector_add\n' +
    '    x = torch.randn(100_000, device="cuda", dtype=torch.bfloat16)\n' +
    '    y = torch.randn_like(x)\n' +
    '    out = torch.empty_like(x)\n' +
    '    grid = lambda meta: (triton.cdiv(x.numel(), meta["BLOCK"]),)\n' +
    '    vector_add_kernel[grid](x, y, out, x.numel(), BLOCK=1024)\n' +
    '    assert torch.allclose(out, x + y)\n' +
    '\n' +
    '    # 2) 验证 fused_softmax 并用 CUDA Event 精准计时（避开异步发射计时陷阱！）\n' +
    '    mat = torch.randn((4096, 1024), device="cuda", dtype=torch.float32)\n' +
    '    res = torch.empty_like(mat)\n' +
    '    block = triton.next_power_of_2(mat.shape[1])\n' +
    '    fused_softmax_kernel[(mat.shape[0],)](mat, res, mat.stride(0), mat.shape[1], BLOCK=block)\n' +
    '    assert torch.allclose(res, torch.softmax(mat, dim=-1), atol=1e-5)\n' +
    '\n' +
    '    start, end = torch.cuda.Event(enable_timing=True), torch.cuda.Event(enable_timing=True)\n' +
    '    start.record()\n' +
    '    for _ in range(100):\n' +
    '        fused_softmax_kernel[(mat.shape[0],)](mat, res, mat.stride(0), mat.shape[1], BLOCK=block)\n' +
    '    end.record()\n' +
    '    torch.cuda.synchronize()\n' +
    '    ms = start.elapsed_time(end) / 100.0\n' +
    '    gb_s = (2 * mat.numel() * mat.element_size() / 1e9) / (ms / 1e3)\n' +
    '    print(f"Fused Softmax avg = {ms:.3f} ms | Effective HBM BW = {gb_s:.1f} GB/s")\n' +
    '\n' +
    'if __name__ == "__main__":\n' +
    '    benchmark_demo()</code></pre>',
    '  </div>',
    '  <div class="code-tab-panel" role="tabpanel" hidden>',
    '    <pre class="code-block" data-title="minimal_tool_agent.py"><code data-lang="python">"""50 行零框架 OpenAI 兼容 Tool-Calling Agent 循环（可直连本地 vLLM 或任意云端 API）。"""\n' +
    'import json\n' +
    'import os\n' +
    'from openai import OpenAI  # pip install openai\n' +
    '\n' +
    'def estimate_vram_gb(params_billion: float, precision: str = "bf16") -&gt; dict:\n' +
    '    """本地可执行工具：估算模型静态权重显存（GB）并给出单卡建议。"""\n' +
    '    bytes_map = {"fp32": 4.0, "bf16": 2.0, "fp16": 2.0, "fp8": 1.0, "int4": 0.55}\n' +
    '    b = bytes_map.get(precision.lower(), 2.0)\n' +
    '    gb = round(params_billion * b, 2)\n' +
    '    return {"params_b": params_billion, "precision": precision, "weight_gb": gb, "fits_24gb": gb &lt;= 19.5}\n' +
    '\n' +
    'TOOLS_REGISTRY = {"estimate_vram_gb": estimate_vram_gb}\n' +
    'TOOLS_SCHEMA = [{\n' +
    '    "type": "function",\n' +
    '    "function": {\n' +
    '        "name": "estimate_vram_gb",\n' +
    '        "description": "根据模型参数量（十亿 B）与精度计算静态权重显存并判断是否适合 24GB 单卡。",\n' +
    '        "parameters": {\n' +
    '            "type": "object",\n' +
    '            "properties": {\n' +
    '                "params_billion": {"type": "number", "description": "参数量，如 8.03 或 70"},\n' +
    '                "precision": {"type": "string", "enum": ["fp32", "bf16", "fp8", "int4"]},\n' +
    '            },\n' +
    '            "required": ["params_billion", "precision"],\n' +
    '        },\n' +
    '    },\n' +
    '}]\n' +
    '\n' +
    'def run_agent(user_query: str, max_steps: int = 5) -&gt; str:\n' +
    '    # 直连本地 vLLM (http://127.0.0.1:8000/v1) 或任意 OpenAI 兼容端点\n' +
    '    client = OpenAI(\n' +
    '        base_url=os.getenv("OPENAI_BASE_URL", "http://127.0.0.1:8000/v1"),\n' +
    '        api_key=os.getenv("OPENAI_API_KEY", "EMPTY"),\n' +
    '    )\n' +
    '    model = os.getenv("LLM_MODEL", "meta-llama/Llama-3.1-8B-Instruct")\n' +
    '    messages = [\n' +
    '        {"role": "system", "content": "你是严谨的 AI 基础设施助手，涉及显存计算必须调用工具。"},\n' +
    '        {"role": "user", "content": user_query},\n' +
    '    ]\n' +
    '    for _ in range(max_steps):\n' +
    '        resp = client.chat.completions.create(model=model, messages=messages, tools=TOOLS_SCHEMA, temperature=0.1)\n' +
    '        choice = resp.choices[0]\n' +
    '        messages.append(choice.message.model_dump(exclude_none=True))\n' +
    '        if choice.finish_reason != "tool_calls" or not choice.message.tool_calls:\n' +
    '            return choice.message.content or ""\n' +
    '        for tc in choice.message.tool_calls:\n' +
    '            try:\n' +
    '                args = json.loads(tc.function.arguments)\n' +
    '                result = TOOLS_REGISTRY[tc.function.name](**args)\n' +
    '            except Exception as err:\n' +
    '                result = {"error": f"工具执行失败: {err}"}  # 把错误回传给模型自修复\n' +
    '            messages.append({"role": "tool", "tool_call_id": tc.id, "content": json.dumps(result, ensure_ascii=False)})\n' +
    '    return "超过最大步数限制，终止循环。"\n' +
    '\n' +
    'if __name__ == "__main__":\n' +
    '    print(run_agent("请帮我分别算一下 8.03B 模型在 bf16 和 int4 下能不能塞进 24GB 显卡？"))</code></pre>',
    '  </div>',
    '</div>',

    '<details class="optional-deep deep-spec">',
    '  <summary>协议与计时细节：SSE 流式块结构与 time.perf_counter() 测不准 GPU 的根因</summary>',
    '  <div class="optional-deep-body">',
    '    <p><strong>1. 流式 SSE（Server-Sent Events）线协议：</strong>开启 <code>"stream": true</code> 后，服务端每吐出一个 Token 就立即推送一行 <code>data: {"choices":[{"delta":{"content":"字"}}]} \\n\\n</code>，生成结束时推送 <code>data: [DONE]\\n\\n</code>。这也是网页对话能实现“打字机效果”并把用户感知延迟锁定在 TTFT 而非整段等待时间的底层机制（生产级代理缓冲禁用与断线取消详见 <a class="cross-link" href="#a7">A7</a> 与 <a class="cross-link" href="#c8">C8</a>）。</p>',
    '    <p><strong>2. 为什么不能直接用 <code>time.perf_counter()</code> 给 PyTorch GPU 算子测速？</strong>因为 GPU 执行完全异步：<code>t0 = time.perf_counter(); C = A @ B; t1 = time.perf_counter()</code> 测出来的往往只有 <code>0.03 ms</code>——那是 CPU 把命令塞进 CUDA Stream 的入队时间，GPU 甚至还没开始算！正确的做法是先预热（Warmup）2–5 步消除首次 JIT 编译开销，再用成对的 <code>torch.cuda.Event</code> 打点并在末尾调用 <code>torch.cuda.synchronize()</code>。</p>',
    '  </div>',
    '</details>',

    '<h2 id="f3-runbook">五、线上排障 Runbook 与高频工程陷阱</h2>',
    '<p>下面五条排障规则覆盖了新手首次部署单卡推理、写 Triton 算子与调试工具调用 Agent 时最常遇见的“拦路虎”：</p>',

    '<div class="runbook-box">',
    '  <p class="runbook-title">ON-CALL RUNBOOK · 单卡入门部署、数值精度与首个 Agent 排障矩阵</p>',
    '  <div class="data-table-wrap">',
    '    <table class="data-table runbook-table">',
    '      <thead>',
    '        <tr><th scope="col">新手高频症状</th><th scope="col">第一定位信号</th><th scope="col">底层根因</th><th scope="col">止损与修复动作</th></tr>',
    '      </thead>',
    '      <tbody>',
    '        <tr><td><strong>24 GB 显卡跑 8B BF16 启动即 OOM</strong></td><td>vLLM 报错 <code>KV cache memory is negative</code> 或 <code>max_model_len=131072 exceeds capacity</code></td><td>引擎按模型配置里的 <code>128K</code> 最大上下文预留 KV Cache，而 24 GB 卡仅余 ~<code>5.4 GB</code></td><td>显式设置 <code>--max-model-len 8192 --gpu-memory-utilization 0.88</code>，或切换 AWQ/FP8 权重</td></tr>',
    '        <tr><td><strong>微调跑了几十步 Loss 突然变 <code>NaN</code></strong></td><td>打印梯度范数 <code>grad_norm = inf</code>，同时训练配置为 <code>fp16=True</code></td><td>FP16 最大正数仅 <code>65,504</code>，激活或梯度尖峰溢出</td><td>Ampere/Ada/Hopper 及以上显卡一律切 <code>bf16=True</code> 并配梯度裁剪 <code>max_grad_norm = 1.0</code></td></tr>',
    '        <tr><td><strong>手写 Triton 核报 <code>CUDA error: an illegal memory access</code></strong></td><td>当张量长度不是 <code>BLOCK</code>（如 <code>1024</code>）的整数倍时必现崩溃</td><td>最后一个 Block 的 <code>offsets</code> 超出了数组总长 <code>n_elements</code> 且遗漏了 <code>mask</code> 保护</td><td>所有 <code>tl.load / tl.store</code> 必须带 <code>mask = offsets &lt; n_elements</code>（规约前用 <code>other=-inf</code> 或 <code>0.0</code> 填充）</td></tr>',
    '        <tr><td><strong>GPU <code>nvidia-smi</code> 占用率飙到 100%，吐字速度却依然很慢</strong></td><td><code>nvidia-smi</code> 报 <code>GPU-Util: 99%</code>，但 MFU 仅 <code>1–3%</code></td><td><code>GPU-Util</code> 只衡量“过去 1 秒内有没有任意核在跑”，不代表 Tensor Core 满载——低批 Decode 99% 时间都在等显存带宽！</td><td>不要被 <code>GPU-Util</code> 迷惑，改看 <code>/metrics</code> 的 TTFT/TPOT 或用 <code>ncu</code> / Calc 1 查真实 MBU/MFU（见 <a class="cross-link" href="#a1">A1</a>）</td></tr>',
    '        <tr><td><strong>Agent 第二轮调用 API 直接报 HTTP 400 Bad Request</strong></td><td>错误信息提示 <code>An assistant message with tool_calls must be followed by tool messages</code></td><td>上一轮助手发出了多个 <code>tool_calls</code>，但回传的 <code>messages</code> 遗漏了其中某个 <code>tool_call_id</code> 的 <code>role: "tool"</code> 消息</td><td>严格遍历 <code>choice.message.tool_calls</code> 为<strong>每一个</strong> <code>tc.id</code> 追加配对的 <code>role: "tool"</code> 响应（出错也要回传 JSON 错误）</td></tr>',
    '      </tbody>',
    '    </table>',
    '  </div>',
    '</div>',

    '<details class="optional-deep deep-runbook">',
    '  <summary>上机前 3 条 10 秒黄金自检命令：核验驱动、BF16 硬件支持与真实可用显存</summary>',
    '  <div class="optional-deep-body">',
    '    <p>拿到一台新 GPU 机器或容器后，别急着拉模型，先跑三条 10 秒体检：（1）<code>nvidia-smi</code> 核对显存是否被僵尸进程占满以及驱动支持的最高 CUDA 版本；（2）<code>python3 -c "import torch; print(torch.cuda.get_device_name(0), \'bf16=\', torch.cuda.is_bf16_supported(), \'vram_gb=\', round(torch.cuda.get_device_properties(0).total_memory/1e9, 2))"</code> 确认 PyTorch 正确绑定 GPU 且原生支持 BF16；（3）若从 HuggingFace 拉模型，提前 <code>export HF_HUB_ENABLE_HF_TRANSFER=1</code> 并确认磁盘可用空间大于权重体积的 <code>2.2&times;</code>，避免下载一半磁盘写满。</p>',
    '  </div>',
    '</details>',

    '<div class="pitfall-box">',
    '  <p class="callout-title">GPU 硬件与数值精度五大新手误区</p>',
    '  <ul>',
    '    <li><strong>误区 1：“<code>nvidia-smi</code> 显示 GPU-Util 100%，说明我的算力已经榨干了！”</strong> 证伪：<code>GPU-Util</code> 是粗粒度时间片采样指标，哪怕只有一个低效核一直在苦等 HBM 显存，它也显示 <code>99–100%</code>。衡量真实算力利用率必须看 MFU，衡量带宽利用率必须看 MBU。</li>',
    '    <li><strong>误区 2：“FP16 和 BF16 都是 16-bit，所以精度和稳定性差不多。”</strong> 证伪：两者动态范围差了 <strong>33 个数量级</strong>（<code>6.55&times;10^4</code> vs <code>3.39&times;10^38</code>）！现代 NVIDIA 显卡（RTX 30/40/50、A100/H100/B200）做训练请毫不犹豫选 <strong>BF16</strong>。</li>',
    '    <li><strong>误区 3：“在 PyTorch 循环里每步打印 <code>print(loss.item())</code> 只是打一行日志，几乎零开销。”</strong> 证伪：<code>.item()</code> 会强制阻塞 CPU 并同步排空整条 CUDA Stream（D2H 拷贝 + 全局屏障），在高速训练或解码中每步调用一次可直接吃掉 <code>15–40%</code> 端到端吞吐！请每隔 <code>10–50</code> 步再记录一次指标。</li>',
    '    <li><strong>误区 4：“8B 模型 BF16 权重 16 GB，那在 24 GB 显卡上一定能做全参微调。”</strong> 证伪：全参 AdamW 需要存储权重、梯度、FP32 主权重与优化器动量/方差，合计约 <code>16 &times; P = 128 GB</code>（不含激活！）。单卡 24 GB 微调 8B 模型请直接使用 <a class="cross-link" href="#b7">B7 QLoRA（NF4 + LoRA）</a>，把显存压进 <code>10–14 GB</code>。</li>',
    '    <li><strong>误区 5：“用 Python <code>time.time()</code> 包住一行 <code>torch.matmul</code>，就能测出 GPU 算力。”</strong> 证伪：异步队列下 <code>time.time()</code> 只测到 CPU 派单耗时，可能虚高出几十倍的假 TFLOPS！测 GPU 时间永远配对 <code>torch.cuda.synchronize()</code> 或 <code>torch.cuda.Event</code>。</li>',
    '  </ul>',
    '</div>',

    '<h2 id="f3-wrapup">六、本章速查、小结、思考题与参考文献</h2>',
    '<h3 id="f3-cheatsheet">1. GPU 硬件、2MNK 与数值精度速查表</h3>',
    '<div class="cheatsheet-box">',
    '  <div class="data-table-wrap">',
    '    <table class="cheatsheet-table">',
    '      <thead>',
    '        <tr><th scope="col">核心概念 / 速算规则</th><th scope="col">精确数值或公式</th><th scope="col">进阶去向</th></tr>',
    '      </thead>',
    '      <tbody>',
    '        <tr><td><strong>GPU 并行四层模型</strong></td><td><code>Grid &rarr; Block (SM/SRAM) &rarr; Warp (32 线程) &rarr; Thread</code></td><td><a class="cross-link" href="#a2">A2 GPU 算子与 FlashAttention</a></td></tr>',
    '        <tr><td><strong>GEMM 与屋顶线</strong></td><td><code>2MNK</code> FLOPs · <code>I_decode &approx; 2B / b</code> · <code>I* = &Pi; / &beta;</code></td><td><a class="cross-link" href="#a1">A1 六代芯片与屋顶线精算</a></td></tr>',
    '        <tr><td><strong>浮点位宽格局</strong></td><td>FP32 <code>1-8-23</code> · FP16 <code>1-5-10</code> (Max 65K) · BF16 <code>1-8-7</code> (Max 3.4e38)</td><td><a class="cross-link" href="#b3">B3 低精度训练</a> · <a class="cross-link" href="#a4">A4 量化</a></td></tr>',
    '        <tr><td><strong>单卡显存 3 秒心算</strong></td><td>推理权重 <code>P &middot; b_w</code>（7B BF16 <code>14 GB</code> / INT4 <code>3.8 GB</code>）；全参训 <code>16 &middot; P</code></td><td><a class="cross-link" href="#a8">A8 本地消费级部署</a> · <a class="cross-link" href="#b7">B7 PEFT/QLoRA</a></td></tr>',
    '        <tr><td><strong>三条 0&rarr;1 进阶通道</strong></td><td><code>vllm serve</code> &rarr; Track A · <code>Triton</code> &rarr; A2 · <code>Tool Loop</code> &rarr; Track C</td><td><a class="cross-link" href="#a3">A3</a> / <a class="cross-link" href="#b7">B7</a> / <a class="cross-link" href="#c7">C7</a></td></tr>',
    '      </tbody>',
    '    </table>',
    '  </div>',
    '</div>',

    '<div class="chapter-summary">',
    '  <h3 id="f3-summary">2. 本章小结与进阶导航</h3>',
    '  <ul>',
    '    <li>恭喜你完成 <strong>Track 0 基础前置（F1 &rarr; F2 &rarr; F3）</strong>！你已经亲手串联起大语言模型最底层的完整第一性原理链条：<code>文本 &rarr; BPE Token &rarr; Transformer [B,S,d] 与 KV Cache &rarr; GPU SM/HBM/2MNK 与 BF16/INT4 &rarr; 端到端推理/算子/Agent 服务</code>。</li>',
    '    <li><strong>接下来按你的工程目标选择主攻轨道</strong>：想攻克高并发推理引擎、K8s 平台、量化与万卡集群，请前往 <a class="cross-link" href="#a1">A1 AI 硬件屋顶线</a> / <a class="cross-link" href="#a3">A3 推理引擎</a> / <a class="cross-link" href="#a8">A8 本地部署</a>；想自己上手微调、训练与评测模型，请先读 <a class="cross-link" href="#b7">B7 中小团队微调与 PEFT</a> 再切入 <a class="cross-link" href="#b1">B1 现代架构</a>；想构建生产级 RAG 与可靠全栈 Agent，请立刻前往 <a class="cross-link" href="#c7">C7 50 行 Agent 与生产 RAG</a> 与 <a class="cross-link" href="#c1">C1 Agent Harness</a>！</li>',
    '  </ul>',
    '</div>',

    '<h3 id="f3-questions">3. 思考题</h3>',
    '<div class="thought-questions">',
    '  <ol>',
    '    <li><span class="badge-diff">★☆☆</span> 你手头有一张 <strong>RTX 5090（32 GB GDDR7，带宽 <code>1.792 TB/s</code>，BF16 稠密算力 <code>209.5 TFLOPS</code>）</strong>，准备部署 <strong>Qwen3-14B（<code>14.8B</code> 参数）</strong>。请心算：（1）BF16 与 INT4（按 <code>0.55 B/参数</code> 算）下模型静态权重各占多少 GB？（2）分别扣除 <code>2.5 GB</code> 系统开销后，各自还剩多少 GB 留给 KV Cache？（3）单请求 <code>batch = 1</code> Decode 仅按读取权重估算的理论最高吐字速度（<code>tok/s</code>）分别是多少？',
    '      <details><summary>展开参考思路</summary><p>（1）BF16 权重 = <code>14.8 &times; 2 = 29.6 GB</code>；INT4 权重 = <code>14.8 &times; 0.55 = 8.14 GB</code>。（2）扣掉 <code>2.5 GB</code> 系统开销后，BF16 已达 <code>32.1 GB &gt; 32 GB</code>（几乎直接 OOM，完全没有 KV 空间！），而 INT4 净余高达 <strong><code>21.36 GB</code></strong> 给海量 KV Cache。（3）仅按权重读取带宽下界估算：INT4 单步读权重仅需 <code>8.14 GB / 1,792 GB/s = 4.54 ms</code>，理论最高可达 <strong><code>~220 tok/s</code></strong>（计入 75% 实测带宽利用率也能跑出流畅的 <code>~165 tok/s</code>！）。</p></details>',
    '    </li>',
    '    <li><span class="badge-diff">★☆☆</span> 为什么在 BF16（<code>1-8-7</code>）里，数字 <code>100,000.0</code> 可以正常表示不会溢出，但在 FP16（<code>1-5-10</code>）里会立刻变成 <code>+inf</code>？如果把这两个数字都加上 <code>0.001</code>，BF16 与 FP32 的舍入行为又有什么区别？',
    '      <details><summary>展开参考思路</summary><p>FP16 只有 5 位指数，最大有限正数仅为 <code>(2 - 2^-10) &times; 2^15 = 65,504</code>，因此 <code>100,000</code> 超过上限直接溢出成 <code>+inf</code>；BF16 拥有 8 位指数，上限高达 <code>3.39 &times; 10^38</code>，轻松容纳 <code>100,000</code>。不过 BF16 只有 7 位尾数（约 2–3 位十进制有效数字），在 <code>100,000</code>（约 <code>2^16</code>）量级，相邻两个可表示 BF16 数间隔高达 <code>2^(16-7) = 512</code>，加上 <code>0.001</code> 会完全被舍入吞掉（ULP 吞噬，Swamping）！这就是为什么<strong>优化器累加更新必须保留 FP32 主权重</strong>（详见 <a class="cross-link" href="#b3">B3 低精度数值稳定性</a>）。</p></details>',
    '    </li>',
    '    <li><span class="badge-diff">★★☆</span> 对一张 <strong>A100 SXM（BF16 稠密 <code>312 TFLOPS</code>，HBM2e 带宽 <code>2.039 TB/s</code>）</strong>，先算出它的 BF16 屋顶线拐点 <code>I*</code>。如果在这张卡上执行一次 BF16 线性层矩阵乘 <code>[M, 4096] &times; [4096, 14336]</code>，请问 <code>M</code> 至少要达到多大，这次运算才能从“带宽受限区”跨入“算力受限区”？',
    '      <details><summary>展开参考思路</summary><p>A100 SXM BF16 拐点 <code>I* = 312 / 2.039 = 153.0 FLOPs/Byte</code>。代入极简法则 <code>I &approx; 2M / b</code>（<code>b = 2 B</code> &rArr; <code>I &approx; M</code>）可迅速估出需要 <code>M &ge; 153</code>。若带入精确公式 <code>2MNK / [2(MK + KN + MN)] = MNK / (MK + KN + MN) = 153</code>，把 <code>K = 4,096, N = 14,336</code> 解出得 <code>M = 153 &times; KN / (KN - 153(K + N)) &approx; 153 / (1 - 153 / 3186) &approx; 161</code>。即批处理 Token 数至少达到 <strong><code>M &ge; 161</code></strong> 时，A100 的 BF16 Tensor Core 才能真正满载！</p></details>',
    '    </li>',
    '    <li><span class="badge-diff">★★☆</span> 观察配方 2 中的 <code>fused_softmax_kernel</code>：标准 PyTorch Eager 写法 <code>x = x - x.max(-1, keepdim=True).values; x = x.exp(); x = x / x.sum(-1, keepdim=True)</code> 需要把整张 <code>[4096, 1024]</code> 张量在 HBM 上读写多少遍？而 Triton 融合核读写了多少遍？为什么哪怕两者算术浮点次数完全相同，融合核速度却快了 <code>3–4&times;</code>？',
    '      <details><summary>展开参考思路</summary><p>未融合的 Eager 写法会连续发射 4–5 个独立内核（<code>max</code> 读 1 遍 &rarr; 减法读 1 写 1 &rarr; <code>exp</code> 读 1 写 1 &rarr; <code>sum</code> 读 1 &rarr; 除法读 1 写 1），整张大张量被迫在慢速 HBM 上来回读写高达 <strong><code>7–8</code> 遍</strong>！而 Triton 融合核把整行一次性读进每 SM 的片上 SRAM，在片上完成减最大值、求指数、求和与除法后只写回 HBM 一次，全程仅 <strong><code>1 读 + 1 写 = 2</code> 遍 HBM</strong>。因为 Softmax 是极度带宽受限的逐元素算子，砍掉 <code>75%</code> 的 HBM 搬运量直接换来 <code>3–4&times;</code> 的真实端到端加速——这正是 <a class="cross-link" href="#a2">A2 算子融合与 FlashAttention</a> 的核心思想！</p></details>',
    '    </li>',
    '  </ol>',
    '</div>',

    '<h3 id="f3-refs">4. 参考文献</h3>',
    '<ol class="ref-list">',
    '  <li><span class="ref-venue">NVIDIA Docs</span> <strong>NVIDIA Corporation</strong>. <em>CUDA C++ Programming Guide</em>（Grid / Block / Warp / SM 执行模型、共享内存与异步 CUDA Stream 官方权威手册）. <a href="https://docs.nvidia.com/cuda/cuda-c-programming-guide/" target="_blank" rel="noopener noreferrer">CUDA Programming Guide</a></li>',
    '  <li><span class="ref-venue">CACM 2009</span> <strong>Samuel Williams, Andrew Waterman &amp; David Patterson</strong>. <em>Roofline: An Insightful Visual Performance Model for Multicore Architectures</em>（屋顶线模型与算术强度 <code>I*</code> 奠基文献）. <a href="https://doi.org/10.1145/1498765.1498785" target="_blank" rel="noopener noreferrer">CACM 52(4)</a></li>',
    '  <li><span class="ref-venue">IEEE Std 2019</span> <strong>IEEE Computer Society</strong>. <em>IEEE Standard for Floating-Point Arithmetic (IEEE 754-2019)</em>（FP32 / FP16 二进制浮点符号-指数-尾数编码标准）. <a href="https://ieeexplore.ieee.org/document/8766229" target="_blank" rel="noopener noreferrer">IEEE 754-2019</a></li>',
    '  <li><span class="ref-venue">arXiv 2019</span> <strong>Dhiraj Kalamkar et al. (Intel &amp; Google)</strong>. <em>A Study of BFLOAT16 for Deep Learning Training</em>（系统论证 BF16 保留 8 位指数无需 Loss Scaling 的训练稳定性）. <a href="https://arxiv.org/abs/1905.12322" target="_blank" rel="noopener noreferrer">arXiv:1905.12322</a></li>',
    '  <li><span class="ref-venue">ICLR 2018 / arXiv 2022</span> <strong>Paulius Micikevicius et al. (NVIDIA)</strong>. <em>Mixed Precision Training</em> (<a href="https://arxiv.org/abs/1710.03740" target="_blank" rel="noopener noreferrer">arXiv:1710.03740</a>) &amp; <em>FP8 Formats for Deep Learning</em>（E4M3 与 E5M2 双格式规范, <a href="https://arxiv.org/abs/2209.05433" target="_blank" rel="noopener noreferrer">arXiv:2209.05433</a>）.</li>',
    '  <li><span class="ref-venue">NeurIPS 2023</span> <strong>Tim Dettmers et al.</strong> <em>QLoRA: Efficient Finetuning of Quantized LLMs</em>（提出信息论最优 4-bit NormalFloat <code>NF4</code> 与单卡微调显存突破）. <a href="https://arxiv.org/abs/2305.14314" target="_blank" rel="noopener noreferrer">arXiv:2305.14314</a></li>',
    '  <li><span class="ref-venue">ACM MAPL 2019</span> <strong>Philippe Tillet, H. T. Kung &amp; David Cox</strong>. <em>Triton: An Intermediate Language and Compiler for Tiled Neural Network Computations</em>（Python 级分块 GPU 算子语言奠基论文与官方 Fused Softmax 教程）. <a href="https://triton-lang.org/main/getting-started/tutorials/02-fused-softmax.html" target="_blank" rel="noopener noreferrer">Triton Official Tutorial</a></li>',
    '  <li><span class="ref-venue">ACM SOSP 2023</span> <strong>Woosuk Kwon et al.</strong> <em>Efficient Memory Management for Large Language Model Serving with PagedAttention</em>（vLLM 推理引擎与 OpenAI 兼容部署核心文档）. <a href="https://docs.vllm.ai/en/latest/" target="_blank" rel="noopener noreferrer">vLLM Documentation</a></li>',
    '  <li><span class="ref-venue">OpenAI API Spec</span> <strong>OpenAI</strong>. <em>Chat Completions, Streaming SSE &amp; Function Calling Guide</em>（<code>tools</code> JSON Schema 与 <code>role: "tool"</code> 交互协议行业事实标准）. <a href="https://platform.openai.com/docs/guides/function-calling" target="_blank" rel="noopener noreferrer">Function Calling Spec</a></li>',
    '</ol>'
  ].join('\n');

  guide.registerChapters([
    {
      id: 'f1',
      track: 'foundations',
      code: 'F1',
      title: '从文本到 Token：BPE 分词、词表工程、Chat Template 与解码采样',
      subtitle: 'Text to Tokens: BPE Tokenization, Vocabulary, Chat Templates & Decoding Sampling',
      difficulty: 1,
      readMinutes: 16,
      roles: ['后端 / 全栈转大模型', 'AI Infra / 系统工程师', '架构 / 预训练工程师', 'Agent 系统工程师'],
      prerequisites: [
        '具备任意编程语言（Python/Go/TS/C++）与基础概率/线性代数常识即可'
      ],
      keyTakeaways: [
        '现代大模型用 UTF-8 字节级 BPE / Unigram 将文本转为零 <unk> 的整数 Token 序列；词表 Fertility 与 BPT 差异可直接导致中文与代码账单相差近 3×',
        '词表从 32K 扩至 128K–256K 压缩序列长度的同时会推高 V·d 参数与 [B,S,V] 交叉熵显存；领域扩表须用子词均值初始化，并严防训练与推理间的 BPE Token Drift',
        '多轮对话与工具调用底层都是 Chat Template（ChatML / Llama-3 / Harmony）拼装的一维控制符序列；务必使用 apply_chat_template、防 Double-BOS 并配全 EOT 停止符',
        '解码采样经重复惩罚、温度缩放 z_i/T 与 Top-k / Top-p / Min-p 截断重塑概率分布；Min-p 按 p_max 自适应设阈值，在高温生成下比固定 Top-p 更稳健'
      ],
      html: f1Html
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
      prerequisites: [
        { label: 'F1 · 分词与采样', href: '#f1' },
        '了解矩阵乘法 [M,K]×[K,N] 基本维度规则'
      ],
      keyTakeaways: [
        '标准 Decoder-only 大模型由 L 层 Pre-LN RMSNorm + 因果缩放点积注意力 + SwiGLU FFN + 残差捷径堆叠而成，紧盯 [B, S, d] 张量形状即可读懂一切架构代码',
        '训练期借因果掩码与 Teacher Forcing 单次并行算完 S-1 个下一词交叉熵；初始损失 ≈ ln(V) 是最强体检红线，跨词表公平对比须用 BPB（Bits-Per-Byte）而非 PPL',
        '推理期分裂为算力受限的 Prefill（[B, S, d]）与显存带宽受限的 Decode（[B, 1, d]）；复用历史 KV Cache 将每步 O(S²) 冗余重算压降至 O(S) 增量读取（省去两千倍算力）',
        '单 Token KV 体积精确等于 2·L·n_kv·d_h·b_kv，随上下文与并发线性膨胀——直接驱动从 MHA → GQA → DeepSeek MLA（B1）与 PagedAttention（A3）的演进'
      ],
      html: f2Html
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
      prerequisites: [
        { label: 'F1 · 分词与采样', href: '#f1' },
        { label: 'F2 · Transformer 与 KV Cache', href: '#f2' }
      ],
      keyTakeaways: [
        'GPU 以 SM + 32 线程 Warp + Tensor Core 换取极高吞吐；片上 SRAM（极快但仅 ~200 KB）与片外 HBM（大容量但延迟 400–600 周期）及 PCIe 窄桥共同定义了一切算子与系统优化边界',
        '一次 [M,K]×[K,N] 矩阵乘精确执行 2MNK FLOPs、搬运 (MK+KN+MN)·b 字节；由此推导的 I_decode ≈ 2B/b 彻底证明了 M=1 Decode 受带宽束缚、大 M Prefill 受算力束缚',
        'BF16（1-8-7）完整继承 FP32 的 8 位指数（Max 3.4e38）终结了 FP16（Max 65,504）NaN 与 GradScaler 痛苦；3 秒显存心算（推理 P·b_w，全参训 16·P）可快速判定单卡可行性',
        '通过三条 10 分钟可运行“Hello World”配方（单卡 vllm serve + Triton vector_add/fused_softmax + 50 行 Tool-Calling Agent），正式打通通往 Track A / B / C 的三扇进阶大门'
      ],
      html: f3Html
    }
  ]);
})(typeof window !== 'undefined' ? window : globalThis);
