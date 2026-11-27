@echo off
chcp 65001 >nul
setlocal enabledelayedexpansion
cd /d "%~dp0"

REM ============================================================
REM  绿色粒子圣诞树 · 手势模式启动器
REM
REM  为什么不能直接双击 index.html：
REM    摄像头只在「安全上下文」（localhost / https）里开放，
REM    而且 MediaPipe 的模型是 ES module + wasm，
REM    file:// 下浏览器会直接拦掉。这两条都是浏览器硬限制。
REM  所以想看手势，就双击本文件。
REM ============================================================

set PORT=8124

:pick
netstat -ano | findstr /C:":%PORT% " | findstr /C:"LISTENING" >nul 2>nul
if not errorlevel 1 (
  set /a PORT+=1
  if !PORT! GTR 8160 (
    echo.
    echo 端口 8124-8160 都被占用了。请用记事本打开本文件，
    echo 把 set PORT=8124 改成一个没人用的端口再试。
    echo.
    pause
    exit /b
  )
  goto pick
)

echo.
echo  ============================================
echo   绿色粒子圣诞树 · 手势模式
echo   地址: http://localhost:!PORT!/
echo.
echo   浏览器会自动打开。第一次点「开启手势」时
echo   请允许摄像头。
echo   关掉这个黑窗口 = 停止服务。
echo  ============================================
echo.

start "" "http://localhost:!PORT!/"

where python >nul 2>nul
if %errorlevel%==0 (
  python -m http.server !PORT!
  goto end
)

where py >nul 2>nul
if %errorlevel%==0 (
  py -m http.server !PORT!
  goto end
)

echo 没有找到 Python。任选一种方式：
echo   1^) 装一个 Python，然后重新双击本文件
echo   2^) 用 VSCode 的 Live Server 打开本目录
echo   3^) 不看手势的话，直接双击 index.html 也能看效果
pause

:end
