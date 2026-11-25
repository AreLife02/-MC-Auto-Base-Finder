export interface AccountInput {
  name: string;
  host: string;
  port: number;
  version: string;
}

export function validateAccountInput(input: AccountInput): string | null {
  const name = input.name.trim();
  const host = input.host.trim();
  if (!name || name.length > 40) return 'Account label must be 1–40 characters.';
  if (!host || host.length > 253 || /[\\s/]/.test(host)) return 'Enter a valid server host name or IP.';
  if (!Number.isInteger(input.port) || input.port < 1 || input.port > 65535) return 'Port must be between 1 and 65535.';
  if (!input.version.trim() || input.version.length > 24) return 'Enter a valid Minecraft version.';
  return null;
}
