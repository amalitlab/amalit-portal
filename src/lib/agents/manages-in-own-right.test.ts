import { describe, expect, it } from 'vitest';
import { managesInOwnRight } from './manages-in-own-right';

const member = (id: string, role: string) => ({ user: { id }, role });

describe('managesInOwnRight (portal#3448)', () => {
  const org = { organizationId: 'org-a', ownerUserId: null, userId: 'u1' } as const;
  const person = { organizationId: null, userId: 'u1' } as const;

  it.each([['OWNER', true], ['ADMIN', true], ['CONTRIBUTOR', false], ['READER', false]])(
    'an org-owned Agent: the viewer as %s is %s',
    (role, expected) => {
      expect(managesInOwnRight({ ...org, orgMembers: [member('u1', role)] })).toBe(expected);
    },
  );

  it('an org-owned Agent: a platform admin with no row in the organization is not a manager', () => {
    expect(managesInOwnRight({ ...org, orgMembers: [member('u2', 'ADMIN')] })).toBe(false);
    expect(managesInOwnRight({ ...org, orgMembers: [] })).toBe(false);
    // The organization read was refused (a non-member): no members, no yes.
    expect(managesInOwnRight({ ...org, orgMembers: null })).toBe(false);
  });

  it('a person-owned Agent: only its owner', () => {
    expect(managesInOwnRight({ ...person, ownerUserId: 'u1' })).toBe(true);
    expect(managesInOwnRight({ ...person, ownerUserId: 'u2' })).toBe(false);
    // Unknown owner is read-only, never a yes.
    expect(managesInOwnRight({ ...person, ownerUserId: null })).toBe(false);
    expect(managesInOwnRight({ ...person })).toBe(false);
  });

  it('no viewer is no', () => {
    expect(managesInOwnRight({ ...org, userId: null, orgMembers: [member('u1', 'OWNER')] })).toBe(false);
    expect(managesInOwnRight({ ...person, userId: null, ownerUserId: null })).toBe(false);
  });

  it('an organization row beats a stray owner field: the org decides an org-owned Agent', () => {
    expect(managesInOwnRight({ ...org, ownerUserId: 'u1', orgMembers: [] })).toBe(false);
  });
});
