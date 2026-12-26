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
  });
  // The merged server answers a role-only admin app(ref) directly, with selfJoin withheld (null), no FORBIDDEN (QA, 2877eeca).
  it('is true when selfJoin is withheld: only a member reads MEMBER, so null is not a membership claim', () => {
    expect(roleOnlyClaim({ ...app, selfJoin: null }, 'pat', true)).toBe(true);
    expect(roleOnlyClaim({ ...app, selfJoin: undefined }, 'pat', true)).toBe(true);
    expect(roleOnlyClaim({ ...app, selfJoin: null }, 'pat', false)).toBe(false);
    expect(roleOnlyClaim({ ...app, selfJoin: null }, 'owner', true)).toBe(false);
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

describe('#3309 a metadata-only App record is the role alone (server#8700)', () => {
  const meta = { organizationId: null, ownerUserId: 'owner', selfJoin: null, metadataOnly: true };
  it('is true: the server answers a metadata record only to a role-only admin, and selfJoin is withheld on it', () => {
    expect(roleOnlyClaim(meta, 'pat', true)).toBe(true);
  });
  it('needs the viewer to manage it, and not to own it', () => {
    expect(roleOnlyClaim(meta, 'pat', false)).toBe(false);
    expect(roleOnlyClaim(meta, 'owner', true)).toBe(false);
  });
});
