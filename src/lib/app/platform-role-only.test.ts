import { describe, expect, it } from 'vitest';
import { appManagedByPlatformRoleOnly as roleOnlyClaim } from './platform-role-only';

const app = { organizationId: null, ownerUserId: 'owner', selfJoin: { state: 'CLOSED' } };

describe('#3309 appManagedByPlatformRoleOnly', () => {
  it('is true for a person\'s App the viewer manages, neither owns nor belongs to', () => {
    expect(roleOnlyClaim(app, 'pat', true)).toBe(true);
  });
  it('is true when joining is open to them: not a member, so the role is their only claim', () => {
    expect(roleOnlyClaim({ ...app, selfJoin: { state: 'OPEN' } }, 'pat', true)).toBe(true);
  });
  it('is false for the owner', () => {
    expect(roleOnlyClaim(app, 'owner', true)).toBe(false);
  });
  it('is false for a member', () => {
    expect(roleOnlyClaim({ ...app, selfJoin: { state: 'MEMBER' } }, 'pat', true)).toBe(false);
  });
  it('is false when the server does not say they manage it, or says nothing', () => {
    expect(roleOnlyClaim(app, 'pat', false)).toBe(false);
    expect(roleOnlyClaim(app, 'pat', null)).toBe(false);
    expect(roleOnlyClaim({ ...app, selfJoin: null }, 'pat', true)).toBe(false);
  });
  it('is false for an organization\'s App', () => {
    expect(roleOnlyClaim({ ...app, organizationId: 'org-1' }, 'pat', true)).toBe(false);
  });
  it('is false without an owner on record or a viewer', () => {
    expect(roleOnlyClaim({ ...app, ownerUserId: null }, 'pat', true)).toBe(false);
    expect(roleOnlyClaim(app, null, true)).toBe(false);
    expect(roleOnlyClaim(null, 'pat', true)).toBe(false);
  });
});
