---
name: update-anime
description: 当用户要求跟进番剧更新 / 检查有没有新集时使用。读取 library.json 中 status 为 airing 的条目，查 Bangumi 与 AnimeGarden，按 add-anime 流程（硬字幕优先 ANi 并用发布页确认 HardSub、下载 .torrent + aria2.addTorrent、转 360p）追加到 library.json，并标记已完结的番组。
---

# 跟进番剧更新

先读应用根目录的 `AGENTS.md`（硬规则）与 `.opencode/skills/add-anime/SKILL.md`（单集下载 / 转码 / 封面 / 原子写 JSON 的完整步骤），并先读 `ap-ai-memory/` 里的相关记录（偏好 / 意外问题 / 工作记录）。下面所有相对路径都相对**应用根目录**。

## 1. 选出要检查的番组

读 `ap_public_data/library.json`，取 `status == "airing"` 的 playlist。默认只查「今天或昨天放送」的，减少无效请求：

```bash
TZ=Asia/Shanghai date +%u    # 1=周一 … 7=周日；「昨天」注意周一 → 周日
```

- 默认候选：`airWeekday` 等于今天或昨天，或 `airWeekday` 为 `null` 的 `airing` 条目。
- 用户明确说「全部检查 / 都查一遍」时：所有 `airing` 条目都查。
- 没有候选就告诉用户「当前没有需要检查的连载番组」。

## 2. 逐个查询（顺序执行，别并行）

对每个候选 playlist：

1. **Bangumi**（`bgmId` 不为空时）：

```bash
curl -sS -A "haruki1953/ani-party (opencode on VPS)" "https://api.bgm.tv/v0/subjects/${BGM_ID}"
```

   看最新话数 / 总集数 / 是否已完结（字段以实际返回为准），但**不能盲信字段**：
   - `total_episodes` 可能与 `eps`、分集列表、infobox 的「话数」冲突（实例：`total_episodes` 返回 16，但 `eps` / 分集列表 / infobox 都是 12，应按 12 记），要交叉核对，以可信值为准并在汇报里说明。
   - **放送日期 ≠ 资源发布时间**：已到放送日 / 当天凌晨仍没有熟肉资源是正常的，`status` 继续保持 `airing`（记录「已放送暂无资源」），不要因为过了放送时间就标记完结。
   - 只有确认已完结，或 `totalEpisodes` 已知且 `items` 里已有 `episode >= totalEpisodes` 时，才在本轮处理完后把 `status` 改成 `"finished"`。

2. **AnimeGarden** 按条目 ID 搜资源（与 add-anime 第 3 步相同；不要加 `keywords=内嵌`，否则会漏掉 ANi 资源）：

```bash
curl -sS -G 'https://api.animes.garden/resources' \
  --data-urlencode "subject=${BGM_ID}" \
  --data-urlencode 'type=动画' \
  --data-urlencode 'pageSize=100'
```

3. 筛选**硬字幕**资源（规则与 add-anime 第 3 步相同）：**先找 `[ANi]`**，**每一集**都用它自己对应的 `href` 打开发布页确认简介里有 `Subtitle: HardSub`——同一字幕组上一集是硬字幕不能推断这一集也是；同一集有普通版、V2 等多个版本时逐个检查，选确认有 `Subtitle: HardSub` 的版本（如第 4 话普通版没有、V2 有，就选 V2）；只有 ANi 没有该集资源、发布页无法确认硬字幕、或用户另有要求时，才改用标题含 `内嵌` / `硬字幕` 的其他组，并排除 `内封`、`外挂`、`软字幕`、`RAW`、`生肉`、`无字幕`。优先沿用该 playlist 已有 `items[].sourceGroup`（取最近的非空值，默认按 ANi 优先）。识别每条资源的集数。
4. 与 `items[].episode` 比较：找出**集数大于当前最大集数**的新集。可能有 0 集、1 集或多集。
5. 没有新集 → 记录「无更新」。

## 3. 处理新集（每次只处理一集，整批容错）

有新集时，按集数从小到大，**一集一集完整处理**（一集走完「选种 → 下载 → 转码 → 校验 → 放好 → 原子更新 JSON → 清理 tmp」后再开始下一集），复用 add-anime 的步骤 3~9（选源同样 ANi 优先并**逐集**用 `href` 确认 `Subtitle: HardSub`，下载默认用 `.torrent` 直链 + `aria2.addTorrent`，不要默认用磁力链接；磁力仅作最后兜底，3 分钟仍 `0.0MB` 立即清理换源）：

- **每集独立状态目录**：`tmp/<ITEM_TS>/` 里保存 `meta.env`（`ITEM_TS`、`EP`、`PLAYLIST_ID`、`BGM_ID`、`HREF`、`TORRENT_URL`、`SOURCE_GROUP`、`SOURCE_TITLE`、`GID` 等）、`gid`、`source.torrent`，每个新 shell 先 `source tmp/<ITEM_TS>/meta.env`，避免重复输入标题 / 链接，出问题可追溯。
- **下载等待**：BT 慢种不等于死种，进度持续增长就继续等；用 `ARIA2_WAIT_TIMEOUT=3600 bash scripts/aria2_wait.sh "$GID"` 限时等待。超过 1 小时且离完成还很远，或进度长时间不增长时才换源 / 跳过。退出码非 0 时用 `aria2.tellStatus` 区分任务失败、超时仍有进度、RPC 不可用。
- **批次容错（重要）**：
  - 某集有意外问题（无硬字幕资源、种子拿不到、下载 / 转码失败、校验不过等）→ **跳过本集并记录到 `ap-ai-memory/issues.md`**（写明番剧、集数、原因、已尝试办法、残留路径），继续处理后面的集，**不要因为单集问题中断整批**，整批结束后统一汇报。
  - 系统性问题（aria2 RPC 多次重试仍不可用、磁盘满、ffmpeg 等工具缺失）→ **立即停止整批并汇报**，不要继续空转。
- 用户可能指定处理顺序（如先做最新集第 9 集，再回头补其他集）：按用户指定顺序逐集处理，最后 `items` 仍按集数排序。
- 目录与 playlist 沿用已有的 `items[].id` 前缀时间戳规则：新 item 用**当前时间**生成新的 `ITEM_TS`（`TZ=Asia/Shanghai date +%y%m%d%H%M%S`），文件名 `<ITEM_TS>-第N话-<清洗后的本集标题>.mp4`，放进已有的 `<DIR_TS>-<标题>/` 目录；封面不换。
- item 尽量带上可选字段 `sourceGroup` / `sourceTitle`，方便后续继续沿用同一字幕组与溯源（V2 等版本信息保留在 `sourceTitle` 里）。
- 集数识别有歧义（例如合集、SP、总集篇）→ 跳过并记录，在汇报里说明，不要猜。
- 每集固定校验（详见 `AGENTS.md` 第 9 节）：目标文件不存在（不覆盖已有集）→ ffprobe 时长误差 < 1 秒 / 高 360 / h264+aac / 有音轨 → JSON 无重复集数 → 原子写入后 `/api/library` 返回正确 → HEAD 返回 200 → 清理 aria2 记录和 `tmp/<ITEM_TS>/`。校验不过不要写入 `library.json`。
- 多集更新耗时较长（2 核 VPS 单集转码约 11~13 分钟，转码是主要瓶颈）：每完成一集可以简短说明进度，但不要为此开并行任务。
- 每集追加后原子写回 `library.json`（`.tmp` + `mv`），更新 `updatedAt`。

## 4. 标记完结

某番组满足以下任一条件时把它的 `status` 改为 `"finished"`：

- Bangumi 明确显示已完结 / 已完结放送；
- `totalEpisodes` 已知（注意按交叉核对后的可信值，不盲信 `total_episodes`）且 `items` 里已有 `episode >= totalEpisodes` 的集。

不确定时（包括只是过了放送日但还没出资源）保持 `"airing"`，并在汇报里说明。

## 5. 汇报与记忆

用中文给一个简短汇总，例如：

```
本次检查了 3 部连载番组：
- 《A》：已添加第 5 话（ANi，1080P 单集种子 350MB，360p 成片 51MB / 23:46）
- 《B》：无更新
- 《C》：总集数已满，已标记为完结
```

若有失败 / 缺资源 / 跳过 / 改用其他字幕组的项，单独列出原因；失败的残留 `tmp/<ITEM_TS>/` 路径也要列出。汇报前把本次工作记录追加到 `ap-ai-memory/worklog.md`，异常写入 `ap-ai-memory/issues.md`，新确认的偏好写入 `ap-ai-memory/preferences.md`（格式见 `AGENTS.md` 第 10 节）。
