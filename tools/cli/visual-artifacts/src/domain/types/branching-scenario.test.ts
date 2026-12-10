import { describe, expect, it } from 'vitest';

import {
  type BranchingScenarioPayload,
  branchingScenarioArtifactType,
  parseBranchingScenarioPayload,
  scenarioMaxScore,
} from './branching-scenario';

function scenarioPayload(
  overrides: Partial<BranchingScenarioPayload> = {},
): unknown {
  return {
    title: 'A scenario',
    start: 'open',
    nodes: [
      {
        id: 'open',
        kind: 'decision',
        heading: 'Open',
        blocks: [{ kind: 'prose', text: 'Choose.' }],
        choices: [
          { id: 'good', label: 'Good.', next: 'win', score: 2 },
          { id: 'bad', label: 'Bad.', next: 'lose' },
        ],
      },
      { id: 'win', kind: 'end', heading: 'Win', score: 3 },
      { id: 'lose', kind: 'end', heading: 'Lose', score: 0 },
    ],
    ...overrides,
  };
}

describe('branching scenario graph invariants', () => {
  it('ships a fixtures payload that passes its own schema', () => {
    expect(branchingScenarioArtifactType.fixtures.length).toBeGreaterThan(0);
    for (const fixture of branchingScenarioArtifactType.fixtures) {
      expect(() => parseBranchingScenarioPayload(fixture)).not.toThrow();
    }
  });

  it('accepts a valid graph', () => {
    expect(parseBranchingScenarioPayload(scenarioPayload()).nodes).toHaveLength(
      3,
    );
  });

  it('rejects a duplicated node id', () => {
    expect(() =>
      parseBranchingScenarioPayload(
        scenarioPayload({
          nodes: [
            {
              id: 'open',
              kind: 'decision',
              heading: 'Open',
              blocks: [{ kind: 'prose', text: 'Choose.' }],
              choices: [
                { id: 'good', label: 'Good.', next: 'open' },
                { id: 'bad', label: 'Bad.', next: 'open' },
              ],
            },
            { id: 'open', kind: 'end', heading: 'End' },
          ],
        }),
      ),
    ).toThrow(/node id "open" is used more than once/u);
  });

  it('rejects a decision node without blocks', () => {
    expect(() =>
      parseBranchingScenarioPayload(
        scenarioPayload({
          nodes: [
            {
              id: 'open',
              kind: 'decision',
              heading: 'Open',
              choices: [
                { id: 'good', label: 'Good.', next: 'win' },
                { id: 'bad', label: 'Bad.', next: 'lose' },
              ],
            },
            { id: 'win', kind: 'end', heading: 'Win' },
            { id: 'lose', kind: 'end', heading: 'Lose' },
          ],
        }),
      ),
    ).toThrow(/kind "decision" requires a "blocks" field/u);
  });

  it('rejects a score on a decision node', () => {
    expect(() =>
      parseBranchingScenarioPayload(
        scenarioPayload({
          nodes: [
            {
              id: 'open',
              kind: 'decision',
              heading: 'Open',
              score: 1,
              blocks: [{ kind: 'prose', text: 'Choose.' }],
              choices: [
                { id: 'good', label: 'Good.', next: 'win' },
                { id: 'bad', label: 'Bad.', next: 'lose' },
              ],
            },
            { id: 'win', kind: 'end', heading: 'Win' },
            { id: 'lose', kind: 'end', heading: 'Lose' },
          ],
        }),
      ),
    ).toThrow(/decision nodes cannot carry a score/u);
  });

  it('rejects a choice pointing at an unknown node', () => {
    expect(() =>
      parseBranchingScenarioPayload(
        scenarioPayload({
          nodes: [
            {
              id: 'open',
              kind: 'decision',
              heading: 'Open',
              blocks: [{ kind: 'prose', text: 'Choose.' }],
              choices: [
                { id: 'good', label: 'Good.', next: 'gone' },
                { id: 'bad', label: 'Bad.', next: 'lose' },
              ],
            },
            { id: 'lose', kind: 'end', heading: 'Lose' },
          ],
        }),
      ),
    ).toThrow(/next references unknown node "gone"/u);
  });

  it('rejects a start node that is not a decision', () => {
    expect(() =>
      parseBranchingScenarioPayload(
        scenarioPayload({
          start: 'win',
          nodes: [
            {
              id: 'open',
              kind: 'decision',
              heading: 'Open',
              blocks: [{ kind: 'prose', text: 'Choose.' }],
              choices: [
                { id: 'good', label: 'Good.', next: 'win' },
                { id: 'bad', label: 'Bad.', next: 'lose' },
              ],
            },
            { id: 'win', kind: 'end', heading: 'Win' },
            { id: 'lose', kind: 'end', heading: 'Lose' },
          ],
        }),
      ),
    ).toThrow(/start node "win" must be a decision node/u);
  });

  it('rejects a cycle reachable from the start', () => {
    expect(() =>
      parseBranchingScenarioPayload(
        scenarioPayload({
          nodes: [
            {
              id: 'open',
              kind: 'decision',
              heading: 'Open',
              blocks: [{ kind: 'prose', text: 'Choose.' }],
              choices: [
                { id: 'a', label: 'A.', next: 'second' },
                { id: 'b', label: 'B.', next: 'lose' },
              ],
            },
            {
              id: 'second',
              kind: 'decision',
              heading: 'Second',
              blocks: [{ kind: 'prose', text: 'Choose.' }],
              choices: [
                { id: 'c', label: 'C.', next: 'open' },
                { id: 'd', label: 'D.', next: 'lose' },
              ],
            },
            { id: 'lose', kind: 'end', heading: 'Lose' },
          ],
        }),
      ),
    ).toThrow(/contains a cycle: open -> second -> open/u);
  });

  it('rejects a node unreachable from the start', () => {
    expect(() =>
      parseBranchingScenarioPayload(
        scenarioPayload({
          nodes: [
            {
              id: 'open',
              kind: 'decision',
              heading: 'Open',
              blocks: [{ kind: 'prose', text: 'Choose.' }],
              choices: [
                { id: 'a', label: 'A.', next: 'win' },
                { id: 'b', label: 'B.', next: 'lose' },
              ],
            },
            { id: 'win', kind: 'end', heading: 'Win' },
            { id: 'lose', kind: 'end', heading: 'Lose' },
            { id: 'orphan', kind: 'end', heading: 'Orphan' },
          ],
        }),
      ),
    ).toThrow(/node "orphan" is unreachable from start "open"/u);
  });

  it('rejects a graph that offers no way out of the decisions', () => {
    expect(() =>
      parseBranchingScenarioPayload({
        title: 'A scenario',
        start: 'open',
        nodes: [
          {
            id: 'open',
            kind: 'decision',
            heading: 'Open',
            blocks: [{ kind: 'prose', text: 'Choose.' }],
            choices: [
              { id: 'a', label: 'A.', next: 'lose' },
              { id: 'b', label: 'B.', next: 'lose' },
            ],
          },
          {
            id: 'lose',
            kind: 'decision',
            heading: 'Lose',
            blocks: [{ kind: 'prose', text: 'Choose.' }],
            choices: [
              { id: 'c', label: 'C.', next: 'open' },
              { id: 'd', label: 'D.', next: 'open' },
            ],
          },
        ],
      }),
    ).toThrow(/contains a cycle/u);
  });

  it('rejects choices offered by an end node', () => {
    expect(() =>
      parseBranchingScenarioPayload(
        scenarioPayload({
          nodes: [
            {
              id: 'open',
              kind: 'decision',
              heading: 'Open',
              blocks: [{ kind: 'prose', text: 'Choose.' }],
              choices: [
                { id: 'a', label: 'A.', next: 'win' },
                { id: 'b', label: 'B.', next: 'win' },
              ],
            },
            {
              id: 'win',
              kind: 'end',
              heading: 'Win',
              choices: [
                { id: 'c', label: 'C.', next: 'open' },
                { id: 'd', label: 'D.', next: 'open' },
              ],
            },
          ],
        }),
      ),
    ).toThrow(/end nodes cannot offer choices/u);
  });
});

describe('branching scenario scoring', () => {
  it('computes the maximum score from the fixture as the longest path', () => {
    for (const fixture of branchingScenarioArtifactType.fixtures) {
      expect(scenarioMaxScore(fixture as BranchingScenarioPayload)).toBe(7);
    }
  });

  it('picks the best branch through a diamond graph', () => {
    const diamond: BranchingScenarioPayload = {
      title: 'Diamond',
      start: 'start',
      nodes: [
        {
          id: 'start',
          kind: 'decision',
          heading: 'Start',
          blocks: [{ kind: 'prose', text: 'Choose.' }],
          choices: [
            { id: 'long', label: 'Long.', next: 'middle', score: 3 },
            { id: 'short', label: 'Short.', next: 'end', score: 0 },
          ],
        },
        {
          id: 'middle',
          kind: 'decision',
          heading: 'Middle',
          blocks: [{ kind: 'prose', text: 'Choose.' }],
          choices: [
            { id: 'finish', label: 'Finish.', next: 'end', score: 4 },
            { id: 'other', label: 'Other.', next: 'end', score: 0 },
          ],
        },
        { id: 'end', kind: 'end', heading: 'End', score: 1 },
      ],
    };
    expect(scenarioMaxScore(diamond)).toBe(8);
  });
});
