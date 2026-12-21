/**
 * portal#3037: the pure half of the chat turn limits editor. The seven names are fixed; an empty field is unset; all empty clears
 * (null); a typed value is a positive whole number or a per-field reason; the server's field name is read back.
 */
import { describe, expect, it } from 'vitest';
import { CHAT_TURN_LIMIT_KEYS, chatTurnLimitFieldOf, mergeChatTurnLimitsForm, parseChatTurnLimitsForm, readChatTurnLimits, sameChatTurnLimitSettings, wasField } from './chat-turn-limits';
import serverErrors from './test/fixtures/hadron-server-chat-limit-errors.json';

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

  // portal#3511 item 2: the field name is the bare key, as the server's own validator raises it (fixture produced by running it).
  it('reads extensions.field from the server\'s real errors', () => {
    expect(chatTurnLimitFieldOf(serverErrors.errors.aboveMaximum.extensions)).toBe('requestMs');
    expect(chatTurnLimitFieldOf(serverErrors.errors.belowOne.extensions)).toBe('inputChars');
    // not an object: the server names the setting itself, which is none of the seven fields
    expect(chatTurnLimitFieldOf(serverErrors.errors.notAnObject.extensions)).toBeNull();
    // a key the server does not accept is not one the portal can show against a field
    expect(chatTurnLimitFieldOf(serverErrors.errors.unknownKey.extensions)).toBeNull();
  });
  it('knows the same seven names the server lists as its maximums', () => {
    expect([...CHAT_TURN_LIMIT_KEYS].sort()).toEqual(Object.keys(serverErrors.maximums).sort());
  });
});

// portal#3511 item 1 (hrn:node:hadronmemory.com:specs:cor:cht:020:01): the server replaces the whole object, so a save merges over the stored one.
describe('merge a save over the stored limits (portal#3511)', () => {
  const was = (o: Record<string, string>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [wasField(k as never), v]));
  it('keeps keys the portal does not offer, and keys it does not know yet, unchanged', () => {
    const stored = { inputChars: 500, criterionChars: 100, judgedReplyChars: 200, someNewLimit: 7 };
    const r = mergeChatTurnLimitsForm(form({ inputChars: '600', ...was({ inputChars: '500' }) }), stored);
    expect(r).toEqual({ ok: true, value: { inputChars: 600, criterionChars: 100, judgedReplyChars: 200, someNewLimit: 7 } });
  });
  it('changes only the fields the person edited: a field another client changed meanwhile is left as stored', () => {
    const stored = { inputChars: 500, requestMs: 9000 };
    // the page showed requestMs 8000; another client has set 9000 since; the person only edited inputChars
    const r = mergeChatTurnLimitsForm(form({ inputChars: '600', requestMs: '8000', ...was({ inputChars: '500', requestMs: '8000' }) }), stored);
    expect(r).toEqual({ ok: true, value: { inputChars: 600, requestMs: 9000 } });
  });
  it('clearing an edited field removes only that key', () => {
    const r = mergeChatTurnLimitsForm(form({ inputChars: '', requestMs: '9000', ...was({ inputChars: '500', requestMs: '9000' }) }), { inputChars: 500, requestMs: 9000, criterionChars: 100 });
    expect(r).toEqual({ ok: true, value: { requestMs: 9000, criterionChars: 100 } });
  });
  it('is null (clears the setting) only when nothing is left, not even a key the portal does not offer', () => {
    expect(mergeChatTurnLimitsForm(form({ inputChars: '', ...was({ inputChars: '500' }) }), { inputChars: 500 })).toEqual({ ok: true, value: null });
    expect(mergeChatTurnLimitsForm(form({ inputChars: '', ...was({ inputChars: '500' }) }), { inputChars: 500, criterionChars: 100 })).toEqual({ ok: true, value: { criterionChars: 100 } });
  });
  it('a form with no was.* fields (no script) counts every field as edited', () => {
    expect(mergeChatTurnLimitsForm(form({ inputChars: '5' }), { requestMs: 9000, criterionChars: 3 })).toEqual({ ok: true, value: { inputChars: 5, criterionChars: 3 } });
  });
  it('a value that fails the check is refused against its field, as before', () => {
    const r = mergeChatTurnLimitsForm(form({ inputChars: '0', ...was({ inputChars: '' }) }), {});
    expect(r.ok).toBe(false);
  });
  it('an unset stored value merges as an empty object', () => {
    expect(mergeChatTurnLimitsForm(form({ inputChars: '5', ...was({ inputChars: '' }) }), null)).toEqual({ ok: true, value: { inputChars: 5 } });
  });
});

// portal#3520: text that differs but means the same value (0500 for 500) must not count as a change to write.
describe('sameChatTurnLimitSettings (portal#3520)', () => {
  const was = (o: Record<string, string>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [wasField(k as never), v]));
  it('compares by value, whatever the key order', () => {
    expect(sameChatTurnLimitSettings({ inputChars: 500, requestMs: 9000 }, { requestMs: 9000, inputChars: 500 })).toBe(true);
    expect(sameChatTurnLimitSettings({ inputChars: 500 }, { inputChars: 501 })).toBe(false);
  });
  it('keys the portal does not offer count: a stored extra key is not the same as none', () => {
    expect(sameChatTurnLimitSettings({ inputChars: 500, criterionChars: 100 }, { inputChars: 500 })).toBe(false);
    expect(sameChatTurnLimitSettings({ inputChars: 500, criterionChars: 100 }, { criterionChars: 100, inputChars: 500 })).toBe(true);
  });
  it('nothing set is the same however it is stored: null and an empty object', () => {
    expect(sameChatTurnLimitSettings(null, {})).toBe(true);
    expect(sameChatTurnLimitSettings(null, null)).toBe(true);
    expect(sameChatTurnLimitSettings(null, { inputChars: 1 })).toBe(false);
  });
  it('merging 0500 over a stored 500 yields the stored object', () => {
    const stored = { inputChars: 500, criterionChars: 100 };
    const r = mergeChatTurnLimitsForm(form({ inputChars: '0500', ...was({ inputChars: '500' }) }), stored);
    expect(r.ok && sameChatTurnLimitSettings(r.value, stored)).toBe(true);
  });
});
