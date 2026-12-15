/**
 * portal#2994 on hadron-server#6226 (Holger, QED B and QEE B): a new chat is greeted by the server-owned turn
 * (`runChatTurn` with no user message), and a turn carries the AI config the user picked.
 *
 * Same harness as ./server-turn-2994.test.ts: only the GraphQL client is faked, and any provider SDK call fails the pin.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { __resetRateLimit } from '$lib/server/rate-limit';
import { asTesterManager } from '$lib/test/tester-manage';

const sdkCalls: string[] = [];
vi.mock('ai', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('ai');
  return {
    ...actual,
    generateText: (..._a: unknown[]) => { sdkCalls.push('generateText'); throw new Error('provider SDK called'); },
    streamText: (..._a: unknown[]) => { sdkCalls.push('streamText'); throw new Error('provider SDK called'); },
  };
});
vi.mock('$lib/server/llm/agentChatLlm.js', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('$lib/server/llm/agentChatLlm.js');
  return {
    ...actual,
    callAgentChatLlm: (..._a: unknown[]) => { sdkCalls.push('callAgentChatLlm'); throw new Error('provider SDK called'); },
    createLanguageModel: (..._a: unknown[]) => { sdkCalls.push('createLanguageModel'); throw new Error('provider SDK called'); },
  };
});

type Call = { op: string; vars: Record<string, unknown> };
const calls: Call[] = [];
let handlers: Record<string, (vars: Record<string, unknown>) => unknown> = {};

/** The operation a request runs: the first field selected in its body. */
function opOf(query: string): string {
  const body = query.slice(query.indexOf('{') + 1);
  return /([A-Za-z_][A-Za-z0-9_]*)/.exec(body)?.[1] ?? '?';
}
const raw = vi.fn(async (query: string, vars: Record<string, unknown> = {}) => {
  const op = opOf(query);
  calls.push({ op, vars });
  const h = handlers[op];
  if (!h) throw new Error(`unexpected operation ${op}`);
  return h(vars);
});
vi.mock('$lib/server/api', () => ({
  gqlClient: () => ({ request: (q: string, v?: unknown) => asTesterManager(raw as never, { visibleAgentIds: ['a'] })(q, v) }),
}));

const ops = () => calls.map((c) => c.op);
const DECRYPTING = ['resolveAIConfig', 'agentAIConfig', 'sendChatMessage', 'processChatResponse', 'saveChatSummary'];

function gqlRefusal(code: string, extensions: Record<string, unknown> = {}) {
  return Object.assign(new Error('refused sentinel-server-prose'), {
    response: { errors: [{ message: 'refused sentinel-server-prose', extensions: { code, ...extensions } }] },
  });
}
const response = (over: Record<string, unknown> = {}) => ({
  displayMessage: 'Hello from the server',
  stageTransitioned: false,
  newStageName: null,
  conversationHandoff: null,
  chatEnded: false,
  onTrack: true,
  offTrackReason: null,
  conversationCompleted: null,
  detourReturned: false,
  rejectedNextStage: null,
  routingSkipped: false,
  ...over,
});
const applied = (over: Record<string, unknown> = {}) => ({
  runChatTurn: { turnId: 'turn-1', state: 'APPLIED', replayed: false, errorCode: null, assistantMessageId: 'msg-1', response: response(), ...over },
});
const startChat = () => ({
  startChat: { chatId: 'chat-1', systemMessage: 'sys', tools: null, conversationName: 'welcome', stageName: 'hello' },
});

const post = (path: string, body: unknown) =>
  new Request(`http://localhost/api/agent-chat/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

async function turnRoute(body: Record<string, unknown>) {
  const { POST } = await import('./turn/+server');
  const res = await POST({ request: post('turn', body), locals: { token: 't' } } as never);
  return { res, body: JSON.parse(await res.text()) as Record<string, unknown> };
}
const TURN = { agentId: 'a', chatId: 'chat-1', userMessage: 'hi', appId: 'app-1', clientKey: 'key-1' };

beforeEach(() => {
  calls.length = 0;
  sdkCalls.length = 0;
  handlers = {};
  raw.mockClear();
  __resetRateLimit();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
});


async function startRoute(body: Record<string, unknown> = {}) {
  handlers.startChat = () => startChat();
  const { POST } = await import('./start/+server');
  const res = await POST({ request: post('start', { agentId: 'a', appId: 'app-1', ...body }), locals: { token: 't' } } as never);
  return { res, body: JSON.parse(await res.text()) as Record<string, unknown> };
}
const turnCalls = () => calls.filter((c) => c.op === 'runChatTurn');

describe('start route: the server greets the new chat', () => {
  it('runs one welcome turn (no user message, a fresh key) after startChat and returns its reply and routing', async () => {
    handlers.runChatTurn = () => applied({ response: response({ stageTransitioned: true, newStageName: 'next', conversationHandoff: 'onboarding', conversationCompleted: 'welcome' }) });
    const { res, body } = await startRoute();
    expect(res.status).toBe(200);
    expect(ops()).toEqual(['startChat', 'runChatTurn']);
    const vars = turnCalls()[0].vars;
    expect(vars.chatId).toBe('chat-1');
    expect(vars.userMessage).toBeNull();
    expect(typeof vars.clientKey).toBe('string');
    expect(body).toMatchObject({
      welcomeMessage: 'Hello from the server',
      welcomeError: null,
      welcomePartial: false,
      stageName: 'next',
      conversationName: 'onboarding',
      stageTransitioned: true,
      conversationCompleted: 'welcome',
    });
    expect(sdkCalls).toEqual([]);
  });

  it.each([
    ['FAILED', 'LLM_CALL_FAILED', /returned no greeting/],
    ['FAILED', 'INVALID_MODEL_RESPONSE', /returned no greeting/],
    ['UNKNOWN', 'LLM_OUTCOME_UNKNOWN', /may still post a greeting/],
    ['RUNNING', null, /may still post a greeting/],
    ['FAILED', 'QUOTA_EXCEEDED', /allowance for today/],
  ])('a welcome returned %s %s keeps the chat and never says a message of the user was saved', async (state, errorCode, copy) => {
    handlers.runChatTurn = () => applied({ state, errorCode, assistantMessageId: null, response: null });
    const { res, body } = await startRoute();
    expect(res.status).toBe(200);
    expect(body).toMatchObject({ chatId: 'chat-1', welcomeMessage: null, welcomePartial: false, welcomeBlocked: false });
    expect(body.welcomeError).toMatch(copy);
    expect(body.welcomeError).not.toMatch(/Your message/);
    expect(turnCalls()).toHaveLength(1);
  });

  it('a welcome whose reply was saved but whose routing was refused is partial, so the page reloads it', async () => {
    handlers.runChatTurn = () => applied({ state: 'FAILED', errorCode: 'EDGE_CONDITION_FAILED', assistantMessageId: 'msg-1', response: null });
    const { body } = await startRoute();
    expect(body.welcomePartial).toBe(true);
    expect(body.welcomeError).toMatch(/greeting was saved/);
  });

  it.each(['AUTHORING_ATTESTATION_MISSING', 'AUTHOR_TASK_BROKEN', 'EDGE_CONDITION_FAILED'])(
    'a saved greeting refused with %s never says the user sent a message',
    async (errorCode) => {
      handlers.runChatTurn = () => applied({ state: 'FAILED', errorCode, assistantMessageId: 'msg-1', response: null });
      const { body } = await startRoute();
      expect(body.welcomePartial).toBe(true);
      expect(body.welcomeError).toMatch(/greeting was saved/);
      expect(body.welcomeError).not.toMatch(/Your message|send it again/);
    },
  );

  it('a chat the server cannot run says so and is marked blocked', async () => {
    handlers.runChatTurn = () => { throw gqlRefusal('NoAiConfigAvailableError'); };
    const { res, body } = await startRoute();
    expect(res.status).toBe(200);
    expect(body).toMatchObject({ chatId: 'chat-1', welcomeBlocked: true, welcomeMessage: null });
    expect(body.welcomeError).toMatch(/This chat can't run/);
    expect(JSON.stringify(body)).not.toContain('sentinel-server-prose');
  });
});

describe('turn route: the picked AI config goes with the turn', () => {
  it.each(['cfg-2', 'default'])('sends aiConfigChoice %s', async (aiConfigChoice) => {
    handlers.runChatTurn = () => applied();
    const { res } = await turnRoute({ ...TURN, aiConfigChoice });
    expect(res.status).toBe(200);
    expect(turnCalls()[0].vars).toEqual({ chatId: 'chat-1', userMessage: 'hi', clientKey: 'key-1', aiConfigChoice });
  });

  it('a malformed choice is refused 400 before anything is sent', async () => {
    handlers.runChatTurn = () => applied();
    const { res } = await turnRoute({ ...TURN, aiConfigChoice: { id: 'cfg-2' } });
    expect(res.status).toBe(400);
    expect(calls).toEqual([]);
  });

  it('a choice the server refuses wrote nothing: 409 with its own copy and no partialTurn', async () => {
    handlers.runChatTurn = () => { throw gqlRefusal('AiServiceConfigNotFoundError'); };
    const { res, body } = await turnRoute({ ...TURN, aiConfigChoice: 'gone' });
    expect(res.status).toBe(409);
    expect(body.code).toBe('configChoiceUnavailable');
    expect(body.partialTurn).toBeUndefined();
  });
});

describe('tester: the welcome turn runs first again', () => {
  const tester = (route: string, body: Record<string, unknown>) =>
    import(`./${route}/+server.ts`).then(async ({ POST }) => {
      const res = await POST({ request: post(route, { agentId: 'a', appId: 'app-1', ...body }), locals: { token: 't', user: { id: 'u' } } } as never);
      return { res, body: JSON.parse(await res.text()) };
    });

  it('test-run: a stage the welcome moved to carries into the route trace', async () => {
    handlers.startChat = () => startChat();
    handlers.runChatTurn = (vars) =>
      applied({ response: response(vars.userMessage === null ? { newStageName: 'after-welcome', stageTransitioned: true } : {}) });
    const { res, body } = await tester('test-run', { message: 'hi' });
    expect(res.status).toBe(200);
    expect(turnCalls().map((c) => c.vars.userMessage)).toEqual([null, 'hi']);
    expect(new Set(turnCalls().map((c) => c.vars.clientKey)).size).toBe(2);
    expect(body.routeTrace).toMatchObject({ conversationLoc: 'welcome', stageLoc: 'after-welcome' });
  });

  it('test-run: a welcome that ends the chat sends no message, judges nothing and says why', async () => {
    handlers.startChat = () => startChat();
    handlers.runChatTurn = () => applied({ response: response({ chatEnded: true }) });
    const { res, body } = await tester('test-run', { message: 'hi', assertion: { mode: 'llm-judge', criterion: 'c', threshold: 0.5 } });
    expect(turnCalls().map((c) => c.vars.userMessage)).toEqual([null]);
    expect(ops()).not.toContain('judgeChatReply');
    expect(res.status).toBe(409);
    expect(body.error).toBe('Chat ended during the welcome turn before your message was sent.');
  });

  it('persona: a welcome that ends the chat sends no scripted message', async () => {
    handlers.startChat = () => startChat();
    handlers.runChatTurn = () => applied({ response: response({ chatEnded: true }) });
    const { res, body } = await tester('test-persona', { personaName: 'p', openingMessage: 'hi', followUpMessages: [], expectedConversations: [] });
    expect(res.status).toBe(200);
    expect(turnCalls().map((c) => c.vars.userMessage)).toEqual([null]);
    expect(body.turns).toEqual([expect.objectContaining({ step: 0, role: 'assistant', message: 'Hello from the server' })]);
  });
});

// portal#2994 delta B (hrn:node:hadronmemory.com:specs:cor:cht:020:01 step 1, QGN answer A, hadron-server#6395): the person's message got there first, so
// the server drops the late greeting and RETURNS FAILED / WELCOME_SUPERSEDED. That is no greeting, not a failure: no
// error copy, no retry (a replay of the key changes nothing), and the stored message is shown, never sent again.
describe('a welcome the person got ahead of (WELCOME_SUPERSEDED)', () => {
  const superseded = (over: Record<string, unknown> = {}) =>
    applied({ state: 'FAILED', errorCode: 'WELCOME_SUPERSEDED', assistantMessageId: null, response: null, ...over });

  it.each([false, true])('start: replayed=%s is no greeting and no error, flagged so the page reloads, and sends one welcome', async (replayed) => {
    handlers.runChatTurn = () => superseded({ replayed });
    const { res, body } = await startRoute();
    expect(res.status).toBe(200);
    expect(body).toMatchObject({
      chatId: 'chat-1',
      welcomeMessage: null,
      welcomeError: null,
      welcomePartial: false,
      welcomeBlocked: false,
      welcomeSuperseded: true,
    });
    expect(turnCalls()).toHaveLength(1);
    expect(ops()).toEqual(['startChat', 'runChatTurn']);
    expect(sdkCalls).toEqual([]);
  });

  it('start: an ordinary failed welcome is not flagged superseded', async () => {
    handlers.runChatTurn = () => applied({ state: 'FAILED', errorCode: 'LLM_CALL_FAILED', assistantMessageId: null, response: null });
    const { body } = await startRoute();
    expect(body.welcomeSuperseded).toBe(false);
  });

  const tester = (route: string, body: Record<string, unknown>) =>
    import(`./${route}/+server.ts`).then(async ({ POST }) => {
      const res = await POST({ request: post(route, { agentId: 'a', appId: 'app-1', ...body }), locals: { token: 't', user: { id: 'u' } } } as never);
      return { res, body: JSON.parse(await res.text()) };
    });

  it('test-run: stops with its own reason, sends no probe and judges nothing', async () => {
    handlers.startChat = () => startChat();
    handlers.runChatTurn = () => superseded();
    const { res, body } = await tester('test-run', { message: 'hi', assertion: { mode: 'llm-judge', criterion: 'c', threshold: 0.5 } });
    expect(turnCalls().map((c) => c.vars.userMessage)).toEqual([null]);
    expect(ops()).not.toContain('judgeChatReply');
    expect(res.status).toBe(409);
    expect(body.code).toBe('welcomeSuperseded');
    expect(body.error).toMatch(/message the test did not send/);
  });

  it('persona: sends no scripted message into a chat that already holds one', async () => {
    handlers.startChat = () => startChat();
    handlers.runChatTurn = () => superseded();
    const { res } = await tester('test-persona', { personaName: 'p', openingMessage: 'hi', followUpMessages: [], expectedConversations: [] });
    expect(turnCalls().map((c) => c.vars.userMessage)).toEqual([null]);
    expect(res.status).toBe(409);
  });
});
