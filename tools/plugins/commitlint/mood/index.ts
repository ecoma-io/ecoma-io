// Rule mood/subject-imperative port từ upstream
// actuallydamo/commitlint-plugin-tense
// (https://github.com/actuallydamo/commitlint-plugin-tense, MIT).

import type { Plugin } from '@commitlint/types';
import { subjectImperative } from './src/rules/subject-imperative';

const mood: Plugin = {
  rules: {
    'mood/subject-imperative': subjectImperative,
  },
};

export default mood;
