/**
 * portal#3158: the Agent's Boot prompt tab reports approval only. Serving is per App, and a signing
 * requirement belongs to that App's organisation, so no line here may say a revision is ready to
 * serve or name what workers get (hrn:node:hadronmemory.com:specs:cor:agt:040:09). Pin numbers are the issue's acceptance list.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { superValidate } from 'sveltekit-superforms/server';
import { zod4 } from 'sveltekit-superforms/adapters';
import { flushSync } from 'svelte';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import type { BootSourceView, CompiledView } from '$lib/server/boot-source';
import Page from './+page.svelte';
import { pageData } from './page-fixture';
import { bootStartSchema } from './schema';

const HELPER = 'Approval is one condition for serving. Where an organisation requires signing, a revision must also be signed.';
let mounted: Mounted<Record<string, unknown>> | null = null;
afterEach(() => { mounted?.unmount(); mounted = null; });

const approval = { state: 'NOT_APPROVED' as const, tone: 'neutral' as const, approval: null, canApprove: true };
const node = { id: 'n1', urn: 'hrn:node:ada:sys:boot:source', memoryId: 'sys', revision: 3, content: '# Boot', approval };
const compiled = (over: Partial<CompiledView> = {}): CompiledView => ({ id: 'c1', urn: 'hrn:node:ada:sys:boot:compiled', memoryId: 'sys', revision: 5, content: 'COMPILED', approvedRevision: 5, pending: false, lint: null, ...over });
const source = (c: CompiledView | null, noPointer = false): BootSourceView => ({ mode: 'source', node, compiled: c, ...(noPointer ? { noPointer: true } : {}) }) as BootSourceView;

async function open(bootSource: BootSourceView) {
  const data = await pageData('a', { mentionOnly: false });
  const bootStartForm = await superValidate({}, zod4(bootStartSchema), { id: 'bootStart:a', errors: false });
  mounted = mountComponent(Page as never, { data: { ...data, canManageAgent: true, bootSource, bootStartForm }, form: null } as never) as Mounted<Record<string, unknown>>;
  await tick();
  [...mounted.target.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === 'Boot prompt')!.click();
  await tick();
  return mounted.target;
}
const step4 = (root: HTMLElement) => root.querySelector<HTMLElement>('[data-boot-step="approve"]')!;
/** The tab's own prose, without the compiled prompt's bytes. */
const prose = (root: HTMLElement) => {
  const tab = root.querySelector<HTMLElement>('[data-boot-prompt-source]')!.cloneNode(true) as HTMLElement;
  tab.querySelectorAll('pre').forEach((p) => p.remove());
  return tab.textContent!.replace(/\s+/g, ' ');
};

const STATES: [string, BootSourceView, string][] = [
  ['pin 2: approved and current', source(compiled()), 'Revision 5 is approved.'],
  ['pin 3: pending, an older revision approved', source(compiled({ pending: true, approvedRevision: 2 })), 'Revision 5 is ready but not approved. Revision 2 is the latest approved revision.'],
  ['pin 4: pending, none approved', source(compiled({ pending: true, approvedRevision: null })), 'Revision 5 is ready but not approved.'],
  ['pin 4: nothing approved', source(compiled({ approvedRevision: null })), 'No compiled revision is approved yet.'],
  ['pin 4: not compiled', source(null, true), 'This source has not been compiled yet.'],
  ['pin 10: approval status unreadable', source(null), 'Couldn’t load the approval status of the compiled prompt.'],
];

describe('portal#3158 step 4 states approval, never serving', () => {
  it.each(STATES)('%s', async (_name, view, line) => {
    const root = await open(view);
    const paragraph = [...step4(root).querySelectorAll('p')].find((p) => p.textContent!.trim() === line);
    expect(paragraph, `a <p> reading "${line}"`).toBeTruthy();
    // Once under step 4, the same words in every state.
    expect(step4(root).textContent!.split(HELPER)).toHaveLength(2);
    expect(prose(root)).not.toMatch(/ready to serve|workers? (still )?(get|are)|are (not )?served/i);
    // Pin 9: the tab never says which revision is served.
    expect(prose(root)).not.toMatch(/revision \d+ is (being )?served|served revision/i);
  });

  it('the intro and the compile step carry the signing condition and claim nothing sooner', async () => {
    const root = await open(source(compiled()));
    expect(root.querySelector('[data-boot-intro]')!.textContent).toContain('an approved compiled revision can be served, where the App’s organisation does not require signing or the revision is also signed.');
    expect(root.querySelector('[data-boot-step="compile"]')!.textContent).toContain('A new revision is not used until it is approved.');
  });

  it('pin 6: the empty-source confirm says a source is created now and approval gates its use', async () => {
    const root = await open({ mode: 'legacy', canStart: true });
    [...root.querySelectorAll<HTMLButtonElement>('[data-boot-start] button')].find((b) => b.textContent!.trim() === 'Start a source')!.click();
    flushSync();
    expect(root.querySelector('[data-boot-start-confirm]')!.textContent!.trim()).toBe('This creates an empty source. A prompt compiled from it is not used until it is approved.');
  });
});
