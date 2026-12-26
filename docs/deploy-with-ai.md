# 在 VPS 上用 AI 部署 AniParty（给 VPS 上 AI 的执行手册）

> 读者：VPS 上的 AI 助手（例如 opencode）。用户会对你说：
> 「部署这个项目：https://github.com/haruki1953/ani-party」，并让你阅读本手册。
>
> 本手册用于**首次部署与更新部署**。部署完成后，日常维护（加番剧、追番更新等）请遵守应用根目录里的 `AGENTS.md` 与 `.opencode/skills/`，不套用本手册的安装权限。

## 0. 硬性约束

1. **只使用 GitHub Release 的预构建包**。VPS 上禁止任何构建：不要 `git clone` 后构建，不要安装 Go / Node / pnpm / npm / pip / 编译器等开发工具链。
2. **绝不覆盖或删除已有数据**：`ap_public_data/library.json`（仅首次不存在时创建空库）、`ap_public_file/media/`、`ap_data/`（`chat.jsonl` 永不删改）、`tmp/`、`ap-ai-memory/`（VPS 侧 AI 的持久记忆：偏好 / 意外问题 / 工作记录）里已有的内容都保留。不要从仓库复制 `library.json`（可能带本地预览数据）。
3. **不配置 nginx / 域名 / HTTPS / 证书 / 云安全组**。后端只监听 `127.0.0.1:61225`；对外访问由用户自己的 nginx / Caddy 反代，完成后提醒用户即可。
4. 需要 root 的操作（写 systemd、装系统包）：当前用户是 root 或有 `sudo` 就执行；没有权限时输出准确命令清单让用户执行，不要假装修好。
5. 不要把 `rpc-secret` 等密钥打印到汇报里，不要把密钥写进仓库。
6. 完成后用中文简短汇报；做不了的、缺失的、需要用户手动处理的项如实列出。

## 1. 确认环境与安装参数

| 项 | 默认值 | 说明 |
| --- | --- | --- |
| 应用目录 `APP_DIR` | `/opt/aniparty`（用户指定则用指定路径） | 程序文件 + 数据目录都放这里 |
| 运行用户 | 当前用户（root 部署即 `root`） | systemd 的 `User` / `Group`；以后日常维护的 opencode 必须用同一用户 |
| 监听地址 | `127.0.0.1:61225` | 写进 systemd 的 `AP_ADDR`；只监听本机 |
| systemd 服务名 | `aniparty.service` | |

> **给 AI 的变量提示**：下面的命令使用 `APP_DIR`、`TMP_DIR` 等 shell 变量。opencode 等工具每次执行命令常常是新的 shell，变量不会保留到下一次调用；请在每个代码块开头按实际值重新设置（下文各块已尽量自带赋值），或直接把变量替换成实际路径。
>
> 命令以 `root` 执行书写；如果不是 root 但有 `sudo`，写 `/etc/systemd/system/` 与 `systemctl` 等命令前加 `sudo`。

```bash
set -euo pipefail
uname -s   # 应为 Linux
uname -m   # 应为 x86_64
id -un
command -v curl tar sha256sum bash systemctl || true
APP_DIR="${APP_DIR:-/opt/aniparty}"
```

- 如果系统不是 Linux x86_64 或没有 systemd：停止，告诉用户当前只提供 Linux amd64 + systemd 的发布包。
- 如果 `$APP_DIR/aniparty-server` 已存在（已有安装）：这是**更新部署**，跳到第 7 节。

## 2. 下载并校验最新 Release

只有用户已在 GitHub 上点过 **Publish** 的正式 Release 才能被 `latest` 取到（Draft 不算）。

```bash
TMP_DIR="/tmp/aniparty-release-download"
rm -rf "$TMP_DIR"
mkdir -p "$TMP_DIR"
BASE="https://github.com/haruki1953/ani-party/releases/latest/download"
curl -fL --retry 3 -o "$TMP_DIR/aniparty-linux-amd64.tar.gz" "$BASE/aniparty-linux-amd64.tar.gz"
curl -fL --retry 3 -o "$TMP_DIR/SHA256SUMS" "$BASE/SHA256SUMS"
(cd "$TMP_DIR" && sha256sum -c SHA256SUMS)
```

- 校验必须通过才能继续；失败就停止并说明原因。
- 如果 `latest` 返回 404：说明还没有已发布的 Release，停止并告诉用户。
- 如果 GitHub 下载失败：可尝试 `curl -fsSL https://api.github.com/repos/haruki1953/ani-party/releases/latest` 查看发布信息；仍然不行，请用户手动下载 `aniparty-linux-amd64.tar.gz` 与 `SHA256SUMS` 上传到机器上，不要改为源码构建。

## 3. 解压与初始化目录

```bash
APP_DIR="${APP_DIR:-/opt/aniparty}"
TMP_DIR="/tmp/aniparty-release-download"
mkdir -p "$APP_DIR"
tar --no-same-owner -xzf "$TMP_DIR/aniparty-linux-amd64.tar.gz" -C "$APP_DIR"
cd "$APP_DIR"
chmod 755 aniparty-server scripts/*.sh
cat VERSION
rm -rf "$TMP_DIR"
```

确认这些文件齐全（缺文件就停止）：

- `aniparty-server`
- `ap_public_dist/index.html`
- `AGENTS.md`
- `.opencode/skills/add-anime/SKILL.md`、`.opencode/skills/update-anime/SKILL.md`
- `scripts/aria2_wait.sh`、`scripts/transcode_360p.sh`
- `VERSION`

创建缺失的数据目录，**仅在 `library.json` 不存在时**创建空库：

```bash
APP_DIR="${APP_DIR:-/opt/aniparty}"
cd "$APP_DIR"
mkdir -p ap_public_data ap_public_file/media ap_data tmp ap-ai-memory
if [ ! -f ap_public_data/library.json ]; then
  now="$(TZ=Asia/Shanghai date +%Y-%m-%dT%H:%M:%S+08:00)"
  printf '{"version":1,"updatedAt":"%s","playlists":[]}\n' "$now" > ap_public_data/library.json.tmp
  mv ap_public_data/library.json.tmp ap_public_data/library.json
fi
```

- `ap-ai-memory/` 是部署后 AI 日常维护用的持久记忆目录（`preferences.md` / `issues.md` / `worklog.md`，由 AI 按应用根目录 `AGENTS.md` 自行创建和追加），不在发布包内；已有内容不要覆盖或删除。

- 发布包里的前端访问口令（如果启用了）已由构建写入 `ap_public_dist/index.html`，不需要也不会去改它。

## 4. 配置 systemd 并启动

写入 `/etc/systemd/system/aniparty.service`（把 `User` / `Group` 换成实际运行用户，`WorkingDirectory` / `ExecStart` 换成实际 `$APP_DIR`；root 部署就写 `root`）：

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

- 若该 unit 已存在：更新 `WorkingDirectory` / `ExecStart` / `AP_ADDR` 为实际值，保留用户的其他自定义项，不要整份覆盖。

```bash
systemctl daemon-reload
systemctl enable --now aniparty
systemctl restart aniparty
sleep 1
systemctl is-enabled aniparty && systemctl is-active aniparty
curl -fsS --retry 10 --retry-delay 1 --retry-connrefused http://127.0.0.1:61225/api/health
curl -sS -o /dev/null -w '%{http_code}\n' http://127.0.0.1:61225/   # 应输出 200
journalctl -u aniparty -n 50 --no-pager                            # 启动失败时排查
```

- 后端应只监听 `127.0.0.1:61225`，**不要**改成 `0.0.0.0` 或公网监听，也不要改动防火墙 / 云安全组。
- 提醒用户：请自行用 nginx / Caddy 把 HTTPS 域名反代到 `http://127.0.0.1:61225`。反代注意 `/ws` 需要 WebSocket 的 `Upgrade` / `Connection` 头（HTTP/1.1），`/file/` 建议关闭代理缓冲并保留 Range。

## 5. 按需检查、安装并配置 ffmpeg / aria2

看片和聊天**不需要**它们；只有后续让 AI 在 VPS 上添加番剧、跟进更新（`add-anime` / `update-anime` 技能）才需要。默认检查并安装配置；没有权限或安装失败时不要卡住主流程，把缺失项和手动命令写入汇报。

检查：

```bash
command -v ffmpeg ffprobe aria2c curl
```

按系统包管理器安装（root 直接执行，非 root 加 `sudo`；只执行实际匹配的分支）：

```bash
if command -v apt-get >/dev/null 2>&1; then
  apt-get update && apt-get install -y ffmpeg aria2 curl
elif command -v dnf >/dev/null 2>&1; then
  # ffmpeg 可能需 rpmfusion / EPEL；装不上就如实汇报，不要卡住主流程
  dnf install -y ffmpeg aria2 curl
elif command -v yum >/dev/null 2>&1; then
  yum install -y ffmpeg aria2 curl
elif command -v apk >/dev/null 2>&1; then
  apk add --no-cache ffmpeg aria2 curl
else
  echo "未识别的包管理器，请手动安装 ffmpeg、aria2、curl 并在汇报中说明"
fi
```

- 安装失败或仓库里没有 ffmpeg：不要花太久折腾，记录缺失项与已尝试的命令，继续完成站点自检与汇报。

验证 ffmpeg 带 H.264 / AAC 编码器：

```bash
ffmpeg -hide_banner -encoders 2>/dev/null | grep -E 'libx264|[[:space:]]aac[[:space:]]'
```

### 配置 aria2 JSON-RPC 常驻

skill 通过 `http://127.0.0.1:6800/jsonrpc` 调 aria2；`scripts/aria2_wait.sh` 会从 `$HOME/.aria2/aria2.conf`、`$HOME/.config/aria2/aria2.conf`、`/etc/aria2/aria2.conf` 读取 `rpc-secret`。

- 维护 AI（opencode）和 aria2 必须是同一个用户 / 同一个 `$HOME`（root 部署时配置文件就是 `/root/.aria2/aria2.conf`）。
- **跨域**：`rpc-allow-origin-all=true` 让 aria2 返回 `Access-Control-Allow-Origin: *`，供用户在本地浏览器用 AriaNg（经 SSH 端口映射访问 VPS `127.0.0.1:6800`）等网页工具直接调用 JSON-RPC。仍保持 `rpc-listen-all=false`（只监听 VPS 本机，不开放 6800 到公网）。
- 先检查是否已有可用的 aria2 RPC（`ss -ltnp | grep 6800` 或请求 `http://127.0.0.1:6800/jsonrpc`）以及已有配置：**已有则复用，只补齐缺失项（包括 `rpc-allow-origin-all=true`），不要整份覆盖、不要更换已有 `rpc-secret`**。修改配置后执行 `systemctl restart aria2` 使其生效。
- 只有配置文件不存在（或确实缺少 RPC 项）时才创建 / 补齐。已有文件先备份，再用编辑工具补上缺少的键；下面的整段写入命令仅用于**新建**：

```bash
mkdir -p "$HOME/.aria2"
SECRET="$(head -c 16 /dev/urandom | od -An -tx1 | tr -d ' \n')"
cat > "$HOME/.aria2/aria2.conf" <<EOF
enable-rpc=true
rpc-listen-all=false
rpc-allow-origin-all=true
rpc-listen-port=6800
rpc-secret=${SECRET}
continue=true
max-concurrent-downloads=1
EOF
chmod 600 "$HOME/.aria2/aria2.conf"
```

- 让它开机常驻（没有现成 aria2 服务时，新建 `/etc/systemd/system/aria2.service`；`ExecStart` 路径用 `command -v aria2c` 的实际路径，用户与 conf 路径按实际替换）：

```ini
[Unit]
Description=aria2 JSON-RPC daemon
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=root
ExecStart=/usr/bin/aria2c --conf-path=/root/.aria2/aria2.conf
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
```

```bash
systemctl daemon-reload
systemctl enable --now aria2
```

- 验证 RPC（不要把 secret 打印出来）：

```bash
SECRET="$(grep -E '^[[:space:]]*rpc-secret[[:space:]]*=' "$HOME/.aria2/aria2.conf" | tail -n 1 | cut -d= -f2- | tr -d '[:space:]"')"
curl -fsS http://127.0.0.1:6800/jsonrpc -H 'Content-Type: application/json' \
  -d "{\"jsonrpc\":\"2.0\",\"id\":\"deploy-check\",\"method\":\"aria2.getVersion\",\"params\":[\"token:${SECRET}\"]}"
```

返回内容含 `version` 即成功。

再验证跨域响应头（模拟本地浏览器 AriaNg 经 `file://` 发起的跨域请求；应输出 `Access-Control-Allow-Origin: *`）：

```bash
curl -fsS -D - -o /dev/null http://127.0.0.1:6800/jsonrpc \
  -H 'Origin: null' -H 'Content-Type: application/json' \
  -d "{\"jsonrpc\":\"2.0\",\"id\":\"cors-check\",\"method\":\"aria2.getVersion\",\"params\":[\"token:${SECRET}\"]}" \
  | grep -i '^Access-Control-Allow-Origin:'
```

## 6. 首次部署完成后的自检与汇报

检查：版本（`cat "$APP_DIR/VERSION"` 或 `cd "$APP_DIR" && cat VERSION`）、应用目录、服务是否已启用并运行、`/api/health`、首页状态码、ffmpeg / aria2 状态。然后向用户汇报，例如：

```text
部署完成：
- 版本：v0.1.0，目录：/opt/aniparty，服务：aniparty（root，已开机自启）
- 健康检查：{"ok":true}；http://127.0.0.1:61225/ 返回 200（仅监听本机）
- 工具：ffmpeg 6.x 可用；aria2c 1.37 可用，JSON-RPC 127.0.0.1:6800 已验证
- 需要你手动完成：用 nginx / Caddy 将 https://<你的域名> 反代到 http://127.0.0.1:61225
  （/ws 需要 WebSocket Upgrade 头，/file/ 建议关闭代理缓冲）
- 之后：日常维护按应用目录的 AGENTS.md；更新版本时说「更新部署」即可
```

若有缺失、失败或需要用户手动执行的命令，单独列清楚。

## 7. 更新部署（已有安装）

用户说「更新部署」时执行：

1. 确定应用目录与服务名：从 `systemctl cat aniparty` 的 `WorkingDirectory` 读取（用户有指定则用指定值）；找不到就问用户，不要猜着写。记下当前版本（旧安装可能没有 `VERSION` 文件）：

   ```bash
   APP_DIR="<第 1 步确定的应用目录>"
   OLD_VERSION="$(cat "$APP_DIR/VERSION" 2>/dev/null || echo unknown)"
   echo "当前版本: $OLD_VERSION"
   ```

2. 按第 2 节下载并校验最新 Release。解压覆盖**之前**先从包里读出目标版本，判断是否需要更新：

   ```bash
   TMP_DIR="/tmp/aniparty-release-download"
   NEW_VERSION="$(tar -xzOf "$TMP_DIR/aniparty-linux-amd64.tar.gz" VERSION)"
   echo "新版本: $NEW_VERSION"
   ```

   如果 `NEW_VERSION` 与 `OLD_VERSION` 相同且用户没有要求强制重装：告诉用户已是最新版本，询问是否仍然覆盖重装。

3. 覆盖程序文件（发布包不含任何数据目录，直接解压到应用目录即可）：

   ```bash
   APP_DIR="<第 1 步确定的应用目录>"
   TMP_DIR="/tmp/aniparty-release-download"
   tar --no-same-owner -xzf "$TMP_DIR/aniparty-linux-amd64.tar.gz" -C "$APP_DIR"
   chmod 755 "$APP_DIR/aniparty-server" "$APP_DIR"/scripts/*.sh
   rm -rf "$TMP_DIR"
   cat "$APP_DIR/VERSION"
   ```

   发布包只包含 `aniparty-server`、`ap_public_dist/`、`AGENTS.md`、`.opencode/`、`scripts/`、`VERSION`；**不要**手动删除或覆盖 `ap_public_data/`、`ap_public_file/`、`ap_data/`、`tmp/`、`ap-ai-memory/`。

4. 重启并验证：

   ```bash
   systemctl restart aniparty
   sleep 1
   systemctl is-active aniparty
   curl -fsS --retry 10 --retry-delay 1 --retry-connrefused http://127.0.0.1:61225/api/health
   curl -sS -o /dev/null -w '%{http_code}\n' http://127.0.0.1:61225/
   journalctl -u aniparty -n 50 --no-pager   # 失败时排查
   ```

5. 汇报：旧版本 → 新版本、服务状态、首页状态码、数据目录未改动。如果服务起不来，如实报告日志中的错误，不要删除数据，也不要尝试自行构建。

## 8. 明确不要做的事

- 不在 VPS 上构建、不装 Go / Node / pnpm 等开发环境、不从源码运行、不用 `git clone` 的源码当发布包。
- 不修改或删除 `ap_public_data/`（已有 `library.json` 除了日常维护流程外不重写）、`ap_public_file/`、`ap_data/`、`tmp/`、`ap-ai-memory/` 中已有数据。
- 不修改 `ap_public_dist/index.html` 里的访问口令 / 备注配置（已由构建确定）。
- 不配置 nginx / 域名 / HTTPS / 证书，不改云安全组，不把监听地址改成 `0.0.0.0`。
- 不打印、不记录任何 `rpc-secret` 等密钥。
- 部署完成后不要套用本手册的安装权限去做日常维护；日常维护以应用目录的 `AGENTS.md` 与 `.opencode/skills/` 为准。
