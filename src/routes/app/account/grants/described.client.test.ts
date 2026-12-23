// portal#3552: My grants shows a described grant's words as text, and the uses left.
import { tick } from 'svelte';
import { afterEach, describe, expect, it } from 'vitest';
import { mountComponent } from '$lib/test/mountComponent';
import Page from './+page.svelte';

const HOSTILE = '<img src=x onerror="alert(1)"> "double" \'single\' back\\slash\nsecond line <b>bold</b>';
const grant = (over: Record<string, unknown>) => ({
  id: 'g1', appId: 'app-1', action: 'schedule.create', holderKind: 'USER', holderId: 'u1', values: { entryNode: 'n1' },
  reason: 'because', startsAt: null, expiresAt: '2027-03-01T00:00:00Z', maxUses: null, useCount: 0,
  createdAt: '2026-01-01T00:00:00Z', activatedAt: null, revokedAt: null, allows: false, app: null, appStatus: 'unopenable', ...over,
});
let m: ReturnType<typeof mountComponent> | undefined;
afterEach(() => { m?.unmount(); m = undefined; });
const mount = (over: Record<string, unknown>) => {
  m = mountComponent(Page as never, { data: { unavailable: false, grants: [grant(over)] } } as never);
  return m!.target;
};
const cell = (t: HTMLElement, header: string) => {
  const i = [...t.querySelectorAll('thead th')].findIndex((th) => th.textContent?.trim().startsWith(header));
  expect(i, header).toBeGreaterThanOrEqual(0);
  return t.querySelectorAll('tbody tr:first-child td')[i] as HTMLElement;
};

describe('a described grant on My grants', () => {
  it('shows its words as text and says it is described', () => {
    const t = mount({ action: 'act.described', values: { act: HOSTILE }, maxUses: 3 });
    const c = cell(t, 'Values');
    expect(c.querySelector('[data-testid="described-words"]')!.textContent).toBe(HOSTILE);
    expect(c.querySelector('img, b')).toBeNull();
    // The caption is not repeated in every row; the page says once that these grants are described and not enforced.
    expect(c.textContent).not.toContain('Described in words');
    expect(t.querySelector('[data-testid="described-grants-note"]')!.textContent).toMatch(/not Amalit, decides whether an act fits them.*adds no permission the server enforces/);
    expect(c.querySelector('[data-testid="described-words"]')!.className).toContain('max-h-32');
    expect(cell(t, 'Expires').textContent).toContain('2027');
  });

  it('shows the uses left when the grant has a use limit, and only the count when it has none', () => {
    expect(cell(mount({ action: 'act.described', values: { act: 'x' }, maxUses: 5, useCount: 2 }), 'Uses').textContent).toMatch(/2.*3 left/);
    m!.unmount();
    expect(cell(mount({ maxUses: null, useCount: 2 }), 'Uses').textContent?.trim()).toBe('2');
  });
});

describe('several described grants on My grants', () => {
  it('each block is named by its own row, so a screen reader hears them apart (portal#3605)', () => {
    const app = { id: 'app-1', name: 'Acme', urn: 'hrn:app:acme' };
    const rows = [
      grant({ id: 'g1', action: 'act.described', values: { act: 'first words' }, app, appStatus: 'ok', createdAt: '2026-12-20T09:00:00Z' }),
      grant({ id: 'g2', action: 'act.described', values: { act: 'second words' }, app, appStatus: 'ok', createdAt: '2026-12-21T09:00:00Z' }),
    ];
    m = mountComponent(Page as never, { data: { unavailable: false, grants: rows } } as never);
    const names = [...m.target.querySelectorAll('[data-testid="described-words"]')].map((el) => el.getAttribute('aria-label'));
    expect(names).toHaveLength(2);
    for (const n of names) expect(n).toMatch(/^Described in words: Acme, requested /);
    expect(names[0]).not.toBe(names[1]);
  });
});

describe('described grants whose row names would otherwise be the same (portal#3605, LOCAL F1 and BLIND F5)', () => {
  const app = { id: 'app-1', name: 'Acme', urn: 'hrn:app:acme' };
  const described = (id: string, over: Record<string, unknown> = {}) =>
    grant({ id, action: 'act.described', values: { act: `words of ${id}` }, app, appStatus: 'ok', createdAt: '2026-12-21T09:00:00Z', ...over });
  const namesOf = (rows: unknown[]) => {
    m = mountComponent(Page as never, { data: { unavailable: false, grants: rows } } as never);
    return [...m.target.querySelectorAll('[data-testid="described-words"]')].map((el) => el.getAttribute('aria-label'));
  };

  it('two grants of one App requested in the same minute still get different names, numbered in the page order', () => {
    const names = namesOf([described('g1'), described('g2')]);
    expect(names[0]).toMatch(/^Described in words: Acme, requested .+ \(1 of 2\)$/);
    expect(names[1]).toMatch(/^Described in words: Acme, requested .+ \(2 of 2\)$/);
  });

  it('a name that is already unique is left as it is, and a grant that is not described is not counted', () => {
    const names = namesOf([described('g1'), described('g2', { createdAt: '2026-12-22T09:00:00Z' }), grant({ id: 'g3', app, appStatus: 'ok', createdAt: '2026-12-21T09:00:00Z' })]);
    expect(names).toHaveLength(2);
    for (const n of names) expect(n).not.toMatch(/\d+ of \d+/);
  });

  it('a grant with no readable request time is named by its App alone, not "Invalid Date"', () => {
    const names = namesOf([described('g1', { createdAt: 'not a date' })]);
    expect(names).toEqual(['Described in words: Acme']);
  });
});

describe('the numbering rule of "(n of m)" (portal#3614)', () => {
  // One rule: a name is numbered among ALL the user's described grants that would otherwise share it, in the order the server
  // returned them. A filter, a sort or another page changes which rows are on screen, never a row's number or its "of".
  const app = { id: 'app-1', name: 'Acme', urn: 'hrn:app:acme' };
  const described = (id: string, over: Record<string, unknown> = {}) =>
    grant({ id, action: 'act.described', values: { act: `words of ${id}` }, app, appStatus: 'ok', createdAt: '2026-12-21T09:00:00Z', ...over });
  const namesOf = (rows: unknown[]) => {
    m = mountComponent(Page as never, { data: { unavailable: false, grants: rows } } as never);
    return [...m.target.querySelectorAll('[data-testid="described-words"]')].map((el) => el.getAttribute('aria-label'));
  };
  const day = (i: number) => `2026-11-${String(i + 1).padStart(2, '0')}T09:00:00Z`;

  it('counts the data, not the visible rows: a twin on page 2 still counts in the "of" shown on page 1', () => {
    // 19 grants with different days, then two twins: the first twin is the last row of page 1 (20 rows), the second is on page 2.
    const rows = [...Array.from({ length: 19 }, (_, i) => described(`u${i}`, { createdAt: day(i) })), described('t1'), described('t2')];
    const names = namesOf(rows);
    expect(names).toHaveLength(20);
    expect(names[19]).toMatch(/\(1 of 2\)$/);
    expect(names.slice(0, 19).some((n) => /\d+ of \d+/.test(n ?? ''))).toBe(false);
  });

  // Each visible row as [its words, its name]: the words identify the grant, the name is what a screen reader hears.
  const visible = () => [...m!.target.querySelectorAll('tbody tr')].map((tr) => [
    tr.textContent?.match(/words of (\w+)/)?.[1], tr.querySelector('[data-testid="described-words"]')?.getAttribute('aria-label')?.match(/\((\d+ of \d+)\)$/)?.[1],
  ]);
  const twins = () => [described('t1', { reason: 'b' }), described('t2', { reason: 'a' }), described('other', { createdAt: '2026-12-22T09:00:00Z', reason: 'c' })];

  it('a search that hides the twin leaves the other twin "1 of 2", not "1 of 1"', async () => {
    namesOf(twins());
    const box = m!.target.querySelector('input[type="text"]') as HTMLInputElement;
    box.value = 'words of t2';
    box.dispatchEvent(new Event('input', { bubbles: true }));
    await tick(); await tick();
    expect(visible()).toEqual([['t2', '2 of 2']]);
  });

  it('sorting reverses the rows, not their numbers: t1 stays "1 of 2" and t2 "2 of 2"', async () => {
    namesOf(twins());
    expect(visible()).toEqual([['t1', '1 of 2'], ['t2', '2 of 2'], ['other', undefined]]);
    const th = [...m!.target.querySelectorAll('thead th')].find((x) => x.textContent?.trim().startsWith('Reason')) as HTMLElement;
    th.click();
    await tick(); await tick();
    expect(visible()).toEqual([['t2', '2 of 2'], ['t1', '1 of 2'], ['other', undefined]]);
  });

  it('the second page shows "2 of 2" for the twin whose partner is on the first page', async () => {
    const rows = [...Array.from({ length: 19 }, (_, i) => described(`u${i}`, { createdAt: day(i) })), described('t1'), described('t2')];
    namesOf(rows);
    const next = [...m!.target.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Next') as HTMLButtonElement;
    next.click();
    await tick(); await tick();
    expect(visible()).toEqual([['t2', '2 of 2']]);
  });

  it('three or more twins are numbered 1 of 3, 2 of 3 and 3 of 3', () => {
    const names = namesOf([described('g1'), described('g2'), described('g3')]);
    expect(names.map((n) => n?.match(/\((\d+ of \d+)\)$/)?.[1])).toEqual(['1 of 3', '2 of 3', '3 of 3']);
  });

  it('two grants with no readable request time are told apart by number: "Acme (1 of 2)" and "Acme (2 of 2)"', () => {
    const names = namesOf([described('g1', { createdAt: null }), described('g2', { createdAt: 'not a date' })]);
    expect(names).toEqual(['Described in words: Acme (1 of 2)', 'Described in words: Acme (2 of 2)']);
  });

  it('a mixed group: each name counts its own twins only, and the single stays unnumbered', () => {
    const names = namesOf([
      described('a1'), described('b1', { createdAt: '2026-12-22T09:00:00Z' }), described('a2'),
      described('c1', { app: { id: 'app-2', name: 'Beta', urn: 'hrn:app:beta' } }),
    ]);
    expect(names[0]).toMatch(/Acme, requested .+ \(1 of 2\)$/);
    expect(names[1]).not.toMatch(/\d+ of \d+/);
    expect(names[2]).toMatch(/Acme, requested .+ \(2 of 2\)$/);
    expect(names[3]).toMatch(/^Described in words: Beta, requested [^(]+$/);
  });

  it('two different Apps with the same name requested in one minute are told apart by number only (accepted, not disambiguated further)', () => {
    const names = namesOf([described('g1', { app: { id: 'app-1', name: 'Acme', urn: 'hrn:app:one' } }), described('g2', { app: { id: 'app-2', name: 'Acme', urn: 'hrn:app:two' } })]);
    expect(names[0]).toMatch(/\(1 of 2\)$/);
    expect(names[1]).toMatch(/\(2 of 2\)$/);
  });
});

describe('a described grant whose words cannot be read', () => {
  it('says so in the cell instead of showing JSON', () => {
    const t = mount({ action: 'act.described', values: { act: 5 } });
    expect(cell(t, 'Values').querySelector('[data-testid="described-words-unavailable"]')).not.toBeNull();
    expect(cell(t, 'Values').textContent).not.toContain('act:');
  });
});

describe('a node-ref grant on My grants is unchanged', () => {
  it('shows key: value text and no described wording', () => {
    const t = mount({});
    expect(cell(t, 'Values').textContent?.trim()).toBe('entryNode: n1');
    expect(t.querySelector('[data-testid="described-words"]')).toBeNull();
    expect(t.querySelector('[data-testid="described-grants-note"]')).toBeNull();
  });

  it('shows the uses left for a node-ref grant with a use limit too (the one change that is not about described grants)', () => {
    expect(cell(mount({ maxUses: 4, useCount: 1 }), 'Uses').textContent).toMatch(/1.*3 left/);
  });
});
