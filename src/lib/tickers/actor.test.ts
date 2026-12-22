/**
 * portal#3598 — one label for a ticker's owner or a subscription's creator. The server's
 * TickerActorRef (`name`, `handle`, `urn`) is nullable in every field: `name` is null when the
 * reader may not see a person's name. NODE lane: the chain, step by step.
 */
import { describe, expect, it } from 'vitest';
import { actorLabel } from './format';

describe('actorLabel (portal#3598)', () => {
  it('shows the name when there is one', () => {
    expect(actorLabel({ name: 'Ada', handle: 'ada', urn: 'hrn:worker:acme.com:t:ada' })).toBe('Ada');
  });
  it('falls back to the handle when the name is hidden', () => {
    expect(actorLabel({ name: null, handle: 'ada', urn: 'hrn:worker:acme.com:t:ada' })).toBe('ada');
  });
  it('falls back to the URN when the name and handle are hidden', () => {
    expect(actorLabel({ name: null, handle: null, urn: 'hrn:worker:acme.com:t:ada' })).toBe('hrn:worker:acme.com:t:ada');
  });
  it('falls back to a fixed neutral label when nothing is visible, never "null"', () => {
    const label = actorLabel({ name: null, handle: null, urn: null });
    expect(label).toBe('Unnamed');
    expect(label).not.toMatch(/null|undefined/i);
  });
  it('treats an empty or blank string like a missing value', () => {
    expect(actorLabel({ name: '  ', handle: '', urn: null })).toBe('Unnamed');
    expect(actorLabel({ name: '', handle: 'ada', urn: null })).toBe('ada');
  });
  it('reads an actor with no handle field at all (an older selection) as absent', () => {
    expect(actorLabel({ name: null, urn: 'hrn:worker:acme.com:t:ada' })).toBe('hrn:worker:acme.com:t:ada');
  });
});
