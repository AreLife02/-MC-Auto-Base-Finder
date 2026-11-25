import { describe, expect, it } from 'vitest';
import { validateAccountInput } from './validation';

describe('validateAccountInput', () => {
  const valid = { name: 'Survival', host: 'play.example.net', port: 25565, version: '1.21.11' };
  it('accepts a valid profile', () => expect(validateAccountInput(valid)).toBeNull());
  it('rejects an empty label', () => expect(validateAccountInput({ ...valid, name: ' ' })).not.toBeNull());
  it('rejects an invalid port', () => expect(validateAccountInput({ ...valid, port: 70000 })).not.toBeNull());
  it('rejects whitespace in a host', () => expect(validateAccountInput({ ...valid, host: 'bad host' })).not.toBeNull());
});
