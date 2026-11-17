import * as vscode from 'vscode';
import { execFile } from 'child_process';
import { promisify } from 'util';

const execFileAsync = promisify(execFile);

export interface GitRepository {
  rootUri: vscode.Uri;
  inputBox: { value: string };
}

interface GitAPI {
  repositories: GitRepository[];
  getRepository(uri: vscode.Uri): GitRepository | undefined;
}

interface GitExtension {
  getAPI(version: number): GitAPI;
}

export interface StagedDiff {
  text: string;
  truncated: boolean;
  repository: GitRepository;
}

async function getGitAPI(): Promise<GitAPI> {
  const extension = vscode.extensions.getExtension<GitExtension>('vscode.git');
  if (!extension) {
    throw new Error('未找到 VS Code 内置 Git 扩展，无法读取仓库信息。');
  }
  const exports = extension.isActive ? extension.exports : await extension.activate();
  return exports.getAPI(1);
}

export async function resolveActiveRepository(): Promise<GitRepository | undefined> {
  const api = await getGitAPI();
  const activeUri = vscode.window.activeTextEditor?.document.uri;
  if (activeUri?.scheme === 'file') {
    const repo = api.getRepository(activeUri);
    if (repo) {
      return repo;
    }
  }
  if (api.repositories.length === 0) {
    return undefined;
  }
  if (api.repositories.length === 1) {
    return api.repositories[0];
  }
  const picks = api.repositories.map((repo, index) => ({
    label: repo.rootUri.fsPath,
    description: `仓库 ${index + 1}`,
    repository: repo,
  }));
  const picked = await vscode.window.showQuickPick(picks, {
    placeHolder: '请选择要生成提交信息的 Git 仓库',
  });
  return picked?.repository;
}

export async function getStagedDiff(maxChars: number): Promise<StagedDiff> {
  const repository = await resolveActiveRepository();
  if (!repository) {
    throw new Error('当前工作区未检测到 Git 仓库，请先打开一个 Git 仓库。');
  }

  let stdout: string;
  try {
    const result = await execFileAsync('git', ['diff', '--cached', '--no-color'], {
      cwd: repository.rootUri.fsPath,
      maxBuffer: 20 * 1024 * 1024,
      encoding: 'utf8',
    });
    stdout = result.stdout;
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`读取暂存区改动失败：${detail}`);
  }

  if (!stdout.trim()) {
    throw new Error('暂存区没有改动，请先使用 git add 暂存要提交的文件。');
  }

  const truncated = stdout.length > maxChars;
  return {
    text: truncated ? stdout.slice(0, maxChars) : stdout,
    truncated,
    repository,
  };
}

export function setCommitMessage(repository: GitRepository, message: string): void {
  repository.inputBox.value = message;
}
