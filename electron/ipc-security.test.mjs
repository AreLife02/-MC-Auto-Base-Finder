import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { isTrustedIpcSender, isValidAccountId } = require('./ipc-security.cjs');

function eventFor(url, options = {}) {
  const mainFrame = { url };
  const sender = { mainFrame };
  return {
    sender,
    senderFrame: options.subframe ? { url } : mainFrame
  };
}

describe('IPC sender security', () => {
  it('accepts only the current main window main frame', () => {
    const event = eventFor('file:///app/dist/index.html');
    expect(isTrustedIpcSender(event, event.sender, 'file:///app/dist/index.html')).toBe(true);
    expect(isTrustedIpcSender(event, {}, 'file:///app/dist/index.html')).toBe(false);
  });

  it('rejects subframes and unexpected renderer URLs', () => {
    const subframe = eventFor('file:///app/dist/index.html', { subframe: true });
    expect(isTrustedIpcSender(subframe, subframe.sender, 'file:///app/dist/index.html')).toBe(false);
    const external = eventFor('https://example.com/');
    expect(isTrustedIpcSender(external, external.sender, 'file:///app/dist/index.html')).toBe(false);
  });

  it('allows only the exact local Vite development origin', () => {
    const local = eventFor('http://127.0.0.1:5173/src/main.tsx');
    expect(isTrustedIpcSender(local, local.sender, '', true)).toBe(true);
    const spoofed = eventFor('http://127.0.0.1:5173.evil.example/');
    expect(isTrustedIpcSender(spoofed, spoofed.sender, '', true)).toBe(false);
  });
  it('accepts only generated version-4 profile identifiers', () => {
    expect(isValidAccountId('d9428888-122b-4c31-a6b8-6a6e6a2f2a11')).toBe(true);
    expect(isValidAccountId('../accounts.json')).toBe(false);
    expect(isValidAccountId('not-a-uuid')).toBe(false);
    expect(isValidAccountId(null)).toBe(false);
  });

});
