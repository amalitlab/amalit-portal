import { describe, expect, it, vi } from 'vitest';
import { loadQuestionNav } from '$lib/server/questions';
import { QUESTION_LOG_SIBLINGS_QUERY } from '$lib/server/queries';

const row = (code: string, id: string | null, state = 'OPEN') => ({ id: `q-${code}`, code, title: `Title ${code}`, state, node: id ? { id, memoryId: 'mem-1' } : null });
const link = (code: string, id: string) => ({ code, title: `Title ${code}`, href: `/app/memories/mem-1/nodes/${id}` });
const clientWith = (items: unknown[] | Error) => {
  const request = vi.fn(async () => {
    if (items instanceof Error) throw items;
    return { questions: { total: items.length, items } };
  });
  return { client: { request } as never, request };
};

describe("a question's place among its log's unanswered questions (Previous / Next)", () => {
  it('reads the whole log oldest first and walks only the open questions, linking them to their node pages', async () => {
    const { client, request } = clientWith([row('QA', 'n-a'), row('QB', 'n-b', 'DECIDED'), row('QC', 'n-c'), row('QD', 'n-d', 'WITHDRAWN'), row('QE', 'n-e')]);
    const nav = await loadQuestionNav(client, 'log-1', 'n-c');
    expect(request).toHaveBeenCalledWith(QUESTION_LOG_SIBLINGS_QUERY, { logRef: 'log-1', limit: 200 });
    expect(nav).toEqual({ position: 2, total: 3, prev: link('QA', 'n-a'), next: link('QE', 'n-e'), advance: link('QE', 'n-e') });
  });

  it('an answered question has no position, counts the open ones, and links the nearest open ones around it', async () => {
    const nav = await loadQuestionNav(clientWith([row('QA', 'n-a'), row('QB', 'n-b', 'ANSWERED_UNCONFIRMED'), row('QC', 'n-c')]).client, 'log-1', 'n-b');
    expect(nav).toEqual({ position: null, total: 2, prev: link('QA', 'n-a'), next: link('QC', 'n-c'), advance: link('QC', 'n-c') });
  });

  it('after the last open question, answering goes back to the first open one', async () => {
    const nav = await loadQuestionNav(clientWith([row('QA', 'n-a'), row('QB', 'n-b'), row('QC', 'n-c', 'DECIDED')]).client, 'log-1', 'n-b');
    expect(nav?.next).toBeNull();
    expect(nav?.advance).toEqual(link('QA', 'n-a'));
  });

  it('skips a question with no readable node rather than linking nowhere', async () => {
    const nav = await loadQuestionNav(clientWith([row('QA', 'n-a'), row('QB', null), row('QC', 'n-c')]).client, 'log-1', 'n-a');
    expect(nav?.next?.code).toBe('QC');
    expect(nav?.total).toBe(2);
  });

  it('gives no navigation when nothing else is open, the question is not in the page, or the read fails', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await loadQuestionNav(clientWith([row('QA', 'n-a'), row('QB', 'n-b', 'DECIDED')]).client, 'log-1', 'n-a')).toBeNull();
    expect(await loadQuestionNav(clientWith([row('QA', 'n-a'), row('QB', 'n-b')]).client, 'log-1', 'n-z')).toBeNull();
    expect(await loadQuestionNav(clientWith(new Error('boom')).client, 'log-1', 'n-a')).toBeNull();
  });
});
