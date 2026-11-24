import { asciiHeaderRule } from './src/ascii-header';
import { englishOnlyRule } from './src/english-only';

const englishEnforcement = {
  rules: {
    'english-only': englishOnlyRule,
    'ascii-only-header': asciiHeaderRule,
  },
};

export default englishEnforcement;
export { asciiHeaderRule, englishOnlyRule };
