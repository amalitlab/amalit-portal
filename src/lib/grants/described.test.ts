// portal#3552: a described grant (act.described, hadron-server#6406) is words, not a node-ref.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildSchema, GraphQLEnumType } from 'graphql';
import { DESCRIBED_ACTION, describedWords, isDescribed } from './described';
import { grantableAction } from './actions';
import { skipReasonLabel } from './install-report';

describe('describedWords', () => {
  const grant = (over: Record<string, unknown>) => ({ action: DESCRIBED_ACTION, values: { act: 'water the plants' }, ...over });

  it('reads the one value, act, of an act.described grant exactly as written', () => {
    const hostile = '<img src=x onerror=alert(1)> "quoted" \'single\' back\\slash\nsecond line';
    expect(describedWords(grant({ values: { act: hostile } }))).toBe(hostile);
  });

  it('is null for any other action, so a node-ref grant keeps its own rendering', () => {
    expect(describedWords(grant({ action: 'schedule.create', values: { entryNode: 'n1' } }))).toBeNull();
    expect(describedWords(grant({ action: 'schedule.create' }))).toBeNull();
  });

  it('is null when the values are not the one string act (nothing is invented or repaired)', () => {
    for (const values of [null, undefined, 'words', ['words'], {}, { act: 5 }, { act: '' }, { other: 'words' }]) {
      expect(describedWords(grant({ values })), JSON.stringify(values)).toBeNull();
    }
  });
});

describe('isDescribed', () => {
  it('goes by the action alone, so unreadable words are still a described grant', () => {
    expect(isDescribed({ action: DESCRIBED_ACTION })).toBe(true);
    expect(isDescribed({ action: 'schedule.create' })).toBe(false);
  });
});

describe('the create form stays closed to a described action', () => {
  it('grantableAction is false for act.described and true for a node-ref action', () => {
    expect(grantableAction({ name: DESCRIBED_ACTION, parameters: [{ name: 'act', type: 'act-text', refusesWildcard: true }] })).toBe(false);
    expect(grantableAction({ name: 'schedule.create', parameters: [{ name: 'entryNode', type: 'node-ref', refusesWildcard: true }] })).toBe(true);
  });
});

describe('skipReasonLabel', () => {
  it('words the described-act reason, and gives every code of the schema enum its own label', () => {
    // Read from the repo root, where vitest runs. A later schema re-export that adds a code fails here on purpose: it needs a label.
    const schema = buildSchema(readFileSync('schema/schema.graphql', 'utf8'));
    const codes = (schema.getType('InstallGrantSkipReason') as GraphQLEnumType).getValues().map((v) => v.name);
    expect(codes).toContain('DESCRIBED_ACT');
    const generic = skipReasonLabel('NOT_A_CODE');
    for (const code of codes) expect(skipReasonLabel(code), code).not.toBe(generic);
    expect(skipReasonLabel('DESCRIBED_ACT')).toMatch(/described in words/i);
  });

  it('keeps the generic label for an unknown code', () => {
    expect(skipReasonLabel('SOMETHING_NEW')).toBe('Reason not recognised by this page');
  });
});
