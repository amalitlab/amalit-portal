/**
 * portal#3460: readEditorAgent, directly. The route tests reach it through a loader and an endpoint; the answer each of its
 * four kinds gives, and the one way it throws, are pinned here.
 */
import { describe, expect, it, vi } from 'vitest';
import type { GraphQLClient } from 'graphql-request';
import { CONVERSATION_EDITOR_AGENT_QUERY, readEditorAgent } from './editor-agent';
import { AGENT_SYSTEM_MEMORY_IDENTITY_QUERY } from './agent-profile';

const agent = { id: 'a1', name: 'Mine', urn: 'hrn:agent:ada:mine', organizationId: null, systemMemoryId: 'mem-1' };
const identity = { id: 'mem-1', name: 'System', urn: 'hrn:mem:ada:mine' };

function client(answers: { agent?: unknown; memory?: unknown; failAgent?: Error; failMemory?: Error }) {
  const request = vi.fn(async (document: string) => {
    if (document === CONVERSATION_EDITOR_AGENT_QUERY) {
      if (answers.failAgent) throw answers.failAgent;
      return { agent: answers.agent };
    }
    if (document === AGENT_SYSTEM_MEMORY_IDENTITY_QUERY) {
      if (answers.failMemory) throw answers.failMemory;
      return { memory: answers.memory };
    }
    throw new Error('unexpected document');
  });
  return { request, gql: { request } as unknown as GraphQLClient };
}

describe('readEditorAgent', () => {
  it('is not-found for an Agent the caller cannot open, and reads no memory', async () => {
    const { request, gql } = client({ agent: null });
    expect(await readEditorAgent(gql, 'a1')).toEqual({ kind: 'not-found' });
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('is no-memory for an Agent without a system memory, and reads no memory', async () => {
    const { request, gql } = client({ agent: { ...agent, systemMemoryId: null } });
    expect(await readEditorAgent(gql, 'a1')).toEqual({ kind: 'no-memory' });
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('is unreadable when the server answers null for the memory', async () => {
    const { gql } = client({ agent, memory: null });
    expect(await readEditorAgent(gql, 'a1')).toEqual({ kind: 'unreadable' });
  });

  it('is ok with the Agent and the memory id it will read nodes from', async () => {
    const { request, gql } = client({ agent, memory: identity });
    const read = await readEditorAgent(gql, 'a1');
    expect(read).toMatchObject({ kind: 'ok', agent: { id: 'a1', organizationId: null }, systemMemoryId: 'mem-1' });
    expect(request).toHaveBeenCalledWith(AGENT_SYSTEM_MEMORY_IDENTITY_QUERY, { ref: 'mem-1' });
  });

  it('carries the memory id once: the Agent in an ok answer is not asked for it again', async () => {
    const { gql } = client({ agent, memory: identity });
    const read = await readEditorAgent(gql, 'a1');
    expect(read.kind === 'ok' && 'systemMemoryId' in read.agent).toBe(false);
  });

  it.each([
    ['the Agent read', { failAgent: new Error('agent down') }],
    ['the memory read', { agent, failMemory: new Error('memory down') }],
  ])('throws on a failed %s, never an unreadable or empty answer', async (_label, answers) => {
    const { gql } = client(answers);
    await expect(readEditorAgent(gql, 'a1')).rejects.toThrow(/down/);
  });
});
