# AniParty

一个自托管的「一起看」网页应用：主要用于一起看动画，偶尔当歌单播放音乐 / MV。
全局单聊天室 + 实时在线列表与观看进度，点「同看」即可跳到对方进度，但不强制同步播放。

- 仅桌面端；无账户、不登录、无头像、消息只追加不删改。
- 番剧数据与媒体文件放在公开目录里，由部署在 VPS 上的 AI（opencode）直接维护；后端不提供管理接口。
- 完整设计方案（架构、数据规范、HTTP / WebSocket 协议、AI 维护流程、部署）见 [`docs/plan/README.md`](docs/plan/README.md)。
- GitHub 仓库：[`haruki1953/ani-party`](https://github.com/haruki1953/ani-party)（公开；`main` 为开发主分支）。

![Snipaste_2026-12-29_20-32-28](./assets/Snipaste_2026-12-29_20-32-28.jpg)

![Snipaste_2026-12-29_20-36-01](./assets/Snipaste_2026-12-29_20-36-01.jpg)

<p align="center">
  <img src="./assets/Snipaste_2027-01-02_13-52-41.png" alt="播放页截图" width="44%">
  <img src="./assets/Snipaste_2027-01-02_13-59-19.png" alt="设置对话框截图" width="44%">
</p>

## 功能

- **番剧库 / 播放**：播放列表卡片网格；播放页为视频 + 番剧信息 + 选集 / 曲目列表；原生 `<video>` 播放 mp4（服务端支持 Range 拖动），上一集 / 下一集，音乐 / MV 同样可播。
- **全局聊天**：所有人共用一个聊天室；消息由服务端生成 id 与时间，追加写入 `ap_data/chat.jsonl` 并持久化；新连接补发最近 200 条；支持改名、限流、多标签页顶号只读。
- **在线用户与「同看」**：显示每个人正在看什么、看到哪了（进度条 + 时间），点「同看」跳到对方进度，之后各看各的。
- **新消息提醒**：Web Audio 合成提示音、系统通知（需 HTTPS / localhost 且授权）、标签页标题未读提示；聊天室右上角可开关静音 / 通知。
- **明暗主题**：顶栏太阳 / 月亮按钮切换，默认深色，选择记在 `localStorage`。
- **纯前端设置**（顶栏齿轮）：进入播放列表是否立即播放（关闭后未点播放不加载视频，省流量）、播放内容列宽度、播完行为（暂停 / 单集循环 / 自动下一集 / 列表循环 / 随机播放）、音量（默认 50%，与播放器控制条同步并持久化）；只影响当前浏览器。
- **本地视频缓存**：Chrome / Edge 的 File System Access API，把视频下载到自选本地目录（`media/番剧目录/文件名`）；下载持续低速时会自动断线续传；播放时命中缓存直接播放本地文件，不占服务器流量。需要 HTTPS 或 localhost。
- **可选访问口令**：纯前端 `index.html` 里的 SHA-256 门帘，不是安全机制。

## 目录结构

```
ani-party/
├─ AGENTS.md                      # 项目开发约定（i3 上的智能体读这里）
├─ README.md                      # 项目简介、AI 部署入口与本地开发说明
├─ CHANGELOG.md                   # 版本变更记录
├─ .github/workflows/release.yml  # GitHub Actions：tag 构建 + Draft Release
├─ docs/
│  ├─ plan/README.md              # 完整方案
│  └─ deploy-with-ai.md           # 给 VPS 上 AI 的部署 / 更新手册
├─ scripts/build-release.ps1      # i3 本地构建 linux 发布包（离线备选）
├─ aniparty-ui-vue3/              # 前端：Vue3 + TS + Vite + pnpm + Tailwind v4 + shadcn-vue(Nova)
├─ aniparty-server-go/            # 后端：Go 单二进制（标准库 + coder/websocket）
│  ├─ ap_public_dist/             # 前端构建产物（pnpm build 输出到这里）
│  ├─ ap_public_data/library.json # 番剧 / 歌单数据
│  ├─ ap_public_file/media/       # 视频、音频、封面
│  └─ ap_data/chat.jsonl          # 聊天记录（运行时生成）
└─ aniparty-deploy-files/         # 部署到 VPS 的文件（AGENTS.md、skills、脚本、systemd）
```

## 本地开发（i3）

```cmd
:: 前端（在 aniparty-ui-vue3/ 下）
pnpm install
pnpm build          :: 构建产物输出到 ../aniparty-server-go/ap_public_dist
pnpm test           :: Vitest 单测（src/lib 纯 TS 逻辑）

:: 后端（在 aniparty-server-go/ 下，需先在同一个 cmd 会话设置代理）
set http_proxy=http://192.168.2.110:10811
set https_proxy=http://192.168.2.110:10811
go run .            :: 默认监听 :61225，本机访问 http://localhost:61225
go test ./...
```

- 只改前端时重新 `pnpm build` 即可，Go 服务实时读盘不用重启，浏览器刷新生效。
- 速龙预览：服务监听所有网卡，直接访问 `http://192.168.2.146:61225/`；想测两个用户用「普通窗口 + 无痕窗口」。
- 前端热更新开发：先在 `aniparty-server-go/` 里 `go run .`，再在 `aniparty-ui-vue3/` 里 `pnpm dev`，访问 Vite 输出的地址（已代理 `/api`、`/ws`、`/data`、`/file` 到 `127.0.0.1:61225`）。

### 环境限制

- **系统通知**与**本地视频缓存**（`showDirectoryPicker`）都要求安全上下文：HTTPS 或 `localhost`。用局域网 IP 的 HTTP 地址预览时这两项不可用（本地缓存按钮会自动隐藏）；临时测试可在 Chrome 打开 `chrome://flags/#unsafely-treat-insecure-origin-as-secure` 把地址加白并重启浏览器。

### 访问口令（可选，纯前端）

`aniparty-ui-vue3/index.html` 里有两个内联配置：`window.__AP_ACCESS_HASH__`（口令的 SHA-256，小写十六进制；留空表示不启用，填了之后访问页面需先输入口令）和 `window.__AP_ACCESS_NOTE__`（口令页底部显示的一句话，纯文本可换行；留空不显示；一般写管理员联系方式）。注意口令只是前端门帘，不是安全机制。构建发布包时可用 `-AccessHash <hash>` 与 `-AccessNote "<提示语>"` 注入。

## 在 VPS 上用 AI 部署（推荐）

VPS 上**永不构建、不装 Go / Node 等开发环境**，只从 GitHub Releases 下载预构建包。把下面这句话发给 VPS 上的 opencode（或其他 AI 助手）：

> 部署这个项目：https://github.com/haruki1953/ani-party 。请先阅读部署手册 https://github.com/haruki1953/ani-party/blob/main/docs/deploy-with-ai.md ，按里面的步骤在 VPS 上部署（VPS 上不要构建源码）。

AI 会按 [`docs/deploy-with-ai.md`](docs/deploy-with-ai.md) 做这些事：

- 下载最新正式版 `aniparty-linux-amd64.tar.gz`，用 `SHA256SUMS` 校验后解压到应用目录（默认 `/opt/aniparty`）。
- 创建数据目录（仅在不存在时创建空 `ap_public_data/library.json`），安装并启用 systemd 服务 `aniparty`，后端只监听 `127.0.0.1:61225`。
- 按需安装并配置 `ffmpeg` / `aria2` JSON-RPC（后续让 AI 添加番剧 / 跟进更新时需要）。
- 完成自检并汇报；做不了或需要 root 的项会给出命令清单。

**不负责** nginx / 域名 / HTTPS：请自己把域名反代到 `http://127.0.0.1:61225`（`/ws` 需要 WebSocket Upgrade 头，`/file/` 建议关闭代理缓冲）。已经部署过的机器，对 AI 说「更新部署这个项目」即可按同一份手册升级程序文件，不会碰数据目录。

## 手动部署（离线 / 备选）

在 i3 上执行 `scripts\build-release.ps1` 生成 `release/`，上传到 VPS 的应用目录（如 `aniparty1225/`），按 `aniparty-deploy-files/README.md` 首次部署或更新。`aniparty-server-go/ap_public_data/library.json` 可能带有本地预览用的未提交修改（如从桌面加入的原档视频），属于本地数据，**不要随代码提交**；首次部署 VPS 用空库模板即可。

## 发版（维护者）

推送 `v*` tag 后，GitHub Actions（`.github/workflows/release.yml`）会自动检查、构建 `linux/amd64` 发布包 `aniparty-linux-amd64.tar.gz`（附 `SHA256SUMS`），并创建一个 **Draft Release**（正文自动取自 `CHANGELOG.md` 对应版本小节）；在 GitHub Releases 页面检查无误后点 **Publish release**，`releases/latest` 才会更新到该版本。`workflow_dispatch` 可用于试跑（只出 artifact，不建 Release）。

打 tag 前先在 [`CHANGELOG.md`](CHANGELOG.md) 中把 `[Unreleased]` 改成新版本号与日期，并新建空的 `[Unreleased]` 小节；完整历史见该文件。
