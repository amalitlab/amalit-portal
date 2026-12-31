/**
 * portal#2175 items 1–3 — the Personal Memories tab's badge branch, the
 * #555/#556 create-flow deep link, and the degraded-read unavailable copy,
 * none of which had a component test.
 *
 * Item 1: personalRows' badge picks per class — private → "Private", system →
 * "System" (#2140: the caller's own org-less system memory lands on this tab
 * too), personal → "Personal" (Holger, 2026-12-30: the Type column is the
 * class on every tab, labelled by memoryClassLabel). A badge that followed the wrong class
 * would mislabel the row's privacy on a list people trust for exactly that.
 *
 * Item 2: the create flow redirects an owner-only create back with
 * ?tab=personal (pinned in new/page.server.test.ts) and the loader turns that
 * into initialTab (pinned in page.server.test.ts). What only a mount can pin
 * is the last link: the page actually SELECTS the Personal Memories tab, and
 * the just-created row — the shape the loader's ownPrivate predicate passes
 * (class personal/private, this org, this user) — is visible there.
 *
 * Item 3 (FIT 6884373873 c): a failed read keeps its rows hidden but the tab
 * never claims "no memories" — see the degraded describe block below.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { setStubPage } from '$lib/test/stubs/app-stores';
import Page from './+page.svelte';
import {
  deleteOrgMemorySchema, orgMemorySubscribeSchema, syncOrgMemoriesSchema, unsubscribeOrgMemorySchema,
} from './schema';

const mounted: Array<Mounted<Record<string, unknown>>> = [];
afterEach(() => {
  while (mounted.length) mounted.pop()!.unmount();
});

const mem = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
  id, name, urn: `hrn:mem:acme.com:${id}`, visibility: 'PRIVATE', source: null, readBranch: null,
  lastSyncedAt: null, vectorIndexEnabled: false, embeddingSource: null, ...extra,
});

async function mountMemories(
  initialTab: 'personal' | 'org' | 'shared',
  personalMemories: unknown[],
  degraded: {
    systemMemoriesDegraded?: boolean;
    personalMemoriesDegraded?: boolean;
    availableMemoriesDegraded?: boolean;
    sharedMemoriesDegraded?: boolean;
  } = {},
  extra: { orgMemories?: unknown[]; sharedMemories?: unknown[] } = {},
) {
  setStubPage('https://example.test/app/orgs/org-1/memories', { id: 'org-1' });
  const [subscribeForm, deleteForm, syncAllForm, unsubscribeForm] = await Promise.all(
    [orgMemorySubscribeSchema, deleteOrgMemorySchema, syncOrgMemoriesSchema, unsubscribeOrgMemorySchema]
      .map((schema) => superValidate(zod4(schema as never), { errors: false })),
  );
  const m = mountComponent(Page as never, {
    data: {
      org: {
        id: 'org-1', name: 'Acme',
        memories: extra.orgMemories ?? [mem('m1', 'Alpha Org Memory')],
        subscriptions: [],
      },
      systemMemories: [mem('sys1', 'Org System Core')],
      personalMemories,
      availableMemories: [],
      sharedMemories: extra.sharedMemories ?? [],
      initialTab,
      ...degraded,
      subscribeForm, deleteForm, syncAllForm, unsubscribeForm,
    },
    form: null,
  } as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  await tick(2);
  return m.target as HTMLElement;
}

const rowFor = (target: HTMLElement, id: string) =>
  target.querySelector<HTMLTableRowElement>(`a[href="/app/memories/${id}"]`)?.closest('tr') ?? null;

describe('Personal Memories tab — badges by class (portal#2175 item 1)', () => {
  it('labels a private row Private, an own org-less system row System, and a personal row Personal', async () => {
    const target = await mountMemories('personal', [
      mem('p-note', 'My Notes', { class: 'personal', userId: 'u1', organizationId: 'org-1' }),
      mem('p-diary', 'Secret Diary', { class: 'private', userId: 'u1', organizationId: 'org-1' }),
      mem('p-flow', 'flow-lab-system', { class: 'system', userId: null, organizationId: null }),
    ]);
    // The type cell's badge is exactly the class word — each row names its own
    // privacy and no other.
    const badge = (id: string) => rowFor(target, id)!.querySelector('[data-testid="row-type-badge"]')!.textContent;
    expect(badge('p-note')).toBe('Personal');
    expect(badge('p-diary')).toBe('Private');
    expect(badge('p-flow')).toBe('System');
  });

  it('the Type chip takes its colour from the class, on every tab: amber for an owner-only class, purple for system', async () => {
    const target = await mountMemories('personal', [
      mem('p-diary', 'Secret Diary', { class: 'private', userId: 'u1', organizationId: 'org-1' }),
      mem('p-flow', 'flow-lab-system', { class: 'system', userId: null, organizationId: null }),
    ]);
    // Holger, 2026-12-30: the Type column is the memory's class everywhere (the filter beside it picks by class), so
    // the chip's colour follows the class too, not the tab it sits on.
    const diary = rowFor(target, 'p-diary')!.querySelector('[data-testid="row-type-badge"]')!;
    expect(diary.className).toContain('bg-amber-100');
    expect(diary.className).toContain('text-amber-800');
    const flow = rowFor(target, 'p-flow')!.querySelector('[data-testid="row-type-badge"]')!;
    expect(flow.className).toContain('bg-purple-100');
    expect(flow.className).not.toContain('bg-amber-100');
  });
});

describe('Personal Memories tab — the create-flow deep link (portal#2175 item 2, #555/#556)', () => {
  it('?tab=personal selects the Personal Memories tab, and the just-created row is visible there', async () => {
    // The row a fresh owner-only create produces: this org, this user, class
    // personal — exactly what the loader's ownPrivate predicate passes through.
    const target = await mountMemories('personal', [
      mem('p-new', 'Freshly Made', { class: 'personal', userId: 'u1', organizationId: 'org-1' }),
    ]);
    const selected = target.querySelector('[role="tab"][aria-selected="true"]');
    expect(selected?.textContent).toContain('Personal Memories');
    // The row landed on the tab the redirect targets…
    expect(rowFor(target, 'p-new')).not.toBeNull();
    // …and the org grid did not render behind it.
    expect(rowFor(target, 'm1')).toBeNull();
    expect(rowFor(target, 'sys1')).toBeNull();
  });

  it('without the hint the org grid renders instead, and no personal row is on it', async () => {
    const target = await mountMemories('org', [
      mem('p-new', 'Freshly Made', { class: 'personal', userId: 'u1', organizationId: 'org-1' }),
    ]);
    const selected = target.querySelector('[role="tab"][aria-selected="true"]');
    expect(selected?.textContent).toContain('Org Memories');
    expect(rowFor(target, 'm1')).not.toBeNull();
    expect(rowFor(target, 'sys1')).not.toBeNull();
    expect(rowFor(target, 'p-new')).toBeNull();
  });
});

// portal#2175 (FIT 6884373873 c) — the acceptance's "a failed ownership read
// … never renders as 'no memories'". The loader pins the flags
// (page.server.test.ts); only a mount pins what the reader actually sees: a
// flagged tab trades its empty-state copy for truthful unavailable copy. The
// false-empty this replaces — "No personal memories yet." over a hidden-by-
// failure list — was the review finding on this slice.
describe('A degraded read never reads as an empty list (portal#2175)', () => {
  it('a flagged personal tab renders the unavailable alert, not the false "No personal memories yet."', async () => {
    const target = await mountMemories('personal', [], { personalMemoriesDegraded: true });
    const alert = target.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain("Couldn't load your personal memories");
    expect(target.textContent).not.toContain('No personal memories yet.');
  });

  it('the unflagged control still renders the empty copy — the alert is failure-driven, not unconditional', async () => {
    const target = await mountMemories('personal', []);
    expect(target.querySelector('[role="alert"]')).toBeNull();
    expect(target.textContent).toContain('No personal memories yet.');
  });

  it('a flagged tab with surviving rows shows the alert AND those rows — fail-closed hides only the failed read\'s rows', async () => {
    const target = await mountMemories(
      'personal',
      [mem('p-ok', 'Survivor', { class: 'personal', userId: 'u1', organizationId: 'org-1' })],
      { personalMemoriesDegraded: true },
    );
    expect(target.querySelector('[role="alert"]')?.textContent).toContain("Couldn't load your personal memories");
    expect(rowFor(target, 'p-ok')).not.toBeNull();
  });

  // The helper's org fixture always carries a surviving org row (m1), so this
  // pins the flagged ORG tab's alert — the org-tab copy — above rows the org
  // read did return. The empty-copy suppression itself is pinned on the
  // personal tab above, where the fixture can be genuinely empty; both tabs
  // render through the same {:else if} chain.
  it('a flagged org tab renders its unavailable alert above the rows that survived', async () => {
    const target = await mountMemories('org', [], { systemMemoriesDegraded: true });
    expect(target.querySelector('[role="alert"]')?.textContent).toContain(
      "Couldn't load this organization's memories",
    );
    expect(rowFor(target, 'm1')).not.toBeNull();
  });
});

describe('the Type filter (Holger, 2026-12-30)', () => {
  const orgMemories = [
    mem('k1', 'Product Notes', { class: 'knowledge' }),
    mem('k2', 'Decisions', { class: 'knowledge' }),
    mem('a1', 'Team App', { class: 'app', visibility: 'PUBLIC' }),
  ];
  const select = (target: HTMLElement) =>
    target.querySelector<HTMLSelectElement>('[data-testid="column-value-filter-type"]')!;

  it('offers "All types" and the classes the org grid holds, labelled, and narrows the rows to the one picked', async () => {
    const target = await mountMemories('org', [], {}, { orgMemories });
    const filter = select(target);
    expect(filter).not.toBeNull();
    expect([...filter.options].map((o) => o.textContent)).toEqual(['All types', 'App', 'Knowledge', 'System']);
    for (const id of ['k1', 'k2', 'a1', 'sys1']) expect(rowFor(target, id)).not.toBeNull();

    filter.value = 'knowledge';
    filter.dispatchEvent(new Event('change', { bubbles: true }));
    await tick(2);
    expect(rowFor(target, 'k1')).not.toBeNull();
    expect(rowFor(target, 'k2')).not.toBeNull();
    expect(rowFor(target, 'a1')).toBeNull();
    expect(rowFor(target, 'sys1')).toBeNull();
    // A folded header says a filter is narrowing the rows, as it does for a search.
    expect(target.querySelector('[data-testid="table-header-active"]')).not.toBeNull();

    filter.value = '';
    filter.dispatchEvent(new Event('change', { bubbles: true }));
    await tick(2);
    for (const id of ['k1', 'k2', 'a1', 'sys1']) expect(rowFor(target, id)).not.toBeNull();
    expect(target.querySelector('[data-testid="table-header-active"]')).toBeNull();
  });

  it('Visibility is its own column now, so the Type chip names the class, not PUBLIC', async () => {
    const target = await mountMemories('org', [], {}, { orgMemories });
    const row = rowFor(target, 'a1')!;
    expect(row.querySelector('[data-testid="row-type-badge"]')!.textContent).toBe('App');
    expect(row.textContent).toContain('PUBLIC');
  });
});

describe('the Shared with me tab (Holger, 2026-12-30: "My memories" moved in)', () => {
  const shared = (id: string, name: string, role: 'reader' | 'writer', handle: string) => ({
    id, name, urn: `ama:mem:acme.com:${id}`, class: 'knowledge',
    myShare: { role, grantor: { id: `g-${id}`, handle, name: null } },
  });

  it('lists the memories shared with the caller: who shared each, the access it gives, and a Type filter', async () => {
    const target = await mountMemories('shared', [], {}, {
      sharedMemories: [shared('sh1', 'Team Notes', 'reader', 'bo'), shared('sh2', 'Roadmap', 'writer', 'ada')],
    });
    const selected = target.querySelector('[role="tab"][aria-selected="true"]');
    expect(selected?.textContent).toContain('Shared with me');
    expect(selected?.textContent).toContain('(2)');
    expect(rowFor(target, 'sh1')!.textContent).toContain('@bo');
    expect(rowFor(target, 'sh1')!.textContent).toContain('Read only');
    expect(rowFor(target, 'sh2')!.textContent).toContain('Can edit');
    expect(target.querySelector('[data-testid="column-value-filter-type"]')).not.toBeNull();
    // The org grid does not render behind it.
    expect(rowFor(target, 'm1')).toBeNull();
  });

  it('a failed shared read says so, and never claims no one shared anything', async () => {
    const target = await mountMemories('shared', [], { sharedMemoriesDegraded: true });
    expect(target.querySelector('[role="alert"]')?.textContent).toContain("Couldn't load memories shared with you");
    expect(target.textContent).not.toContain('No one has shared a memory with you yet.');
  });

  it('with none shared, the tab says so', async () => {
    const target = await mountMemories('shared', []);
    expect(target.textContent).toContain('No one has shared a memory with you yet.');
  });
});

describe('the list chrome (Holger, 2026-12-30)', () => {
  const headers = (target: HTMLElement) => [...target.querySelectorAll('th')];

  it('each tab says which memories it lists, just above its list', async () => {
    const expected = {
      personal: 'Memories you own yourself',
      org: 'Memories owned by Acme, including its system memories.',
      shared: 'Memories other people have shared with you',
    } as const;
    for (const [tab, text] of Object.entries(expected)) {
      const target = await mountMemories(tab as keyof typeof expected, []);
      const intros = target.querySelectorAll('[data-testid="tab-intro"]');
      expect(intros).toHaveLength(1);
      expect(intros[0].textContent).toContain(text);
      mounted.pop()!.unmount();
    }
  });

  it('the org grid has no Vector index column', async () => {
    const target = await mountMemories('org', []);
    expect(headers(target).length).toBeGreaterThan(0); // oracle: the grid rendered
    expect(headers(target).map((h) => h.textContent)).not.toContainEqual(expect.stringContaining('Vector index'));
  });

  it('the row-actions column shows no header text, but keeps its name for a screen reader', async () => {
    const target = await mountMemories('org', []);
    const actions = headers(target).find((h) => h.textContent!.includes('Actions'))!;
    expect(actions).toBeDefined();
    const label = [...actions.querySelectorAll('span')].find((s) => s.textContent === 'Actions')!;
    expect(label.className).toContain('sr-only');
    // Every other header stays visible.
    const name = headers(target).find((h) => h.textContent!.includes('Name'))!;
    expect(name.querySelector('.sr-only')).toBeNull();
  });
});
