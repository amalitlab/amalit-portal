import { t } from '$lib/i18n/t';

/** amalit-portal#3041: a worker's lifecycle, as the server words it (AgentLifecycle). */
export type Lifecycle = 'LONG_LIVED' | 'SHORT_LIVED';

const isLifecycle = (v: unknown): v is Lifecycle => v === 'LONG_LIVED' || v === 'SHORT_LIVED';

export const lifecycleLabel = (l: Lifecycle): string =>
  l === 'LONG_LIVED' ? t('worker.lifecycle.long', 'Long-lived') : t('worker.lifecycle.short', 'Short-lived');

/** What a lifecycle means for the worker's process, in the server's own terms (Agent.lifecycle). */
export const lifecycleMeaning = (l: Lifecycle): string =>
  l === 'LONG_LIVED'
    ? t('worker.lifecycle.long.meaning', 'Its process should always run.')
    : t('worker.lifecycle.short.meaning', 'Its process runs only while it has a pending or started task.');

export type LifecycleState = { override: Lifecycle | null; agent: Lifecycle | null };

/**
 * `Worker.lifecycleOverride` is null both when the worker follows its Agent and when the caller may see only the worker's
 * profile (a working-state field, hadron-server#1149), so it cannot tell them apart. `leaveAlone` is the same working state
 * and is null only when withheld (false is "not marked"): while it is null nothing is shown. An Agent that does not resolve
 * leaves its lifecycle unknown rather than guessed.
 */
export function lifecycleStateOf(worker: {
  leaveAlone?: boolean | null;
  lifecycleOverride?: string | null;
  agent?: { lifecycle?: string | null } | null;
}): LifecycleState | null {
  if (worker.leaveAlone == null) return null;
  return {
    override: isLifecycle(worker.lifecycleOverride) ? worker.lifecycleOverride : null,
    agent: isLifecycle(worker.agent?.lifecycle) ? worker.agent!.lifecycle as Lifecycle : null,
  };
}
