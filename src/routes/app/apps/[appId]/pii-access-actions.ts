/**
 * portal#3335: the two writes of the personal-data access section. Each replaces everything the server holds
 * (the list; the set of reviewers), so each is its own action: the server has two writes and the screen two forms.
 * Managers act as themselves; the server decides, and a refusal comes back as plain words for the block that ran.
 */
import { fail } from '@sveltejs/kit';
import { gqlClient } from '$lib/server/api';
import { saveList, saveReviewers, type WriteResult } from '$lib/server/pii-access';

interface Event {
  request: Request;
  params: { appId: string };
  locals: { token?: string | null };
}

const answer = (block: 'list' | 'reviewers', r: WriteResult) =>
  r.ok ? { piiAccess: { block, ...r } } : fail(r.code === 'APP_NOT_FOUND' ? 404 : 400, { piiAccess: { block, ...r } });

export async function setPiiAccessList({ request, params, locals }: Event) {
  return answer('list', await saveList(gqlClient(locals.token), params.appId, await request.formData()));
}

export async function setSecurityReviewers({ request, params, locals }: Event) {
  return answer('reviewers', await saveReviewers(gqlClient(locals.token), params.appId, await request.formData()));
}
