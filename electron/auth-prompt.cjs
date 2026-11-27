// Detects server messages that ask the player to log in or register (AuthMe, nLogin,
// OpenLogin, Turkish servers...). Detection only changes what the app shows; nothing
// is ever sent automatically and no verification or captcha is bypassed.
const PROMPT_PATTERNS = [
  /\/(login|l|log)\b/i,
  /\/(register|reg)\b/i,
  /\b(please|pls)\s+(log\s?in|login|register)\b/i,
  /\b(log\s?in|login|register)\s+(with|using|to|first|using)\b/i,
  /\bgiri[sş]\s+yap/i,
  /\bkay[ıi]t\s+ol/i,
  /\b[sş]ifre(ni|nizi)?\s+(gir|yaz)/i,
  /\bpassword\b.*\b(login|register)\b|\b(login|register)\b.*\bpassword\b/i
];

function looksLikeAuthPrompt(text) {
  const value = String(text || '').slice(0, 500);
  return PROMPT_PATTERNS.some(pattern => pattern.test(value));
}

// Connection phases. `status` stays the coarse state shown in lists; `phase` says how
// far a connecting bot really got.
//   connecting     socket/handshake in progress, chat not possible yet
//   joined         the server accepted the connection (play login) - chat works
//   login-required the server asked for /login or /register - chat works
//   ready          the world spawned - the bot is in game ("online")
const PHASES = ['connecting', 'joined', 'login-required', 'ready'];
const CHAT_PHASES = ['joined', 'login-required', 'ready'];

function canChatInPhase(status, phase) {
  if (status === 'online' || status === 'recovering') return true;
  return status === 'connecting' && CHAT_PHASES.includes(phase);
}

module.exports = { looksLikeAuthPrompt, canChatInPhase, PHASES, CHAT_PHASES };
