# 让 VPS 上的 opencode 自己安装本项目的提示词（人工上传方式）

> 这是「人工把构建好的 release 上传到 VPS 之后」使用的提示词。如果希望 VPS 上的 AI 直接从 GitHub Release 下载并自动安装 / 更新（推荐），请使用根 `README.md` 的「在 VPS 上用 AI 部署」入口和 `docs/deploy-with-ai.md`。

把下面分隔线之间的内容复制给 VPS 上的 opencode（先把 `<应用目录>` 换成你实际上传文件的目录，例如 `/home/opencode/aniparty1225`）。

---

请帮我在这台 VPS 上安装并初始化 **AniParty** 项目。

项目文件已经上传到 `<应用目录>`，里面应该有：

- `aniparty-server`（Linux 可执行文件，Go 后端）
- `ap_public_dist/`（前端构建产物）
- `AGENTS.md`、`.opencode/skills/`、`scripts/`（给你阅读的项目维护说明、技能与脚本）
- 可能还有 `ap_public_data/`、`ap_public_file/media/`、`ap_data/`、`tmp/`（数据目录，可能还不全）
- 可能还有 `server-systemd-service/aniparty.service`

请按下面的步骤做：

1. 先阅读应用目录里的 `AGENTS.md` 和 `.opencode/skills/` 下所有 `SKILL.md`，了解这个项目和你的维护职责。
2. 检查上述文件是否齐全；给可执行文件加权限：`chmod +x aniparty-server` 和 `chmod +x scripts/*.sh`。
3. 创建缺失的目录：`ap_public_data/`、`ap_public_file/media/`、`ap_data/`、`tmp/`。
   如果 `ap_public_data/library.json` 不存在，创建初始文件，内容为：
   `{"version":1,"updatedAt":"<当前 Asia/Shanghai 时间的 ISO 8601，如 2026-12-25T12:00:00+08:00>","playlists":[]}`
4. 用 systemd 安装并启动服务：
   - 复制 `server-systemd-service/aniparty.service`（若目录里没有，就按 `AGENTS.md` 中的示例）到 `/etc/systemd/system/aniparty.service`；
   - 把里面的 `User`、`Group`、`WorkingDirectory`、`ExecStart` 改成这台机器上实际的用户与本项目目录（建议就用当前运行 opencode 的用户）；
   - 执行 `sudo systemctl daemon-reload && sudo systemctl enable --now aniparty`，再用 `systemctl status aniparty` 确认已启动。
5. 用 `curl http://127.0.0.1:61225/api/health` 验证服务返回 `{"ok":true}`。
   若机器开了防火墙，请检查 61225 端口是否放行；如果需要改动防火墙或安全组，把建议命令告诉我，不要擅自改。
6. 完成后用中文告诉我：项目目录、访问地址（`http://<公网IP>:61225/`）、服务状态、在线人数/聊天是否正常，以及有没有需要我手动处理的问题。

**硬性要求**：

- 绝对不要执行任何构建或安装依赖的命令（禁止 `go`、`node`、`pnpm`、`npm`、`pip`、`apt`、`yum` 等），也不要下载安装新工具。
- 不要删除或覆盖已有数据：`ap_public_data/library.json`、`ap_public_file/media/`、`ap_data/` 里的内容都保留；`ap_data/chat.jsonl` 永远不要删改。
- 需要 `sudo` 的操作用 `sudo`；遇到做不了的事情就停下来告诉我原因。
