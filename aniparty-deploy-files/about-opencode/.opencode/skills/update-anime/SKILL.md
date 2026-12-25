---
name: update-anime
description: 当用户要求跟进番剧更新 / 检查有没有新集时使用。读取 library.json 中 status 为 airing 的条目，查 Bangumi 与 AnimeGarden，按 add-anime 流程（硬字幕优先 ANi 并用发布页确认 HardSub、下载 .torrent + aria2.addTorrent、转 360p）追加到 library.json，并标记已完结的番组。
---

# 跟进番剧更新

先读应用根目录的 `AGENTS.md`（硬规则）与 `.opencode/skills/add-anime/SKILL.md`（单集下载 / 转码 / 封面 / 原子写 JSON 的完整步骤）。下面所有相对路径都相对**应用根目录**。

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

   看最新话数 / 总集数 / 是否已完结（字段以实际返回为准）：记下 `totalEpisodes` 是否已满、是否已完结；如果确认完结，本轮处理完后把 `status` 改成 `"finished"`。

2. **AnimeGarden** 按条目 ID 搜资源（与 add-anime 第 3 步相同；不要加 `keywords=内嵌`，否则会漏掉 ANi 资源）：

```bash
curl -sS -G 'https://api.animes.garden/resources' \
  --data-urlencode "subject=${BGM_ID}" \
  --data-urlencode 'type=动画' \
  --data-urlencode 'pageSize=100'
```

3. 筛选**硬字幕**资源（规则与 add-anime 第 3 步相同）：**先找 `[ANi]`**，用资源 `href` 打开发布页确认简介里有 `Subtitle: HardSub`；只有 ANi 没有该集资源、发布页无法确认硬字幕、或用户另有要求时，才改用标题含 `内嵌` / `硬字幕` 的其他组，并排除 `内封`、`外挂`、`软字幕`、`RAW`、`生肉`、`无字幕`。优先沿用该 playlist 已有 `items[].sourceGroup`（取最近的非空值，默认按 ANi 优先）。识别每条资源的集数。
4. 与 `items[].episode` 比较：找出**集数大于当前最大集数**的新集。可能有 0 集、1 集或多集。
5. 没有新集 → 记录「无更新」。

## 3. 处理新集（每次只处理一集）

有新集时，按集数从小到大，**一集一集完整处理**（一集走完「选种 → 下载 → 转码 → 校验 → 放好 → 原子更新 JSON → 清理 tmp」后再开始下一集），复用 add-anime 的步骤 3~9（选源同样 ANi 优先并用 `href` 确认 `Subtitle: HardSub`，下载默认用 `.torrent` 直链 + `aria2.addTorrent`，不要默认用磁力链接；磁力仅作最后兜底，3 分钟仍 `0.0MB` 立即清理换源）：

- 用户可能指定处理顺序（如先做最新集第 9 集，再回头补其他集）：按用户指定顺序逐集处理，最后 `items` 仍按集数排序。
- 目录与 playlist 沿用已有的 `items[].id` 前缀时间戳规则：新 item 用**当前时间**生成新的 `ITEM_TS`（`TZ=Asia/Shanghai date +%y%m%d%H%M%S`），文件名 `<ITEM_TS>-第N话-<清洗后的本集标题>.mp4`，放进已有的 `<DIR_TS>-<标题>/` 目录；封面不换。
- item 尽量带上可选字段 `sourceGroup` / `sourceTitle`，方便后续继续沿用同一字幕组与溯源。
- 集数识别有歧义（例如合集、SP、总集篇）→ 先问用户或跳过并在汇报里说明。
- 若新集没有硬字幕资源 → 不要擅自用软字幕，记下「缺硬字幕资源」并在汇报里告诉用户。
- 多集更新耗时较长：每完成一集可以简短说明进度，但不要为此开并行任务。
- 每集追加后原子写回 `library.json`（`.tmp` + `mv`），更新 `updatedAt`。

## 4. 标记完结

某番组满足以下任一条件时把它的 `status` 改为 `"finished"`：

- Bangumi 明确显示已完结 / 已完结放送；
- `totalEpisodes` 已知且 `items` 里已有 `episode >= totalEpisodes` 的集。

不确定时保持 `"airing"`，并在汇报里说明。

## 5. 汇报

用中文给一个简短汇总，例如：

```
本次检查了 3 部连载番组：
- 《A》：已添加第 5 话（ANi，1080P 单集种子 350MB，360p 成片 51MB / 23:46）
- 《B》：无更新
- 《C》：总集数已满，已标记为完结
```

若有失败 / 缺资源 / 跳过 / 改用其他字幕组的项，单独列出原因。
