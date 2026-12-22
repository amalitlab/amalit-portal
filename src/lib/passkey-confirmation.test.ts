/**
 * portal#3312 — the answer a door gives when the act needs a passkey (hadron-server#7225 / #6560, head 454d81ca).
 * PASSKEY_CONFIRMATION_REQUIRED carries extensions.requestId and extensions.ceremonyUrl (`<server>/confirmations/<id>`)
 * for a person acting as themselves, and neither for a worker session, App key, run or impersonation.
 * PASSKEY_REGISTRATION_REQUIRED: no passkey. ACT_CONFIRMATION_LIMIT: a 6th open request.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { env } from '$env/dynamic/public';
import { PASSKEY_UNAVAILABLE_REASONS, passkeyConfirmation } from './passkey-confirmation';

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

  it('REQUIRED with no request id: nothing to open, a plain refusal (not the UNAVAILABLE answer, and never pending)', () => {
    expect(passkeyConfirmation(err({ code: 'PASSKEY_CONFIRMATION_REQUIRED' }))).toEqual({ kind: 'no-request' });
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
    expect(passkeyConfirmation(err({ code: 'PASSKEY_CONFIRMATION_REQUIRED', ceremonyUrl: LINK }))).toEqual({ kind: 'no-request' });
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

  // portal#3503, hadron-server#7419 (QRC = A, hrn:node:hadronmemory.com:specs:cor:aut:040): a caller that can never confirm gets this code with one
  // `extensions.reason`, and no request and no link. Branch on the code; the reason only picks the words.
  it.each(PASSKEY_UNAVAILABLE_REASONS)('PASSKEY_CONFIRMATION_UNAVAILABLE with reason %s: unavailable, carrying that reason', (reason) => {
    expect(passkeyConfirmation(err({ code: 'PASSKEY_CONFIRMATION_UNAVAILABLE', reason }))).toEqual({ kind: 'unavailable', reason });
  });

  it.each([
    ['a reason the portal does not know', 'SERVICE_ACCOUNT'],
    ['a lower-case known reason', 'impersonation'],
    ['an empty reason', ''],
    ['a non-string reason', 42],
    ['a missing reason', undefined],
    ['an object reason', { name: 'RUN' }],
  ])('PASSKEY_CONFIRMATION_UNAVAILABLE with %s: still unavailable, with no reason (never a ceremony, never a failure)', (_name, reason) => {
    expect(passkeyConfirmation(err({ code: 'PASSKEY_CONFIRMATION_UNAVAILABLE', reason }))).toEqual({ kind: 'unavailable', reason: null });
  });

  it('PASSKEY_CONFIRMATION_UNAVAILABLE with no extensions at all is still unavailable', () => {
    expect(passkeyConfirmation({ response: { errors: [{ message: 'x', extensions: { code: 'PASSKEY_CONFIRMATION_UNAVAILABLE' } }] }, request: {} })).toEqual({ kind: 'unavailable', reason: null });
  });

  it('REQUIRED with an empty request id is no request, whatever link comes with it (portal#3553)', () => {
    expect(passkeyConfirmation(err({ code: 'PASSKEY_CONFIRMATION_REQUIRED', requestId: '', ceremonyUrl: LINK }))).toEqual({ kind: 'no-request' });
  });

  it('UNAVAILABLE never carries a link, even when the answer holds a request id and a valid ceremony link', () => {
    const answer = passkeyConfirmation(err({ code: 'PASSKEY_CONFIRMATION_UNAVAILABLE', reason: 'RUN', requestId: ID, ceremonyUrl: LINK }));
    expect(answer).toEqual({ kind: 'unavailable', reason: 'RUN' });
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
