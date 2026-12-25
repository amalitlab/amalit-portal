import { t } from '$lib/i18n/t';
import { IMPERSONATION_READ_ONLY_CODE } from '$lib/impersonation-read-only';

/**
 * portal#3306 (hadron-server#1077; hrn:node:hadronmemory.com:specs:cor:agt:020:02) — what the worker
 * page's rename actions return to it. `key` is the worker the ROUTE named, so a result shows only
 * on the page it was written for (the pointer form's rule, #1246).
 */
export interface WorkerHistoryCounts { sessions: number; chatMessages: number; workRecords: number }

export interface RenameRefusal {
  code: string | null;
  message: string;
  /** The call may or may not have written: the page says so and never retries. */
  outcomeUnknown: boolean;
}

/** The answer to "what will this rename touch?": the three numbers, or `counts: null` when they could not be read. */
export interface RenamePreviewResult { key: string; name: string; counts: WorkerHistoryCounts | null; refusal?: RenameRefusal }
export type RenameResult =
  | { key: string; ok: true; name: string; refusal?: undefined }
  | { key: string; ok?: undefined; refusal: RenameRefusal };

/** A refusal about the typed name itself (taken, reserved, confusable, blank): the only kind that makes the field invalid. */
export function isNameRefusal(refusal: RenameRefusal | null | undefined): boolean {
  return !!refusal?.code && refusal.code.startsWith('WORKER_NAME_');
}

/** The server's refusals for this call, in plain words. Anything else is outcome-unknown. */
export function renameWorkerRefusal(code: string | null, definite = false): RenameRefusal & { status: number } {
  const known = (status: number, id: string, text: string) => ({ code, status, outcomeUnknown: false, message: t(`worker.rename.error.${id}`, text) });
  switch (code) {
    case 'FORBIDDEN':
      // Neutral on purpose: an App key, a run, an impersonation or an uninstructed worker meets this too.
      return known(403, 'forbidden', 'You can’t rename this worker from this sign-in.');
    case 'WORKER_NAME_REQUIRED':
      return known(400, 'required', 'A worker needs a name. Type the new name.');
    case 'WORKER_NAME_TAKEN':
      return known(409, 'taken', 'That name is already taken in this App. Worker names are reserved permanently, including for retired workers. Pick another.');
    case 'WORKER_NAME_CONFUSABLE':
      return known(409, 'confusable', 'That name looks too much like another worker’s name in this App. Pick another.');
    case 'WORKER_NAME_RESERVED':
      return known(400, 'reserved', 'That name is reserved because it would mention everyone. Pick another.');
    case 'WORKER_NAME_RESERVED_TEAM_PREFIX':
      return known(400, 'reserved-team-prefix', 'That name is reserved because it starts like a team’s name. Pick another.');
    case IMPERSONATION_READ_ONLY_CODE:
      return known(403, 'impersonating', 'You’re viewing as another user, and that can’t make changes. Stop viewing as them to rename this worker.');
    case 'WORKER_RETIRED':
      return known(409, 'retired', 'This worker is retired and can’t be renamed.');
    case 'WORKER_NOT_FOUND':
      return known(404, 'not-found', 'This worker could not be found. Reload the page.');
    default:
      // A refusal the server gave before it wrote anything (UNAUTHENTICATED, BAD_USER_INPUT, an unlisted code
      // of a refusing kind) is definite: say so, never "we couldn't tell whether this worked".
      if (definite) return known(400, 'refused', 'This worker wasn’t renamed.');
      return {
        code,
        status: 502,
        outcomeUnknown: true,
        message: t('worker.rename.error.unknown', 'We couldn’t tell whether this worked. Reload the page to see this worker’s current name before you try again.'),
      };
  }
}
