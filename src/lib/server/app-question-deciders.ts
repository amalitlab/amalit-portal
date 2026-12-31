/**
 * portal#3756 (amalit-server#9655): the App's one list of default question deciders. `deciders: null` is "the managers have not
 * chosen a list yet" (each log then keeps its own), which is not an empty list; a failed read is its own outcome.
 */
import type { GraphQLClient } from 'graphql-request';
import { APP_QUESTION_DECIDERS_QUERY } from '$lib/server/queries';

export type AppDecider = { id: string; handle: string | null; name: string | null; urn: string | null };
export type AppDecidersRead = { kind: 'ok'; deciders: AppDecider[] | null; viewerManages: boolean } | { kind: 'failed' };

export async function readAppQuestionDeciders(client: Pick<GraphQLClient, 'request'>, appRef: string): Promise<AppDecidersRead> {
  try {
    const r = await client.request<{ appQuestionDeciders: { deciders: AppDecider[] } | null; app: { viewerManages: boolean } | null }>(APP_QUESTION_DECIDERS_QUERY, { appRef, ref: appRef });
    // The server sends no URN for a person (a CommentActorRef); a user's is hrn:user:<handle>, and a handle-less user has none (#998).
    const withUrn = (d: AppDecider): AppDecider => ({ ...d, urn: d.urn ?? (d.handle ? `hrn:user:${d.handle}` : null) });
    return { kind: 'ok', deciders: r.appQuestionDeciders ? r.appQuestionDeciders.deciders.map(withUrn) : null, viewerManages: r.app?.viewerManages === true };
  } catch (e) {
    console.warn(`app question deciders read for ${appRef} failed`, e instanceof Error ? e.message : e);
    return { kind: 'failed' };
  }
}
