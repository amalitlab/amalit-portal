/**
 * portal#3455 — `FindNodesResult.hasMore` (hadron-server#7148/#7166) answers
 * "does a row lie past this page" where the server can say, and is `null`
 * where it cannot (vector, hybrid, any `minScore`). `null` is never "no more"
 * (hrn:node:hadronmemory.com:specs:cor:api:090:04), so the one-row read past the page stays for exactly that case.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { moreRowsPastPage } from './find-nodes-page';

describe('moreRowsPastPage', () => {
  afterEach(() => vi.restoreAllMocks());

  it('takes true from the server and makes no read past the page', async () => {
    const past = vi.fn();
    expect(await moreRowsPastPage(true, 20, 20, past)).toBe(true);
    expect(past).not.toHaveBeenCalled();
  });

  it('takes false from the server, even for a full page, and makes no read', async () => {
    const past = vi.fn();
    expect(await moreRowsPastPage(false, 20, 20, past)).toBe(false);
    expect(past).not.toHaveBeenCalled();
  });

  it('reads null as unknown: a full page is probed, and the probe decides', async () => {
    const hit = vi.fn(async () => ({ hits: [{}] }));
    expect(await moreRowsPastPage(null, 20, 20, hit)).toBe(true);
    expect(hit).toHaveBeenCalledOnce();
    const none = vi.fn(async () => ({ hits: [] }));
    expect(await moreRowsPastPage(null, 20, 20, none)).toBe(false);
  });

  it('treats an absent hasMore like null (the field is nullable; the server ships it, so this is defensive)', async () => {
    const past = vi.fn(async () => ({ hits: [{}] }));
    expect(await moreRowsPastPage(undefined, 20, 20, past)).toBe(true);
  });

  it('does not probe a short page when hasMore is null', async () => {
    const past = vi.fn();
    expect(await moreRowsPastPage(null, 19, 20, past)).toBe(false);
    expect(past).not.toHaveBeenCalled();
  });

  it('still reports more when the probe fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await moreRowsPastPage(null, 20, 20, async () => { throw new Error('boom'); })).toBe(true);
  });
});
