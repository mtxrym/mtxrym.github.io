# LLM 工程指南 · Android App

面向 `/llm/` v3（L0 入门到 L3 精通大模型工程教学：27 篇全栈章节横跨 Track 0 基础前置 `F1–F3` · Track A AI Infra `A1–A8` · Track B 模型训练 `B1–B8` · Track C Agent 机制 `C1–C8`，配 13 大交互实验室、6 条学习路线与 64 条双语术语表）的独立离线优先 Android 客户端（Kotlin + Jetpack Compose + Material 3 + `androidx.webkit`）。

- 应用包名：`io.github.mtxrym.llmguide`（Debug 版为 `.debug`，可与主站 AI Coding Feed App 共存安装）
- 最低系统：Android 8.0（API 26）· 目标/编译 SDK：API 36

## 离线优先架构（零重复资源）

- 构建任务 `syncLlmAssets`（`Sync`）会在编译前按白名单（`index.html`、`styles.css`、`js/*.js`）自动把仓库内的 `../llm/` 与 `../assets/icon.svg` 同步到 `app/build/generated/llm-assets/`，不复制静态文件到源码目录。
- 通过 `androidx.webkit.WebViewAssetLoader` 将受限子路径 `/llm/` 与 `/assets/` 挂载到 `https://appassets.androidplatform.net/`，启动地址为 `https://appassets.androidplatform.net/llm/index.html`：
  - 拥有真实 HTTPS 同源环境，`/llm/` 的 `localStorage['llm-guide:prefs']`（主题、已掌握章节、继续阅读、折叠状态）在重启后完整保留。
  - 页面内 `../assets/icon.svg` 可正常解析；离线模式下非 `appassets.androidplatform.net` 或越权路径子资源请求均返回 `403` 严格隔离。
  - 页面内 `../` 返回主站链接会被拦截：若设备安装了 `io.github.mtxrym.aicoding` 则直接拉起，否则通过深浅色同步的 Custom Tabs 打开 `https://mtxrym.github.io/`。

## 导航、宿主桥接与设置

- **五轨底部导航 + 动态副标题**：**总览 (`#overview` / Track 0 `F1–F3`) · Infra (`#a1`–`#a8`) · 训练 (`#b1`–`#b8`) · Agent (`#c1`–`#c8`) · Labs (`#labs`)**，自动监听 URL `#hash` 高亮当前轨道并在顶栏展示紧凑章节/轨道副标题；重复点按已激活轨道时平滑回顶，不重置 `#labs/<id>` 或当前章节。
- **窄权限 `LlmAndroidBridge` 与稳定性**：
  - `copyText(text)`：通过原生 `ClipboardManager` 实现代码块可靠复制（200 KB 安全上限）。
  - `onOverlayStateChanged(open)` + `BackHandler`：返回键优先依次关闭页内架构图灯箱、双语搜索弹窗与目录抽屉，再回退 WebView 浏览历史。
  - `onRenderProcessGone` 自动清理并按当前 `#hash` 重建 WebView，避免系统内存回收导致进程崩溃；`configChanges` 保留 `uiMode|fontScale`，切换深浅色或系统字号不重建页面。
  - 宽屏（`> 900px`）点击顶栏目录按钮时通过 `openCatalogFromHost()` 退出专注模式并聚焦侧边栏，避免触发隐藏移动端遮罩。
- **外观与来源设置（DataStore 持久化）**：
  - 主题模式：跟随系统 / 浅色 / 深色（结合 `WebViewCompat.addDocumentStartJavaScript` 预绘制注入与 `window.LLMGuide.setThemeFromHost` 实时同步，消除冷启动闪烁并保留已掌握章节等进度字段）。
  - Android 12+ Material You 动态取色开关（关闭后使用深青品牌色）。
  - 正文字号缩放：`85% / 100% / 115% / 130%`。
  - 内容来源切换：**内置离线版**（默认）与 **在线最新版**（`https://mtxrym.github.io/llm/`），切换时自动保留当前章节 `#hash`；在线主框架加载失败时展示错误覆盖层并禁用顶栏页内操作，支持“重试”或“切换内置离线版”。
  - 清除 WebView 缓存（不清除 `localStorage` 阅读进度）、分页 SemVer 独立更新检查（支持 ETag `304` 与 GitHub 限流友好提示）、在浏览器保留当前 `#hash` 打开在线版、跳转 AI Coding App / 主站看板。

## 安全策略

- `WebSettings` 加固：`allowFileAccess = false`、`allowContentAccess = false`、`MIXED_CONTENT_NEVER_ALLOW`、`setSupportMultipleWindows(false)`、`safeBrowsingEnabled = true`、`setGeolocationEnabled(false)`、禁用第三方 Cookie、`usesCleartextTraffic = false`。
- `safeHttpUrl` / `classifyGuideUrl` 基于 `okhttp3.HttpUrl` 严格校验，拒绝控制字符、空主机、反斜杠及所有链接（含外链）上的 `userInfo`；仅放行当前模式对应来源的 `/llm/` 页面，外链交由 Custom Tabs / `ACTION_VIEW` 打开。
- 更新下载严格限定 `https://` + `github.com` / `objects.githubusercontent.com` 域名白名单，优先匹配 `llm-engineering-guide*.apk`。
- `allowBackup="true"` 备份范围严格限定于 `datastore/`。

## 本地构建

需要 JDK 17+ 与 Android SDK（platform 36）：

```bash
cd android-llm
./gradlew --no-daemon testDebugUnitTest lintDebug assembleRelease
# 产物：app/build/outputs/apk/release/app-release.apk
```

## 签名与 CI 发布

- 签名配置与 `android/` 完全一致：四项 GitHub Secrets（`ANDROID_KEYSTORE_BASE64`、`ANDROID_KEYSTORE_PASSWORD`、`ANDROID_KEY_ALIAS`、`ANDROID_KEY_PASSWORD`）均配置时启用正式签名密钥；否则自动复用仓库内的 `../android/keystore/shared-debug.jks`（密码公开：`android`），保证 CI 构建间签名一致、可直接覆盖安装（**不具备防伪作用**）。
- `.github/workflows/android-llm.yml` 在 `llm/**`、`android-llm/**`、`assets/icon.svg` 或该工作流变更时触发：执行 `testDebugUnitTest lintDebug`（上传 `llm-guide-lint-report-debug`）与 `assembleRelease`（上传 `llm-engineering-guide-apk`）。
- 仅在默认分支（`master`/`main`）非 PR 触发时发布独立标签 `llm-guide-v1.0.<run_number>`，并固定设置 **`make_latest: false`**，不会覆盖主站 App 的 `releases/latest`。App 内“检查更新”仅匹配 `^llm-guide-v(\d+)\.(\d+)\.(\d+)$` 正式标签并按完整 SemVer 比较。
