import type { GraphQLClient } from 'graphql-request';
import { loadSystemMemory } from '$lib/server/agent-profile';

export const CONVERSATION_EDITOR_AGENT_QUERY = /* GraphQL */ `
  query ConversationEditorAgent($ref: ID!) {
    agent(ref: $ref) { id name urn organizationId systemMemoryId }
  }
`;

export interface EditorAgent {
  id: string;
  name: string;
  urn: string;
  organizationId: string | null;
  systemMemoryId: string | null;
}

export type EditorAgentRead =
  | { kind: 'not-found' }
  | { kind: 'no-memory' }
  | { kind: 'unreadable' }
  // The memory id rides once, beside the Agent, not inside it too.
  | { kind: 'ok'; agent: Omit<EditorAgent, 'systemMemoryId'>; systemMemoryId: string };

/**
 * portal#3440: the Agent the conversation editor works on, whoever owns it
 * (hrn:node:hadronmemory.com:specs:cor:dmo:050:13). Opening an Agent is wider
 * than reading its system memory (hrn:node:hadronmemory.com:specs:cor:acl:010:01),
 * so the memory is asked for too: a node search over an unreadable memory
 * answers empty, which must never render as "no conversations".
 * A failed read throws.
 */
export async function readEditorAgent(client: GraphQLClient, ref: string): Promise<EditorAgentRead> {
  const { agent } = await client.request<{ agent: EditorAgent | null }>(CONVERSATION_EDITOR_AGENT_QUERY, { ref });
  if (!agent) return { kind: 'not-found' };
  const memoryId = agent.systemMemoryId;
  if (!memoryId) return { kind: 'no-memory' };
  const memory = await loadSystemMemory(client, memoryId);
  if (memory.kind === 'failed') throw memory.error;
  if (memory.kind === 'unreadable') return { kind: 'unreadable' };
  const { systemMemoryId: _omitted, ...rest } = agent;
  return { kind: 'ok', agent: rest, systemMemoryId: memoryId };
}
