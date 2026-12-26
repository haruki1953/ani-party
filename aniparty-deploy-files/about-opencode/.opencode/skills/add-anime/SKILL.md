---
name: add-anime
description: 当用户要求在 AniParty 中添加一部动画 / 番剧 / 音乐 / MV 时使用。查 Bangumi 资料、在 AnimeGarden 搜索资源（硬字幕优先 ANi，发布页确认 HardSub）、下载 .torrent 并用 aria2 JSON-RPC 的 addTorrent 下载、ffmpeg 转 360p、用 curl 下载并压缩封面、放到 ap_public_file/media/ 并原子更新 ap_public_data/library.json。
---

# 添加动画到 AniParty

先读应用根目录的 `AGENTS.md`，遵守其中的硬规则（不构建、不装依赖、只写指定目录、一次只处理一集、硬字幕优先 ANi、下载优先 `.torrent`、`TZ=Asia/Shanghai`、原子写 `library.json`）。
下面所有相对路径都相对**应用根目录**；先 `cd` 到那里并确认 `pwd`。示例里的命令缺少 `jq` 也能跑：curl 输出的 JSON 直接读即可。

## 1. 确定条目与时间戳

- 用户给出动画名或 Bangumi 链接 / ID。名称有歧义（多季、同名）时先问清楚。
- 先取时间戳备用（命名用）：

```bash
TS="$(TZ=Asia/Shanghai date +%y%m%d%H%M%S)"
```

- 名称清洗规则：**只保留汉字、假名、拉丁字母、数字**，去掉所有空格与标点 / 特殊字符，截到 24 字以内。

## 2. 查 Bangumi 资料

```bash
UA="haruki1953/ani-party (opencode on VPS)"

# 搜索动画条目（filter.type=2 表示动画）；把关键词换成番剧名
curl -sS -A "$UA" -H 'Content-Type: application/json' -X POST 'https://api.bgm.tv/v0/search/subjects?limit=5' \
  -d '{"keyword":"上伊那牡丹","filter":{"type":[2]}}'

# 用条目 ID 取详情；用户给的是 bgm.tv/subject/543360 这类链接时直接取数字
curl -sS -A "$UA" 'https://api.bgm.tv/v0/subjects/543360'
```

从返回里取（**字段名与取值以实际返回为准**）：

- `id` → `bgmId`
- `name_cn`（空则用 `name`）→ `title`，`name` → `originalTitle`
- `summary` → `description`
- `images.large` / `images.common` → 封面下载地址
- `eps` / `total_episodes` → `totalEpisodes`：**不能只信 `total_episodes`**，要与 `eps`、分集列表、infobox 的「话数」交叉核对（实例：`total_episodes` 返回 16，但 `eps` / 分集列表 / infobox 都是 12，应按 12 记）；冲突时取可信值并在汇报中说明
- 放送星期 → `airWeekday`，统一换算成 ISO：`1`=周一 … `7`=周日（Bangumi 返回的星期数字含义先打印确认再换算；未知填 `null`）
- 放送状态：连载中填 `"airing"`，已完结填 `"finished"`，不确定填 `"unknown"`。**放送日期不等于资源发布时间**：已到放送日但搜不到熟肉时按 `"airing"` 记，稍后或下次巡查再补，不要当成完结

`links` 至少写 Bangumi 条目页：`https://bgm.tv/subject/<bgmId>`。

先读 `ap_public_data/library.json`：**如果已存在同一 `bgmId` 的 playlist**，不要新建目录和条目，而是沿用它的目录与 `id`，直接跳到第 4 步（下载本集）并追加 item。

## 3. 在 AnimeGarden 搜索资源（ANi 优先 + 硬字幕）

```bash
# 推荐：按 Bangumi 条目 ID 搜索（API 文档：https://animes.garden/docs/api）
# 不要加 keywords=内嵌：ANi 标题通常不含 内嵌/硬字幕，会被直接筛掉
curl -sS -G 'https://api.animes.garden/resources' \
  --data-urlencode "subject=${BGM_ID}" \
  --data-urlencode 'type=动画' \
  --data-urlencode 'pageSize=100'

# 按 subject 搜不到时退化为关键词搜索（include 匹配标题；同样不要加 keywords=内嵌）
curl -sS -G 'https://api.animes.garden/resources' \
  --data-urlencode 'type=动画' \
  --data-urlencode "include=${TITLE}" \
  --data-urlencode 'pageSize=100'
```

返回的 `resources[]` 每条通常有 `title`、`magnet`、`size`、`createdAt`、`fansub`、`publisher`、`subjectId`、`href`、`provider`；`pagination.complete` 为 `true` 表示没有下一页。

**筛选规则（ANi 优先，再选其他硬字幕组）**

- **优先选 `[ANi]`**：在 `resources[]` 里找 `fansub` / `publisher` / 标题含 `ANi` 的资源（常见特征：Baha WEB-DL、1080P、繁体中文 CHT、AVC + AAC、MP4 单集种子）。
- **ANi 必须逐集验证发布页**：ANi 标题通常不含 `内嵌` / `硬字幕`，不能按标题关键词直接排除。**每一集**都要用自己对应的 `href` 打开发布页（如 `curl -sS -L -A "haruki1953/ani-party (opencode on VPS)" -e 'https://animes.garden/' "<href>"`），确认简介里有 `Subtitle: HardSub` 才算硬字幕。**同一字幕组、同一番组上一集是硬字幕，不能推断这一集也是**；同一集有普通版、V2 等多个版本时逐个看发布页，选确认有 `Subtitle: HardSub` 的版本（如第 4 话普通版没有、V2 有，就选 V2），并在 `sourceTitle` 里保留版本信息。
- **其他硬字幕组**：标题必须含 `内嵌` 或 `硬字幕`（如 `简日内嵌`、`简繁日内嵌`、`繁日内嵌`、`简体内嵌`、`简繁内嵌`）；排除 `内封`、`外挂`、`软字幕`、`RAW`、`生肉`、`无字幕`（`内嵌` ≠ `内封`，务必看清）。只有 ANi 没有该集资源、发布页无法确认硬字幕、或用户另有要求时，才改用其他硬字幕组，并在汇报里说明。
- 匹配目标集数：从标题识别集数（`[12]`、`- 12`、`第12话`、`S01E12` 等）。
- 优先级：**单集种子 > 合集**；`1080p` 优先；做种 / 发布较新、字幕组稳定、体积合理的优先。合集（如 `01-12 合集`）只有没有单集硬字幕资源时才选，且下载时只取目标集（见第 4 步）。同一番组已有 `items[].sourceGroup` 时优先沿用该字幕组。
- 完全找不到硬字幕资源：停下来告诉用户搜到了哪些（例如只有内封 / 外挂），询问是否接受软字幕或其他处理方式，**不要擅自下载软字幕**。

## 4. 用 aria2 JSON-RPC 下载（一次只下这一集）

**默认用 `.torrent` + `aria2.addTorrent`，不要默认用磁力链接**（实测磁力链接在本机 aria2 上会长时间停在 `0.0MB/0.0MB`）。

```bash
# 读取 rpc-secret（与 scripts/aria2_wait.sh 相同的查找顺序）
ARIA2_SECRET="${ARIA2_SECRET:-$(grep -hE '^[[:space:]]*rpc-secret[[:space:]]*=' "$HOME/.aria2/aria2.conf" "$HOME/.config/aria2/aria2.conf" /etc/aria2/aria2.conf 2>/dev/null | tail -n 1 | cut -d= -f2- | tr -d '[:space:]"')}"
APP_DIR="$(pwd)"
ITEM_TS="$(TZ=Asia/Shanghai date +%y%m%d%H%M%S)"
TASK_DIR="${APP_DIR}/tmp/${ITEM_TS}"
mkdir -p "$TASK_DIR"
UA="haruki1953/ani-party (opencode on VPS)"

# 保存本集状态，之后每个新 shell 先 source 它，避免重复输入标题 / 链接：
cat > "$TASK_DIR/meta.env" <<EOF
ITEM_TS=${ITEM_TS}
TASK_DIR=${TASK_DIR}
EP=<集数>
PLAYLIST_ID=<已有番组的 playlist id；新建番组可留空>
BGM_ID=<Bangumi 条目 ID>
HREF=<发布页 href>
TORRENT_URL=<.torrent 直链>
SOURCE_GROUP=<字幕组，如 ANi>
SOURCE_TITLE=<原始资源标题>
EOF

# 从发布页 href 取得 .torrent 直链：形如 https://dl.dmhy.org/YYYY/MM/DD/<btih小写hex>.torrent
# （优先从 href 发布页里的种子链接读取；也可用资源 createdAt 的 Asia/Shanghai 日期 + magnet 里的 btih 拼出）
HREF="<发布页 href>"
TORRENT_URL="<.torrent 直链>"
curl -L --fail -A "$UA" -e "$HREF" -o "$TASK_DIR/source.torrent" "$TORRENT_URL"
# 校验是 BitTorrent（bencode）文件，而不是 HTML / 错误页
head -c 1 "$TASK_DIR/source.torrent" | grep -q 'd' && grep -aq '4:info' "$TASK_DIR/source.torrent"

# 添加 .torrent 任务：必须 seed-time=0，否则下载完会继续做种导致 tellStatus 长期是 active
B64="$(base64 "$TASK_DIR/source.torrent" | tr -d '\n')"
printf '{"jsonrpc":"2.0","id":"ap-add","method":"aria2.addTorrent","params":["token:%s","%s",[],{"dir":"%s","seed-time":"0","seed-ratio":"0.0"}]}' \
  "$ARIA2_SECRET" "$B64" "$TASK_DIR" > "$TASK_DIR/add.json"
curl -sS http://127.0.0.1:6800/jsonrpc -H 'Content-Type: application/json' --data-binary @"$TASK_DIR/add.json"
```

返回的 `result` 是 gid，保存到 `$TASK_DIR/gid` 和 `meta.env`，然后限时等待：

```bash
echo "$GID" > "$TASK_DIR/gid"
echo "GID=$GID" >> "$TASK_DIR/meta.env"
ARIA2_WAIT_TIMEOUT=3600 bash scripts/aria2_wait.sh "$GID"   # 每 10 秒打印进度；exit 0 = complete，exit 1 = 出错/超时
```

- 等待期间不要开别的下载 / 转码。
- **慢种不等于死种**：BT 下载速度波动很大（快的 1 分钟，慢的十几分钟也正常），进度持续增长就继续等。只在超过 1 小时且离完成还很远、或进度长时间不增长时才干预（换源或跳过）。
- 脚本退出码非 0：先用 `aria2.tellStatus` 看 `status, completedLength, totalLength, errorMessage`：
  - 任务 `error` / `removed`：记下原因，跳过本集并记入 `ap-ai-memory/issues.md`（详见 `update-anime` 技能的批次规则），不要反复重试同一个死种。
  - 超时但仍是 `active` 且有进度：把进度记进 `meta.env` / 工作记录，未到干预条件就再等一轮。
  - RPC 请求失败：稍后重试几次；多次尝试仍不可用属于系统性问题，立即停止并告诉用户，不要空转。
- 完成后清理 aria2 任务记录（`aria2.remove` 如果还 active，再 `aria2.removeDownloadResult`，命令见 `AGENTS.md` 第 4 节）。
- 查看下载到的文件：`find "$TASK_DIR" -type f -printf '%s\t%p\n' | sort -nr | head -n 20`。
- 遇到整季合集种子：用 `aria2.addTorrent` 加 `"pause":"true"` 添加，`aria2.tellStatus` 查看 `files` 的索引，再用 `aria2.changeOption` 设 `select-file` 只选目标集，最后 `aria2.unpause`（具体命令见 AGENTS.md 第 4 节）。
- 磁力链接仅作为最后兜底：只有 `.torrent` 直链确实拿不到、且先告知用户后，才用 `aria2.addUri` 添加磁力（options 同样带 `seed-time=0`、`seed-ratio=0.0`），并用 `ARIA2_WAIT_TIMEOUT=180 bash scripts/aria2_wait.sh "$GID"` 等待；3 分钟仍是 `0.0MB` 或超时就立即清理任务记录与 `tmp/`，改用 `.torrent`，不要干等。

## 5. 转码为 360p mp4

从 `$TASK_DIR` 里挑出目标集的正片文件（体积最大的视频文件，或标题含目标集数的那个）。封面图不用转码，直接跳过。

```bash
bash scripts/transcode_360p.sh "$TASK_DIR/<源文件>" "$TASK_DIR/out.mp4"
```

- 大小只做参考：24 分钟约 **40~90MB**（默认 `medium + CRF 24` 实测约 65MB），**>100MB 或 <20MB 都接受，不要因为大小重转**（不浪费时间；理论上限 24 分钟约 117MB）。只有技术校验（高 360 / `h264` + `aac` / 有音轨 / 时长误差 < 1 秒）不过才重转。
- **不要为了赶时间降预设**：2 核 VPS 实测 `veryfast` 并不比 `medium` 快，单集转码稳定在 11~13 分钟属正常，是主要耗时瓶颈；统一用默认 `medium`。
- 校验：`ffprobe -v error -show_entries format=duration:stream=codec_type,codec_name,width,height -of default=noprint_wrappers=1 "$TASK_DIR/out.mp4"` —— 高应为 360、`h264` + `aac`、有音轨（源有音轨时）、时长与源文件误差 < 1 秒；不过就重转，不要写入 `library.json`。
- 纯音乐 / MV 用音频转码命令（见 AGENTS.md 第 5 节），输出同样用 `.mp4` 容器。

## 6. 下载并压缩封面

```bash
curl -L --fail -o "$TASK_DIR/cover_src.img" "<封面URL>"
ffmpeg -y -hide_banner -loglevel error -i "$TASK_DIR/cover_src.img" -vf "scale=320:-2" -q:v 6 "$TASK_DIR/cover-${ITEM_TS}.jpg"
ls -l "$TASK_DIR/cover-${ITEM_TS}.jpg"    # 尽量 ≤ 100KB；超过就改 -q:v 8 或缩小尺寸重来
```

## 7. 放到正式位置

```bash
# 新番组：目录名 = <创建时的时间戳>-<清洗后的标题>；已有番组沿用原目录
DIR="ap_public_file/media/${DIR_TS}-${CLEAN_TITLE}"
mkdir -p "$DIR"

# 成片：<条目时间戳>-第N话-<清洗后的本集标题>.mp4（没有本集标题就省略标题段）
mv "$TASK_DIR/out.mp4" "$DIR/${ITEM_TS}-第${EP}话-${CLEAN_EP_TITLE}.mp4"
# 封面（新番组或换封面时）：cover-<时间戳>.jpg
mv "$TASK_DIR/cover-${ITEM_TS}.jpg" "$DIR/cover-${ITEM_TS}.jpg"
```

- 先确认目标文件名不存在（`ls` 一下，存在就停止并询问用户，不要覆盖）；`items[].id` = `${ITEM_TS}`，`url` = `/file/${DIR}/${最终文件名}`（保留原始中文，不做 URL 编码）。
- `duration` 用 `ffprobe -v error -show_entries format=duration -of csv=p=0 <成片>` 得到的秒数（保留 1 位小数即可）。
- 记录来源：item 尽量写入可选字段 `sourceGroup`（字幕组 / 发布组，如 `"ANi"`）与 `sourceTitle`（原始资源标题）。

## 8. 原子更新 `ap_public_data/library.json`

1. 完整读取当前 `library.json`（别丢已有数据）。
2. 新番组就新建 playlist 对象；已有番组就追加 item（按 `episode` 顺序排列，去重：已存在相同 `episode` 就先问用户是否覆盖）。item 尽量带上 `sourceGroup` / `sourceTitle`。
3. 更新顶层 `updatedAt` 为当前时间：`TZ=Asia/Shanghai date +%Y-%m-%dT%H:%M:%S+08:00`。
4. 先写到 `ap_public_data/library.json.tmp`，确认是合法 JSON 后 `mv` 原子替换：

```bash
mv ap_public_data/library.json.tmp ap_public_data/library.json
```

新 playlist 的字段示例见 `AGENTS.md` 第 7.2 节：`id`=`${DIR_TS}`、`type`=`"anime"`（音乐填 `"music"`）、`title`、`originalTitle`、`cover`=`/file/media/${DIR_TS}-${CLEAN_TITLE}/cover-${ITEM_TS}.jpg`、`description`、`links`、`bgmId`、`status`、`airWeekday`、`totalEpisodes`、`items`。

## 9. 清理、自检与记忆

按 `AGENTS.md` 第 9 节的每集固定校验逐项确认：

```bash
rm -rf "$TASK_DIR"                         # 成功后删掉原始下载文件、临时文件、状态文件
curl -sS http://127.0.0.1:61225/api/library >/dev/null && echo LIBRARY_OK
# 确认 API 里刚写入的条目字段正确（playlist / item / episode / duration / url 等）
curl -sS -I "http://127.0.0.1:61225<成片的 url>" | head -n 5    # 应看到 200 与 Content-Type: video/mp4
```

- 写入前确认 JSON 合法且该 playlist 内无重复 `episode`；写入后 API 返回要能看到新条目且内容正确；HEAD 返回 200。
- 失败时不要写入 `library.json`，保留 `tmp/<ITEM_TS>/` 供排查，在汇报里列出残留路径和原因。
- 结束前把本次要点追加进 `ap-ai-memory/`（如 `worklog.md`；遇到异常写 `issues.md`；新确认的偏好写 `preferences.md`），格式见 `AGENTS.md` 第 10 节。
- 最后用中文向用户汇报：番剧、集数、所选字幕组 / 资源标题 / 资源大小、成片大小与时长、存放路径；如果过程有降级、跳过或失败，如实说明尝试与原因。
