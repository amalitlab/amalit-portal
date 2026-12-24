/**
 * The variables of a cast, and of the preview of that cast (portal#3308).
 *
 * ONE builder for both, on purpose. The server's `castWorkerPreview` takes the
 * cast's own team choice (`reportsTo` or `noTeam: true`) and refuses with
 * WORKER_TEAM_CHOICE_REQUIRED without it, so a preview built apart from the cast
 * could drift into always failing, and a failed preview shows no warning. Built
 * here, the two cannot differ.
 *
 * The cast sends no `instruction`: a person casting is not a held worker, so the
 * claim has nothing to carry (`ActInstructionInput` is for a worker's own act).
 * If the cast ever sends one, it is added to this builder, and both carry it.
 */

/**
 * hadron-portal#1149 — the ONE arm of the cast's reporting choice, with the
 * other key ABSENT. Typed with both keys because the generated operation types
 * mark every nullable variable required; at runtime exactly one key exists, and
 * a test pins that (the wire is presence-based, so `undefined`/`null`/`false`
 * for the unused arm would be a defect, not a spelling).
 */
export function castReportingArm(data: { reporting: string; reportsTo: string }): { reportsTo: string } | { noTeam: true } {
  // Fail closed: only an explicit 'none' may mint a permanent No team.
  if (data.reporting === 'head') return { reportsTo: data.reportsTo };
  if (data.reporting === 'none') return { noTeam: true };
  throw new Error('cast reporting choice missing');
}

export interface CastRequestData {
  agentId: string;
  name: string;
  reporting: string;
  reportsTo: string;
}

export function castRequestVariables(
  appId: string,
  data: CastRequestData,
): { appRef: string; agentRef: string; name: string; reportsTo: string; noTeam: boolean } {
  return {
    appRef: appId,
    agentRef: data.agentId,
    // #760: sent as-is. The schema guarantees a non-empty name.
    name: data.name,
    // hadron-portal#1149 — exactly ONE arm, the other ABSENT (not null, not
    // false): the server reads presence, and both keys is a CONFLICT even when
    // one is null. No team never forwards a head left in the form.
    // The generated request types mark both arms required (see castReportingArm), so the type says so;
    // at runtime exactly one key exists, and the tests pin it.
    ...(castReportingArm(data) as { reportsTo: string; noTeam: boolean }),
  };
}
