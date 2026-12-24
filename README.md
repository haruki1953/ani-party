# AniParty 阿ni派对

一个自托管的「一起看」网页应用：主要用于一起看动画，偶尔当歌单播放音乐 / MV。
全局单聊天室 + 实时在线列表与观看进度，点「同看」即可跳到对方进度，但不强制同步播放。

- 仅桌面端；无账户、不登录、无头像、消息只追加不删改。
- 番剧数据与媒体文件放在公开目录里，由部署在 VPS 上的 AI（opencode）直接维护；后端不提供管理接口。
- 完整设计方案（架构、数据规范、HTTP / WebSocket 协议、AI 维护流程、部署）见 [`docs/plan/README.md`](docs/plan/README.md)。

## 目录结构

```
ani-party/
├─ AGENTS.md                      # 项目开发约定（i3 上的智能体读这里）
├─ docs/plan/README.md            # 完整方案
├─ scripts/build-release.ps1      # i3 上一键构建 linux 发布包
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

:: 后端（在 aniparty-server-go/ 下，需先在同一个 cmd 会话设置代理）
set http_proxy=http://192.168.2.110:10811
set https_proxy=http://192.168.2.110:10811
go run .            :: 启动后访问 http://localhost:8080
go test ./...
```

前端热更新开发：先在 `aniparty-server-go/` 里 `go run .`，再在 `aniparty-ui-vue3/` 里 `pnpm dev`，访问 Vite 输出的地址（已代理 `/api`、`/ws`、`/data`、`/file` 到 `127.0.0.1:8080`）。

### 访问口令（可选，纯前端）

`aniparty-ui-vue3/index.html` 里的 `window.__AP_ACCESS_HASH__` 为空表示不启用；填入口令的 SHA-256（小写十六进制）后，访问页面需先输入口令。注意这只是前端门帘，不是安全机制。构建发布包时可用 `-AccessHash <hash>` 注入。

## 生产部署（i3 构建 → VPS 只运行）

VPS 上**永不构建、永不装依赖**。在 i3 上执行 `scripts\build-release.ps1` 生成 `release/`，上传到 VPS 的应用目录（如 `aniparty1225/`），按 `aniparty-deploy-files/README.md` 首次部署或更新。
