/** amalit-portal#3700: the rows the sign-in providers list shows, read from the server's `mySignIns` answer and nothing else. */
import { describe, expect, it } from 'vitest';
import { PROVIDERS, providerLabel, signInRows, parseProvider, addedText, type MySignIns } from './providers';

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
});

import { signInLink, resultFrom, RESULT_CODES, RESULT_PARAM, resultText, providerFrom, isPlainResult } from './providers';

describe('signInLink: the server page address, with the two parameters the portal adds and nothing else built', () => {
  it('adds the account being shown and the return target to the published address', () => {
    const u = new URL(signInLink('https://api.example.test/passkeys/connect-google', 'user-1')!);
    expect(u.origin + u.pathname).toBe('https://api.example.test/passkeys/connect-google');
    expect(u.searchParams.get('account')).toBe('user-1');
    expect(u.searchParams.get('return')).toBe('account');
  });
  it('keeps what the server put in the address and does not duplicate the two parameters', () => {
    const u = new URL(signInLink('https://api.example.test/p?x=1&account=other&return=action', 'user-1')!);
    expect(u.searchParams.get('x')).toBe('1');
    expect(u.searchParams.getAll('account')).toEqual(['user-1']);
    expect(u.searchParams.getAll('return')).toEqual(['account']);
  });
  it('an absent, relative or non-http(s) address is no link', () => {
    for (const bad of [undefined, null, '', '/passkeys/connect-google', 'javascript:alert(1)', 'data:text/html,x', 'ftp://x/y', 'not a url']) {
      expect(signInLink(bad as never, 'user-1')).toBeNull();
    }
  });
  it('no account id, no link: a page that cannot name the account would be refused anyway', () => {
    expect(signInLink('https://api.example.test/p', '')).toBeNull();
    expect(signInLink('https://api.example.test/p', null as never)).toBeNull();
  });
});

describe('the contract with the server pages (amalit-server#9073, Return and Results)', () => {
  it('the result comes back in `signIn`, with a capital I', () => {
    expect(RESULT_PARAM).toBe('signIn');
  });
  it('the closed set is the nine codes the server sends, spelled as it spells them', () => {
    expect([...RESULT_CODES]).toEqual(['connected', 'disconnected', 'account_mismatch', 'fresh_sign_in_required', 'not_connected', 'last_way_in', 'already_connected', 'provider_account_taken', 'failed']);
  });
  it('the provider comes back in lower case and is read into the portal word; anything else is none', () => {
    expect([providerFrom('apple'), providerFrom('google'), providerFrom('github')]).toEqual(['APPLE', 'GOOGLE', 'GITHUB']);
    for (const odd of [null, undefined, '', 'Apple', 'GOOGLE', 'gitlab', '<b>x</b>']) expect(providerFrom(odd as never)).toBeNull();
  });
});

describe('isPlainResult: which results are not refusals', () => {
  it('a success and an already-as-asked result are plain; every other code is a refusal', () => {
    for (const c of ['connected', 'disconnected', 'not_connected', 'already_connected'] as const) expect(isPlainResult(c)).toBe(true);
    for (const c of ['account_mismatch', 'fresh_sign_in_required', 'last_way_in', 'provider_account_taken', 'failed', 'unknown'] as const) expect(isPlainResult(c)).toBe(false);
  });
});

describe('resultFrom: the result a server page sends back, through a closed set', () => {
  it('knows each code in the set', () => {
    for (const code of RESULT_CODES) expect(resultFrom(code)).toBe(code);
  });
  it('no parameter is no result', () => {
    expect(resultFrom(null)).toBeNull();
  });
  it('an unknown or empty code is "unknown", never the raw value', () => {
    for (const odd of ['', 'CONNECTED', '<script>alert(1)</script>', 'connected ', 'x'.repeat(500)]) expect(resultFrom(odd)).toBe('unknown');
  });
  it('every code has plain words, and an unknown one gets generic words that repeat nothing of the code', () => {
    for (const code of [...RESULT_CODES, 'unknown'] as const) expect(resultText(code, 'GOOGLE').length).toBeGreaterThan(10);
    expect(resultText('unknown', 'GOOGLE')).not.toMatch(/unknown/i);
  });
  it('with no provider the refusal reads without a name, and never says "this this provider"', () => {
    expect(resultText('provider_account_taken', null)).toBe('That account already signs in to another Amalit account. Sign in with it and delete that account, or disconnect it there, then add it here.');
    expect(resultText('last_way_in', null)).toBe('That provider is the only way to sign in to this account, so it was not disconnected.');
    for (const code of RESULT_CODES) expect(resultText(code, null)).not.toMatch(/this this|this provider/i);
  });
  it('a provider account on another Amalit account reads in the epic words and names no account', () => {
    expect(resultText('provider_account_taken', 'GOOGLE')).toBe(
      'This Google account already signs in to another Amalit account. Sign in with it and delete that account, or disconnect Google there, then add it here.');
  });
});

describe('signInRows: which links a row gets', () => {
  const pages = {
    connect: { GOOGLE: 'https://s.example.test/c-google', APPLE: 'https://s.example.test/c-apple', GITHUB: 'https://s.example.test/c-github' },
    disconnect: { GOOGLE: 'https://s.example.test/d-google', GITHUB: 'https://s.example.test/d-github' },
  };
  const base = { signIns: [{ provider: 'GOOGLE', addedAt: null, canDisconnect: true, disconnectBlockedReason: null }], hasEmail: true, connectable: ['APPLE'], pages } as never;
  it('a published connect address is a link only for a provider the server lists as connectable', () => {
    const rows = signInRows(base, 'u1');
    expect(rows.map((r) => r.connectLink !== null)).toEqual([false, true, false]);
  });
  it('a disconnect address is a link only for a connected provider the server lets go', () => {
    const blocked = { ...(base as object), signIns: [{ provider: 'GOOGLE', addedAt: null, canDisconnect: false, disconnectBlockedReason: 'only way' }] } as never;
    expect(signInRows(base, 'u1')[0].disconnectLink).not.toBeNull();
    expect(signInRows(blocked, 'u1')[0].disconnectLink).toBeNull();
    // A provider that is not connected has no Disconnect link even where an address is published.
    expect(signInRows(base, 'u1')[2].disconnectLink).toBeNull();
  });
  it('no account id, no links at all', () => {
    expect(signInRows(base).every((r) => r.connectLink === null && r.disconnectLink === null)).toBe(true);
  });
});

import { COLUMN_WIDTHS, MAX_TABLE_WIDTH } from './providers';

describe('the list fits the account page column', () => {
  it('the three columns together stay under the width of the column, so the action is never a sideways scroll away', () => {
    expect(COLUMN_WIDTHS.provider + COLUMN_WIDTHS.status + COLUMN_WIDTHS.action).toBeLessThanOrEqual(MAX_TABLE_WIDTH);
    expect(MAX_TABLE_WIDTH).toBeLessThan(512);
  });
});
