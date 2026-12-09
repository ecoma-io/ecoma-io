import { describe, expect, it } from 'vitest';

import {
  freshScramSalt,
  isScramVerifier,
  scramSalt,
  scramVerifier,
} from '../src/scram';

describe('scram verifier', () => {
  it('produces a pg-format SCRAM-SHA-256 verifier with deterministic salt', () => {
    const verifier = scramVerifier('postgres');
    expect(isScramVerifier(verifier)).toBe(true);
    expect(verifier.startsWith('SCRAM-SHA-256$4096:')).toBe(true);
    expect(scramSalt('postgres')).toBe(scramSalt('postgres'));
    expect(scramVerifier('postgres')).toBe(scramVerifier('postgres'));
  });

  it('differs across passwords and custom salts', () => {
    expect(scramVerifier('postgres')).not.toBe(scramVerifier('other'));
    expect(scramVerifier('postgres', freshScramSalt())).not.toBe(
      scramVerifier('postgres'),
    );
  });

  it('rejects non-verifier strings', () => {
    expect(isScramVerifier('postgres')).toBe(false);
    expect(isScramVerifier('SCRAM-SHA-256$4096:only-salt')).toBe(false);
  });
});
