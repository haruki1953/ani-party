# AniParty — 项目开发约定

> 跨项目的环境约定（双机分工、Syncthing、git 规则等）见全局 `AGENTS.md`。
> 本文件只写 AniParty 项目专属内容。
> 完整设计方案见 `docs/plan/README.md`，改协议 / 数据结构前先读它。

## 1. 项目是什么

一个自托管的「一起看」网页应用：一起看动画、偶尔当歌单播音乐 / MV。
全局单聊天室、显示每个在线用户在看什么和进度、点一下跳到对方进度「同看」但不强制同步。
无账户、无后台管理；番剧数据与媒体文件由 VPS 上的 opencode（AI）直接读写文件维护。

## 2. 目录结构

```
ani-party/
├─ AGENTS.md                      # 本文件（i3 开发用）
├─ docs/plan/README.md            # 完整方案
├─ scripts/build-release.ps1      # i3 上一键构建发布包
├─ aniparty-ui-vue3/              # 前端：Vue3 + TS + Vite + pnpm + Tailwind v4 + shadcn-vue(Nova)
├─ aniparty-server-go/            # 后端：Go 单二进制
│  ├─ main.go / config.go / library.go / chat.go / hub.go / protocol.go / media.go
│  ├─ ap_public_dist/             # 前端构建产物（pnpm build 输出到这里，git 忽略）
│  ├─ ap_public_data/library.json # 番剧 / 歌单数据（入库）
│  ├─ ap_public_file/media/       # 媒体文件（不入库，只有 .gitkeep）
│  └─ ap_data/                    # 运行时数据 chat.jsonl（不入库，只有 .gitkeep）
└─ aniparty-deploy-files/         # 部署到 VPS 的文件（VPS 侧 AGENTS.md、skills、脚本、systemd）
```

## 3. 技术栈

- 前端：Vue 3 + TypeScript + Vite + pnpm；Tailwind CSS v4 + shadcn-vue（Nova 风格，深色主题，生成的组件依赖 `reka-ui` 与 `cn` 包）；Pinia；`@lucide/vue`（图标）；`js-sha256`；`vue-sonner`（toast）。无 vue-router（用查询参数同步状态）。
- 后端：Go 1.26，标准库 `net/http`（Go 1.22+ `ServeMux`），唯一第三方依赖 `github.com/coder/websocket`，日志用 `log/slog`。单包 `main`，按职责分文件。
- 数据：`library.json`（AI 写、Go 读）、`chat.jsonl`（只追加）、媒体文件；无数据库、无管理接口。

## 4. 常用命令

### 前端（在 `aniparty-ui-vue3/` 下）

```cmd
pnpm install
pnpm dev          :: 开发服务器（代理到 127.0.0.1:61225）
pnpm build        :: vue-tsc -b && vite build，输出到 ../aniparty-server-go/ap_public_dist
pnpm type-check   :: vue-tsc -b
```

### 后端（在 `aniparty-server-go/` 下）

```cmd
go run .                 :: 默认 -addr :61225 -dir .（当前目录即应用根目录）
go vet ./...
go test ./...
```

### 发布包（在仓库根目录）

```cmd
powershell -ExecutionPolicy Bypass -File scripts\build-release.ps1
```

产物在 `release/`，上传到 VPS 应用目录（如 `aniparty1225/`）。

## 5. Go 代理（i3 上必须）

i3 访问 Go 模块需要代理，**在同一个命令行会话里先设置再跑 go 命令**（cmd）：

```cmd
set http_proxy=http://192.168.2.110:10811
set https_proxy=http://192.168.2.110:10811
```

设置后再执行 `go mod tidy` / `go get` / `go build` 等。直连不稳时可另设 `go env -w GOPROXY=https://goproxy.cn,direct`（可选，不是必须）。

## 6. 项目约定

- **VPS 永不构建、永不装依赖**：Go 二进制（`GOOS=linux GOARCH=amd64 CGO_ENABLED=0` 交叉编译）和前端 `dist` 都只在 i3 构建后上传。VPS 上只允许 AI 改 `ap_public_data/library.json`、放 `ap_public_file/media/` 文件、用 `tmp/`。
- **协议 / 数据结构变更**：必须同时改 Go 实现、前端 TS 类型（`aniparty-ui-vue3/src/types.ts`）和 `docs/plan/README.md`（必要时同步 `aniparty-deploy-files/about-opencode/` 里的约定）。
- **端口与站点名**：后端默认端口 `61225`（`-addr` / `AP_ADDR` 可改，Vite 代理、systemd、部署文档都写的是 61225）；站点名固定 `AniParty`，不要写成其他中文别名。
- **明暗主题**：默认深色，`index.html` 内联脚本在首屏前应用 `localStorage.ap_theme`；切换逻辑在 `src/lib/theme.ts`。写样式用 shadcn 语义色变量，亮色下另需调整的颜色加 `dark:` 变体。
- **新消息提醒**：逻辑在 `src/lib/notify.ts`（Web Audio 提示音、系统通知、标题未读）；`main.ts` 必须保留 `import 'vue-sonner/style.css'`，否则 toast 会掉进文档流把页面顶起来。
- **纯前端设置**：`src/stores/settings.ts`（localStorage `ap_settings`），只影响本机用户。现有项：`autoplayOnEnter`（进入列表是否立即播放；关闭时未点播放不设置 `<video src>`，不预加载）、`contentMaxWidth`（播放页内容列最大宽度）、`endAction`（播完行为：pause / repeat-one / next / loop-list / shuffle）；入口在顶栏设置按钮的 `SettingsDialog.vue`。新增设置项沿用同一 store 并在设置对话框里加控件。
- **本地视频缓存**：`src/stores/cache.ts`，Chrome/Edge 的 File System Access API（`showDirectoryPicker`，仅 HTTPS / localhost 可用），文件存到用户自选目录的 `media/<番剧目录>/<文件名>`，目录句柄存 IndexedDB `aniparty-cache`；播放时 `resolvePlaybackSource` 命中缓存就用本地 blob URL，否则服务器 URL；不支持的浏览器自动隐藏下载入口并在设置里说明。不要破坏「未播放不预加载」的逻辑：`PlayerArea.loadCurrent` 只在 `player.pendingPlay` 为真时才解析并设置视频源。
- **shadcn-vue CLI 注意**：运行 `shadcn-vue add` 会把 Google Fonts 的 `@import` 重新加到 `src/style.css` 顶部并在末尾追加重复的 `@layer base`，加完组件后必须删掉，保持无外链字体。`src/style.css` 顶部的 `@custom-variant data-checked / data-unchecked / data-horizontal / data-vertical` 不能删：reka-ui 输出的是 `data-state` / `data-orientation`，缺少它们时 Switch、RadioGroup、Slider、ScrollBar 的选中 / 方向样式不会生效（开关点不动、单选圆点不填充）。
- **生成物不手改、不提交**：`aniparty-server-go/ap_public_dist/` 是构建产物；`ap_data/chat.jsonl`、媒体文件、`release/` 不提交。
- **前端不引用任何外部 CDN / 在线字体 / 外链图片**，全部本地打包。
- **纯文本渲染**：聊天内容禁止 `v-html`，只用文本插值。
- **前端访问口令**：`window.__AP_ACCESS_HASH__` 定义在 `aniparty-ui-vue3/index.html`，构建后原样保留在 `ap_public_dist/index.html`；发布脚本可用 `-AccessHash` 注入。仅前端门帘，不是安全机制。
- 注释、文档、提交信息用中文；代码标识符、命令、路径保持原样。
- 前端仅桌面端，不做移动端适配。

## 7. 关键常量（改这里之前先改方案文档）

- 聊天历史补发：最近 200 条；单条消息 ≤ 500 字符；昵称 ≤ 24 字符；WS 帧上限 8KB；最多 200 连接。
- 聊天限频：令牌桶容量 3，每 1.5 秒补 1 个。
- 在线快照广播：500ms 合并；客户端播放中每 3 秒上报一次 `presence`。
- 媒体：H.264 yuv420p + AAC + `-movflags +faststart`，360p，24 分钟一集约 40~90MB。
- 命名：时间戳 `YYMMDDHHmmss`（`TZ=Asia/Shanghai`），只保留汉字 / 假名 / 字母 / 数字。

## 8. git

- 沿用全局 AGENTS.md：i3 仓库由智能体操作；作者固定 `koharu <kiniun-koharu@outlook.com>`；提交信息 `type(scope): 中文描述`；每个能跑通的节点提交一次。
- git 2.20.1 不支持 `git init -b main`，需 `git init` 后 `git checkout -b main`。
- `core.autocrlf` 必须为 `false`。
