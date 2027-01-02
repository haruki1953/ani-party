# AniParty — 项目开发约定

> 跨项目的环境约定（双机分工、Syncthing、git 规则等）见全局 `AGENTS.md`。
> 本文件只写 AniParty 项目专属内容。
> 完整设计方案见 `docs/plan/README.md`，改协议 / 数据结构前先读它。

## 1. 项目是什么

一个自托管的「一起看」网页应用：一起看动画、偶尔当歌单播音乐 / MV。
全局单聊天室、显示每个在线用户在看什么和进度、点一下跳到对方进度「同看」但不强制同步。
无账户、无后台管理；番剧数据与媒体文件由 VPS 上的 opencode（AI）直接读写文件维护。
前端只有桌面端布局，不做移动端适配。

## 2. 目录结构

```
ani-party/
├─ AGENTS.md                      # 本文件（i3 开发用）
├─ README.md                      # 项目简介、AI 部署入口与本地开发说明
├─ CHANGELOG.md                   # 版本变更记录（发版前更新）
├─ .gitattributes                 # 统一 LF 换行
├─ .github/workflows/release.yml  # GitHub Actions：tag 自动检查 / 构建 / 创建 Draft Release
├─ docs/
│  ├─ plan/README.md              # 完整方案（数据规范、协议、部署、AI 维护流程）
│  └─ deploy-with-ai.md           # 给 VPS 上 AI 的部署 / 更新执行手册
├─ scripts/build-release.ps1      # i3 本地构建发布包（离线备选，产物 release/，git 忽略）
├─ aniparty-ui-vue3/              # 前端：Vue3 + TS + Vite + pnpm + Tailwind v4 + shadcn-vue(Nova)
├─ aniparty-server-go/            # 后端：Go 单二进制
│  ├─ main.go / config.go / library.go / chat.go / hub.go / protocol.go / media.go / *_test.go
│  ├─ ap_public_dist/             # 前端构建产物（pnpm build 输出到这里，git 忽略）
│  ├─ ap_public_data/library.json # 番剧 / 歌单数据（入库；可能带未提交的本地预览数据）
│  ├─ ap_public_file/media/       # 媒体文件（不入库，只有 .gitkeep）
│  └─ ap_data/                    # 运行时数据 chat.jsonl（不入库，只有 .gitkeep）
└─ aniparty-deploy-files/         # 部署到 VPS 的文件
   ├─ README.md                   # 首次部署 / 更新说明
   ├─ about-opencode/             # VPS 侧 AGENTS.md、.opencode/skills/、scripts/
   ├─ server-systemd-service/     # aniparty.service
   └─ 【让vps上的opencode自己安装本项目的提示词】.md
```

## 3. 技术栈

- 前端：Vue 3 + TypeScript + Vite + pnpm；Tailwind CSS v4 + shadcn-vue（Nova 风格，默认深色、支持明暗切换；生成的组件依赖 `reka-ui` 与 `cn` 包）；Pinia；`@lucide/vue`（图标）；`js-sha256`；`vue-sonner`（toast）。无 vue-router（用 `?playlist=&item=` 查询参数同步状态）。
- 后端：Go 1.26，标准库 `net/http`（Go 1.22+ `ServeMux`），唯一第三方依赖 `github.com/coder/websocket`，日志用 `log/slog`。单包 `main`，按职责分文件。
- 数据：`library.json`（数据维护方写、Go 只读）、`chat.jsonl`（只追加）、媒体文件；无数据库、无管理接口。

## 4. 常用命令

### 前端（在 `aniparty-ui-vue3/` 下）

```cmd
pnpm install
pnpm dev          :: 开发服务器（代理 /api /ws /data /file 到 127.0.0.1:61225）
pnpm build        :: vue-tsc -b && vite build，输出到 ../aniparty-server-go/ap_public_dist
pnpm type-check   :: vue-tsc -b
pnpm test         :: Vitest 单测（src/lib/ 纯 TS 逻辑，node 环境）
```

### 后端（在 `aniparty-server-go/` 下）

```cmd
go run .                 :: 默认 -addr :61225 -dir .（当前目录即应用根目录，监听所有网卡）
go vet ./...
go test ./...
```

### 本地联调 / 给速龙预览

- `aniparty-server-go/` 下执行 `go run . -dir .`：托管 `ap_public_dist/`，速龙浏览器访问 `http://192.168.2.146:61225/`（i3 本机用 `http://localhost:61225/`）。
- 只改前端：`pnpm build` 即可，静态文件实时读盘、无需重启 Go 服务，浏览器刷新就生效（资源 hash 随新的 `index.html` 变化）。
- 改 Go 代码：需要重新启动 `go run .`。改 `library.json` 或往 `media/` 放文件不需要重启。
- 前端热更新开发：保持 `go run .` 运行，再在 `aniparty-ui-vue3/` 里 `pnpm dev`，访问 Vite 输出的地址。

### 发布（GitHub Actions，推荐）

- 发版：发布相关文件提交干净后打 tag 并推送（如 `git tag v0.1.3`、`git push origin v0.1.3`，推 tag 前需用户同意；本地预览用的 `library.json` 不参与发布包，可保持未提交）。`.github/workflows/release.yml` 会自动检查（含前端 `pnpm test`）/ 构建 / 打包，并创建 **Draft Release**：正文自动取自 `CHANGELOG.md` 中对应 `[版本号]` 小节（缺少该小节会失败），附件固定名 `aniparty-linux-amd64.tar.gz` 与 `SHA256SUMS`，由自然人在 GitHub 网页确认后点 Publish。
- 发布包内容：`aniparty-server`（linux/amd64）、`ap_public_dist/`、`AGENTS.md`、`.opencode/`、`scripts/`、`VERSION`；属主 `0:0`、脚本 755，**不含任何数据目录**（workflow 里有校验）。
- `workflow_dispatch` 只试跑检查 / 构建并上传 Actions artifact（`VERSION` 为 `dev-<sha>`），不创建 Release。
- workflow 不引用 secrets、不注入访问口令：直接使用 `aniparty-ui-vue3/index.html` 已提交的 `__AP_ACCESS_HASH__` / `__AP_ACCESS_NOTE__`；要启用口令就在打 tag 前改好并提交。
- 部署：README 的「在 VPS 上用 AI 部署」入口 + `docs/deploy-with-ai.md`，AI 从 Release 下载安装 / 更新，不在 VPS 上构建。
- 发版前更新 `CHANGELOG.md`：把 `[Unreleased]` 改为版本号 + 日期，并新建空的 `[Unreleased]` 小节。

### 本地构建发布包（离线备选，在仓库根目录）

```cmd
powershell -ExecutionPolicy Bypass -File scripts\build-release.ps1
powershell -ExecutionPolicy Bypass -File scripts\build-release.ps1 -AccessHash <64位sha256小写十六进制>
```

- 会清理并重建 `release/`：交叉编译的 `aniparty-server`（`GOOS=linux GOARCH=amd64 CGO_ENABLED=0`）、`ap_public_dist/`、`AGENTS.md`、`.opencode/`、`scripts/`；**不含任何数据目录**。上传到 VPS 应用目录（如 `aniparty1225/`）。
- `build-release.ps1` 是 **UTF-8 with BOM**（PowerShell 5.1 显示中文需要 BOM），编辑后请保留 BOM 与 LF。
- VPS 上永远不构建（不装 Go / Node 等开发环境）；Go 二进制与前端 dist 只在 i3 或 GitHub Actions 构建。

### 验证清单

- 后端：`go vet ./...`、`go test ./...`（httptest 覆盖静态托管、Range、路径穿越、聊天持久化、WS 握手 / 聊天 / 在线 / 限流 / 顶号）。
- 前端：`pnpm type-check`、`pnpm build`、`pnpm test`（Vitest 只测 `src/lib/` 下的纯 TS 逻辑，如 `downloadPolicy.ts` 的低速重连判定与续传响应分类；没有组件测试与浏览器自动化，界面、样式、播放 / 下载效果由自然人在浏览器里验收）。
- 每个能跑通的节点提交一次（见第 8 节）。

## 5. Go 代理（i3 上必须）

i3 访问 Go 模块需要代理，**在同一个命令行会话里先设置再跑 go 命令**（cmd）：

```cmd
set http_proxy=http://192.168.2.110:10811
set https_proxy=http://192.168.2.110:10811
```

设置后再执行 `go mod tidy` / `go get` / `go build` 等。直连不稳时可另设 `go env -w GOPROXY=https://goproxy.cn,direct`（可选，不是必须）。

## 6. 项目约定

- **VPS 永不构建、日常维护不装依赖**：VPS 上不装 Go / Node 等开发环境，不构建源码；日常维护只允许 AI 写 `ap_public_data/library.json`、`ap_public_file/media/`、`tmp/`、`ap-ai-memory/`（见 `aniparty-deploy-files/about-opencode/AGENTS.md`）；`ap-ai-memory/` 是 VPS 侧 AI 的持久记忆（偏好 / 意外问题 / 工作记录），不在发布包内、更新部署不覆盖。首次部署 / 更新按 `docs/deploy-with-ai.md` 执行，允许安装系统包（ffmpeg / aria2）、配置 systemd 与 aria2 RPC，完成后以应用根目录 `AGENTS.md` 为准。
- **协议 / 数据结构变更**：必须同时改 Go 实现、前端 TS 类型（`aniparty-ui-vue3/src/types.ts`）和 `docs/plan/README.md`（必要时同步 `about-opencode/` 的 VPS 约定与 skill）。
- **VPS 运维文档 / 脚本变更**：改 `aniparty-deploy-files/about-opencode/AGENTS.md`、skills、`scripts/*.sh` 或 `docs/deploy-with-ai.md` 时，同步更新 `docs/plan/README.md` 第 7 / 8 节和 `CHANGELOG.md`。
- **数据写入约定**：`library.json` 原子写（同目录 `.tmp` + 改名覆盖）；后端只读并按 mtime + size 缓存。`ap_data/chat.jsonl` 只追加、绝不修改或删除。
- **本地预览数据不要误提交**：本地可能往 `library.json` 加了预览用番剧（如桌面视频原档）且媒体文件不入库，`git status` 里 `library.json` 会是未提交修改。提交前看清改动，**不要默认 `git add -A`** 把预览数据一起提交，除非用户明确要求。
- **端口与站点名**：后端默认端口 `61225`（`-addr` / `AP_ADDR` 可改；Vite 代理、systemd、部署文档、skill 里都写 61225）；站点名固定 `AniParty`，不要写其他中文别名。
- **播放器数据流**：视频源变更统一走 `usePlayerStore` 的 actions（`selectPlaylist` / `selectItem` / `jumpTo` / `step` / `beginPlayback` / `onEnded` / `clearSelection`），不要在组件里直接改 `<video src>`。`PlayerArea.loadCurrent` 只在 `player.pendingPlay` 为真时才解析并设置视频源（未播放不预加载），解析时先查本地缓存（`cache.resolvePlaybackSource`，命中用本地 blob URL，否则服务器 URL），切换源后再释放上一个 blob URL。
- **纯前端设置**：`src/stores/settings.ts`（localStorage `ap_settings`），只影响本机用户。现有项：`autoplayOnEnter`（进入列表是否立即播放）、`contentMaxWidth`（播放页内容列最大宽度 640–1800）、`endAction`（播完行为：`pause` / `repeat-one` / `next` / `loop-list` / `shuffle`）、`volume`（音量百分比 0–100，默认 50，步进 5；在 `PlayerArea.vue` 中与 `<video>` 的 `volume` / `volumechange` 双向同步，只持久化音量不持久化临时静音）；入口是顶栏设置按钮打开的 `SettingsDialog.vue`。新增设置项沿用同一 store 并在设置对话框里加控件。
- **本地视频缓存**：`src/stores/cache.ts`，Chrome / Edge 的 File System Access API（`showDirectoryPicker`，**仅安全上下文 HTTPS 或 localhost 可用**；局域网 HTTP 下 Chrome 不提供该 API，需要在 `chrome://flags/#unsafely-treat-insecure-origin-as-secure` 临时加白或走 HTTPS 才能测）。文件存到用户自选目录的 `media/<番剧目录>/<文件名>`，目录句柄存 IndexedDB `aniparty-cache`；不支持的浏览器自动隐藏下载入口并在设置里说明。下载采用单连接流式写盘，带低速重连：滑动多窗口（10s<100KB/s、20s<200KB/s、30s<300KB/s）且低于本次峰值 40% 时 abort 当前请求，保持同一写流用 `Range: bytes=<已加载>-` 续传（`206` 校验起点，`200` 截断从头覆盖并停止重连）。重连前会等待：普通重连等 10s，连续无提速时按 20s、30s、40s、50s 递增（某次提速则清零回 10s），等待期间暂停速度采样、进度处显示「等待重连 Ns」倒计时；重连后观察 10s，连续 5 次无提速或到 10 次上限则停止重连。扫描目录时忽略并清理 0 字节文件与 `.crswap` 残留，避免中断下载被误判为已缓存。
- **布局约定**（桌面端）：
  - 主界面最小宽度 890px：页面窄于 890px 时由浏览器横向滚动，不继续挤压布局。
  - 没有左右贯穿的顶栏：顶栏只在左侧主区域顶部（品牌 / 番剧库 / 当前番剧名 / 右对齐的连接状态 + 刷新 + 设置 + 主题 + 昵称）；右侧聊天栏（在线用户 + 聊天室）上下贯通占满整列。页面宽度 `< 1100px` 时隐藏 Logo 与 AniParty 及分隔线，昵称按钮最大宽度收紧到 120px。
  - 左侧在「番剧库」与「播放页（视频 + 信息卡 + 选集）」间切换；番剧库直接显示卡片网格，不放页面标题 / 副标题。
  - 播放页的播放列表详情与选集：页面宽度 `≥ 1100px` 时左右并排（详情自适应 + 选集 300px，顶部对齐）；`< 1100px` 时改单列纵向显示，顺序为选集在上、播放列表详情在下。
  - 播放列表详情封面固定 `w-28` + `3:4` 比例，与右侧简介顶部对齐，简介再长也不拉伸封面。
  - 聊天输入区是无边框底色直接输入：无边框 / 圆角 / 内层背景 / focus 外圈，右侧是透明发送图标按钮，与消息列表之间保留细分隔线，不带常驻快捷键提示行。
  - 在线用户条目分上下两排：上排「头像 | 昵称与在看内容 | 同看按钮」，下排「播放状态 | 进度条 | 进度时间」。
  - 设置对话框是「固定头部 + 中间滚动区 + 固定底栏」：`DialogContent` 为 `flex flex-col gap-0 p-0 overflow-hidden`，各区块自己管 padding，中间滚动区 `min-h-0 flex-1 overflow-y-auto`，底栏固定且不随内容滚动。
- **前端代码地图**：
  - `src/MainApp.vue`：整体布局、presence 上报、连接与设置初始化；`src/App.vue`：访问口令门。
  - `src/composables/useSocket.ts`：WebSocket 连接 / 指数退避重连 / 消息分发 / 顶号（4001 不重连）。
  - `src/stores/`：`user.ts`（UUID 与昵称）、`library.ts`、`player.ts`（选择 / 跳转 / 播放意图 / 播完行为）、`chat.ts`（chat 与 presence）、`settings.ts`、`cache.ts`。
  - `src/components/`：`AppHeader`、`LibraryGrid`、`PlayerArea`、`PlaylistInfo`、`EpisodeList`、`OnlineUsers`、`ChatPanel`、`SettingsDialog`、`NicknameDialog`、`AccessGate`。
  - `src/lib/`：`format.ts`、`identity.ts`、`theme.ts`（明暗主题）、`notify.ts`（提示音 / 桌面通知 / 标题未读）、`downloadPolicy.ts`（本地缓存下载的低速重连判定 / 续传响应分类，带 `*.test.ts`）、`utils.ts`（cn）。
- **明暗主题**：默认深色，`index.html` 内联脚本在首屏渲染前应用 `localStorage.ap_theme` 避免闪烁；切换逻辑在 `src/lib/theme.ts`。写样式用 shadcn 语义色变量，亮色下需要另调的颜色加 `dark:` 变体。`index.html` 里的主题初始化脚本与访问口令脚本不要删。
- **新消息提醒**：逻辑在 `src/lib/notify.ts`（Web Audio 合成提示音、桌面通知、标题未读 `(N) 新消息 · AniParty`）；`main.ts` 必须保留 `import 'vue-sonner/style.css'`，否则 toast 会掉进文档流把页面顶起来。
- **shadcn-vue CLI 注意**：
  - 运行 `shadcn-vue add` 会把 Google Fonts 的 `@import` 重新加到 `src/style.css` 顶部并在末尾追加重复的 `@layer base`，加完组件后必须删掉，保持无外链字体。
  - `src/style.css` 顶部的 `@custom-variant data-checked / data-unchecked / data-horizontal / data-vertical` 不能删：reka-ui 输出的是 `data-state` / `data-orientation`，缺少它们时 Switch、RadioGroup、Slider、ScrollBar 的选中 / 方向样式不生效（开关看起来点不动、单选圆点不填充）。
- **生成物不手改、不提交**：`aniparty-server-go/ap_public_dist/` 是构建产物；`ap_data/chat.jsonl`、`ap_public_file/media/` 下的媒体文件、`release/` 不提交。
- **前端不引用任何外部 CDN / 在线字体 / 外链图片**，全部资源本地打包；聊天内容禁止 `v-html`，只用文本插值。
- **前端访问口令**：`window.__AP_ACCESS_HASH__`（口令 SHA-256）与 `window.__AP_ACCESS_NOTE__`（口令页底部一句话，纯文本可换行、留空不显示，一般写管理员联系方式）都定义在 `aniparty-ui-vue3/index.html`，构建后原样保留在 `ap_public_dist/index.html`；发布脚本可用 `-AccessHash` / `-AccessNote` 注入。仅前端门帘，不是安全机制。
- **Syncthing 提示**：工作区同步忽略了 `*.mp4` 等大媒体，`ap_public_file/media/` 下的视频不会同步到速龙（`library.json`、svg 封面等文本会同步）；速龙通过浏览器访问 i3 的服务预览即可。
- 注释、文档、提交信息用中文；代码标识符、命令、路径保持原样。

## 7. 关键常量（改之前先改方案文档）

- 聊天历史补发：最近 200 条；单条消息 ≤ 500 字符；昵称 ≤ 24 字符；WS 帧上限 8KB；最多 200 连接。
- 聊天限频：令牌桶容量 3，每 1.5 秒补 1 个。
- 在线快照广播：500ms 合并；客户端播放中每 3 秒上报一次 `presence`。
- 单连接发送缓冲 64 条（满了断开慢客户端）；服务端 ping 间隔 30s、等 pong 20s；hello 超时 10s。
- 媒体：H.264 yuv420p + AAC + `-movflags +faststart`，360p，`medium + CRF 24`（maxrate 550k、音频 96k；不要降预设）；24 分钟一集约 40~90MB 只作参考，>100MB 或 <20MB 都接受、不因大小重转，理论上限约 117MB。
- 命名：时间戳 `YYMMDDHHmmss`（`TZ=Asia/Shanghai`），只保留汉字 / 假名 / 字母 / 数字。
- 设置对话框内容列宽度：640–1800px、步进 20、默认 1200。

## 8. git

- 沿用全局 AGENTS.md：i3 仓库由智能体操作；作者固定 `koharu <kiniun-koharu@outlook.com>`；提交信息 `type(scope): 中文描述`；每个能跑通的节点提交一次。
- git 2.20.1 不支持 `git init -b main`，需 `git init` 后 `git checkout -b main`。
- `core.autocrlf` 必须为 `false`；仓库 `.gitattributes` 统一 LF。
- 提交前先看 `git status`，只 `git add` 本次相关的文件（尤其注意 `library.json` 的本地预览数据）。
- 中文提交信息不要用 cmd 的 `echo` 或 `-m "..."`（cmd 代码页 936 会写成 GBK 导致乱码，引号还会被错误拆分）；用 `write` 工具把信息写到 UTF-8 临时文件后 `git commit -F <文件>`，提交后 `git log -1` 确认一遍。
- **GitHub 远程**：`origin` = `https://github.com/haruki1953/ani-party.git`（公开仓库），本地 `main` 跟踪 `origin/main`。经用户授权，i3 可把 `main` 普通推送到 `origin`（`git push`）；`push --force`、改写已推送历史、推送其他分支 / tag 前必须先征得用户同意。速龙侧仓库独立，是否同步由自然人决定。
- **凭据**：GitHub PAT 存在 i3 的 Windows 凭据管理器（全局 `credential.helper = wincred`，旧版 GCM 在此机器不可用），`git push` 会自动认证。不要把 token 写进仓库文件、`AGENTS.md`、文档或命令历史，也不要向用户索要已保存的 token。
- **CI/CD**：`.github/workflows/release.yml` 已在 tag `v*` 上自动检查（前端 `type-check` / `test` / `build`、后端 `vet` / `test`）、构建并创建 Draft Release（`.github/workflows/` 的改动推送需要 PAT 具备 `workflow` scope）；`workflow_dispatch` 可试跑。发布包附件固定名 `aniparty-linux-amd64.tar.gz` + `SHA256SUMS`，本地 `build-release.ps1` 保留为离线备选。部署入口见 README + `docs/deploy-with-ai.md`，设计见 `docs/plan/README.md` 8.4 / 8.5。
