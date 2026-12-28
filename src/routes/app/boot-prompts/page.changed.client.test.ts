/**
 * portal#3730: the "Changed since the last compile" column and the Parts view, mounted for real. Unknown is its own word and never
 * "unchanged"; a prompt the server said nothing about is blank; a server without the field shows no column, no help text and no Parts button;
 * the Parts view is a tree, names what the page could read and says "Not named here" for the rest, takes focus when it opens and closes.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import { rawPageProps } from '$lib/test/rawPageProps.svelte';
import Page from './+page.svelte';

const mounted: Mounted<any>[] = [];
afterEach(() => { while (mounted.length) mounted.pop()!.unmount(); });

const row = (id: string, over: Record<string, unknown> = {}) => ({
  key: `agent:${id}`, kind: 'agent', agent: { id, urn: `hrn:agent:example.com:${id}`, name: `Agent ${id}` }, app: null, worker: null,
  pointer: `n${id}`, serve: null, leftOut: null,
  compiled: { id: `n${id}`, urn: `hrn:node:example.com:boot:n${id}`, loc: 'boot:compiled', revision: 4, approval: 'approved', approvedRevision: 4 },
  ...over,
});
const mount = async (data: Record<string, unknown>, form: unknown = null) => {
  const m = mountComponent(Page as never, reactiveProps<Record<string, unknown>>({
    data: { rows: [], complete: true, signing: false, signedNodes: {}, maxSelected: 100, changesServed: true, changes: {}, ...data }, form,
  }) as never);
  mounted.push(m); await tick(4); return m;
};
const cells = (m: Mounted<any>) => [...m.target.querySelectorAll<HTMLElement>('[data-testid=boot-bulk-row]')].map((r) => r.querySelector<HTMLElement>('[data-testid=boot-bulk-changed]'));
const rowOf = (m: Mounted<any>, key: string) => m.target.querySelector<HTMLElement>(`[data-testid=boot-bulk-row][data-key="${key}"]`)!;

describe('the column', () => {
  it('shows changed, unchanged and unknown as three different words, each on its own row', async () => {
    const m = await mount({
      rows: [row('a'), row('b'), row('c')],
      changes: { na: 'changed', nb: 'unchanged', nc: 'unknown' },
    });
    expect(m.target.querySelector('[data-testid=boot-bulk-changed-help]')!.textContent).toContain('Changed since the last compile');
    expect(cells(m).map((c) => [c?.textContent?.trim(), c?.getAttribute('data-change')])).toEqual([['Changed', 'changed'], ['Unchanged', 'unchanged'], ['Unknown', 'unknown']]);
  });

  it('a prompt the server said nothing about is blank, not unchanged, and has no Parts button', async () => {
    const m = await mount({ rows: [row('a'), row('b')], changes: { na: 'unchanged' } });
    expect(cells(m).map((c) => c?.textContent?.trim() ?? null)).toEqual(['Unchanged', null]);
    expect(rowOf(m, 'agent:b').querySelector('[data-testid=boot-bulk-parts-open]')).toBeNull();
    expect(rowOf(m, 'agent:b').textContent).not.toContain('Unchanged');
    expect(rowOf(m, 'agent:b').textContent).not.toContain('Unknown');
  });

  it('a row left out has no value even where an entry exists for its id', async () => {
    const m = await mount({ rows: [row('a', { leftOut: 'pointer-elsewhere' })], changes: { na: 'changed' } });
    expect(cells(m)).toEqual([null]);
    expect(rowOf(m, 'agent:a').querySelector('[data-testid=boot-bulk-parts-open]')).toBeNull();
  });

  it('explains the three words once, under the lead', async () => {
    const m = await mount({ rows: [row('a')], changes: { na: 'changed' } });
    const help = m.target.querySelector('[data-testid=boot-bulk-changed-help]')!.textContent!;
    expect(help).toContain('Unknown means the page could not tell, and is never unchanged');
    expect(help).toContain('A blank means there is no answer');
  });

  it('a server without the field: no column, no help, no Parts button, and nothing else changes', async () => {
    const m = await mount({ rows: [row('a')], changesServed: false, changes: {} });
    expect(m.target.textContent).not.toContain('Changed since the last compile');
    expect(m.target.querySelector('[data-testid=boot-bulk-changed-help]')).toBeNull();
    expect(m.target.querySelector('[data-testid=boot-bulk-row-changed]')).toBeNull();
    expect(m.target.querySelector('[data-testid=boot-bulk-parts-open]')).toBeNull();
    expect(m.target.querySelector('[data-testid=boot-bulk-row]')).not.toBeNull();
    expect(m.target.textContent).toContain('Approval');
  });

  it('the column appears when the server starts offering the field, without a reload of the page', async () => {
    const props = reactiveProps<Record<string, unknown>>({ data: { rows: [row('a')], complete: true, signing: false, signedNodes: {}, maxSelected: 100, changesServed: false, changes: {} }, form: null });
    const m = mountComponent(Page as never, props as never); mounted.push(m); await tick(4);
    expect(m.target.querySelector('[data-testid=boot-bulk-changed-help]')).toBeNull();
    props.data = { ...props.data as object, changesServed: true, changes: { na: 'changed' } } as never;
    flushSync(); await tick(4);
    expect(m.target.querySelector('[data-testid=boot-bulk-changed-help]')).not.toBeNull();
    expect(cells(m)[0]?.textContent?.trim()).toBe('Changed');
  });
});

describe('on a phone', () => {
  it('the value and the Parts button ride in the Prompt cell, because the column is not shown there', async () => {
    const m = await mount({ rows: [row('a'), row('b')], changes: { na: 'changed' } });
    const phone = rowOf(m, 'agent:a').querySelector<HTMLElement>('[data-testid=boot-bulk-row-changed]')!;
    expect(phone.textContent).toBe('Changed');
    expect(phone.closest('.md\\:hidden')).not.toBeNull();
    expect(phone.parentElement!.querySelector('form[action="?/parts"]')).not.toBeNull();
    // a blank has no phone line either
    expect(rowOf(m, 'agent:b').querySelector('[data-testid=boot-bulk-row-changed]')).toBeNull();
    // and leaves no empty wrapper behind: only the role line is phone-only in a blank row, and the role line and the value line in the other
    expect(rowOf(m, 'agent:b').querySelectorAll('.md\\:hidden')).toHaveLength(1);
    expect(rowOf(m, 'agent:a').querySelectorAll('.md\\:hidden')).toHaveLength(2);
  });
});

describe('the Parts button', () => {
  it('posts the compiled prompt id to the parts action, and nothing else', async () => {
    const m = await mount({ rows: [row('a')], changes: { na: 'changed' } });
    const f = rowOf(m, 'agent:a').querySelector<HTMLFormElement>('form[action="?/parts"]')!;
    expect(f.method.toLowerCase()).toBe('post');
    expect([...f.elements].filter((e) => (e as HTMLInputElement).name).map((e) => [(e as HTMLInputElement).name, (e as HTMLInputElement).value])).toEqual([['nodeId', 'na']]);
    const b = f.querySelector('button')!;
    expect(b.textContent?.trim()).toBe('Parts');
    expect(b.getAttribute('aria-label')).toContain('Parts');
    expect(b.getAttribute('aria-label')).toContain('Agent a');
  });
});

describe('the Parts view', () => {
  const parts = [
    { order: 0, parent: null, kind: 'source', revNo: 9, change: 'unchanged', node: { urn: 'hrn:node:example.com:boot:source', loc: 'boot:source' } },
    { order: 1, parent: 0, kind: 'include', revNo: 2, change: 'changed', node: { urn: 'hrn:node:example.com:rules:one', loc: 'rules:one' } },
    { order: 2, parent: 1, kind: 'include', revNo: 3, change: 'unknown', node: null },
  ];
  const open = (view: unknown) => mount({ rows: [row('a')], changes: { na: 'changed' } }, { parts: view });
  const withNames = (v: Record<string, unknown>) => ({ namesComplete: true, ...v });

  it('lists the parts as a tree, each with its kind, name, revision and state', async () => {
    const m = await open(withNames({ state: 'parts', nodeId: 'na', change: 'changed', revNo: 7, parts }));
    const root = m.target.querySelector('[data-testid=boot-bulk-parts]')!;
    expect(root.querySelector('h2')!.textContent).toContain('Parts of Agent a');
    expect(root.querySelector('[data-testid=boot-bulk-parts-summary]')!.textContent).toContain('Changed, as of the last compile, revision 7.');
    const items = [...root.querySelectorAll<HTMLElement>('[data-testid=boot-bulk-part]')];
    expect(items.map((i) => i.getAttribute('data-change'))).toEqual(['unchanged', 'changed', 'unknown']);
    // nested: the second part sits inside the first, the third inside the second
    expect(items[0]!.contains(items[1]!)).toBe(true);
    expect(items[1]!.contains(items[2]!)).toBe(true);
    expect(items[1]!.textContent).toContain('Include');
    expect(items[1]!.textContent).toContain('rules:one');
    expect(items[1]!.textContent).toContain('revision 2');
    expect(root.textContent).toContain('hrn:node:example.com:rules:one');
  });

  it('a part the page could not read is "Not named here", with no name and no URN', async () => {
    const m = await open(withNames({ state: 'parts', nodeId: 'na', change: 'unknown', revNo: 1, parts }));
    const unnamed = [...m.target.querySelectorAll<HTMLElement>('[data-testid=boot-bulk-part]')][2]!;
    expect(unnamed.textContent).toContain('Not named here');
    expect(unnamed.textContent).toContain('Unknown');
    expect(unnamed.textContent).not.toContain('hrn:');
  });

  it('takes focus when it opens, so it is announced and a keyboard user is not left searching', async () => {
    const m = await open(withNames({ state: 'parts', nodeId: 'na', change: 'changed', revNo: 7, parts }));
    await tick(4);
    expect(document.activeElement).toBe(m.target.querySelector('#boot-bulk-parts-title'));
  });

  it('closes, and the list stays', async () => {
    const m = await open(withNames({ state: 'parts', nodeId: 'na', change: 'changed', revNo: 7, parts }));
    (m.target.querySelector('[data-testid=boot-bulk-parts-close]') as HTMLElement).click();
    flushSync(); await tick(3);
    expect(m.target.querySelector('[data-testid=boot-bulk-parts]')).toBeNull();
    expect(m.target.querySelector('[data-testid=boot-bulk-row]')).not.toBeNull();
  });

  it('Close closes the view and Parts opens it again, with the form answer a plain object as SvelteKit passes it (QA: a $state copy of it never equals the original)', async () => {
    // Not through reactiveProps or pageProps: they wrap the answer in a proxy, which hid this once.
    const props = rawPageProps({ rows: [row('a'), row('b')], complete: true, signing: false, signedNodes: {}, maxSelected: 100, changesServed: true, changes: { na: 'changed', nb: 'unchanged' } });
    props.form = { parts: { state: 'none', nodeId: 'na' } };
    const m = mountComponent(Page as never, props as never);
    mounted.push(m); await tick(4);
    const view = () => m.target.querySelector('[data-testid=boot-bulk-parts]');
    const close = async () => { (m.target.querySelector('[data-testid=boot-bulk-parts-close]') as HTMLElement).click(); flushSync(); await tick(3); };
    expect(view()).not.toBeNull();
    await close();
    expect(view()).toBeNull();
    // a second Parts answer, for the same prompt and for another one, each opens its own view
    props.form = { parts: { state: 'none', nodeId: 'na' } };
    flushSync(); await tick(3);
    expect(view()).not.toBeNull();
    await close();
    expect(view()).toBeNull();
    props.form = { parts: { state: 'failed', nodeId: 'nb' } };
    flushSync(); await tick(3);
    expect(view()!.textContent).toContain('could not be read');
    // the list is untouched throughout
    expect(m.target.querySelectorAll('[data-testid=boot-bulk-row]')).toHaveLength(2);
  });

  it.each([
    ['none', 'boot-bulk-parts-none', 'The server has no parts to show for this prompt.'],
    ['too-large', 'boot-bulk-parts-too-large', 'too many parts to list here'],
    ['failed', 'boot-bulk-parts-failed', 'could not be read'],
  ])('says the %s answer in its own words, and shows no tree', async (state, testid, text) => {
    const m = await open({ state, nodeId: 'na' });
    expect(m.target.querySelector(`[data-testid=${testid}]`)!.textContent).toContain(text);
    expect(m.target.querySelector('[data-testid=boot-bulk-part]')).toBeNull();
  });

  it('a recorded prompt with no parts says so', async () => {
    const m = await open(withNames({ state: 'parts', nodeId: 'na', change: 'unchanged', revNo: 1, parts: [] }));
    expect(m.target.querySelector('[data-testid=boot-bulk-parts-empty]')!.textContent).toContain('recorded no parts');
  });

  it('an unknown prompt with no parts says there is no usable compile record, not that none were recorded', async () => {
    const m = await open(withNames({ state: 'parts', nodeId: 'na', change: 'unknown', revNo: null, parts: [] }));
    const text = m.target.querySelector('[data-testid=boot-bulk-parts-empty]')!.textContent!;
    expect(text).toContain('no usable compile record');
    expect(text).not.toContain('recorded no parts');
  });

  it('invents no revision: a null revision says none is recorded, and a part without one shows none', async () => {
    const noRev = [{ order: 0, parent: null, kind: 'source', revNo: null, change: 'unknown', node: null }];
    const m = await open(withNames({ state: 'parts', nodeId: 'na', change: 'unknown', revNo: null, parts: noRev }));
    const root = m.target.querySelector('[data-testid=boot-bulk-parts]')!;
    expect(root.querySelector('[data-testid=boot-bulk-parts-summary]')!.textContent).toContain('No compile revision is recorded.');
    expect(root.textContent).not.toContain('revision 0');
    expect(root.querySelector('[data-testid=boot-bulk-part]')!.textContent).not.toContain('revision');
  });

  it('says when some names could not be read, and not when all were', async () => {
    let m = await open({ state: 'parts', nodeId: 'na', change: 'changed', revNo: 7, parts, namesComplete: false });
    expect(m.target.querySelector('[data-testid=boot-bulk-parts-names-incomplete]')!.textContent).toContain('Open the parts again');
    m.unmount(); mounted.pop();
    m = await open({ state: 'parts', nodeId: 'na', change: 'changed', revNo: 7, parts, namesComplete: true });
    expect(m.target.querySelector('[data-testid=boot-bulk-parts-names-incomplete]')).toBeNull();
  });

  it('separates a part\'s kind, name, revision and state', async () => {
    const m = await open(withNames({ state: 'parts', nodeId: 'na', change: 'changed', revNo: 7, parts }));
    const first = m.target.querySelector('[data-testid=boot-bulk-part]')!;
    expect(first.querySelector('div')!.textContent!.replace(/\s+/g, ' ')).toMatch(/Source · boot:source · revision 9 · Unchanged/);
  });

  it('is absent until a parts answer arrives', async () => {
    const m = await mount({ rows: [row('a')], changes: { na: 'changed' } });
    expect(m.target.querySelector('[data-testid=boot-bulk-parts]')).toBeNull();
  });
});
