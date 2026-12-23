import { describe, expect, it } from 'vitest';
import { bareOrg, memParts } from './memory-parts';

describe.each(['ama', 'hrn', 'urn'])('%s: a memory URN splits into its org and slug', (s) => {
  it.each(['mem', 'memory'])('with the %s type word, flat', (type) => {
    expect(memParts(`${s}:${type}:acme.com:docs`)).toEqual({ org: 'acme.com', slug: 'docs' });
  });
  it('with a legacy :: separator', () => {
    expect(memParts(`${s}:mem:acme.com::docs`)).toEqual({ org: 'acme.com', slug: 'docs' });
    expect(memParts(`${s}:memory:acme.com::docs`)).toEqual({ org: 'acme.com', slug: 'docs' });
  });
  it('with a legacy single-colon chain, the org is the second-to-last segment', () => {
    expect(memParts(`${s}:memory:acme.com:team:docs`)).toEqual({ org: 'team', slug: 'docs' });
    expect(memParts(`${s}:mem:acme.com:team:docs`)).toEqual({ org: 'team', slug: 'docs' });
  });
  it('and an org URN reads bare', () => {
    expect(bareOrg(`${s}:org:acme.com`)).toBe('acme.com');
  });
});

it('a URN with neither scheme nor separator keeps the whole text as the slug', () => {
  expect(memParts('docs')).toEqual({ org: '', slug: 'docs' });
});
