# BiliAssistant — B 站模块化效率与定制助手

**BiliAssistant** 是将原 **BiliSum**（视频 AI 实时总结与问答）与 **BiliTimeFeed**（分时段自定义首页）深度融合并重构而成的 **Chrome Manifest V3** 零构建模块化浏览器插件。

在完整保留并增强原有两个插件全部能力的基础上，采用 **微内核 + 插件化功能模块（Microkernel + Feature Modules）** 架构设计：每个模块拥有独立的元数据、存储命名空间、消息路由与页面生命周期，支持热插拔开关，未来新增第 3、第 4 个功能模块只需按统一契约注册即可自动接入。

---

## ✨ 核心功能

### 1. 视频 AI 自动总结与追问（`aiSummary` 模块）
- **全场景视频识别**：支持普通视频（`BV` / `av`）、多 P 切换、番剧/影视（`ep` / `ss`）、稍后再看列表及 B 站 SPA 无刷新路由跳转。
- **WBI 签名增强字幕提取**：复用核心层 WBI 签名能力，优先拉取官方 CC 字幕或 B 站 AI 字幕；无字幕视频自动降级结合标题、简介、标签与热评生成辅助总结。
- **流式总结 + 可点击时间戳**：总结中的 `[MM:SS]` / `[HH:MM:SS]` 时间戳支持一键点击跳转视频对应进度。
- **多轮视频追问（Q&A）**：总结完成后可直接在侧边栏针对视频细节多轮提问。
- **多模型接口预设**：内置 DeepSeek、通义千问、SiliconFlow、OpenAI、本地 Ollama（免 Key）及 Google Gemini API 支持。

### 2. 分时段自定义首页（`timeFeed` 模块）
- **分时段智能匹配**：支持常规时段（如 `11:30 - 13:30`）与跨午夜时段（如 `22:30 - 01:30`），也可在弹窗或侧边栏一键强制切换指定模式或临时恢复原生首页。
- **未覆盖时段默认兜底标签**：支持设置「默认时段推送标签」——当其他自定义时段（如早饭、午饭、晚饭）均未覆盖当前时间时，自动兜底推送该默认标签下的视频。
- **多源聚合与屏蔽词过滤**：结合 WBI 关键词搜索与 B 站分区动态拉取视频，自动去重并按屏蔽词过滤标题与 UP 主。
- **无损首页控制条**：首页顶部注入轻量控制条，支持「换一批」、「恢复原生首页」与一键跳转规则管理；关闭模块时即刻无损还原原生首页。

### 3. 稍后再看积压提醒（`watchLaterReminder` 模块）
- **登录后自动扫描**：每次进入 B 站时自动检测登录状态并扫描「稍后再看」收藏夹中放入超过指定天数（默认 `7` 天，可设为 `0` 天全量清理）的积压视频。
- **克制不打扰（单次最多 5 个）**：无论收藏夹积压了多少视频，单次进入 B 站最多只挑选最早放入的 **5 个**视频提醒，且同一次浏览会话内跨页面跳转不会重复打扰。
- **一键三态分流**：支持对每条视频直接选择 **「▶️ 现在看」**（新标签打开并可自动移出列表）、**「⏳ 待会儿看」**（按设定时长延后提醒）或 **「🗑️ 不会再看」**（直接调用 B 站接口从稍后再看移除）。

### 4. 统一交互与模块化治理
- **快捷控制弹窗（Popup）**：一键启停任意功能模块、查看并切换当前首页时段模式、快速唤起 AI 总结侧边栏。
- **多标签侧边工作台（SidePanel）**：集成「AI 视频总结」与「时段首页」双面板及快捷模型设置。
- **模块化设置中心（Options）**：左侧导航自动挂载各模块配置页，支持工具栏点击行为切换（打开弹窗 vs 直接打开侧边栏）、缓存清理与全量配置 JSON 导入/导出备份。

---

## 🗂️ 目录与分层架构

```text
BiliAssistant/
├── manifest.json                     # Chrome Manifest V3 清单
├── icons/                            # 插件多尺寸图标
├── src/
│   ├── core/                         # 基础设施层（与具体业务模块解耦）
│   │   ├── constants.js              # 命名空间常量与消息协议定义 (<module>:<action>)
│   │   ├── storage.js                # 命名空间隔离存储、模块开关、LRU 缓存、导入导出
│   │   ├── messageBus.js             # 异步消息路由中心 (MessageRouter) 与通信封装
│   │   ├── biliApi.js                # B 站公共 API 客户端与 WBI 签名算法
│   │   └── markdown.js               # 安全轻量 Markdown + 可点击时间戳渲染器
│   ├── modules/                      # 业务功能模块层（高内聚、可热插拔）
│   │   ├── registry.js               # 模块元数据注册表 (MODULE_METAS)
│   │   ├── backgroundRegistry.js     # 后台任务模块注册入口
│   │   ├── contentRegistry.js        # 页面脚本模块注册入口
│   │   ├── aiSummary/                # 模块 1：视频 AI 自动总结
│   │   │   ├── meta.js               # 模块描述与默认配置
│   │   │   ├── videoExtractor.js     # 视频/番剧解析与字幕提取
│   │   │   ├── llmClient.js          # OpenAI 兼容 / Gemini 流式对话引擎
│   │   │   ├── background.js         # 标签页状态管理、缓存与总结调度
│   │   │   └── content.js            # 播放监听、视频跳转与 Shadow DOM 悬浮球
│   │   └── timeFeed/                 # 模块 2：分时段自定义首页
│   │       ├── meta.js               # 模块描述与默认配置
│   │       ├── timeMatcher.js        # 时段规则匹配引擎（支持跨午夜）
│   │       ├── feedService.js        # 搜索 + 分区视频聚合与过滤
│   │       ├── background.js         # 后台数据拉取处理
│   │       ├── content.js            # 首页 DOM 挂载/卸载生命周期控制器
│   │       └── content.css           # 首页注入样式（ba-tf-* 命名空间隔离）
│   ├── background/
│   │   └── index.js                  # Service Worker 微内核启动入口
│   ├── content/
│   │   ├── bootstrap.js              # Content Script 动态模块引导器
│   │   └── kernel.js                 # 页面模块生命周期调度器（感知 SPA 路由与实时开关）
│   └── ui/                           # 统一视图层
│       ├── popup/                    # 快捷控制弹窗
│       ├── sidepanel/                # 侧边工作台
│       └── options/                  # 模块化设置中心（panels/ 按模块拆分）
└── tests/                            # Node.js 原生自动化单元测试
    ├── core.test.mjs
    ├── timeFeed.test.mjs
    └── aiSummary.test.mjs
```

---

## 🧩 如何新增一个功能模块（4 步扩展指南）

假设未来你想新增一个 **「评论区关键词净化 / 弹幕增强」** 模块（例如 ID 为 `danmakuGuard`）：

### 第 1 步：定义模块元数据 `src/modules/danmakuGuard/meta.js`
```js
export const danmakuGuardMeta = {
  id: 'danmakuGuard',
  name: '弹幕与评论净化',
  shortName: '弹幕净化',
  icon: '🛡️',
  description: '按正则或屏蔽词自动过滤高能剧透弹幕与引战评论。',
  defaultEnabled: true,
  defaultSettings: {
    blockSpoilers: true,
    keywords: ['剧透'],
  },
  capabilities: {
    optionsSection: true,
    contentScript: true,
  },
};
```

### 第 2 步：实现页面或后台控制器 `src/modules/danmakuGuard/content.js`
遵循微内核统一的生命周期接口（`matches` / `mount` / `onUrlChange` / `onSettingsChange` / `unmount`）：
```js
export function createDanmakuGuardContentModule() {
  let mounted = false;

  return {
    id: 'danmakuGuard',
    matches(url) {
      return url.hostname === 'www.bilibili.com' && url.pathname.startsWith('/video/');
    },
    mount() {
      mounted = true;
      // 启动 MutationObserver 或样式注入
    },
    onUrlChange() {
      // SPA 切集时触发
    },
    onSettingsChange() {
      // 用户修改该模块配置时实时触发
    },
    unmount() {
      mounted = false;
      // 用户关闭模块或离开匹配页面时清理副作用，保证零残留
    },
  };
}
```

### 第 3 步：在注册表中挂载一行
1. 在 `src/modules/registry.js` 的 `MODULE_METAS` 中加入 `danmakuGuardMeta`（**Popup 弹窗与设置中心总览会自动渲染该模块的开关卡片！**）。
2. 在 `src/modules/contentRegistry.js` 加入 `createDanmakuGuardContentModule`（若有后台消息则在 `backgroundRegistry.js` 注册）。

### 第 4 步（可选）：自定义专属设置面板
若模块需要专属可视化配置表单，在 `src/ui/options/panels/danmakuGuardPanel.js` 导出 `{ id: 'danmakuGuard', title, icon, render(container, ctx) }` 并加入 `src/ui/options/options.js` 的 `CUSTOM_PANELS` 即可。

---

## 🚀 安装与运行测试

### 加载插件（零构建，开箱即用）
1. 打开 Chrome 浏览器，访问 `chrome://extensions/`。
2. 开启右上角 **开发者模式**。
3. 点击左上角 **加载已解压的扩展程序**，选择本目录 `BiliAssistant`（如之前已开启旧版 `BiliSum` / `BiliTimeFeed`，建议先将旧插件暂停以避免双悬浮球叠加）。

### 运行单元测试
```bash
npm test
# 或直接运行
node --test 'tests/*.test.mjs'
```
