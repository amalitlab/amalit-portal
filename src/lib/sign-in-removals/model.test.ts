/** amalit-portal#3833: what the model keeps of the server's `mySignInRemovals` answer. */
import { describe, expect, it } from 'vitest';
import { openRemovalFor, openRemovals, removalProviderName } from './model';

const row = (over: Record<string, unknown> = {}) => ({
  id: 'r1', provider: 'GOOGLE', requestedAt: '2027-01-02T09:00:00Z', effectiveAt: '2027-01-09T09:00:00Z', state: 'OPEN', ...over,
});

describe('openRemovals', () => {
  it('keeps an OPEN request and only its id, provider and earliest date', () => {
    const [r] = openRemovals([{ ...row(), reason: 'lost a phone', administrator: 'Ada' }]);
    expect(r).toEqual({ id: 'r1', provider: 'GOOGLE', effectiveAt: '2027-01-09T09:00:00Z' });
  });

  it.each(['STOPPED', 'APPLIED', 'DROPPED', 'open', '', undefined])('drops a request whose state is %s', (state) => {
    expect(openRemovals([row({ state })])).toEqual([]);
  });

  it.each([{ id: '' }, { id: 7 }, { provider: '' }, { effectiveAt: 'not a date' }, { effectiveAt: null }])('drops a half-formed row %o', (over) => {
    expect(openRemovals([row(over)])).toEqual([]);
  });

  it('answers nothing for an answer that is not a list', () => {
    expect(openRemovals(null)).toEqual([]);
    expect(openRemovals({})).toEqual([]);
    expect(openRemovals([null, 3, 'x'])).toEqual([]);
  });

  it('orders by the earliest date, then id', () => {
    const out = openRemovals([row({ id: 'b', effectiveAt: '2027-01-12T00:00:00Z' }), row({ id: 'a', effectiveAt: '2027-01-12T00:00:00Z' }), row({ id: 'c', effectiveAt: '2027-01-10T00:00:00Z' })]);
    expect(out.map((r) => r.id)).toEqual(['c', 'a', 'b']);
  });
});

describe('removalProviderName', () => {
  it.each([['GOOGLE', 'Google'], ['APPLE', 'Apple'], ['GITHUB', 'GitHub']])('names %s through a fixed map', (code, name) => {
    expect(removalProviderName(code)).toBe(name);
  });

  it('shows an unknown code as the raw code, unchanged (the page escapes it as text)', () => {
    expect(removalProviderName('<img src=x onerror=alert(1)>')).toBe('<img src=x onerror=alert(1)>');
  });
});

describe('openRemovalFor', () => {
  const view = { kind: 'ok' as const, open: [{ id: 'r1', provider: 'GOOGLE', effectiveAt: '2027-01-09T09:00:00Z' }] };
  it('finds the request for a provider, and none for another, a failed read or no read', () => {
    expect(openRemovalFor(view, 'GOOGLE')?.id).toBe('r1');
    expect(openRemovalFor(view, 'APPLE')).toBeNull();
    expect(openRemovalFor({ kind: 'failed' }, 'GOOGLE')).toBeNull();
    expect(openRemovalFor(null, 'GOOGLE')).toBeNull();
    expect(openRemovalFor(undefined, 'GOOGLE')).toBeNull();
  });
});
