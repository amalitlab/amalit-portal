/**
 * #3227: an Approve that fails without a recognised refusal may have been
 * recorded. The Boot prompt tab must say the outcome is unconfirmed and to
 * reload before retrying, and recognised refusals keep their own copy.
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const mockRequest = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request: mockRequest }) }));
vi.mock('$lib/server/guards', () => ({ requireNonConsumer: vi.fn().mockResolvedValue(undefined) }));

// Import once up front: module load may itself call the client, which would swallow a rejection set for the action.
let actions: typeof import('./+page.server').actions;
beforeAll(async () => { ({ actions } = await import('./+page.server')); });
beforeEach(() => { mockRequest.mockReset(); });

async function run() {
  const fd = new FormData();
  fd.set('nodeId', 'compiled-1');
  fd.set('revision', '5');
  return (await actions.approveBootPrompt({
    request: { formData: async () => fd },
    params: { id: 'agent-1' },
    locals: { token: 'tok' },
  } as never)) as { status?: number; data?: { form?: { message?: { type: string; text: string } } }; form?: { message?: { type: string; text: string } } };
}
const gqlError = (code: string) => ({ response: { errors: [{ message: 'x', extensions: { code } }] } });
const messageOf = (r: Awaited<ReturnType<typeof run>>) => (r.data?.form ?? r.form)?.message;

describe('approveBootPrompt on an unknown outcome (#3227)', () => {
  it.each([
    ['an unrecognised code', gqlError('INTERNAL_SERVER_ERROR')],
    ['a transport failure', new TypeError('fetch failed')],
  ])('%s says the outcome is unconfirmed and to reload', async (_n, err) => {
    mockRequest.mockRejectedValue(err);
    const r = await run();
    expect(r.status).toBe(500);
    expect(messageOf(r)).toEqual({ type: 'error', text: 'Couldn’t confirm the approval. Reload the page to check before trying again.' });
  });

  it('a recognised refusal keeps its copy', async () => {
    mockRequest.mockRejectedValue(gqlError('FORBIDDEN'));
    const r = await run();
    expect(r.status).toBe(403);
    expect(messageOf(r)?.text).toMatch(/permission to approve/);
  });
});
