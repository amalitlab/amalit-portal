/** amalit-portal#3700: the rows the sign-in providers list shows, read from the server's `mySignIns` answer and nothing else. */
import { describe, expect, it } from 'vitest';
import { PROVIDERS, providerLabel, signInRows, parseProvider, addedText, stepFrom, reauthToken, type MySignIns } from './providers';

const mine = (over: Partial<MySignIns> = {}): MySignIns => ({
  signIns: [{ provider: 'GOOGLE', addedAt: '2026-11-02T10:00:00Z', canDisconnect: true, disconnectBlockedReason: null }],
  hasEmail: true,
  connectable: ['APPLE'],
  ...over,
});

describe('signInRows', () => {
  it('lists the three providers Amalit offers, in a fixed order, whatever the server lists', () => {
    expect(PROVIDERS).toEqual(['GOOGLE', 'APPLE', 'GITHUB']);
    expect(signInRows(mine()).map((r) => r.provider)).toEqual(['GOOGLE', 'APPLE', 'GITHUB']);
    expect(signInRows(mine({ signIns: [] })).map((r) => r.provider)).toEqual(['GOOGLE', 'APPLE', 'GITHUB']);
  });

  it('a provider in signIns is connected, any other is not', () => {
    const rows = signInRows(mine());
    expect(rows.map((r) => [r.provider, r.connected])).toEqual([['GOOGLE', true], ['APPLE', false], ['GITHUB', false]]);
  });

  it('Disconnect comes from canDisconnect and the server reason, not from a count the portal makes', () => {
    // Two providers connected and an email: a count would say "yes". The server says no, and the reason is the server's.
    const rows = signInRows(mine({
      signIns: [
        { provider: 'GOOGLE', addedAt: null, canDisconnect: false, disconnectBlockedReason: 'It is the only way to sign in.' },
        { provider: 'APPLE', addedAt: null, canDisconnect: true, disconnectBlockedReason: null },
      ],
    }));
    expect(rows[0]).toMatchObject({ provider: 'GOOGLE', canDisconnect: false, blockedReason: 'It is the only way to sign in.' });
    expect(rows[1]).toMatchObject({ provider: 'APPLE', canDisconnect: true, blockedReason: null });
  });

  it('a row that cannot be disconnected without a reason still says it cannot, with no invented reason', () => {
    const [g] = signInRows(mine({ signIns: [{ provider: 'GOOGLE', addedAt: null, canDisconnect: false, disconnectBlockedReason: null }] }));
    expect(g.canDisconnect).toBe(false);
    expect(g.blockedReason).toBeNull();
  });

  it('Connect is offered only for a provider in connectable; GitHub stays absent until the server lists it', () => {
    const rows = signInRows(mine({ connectable: ['APPLE'] }));
    expect(rows.map((r) => [r.provider, r.canConnect])).toEqual([['GOOGLE', false], ['APPLE', true], ['GITHUB', false]]);
    expect(signInRows(mine({ connectable: ['APPLE', 'GITHUB'] })).find((r) => r.provider === 'GITHUB')!.canConnect).toBe(true);
  });

  it('a connected provider is never offered Connect, even if the server also lists it as connectable', () => {
    expect(signInRows(mine({ connectable: ['GOOGLE', 'APPLE'] }))[0].canConnect).toBe(false);
  });

  it('a provider word the portal does not know is dropped, never shown as a fourth row', () => {
    const rows = signInRows({ ...mine(), signIns: [{ provider: 'MYSPACE', addedAt: null, canDisconnect: true, disconnectBlockedReason: null }], connectable: ['MYSPACE', 'APPLE'] } as never);
    expect(rows.map((r) => r.provider)).toEqual(['GOOGLE', 'APPLE', 'GITHUB']);
    expect(rows[0].connected).toBe(false);
    expect(rows[1].canConnect).toBe(true);
  });
});

describe('addedText', () => {
  it('a null date reads "Added before dates were kept", never a date', () => {
    expect(addedText(null)).toBe('Added before dates were kept');
    expect(addedText(undefined)).toBe('Added before dates were kept');
  });
  it('a date reads as that date in UTC', () => {
    expect(addedText('2026-11-02T10:00:00Z')).toBe('Added 2 Nov 2026');
  });
  it('an unreadable date is treated as no date, not as today', () => {
    expect(addedText('not a date')).toBe('Added before dates were kept');
  });
});

describe('provider and step words', () => {
  it('parseProvider accepts only the three words', () => {
    expect(parseProvider('GOOGLE')).toBe('GOOGLE');
    expect(parseProvider('google')).toBeNull();
    expect(parseProvider('')).toBeNull();
    expect(parseProvider(null)).toBeNull();
  });
  it('providerLabel is plain words', () => {
    expect([...PROVIDERS].map(providerLabel)).toEqual(['Google', 'Apple', 'GitHub']);
  });
  it('the return token names a step and a provider, and only a known pair comes back out', () => {
    expect(reauthToken('connect', 'GOOGLE')).toBe('connect-google');
    expect(reauthToken('disconnect', 'GITHUB')).toBe('disconnect-github');
    expect(stepFrom('connect-google')).toEqual({ step: 'connect', provider: 'GOOGLE' });
    expect(stepFrom('disconnect-apple')).toEqual({ step: 'disconnect', provider: 'APPLE' });
    for (const bad of ['delete', 'connect-', 'connect-myspace', 'connect-GOOGLE', 'x-google', null, '']) expect(stepFrom(bad as never)).toBeNull();
  });
});
