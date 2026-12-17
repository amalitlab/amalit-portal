/** hadron-portal#3420: the App attachments section on the Info tab, mounted in the page. */
import { afterEach, describe, expect, it } from 'vitest';
import { superValidate } from 'sveltekit-superforms/server';
import { zod4 } from 'sveltekit-superforms/adapters';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import { setStubPage } from '$lib/test/stubs/app-stores';
import { submitEnhancedWithResult } from '$lib/test/stubs/app-forms';
import { navigationCalls, resetNavigationCalls } from '$lib/test/stubs/app-navigation';
import Page from './+page.svelte';
import { detachAppAttachmentSchema } from './schema';

const mounted: Array<Mounted<Record<string, unknown>>> = [];
afterEach(() => { while (mounted.length) mounted.pop()!.unmount(); resetNavigationCalls(); });
const settle = async () => { for (let i = 0; i < 6; i++) await tick(); };

async function dataFor(id: string) {
  return {
    graph: { id, urn: `hrn:mem:acme.com:${id}`, name: id, class: 'knowledge', visibility: 'ORGANIZATION', organizationId: 'org-1', tags: [], agent: null, createdAt: '2026-09-01T00:00:00Z', updatedAt: '2026-09-02T00:00:00Z' },
    org: null, ownerAttribution: null, personalAccess: null, nodesOff: true,
    appAttachments: { state: 'ok', total: 1, rows: [{ linkHandle: `handle-${id}`, active: true, createdAt: '2026-12-01T00:00:00Z', attachedByHandle: 'rae', app: { id: 'a1', name: 'Docs bot', urn: 'hrn:app:acme.com:docs-bot' } }] },
    detachAppForm: await superValidate({}, zod4(detachAppAttachmentSchema), { id: `detachAppAttachment:${id}`, errors: false }),
  };
}
async function mountOn(id: string, form: unknown = null) {
  setStubPage(`http://localhost/app/memories/${id}/info`, { id });
  const props = reactiveProps<Record<string, unknown>>({ data: await dataFor(id), form });
  const m = mountComponent(Page as never, props as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  await settle();
  return { ...m, props };
}
const detachForm = (t: HTMLElement) => t.querySelector<HTMLFormElement>('form[action="?/detachApp"]')!;

describe('App attachments on the Info page', () => {
  it('a successful detach says so and reloads the page data, so the list is read again', async () => {
    const { target } = await mountOn('mem-A');
    const posted = await superValidate({}, zod4(detachAppAttachmentSchema), { id: 'detachAppAttachment:mem-A', errors: false });
    await submitEnhancedWithResult(detachForm(target), { type: 'success', status: 200, data: { form: { ...posted, valid: true, posted: true, data: { _kind: 'detachAppAttachment', linkHandle: 'handle-mem-A' }, message: { type: 'success', text: 'Attachment removed. The memory itself is unchanged.' } } } });
    await settle();
    expect(target.querySelector('[role=status]')?.textContent).toContain('Attachment removed');
    expect(navigationCalls.some((c) => c.fn === 'invalidateAll')).toBe(true);
  });

  it('moving to another memory drops the first memory’s outcome message', async () => {
    const { target, props } = await mountOn('mem-A');
    const posted = await superValidate({}, zod4(detachAppAttachmentSchema), { id: 'detachAppAttachment:mem-A', errors: false });
    await submitEnhancedWithResult(detachForm(target), { type: 'failure', status: 403, data: { form: { ...posted, valid: true, posted: true, data: { _kind: 'detachAppAttachment', linkHandle: 'handle-mem-A' }, message: { type: 'error', text: 'You can’t remove this attachment.' } } } });
    await settle();
    expect(target.querySelector('[role=alert]')?.textContent).toContain('You can’t remove this attachment.');
    // The route's page component is reused when [id] changes: only the data changes.
    props.data = await dataFor('mem-B');
    await settle();
    expect(target.textContent).not.toContain('You can’t remove this attachment.');
    expect(target.querySelector<HTMLInputElement>('form[action="?/detachApp"] input[name=linkHandle]')!.value).toBe('');
  });
});
