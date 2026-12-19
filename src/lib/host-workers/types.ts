/** portal#3323 — the server's host-by-worker view (hadron-server#6367), as the portal reads it. */
export type PlacedHost = {
  hostId: string;
  label: string;
  workdir: string;
  family: string;
  live: boolean;
  refreshedAt: string | null;
  lostAt: string | null;
};
export type RegisteredHost = {
  hostId: string;
  label: string;
  family: string;
  live: boolean;
  refreshedAt: string;
  lostAt: string | null;
};
export type HostWorkerRow = {
  workerId: string;
  /** Nullable by contract (hadron-server#7227): a null renders no chip, never an empty one. */
  workerUrn: string | null;
  workerName: string;
  placedHosts: PlacedHost[];
  placedHostsTotal: number;
  placedHostsTruncated: boolean;
  registeredOnly: RegisteredHost[];
  registeredOnlyTotal: number;
  registeredOnlyTruncated: boolean;
};
export type HostWorkerPage = { items: HostWorkerRow[]; total: number; hasMore: boolean };

/** A refusal is the same for a missing App and one the reader cannot see, so it carries nothing that says which. */
export type HostWorkersRead = { kind: 'ok'; page: HostWorkerPage } | { kind: 'refused' } | { kind: 'failed' };
