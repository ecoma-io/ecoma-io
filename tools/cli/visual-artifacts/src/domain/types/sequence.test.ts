import { describe, expect, it } from 'vitest';

import { parseSequencePayload } from './sequence';

const VALID = {
  title: 'Publish handshake',
  participants: [
    { id: 'cli', label: 'CLI' },
    { id: 'validator', label: 'Validator', sublabel: 'Node' },
  ],
  messages: [
    { from: 'cli', to: 'validator', label: 'validate output', variant: 'sync' },
    { from: 'validator', to: 'cli', label: 'findings', variant: 'return' },
  ],
} as const;

describe('sequence payload parsing', () => {
  it('accepts a payload with participants and messages', () => {
    expect(parseSequencePayload(VALID, 'sequence')).toEqual(VALID);
  });

  it('rejects a payload with a single participant', () => {
    expect(() =>
      parseSequencePayload(
        {
          title: 'Lone',
          participants: [{ id: 'cli', label: 'CLI' }],
          messages: [],
        },
        'sequence',
      ),
    ).toThrow(/sequence \/participants must NOT have fewer than 2 items/u);
  });

  it('rejects a payload without messages', () => {
    expect(() =>
      parseSequencePayload(
        {
          title: 'Silent',
          participants: [
            { id: 'one', label: 'One' },
            { id: 'two', label: 'Two' },
          ],
          messages: [],
        },
        'sequence',
      ),
    ).toThrow(/sequence \/messages must NOT have fewer than 1 items/u);
  });

  it('rejects a message label that is missing', () => {
    expect(() =>
      parseSequencePayload(
        {
          title: 'Unlabelled',
          participants: [
            { id: 'one', label: 'One' },
            { id: 'two', label: 'Two' },
          ],
          messages: [{ from: 'one', to: 'two' }],
        },
        'sequence',
      ),
    ).toThrow(/sequence \/messages\/0 must have required property 'label'/u);
  });

  it('rejects duplicate participant ids', () => {
    expect(() =>
      parseSequencePayload(
        {
          title: 'Dup',
          participants: [
            { id: 'cli', label: 'CLI' },
            { id: 'cli', label: 'CLI again' },
          ],
          messages: [{ from: 'cli', to: 'cli', label: 'ping' }],
        },
        'sequence',
      ),
    ).toThrow(
      /participants\/1\/id participant id "cli" is used more than once/u,
    );
  });

  it('rejects a message endpoint outside the participant set', () => {
    expect(() =>
      parseSequencePayload(
        {
          title: 'Ghost',
          participants: [
            { id: 'one', label: 'One' },
            { id: 'two', label: 'Two' },
          ],
          messages: [{ from: 'ghost', to: 'two', label: 'ping' }],
        },
        'sequence',
      ),
    ).toThrow(/messages\/0\/from "ghost" does not match any participant id/u);
  });

  it('rejects an unknown message variant', () => {
    expect(() =>
      parseSequencePayload(
        {
          title: 'Bad variant',
          participants: [
            { id: 'one', label: 'One' },
            { id: 'two', label: 'Two' },
          ],
          messages: [
            { from: 'one', to: 'two', label: 'ping', variant: 'dashed' },
          ],
        },
        'sequence',
      ),
    ).toThrow(/sequence \/messages\/0\/variant must be equal/u);
  });
});
