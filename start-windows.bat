@echo off
chcp 65001 >nul
cd /d "%~dp0"

where node >nul 2>nul
if %errorlevel% neq 0 (
  echo [错误] 未检测到 Node.js，请先安装 Node.js 20+ (https://nodejs.org)
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo [HexWing] 首次运行，正在安装依赖...
  call npm install
  if %errorlevel% neq 0 (
    echo [错误] npm install 失败，请检查网络连接
    pause
    exit /b 1
  )
)

if not exist "dist\server\index.js" (
  echo [HexWing] 正在编译项目...
  call npm run build
  if %errorlevel% neq 0 (
    echo [错误] 构建失败
    pause
    exit /b 1
  )
)

echo [HexWing] 正在启动海克斯僚机本地副屏服务...
call npm start
pause
