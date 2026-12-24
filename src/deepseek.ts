import { AutoGitCommitConfig, getLanguageInstruction } from './config';
import { StagedDiff } from './git';

const API_URL = 'https://api.deepseek.com/v1/chat/completions';
const REQUEST_TIMEOUT_MS = 30_000;

export interface GenerateCommitResult {
  message: string;
}

interface DeepSeekResponse {
  choices?: Array<{ message?: { content?: string } }>;
  error?: { message?: string };
}

function buildUserPrompt(diff: StagedDiff): string {
  const notice = diff.hasTruncatedNonText
    ? '（部分非文本内容文件的 diff 已按单文件 4KB 截断，请基于已有内容概括。）'
    : '';
  return [
    '请根据以下暂存区改动生成提交信息。',
    notice,
    '',
    '```diff',
    diff.text,
    '```',
  ]
    .filter(Boolean)
    .join('\n');
}

export function cleanCommitMessage(raw: string, bilingual: boolean): string {
  const withoutFences = raw
    .replace(/^```[\w-]*\s*/gm, '')
    .replace(/^```\s*$/gm, '')
    .trim();

  const lines = withoutFences
    .split(/\r?\n/)
    .map((line) =>
      line
        .trim()
        .replace(/^[-*]\s+/, '')
        .replace(/^["'`]+|["'`]+$/g, '')
        .replace(/^(?:提交信息|commit\s*message)\s*[:：]\s*/i, '')
        .trim()
    )
    .filter((line) => line.length > 0);

  if (lines.length === 0) {
    return '';
  }

  const limit = bilingual ? 2 : 1;
  return lines.slice(0, limit).join('\n').trim();
}

export async function generateCommitMessage(
  config: AutoGitCommitConfig,
  diff: StagedDiff
): Promise<GenerateCommitResult> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  const systemContent = [
    config.generateRules,
    getLanguageInstruction(config.language),
    `请将提交信息控制在 ${config.maxMessageLength} 个字符以内（提示要求，不会在生成后截断）。`,
  ].join('\n\n');

  let body: string;
  let response: globalThis.Response;

  try {
    response = await fetch(API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.deepseekToken}`,
      },
      body: JSON.stringify({
        model: config.model,
        temperature: 0.2,
        max_tokens: 300,
        stream: false,
        messages: [
          { role: 'system', content: systemContent },
          { role: 'user', content: buildUserPrompt(diff) },
        ],
      }),
      signal: controller.signal,
    });
    body = await response.text();
  } catch (error) {
    if (controller.signal.aborted) {
      throw new Error('请求 DeepSeek 超时（30 秒），请稍后重试。');
    }
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`请求 DeepSeek 失败：${detail}`);
  } finally {
    clearTimeout(timeout);
  }

  let data: DeepSeekResponse;
  try {
    data = JSON.parse(body) as DeepSeekResponse;
  } catch {
    throw new Error('DeepSeek 返回内容无法解析，请稍后重试。');
  }

  if (!response.ok) {
    const remote = data.error?.message;
    if (response.status === 401) {
      throw new Error('DeepSeek Token 无效或已过期，请检查设置中的 deepseekToken。');
    }
    if (response.status === 429) {
      throw new Error('DeepSeek 请求过于频繁或额度不足，请稍后重试。');
    }
    throw new Error(
      `DeepSeek 请求失败（HTTP ${response.status}）：${remote ?? body.slice(0, 200)}`
    );
  }

  const content = data.choices?.[0]?.message?.content;
  if (!content) {
    throw new Error('DeepSeek 未返回可用内容，请调整生成规则后重试。');
  }

  const message = cleanCommitMessage(content, config.language === 'bilingual');
  if (!message) {
    throw new Error('生成结果为空，请调整生成规则后重试。');
  }

  return { message };
}
