/**
 * portal#3690 — the blocking organizations of a SOLE_ORG_OWNER refusal are read from the key the server uses,
 * `organizations` (hadron-server main 1b0a2d466d, resolvers.mutation.org.ts:77), and from no other.
 */
import { describe, expect, it } from 'vitest';
import { BLOCKING_ORGS_KEY, extractBlockingOrgs } from './blocking-orgs';

const err = (extensions: Record<string, unknown>) => ({ response: { errors: [{ message: 'x', extensions: { code: 'SOLE_ORG_OWNER', ...extensions } }] } });
const orgs = [{ id: 'o1', name: 'Acme', extra: 'dropped' }, { id: 'o2', name: 'Beta' }];

describe('extractBlockingOrgs', () => {
  it('the key is the server\'s `organizations`', () => expect(BLOCKING_ORGS_KEY).toBe('organizations'));
  it('lists id and name of each, and nothing else', () => {
    expect(extractBlockingOrgs(err({ organizations: orgs }))).toEqual([{ id: 'o1', name: 'Acme' }, { id: 'o2', name: 'Beta' }]);
  });
  it.each(['orgs', 'blockingOrgs', 'soleOwnedOrganizations', 'other'])('a list under `%s` is not the blockers', (key) => {
    expect(extractBlockingOrgs(err({ [key]: orgs }))).toEqual([]);
  });
  it('an empty, missing or malformed list is no list', () => {
    expect(extractBlockingOrgs(err({ organizations: [] }))).toEqual([]);
    expect(extractBlockingOrgs(err({}))).toEqual([]);
    expect(extractBlockingOrgs(err({ organizations: 'o1' }))).toEqual([]);
    expect(extractBlockingOrgs(err({ organizations: [{ id: 1, name: 'x' }, { name: 'y' }, null] }))).toEqual([]);
    expect(extractBlockingOrgs(new Error('boom'))).toEqual([]);
  });
});
