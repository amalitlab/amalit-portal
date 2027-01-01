import type { GraphQLClient } from 'graphql-request';
import { readAllOffsetPages, type OffsetPage } from './offset-pages';
import { AGENT_FIELDS, MEMORY_FIELDS } from './queries';

/**
 * portal#3741 — the access lists a screen shows as its subject, read through the page siblings of hadron-server#9402 (hrn:node:hadronmemory.com:specs:cor:api:120:04),
 * to the server's end-of-pages signal. One document and one reader per list, so a loader merges the rows back under the field name the
 * screen already reads and the screen does not change.
 *
 * What stays on the old field, and why (the table is in the PR): a role check on `Organization.members`, an id set, `Memory.subscriptions`
 * nested per memory, and `App.appAgents` in boot and install. The old fields answer the whole list, so those rows do not change.
 *
 * A reader returns `null` when the FIRST page is null: a parent that is missing or a list the server withholds (`App.members`,
 * `App.attachedMemories`). That is not an empty list. A page that fails throws, never a shorter list.
 */
type Vars = Record<string, unknown>;

async function readList<T>(
  client: GraphQLClient,
  document: string,
  variables: Vars,
  pick: (data: any) => OffsetPage<T> | null | undefined,
  key?: (row: T) => string,
): Promise<T[] | null> {
  const all = await readAllOffsetPages<T>(
    async (limit, offset) => pick(await client.request<unknown>(document, { ...variables, limit, offset })) ?? null,
    { key },
  );
  return all === null ? null : all.items;
}

export const ORG_MEMBERS_PAGE_QUERY = /* GraphQL */ `
  query OrgMembersPage($ref: ID!, $limit: Int, $offset: Int) {
    organization(ref: $ref) {
      id
      membersPage(limit: $limit, offset: $offset) {
        total
        hasMore
        items {
          id
          role
          canInvite
          createdAt
          user { id handle githubUsername name avatarUrl email }
        }
      }
    }
  }
`;

export const ORG_MEMORIES_PAGE_QUERY = /* GraphQL */ `
  ${MEMORY_FIELDS}
  query OrgMemoriesPage($ref: ID!, $limit: Int, $offset: Int) {
    organization(ref: $ref) {
      id
      memoriesPage(limit: $limit, offset: $offset) {
        total
        hasMore
        items {
          ...MemoryFields
          canDelete
        }
      }
    }
  }
`;

export const ORG_SUBSCRIPTIONS_PAGE_QUERY = /* GraphQL */ `
  ${MEMORY_FIELDS}
  query OrgSubscriptionsPage($ref: ID!, $limit: Int, $offset: Int) {
    organization(ref: $ref) {
      id
      subscriptionsPage(limit: $limit, offset: $offset) {
        total
        hasMore
        items {
          id
          role
          activated
          memory { ...MemoryFields organization { id name urn } }
          organization { id name urn }
        }
      }
    }
  }
`;

export const ORG_AGENTS_PAGE_QUERY = /* GraphQL */ `
  ${AGENT_FIELDS}
  query OrgAgentsPage($ref: ID!, $limit: Int, $offset: Int) {
    organization(ref: $ref) {
      id
      agentsPage(limit: $limit, offset: $offset) {
        total
        hasMore
        items { ...AgentFields }
      }
    }
  }
`;

export const ORG_AGENT_GRANTS_PAGE_QUERY = /* GraphQL */ `
  query OrgAgentGrantsPage($ref: ID!, $limit: Int, $offset: Int) {
    organization(ref: $ref) {
      id
      agentOrgGrantsPage(limit: $limit, offset: $offset) {
        total
        hasMore
        items {
          agentId
          activatedAt
          expiresAt
          revokedAt
          isActive
          createdAt
          agent { id urn name description organizationId }
        }
      }
    }
  }
`;

export const APP_MEMBERS_PAGE_QUERY = /* GraphQL */ `
  query AppMembersPage($ref: ID!, $limit: Int, $offset: Int) {
    app(ref: $ref) {
      id
      membersPage(limit: $limit, offset: $offset) {
        total
        hasMore
        items {
          appId
          userId
          role
          createdAt
          updatedAt
          user { id handle githubUsername name avatarUrl email }
        }
      }
    }
  }
`;

export const APP_ATTACHED_MEMORIES_PAGE_QUERY = /* GraphQL */ `
  query AppAttachedMemoriesPage($ref: ID!, $limit: Int, $offset: Int) {
    app(ref: $ref) {
      id
      attachedMemoriesPage(limit: $limit, offset: $offset) {
        total
        hasMore
        items { active memory { id urn name class } }
      }
    }
  }
`;

export const MEMORY_SHARES_PAGE_QUERY = /* GraphQL */ `
  query MemorySharesPage($ref: ID!, $limit: Int, $offset: Int) {
    memory(ref: $ref) {
      id
      sharesPage(limit: $limit, offset: $offset) {
        total
        hasMore
        items {
          role
          createdAt
          updatedAt
          endsAt
          ended
          grantee { id urn handle name email avatarUrl }
          grantor { id urn handle name }
        }
      }
    }
  }
`;

/** How many people the memory is shared with, without a row: `sharesPage(limit: 0)` answers the count alone. */
export const MEMORY_SHARES_COUNT_QUERY = /* GraphQL */ `
  query MemorySharesCount($ref: ID!) {
    memory(ref: $ref) {
      id
      sharesPage(limit: 0) { total }
    }
  }
`;

export const AGENT_MEMORY_ITEMS_PAGE_QUERY = /* GraphQL */ `
  query AgentMemoryItemsPage($ref: ID!, $limit: Int, $offset: Int) {
    agent(ref: $ref) {
      id
      memoryItemsPage(limit: $limit, offset: $offset) {
        total
        hasMore
        items {
          id
          role
          retrieval
          memory { id urn name organizationId visibility }
        }
      }
    }
  }
`;

export const AGENT_IMPORTS_PAGE_QUERY = /* GraphQL */ `
  query AgentImportsPage($ref: ID!, $limit: Int, $offset: Int) {
    agent(ref: $ref) {
      id
      importsPage(limit: $limit, offset: $offset) {
        total
        hasMore
        items {
          parentAgentId
          importedAgentId
          importedAgent { id urn name description personaRole }
          position
          required
          createdAt
        }
      }
    }
  }
`;

const refVars = (ref: string): Vars => ({ ref });

export const readOrgMembers = <T = unknown>(c: GraphQLClient, ref: string) =>
  readList<T>(c, ORG_MEMBERS_PAGE_QUERY, refVars(ref), (d) => d?.organization?.membersPage, (r) => (r as { id: string }).id);
export const readOrgMemories = <T = unknown>(c: GraphQLClient, ref: string) =>
  readList<T>(c, ORG_MEMORIES_PAGE_QUERY, refVars(ref), (d) => d?.organization?.memoriesPage, (r) => (r as { id: string }).id);
export const readOrgSubscriptions = <T = unknown>(c: GraphQLClient, ref: string) =>
  readList<T>(c, ORG_SUBSCRIPTIONS_PAGE_QUERY, refVars(ref), (d) => d?.organization?.subscriptionsPage, (r) => (r as { id: string }).id);
export const readOrgAgents = <T = unknown>(c: GraphQLClient, ref: string) =>
  readList<T>(c, ORG_AGENTS_PAGE_QUERY, refVars(ref), (d) => d?.organization?.agentsPage, (r) => (r as { id: string }).id);
export const readOrgAgentGrants = <T = unknown>(c: GraphQLClient, ref: string) =>
  readList<T>(c, ORG_AGENT_GRANTS_PAGE_QUERY, refVars(ref), (d) => d?.organization?.agentOrgGrantsPage, (r) => (r as { agentId: string }).agentId);
export const readAppMembers = <T = unknown>(c: GraphQLClient, ref: string) =>
  readList<T>(c, APP_MEMBERS_PAGE_QUERY, refVars(ref), (d) => d?.app?.membersPage, (r) => (r as { userId: string }).userId);
/** An App that cannot be read throws, so the caller can tell it from a list the server withholds (a null page: `null` here). */
export const readAppAttachedMemories = <T = unknown>(c: GraphQLClient, ref: string) =>
  readList<T>(
    c,
    APP_ATTACHED_MEMORIES_PAGE_QUERY,
    refVars(ref),
    (d) => {
      if (!d?.app) throw new Error('the App could not be read');
      return d.app.attachedMemoriesPage;
    },
    // No key: one memory can be linked by several people, so a memory id is not a row's identity, and the server's order
    // (createdAt, memory id, attacher) is total, so a page never repeats a row.
  );
export const readMemoryShares = <T = unknown>(c: GraphQLClient, ref: string) =>
  readList<T>(c, MEMORY_SHARES_PAGE_QUERY, refVars(ref), (d) => d?.memory?.sharesPage, (r) => (r as { grantee: { id: string } }).grantee.id);
export const readAgentMemoryItems = <T = unknown>(c: GraphQLClient, ref: string) =>
  readList<T>(c, AGENT_MEMORY_ITEMS_PAGE_QUERY, refVars(ref), (d) => d?.agent?.memoryItemsPage, (r) => (r as { id: string }).id);
export const readAgentImports = <T = unknown>(c: GraphQLClient, ref: string) =>
  readList<T>(c, AGENT_IMPORTS_PAGE_QUERY, refVars(ref), (d) => d?.agent?.importsPage, (r) => (r as { importedAgentId: string }).importedAgentId);

/** The number of shares without a row; null when the memory could not be read. */
export async function readMemorySharesTotal(client: GraphQLClient, ref: string): Promise<number | null> {
  const data = await client.request<{ memory: { sharesPage: { total: number } } | null }>(MEMORY_SHARES_COUNT_QUERY, { ref });
  return data?.memory?.sharesPage?.total ?? null;
}
