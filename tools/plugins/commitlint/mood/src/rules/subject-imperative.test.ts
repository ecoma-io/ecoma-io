import { parse } from '@commitlint/parse';
import { expect, test } from 'vitest';
import { subjectImperative } from './subject-imperative';

const messages = {
  empty: 'test:\n',
  noVerbs: 'test: cool things',
  numeric: 'test: 1.0.0',
  pastParticiple: 'test: done cool things',
  pastTense: 'test: did cool things',
  presentImperative: 'test: do cool things',
  presentParticiple: 'test: doing cool things',
  presentThirdPerson: 'test: does cool things',
  sentenceCase: 'test: Do cool things',
  baseFormVerb:
    'refactor(nx-plugin-lint): infer a single devtools lint target per project',
  baseFormVerbPastTense:
    'refactor(nx-plugin-lint): inferred a single devtools lint target per project',
  nounFirstMistagged: 'test: Async thing',
  capitalizedPastTense: 'test: Did cool things',
};

const parsed = {
  empty: parse(messages.empty),
  noVerbs: parse(messages.noVerbs),
  numeric: parse(messages.numeric),
  pastParticiple: parse(messages.pastParticiple),
  pastTense: parse(messages.pastTense),
  presentImperative: parse(messages.presentImperative),
  presentParticiple: parse(messages.presentParticiple),
  presentThirdPerson: parse(messages.presentThirdPerson),
  sentenceCase: parse(messages.sentenceCase),
  baseFormVerb: parse(messages.baseFormVerb),
  baseFormVerbPastTense: parse(messages.baseFormVerbPastTense),
  nounFirstMistagged: parse(messages.nounFirstMistagged),
  capitalizedPastTense: parse(messages.capitalizedPastTense),
};

test('with empty subject should succeed and no match', async () => {
  const [matches] = await subjectImperative(await parsed.empty);
  expect(matches).toBe(true);
});

test('with empty subject should succeed and never match', async () => {
  const [matches] = await subjectImperative(await parsed.empty, 'never');
  expect(matches).toBe(true);
});

test('with no verbs subject should succeed', async () => {
  const [matches] = await subjectImperative(await parsed.noVerbs, 'always');
  expect(matches).toBe(true);
});

test('with numeric subject should succeed', async () => {
  const [matches] = await subjectImperative(await parsed.numeric, 'always');
  expect(matches).toBe(true);
});

test('true for present-imperative', async () => {
  const [matches] = await subjectImperative(await parsed.presentImperative);
  expect(matches).toBe(true);
});

test('true for present-imperative in sentence case', async () => {
  const [matches] = await subjectImperative(await parsed.sentenceCase);
  expect(matches).toBe(true);
});

test('true for base-form verb subject', async () => {
  const [matches] = await subjectImperative(await parsed.baseFormVerb);
  expect(matches).toBe(true);
});

test('true for noun-first subject with an allowlisted mistagged noun', async () => {
  const [matches] = await subjectImperative(await parsed.nounFirstMistagged);
  expect(matches).toBe(true);
});

test('false for never against present-imperative', async () => {
  const [matches] = await subjectImperative(
    await parsed.presentImperative,
    'never',
  );
  expect(matches).toBe(false);
});

test('false for past-tense', async () => {
  const [matches, message] = await subjectImperative(await parsed.pastTense);
  expect(matches).toBe(false);
  expect(message).toBe(
    'subject must be in present-imperative mood. Words in other tenses: did - past-tense',
  );
});

test('false for past-participle', async () => {
  const [matches, message] = await subjectImperative(
    await parsed.pastParticiple,
  );
  expect(matches).toBe(false);
  expect(message).toBe(
    'subject must be in present-imperative mood. Words in other tenses: done - past-participle',
  );
});

test('false for present-participle', async () => {
  const [matches, message] = await subjectImperative(
    await parsed.presentParticiple,
  );
  expect(matches).toBe(false);
  expect(message).toBe(
    'subject must be in present-imperative mood. Words in other tenses: doing - present-participle',
  );
});

test('false for present-third-person', async () => {
  const [matches, message] = await subjectImperative(
    await parsed.presentThirdPerson,
  );
  expect(matches).toBe(false);
  expect(message).toBe(
    'subject must be in present-imperative mood. Words in other tenses: does - present-third-person',
  );
});

test('false for past-tense form of a base-form verb', async () => {
  const [matches, message] = await subjectImperative(
    await parsed.baseFormVerbPastTense,
  );
  expect(matches).toBe(false);
  expect(message).toBe(
    'subject must be in present-imperative mood. Words in other tenses: inferred - past-tense',
  );
});

test('false for capitalized past-tense subject', async () => {
  const [matches, message] = await subjectImperative(
    await parsed.capitalizedPastTense,
  );
  expect(matches).toBe(false);
  expect(message).toBe(
    'subject must be in present-imperative mood. Words in other tenses: did - past-tense',
  );
});
