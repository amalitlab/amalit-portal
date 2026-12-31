/**
 * portal#3751 (client of amalit-server#9663): the chatbot's four value words. A start condition may read app., task. and user. values
 * (and the person form task.user.) and is refused, before save and in plain words, when it names channel.* or channel.user.*: a chat
 * that does not exist yet has no channel values. memory.* and agent.* are as before; an unknown word is still refused.
 */
import { describe, expect, it } from 'vitest';
import { ENTRY_CONDITION_SCOPES, conversationEntryConditionSchema, entryConditionScopeViolation } from './conversation-entry-condition-form';
import { entryConditionErrorMessage } from '$lib/edge-conditions/error-messages';

const eq = (path: string) => ({ '==': [{ var: path }, 'x'] });
const parse = (condition: unknown) =>
  conversationEntryConditionSchema.safeParse({ systemMemoryId: 'mem-1', convLoc: 'conversations:demo', condition: JSON.stringify(condition) });

describe('a start condition reads app., task. and user. values', () => {
  it.each(['app.plan', 'task.source', 'user.weight', 'user.weight.last', 'task.user.age'])('%s is allowed', (path) => {
    expect(entryConditionScopeViolation(eq(path))).toBeNull();
    expect(parse(eq(path)).success).toBe(true);
  });

  it('also inside missing and missing_some', () => {
    expect(entryConditionScopeViolation({ missing: ['user.age'] })).toBeNull();
    expect(entryConditionScopeViolation({ missing_some: [1, ['app.a', 'task.b']] })).toBeNull();
  });
});

describe('a start condition naming channel.* is refused before save (gate 2)', () => {
  it.each(['channel.topic', 'channel.user.age'])('%s is named as the violation and never parses', (path) => {
    expect(entryConditionScopeViolation(eq(path))).toBe(path);
    const r = parse(eq(path));
    expect(r.success).toBe(false);
  });

  it('says why in plain words: the chat has not started, so it has no channel values', () => {
    const r = parse(eq('channel.topic'));
    const text = !r.success ? r.error.issues[0].message : '';
    expect(text).toMatch(/channel/i);
    expect(text).toMatch(/hasn.t started|not started|doesn.t exist yet/i);
    expect(text).not.toMatch(/SCOPE_NOT_AVAILABLE_AT_START|UNKNOWN_SCOPE/);
  });

  it('the server’s SCOPE_NOT_AVAILABLE_AT_START reads the same words, so the two refusals agree', () => {
    const wire = { response: { errors: [{ message: 'raw', extensions: { code: 'INVALID_ENTRY_CONDITION', reason: 'SCOPE_NOT_AVAILABLE_AT_START' } }] } };
    const r = parse(eq('channel.topic'));
    expect(entryConditionErrorMessage(wire, 'Fallback')).toBe(!r.success ? r.error.issues[0].message : '');
  });
});

describe('nothing else about a start condition changes (gate 3, 4)', () => {
  it('memory.* and agent.* are still allowed, chat.* and message.data.* still refused', () => {
    expect(entryConditionScopeViolation(eq('memory.business_type'))).toBeNull();
    expect(entryConditionScopeViolation(eq('agent.config.x'))).toBeNull();
    expect(entryConditionScopeViolation(eq('chat.message_count'))).toBe('chat.message_count');
    expect(entryConditionScopeViolation(eq('message.data.x'))).toBe('message.data.x');
  });

  it('a word that is none of the known scopes is refused, not quietly allowed', () => {
    expect(entryConditionScopeViolation(eq('properties.x'))).toBe('properties.x');
    expect(entryConditionScopeViolation(eq('users.x'))).toBe('users.x');
  });

  it('keeps the allowed scopes in one exported place: memory, agent and the three value words that exist at start', () => {
    expect([...ENTRY_CONDITION_SCOPES].sort()).toEqual(['agent', 'app', 'memory', 'task', 'user']);
  });

  it('a server UNKNOWN_SCOPE still reads as an invalid start condition, never as a channel message', () => {
    const wire = { response: { errors: [{ message: 'raw', extensions: { code: 'INVALID_ENTRY_CONDITION', reason: 'UNKNOWN_SCOPE' } }] } };
    expect(entryConditionErrorMessage(wire, 'Fallback')).toBe("This start condition isn't valid. Check it and try again.");
  });
});
