import { describe, expect, it } from 'vitest';
import { memoryOwnerOrgUrn } from './memory-owner-attribution';

describe('memoryOwnerOrgUrn', () => {
  it('derives the organization URN from a canonical memory URN root', () => {
    expect(memoryOwnerOrgUrn('ama:mem:acme.com:docs')).toBe('ama:org:acme.com');
  });

  it.each([
    ['wrong scheme', 'http:mem:acme.com:docs'],
    ['wrong kind', 'ama:node:acme.com:docs:tasks:one'],
    ['missing slug', 'ama:mem:acme.com'],
    ['empty', ''],
    ['extra atom', 'ama:mem:acme.com:docs:extra'],
    ['fragment', 'ama:mem:acme.com:docs#fragment'],
    ['legacy', 'acme.com::docs'],
    ['null value', null],
    ['undefined value', undefined],
  ])('rejects %s instead of guessing an owner', (_name, value) => {
    expect(memoryOwnerOrgUrn(value)).toBeNull();
  });
});
