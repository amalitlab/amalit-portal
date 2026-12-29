/**
 * portal#3735: the chat's AI config choices are read through `chatAiConfigChoicesPage`, to the end. A failed read is null (no dropdown,
 * the chat runs `default`), as it was with the old field.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CHAT_AI_CONFIG_CHOICES_QUERY } from '$lib/server/queries';
import { readChatAiConfigChoices } from './chatAiChoices';

const request = vi.fn();
const client = { request } as never;
beforeEach(() => {
  request.mockReset();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

const serve = (n: number) =>
  request.mockImplementation(async (_q: string, v: { limit: number; offset: number }) => {
    const take = Math.min(v.limit, Math.max(0, n - v.offset));
    const items = Array.from({ length: take }, (_, i) => ({ value: `c${v.offset + i}`, name: `C${v.offset + i}`, provider: 'p', model: 'm', isDefault: v.offset + i === 0, isAppChatbotConfig: false }));
    return { chatAiConfigChoicesPage: { items, total: n, hasMore: v.offset + take < n } };
  });

describe('readChatAiConfigChoices', () => {
  it('reads the page field for the App, at the page cap', async () => {
    serve(1);
    await readChatAiConfigChoices(client, 'app-1');
    expect(CHAT_AI_CONFIG_CHOICES_QUERY).toContain('chatAiConfigChoicesPage(appRef: $appRef, limit: $limit, offset: $offset)');
    expect(request.mock.calls[0]).toEqual([CHAT_AI_CONFIG_CHOICES_QUERY, { appRef: 'app-1', limit: 200, offset: 0 }]);
  });
  it.each([[1], [21], [200], [201], [450]])('%i choices all reach the dropdown', async (n) => {
    serve(n);
    expect(await readChatAiConfigChoices(client, 'app-1')).toHaveLength(n);
  });
  it('an unreadable list is null, as before', async () => {
    request.mockRejectedValueOnce(Object.assign(new Error('x'), { response: { errors: [{ message: 'x', extensions: { code: 'APP_NOT_FOUND' } }] } }));
    expect(await readChatAiConfigChoices(client, 'app-1')).toBeNull();
  });
  it('a later page that fails is null, never a shorter dropdown', async () => {
    request.mockResolvedValueOnce({ chatAiConfigChoicesPage: { items: Array.from({ length: 200 }, (_, i) => ({ value: `c${i}`, name: 'n', provider: null, model: null, isDefault: false, isAppChatbotConfig: false })), total: 250, hasMore: true } });
    request.mockRejectedValueOnce(new Error('boom'));
    expect(await readChatAiConfigChoices(client, 'app-1')).toBeNull();
  });
});
