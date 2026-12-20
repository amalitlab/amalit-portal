/**
 * #3414: the transfer form must not offer a platform admin a move that the
 * server refuses (hadron-server#7046; hrn:node:hadronmemory.com:specs:cor:acl:010:01 and hrn:node:hadronmemory.com:specs:cor:acl:010:02): to the
 * admin, to an organization they belong to, or to a group memory.
 * Acme owns knowledge memory K; Pat is a platform admin outside Acme and a
 * member of Beta; Raj is an ADMIN of Acme.
 */
import { describe, expect, it, vi } from 'vitest';
import { render } from 'svelte/server';
import { isRestrictedAdmin, movesInOwnRight, type TransferViewerInput } from './transfer-viewer';
import { OWNER, settingsForms, settingsGraph } from './settings-page.fixture';

vi.mock('$app/forms', () => ({ enhance: () => ({}) }));
vi.mock('$app/navigation', () => ({ beforeNavigate: () => {}, goto: vi.fn(), invalidateAll: vi.fn(), replaceState: vi.fn() }));
vi.mock('$app/environment', () => ({ browser: false, dev: false, building: false, version: 'test' }));
vi.mock('$app/stores', async () => {
  const { readable } = await import('svelte/store');
  return { page: readable({ url: new URL('https://example.test/app/memories/mem-1/settings'), params: { id: 'mem-1' }, route: { id: null }, status: 200, error: null, data: {}, form: null }) };
});

import Page from './+page.svelte';

const PAT = { ...OWNER, id: 'pat', handle: 'pat', roles: ['ADMIN'] };
const RAJ = { ...OWNER, id: 'raj', handle: 'raj', roles: [] as string[] };
const member = (id: string, role = 'READER') => ({ id: `m-${id}`, role, user: { id } });
const ORGS = [
  { id: 'acme', name: 'Acme', urn: 'hrn:org:acme', members: [member('raj', 'ADMIN')] },
  { id: 'beta', name: 'Beta', urn: 'hrn:org:beta', members: [member('pat')] },
  { id: 'gamma', name: 'Gamma', urn: 'hrn:org:gamma', members: [] },
];

async function renderK(opts: { user: typeof PAT; acmeRole?: string; canDelete?: boolean; grants?: { source: string; role: string }[]; orgs?: typeof ORGS; graph?: object }) {
  const graph = settingsGraph({ organizationId: 'acme', userId: null, ...opts.graph });
  const forms = await settingsForms(graph, false);
  return render(Page, {
    props: {
      data: {
        graph, user: opts.user, ownerUserId: null, owner: null,
        org: opts.acmeRole ? { id: 'acme', members: [member(opts.user.id, opts.acmeRole)] } : null,
        allOrgs: opts.orgs ?? ORGS,
        transferCanDelete: opts.canDelete ?? true,
        transferGrants: opts.grants ?? [{ source: 'PLATFORM_ROLE', role: 'ADMIN' }],
        ...forms,
      } as never,
      form: null as never,
    },
  }).body;
}
const datalist = (html: string) => html.match(/<datalist id="transfer-orgs">([\s\S]*?)<\/datalist>/)?.[1] ?? '';
const refValue = (html: string) => html.match(/<input[^>]*id="transfer-ref"[^>]*>/)?.[0] ?? '';

describe('#3414 transfer targets offered to a platform admin', () => {
  it('1: Pat is not offered Beta, Pat, or a group result', async () => {
    const html = await renderK({ user: PAT });
    expect(html).toContain('?/previewTransfer');
    expect(datalist(html)).not.toContain('Beta');
    expect(datalist(html)).toContain('Gamma');
    expect(html).not.toContain('hrn:user:pat');
    expect(html).not.toMatch(/<option[^>]*value="group"/);
  });
  it('7: the target is not pre-filled with Pat or Beta', async () => {
    const tag = refValue(await renderK({ user: PAT }));
    expect(tag).toContain('value=""');
  });
  it('shows the admin texts, not the org-admin ones', async () => {
    const html = await renderK({ user: PAT });
    expect(html).toContain("As a platform admin you can move this memory to another person, or to an organization you don't belong to.");
    expect(html).not.toContain('must be an organization you administer');
  });
  it('the class hint does not mention Group for the restricted admin', async () => {
    const html = await renderK({ user: PAT });
    expect(html).toContain('Organization memories use the knowledge class.');
    expect(html).not.toContain('knowledge or group class');
  });
  it('5: the form stays when every organization is excluded', async () => {
    const html = await renderK({ user: PAT, orgs: [ORGS[0], ORGS[1]] });
    expect(html).toContain('?/previewTransfer');
    expect(datalist(html)).not.toContain('<option');
  });
  it('2: an ADMIN of Acme sees today’s form, also when a platform admin', async () => {
    for (const user of [RAJ, { ...PAT, id: 'raj' }]) {
      const html = await renderK({ user, acmeRole: 'ADMIN' });
      expect(html).toMatch(/<option[^>]*value="group"/);
      expect(html).toContain('must be an organization you administer');
      expect(html).toContain('knowledge or group class');
    }
  });
  it('6: a platform admin who owns a person-owned memory sees today’s form', async () => {
    // A person-owned knowledge memory has userId null (the database refuses it); the owner grant is MEMORY_PRINCIPAL 'owner'.
    const html = await renderK({ user: PAT, grants: [{ source: 'MEMORY_PRINCIPAL', role: 'owner' }], graph: { organizationId: null, userId: null, class: 'knowledge' } });
    expect(html).toContain('must be an organization you administer');
  });
  it('an individual memory.delete grant counts as own right, a clone-only grant does not', async () => {
    const platform = { source: 'PLATFORM_ROLE', role: 'ADMIN' };
    expect(await renderK({ user: PAT, grants: [platform, { source: 'PRINCIPAL_GRANT', role: 'memory.delete' }] })).toContain('must be an organization you administer');
    expect(await renderK({ user: PAT, grants: [platform, { source: 'PRINCIPAL_GRANT', role: 'memory.clone' }] })).toContain('As a platform admin you can move');
  });
});

describe('#3414 viewer predicates', () => {
  const base: TransferViewerInput = { viewerId: 'pat', platformAdmin: true, memoryUserId: null, owningOrgRole: null, grants: [{ source: 'PLATFORM_ROLE', role: 'ADMIN' }] };
  it('platform role alone is restricted', () => expect(isRestrictedAdmin(base)).toBe(true));
  it('a non-admin is never the restricted viewer', () => expect(isRestrictedAdmin({ ...base, platformAdmin: false })).toBe(false));
  it('another person owning it is restricted', () => expect(movesInOwnRight({ ...base, memoryUserId: 'ana' })).toBe(false));
  it('the owner moves in own right', () => expect(movesInOwnRight({ ...base, memoryUserId: 'pat' })).toBe(true));
  it('a READER role does not', () => expect(movesInOwnRight({ ...base, owningOrgRole: 'READER' })).toBe(false));
  it('OWNER role does', () => expect(movesInOwnRight({ ...base, owningOrgRole: 'OWNER' })).toBe(true));
  it('a clone-only grant does not', () => expect(movesInOwnRight({ ...base, grants: [...base.grants!, { source: 'PRINCIPAL_GRANT', role: 'memory.clone' }] })).toBe(false));
  it('a delete grant does', () => expect(movesInOwnRight({ ...base, grants: [{ source: 'PRINCIPAL_GRANT', role: 'memory.delete' }] })).toBe(true));
  it('the owner grant of a person-owned knowledge memory does', () => expect(movesInOwnRight({ ...base, grants: [{ source: 'MEMORY_PRINCIPAL', role: 'owner' }] })).toBe(true));
});
