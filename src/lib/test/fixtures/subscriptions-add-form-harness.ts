// portal#3311: the REAL Subscriptions page (`/app/memories/[id]/subscriptions/+page.svelte`) with an
// organization already chosen in its Add form, mounted in real Chromium by
// scripts/test-subscriptions-add-form-layout.mjs. Synthetic data only: no server, nothing is
// subscribed. The runner aliases `$app/*` to the recorder stubs, as the client test lane does.
import { mount, unmount, type ComponentProps } from 'svelte';
import { superValidate } from 'sveltekit-superforms/server';
import { zod4 } from 'sveltekit-superforms/adapters';
import Page from '../../../routes/app/memories/[id]/subscriptions/+page.svelte';
import { memorySubscriptionSchema, memoryUnsubscribeSchema } from '../../../routes/app/memories/[id]/subscriptions/schema';

type PageProps = ComponentProps<typeof Page>;

/** The URN the chip must read; the runner looks for it by this exact text. */
export const ORG_URN = 'hrn:org:sample.org';
export const ORG_NAME = 'Sample Labs';

export async function mountSubscriptionsAddForm(target: HTMLElement) {
  const form = await superValidate({ orgId: 'org-1', role: 'READER' }, zod4(memorySubscriptionSchema), { errors: false });
  const unsubscribeForm = await superValidate({ orgId: '' }, zod4(memoryUnsubscribeSchema), { errors: false });
  // The page's own data type is not reproduced here: the shape the Add form reads is, and the
  // merged object is asserted once, as the other page harnesses do.
  const data = {
    graph: { name: 'Public memory', class: 'user', subscriptions: [] },
    form,
    unsubscribeForm,
    targets: [{ id: 'org-1', name: ORG_NAME, urn: ORG_URN }],
  };
  const props = { data, form: null } as unknown as PageProps;
  const component = mount(Page, { target, props });
  return () => unmount(component);
}
