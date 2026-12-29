/**
 * #942 slice 4 — the on-demand effective-register endpoint.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ATTENDEE_REGISTER_QUERY } from '$lib/server/queries';

const mockRequest = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request: mockRequest }) }));

beforeEach(() => {
  mockRequest.mockReset();
});

const VIEW = [{
  namedBy: 'AGENT', lastSeenSeq: 3, canRead: true, canPost: false, disclosure: 'DRIVER_NOT_PARTICIPANT',
  attendeeUrn: 'hrn:worker:acme.com:team:ada',
  entry: { id: 're-1', ownerType: 'APP', role: 'BOTH', mentionOnly: false, installDefault: true },
  channel: { id: 'ch', name: 'team', loc: 'chats:team', hostMemoryUrn: 'hrn:mem:acme.com:shared', lastSeq: 12, lastMessageAt: null, deleted: false },
}];

async function get(qs: string) {
  const { GET } = await import('./+server');
  const res = await GET({ params: { appId: 'app-1' }, url: new URL(`http://x/effective?${qs}`), locals: { token: 'tok' } } as never);
  return { status: res.status, body: await res.json() };
}

describe('GET effective (portal#3735: attendeeRegisterPage)', () => {
  it.each([[21], [200], [201], [450]])('an attendee with %i channels shows every row', async (n) => {
    const row = (i: number) => ({ ...VIEW[0], channel: { ...VIEW[0].channel, id: `c${i}`, name: `ch${i}` } });
    mockRequest.mockImplementation(async (_d: string, v: { limit: number; offset: number }) => {
      const take = Math.min(v.limit, Math.max(0, n - v.offset));
      return { attendeeRegisterPage: { items: Array.from({ length: take }, (_, i) => row(v.offset + i)), total: n, hasMore: v.offset + take < n } };
    });
    const { status, body } = await get('attendee=w-ada&kind=worker');
    expect(status).toBe(200);
    expect(body.rows).toHaveLength(n);
  });

  it('a later page that fails is a failed read, never the rows so far', async () => {
    mockRequest.mockResolvedValueOnce({ attendeeRegisterPage: { items: VIEW, total: 450, hasMore: true } });
    mockRequest.mockRejectedValueOnce(new Error('boom'));
    const { status, body } = await get('attendee=w-ada&kind=worker');
    expect(status).toBe(502);
    expect(body).toMatchObject({ loadFailed: true });
  });
});

describe('GET effective', () => {
  it('a Worker is asked by workerRef; an Agent by agentRef + THIS App', async () => {
    mockRequest.mockResolvedValue({ attendeeRegisterPage: { items: VIEW, total: VIEW.length, hasMore: false } });
    await get('attendee=w-ada&kind=worker');
    await get('attendee=ag-1&kind=agent');
    expect(mockRequest.mock.calls.map(([d, v]) => [d === ATTENDEE_REGISTER_QUERY, v])).toEqual([
      [true, { workerRef: 'w-ada', limit: 200, offset: 0 }],
      [true, { agentRef: 'ag-1', appRef: 'app-1', limit: 200, offset: 0 }],
    ]);
  });

  it('returns attendee-worded standing in the closed projection, never raw flags', async () => {
    mockRequest.mockResolvedValue({ attendeeRegisterPage: { items: VIEW, total: VIEW.length, hasMore: false } });
    const { status, body } = await get('attendee=w-ada&kind=worker');
    expect(status).toBe(200);
    expect(body.rows[0]).toMatchObject({ channel: 'team', because: 'Their agent’s row', readUpTo: 'Read up to #3 of #12', note: 'Their driver is not a participant of the host App (watch only)' });
    expect(JSON.stringify(body)).not.toMatch(/canPost|canRead|disclosure|DRIVER_NOT_PARTICIPANT/);
  });

  it('redacts every standing detail when the viewer cannot see the host memory', async () => {
    mockRequest.mockResolvedValue({ attendeeRegisterPage: { items: [{ ...VIEW[0], channel: { ...VIEW[0].channel, hostMemoryUrn: null } }], total: 1, hasMore: false } });
    const { body } = await get('attendee=w-ada&kind=worker');
    expect(body.rows[0].note).toBe('Its memory isn’t visible to you');
    expect(body.rows[0].channelUrn).toBeNull();
    expect(JSON.stringify(body)).not.toMatch(/driver|participant|canPost|canRead|disclosure/);
  });

  it('for an Agent, a namedBy AGENT row is their own row, not "their agent’s"', async () => {
    mockRequest.mockResolvedValue({ attendeeRegisterPage: { items: VIEW, total: VIEW.length, hasMore: false } });
    const { body } = await get('attendee=ag-1&kind=agent');
    expect(body.rows[0].because).toBe('Their own row');
  });

  it.each(['', 'attendee=w-ada', 'attendee=w-ada&kind=user', 'kind=worker'])('refuses %j without asking the server', async (qs) => {
    const { status } = await get(qs);
    expect(status).toBe(400);
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('a failed read is REPORTED (502), not an empty register', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    mockRequest.mockRejectedValue(new Error('boom'));
    const { status, body } = await get('attendee=w-ada&kind=worker');
    expect(status).toBe(502);
    expect(body).toEqual({ loadFailed: true, reason: 'fetch-failed' });
    warn.mockRestore();
  });
});
