# AniParty 部署说明

核心原则：**构建只在 i3 或 GitHub Actions 进行，VPS 只负责运行**。VPS 上永远不安装 Go / Node / pnpm 等开发环境，也不执行构建；只使用预构建产物。

> **推荐部署方式**：把 GitHub Release 的预构建包交给 VPS 上的 AI 自动安装与更新，见仓库 [`docs/deploy-with-ai.md`](../docs/deploy-with-ai.md) 和根 `README.md` 的「在 VPS 上用 AI 部署」。本文件说明人工上传 / 离线构建的方式，作为备选与参考。

```
aniparty-deploy-files/
├─ README.md                              # 本文件
├─ about-opencode/                        # 给 VPS 上的 opencode（AI）用的文件
│  ├─ AGENTS.md                           #   VPS 侧运维约定
│  ├─ .opencode/skills/                   #   add-anime、update-anime 技能
│  └─ scripts/                            #   aria2_wait.sh、transcode_360p.sh
├─ server-systemd-service/
│  └─ aniparty.service                    # systemd 服务模板
└─ 【让vps上的opencode自己安装本项目的提示词】.md
```

## 一、在 i3 上构建发布包（离线备选）

平时发版由 GitHub Actions 在 `v*` tag 上构建并创建 Draft Release（附件 `aniparty-linux-amd64.tar.gz`、`SHA256SUMS`，正文取自 `CHANGELOG.md` 对应版本小节，由自然人在 GitHub 网页确认后 Publish），不需要本地构建。需要离线打包时再在仓库根目录执行（PowerShell）：

```powershell
powershell -ExecutionPolicy Bypass -File scripts\build-release.ps1
# 需要启用前端访问口令时（64 位十六进制 SHA-256）：
powershell -ExecutionPolicy Bypass -File scripts\build-release.ps1 -AccessHash <sha256> -AccessNote "遇到问题请联系管理员"
```

脚本会：

1. 在 `aniparty-ui-vue3/` 执行 `pnpm build`，产物输出到 `aniparty-server-go/ap_public_dist/`。
2. 在 `aniparty-server-go/` 交叉编译 `GOOS=linux GOARCH=amd64 CGO_ENABLED=0` 的 `aniparty-server`（跑 go 前需要先在同一个命令行会话设置 `http_proxy` / `https_proxy`，见根目录 `AGENTS.md`）。
3. 组装 `release/` 目录（**只含程序文件，不含任何数据目录**）：

```
release/
├─ aniparty-server
├─ ap_public_dist/
├─ AGENTS.md          # ← about-opencode/AGENTS.md
├─ .opencode/         # ← about-opencode/.opencode/
└─ scripts/           # ← about-opencode/scripts/
```

## 二、首次部署

假设 VPS 上的应用目录是 `/home/opencode/aniparty1225`（按实际用户与路径替换）。

1. 把 `release/` 里的内容上传到应用目录（注意 `.opencode` 是隐藏目录，要单独传）：

```bash
# 在 i3 上执行（示例）
scp release/aniparty-server release/AGENTS.md user@vps:~/aniparty1225/
scp -r release/ap_public_dist release/.opencode release/scripts user@vps:~/aniparty1225/
```

2. 在 VPS 上准备目录与权限，并放入初始 `library.json`（用空播放列表模板，不要带本地预览数据）：

```bash
cd ~/aniparty1225
chmod +x aniparty-server scripts/*.sh
mkdir -p ap_public_data ap_public_file/media ap_data tmp ap-ai-memory
# 若 ap_public_data/library.json 不存在，创建初始内容：
# {"version":1,"updatedAt":"2026-12-25T00:00:00+08:00","playlists":[]}
```

3. 安装 systemd 服务：把 `server-systemd-service/aniparty.service` 复制为 `/etc/systemd/system/aniparty.service`，把里面的 `User`、`Group`、`WorkingDirectory`、`ExecStart` 改成实际的用户与目录（建议和运行 opencode 的用户保持一致，这样 AI 写入数据目录不会有权限问题）：

```bash
sudo cp server-systemd-service/aniparty.service /etc/systemd/system/aniparty.service
sudo systemctl daemon-reload
sudo systemctl enable --now aniparty
sudo systemctl status aniparty
```

4. 验证：

```bash
curl http://127.0.0.1:61225/api/health      # 应返回 {"ok":true}
```

浏览器访问 `http://<VPS 公网 IP>:61225/`。若打不开，检查 VPS 防火墙 / 云服务商安全组是否放行 61225 端口。

> 也可以把 `【让vps上的opencode自己安装本项目的提示词】.md` 里的话粘贴给 VPS 上的 opencode，让它按提示完成安装与自检。

## 三、更新部署

**推荐**：下载 GitHub Release 最新的 `aniparty-linux-amd64.tar.gz` 与 `SHA256SUMS`（或直接让 VPS 上的 AI 按 [`docs/deploy-with-ai.md`](../docs/deploy-with-ai.md) 执行），校验后解压覆盖程序文件到应用目录（只覆盖 `aniparty-server`、`ap_public_dist/`、`AGENTS.md`、`.opencode/`、`scripts/`、`VERSION`，不会碰到 `ap_public_data/`、`ap_public_file/`、`ap_data/`、`tmp/`、`ap-ai-memory/`），然后重启服务。

**离线方式**：在 i3 上修改代码后重新执行 `scripts\build-release.ps1`（需要的话带 `-AccessHash` / `-AccessNote`），上传覆盖程序文件到应用目录，然后重启服务：

```bash
sudo systemctl restart aniparty
curl http://127.0.0.1:61225/api/health
```

> VPS 上的 opencode 可以按用户要求执行 `systemctl restart aniparty`，但**不要**让它执行任何构建命令。日常维护不装依赖；首次部署 / 更新按 `docs/deploy-with-ai.md` 才允许安装 ffmpeg / aria2 等运行工具。

## 四、前端访问口令（可选）

- 在 `aniparty-ui-vue3/index.html` 里设置 `window.__AP_ACCESS_HASH__` 为口令的 SHA-256（小写十六进制），构建时写入产物；或在本地构建发布包时用 `-AccessHash <hash>` 注入到 `release/ap_public_dist/index.html`。GitHub Actions 构建直接使用仓库 `index.html` 里已提交的值（要启用就在打 tag 前改好并提交）。
- 同文件的 `window.__AP_ACCESS_NOTE__` 是口令页底部显示的一句话（纯文本、可换行，一般写管理员联系方式，留空不显示）；构建发布包时可用 `-AccessNote "<提示语>"` 注入。
- 口令留空 `""` 即关闭。
- 直接修改 VPS 上 `ap_public_dist/index.html` 也能临时生效，但**下次部署前端时会被覆盖**。改完 `library.json` 里的数据不会影响它。
- 再次强调：这是纯前端门帘，不是安全机制，后端接口仍然公开可访问。

## 五、说明

- 默认端口 `61225`（监听地址用 systemd 的 `Environment=AP_ADDR=127.0.0.1:61225` 或 `-addr` 修改，模板默认只监听本机，对外由 nginx / Caddy 反代）；要 80 / 443 或 HTTPS 请在前面加反向代理（本期未包含）。
- **建议生产环境套 HTTPS**（如 Caddy / Nginx 反代到 `127.0.0.1:61225`）：浏览器的「桌面通知」与「本地视频缓存（File System Access API）」都要求安全上下文（HTTPS 或 localhost），纯 HTTP 的公网 IP 下这两项不可用（本地缓存按钮会自动隐藏）。
- 查看服务日志：`sudo journalctl -u aniparty -f`。排查连通性可先 `curl http://127.0.0.1:61225/api/health`，再确认云服务商安全组 / 防火墙已放行 61225。
- 首次部署的 `library.json` 用空播放列表模板即可（`{"version":1,"updatedAt":"...","playlists":[]}`）；仓库里的 `library.json` 可能带本地预览数据（媒体文件不入库），不要直接照搬到 VPS。
- `scripts/*.sh` 使用 LF 换行；如在 Windows 上手动编辑过，请确认没有变成 CRLF（`sed -i 's/\r$//' scripts/*.sh`）。
- VPS 上运行 opencode 的用户需要能写 `ap_public_data/library.json`、`ap_public_file/media/`、`tmp/`、`ap-ai-memory/`（VPS 侧 AI 的持久记忆：偏好 / 意外问题 / 工作记录，不在发布包内、更新部署不覆盖），并能执行 `scripts/*.sh`、读取 aria2 配置里的 `rpc-secret`、使用 `ffmpeg` / `ffprobe` / `curl`。
