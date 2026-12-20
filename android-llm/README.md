# LLM 工程指南 · Android App

面向 `/llm/`（大模型工程教学：AI Infra · 模型训练 · Agent 机制）的独立离线优先 Android 客户端（Kotlin + Jetpack Compose + Material 3 + `androidx.webkit`）。

- 应用包名：`io.github.mtxrym.llmguide`（Debug 版为 `.debug`，可与主站 AI Coding Feed App 共存安装）
- 最低系统：Android 8.0（API 26）· 目标/编译 SDK：API 36

## 离线优先架构（零重复资源）

- 构建任务 `syncLlmAssets`（`Sync`）会在编译前自动把仓库内的 `../llm/` 与 `../assets/icon.svg` 同步到 `app/build/generated/llm-assets/`，不复制静态文件到源码目录。
- 通过 `androidx.webkit.WebViewAssetLoader` 将 `assets/` 挂载到 `https://appassets.androidplatform.net/`，启动地址为 `https://appassets.androidplatform.net/llm/index.html`：
  - 拥有真实 HTTPS 同源环境，`/llm/` 的 `localStorage['llm-guide:prefs']`（主题、已掌握章节、继续阅读、折叠状态）在重启后完整保留。
  - 页面内 `../assets/icon.svg` 可正常解析。
  - 页面内 `../` 返回主站链接会被拦截：若设备安装了 `io.github.mtxrym.aicoding` 则直接拉起，否则通过深浅色同步的 Custom Tabs 打开 `https://mtxrym.github.io/`。

## 导航与设置

- **五轨底部导航**：**总览 (`#overview`) · Infra (`#a1`) · 训练 (`#b1`) · Agent (`#c1`) · Labs (`#labs`)**，自动监听 URL `#hash` 高亮当前轨道。
- **顶栏快捷操作**：一键呼出 `/llm/` 页内章节目录抽屉、双语搜索弹窗与原生设置面板，加载时显示顶部细进度条，返回键优先回退 WebView 浏览历史。
- **外观与来源设置（DataStore 持久化）**：
  - 主题模式：跟随系统 / 浅色 / 深色（实时注入并同步 `/llm/` 原生 CSS `data-theme` 与 `llm-guide:prefs.theme`，保留已掌握章节等进度字段）。
  - Android 12+ Material You 动态取色开关（关闭后使用深青品牌色）。
  - 正文字号缩放：`85% / 100% / 115% / 130%`。
  - 内容来源切换：**内置离线版**（默认）与 **在线最新版**（`https://mtxrym.github.io/llm/`），切换时自动保留当前章节 `#hash`；在线主框架加载失败时展示错误覆盖层，支持“重试”或“切换内置离线版”。
  - 清除 WebView 缓存（不清除 `localStorage` 阅读进度）、检查更新、浏览器打开在线版、跳转 AI Coding App / 主站看板。

## 安全策略

- `WebSettings` 加固：`allowFileAccess = false`、`allowContentAccess = false`、`MIXED_CONTENT_NEVER_ALLOW`、`usesCleartextTraffic = false`。
- `shouldOverrideUrlLoading` 严格白名单路由：仅放行当前模式对应来源的 `/llm/` 页面；外链交由 Custom Tabs / `ACTION_VIEW` 打开；拦截 `javascript:`、`file:`、`content:`、`data:`、`intent:` 及带异常端口或 `userInfo` 的地址。
- `allowBackup="true"` 备份范围严格限定于 `datastore/`。

## 本地构建

需要 JDK 17+ 与 Android SDK（platform 36）：

```bash
cd android-llm
echo "sdk.dir=$ANDROID_HOME" > local.properties
./gradlew testDebugUnitTest lintDebug assembleRelease
# 产物：app/build/outputs/apk/release/app-release.apk
```

## 签名与 CI 发布

- 签名配置与 `android/` 完全一致：未配置 GitHub Secrets 时自动复用仓库内的 `../android/keystore/shared-debug.jks`（密码公开：`android`），保证 CI 构建间签名一致、可直接覆盖安装；**不具备防伪作用**。
- 配置了 `ANDROID_KEYSTORE_BASE64`、`ANDROID_KEYSTORE_PASSWORD`、`ANDROID_KEY_ALIAS`、`ANDROID_KEY_PASSWORD` 后自动改用正式签名密钥（切换密钥需先卸载旧版）。
- `.github/workflows/android-llm.yml` 在 `llm/**`、`android-llm/**`、`assets/icon.svg` 或该工作流变更时触发：执行 `testDebugUnitTest`、`lintDebug`（上传 `llm-guide-lint-report-debug`）与 `assembleRelease`（上传 `llm-engineering-guide-apk`）。
- 推送到默认分支或手动触发时会发布独立标签 `llm-guide-v1.0.<run_number>`，并固定设置 **`make_latest: false`**，不会覆盖主站 App 的 `releases/latest`。App 内“检查更新”仅匹配 `^llm-guide-v(\d+\.\d+\.(\d+))$` 正式标签。
