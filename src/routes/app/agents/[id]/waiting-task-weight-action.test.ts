/**
 * portal#3301 (hadron-server#6500): the Agent page lets a manager set the waiting-task weight. The action sends
 * `updateAgent(ref, waitingTaskWeight)` and nothing else, refuses a value outside 0.1 to 1 (two decimals) before any
 * request, and shows the server's refusal as it comes back (the gate is the server's; the page derives none).
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { UPDATE_AGENT_MUTATION, AGENT_QUERY, UPDATE_AGENT_WAITING_TASK_WEIGHT_MUTATION } from '$lib/server/queries';

const mockRequest = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request: mockRequest }) }));
vi.mock('$lib/server/guards', () => ({ requireNonConsumer: vi.fn().mockResolvedValue(undefined) }));

beforeAll(async () => { await import('./+page.server'); }, 120_000);
beforeEach(() => {
  mockRequest.mockReset();
  mockRequest.mockResolvedValue({ updateAgent: { id: 'agent-1', waitingTaskWeight: 0.5 } });
});

type Act = (e: never) => Promise<unknown>;
async function run(value?: string) {
  const { actions } = await import('./+page.server');
  const fd = new FormData();
  if (value !== undefined) fd.set('waitingTaskWeight', value);
  return (actions as Record<string, Act>).updateWaitingTaskWeight(
    { request: { formData: async () => fd }, params: { id: 'agent-1' }, locals: { token: 'tok' } } as never,
  );
}
const gqlError = (code: string, message: string) => ({ response: { errors: [{ message, extensions: { code } }] } });
const writes = () => mockRequest.mock.calls.filter(([q]) => q === UPDATE_AGENT_WAITING_TASK_WEIGHT_MUTATION);
type Fail = { status: number; data: { waitingTaskWeightError: string; uncertain?: boolean } };

describe('Agent waiting-task weight action (portal#3301)', () => {
  it('a body that cannot be parsed answers 400 with the reason and sends nothing', async () => {
    const { actions } = await import('./+page.server');
    const result = (await (actions as Record<string, Act>).updateWaitingTaskWeight(
      { request: { formData: async () => { throw new TypeError('bad content type'); } }, params: { id: 'agent-1' }, locals: { token: 'tok' } } as never,
    )) as Fail;
    expect(result.status).toBe(400);
    expect(result.data.waitingTaskWeightError).toMatch(/from 0\.1 to 1/);
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it.each([['1', 1], ['0.5', 0.5], ['0.1', 0.1], [' 0.29 ', 0.29], ['1.00', 1]])('sends %j as the number %s, with exactly ref and waitingTaskWeight', async (value, n) => {
    const result = await run(value);
    expect(writes()).toHaveLength(1);
    expect(writes()[0][1]).toEqual({ ref: 'agent-1', waitingTaskWeight: n });
    expect(result).toEqual({ waitingTaskWeightSaved: n });
  });

  it.each([undefined, '', '0', '0.05', '0.07', '1.01', '2', '-1', '0.123', '1e0', 'abc'])('refuses %j before any request, with a reason', async (bad) => {
    const result = (await run(bad)) as Fail;
    expect(result.status).toBe(400);
    expect(result.data.waitingTaskWeightError).toMatch(/from 0\.1 to 1/);
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('shows the server BAD_USER_INPUT text as it comes back', async () => {
    mockRequest.mockRejectedValue(gqlError('BAD_USER_INPUT', 'waitingTaskWeight must be from 0.1 to 1.'));
    const result = (await run('0.5')) as Fail;
    expect(result.status).toBe(400);
    expect(result.data.waitingTaskWeightError).toBe('waitingTaskWeight must be from 0.1 to 1.');
  });

  it('a person who may not manage the Agent: the server refuses and the save shows it', async () => {
    mockRequest.mockRejectedValue(gqlError('FORBIDDEN', 'Forbidden'));
    const result = (await run('0.5')) as Fail;
    expect(result.status).toBe(403);
    expect(result.data.waitingTaskWeightError).toMatch(/owner or an organization admin/);
  });

  it('a transport failure may have committed: marked uncertain, never "Not saved"', async () => {
    mockRequest.mockRejectedValueOnce(new TypeError('fetch failed'));
    const result = (await run('0.5')) as Fail;
    expect(result.status).toBe(502);
    expect(result.data.uncertain).toBe(true);
    expect(result.data.waitingTaskWeightError).not.toMatch(/not saved|owner|admin/i);
  });

  it('the mutation carries only waitingTaskWeight; an unrelated settings save and the open-task limit never send it', async () => {
    expect(UPDATE_AGENT_WAITING_TASK_WEIGHT_MUTATION).toMatch(/\$waitingTaskWeight: Float!/);
    expect(UPDATE_AGENT_WAITING_TASK_WEIGHT_MUTATION).not.toContain('openTaskLimit');
    expect(UPDATE_AGENT_MUTATION).not.toContain('waitingTaskWeight');
    const { actions } = await import('./+page.server');
    const fd = new FormData();
    for (const [k, v] of Object.entries({ name: 'Agent', urnSlug: 'agent', visibility: 'PUBLIC', systemMemoryId: '' })) fd.set(k, v);
    mockRequest.mockResolvedValue({});
    await actions.update({ request: { formData: async () => fd }, params: { id: 'agent-1' }, locals: { token: 'tok' } } as never);
    expect(mockRequest.mock.calls.find(([q]) => q === UPDATE_AGENT_MUTATION)![1]).not.toHaveProperty('waitingTaskWeight');
  });

  it('the detail query reads the current weight', () => {
    expect(AGENT_QUERY).toContain('waitingTaskWeight');
  });
});
