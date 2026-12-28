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

  it('a shared pointer says it is shared, not that it is elsewhere', async () => {
    const m = await mount({ rows: [row('a', 'never', { leftOut: 'pointer-shared' })] });
    expect(m.target.textContent).toContain('shares its prompt with another row');
    expect(m.target.textContent).not.toContain('names another node');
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
    // QA: the answers are in view whatever the Result column shows: the count line in the live region, each row by name under it.
    const region = m.target.querySelector('[data-testid=boot-bulk-status]')!;
    const items = [...m.target.querySelectorAll('[data-testid=boot-bulk-summary-item]')];
    expect(items.map((i) => i.getAttribute('data-state'))).toEqual(got);
    expect(items[1]!.textContent).toContain('Agent b');
    expect(items[1]!.textContent).toContain('Only whoever manages this Agent');
    expect(region.querySelector('[data-testid=boot-bulk-summary-line]')!.textContent).toBe('5 answered: 1 approved, 1 refused, 1 changed after review, 1 no change, 1 skipped');
    // BLIND: a live region that read every row would run long at 100 rows; it announces the count line only.
    expect(region.querySelectorAll('[data-testid=boot-bulk-summary-item]')).toHaveLength(0);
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

const named = (id: string, name: string, over: Record<string, unknown> = {}) => row(id, 'never', { agent: { id, urn: `hrn:agent:example.com:${id}`, name }, ...over });
const filterTo = async (m: Mounted<any>, text: string) => {
  const input = m.target.querySelector<HTMLInputElement>('input[type=text]')!;
  input.value = text;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  flushSync(); await tick(3);
};

describe('portal#3714: selection and the filter', () => {
  it('"Select all not approved" takes the rows the search shows, not the whole list', async () => {
    const m = await mount({ rows: [named('a', 'Alpha'), named('b', 'Beta'), named('c', 'Alphonse')] });
    await filterTo(m, 'Alp');
    await click(m.target.querySelector('[data-testid=boot-bulk-select-unapproved]')!);
    expect(sent(m).sort()).toEqual(['agent:a', 'agent:c']);
  });

  it('a pick the search hides is counted and named as hidden, not lost', async () => {
    const m = await mount({ rows: [named('a', 'Alpha'), named('b', 'Beta')] });
    await click(boxes(m).find((b) => b.getAttribute('aria-label')!.includes('Beta'))!);
    await filterTo(m, 'Alp');
    const count = m.target.querySelector('[data-testid=boot-bulk-count]')!.textContent!;
    expect(count).toContain('1 selected');
    expect(count).toContain('1 not shown');
  });

  it('Clear drops the cap note, and a tick past the cap says it was not taken', async () => {
    const m = await mount({ rows: ['a', 'b', 'c', 'd'].map((i) => row(i, 'never')), maxSelected: 2 });
    await click(m.target.querySelector('[data-testid=boot-bulk-select-unapproved]')!);
    expect(m.target.querySelector('[data-testid=boot-bulk-capped]')).not.toBeNull();
    await click([...m.target.querySelectorAll('button')].find((b) => b.textContent!.trim() === 'Clear')!);
    expect(m.target.querySelector('[data-testid=boot-bulk-capped]')).toBeNull();
    await click(boxes(m)[0]!); await click(boxes(m)[1]!); await click(boxes(m)[2]!);
    expect(sent(m)).toHaveLength(2);
    expect(m.target.querySelector('[data-testid=boot-bulk-capped]')!.textContent).toContain('2');
  });
});

describe('portal#3714: select all keeps what the search hides', () => {
  it('a hidden pick survives "Select all not approved", and the shown rows come in table order', async () => {
    const m = await mount({ rows: [named('a', 'Alpha'), named('b', 'Beta'), named('c', 'Alphonse')] });
    await click(boxes(m).find((b) => b.getAttribute('aria-label')!.includes('Beta'))!);
    await filterTo(m, 'Alp');
    await click(m.target.querySelector('[data-testid=boot-bulk-select-unapproved]')!);
    expect(sent(m)).toEqual(['agent:b', 'agent:a', 'agent:c']);
    expect(m.target.querySelector('[data-testid=boot-bulk-count]')!.textContent).toContain('1 not shown');
  });
});

describe('portal#3714: the review step', () => {
  const item = (key: string, over: Record<string, unknown> = {}) => ({
    key, nodeId: `n-${key}`, revision: 4, approvedRevision: null, beforeUnreadable: false, kind: 'agent',
    agent: { name: 'Agent a', urn: null }, app: null, worker: null, compiledUrn: `hrn:node:example.com:boot:${key}`, text: 'text', diff: null, ...over,
  });
  const pickValues = (m: Mounted<any>) => [...m.target.querySelectorAll<HTMLInputElement>('input[name=pick]')].filter((i) => i.checked).map((i) => i.value);

  it('names the role and the App in words, so an Agent and its install read differently', async () => {
    const m = await mount({ rows: [] }, { review: [item('agent:a'), item('app:p1:a', { kind: 'app', app: { name: 'App one', urn: null } })] });
    const text = [...m.target.querySelectorAll('[data-testid=boot-bulk-review-item]')].map((e) => e.textContent!.replace(/\s+/g, ' '));
    expect(text[0]).toContain('Agent');
    expect(text[1]).toContain('App install');
    expect(text[1]).toContain('App one');
    // The separator keeps its spaces: Svelte trims one at the start of an {#if}.
    expect(m.target.querySelectorAll('[data-testid=boot-bulk-review-role]')[1]!.textContent).toBe('App install · App one');
  });

  it('says how many it will approve, and a prompt can be left out of the approval', async () => {
    const m = await mount({ rows: [] }, { review: [item('agent:a'), item('agent:b')] });
    const button = () => m.target.querySelector('[data-testid=boot-bulk-approve]') as HTMLButtonElement;
    expect(button().textContent).toContain('2');
    expect(pickValues(m)).toHaveLength(2);
    await click(m.target.querySelector('input[name=pick]')!);
    expect(button().textContent).toContain('1');
    expect(pickValues(m)).toHaveLength(1);
    await click(m.target.querySelectorAll('input[name=pick]')[1]!);
    expect(button().disabled).toBe(true);
  });
});

describe('portal#3714: the list on a phone', () => {
  it('a row says its role and App under its name, so an Agent and its install do not read alike', async () => {
    const rows = [named('a', 'Same'), named('p', 'Same', { key: 'app:p1:p', kind: 'app', app: { id: 'p1', urn: null, name: 'App one' } })];
    const m = await mount({ rows });
    const lines = [...m.target.querySelectorAll('[data-testid=boot-bulk-row-role]')].map((e) => e.textContent);
    expect(lines).toEqual(['Agent', 'App install · App one']);
  });
});

describe('portal#3714: the outcome summary', () => {
  it('counts per state across many rows, from one text per state', async () => {
    const outcomes = [
      ...['a', 'b', 'c'].map((i) => ({ key: `agent:${i}`, state: 'approved', revision: 4, text: 'ok' })),
      ...['d', 'e'].map((i) => ({ key: `agent:${i}`, state: 'refused', status: 403, text: 'no' })),
      { key: 'agent:f', state: 'unconfirmed', text: 'lost' },
      { key: 'agent:g', state: 'unread', text: 'not read' },
    ];
    const m = await mount({ rows: ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((i) => row(i, 'never')) }, { outcomes });
    expect(m.target.querySelector('[data-testid=boot-bulk-summary-line]')!.textContent).toBe('7 answered: 3 approved, 2 refused, 1 not confirmed, 1 not read');
  });

  it('a row that is no longer listed is not named by its raw key', async () => {
    const m = await mount({ rows: [] }, { outcomes: [{ key: 'agent:gone', state: 'skipped', text: 'Not offered to you.' }] });
    const t = m.target.querySelector('[data-testid=boot-bulk-summary-item]')!.textContent!;
    expect(t).not.toContain('agent:gone');
    expect(t).toContain('no longer listed');
  });

  it('two rows with one name are told apart by role and App', async () => {
    const rows = [named('a', 'Same'), named('p', 'Same', { key: 'app:p1:p', kind: 'app', app: { id: 'p1', urn: null, name: 'App one' } })];
    const outcomes = rows.map((r) => ({ key: r.key, state: 'built', revision: 5, text: 'Built' }));
    const m = await mount({ rows }, { outcomes });
    const items = [...m.target.querySelectorAll('[data-testid=boot-bulk-summary-item]')].map((e) => e.textContent!);
    expect(items[0]).not.toBe(items[1]);
    expect(items[1]).toContain('App one');
  });
});
