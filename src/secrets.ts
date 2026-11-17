import * as vscode from 'vscode';

export const TOKEN_SECRET_KEY = 'autoGitCommit.deepseekToken';

export async function getStoredToken(secrets: vscode.SecretStorage): Promise<string> {
  return (await secrets.get(TOKEN_SECRET_KEY)) ?? '';
}

export async function storeToken(secrets: vscode.SecretStorage, token: string): Promise<void> {
  await secrets.store(TOKEN_SECRET_KEY, token.trim());
}

export async function deleteStoredToken(secrets: vscode.SecretStorage): Promise<void> {
  await secrets.delete(TOKEN_SECRET_KEY);
}
