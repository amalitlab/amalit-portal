/** portal#3765 (amalit-server#9712): the two refusals a private ask can come back with are shown in words, never as codes. */
import { describe, expect, it } from 'vitest';
import { questionRefusal } from './refusal';

describe('private-question refusals (#3765 condition 5)', () => {
  it.each(['QUESTION_PRIVATE_ASKER_REFUSED', 'QUESTION_PRIVATE_UNAVAILABLE'])('%s is shown in the portal’s own words', (code) => {
    const r = questionRefusal(code);
    expect(r).not.toBeNull();
    expect(r!.text).not.toMatch(/QUESTION_|_/);
    expect(r!.text.length).toBeGreaterThan(20);
    expect(r!.status).toBeGreaterThanOrEqual(400);
  });

  it('the two read differently, and neither says what is at the member’s place (the server says nothing about it)', () => {
    const a = questionRefusal('QUESTION_PRIVATE_ASKER_REFUSED')!.text;
    const u = questionRefusal('QUESTION_PRIVATE_UNAVAILABLE')!.text;
    expect(a).not.toBe(u);
    expect(u).not.toMatch(/awaiting|mirror|split|already/i);
  });

  it('a stranger’s answer is the same words as any other missing question: no “private” hint (condition 3)', () => {
    const missing = questionRefusal('QUESTION_NOT_FOUND')!;
    expect(missing.text).not.toMatch(/private/i);
    expect(questionRefusal('QUESTION_LOG_NOT_FOUND')!.text).not.toMatch(/private/i);
  });
});
