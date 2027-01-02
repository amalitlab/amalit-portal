/**
 * #942 slice 4 — the effective register shows facts true about the ATTENDEE,
 * never the caller's `canRead` / `canPost` / `disclosure` as theirs.
 */
import { describe, expect, it } from 'vitest';
import { effectiveRows, readUpToLabel, type RegisterViewRow } from './register-view';

type ViewOverrides = Partial<Omit<RegisterViewRow, 'entry' | 'channel'>> & {
  entry?: Partial<RegisterViewRow['entry']>;
  channel?: Partial<RegisterViewRow['channel']>;
};

function view(over: ViewOverrides = {}): RegisterViewRow {
  return {
    namedBy: 'WORKER',
    lastSeenSeq: 10,
    canRead: true,
    canPost: true,
    disclosure: null,
    attendeeUrn: 'ama:worker:acme.com:team:ada',
    ...over,
    entry: { id: 're-1', ownerType: 'APP', role: 'BOTH', mentionOnly: false, installDefault: false, ...over.entry },
    channel: { id: 'ch', name: 'team', loc: 'chats:team', hostMemoryUrn: 'ama:mem:acme.com:shared', lastSeq: 12, lastMessageAt: null, deleted: false, ...over.channel },
  };
}

describe('effectiveRows', () => {
  it('a POST-only winning row counts nothing as new', () => {
    expect(effectiveRows([view({ entry: { role: 'POST', mentionOnly: true } })])[0].counts).toBe('Nothing (post only)');
  });

  it('namedBy AGENT is the attendee’s OWN row when the attendee is that Agent', () => {
    const v = [view({ namedBy: 'AGENT', entry: { ownerType: 'APP' } })];
    expect(effectiveRows(v, 'agent')[0].because).toBe('Their own row');
    expect(effectiveRows(v, 'worker')[0].because).toBe('Their agent’s row');
  });

  it('carries the Channel’s address, so same-named Channels in different memories are told apart', () => {
    const [a, b] = effectiveRows([
      view({ channel: { name: 'team', loc: 'chats:team', hostMemoryUrn: 'ama:mem:acme.com:shared' } }),
      view({ channel: { name: 'team', loc: 'chats:team', hostMemoryUrn: 'ama:mem:acme.com:other' } }),
    ]);
    expect(a.channel).toBe(b.channel);
    expect(a.channelUrn).toBe('ama:node:acme.com:shared:chats:team');
    expect(b.channelUrn).toBe('ama:node:acme.com:other:chats:team');
  });

  it('no address when the host memory isn’t visible to the viewer: no chip, not an empty one', () => {
    expect(effectiveRows([view({ channel: { hostMemoryUrn: null } })])[0].channelUrn).toBeNull();
  });

  it('states the winning row, its mode, what counts, and why', () => {
    expect(effectiveRows([view({ entry: { role: 'WATCH', mentionOnly: true } })])[0]).toMatchObject({
      channel: 'team', mode: 'Watch', counts: 'Only when mentioned', because: 'Their own row',
    });
  });

  it.each([
    ['WORKER', 'ORGANIZATION', 'Their own row, set by the organization'],
    ['AGENT', 'APP', 'Their agent’s row'],
    ['AGENT', 'ORGANIZATION', 'Their agent’s row, set by the organization'],
    ['EVERYONE', 'APP', 'Everyone in this App'],
    ['EVERYONE', 'ORGANIZATION', 'Everyone in the organization'],
  ] as const)('why: %s row owned by %s', (namedBy, ownerType, because) => {
    expect(effectiveRows([view({ namedBy, entry: { ownerType } })])[0].because).toBe(because);
  });

  it('words attendee standing without exposing raw flags or accepting caller standing', () => {
    // Server #1560 computes these flags for the attendee, separately from the viewer.
    const row = effectiveRows([view({ canRead: true, canPost: false, disclosure: 'DRIVER_NOT_PARTICIPANT' })])[0];
    expect(row.note).toBe('Their driver is not a participant of the host App (watch only)');
    expect(JSON.stringify(row)).not.toMatch(/canRead|canPost|disclosure|DRIVER_NOT_PARTICIPANT/);
    const input = { ...view(), callerStanding: { canPost: false, disclosure: 'IMPERSONATION' } };
    expect(effectiveRows([input])[0].note).toBe('They can read and post');
  });

  it.each([
    ['HOST_MEMORY_NOT_READABLE', 'They cannot read its host memory'],
    ['HOST_MEMORY_NOT_WRITABLE', 'They cannot write its host memory (watch only)'],
    ['CHANNEL_DELETED', 'Channel deleted'],
    ['DRIVER_NOT_PARTICIPANT', 'Their driver is not a participant of the host App (watch only)'],
    ['UNKNOWN_ACTOR', 'Their posting rights cannot be evaluated (no eligible driver)'],
    ['IMPERSONATION', 'Their support view is read only'],
  ])('words attendee disclosure %s only for a visible host memory', (disclosure, note) => {
    expect(effectiveRows([view({ canPost: false, disclosure })])[0].note).toBe(note);
    expect(effectiveRows([view({ disclosure, channel: { hostMemoryUrn: null } })])[0].note)
      .toBe('Its memory isn’t visible to you');
  });

  it('leaves unknown disclosure and unevaluated flags unworded rather than inventing standing', () => {
    expect(effectiveRows([view({ disclosure: 'FUTURE_REASON' })])[0].note).toBe('');
    expect(effectiveRows([view({ canPost: null })])[0].note).toBe('');
  });

  it('a hidden host memory is worded as the VIEWER’s fact; a deleted channel as the channel’s', () => {
    expect(effectiveRows([view({ channel: { hostMemoryUrn: null } })])[0].note).toBe('Its memory isn’t visible to you');
    expect(effectiveRows([view({ channel: { deleted: true } })])[0].note).toBe('Channel deleted');
  });
});

describe('readUpToLabel', () => {
  it.each([
    [{ lastSeenSeq: 12, channel: { lastSeq: 12 } }, 'Up to date (#12)'],
    [{ lastSeenSeq: 15, channel: { lastSeq: 12 } }, 'Up to date (#12)'],
    [{ lastSeenSeq: 3, channel: { lastSeq: 12 } }, 'Read up to #3 of #12'],
    [{ lastSeenSeq: null, channel: { lastSeq: 12 } }, 'Not tracked'],
    [{ lastSeenSeq: 0, channel: { lastSeq: 0 } }, 'No messages yet'],
  ] as const)('%j → %s', (over, label) => {
    expect(readUpToLabel(view(over as never))).toBe(label);
  });

  it('never claims an unread COUNT: lastSeq is a watermark, and mention-only counts only some', () => {
    expect(readUpToLabel(view({ lastSeenSeq: 3, entry: { mentionOnly: true } }))).not.toMatch(/unread|\d+ new/i);
  });
});

// #3831: the server answers null for a Channel's name, loc and lastSeq (and lastSeenSeq) when the viewer cannot read the host memory.
describe('a row whose Channel the viewer cannot read (#3831)', () => {
  const hidden = () => view({
    lastSeenSeq: null,
    disclosure: 'HOST_MEMORY_NOT_READABLE',
    channel: { id: 'ch-77', name: null, loc: null, hostMemoryUrn: null, lastSeq: null, lastMessageAt: null },
  });

  it('is labelled by its Channel id, with no address chip', () => {
    const [row] = effectiveRows([hidden()]);
    expect(row.channel).toBe('ch-77');
    expect(row.channelUrn).toBeNull();
  });

  it('says the Channel is not visible to this viewer, not "Not tracked" and not "#null"', () => {
    expect(readUpToLabel(hidden())).toBe('Not visible to you');
    expect(readUpToLabel(hidden())).not.toMatch(/Not tracked|null|undefined/);
  });

  it('keeps the viewer-masking note, and no cell of the row carries null or undefined', () => {
    const [row] = effectiveRows([hidden()]);
    expect(row.note).toBe('Its memory isn’t visible to you');
    expect(Object.values(row).join(' | ')).not.toMatch(/null|undefined/);
  });

  it('keeps the server’s order: no row is reordered by a name or loc it does not have', () => {
    const rows = effectiveRows([
      view({ entry: { id: 'a' }, channel: { id: 'c-z', name: 'zeta' } }),
      { ...hidden(), entry: { ...hidden().entry, id: 'b' } },
      view({ entry: { id: 'c' }, channel: { id: 'c-a', name: 'alpha' } }),
    ]);
    expect(rows.map((r) => r.id)).toEqual(['a', 'b', 'c']);
  });

  it('a visible row with a real watermark is worded as before', () => {
    expect(readUpToLabel(view({ lastSeenSeq: 3, channel: { lastSeq: 12 } }))).toBe('Read up to #3 of #12');
  });

  it('a hidden address never reaches composeNodeUrn: a null loc with a visible host memory is no chip, not a throw', () => {
    expect(() => effectiveRows([view({ channel: { loc: null } })])).not.toThrow();
    expect(effectiveRows([view({ channel: { loc: null } })])[0].channelUrn).toBeNull();
  });
});
