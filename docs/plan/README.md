# AniParty — 完整方案

> 状态：方案定稿（2026-12-25）；M0–M5 已完成（后端、前端、部署文件、构建脚本、VPS 实测），已推送到 GitHub，并在 i3 本地用真实 1080P 视频完成预览验收；VPS 已完成首次真实批量补集（10 集）实测；当前版本 v0.1.3（2026-12-26）；GitHub Actions 发布（Draft Release）与 AI 部署手册见 8.4 / 8.5（2026-12-25 已配置）
> 仓库：https://github.com/haruki1953/ani-party
> 开发机：i3（Windows，智能体开发 / 构建）；生产：2 核 2.5G 40G 硬盘 VPS（运行 opencode 维护）

## 1. 项目概述

AniParty 是一个自托管的「一起看」网页应用：主要用于一起看动画，偶尔当歌单播放音乐 / MV。所有人共用一个全局聊天室，彼此能看到对方正在看什么、看到哪了，可以一键跳到对方进度「一起看」，但不强制同步播放。

- 仅桌面端，不做移动端适配。
- 无账户系统，不注册不登录；前端自己生成并记住用户 UUID。
- 无头像、不能回复 / 修改 / 删除消息；昵称随消息发送。
- 不设后台管理。番剧数据与媒体文件由 VPS 上的 opencode（AI）直接读写文件维护。

### 已确认的关键决策

| 问题 | 决定 |
| --- | --- |
| 字幕 | 番剧只下载硬字幕（内嵌）资源，**优先 ANi 字幕组**（用发布页 `Subtitle: HardSub` 确认），其他硬字幕组兜底；转码时丢掉字幕流（硬字幕已烧在画面里） |
| 前端布局 | 左侧番剧库 / 播放器 / 选集 / 信息（顶栏只在左侧上方），右侧上下贯通的聊天栏（含在线用户） |
| 生产构建 | VPS 上**永不构建**（不装 Go / Node 等开发环境）；后端二进制与前端 dist 由 i3 本地或 GitHub Actions 构建成 Release 发布包；VPS 部署阶段可安装 ffmpeg / aria2 等运行工具 |
| 聊天历史 | 内存保留最近 200 条，新连接补发；不做「加载更早」 |
| 访问控制 | 完全公开；前端 `index.html` 里放一个可选 SHA-256 共享口令，仅前端实现 |
| 第一期 | 最小可用版：番剧库 + 播放 + 聊天 + 在线进度 + 点击跳转 |

## 2. 总体架构

```
 浏览器（桌面端）
 ┌─────────────────────────────────────────────┐
 │  Vue3 + Vite + TS + Tailwind v4 + shadcn-vue │
 │  ├─ 番剧库 / 播放器 / 选集 / 信息              │
 │  ├─ 聊天栏 + 在线用户栏                       │
 │  └─ 前端访问口令 Gate（可选）                  │
 └───────────────┬─────────────┬───────────────┘
        HTTP     │             │  WebSocket
  静态文件/Range   │             │ 聊天、在线、进度
                 ▼             ▼
 ┌─────────────────────────────────────────────┐
 │ aniparty-server（Go 单二进制，2C2.5G VPS）    │
 │  ├─ 静态托管 ap_public_dist                  │
 │  ├─ 只读托管 ap_public_data / ap_public_file │
 │  ├─ /api/library 读取 library.json           │
 │  ├─ /ws Hub：聊天广播 + 在线状态 + 进度       │
 │  └─ chat.jsonl 追加写（ap_data/）             │
 └─────────────────────────────────────────────┘
                 ▲ 直接读写文件（不经后端 API）
 ┌─────────────────────────────────────────────┐
 │ VPS 上的 opencode（AI 维护）                 │
 │  ├─ Bangumi 查资料 / AnimeGarden 找种子       │
 │  ├─ aria2 JSON-RPC 下载到 tmp/               │
 │  ├─ ffmpeg 转 360p 硬字幕 mp4                │
 │  └─ 写 ap_public_data/library.json、放媒体文件 │
 └─────────────────────────────────────────────┘
```

核心思想：**文件即数据**。AI 直接改 JSON、放文件；后端不提供管理写接口，只负责托管与实时通信。

## 3. 目录结构

### 3.1 开发仓库（i3 / 速龙 同步，monorepo）

```
ani-party/
├─ AGENTS.md                       # 开发约定（i3 开发用）
├─ .gitignore
├─ .github/
│  └─ workflows/release.yml        # GitHub Actions：tag 自动检查 / 构建 / 创建 Draft Release
├─ scripts/
│  └─ build-release.ps1            # i3 本地一键构建发布包（离线备选）
├─ docs/
│  ├─ plan/
│  │  └─ README.md                 # 本方案
│  └─ deploy-with-ai.md            # 给 VPS 上 AI 的部署 / 更新执行手册
├─ aniparty-ui-vue3/               # 前端
├─ aniparty-server-go/             # 后端
│  ├─ main.go
│  ├─ config.go / library.go / chat.go / hub.go / protocol.go / media.go
│  ├─ *_test.go
│  ├─ go.mod / go.sum
│  ├─ ap_public_dist/              # 前端构建产物（pnpm build 输出到这里，git 忽略）
│  ├─ ap_public_data/
│  │  └─ library.json              # 番剧 / 歌单数据（入库）
│  ├─ ap_public_file/
│  │  └─ media/                    # 媒体文件（大文件不入库，只放 .gitkeep）
│  └─ ap_data/                     # 运行时数据（chat.jsonl 不入库，只放 .gitkeep）
└─ aniparty-deploy-files/          # 部署到 VPS 的文件
   ├─ README.md                    # 部署说明（首次部署 / 更新）
   ├─ about-opencode/
   │  ├─ AGENTS.md                 # VPS 上的 AI 运维约定
   │  ├─ .opencode/skills/
   │  │  ├─ add-anime/SKILL.md     # 添加一部动画
   │  │  └─ update-anime/SKILL.md  # 跟进番剧更新
   │  └─ scripts/
   │     ├─ aria2_wait.sh          # 每 10 秒轮询 aria2 直至下载结束
   │     └─ transcode_360p.sh      # ffmpeg 360p 转码封装
   ├─ server-systemd-service/
   │  └─ aniparty.service
   └─ 【让vps上的opencode自己安装本项目的提示词】.md
```

### 3.2 VPS 生产目录（示例 `aniparty1225/`，目录名可改，服务默认以自身工作目录为根）

```
aniparty1225/
├─ aniparty-server            # linux/amd64 二进制（GitHub Actions 或 i3 交叉编译）
├─ ap_public_dist/            # 前端构建产物
├─ VERSION                    # 发布版本（如 v0.1.0；GitHub Release 包自带，本地脚本构建时可能没有）
├─ ap_public_data/library.json
├─ ap_public_file/media/...
├─ ap-ai-memory/               # AI 持久记忆（preferences.md / issues.md / worklog.md；不在发布包内，更新部署不覆盖）
├─ ap_data/chat.jsonl
├─ tmp/                        # aria2 下载 & 转码临时文件（不对外托管，每集独立子目录，成功后清理）
├─ AGENTS.md                   # ← about-opencode/AGENTS.md
├─ .opencode/skills/...        # ← about-opencode/.opencode/skills/...
└─ scripts/                    # ← about-opencode/scripts/...
```

`ap_data/`、`ap-ai-memory/`、`tmp/`、`AGENTS.md`、`.opencode/`、`scripts/`、二进制本身都不经 HTTP 暴露。

## 4. 数据规范

### 4.1 番剧数据 `ap_public_data/library.json`

单个 JSON 文件，AI 写、Go 只读、前端通过 `/api/library` 获取。时间一律用 `+08:00` 时区（VPS 上执行命令时加 `TZ=Asia/Shanghai`）。

```json
{
  "version": 1,
  "updatedAt": "2026-12-24T23:50:00+08:00",
  "playlists": [
    {
      "id": "261224233649",
      "type": "anime",
      "title": "啊啊啊啊啊啊",
      "originalTitle": "ああああああ",
      "cover": "/file/media/261224233649-啊啊啊啊啊啊/cover-261224234744.jpg",
      "description": "简介……",
      "links": [
        { "label": "Bangumi", "url": "https://bgm.tv/subject/123456" },
        { "label": "AnimeGarden", "url": "https://animes.garden/" }
      ],
      "bgmId": 123456,
      "status": "airing",
      "airWeekday": 4,
      "totalEpisodes": 12,
      "items": [
        {
          "id": "261224233829",
          "title": "第1话 哈哈哈哈哈",
          "episode": 1,
          "description": "",
          "duration": 1420.5,
          "url": "/file/media/261224233649-啊啊啊啊啊啊/261224233829-第1话-哈哈哈哈哈.mp4",
          "addedAt": "2026-12-24T23:38:29+08:00",
          "sourceGroup": "ANi",
          "sourceTitle": "[ANi] ... [1080P]"
        }
      ]
    },
    {
      "id": "261225101500",
      "type": "music",
      "title": "深夜歌单",
      "cover": "/file/media/261225101500-深夜歌单/cover-261225101610.jpg",
      "description": "随便听听",
      "links": [],
      "bgmId": null,
      "status": "finished",
      "airWeekday": null,
      "totalEpisodes": null,
      "items": [
        {
          "id": "261225102000",
          "title": "夜に駆ける",
          "episode": null,
          "description": "",
          "duration": 261.0,
          "url": "/file/media/261225101500-深夜歌单/261225102000-夜に駆ける.mp4",
          "addedAt": "2026-12-25T10:20:00+08:00"
        }
      ]
    }
  ]
}
```

**字段说明**

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `version` | number | 数据格式版本，当前固定 `1` |
| `updatedAt` | string | 最后修改时间（ISO 8601） |
| `playlists[].id` | string | 与媒体目录名的时间戳前缀相同，全局唯一，用作路由 / 状态标识 |
| `playlists[].type` | string | `anime` / `music` / `mv` |
| `playlists[].title` | string | 展示标题；`originalTitle` 可选 |
| `playlists[].cover` | string | 封面相对 URL（`/file/...`） |
| `playlists[].description` | string | 简介，可为空 |
| `playlists[].links` | array | 外部链接 `{label, url}`，可为空数组 |
| `playlists[].bgmId` | number \| null | Bangumi 条目 ID，供 AI 巡查更新用 |
| `playlists[].status` | string | `airing`（连载中）/ `finished`（完结）/ `unknown`；只有 `airing` 会被更新巡查 |
| `playlists[].airWeekday` | number \| null | 放送星期，ISO 8601：`1`=周一 … `7`=周日 |
| `playlists[].totalEpisodes` | number \| null | 计划总集数 |
| `items[].id` | string | 时间戳前缀，同一播放列表内唯一 |
| `items[].title` | string | 展示用集标题 / 曲名 |
| `items[].episode` | number \| null | 集数（音乐 / MV 为 `null`） |
| `items[].description` | string | 单集简介，可为空 |
| `items[].duration` | number | 时长（秒，小数），由 ffprobe 获取 |
| `items[].url` | string | 媒体相对 URL（`/file/...`），JSON 里存原始中文，不手动 URL 编码 |
| `items[].addedAt` | string | 加入时间（ISO 8601） |
| `items[].sourceGroup` | string（可选） | 字幕组 / 发布组，如 `ANi`；用于后续更新沿用同一版本，旧数据可省略 |
| `items[].sourceTitle` | string（可选） | 原始资源标题，便于溯源，旧数据可省略 |

**写入与读取约定**

- AI 写 `library.json` 必须**原子替换**：先写同目录 `library.json.tmp`，再 `mv` 覆盖 `library.json`，避免读到半个文件。
- `items` 按集数 / 曲目顺序排列，新集追加在后。
- JSON 用 UTF-8 原文输出中文，可读性好，便于 AI 和人工直接编辑。
- 后端每次请求都读文件（可按 mtime 缓存解析结果，但不得长期驻留），`/api/library` 响应 `Cache-Control: no-cache`。
- 文件不存在或 JSON 非法时，`/api/library` 返回 HTTP 500 与 `{"error":"..."}`，并在服务日志中记录原因；前端显示错误提示。

### 4.2 媒体文件 `ap_public_file/media/`

```
media/
├─ 261224233649-啊啊啊啊啊啊/              # 目录：时间戳-番剧中文名（去标点特殊字符）
│  ├─ cover-261224234744.jpg               # 封面，尽量 ≤ 100KB
│  ├─ 261224233829-第1话-哈哈哈哈哈.mp4      # 集：时间戳-第N话-本集标题
│  └─ 261224234855-第2话-哈哈哈哈哈哈.mp4
└─ 261225101500-深夜歌单/                  # 音乐播放列表同理
   ├─ cover-261225101610.jpg
   └─ 261225102000-夜に駆ける.mp4           # 音频：时间戳-曲名（AAC，mp4/m4a 容器）
```

**命名规则**

- 时间戳统一 12 位 `YYMMDDHHmmss`，用 `TZ=Asia/Shanghai date +%y%m%d%H%M%S` 生成；同一秒冲突时等一秒再生成。
- 名称清洗：只保留汉字、假名、拉丁字母、数字，去掉空格与所有标点 / 特殊字符，长度建议 ≤ 24 字。
- 目录名：`<时间戳>-<清洗后的标题>`。
- 封面：`cover-<时间戳>.jpg`（统一 JPEG）。
- 视频：`<时间戳>-第<N>话-<清洗后的本集标题>.mp4`；没有本集标题时为 `<时间戳>-第<N>话.mp4`。
- 音频 / MV：`<时间戳>-<清洗后的曲名>.mp4`（纯音频也封装为 mp4/m4a，见 6.3 转码）。
- `playlists[].id` 和 `items[].id` 直接取对应名称开头的时间戳，不另起编号。

### 4.3 聊天记录 `ap_data/chat.jsonl`

只追加、不修改、不删除，每行一条 JSON（单行，不含换行符）：

```json
{"id":"1766660000000-0001","ts":1766660000000,"userId":"8b0c2f1e-...","name":"小明","text":"哈哈哈哈"}
```

| 字段 | 说明 |
| --- | --- |
| `id` | 服务端生成：`<Unix 毫秒>-<同毫秒内序号>`，全局唯一 |
| `ts` | 服务端收到消息的 Unix 毫秒时间戳（number） |
| `userId` | 前端传来的 UUID |
| `name` | 发送时的昵称快照（之后改名不影响旧消息） |
| `text` | 消息正文，已 trim，1 ~ 500 字符（按 Unicode 字符计） |

- 启动时读取整个文件，逐行解析，跳过损坏行（如崩溃导致的半行），内存只保留最近 200 条。
- 新消息：加锁 → 追加一行到文件 → 加入内存环形缓冲 → 广播。不逐条 `fsync`（进程崩溃不丢即可，系统页缓存足够）。
- 文件不自动截断；按目前规模一年也只有几 MB。

### 4.4 临时目录 `tmp/`

- 位于应用根目录 `aniparty1225/tmp/`，不对外托管。
- aria2 每个下载任务一个子目录，如 `tmp/<itemId>/`；转码输出也先放这里，成功放入 `media/` 后删除该子目录。
- 同一时刻只处理一集动画；任务失败留下现场供排查，但要告知用户并避免堆积。

## 5. 后端设计 `aniparty-server-go`

### 5.1 技术选型

- Go 1.26（i3 已装 go1.26.5），`go.mod` 声明 `go 1.26`。
- HTTP：标准库 `net/http`（Go 1.22+ `ServeMux` 方法路由），不引 Web 框架。
- WebSocket：仅一个第三方依赖 `github.com/coder/websocket`。
- 日志：标准库 `log/slog`，输出到 stdout（systemd 下进 journald）。
- 单包 `main`，按职责分文件，保持扁平、易读、易让 AI 改：

```
aniparty-server-go/
├─ main.go        # 入口、flag/env、路由装配、优雅退出
├─ config.go      # 运行配置（监听地址、根目录）
├─ library.go     # 读取并校验 library.json
├─ chat.go        # chat.jsonl 加载 / 追加、内存环形缓冲
├─ hub.go         # WS 连接管理、聊天广播、在线状态、进度合并广播
├─ protocol.go    # HTTP / WS 消息结构体与常量
├─ media.go       # 静态文件、Range、MIME 映射、缓存头、路径安全
└─ *_test.go      # 单元测试（httptest 为主）
```

### 5.2 运行参数

| 参数 | 环境变量 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `-addr` | `AP_ADDR` | `:61225` | 监听地址 |
| `-dir` | `AP_DIR` | `.`（当前工作目录） | 应用根目录，其下需有 `ap_public_dist`、`ap_public_data`、`ap_public_file`、`ap_data` |

- 收到 `SIGINT` / `SIGTERM` 时优雅退出：停止接收新连接，向所有 WS 发关闭帧，关闭文件。
- `http.Server` 设置 `ReadHeaderTimeout: 10s`；**不设全局 `WriteTimeout`**（WS 是长连接）。
- 启动时确保 `ap_data/` 存在并打开 `chat.jsonl`；其他目录缺失时打印警告但不阻止启动（便于本地开发）。

### 5.3 HTTP 接口

| 方法与路径 | 作用 | 说明 | 缓存头 |
| --- | --- | --- | --- |
| `GET /`、`/assets/*`、其余非 API 路径 | 前端静态文件 | 映射 `ap_public_dist/`；找不到文件时回退 `index.html`（SPA fallback）；禁止路径穿越 | `index.html` 为 `no-cache`；`/assets/` 为 `public, max-age=31536000, immutable` |
| `GET /data/{path}` | 公共数据文件 | 映射 `ap_public_data/`，只读、无目录列表、禁止 `..` | `no-cache` |
| `GET /file/{path}` | 媒体文件 | 映射 `ap_public_file/`，支持 Range（`http.ServeContent`），无目录列表、禁止 `..` | `public, max-age=86400` |
| `GET /api/library` | 获取番剧数据 | 返回 `ap_public_data/library.json` 原始内容；非法 / 缺失时 500 `{"error":"..."}` | `no-cache` |
| `GET /api/health` | 健康检查 | `{"ok":true}` | `no-cache` |
| `GET /ws` | WebSocket 升级 | 校验 `Origin`（为空或与请求 `Host` 同源才允许） | - |

要点：

- 自定义媒体 MIME 映射（不依赖系统 / 注册表）：`.mp4 → video/mp4`、`.m4a → audio/mp4`、`.mp3 → audio/mpeg`、`.webm → video/webm`、`.jpg/.jpeg → image/jpeg`、`.png → image/png`、`.webp → image/webp`、`.json → application/json; charset=utf-8`。
- 响应加 `X-Content-Type-Options: nosniff`。
- `ap_data/`、`tmp/`、二进制、`AGENTS.md`、`.opencode/`、`scripts/` 一律不可通过 HTTP 访问。
- `/file/` 未命中时返回 404，不回退 `index.html`（避免把 HTML 当视频返回）。

### 5.4 WebSocket 协议

所有帧都是 JSON 文本，统一用 `type` 字段区分。时间均为 Unix 毫秒。

#### 连接流程

1. 客户端连接 `/ws` 后 10 秒内必须发送第一条 `hello`。
2. 服务端校验 `userId`（非空，长度 ≤ 64）与 `name`（trim 后 1~24 字符，超长截断，空则给默认名 `游客`）。
3. 若该 `userId` 已有连接，关闭旧连接（close code `4001`，reason `replaced`），新连接接管。
4. 服务端回复 `welcome`（含最近历史 + 当前在线快照），随后以 500ms 合并节奏向所有人广播 `presence` 快照。

#### 客户端 → 服务端

| type | 字段 | 说明 |
| --- | --- | --- |
| `hello` | `userId`, `name` | 连接后第一条消息 |
| `rename` | `name` | 修改昵称，立即体现在在线列表，后续消息使用新昵称 |
| `chat` | `text` | 发送聊天消息 |
| `presence` | `playlistId`, `itemId`, `position`, `paused` | 上报自己的观看状态与进度 |

```json
{ "type": "hello", "userId": "8b0c2f1e-...", "name": "小明" }
{ "type": "chat", "text": "好看" }
{ "type": "presence", "playlistId": "261224233649", "itemId": "261224233829", "position": 321.4, "paused": false }
{ "type": "rename", "name": "新名字" }
```

#### 服务端 → 客户端

| type | 字段 | 说明 |
| --- | --- | --- |
| `welcome` | `serverTime`, `history`: ChatMessage[]（旧→新，最多 200 条）, `users`: PresenceUser[] | 对 `hello` 的回应 |
| `chat` | `message`: ChatMessage | 广播每条新消息（包括发送者自己） |
| `presence` | `users`: PresenceUser[] | 在线用户全量快照（有变化时合并广播） |
| `error` | `code`, `message` | 非致命错误提示，如 `rate_limited`、`invalid_message` |

```json
{
  "type": "welcome",
  "serverTime": 1766666666666,
  "history": [
    { "id": "1766660000000-0001", "ts": 1766660000000, "userId": "8b0c...", "name": "小红", "text": "开始了" }
  ],
  "users": [
    {
      "userId": "8b0c...",
      "name": "小红",
      "playlistId": "261224233649",
      "itemId": "261224233829",
      "position": 321.4,
      "paused": false,
      "updatedAt": 1766666600000
    }
  ]
}
```

```json
{ "type": "presence", "users": [ /* PresenceUser[] */ ] }
{ "type": "error", "code": "rate_limited", "message": "发言太快了，歇一下吧" }
```

#### 在线状态与进度

- 服务端维护 `map[userId]PresenceUser`，以 WS 连接存活为在线依据；连接断开立即移除并触发广播。
- `PresenceUser` 初始为 `{userId, name, playlistId: "", itemId: "", position: 0, paused: true, updatedAt: 现在}`。
- 客户端上报时机：切换曲目 / 集、播放、暂停、拖动进度（seeked 后）、播放中每 3 秒一次。
- 服务端对 `presence` 做基本校验（`position` 为非负有限数，字符串长度受限），更新 `updatedAt`；Hub 用 500ms 定时器合并变化后广播全量快照。
- 心跳：服务端每 30 秒 ping，60 秒无 pong 判定掉线；客户端不用自己发心跳。
- 不在线 / 未播放的用户照常出现在 `users` 里，只是没有观看信息。

#### 聊天与限流常量

| 常量 | 值 |
| --- | --- |
| 历史补发条数 | 200 |
| 单条消息最大长度 | 500 字符（按 Unicode 码点计） |
| 昵称最大长度 | 24 字符 |
| 聊天限频 | 每个连接令牌桶：容量 3，每 1.5 秒补 1 个（即持续约 0.67 条/秒，允许连发 3 条） |
| WS 单帧读取上限 | 8 KB |
| 最大同时连接数 | 200 |
| 单连接发送缓冲 | 64 条，慢客户端直接断开 |

### 5.5 关键实现约束

- `hub` 内用一个互斥锁保护在线表即可，广播时复制快照再发送，避免持锁做 IO。
- 每个客户端独立发送 goroutine + 带缓冲 channel，禁止并发写同一个 WS 连接。
- `chat.go` 的追加与内存缓冲在同一把锁内完成，保证内存顺序与文件顺序一致。
- `library.go` 只做「读文件 + JSON 语法校验」，不强制校验所有业务字段（前端对缺省可选字段容错）。
- 所有文件路径用 `filepath` 处理，URL 路径用 `path` / `url.PathUnescape` 处理，防止 `..` 逃逸。

## 6. 前端设计 `aniparty-ui-vue3`

### 6.1 技术栈

- Vue 3 + TypeScript + Vite + pnpm。
- Tailwind CSS v4（`@tailwindcss/vite`）+ shadcn-vue，风格 **Nova**，zinc 色系；**支持明暗主题切换**（默认深色，`<html class="dark">`，选择存 `localStorage.ap_theme`，`index.html` 内联脚本在首屏渲染前应用避免闪烁）。
- 状态管理：Pinia。图标：`@lucide/vue`（lucide 的新包名，shadcn-vue CLI 默认安装）。SHA-256：`js-sha256`（纯 JS，HTTP 非安全上下文也能用）。Toast：`vue-sonner`（需引入 `vue-sonner/style.css`，否则提示条会进入文档流把页面顶起来）。shadcn-vue 生成的组件依赖 `reka-ui` 与 `cn` 包。
- 站点名称固定为 `AniParty`。
- 不引入 vue-router：用 `?playlist=<id>&item=<id>` 查询参数 + `history.replaceState` 同步当前播放。
- **禁止引用任何外部 CDN / 在线字体 / 外链图片**，全部资源本地打包。

### 6.2 构建配置

- `vite.config.ts`：`build.outDir = '../aniparty-server-go/ap_public_dist'`，`emptyOutDir: true`；别名 `@ → src`。
- 开发代理：`/api`、`/ws`（`ws: true`）、`/data`、`/file` → `http://127.0.0.1:61225`。
- `package.json` 脚本：`dev`、`build`（`vue-tsc -b && vite build`）、`type-check`（`vue-tsc -b`）、`test`（`vitest run`）、`test:watch`（`vitest`）。
- 测试：`vitest.config.ts` 固定 `environment: 'node'`，只收集 `src/**/*.test.ts`；只测 `src/lib/` 下的纯 TS 逻辑（如 `downloadPolicy.ts`），不引入 DOM / 组件测试框架。
- `index.html` 包含明暗主题初始化脚本与访问口令配置（见 6.6）。

### 6.3 页面布局（桌面端）

```
┌───────────────────────────────────────┬──────────────────────┐
│ 顶栏（只覆盖左半侧）：AniParty [番剧库]  │ 在线 3 人            │
│        当前番剧名 刷新 主题 状态 昵称 ✎  │ ● 小明 第3话 12:34 [同看] │
├───────────────────────────────────────┤ ● 小红 第1话 05:12 [同看] │
│                                       │ ● 我   第3话 12:31      │
│           播放区 16:9（<video>）        ├──────────────────────┤
│                                       │ 聊天消息滚动区         │
│ 当前集标题                 [上一集][下一集]│ 小明 12:30                   │
├───────────────────────────────────────┤ 哈哈哈哈                     │
│ 左侧区域在「番剧库」与「播放页」间切换：    │ 小红 12:31                   │
│  · 番剧库：播放列表卡片网格（封面、标题、   │ 好看                         │
│    类型徽标、集数 / 曲目数）              │                              │
│  · 播放页（视频下方）：番剧信息（封面、简介、│                              │
│    外链按钮）+ 选集 / 曲目列表            ├──────────────────────┤
│                                       │ [输入框……        ] [发送] │
└───────────────────────────────────────┴──────────────────────┘
```

- **没有左右贯穿的顶栏**：顶栏只属于左侧主区域（显示器纵向空间宝贵）；右侧聊天栏固定宽度约 380px、**上下贯通占满整列高度**，上半是在线用户、下半是聊天室。
- 左侧主区域自适应并可滚动；左侧顶部视频区固定 16:9、黑底、原生 `<video controls>`；音乐 / MV 同样用 `<video>` 播放（`type` 为 `music` 时封面作 poster）。番剧库不放页面标题 / 副标题，直接显示卡片网格。
- 聊天输入区是无边框的整块底色区域：去掉输入框的边框 / 圆角 / 内层背景 / focus ring，直接在这块底色上打字；点击该区域任意空白处聚焦输入框；右侧是一个始终显示的透明发送图标按钮；与消息列表之间保留一条细分隔线。不放常驻快捷键提示小字（快捷键写在 placeholder 里）；字数接近上限时才在输入框上方浮出计数。
- 顶栏（只覆盖左侧主区域）内容：品牌、番剧库、当前番剧名；靠右依次为连接状态徽标、刷新番剧数据、设置（打开纯前端设置对话框）、明暗主题切换、昵称（点击改名）。
- 选集列表：显示「第N话 标题 / 时长」，当前项高亮，点击切集。
- 信息区：标题、原标题、简介、`links` 渲染为外链按钮（新标签打开）。
- 番剧库卡片：封面、标题、类型徽标（动画 / 音乐 / MV）、集数或曲目数。
- 不做移动端适配。

### 6.4 前端模块划分

```
aniparty-ui-vue3/
├─ index.html                 # 明暗主题初始化脚本、访问口令 hash 配置
├─ vite.config.ts / components.json / tsconfig.json / package.json
└─ src/
   ├─ main.ts / App.vue / MainApp.vue / style.css
   ├─ types.ts                # 与 library.json / WS 协议对应的 TS 类型
   ├─ lib/                    # utils(cn)、format.ts、identity.ts、theme.ts（明暗主题）、notify.ts（提示音/桌面通知/未读标题）
   ├─ stores/                 # user.ts、library.ts、chat.ts（chat 与 presence）、player.ts、settings.ts（纯前端设置）、cache.ts（本地视频缓存）
   ├─ composables/            # useSocket.ts（连接 / 重连 / 消息分发）
   ├─ components/
   │  ├─ ui/                  # shadcn-vue 生成组件
   │  ├─ AppHeader.vue、LibraryGrid.vue、PlayerArea.vue、
   │  ├─ EpisodeList.vue、PlaylistInfo.vue、ChatPanel.vue、
   │  ├─ OnlineUsers.vue、AccessGate.vue、NicknameDialog.vue、SettingsDialog.vue
```

### 6.5 交互行为

**用户身份**

- 首次打开生成 UUID v4：优先 `crypto.randomUUID()`，不可用（HTTP 非安全上下文）时用 `crypto.getRandomValues` 手写 v4 生成。
- 存 `localStorage.ap_user_id`、`localStorage.ap_user_name`。
- 首次访问弹出昵称对话框（默认 `游客` + 4 位随机数字，可直接确认或修改）；之后可在顶栏改昵称，发送 `rename`。

**播放器**

- 选播放列表 / 选曲目 → 记录当前选择、更新 URL 查询参数、上报 `presence`；是否加载视频由「播放意图」决定：
  - 进入播放列表是否立即播放取决于设置 `autoplayOnEnter`（默认开）；关闭后只显示封面 + 播放按钮，**未点播放前不设置 `<video src>`、不加载任何视频数据**，避免浪费流量。从 URL 恢复页面同样不自动播放、不预加载。
  - 点击封面上的播放按钮、选集、上一集 / 下一集、同看、自动连播等都有明确播放意图，才解析视频源并加载播放。
  - 解析视频源时先看本地缓存（见下文「视频本地缓存」），命中则使用本地文件 blob URL，否则使用服务器 URL。
- 播放中每 3 秒、以及 play / pause / seeked 时上报 `presence`。
- `ended` 时按设置 `endAction` 处理（只影响自己的播放器）：`pause` 暂停 / `repeat-one` 单集循环 / `next` 自动下一集（列表播完暂停，默认）/ `loop-list` 列表循环 / `shuffle` 列表内随机播放。
- 记住上次播放位置为可选功能，不进第一期。

**设置（`src/stores/settings.ts`，纯前端，存 `localStorage.ap_settings`）**

- 顶栏设置按钮打开 `SettingsDialog.vue`，修改立即生效并自动保存；全部只影响当前浏览器 / 当前用户，不涉及后端。
- `autoplayOnEnter`：进入播放列表后是否立即播放（关闭后不预加载视频）。
- `contentMaxWidth`：左侧播放页内容列最大宽度（640–1800px，步进 20，默认 1200），应用在播放页容器上；屏幕左右宽 / 上下窄时调小它，视频高度随之变小即可完整显示。
- `endAction`：播放完毕后的行为（见播放器）。
- `volume`：播放音量百分比（0–100，默认 50，步进 5）；与播放器原生控制条双向同步（原生 adjustment 写回设置，临时静音不持久化），切集 / 刷新后保持。
- 设置对话框底部有「恢复默认」。

**视频本地缓存（`src/stores/cache.ts`，本质是下载到用户自选目录）**

- 使用 Chrome / Edge 的 File System Access API：`window.showDirectoryPicker({ id: 'aniparty-cache', mode: 'readwrite' })` 选择本地目录；需要安全上下文（HTTPS 或 localhost），不支持的浏览器 / 访问方式下隐藏下载按钮，并在设置里说明原因。
- 选中的目录句柄存 IndexedDB（库 `aniparty-cache`，key `dir-handle`），下次打开自动恢复；权限为 `prompt` 时在设置里点「授权访问目录」重新申请。
- 目录内文件结构镜像服务器路径：`<所选目录>/media/<番剧目录>/<视频文件名>`，用户可直接在资源管理器里查看或手动删除。扫描 `media/` 重建已缓存索引（不依赖本地清单文件）。
- 入口：`EpisodeList` 每集右侧的下载图标（下载单集，显示进度百分比 / 已缓存对勾）、选集标题栏的下载图标（顺序缓存整个列表尚未缓存的视频）；同一时刻只跑一个下载任务。
- 下载：`fetch(item.url)` 流式读取并顺序写入 `fileHandle.createWritable()`（重连时不关闭写流）。低速重连由纯逻辑模块 `src/lib/downloadPolicy.ts` 判定：每秒采样，滑动窗口 10s < 100KB/s、20s < 200KB/s、30s < 300KB/s（封顶）且低于本次峰值 40% 时，abort 当前请求并用 `Range: bytes=<已下载>-` 续传到同一写流；`classifyResumeResponse` 分类续传响应——`206` 校验起点并按需解析总大小、`416` 且已收全或总大小未知视为完成、`200`（服务器 / 反代不支持 Range）截断后从头覆盖并停止重连。重连前先等待：普通重连等 10 秒，连续无提速时等待时长按 20s、30s、40s、50s 递增（某次重连提速后计数清零、回到 10 秒），等待期间暂停速度采样并在选集进度处显示「等待重连 Ns」倒计时；重连后观察 10 秒，连续 5 次无提速或到 10 次上限即停止重连按单流下完；连接没收全提前结束也会续传，最终失败时 abort 写流并清理残留文件。实测参考：在经 Cloudflare 代理的线路上，低速重连通常在第 3 次（等待 10s + 20s + 30s 后）恢复到约 1MB/s，续传文件 SHA256 与源一致；阈值、等待基数与止损次数集中在 `downloadPolicy.ts` 顶部常量。
- 索引扫描：`scanDirectory()` 跳过并清理 0 字节文件与 Chrome 的 `.crswap` 临时文件（遍历结束后统一删除），避免下载中途关闭浏览器后残留文件被误判为已缓存。
- 播放：`resolvePlaybackSource(url)` 若命中缓存则 `getFile()` → `URL.createObjectURL(file)`，否则服务器 URL；切换视频源后释放上一个 blob URL；本地文件不可用（含 0 字节）时自动从索引移除并回退服务器。播放器副标题在本地播放时显示「本地缓存」小标。
- 设置对话框缓存区显示当前目录、授权状态、已缓存数量与总大小，可换目录 / 重新扫描。

**在线用户与「同看」**

- `OnlineUsers` 从 `presence.users` 渲染：每个条目分上下两排——上排「头像 | 昵称与在看内容（番剧名 · 第几话） | 同看按钮」，下排「播放状态（播放中 / 已暂停） | 进度条 | 进度时间」，进度条占满整行不被头像和同看按钮挤压；在线无观看时显示「在线，未观看」。
- 每个其他用户右侧有「同看」按钮：
  - 目标列表 / 集与本地不同 → 切换过去；若目标 `paused` 则不自动播放，否则自动播放。
  - 元数据加载完成后 `currentTime = 目标 position`（若超出时长则夹取到有效范围）。
  - 提示 toast「已跳转到 小明 的进度」；之后各看各的，不持续跟随。
  - 目标已不存在于 library → 提示「该内容已下线」。
- 自己条目高亮「我」，不显示「同看」按钮。

**聊天**

- 消息项：昵称（按 `userId` 哈希取一个固定的色相，明暗主题下自动调整明度）、`HH:mm` 时间、正文（`whitespace-pre-wrap break-words`，只支持纯文本，**禁止 `v-html`**）。
- 新消息到达时若滚动条接近底部则自动滚到底；否则显示「有新消息 ↓」按钮。
- 输入框：自动增高的 textarea，Enter 发送、Shift+Enter 换行；按 Unicode 字符计 500 上限（接近上限时才在输入框上方浮出计数）；离线或空内容时禁用发送。
- 自己的消息用不同底色区分。

**新消息提醒（`src/lib/notify.ts`）**

- **提示音**：收到别人的新聊天消息时用 Web Audio 实时合成两声柔和的短音（E6 → A6，不需要音频文件）；首次点击 / 按键时解锁 AudioContext；短时间多条消息只响一次。聊天室标题栏有静音开关（存 `localStorage.ap_sound`）。
- **系统通知**：页面不可见（切到别的标签页 / 最小化）或窗口未聚焦时，若浏览器已授予 Notification 权限且用户开启桌面通知，弹出 `new Notification(...)`（标题为「昵称 在聊天室发言」，正文为消息内容，点击回到页面）。聊天室标题栏有铃铛开关，首次点击时调用 `Notification.requestPermission()`（需要安全上下文：HTTPS 或 localhost，纯 HTTP 的局域网 IP 下浏览器不支持）；偏好存 `localStorage.ap_notify`。
- **标题未读提示**：未在浏览期间收到消息时，`document.title` 变为 `(N) 新消息 · AniParty`；回到页面（`focus` / `visibilitychange`）后清除未读并恢复为 `AniParty`。
- 自己发的消息（服务端广播回来的）不触发提示音 / 通知 / 未读。

**明暗主题**

- 默认深色；顶栏（以及访问口令页右上角）的太阳 / 月亮按钮切换；切换时同步 `html.dark`、`color-scheme`，选择存 `localStorage.ap_theme`。
- `index.html` 内联脚本在首屏渲染前读取并应用主题，避免闪烁；所有颜色走 shadcn-vue 的 CSS 变量。

**WebSocket 与重连**

- 地址：`(location.protocol === 'https:' ? 'wss' : 'ws') + '://' + location.host + '/ws'`。
- 打开后发 `hello`；`welcome` 到达后重置聊天与在线列表为服务端快照。
- 断开后指数退避重连（1s → 2s → 4s → 8s，上限 10s，带随机抖动），顶栏显示「已断开，正在重连…」；重连成功后重新 `hello`。
- 同一 `userId` 在另一个标签页连接会把旧连接顶掉（服务端 close code `4001`）；旧标签页收到 `4001` 后**不重连**，顶栏显示「已在其他标签页打开」，只读不可发言，避免两个标签页互相顶号。
- 发送的聊天消息不做本地乐观插入，等服务端广播回来（保证顺序与 id 一致）。

**番剧库加载**

- 挂载时 `fetch('/api/library')`，加载失败显示错误 + 重试按钮；顶栏提供手动刷新按钮。

### 6.6 前端访问口令（可选，纯前端）

`aniparty-ui-vue3/index.html` 的 `<head>` 中放一段内联脚本，构建后原样保留在 `ap_public_dist/index.html`：

```html
<!-- 共享访问口令的 SHA-256（小写十六进制）。留空 "" 表示不启用访问口令。 -->
<script>
  window.__AP_ACCESS_HASH__ = "";
</script>
<!-- 访问口令页底部显示的一句话（纯文本，可换行；留空则不显示）。一般写管理员联系方式。 -->
<script>
  window.__AP_ACCESS_NOTE__ = "";
</script>
```

- `AccessGate.vue`：当 hash 非空且 `localStorage.ap_access_ok !== hash` 时，只渲染口令输入页（不挂载主界面、不建立 WS、不加载数据）；卡片底部在 `__AP_ACCESS_NOTE__` 非空时显示这句话（纯文本插值，不解析 HTML，支持换行）。
- 输入口令 → `js-sha256` 计算小写十六进制 → 与配置值比较（不区分大小写）→ 一致则写入 `localStorage.ap_access_ok = hash` 并进入应用；不一致提示错误。
- 修改或取消：改 `ap_public_dist/index.html` 里的值即可（清空即关闭）；hash 变化后旧的 `ap_access_ok` 自动失效。
- 注意：**直接改 VPS 上的 `ap_public_dist/index.html` 会在下次前端部署时被覆盖**。长期做法是在 i3 上修改 `aniparty-ui-vue3/index.html` 并提交（GitHub Actions 构建会使用提交的值），或构建发布包时用 `build-release.ps1 -AccessHash <hash>` 注入口令、用 `-AccessNote "<纯文本提示语>"` 注入底部提示语（脚本用 JSON 转义成合法 JS 字符串，可含引号 / 换行）。
- 明确取舍：这只是挡住随手访问的访客，**不是真正的安全机制**，知道接口地址的人可直接访问 `/api`、`/ws`、`/file`。不涉及后端。

## 7. AI 维护流程（VPS 生产）

### 7.1 VPS 环境与硬规则

- 假定已有：`opencode`、`aria2c`（已配置开机自启与 JSON-RPC）、`ffmpeg`、`ffprobe`、`curl`、`bash` 及常规 coreutils。
- **永远不执行构建、不安装依赖**：不许 `go`、`node`、`pnpm`、`pip`、`apt`、编译等；缺工具就告诉用户。首次部署与更新部署不属于日常维护，按 8.5（`docs/deploy-with-ai.md`）单独执行，不套用本节的安装限制。
- 只允许写：`ap_public_data/library.json`、`ap_public_file/media/`、`tmp/`、`ap-ai-memory/`。不碰 `ap_data/`（聊天记录）、`aniparty-server`、`ap_public_dist/`、systemd 配置。
- 需要改代码 / 改前端 / 改服务配置 → 停下来告诉用户（由 i3 修改并推送新 tag、用户 Publish 新 Release 后按 8.5 更新部署）。
- 所有时间相关命令加 `TZ=Asia/Shanghai`。
- 同一时刻只处理一集动画（顺序执行：下载完 → 转码完 → 放好 → 清理，再下一集）。
- **批次容错**：整批更新时单集意外问题（无硬字幕资源、种子拿不到、下载 / 转码失败、校验不过）跳过并记录到 `ap-ai-memory/issues.md`，继续后续集，整批结束统一汇报；系统性问题（aria2 RPC 多次重试仍不可用、磁盘满、工具缺失）立即停止整批并汇报。
- **每集独立状态目录** `tmp/<ITEM_TS>/`：保存 `meta.env`（可 `source` 的环境变量）、`gid`、`source.torrent` 等，出问题可追溯、避免重复输入；成功后删除并清理 aria2 记录。
- **持久记忆** `ap-ai-memory/`：`preferences.md`（用户偏好与长期约定）、`issues.md`（意外问题）、`worklog.md`（工作记录）；任务前先读、结束后按 `Asia/Shanghai` 日期追加（只追加不改写旧内容，不写密钥 / 聊天内容）；该目录不在发布包里，更新部署不会覆盖。

### 7.2 aria2 下载

- RPC 地址：`http://127.0.0.1:6800/jsonrpc`；secret 从 aria2 配置（`rpc-secret`）读取，写进 JSON-RPC 的 `token:<secret>`。aria2 配置开启 `rpc-allow-origin-all=true`（返回 `Access-Control-Allow-Origin: *`），方便用户经 SSH 端口映射在本地浏览器用 AriaNg 等工具跨域查看；仍保持 `rpc-listen-all=false` 只听本机，不开放 6800 到公网。
- **优先 `.torrent` + `aria2.addTorrent`，不要默认用磁力链接**：实测磁力链接在本机 aria2 上会长时间停在 `0.0MB/0.0MB`；从 AnimeGarden 资源的 `href` 发布页获取 `.torrent` 直链（常见 `https://dl.dmhy.org/YYYY/MM/DD/<btih小写hex>.torrent`），带 UA 与 Referer 下载并校验是 BitTorrent（bencode）文件后，base64 传给 `aria2.addTorrent` 即可正常下载。磁力仅作为 `.torrent` 确实拿不到、且告知用户后的最后兜底；磁力添加后 3 分钟仍 `0.0MB` 立即清理并改用 `.torrent`。
- **关键坑**：aria2 下载 BT 完成后默认继续做种，`tellStatus` 会长期是 `active` 而不是 `complete`。添加任务时必须在 options 里显式关闭做种（`seed-time=0`，再带 `seed-ratio=0.0` 更稳），并在结束后清理任务记录：

```jsonc
// method: aria2.addTorrent（params[1] 为 .torrent 文件的单行 base64）
{
  "jsonrpc": "2.0", "id": "ap-add", "method": "aria2.addTorrent",
  "params": [
    "token:<secret>",
    "<base64>",
    [],
    {
      "dir": "/path/to/aniparty1225/tmp/<itemId>",
      "seed-time": "0",
      "seed-ratio": "0.0"
    }
  ]
}
```

- `scripts/aria2_wait.sh <gid> [间隔秒=10]`：循环调用 `aria2.tellStatus`（字段 `gid,status,completedLength,totalLength,files,followedBy,errorMessage`），每 10 秒打印一次进度；`followedBy` 非空时切换到后续 gid 继续等；`complete` 退出码 0，`error`/`removed` 退出码 1。支持 `ARIA2_WAIT_TIMEOUT` 环境变量限制等待秒数（磁力兜底时设 `180`，BT 单集用 `3600`）。**脚本保持现状不改**，停滞判断由 AI 结合 `tellStatus` 完成：
  - 慢种不等于死种：BT 速度波动大（快的 1 分钟，慢的十几分钟），进度持续增长就继续等；超过 1 小时且离完成很远，或进度长时间不增长时才干预（换源 / 跳过）。
  - 退出码非 0 时用 `tellStatus` 区分：任务 `error`/`removed` → 跳过并记录；超时但仍 `active` 且有进度 → 记录进度后再等一轮；RPC 请求失败 → 重试几次仍不可用按系统性故障停止整批。
- 结束后：`aria2.remove(gid)`（若仍 active）→ `aria2.removeDownloadResult(gid)`。
- 优先选单集种子；遇到整季合集时用 `aria2.addTorrent` 带 `"pause":"true"` 添加，再用 `select-file` 只下载需要的集后 `unpause`，避免浪费磁盘和流量。
- 封面不用 aria2，用 `curl -L --fail -o` 下载后压缩。

### 7.3 选片规则（ANi 优先 + 硬字幕）

- 用户长期看 ANi 字幕组的版本：**硬字幕优先选 `[ANi]`**（常见 Baha WEB-DL、1080P、繁体中文 CHT、AVC + AAC、MP4 单集种子）。ANi 标题通常不含 `内嵌` / `硬字幕`，不能按标题关键词直接排除；必须打开其 `href` 发布页，确认简介里有 `Subtitle: HardSub` 才算硬字幕。
- **逐集确认**：同一字幕组、同一番组上一集是硬字幕不能推断这一集也是，每集都要打开对应 `href` 确认。同一集有普通版、V2 等多个版本时逐个看发布页，选确认有 `Subtitle: HardSub` 的版本（实例：第 4 话普通版无 `Subtitle: HardSub`，V2 版有），并在 `sourceTitle` 保留版本信息。
- 只有 ANi 没有该集资源、发布页无法确认硬字幕、或用户另有要求时，才改用其他硬字幕组，并在汇报里说明。其他组资源标题通常含 `内嵌`、`硬字幕`、`简体内嵌`、`简日内嵌`、`简繁内嵌`、`繁体内嵌` 等字样。
- **注意区分**：`内封` / `外挂` / `软字幕` / `RAW` / `生肉` / `无字幕` 都是软字幕或无字幕，不要选。
- 同一番组后续补集优先沿用已有 `items[].sourceGroup`（尤其 ANi），保持字幕与版本一致。
- 优先级：单集种子 > 合集；1080p 优先；做种人数多、发布组稳定、体积合理的优先。
- 如果实在找不到硬字幕资源：不要擅自下软字幕，先告诉用户情况并询问处理方式。

### 7.4 转码（360p 硬字幕 mp4）

`scripts/transcode_360p.sh <输入> <输出.mp4>` 的基准参数：

```sh
ffmpeg -y -i "$IN" \
  -map 0:v:0 -map 0:a:0? -sn -dn \
  -vf "scale=-2:360:flags=bicubic" \
  -c:v libx264 -preset medium -crf 24 -maxrate 550k -bufsize 1100k -pix_fmt yuv420p \
  -c:a aac -b:a 96k -ac 2 \
  -movflags +faststart \
  "$OUT"
```

- `-sn` 丢弃字幕流（硬字幕已经在画面里）；`-map 0:a:0?` 表示无音轨也不报错。
- 大小只做参考：24 分钟一集约 40 ~ 90 MB（`medium + CRF 24` 实测约 65MB），**>100MB 或 <20MB 都接受，不因大小重新转码**；理论最大约 117MB（视频 maxrate 550k + 音频 96k，24 分钟 + 封装）。只有技术校验不过（时长 / 分辨率 / 编码 / 音轨）才重转。
- **不要降预设**：2 核 VPS 实测 `veryfast` 并不比 `medium` 快（单集都约 11 分钟），统一用 `medium`；单集转码稳定在 11~13 分钟属正常，转码是最大瓶颈（比下载慢得多）。
- 用 `ffprobe` 校验输出：时长与源一致（误差 < 1 秒）、分辨率高 360、编码 h264 + aac、有音轨（源有音轨时）。
- 纯音乐 / 音频：`ffmpeg -y -i "$IN" -vn -c:a aac -b:a 128k -ac 2 -movflags +faststart "$OUT.mp4"`。

### 7.5 封面

```sh
curl -L --fail -o tmp/cover_src.jpg "<图片URL>"
ffmpeg -y -i tmp/cover_src.jpg -vf "scale=320:-2" -q:v 6 "cover-<时间戳>.jpg"
```

- 检查产物大小；> 100KB 就调高 `-q:v`（如 8）或缩小尺寸。
- 可优先用 Bangumi 的 `images.large` / `images.common`。

### 7.6 工作流一：添加动画（skill `add-anime`）

1. 从用户话语中确定动画名称（或 Bangumi 链接 / ID）。
2. **查 Bangumi**（`api.bgm.tv`，请求带 `User-Agent`）：搜索条目（type=2 动画），取 `id`、中文名 / 原名、简介、封面、放送日期、集数、放送星期等，写入 `links`（Bangumi 条目页）。具体接口字段以实际返回为准。`total_episodes` 不能盲信，要与 `eps`、分集列表、infobox 的「话数」交叉核对（实例：`total_episodes=16` 但其余都是 12，按 12 记），冲突时在汇报里说明；放送日期与资源发布时间分开看，已放送但暂无资源时 `status` 保持 `airing`。
3. **查 AnimeGarden**（`animes.garden`）搜索资源（不要用 `keywords=内嵌` 过滤掉 ANi），按 7.3 先找 `[ANi]` 并**逐集**用对应 `href` 确认 `Subtitle: HardSub`（同集多版本如普通版 / V2 逐个确认，选确认有硬字幕的版本；上一集是硬字幕不能推断本集），不够再选其他硬字幕组，选定要下载的集与种子。
4. 生成命名：当前时间戳、清洗后的标题；在 `ap_public_file/media/` 下确定目录名 `<时间戳>-<标题>`；创建每集独立状态目录 `tmp/<ITEM_TS>/`，写 `meta.env`（`ITEM_TS`、`EP`、`HREF`、`TORRENT_URL`、`SOURCE_GROUP`、`SOURCE_TITLE` 等），后续每个新 shell 先 `source` 它。
5. 从发布页获取 `.torrent` 直链，带 UA / Referer 下载并校验后通过 `aria2.addTorrent` 下载到 `tmp/<itemId>/`（options 带 `seed-time=0`、`seed-ratio=0.0`），gid 写入 `gid` 与 `meta.env`，用 `ARIA2_WAIT_TIMEOUT=3600 bash scripts/aria2_wait.sh <gid>` 等待完成，清理 aria2 任务记录。慢种不等于死种（见 7.2）。用户可能指定先做最新集再补其他集。
6. 确认下载文件（单集种子可能含多个文件，挑出正片文件），用 `scripts/transcode_360p.sh` 转 360p 到 `tmp/`（默认 `medium + CRF 24`），`ffprobe` 校验并取时长。
7. `curl` 下载封面 → 压缩 → 命名 `cover-<时间戳>.jpg` 放入该番剧目录。
8. 把成片按规则重命名放入番剧目录（先确认目标文件不存在，先放入临时名再 `mv` 到最终名，避免暴露半成品）。
9. 原子更新 `library.json`（临时文件 + `mv`）：不存在则新建 playlist（含 `bgmId`、`status`、`airWeekday`、`totalEpisodes` 等），存在则追加 item（同一 playlist 内不允许重复 `episode`），并在 item 中尽量记录可选 `sourceGroup` / `sourceTitle`。
10. 固定校验：成片高 360 / `h264` + `aac` / 有音轨 / 时长误差 < 1 秒、JSON 合法且无重复集、`/api/library` 返回正确、HEAD 返回 200；成功后删除 `tmp/<itemId>/`（含 `meta.env`、`gid`、`source.torrent`）；失败残留保留到汇报并列出路径。
11. 最后用中文向用户汇报（番剧、集数、字幕组 / 资源标题 / 大小、成片大小与时长、存放路径、跳过 / 失败尝试与原因），并把要点追加到 `ap-ai-memory/`（见 7.1）。

### 7.7 工作流二：跟进番剧更新（skill `update-anime`）

1. 读 `library.json`，筛选 `status == "airing"` 的 playlist；同时读 `ap-ai-memory/` 里与本番组 / 用户偏好相关的记录。
2. 为减少无效请求：默认只查 `airWeekday` 等于今天或昨天（或为 null）的条目；用户明确说「全部检查」时查全部 `airing`。
3. 对每个候选：查 Bangumi 最新集数 / 是否完结（`total_episodes` 与 `eps`、分集列表、infobox 交叉核对；放送日期 ≠ 资源发布时间）；用 AnimeGarden 搜索新集资源（同样 ANi 优先，**逐集**用对应 `href` 确认 `Subtitle: HardSub`，同集多版本如 V2 逐个确认；沿用已有 `items[].sourceGroup`）；与 `items[].episode` 比较。
4. 有新集 → 按 7.6 的第 4~11 步（单集、顺序；用户可指定先做最新集再补其他集）下载转码并追加到 `library.json`，item 尽量带 `sourceGroup` / `sourceTitle`。**批次容错**：单集问题（无硬字幕资源、种子拿不到、失败、校验不过）跳过并记入 `ap-ai-memory/issues.md`，继续后续集，不中断整批；系统性问题（RPC 多次重试不可用、磁盘满、工具缺失）立即停止整批并汇报。
5. 若 Bangumi 明确已完结或（交叉核对后的）总集数已满 → 把 `status` 改为 `finished`；仅过了放送日但暂无资源时保持 `airing`，记录「已放送暂无资源」。
6. 工作记录追加到 `ap-ai-memory/worklog.md`，汇总汇报：哪些番有新集并已处理（含字幕组 / 资源大小 / 成片大小与时长 / 耗时）、哪些没有、哪些已标记完结、跳过与失败项及原因（含残留 `tmp/<ITEM_TS>/` 路径）、Bangumi 字段冲突等异常。

### 7.8 脚本与 SKILL 文件

- `about-opencode/scripts/aria2_wait.sh`：见 7.2，仅依赖 `bash`、`curl`、常见文本处理工具（不依赖 jq；用简单 grep/sed 解析即可，若 VPS 有 jq 可优先使用但需探测）。**保持现状不改**：不改轮询 / 解析逻辑，超时与停滞判断由 AI 用 `ARIA2_WAIT_TIMEOUT` + `tellStatus` 完成，降低脚本出错风险。
- `about-opencode/scripts/transcode_360p.sh`：见 7.4，参数 `输入 输出 [crf=24]`，默认 `medium + CRF 24`（不再推荐 `veryfast`），内部校验输入存在，结束后用 `ffprobe` 打印输出信息。
- `about-opencode/.opencode/skills/add-anime/SKILL.md`、`update-anime/SKILL.md`：写清楚触发条件、步骤、上述常量与命令模板、`/path/to/aniparty1225` 的相对路径约定（以 skill 所在应用根目录为准）、每集 `tmp/<ITEM_TS>/` 状态文件（`meta.env` / `gid` / `source.torrent`）、逐集校验、批次容错（跳过并记录 vs 系统性停止）、`ap-ai-memory/` 读写约定与出错处理。

## 8. 部署

### 8.1 本地构建发布包（离线备选）

`scripts/build-release.ps1`（推荐方式见 8.4 的 GitHub Actions）：

1. 前端：`pnpm install`（按需）→ `pnpm build`，产物输出到 `aniparty-server-go/ap_public_dist`。
2. 后端（cmd / PowerShell）：
   ```cmd
   set CGO_ENABLED=0
   set GOOS=linux
   set GOARCH=amd64
   go build -trimpath -ldflags "-s -w" -o aniparty-server .
   ```
   > i3 上跑 go 命令前需在同一个命令行会话设置代理（全局 AGENTS.md）：
   > `set http_proxy=http://192.168.2.110:10811` 和 `set https_proxy=http://192.168.2.110:10811`。
3. 组装 `release/`（只含程序文件，**不含任何数据目录**）：
   ```
   release/
   ├─ aniparty-server
   ├─ ap_public_dist/            # 可选按 -AccessHash / -AccessNote 注入 index.html
   ├─ AGENTS.md                  # ← about-opencode/AGENTS.md
   ├─ .opencode/                 # ← about-opencode/.opencode/
   └─ scripts/                   # ← about-opencode/scripts/
   ```
4. 用户把 `release/` 内容上传到 VPS 的 `aniparty1225/`（如 `scp` / `rsync`，不覆盖 `ap_public_data`、`ap_public_file`、`ap_data`、`tmp`）。

### 8.2 首次部署（人工上传 / 离线方式）

> 推荐用 8.5 的 AI 自动部署；本节保留人工上传方式。`aniparty-deploy-files/README.md` 写清步骤（或直接用「让 VPS 上的 opencode 按提示词安装」）：

1. 上传 release 内容到 `aniparty1225/`，`chmod +x aniparty-server`。
2. 创建数据目录：
   ```
   ap_public_data/  ap_public_file/media/  ap_data/  tmp/
   ```
   首次创建空播放列表的 `ap_public_data/library.json`（不要直接复制仓库里可能带本地预览数据的 `library.json`）。
3. 复制 `server-systemd-service/aniparty.service` 到 `/etc/systemd/system/`，按实际用户名 / 路径修改后：
   ```
   systemctl daemon-reload
   systemctl enable --now aniparty
   ```
4. 验证：`curl http://127.0.0.1:61225/api/health` 返回 `{"ok":true}`；对外通过 nginx / Caddy 等反代到 `127.0.0.1:61225`。

`aniparty.service` 示例（用户按实际填写，opencode 与 aniparty 服务建议用同一个 Linux 用户，避免 AI 写数据时的权限问题；下面的示例只监听本机，用反代对外）：

```ini
[Unit]
Description=AniParty server
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=root
Group=root
WorkingDirectory=/opt/aniparty
Environment=AP_ADDR=127.0.0.1:61225
ExecStart=/opt/aniparty/aniparty-server
Restart=always
RestartSec=3
NoNewPrivileges=true

[Install]
WantedBy=multi-user.target
```

- 端口默认 61225；对外建议套 nginx / Caddy 反代（`/ws` 需要 WebSocket Upgrade 头，`/file/` 建议关闭代理缓冲并保留 Range）。若要让后端直接公网监听，把 `AP_ADDR` 改为 `:61225` 并在防火墙 / 云安全组放行（不推荐）。
- 更新部署：用新发布包覆盖程序文件（`aniparty-server`、`ap_public_dist/`、`AGENTS.md`、`.opencode/`、`scripts/`、`VERSION`）→ `systemctl restart aniparty`（AI 可执行重启，不涉及构建）。

### 8.3 让 VPS 上的 opencode 自己安装（人工上传本地包方式）

`【让vps上的opencode自己安装本项目的提示词】.md` 内容要点（以用户口吻给 VPS 上的 AI）：

- 说明这是 AniParty 项目，文件已上传到 `<目录>`，要求它阅读 `AGENTS.md` 与 `.opencode/skills/`。
- 要求：检查文件齐全与可执行权限；创建缺失的数据目录；初始化空 `library.json`（若不存在）；用 `AP_ADDR=127.0.0.1:61225` 安装 / 启用 systemd 服务；启动后 `curl /api/health` 验证，并提示用户自行用 nginx / Caddy 反代（不开放 61225 到公网）。
- 约束：不执行任何源码构建；缺少 `ffmpeg` / `aria2` 时按 `docs/deploy-with-ai.md` 第 5 节安装配置（提示词里给出链接）；不改动已有数据与聊天记录；不打印 `rpc-secret`；遇到缺权限 / 做不了的事就告诉用户。

### 8.4 GitHub 与 CI/CD（已配置）

- 源码托管在 GitHub 公开仓库 `haruki1953/ani-party`，i3 上的智能体经授权把 `main` 推送到 `origin`；VPS 不参与 git 操作。
- Workflow：`.github/workflows/release.yml`。改动 `.github/workflows/` 的推送需要 PAT 具备 `workflow` scope。
- 触发与行为：
  - `push` tag `v*`（如 `v0.1.0`；带连字符的如 `v0.2.0-beta.1` 自动标 prerelease）→ 检查、构建、打包，并用 `GITHUB_TOKEN` + `gh release create --draft --notes-file` 创建 **Draft Release**（附件 `aniparty-linux-amd64.tar.gz`、`SHA256SUMS`，标题 `AniParty <tag>`；正文从 `CHANGELOG.md` 提取当前 tag 的 `## [tag]` 小节，末尾附 CHANGELOG 链接；缺少该小节或内容为空时 release job 失败）；草稿只有仓库协作者可见，由自然人在 GitHub 网页检查后手动 **Publish**。同一 tag 重跑时若已有 Draft 则用 `gh release edit --notes-file` 更新说明并用 `gh release upload` 更新附件；已发布则报错不覆盖。
  - `workflow_dispatch` → 只检查、构建、上传 Actions artifact（`VERSION` 为 `dev-<sha>`，artifact 名 `release-package`，保留 14 天），不创建 Release，供正式打 tag 前试跑。
- 检查与构建（`ubuntu-latest`；Node 22 + pnpm 10.8.1；Go 版本从 `aniparty-server-go/go.mod` 读取）：
  - 前端：`pnpm install --frozen-lockfile`、`pnpm type-check`、`pnpm test`、`pnpm build`（输出到 `aniparty-server-go/ap_public_dist`）。
  - 后端：`go vet ./...`、`go test ./...`、`CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -trimpath -ldflags "-s -w"`。
  - 组装发布目录：`aniparty-server`、`ap_public_dist/`、`AGENTS.md`、`.opencode/`、`scripts/`、`VERSION`（= tag 或 `dev-<sha>`）；按 `scripts=755`、属主 `0:0` 打成 `aniparty-linux-amd64.tar.gz`，生成 `SHA256SUMS`；**不含任何数据目录**（`ap_public_data/`、`ap_public_file/`、`ap_data/`、`tmp/`、`ap-ai-memory/`，workflow 步骤内校验目录名与 `chat.jsonl`）。
  - 附件用固定文件名，方便 `https://github.com/haruki1953/ani-party/releases/latest/download/aniparty-linux-amd64.tar.gz` 直链（`latest` 只指向已 Publish 的正式 Release）。
- 访问口令：workflow 不引用 secrets、不注入 `__AP_ACCESS_HASH__` / `__AP_ACCESS_NOTE__`，直接使用仓库 `aniparty-ui-vue3/index.html` 中已提交的值（当前为空）；要启用口令就在打 tag 前改好并提交。
- 本地 `scripts/build-release.ps1` 保留为离线兜底；发布包只含程序文件，不自动部署 VPS。

### 8.5 用 VPS 上的 AI 部署（推荐）

- 公开入口：根 `README.md` 的「在 VPS 上用 AI 部署」小节。用户对 VPS 上的 opencode 说「部署这个项目：https://github.com/haruki1953/ani-party」（更新时说「更新部署」），AI 读取仓库里的 `docs/deploy-with-ai.md` 按其执行。
- `docs/deploy-with-ai.md` 要点：
  - 只从 GitHub Release 下载预构建包，用 `SHA256SUMS` 校验后解压；VPS 上禁止任何源码构建，也不装 Go / Node 等开发环境。
  - 默认应用目录 `/opt/aniparty`、运行用户 = 当前用户（VPS 上 opencode 是 root 就用 root）、systemd 服务 `aniparty`、`Environment=AP_ADDR=127.0.0.1:61225`（只监听本机）。
  - 创建缺失的数据目录（`ap_public_data ap_public_file/media ap_data tmp ap-ai-memory`）；仅 `library.json` 不存在时创建空库；绝不覆盖已有 `library.json`、`ap_public_file/`、`ap_data/`、`tmp/`、`ap-ai-memory/`（`ap-ai-memory/` 是 VPS 侧 AI 的持久记忆目录：偏好 / 意外问题 / 工作记录，不在发布包内，更新部署不覆盖）。
  - 不配置 nginx / 域名 / HTTPS / 云安全组，由自然人自行反代到 `127.0.0.1:61225`（文档提示 `/ws` 需要 WebSocket Upgrade 头、`/file/` 建议关闭缓冲并保留 Range）。
  - 按需检查并安装配置 `ffmpeg` / `ffprobe` / `aria2`：用系统包管理器安装；aria2 在 `~/.aria2/aria2.conf` 配 `enable-rpc=true`、`rpc-listen-all=false`、`rpc-allow-origin-all=true`、`rpc-listen-port=6800`、`rpc-secret`（600 权限）并常驻 systemd（与 skills / `aria2_wait.sh` 读取的路径与端口一致）；已有配置只补缺失项（含 `rpc-allow-origin-all=true`）并 `systemctl restart aria2`，不更换已有 `rpc-secret`；`rpc-allow-origin-all=true` 用于本地浏览器 AriaNg 经 SSH 端口映射跨域访问；不打印 `rpc-secret`。
  - 需要 root / sudo 而没有权限、安装失败、GitHub 不通时：输出命令清单或让用户手动下载，不假装修好。
  - 更新部署：下载校验后 `tar --no-same-owner -xzf ... -C "$APP_DIR"` 覆盖程序文件（不含数据目录，也不含 `ap-ai-memory/`），`systemctl restart aniparty` 并健康检查；用 `VERSION` 对比版本。
- 与 8.3 的关系：8.3 的提示词对应「人工把本地构建的 release 上传到 VPS」的离线方式；8.5 是公开部署 / 更新的推荐方式，两者共存。

## 9. AGENTS.md 规划

### 9.1 仓库根 `AGENTS.md`（开发约定，给 i3 上的智能体）

- 项目简介与三个子目录的职责；完整方案在 `docs/plan/README.md`。
- 技术栈与版本：Vue3 + TS + Vite + pnpm + Tailwind v4 + shadcn-vue（Nova）；Go 1.26 + 标准库 + `coder/websocket`。
- 常用命令：
  - 前端：`pnpm install`、`pnpm dev`、`pnpm build`、`pnpm type-check`、`pnpm test`
  - 后端：`go run .`、`go vet ./...`、`go test ./...`
  - 发布：`.github/workflows/release.yml` 在 tag `v*` 上构建 `aniparty-linux-amd64.tar.gz` + `SHA256SUMS` 并创建 Draft Release；`scripts/build-release.ps1` 为离线备选。
- Go 代理：在同一个 cmd 会话里先执行
  ```cmd
  set http_proxy=http://192.168.2.110:10811
  set https_proxy=http://192.168.2.110:10811
  ```
  再执行 `go mod tidy` / `go build` 等；直连不稳时可另设 `go env -w GOPROXY=https://goproxy.cn,direct`。
- 约定：
  - 协议 / 数据结构变更必须同时改 Go、TS 类型与本方案文档。
  - `ap_public_dist/` 是构建产物，不手改、不提交；`ap_data/chat.jsonl` 不提交。
  - 前端不引用外部 CDN / 在线字体。
  - 构建只在 i3 或 GitHub Actions 进行，VPS 永不构建；VPS 日常维护不装依赖，首次部署 / 更新按 `docs/deploy-with-ai.md` 允许安装 ffmpeg / aria2 等运行工具。
  - VPS 侧 AI 持久记忆目录 `ap-ai-memory/` 不在发布包内、更新部署不覆盖；VPS 可写 `library.json`、`media/`、`tmp/`、`ap-ai-memory/`。
  - 改 VPS 运维文档 / skill / 脚本或部署手册时，同步更新本方案第 7 / 8 节与 `CHANGELOG.md`；发版前把 `[Unreleased]` 改为版本号 + 日期。
  - 注释与文档用中文。
- 提交规范沿用全局 AGENTS.md（作者 koharu，中文 `type(scope): 描述`，每个可跑通节点提交一次）。

### 9.2 `about-opencode/AGENTS.md`（VPS 运维约定，给 VPS 上的 opencode）

- 角色：你是 AniParty 的维护者，负责添加动画、跟进更新、修改 `library.json` 等日常维护。
- 路径说明：以本文件所在目录为应用根目录，`ap_public_data/`、`ap_public_file/media/`、`tmp/` 等相对路径。
- 硬规则：不构建、不装依赖、不装工具；只写 `ap_public_data/library.json`、`ap_public_file/media/`、`tmp/`、`ap-ai-memory/`；不动 `ap_data/`、`ap_public_dist/`、二进制、systemd、aria2 配置。每集 `tmp/<ITEM_TS>/` 保存 `meta.env` / `gid` / `source.torrent`；批次容错（单集跳过记录、系统性停止）；任务前后读写 `ap-ai-memory/`。
- 用户偏好：硬字幕优先 `[ANi]`（用 `href` 发布页 `Subtitle: HardSub` 确认，其他硬字幕组兜底并说明）、同一番组沿用原字幕组、下载优先 `.torrent` + `aria2.addTorrent`（磁力仅最后兜底且 3 分钟 `0.0MB` 即清理换源）、一次只处理一集、完成后中文汇报字幕组 / 资源 / 成片 / 路径 / 失败原因。
- 数据与命名规范摘要（详见 `docs/plan` 中的约定，AGENTS.md 里要自包含关键部分：目录 / 文件命名、library.json 字段含可选 `sourceGroup` / `sourceTitle`、原子写入、时区）。
- 工具用法：aria2 JSON-RPC（地址、token 来源、`addTorrent`、`seed-time=0`、清理任务）、`scripts/aria2_wait.sh`、`scripts/transcode_360p.sh`、ffmpeg 基准参数、封面压缩。
- 维护流程：指向 skill `add-anime` 与 `update-anime`；提醒一次只处理一集（支持用户指定先做最新集）；找不到硬字幕资源时单次添加先询问用户，整批更新按批次容错跳过并记录、整批结束统一汇报。
- 完成后如何自检（`/api/library`、`HEAD` 视频 URL）与汇报格式。

### 9.3 与 opencode 的目录对应

- opencode 发现项目 skill 的位置是 `.opencode/skills/<name>/SKILL.md`。
- 因此 `about-opencode/` 里保持 `.opencode/skills/...` 结构，部署时直接把 `AGENTS.md`、`.opencode/`、`scripts/` 放到应用根目录即可生效。

## 10. 里程碑

| 阶段 | 内容 | 完成标准 |
| --- | --- | --- |
| M0 方案与骨架 | 本方案文档、根 `AGENTS.md`、`.gitignore`、目录骨架、`git init`（`git checkout -b main`） | 文档齐全，空骨架可提交 |
| M1 后端 MVP | 静态托管、Range、`/api/library`、`/api/health`、WS 聊天 + 历史 + 在线状态 + 进度、JSONL 持久化、限流、单测 | `go vet ./...`、`go test ./...` 通过；本地起服务可联调 |
| M2 前端 MVP | 脚手架、番剧库、播放器、选集、信息、聊天栏、在线用户 + 同看、昵称、重连、访问口令 Gate | `pnpm type-check`、`pnpm build` 通过，产物输出到 `ap_public_dist` |
| M3 联调 | 本地跑 Go 服务 + 两个浏览器窗口实测 | 播放 / 聊天 / 在线 / 同看 / 刷新历史 / 口令 / 重连 验收通过 |
| M3.5 体验完善 | 无贯穿顶栏布局、在线用户两排布局、聊天无边框输入区、明暗主题、纯前端设置对话框（自动播放 / 内容列宽度 / 播完行为）、新消息提醒（提示音 / 系统通知 / 标题未读）、本地视频缓存（File System Access API） | 已实现并构建通过，界面效果由自然人验收 |
| M4 部署文件 | `about-opencode/`（AGENTS.md、两个 skill、脚本）、systemd unit、部署 README、安装提示词、`build-release.ps1` | release 包可在 i3 构建出来 |
| M5 VPS 实测 | 自然人上传部署、实际添加一部动画、跟进一次更新 | 已完成：VPS 部署与 AI 首次真实批量补集（10 集）跑通（2026-12-26） |

## 11. 安全边界与已知取舍

- 无账户、无权限体系：任何能访问服务的人都能看、能发消息、能改昵称。靠限流、长度限制、帧大小限制、连接数上限防止误用 / 轻度滥用。
- 前端共享口令只是「门帘」，不保护 `/api`、`/ws`、`/file`；不把它当安全机制。
- 聊天记录公开可读、不可删改；不提供敏感信息发布能力。
- 防路径穿越与目录列表；`ap_data/`、`tmp/` 等永不对外托管。
- 无外部 CDN，页面离线资源自包含。
- 桌面通知、本地视频缓存、File System Access API 依赖安全上下文（HTTPS 或 localhost）；纯 HTTP 局域网环境下自动降级（隐藏下载入口 / 提示不支持）。
- 已知不做的功能：移动端适配、消息回复 / 编辑 / 删除、头像、历史翻页、强制同步播放、HTTPS 配置。

## 12. 后续可选项（不进第一期）

- 聊天「加载更早」分页；消息按日切文件。
- 持续「跟随某用户」的同步播放模式。
- 播放进度本地记忆 / 断点续播。
- 反向代理 + HTTPS（Caddy / Nginx）与域名。
- 番剧库搜索 / 标签筛选。
- 访问口令升级为后端校验或真正的鉴权。
