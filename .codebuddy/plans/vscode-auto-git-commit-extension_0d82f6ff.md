---
name: VSCodeAutoGitCommit-extension
overview: 从零搭建一个 VS Code 扩展：在源代码管理提交输入框右侧加入「生成提交信息」按钮，通过 DeepSeek API 基于暂存区 diff 与可配置生成规则自动生成 Git commit message，默认中文、可切换中英文。
todos:
  - id: scaffold-extension
    content: 搭建扩展脚手架，配置 package.json 贡献点、tsconfig 与激活入口
    status: completed
  - id: config-and-git
    content: 实现设置读取模块与活动仓库暂存区 diff 获取工具
    status: completed
    dependencies:
      - scaffold-extension
  - id: deepseek-client
    content: 实现 DeepSeek 调用、Prompt 构造与提交信息清洗
    status: completed
    dependencies:
      - scaffold-extension
  - id: wire-command
    content: 串联生成命令端到端流程，含进度提示与错误处理
    status: completed
    dependencies:
      - config-and-git
      - deepseek-client
  - id: docs-and-verify
    content: 更新 README 使用说明，编译并整理手动验收清单
    status: completed
    dependencies:
      - wire-command
---

## 产品概述

一个 VS Code 扩展插件。安装后，在源代码管理（SCM）界面的提交消息输入框右侧新增一个图标按钮；点击后自动读取当前仓库暂存区改动，调用 DeepSeek 生成 Git commit message 并回填到输入框。

## 核心功能

- 在 SCM 提交输入框右侧显示「生成提交信息」图标按钮，仅 Git 仓库下可见。
- 基于暂存区 diff + 扩展设置中的生成规则，通过 DeepSeek 自动生成提交信息。
- 在扩展设置中配置 DeepSeek Token、生成规则（system prompt 模板）、模型等参数。
- 默认生成中文，可切换中文 / 英文 / 中英双语输出。
- 生成结果自动写入提交输入框，提供进度提示、防重复点击和友好的错误处理。

## 技术栈

- 语言 / 运行时：TypeScript + VS Code Extension API，运行于 VS Code 内置 Node.js（Node 18+）。
- HTTP 调用：使用 Node 内置 `fetch` 请求 DeepSeek OpenAI 兼容接口 `https://api.deepseek.com/v1/chat/completions`（模型 `deepseek-chat`），不引入 axios 等第三方运行时依赖。
- Git 交互：`child_process.execFile('git', ['diff', '--cached'])` 获取暂存区 diff；结合 Git 扩展 API（`vscode.extensions.getExtension('vscode.git')`）解析活动仓库根目录，兼容多根工作区。
- UI 入口：`contributes.menus["scm/inputBox"]` + `contributes.commands[].icon`（codicon）。
- 构建 / 打包：TypeScript 编译器（`tsc`）；可选 `@vscode/vsce` 打包为 .vsix。

## 实现方案

从零搭建标准 VS Code 扩展骨架。在 `package.json` 中贡献命令、SCM 输入框菜单按钮和设置项；激活后注册「生成提交信息」命令，端到端串联「读取设置 → 解析活动仓库 → 获取暂存 diff → 构造 Prompt → 调 DeepSeek → 清洗结果 → 回填输入框」。

关键决策与理由：

- 采用 `scm/inputBox` 菜单 + `navigation@1` 分组 + `when: scmProvider == git`：这是把按钮放到提交输入框右侧的既有机制（Copilot、VS Code 内置生成按钮同位置），无需自绘 Webview，改动小、与 VS Code 原生 UI 一致。
- Token 按需求放在扩展设置中（configuration），降低实现复杂度；同时通过 `maxDiffChars` 截断 diff 控制请求体积与费用。
- 命令面板隐藏该命令（`commandPalette` + `when:false`），避免污染命令面板。

## 实现要点（执行细节）

- 按钮配置：`contributes.menus["scm/inputBox"]` 中声明命令，`group: "navigation@1"`，`when: "scmProvider == git"`；命令图标用 `$(sparkle)` 或内置 codicon；用 `commandPalette` 菜单 `when:false` 隐藏。
- 配置命名空间 `autoGitCommit`：`deepseekToken`（string）、`generateRules`（string，默认 Conventional Commits 风格）、`language`（枚举 `chinese` / `english` / `bilingual`，默认 `chinese`）、`model`（默认 `deepseek-chat`）、`maxDiffChars`（默认约 8000）。设置变更即时生效（每次执行时读取，无需重启）。
- 语言切换通过 system/user prompt 指令实现：`chinese` 仅中文、`english` 仅英文、`bilingual` 同时给出中英文两行。
- 结果清洗：去除 markdown 代码围栏、去掉引号包裹、取单行 / 首行有效文本，保证提交信息可直接提交。
- 多仓库：优先用 Git 扩展 API 的 `getAPI(1).repositories` 结合活动编辑器 / `sourceControl` 上下文解析；无法判定且存在多仓库时提示用户选择，单仓库直接使用。
- 请求用 `AbortController` 设超时（如 30s）；用布尔标志防止并发重复点击；`window.withProgress` 显示进度；token 为空、非 Git 仓库、无暂存改动、HTTP 非 2xx、限流 / 网络错误均给出中文提示。
- 结果与错误日志避免打印完整 token 与大段 diff；不改动现有 `LICENSE`。
- 性能：仅对用户主动点击触发；diff 单次读取并截断，避免大 payload；复杂度 O(暂存 diff 大小)，无后台常驻轮询。

## 架构设计

```mermaid
flowchart TD
    A[SCM输入框右侧按钮] --> B[generateCommitMessage命令]
    B --> C[读取扩展设置]
    B --> D[解析活动仓库并获取暂存diff]
    C --> E[构造Prompt含规则与语言]
    D --> E
    E --> F[调用DeepSeek API]
    F --> G[清洗生成结果]
    G --> H[写入提交输入框并提示]
```

- `extension.ts`：激活 / 停用，注册命令并编排流程（含进度与错误兜底）。
- `config.ts`：读取并校验设置，定义配置结构与默认生成规则。
- `git.ts`：解析活动仓库、获取并截断暂存区 diff、判断是否为空。
- `deepseek.ts`：构造 Prompt、调用 DeepSeek、清洗返回结果。

## 目录结构

本次为从零搭建，所有源码文件均为新建，`README.md` 为修改。

```
e:/Datas/Projects/VSCodeAutoGitCommit/
├── package.json                 # [NEW] 扩展清单：name/displayName/engines.vscode/activationEvents/main；contributes 声明命令、scm/inputBox 按钮菜单（navigation@1, when scmProvider==git）、commandPalette 隐藏、autoGitCommit.* 设置项；scripts: compile/watch/package。
├── tsconfig.json                # [NEW] TypeScript 编译配置：target ES2022、module commonjs、outDir out、lib ES2022、严格模式、sourceMap。
├── .vscodeignore                # [NEW] 打包排除源码、tsconfig、.git 等，仅保留 out、README、LICENSE、图标。
├── .gitignore                   # [NEW] 忽略 node_modules、out、*.vsix。
├── src/
│   ├── extension.ts             # [NEW] activate/deactivate；注册 generateCommitMessage 命令；withProgress 串联配置读取、diff 获取、DeepSeek 调用与结果回填；并发锁与错误提示。
│   ├── config.ts                # [NEW] 定义配置接口与默认值（token/rules/language/model/maxDiffChars）；workspace.getConfiguration('autoGitCommit') 读取；按语言生成 system/user 指令文本。
│   ├── git.ts                   # [NEW] 通过 vscode.git API 解析活动仓库根目录；execFile('git', ['diff','--cached']) 获取暂存 diff；按 maxDiffChars 截断；无改动抛友好错误。
│   └── deepseek.ts              # [NEW] 构造请求体（model/temperature/messages）；用 fetch + AbortController 调用 DeepSeek chat/completions；解析 choices[0].message.content；去除代码围栏与多余文本，输出单行提交信息。
└── README.md                    # [MODIFY] 补充功能介绍、安装 / 配置（Token、生成规则、语言切换）、使用步骤、F5 本地调试说明与手动验收清单。
```

## 关键代码结构

配置与生成结果的核心契约（接口级定义）：

```ts
interface AutoGitCommitConfig {
  deepseekToken: string;
  generateRules: string;
  language: 'chinese' | 'english' | 'bilingual';
  model: string;
  maxDiffChars: number;
}

interface GenerateCommitResult {
  message: string;
  truncated: boolean;
}
```