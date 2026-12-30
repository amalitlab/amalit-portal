import { captureNodeAdvice } from './node-advice';
import { noteSuspended } from './suspended-request';
import { GraphQLClient } from 'graphql-request';
import { env } from '$env/dynamic/private';

/** The hadron-server origin the portal's server side talks to. */
export function serverBaseUrl(): string {
  return env.LOCAL_SERVER_URL ?? 'http://localhost:4000';
}

export function gqlClient(token?: string | null, signal?: AbortSignal): GraphQLClient {
  const url = `${serverBaseUrl()}/graphql`;
  return new GraphQLClient(url, {
    // #1647: fetch's default 'follow' re-sends method and body on 307/308, delivering a mutation twice.
    redirect: 'error',
    ...(signal ? { signal } : {}),
    // portal#3755: both read the response before graphql-request drops it; neither can change the outcome.
    responseMiddleware: (response) => {
      captureNodeAdvice(response);
      noteSuspended(response);
    },
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
}
