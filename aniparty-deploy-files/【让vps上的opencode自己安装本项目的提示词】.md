# 让 VPS 上的 opencode 自己安装本项目的提示词（人工上传方式）

> 这是「人工把构建好的 release 上传到 VPS 之后」使用的提示词。如果希望 VPS 上的 AI 直接从 GitHub Release 下载并自动安装 / 更新（推荐），请使用根 `README.md` 的「在 VPS 上用 AI 部署」入口和 `docs/deploy-with-ai.md`。

把下面分隔线之间的内容复制给 VPS 上的 opencode（先把 `<应用目录>` 换成你实际上传文件的目录，例如 `/opt/aniparty`）。

---

请帮我在这台 VPS 上安装并初始化 **AniParty** 项目。

项目文件已经上传到 `<应用目录>`，里面应该有：

- `aniparty-server`（Linux 可执行文件，Go 后端）
- `ap_public_dist/`（前端构建产物）
- `AGENTS.md`、`.opencode/skills/`、`scripts/`（给你阅读的项目维护说明、技能与脚本）
- `VERSION`（可能没有；有就用来记录版本）
- 可能还有 `ap_public_data/`、`ap_public_file/media/`、`ap_data/`、`tmp/`（数据目录，可能还不全）
- 可能还有 `server-systemd-service/aniparty.service`

如果本机缺少 `ffmpeg` / `ffprobe` / `aria2`，或 aria2 JSON-RPC 未配置好，请先按 https://github.com/haruki1953/ani-party/blob/main/docs/deploy-with-ai.md 第 5 节检查、安装并配置。

请按下面的步骤做：

1. 先阅读应用目录里的 `AGENTS.md` 和 `.opencode/skills/` 下所有 `SKILL.md`，了解这个项目和你的维护职责（那是部署完成后的日常维护规则）。
2. 检查上述文件是否齐全；给可执行文件加权限：`chmod 755 aniparty-server scripts/*.sh`。
3. 创建缺失的目录：`ap_public_data/`、`ap_public_file/media/`、`ap_data/`、`tmp/`。
   如果 `ap_public_data/library.json` 不存在，创建空库，内容为：
   `{"version":1,"updatedAt":"<当前 Asia/Shanghai 时间的 ISO 8601，如 2026-12-25T12:00:00+08:00>","playlists":[]}`
   已存在则绝对不要覆盖；不要从别处复制可能带预览数据的 `library.json`。
4. 用 systemd 安装并启动服务：
   - 复制 `server-systemd-service/aniparty.service`（若目录里没有，就按 `AGENTS.md` 中的示例）到 `/etc/systemd/system/aniparty.service`；
   - 把里面的 `User`、`Group`、`WorkingDirectory`、`ExecStart` 改成这台机器上实际的用户与本项目目录（opencode 与 aniparty 服务用同一个用户，例如 root 部署就写 root）；
   - 设置 `Environment=AP_ADDR=127.0.0.1:61225`（只监听本机，不要暴露到公网）；
   - 执行 `systemctl daemon-reload && systemctl enable --now aniparty`，再用 `systemctl status aniparty` 确认已启动。
5. 验证：`curl -fsS http://127.0.0.1:61225/api/health` 返回 `{"ok":true}`，`curl -sS -o /dev/null -w '%{http_code}\n' http://127.0.0.1:61225/` 返回 `200`。
   后端只监听 127.0.0.1:61225；**不要放行 61225 到公网**，也不要改云安全组，请告诉用户自行用 nginx / Caddy 把 HTTPS 域名反代到 `http://127.0.0.1:61225`（`/ws` 需要 WebSocket Upgrade 头，`/file/` 建议关闭代理缓冲）。
6. 完成后用中文告诉我：应用目录、版本（有 `VERSION` 就报）、服务状态、健康检查结果、ffmpeg / aria2 是否可用、需要我手动完成的事项（如反代）。

**硬性要求**：

- 不要执行任何构建命令（禁止 `go`、`node`、`pnpm`、`npm`、`pip`、编译等），不要从源码构建；除按上面的部署手册安装配置 `ffmpeg` / `aria2` / `curl` 外，不安装其他工具。
- 不要删除或覆盖已有数据：`ap_public_data/library.json`、`ap_public_file/media/`、`ap_data/` 里的内容都保留；`ap_data/chat.jsonl` 永远不要删改。
- 需要 `sudo` 的操作用 `sudo`；遇到做不了的事情就停下来告诉我原因。
- 不要打印 `rpc-secret` 等密钥。
