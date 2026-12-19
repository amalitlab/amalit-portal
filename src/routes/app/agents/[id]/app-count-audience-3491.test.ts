import { describe, expect, it } from 'vitest';
import { showUsableInstallCount, type AppCountAudienceInput } from './app-count-audience';

const org = (over: Partial<AppCountAudienceInput> = {}): AppCountAudienceInput => ({
  organizationId: 'org-1', ownerUserId: null, orgLoaded: true, currentUserId: 'u-1', impersonating: false, ...over,
});
const personal = (over: Partial<AppCountAudienceInput> = {}): AppCountAudienceInput => ({
  organizationId: null, ownerUserId: 'u-1', orgLoaded: false, currentUserId: 'u-1', impersonating: false, ...over,
});

describe("portal#3491: the usable-installs row's audience", () => {
  it("shows an organization's Agent to a viewer whose org read succeeded", () => {
    expect(showUsableInstallCount(org())).toBe(true);
  });
  it('hides it when the org did not load (a non-member reading a PUBLIC org Agent)', () => {
    expect(showUsableInstallCount(org({ orgLoaded: false }))).toBe(false);
  });
  it('does not take an org Agent owner id for membership', () => {
    expect(showUsableInstallCount(org({ orgLoaded: false, ownerUserId: 'u-1' }))).toBe(false);
  });
  it('shows a personal Agent to its owner', () => {
    expect(showUsableInstallCount(personal())).toBe(true);
  });
  it('hides a personal Agent from a non-owner reading it as PUBLIC', () => {
    expect(showUsableInstallCount(personal({ currentUserId: 'u-2' }))).toBe(false);
  });
  it('hides a personal Agent while impersonating, as the server answers 0 then', () => {
    expect(showUsableInstallCount(personal({ impersonating: true }))).toBe(false);
  });
  it('hides a personal Agent when its owner is not known, never on a null-equals-null match', () => {
    expect(showUsableInstallCount(personal({ ownerUserId: null, currentUserId: null }))).toBe(false);
    expect(showUsableInstallCount(personal({ ownerUserId: undefined, currentUserId: undefined }))).toBe(false);
  });
  it('hides a personal Agent from a signed-out viewer', () => {
    expect(showUsableInstallCount(personal({ currentUserId: null }))).toBe(false);
  });
});
