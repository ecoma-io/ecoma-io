import { RuleTester } from 'eslint';
import rule from './english-test-titles';

const ruleTester = new RuleTester();

ruleTester.run('english-test-titles', rule, {
  valid: [
    {
      name: 'accepts a plain English it title',
      code: "it('creates an account', () => {});",
    },
    {
      name: 'accepts a plain English describe title',
      code: "describe('account creation', () => { it('works', () => {}); });",
    },
    {
      name: 'accepts an English title through it.skip',
      code: "it.skip('skips gracefully', () => {});",
    },
    {
      name: 'accepts an English title through describe.only',
      code: "describe.only('only this suite', () => {});",
    },
    {
      name: 'accepts an English title through test.each',
      code: "test.each([1, 2])('handles %d', () => {});",
    },
    {
      name: 'accepts an English title through describe.each',
      code: "describe.each([[1, 2]])('suite for %s', () => {});",
    },
    {
      name: 'accepts an English template literal title',
      code: 'it(`renders without crashing`, () => {});',
    },
    {
      name: 'accepts a title with numbers hashes and identifiers',
      code: "it('renders Button variant destructive-2', () => {});",
    },
    {
      name: 'accepts a single weak ambiguous word verdict REVIEW',
      code: "it('cat', () => {});",
    },
    {
      name: 'accepts two weak words of the same language verdict REVIEW',
      code: "it('ban cap', () => {});",
    },
    {
      name: 'skips a non-string first argument',
      code: 'it(42, () => {});',
    },
    {
      name: 'skips a spread first argument',
      code: 'const args = []; it(...args);',
    },
    {
      name: 'skips a callee outside the test method set',
      code: "myDescribe('từ chối description không phải chuỗi', () => {});",
    },
    {
      name: 'skips a computed member callee outside the set',
      code: "registry['it']('từ chối description không phải chuỗi', () => {});",
    },
    {
      name: 'skips a chained call whose root is outside the set',
      code: "factory.each([])('từ chối description không phải chuỗi', () => {});",
    },
  ],
  invalid: [
    {
      name: 'reports a Vietnamese diacritics title',
      code: "it('từ chối description không phải chuỗi', () => {});",
      errors: [{ messageId: 'notEnglish' }],
    },
    {
      name: 'reports an ASCII Vietnamese word from the wordlist with token and language',
      code: "it('loi dang nhap', () => {});",
      errors: [
        {
          message:
            'Test title is not English: "loi" (vi), "nhap" (vi). See the english-validator wordlist policy. Note: ASCII Vietnamese outside the wordlist and genuinely ambiguous phrasing are not detectable.',
        },
      ],
    },
    {
      name: 'reports a non-English Latin word with token and language',
      code: "test('actualizar', () => {});",
      errors: [
        {
          message:
            'Test title is not English: "actualizar" (es). See the english-validator wordlist policy. Note: ASCII Vietnamese outside the wordlist and genuinely ambiguous phrasing are not detectable.',
        },
      ],
    },
    {
      name: 'reports a Vietnamese title through describe.skip',
      code: "describe.skip('tạo tài khoản', () => {});",
      errors: [{ messageId: 'notEnglish' }],
    },
    {
      name: 'reports a Vietnamese title through it.each',
      code: "it.each([{ name: 'x' }])('$name từ chối', () => {});",
      errors: [{ messageId: 'notEnglish' }],
    },
    {
      name: 'reports a Vietnamese title split across two template quasis',
      code: `const id = 1; it(\`loi\${id}nhap\`, () => {});`,
      errors: [{ messageId: 'notEnglish' }],
    },
  ],
});
