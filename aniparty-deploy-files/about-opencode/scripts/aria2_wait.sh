#!/usr/bin/env bash
# 等待 aria2 任务完成：每 10 秒轮询 tellStatus，支持 followedBy 自动跟随。
#
# 用法：aria2_wait.sh <gid> [间隔秒，默认 10]
#
# 环境变量：
#   ARIA2_RPC             JSON-RPC 地址，默认 http://127.0.0.1:6800/jsonrpc
#   ARIA2_SECRET          rpc-secret；省略时尝试从 aria2 配置文件里读取 rpc-secret
#   ARIA2_CONF            显式指定 aria2 配置文件路径（如 /home/opencode/.aria2/aria2.conf）
#   ARIA2_WAIT_TIMEOUT    最大等待秒数，0 表示不限（默认 0）
#
# 退出码：0 下载完成；1 任务出错 / RPC 出错 / 超时 / 参数错误。
# 注意：添加 BT 任务时必须传 seed-time=0，否则下载完成后 aria2 会继续做种，
#       状态会长期停在 active 而不是 complete。
set -u

if [ $# -lt 1 ] || [ $# -gt 2 ]; then
  echo "用法: $0 <gid> [间隔秒=10]" >&2
  exit 1
fi

GID="$1"
INTERVAL="${2:-10}"
RPC="${ARIA2_RPC:-http://127.0.0.1:6800/jsonrpc}"
TIMEOUT="${ARIA2_WAIT_TIMEOUT:-0}"

case "$GID" in
  *[!A-Za-z0-9]*) echo "gid 格式不正确: $GID" >&2; exit 1 ;;
esac
case "$INTERVAL" in
  ''|*[!0-9]*) echo "间隔秒必须是正整数: $INTERVAL" >&2; exit 1 ;;
esac

command -v curl >/dev/null 2>&1 || { echo "缺少 curl" >&2; exit 1; }
command -v awk >/dev/null 2>&1 || { echo "缺少 awk" >&2; exit 1; }

find_secret() {
  if [ -n "${ARIA2_SECRET:-}" ]; then
    printf '%s' "$ARIA2_SECRET"
    return
  fi
  for conf in "${ARIA2_CONF:-}" "$HOME/.aria2/aria2.conf" "$HOME/.config/aria2/aria2.conf" "/etc/aria2/aria2.conf"; do
    [ -n "$conf" ] && [ -f "$conf" ] || continue
    line="$(grep -E '^[[:space:]]*rpc-secret[[:space:]]*=' "$conf" | tail -n 1)"
    if [ -n "$line" ]; then
      printf '%s' "${line#*=}" | sed 's/^[[:space:]]*//; s/[[:space:]]*$//; s/^"//; s/"$//'
      return
    fi
  done
}

SECRET="$(find_secret)"
if [ -z "$SECRET" ]; then
  echo "未找到 aria2 rpc-secret：请设置 ARIA2_SECRET 或 ARIA2_CONF 环境变量" >&2
  exit 1
fi

# 转义进 JSON 字符串
SECRET_JSON="$(printf '%s' "$SECRET" | sed 's/\\/\\\\/g; s/"/\\"/g')"

CURRENT="$GID"
START="$(date +%s)"

while :; do
  payload="{\"jsonrpc\":\"2.0\",\"id\":\"ap-wait\",\"method\":\"aria2.tellStatus\",\"params\":[\"token:${SECRET_JSON}\",\"${CURRENT}\",[\"gid\",\"status\",\"completedLength\",\"totalLength\",\"followedBy\",\"errorMessage\"]]}"
  if ! resp="$(curl -sS --max-time 15 -H 'Content-Type: application/json' -d "$payload" "$RPC" 2>&1)"; then
    echo "RPC 请求失败: $resp" >&2
    exit 1
  fi

  # 顶层 JSON-RPC 错误（如 gid 不存在、token 错误）
  if printf '%s' "$resp" | grep -q '"error"[[:space:]]*:[[:space:]]*{'; then
    echo "aria2 RPC 返回错误: $resp" >&2
    exit 1
  fi

  status="$(printf '%s' "$resp" | sed -n 's/.*"status":"\([^"]*\)".*/\1/p')"
  completed="$(printf '%s' "$resp" | sed -n 's/.*"completedLength":"\([0-9]*\)".*/\1/p')"
  total="$(printf '%s' "$resp" | sed -n 's/.*"totalLength":"\([0-9]*\)".*/\1/p')"
  followed="$(printf '%s' "$resp" | sed -n 's/.*"followedBy":\["\([^"]*\)".*/\1/p')"

  [ -n "$completed" ] || completed=0
  [ -n "$total" ] || total=0

  pct="--"
  if [ "$total" != "0" ]; then
    pct="$(awk -v c="$completed" -v t="$total" 'BEGIN { printf "%.1f%%", c * 100 / t }')"
  fi
  human="$(awk -v c="$completed" -v t="$total" 'BEGIN { printf "%.1fMB/%.1fMB", c / 1048576, t / 1048576 }')"

  echo "[$(TZ=Asia/Shanghai date +%H:%M:%S)] gid=${CURRENT} status=${status:-未知} ${human} (${pct})"

  case "$status" in
    complete)
      if [ -n "$followed" ]; then
        echo "元数据解析完成，跟随到新 gid=${followed}"
        CURRENT="$followed"
        sleep "$INTERVAL"
        continue
      fi
      echo "下载完成: gid=${CURRENT}"
      exit 0
      ;;
    error|removed)
      errmsg="$(printf '%s' "$resp" | sed -n 's/.*"errorMessage":"\([^"]*\)".*/\1/p')"
      echo "任务未完成: status=${status} errorMessage=${errmsg}" >&2
      exit 1
      ;;
  esac

  case "$TIMEOUT" in
    ''|*[!0-9]*) TIMEOUT=0 ;;
  esac
  if [ "$TIMEOUT" -gt 0 ]; then
    now="$(date +%s)"
    if [ $((now - START)) -ge "$TIMEOUT" ]; then
      echo "等待超时（${TIMEOUT}s），gid=${CURRENT} 仍处于 ${status:-未知} 状态" >&2
      exit 1
    fi
  fi

  sleep "$INTERVAL"
done
