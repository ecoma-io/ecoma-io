import { RuleTester } from 'eslint';
import rule from './chronological-test-titles';

const ruleTester = new RuleTester();

ruleTester.run('chronological-test-titles', rule, {
  valid: [
    {
      name: 'accepts a behavioral it title',
      code: "it('creates an account', () => {});",
    },
    {
      name: 'accepts a behavioral describe title',
      code: "describe('account creation', () => { it('works', () => {}); });",
    },
    {
      name: 'accepts behavior wording through it.skip',
      code: "it.skip('skips gracefully', () => {});",
    },
    {
      name: 'accepts a template literal title',
      code: 'it(`renders without crashing`, () => {});',
    },
    {
      name: 'accepts domain vocabulary that reads as behavior',
      code: "it('renames the entry and reports a diff status', () => {});",
    },
    {
      name: 'accepts migration behavior of a migration feature',
      code: "it('migrates rows to the new table', () => {});",
    },
    {
      name: 'accepts legacy as a domain format name',
      code: "it('parses legacy payloads', () => {});",
    },
    {
      name: 'accepts hex colors and identifiers in titles',
      code: "it('renders Button variant destructive-2 with #767676', () => {});",
    },
    {
      name: 'accepts a title with numbers that are not references',
      code: "it('supports eslint 8', () => {});",
    },
    {
      name: 'skips a non-string first argument',
      code: 'it(42, () => {});',
    },
    {
      name: 'skips a callee outside the test method set',
      code: "myDescribe('phase 1 of the rollout', () => {});",
    },
    {
      name: 'skips a spread first argument',
      code: 'const args = []; it(...args);',
    },
  ],
  invalid: [
    {
      name: 'reports a phase title',
      code: "it('phase 2 of the rollout', () => {});",
      errors: [{ messageId: 'chronologicalTitle', data: { match: 'phase' } }],
    },
    {
      name: 'reports an epic title',
      code: "describe('epic: checkout', () => {});",
      errors: [{ messageId: 'chronologicalTitle', data: { match: 'epic' } }],
    },
    {
      name: 'reports a previously wording title',
      code: "it('previously threw for empty input', () => {});",
      errors: [
        { messageId: 'chronologicalTitle', data: { match: 'previously' } },
      ],
    },
    {
      name: 'reports a no longer wording title',
      code: "it('no longer throws for empty input', () => {});",
      errors: [
        { messageId: 'chronologicalTitle', data: { match: 'no longer' } },
      ],
    },
    {
      name: 'reports a refactor narrative title',
      code: "it('covers the store after the refactor', () => {});",
      errors: [
        { messageId: 'chronologicalTitle', data: { match: 'refactor' } },
      ],
    },
    {
      name: 'reports a ticket reference title',
      code: "it('handles the checkout flow (ticket 1234)', () => {});",
      errors: [
        { messageId: 'chronologicalTitle', data: { match: 'ticket 1234' } },
      ],
    },
    {
      name: 'reports a PR reference title',
      code: "it('matches PR #640 behavior', () => {});",
      errors: [{ messageId: 'chronologicalTitle', data: { match: 'PR #640' } }],
    },
    {
      name: 'reports a title through test.each',
      code: "test.each([1, 2])('milestone %d complete', () => {});",
      errors: [
        { messageId: 'chronologicalTitle', data: { match: 'milestone' } },
      ],
    },
  ],
});
