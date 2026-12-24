# VSCodeAutoGitCommit

VS Code 扩展：通过图标按钮，基于暂存区改动调用 DeepSeek 自动生成 Git commit message，并回填到源代码管理（SCM）提交输入框。

## 功能

- 在源代码管理视图的「更改」标题栏（提交输入框上方）提供 ✨ 图标按钮（`scm/title`），点击后走本扩展的 DeepSeek 生成逻辑。
- 使用稳定的菜单贡献点，无需 proposed API，稳定版 VS Code / CodeBuddy IDE 均可显示。
- 读取当前仓库暂存区 diff（`git diff --cached`），结合自定义生成规则调用 DeepSeek。文本内容文件的 diff 会完整发送，非文本内容文件（如二进制/图片等）单个文件的 diff 最多保留 4KB。
- 默认生成中文，支持切换中文 / 英文 / 中英双语。
- 自动写入提交输入框，提供进度提示、防重复点击与友好的错误提示。
- 生成任务状态（进行中 / 成功 / 失败）会显示在 VS Code 右侧状态栏，成功 5 秒、失败 8 秒后自动隐藏。
- 支持多 Git 仓库工作区：自动根据点击的 ✨ 按钮所属仓库读取该仓库暂存区 diff，并将提交信息回填到该仓库对应的输入框；当命令无按钮上下文（如快捷键或程序调用）时，回退为按活动编辑器判断仓库，仍无法判断时提示选择。
- DeepSeek Token 支持加密存储（基于 VS Code SecretStorage / 系统凭据存储），避免明文写入设置文件。

## Token 加密存储

推荐使用命令面板中的以下命令管理 Token：

- `Auto Git Commit: 设置 DeepSeek Token（加密存储）`：以密码输入框录入 Token，通过 VS Code SecretStorage 加密保存（Windows 凭据管理器 / macOS 钥匙串 / Linux libsecret）。
- `Auto Git Commit: 清除 DeepSeek Token`：删除已加密保存的 Token。

加密存储的 Token 优先级高于设置中的明文值。若检测到设置中仍保留明文 Token，设置命令会提示一键移除，避免密钥泄露。设置项 `autoGitCommit.deepseekToken` 仅作为旧版本兼容回退保留。

## 配置

在 VS Code 设置中搜索 `Auto Git Commit`，可配置以下项：

| 设置项 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `autoGitCommit.deepseekToken` | string | 空 | 兼容回退项，不推荐使用。请改用「设置 DeepSeek Token（加密存储）」命令。 |
| `autoGitCommit.generateRules` | string | Conventional Commits 规则 | 生成规则（system prompt 模板），可自定义提交格式与约束。 |
| `autoGitCommit.language` | `chinese` / `english` / `bilingual` | `chinese` | 提交信息语言：中文 / 英文 / 中英双语两行。 |
| `autoGitCommit.model` | string | `deepseek-chat` | DeepSeek 模型名称。 |
| `autoGitCommit.maxMessageLength` | number | `72` | 提交信息建议最大字符数，生成前通过提示词告知 AI，生成后不截断。 |

设置每次执行时实时读取，修改后无需重启。

## 使用

1. 首次使用：在命令面板执行 `Auto Git Commit: 设置 DeepSeek Token（加密存储）` 录入 Token。
2. 在 Git 仓库中修改文件并执行 `git add` 暂存改动。
3. 打开源代码管理视图，点击「更改」标题栏中的 ✨ 生成按钮（提交输入框上方）。
4. 等待生成完成，检查回填的提交信息，确认后正常提交即可。
5. 未配置 Token 时会弹出提示，点击「设置加密 Token」即可录入。

## 本地开发

```bash
npm install
npm run compile     # 编译 TypeScript 到 out/
npm run watch       # 监听编译
npm run package     # 打包输出到 dist/ 目录（需 @vscode/vsce）
```

在 VS Code 中打开本项目，按 `F5` 启动 Extension Development Host 进行调试；在调试窗口中打开一个 Git 仓库并暂存改动后点击按钮测试。

## 自动构建与一键打包

### GitHub Actions

`.github/workflows/build.yml` 会在以下情况自动构建：

- 向 `main` / `master` 分支推送或创建对应 Pull Request；
- 推送 `v*` 标签；
- 在 Actions 页面手动触发（`workflow_dispatch`）。

流程为 `npm ci` → `npm run compile` → `npm run package`，产物输出到 `dist/` 目录，随后将 `dist/*.vsix` 作为 Artifact 上传；推送 `v*` 标签时还会自动创建 GitHub Release 并附带扩展包。

### 本地一键构建（Windows）

双击项目根目录下的 `build.bat`，或在命令行执行：

```bat
build.bat
```

脚本会自动检查并安装依赖、清理 `dist/` 中的旧包、编译、在 `dist/` 下生成 `.vsix`，并在检测到 VS Code 命令行工具 `code` 时询问是否安装到本地（选择 `Y` 即执行 `code --install-extension dist/<包名> --force`）。

## 手动验收清单

- [ ] 在 Git 仓库中源代码管理标题栏可见 ✨ 按钮，点击后走 DeepSeek 生成逻辑；非 Git 目录不显示。
- [ ] 未配置 Token 时提示并可通过按钮进入加密 Token 设置。
- [ ] 加密存储命令可正常录入、覆盖与清除 Token，输入过程不回显。
- [ ] 同时存在加密 Token 与明文设置时，优先使用加密 Token；并提示移除明文值。
- [ ] 暂存区为空时提示先 `git add`。
- [ ] 配置 Token 后点击按钮，进度提示出现，生成结果回填输入框。
- [ ] `language` 切换为 `english` / `bilingual` 时输出语言符合预期。
- [ ] 自定义 `generateRules` 后生成格式随之变化。
- [ ] 暂存超大文本文件改动时发送完整 diff；暂存二进制/非文本文件时单文件 diff 最多保留 4KB 并附带截断提示。
- [ ] 无暂存改动、网络错误、Token 失效、限流等场景均有明确提示。
- [ ] 连续快速点击不会并发发起多次请求。
- [ ] 多 Git 仓库工作区中，每个仓库标题栏均显示 ✨ 按钮；点击任一仓库的按钮，仅读取该仓库暂存区 diff，并将生成结果回填到该仓库的提交输入框，不影响其他仓库。
- [ ] 多仓库且当前活动编辑器属于其他仓库时，点击按钮仍以按钮所属仓库为准。
- [ ] 双击 `build.bat` 可在 `dist/` 目录生成 `.vsix`，并可选择安装到本地 VS Code。
- [ ] GitHub Actions 在推送 / PR / 标签触发时成功构建并上传 Artifact。
