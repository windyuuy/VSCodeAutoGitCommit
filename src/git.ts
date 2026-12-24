import * as vscode from 'vscode';
import { execFile } from 'child_process';
import * as path from 'path';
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

interface SourceControlLike {
  readonly rootUri?: vscode.Uri;
  readonly inputBox?: { value: string };
  readonly resourceUri?: vscode.Uri;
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

function isSourceControlLike(value: unknown): value is SourceControlLike {
  if (!value || typeof value !== 'object') {
    return false;
  }
  return (
    'inputBox' in value ||
    'rootUri' in value ||
    'resourceUri' in value
  );
}

/**
 * 从 SCM 菜单按钮传入的命令参数中解析出对应的 Git 仓库。
 * `scm/title` 工具栏会把当前仓库的 vscode.SourceControl 作为首个参数传入；
 * 多选仓库时后续参数还会包含其他被选中的 SourceControl，因此只取第一个可识别的。
 */
function resolveRepositoryFromArgument(
  arg: unknown,
  api: GitAPI
): GitRepository | undefined {
  if (Array.isArray(arg)) {
    for (const item of arg) {
      const repository = resolveRepositoryFromArgument(item, api);
      if (repository) {
        return repository;
      }
    }
    return undefined;
  }

  if (!isSourceControlLike(arg)) {
    return undefined;
  }

  const uri = arg.rootUri ?? arg.resourceUri;
  if (uri && typeof uri === 'object' && typeof uri.fsPath === 'string') {
    if (uri instanceof vscode.Uri) {
      const matched = api.getRepository(uri);
      if (matched) {
        return matched;
      }
    }
    // 兜底：直接使用按钮所属 SourceControl 的根目录与输入框，保证回填到正确的输入框。
    if (arg.rootUri && arg.inputBox && arg.rootUri.scheme === 'file') {
      return { rootUri: arg.rootUri, inputBox: arg.inputBox };
    }
  }

  if (arg.inputBox) {
    const byInputBox = api.repositories.find((repo) => repo.inputBox === arg.inputBox);
    if (byInputBox) {
      return byInputBox;
    }
  }

  return undefined;
}

export async function resolveActiveRepository(
  api?: GitAPI
): Promise<GitRepository | undefined> {
  const gitApi = api ?? (await getGitAPI());
  const activeUri = vscode.window.activeTextEditor?.document.uri;
  if (activeUri?.scheme === 'file') {
    const repo = gitApi.getRepository(activeUri);
    if (repo) {
      return repo;
    }
  }
  if (gitApi.repositories.length === 0) {
    return undefined;
  }
  if (gitApi.repositories.length === 1) {
    return gitApi.repositories[0];
  }
  const picks = gitApi.repositories.map((repo, index) => ({
    label: repo.rootUri.fsPath,
    description: `仓库 ${index + 1}`,
    repository: repo,
  }));
  const picked = await vscode.window.showQuickPick(picks, {
    placeHolder: '请选择要生成提交信息的 Git 仓库',
  });
  return picked?.repository;
}

export function getRepositoryLabel(repository: GitRepository): string {
  return path.basename(repository.rootUri.fsPath) || repository.rootUri.fsPath;
}

export async function getStagedDiff(
  maxChars: number,
  repositoryHint?: unknown
): Promise<StagedDiff> {
  const api = await getGitAPI();
  const repository =
    resolveRepositoryFromArgument(repositoryHint, api) ??
    (await resolveActiveRepository(api));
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
