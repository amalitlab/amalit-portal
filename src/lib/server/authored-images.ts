/**
 * The one server-side read of a memory's switch for authored remote images (portal#3727, slice 2 of #3723; amalit-server#9155).
 *
 * Fails closed and never throws: anything that is not a well-formed answer (the request failed, a server that does not know the
 * field, a memory the caller cannot see, an answer of the wrong shape) is `null`, and every renderer reads `null` as "show the text
 * written". A failed request is logged, not swallowed: a page that shows text where the owner turned images on should leave a trace,
 * and a read that cannot be told apart from "off" must not be reported as a missing memory (the shape is a sentinel the page keeps,
 * never an error status: hrn:node:hadronmemory.com:hadron-portal:review:no-silent-loader-catch).
 */
import type { GraphQLClient } from 'graphql-request';
import { readAuthoredImageSetting, type AuthoredImageSetting } from '$lib/markdown/authored-images';
import { MEMORY_AUTHORED_IMAGES_QUERY } from './queries';

export async function loadAuthoredImageSetting(
  client: Pick<GraphQLClient, 'request'>,
  memoryRef: string | null | undefined,
): Promise<AuthoredImageSetting | null> {
  if (!memoryRef) return null;
  try {
    const data = await client.request<{ memory: { authoredRemoteImages?: unknown } | null } | null>(MEMORY_AUTHORED_IMAGES_QUERY, { ref: memoryRef });
    return readAuthoredImageSetting(data?.memory?.authoredRemoteImages);
  } catch (e) {
    console.warn('[authored images] the memory switch could not be read; images are shown as text:', e);
    return null;
  }
}
