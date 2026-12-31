import { describe, expect, it, vi } from 'vitest';
import { loadQuestionNav } from '$lib/server/questions';
import { QUESTION_LOG_SIBLINGS_QUERY } from '$lib/server/queries';

const row = (code: string, id: string | null, state = 'OPEN') => ({ id: `q-${code}`, code, title: `Title ${code}`, state, node: id ? { id, memoryId: 'mem-1' } : null });
const link = (code: string, id: string) => ({ code, title: `Title ${code}`, href: `/app/memories/mem-1/nodes/${id}` });
const clientWith = (items: unknown[] | Error, total?: number) => {
  const request = vi.fn(async () => {
    if (items instanceof Error) throw items;
    return { questions: { total: total ?? items.length, items } };
  });
  return { client: { request } as never, request };
};

describe("a question's place among its log's unanswered questions (Previous / Next)", () => {
  it('reads the whole log oldest first and walks only the open questions, linking them to their node pages', async () => {
    const { client, request } = clientWith([row('QA', 'n-a'), row('QB', 'n-b', 'DECIDED'), row('QC', 'n-c'), row('QD', 'n-d', 'WITHDRAWN'), row('QE', 'n-e')]);
    const nav = await loadQuestionNav(client, 'log-1', 'n-c');
    expect(request).toHaveBeenCalledWith(QUESTION_LOG_SIBLINGS_QUERY, { logRef: 'log-1', limit: 200 });
    expect(nav).toEqual({ position: 2, total: 3, more: false, prev: link('QA', 'n-a'), next: link('QE', 'n-e'), advance: link('QE', 'n-e') });
  });

  it('an answered question has no position, counts the open ones, and links the nearest open ones around it', async () => {
    const nav = await loadQuestionNav(clientWith([row('QA', 'n-a'), row('QB', 'n-b', 'ANSWERED_UNCONFIRMED'), row('QC', 'n-c')]).client, 'log-1', 'n-b');
    expect(nav).toEqual({ position: null, total: 2, more: false, prev: link('QA', 'n-a'), next: link('QC', 'n-c'), advance: link('QC', 'n-c') });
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

describe('a log longer than the page (#3763)', () => {
  const page = (n: number) => Array.from({ length: n }, (_, i) => row(`Q${i}`, `n-${i}`));
  it('says there is more when the server counts more questions than the page holds, and the count is what the page holds', async () => {
    const { client } = clientWith(page(200), 201);
    const nav = await loadQuestionNav(client, 'log-1', 'n-5');
    expect(nav).toMatchObject({ more: true, total: 200, position: 6 });
  });
  it('is exact for a log of exactly one page, and for a shorter one', async () => {
    expect(await loadQuestionNav(clientWith(page(200), 200).client, 'log-1', 'n-5')).toMatchObject({ more: false, total: 200 });
    expect(await loadQuestionNav(clientWith(page(3), 3).client, 'log-1', 'n-1')).toMatchObject({ more: false, total: 3 });
  });
  it('a log past the page with answered ones inside it counts the open ones the page holds, not the page size', async () => {
    const items = [...page(100), ...Array.from({ length: 100 }, (_, i) => row(`D${i}`, `d-${i}`, 'DECIDED'))];
    expect(await loadQuestionNav(clientWith(items, 400).client, 'log-1', 'n-5')).toMatchObject({ more: true, total: 100 });
  });
  it('a question in the middle of a page that is not the whole log still has its Next, Previous and advance (more never suppresses a link)', async () => {
    const nav = await loadQuestionNav(clientWith(page(200), 500).client, 'log-1', 'n-5');
    expect(nav).toMatchObject({ more: true, position: 6, prev: link('Q4', 'n-4'), next: link('Q6', 'n-6'), advance: link('Q6', 'n-6') });
  });
  it('a question past the page, or a page of answered questions with more behind it, gets no nav and no wrong link', async () => {
    expect(await loadQuestionNav(clientWith(page(200), 500).client, 'log-1', 'n-300')).toBeNull();
    // Exactly one page (200) of answered questions, with more behind it: the open question is not in the page, so there is no nav.
    const answered = Array.from({ length: 200 }, (_, i) => row(`D${i}`, `d-${i}`, 'DECIDED'));
    expect(answered).toHaveLength(200);
    expect(await loadQuestionNav(clientWith(answered, 500).client, 'log-1', 'n-x')).toBeNull();
  });
  it('no link is ever wrong: Previous and Next stay inside the page', async () => {
    const nav = await loadQuestionNav(clientWith(page(200), 500).client, 'log-1', 'n-199');
    expect(nav?.next).toBeNull();
    expect(nav?.prev).toEqual(link('Q198', 'n-198'));
    expect(nav?.advance).toEqual(link('Q0', 'n-0'));
  });
});
