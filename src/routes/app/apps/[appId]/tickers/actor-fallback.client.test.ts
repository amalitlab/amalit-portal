/**
 * portal#3598 — the ticker views name an owner or creator the server withheld a name for.
 * CLIENT lane: what the mounted list, ticker page and worker wake panel render, per step of
 * the chain (name, handle, URN, neutral label). Mutant: drop the fallback in any view and its
 * rows go red.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { setStubPage, resetStubPage } from '$lib/test/stubs/app-stores';

vi.mock('$app/environment', () => ({ browser: true, dev: false, building: false, version: 'test' }));
import Detail from './[tickerId]/+page.svelte';
import List from '../AppTickers.svelte';
import WakeUpsPanel from '$lib/components/tickers/WakeUpsPanel.svelte';
import { sectionProps } from '$lib/test/ticker-section-props';

const app = { id: 'app-1', name: 'Team', urn: 'hrn:app:acme.com:team', organizationId: null };
const settings = { kind: 'ok', value: { minCadenceSeconds: 120, selfSubscribeCadenceSeconds: 600, liveCap: 20, dailyWakeBudget: 480, dailyWakeBudgetDerived: true } };
const delivery = { kind: 'ok', value: { batchWindowSeconds: 120, busyDelaySeconds: 600, stuckWindowSeconds: 900, standbyEnabled: false, standbyEffective: false } };
const URN = 'hrn:worker:acme.com:team:ada';

type Actor = { id: string; name: string | null; handle: string | null; urn: string | null };
const CHAIN: Array<{ step: string; actor: Actor; shown: string }> = [
  { step: 'name', actor: { id: 'a1', name: 'Ada Name', handle: 'ada-h', urn: URN }, shown: 'Ada Name' },
  { step: 'handle', actor: { id: 'a2', name: null, handle: 'ada-h', urn: URN }, shown: 'ada-h' },
  { step: 'urn', actor: { id: 'a3', name: null, handle: null, urn: URN }, shown: URN },
  { step: 'neutral label', actor: { id: 'a4', name: null, handle: null, urn: null }, shown: 'Unnamed' },
];

const ticker = (owner: Actor | null) => ({
  id: 'tk-1', name: 'eng', slug: 'eng', tickCode: 'tick.eng', urn: 'hrn:ticker:acme.com:team:eng',
  enabled: true, cadenceSeconds: 600, anchorAt: '2026-10-01T00:00:00Z',
  nextTickAt: null, lastTickAt: null, quietHours: null, relevance: 'ALL', channels: [],
  owner, createdAt: '2026-10-01T00:00:00Z', updatedAt: null, reasons: ['READ_TEAM_CHANNEL'], alarmReasons: [],
  subscribers: { items: [], hasNextPage: false, endCursor: null },
});
const sub = (createdBy: Actor | null) => ({
  id: 's1', createdAt: '2026-10-10T00:00:00Z', viaGrant: false, createdBy,
  worker: { id: 'w-2', name: 'Liam', displayName: 'Liam', urn: 'hrn:worker:acme.com:team:liam', retiredAt: null },
});

const mounted: Array<Mounted<Record<string, unknown>>> = [];
afterEach(() => {
  while (mounted.length) mounted.pop()!.unmount();
  resetStubPage();
});
const track = (m: unknown) => { mounted.push(m as Mounted<Record<string, unknown>>); return (m as Mounted<Record<string, unknown>>).target; };

describe('portal#3598 — App tickers list: owner column', () => {
  for (const { step, actor, shown } of CHAIN) {
    it(`owner by ${step}`, async () => {
      const panel = { tickers: { kind: 'ok', value: [ticker(actor)] }, settings, delivery, subscriberCountPage: 50, loadedAt: '2026-10-16T10:00:00Z', impersonating: null };
      const root = track(mountComponent(List as never, sectionProps({ app, ...panel }) as never));
      await tick(3);
      const text = root.textContent ?? '';
      expect(text).toContain(shown);
      expect(text).not.toMatch(/\bnull\b/);
    });
  }
});

describe('portal#3598 — ticker page: owner and subscription creator', () => {
  const page = async (owner: Actor | null, createdBy: Actor | null) => {
    setStubPage('http://localhost/app/apps/app-1/tickers/tk-1', { appId: 'app-1', tickerId: 'tk-1' });
    const root = track(mountComponent(Detail as never, {
      data: {
        app, ticker: ticker(owner), paged: false, after: null, impersonating: null, settings, loadedAt: '2026-10-16T10:00:00Z',
        tickerTask: { kind: 'ok', value: { registerTaskLoc: null } }, roster: { kind: 'ok', workers: [] },
        subscribers: { kind: 'ok', value: { items: [sub(createdBy)], hasNextPage: false, endCursor: null } },
      },
    } as never));
    await tick(3);
    return root;
  };
  for (const { step, actor, shown } of CHAIN) {
    it(`owner by ${step}`, async () => {
      const root = await page(actor, null);
      const dt = [...root.querySelectorAll('dt')].find((d) => d.textContent?.trim() === 'Owner')!;
      expect(dt.nextElementSibling!.textContent).toContain(shown);
      expect(dt.nextElementSibling!.textContent).not.toMatch(/\bnull\b/);
    });
    it(`subscription creator by ${step}`, async () => {
      const root = await page(null, actor);
      const row = [...root.querySelectorAll('table tbody tr')].find((r) => r.textContent?.includes('Liam'))!;
      expect(row.textContent).toContain(shown);
      expect(row.textContent).not.toMatch(/\bnull\b/);
    });
  }
  it('a missing creator still reads as a dash', async () => {
    const root = await page(null, null);
    const row = [...root.querySelectorAll('table tbody tr')].find((r) => r.textContent?.includes('Liam'))!;
    expect(row.textContent).toContain('—');
  });
});

describe('portal#3598 — worker wake panel: subscription creator', () => {
  for (const { step, actor, shown } of CHAIN) {
    it(`creator by ${step}`, async () => {
      const wake = { kind: 'ok', value: { mentions: 'IMMEDIATE', pausedUntil: null, dormant: false, effectiveCadenceSeconds: 600,
        subscriptions: [{ id: 's1', createdAt: '2026-10-10T00:00:00Z', viaGrant: false, createdBy: actor,
          ticker: { id: 'tk-1', name: 'eng', urn: 'hrn:ticker:acme.com:team:eng', enabled: true, cadenceSeconds: 600, quietHours: null } }] } };
      const root = track(mountComponent(WakeUpsPanel as never, {
        wake, appSettings: settings, worker: { retiredAt: null, id: 'w-2', urn: 'hrn:worker:acme.com:team:liam', app: null }, appId: 'app-1',
        loadedAt: '2026-10-16T10:00:00Z', applyKey: 'w-2', errorPageWorker: () => null,
      } as never));
      await tick(3);
      expect(root.textContent).toContain(shown);
      expect(root.textContent).not.toMatch(/\bnull\b/);
    });
  }
});
