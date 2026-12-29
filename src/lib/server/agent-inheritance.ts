import { ClientError, type GraphQLClient } from 'graphql-request';
import type { AgentBaseRead, DefinitionEntry, DefinitionRead } from '$lib/agent-inheritance';
import { extractGqlError, extractGqlErrorCode } from '$lib/gql-error';
import { t } from '$lib/i18n/t';
import { readAllOffsetPages, type OffsetPage } from '$lib/server/offset-pages';

export const AGENT_BASE_QUERY = /* GraphQL */ `
  query AgentBase($ref: ID!) { agent(ref: $ref) { extendsAgentId } }
`;
export const BASE_AGENT_IDENTITY_QUERY = /* GraphQL */ `
  query BaseAgentIdentity($ref: ID!) { agent(ref: $ref) { id name urn } }
`;
export const AGENT_TASK_LIST_QUERY = /* GraphQL */ `
  query AgentTaskList($ref: ID!, $limit: Int, $offset: Int) {
    agentTaskListPage(ref: $ref, limit: $limit, offset: $offset) {
      items { trigger node { id memoryId loc name urn inheritedFrom { agentId agentUrn } } }
      total
      hasMore
    }
  }
`;
export const AGENT_PROCESS_LIST_QUERY = /* GraphQL */ `
  query AgentProcessList($ref: ID!, $limit: Int, $offset: Int) {
    agentProcessListPage(ref: $ref, limit: $limit, offset: $offset) {
      items { trigger kind node { id memoryId loc name urn inheritedFrom { agentId agentUrn } } }
      total
      hasMore
    }
  }
`;
export const AGENT_DEFINITION_QUERY = /* GraphQL */ `
  query AgentDefinition($ref: ID!, $memoryRef: ID!) {
    node(ref: $ref, memoryRef: $memoryRef) {
      id loc name urn content inheritedFrom { agentId agentUrn }
    }
  }
`;

export async function loadAgentInheritance(client: GraphQLClient, ref: string) {
  const basePromise = client.request<{ agent: { extendsAgentId: string | null } | null }>(AGENT_BASE_QUERY, { ref });
  async function list(query: string, key: 'agentTaskListPage' | 'agentProcessListPage'): Promise<DefinitionRead> {
    try {
      // portal#3735: read to the end; a page that fails fails the list (below), never a shorter one.
      const all = await readAllOffsetPages<DefinitionEntry>(async (limit, offset) => {
        const result = await client.request<Record<typeof key, OffsetPage<DefinitionEntry>>>(query, { ref, limit, offset });
        return result[key];
      });
      return { items: all?.items ?? [], error: null };
    } catch (e) {
      // AGENT_NOT_FOUND also conceals a refused list read. Do not infer a
      // role requirement, Agent existence, or an empty list from that code.
      const code = e instanceof ClientError ? extractGqlErrorCode(e) : null;
      const refused = code === 'AGENT_NOT_FOUND' || code === 'FORBIDDEN';
      const message = key === 'agentTaskListPage'
        ? t('agent.tasks.unavailable', 'Tasks are unavailable. The Agent may be unavailable or you may not have access to its task list.')
        : t('agent.processes.unavailable', 'Processes are unavailable. The Agent may be unavailable or you may not have access to its process list.');
      return { items: null, error: refused ? message : extractGqlError(e, t('agent.definitions.failed', 'Could not load definitions')) };
    }
  }
  const tasksPromise = list(AGENT_TASK_LIST_QUERY, 'agentTaskListPage');
  const processesPromise = list(AGENT_PROCESS_LIST_QUERY, 'agentProcessListPage');
  let base: AgentBaseRead;
  try {
    const { agent } = await basePromise;
    if (!agent) throw new Error(t('agent.base.agent-unavailable', 'Agent details are unavailable.'));
    const id = agent.extendsAgentId;
    base = { id, agent: null, error: null };
    if (id) {
      try {
        base.agent = (await client.request<{ agent: AgentBaseRead['agent'] }>(BASE_AGENT_IDENTITY_QUERY, { ref: id })).agent;
      } catch (e) {
        base.error = extractGqlError(e, t('agent.base.failed', 'Could not load base Agent'));
      }
    }
  } catch (e) {
    base = { id: null, agent: null, error: extractGqlError(e, t('agent.base.failed', 'Could not load base Agent')) };
  }
  return { base, tasks: await tasksPromise, processes: await processesPromise };
}
