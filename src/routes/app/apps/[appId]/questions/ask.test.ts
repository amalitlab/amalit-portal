/**
 * portal#3761 — asking the App's first question by App (amalit-server#9706). The pure half: what the form accepts, which of logRef and
 * appRef the ask names (exactly one, gate condition 2), who is offered the form (condition 3) and the ambiguous list (condition 4).
 */
import { describe, expect, it } from 'vitest';
import { ASK_TITLE_MAX, ambiguousChoices, askOffered, askVariables, parseAskForm } from './ask';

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

describe('askVariables names exactly one of logRef and appRef', () => {
  it('by App when no log was chosen', () => {
    const v = askVariables('app-1', { title: 'Ship?', background: null, logLoc: null }, null);
    expect(v).toEqual({ appRef: 'app-1', input: { title: 'Ship?' } });
    expect(v).not.toHaveProperty('logRef');
  });

  it('by log when one was chosen, and never the App as well', () => {
    const v = askVariables('app-1', { title: 'Ship?', background: 'Why', logLoc: 'decisions' }, 'log-9');
    expect(v).toEqual({ logRef: 'log-9', input: { title: 'Ship?', background: 'Why' } });
    expect(v).not.toHaveProperty('appRef');
  });
});

describe('askOffered: the form is for whoever can write the App’s shared memory', () => {
  const shared = { id: 'm1', urn: 'ama:mem:acme.com:team', name: 'Team' };
  const row = (viewerCanWrite: boolean) => ({ memoryId: 'm1', viewerCanWrite });

  it('offered when the scope says the viewer can write the shared memory', () => {
    expect(askOffered(shared, [row(true)])).toBe(true);
  });
  it('not offered when the scope says they cannot', () => {
    expect(askOffered(shared, [row(false)])).toBe(false);
  });
  it('not offered when the shared memory is not in their scope at all', () => {
    expect(askOffered(shared, [{ memoryId: 'other', viewerCanWrite: true }])).toBe(false);
  });
  it('not offered when the App has no shared memory the viewer can read', () => {
    expect(askOffered(null, [row(true)])).toBe(false);
  });
  it('offered when the scope could not be read: the server’s refusal is the gate, and says so in words', () => {
    expect(askOffered(shared, null)).toBe(true);
  });
});

describe('ambiguousChoices: the logs QUESTION_LOG_AMBIGUOUS names', () => {
  const logs = [
    { id: 'l1', urn: 'ama:node:acme.com:team:decisions', name: 'Decisions', loc: 'decisions', memoryId: 'm1' },
    { id: 'l2', urn: 'ama:node:acme.com:other:asks', name: 'Asks', loc: 'asks', memoryId: 'm2' },
  ];

  it('lists each named log with the URN of the matching log in the shared memory', () => {
    const ext = { code: 'QUESTION_LOG_AMBIGUOUS', logs: [{ loc: 'decisions', name: 'Decisions' }] };
    expect(ambiguousChoices(ext, logs, 'm1')).toEqual([{ loc: 'decisions', name: 'Decisions', urn: 'ama:node:acme.com:team:decisions' }]);
  });

  it('never borrows a log from another memory with the same loc', () => {
    const ext = { logs: [{ loc: 'asks', name: 'Asks' }] };
    expect(ambiguousChoices(ext, logs, 'm1')).toEqual([{ loc: 'asks', name: 'Asks', urn: null }]);
  });

  it('keeps the server’s list when the log read failed: a URN is then absent, never invented', () => {
    const ext = { logs: [{ loc: 'decisions', name: 'Decisions' }] };
    expect(ambiguousChoices(ext, null, 'm1')).toEqual([{ loc: 'decisions', name: 'Decisions', urn: null }]);
  });

  it.each([
    ['no extensions', null],
    ['no list', { code: 'QUESTION_LOG_AMBIGUOUS' }],
    ['a list that is not an array', { logs: 'decisions' }],
  ])('answers an empty list for %s', (_what, ext) => {
    expect(ambiguousChoices(ext as Record<string, unknown> | null, logs, 'm1')).toEqual([]);
  });

  it('drops a malformed entry instead of rendering it', () => {
    const ext = { logs: [{ loc: 'decisions', name: 'Decisions' }, { loc: 7 }, null, { name: 'No loc' }] };
    expect(ambiguousChoices(ext, logs, 'm1').map((c) => c.loc)).toEqual(['decisions']);
  });
});
