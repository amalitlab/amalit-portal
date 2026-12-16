import { describe, expect, it } from 'vitest';
import { placedHostState, registeredHostState } from './present';
import type { PlacedHost, RegisteredHost } from './types';

const placed = (o: Partial<PlacedHost>): PlacedHost => ({ hostId: 'h', label: 'H', workdir: '/w', family: 'claude', live: false, refreshedAt: '2026-12-16T01:00:00Z', lostAt: null, ...o });
const listed = (o: Partial<RegisteredHost>): RegisteredHost => ({ hostId: 'h', label: 'H', family: 'claude', live: false, refreshedAt: '2026-12-16T01:00:00Z', lostAt: null, ...o });

describe('placedHostState', () => {
  it('live', () => expect(placedHostState(placed({ live: true }))).toEqual({ kind: 'live' }));
  it('not live and not marked lost is neither live nor never registered', () =>
    expect(placedHostState(placed({}))).toEqual({ kind: 'not-live' }));
  it('lost carries its time', () =>
    expect(placedHostState(placed({ lostAt: '2026-12-16T02:00:00Z' }))).toEqual({ kind: 'lost', at: '2026-12-16T02:00:00Z' }));
  it('a placed host that never registered', () =>
    expect(placedHostState(placed({ refreshedAt: null }))).toEqual({ kind: 'never-registered' }));
});

describe('registeredHostState', () => {
  it('live', () => expect(registeredHostState(listed({ live: true }))).toEqual({ kind: 'live' }));
  it('not live and not marked lost', () => expect(registeredHostState(listed({}))).toEqual({ kind: 'not-live' }));
  it('lostAt on a listing host reads "lost or removed", never plain lost', () =>
    expect(registeredHostState(listed({ lostAt: '2026-12-16T02:00:00Z' }))).toEqual({ kind: 'lost-or-removed', at: '2026-12-16T02:00:00Z' }));
});
