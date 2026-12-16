import { error } from '@sveltejs/kit';
import { gqlClient } from '$lib/server/api';
import { loadRecordPage, loadSecurityReviewers } from '$lib/server/pii-access';
import type { PageServerLoad } from './$types';

/**
 * portal#3335: an App's personal-data access record, newest first. It is keyed by the App's id with its own loader,
 * so a link from anywhere can reach it. Whoever the server will not read it to gets the same not-found page as a
 * missing App; the server's gate is the authority, never this query's shape.
 */
const APP_NAME_QUERY = /* GraphQL */ `
  query PiiRecordApp($ref: ID!) {
    app(ref: $ref) { id name viewerManages }
  }
`;

export const load: PageServerLoad = async ({ params, locals }) => {
  const client = gqlClient(locals.token);
  const first = await loadRecordPage(client, params.appId, null);
  if (first.kind === 'not-found') throw error(404, 'Not found');
  if (first.kind === 'failed') throw error(503, 'The record could not be read. Try again in a moment.');
  const [app, reviewers] = await Promise.all([
    client.request<{ app: { id: string; name: string; viewerManages: boolean | null } | null }>(APP_NAME_QUERY, { ref: params.appId }).then((r) => r.app, () => null),
    loadSecurityReviewers(client, params.appId),
  ]);
  return {
    appId: params.appId,
    appName: app?.name ?? null,
    first: first.value,
    // Names for the reviewers a REVIEWERS_CHANGE row lists by id; a viewer who may not read the set sees ids only.
    reviewerNames: reviewers.kind === 'ok' ? Object.fromEntries(reviewers.value.map((r) => [r.userId, r.name])) : {},
  };
};
