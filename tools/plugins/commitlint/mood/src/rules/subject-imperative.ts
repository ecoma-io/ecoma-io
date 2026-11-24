import type { Rule } from '@commitlint/types';
import { ensureTense } from '../library/ensure-tense';

export const subjectImperative: Rule = (parsed, when = 'always') => {
  const { subject } = parsed;

  if (typeof subject !== 'string' || subject.match(/^[a-z]/i) == null) {
    return [true];
  }

  const { matches, offending } = ensureTense(subject);

  const offenders = offending
    .map(({ lemma, tense }) => `${lemma}${tense === '' ? '' : ` - ${tense}`}`)
    .join(',');

  return [
    when === 'never' ? !matches : matches,
    [
      'subject must be in present-imperative mood',
      when === 'never' ? 'not' : null,
      `. Words in other tenses: ${offenders}`,
    ]
      .filter(Boolean)
      .join(''),
  ];
};
