/**
 * portal#3417: what the Apps tab says about one install of this Agent.
 *
 * The state is the server's answer to `App.agentInstallation(agentRef:)` and nothing finer: the portal never works out
 * a reason from a subscription, a grant or `appAgents`, and never turns a coarse value or a null into a more specific one
 * (hrn:node:hadronmemory.com:specs:cor:dmo:050:01, :07, :08).
 */

/** The reasons the server's `AgentInstallationUnusableReason` enum holds. A value outside it reads "not usable", without the code. */
export const KNOWN_UNUSABLE_REASONS = [
  'APP_UNINSTALLED',
  'LICENSE_UNAVAILABLE',
  'OWNER_NOT_ELIGIBLE',
  'LICENSE_MISSING',
  'LICENSE_REVOKED',
  'LICENSE_EXPIRED',
  'LICENSE_NOT_YET_ACTIVE',
] as const;

export type UnusableReason = (typeof KNOWN_UNUSABLE_REASONS)[number];

export type InstallState =
  | { kind: 'usable' }
  /** `reason` is null when the server gave none, or one this build does not know. */
  | { kind: 'unusable'; reason: UnusableReason | null }
  /** The server answered null: the state is not shown to this viewer. Neither usable nor unusable, and no reason. */
  | { kind: 'hidden' }
  /** No answer: the read failed, or the server lacks the field. Never read as usable. */
  | { kind: 'unchecked' };

export interface InstallAnswer {
  usable: boolean;
  reason: string | null;
}

const isKnown = (reason: string): reason is UnusableReason => (KNOWN_UNUSABLE_REASONS as readonly string[]).includes(reason);

/** One App's `agentInstallation`: an answer, or null (the server's "not shown to you"). A shape this cannot read is unchecked. */
export function classifyInstall(answer: InstallAnswer | null): InstallState {
  if (answer === null) return { kind: 'hidden' };
  if (typeof answer !== 'object' || typeof answer.usable !== 'boolean') return { kind: 'unchecked' };
  const reason = typeof answer.reason === 'string' && answer.reason !== '' ? answer.reason : null;
  if (answer.usable) return reason === null ? { kind: 'usable' } : { kind: 'unchecked' };
  return { kind: 'unusable', reason: reason !== null && isKnown(reason) ? reason : null };
}
