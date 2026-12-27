/**
 * The `teamMetrics` answer as the server returns it (hadron-server#4848,
 * `hrn:node:hadronmemory.com:specs:cor:agt:150`, Proposed). The field is on hadron-server main: server PR #4848
 * merged as `8bc5e0cc`, and the committed schema snapshot is exported from `origin/main` (see its first line).
 * The portal computes nothing from it: every figure on
 * the page is a field here (portal#1856).
 */
/** One id of a count with its name, from the same call (hadron-server#5029); `name` is null when none is readable to this reader. */
export type MetricsNamedId = { id: string; name: string | null };
/** `named` is `ids` in the same order, one entry each; the figure is still `total`. */
export type MetricsCount = { total: number; ids: string[]; truncated: boolean; named: MetricsNamedId[] };
export type MetricsProject = { handle: string; noProject: boolean; taskId: string | null; title: string | null };
export type MetricsParty = { id: string; kind: string; name: string | null; urn: string | null };
export type MetricsOwnerGroup = {
  owner: MetricsParty | null;
  tasks: MetricsCount;
  projectsTruncated: boolean;
  byProject: { project: MetricsProject; tasks: MetricsCount }[];
};
export type MetricsStartedOwned = { all: MetricsCount; ownersTruncated: boolean; byOwner: MetricsOwnerGroup[] };
/** A task in a blocker entry (hadron-server#6662): `name` is null when not readable, so the handle is shown; `assignee` may be null. */
export type MetricsTaskRef = { id: string; handle: string; name: string | null; assignee: MetricsParty | null };
/** One open blocker of one blocked task. `total` counts these pairs, never tasks; `entries` holds at most 200 and `truncated` says when there were more. */
export type MetricsBlockers = { total: number; truncated: boolean; entries: { blocked: MetricsTaskRef; blocker: MetricsTaskRef }[] };
export type MetricsProjects = {
  truncated: boolean;
  items: {
    project: MetricsProject;
    children: { status: string; tasks: MetricsCount }[];
    /** Never null: `total` 0 means no blockers. Present only when `projects` is. */
    blockers: MetricsBlockers;
    /** Null means no counted event, never "not visible". It leaves out edits, warnings, alarms and the project task's own events. */
    lastActivityAt: string | null;
  }[];
};
/** Pending projects with open assigned work. `ageSeconds` is the server's, as of `asOf`. */
export type MetricsProjectsNotStarted = {
  total: number;
  truncated: boolean;
  items: { project: MetricsProject; createdAt: string; ageSeconds: number }[];
};
export type MetricsWorkers = { active: MetricsCount; idle: MetricsCount; overdue: MetricsCount; inop: MetricsCount };
export type MetricsFlow = { completed: MetricsCount; started: MetricsCount };
export type TeamMetrics = {
  appId: string;
  asOf: string;
  window: { since: string; until: string };
  /** null for a reader who may see the roster but not the App's tasks (hrn:node:hadronmemory.com:specs:cor:agt:050:21). */
  startedOwned: MetricsStartedOwned | null;
  projects: MetricsProjects | null;
  /** null for a reader who may not read the App's tasks: not visible. No items means none. */
  projectsNotStarted: MetricsProjectsNotStarted | null;
  flow: MetricsFlow | null;
  workers: MetricsWorkers;
};

/**
 * `hidden` is the server's one APP_NOT_FOUND answer (no standing, outsider, missing App: never
 * told apart); `invalid` is its BAD_USER_INPUT for a bad window; `failed` is anything else.
 */
export type TeamMetricsView =
  | { kind: 'ok'; metrics: TeamMetrics }
  | { kind: 'hidden' }
  | { kind: 'invalid'; metrics: TeamMetrics | null }
  | { kind: 'failed' };
