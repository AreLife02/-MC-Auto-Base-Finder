// Account authentication types.
//   microsoft - Microsoft device-code sign-in (default; every account created before
//               offline support existed has no authType and is treated as this).
//   offline   - plain player name, no Microsoft sign-in, no tokens. Only works on
//               servers running with online-mode=false (cracked/offline servers, or
//               proxies that accept offline clients); premium servers reject it.

const AUTH_TYPES = ['microsoft', 'offline'];
const OFFLINE_USERNAME_PATTERN = /^[A-Za-z0-9_]{3,16}$/;
// Vanilla and Paper throttle repeated logins from one IP (default about 4 s), so
// offline bots are connected with a gap slightly above that.
const OFFLINE_START_SPACING_MS = 4500;

function accountAuthType(account) {
  return account && account.authType === 'offline' ? 'offline' : 'microsoft';
}

function validateOfflineUsername(value) {
  const username = String(value === undefined || value === null ? '' : value).trim();
  if (!OFFLINE_USERNAME_PATTERN.test(username)) {
    throw new Error('Offline player name must be 3–16 characters: letters, numbers or underscore.');
  }
  return username;
}

function validateServerFields(input) {
  const host = String(input && input.host !== undefined && input.host !== null ? input.host : '').trim();
  const port = Number(input && input.port !== undefined && input.port !== null ? input.port : 25565);
  const version = String((input && input.version) || '1.21.11').trim();
  if (!version || version.length > 24) throw new Error('Enter a valid Minecraft version.');
  if (!host || host.length > 253 || /[\s/]/.test(host)) throw new Error('Enter a valid server host name or IP.');
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Port must be between 1 and 65535.');
  return { host, port, version };
}

// Validates a renderer-supplied "add account" request. Returns only known fields.
function parseNewAccountInput(input) {
  const authType = input && input.authType !== undefined ? input.authType : 'microsoft';
  if (!AUTH_TYPES.includes(authType)) throw new Error('Unknown account type.');
  const server = validateServerFields(input);
  const label = String((input && input.name) || '').trim();
  if (authType === 'offline') {
    const username = validateOfflineUsername(input && input.username);
    const name = label || username;
    if (name.length > 40) throw new Error('Account label must be 1–40 characters.');
    return { authType, name, username, ...server };
  }
  if (!label || label.length > 40) throw new Error('Account label must be 1–40 characters.');
  return { authType, name: label, ...server };
}

function serverIdentity(account) {
  return String(account.host).toLowerCase().replace(/\.$/, '') + ':' + account.port;
}

// Two bots with the same offline name on the same server would kick each other.
function hasDuplicateOfflineAccount(accounts, candidate) {
  if (accountAuthType(candidate) !== 'offline') return false;
  const wanted = String(candidate.username).toLowerCase();
  return accounts.some(account => accountAuthType(account) === 'offline'
    && String(account.username || '').toLowerCase() === wanted
    && serverIdentity(account) === serverIdentity(candidate));
}

// Options for mineflayer.createBot. Microsoft behaviour is unchanged; the offline
// branch passes no auth cache, no token callback and no password.
function buildBotOptions(account, microsoft = {}) {
  if (accountAuthType(account) === 'offline') {
    return { host: account.host, port: account.port, username: account.username, auth: 'offline', version: account.version };
  }
  return {
    host: account.host,
    port: account.port,
    username: account.id,
    auth: 'microsoft',
    profilesFolder: microsoft.profilesFolder,
    version: account.version,
    onMsaCode: microsoft.onMsaCode
  };
}

// Appends a hint when an offline bot is refused in a way that usually means the
// server verifies Microsoft accounts. The hint is a suggestion, not a diagnosis.
function explainConnectionFailure(account, text) {
  const message = String(text === undefined || text === null ? '' : text);
  if (accountAuthType(account) !== 'offline') return message;
  if (/verify|authenticat|online.?mode|encrypt|premium|session|whitelist|not.?white/i.test(message)) {
    return message + ' — This server may require Microsoft (online-mode) accounts or a whitelist; offline accounts only work on offline-mode servers.';
  }
  return message;
}

module.exports = {
  AUTH_TYPES, OFFLINE_USERNAME_PATTERN, OFFLINE_START_SPACING_MS,
  accountAuthType, validateOfflineUsername, validateServerFields, parseNewAccountInput,
  hasDuplicateOfflineAccount, buildBotOptions, explainConnectionFailure
};
