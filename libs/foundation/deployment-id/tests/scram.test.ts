import { describe, expect, it } from 'vitest';

import {
  freshScramSalt,
  isScramVerifier,
  scramSalt,
  scramVerifier,
} from '../src/scram';

describe('scram verifier', () => {
  it('derives a deterministic salt from a non-secret seed', () => {
    expect(scramSalt('local_role')).toBe(scramSalt('local_role'));
    expect(scramSalt('local_role')).not.toBe(scramSalt('other_role'));
  });

  it('produces a pg-format SCRAM-SHA-256 verifier for the given salt', () => {
    const salt = scramSalt('local_role');
    const verifier = scramVerifier('postgres', salt);

    expect(isScramVerifier(verifier)).toBe(true);
    expect(verifier.startsWith('SCRAM-SHA-256$4096:')).toBe(true);
    expect(verifier).toContain(salt);
    expect(scramVerifier('postgres', salt)).toBe(verifier);
  });

  it('differs across passwords and salts', () => {
    const salt = scramSalt('local_role');

    expect(scramVerifier('postgres', salt)).not.toBe(
      scramVerifier('other', salt),
    );
    expect(scramVerifier('postgres', freshScramSalt())).not.toBe(
      scramVerifier('postgres', salt),
    );
  });

  it('rejects non-verifier strings', () => {
    expect(isScramVerifier('postgres')).toBe(false);
    expect(isScramVerifier('SCRAM-SHA-256$4096:only-salt')).toBe(false);
  });
});
