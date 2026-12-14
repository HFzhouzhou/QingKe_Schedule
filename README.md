# 轻课表（QingKe Schedule）

适用**中国全部学校（高校 / 高职 / 中小学）**、支持 **微信小程序 / iOS App / Android App / H5 三端数据实时互通** 的开源商业级智能课程表工程。

---

## 一、项目架构总览

```text
qingke-schedule/
├── packages/core/       # @qingke/core 纯 TypeScript 跨端共享核心引擎（零平台依赖）
│   ├── src/types.ts         # 标准化课程/周次/作息/提醒/Diff 数据模型（官方字段与个人数据严格分离）
│   ├── src/weeks.ts         # 复杂周次解析引擎（1-16周 / 单双周 / 离散分段 / 树维二进制位图）
│   ├── src/schools.ts       # 全国 31 省高校目录 + 通用教务/中小学模板（支持任意学校网址绑定）
│   ├── src/parsers/         # 9 大教务与通用解析适配器：
│   │   ├── zhengfang-new.ts # 新版正方 (ZFSoft JSON / HTML)
│   │   ├── zhengfang-old.ts # 旧版正方 (#Table1 HTML)
│   │   ├── qiangzhi.ts      # 强智教务 (#kbtable / kbcontent)
│   │   ├── qingguo.ts       # 青果教务 (Kingosoft)
│   │   ├── shuwei.ts        # 树维教务 (Supwisdom TaskActivity)
│   │   ├── urp-wisedu.ts    # URP & 金智教务 (Wisedu / ehall)
│   │   ├── generic-table.ts # 通用 HTML 表格 / Excel / CSV（覆盖中小学及自研系统）
│   │   ├── ics.ts           # RFC 5545 标准 .ics 日历双向导入与导出（含 VALARM 课前提醒）
│   │   └── webview-scripts.ts # iOS/Android App 原生 WebView JS 注入提取脚本（合规处理验证码）
│   ├── src/diff.ts          # 一键更新智能 Diff 对比与无损合并引擎（保护笔记/作业/配色/手动课程）
│   ├── src/grid.ts          # 周课表网格布局、重课/撞课折叠、非本周预览与双人共同空课对比
│   └── src/reminders.ts     # 高可靠上课提醒调度器（单双周防误报、独立提前量、节假日跳过、早晚日报）
├── apps/server/         # @qingke/server 三端云端互通后端（Fastify + Node 24 内置 SQLite）
│   └── src/                 # 统一账号 & 微信登录互通、课表同步、一键教务变更接口、6位班级口令、ICS 订阅源
└── apps/client/         # @qingke/client 多端统一客户端（uni-app Vue 3 + TS + Pinia）
    ├── src/pages/index/         # 周课表主页（翻周/重课/详情抽屉/随堂作业/一键更新 Diff 弹窗）
    ├── src/pages/import/        # 全国全校搜索绑定 / 万能源码表格解析 / 6位口令 / AI识图 / 同步历史
    ├── src/pages/tools/         # 上课提醒总控 & 7天队列 / 期末考试倒计时 / 全局作业 / 双人共同空课对比
    ├── src/pages/profile/       # 三端账号互通 / 多课表管理 / 冬夏令时作息 / 主题色卡与自定义壁纸
    ├── src/pages/course-edit/   # 手动添加与多时段编课（可视化 1-20 周勾选矩阵）
    └── src/pages/webview-sync/  # iOS/Android App 内置 WebView 校园网直连抓课容器
```

---

## 二、快速启动与本地三端联调

> 环境要求：Node.js >= 22.13 / 24+（本项目已在 Node v24.22.2 验证全量通过）。

### 1. 运行全量自动化单元测试（核心引擎 + 云端后端）
```bash
npm test
```

### 2. 启动云端三端互通后端（默认端口 `3456`）
```bash
npm run dev:server
```
启动后接口运行于 `http://127.0.0.1:3456`，健康检查：`GET http://127.0.0.1:3456/api/health`。

### 3. 启动 / 编译各端客户端

#### ✅ 微信小程序（WeChat Mini Program）
```bash
# 开发热更新模式（输出至 apps/client/dist/dev/mp-weixin）
npm run dev:mp-weixin

# 生产构建模式（输出至 apps/client/dist/build/mp-weixin）
npm run build:mp-weixin
```
打开 **微信开发者工具** → 导入项目 → 目录选择 `apps/client/dist/build/mp-weixin`（或 `dev/mp-weixin`）→ 在详情里勾选「不校验合法域名」即可本地直连后端测试！上线前在 `apps/client/src/manifest.json` 填入您的真实微信小程序 `appid`。

#### ✅ H5 手机网页版（浏览器立即可体验全部功能）
```bash
npm run dev:h5
# 生产构建输出至 apps/client/dist/build/h5
npm run build:h5
```

#### ✅ iOS / Android 原生 App 打包
```bash
# 编译 App 资源包（输出至 apps/client/dist/build/app）
npm run build:app
```
后续打包成 `.ipa` (iOS) 与 `.apk` / `.aab` (Android) 有两种标准方式：
1. **HBuilderX 云打包 / 本地原生离线打包（推荐，最快 5 分钟出包）**：用 HBuilderX 打开 `apps/client` 目录，配置应用图标、启动图与 iOS 证书 / Android Keystore，点击「发行 → 原生 App-云打包」即可一键输出 iOS IPA 和 Android APK/AAB，并完整启用 `APP-PLUS` 原生 WebView 教务直连与本地通知推送。
2. **Xcode / Android Studio 离线 SDK 打包**：将 `apps/client/dist/build/app` 资源集成至 uni-app 离线 SDK 工程中，在 Xcode 中可进一步扩展 SwiftUI WidgetKit（桌面小组件）与 ActivityKit（灵动岛上课倒计时）。

---

## 三、生产环境环境变量配置（`apps/server`）

| 环境变量 | 说明 | 默认值 |
| --- | --- | --- |
| `PORT` | 后端服务端口 | `3456` |
| `DB_PATH` | SQLite 数据文件路径 | `apps/server/data/qingke.db` |
| `QINGKE_JWT_SECRET` | 三端登录 Token 签名密钥（生产环境务必修改） | 开发默认值 |
| `WECHAT_APPID` | 微信小程序 AppID（配置后启用真实 `jscode2session`） | 未配置时走本地开发态 |
| `WECHAT_SECRET` | 微信小程序 AppSecret | 未配置时走本地开发态 |
| `AI_API_KEY` | 可选：多模态大模型密钥（用于拍照/截图 AI 识别课表） | 未配置 |
| `AI_API_BASE` | 可选：OpenAI 兼容接口地址 | `https://api.openai.com/v1` |
| `AI_VISION_MODEL` | 可选：识图模型名称 | `gpt-4o-mini` |
