/**
 * portal#3761 — asking the App's first question by App (amalit-server#9706). The pure half: what the form accepts, which of logRef and
 * appRef the ask names is pinned on the action (ask.server.test.ts), who is offered the form (condition 3) and the ambiguous list (condition 4).
 */
import { describe, expect, it } from 'vitest';
import { ASK_TITLE_MAX, ambiguousChoices, askOffered, logRefIn, parseAskForm } from './ask';

const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.append(k, v);
  return f;
};

describe('parseAskForm', () => {
  it('takes a trimmed one-line title and optional trimmed details', () => {
    expect(parseAskForm(form({ title: '  Ship on Friday?  ', background: '  The release is ready.  ' }))).toEqual({
      ok: true, value: { title: 'Ship on Friday?', background: 'The release is ready.', logLoc: null },
    });
  });

  it('leaves empty details out, rather than sending an empty string', () => {
    const r = parseAskForm(form({ title: 'Ship?', background: '   ' }));
    expect(r).toEqual({ ok: true, value: { title: 'Ship?', background: null, logLoc: null } });
  });

  it('reads the log chosen from the ambiguous list', () => {
    const r = parseAskForm(form({ title: 'Ship?', logLoc: 'decisions' }));
    expect(r.ok && r.value.logLoc).toBe('decisions');
  });

  it.each([
    ['no title', {}],
    ['a blank title', { title: '   ' }],
    ['a title over two lines', { title: 'one\ntwo' }],
    ['a title past the cap', { title: 'x'.repeat(ASK_TITLE_MAX + 1) }],
  ])('refuses %s and hands the values back', (_what, fields) => {
    const r = parseAskForm(form(fields as Record<string, string>));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.values).toEqual({ title: (fields as { title?: string }).title ?? '', background: '' });
  });

  it('counts the cap in characters, so a title of emoji at the cap is accepted', () => {
    expect(parseAskForm(form({ title: '🙂'.repeat(ASK_TITLE_MAX) })).ok).toBe(true);
  });
});

describe('askOffered: the form is for whoever can write the App’s shared memory', () => {
  const shared = { id: 'm1', urn: 'ama:mem:acme.com:team', name: 'Team' };
  const row = (viewerCanWrite: boolean) => ({ memoryId: 'm1', viewerCanWrite });

  it('offered when the scope says the viewer can write the shared memory', () => {
    expect(askOffered({ kind: 'ok', memory: shared }, [row(true)])).toBe(true);
  });
  it('not offered when the scope says they cannot', () => {
    expect(askOffered({ kind: 'ok', memory: shared }, [row(false)])).toBe(false);
  });
  it('not offered when the shared memory is not in their scope at all', () => {
    expect(askOffered({ kind: 'ok', memory: shared }, [{ memoryId: 'other', viewerCanWrite: true }])).toBe(false);
  });
  it('not offered when the App has no shared memory the viewer can read', () => {
    expect(askOffered({ kind: 'ok', memory: null }, [row(true)])).toBe(false);
  });
  it('offered when the scope could not be read: the server’s refusal is the gate, and says so in words', () => {
    expect(askOffered({ kind: 'ok', memory: shared }, null)).toBe(true);
  });
  it('offered when the shared memory read failed: a failed read is not “no shared memory”', () => {
    expect(askOffered({ kind: 'failed' }, [row(false)])).toBe(true);
  });
});

describe('ambiguousChoices: the logs QUESTION_LOG_AMBIGUOUS names', () => {
  const memoryUrn = 'ama:mem:acme.com:team';

  it('lists each named log with its URN in the App’s shared memory: the address the re-ask sends', () => {
    const ext = { code: 'QUESTION_LOG_AMBIGUOUS', logs: [{ loc: 'decisions', name: 'Decisions' }] };
    expect(ambiguousChoices(ext, memoryUrn)).toEqual([{ loc: 'decisions', name: 'Decisions', urn: 'ama:node:acme.com:team:decisions' }]);
  });

  it('keeps the server’s list when the shared memory could not be read: a URN is then absent, never guessed', () => {
    const ext = { logs: [{ loc: 'decisions', name: 'Decisions' }] };
    expect(ambiguousChoices(ext, null)).toEqual([{ loc: 'decisions', name: 'Decisions', urn: null }]);
  });

  it.each([
    ['no extensions', null],
    ['no list', { code: 'QUESTION_LOG_AMBIGUOUS' }],
    ['a list that is not an array', { logs: 'decisions' }],
  ])('answers an empty list for %s', (_what, ext) => {
    expect(ambiguousChoices(ext as Record<string, unknown> | null, memoryUrn)).toEqual([]);
  });

  it('drops a malformed entry instead of rendering it, and a loc that could not be a log’s', () => {
    const ext = { logs: [{ loc: 'decisions', name: 'Decisions' }, { loc: 7 }, null, { name: 'No loc' }, { loc: 'a::b', name: 'Chain' }, { loc: 'a b', name: 'Space' }] };
    expect(ambiguousChoices(ext, memoryUrn).map((c) => c.loc)).toEqual(['decisions']);
  });
});

describe('logRefIn: the chosen log, addressed inside the App’s shared memory', () => {
  it('composes the log’s URN from the shared memory’s URN and the loc', () => {
    expect(logRefIn('ama:mem:acme.com:team', 'decisions')).toBe('ama:node:acme.com:team:decisions');
    expect(logRefIn('ama:mem:acme.com:team', 'team:asks')).toBe('ama:node:acme.com:team:team:asks');
  });

  it.each([['empty', ''], ['a space', 'a b'], ['an empty segment', 'a::b'], ['a leading colon', ':a'], ['a trailing colon', 'a:']])(
    'refuses a loc with %s, so a crafted post cannot address anything outside the memory',
    (_what, loc) => {
      expect(logRefIn('ama:mem:acme.com:team', loc)).toBeNull();
    },
  );
});
