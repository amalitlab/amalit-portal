// portal#3420: mounts the real App attachments section of the memory Info tab in the app shell's own row and content
// classes, for scripts/test-app-attachments-layout.mjs. Synthetic rows only: a long App name, an App the viewer may not see,
// and an inactive attachment.
import { mount } from 'svelte';
import { superValidate } from 'sveltekit-superforms/client';
import { zod4 } from 'sveltekit-superforms/adapters';
import AppAttachments from '../../../routes/app/memories/[id]/info/AppAttachments.svelte';
import { detachAppAttachmentSchema } from '../../../routes/app/memories/[id]/info/schema';
import { APP_SHELL_ROW, APP_SHELL_CONTENT } from '$lib/layout/app-shell';

const row = (n: number, over: Record<string, unknown>) => ({
  linkHandle: `handle-${n}`, active: true, createdAt: '2026-12-01T10:00:00Z', attachedByHandle: 'rae',
  app: { id: `a${n}`, name: `Docs bot ${n}`, urn: `ama:app:acme.com:docs-bot-${n}` }, ...over,
});
const ROWS = [
  row(1, { app: { id: 'a1', name: 'The documentation assistant for the whole customer success organization', urn: 'ama:app:acme.com:the-documentation-assistant-for-customer-success' }, attachedByHandle: 'a-person-with-a-long-handle' }),
  row(2, { app: null, attachedByHandle: null }),
  row(3, { active: false, app: { id: 'a3', name: 'Old bot', urn: 'ama:app:acme.com:old-bot' } }),
];

export async function mountAppAttachments(target: HTMLElement) {
  const shell = document.createElement('div');
  shell.className = APP_SHELL_ROW;
  const content = document.createElement('div');
  content.className = APP_SHELL_CONTENT;
  shell.append(content);
  target.append(shell);
  const detachForm = await superValidate({}, zod4(detachAppAttachmentSchema), { id: 'detachAppAttachment:m1', errors: false });
  return mount(AppAttachments as never, { target: content, props: { attachments: { state: 'ok', rows: ROWS, total: ROWS.length }, detachForm, result: null } as never });
}
