import { describe, expect, it } from 'vitest';
import { isSemanticId, parseSemanticId, semanticId } from './semantic-id.ts';

describe('semanticId', () => {
  it('builds a semantic identity from context, kind and name', () => {
    expect(semanticId('identity', 'aggregate', 'otp-challenge')).toBe(
      'identity:aggregate:otp-challenge',
    );
  });

  it.each(['Identity', '1identity', 'ident_ity', 'identity--core', ''])(
    'rejects invalid context %s',
    (context) => {
      expect(() => semanticId(context, 'aggregate', 'otp-challenge')).toThrow(
        TypeError,
      );
    },
  );

  it.each(['OtpChallenge', '1challenge', 'otp_challenge', ''])(
    'rejects invalid name %s',
    (name) => {
      expect(() => semanticId('identity', 'aggregate', name)).toThrow(
        TypeError,
      );
    },
  );
});

describe('parseSemanticId', () => {
  it('returns the parts of a well-formed semantic identity', () => {
    expect(
      parseSemanticId('identity:domain-event:otp-challenge-issued'),
    ).toEqual({
      context: 'identity',
      kind: 'domain-event',
      name: 'otp-challenge-issued',
    });
  });

  it('parses pivotal-event identities', () => {
    expect(parseSemanticId('ecoma:pivotal-event:gpu-supply-added')).toEqual({
      context: 'ecoma',
      kind: 'pivotal-event',
      name: 'gpu-supply-added',
    });
  });

  it('parses service identities', () => {
    expect(parseSemanticId('ecoma:service:platform-api')).toEqual({
      context: 'ecoma',
      kind: 'service',
      name: 'platform-api',
    });
  });

  it('parses infrastructure identities', () => {
    expect(parseSemanticId('ecoma:infrastructure:postgresql')).toEqual({
      context: 'ecoma',
      kind: 'infrastructure',
      name: 'postgresql',
    });
  });

  it.each([
    'identity:aggregate',
    'identity:aggregate:name:extra',
    'identity:unknown-kind:name',
    'identity:aggregate:Name',
    ':aggregate:name',
  ])('rejects malformed value %s', (value) => {
    expect(parseSemanticId(value)).toBeUndefined();
  });

  it('narrows strings through isSemanticId', () => {
    expect(isSemanticId('identity:aggregate:otp-challenge')).toBe(true);
    expect(isSemanticId('not a semantic id')).toBe(false);
  });
});
