/** portal#3743: a refused invitation lookup is not "Invitation not found". */
import { describe, expect, it, vi } from 'vitest';
import { render } from 'svelte/server';
vi.mock('$app/state', () => ({
  get page() {
    return { url: new URL('http://localhost/invite/s'), params: {}, route: { id: null }, status: 200, error: null, data: {}, form: null };
  },
}));
vi.mock('$app/stores', async () => {
  const { readable } = await import('svelte/store');
  return { page: readable({ url: new URL('http://localhost/invite/s'), params: {}, route: { id: null }, status: 200, error: null, data: {}, form: null }) };
});
vi.mock('$app/environment', () => ({ browser: false, dev: false, building: false, version: 'test' }));
vi.mock('$app/forms', () => ({ enhance: () => ({}) }));
vi.mock('$app/navigation', () => ({ goto: vi.fn(), invalidateAll: vi.fn() }));
vi.mock('$env/dynamic/public', () => ({ env: {} }));

import { superValidate } from 'sveltekit-superforms/server';
import { zod4 } from 'sveltekit-superforms/adapters';
import { acceptInvitationSchema, inviteEmailSchema } from './schema';
import Page from './+page.svelte';

const WAIT = 'Too many tries from your connection. Please try again in 12 minutes.';

async function renderInvite(data: Record<string, unknown>) {
  const acceptForm = await superValidate({}, zod4(acceptInvitationSchema), { errors: false });
  const form = await superValidate({}, zod4(inviteEmailSchema), { errors: false });
  const props = {
      data: { invitation: null, isSignedIn: false, slug: 's', providers: { google: true, apple: false, github: false }, acceptForm, form, rateLimited: null, ...data },
      form: null,
  };
  return render(Page as never, { props: props as never }).body;
}

describe('invite page when the lookup was refused for too many requests', () => {
  it('shows the wait, not "Invitation not found"', async () => {
    const html = await renderInvite({ rateLimited: WAIT });
    expect(html).toContain(WAIT);
    expect(html).not.toContain('Invitation not found');
    expect(html).not.toContain('may be invalid or expired');
  });

  it('says to try again later, not "a moment", and that the link is fine (portal#3745)', async () => {
    const html = await renderInvite({ rateLimited: WAIT });
    expect(html).toContain('Please try again later');
    expect(html).not.toContain('Please wait a moment');
    expect(html).toContain('Your invitation link is not the problem. Open it again after that time.');
  });

  it('a lookup that found nothing does not say the link is fine (portal#3745)', async () => {
    const html = await renderInvite({ rateLimited: null });
    expect(html).not.toContain('Your invitation link is not the problem');
  });

  it('announces it as an alert, and keeps a way home', async () => {
    const html = await renderInvite({ rateLimited: WAIT });
    expect(html).toMatch(/role="alert"|aria-live/);
    expect(html).toContain('href="/"');
  });

  it('a lookup that simply found nothing still says not found', async () => {
    const html = await renderInvite({ rateLimited: null });
    expect(html).toContain('Invitation not found');
    expect(html).not.toContain('Too many tries');
  });
});
