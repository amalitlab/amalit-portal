import { describe, expect, it, vi } from 'vitest';
import { superValidate } from 'sveltekit-superforms/server';
import { zod4 } from 'sveltekit-superforms/adapters';
import { mountComponent, tick } from '$lib/test/mountComponent';
import { submitEnhancedDeferred } from '$lib/test/stubs/app-forms';
import AppAttachments from './AppAttachments.svelte';
import { detachAppAttachmentSchema } from './schema';
import type { AppAttachmentsResult as Attachments, AppLinkRow } from './app-attachments';

// portal#3420: the memory page's App attachments section. Where a row is unnamed the viewer may not see the App, and the
// page must say nothing more about it than "an App in another organization".
const named = (handle: string, over: Partial<AppLinkRow> = {}): AppLinkRow => ({
  linkHandle: handle,
  active: true,
  createdAt: '2026-12-01T00:00:00Z',
  app: { id: 'a1', name: 'Docs bot', urn: 'ama:app:acme.com:docs-bot' },
  attachedByHandle: 'rae',
  ...over,
});
const unnamed = (handle: string, over: Partial<AppLinkRow> = {}): AppLinkRow => named(handle, { app: null, attachedByHandle: null, ...over });
const ok = (rows: AppLinkRow[], total = rows.length): Attachments => ({ state: 'ok', rows, total });

async function props(attachments: Attachments, extra: Record<string, unknown> = {}) {
  const detachForm = await superValidate({}, zod4(detachAppAttachmentSchema), { id: 'detachAppAttachment', errors: false });
  return { attachments, detachForm, result: null, ...extra } as never;
}
const button = (root: ParentNode, label: string) => [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === label) as HTMLButtonElement | undefined;
const text = (el: Element) => el.textContent?.replace(/\s+/g, ' ') ?? '';

describe('what the section says when the list is not a list', () => {
  it('a withheld list leaves the section out: it never says "no attachments"', async () => {
    const m = mountComponent(AppAttachments as never, await props({ state: 'withheld' }));
    try {
      await tick();
      expect(m.target.querySelector('section')).toBeNull();
      expect(text(m.target)).not.toMatch(/no app|not attached|attachments/i);
    } finally { m.unmount(); }
  });

  it('a signed-out read says to sign in, not that it could not load', async () => {
    const m = mountComponent(AppAttachments as never, await props({ state: 'signed-out' }));
    try {
      await tick();
      expect(text(m.target)).toContain('Sign in again');
      expect(text(m.target)).not.toContain('couldn’t load');
      expect(text(m.target)).not.toContain('Not attached to any App');
    } finally { m.unmount(); }
  });

  it('a failed read says it could not load, and does not claim there are none', async () => {
    const m = mountComponent(AppAttachments as never, await props({ state: 'failed' }));
    try {
      await tick();
      expect(text(m.target)).toContain('couldn’t load');
      expect(text(m.target)).not.toContain('Not attached to any App');
    } finally { m.unmount(); }
  });

  it('an empty list says the memory is attached to no App', async () => {
    const m = mountComponent(AppAttachments as never, await props(ok([])));
    try {
      await tick();
      expect(text(m.target)).toContain('Not attached to any App');
    } finally { m.unmount(); }
  });
});

describe('the rows', () => {
  it('a named row shows the App by name with its URN, and who attached it', async () => {
    const m = mountComponent(AppAttachments as never, await props(ok([named('h1')])));
    try {
      await tick();
      const row = m.target.querySelector('tbody tr')!;
      expect(text(row)).toContain('Docs bot');
      expect(row.querySelector('[title="ama:app:acme.com:docs-bot"]')).not.toBeNull();
      expect(text(row)).toContain('rae');
    } finally { m.unmount(); }
  });

  it('an unnamed row reads "an App in another organization", names no attacher, and can still be detached', async () => {
    const m = mountComponent(AppAttachments as never, await props(ok([unnamed('h2', { attachedByHandle: 'should-not-show' })])));
    try {
      await tick();
      const row = m.target.querySelector('tbody tr')!;
      expect(text(row)).toContain('an App in another organization');
      expect(text(row)).not.toContain('should-not-show');
      expect(row.querySelector('[title^="ama:"]')).toBeNull();
      expect(row.querySelector('[data-testid=app-attachment-detach]')).not.toBeNull();
    } finally { m.unmount(); }
  });

  it('an inactive attachment carries an Inactive badge and no other row does', async () => {
    const m = mountComponent(AppAttachments as never, await props(ok([named('h1'), named('h3', { active: false, app: { id: 'a3', name: 'Old bot', urn: 'ama:app:acme.com:old-bot' } })])));
    try {
      await tick();
      const marks = m.target.querySelectorAll('[data-testid=app-attachment-inactive]');
      expect(marks).toHaveLength(1);
      expect(text(marks[0].closest('tr')!)).toContain('Old bot');
    } finally { m.unmount(); }
  });

  it('two rows can share one App: both are listed', async () => {
    const m = mountComponent(AppAttachments as never, await props(ok([named('same'), named('same', { createdAt: '2026-12-02T00:00:00Z' })])));
    try {
      await tick();
      expect(m.target.querySelectorAll('tbody tr')).toHaveLength(2);
    } finally { m.unmount(); }
  });

  it('says "N of M" when the list holds only part of what the server counts, and says nothing when it holds all', async () => {
    const partial = mountComponent(AppAttachments as never, await props(ok([named('h1')], 12)));
    try {
      await tick();
      expect(text(partial.target)).toContain('Showing 1 of 12');
    } finally { partial.unmount(); }
    const whole = mountComponent(AppAttachments as never, await props(ok([named('h1')], 1)));
    try {
      await tick();
      expect(text(whole.target)).not.toContain('Showing');
    } finally { whole.unmount(); }
  });

  it('never prints a handle', async () => {
    const m = mountComponent(AppAttachments as never, await props(ok([named('OPAQUE-HANDLE-xyz')])));
    try {
      await tick();
      expect(m.target.innerHTML).not.toContain('OPAQUE-HANDLE-xyz');
      // The handle travels only in the hidden form value, after a row is chosen.
    } finally { m.unmount(); }
  });
});

describe('search and entity scope', () => {
  it('finds the Inactive badge by its text, since the cell renders it', async () => {
    const rows = [named('h1'), named('h3', { active: false, app: { id: 'a3', name: 'Old bot', urn: 'ama:app:acme.com:old-bot' } })];
    const m = mountComponent(AppAttachments as never, await props(ok(rows)));
    try {
      await tick();
      const box = m.target.querySelector<HTMLInputElement>('input[type=search], input[aria-label="Search Apps…"]')!;
      box.value = 'inactive';
      box.dispatchEvent(new Event('input', { bubbles: true }));
      await tick(3);
      const shown = [...m.target.querySelectorAll('tbody tr')].map((r) => text(r));
      expect(shown).toHaveLength(1);
      expect(shown[0]).toContain('Old bot');
    } finally { m.unmount(); }
  });

  it('a result for another memory neither seeds the form nor shows its message', async () => {
    const detachForm = await superValidate({}, zod4(detachAppAttachmentSchema), { id: 'detachAppAttachment:mem-B', errors: false });
    const otherForm = await superValidate({}, zod4(detachAppAttachmentSchema), { id: 'detachAppAttachment:mem-A', errors: false });
    const lateFromA = { form: { ...otherForm, valid: true, posted: true, message: { type: 'error' as const, text: 'Memory A refused.' } } };
    const m = mountComponent(AppAttachments as never, { attachments: ok([named('h1')]), detachForm, result: lateFromA } as never);
    try {
      await tick(3);
      expect(text(m.target)).not.toContain('Memory A refused.');
    } finally { m.unmount(); }
    // Control: the same result for the memory on screen is shown, so the pin above is not passing on a silent component.
    const own = { form: { ...otherForm, valid: true, posted: true, message: { type: 'error' as const, text: 'Memory A refused.' } } };
    const mine = mountComponent(AppAttachments as never, { attachments: ok([named('h1')]), detachForm: otherForm, result: own } as never);
    try {
      await tick(3);
      expect(text(mine.target)).toContain('Memory A refused.');
    } finally { mine.unmount(); }
  });
});

describe('detaching', () => {
  it('asks first: the dialog says every attachment to that App goes, and nothing posts until confirmed', async () => {
    const posted: Record<string, string>[] = [];
    const submit = vi.spyOn(HTMLFormElement.prototype, 'requestSubmit').mockImplementation(function (this: HTMLFormElement) { posted.push(Object.fromEntries(new FormData(this) as never)); });
    const m = mountComponent(AppAttachments as never, await props(ok([named('h1')])));
    try {
      await tick();
      m.target.querySelector<HTMLButtonElement>('[data-testid=app-attachment-detach]')!.click();
      await tick(3);
      const dialog = document.body.querySelector('[data-testid=app-attachment-detach-dialog]')!;
      expect(text(dialog)).toContain('Docs bot');
      expect(dialog.querySelector('[title="ama:app:acme.com:docs-bot"]')).not.toBeNull();
      expect(text(dialog)).toContain('every attachment of this memory to this App');
      expect(posted).toEqual([]);
      button(dialog, 'Cancel')!.click();
      await tick(3);
      expect(document.body.querySelector('[data-testid=app-attachment-detach-dialog]')).toBeNull();
      expect(posted).toEqual([]);
    } finally { m.unmount(); submit.mockRestore(); }
  });

  it('the phone Detach inside the App cell opens the same question as the Actions column’s', async () => {
    const m = mountComponent(AppAttachments as never, await props(ok([named('h1')])));
    try {
      await tick();
      m.target.querySelector<HTMLButtonElement>('[data-testid=app-attachment-detach-phone]')!.click();
      await tick(3);
      const dialog = document.body.querySelector('[data-testid=app-attachment-detach-dialog]')!;
      expect(text(dialog)).toContain('every attachment of this memory to this App');
      button(dialog, 'Cancel')!.click();
      await tick(3);
    } finally { m.unmount(); }
  });

  it('the dialog for an unnamed row names no App', async () => {
    const m = mountComponent(AppAttachments as never, await props(ok([unnamed('h2')])));
    try {
      await tick();
      m.target.querySelector<HTMLButtonElement>('[data-testid=app-attachment-detach]')!.click();
      await tick(3);
      const dialog = document.body.querySelector('[data-testid=app-attachment-detach-dialog]')!;
      expect(text(dialog)).toContain('an App in another organization');
      expect(text(dialog)).toContain('every attachment of this memory to this App');
      expect(dialog.querySelector('[title^="ama:"]')).toBeNull();
      button(dialog, 'Cancel')!.click();
      await tick(3);
    } finally { m.unmount(); }
  });

  it('the dialog for an unnamed row shows when it was attached, so two such rows can be told apart', async () => {
    const m = mountComponent(AppAttachments as never, await props(ok([unnamed('h2', { createdAt: '2026-12-05T00:00:00Z' })])));
    try {
      await tick();
      m.target.querySelector<HTMLButtonElement>('[data-testid=app-attachment-detach]')!.click();
      await tick(3);
      const dialog = document.body.querySelector('[data-testid=app-attachment-detach-dialog]')!;
      expect(text(dialog)).toContain('Attached Dec 5, 2026');
      button(dialog, 'Cancel')!.click();
      await tick(3);
    } finally { m.unmount(); }
  });

  it('focus starts on Cancel in the confirm, not on the destructive button', async () => {
    const m = mountComponent(AppAttachments as never, await props(ok([named('h1')])));
    try {
      await tick();
      m.target.querySelector<HTMLButtonElement>('[data-testid=app-attachment-detach]')!.click();
      await tick(3);
      const dialog = document.body.querySelector('[data-testid=app-attachment-detach-dialog]')!;
      // jsdom has no layout, so the trap's own focus move cannot be observed here; the attribute is what it reads.
      expect(button(dialog, 'Cancel')!.hasAttribute('data-initial-focus')).toBe(true);
      expect(button(dialog, 'Detach')!.hasAttribute('data-initial-focus')).toBe(false);
      button(dialog, 'Cancel')!.click();
      await tick(3);
    } finally { m.unmount(); }
  });

  it('while a detach is in flight the Detach buttons are disabled, and they come back when it answers', async () => {
    const m = mountComponent(AppAttachments as never, await props(ok([named('h1')])));
    try {
      await tick();
      const buttons = () => [...m.target.querySelectorAll<HTMLButtonElement>('[data-testid^=app-attachment-detach]')];
      expect(buttons().length).toBeGreaterThan(0);
      expect(buttons().every((b) => !b.disabled)).toBe(true);
      const sent = await submitEnhancedDeferred(m.target.querySelector<HTMLFormElement>('form[action="?/detachApp"]')!);
      await tick(3);
      expect(buttons().every((b) => b.disabled)).toBe(true);
      const posted = await superValidate({}, zod4(detachAppAttachmentSchema), { id: 'detachAppAttachment', errors: false });
      await sent.finish({ type: 'success', status: 200, data: { form: { ...posted, valid: true, posted: true, data: { _kind: 'detachAppAttachment', linkHandle: 'h1' }, message: { type: 'success', text: 'Attachment removed. The memory itself is unchanged.' } } } });
      await tick(3);
      expect(buttons().every((b) => !b.disabled)).toBe(true);
    } finally { m.unmount(); }
  });

  it('the confirm button is disabled while a detach is in flight', async () => {
    const m = mountComponent(AppAttachments as never, await props(ok([named('h1'), named('h2')])));
    try {
      await tick();
      m.target.querySelector<HTMLButtonElement>('[data-testid=app-attachment-detach]')!.click();
      await tick(3);
      const dialog = document.body.querySelector('[data-testid=app-attachment-detach-dialog]')!;
      expect(button(dialog, 'Detach')!.disabled).toBe(false);
      await submitEnhancedDeferred(m.target.querySelector<HTMLFormElement>('form[action="?/detachApp"]')!);
      await tick(3);
      expect(button(document.body.querySelector('[data-testid=app-attachment-detach-dialog]')!, 'Detach')!.disabled).toBe(true);
      button(document.body.querySelector('[data-testid=app-attachment-detach-dialog]')!, 'Cancel')!.click();
      await tick(3);
    } finally { m.unmount(); }
  });

  it('posts the chosen row’s handle verbatim, once, even when Confirm is pressed twice', async () => {
    const posted: Record<string, string>[] = [];
    const submit = vi.spyOn(HTMLFormElement.prototype, 'requestSubmit').mockImplementation(function (this: HTMLFormElement) { posted.push(Object.fromEntries(new FormData(this) as never)); });
    const handle = 'Zm9v+/bar==';
    const m = mountComponent(AppAttachments as never, await props(ok([named('other'), unnamed(handle)])));
    try {
      await tick();
      m.target.querySelectorAll<HTMLButtonElement>('[data-testid=app-attachment-detach]')[1].click();
      await tick(3);
      const confirm = button(document.body.querySelector('[data-testid=app-attachment-detach-dialog]')!, 'Detach')!;
      confirm.click();
      confirm.click();
      await vi.waitFor(() => expect(submit).toHaveBeenCalled());
      await tick(3);
      expect(posted).toHaveLength(1);
      expect(posted[0]).toMatchObject({ linkHandle: handle, _kind: 'detachAppAttachment' });
      expect(m.target.querySelector('form[action="?/detachApp"]')).not.toBeNull();
      expect(document.body.querySelector('[data-testid=app-attachment-detach-dialog]')).toBeNull();
    } finally { m.unmount(); submit.mockRestore(); }
  });

  it('shows the server’s answer beside the list: a refusal as an alert, a success as a status', async () => {
    const detachForm = await superValidate({}, zod4(detachAppAttachmentSchema), { id: 'detachAppAttachment', errors: false });
    const refused = { form: { ...detachForm, valid: true, posted: true, message: { type: 'error' as const, text: 'You can’t remove this attachment.' } } };
    const m = mountComponent(AppAttachments as never, { attachments: ok([named('h1')]), detachForm, result: refused } as never);
    try {
      await tick(3);
      expect(m.target.querySelector('[role=alert]')?.textContent).toContain('You can’t remove this attachment.');
    } finally { m.unmount(); }
  });
});
