# 今日有鱼

把想做的事交给它，它替你把日子排好。

今日有鱼是一款本地优先的自动排程应用：添加任务时写清时长、截止时间、优先级，它会自动在你的空闲时段里排好；任务有变化就重新安排。支持课程表导入、可选 AI 解析（含 OpenCode Console / Go）、主题切换和离线使用，也可以安装为带系统本地通知的 Android 应用。

<p>
  <img src="docs/preview.png" alt="今日有鱼 · 今日安排（示例数据）" width="280">
  <img src="docs/tasks.png" alt="今日有鱼 · 任务页实时解析预览（示例数据）" width="280">
</p>

## 功能

- **一句话加任务**：如“写周报 2小时 周五18点前 重要”“明天下午三点前交报告 90分钟”“半小时 买菜”；会识别时长、截止时间、优先级、起止日期等。输入时实时显示本地解析预览，确认后再添加。
- **自动排程**：避开固定日程、课程和固定时间任务；按截止时间与优先级排序；能整块安排就整块安排，放不下才拆；任务之间自动留间隔。
- **动态重排**：添加、修改、删除或完成任务后立即重排；仍然合适的旧时段、正在进行的时段和固定任务保持不变。
- **任务管理**：详细表单（含今天/明天/下周一等日期快捷按钮）、编辑/删除、完成/恢复、分多次完成、撤销；冲突和排不下时给出提示。
- **任务页**：待办 / 已完成分栏；支持按标题和备注搜索已完成历史；已完成列表按完成日期分组并分页加载（历史很多也不会一次渲染全部）。
- **课程表**：设置 → 课程表，支持
  - 粘贴文字或 Excel 内容做本地解析（每行一节课，如 `高等数学 周一 1-2节 1-16周 教A101 张老师`）
  - `.txt`、`.csv`、`.ics` 文件
  - 可选 AI 文字解析、图片识别（需要支持视觉的 OpenAI 兼容模型）
  - 手动添加、删除、清空
  - 支持周次、单双周，以及按学校作息设置节次时间、第 1 周周一
  - 课程会显示在日程里，并在排程时自动避开
- **固定日程**：每周重复的上班、健身等安排。
- **主题**：5 套主题色（海蓝默认、森林、紫藤、赤陶、石墨）以及跟随系统/浅色/深色模式。
- **AI 解析（可选）**：设置里填写 OpenAI 兼容的接口地址、模型和 Key；内置 DeepSeek、OpenCode Console、OpenCode Go 预设；用于一句话任务解析以及课程表文字/图片解析。失败时会回退到本地解析能力。OpenCode Go 会自动携带 `x-opencode-session` 请求头；免费 OpenCode 模型仅限在 OpenCode 客户端内使用，第三方接口会返回 403。
- **数据**：JSON 备份导出/导入、导出 `.ics`；数据只保存在本机。

### 界面与交互

- 顶部固定栏和粘性导航；品牌图标、空状态使用应用图标。
- 今日页顶部显示“正在进行 / 下一项”实时提示。
- 快速添加输入框下有解析预览（标题、时长、截止、优先级）。
- 完成、删除、导入、修改规则等操作支持在页面底部提示条中直接“撤销”。
- 底部表单带拖动手柄，可下滑关闭；支持 Esc 关闭和焦点循环；`aria-labelledby` 等无障碍标注。
- 设置页有“外观 / 课程 / 规则 / 固定 / AI 解析 / 数据”分区快捷入口。

### 使用 OpenCode 解析

1. OpenCode Console（按量计费）接口地址为 `https://opencode.ai/inference/openai/v1`，OpenCode Go（订阅）为 `https://opencode.ai/inference/go/openai/v1`。
2. 在 设置 → AI 解析 中点击 “OpenCode Console” 或 “OpenCode Go” 预设，填入你的 API Key 和模型（示例为 `glm-5.3`），保存后点“测试连接”。
3. Android 版的 AI 请求通过原生 HTTP 发送，可避开浏览器 CORS；网页版直接调用 OpenCode 会被 CORS 拦截。
4. OpenCode Go 会自动携带 `x-opencode-session`。免费模型只能在 OpenCode 客户端内使用，第三方接口会返回 403。

<img src="docs/ai.png" alt="AI 解析与 OpenCode 预设（示例）" width="280">

### Android 应用

`android/` 是一个不依赖第三方库的 WebView 壳，打包后的应用具备：

- 全部网页功能离线可用（资源内置在 APK）
- 系统本地通知提醒（App 关闭后也有效；精确闹钟不可用时自动退回非精确；开机后自动恢复）
- 导出文件保存到 `Download/今日有鱼`（Android 10 及以上通过 MediaStore 写入，不需要存储权限）
- 课程表文件/图片选择、通知权限请求、返回键先关闭面板
- AI 请求走原生 HTTP 桥（可访问未开放浏览器 CORS 的接口，如 OpenCode Console / Go）
- 两套桌面图标：阿啵（默认）、小鲸日历；在 设置 → 外观 → 桌面图标 中切换

预编译 APK 见 [Releases](https://github.com/xhxiaohan81-cloud/jinri-youyu/releases)。当前版本为 `1.3`（包名 `com.autoplan.app`，minSdk 23，targetSdk 33）。

## 快速开始（网页版）

网页版不需要构建，只需要一个静态服务器（Service Worker 及安装为 PWA 需要 `localhost` 或 HTTPS）：

```bash
python3 scripts/serve_web.py
# 浏览器打开 http://127.0.0.1:8765/
```

在 Chrome 菜单里选择“安装应用 / 添加到主屏幕”后可独立窗口打开；Service Worker 会缓存资源供离线使用。

## 构建 Android APK

构建脚本使用 Android SDK 自带工具（`aapt2`、`zipalign`、`apksigner`）以及 D8，不依赖 Gradle。需要：

- JDK 17+（`java`、`javac`、`jar`、`keytool`）
- Android SDK Platform 33 的 `android.jar`
- Android SDK build-tools（含 `aapt2`、`zipalign`、`apksigner`，以及 `lib/d8.jar`）
- Python 3

脚本会读取 `android/AndroidManifest.xml` 里的版本号，并将 APK 输出到 `dist/`。可用环境变量指定工具位置：

```bash
JAVA_HOME="$HOME/jdk-17" \
ANDROID_JAR="$HOME/Android/Sdk/platforms/android-33/android.jar" \
D8_JAR="$HOME/Android/Sdk/build-tools/34.0.0/lib/d8.jar" \
AAPT2="$HOME/Android/Sdk/build-tools/34.0.0/aapt2" \
ZIPALIGN="$HOME/Android/Sdk/build-tools/34.0.0/zipalign" \
APKSIGNER="$HOME/Android/Sdk/build-tools/34.0.0/apksigner" \
scripts/build_apk.sh
```

如果设置了 `ANDROID_HOME`（或 `ANDROID_SDK_ROOT`），脚本会尝试自动寻找 `platforms/android-33` 和最新的 build-tools；也可以显式设置 `BUILD_TOOLS_DIR`。其余可选变量：`KEYSTORE`、`KEYSTORE_PASS`、`KEY_ALIAS`、`OUT_DIR`。

首次运行若没有 `android/autoplan.keystore`，脚本会生成一个新的本地签名证书。**请妥善保存该证书**（已被 `.gitignore` 忽略，不会提交）；以后的升级包必须使用同一证书才能覆盖安装。正式分发请使用自己的 `KEYSTORE` 与密码，并考虑通过 CI secret 注入。

## 项目结构

```
.
├── index.html / styles.css / app.js     # 界面与交互
├── scheduler.js                          # 排程、文字/ICS/课程解析（纯函数）
├── sw.js / manifest.webmanifest / icon-* # PWA 与离线资源
├── android/                              # Android WebView 壳、通知与桌面图标资源
├── scripts/
│   ├── serve_web.py                      # 本机静态服务器
│   ├── mock_ai.py                        # 测试用模拟 OpenAI 接口
│   ├── test_browser.sh                   # 启动服务并跑浏览器测试
│   └── build_apk.sh                      # 构建 APK
├── tests/                                # 排程单测、界面测试、浏览器测试
└── docs/preview.png / docs/tasks.png / docs/ai.png   # 界面截图
```

## 测试

```bash
npm install
npx playwright install chromium   # 仅浏览器测试需要
npm test                          # 排程单元测试 + jsdom 界面与交互测试
npm run test:browser              # Chromium 端到端测试（会临时启动本地服务与模拟 AI）
```

浏览器测试默认使用 8765（网页）和 8766（模拟 AI）端口；如被占用，可设置 `WEB_PORT`、`AI_PORT`。也可以设置 `APP_URL`、`MOCK_AI_URL` 后单独运行 `tests/` 下的某个浏览器测试。

测试覆盖：排程/解析（含中文时间）与 ICS、jsdom 界面与交互、快速添加预览、待办/已完成分栏与搜索/分页、Service Worker 与离线回退、AI 任务解析与回退、课程表文字/图片/ICS/手动导入及排程避开、模拟 AndroidBridge 的原生提醒/文件保存/通知权限/桌面图标切换/返回键/AI 原生 HTTP 桥/OpenCode Go 请求头。

## 已知限制

- Android 应用目前不包含桌面小组件，也不读取系统日历；如需避开日历里的安排，可在设置里手动添加固定日程，或导出课程/任务为 `.ics`。
- 浏览器版只有在页面打开时才能弹出开始提醒；需要关闭页面后的提醒请使用 Android 应用，或导出 `.ics` 到系统日历。
- 普通任务暂不支持自动重复（固定日程和课程可以按周重复）；从外部导入的重复任务目前按单条保留。
- OpenCode 免费模型只能在 OpenCode 客户端内使用；本应用可使用 Console（按量）或 Go（订阅）接口，且网页版仍受浏览器 CORS 限制，Android 版不受此限制。
- 课程表图片识别依赖第三方视觉模型，可能识别错误；导入后请检查，可删除重导。`.xlsx` 文件请先复制内容或另存为文本。
- ICS 解析支持每周重复的 VEVENT 及基础例外，跳过全天事件和非每周事件；时区按本机时间理解。
- 排程是启发式算法（截止时间 + 优先级 + 贪心 + 保持旧安排），不保证全局最优；拆分任务的末尾片段可能小于“最短时段”。
- AI 接口在网页版可能受浏览器 CORS 限制（Android 版通过原生 HTTP 桥避开）；Key 以明文保存在本机 localStorage，共用设备请谨慎填写。AI 解析需要联网。
- 这是单用户、本地存储的应用，没有账号、云同步或多设备同步。
- Android 壳采用手动构建脚本而非 Gradle 工程；原生通知、桌面图标切换等部分请在真机上进行最终验证。

## 隐私

任务、课程、固定日程和偏好设置只保存在设备的 localStorage；没有账号、服务器、统计或遥测。只有在你主动开启 AI 解析并填写 Key 后，任务/课程文字或图片才会发送到你配置的 AI 接口；Key 不会进入备份文件。

## 许可证

[MIT](LICENSE) © 2026 xhxiaohan81-cloud
