/**
 * portal#3802: the shared grant fixture must not lapse with the calendar. Its `expiresAt` was 2027-01-01 and main CI went red the day the
 * real clock passed it (the page stops offering Sign and Revoke on an expired grant). A test that wants an expired grant says so with its
 * own past date.
 */
import { describe, expect, it } from 'vitest';
import { FIXTURE_GRANT_EXPIRES_AT, fixtureGrant } from './grants.fixture';

describe('the grant fixture does not expire with the calendar (#3802)', () => {
  it('names one far-future expiry and the fixture grant uses it', () => {
    expect(fixtureGrant.expiresAt).toBe(FIXTURE_GRANT_EXPIRES_AT);
  });
  it('is still unexpired ten years from the real clock', () => {
    expect(Date.parse(FIXTURE_GRANT_EXPIRES_AT)).toBeGreaterThan(Date.now() + 10 * 365 * 24 * 3600 * 1000);
  });
});
