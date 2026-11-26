export type AuthType = 'microsoft' | 'offline';

export interface AccountInput {
  name: string;
  host: string;
  port: number;
  version: string;
  authType?: AuthType;
  username?: string;
}

// Mirrors electron/account-auth.cjs, which re-validates every request in the main process.
export const OFFLINE_USERNAME_PATTERN = /^[A-Za-z0-9_]{3,16}$/;
export const MAX_OFFLINE_BATCH = 30;

// Splits pasted text (commas, semicolons, spaces or new lines) into unique player names.
export function parseOfflineUsernames(text: string): string[] {
  const seen = new Set<string>();
  const names: string[] = [];
  for (const raw of text.split(/[\s,;]+/)) {
    const name = raw.trim();
    if (!name || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    names.push(name);
  }
  return names;
}

export function validateOfflineUsername(username: string): string | null {
  return OFFLINE_USERNAME_PATTERN.test(username.trim()) ? null : 'Offline player name must be 3–16 characters: letters, numbers or underscore.';
}

export function validateAccountInput(input: AccountInput): string | null {
  const name = input.name.trim();
  const host = input.host.trim();
  if (input.authType === 'offline') {
    const usernameError = validateOfflineUsername(input.username || '');
    if (usernameError) return usernameError;
    if (name.length > 40) return 'Account label must be 1–40 characters.';
  } else if (!name || name.length > 40) {
    return 'Account label must be 1–40 characters.';
  }
  if (!host || host.length > 253 || /[\s/]/.test(host)) return 'Enter a valid server host name or IP.';
  if (!Number.isInteger(input.port) || input.port < 1 || input.port > 65535) return 'Port must be between 1 and 65535.';
  if (!input.version.trim() || input.version.length > 24) return 'Enter a valid Minecraft version.';
  return null;
}
