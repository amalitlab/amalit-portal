import { fixtureGrant, grantsFixture } from '../../../routes/app/apps/[appId]/grants/grants.fixture';

/** The four rows and the page data both entry points use (and the driver's server render): plain JSON. */
// No expiry: the page reads the real clock, and a fixed expiry date would turn the waiting rows into expired ones one day.
export function grantsFilterData() {
  const row = (id: string, over: object) => ({ ...fixtureGrant, id, reason: `reason ${id}`, expiresAt: null, ...over });
  const data = grantsFixture();
  data.grants = {
    items: [
      row('pending-a', {}),
      row('revoked-b', { revokedAt: '2026-11-12T11:00:00Z' }),
      row('mine-c', { activatedAt: '2026-11-12T11:00:00Z', allows: true, issuerUserId: 'person-example' }),
      row('pending-d', {}),
    ],
    total: 4,
  };
  return data;
}
