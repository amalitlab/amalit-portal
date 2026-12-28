/**
 * portal#3711: the bulk page. Selection, what the Compile and Review forms send, each result state in its row, the review step with its one
 * Approve, and the signing line. Mounted for real: a server render never runs the selection.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import Page from './+page.svelte';

const mounted: Mounted<any>[] = [];
afterEach(() => { while (mounted.length) mounted.pop()!.unmount(); });

const row = (id: string, approval: string, over: Record<string, unknown> = {}) => ({
  key: `agent:${id}`, kind: 'agent', agent: { id, urn: `hrn:agent:example.com:${id}`, name: `Agent ${id}` }, app: null, worker: null,
  pointer: `n${id}`, serve: null, leftOut: null,
  compiled: { id: `n${id}`, urn: `hrn:node:example.com:boot:n${id}`, loc: 'boot:compiled', revision: 4, approval, approvedRevision: approval === 'never' ? null : 2 },
  ...over,
});
const mount = async (data: Record<string, unknown>, form: unknown = null) => {
  const m = mountComponent(Page as never, reactiveProps<Record<string, unknown>>({
    data: { rows: [], complete: true, signing: false, signedNodes: {}, maxSelected: 100, ...data }, form,
  }) as never);
  mounted.push(m); await tick(4); return m;
};
const boxes = (m: Mounted<any>) => [...m.target.querySelectorAll<HTMLInputElement>('input[data-testid=boot-bulk-select]')];
const sent = (m: Mounted<any>) => [...m.target.querySelectorAll<HTMLInputElement>('form input[name=key]')].map((i) => i.value);
const click = async (el: Element) => { (el as HTMLElement).click(); flushSync(); await tick(2); };

describe('selection', () => {
  it('sends exactly the ticked rows, and "Select all not approved" ticks the rest', async () => {
    const m = await mount({ rows: [row('a', 'never'), row('b', 'approved'), row('c', 'changed')] });
    expect(m.target.querySelector<HTMLButtonElement>('[data-testid=boot-bulk-compile]')!.disabled).toBe(true);
    await click(boxes(m)[1]!);
    expect(sent(m)).toEqual(['agent:b']);
    await click(m.target.querySelector('[data-testid=boot-bulk-select-unapproved]')!);
    expect(sent(m).sort()).toEqual(['agent:a', 'agent:c']);
    expect(m.target.querySelector('[data-testid=boot-bulk-count]')!.textContent).toContain('2 selected');
  });

  it('a row left out has no checkbox and says why', async () => {
    const m = await mount({ rows: [row('a', 'never', { leftOut: 'pointer-elsewhere' })] });
    expect(boxes(m)).toHaveLength(0);
    expect(m.target.textContent).toContain('pointer names another node');
  });
});

describe('select all', () => {
  it('never selects more rows than a request may carry, and says so', async () => {
    const m = await mount({ rows: ['a', 'b', 'c', 'd'].map((i) => row(i, 'never')), maxSelected: 3 });
    await click(m.target.querySelector('[data-testid=boot-bulk-select-unapproved]')!);
    expect(sent(m)).toHaveLength(3);
    expect(m.target.querySelector('[data-testid=boot-bulk-capped]')!.textContent).toContain('first 3');
  });
});

describe('results', () => {
  it('shows each outcome in its own row', async () => {
    const outcomes = [
      { key: 'agent:a', state: 'approved', revision: 4, text: 'Revision 4 approved.' },
      { key: 'agent:b', state: 'refused', status: 403, text: 'Only whoever manages this Agent can approve.' },
      { key: 'agent:c', state: 'changed', text: 'This prompt changed after you read it, so nothing was approved.' },
      { key: 'agent:d', state: 'no-change', revision: 5, text: 'No change: revision 5 has the same text and stays approved.' },
      { key: 'agent:e', state: 'skipped', text: 'Not offered to you.' },
    ];
    const m = await mount({ rows: ['a', 'b', 'c', 'd', 'e'].map((i) => row(i, 'never')) }, { outcomes });
    const got = [...m.target.querySelectorAll('[data-testid=boot-bulk-result]')].map((e) => e.getAttribute('data-state'));
    expect(got).toEqual(['approved', 'refused', 'changed', 'no-change', 'skipped']);
    // QA: the same answers are in the live region, by name, whatever the table's Result column shows.
    const region = m.target.querySelector('[data-testid=boot-bulk-status]')!;
    const items = [...region.querySelectorAll('[data-testid=boot-bulk-summary-item]')];
    expect(items.map((i) => i.getAttribute('data-state'))).toEqual(got);
    expect(items[1]!.textContent).toContain('Agent b');
    expect(items[1]!.textContent).toContain('Only whoever manages this Agent');
    expect(region.querySelector('[data-testid=boot-bulk-summary] p')!.textContent).toBe('1 approved, 1 refused, 1 changed after review, 1 no change, 1 skipped');
  });
});

describe('review', () => {
  const review = [
    { key: 'agent:a', nodeId: 'na', revision: 4, approvedRevision: 2, beforeUnreadable: false, kind: 'agent', agent: { name: 'Agent a', urn: null }, app: null, worker: null,
      compiledUrn: 'hrn:node:example.com:boot:na', text: 'new', diff: { state: 'diff', changed: true, lines: [{ kind: 'removed', text: 'old' }, { kind: 'added', text: 'new' }] } },
    { key: 'agent:b', nodeId: 'nb', revision: 4, approvedRevision: null, beforeUnreadable: false, kind: 'agent', agent: { name: 'Agent b', urn: null }, app: null, worker: null,
      compiledUrn: 'hrn:node:example.com:boot:nb', text: 'whole text of b', diff: null },
  ];

  it('shows every selected prompt on one page with one Approve, pinned to the revision shown', async () => {
    const m = await mount({ rows: [row('a', 'changed'), row('b', 'never')] }, { review });
    expect(m.target.querySelectorAll('[data-testid=boot-bulk-review-item]')).toHaveLength(2);
    expect(m.target.querySelectorAll('[data-testid=boot-bulk-approve]')).toHaveLength(1);
    expect([...m.target.querySelectorAll<HTMLInputElement>('input[name=pick]')].map((i) => i.value)).toEqual(['agent:a|na|4', 'agent:b|nb|4']);
    expect(m.target.querySelector('[data-testid=boot-bulk-diff]')!.textContent).toContain('new');
    expect(m.target.querySelector('[data-testid=boot-bulk-text]')!.textContent).toBe('whole text of b');
  });

  it('with nothing to approve there is no Approve button', async () => {
    const m = await mount({ rows: [row('a', 'approved')] }, { review: [] });
    expect(m.target.querySelector('[data-testid=boot-bulk-approve]')).toBeNull();
  });
});

describe('signing', () => {
  it('where signing is on, an approved and unsigned prompt says it is not served and offers its own request', async () => {
    const m = await mount({ rows: [row('a', 'approved'), row('b', 'approved')], signing: true, signedNodes: { na: false, nb: true } });
    expect(m.target.querySelectorAll('[data-testid=boot-bulk-unsigned]')).toHaveLength(1);
    expect(m.target.querySelectorAll('form[action="?/sign"]')).toHaveLength(1);
  });
  it('where signing is off, nothing about signing appears', async () => {
    const m = await mount({ rows: [row('a', 'approved')], signing: false });
    expect(m.target.querySelector('[data-testid=boot-bulk-unsigned]')).toBeNull();
  });
});

describe('a failed read', () => {
  it('says the list may be short and does not claim there are no prompts', async () => {
    const m = await mount({ rows: [], complete: false });
    expect(m.target.querySelector('[data-testid=boot-bulk-incomplete]')).not.toBeNull();
    expect(m.target.querySelector('[data-testid=boot-bulk-empty]')).toBeNull();
  });
});
