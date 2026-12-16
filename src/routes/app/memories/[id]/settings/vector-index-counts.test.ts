/**
 * portal#3360 — the counts from `Memory.vectorIndex` on the memory settings page, inside the existing
 * "Vector index health" panel (no second panel). Shown at once, with no `validateMemory` call.
 */
import { describe, expect, it, vi } from 'vitest';
import { render } from 'svelte/server';
import { setStubPage } from '$lib/test/stubs/app-stores';
import { OWNER, OWNER_ID, settingsForms, settingsGraph } from './settings-page.fixture';

vi.mock('$app/forms', () => import('$lib/test/stubs/app-forms'));
vi.mock('$app/navigation', () => import('$lib/test/stubs/app-navigation'));
vi.mock('$app/environment', () => ({ browser: false, dev: false, building: false, version: 'test' }));
setStubPage('https://example.test/app/memories/mem-1/settings', { id: 'mem-1' });

import Page from './+page.svelte';

type Read = { status: 'ok'; value: unknown } | { status: 'unavailable' };
const COUNTS = { indexed: 41, waiting: 7, failed: 3, lastError: 'dimension-mismatch', lastErrorAt: '2026-12-16T12:30:00.000Z' };

async function renderSettings(vectorIndex: Read | undefined, graphOver: Record<string, unknown> = {}, formResult: Record<string, unknown> | null = null) {
  const graph = settingsGraph({ vectorIndexEnabled: true, ...graphOver });
  const f = await settingsForms(graph, graph.vectorIndexEnabled);
  return render(Page, {
    props: {
      data: { graph, user: OWNER, ownerUserId: OWNER_ID, owner: { id: OWNER_ID, handle: 'holger', name: 'Holger' }, org: null, allOrgs: [], transferCanDelete: false, vectorIndex, ...f } as never,
      form: formResult as never,
    },
  }).body;
}
/** The counts region only: the page around it carries Tailwind classes and copy of its own. */
const region = (html: string) => {
  const i = html.indexOf('data-testid="vector-index-region"');
  if (i < 0) throw new Error('the counts region is missing from the page');
  return html.slice(i, i + 1400);
};
const counts = (html: string) => html.match(/data-testid="vector-index-counts"/g)?.length ?? 0;

describe('Memory.vectorIndex counts in the vector-health panel (#3360)', () => {
  it('shows indexed, waiting and failed, the last error code and its time, without pressing the button', async () => {
    const html = await renderSettings({ status: 'ok', value: COUNTS });
    expect(html).toContain('data-testid="vector-index-counts"');
    expect(html).toMatch(/data-testid="vector-index-indexed"[^>]*>[^<]*41/);
    expect(html).toMatch(/data-testid="vector-index-waiting"[^>]*>[^<]*7/);
    expect(html).toMatch(/data-testid="vector-index-failed"[^>]*>[^<]*3/);
    expect(html).toContain('dimension-mismatch');
    expect(html).not.toContain('data-testid="vector-health-row"');
  });

  it('shows the counts inside the existing panel: one "Vector index health" heading, not two', async () => {
    const html = await renderSettings({ status: 'ok', value: COUNTS });
    expect(html.match(/Vector index health/g)?.length).toBe(1);
    expect(html).toContain('?/checkVectorIndexHealth');
  });

  it('shows no percentage, and does not call a failed node permanently failed', async () => {
    const html = await renderSettings({ status: 'ok', value: COUNTS });
    expect(region(html)).toContain('data-testid="vector-index-counts"');
    expect(region(html)).not.toContain('%');
    expect(region(html)).not.toMatch(/permanent/i);
  });

  it('shows a code the portal does not know as it is', async () => {
    const html = await renderSettings({ status: 'ok', value: { ...COUNTS, lastError: 'a-code-from-the-future' } });
    expect(html).toContain('a-code-from-the-future');
  });

  it('shows no last-error line when nothing has failed', async () => {
    const html = await renderSettings({ status: 'ok', value: { indexed: 9, waiting: 0, failed: 0, lastError: null, lastErrorAt: null } });
    expect(counts(html)).toBe(1);
    expect(html).not.toContain('data-testid="vector-index-last-error"');
  });

  it('shows no counts for null, whatever the setting says', async () => {
    for (const enabled of [true, false]) {
      const html = await renderSettings({ status: 'ok', value: null }, { vectorIndexEnabled: enabled });
      expect(counts(html)).toBe(0);
      expect(html).not.toContain('data-testid="vector-index-unavailable"');
    }
  });

  it('shows a system memory its health although its setting is off: the server answers non-null, not the checkbox', async () => {
    const html = await renderSettings({ status: 'ok', value: COUNTS }, { vectorIndexEnabled: false, class: 'system' });
    expect(counts(html)).toBe(1);
    expect(html).toContain('Vector index health');
  });

  it('reads the zeros of a system memory as counts, not "not indexed": a system memory is always indexed', async () => {
    const html = await renderSettings({ status: 'ok', value: { indexed: 0, waiting: 0, failed: 0, lastError: null, lastErrorAt: null } }, { vectorIndexEnabled: false, class: 'system' });
    expect(counts(html)).toBe(1);
    expect(html).not.toContain('data-testid="vector-index-not-indexed"');
  });

  it('reads zeros of a memory that is not indexed as "not indexed", not as three zeros', async () => {
    const html = await renderSettings({ status: 'ok', value: { indexed: 0, waiting: 0, failed: 0, lastError: null, lastErrorAt: null } }, { vectorIndexEnabled: false, class: 'knowledge' });
    expect(html).toContain('data-testid="vector-index-not-indexed"');
    expect(counts(html)).toBe(0);
  });

  it('says index health could not be loaded when the read failed, and keeps the rest of the page', async () => {
    const html = await renderSettings({ status: 'unavailable' });
    expect(html).toContain('data-testid="vector-index-unavailable"');
    expect(counts(html)).toBe(0);
    expect(html).toContain('Property schema');
  });

  it('renders without the field at all (an old payload) as nothing about indexing counts', async () => {
    const html = await renderSettings(undefined);
    expect(counts(html)).toBe(0);
  });
  // Blind P2-1 (Georgia, #3369): a failed read must not surface a panel for a feature that is off.
  it('shows no panel for a failed read of a memory that is not indexed', async () => {
    const html = await renderSettings({ status: 'unavailable' }, { vectorIndexEnabled: false, class: 'knowledge' });
    expect(html).not.toContain('data-testid="vector-index-unavailable"');
    expect(html).not.toContain('Vector index health');
  });

  it('shows the failed-read notice for a system memory whose setting is off: it is indexed', async () => {
    const html = await renderSettings({ status: 'unavailable' }, { vectorIndexEnabled: false, class: 'system' });
    expect(html).toContain('data-testid="vector-index-unavailable"');
  });

  // Blind P2-2: the on-demand scan is for an indexed memory; "Not indexed" offers no scan.
  it('offers no scan button beside "Not indexed"', async () => {
    const html = await renderSettings({ status: 'ok', value: { indexed: 0, waiting: 0, failed: 0, lastError: null, lastErrorAt: null } }, { vectorIndexEnabled: false, class: 'knowledge' });
    expect(html).toContain('data-testid="vector-index-not-indexed"');
    expect(html).not.toContain('?/checkVectorIndexHealth');
  });

  it('offers the scan for a system memory with the setting off', async () => {
    const html = await renderSettings({ status: 'ok', value: COUNTS }, { vectorIndexEnabled: false, class: 'system' });
    expect(html).toContain('?/checkVectorIndexHealth');
  });

  it('shows the last-error time', async () => {
    const html = await renderSettings({ status: 'ok', value: COUNTS });
    expect(region(html)).toMatch(/Dec 16, 2026/);
  });

  it('shows nothing about indexing for null with the setting off on a knowledge memory', async () => {
    const html = await renderSettings({ status: 'ok', value: null }, { vectorIndexEnabled: false, class: 'knowledge' });
    expect(html).not.toContain('Vector index health');
  });
});

// #3372 items 3 and 5: the panel for an indexed memory whose counts the server withheld.
describe('an indexed memory whose counts are null (#3372)', () => {
  it('a `system` memory with the setting off shows the panel and the scan but no counts: being indexed is a fact of its class', async () => {
    const html = await renderSettings({ status: 'ok', value: null }, { vectorIndexEnabled: false, class: 'system' });
    expect(html).toContain('Vector index health');
    expect(html).toContain('?/checkVectorIndexHealth');
    expect(counts(html)).toBe(0);
    expect(region(html)).not.toContain('data-testid="vector-index-unavailable"');
  });
});

// #3372 item 1: the action results carry a fresh read, and it is what the page shows.
describe('the counts an action left behind (#3372)', () => {
  it('shows the read the action returned, not the one the page loaded with', async () => {
    const html = await renderSettings({ status: 'ok', value: COUNTS }, {}, { retriedCount: 3, vectorIndex: { status: 'ok', value: { ...COUNTS, waiting: 10, failed: 0 } } });
    expect(region(html)).toMatch(/data-testid="vector-index-failed"[^>]*>[^<]*0/);
    expect(region(html)).toMatch(/data-testid="vector-index-waiting"[^>]*>[^<]*10/);
  });
  it('says the counts could not be loaded when the refresh failed, and shows none of the old ones', async () => {
    const html = await renderSettings({ status: 'ok', value: COUNTS }, {}, { retriedCount: 3, vectorIndex: { status: 'unavailable' } });
    expect(region(html)).toContain('data-testid="vector-index-unavailable"');
    expect(counts(html)).toBe(0);
  });
});
