/**
 * portal#3312 — the answer a door gives when the act needs a passkey (hadron-server#7225 / #6560, head 454d81ca).
 * PASSKEY_CONFIRMATION_REQUIRED carries extensions.requestId and extensions.ceremonyUrl (`<server>/confirmations/<id>`)
 * for a person acting as themselves, and neither for a worker session, App key, run or impersonation.
 * PASSKEY_REGISTRATION_REQUIRED: no passkey. ACT_CONFIRMATION_LIMIT: a 6th open request.
 */
import { describe, expect, it } from 'vitest';
import { env } from '$env/dynamic/public';
import { beforeEach } from 'vitest';
import { passkeyConfirmation } from './passkey-confirmation';

beforeEach(() => {
  env.PUBLIC_SERVER_URL = 'http://localhost:4000';
});

const err = (extensions: Record<string, unknown>, message = 'refused') => ({ response: { errors: [{ message, extensions }] }, request: {} });
const ID = '01a28c77c33a734c903a63fce7611cf8';
const LINK = `http://localhost:4000/confirmations/${ID}`;

describe('passkeyConfirmation', () => {
  it('a person acting as themselves: pending, with the ceremony link', () => {
    expect(passkeyConfirmation(err({ code: 'PASSKEY_CONFIRMATION_REQUIRED', requestId: ID, ceremonyUrl: LINK }))).toEqual({ kind: 'pending', ceremonyUrl: LINK });
  });

  it('a worker session, App key, run or impersonation: nothing staged, so unavailable, not pending', () => {
    expect(passkeyConfirmation(err({ code: 'PASSKEY_CONFIRMATION_REQUIRED' }))).toEqual({ kind: 'unavailable' });
  });

  it('a request id with a link that fails the check: still pending, with no link', () => {
    expect(passkeyConfirmation(err({ code: 'PASSKEY_CONFIRMATION_REQUIRED', requestId: ID, ceremonyUrl: 'https://evil.example/x' }))).toEqual({ kind: 'pending', ceremonyUrl: null });
  });

  it('no passkey registered: registration first', () => {
    expect(passkeyConfirmation(err({ code: 'PASSKEY_REGISTRATION_REQUIRED' }))).toEqual({ kind: 'registration' });
  });

  it('every passkey still in its first window: cooling-off, with when it ends (server head 8e9bfc05)', () => {
    expect(passkeyConfirmation(err({ code: 'PASSKEY_COOLING_OFF', windowEndsAt: '2026-12-20T12:00:00.000Z' }))).toEqual({ kind: 'cooling-off', windowEndsAt: '2026-12-20T12:00:00.000Z' });
  });

  it.each([undefined, 42, 'tomorrow', '2026-12-20', '2026-12-20T12:00:00Z<script>'])('cooling-off with an unusable end (%j) still says cooling-off, with no time', (windowEndsAt) => {
    expect(passkeyConfirmation(err({ code: 'PASSKEY_COOLING_OFF', windowEndsAt }))).toEqual({ kind: 'cooling-off', windowEndsAt: null });
  });

  it('a 6th open request: the limit', () => {
    expect(passkeyConfirmation(err({ code: 'ACT_CONFIRMATION_LIMIT' }))).toEqual({ kind: 'limit' });
  });

  // Those on another host, port, path or id, or with a query, fragment or credentials, differ from LINK (a link on
  // the configured server) in that one way only, so each names the check that refuses it. No case can isolate the
  // protocol check: a link with another scheme has another origin too.
  it.each([
    ['a link on another host', `http://evil.example:4000/confirmations/${ID}`],
    ['a link on another port', `http://localhost:4001/confirmations/${ID}`],
    ['a link on another path', `http://localhost:4000/passkeys/${ID}`],
    ['a link for another request id', 'http://localhost:4000/confirmations/other-id'],
    ['a link with a query', `${LINK}?next=https://evil.example`],
    ['a link with a fragment', `${LINK}#x`],
    ['a link with credentials', `http://user:pw@localhost:4000/confirmations/${ID}`],
    ['a javascript: link', `javascript:alert(1)//confirmations/${ID}`],
    ['a non-http link', `ftp://localhost:4000/confirmations/${ID}`],
    ['not a URL', 'confirmations'],
  ])('%s is not rendered as a link', (_name, ceremonyUrl) => {
    expect(passkeyConfirmation(err({ code: 'PASSKEY_CONFIRMATION_REQUIRED', requestId: ID, ceremonyUrl }))).toEqual({ kind: 'pending', ceremonyUrl: null });
  });

  it('a link with no request id to match is not rendered, and nothing is pending', () => {
    expect(passkeyConfirmation(err({ code: 'PASSKEY_CONFIRMATION_REQUIRED', ceremonyUrl: LINK }))).toEqual({ kind: 'unavailable' });
  });

  it('a link on the configured server is kept, https or a local http server alike', () => {
    expect(passkeyConfirmation(err({ code: 'PASSKEY_CONFIRMATION_REQUIRED', requestId: ID, ceremonyUrl: LINK }))).toEqual({ kind: 'pending', ceremonyUrl: LINK });
    env.PUBLIC_SERVER_URL = 'https://api-us.amalit.ai/';
    const live = `https://api-us.amalit.ai/confirmations/${ID}`;
    expect(passkeyConfirmation(err({ code: 'PASSKEY_CONFIRMATION_REQUIRED', requestId: ID, ceremonyUrl: live }))).toEqual({ kind: 'pending', ceremonyUrl: live });
  });

  it('http on a real host is not a link (the server is https there)', () => {
    env.PUBLIC_SERVER_URL = 'https://api-us.amalit.ai';
    expect(passkeyConfirmation(err({ code: 'PASSKEY_CONFIRMATION_REQUIRED', requestId: ID, ceremonyUrl: `http://api-us.amalit.ai/confirmations/${ID}` }))).toEqual({ kind: 'pending', ceremonyUrl: null });
  });

  it('an id that needs encoding is matched as the encoded path segment the server would write', () => {
    const id = 'a b';
    const href = 'http://localhost:4000/confirmations/a%20b';
    expect(passkeyConfirmation(err({ code: 'PASSKEY_CONFIRMATION_REQUIRED', requestId: id, ceremonyUrl: href }))).toEqual({ kind: 'pending', ceremonyUrl: href });
  });

  it('an id with path characters cannot be matched by a path that climbs', () => {
    const odd = 'a/../b';
    expect(passkeyConfirmation(err({ code: 'PASSKEY_CONFIRMATION_REQUIRED', requestId: odd, ceremonyUrl: 'http://localhost:4000/confirmations/a/../b' }))).toEqual({ kind: 'pending', ceremonyUrl: null });
  });

  it.each([
    ['another code', err({ code: 'FORBIDDEN' })],
    ['no extensions', { response: { errors: [{ message: 'x' }] }, request: {} }],
    ['a transport failure', new Error('down')],
    ['nothing', undefined],
  ])('%s is not a confirmation', (_name, e) => {
    expect(passkeyConfirmation(e)).toBeNull();
  });
});
