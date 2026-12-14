/**
 * portal#3096: `NodeFilter.allNodeTypes` (hadron-server#5875) is newer than some servers a portal may talk to. Such a
 * server refuses the whole document at validation, before it reads anything, with graphql-js's own message. Only that
 * refusal means "no such field"; every other failure stays a failure.
 */
export function lacksAllNodeTypes(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const errors = (error as { response?: { errors?: unknown } }).response?.errors;
  return Array.isArray(errors) && errors.length > 0 && errors.every((e) =>
    e !== null && typeof e === 'object' && typeof e.message === 'string' &&
    e.message.startsWith('Field "allNodeTypes" is not defined by type "NodeFilter".') &&
    e.path == null && (e.extensions?.code === undefined || e.extensions.code === 'GRAPHQL_VALIDATION_FAILED'));
}
