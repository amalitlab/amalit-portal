/**
 * amalit-portal#3041 (amalit-server#7976, hadron-server#6211): set or clear a worker's own lifecycle. A person acts as themselves, so no
 * instruction is sent; a clear sends `lifecycle: null` explicitly (omitted is BAD_USER_INPUT on the server); the server's documented
 * refusals are shown as they come back.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SET_WORKER_LIFECYCLE_MUTATION } from '$lib/server/queries';

const mockRequest = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request: mockRequest }) }));

beforeEach(() => {
  mockRequest.mockReset();
  mockRequest.mockResolvedValue({ setWorkerLifecycle: { workerId: 'w1', lifecycle: 'SHORT_LIVED', lifecycleOverride: 'SHORT_LIVED', agentLifecycle: 'LONG_LIVED' } });
});

async function run(fields: Record<string, string>) {
  const { actions } = await import('./+page.server');
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return actions.setLifecycle({ request: { formData: async () => fd }, params: { id: 'w1' }, locals: { token: 'tok' } } as never);
}
const gqlError = (code: string, message: string) => ({ response: { errors: [{ message, extensions: { code } }] } });
const sent = () => mockRequest.mock.calls.filter(([q]) => q === SET_WORKER_LIFECYCLE_MUTATION);

describe('worker lifecycle action (portal#3041)', () => {
  it.each(['LONG_LIVED', 'SHORT_LIVED'])('sets %s with no instruction', async (lifecycle) => {
    const result = await run({ lifecycle });
    expect(sent()[0][1]).toEqual({ input: { worker: 'w1', lifecycle } });
    expect(result).toEqual({ lifecycleSaved: lifecycle });
  });

  it('clears with an explicit null, never by leaving it out', async () => {
    const result = await run({ lifecycle: '' });
    expect(sent()[0][1]).toEqual({ input: { worker: 'w1', lifecycle: null } });
    expect(Object.keys((sent()[0][1] as { input: object }).input)).toContain('lifecycle');
    expect(result).toEqual({ lifecycleSaved: null });
  });

  it('refuses any other choice before a request', async () => {
    expect(((await run({ lifecycle: 'ETERNAL' })) as { status: number }).status).toBe(400);
    expect(((await run({})) as { status: number }).status).toBe(400);
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('shows WORKER_LIFECYCLE_NOT_PERMITTED as the server worded it', async () => {
    mockRequest.mockRejectedValue(gqlError('WORKER_LIFECYCLE_NOT_PERMITTED', 'Only a manager of the App may change a worker lifecycle.'));
    const result = (await run({ lifecycle: 'SHORT_LIVED' })) as { status: number; data: { lifecycleError: string } };
    expect(result.status).toBe(403);
    expect(result.data.lifecycleError).toBe('Only a manager of the App may change a worker lifecycle.');
  });

  it.each([['WORKER_NOT_FOUND', 404], ['WORKER_RETIRED', 404], ['BAD_USER_INPUT', 400]])('maps %s to %i with the server text', async (code, status) => {
    mockRequest.mockRejectedValue(gqlError(code, `server says ${code}`));
    const result = (await run({ lifecycle: 'LONG_LIVED' })) as { status: number; data: { lifecycleError: string } };
    expect(result.status).toBe(status);
    expect(result.data.lifecycleError).toBe(`server says ${code}`);
  });

  it('a transport failure may have committed: marked uncertain, never "Not saved"', async () => {
    mockRequest.mockRejectedValueOnce(new TypeError('fetch failed'));
    const result = (await run({ lifecycle: 'SHORT_LIVED' })) as { status: number; data: { lifecycleError: string; uncertain?: boolean } };
    expect(result.status).toBe(502);
    expect(result.data.uncertain).toBe(true);
    expect(result.data.lifecycleError).not.toMatch(/not saved/i);
  });
});
