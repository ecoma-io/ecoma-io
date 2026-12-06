import { Lexer, Tagger } from 'fast-tag-pos';
import { beforeAll, describe, expect, it, test, vitest } from 'vitest';
import { ensureTense } from './ensure-tense';

const subjects = {
  pastParticiple: 'done cool things',
  pastTense: 'did cool things',
  presentImperative: 'do cool things',
  presentParticiple: 'doing cool things',
  presentThirdPerson: 'does cool things',
  sentenceCase: 'Do cool things',
  negatedDo: "don't cool things",
  allowlisted: 'decouple cool things',
  baseFormVerb: 'infer a single devtools lint target per project',
  baseFormVerbPastTense: 'inferred cool things',
  baseFormVerbPastParticiple: 'monitored cool things',
  baseFormVerbPresentParticiple: 'monitoring cool things',
  baseFormVerbPresentThirdPerson: 'gathers cool things',
};

test('true for present-imperative', () => {
  const { matches } = ensureTense(subjects.presentImperative);
  expect(matches).toBe(true);
});

test('true for allowlisted imperative word', () => {
  const { matches } = ensureTense(subjects.allowlisted);
  expect(matches).toBe(true);
});

test('true for present-imperative in sentence case', () => {
  const { matches } = ensureTense(subjects.sentenceCase);
  expect(matches).toBe(true);
});

test("true for don't", () => {
  const { matches } = ensureTense(subjects.negatedDo);
  expect(matches).toBe(true);
});

test('false for past-tense', () => {
  const { matches, offending } = ensureTense(subjects.pastTense);
  expect(matches).toBe(false);
  expect(offending).toEqual([{ lemma: 'did', tense: 'past-tense' }]);
});

test('false for past-participle', () => {
  const { matches, offending } = ensureTense(subjects.pastParticiple);
  expect(matches).toBe(false);
  expect(offending).toEqual([{ lemma: 'done', tense: 'past-participle' }]);
});

test('false for present-participle', () => {
  const { matches, offending } = ensureTense(subjects.presentParticiple);
  expect(matches).toBe(false);
  expect(offending).toEqual([{ lemma: 'doing', tense: 'present-participle' }]);
});

test('false for present-third-person', () => {
  const { matches, offending } = ensureTense(subjects.presentThirdPerson);
  expect(matches).toBe(false);
  expect(offending).toEqual([{ lemma: 'does', tense: 'present-third-person' }]);
});

test('true for incorrect tense not in first word', () => {
  const { matches } = ensureTense('do cool things adds it now');
  expect(matches).toBe(true);
});

test('true for base-form verb tagged VB', () => {
  const { matches, offending } = ensureTense(subjects.baseFormVerb);
  expect(offending).toEqual([]);
  expect(matches).toBe(true);
});

test.each([
  'gather cool things',
  'monitor cool things',
  'enter cool things',
  'spawn cool things',
])('true for base-form verb %s', (subject) => {
  const { matches, offending } = ensureTense(subject);
  expect(offending).toEqual([]);
  expect(matches).toBe(true);
});

test.each(['async thing', 'thing cleanup', 'the thing that fails'])(
  'true for allowlisted noun mistagged as VBG in %s',
  (subject) => {
    const { matches, offending } = ensureTense(subject);
    expect(offending).toEqual([]);
    expect(matches).toBe(true);
  },
);

test('false for past-tense form of a base-form verb', () => {
  const { matches, offending } = ensureTense(subjects.baseFormVerbPastTense);
  expect(matches).toBe(false);
  expect(offending).toEqual([{ lemma: 'inferred', tense: 'past-tense' }]);
});

test('false for past-participle form of a base-form verb', () => {
  const { matches, offending } = ensureTense(
    subjects.baseFormVerbPastParticiple,
  );
  expect(matches).toBe(false);
  expect(offending).toEqual([{ lemma: 'monitored', tense: 'past-participle' }]);
});

test('false for present-participle form of a base-form verb', () => {
  const { matches, offending } = ensureTense(
    subjects.baseFormVerbPresentParticiple,
  );
  expect(matches).toBe(false);
  expect(offending).toEqual([
    { lemma: 'monitoring', tense: 'present-participle' },
  ]);
});

test('false for present-third-person form of a base-form verb', () => {
  const { matches, offending } = ensureTense(
    subjects.baseFormVerbPresentThirdPerson,
  );
  expect(matches).toBe(false);
  expect(offending).toEqual([
    { lemma: 'gathers', tense: 'present-third-person' },
  ]);
});

describe('when Tagger throw an error', () => {
  beforeAll(() => {
    vitest.spyOn(Tagger.prototype, 'tag').mockImplementation(() => {
      throw new Error('Test error');
    });
  });

  it('should succeed', () => {
    const { matches } = ensureTense(subjects.pastTense);
    expect(matches).toBe(true);
  });
});

describe('when Lexer throw an error', () => {
  beforeAll(() => {
    vitest.spyOn(Lexer.prototype, 'lex').mockImplementation(() => {
      throw new Error('Test error');
    });
  });

  it('should succeed', () => {
    const { matches } = ensureTense(subjects.pastTense);
    expect(matches).toBe(true);
  });
});
