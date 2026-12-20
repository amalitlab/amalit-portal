/**
 * portal#3037: the pure half of the chat turn limits editor. The seven names are fixed; an empty field is unset; all empty clears
 * (null); a typed value is a positive whole number or a per-field reason; the server's field name is read back.
 */
import { describe, expect, it } from 'vitest';
import { CHAT_TURN_LIMIT_KEYS, chatTurnLimitFieldOf, parseChatTurnLimitsForm, readChatTurnLimits } from './chat-turn-limits';

const form = (o: Record<string, string>) => { const fd = new FormData(); for (const [k, v] of Object.entries(o)) fd.set(k, v); return fd; };

describe('chat turn limits (portal#3037)', () => {
  it('lists exactly the seven settable limits, never criterionChars or judgedReplyChars', () => {
    expect([...CHAT_TURN_LIMIT_KEYS]).toEqual(['inputChars', 'historyMessages', 'historyChars', 'outputTokens', 'judgeOutputTokens', 'modelCallMs', 'requestMs']);
  });
  it('sends only the filled fields', () => {
    expect(parseChatTurnLimitsForm(form({ inputChars: ' 500 ', requestMs: '' }))).toEqual({ ok: true, value: { inputChars: 500 } });
  });
  it('clears with null when every field is empty (clearing a field unsets it)', () => {
    expect(parseChatTurnLimitsForm(form({ inputChars: '', historyChars: '  ' }))).toEqual({ ok: true, value: null });
    expect(parseChatTurnLimitsForm(new FormData())).toEqual({ ok: true, value: null });
  });
  it.each(['0', '-1', '1.5', '1e3', 'abc', '１２', '1,000', '99999999999999999999'])('refuses %j with a reason on that field only', (bad) => {
    const r = parseChatTurnLimitsForm(form({ inputChars: bad, requestMs: '5' }));
    expect(r.ok).toBe(false);
    if (!r.ok) { expect(Object.keys(r.errors)).toEqual(['inputChars']); expect(r.errors.inputChars).toMatch(/whole number/); }
  });
  it('reads back only the seven keys with positive whole numbers', () => {
    expect(readChatTurnLimits({ inputChars: 5, criterionChars: 9, requestMs: 0, outputTokens: 1.5, historyChars: '7' })).toEqual({ inputChars: 5 });
    expect(readChatTurnLimits(null)).toEqual({});
    expect(readChatTurnLimits([1])).toEqual({});
  });
  it('names the field the server refused, only when it is one of the seven', () => {
    expect(chatTurnLimitFieldOf({ code: 'BAD_USER_INPUT', field: 'requestMs' })).toBe('requestMs');
    expect(chatTurnLimitFieldOf({ field: 'criterionChars' })).toBeNull();
    expect(chatTurnLimitFieldOf(null)).toBeNull();
  });
});
