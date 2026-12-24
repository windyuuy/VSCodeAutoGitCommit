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
  hasTruncatedNonText: boolean;
  repository: GitRepository;
}

const NON_TEXT_DIFF_MAX_BYTES = 4096;
const NON_TEXT_CONTROL_RATIO = 0.3;
const NON_TEXT_TRUNCATED_NOTICE = '\n[非文本文件 diff 已截断至 4KB]';

function isControlChar(code: number): boolean {
  return (
    (code >= 0x00 && code <= 0x08) ||
    code === 0x0b ||
    code === 0x0c ||
    (code >= 0x0e && code <= 0x1f) ||
    code === 0x7f
  );
}

/**
 * 根据内容启发式判断一个文件区块是否为非文本内容：
 * 含 NUL、git 二进制标记、或控制字符 / 解码替换符占比过高。
 */
function isNonTextSection(section: string): boolean {
  if (section.includes('\u0000')) {
    return true;
  }
  if (section.includes('GIT binary patch') || /^Binary files .* differ$/m.test(section)) {
    return true;
  }
  let nonTextCount = 0;
  let totalCount = 0;
  for (const char of section) {
    const code = char.codePointAt(0) ?? 0;
    totalCount += 1;
    if (isControlChar(code) || code === 0xfffd) {
      nonTextCount += 1;
    }
  }
  return totalCount > 0 && nonTextCount / totalCount > NON_TEXT_CONTROL_RATIO;
}

function truncateToUtf8Bytes(text: string, maxBytes: number): string {
  let bytes = 0;
  let result = '';
  for (const char of text) {
    const charBytes = Buffer.byteLength(char, 'utf8');
    if (bytes + charBytes > maxBytes) {
      break;
    }
    bytes += charBytes;
    result += char;
  }
  return result;
}

/**
 * 将整份 diff 按 `diff --git ` 区块拆分，仅对非文本内容文件限制单文件 diff 不超过 4KB。
 */
function limitNonTextDiff(rawDiff: string): { text: string; hasTruncatedNonText: boolean } {
  const lines = rawDiff.split('\n');
  const sections: string[] = [];
  let current: string[] = [];

  for (const line of lines) {
    if (line.startsWith('diff --git ') && current.length > 0) {
      sections.push(current.join('\n'));
      current = [];
    }
    current.push(line);
  }
  if (current.length > 0) {
    sections.push(current.join('\n'));
  }

  let hasTruncatedNonText = false;
  const processed = sections.map((section) => {
    if (!isNonTextSection(section)) {
      return section;
    }
    if (Buffer.byteLength(section, 'utf8') <= NON_TEXT_DIFF_MAX_BYTES) {
      return section;
    }
    hasTruncatedNonText = true;
    return truncateToUtf8Bytes(section, NON_TEXT_DIFF_MAX_BYTES) + NON_TEXT_TRUNCATED_NOTICE;
  });

  return { text: processed.join('\n'), hasTruncatedNonText };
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

  const { text, hasTruncatedNonText } = limitNonTextDiff(stdout);
  return {
    text,
    hasTruncatedNonText,
    repository,
  };
}

export function setCommitMessage(repository: GitRepository, message: string): void {
  repository.inputBox.value = message;
}
