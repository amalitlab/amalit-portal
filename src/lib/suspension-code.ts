/**
 * portal#3746: the code the server answers every request of a suspended person with (amalit-server#9623, spec
 * `hrn:node:hadronmemory.com:specs:cor:urn:010:06` "Suspending a person"), together with HTTP 403.
 *
 * Alone in a module with no import, so the client components that only compare against it (the nav, the error
 * boundaries) do not pull `graphql-request` into the browser bundle.
 */
export const ACCOUNT_SUSPENDED = 'ACCOUNT_SUSPENDED';

/** The marker the server puts on the JSON 403 it answers a suspended person's fetch with (portal#3755). */
export const SUSPENDED_HEADER = 'x-account-suspended';
