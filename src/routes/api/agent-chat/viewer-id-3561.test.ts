import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CHAT_HISTORY_QUERY, CHAT_SENT_BY_APP_NAME_QUERY } from '$lib/server/queries';

/**
 * portal#3561: `/resume` and `/older` hand `loadAgentChatPage` the session's user id, which decides the caption on a
 * message an App sent ("for you" / "for someone"). The id must come from `locals.user`, never from the request body,
 * and a missing session user must read as "not you". Each case below goes red if a route passes the wrong id.
 */

const mockRequest = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request: mockRequest }) }));

const PERSON = 'user-person';
const OTHER = 'user-other';

/** History with one message an App sent for `PERSON`; the App's name reads fine. */
function answerWithMark() {
  mockRequest.mockImplementation(async (doc: string) => {
    if (doc === CHAT_HISTORY_QUERY) {
      return {
        chatHistory: [
          {
            role: 'user',
            content: 'hello',
            seq: 7,
            createdAt: '2026-12-21T00:00:00.000Z',
            sentByApp: { appId: 'app-1', forUserId: PERSON },
          },
        ],
      };
    }
    if (doc === CHAT_SENT_BY_APP_NAME_QUERY) return { app: { name: 'Helper' } };
    return { myChats: [{ loc: 'c' }] };
  });
}

type Route = 'resume' | 'older';

async function call(route: Route, userId: string | undefined, bodyExtra: Record<string, unknown> = {}) {
  const { POST } =
    route === 'resume' ? await import('./resume/+server') : await import('./older/+server');
  const body = route === 'resume' ? { agentId: 'a', chatId: 'c' } : { chatId: 'c', beforeSeq: 9 };
  const res = await POST({
    request: { json: async () => ({ ...body, ...bodyExtra }) },
    locals: { token: 't', ...(userId === undefined ? {} : { user: { id: userId } }) },
    url: new URL('http://localhost/test'),
  } as never);
  expect(res.status).toBe(200);
  return (JSON.parse(await res.text()) as { messages: { sentByApp?: unknown }[] }).messages[0].sentByApp;
}

beforeEach(() => {
  mockRequest.mockReset();
  answerWithMark();
});

describe.each(['resume', 'older'] as const)('POST /api/agent-chat/%s names the viewer from the session', (route) => {
  it('says "for you" when the session user is the person', async () => {
    expect(await call(route, PERSON)).toEqual({ appName: 'Helper', forYou: true });
  });

  it('says "for someone" when the session user is another', async () => {
    expect(await call(route, OTHER)).toEqual({ appName: 'Helper', forYou: false });
  });

  it('ignores a user id in the body: the person in the body does not become the viewer', async () => {
    expect(await call(route, OTHER, { userId: PERSON, viewerId: PERSON, forUserId: PERSON })).toEqual({
      appName: 'Helper',
      forYou: false,
    });
  });

  it('ignores a different id in the body when the session user is the person', async () => {
    expect(await call(route, PERSON, { userId: OTHER, viewerId: OTHER })).toEqual({ appName: 'Helper', forYou: true });
  });

  it('reads as "for someone" with no session user', async () => {
    expect(await call(route, undefined, { userId: PERSON })).toEqual({ appName: 'Helper', forYou: false });
  });
});
