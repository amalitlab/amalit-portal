import { t } from '$lib/i18n/t';
import { extractGqlErrorCode } from '$lib/gql-error';

/**
 * portal#3551 — an impersonated session is read-only (hrn:node:hadronmemory.com:specs:cor:acl:100:02), and the server
 * says so with this code. It is spelled HERE and nowhere else in production code: the spec calls the code tunable, so a
 * rename is one edit. Other modules ask `isImpersonationReadOnly`.
 */
export const IMPERSONATION_READ_ONLY_CODE = 'IMPERSONATION_READ_ONLY';

/**
 * What a refused act tells the person when it has no copy of its own: it is a refusal, not a fault. (App-key, worker-rename
 * and agent-tools refusals keep their own, more specific words; they key on the same code.) It names no key, role or admin, and offers no retry
 * and no second act, because the session cannot succeed at either. Client-safe, through `t()`.
 */
export const impersonationReadOnlySentence = () =>
  t('impersonation.read-only', 'You are viewing as another user, and this session is read-only. Nothing was changed.');

/** Whether a failed GraphQL call is the server's impersonation refusal. */
export const isImpersonationReadOnly = (e: unknown): boolean => extractGqlErrorCode(e) === IMPERSONATION_READ_ONLY_CODE;
