import * as vscode from 'vscode';
import { getSettingToken, loadConfig } from './config';
import { generateCommitMessage } from './deepseek';
import { getRepositoryLabel, getStagedDiff, setCommitMessage } from './git';
import { deleteStoredToken, storeToken } from './secrets';

const GENERATE_COMMAND = 'autoGitCommit.generateCommitMessage';

function showError(prefix: string, error: unknown): void {
  const detail = error instanceof Error ? error.message : String(error);
  void vscode.window.showErrorMessage(`${prefix}：${detail}`);
}

export function activate(context: vscode.ExtensionContext): void {
  const secrets = context.secrets;
  let isGenerating = false;

  const statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
  statusBar.name = 'Auto Git Commit';
  let statusTimer: ReturnType<typeof setTimeout> | undefined;

  const showStatus = (text: string, tooltip: string, autoHideMs?: number): void => {
    if (statusTimer) {
      clearTimeout(statusTimer);
      statusTimer = undefined;
    }
    statusBar.text = text;
    statusBar.tooltip = tooltip;
    statusBar.show();
    if (autoHideMs !== undefined) {
      statusTimer = setTimeout(() => statusBar.hide(), autoHideMs);
    }
  };

  const setSuccessStatus = (repoLabel?: string): void => {
    showStatus(
      '$(check) 提交信息已生成',
      `Auto Git Commit：${repoLabel ? `${repoLabel} 的` : ''}提交信息已生成，请检查后提交。`,
      5000
    );
  };

  const setFailureStatus = (detail: string, repoLabel?: string): void => {
    showStatus(
      '$(error) 生成提交信息失败',
      `Auto Git Commit：${repoLabel ? `${repoLabel}：` : ''}${detail}`,
      8000
    );
  };

  context.subscriptions.push(statusBar, {
    dispose: () => {
      if (statusTimer) {
        clearTimeout(statusTimer);
      }
    },
  });

  const runGenerate = async (sourceControlArg?: unknown): Promise<void> => {
    if (isGenerating) {
      void vscode.window.showWarningMessage('正在生成提交信息，请稍候。');
      return;
    }
    isGenerating = true;
    let repoLabel: string | undefined;
    showStatus('$(sync~spin) 正在生成提交信息…', 'Auto Git Commit：正在生成提交信息…');

    try {
      const config = await loadConfig(secrets);
      if (!config.deepseekToken) {
        setFailureStatus('尚未配置 DeepSeek Token');
        const choice = await vscode.window.showErrorMessage(
          '尚未配置 DeepSeek Token，请使用加密存储命令进行配置。',
          '设置加密 Token',
          '打开设置'
        );
        if (choice === '设置加密 Token') {
          await vscode.commands.executeCommand('autoGitCommit.setDeepseekToken');
        } else if (choice === '打开设置') {
          await vscode.commands.executeCommand(
            'workbench.action.openSettings',
            'autoGitCommit.deepseekToken'
          );
        }
        return;
      }
      if (!config.generateRules.trim()) {
        setFailureStatus('生成规则不能为空');
        void vscode.window.showErrorMessage(
          '生成规则（autoGitCommit.generateRules）不能为空。'
        );
        return;
      }

      await vscode.window.withProgress(
        {
          location: vscode.ProgressLocation.Notification,
          title: '正在生成提交信息…',
          cancellable: false,
        },
        async () => {
          const diff = await getStagedDiff(config.maxDiffChars, sourceControlArg);
          repoLabel = getRepositoryLabel(diff.repository);
          showStatus(
            '$(sync~spin) 正在生成提交信息…',
            `Auto Git Commit：正在为 ${repoLabel} 生成提交信息…`
          );
          const result = await generateCommitMessage(config, diff);
          setCommitMessage(diff.repository, result.message);
          setSuccessStatus(repoLabel);
          void vscode.window.showInformationMessage(
            `已为 ${repoLabel} 生成提交信息，请检查后提交。`
          );
        }
      );
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      setFailureStatus(detail, repoLabel);
      showError(
        repoLabel ? `为 ${repoLabel} 生成提交信息失败` : '生成提交信息失败',
        error
      );
    } finally {
      isGenerating = false;
    }
  };

  const setTokenCommand = vscode.commands.registerCommand(
    'autoGitCommit.setDeepseekToken',
    async () => {
      try {
        const token = await vscode.window.showInputBox({
          title: '设置 DeepSeek Token（加密存储）',
          prompt: 'Token 将通过 VS Code 加密存储保存，输入内容不会回显。',
          password: true,
          placeHolder: 'sk-...',
          ignoreFocusOut: true,
          validateInput: (value) => (value.trim() ? undefined : 'Token 不能为空'),
        });
        if (token === undefined) {
          return;
        }
        await storeToken(secrets, token);
        if (getSettingToken()) {
          const choice = await vscode.window.showInformationMessage(
            'Token 已加密存储。检测到设置中仍保留明文 Token，建议移除以提升安全性。',
            '移除明文 Token'
          );
          if (choice === '移除明文 Token') {
            await vscode.workspace
              .getConfiguration('autoGitCommit')
              .update('deepseekToken', '', vscode.ConfigurationTarget.Global);
          }
        } else {
          void vscode.window.showInformationMessage('DeepSeek Token 已加密存储。');
        }
      } catch (error) {
        showError('保存 Token 失败', error);
      }
    }
  );

  const clearTokenCommand = vscode.commands.registerCommand(
    'autoGitCommit.clearDeepseekToken',
    async () => {
      try {
        await deleteStoredToken(secrets);
        void vscode.window.showInformationMessage(
          getSettingToken()
            ? '加密存储的 Token 已清除，但设置中仍有明文 Token，请手动删除。'
            : '加密存储的 DeepSeek Token 已清除。'
        );
      } catch (error) {
        showError('清除 Token 失败', error);
      }
    }
  );

  const generateCommand = vscode.commands.registerCommand(GENERATE_COMMAND, runGenerate);

  context.subscriptions.push(setTokenCommand, clearTokenCommand, generateCommand);
}

export function deactivate(): void {
  // 无需释放的资源。
}
