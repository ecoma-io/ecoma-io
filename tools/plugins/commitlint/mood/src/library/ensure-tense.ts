import { Lexer, type TaggedSentence, Tagger, TagType } from 'fast-tag-pos';
import { allowlist as defaultAllowlist } from './allowlist';

const lexer = new Lexer();
const tagger = new Tagger();

function getLemmata(input: string): string[] {
  try {
    return lexer.lex(input);
  } catch (_err) {
    return [];
  }
}

function getTags(lemmata: string[]): TaggedSentence {
  try {
    return tagger.tag(lemmata);
  } catch (_err) {
    return [];
  }
}

function getTenseFromTag(tag: string): string {
  const tenses: { [key: string]: string } = {
    'past-participle': TagType.VBN,
    'past-tense': TagType.VBD,
    'present-imperative': TagType.VBP,
    'present-participle': TagType.VBG,
    'present-third-person': TagType.VBZ,
  };
  const tense = Object.keys(tenses).find((key) => tenses[key] === tag);
  return tense !== undefined ? tense : '';
}

// fast-tag-pos tags most base-form verbs VB, not VBP; an initial VB in a
// subject is the imperative, so both tags count as present-imperative mood.
const presentImperativeTags = [TagType.VB, TagType.VBP];

export const ensureTense = (
  input: string,
): { matches: boolean; offending: Array<{ lemma: string; tense: string }> } => {
  const lemmata = getLemmata(input.toLowerCase().replace("don't", 'do not'));
  const tagged = getTags(lemmata);
  const verb = tagged.find(
    ([lemma, tag]) => tag[0] === 'V' || defaultAllowlist.includes(lemma),
  );

  const offending =
    verb !== undefined &&
    !presentImperativeTags.includes(verb[1]) &&
    !defaultAllowlist.includes(verb[0])
      ? [{ lemma: verb[0], tense: getTenseFromTag(verb[1]) }]
      : [];

  return {
    matches: offending.length === 0,
    offending,
  };
};
