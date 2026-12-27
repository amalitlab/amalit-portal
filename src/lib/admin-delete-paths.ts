/**
 * portal#3690 — where a plain (no-JavaScript) form post lands after an admin deleted another account: a static page that
 * reads nothing and names no one. Kept apart from the route module, which may export only SvelteKit's own names.
 * It is not under /app/user/ because that segment is a profile reference, and a handle could be `deleted`.
 */
export const ADMIN_DELETE_DONE_PATH = '/app/user-deleted';
