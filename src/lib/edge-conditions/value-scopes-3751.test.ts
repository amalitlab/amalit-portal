/**
 * portal#3751 (client of amalit-server#9663): the edge-condition editor keeps a condition on any of the chatbot's four value words
 * (and the person forms) as the author typed it: through the builder's model, to JSONLogic and back. memory.* is unchanged.
 * The scope list is one source (known-variables.ts), which the builder's picker and the entry-condition guard both read.
 */
import { describe, expect, it } from 'vitest';
import { deserialize, serialize } from './serializer.js';
import { KNOWN_VARIABLES, VALUE_WORD_SCOPES } from './known-variables.js';
import type { UiCondition } from './types.js';

const clause = (field: string): UiCondition => ({
  kind: 'group',
  combinator: 'and',
  children: [{ kind: 'clause', field, operator: '==', value: { kind: 'literal', literal: 'x' } }],
});

describe('the four value words round trip through the edge-condition editor', () => {
  it.each(['app.plan', 'task.source', 'channel.topic', 'user.weight', 'task.user.age', 'channel.user.age', 'user.weight.last'])(
    '%s',
    (field) => {
      const json = serialize(clause(field));
      expect(json).toEqual({ '==': [{ var: field }, 'x'] });
      const back = deserialize(json);
      expect(back.ok).toBe(true);
      expect(back.ok && serialize(back.ui)).toEqual(json);
    },
  );

  it('memory.x still round trips exactly as before (gate 3)', () => {
    const json = serialize(clause('memory.business_type'));
    expect(json).toEqual({ '==': [{ var: 'memory.business_type' }, 'x'] });
    const back = deserialize(json);
    expect(back.ok && serialize(back.ui)).toEqual(json);
  });

  it('a missing test keeps a value word too', () => {
    const json = { missing: ['user.age'] };
    const back = deserialize(json);
    expect(back.ok).toBe(true);
    expect(back.ok && serialize(back.ui)).toEqual(json);
  });
});

describe('the scope list is one source (gate 1)', () => {
  it('names the four words', () => {
    expect([...VALUE_WORD_SCOPES]).toEqual(['app', 'task', 'channel', 'user']);
  });

  it('the picker offers a starter for each of them, so an author can reach them without knowing the spelling', () => {
    const starters = KNOWN_VARIABLES.map((v) => v.path);
    for (const scope of VALUE_WORD_SCOPES) expect(starters, scope).toContain(`${scope}.`);
  });
});
