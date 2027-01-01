export const fixtureActions = [
  ["schedule.create", "entryNode"], ["webhook.create", "entryNode"],
  ["bootprompt.source.edit", "sourceNode"], ["bootprompt.compile.approve", "compiledNode"],
].map(([name, parameter]) => ({ name, parameters: [{ name: parameter, type: "node-ref", refusesWildcard: true }] }));
import type { Grant } from "$lib/grants/types";
/**
 * Far enough ahead that the calendar never reaches it (portal#3802: the fixture's 2027-01-01 lapsed on the real clock and turned main
 * red). A test that wants an expired grant gives it its own past date.
 */
export const FIXTURE_GRANT_EXPIRES_AT = "2099-01-01T00:00:00Z";
export const fixtureGrant: Grant = {
  id: "grant-example",
  appId: "app-example",
  holderKind: "WORKER",
  holderId: "worker-example",
  action: "schedule.create",
  values: { entryNode: "node-example" },
  reason: "Run the daily documentation check",
  startsAt: null,
  expiresAt: FIXTURE_GRANT_EXPIRES_AT,
  maxUses: 10,
  useCount: 0,
  createdAt: "2026-11-12T10:00:00Z",
  activatedAt: null,
  revokedAt: null,
  holderDepartedAt: null,
  secretDeletedAt: null,
  allows: false,
};
export const grantsFixture = (signing = true) => ({
  actionDefinitions: fixtureActions,
  actionDefinitionsFailed: false,
  routeRef: "app-example",
  viewerId: "person-example",
  app: {
    id: "app-example",
    name: "Documentation team",
    urn: "hrn:app:example.test:team",
    viewerManages: true,
    organizationId: "org-example" as string | null,
  },
  signing,
  grants: { items: [fixtureGrant], total: 1 },
  holders: {
    "WORKER:worker-example": {
      id: "worker-example",
      name: "Documentation worker",
      urn: "hrn:worker:example.test:team:docs",
    },
  },
  nodes: {},
  choices: {
    failed: false,
    workers: [
      {
        id: "worker-example",
        name: "Documentation worker",
        urn: "hrn:worker:example.test:team:docs",
      },
    ],
    agents: [
      {
        id: "agent-example",
        name: "Documentation agent",
        urn: "hrn:agent:example.test:docs",
      },
    ],
  },
  memories: { kind: "ok" as const, value: [] },
  offset: 0,
  earlier: { items: [], total: 0 },
});
