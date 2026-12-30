import { describe, expect, it } from 'vitest';
import type { GraphQLClient } from 'graphql-request';
import {
  readAgentImports,
  readAgentMemoryItems,
  readAppAttachedMemories,
  readAppMembers,
  readMemoryShares,
  readMemorySharesTotal,
  readOrgAgentGrants,
  readOrgAgents,
  readOrgMembers,
  readOrgMemories,
  readOrgSubscriptions,
} from './access-list-pages';
import { OFFSET_PAGE_SIZE } from './offset-pages';

// portal#3741: every moved access list is read whole through its page sibling (hadron-server#9402), to hasMore false, never counting to total.
type Case = { name: string; parent: string; field: string; read: (c: GraphQLClient, ref: string) => Promise<unknown[] | null>; row: (i: number) => Record<string, unknown> };
const memory = (i: number) => ({ id: `m${i}`, urn: `u${i}`, name: `m${i}` });
const CASES: Case[] = [
  { name: 'Organization.members', parent: 'organization', field: 'membersPage', read: readOrgMembers, row: (i) => ({ id: `r${i}`, role: 'MEMBER', user: { id: `u${i}` } }) },
  { name: 'Organization.memories', parent: 'organization', field: 'memoriesPage', read: readOrgMemories, row: memory },
  { name: 'Organization.subscriptions', parent: 'organization', field: 'subscriptionsPage', read: readOrgSubscriptions, row: (i) => ({ id: `s${i}` }) },
  { name: 'Organization.agents', parent: 'organization', field: 'agentsPage', read: readOrgAgents, row: (i) => ({ id: `a${i}`, name: `a${i}` }) },
  { name: 'Organization.agentOrgGrants', parent: 'organization', field: 'agentOrgGrantsPage', read: readOrgAgentGrants, row: (i) => ({ agentId: `a${i}` }) },
  { name: 'App.members', parent: 'app', field: 'membersPage', read: readAppMembers, row: (i) => ({ userId: `u${i}`, role: 'MEMBER' }) },
  { name: 'App.attachedMemories', parent: 'app', field: 'attachedMemoriesPage', read: readAppAttachedMemories, row: (i) => ({ active: true, memory: memory(i) }) },
  { name: 'Memory.shares', parent: 'memory', field: 'sharesPage', read: readMemoryShares, row: (i) => ({ role: 'READ', grantee: { id: `g${i}` } }) },
  { name: 'Agent.memoryItems', parent: 'agent', field: 'memoryItemsPage', read: readAgentMemoryItems, row: (i) => ({ id: `i${i}`, role: 'primary' }) },
  { name: 'Agent.imports', parent: 'agent', field: 'importsPage', read: readAgentImports, row: (i) => ({ importedAgentId: `a${i}` }) },
];

/** A server with `total` rows that serves pages of at most 200, and records each request's limit and offset. */
function server(c: Case, total: number | null, opts: { failAt?: number } = {}) {
  const calls: { limit: number; offset: number }[] = [];
  const client = {
    request: async (document: string, vars: { limit: number; offset: number }) => {
      expect(document).toContain(`${c.field}(limit: $limit, offset: $offset)`);
      calls.push({ limit: vars.limit, offset: vars.offset });
      if (opts.failAt === vars.offset) throw new Error('page failed');
      if (total === null) return { [c.parent]: { id: 'p', [c.field]: null } };
      const size = Math.min(vars.limit, 200);
      const items = Array.from({ length: Math.max(0, Math.min(size, total - vars.offset)) }, (_, i) => c.row(vars.offset + i));
      return { [c.parent]: { id: 'p', [c.field]: { items, total, hasMore: vars.offset + items.length < total } } };
    },
  } as unknown as GraphQLClient;
  return { client, calls };
}

describe.each(CASES)('$name through its page sibling', (c) => {
  it.each([0, 1, 200, 201, 450])('reads %i rows whole', async (n) => {
    const { client, calls } = server(c, n);
    const rows = await c.read(client, 'p');
    expect(rows).toHaveLength(n);
    expect(calls.every((x) => x.limit === OFFSET_PAGE_SIZE)).toBe(true);
    expect(calls).toHaveLength(Math.max(1, Math.ceil(n / OFFSET_PAGE_SIZE)));
  });

  it('a page that fails fails the read, never a shorter list', async () => {
    const { client } = server(c, 450, { failAt: 200 });
    await expect(c.read(client, 'p')).rejects.toThrow('page failed');
  });

  it('a null first page is null, not an empty list', async () => {
    const { client } = server(c, null);
    expect(await c.read(client, 'p')).toBeNull();
  });

  it('a missing parent is null (an App whose attached memories are read throws instead, to tell it from withheld)', async () => {
    const client = { request: async () => ({ [c.parent]: null }) } as unknown as GraphQLClient;
    if (c.name === 'App.attachedMemories') await expect(c.read(client, 'p')).rejects.toThrow('could not be read');
    else expect(await c.read(client, 'p')).toBeNull();
  });
});

describe('App.attachedMemories', () => {
  it('keeps a withheld list (null) apart from an empty one', async () => {
    const attached = CASES.find((c) => c.name === 'App.attachedMemories')!;
    expect(await readAppAttachedMemories(server(attached, null).client, 'a')).toBeNull();
    expect(await readAppAttachedMemories(server(attached, 0).client, 'a')).toEqual([]);
  });
});

describe('App.attachedMemories rows', () => {
  it('keeps one memory linked by two people as two rows, across a page boundary', async () => {
    const attached = CASES.find((c) => c.name === 'App.attachedMemories')!;
    const dup = { ...attached, row: (i: number) => ({ active: true, memory: { id: `m${Math.floor(i / 2)}`, urn: 'u', name: 'n' }, attachedByHandle: `h${i}` }) };
    const rows = await readAppAttachedMemories(server(dup, 250).client, 'a');
    expect(rows).toHaveLength(250);
  });
});

describe('Memory.shares count', () => {
  it('asks for the count alone (limit 0) and reads total', async () => {
    let seen = '';
    const client = { request: async (d: string) => ((seen = d), { memory: { id: 'm', sharesPage: { total: 7 } } }) } as unknown as GraphQLClient;
    expect(await readMemorySharesTotal(client, 'm')).toBe(7);
    expect(seen).toContain('sharesPage(limit: 0)');
  });
  it('is null when the memory cannot be read', async () => {
    const client = { request: async () => ({ memory: null }) } as unknown as GraphQLClient;
    expect(await readMemorySharesTotal(client, 'm')).toBeNull();
  });
});

describe('AgentBaseFields (the Agent page)', () => {
  it('is AgentFields without its two nested lists, field for field', async () => {
    const { AGENT_FIELDS, AGENT_BASE_FIELDS } = await import('./queries');
    const fields = (doc: string) =>
      doc
        .replace(/#.*$/gm, '')
        .replace(/memoryItems \{[^}]*\{[^}]*\}[^}]*\}/s, '')
        .replace(/imports \{[^}]*\{[^}]*\}[^}]*\}/s, '')
        .replace(/fragment Agent(Base)?Fields/, 'fragment F')
        .replace(/\s+/g, ' ')
        .trim();
    expect(fields(AGENT_BASE_FIELDS)).toBe(fields(AGENT_FIELDS));
    expect(AGENT_BASE_FIELDS).not.toMatch(/memoryItems|imports/);
  });
});
