// Rule mood/subject-imperative port từ upstream
// actuallydamo/commitlint-plugin-tense (fork b24318d, MIT).

import type { Plugin } from '@commitlint/types';
import { subjectImperative } from './src/rules/subject-imperative';

const mood: Plugin = {
  rules: {
    'mood/subject-imperative': subjectImperative,
  },
};

export default mood;
export { subjectImperative };
