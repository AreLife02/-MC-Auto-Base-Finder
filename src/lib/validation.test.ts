import { describe, expect, it } from 'vitest';
import { validateAccountInput, parseOfflineUsernames } from './validation';

describe('validateAccountInput', () => {
  const valid = { name: 'Survival', host: 'play.example.net', port: 25565, version: '1.21.11' };
  it('accepts a valid profile', () => expect(validateAccountInput(valid)).toBeNull());
  it('rejects an empty label', () => expect(validateAccountInput({ ...valid, name: ' ' })).not.toBeNull());
  it('rejects an invalid port', () => expect(validateAccountInput({ ...valid, port: 70000 })).not.toBeNull());
  it('rejects whitespace in a host', () => expect(validateAccountInput({ ...valid, host: 'bad host' })).not.toBeNull());
});

describe('offline account validation', () => {
  const server = { host: 'play.example.net', port: 25565, version: '1.21.11' };
  it('needs only a valid player name (label optional)', () => {
    expect(validateAccountInput({ ...server, name: '', authType: 'offline', username: 'Scout_1' })).toBeNull();
    expect(validateAccountInput({ ...server, name: '', authType: 'offline', username: 'ab' })).not.toBeNull();
    expect(validateAccountInput({ ...server, name: '', authType: 'offline', username: 'bad name' })).not.toBeNull();
    expect(validateAccountInput({ ...server, name: '', authType: 'offline' })).not.toBeNull();
  });
  it('still requires a label for Microsoft accounts', () => {
    expect(validateAccountInput({ ...server, name: '', authType: 'microsoft' })).not.toBeNull();
  });
  it('splits pasted player names and removes duplicates', () => {
    expect(parseOfflineUsernames('Bot_1, Bot_2\nbot_1;Bot_3  Bot_2')).toEqual(['Bot_1', 'Bot_2', 'Bot_3']);
    expect(parseOfflineUsernames('  ')).toEqual([]);
  });
});
