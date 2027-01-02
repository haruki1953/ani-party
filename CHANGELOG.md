# 更新日志

本项目的版本变更记录，格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本号对应 Git tag 与 GitHub Release。

维护约定：
- 尚未发布的改动写在 `[Unreleased]` 下，分类使用「新增 / 变更 / 修复 / 移除 / 文档与运维」。
- 发版打 tag 前，把 `[Unreleased]` 改为 `[版本号] - YYYY-MM-DD`，并重新建一个空的 `[Unreleased]` 小节。

## [Unreleased]

## [v0.1.9] - 2027-01-02

### 变更
- 前端桌面布局适配较窄窗口：主界面最小宽度 890px，窄于该宽度时横向滚动；页面宽度小于 1100px 时顶栏隐藏 Logo 与 AniParty、收紧昵称按钮宽度，播放页改为纵向依次显示选集、播放列表详情（宽屏仍并排）。

### 修复
- 修复播放列表简介较长时左侧封面被强制拉伸变形的问题。
- 修复窗口窄于 890px 出现横向滚动条时同时出现多余纵向滚动条的问题。

### 文档与运维
- 补充低速重连在 Cloudflare 代理线路上的实测参考记录，并同步窄屏布局约定到 `AGENTS.md`。

## [v0.1.8] - 2027-01-01

### 变更
- 本地视频下载低速重连前增加等待：普通重连等 10 秒，连续无提速时按 20s、30s、40s、50s 递增（某次提速则清零回 10 秒），等待期间暂停速度采样并在选集进度处显示「等待重连 Ns」倒计时；止损从连续 2 次无提速放宽到连续 5 次。

## [v0.1.7] - 2026-12-31

### 新增
- 前端新增音量设置：默认 50%，可在设置页用滑块调整，用播放器原生控制条调整也会写回设置并持久化到 `localStorage.ap_settings`（临时静音不持久化）。

## [v0.1.6] - 2026-12-30

### 新增
- 前端接入 Vitest（`pnpm test` / `pnpm test:watch`），只测 `src/lib/` 纯 TS 逻辑：抽取 `downloadPolicy.ts` 覆盖低速重连判定与续传响应分类共 15 个用例。
- 发布 workflow 增加前端单元测试步骤（`pnpm test`）。

### 变更
- 本地视频下载支持低速重连：滑动多窗口检测到持续低速且明显低于本次峰值后，中断当前请求并用 `Range` 从已下载位置续传；重连有冷却与止损，服务器不支持 `Range` 时自动退回从头覆盖。

### 修复
- 修复下载中途关闭浏览器后，残留的 0 字节目标文件或 `.crswap` 临时文件被扫描目录误判为已缓存的问题（扫描时忽略并清理，播放解析空文件也回退服务器）。

### 文档与运维
- 同步方案文档、README 与 AGENTS 中的 Vitest 用法、低速重连行为与发布流程说明。

## [v0.1.5] - 2026-12-26

### 修复
- 点击下一集或播完自动切下一集时，不再自动滚动选集列表与外层页面（移除当前集 `scrollIntoView`）。

## [v0.1.4] - 2026-12-26

### 变更
- Release workflow 的 Draft Release 正文改为从 `CHANGELOG.md` 对应版本小节提取（缺少小节会失败），重跑更新 Draft 时同步更新说明，不再只依赖 `--generate-notes`。

### 文档与运维
- 完善根 `AGENTS.md` 与方案文档：补充 `ap-ai-memory/` 可写范围、发版工作区说明、转码与成片大小关键常量、运维文档同步规则；更新方案状态为 M5 已完成，统一“单次添加询问 vs 整批更新跳过记录”的表述。
- `meta.env` 模板补充 `PLAYLIST_ID`、`BGM_ID` 字段。

## [v0.1.3] - 2026-12-26

### 变更
- VPS 转码默认 CRF 从 28 调整为 24，继续使用 `medium` 预设；实测 `veryfast` 并不更快，不建议降低预设。
- 成片大小（原参考区间 40~90MB）只作参考：超过 100MB 或小于 20MB 都接受，不因大小重新转码；24 分钟理论大小上限约 117MB。
- 每集使用独立状态目录 `tmp/<ITEM_TS>/`，保存 `meta.env`、`gid`、`source.torrent` 等，方便跨命令复用与追溯。

### 文档与运维
- 沉淀 VPS 批量补集经验：慢种不等于死种与等待策略、单集问题跳过记录而系统性故障立即停止、每集固定校验清单、Bangumi 字段交叉核对、放送日期与资源发布时间分开看。
- 硬字幕逐集打开对应 `href` 确认 `Subtitle: HardSub`；同集多个版本（如普通版 / V2）逐个确认并保留版本信息。
- 新增 VPS 侧持久记忆目录 `ap-ai-memory/`（`preferences.md` / `issues.md` / `worklog.md`），不在发布包内，更新部署不覆盖。

## [v0.1.2] - 2026-12-26

### 文档与运维
- 完善 ANi 硬字幕优先与 `.torrent` 下载约定：硬字幕需用发布页 `Subtitle: HardSub` 确认，下载优先 `.torrent` + `aria2.addTorrent`，磁力仅作为最后兜底。
- 部署时 aria2 配置补齐 `rpc-allow-origin-all=true`，支持本地浏览器经 SSH 端口映射用 AriaNg 跨域访问。

## [v0.1.1] - 2026-12-25

### 文档与运维
- 完善 VPS 部署手册与 AI 运维约定（`docs/deploy-with-ai.md`、`about-opencode/AGENTS.md`）。
- README 的 VPS AI 部署提示词直接附上部署手册链接。

## [v0.1.0] - 2026-12-25

首个正式版本。

### 新增
- **后端（Go 单二进制）**：静态托管与 Range 请求、`/api/library`、`/api/health`、WebSocket 聊天室（历史补发最近 200 条、追加写入 `chat.jsonl`、限流、多标签页顶号只读）、在线用户与观看进度广播；附带 httptest 测试。
- **前端（Vue 3 + TypeScript + Vite）**：番剧库卡片网格、播放页（视频 + 信息卡 + 选集 / 曲目）、全局聊天室、在线用户列表与「同看」、明暗主题、新消息提醒（提示音 / 桌面通知 / 标题未读）、设置对话框、本地视频缓存、可选前端访问口令页。
- **设置项**：进入列表立即播放、播放内容列宽度、播完行为（暂停 / 单集循环 / 自动下一集 / 列表循环 / 随机播放）。
- **访问口令**：`index.html` 可配置 SHA-256 口令与口令页底部提示语 `__AP_ACCESS_NOTE__`。
- **部署与发布**：VPS 部署文件（`about-opencode/` 的 AGENTS、skills、aria2 / 转码脚本、systemd 模板）、本地发布包构建脚本 `scripts/build-release.ps1`、AI 部署与更新手册。
- **CI/CD**：GitHub Actions 在 `v*` tag 上自动检查、构建 linux/amd64 发布包并创建 Draft Release；支持 `workflow_dispatch` 试跑。
- **文档**：完整设计方案 `docs/plan/README.md`、项目 README、开发约定 `AGENTS.md`。

### 变更
- 默认端口统一为 `61225`；顶栏仅覆盖左侧主区域，右侧聊天栏上下贯通。
- 聊天输入区改为无边框底色直接输入；在线用户条目改为上下两排并放宽进度条。
- 设置对话框改为固定头部 + 中间滚动区 + 固定底栏。

### 修复
- 同一用户多标签页被顶号后，旧页面不再重连。
- 补齐 `data-*` 自定义变体，修复开关与单选框样式不生效。

[Unreleased]: https://github.com/haruki1953/ani-party/compare/v0.1.9...main
[v0.1.9]: https://github.com/haruki1953/ani-party/releases/tag/v0.1.9
[v0.1.8]: https://github.com/haruki1953/ani-party/releases/tag/v0.1.8
[v0.1.7]: https://github.com/haruki1953/ani-party/releases/tag/v0.1.7
[v0.1.6]: https://github.com/haruki1953/ani-party/releases/tag/v0.1.6
[v0.1.5]: https://github.com/haruki1953/ani-party/releases/tag/v0.1.5
[v0.1.4]: https://github.com/haruki1953/ani-party/releases/tag/v0.1.4
[v0.1.3]: https://github.com/haruki1953/ani-party/releases/tag/v0.1.3
[v0.1.2]: https://github.com/haruki1953/ani-party/releases/tag/v0.1.2
[v0.1.1]: https://github.com/haruki1953/ani-party/releases/tag/v0.1.1
[v0.1.0]: https://github.com/haruki1953/ani-party/releases/tag/v0.1.0
