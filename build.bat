@echo off
setlocal
cd /d "%~dp0"

echo ============================================
echo  Auto Git Commit - 一键构建本地扩展包
echo ============================================

echo [1/4] 检查依赖...
if not exist "node_modules" (
    echo 未找到 node_modules，正在安装依赖...
    call npm install --no-audit --no-fund
    if errorlevel 1 goto :fail
) else (
    echo 依赖已存在，跳过安装。
)

echo [2/4] 清理旧的 VSIX 包...
if not exist "dist" mkdir "dist"
if exist "dist\*.vsix" del /q "dist\*.vsix"

echo [3/4] 编译 TypeScript...
call npm run compile
if errorlevel 1 goto :fail

echo [4/4] 打包 VSIX...
call npm run package
if errorlevel 1 goto :fail

set "VSIX="
for %%f in ("dist\*.vsix") do set "VSIX=%%f"
if not defined VSIX (
    echo 未找到生成的 VSIX 文件。
    goto :fail
)

echo.
echo 构建完成：%VSIX%
echo.

where code >nul 2>nul
if errorlevel 1 (
    echo 未检测到 VS Code 命令行工具 code，跳过安装。
    goto :done
)

set "INSTALL="
set /p "INSTALL=是否安装到本地 VS Code？(Y/N): "
if /i "%INSTALL%"=="Y" (
    echo 正在安装扩展...
    call code --install-extension "%VSIX%" --force
    if errorlevel 1 goto :fail
    echo 安装完成，请重启或重新加载 VS Code 窗口。
) else (
    echo 已跳过安装，可手动执行：code --install-extension "%VSIX%" --force
)

:done
echo.
echo 全部完成。
endlocal
exit /b 0

:fail
echo.
echo 构建失败，请检查上方错误信息。
endlocal
exit /b 1
