type Status = AccountProfile['status'];
type Phase = AccountProfile['phase'];

// Mirrors electron/auth-prompt.cjs (the main process enforces the same rule on send).
export function canChatInPhase(status: Status, phase: Phase): boolean {
  if (status === 'online' || status === 'recovering') return true;
  return status === 'connecting' && (phase === 'joined' || phase === 'login-required' || phase === 'ready');
}

// "online" is shown only after the world spawned; earlier stages get their own labels.
export function phaseLabel(status: Status, phase: Phase): string {
  if (status !== 'connecting') return status;
  if (phase === 'login-required') return 'login required';
  if (phase === 'joined') return 'joined – awaiting entry';
  return 'connecting';
}
