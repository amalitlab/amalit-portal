import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { questionLogRefusal, questionRefusal, questionSettingsRefusal, refusalNeedsReload } from './refusal';

describe('question refusals (portal#2234)', () => {
  it.each(['QUESTION_FORBIDDEN', 'QUESTION_LOG_NOT_FOUND', 'FORBIDDEN'])('%s has the portal\'s own text and is not a generic 500', (code) => {
    const r = questionRefusal(code);
    expect(r).not.toBeNull();
    expect(r!.status).toBeLessThan(500);
    expect(r!.text).not.toContain(code);
  });
  it('an unknown code is null', () => expect(questionRefusal('SOMETHING_ELSE')).toBeNull());
  it.each(['NODE_WRITE_CONFLICT', 'QUESTION_UNKNOWN_OPTION', 'QUESTION_WITHDRAWN', 'QUESTION_NOT_ANSWERED', 'QUESTION_NOT_FOUND'])('%s reloads the card', (c) => expect(refusalNeedsReload(c)).toBe(true));
  it('a forbidden refusal does not reload', () => expect(refusalNeedsReload('QUESTION_FORBIDDEN')).toBe(false));

  // Read from the snapshot, not copied by hand, so a code the server adds to a question mutation fails here.
  const schema = readFileSync(new URL('../../../schema/schema.graphql', import.meta.url), 'utf8');
  const documentedCodes = (field: string): string[] => {
    const m = schema.match(new RegExp(`\"\"\"([^\"]*?)\"\"\"\\s*\\n\\s*${field}\\(`));
    return m ? [...new Set(m[1].match(/\b(?:QUESTION_[A-Z_]+|NODE_WRITE_CONFLICT)\b/g) ?? [])] : [];
  };
  it.each(['answerQuestion', 'retractQuestionAnswer', 'withdrawQuestion'])('every code %s documents in the schema has the portal\'s own text', (field) => {
    const codes = documentedCodes(field);
    if (field !== 'withdrawQuestion') expect(codes.length).toBeGreaterThan(0);
    for (const code of codes) expect(questionRefusal(code), code).not.toBeNull();
  });

  // portal#3769 (amalit-server#9710): a non-manager is told NOT_MEMBER where it was told CANNOT_WRITE; one text for both, the old code stays mapped.
  describe('the assignee refusals (#3769)', () => {
    it('QUESTION_ASSIGNEE_NOT_MEMBER and QUESTION_ASSIGNEE_CANNOT_WRITE show one text, in words, with no code in it', () => {
      const a = questionRefusal('QUESTION_ASSIGNEE_NOT_MEMBER');
      const b = questionRefusal('QUESTION_ASSIGNEE_CANNOT_WRITE');
      expect(a).not.toBeNull();
      expect(a).toEqual(b);
      expect(a!.status).toBe(400);
      expect(a!.text).not.toMatch(/QUESTION_|ASSIGNEE/);
    });
    it('neither reloads the card: no question was made', () => {
      expect(refusalNeedsReload('QUESTION_ASSIGNEE_NOT_MEMBER')).toBe(false);
      expect(refusalNeedsReload('QUESTION_ASSIGNEE_CANNOT_WRITE')).toBe(false);
    });
  });
  describe('QUESTION_FORBIDDEN and QUESTION_INVALID keep their own texts (#3769)', () => {
    it('creating a log with no deciders on an App with no list: a non-manager is told who may, without a code', () => {
      const r = questionLogRefusal('QUESTION_FORBIDDEN');
      expect(r?.status).toBe(403);
      expect(r!.text).toContain('manages this App');
      expect(r!.text).toContain('first deciders');
      expect(r!.text).not.toMatch(/QUESTION_/);
    });
    it('setting the App’s deciders from a worker or agent session, an App key or a run: says a person must do it', () => {
      const r = questionSettingsRefusal('QUESTION_FORBIDDEN');
      expect(r?.status).toBe(403);
      expect(r!.text).toBe('Only whoever manages this App, signed in as themselves, can change who decides.');
      expect(questionSettingsRefusal('FORBIDDEN')).toEqual(r);
    });
    it('QUESTION_INVALID keeps the text it had for every other cause, in each family, apart from FORBIDDEN', () => {
      expect(questionRefusal('QUESTION_INVALID')?.text).toBe('The answer could not be recorded. Reload the question and check it.');
      expect(questionSettingsRefusal('QUESTION_INVALID')?.text).toBe('That could not be saved. Check what you entered.');
      expect(questionLogRefusal('QUESTION_INVALID')).toBeNull();
      expect(questionLogRefusal('QUESTION_FORBIDDEN')!.text).not.toBe(questionSettingsRefusal('QUESTION_INVALID')!.text);
    });
  });
  it('a code the client does not know falls back to the server’s message: every family returns null', () => {
    expect([questionRefusal('QUESTION_NEW_THING'), questionLogRefusal('QUESTION_NEW_THING'), questionSettingsRefusal('QUESTION_NEW_THING')]).toEqual([null, null, null]);
  });
});
