import * as vscode from 'vscode';
import { getStoredToken } from './secrets';

export type CommitLanguage = 'chinese' | 'english' | 'bilingual';

export interface AutoGitCommitConfig {
  deepseekToken: string;
  generateRules: string;
  language: CommitLanguage;
  model: string;
  maxDiffChars: number;
  maxMessageLength: number;
}

export async function loadConfig(secrets: vscode.SecretStorage): Promise<AutoGitCommitConfig> {
  const cfg = vscode.workspace.getConfiguration('autoGitCommit');
  const storedToken = await getStoredToken(secrets);
  return {
    deepseekToken: (storedToken || cfg.get<string>('deepseekToken') || '').trim(),
    generateRules: cfg.get<string>('generateRules') ?? '',
    language: cfg.get<CommitLanguage>('language', 'chinese'),
    model: cfg.get<string>('model') || 'deepseek-chat',
    maxDiffChars: cfg.get<number>('maxDiffChars') || 99999,
    maxMessageLength: cfg.get<number>('maxMessageLength') || 72,
  };
}

export function getSettingToken(): string {
  return (vscode.workspace.getConfiguration('autoGitCommit').get<string>('deepseekToken') ?? '').trim();
}

export function getLanguageInstruction(language: CommitLanguage): string {
  switch (language) {
    case 'english':
      return '请仅使用英文输出提交信息。type 与 scope 保持英文。';
    case 'bilingual':
      return '请输出两行提交信息：第一行为中文，第二行为语义对应的英文，每行均为完整的 <type>(<scope>): <subject>。';
    case 'chinese':
    default:
      return '请仅使用中文输出提交信息的 subject 部分（type、scope 等规范字段保持英文）。';
  }
}
