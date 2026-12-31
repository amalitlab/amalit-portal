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
    // A person's URN is whatever the server sends (amalit-server#9745: `CommentActorRef.urn`, built from the handle it returns, null when it has
    // none). The portal does not compose one from the handle (portal#3775); the `Urn` chip shows when the server sends it, and a decider the
    // server sends none for shows by name alone.
    return { kind: 'ok', deciders: r.appQuestionDeciders ? r.appQuestionDeciders.deciders : null, viewerManages: r.app?.viewerManages === true };
  } catch (e) {
    console.warn(`app question deciders read for ${appRef} failed`, e instanceof Error ? e.message : e);
    return { kind: 'failed' };
  }
}
