/** portal#3711: the page's `sign` action asks for a signing request only for the prompt a listed row names, and only at a revision it was given. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const calls: string[] = [];
const signVars: Array<Record<string, unknown>> = [];
let ceremonyUrl = 'https://ceremony.example/s/1';
vi.mock('$lib/server/api', () => ({
  gqlClient: () => ({
    request: async (doc: string, vars: Record<string, unknown> = {}) => {
      if (/query Me\b/.test(doc) || /me\s*\{/.test(doc)) return { me: { id: 'u1' } };
      if (/organizations/.test(doc)) return { organizations: { total: 0, items: [] } };
      calls.push(/requestNodeSignature/.test(doc) ? 'sign' : 'other');
      if (/requestNodeSignature/.test(doc)) signVars.push(vars);
      return { requestNodeSignature: { ceremonyUrl } };
    },
  }),
}));
vi.mock('$lib/server/signing-capability', () => ({ deploymentOffersSigning: async () => true }));
vi.mock('$lib/ceremony-origin', async () => ({ ...(await vi.importActual<object>('$lib/ceremony-origin')), ceremonyOrigin: () => 'https://ceremony.example' }));
vi.mock('$lib/server/boot-bulk', () => ({
  listBulkRows: async () => ({ complete: true, rows: [
    { key: 'agent:a1', leftOut: null, compiled: { id: 'n1' } },
    { key: 'agent:a2', leftOut: 'pointer-elsewhere', compiled: { id: 'n2' } },
  ] }),
}));

const post = async (fields: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  const { actions } = await import('./+page.server');
  try {
    return await (actions.sign as any)({ request: { formData: async () => fd }, locals: { token: 't' } });
  } catch (e) {
    return e;
  }
};

beforeEach(() => { calls.length = 0; signVars.length = 0; ceremonyUrl = 'https://ceremony.example/s/1'; });

describe('sign', () => {
  it('a node that is not the row\'s own prompt asks for nothing', async () => {
    const r = await post({ key: 'agent:a1', nodeId: 'n9', revision: '4' });
    expect(r).toMatchObject({ status: 403 });
    expect(calls).not.toContain('sign');
  });
  it('a left-out row and a key that is not listed ask for nothing', async () => {
    expect(await post({ key: 'agent:a2', nodeId: 'n2', revision: '4' })).toMatchObject({ status: 403 });
    expect(await post({ key: 'agent:zz', nodeId: 'n1', revision: '4' })).toMatchObject({ status: 403 });
    expect(calls).not.toContain('sign');
  });
  it('a missing revision never degrades to the server\'s current one', async () => {
    expect(await post({ key: 'agent:a1', nodeId: 'n1', revision: '' })).toMatchObject({ status: 400 });
    expect(calls).not.toContain('sign');
  });
  it('the row\'s own prompt asks once and goes to the server\'s own page', async () => {
    const r = await post({ key: 'agent:a1', nodeId: 'n1', revision: '4' });
    expect(r).toMatchObject({ status: 303, location: 'https://ceremony.example/s/1' });
    expect(calls.filter((c) => c === 'sign')).toHaveLength(1);
    expect(signVars).toEqual([{ nodeRef: 'n1', expectedRevision: 4 }]);
  });
  it('a ceremony link on another origin is a failed request, never a redirect', async () => {
    ceremonyUrl = 'https://evil.example/s/1';
    const r = await post({ key: 'agent:a1', nodeId: 'n1', revision: '4' });
    expect(r).toMatchObject({ status: 400 });
    expect(r).not.toMatchObject({ location: expect.anything() });
  });
});
