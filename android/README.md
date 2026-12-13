# AI Coding 资讯与热榜 · Android App

原生 Android 客户端（Kotlin + Jetpack Compose + Material 3），完整对应本网站的全部核心板块，并提供原生 App 交互体验。

## 数据来源

| 板块 | 数据文件 | 说明 |
| --- | --- | --- |
| AI Coding 资讯 | `blog.json` · `data/status.json` | GitHub Pages → raw.githubusercontent.com → jsDelivr 三镜像自动切换，离线缓存 |
| 热榜聚合 | `/trending/data/all.json` · `index.json` | 50+ 平台热榜与实时快讯，支持 5 分钟轻量检查更新与离线缓存 |
| 自动更新状态 | GitHub Actions API | “Update AI Coding Feed” 最近一次运行结果 |

## 功能与 App 风格交互

- **三标签底部导航（AI 资讯 / 热榜 / 收藏）**：切换保留各页阅读位置，再次点击当前底栏标签平滑回到顶部；系统返回键逐层关闭搜索栏或返回首页
- **AI Coding 资讯**：
  - 顶栏折叠式实时搜索、紧凑 KPI 概览条与单行快捷筛选 + 筛选排序底部弹窗（支持“仅看有论文解读”）
  - **右滑卡片收藏**（带触觉反馈与撤销条）
  - **点击卡片打开原生阅读详情页**：完整结构化论文解读（可一键复制）、4 维得分构成条与大模型判定理由、英文原文摘要、标签一键筛选、GitHub / HF 直达与原生系统分享
  - 顶栏健康徽标点开查看数据源健康、更新策略与 GitHub Actions 运行状态
- **多平台热榜聚合（对应 `/trending/`）**：
  - **左右滑动（HorizontalPager）切换 8 大栏目**：最热 / 实时 / 国内 / 国际 / 科技 / 财经 / 体育 / 全部
  - 平台速览快捷芯片条，一点直达该平台完整榜单（支持榜内搜索与“只看新上榜”）
  - 保留“新”上榜标签、↑↓ 名次变化、实时时钟、搜索关键词高亮与后台新数据悬浮更新提示条
  - **长按条目或点“摘要”** 呼出底部操作面板，完整阅读桌面端 hover 摘要，并一键收藏 / 分享 / 复制链接；优先打开移动端友好链接 `mobile_url`
- **统一收藏中心（对应全站收藏与 `/trending/favorites.html`）**：
  - 分段管理：**订阅热榜源**（支持上/下移排序）、**热榜书签**（条目下榜后永久保留，左滑删除支持撤销）、**AI 论文收藏**（7 天轮换下榜后保留本地快照兜底）
  - 支持系统文件选择器 **导出 / 导入 JSON**，格式与网页 `/trending/favorites.html`（`mtxrym-trending-favorites` v1）完全互通
- **外观与主题**：支持手动切换 **跟随系统 / 浅色 / 深色** 主题、Android 12+ Material You 动态取色开关、紧凑卡片模式与离线缓存清理

## 下载安装

推送到默认分支后，`.github/workflows/android.yml` 会自动构建并发布到
[Releases](https://github.com/mtxrym/mtxrym.github.io/releases/latest)，下载 `ai-coding-feed.apk` 安装即可（Android 8.0+）。

## 本地构建

需要 JDK 17+ 与 Android SDK（platform 36）：

```bash
cd android
echo "sdk.dir=$ANDROID_HOME" > local.properties
./gradlew testDebugUnitTest assembleRelease
# 产物：app/build/outputs/apk/release/app-release.apk
```

## 签名

- 默认使用仓库内的 `keystore/shared-debug.jks`（密码公开：`android`）。它的作用只是让每次 CI 构建的签名保持一致，
  手机上可以直接覆盖升级；**不具备防伪作用**。
- 如需正式签名，在仓库 Settings → Secrets and variables → Actions 中添加：
  `ANDROID_KEYSTORE_BASE64`（`base64 -w0 release.jks` 的结果）、`ANDROID_KEYSTORE_PASSWORD`、`ANDROID_KEY_ALIAS`、`ANDROID_KEY_PASSWORD`，
  之后的构建会自动改用正式密钥（切换密钥后需要先卸载旧版本再安装）。
