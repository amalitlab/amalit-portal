import { beforeEach, expect, it } from 'vitest';
import { flushSync } from 'svelte';
import { superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import { mountComponent, tick } from '$lib/test/mountComponent';
import { setStubPage } from '$lib/test/stubs/app-stores';
import { AUTHORED_EMAIL_HTML, inertProblems, renderedBody } from '$lib/test/authoredHtml';
import { moveExchangeMessageSchema, replyExchangeMessageSchema } from './schema';
import Page from './+page.svelte';

beforeEach(() => setStubPage('http://localhost/app/orgs/o1/exchange/c1', { id: 'o1', connectionId: 'c1' }));

it('an email body from an outside sender is rendered inert, with its own stricter rules', async () => {
  const data = {
    org: { id: 'o1', name: 'Org', urn: 'hrn:org:x:o1' },
    connection: { id: 'c1', email: 'inbox@example.invalid' },
    messages: [{
      id: 'msg-1', subject: 'Synthetic', from: 'sender@example.invalid', receivedDateTime: '2026-12-01T10:00:00Z',
      isRead: true, bodyPreview: 'preview', body: AUTHORED_EMAIL_HTML, hasAttachments: false,
    }],
    loadError: null,
    replyForm: await superValidate({ messageId: '', body: '' }, zod4(replyExchangeMessageSchema), { errors: false }),
    moveForm: await superValidate({ messageId: '', folderId: 'Archive' }, zod4(moveExchangeMessageSchema), { errors: false }),
  };
  const m = mountComponent(Page, { data, form: null } as never);
  try {
    await tick(2);
    [...m.target.querySelectorAll('button')].find((b) => b.textContent?.includes('Synthetic'))!.click();
    flushSync();
    await tick(2);
    const body = renderedBody(m.target);
    expect(inertProblems(body)).toEqual([]);
    expect(body.textContent).toContain('covering text');
    // The email rules on top: no remote image (a read receipt), no script link, safe link attributes.
    expect(body.querySelector('img')).toBeNull();
    expect(body.querySelector('a[href^="javascript"]')).toBeNull();
    const link = body.querySelector('a[href="https://example.com/page"]')!;
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    expect(link.hasAttribute('target')).toBe(false);
    expect(body.querySelector('[style],[class],[id]')).toBeNull();
  } finally { m.unmount(); }
});
