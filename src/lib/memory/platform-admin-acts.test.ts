import { describe, expect, it } from 'vitest';
import { platformRoleActsOnPersonOwnedMemory as acts } from './platform-admin-acts';

const GRANT = [{ source: 'PLATFORM_ROLE', role: 'ADMIN' }];
const person = { class: 'knowledge', organizationId: null, userId: null };

describe('#3309 platformRoleActsOnPersonOwnedMemory', () => {
  it('is true for a person-owned knowledge or group memory when the server reports canDelete by the platform role', () => {
    expect(acts(person, { canDelete: true, grants: GRANT })).toBe(true);
    expect(acts({ ...person, class: 'group' }, { canDelete: true, grants: GRANT })).toBe(true);
  });
  it('is false without the server\'s canDelete', () => {
    expect(acts(person, { canDelete: false, grants: GRANT })).toBe(false);
  });
  it('is false without a PLATFORM_ROLE grant, however canDelete reads', () => {
    expect(acts(person, { canDelete: true, grants: [] })).toBe(false);
    expect(acts(person, { canDelete: true, grants: null })).toBe(false);
    expect(acts(person, { canDelete: true, grants: [{ source: 'MEMORY_PRINCIPAL', role: 'owner' }] })).toBe(false);
  });
  it.each(['personal', 'private', 'system', 'app'])('is false for a %s memory', (cls) => {
    expect(acts({ ...person, class: cls }, { canDelete: true, grants: GRANT })).toBe(false);
  });
  it('is false for a memory with a strict owner (Memory.userId)', () => {
    expect(acts({ ...person, userId: 'someone' }, { canDelete: true, grants: GRANT })).toBe(false);
  });
  it('is false for an organization\'s memory', () => {
    expect(acts({ ...person, organizationId: 'org-1' }, { canDelete: true, grants: GRANT })).toBe(false);
  });
  it('is false without a memory', () => {
    expect(acts(null, { canDelete: true, grants: GRANT })).toBe(false);
  });
});
