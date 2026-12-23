$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path

Push-Location (Join-Path $root 'web')
try {
    pnpm install
    pnpm build
} finally {
    Pop-Location
}

Push-Location (Join-Path $root 'server')
try {
    go build -o (Join-Path $root 'tdesktop-mcp-dashboard.exe') .
} finally {
    Pop-Location
}

Write-Host "构建完成: $root\tdesktop-mcp-dashboard.exe"
