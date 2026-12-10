import { describe, expect, it } from 'vitest';

import {
  parseTimelinePayload,
  sortTimelineEvents,
  timelineArtifactType,
} from './timeline';

const FIXTURE = parseTimelinePayload(timelineArtifactType.fixtures[0]);

describe('timeline payload contract', () => {
  it('declares payload schema version 1', () => {
    expect(timelineArtifactType.typeId).toBe('timeline');
    expect(timelineArtifactType.payloadSchemaVersion).toBe(1);
  });

  it('accepts its own fixture payload', () => {
    expect(() => parseTimelinePayload(FIXTURE)).not.toThrow();
  });

  it('rejects a date that is not in ISO form', () => {
    expect(() =>
      parseTimelinePayload({
        title: 'Bad dates',
        ontology: 'development-history',
        events: [{ id: 'e1', date: '02/10/2026', title: 'Event' }],
      }),
    ).toThrow(/does not match its schema/u);
  });

  it('rejects an unknown ontology', () => {
    expect(() =>
      parseTimelinePayload({
        title: 'Bad ontology',
        ontology: 'roadmap',
        events: [],
      }),
    ).toThrow(/does not match its schema/u);
  });
});

describe('timeline event invariants', () => {
  it('rejects duplicate event ids', () => {
    expect(() =>
      parseTimelinePayload({
        ...FIXTURE,
        events: [
          ...FIXTURE.events,
          { id: 'adr-0001-cli-first', date: '2026-10-03', title: 'Clone' },
        ],
      }),
    ).toThrow(
      'events/2/id event id "adr-0001-cli-first" is used by more than one event',
    );
  });

  it('rejects a well-formed date that does not exist in the calendar', () => {
    expect(() =>
      parseTimelinePayload({
        ...FIXTURE,
        events: [{ id: 'e1', date: '2026-02-30', title: 'Impossible' }],
      }),
    ).toThrow('events/0/date "2026-02-30" is not a real calendar date');
  });

  it('rejects a decision status in the development-history ontology', () => {
    expect(() =>
      parseTimelinePayload({
        title: 'History',
        ontology: 'development-history',
        events: [
          {
            id: 'e1',
            date: '2026-01-01',
            title: 'Commit',
            status: 'accepted',
          },
        ],
      }),
    ).toThrow(
      'events/0/status decision statuses are only valid for the architecture-decisions ontology',
    );
  });
});

describe('timeline ordering', () => {
  it('sorts events by date then id without mutating the input', () => {
    const input = [...FIXTURE.events];
    const sorted = sortTimelineEvents(input);
    expect(sorted.map((event) => event.id)).toEqual([
      'adr-0001-cli-first',
      'adr-0002-schema-registry',
    ]);
    expect(input.map((event) => event.id)).toEqual([
      'adr-0002-schema-registry',
      'adr-0001-cli-first',
    ]);
  });

  it('breaks date ties by id', () => {
    const sorted = sortTimelineEvents([
      { id: 'beta', date: '2026-01-01', title: 'Beta' },
      { id: 'alpha', date: '2026-01-01', title: 'Alpha' },
    ]);
    expect(sorted.map((event) => event.id)).toEqual(['alpha', 'beta']);
  });
});
