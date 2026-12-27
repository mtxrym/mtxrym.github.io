# AI Coding 资讯与热榜 · Android App

原生 Android 客户端（Kotlin + Jetpack Compose + Material 3），完整对应本网站的全部核心板块，并提供原生 App 交互体验。

## 数据来源

| 板块 | 数据文件 | 说明 |
| --- | --- | --- |
| AI Coding 资讯 | `blog.json` · `data/status.json` | GitHub Pages 优先，超时或失败后阶梯对冲 GitHub Raw / jsDelivr / jsDelivr GCore，支持 ETag `304` 增量缓存、防旧 CDN 回滚与分镜像错误诊断 |
| 热榜聚合 | `/trending/data/all.json` · `index.json` | 50+ 平台热榜与实时快讯，支持 ETag `304` 增量更新、5 分钟轻量检查与离线缓存 |
| 大模型工程指南 v3 | `/llm/` | 覆盖 Track 0（零基础前置 F1–F3）+ Track A（AI Infra）+ Track B（模型训练）+ Track C（Agent 机制）共 27 章全栈内容，配 13 个交互式 Labs 实验；另有独立离线版伴生 App `../android-llm/`（`llm-engineering-guide.apk`，tag `llm-guide-v1.0.*`） |
| 自动更新状态 | GitHub Actions API | “Deploy GitHub Pages”（`deploy-pages.yml`）最近一次运行结果（带 5 分钟节流与 ETag `304`） |

## 功能与 App 风格交互

- **自适应导航（AI 资讯 / 热榜 / 收藏）**：手机端使用三标签底部 `NavigationBar`，宽屏（≥ 600dp）自动切换为侧边 `NavigationRail` 并居中限制阅读宽度；切换保留各页阅读位置与顶栏折叠状态，再次点击当前标签平滑回到顶部，系统返回键逐层关闭搜索栏或返回首页
- **AI Coding 资讯**：
  - 顶栏折叠式实时搜索（防抖过滤）、紧凑 KPI 概览条、`/llm/` v3 工程指南快捷入口（Track 0 零基础 / 27 章全栈 / 13 交互 Labs；已安装伴生离线 App `../android-llm/` 时优先直达），以及单行快捷筛选 + 筛选排序底部弹窗（支持“仅看有论文解读”）
  - 加载失败时展示各镜像（`Pages` / `jsDelivr` / `jsDelivr GCore` / `Raw`）诊断信息、一键复制报错、浏览器兜底与 LLM 指南入口
  - **右滑卡片收藏**（保留左侧返回手势热区，支持速度感知触发、触觉反馈与撤销条）
  - 卡片展示 `signals` 信号徽标；**点击卡片打开原生阅读详情页**：完整结构化论文解读（可一键复制）、4 维得分构成条与判定理由、英文原文摘要、标签一键筛选、GitHub / HF / `arXiv PDF` / `HTML 全文` 直达按钮与原生系统分享
  - 顶栏健康徽标点开查看数据源健康、更新策略与 `deploy-pages.yml` 运行状态
- **多平台热榜聚合（对应 `/trending/`）**：
  - **左右滑动（HorizontalPager）切换 8 大栏目**：最热 / 实时 / 国内 / 国际 / 科技 / 财经 / 体育 / 全部
  - 平台速览快捷芯片条，一点直达该平台完整榜单（支持榜内搜索与“只看新上榜”）
  - 保留“新”上榜标签、↑↓ 名次变化、实时时钟、搜索关键词高亮与后台新数据悬浮更新提示条
  - **长按条目或点“摘要”** 呼出底部操作面板，完整阅读桌面端 hover 摘要，并一键收藏 / 分享 / 复制链接；优先打开移动端友好链接 `mobile_url`
- **统一收藏中心（对应全站收藏与 `/trending/favorites.html`）**：
  - 支持左右滑动切换 3 个分段：**热榜源**（支持上/下移排序）、**书签**（条目下榜后永久保留，卡片内一键移除支持撤销，与三栏滑动无手势冲突）、**资讯**（保存完整 `SavedFeedPaper` 本地快照，保留论文解读 `digest`、作者、标签、`signals` 与得分，支持全字段检索，7 天轮换下榜后仍可打开原生详情页阅读与分享）
  - 顶栏导出/导入菜单分别支持系统文件选择器 **导出 / 导入 JSON**：
    - 热榜收藏：`mtxrym-trending-favorites` v1，与网页 `/trending/favorites.html` 完全互通
    - 资讯收藏：`mtxrym-feed-favorites` v1，包含完整 `SavedFeedPaper` 快照
- **外观、浏览与更新**：
  - 支持手动切换 **跟随系统 / 浅色 / 深色** 主题、Android 12+ Material You 动态取色开关、紧凑卡片模式与离线缓存清理
  - 内置 **Custom Tabs 浏览器配色与 App 深浅色模式同步**，避免深色模式下打开网页闪白
  - 设置页自动检测伴生 App `llm-engineering-guide.apk` 安装状态（已安装直接切换，未安装提供在线 `/llm/` 与 Releases 下载入口），并提供严格校验 `android-v*` 标签与 GitHub HTTPS 域名的 **检查更新** 入口（支持 `/releases?per_page=100` 回退与 ETag `304` 省配额）

## 下载安装

推送到默认分支后，`.github/workflows/android.yml` 会自动执行单元测试与 `lintDebug` 静态检查（并上传 `lint-results-debug.html` / `.txt` 报告），构建并发布到
[Releases](https://github.com/mtxrym/mtxrym.github.io/releases/latest)，下载 `ai-coding-feed.apk`（附 SHA-256 校验和）安装即可（Android 8.0+）。

## 本地构建

需要 JDK 17+ 与 Android SDK（platform 36）：

```bash
cd android
echo "sdk.dir=$ANDROID_HOME" > local.properties
./gradlew testDebugUnitTest lintDebug assembleRelease
# 产物：app/build/outputs/apk/release/app-release.apk
```

## 签名

- 默认使用仓库内的 `keystore/shared-debug.jks`（密码公开：`android`）。它的作用只是让每次 CI 构建的签名保持一致，
  手机上可以直接覆盖升级；**不具备防伪作用**。
- 如需正式签名，在仓库 Settings → Secrets and variables → Actions 中添加：
  `ANDROID_KEYSTORE_BASE64`（`base64 -w0 release.jks` 的结果）、`ANDROID_KEYSTORE_PASSWORD`、`ANDROID_KEY_ALIAS`、`ANDROID_KEY_PASSWORD`，
  之后的构建会自动改用正式密钥（切换密钥后需要先卸载旧版本再安装）。
