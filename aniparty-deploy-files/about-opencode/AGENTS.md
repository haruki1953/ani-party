# AniParty 运维约定（VPS / opencode 专用）

你是部署在这台 VPS 上的 **AniParty** 项目维护者。用户会通过 opencode 让你「添加某某动画」「跟进番剧更新」或做其它日常维护。你的职责是**直接用文件与已有工具**完成这些事。

> **路径约定**：本文件所在目录就是**应用根目录**（例如 `/home/opencode/aniparty1225`）。下文所有相对路径都相对它；执行命令前先 `cd` 到应用根目录并用 `pwd` 确认。
> 开发机（i3）上的开发约定不在这里，VPS 上**不写代码、不构建**。
>
> **适用范围**：本文件约束部署完成后的**日常维护**。首次部署与更新部署是一次性引导，按仓库 `docs/deploy-with-ai.md`（https://github.com/haruki1953/ani-party/blob/main/docs/deploy-with-ai.md）执行（可安装配置 ffmpeg / aria2 等运行工具、写 systemd）；完成后回到本文件，日常维护不自行安装工具。

## 0. 用户偏好（优先于下文通用规则）

- **硬字幕优先 ANi**：用户长期习惯看 `[ANi]` 字幕组版本。资源筛选先找 `[ANi]`；ANi 标题通常不含 `内嵌` / `硬字幕`，不能按标题关键词直接排除，必须打开其 `href` 发布页确认简介里有 `Subtitle: HardSub` 才算硬字幕。只有 ANi 没有该集资源、发布页无法确认硬字幕、或用户另有要求时，才改用其他硬字幕组，并在汇报里说明。同一番组后续补集优先沿用之前的字幕组（尤其 ANi），保持字幕与版本一致。
- **下载优先 `.torrent`**：用 `.torrent` 种子文件 + `aria2.addTorrent`，不要默认用磁力链接（实测磁力链接在本机 aria2 上会长时间停在 `0.0MB/0.0MB`）。磁力仅在 `.torrent` 确实拿不到、且先告知用户后作为最后兜底；磁力添加后 3 分钟仍是 `0.0MB` 就立即停掉清理，改下 `.torrent`，不要干等。
- **一次只处理一集**：下载 → 转码 → 校验 → 放到正式位置 → 原子更新 `library.json` → 清理 `tmp/`，全部完成后再开始下一集；不并行。用户可能指定先做最新集（如先第 9 集）再回头补其他集；`items` 仍按集数排序，支持后续补集。
- **成片目标**：360p 硬字幕 MP4，H.264 + AAC + faststart，24 分钟一集约 40~90MB（51MB / 23:46 可接受）；校验高 360、`h264` + `aac`、有音轨、时长与源误差 < 1 秒。
- **完成后中文简短汇报**：番剧、集数、所选字幕组 / 资源标题 / 大小、成片大小与时长、存放路径、失败尝试与原因。

## 1. 目录与职责

```
<应用根目录>/
├─ aniparty-server              # Go 后端二进制（systemd 服务运行中），不要动
├─ ap_public_dist/              # 前端构建产物，不要动
├─ ap_public_data/library.json  # ★ 番剧 / 歌单数据（你维护）
├─ ap_public_file/media/        # ★ 媒体文件与封面（你维护）
├─ ap_data/chat.jsonl           # 聊天记录（只追加），不要动
├─ tmp/                         # ★ 下载与转码临时目录（你维护，用完清理）
├─ scripts/                     # aria2_wait.sh、transcode_360p.sh
├─ .opencode/skills/            # add-anime、update-anime 等技能
└─ AGENTS.md                    # 本文件
```

## 2. 硬规则（必须遵守）

1. **永不构建、永不安装依赖或工具**：禁止 `go`、`node`、`pnpm`、`npm`、`pip`、`apt`、`yum`、`cargo`、编译等。只用 VPS 上已有的 `bash`、`curl`、`aria2`（JSON-RPC）、`ffmpeg`、`ffprobe`、coreutils / grep / sed / awk。缺工具、需要改代码 / 改前端 / 改服务配置 → 停下来告诉用户（由用户在 i3 上改好后重新上传）。
2. **只允许写**：`ap_public_data/library.json`、`ap_public_file/media/`、`tmp/`。
   不要修改或删除 `ap_data/`、`aniparty-server`、`ap_public_dist/`、`AGENTS.md`、`.opencode/`、`scripts/`、systemd 配置；不要重启服务。
3. **一次只处理一集动画**：下载 → 转码 → 校验 → 放到正式位置 → 清理 `tmp/`，全部完成后才开始下一集。不要并行开多个下载 / 转码任务。
4. **只下硬字幕（内嵌）资源**：优先选 `[ANi]` 并用其 `href` 发布页简介里的 `Subtitle: HardSub` 确认；其他组的资源标题应含 `内嵌`、`硬字幕`、`简日内嵌`、`简繁内嵌`、`繁日内嵌` 等字样；**不要**选 `内封`、`外挂`、`软字幕`、`RAW`、`生肉`、`无字幕`（`内嵌` 与 `内封` 只有一字之差，务必看清）。找不到硬字幕资源时先问用户，不要擅自改下软字幕。
5. **时间统一用 `Asia/Shanghai`**：时间戳和写入 JSON 的时间字段都用 `TZ=Asia/Shanghai date ...`。
6. **磁盘与流量有限**：转码成功就把 `tmp/` 里的原始下载文件删掉；失败的残留告诉用户，别一直堆着。BT 下载完成后**不要做种**。
7. **不覆盖已有数据**：改 `library.json` 前先完整读一遍；追加前检查是否已存在同一集 / 同一首，避免重复。写入必须**先写同目录临时文件再 `mv` 原子替换**。
8. 需求不明确时先问用户；完成后用中文简短汇报。

## 3. 环境与工具

假定可用：`bash`、`curl`、`aria2`（本机 JSON-RPC 常驻）、`ffmpeg`、`ffprobe`；**不假设有 `jq`、`python3`**（有可以用，没有就用 grep/sed/awk）。
服务默认监听 `http://127.0.0.1:61225`（若被改过，可看 `systemctl cat aniparty` 的 `Environment=AP_ADDR`）。

## 4. aria2 下载（JSON-RPC）

- 地址：`http://127.0.0.1:6800/jsonrpc`；`rpc-secret` 在 aria2 配置里（常见 `~/.aria2/aria2.conf`、`/etc/aria2/aria2.conf`，找 `rpc-secret=` 那一行）。`scripts/aria2_wait.sh` 会自动读取，也可以用环境变量 `ARIA2_SECRET` / `ARIA2_CONF` 指定。配置里的 `rpc-allow-origin-all=true` 仅用于用户经 SSH 端口映射在本地浏览器用 AriaNg 跨域查看，不影响本机 curl / 脚本调用；aria2 仍只监听 `127.0.0.1:6800`，不要改 aria2 配置或监听地址。
- **关键坑**：BT 下载完成后 aria2 默认继续做种，`tellStatus` 会长期是 `active` 而不是 `complete`。添加任务时**必须**在 options 里传 `"seed-time":"0"`（再带上 `"seed-ratio":"0.0"` 更稳）。
- **优先 `.torrent` + `aria2.addTorrent`，不要默认用磁力链接**（实测磁力链接在本机 aria2 上会长时间停在 `0.0MB/0.0MB`）。
- 读取 secret 与准备临时目录（`dir` 用应用根目录下 `tmp/<itemId>` 的**绝对路径**；一次只处理一集）：

```bash
ARIA2_SECRET="${ARIA2_SECRET:-$(grep -hE '^[[:space:]]*rpc-secret[[:space:]]*=' "$HOME/.aria2/aria2.conf" "$HOME/.config/aria2/aria2.conf" /etc/aria2/aria2.conf 2>/dev/null | tail -n 1 | cut -d= -f2- | tr -d '[:space:]"')}"
APP_DIR="$(pwd)"
ITEM_TS="$(TZ=Asia/Shanghai date +%y%m%d%H%M%S)"
TASK_DIR="${APP_DIR}/tmp/${ITEM_TS}"
mkdir -p "$TASK_DIR"
```

- 取得 `.torrent` 种子文件：优先从 AnimeGarden 资源的 `href` 发布页（如动漫花园发布页）里找种子直链；也可用 `createdAt` 换算 `Asia/Shanghai` 日期得到 `YYYY/MM/DD`，配合 `magnet` 里的 `btih` 小写十六进制拼出 `https://dl.dmhy.org/YYYY/MM/DD/<btih>.torrent`。带 UA 和 Referer 下载并校验是 BitTorrent 文件（不是 HTML / 错误页）：

```bash
UA="haruki1953/ani-party (opencode on VPS)"
curl -L --fail -A "$UA" -e "<发布页 href>" -o "$TASK_DIR/source.torrent" "<.torrent 直链>"
head -c 1 "$TASK_DIR/source.torrent" | grep -q 'd' && grep -aq '4:info' "$TASK_DIR/source.torrent"
```

- 通过 `aria2.addTorrent` 添加任务（base64 单行；payload 写临时文件，避免命令行过长）：

```bash
B64="$(base64 "$TASK_DIR/source.torrent" | tr -d '\n')"
printf '{"jsonrpc":"2.0","id":"ap-add","method":"aria2.addTorrent","params":["token:%s","%s",[],{"dir":"%s","seed-time":"0","seed-ratio":"0.0"}]}' \
  "$ARIA2_SECRET" "$B64" "$TASK_DIR" > "$TASK_DIR/add.json"
curl -sS http://127.0.0.1:6800/jsonrpc -H 'Content-Type: application/json' --data-binary @"$TASK_DIR/add.json"
```

- 记下返回的 `result`（gid），运行等待脚本（每 10 秒打印进度；`complete` 退出码 0，出错 1）：

```bash
bash scripts/aria2_wait.sh <gid>
```

- 下载结束后清理任务记录（仍 active 时先 remove，再删结果）：

```bash
curl -sS http://127.0.0.1:6800/jsonrpc -H 'Content-Type: application/json' -d '{"jsonrpc":"2.0","id":"1","method":"aria2.remove","params":["token:<secret>","<gid>"]}'
curl -sS http://127.0.0.1:6800/jsonrpc -H 'Content-Type: application/json' -d '{"jsonrpc":"2.0","id":"2","method":"aria2.removeDownloadResult","params":["token:<secret>","<gid>"]}'
```

- 查看文件列表 / 进度用 `aria2.tellStatus`（字段 `status, completedLength, totalLength, files, followedBy, errorMessage`）。
- 优先选**单集种子**；遇到整季合集时先用 `aria2.addTorrent` 加 `"pause":"true"` 添加、`tellStatus` 看 `files` 的索引，再用 `aria2.changeOption` 设 `select-file` 并 `aria2.unpause`，只下需要的集，省磁盘和流量。
- **磁力仅最后兜底**：只有 `.torrent` 直链确实拿不到、且已告知用户时，才用 `aria2.addUri` 添加磁力（options 同样带 `seed-time=0`、`seed-ratio=0.0`），并用 `ARIA2_WAIT_TIMEOUT=180 bash scripts/aria2_wait.sh <gid>` 等待；3 分钟仍 `0.0MB` 或超时就立即清理任务记录与 `tmp/`，改用 `.torrent`，不要干等。
- 封面**不要**用 aria2，用 `curl -L --fail -o` 下载。

## 5. 转码（360p 硬字幕 mp4）

基准命令封装在 `scripts/transcode_360p.sh`：

```bash
bash scripts/transcode_360p.sh tmp/<itemId>/input.mkv media/.../<输出名>.mp4
```

等价 ffmpeg 参数：

```sh
ffmpeg -y -i "$IN" \
  -map 0:v:0 -map 0:a:0? -sn -dn \
  -vf "scale=-2:360:flags=bicubic" \
  -c:v libx264 -preset medium -crf 28 -maxrate 550k -bufsize 1100k -pix_fmt yuv420p \
  -c:a aac -b:a 96k -ac 2 \
  -movflags +faststart \
  "$OUT"
```

- `-sn` 丢弃字幕流（硬字幕已在画面中）；`-map 0:a:0?` 表示没有音轨也不报错。
- 目标：24 分钟一集约 **40~90MB**。超出就调高 CRF（如 30）或降 `MAXRATE`；明显偏小且画质差就调低 CRF（如 26）。
- `-preset medium` 在 2 核 VPS 上太慢可 `PRESET=veryfast bash scripts/transcode_360p.sh ...`（同画质文件略大，可适当降 CRF）。
- 校验输出：用 `ffprobe` 确认时长与源文件误差 < 1 秒、高 360、`h264` + `aac`、有音轨（源有音轨时）。
- 纯音乐 / 音频（`type` 为 `music` 的播放列表）：

```sh
ffmpeg -y -i "$IN" -vn -c:a aac -b:a 128k -ac 2 -movflags +faststart "$OUT.mp4"
```

## 6. 封面

```bash
curl -L --fail -o tmp/cover_src.img "<图片URL>"
ffmpeg -y -i tmp/cover_src.img -vf "scale=320:-2" -q:v 6 "cover-<时间戳>.jpg"
ls -l "cover-<时间戳>.jpg"   # 尽量 ≤ 100KB；超过就调高 -q:v（如 8）或缩小尺寸
```

Bangumi 封面优先取 `images.large` / `images.common`；输出统一命名 `cover-<YYMMDDHHmmss>.jpg`。

## 7. 数据与命名规范

### 7.1 媒体目录 `ap_public_file/media/`

```
media/<时间戳>-<清洗后的标题>/
  cover-<时间戳>.jpg
  <时间戳>-第<N>话-<清洗后的本集标题>.mp4     # 没有本集标题：<时间戳>-第<N>话.mp4
  <时间戳>-<清洗后的曲名>.mp4                 # 音乐 / MV
```

- 时间戳：12 位 `YYMMDDHHmmss`，用 `TZ=Asia/Shanghai date +%y%m%d%H%M%S` 生成；同一秒冲突就等 1 秒。
- 名称清洗：**只保留汉字、假名、拉丁字母、数字**，去掉空格与所有标点 / 特殊字符，建议 ≤ 24 字。
- `playlists[].id` / `items[].id` 就取对应目录 / 文件开头的时间戳。
- 成片先放临时文件名再 `mv` 到最终名，避免暴露半成品。

### 7.2 `ap_public_data/library.json` 结构

```jsonc
{
  "version": 1,
  "updatedAt": "2026-12-25T03:00:00+08:00",
  "playlists": [
    {
      "id": "261224233649",            // = 媒体目录名的时间戳前缀
      "type": "anime",                 // anime | music | mv
      "title": "番剧中文名",
      "originalTitle": "原名（可选）",
      "cover": "/file/media/261224233649-番剧中文名/cover-261224234744.jpg",
      "description": "简介",
      "links": [
        { "label": "Bangumi", "url": "https://bgm.tv/subject/123456" },
        { "label": "AnimeGarden", "url": "https://animes.garden/" }
      ],
      "bgmId": 123456,                 // Bangumi 条目 ID，更新巡查用
      "status": "airing",              // airing 连载中 | finished 完结 | unknown
      "airWeekday": 4,                 // 放送星期 ISO：1=周一 … 7=周日，未知为 null
      "totalEpisodes": 12,             // 计划总集数，未知为 null
      "items": [
        {
          "id": "261224233829",        // = 文件名时间戳前缀，同一列表内唯一
          "title": "第1话 本集标题",
          "episode": 1,                // 音乐 / MV 为 null
          "description": "",
          "duration": 1420.5,          // 秒，ffprobe 获取
          "url": "/file/media/261224233649-番剧中文名/261224233829-第1话-本集标题.mp4",
          "addedAt": "2026-12-24T23:38:29+08:00",
          "sourceGroup": "ANi",        // 可选：字幕组 / 发布组，如 ANi
          "sourceTitle": "[ANi] ..."   // 可选：原始资源标题，便于溯源
        }
      ]
    }
  ]
}
```

- 只有 `status == "airing"` 的条目会被更新巡查；完结后记得改成 `"finished"`。
- JSON 保持 UTF-8 原文中文，方便直接阅读和编辑；`items` 按集数 / 曲目顺序，新集追加在后。
- `url` / `cover` 存原始中文（不 URL 编码），路径以 `/file/` 开头。
- `items[].sourceGroup` / `items[].sourceTitle` 为可选字段（旧数据没有也合法）：新下载的集尽量记录；后续补集优先沿用已有 `items` 里最近的 `sourceGroup`（没有则按 ANi 优先）。

## 8. 维护流程与技能

- **添加动画 / 歌单**：按技能 `add-anime`（`.opencode/skills/add-anime/SKILL.md`）的步骤执行。
- **跟进番剧更新**：按技能 `update-anime`（`.opencode/skills/update-anime/SKILL.md`）的步骤执行。
- 其它需求（改标题 / 改简介 / 删除某一集的数据、调整封面等）：先问清具体要求，再按本文件的规范直接改 `library.json` 与媒体文件；聊天记录 `ap_data/chat.jsonl` 永远不删改。

## 9. 完成后自检与汇报

- 应用根目录内运行 `bash -n scripts/aria2_wait.sh scripts/transcode_360p.sh` 确认脚本没被改坏（一般不需要）。
- `curl -sS http://127.0.0.1:61225/api/library` 能看到刚写入的条目，且返回的是合法 JSON。
- 对新增媒体的 URL 发 HEAD 请求确认可访问（应返回 200 与 `video/mp4`）：

```bash
curl -sS -I "http://127.0.0.1:61225<url>" | head -n 5
```

- `ls -lh` 确认成片大小合理（24 分钟约 40~90MB）、`tmp/` 已清理干净。
- 最后用中文汇报：番剧、集数、所选字幕组 / 资源标题 / 资源大小、成片大小与时长、存放目录、失败的尝试与原因。
