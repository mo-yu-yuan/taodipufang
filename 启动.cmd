@echo off
chcp 65001 >nul
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo 找不到 Node.js，请先安装 Node.js（https://nodejs.org）或改用其他方式启动。
  pause
  exit /b 1
)

if not exist "tools\dolce\dolce.exe" (
  echo 提示：未找到 tools\dolce\dolce.exe，识谱按钮将不可用，其余功能正常。
)

echo 正在启动本地服务...
node server.mjs
pause
