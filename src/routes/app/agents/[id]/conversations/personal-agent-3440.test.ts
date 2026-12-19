/**
 * portal#3440: the conversation editor opens for whoever may read the Agent's
 * system memory (hrn:node:hadronmemory.com:specs:cor:acl:010:01), whoever owns
 * the Agent. An unreadable memory is stated, never an empty canvas; a failed
 * read stays a failure.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const request = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request }) }));

type Opts = {
  agent?: Record<string, unknown> | null;
  memory?: { id: string; name: string; urn: string } | null;
  org?: unknown;
  fail?: 'agent' | 'memory' | 'org';
};

const personal = { id: 'agent-1', name: 'Mine', urn: 'hrn:agent:ada:mine', organizationId: null, systemMemoryId: 'mem-1' };
const revision = { id: 'r1', loc: 'revisions:1', name: 'r1', description: null, data: { revision: 1, published: true } };

function serve(o: Opts = {}) {
  request.mockImplementation(async (document: string, vars: Record<string, unknown>) => {
    if (document.includes('organizations(')) throw new Error('the organization scan is gone');
    if (document.includes('query ConversationEditorAgent')) {
      if (o.fail === 'agent') throw new Error('agent read failed');
      return { agent: o.agent === undefined ? personal : o.agent };
    }
    if (document.includes('query AgentSystemMemoryIdentity')) {
      if (o.fail === 'memory') throw new Error('memory read failed');
      return { memory: o.memory === undefined ? { id: 'mem-1', name: 'System', urn: 'hrn:mem:ada:mine' } : o.memory };
    }
    if (document.includes('organization(ref')) {
      if (o.fail === 'org') throw new Error('organization read failed');
      return { organization: o.org ?? null };
    }
    if (document.includes('query Revisions')) {
      return { findNodes: { hits: vars.offset ? [] : [{ node: revision }] } };
    }
    if (document.includes('findNodes')) return { findNodes: { hits: [] } };
    throw new Error(`unexpected document: ${document.slice(0, 80)}`);
  });
}

async function load() {
  const { load } = await import('./+page.server');
  return load({
    params: { id: 'agent-1' },
    locals: { token: 'tok' },
    // A consumer: a redirect here would be the old guard.
    parent: async () => ({ consumerMode: true, isConsumer: true, organizations: [] }),
  } as never) as Promise<any>;
}

async function list() {
  const { POST } = await import('../../../../api/agent-chat/revisions/+server');
  const response = await POST({
    request: new Request('http://localhost', { method: 'POST', body: JSON.stringify({ action: 'list', agentId: 'agent-1' }) }),
    locals: { token: 'tok' },
  } as never);
  return { status: response.status, body: await response.json() };
}

const askedForNodes = () => request.mock.calls.some(([document]) => String(document).includes('findNodes'));

beforeEach(() => {
  request.mockReset();
});

describe('conversation editor load', () => {
  it('opens for a personal Agent, with no organization', async () => {
    serve();
    const data = await load();
    expect(data.agent.id).toBe('agent-1');
    expect(data.org).toBeNull();
    expect(data.systemMemoryId).toBe('mem-1');
  });

  it("carries an organization Agent's organization for the breadcrumb", async () => {
    serve({ agent: { ...personal, organizationId: 'org-1' }, org: { id: 'org-1', name: 'Acme', members: [] } });
    expect((await load()).org).toMatchObject({ id: 'org-1' });
  });

  it('says the conversations are unavailable, and reads no nodes, when the memory is unreadable', async () => {
    serve({ memory: null });
    await expect(load()).rejects.toMatchObject({
      status: 403,
      body: { message: 'The conversations of this agent aren’t available to you.' },
    });
    expect(askedForNodes()).toBe(false);
  });

  it.each(['agent', 'memory'] as const)('a failed %s read is a 500, never no access or empty', async (fail) => {
    serve({ fail });
    await expect(load()).rejects.toMatchObject({ status: 500 });
    expect(askedForNodes()).toBe(false);
  });

  // portal#3460: the organization is only the breadcrumb's target, so a failed read of it costs the breadcrumb, not the editor.
  it('opens with no breadcrumb organization, and says why in the log, when the organization read fails', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      serve({ agent: { ...personal, organizationId: 'org-1' }, fail: 'org' });
      const data = await load();
      expect(data.org).toBeNull();
      expect(data.systemMemoryId).toBe('mem-1');
      expect(logged).toHaveBeenCalled();
    } finally {
      logged.mockRestore();
    }
  });

  it('is a 404 for an Agent the caller cannot open', async () => {
    serve({ agent: null });
    await expect(load()).rejects.toMatchObject({ status: 404 });
  });

  it('keeps the 400 for an Agent with no system memory', async () => {
    serve({ agent: { ...personal, systemMemoryId: null } });
    await expect(load()).rejects.toMatchObject({ status: 400 });
  });
});

describe('revisions list', () => {
  it("lists a personal Agent's revisions", async () => {
    serve();
    const { status, body } = await list();
    expect(status).toBe(200);
    expect(body.revisions).toMatchObject([{ loc: 'revisions:1', published: true }]);
  });

  it.each([{ agent: null }, { memory: null }, { agent: { ...personal, systemMemoryId: null } }] as Opts[])(
    'is a 404, never an empty list, for %o',
    async (opts) => {
      serve(opts);
      const { status, body } = await list();
      expect(status).toBe(404);
      expect(body.revisions).toBeUndefined();
    },
  );

  it.each(['agent', 'memory'] as const)('a failed %s read is a 500', async (fail) => {
    serve({ fail });
    expect((await list()).status).toBe(500);
  });
});
