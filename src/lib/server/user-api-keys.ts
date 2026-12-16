import { gqlClient } from '$lib/server/api';
import { MY_USER_API_KEYS_QUERY } from '$lib/server/queries';
import { readAllCursorPages, type CursorPageEnvelope } from '$lib/server/paged';
import type { UserApiKey } from '$lib/types';

/**
 * Every own UserApiKey of one view (portal#1615: every page followed; one
 * refused page rejects the whole read; portal#3338: continued by nextCursor, never an offset). The api-keys page loader and its list
 * re-read endpoint (#1653) both read through here, so the two cannot drift.
 */
export function readUserApiKeys(token: string, includeHidden: boolean): Promise<UserApiKey[]> {
  const client = gqlClient(token);
  return readAllCursorPages((limit, after) =>
    client
      .request<{ myUserApiKeysPage: CursorPageEnvelope<UserApiKey> }>(MY_USER_API_KEYS_QUERY, { includeHidden, limit, after: after ?? undefined })
      .then((r) => r.myUserApiKeysPage),
  );
}
