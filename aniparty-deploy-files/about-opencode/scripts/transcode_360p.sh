#!/usr/bin/env bash
# 把视频转码为 360p 硬字幕 mp4：H.264(yuv420p) + AAC + faststart。
# 硬字幕已经烧在画面里，这里用 -sn 丢弃字幕流即可。
#
# 用法：transcode_360p.sh <输入文件> <输出文件.mp4> [crf，默认 24]
#
# 环境变量（一般不用改，按输出大小微调时再用）：
#   PRESET     x264 预设，默认 medium（2 核 VPS 实测 veryfast 并不更快，不建议降预设）
#   MAXRATE    视频最大码率，默认 550k
#   BUFSIZE    视频码率缓冲，默认 1100k
#   ABR        音频码率，默认 96k
#
# 目标：24 分钟一集约 40~90MB（medium + CRF 24 实测约 65MB），这只是参考：
#       成片 >100MB 或 <20MB 都接受，不要因为大小重新转码（单集重转要 11~13 分钟）。
#       理论上限：视频 maxrate 550k + 音频 96k，24 分钟约 116MB（含封装 ≤ ~117MB）。
#       只有技术校验失败（时长 / 分辨率 / 编码 / 音轨等）才重转。
# 退出码：0 成功；非 0 失败。
set -euo pipefail

if [ $# -lt 2 ] || [ $# -gt 3 ]; then
  echo "用法: $0 <输入文件> <输出文件.mp4> [crf=24]" >&2
  exit 1
fi

IN="$1"
OUT="$2"
CRF="${3:-24}"
PRESET="${PRESET:-medium}"
MAXRATE="${MAXRATE:-550k}"
BUFSIZE="${BUFSIZE:-1100k}"
ABR="${ABR:-96k}"

[ -f "$IN" ] || { echo "输入文件不存在: $IN" >&2; exit 1; }
command -v ffmpeg >/dev/null 2>&1 || { echo "缺少 ffmpeg" >&2; exit 1; }
command -v ffprobe >/dev/null 2>&1 || { echo "缺少 ffprobe" >&2; exit 1; }

OUT_DIR="$(dirname "$OUT")"
mkdir -p "$OUT_DIR"

# 先输出到 .part.mp4，成功后再改名，避免留下半成品
TMP_OUT="${OUT%.*}.part.mp4"

ffmpeg -y -hide_banner -loglevel error -stats -i "$IN" \
  -map 0:v:0 -map 0:a:0? -sn -dn \
  -vf "scale=-2:360:flags=bicubic" \
  -c:v libx264 -preset "$PRESET" -crf "$CRF" -maxrate "$MAXRATE" -bufsize "$BUFSIZE" -pix_fmt yuv420p \
  -c:a aac -b:a "$ABR" -ac 2 \
  -movflags +faststart \
  "$TMP_OUT"

mv -f "$TMP_OUT" "$OUT"

echo "转码完成: $OUT"
ls -lh "$OUT" | awk '{ print "文件大小: " $5 }'
echo "--- ffprobe（时长 / 流信息）---"
ffprobe -v error -show_entries format=duration:stream=codec_type,codec_name,width,height -of default=noprint_wrappers=1 "$OUT"
