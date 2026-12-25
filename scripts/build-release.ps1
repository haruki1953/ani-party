# 在 i3（Windows）上一键构建 AniParty 发布包
#
# 用法（在仓库根目录）：
#   powershell -ExecutionPolicy Bypass -File scripts\build-release.ps1
#   powershell -ExecutionPolicy Bypass -File scripts\build-release.ps1 -AccessHash <64位sha256小写十六进制>
#   powershell -ExecutionPolicy Bypass -File scripts\build-release.ps1 -AccessNote "遇到问题请联系管理员：QQ 123456789"
#   （-AccessHash 与 -AccessNote 可同时使用；不让脚本注入时也可直接改 index.html 源文件）
#
# 产物：仓库根目录下的 release/（只有程序文件，不含任何数据目录）
#   aniparty-server      linux/amd64 后端二进制（CGO_ENABLED=0）
#   ap_public_dist/      前端构建产物
#   AGENTS.md            ← aniparty-deploy-files/about-opencode/AGENTS.md
#   .opencode/           ← aniparty-deploy-files/about-opencode/.opencode/
#   scripts/             ← aniparty-deploy-files/about-opencode/scripts/
#
# 注意：VPS 上永远不构建；所有构建只在本机（i3）进行。
# 跑 go 命令前需要先在同一个命令行会话设置代理（见根目录 AGENTS.md 第 5 节）。

param(
  [string]$AccessHash = "",
  [string]$AccessNote = ""
)

$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $PSScriptRoot
$uiDir = Join-Path $root "aniparty-ui-vue3"
$serverDir = Join-Path $root "aniparty-server-go"
$deployDir = Join-Path $root "aniparty-deploy-files"
$aboutDir = Join-Path $deployDir "about-opencode"
$releaseDir = Join-Path $root "release"

if ($AccessHash -ne "") {
  $AccessHash = $AccessHash.Trim().ToLowerInvariant()
  if ($AccessHash -notmatch '^[0-9a-f]{64}$') {
    throw "AccessHash 必须是 SHA-256 的 64 位十六进制字符串"
  }
}

Write-Host "==> 清理并创建 release/ ..."
if (Test-Path $releaseDir) {
  Remove-Item -Recurse -Force $releaseDir
}
New-Item -ItemType Directory -Force -Path $releaseDir | Out-Null

Write-Host "==> 构建前端（pnpm build -> ap_public_dist）..."
Push-Location $uiDir
try {
  if (-not (Test-Path (Join-Path $uiDir "node_modules"))) {
    & pnpm install
    if ($LASTEXITCODE -ne 0) { throw "pnpm install 失败" }
  }
  & pnpm build
  if ($LASTEXITCODE -ne 0) { throw "前端构建失败（vue-tsc 或 vite build 报错）" }
} finally {
  Pop-Location
}

$distDir = Join-Path $serverDir "ap_public_dist"
if (-not (Test-Path (Join-Path $distDir "index.html"))) {
  throw "未找到前端构建产物：$distDir\index.html"
}

Write-Host "==> 交叉编译后端（GOOS=linux GOARCH=amd64 CGO_ENABLED=0）..."
Push-Location $serverDir
try {
  $env:CGO_ENABLED = "0"
  $env:GOOS = "linux"
  $env:GOARCH = "amd64"
  & go build -trimpath -ldflags "-s -w" -o (Join-Path $releaseDir "aniparty-server") .
  if ($LASTEXITCODE -ne 0) {
    throw "后端构建失败（i3 上跑 go 需先在当前命令行会话设置 http_proxy / https_proxy，见 AGENTS.md）"
  }
} finally {
  Pop-Location
}

Write-Host "==> 复制前端产物 ..."
Copy-Item -Recurse -Force -Path $distDir -Destination (Join-Path $releaseDir "ap_public_dist")

if ($AccessHash -ne "") {
  Write-Host "==> 注入前端访问口令 hash ..."
  $indexPath = Join-Path (Join-Path $releaseDir "ap_public_dist") "index.html"
  $html = [System.IO.File]::ReadAllText($indexPath, [System.Text.Encoding]::UTF8)
  $pattern = '(?m)^[ \t]*window\.__AP_ACCESS_HASH__[ \t]*=[ \t]*"[^"]*";'
  if ($html -notmatch $pattern) {
    throw "release/ap_public_dist/index.html 里找不到 window.__AP_ACCESS_HASH__ 配置语句"
  }
  $replacement = '      window.__AP_ACCESS_HASH__ = "' + $AccessHash + '";'
  $html = [regex]::Replace($html, $pattern, $replacement)
  [System.IO.File]::WriteAllText($indexPath, $html, (New-Object System.Text.UTF8Encoding($false)))
}

if ($AccessNote -ne "") {
  Write-Host "==> 注入访问口令页提示语 ..."
  $indexPath = Join-Path (Join-Path $releaseDir "ap_public_dist") "index.html"
  $html = [System.IO.File]::ReadAllText($indexPath, [System.Text.Encoding]::UTF8)
  $pattern = '(?m)^[ \t]*window\.__AP_ACCESS_NOTE__[ \t]*=[ \t]*"[^"]*";'
  if ($html -notmatch $pattern) {
    throw "release/ap_public_dist/index.html 里找不到 window.__AP_ACCESS_NOTE__ 配置语句"
  }
  # 用 ConvertTo-Json 生成合法的 JS 字符串字面量（自动转义引号 / 反斜杠 / 换行）
  $json = ConvertTo-Json -InputObject $AccessNote -Compress
  $json = $json -replace '</', '<\/'
  $html = [regex]::Replace($html, $pattern, { param($m) '      window.__AP_ACCESS_NOTE__ = ' + $json + ';' })
  [System.IO.File]::WriteAllText($indexPath, $html, (New-Object System.Text.UTF8Encoding($false)))
}

Write-Host "==> 复制 about-opencode 内容（AGENTS.md、.opencode、scripts）..."
Copy-Item -Force -Path (Join-Path $aboutDir "AGENTS.md") -Destination (Join-Path $releaseDir "AGENTS.md")
Copy-Item -Recurse -Force -Path (Join-Path $aboutDir ".opencode") -Destination (Join-Path $releaseDir ".opencode")
Copy-Item -Recurse -Force -Path (Join-Path $aboutDir "scripts") -Destination (Join-Path $releaseDir "scripts")

Write-Host ""
Write-Host "构建完成，发布包内容："
Get-ChildItem -Force -Recurse $releaseDir | ForEach-Object {
  $rel = $_.FullName.Substring($releaseDir.Length + 1)
  if ($_.PSIsContainer) {
    Write-Host ("  [目录] " + $rel)
  } else {
    Write-Host ("  {0,10}  {1}" -f $_.Length, $rel)
  }
}
Write-Host ""
Write-Host "下一步：按 aniparty-deploy-files\README.md 上传 release/ 的内容到 VPS 应用目录（不要上传数据目录）。"
